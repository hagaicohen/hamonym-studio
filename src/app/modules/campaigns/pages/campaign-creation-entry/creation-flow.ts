export const CAMPAIGN_INTENT = 'create-campaign';
export const CAMPAIGN_ENTRY = '/campaigns?entry=first';
export const RESUME_CREATION = '/campaigns?intent=' + CAMPAIGN_INTENT;

export interface Membership {
  id: string;
  status: string;
  display_name?: string;
  legal_name?: string;
  role?: string;
}

export type Decision =
  | { kind: 'open'; organization: Membership }
  | { kind: 'choose' | 'resume' | 'waiting' | 'blocked' | 'join'; options: Membership[] };

// Only the authenticated /entities/my response is authoritative. A prior choice
// narrows that response and must never silently fall back to another entity.
export function decideCreation(rows: Membership[], preferred?: string): Decision {
  const organizations = Array.from(new Map(rows.filter(row => row?.id).map(row => [row.id, row])).values());
  const matches = preferred ? organizations.filter(row => row.id === preferred) : organizations;
  const active = matches.filter(row => row.status === 'active');
  if (active.length === 1) return {kind:'open', organization:active[0]};
  if (active.length > 1) return {kind:'choose', options:active};
  const drafts = matches.filter(row => row.status === 'draft');
  if (drafts.length) return {kind:'resume', options:drafts};
  const pending = matches.filter(row => row.status === 'pending_review');
  if (pending.length) return {kind:'waiting', options:pending};
  if (preferred || rows.length) return {kind:'blocked', options:matches};
  return {kind:'join', options:[]};
}
