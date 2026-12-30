import type { CampaignDraft } from '../services/campaign-studio-state.service';
import type { CartStoreService } from '../simple-studio/vendor-v462/cart/cart-store.service';
import { blankCampaign, migrateCampaignState } from '../simple-studio/vendor-v462/core/campaign-defaults';

import { GADI, gadiVisibility, isGadiCampaign } from './gadi-identity';
export { canEditGadi } from './gadi-identity';
export const alignments = ['right', 'center', 'justify', 'left'] as const;
export const headings = ['Karantina', 'Rubik', 'Arial'] as const;
export const bodies = ['Rubik', 'Arial'] as const;
export const colors = { accent: '#0064b8', cta: '#a9c832', ink: '#122840' };
export type Area = 'details'|'review'|'hero'|'story'|'campaign'|'rewards'|'community'|'faq'|'theme';
export interface Question { id: string; question: string; answer: string }
export interface GadiDesign {
  id: typeof GADI;
  desktop: typeof alignments[number];
  mobile: typeof alignments[number];
  mobileStoryCentered?: boolean;
  storyHeading?: 'Karantina'|'Rubik';
  updateView?: 'rows'|'cards'|'compact'|'timeline';
  heading: typeof headings[number];
  body: typeof bodies[number];
  accent: string;
  ink: string;
  cta: string;
  animate: boolean;
  logoPosition: 'right' | 'center' | 'left';
  section46?: boolean;
  heroHeight?: 'low'|'regular'|'high';
  heroText?: 'right'|'center'|'left';
  frameSize?: number;
  mobileHero?: HeroSettings;
  heroAlign?: 'right' | 'center' | 'left';
  focus: number;
  shade: number;
  logoOpacity: number;
  logoStyle: 'old' | 'round' | 'clear';
  logoRadius: number;
  logoSize?: number;
  faq: Question[];
}

export type HeroSettings = Pick<GadiDesign,'heroAlign'|'heroText'|'logoPosition'|'frameSize'|'logoSize'|'heroHeight'|'focus'>;

export function heroSettings(config:GadiDesign, mobile:boolean):HeroSettings {
  const {heroAlign,heroText,logoPosition,frameSize,logoSize,heroHeight,focus} = config;
  const base = {heroAlign,heroText:heroText ?? heroAlign ?? 'right',logoPosition,frameSize,logoSize,heroHeight,focus};
  return mobile && config.mobileHero ? config.mobileHero : base;
}

export function deviceChange(config:GadiDesign, mobile:boolean, patch:Partial<HeroSettings>): Partial<GadiDesign> {
  // Snapshot the previous fallback before the first desktop change on an R1 draft.
  const previous = heroSettings(config,true);
  return mobile ? {mobileHero:{...previous,...patch}}
    : {heroText:heroSettings(config,false).heroText,...patch,mobileHero:previous};
}

function choice<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.find(option => option === value) ?? fallback;
}
function color(value: unknown, fallback: string) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

// Inscribe a square in the rounded frame so even an opaque logo fits at every radius.
export function logoSizeLimit(radius: number) {
  return Math.min(92, Math.floor(100 - (2 - Math.SQRT2) * radius));
}

function percent(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}

