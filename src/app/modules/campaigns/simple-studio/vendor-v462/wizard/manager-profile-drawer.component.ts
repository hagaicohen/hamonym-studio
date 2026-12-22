import { Component, Input, EventEmitter, Output, inject, signal } from '@angular/core';
import { AdminDetailsDrawerComponent } from '../../../../platform/components/admin-details-drawer/admin-details-drawer.component';
import { ImageProcessorService } from '../media/image-processor.service';
import { MediaStoreService } from '../media/media-store.service';
import { managerProfile } from './manager-profile';
import { blankSelection, ManagerChoice, Selection, validEmail, validPhone } from './manager-session';

@Component({
  standalone:true,selector:'ham-manager-profile-drawer',imports:[AdminDetailsDrawerComponent],
  template:`
    @if (draft; as d) {
      <app-admin-details-drawer [heading]="editing?'עריכת פרטי המנהל':'בחירת מנהל הקמפיין'" (closed)="cancel()">
        <div class="modes" role="group" aria-label="סוג מנהל הקמפיין">
          <button type="button" [attr.aria-pressed]="member" (click)="switchMode(true)">חבר הארגון</button>
          <button type="button" [attr.aria-pressed]="!member" (click)="switchMode(false)">אדם אחר</button>
        </div>
        @if (member) {
          @if (members.length > 6) {
            <label>חיפוש חבר ארגון<input type="search" [value]="query" (input)="query=$any($event.target).value"></label>
          }
          <div class="choices" role="group" aria-label="חברי הארגון">
            @for (person of members; track person.id) {
              @if (person.name.toLowerCase().includes(query.trim().toLowerCase())) {
                <button type="button" [attr.aria-pressed]="d.memberId===person.id" (click)="select(person)">
                  {{ person.name }} @if (d.memberId===person.id) { <span>✓ נבחר</span> }
                </button>
              }
            }
          </div>
          @if (!members.length) { <p>{{ listError ? 'לא ניתן לטעון את חברי הארגון' : 'אין חברי ארגון זמינים כרגע' }}</p> }
          @if (editing && !d.memberId) { <p>לבחירה שנשמרה אין מזהה חבר. יש לבחור את האדם מהרשימה.</p> }
        } @else {
          <label>שם מלא *
            <input required [value]="d.manager" (input)="d.manager=$any($event.target).value" [attr.aria-invalid]="invalid && !d.manager.trim()">
          </label>
        }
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
        <h3>פרטי קשר</h3>
        <label>כתובת דוא״ל<input type="email" dir="ltr" maxlength="254" autocomplete="off"
          [value]="d.email" (input)="d.email=$any($event.target).value; !d.email.trim() && (d.showEmail=false)"></label>
        <label class="toggle"><input type="checkbox" [checked]="d.showEmail" [disabled]="!d.email.trim()"
          (change)="d.showEmail=$any($event.target).checked">הצגת הדוא״ל בדף הקמפיין</label>
        <label>מספר טלפון<input type="tel" dir="ltr" maxlength="32" autocomplete="off"
          [value]="d.phone" (input)="d.phone=$any($event.target).value; !d.phone.trim() && (d.showPhone=false)"></label>
        <label class="toggle"><input type="checkbox" [checked]="d.showPhone" [disabled]="!d.phone.trim()"
          (change)="d.showPhone=$any($event.target).checked">הצגת הטלפון בדף הקמפיין</label>
        <small>הפרטים שייכים לקמפיין בלבד. לשמירה בחשבון יש לשמור את הקמפיין.</small>
        @if (invalid) { <p role="alert">{{member?'יש לבחור חבר ארגון מהרשימה.':'יש למלא שם מלא.'}}</p> }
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
    input:not([hidden]):not([type=checkbox]),textarea,button {font:inherit;box-sizing:border-box;color:inherit;background:white;border:1px solid #d8dfeb;border-radius:8px;padding:8px 10px;min-height:36px}
    input:not([hidden]):not([type=checkbox]),textarea {display:block;width:100%;margin-top:5px;font-weight:400}
    .modes {display:flex;gap:6px;margin-block-end:12px}
    .modes button {flex:1}
    .choices {display:grid;max-height:180px;overflow:auto;gap:4px}
    .choices button {display:flex;justify-content:space-between;text-align:right;overflow-wrap:anywhere}
    button[aria-pressed=true] {background:#edf5f0;border-color:#236e61;color:#205b50;font-weight:700}
    label.toggle {display:flex;align-items:center;gap:9px;min-height:44px;margin-top:-10px;cursor:pointer;font-weight:400}
    label.toggle input[type=checkbox],:host-context(#hwWizard) label.toggle input[type=checkbox] {
      width:18px;height:18px;min-width:18px;min-height:18px;padding:0;margin:0;appearance:auto;accent-color:#236e61
    }
    button:focus-visible,input:focus-visible {outline:2px solid #236e61;outline-offset:2px}
    input[hidden] {display:none}
    .actions {display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}
    button {cursor:pointer}
    .primary {background:var(--accent,#51419a);color:white;border-color:transparent}
    img {width:64px;height:64px;object-fit:cover;border-radius:50%}
    [role=alert] {color:#a11}
  `]
})
export class ManagerProfileDrawerComponent {
  @Input() members:ManagerChoice[]=[];
  @Input() listError=false;
  @Output() chosen=new EventEmitter<Selection>();
  member=false;
  query='';
  readonly media=inject(MediaStoreService);
  private readonly processor=inject(ImageProcessorService);
  readonly busy=signal(false);
  readonly error=signal('');
  draft:Selection|null=null;
  editing=false;
  invalid=false;
  open(current:Selection, member:boolean, editing:boolean) {
    this.editing=editing;
    this.member=member;
    this.query='';
    this.reset(editing ? {...current} : blankSelection());
  }
  private reset(value:Selection) {
    this.invalid=false;
    this.error.set('');
    this.busy.set(false);
    this.draft=value;
  }
  switchMode(member:boolean) {
    if (this.member===member) return;
    this.member=member;
    this.query='';
    this.reset(blankSelection());
  }
  select(person:ManagerChoice) {
    if (this.draft?.memberId!==person.id) this.reset(blankSelection(person));
  }
  cancel() { this.draft=null;this.busy.set(false); }
  async upload(input:HTMLInputElement,d:Selection) {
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
  save(d:Selection) {
    if (this.draft!==d || this.busy()) return;
    const person=this.member ? this.members.find(m=>m.id===d.memberId) : undefined;
    const profile=managerProfile(this.member ? person?.name ?? '' : d.manager,d.role,d.photo);
    if (!profile) {this.invalid=true;return;}
    this.invalid=false;
    const email=d.email.trim(),phone=d.phone.trim();
    if (email && !validEmail(email)) return this.error.set('יש להזין כתובת דוא״ל תקינה.');
    if (phone && !validPhone(phone)) return this.error.set('יש להזין מספר טלפון תקין.');
    this.cancel();
    this.chosen.emit({...profile,memberId:person ? person.id : null,email,phone,
      showEmail:!!email && d.showEmail,showPhone:!!phone && d.showPhone});
  }
}
