import re
from datetime import date
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException

from .. import calendar_events
from ..agent_bots import AgentMentionContext, record_agent_mentions
from ..deps import CurrentUser, get_current_user
from ..mentions import create_mention_notifications
from ..project_phases import merge_custom_phases
from ..schemas.invoices import InvoiceableItemOut
from ..schemas.projects import (
    CostCodeItemOut,
    CostCodeVarianceOut,
    CostCodeVarianceRow,
    CustomPhaseCreate,
    FinancialSummaryOut,
    PhaseDateUpdate,
    PhaseProgressOut,
    PhaseProgressRow,
    ProjectBoardLayoutOut,
    ProjectBoardLayoutUpdate,
    ProjectCreate,
    ProjectNoteCreate,
    ProjectNoteOut,
    ProjectOut,
    ProjectUpdate,
)
from .. import change_log
from ..supabase_client import db_delete, db_delete_query, db_get, db_patch, db_post

router = APIRouter(prefix="/projects", tags=["projects"])

# (auto_kind, title) for the two dates on the project's own Project Details
# card -- each keeps exactly one calendar_events row in sync so it shows up
# on that project's Schedule calendar without anyone having to add it by hand.
_DATE_MILESTONES = {
    "start_date": ("project_start", "Project Start"),
    "estimated_completion": ("project_completion", "Estimated Completion"),
}


async def _sync_project_dates(project_id: str, updates: dict) -> None:
    for field, (auto_kind, title) in _DATE_MILESTONES.items():
        if field in updates:
            await calendar_events.sync_auto_event(project_id, auto_kind, title, updates[field])


async def _get_invoicing_estimate(project_id: str, select: str) -> Optional[dict]:
    """The estimate invoicing (financial-summary, the "Add from Estimate"
    picker) should be measured against -- the highest-version APPROVED
    estimate if one exists, since that's what the client actually signed
    off on. Falls back to the highest version overall only when nothing has
    been approved yet (early in the sales process, before there's anything
    better to reference). Previously this always took the highest version
    number regardless of status, which meant an in-progress draft revision
    could silently shadow an already-approved contract for invoicing
    purposes -- a real bug, not a deliberate design choice.

    Excludes archived estimates -- archiving (added after this function was
    written) is meant for hiding old/superseded drafts from the list, not
    for removing an estimate from being the thing invoicing is measured
    against. Without this filter, archiving whichever version happens to
    be highest would silently make this function fall through to a stale
    lower version instead, quietly changing the contract total everything
    else here is validated against."""
    approved = await db_get(
        "estimates",
        f"?project_id=eq.{project_id}&status=eq.approved&is_archived=eq.false&order=version.desc&limit=1&select={select}",
    )
    if approved:
        return approved[0]
    latest = await db_get(
        "estimates", f"?project_id=eq.{project_id}&is_archived=eq.false&order=version.desc&limit=1&select={select}"
    )
    return latest[0] if latest else None


@router.get("", response_model=list[ProjectOut])
async def list_projects(
    include_archived: bool = False, _: CurrentUser = Depends(get_current_user)
):
    query = "?order=created_at.desc&select=*,clients(id,first_name,last_name,preferred_contact_method,is_advocate,is_repeat_client,notes),sms_contacts(id,phone_number,name)"
    if not include_archived:
        query += "&is_archived=eq.false"
    return await db_get("projects", query)


@router.post("", response_model=ProjectOut)
async def create_project(body: ProjectCreate, _: CurrentUser = Depends(get_current_user)):
    data = body.model_dump(exclude_none=True)
    # The projects table requires an address (NOT NULL), but a job doesn't always
    # have one yet (a lead, a commercial space). A blank address is stored as an
    # empty string instead of failing the save.
    data.setdefault("address", "")
    rows = await db_post("projects", data)
    project_id = rows[0]["id"]
    await _sync_project_dates(project_id, data)
    full = await db_get("projects", f"?id=eq.{project_id}&select=*,clients(id,first_name,last_name,preferred_contact_method,is_advocate,is_repeat_client,notes),sms_contacts(id,phone_number,name)")
    return full[0]