export function design(source: Partial<GadiDesign> = {}): GadiDesign {
  const logoRadius = percent(source.logoRadius, 0, 50, 50);
  const logoStyle = choice(['old','round','clear'] as const, source.logoStyle, 'round');
  let mobileHero: HeroSettings | undefined;
  if (source.mobileHero) {
    // A stored mobile preset is complete. Missing optional values mean native
    // sizing, even if desktop was subsequently resized and saved.
    const mobile = design({logoStyle,logoRadius,...source.mobileHero,mobileHero:undefined});
    mobileHero = heroSettings(mobile,false);
  }
  return { id: GADI, mobileHero, desktop: choice(alignments, source.desktop, 'justify'),
    storyHeading: source.storyHeading==='Rubik'?'Rubik':'Karantina',
    updateView: choice(['rows','cards','compact','timeline'] as const, source.updateView, 'rows'),
    // The old mobile default was center. Only an explicit new selection opts back in.
    mobile: source.mobile==='center' && !source.mobileStoryCentered ? 'justify' : choice(alignments, source.mobile, 'justify'),
    ...(source.mobileStoryCentered===true && {mobileStoryCentered:true}),
    heading: choice(headings, source.heading, 'Karantina'),
    logoStyle, logoRadius,
    section46: source.section46 === true,
    heroHeight: source.heroHeight && choice(['low','regular','high'] as const,source.heroHeight,'regular'),
    heroText: source.heroText && choice(['right','center','left'] as const,source.heroText,'right'),
    frameSize: source.frameSize == null ? undefined : percent(source.frameSize,48,220,128),
    heroAlign: source.heroAlign && choice(['right','center','left'] as const,source.heroAlign,'right'),
    focus:percent(source.focus,0,100,50), shade:percent(source.shade,10,85,68),
    // Pre-V2 logos used separate width and height. Keep them until the fit is edited.
    logoSize: logoStyle === 'old' && source.logoSize == null && logoRadius === 50
      ? undefined : percent(source.logoSize, 43, logoSizeLimit(logoRadius), 68),
    logoPosition: choice(['right','center','left'] as const, source.logoPosition, 'right'),
    logoOpacity: typeof source.logoOpacity === 'number' && Number.isFinite(source.logoOpacity)
      ? Math.max(5, Math.min(100, source.logoOpacity)) : 100,
    body: choice(bodies, source.body, 'Rubik'), animate: source.animate !== false,
    accent: color(source.accent, colors.accent), ink: color(source.ink, colors.ink), cta: color(source.cta, colors.cta),
    faq: Array.isArray(source.faq) ? source.faq.filter(q => q && typeof q.id === 'string' &&
      typeof q.question === 'string' && typeof q.answer === 'string') : [] };
}

export function gadiDesign(draft: CampaignDraft): GadiDesign | null {
  if (!isGadiCampaign(draft)) return null;
  const doc = draft.layout.simpleStudio!;
  const settings = doc['mvp'] as GadiDesign;
  const hero = (doc['content'] as {hero?: {orgLogo?: string}} | undefined)?.hero;
  return design(!settings.logoStyle && hero?.orgLogo ? {...settings, logoStyle:'old'} : settings);
}

// An existing managerRevision binds the original name and photo to private contact
// details. Only the public story credit can be customized for those campaigns.
export function storyManager(info: Record<string, any> | undefined) {
  const profile = info?.['storyManager'] ?? info;
  return {
    manager: typeof profile?.manager === 'string' ? profile.manager as string : '',
    role: typeof profile?.role === 'string' ? profile.role as string : '',
    photo: typeof profile?.photo === 'string' ? profile.photo as string : ''
  };
}

export function heroImage(draft: CampaignDraft): string {
  const hero = (draft.layout.simpleStudio?.['content'] as Record<string,any> | undefined)?.['hero'];
  if (hero?.imageRemoved === true) return '';
  return hero?.image || draft.coverImageUrl || (Array.isArray(hero?.slides)
    ? hero.slides.find((item:unknown) => typeof item === 'string' && item) : '') || '';
}

export function newGadiDraft(base: CampaignDraft, picture?: string | null): CampaignDraft {
  if (base.id || base.layout.simpleStudio) throw new Error('נדרשת טיוטה חדשה');
  const doc = blankCampaign();
  doc['template'] = 'panorama';
  doc['management'] = { entryWizard: { step: -1, status: 'complete', version: 2, noEndDate: true },
    campaignKind: 'donation', modules: Object.fromEntries(
      ['rewards','races','sponsors','ambassadors','updates','donors','comments'].map(key => [key, { items: [] }])) };
  migrateCampaignState(doc);
  doc['mvp'] = design({heroHeight:'regular',section46:true,
    mobileHero:{heroAlign:'center',heroText:'center',logoPosition:'center',heroHeight:'regular',focus:50}});
  Object.assign(doc['visible'], { title: false, comments: false, races: false });
  const content = doc['content'];
  Object.assign(content.header, { height:82, brandWidth:132, navGap:22, textColor:colors.ink, desktopNavStyle:'hamburger' });
  Object.assign(content.campaignInfo, { manager: base.managerName, photo: picture || '', role: 'מנהל הקמפיין' });
  content.donate.boxAmounts = presets(base);
  Object.assign(content.donate, { boxHeading: 'תרומה מהירה', boxColumns: 4, boxCardHeight: 54,
    boxCardRadius: 9, boxOtherStyle: 'button', boxCardBorderWidth: 1, boxGap: 8 });
  return withDesign({ ...base, endDate: '', campaignLifecycle: 'ongoing', layout: { ...base.layout, simpleStudio: doc } }, doc['mvp']);
}

