// Client-facing names versus the names the team uses.
// Keep the pricing phrases aligned with api/app/client_facing.py.

const PRICING = /\$|\/sf|per sq|profit|margin|target/i;

export function titleLooksInternal(value: string | null | undefined): boolean {
  const text = (value || '').trim();
  return text.length > 0 && PRICING.test(text);
}

/** Text before a "|" in a stored project name. That is what client documents print. */
export function clientFacingProjectName(name: string | null | undefined): string {
  return (name || '').replace(/\|.*/, '').trim();
}

export function workingProjectName(
  project: { name?: string | null; internal_title?: string | null } | null | undefined,
): string {
  const internal = project?.internal_title?.trim();
  if (internal) return internal;
  return clientFacingProjectName(project?.name);
}

export function workingEstimateTitle(estimate: {
  title?: string | null;
  internal_title?: string | null;
  projects?: { name?: string | null } | null;
}): string {
  const internal = estimate.internal_title?.trim();
  if (internal) return internal;
  const client = estimate.title?.trim();
  if (client) return client;
  return clientFacingProjectName(estimate.projects?.name) || 'Estimate';
}
