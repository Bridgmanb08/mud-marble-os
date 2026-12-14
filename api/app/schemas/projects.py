from typing import Optional

from pydantic import BaseModel, Field, model_validator

_CLIENT_NAME = (
    "Client-facing project name. Proposals and invoices print the text before a |. "
    "Keep profit, margin, $/SF, and other internal pricing out of it."
)
_INTERNAL_TITLE = "Team-only name. Shown on internal lists. Never printed for a client."
_INTERNAL_NOTES = "Team-only notes. Never printed for a client."

from ..date_validation import check_date_order
from .sms_contacts import SmsContactBrief


class ProjectCreate(BaseModel):
    name: str = Field(description=_CLIENT_NAME)
    internal_title: Optional[str] = Field(None, description=_INTERNAL_TITLE)
    address: Optional[str] = None
    zip: Optional[str] = None
    status: str = "lead"
    project_type: Optional[str] = None
    start_date: Optional[str] = None
    estimated_completion: Optional[str] = None
    internal_notes: Optional[str] = Field(None, description=_INTERNAL_NOTES)
    city: Optional[str] = "Indianapolis"
    state: Optional[str] = "IN"
    client_id: Optional[str] = None
    foreman_id: Optional[str] = None
    contract_value: Optional[float] = None
    color: Optional[str] = None

    @model_validator(mode="after")
    def _validate_dates(self):
        check_date_order(self.start_date, self.estimated_completion, "Estimated completion date")
        return self


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, description=_CLIENT_NAME)
    internal_title: Optional[str] = Field(None, description=_INTERNAL_TITLE)
    address: Optional[str] = None
    zip: Optional[str] = None
    status: Optional[str] = None
    project_type: Optional[str] = None
    start_date: Optional[str] = None
    estimated_completion: Optional[str] = None
    internal_notes: Optional[str] = Field(None, description=_INTERNAL_NOTES)
    city: Optional[str] = None
    state: Optional[str] = None
    client_id: Optional[str] = None
    foreman_id: Optional[str] = None
    contract_value: Optional[float] = None
    health_status: Optional[str] = None
    is_archived: Optional[bool] = None
    color: Optional[str] = None
    checking_balance: Optional[float] = None
    credit_card_balance: Optional[float] = None
    pending_invoices_manual: Optional[float] = None
    current_phase: Optional[str] = None
    permit_structural_pulled: Optional[bool] = None
    permit_structural_date: Optional[str] = None
    permit_structural_number: Optional[str] = None
    permit_plumbing_pulled: Optional[bool] = None
    permit_plumbing_date: Optional[str] = None
    permit_plumbing_number: Optional[str] = None
    permit_electrical_pulled: Optional[bool] = None
    permit_electrical_date: Optional[str] = None
    permit_electrical_number: Optional[str] = None
    permit_hvac_pulled: Optional[bool] = None
    permit_hvac_date: Optional[str] = None
    permit_hvac_number: Optional[str] = None
    permit_ilp_pulled: Optional[bool] = None
    permit_ilp_date: Optional[str] = None
    permit_ilp_number: Optional[str] = None
    foundation_inspection_required: Optional[bool] = None
    foundation_inspection_date: Optional[str] = None
    foundation_inspection_number: Optional[str] = None
    dumpster_on_site: Optional[bool] = None
    dumpster_size: Optional[str] = None
    dumpster_supplier: Optional[str] = None

    @model_validator(mode="after")
    def _validate_dates(self):
        check_date_order(self.start_date, self.estimated_completion, "Estimated completion date")
        return self


class CustomPhase(BaseModel):
    key: str
    label: str
    after: str


class CustomPhaseCreate(BaseModel):
    label: str
    after: str


class ClientBrief(BaseModel):
    id: str
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    preferred_contact_method: Optional[str] = None
    is_advocate: bool = False
    is_repeat_client: bool = False
    notes: Optional[str] = None


class ProjectOut(BaseModel):
    id: str
    name: str = Field(description=_CLIENT_NAME)
    internal_title: Optional[str] = Field(None, description=_INTERNAL_TITLE)
    address: Optional[str] = None
    zip: Optional[str] = None
    status: str
    project_type: Optional[str] = None
    start_date: Optional[str] = None
    estimated_completion: Optional[str] = None
    internal_notes: Optional[str] = Field(None, description=_INTERNAL_NOTES)
    city: Optional[str] = None
    state: Optional[str] = None
    client_id: Optional[str] = None
    foreman_id: Optional[str] = None
    contract_value: Optional[float] = None
    health_status: Optional[str] = None
    is_archived: bool = False
    color: Optional[str] = None
    checking_balance: Optional[float] = None
    credit_card_balance: Optional[float] = None
    pending_invoices_manual: Optional[float] = None
    current_phase: Optional[str] = None
    permit_structural_pulled: bool = False
    permit_structural_date: Optional[str] = None
    permit_structural_number: Optional[str] = None
    permit_plumbing_pulled: bool = False
    permit_plumbing_date: Optional[str] = None
    permit_plumbing_number: Optional[str] = None
    permit_electrical_pulled: bool = False
    permit_electrical_date: Optional[str] = None
    permit_electrical_number: Optional[str] = None
    permit_hvac_pulled: bool = False
    permit_hvac_date: Optional[str] = None
    permit_hvac_number: Optional[str] = None
    permit_ilp_pulled: bool = False
    permit_ilp_date: Optional[str] = None
    permit_ilp_number: Optional[str] = None
    foundation_inspection_required: bool = False
    foundation_inspection_date: Optional[str] = None
    foundation_inspection_number: Optional[str] = None
    dumpster_on_site: bool = False
    dumpster_size: Optional[str] = None
    dumpster_supplier: Optional[str] = None
    custom_phases: list[CustomPhase] = []
    created_at: str
    clients: Optional[ClientBrief] = None
    sms_contacts: list[SmsContactBrief] = []


