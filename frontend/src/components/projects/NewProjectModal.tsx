import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api/client';
import { Modal } from '../ui/Modal';
import { openDatePicker } from '../../lib/datePicker';
import { projectStatusLabel, statusOptionsIncluding } from '../../lib/projectStatuses';
import { TitlePricingWarning } from '../ui/TitlePricingWarning';
import { NewProjectWizard } from './NewProjectWizard';
import { ForemenModal } from './ForemenModal';
import { useForemen } from '../../hooks/useForemen';
import type { Client, Project } from '../../types';

interface NewProjectModalProps {
  onClose: () => void;
  onCreated: (project: Project) => void;
  project?: Project;
}

interface ProjectFormValues {
  name: string;
  internalTitle: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  status: string;
  projectType: string;
  clientId: string;
  foremanId: string;
  contractValue: string;
  startDate: string;
  estimatedCompletion: string;
  notes: string;
}

function valuesFromProject(project: Project): ProjectFormValues {
  return {
    name: project.name || '',
    internalTitle: project.internal_title || '',
    address: project.address || '',
    city: project.city || '',
    state: project.state || '',
    zip: project.zip || '',
    status: project.status || 'lead',
    projectType: project.project_type || '',
    clientId: project.client_id || '',
    foremanId: project.foreman_id || '',
    contractValue: project.contract_value != null ? String(project.contract_value) : '',
    startDate: project.start_date?.slice(0, 10) || '',
    estimatedCompletion: project.estimated_completion?.slice(0, 10) || '',
    notes: project.internal_notes || '',
  };
}

// The same normalization for what the form holds now and what the project held
// when the form opened, so the two can be compared field by field.
function toPayload(v: ProjectFormValues) {
  return {
    name: v.name.trim(),
    internal_title: v.internalTitle.trim() || null,
    address: v.address.trim() || null,
    city: v.city.trim() || null,
    state: v.state.trim() || null,
    zip: v.zip.trim() || null,
    status: v.status,
    project_type: v.projectType.trim() || null,
    client_id: v.clientId || null,
    foreman_id: v.foremanId || null,
    contract_value: v.contractValue ? parseFloat(v.contractValue) : null,
    start_date: v.startDate || null,
    estimated_completion: v.estimatedCompletion || null,
    internal_notes: v.notes.trim() || null,
  };
}

export function NewProjectModal({ onClose, onCreated, project }: NewProjectModalProps) {
  // Starting a project is a guided, step-by-step flow; the full form below is for editing one.
  if (!project) return <NewProjectWizard onClose={onClose} onCreated={onCreated} />;
  return <EditProjectModal onClose={onClose} onCreated={onCreated} project={project} />;
}

