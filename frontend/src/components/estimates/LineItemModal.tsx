import { useEffect, useState, type FormEvent } from 'react';
import { IconSearch, IconChevronDown, IconChevronUp } from '@tabler/icons-react';
import { api, ApiError } from '../../api/client';
import { Modal } from '../ui/Modal';
import { fmt, fmtD } from '../../lib/format';
import { projectStatusLabel } from '../../lib/projectStatuses';
import { convertMarkup, type MarkupType } from '../../lib/markupConvert';
import { useReferenceData } from '../../reference-data/ReferenceDataContext';
import { CostCodeSelect } from '../ui/CostCodeSelect';
import type { CostCode, EstimateLineItem, EstimateTemplateItem, LineItemReference } from '../../types';

interface LineItemModalProps {
  // Exactly one parent: an estimate, an estimate template, or a change order.
  estimateId?: string;
  templateId?: string;
  changeOrderId?: string;
  item?: EstimateLineItem | EstimateTemplateItem;
  defaultBucket?: string;
  defaultGroupName?: string;
  defaultTitle?: string;
  defaultCostCodeId?: string;
  defaultNotesExternal?: string;
  defaultUnitCost?: number;
  defaultUnitCostHint?: string;
  // Custom buckets already in use on this estimate (the three defaults are always offered).
  existingBuckets?: { name: string; kind: string }[];
  onClose: () => void;
  onSaved: () => void;
  onDeleted?: () => void;
}

const BUCKETS = [
  { value: 'pm_fee', label: 'PM Fee' },
  { value: 'construction', label: 'Construction' },
  { value: 'allowance', label: 'Allowance' },
];

const COST_TYPES = [
  { value: 'none', label: 'None' },
  { value: 'labor', label: 'Labor' },
  { value: 'material', label: 'Material' },
  { value: 'subcontractor', label: 'Subcontractor' },
];

const NEW_BUCKET = '__new_bucket__';
const DEFAULT_LABELS = new Set(BUCKETS.map((b) => b.label.toLowerCase()));

// A bucket is either one of the three defaults (Construction / Allowance / PM
// Fee -- stored as just the type, no name) or a custom name that counts as one
// of those types for totals. A name that spells a default ("construction")
// IS that default, never a second custom bucket.
function customName(name: string | null | undefined): string {
  const n = (name || '').trim().replace(/\s+/g, ' ');
  return DEFAULT_LABELS.has(n.toLowerCase()) ? '' : n;
}

