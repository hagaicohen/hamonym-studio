import { checkoutChoices, resolveChoice, PaymentMarkComponent, PaymentMarksComponent } from '../../../shared/payment-marks.component';
import { STUDIO_PUBLIC_ACTIONS } from '../../studio-public-actions';
import { CAMPAIGN_ENDED } from '../../../shared/mobile-donation';
import { DonationBoxComponent } from '../public-page/cards/donation-box.component';
import { CardData, safeLink } from '../public-page/cards/card-format';
import { StudioEmbeddedPaymentComponent } from '../../studio-embedded-payment.component';
import { StudioPaymentSession } from '../../studio-checkout';
import { RewardResponsibilityNoticeComponent } from '../../../shared/components/reward-responsibility-notice/reward-responsibility-notice.component';
import { AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, HostListener, ElementRef, OnDestroy, OnInit, inject, input, output, signal, viewChild } from '@angular/core';
import { CartStoreService } from './cart-store.service';
import { PublicPartsService } from '../public-page/parts/public-parts.service';
import { CartIconComponent } from './cart-icon.component';
import { CART_KIND_LABEL, CartEntry, DonationAmbassador, lineTotal } from './cart.types';
import { LegalNoticeComponent } from '../../../../../legal/legal-notice.component';
import { STUDIO_CHECKOUT } from '../../studio-checkout';
import { ToastService } from '../../../../../core/services/toast.service';
import type { Subscription } from 'rxjs';
import { paymentConfirmation } from '../../../shared/components/checkout-v2/payment-confirmation';
import { clearDrawerReturn, drawerReturn, paymentSelection, saveDrawerReturn, type DrawerReturn } from '../../studio-payment-return';
import { DONATION_DEDICATION_MAX_LENGTH, DonationService, type DonationPayload } from '../../../services/donation.service';