function EditProjectModal({ onClose, onCreated, project }: NewProjectModalProps & { project: Project }) {
  const [name, setName] = useState(project?.name || '');
  const [internalTitle, setInternalTitle] = useState(project?.internal_title || '');
  const [address, setAddress] = useState(project?.address || '');
  const [city, setCity] = useState(project?.city || '');
  const [state, setState] = useState(project?.state || '');
  const [zip, setZip] = useState(project?.zip || '');
  const [status, setStatus] = useState(project?.status || 'lead');
  const [projectType, setProjectType] = useState(project?.project_type || '');
  const [clientId, setClientId] = useState(project?.client_id || '');
  const [foremanId, setForemanId] = useState(project?.foreman_id || '');
  const [showForemen, setShowForemen] = useState(false);
  const { foremen, reload: reloadForemen } = useForemen();
  const [contractValue, setContractValue] = useState(project?.contract_value != null ? String(project.contract_value) : '');
  const [startDate, setStartDate] = useState(project?.start_date?.slice(0, 10) || '');
  const [estimatedCompletion, setEstimatedCompletion] = useState(project?.estimated_completion?.slice(0, 10) || '');
  const [notes, setNotes] = useState(project?.internal_notes || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);

  useEffect(() => {
    api.get<Client[]>('/clients').then(setClients).catch(() => {});
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Client-facing name is required.');
      return;
    }
    setSaving(true);
    setError('');
    const values = {
      name,
      internalTitle,
      address,
      city,
      state,
      zip,
      status,
      projectType,
      clientId,
      foremanId,
      contractValue,
      startDate,
      estimatedCompletion,
      notes,
    };
    const full = toPayload(values);
    // Editing sends ONLY the fields this person actually changed. This form was
    // opened from a copy of the project that can be hours old (a tab left open
    // overnight), and sending every field back would silently overwrite
    // anything someone else changed since -- a client just assigned, a new
    // status, a date -- with the old value this copy still shows.
    const original = project ? toPayload(valuesFromProject(project)) : null;
    const payload = original
      ? Object.fromEntries(Object.entries(full).filter(([k, v]) => v !== original[k as keyof typeof original]))
      : full;
    if (project && Object.keys(payload).length === 0) {
      onClose();
      return;
    }
    try {
      const saved = project
        ? await api.patch<Project>(`/projects/${project.id}`, payload)
        : await api.post<Project>('/projects', payload);
      onCreated(saved);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save project');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={project ? 'Edit project' : 'New project'} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        {error && <div className="merr">{error}</div>}
        <div className="fg">
          <label className="fl">Client-facing name (shown to client)</label>
          <input className="fi" value={name} onChange={(e) => setName(e.target.value)} placeholder="4040 N Park Ave Renovation" />
          <div style={{ fontSize: 11, color: 'var(--t3)', marginTop: 4 }}>Proposals print the text before a |.</div>
          <TitlePricingWarning value={name} />
        </div>
        <div className="fg">
          <label className="fl">Internal title (team only, never shown to client)</label>
          <input className="fi" value={internalTitle} onChange={(e) => setInternalTitle(e.target.value)} placeholder="Working name, profit target, or other team label" />
        </div>
        <div className="fr">
          <div className="fg">
            <label className="fl">Address</label>
            <input className="fi" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="4040 N Park Ave" />
          </div>
          <div className="fg">
            <label className="fl">Zip</label>
            <input className="fi" value={zip} onChange={(e) => setZip(e.target.value)} placeholder="46205" />
          </div>
        </div>
        <div className="fr">
          <div className="fg">
            <label className="fl">City</label>
            <input className="fi" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Indianapolis" />
          </div>
          <div className="fg">
            <label className="fl">State</label>
            <input className="fi" value={state} onChange={(e) => setState(e.target.value)} placeholder="IN" />
          </div>
        </div>
        <div className="fr">
          <div className="fg">
            <label className="fl">Status</label>
            <select className="fi" value={status} onChange={(e) => setStatus(e.target.value)}>
              {statusOptionsIncluding(status).map((s) => (
                <option key={s} value={s}>
                  {projectStatusLabel(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="fg">
            <label className="fl">Project type</label>
            <input className="fi" value={projectType} onChange={(e) => setProjectType(e.target.value)} placeholder="renovation, addition…" />
          </div>
        </div>
        <div className="fr">
          <div className="fg">
            <label className="fl">Client</label>
            <select className="fi" value={clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">— No client —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {`${c.first_name || ''} ${c.last_name || ''}`.trim() || 'Unnamed client'}
                </option>
              ))}
            </select>
          </div>
          <div className="fg">
            <label className="fl">Contract value</label>
            <input
              className="fi"
              type="number"
              step="0.01"
              value={contractValue}
              onChange={(e) => setContractValue(e.target.value)}
              placeholder="0.00"
            />
          </div>
        </div>
        <div className="fr">
          <div className="fg">
            <label className="fl">
              Foreman{' '}
              <button type="button" className="btn-reset" style={{ color: 'var(--blue)', cursor: 'pointer', fontSize: 11, textTransform: 'none', letterSpacing: 0 }} onClick={() => setShowForemen(true)}>
                (manage foremen & colors)
              </button>
            </label>
            <select className="fi" value={foremanId} onChange={(e) => setForemanId(e.target.value)}>
              <option value="">— No foreman —</option>
              {foremen.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div className="fg" />
        </div>
        <div className="fr">
          <div className="fg">
            <label className="fl">Start date</label>
            <input className="fi" type="date" value={startDate} onClick={openDatePicker} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">Est. completion</label>
            <input className="fi" type="date" value={estimatedCompletion} onClick={openDatePicker} onChange={(e) => setEstimatedCompletion(e.target.value)} />
          </div>
        </div>
        <div className="fg">
          <label className="fl">Internal notes (team only, never shown to client)</label>
          <textarea className="fi" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Site visit observations…" />
        </div>
        <div className="ma">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-p" disabled={saving}>
            {saving ? 'Saving…' : project ? 'Save changes' : 'Create'}
          </button>
        </div>
      </form>
      {showForemen && <ForemenModal foremen={foremen} onClose={() => setShowForemen(false)} onChanged={reloadForemen} />}
    </Modal>
  );
}
