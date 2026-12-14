import io
from typing import Optional
from xml.sax.saxutils import escape as _xml_escape

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.styles import Font
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .. import branding
from ..client_facing import client_facing_estimate_title, client_facing_project_name
from ..deps import CurrentUser, get_current_user
from ..project_statuses import INACTIVE_PROJECT_STATUSES
from ..estimate_defaults import DEFAULT_CLOSING_TEXT
from ..estimate_text_defaults_store import get_or_create_estimate_text_defaults
from ..pdf_export import (
    SIDE_MARGIN,
    NumberedCanvas,
    breadcrumb_for,
    build_letterhead,
    build_line_items_table,
    build_styles,
    export_stamp,
    money,
    build_totals_band,
)
from ..rich_text import rich_text_to_pdf_markup
from ..schemas.estimates import (
    EstimateCreate,
    EstimateOut,
    EstimateUpdate,
    LineItemCreate,
    LineItemOut,
    LineItemReference,
    LineItemUpdate,
)
from .. import change_log, deleted_records, line_items
from ..supabase_client import db_delete, db_delete_query, db_get, db_patch, db_post, db_post_many

router = APIRouter(prefix="/estimates", tags=["estimates"])

# Kept under its old name -- estimate_templates.py imports it from here.
_compute_costs = line_items.compute_costs


async def _recalc_estimate_totals(estimate_id: str) -> None:
    items = await db_get("estimate_line_items", f"?estimate_id=eq.{estimate_id}")
    pm_fee_total = sum(i.get("owner_price") or 0 for i in items if i.get("bucket") == "pm_fee")
    construction_total = sum(i.get("owner_price") or 0 for i in items if i.get("bucket") == "construction")
    allowance_total = sum(i.get("owner_price") or 0 for i in items if i.get("bucket") == "allowance")
    await db_patch(
        "estimates",
        estimate_id,
        {
            "pm_fee_total": round(pm_fee_total, 2),
            "construction_total_owner_price": round(construction_total, 2),
            "allowance_total": round(allowance_total, 2),
            "grand_total_owner_price": round(pm_fee_total + construction_total + allowance_total, 2),
        },
    )


@router.get("", response_model=list[EstimateOut])
async def list_estimates(project_id: Optional[str] = None, _: CurrentUser = Depends(get_current_user)):
    # Embeds the project's status (not just its name) so the Estimates page
    # can group estimates by where their project actually is in the
    # pipeline (active / pre construction / closed / etc.) instead of only
    # showing the estimate's own draft/sent/approved status.
    query = "?order=created_at.desc&select=*,projects(name,address,status)"
    if project_id:
        query += f"&project_id=eq.{project_id}"
    return await db_get("estimates", query)


# Projects whose estimates are history rather than live work -- left out of
# "Reference from another job" so it shows active estimates (leads and
# everything in between, including Blue Tape) instead of every estimate ever made.
_INACTIVE_PROJECT_STATUSES = INACTIVE_PROJECT_STATUSES
_MAX_REFERENCE_ESTIMATES = 150
_MAX_REFERENCE_RESULTS = 100


