import { paymentYear } from './giving-draft';
import { amountInCents } from './giving-summary';

export interface Part { label: string; cents: number }
export function distribution(parts: Part[]) {
  const total = parts.reduce((sum, p) => sum + p.cents, 0);
  if (!Number.isSafeInteger(total) || total <= 0 || parts.some(p => p.cents < 0)) return null;
  let start = 0;
  const slices = parts.filter(p => p.cents > 0).map((part, index) => {
    const color = ['#266e62','#9575c8','#d39945','#5487ac','#829f65','#bb7082'][index % 6];
    const percent = 100 * part.cents / total;
    const stop = color + ' ' + start + '% ' + (start + percent) + '%';
    start += percent;
    return {...part, color, percent, stop};
  });
  return { total, slices, background: 'conic-gradient(' + slices.map(s => s.stop).join(',') + ')' };
}

interface Payment {
  completed_at: string | null;
  currency?: string;
  amount: unknown;
}

// The caller supplies the existing deduplicated, paid-only list.
// Current /my records have no verified category. Never infer it from a name or slug.
export function paymentCharts<T extends Payment>(rows: T[], currency: string, now: Date,
  category: (row: T) => string | null = () => null) {
  const groups = new Map<string, number>();
  const months = Array.from({length:6}, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    const key = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
    return {key, label: (date.getMonth() + 1) + '/' + String(date.getFullYear()).slice(-2), cents:0};
  });
  let classified = false;
  let incomplete = false;
  for (const row of rows) {
    if (!row.currency || !/^[A-Z]{3}$/.test(row.currency)) { incomplete = true; continue; }
    if (row.currency !== currency) continue;
    const year = paymentYear(row.completed_at);
    const cents = amountInCents(row.amount);
    if (!year || cents === null || cents < 0) { incomplete = true; continue; }
    const month = months.find(m => m.key === row.completed_at?.slice(0,7));
    if (month) month.cents += cents;
    if (year !== String(now.getFullYear())) continue;
    const label = category(row);
    if (label && cents) classified = true;
    const key = label || 'ללא סיווג חד־משמעי';
    groups.set(key, (groups.get(key) ?? 0) + cents);
  }
  const annual = distribution(Array.from(groups, ([label, cents]) => ({label,cents})));
  return { months, peak: Math.max(...months.map(m => m.cents)), annual, classified, incomplete };
}
