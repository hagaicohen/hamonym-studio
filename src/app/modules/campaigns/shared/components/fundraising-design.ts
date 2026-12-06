export type StatsDevice = 'desktop' | 'mobile';
export type StatsDesign = {
  balanced?: boolean;
  meter: 'horizontal' | 'circular' | 'none';
  meterPosition: 'above' | 'below' | 'side';
  percentPosition: 'meter' | 'metric' | 'hidden';
  metricLayout: 'horizontal' | 'vertical';
  metricOrder: 'donors-days-percent' | 'donors-percent-days' | 'days-donors-percent' | 'days-percent-donors' | 'percent-donors-days' | 'percent-days-donors';
  icons: boolean;
  iconPosition: 'before' | 'above' | 'after';
  tiles: boolean;
  animated: boolean;
  align: 'start' | 'center' | 'end';
  padding: number;
  gap: number;
  meterSize: number;
  amountSize: number;
  metricSize: number;
  tileRadius: number;
  radius: number;
  opacity: number;
  borderEnabled: boolean;
  borderWidth: number;
  bold: boolean;
  shadow: boolean;
  glass: boolean;
  bg?: string | null;
  accent?: string | null;
  text?: string | null;
  tileBg?: string | null;
  tileText?: string | null;
  border?: string | null;
};

export const STATS_VISIBILITY = ['showRaised', 'showGoal', 'showDonors', 'showDays', 'showProgress'] as const;
export type StatsVisibilityKey = typeof STATS_VISIBILITY[number];

export function isStatsVisibilityKey(key: string): key is StatsVisibilityKey {
  return STATS_VISIBILITY.some(visibility => visibility === key);
}

type StatsSettings = Partial<StatsDesign> & { visibility?: Partial<Record<StatsVisibilityKey, boolean>> };
export interface StatsPresentation {
  shared?: StatsSettings;
  desktop?: StatsSettings;
  mobile?: StatsSettings;
}

export function hasStatsPresentation(stats: Record<string, unknown>, device: StatsDevice): boolean {
  const presentation = stats['presentation'] as StatsPresentation | undefined;
  return !!(presentation?.shared || presentation?.[device]);
}

export function resolveStatsVisibility(stats: Record<string, unknown>, device: StatsDevice): Record<string, unknown> {
  const presentation = stats['presentation'] as StatsPresentation | undefined;
  const visibility = presentation?.[device]?.visibility;
  if (!visibility) return stats;
  return { ...stats, ...Object.fromEntries(STATS_VISIBILITY.map(key => [key, stats[key] !== false && visibility[key] !== false])) };
}

const defaults: StatsDesign = {
  meter: 'horizontal', meterPosition: 'below', percentPosition: 'meter',
  metricLayout: 'horizontal', metricOrder: 'donors-days-percent', icons: false, iconPosition: 'before',
  tiles: false, animated: false, align: 'start', padding: 16, gap: 8,
  meterSize: 7, amountSize: 32, metricSize: 12, tileRadius: 8, radius: 14,
  opacity: 100, borderEnabled: true, borderWidth: 1, bold: true, shadow: false, glass: false,
};

export const BALANCED_STATS_PRESET = 'balanced';

