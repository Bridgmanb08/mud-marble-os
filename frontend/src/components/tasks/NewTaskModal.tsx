import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { IconPlus, IconAlertTriangle } from '@tabler/icons-react';
import { api, ApiError } from '../../api/client';
import { Modal } from '../ui/Modal';
import { NewSubcontractorModal } from '../subcontractors/NewSubcontractorModal';
import { MultiAssigneeInput } from './MultiAssigneeInput';
import { ProjectPicker } from './ProjectPicker';
import { openDatePicker } from '../../lib/datePicker';
import { useReferenceData } from '../../reference-data/ReferenceDataContext';
import { mergeCustomPhases } from '../../lib/projectPhases';
import type { Project, UserDirectoryEntry } from '../../types';

interface NewTaskModalProps {
  onClose: () => void;
  onSaved: () => void;
  defaultStatus?: string;
  defaultProjectId?: string;
}

export function NewTaskModal({ onClose, onSaved, defaultStatus, defaultProjectId }: NewTaskModalProps) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [directory, setDirectory] = useState<UserDirectoryEntry[]>([]);
  const { costCodes: costCodesData, subcontractors: subcontractorsData, refreshSubcontractors } = useReferenceData();
  const costCodes = costCodesData ?? [];
  const subcontractors = subcontractorsData ?? [];
  const [projectId, setProjectId] = useState(defaultProjectId || '');
  const [title, setTitle] = useState('');
  const [assignees, setAssignees] = useState<string[]>([]);
  const [subcontractorId, setSubcontractorId] = useState('');
  const [phase, setPhase] = useState('');
  const [constructionPhase, setConstructionPhase] = useState('');
  const [status, setStatus] = useState(defaultStatus || 'upcoming');
  const [priority, setPriority] = useState('normal');
  const [scheduledStart, setScheduledStart] = useState('');
  const [scheduledEnd, setScheduledEnd] = useState('');
  const [notes, setNotes] = useState('');
  const [isMilestone, setIsMilestone] = useState(false);
  const [isPunchList, setIsPunchList] = useState(false);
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

  useEffect(() => {
    api.get<Project[]>('/projects').then(setProjects).catch(() => {});
    api.get<UserDirectoryEntry[]>('/users/directory').then(setDirectory).catch(() => {});
  }, []);

  // The selected project's own custom phases (if any -- see PhaseTracker's
  // "insert a phase between two bubbles" feature) get folded into this
  // dropdown's options, in the right position, so tagging a task matches
  // exactly what that project's own phase tracker shows.
  const selectedProject = projects.find((p) => p.id === projectId);
  const { keys: phaseKeys, labels: phaseLabels } = useMemo(
    () => mergeCustomPhases(selectedProject?.custom_phases),
    [selectedProject]
  );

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
    setSaving(true);
    setError('');
    const payload = {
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
    };
    try {
      await api.post('/tasks', payload);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save task');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="New task" onClose={onClose} wide>
      <form onSubmit={handleSubmit}>
        {error && <div className="merr">{error}</div>}

        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          <div className="card-section-header">Task details</div>
          <div className="fg">
            <label className="fl">Title</label>
            <input className="fi" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Schedule framing inspection" />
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
                listId="assignee-options-new"
              />
              {ownerError && <div style={{ fontSize: 11.5, color: 'var(--red)', marginTop: 4 }}>{ownerError}</div>}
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
                <option value="complete">Done</option>
              </select>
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
        </div>

        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          <div className="card-section-header">Schedule & subcontractor</div>
          <div className="fg">
            <label className="fl">Subcontractor</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <select className="fi" style={{ flex: 1 }} value={subcontractorId} onChange={(e) => setSubcontractorId(e.target.value)}>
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
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', marginBottom: 8 }}>
            <input type="checkbox" checked={isMilestone} onChange={(e) => setIsMilestone(e.target.checked)} /> Milestone
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={isPunchList} onChange={(e) => setIsPunchList(e.target.checked)} /> Punch list item
          </label>
        </div>

        <div className="ma">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-p" disabled={saving}>
            {saving ? 'Saving…' : 'Create task'}
          </button>
        </div>
      </form>

      {showNewSub && (
        <NewSubcontractorModal
          onClose={() => setShowNewSub(false)}
          onSaved={(sub) => {
            setShowNewSub(false);
            refreshSubcontractors();
            setSubcontractorId(sub.id);
          }}
        />
      )}
    </Modal>
  );
}