/** Shared checkout UI. Only the public host supplies the real payment command. */
@Component({
  selector: 'ham-cart-dialog',
  standalone: true,
  imports: [PaymentMarkComponent, PaymentMarksComponent, LegalNoticeComponent, DonationBoxComponent, RewardResponsibilityNoticeComponent, CartIconComponent, StudioEmbeddedPaymentComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./cart-dialog.component.css', '../../../shared/donation-switch.css'],
  styles: [`:host{display:contents}
    .guided-info{padding:14px 20px;display:flex;align-items:center;gap:12px;border-bottom:1px solid #d9e3ed}
    .guided-info img{width:64px;height:48px;border-radius:6px;object-fit:cover}
    .guided-info small{display:block;margin-top:4px}
    #hamUnifiedCartDialog .ham-cart-summary.guided-totals{
      margin:0 7px 12px;padding:13px 13px 10px;border-radius:8px;background:#f0f6f1
    }
    #hamUnifiedCartDialog .guided-totals>div{
      display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;
      min-height:29px;font-size:13px;color:#52616b;overflow-wrap:anywhere
    }
    #hamUnifiedCartDialog .guided-totals>div:first-child{border-bottom:1px solid #dce6df;padding-bottom:7px;margin-bottom:4px}
    #hamUnifiedCartDialog .guided-totals strong,#hamUnifiedCartDialog .guided-lines .ham-cart-row-bottom>b{
      color:#142c40;font-size:14px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap
    }
    #hamUnifiedCartDialog .guided-totals strong{display:flex;align-items:baseline;gap:4px;justify-self:end;font-weight:500}
    #hamUnifiedCartDialog .guided-totals>div:first-child strong{color:#206b54;font-size:18px;font-weight:700}
    #hamUnifiedCartDialog .guided-totals small,#hamUnifiedCartDialog .guided-totals .monthly-unit{
      font-size:12px;font-weight:400;color:#64717b
    }
    #hamCartCheckoutForm.direct-fields :is(input[name=fullName],input[name=phone],input[name=email],textarea[name=dedication]){
      --field-bg:#eaf1fc;background:var(--field-bg);border:1px solid #d4dce2;border-radius:8px;
      color:#142c40;font-weight:600;font-size:13px;padding:13px 12px
    }
    #hamCartCheckoutForm.direct-fields textarea[name=dedication]{--field-bg:#fff}
    #hamCartCheckoutForm.direct-fields input:is([name=fullName],[name=phone],[name=email]):is(:autofill,:-webkit-autofill){
      box-shadow:inset 0 0 0 1000px var(--field-bg);-webkit-text-fill-color:#142c40
    }
    #hamCartCheckoutForm.direct-fields :is(input[name=fullName],input[name=phone],input[name=email],textarea[name=dedication]):focus,
    .method-return button:focus-visible{border-color:#589bd0;outline:2px solid #b6daf5;outline-offset:1px}
    .method-return{margin-top:11px;border:1px solid #dce5e9;border-radius:8px;background:#eff4f8;padding:12px;text-align:right}
    .method-return p{margin:0 0 9px;font-size:12px;color:#52616b;line-height:1.6}
    .method-return button{width:100%;min-height:44px;display:flex;align-items:center;justify-content:center;gap:7px;
      border:1px solid #aac4d5;border-radius:6px;background:white;color:#096b9e;font:inherit;font-weight:600;font-size:13px;cursor:pointer}
    .method-return svg{flex:none;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
    .method-return button:hover{background:#e9f4fa}
    .method-return button:disabled{opacity:.65;cursor:wait}
    .direct-progress{display:flex;align-items:center;justify-content:center;gap:10px;min-height:48px;
      font-size:14px;line-height:1.45;font-weight:600;text-align:center;color:#206b54;overflow-wrap:anywhere}
    .direct-progress.pending{background:#eff4f8;color:#354f65;border-radius:8px}
    .ham-cart-footer .method-return{width:100%;margin:0;box-sizing:border-box}
    .direct-progress.busy::before{content:"";flex:0 0 26px;height:26px;box-sizing:border-box;
      border:4px solid #c4e3d7;border-top-color:currentColor;border-right-color:currentColor;
      border-radius:50%;animation:drawerSpin .75s linear infinite}
    @keyframes drawerSpin{to{transform:rotate(360deg)}}
    @media(max-width:420px){.direct-progress{min-height:52px;font-size:13px;gap:8px}}
    @media(prefers-reduced-motion:reduce){.direct-progress.busy::before{animation:none}}
    .guided-mode{display:flex;gap:10px;margin-bottom:16px}
    .guided-mode button{font:inherit;color:inherit;padding:10px;border:1px solid #d9e3ed;background:white;border-radius:9px}
    .guided-mode button[aria-pressed=true]{color:#0064b8;border-color:currentColor}
  `],
  template: `
<dialog #dialog id="hamUnifiedCartDialog" class="ham-cart-panel" [class.ham-cart-donation]="mode() === 'amount'" [attr.aria-label]="mode() === 'amount' ? 'בחרו סכום לתרומה' : 'סל הקניות של הקמפיין'"
  (click)="onBackdrop($event)" (cancel)="onCancel($event)" (close)="closed.emit()">
  <div class="ham-cart-shell" dir="rtl">
    <header class="ham-cart-top">
      @if (mode() === 'amount') { <h2 class="ham-donate-title">בחרו סכום לתרומה</h2> } @else {
      <div class="ham-cart-heading">
        <span class="ham-cart-mark"><ham-cart-icon /></span>
        <div><small>HAMONYM · סל משותף</small><h2>{{ mode() === 'cart' ? 'סל הקניות שלי' : 'סיכום ומעבר לתשלום' }}</h2></div>
      </div>
      }
      <button type="button" class="ham-cart-close" data-ham-cart-close [disabled]="submitting()" [attr.aria-label]="canReturnToMethods ? 'חזרה לפרטי התרומה' : 'סגירת הסל'" (click)="close()">×</button>
    </header>

    <div class="ham-cart-body">
      @if (payment?.guided; as guided) {
        @let campaign=guided.draft();
        <div class="guided-info">
          @if (campaign.coverImageUrl) {<img [src]="campaign.coverImageUrl" alt="">}
          <div><strong>{{campaign.title}}</strong>
            @if(campaign.showEntityName && campaign.entityName){<small>{{campaign.entityName}}</small>}
            @if(mode()==='amount' && !donationAmbassador() && guided.ambassadorName()){<small>דרך {{guided.ambassadorName()}}</small>}
          </div>
        </div>
      }
      @if (mode() === 'amount') {
        <div class="ham-donation-body" data-ambassador-donation-drawer>
          @if (donationAmbassador(); as ambassador) {
            <div class="ham-donation-attribution">
              <span class="ham-donation-avatar">
                @if (photo(ambassador.photo); as source) { <img [src]="source" alt=""> }
                @else { {{ initials(ambassador.name) }} }
              </span>
              <div><strong>התרומה שלכם באמצעות {{ ambassador.name }}</strong>
                <small>שגריר בקמפיין ״{{ ambassador.campaignTitle }}״</small></div>
            </div>
          }
          @if (guidedPicker && payment?.guided?.monthlyAllowed()) {
            <div class="guided-mode">
              <button type="button" [attr.aria-pressed]="!monthly" (click)="frequency(false)">חד־פעמית</button>
              <button type="button" [attr.aria-pressed]="monthly" (click)="frequency(true)">חודשית</button>
            </div>
          }
          <h3 class="ham-donation-label">סכום התרומה</h3>
          <div ham-donation-box #donationAmounts [inDrawer]="true" [donate]="amountSettings"
            (click)="chooseAmount($event)" (input)="updateAmount()"></div>
          @if(guidedPicker && amountValid){
            <p>{{monthly?'תרומה חודשית':'תרומה חד־פעמית'}} · {{money(chosenPrice)}}
              @if(monthly){ {{term ? 'למשך '+term+' חודשים' : 'עד לביטול'}} }
            </p>
          }
          @if (feedback()) { <p role="alert">{{ feedback() }}</p> }
        </div>
      } @else if (mode() === 'cart') {
        <div class="ham-cart-lines" [class.guided-lines]="!!payment?.guided">
          @for (x of cart.entries(); track x.uid; let i = $index) {
            <article class="ham-cart-row">
              <div class="ham-cart-row-kind">{{ kindLabel[x.kind] || 'פריט' }}</div>
              <div class="ham-cart-row-main">
                <div class="ham-cart-row-head">
                  <strong>{{ x.title }}</strong>
                  <button type="button" [attr.data-ham-cart-remove]="i" [attr.aria-label]="'הסר ' + x.title" title="הסר" (click)="cart.remove(i); render()">×</button>
                </div>
                @if (x.ambassadorName) { <small class="ham-cart-attribution">התרומה משויכת לשגריר {{ x.ambassadorName }}</small> }
                <small>{{ x.info || '' }}{{ x.kind === 'race' ? ' · ' + x.qty + ' משתתפים' : '' }}</small>
                <div class="ham-cart-row-bottom">
                  @if (x.kind === 'reward') {
                    <div class="ham-cart-qty" aria-label="כמות">
                      <button type="button" aria-label="הפחת כמות" (click)="cart.changeQty(i, -1); render()">−</button>
                      <b>{{ x.qty }}</b>
                      <button type="button" aria-label="הגדל כמות" (click)="increaseQuantity(i)">+</button>
                    </div>
                  } @else {
                    <span class="ham-cart-unit">{{ unitLabel(x) }}</span>
                  }
                  <b>{{ money(total(x)) }}</b>
                </div>
              </div>
            </article>
          } @empty {
            <div class="ham-cart-empty">
              <span><ham-cart-icon /></span>
              <h3>הסל שלכם ריק</h3>
              <p>בחרו תרומה, תשורה או הרשמה למירוץ והפריטים יופיעו כאן.</p>
            </div>
          }
        </div>
        <div class="ham-cart-summary" [class.guided-totals]="!!payment?.guided">
          @if(payment?.guided){
            <div><span>לתשלום כעת</span><strong>{{money(cart.dueNow())}}</strong></div>
            @if(cart.grandTotal()>cart.dueNow()){
              <div><span>יתרת חיובים בתשלומים קצובים</span><strong>{{money(cart.grandTotal()-cart.dueNow())}}</strong></div>
            }
          }
          <div><span>תשלום חד־פעמי</span><strong>{{ money(oneTimeAmount()) }}</strong></div>
          @for (group of paymentGroups(); track group.id) {
            @if (!group.id.startsWith('once:')) {
              <div>
                <span>{{ group.title }}</span>
                @if (payment?.guided) {
                  <strong><span class="monthly-unit">לחודש</span><bdi>{{ money(group.amount) }}</bdi></strong>
                } @else {
                  <strong>{{ money(group.amount) }} לחודש</strong>
                }
              </div>
            }
          }
          @if (cart.hasRecurring()) {
            <small>החיובים החודשיים הבאים יתבצעו בהתאם לתקופה שנבחרה.</small>
          }
        </div>
      } @else if (mode() === 'payment') {
        <div class="ham-cart-checkout ham-cart-secure-payment">
          @if (paymentState() !== 'paid' && paymentState() !== 'failed') {
            <div class="ham-cart-checkout-breakdown"><span>לתשלום כעת</span><strong>{{ money(paymentAmount()) }}</strong></div>
          }
          @if (session(); as current) { <app-studio-embedded-payment [drawerProgress]="direct" [session]="current" [donor]="donorValue()!" [recurring]="paymentRecurring()" [mixed]="cart.hasRecurring()" (changed)="paymentChanged($event)" (locked)="submitting.set($event)" /> }
        </div>
      }
      @if (mode() === 'checkout' || (direct && mode() === 'payment')) {
        <div class="ham-cart-checkout" [style.display]="mode() === 'payment' ? 'none' : null">
          <button type="button" class="ham-cart-back" [disabled]="submitting() || verifying()" data-ham-cart-back (click)="setMode('cart')">→ חזרה לסל</button>
          @if(paymentGroups().length>1){<p>הסל כולל חיובים נפרדים. משלימים כל חיוב בנפרד:</p><div class="ham-payment-groups">@for(group of paymentGroups();track group.id){<button type="button" [disabled]="submitting() || verifying()" [attr.aria-pressed]="selectedGroup()===group.id" (click)="chooseGroup(group.id)">{{group.title}} · {{money(group.amount)}}</button>}</div>}
          @for (entry of selectedEntries(); track entry.uid) {
            @if (entry.ambassadorName) { <p class="ham-cart-attribution">התרומה משויכת לשגריר {{ entry.ambassadorName }} · {{ money(entry.price * entry.qty) }}</p> }
          }
          <p>פרטי הקשר להזמנה</p>
          <form #checkoutForm id="hamCartCheckoutForm" class="ham-cart-form" [class.direct-fields]="direct" [attr.inert]="direct && (submitting() || verifying()) ? '' : null"
            (submit)="$event.preventDefault(); onFormSubmit()">
            @if (payment && !payment.preview) { <app-legal-notice context="donation" [nativeGuestValidation]="true" /> }
            <label>שם מלא<input autocomplete="name" name="fullName" required minlength="2" [value]="donorValue()?.name || ''" placeholder="שם פרטי ומשפחה"></label>
            <label>טלפון<input type="tel" autocomplete="tel" name="phone" required minlength="7" [value]="donorValue()?.phone || ''" placeholder="050-0000000"></label>
            <label>דוא״ל לקבלת סיכום<input type="email" autocomplete="email" name="email" required [value]="donorValue()?.email || ''" placeholder="name@example.com"></label>
            @if (selectedEntries().some(isMonthly)) { <label>מספר חיובים חודשיים (לא חובה)<input #months name="months" type="number" min="1" max="60" [value]="monthlyMonths()" placeholder="עד לביטול" (input)="setMonths(months.value)"><small>השאירו ריק לתרומה חודשית עד לביטול.</small></label> }
            @if (privacyAllowed) {
              <label class="ham-cart-private">
                <input type="checkbox" role="switch" class="donation-switch" name="isAnonymous" [checked]="anonymous()" (change)="setAnonymous($any($event.target).checked)">
                הציגו את התרומה כאנונימית
              </label>
              @if (anonymous()) { <small>השם והברכה לא יוצגו לציבור. פרטי הקבלה יישמרו.</small> }
            }
            @if (hasDonation()) {
              <label>ברכה לתרומה (אופציונלי)
                <textarea name="dedication" rows="3" [attr.maxlength]="dedicationLimit"
                  [value]="dedications()[selectedGroup()] ?? ''"
                  (input)="updateDedication($event)" placeholder="כתבו ברכה לתרומה"></textarea>
              </label>
            }
            @if (payment && !payment.preview && !returnMethods()) {
              <ham-payment-marks [source]="payment.availability?.()" [amount]="selectedAmount()"
                [currency]="payment.currency || 'ILS'" [monthly]="cart.hasRecurring()"
                [choice]="selectedMethod()" [attr.aria-busy]="direct && submitting()" [disabled]="submitting() || verifying() || (direct && payment.enabled?.() === false)" (choose)="chooseMethod($event)" />
            }
          </form>
          @if (direct) {
            <div class="direct-progress" role="status" aria-live="polite" aria-atomic="true" [class.busy]="!!progressText()" [class.pending]="verifying() && !returnMethods() && !progressText()">
              @if (progressText(); as text) { {{ text }} }
              @else if (payment?.enabled?.() === false) { התשלום אינו זמין כרגע. }
              @else if (verifying() && !returnMethods()) { טרם התקבל אישור תשלום }
              @else { בחרו אמצעי תשלום להמשך }
            </div>
          }
          @if (direct && verifying()) {
            <div class="method-return">
              @if (returnMessage()) { <p role="status">{{ returnMessage() }}</p> }
              @if (returnMethods(); as methods) {
                <ham-payment-marks [source]="payment?.availability?.()" [amount]="selectedAmount()"
                  [currency]="payment?.currency || 'ILS'" [monthly]="cart.hasRecurring()"
                  [allowedMethods]="methods" [choice]="returnChoice()" [attr.aria-busy]="checking()"
                  [disabled]="checking() || payment?.enabled?.() === false"
                  (choose)="changeMethod($event)" />
              } @else {
              <button type="button" [disabled]="checking()" [attr.aria-busy]="checking()" (click)="changeMethod()">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h15l-4-4m4 4-4 4M20 17H5l4-4m-4 4 4 4"/></svg>
                {{ pendingReturn?.resumeTicket ? 'בחירת אמצעי תשלום אחר' : 'בדיקת מצב התשלום' }}
              </button>
              }
            </div>
          }
          <div class="ham-cart-checkout-breakdown"><span><ham-payment-mark [method]="selectedMethod()" /> לתשלום כעת · {{ selectedCount() }} פריטים</span><strong>{{ money(selectedAmount()) }}</strong></div>

        </div>
      }
    </div>

    @if (cart.entries().some(isReward)) { <div class="ham-reward-responsibility"><app-reward-responsibility-notice /></div> }
    @if (feedback()) {
      <div #feedbackBox class="ham-cart-feedback">
        <span role="status">{{ feedback() }}</span>
      </div>
    }

    @if (mode() !== 'cart' && mode() !== 'amount' && payment && !payment.preview) { <p class="ham-cart-security">תשלום מאובטח באמצעות Cardcom. מספר הכרטיס ו־CVV מוזנים בשדות המאובטחים של Cardcom בלבד.</p> }
    @if (!direct || mode() !== 'checkout') {
    <footer class="ham-cart-footer">
      @if (mode() === 'amount') {
        <div class="ham-donation-submit">
          <button class="ham-cart-primary" type="button" [disabled]="!amountValid" (click)="continueDonation(guidedPicker)">ממשיכים לתרומה</button>
          @if(guidedPicker){<button class="ham-cart-secondary" type="button" [disabled]="!amountValid" (click)="continueDonation()">הוספה לסל</button>}
          @if (donationAmbassador()) { <small>התרומה תשויך לשגריר הנבחר</small> }
        </div>
      } @else if (mode() === 'cart') {
        <button class="ham-cart-secondary" type="button" data-ham-cart-close (click)="close()">המשך בקמפיין</button>
        <button class="ham-cart-primary" type="button" data-ham-cart-checkout [disabled]="cart.entries().length === 0" (click)="setMode('checkout')">מעבר לתשלום <span>←</span></button>
      } @else if (mode() === 'payment') {
        @if(paymentState()==='paid' && cart.entries().length){<button class="ham-cart-primary" type="button" (click)="backAfterFailure()">המשך ליתר החיובים בסל</button>}
        @if (direct && verifying() && !submitting() && session()?.resumeTicket) {
          <div class="method-return">
            <button type="button" (click)="backAfterFailure(); changeMethod()">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h15l-4-4m4 4-4 4M20 17H5l4-4m-4 4 4 4"/></svg>
              בחירת אמצעי תשלום אחר
            </button>
          </div>
        } @else if (paymentState() !== 'paid' && !submitting() && (direct || !verifying())) { <button class="ham-cart-secondary" type="button" (click)="backAfterFailure()">חזרה לפרטי התרומה</button> }
        @else { <button class="ham-cart-secondary" type="button" (click)="close()">{{ paymentState() === 'paid' ? 'חזרה לקמפיין' : 'סגירה וחזרה לקמפיין' }}</button> }
      } @else {
        <button class="ham-cart-primary" type="button" data-ham-cart-finish [disabled]="!payment || payment.enabled?.() === false || submitting() || !cart.entries().length" [attr.title]="payment?.enabled?.() === false ? 'יש לפרסם את הקמפיין לפני שניתן לתרום לו' : null" [attr.aria-busy]="submitting()" (click)="finish()">מעבר לתשלום</button>
      }
    </footer>
    }
  </div>
</dialog>`
})
export class CartDialogComponent implements OnInit, AfterViewInit, OnDestroy {
  private redirected = false;
  private redirectedAttempt?: DrawerReturn;
  private confirmation?: Subscription;
  private readonly api = inject(DonationService);
  readonly verifying = signal(false);
  get direct(): boolean { return !!this.payment?.guided && !this.payment.preview; }

  // A return URL (including browser Back) is not proof of a failed charge.
  private resumeAttempt(attempt?: DrawerReturn): void {
    const campaign = this.payment?.guided?.draft().id;
    if (!this.direct || !campaign || this.verifying()) return;
    const saved = attempt ?? drawerReturn(campaign);
    if (!saved) return;
    const item = this.cart.entries().find(entry => saved.entries.includes(entry.uid));
    if (!item) return;
    this.group.set(this.entryPaymentGroup(item));
    this.donor = saved.donor;
    if (saved.note) this.dedications.set({ ...this.dedications(), [this.selectedGroup()]: saved.note });
    this.cart.methodChoice.set(null);
    this.verifying.set(true);
    this.pendingReturn = saved;
    this.returnMessage.set('');
    this.confirmation = paymentConfirmation(this.api, saved.id).subscribe(update => {
      this.initialCheck.set(update.initialCheck === true);
      if (update.unavailable && this.pendingReturn === saved) {
        this.returnMessage.set('לא ניתן לקבל את מצב העסקה כרגע. נסו לבדוק שוב לפני המשך התשלום.');
      }
      if (update.result) this.resolveAttempt(saved, campaign, update.result);
    });
  }

  protected pendingReturn?: DrawerReturn;
  private readonly initialCheck = signal(false);
  progressText(): string {
    if (this.submitting() || (this.checking() && this.redirected)) return 'פותחים את מסך התשלום המאובטח...';
    if (this.checking() || (this.verifying() && this.initialCheck())) return 'בודקים את מצב העסקה...';
    return '';
  }

  readonly checking = signal(false);
  readonly returnMessage = signal('');

  readonly returnMethods = signal<string[] | null>(null);
  readonly returnChoice = signal<string | undefined>(undefined);

  async changeMethod(method?: string): Promise<void> {
    if (method !== undefined && !this.returnMethods()?.includes(method)) return;
    const saved = this.pendingReturn;
    const campaign = this.payment?.guided?.draft().id;
    if (!saved || !campaign || !this.verifying() || this.checking() || this.mode() !== 'checkout') return;
    if (this.ended() || this.payment?.enabled?.() === false) return;
    if (saved.selection && saved.selection !== paymentSelection(this.selectedEntries())) {
      this.returnMessage.set('הסל השתנה מאז פתיחת התשלום. לא ניתן להמשיך עם פרטים שונים.');
      return;
    }
    this.returnChoice.set(method);
    this.checking.set(true);
    this.initialCheck.set(false);
    this.render();
    try {
      const result = await this.api.checkAttempt(campaign, saved.id, saved.resumeTicket);
      if (this.destroyed || this.pendingReturn !== saved) return;
      this.resolveAttempt(saved, campaign, result);
      if (this.pendingReturn !== saved) return;
      if (result.status !== 'pending' || !result.canReturn || !result.resume?.url || !saved.resumeTicket) {
        this.returnMethods.set(null);
        this.returnMessage.set('לא ניתן לחזור לדף המקורי כרגע. הבירור נמשך ולא נפתח תשלום חדש.');
        return;
      }
      if (this.mode() !== 'checkout' || this.ended() || this.payment?.enabled?.() === false ||
          !saved.selection || saved.selection !== paymentSelection(this.selectedEntries())) {
        this.returnMessage.set('הפרטים השתנו. לא נפתח תשלום חדש.');
        return;
      }
      const available = checkoutChoices(this.payment?.availability?.(), this.selectedAmount(),
        this.payment?.currency || 'ILS', this.cart.hasRecurring())
        .map(item => item.method).filter(item => result.resume?.allowed?.includes(item));
      if (!available.length || (method !== undefined && !available.some(item => item === method))) {
        this.returnMethods.set(null);
        this.returnMessage.set('אמצעי התשלום הזמינים השתנו. יש לבדוק שוב את מצב התשלום.');
        return;
      }
      // The change action only unlocks the picker. Keep the original form and
      // new-payment path locked until confirmation resolves this attempt.
      if (method === undefined) {
        this.returnMethods.set(available);
        this.returnMessage.set(result.resume.bitUrl
          ? 'בחרו אמצעי תשלום. ב־Google Pay וב־Apple Pay יש לבחור שוב בארנק בדף המאובטח של CardCom.'
          : 'בחרו אמצעי תשלום. בדף המאובטח של CardCom יש לבחור שוב בארנק הרצוי.');
        return;
      }
      const url = new URL(method === 'bit' && result.resume.bitUrl ? result.resume.bitUrl : result.resume.url);
      if (url.protocol !== 'https:' || url.port || url.username || url.password ||
          !['secure.cardcom.solutions', 'secure.cardcom.co.il'].includes(url.hostname)) throw new Error('Invalid payment URL');
      // Navigation only. Do not call finish, create, beginPayment or clearPayment here.
      this.returnMethods.set(null);
      this.redirected = true;
      this.render();
      window.location.assign(url.href);
    } catch {
      this.redirected = false;
      if (this.pendingReturn === saved) this.returnMessage.set('לא ניתן לאמת את התשלום כרגע. אפשר לבדוק שוב.');
    } finally {
      if (!this.redirected && this.pendingReturn === saved) {
        this.returnChoice.set(undefined);
        this.checking.set(false);
        this.render();
      }
    }
  }

  private resolveAttempt(saved: DrawerReturn, campaign: string, result: {id: string; campaign_id?: string; status: string}): void {
    if (this.destroyed || this.pendingReturn !== saved || result.id !== saved.id || result.campaign_id !== campaign ||
        (result.status !== 'failed' && result.status !== 'paid')) return;
    this.returnMethods.set(null);
    this.returnChoice.set(undefined);
    this.pendingReturn = undefined;
    this.confirmation?.unsubscribe();
    clearDrawerReturn(campaign, saved.id);
    this.checking.set(false);
    this.verifying.set(false);
    if (result.status === 'paid') {
      this.api.confirmRedirect(campaign, saved.id);
      this.cart.entries.update(items => items.filter(entry => !saved.entries.includes(entry.uid)));
      this.group.set('');
      this.mode.set('cart');
      this.feedback.set('התשלום אושר. הפריטים ששולמו הוסרו מהסל.');
    } else {
      this.api.clearPayment(campaign, saved.id);
      this.feedback.set('התשלום לא הושלם. אפשר לבחור אמצעי תשלום אחר.');
    }
    this.render();
  }

  @HostListener('window:pageshow', ['$event'])
  onCheckoutReturn(event: PageTransitionEvent): void {
    if (!event.persisted || !this.redirected) return;
    this.redirected = false;
    this.checking.set(false);
    this.returnChoice.set(undefined);
    if (this.pendingReturn) this.returnMessage.set('');
    this.resumeAttempt(this.redirectedAttempt);
    this.redirectedAttempt = undefined;
    this.submitting.set(false); this.render();
  }

  private readonly cd = inject(ChangeDetectorRef);
  private destroyed = false;
  ngOnDestroy(): void { this.destroyed = true; this.confirmation?.unsubscribe(); }
  render(): void { if (!this.destroyed) this.cd.detectChanges(); }
  readonly platform = inject(STUDIO_PUBLIC_ACTIONS, {optional: true});
  get privacyAllowed(): boolean { return this.platform?.anonymousAllowed?.() !== false; }
  private ended(): boolean {
    if (!this.platform?.blockEndedDonation?.()) return false;
    this.feedback.set(CAMPAIGN_ENDED);
    return true;
  }
  readonly payment = inject(STUDIO_CHECKOUT, { optional: true });
  private readonly toasts = inject(ToastService);
  readonly submitting = signal(false);
  readonly dedicationLimit = DONATION_DEDICATION_MAX_LENGTH;
  readonly dedications = signal<Record<string, string>>({});

  updateDedication(event: Event): void {
    const text = (event.target as HTMLTextAreaElement).value;
    const group = this.selectedGroup();
    this.dedications.update(notes => ({ ...notes, [group]: text }));
  }
  readonly cart = inject(CartStoreService);
  readonly checkout = input(false);
  readonly initialDedication = input<string>();
  readonly initialDonor = input<DonationPayload['donor'] | null>(null);
  donorValue(): DonationPayload['donor'] | null {
    const contact=this.cart.entries().find(entry=>entry.kind==='race')?.contact;
    return this.donor || this.initialDonor() || (contact?{name:String(contact.name||''),email:String(contact['email']||''),phone:String(contact['phone']||'')}:null);
  }
  readonly closed = output<void>();
  readonly mode = signal<'cart' | 'checkout' | 'payment' | 'amount'>('cart');
  readonly session = signal<StudioPaymentSession | null>(null);
  readonly paymentState = signal<'confirming' | 'uncertain' | 'paid' | 'failed'>('confirming');
  readonly paymentAmount = signal(0);
  private donor: DonationPayload['donor'] | null = null;
  paymentChanged(state: 'confirming' | 'uncertain' | 'paid' | 'failed'): void {
    const current = this.session();
    if (this.direct && current) {
      const waiting = state === 'confirming' || state === 'uncertain';
      if (waiting && !this.verifying() && this.donor) {
        saveDrawerReturn(current.campaignId, { id: current.donationId, entries: this.paidEntries,
          resumeTicket: current.resumeTicket, selection: this.originalSelection,
          donor: this.donor, note: this.dedications()[this.selectedGroup()] });
      } else if (!waiting) clearDrawerReturn(current.campaignId, current.donationId);
      this.verifying.set(waiting);
    }
    this.paymentState.set(state);
    if (state === 'paid') {this.cart.entries.update(entries=>entries.filter(entry=>!this.paidEntries.includes(entry.uid)));this.group.set('');}
  }
  backAfterFailure(): void {
    if (this.submitting()) return;
    const current = this.session();
    if (this.direct && current && this.donor && this.paymentState() !== 'paid' && this.paymentState() !== 'failed') {
      const attempt = { id: current.donationId, entries: this.paidEntries, donor: this.donor,
        resumeTicket: current.resumeTicket, selection: this.originalSelection,
        note: this.dedications()[this.selectedGroup()] };
      saveDrawerReturn(current.campaignId, attempt);
      this.session.set(null);
      this.mode.set('checkout');
      this.feedback.set('');
      this.verifying.set(false);
      this.resumeAttempt(attempt);
      this.render();
      return;
    }
    if (this.verifying()) return;
    if (this.direct) this.cart.methodChoice.set(null);
    this.session.set(null);
    this.setMode('checkout');
  }
  readonly feedback = signal('');
  readonly kindLabel = CART_KIND_LABEL;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly checkoutForm = viewChild<ElementRef<HTMLFormElement>>('checkoutForm');

  readonly money = (value: unknown) => new Intl.NumberFormat('he-IL', { style: 'currency', currency: this.payment?.currency || 'ILS', maximumFractionDigits: 2 }).format(Number(value) || 0);
  readonly total = (entry:CartEntry) => entry.price*entry.qty;
  readonly group = signal('');
  readonly paymentRecurring=signal(false);
  private originalSelection?: string;
  private paidEntries:string[]=[];
  readonly isMonthly=(entry:CartEntry)=>!!entry.recurring;
  readonly isReward=(entry:CartEntry)=>entry.kind==='reward';
  oneTimeAmount(): number {
    return this.cart.entries().filter(entry => !entry.recurring).reduce((sum, entry) => sum + entry.price * entry.qty, 0);
  }
  paymentGroups():Array<{id:string;title:string;amount:number}>{
    const groups = new Map<string, { id: string; title: string; amount: number }>();
    for (const entry of this.cart.entries()) {
      const id = this.entryPaymentGroup(entry);
      const amount = entry.price * entry.qty;
      const previous = groups.get(id);
      if (previous) previous.amount += amount;
      else groups.set(id, { id, title: entry.recurring ? entry.title + ' · חודשי' : 'תשלום חד־פעמי', amount });
    }
    const once = [...groups.values()].filter(group => group.id.startsWith('once:'));
    if (once.length > 1) once.forEach((group, index) => {
      group.title += group.id === 'once:' ? ' · ללא שיוך לשגריר' : ' · שיוך לשגריר ' + (index + 1);
    });
    return [...once, ...[...groups.values()].filter(group => !group.id.startsWith('once:'))];
  }
  selectedGroup(): string {
    const groups = this.paymentGroups();
    const selected = this.group();
    if (groups.some(group => group.id === selected)) return selected;
    const current = this.cart.entries().find(entry => entry.currentDonation && entry.kind === 'donation')
      ?? this.cart.entries().find(entry => entry.currentDonation);
    return current?.ambassadorId ? this.entryPaymentGroup(current) : groups[0]?.id ?? '';
  }
  private entryPaymentGroup(entry: CartEntry): string {
    return entry.recurring ? entry.uid : 'once:' + (entry.ambassadorId ?? '');
  }
  selectedEntries(): CartEntry[] {
    const id = this.selectedGroup();
    return this.cart.entries().filter(entry => this.entryPaymentGroup(entry) === id);
  }
  selectedAmount():number{return this.selectedEntries().reduce((s,e)=>s+e.price*e.qty,0);}
  anonymous(): boolean {
    return this.selectedEntries().some(entry => entry.isAnonymous === true);
  }
  setAnonymous(value: boolean): void {
    this.cart.setPrivacy(new Set(this.selectedEntries().map(entry => entry.uid)), value);
  }
  hasDonation(): boolean { return this.selectedEntries().some(entry => entry.kind === 'donation'); }
  selectedCount():number{return this.selectedEntries().reduce((s,e)=>s+e.qty,0);}
  chooseGroup(id:string):void{this.group.set(id);this.render();}
  monthlyMonths(): number | '' { return this.selectedEntries().find(entry => entry.recurring)?.months ?? ''; }
  setMonths(value: string): void {
    const months = value === '' ? undefined : Number(value);
    this.cart.entries.update(entries => entries.map(entry => entry.uid===this.selectedGroup() && entry.recurring ? { ...entry, months } : entry));
  }

  readonly chooseAmountFirst = input(false);
  readonly donationAmbassador = input<DonationAmbassador>();
  readonly donationBox = viewChild<DonationBoxComponent>('donationAmounts');
  readonly donationElement = viewChild('donationAmounts', { read: ElementRef });
  amountSettings: CardData = {};
  amountValid = false;
  monthly = false;
  chosenPrice=0;
  private initialSelection=false;
  get guidedPicker(){ return !!this.payment?.guided && this.chooseAmountFirst() && !this.donationAmbassador(); }
  get term(){
    const d=this.payment?.guided?.draft();
    return d?.recurringBillingMode==='fixed_installments' ? d.recurringInstallmentsCount : undefined;
  }
  frequency(monthly:boolean){
    const host=this.payment?.guided;
    if(!host || !this.guidedPicker || (monthly && !host.monthlyAllowed()))return;
    const draft=host.draft();
    if(this.monthly===monthly && this.donationBox())return;
    this.monthly=monthly;
    this.donationBox()?.clear();
    this.amountSettings={...this.amountSettings,boxAmounts:monthly
      ? draft.monthlyAmounts.map(amount=>({amount,kind:'once'}))
      : this.cart.campaign().content?.donate?.boxAmounts ?? []};
    const selected=this.cart.selectedLine();
    this.initialSelection=!!selected && !!selected.recurring===monthly;
    this.chosenPrice=this.initialSelection ? selected!.price : 0;
    this.amountValid=this.chosenPrice>0;
  }
  readonly photo = safeLink;

  ngOnInit(): void {
    if (this.donationAmbassador() || this.chooseAmountFirst()) {
      this.amountSettings = {
        ...(this.parts.donationBox() ?? this.cart.campaign().content?.donate),
        boxLayout: 'grid', boxColumns: 3,
      };
      if(this.guidedPicker)this.frequency(!!this.payment?.guided?.monthlyAllowed() &&
        (this.cart.selectedLine()?.recurring ?? !!this.payment?.guided?.monthly()));
      this.mode.set('amount');
    } else {
      this.mode.set(this.checkout() && this.cart.entries().length ? 'checkout' : 'cart');
      if (this.privacyAllowed && this.initialDonor()?.isAnonymous && this.selectedEntries().every(entry => entry.isAnonymous == null)) {
        this.setAnonymous(true);
      }
      if (this.mode() === 'checkout') this.resumeAttempt();
      const note = this.initialDedication();
      if (note && this.mode() === 'checkout') this.dedications.set({ [this.selectedGroup()]: note });
    }
  }

  initials(name: string): string {
    return name.trim().split(/\s+/).slice(0, 2).map(word => word.charAt(0)).join('');
  }

  chooseAmount(event: MouseEvent): void {
    if (this.ended()) return;
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-donation-choice],[data-donation-other]');
    const box = this.donationBox();
    if (!button || !box) return;
    const key = button.hasAttribute('data-donation-other') ? 'other' : button.dataset['donationChoice'];
    if (!key) return;
    if (box.selected === key) {
      box.clear();
    } else {
      box.choose(key);
      box.showEntry(key === 'other');
    }
    this.updateAmount();
  }

  updateAmount(): void {
    const key = this.donationBox()?.selected;
    const element: HTMLElement | undefined = this.donationElement()?.nativeElement;
    const input = element?.querySelector<HTMLInputElement>('[data-donation-custom-input]');
    const value = key === 'other' ? Number((input?.value ?? '').replace(/[₪,\s]/g, ''))
      : key == null ? 0 : Number(this.amountSettings['boxAmounts']?.[Number(key)]?.amount);
    this.initialSelection=false;
    this.chosenPrice=value;
    this.amountValid = Number.isFinite(value) && value > 0;
  }

  increaseQuantity(index: number): void {
    if (this.ended()) return;
    this.cart.changeQty(index, 1);
    this.render();
  }

  continueDonation(direct=false): void {
    if (this.ended()) return;
    const host=this.payment?.guided;
    if(host && this.guidedPicker){
      if(!this.amountValid || this.mode()!=='amount')return;
      const key=this.donationBox()?.selected;
      if(!this.initialSelection){
        if(key==null)return;
        if(this.monthly)host.selectMonthly(this.chosenPrice,key==='other');
        else if(!(key==='other'?this.cart.setCustomAmount(this.chosenPrice):this.cart.addPreset(key)))return;
      }
      const selected=this.cart.selectedLine();
      if(!selected || selected.price!==this.chosenPrice || !!selected.recurring!==this.monthly)return;
      host.setMonthly(this.monthly);
      this.setMode(direct?'checkout':'cart');
      return;
    }
    const ambassador = this.donationAmbassador();
    if (!this.amountValid || (!ambassador && !this.chooseAmountFirst()) || !this.cart.addDonation(
      this.donationElement()?.nativeElement ?? null, ambassador, this.amountSettings['boxAmounts']
    )) return;
    this.setMode('cart');
  }

  /**
   * v4.53: the focus before the dialog opened, and the page's render then. The page is updated in place since
   * v4.53; until then a render while the dialog was open replaced the focused element of the page, and closing the
   * dialog could not return to it (the focus went to the document). So it still does not.
   */
  private readonly parts = inject(PublicPartsService);
  private openedAt = -1;
  private previous: Element | null = null;
  /** A render while open: the dialog does not return the focus into the page (the element it would return to was gone). */
  private pageRendered(): boolean {
    const preview = document.getElementById('preview');
    return this.parts.revision !== this.openedAt && !!preview && !!this.previous && preview.contains(this.previous);
  }
  /** Escape (the dialog closes itself): the page is inert while the dialog would return the focus there. */
  forgetPageFocus(): void {
    if (!this.pageRendered()) return;
    const preview = document.getElementById('preview')!;
    preview.inert = true;
    setTimeout(() => { preview.inert = false; });
  }

  ngAfterViewInit(): void {
    const dialog = this.dialog().nativeElement;
    this.previous = document.activeElement;
    this.openedAt = this.parts.revision;
    dialog.showModal();
    if(this.guidedPicker && this.initialSelection){
      const key=this.amountSettings['boxAmounts']?.findIndex((a:{amount:number})=>Number(a.amount)===this.chosenPrice);
      if(key>=0)this.donationBox()?.choose(String(key));
    }
    dialog.querySelector<HTMLElement>('.ham-cart-close')?.focus({ preventScroll: true });
  }

  unitLabel(x: CartEntry): string {
    if (x.kind === 'donation' && x.recurring) return x.months ? `${x.months} חיובים חודשיים` : 'תרומה חודשית עד לביטול';
    if (x.kind === 'race') return x.qty + ' משתתפים';
    return 'פריט אחד';
  }

  setMode(mode: 'cart' | 'checkout'): void {
    if (mode === 'checkout' && this.ended()) return;
    if (this.submitting() || this.verifying()) return;
    this.mode.set(mode);
    this.feedback.set('');
    if (mode === 'checkout') this.resumeAttempt();
    this.render();
  }
  get canReturnToMethods(): boolean {
    return this.direct && this.mode() === 'payment' && this.paymentState() !== 'paid';
  }
  onCancel(event: Event): void {
    if (this.submitting() || this.canReturnToMethods) {
      event.preventDefault();
      if (!this.submitting()) this.backAfterFailure();
    } else this.forgetPageFocus();
  }
  close(): void {
    if (this.submitting()) return;
    if (this.canReturnToMethods) { this.backAfterFailure(); return; }
    const preview = this.pageRendered() ? document.getElementById('preview') : null;
    if (preview) preview.inert = true;
    try { this.dialog().nativeElement.close(); } finally { if (preview) preview.inert = false; }
  }
  onBackdrop(event: MouseEvent): void { if (event.target === this.dialog().nativeElement) this.close(); }

  selectedMethod(): DonationPayload['paymentMethod'] {
    const choice = this.cart.methodChoice();
    const items = checkoutChoices(this.payment?.availability?.(), this.selectedAmount(),
      this.payment?.currency || 'ILS', this.cart.hasRecurring());
    return resolveChoice(items, choice?.group === this.selectedGroup() ? choice.method : undefined);
  }


  onFormSubmit(): void {
    if (this.direct) {
      this.feedback.set('בחרו אמצעי תשלום להמשך.');
      return;
    }
    void this.finish();
  }

  chooseMethod(method: string): void {
    if (this.submitting() || this.verifying() || this.mode() !== 'checkout') return;
    this.cart.methodChoice.set({ group: this.selectedGroup(), method });
    this.feedback.set('');
    if (this.direct) void this.finish(method);
  }

  async finish(requested?: string): Promise<void> {
    if (this.verifying() || this.submitting() || this.mode() !== 'checkout' || this.ended()) return;
    if (this.direct && (!requested || !this.selectedEntries().length)) return;
    if (this.direct) {
      this.resumeAttempt();
      if (this.verifying()) return;
    }
    if (!this.privacyAllowed && this.anonymous()) {
      this.feedback.set('הקמפיין אינו מאפשר תרומות אנונימיות. יש להסיר את הבחירה מהסל ולבחור מחדש.');
      return;
    }
    if (!this.payment || this.payment.enabled?.() === false || this.submitting()) return;
    const form = this.checkoutForm()?.nativeElement;
    if (!form || !form.reportValidity()) return;
    const paymentMethod = this.selectedMethod();
    if ((!paymentMethod || (requested && requested !== paymentMethod)) && !this.payment.preview) {
      this.feedback.set('יש לבחור אמצעי תשלום זמין לפני המשך התשלום.');
      form.querySelector<HTMLButtonElement>('ham-payment-marks button')?.focus();
      return;
    }
    const fields = new FormData(form);
    const donor = { ...this.donorValue(), isAnonymous: this.anonymous(), name: String(fields.get('fullName') || '').trim(), phone: String(fields.get('phone') || '').trim(), email: String(fields.get('email') || '').trim() };
    if (donor.name.length < 2 || donor.phone.replace(/\D/g, '').length < 7) { this.toasts.show('warning', 'יש להשלים שם מלא ומספר טלפון תקין'); return; }
    this.submitting.set(true);
    this.render();
    try {
      this.donor = donor;
      this.paymentAmount.set(this.selectedAmount());
      this.paidEntries=this.selectedEntries().map(entry=>entry.uid);
      this.originalSelection = paymentSelection(this.selectedEntries());
      this.paymentRecurring.set(this.selectedEntries().some(this.isMonthly));
      const note = this.hasDonation()
        ? String(fields.get('dedication') || '').trim() || undefined : undefined;
      const session = await this.payment.submit(structuredClone(this.selectedEntries()), donor, note,
        fields.has('guestTermsAccepted') ? { version: '1.0-review-contact', accepted: true } : undefined,
        this.cart.hasRecurring(), paymentMethod);
      if (this.destroyed) return;
      if (session?.redirect) {
        if (this.direct) this.redirectedAttempt = { id: session.donationId, entries: this.paidEntries, donor, note,
          resumeTicket: session.resumeTicket, selection: this.originalSelection };
        this.redirected = true;
        return;
      }
      this.submitting.set(false);
      this.feedback.set('');
      if (session) { this.session.set(session); this.paymentState.set('confirming'); this.mode.set('payment'); }
      this.render();
    }
    catch (error) {
      if (this.destroyed) return;
      this.submitting.set(false);
      const response = error as { error?: { error?: string }; message?: string; code?: string };
      const message = response.error?.error || response.message || 'לא ניתן לפתוח תשלום כרגע. נסו שוב.';
      this.feedback.set(message);
      this.toasts.show('error', 'לא ניתן להמשיך לתשלום', message);
      this.render();
    }
  }
}
