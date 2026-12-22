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
        return sourceImageSize(child, device)?.side === true || (size > 0 && size <= 64);
      });
      if (index >= 0 && children[1 - index]['type'] === 'text') {
        const width = sourceImageSize(children[index], device)?.width;
        const small = typeof width === 'number' && width > 0 && width <= 10000
          ? 'minmax(0,min(40%,' + width + 'px))' : 'minmax(0,max-content)';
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

function sourceImageSize(n: StoryNode, device: string): StoryNode | undefined {
  const source = n['historicalImageSize'];
  const current = nodeStyle(n, device);
  const previous = source?.previous?.[device];
  if (n['imageFit'] !== 'contain' || !previous || current['height'] !== previous.height ||
      (current['align'] ?? null) !== previous.align) return undefined;
  return source;
}

export function storyImageSizing(n: StoryNode, device: string, frame: boolean): string {
  const source = sourceImageSize(n, device);
  const settings = nodeStyle(n, device);
  const validSize = (value: unknown): value is number => typeof value === 'number' && value > 0 && value <= 10000;
  const fallback = device === 'mobile' ? 180 : 260;
  const width = validSize(source?.width) ? source.width : source?.support ? fallback : null;
  const height = storyImageLimit(n, device) || (validSize(source?.height) ? source.height : source?.support ? 320 : 0);
  if (!height && !source) return '';
  if (!frame) {
    const maxWidth = width ? 'min(100%,' + width + 'px)' : '100%';
    return ';width:auto!important;max-width:' + maxWidth + (source ? '!important' : '') + ';height:auto!important' +
      (height ? ';max-height:' + height + 'px!important' : '');
  }
  const align = settings['align'] ?? source?.align;
  const margins = align === 'right' ? 'margin-left:auto' : align === 'left' ? 'margin-right:auto' : 'margin-inline:auto';
  const maxWidth = width ? 'min(100%,' + width + 'px)' : '100%';
  return ';position:static!important;width:fit-content!important;max-width:' + maxWidth +
    (source ? '!important' : '') + ';height:auto!important;aspect-ratio:auto!important;background:transparent;' + margins;
}
/** Old `sbInline`: the block's style on the device (unescaped: it is bound as an attribute). */
export function storyInline(n: StoryNode, device: string): string {
  const x = nodeStyle(n, device), type = n['type'];
  let css = `margin:${clamp(+x['margin'] || 0, -100, 160)}px;padding:${Math.max(0, +x['padding'] || 0)}px;`
    + (x['background'] ? 'background:' + x['background'] + ';' : '') + (x['color'] ? 'color:' + x['color'] + ';' : '')
    + (x['fontSize'] ? 'font-size:' + Number(x['fontSize']) + 'px;' : '') + (x['lineHeight'] ? '--sb-line-height:' + Number(x['lineHeight']) + ';' : '')
    + (x['align'] ? 'text-align:' + x['align'] + ';' : '');
  if (type === 'image') css += `--sb-image-vpos:${clamp(Number(x['imageVerticalPosition'] ?? 50), 0, 100)};`;
  if (type === 'container') css += `border:${clamp(Number(x['borderWidth']) || 0, 0, 20)}px solid ${/^#[0-9a-fA-F]{6}$/.test(x['borderColor'] || '') ? x['borderColor'] : '#d4ded9'};border-radius:${clamp(Number(x['borderRadius']) || 0, 0, 80)}px;`;
  return css;
}
// Normalize only at the rendering boundary. Never decode entities inside
// already formatted HTML, where they may represent intentional literal text.
const richTag = /<(?:p|br|div|span|h[1-6]|strong|em|u|s|mark|ul|ol|li|blockquote|a|b|i|strike|font|hr)(?=[\s/>])[^>]*>/i;
export function storyMarkup(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (richTag.test(value)) return value;
  let decoded = value;
  for (let pass = 0; pass < 2 && /&(?:amp;)?(?:lt|#60|#x3c);/i.test(decoded); pass++) {
    decoded = decoded.replace(/&(amp|lt|gt|quot|apos|#39|#60|#62|#x3c|#x3e);/gi, (_, key: string) =>
      ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'",'#60':'<','#62':'>','#x3c':'<','#x3e':'>'} as Record<string,string>)[key.toLowerCase()]);
    if (richTag.test(decoded)) return decoded;
  }
  return null;
}
export const storyRich = (n: StoryNode): boolean => storyMarkup(n['value']) !== null;

export function storyLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password && !url.port ? value : null;
  } catch {
    return null;
  }
}
