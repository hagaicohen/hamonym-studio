import { MoneyInputDirective } from '../../../../../shared/directives/money-input.directive';
import { RewardTileComponent } from '../public-page/cards/reward-tile.component';
import { CampaignStateService } from '../core/campaign-state.service';
import { Component, ElementRef, EventEmitter, Output, ViewChild, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ImageProcessorService } from '../media/image-processor.service';
import { MediaStoreService } from '../media/media-store.service';
import { Reward, WizardReward } from './wizard.types';

@Component({
  standalone:true,selector:'ham-reward-drawer',imports:[FormsModule,RewardTileComponent,MoneyInputDirective],
  template:`
    <dialog #panel dir="rtl" aria-labelledby="rewardHeading" (cancel)="busy() && $event.preventDefault()">
      <form (ngSubmit)="submit()">
        <header><strong id="rewardHeading">{{view?'פרטי תשורה':index<0?'הוספת תשורה':'עריכת תשורה'}}</strong>
          <button type="button" [disabled]="busy()" (click)="panel.close()">סגירה</button></header>
        @if (view) {
          @if (draft.image) { <img [src]="media.resolve(draft.image)" alt="תמונת התשורה"> }
          <h3>{{draft.name}} · {{draft.amount}} ₪</h3><p>{{draft.description}}</p>
          @if (draft.recommended) { <span>תשורה מומלצת</span> }
          @if (draft.stockEnabled) { <span>מלאי זמין · {{draft.quantity}}</span> }
          <button type="button" (click)="view=false">עריכה</button>
        } @else {
          <details [open]="expanded" (toggle)="expanded=$any($event.target).open"><summary>תצוגה מקדימה של הכרטיס</summary>
            <div inert class="preview"><article ham-reward-tile [item]="draft" [cfg]="campaign.current.content.rewards" [index]="index"></article></div>
          </details>
          <label class="field">שם התשורה
            <input name="name" [(ngModel)]="draft.name" required>
          </label>
          <label class="field">סכום התרומה (₪)
            <input name="amount" type="text" appMoneyInput min="1" [(ngModel)]="draft.amount" required>
          </label>
          <label class="field">תיאור התשורה
            <textarea rows="3" name="description" [(ngModel)]="draft.description"></textarea>
          </label>
          <div class="field" role="group" aria-label="תמונה לתשורה">
            <span>תמונה לתשורה</span>
            <div class="upload">
              <input #file hidden type="file" accept="image/png,image/jpeg,image/webp" [disabled]="busy()" (change)="upload(file)">
              <button class="hw-inline-upload" type="button" [disabled]="busy()" (click)="file.click()">
                {{ draft.image ? 'החלפת תמונה' : 'בחירת תמונה' }}
              </button>
              <span aria-live="polite"><bdi>{{ busy() ? 'מעלה תמונה…' : fileName || (draft.image ? 'תמונה קיימת' : 'לא נבחרה תמונה') }}</bdi></span>
            </div>
            @if (draft.image) {
              <div class="upload">
                <img [src]="media.resolve(draft.image)" alt="תמונת התשורה">
                <button type="button" [disabled]="busy()" (click)="draft.image=''; fileName=''">הסרת תמונה</button>
              </div>
            }
          </div>
          <div class="options">
            <label class="hw-checkline check-row">
              <input name="recommended" type="checkbox" [(ngModel)]="draft.recommended">
              <span>תשורה מומלצת</span>
            </label>
            <label class="hw-checkline check-row">
              <input name="limited" type="checkbox" [(ngModel)]="draft.stockEnabled">
              <span>הגבלת מלאי</span>
            </label>
            @if (draft.stockEnabled) {
              <label class="field">כמות זמינה
                <input type="number" name="quantity" min="0" [(ngModel)]="draft.quantity">
              </label>
            }
          </div>
          @if (error()) { <span role="alert">{{error()}}</span> }
          <footer><button type="submit" [disabled]="busy()">{{busy()?'מעלה תמונה…':'שמירה'}}</button>
          <button type="button" [disabled]="busy()" (click)="panel.close()">ביטול</button></footer>
        }
      </form>
    </dialog>`,
  styles:[`
    dialog {position:fixed;inset:0 auto 0 0;margin:0;width:min(440px,100vw);height:100dvh;max-width:100vw;max-height:100dvh;box-sizing:border-box;border:0;padding:20px;color:#233832}
    dialog::backdrop {background:#132a3559}
    form {display:grid;gap:14px;grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere;text-align:right}
    header,footer,.upload {display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    header {justify-content:space-between}
    footer {padding-block:12px env(safe-area-inset-bottom,0px);border-top:1px solid #d6e3dc}
    .field {display:grid;grid-template-columns:minmax(0,1fr);gap:5px;font-size:14px;font-weight:600}
    .field>input,.field>textarea,button {font:inherit;border:1px solid #cdd9d2;border-radius:8px;padding:9px 12px;background:white;box-sizing:border-box}
    .field>input,.field>textarea {width:100%;min-width:0;text-align:right;font-weight:400;color:inherit}
    .field>input,button {min-height:44px}
    .field>input {height:44px}
    .field>textarea {min-height:86px;resize:vertical}
    .upload {min-height:44px}
    .upload input[hidden] {display:none}
    .upload span {flex:1 1 120px;min-width:0;color:#50665e;font-weight:400}
    .upload img {max-width:min(100%,140px)}
    .check-row,:host-context(#hwWizard) .check-row {
      display:flex;direction:rtl;justify-content:flex-start;align-items:center;gap:10px;
      min-height:44px;width:100%;margin:0;cursor:pointer;font-size:14px;font-weight:500;line-height:1.4;
    }
    /* Override the wizard's generic 44px input rule only inside these two labels. */
    .check-row input[type=checkbox],:host-context(#hwWizard) .check-row input[type=checkbox] {
      appearance:auto;box-sizing:border-box;flex:0 0 18px;width:18px;height:18px;
      min-width:18px;min-height:18px;max-width:18px;max-height:18px;
      padding:0;margin:0;border:revert;border-radius:revert;background:revert;box-shadow:none;
      accent-color:var(--accent,#216c60);cursor:pointer;
    }
    .check-row:hover {color:var(--accent,#216c60)}
    .check-row input:focus-visible,:host-context(#hwWizard) .check-row input:focus-visible,
    button:focus-visible {outline:2px solid var(--accent,#216c60);outline-offset:3px}
    @media(max-width:440px) {dialog {padding:16px} footer button {flex:1}}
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
  fileName='';
  expanded=false;
  index=-1;
  view=false;
  open(index=-1,item:Reward | WizardReward={},view=false) {
    this.fileName='';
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
    try {
      this.draft.image=await this.media.save(await this.processor.process(file,'card'));
      this.fileName=file.name;
    }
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
