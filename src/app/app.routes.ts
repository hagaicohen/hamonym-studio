import { CAMPAIGN_INTENT } from './modules/campaigns/pages/campaign-creation-entry/creation-flow';
import archiveAliases from './modules/onboarding/pages/portal-home/portal-archive-aliases.json';
import { environment } from '../environments/environment';
// app.routes.ts

import { inject } from '@angular/core';
import { Routes, UrlSegment, UrlMatchResult, CanDeactivateFn, Router, ActivatedRouteSnapshot } from '@angular/router';
import { AppLayoutComponent } from './core/layout/app-layout/app-layout.component';
import { AuthLayoutComponent } from './modules/auth/layouts/auth-layout/auth-layout.component';
import { AnalyticsRangeService, CAMPAIGN_RANGE_DEFAULT } from './core/services/analytics-range.service';
import { CampaignWorkspaceShellComponent } from './modules/campaigns/shared/components/campaign-workspace-shell/campaign-workspace-shell.component';
import { contextGuard, hasSavedContext } from './core/guards/context.guard';
import { campaignEditorGuard } from './core/guards/campaign-editor.guard';
import { superAdminGuard, portalAdminGuard, platformSectionGuard } from './core/guards/super-admin.guard';
import { authGuard } from './core/guards/auth.guard';
import { welcomeGuard } from './core/guards/welcome.guard';
import { aiFeatureGuard } from './core/guards/ai-feature.guard';

// Campaign Builder Studio: leaving with unsaved edits asks first.
const studioLeaveGuard = (page: { canLeave?: () => boolean } | null) => page?.canLeave ? page.canLeave() : true;
const simpleStudioLeaveGuard: CanDeactivateFn<{ leave: (url: string) => boolean | Promise<boolean> }> = (page, _route, _state, next) => page.leave(next.url);
const portalContentLeaveGuard: CanDeactivateFn<{ allowContentNavigation: (url: string) => boolean }> =
  (page, _route, _state, next) => page.allowContentNavigation(next.url);
import { devOnlyGuard } from './core/guards/dev-only.guard';
import { DEV_ONLY_ROUTES } from './modules/dev/dev-only.routes';

// These must be declared above campaigns/:slug/:ambassadorSlug to avoid being swallowed by the wildcard
const AMBASSADOR_STUDIO_ROUTE = {
  path: 'campaigns/:id/ambassador-studio',
  canActivate: [contextGuard],
  loadComponent: () =>
    import('./modules/campaigns/pages/ambassador-studio-page/ambassador-studio-page.component').then(
      (m) => m.AmbassadorStudioPageComponent,
    ),
};

// Campaign ids are always DB UUIDs (campaigns.id, gen_random_uuid()) — this
// matcher only claims a 'campaigns/<id>[...]' URL when the id segment is
// actually UUID-shaped, so CAMPAIGN_WORKSPACE_ROUTE can never collide with
// sibling flat routes that also live at 'campaigns/<word>' or
// 'campaigns/<slug>/<slug>' (campaigns/discover, the bare campaigns/:slug
// public page, campaigns/:slug/:ambassadorSlug) regardless of array order —
// those values aren't UUIDs, so this route simply doesn't match and the
// router falls through to them. Replaces an ordinary `path: 'campaigns/:id'`
// string: being a plain wildcard, it could only ever be disambiguated from
// those siblings by array position, and no single position satisfied both a
// bare 1-segment collision (with discover/:slug) and a 2-segment-plus-child
// collision (with :slug/:ambassadorSlug) at once — found 2026-09-24 after
// two rounds of reordering each fixed one collision while reintroducing the
// other (campaigns/:id/dashboard etc. were being swallowed by
// campaigns/:slug/:ambassadorSlug once this route was moved late enough to
// stop swallowing campaigns/discover).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function campaignIdMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  // A bare campaign UUID is a public campaign URL, not a management workspace.
  if (segments.length < 3 || segments[0].path !== 'campaigns' || !UUID_RE.test(segments[1].path)) {
    return null;
  }
  return { consumed: segments.slice(0, 2), posParams: { id: segments[1] } };
}

