import { useEffect, useState } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { IconArrowLeft, IconPencil, IconPlus, IconCalendar, IconList, IconUpload, IconChevronDown, IconChevronUp } from '@tabler/icons-react';
import { api, ApiError } from '../api/client';
import { useToast } from '../components/ui/Toast';
import { fmt, fmtCents, fmtD } from '../lib/format';
import { useReferenceData } from '../reference-data/ReferenceDataContext';
import { INVOICE_STATUS_BADGE, invoiceStatusLabel } from '../lib/invoiceStatus';
import { sortInvoices, unpaidAmount, type InvoiceSortKey, type SortDir } from '../lib/sortInvoices';
import type { CalendarEvent, ChangeOrder, CostCodeVariance, Estimate, FinancialSummary, Invoice, InvoiceableItem, Project, ProjectNote, Task } from '../types';
import { NewNoteModal } from '../components/projects/NewNoteModal';
import { NewProjectModal } from '../components/projects/NewProjectModal';
import { projectStatusLabel, statusOptionsIncluding } from '../lib/projectStatuses';
import { clientFacingProjectName, workingEstimateTitle, workingProjectName } from '../lib/naming';
import { CollapsibleNotes } from '../components/ui/CollapsibleNotes';
import { NewChangeOrderModal } from '../components/change-orders/NewChangeOrderModal';
import { ChangeOrderDetailModal } from '../components/change-orders/ChangeOrderDetailModal';
import { CostCodeItemsModal } from '../components/projects/CostCodeItemsModal';
import { ChangeOrderRowMenu } from '../components/change-orders/ChangeOrderRowMenu';
import { NewInvoiceModal } from '../components/invoices/NewInvoiceModal';
import { InvoiceDetailModal } from '../components/invoices/InvoiceDetailModal';
import { InvoiceRowMenu } from '../components/invoices/InvoiceRowMenu';
import { NewTaskModal } from '../components/tasks/NewTaskModal';
import { TaskDetailDrawer } from '../components/tasks/TaskDetailDrawer';
import { KanbanBoard } from '../components/tasks/KanbanBoard';
import { FilesTab } from '../components/projects/FilesTab';
import { EstimateImportSection } from '../components/job-import/EstimateImportSection';
import { WeekScrollCalendar } from '../components/schedule/WeekScrollCalendar';
import { CalendarEventModal } from '../components/schedule/CalendarEventModal';
import { FathomImportWidget } from '../components/projects/FathomImportWidget';
import { PhaseTracker } from '../components/projects/PhaseTracker';
import { CoPaymentSelect } from '../components/change-orders/CoPaymentSelect';
import { ForemanMenu } from '../components/projects/ForemanMenu';
import { ForemanChip } from '../components/projects/ForemanChip';
import { useForemen } from '../hooks/useForemen';
import { PermitsChecklist } from '../components/projects/PermitsChecklist';
import { DumpsterCard } from '../components/projects/DumpsterCard';

// Spreadsheet-style totals row under a table: light gray, never competing
// with the rows above it.
const TOTAL_ROW_STYLE = { color: 'var(--t3)', fontSize: 12.5, borderTop: '1px solid var(--border)' } as const;
const TOTAL_CELL_STYLE = { color: 'var(--t3)', fontWeight: 400, background: 'transparent' } as const;

// Hoisted so the header keeps a stable identity across renders.
function InvoiceTh({
  label,
  sortKey,
  active,
  dir,
  onSort,
  align,
  sticky,
}: {
  label: string;
  sortKey: InvoiceSortKey;
  active: InvoiceSortKey;
  dir: SortDir;
  onSort: (k: InvoiceSortKey) => void;
  align?: 'right';
  sticky?: boolean;
}) {
  const on = active === sortKey;
  return (
    <th className={sticky ? 'sticky-col' : undefined} style={{ textAlign: align }} aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        className="btn-reset"
        onClick={() => onSort(sortKey)}
        title={`Sort by ${label.toLowerCase()}`}
        style={{ font: 'inherit', color: 'inherit', fontWeight: 'inherit', textTransform: 'inherit', letterSpacing: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }}
      >
        {label}
        {on ? dir === 'asc' ? <IconChevronUp size={12} /> : <IconChevronDown size={12} /> : null}
      </button>
    </th>
  );
}

const TABS = ['Overview', 'Notes', 'Estimate', 'Budget', 'Change Orders', 'Invoices', 'Tasks', 'Schedule', 'Files'];

// Sticky tab bar sits below the fixed 52px topbar; sections need matching
// scroll-margin so scrollIntoView doesn't tuck the section header under it.
const SECTION_SCROLL_MARGIN = 108;

function sectionId(tab: string): string {
  return `pd-section-${tab.toLowerCase().replace(/\s+/g, '-')}`;
}

const NOTE_COLORS: Record<string, string> = {
  site_visit: 'var(--blue)',
  client_communication: 'var(--purple-tx)',
  internal: 'var(--t3)',
  daily_log: 'var(--green)',
};