export const STATS_PRESETS = [
  { id: BALANCED_STATS_PRESET, label: 'מדדים מאוזנים', symbol: '▤', settings: { icons: true, metricLayout: 'vertical', animated: true, padding: 16, gap: 8, amountSize: 32, metricSize: 24, shadow: false, glass: false } },
  { id: 'classic', label: 'קלאסית מונפשת', symbol: '▤', settings: { animated: true } },
  { id: 'dashboard', label: 'לוח מחוונים', symbol: '◉', settings: { meter: 'circular', meterPosition: 'side' } },
  { id: 'icons', label: 'אייקונים ופס התקדמות', symbol: '▦', settings: { icons: true, tiles: true } },
  { id: 'text', label: 'טקסט מינימליסטי', symbol: '≡', settings: { meter: 'none', percentPosition: 'metric' } },
  { id: 'ringTiles', label: 'טבעת ואריחי אייקונים', symbol: '◉', settings: { meter: 'circular', meterPosition: 'above', icons: true, tiles: true } },
  { id: 'cleanIcons', label: 'אייקונים ללא אריחים', symbol: '◇', settings: { icons: true } },
  { id: 'vertical', label: 'טבעת ומדדים אנכיים', symbol: '◉', settings: { meter: 'circular', meterPosition: 'side', icons: true, metricLayout: 'vertical' } },
  { id: 'topBar', label: 'פס עליון ואריחי מדדים', symbol: '▦', settings: { meterPosition: 'above', tiles: true, percentPosition: 'metric' } },
] as const;

export function statsPreset(id: string): Partial<StatsDesign> {
  return { meter: defaults.meter, meterPosition: defaults.meterPosition,
    percentPosition: defaults.percentPosition, metricLayout: defaults.metricLayout,
    metricOrder: defaults.metricOrder, icons: defaults.icons, tiles: defaults.tiles,
    ...(STATS_PRESETS.find(preset => preset.id === id)?.settings ?? {}) };
}

export function resolveStatsDesign(stats: Record<string, unknown>, device: StatsDevice, savedCard?: Record<string, unknown>): StatsDesign {
  const card = device === 'desktop' && (savedCard?.['enabled'] || savedCard?.['sidebarStyled']) ? savedCard : undefined;
  const presentation = stats['presentation'] as StatsPresentation | undefined;
  const appearance = stats[device + 'Appearance'];
  const legacyAnimation = appearance === 'animated' || (appearance === 'meter' && stats[device + 'Animate'] !== false);
  const text = card?.['preset'] === 'text' || card?.['preset'] === 'icons';
  const legacy: Partial<StatsDesign> = card ? {
    meter: text ? 'none' : card['meter'] === 'circular' || (card['meter'] == null && card['preset'] === 'dashboard') ? 'circular' : 'horizontal',
    percentPosition: text ? 'metric' : 'meter',
    icons: card['preset'] === 'icons' || card['textIcons'] === true,
    tiles: card['preset'] === 'icons',
    ...Object.fromEntries(['bg', 'text', 'accent', 'tileBg', 'tileText', 'border', 'radius', 'bold', 'opacity', 'glass', 'shadow']
      .filter(key => card[key] != null).map(key => [key, card[key]])),
    borderEnabled: card['borderEnabled'] === true,
    borderWidth: Number(card['borderWidth'] ?? 1),
  } : {};
  const selections = stats['presetSelections'] as Partial<Record<keyof StatsPresentation, string>> | undefined;
  const selected = selections?.[device] ?? selections?.shared;
  const balanced = selected === BALANCED_STATS_PRESET;
  const settings = { ...defaults, ...legacy, animated: legacyAnimation, ...(balanced ? statsPreset(BALANCED_STATS_PRESET) : {}), ...presentation?.shared, ...presentation?.[device] };
  if (!balanced) return settings;
  return { ...settings, balanced,
    amountSize: device === 'mobile' ? presentation?.mobile?.amountSize ?? (settings.amountSize === 32 ? 28 : settings.amountSize) : settings.amountSize,
    metricSize: device === 'mobile' ? presentation?.mobile?.metricSize ?? (settings.metricSize === 24 ? 22 : settings.metricSize) : settings.metricSize,
  };
}

export function orderStatsMetrics<T extends { id: string }>(metrics: T[], design: StatsDesign): T[] {
  const order = design.metricOrder.split('-');
  return [...metrics].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

export function statsProgressVisible(stats: Record<string, unknown>, goal: number): boolean {
  return Number.isFinite(goal) && goal > 0 && stats['showProgress'] !== false &&
    stats['showRaised'] !== false && stats['showGoal'] !== false;
}