// Campaign Workspace persistent shell (2026-09-23) — all 12 pages that
// render the Workspace sidebar are nested here as children of one
// campaigns/:id parent instead of each being its own flat top-level route.
// contextGuard now runs once on entry instead of on every internal click,
// and CampaignWorkspaceShellComponent's sidebar/router-outlet stay mounted
// across all of them — see app.component.ts's workspaceKey() for the
// matching loader-suppression half of this fix. ambassador-studio and
// :id/edit are deliberately NOT here — they're full-screen Studio/editor
// pages, not part of the Workspace shell.
const CAMPAIGN_WORKSPACE_ROUTE = {
  matcher: campaignIdMatcher,
  canActivate: [contextGuard],
  component: CampaignWorkspaceShellComponent,
  data: { sharedHeader: true },
  children: [
    {
      path: 'ambassadors',
      loadComponent: () =>
        import('./modules/campaigns/pages/campaign-ambassadors-page/campaign-ambassadors-page.component').then(
          (m) => m.CampaignAmbassadorsPageComponent,
        ),
    },
    {
      path: 'dashboard',
      providers: [AnalyticsRangeService, { provide: CAMPAIGN_RANGE_DEFAULT, useValue: 'all' }],
      loadComponent: () =>
        import('./modules/campaigns/pages/campaign-dashboard-page/campaign-dashboard-page.component').then(
          (m) => m.CampaignDashboardPageComponent,
        ),
    },
    {
      path: 'updates',
      loadComponent: () =>
        import('./modules/campaigns/pages/campaign-workspace-content/campaign-workspace-content.component').then(
          (m) => m.CampaignWorkspaceContentComponent,
        ),
    },
    {
      path: 'rewards',
      providers: [AnalyticsRangeService, { provide: CAMPAIGN_RANGE_DEFAULT, useValue: 'all' }],
      loadComponent: () =>
        import('./modules/campaigns/pages/campaign-rewards-page/campaign-rewards-page.component').then(
          (m) => m.CampaignRewardsPageComponent,
        ),
    },
    {
      path: 'sponsors',
      loadComponent: () =>
        import('./modules/campaigns/pages/campaign-sponsors-page/campaign-sponsors-page.component').then(
          (m) => m.CampaignSponsorsPageComponent,
        ),
    },
    {
      path: 'registration',
      loadComponent: () =>
        import('./modules/campaigns/pages/campaign-registration-page/campaign-registration-page.component').then(
          (m) => m.CampaignRegistrationPageComponent,
        ),
    },
    // RegistrationsPageComponent renders its own back-button/title (not the
    // sidebar, now owned by the shell) when it detects it was reached via
    // :id (this route) rather than the entity-wide ?campaignId= query param
    // (/registrations). See registrations-page.component.ts's campaignScoped flag.
    {
      path: 'registrations',
      loadComponent: () =>
        import('./modules/registrations/pages/registrations-page/registrations-page.component').then(
          (m) => m.RegistrationsPageComponent,
        ),
    },
    {
      path: 'donation',
      loadComponent: () =>
        import('./modules/campaigns/pages/campaign-donation-page/campaign-donation-page.component').then(
          (m) => m.CampaignDonationPageComponent,
        ),
    },
    {
      path: 'settings',
      loadComponent: () =>
        import('./modules/campaigns/pages/campaign-settings-page/campaign-settings-page.component').then(
          (m) => m.CampaignSettingsPageComponent,
        ),
    },
    {
      path: 'visibility',
      loadComponent: () =>
        import('./modules/campaigns/pages/campaign-visibility-page/campaign-visibility-page.component').then(
          (m) => m.CampaignVisibilityPageComponent,
        ),
    },
    // Same campaignScoped-detection pattern as registrations — the three
    // "תרומות ונתונים" pages (Donations/Donors/Reports) are shared with the
    // entity-wide ?campaignId= routes below (under AppLayoutComponent).
    {
      path: 'donations',
      providers: [AnalyticsRangeService, { provide: CAMPAIGN_RANGE_DEFAULT, useValue: 'all' }],
      loadComponent: () =>
        import('./modules/donations/pages/donations-page/donations-page.component').then(
          (m) => m.DonationsPageComponent,
        ),
    },
    {
      path: 'donors',
      loadComponent: () =>
        import('./modules/donors/pages/donors-page/donors-page.component').then(
          (m) => m.DonorsPageComponent,
        ),
    },
    {
      path: 'reports',
      providers: [AnalyticsRangeService, { provide: CAMPAIGN_RANGE_DEFAULT, useValue: '30d' }],
      loadComponent: () =>
        import('./modules/reports/pages/reports-page/reports-page.component').then(
          (m) => m.ReportsPageComponent,
        ),
    },
  ],
};

