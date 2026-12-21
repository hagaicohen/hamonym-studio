import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { environment } from '../../../../../environments/environment';
import { CurrentContextService } from '../../../../core/services/current-context.service';
import { AuthService } from '../../../../core/services/auth.service';
import { adminReturnUrl } from '../../../../core/guards/super-admin.guard';

@Component({
  selector: 'app-admin-login-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-login-page.component.html',
  styleUrl: './admin-login-page.component.css',
})
export class AdminLoginPageComponent implements OnInit {
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private ctx = inject(CurrentContextService);
  private auth = inject(AuthService);

  email = '';
  password = '';
  showPassword = false;
  loading = false;
  errorMessage = '';

  ngOnInit(): void {
    // Already holding a platform-admin session on this browser (full or scoped) — skip straight in.
    const hasToken = !!localStorage.getItem('token');
    const isFullAdmin = localStorage.getItem('isSuperAdmin') === 'true';
    const hasScopedAccess = this.ctx.platformPermissions().length > 0;
    if (hasToken && (isFullAdmin || hasScopedAccess)) {
      this.ctx.setAdminMode(true);
      this.openPlatform();
    }
  }

  submit(): void {
    if (!this.email || !this.password) return;

    this.loading = true;
    this.errorMessage = '';

    this.http.post<any>(`${environment.apiUrl}/auth/login`, { email: this.email, password: this.password }).subscribe({
      next: (res) => {
        const permissions: string[] = res.user?.platform_permissions || [];
        if (!res.user?.is_super_admin && permissions.length === 0) {
          this.errorMessage = 'החשבון הזה אינו מוגדר כמנהל פלטפורמה';
          this.loading = false;
          return;
        }

        this.auth.setSession(res.token, res.user);

        this.ctx.setSuperAdmin(!!res.user?.is_super_admin);
        this.ctx.setPlatformPermissions(permissions);
        this.ctx.setAdminMode(true);

        this.openPlatform();
      },
      error: (err) => {
        this.errorMessage = err?.error?.error === 'Invalid credentials'
          ? 'אימייל או סיסמה שגויים'
          : 'אירעה שגיאה בהתחברות';
        this.loading = false;
      },
    });
  }

  private openPlatform(): void {
    const destination = adminReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl'));
    void this.router.navigateByUrl(destination ?? '/platform');
  }
}
