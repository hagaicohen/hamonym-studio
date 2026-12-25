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
  imports: [PaymentMarkComponent, OpenfieldsFormComponent],
  template: `
    <ham-payment-mark [method]="state() === 'paid' ? verifiedMethod() : session().paymentMethod" [label]="true" />
    @if (state() === 'paid') {
      <section class="payment-result" role="status"><strong>התשלום התקבל בהצלחה</strong><p>תודה על התמיכה בקמפיין.</p></section>
    } @else if (state() === 'failed') {
      <section class="payment-result" role="alert"><strong>התשלום לא הושלם</strong><p>אפשר לחזור לפרטים ולנסות שוב.</p></section>
    } @else {
      @if (!hideFields()) {
        <app-openfields-form [lowProfileId]="session().lowProfileId || ''"
          [cardOwnerName]="donor().name" [cardOwnerEmail]="donor().email" [cardOwnerPhone]="donor().phone" />
        <button type="button" class="pay" [disabled]="busy() || submitted() || !fields()?.isReady" (click)="pay()">{{ busy() ? 'התשלום מתבצע…' : submitted() ? 'ממתינים לאישור התשלום' : 'בצע תשלום מאובטח' }}</button>
        @if (error()) { <p role="alert">{{ error() }}</p> }
        @if (!mixed() && !recurring() && !submitted() && !busy() && session().paymentMethods?.includes('card')) {
          <details><summary>תשלום בדף המאובטח של CardCom</summary><p>אפשר להמשיך לאותו תשלום בחלון נפרד.</p><a (click)="openHosted($event)" [href]="session().url" target="_blank" rel="noopener noreferrer">פתיחת אותו תשלום בחלון Cardcom מאובטח</a></details>
        }
      } @else { <p role="status">בודקים את אישור התשלום מול השרת… אין לשלם שוב עד לקבלת התוצאה.</p> }
      @if (state() === 'uncertain') { <p role="status">לאחר השלמת התשלום בטופס אפשר לבדוק את האישור כאן. אין לשלם שוב אם התוצאה אינה ברורה.</p><button type="button" (click)="recheck()">בדוק אישור תשלום</button> }
    }
  `,
  styles: [`
    :host{display:block;min-width:0}.pay{width:100%;min-height:44px;border:0;border-radius:10px;background:#216e57;color:#fff;font:inherit;font-weight:700;margin-top:16px}.pay:disabled{opacity:.45}
    p,details{font-size:12px;line-height:1.7} summary,a{color:#216e57}details{margin-top:12px}
    .payment-result{padding:24px 0;text-align:center}.payment-result strong{font-size:18px;color:#216e57}
  `]
})
export class StudioEmbeddedPaymentComponent implements OnInit, OnDestroy {
  readonly session = input.required<StudioPaymentSession>();
  readonly donor = input.required<DonationPayload['donor']>();
  readonly recurring = input(false);
  readonly changed = output<PaymentConfirmation['state']>();
  readonly locked = output<boolean>();
  readonly state = signal<PaymentConfirmation['state']>('confirming');
  readonly mixed = input(false);
  readonly verifiedMethod = signal<string | null>(null);
  readonly submitted = signal(false);
  readonly hideFields = signal(false);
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
      this.error.set('קיים ניסיון תשלום שממתין לאישור. יש לבדוק שוב לפני ניסיון נוסף.');
      return;
    }
    this.busy.set(true); this.locked.emit(true); this.error.set('');
    const form = this.fields()!;
    const outcome = await form.tokenize().then(() => form.lastOutcome, () => 'uncertain' as const);
    const accepted = outcome === 'accepted';
    this.busy.set(false);
    // A timeout is uncertain, not permission to create another charge.
    if (!accepted) { this.error.set(this.fields()?.lastError || 'לא התקבל אישור מ־Cardcom. יש לבדוק את תוצאת התשלום לפני ניסיון נוסף.'); }
    if (outcome === 'idle' || outcome === 'declined') {
      this.api.clearPayment(campaignId, donationId);
      this.locked.emit(false);
      return;
    }
    this.hideFields.set(accepted);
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
      this.error.set('קיים ניסיון תשלום שממתין לאישור. יש לבדוק שוב לפני ניסיון נוסף.');
      return;
    }
    this.submitted.set(true);
    this.watch();
  }

  private watch(): void {
    this.subscription?.unsubscribe();
    this.subscription = paymentConfirmation(this.api, this.session().donationId).subscribe(result => {
      if (result.result) this.api.clearPayment(this.session().campaignId, this.session().donationId);
      if (result.result?.status === 'paid') this.verifiedMethod.set(result.result.verified_payment_method ?? null);
      this.state.set(result.state);
      this.locked.emit(result.state==='confirming');
      this.changed.emit(result.state);
    });
  }

  async recheck(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    const { campaignId, donationId } = this.session();
    try { await this.api.checkAttempt(campaignId, donationId); }
    catch { this.error.set('לא התקבל אישור סופי. אפשר לבדוק שוב.'); }
    finally { this.busy.set(false); }
    this.watch();
  }

  ngOnDestroy(): void { this.subscription?.unsubscribe(); }
}
