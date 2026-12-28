import { Component, Input, Output, EventEmitter, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CampaignOfferingsStepComponent } from '../builder/steps/campaign-offerings-step/campaign-offerings-step.component';
import { CampaignStudioStateService, Offering } from '../services/campaign-studio-state.service';

@Component({
  selector:'ham-guided-reward', standalone:true, imports:[FormsModule], providers:[CampaignStudioStateService],
  template:`
    <h2>{{isEditing ? 'עריכת תשורה' : 'תשורה חדשה'}}</h2>
    <label>שם התשורה<input [(ngModel)]="offering.title"></label>
    <label>תיאור<textarea [(ngModel)]="offering.description" rows="3"></textarea></label>
    <label>מחיר (₪)<input dir="ltr" inputmode="numeric" [value]="minimumAmountInput" (input)="onAmountInput($event)"></label>
    <label>מלאי זמין<input dir="ltr" inputmode="numeric" placeholder="ללא הגבלה" [value]="stockInput" (input)="onStockInput($event)"></label>
    <label><input type="checkbox" [(ngModel)]="offering.featured"> תשורה מומלצת</label>
    @if(offering.imageUrl){<img [src]="offering.imageUrl" alt="תמונת התשורה"><button (click)="removeImage()">הסרת תמונה</button>}
    <label>בחירה או החלפת תמונה<input type="file" accept="image/png,image/jpeg,image/webp" (change)="onImageSelected($event)" [disabled]="isUploadingImage"></label>
    <button [disabled]="!valid || isUploadingImage" (click)="apply()">שמירת התשורה</button>
    <button (click)="cancel.emit()">ביטול</button>
  `,
  styles:[`label{display:block;margin:16px 0}input:not([type=checkbox]),textarea,button{font:inherit;color:inherit;border:1px solid #d1dce4;border-radius:8px;padding:9px;background:white;box-sizing:border-box}
    input:not([type=checkbox]),textarea{display:block;margin-top:6px;width:100%} img{width:100%;max-height:150px;object-fit:contain}
    button{cursor:pointer;margin-inline-end:8px}button:disabled{opacity:.5}`]
})
export class GuidedRewardComponent extends CampaignOfferingsStepComponent implements OnInit {
  @Input({required:true}) rows!: Offering[];
  @Input() selected?:Offering;
  @Output() applied=new EventEmitter<Offering[]>();
  @Output() cancel=new EventEmitter<void>();
  override ngOnInit(){
    this.state.patch({offerings:this.rows});
    if(this.selected){
      this.offering={...this.selected};
      this.editingOfferingId=this.selected.id;
      this.minimumAmountInput=String(this.selected.minimumAmount);
      this.stockInput=String(this.selected.stock??'');
    }else this.offering.id=crypto.randomUUID();
  }
  get valid(){
    const {minimumAmount,stock}=this.offering;
    return this.isFormValid && Number.isFinite(minimumAmount) && minimumAmount>0 &&
      (stock==null || (Number.isSafeInteger(stock) && stock>=0));
  }
  apply(){ if(this.valid && !this.isUploadingImage){this.save();this.applied.emit(this.draft.offerings);} }
}