@router.get("/line-items/search", response_model=list[LineItemReference])
async def search_line_items(
    cost_code_id: Optional[str] = None,
    q: Optional[str] = None,
    exclude_estimate_id: Optional[str] = None,
    _: CurrentUser = Depends(get_current_user),
):
    if not cost_code_id and not q:
        return []

    # Which estimates count: not archived, and on a project that's still live.
    # Worked out first (it's a small list) so the line item query below can be
    # limited to exactly those, newest estimate first.
    estimates = await db_get(
        "estimates", "?is_archived=eq.false&select=id,version,created_at,project_id,projects(name,status)"
    )
    live = [
        e
        for e in estimates
        if e["id"] != exclude_estimate_id and (e.get("projects") or {}).get("status") not in _INACTIVE_PROJECT_STATUSES
    ]
    live.sort(key=lambda e: e.get("created_at") or "", reverse=True)
    live = live[:_MAX_REFERENCE_ESTIMATES]
    if not live:
        return []
    by_id = {e["id"]: e for e in live}

    query = f"?estimate_id=in.({','.join(by_id)})&select=*"
    if cost_code_id:
        query += f"&cost_code_id=eq.{cost_code_id}"
    if q:
        escaped = q.replace(",", "").replace("(", "").replace(")", "")
        query += f"&or=(title.ilike.*{escaped}*,description.ilike.*{escaped}*)"
    rows = await db_get("estimate_line_items", query)
    rows.sort(key=lambda r: r.get("sort_order") or 0)
    rows.sort(key=lambda r: by_id[r["estimate_id"]].get("created_at") or "", reverse=True)

    results = []
    for r in rows[:_MAX_REFERENCE_RESULTS]:
        est = by_id[r["estimate_id"]]
        proj = est.get("projects") or {}
        results.append(
            LineItemReference(
                id=r["id"],
                estimate_id=r["estimate_id"],
                project_name=client_facing_project_name(proj) or None,
                project_status=proj.get("status"),
                estimate_version=est.get("version"),
                estimate_created_at=est.get("created_at"),
                title=r["title"],
                description=r.get("description"),
                quantity=r["quantity"],
                unit=r.get("unit"),
                unit_cost=r["unit_cost"],
                unit_cost_labor=r.get("unit_cost_labor"),
                unit_cost_material=r.get("unit_cost_material"),
                cost_type=r["cost_type"],
                builder_cost=r["builder_cost"],
                markup_type=r["markup_type"],
                markup_value=r["markup_value"],
                owner_price=r["owner_price"],
                estimated_days=r.get("estimated_days"),
                notes_internal=r.get("notes_internal"),
                notes_external=r.get("notes_external"),
                created_at=r["created_at"],
            )
        )
    return results


@router.get("/{estimate_id}", response_model=EstimateOut)
async def get_estimate(estimate_id: str, _: CurrentUser = Depends(get_current_user)):
    rows = await db_get("estimates", f"?id=eq.{estimate_id}&select=*,projects(name,address)")
    if not rows:
        raise HTTPException(status_code=404, detail="Estimate not found")
    return rows[0]


@router.post("", response_model=EstimateOut)
async def create_estimate(body: EstimateCreate, _: CurrentUser = Depends(get_current_user)):
    data = body.model_dump(exclude_none=True)
    if "closing_text" not in data or "introductory_text" not in data:
        defaults = await get_or_create_estimate_text_defaults()
        data.setdefault("closing_text", defaults.get("closing_text") or DEFAULT_CLOSING_TEXT)
        data.setdefault("introductory_text", defaults.get("introductory_text"))
    rows = await db_post("estimates", data)
    estimate = rows[0]
    if body.pm_fee_total > 0:
        await db_post(
            "estimate_line_items",
            {
                "estimate_id": estimate["id"],
                "bucket": "pm_fee",
                "group_name": "PM Fee",
                "title": "Project management fee",
                "quantity": 1,
                "unit_cost": body.pm_fee_total,
                "cost_type": "none",
                "markup_type": "flat",
                "markup_value": 0,
                "builder_cost": body.pm_fee_total,
                "owner_price": body.pm_fee_total,
                "sort_order": 1,
            },
        )
        await _recalc_estimate_totals(estimate["id"])
        full = await db_get("estimates", f"?id=eq.{estimate['id']}&select=*,projects(name,address)")
        return full[0]
    return estimate


