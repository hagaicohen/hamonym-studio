import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Meta, Title } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { AppLoaderService } from '../../../../core/services/app-loader.service';
import { AnalyticsService } from '../../../../core/services/analytics.service';
import { DonationService, DonationStatusResult } from '../../services/donation.service';
import { paymentConfirmation } from '../../shared/components/checkout-v2/payment-confirmation';
import { clearDrawerReturn, drawerReturn } from '../../simple-studio/studio-payment-return';
import { DonationResultComponent } from './donation-result.component';

@Component({
  selector: 'app-donation-success',
  standalone: true,
  imports: [DonationResultComponent],
  templateUrl: './donation-success.component.html',
  styleUrls: ['./donation-success.component.css'],
})
export class DonationSuccessComponent implements OnInit, OnDestroy {
  private route  = inject(ActivatedRoute);
  private router = inject(Router);
  private meta   = inject(Meta);
  private title  = inject(Title);
  private loader = inject(AppLoaderService);
  private analytics = inject(AnalyticsService);
  private donationService = inject(DonationService);

  private confirmation?: Subscription;
  delayed = false;
  unavailable = false;
  cancelled = false;
  slug = '';
  ref = '';
  pendingMethod: string | null = null;
  donation: DonationStatusResult | null = null;

  ngOnInit(): void {
    this.cancelled = this.route.snapshot.queryParamMap.get('return') === 'cancelled';
    // A navigation hint only. The parent verifies its own donation ID.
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
    this.confirmation = paymentConfirmation(this.donationService, this.ref).subscribe(update => {
      this.unavailable = !!update.unavailable;
      this.delayed = update.state === 'uncertain';
      const d = update.result ?? update.snapshot;
      if (!d || d.id !== this.ref || !d.campaign_id) return;
      this.donation = d;
      this.slug = d.campaign_slug || this.slug;
      const fromDrawer = drawerReturn(d.campaign_id)?.id === d.id;
      if (d.status === 'paid') {
        if (fromDrawer) clearDrawerReturn(d.campaign_id, d.id);
        this.title.setTitle('תודה על תרומתך — ' + d.campaign_title);
        this.donationService.confirmRedirect(d.campaign_id, d.id);
        this.analytics.init(d.entity_ga_measurement_id);
        this.analytics.trackEvent('donation_completed', {
          value: Number(d.amount), currency: d.currency || 'ILS', campaign_name: d.campaign_title,
          campaign_id: d.campaign_id, transaction_id: d.id,
        });
      } else if (d.status === 'failed') {
        this.title.setTitle('התשלום לא הושלם | המונים');
        this.donationService.clearPayment(d.campaign_id, d.id);
      }
      // The cancellation hint only changes where verification continues.
      if (fromDrawer && (d.status === 'failed' || (this.cancelled && d.status === 'pending'))) {
        this.backToCampaign();
      }
    });
  }

  ngOnDestroy(): void { this.confirmation?.unsubscribe(); }

  backToCampaign(): void {
    this.router.navigate(['/campaigns', this.slug, this.donation?.ambassador_slug || 'view'], {
      queryParams: { since: new Date(Date.now() - 10 * 60_000).toISOString() },
    });
  }
}
