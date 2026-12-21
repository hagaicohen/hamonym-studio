export function amountInCents(amount: unknown): number | null {
  if (typeof amount !== 'string' && typeof amount !== 'number') return null;
  const match = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(amount));
  if (!match) return null;
  const cents = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? (match[1] ? -cents : cents) : null;
}

// Never combine currencies or treat missing amounts as zero.
export function summarize(rows: readonly { currency?: string | null; amount: unknown }[]) {
  const totals = new Map<string, number>();
  let incomplete = false;
  for (const { currency, amount } of rows) {
    const cents = amountInCents(amount);
    if (!currency || !/^[A-Z]{3}$/.test(currency) || cents === null) {
      incomplete = true;
      continue;
    }
    totals.set(currency, (totals.get(currency) ?? 0) + cents);
  }
  return { incomplete, totals: Array.from(totals, ([currency, cents]) => ({ currency, cents })) };
}

export function paidDonations<T extends { id: string; status: string }>(rows: readonly T[]): T[] {
  const paid = new Map<string, T>();
  for (const row of rows) {
    if (row?.status === 'paid' && row.id && !paid.has(row.id)) paid.set(row.id, row);
  }
  return [...paid.values()];
}

export function activeMonthlySummary(rows: readonly { status: string; currency?: string | null; amount: unknown }[]) {
  return summarize(rows.filter(row => row.status === 'active'));
}