@router.patch("/{estimate_id}", response_model=EstimateOut)
async def update_estimate(estimate_id: str, body: EstimateUpdate, current_user: CurrentUser = Depends(get_current_user)):
    current = await db_get("estimates", f"?id=eq.{estimate_id}&select=status")
    if not current:
        raise HTTPException(status_code=404, detail="Estimate not found")
    old_status = current[0]["status"]

    # exclude_unset (not exclude_none) -- a caller may need to explicitly
    # clear a field (e.g. removing an approval_deadline or closing_text),
    # and that null has to reach the database instead of being silently
    # dropped. Same fix already made for clients/projects/invoices/etc.
    updates = body.model_dump(exclude_unset=True)
    before = await change_log.fetch_before("estimates", estimate_id, updates.keys())
    await db_patch("estimates", estimate_id, updates)
    await change_log.log_changes("estimates", estimate_id, before, updates, current_user)
    full = await db_get("estimates", f"?id=eq.{estimate_id}&select=*,projects(name,address)")
    if not full:
        raise HTTPException(status_code=404, detail="Estimate not found")
    estimate = full[0]

    # Approving an estimate is the moment the client's actual signed total
    # becomes known -- sync projects.contract_value to it (plus whatever
    # change orders are already approved, the same additive formula
    # financial-summary itself uses) so the two "what's this contract
    # worth" numbers in this app can't silently drift apart. Mirrors the
    # exact reasoning change_orders.py already applies on CO approval.
    # One-directional on purpose: un-approving an estimate doesn't try to
    # guess what to revert contract_value to.
    new_status = body.status if body.status is not None else old_status
    if new_status == "approved" and old_status != "approved":
        approved_cos = await db_get(
            "change_orders", f"?project_id=eq.{estimate['project_id']}&status=eq.approved&select=owner_price"
        )
        co_total = sum(c.get("owner_price") or 0 for c in approved_cos)
        new_contract_value = round((estimate.get("grand_total_owner_price") or 0) + co_total, 2)
        await db_patch("projects", estimate["project_id"], {"contract_value": new_contract_value})

    return estimate


@router.delete("/{estimate_id}")
async def delete_estimate(estimate_id: str, current_user: CurrentUser = Depends(get_current_user)):
    existing = await db_get("estimates", f"?id=eq.{estimate_id}&select=id")
    if not existing:
        raise HTTPException(status_code=404, detail="Estimate not found")

    items = await db_get("estimate_line_items", f"?estimate_id=eq.{estimate_id}&select=id")
    item_ids = [i["id"] for i in items]
    if item_ids:
        # A line item that's already been invoiced against is real financial
        # history, not draft clutter -- deleting the estimate out from under
        # it would orphan the invoice's line reference and its "remaining to
        # invoice" math with no way to trace what it was ever billed against.
        # Archiving (is_archived) is the safe alternative for a version like
        # that; this only blocks a hard delete, never an archive.
        id_filter = ",".join(item_ids)
        invoiced = await db_get("invoice_line_items", f"?source_line_item_id=in.({id_filter})&select=id&limit=1")
        if invoiced:
            raise HTTPException(
                status_code=400,
                detail="Can't delete this estimate -- one or more of its line items has already been invoiced. Archive it instead to hide it without losing that history.",
            )

    # Saved first, and the delete stops here if it can't be -- see
    # deleted_records.py. Nothing below runs without a copy to restore from.
    await deleted_records.snapshot_estimate(estimate_id, current_user.name)

    if item_ids:
        await db_delete_query("estimate_line_items", f"?estimate_id=eq.{estimate_id}")

    await db_delete("estimates", estimate_id)
    return {"ok": True}


