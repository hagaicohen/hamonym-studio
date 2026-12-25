import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable, firstValueFrom, map } from 'rxjs';
import { environment } from '../../../../environments/environment';

export interface Donor {
  ambassadorName?: string;
  name: string;
  amount: number;
  // The donation's own currency (2026-11); absent on older responses = ILS.
  currency?: 'ILS' | 'USD' | 'EUR';
  completedAt: Date;
  isAnonymous: boolean;
  isFirst: boolean;
  note?: string | null;
}

export interface TopDonor {
  name: string;
  total: number;
}

export type DonorPeriod = 'all' | 'today' | 'week';

export interface DonationToastItem {
  name: string;
  amount: number;
  currency?: 'ILS' | 'USD' | 'EUR';
  completedAt: Date;
  isAnonymous: boolean;
  note?: string | null;
}

export const DONATION_DEDICATION_MAX_LENGTH = 300;

export interface DonationPayload {
  termsAcceptance?: { version: string; accepted: true };
  campaignId: string;
  donor: {
    name:      string;
    email:     string;
    phone:     string;
    idNumber?:   string;
    address?:    string;
    postalCode?: string;
    // Public-display privacy only (2026-09-24) — donor identity/contact
    // info is still fully collected and stored either way; this never
    // removes anything CardCom or receipts need. Already wired end-to-end
    // on the backend (donations.is_anonymous) before this — the checkout
    // just didn't expose it as a donor choice until now.
    isAnonymous?: boolean;
  };
  amount:  number;
  // Optional dedication/message text (2026-09-24) — reuses the existing
  // donations.note column (previously write-only, admin manual-entry
  // only). Not shown anywhere in the entity dashboard yet.
  note?: string;
  // Cardcom line items — title + price drive pricing; id is optional (absent
  // for registration-option lines, which have no Offering) and is only used
  // to attribute a paid donation to an Offering for the "X מתוך Y" purchase
  // count (see hamonym-backend migrations/024_registration_orders.sql for the
  // Registration Order/Participant side).
  rewards: Array<{ id?: string; title: string; minimumAmount: number }>;
  // 2.4 — Multi-Participant Registration: one entry per registered person
  // (a Registration Order can have 1+ Participants). Separate from `rewards`
  // (which drives pricing/Cardcom line items) — this is "who's registered",
  // not "what's being charged". registrationOptionId is validated and
  // re-priced server-side against registration_options — see DECISIONS.md
  // (2026-07-15, 2026-07-16).
  participants?: Array<{ name: string; registrationOptionId?: string; shirtSize?: string }>;
  utmParams?: Record<string, string>;
  // Monthly donation intent — signals the backend to create a Cardcom
  // recurring instruction alongside this first charge. Absent/false = the
  // existing one-time flow, unchanged.
  recurring?: boolean;
  // Charged currency (2026-11). Absent = ILS, exactly as before; the server
  // refuses one it doesn't support or hasn't enabled.
  currency?: 'ILS' | 'USD' | 'EUR';
  // Donor's own choice of how many monthly charges they want (2026-09-24) —
  // a donation-level choice, made on the donation page itself before
  // checkout ever opens (MinimalDonationPageComponent). No credit-limit
  // hold either way — CardCom bills each cycle on its own schedule
  // (TotalNumOfBills is a charge-count instruction, not an authorization).
  installments?: number;
  // Attribution to the ambassador page/action the donor entered checkout
  // through (2026-09-22) — source metadata, not donor identity; absent for
  // every donation that didn't go through an ambassador context. The
  // backend independently re-verifies this against campaign_ambassadors
  // before ever persisting it — never trusted as-is.
  ambassadorId?: string;
  // Embedded OpenFields spike (2026-09-24) — opt-in flag requesting the
  // additional `lowProfileId` field on the response (see DonationResult).
  // Isolated: nothing in the real checkout sends this yet. Never changes
  // the existing redirect flow's own response shape when absent/false.
  embedded?: boolean;
  cartHasRecurring?: boolean;
  paymentMethod?: 'card' | 'bit' | 'paypal' | 'apple_pay' | 'google_pay';
}

export interface DonationResult {
  paymentMethod?: DonationPayload['paymentMethod'];
  redirect?: boolean;
  paymentMethods?: string[];
  url:        string;
  donationId: string;
  // Only present when the request set `embedded: true` — see
  // donations.service.js#createDonation's own doc comment for exactly why
  // this is the ONLY field returned for embedded mode (no terminal number,
  // no API name, no credentials — verified unnecessary against the
  // existing OpenFields protocol).
  lowProfileId?: string;
}

export interface Receipt {
  id: string;
  receipt_number: string;
  amount: string | number;
  donor_name: string;
  donor_email: string;
  issued_at: string;
  campaign_title: string;
  entity_name: string;
  entity_logo: string | null;
  legal_name: string | null;
  note?: string | null;
}

