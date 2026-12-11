import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { IconTrash, IconLock, IconPlus, IconAlertTriangle } from '@tabler/icons-react';
import { api, ApiError } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { MentionTextarea } from '../ui/MentionTextarea';
import { TaskFilesSection } from './TaskFilesSection';
import { NewSubcontractorModal } from '../subcontractors/NewSubcontractorModal';
import { MultiAssigneeInput } from './MultiAssigneeInput';
import { ProjectPicker } from './ProjectPicker';
import { openDatePicker } from '../../lib/datePicker';
import { useReferenceData } from '../../reference-data/ReferenceDataContext';
import { colorForPerson, initialsForPerson } from '../../lib/personColor';
import { markCommentsSeen } from '../../lib/commentSeen';
import { mergeCustomPhases } from '../../lib/projectPhases';
import { taskAssignees } from '../../lib/taskAssignees';
import type { Project, Task, TaskComment, TaskDependency, TaskSubtask, UserDirectoryEntry } from '../../types';

// Small, fixed set -- iMessage-tapback style, not a full picker -- kept
// deliberately narrow per "don't make it too complicated": a quick
// acknowledgment (👀 = seen it, 🎉 = nice, 👍/👎 = approve/concern, ❤️ = thanks,
// 😂 = lighten it up) rather than a searchable emoji grid.
const REACTION_EMOJIS = ['❤️', '👍', '👎', '😂', '🎉', '👀'];

