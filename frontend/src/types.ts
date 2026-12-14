// The seeded default keys from migration 0050_lead_stages.sql -- kept only
// as a reference for what ships out of the box. The real, current set of
// stages (which an admin can rename or add to from Leads.tsx's "Edit
// stages" flow) lives in the `lead_stages` table and is fetched at runtime
// via LeadStage below; `Lead.status` is a plain string, not this union, so
// a newly-added custom stage's key isn't a type error.
export type LeadStatus =
  | 'new'
  | 'stage_1'
  | 'stage_2'
  | 'stage_3'
  | 'stage_4'
  | 'stage_5'
  | 'stage_6_lost'
  | 'converted';

export interface LeadStage {
  id: string;
  key: string;
  label: string;
  sort_order: number;
  is_open: boolean;
  is_won: boolean;
  is_lost: boolean;
  created_at: string;
}

export interface ProjectBrief {
  name: string;
  address?: string | null;
  status?: string | null;
}

export interface SubcontractorBrief {
  company_name: string;
  trade: string | null;
}

export interface Task {
  id: string;
  project_id: string | null;
  title: string;
  assigned_to: string | null;
  assignees: string[];
  subcontractor_id: string | null;
  phase: string | null;
  // Which fixed construction phase (see lib/projectPhases.ts) this task
  // belongs to, for the project's phase tracker -- distinct from `phase`
  // above (an unrelated, pre-existing free-text label from cost codes).
  construction_phase: string | null;
  status: string;
  priority: string;
  position: number;
  manual_position: number | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  notes: string | null;
  is_milestone: boolean;
  is_punch_list: boolean;
  clarify_from: string | null;
  version: number;
  created_at: string;
  completed_at: string | null;
  projects: ProjectBrief | null;
  subcontractors: SubcontractorBrief | null;
  subtask_total: number;
  subtask_complete: number;
  comment_count: number;
  last_comment_author: string | null;
  last_comment_at: string | null;
  blocked: boolean;
  overdue: boolean;
}

export interface TaskSubtask {
  id: string;
  task_id: string;
  title: string;
  is_complete: boolean;
  position: number;
  created_at: string;
}

export interface TaskDependency {
  id: string;
  task_id: string;
  depends_on_id: string;
  created_at: string;
}

export interface CommentReaction {
  emoji: string;
  count: number;
  reacted_by_me: boolean;
  people: string[];
}

export interface TaskComment {
  id: string;
  task_id: string;
  author: string;
  content: string;
  created_at: string;
  reactions: CommentReaction[];
}

export interface BoardView {
  id: string;
  user_id: string;
  name: string;
  view_type: string;
  group_by: string | null;
  filters: Record<string, unknown>;
  sort_by: string | null;
  position: number;
  created_at: string;
}

export interface QuickReminder {
  id: string;
  created_by: string;
  assigned_to: string | null;
  project_id: string | null;
  message: string;
  is_done: boolean;
  created_at: string;
  dismissed_at: string | null;
}

export interface Subcontractor {
  id: string;
  company_name: string;
  trade: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  insurance_expiry: string | null;
  license_number: string | null;
  rating: number | null;
  preferred: boolean;
  w9_on_file: boolean;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  sms_contacts: SmsContactBrief[];
}

export interface SubEmailDraft {
  subject: string;
  body: string;
  to_email: string | null;
}

export interface SmsContactBrief {
  id: string;
  phone_number: string;
  name: string | null;
}

export interface ChangeOrderTypeBreakdown {
  key: string;
  label: string;
  count: number;
  total: number;
  pct: number;
}

export interface SpendCategory {
  code: string;
  total: number;
  count: number;
}

export interface ProjectPerformance {
  project_id: string;
  project_name: string;
  contract_value: number;
  co_total: number;
  co_count: number;
  status: string;
}

export interface ScorecardItem {
  key: string;
  label: string;
  value: string;
  target: string;
  status: 'good' | 'warn' | 'bad';
}

export interface SubcontractorCompliance {
  id: string;
  company_name: string;
  trade: string | null;
  contact_name: string | null;
  phone: string | null;
  w9_on_file: boolean;
  insurance_expiry: string | null;
  insurance_status: 'none' | 'ok' | 'expiring' | 'expired';
  rating: number | null;
  preferred: boolean;
  contracted_total: number;
  paid_total: number;
  on_time_rate: number | null;
}

export interface SubIntelligenceSummary {
  avg_project_value: number;
  project_count: number;
  overall_margin: number;
  co_approval_rate: number;
  co_approved_count: number;
  co_total_count: number;
  co_total_value: number;
  co_breakdown: ChangeOrderTypeBreakdown[];
  spend_by_category: SpendCategory[];
  project_performance: ProjectPerformance[];
  scorecard: ScorecardItem[];
  subcontractors: SubcontractorCompliance[];
}