// Checkout V2 OpenFields payment-verification polling (2026-09-27) — the
// same public, unauthenticated endpoint DonationSuccessComponent already
// uses (GET /api/donations/public/:id). status is the backend-authoritative
// value (only ever written by payment.handler.js's webhook/GetLpResult
// pipeline) — never HandleSubmit's own client-side signal.
export interface DonationStatusResult {
  canReturn?: boolean;
  campaign_id?: string;
  verified_payment_method?: string | null;
  id: string;
  status: 'pending' | 'paid' | 'failed' | string;
  receipt_id: string | null;
}

export interface MyDonation {
  id: string;
  amount: string | number;
  currency?: 'ILS' | 'USD' | 'EUR';
  completed_at: string | null;
  status: string;
  created_at: string;
  is_anonymous: boolean;
  campaign_title: string;
  campaign_slug: string;
  cover_image_url: string | null;
  entity_name: string;
  entity_logo: string | null;
  receipt_id: string | null;
  note?: string | null;
}

@Injectable({ providedIn: 'root' })
export class DonationService {
  private http   = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/api/donations`;

  create(payload: DonationPayload): Observable<DonationResult> {
    const token = localStorage.getItem('token');
    return this.http.post<DonationResult>(this.apiUrl, payload, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  }

  checkReservation(payload: DonationPayload) {
    const token = localStorage.getItem('token');
    return this.http.post<{retryAllowed:boolean}>(this.apiUrl + '/check-attempt', payload, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  }

  pendingId(campaignId: string): string | null {
    return localStorage.getItem(this.pendingPaymentKey(campaignId));
  }

  getDonors(slug: string, period: DonorPeriod = 'all'): Observable<{ donors: Donor[]; topDonors: TopDonor[] }> {
    return this.http.get<{ donors: any[]; topDonors: any[] }>(`${this.apiUrl}/campaign/${slug}/donors`, {
      params: new HttpParams().set('period', period),
    }).pipe(map(r => ({
      donors: (r.donors ?? []).map((d: any) => ({
        name: d.is_anonymous ? 'תורם אנונימי' : d.name,
        amount: d.amount,
        currency: d.currency || 'ILS',
        completedAt: new Date(d.completed_at),
        isAnonymous: d.is_anonymous,
        isFirst: d.is_first,
        note: d.is_anonymous ? null : d.note,
        ambassadorName: d.is_anonymous ? undefined : d.ambassador_name || undefined,
      })),
      topDonors: (r.topDonors ?? []).map((t: any) => ({ name: t.name, total: t.total })),
    })));
  }

  getLive(slug: string, since: string): Observable<DonationToastItem[]> {
    return this.http.get<{ donations: any[] }>(`${this.apiUrl}/campaign/${slug}/live`, {
      params: new HttpParams().set('since', since),
    }).pipe(map(r => (r.donations ?? []).map((d: any) => ({
      name: d.is_anonymous ? 'תורם אנונימי' : d.name,
      amount: parseFloat(d.amount),
      currency: d.currency || 'ILS',
      completedAt: new Date(d.completed_at),
      isAnonymous: d.is_anonymous,
      note: d.is_anonymous ? null : d.note,
    }))));
  }

  getRewardCounts(slug: string): Observable<Record<string, number>> {
    return this.http.get<{ counts: Record<string, number> }>(`${this.apiUrl}/campaign/${slug}/reward-counts`)
      .pipe(map(r => r.counts ?? {}));
  }

  // Keep only the donation ID. Reloading or reopening checkout must not
  // turn a submitted payment with an unknown result into a new payment.
  private pendingPaymentKey(campaignId: string): string {
    return 'hamonym:pending-payment:' + campaignId;
  }

  beginPayment(campaignId: string, donationId: string): boolean {
    const key = this.pendingPaymentKey(campaignId);
    try {
      if (localStorage.getItem(key)) return false;
      if (sessionStorage.getItem('checkout-prepared:' + campaignId) === donationId) {
        sessionStorage.removeItem('checkout-prepared:' + campaignId);
      }
      localStorage.setItem(key, donationId);
      return true;
    } catch {
      return false;
    }
  }

  rememberMethod(result: DonationResult): void {
    try {
      if (result.paymentMethod) sessionStorage.setItem('donation-choice:' + result.donationId, result.paymentMethod);
    } catch { /* Optional artwork must never interrupt payment. */ }
  }

  pendingMethod(id: string): string | null {
    try { return sessionStorage.getItem('donation-choice:' + id); } catch { return null; }
  }

  redirectToCardcom(campaignId: string, result: DonationResult, entries: string[] = [], resume = false): void {
    const url = new URL(result.url);
    if (!result.donationId || url.protocol !== 'https:' || url.port || url.username || url.password ||
        !['secure.cardcom.solutions', 'secure.cardcom.co.il'].includes(url.hostname)) {
      throw new Error('לא התקבלה כתובת תשלום תקינה.');
    }
    if (resume ? this.pendingId(campaignId) !== result.donationId : !this.beginPayment(campaignId, result.donationId)) throw new Error('קיים תשלום הממתין לאישור.');
    try {
      if (entries.length) sessionStorage.setItem('paid-selection:' + result.donationId, JSON.stringify(entries));
      this.rememberMethod(result);
      window.location.assign(url.href);
    } catch (error) {
      this.clearPayment(campaignId, result.donationId);
      throw error;
    }
  }

  confirmRedirect(campaignId: string, donationId: string): void {
    try {
      if (localStorage.getItem(this.pendingPaymentKey(campaignId)) !== donationId) return;
      const selection = 'paid-selection:' + donationId;
      const paid = new Set<string>(JSON.parse(sessionStorage.getItem(selection) || '[]'));
      const key = 'hamonym-public-cart:' + campaignId;
      if (paid.size) {
        const cart = JSON.parse(sessionStorage.getItem(key) || '[]');
        sessionStorage.setItem(key, JSON.stringify(cart.filter((item: {uid:string}) => !paid.has(item.uid))));
      }
      sessionStorage.removeItem(selection);
    } catch {
      // Missing browser storage cannot change the verified payment status.
    } finally { this.clearPayment(campaignId, donationId); }
  }

  clearPayment(campaignId: string, donationId: string): void {
    const key = this.pendingPaymentKey(campaignId);
    try {
      sessionStorage.removeItem('checkout-return:' + donationId);
      if (sessionStorage.getItem('checkout-prepared:' + campaignId) === donationId) {
        sessionStorage.removeItem('checkout-prepared:' + campaignId);
      }
      if (localStorage.getItem(key) === donationId) {
        localStorage.removeItem(key);
        sessionStorage.removeItem('paid-selection:' + donationId);
        sessionStorage.removeItem('donation-choice:' + donationId);
      }
    } catch {
      // Storage can become unavailable while payment confirmation is running.
    }
  }

  async checkAttempt(campaignId: string, id: string): Promise<DonationStatusResult> {
    const result = await firstValueFrom(this.getStatus(id));
    if (result.id !== id || result.campaign_id !== campaignId) throw new Error('לא ניתן לאמת את ניסיון התשלום.');
    if (result.status !== 'pending') return result;
    const checked = await firstValueFrom(this.http.post<DonationStatusResult>(
      this.apiUrl + '/public/' + encodeURIComponent(id) + '/recheck', {campaignId}));
    if (checked.id !== id || checked.campaign_id !== campaignId) throw new Error('לא ניתן לאמת את ניסיון התשלום.');
    return checked;
  }

  async previousPayment(campaignId: string): Promise<'pending' | 'paid' | null> {
    try {
      const id = localStorage.getItem(this.pendingPaymentKey(campaignId));
      if (!id) return null;
      const result = await this.checkAttempt(campaignId, id);
      if (localStorage.getItem(this.pendingPaymentKey(campaignId)) !== id) return 'pending';
      if (result.status === 'paid' || result.status === 'failed') {
        if (result.status === 'paid') this.confirmRedirect(campaignId, id);
        else this.clearPayment(campaignId, id);
        return result.status === 'paid' ? 'paid' : null;
      }
    } catch {
      // A failed status lookup does not establish that no money moved.
    }
    return 'pending';
  }

  getStatus(id: string): Observable<DonationStatusResult> {
    return this.http.get<DonationStatusResult>(`${this.apiUrl}/public/${encodeURIComponent(id)}`);
  }

  getReceipt(id: string): Observable<Receipt> {
    return this.http.get<Receipt>(`${this.apiUrl}/receipt/${id}`);
  }

  getOfficialReceiptAvailability(id: string): Observable<boolean> {
    const headers = new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('token')}` });
    return this.http.get<{ available: boolean }>(`${this.apiUrl}/receipt/${encodeURIComponent(id)}`, { headers })
      .pipe(map(receipt => receipt.available === true));
  }

  getOfficialReceiptPdf(id: string): Observable<Blob> {
    const headers = new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('token')}` });
    return this.http.get(`${this.apiUrl}/receipt/${encodeURIComponent(id)}/pdf`, {
      headers,
      responseType: 'blob',
    });
  }

  saveOfficialReceiptPdf(blob: Blob): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'receipt.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  getMyDonations(): Observable<MyDonation[]> {
    const headers = new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('token')}` });
    return this.http.get<{ donations: MyDonation[] }>(`${this.apiUrl}/my`, { headers })
      .pipe(map(r => r.donations ?? []));
  }
}