// One comment bubble -- hovering reveals a small "react" button pinned to
// the bubble's top-right corner (same spot iMessage's tapback popup anchors
// from), which opens a row of the fixed emoji set. Existing reactions render
// as small pill badges below the comment text; clicking a pill you're
// already in toggles it off (mirrors the backend's toggle-on-repeat-emoji
// behavior).
function CommentBubble({ comment, onReact }: { comment: TaskComment; onReact: (emoji: string) => void }) {
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <div
      style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}
      // Auto-close the picker when the mouse leaves the bubble -- a
      // desktop-only nicety (touch has no "leave" event, so on a phone the
      // picker just stays open until an emoji is tapped, which is fine).
      onMouseLeave={() => setPickerOpen(false)}
    >
      <div
        style={{
          width: 26,
          height: 26,
          borderRadius: '50%',
          background: colorForPerson(comment.author),
          color: '#fff',
          fontSize: 11,
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {initialsForPerson(comment.author)}
      </div>
      <div
        style={{
          flex: 1,
          position: 'relative',
          background: 'var(--bg)',
          borderLeft: `3px solid ${colorForPerson(comment.author)}`,
          borderRadius: 6,
          padding: '6px 10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>{comment.author}</span>
          <span style={{ fontSize: 10, color: 'var(--t3)' }}>{new Date(comment.created_at).toLocaleString()}</span>
        </div>
        <div style={{ fontSize: 13, marginTop: 2, whiteSpace: 'pre-wrap' }}>{comment.content}</div>

        {comment.reactions.length > 0 && (
          <div style={{ display: 'flex', gap: 4, marginTop: 5, flexWrap: 'wrap' }}>
            {comment.reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                className="btn-reset"
                onClick={() => onReact(r.emoji)}
                title={r.people.join(', ')}
                style={{
                  fontSize: 11,
                  padding: '1px 6px',
                  borderRadius: 20,
                  border: `1px solid ${r.reacted_by_me ? 'var(--accent)' : 'var(--border)'}`,
                  background: r.reacted_by_me ? 'var(--brand-cream)' : 'var(--surface)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                }}
              >
                <span>{r.emoji}</span>
                <span style={{ color: 'var(--t2)' }}>{r.count}</span>
              </button>
            ))}
          </div>
        )}

        {/* Always mounted (not gated on `hovering`) -- onMouseEnter/
            onMouseLeave never fire on a touchscreen, so a hover-only
            render condition meant this button simply never appeared on a
            phone at all, not just "hidden until you touch it". Visibility
            is CSS-driven instead: dim by default, full opacity on
            `:hover`/`:focus-within` for a mouse, and forced fully visible
            under `@media(hover:none)` so touch devices -- which can never
            satisfy a :hover rule -- always see it. */}
        <button
          type="button"
          className="btn-reset comment-react-btn"
          onClick={() => setPickerOpen((v) => !v)}
          title="React"
          style={{
            position: 'absolute',
            top: -10,
            right: -6,
            width: 22,
            height: 22,
            borderRadius: '50%',
            background: 'var(--surface)',
            border: '1px solid var(--border-md)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 12,
            cursor: 'pointer',
            boxShadow: '0 1px 4px rgba(0,0,0,.15)',
          }}
        >
          🙂
        </button>

        {pickerOpen && (
          <div
            style={{
              position: 'absolute',
              top: -38,
              right: -6,
              zIndex: 20,
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 20,
              padding: '4px 6px',
              display: 'flex',
              gap: 4,
              boxShadow: '0 2px 10px rgba(0,0,0,.16)',
            }}
          >
            {REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="btn-reset"
                onClick={() => {
                  onReact(emoji);
                  setPickerOpen(false);
                }}
                style={{ fontSize: 16, cursor: 'pointer', lineHeight: 1 }}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface TaskDetailDrawerProps {
  task: Task;
  allTasks: Task[];
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
  onChanged?: () => void;
}

export function TaskDetailDrawer({ task, allTasks, onClose, onSaved, onDeleted, onChanged }: TaskDetailDrawerProps) {
  const toast = useToast();
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [directory, setDirectory] = useState<UserDirectoryEntry[]>([]);
  const { costCodes: costCodesData, subcontractors: subcontractorsData, refreshSubcontractors } = useReferenceData();
  const costCodes = costCodesData ?? [];
  const subcontractors = subcontractorsData ?? [];
  const [title, setTitle] = useState(task.title);
  const [projectId, setProjectId] = useState(task.project_id || '');
  const [assignees, setAssignees] = useState<string[]>(taskAssignees(task));
  const [clarifyFrom, setClarifyFrom] = useState(task.clarify_from || '');
  const [subcontractorId, setSubcontractorId] = useState(task.subcontractor_id || '');
  // Tracks the task's real version across auto-saved fields (like the
  // subcontractor select below) so the main Save button and /clarify PATCH
  // don't send a now-stale expected_version and get rejected with a 409.
  const [currentVersion, setCurrentVersion] = useState(task.version);
  const [phase, setPhase] = useState(task.phase || '');
  const [constructionPhase, setConstructionPhase] = useState(task.construction_phase || '');
  // The selected project's own custom phases (if any -- see PhaseTracker's
  // "insert a phase between two bubbles" feature) get folded into the Build
  // phase dropdown below, in the right position, so tagging a task matches
  // exactly what that project's own phase tracker shows.
  const selectedProject = projects.find((p) => p.id === projectId);
  const { keys: phaseKeys, labels: phaseLabels } = useMemo(
    () => mergeCustomPhases(selectedProject?.custom_phases),
    [selectedProject]
  );
  const [status, setStatus] = useState(task.status);
  const [priority, setPriority] = useState(task.priority);
  const [scheduledStart, setScheduledStart] = useState(task.scheduled_start?.slice(0, 10) || '');
  const [scheduledEnd, setScheduledEnd] = useState(task.scheduled_end?.slice(0, 10) || '');
  const [notes, setNotes] = useState(task.notes || '');
  const [isMilestone, setIsMilestone] = useState(task.is_milestone);
  const [isPunchList, setIsPunchList] = useState(task.is_punch_list);
  const [showNewSub, setShowNewSub] = useState(false);
  const [error, setError] = useState('');
  const [ownerError, setOwnerError] = useState('');
  const [dueError, setDueError] = useState('');

  const subcontractorRisk = useMemo(() => {
    if (!subcontractorId) return null;
    const sub = subcontractors.find((s) => s.id === subcontractorId);
    if (!sub) return null;
    const warnings: string[] = [];
    if (!sub.w9_on_file) warnings.push('W9 missing');
    if (sub.insurance_expiry) {
      const expiryTime = new Date(sub.insurance_expiry).getTime();
      if (expiryTime < Date.now()) warnings.push('insurance expired');
      else if (expiryTime < Date.now() + 30 * 86400000) warnings.push('insurance expiring soon');
    } else {
      warnings.push('no insurance on file');
    }
    if (sub.rating && sub.rating <= 2) warnings.push(`low rating (${sub.rating}/5)`);
    return warnings.length ? warnings.join(', ') : null;
  }, [subcontractorId, subcontractors]);
  const [saving, setSaving] = useState(false);

  const [subtasks, setSubtasks] = useState<TaskSubtask[]>([]);
  const [newSubtask, setNewSubtask] = useState('');
  const [dependencies, setDependencies] = useState<TaskDependency[]>([]);
  const [newDependencyId, setNewDependencyId] = useState('');
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [newComment, setNewComment] = useState('');

  const tasksById = new Map(allTasks.map((t) => [t.id, t]));

  useEffect(() => {
    api.get<Project[]>('/projects').then(setProjects).catch(() => {});
    api.get<UserDirectoryEntry[]>('/users/directory').then(setDirectory).catch(() => {});
    loadSubtasks();
    loadDependencies();
    loadComments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);

  async function loadSubtasks() {
    setSubtasks(await api.get<TaskSubtask[]>(`/tasks/${task.id}/subtasks`).catch(() => []));
  }
  async function loadDependencies() {
    setDependencies(await api.get<TaskDependency[]>(`/tasks/${task.id}/dependencies`).catch(() => []));
  }
  async function loadComments() {
    const rows = await api.get<TaskComment[]>(`/tasks/${task.id}/comments`).catch(() => []);
    setComments(rows);
    // Comments come back newest-first (see the GET endpoint's
    // order=created_at.desc) -- opening the drawer counts as having seen
    // everything currently here, clearing the Kanban card's "new activity"
    // glow next time this browser sees the board.
    if (rows.length > 0) markCommentsSeen(task.id, rows[0].created_at);
  }

  const blockedByIncomplete = dependencies.some((d) => tasksById.get(d.depends_on_id)?.status !== 'complete');

  async function handleSubcontractorChange(value: string) {
    const previous = subcontractorId;
    setSubcontractorId(value);
    try {
      const updated = await api.patch<Task>(`/tasks/${task.id}`, {
        subcontractor_id: value || null,
        expected_version: currentVersion,
      });
      setCurrentVersion(updated.version);
      onChanged?.();
    } catch (err) {
      setSubcontractorId(previous);
      toast(errMsg(err), true);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    const missingOwner = assignees.filter((a) => a.trim()).length === 0;
    const missingDue = !scheduledEnd;
    setOwnerError(missingOwner ? 'An owner is required.' : '');
    setDueError(missingDue ? 'A due date is required.' : '');
    if (missingOwner || missingDue) {
      setError(missingOwner && missingDue ? 'An owner and a due date are required.' : missingOwner ? 'An owner is required.' : 'A due date is required.');
      return;
    }
    if (scheduledStart && scheduledEnd && scheduledEnd < scheduledStart) {
      setError('Due date cannot be before the start date.');
      return;
    }
    if (status === 'complete' && blockedByIncomplete) {
      setError("Can't mark this task complete — it's blocked by an incomplete dependency. Resolve that first.");
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.patch(`/tasks/${task.id}`, {
        project_id: projectId || null,
        title: title.trim(),
        assignees,
        subcontractor_id: subcontractorId || null,
        phase: phase.trim() || null,
        construction_phase: constructionPhase || null,
        status,
        priority,
        scheduled_start: scheduledStart || null,
        scheduled_end: scheduledEnd || null,
        notes: notes.trim() || null,
        is_milestone: isMilestone,
        is_punch_list: isPunchList,
        expected_version: currentVersion,
      });
      // Dedicated endpoint -- the generic PATCH above drops explicit nulls
      // (exclude_none), so clearing the flag has to go through /clarify.
      if (clarifyFrom !== (task.clarify_from || '')) {
        await api.patch(`/tasks/${task.id}/clarify`, { clarify_from: clarifyFrom || null });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save task');
    } finally {
      setSaving(false);
    }
  }

  function errMsg(err: unknown): string {
    return err instanceof ApiError ? err.message : 'Something went wrong. Please try again.';
  }

  async function handleDelete() {
    if (!confirm('Delete this task? This cannot be undone.')) return;
    try {
      await api.delete(`/tasks/${task.id}`);
      onDeleted();
    } catch (err) {
      toast(errMsg(err), true);
    }
  }

  async function addSubtask() {
    if (!newSubtask.trim()) return;
    try {
      await api.post(`/tasks/${task.id}/subtasks`, { title: newSubtask.trim() });
      setNewSubtask('');
      loadSubtasks();
      // Kanban/Table cards show a subtask_complete/subtask_total badge from
      // the task list response, not from this drawer's own state -- without
      // this the card behind the drawer stays stale until something
      // unrelated forces a reload.
      onChanged?.();
    } catch (err) {
      toast(errMsg(err), true);
    }
  }

  async function toggleSubtask(s: TaskSubtask) {
    try {
      await api.patch(`/tasks/${task.id}/subtasks/${s.id}`, { is_complete: !s.is_complete });
      loadSubtasks();
      onChanged?.();
    } catch (err) {
      toast(errMsg(err), true);
    }
  }

  async function deleteSubtask(s: TaskSubtask) {
    try {
      await api.delete(`/tasks/${task.id}/subtasks/${s.id}`);
      loadSubtasks();
      onChanged?.();
    } catch (err) {
      toast(errMsg(err), true);
    }
  }

  async function addDependency() {
    if (!newDependencyId) return;
    try {
      await api.post(`/tasks/${task.id}/dependencies`, { depends_on_id: newDependencyId });
      setNewDependencyId('');
      loadDependencies();
      onChanged?.();
    } catch (err) {
      toast(errMsg(err), true);
    }
  }

  async function removeDependency(d: TaskDependency) {
    try {
      await api.delete(`/tasks/${task.id}/dependencies/${d.id}`);
      loadDependencies();
      onChanged?.();
    } catch (err) {
      toast(errMsg(err), true);
    }
  }

  async function postComment() {
    if (!newComment.trim()) return;
    const content = newComment.trim();
    try {
      // The POST endpoint already returns the created comment -- append it
      // directly instead of re-fetching the whole list with a second
      // request. Posting used to depend on that follow-up GET to ever show
      // your own comment; if it lagged or failed for any reason, what
      // you'd just typed would simply never appear, reading as "I commented
      // and it disappeared."
      const created = await api.post<TaskComment>(`/tasks/${task.id}/comments`, { content });
      setNewComment('');
      setComments((prev) => [created, ...prev]);
      markCommentsSeen(task.id, created.created_at);
      // The card behind the drawer shows comment_count and an unseen-comment
      // glow from the task list response -- refresh it so a new comment is
      // reflected there immediately instead of after an unrelated reload.
      onChanged?.();
    } catch (err) {
      toast(errMsg(err), true);
    }
  }

  async function reactToComment(commentId: string, emoji: string) {
    try {
      const updated = await api.post<TaskComment>(`/tasks/${task.id}/comments/${commentId}/react`, { emoji });
      setComments((prev) => prev.map((c) => (c.id === commentId ? updated : c)));
      onChanged?.();
    } catch (err) {
      toast(errMsg(err), true);
    }
  }

  const dependencyOptions = allTasks
    .filter((t) => t.id !== task.id && !dependencies.some((d) => d.depends_on_id === t.id))
    .sort((a, b) => {
      const aSame = a.project_id === task.project_id ? 0 : 1;
      const bSame = b.project_id === task.project_id ? 0 : 1;
      return aSame - bSame;
    });

  return (
    <Modal title="Task detail" onClose={onClose} xl>
      <form onSubmit={handleSubmit}>
        {error && <div className="merr">{error}</div>}
        {(assignees.filter((a) => a.trim()).length === 0 || !scheduledEnd) && (
          <div className="alert alert-a" style={{ marginBottom: 12 }}>
            This task is missing {[assignees.filter((a) => a.trim()).length === 0 ? 'an owner' : null, !scheduledEnd ? 'a due date' : null].filter(Boolean).join(' and ')}. Fill {assignees.filter((a) => a.trim()).length === 0 && !scheduledEnd ? 'them' : 'that'} in before saving. It stays on the board until then.
          </div>
        )}
        <div className="fg">
          <label className="fl">Title</label>
          <input className="fi" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="fr">
          <div className="fg">
            <label className="fl">Project</label>
            <ProjectPicker projects={projects} value={projectId} onSelect={setProjectId} placeholder="— No project —" allowClear />
          </div>
          <div className="fg">
            <label className="fl">
              Assigned to <span style={{ color: 'var(--red)' }}>*</span>
            </label>
            <MultiAssigneeInput
              value={assignees}
              onChange={(next) => {
                setAssignees(next);
                if (next.some((a) => a.trim())) setOwnerError('');
              }}
              directory={directory}
              listId="assignee-options-drawer"
            />
            {ownerError && <div style={{ fontSize: 11.5, color: 'var(--red)', marginTop: 4 }}>{ownerError}</div>}
          </div>
        </div>
        <div className="fr">
          <div className="fg">
            <label className="fl">Subcontractor</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <select className="fi" style={{ flex: 1 }} value={subcontractorId} onChange={(e) => handleSubcontractorChange(e.target.value)}>
                <option value="">— None —</option>
                {subcontractors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.company_name}
                    {s.trade ? ` (${s.trade})` : ''}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowNewSub(true)} title="Add new subcontractor">
                <IconPlus size={14} />
              </button>
            </div>
            {subcontractorRisk && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--atx)', marginTop: 6 }}>
                <IconAlertTriangle size={13} /> {subcontractorRisk}
              </div>
            )}
          </div>
          <div className="fg">
            <label className="fl">Needs clarity from</label>
            <select className="fi" value={clarifyFrom} onChange={(e) => setClarifyFrom(e.target.value)}>
              <option value="">— Not flagged —</option>
              {directory.map((u) => (
                <option key={u.id} value={u.name}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="fr3">
          <div className="fg">
            <label className="fl">Status</label>
            <select className="fi" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="upcoming">To Do</option>
              <option value="in_progress">In Progress</option>
              <option value="delayed">Delayed / Blocked</option>
              <option value="urgent_today">Extremely Important / Urgent — Must Be Done Today</option>
              <option value="complete" disabled={blockedByIncomplete && status !== 'complete'}>
                Done{blockedByIncomplete ? ' (blocked)' : ''}
              </option>
            </select>
            {blockedByIncomplete && status !== 'complete' && (
              <div style={{ fontSize: 11, color: 'var(--red)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                <IconLock size={11} /> Blocked by an incomplete dependency
              </div>
            )}
          </div>
          <div className="fg">
            <label className="fl">Priority</label>
            <select className="fi" value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <div className="fg">
            <label className="fl">Phase</label>
            <select className="fi" value={phase} onChange={(e) => setPhase(e.target.value)}>
              <option value="">— No phase —</option>
              {costCodes.map((c) => (
                <option key={c.id} value={`${c.code} - ${c.name}`}>
                  {c.code} - {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="fg">
          <label className="fl">Build phase</label>
          <select className="fi" value={constructionPhase} onChange={(e) => setConstructionPhase(e.target.value)}>
            <option value="">— Not tagged —</option>
            {phaseKeys.map((p) => (
              <option key={p} value={p}>
                {phaseLabels[p]}
              </option>
            ))}
          </select>
        </div>
        <div className="fr">
          <div className="fg">
            <label className="fl">Start</label>
            <input className="fi" type="date" value={scheduledStart} onClick={openDatePicker} onChange={(e) => setScheduledStart(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">
              Due <span style={{ color: 'var(--red)' }}>*</span>
            </label>
            <input
              className="fi"
              type="date"
              value={scheduledEnd}
              aria-required
              aria-invalid={!!dueError || undefined}
              style={dueError ? { borderColor: 'var(--red)' } : undefined}
              onClick={openDatePicker}
              onChange={(e) => {
                setScheduledEnd(e.target.value);
                if (e.target.value) setDueError('');
              }}
            />
            {dueError && <div style={{ fontSize: 11.5, color: 'var(--red)', marginTop: 4 }}>{dueError}</div>}
          </div>
        </div>
        <div className="fg">
          <label className="fl">Notes</label>
          <textarea className="fi" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div style={{ display: 'flex', gap: 20, marginBottom: 4 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={isMilestone} onChange={(e) => setIsMilestone(e.target.checked)} /> Milestone
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={isPunchList} onChange={(e) => setIsPunchList(e.target.checked)} /> Punch list item
          </label>
        </div>

        <div className="fg" style={{ marginTop: 14 }}>
          <label className="fl">Subtasks {subtasks.length > 0 && `(${subtasks.filter((s) => s.is_complete).length}/${subtasks.length})`}</label>
          {subtasks.map((s) => (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
              <input type="checkbox" checked={s.is_complete} onChange={() => toggleSubtask(s)} />
              <span style={{ flex: 1, fontSize: 13, textDecoration: s.is_complete ? 'line-through' : undefined, color: s.is_complete ? 'var(--t2)' : undefined }}>
                {s.title}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => deleteSubtask(s)}>
                <IconTrash size={13} />
              </button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <input
              className="fi"
              placeholder="Add a subtask…"
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addSubtask();
                }
              }}
            />
            <button type="button" className="btn btn-sm" onClick={addSubtask}>
              Add
            </button>
          </div>
        </div>

        <div className="fg" style={{ marginTop: 14 }}>
          <label className="fl">
            Dependencies {blockedByIncomplete && (
              <span style={{ color: 'var(--red)', fontWeight: 500 }}>
                <IconLock size={12} style={{ verticalAlign: -2 }} /> Blocked
              </span>
            )}
          </label>
          {dependencies.map((d) => {
            const blocker = tasksById.get(d.depends_on_id);
            const done = blocker?.status === 'complete';
            return (
              <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                <span style={{ flex: 1, fontSize: 13, color: done ? 'var(--t2)' : undefined }}>
                  {done ? '✓ ' : '⏳ '}
                  {blocker?.title || 'Unknown task'}
                  {blocker && blocker.project_id !== task.project_id && (
                    <span style={{ color: 'var(--t3)' }}> — {blocker.projects?.name?.replace(/\|.*/, '').trim() || 'other project'}</span>
                  )}
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeDependency(d)}>
                  <IconTrash size={13} />
                </button>
              </div>
            );
          })}
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <select className="fi" value={newDependencyId} onChange={(e) => setNewDependencyId(e.target.value)}>
              <option value="">Depends on…</option>
              {dependencyOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                  {t.project_id !== task.project_id ? ` — ${t.projects?.name?.replace(/\|.*/, '').trim() || 'other project'}` : ''}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-sm" onClick={addDependency}>
              Add
            </button>
          </div>
        </div>

        <div className="fg" style={{ marginTop: 14 }}>
          <label className="fl">Comments</label>
          {comments.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--t2)', marginBottom: 10 }}>No comments yet -- start the thread below.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
              {/* Chronological (oldest first), reversing the API's newest-first
                  order -- reads top-to-bottom like a chat thread rather than a
                  changelog. Each author gets a stable color (colorForPerson)
                  everywhere -- same avatar/stripe color here as the "sticky
                  note" bubble on the Kanban card, so it's recognizable at a
                  glance whose comment triggered the update. */}
              {[...comments].reverse().map((c) => (
                <CommentBubble key={c.id} comment={c} onReact={(emoji) => reactToComment(c.id, emoji)} />
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                background: colorForPerson(user?.name),
                color: '#fff',
                fontSize: 11,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {initialsForPerson(user?.name)}
            </div>
            <div style={{ flex: 1 }}>
              <MentionTextarea
                value={newComment}
                onChange={setNewComment}
                onSubmit={postComment}
                placeholder="Reply… type @ to mention someone or an AI bot (Enter to post, Shift+Enter for a new line)"
                style={{ minHeight: 50 }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                <button type="button" className="btn btn-sm" onClick={postComment} disabled={!newComment.trim()}>
                  Post
                </button>
              </div>
            </div>
          </div>
        </div>

        <TaskFilesSection taskId={task.id} projectId={projectId || null} />

        <div className="ma">
          <button type="button" className="btn" style={{ color: 'var(--red)' }} onClick={handleDelete}>
            <IconTrash size={14} /> Delete task
          </button>
          <div style={{ flex: 1 }} />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-p" disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>

      {showNewSub && (
        <NewSubcontractorModal
          onClose={() => setShowNewSub(false)}
          onSaved={(sub) => {
            setShowNewSub(false);
            refreshSubcontractors();
            handleSubcontractorChange(sub.id);
          }}
        />
      )}
    </Modal>
  );
}
