"""Editing a line's description must not zero its price.

Lines often store unit_cost_labor and unit_cost_material as 0 beside a real
unit_cost. A save that echoes those zeros (the edit form, or an assistant
update that includes them) used to treat 0 + 0 as the price and wipe
unit_cost, builder_cost, and owner_price. Quantity was left alone.
"""

import asyncio

from app.estimate_copilot_tools import format_line_items
from app.line_items import TABLE, _resolve_unit_cost, compute_costs, update_item
from app.schemas.estimates import LineItemUpdate

SOFFIT = {
    "id": "soffit",
    "quantity": 420,
    "unit_cost": 13,
    "unit_cost_labor": 0,
    "unit_cost_material": 0,
    "markup_type": "percent",
    "markup_value": 21.768702,
    "builder_cost": 5460,
    "owner_price": 6648.57,
    "notes_external": "old description",
    "description": "old",
    "title": "Soffit and fascia",
    "bucket": "construction",
}


def _run(coro):
    return asyncio.run(coro)


def _install_db(monkeypatch, existing: dict) -> dict:
    written: dict = {}

    async def fake_get(table, query=""):
        if table == "invoice_line_items":
            return []
        if table == TABLE:
            # The follow-up read after the patch asks for the joined row.
            if "select=" in query:
                return [{**existing, **written}]
            return [dict(existing)]
        return []

    async def fake_patch(table, record_id, data):
        assert table == TABLE
        assert record_id == existing["id"]
        written.clear()
        written.update(data)
        return [{**existing, **data}]

    monkeypatch.setattr("app.line_items.db_get", fake_get)
    monkeypatch.setattr("app.line_items.db_patch", fake_patch)
    return written


def test_placeholder_split_does_not_override_a_real_unit_cost():
    fields = _resolve_unit_cost({"unit_cost": 13, "unit_cost_labor": 0, "unit_cost_material": 0})
    assert fields["unit_cost"] == 13


def test_a_real_split_still_sets_unit_cost():
    fields = _resolve_unit_cost({"unit_cost": 99, "unit_cost_labor": 4, "unit_cost_material": 9})
    assert fields["unit_cost"] == 13


def test_description_only_update_keeps_the_price(monkeypatch):
    written = _install_db(monkeypatch, SOFFIT)
    _run(update_item(SOFFIT["id"], LineItemUpdate(description="Vented soffit and fascia at the eaves.")))
    assert "unit_cost" not in written
    builder, owner = compute_costs(420, 13, "percent", 21.768702)
    assert written["builder_cost"] == builder
    assert written["owner_price"] == owner
    assert written["builder_cost"] != 0


def test_sort_order_update_keeps_the_price(monkeypatch):
    """Any save that doesn't set a price used to recompute from the stored
    0 + 0 split. Reordering a line is one of those saves."""
    written = _install_db(monkeypatch, SOFFIT)
    _run(update_item(SOFFIT["id"], LineItemUpdate(sort_order=4)))
    assert "unit_cost" not in written
    assert written["builder_cost"] != 0
    assert written["owner_price"] != 0


def test_notes_only_update_keeps_the_price(monkeypatch):
    written = _install_db(monkeypatch, SOFFIT)
    _run(update_item(SOFFIT["id"], LineItemUpdate(notes_external="Client-facing scope, rewritten.")))
    assert written.get("unit_cost", SOFFIT["unit_cost"]) == 13
    assert written["builder_cost"] != 0
    assert written["owner_price"] != 0


def test_echoed_zeros_with_a_description_do_not_zero_the_price(monkeypatch):
    """The edit form and the assistant both used to send this payload: the
    new description, plus unit_cost 0 and a 0 + 0 split copied off the row.
    Quantity in the same save must stick, and the price must be recomputed
    from the unit cost the row already had."""
    written = _install_db(monkeypatch, SOFFIT)
    _run(
        update_item(
            SOFFIT["id"],
            LineItemUpdate(
                title="Soffit and fascia",
                description="Vented soffit and fascia at the eaves.",
                notes_external="Vented soffit and fascia at the eaves.",
                quantity=270,
                unit_cost=0,
                unit_cost_labor=0,
                unit_cost_material=0,
                markup_type="percent",
                markup_value=21.768702,
            ),
        )
    )
    assert written.get("unit_cost", 13) == 13
    assert "unit_cost_labor" not in written
    assert "unit_cost_material" not in written
    builder, owner = compute_costs(270, 13, "percent", 21.768702)
    assert written["builder_cost"] == builder == 3510
    assert written["owner_price"] == owner == 4274.08
    assert written["quantity"] == 270


def test_clearing_a_real_split_still_zeros_the_price(monkeypatch):
    existing = {**SOFFIT, "unit_cost": 2000, "unit_cost_labor": 0, "unit_cost_material": 2000, "quantity": 1}
    written = _install_db(monkeypatch, existing)
    _run(
        update_item(
            existing["id"],
            LineItemUpdate(
                notes_external="Allowance removed.",
                unit_cost=0,
                unit_cost_labor=0,
                unit_cost_material=0,
            ),
        )
    )
    assert written["unit_cost"] == 0
    assert written["builder_cost"] == 0
    assert written["owner_price"] == 0


def test_explicit_null_split_can_clear_a_placeholder_line(monkeypatch):
    written = _install_db(monkeypatch, SOFFIT)
    _run(
        update_item(
            SOFFIT["id"],
            LineItemUpdate(
                notes_external="Price pulled.",
                unit_cost=0,
                unit_cost_labor=None,
                unit_cost_material=None,
            ),
        )
    )
    assert written["unit_cost"] == 0
    assert written["unit_cost_labor"] is None
    assert written["unit_cost_material"] is None
    assert written["builder_cost"] == 0


def test_wording_edit_leaves_a_real_split_alone(monkeypatch):
    existing = {**SOFFIT, "unit_cost": 30, "unit_cost_labor": 0, "unit_cost_material": 30, "quantity": 570}
    written = _install_db(monkeypatch, existing)
    _run(update_item(existing["id"], LineItemUpdate(notes_external="Wrapped columns and painted ceilings.")))
    assert written.get("unit_cost", 30) == 30
    builder, owner = compute_costs(570, 30, "percent", 21.768702)
    assert written["builder_cost"] == builder
    assert written["owner_price"] == owner


def test_assistant_prompt_hides_a_placeholder_split():
    text = format_line_items([SOFFIT])
    assert "$13.00" in text
    assert "labor" not in text
