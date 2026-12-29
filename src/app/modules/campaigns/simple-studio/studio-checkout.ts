import { InjectionToken } from '@angular/core';
import type { DonationPayload } from '../services/donation.service';
import type { CartEntry } from './vendor-v462/cart/cart.types';
import type { DonationResult } from '../services/donation.service';

export type StudioPaymentSession = DonationResult & { campaignId: string };

/** TEMPORARY: a reset may suppress navigation but cannot cancel a transaction. */
export interface DrawerOpening {
  startedAt: number;
  released(): boolean;
}

/** Supplied only by the public campaign host. Editor/exports never receive payment access. */
export interface StudioCheckout {
  currency?: DonationPayload['currency'];
  preview?: boolean;
  guided?: {
    draft(): import('../services/campaign-studio-state.service').CampaignDraft;
    amountAllowed(): boolean;
    monthlyAllowed(): boolean;
    monthly(): boolean;
    setMonthly(value:boolean): void;
    selectMonthly(price:number,custom:boolean):void;
    ambassadorName():string|undefined;
    edit():boolean;
  };
  availability?(): import('../shared/payment-marks.component').PaymentAvailability;
  enabled?(): boolean;
  showCardcomTrust?(): boolean;
  submit(entries: CartEntry[], donor: DonationPayload['donor'], note?: string, termsAcceptance?: DonationPayload['termsAcceptance'], cartHasRecurring?: boolean, paymentMethod?: DonationPayload['paymentMethod'], opening?: DrawerOpening): Promise<void | StudioPaymentSession>;
}
export const STUDIO_CHECKOUT = new InjectionToken<StudioCheckout>('HAMONYM public checkout');
