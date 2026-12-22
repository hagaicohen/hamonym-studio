import { ContentReadinessComponent } from '../../wizard/content-readiness.component';
import type { WizardCheck } from '../../wizard/wizard.types';
import { ManagementViewService } from '../management-view.service';
import { ChangeDetectionStrategy, Component, Input, Output, EventEmitter, InjectionToken, OnInit, Signal, computed, inject, signal } from '@angular/core';

/** The platform supplies verified server data and commands; Studio only renders it. */
export interface PublicationCheck {
  id: string;
  label: string;
  detail: string;
  complete: boolean;
  required: boolean;
  action?: 'save' | 'settings' | 'legacy' | 'organization' | 'identity';
}
export interface PublicationState {
  draftState?: 'new' | 'dirty' | 'saved' | 'saving' | 'failed';
  entityStatus?: string;
  loading: boolean;
  publishing: boolean;
  status: string;
  checks: PublicationCheck[];
  canPublish: boolean;
  publicUrl: string;
  error: string;
}
export interface StudioPublication {
  state: Signal<PublicationState>;
  refresh(): Promise<void>;
  saveAndRefresh(): Promise<void>;
  publish(): Promise<void>;
  openCheck(check: PublicationCheck): void;
  copyUrl(): Promise<void>;
}
export const STUDIO_PUBLICATION = new InjectionToken<StudioPublication>('HAMONYM platform publication');