@router.post("/{estimate_id}/duplicate", response_model=EstimateOut)
async def duplicate_estimate(estimate_id: str, _: CurrentUser = Depends(get_current_user)):
    originals = await db_get("estimates", f"?id=eq.{estimate_id}")
    if not originals:
        raise HTTPException(status_code=404, detail="Estimate not found")
    original = originals[0]
    siblings = await db_get(
        "estimates", f"?project_id=eq.{original['project_id']}&select=version&order=version.desc&limit=1"
    )
    next_version = (siblings[0]["version"] + 1) if siblings else 1

    new_estimate = (
        await db_post(
            "estimates",
            {
                "project_id": original["project_id"],
                "version": next_version,
                "status": "draft",
                "title": original.get("title"),
                "notes_internal": original.get("notes_internal"),
                # Only when the column exists (migration 0094), so duplicating
                # never breaks on a database that hasn't run it yet.
                **({"internal_title": original.get("internal_title")} if "internal_title" in original else {}),
                "approval_deadline": original.get("approval_deadline"),
                "introductory_text": original.get("introductory_text"),
                "closing_text": original.get("closing_text") or DEFAULT_CLOSING_TEXT,
                # Only when the column exists (migration 0082), so duplicating
                # never breaks on a database that hasn't run it yet.
                **({"group_order": original["group_order"]} if "group_order" in original else {}),
            },
        )
    )[0]

    items = await db_get("estimate_line_items", f"?estimate_id=eq.{estimate_id}&order=sort_order.asc")
    if items:
        await db_post_many(
            "estimate_line_items",
            [
                {
                    "estimate_id": new_estimate["id"],
                    "cost_code_id": item.get("cost_code_id"),
                    "group_name": item.get("group_name"),
                    "bucket": item.get("bucket"),
                    "title": item.get("title"),
                    "description": item.get("description"),
                    "quantity": item.get("quantity"),
                    "unit": item.get("unit"),
                    "unit_cost": item.get("unit_cost"),
                    "cost_type": item.get("cost_type"),
                    "builder_cost": item.get("builder_cost"),
                    "markup_type": item.get("markup_type"),
                    "markup_value": item.get("markup_value"),
                    "owner_price": item.get("owner_price"),
                    "notes_internal": item.get("notes_internal"),
                    "notes_external": item.get("notes_external"),
                    "sort_order": item.get("sort_order"),
                }
                for item in items
            ],
        )
    await _recalc_estimate_totals(new_estimate["id"])
    full = await db_get("estimates", f"?id=eq.{new_estimate['id']}&select=*,projects(name,address)")
    return full[0]


@router.get("/{estimate_id}/items", response_model=list[LineItemOut])
async def list_line_items(estimate_id: str, _: CurrentUser = Depends(get_current_user)):
    return await line_items.list_items("estimate_id", estimate_id)


@router.post("/{estimate_id}/items", response_model=LineItemOut)
async def create_line_item(estimate_id: str, body: LineItemCreate, _: CurrentUser = Depends(get_current_user)):
    item = await line_items.create_item("estimate_id", estimate_id, body)
    await _recalc_estimate_totals(estimate_id)
    return item


@router.patch("/{estimate_id}/items/{item_id}", response_model=LineItemOut)
async def update_line_item(
    estimate_id: str, item_id: str, body: LineItemUpdate, _: CurrentUser = Depends(get_current_user)
):
    item = await line_items.update_item(item_id, body)
    await _recalc_estimate_totals(estimate_id)
    return item


@router.delete("/{estimate_id}/items/{item_id}")
async def delete_line_item(estimate_id: str, item_id: str, _: CurrentUser = Depends(get_current_user)):
    await line_items.delete_item(item_id)
    await _recalc_estimate_totals(estimate_id)
    return {"ok": True}


GROUP_LABEL_FALLBACK = "Ungrouped"

# Mirrors BUCKET_LABEL in frontend/src/components/estimates/useGroupedLineItemDrag.ts --
# the worksheet shows an item with no group_name under its bucket heading
# (Construction/PM Fee/Allowance) instead of a literal "Ungrouped", so the
# export falls back the same way before giving up and using the fallback.
BUCKET_LABEL = {"pm_fee": "PM Fee", "construction": "Construction", "allowance": "Allowance"}


def order_groups(groups: dict[str, list[dict]], saved_order: Optional[list]) -> dict[str, list[dict]]:
    """The groups in the order the worksheet shows them: the saved group order
    first, then any group not in it (a brand-new one) in the order its first item
    appears. Same rule as the worksheet, so the PDF/Excel match the screen."""
    saved = [k for k in (saved_order or []) if k in groups]
    rest = [k for k in groups if k not in saved]
    return {k: groups[k] for k in saved + rest}


