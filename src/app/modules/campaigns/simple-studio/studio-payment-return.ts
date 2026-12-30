import type { CartEntry } from './vendor-v462/cart/cart.types';
import type { DonationPayload } from '../services/donation.service';

// Same-tab recovery only. Never persist card fields, consent or a payment URL.
export interface DrawerReturn {
  id: string;
  entries: string[];
  resumeTicket?: string;
  selection?: string;
  donor: Pick<DonationPayload['donor'], 'name' | 'email' | 'phone' | 'isAnonymous'>;
  note?: string;
}

// A changed quantity, reward, group or ambassador must not be shown as the original order.
export function paymentSelection(items: CartEntry[]): string {
  return JSON.stringify(items.map(x => [x.uid, x.kind, x.businessId, x.qty, x.price, x.ambassadorId, x.isAnonymous, x.recurring, x.months]));
}

const key = (campaign: string) => 'hamonym-drawer-return:' + campaign;

export function saveDrawerReturn(campaign: string, attempt: DrawerReturn): void {
  const { name, email, phone, isAnonymous } = attempt.donor;
  try {
    sessionStorage.setItem(key(campaign), JSON.stringify({
      ...attempt, donor: { name, email, phone, isAnonymous }, expires: Date.now() + 30 * 60_000,
    }));
  } catch { /* Storage may be disabled. The current drawer still retains its form. */ }
}

export function drawerReturn(campaign: string): DrawerReturn | undefined {
  try {
    const record = JSON.parse(sessionStorage.getItem(key(campaign)) || 'null');
    if (!record) return;
    if (typeof record.id === 'string' && record.id &&
        Array.isArray(record.entries) && record.entries.length && record.donor) {
      if (record.expires > Date.now()) return record;
      // Expiring contact details must never unlock an unresolved payment.
      const pending = { id: record.id, entries: record.entries, resumeTicket: record.resumeTicket, selection: record.selection, donor: { name: '', email: '', phone: '' } };
      if (record.expires) {
        try { sessionStorage.setItem(key(campaign), JSON.stringify(pending)); }
        catch { /* Keep the attempt locked even if storage is read-only. */ }
      }
      return pending;
    }
    sessionStorage.removeItem(key(campaign));
  } catch { /* A missing record cannot establish a payment outcome. */ }
  return;
}

export function clearDrawerReturn(campaign: string, id: string): void {
  try {
    if (drawerReturn(campaign)?.id === id) sessionStorage.removeItem(key(campaign));
  } catch { /* Optional browser storage. */ }
}
