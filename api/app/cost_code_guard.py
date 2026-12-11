"""Cost-code requirement for estimate and change-order line items.

`estimate_line_items.cost_code_id` stays nullable. Rows imported before this
rule still load, list, export, and can be reordered or renamed. Creating a
line, and any save that edits the line itself, must carry an active cost
code. Drag-reorder and bucket rename only touch sort/group/bucket, so a
legacy row without a code is not forced through the picker for those.
"""

from fastapi import HTTPException

from .supabase_client import db_get

# Patches that rearrange a line without editing what it is. A legacy row
# with no cost code can still be dragged or renamed.
STRUCTURAL_FIELDS = frozenset({"sort_order", "group_name", "bucket"})

COST_CODE_REQUIRED = "A cost code is required on every line item."
COST_CODE_INVALID = "That cost code isn't valid. Pick an active cost code."


def update_needs_cost_code(fields_set: set[str]) -> bool:
    """True when this patch is a real edit, not just a reorder or rename."""
    return bool(fields_set - STRUCTURAL_FIELDS)


async def assert_active_cost_code(cost_code_id: str | None) -> None:
    if not cost_code_id or not str(cost_code_id).strip():
        raise HTTPException(status_code=400, detail=COST_CODE_REQUIRED)
    rows = await db_get("cost_codes", f"?id=eq.{cost_code_id}&select=id,is_active&limit=1")
    if not rows or rows[0].get("is_active") is False:
        raise HTTPException(status_code=400, detail=COST_CODE_INVALID)


async def enforce_line_item_cost_code(fields_set: set[str], cost_code_id: str | None) -> None:
    """No-op for structural patches. Content saves must keep a valid code,
    including a legacy row whose code is still empty — the edit form has to
    fill it in, and the row itself is left alone until then."""
    if not update_needs_cost_code(fields_set):
        return
    await assert_active_cost_code(cost_code_id)
