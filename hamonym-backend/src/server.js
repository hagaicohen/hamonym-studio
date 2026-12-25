// src/server.js

require('dotenv').config();
const { sandboxAccess, restrictCardcom, enabled: sandboxEnabled, paymentMode } = require('./middleware/sandbox-access');
restrictCardcom();

const express =
  require('express');

const cors =
  require('cors');

const app =
  express();

const paymentRoutes = require('./modules/payment/payment.routes');
/*
|--------------------------------------------------------------------------
| ROUTES
|--------------------------------------------------------------------------
*/

const authRoutes =
  require('./routes/auth.routes');

const entitiesRoutes =
  require('./modules/entities/entities.routes');

const campaignsRoutes =
  require('./modules/campaigns/campaigns.routes');

const billingRoutes =
  require('./modules/billing/billing.routes');

const mediaRoutes =
  require('./modules/media/media.routes');

const donationsRoutes =
  require('./modules/donations/donations.routes');

const recurringRoutes =
  require('./modules/donations/recurring.routes');

const ambassadorsRoutes =
  require('./modules/ambassadors/ambassadors.routes');

const registrationsRoutes =
  require('./modules/registrations/registrations.routes');

const dashboardRoutes =
  require('./modules/dashboard/dashboard.routes');

const reportsRoutes =
  require('./modules/reports/reports.routes');

const platformRoutes =
  require('./modules/platform/platform.routes');

const socialMetaRoutes =
  require('./modules/social-meta/social-meta.routes');

const commentsRoutes =
  require('./modules/comments/comments.routes');

const campaignCreationRoutes =
  require('./modules/campaign-creation/campaign-creation.routes');

const categorySuggestionsRoutes =
  require('./modules/category-suggestions/category-suggestions.routes');

const campaignPartnersRoutes =
  require('./modules/campaign-partners/campaign-partners.routes');

const partnerInvitesRoutes =
  require('./modules/partner-invites/partner-invites.routes');

const partnerImportRoutes =
  require('./modules/partner-import/partner-import.routes');

const socialMetaController =
  require('./modules/social-meta/social-meta.controller');

/*
|--------------------------------------------------------------------------
| MIDDLEWARE
|--------------------------------------------------------------------------
*/

app.use(cors());

const { safeErrorMeta, safeRequestRoute } = require('./middleware/safe-log');

app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    console.log(`${req.method} ${safeRequestRoute(req)} -> ${res.statusCode} (${Date.now() - t0}ms)`);
  });
  next();
});

app.use(sandboxAccess);
if (sandboxEnabled() || process.env.HAMONYM_PORTAL_STORAGE === '1') {
  app.use(require('./modules/sandbox-portal').sandboxPortal);
}
app.use(express.json());
app.use('/api/legal-review', require('./modules/legal/legal.routes').router);

// Centralized, not per-router -- see the middleware's own header comment.
// req.user isn't set yet at this point in the chain (whichever router's own
// requireAuth eventually handles the request sets it), but the listener it
// registers only fires after that's already happened.
app.use(require('./middleware/impersonation-audit.middleware'));

/*
|--------------------------------------------------------------------------
| API ROUTES
|--------------------------------------------------------------------------
*/

app.use(
  '/auth',
  authRoutes
);

app.use(
  '/api/entities',
  entitiesRoutes
);

app.use(
  '/api/campaigns',
  campaignsRoutes
);

app.use(
  '/api/billing',
  billingRoutes
);

app.use(
  '/api/media',
  mediaRoutes
);

app.use('/api', require('./modules/archive/archive-mutation-guard.cjs').preventArchiveBusinessActions);

app.use(
  '/api/donations',
  donationsRoutes
);

app.use(
  '/api/recurring',
  recurringRoutes
);

app.use(
  '/api/registrations',
  registrationsRoutes
);

app.use(
  '/api',
  ambassadorsRoutes
);

app.use(
  '/api/entities',
  dashboardRoutes
);

app.use(
  '/api/reports',
  reportsRoutes
);

if (process.env.HAM_ARCHIVE_PREVIEW_ENABLED === 'true') {
  const { createArchivePreviewRouter } = require('./modules/archive/render-preview.cjs');
  app.use('/api/platform/archive', createArchivePreviewRouter(process.env));
}