// Display only. Never decode separators, the query or the fragment.
export function readableCampaignUrl(url: string): string[] {
  const [, origin, path, suffix] = url.match(/^((?:https?:)?\/\/[^/?#]*)?([^?#]*)(.*)$/i) ?? [];
  if (!path) return [url];
  try {
    decodeURIComponent(path); // reject malformed UTF-8 before changing any segment
    const decoded = path.replace(/%D[67]%[89AB][0-9A-F]/gi, pair => {
      const char = decodeURIComponent(pair);
      return /[\u0590-\u05ff]/.test(char) ? char : pair;
    });
    return ((origin ?? '') + decoded + suffix).split(/([\u0590-\u05ff]+(?:[-_][\u0590-\u05ff]+)*)/);
  } catch { return [url]; }
}

@Component({
  selector: 'ham-publication-checks',
  standalone: true,
  imports:[ContentReadinessComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; }
    .publication-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .publication-url { display: flex; align-items: center; gap: 8px; margin-block: 12px; }
    .publication-url-text { flex: 1; min-width: 0; font-size: 13px; overflow-wrap: anywhere; user-select: text; }
    .section {border-top:1px solid #dce5df;padding:12px 0;margin-top:6px}
    .section h3 {margin:0 0 6px;font-size:16px}
    .section p {margin:6px 0;line-height:1.5}
    .pending {background:#fff6e5;color:#80500c;padding:10px;border-radius:8px}
    .row {display:flex;justify-content:space-between;align-items:center;gap:8px}
    .row button,.conditions {cursor:pointer;background:none;border:none;padding:6px 0;color:#236e61;font:inherit}
    .conditions {display:flex;align-items:center;gap:8px;font-weight:600}
    .conditions svg {width:16px;fill:none;stroke:currentColor;stroke-width:2}
    .conditions[aria-expanded=true] svg {transform:rotate(180deg)}
    .issue {color:#855106}
    .muted {color:#68796f}
    .check {display:block;width:100%;text-align:right;border:0;background:transparent;padding:8px 0;color:#254d40;font:inherit;cursor:pointer}
    .check:disabled{opacity:1;cursor:default}
    .check small{display:block;line-height:1.45}
    .publication-error { color: #991b1b; }
    .publication-ready { padding: 16px; margin-bottom: 16px; border: 1px solid #a7e6c2; border-radius: 12px; background: #effcf5; color: #166534; }
    .publication-ready strong { font-size: 18px; }
    .publication-ready p { margin: 6px 0 0; }
    button:disabled { cursor: default; opacity: .5; }
  `],
  template: `@if (publication; as p) {
    @let s = p.state();
    @if (wizardMode) { <h2>מוכנות הקמפיין</h2> }
    <ham-content-readiness (edit)="openItem($event)" />
    <div class="section row" role="status">
      <strong>{{s.draftState ? states[s.draftState] : 'בודקים את מצב השמירה…'}}</strong>
      @if (!wizardMode && s.draftState && s.draftState !== 'saved') {
        <button type="button" [disabled]="s.loading || s.publishing || s.draftState==='saving'" (click)="p.saveAndRefresh()">שמור ובדוק מחדש</button>
      }
    </div>
    <div class="section">
      <h3>זכאות לפרסום</h3>
      @if (s.loading || s.publishing) {
        <p role="status">{{s.publishing?'מפרסמים את הקמפיין…':'בודקים נתונים והרשאות מול השרת…'}}</p>
      } @else if (s.error) {
        <p class="publication-error" role="alert">{{s.error}}</p>
      } @else if (s.status==='published') {
        <p class="publication-ready">הקמפיין פורסם</p>
      } @else if (s.entityStatus==='pending_review') {
        <p class="pending">הארגון ממתין לאישור. ניתן לשמור ולהמשיך לערוך את הטיוטה. פרסום וקבלת תרומות עדיין חסומים.</p>
      } @else if (s.canPublish) {
        <p class="publication-ready">הקמפיין מוכן לפרסום</p>
      } @else if (s.draftState==='new' || s.draftState==='dirty') {
        <p>יש לשמור את הטיוטה לבדיקת תנאי הפרסום בשרת.</p>
      } @else {
        <p class="issue">{{blockers().length?'נדרשות השלמות לפני הפרסום':'לא ניתן עדיין לאמת את הזכאות לפרסום'}}</p>
      }
      @if (!wizardMode && !s.loading && !s.publishing) {
        @if (!s.error && s.checks.length) {
          <button class="conditions" type="button" [attr.aria-expanded]="detailsOpen()" (click)="detailsOpen.set(!detailsOpen())">
            פירוט תנאי הפרסום
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 7 6 6 6-6"/></svg>
          </button>
          @if (detailsOpen()) {
            @for (check of s.checks; track check.id) {
              @if (check.id!=='saved' && (s.draftState==='saved' || check.id==='entity' || check.id==='payment')) {
                <button type="button" class="check" [disabled]="!check.action" (click)="p.openCheck(check)">
                  <strong [class.issue]="check.required && !check.complete" [class.muted]="!check.required">{{check.label}} · {{check.complete?'הושלם':check.required?'נדרש טיפול':'מידע בלבד'}}</strong>
                  <small>{{check.detail}}</small>
                </button>
              }
            }
          }
        }
        <div class="publication-actions">
          @if (s.status==='published') {
            @if (s.publicUrl) { <a class="hu-action primary" [href]="s.publicUrl" target="_blank" rel="noopener">צפה בקמפיין</a> }
          } @else if (s.canPublish && !s.error) {
            <button class="hu-action primary" type="button" (click)="p.publish()">פרסם קמפיין</button>
          } @else if (s.draftState==='saved' && !s.error) {
            @if (firstAction(); as check) {
              <button class="hu-action primary" type="button" (click)="p.openCheck(check)">השלם פרטים</button>
            }
          }
          <button class="hu-action" type="button" (click)="p.refresh()">בדוק מחדש</button>
        </div>
        @if (s.publicUrl) {
          <div class="publication-url"><span class="publication-url-text" dir="ltr">@for (part of displayUrl(s.publicUrl); track $index) {<bdi [dir]="$odd ? 'rtl' : 'ltr'">{{part}}</bdi>}</span><button class="hu-action" (click)="p.copyUrl()">העתק קישור</button></div>
        }
      }
    </div>
  } @else { <p class="publication-error" role="alert">חיבור הפרסום למערכת אינו זמין. יש לפתוח מחדש את Studio מתוך HAMONYM.</p> }`,
})
export class PublicationChecksComponent implements OnInit {
  readonly displayUrl = readableCampaignUrl;
  @Input() wizardMode=false;
  @Output() stepSelected=new EventEmitter<number>();
  private readonly view=inject(ManagementViewService);
  readonly states={new:'טיוטה טרם נשמרה בשרת',dirty:'יש שינויים שלא נשמרו',saved:'הטיוטה שמורה בשרת',saving:'שומרים את הטיוטה…',failed:'השמירה נכשלה'};
  openItem(item:WizardCheck) {
    if (this.wizardMode) this.stepSelected.emit(item.step);
    else if (item.target==='story') { this.view.closeDrawer(); this.view.openStory(); }
    else if (item.target==='hero') this.view.goEdit(item.target);
    else this.view.goPage(item.target ?? (item.step===3?'donations':'identity'));
  }
  readonly publication = inject(STUDIO_PUBLICATION, { optional: true });
  readonly detailsOpen = signal(false);
  readonly blockers = computed(() => this.publication?.state().checks.filter(check => check.required && !check.complete) || []);
  readonly firstAction = computed(() => this.blockers().find(check => check.action));
  ngOnInit(): void { void this.publication?.refresh(); }
}