export interface Estimate {
  id: string;
  project_id: string;
  version: number;
  status: string;
  /** Client-facing title. The only estimate name printed for a client. */
  title: string | null;
  /** Team-only name. Absent until migration 0094 has been run. */
  internal_title?: string | null;
  pm_fee_total: number | null;
  notes_internal: string | null;
  approval_deadline: string | null;
  introductory_text: string | null;
  closing_text: string | null;
  sent_at: string | null;
  last_viewed_at: string | null;
  grand_total_owner_price: number | null;
  construction_total_owner_price: number | null;
  allowance_total: number | null;
  is_archived: boolean | null;
  /** Group names top to bottom; undefined until the group_order column exists. */
  group_order?: string[];
  created_at: string;
  projects?: ProjectBrief;
}

// Change order items are the same shape -- a line item belongs to exactly one
// of an estimate or a change order.
export interface EstimateLineItem {
  id: string;
  estimate_id: string | null;
  change_order_id: string | null;
  cost_code_id: string | null;
  group_name: string | null;
  bucket: string;
  title: string;
  description: string | null;
  quantity: number;
  unit: string | null;
  unit_cost: number;
  unit_cost_labor: number | null;
  unit_cost_material: number | null;
  cost_type: string;
  builder_cost: number;
  markup_type: string;
  markup_value: number;
  owner_price: number;
  estimated_days: number | null;
  notes_internal: string | null;
  notes_external: string | null;
  sort_order: number;
  cost_codes: { code: string; name: string } | null;
}

