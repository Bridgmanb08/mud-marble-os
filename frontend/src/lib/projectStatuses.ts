// Single source of truth for the project pipeline's status list/order/labels.
// Previously duplicated independently in four places (Projects.tsx,
// ProjectDetail.tsx, Estimates.tsx, NewProjectModal.tsx) -- two of those
// copies had silently drifted to a different tail ordering than the other
// two (punch_list/warranty/on_hold/closed/lost vs.
// closed/warranty/on_hold/punch_list/lost), so the Estimates page's section
// order and a new project's status dropdown disagreed with the Projects
// page's own status dropdown. This file is now the one place that ordering
// lives; every consumer imports it instead of retyping it.
export const PROJECT_STATUS_OPTIONS = [
  'lead',
  'vetting',
  'estimating',
  'proposed',
  'pre_construction',
  'active',
  'blue_tape',
  'closed',
  'warranty',
  'on_hold',
  'punch_list',
  'lost',
] as const;

export const PROJECT_STATUS_LABEL: Record<string, string> = {
  lead: 'Lead',
  vetting: 'Vetting',
  estimating: 'Estimating',
  proposed: 'Proposed',
  pre_construction: 'Pre Construction',
  active: 'Active',
  blue_tape: 'Blue Tape',
  closed: 'Closed',
  warranty: 'Warranty',
  on_hold: 'On Hold',
  punch_list: 'Punch List',
  lost: 'Lost',
};

// Still on the tools. The Projects page "Active builds" count and the
// dashboard use the same idea: Blue Tape is the walkthrough, not a closed job.
export const FIELD_JOB_STATUSES = new Set<string>(['active', 'blue_tape']);

// Pill colors on the project card. Blue Tape is a cyan painter's-tape hue so
// it doesn't read as the sky-blue info badge or a foreman's blue chip.
export const PROJECT_STATUS_BADGE: Record<string, string> = {
  active: 'bg-green',
  blue_tape: 'bg-tape',
  closed: 'bg-green',
  warranty: 'bg-blue',
  estimating: 'bg-amber',
  proposed: 'bg-blue',
  pre_construction: 'bg-purple',
  lead: 'bg-gray',
  vetting: 'bg-gray',
  punch_list: 'bg-purple',
  on_hold: 'bg-amber',
  lost: 'bg-red',
};

export function projectStatusLabel(status: string): string {
  return PROJECT_STATUS_LABEL[status] || status.replace(/_/g, ' ');
}

// A status dropdown must never silently drop the project's CURRENT status
// from its option list just because it's not in the canonical set (a status
// value could in principle predate this list or come from data entered a
// different way) -- this is the same defensive pattern every consumer of
// the list already used ad hoc; centralized here so it isn't retyped too.
export function statusOptionsIncluding(current: string): string[] {
  return (PROJECT_STATUS_OPTIONS as readonly string[]).includes(current)
    ? [...PROJECT_STATUS_OPTIONS]
    : [current, ...PROJECT_STATUS_OPTIONS];
}