export const routes: Routes = [

  /* ========================================
     MOCK PAYMENT — ללא auth, ללא layout
     מחליף את Cardcom בסביבת פיתוח
  ======================================== */
  {
    path: 'legal-review/:document',
    canMatch: [() => environment.legalReview || Reflect.get(environment, 'publicLegal') === true],
    loadComponent: () => import('./legal/legal-review.component').then(m => m.LegalReviewComponent),
  },
  {
    path: 'mock-payment',
    loadComponent: () =>
      import('./modules/campaigns/pages/mock-payment-page/mock-payment-page.component').then(
        (m) => m.MockPaymentPageComponent,
      ),
  },

  /* ========================================
     ADMIN — כניסה ייעודית ל-Super Admin
     ללא auth, ללא layout, ללא Topbar/Sidebar
  ======================================== */
  {
    path: 'admin',
    loadComponent: () =>
      import('./modules/platform/pages/admin-login-page/admin-login-page.component').then(
        (m) => m.AdminLoginPageComponent,
      ),
  },

  /* ========================================
     RESET PASSWORD — ללא auth, ללא layout
     נכנסים אליו דרך קישור שמייצר מנהל הפלטפורמה
  ======================================== */
  {
    path: 'reset-password',
    loadComponent: () =>
      import('./modules/auth/pages/reset-password/reset-password.component').then(
        (m) => m.ResetPasswordComponent,
      ),
  },

  /* ========================================
     PORTAL — public pages and guarded account journeys
  ======================================== */

  {
    path: '',
    data: { portalFooter: true },
    loadComponent: () => import('./modules/onboarding/pages/portal-home/portal-shell.component')
      .then(m => m.PortalShellComponent),
    children: [
      { path: '', pathMatch: 'full', loadComponent: () => import('./modules/onboarding/pages/portal-home/portal-home.component')
        .then(m => m.PortalHomeComponent) },
      // Only the creation journey uses the public shell. Ordinary workspace
      // visits continue to the existing guarded list (including ambassadors).
      { path: 'campaigns', pathMatch: 'full',
        canMatch: [() => {
          const params = inject(Router).getCurrentNavigation()?.extractedUrl.queryParamMap;
          return params?.get('entry') === 'first' || params?.get('intent') === CAMPAIGN_INTENT
            || !localStorage.getItem('token')
            || !hasSavedContext();
        }],
        loadComponent: () => import('./modules/campaigns/pages/campaign-creation-entry/campaign-creation-entry.component')
          .then(m => m.CampaignCreationEntryComponent) },
      { path: 'campaigns/discover', loadComponent: () => import('./modules/campaigns/pages/campaign-discover/campaign-discover.component')
        .then(m => m.CampaignDiscoverComponent) },
      {
        // Every real entry point to this wizard (topbar, /welcome,
        // Platform Admin quick action, Settings "add entity",
        // no-organization-state) is already reached only while logged in --
        // the backend's own POST /api/entities requires an authenticated
        // user (entities.created_by_user_id). Without this guard an
        // anonymous visitor to the bare URL could fill the entire 6-step
        // wizard only to hit a raw, untranslated "Unauthorized" on final
        // submit, with no explanation and no way back. 2026-09-10, Launch
        // Closure live-walkthrough -- this is exactly how it was found.
        path: 'organization-registration',
        canActivate: [authGuard],
        loadComponent: () =>
          import(
            './modules/organization-registration/pages/organization-registration/organization-registration.component'
          ).then((m) => m.OrganizationRegistrationComponent),
      },
      { path: 'my-donations', canActivate: [authGuard],
        loadComponent: () => import('./modules/campaigns/pages/my-donations/my-donations.component')
          .then(m => m.MyDonationsComponent) },
      { path: 'help', loadComponent: () => import('./modules/onboarding/pages/portal-home/portal-help.component').then(m => m.PortalHelpComponent) },
      { path: 'news/:slug', loadComponent: () => import('./modules/onboarding/pages/portal-home/portal-content-render.component').then(m => m.PortalContentPageComponent) },
      { path: 'platform/portal/preview', canActivate: [portalAdminGuard], data: {privatePortal:true},
        loadComponent: () => import('./modules/onboarding/pages/portal-home/portal-home.component').then(m => m.PortalHomeComponent) },
      { path: 'platform/portal/preview/campaigns', canActivate: [portalAdminGuard], data: {privatePortal:true},
        loadComponent: () => import('./modules/campaigns/pages/campaign-discover/campaign-discover.component').then(m => m.CampaignDiscoverComponent) },
      ...(['organizations', 'how-it-works', 'support'] as const).map(path => ({
        path, data: {portalPage:path},
        loadComponent: () => import('./modules/onboarding/pages/portal-home/portal-info.component')
          .then(m => m.PortalInfoComponent),
      })),
    ],
  },

  {
    path: '',
    component: AuthLayoutComponent,
    children: [
      {
        path: 'login',
        loadComponent: () =>
          import('./modules/auth/pages/login/login.component').then(
            (m) => m.LoginComponent,
          ),
      },
      {
        path: 'register',
        loadComponent: () =>
          import('./modules/auth/pages/register/register.component').then(
            (m) => m.RegisterComponent,
          ),
      },
      {
        path: 'welcome',
        canActivate: [welcomeGuard],
        loadComponent: () =>
          import('./modules/onboarding/pages/welcome/welcome.component').then(
            (m) => m.WelcomeComponent,
          ),
      },
    ],
  },

  /* ========================================
     CAMPAIGN STUDIO — full screen, no shell
  ======================================== */

  {
    path: 'mvp-studio/create',
    data: { studioWorkspace: true },
    canActivate: [campaignEditorGuard],
    canDeactivate: [studioLeaveGuard],
    loadComponent: () => import('./modules/campaigns/mvp-studio/mvp-studio.component').then(m => m.MvpStudioComponent),
  },
  {
    path: 'mvp-studio/:id',
    data: { studioWorkspace: true },
    canActivate: [campaignEditorGuard],
    canDeactivate: [studioLeaveGuard],
    loadComponent: () => import('./modules/campaigns/mvp-studio/mvp-studio.component').then(m => m.MvpStudioComponent),
  },
  {
    path: 'campaigns/create/simple-studio',
    data: { sharedHeader: true, studioWorkspace: true },
    canActivate: [campaignEditorGuard],
    canDeactivate: [simpleStudioLeaveGuard],
    loadComponent: () => import('./modules/campaigns/simple-studio/simple-studio-page.component').then(m => m.SimpleStudioPageComponent),
  },
  {
    path: 'campaigns/:id/simple-studio',
    data: { sharedHeader: true, studioWorkspace: true },
    canActivate: [campaignEditorGuard],
    canDeactivate: [simpleStudioLeaveGuard],
    loadComponent: () => import('./modules/campaigns/simple-studio/simple-studio-page.component').then(m => m.SimpleStudioPageComponent),
  },
  {
    path: 'campaigns/create',
    pathMatch: 'full',
    data: { sharedHeader: true, studioWorkspace: true },
    canActivate: [campaignEditorGuard],
    canDeactivate: [simpleStudioLeaveGuard],
    loadComponent: () => import('./modules/campaigns/simple-studio/simple-studio-page.component').then(m => m.SimpleStudioPageComponent),
  },
  {
    path: 'campaigns/create/classic',
    canActivate: [campaignEditorGuard],
    loadComponent: () =>
      import(
        './modules/campaigns/studio/pages/campaign-studio-page/campaign-studio-page.component'
      ).then((m) => m.CampaignStudioPageComponent),
  },

  // New, unsaved campaign in the Campaign Builder Studio. Same guard as
  // campaigns/create; declared before campaigns/:id/studio so 'create' is
  // never read as a campaign id.
  {
    path: 'campaigns/create/studio',
    canActivate: [campaignEditorGuard],
    canDeactivate: [studioLeaveGuard],
    loadComponent: () =>
      import(
        './modules/campaigns/studio/pages/campaign-builder-studio-page/campaign-builder-studio-page.component'
      ).then((m) => m.CampaignBuilderStudioPageComponent),
  },

  {
    path: 'campaigns/create/ai',
    canActivate: [campaignEditorGuard, aiFeatureGuard],
    loadComponent: () =>
      import(
        './modules/campaigns/pages/ai-campaign-creation-page/ai-campaign-creation-page.component'
      ).then((m) => m.AiCampaignCreationPageComponent),
  },

  // Same component as campaigns/create/ai — it reads the URL itself to
  // decide creationMode('partner') vs the campaign flow (see
  // ai-campaign-creation-page.component.ts's ngOnInit). authGuard, not
  // campaignEditorGuard: creating a first Partner must work for a user with
  // NO existing entity-manager role yet — campaignEditorGuard would block
  // exactly that person (see partners-list-page.component.ts's own
  // createPartner(), which has the same no-prerequisite requirement).
  // No aiFeatureGuard here either, same reason — a brand-new user has no
  // entity yet for the flag to live on; the backend's own
  // requireAiAccessFromBody middleware allows this one specific case
  // (missing entityId + zero existing entities) through instead.
  {
    path: 'partners/create/ai',
    canActivate: [authGuard],
    loadComponent: () =>
      import(
        './modules/campaigns/pages/ai-campaign-creation-page/ai-campaign-creation-page.component'
      ).then((m) => m.AiCampaignCreationPageComponent),
  },

  {
    path: 'campaigns/:id/edit',
    data: { sharedHeader: true, studioWorkspace: true },
    canActivate: [campaignEditorGuard],
    canDeactivate: [simpleStudioLeaveGuard],
    loadComponent: () => import('./modules/campaigns/simple-studio/simple-studio-page.component').then(m => m.SimpleStudioPageComponent),
  },
  {
    path: 'campaigns/:id/classic',
    canActivate: [campaignEditorGuard],
    loadComponent: () =>
      import(
        './modules/campaigns/studio/pages/campaign-studio-page/campaign-studio-page.component'
      ).then((m) => m.CampaignStudioPageComponent),
  },

  // Campaign Builder Studio: the default campaign editor; the classic Wizard
  // routes above stay as the rollback (modules/campaigns/campaign-editor-route.ts).
  {
    path: 'campaigns/:id/studio',
    canActivate: [campaignEditorGuard],
    canDeactivate: [studioLeaveGuard],
    loadComponent: () =>
      import(
        './modules/campaigns/studio/pages/campaign-builder-studio-page/campaign-builder-studio-page.component'
      ).then((m) => m.CampaignBuilderStudioPageComponent),
  },

  // Phase 3 — Page Builder Owner Context. Same Builder/Renderer as
  // campaigns/:id/edit, pointed at a Partner entity's own draft instead of a
  // campaign's — see docs/PAGE_BUILDER_OWNERSHIP_MODEL_ADR.md. Ownership is
  // enforced server-side (requireEntityOwnership on /api/entities/:id/draft),
  // authGuard here only gates "must be logged in".
  {
    path: 'partners/:id/builder',
    canActivate: [authGuard],
    loadComponent: () =>
      import(
        './modules/campaigns/studio/pages/partner-builder-page/partner-builder-page.component'
      ).then((m) => m.PartnerBuilderPageComponent),
  },

  // Partner identity/contact details (name/phone/email/website/logo) —
  // deliberately separate from the Builder above, which is only about the
  // public page's own content. See docs/DECISIONS.md (2026-08-04).
  {
    path: 'partners/:id/details',
    canActivate: [authGuard],
    loadComponent: () =>
      import(
        './modules/campaigns/pages/partner-details-page/partner-details-page.component'
      ).then((m) => m.PartnerDetailsPageComponent),
  },

  // Campaign Participation Builder (Phase 5 model refinement, 2026-07-30) —
  // :id is a campaign_partners row id, not an entity. Ownership enforced
  // server-side the same way (requireAuth + assertCampaignOwnership inside
  // the service), authGuard here only gates "must be logged in".
  {
    path: 'campaign-partners/:id/builder',
    canActivate: [authGuard],
    loadComponent: () =>
      import(
        './modules/campaigns/studio/pages/campaign-partner-builder-page/campaign-partner-builder-page.component'
      ).then((m) => m.CampaignPartnerBuilderPageComponent),
  },

  /* ========================================
     PUBLIC — no shell, no auth
  ======================================== */

  // Phase 4 — Partner Management, Epic 3 (Invite). No guard — must render
  // for logged-out visitors (offers login/register) and logged-in ones
  // (offers accept) alike; the accept action itself is auth-checked
  // server-side (POST /api/invites/:token/accept requires a valid JWT).
  {
    path: 'accept-invite',
    loadComponent: () =>
      import('./modules/auth/pages/accept-invite/accept-invite.component')
        .then((m) => m.AcceptInviteComponent),
  },

  // Phase 5, Sprint 5.1 — Public Partner Page. id-based (no slug yet — see
  // docs/PARTNER_DOMAIN_MODEL_ADR.md §8, deliberately not implemented until
  // actually needed). Renderer-only: no Builder, no auth, no navigation —
  // those are later sprints.
  {
    path: 'partners/:id/view',
    data: { campaignFooter: true },
    loadComponent: () =>
      import('./modules/campaigns/pages/partner-public-page/partner-public-page.component')
        .then((m) => m.PartnerPublicPageComponent),
  },

  {
    path: 'campaigns/:slug/success',
    loadComponent: () =>
      import('./modules/campaigns/pages/donation-success/donation-success.component')
        .then((m) => m.DonationSuccessComponent),
  },

  {
    path: 'receipts/:id',
    loadComponent: () =>
      import('./modules/campaigns/pages/receipt-view/receipt-view.component')
        .then((m) => m.ReceiptViewComponent),
  },

  AMBASSADOR_STUDIO_ROUTE,
  // Positioned here (before campaigns/:slug/:ambassadorSlug) — safe now that
  // it's a UUID-gated matcher, not a plain wildcard. See its own comment.
  CAMPAIGN_WORKSPACE_ROUTE,

  /* OpenFields entity-credentials feasibility POC (2026-09-27), dev-only —
     see openfields-poc-page.component.ts's own doc comment. Not linked from
     any nav/menu, reached only by typing the URL directly. Isolated from
     Checkout V2/the hosted iframe flow -- creates no donation. */
  {
    path: 'dev/openfields-poc',
    canActivate: [devOnlyGuard],
    loadComponent: () =>
      import('./modules/dev/pages/openfields-poc/openfields-poc-page.component')
        .then((m) => m.OpenfieldsPocPageComponent),
  },

  /* Design-system showcase and other local-only pages; empty in production. */
  ...DEV_ONLY_ROUTES,

  /* ========================================
     PUBLIC AUTHENTICATED — ללא context
     נגיש גם למשתמשים ללא Role/Entity
  ======================================== */

  {
    path: 'historical-studio/:id',
    canMatch: [() => globalThis.location?.origin === 'http://localhost:4200'],
    canActivate: [portalAdminGuard],
    canDeactivate: [simpleStudioLeaveGuard],
    data: { historicalEditor: true, sharedHeader: true, studioWorkspace: true },
    loadComponent: () => import('./modules/campaigns/simple-studio/simple-studio-page.component')
      .then(module => module.SimpleStudioPageComponent),
  },
  {
    matcher: (segments: UrlSegment[]): UrlMatchResult | null => {
      if (segments.length !== 2 || segments[0].path !== 'campaign') return null;
      const slug = segments[1];
      return Object.hasOwn(archiveAliases, '/campaign/' + slug.path.normalize('NFC'))
        ? { consumed: segments, posParams: { legacySlug: slug } } : null;
    },
    redirectTo: ({ params }) => Reflect.get(archiveAliases, '/campaign/' + params['legacySlug'].normalize('NFC')),
  },
  {
    path: 'archive/:slug',
    data: { publicCampaign: true },
    loadComponent: () => import('./modules/campaigns/simple-studio/local-public-archive.component')
      .then(m => m.LocalPublicArchiveComponent),
  },

  {
    path: 'archive-preview/:id/v2',
    canActivate: [portalAdminGuard],
    data: { archivePreviewVariant: 'hist10a', campaignFooter: true },
    loadComponent: () => import('./modules/campaigns/pages/campaign-public-page/campaign-public-page.component')
      .then(module => module.CampaignPublicPageComponent),
  },

  {
    path: 'archive-preview/:id',
    canActivate: [portalAdminGuard],
    data: { archivePreview: true },
    loadComponent: () => import('./modules/campaigns/simple-studio/archive-public-page.component').then(m => m.ArchivePublicPageComponent),
  },


  // One route config preserves the public component across aliases of the same campaign.
  // Keep this after literal routes such as discover and success and the workspace matcher.
  {
    data: { publicCampaign: true },
    matcher: (segments: UrlSegment[]): UrlMatchResult | null => {
      if (segments[0]?.path !== 'campaigns' || (segments.length !== 2 && segments.length !== 3)) return null;
      const posParams: Record<string, UrlSegment> = { slug: segments[1] };
      if (segments[2] && segments[2].path !== 'view') posParams['ambassadorSlug'] = segments[2];
      return { consumed: segments, posParams };
    },
    loadComponent: () =>
      import('./modules/campaigns/pages/campaign-public-page/campaign-public-page.component')
        .then((m) => m.CampaignPublicPageComponent),
  },

  /* ========================================
     APP SHELL — Topbar + Sidebar
     רק אחרי שיש Role + Context
  ======================================== */

  {
    path: '',
    component: AppLayoutComponent,
    data: { sharedHeader: true },
    canActivate: [contextGuard],
    children: [
      {
        path: 'onboarding',
        loadComponent: () =>
          import('./modules/onboarding/pages/onboarding/onboarding.component').then(
            (m) => m.OnboardingComponent,
          ),
      },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./modules/dashboard/pages/dashboard/dashboard.component').then(
            (m) => m.DashboardComponent,
          ),
      },
      {
        path: 'campaigns',
        children: [
          {
            path: '',
            loadComponent: () =>
              import('./modules/campaigns/pages/campaigns-page/campaigns-page.component').then(
                (m) => m.CampaignsPageComponent,
              ),
          },
        ],
      },
      // Standalone Partner back-office (Scenario 0 / "Partner First" — see
      // docs/PARTNER_DOMAIN_MODEL_ADR.md §11). Primary entry point for
      // creating/managing a Partner independently of any campaign.
      {
        path: 'partners',
        loadComponent: () =>
          import('./modules/campaigns/pages/partners-list-page/partners-list-page.component').then(
            (m) => m.PartnersListPageComponent,
          ),
      },
      {
        path: 'donations',
        providers: [AnalyticsRangeService, { provide: CAMPAIGN_RANGE_DEFAULT, useValue: 'all' }],
        loadComponent: () =>
          import('./modules/donations/pages/donations-page/donations-page.component').then(
            (m) => m.DonationsPageComponent,
          ),
      },
      {
        path: 'registrations',
        loadComponent: () =>
          import('./modules/registrations/pages/registrations-page/registrations-page.component').then(
            (m) => m.RegistrationsPageComponent,
          ),
      },
      {
        path: 'donors',
        loadComponent: () =>
          import('./modules/donors/pages/donors-page/donors-page.component').then(
            (m) => m.DonorsPageComponent,
          ),
      },
      {
        path: 'ambassadors',
        loadComponent: () =>
          import('./modules/ambassadors/pages/ambassadors-page/ambassadors-page.component').then(
            (m) => m.AmbassadorsPageComponent,
          ),
      },
      {
        path: 'reports',
        loadComponent: () =>
          import('./modules/reports/pages/reports-page/reports-page.component').then(
            (m) => m.ReportsPageComponent,
          ),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./modules/settings/pages/settings-page/settings-page.component').then(
            (m) => m.SettingsPageComponent,
          ),
      },
      // Promoted out of Settings (2026-09-28, "הישויות שלי" -> main-nav
      // "ארגונים") -- top-level sibling to campaigns/donations/etc., same
      // AppLayoutComponent parent so it gets contextGuard for free, exactly
      // like every other main-nav route. /settings/entities/:id (the actual
      // per-entity manage screen) is unchanged below.
      {
        path: 'entities',
        loadComponent: () =>
          import('./modules/settings/pages/my-organizations-page/my-organizations-page.component').then(
            (m) => m.MyOrganizationsPageComponent,
          ),
      },
      {
        path: 'settings/entities/:id',
        loadComponent: () =>
          import('./modules/settings/components/entity-settings/entity-settings.component').then(
            (m) => m.EntitySettingsComponent,
          ),
      },
      {
        path: 'platform',
        canActivate: [superAdminGuard],
        loadComponent: () =>
          import('./modules/platform/pages/platform-dashboard-page/platform-dashboard-page.component').then(
            (m) => m.PlatformDashboardPageComponent,
          ),
      },
      {
        path: 'platform/organizations',
        canActivate: [platformSectionGuard('organizations')],
        loadComponent: () =>
          import('./modules/platform/pages/platform-organizations-page/platform-organizations-page.component').then(
            (m) => m.PlatformOrganizationsPageComponent,
          ),
      },
      {
        path: 'platform/organizations/:id',
        canActivate: [platformSectionGuard('organizations')],
        loadComponent: () =>
          import('./modules/platform/pages/platform-organization-detail-page/platform-organization-detail-page.component').then(
            (m) => m.PlatformOrganizationDetailPageComponent,
          ),
      },
      {
        // Reuses the 'organizations' platform permission scope — see
        // platform.routes.js's own comment on why a dedicated 'partners'
        // scope wasn't introduced here.
        path: 'platform/partners',
        canActivate: [platformSectionGuard('organizations')],
        loadComponent: () =>
          import('./modules/platform/pages/platform-partners-page/platform-partners-page.component').then(
            (m) => m.PlatformPartnersPageComponent,
          ),
      },
      {
        path: 'platform/portal',
        canDeactivate: [portalContentLeaveGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        canActivate: [portalAdminGuard],
        canActivateChild: [portalAdminGuard],
        loadComponent: () => import('./modules/onboarding/pages/portal-home/portal-admin-page.component').then(m => m.PortalAdminPageComponent),
        children: [
          {
            path: 'historical-campaigns',
            loadComponent: () => import('./modules/platform/pages/platform-campaigns-page/historical-campaigns.component').then(m => m.HistoricalCampaignsComponent),
          },
          {
            path: 'attributes',
            data: {historicalAttributes: true},
            loadComponent: () => import('./modules/platform/pages/platform-campaigns-page/historical-campaigns.component').then(m => m.HistoricalCampaignsComponent),
          },
          {
            path: 'metadata-review',
            loadComponent: () => import('./modules/onboarding/pages/portal-home/portal-metadata-review.component')
              .then(m => m.PortalMetadataReviewComponent),
          },
          {
            path: 'template-sample',
            data: { historicalTemplateSample: true },
            loadComponent: () => import('./modules/platform/pages/platform-campaigns-page/historical-campaigns.component').then(m => m.HistoricalCampaignsComponent),
          },
        ],
      },
      {
        path: 'platform/campaigns',
        canActivate: [platformSectionGuard('campaigns'), (route: ActivatedRouteSnapshot) => route.queryParamMap.get('view') === 'historical'
          ? inject(Router).createUrlTree(['/platform/portal/historical-campaigns'])
          : true],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        loadComponent: () =>
          import('./modules/platform/pages/platform-campaigns-page/platform-campaigns-page.component').then(
            (m) => m.PlatformCampaignsPageComponent,
          ),
      },
      {
        // Super Admin only, matching the backend (requireSuperAdmin).
        path: 'platform/category-suggestions',
        canActivate: [superAdminGuard],
        loadComponent: () =>
          import('./modules/platform/pages/platform-category-suggestions-page/platform-category-suggestions-page.component').then(
            (m) => m.PlatformCategorySuggestionsPageComponent,
          ),
      },
      {
        path: 'platform/users',
        canActivate: [platformSectionGuard('users')],
        loadComponent: () =>
          import('./modules/platform/pages/platform-users-page/platform-users-page.component').then(
            (m) => m.PlatformUsersPageComponent,
          ),
      },
      {
        // Full super admin only, matching the backend route
        // (requireSuperAdmin, not a scoped platform permission) — see
        // cardcom-ops.routes.js's own comment on why. Route renamed from
        // /platform/cardcom-ops (UX simplification pass, 2026-09-14) --
        // this is the operator-facing "תרומות" world; the component file/
        // class name is unchanged internal naming, see the component's own
        // header comment.
        path: 'platform/donations',
        canActivate: [superAdminGuard],
        loadComponent: () =>
          import('./modules/platform/pages/platform-cardcom-ops-page/platform-cardcom-ops-page.component').then(
            (m) => m.PlatformCardcomOpsPageComponent,
          ),
      },
      {
        // Unified "ניהול גבייה" (2026-10) -- replaces the two separate
        // "חיובי עמותות"/"ניהול כספים" pages with one (3 tabs: סקירה
        // ופעולות / היסטוריה / דוחות). Reuses BillingOpsService/
        // FinanceOpsService verbatim for every write action; only the
        // read-only aggregation is new (CollectionOpsService).
        path: 'platform/collection-ops',
        canActivate: [superAdminGuard],
        loadComponent: () =>
          import('./modules/platform/pages/platform-collection-ops-page/platform-collection-ops-page.component').then(
            (m) => m.PlatformCollectionOpsPageComponent,
          ),
      },
      {
        // Historical route, kept so any existing bookmark/link still
        // resolves -- "חיובי עמותות" is now the "סקירה ופעולות" tab of the
        // unified page above.
        path: 'platform/billing-ops',
        redirectTo: 'platform/collection-ops',
      },
      {
        // Historical route, kept so any existing bookmark/link still
        // resolves -- "ניהול כספים" ("דורש טיפולך") is now part of the
        // unified page's "סקירה ופעולות" tab above.
        path: 'platform/finance',
        redirectTo: 'platform/collection-ops',
      },
      {
        // Focused, single-entity Billing setup (UX consolidation, 2026-09-02)
        // -- entered from "הגדרות עמותות" or a blocked entity in "החודש".
        // Same super-admin bar as billing-ops: reuses the same provisioning
        // API, just presented per-entity instead of as a generic list.
        path: 'platform/billing-setup/:entityId',
        canActivate: [superAdminGuard],
        loadComponent: () =>
          import('./modules/platform/pages/platform-billing-setup-page/platform-billing-setup-page.component').then(
            (m) => m.PlatformBillingSetupPageComponent,
          ),
      },
      {
        path: 'platform/tasks',
        canActivate: [superAdminGuard],
        data: { screen: 'tasks' },
        loadComponent: () => import('./modules/platform/pages/platform-v1-tools/platform-v1-tools.component').then(m => m.PlatformV1ToolsComponent),
      },
      {
        path: 'platform/business-reports',
        canActivate: [superAdminGuard],
        data: { screen: 'business' },
        loadComponent: () => import('./modules/platform/pages/platform-v1-tools/platform-v1-tools.component').then(m => m.PlatformV1ToolsComponent),
      },
      {
        path: 'platform/settings/categories',
        canActivate: [superAdminGuard],
        data: { screen: 'catalog' },
        loadComponent: () => import('./modules/platform/pages/platform-v1-tools/platform-v1-tools.component').then(m => m.PlatformV1ToolsComponent),
      },
      {
        path: 'platform/audit',
        canActivate: [superAdminGuard],
        data: { screen: 'audit' },
        loadComponent: () => import('./modules/platform/pages/platform-v1-tools/platform-v1-tools.component').then(m => m.PlatformV1ToolsComponent),
      },
      {
        path: 'platform/tools/portal',
        canActivate: [superAdminGuard],
        data: { screen: 'portal' },
        loadComponent: () => import('./modules/platform/pages/platform-v1-tools/platform-v1-tools.component').then(m => m.PlatformV1ToolsComponent),
      },
      {
        path: 'platform/developer-tools',
        canActivate: [superAdminGuard],
        data: { developerTools: true },
        loadComponent: () => import('./modules/platform/pages/platform-general-settings-page/platform-general-settings-page.component').then(m => m.PlatformGeneralSettingsPageComponent),
      },
      {
        // Platform-wide settings that aren't about any one association or
        // billing operation (currently: the system VAT rate, 2026-09-14j --
        // moved out of "חיובי עמותות" since VAT is a Hamonym setting, not an
        // association-billing one). Same super-admin bar as the other
        // financial-adjacent platform routes.
        path: 'platform/settings',
        canActivate: [superAdminGuard],
        loadComponent: () =>
          import('./modules/platform/pages/platform-general-settings-page/platform-general-settings-page.component').then(
            (m) => m.PlatformGeneralSettingsPageComponent,
          ),
      },
    ],
  },

  /* ========================================
     FALLBACK
  ======================================== */

  {
    path: '**',
    redirectTo: 'login',
  },
];
