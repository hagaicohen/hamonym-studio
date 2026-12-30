import { DonationResultComponent } from '../pages/donation-success/donation-result.component';
import { DonationStatusResult } from '../services/donation.service';
import { PaymentMarkComponent } from '../shared/payment-marks.component';
import { Component, OnDestroy, OnInit, inject, input, output, signal, viewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { DonationService } from '../services/donation.service';
import { PaymentConfirmation, paymentConfirmation } from '../shared/components/checkout-v2/payment-confirmation';
import { StudioPaymentSession } from './studio-checkout';
import { OpenfieldsFormComponent } from '../../billing/components/openfields-form/openfields-form.component';
import { DonationPayload } from '../services/donation.service';

/** Reuses the platform's OpenFields and backend confirmation inside the Studio drawer. */
@Component({
  selector: 'app-studio-embedded-payment',
  standalone: true,
  imports: [DonationResultComponent, PaymentMarkComponent, OpenfieldsFormComponent],
  template: `
    @if (submitted()) {
      <ham-donation-result [drawerProgress]="drawerProgress()" [donation]="result()" [pendingMethod]="session().paymentMethod || null"
        [delayed]="state() === 'uncertain'" [initialCheck]="initialCheck()" />
    } @else {
      <ham-payment-mark [method]="session().paymentMethod" [label]="true" />
        <app-openfields-form [lowProfileId]="session().lowProfileId || ''"
          [cardOwnerName]="donor().name" [cardOwnerEmail]="donor().email" [cardOwnerPhone]="donor().phone" />
        <button type="button" class="pay" [class.waiting]="drawerProgress() && busy()" [attr.aria-busy]="busy()" [disabled]="busy() || submitted() || !fields()?.isReady" (click)="pay()">{{ busy() ? (drawerProgress() ? 'ממתינים לאישור התשלום...' : 'התשלום מתבצע…') : submitted() ? 'ממתינים לאישור התשלום' : 'בצע תשלום מאובטח' }}</button>
        @if (error()) { <p role="alert">{{ error() }}</p> }
        @if (!mixed() && !recurring() && !submitted() && !busy() && session().paymentMethods?.includes('card')) {
          <details><summary>תשלום בדף המאובטח של CardCom</summary><p>אפשר להמשיך לאותו תשלום בחלון נפרד.</p><a (click)="openHosted($event)" [href]="session().url" target="_blank" rel="noopener noreferrer">פתיחת אותו תשלום בחלון Cardcom מאובטח</a></details>
        }
    }
  `,
  styles: [`
    :host{display:block;min-width:0}.pay{width:100%;min-height:44px;border:0;border-radius:10px;background:#216e57;color:#fff;font:inherit;font-weight:700;margin-top:16px}.pay:disabled{opacity:.45}
    p,details{font-size:12px;line-height:1.7} summary,a{color:#216e57}details{margin-top:12px}
    .pay.waiting:disabled{display:flex;justify-content:center;align-items:center;gap:8px;background:#edf7f2;color:#206b54;opacity:1}
    .pay.waiting::before{content:"";width:19px;height:19px;flex-shrink:0;border:3px solid #c4e3d7;border-top-color:currentColor;
      border-right-color:currentColor;border-radius:50%;animation:paySpin .75s linear infinite}
    @keyframes paySpin{to{transform:rotate(360deg)}}
    @media(prefers-reduced-motion:reduce){.pay.waiting::before{animation:none}}
    .payment-result{padding:24px 0;text-align:center}.payment-result strong{font-size:18px;color:#216e57}
  `]
})
export class StudioEmbeddedPaymentComponent implements OnInit, OnDestroy {
  readonly drawerProgress = input(false);
  readonly session = input.required<StudioPaymentSession>();
  readonly donor = input.required<DonationPayload['donor']>();
  readonly recurring = input(false);
  readonly changed = output<PaymentConfirmation['state']>();
  readonly locked = output<boolean>();
  readonly state = signal<PaymentConfirmation['state']>('confirming');
  readonly mixed = input(false);
  readonly result = signal<DonationStatusResult | null>(null);
  readonly initialCheck = signal(false);
  readonly submitted = signal(false);

  readonly busy = signal(false);
  readonly error = signal('');
  readonly fields = viewChild(OpenfieldsFormComponent);
  private readonly api = inject(DonationService);
  private subscription?: Subscription;

  ngOnInit(): void {
    const url = new URL(this.session().url);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !['secure.cardcom.solutions', 'secure.cardcom.co.il'].includes(url.hostname)) throw new Error('כתובת סליקה לא תקינה');
  }

  async pay(): Promise<void> {
    if (this.busy() || this.submitted() || !this.fields()?.isReady) return;
    const { campaignId, donationId } = this.session();
    if (!this.api.beginPayment(campaignId, donationId)) {
      this.error.set('בקשת התשלום הזו כבר נשלחה.');
      return;
    }
    this.busy.set(true); this.locked.emit(true); this.error.set('');
    const form = this.fields()!;
    const outcome = await form.tokenize().then(() => form.lastOutcome, () => 'uncertain' as const);
    const accepted = outcome === 'accepted';
    this.busy.set(false);
    // A timeout is uncertain, not permission to create another charge.
    if (!accepted) { this.error.set(this.fields()?.lastError || 'לא התקבל אישור מ־Cardcom. ייתכן שהתשלום עדיין יתקבל.'); }
    if (outcome === 'idle' || outcome === 'declined') {
      this.api.clearPayment(campaignId, donationId);
      this.locked.emit(false);
      return;
    }

    this.submitted.set(true);
    this.watch();
  }

  openHosted(event: MouseEvent): void {
    if (this.recurring() || this.mixed() || this.busy() || this.submitted()) {
      event.preventDefault();
      return;
    }
    const { campaignId, donationId } = this.session();
    if (!this.api.beginPayment(campaignId, donationId)) {
      event.preventDefault();
      this.error.set('בקשת התשלום הזו כבר נשלחה.');
      return;
    }
    this.submitted.set(true);
    this.watch();
  }

  private destroyed = false;
  private watch(): void {
    if (this.destroyed) return;
    this.subscription?.unsubscribe();
    this.subscription = paymentConfirmation(this.api, this.session().donationId).subscribe(result => {
      if (result.result) this.api.clearPayment(this.session().campaignId, this.session().donationId);
      if (result.result || result.snapshot) this.result.set(result.result ?? result.snapshot ?? null);
      this.initialCheck.set(result.initialCheck === true);
      this.state.set(result.state);
      this.locked.emit(false);
      this.changed.emit(result.state);
    });
  }

  ngOnDestroy(): void { this.destroyed = true; this.subscription?.unsubscribe(); }
}
