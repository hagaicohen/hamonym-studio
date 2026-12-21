import { LegalNoticeComponent } from '../../../../legal/legal-notice.component';
import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';

import { AuthService } from '../../../../core/services/auth.service';
import { CurrentContextService } from '../../../../core/services/current-context.service';
import { authReturnUrl, navigateAfterAuth } from '../../auth-navigation';
import { timeout } from 'rxjs';
import { LoadingOverlayComponent } from '../../../../shared/components/loading-overlay/loading-overlay.component';

import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
@Component({
  selector: 'app-register',
  standalone: true,
  imports: [LegalNoticeComponent, HmIconComponent,
    CommonModule,
    RouterLink,
    ReactiveFormsModule,
    LoadingOverlayComponent,
  ],
  templateUrl: './register.component.html',
  styleUrls: ['./register.component.css'],
})
export class RegisterComponent implements OnInit {
  form: FormGroup;

  loading = false;

  errorMessage = '';

  showPassword = false;

  showConfirmPassword = false;

  private returnUrl: string | null = null;
  protected navigationFailed = false;

  constructor(
    private fb: FormBuilder,
    private authService: AuthService,
    private context: CurrentContextService,
    private router: Router,
    private route: ActivatedRoute,
  ) {
    this.form = this.fb.group({
      fullName: ['', Validators.required],

      email: ['', [Validators.required, Validators.email]],

      password: ['', [Validators.required, Validators.minLength(6)]],

      confirmPassword: ['', Validators.required],
    });
  }

  ngOnInit(): void {
    // Arriving from the donation-success "create an account" prompt — the
    // donor already typed these, so prefill instead of asking again.
    const qp = this.route.snapshot.queryParamMap;
    const email = qp.get('email');
    const name = qp.get('name');
    this.returnUrl = authReturnUrl(qp.get('returnUrl'));

    if (email) this.form.patchValue({ email });
    if (name) this.form.patchValue({ fullName: name });
  }

  // Carries the donor through to Login with the same context they arrived
  // with here — returnUrl (so Login still lands them back on /my-donations,
  // not its own default) and whatever email they typed (login.component.ts
  // already reads ?email= and prefills it — see its ngOnInit). Read from
  // this.form.value.email rather than the original query param, so it
  // reflects what they actually typed if they edited it before hitting the
  // "email already exists" error.
  get loginQueryParams(): Record<string, string> {
    const params: Record<string, string> = {};
    if (this.returnUrl) params['returnUrl'] = this.returnUrl;
    const email = this.form.get('email')?.value;
    if (email) params['email'] = email;
    return params;
  }

  togglePassword(): void {
    this.showPassword = !this.showPassword;
  }

  toggleConfirmPassword(): void {
    this.showConfirmPassword = !this.showConfirmPassword;
  }

  private async continueRegistration(newAccount = false): Promise<void> {
    this.loading = true;
    this.errorMessage = '';
    this.navigationFailed = !await navigateAfterAuth(this.router, this.returnUrl || '/welcome', newAccount && !this.returnUrl);
    if (this.navigationFailed) {
      this.errorMessage = 'החשבון נוצר בהצלחה, אך לא הצלחנו לפתוח את העמוד. אפשר לנסות שוב ללא הרשמה נוספת.';
    }
    this.loading = false;
  }

  submit(): void {
    if (this.loading) return;
    if (this.navigationFailed) {
      void this.continueRegistration();
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();

      return;
    }

    if (this.form.value.password !== this.form.value.confirmPassword) {
      this.errorMessage = 'הסיסמאות אינן תואמות';

      return;
    }

    this.loading = true;

    this.errorMessage = '';

    this.authService
      .register({
        full_name: this.form.value.fullName,

        email: this.form.value.email,

        password: this.form.value.password,
      })
      .pipe(timeout(30000))
      .subscribe({
        next: (response) => {
          try {
            if (!response?.token || !response.user?.id) throw new Error('Missing registration session');
            this.authService.setSession(response.token, response.user);
            this.context.setAdminMode(false);
            this.context.setSuperAdmin(false);
            this.context.initFromLogin({});
            void this.continueRegistration(response.hasEntities === false);
          } catch {
            this.loading = false;
            this.errorMessage = 'לא ניתן לשמור את פרטי הכניסה. נסו להתחבר עם החשבון שיצרתם.';
          }
        },

        error: (error) => {
          this.loading = false;
          if (error?.name === 'TimeoutError') {
            this.errorMessage = 'שרת ההרשמה לא השיב בזמן. נסו להתחבר כדי לבדוק אם החשבון נוצר.';
            return;
          }

          const backendError = error?.error?.error;

          // Matches login.component.ts's own translation of this same
          // backend error string, and points the donor at the "להתחברות"
          // link below (now carrying returnUrl+email — see loginQueryParams)
          // instead of leaving them stuck on a form they can't submit.
          this.errorMessage =
            backendError === 'Email already exists'
              ? 'האימייל הזה כבר רשום במערכת — אפשר להתחבר עם החשבון הקיים'
              : backendError || 'שגיאה ביצירת החשבון';
        },
      });
  }
}