export function LineItemModal({
  estimateId,
  templateId,
  changeOrderId,
  item,
  defaultBucket,
  defaultGroupName,
  defaultTitle,
  defaultCostCodeId,
  defaultNotesExternal,
  defaultUnitCost,
  defaultUnitCostHint,
  existingBuckets,
  onClose,
  onSaved,
  onDeleted,
}: LineItemModalProps) {
  const basePath = templateId
    ? `/estimate-templates/${templateId}`
    : changeOrderId
      ? `/change-orders/${changeOrderId}`
      : `/estimates/${estimateId}`;
  // Group / bucket / workdays only mean something on an estimate's proposal
  // layout; a change order's items just skip them.
  const isChangeOrder = !!changeOrderId;
  const { costCodes: costCodesData } = useReferenceData();
  const costCodes = costCodesData ?? [];
  const [costCodeId, setCostCodeId] = useState(item?.cost_code_id || defaultCostCodeId || '');
  const [bucket, setBucket] = useState(item?.bucket || defaultBucket || 'construction');
  const [groupName, setGroupName] = useState(customName(item?.group_name || defaultGroupName));
  const [newBucket, setNewBucket] = useState(false);
  // Custom buckets already on this estimate, plus this item's own current one
  // even if nothing else uses it (so it always shows as selected).
  const bucketOptions = [...(existingBuckets || [])];
  if (groupName && !newBucket && !bucketOptions.some((b) => b.name === groupName)) bucketOptions.push({ name: groupName, kind: bucket });
  const [title, setTitle] = useState(item?.title || defaultTitle || '');
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1));
  const [unit, setUnit] = useState(item?.unit || '');
  // Templates (a separate table with no labor/material columns) keep the
  // single plain field; estimates and change orders always split it, so a
  // legacy item that predates the split (both null) starts with the whole
  // existing unit_cost parked in Material -- an arbitrary starting bucket
  // that keeps the total unchanged until Brent actually splits it further.
  const isTemplate = !!templateId;
  const existingSplit = !isTemplate && item ? (item as EstimateLineItem) : null;
  const [unitCost, setUnitCost] = useState(String(item?.unit_cost ?? defaultUnitCost ?? 0));
  const [laborCost, setLaborCost] = useState(String(existingSplit?.unit_cost_labor ?? 0));
  const [materialCost, setMaterialCost] = useState(() => {
    if (existingSplit) {
      // Already split: keep it. Legacy item, never split: park the whole
      // existing total here so nothing changes until Brent edits it.
      if (existingSplit.unit_cost_labor != null || existingSplit.unit_cost_material != null) {
        return String(existingSplit.unit_cost_material ?? 0);
      }
      return String(existingSplit.unit_cost ?? 0);
    }
    return String(defaultUnitCost ?? 0);
  });
  const [costType, setCostType] = useState(item?.cost_type || 'none');
  const [markupType, setMarkupType] = useState(item?.markup_type || 'percent');
  const [markupValue, setMarkupValue] = useState(String(item?.markup_value ?? 0));
  const [estimatedDays, setEstimatedDays] = useState(item?.estimated_days != null ? String(item.estimated_days) : '');
  const [notesInternal, setNotesInternal] = useState(item?.notes_internal || '');
  const [notesExternal, setNotesExternal] = useState(item?.notes_external || defaultNotesExternal || '');
  const [error, setError] = useState('');
  const [costCodeError, setCostCodeError] = useState('');
  const [saving, setSaving] = useState(false);

  function handleSelectCostCode(match: CostCode | null) {
    const previous = costCodes.find((c) => c.id === costCodeId);
    setCostCodeId(match ? match.id : '');
    if (match) setCostCodeError('');
    // Auto-fill the standard scope language for this cost code (Settings >
    // Cost codes). Only into a description that's blank or still just the
    // previous code's own standard text -- never over something typed.
    const current = notesExternal.trim();
    const untouched = !current || current === (previous?.default_description || '').trim();
    if (match?.default_description && untouched) {
      setNotesExternal(match.default_description);
    }
  }

  const [showReference, setShowReference] = useState(!item);
  const [refQuery, setRefQuery] = useState('');
  const [refResults, setRefResults] = useState<LineItemReference[]>([]);
  const [refLoading, setRefLoading] = useState(false);
  const [refSearched, setRefSearched] = useState(false);
  const [expandedRefId, setExpandedRefId] = useState<string | null>(null);

  useEffect(() => {
    if (showReference && costCodeId) {
      searchReferences();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showReference, costCodeId]);

  async function searchReferences() {
    if (!costCodeId && !refQuery.trim()) return;
    setRefLoading(true);
    setRefSearched(true);
    try {
      const params = new URLSearchParams();
      if (costCodeId) params.set('cost_code_id', costCodeId);
      if (refQuery.trim()) params.set('q', refQuery.trim());
      if (estimateId) params.set('exclude_estimate_id', estimateId);
      const results = await api.get<LineItemReference[]>(`/estimates/line-items/search?${params.toString()}`);
      setRefResults(results);
    } catch {
      setRefResults([]);
    } finally {
      setRefLoading(false);
    }
  }

  function useReference(ref: LineItemReference) {
    setTitle(ref.title);
    setQuantity(String(ref.quantity));
    setUnit(ref.unit || '');
    setUnitCost(String(ref.unit_cost));
    if (ref.unit_cost_labor != null || ref.unit_cost_material != null) {
      setLaborCost(String(ref.unit_cost_labor ?? 0));
      setMaterialCost(String(ref.unit_cost_material ?? 0));
    } else {
      setLaborCost('0');
      setMaterialCost(String(ref.unit_cost));
    }
    setCostType(ref.cost_type);
    setMarkupType(ref.markup_type);
    setMarkupValue(String(ref.markup_value));
    setEstimatedDays(ref.estimated_days != null ? String(ref.estimated_days) : '');
    setNotesInternal(ref.notes_internal || '');
    setNotesExternal(ref.notes_external || (ref.description || ''));
  }

  const qty = parseFloat(quantity) || 0;
  const labor = parseFloat(laborCost) || 0;
  const material = parseFloat(materialCost) || 0;
  const cost = isTemplate ? parseFloat(unitCost) || 0 : labor + material;
  const markup = parseFloat(markupValue) || 0;
  const builderCost = qty * cost;
  const ownerPrice =
    markupType === 'flat' ? builderCost + markup : markupType === 'per_unit' ? builderCost + markup * qty : builderCost * (1 + markup / 100);
  const profit = ownerPrice - builderCost;
  const margin = ownerPrice !== 0 ? (profit / ownerPrice) * 100 : 0;

  // Switching the markup type re-expresses the markup so the line's profit stays
  // the same: 35% on $10,800 of cost becomes $2.3625 per unit on 1,600 units (or
  // $3,780 flat). The line under the value shows the math, so a small per-unit
  // figure can't be mistaken for a total. With no quantity / cost to divide by the
  // value is left blank to type in.
  function handleMarkupTypeChange(newType: string) {
    if (newType === markupType) return;
    const converted = convertMarkup(markupType as MarkupType, newType as MarkupType, markup, qty, builderCost);
    setMarkupValue(converted === null ? '' : String(converted));
    setMarkupType(newType);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Item name is required.');
      return;
    }
    if (!costCodeId) {
      setCostCodeError('A cost code is required.');
      setError('A cost code is required.');
      return;
    }
    setSaving(true);
    setError('');
    // A typed bucket name that matches one already on the estimate (any
    // capitalization) joins it instead of creating a near-duplicate.
    const typed = customName(groupName);
    const match = typed ? (existingBuckets || []).find((o) => o.name.toLowerCase() === typed.toLowerCase()) : undefined;
    const bucketName = match ? match.name : typed;
    const payload = {
      cost_code_id: costCodeId,
      bucket: match ? match.kind : bucket,
      group_name: bucketName || null,
      title: title.trim(),
      quantity: qty,
      unit: unit.trim() || null,
      unit_cost: cost,
      // The backend derives unit_cost from these two whenever either is
      // sent, so this is the one place that actually sets the price for
      // estimates/change orders; unit_cost above only matters for templates.
      ...(isTemplate ? {} : { unit_cost_labor: labor, unit_cost_material: material }),
      cost_type: costType,
      markup_type: markupType,
      markup_value: markup,
      estimated_days: estimatedDays.trim() ? parseFloat(estimatedDays) : null,
      notes_internal: notesInternal.trim() || null,
      notes_external: notesExternal.trim() || null,
    };
    try {
      if (item) {
        await api.patch(`${basePath}/items/${item.id}`, payload);
      } else {
        await api.post(`${basePath}/items`, payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save line item');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!item || !confirm('Delete this line item?')) return;
    await api.delete(`${basePath}/items/${item.id}`);
    onDeleted?.();
  }

  return (
    <Modal title={item ? 'Edit line item' : 'Add line item'} onClose={onClose} wide>
      <form onSubmit={handleSubmit}>
        {error && <div className="merr">{error}</div>}

        <div className="card" style={{ padding: 14, marginBottom: 16, background: 'var(--bg)' }}>
          <button
            type="button"
            className="btn-reset"
            style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', cursor: 'pointer', fontSize: 13, fontWeight: 500 }}
            onClick={() => setShowReference((v) => !v)}
          >
            <IconSearch size={14} />
            Reference from another job
            <div style={{ flex: 1 }} />
            {showReference ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          </button>
          {showReference && (
            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <input
                  className="fi"
                  placeholder="Search by name, e.g. drywall, tile…"
                  value={refQuery}
                  onChange={(e) => setRefQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      searchReferences();
                    }
                  }}
                />
                <button type="button" className="btn btn-sm" onClick={searchReferences} disabled={refLoading}>
                  {refLoading ? 'Searching…' : 'Search'}
                </button>
              </div>
              {!costCodeId && !refQuery && !refSearched && (
                <div style={{ fontSize: 12, color: 'var(--t2)' }}>Pick a cost code below, or search by name, to see how you've priced similar work on other jobs.</div>
              )}
              {refSearched && refResults.length === 0 && !refLoading && (
                <div style={{ fontSize: 12, color: 'var(--t2)' }}>No matching line items found on other jobs.</div>
              )}
              {refResults.map((r) => {
                const expanded = expandedRefId === r.id;
                return (
                  <div key={r.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBottom: 6, background: 'var(--surface)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, color: 'var(--t2)' }}>
                          {r.project_name || 'Unknown project'}
                          {r.estimate_version != null ? ` · v${r.estimate_version}` : ''}
                          {r.project_status ? ` · ${projectStatusLabel(r.project_status)}` : ''}
                          {r.estimate_created_at ? ` · ${fmtD(r.estimate_created_at)}` : ''}
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>{r.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--t2)', marginTop: 2 }}>
                          {r.quantity} @ {fmt(r.unit_cost)} · builder {fmt(r.builder_cost)} · client {fmt(r.owner_price)}
                          {r.estimated_days != null ? ` · ~${r.estimated_days} days` : ''}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpandedRefId(expanded ? null : r.id)}>
                          {expanded ? 'Hide' : 'Details'}
                        </button>
                        <button type="button" className="btn btn-p btn-sm" onClick={() => useReference(r)}>
                          Use this
                        </button>
                      </div>
                    </div>
                    {expanded && (
                      <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)', fontSize: 12 }}>
                        {r.description && (
                          <div style={{ marginBottom: 6 }}>
                            <strong>Description:</strong> {r.description}
                          </div>
                        )}
                        {r.notes_internal && (
                          <div style={{ marginBottom: 6 }}>
                            <strong>Internal notes:</strong> {r.notes_internal}
                          </div>
                        )}
                        {r.notes_external && (
                          <div>
                            <strong>Client-facing notes:</strong> {r.notes_external}
                          </div>
                        )}
                        {!r.description && !r.notes_internal && !r.notes_external && (
                          <div style={{ color: 'var(--t2)' }}>No additional notes on this item.</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Section header + bordered group, matching BuilderTrend's "Estimated
            cost details" / "Cost information" split -- gives the eye two
            clear stops instead of one long undifferentiated field stack. */}
        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          <div className="card-section-header">
            Item details
          </div>
          {isChangeOrder ? (
            <div className="fg">
              <label className="fl">Item name</label>
              <input className="fi" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Relocate stairwell framing" />
            </div>
          ) : (
          <div className="fr">
            <div className="fg">
              <label className="fl">Item name</label>
              <input className="fi" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Vanity" />
            </div>
            <div className="fg">
              <label className="fl">Bucket</label>
              {/* A real dropdown, not an <input list>: a text box with a
                  suggestion list only suggests names that match what is already
                  typed, so once a bucket was filled in it offered just that one
                  and switching to another looked impossible. */}
              <select
                className="fi"
                value={newBucket ? NEW_BUCKET : groupName ? `name:${groupName}` : `kind:${bucket}`}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === NEW_BUCKET) {
                    setNewBucket(true);
                    setGroupName('');
                  } else if (v.startsWith('kind:')) {
                    setNewBucket(false);
                    setGroupName('');
                    setBucket(v.slice(5));
                  } else {
                    const name = v.slice(5);
                    setNewBucket(false);
                    setGroupName(name);
                    setBucket(bucketOptions.find((o) => o.name === name)?.kind || bucket);
                  }
                }}
              >
                {BUCKETS.map((b) => (
                  <option key={b.value} value={`kind:${b.value}`}>
                    {b.label}
                  </option>
                ))}
                {bucketOptions.map((o) => (
                  <option key={o.name} value={`name:${o.name}`}>
                    {o.name}
                  </option>
                ))}
                <option value={NEW_BUCKET}>+ New bucket…</option>
              </select>
              {newBucket && (
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <input
                    className="fi"
                    style={{ flex: 1 }}
                    autoFocus
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="New bucket name, e.g. Flooring"
                  />
                  <select className="fi" style={{ flex: '0 0 auto', width: 'auto' }} value={bucket} onChange={(e) => setBucket(e.target.value)} title="What this bucket counts as in the totals">
                    {BUCKETS.map((b) => (
                      <option key={b.value} value={b.value}>
                        Counts as {b.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {!newBucket && groupName && (
                <div style={{ fontSize: 11, color: 'var(--t3)', marginTop: 4 }}>Counts as {BUCKETS.find((b) => b.value === bucket)?.label}</div>
              )}
            </div>
          </div>
          )}
          <div className={isChangeOrder ? 'fr' : 'fr3'}>
            <div className="fg">
              <label className="fl">
                Cost code <span style={{ color: 'var(--red)' }}>*</span>
              </label>
              <CostCodeSelect
                costCodes={costCodes}
                value={costCodeId}
                onSelect={handleSelectCostCode}
                required
                invalid={!!costCodeError || (!!item && !costCodeId)}
              />
              {!!item && !costCodeId && !costCodeError && (
                <div style={{ fontSize: 11.5, color: 'var(--amber)', marginTop: 4 }}>
                  This line was saved without a cost code. Pick one before saving.
                </div>
              )}
              {costCodeError && (
                <div style={{ fontSize: 11.5, color: 'var(--red)', marginTop: 4 }}>{costCodeError}</div>
              )}
            </div>
            <div className="fg">
              <label className="fl">Cost type</label>
              <select className="fi" value={costType} onChange={(e) => setCostType(e.target.value)}>
                {COST_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            {!isChangeOrder && (
            <div className="fg">
              <label className="fl">Est. workdays</label>
              <input
                className="fi"
                type="number"
                value={estimatedDays}
                onChange={(e) => setEstimatedDays(e.target.value)}
                placeholder="Optional"
              />
            </div>
            )}
          </div>
          <div className="fr">
            <div className="fg">
              <label className="fl" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                Description (client-facing)
                {costCodes.find((c) => c.id === costCodeId)?.default_description && (
                  <button
                    type="button"
                    className="btn-reset"
                    style={{ fontSize: 11, color: 'var(--t2)', textTransform: 'none', fontWeight: 400, cursor: 'pointer' }}
                    onClick={() => setNotesExternal(costCodes.find((c) => c.id === costCodeId)?.default_description || '')}
                  >
                    Use standard description
                  </button>
                )}
              </label>
              <textarea className="fi" value={notesExternal} onChange={(e) => setNotesExternal(e.target.value)} />
            </div>
            <div className="fg">
              <label className="fl">Internal notes</label>
              <textarea className="fi" value={notesInternal} onChange={(e) => setNotesInternal(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          <div className="card-section-header">
            Cost information
          </div>
          <div className="fr3">
            <div className="fg">
              <label className="fl">Quantity</label>
              <input className="fi" type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </div>
            <div className="fg">
              <label className="fl">Unit</label>
              <input className="fi" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="e.g. sq ft, each" />
            </div>
            {isTemplate ? (
              <div className="fg">
                <label className="fl">Unit cost ($)</label>
                <input className="fi" type="number" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} />
                {defaultUnitCostHint && (
                  <div style={{ fontSize: 11, color: 'var(--t3)', marginTop: 4 }}>{defaultUnitCostHint}</div>
                )}
              </div>
            ) : (
              <div className="fg">
                <label className="fl">Total unit cost</label>
                <div className="fi" style={{ display: 'flex', alignItems: 'center', background: 'var(--bg)', color: 'var(--t2)' }}>
                  {fmt(cost)}
                </div>
                {defaultUnitCostHint && (
                  <div style={{ fontSize: 11, color: 'var(--t3)', marginTop: 4 }}>{defaultUnitCostHint}</div>
                )}
              </div>
            )}
          </div>
          {!isTemplate && (
            <div className="fr3">
              <div className="fg">
                <label className="fl">Unit cost — labor ($)</label>
                <input className="fi" type="number" value={laborCost} onChange={(e) => setLaborCost(e.target.value)} />
              </div>
              <div className="fg">
                <label className="fl">Unit cost — material ($)</label>
                <input className="fi" type="number" value={materialCost} onChange={(e) => setMaterialCost(e.target.value)} />
              </div>
              <div className="fg" />
            </div>
          )}
          <div className="fr3">
            <div className="fg">
              <label className="fl">Markup type</label>
              <select className="fi" value={markupType} onChange={(e) => handleMarkupTypeChange(e.target.value)}>
                <option value="percent">Percent (%)</option>
                <option value="flat">Flat ($)</option>
                <option value="per_unit">Profit per unit ($)</option>
              </select>
            </div>
            <div className="fg">
              <label className="fl">Markup value{markupType === 'per_unit' ? ' (per unit)' : ''}</label>
              <input className="fi" type="number" value={markupValue} onChange={(e) => setMarkupValue(e.target.value)} />
              {markupType === 'per_unit' && qty > 0 && markup !== 0 && (
                <div className="m-sub">
                  ${markup.toLocaleString(undefined, { maximumFractionDigits: 6 })} × {qty.toLocaleString()} = ${profit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} profit
                </div>
              )}
            </div>
            <div className="fg" />
          </div>

          <div
            style={{
              display: 'flex',
              gap: 20,
              marginTop: 4,
              padding: '12px 14px',
              background: 'var(--bg)',
              borderRadius: 8,
              border: '1px solid var(--border)',
            }}
          >
            <div>
              <div style={{ fontSize: 11, color: 'var(--t2)', textTransform: 'uppercase' }}>Builder cost</div>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{fmt(builderCost)}</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--t2)', textTransform: 'uppercase' }}>Profit</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--green)' }}>{fmt(profit)}</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--t2)', textTransform: 'uppercase' }}>Client price</div>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{fmt(ownerPrice)}</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--t3)', textTransform: 'uppercase' }}>Margin</div>
              <div style={{ fontSize: 13, fontWeight: 400, color: 'var(--t2)' }}>{margin.toFixed(0)}%</div>
            </div>
            <div>
              {/* Defaults to "sq ft" when Unit is left blank -- the most
                  common basis for a whole-house $/sqft sanity check -- but
                  follows whatever unit was actually typed (e.g. "each"). */}
              <div style={{ fontSize: 11, color: 'var(--t3)', textTransform: 'uppercase' }}>Client price / {unit.trim() || 'sq ft'}</div>
              <div style={{ fontSize: 13, fontWeight: 400, color: 'var(--t2)' }}>{qty > 0 ? fmt(ownerPrice / qty) : '—'}</div>
            </div>
          </div>
        </div>

        <div className="ma">
          {item && (
            <button type="button" className="btn" style={{ color: 'var(--red)' }} onClick={handleDelete}>
              Delete
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-p" disabled={saving}>
            {saving ? 'Saving…' : 'Save item'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
