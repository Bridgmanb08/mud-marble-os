"""The one line-item implementation shared by estimates and change orders.

Both parents store their items in estimate_line_items (a row has exactly one
of estimate_id / change_order_id) and go through the same create/update/
delete code below, so pricing math, validation, and the "can't price an item
below what's already been invoiced" guard behave identically. Each router
only adds what's parent-specific -- recalculating its own totals afterward."""
from fastapi import HTTPException

from .schemas.estimates import LineItemCreate, LineItemUpdate
from .supabase_client import db_delete, db_get, db_patch, db_post

TABLE = "estimate_line_items"
SELECT = "*,cost_codes(code,name)"


def client_text(item: dict) -> str:
    """The client-facing wording for a line item. The add/edit form saves it
    as notes_external; description is what imports (and older rows) filled
    in -- so every export prints whichever is set instead of each one
    picking a different field."""
    return item.get("notes_external") or item.get("description") or ""


def compute_costs(quantity: float, unit_cost: float, markup_type: str, markup_value: float) -> tuple[float, float]:
    builder_cost = round((quantity or 0) * (unit_cost or 0), 2)
    if markup_type == "flat":
        owner_price = round(builder_cost + (markup_value or 0), 2)
    elif markup_type == "per_unit":
        # A fixed dollar profit PER UNIT of quantity, not a one-time flat
        # amount -- e.g. $6/unit profit on 2625 units is $15,750 profit, and
        # scales automatically if the quantity is later corrected (the gap
        # this closes: line items imported from BuilderTrend that were meant
        # to carry a per-unit profit had no way to express that, so they came
        # over with "flat" markups that silently meant "$6 total," not
        # "$6/unit," on a multi-thousand-unit line).
        owner_price = round(builder_cost + (markup_value or 0) * (quantity or 0), 2)
    else:
        owner_price = round(builder_cost * (1 + (markup_value or 0) / 100), 2)
    return builder_cost, owner_price


# Wording edits. A save that touches one of these must not zero the price
# just because the labor/material columns are stored as 0.
_TEXT_FIELDS = ("description", "notes_external", "notes_internal", "title")


def _split_sum(labor, material) -> float:
    return round((labor or 0) + (material or 0), 2)


def _is_zero(value) -> bool:
    return value is None or value == 0


def _is_placeholder_split(labor, material, unit_cost) -> bool:
    """0 and 0 stored beside a real unit cost. Null/null is not this -- that
    case never overrides unit_cost. The zeros are a leftover, not a price."""
    if labor is None and material is None:
        return False
    return _split_sum(labor, material) == 0 and not _is_zero(unit_cost)


def _resolve_unit_cost(fields: dict) -> dict:
    """When either labor or material carries a price, unit_cost is their sum.
    The split is just how the number is entered; everything downstream still
    reads the one unit_cost field. A 0 + 0 split is not a price, so it must
    not wipe a unit_cost that was actually set."""
    labor = fields.get("unit_cost_labor")
    material = fields.get("unit_cost_material")
    if labor is None and material is None:
        return fields
    derived = _split_sum(labor, material)
    if derived == 0 and not _is_zero(fields.get("unit_cost")):
        return fields
    fields["unit_cost"] = derived
    return fields


def _pricing_after_update(existing: dict, updates: dict) -> tuple[dict, float]:
    """unit_cost to recompute builder_cost/owner_price from, plus the updates
    to write. A description (or other wording) edit must not change the price.

    Many lines store unit_cost_labor and unit_cost_material as 0 next to a
    real unit_cost. Treating that 0 + 0 as the price -- which is what happens
    if the stored row, or a form that echoes it, is run through the split --
    zeros unit_cost, builder_cost, and owner_price on every save.
    """
    updates = dict(updates)
    existing_cost = existing.get("unit_cost") or 0
    existing_labor = existing.get("unit_cost_labor")
    existing_material = existing.get("unit_cost_material")
    placeholder = _is_placeholder_split(existing_labor, existing_material, existing_cost)
    text_edit = any(field in updates for field in _TEXT_FIELDS)

    # Explicit "no split": both sides sent as null. Trust unit_cost, including 0,
    # so a line can actually be cleared to $0. A form that is only echoing the
    # stored zeros sends 0, not null.
    if (
        "unit_cost_labor" in updates
        and "unit_cost_material" in updates
        and updates["unit_cost_labor"] is None
        and updates["unit_cost_material"] is None
    ):
        cost = updates["unit_cost"] if "unit_cost" in updates else existing_cost
        updates["unit_cost"] = cost
        return updates, cost

    if "unit_cost_labor" in updates or "unit_cost_material" in updates:
        labor = updates["unit_cost_labor"] if "unit_cost_labor" in updates else existing_labor
        material = updates["unit_cost_material"] if "unit_cost_material" in updates else existing_material
        derived = _split_sum(labor, material)
        echoed = (
            placeholder
            and derived == 0
            and _is_zero(updates.get("unit_cost", 0))
            and text_edit
        )
        if echoed:
            updates.pop("unit_cost", None)
            updates.pop("unit_cost_labor", None)
            updates.pop("unit_cost_material", None)
            return updates, existing_cost
        if derived != 0 or not placeholder:
            updates["unit_cost"] = derived
            return updates, derived
        # Placeholder row, split sent as 0 + 0, and this is not a wording edit.
        # A non-zero unit_cost in the same request is the price; otherwise the
        # caller is clearing the line.
        if "unit_cost" in updates and not _is_zero(updates["unit_cost"]):
            return updates, updates["unit_cost"]
        updates["unit_cost"] = 0
        return updates, 0

    # This request doesn't set the split. A stored 0 + 0 must not become the price.
    if placeholder or (existing_labor is None and existing_material is None):
        if "unit_cost" not in updates:
            return updates, existing_cost
        if text_edit and _is_zero(updates["unit_cost"]) and not _is_zero(existing_cost):
            updates.pop("unit_cost", None)
            return updates, existing_cost
        return updates, updates["unit_cost"]

    # A real stored split stays the source of unit_cost, so a wording edit
    # can't leave unit_cost and the split saying different things.
    derived = _split_sum(existing_labor, existing_material)
    if derived != existing_cost or ("unit_cost" in updates and updates["unit_cost"] != derived):
        updates["unit_cost"] = derived
    return updates, derived


