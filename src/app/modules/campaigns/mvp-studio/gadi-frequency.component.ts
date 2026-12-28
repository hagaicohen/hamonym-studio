import { Component, EventEmitter, Input, ChangeDetectorRef, inject, Output } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { AmountCardComponent } from '../shared/components/amount-card.component';
import { CardcomTrustComponent } from '../../../shared/ui/cardcom-trust.component';
import type { CartStoreService } from '../simple-studio/vendor-v462/cart/cart-store.service';
import type { CampaignDraft } from '../services/campaign-studio-state.service';
import { monthlyTerm, selectMonthly } from './gadi-template';

@Component({
  selector:'ham-gadi-frequency',
  standalone:true,
  imports:[AmountCardComponent, CardcomTrustComponent, CurrencyPipe],
  template:`
    <div class="modes">
      <button [attr.aria-pressed]="!monthly" (click)="choose(false)">חד־פעמי</button>
      <button [attr.aria-pressed]="monthly" (click)="choose(true)">חודשי @if(term){<bdi>× {{term}}</bdi>}</button>
    </div>
    @if(monthly){
      <div class="choices">
        @for (amount of draft.monthlyAmounts; track $index) {
          <button [attr.aria-pressed]="line?.price===amount" (click)="select(amount)">
            <app-amount-card>{{amount | currency:'ILS':'symbol':'1.0-2'}}</app-amount-card>
          </button>
        }
        @if (draft.allowCustomAmount) {
          <input #other aria-label="סכום חודשי אחר" placeholder="סכום אחר" type="number" min="0.01" step="0.01"
            [value]="line?.amountKey==='other' ? line?.price : ''"
            (input)="select(other.validity.valid ? other.valueAsNumber : 0,true)">
        }
        <small>{{term == null ? 'חיוב חודשי עד לביטול' : term + ' חיובים חודשיים'}}</small>
      </div>
      <div class="action">
        <button [disabled]="!line" (click)="continue.emit()"><span aria-hidden="true" class="donation-heart">♡</span> לתרומה @if(line){של {{line.price | currency:'ILS':'symbol':'1.0-2'}}} <span aria-hidden="true">←</span></button>
        @if(trust){<app-cardcom-trust/>}
      </div>
    }`,
  styles:[`
    :host{order:-1;display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin:18px auto 0;width:min(1280px,92%);font:500 17px var(--g-font),Arial,sans-serif}
    .modes{flex-wrap:nowrap!important;white-space:nowrap}.modes,.choices{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
    button,input{border:1px solid #bfcfdd;padding:9px 16px;background:white;min-height:48px;font:inherit;color:inherit;border-radius:9px}
    button{cursor:pointer}.modes button{border:none;border-radius:0;border-bottom:2px solid transparent}
    [aria-pressed=true],.modes button[aria-pressed=true]{border-color:var(--g-accent);color:var(--g-accent)}
    .choices{flex:1;min-width:240px}.choices>*{flex:auto}.choices input{width:110px}.choices small{flex-basis:100%}
    .action button{background:var(--g-cta);color:#11283b;border:none;width:100%;font-weight:600}
    .action button:disabled{background:#e3e7eb;color:#475461;cursor:default}
    @container gadi (max-width:800px){.action,.choices{flex-basis:100%}button{padding-inline:10px}}
  `]
})
export class GadiFrequencyComponent {
  private readonly view = inject(ChangeDetectorRef);
  @Input({required:true}) draft!: CampaignDraft;
  @Input({required:true}) cart!: CartStoreService;
  @Input() trust = false;
  @Input() editing = false;
  @Output() mode = new EventEmitter<boolean>();
  @Output() edit = new EventEmitter<void>();
  @Output() continue = new EventEmitter<void>();
  @Input() monthly = false;
  get term() { return monthlyTerm(this.draft); }
  get line() {
    const current = this.cart.selectedLine();
    return current?.recurring ? current : undefined;
  }
  choose(monthly:boolean) {
    if (this.editing) { this.edit.emit(); return; }
    if (this.monthly === monthly) return;
    // Do not let the one-time picker treat a recurring line as a custom one-time amount.
    if (!monthly && this.line) this.cart.removeSelectedDonation();
    this.mode.emit(monthly);
  }
  select(price:number, custom=false) {
    if (this.editing) { this.edit.emit(); return; }
    selectMonthly(this.draft,this.cart,price,custom);
    this.view.detectChanges();
  }
}
