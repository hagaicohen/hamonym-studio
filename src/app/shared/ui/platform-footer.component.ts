import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CardcomTrustComponent } from './cardcom-trust.component';

@Component({
  selector: 'app-platform-footer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CardcomTrustComponent],
  template: `
    <footer dir="rtl" [class.with-trust]="cardcom()">
      <nav aria-label="מידע משפטי">
        <a routerLink="/legal-review/terms" target="_blank" rel="noopener noreferrer" aria-label="תנאי שימוש (נפתח בלשונית חדשה)">תנאי שימוש</a>
        <a routerLink="/legal-review/privacy" target="_blank" rel="noopener noreferrer" aria-label="מדיניות פרטיות (נפתח בלשונית חדשה)">מדיניות פרטיות</a>
        <a routerLink="/legal-review/accessibility" target="_blank" rel="noopener noreferrer" aria-label="הצהרת נגישות (נפתח בלשונית חדשה)">הצהרת נגישות</a>
      </nav>
      @if (cardcom()) { <app-cardcom-trust /> }
    </footer>
  `,
  styles: `
    :host { display:block; flex-shrink:0; }
    footer { display:flex; align-items:center; justify-content:center; gap:12px; box-sizing:border-box; min-height:50px; padding:14px 18px; background:#fff; }
    footer.with-trust { justify-content:space-between; }
    nav { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:4px 18px; }
    a { color:#636875; font-size:12px; font-weight:400; text-decoration:none; }
    a:hover { color:#35434d; text-decoration:underline; }
    a:focus-visible { outline:2px solid #24577f; outline-offset:4px; }
    @media (max-width:650px) {
      footer { flex-direction:column; justify-content:center; gap:9px; padding:12px 8px; }
      nav { column-gap:13px; }
    }
  `,
})
export class PlatformFooterComponent {
  readonly cardcom = input(false);
}