app.use(
  '/api/platform',
  platformRoutes
);

app.use(
  '/api/comments',
  commentsRoutes
);

app.use(
  '/api/campaign-creation',
  campaignCreationRoutes
);

app.use(
  '/api/category-suggestions',
  categorySuggestionsRoutes
);

app.use(
  '/api/campaign-partners',
  campaignPartnersRoutes
);

app.use(
  '/api/invites',
  partnerInvitesRoutes
);

app.use(
  '/api/partner-import',
  partnerImportRoutes
);

/*
|--------------------------------------------------------------------------
| SOCIAL META / SEO — "dynamic rendering" for JS-blind crawlers
|--------------------------------------------------------------------------
| The optional public web mount serves the built Angular shell with the
| same crawlable HTML for browsers and crawlers. API-only environments
| retain the standalone campaign metadata and sitemap routes.
*/
if (process.env.HAMONYM_PUBLIC_WEB_ROOT && process.env.HAMONYM_PUBLIC_PORTAL_DIRECTORY && process.env.FRONTEND_URL) {
  const path = require('node:path');
  const { createPublicWeb } = require('./modules/social-meta/public-web');
  const { createPortalSource } = require('./modules/social-meta/portal-source');
  app.use(createPublicWeb({
    root: path.resolve(process.env.HAMONYM_PUBLIC_WEB_ROOT),
    origin: process.env.FRONTEND_URL,
    portal: createPortalSource(path.resolve(process.env.HAMONYM_PUBLIC_PORTAL_DIRECTORY)),
    active: require('./modules/social-meta/social-meta.service'),
  }));
} else {
  app.use('/', socialMetaRoutes);
  app.get('/sitemap.xml', socialMetaController.sitemap);
}

/*
|--------------------------------------------------------------------------
| HEALTH CHECK
|--------------------------------------------------------------------------
*/

app.get(

  '/',

  async (req, res) => {

    const billingSchemaReady = await require('./modules/billing-engine/billing-readiness').ready().catch(() => false);
    res.json({

      success: true,

      message:
        'Hamonym backend running',

      commit: process.env.RENDER_GIT_COMMIT || null,
      paymentPhase: paymentMode() === 'disabled' ? 'disabled' : 'provider-configured',
      paymentProvider: paymentMode() === 'disabled' ? null : 'cardcom',
      billingSchemaReady

    });

  }

);

/*
|--------------------------------------------------------------------------
| PAYMENT - CARDCOM
|--------------------------------------------------------------------------
*/

app.use(
  '/api/payment',
  paymentRoutes
);

/*
|--------------------------------------------------------------------------
| START SERVER
|--------------------------------------------------------------------------
*/

// Express's default error handler can print parser errors containing the
// original request body. Log only approved diagnostic fields.
app.use((error, req, res, next) => {
  if (res.headersSent) {
    req.socket.destroy();
    return;
  }
  const status = error?.status ?? error?.statusCode;
  const responseStatus = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
  console.error('[http] request failed', safeErrorMeta(error));
  res.status(responseStatus).json({ error: responseStatus < 500 ? 'Invalid request' : 'Internal server error' });
});

const PORT =
  process.env.PORT || 3000;

const server = app.listen(

  PORT,

  () => {

    console.log(
      `Server running on port ${PORT}`
    );

    // Only donor confirmation runs independently of unrelated operational jobs.
    if (!sandboxEnabled() && paymentMode() === 'live') {
      require('./modules/payment/checkout-followup').start();
    }

    // Off by default — see docs/CARDCOM_OPERATIONAL_PROCESSES.md Part י'.
    // No runOnInit: jobs wait for their own next scheduled tick rather than
    // firing on every server start/deploy.
    if (!sandboxEnabled() && process.env.ENABLE_JOB_SCHEDULER === 'true') {
      require('./jobs/scheduler').start();
    }

  }

);

// Render sends SIGTERM before killing a dyno on deploy/restart/scale-down.
// Stops scheduling new job ticks so nothing new starts mid-shutdown — does
// not forcibly interrupt a run already in flight (see scheduler.js's own
// comment for why that's safe to leave alone).
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  if (!sandboxEnabled() && process.env.ENABLE_JOB_SCHEDULER === 'true') {
    require('./jobs/scheduler').stop();
  }
  server.close(() => process.exit(0));
});