async def _gather_export_data(estimate_id: str):
    estimates = await db_get("estimates", f"?id=eq.{estimate_id}&select=*,projects(name,address,clients(first_name,last_name))")
    if not estimates:
        raise HTTPException(status_code=404, detail="Estimate not found")
    estimate = estimates[0]
    items = await db_get(
        "estimate_line_items", f"?estimate_id=eq.{estimate_id}&order=sort_order.asc&select=*,cost_codes(code,name)"
    )
    groups: dict[str, list[dict]] = {}
    for item in items:
        key = item.get("group_name") or BUCKET_LABEL.get(item.get("bucket")) or GROUP_LABEL_FALLBACK
        groups.setdefault(key, []).append(item)
    return estimate, order_groups(groups, estimate.get("group_order"))


@router.get("/{estimate_id}/export/pdf")
async def export_estimate_pdf(estimate_id: str, _: CurrentUser = Depends(get_current_user)):
    estimate, groups = await _gather_export_data(estimate_id)
    project = estimate.get("projects") or {}
    breadcrumb = breadcrumb_for(project)
    project_name = client_facing_project_name(project)

    buf = io.BytesIO()
    # Slightly tighter side margins than reportlab's 1in default (0.6in,
    # matching the density of the BuilderTrend reference proposal) --
    # PAGE_WIDTH is the one number every table's colWidths below is sized
    # against, so a table summing to less than this leaves a lopsided gap on
    # the right, and one summing to more silently overflows the margin. Both
    # happened before this pass (the two-column breadcrumb/print-date row
    # summed to 7.2in against a 6.5in page -- overflowing the right margin --
    # while the line-item table summed to only 6.4in, leaving a stray gap).
    doc = SimpleDocTemplate(
        buf, pagesize=letter, topMargin=0.5 * inch, bottomMargin=0.5 * inch, leftMargin=SIDE_MARGIN, rightMargin=SIDE_MARGIN
    )
    PAGE_WIDTH = letter[0] - 2 * SIDE_MARGIN
    s = build_styles()
    # Estimate-only extras -- the grouped-item bands (title left, subtotal
    # right) aren't a shape any other export needs, so they stay local
    # rather than joining the shared style dict every export pulls from.
    group_header = ParagraphStyle("group_header", parent=s["body"], fontSize=10, fontName="Helvetica-Bold", textColor=colors.white)
    group_subtotal = ParagraphStyle("group_subtotal", parent=group_header, alignment=2)
    body = s["body"]

    elements = build_letterhead(s, PAGE_WIDTH, breadcrumb)
    title_text = _xml_escape(client_facing_estimate_title(estimate, f"Proposal for {breadcrumb}"))
    elements.append(Paragraph(title_text, s["title"]))
    address = (project.get("address") or "").strip() or project_name
    if address:
        elements.append(Paragraph(_xml_escape(address), s["address"]))
    elements.append(HRFlowable(width="100%", thickness=0.75, color=colors.lightgrey, spaceAfter=12))

    intro = estimate.get("introductory_text")
    if intro:
        elements.append(Paragraph(rich_text_to_pdf_markup(intro), body))
        elements.append(Spacer(1, 8))

    for group_name, items in groups.items():
        group_subtotal_value = sum(item.get("owner_price") or 0 for item in items)
        # A shaded, full-width band per group (title left, subtotal right) --
        # gives each section clear visual separation and a running subtotal,
        # instead of a plain bold heading floating with no boundary, and
        # reuses the same brand-brown/cream pairing as the item table's own
        # header row so the two read as one cohesive block, not two
        # differently-styled pieces stacked on top of each other.
        group_band = Table(
            [[Paragraph(_xml_escape(group_name.upper()), group_header), Paragraph(money(group_subtotal_value), group_subtotal)]],
            colWidths=[PAGE_WIDTH * 0.7, PAGE_WIDTH * 0.3],
        )
        group_band.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), branding.BRAND_BROWN),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (0, 0), 6),
                    ("RIGHTPADDING", (-1, 0), (-1, 0), 6),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        elements.append(group_band)

        # Client-facing figures only -- unit_cost/builder_cost are internal
        # margin data and must never appear on anything a client sees. "Unit
        # Price" here is a derived per-unit client price (owner_price /
        # quantity), the same thing BuilderTrend's export shows, not the
        # builder's cost. Cost codes are internal categorization -- title only.
        rows = []
        for item in items:
            qty = item.get("quantity") or 0
            owner_price = item.get("owner_price") or 0
            client_unit_price = (owner_price / qty) if qty else owner_price
            rows.append((item.get("title"), line_items.client_text(item), qty, item.get("unit"), client_unit_price, owner_price))
        elements.append(build_line_items_table(s, PAGE_WIDTH, rows))
        elements.append(Spacer(1, 12))

    total = estimate.get("grand_total_owner_price") or 0
    elements.append(Spacer(1, 4))
    elements.append(build_totals_band(s, PAGE_WIDTH, [("Total Price", money(total), True)]))
    elements.append(Spacer(1, 16))

    closing = estimate.get("closing_text") or DEFAULT_CLOSING_TEXT
    elements.append(Paragraph(rich_text_to_pdf_markup(closing), body))
    elements.append(Spacer(1, 6))

    elements.append(Spacer(1, 20))
    elements.append(Paragraph("Signature: _______________________________________", body))
    elements.append(Spacer(1, 10))
    elements.append(Paragraph("Date: _______________________________________", body))
    elements.append(Spacer(1, 10))
    elements.append(Paragraph("Print Name: _______________________________________", body))

    doc.build(elements, canvasmaker=NumberedCanvas)
    pdf_bytes = buf.getvalue()
    buf.close()

    filename = f"proposal-{project_name or 'estimate'}-v{estimate['version']}-{export_stamp()}.pdf".replace(" ", "-")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{estimate_id}/export/excel")
