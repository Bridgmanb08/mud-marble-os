import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  DndContext,
  DragOverlay,
  closestCorners,
  pointerWithin,
  useDroppable,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy, useSortable, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { IconMessageCircle, IconChecklist, IconLock, IconChevronDown, IconChevronRight, IconPlus, IconFlag, IconX } from '@tabler/icons-react';
import { api, ApiError } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../ui/Toast';
import { fmtD } from '../../lib/format';
import { colorForPerson } from '../../lib/personColor';
import { hasUnseenComment } from '../../lib/commentSeen';
import { useIsMobile } from '../../hooks/useMediaQuery';
import { useDndSensors } from '../../hooks/useDndSensors';
import { ProjectPicker } from './ProjectPicker';
import type { Task, TaskSubtask, Project, UserDirectoryEntry } from '../../types';
import { taskAssignees } from '../../lib/taskAssignees';
import { isBulkProtectedReminder } from '../../lib/taskGuardrails';

// `short` is the mobile tab label -- the full `label` is too long to fit a
// row of five tab pills on a phone (esp. urgent_today), so each column
// carries a compact name used only by the mobile column switcher.
const COLUMNS = [
  { id: 'upcoming', label: 'Recently Imported Tasks', short: 'Imported' },
  { id: 'in_progress', label: 'In Progress', short: 'In Progress' },
  { id: 'delayed', label: 'Delayed / Blocked', short: 'Blocked' },
  { id: 'urgent_today', label: 'Extremely Important / Urgent — Must Be Done Today', short: 'Urgent' },
  { id: 'complete', label: 'Done', short: 'Done' },
];

const DONE_COLLAPSED_KEY = 'mm.tasks.doneCollapsed';
const SORT_MODE_KEY = 'mm.tasks.sortMode';

// 'manual' = the saved drag order; 'due' = earliest due date first inside each
// column (tasks with no due date go last, ties keep their manual order).
type SortMode = 'manual' | 'due';

function sortIdsByDue(ids: string[], tasksById: Map<string, Task>): string[] {
  return ids
    .map((id, index) => ({ id, index, due: tasksById.get(id)?.scheduled_end || '' }))
    .sort((a, b) => {
      if (a.due && b.due) return a.due < b.due ? -1 : a.due > b.due ? 1 : a.index - b.index;
      if (a.due) return -1;
      if (b.due) return 1;
      return a.index - b.index;
    })
    .map((x) => x.id);
}

const PRIORITY_COLOR: Record<string, string> = {
  low: 'var(--green)',
  normal: 'var(--border-md)',
  high: 'var(--amber)',
  urgent: 'var(--red)',
};