class FinancialSummaryOut(BaseModel):
    owner_price: float = 0
    builder_cost: float = 0
    profit: float = 0
    change_order_owner_price: float = 0
    change_order_builder_cost: float = 0
    contracted_to_subs: float = 0
    paid_to_subs: float = 0
    left_to_pay: float = 0
    invoiced_to_date: float = 0
    remaining_to_invoice: float = 0
    checking_balance: Optional[float] = None
    credit_card_balance: Optional[float] = None
    pending_invoices_manual: Optional[float] = None


class CostCodeVarianceRow(BaseModel):
    cost_code_id: Optional[str] = None
    code: str
    name: str
    budgeted: float = 0  # internal builder cost -- shown to the team as "In-House Number"
    # Same line item(s), owner_price instead of builder_cost -- what the
    # client owes (markup included), sitting right next to the in-house
    # figure so the two read together instead of client price only living
    # on the estimate itself.
    client_price: float = 0
    actual: float = 0
    variance: float = 0  # actual - budgeted; positive = over budget
    variance_pct: Optional[float] = None  # None when budgeted is 0 -- percent-over is meaningless with no budget
    # Client-facing $ actually received against this cost code's estimate
    # line item(s) so far -- proportionally attributed from each invoice's
    # amount_paid, not gated on invoice status literally being "paid". Not
    # directly comparable to budgeted/actual (those are internal builder
    # cost; this is what the client owes/has paid, markup included) -- it
    # answers a different question: what's left to invoice on this line.
    paid: float = 0


class CostCodeVarianceOut(BaseModel):
    estimate_id: Optional[str] = None
    rows: list[CostCodeVarianceRow] = []
    total_budgeted: float = 0
    total_client_price: float = 0
    total_actual: float = 0
    total_variance: float = 0
    total_paid: float = 0


class CostCodeBrief(BaseModel):
    code: str
    name: str


# Backs the Budget vs. actual table's row-click preview -- the real line
# item(s) (title, notes, builder cost, markup...) that rolled up into one
# aggregated cost-code row, so clicking a row shows what's actually behind
# that number instead of just the summed total. source_label says which
# document an item came from ("Estimate" or "CO-001"), since a cost code's
# items can span both.
class CostCodeItemOut(BaseModel):
    id: str
    source_label: str
    title: str
    description: Optional[str] = None
    quantity: float
    unit: Optional[str] = None
    unit_cost: float
    cost_type: str
    builder_cost: float
    markup_type: str
    markup_value: float
    owner_price: float
    notes_internal: Optional[str] = None
    notes_external: Optional[str] = None
    cost_codes: Optional[CostCodeBrief] = None


class ProjectNoteCreate(BaseModel):
    author: str
    note_type: str = "internal"
    content: str
    is_client_visible: bool = False


class ProjectNoteOut(ProjectNoteCreate):
    id: str
    project_id: str
    created_at: str


class ProjectBoardLayoutOut(BaseModel):
    # Empty means "use the app's default pipeline order" / "nothing
    # collapsed" -- the frontend already has that canonical order
    # (frontend/src/lib/projectStatuses.ts), so an empty list here isn't
    # ambiguous with "no preference saved yet".
    status_order: list[str] = []
    collapsed_statuses: list[str] = []


class ProjectBoardLayoutUpdate(BaseModel):
    status_order: Optional[list[str]] = None
    collapsed_statuses: Optional[list[str]] = None


class PhaseProgressRow(BaseModel):
    phase: str
    task_count: int = 0
    has_overdue: bool = False
    all_complete: bool = False
    earliest_start: Optional[str] = None
    latest_end: Optional[str] = None
    # A manually-entered date for this phase, independent of any task --
    # kept as a calendar_events row (auto_kind "phase:<phase>"), never a task.
    manual_date: Optional[str] = None


class PhaseProgressOut(BaseModel):
    current_phase: Optional[str] = None
    phases: list[PhaseProgressRow] = []


class PhaseDateUpdate(BaseModel):
    date: Optional[str] = None
