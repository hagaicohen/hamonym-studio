export const CAMPAIGN_INTENT = 'create-campaign';
export const CAMPAIGN_ENTRY = '/campaigns?entry=first';
export const RESUME_CREATION = '/campaigns?intent=' + CAMPAIGN_INTENT;

export function creationIntent(special = false): string {
  return special ? RESUME_CREATION + '&kind=special' : RESUME_CREATION;
}

export interface Membership {
  id: string;
  status: string;
  display_name?: string;
  legal_name?: string;
  role?: string;
}

export type Decision =
  | { kind: 'open'; organization: Membership }
  | { kind: 'choose' | 'resume' | 'blocked' | 'join'; options: Membership[] };

export function canPrepareCampaign(status: string): boolean {
  return status === 'active' || status === 'pending_review';
}

// Only the authenticated /entities/my response is authoritative. A prior choice
// narrows that response and must never silently fall back to another entity.
export function decideCreation(rows: Membership[], preferred?: string): Decision {
  const organizations = Array.from(new Map(rows.filter(row => row?.id).map(row => [row.id, row])).values());
  const matches = preferred ? organizations.filter(row => row.id === preferred) : organizations;
  const eligible = matches.filter(row => canPrepareCampaign(row.status));
  if (eligible.length === 1) return {kind:'open', organization:eligible[0]};
  if (eligible.length > 1) return {kind:'choose', options:eligible};
  const drafts = matches.filter(row => row.status === 'draft');
  if (drafts.length) return {kind:'resume', options:drafts};
  if (preferred || rows.length) return {kind:'blocked', options:matches};
  return {kind:'join', options:[]};
}
