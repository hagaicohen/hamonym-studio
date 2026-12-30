const { safeErrorMeta } = require('../../middleware/safe-log');
const legalReview = require('../legal/legal.routes');
const requireAuth = require('../../middleware/require-auth');
const { getDonationProvider } = require('../payment/donation-provider');
﻿const donationsService = require('./donations.service');

// Donor-facing translation for createDonation's internal error messages —
// these were previously sent to the checkout form verbatim in English
// (e.g. "Entity not approved"), which is both untranslated and leaks an
// internal admin-approval detail no donor needs to know about.
function getDonationErrorMessage(error) {
  if (error.code === 'PAYMENT_METHOD_UNAVAILABLE') return 'אמצעי התשלום שנבחר אינו זמין לתרומה זו. בחרו אמצעי אחר.';
  if (error.code === 'PAYMENT_LINK_UNAVAILABLE' && error.method === 'bit') return 'לא התקבל מ־CardCom קישור לתשלום ב־bit. לא הועברתם לאשראי. אפשר לבחור אמצעי תשלום אחר.';
  if (error.code === 'PAYMENT_LINK_UNAVAILABLE') return 'לא התקבל קישור מאובטח לאמצעי התשלום שנבחר. בחרו אמצעי אחר.';
  if (error.code === 'CAMPAIGN_ENDED' || error.code === 'ANONYMOUS_DISABLED') return error.message;
  if (error.code === 'INVALID_DONATION_AMBASSADOR') return 'לא ניתן לשייך את התרומה לשגריר שנבחר. בחרו שגריר פעיל בקמפיין ונסו שוב.';
  if (error.code === 'CAMPAIGN_NOT_PUBLISHED') return 'לא ניתן לתרום לקמפיין שטרם פורסם.';

  if (error.code === 'COMMERCIAL_PAYMENT_NOT_READY') {
    return 'התשלום לקמפיין זה עדיין אינו זמין. הגדרת התשלומים והחיוב של הגוף טרם הושלמה.';
  }
  // Stable code, not a message-string match — see donations.service.js's
  // isMock fix (2026-08-21): this is a business condition an admin/alert
  // may need to key off later, not just donor-facing copy.
  if (error.code === 'PAYMENT_NOT_CONFIGURED') {
    return 'לא ניתן לתרום לקמפיין זה כרגע — אמצעי התשלום של הקמפיין אינו מוגדר.';
  }
  if (error.code === 'INVALID_INSTALLMENTS') {
    return 'מספר החודשים שנבחר אינו תקין — נסו שוב.';
  }
  if (error.code === 'UNSUPPORTED_CURRENCY' || error.code === 'CURRENCY_NOT_ENABLED') {
    return 'המטבע שנבחר אינו זמין כרגע לתרומה זו — בחרו מטבע אחר.';
  }
  if (error.code === 'ITEMS_REQUIRE_ILS') {
    return 'תשורות והרשמה זמינות בשקלים בלבד — בחרו ₪ כדי להמשיך.';
  }
  switch (error.message) {
    case 'Entity not approved':
      return 'לא ניתן לתרום לקמפיין זה כרגע — העמותה המפעילה אותו ממתינה לאישור.';
    case 'Campaign not found':
      return 'הקמפיין לא נמצא';
    case 'One or more registration options are invalid for this campaign':
      return 'אחת האפשרויות שנבחרו אינה תקפה יותר לקמפיין זה, רעננו את הדף ונסו שוב';
    default:
      return error.message?.toLowerCase().includes('cardcom')
        ? 'אירעה שגיאה בעיבוד התשלום, נסו שוב'
        : 'אירעה שגיאה, נסו שוב';
  }
}

exports.recheckAttempt = async (req,res) => {
  const id = req.params.id;
  const campaign = req.body?.campaignId;
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  if (!uuid.test(id) || typeof campaign !== 'string' || !uuid.test(campaign)) return res.sendStatus(400);
  res.set('Cache-Control','no-store');
  try {
    const state = await require('../payment/checkout-retry').recheck(id,campaign);
    if (!state) return res.sendStatus(404);
    if (req.body?.resumeTicket && state.status === 'pending' && state.canReturn === true) {
      // Never add a private link to the shared recheck result or ordinary status responses.
      const resume = await require('../payment/hosted-return').resume(id, campaign, req.body.resumeTicket);
      if (resume) return res.json({ ...state, resume });
    }
    return res.json(state);
  } catch {
    return res.status(503).json({error:'לא ניתן לאמת את סטטוס התשלום כרגע. יש להמתין לפני ניסיון נוסף.'});
  }
};

