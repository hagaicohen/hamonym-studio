import { design } from '../mvp-studio/gadi-template';
import type { CampaignDraft } from '../services/campaign-studio-state.service';
import type { PublicArchiveCard } from '../../onboarding/pages/portal-home/portal-public-archive';
import type { ConvertedArchivePreview } from './archive-api.service';

// A presentation limit only. The host must first match the public manifest and page approval.
const stages = ['1018', '4405', '2144', '5073'] as const;
type Document = ConvertedArchivePreview['document'];

export function pilotCandidate(card: PublicArchiveCard, document: Document): boolean {
  const hero = document.content['hero'];
  return stages.some(id => id === card.id) && card.storyPath === '/archive/' + card.id &&
    card.approvalReference === 'owner-r13-1-media' && document.template === 'panorama' &&
    hero?.['splitEnabled'] === true && document.visible['story'] === true &&
    Array.isArray(document.content['story']?.['blocks']) && document.content['story']['blocks'].length > 0;
}

export function useArchiveLayout(card: PublicArchiveCard, config: unknown): boolean {
  if (!config || typeof config !== 'object') return false;
  const {version, enabled, approvalReference, ids, exclude} = config as Record<string, unknown>;
  // Each rollout must be an ordered prefix. An exclusion always wins.
  return version === 1 && enabled === true && approvalReference === card.approvalReference &&
    Array.isArray(ids) && ids.length <= stages.length && ids.every((id, index) => id === stages[index]) &&
    Array.isArray(exclude) && exclude.every(id => typeof id === 'string') &&
    ids.includes(card.id) && !exclude.includes(card.id);
}

// Display data only. Do not mark an archive document as an editable MVP campaign.
// Keep the approved archive metrics in their own renderer, never in a live ILS meter.
export function archivePresentation(draft: CampaignDraft, accent: string) {
  const doc = draft.layout.simpleStudio as Document;
  const {hero, campaignInfo: info, title} = doc.content;
  const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  const organizer = text(info['organizer']);
  const video = hero['mediaType'] === 'video' ? text(hero['video']) : '';
  const image = (video && text(hero['videoPoster'])) || text(hero['image']);
  const subtitle = text(hero['subtitle']) || (doc.visible['title'] ? text(title['description']) : '');
  const opening: CampaignDraft = {
    ...draft, category:text(info['categoryId']), entityName:organizer,
    showEntityName:doc.visible['campaignInfo'] !== false && !!organizer,
    paymentMethods:[], coverImageUrl:null,
    layout:{...draft.layout, simpleStudio:{
      ...doc, visible:{...doc.visible, stats:false},
      content:{...doc.content, hero:{...hero, image, subtitle}},
    }},
  };
  const config = design({accent, heroHeight:'regular', animate:false, section46:false,
    mobileHero:{heroAlign:'center',heroText:'center',logoPosition:'center',heroHeight:'regular',focus:50}});
  return {opening, config, video};
}
