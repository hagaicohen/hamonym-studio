import { authReturnUrl, loginDestination, navigateAfterAuth } from '../../auth-navigation';
import { AuthService, CurrentUser } from '../../../../core/services/auth.service';
import { registeredOrganizations, registrationDrafts } from '../../../../core/utils/organization-registration-status';
import { OrganizationEntryService } from '../../../../core/services/organization-entry.service';
import { LoadingOverlayComponent } from '../../../../shared/components/loading-overlay/loading-overlay.component';

import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, signal } from '@angular/core';

import { environment } from '../../../../../environments/environment';

import { CommonModule } from '@angular/common';

import { inject } from '@angular/core';

import { defer, forkJoin, of, switchMap, first } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';

import { EntitiesService } from '../../../../core/services/entities.service';

import { CurrentEntityService } from '../../../../core/services/current-entity.service';

import { CurrentContextService } from '../../../../core/services/current-context.service';

import { AmbassadorService } from '../../../campaigns/services/ambassador.service';

import { DonationService } from '../../../campaigns/services/donation.service';

import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';

import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { HttpClient, HttpClientModule } from '@angular/common/http';

interface GoogleIdentity {
  initialize(options: { client_id: string; callback: (response: { credential?: string }) => void }): void;
  renderButton(host: HTMLElement, options: Record<string, string>): void;
}

const GOOGLE_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const GOOGLE_LOAD_TIMEOUT = 8000;

