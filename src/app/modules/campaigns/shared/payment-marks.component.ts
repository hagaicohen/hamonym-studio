import { Component, Input } from '@angular/core';
import { HmIconComponent } from '../../../shared/ui/design-system/icon.component';

export interface AcceptanceRule {
  method: string;
  currencies: string[];
  maxMinor: number | null;
  expiresAt: string | null;
}

export interface PaymentAvailability {
  paymentMethods?: string[];
  paymentRules?: AcceptanceRule[];
}

// Fixed local assets only. No remote URLs from campaign content.
export const paymentMarkAssets = [
  {method:'paypal', label:'PayPal', src:'/payment-marks/paypal.svg'},
  {method:'apple_pay', label:'Apple Pay', src:'/payment-marks/apple_pay.svg'},
  {method:'google_pay', label:'Google Pay', src:'/payment-marks/google_pay.svg'},
  {method:'card', label:'כרטיס אשראי', src:'/payment-marks/card.svg'},
  {method:'bit', label:'bit', src:'/payment-marks/bit.svg'},
] as const;

export function acceptedMarks(source: PaymentAvailability | undefined, amount: number,
                              currency: string, monthly: boolean) {
  const minor = Math.round(amount * 100);
  return paymentMarkAssets.filter(({method}) => {
    if (!source?.paymentMethods?.includes(method)) return false;
    if (method === 'card') return true;
    if (monthly || !Number.isSafeInteger(minor) || minor < 0) return false;
    return source.paymentRules?.some(rule => rule.method === method
      && (rule.expiresAt === null ? method === 'bit' : Date.parse(rule.expiresAt) > Date.now())
      && rule.currencies.includes(currency) && (rule.maxMinor === null || minor <= rule.maxMinor));
  });
}

@Component({
  selector: 'ham-payment-marks',
  standalone: true,
  imports: [HmIconComponent],
  styles: [`
    :host { display:flex; justify-content:center; align-items:center; flex-wrap:wrap; gap:6px 10px; }
    :host:empty, :host(:not(:has(span, img:not([hidden])))), img[hidden] { display:none }
    span { display:inline-flex; align-items:center; gap:4px; font: 500 12px/18px Arial,sans-serif; }
    img { max-width:68px; height:20px; object-fit:contain; }
  `],
  template: `
    @if (source?.paymentMethods?.includes('card')) {
      <span><app-icon name="card" aria-hidden="true" />כרטיס אשראי</span>
    }
    @for (item of wallets; track item.method) {
      <img #mark hidden [src]="item.src" [alt]="item.label" (load)="mark.hidden = false" (error)="mark.hidden = true">
    }
  `
})
export class PaymentMarksComponent {
  @Input() source?: PaymentAvailability;
  @Input() amount = 0;
  @Input() currency = 'ILS';
  @Input() monthly = false;
  get wallets() {
    return acceptedMarks(this.source, this.amount, this.currency, this.monthly).filter(mark => mark.method !== 'card');
  }
}
