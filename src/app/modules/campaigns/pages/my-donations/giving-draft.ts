import { amountInCents } from './giving-summary';

// A scope identifies the owner of a draft, never the beneficiary or a permission grant.
export type GivingScope = { kind: 'personal'; userId: string } | { kind: 'organization'; organizationId: string };
export type TargetKind = 'category' | 'organization' | 'campaign';
export interface GivingTarget {
  kind: TargetKind;
  id: string;
  label: string;
  detail?: string;
  aliases?: string;
}

export function keyOf(target: GivingTarget): string {
  return target.kind + ':' + target.id;
}

export function paymentYear(date: string | null): string {
  return date && /^\d{4}-\d{2}-\d{2}/.test(date) && Number.isFinite(Date.parse(date)) ? date.slice(0, 4) : '';
}

export function draftCents(input: unknown): number | null {
  const cents = amountInCents(input);
  return cents !== null && cents >= 0 && cents <= 100_000_000 ? cents : null;
}

// Component lifetime only. No payment, storage or notification side effects.
export class GivingDraft {
  constructor(readonly owner: GivingScope) {}
  readonly preferences = new Map<string, GivingTarget>();
  readonly allocations = new Map<string, { target: GivingTarget; cents: number | null }>();
  budget: number | null = 0;
  includeExisting = false;

  toggle(target: GivingTarget) {
    const key = keyOf(target);
    if (!this.preferences.delete(key)) this.preferences.set(key, target);
  }

  add(target: GivingTarget) {
    const key = keyOf(target);
    if (!this.allocations.has(key)) this.allocations.set(key, {target, cents: 0});
  }

  balance(committed: number | null): number | null {
    if (this.budget === null || (this.includeExisting && committed === null)) return null;
    let left = this.budget - (this.includeExisting ? committed! : 0);
    for (const {cents} of this.allocations.values()) {
      if (cents === null) return null;
      left -= cents;
    }
    return left;
  }

  distribute(committed: number | null) {
    const count = this.allocations.size;
    if (!count || this.budget === null || (this.includeExisting && committed === null)) return;
    const sum = this.budget - (this.includeExisting ? committed! : 0);
    if (sum < 0) return;
    let remainder = sum % count;
    for (const row of this.allocations.values()) row.cents = Math.floor(sum / count) + (remainder-- > 0 ? 1 : 0);
  }
}
