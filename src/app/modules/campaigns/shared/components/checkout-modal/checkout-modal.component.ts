import { PaymentMarkComponent, PaymentMarksComponent, Method, checkoutChoices, resolveChoice } from '../../payment-marks.component';
import { donationEnded, CAMPAIGN_ENDED } from '../../mobile-donation';
import { environment } from '../../../../../../environments/environment';
import { LegalNoticeComponent } from '../../../../../legal/legal-notice.component';
import { Component, HostListener, Input, Output, EventEmitter, OnInit, inject, AfterViewInit, OnDestroy, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  CampaignDraft, Offering, RegistrationOption,
  DonorFieldsConfig, DEFAULT_DONOR_FIELDS,
} from '../../../services/campaign-studio-state.service';
import { DonationService } from '../../../services/donation.service';
import { AnalyticsService } from '../../../../../core/services/analytics.service';
import { Ambassador } from '../../../services/ambassador.service';

import { HmIconComponent } from '../../../../../shared/ui/design-system/icon.component';
// One entry in the Registration participant repeater. Deliberately just
// these 3 fields (name/option/shirtSize) — no Schema/Rules engine, each
// participant picks exactly one Registration Option. See DECISIONS.md
// (2026-07-15, 2.4 Multi-Participant Registration; 2026-07-16, Registration
// Options data-model split).
export interface ParticipantForm {
  name: string;
  optionId: string;
  shirtSize: string;
}

// A registration the visitor filled in and closed without paying yet —
// remembered by the parent (campaign-preview) across modal open/close
// cycles, since a closed modal instance is destroyed and would otherwise
// lose it. Re-opening checkout in donation mode later shows this as an
// already-locked-in line and folds it into that one payment. See
// DECISIONS.md (2026-07-17: register-then-donate-later flow).
export interface PendingRegistration {
  participants: ParticipantForm[];
  total: number;
}

@Component({
  selector: 'app-checkout-modal',
  standalone: true,
  imports: [PaymentMarkComponent, PaymentMarksComponent, LegalNoticeComponent, HmIconComponent, CommonModule, FormsModule],
  templateUrl: './checkout-modal.component.html',
  styleUrls: ['./checkout-modal.component.css', '../../donation-switch.css'],
})
export class CheckoutModalComponent implements OnInit, OnDestroy, AfterViewInit {
  private redirected = false;
  @HostListener('window:pageshow', ['$event'])
  onCheckoutReturn(event: PageTransitionEvent): void {
    if (!event.persisted || !this.redirected) return;
    this.redirected = false;
    this.loading = false;
  }

  private static nextFieldId = 0;
  readonly fieldIdPrefix = 'checkout-modal-' + ++CheckoutModalComponent.nextFieldId;
  @ViewChild('checkoutDialog') private checkoutDialog?: ElementRef<HTMLDialogElement>;
  @Input() draft!: CampaignDraft;
  @Input() amount = 0;
  @Input() cartOfferings: Offering[] = [];
  @Input() checkoutMode: 'donation' | 'registration' = 'donation';
  // Set by campaign-preview when the visitor picked the "חודשית" tab —
  // forwarded to POST /api/donations as-is, no logic here.
  @Input() recurring = false;
  // Donor-chosen installment count (2026-09-24) — the donor already picked
  // this on the donation page itself (MinimalDonationPageComponent's own
  // "לכמה חודשים תרצו לתרום?" picker), before checkout ever opened. This
  // modal has no picker of its own — it only forwards whatever it's given,
  // same as `recurring` above.
  @Input() installments: number | null = null;
  @Input() initialOptionId: string | null = null;
  @Input() entityLogoUrl: string | null = null;
  @Input() entityName = '';
  // Donation mode only — a registration from an earlier, separately-closed
  // checkout that should combine into this same payment.
  @Input() pendingRegistration: PendingRegistration | null = null;
  // Set by campaign-preview when the visitor is on an ambassador's personal
  // page/context (2026-09-22) — forwarded as ambassadorId so the donation
  // is attributed to its real source; the backend independently re-verifies
  // it, this is just carrying the context through, not the authority.
  @Input() ambassador: Ambassador | null = null;

