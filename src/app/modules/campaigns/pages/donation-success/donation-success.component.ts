import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Meta, Title } from '@angular/platform-browser';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { AppLoaderService } from '../../../../core/services/app-loader.service';
import { AnalyticsService } from '../../../../core/services/analytics.service';
import { DonationService } from '../../services/donation.service';


import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { formatMoney } from '../../utils/donation-currency';
import { PaymentMarkComponent } from '../../shared/payment-marks.component';
interface DonationResult {
  verified_payment_method?: string | null;
  id:             string;
  amount:         number;
  currency?:      'ILS' | 'USD' | 'EUR';
  created_at:     string;
  status:         string;
  donor_name:     string | null;
  has_account:    boolean;
  campaign_id:    string;
  campaign_title: string;
  campaign_slug:  string;
  cover_image_url: string | null;
  entity_name:    string;
  entity_logo:    string | null;
  entity_ga_measurement_id: string | null;
  receipt_id:     string | null;
}

@Component({
  selector: 'app-donation-success',
  standalone: true,
  imports: [PaymentMarkComponent, HmIconComponent, CommonModule, RouterModule],
  templateUrl: './donation-success.component.html',
  styleUrls: ['./donation-success.component.css'],
})
export class DonationSuccessComponent implements OnInit, OnDestroy {
  private route  = inject(ActivatedRoute);
  private router = inject(Router);
  private meta   = inject(Meta);
  private title  = inject(Title);
  private http   = inject(HttpClient);
  private loader = inject(AppLoaderService);
  private analytics = inject(AnalyticsService);
  private donationService = inject(DonationService);

  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private startedAt = Date.now();
  private nextVerification = 0;
  delayed = false;
  unavailable = false;

  slug       = '';
  ref        = '';
  pendingMethod: string | null = null;
  amount     = 0;
  // The charged currency (server value once loaded; the redirect's own
  // ?currency= until then). Absent = ILS.
  currency   = 'ILS';
  donation: DonationResult | null = null;

  linkCopied = false;

  ngOnInit(): void {
    // Checkout V2 Step 3 (2026-09-26) — CardCom's own hosted checkout runs
    // inside an <iframe>; its SuccessRedirectUrl chain (CardCom → our own
    // /api/donations/return → here) ends up loading this same page INSIDE
    // that iframe once the redirect lands back on our own origin. Rendering
    // the full success page inside a small payment iframe would look
    // broken, so instead: signal the parent window (which already knows
    // its own donationId/amount — this carries no data of its own) and
    // stop here. window.top !== window.self is the standard "am I framed"
    // check; window.parent.postMessage is only reachable once same-origin,
    // which this page always is by the time CardCom's redirect chain
    // reaches it. Purely a navigation signal — the webhook remains the
    // only thing that ever writes donations.status='paid' (see
    // handleReturn's own doc comment in donations.service.js).
    if (window.top !== window.self) {
      window.parent.postMessage({ source: 'hamonym-donation-return', status: 'success' }, window.location.origin);
      return;
    }

    // Prevent indexing
    this.meta.addTag({ name: 'robots', content: 'noindex,nofollow' });

    this.slug   = this.route.snapshot.paramMap.get('slug') || '';
    this.ref    = this.route.snapshot.queryParamMap.get('ref')    || '';
    this.title.setTitle('אימות התרומה | המונים');
    this.loader.hide();
    if (!this.ref) { this.unavailable = true; return; }
    this.pendingMethod = this.donationService.pendingMethod(this.ref);
    void this.refresh();
  }

