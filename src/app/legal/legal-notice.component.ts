import { Component, inject, input, output } from '@angular/core';
import { AuthService } from '../core/services/auth.service';
import { RouterLink } from '@angular/router';
import { environment } from '../../environments/environment';

@Component({
  standalone: true,
  selector: 'app-legal-notice',
  imports: [RouterLink],
  template: `
    @if (enabled) {
      <p dir="rtl"><small>
        @if (context() === 'donation') {
          הפרטים משמשים לביצוע התרומה או ההרשמה ולהפקת מסמכים, ומועברים לגוף מקבל התרומה ול־CardCom לצורך זה.
          מסירת הפרטים לבחירתך. ללא פרטי החובה לא ניתן להשלים את הפעולה.
        } @else if (context() === 'organization') {
          הפרטים והמסמכים משמשים לבדיקת ההצטרפות, לניהול הארגון ולגביית עמלה כשנדרש.
          הם זמינים לצוות המורשה ולספקי תשתית וסליקה לפי הפעולה. מסירתם לבחירתך; ללא פרטי החובה לא ניתן להשלים הצטרפות.
        } @else {
          הפרטים משמשים לפתיחת חשבון, להזדהות ולניהול הרשאות, ומעובדים אצל ספקי התשתית והדיוור המשמשים לשירות.
          מסירתם לבחירתך; ללא פרטי החובה לא ניתן לפתוח חשבון.
        }
        בעלת השליטה לצורכי הפלטפורמה היא פלאנוויז בע״מ.
        לעיון ותיקון אפשר לפנות ל־<a href="mailto:gad@planwize.com">gad&#64;planwize.com</a>.
        <a routerLink="/legal-review/privacy" target="_blank" rel="noopener noreferrer" aria-label="מדיניות פרטיות (נפתח בלשונית חדשה)">מדיניות פרטיות</a> ·
        <a routerLink="/legal-review/terms" target="_blank" rel="noopener noreferrer" aria-label="תנאי שימוש (נפתח בלשונית חדשה)">תנאי שימוש</a> ·
        <a routerLink="/legal-review/accessibility" target="_blank" rel="noopener noreferrer" aria-label="הצהרת נגישות (נפתח בלשונית חדשה)">הצהרת נגישות</a>.
      </small></p>
      @if (context() === 'donation' && !signedIn) {
        <label><input #guest type="checkbox" [attr.name]="nativeGuestValidation() ? 'guestTermsAccepted' : null" [required]="nativeGuestValidation()" (change)="confirmed.emit(guest.checked)">
          קראתי ואני מאשר/ת את תנאי השימוש לצורך בדיקת קבלה של עסקה זו.
        </label>
      }
    }
  `,
})
export class LegalNoticeComponent {
  readonly context = input.required<'account' | 'donation' | 'organization'>();
  readonly signedIn = Boolean(inject(AuthService).getToken());
  readonly nativeGuestValidation = input(false);
  readonly confirmed = output<boolean>();
  readonly enabled = environment.legalReview;
}
