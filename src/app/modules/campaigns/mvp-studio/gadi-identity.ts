import type { CampaignDraft } from '../services/campaign-studio-state.service';

export const GADI = 'gadi-mvp-v1';

export function isGadiCampaign(draft: CampaignDraft): boolean {
  const doc = draft.layout?.simpleStudio;
  const settings = doc?.['mvp'] as { id?: string } | undefined;
  const content = doc?.['content'] as Record<string,any> | undefined;
  return settings?.id === GADI && doc?.['template'] === 'panorama' &&
    (doc['management'] as { campaignKind?: string })?.campaignKind === 'donation' &&
    !content?.['stats']?.archiveMetrics && !content?.['donate']?.archiveHistorical &&
    draft.layout.pageFormat !== 'minimal' && (!draft.ownerType || draft.ownerType === 'campaign');
}

// These are presentation choices only. Never change the persisted donor or meter switches.
export function gadiVisibility(draft: CampaignDraft) {
  const content = draft.layout.simpleStudio?.['content'] as Record<string, any> | undefined;
  const stats = content?.['stats'];
  const raised = stats?.showRaised !== false;
  return {
    progress: raised && stats?.showGoal !== false && stats?.showProgress !== false,
    donations: raised && content?.['donors']?.showAmounts !== false,
  };
}

export function canEditGadi(draft: CampaignDraft) {
  if (!isGadiCampaign(draft) || draft.isLocked) return false;
  const doc = draft.layout.simpleStudio!;
  const content = doc['content'] as Record<string, any> | undefined;
  if (!doc['visible'] || !content?.['donate'] || !content['stats'] ||
      !Array.isArray(content['story']?.blocks) || !Array.isArray(content['rewards']?.items)) return false;
  if (draft.status === 'draft') return !draft.publishedAt;
  return !!draft.id && !!draft.updatedAt && !!draft.publishedAt &&
    ['published', 'paused', 'ended'].includes(draft.status);
}
