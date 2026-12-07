import { Component, OnInit, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../core/services/auth.service';
import { documents } from './documents-v1';
import { environment } from '../../environments/environment';

const pages = {
  terms: documents.TERMS_OF_USE,
  privacy: documents.PRIVACY_POLICY,
  accessibility: documents.ACCESSIBILITY,
};

@Component({
  standalone: true,
  selector: 'app-legal-review',
  imports: [RouterLink],
  template: `
    <main dir="rtl">
      <p role="status">תצוגת קבלה מקומית · נוסח עבודה · טרם נקבע מועד תחילה</p>
      @if (lines().length) {
        @for (line of lines(); track $index) {
          @if (line.startsWith('## ')) { <h2>{{ line.slice(3) }}</h2> }
          @else if (line.startsWith('# ')) { <h1>{{ line.slice(2) }}</h1> }
          @else if (line) { <p>{{ line }}</p> }
        }
        @if (isTerms() && token) {
          @if (accepted()) {
            <p role="status">אישור הבדיקה כבר תועד לגרסה זו.</p>
          } @else if (version()) {
            <label><input #confirmation type="checkbox" (change)="checked.set(confirmation.checked)"> קראתי ואני מאשר/ת את תנאי השימוש לצורך בדיקת קבלה.</label>
            <button type="button" [disabled]="!checked() || busy() || !version()" (click)="accept()">שמירת אישור</button>
          }
          @if (error()) { <p role="alert">{{ error() }}</p> }
        }
      } @else { <h1>המסמך לא נמצא</h1> }
      <p><a routerLink="/">חזרה לאתר</a></p>
    </main>
  `,
  styles: [`main { max-width: 48rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.7; }
    button { margin-inline-start: .75rem; } a { text-decoration: underline; }`],
})
export class LegalReviewComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  readonly token = environment.legalReview ? this.auth.getToken() : null;
  readonly lines = signal<string[]>([]);
  readonly isTerms = signal(false);
  readonly version = signal('');
  readonly accepted = signal(false);
  readonly checked = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  private readonly endpoint = '/api/legal-review/terms';

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      const key = params.get('document') ?? '';
      const document = Object.hasOwn(pages, key) ? pages[key as keyof typeof pages] : '';
      this.lines.set(document ? document.split(/\r?\n/) : []);
      this.isTerms.set(key === 'terms');
      this.checked.set(false);
      this.version.set('');
      this.accepted.set(false);
      this.error.set('');
      if (key === 'terms' && this.token) {
        this.http.get<{ version: string; accepted: boolean }>(this.endpoint, this.options()).subscribe({
          next: result => { this.version.set(result.version); this.accepted.set(result.accepted); },
          error: () => this.error.set('שירות האישורים המקומי אינו זמין.'),
        });
      }
    });
  }

  accept(): void {
    if (!this.checked() || this.busy() || !this.version()) return;
    this.busy.set(true);
    this.error.set('');
    this.http.post(this.endpoint, { accepted: true, version: this.version() }, this.options()).subscribe({
      next: () => { this.accepted.set(true); this.busy.set(false); },
      error: () => { this.error.set('לא ניתן היה לשמור את האישור.'); this.busy.set(false); },
    });
  }

  private options() {
    return { headers: new HttpHeaders({ Authorization: `Bearer ${this.token}` }) };
  }
}
