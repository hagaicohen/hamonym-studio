import { RewardTileComponent } from '../public-page/cards/reward-tile.component';
import { CampaignStateService } from '../core/campaign-state.service';
import { Component, ElementRef, EventEmitter, Output, ViewChild, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ImageProcessorService } from '../media/image-processor.service';
import { MediaStoreService } from '../media/media-store.service';
import { Reward, WizardReward } from './wizard.types';

@Component({
  standalone:true,selector:'ham-reward-drawer',imports:[FormsModule,RewardTileComponent],
  template:`
    <dialog #panel dir="rtl" aria-labelledby="rewardHeading" (cancel)="busy() && $event.preventDefault()">
      <form (ngSubmit)="submit()">
        <header><strong id="rewardHeading">{{view?'פרטי תשורה':index<0?'הוספת תשורה':'עריכת תשורה'}}</strong>
          <button type="button" [disabled]="busy()" (click)="panel.close()">סגירה</button></header>
        @if (draft.image) { <img [src]="media.resolve(draft.image)" alt="תמונת התשורה"> }
        @if (view) {
          <h3>{{draft.name}} · {{draft.amount}} ₪</h3><p>{{draft.description}}</p>
          @if (draft.recommended) { <span>תשורה מומלצת</span> }
          @if (draft.stockEnabled) { <span>מלאי זמין · {{draft.quantity}}</span> }
          <button type="button" (click)="view=false">עריכה</button>
        } @else {
          <details [open]="expanded" (toggle)="expanded=$any($event.target).open"><summary>תצוגה מקדימה של הכרטיס</summary>
            <div inert class="preview"><article ham-reward-tile [item]="draft" [cfg]="campaign.current.content.rewards" [index]="index"></article></div>
          </details>
          <label>שם התשורה<input name="name" [(ngModel)]="draft.name" required></label>
          <label>סכום התרומה (₪)<input name="amount" type="number" min="1" step="0.01" [(ngModel)]="draft.amount" required></label>
          <label>תיאור התשורה<textarea rows="4" name="description" [(ngModel)]="draft.description"></textarea></label>
          <label>תמונה לתשורה<input #file type="file" accept="image/png,image/jpeg,image/webp" [disabled]="busy()" (change)="upload(file)"></label>
          @if (draft.image) { <button type="button" [disabled]="busy()" (click)="draft.image=''">הסרת תמונה</button> }
          <label><input name="recommended" type="checkbox" [(ngModel)]="draft.recommended"> תשורה מומלצת</label>
          <label><input name="limited" type="checkbox" [(ngModel)]="draft.stockEnabled"> הגבלת מלאי</label>
          @if (draft.stockEnabled) { <label>כמות זמינה<input type="number" name="quantity" min="0" [(ngModel)]="draft.quantity"></label> }
          @if (error()) { <span role="alert">{{error()}}</span> }
          <footer><button type="submit" [disabled]="busy()">{{busy()?'מעלה תמונה…':'שמירה'}}</button>
          <button type="button" [disabled]="busy()" (click)="panel.close()">ביטול</button></footer>
        }
      </form>
    </dialog>`,
  styles:[`
    dialog {position:fixed;inset:0 auto 0 0;margin:0;width:min(440px,100vw);height:100dvh;max-width:100vw;max-height:100dvh;box-sizing:border-box;border:0;padding:20px;color:#233832}
    dialog::backdrop {background:#132a3559}
    form {display:grid;gap:15px;grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere}
    header,footer {display:flex;align-items:center;justify-content:space-between;gap:10px}
    label {font-size:14px;font-weight:600}
    input:not([type=checkbox]),textarea,button {font:inherit;border:1px solid #d6e3dc;border-radius:8px;padding:9px;background:white;box-sizing:border-box}
    input:not([type=checkbox]),textarea {display:block;width:100%;margin-top:5px}
    img {max-height:180px;max-width:100%;object-fit:contain}
    button {cursor:pointer;color:#216c60}
    button[type=submit] {background:var(--accent,#216c60);color:white}
    [role=alert] {color:#a11}
  `]
})
export class RewardDrawerComponent {
  @ViewChild('panel',{static:true}) panel!: ElementRef<HTMLDialogElement>;
  @Output() save = new EventEmitter<{index:number;patch:Reward}>();
  readonly campaign=inject(CampaignStateService);
  readonly media = inject(MediaStoreService);
  private processor = inject(ImageProcessorService);
  readonly busy = signal(false);
  readonly error = signal('');
  draft:Reward = {};
  expanded=false;
  index=-1;
  view=false;
  open(index=-1,item:Reward | WizardReward={},view=false) {
    this.index=index;
    this.view=view;
    this.error.set('');
    this.expanded=false;
    this.draft={name:item.name??'',amount:item.amount??180,description:item.description??'',image:item.image??'',
      recommended:!!item.recommended,stockEnabled:!!item.stockEnabled,quantity:item.quantity??0};
    this.panel.nativeElement.showModal();
    this.panel.nativeElement.scrollTop=0;
  }
  async upload(input:HTMLInputElement) {
    const file=input.files?.[0];
    if (!file || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try { this.draft.image=await this.media.save(await this.processor.process(file,'card')); }
    catch { this.error.set('העלאת התמונה נכשלה. נסו שוב.'); }
    finally { this.busy.set(false); input.value=''; }
  }
  submit() {
    if (this.busy() || this.view) return;
    const d=this.draft;
    if (!d.name?.trim() || !Number.isFinite(d.amount) || Number(d.amount)<1)
      return this.error.set('יש להזין שם וסכום תקין.');
    if (d.stockEnabled && (!Number.isInteger(d.quantity) || Number(d.quantity)<0))
      return this.error.set('יש להזין מלאי שלם שאינו שלילי.');
    this.panel.nativeElement.close();
    this.save.emit({index:this.index,patch:{...d}});
  }
}