function SubtaskChecklist({ taskId, onChanged }: { taskId: string; onChanged: () => void }) {
  const toast = useToast();
  const [subtasks, setSubtasks] = useState<TaskSubtask[] | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<TaskSubtask[]>(`/tasks/${taskId}/subtasks`)
      .then((rows) => {
        if (!cancelled) setSubtasks(rows);
      })
      .catch(() => {
        if (!cancelled) setSubtasks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  async function toggle(s: TaskSubtask) {
    setSubtasks((prev) => (prev ? prev.map((x) => (x.id === s.id ? { ...x, is_complete: !x.is_complete } : x)) : prev));
    try {
      await api.patch(`/tasks/${taskId}/subtasks/${s.id}`, { is_complete: !s.is_complete });
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed to update subtask', true);
      setSubtasks((prev) => (prev ? prev.map((x) => (x.id === s.id ? { ...x, is_complete: s.is_complete } : x)) : prev));
    }
  }

  async function add() {
    if (!newTitle.trim() || busy) return;
    setBusy(true);
    try {
      const created = await api.post<TaskSubtask>(`/tasks/${taskId}/subtasks`, { title: newTitle.trim() });
      setSubtasks((prev) => [...(prev || []), created]);
      setNewTitle('');
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed to add subtask', true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="task-subtasks" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      {subtasks === null ? (
        <div className="task-meta">Loading…</div>
      ) : (
        <>
          {subtasks.map((s) => (
            <label key={s.id} className="task-subtask-row">
              <input type="checkbox" checked={s.is_complete} onChange={() => toggle(s)} />
              <span className={s.is_complete ? 'done' : ''}>{s.title}</span>
            </label>
          ))}
          <div className="task-subtask-add">
            <input
              className="fi"
              placeholder="Add subtask…"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  add();
                }
              }}
            />
            <button type="button" className="btn btn-ghost btn-sm" onClick={add} disabled={busy || !newTitle.trim()}>
              <IconPlus size={13} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function TaskCard({
  task,
  onClick,
  dragDisabled,
  onChanged,
  projects,
  directory,
  isMobile,
  onMoveStatus,
  columnId,
}: {
  task: Task;
  onClick: () => void;
  dragDisabled: boolean;
  onChanged: () => void;
  projects: Project[];
  directory: UserDirectoryEntry[];
  isMobile: boolean;
  onMoveStatus: (taskId: string, newStatus: string) => void;
  columnId: string;
}) {
  const toast = useToast();
  const { user } = useAuth();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: dragDisabled,
  });
  const [expanded, setExpanded] = useState(false);
  const [clarifyPicking, setClarifyPicking] = useState(false);
  const [pendingChecked, setPendingChecked] = useState<boolean | null>(null);
  const overdue = task.overdue;
  const assignees = taskAssignees(task);
  // A comment counts as "new activity" only if someone else left it and
  // this browser hasn't opened the task since -- your own comment isn't a
  // notification to yourself.
  const unseenComment =
    task.last_comment_author !== user?.name && hasUnseenComment(task.id, task.last_comment_at);

  // Drop the optimistic override once the real task data reflects it --
  // otherwise a stale override could stick around across an unrelated
  // re-render and mask a later change to this same task.
  useEffect(() => {
    if (pendingChecked !== null && (task.status === 'complete') === pendingChecked) {
      setPendingChecked(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.status]);

  async function handleProjectChange(projectId: string) {
    try {
      await api.patch(`/tasks/${task.id}`, { project_id: projectId || null, expected_version: task.version });
      onChanged();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to set project', true);
    }
  }

  async function toggleComplete(e: ChangeEvent<HTMLInputElement>) {
    const next = e.target.checked;
    // Flip the checkbox immediately instead of waiting on the round trip --
    // the request below still fully persists it; this just removes the
    // visible delay while it's in flight, and reverts if it fails.
    setPendingChecked(next);
    try {
      await api.patch(`/tasks/${task.id}`, { status: next ? 'complete' : 'upcoming', expected_version: task.version });
      onChanged();
    } catch (err) {
      setPendingChecked(null);
      toast(err instanceof ApiError ? err.message : 'Failed to update task', true);
    }
  }

  async function setClarify(name: string | null) {
    try {
      await api.patch(`/tasks/${task.id}/clarify`, { clarify_from: name });
      onChanged();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to update flag', true);
    } finally {
      setClarifyPicking(false);
    }
  }

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={onClick}
      className="task-card"
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
        borderLeft: `3px solid ${PRIORITY_COLOR[task.priority] || 'var(--border-md)'}`,
      }}
    >
      <div className="task-title" style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
        <input
          type="checkbox"
          checked={pendingChecked !== null ? pendingChecked : task.status === 'complete'}
          onChange={toggleComplete}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ marginTop: 3, flexShrink: 0, cursor: 'pointer' }}
          title="Mark complete"
        />
        <span>
          {task.is_punch_list && (
            <span className="badge bg-purple" style={{ marginRight: 6, fontSize: 9, padding: '1px 6px', verticalAlign: 2 }}>
              Punch
            </span>
          )}
          {task.title}
        </span>
      </div>
      {isMobile && (
        // Mobile-primary way to move a task between columns -- dragging on
        // a phone is unreliable even with TouchSensor tuned, and a native
        // <select> gets the OS's own touch-optimized picker for free
        // instead of a custom action sheet. Fires the exact same
        // /tasks/reorder call a drag-and-drop move already makes, so
        // desktop drag keeps working unchanged as a secondary path.
        <select
          className="fi"
          value={columnId}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => onMoveStatus(task.id, e.target.value)}
          style={{ fontSize: 11, padding: '3px 4px', marginTop: 4, maxWidth: '100%' }}
        >
          {COLUMNS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      )}
      {task.project_id ? (
        <div className="task-meta">{task.projects?.name?.replace(/\|.*/, '').trim() || 'No project'}</div>
      ) : (
        <ProjectPicker projects={projects} onSelect={handleProjectChange} compact />
      )}
      {assignees.length > 0 ? (
        <div className="task-meta" style={{ marginTop: 3, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {assignees.map((name) => (
            <span key={name} style={{ background: 'var(--bbg)', color: 'var(--btx)', padding: '1px 6px', borderRadius: 10, fontSize: 10 }}>
              {name}
            </span>
          ))}
        </div>
      ) : (
        <div className="task-meta" style={{ marginTop: 3, color: 'var(--amber)' }}>Needs owner</div>
      )}
      {!task.scheduled_end && <div className="task-meta" style={{ marginTop: 3, color: 'var(--amber)' }}>Needs due date</div>}
      {isBulkProtectedReminder(task) && (
        <div className="task-meta" style={{ marginTop: 3, color: 'var(--amber)' }}>Contract reminder — check off on this card, not in bulk</div>
      )}
      {task.clarify_from ? (
        <div
          className="task-meta"
          style={{ marginTop: 3 }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              background: 'var(--amber-bg, #fef3c7)',
              color: 'var(--amber, #b45309)',
              padding: '1px 4px 1px 6px',
              borderRadius: 10,
              fontSize: 10,
            }}
          >
            <IconFlag size={10} /> Needs clarity: {task.clarify_from}
            <button
              type="button"
              className="btn-reset"
              onClick={() => setClarify(null)}
              style={{ display: 'flex', cursor: 'pointer', opacity: 0.7 }}
              title="Clear flag"
            >
              <IconX size={11} />
            </button>
          </span>
        </div>
      ) : clarifyPicking ? (
        <select
          className="fi"
          autoFocus
          value=""
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onBlur={() => setClarifyPicking(false)}
          onChange={(e) => setClarify(e.target.value)}
          style={{ fontSize: 11, padding: '2px 4px', marginTop: 3, maxWidth: '100%' }}
        >
          <option value="">Flag who needs to weigh in…</option>
          {directory.map((u) => (
            <option key={u.id} value={u.name}>
              {u.name}
            </option>
          ))}
        </select>
      ) : (
        <button
          type="button"
          className="btn-reset"
          onClick={(e) => {
            e.stopPropagation();
            setClarifyPicking(true);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ fontSize: 10, color: 'var(--t2)', display: 'flex', alignItems: 'center', gap: 3, cursor: 'pointer', marginTop: 3 }}
        >
          <IconFlag size={11} /> Needs clarity?
        </button>
      )}
      {task.scheduled_end && (
        <div className="task-meta" style={{ marginTop: 3, color: overdue ? 'var(--red)' : undefined, fontWeight: overdue ? 500 : undefined }}>
          {overdue ? '⚠ ' : ''}Due {fmtD(task.scheduled_end)}
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn-reset task-subtask-toggle"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((v) => !v);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ fontSize: 10, color: 'var(--t2)', display: 'flex', alignItems: 'center', gap: 3, cursor: 'pointer' }}
        >
          {expanded ? <IconChevronDown size={11} /> : <IconChevronRight size={11} />}
          <IconChecklist size={11} />
          {task.subtask_total > 0 ? `${task.subtask_complete}/${task.subtask_total}` : 'Add subtask'}
        </button>
        {task.comment_count > 0 && (
          <span
            title={task.last_comment_author ? `Last comment from ${task.last_comment_author}` : undefined}
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: '#fff',
              background: colorForPerson(task.last_comment_author),
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              padding: '2px 6px',
              borderRadius: 20,
              boxShadow: unseenComment ? `0 0 0 2px var(--surface), 0 0 0 4px ${colorForPerson(task.last_comment_author)}` : undefined,
            }}
          >
            <IconMessageCircle size={11} /> {task.comment_count}
          </span>
        )}
        {task.blocked && (
          <span style={{ fontSize: 10, color: 'var(--red)', display: 'flex', alignItems: 'center', gap: 3 }}>
            <IconLock size={11} /> Blocked
          </span>
        )}
      </div>
      {expanded && <SubtaskChecklist taskId={task.id} onChanged={onChanged} />}
    </div>
  );
}