@Component({
  selector: 'app-login',

  standalone: true,

  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    HttpClientModule,
    LoadingOverlayComponent,
  ],

  templateUrl: './login.component.html',

  styleUrl: './login.component.css',
})
export class LoginComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('googleButton', { static: true }) private googleButton!: ElementRef<HTMLDivElement>;
  readonly googleConfigured = !!environment.googleClientId;
  readonly googleButtonState = signal<'loading' | 'ready' | 'unavailable'>('loading');
  private googleScriptListener?: AbortController;
  private googleScriptTimer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private googleResizeObserver?: ResizeObserver;
  private googleStarted = false;
  private googleWidth = 0;
  private readonly zone = inject(NgZone);
  private readonly auth = inject(AuthService);
  private organizationEntry = inject(OrganizationEntryService);
  loginForm: FormGroup;

  showPassword = false;

  loading = false;

  errorMessage = '';

  protected returnUrl: string | null = null;
  protected retryTarget: string | null = null;

  constructor(
    private fb: FormBuilder,

    private http: HttpClient,

    private router: Router,

    private route: ActivatedRoute,
  ) {
    this.loginForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],

      password: ['', [Validators.required, Validators.minLength(6)]],
    });
  }

  private entitiesService = inject(EntitiesService);

  private currentEntityService = inject(CurrentEntityService);

  private currentContextService = inject(CurrentContextService);

  private ambassadorService = inject(AmbassadorService);

  private donationService = inject(DonationService);

  private loadDonorRole(token: string): void {
    this.donationService.getMyDonations().pipe(catchError(() => of([]))).subscribe(donations => {
      if (localStorage.getItem('token') === token && donations.length) this.currentContextService.ensureDonorRole();
    });
  }

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    this.returnUrl = authReturnUrl(qp.get('returnUrl'));
    const email = qp.get('email');
    if (email) this.loginForm.patchValue({ email });
  }

  ngAfterViewInit(): void {
    if (environment.googleClientId) queueMicrotask(() => {
      if (!this.destroyed) this.initGoogle();
    });
  }

  retryGoogle(): void {
    if (!this.destroyed && environment.googleClientId && this.googleButtonState() === 'unavailable') {
      this.initGoogle(true);
    }
  }

  private initGoogle(retry = false): void {
    this.googleButtonState.set('loading');
    this.clearGoogleScriptWait();
    if (this.googleIdentity()) {
      this._renderGoogleButton();
      return;
    }

    let script = document.querySelector<HTMLScriptElement>('script[src="' + GOOGLE_SCRIPT_URL + '"]');
    if (retry) {
      script?.remove();
      script = null;
    }
    const appendScript = !script;
    if (!script) {
      script = document.createElement('script');
      script.src = GOOGLE_SCRIPT_URL;
      script.async = true;
    }

    const listener = this.googleScriptListener = new AbortController();
    const options = { once: true, signal: listener.signal };
    script.addEventListener('load', () => this._renderGoogleButton(), options);
    script.addEventListener('error', () => this.googleUnavailable(), options);
    // The index script may already have failed before navigation mounted this component.
    this.googleScriptTimer = setTimeout(() => {
      if (this.googleIdentity()) this._renderGoogleButton();
      else this.googleUnavailable();
    }, GOOGLE_LOAD_TIMEOUT);
    if (appendScript) document.head.append(script);
  }

  private googleIdentity(): GoogleIdentity | undefined {
    const identity = (window as Window & { google?: { accounts?: { id?: GoogleIdentity } } }).google?.accounts?.id;
    return typeof identity?.initialize === 'function' && typeof identity?.renderButton === 'function' ? identity : undefined;
  }

  private _renderGoogleButton(): void {
    if (this.destroyed || this.googleStarted) return;
    this.clearGoogleScriptWait();
    const identity = this.googleIdentity();
    const host = this.googleButton?.nativeElement;
    if (!identity || !host) {
      this.googleUnavailable();
      return;
    }

    try {
      identity.initialize({
        client_id: environment.googleClientId,
        callback: response => {
          if (!this.destroyed) this.zone.run(() => this.handleGoogleLogin(response?.credential ?? ''));
        },
      });
      this.googleStarted = true;
    } catch {
      this.googleUnavailable();
      return;
    }

    const render = () => {
      if (this.destroyed || !this.googleStarted) return;
      const width = Math.min(400, Math.floor(host.clientWidth));
      if (width <= 0 || width === this.googleWidth) return;
      try {
        host.replaceChildren();
        identity.renderButton(host, {
          theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: String(width),
        });
        this.googleWidth = width;
        this.googleButtonState.set('ready');
        this.clearGoogleScriptWait();
      } catch {
        this.googleUnavailable();
      }
    };
    render();
    if (!this.googleStarted) return;
    if (typeof ResizeObserver !== 'undefined') {
      this.googleResizeObserver = new ResizeObserver(render);
      this.googleResizeObserver.observe(host);
    }
    if (!this.googleWidth) {
      this.googleScriptTimer = setTimeout(() => {
        render();
        if (!this.googleWidth) this.googleUnavailable();
      }, GOOGLE_LOAD_TIMEOUT);
    }
  }

  private clearGoogleScriptWait(): void {
    this.googleScriptListener?.abort();
    this.googleScriptListener = undefined;
    clearTimeout(this.googleScriptTimer);
    this.googleScriptTimer = undefined;
  }

  private googleUnavailable(): void {
    this.clearGoogleScriptWait();
    this.googleResizeObserver?.disconnect();
    this.googleResizeObserver = undefined;
    this.googleStarted = false;
    this.googleWidth = 0;
    this.googleButton?.nativeElement.replaceChildren();
    this.googleButtonState.set('unavailable');
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.clearGoogleScriptWait();
    this.googleResizeObserver?.disconnect();
  }

  handleGoogleLogin(credential: string): void {
    if (this.loading) return;
    if (!credential) {
      this.errorMessage = 'לא התקבל אישור התחברות מ־Google. נסו לבחור את החשבון שוב.';
      return;
    }
    this.loading = true;

    this.errorMessage = '';
    this.retryTarget = null;

    this.http
      .post<any>(
        `${environment.apiUrl}/auth/google`,

        {
          credential,
        },
      )
      .pipe(timeout(30000))
      .subscribe({
        next: res => this.completeLogin(res),
        error: (err) => {
          this.errorMessage = err?.name === 'TimeoutError'
            ? 'שרת ההתחברות לא השיב בזמן. נסו להתחבר שוב.'
            : 'לא ניתן להשלים את ההתחברות עם Google. נסו שוב.';

          this.loading = false;
        },
      });
  }

  // Password and Google share the same session, role lookup and destination rules.
  private completeLogin(res: {token: string; user: CurrentUser & {is_super_admin?: boolean}; hasEntities: boolean}): void {
    if (this.destroyed) return;
    defer(() => {
      if (!res?.token || !res.user?.id) throw new Error('Missing login session');
      this.auth.setSession(res.token, res.user);
      localStorage.setItem('hasEntities', String(res.hasEntities));
      this.currentContextService.setSuperAdmin(!!res.user.is_super_admin);
      this.currentContextService.setAdminMode(false);
      return forkJoin({
        entitiesRes: this.entitiesService.getMyEntities(),
        ambassadorCampaigns: this.ambassadorService.getMyCampaigns(),
      });
    }).pipe(
      timeout(15000),
      first(),
      switchMap(({ entitiesRes, ambassadorCampaigns }) => {
        if (this.destroyed || this.auth.getToken() !== res.token) throw new Error('Login superseded');
        if (!Array.isArray(entitiesRes?.entities)) throw new Error('Invalid organization response');
        const allEntities: any[] = entitiesRes.entities;
        const entities = registeredOrganizations(allEntities);
        this.currentContextService.initFromLogin({ entities, ambassadorCampaigns });
        const active = this.currentContextService.active();
        const selected = entities.find(entity => entity.id === active?.context?.id);
        if (selected) {
          this.currentEntityService.currentEntity.set(selected);
          localStorage.setItem('currentEntity', JSON.stringify(selected));
          this.currentEntityService.setRole(selected.role);
        } else {
          this.currentEntityService.clear();
        }
        this.loadDonorRole(res.token);
        const target = loginDestination(this.returnUrl, !!entities.length, !!ambassadorCampaigns.length,
          !!registrationDrafts(allEntities).length);
        if (!this.returnUrl && selected && active?.role === 'entity-manager') {
          this.organizationEntry.enter(selected.id);
        }
        return this.continueTo(target, !this.returnUrl);
      }),
    ).subscribe({
      error: () => {
        this.loading = false;
        this.errorMessage = 'ההתחברות הצליחה, אך טעינת נתוני החשבון נכשלה. נסו להתחבר שוב.';
      },
    });
  }

  protected async continueTo(target: string, fromAccountCheck = false): Promise<void> {
    this.loading = true;
    this.errorMessage = '';
    this.retryTarget = null;
    if (!await navigateAfterAuth(this.router, target, fromAccountCheck)) {
      this.errorMessage = 'התחברת בהצלחה, אך לא הצלחנו לפתוח את העמוד.';
      this.retryTarget = target;
    }
    this.loading = false;
  }

  togglePassword(): void {
    this.showPassword = !this.showPassword;
  }

  submit(): void {
    if (this.loading) return;
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      this.errorMessage = 'יש להזין כתובת אימייל תקינה וסיסמה בת 6 תווים לפחות.';

      return;
    }

    this.loading = true;

    this.errorMessage = '';
    this.retryTarget = null;

    this.http
      .post<any>(
        `${environment.apiUrl}/auth/login`,

        this.loginForm.value,
      )
      .pipe(timeout(30000))
      .subscribe({
        next: res => this.completeLogin(res),
        error: (err) => {
          const backendError = err?.error?.error;

          switch (backendError) {
            case 'Invalid credentials':
              this.errorMessage = 'אימייל או סיסמה שגויים';

              break;

            case 'Email already exists':
              this.errorMessage = 'האימייל כבר קיים במערכת';

              break;

            default:
              this.errorMessage = err?.name === 'TimeoutError'
                ? 'שרת ההתחברות לא השיב בזמן. נסו להתחבר שוב.'
                : 'אירעה שגיאה בהתחברות';
          }

          this.loading = false;
        },
      });
  }
}
