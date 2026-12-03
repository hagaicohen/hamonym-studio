/**
 * A Story Builder node's presentation on a device (v4.54): shared by the public story (StoryPartComponent) and the
 * Story Builder's canvas (StoryCanvasComponent). The old core's `sbStyle`, `sbInline` and the per-type parts of
 * `sbRenderNode`.
 */
export type StoryNode = Record<string, any>;
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const storyFit = (n: StoryNode): string => n['imageFit'] === 'contain' ? 'contain' : n['imageFit'] === 'fill' ? 'fill' : 'cover';
export const nodeStyle = (n: StoryNode, device: string): StoryNode => n['style']?.[device] || {};
export const storyVpos = (n: StoryNode, device: string): number => clamp(Number(nodeStyle(n, device)['imageVerticalPosition'] ?? 50), 0, 100);
export const storySpacer = (n: StoryNode, device: string): number => Math.max(0, Number(nodeStyle(n, device)['height'] ?? n['height'] ?? 24));
export function storyDivider(n: StoryNode, device: string): string {
  const x = nodeStyle(n, device);
  return `width:${clamp(Number(x['dividerWidth'] ?? 100), 5, 100)}%;max-width:100%;margin-inline:auto;box-sizing:border-box;border-top-width:${clamp(Number(x['dividerThickness'] ?? 1), 1, 20)}px`;
}
export const storyEqual = (n: StoryNode, device: string): boolean => nodeStyle(n, device)['equalHeight'] === 'yes' && (device !== 'mobile' || (n['mobileLayout'] || 'stack') === 'columns');
export function storyColumns(n: StoryNode, device: string): string | null {
  if (String(n['layout']) === '1') return 'grid-template-columns:minmax(0,1fr)!important';
  if (n['layout'] == '2' && !(device === 'mobile' && n['mobileLayout'] !== 'columns')) {
    const children = n['children'] as StoryNode[] | undefined;
    if (children?.length === 2) {
      const index = children.findIndex(child => {
        const size = storyImageLimit(child, device);
        return size > 0 && size <= 64;
      });
      if (index >= 0 && children[1 - index]['type'] === 'text') {
        const small = 'minmax(0,max-content)';
        return 'grid-template-columns:' + (index === 0 ? small + ' minmax(0,1fr)' : 'minmax(0,1fr) ' + small) + '!important';
      }
    }
  }
  if (device !== 'mobile') return null;
  const cols = (n['mobileLayout'] || 'stack') === 'columns' ? clamp(Number(n['layout']) || 2, 1, 3) : 1;
  return `grid-template-columns:repeat(${cols},minmax(0,1fr))!important`;
}
export function storyImageLimit(n: StoryNode, device: string): number {
  return n['type'] === 'image' && n['imageFit'] === 'contain'
    ? clamp(Number(nodeStyle(n, device)['height']) || 0, 0, 1000) : 0;
}

export function storyImageSizing(n: StoryNode, device: string, frame: boolean): string {
  const limit = storyImageLimit(n, device);
  if (!limit) return '';
  if (!frame) return ';width:auto!important;max-width:100%;height:auto!important;max-height:' + limit + 'px!important';
  const align = nodeStyle(n, device)['align'];
  const margins = align === 'right' ? 'margin-left:auto' : align === 'left' ? 'margin-right:auto' : 'margin-inline:auto';
  return ';position:static!important;width:fit-content!important;max-width:100%;height:auto!important;aspect-ratio:auto!important;background:transparent;' + margins;
}
export function storySpacing(x: StoryNode, key: 'margin' | 'padding', axis: 'X' | 'Y'): number {
  const value = Number(x[key + axis] ?? x[key]) || 0;
  return key === 'margin' ? clamp(value, -100, 160) : Math.max(0, value);
}

export const STORY_TEXT_ALIGNMENT_CSS = `
  :is(.sb-node,.story-block)[style*="--sb-text-align:"] > .sb-rich,
  :is(.sb-node,.story-block)[style*="--sb-text-align:"] > .sb-rich :is(p,div,h1,h2,h3,h4,h5,h6,li,blockquote,[align],[style*="text-align"]) {
    text-align: var(--sb-text-align) !important;
  }
`;

/** Old `sbInline`: the block's style on the device (unescaped: it is bound as an attribute). */
export function storyInline(n: StoryNode, device: string): string {
  const x = nodeStyle(n, device), type = n['type'];
  let css = `margin:${storySpacing(x, 'margin', 'Y')}px ${storySpacing(x, 'margin', 'X')}px;padding:${storySpacing(x, 'padding', 'Y')}px ${storySpacing(x, 'padding', 'X')}px;`
    + (x['background'] ? 'background:' + x['background'] + ';' : '') + (x['color'] ? 'color:' + x['color'] + ';' : '')
    + (x['fontSize'] ? 'font-size:' + Number(x['fontSize']) + 'px;' : '') + (x['lineHeight'] ? '--sb-line-height:' + Number(x['lineHeight']) + ';' : '')
    + (['right', 'center', 'left', 'justify'].includes(x['align']) ? 'text-align:' + x['align'] + ';--sb-text-align:' + x['align'] + ';' : '');
  if (type === 'text') {
    if (['Arial', 'Heebo', 'Assistant'].includes(x['fontFamily'])) css += 'font-family:' + x['fontFamily'] + ';';
    if (['400', '500', '700'].includes(String(x['fontWeight']))) css += 'font-weight:' + x['fontWeight'] + ';';
  }
  if (type === 'image') css += `--sb-image-vpos:${clamp(Number(x['imageVerticalPosition'] ?? 50), 0, 100)};`;
  if (type === 'container') css += `border:${clamp(Number(x['borderWidth']) || 0, 0, 20)}px solid ${/^#[0-9a-fA-F]{6}$/.test(x['borderColor'] || '') ? x['borderColor'] : '#d4ded9'};border-radius:${clamp(Number(x['borderRadius']) || 0, 0, 80)}px;`;
  return css;
}
export const storyRich = (n: StoryNode): boolean => typeof n['value'] === 'string' && n['value'].startsWith('<');

export function storyLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password && !url.port ? value : null;
  } catch {
    return null;
  }
}
