const express     = require('express');
const router      = express.Router();
const controller  = require('./donations.controller');
const requireAuth = require('../../middleware/require-auth');
const { requireEntityOwnership } = require('../../middleware/entity-permission.middleware');

// Public checkout accepts guests and validates any supplied account token.
router.post('/',                          controller.donationTerms, controller.createDonation);
router.post('/check-attempt', controller.donationTerms, (req,res) => {
  res.set('Cache-Control','no-store');
  // Compatibility with cached clients. This endpoint never creates a donation.
  return res.json({retryAllowed:true});
});
router.get('/return',                     controller.handleReturn);
router.get('/currencies',                 controller.getCurrencies);
router.post('/public/:id/recheck',        controller.recheckAttempt);
router.get('/public/:id',                 controller.getDonationPublic);
router.get('/campaign/:slug/donors',      controller.getCampaignDonors);
router.get('/campaign/:slug/live',        controller.getLiveDonations);
router.get('/campaign/:slug/reward-counts', controller.getRewardCounts);
router.get('/receipt/:id', requireAuth, controller.getReceipt);
router.get('/receipt/:id/pdf', requireAuth, controller.getReceiptPdf);

// Authenticated — donor's own donation history
router.get('/my', requireAuth, controller.getMyDonations);

// Authenticated — entity manager
router.get('/entity/:id',          requireAuth, requireEntityOwnership(), controller.getEntityDonations);
router.get('/entity/:id/donors',   requireAuth, requireEntityOwnership(), controller.getEntityDonors);
router.post('/entity/:id/manual',  requireAuth, requireEntityOwnership(), controller.createManualDonation);

module.exports = router;
