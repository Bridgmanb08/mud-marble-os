import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DndContext, closestCenter, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy, useSortable, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { IconPlus, IconBuilding, IconGripVertical, IconChevronDown, IconChevronRight, IconHelmet } from '@tabler/icons-react';
import { api, ApiError } from '../api/client';
import { useToast } from '../components/ui/Toast';
import { useDndSensors } from '../hooks/useDndSensors';
import { fmt } from '../lib/format';
import { clientFacingProjectName, workingProjectName } from '../lib/naming';
import type { Foreman, Project, ProjectBoardLayout } from '../types';
import { NewProjectModal } from '../components/projects/NewProjectModal';
import { ForemanChip } from '../components/projects/ForemanChip';
import { ForemenModal } from '../components/projects/ForemenModal';
import { useForemen } from '../hooks/useForemen';
import { ProjectRowMenu } from '../components/projects/ProjectRowMenu';
import { Skeleton } from '../components/ui/Skeleton';
import { FIELD_JOB_STATUSES, PROJECT_STATUS_BADGE, PROJECT_STATUS_OPTIONS as PROJECT_STATUS_ORDER, projectStatusLabel, statusOptionsIncluding } from '../lib/projectStatuses';

const FILTERS = ['all', 'lead', 'vetting', 'estimating', 'proposed', 'pre_construction', 'active', 'blue_tape', 'closed', 'warranty', 'on_hold'];

// Applies a saved custom section order on top of the app's canonical
// pipeline order. Statuses the user has explicitly arranged stay in that
// order. A status that isn't in the saved order yet (a brand-new status
// such as Blue Tape, or the first load before anything's been customized)
// is inserted at its pipeline position, so it shows up between its
// neighbors instead of being stuck at the end.
function orderedStatuses(customOrder: string[], present: string[]): string[] {
  if (customOrder.length === 0) {
    const known = PROJECT_STATUS_ORDER.filter((s) => present.includes(s));
    const rest = present.filter((s) => !(PROJECT_STATUS_ORDER as readonly string[]).includes(s)).sort();
    return [...known, ...rest];
  }
  const known = customOrder.filter((s) => present.includes(s));
  const missing = present.filter((s) => !customOrder.includes(s));
  const missingKnown = PROJECT_STATUS_ORDER.filter((s) => missing.includes(s));
  const missingRest = missing.filter((s) => !(PROJECT_STATUS_ORDER as readonly string[]).includes(s)).sort();
  // A saved order from before a status existed would otherwise stick the new
  // section on the end. Drop it into its pipeline slot instead, so Blue Tape
  // lands between Active and Closed even when someone has rearranged sections.
  let order = [...known];
  for (const status of missingKnown) order = insertAtPipelinePosition(order, status);
  return [...order, ...missingRest];
}

function insertAtPipelinePosition(order: string[], status: string): string[] {
  const canonIndex = PROJECT_STATUS_ORDER.indexOf(status as (typeof PROJECT_STATUS_ORDER)[number]);
  let insertAt = order.length;
  for (let i = 0; i < order.length; i++) {
    const idx = PROJECT_STATUS_ORDER.indexOf(order[i] as (typeof PROJECT_STATUS_ORDER)[number]);
    if (idx !== -1 && idx > canonIndex) {
      insertAt = i;
      break;
    }
  }
  const next = [...order];
  next.splice(insertAt, 0, status);
  return next;
}