exports.getDonationPublic = async (req, res) => {
  try {
    res.set('Cache-Control','no-store');
    const donation = await donationsService.getDonationPublic(req.params.id);
    if (!donation) return res.status(404).json({ error: 'Not found' });
    res.json(donation);
  } catch (err) {
    console.error('[getDonationPublic] error:', safeErrorMeta(err));
    res.status(500).json({ error: 'Unable to load donation' });
  }
};

exports.getReceipt = async (req, res) => {
  try { res.set('Cache-Control', 'no-store'); res.json(await donationsService.getReceipt(req.params.id, req.user.id, req.user.donationProofVersion)); }
  catch (error) { res.status(error.status || 503).json({ error: 'Official receipt unavailable' }); }
};
exports.getReceiptPdf = async (req, res) => {
  try {
    const pdf = await require('./official-receipt.service').pdf(req.params.id, req.user.id, req.user.donationProofVersion);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="receipt.pdf"',
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    res.send(pdf);
  } catch (error) { res.status(error.status || 503).json({ error: 'Official receipt unavailable' }); }
};

exports.getMyDonations = async (req, res) => {
  try {
    const donations = await donationsService.getMyDonations(req.user.id, req.user.donationProofVersion);
    res.json({ donations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.donationTerms = (req, res, next) => {
  if (req.headers.authorization === undefined) return next();
  return requireAuth(req, res, next);
};

exports.createDonation = async (req, res) => {
  try {
    const { campaignId, donor, amount, currency, rewards, participants, utmParams, recurring, installments, ambassadorId, embedded, cartHasRecurring, paymentMethod, note, language } = req.body;

    if ((recurring != null && typeof recurring !== 'boolean') ||
        (cartHasRecurring != null && typeof cartHasRecurring !== 'boolean')) {
      return res.status(400).json({ error: 'INVALID_PAYMENT_FREQUENCY' });
    }
    // Only paymentMethod is accepted; the terminal and redirect URL are server-owned.
    if (['requestedMethod', 'payment_method', 'terminalNumber', 'TerminalNumber']
        .some(key => Object.hasOwn(req.body, key))) {
      return res.status(400).json({ error: 'PAYMENT_SELECTION_NOT_SUPPORTED' });
    }
    if (!campaignId || !donor || !amount) {
      return res.status(400).json({ error: 'campaignId, donor and amount are required' });
    }

    let guestTermsVersion;
    if (req.user?.impersonatedBy) return res.sendStatus(403);
    if (legalReview.enabled()) {
      if (req.user) {
        if (!await legalReview.hasAccepted(req.user.id)) return res.status(409).json({ error: 'TERMS_ACCEPTANCE_REQUIRED' });
      } else {
        if (req.body.termsAcceptance?.version !== legalReview.version || req.body.termsAcceptance?.accepted !== true) {
          return res.status(409).json({ error: 'TERMS_ACCEPTANCE_REQUIRED' });
        }
        await legalReview.ensureVersion();
        guestTermsVersion = legalReview.version;
      }
    }

    const ipAddress = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip;
    const userAgent = req.headers['user-agent'] || null;

    const { submissionKey } = req.body;
    // Older clients omit this field. Never derive an intent from contact details.
    if (submissionKey !== undefined && (typeof submissionKey !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionKey))) {
      return res.status(400).json({error:'INVALID_SUBMISSION_KEY'});
    }
    const result = await donationsService.createDonation({
      submissionKey,
      checkoutUserId: req.user?.id ?? null,
      campaignId, donor, amount, currency, rewards, participants,
      utmParams, ipAddress, userAgent, recurring, installments, ambassadorId, embedded, cartHasRecurring: cartHasRecurring === true, sharedProfile: req.body.sharedProfile === true, paymentMethod, note, language, guestTermsVersion,
    });
    if (result.resumeTicket) res.set('Cache-Control','no-store');
    res.json(result);
  } catch (err) {
    if (err.code === 'CHECKOUT_REPLAY') {
      return res.status(409).json({code:err.code, error:'בקשת התשלום הזו כבר נשלחה.'});
    }
    console.error('createDonation error:', safeErrorMeta(err));
    res.status(err.code === 'CAMPAIGN_NOT_PUBLISHED' ? 403 : 400).json({ error: getDonationErrorMessage(err) });
  }
};

// Which currencies a donor can pick right now (ILS always; USD/EUR only once
// enabled -- see currency.config.js).
exports.getCurrencies = (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    ...require('../currency/currency.config').availability(),
    donationProvider: getDonationProvider().name,
  });
};

exports.getLiveDonations = async (req, res) => {
  try {
    const donations = await donationsService.getLiveDonations(req.params.slug, req.query.since);
    res.json({ donations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getCampaignDonors = async (req, res) => {
  try {
    const result = await donationsService.getCampaignDonors(req.params.slug, req.query.period);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getRewardCounts = async (req, res) => {
  try {
    const counts = await donationsService.getRewardCounts(req.params.slug);
    res.json({ counts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};



exports.getEntityDonations = async (req, res) => {
  try {
    const entityId = req.params.id;
    const page     = parseInt(req.query.page  || '0', 10);
    const limit    = parseInt(req.query.limit || '25', 10);
    const { status, campaignId, period, search, sortBy, sortDir, fromDate, toDate, rewardPurchases, donorKey, receipt, currency, ambassadorName, unassignedAmbassador } = req.query;
    if (donorKey !== undefined && (typeof donorKey !== 'string' || !donorKey.trim() || donorKey.length > 320)) {
      return res.status(400).json({ error: 'Invalid donor identity' });
    }
    const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
    if ((fromDate !== undefined && !isDate(fromDate)) || (toDate !== undefined && !isDate(toDate))
      || (fromDate && toDate && fromDate > toDate)) {
      return res.status(400).json({ error: 'Invalid date range' });
    }
    if ((receipt !== undefined && !['issued', 'missing'].includes(receipt))
      || (currency !== undefined && !['ILS', 'USD', 'EUR'].includes(currency))) {
      return res.status(400).json({ error: 'Invalid transaction filter' });
    }
    if (req.query.inventory === '1') {
      if (typeof campaignId !== 'string' || !campaignId) return res.status(400).json({ error: 'Campaign required' });
      return res.json({ rewards: await donationsService.getCampaignRewardClaims(entityId, campaignId) });
    }
    if (ambassadorName !== undefined && (typeof ambassadorName !== 'string' || ambassadorName.length > 120)) {
      return res.status(400).json({ error: 'Invalid ambassador filter' });
    }
    const result = await donationsService.getEntityDonations(entityId, {
      status, campaignId, period, search, sortBy, sortDir, page, limit,
      fromDate, toDate, donorKey, receipt, currency, ambassadorName, unassignedAmbassador: unassignedAmbassador === '1', rewardPurchases: rewardPurchases === '1',
    });
    res.json(result);
  } catch (err) {
    console.error('[getEntityDonations] error:', safeErrorMeta(err));
    res.status(500).json({ error: err.message });
  }
};

exports.getEntityDonors = async (req, res) => {
  try {
    const entityId = req.params.id;
    const page     = parseInt(req.query.page  || '0', 10);
    const limit    = parseInt(req.query.limit || '25', 10);
    const { campaignId, search, sortBy, sortDir, ambassadorName } = req.query;
    if (ambassadorName !== undefined && (typeof ambassadorName !== 'string' || ambassadorName.length > 120)) {
      return res.status(400).json({ error: 'Invalid ambassador filter' });
    }
    const result = await donationsService.getEntityDonors(entityId, { campaignId, search, sortBy, sortDir, page, limit, ambassadorName, keepUnidentifiedSeparate: req.query.workspace === '1' });
    res.json(result);
  } catch (err) {
    console.error('[getEntityDonors] error:', safeErrorMeta(err));
    res.status(500).json({ error: err.message });
  }
};

exports.createManualDonation = async (req, res) => {
  try {
    const entityId = req.params.id;
    const { campaignId, amount, source, supportersCount, donorName, donorEmail, donorPhone, note, clientSubmissionKey } = req.body;
    const result = await donationsService.createManualDonation(
      entityId,
      { campaignId, amount, source, supportersCount, donorName, donorEmail, donorPhone, note, clientSubmissionKey },
      req.user.id
    );
    res.json(result);
  } catch (err) {
    console.error('[createManualDonation] error:', safeErrorMeta(err));
    // Stable code, not message-matching — same convention as
    // PAYMENT_NOT_CONFIGURED (2026-08-21). A payload mismatch on a reused
    // idempotency key is a real conflict, not a generic validation error.
    const status = err.code === 'IDEMPOTENCY_KEY_MISMATCH' ? 409 : (err.status || 400);
    res.status(status).json({ error: err.message, code: err.code });
  }
};

exports.handleReturn = async (req, res) => {
  try {
    const { id, status } = req.query;

    if (!id) {
      const frontBase = process.env.FRONTEND_URL || 'http://localhost:4200';
      return res.redirect(`${frontBase}?payment=error`);
    }

    const result = await donationsService.handleReturn({ donationId: id, status });

    if (result.notFound) {
      return res.status(404).json({ error: 'Donation not found' });
    }

    res.redirect(result.redirectUrl);
  } catch (err) {
    console.error('handleReturn error:', safeErrorMeta(err));
    const frontBase = process.env.FRONTEND_URL || 'http://localhost:4200';
    res.redirect(`${frontBase}?payment=error`);
  }
};