# Registered before /{project_id} -- a literal path segment must be declared
# ahead of a competing parameterized route or FastAPI matches "board-layout"
# as if it were a project_id and routes it to get_project/get 404 instead.
@router.get("/board-layout", response_model=ProjectBoardLayoutOut)
async def get_board_layout(current_user: CurrentUser = Depends(get_current_user)):
    rows = await db_get(
        "project_board_layout", f"?user_id=eq.{current_user.id}&select=status_order,collapsed_statuses"
    )
    if rows:
        return ProjectBoardLayoutOut(**rows[0])
    return ProjectBoardLayoutOut()


@router.put("/board-layout", response_model=ProjectBoardLayoutOut)
async def update_board_layout(body: ProjectBoardLayoutUpdate, current_user: CurrentUser = Depends(get_current_user)):
    updates = body.model_dump(exclude_unset=True)
    existing = await db_get(
        "project_board_layout", f"?user_id=eq.{current_user.id}&select=id,status_order,collapsed_statuses"
    )
    if existing:
        merged = {**existing[0], **updates}
        await db_patch("project_board_layout", existing[0]["id"], updates)
    else:
        merged = {"status_order": [], "collapsed_statuses": [], **updates}
        try:
            await db_post("project_board_layout", {"user_id": current_user.id, **merged})
        except HTTPException as exc:
            # Two saves can both see "no row yet" and both insert. The unique
            # user_id constraint rejects the second; update the row that won.
            if "23505" not in str(exc.detail):
                raise
            existing = await db_get(
                "project_board_layout", f"?user_id=eq.{current_user.id}&select=id,status_order,collapsed_statuses"
            )
            if not existing:
                raise
            merged = {**existing[0], **updates}
            await db_patch("project_board_layout", existing[0]["id"], updates)
    return ProjectBoardLayoutOut(status_order=merged.get("status_order", []), collapsed_statuses=merged.get("collapsed_statuses", []))


@router.get("/{project_id}", response_model=ProjectOut)
async def get_project(project_id: str, _: CurrentUser = Depends(get_current_user)):
    rows = await db_get("projects", f"?id=eq.{project_id}&select=*,clients(id,first_name,last_name,preferred_contact_method,is_advocate,is_repeat_client,notes),sms_contacts(id,phone_number,name)")
    if not rows:
        raise HTTPException(status_code=404, detail="Project not found")
    return rows[0]


@router.patch("/{project_id}", response_model=ProjectOut)
async def update_project(project_id: str, body: ProjectUpdate, current_user: CurrentUser = Depends(get_current_user)):
    # exclude_unset (not exclude_none) -- the frontend sends an explicit null to
    # clear a field (e.g. clearing start_date), and that null has to reach the
    # database. exclude_none would silently drop it instead.
    updates = body.model_dump(exclude_unset=True)
    if "address" in updates and updates["address"] is None:
        updates["address"] = ""  # clearing the address blanks it; the column can't hold null
    before = await change_log.fetch_before("projects", project_id, updates.keys())
    await db_patch("projects", project_id, updates)
    await change_log.log_changes("projects", project_id, before, updates, current_user)
    await _sync_project_dates(project_id, updates)
    full = await db_get("projects", f"?id=eq.{project_id}&select=*,clients(id,first_name,last_name,preferred_contact_method,is_advocate,is_repeat_client,notes),sms_contacts(id,phone_number,name)")
    return full[0]


# Records that make up a project's financial history. A project that has any
# of these can't be hard-deleted -- same "don't let a delete destroy real
# financial history" rule invoices and change orders already follow. Set the
# project to Closed/Lost instead.
_FINANCIAL_HISTORY = (
    ("estimates", "estimate"),
    ("invoices", "invoice"),
    ("change_orders", "change order"),
    ("transactions", "transaction"),
)