const CO_TYPE_BADGE: Record<string, string> = { oversight: 'bg-amber', client_addition: 'bg-blue', unforeseen: 'bg-red' };
const CO_STATUS_BADGE: Record<string, string> = { pending: 'bg-gray', sent: 'bg-amber', approved: 'bg-green', rejected: 'bg-red' };
const CO_STATUS_OPTIONS = ['pending', 'sent', 'approved', 'rejected'];
const ESTIMATE_STATUS_BADGE: Record<string, string> = { draft: 'bg-gray', sent_to_client: 'bg-blue', approved: 'bg-green', rejected: 'bg-red' };

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [project, setProject] = useState<Project | null>(null);
  const { foremen, byId: foremanById } = useForemen();
  const [notes, setNotes] = useState<ProjectNote[]>([]);
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [changeOrders, setChangeOrders] = useState<ChangeOrder[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [financialSummary, setFinancialSummary] = useState<FinancialSummary | null>(null);
  const [invoiceableItems, setInvoiceableItems] = useState<InvoiceableItem[]>([]);
  const [variance, setVariance] = useState<CostCodeVariance | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [eventModal, setEventModal] = useState<{ event?: CalendarEvent } | null>(null);
  const requestedTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState(requestedTab && TABS.includes(requestedTab) ? requestedTab : 'Overview');
  const [showNewNote, setShowNewNote] = useState(false);
  const [showEditProject, setShowEditProject] = useState(false);
  const [showNewCO, setShowNewCO] = useState(false);
  const [selectedCoId, setSelectedCoId] = useState<string | null>(null);
  const [selectedCostCode, setSelectedCostCode] = useState<{ id: string | null; label: string } | null>(null);
  const [showNewInvoice, setShowNewInvoice] = useState(false);
  const [showImportEstimate, setShowImportEstimate] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [showNewTask, setShowNewTask] = useState(false);
  const [newTaskStatus, setNewTaskStatus] = useState('upcoming');
  const [detailTask, setDetailTask] = useState<Task | undefined>(undefined);
  const [startingEstimate, setStartingEstimate] = useState(false);
  const [scheduleView, setScheduleView] = useState<'calendar' | 'list'>('calendar');
  // Collapsed by default -- this table sits right after the Estimate section
  // on the same scrolling page and was getting mistaken for part of it.
  // Expanding it is still one click away, and jumping here from the Budget
  // tab (or a deep link) opens it automatically.
  const [showBudgetDetail, setShowBudgetDetail] = useState(false);
  // Oldest/lowest invoice number first -- 1, 2, 3 from the top -- until a
  // column header is clicked.
  const [invoiceSort, setInvoiceSort] = useState<{ key: InvoiceSortKey; dir: SortDir }>({ key: 'number', dir: 'asc' });
  const { subcontractors: subcontractorsData } = useReferenceData();
  const subcontractors = subcontractorsData ?? [];
  const [subFilter, setSubFilter] = useState('');

  async function loadNotes() {
    if (!id) return;
    try {
      setNotes(await api.get<ProjectNote[]>(`/projects/${id}/notes`));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed to load notes', true);
    }
  }

  async function loadEstimates() {
    if (!id) return;
    setEstimates(await api.get<Estimate[]>(`/estimates?project_id=${id}`).catch(() => []));
  }

  async function loadVariance() {
    if (!id) return;
    setVariance(await api.get<CostCodeVariance>(`/projects/${id}/cost-code-variance`).catch(() => null));
  }

  async function loadChangeOrders() {
    if (!id) return;
    setChangeOrders(await api.get<ChangeOrder[]>(`/change-orders?project_id=${id}`).catch(() => []));
  }

  async function changeCoStatus(co: ChangeOrder, status: string) {
    if (!id) return;
    try {
      await api.patch(`/change-orders/${co.id}`, {
        status,
        // Starts the 24hr SOP-breach clock -- compute_sop_breach needs a
        // real sent_at to measure against, not left for someone to backfill.
        ...(status === 'sent' ? { sent_at: new Date().toISOString() } : {}),
      });
      toast(`CO-${String(co.co_number ?? '?').padStart(3, '0')} marked ${status}`);
      loadChangeOrders();
      // Approving/un-approving bumps contract_value server-side -- refresh
      // both places that show it so this tab doesn't go stale until a
      // full page reload.
      api.get<Project>(`/projects/${id}`).then(setProject).catch(() => {});
      loadInvoices();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed to update status', true);
    }
  }

  async function deleteChangeOrder(co: ChangeOrder) {
    if (!window.confirm(`Permanently delete CO-${String(co.co_number ?? '?').padStart(3, '0')}? This can't be undone.`)) return;
    try {
      await api.delete(`/change-orders/${co.id}`);
      toast('Change order deleted');
      loadChangeOrders();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed to delete change order', true);
    }
  }

  async function loadInvoices() {
    if (!id) return;
    setInvoices(await api.get<Invoice[]>(`/invoices?project_id=${id}`).catch(() => []));
    // Contract-total cross-reference for the Invoices section -- so this
    // table isn't just a flat list with no way to sanity-check it against
    // what the project's actually worth.
    setFinancialSummary(await api.get<FinancialSummary>(`/projects/${id}/financial-summary`).catch(() => null));
    // What's been invoiced against each approved change order -- the change
    // order table's Invoiced / Left to invoice columns read from this.
    setInvoiceableItems(await api.get<InvoiceableItem[]>(`/projects/${id}/invoiceable-items`).catch(() => []));
  }

  async function renameInvoice(invoiceId: string, newNumber: string) {
    try {
      await api.patch(`/invoices/${invoiceId}`, { invoice_number: newNumber || null });
      loadInvoices();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed to rename invoice', true);
    }
  }

  async function deleteInvoice(inv: Invoice) {
    if (!window.confirm(`Permanently delete invoice ${inv.invoice_number || 'Draft'}? This can't be undone.`)) return;
    try {
      await api.delete(`/invoices/${inv.id}`);
      toast('Invoice deleted');
      loadInvoices();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed to delete invoice', true);
    }
  }

  async function loadTasks() {
    if (!id) return;
    setTasks(await api.get<Task[]>(`/tasks?project_id=${id}`).catch(() => []));
  }

  async function loadCalendarEvents() {
    if (!id) return;
    setCalendarEvents(await api.get<CalendarEvent[]>(`/calendar-events?project_id=${id}`).catch(() => []));
  }

  useEffect(() => {
    if (!id) return;
    api
      .get<Project>(`/projects/${id}`)
      .then(setProject)
      .catch(() => toast('Failed to load project', true));
    loadNotes();
    loadEstimates();
    loadVariance();
    loadChangeOrders();
    loadInvoices();
    loadTasks();
    loadCalendarEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Deep link (e.g. "?tab=Invoices" from the estimate worksheet) -- scroll to
  // that section once the page (and its section anchors) has actually mounted.
  useEffect(() => {
    if (!project || !requestedTab) return;
    if (requestedTab === 'Budget') setShowBudgetDetail(true);
    document.getElementById(sectionId(requestedTab))?.scrollIntoView({ block: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  const filteredTasks = subFilter ? tasks.filter((t) => t.subcontractor_id === subFilter) : tasks;

  function scrollToSection(t: string) {
    setActiveTab(t);
    if (t === 'Budget') setShowBudgetDetail(true);
    document.getElementById(sectionId(t))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Billing per change order, from the invoiceable lines of approved change
  // orders ("CO-001"...). A change order that isn't approved, or has no line
  // items (an older flat-price one), can't be invoiced, so it has no figures.
  const coBillingByLabel = new Map<string, { invoiced: number; left: number }>();
  for (const it of invoiceableItems) {
    if (it.source_type !== 'change_order') continue;
    const cur = coBillingByLabel.get(it.source_label) ?? { invoiced: 0, left: 0 };
    cur.invoiced += it.invoiced_amount;
    cur.left += it.remaining_amount;
    coBillingByLabel.set(it.source_label, cur);
  }
  const coBilling = (co: ChangeOrder) => coBillingByLabel.get(`CO-${String(co.co_number ?? '?').padStart(3, '0')}`) ?? null;
  const coBillingTotals = [...coBillingByLabel.values()].reduce(
    (t, b) => ({ invoiced: t.invoiced + b.invoiced, left: t.left + b.left }),
    { invoiced: 0, left: 0 }
  );

  function toggleInvoiceSort(key: InvoiceSortKey) {
    setInvoiceSort((cur) => (cur.key === key ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  }

  function openNewTask(status: string) {
    setNewTaskStatus(status);
    setShowNewTask(true);
  }

  if (!project) {
    return (
      <div className="empty">
        <div className="empty-t">Loading…</div>
      </div>
    );
  }

  async function startEstimate() {
    if (!id) return;
    setStartingEstimate(true);
    try {
      const nextVersion = estimates.length ? Math.max(...estimates.map((e) => e.version)) + 1 : 1;
      const created = await api.post<Estimate>('/estimates', { project_id: id, version: nextVersion, status: 'draft', pm_fee_total: 0 });
      navigate(`/estimates/${created.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed to start estimate', true);
    } finally {
      setStartingEstimate(false);
    }
  }

  function openTask(taskId: string) {
    const t = tasks.find((t) => t.id === taskId);
    if (t) setDetailTask(t);
  }

  async function handleStatusChange(newStatus: string) {
    if (!id || !project) return;
    const previous = project.status;
    setProject({ ...project, status: newStatus });
    try {
      await api.patch(`/projects/${id}`, { status: newStatus });
    } catch (e) {
      setProject((p) => (p ? { ...p, status: previous } : p));
      toast(e instanceof Error ? e.message : 'Failed to update status', true);
    }
  }

  async function handleDateChange(field: 'start_date' | 'estimated_completion', value: string) {
    if (!id || !project) return;
    const previous = project[field];
    const nextValue = value || null;
    setProject({ ...project, [field]: nextValue });
    try {
      await api.patch(`/projects/${id}`, { [field]: nextValue });
      // Start date / Estimated completion each keep their own calendar
      // event in sync server-side -- refresh so the Schedule tab reflects
      // it without a full page reload.
      loadCalendarEvents();
    } catch (e) {
      setProject((p) => (p ? { ...p, [field]: previous } : p));
      toast(e instanceof Error ? e.message : 'Failed to update date', true);
    }
  }

  return (
    <>
      <button className="btn btn-sm" style={{ marginBottom: 12 }} onClick={() => navigate('/projects')}>
        <IconArrowLeft size={14} /> Back to Projects
      </button>
      <div className="ph">
        <div>
          <h1>{workingProjectName(project)}</h1>
          {project.internal_title?.trim() && (
            <p style={{ fontSize: 12, color: 'var(--t3)', margin: '2px 0 0' }}>
              Shown to client: {clientFacingProjectName(project.name)}
            </p>
          )}
          <p style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {project.clients ? (
              <Link to={`/clients/${project.clients.id}`} style={{ color: 'var(--blue)' }}>
                {`${project.clients.first_name || ''} ${project.clients.last_name || ''}`.trim()}
              </Link>
            ) : (
              'No client'
            )}
            <ForemanChip foreman={project.foreman_id ? foremanById.get(project.foreman_id) : undefined} />
            {project.clients?.is_repeat_client && <span className="badge bg-green">Repeat</span>}
            {project.clients?.is_advocate && <span className="badge bg-blue">Advocate</span>}
            {project.clients?.preferred_contact_method && (
              <span style={{ fontSize: 12, color: 'var(--t3)' }}>Prefers {project.clients.preferred_contact_method}</span>
            )}
            {project.address ? <span>· {project.address}</span> : null}
          </p>
          {project.clients?.notes && (
            <p style={{ fontSize: 12, color: 'var(--t3)', fontStyle: 'italic' }}>"{project.clients.notes}"</p>
          )}
        </div>
        <div className="ph-actions">
          <button type="button" className="btn btn-sm" onClick={() => setShowEditProject(true)}>
            <IconPencil size={14} /> Edit project
          </button>
          <ForemanMenu
            foremen={foremen}
            value={project.foreman_id ?? null}
            onChange={async (foremanId) => {
              const prev = project.foreman_id ?? null;
              setProject((p) => (p ? { ...p, foreman_id: foremanId } : p));
              try {
                await api.patch(`/projects/${project.id}`, { foreman_id: foremanId });
              } catch (e) {
                setProject((p) => (p ? { ...p, foreman_id: prev } : p));
                toast(e instanceof ApiError ? e.message : 'Failed to save foreman', true);
              }
            }}
          />
          <select
            className="fi"
            style={{ maxWidth: 180, textTransform: 'capitalize' }}
            value={project.status}
            onChange={(e) => handleStatusChange(e.target.value)}
          >
            {statusOptionsIncluding(project.status).map((s) => (
              <option key={s} value={s}>
                {projectStatusLabel(s)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {showEditProject && (
        <NewProjectModal
          project={project}
          onClose={() => setShowEditProject(false)}
          onCreated={(updated) => {
            setProject(updated);
            setShowEditProject(false);
            toast('Project updated');
          }}
        />
      )}

      <div
        className="tabs bleed-x"
        style={{ borderRadius: 0, position: 'sticky', top: 'var(--tb)', zIndex: 50 }}
      >
        {TABS.map((t) => (
          <button key={t} type="button" className={`tab${activeTab === t ? ' on' : ''}`} onClick={() => scrollToSection(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="tb" style={{ borderRadius: '0 0 12px 12px' }}>
        <div id={sectionId('Overview')} style={{ scrollMarginTop: SECTION_SCROLL_MARGIN, paddingBottom: 24, marginBottom: 24, borderBottom: '1px solid var(--border)' }}>
          <div className="ibt" style={{ fontSize: 13, textTransform: 'none', letterSpacing: 0, border: 'none', padding: 0, marginBottom: 14 }}>
            Overview
          </div>

          <div className="card" style={{ padding: 16, marginBottom: 20 }}>
            <div className="ibt" style={{ margin: '0 0 4px' }}>Phase</div>
            <PhaseTracker
              projectId={project.id}
              currentPhase={project.current_phase}
              customPhases={project.custom_phases}
              onPhaseChange={(phase) => setProject((p) => (p ? { ...p, current_phase: phase } : p))}
              onCustomPhasesChange={(customPhases) => setProject((p) => (p ? { ...p, custom_phases: customPhases } : p))}
              onDateSynced={loadCalendarEvents}
            />
          </div>

          <div className="fr" style={{ marginBottom: 20, alignItems: 'flex-start' }}>
            <div className="card" style={{ padding: 16, flex: 1 }}>
              <div className="ibt" style={{ margin: '0 0 10px' }}>Permits</div>
              <PermitsChecklist project={project} onSaved={setProject} />
            </div>
            <div className="card" style={{ padding: 16, flex: 1 }}>
              <div className="ibt" style={{ margin: '0 0 10px' }}>Dumpster</div>
              <DumpsterCard project={project} onSaved={setProject} />
            </div>
          </div>

          <div className="ig">
            <div>
              <div className="ibt">Project details</div>
              <div className="ir">
                <span className="ik">Address</span>
                <span className="iv">{project.address || '—'}{project.city ? `, ${project.city}` : ''} {project.state}</span>
              </div>
              <div className="ir">
                <span className="ik">Client-facing name (shown to client)</span>
                <span className="iv">{clientFacingProjectName(project.name) || '—'}</span>
              </div>
              <div className="ir">
                <span className="ik">Internal title (team only, never shown to client)</span>
                <span className="iv">{project.internal_title?.trim() || '—'}</span>
              </div>
              <div className="ir">
                <span className="ik">Type</span>
                <span className="iv">{project.project_type || '—'}</span>
              </div>
              <div className="ir">
                <span className="ik">Start date</span>
                <input
                  type="date"
                  className="fi"
                  style={{ width: 'auto', padding: '3px 6px', fontSize: 12, textAlign: 'right' }}
                  value={project.start_date ? project.start_date.slice(0, 10) : ''}
                  onChange={(e) => handleDateChange('start_date', e.target.value)}
                />
              </div>
              <div className="ir">
                <span className="ik">Est. completion</span>
                <input
                  type="date"
                  className="fi"
                  style={{ width: 'auto', padding: '3px 6px', fontSize: 12, textAlign: 'right' }}
                  value={project.estimated_completion ? project.estimated_completion.slice(0, 10) : ''}
                  onChange={(e) => handleDateChange('estimated_completion', e.target.value)}
                />
              </div>
              <div className="ir">
                <span className="ik">Contract value</span>
                <span className="iv">{fmt(project.contract_value)}</span>
              </div>
              {project.sms_contacts.length > 0 && (
                <div className="ir">
                  <span className="ik">Texting contacts</span>
                  <span className="iv">
                    <button
                      type="button"
                      className="btn-reset"
                      style={{ display: 'flex', flexWrap: 'wrap', gap: 6, cursor: 'pointer' }}
                      onClick={() => navigate('/messages')}
                    >
                      {project.sms_contacts.map((c) => (
                        <span key={c.id} className="badge bg-blue">
                          {c.name || c.phone_number}
                        </span>
                      ))}
                    </button>
                  </span>
                </div>
              )}
            </div>
            <div>
              <CollapsibleNotes
                storageKey={`project:${project.id}`}
                title="Internal notes (team only, never shown to client)"
                text={project.internal_notes || ''}
              />
            </div>
          </div>
        </div>

        <div id={sectionId('Notes')} style={{ scrollMarginTop: SECTION_SCROLL_MARGIN, paddingBottom: 24, marginBottom: 24, borderBottom: '1px solid var(--border)' }}>
          <div className="ibt" style={{ fontSize: 13, textTransform: 'none', letterSpacing: 0, border: 'none', padding: 0, marginBottom: 14 }}>
            Notes
          </div>
          <div className="sh">
            <div className="st">Activity log</div>
            <button className="btn btn-p btn-sm" onClick={() => setShowNewNote(true)}>
              <IconPlus size={14} /> Log a note
            </button>
          </div>
          {notes.length ? (
            notes.map((n) => (
              <div key={n.id} style={{ display: 'flex', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                <div className="af-dot" style={{ background: NOTE_COLORS[n.note_type] || 'var(--t3)', width: 8, height: 8, borderRadius: '50%', marginTop: 4, flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12 }}>
                    <strong>{n.author}</strong> logged a {n.note_type.replace('_', ' ')}
                    {n.is_client_visible && <span className="badge bg-blue" style={{ marginLeft: 6 }}>Client visible</span>}
                  </div>
                  <div style={{ fontSize: 13, marginTop: 4, whiteSpace: 'pre-wrap' }}>{n.content}</div>
                  <div style={{ fontSize: 11, color: 'var(--t3)', marginTop: 4 }}>{fmtD(n.created_at)}</div>
                </div>
              </div>
            ))
          ) : (
            <div className="empty-s">No notes logged yet.</div>
          )}
        </div>

        <div id={sectionId('Estimate')} style={{ scrollMarginTop: SECTION_SCROLL_MARGIN, paddingBottom: 24, marginBottom: 24, borderBottom: '1px solid var(--border)' }}>
          <div className="ibt" style={{ fontSize: 13, textTransform: 'none', letterSpacing: 0, border: 'none', padding: 0, marginBottom: 14 }}>
            Estimate
          </div>
          <div className="sh">
            <div className="st">{estimates.length} version{estimates.length === 1 ? '' : 's'}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-sm" onClick={() => setShowImportEstimate((v) => !v)}>
                <IconUpload size={14} /> Import
              </button>
              <button className="btn btn-p btn-sm" onClick={startEstimate} disabled={startingEstimate}>
                <IconPlus size={14} /> {startingEstimate ? 'Starting…' : 'New estimate'}
              </button>
            </div>
          </div>
          {showImportEstimate && id && (
            // Same import path as the standalone Job Import wizard page
            // (Excel, PDF, or a photo of a paper estimate) -- just reachable
            // right from the project it belongs to, instead of only from a
            // separate portal linked off the dashboard.
            <div style={{ padding: 14, border: '1px solid var(--border)', borderRadius: 'var(--r)', marginBottom: 14 }}>
              <EstimateImportSection projectId={id} onImported={loadEstimates} />
            </div>
          )}
          {estimates.length === 0 ? (
            <div className="empty">
              <div className="empty-t">No estimate yet</div>
              <div className="empty-s">Start an estimate to build out a proposal worksheet with grouped line items, markup, and PDF export.</div>
            </div>
          ) : (
            <div className="tbl-scroll">
              <table className="tbl tbl-zebra">
                <thead>
                  <tr>
                    <th className="sticky-col">Title</th>
                    <th>Version</th>
                    <th style={{ textAlign: 'right' }}>Grand total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {[...estimates]
                    .sort((a, b) => b.version - a.version)
                    .map((e) => (
                      <tr key={e.id} onClick={() => navigate(`/estimates/${e.id}`)} style={{ cursor: 'pointer' }}>
                        <td className="sticky-col" style={{ fontWeight: 500 }}>
                          <div>{workingEstimateTitle(e)}</div>
                          {e.internal_title?.trim() && e.title?.trim() && e.internal_title.trim() !== e.title.trim() && (
                            <div style={{ fontSize: 11, color: 'var(--t3)', fontWeight: 400 }}>Shown to client: {e.title}</div>
                          )}
                        </td>
                        <td>v{e.version}</td>
                        <td style={{ textAlign: 'right' }}>{fmt(e.grand_total_owner_price)}</td>
                        <td>
                          <span className={`badge ${ESTIMATE_STATUS_BADGE[e.status] || 'bg-gray'}`}>{e.status.replace(/_/g, ' ')}</span>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div id={sectionId('Budget')} style={{ scrollMarginTop: SECTION_SCROLL_MARGIN, paddingBottom: 24, marginBottom: 24, borderBottom: '1px solid var(--border)' }}>
          <button
            type="button"
            className="btn-reset"
            style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', cursor: 'pointer' }}
            onClick={() => setShowBudgetDetail((v) => !v)}
          >
            <div className="ibt" style={{ fontSize: 13, textTransform: 'none', letterSpacing: 0, border: 'none', padding: 0 }}>
              Budget vs. actual by cost code
            </div>
            <div style={{ flex: 1 }} />
            {showBudgetDetail ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}
          </button>
          {showBudgetDetail && (
            <>
          <div style={{ fontSize: 12, color: 'var(--t2)', margin: '4px 0 14px' }}>
            In-House Number and Client Price come from the estimate and any approved change orders — internal
            cost vs. what the client owes. Actual comes from real expense transactions tagged to this job. Paid
            traces invoices back to the line items they were built from — a quick way to see what still needs to
            be invoiced. Click a row to see the line item(s) behind it.
          </div>
          {!variance || variance.rows.length === 0 ? (
            <div className="empty-s">
              {variance?.estimate_id
                ? 'No budgeted or actual costs by cost code yet.'
                : 'Start an estimate to see budget vs. actual by cost code.'}
            </div>
          ) : (
            <>
              <div className="tbl-scroll">
                <table className="tbl tbl-zebra">
                  <thead>
                    <tr>
                      <th className="sticky-col">Cost code</th>
                      <th style={{ textAlign: 'right' }}>In-House Number</th>
                      <th style={{ textAlign: 'right' }}>Client Price</th>
                      <th style={{ textAlign: 'right' }}>Actual</th>
                      <th style={{ textAlign: 'right' }}>Variance</th>
                      <th style={{ textAlign: 'right' }}>% of budget</th>
                      <th style={{ textAlign: 'right' }}>Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {variance.rows.map((r) => (
                      <tr
                        key={r.cost_code_id || 'uncategorized'}
                        style={{ cursor: 'pointer' }}
                        onClick={() =>
                          setSelectedCostCode({ id: r.cost_code_id, label: r.code !== '—' ? `${r.code} — ${r.name}` : r.name })
                        }
                      >
                        <td className="sticky-col" style={{ fontWeight: 500 }}>
                          {r.code !== '—' ? `${r.code} — ${r.name}` : r.name}
                        </td>
                        <td style={{ textAlign: 'right' }}>{fmt(r.budgeted)}</td>
                        <td style={{ textAlign: 'right' }}>{fmt(r.client_price)}</td>
                        <td style={{ textAlign: 'right' }}>{fmt(r.actual)}</td>
                        <td
                          style={{
                            textAlign: 'right',
                            fontWeight: 600,
                            color: r.variance > 0 ? 'var(--red)' : r.variance < 0 ? 'var(--green)' : undefined,
                          }}
                        >
                          {r.variance > 0 ? '+' : ''}
                          {fmt(r.variance)}
                        </td>
                        <td style={{ textAlign: 'right', color: 'var(--t2)' }}>
                          {r.variance_pct === null ? '—' : `${r.variance_pct > 0 ? '+' : ''}${r.variance_pct}%`}
                        </td>
                        <td style={{ textAlign: 'right', color: r.paid > 0 ? 'var(--green)' : 'var(--t3)' }}>
                          {r.paid > 0 ? fmt(r.paid) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ fontWeight: 600 }}>
                      <td className="sticky-col">Total</td>
                      <td style={{ textAlign: 'right' }}>{fmt(variance.total_budgeted)}</td>
                      <td style={{ textAlign: 'right' }}>{fmt(variance.total_client_price)}</td>
                      <td style={{ textAlign: 'right' }}>{fmt(variance.total_actual)}</td>
                      <td
                        style={{
                          textAlign: 'right',
                          color: variance.total_variance > 0 ? 'var(--red)' : variance.total_variance < 0 ? 'var(--green)' : undefined,
                        }}
                      >
                        {variance.total_variance > 0 ? '+' : ''}
                        {fmt(variance.total_variance)}
                      </td>
                      <td></td>
                      <td style={{ textAlign: 'right' }}>{fmt(variance.total_paid)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
            </>
          )}
        </div>

        <div id={sectionId('Change Orders')} style={{ scrollMarginTop: SECTION_SCROLL_MARGIN, paddingBottom: 24, marginBottom: 24, borderBottom: '1px solid var(--border)' }}>
          <div className="ibt" style={{ fontSize: 13, textTransform: 'none', letterSpacing: 0, border: 'none', padding: 0, marginBottom: 14 }}>
            Change Orders
          </div>
          <div className="sh">
            <div className="st">{changeOrders.length} change orders</div>
            <button className="btn btn-p btn-sm" onClick={() => setShowNewCO(true)}>
              <IconPlus size={14} /> New change order
            </button>
          </div>
          {changeOrders.length === 0 ? (
            <div className="empty-s">No change orders yet.</div>
          ) : (
            <div className="tbl-scroll">
              <table className="tbl tbl-zebra">
                <thead>
                  <tr>
                    <th>CO #</th>
                    <th className="sticky-col">Title</th>
                    <th>Type</th>
                    <th style={{ textAlign: 'right' }}>Owner price</th>
                    <th style={{ textAlign: 'right' }}>Invoiced</th>
                    <th style={{ textAlign: 'right' }}>Left to invoice</th>
                    <th>Status</th>
                    <th>Payment</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {changeOrders.map((co) => (
                    <tr key={co.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedCoId(co.id)}>
                      <td>{co.co_number ?? '—'}</td>
                      <td className="sticky-col" style={{ fontWeight: 500 }}>{co.title}</td>
                      <td><span className={`badge ${CO_TYPE_BADGE[co.co_type] || 'bg-gray'}`}>{co.co_type.replace('_', ' ')}</span></td>
                      <td style={{ textAlign: 'right' }}>{fmt(co.owner_price)}</td>
                      <td style={{ textAlign: 'right' }}>{coBilling(co) ? fmt(coBilling(co)!.invoiced) : <span style={{ color: 'var(--t3)' }}>—</span>}</td>
                      <td style={{ textAlign: 'right' }}>{coBilling(co) ? fmt(coBilling(co)!.left) : <span style={{ color: 'var(--t3)' }}>—</span>}</td>
                      <td>
                        <select
                          className={`badge ${CO_STATUS_BADGE[co.status] || 'bg-gray'}`}
                          style={{ border: 'none', cursor: 'pointer', fontSize: 11, padding: '2px 6px' }}
                          value={co.status}
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          onChange={(e) => changeCoStatus(co, e.target.value)}
                        >
                          {CO_STATUS_OPTIONS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        {co.sop_breach && <span className="badge bg-red" style={{ marginLeft: 6 }}>SOP breach</span>}
                      </td>
                      <td>
                        <CoPaymentSelect co={co} onChanged={loadChangeOrders} />
                      </td>
                      <td>
                        <ChangeOrderRowMenu onEdit={() => setSelectedCoId(co.id)} onDelete={() => deleteChangeOrder(co)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr style={TOTAL_ROW_STYLE}>
                    <td style={TOTAL_CELL_STYLE} />
                    <td className="sticky-col" style={TOTAL_CELL_STYLE}>Total</td>
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={{ ...TOTAL_CELL_STYLE, textAlign: 'right' }}>{fmt(changeOrders.reduce((t, c) => t + (c.owner_price || 0), 0))}</td>
                    <td style={{ ...TOTAL_CELL_STYLE, textAlign: 'right' }}>{fmt(coBillingTotals.invoiced)}</td>
                    <td style={{ ...TOTAL_CELL_STYLE, textAlign: 'right' }}>{fmt(coBillingTotals.left)}</td>
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={TOTAL_CELL_STYLE} />
                  </tr>
                  <tr style={{ color: 'var(--t3)', fontSize: 12.5 }}>
                    <td style={TOTAL_CELL_STYLE} />
                    <td className="sticky-col" style={TOTAL_CELL_STYLE}>Approved</td>
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={{ ...TOTAL_CELL_STYLE, textAlign: 'right' }}>{fmt(changeOrders.filter((c) => c.status === 'approved').reduce((t, c) => t + (c.owner_price || 0), 0))}</td>
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={TOTAL_CELL_STYLE} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

        <div id={sectionId('Invoices')} style={{ scrollMarginTop: SECTION_SCROLL_MARGIN, paddingBottom: 24, marginBottom: 24, borderBottom: '1px solid var(--border)' }}>
          <div className="ibt" style={{ fontSize: 13, textTransform: 'none', letterSpacing: 0, border: 'none', padding: 0, marginBottom: 14 }}>
            Invoices
          </div>
          <div className="sh">
            <div className="st">{invoices.length} invoices</div>
            <button className="btn btn-p btn-sm" onClick={() => setShowNewInvoice(true)}>
              <IconPlus size={14} /> Create invoice
            </button>
          </div>
          {financialSummary && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, marginBottom: 14, fontSize: 12.5 }}>
              <div>
                <span style={{ color: 'var(--t2)' }}>Contract total: </span>
                <strong>{fmtCents(financialSummary.owner_price)}</strong>
              </div>
              <div>
                <span style={{ color: 'var(--t2)' }}>Invoiced to date: </span>
                <strong>{fmtCents(financialSummary.invoiced_to_date)}</strong>
              </div>
            </div>
          )}
          {invoices.length === 0 ? (
            <div className="empty-s">No invoices yet.</div>
          ) : (
            <div className="tbl-scroll">
              <table className="tbl tbl-zebra">
                <thead>
                  <tr>
                    <InvoiceTh label="Invoice #" sortKey="number" active={invoiceSort.key} dir={invoiceSort.dir} onSort={toggleInvoiceSort} sticky />
                    <InvoiceTh label="Type" sortKey="type" active={invoiceSort.key} dir={invoiceSort.dir} onSort={toggleInvoiceSort} />
                    <InvoiceTh label="Invoiced" sortKey="amount_due" active={invoiceSort.key} dir={invoiceSort.dir} onSort={toggleInvoiceSort} align="right" />
                    <InvoiceTh label="Paid" sortKey="paid" active={invoiceSort.key} dir={invoiceSort.dir} onSort={toggleInvoiceSort} align="right" />
                    <InvoiceTh label="Unpaid" sortKey="unpaid" active={invoiceSort.key} dir={invoiceSort.dir} onSort={toggleInvoiceSort} align="right" />
                    <InvoiceTh label="Due" sortKey="due" active={invoiceSort.key} dir={invoiceSort.dir} onSort={toggleInvoiceSort} />
                    <InvoiceTh label="Status" sortKey="status" active={invoiceSort.key} dir={invoiceSort.dir} onSort={toggleInvoiceSort} />
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {sortInvoices(invoices, invoiceSort.key, invoiceSort.dir).map((inv) => (
                    <tr key={inv.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedInvoiceId(inv.id)}>
                      <td className="sticky-col" style={{ fontWeight: 500 }}>
                        {inv.title || inv.invoice_number || 'Draft'}
                        {inv.title && inv.invoice_number && <span style={{ color: 'var(--t3)', fontWeight: 400 }}> ({inv.invoice_number})</span>}
                      </td>
                      <td>{inv.invoice_type}</td>
                      <td style={{ textAlign: 'right' }}>{fmtCents(inv.amount_due)}</td>
                      <td style={{ textAlign: 'right' }}>{fmtCents(inv.amount_paid)}</td>
                      <td style={{ textAlign: 'right', color: unpaidAmount(inv) > 0 ? 'var(--red)' : undefined }}>{fmtCents(unpaidAmount(inv))}</td>
                      <td>{fmtD(inv.due_date)}</td>
                      <td><span className={`badge ${INVOICE_STATUS_BADGE[inv.status] || 'bg-gray'}`}>{invoiceStatusLabel(inv.status)}</span></td>
                      <td style={{ textAlign: 'right' }}>
                        <InvoiceRowMenu
                          invoiceNumber={inv.invoice_number}
                          onRename={(newNumber) => renameInvoice(inv.id, newNumber)}
                          onDelete={() => deleteInvoice(inv)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr style={TOTAL_ROW_STYLE}>
                    <td className="sticky-col" style={TOTAL_CELL_STYLE}>Total</td>
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={{ ...TOTAL_CELL_STYLE, textAlign: 'right' }}>{fmtCents(invoices.reduce((t, i) => t + (i.amount_due || 0), 0))}</td>
                    <td style={{ ...TOTAL_CELL_STYLE, textAlign: 'right' }}>{fmtCents(invoices.reduce((t, i) => t + (i.amount_paid || 0), 0))}</td>
                    <td style={{ ...TOTAL_CELL_STYLE, textAlign: 'right' }}>{fmtCents(invoices.reduce((t, i) => t + unpaidAmount(i), 0))}</td>
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={TOTAL_CELL_STYLE} />
                    <td style={TOTAL_CELL_STYLE} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

        <div id={sectionId('Tasks')} style={{ scrollMarginTop: SECTION_SCROLL_MARGIN, paddingBottom: 24, marginBottom: 24, borderBottom: '1px solid var(--border)' }}>
          <div className="ibt" style={{ fontSize: 13, textTransform: 'none', letterSpacing: 0, border: 'none', padding: 0, marginBottom: 14 }}>
            Tasks
          </div>
          <div className="sh">
            <div className="st">{tasks.length} tasks</div>
            <button className="btn btn-p btn-sm" onClick={() => openNewTask('upcoming')}>
              <IconPlus size={14} /> New task
            </button>
          </div>
          <KanbanBoard tasks={tasks} onTaskClick={openTask} onAddTask={openNewTask} onChanged={loadTasks} />
        </div>

        <div id={sectionId('Schedule')} style={{ scrollMarginTop: SECTION_SCROLL_MARGIN, paddingBottom: 24, marginBottom: 24, borderBottom: '1px solid var(--border)' }}>
          <div className="ibt" style={{ fontSize: 13, textTransform: 'none', letterSpacing: 0, border: 'none', padding: 0, marginBottom: 14 }}>
            Schedule
          </div>
          <div>
            <div className="sh">
              <div className="st">{filteredTasks.length} tasks</div>
              <div className="schedule-tools">
                <select className="fi" value={subFilter} onChange={(e) => setSubFilter(e.target.value)}>
                  <option value="">All subcontractors</option>
                  {subcontractors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.company_name}
                      {s.trade ? ` (${s.trade})` : ''}
                    </option>
                  ))}
                </select>
                <div style={{ display: 'flex', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 3, gap: 2 }}>
                  <button
                    className="btn btn-sm btn-ghost"
                    style={{ background: scheduleView === 'calendar' ? 'var(--surface)' : undefined, boxShadow: scheduleView === 'calendar' ? '0 1px 3px rgba(0,0,0,.08)' : undefined }}
                    onClick={() => setScheduleView('calendar')}
                  >
                    <IconCalendar size={14} /> Calendar
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    style={{ background: scheduleView === 'list' ? 'var(--surface)' : undefined, boxShadow: scheduleView === 'list' ? '0 1px 3px rgba(0,0,0,.08)' : undefined }}
                    onClick={() => setScheduleView('list')}
                  >
                    <IconList size={14} /> List
                  </button>
                </div>
                <button className="btn btn-p btn-sm" onClick={() => openNewTask('upcoming')}>
                  <IconPlus size={14} /> New task
                </button>
                <button className="btn btn-sm" onClick={() => setEventModal({})}>
                  <IconPlus size={14} /> Event
                </button>
              </div>
            </div>

            {scheduleView === 'calendar' ? (
              <>
                <p className="empty-s" style={{ marginTop: -6, marginBottom: 10 }}>
                  Drag to create a task across days, drag a task to move it, or drag its edges to resize. Click a task for details.
                </p>
                <WeekScrollCalendar
                  paged
                  tasks={filteredTasks}
                  events={calendarEvents}
                  projectId={id}
                  onOpenTask={openTask}
                  onOpenEvent={(ev) => setEventModal({ event: ev })}
                  onChanged={loadTasks}
                />
              </>
            ) : filteredTasks.length === 0 ? (
              <div className="empty-s">No tasks scheduled yet.</div>
            ) : (
              <div className="tbl-scroll">
                <table className="tbl tbl-zebra">
                  <thead>
                    <tr>
                      <th className="sticky-col">Title</th>
                      <th>Assignee</th>
                      <th>Status</th>
                      <th>Priority</th>
                      <th>Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTasks.map((t) => (
                      <tr key={t.id} onClick={() => openTask(t.id)} style={{ cursor: 'pointer' }}>
                        <td className="sticky-col" style={{ fontWeight: 500 }}>{t.title}</td>
                        <td>{t.assigned_to || '—'}</td>
                        <td><span className="badge bg-gray">{t.status.replace('_', ' ')}</span></td>
                        <td>{t.priority}</td>
                        <td>{fmtD(t.scheduled_end)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div id={sectionId('Files')} style={{ scrollMarginTop: SECTION_SCROLL_MARGIN }}>
          <div className="ibt" style={{ fontSize: 13, textTransform: 'none', letterSpacing: 0, border: 'none', padding: 0, marginBottom: 14 }}>
            Files
          </div>
          {id && <FilesTab projectId={id} tasks={tasks} />}
        </div>
      </div>

      {id && (
        <FathomImportWidget
          projectId={id}
          projectName={clientFacingProjectName(project.name)}
          onImported={loadTasks}
          onNoteAdded={loadNotes}
        />
      )}

      {showNewNote && id && (
        <NewNoteModal
          projectId={id}
          onClose={() => setShowNewNote(false)}
          onCreated={() => {
            setShowNewNote(false);
            toast('Note saved');
            loadNotes();
          }}
        />
      )}

      {showNewCO && id && (
        <NewChangeOrderModal
          defaultProjectId={id}
          onClose={() => setShowNewCO(false)}
          onCreated={() => {
            setShowNewCO(false);
            toast('Change order created');
            loadChangeOrders();
          }}
        />
      )}

      {selectedCoId && (
        <ChangeOrderDetailModal
          coId={selectedCoId}
          onClose={() => setSelectedCoId(null)}
          onChanged={() => {
            loadChangeOrders();
            api.get<Project>(`/projects/${id}`).then(setProject).catch(() => {});
          }}
        />
      )}

      {selectedCostCode && id && (
        <CostCodeItemsModal
          projectId={id}
          costCodeId={selectedCostCode.id}
          costCodeLabel={selectedCostCode.label}
          onClose={() => setSelectedCostCode(null)}
        />
      )}

      {showNewInvoice && id && (
        <NewInvoiceModal
          defaultProjectId={id}
          onClose={() => setShowNewInvoice(false)}
          onCreated={(invoice) => {
            setShowNewInvoice(false);
            toast('Invoice created');
            loadInvoices();
            // Straight into the popup editor, same tab you're already on --
            // that's where line items, "Add from Estimate", and the
            // contract-total cross-reference actually live, so there's no
            // reason to navigate away from the project you're looking at.
            setSelectedInvoiceId(invoice.id);
          }}
        />
      )}

      {selectedInvoiceId && (
        <InvoiceDetailModal
          invoiceId={selectedInvoiceId}
          onClose={() => setSelectedInvoiceId(null)}
          onInvoiceChanged={() => loadInvoices()}
        />
      )}

      {eventModal && id && (
        <CalendarEventModal
          event={eventModal.event}
          projectId={id}
          onClose={() => setEventModal(null)}
          onSaved={() => {
            setEventModal(null);
            loadCalendarEvents();
          }}
          onDeleted={() => {
            setEventModal(null);
            loadCalendarEvents();
          }}
        />
      )}

      {showNewTask && id && (
        <NewTaskModal
          defaultProjectId={id}
          defaultStatus={newTaskStatus}
          onClose={() => setShowNewTask(false)}
          onSaved={() => {
            setShowNewTask(false);
            toast('Task created');
            loadTasks();
          }}
        />
      )}

      {detailTask && (
        <TaskDetailDrawer
          task={detailTask}
          allTasks={tasks}
          onClose={() => setDetailTask(undefined)}
          onChanged={loadTasks}
          onSaved={() => {
            setDetailTask(undefined);
            toast('Task updated');
            loadTasks();
          }}
          onDeleted={() => {
            setDetailTask(undefined);
            toast('Task deleted');
            loadTasks();
          }}
        />
      )}
    </>
  );
}