export default function Projects() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [filter, setFilter] = useState('all');
  const [showNew, setShowNew] = useState(false);
  const [showForemen, setShowForemen] = useState(false);
  const { foremen, byId: foremanById, reload: reloadForemen } = useForemen();
  const [editing, setEditing] = useState<Project | null>(null);
  // Saved section order/collapse state -- fetched once, then kept in sync
  // locally (optimistic) as the user drags/collapses, PUT back to persist.
  const [statusOrder, setStatusOrder] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const toast = useToast();
  const sensors = useDndSensors();
  // Collapse used to call saveLayout from inside the setState updater. React's
  // dev strict mode runs that updater twice, so the first two saves both tried
  // to insert the user's layout row and the second one failed. The ref is the
  // value the click just wrote; the queue waits for the previous save so a
  // fast second click updates that row instead of inserting another.
  const collapsedRef = useRef<Record<string, boolean>>({});
  const layoutQueue = useRef<Promise<void>>(Promise.resolve());

  async function load() {
    try {
      const data = await api.get<Project[]>('/projects');
      setProjects(data);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed to load projects', true);
      setProjects([]);
    }
  }

  useEffect(() => {
    load();
    api
      .get<ProjectBoardLayout>('/projects/board-layout')
      .then((layout) => {
        setStatusOrder(layout.status_order);
        const nextCollapsed = Object.fromEntries(layout.collapsed_statuses.map((s) => [s, true]));
        collapsedRef.current = nextCollapsed;
        setCollapsed(nextCollapsed);
      })
      .catch(() => {
        // No saved layout yet (or failed to load) -- canonical order,
        // nothing collapsed, same as before this feature existed.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    if (!projects) return [];
    return filter === 'all' ? projects : projects.filter((p) => p.status === filter);
  }, [projects, filter]);

  // Grouped by status -- same pipeline-order pattern as the Estimates page's
  // own project-status grouping, just one axis instead of two (a project has
  // only its own status, not a separate line-item-style status to track).
  // The existing filter chips above still narrow this down first, so picking
  // one status naturally collapses this to a single section. Section order
  // defaults to the canonical pipeline order but can be dragged into
  // whatever order the user prefers (persisted via statusOrder).
  const groups = useMemo(() => {
    const map = new Map<string, Project[]>();
    for (const p of filtered) {
      if (!map.has(p.status)) map.set(p.status, []);
      map.get(p.status)!.push(p);
    }
    return orderedStatuses(statusOrder, [...map.keys()]).map((status) => ({ status, items: map.get(status)! }));
  }, [filtered, statusOrder]);

  function saveLayout(next: { status_order?: string[]; collapsed_statuses?: string[] }) {
    layoutQueue.current = layoutQueue.current.catch(() => undefined).then(async () => {
      try {
        await api.put('/projects/board-layout', next);
      } catch (e) {
        toast(e instanceof ApiError ? e.message : 'Failed to save your project board layout', true);
      }
    });
  }

  function toggleCollapsed(status: string) {
    const next = { ...collapsedRef.current, [status]: !collapsedRef.current[status] };
    collapsedRef.current = next;
    setCollapsed(next);
    saveLayout({ collapsed_statuses: Object.keys(next).filter((s) => next[s]) });
  }

  function handleSectionDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const currentOrder = groups.map((g) => g.status);
    const oldIndex = currentOrder.indexOf(active.id as string);
    const newIndex = currentOrder.indexOf(over.id as string);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(currentOrder, oldIndex, newIndex);
    setStatusOrder(reordered);
    saveLayout({ status_order: reordered });
  }

  const activeCount = projects?.filter((p) => FIELD_JOB_STATUSES.has(p.status)).length ?? 0;
  const totalContractValue = projects?.reduce((s, p) => s + (p.contract_value || 0), 0) ?? 0;

  async function handleStatusChange(project: Project, newStatus: string) {
    const previous = project.status;
    setProjects((prev) => prev && prev.map((p) => (p.id === project.id ? { ...p, status: newStatus } : p)));
    try {
      await api.patch(`/projects/${project.id}`, { status: newStatus });
    } catch (e) {
      setProjects((prev) => prev && prev.map((p) => (p.id === project.id ? { ...p, status: previous } : p)));
      toast(e instanceof ApiError ? e.message : 'Failed to update status', true);
    }
  }

  async function handleForemanChange(project: Project, foremanId: string | null) {
    const previous = project.foreman_id ?? null;
    setProjects((prev) => prev && prev.map((p) => (p.id === project.id ? { ...p, foreman_id: foremanId } : p)));
    try {
      await api.patch(`/projects/${project.id}`, { foreman_id: foremanId });
    } catch (e) {
      setProjects((prev) => prev && prev.map((p) => (p.id === project.id ? { ...p, foreman_id: previous } : p)));
      toast(e instanceof ApiError ? e.message : 'Failed to save foreman', true);
    }
  }

  async function handleDelete(project: Project) {
    if (
      !window.confirm(
        `Permanently delete "${workingProjectName(project)}"? Its tasks, notes, and files will be deleted too. This can't be undone.`
      )
    )
      return;
    try {
      await api.delete(`/projects/${project.id}`);
      toast('Project deleted');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed to delete project', true);
    }
  }

  return (
    <>
      <div className="ph">
        <div>
          <h1>Projects</h1>
          <p>All active and pipeline projects, grouped by status</p>
        </div>
        <div className="ph-actions">
          <button className="btn btn-sm" onClick={() => setShowForemen(true)} title="Add foremen and set the color for each">
            <IconHelmet size={14} /> Foremen
          </button>
          <button className="btn btn-p btn-sm" onClick={() => setShowNew(true)}>
            <IconPlus size={14} /> New project
          </button>
        </div>
      </div>

      <div className="metrics">
        <div className="metric">
          <div className="m-label">Total projects</div>
          <div className="m-val">{projects?.length ?? 0}</div>
        </div>
        <div className="metric">
          <div className="m-label">Active builds</div>
          <div className="m-val">{activeCount}</div>
        </div>
        <div className="metric">
          <div className="m-label">Total contract value</div>
          <div className="m-val" style={{ fontSize: 17 }}>
            {fmt(totalContractValue)}
          </div>
        </div>
      </div>

      <div className="sh">
        <div className="st">All projects</div>
        <div className="filters">
          {FILTERS.map((f) => (
            <button key={f} className={`fb${filter === f ? ' on' : ''}`} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All' : projectStatusLabel(f)}
            </button>
          ))}
        </div>
      </div>

      {projects === null ? (
        Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="pc">
            <div className="pi">
              <Skeleton width={180} height={13} style={{ marginBottom: 6 }} />
              <Skeleton width={120} height={12} />
            </div>
          </div>
        ))
      ) : filtered.length === 0 ? (
        <div className="empty">
          <IconBuilding size={32} color="var(--t3)" style={{ display: 'block', margin: '0 auto 12px' }} />
          <div className="empty-t">No projects</div>
          <div className="empty-s">Create a project to get started.</div>
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleSectionDragEnd}>
          <SortableContext items={groups.map((g) => g.status)} strategy={verticalListSortingStrategy}>
            {groups.map(({ status, items }) => (
              <ProjectStatusSection
                key={status}
                status={status}
                items={items}
                collapsed={!!collapsed[status]}
                dragDisabled={filter !== 'all'}
                onToggleCollapsed={() => toggleCollapsed(status)}
                foremanById={foremanById}
                foremen={foremen}
                onForemanChange={handleForemanChange}
                onNavigate={(id) => navigate(`/projects/${id}`)}
                onStatusChange={handleStatusChange}
                onEdit={setEditing}
                onDelete={handleDelete}
              />
            ))}
          </SortableContext>
        </DndContext>
      )}

      {editing && (
        <NewProjectModal
          project={editing}
          onClose={() => setEditing(null)}
          onCreated={() => {
            setEditing(null);
            toast('Project updated');
            load();
          }}
        />
      )}

      {showForemen && <ForemenModal foremen={foremen} onClose={() => setShowForemen(false)} onChanged={reloadForemen} />}

      {showNew && (
        <NewProjectModal
          onClose={() => setShowNew(false)}
          onCreated={() => {
            setShowNew(false);
            toast('Project created');
            load();
          }}
        />
      )}
    </>
  );
}