@router.delete("/{project_id}")
async def delete_project(project_id: str, _: CurrentUser = Depends(get_current_user)):
    existing = await db_get("projects", f"?id=eq.{project_id}&select=id")
    if not existing:
        raise HTTPException(status_code=404, detail="Project not found")

    blockers = []
    for table, label in _FINANCIAL_HISTORY:
        rows = await db_get(table, f"?project_id=eq.{project_id}&select=id")
        if rows:
            blockers.append(f"{len(rows)} {label}{'' if len(rows) == 1 else 's'}")
    if blockers:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Can't delete a project that has {', '.join(blockers)} -- that's real financial history. "
                "Set its status to Closed or Lost instead."
            ),
        )

    # Tasks and notes don't cascade with the project, and leaving them behind
    # would strand orphaned "No job" tasks on the Task Board. Everything else
    # that points at a project (files, notifications, in-house sheet,
    # subcontractor items) cascades on its own, and messages/reminders
    # simply lose their project link.
    await db_delete_query("schedule_items", f"?project_id=eq.{project_id}")
    await db_delete_query("project_notes", f"?project_id=eq.{project_id}")
    await db_delete("projects", project_id)
    return {"ok": True}


@router.get("/{project_id}/phase-progress", response_model=PhaseProgressOut)
async def get_phase_progress(project_id: str, _: CurrentUser = Depends(get_current_user)):
    projects = await db_get("projects", f"?id=eq.{project_id}&select=current_phase,custom_phases")
    if not projects:
        raise HTTPException(status_code=404, detail="Project not found")
    phase_keys, _ = merge_custom_phases(projects[0].get("custom_phases") or [])
    manual_dates = await calendar_events.auto_dates_by_kind(project_id)

    # Every scheduled task for this project that's tagged with a
    # construction_phase -- the fixed source of truth the phase tracker
    # reasons over, not a separately-maintained target date. A task with no
    # construction_phase set (most existing tasks, until this feature gets
    # used) simply isn't counted against any phase.
    tasks = await db_get(
        "schedule_items",
        f"?project_id=eq.{project_id}&construction_phase=not.is.null&select=construction_phase,status,scheduled_start,scheduled_end",
    )
    by_phase: dict[str, list[dict]] = {}
    for t in tasks:
        by_phase.setdefault(t["construction_phase"], []).append(t)

    today = date.today().isoformat()
    rows = []
    for phase in phase_keys:
        phase_tasks = by_phase.get(phase, [])
        starts = [t["scheduled_start"] for t in phase_tasks if t.get("scheduled_start")]
        ends = [t["scheduled_end"] for t in phase_tasks if t.get("scheduled_end")]
        # "Behind schedule" per the real Schedule tab data: any task tagged
        # to this phase whose end date has passed without being marked
        # complete -- the same overdue definition the Task Board itself
        # already uses, just scoped to one phase's tasks instead of all of
        # them, so the alert can say WHICH phase is stuck.
        has_overdue = any(
            t.get("scheduled_end") and t["scheduled_end"] < today and t.get("status") != "complete"
            for t in phase_tasks
        )
        all_complete = bool(phase_tasks) and all(t.get("status") == "complete" for t in phase_tasks)
        rows.append(
            PhaseProgressRow(
                phase=phase,
                task_count=len(phase_tasks),
                has_overdue=has_overdue,
                all_complete=all_complete,
                earliest_start=min(starts) if starts else None,
                latest_end=max(ends) if ends else None,
                manual_date=manual_dates.get(f"phase:{phase}"),
            )
        )
    return PhaseProgressOut(current_phase=projects[0].get("current_phase"), phases=rows)