async def check_not_below_invoiced(item_id: str, new_owner_price: float) -> None:
    """Reducing a line item's price below what's already been invoiced
    against it (a real workflow -- price corrections happen after partial
    invoicing) would silently push the invoice picker's remaining_amount
    negative. Mirrors invoices.py's validate_source_amounts, checked from
    the line-item side of the same relationship."""
    invoiced_rows = await db_get("invoice_line_items", f"?source_line_item_id=eq.{item_id}&select=amount")
    already_invoiced = sum(r.get("amount") or 0 for r in invoiced_rows)
    new_price = round(new_owner_price, 2)
    invoiced = round(already_invoiced, 2)
    # A credit (negative price) has its invoiced amount negative too, so
    # "below what's invoiced" means a smaller-magnitude credit there -- the
    # item's price has to stay at or beyond what's been invoiced on its own side of zero.
    if invoiced > 0 and new_price < invoiced:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Can't lower this line item's price below ${invoiced:,.2f} -- "
                f"that much of it has already been invoiced."
            ),
        )
    if invoiced < 0 and new_price > invoiced:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Can't shrink this credit below -${abs(invoiced):,.2f} -- "
                f"that much of it has already been invoiced."
            ),
        )


async def list_items(parent_column: str, parent_id: str) -> list[dict]:
    return await db_get(TABLE, f"?{parent_column}=eq.{parent_id}&order=sort_order.asc&select={SELECT}")


async def create_item(parent_column: str, parent_id: str, body: LineItemCreate) -> dict:
    data = _resolve_unit_cost({**body.model_dump(exclude_none=True)})
    builder_cost, owner_price = compute_costs(body.quantity, data["unit_cost"], body.markup_type, body.markup_value)
    data = {
        **data,
        parent_column: parent_id,
        "builder_cost": builder_cost,
        "owner_price": owner_price,
    }
    # A new line goes at the END. Left at the default 0 it sorted to the very top
    # of the list (tied with every other unnumbered line, in no stable order),
    # which dragged its group to the top and scrambled the order people had set.
    if "sort_order" not in body.model_fields_set:
        last = await db_get(TABLE, f"?{parent_column}=eq.{parent_id}&select=sort_order&order=sort_order.desc&limit=1")
        data["sort_order"] = ((last[0].get("sort_order") or 0) + 1) if last else 0
    rows = await db_post(TABLE, data)
    full = await db_get(TABLE, f"?id=eq.{rows[0]['id']}&select={SELECT}")
    return full[0]


async def update_item(item_id: str, body: LineItemUpdate) -> dict:
    existing_rows = await db_get(TABLE, f"?id=eq.{item_id}")
    if not existing_rows:
        raise HTTPException(status_code=404, detail="Line item not found")
    existing = existing_rows[0]
    # exclude_unset (not exclude_none) -- a caller may need to explicitly
    # clear a field (e.g. removing a cost_code_id or notes_external), and
    # that null has to reach the database instead of being silently dropped.
    updates = body.model_dump(exclude_unset=True)
    updates, unit_cost = _pricing_after_update(existing, updates)
    merged = {**existing, **updates}
    builder_cost, owner_price = compute_costs(
        merged.get("quantity") or 0,
        unit_cost,
        merged.get("markup_type") or "percent",
        merged.get("markup_value") or 0,
    )
    if unit_cost != existing.get("unit_cost"):
        updates["unit_cost"] = unit_cost
    else:
        updates.pop("unit_cost", None)
    await check_not_below_invoiced(item_id, owner_price)
    updates["builder_cost"] = builder_cost
    updates["owner_price"] = owner_price
    await db_patch(TABLE, item_id, updates)
    full = await db_get(TABLE, f"?id=eq.{item_id}&select={SELECT}")
    return full[0]


async def delete_item(item_id: str) -> None:
    await db_delete(TABLE, item_id)