// Rendered inside <DragOverlay> -- a plain visual clone, not a sortable
// item itself (no useSortable/drag listeners, no interactive controls).
// Without this, dnd-kit's only drag feedback is the *actual* card's own
// CSS transform -- but a cross-column move re-parents that DOM node (React
// unmounts it from the source column and mounts a fresh one in the
// destination the moment `columns` state updates), which drops the
// transform/transition mid-gesture and reads as the card "glitching" or
// snapping, specifically at the instant it crosses into a new column.
// DragOverlay renders a floating clone that follows the pointer
// independent of which column's DOM subtree the real item currently
// belongs to, so it stays visually continuous through the whole drag.
function TaskCardPreview({ task }: { task: Task }) {
  const assignees = taskAssignees(task);
  return (
    <div
      className="task-card"
      style={{
        borderLeft: `3px solid ${PRIORITY_COLOR[task.priority] || 'var(--border-md)'}`,
        boxShadow: '0 8px 24px rgba(0,0,0,.18)',
        cursor: 'grabbing',
      }}
    >
      <div className="task-title" style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
        <input type="checkbox" checked={task.status === 'complete'} readOnly style={{ marginTop: 3, flexShrink: 0 }} />
        <span>
          {task.is_punch_list && (
            <span className="badge bg-purple" style={{ marginRight: 6, fontSize: 9, padding: '1px 6px', verticalAlign: 2 }}>
              Punch
            </span>
          )}
          {task.title}
        </span>
      </div>
      {task.project_id && <div className="task-meta">{task.projects?.name?.replace(/\|.*/, '').trim() || 'No project'}</div>}
      {assignees.length > 0 && (
        <div className="task-meta" style={{ marginTop: 3, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {assignees.map((name) => (
            <span key={name} style={{ background: 'var(--bbg)', color: 'var(--btx)', padding: '1px 6px', borderRadius: 10, fontSize: 10 }}>
              {name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Column({
  id,
  label,
  taskIds,
  tasksById,
  onTaskClick,
  onAddTask,
  dragDisabled,
  onChanged,
  projects,
  directory,
  collapsible,
  collapsed,
  onToggleCollapse,
  isMobile,
  onMoveStatus,
}: {
  id: string;
  label: string;
  taskIds: string[];
  tasksById: Map<string, Task>;
  onTaskClick: (id: string) => void;
  onAddTask: () => void;
  dragDisabled: boolean;
  onChanged: () => void;
  projects: Project[];
  directory: UserDirectoryEntry[];
  collapsible?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  isMobile: boolean;
  onMoveStatus: (taskId: string, newStatus: string) => void;
}) {
  const { setNodeRef } = useDroppable({ id });
  return (
    <div className="col" ref={setNodeRef}>
      <div
        className="col-hd"
        style={collapsible ? { cursor: 'pointer' } : undefined}
        onClick={collapsible ? onToggleCollapse : undefined}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {collapsible && (collapsed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />)}
          {label}
        </span>
        <span style={{ background: 'var(--border)', padding: '1px 7px', borderRadius: 10, fontSize: 11 }}>{taskIds.length}</span>
      </div>
      {/* Kept mounted (just hidden) rather than unmounted while collapsed, so
          dnd-kit's SortableContext doesn't lose track of these items and drag-
          and-drop into this column keeps working without expanding it first. */}
      <div style={{ display: collapsed ? 'none' : undefined }}>
        <SortableContext items={taskIds} strategy={verticalListSortingStrategy}>
          {taskIds.map((taskId) => {
            const t = tasksById.get(taskId);
            if (!t) return null;
            return (
              <TaskCard
                key={taskId}
                task={t}
                onClick={() => onTaskClick(taskId)}
                dragDisabled={dragDisabled}
                onChanged={onChanged}
                projects={projects}
                directory={directory}
                isMobile={isMobile}
                onMoveStatus={onMoveStatus}
                columnId={id}
              />
            );
          })}
        </SortableContext>
        <button className="btn btn-ghost btn-sm" style={{ width: '100%', marginTop: 6, color: 'var(--t2)', justifyContent: 'center' }} onClick={onAddTask}>
          + Add
        </button>
      </div>
    </div>
  );
}

export function KanbanBoard({
  tasks,
  onTaskClick,
  onAddTask,
  onChanged,
  filtersActive,
}: {
  tasks: Task[];
  onTaskClick: (id: string) => void;
  onAddTask: (status: string) => void;
  onChanged: () => void;
  filtersActive?: boolean;
}) {
  const toast = useToast();
  const isMobile = useIsMobile();
  const [columns, setColumns] = useState<Record<string, string[]>>({});
  const [projects, setProjects] = useState<Project[]>([]);
  const [directory, setDirectory] = useState<UserDirectoryEntry[]>([]);
  const [doneCollapsed, setDoneCollapsed] = useState(() => {
    try {
      return localStorage.getItem(DONE_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  // Mobile-only: the board becomes a tabbed single-column view instead of a
  // side-by-side grid, so exactly one column is shown at a time and the user
  // taps a tab to switch rather than scrolling past all five stacked
  // sections. Session-only (not persisted) -- it's a lightweight view toggle.
  // Defaults to 'in_progress', the column people live in day to day.
  const [activeMobileCol, setActiveMobileCol] = useState('in_progress');
  const [sortMode, setSortMode] = useState<SortMode>(() => {
    try {
      return localStorage.getItem(SORT_MODE_KEY) === 'due' ? 'due' : 'manual';
    } catch {
      return 'manual';
    }
  });
  const dueSort = sortMode === 'due';
  // Drives <DragOverlay> -- see TaskCardPreview's comment for why this
  // exists at all.
  const [activeId, setActiveId] = useState<string | null>(null);
  const tasksById = new Map(tasks.map((t) => [t.id, t]));
  const snapshotRef = useRef<Record<string, string[]> | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(DONE_COLLAPSED_KEY, doneCollapsed ? '1' : '0');
    } catch {
      // ignore (e.g. private browsing / storage disabled)
    }
  }, [doneCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem(SORT_MODE_KEY, sortMode);
    } catch {
      // ignore
    }
  }, [sortMode]);

  useEffect(() => {
    // Derived from COLUMNS itself, not a hand-copied literal -- a hardcoded
    // `{ upcoming: [], ... }` object here previously went stale the moment
    // a 5th column (urgent_today) was added to COLUMNS: prev[overCol] in
    // handleDragOver below was undefined for the new column, and spreading
    // undefined (`[...prev[overCol], id]`) threw, crashing the whole board
    // to a blank screen the instant a task was dropped into it.
    const grouped: Record<string, string[]> = Object.fromEntries(COLUMNS.map((c) => [c.id, []]));
    for (const t of tasks) {
      const col = t.status === 'blocked' ? 'delayed' : grouped[t.status] ? t.status : 'upcoming';
      grouped[col].push(t.id);
    }
    if (sortMode === 'due') {
      for (const colId of Object.keys(grouped)) grouped[colId] = sortIdsByDue(grouped[colId], tasksById);
    }
    setColumns(grouped);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, sortMode]);

  useEffect(() => {
    api.get<Project[]>('/projects').then(setProjects).catch(() => {});
    api.get<UserDirectoryEntry[]>('/users/directory').then(setDirectory).catch(() => {});
  }, []);

  const sensors = useDndSensors();

  function findColumn(id: string): string | undefined {
    return Object.keys(columns).find((col) => columns[col].includes(id));
  }

  // `closestCorners` alone measures corner-to-corner distance between rects,
  // which is unreliable for an *empty* column -- there's nothing but the
  // column's own (large) droppable rect to compare against, and it can lose
  // out to the still-registered rect of the card being dragged. Checking
  // literal pointer containment first (pointerWithin) fixes empty-column
  // drops; falling back to closestCorners keeps precise card-to-card
  // collision (e.g. dropping between two cards) working as before.
  const collisionDetection: CollisionDetection = (args) => {
    const pointerCollisions = pointerWithin(args);
    return pointerCollisions.length > 0 ? pointerCollisions : closestCorners(args);
  };

  function handleDragStart(event: DragStartEvent) {
    // Snapshot so we can cleanly roll back if the server rejects this move
    // (stale version, someone else moved the board, etc.) instead of leaving
    // the UI in a state that doesn't match what was actually saved.
    snapshotRef.current = columns;
    setActiveId(event.active.id as string);
  }

  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over) return;
    const activeCol = findColumn(active.id as string);
    const overCol = COLUMNS.some((c) => c.id === over.id) ? (over.id as string) : findColumn(over.id as string);
    if (!activeCol || !overCol || activeCol === overCol) return;

    setColumns((prev) => {
      const activeItems = prev[activeCol].filter((id) => id !== active.id);
      const overItems = [...prev[overCol], active.id as string];
      return { ...prev, [activeCol]: activeItems, [overCol]: overItems };
    });
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    const rollback = snapshotRef.current;
    snapshotRef.current = null;

    // Every early return below must clear activeId itself -- it's what
    // was driving <DragOverlay>, and none of these paths reach the
    // try/finally further down. Missing one here means a drop that lands
    // on nothing valid (off the board entirely, etc.) leaves the floating
    // preview card stuck on screen after the drag has visually ended.
    if (!over) {
      setActiveId(null);
      return;
    }
    // Always derive the destination from *this* drop event (`over`), not
    // from the live `columns` state -- keeps status persistence correct
    // even if handleDragOver's running preview ever falls behind.
    const overCol = COLUMNS.some((c) => c.id === over.id) ? (over.id as string) : findColumn(over.id as string);
    if (!overCol) {
      setActiveId(null);
      return;
    }

    // Where the task started, from the snapshot taken at drag start --
    // reliable regardless of how many (possibly stale) dragover updates
    // happened in between, unlike re-deriving it from `columns` here.
    const originalCol = rollback
      ? Object.keys(rollback).find((col) => rollback[col].includes(active.id as string))
      : findColumn(active.id as string);
    if (!originalCol) {
      setActiveId(null);
      return;
    }
    const statusChanged = originalCol !== overCol;

    if (dueSort && !statusChanged) {
      // Order is set by due date here, so dropping a card back in its own
      // column just snaps it back (change the due date to move it).
      if (rollback) setColumns(rollback);
      setActiveId(null);
      return;
    }

    let finalColumns = columns;
    if (!statusChanged) {
      const ids = columns[overCol] || [];
      const oldIndex = ids.indexOf(active.id as string);
      const newIndex = ids.indexOf(over.id as string);
      if (oldIndex !== newIndex && newIndex !== -1) {
        finalColumns = { ...columns, [overCol]: arrayMove(ids, oldIndex, newIndex) };
        setColumns(finalColumns);
      }
    } else {
      // Cross-column: rebuild the bucketing from scratch so the dragged
      // task ends up in exactly one column -- the real destination -- no
      // matter what handleDragOver's running state currently thinks.
      const cleaned: Record<string, string[]> = {};
      for (const colId of Object.keys(columns)) {
        cleaned[colId] = columns[colId].filter((id) => id !== active.id);
      }
      cleaned[overCol] = [...(cleaned[overCol] || []), active.id as string];
      if (dueSort) cleaned[overCol] = sortIdsByDue(cleaned[overCol], tasksById);
      finalColumns = cleaned;
      setColumns(finalColumns);
    }

    if (filtersActive && !statusChanged) {
      // Reordering position within a column requires knowing every sibling's
      // order, but a filter can be hiding some of them -- recomputing
      // positions from this partial view would silently scramble the hidden
      // ones. Skip saving the reorder and snap back to the last known order.
      if (rollback) setColumns(rollback);
      setActiveId(null);
      return;
    }

    // Send each task's last-known version so the backend can reject the
    // whole batch (409) if something else changed the board first, rather
    // than silently overwriting a concurrent edit. Scoped to just the
    // DESTINATION column's tasks, not the whole board -- this used to flatten
    // every column into one payload, so a completely unrelated edit in a
    // column nobody touched (or even a previous, already-applied drag) could
    // 409 a drag that had nothing to do with it, and every drag bumped the
    // version of every task on the board. The origin column's remaining
    // tasks are deliberately left untouched (not renumbered) -- position is
    // a loose sort key, not a required-contiguous sequence, so a gap where
    // the dragged task used to be doesn't break `order=position.asc`.
    const items = filtersActive || dueSort
      ? // Cross-column moves are safe even while filtered -- they only touch
        // the dragged task, not any hidden sibling's position. `position` is
        // omitted (not guessed client-side) since the filtered view can't
        // see the destination column's real siblings to compute "the end"
        // from -- the backend appends using its own unfiltered query.
        [
          {
            id: active.id as string,
            status: overCol,
            expected_version: tasksById.get(active.id as string)?.version,
          },
        ]
      : (finalColumns[overCol] || []).map((id, index) => ({
          id,
          status: overCol,
          position: index,
          expected_version: tasksById.get(id)?.version,
        }));

    try {
      await api.patch('/tasks/reorder', { items });
      onChanged();
    } catch (e) {
      if (rollback) setColumns(rollback);
      const message =
        e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Failed to save the new order';
      toast(message, true);
      onChanged();
    } finally {
      setActiveId(null);
    }
  }

  // Mobile-primary path for moving a task to a different status -- fires
  // the exact same single-item shape handleDragEnd already sends for a
  // filtered cross-column drag, so this is a second UI entry point into
  // the existing move logic, not a new backend contract.
  async function handleMobileStatusChange(taskId: string, newStatus: string) {
    const originalCol = findColumn(taskId);
    if (!originalCol || originalCol === newStatus) return;
    const rollback = columns;
    const cleaned: Record<string, string[]> = {};
    for (const colId of Object.keys(columns)) {
      cleaned[colId] = columns[colId].filter((id) => id !== taskId);
    }
    cleaned[newStatus] = [...(cleaned[newStatus] || []), taskId];
    setColumns(cleaned);
    try {
      await api.patch('/tasks/reorder', {
        items: [{ id: taskId, status: newStatus, expected_version: tasksById.get(taskId)?.version }],
      });
      onChanged();
    } catch (e) {
      setColumns(rollback);
      const message = e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Failed to move task';
      toast(message, true);
    }
  }

  return (
    <>
      {filtersActive && (
        <div className="alert alert-a" style={{ marginBottom: 12 }}>
          A filter is active — dragging a card to a different column still updates its status, but reordering
          within the same column is disabled until you clear filters (it could scramble the hidden tasks' order).
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginBottom: 10, fontSize: 12, color: 'var(--t3)' }}>
        Sort within columns
        <select
          className="fi"
          style={{ width: 'auto', fontSize: 12, padding: '3px 8px' }}
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as SortMode)}
          title="How tasks are ordered inside each column"
        >
          <option value="manual">My order (drag to reorder)</option>
          <option value="due">Due date (earliest first)</option>
        </select>
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        {isMobile && (
          // Mobile column switcher: one pill per column (with its live task
          // count) that swaps which single column is shown below, so a phone
          // shows one focused column at a time instead of a long scroll past
          // all five. Horizontally scrollable so all five pills fit any width.
          <div className="board-tabs" role="tablist" aria-label="Task columns">
            {COLUMNS.map((col) => {
              const active = col.id === activeMobileCol;
              return (
                <button
                  key={col.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`board-tab${active ? ' active' : ''}`}
                  onClick={() => setActiveMobileCol(col.id)}
                >
                  {col.short}
                  <span className="board-tab-count">{(columns[col.id] || []).length}</span>
                </button>
              );
            })}
          </div>
        )}
        <div className="board">
          {COLUMNS.filter((col) => !isMobile || col.id === activeMobileCol).map((col) => {
            // Desktop 'complete' keeps its existing collapse toggle and
            // persisted state. On mobile the board is a tabbed single-column
            // view (only the active column renders above), so no column is
            // collapsible there -- the tab already scopes what's shown.
            const isDoneCol = col.id === 'complete';
            const collapsible = !isMobile && isDoneCol;
            const collapsed = !isMobile && isDoneCol && doneCollapsed;
            const onToggleCollapse = () => setDoneCollapsed((v) => !v);
            return (
              <Column
                key={col.id}
                id={col.id}
                label={col.label}
                taskIds={columns[col.id] || []}
                tasksById={tasksById}
                onTaskClick={onTaskClick}
                onAddTask={() => onAddTask(col.id)}
                dragDisabled={false}
                onChanged={onChanged}
                projects={projects}
                directory={directory}
                collapsible={collapsible}
                collapsed={collapsed}
                onToggleCollapse={onToggleCollapse}
                isMobile={isMobile}
                onMoveStatus={handleMobileStatusChange}
              />
            );
          })}
        </div>
        <DragOverlay>{activeId && tasksById.get(activeId) ? <TaskCardPreview task={tasksById.get(activeId)!} /> : null}</DragOverlay>
      </DndContext>
    </>
  );
}
