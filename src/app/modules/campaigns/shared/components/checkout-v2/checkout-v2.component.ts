import { PaymentMarkComponent, PaymentMarksComponent, Method, checkoutChoices, resolveChoice } from '../../payment-marks.component';
import { donationLabelColor, donationEnded, CAMPAIGN_ENDED } from '../../mobile-donation';
import { environment } from '../../../../../../environments/environment';
import { LegalNoticeComponent } from '../../../../../legal/legal-notice.component';
import { paymentConfirmation } from './payment-confirmation';
import { Subscription as PaymentSubscription } from 'rxjs';
import {AmountCardComponent} from '../amount-card.component';
import { minimalTextStyle } from '../../../utils/minimal-text-style';
import { CampaignLanguagePickerComponent } from '../../../../../shared/components/campaign-language-picker/campaign-language-picker.component';
import { HmAmountButtonsDirective } from '../../../utils/amount-buttons';
import { Component, Input, Output, EventEmitter, OnInit, OnDestroy, HostBinding, ViewChild, inject, AfterViewInit, AfterViewChecked, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { DomSanitizer, SafeHtml, SafeResourceUrl } from '@angular/platform-browser';
import {
  CampaignDraft, Offering,
  DonorFieldsConfig, DEFAULT_DONOR_FIELDS, CampaignStudioStateService,
} from '../../../services/campaign-studio-state.service';
import { DONATION_DEDICATION_MAX_LENGTH, DonationService } from '../../../services/donation.service';
import { AnalyticsService } from '../../../../../core/services/analytics.service';
import { Ambassador } from '../../../services/ambassador.service';
import { sanitizeRichHtml } from '../../../../../shared/utils/sanitize-rich-html';
import { CHECKOUT_V2_OPENFIELDS_ENABLED } from '../../config/checkout-v2.config';
import { OpenfieldsFormComponent } from '../../../../billing/components/openfields-form/openfields-form.component';


import { HmIconComponent } from '../../../../../shared/ui/design-system/icon.component';
import { DonationCurrency, campaignCurrencies, presetsFor, currencySymbol, formatMoney } from '../../../utils/donation-currency';
import { DonationCurrencyService } from '../../../services/donation-currency.service';
import { HmPublicTextPipe, campaignLang, publicText } from '../../../../../core/i18n/content-language';
import { HmMoneyPipe, publicMoney, HmMoneyArgPipe, HmCurrencyPipe } from '../../../../../core/i18n/money';
// Checkout V2 (2026-09-24) — the real, continuous 3-step donation checkout
// (סכום → פרטים אישיים → תשלום) behind CHECKOUT_V2_ENABLED. Deliberately a
// brand-new, self-contained component that never imports or modifies
// CheckoutModalComponent — that's the whole reversibility mechanism: turning
// the flag off means this file is simply never rendered, the old modal is
// untouched. Donation-only (registration/pendingRegistration are explicitly
// out of scope — see the parent templates' own guards on checkoutMode).
//
// Reuses, rather than re-implements:
//  - DonationService.create() for the actual financial call (same backend
//    contract as the old modal, just with embedded:true).
//  - Step 3's payment surface (2026-09-26) — CardCom's own hosted
//    LowProfile checkout page (res.url, the exact same field the proven
//    redirect flow already uses), framed inline via <iframe> instead of a
//    full-page navigation. No X-Frame-Options/CSP frame-ancestors on
//    that page (confirmed). Styled to read as part of Hamonym's own UI via
//    UIDefinition.CSSUrl on the LowProfile/Create call itself (confirmed
//    already enabled on this entity's CardCom account — see
//    donations.service.js#createDonation and hamonym-app/public/
//    cardcom-embed.css). An earlier OpenFields-based Step 3 attempt was
//    abandoned as apparently CardCom-account-specific; that conclusion was
//    later found to actually be a race condition in
//    OpenfieldsFormComponent's own init lifecycle (fixed 2026-09-26, see its
//    header comment) — not a CardCom-side limitation. OpenFields is
//    reintroduced here behind CHECKOUT_V2_OPENFIELDS_ENABLED — active by
//    default (2026-09-27) after a real controlled TEST donation verified
//    the full chain end-to-end (see checkout-v2.config.ts's own doc
//    comment); the hosted iframe above remains in the code, untouched, as
//    the instant-rollback path if the flag is set back to false.
//  - donor-field validation logic (name/email/phone/idNumber/address/
//    postalCode), ported from CheckoutModalComponent's own getters — small
//    enough that duplicating it here is cheaper than extracting a shared
//    base class for a single call site each.
//  - the amount/frequency/installments picker logic, ported from
//    MinimalDonationPageComponent (the only place a donor-chosen
//    installments picker already existed) — now owned by the checkout
//    itself (Step 1) instead of the donation page, since it must be
//    editable from inside a shared drawer for both minimal and full
//    campaigns (full campaigns never had this picker before this).
//  - the existing DonationSuccessComponent route/page for the hosted flow's
//    true "thank you" moment (campaigns/:slug/success?ref=&amount=),
//    reached via CardCom's own SuccessRedirectUrl → onHostedCheckoutMessage
//    below — unchanged. The OpenFields flow (2026-09-27, final revision)
//    does NOT navigate there at all: it shows an inline success state
//    inside this same Drawer instead (see paymentState's own doc comment
//    and Step 3's #cv2PaidBlock in the template), only once the backend
//    itself confirms donations.status='paid' — HandleSubmit's own
//    IsSuccess is CardCom's word on the CHARGE, never treated as
//    authoritative for that status.
@Component({
  selector: 'app-checkout-v2',
  standalone: true,
  imports: [PaymentMarkComponent, PaymentMarksComponent, LegalNoticeComponent, AmountCardComponent, HmCurrencyPipe, HmMoneyArgPipe, HmMoneyPipe, HmAmountButtonsDirective, CampaignLanguagePickerComponent, HmPublicTextPipe, HmIconComponent, CommonModule, FormsModule, RouterModule, OpenfieldsFormComponent],
  templateUrl: './checkout-v2.component.html',
  styleUrls: ['./checkout-v2.component.css', '../../donation-switch.css'],
})
export class CheckoutV2Component implements OnInit, OnDestroy, AfterViewInit, AfterViewChecked {
  private static nextFieldId = 0;
  readonly fieldIdPrefix = 'checkout-v2-' + ++CheckoutV2Component.nextFieldId;
  @ViewChild('checkoutDialog') private checkoutDialog?: ElementRef<HTMLDialogElement>;
  // 'drawer' (default) — the original overlay-on-top-of-a-page presentation,
  // used by CampaignPreviewComponent (full campaigns) exactly as before.
  // 'page' (2026-09-24) — IS the donation page itself: no backdrop, no
  // fixed/locked viewport, no close button, normal in-page scroll with a
  // sticky header/footer instead of an internally-scrolled fixed drawer.
  // Used by MinimalDonationPageComponent, which used to show its own
  // amount-picker+CTA and THEN open this component as a second, redundant
  // interface in a drawer — the actual bug this input fixes.
  @Input() presentation: 'drawer' | 'page' = 'drawer';
  // Builder live-preview only, same meaning/pattern as
  // MinimalDonationPageComponent's own [embedded] — the ancestor chain down
  // to the preview panel is a real, definite-height layout, not the actual
  // browser viewport, so height:100% is used there instead of 100dvh.
  @Input() embedded = false;

  @HostBinding('style.height') get hostHeight(): string | null {
    return this.embedded ? '100%' : null;
  }

  @Input() draft!: CampaignDraft;
  // Initial state only — the donor can freely change amount/frequency/
  // installments in Step 1 regardless of what the page had pre-selected.
  @Input() initialAmount = 0;
  // The currency chosen on the page (ILS unless the campaign offers more and
  // the platform enabled it); the donor can change it in Step 1.
  @Input() initialCurrency: DonationCurrency = 'ILS';
  @Input() initialFrequency: 'one-time' | 'monthly' = 'one-time';
  @Input() initialInstallments: number | null = null;
  // Offerings ("תשורות") already selected on the page itself, same as
  // CheckoutModalComponent's own [cartOfferings] — never editable from
  // inside checkout. Reward Checkout bug fix (2026-10-06): a non-empty
  // cartOfferings now puts the WHOLE of Step 1 into "Reward mode" (see
  // isRewardMode below) — the Offering(s)' own minimumAmount become the
  // sole source of truth for the charge, replacing the normal amount
  // picker entirely, rather than being added on top of a donor-picked
  // amount as the old comment here described. That old "added on top"
  // model is exactly what caused the real bug: Step 1 stayed gated on
  // explicitAmount (the normal picker) even though the footer already
  // displayed a reward-driven total, so a donor who only picked a reward
  // could never get past Step 1.
  @Input() cartOfferings: Offering[] = [];
  @Input() entityLogoUrl: string | null = null;
  @Input() entityName = '';
  @Input() ambassador: Ambassador | null = null;

  @Output() closed = new EventEmitter<void>();
  // Post-payment cart/stock staleness fix (2026-10-06) -- cartOfferings is a
  // plain, checkout-owned-only @Input() (see its own doc comment); nothing
  // in this component ever told the PARENT (which actually owns
  // cartOfferingIds/rewardCounts) that the offerings just bought here are no
  // longer "in cart" or that their stock/purchased-count may have just
  // changed. Without this, closing the drawer after a successful purchase
  // left the just-bought Reward still showing as selected/in-cart and its
  // availability still reflecting pre-purchase stock -- reopening checkout
  // (or even just looking at the card) wrongly looked like the purchase
  // never happened, and a now-sold-out Reward could still appear
  // available/selectable. Emitted once, exactly when payment is actually
  // confirmed (OpenFields: backend-confirmed 'paid', never CardCom's own
  // HandleSubmit success alone; hosted iframe: SuccessRedirectUrl bridge) --
  // never on an ordinary close/cancel, which must leave the cart untouched.
  @Output() paymentSucceeded = new EventEmitter<{ offeringIds: string[] }>();

  // Template-exposed so Step 3's *ngIf branches can read it directly.
  readonly CHECKOUT_V2_OPENFIELDS_ENABLED = CHECKOUT_V2_OPENFIELDS_ENABLED;

  @ViewChild(OpenfieldsFormComponent) openfieldsForm?: OpenfieldsFormComponent;

  // System text of the campaign page follows the campaign language (D-43).

  private readonly t = publicText();
  private readonly money = publicMoney();
  private readonly campaignLang = campaignLang();
  private state = inject(CampaignStudioStateService);
  readonly studioActive$ = this.state.pageBuilderActive$;

  private donationService = inject(DonationService);
  private analytics       = inject(AnalyticsService);
  private sanitizer       = inject(DomSanitizer);

  // Same sanitize-then-bypass pattern MinimalDonationPageComponent already
  // uses for this exact field (its own richHtml()) — reused verbatim.
  headerTextStyle(draft: CampaignDraft, part: 'title' | 'subtitle') { return minimalTextStyle(draft, this.campaignLang(), part); }

  richHtml(html: string | undefined): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(sanitizeRichHtml(html || ''));
  }

  endedNotice = '';
  private blockEndedDonation(): boolean {
    if (this.embedded || !donationEnded(this.draft)) return false;
    this.endedNotice = CAMPAIGN_ENDED;
    this.createDonationError = CAMPAIGN_ENDED;
    return true;
  }
  readonly donationLabelColor = donationLabelColor;
  step: 1 | 2 | 3 = 1;

  // ── Step 1 — amount ──────────────────────────────────────────────
  donationFrequency: 'one-time' | 'monthly' = 'one-time';
  selectedAmount: number | null = null;
  customAmount: number | null = null;
  amountDisplay = '';

  // Same 3/6/12/24 + custom, no-default-preselection picker already proven
  // on MinimalDonationPageComponent — ported verbatim (see its own doc
  // comment on why no default is ever auto-selected).
  readonly INSTALLMENT_OPTIONS = [3, 6, 12, 24];
  selectedInstallments: number | null = null;
  customInstallmentsInput = '';

  ngOnInit(): void {
    // Page mode IS the page — nothing behind it to lock scroll against.
    if (this.presentation === 'drawer') document.body.style.overflow = 'hidden';
    this.currencyService.load();
    this.currency = this.isRewardMode ? 'ILS' : this.initialCurrency;
    this.donationFrequency = this.initialFrequency;
    if (this.donationFrequency === 'monthly' && !this.monthlyAllowedFor(this.currency)) this.donationFrequency = 'one-time';
    this.selectedAmount = this.initialAmount > 0 ? this.initialAmount : null;
    this.selectedInstallments = this.initialInstallments;
    // Reward mode (2026-10-06 bug fix, see isRewardMode's own doc comment)
    // is always one-time -- recurring Reward purchases aren't a supported
    // product concept, so a stale/explicit 'monthly' initialFrequency must
    // never leak through here. cartOfferings is a plain @Input() (never
    // edited from inside checkout, see its own doc comment) and is always
    // bound before ngOnInit runs, so this only needs to run once.
    if (this.isRewardMode) this.donationFrequency = 'one-time';
    window.addEventListener('message', this.boundHostedCheckoutMessage);
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private focusedStep = this.step;

  ngAfterViewInit(): void {
    this.focusedStep = this.step;
    if (this.presentation === 'drawer') this.checkoutDialog?.nativeElement.showModal();
  }

  ngAfterViewChecked(): void {
    if (this.focusedStep === this.step) return;
    this.focusedStep = this.step;
    this.host.nativeElement
      .querySelector<HTMLElement>('.cv2-step--active .cv2-step-label')?.focus();
  }

  onCancel(event: Event): void {
    event.preventDefault();
    if (this.paymentState !== 'processing' && this.paymentState !== 'confirming') this.close();
  }

  ngOnDestroy(): void {
    if (this.presentation === 'drawer') this.checkoutDialog?.nativeElement.close();
    if (this.presentation === 'drawer') document.body.style.overflow = '';
    window.removeEventListener('message', this.boundHostedCheckoutMessage);
    this.confirmation?.unsubscribe();
    if (this.receiptPollTimer) clearTimeout(this.receiptPollTimer);
  }

  // Step 3's iframe/postMessage bridge (2026-09-26) — CardCom's hosted
  // checkout runs inside the iframe; once its Success/FailedRedirectUrl
  // chain lands back on our own origin (donation-success.component.ts /
  // campaign-public-page.component.ts's own doc comments), that page
  // posts a bare {source,status} signal here rather than us trying to read
  // the iframe's own location (impossible while it's still on CardCom's
  // cross-origin domain, and unnecessary once it's back on ours — this
  // component already knows its own donationId/chargeAmount). Strictly
  // validated to same-origin messages only; anything else (including
  // CardCom's own domain during the payment step itself) is ignored.
  private boundHostedCheckoutMessage = this.onHostedCheckoutMessage.bind(this);
  private onHostedCheckoutMessage(event: MessageEvent): void {
    if (event.origin !== window.location.origin) return;
    if (!event.data || event.data.source !== 'hamonym-donation-return') return;

    if (!CHECKOUT_V2_OPENFIELDS_ENABLED && this.draft.id && this.donationId &&
        (event.data.status === 'success' || event.data.status === 'failed')) {
      this.donationService.beginPayment(this.draft.id, this.donationId);
      this.startPaymentConfirmation();
    }
  }

  amountsFor(): number[] {
    return presetsFor(this.draft, this.currency, this.donationFrequency);
  }

  // ── Currency (2026-11) ── the charged currency; the server re-validates it.
  private currencyService = inject(DonationCurrencyService);
  currency: DonationCurrency = 'ILS';
  currencyNotice = '';
  readonly currencySymbol = currencySymbol;
  readonly formatMoney = formatMoney;

  // Rewards are priced in ILS, so a reward checkout offers ILS only.
  get offeredCurrencies(): DonationCurrency[] {
    if (this.isRewardMode) return ['ILS'];
    return campaignCurrencies(this.draft).filter(c => this.currencyService.isEnabled(c));
  }

  monthlyAllowedFor(currency: DonationCurrency): boolean {
    return currency === 'ILS' || this.currencyService.isEnabled(currency, true);
  }

  // Never converts: the amount is cleared and the reason announced.
  selectCurrency(currency: DonationCurrency): void {
    if (this.currency === currency) return;
    const hadAmount = this.explicitAmount > 0;
    this.currency = currency;
    this.selectedAmount = null;
    this.customAmount = null;
    this.amountDisplay = '';
    const notes: string[] = [];
    if (hadAmount) notes.push('הסכום נוקה — בחרו סכום במטבע שנבחר.');
    if (this.donationFrequency === 'monthly' && !this.monthlyAllowedFor(currency)) {
      this.donationFrequency = 'one-time';
      this.selectedInstallments = null;
      notes.push('תרומה חודשית זמינה כרגע בשקלים בלבד.');
    }
    this.currencyNotice = notes.join(' ');
  }

  selectAmount(amount: number): void {
    if (this.blockEndedDonation()) return;
    this.selectedAmount = amount;
    this.customAmount = null;
    this.amountDisplay = '';
  }

  selectFrequency(freq: 'one-time' | 'monthly'): void {
    if (this.donationFrequency === freq) return;
    if (freq === 'monthly' && !this.monthlyAllowedFor(this.currency)) return;
    this.donationFrequency = freq;
    // Presets differ between the two lists — same reset campaign-preview's
    // own selectFrequency() already does, forcing an explicit re-pick
    // instead of silently carrying over a value from the other list.
    this.selectedAmount = null;
    this.customAmount = null;
    this.amountDisplay = '';
    this.selectedInstallments = null;
    this.customInstallmentsInput = '';
  }

  onCustomAmountInput(event: Event): void {
    if (this.blockEndedDonation()) return;
    const input = event.target as HTMLInputElement;
    const raw = input.value.replace(/[^\d]/g, '');
    const num = raw ? parseInt(raw, 10) : null;
    this.customAmount = num && num > 0 ? num : null;
    this.amountDisplay = num ? num.toLocaleString('he-IL') : '';
    const formatted = this.amountDisplay;
    requestAnimationFrame(() => { input.value = formatted; });
    if (this.customAmount) this.selectedAmount = null;
  }

  isAmountSelected(amount: number): boolean {
    return this.selectedAmount === amount && this.customAmount === null;
  }

  // A highlighted-but-unclicked amount is never consent — same invariant as
  // MinimalDonationPageComponent/CampaignPreviewComponent's own explicitAmount.
  get explicitAmount(): number {
    if (this.customAmount) return this.customAmount;
    if (this.selectedAmount !== null) return this.selectedAmount;
    return 0;
  }

  get cartOfferingsTotal(): number {
    return this.cartOfferings.reduce((sum, o) => sum + (o.minimumAmount || 0), 0);
  }

  // Reward Checkout (2026-10-06 bug fix) — the ONE explicit switch Step 1's
  // amount/validity/UI all branch on. A donor who already selected a
  // Reward/Offering on the page is making a fundamentally different choice
  // than a normal donor picking a donation amount; this makes that
  // distinction a real, named concept instead of leaving every call site to
  // separately re-derive "is cartOfferings non-empty?" (and risk
  // inconsistent answers, which is exactly how the bug happened: the footer
  // already treated a reward as chargeable while step1Valid didn't).
  get isRewardMode(): boolean {
    return this.cartOfferings.length > 0;
  }

  // The actual payable/chargeable total. Reward mode: the selected
  // Offering(s)' own minimumAmount IS the amount -- never combined with
  // explicitAmount (Step 1's normal picker is hidden entirely in this mode,
  // see the template, so explicitAmount has no legitimate value to add here
  // regardless). Normal mode: unchanged, the donor's own picked/custom
  // amount.
  methodChoice?: Method;
  get selectedMethod() {
    return resolveChoice(checkoutChoices(this.draft, this.chargeAmount, this.currency, this.donationFrequency === 'monthly'), this.methodChoice);
  }

  get chargeAmount(): number {
    return this.isRewardMode ? this.cartOfferingsTotal : this.explicitAmount;
  }

  selectInstallments(n: number): void {
    this.selectedInstallments = n;
    this.customInstallmentsInput = '';
  }

  onCustomInstallmentsInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const raw = input.value.replace(/[^\d]/g, '');
    const num = raw ? parseInt(raw, 10) : null;
    this.customInstallmentsInput = num ? String(num) : '';
    const formatted = this.customInstallmentsInput;
    requestAnimationFrame(() => { input.value = formatted; });
    this.selectedInstallments = num && num > 0 ? num : null;
  }

  isInstallmentsSelected(n: number): boolean {
    return this.selectedInstallments === n && !this.customInstallmentsInput;
  }

  // Same 1–60 bound the backend enforces — kept in sync deliberately.
  get hasValidInstallments(): boolean {
    return this.selectedInstallments !== null && this.selectedInstallments >= 1 && this.selectedInstallments <= 60;
  }

  // Header logo/title alignment (2026-09-24) — independently configurable,
  // each its own row; undefined defaults to center, same convention as the
  // rest of the minimal-page layout config.
  get logoAlign(): 'right' | 'center' | 'left' {
    return this.draft?.layout?.minimalHeaderLogoAlign ?? 'center';
  }
  get titleAlign(): 'right' | 'center' | 'left' {
    return (this.presentation === 'page' ? this.draft?.layout?.minimalTextStyle?.titleAlign : undefined) ?? this.draft?.layout?.minimalHeaderTitleAlign ?? 'center';
  }
  get subtitleAlign(): 'right' | 'center' | 'left' {
    return (this.presentation === 'page' ? this.draft?.layout?.minimalTextStyle?.subtitleAlign : undefined) ?? this.draft?.layout?.minimalHeaderSubtitleAlign ?? 'center';
  }

  // Reward mode: the Offering(s)' own total is already a complete,
  // one-time financial choice -- the donor made it by selecting the reward,
  // not by picking a frequency/amount here, so no further Step 1 input is
  // required (this is the actual fix for the disabled Continue button).
  get step1Valid(): boolean {
    if (this.isRewardMode) return this.cartOfferingsTotal > 0;
    return this.explicitAmount > 0 && (this.donationFrequency !== 'monthly' || this.hasValidInstallments);
  }

  // "X ₪ לחודש × N חודשים" — never a bare amount for a monthly commitment
  // (2026-09-24 requirement, carried through from the old modal's own
  // payButtonLabel). Shown in the sticky footer on every step once an
  // amount is chosen. Reward mode is always one-time (see isRewardMode's
  // own doc comment), so it always takes the plain bare-amount branch here.
  get commitmentText(): string {
    const amt = this.chargeAmount;
    if (!amt) return '';
    if (this.donationFrequency === 'monthly') {
      return this.hasValidInstallments
        ? `${formatMoney(amt, this.currency)} לחודש × ${this.selectedInstallments} חודשים`
        : `${formatMoney(amt, this.currency)} לחודש`;
    }
    return formatMoney(amt, this.currency);
  }

  // The footer's own small sub-label under commitmentText. Reward mode must
  // never describe the choice as merely "תרומה חד פעמית" (explicit product
  // requirement) -- the donor chose a Reward, not a plain one-time donation
  // amount, even though the underlying payment rail still correctly uses
  // one-time payment semantics for it.
  get commitmentSubLabel(): string {
    if (this.isRewardMode) {
      return this.cartOfferings.length === 1
        ? this.t('publicPage.checkoutV2.forOffering', { title: this.cartOfferings[0].title })
        : this.t('publicPage.checkoutV2.forOfferings', { count: this.cartOfferings.length });
    }
    return this.t(this.donationFrequency === 'monthly' ? 'publicPage.checkoutV2.monthlyDonation' : 'publicPage.checkoutV2.oneTimeDonation');
  }

  goToStep2(): void {
    if (this.blockEndedDonation()) return;
    if (!this.step1Valid) return;
    this.step = 2;
  }

  // ── Step 2 — donor details ───────────────────────────────────────
  name = '';
  email = '';
  phone = '';
  address = '';
  postalCode = '';
  idNumber = '';
  submitted = false;

  // Optional donor UX capabilities (2026-09-24) — both reuse existing,
  // already-supported backend fields (donations.is_anonymous, .note); see
  // donation.service.ts's own doc comments on each. Dedication starts
  // collapsed (dedicationEnabled=false) — an optional, secondary section,
  // never a required field.
  isAnonymous = false;
  dedicationEnabled = false;
  dedicationText = '';
  readonly DEDICATION_MAX_LENGTH = DONATION_DEDICATION_MAX_LENGTH;

  get donorFields(): DonorFieldsConfig {
    return { ...DEFAULT_DONOR_FIELDS, ...(this.draft?.donorFields ?? {}) };
  }

  get idDigits(): string {
    return this.idNumber.replace(/\D/g, '');
  }

  get isValidId(): boolean {
    const raw = this.idDigits;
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
    if (this.idDigits.length < 5) return 'idle';
    return this.isValidId ? 'valid' : 'invalid';
  }

  // ID number is optional in Checkout V2 (2026-09-27) — not gated behind
  // donorFields.showIdNumber (see the field's own template comment): empty
  // is always valid, a non-empty value must pass the checksum. Whether to
  // make it required is an explicit future business/product decision, not
  // inferred here.
  get idNumberValid(): boolean {
    return this.idDigits.length === 0 || this.isValidId;
  }

  get isValidEmail(): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim());
  }

  get step2Valid(): boolean {
    const df = this.donorFields;
    return this.name.trim().length > 1
      && this.isValidEmail
      && this.phone.trim().length >= 9
      && (!df.showAddress    || this.address.trim().length > 2)
      && (!df.showPostalCode || this.postalCode.trim().length >= 4)
      && this.idNumberValid;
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

  // ── Step 3 — payment / Donation+LowProfile lifecycle ────────────
  // Created exactly once per distinct set of financial terms (amount,
  // frequency, installments) — see canReuseExistingDonation(). Step3→2→3
  // navigation and donor-detail-only edits reuse the same donation/
  // LowProfile; changing the amount/frequency/duration after a LowProfile
  // was already created creates a NEW donation instead of silently
  // reusing a now-incompatible session — the old one is simply left as an
  // abandoned pending row, exactly as already happens today whenever a
  // donor abandons the existing redirect flow before completing payment
  // (see test-stale-pending-donations.js — an already-tolerated, already-
  // reconciled state, not new behavior).
  donationId: string | null = null;
  // CardCom's own hosted LowProfile checkout page (res.url — the same field
  // the proven redirect flow already uses), framed instead of navigated to.
  // No X-Frame-Options/CSP frame-ancestors on that page (confirmed via
  // curl). Styled via UIDefinition.CSSUrl — see donations.service.js and
  // cardcom-embed.css.
  hostedCheckoutUrl: SafeResourceUrl | null = null;
  // OpenFields path only (CHECKOUT_V2_OPENFIELDS_ENABLED) — the same
  // LowProfile POST /api/donations already returns as res.lowProfileId,
  // handed straight to OpenfieldsFormComponent's own [lowProfileId] input.
  lowProfileId: string | null = null;
  // offeringIds (2026-10-06 bug fix) -- a sorted, joined id string so two
  // DIFFERENT Offerings that happen to share the same minimumAmount (e.g.
  // Reward A ₪250 swapped for Reward B ₪250) are never mistaken for the
  // same financial selection: amount/frequency/installments alone would be
  // identical for both, which would otherwise let canReuseExistingDonation()
  // wrongly reuse Reward A's already-created Donation/LowProfile for
  // Reward B's checkout.
  private createdTermsSnapshot: { amount: number; currency: DonationCurrency; frequency: 'one-time' | 'monthly'; installments: number | null; offeringIds: string } | null = null;

  private get offeringIdsKey(): string {
    return this.cartOfferings.map(o => o.id).sort().join(',');
  }
  creatingDonation = false;
  createDonationError = '';

  // OpenFields payment lifecycle (2026-09-27, final revision) — CardCom's
  // own HandleSubmit succeeding (tokenize()===true) is NOT authoritative for
  // donations.status; only the webhook/GetLpResult/Gate-v1/markDonationPaid
  // pipeline in payment.handler.js ever writes 'paid'. The donor must never
  // see a donation declared successful before the backend itself confirms
  // it, but also must never be told it failed while the outcome is merely
  // still unknown — either would risk a duplicate charge (retrying after a
  // false "failed") or a false promise (celebrating before 'paid' is real).
  //   'idle'       — Step 3, ready for (or after a declined) submit attempt.
  //   'processing' — tokenize() in flight (the CardCom round-trip itself).
  //   'confirming' — HandleSubmit succeeded; polling GET
  //                  /api/donations/public/:id for the real backend status.
  //   'uncertain'  — the short foreground confirmation window elapsed with
  //                  the donation still 'pending' at our own DB (NOT
  //                  declared failed) — background polling continues
  //                  quietly in case it resolves while the drawer stays
  //                  open; never re-enables payment while in this state.
  //   'paid'       — backend confirmed 'paid' — inline Thank You replaces
  //                  Step 3's content (see the template).
  verifiedMethod?: string | null;
  paymentState: 'idle' | 'processing' | 'confirming' | 'uncertain' | 'paid' = 'idle';
  // Populated once available (either immediately with 'paid', or via the
  // quiet post-paid poll below) — drives the inline receipt link/action.
  receiptId: string | null = null;
  // Frozen the instant payment is confirmed (2026-10-06 bug fix) -- see its
  // own assignment site's doc comment for exactly why the success screen
  // cannot just keep reading the live chargeAmount/isRewardMode/
  // cartOfferings getters after that point.
  private paidSnapshot: { amount: number; currency: DonationCurrency; isRewardMode: boolean; offeringTitles: string[] } | null = null;

  private confirmation?: PaymentSubscription;

  private receiptPollTimer: ReturnType<typeof setTimeout> | null = null;
  private receiptPollAttempts = 0;
  private readonly RECEIPT_POLL_INTERVAL_MS = 3000;
  private readonly RECEIPT_POLL_MAX_ATTEMPTS = 20;

  get formattedChargeAmount(): string {
    return formatMoney(this.chargeAmount, this.currency);
  }

  // Success screen only -- prefers the frozen paidSnapshot over the live
  // chargeAmount/isRewardMode getters once payment is confirmed (see
  // paidSnapshot's own doc comment). A Reward purchase is explicitly NOT
  // framed as "your donation" (product requirement, 2026-10-06) -- the
  // donor bought a Reward, not a plain one-time gift, even though the
  // payment rail underneath still correctly uses one-time payment
  // semantics for it. Combining a Reward with an additional separate
  // donation amount in the same checkout isn't a supported flow today (see
  // isRewardMode/chargeAmount's own doc comments), so there is no mixed
  // case to word here yet.
  get successMessage(): string {
    const snap = this.paidSnapshot;
    const amount = formatMoney(snap?.amount ?? this.chargeAmount, snap?.currency ?? this.currency);
    if (snap?.isRewardMode) {
      return snap.offeringTitles.length === 1
        ? this.t('publicPage.checkoutV2.purchaseReceivedTitle', { title: snap.offeringTitles[0], amount })
        : this.t('publicPage.checkoutV2.purchaseReceived', { amount });
    }
    return this.t('publicPage.checkoutV2.donationReceived', { amount });
  }

  // A genuine CardCom-side decline (HandleSubmit IsSuccess=false) — the
  // LowProfile session itself is still valid (OpenfieldsFormComponent's own
  // transactionStarted guard resets on every terminal outcome, confirmed
  // against its tokenize()), so this deliberately does NOT create a new
  // Donation/LowProfile: same donationId/lowProfileId, donor fixes their
  // card details and tries again on the exact same OpenFields session.
  private resetAfterCardComDecline(): void {
    this.paymentState = 'idle';
    this.createDonationError = 'התשלום לא הושלם. בדקו את פרטי הכרטיס ונסו שוב.';
  }

  // A definitive backend-side failure signal (donations.status='failed') —
  // unlike a CardCom decline, this means something is wrong with this
  // donation/LowProfile itself; same "don't retry the same spent
  // LowProfile" semantics as onHostedCheckoutMessage's own failure branch.
  private resetAfterBackendFailure(): void {
    this.clearConfirmPoll();
    this.paymentState = 'idle';
    this.lowProfileId = null;
    this.hostedCheckoutUrl = null;
    this.donationId = null;
    this.createdTermsSnapshot = null;
    this.createDonationError = 'התשלום נכשל, נסו שוב';
    this.step = 2;
  }

  private clearConfirmPoll(): void {
    this.confirmation?.unsubscribe();
  }

  private startPaymentConfirmation(): void {
    this.paymentState = 'confirming';
    this.pollConfirmation();
  }

  private pollConfirmation(): void {
    if (!this.donationId) return;
    const donationId = this.donationId;
    this.confirmation?.unsubscribe();
    this.confirmation = paymentConfirmation(this.donationService, donationId).subscribe(update => {
      if (this.donationId !== donationId) return;
      if (!update.result) { this.paymentState = update.state === 'uncertain' ? 'uncertain' : 'confirming'; return; }
      const res = update.result;
      if (this.draft.id) this.donationService.clearPayment(this.draft.id, donationId);
        if (res.status === 'paid') {
          this.verifiedMethod = res.verified_payment_method;
          this.paymentState = 'paid';
          this.receiptId = res.receipt_id;
          // Freeze the success screen's own numbers BEFORE emitting
          // paymentSucceeded below -- that event is exactly what tells the
          // parent to clear the just-bought offering out of
          // cartOfferingIds, which flows straight back into this
          // component's own [cartOfferings] @Input() on the very next
          // change detection tick (same component instance, drawer stays
          // open showing this success screen). Without this snapshot,
          // chargeAmount/isRewardMode would already have gone back to 0/
          // false by the time the template renders them, showing "תרומתך
          // בסך ₪0 התקבלה" for a ₪250 Reward purchase that had in fact
          // already succeeded.
          this.paidSnapshot = {
            amount: this.chargeAmount,
            currency: this.currency,
            isRewardMode: this.isRewardMode,
            offeringTitles: this.cartOfferings.map(o => o.title),
          };
          this.paymentSucceeded.emit({ offeringIds: this.cartOfferings.map(o => o.id) });
          if (!res.receipt_id) this.scheduleQuietReceiptPoll(donationId);
          return;
        }
        if (res.status === 'failed') {
          this.resetAfterBackendFailure();
          return;
        }
    });
  }

  private scheduleQuietReceiptPoll(donationId: string): void {
    this.receiptPollTimer = setTimeout(() => this.pollQuietReceipt(donationId), this.RECEIPT_POLL_INTERVAL_MS);
  }

  private pollQuietReceipt(donationId: string): void {
    if (this.donationId !== donationId) return;
    this.donationService.getStatus(donationId).subscribe({
      next: (res) => {
        if (this.donationId !== donationId) return;
        if (res.receipt_id) { this.receiptId = res.receipt_id; return; }
        this.receiptPollAttempts++;
        if (this.receiptPollAttempts < this.RECEIPT_POLL_MAX_ATTEMPTS) this.scheduleQuietReceiptPoll(donationId);
      },
      error: () => {
        this.receiptPollAttempts++;
        if (this.receiptPollAttempts < this.RECEIPT_POLL_MAX_ATTEMPTS) this.scheduleQuietReceiptPoll(donationId);
      },
    });
  }

  private canReuseExistingDonation(): boolean {
    if (!this.donationId || !this.createdTermsSnapshot) return false;
    if (CHECKOUT_V2_OPENFIELDS_ENABLED ? !this.lowProfileId : !this.hostedCheckoutUrl) return false;
    const s = this.createdTermsSnapshot;
    return s.amount === this.chargeAmount
      // A snapshot without a currency predates multi-currency: ILS.
      && (s.currency ?? 'ILS') === this.currency
      && s.frequency === this.donationFrequency
      && s.installments === (this.donationFrequency === 'monthly' ? this.selectedInstallments : null)
      && s.offeringIds === this.offeringIdsKey;
  }

  guestTermsAccepted = false;

  async goToStep3(): Promise<void> {
    if (this.blockEndedDonation()) return;
    if (environment.legalReview && !localStorage.getItem('token') && !this.guestTermsAccepted) {
      this.createDonationError = "יש לאשר את תנאי השימוש לפני המשך הבדיקה.";
      return;
    }
    this.submitted = true;
    if (!this.step2Valid || this.creatingDonation) return;
    if (!this.selectedMethod) { this.createDonationError = 'יש לבחור אמצעי תשלום זמין.'; return; }
    const campaignId = this.draft.id;
    if (campaignId) {
      this.creatingDonation = true;
      const previous = await this.donationService.previousPayment(campaignId);
      this.creatingDonation = false;
      if (previous) {
        this.createDonationError = previous === 'paid'
          ? 'ניסיון התשלום הקודם כבר הושלם בהצלחה.'
          : 'קיים ניסיון תשלום שממתין לאישור. יש לבדוק שוב לפני ניסיון נוסף.';
        return;
      }
    }
    if (this.canReuseExistingDonation() && this.selectedMethod !== 'card') {
      this.createDonationError = 'כבר נפתח תשלום בכרטיס. יש לסגור את ניסיון התשלום לפני החלפת האמצעי.';
      return;
    }
    if (this.canReuseExistingDonation()) {
      this.step = 3;
      return;
    }
    if (!this.selectedMethod) { this.createDonationError = 'יש לבחור אמצעי תשלום זמין.'; return; }
    this.createDonationAndAdvance();
  }

  private createDonationAndAdvance(): void {
    if (!this.draft?.id) {
      this.createDonationError = 'לא ניתן לעבד תשלום — הקמפיין אינו פעיל';
      return;
    }

    this.creatingDonation = true;
    this.createDonationError = '';
    const df = this.donorFields;

    this.donationService.create({
      paymentMethod: this.selectedMethod,
      ...(environment.legalReview && this.guestTermsAccepted && { termsAcceptance: { version: '1.0-review-contact', accepted: true } }),
      campaignId: this.draft.id,
      donor: {
        name:       this.name.trim(),
        email:      this.email.trim(),
        phone:      this.phone.trim(),
        // Optional in Checkout V2 regardless of df.showIdNumber (see the
        // Step 2 field's own template comment) — this.idDigits is '' when
        // not entered, matching the existing empty-string convention below.
        idNumber:   this.idDigits,
        address:    df.showAddress    ? this.address.trim()               : '',
        postalCode: df.showPostalCode ? this.postalCode.trim()            : '',
        isAnonymous: this.draft.layout.allowAnonymousDonations !== false && this.isAnonymous,
      },
      amount: this.chargeAmount,
      // ILS is sent as absent, exactly as before multi-currency.
      ...(this.currency !== 'ILS' ? { currency: this.currency } : {}),
      rewards: this.cartOfferings.map(o => ({
        id:            o.id,
        title:         o.title,
        minimumAmount: o.minimumAmount ?? 0,
      })),
      utmParams: this.captureUtmParams(),
      recurring: this.donationFrequency === 'monthly' || undefined,
      installments: this.donationFrequency === 'monthly' ? (this.selectedInstallments ?? undefined) : undefined,
      ambassadorId: this.ambassador?.id || undefined,
      // embedded:true — signals the backend this is Checkout V2's own Step
      // 3 (not a plain redirect-flow donation), which also applies the
      // UIDefinition CSS/donor-field styling (see donations.service.js).
      // The response always includes both res.url and res.lowProfileId;
      // which one is actually used below depends on
      // CHECKOUT_V2_OPENFIELDS_ENABLED.
      embedded: true,
      note: this.dedicationEnabled ? (this.dedicationText.trim() || undefined) : undefined,
    }).subscribe({
      next: (res) => {
        if (res.redirect && this.donationFrequency !== 'monthly') {
          try { this.donationService.redirectToCardcom(this.draft.id!, res); }
          catch { this.creatingDonation = false; this.createDonationError = 'לא ניתן להמשיך לתשלום. בדקו את מצב התרומה.'; }
          return;
        }
        this.creatingDonation = false;
        if (CHECKOUT_V2_OPENFIELDS_ENABLED) {
          if (!res.lowProfileId) {
            this.createDonationError = 'שגיאה בהכנת התשלום, נסו שוב';
            return;
          }
          this.lowProfileId = res.lowProfileId;
        } else {
          if (!res.url) {
            this.createDonationError = 'שגיאה בהכנת התשלום, נסו שוב';
            return;
          }
          this.hostedCheckoutUrl = this.sanitizer.bypassSecurityTrustResourceUrl(res.url);
        }
        this.donationId = res.donationId;
        this.createdTermsSnapshot = {
          amount: this.chargeAmount,
          currency: this.currency,
          frequency: this.donationFrequency,
          installments: this.donationFrequency === 'monthly' ? this.selectedInstallments : null,
          offeringIds: this.offeringIdsKey,
        };
        // Parity with the old modal's onSubmit(): fired once, right at the
        // moment checkout hands off to payment — there it's immediately
        // before the CardCom redirect, here it's immediately before Step 3
        // (the embedded equivalent of that same handoff).
        this.analytics.trackEvent('donation_started', {
          value:         this.chargeAmount,
          currency:      this.currency,
          campaign_name: this.draft.title,
          campaign_id:   this.draft.id,
        });
        this.step = 3;
      },
      error: (err) => {
        if (err.error?.error === 'TERMS_ACCEPTANCE_REQUIRED') {
          this.createDonationError = "יש לאשר את תנאי השימוש בקישור שבטופס ולנסות שוב.";
          this.creatingDonation = false;
          return;
        }
        this.creatingDonation = false;
        this.createDonationError = err?.error?.error || 'שגיאה בעיבוד הבקשה, נסו שנית';
      },
    });
  }

  // Hosted-iframe path (CHECKOUT_V2_OPENFIELDS_ENABLED=false): no
  // submitPayment()/external CTA for Step 3 — CardCom's own hosted page has
  // its own real submit button (styled via cardcom-embed.css to match
  // .cv2-cta, never hidden — see donations.service.js's own doc comment on
  // why). There is no supported way to trigger it from outside the iframe,
  // and there must never be a second, competing Hamonym button there.
  // Payment completion is entirely CardCom's own SuccessRedirectUrl/
  // FailedRedirectUrl → /api/donations/return, exactly as the pre-Checkout-
  // V2 redirect flow already worked — webhook remains the only thing that
  // ever writes donations.status='paid'.
  //
  // OpenFields path (CHECKOUT_V2_OPENFIELDS_ENABLED=true): unlike the hosted
  // page, OpenfieldsFormComponent has no button of its own — Hamonym owns
  // the surrounding UI, so this IS the one Hamonym-side payment button, same
  // as OpenfieldsFormComponent's other two consumers (Settings/org
  // registration) already do via their own tokenize()-calling buttons.
  //
  // 2026-09-27 (final revision) — a true HandleSubmit success no longer
  // navigates anywhere by itself; it starts startPaymentConfirmation(),
  // which polls the backend's own public status endpoint and only declares
  // success once donations.status is actually 'paid'. See paymentState's
  // own doc comment for the full state machine and why "declared failed"
  // and "outcome still unknown" are kept strictly separate (retrying after
  // a false "failed" is exactly how a duplicate charge would happen).
  async submitOpenFieldsPayment(): Promise<void> {
    if (this.paymentState !== 'idle' || !this.openfieldsForm) return;
    const campaignId = this.draft.id;
    const donationId = this.donationId;
    if (!campaignId || !donationId) return;
    if (!this.donationService.beginPayment(campaignId, donationId)) {
      this.createDonationError = 'קיים ניסיון תשלום שממתין לאישור. יש לבדוק שוב לפני ניסיון נוסף.';
      return;
    }
    this.paymentState = 'processing';
    this.createDonationError = '';
    const form = this.openfieldsForm;
    const outcome = await form.tokenize().then(() => form.lastOutcome, () => 'uncertain' as const);

    if (outcome === 'idle' || outcome === 'declined') {
      this.donationService.clearPayment(campaignId, donationId);
      this.resetAfterCardComDecline();
      return;
    }
    this.startPaymentConfirmation();
  }

  finishSuccess(): void {
    this.close();
  }

  // ── Navigation / close ───────────────────────────────────────────
  goBack(): void {
    if (this.step > 1 && this.paymentState === 'idle') this.step = (this.step - 1) as 1 | 2;
  }

  close(): void {
    if (this.presentation === 'drawer') this.checkoutDialog?.nativeElement.close();
    if (this.presentation === 'drawer') document.body.style.overflow = '';
    this.closed.emit();
  }

  onOverlayClick(event: MouseEvent): void {
    // No backdrop to click in page mode — the "overlay" element there is
    // just the plain page background, not a dismissible scrim.
    if (this.presentation !== 'drawer') return;
    // A charge is either mid-flight or its result isn't known yet — closing
    // now wouldn't stop it, it would just make the donor think they can
    // safely try again elsewhere. See paymentState's own doc comment.
    if (this.paymentState === 'processing' || this.paymentState === 'confirming') return;
    if ((event.target as HTMLElement).classList.contains('cv2-overlay')) {
      this.close();
    }
  }
}
