const express =
  require('express');

const router =
  express.Router();

const controller =
  require('./campaigns.controller');

const requireAuth =
  require('../../middleware/require-auth');

const { requireAiAccessForCampaign } =
  require('../../middleware/ai-access.middleware');

// Public — no auth
router.get(
  '/public/:slug',
  controller.getCampaignBySlugPublic
);

// Public — no auth — browse/search published campaigns
router.get(
  '/discover',
  controller.discoverCampaigns
);

router.post(
  '/',
  requireAuth,
  controller.createCampaign
);

router.get(
  '/my',
  requireAuth,
  controller.getMyCampaigns
);

router.get(
  '/my-ambassador-campaigns',
  requireAuth,
  controller.myAmbassadorCampaigns
);

router.get(
  '/:campaignId/my-ambassador-record',
  requireAuth,
  controller.myAmbassadorRecord
);

router.patch(
  '/:campaignId/my-ambassador-record',
  requireAuth,
  controller.updateMyAmbassadorRecord
);

router.get(
  '/check-slug',
  requireAuth,
  controller.checkSlugAvailable
);

router.get(
  '/slug/:slug',
  requireAuth,
  controller.getCampaignBySlug
);

router.get(
  '/:id',
  requireAuth,
  controller.getCampaignById
);

router.patch('/:id/studio-design', requireAuth, controller.updateStudioDesign);

router.patch(
  '/:id',
  requireAuth,
  controller.updateCampaign
);

router.delete(
  '/:id',
  requireAuth,
  controller.deleteCampaign
);

router.patch(
  '/:id/visibility',
  requireAuth,
  controller.setCampaignVisibility
);

router.post(
  '/:id/request-publish',
  requireAuth,
  controller.requestPublish
);

router.post(
  '/:id/advise',
  requireAuth,
  requireAiAccessForCampaign(),
  controller.adviseCampaign
);

router.post(
  '/:id/generate-metadata',
  requireAuth,
  requireAiAccessForCampaign(),
  controller.generateCampaignMetadata
);

module.exports =
  router;