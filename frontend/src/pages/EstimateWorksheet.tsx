import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { DndContext } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  IconArrowLeft,
  IconPlus,
  IconDownload,
  IconFileSpreadsheet,
  IconCopy,
  IconSearch,
  IconTemplate,
  IconVideo,
  IconFileImport,
  IconSparkles,
  IconX,
  IconChevronDown,
  IconChevronRight,
} from '@tabler/icons-react';
import { api, ApiError } from '../api/client';
import { useToast } from '../components/ui/Toast';
import { EditableTitle } from '../components/ui/EditableTitle';
import { SiteWalkModal } from '../components/estimates/SiteWalkModal';
import { ImportSheetModal } from '../components/estimates/ImportSheetModal';
import type { FileDetection } from '../lib/importHandoff';
import { takePendingSiteWalk } from '../lib/siteWalkHandoff';
import { openDatePicker } from '../lib/datePicker';
import { fmt, fmtD } from '../lib/format';
import { pdfExportFilename, triggerDownload } from '../lib/download';
import { LineItemModal } from '../components/estimates/LineItemModal';
import { EstimateCopilotPanel } from '../components/estimates/EstimateCopilotPanel';
import { LineItemGroupCard } from '../components/estimates/LineItemGroupCard';
import { useGroupedLineItemDrag } from '../components/estimates/useGroupedLineItemDrag';
import { SaveAsTemplateModal } from '../components/estimates/SaveAsTemplateModal';
import { InsertFromTemplateModal } from '../components/estimates/InsertFromTemplateModal';
import { RichTextEditor } from '../components/ui/RichTextEditor';
import { TitlePricingWarning } from '../components/ui/TitlePricingWarning';
import { CollapsibleNotes } from '../components/ui/CollapsibleNotes';
import { clientFacingProjectName, workingEstimateTitle } from '../lib/naming';
import type { Estimate, EstimateLineItem, NextItemSuggestion } from '../types';

const STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'sent_to_client', label: 'Sent to client' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

const STATUS_BADGE: Record<string, string> = {
  draft: 'bg-gray',
  sent_to_client: 'bg-blue',
  approved: 'bg-green',
  rejected: 'bg-red',
};

