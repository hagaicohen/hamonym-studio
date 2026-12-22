import { Component, EventEmitter, Output, inject, signal } from '@angular/core';
import { AdminDetailsDrawerComponent } from '../../../../platform/components/admin-details-drawer/admin-details-drawer.component';
import { ImageProcessorService } from '../media/image-processor.service';
import { MediaStoreService } from '../media/media-store.service';
import { ManagerProfile, managerProfile } from './manager-profile';

@Component({
  standalone:true,selector:'ham-manager-profile-drawer',imports:[AdminDetailsDrawerComponent],
  template:`
    @if (draft; as d) {
      <app-admin-details-drawer [heading]="editing?'עריכת פרטי המנהל':'הוספת מנהל אחר'" (closed)="cancel()">
        <p>הפרטים יוצגו בקמפיין הזה בלבד. הבחירה אינה מעניקה הרשאות ניהול.</p>
        <p>הבחירה תעדכן את הטיוטה. כדי לשמור אותה בחשבון, שמרו את הקמפיין ב־Studio.</p>
        <label>שם מלא <span aria-hidden="true">*</span>
          <input required [value]="d.manager" (input)="d.manager=$any($event.target).value" [attr.aria-invalid]="invalid && !d.manager.trim()">
        </label>
        <label>תיאור קצר (לא חובה)
          <textarea rows="3" [value]="d.role" (input)="d.role=$any($event.target).value"></textarea>
        </label>
        <strong>תמונת פרופיל (לא חובה)</strong>
        <div class="actions">
          @if (d.photo) { <img [src]="media.resolve(d.photo)" alt="תצוגה מקדימה של תמונת המנהל"> }
          <input hidden #file type="file" accept="image/png,image/jpeg,image/webp" (change)="upload(file,d)">
          <button type="button" [disabled]="busy()" (click)="file.click()">{{busy()?'מעבד תמונה…':d.photo?'החלפת תמונה':'בחירת תמונה'}}</button>
          @if (d.photo) { <button type="button" [disabled]="busy()" (click)="d.photo='';error.set('')">הסרה</button> }
        </div>
        @if (invalid && !d.manager.trim()) { <p role="alert">יש למלא שם מלא.</p> }
        @if (error()) { <p role="alert">{{error()}}</p> }
        <div drawerActions class="actions">
          <button type="button" class="primary" [disabled]="busy()" (click)="save(d)">שמירה ובחירה</button>
          <button type="button" (click)="cancel()">ביטול</button>
        </div>
      </app-admin-details-drawer>
    }
  `,
  styles:[`
    app-admin-details-drawer {z-index:10000;--hm-admin-focus-ring:#51419a;--hm-admin-primary:#51419a}
    label {display:block;margin-block:14px;font-weight:600}
    input:not([hidden]),textarea,button {font:inherit;box-sizing:border-box;color:inherit;background:white;border:1px solid #d8dfeb;border-radius:8px;padding:8px 10px;min-height:36px}
    input:not([hidden]),textarea {display:block;width:100%;margin-top:5px;font-weight:400}
    input[hidden] {display:none}
    .actions {display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}
    button {cursor:pointer}
    .primary {background:var(--accent,#51419a);color:white;border-color:transparent}
    img {width:64px;height:64px;object-fit:cover;border-radius:50%}
    [role=alert] {color:#a11}
  `]
})
export class ManagerProfileDrawerComponent {
  @Output() chosen=new EventEmitter<ManagerProfile>();
  readonly media=inject(MediaStoreService);
  private readonly processor=inject(ImageProcessorService);
  readonly busy=signal(false);
  readonly error=signal('');
  draft:ManagerProfile|null=null;
  editing=false;
  invalid=false;
  open(profile?:Partial<ManagerProfile>) {
    this.editing=!!profile;
    this.invalid=false;
    this.error.set('');
    this.draft={manager:profile?.manager??'', role:profile?.role??'', photo:profile?.photo??''};
  }
  cancel() { this.draft=null;this.busy.set(false); }
  async upload(input:HTMLInputElement,d:ManagerProfile) {
    const file=input.files?.[0];
    if (!file || this.busy()) return;
    input.value='';
    this.busy.set(true);
    this.error.set('');
    try {
      const blob=await this.processor.process(file,'avatar');
      if (this.draft===d) d.photo=await this.media.save(blob);
    } catch {
      if (this.draft===d) this.error.set('לא ניתן להעלות את התמונה. נסו קובץ אחר.');
    } finally { if (this.draft===d) this.busy.set(false); }
  }
  save(d:ManagerProfile) {
    if (this.draft!==d || this.busy()) return;
    const profile=managerProfile(d.manager,d.role,d.photo);
    if (!profile) {this.invalid=true;return;}
    this.cancel();
    this.chosen.emit(profile);
  }
}
