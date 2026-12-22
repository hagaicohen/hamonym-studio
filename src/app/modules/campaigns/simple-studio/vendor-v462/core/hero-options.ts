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
    hero['explicitLogoAnchor'] = true;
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
  if (!hero['contentLogo'] || hero['explicitLogoAnchor']) return anchor;
  const preferred = anchor || 'top-right';
  if (preferred === title || (hero['mediaType'] === 'video' && preferred === 'middle-center')) {
    return preferred.startsWith('top-') ? 'bottom-right' : 'top-right';
  }
  return preferred;
}

export const ANCHORS = ['top-right', 'top-center', 'top-left', 'middle-right', 'middle-center', 'middle-left', 'bottom-right', 'bottom-center', 'bottom-left'];
export const ANCHOR_NAMES = ['למעלה מימין', 'למעלה במרכז', 'למעלה משמאל', 'באמצע מימין', 'באמצע', 'באמצע משמאל', 'למטה מימין', 'למטה במרכז', 'למטה משמאל'];

export const ABOVE = ['above-right','above-center','above-left'];
export function logoStyle(h: Hero, mobile: boolean): string {
  const size = Math.max(40, Math.min(280, Number(mobile && h['logoResponsive'] !== false ? h['logoWidthMobile'] : h['logoWidth']) || 110));
  const radius = h['logoShape'] === 'circle' ? '50%' : Math.max(0, Math.min(80, Number(h['logoRadius'] ?? 12) || 0)) + 'px';
  const border = h['logoBorderStyle'] === 'none' ? 0 : Math.max(0, Math.min(16, Number(h['logoBorderWidth']) || 0));
  const style = ['solid','dashed','dotted','double'].includes(h['logoBorderStyle']) ? h['logoBorderStyle'] : 'solid';
  const color = /^(#[a-f0-9]{3,8}|[a-z]+|(?:rgb|hsl)a?\([0-9.,% /+-]+\))$/i.test(h['logoBorderColor'] || '')
    ? h['logoBorderColor'] : '#ffffff';
  return `--logo-size:${size}px;--logo-radius:${radius};--logo-border-width:${border}px;--logo-border-style:${style};--logo-border-color:${color}`;
}