  @Output() closed = new EventEmitter<void>();
  // Fired when a registration checkout is closed (not submitted) with at
  // least one valid participant — the parent remembers it so a later
  // donation checkout can pick it back up.
  @Output() participantsSaved = new EventEmitter<PendingRegistration>();
  // Fired by "נקה טופס" — the parent drops whatever it was remembering too,
  // otherwise a cleared-then-closed form would leave a stale registration
  // behind that the visitor never actually asked to keep.
  @Output() cleared = new EventEmitter<void>();

  private donationService = inject(DonationService);
  private analytics       = inject(AnalyticsService);

  readonly SHIRT_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

  name        = '';
  email       = '';
  phone       = '';
  address     = '';
  postalCode  = '';
  idNumber    = '';
  submitted   = false;
  loading     = false;
  errorMsg    = '';

  participants: ParticipantForm[] = [];

  get donorFields(): DonorFieldsConfig {
    return { ...DEFAULT_DONOR_FIELDS, ...(this.draft?.donorFields ?? {}) };
  }

  get registrationOptions(): RegistrationOption[] {
    return this.draft?.registrationOptions ?? [];
  }

  // Falls back to a generic label/icon if the entity manager hasn't set one
  // — see CampaignDraft.registrationFieldLabel (DECISIONS.md, 2026-07-16).
  get registrationFieldLabel(): string {
    const icon = this.draft?.registrationFieldIcon || '👤';
    const label = this.draft?.registrationFieldLabel || 'קטגוריה';
    return `${icon} ${label}`;
  }

  optionFor(id: string): RegistrationOption | undefined {
    return this.registrationOptions.find(o => o.id === id);
  }

  get registrationTotal(): number {
    return this.participants.reduce((sum, p) => sum + (this.optionFor(p.optionId)?.price || 0), 0);
  }

  methodChoice?: Method;
  get selectedMethod() {
    return resolveChoice(checkoutChoices(this.draft, this.effectiveAmount, 'ILS', this.recurring), this.methodChoice);
  }

  get effectiveAmount(): number {
    if (this.checkoutMode === 'registration') return this.registrationTotal;
    return this.amount + (this.pendingRegistration?.total ?? 0);
  }

  get hasAnyValidParticipant(): boolean {
    return this.participants.some(p => p.name.trim().length > 1 && !!p.optionId);
  }

  // "רגע לפני המעבר ל-CardCom" (2026-09-24) — a recurring donor must never
  // see just "₪50" here, as if that were the one-time total. This modal has
  // no installment picker of its own (see the [installments] input's doc
  // comment) — the donor already chose amount+months on the donation page;
  // this just needs to keep restating that choice clearly through to the
  // final CTA, not silently drop the "×N months" half of it.
  get formattedAmount(): string {
    const base = '₪' + this.effectiveAmount.toLocaleString('he-IL');
    return this.recurring && !this.isRegistrationCheckout ? base + ' לחודש' : base;
  }

  get installmentsSummary(): string | null {
    return this.recurring && this.installments ? `${this.installments} חודשים` : null;
  }

  // Full "50 ₪ לחודש × 12 חודשים" phrasing for the one place this matters
  // most — the actual pay button, right before redirecting to CardCom.
  get payButtonLabel(): string {
    if (this.recurring && this.installments && !this.isRegistrationCheckout) {
      return `₪${this.effectiveAmount.toLocaleString('he-IL')} לחודש × ${this.installments} חודשים`;
    }
    return this.formattedAmount;
  }

  get isRegistrationCheckout(): boolean {
    return this.checkoutMode === 'registration';
  }

  get formTitle(): string {
    return this.isRegistrationCheckout ? 'פרטי הרשמה' : 'פרטי תורם';
  }

  get formSubtitle(): string {
    return this.isRegistrationCheckout ? 'הוסיפו את המשתתפים ופרטי התשלום' : 'הזינו את פרטיכם להמשך ביצוע התרומה';
  }