async def export_estimate_excel(estimate_id: str, _: CurrentUser = Depends(get_current_user)):
    estimate, groups = await _gather_export_data(estimate_id)
    project = estimate.get("projects") or {}
    project_name = client_facing_project_name(project)

    wb = Workbook()
    ws = wb.active
    ws.title = "Proposal"
    header_font = Font(bold=True)

    ws.append([client_facing_estimate_title(estimate, f"Proposal for {project_name}")])
    ws["A1"].font = Font(bold=True, size=14)
    ws.append([])

    # Builder Cost rides along here only -- this internal Excel copy is for
    # Brent's own use, unlike the client-facing PDF (which still never shows
    # cost/margin data). Tracked as we go since the estimate row itself only
    # stores the client-price grand total, not a total builder cost.
    total_builder_cost = 0.0
    for group_name, items in groups.items():
        ws.append([group_name])
        ws.cell(row=ws.max_row, column=1).font = header_font
        ws.append(["Item", "Description", "Qty", "Unit", "Unit Price", "Price", "Builder Cost"])
        for cell in ws[ws.max_row]:
            cell.font = header_font
        for item in items:
            # "Unit Price" is a derived client per-unit price (owner_price /
            # quantity), not the builder's cost -- that's the separate
            # Builder Cost column.
            qty = item.get("quantity") or 0
            owner_price = item.get("owner_price") or 0
            builder_cost = item.get("builder_cost") or 0
            client_unit_price = (owner_price / qty) if qty else owner_price
            total_builder_cost += builder_cost
            ws.append(
                [
                    item.get("title"),
                    line_items.client_text(item),
                    item.get("quantity"),
                    item.get("unit"),
                    client_unit_price,
                    owner_price,
                    builder_cost,
                ]
            )
        ws.append([])

    ws.append(["", "", "", "", "Total", estimate.get("grand_total_owner_price") or 0, round(total_builder_cost, 2)])
    ws.cell(row=ws.max_row, column=5).font = header_font
    ws.cell(row=ws.max_row, column=6).font = header_font
    ws.cell(row=ws.max_row, column=7).font = header_font

    for col, width in zip("ABCDEFG", [28, 40, 8, 8, 12, 12, 12]):
        ws.column_dimensions[col].width = width

    buf = io.BytesIO()
    wb.save(buf)
    excel_bytes = buf.getvalue()
    buf.close()

    filename = f"proposal-{project_name or 'estimate'}-v{estimate['version']}-{export_stamp()}.xlsx".replace(" ", "-")
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
