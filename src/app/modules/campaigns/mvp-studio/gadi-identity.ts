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

export function canEditGadi(draft: CampaignDraft) {
  return isGadiCampaign(draft) && draft.status === 'draft' && !draft.isLocked && !draft.publishedAt;
}