  addParticipant(): void {
    const initial = this.registrationOptions.find(o => o.id === this.initialOptionId);
    this.participants.push({ name: '', optionId: initial?.id ?? this.registrationOptions[0]?.id ?? '', shirtSize: '' });
    // The list scrolls independently (.participants-list) so the modal itself
    // doesn't grow with every participant — without this, a newly-added card
    // past the visible area is easy to miss entirely.
    setTimeout(() => {
      const rows = document.querySelectorAll('.participant-row');
      // 'nearest' (not 'end') — scrolls only as far as needed to reveal the
      // new card, instead of always snapping its bottom to the list's bottom
      // edge, which used to shove the previous card's own fields out of view.
      rows[rows.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  }

  removeParticipant(index: number): void {
    this.participants.splice(index, 1);
  }

  get participantsValid(): boolean {
    if (!this.isRegistrationCheckout) return true;
    return this.participants.length > 0
      && this.participants.every(p => p.name.trim().length > 1 && !!p.optionId);
  }

  get isValid(): boolean {
    const df = this.donorFields;
    return this.participantsValid
      && this.name.trim().length > 1
      && this.isValidEmail
      && this.phone.trim().length >= 9
      && (!df.showAddress    || this.address.trim().length > 2)
      && (!df.showPostalCode || this.postalCode.trim().length >= 4)
      && (!df.showIdNumber   || this.isValidId);
  }

  get idDigits(): string {
    return this.idNumber.replace(/\D/g, '');
  }

  get isValidId(): boolean {
    const raw = this.idDigits;
    // Israeli IDs are 5–9 digits; shorter = not a real ID
    if (raw.length < 5 || raw.length > 9) return false;
    const digits = raw.padStart(9, '0');
    let total = 0;
    for (let i = 0; i < 9; i++) {
      let n = parseInt(digits[i]) * ((i % 2) + 1);
      if (n > 9) n -= 9;
      total += n;
    }
    return total % 10 === 0;
  }

  get idLiveState(): 'idle' | 'valid' | 'invalid' {
    if (this.idDigits.length === 0) return 'idle';
    if (this.idDigits.length < 5)  return 'idle';   // still typing
    return this.isValidId ? 'valid' : 'invalid';
  }

  get isValidEmail(): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim());
  }

  isAnonymous = false;

  ngOnInit(): void {
    document.body.style.overflow = 'hidden';
    if (this.checkoutMode === 'registration') {
      // Reopening after an earlier close-without-paying restores exactly
      // what was filled in, instead of starting over from one blank row —
      // see close()/participantsSaved and DECISIONS.md (2026-07-17).
      if (this.pendingRegistration?.participants.length) {
        this.participants = this.pendingRegistration.participants.map(p => ({ ...p }));
        return;
      }
      // Starts empty — a participant is only ever added by an explicit
      // "+ הוסף משתתף" click (addParticipant), never auto-seeded on open.
      // See DECISIONS.md (2026-07-17).
      this.participants = [];
    }
  }

  // "נקה טופס" — start the registration over from scratch (no participants),
  // and tell the parent to forget whatever it remembered too (see `cleared`).
  clearForm(): void {
    this.participants = [];
    this.pendingRegistration = null;
    this.cleared.emit();
  }

  ngAfterViewInit(): void {
    this.checkoutDialog?.nativeElement.showModal();
  }

  ngOnDestroy(): void {
    this.checkoutDialog?.nativeElement.close();
    document.body.style.overflow = '';
  }

  close(): void {
    this.checkoutDialog?.nativeElement.close();
    document.body.style.overflow = '';
    if (this.isRegistrationCheckout && this.hasAnyValidParticipant) {
      this.participantsSaved.emit({
        participants: this.participants.filter(p => p.name.trim().length > 1 && !!p.optionId),
        total: this.registrationTotal,
      });
    }
    this.closed.emit();
  }

  onOverlayClick(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('checkout-overlay')) {
      this.close();
    }
  }

  removePendingRegistration(): void {
    this.pendingRegistration = null;
  }

  private captureUtmParams(): Record<string, string> | undefined {
    const search = new URLSearchParams(window.location.search);
    const keys = ['utm_source', 'utm_medium', 'utm_campaign'] as const;
    const params: Record<string, string> = {};
    for (const key of keys) {
      const value = search.get(key);
      if (value) params[key.replace('utm_', '')] = value;
    }
    return Object.keys(params).length > 0 ? params : undefined;
  }

  guestTermsAccepted = false;