  private async refresh(): Promise<void> {
    const read = () => firstValueFrom(this.http.get<DonationResult>(
      environment.apiUrl + '/api/donations/public/' + encodeURIComponent(this.ref)
    ).pipe(timeout(12000)));
    try {
      let d = await read();
      if (this.stopped) return;
      if (d.id !== this.ref) { this.unavailable = true; return; }
      this.donation = d;
      this.slug = d.campaign_slug;
      if (d.status === 'pending' && Date.now() >= this.nextVerification) {
        this.nextVerification = Date.now() + (this.delayed ? 60000 : 12000);
        const status = await this.donationService.checkAttempt(d.campaign_id, d.id);
        if (this.stopped) return;
        if (status.status !== 'pending') d = await read();
      }
      if (this.stopped || d.id !== this.ref) return;
      this.donation = d;
      this.amount = Number(d.amount);
      this.currency = d.currency || 'ILS';
      if (d.status === 'paid') return this.onPaid(d);
      if (d.status === 'failed') {
        this.title.setTitle('התשלום לא הושלם | המונים');
        return this.donationService.clearPayment(d.campaign_id, d.id);
      }
    } catch (error: any) {
      if (error?.status === 404 && !this.donation) { this.unavailable = true; return; }
    }
    if (this.stopped) return;
    this.delayed = Date.now() - this.startedAt >= 25000;
    this.timer = setTimeout(() => void this.refresh(), this.delayed ? 15000 : 3000);
  }

  private onPaid(d: DonationResult): void {
    if (d.id !== this.ref || d.status !== 'paid') return;
    this.title.setTitle(`תודה על תרומתך — ${d.campaign_title}`);
    this.donationService.confirmRedirect(d.campaign_id, d.id);
    this.analytics.init(d.entity_ga_measurement_id);
    this.analytics.trackEvent('donation_completed', {
      value: this.amount, currency: this.currency, campaign_name: d.campaign_title,
      campaign_id: d.campaign_id, transaction_id: d.id,
    });
  }

  ngOnDestroy(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  get formattedAmount(): string {
    return formatMoney(this.amount, this.currency);
  }

  get formattedDate(): string {
    const iso = this.donation?.created_at ?? new Date().toISOString();
    const [y, m, d] = iso.slice(0, 10).split('-');
    const t = new Date(iso);
    const hh = String(t.getHours()).padStart(2, '0');
    const mm = String(t.getMinutes()).padStart(2, '0');
    return `${d}/${m}/${y} ${hh}:${mm}`;
  }

  get campaignTitle(): string {
    return this.donation?.campaign_title || '';
  }

  get campaignUrl(): string {
    return `${window.location.origin}/campaigns/${this.slug}/view`;
  }

  get receiptUrl(): string | null {
    return this.donation?.receipt_id ? `/receipts/${this.donation.receipt_id}` : null;
  }

  // Don't pitch account creation if the donor is already logged in, or this
  // donation is already linked to an account (e.g. they were logged in when
  // they donated, or a matching account already existed). has_account is a
  // boolean the backend computes from donor_user_id -- this public,
  // unauthenticated endpoint must never return the internal id itself
  // (2026-09-10, Launch Closure).
  get showCreateAccountPrompt(): boolean {
    return !localStorage.getItem('token') && !this.donation?.has_account;
  }

  // Email is deliberately NOT pre-filled here (2026-09-10, Launch Closure)
  // -- doing so would require the public success response to expose the
  // donor's email indefinitely to anyone holding the URL, not just the
  // donor themselves right after paying. The donor types it once on the
  // registration form instead; donor_name alone isn't sensitive the same
  // way and is already shown in plaintext elsewhere on this same page.
  get createAccountQueryParams(): Record<string, string> {
    const params: Record<string, string> = { returnUrl: '/my-donations' };
    if (this.donation?.donor_name) params['name'] = this.donation.donor_name;
    return params;
  }

  shareWhatsApp(): void {
    const text = encodeURIComponent(`תמכתי ב-${this.campaignTitle}! הצטרפו גם אתם: ${this.campaignUrl}`);
    window.open(`https://wa.me/?text=${text}`, '_blank');
  }

  shareFacebook(): void {
    const url = encodeURIComponent(this.campaignUrl);
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${url}`, '_blank');
  }

  copyLink(): void {
    navigator.clipboard.writeText(this.campaignUrl).then(() => {
      this.linkCopied = true;
      setTimeout(() => this.linkCopied = false, 2000);
    });
  }

  backToCampaign(): void {
    this.router.navigate(['/campaigns', this.slug, 'view'], {
      queryParams: { a: this.route.snapshot.queryParamMap.get('a'), since: new Date(Date.now() - 10 * 60_000).toISOString() },
    });
  }
}