@router.put("/{project_id}/phase-progress/{phase}/date")
async def set_phase_date(project_id: str, phase: str, body: PhaseDateUpdate, _: CurrentUser = Depends(get_current_user)):
    """The Phase Tracker's own small date box per phase -- independent of any
    task, per Brent's ask that a calendar entry not default to being linked
    to one. Kept as a calendar_events row (auto_kind "phase:<phase>"), which
    is also how it shows up on the Schedule calendar."""
    projects = await db_get("projects", f"?id=eq.{project_id}&select=custom_phases")
    if not projects:
        raise HTTPException(status_code=404, detail="Project not found")
    phase_keys, phase_labels = merge_custom_phases(projects[0].get("custom_phases") or [])
    if phase not in phase_keys:
        raise HTTPException(status_code=400, detail="Unknown phase")
    label = phase_labels.get(phase, phase)
    await calendar_events.sync_auto_event(project_id, f"phase:{phase}", label, body.date)
    return {"ok": True}


def _slugify_phase_key(label: str, existing_keys: list[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "_", label.strip().lower()).strip("_") or "phase"
    key = base
    n = 2
    while key in existing_keys:
        key = f"{base}_{n}"
        n += 1
    return key


@router.post("/{project_id}/custom-phases", response_model=ProjectOut)
async def add_custom_phase(project_id: str, body: CustomPhaseCreate, _: CurrentUser = Depends(get_current_user)):
    """Inserts one one-off custom phase (e.g. "Roof") into this project's phase
    tracker, right after `body.after` -- appended to the project's own
    custom_phases delta list, never touching the app-wide default (see
    project_phases.merge_custom_phases and the migration's comment)."""
    projects = await db_get("projects", f"?id=eq.{project_id}&select=custom_phases")
    if not projects:
        raise HTTPException(status_code=404, detail="Project not found")
    custom_phases = projects[0].get("custom_phases") or []
    existing_keys, _ = merge_custom_phases(custom_phases)
    if body.after not in existing_keys:
        raise HTTPException(status_code=400, detail="Unknown anchor phase")
    if not body.label.strip():
        raise HTTPException(status_code=400, detail="Phase name is required")
    key = _slugify_phase_key(body.label, existing_keys)
    updated_custom_phases = custom_phases + [{"key": key, "label": body.label.strip(), "after": body.after}]
    await db_patch("projects", project_id, {"custom_phases": updated_custom_phases})
    full = await db_get("projects", f"?id=eq.{project_id}&select=*,clients(id,first_name,last_name,preferred_contact_method,is_advocate,is_repeat_client,notes),sms_contacts(id,phone_number,name)")
    return full[0]


@router.get("/{project_id}/financial-summary", response_model=FinancialSummaryOut)
async def get_financial_summary(project_id: str, _: CurrentUser = Depends(get_current_user)):
    projects = await db_get(
        "projects",
        f"?id=eq.{project_id}&select=checking_balance,credit_card_balance,pending_invoices_manual",
    )
    if not projects:
        raise HTTPException(status_code=404, detail="Project not found")
    project = projects[0]

    estimate = await _get_invoicing_estimate(project_id, select="id,grand_total_owner_price")
    owner_price = (estimate.get("grand_total_owner_price") or 0) if estimate else 0

    line_items = []
    if estimate:
        line_items = await db_get(
            "estimate_line_items", f"?estimate_id=eq.{estimate['id']}&select=builder_cost"
        )
    base_builder_cost = sum(i.get("builder_cost") or 0 for i in line_items)

    approved_cos = await db_get(
        "change_orders", f"?project_id=eq.{project_id}&status=eq.approved&select=owner_price,builder_cost"
    )
    co_owner_price = sum(c.get("owner_price") or 0 for c in approved_cos)
    co_builder_cost = sum(c.get("builder_cost") or 0 for c in approved_cos)

    owner_price += co_owner_price
    builder_cost = base_builder_cost + co_builder_cost
    profit = owner_price - builder_cost

    sub_items = await db_get("project_subcontractor_items", f"?project_id=eq.{project_id}&select=amount")
    contracted_to_subs = sum(i.get("amount") or 0 for i in sub_items)

    sub_transactions = await db_get(
        "transactions", f"?project_id=eq.{project_id}&subcontractor_id=not.is.null&select=amount"
    )
    paid_to_subs = sum(abs(t.get("amount") or 0) for t in sub_transactions)

    # Only invoices actually sent count toward "invoiced" -- a draft that
    # hasn't gone out yet, or one that's been voided, was previously summed
    # in here too, which quietly deflated remaining_to_invoice (the exact
    # number that pre-fills a new invoice's amount) and could cause real
    # under-invoicing.
    existing_invoices = await db_get(
        "invoices", f"?project_id=eq.{project_id}&status=in.(sent,partial,paid,overdue)&select=amount_due"
    )
    invoiced_to_date = sum(i.get("amount_due") or 0 for i in existing_invoices)

    return FinancialSummaryOut(
        owner_price=round(owner_price, 2),
        builder_cost=round(builder_cost, 2),
        profit=round(profit, 2),
        change_order_owner_price=round(co_owner_price, 2),
        change_order_builder_cost=round(co_builder_cost, 2),
        contracted_to_subs=round(contracted_to_subs, 2),
        paid_to_subs=round(paid_to_subs, 2),
        left_to_pay=round(contracted_to_subs - paid_to_subs, 2),
        invoiced_to_date=round(invoiced_to_date, 2),
        remaining_to_invoice=round(owner_price - invoiced_to_date, 2),
        checking_balance=project.get("checking_balance"),
        credit_card_balance=project.get("credit_card_balance"),
        pending_invoices_manual=project.get("pending_invoices_manual"),
    )


async def _approved_change_orders(project_id: str, select: str) -> list[dict]:
    return await db_get("change_orders", f"?project_id=eq.{project_id}&status=eq.approved&order=co_number.asc&select={select}")


@router.get("/{project_id}/invoiceable-items", response_model=list[InvoiceableItemOut])
async def get_invoiceable_items(project_id: str, _: CurrentUser = Depends(get_current_user)):
    """Backs the "Add line items to invoice" picker -- every line item on the
    project's current estimate (the highest-version APPROVED one if any
    exists, else the highest version overall -- see _get_invoicing_estimate)
    plus every line item on its APPROVED change orders (only approved ones
    are part of what the client owes). Both live in the same line-item
    table, so one query per parent and one shared invoiced-amount lookup
    covers them. Each row is annotated with how much of it has already been
    invoiced across every invoice for this project, not just the one being
    built right now -- computed live by summing invoice_line_items rather
    than trusting a stored running total, so it can never drift."""
    estimate = await _get_invoicing_estimate(project_id, select="id")
    items: list[tuple[str, str, dict]] = []  # (source_type, source_label, row)
    if estimate:
        est_items = await db_get(
            "estimate_line_items",
            f"?estimate_id=eq.{estimate['id']}&order=sort_order.asc&select=*,cost_codes(code,name)",
        )
        items += [("estimate", "Estimate", i) for i in est_items]

    cos = await _approved_change_orders(project_id, "id,co_number")
    if cos:
        co_by_id = {c["id"]: c for c in cos}
        co_items = await db_get(
            "estimate_line_items",
            f"?change_order_id=in.({','.join(co_by_id)})&order=sort_order.asc&select=*,cost_codes(code,name)",
        )
        co_items.sort(key=lambda i: (co_by_id[i["change_order_id"]].get("co_number") or 0, i.get("sort_order") or 0))
        items += [
            ("change_order", f"CO-{str(co_by_id[i['change_order_id']].get('co_number') or '?').zfill(3)}", i)
            for i in co_items
        ]
    if not items:
        return []

    item_ids = ",".join(row["id"] for _, _, row in items)
    invoice_items = await db_get(
        "invoice_line_items", f"?source_line_item_id=in.({item_ids})&select=source_line_item_id,amount"
    )
    invoiced_by_item: dict[str, float] = {}
    for ii in invoice_items:
        source_id = ii.get("source_line_item_id")
        if source_id:
            invoiced_by_item[source_id] = invoiced_by_item.get(source_id, 0) + (ii.get("amount") or 0)

    out = []
    for source_type, source_label, i in items:
        owner_price = i.get("owner_price") or 0
        invoiced_amount = round(invoiced_by_item.get(i["id"], 0), 2)
        invoiced_pct = round((invoiced_amount / owner_price) * 100, 2) if owner_price else 0.0
        out.append(
            InvoiceableItemOut(
                id=i["id"],
                source_type=source_type,
                source_label=source_label,
                title=i["title"],
                cost_code_id=i.get("cost_code_id"),
                cost_codes=i.get("cost_codes"),
                cost_type=i.get("cost_type") or "none",
                owner_price=owner_price,
                notes_external=i.get("notes_external"),
                invoiced_amount=invoiced_amount,
                invoiced_pct=invoiced_pct,
                remaining_amount=round(owner_price - invoiced_amount, 2),
            )
        )
    return out


@router.get("/{project_id}/cost-code-variance", response_model=CostCodeVarianceOut)
async def get_cost_code_variance(project_id: str, _: CurrentUser = Depends(get_current_user)):
    """Budget vs. actual vs. paid, broken down by cost code -- the whole-
    project total already exists in financial-summary, but that alone can't
    answer "why did this job run over" (drywall could be way under budget
    while electrical eats the difference, and a single project total hides
    that entirely) or "what's left to invoice" (paid, per cost code, is
    what actually answers that). Budgeted and client_price come from the
    same line items (builder_cost and owner_price respectively) fetched
    from the same authoritative estimate financial-summary uses (see
    _get_invoicing_estimate) -- one internal cost, one what the client
    owes. Actual comes from real expense transactions tagged to this
    project, the same abs(amount)-for-expenses convention already used in
    dashboard.py's cash-position math; paid traces invoice_line_items back
    to the estimate line item each was built from."""
    estimate = await _get_invoicing_estimate(project_id, select="id")

    budgeted_by_code: dict[Optional[str], float] = {}
    # client_price is the same line items' owner_price (what the client
    # owes, markup included) instead of builder_cost -- shown alongside
    # in-house/budgeted so the two "what does this cost" figures sit next
    # to each other, rather than only the internal one being visible here.
    client_price_by_code: dict[Optional[str], float] = {}
    code_labels: dict[Optional[str], tuple[str, str]] = {}
    # The contract is the approved estimate PLUS its approved change orders,
    # and both store their items in the same table -- so a change order's
    # cost codes count toward budgeted / client price / paid exactly like an
    # estimate line's do.
    line_items: list[dict] = []
    if estimate:
        line_items += await db_get(
            "estimate_line_items",
            f"?estimate_id=eq.{estimate['id']}&select=id,cost_code_id,builder_cost,owner_price,cost_codes(code,name)",
        )
    approved_cos = await _approved_change_orders(project_id, "id,owner_price,builder_cost")
    if approved_cos:
        co_line_items = await db_get(
            "estimate_line_items",
            f"?change_order_id=in.({','.join(c['id'] for c in approved_cos)})&select=id,change_order_id,cost_code_id,builder_cost,owner_price,cost_codes(code,name)",
        )
        line_items += co_line_items
        # An approved CO with no line items (the original flat-price style)
        # still adds to the contract -- count it under "No cost code" so the
        # totals here reconcile with financial-summary instead of silently
        # dropping it.
        cos_with_items = {i["change_order_id"] for i in co_line_items}
        for co in approved_cos:
            if co["id"] not in cos_with_items:
                budgeted_by_code[None] = budgeted_by_code.get(None, 0) + (co.get("builder_cost") or 0)
                client_price_by_code[None] = client_price_by_code.get(None, 0) + (co.get("owner_price") or 0)
                code_labels.setdefault(None, ("—", "No cost code"))
    for item in line_items:
        cc_id = item.get("cost_code_id")
        budgeted_by_code[cc_id] = budgeted_by_code.get(cc_id, 0) + (item.get("builder_cost") or 0)
        client_price_by_code[cc_id] = client_price_by_code.get(cc_id, 0) + (item.get("owner_price") or 0)
        cc = item.get("cost_codes")
        code_labels[cc_id] = (cc["code"], cc["name"]) if cc else ("—", "No cost code")

    actual_by_code: dict[Optional[str], float] = {}
    transactions = await db_get(
        "transactions",
        f"?project_id=eq.{project_id}&transaction_type=eq.expense&select=cost_code_id,amount,cost_codes(code,name)",
    )
    for t in transactions:
        cc_id = t.get("cost_code_id")
        actual_by_code[cc_id] = actual_by_code.get(cc_id, 0) + abs(t.get("amount") or 0)
        if cc_id not in code_labels:
            cc = t.get("cost_codes")
            code_labels[cc_id] = (cc["code"], cc["name"]) if cc else ("—", "No cost code")

    # Paid: proportionally attribute each invoice's amount_paid across its
    # own line items -- not just invoices whose status literally says
    # "paid". A partially-paid invoice already represents real money
    # received, and its status might not have been flipped to "paid" yet,
    # so gating on status alone would under-count. Roll each line item's
    # share up to whichever cost code its SOURCE estimate line item
    # belongs to; a manually-typed invoice line with no source_line_item_id
    # can't be attributed to any cost code and is simply excluded here.
    paid_by_code: dict[Optional[str], float] = {}
    if line_items:
        line_item_to_code = {item["id"]: item.get("cost_code_id") for item in line_items}
        invoices = await db_get("invoices", f"?project_id=eq.{project_id}&select=id,amount_due,amount_paid")
        if invoices:
            paid_fraction_by_invoice = {
                inv["id"]: min((inv.get("amount_paid") or 0) / inv["amount_due"], 1) if inv.get("amount_due") else 0
                for inv in invoices
            }
            invoice_ids = ",".join(inv["id"] for inv in invoices)
            inv_items = await db_get(
                "invoice_line_items",
                f"?invoice_id=in.({invoice_ids})&select=invoice_id,source_line_item_id,amount",
            )
            for it in inv_items:
                source_id = it.get("source_line_item_id")
                if not source_id or source_id not in line_item_to_code:
                    continue
                cc_id = line_item_to_code[source_id]
                fraction = paid_fraction_by_invoice.get(it["invoice_id"], 0)
                paid_by_code[cc_id] = paid_by_code.get(cc_id, 0) + (it.get("amount") or 0) * fraction

    rows: list[CostCodeVarianceRow] = []
    for cc_id in set(budgeted_by_code) | set(actual_by_code) | set(paid_by_code):
        budgeted = round(budgeted_by_code.get(cc_id, 0), 2)
        actual = round(actual_by_code.get(cc_id, 0), 2)
        code, name = code_labels.get(cc_id, ("—", "No cost code"))
        rows.append(
            CostCodeVarianceRow(
                cost_code_id=cc_id,
                code=code,
                name=name,
                budgeted=budgeted,
                client_price=round(client_price_by_code.get(cc_id, 0), 2),
                actual=actual,
                variance=round(actual - budgeted, 2),
                variance_pct=round(((actual - budgeted) / budgeted) * 100, 1) if budgeted else None,
                paid=round(paid_by_code.get(cc_id, 0), 2),
            )
        )
    # Worst overage first -- the whole point of this report is "what's
    # blowing the budget," not an alphabetical cost-code listing.
    rows.sort(key=lambda r: r.variance, reverse=True)

    return CostCodeVarianceOut(
        estimate_id=estimate["id"] if estimate else None,
        rows=rows,
        total_budgeted=round(sum(r.budgeted for r in rows), 2),
        total_client_price=round(sum(r.client_price for r in rows), 2),
        total_actual=round(sum(r.actual for r in rows), 2),
        total_variance=round(sum(r.variance for r in rows), 2),
        total_paid=round(sum(r.paid for r in rows), 2),
    )


@router.get("/{project_id}/cost-code-items", response_model=list[CostCodeItemOut])
async def get_cost_code_items(
    project_id: str, cost_code_id: Optional[str] = None, _: CurrentUser = Depends(get_current_user)
):
    """Backs clicking a Budget-vs-actual row -- the actual line item(s) (from
    the current estimate and/or its approved change orders) that rolled up
    into that row's aggregated numbers, in full detail. Same "current
    estimate + approved change orders" source set get_cost_code_variance
    rolls up, just returned as raw items instead of summed. cost_code_id
    omitted/empty matches the "No cost code" row."""
    select = "id,title,description,quantity,unit,unit_cost,cost_type,builder_cost,markup_type,markup_value,owner_price,notes_internal,notes_external,cost_codes(code,name)"
    code_filter = f"&cost_code_id=eq.{cost_code_id}" if cost_code_id else "&cost_code_id=is.null"

    out: list[CostCodeItemOut] = []
    estimate = await _get_invoicing_estimate(project_id, select="id")
    if estimate:
        est_items = await db_get("estimate_line_items", f"?estimate_id=eq.{estimate['id']}{code_filter}&select={select}")
        out += [CostCodeItemOut(source_label="Estimate", **i) for i in est_items]

    approved_cos = await _approved_change_orders(project_id, "id,co_number")
    if approved_cos:
        co_by_id = {c["id"]: c for c in approved_cos}
        co_items = await db_get(
            "estimate_line_items",
            f"?change_order_id=in.({','.join(co_by_id)}){code_filter}&select=change_order_id,{select}",
        )
        for i in co_items:
            co = co_by_id[i.pop("change_order_id")]
            out.append(CostCodeItemOut(source_label=f"CO-{str(co.get('co_number') or '?').zfill(3)}", **i))
    return out


@router.get("/{project_id}/notes", response_model=list[ProjectNoteOut])
async def list_project_notes(project_id: str, _: CurrentUser = Depends(get_current_user)):
    return await db_get("project_notes", f"?project_id=eq.{project_id}&order=created_at.desc")


@router.post("/{project_id}/notes", response_model=ProjectNoteOut)
async def create_project_note(
    project_id: str,
    body: ProjectNoteCreate,
    background_tasks: BackgroundTasks,
    current_user: CurrentUser = Depends(get_current_user),
):
    rows = await db_post("project_notes", {"project_id": project_id, **body.model_dump()})
    note = rows[0]
    proj = await db_get("projects", f"?id=eq.{project_id}&select=name")
    project_name = proj[0]["name"].split("|")[0].strip() if proj else "a project"
    author = current_user.name or current_user.email
    # Human notifications keep their existing error behavior. Bot delivery is
    # recorded either way, and record_agent_mentions never raises, so a
    # missing agent_mentions table cannot turn a saved note into an error.
    try:
        await create_mention_notifications(
            content=body.content,
            project_id=project_id,
            source_type="project_note",
            source_id=note["id"],
            message=f"{author} mentioned you in a note on {project_name}",
            exclude_user_id=current_user.id,
        )
    finally:
        await record_agent_mentions(
            AgentMentionContext(
                comment_id=note["id"],
                source_type="project_note",
                author=author,
                author_id=current_user.id,
                text=body.content,
                created_at=note.get("created_at") or "",
                link_path=f"/projects/{project_id}?tab=Notes",
                project_id=project_id,
                project_name=project_name if proj else None,
            ),
            background_tasks,
        )
    return note
