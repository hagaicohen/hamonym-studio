import { STATS_VISIBILITY, StatsDesign, StatsPresentation } from '../../../shared/components/fundraising-design';
export type StatsPreviewSource = 'real' | 'demo';
export const STATS_DEMO_TOTAL = 186450;

export function previewStats(actual: Record<string, unknown>, source: StatsPreviewSource, raised = STATS_DEMO_TOTAL): Record<string, unknown> {
  const visibility = Object.fromEntries(STATS_VISIBILITY.map(key => [key, actual[key]]));
  const data = source === 'real'
    ? { raised: actual['raised'], goal: actual['goal'], donors: actual['donors'], days: actual['days'] }
    : { raised, goal: 250000, donors: 1248, days: 12 };
  return { ...visibility, ...data };
}

export function normalizeStatsHex(value: string): string | undefined {
  const trimmed = value.trim();
  return /^#?[\da-f]{6}$/i.test(trimmed) ? '#' + trimmed.replace(/^#/, '').toLowerCase() : undefined;
}

export function clearStatsColorOverride(
  presentation: StatsPresentation, scope: keyof StatsPresentation, key: keyof StatsDesign,
): void {
  const settings = presentation[scope];
  if (!settings) return;
  if (scope === 'shared') Object.assign(settings, { [key]: null });
  else delete settings[key];
}
