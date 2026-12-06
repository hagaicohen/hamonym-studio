import type { CardData } from './card-format';

export type RewardPlacement = 'sidebar' | 'body';
export interface RewardDisplay {
  style: 'auto' | 'top' | 'side' | 'gallery' | 'text';
  imageHeight: number;
  fit: 'contain' | 'cover';
  descriptionLines: number;
  bodyColumns: number;
}

export function rewardDisplay(cfg: CardData, placement: RewardPlacement, device: string): RewardDisplay {
  const saved = cfg['rewardDisplay']?.[placement];
  const legacyPosition = placement === 'body' ? cfg['presentation']?.[device]?.imagePosition : undefined;
  const legacyHeight = placement === 'body' ? cfg['cardSizing']?.[device]?.image ??
    (Number(cfg['rewardImageHeight']) !== 130 ? cfg['rewardImageHeight'] : undefined) : undefined;
  const style = saved?.styleExplicit === false ? undefined : saved?.style;
  const resolvedStyle = style === 'auto' || style === 'side' || style === 'gallery' || style === 'text' || style === 'top'
    ? style : legacyPosition === 'side' || legacyPosition === 'top' ? legacyPosition : 'auto';
  const imageHeight = bounded(saved?.imageHeight ?? legacyHeight, 96, 240, placement === 'sidebar' ? 136 : 160);
  return {
    style: resolvedStyle,
    imageHeight: resolvedStyle === 'gallery' ? Math.max(180, imageHeight) : imageHeight,
    fit: saved?.fit === 'cover' ? 'cover' : 'contain',
    descriptionLines: bounded(saved?.descriptionLines, 1, 4, 3),
    bodyColumns: bounded(saved?.bodyColumns, 1, 4, 3)
  };
}

function bounded(value: unknown, min: number, max: number, fallback: number): number {
  return value != null && value !== '' && Number.isFinite(Number(value))
    ? Math.max(min, Math.min(max, Math.round(Number(value)))) : fallback;
}

export function rewardCardLayout(style: RewardDisplay['style'], hasMedia: boolean, width: number, ratio: number) {
  if (!hasMedia || style === 'text') return 'text';
  const fitsBeside = width >= 290;
  if (fitsBeside && (style === 'side' || (style === 'auto' && ratio > 0 && ratio < .85))) return 'side';
  return style === 'gallery' ? 'gallery' : 'top';
}
