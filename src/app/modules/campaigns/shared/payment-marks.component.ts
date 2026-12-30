import { Component, Input, Output, EventEmitter } from '@angular/core';


export interface AcceptanceRule {
  method: string;
  currencies: string[];
  maxMinor: number | null;
  expiresAt: string | null;
  activated?: boolean;
}

export interface PaymentAvailability {
  paymentMethods?: string[];
  paymentRules?: AcceptanceRule[];
}

// Fixed local assets only. No remote URLs from campaign content.
export const paymentMarkAssets = [
  {method:'apple_pay', label:'Apple Pay', src:'/payment-marks/apple_pay.svg'},
  {method:'google_pay', label:'Google Pay', src:'/payment-marks/google_pay.png'},
  {method:'card', label:'כרטיס אשראי', src:'/payment-marks/card.svg'},
  {method:'bit', label:'bit', src:'/payment-marks/bit.jpg'},
] as const;

export function acceptedMarks(source: PaymentAvailability | undefined, amount: number,
                              currency: string, monthly: boolean) {
  const minor = Math.round(amount * 100);
  return paymentMarkAssets.filter(({method}) => {
    if (!source?.paymentMethods?.includes(method)) return false;
    if (method === 'card') return true;
    if (monthly || !Number.isSafeInteger(minor) || minor < 0) return false;
    return source.paymentRules?.some(rule => rule.method === method
      && (rule.expiresAt === null ? rule.activated === true || method === 'bit' : Date.parse(rule.expiresAt) > Date.now())
      && rule.currencies.includes(currency) && (rule.maxMinor === null || minor <= rule.maxMinor));
  });
}

export type Method = typeof paymentMarkAssets[number]['method'];

export function isPaymentMethod(value: unknown): value is Method {
  return paymentMarkAssets.some(asset => asset.method === value);
}

export const paymentLabels: ReadonlyMap<string, string> = new Map(
  paymentMarkAssets.map(item => [item.method, item.method === 'card' ? 'אשראי' : item.label] as const)
);

export function supportedStatuses(rows: readonly {method: string; status: string}[] | null | undefined) {
  return rows?.filter(row => isPaymentMethod(row.method)) ?? [];
}

@Component({
  selector: 'ham-payment-mark',
  standalone: true,
  styles: [`
    :host { display:inline-flex; align-items:center; vertical-align:middle; gap:6px; }
    :host:empty {display:none}
    img { width:var(--mark-width,38px); height:var(--mark-height,20px); object-fit:contain; background:white; border-radius:3px; }
  `],
  template: `
    @if (asset; as item) {
      <img [src]="item.src" [alt]="label || decorative ? '' : item.label">
      @if (label) { <span dir="auto">{{ item.label }}</span> }
    }
  `
})
export class PaymentMarkComponent {
  @Input() method?: string | null;
  @Input() label = false;
  @Input() decorative = false;
  get asset() { return paymentMarkAssets.find(item => item.method === this.method); }
}

export function checkoutChoices(source: PaymentAvailability | undefined, amount: number, currency: string, monthly: boolean) {
  return source?.paymentMethods ? acceptedMarks(source, amount, currency, monthly)
    : paymentMarkAssets.filter(item => item.method === 'card');
}

export function resolveChoice(items: ReturnType<typeof checkoutChoices>, choice?: string) {
  if (choice) return items.find(item => item.method === choice)?.method;
  return items.length === 1 && items[0].method === 'card' ? 'card' : undefined;
}

@Component({
  selector: 'ham-payment-marks',
  standalone: true,
  imports: [PaymentMarkComponent],
  styles: [`
    :host { display:block; margin-block:8px; }
    fieldset { min-width:0; border:0; padding:0; margin:0; }
    legend { padding:0; margin-bottom:8px; font-weight:700; }
    div { display:flex; flex-wrap:wrap; gap:6px; }
    button { display:flex; justify-content:center; align-items:center; flex:1 1 135px; font:inherit;
      border:1px solid #d7e5dd; border-radius:8px; padding:8px; color:#37564a; background:white; cursor:pointer; min-height:44px; }
    button[aria-pressed=true] { border-color:var(--ham-campaign-accent,#16775b); box-shadow:inset 0 0 0 1px var(--ham-campaign-accent,#16775b); background:#eff7f1; }
    button:focus-visible { outline:2px solid var(--ham-campaign-accent,#16775b); outline-offset:1px; }
    small { display:block; margin-top:6px; }
  `],
  template: `
    <fieldset [disabled]="disabled">
      <legend>איך תרצו לתרום?</legend>
      <div>
        @for (item of choices; track item.method) {
          <button type="button" [attr.aria-busy]="loadingMethod === item.method ? 'true' : null" [attr.aria-pressed]="choice === item.method" (click)="choose.emit(item.method)">
            @if (loadingMethod === item.method) {
              <ham-payment-mark [method]="item.method" />
              <span role="status">בטעינה…</span>
            } @else {
              <ham-payment-mark [method]="item.method" [label]="true" />
            }
          </button>
        }
      </div>
      @if (!choices.length) { <small>אין כרגע אמצעי תשלום זמינים לתרומה זו.</small> }
      @else if (monthly) { <small>סל הכולל תרומה חודשית משולם בכרטיס אשראי בלבד.</small> }
      @else if (choice === 'apple_pay' || choice === 'google_pay') {
        <small>בדף המאובטח של CardCom יש לבחור שוב בארנק. אם הארנק אינו מופיע, אין להמשיך לתשלום בכרטיס.</small>
      }
    </fieldset>
  `
})
export class PaymentMarksComponent {
  @Input() source?: PaymentAvailability;
  @Input() amount = 0;
  @Input() currency = 'ILS';
  @Input() monthly = false;
  @Input() choice?: string;
  @Input() loadingMethod?: string;
  @Input() disabled = false;
  @Output() choose = new EventEmitter<Method>();
  @Input() allowedMethods?: readonly string[];
  get choices() {
    const items = checkoutChoices(this.source, this.amount, this.currency, this.monthly);
    return this.allowedMethods ? items.filter(item => this.allowedMethods?.includes(item.method)) : items;
  }
}
