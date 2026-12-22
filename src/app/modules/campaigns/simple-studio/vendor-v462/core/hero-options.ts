export const OPENING_HEIGHTS = [300, 420, 540, 650];
export const MEDIA_RADII = [0, 8, 18];

export interface ContentLogo {
  logo: string;
  visible: boolean;
  position: string;
}

type Hero = Record<string, any>;
export type LogoSlot = 'media' | 'content';
export function initialPreviewDevice(width: number): 'mobile' | 'desktop' {
  return width >= 768 ? 'desktop' : 'mobile';
}

export function editLogo(hero: Hero, slot: LogoSlot, patch: Partial<ContentLogo>): void {
  separateLogos(hero);
  if (slot === 'content') {
    Object.assign(hero['contentLogo'], patch);
    return;
  }
  if (patch.logo !== undefined) hero['orgLogo'] = patch.logo;
  if (patch.visible !== undefined) hero['showOrgLogo'] = patch.visible;
  if (patch.position) {
    hero['logoAnchor'] = patch.position;
    hero['logoBelowText'] = false;
  }
}

export function openingHeight(hero: Hero): number | undefined {
  return hero['customOpeningHeight'] && Number.isFinite(hero['height'])
    ? Math.max(180, Math.min(650, hero['height'])) : undefined;
}

export function mediaRadius(hero: Hero): number | undefined {
  return MEDIA_RADII.includes(hero['mediaRadius']) ? hero['mediaRadius'] : undefined;
}

// A legacy split put the single logo next to the title unless the identity was overlaid.
export function legacyIntro(hero: Hero): boolean {
  return !hero['contentLogo'] && hero['splitEnabled'] === true &&
    (hero['mediaType'] === 'video' || hero['splitIdentity'] !== 'overlay');
}

// Materialize only on an explicit edit. Reading an old campaign never changes its document.
export function separateLogos(hero: Hero): void {
  if (hero['contentLogo']) return;
  const intro = legacyIntro(hero);
  hero['contentLogo'] = {
    logo: intro ? hero['orgLogo'] || '' : '',
    visible: intro && hero['showOrgLogo'] !== false && !!hero['orgLogo'],
    position: intro ? 'beside-right' : 'right'
  } satisfies ContentLogo;
  if (intro) hero['showOrgLogo'] = false;
}

// Keep an explicitly positioned overlay clear of the video play control
// or the current title anchor. Do not rewrite the saved preference.
export function mediaAnchor(hero: Hero, title: string | undefined): string {
  const anchor = typeof hero['logoAnchor'] === 'string' ? hero['logoAnchor'] : '';
  if (!hero['contentLogo']) return anchor;
  const preferred = anchor || 'top-right';
  if (preferred === title || (hero['mediaType'] === 'video' && preferred === 'middle-center')) {
    return preferred.startsWith('top-') ? 'bottom-right' : 'top-right';
  }
  return preferred;
}
