import { Component, Input, Output, EventEmitter, OnInit, ElementRef, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CampaignOfferingsStepComponent } from '../builder/steps/campaign-offerings-step/campaign-offerings-step.component';
import { CampaignStudioStateService, Offering } from '../services/campaign-studio-state.service';

@Component({
  selector:'ham-guided-reward', standalone:true, imports:[FormsModule], providers:[CampaignStudioStateService],
  template:`
    <dialog #drawer dir="rtl" aria-label="תשורה" (cancel)="cancel.emit()" (click)="outside($event)">
    <button aria-label="סגירה" (click)="cancel.emit()">×</button>
    <h2>{{isEditing ? 'עריכת תשורה' : 'תשורה חדשה'}}</h2>
    <label>שם התשורה<input [(ngModel)]="offering.title"></label>
    <label>תיאור<textarea [(ngModel)]="offering.description" rows="3"></textarea></label>
    <label>מחיר (₪)<input dir="ltr" inputmode="numeric" [value]="minimumAmountInput" (input)="onAmountInput($event)"></label>
    <label><input type="checkbox" [(ngModel)]="limited"> מלאי מוגבל</label>
    @if(limited){
      <label>כמות זמינה<input type="number" min="0" step="1" [(ngModel)]="available"></label>
    }@else{ללא הגבלה}
    @if(selected){<small>מומשו {{claimed}}</small>}
    <label><input type="checkbox" [(ngModel)]="offering.featured"> תשורה מומלצת</label>
    @if(offering.imageUrl){<img [src]="offering.imageUrl" alt="תמונת התשורה"><button (click)="removeImage()">הסרת תמונה</button>}
    <label>בחירה או החלפת תמונה<input type="file" accept="image/png,image/jpeg,image/webp" (change)="onImageSelected($event)" [disabled]="isUploadingImage"></label>
    <button [disabled]="!valid || isUploadingImage" (click)="apply()">שמירת התשורה</button>
    <button (click)="cancel.emit()">ביטול</button></dialog>
  `,
  styles:[`dialog{margin:0 auto 0 0;inset:0;box-sizing:border-box;width:min(420px,100vw);max-width:100vw;height:100dvh;max-height:100dvh;color:#15324d;border:0;padding:22px;overflow:auto}
    dialog::backdrop{background:#06173199}
    label{display:block;margin:16px 0}input:not([type=checkbox]),textarea,button{font:inherit;color:inherit;border:1px solid #d1dce4;border-radius:8px;padding:9px;background:white;box-sizing:border-box}
    input:not([type=checkbox]),textarea{display:block;margin-top:6px;width:100%} img{width:100%;max-height:150px;object-fit:contain}
    button{cursor:pointer;margin-inline-end:8px}button:disabled{opacity:.5}`]
})
export class GuidedRewardComponent extends CampaignOfferingsStepComponent implements OnInit {
  @ViewChild('drawer') drawer!:ElementRef<HTMLDialogElement>;
  @Input() claimed=0;
  limited=false;
  available:number|null=null;
  ngAfterViewInit(){ this.drawer.nativeElement.showModal(); }
  outside(event:MouseEvent){
    const el=this.drawer.nativeElement;
    if(event.target===el && event.clientX>el.getBoundingClientRect().right)this.cancel.emit();
  }
  @Input() selected?:Offering;
  @Output() applied=new EventEmitter<Offering>();
  @Output() cancel=new EventEmitter<void>();
  override ngOnInit(){
    if(this.selected){
      this.offering={...this.selected};
      this.editingOfferingId=this.selected.id;
      this.minimumAmountInput=String(this.selected.minimumAmount);
      this.limited=this.selected.stock!=null;
      if(this.limited)this.available=Math.max(0,this.selected.stock!-this.claimed);
    }else this.offering.id=crypto.randomUUID();
  }
  get valid(){
    const {minimumAmount}=this.offering;
    return this.isFormValid && Number.isFinite(minimumAmount) && minimumAmount>0 &&
      (!this.limited || (this.available!=null && Number.isSafeInteger(this.available+this.claimed) && this.available>=0));
  }
  apply(){
    if(!this.valid || this.isUploadingImage)return;
    // Persist the catalog total. Editing unrelated fields must not adjust a depleted cap.
    const original=this.selected?.stock;
    const unchanged=original!=null && this.available===Math.max(0,original-this.claimed);
    const stock=!this.limited?null:unchanged?original:this.available!+this.claimed;
    this.applied.emit({...this.offering,stock});
  }
}
