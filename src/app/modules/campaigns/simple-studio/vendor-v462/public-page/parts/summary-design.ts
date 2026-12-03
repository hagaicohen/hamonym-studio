export type SummaryTarget = 'summary' | 'title' | 'subtitle';
type Styles = Record<string, unknown>;

export function summaryDesign(document: any, device: string, write = false): Styles {
  device = device === 'mobile' ? 'mobile' : 'desktop';
  const content = document.content;
  const layout = content.hero.splitEnabled === true ? 'split' : 'regular';
  if (!write) return content.title.summaryDesign?.[layout]?.[device] ?? {};
  const all = (content.title.summaryDesign ??= {});
  return ((all[layout] ??= {})[device] ??= {});
}

export function showCampaignSummary(document: any, device: string): boolean {
  const {hero, title} = document.content;
  if (!title.description || document.visible.title === false) return false;
  const visibility = document.deviceVisibility?.title;
  if (visibility === 'none' || (visibility === 'desktop' && device === 'mobile') ||
      (visibility === 'mobile' && device === 'desktop')) return false;
  const override = summaryDesign(document, device)['visibility'];
  if (override === 'show' || override === 'hide') return override === 'show';
  if (hero.splitEnabled === true) return device === 'mobile' || hero.splitSummaryDesktop !== 'hidden';
  return device === 'mobile' || hero.splitEnabled === undefined ||
    visibility === 'desktop' || hero.splitRegularSummaryDesktop === true;
}

export function summaryTextStyle(styles: Styles, target: SummaryTarget): string {
  const fields = (styles[target] ?? {}) as Styles;
  const css: string[] = [];
  const font = fields['font'];
  if (font === 'Arial' || font === 'Heebo' || font === 'Assistant') css.push(`font-family:${font}`);
  const size = fields['size'];
  if (typeof size === 'number' && size >= 10 && size <= 80) css.push(`font-size:${size}px`);
  const weight = fields['weight'];
  if (weight === '400' || weight === '500' || weight === '700') css.push(`font-weight:${weight}`);
  const line = fields['line'];
  if (typeof line === 'number' && line >= 1 && line <= 3) css.push(`line-height:${line}`);
  const align = fields['align'];
  if (align === 'right' || align === 'left' || align === 'center' || align === 'justify') css.push(`text-align:${align}`);
  const color = fields['color'];
  if (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) css.push(`color:${color}`);
  return css.join(';');
}

export function summaryBoxStyle(styles: Styles): string {
  const css: string[] = [];
  const numbers = {radius: 'border-radius', paddingX: 'padding-inline', paddingY: 'padding-block',
    marginX: 'margin-inline', marginY: 'margin-block', borderWidth: 'border-width'};
  for (const [key, property] of Object.entries(numbers)) {
    const value = styles[key];
    if (typeof value === 'number' && value >= 0 && value <= 80) css.push(`${property}:${value}px`);
  }
  const opacity = styles['opacity'];
  if (typeof opacity === 'number' && opacity >= 0 && opacity <= 100) css.push(`opacity:${opacity / 100}`);
  const colors = {background: 'background-color', borderColor: 'border-color'};
  for (const [key, property] of Object.entries(colors)) {
    const value = styles[key];
    if (typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)) css.push(`${property}:${value}`);
  }
  if (styles['borderWidth'] !== undefined) css.push('border-style:solid');
  if (styles['shadow'] === 'soft') css.push('box-shadow:0 3px 14px #243c3826');
  if (styles['shadow'] === 'none') css.push('box-shadow:none');
  return css.join(';');
}