export function withDesign(draft: CampaignDraft, input: GadiDesign): CampaignDraft {
  const doc = draft.layout.simpleStudio!;
  const content = doc['content'] as Record<string, any>;
  const cfg = design(input);
  return { ...draft, layout: { ...draft.layout, simpleStudio: { ...doc,
    mvp: { ...doc['mvp'] as object, ...cfg },
    theme: { ...doc['theme'] as object, primary: cfg.accent, secondary: cfg.cta, ink: cfg.ink, font: cfg.body },
    content: { ...content,
      donate: { ...content['donate'], boxAccent: cfg.accent, bg: cfg.cta, textColor: cfg.ink, borderColor: cfg.cta },
      stats: { ...content['stats'], desktopAnimate: cfg.animate, mobileAnimate: cfg.animate }
    } } } };
}

function presets(draft: CampaignDraft) {
  return (draft.enableSuggestedAmounts ? draft.suggestedAmounts : []).map(amount =>
    ({ id: 'once-'+amount, amount, kind: 'once', months: 1, label: '' }));
}

// Project only for display. Stored visibility and the engine's commerce records are untouched.
export function gadiProjection(draft: CampaignDraft, claims?:ReadonlyMap<string,number>, readOnly = false) {
  const doc = structuredClone(draft.layout.simpleStudio!) as Record<string, any>;
  Object.assign(doc['visible'], { hero: false, campaignInfo: false, stats: false });
  // Read-only public pages already carry the approved catalog. Never project live stock or updates.
  if (readOnly) return doc;
  const c = doc['content'];
  const visible = gadiVisibility(draft);
  c.stats.showProgress = visible.progress;
  if (c.donors) c.donors.showAmounts = visible.donations;
  c.donate.boxAmounts = presets(draft);
  c.donate.boxAllowOther = draft.allowCustomAmount;
  const previous = new Map<string,object>(c.rewards.items.map((item: {businessId:string}) => [item.businessId,item]));
  c.rewards.guided=true;
  c.rewards.items = draft.offeringsEnabled ? draft.offerings.map(row => ({
    ...previous.get(row.id), businessId:row.id, name:row.title, description:row.description,
    image:row.imageUrl ?? '', recommended:!!row.featured, amount:row.minimumAmount,
    stockEnabled:row.stock != null, quantity:Math.max(0,(row.stock ?? 0)-(claims?.get(row.id)??0)),
  })) : [];
  doc['visible'].rewards = !!c.rewards.items.length;
  const modules = doc['management'].modules;
  modules.updates.items = draft.updates.filter(row => row.status == null || row.status === 'published')
    .map(row => ({ id:row.id, title:row.title, date:row.date, text:row.description,
      image:row.mediaType === 'image' ? row.mediaUrl : '', video:row.mediaType==='video'?row.mediaUrl:'', status:'published' }))
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  doc['visible'].updates = !!modules.updates.items.length;
  return doc;
}

export function monthlyTerm(draft: CampaignDraft): number | undefined {
  const count = draft.recurringInstallmentsCount;
  return draft.recurringBillingMode === 'fixed_installments' && Number.isInteger(count) &&
    count >= 1 && count <= 60 ? count : undefined;
}

// Use the same selection and installment fields as the existing cart dialog.
export function selectMonthly(draft: CampaignDraft, cart: CartStoreService, price: number, custom: boolean) {
  if (!draft.allowMonthlyDonation || (custom ? !draft.allowCustomAmount : !draft.monthlyAmounts.includes(price))) return;
  if (!Number.isFinite(price) || price <= 0) {
    if (custom && cart.selectedLine()?.recurring) cart.removeSelectedDonation();
    return;
  }
  const months = monthlyTerm(draft);
  if (draft.recurringBillingMode !== 'until_cancelled' && !months) return;
  cart.setSimpleDonation(price,true,custom);
  const uid = cart.selectedLine()?.uid;
  if (uid) cart.entries.update(lines => lines.map(line => line.uid === uid && line.recurring
    ? { ...line, months, title:'תרומה חודשית' } : line));
}