export default function EstimateWorksheet() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [items, setItems] = useState<EstimateLineItem[]>([]);
  const [siblings, setSiblings] = useState<Estimate[]>([]);
  // Collapsed by default -- the closing text editor in particular is a
  // tall, always-scrollable box full of boilerplate; left expanded, a mouse
  // wheel scroll over it gets captured by the editor's own inner scroll
  // instead of continuing down the page toward the worksheet below.
  const [showTextFields, setShowTextFields] = useState(false);
  const [title, setTitle] = useState('');
  const [internalTitle, setInternalTitle] = useState('');
  const [approvalDeadline, setApprovalDeadline] = useState('');
  const [notesInternal, setNotesInternal] = useState('');
  const [introductoryText, setIntroductoryText] = useState('');
  const [closingText, setClosingText] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<EstimateLineItem | undefined>(undefined);
  const [newItemDefaults, setNewItemDefaults] = useState<
    | {
        bucket: string;
        groupName?: string;
        title?: string;
        costCodeId?: string;
        unitCost?: number;
        unitCostHint?: string;
      }
    | undefined
  >(undefined);
  const [nextSuggestion, setNextSuggestion] = useState<NextItemSuggestion | null>(null);
  const suggestReqRef = useRef(0);
  const [duplicating, setDuplicating] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [editingGroupKey, setEditingGroupKey] = useState<string | null>(null);
  const [editingGroupValue, setEditingGroupValue] = useState('');
  const [showNewGroupPrompt, setShowNewGroupPrompt] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupKind, setNewGroupKind] = useState('construction');
  const [showSaveAsTemplate, setShowSaveAsTemplate] = useState(false);
  const [showSiteWalk, setShowSiteWalk] = useState(false);
  // Import an Excel estimate into this estimate; the file may arrive pre-chosen from the site walk window.
  const [importSheet, setImportSheet] = useState<{ file: File | null; detection: FileDetection | null } | null>(null);
  // Files chosen in the new-project steps arrive here and start the draft straight away.
  const [handedOffFiles, setHandedOffFiles] = useState<File[] | null>(null);
  const [showInsertFromTemplate, setShowInsertFromTemplate] = useState(false);
  const { sensors, collisionDetection, onDragStart, onDragOver, onDragEnd, onDragCancel, groups, groupKeys, dragging } = useGroupedLineItemDrag({
    items,
    setItems,
    searchActive: !!searchQuery.trim(),
    patchItem: (itemId, body) => api.patch(`/estimates/${id}/items/${itemId}`, body),
    onSaveError: (message) => toast(message, true),
    onSettled: load,
    groupOrder: estimate?.group_order,
    onGroupOrderChange: (keys) => saveGroupOrder(keys),
  });

  async function load() {
    if (!id) return;
    try {
      const [est, itemRows] = await Promise.all([
        api.get<Estimate>(`/estimates/${id}`),
        api.get<EstimateLineItem[]>(`/estimates/${id}/items`),
      ]);
      setEstimate(est);
      setTitle(est.title || '');
      setInternalTitle(est.internal_title || '');
      setApprovalDeadline(est.approval_deadline?.slice(0, 10) || '');
      setNotesInternal(est.notes_internal || '');
      setIntroductoryText(est.introductory_text || '');
      setClosingText(est.closing_text || '');
      setItems(itemRows);
      const siblingRows = await api.get<Estimate[]>(`/estimates?project_id=${est.project_id}`);
      setSiblings(siblingRows);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed to load estimate', true);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    const files = takePendingSiteWalk();
    if (files && files.length > 0) {
      setHandedOffFiles(files);
      setShowSiteWalk(true);
    }
  }, []);

  // Sorted id list, not the items array itself, so a pure reorder/rename
  // (ids unchanged) doesn't refire the suggestion -- only an actual add or
  // remove does. Each fire is one Claude call plus a pricing lookup, so this
  // keeps it to "once per real change" rather than "once per load() call".
  const itemsSignature = items
    .map((i) => i.id)
    .sort()
    .join(',');

  useEffect(() => {
    if (!id) return;
    setNextSuggestion(null);
    if (!itemsSignature) return;
    const reqId = ++suggestReqRef.current;
    api
      .post<NextItemSuggestion>(`/estimates/${id}/copilot/suggest-next`)
      .then((res) => {
        if (suggestReqRef.current !== reqId) return; // a newer request already superseded this one
        setNextSuggestion(res.title ? res : null);
      })
      .catch(() => {
        if (suggestReqRef.current === reqId) setNextSuggestion(null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, itemsSignature]);

  // (Must stay above the `if (!estimate)` early return below -- hooks can't come after it.)
  // Whenever the order on screen isn't the saved one (an estimate from before
  // group order existed, a brand-new group), save it as it is now -- so from
  // here on it can't shift when a line item is moved, regrouped or added.
  const lockedOrderRef = useRef('');
  useEffect(() => {
    if (!estimate || !estimate.group_order || dragging || searchQuery.trim() || groupKeys.length === 0) return;
    const saved = estimate.group_order;
    if (saved.length === groupKeys.length && saved.every((k, i) => k === groupKeys[i])) return;
    const signature = `${estimate.id}|${groupKeys.join('\u0001')}`;
    if (lockedOrderRef.current === signature) return;
    lockedOrderRef.current = signature;
    saveGroupOrder(groupKeys, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimate, groupKeys, dragging, searchQuery]);

  if (!estimate) {
    return (
      <div className="empty">
        <div className="empty-t">Loading…</div>
      </div>
    );
  }

  // Saves the group order (top to bottom) on the estimate itself, so it stays
  // where it was put no matter what happens to individual line items.
  function saveGroupOrder(keys: string[], quiet = false): Promise<void> {
    if (!id) return Promise.resolve();
    setEstimate((prev) => (prev ? { ...prev, group_order: keys } : prev));
    return api
      .patch(`/estimates/${id}`, { group_order: keys })
      .then(() => undefined)
      .catch((e) => {
        if (!quiet) toast(e instanceof ApiError ? e.message : 'Failed to save the bucket order', true);
      });
  }

  // Custom buckets (anything beyond Construction / Allowance / PM Fee) and what each counts as.
  const existingBuckets = Array.from(
    new Map(
      items
        .filter((i) => !!i.group_name && !['construction', 'allowance', 'pm fee'].includes(i.group_name.trim().toLowerCase()))
        .map((i) => [i.group_name as string, { name: i.group_name as string, kind: i.bucket }] as const),
    ).values(),
  ).sort((a, b) => a.name.localeCompare(b.name));
  const allCollapsed = groupKeys.length > 0 && groupKeys.every((k) => collapsedGroups[k]);

  const query = searchQuery.trim().toLowerCase();
  const visibleGroups: [string, EstimateLineItem[]][] = groupKeys
    .map((name): [string, EstimateLineItem[]] => {
      if (!query) return [name, groups[name]];
      if (name.toLowerCase().includes(query)) return [name, groups[name]];
      const filteredItems = groups[name].filter(
        (it) =>
          it.title.toLowerCase().includes(query) ||
          (it.notes_external || '').toLowerCase().includes(query) ||
          (it.cost_codes ? `${it.cost_codes.code} ${it.cost_codes.name}`.toLowerCase().includes(query) : false)
      );
      return [name, filteredItems];
    })
    // Only drop a zero-match group while ACTIVELY searching -- groups can
    // now legitimately be empty with no search involved (a phantom group
    // kept visible for the rest of an in-progress drag, see
    // useGroupedLineItemDrag's own comment), and those must still render.
    .filter(([, groupItems]) => (query ? groupItems.length > 0 : true));

  const builderCostTotal = items.reduce((s, i) => s + (i.builder_cost || 0), 0);
  const clientPriceTotal = estimate.grand_total_owner_price || 0;
  const profitTotal = clientPriceTotal - builderCostTotal;
  const daysTotal = items.reduce((s, i) => s + (i.estimated_days || 0), 0);
  const hasDays = items.some((i) => i.estimated_days != null);

  async function saveMeta() {
    if (!id || !estimate) return;
    // Send only what this person changed. These boxes were filled when the page
    // loaded, which can be hours ago; sending all of them would overwrite a
    // title or text someone else saved since with the old value shown here.
    const next = {
      title: title.trim() || null,
      internal_title: internalTitle.trim() || null,
      approval_deadline: approvalDeadline || null,
      notes_internal: notesInternal.trim() || null,
      introductory_text: introductoryText.trim() || null,
      closing_text: closingText.trim() || null,
    };
    const current: typeof next = {
      title: estimate.title?.trim() || null,
      internal_title: estimate.internal_title?.trim() || null,
      approval_deadline: estimate.approval_deadline?.slice(0, 10) || null,
      notes_internal: estimate.notes_internal?.trim() || null,
      introductory_text: estimate.introductory_text?.trim() || null,
      closing_text: estimate.closing_text?.trim() || null,
    };
    const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== current[k as keyof typeof current]));
    if (Object.keys(changed).length === 0) {
      toast('Saved');
      return;
    }
    setSavingMeta(true);
    try {
      await api.patch(`/estimates/${id}`, changed);
      toast('Saved');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed to save', true);
    } finally {
      setSavingMeta(false);
    }
  }

  async function saveInternalTitle(next: string | null) {
    if (!id) return;
    try {
      await api.patch(`/estimates/${id}`, { internal_title: next });
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed to rename estimate', true);
    }
  }

  async function changeStatus(status: string) {
    if (!id) return;
    try {
      await api.patch(`/estimates/${id}`, { status, ...(status === 'sent_to_client' ? { sent_at: new Date().toISOString() } : {}) });
      toast('Status updated');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed to update status', true);
    }
  }

  async function duplicateVersion() {
    if (!id) return;
    setDuplicating(true);
    try {
      const created = await api.post<Estimate>(`/estimates/${id}/duplicate`);
      toast(`Created version ${created.version}`);
      navigate(`/estimates/${created.id}`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed to duplicate', true);
    } finally {
      setDuplicating(false);
    }
  }

  function downloadPdf() {
    triggerDownload(`/api/estimates/${id}/export/pdf`, pdfExportFilename(estimate?.projects?.address, estimate?.projects?.name, 'Estimate'));
  }
  function downloadExcel() {
    window.open(`/api/estimates/${id}/export/excel`, '_blank');
  }

  function openNewItem(bucket: string, groupName?: string) {
    setEditingItem(undefined);
    setNewItemDefaults({ bucket, groupName });
    setShowItemModal(true);
  }
  function openEditItem(item: EstimateLineItem) {
    setEditingItem(item);
    setNewItemDefaults(undefined);
    setShowItemModal(true);
  }
  function acceptSuggestion() {
    if (!nextSuggestion?.title) return;
    setEditingItem(undefined);
    setNewItemDefaults({
      bucket: 'construction',
      groupName: nextSuggestion.group_name || undefined,
      title: nextSuggestion.title,
      costCodeId: nextSuggestion.cost_code_id || undefined,
      unitCost: nextSuggestion.suggested_unit_cost ?? undefined,
      unitCostHint:
        nextSuggestion.suggested_unit_cost != null && nextSuggestion.cost_sample_size > 0
          ? `Suggested from ${nextSuggestion.cost_sample_size} similar line item${nextSuggestion.cost_sample_size !== 1 ? 's' : ''} on other jobs — adjust as needed.`
          : undefined,
    });
    setShowItemModal(true);
  }

  function toggleCollapseAll() {
    setCollapsedGroups(allCollapsed ? {} : Object.fromEntries(groupKeys.map((k) => [k, true])));
  }
  function toggleGroupCollapse(key: string) {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function startRenameGroup(key: string) {
    setEditingGroupKey(key);
    setEditingGroupValue(key);
  }
  async function commitRenameGroup(oldKey: string, groupItems: EstimateLineItem[]) {
    const newName = editingGroupValue.trim();
    setEditingGroupKey(null);
    if (!id || !newName || newName === oldKey) return;
    try {
      await Promise.all(groupItems.map((it) => api.patch(`/estimates/${id}/items/${it.id}`, { group_name: newName })));
      // The renamed group keeps its place.
      await saveGroupOrder(groupKeys.map((k) => (k === oldKey ? newName : k)));
      toast('Bucket renamed');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed to rename bucket', true);
    }
  }

  function submitNewGroup() {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    setShowNewGroupPrompt(false);
    setNewGroupName('');
    openNewItem(newGroupKind, trimmed);
  }

  return (
    <>
      <button className="btn btn-sm" style={{ marginBottom: 12 }} onClick={() => navigate(-1)}>
        <IconArrowLeft size={14} /> Back
      </button>

      <div className="tabs" style={{ marginBottom: 16 }}>
        <button className="tab on">Estimate</button>
        <button className="tab" onClick={() => navigate(`/projects/${estimate.project_id}?tab=Invoices`)}>
          Invoices
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
      <div className="ph" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <EditableTitle
            value={estimate.internal_title ?? null}
            fallback={workingEstimateTitle({ ...estimate, internal_title: null })}
            allowEmpty
            renameHint="Click to edit the internal title (team only, never shown to client)"
            onSave={saveInternalTitle}
          />
          <p style={{ fontSize: 12, color: 'var(--t3)', margin: '2px 0 4px' }}>
            Shown to client: {estimate.title?.trim() || `Proposal for ${clientFacingProjectName(estimate.projects?.name) || 'this project'}`}
          </p>
          <p>
            {clientFacingProjectName(estimate.projects?.name) ? `${clientFacingProjectName(estimate.projects?.name)} · ` : ''}Version {estimate.version} ·{' '}
            <select
              className="fi"
              style={{ width: 'auto', display: 'inline-block', fontSize: 12, padding: '2px 6px' }}
              value={estimate.status}
              onChange={(e) => changeStatus(e.target.value)}
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {siblings.length > 1 && (
            <select
              className="fi"
              style={{ width: 'auto' }}
              value={id}
              onChange={(e) => navigate(`/estimates/${e.target.value}`)}
            >
              {siblings
                .sort((a, b) => a.version - b.version)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    v{s.version} — {s.status.replace(/_/g, ' ')}
                  </option>
                ))}
            </select>
          )}
          <button className="btn btn-sm" onClick={duplicateVersion} disabled={duplicating}>
            <IconCopy size={14} /> {duplicating ? 'Duplicating…' : 'New version'}
          </button>
          <button className="btn btn-sm" onClick={() => setShowSaveAsTemplate(true)}>
            <IconTemplate size={14} /> Save as template
          </button>
          <button className="btn btn-sm" onClick={downloadExcel}>
            <IconFileSpreadsheet size={14} /> Excel
          </button>
          <button className="btn btn-p btn-sm" onClick={downloadPdf}>
            <IconDownload size={14} /> PDF
          </button>
        </div>
      </div>

      <div className="card" style={{ padding: 20, marginBottom: 16 }}>
        <div className="fg">
          <label className="fl">Client-facing title (shown to client)</label>
          <input className="fi" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`Proposal for ${clientFacingProjectName(estimate.projects?.name) || 'project'}`} />
          <TitlePricingWarning value={title} />
        </div>
        <div className="fg">
          <label className="fl">Internal title (team only, never shown to client)</label>
          <input className="fi" value={internalTitle} onChange={(e) => setInternalTitle(e.target.value)} placeholder="e.g. $25/SF profit target" />
        </div>
        <div className="fg">
          <label className="fl">Approval deadline</label>
          <input
            className="fi"
            type="date"
            value={approvalDeadline}
            onClick={openDatePicker}
            onChange={(e) => setApprovalDeadline(e.target.value)}
            style={{ maxWidth: 220 }}
          />
        </div>
        <button
          type="button"
          className="btn-reset"
          onClick={() => setShowTextFields((v) => !v)}
          style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: showTextFields ? 8 : 14, color: 'var(--t2)', fontSize: 12.5, fontWeight: 500 }}
        >
          {showTextFields ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          Introductory &amp; closing text
          {!showTextFields && (introductoryText || closingText) && <span style={{ fontWeight: 400, color: 'var(--t3)' }}>(has content)</span>}
        </button>
        {showTextFields && (
          <>
            <div className="fg">
              <label className="fl">Introductory text</label>
              <RichTextEditor value={introductoryText} onChange={setIntroductoryText} minHeight={100} />
            </div>
            <div className="fg">
              <label className="fl">Closing text</label>
              <RichTextEditor value={closingText} onChange={setClosingText} minHeight={220} />
            </div>
          </>
        )}

        <CollapsibleNotes
          storageKey={`estimate:${estimate.id}`}
          title="Internal notes (team only, never shown to client)"
          text={notesInternal}
          empty="No internal notes yet."
        >
          <textarea className="fi" value={notesInternal} onChange={(e) => setNotesInternal(e.target.value)} rows={6} />
        </CollapsibleNotes>
        <div className="ma" style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-p btn-sm" onClick={saveMeta} disabled={savingMeta}>
            {savingMeta ? 'Saving…' : 'Save details'}
          </button>
        </div>
      </div>

      <div className="metrics">
        <div className="metric">
          <div className="m-label">Total builder cost</div>
          <div className="m-val" style={{ fontSize: 17 }}>{fmt(builderCostTotal)}</div>
        </div>
        <div className="metric">
          <div className="m-label">Estimated profit</div>
          <div className="m-val" style={{ fontSize: 17, color: 'var(--green)' }}>{fmt(profitTotal)}</div>
        </div>
        <div className="metric">
          <div className="m-label">Total client price</div>
          <div className="m-val" style={{ fontSize: 17, fontWeight: 700 }}>{fmt(clientPriceTotal)}</div>
        </div>
        <div className="metric">
          <div className="m-label">Status</div>
          <div className="m-val" style={{ fontSize: 15 }}>
            <span className={`badge ${STATUS_BADGE[estimate.status] || 'bg-gray'}`}>{estimate.status.replace(/_/g, ' ')}</span>
          </div>
          {estimate.sent_at && <div className="m-sub">Sent {fmtD(estimate.sent_at)}</div>}
        </div>
        {hasDays && (
          <div className="metric">
            <div className="m-label">Estimated workdays</div>
            <div className="m-val" style={{ fontSize: 17 }}>{daysTotal.toLocaleString()} days</div>
          </div>
        )}
      </div>

      <div className="sh" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div className="st">Worksheet</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm" onClick={() => setShowSiteWalk(true)}>
            <IconVideo size={14} /> Draft from site walk video
          </button>
          <button className="btn btn-sm" onClick={() => setImportSheet({ file: null, detection: null })}>
            <IconFileImport size={14} /> Import from Excel
          </button>
          <button className="btn btn-sm" onClick={() => setShowInsertFromTemplate(true)}>
            <IconTemplate size={14} /> Insert from template or job
          </button>
          <button className="btn btn-sm" onClick={() => setShowNewGroupPrompt(true)}>
            <IconPlus size={14} /> Add bucket
          </button>
          <button className="btn btn-p btn-sm" onClick={() => openNewItem('construction')}>
            <IconPlus size={14} /> Add line item
          </button>
        </div>
      </div>

      {showNewGroupPrompt && (
        <div className="card" style={{ padding: 12, marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="fi"
            autoFocus
            placeholder="Bucket name, e.g. Flooring"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitNewGroup();
              }
            }}
          />
          <select className="fi" style={{ width: 'auto' }} value={newGroupKind} onChange={(e) => setNewGroupKind(e.target.value)} title="What this bucket counts as in the totals">
            <option value="construction">Counts as Construction</option>
            <option value="allowance">Counts as Allowance</option>
            <option value="pm_fee">Counts as PM Fee</option>
          </select>
          <button type="button" className="btn btn-p btn-sm" onClick={submitNewGroup}>
            Create
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setShowNewGroupPrompt(false);
              setNewGroupName('');
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {groupKeys.length > 0 && (
        <div className="fr" style={{ marginBottom: 12, alignItems: 'center' }}>
          <div className="fg" style={{ marginBottom: 0, flex: 1, position: 'relative' }}>
            <IconSearch size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--t3)' }} />
            <input
              className="fi"
              style={{ paddingLeft: 30 }}
              placeholder="Jump to line items or buckets…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button className="btn btn-sm" onClick={toggleCollapseAll}>
            {allCollapsed ? 'Expand all' : 'Collapse all'}
          </button>
        </div>
      )}

      {groupKeys.length === 0 ? (
        <div className="empty">
          <div className="empty-t">No line items yet</div>
          <div className="empty-s">Add construction, allowance, and fee line items to build out this proposal.</div>
        </div>
      ) : visibleGroups.length === 0 ? (
        <div className="empty">
          <div className="empty-t">No matches</div>
          <div className="empty-s">Nothing in this estimate matches "{searchQuery}".</div>
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={onDragCancel}>
          <SortableContext items={visibleGroups.map(([k]) => `group:${k}`)} strategy={verticalListSortingStrategy}>
            {visibleGroups.map(([groupName, groupItems]) => (
              <LineItemGroupCard
                key={groupName}
                groupKey={groupName}
                items={groupItems}
                hasDays={hasDays}
                collapsed={!query && !!collapsedGroups[groupName]}
                editing={editingGroupKey === groupName}
                editingValue={editingGroupValue}
                dragDisabled={!!query}
                onToggleCollapse={() => toggleGroupCollapse(groupName)}
                onStartRename={() => startRenameGroup(groupName)}
                onRenameChange={setEditingGroupValue}
                onCommitRename={() => commitRenameGroup(groupName, groups[groupName])}
                onAddItem={() => openNewItem(groupItems[0]?.bucket ?? 'construction', groupName)}
                onItemClick={openEditItem}
              />
            ))}
          </SortableContext>
        </DndContext>
      )}

      {nextSuggestion?.title && !query && (
        <div
          className="card"
          style={{
            padding: 12,
            marginTop: 4,
            marginBottom: 12,
            border: '1px dashed var(--border-md)',
            background: 'var(--bg)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <IconSparkles size={14} style={{ color: 'var(--t3)', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, color: 'var(--t2)', fontStyle: 'italic' }}>
              {nextSuggestion.title}
              {nextSuggestion.group_name && <span style={{ color: 'var(--t3)' }}> — {nextSuggestion.group_name}</span>}
            </div>
            {nextSuggestion.rationale && (
              <div style={{ fontSize: 11, color: 'var(--t3)', marginTop: 2 }}>
                {nextSuggestion.rationale}
                {nextSuggestion.suggested_unit_cost != null && nextSuggestion.cost_sample_size > 0 && (
                  <>
                    {' '}
                    — averaging {fmt(nextSuggestion.suggested_unit_cost)} across {nextSuggestion.cost_sample_size} past
                    job{nextSuggestion.cost_sample_size !== 1 ? 's' : ''}
                  </>
                )}
              </div>
            )}
          </div>
          <button type="button" className="btn btn-sm" onClick={acceptSuggestion}>
            Accept
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setNextSuggestion(null)}
            title="Dismiss"
          >
            <IconX size={13} />
          </button>
        </div>
      )}

      {showItemModal && id && (
        <LineItemModal
          estimateId={id}
          item={editingItem}
          defaultBucket={newItemDefaults?.bucket}
          defaultGroupName={newItemDefaults?.groupName}
          defaultTitle={newItemDefaults?.title}
          defaultCostCodeId={newItemDefaults?.costCodeId}
          defaultUnitCost={newItemDefaults?.unitCost}
          defaultUnitCostHint={newItemDefaults?.unitCostHint}
          existingBuckets={existingBuckets}
          onClose={() => setShowItemModal(false)}
          onSaved={() => {
            setShowItemModal(false);
            toast(editingItem ? 'Line item updated' : 'Line item added');
            load();
          }}
          onDeleted={() => {
            setShowItemModal(false);
            toast('Line item deleted');
            load();
          }}
        />
      )}

      {showSiteWalk && id && (
        <SiteWalkModal
          estimateId={id}
          initialFiles={handedOffFiles ?? undefined}
          autoStart={!!handedOffFiles}
          onImportFile={(file, detection) => {
            setShowSiteWalk(false);
            setHandedOffFiles(null);
            setImportSheet({ file, detection });
          }}
          onClose={() => {
            setShowSiteWalk(false);
            setHandedOffFiles(null);
          }}
          onApplied={() => {
            setShowSiteWalk(false);
            setHandedOffFiles(null);
            load();
          }}
        />
      )}

      {importSheet && id && estimate && (
        <ImportSheetModal
          projectId={estimate.project_id}
          estimateId={id}
          initialFile={importSheet.file}
          detection={importSheet.detection}
          onClose={() => setImportSheet(null)}
          onImported={() => load()}
        />
      )}

      {showSaveAsTemplate && id && (
        <SaveAsTemplateModal
          estimateId={id}
          onClose={() => setShowSaveAsTemplate(false)}
          onSaved={(template) => {
            setShowSaveAsTemplate(false);
            toast(`Saved as template "${template.name}"`);
          }}
        />
      )}

      {showInsertFromTemplate && id && (
        <InsertFromTemplateModal
          currentEstimateId={id}
          onClose={() => {
            setShowInsertFromTemplate(false);
            load();
          }}
          onInsert={async (items) => {
            await Promise.all(
              items.map((item) =>
                api.post(`/estimates/${id}/items`, {
                  cost_code_id: item.cost_code_id,
                  group_name: item.group_name,
                  bucket: item.bucket,
                  title: item.title,
                  description: item.description,
                  quantity: item.quantity,
                  unit: item.unit,
                  unit_cost: item.unit_cost,
                  cost_type: item.cost_type,
                  markup_type: item.markup_type,
                  markup_value: item.markup_value,
                  estimated_days: item.estimated_days,
                  notes_internal: item.notes_internal,
                  notes_external: item.notes_external,
                })
              )
            );
            toast(`Inserted ${items.length} line item${items.length !== 1 ? 's' : ''}`);
            load();
          }}
        />
      )}
      </div>

      {id && <EstimateCopilotPanel estimateId={id} onItemAdded={load} />}
      </div>
    </>
  );
}