function ProjectStatusSection({
  status,
  items,
  collapsed,
  dragDisabled,
  onToggleCollapsed,
  foremanById,
  foremen,
  onForemanChange,
  onNavigate,
  onStatusChange,
  onEdit,
  onDelete,
}: {
  status: string;
  items: Project[];
  foremanById: Map<string, Foreman>;
  foremen: Foreman[];
  onForemanChange: (project: Project, foremanId: string | null) => void;
  collapsed: boolean;
  dragDisabled: boolean;
  onToggleCollapsed: () => void;
  onNavigate: (id: string) => void;
  onStatusChange: (project: Project, newStatus: string) => void;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: status,
    disabled: dragDisabled,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ marginBottom: 20, transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
    >
      <div className="sh">
        <div className="st" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn-reset"
            {...(dragDisabled ? {} : attributes)}
            {...(dragDisabled ? {} : listeners)}
            style={{
              display: 'flex',
              cursor: dragDisabled ? 'not-allowed' : 'grab',
              color: dragDisabled ? 'var(--border-md)' : 'var(--t3)',
              touchAction: 'none',
            }}
            title={dragDisabled ? 'Clear the status filter to reorder sections' : 'Drag to reorder this section'}
          >
            <IconGripVertical size={14} />
          </button>
          <button type="button" className="btn-reset" onClick={onToggleCollapsed} style={{ display: 'flex', color: 'var(--t2)' }} title={collapsed ? 'Expand' : 'Minimize'}>
            {collapsed ? <IconChevronRight size={16} /> : <IconChevronDown size={16} />}
          </button>
          {projectStatusLabel(status)} ({items.length})
        </div>
      </div>
      {!collapsed &&
        items.map((p) => (
          <ProjectCard
            key={p.id}
            project={p}
            foreman={p.foreman_id ? foremanById.get(p.foreman_id) : undefined}
            foremen={foremen}
            onForemanChange={onForemanChange}
            onNavigate={() => onNavigate(p.id)}
            onStatusChange={onStatusChange}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
    </div>
  );
}

function ProjectCard({
  project: p,
  foreman,
  foremen,
  onForemanChange,
  onNavigate,
  onStatusChange,
  onEdit,
  onDelete,
}: {
  project: Project;
  foreman?: Foreman;
  foremen: Foreman[];
  onForemanChange: (project: Project, foremanId: string | null) => void;
  onNavigate: () => void;
  onStatusChange: (project: Project, newStatus: string) => void;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
}) {
  return (
    <div
      className="pc"
      role="link"
      tabIndex={0}
      style={{
        textDecoration: 'none',
        color: 'inherit',
        cursor: 'pointer',
        // The foreman's color down the left edge, matching the CFO spreadsheet.
        borderLeft: `5px solid ${foreman ? foreman.color : 'transparent'}`,
      }}
      onClick={onNavigate}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onNavigate();
      }}
    >
      <div className="pi">
        <div className="pn">{workingProjectName(p)}</div>
        {p.internal_title?.trim() && (
          <div className="ps" style={{ marginTop: -2 }}>Shown to client: {clientFacingProjectName(p.name)}</div>
        )}
        <div className="ps">
          {p.clients ? `${p.clients.first_name || ''} ${p.clients.last_name || ''}`.trim() : 'No client'}
          {p.project_type ? ` · ${p.project_type}` : ''}
        </div>
      </div>
      <div className="pm">
        <ForemanChip foreman={foreman} />
        {p.contract_value ? <span style={{ fontSize: 12, color: 'var(--t2)' }}>{fmt(p.contract_value)}</span> : null}
        <select
          className={`badge ${PROJECT_STATUS_BADGE[p.status] || 'bg-gray'}`}
          style={{ border: 'none', WebkitAppearance: 'none', appearance: 'none', cursor: 'pointer', textTransform: 'capitalize', font: 'inherit' }}
          value={p.status}
          title="Change status"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            e.stopPropagation();
            onStatusChange(p, e.target.value);
          }}
        >
          {statusOptionsIncluding(p.status).map((s) => (
            <option key={s} value={s}>
              {projectStatusLabel(s)}
            </option>
          ))}
        </select>
        <ProjectRowMenu
          foremen={foremen}
          foremanId={p.foreman_id ?? null}
          onForemanChange={(id) => onForemanChange(p, id)}
          onEdit={() => onEdit(p)}
          onDelete={() => onDelete(p)}
        />
      </div>
    </div>
  );
}