  async onSubmit(): Promise<void> {
    if (donationEnded(this.draft)) { this.errorMsg = CAMPAIGN_ENDED; return; }
    if (environment.legalReview && !localStorage.getItem('token') && !this.guestTermsAccepted) {
      this.errorMsg = "יש לאשר את תנאי השימוש לפני המשך הבדיקה.";
      return;
    }
    this.submitted = true;
    if (!this.isValid || this.loading) return;

    if (!this.draft?.id) {
      this.errorMsg = 'לא ניתן לעבד תשלום — הקמפיין אינו פעיל';
      return;
    }

    const method = this.selectedMethod;
    if (!method) { this.errorMsg = 'יש לבחור אמצעי תשלום זמין.'; return; }
    this.loading  = true;
    this.errorMsg = '';
    // `rewards` is real Offering-catalog selections only (server-validated
    // against campaign.rewards by id — see donations.service.js). Registration
    // participants are NOT rewards and never belong here: this used to also
    // push a synthetic {title, minimumAmount} line per participant (no id) so
    // Cardcom's invoice would show what was registered for, which broke every
    // registration submission the moment the backend started requiring a real
    // catalog id on every `rewards` entry (2026-08-31, INVALID_REWARD). The
    // backend now builds those Cardcom line items itself directly from
    // `participants` (2026-09-22, donations.service.js's registrationProducts),
    // using the server-validated registration_options catalog — so this only
    // ever needs to carry genuine cart offerings.
    const rewards = this.isRegistrationCheckout
      ? []
      : this.cartOfferings.map(o => ({
          id:            o.id,
          title:         o.title,
          minimumAmount: o.minimumAmount ?? 0,
        }));

    // participants — "who's registered," backend re-derives the option
    // title/price from the DB (registration_options), not trusted from here.
    // See DECISIONS.md (2026-07-16).
    const participantSource = this.isRegistrationCheckout
      ? this.participants
      : this.pendingRegistration?.participants;
    const participants = participantSource
      ? participantSource.map(p => ({
          name: p.name.trim(),
          registrationOptionId: p.optionId || undefined,
          shirtSize: p.shirtSize || undefined,
        }))
      : undefined;

    const df = this.donorFields;
    this.donationService.create({
      paymentMethod: method,
      ...(environment.legalReview && this.guestTermsAccepted && { termsAcceptance: { version: '1.0-review-contact', accepted: true } }),
      campaignId: this.draft.id,
      donor: {
        isAnonymous: this.draft.layout.allowAnonymousDonations !== false && this.isAnonymous,
        name:       this.name.trim(),
        email:      this.email.trim(),
        phone:      this.phone.trim(),
        idNumber:   df.showIdNumber   ? this.idNumber.replace(/\D/g, '')  : '',
        address:    df.showAddress    ? this.address.trim()                : '',
        postalCode: df.showPostalCode ? this.postalCode.trim()             : '',
      },
      amount: this.effectiveAmount,
      rewards,
      participants,
      utmParams: this.captureUtmParams(),
      recurring: this.recurring || undefined,
      installments: this.recurring ? (this.installments ?? undefined) : undefined,
      ambassadorId: this.ambassador?.id || undefined,
    }).subscribe({
      next: (res) => {
        if (!this.draft.id || !this.donationService.beginPayment(this.draft.id, res.donationId)) {
          this.errorMsg = 'בקשת התשלום הזו כבר נשלחה.';
          this.loading = false;
          return;
        }
        document.body.style.overflow = '';
        this.donationService.rememberMethod(res); this.redirected = true;
        this.analytics.trackEventThenNavigate('donation_started', {
          value:         this.effectiveAmount,
          currency:      'ILS',
          campaign_name: this.draft.title,
          campaign_id:   this.draft.id,
        }, res.url);
      },
      error: (err) => {
        if (err.error?.error === 'TERMS_ACCEPTANCE_REQUIRED') {
          this.errorMsg = "יש לאשר את תנאי השימוש בקישור שבטופס ולנסות שוב.";
          this.loading = false;
          return;
        }
        this.loading  = false;
        this.errorMsg = err?.error?.error || 'שגיאה בעיבוד הבקשה, נסו שנית';
      },
    });
  }
}
