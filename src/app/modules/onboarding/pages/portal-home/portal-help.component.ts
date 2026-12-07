import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Meta, Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { catchError, forkJoin, map, of, throwError } from 'rxjs';
import { HmIconComponent, HmIconName } from '../../../../shared/ui/design-system/icon.component';
import { PortalContentService } from './portal-content.service';
import guides from './portal-help-guides.json';

@Component({
  standalone: true,
  imports: [RouterLink, HmIconComponent],
  template: `
    <section dir="rtl" aria-labelledby="help-title">
      <h1 id="help-title">מרכז העזרה</h1>
      <p>בחרו מדריך לפי הפעולה שאתם רוצים לבצע.</p>
      <ul class="help-grid">
        @for (guide of guides; track guide.slug) {
          <li class="help-card">
            <app-icon [name]="guide.icon" [size]="23" tone="brand" />
            <div>
              <h2>{{ guide.audience }}</h2>
              <p>{{ guide.summary }}</p>
              @if (published()?.get(guide.slug); as article) {
                <a [routerLink]="['/news', article.slug]">{{ article.title }}</a>
              } @else if (published()) {
                <span>המדריך בהכנה</span>
              }
            </div>
          </li>
        }
      </ul>
      @if (published() === null) {
        <p role="status">המדריכים אינם זמינים כרגע. אפשר לפנות אלינו לקבלת עזרה.</p>
      }
      <section aria-labelledby="help-contact">
        <h2 id="help-contact">צריכים עזרה נוספת?</h2>
        <p>פנו אל גד אבגי או לחגי כהן.</p>
        <div class="help-contact">
          <a href="mailto:gad@planwize.com" dir="ltr">gad&#64;planwize.com</a>
        </div>
      </section>
    </section>
  `,
  styles: [`
    :host { display:block; padding-block:24px; }
    h1 { font-size:clamp(26px, 5vw, 32px); margin:0 0 8px; }
    h2 { font-size:18px; margin:0 0 6px; }
    p { margin:0 0 8px; }
    .help-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 248px), 1fr));
      gap:12px; list-style:none; margin:20px 0 24px; padding:0; }
    .help-card { display:flex; align-items:flex-start; gap:12px; padding:14px; min-width:0;
      border:1px solid #e4e7eb; border-radius:12px; background:#f8f9fb; overflow-wrap:anywhere; }
    .help-card app-icon { flex-shrink:0; }
    .help-contact { display:flex; flex-wrap:wrap; gap:12px; }
    a { color:#5239ba; text-underline-offset:3px; }
    a:focus-visible { outline:2px solid #5239ba; outline-offset:3px; }
  `],
})
export class PortalHelpComponent {
  readonly guides = guides.map(guide => ({...guide, icon:guide.icon as HmIconName}));
  private readonly content = inject(PortalContentService);
  readonly published = toSignal(forkJoin(this.guides.map(guide =>
    this.content.publicDetail(guide.slug).pipe(
      catchError(error => error instanceof HttpErrorResponse && error.status === 404 ? of(null) : throwError(() => error)),
    ),
  )).pipe(
    map(rows => new Map(rows.flatMap(row => row ? [[row.slug,row] as const] : []))),
    catchError(() => of(null)),
  ));

  constructor() {
    inject(Title).setTitle('מרכז העזרה — המונים');
    inject(Meta).updateTag({name:'description',content:'מדריכי עזרה לתורמים, לשגרירים ולמנהלי קמפיינים וארגונים בהמונים.'});
  }
}