export interface EstimateTemplate {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface EstimateTemplateItem {
  id: string;
  template_id: string;
  cost_code_id: string | null;
  group_name: string | null;
  bucket: string;
  title: string;
  description: string | null;
  quantity: number;
  unit: string | null;
  unit_cost: number;
  cost_type: string;
  builder_cost: number;
  markup_type: string;
  markup_value: number;
  owner_price: number;
  estimated_days: number | null;
  notes_internal: string | null;
  notes_external: string | null;
  sort_order: number;
  cost_codes: { code: string; name: string } | null;
}

export const TEMPLATE_IMPORT_FIELDS = [
  'title',
  'category',
  'cost_code',
  'quantity',
  'unit_cost',
  'markup',
  'markup_type',
  'description',
  'internal_notes',
] as const;

export type TemplateImportField = (typeof TEMPLATE_IMPORT_FIELDS)[number];

export interface ImportPreviewResponse {
  headers: string[];
  rows: Record<string, string>[];
  suggested_mapping: Record<TemplateImportField, string | null>;
  row_count: number;
}

export interface ImportCommitResponse {
  template: EstimateTemplate;
  item_count: number;
  dropped: string[];
}


export interface LineItemReference {
  id: string;
  estimate_id: string;
  project_name: string | null;
  project_status: string | null;
  estimate_version: number | null;
  estimate_created_at: string | null;
  title: string;
  description: string | null;
  quantity: number;
  unit: string | null;
  unit_cost: number;
  unit_cost_labor: number | null;
  unit_cost_material: number | null;
  cost_type: string;
  builder_cost: number;
  markup_type: string;
  markup_value: number;
  owner_price: number;
  estimated_days: number | null;
  notes_internal: string | null;
  notes_external: string | null;
  created_at: string;
}

export interface Invoice {
  id: string;
  project_id: string;
  title: string | null;
  invoice_number: string | null;
  invoice_type: string;
  amount_due: number;
  amount_paid: number | null;
  paid_date: string | null;
  due_date: string | null;
  notes_external: string | null;
  status: string;
  issued_at: string | null;
  created_at: string;
  projects: ProjectBrief | null;
}

export interface InvoiceLineItem {
  id: string;
  invoice_id: string;
  source_line_item_id: string | null;
  cost_code_id: string | null;
  title: string;
  description: string | null;
  pct_of_line_item: number | null;
  amount: number;
  sort_order: number;
  created_at: string;
  cost_codes: { code: string; name: string } | null;
}

// A row in the "Add line items to invoice" picker -- one per line item on the
// project's current estimate OR on one of its approved change orders (both
// are the same kind of line item), annotated with how much of it has already
// been invoiced across every invoice for the project so the picker can show a
// progress bar and cap what's left.
export interface InvoiceableItem {
  id: string;
  source_type: 'estimate' | 'change_order';
  source_label: string;
  title: string;
  cost_code_id: string | null;
  cost_codes: { code: string; name: string } | null;
  cost_type: string;
  owner_price: number;
  notes_external: string | null;
  invoiced_amount: number;
  invoiced_pct: number;
  remaining_amount: number;
}

export interface ChangeOrder {
  id: string;
  project_id: string;
  co_number: number | null;
  title: string;
  co_type: string;
  owner_price: number;
  builder_cost: number | null;
  description: string | null;
  notes_internal: string | null;
  discovered_by: string | null;
  status: string;
  sent_at: string | null;
  amount_paid?: number;
  paid_date?: string | null;
  created_at: string;
  projects: ProjectBrief | null;
  sop_breach: boolean;
}

export interface Transaction {
  id: string;
  project_id: string;
  transaction_date: string;
  vendor: string | null;
  transaction_type: string;
  amount: number;
  payment_source: string | null;
  cost_code_id: string | null;
  subcontractor_id: string | null;
  description: string | null;
  is_allowance: boolean;
  is_change_order: boolean;
  quickbooks_synced: boolean;
  notes: string | null;
  created_at: string;
  projects: ProjectBrief | null;
  cost_codes: { code: string; name: string } | null;
  subcontractors: { company_name: string; trade: string | null } | null;
}

export interface CostCode {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
  default_description: string | null;
}

export interface PersonTag {
  id: string;
  label: string;
  color: string;
  created_at: string;
}

export interface EstimateTextDefaults {
  id: string;
  introductory_text: string | null;
  closing_text: string | null;
  updated_at: string;
}

export interface ClientBrief {
  id: string;
  first_name: string | null;
  last_name: string | null;
  preferred_contact_method?: string | null;
  is_advocate?: boolean;
  is_repeat_client?: boolean;
  notes?: string | null;
}

export interface ClientProjectSummary {
  id: string;
  name: string;
  status: string;
  contract_value: number | null;
  invoiced_total: number;
  paid_total: number;
}

export interface CustomPhase {
  key: string;
  label: string;
  after: string;
}

export interface Foreman {
  id: string;
  name: string;
  color: string;
  sort_order: number;
}

export interface Project {
  id: string;
  /** Client-facing name. Proposals print the text before a |. */
  name: string;
  /** Team-only name. Absent until migration 0094 has been run. */
  internal_title?: string | null;
  address: string | null;
  zip: string | null;
  status: string;
  project_type: string | null;
  start_date: string | null;
  estimated_completion: string | null;
  internal_notes: string | null;
  city: string | null;
  state: string | null;
  client_id: string | null;
  foreman_id?: string | null;
  contract_value: number | null;
  health_status: string | null;
  is_archived: boolean;
  color: string | null;
  checking_balance: number | null;
  credit_card_balance: number | null;
  pending_invoices_manual: number | null;
  current_phase: string | null;
  permit_structural_pulled: boolean;
  permit_structural_date: string | null;
  permit_structural_number: string | null;
  permit_plumbing_pulled: boolean;
  permit_plumbing_date: string | null;
  permit_plumbing_number: string | null;
  permit_electrical_pulled: boolean;
  permit_electrical_date: string | null;
  permit_electrical_number: string | null;
  permit_hvac_pulled: boolean;
  permit_hvac_date: string | null;
  permit_hvac_number: string | null;
  permit_ilp_pulled: boolean;
  permit_ilp_date: string | null;
  permit_ilp_number: string | null;
  foundation_inspection_required: boolean;
  foundation_inspection_date: string | null;
  foundation_inspection_number: string | null;
  dumpster_on_site: boolean;
  dumpster_size: string | null;
  dumpster_supplier: string | null;
  custom_phases: CustomPhase[];
  created_at: string;
  clients: ClientBrief | null;
  sms_contacts: SmsContactBrief[];
}

export interface PhaseProgressRow {
  phase: string;
  task_count: number;
  has_overdue: boolean;
  all_complete: boolean;
  earliest_start: string | null;
  latest_end: string | null;
  manual_date: string | null;
}

export interface ProjectPhaseProgress {
  current_phase: string | null;
  phases: PhaseProgressRow[];
}

// A Schedule-calendar entry that is NOT a task -- see api/app/calendar_events.py.
// auto_kind is set only on the rows the backend keeps in sync itself
// (a project's Start/Estimated Completion date, a phase's manual date);
// null means a real free-standing event someone added by hand.
export interface CalendarEvent {
  id: string;
  project_id: string | null;
  title: string;
  notes: string | null;
  event_date: string;
  auto_kind: string | null;
  created_at: string;
  projects: { name: string } | null;
}

export interface ProjectBoardLayout {
  status_order: string[];
  collapsed_statuses: string[];
}

export interface LeadBoardLayout {
  stage_order: string[];
  collapsed_stages: string[];
}

export interface FinancialSummary {
  owner_price: number;
  builder_cost: number;
  profit: number;
  change_order_owner_price: number;
  change_order_builder_cost: number;
  contracted_to_subs: number;
  paid_to_subs: number;
  left_to_pay: number;
  invoiced_to_date: number;
  remaining_to_invoice: number;
  checking_balance: number | null;
  credit_card_balance: number | null;
  pending_invoices_manual: number | null;
}

export interface CostCodeVarianceRow {
  cost_code_id: string | null;
  code: string;
  name: string;
  budgeted: number;
  client_price: number;
  actual: number;
  variance: number;
  variance_pct: number | null;
  paid: number;
}

export interface CostCodeVariance {
  estimate_id: string | null;
  rows: CostCodeVarianceRow[];
  total_budgeted: number;
  total_client_price: number;
  total_actual: number;
  total_variance: number;
  total_paid: number;
}

// A single line item behind one Budget-vs-actual row -- read-only preview
// (clicking a cost-code row can show several of these, since more than one
// line item can share a cost code). source_label says which document it
// came from ("Estimate" or "CO-001").
export interface CostCodeItem {
  id: string;
  source_label: string;
  title: string;
  description: string | null;
  quantity: number;
  unit: string | null;
  unit_cost: number;
  cost_type: string;
  builder_cost: number;
  markup_type: string;
  markup_value: number;
  owner_price: number;
  notes_internal: string | null;
  notes_external: string | null;
  cost_codes: { code: string; name: string } | null;
}

export interface ProjectSubItem {
  id: string;
  project_id: string;
  subcontractor_id: string;
  description: string | null;
  amount: number;
  sort_order: number;
  source_line_item_id: string | null;
  builder_cost: number | null;
  confirmed: boolean;
  confirmed_at: string | null;
  created_at: string;
  subcontractors: { company_name: string; trade: string | null } | null;
}

export interface ProjectFile {
  id: string;
  project_id: string;
  uploaded_by: string | null;
  file_name: string;
  file_type: 'photo' | 'video' | 'plan' | 'other' | string;
  mime_type: string | null;
  size_bytes: number | null;
  storage_path: string;
  created_at: string;
  task_ids: string[];
  subitem_ids: string[];
}

export interface SubcontractorFile {
  id: string;
  subcontractor_id: string;
  uploaded_by: string | null;
  file_name: string;
  file_type: 'photo' | 'video' | 'plan' | 'other' | string;
  mime_type: string | null;
  size_bytes: number | null;
  storage_path: string;
  created_at: string;
}

export interface UploadUrlResponse {
  upload_url: string;
  storage_path: string;
}

export interface DownloadUrlResponse {
  download_url: string;
}

export interface ProjectNote {
  id: string;
  project_id: string;
  author: string;
  note_type: string;
  content: string;
  is_client_visible: boolean;
  created_at: string;
}

export interface Client {
  id: string;
  first_name: string;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  referral_name: string | null;
  referred_by_client_id: string | null;
  funding_type: string | null;
  preferred_contact_method: string | null;
  spouse_partner_name: string | null;
  notes: string | null;
  is_active: boolean;
  is_advocate: boolean;
  is_repeat_client: boolean;
  referral_gift_sent: boolean;
  referral_gift_description: string | null;
  lifetime_value: number | null;
  created_at: string | null;
  referred_by: ClientBrief | null;
  referred: ClientBrief[];
}

export interface Lead {
  id: string;
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  project_address: string | null;
  project_type: string | null;
  project_scope: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  confidence: number | null;
  estimated_revenue_min: number | null;
  estimated_revenue_max: number | null;
  projected_profit: number | null;
  budget_range_min: number | null;
  budget_range_max: number | null;
  lead_temp: string | null;
  referral_name: string | null;
  referred_by_client_id: string | null;
  referred_by: ClientBrief | null;
  converted_client_id: string | null;
  converted_project_id: string | null;
  vetting_score: number | null;
  notes: string | null;
  objections: string | null;
  last_contacted_at: string | null;
  created_at: string;
}

export interface LeadConvertResponse {
  client_id: string;
  project_id: string;
}

export interface WorkloadTaskBrief {
  id: string;
  title: string;
  priority: string;
  project_name: string | null;
  due_date: string | null;
}

export interface TeamWorkloadInsightsResponse {
  summaries: Record<string, string>;
}

export interface DashboardSummary {
  active_project_count: number;
  total_contract_value: number;
  total_collected: number;
  total_outstanding: number;
  pct_collected: number;
  open_change_orders: number;
  overdue_invoices: number;
  active_projects: {
    id: string;
    name: string;
    client_name: string | null;
    health_status: string | null;
    start_date: string | null;
    estimated_completion: string | null;
  }[];
  upcoming_tasks: {
    id: string;
    title: string;
    project_name: string | null;
    assigned_to: string | null;
    scheduled_end: string | null;
  }[];
  recent_activity: {
    id: string;
    author: string | null;
    note_type: string | null;
    project_name: string | null;
    content: string;
    created_at: string;
  }[];
  contractor_milestones: {
    id: string;
    title: string;
    project_name: string | null;
    assigned_to: string | null;
    scheduled_end: string | null;
    days_until_due: number | null;
    overdue: boolean;
  }[];
  client_communications: {
    project_id: string;
    project_name: string;
    last_contact_at: string | null;
    days_since_contact: number | null;
    overdue: boolean;
  }[];
  change_orders_action: {
    id: string;
    co_number: number | null;
    title: string;
    project_name: string | null;
    status: string;
    hours_since_sent: number | null;
    sop_breach: boolean;
  }[];
  ar_aging: { bucket: string; total: number; count: number }[];
  ar_aging_detail: {
    project_name: string;
    client_name: string | null;
    amount_outstanding: number;
    days_overdue: number;
  }[];
  project_profitability: {
    project_id: string;
    project_name: string;
    estimated: number;
    actual_spend: number;
    variance: number;
  }[];
  qbo_sync: { unsynced_count: number; total_count: number; most_recent_transaction_date: string | null };
  cash_position: { total_income: number; total_expense: number; net: number };
  alex_cost: { month_to_date_spend: number; monthly_target: number; pct_of_target: number };
  design_projects: {
    project_id: string;
    project_name: string;
    timeline_pct: number | null;
    task_completion_pct: number | null;
    at_risk: boolean;
  }[];
  team_workload: {
    user_id: string | null;
    name: string;
    incomplete_count: number;
    completed_this_week: number;
    overdue_count: number;
    top_tasks: WorkloadTaskBrief[];
  }[];
  jobs_overdue_to_close: {
    jobs: {
      project_id: string;
      project_name: string;
      status: string;
      estimated_completion: string | null;
      days_overdue: number;
      potential_revenue: number;
    }[];
    total_potential_revenue: number;
    construction_total: number;
    allowance_total: number;
    pm_fee_total: number;
  };
  lead_pipeline: {
    stages: { status: string; count: number; potential_revenue_min: number; potential_revenue_max: number }[];
    total_open_count: number;
    total_potential_revenue_min: number;
    total_potential_revenue_max: number;
  };
  subcontractor_risk: {
    total_active: number;
    missing_w9: number;
    insurance_expired: number;
    insurance_expiring_soon: number;
  };
  change_order_stats: {
    approved_count: number;
    rejected_count: number;
    pending_count: number;
    win_rate_pct: number;
    approved_revenue_total: number;
  };
  estimate_win_rate: {
    sent_count: number;
    approved_count: number;
    rejected_count: number;
    win_rate_pct: number;
    pipeline_value: number;
  };
  leads: {
    id: string;
    title: string;
    status: string;
    estimated_revenue_min: number | null;
    estimated_revenue_max: number | null;
    confidence: number | null;
  }[];
  clients: {
    id: string;
    name: string;
    is_advocate: boolean;
    is_repeat_client: boolean;
  }[];
  subcontractors: {
    id: string;
    company_name: string;
    trade: string | null;
    is_active: boolean;
    w9_on_file: boolean;
    insurance_expiry: string | null;
  }[];
}

export type WidgetId =
  | 'key_metrics'
  | 'active_project_health'
  | 'upcoming_tasks'
  | 'recent_activity'
  | 'fathom_import'
  | 'contractor_milestones'
  | 'client_communications'
  | 'change_orders_action'
  | 'ar_aging'
  | 'project_profitability'
  | 'qbo_sync'
  | 'cash_position'
  | 'alex_cost'
  | 'design_projects'
  | 'team_workload'
  | 'jobs_overdue_to_close'
  | 'lead_pipeline'
  | 'subcontractor_risk'
  | 'change_order_stats'
  | 'estimate_win_rate'
  | 'team_pulse'
  | 'weather'
  | 'project_timeline'
  | 'job_import'
  | 'rental_snapshot'
  | 'rental_collection'
  | 'rental_late'
  | 'rental_occupancy'
  | 'rental_renewals'
  | 'rental_visits';

export interface WidgetItem {
  id: WidgetId | string;
  visible: boolean;
}

export interface DashboardLayout {
  widgets: WidgetItem[];
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: string;
  is_admin: boolean;
  hide_rental_financials: boolean;
}

export interface UserDirectoryEntry {
  id: string;
  name: string;
}

export interface MentionDirectoryEntry {
  id: string;
  name: string;
  is_bot?: boolean;
  bot_role?: string | null;
}

export interface InboundMedia {
  id: string;
  from_phone: string;
  body: string | null;
  storage_path: string;
  mime_type: string | null;
  file_type: string;
  status: string;
  project_id: string | null;
  created_at: string;
}

export interface MessageThread {
  phone_number: string;
  contact_name: string | null;
  contact_trade: string | null;
  contact_id: string | null;
  linked_subcontractor_id: string | null;
  linked_project_id: string | null;
  last_body: string | null;
  last_direction: 'inbound' | 'outbound';
  last_created_at: string;
  message_count: number;
  pending_media_count: number;
}

export interface Message {
  id: string;
  phone_number: string;
  direction: 'inbound' | 'outbound';
  body: string | null;
  message_sid: string | null;
  status: string | null;
  error_code: string | null;
  project_id: string | null;
  project_name: string | null;
  sent_by: string | null;
  sent_by_name: string | null;
  storage_path: string | null;
  mime_type: string | null;
  file_type: string | null;
  error: string | null;
  created_at: string;
}

export interface AppNotification {
  id: string;
  type: string;
  source_type: string;
  source_id: string | null;
  project_id: string | null;
  message: string;
  is_read: boolean;
  created_at: string;
  projects: ProjectBrief | null;
}

export interface PulseCheckinCreate {
  workload_rating: number;
  feeling_stuck: boolean;
  stuck_note?: string;
  grateful_for?: string;
  win?: string;
}

export interface PulseCheckinOut {
  id: string;
  user_id: string;
  workload_rating: number;
  feeling_stuck: boolean;
  stuck_note: string | null;
  grateful_for: string | null;
  win: string | null;
  created_at: string;
}

export interface PulseMemberSummary {
  user_id: string;
  name: string;
  latest: PulseCheckinOut | null;
  days_since_checkin: number | null;
  trend: number[];
}

export interface PulseWinEntry {
  user_id: string;
  name: string;
  grateful_for: string | null;
  win: string | null;
  created_at: string;
}

export interface PulseTeamSummary {
  members: PulseMemberSummary[];
  avg_workload: number | null;
  stuck_count: number;
  responses_this_week: number;
  recent_wins: PulseWinEntry[];
}

export type CustomWidgetSource =
  | 'active_projects'
  | 'upcoming_tasks'
  | 'recent_activity'
  | 'contractor_milestones'
  | 'client_communications'
  | 'change_orders_action'
  | 'ar_aging_detail'
  | 'project_profitability'
  | 'design_projects'
  | 'leads'
  | 'clients'
  | 'subcontractors';

export interface CustomWidgetFilter {
  field: string;
  op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains';
  value: string | number | boolean;
}

export interface CustomWidgetSpec {
  source: CustomWidgetSource;
  filters: CustomWidgetFilter[];
  aggregation: 'count' | 'sum' | 'avg' | 'list';
  aggregation_field?: string | null;
}

export interface CustomWidget {
  id: string;
  title: string;
  spec: CustomWidgetSpec;
}

export interface NotificationSettings {
  id: string;
  smart_learning_enabled: boolean;
  visit_reminder_days: number;
  updated_at: string;
  updated_by: string | null;
}

export interface DailyWeather {
  date: string;
  condition: string;
  high_f: number;
  low_f: number;
  precipitation_chance: number | null;
}

export interface WeatherOut {
  condition: string;
  current_temp_f: number;
  daily: DailyWeather[];
}

export type ReportSource = 'transactions' | 'invoices' | 'change_orders' | 'projects';

export interface ReportFilter {
  field: string;
  op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains';
  value: string | number | boolean;
}

export interface ReportSpec {
  source: ReportSource;
  filters: ReportFilter[];
  group_by: string;
  aggregation: 'sum' | 'avg' | 'count';
  aggregation_field?: string | null;
  chart_type: 'bar' | 'line' | 'pie' | 'table';
}

export interface SavedReport {
  id: string;
  user_id: string;
  name: string;
  spec: ReportSpec;
  created_at: string;
}

export interface ReportRunRow {
  group: string;
  value: number;
  count: number;
}

export interface ReportRunResult {
  rows: ReportRunRow[];
  total_rows: number;
}

export interface ExtractedTask {
  title: string;
  assigned_to: string | null;
  project: string | null;
  priority: string | null;
}

export interface ExtractedProjectUpdate {
  project: string | null;
  update: string;
}

export interface FathomDuplicateInfo {
  id: string;
  imported_by: string | null;
  imported_at: string;
  meeting_title: string | null;
}

export interface ParseTranscriptResponse {
  tasks: ExtractedTask[];
  project_updates: ExtractedProjectUpdate[];
  meeting_date: string | null;
  attendees: string[];
  meeting_title: string | null;
  summary: string | null;
  transcript_hash: string;
  duplicate_of: FathomDuplicateInfo | null;
}

export interface FathomImport {
  id: string;
  imported_at: string;
  imported_by: string | null;
  meeting_title: string | null;
  summary: string | null;
  meeting_date: string | null;
  attendees: string[];
  task_count: number;
  project_id: string | null;
  project_name: string | null;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ToolCallLog {
  name: string;
  input: Record<string, unknown>;
}

export interface AskResponse {
  reply: string;
  tool_calls: ToolCallLog[];
}

export interface EstimateCopilotChatResponse {
  reply: string;
  tool_calls: ToolCallLog[];
  items_changed: boolean;
}

export interface NextItemSuggestion {
  title: string | null;
  group_name: string | null;
  cost_code_id: string | null;
  rationale: string | null;
  suggested_unit_cost: number | null;
  cost_sample_size: number;
}

export interface JobImportStatus {
  project_id: string;
  project_name: string;
  has_estimate: boolean;
  has_financials: boolean;
  has_inhouse: boolean;
}

export interface FieldDiff {
  field: string;
  existing: string | null;
  incoming: string | null;
}

export interface EstimateSheetRow {
  title: string;
  category: string | null;
  cost_code: string | null;
  quantity: number;
  unit_cost: number;
  unit?: string | null;
  unit_cost_labor?: number | null;
  unit_cost_material?: number | null;
  markup_type: string;
  markup_value: number;
  description: string | null;
  internal_notes: string | null;
  bucket: string;
  matched_cost_code_id: string | null;
  already_present: boolean;
  existing_id: string | null;
  conflict: boolean;
  diff: FieldDiff[];
}

export interface EstimateSheetPreview {
  rows: EstimateSheetRow[];
  existing_estimate_id: string | null;
  dropped_count: number;
}

export interface TransactionSheetRow {
  date: string;
  vendor: string | null;
  transaction_type: string;
  amount: number;
  payment_source: string | null;
  cost_code: string | null;
  matched_cost_code_id: string | null;
  description: string | null;
  already_present: boolean;
  existing_id: string | null;
  conflict: boolean;
  diff: FieldDiff[];
}

export interface ContractItemRow {
  description: string | null;
  amount: number;
  already_present: boolean;
  existing_id: string | null;
  conflict: boolean;
  diff: FieldDiff[];
}

export interface ContractPaymentRow {
  date: string;
  amount: number;
  category: string | null;
  already_present: boolean;
}

export interface ContractorBlock {
  subcontractor_name: string;
  matched_subcontractor_id: string | null;
  contract_items: ContractItemRow[];
  payments: ContractPaymentRow[];
}

export interface InHouseSheetPreview {
  transactions: TransactionSheetRow[];
  contractors: ContractorBlock[];
  dropped_count: number;
}

export interface InvoiceScanRow {
  invoice_number: string | null;
  invoice_type: string;
  amount_due: number;
  due_date: string | null;
  notes_external: string | null;
  confidence: string;
  uncertain_fields: string[];
  already_present: boolean;
  existing_id: string | null;
  conflict: boolean;
  diff: FieldDiff[];
}

export interface InvoiceScanPreview {
  row: InvoiceScanRow;
}

export interface RentalUnit {
  id: string;
  property_id: string;
  unit_label: string;
  bedrooms: number | null;
  bathrooms: number | null;
  square_feet: number | null;
  created_at: string;
  current_lease_id: string | null;
  current_tenant_name: string | null;
}

export interface RentalProperty {
  id: string;
  address: string;
  city: string | null;
  state: string | null;
  zip: string | null;
  property_type: string;
  notes: string | null;
  is_archived: boolean;
  created_at: string;
  ownership_name: string | null;
  ownership_pct: number | null;
  purchase_value: number | null;
  debt: number | null;
  target_monthly_rent: number | null;
  interest_rate: number | null;
  mortgage_payment: number | null;
  loan_number: string | null;
  lender: string | null;
  taxes_monthly: number | null;
  insurance_annual: number | null;
  insurance_monthly: number | null;
  other_expenses_monthly: number | null;
  maintenance_monthly: number | null;
  mowing_monthly: number | null;
  utilities_monthly: number | null;
  year_acquired: number | null;
  parcel_number: string | null;
  equity: number | null;
  estimated_monthly_cash_flow: number | null;
  last_visited_at: string | null;
  days_since_visit: number | null;
  // Which unit has gone longest without a visit, on a multi-unit property.
  stalest_unit_label: string | null;
  // Fixed "house facts" fields, each a plain-text value plus its own date --
  // "boxes like the financials", not an open-ended log.
  roof: string | null;
  roof_date: string | null;
  paint_color: string | null;
  paint_color_date: string | null;
  flooring: string | null;
  flooring_date: string | null;
  furnace_filter_size: string | null;
  furnace_filter_size_date: string | null;
  water_heater: string | null;
  water_heater_date: string | null;
  furnace: string | null;
  furnace_date: string | null;
  ac: string | null;
  ac_date: string | null;
  gutter_guards: string | null;
  gutter_guards_date: string | null;
  downspouts: string | null;
  downspouts_date: string | null;
  tree_issues: string | null;
  tree_issues_date: string | null;
  units: RentalUnit[];
}

export interface RentalPropertyVisit {
  id: string;
  property_id: string;
  // null on a visit logged before visits were tracked per unit.
  unit_id: string | null;
  rental_units: { unit_label: string } | null;
  visited_at: string;
  visited_by: string | null;
  notes: string | null;
  created_at: string;
}

export interface RentalTenant {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  created_at: string;
}

export interface RentalLease {
  id: string;
  unit_id: string;
  tenant_id: string;
  start_date: string;
  end_date: string;
  monthly_rent: number;
  security_deposit: number | null;
  rent_due_day: number;
  notes: string | null;
  created_at: string;
  renewal_status: 'undecided' | 'renewing' | 'not_renewing';
  renewal_rent_increase: number | null;
  lease_status: 'upcoming' | 'active' | 'ended';
  tenants: RentalTenant | null;
  rental_units: RentalUnit | null;
}

export interface RentRollRow {
  property_id: string;
  property_address: string;
  unit_id: string;
  unit_label: string;
  lease_id: string | null;
  tenant_name: string | null;
  monthly_rent: number | null;
  rent_due_day: number | null;
  lease_status: 'upcoming' | 'active' | 'ended' | null;
  current_month_due: number;
  current_month_paid: number;
  past_due_total: number;
  is_late: boolean;
  current_payment_id: string | null;
  current_payment_due_date: string | null;
  last_visited_at: string | null;
  days_since_visit: number | null;
  lease_end_date: string | null;
  renewal_status: 'undecided' | 'renewing' | 'not_renewing' | null;
  renewal_rent_increase: number | null;
}

export interface RentalWorkOrder {
  id: string;
  property_id: string;
  unit_id: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assigned_to: string | null;
  task_id: string | null;
  created_at: string;
  resolved_at: string | null;
  property_address: string | null;
  unit_label: string | null;
}

export interface RentalFile {
  id: string;
  property_id: string | null;
  lease_id: string | null;
  visit_id: string | null;
  uploaded_by: string | null;
  file_name: string;
  file_type: string;
  mime_type: string | null;
  size_bytes: number | null;
  storage_path: string | null;
  link_url: string | null;
  created_at: string;
}

export interface WorkOrderUpdate {
  id: string;
  work_order_id: string;
  author_id: string | null;
  author_name: string | null;
  body: string;
  created_at: string;
}

export interface WorkOrderMedia {
  id: string;
  work_order_id: string;
  property_id: string;
  update_id: string | null;
  uploaded_by: string | null;
  uploader_name: string | null;
  created_at: string;
  kind: 'photo' | 'video' | 'link' | string;
  file_url: string | null;
  link_url: string | null;
  update_text: string | null;
  file_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  storage_path: string | null;
  download_url: string | null;
}

export interface RentalDashboardSummary {
  on_time_rate_30: number | null;
  on_time_rate_60: number | null;
  on_time_rate_90: number | null;
  leases_expiring_60d: number;
  open_work_orders: number;
  properties_needing_visit: number;
}

export interface RentalPayment {
  id: string;
  lease_id: string;
  due_date: string;
  amount_due: number;
  amount_paid: number | null;
  paid_date: string | null;
  status: string;
  notes: string | null;
  is_late: boolean;
}

export interface ChangeOrderScanRow {
  title: string;
  co_type: string;
  owner_price: number;
  builder_cost: number;
  description: string | null;
  discovered_by: string | null;
  confidence: string;
  uncertain_fields: string[];
  already_present: boolean;
  existing_id: string | null;
  conflict: boolean;
  diff: FieldDiff[];
}

export interface ChangeOrderScanPreview {
  row: ChangeOrderScanRow;
}

export type NetworkNodeType = 'person' | 'organization' | 'title';

export interface NetworkPerson {
  id: string;
  name: string;
  node_type: NetworkNodeType;
  notes: string | null;
  phone: string | null;
  email: string | null;
  company: string | null;
  title: string | null;
  is_root: boolean;
  created_at: string;
}

export interface NetworkConnection {
  id: string;
  from_person_id: string;
  to_person_id: string;
  created_at: string;
}

export interface NetworkGraph {
  people: NetworkPerson[];
  connections: NetworkConnection[];
}

export interface Quote {
  id: string;
  text: string;
  author: string | null;
  source: string | null;
  created_at: string;
}

export type LineItem = EstimateLineItem;

// A copy of a hard-deleted record, kept so it can be restored -- see
// api/app/deleted_records.py. Only estimates for now.
export interface DeletedRecord {
  id: string;
  kind: string;
  original_id: string;
  project_id: string | null;
  label: string;
  summary: {
    project_name?: string;
    title?: string | null;
    version?: number;
    status?: string;
    grand_total_owner_price?: number | null;
    item_count?: number;
  };
  deleted_by: string | null;
  deleted_at: string;
}
