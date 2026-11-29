// src/server.js

require('dotenv').config();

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

app.use(express.json());

app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - t0}ms)`);
  });
  next();
});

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
| Mounted at root so /campaigns/:slug here mirrors the SPA's own public
| campaign URL 1:1. Not wired to intercept real traffic yet — the frontend
| is a separate host with no reverse proxy configured (production hosting
| isn't chosen yet). Once it is, route requests from known bot user-agents
| (facebookexternalhit, WhatsApp, LinkedInBot, Twitterbot, ...) hitting
| /campaigns/:slug to THIS backend's same path instead of the SPA.
*/
app.use('/', socialMetaRoutes);
app.get('/sitemap.xml', socialMetaController.sitemap);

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
      paymentPhase: 'provider-configured',
      paymentProvider: 'cardcom',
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

const PORT =
  process.env.PORT || 3000;

const server = app.listen(

  PORT,

  () => {

    console.log(
      `Server running on port ${PORT}`
    );

    // Off by default — see docs/CARDCOM_OPERATIONAL_PROCESSES.md Part י'.
    // No runOnInit: jobs wait for their own next scheduled tick rather than
    // firing on every server start/deploy.
    if (process.env.ENABLE_JOB_SCHEDULER === 'true') {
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
  if (process.env.ENABLE_JOB_SCHEDULER === 'true') {
    require('./jobs/scheduler').stop();
  }
  server.close(() => process.exit(0));
});