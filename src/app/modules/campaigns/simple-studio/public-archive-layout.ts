import { design, withDesign } from '../mvp-studio/gadi-template';
import type { StoryNode } from './vendor-v462/public-page/parts/story-node';
import type { StorySection } from './vendor-v462/story-builder/story-sections';
import type { CampaignDraft } from '../services/campaign-studio-state.service';
import type { PublicArchiveCard } from '../../onboarding/pages/portal-home/portal-public-archive';
import type { ArchiveDetail, ConvertedArchivePreview } from './archive-api.service';

// A presentation limit only. The host must first match the public manifest and page approval.
const stages = ['1018', '4405', '2144', '5837'] as const;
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

// Preserve section labels as plain text and keep the original leaf blocks in reading order.
function sectionBlocks(sections: StorySection[]): StoryNode[] {
  return sections.flatMap(section => {
    const label = section.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const heading = label.trim() ? [{id:section.id, type:'text', value:'<h2>' + label + '</h2>'}] : [];
    return [...heading, ...storyBlocks(section.blocks)];
  });
}

function storyBlocks(blocks: StoryNode[]): StoryNode[] {
  return blocks.flatMap((node): StoryNode[] => {
    if (node['type'] === 'sections' && Array.isArray(node['sections'])) return sectionBlocks(node['sections']);
    if (node['type'] === 'container' && Array.isArray(node['children'])) {
      return [{...node, children:storyBlocks(node['children'])}];
    }
    return [node];
  });
}

// A transient public view model, never passed to a save, publish or checkout service.
// Keep archive metrics and source identity intact. They exclude it from live editing.
export function archivePresentation(source: CampaignDraft): CampaignDraft {
  const doc = structuredClone(source.layout.simpleStudio) as Document;
  const {hero, campaignInfo:info, title, story, header, footer, stats, donate} = doc.content;
  const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  const organizer = text(info['organizer']);
  const video = hero['mediaType'] === 'video' ? text(hero['video']) : '';
  const cover = (video && text(hero['videoPoster'])) || text(hero['image']);
  const subtitle = text(hero['subtitle']) || (doc.visible['title'] ? text(title['description']) : '');
  const config = design({heroHeight:'regular', logoStyle:'old', logoSize:68, section46:false,
    mobileHero:{heroAlign:'center',heroText:'center',logoPosition:'center',logoSize:68,heroHeight:'regular',focus:50}});
  const blocks = story['structure'] === 'sections' && Array.isArray(story['sections'])
    ? sectionBlocks(story['sections']) : storyBlocks(story['blocks'] as StoryNode[]);
  if (video) blocks.unshift({type:'video', value:video, poster:text(hero['videoPoster'])});
  doc.content['story'] = {heading:story['heading'], structure:'flat', archiveMedia:true, blocks};
  Object.assign(hero, {title:source.title, subtitle, image:cover, mediaType:'image', splitEnabled:false,
    slides:[], showText:true, showTextMobile:true, showOrgLogo:!!hero['orgLogo'] && hero['showOrgLogo'] !== false});
  Object.assign(header, {bg:'#ffffff',height:82,brandWidth:132,navGap:22,
    textColor:config.ink,desktopNavStyle:'hamburger'});
  Object.assign(footer, {bg:'#05070e',textColor:'#ffffff',showBottomBar:false,showNewsletter:false,
    showContact:false,footerRightTitle:source.title,footerRightSubtitle:organizer});
  Object.assign(donate, {boxAmounts:[],boxAllowOther:false,archiveHistorical:true});
  // The shared opening formats money in ILS. Never reinterpret other units as shekels.
  const metrics = stats['archiveMetrics'] as ArchiveDetail['approvedMetrics'] | undefined;
  const money = (key: 'raised' | 'target') => {
    const value = Number(metrics?.values.find(item =>
      item.key === key && item.unit === 'money' && item.currency === 'ILS')?.value);
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };
  const raised = money('raised');
  const goal = money('target');
  const percent = Number(metrics?.progressExact?.trim() || (metrics?.progress ?? NaN));
  const fill = metrics?.fill;
  const progressSnapshot = raised && goal && Number.isFinite(percent) && percent >= 0 &&
    fill != null && Number.isFinite(fill) && fill >= 0 && fill <= 100 ? {percent, fill} : undefined;
  Object.assign(stats, {showDays:false,showDonors:false,showProgress:!!progressSnapshot,
    showRaised:!!raised,showGoal:!!goal,progressSnapshot});
  Object.assign(doc.visible, {header:true,hero:true,title:false,nav:true,footer:true,
    stats:doc.visible['stats'] !== false && !!raised,
    donors:false,ambassadors:false,updates:false,comments:false,races:false,donate:false,sticky:false});
  doc.management = {...doc.management,organizerName:organizer};
  return withDesign({...source, currentAmount:raised, targetAmount:goal ?? 0,
    category:text(info['categoryId']),entityName:organizer,
    showEntityName:doc.visible['campaignInfo'] !== false && !!organizer,
    paymentMethods:[],allowMonthlyDonation:false,enableSuggestedAmounts:false,allowCustomAmount:false,
    coverImageUrl:cover || null,layout:{...source.layout,simpleStudio:doc}},config);
}
