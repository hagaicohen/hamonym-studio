const recurringAttribution = require('./recurring-attribution');
const donationAccess = require('./donation-access');
﻿const db    = require('../../db/db');
const { getDonationProvider } = require('../payment/donation-provider');
const { exposurePolicy, sandboxTestCredentials } = require('../../middleware/sandbox-access');
const emailService = require('../email/email.service');
const currencyConfig = require('../currency/currency.config');
const exchangeRates = require('../currency/exchange-rate.service');

// Creates a receipt row for a paid donation (idempotent — a donation can only
// ever get one receipt, enforced by the UNIQUE(donation_id) constraint) and
// opportunistically links the donation to an existing user account by email,
// so it shows up in that donor's "my donations" list immediately, without
// waiting for them to log in again. Shared by every completion path
// (Cardcom webhook, mock, manual entry, recurring charge) so receipts/
// linking behave identically regardless of payment provider.
//
// Takes an optional `client` (a checked-out, transaction-scoped pg client)
// so it can run as part of the same atomic transaction as the donation
// status update and campaign aggregate update that precede it — see
// withTransaction below. Defaults to the pool for any caller that hasn't
// been wrapped in a transaction, but every call site in this file now is.
// Deliberately does NOT send the email itself: email is queued by the
// caller only after COMMIT succeeds (see queueReceiptEmail), so a rollback
// (receipt insert failed, connection dropped, etc.) can never leave a
// donor with a receipt email for a receipt that doesn't actually exist.
async function finalizePaidDonation(donationId, client = db) {
  await client.query(
    `UPDATE donations d
     SET donor_user_id = u.id
     FROM users u
     WHERE d.id = $1 AND d.donor_user_id IS NULL AND LOWER(u.email) = LOWER(d.donor_email)
       AND u.email_verified_at IS NOT NULL AND LOWER(u.donation_verified_email)=LOWER(u.email) AND u.is_active=true AND u.deleted_at IS NULL`,
    [donationId]
  );

  const insertRes = await client.query(
    `INSERT INTO receipts (donation_id, entity_id, campaign_id, amount, currency, donor_name, donor_email)
     SELECT id, entity_id, campaign_id, amount, currency, donor_name, donor_email
     FROM donations
     WHERE id = $1 AND status = 'paid'
     ON CONFLICT (donation_id) DO NOTHING
     RETURNING id, receipt_number, entity_id, campaign_id, amount, donor_name, donor_email`,
    [donationId]
  );

  // No row back means either the donation isn't (yet) paid, or a receipt
  // already existed for it (e.g. a duplicate Cardcom return redirect) — in
  // both cases the email was already sent (or never should be), so the
  // caller has nothing to queue.
  const receipt = insertRes.rows[0];
  if (!receipt || !receipt.donor_email) return null;
  return receipt;
}
exports.finalizePaidDonation = finalizePaidDonation;

// Runs `fn(client)` inside BEGIN/COMMIT on one dedicated client, ROLLBACK on
// any thrown error — same pattern already proven for processRegistrationDonation
// below and for job-runner.js's advisory lock. Used to make donation→campaign
// aggregate→receipt one atomic unit across every completion path.
async function withTransaction(fn) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Second half of receipt finalization — the part that must run AFTER the
// transaction that created the receipt has committed, never before: sending
// (or even just queuing) an email for a receipt that a rollback might still
// erase would tell a donor they were charged/thanked for a donation that,
// from the DB's point of view, never happened.
//
// Never throws — the payment/finalization it's called after already
// committed successfully by this point, so a failure here (the campaign/
// entity lookup below, not the send itself — emailService.queue is already
// fire-and-forget and swallows its own errors, see email.service.js) must
// not surface as if the payment had failed. Logged, not raised.
async function queueReceiptEmail(_receipt, _donationId) {
  // Historical receipt rows remain audit records. CardCom sends the official document.
}

exports.queueReceiptEmail = queueReceiptEmail;
exports.withTransaction = withTransaction;

// Shared primitive (2026-08-31, Donation Engine closure WP2/WP4) for
// "a recurring instruction was successfully charged, record it as a paid
// donation" — factored out of detail-recurring.handler.js so the live
// DetailRecurring webhook path and the recurring-payment-reconciliation job
// (which discovers a successful charge CardCom's own history shows but no
// webhook ever delivered) produce byte-identical donation/campaign/receipt
// state through the exact same atomic transaction, rather than two
// independently-maintained copies of this logic that could drift.
//
// providerReference: webhook-sourced calls pass Cardcom's InternalDealNumber
// (the existing convention, matches uq_donations_recurring_provider_ref).
// Reconciliation-sourced calls have no InternalDealNumber available (the
// GetRecurringPaymentHistory API doesn't return it) and pass the
// TranzactionId instead, which is a real, still-useful Cardcom identifier
// for support/reconciliation purposes even though it's a different field
// than what the webhook path stores there — this asymmetry is inherent to
// what each Cardcom API actually exposes, not an oversight; see the
// reconciliation job's own comment for the resulting dedup implications.
async function finalizeSuccessfulRecurringCharge(instruction, { amount, providerReference, rowId = null, statusCode = null }) {
  // Each charge is in the currency the donor authorized at signup and gets
  // its own representative-rate snapshot (never the signup's).
  const currency = instruction.currency || currencyConfig.DEFAULT_CURRENCY;
  const snapshot = await fxSnapshotFor(currency, new Date(), { subjectId: instruction.id });
  // Same rule as markDonationPaid: a snapshot resolved for another Israel
  // date (lookup straddled midnight) is left for resolvePendingFx.
  const fx = snapshot?.status === 'resolved' && snapshot.forDate !== exchangeRates.israelDate(new Date()) ? { status: 'pending' } : snapshot;
  let receipt = null;
  const donationId = await withTransaction(async (client) => {
    const donationRes = await client.query(
      `WITH checkout_owner AS (
         SELECT DISTINCT checkout_user_id FROM donations
         WHERE recurring_instruction_id = $7 AND checkout_user_id IS NOT NULL
           AND status = 'paid'
       ), ${recurringAttribution.signup}
       INSERT INTO donations (
         campaign_id, entity_id, amount, donor_name, donor_email, donor_phone,
         rewards, status, recurring_instruction_id, provider_reference,
         provider_row_id, provider_status_code, completed_at,
         currency, fx_status, fx_rate, fx_rate_source, fx_rate_date,
         donor_user_id, checkout_user_id, is_anonymous, ambassador_id
       ) VALUES ($1,$2,$3,$4,$5,$6,'[]','paid',$7,$8,$9,$10,NOW(),$11,$12,$13,$14,$15,
                 (SELECT checkout_user_id FROM checkout_owner),
                 (SELECT checkout_user_id FROM checkout_owner),
                 COALESCE((SELECT is_anonymous FROM signup), TRUE),
                 (SELECT ambassador_id FROM signup))
       RETURNING id, amount_ils`,
      [
        instruction.campaign_id, instruction.entity_id, amount,
        instruction.donor_name, instruction.donor_email, instruction.donor_phone,
        instruction.id, providerReference, rowId, statusCode,
        currency, ...fxColumns(fx),
      ]
    );
    const id = donationRes.rows[0].id;

    await client.query(
      `UPDATE campaigns
       SET current_amount = current_amount + COALESCE($1::numeric, 0), supporters_count = supporters_count + 1, updated_at = NOW()
       WHERE id = $2`,
      [donationRes.rows[0].amount_ils, instruction.campaign_id]
    );

    receipt = await finalizePaidDonation(id, client);
    return id;
  });

  if (instruction.entity_id) require('../dashboard/dashboard.service').invalidateDashboard(instruction.entity_id);
  await queueReceiptEmail(receipt, donationId);
  return donationId;
}
exports.finalizeSuccessfulRecurringCharge = finalizeSuccessfulRecurringCharge;

// Looks up every registrationOptionId a participant references, scoped to
// this campaign and active — and rejects the whole request if any of them
// don't resolve. Called BEFORE the donation row is created, so a bad/foreign
// option id fails cleanly with no orphaned pending donation left behind.
// Unlike the old Offering.type === 'registration' flow (a JSONB array with
// zero backend awareness of its contents), Registration Options are a real
// table now, so this is finally possible. See docs/DECISIONS.md (2026-07-16).
async function loadRegistrationOptions(campaignId, participants) {
  if (!participants || participants.length === 0) return new Map();

  const ids = [...new Set(participants.map(p => p.registrationOptionId).filter(Boolean))];
  if (ids.length === 0) return new Map();

  const { rows } = await db.query(
    `SELECT id, key, title, price FROM registration_options
     WHERE campaign_id = $1 AND is_active = true AND id = ANY($2::uuid[])`,
    [campaignId, ids]
  );
  // price carried through only for the Cardcom line-item build below
  // (createDonation) -- registration_participants itself still never stores
  // price, same as before (option_key/option_title snapshot only).
  const byId = new Map(rows.map(r => [r.id, { key: r.key, title: r.title, price: Number(r.price) }]));

  const missing = ids.filter(id => !byId.has(id));
  if (missing.length > 0) {
    throw new Error('One or more registration options are invalid for this campaign');
  }

  return byId;
}

// Business-flow step (not a utility) that turns a donation with one or more
// registered Participants into a Registration Order + one Participant row
// each (2.4 — Multi-Participant Registration, 2026-07-15; Registration
// Options data-model split, 2026-07-16). Runs regardless of payment
// provider/outcome: there is no separate status here on purpose, it's
// always derived by joining to the donation's own status. Deliberately NOT
// a Schema/Rules engine — each participant just picks one existing
// Registration Option, same shape as before. option_key/option_title are
// snapshotted from `registrationOptionsById` (DB-sourced, via
// loadRegistrationOptions above) rather than trusted client strings.
// See docs/REGISTRATION_OFFERING_SPEC.md §1.3 and docs/DECISIONS.md.
async function processRegistrationDonation(donationId, campaignId, participants, registrationOptionsById) {
  if (!participants || participants.length === 0) return;

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const orderRes = await client.query(
      `INSERT INTO registration_orders (donation_id, campaign_id) VALUES ($1, $2) RETURNING id`,
      [donationId, campaignId]
    );
    for (const p of participants) {
      const option = p.registrationOptionId ? registrationOptionsById.get(p.registrationOptionId) : null;
      await client.query(
        `INSERT INTO registration_participants
           (registration_order_id, registration_option_id, option_key, option_title, name, shirt_size)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [orderRes.rows[0].id, p.registrationOptionId || null, option?.key || null, option?.title || null, p.name, p.shirtSize || null]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/* ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€
   CREATE DONATION + CARDCOM LOW PROFILE
ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ */
exports.createDonation = async ({ submissionKey = null, checkoutUserId = null, campaignId, donor, amount, currency, rewards = [], participants, utmParams, ipAddress, userAgent, recurring, installments, ambassadorId, embedded, cartHasRecurring, sharedProfile, paymentMethod, note, language, guestTermsVersion }) => {

  // The charged currency is decided here, never inferred later: unknown or
  // not-enabled currencies are refused before anything is created.
  const donationCurrency = currencyConfig.normalizeCurrency(currency);
  currencyConfig.assertDonationCurrency(donationCurrency, { recurring: !!recurring });

  // 1. Fetch campaign → entity
  const campaignRes = await db.query(
    `SELECT c.id, c.slug, c.title, c.entity_id, c.status, c.is_hidden AS campaign_hidden, c.deleted_at, c.rewards,
            c.end_date, c.campaign_lifecycle,
            (c.layout->'allowAnonymousDonations' IS DISTINCT FROM 'false'::jsonb) AS allow_anonymous,
            e.status AS entity_status, e.entity_type, e.is_hidden AS entity_hidden,
            e.cardcom_terminal_number, e.cardcom_api_username, e.cardcom_api_password_encrypted,
            e.cardcom_connection_status
     FROM campaigns c
     JOIN entities  e ON e.id = c.entity_id
     WHERE c.id = $1 AND e.deleted_at IS NULL`,
    [campaignId]
  );

  const campaign = campaignRes.rows[0];
  if (!campaign) throw new Error('Campaign not found');

  if (campaign.entity_status !== 'active') {
    throw new Error('Entity not approved');
  }
  require('../campaigns/donation-policy').assertDonationAllowed(campaign, donor?.isAnonymous);
  await require('../entities/commercial-entity').assertCommercialPaymentReady(db, campaign);

  // A public payment request must never turn an editor draft into a real charge.
  if (campaign.status !== 'published') {
    const error = new Error('Campaign is not published');
    error.status = 403;
    error.code = 'CAMPAIGN_NOT_PUBLISHED';
    throw error;
  }

  // Server-side donation amount validation (2026-08-31, Donation Engine
  // closure WP1) — the donor choosing an amount is legitimate; the server
  // never validated it was even a positive number before. Cardcom itself
  // would likely reject a garbage Amount, but that's their business logic,
  // not ours — an invalid amount must never reach donation creation/DB at
  // all, not merely fail downstream.
  const donationAmount = Number(amount);
  if (!Number.isFinite(donationAmount) || donationAmount <= 0) {
    const err = new Error('Invalid donation amount');
    err.status = 400;
    err.code = 'INVALID_AMOUNT';
    throw err;
  }

  // Server-side reward validation (2026-08-31, Donation Engine closure WP1)
  // — closes the audit finding that reward existence/ownership/minimum-
  // amount/inventory were entirely client-trusted. Every claimed reward
  // must resolve to a real entry in THIS campaign's own reward catalog;
  // title/minimumAmount are then taken ONLY from that catalog entry, never
  // from the client, even if the client sent matching-looking values.
  // `stock: null` means unlimited (matches the existing campaign-editor
  // convention — see campaigns.rewards JSONB shape). This is a
  // check-then-insert count against already-paid donations, not a hard
  // atomic reservation — acceptable for closing the "not validated at all"
  // gap; a stricter concurrent-inventory guarantee is a separate,
  // not-yet-requested hardening step.
  const campaignRewardCatalog = Array.isArray(campaign.rewards) ? campaign.rewards : [];
  const catalogById = new Map(campaignRewardCatalog.map((r) => [String(r.id), r]));

  const requestedCountsById = new Map();
  for (const requested of rewards) {
    const rewardId = requested?.id != null ? String(requested.id) : null;
    if (!rewardId || !catalogById.has(rewardId)) {
      const err = new Error('Invalid reward selection');
      err.status = 400;
      err.code = 'INVALID_REWARD';
      throw err;
    }
    requestedCountsById.set(rewardId, (requestedCountsById.get(rewardId) || 0) + 1);
  }

  if (requestedCountsById.size > 0) {
    const claimedRes = await db.query(
      `SELECT elem->>'id' AS reward_id, COUNT(*)::int AS claimed
       FROM donations d
       CROSS JOIN LATERAL jsonb_array_elements(d.rewards) AS elem
       WHERE d.campaign_id = $1 AND d.status = 'paid' AND elem->>'id' = ANY($2::text[])
       GROUP BY elem->>'id'`,
      [campaignId, Array.from(requestedCountsById.keys())]
    );
    const claimedById = new Map(claimedRes.rows.map((r) => [r.reward_id, r.claimed]));

    for (const [rewardId, requestedCount] of requestedCountsById) {
      const catalogReward = catalogById.get(rewardId);
      const stock = catalogReward.stock;
      if (stock != null) {
        const alreadyClaimed = claimedById.get(rewardId) || 0;
        if (alreadyClaimed + requestedCount > stock) {
          const err = new Error('Reward is no longer available in the requested quantity');
          err.status = 400;
          err.code = 'REWARD_OUT_OF_STOCK';
          throw err;
        }
      }
    }
  }

  // Authoritative reward list for CardCom line items, DB storage, and the
  // total-vs-amount check below — server values only, client's title/
  // minimumAmount for a matched reward are discarded, not merged.
  const authoritativeRewards = rewards.map((requested) => {
    const catalogReward = catalogById.get(String(requested.id));
    return {
      id: catalogReward.id,
      title: catalogReward.title,
      minimumAmount: Number(catalogReward.minimumAmount) || 0,
    };
  });

  const authoritativeRewardsTotal = authoritativeRewards.reduce((s, r) => s + r.minimumAmount, 0);
  if (authoritativeRewardsTotal > donationAmount) {
    const err = new Error('Donation amount is less than the total minimum for the selected rewards');
    err.status = 400;
    err.code = 'AMOUNT_BELOW_REWARDS_MINIMUM';
    throw err;
  }

  // Visibility checks supplement the publication and organization gates above.
  if (campaign.deleted_at || campaign.campaign_hidden || campaign.entity_hidden) {
    throw new Error('Campaign not found');
  }

  // Per-entity provider switch: an entity only goes live on Cardcom once it has
  // full credentials AND an admin has verified them via "בדוק חיבור" in Settings
  // (cardcom_connection_status = 'success').
  const testCredentials = sandboxTestCredentials();
  const hasVerifiedCardcom = !testCredentials && !!(
    campaign.cardcom_terminal_number &&
    campaign.cardcom_api_username &&
    campaign.cardcom_api_password_encrypted &&
    campaign.cardcom_connection_status === 'success'
  );
  // Platform-level fallback: Hamonym's own donation-facing Cardcom account
  // (HAMONYM_DONATIONS_CARDCOM_* -- see resolveDonationFallbackCredentials
  // below, a dedicated credential set separate from the Billing/Collection
  // Engine's HAMONYM_CARDCOM_*), used when the entity hasn't verified its
  // own — explicit, deliberate choice (2026-08-04, credentials separated
  // 2026-09-09) so real donations can go live before every entity has its
  // own merchant account configured. Funds land in the platform's own
  // account in that case, not the entity's — settlement to the entity is a
  // separate, manual step for now.
  const donationFallbackCredentials = testCredentials || resolveDonationFallbackCredentials();
  const hasPlatformCardcom = !!donationFallbackCredentials;
  if (!hasVerifiedCardcom && !hasPlatformCardcom) {
    const err = new Error('Payment not configured for this campaign');
    err.status = 400;
    err.code = 'PAYMENT_NOT_CONFIGURED';
    throw err;
  }

  // Reward minimums and registration prices are set in ILS; adding them to a
  // USD/EUR amount would mix currencies on one CardCom charge.
  if (donationCurrency !== currencyConfig.DEFAULT_CURRENCY && (rewards.length > 0 || (participants || []).length > 0)) {
    const err = new Error('Rewards and registration are available in ILS only');
    err.status = 400;
    err.code = 'ITEMS_REQUIRE_ILS';
    throw err;
  }

  // Validate participants' Registration Options before creating anything —
  // see loadRegistrationOptions above.
  const registrationOptionsById = await loadRegistrationOptions(campaignId, participants);

  // Explicit attribution must resolve before creating a signup or a donation.
  // Keep anonymous donors eligible and never infer attribution from identity.
  let attributedAmbassadorId = null;
  if (ambassadorId != null) {
    if (typeof ambassadorId === 'string' && UUID_RE.test(ambassadorId)) {
      const result = await db.query(
        `SELECT id FROM campaign_ambassadors WHERE id = $1 AND campaign_id = $2 AND status = 'active'`,
        [ambassadorId, campaignId]
      );
      attributedAmbassadorId = result.rows[0]?.id;
    }
    if (!attributedAmbassadorId) {
      const error = new Error('Invalid donation ambassador');
      error.code = 'INVALID_DONATION_AMBASSADOR';
      throw error;
    }
  }

  // Donor-chosen installment count (2026-09-24) — a donation-level choice
  // the donor makes on the donation page itself (MinimalDonationPageComponent),
  // independent of any campaign-level setting. Bounded 1–60 (5 years
  // monthly) as a sanity ceiling, not a real product limit — same "never
  // trust a client number without validating it" rule as donationAmount
  // above. Only meaningful alongside recurring:true; silently ignored
  // otherwise (a stray installments value on a one-time donation is not an
  // error worth failing the donation over).
  let donorRequestedInstallments = null;
  if (recurring && installments != null) {
    const parsed = Number(installments);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 60) {
      const err = new Error('Invalid installments count');
      err.status = 400;
      err.code = 'INVALID_INSTALLMENTS';
      throw err;
    }
    donorRequestedInstallments = parsed;
  }

  // Bind the attempt to the same donation terminal used below for LowProfile.
  const paymentMethods = require('../payment/payment-methods');
  const attemptTerminal = hasVerifiedCardcom ? campaign.cardcom_terminal_number : donationFallbackCredentials.terminalNumber;
  const attemptRef = paymentMethods.terminalRef(attemptTerminal);
  const allowed = await paymentMethods.safeStatus(db, campaign.entity_id, {
    attemptRef, currency: donationCurrency, minor: Math.round(round2(donationAmount) * 100),
    recurring: !!recurring, mixed: cartHasRecurring === true,
  });

  const reusable = sharedProfile === true && embedded === true && !!paymentMethod &&
    !recurring && cartHasRecurring !== true;
  const route = paymentMethods.chooseRoute(paymentMethod, allowed, !!recurring, cartHasRecurring === true, reusable);

  const donationId = await require('../payment/checkout-reservation').reserve(db, async client => {
    // Recurring signup — creates the Hamonym-internal instruction row before
    // Cardcom knows anything about it (see docs/CARDCOM_RECURRING_IMPLEMENTATION_PLAN.md
    // §1/§2). The donation links to it from creation, not via a boolean flag.
    const recurringInstructionId = recurring
      ? await require('../donations/recurring.service').createSignup({
          entityId: campaign.entity_id,
          campaignId,
          donorName: donor.name,
          donorEmail: donor.email,
          donorPhone: donor.phone,
          amount: donationAmount,
          currency: donationCurrency,
          donorRequestedInstallments,
        }, client)
      : null;

    // 2. Save pending donation
    const donationRes = await client.query(
      `${guestTermsVersion ? 'WITH new_donation AS (' : ''}INSERT INTO donations (
         campaign_id, entity_id, amount,
         donor_name, donor_email, donor_phone, donor_id_number, donor_address,
         postal_code, is_anonymous,
         rewards, status,
         utm_params, ip_address, user_agent, recurring_instruction_id, ambassador_id, note, currency, donor_user_id, checkout_user_id, payment_terminal_ref, expected_operation, allowed_payment_methods, client_submission_key
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending',$12,$13,$14,$15,$16,$17,$18,$19,$19,$20,$21,$22,$23)
       RETURNING id${guestTermsVersion ? `)
         INSERT INTO legal_terms_acceptances (version, donation_id)
         SELECT $24, id FROM new_donation RETURNING donation_id AS id` : ''}`,
      [
        campaignId,
        campaign.entity_id,
        donationAmount,
        donor.name,
        donor.email,
        donor.phone,
        donor.idNumber    || null,
        donor.address     || null,
        donor.postalCode  || null,
        donor.isAnonymous || false,
        JSON.stringify(authoritativeRewards),
        utmParams  ? JSON.stringify(utmParams) : null,
        ipAddress  || null,
        userAgent  || null,
        recurringInstructionId,
        attributedAmbassadorId,
        // Dedication text — reuses the existing donations.note column
        // (previously write-only from createManualDonation's admin entry
        // flow); this is its first donor-facing use.
        note || null,
        donationCurrency,
        checkoutUserId,
        attemptRef,
        recurring ? 'ChargeAndCreateToken' : 'ChargeOnly',
        route.allowed,
        submissionKey,
        ...(guestTermsVersion ? [guestTermsVersion] : []),
      ]
    );
    return donationRes.rows[0].id;
  });
  // The donor's campaign language (migration 089) — messages only, never money.
  await require('./donor-language').recordDonorLanguage(donationId, language);

  await processRegistrationDonation(donationId, campaignId, participants, registrationOptionsById);

  // Registration participants get their own Cardcom line items, built from
  // registrationOptionsById (server-validated against registration_options
  // above, loadRegistrationOptions) — entirely separate from the reward/
  // Offering catalog. The frontend used to fake reward-shaped
  // {title, minimumAmount} entries (no id) to get these onto the Cardcom
  // invoice, which broke the moment the reward-catalog id validation above
  // was added (2026-08-31): every registration submission was rejected with
  // INVALID_REWARD. Fixed 2026-09-22 by giving registration line items their
  // own path instead of overloading `rewards`.
  const registrationProducts = [];
  let registrationParticipantsTotal = 0;
  for (const p of (participants || [])) {
    const option = p.registrationOptionId ? registrationOptionsById.get(p.registrationOptionId) : null;
    if (!option) continue;
    registrationProducts.push({
      Description: `${p.name}: ${option.title}`,
      UnitCost: round2(option.price),
    });
    registrationParticipantsTotal += option.price;
  }

  // 3. Build Cardcom products list — from authoritativeRewards (server-
  // validated) and authoritativeRewardsTotal (computed above), never from
  // the client's raw `rewards`/`amount`.
  const products = [...registrationProducts];
  const baseAmount = round2(donationAmount - authoritativeRewardsTotal - registrationParticipantsTotal);

  // Rewards first — each with its own title and minimum amount
  for (const r of authoritativeRewards) {
    products.push({
      Description: `תשורה: ${r.title}`,
      UnitCost: round2(r.minimumAmount),
    });
  }

  // Free / top-up amount
  if (baseAmount > 0) {
    const label = (authoritativeRewards.length > 0 || registrationProducts.length > 0)
      ? `תרומה נוספת — ${campaign.title}`
      : `תרומה — ${campaign.title}`;
    products.push({ Description: label, UnitCost: baseAmount });
  }

  // Fallback: no rewards, no base (shouldn't happen)
  if (products.length === 0) {
    products.push({ Description: campaign.title || 'תרומה', UnitCost: round2(donationAmount) });
  }

  // 4. Cardcom payload
  const frontBase  = process.env.FRONTEND_URL || 'http://localhost:4200';
  // TEST returns through the frontend origin so the tester session accompanies it.
  const backendBase = process.env.BACKEND_URL || 'http://localhost:3000';
  // Restricted checkout returns through Netlify, where the tester session cookie is available.
  const returnBase = testCredentials || exposurePolicy() === 'restricted' ? frontBase : backendBase;
  const webhookBase = testCredentials ? frontBase : backendBase;

  const payload = {
    // donationFallbackCredentials is guaranteed non-null here when
    // !hasVerifiedCardcom -- the PAYMENT_NOT_CONFIGURED check above already
    // required hasVerifiedCardcom || hasPlatformCardcom before this point.
    TerminalNumber: attemptTerminal,
    ApiName:        hasVerifiedCardcom ? campaign.cardcom_api_username    : donationFallbackCredentials.apiName,
    ApiPassword:    hasVerifiedCardcom ? campaign.cardcom_api_password_encrypted : donationFallbackCredentials.apiPassword,
    Amount:         round2(donationAmount),
    // ILS keeps CardCom's default (no ISOCoinId) exactly as before.
    ...(donationCurrency !== currencyConfig.DEFAULT_CURRENCY ? { ISOCoinId: currencyConfig.coinIdFor(donationCurrency) } : {}),
    // English provider pages only behind CARDCOM_ENGLISH_PAGES_ENABLED (off until
    // verified on a test terminal, bilingual roadmap D-51); Hebrew otherwise, as before.
    Language:       require('./donor-language').cardcomPageLanguage(language),
    ...paymentMethods.lowProfileOptions(!!recurring),
    SuccessRedirectUrl: `${returnBase}/api/donations/return?id=${donationId}&status=success`,
    CancelRedirectUrl:  `${returnBase}/api/donations/return?id=${donationId}&status=cancelled`,
    FailedRedirectUrl:  `${returnBase}/api/donations/return?id=${donationId}&status=failed`,
    // Per-request, not terminal-level (Cardcom's LowProfile API v11) — works
    // the same whether this charge runs on Hamonym's platform terminal or an
    // entity's own verified Cardcom account, unlike a webhook configured once
    // in a specific terminal's admin panel. See docs/CARDCOM_INTEGRATION.md.
    WebHookUrl: `${webhookBase}/api/payment/webhook?secret=${process.env.CARDCOM_WEBHOOK_SECRET}`,
    ReturnValue: String(donationId),
    Document: {
      To:       donor.name,
      Email:    donor.email,
      Phone:    donor.phone,
      Mobile:   donor.phone,
      // Israel Invoices allocation-number support (docs/finance/
      // ISRAEL_INVOICES_TAX_ID_AUDIT.md) -- verified directly against
      // Cardcom's own v11 swagger: Document.TaxId accepts "Business
      // registration number or user Identity number", a single string
      // field covering both ת.ז and ח.פ. Reuses the SAME value already
      // collected/persisted as donor_id_number (donor.idNumber) -- no new
      // field, no new provider. Omitted entirely (not sent as an empty
      // string) when the donor didn't provide one -- donor identification
      // stays fully optional, unchanged from today's behavior. Sending
      // TaxId does NOT by itself prove Cardcom issued a real allocation
      // number -- that depends on the terminal's own document-type
      // configuration and Cardcom's own Tax Authority integration, neither
      // of which this payload controls (see the audit doc's "Known
      // limitations" section).
      ...(donor.idNumber ? { TaxId: donor.idNumber } : {}),
      Products: products,
    },
  };

  await require('../payment/checkout-retry').recordProfileTiming(db, donationId, attemptRef, payload.Language);
  // 5. Call Cardcom
  let cardcomData;
  try {
    cardcomData = await getDonationProvider().createLowProfile(payload);
  } catch (err) {
    await db.query(`UPDATE donations SET status='failed', updated_at=NOW() WHERE id=$1`, [donationId]);
    throw new Error(err.response?.data?.Description || 'Cardcom connection failed');
  }

  if (cardcomData.ResponseCode !== 0) {
    await db.query(`UPDATE donations SET status='failed', updated_at=NOW() WHERE id=$1`, [donationId]);
    throw new Error(cardcomData.Description || `Cardcom error ${cardcomData.ResponseCode}`);
  }

  if (!cardcomData.LowProfileId) throw new Error('CardCom checkout session missing');
  // 6. Store LowProfileId
  await db.query(
    `UPDATE donations SET low_profile_id=$1 WHERE id=$2`,
    [cardcomData.LowProfileId, donationId]
  );

  let checkoutUrl;
  try {
    checkoutUrl = paymentMethods.checkoutUrl(route, cardcomData);
  } catch (err) {
    // No URL or session has been delivered to this donor. Never redirect to
    // the card form or invalidate an already-confirmed payment on a missing link.
    if (err.code === 'PAYMENT_LINK_UNAVAILABLE') {
      await db.query(`UPDATE donations SET status='failed', updated_at=NOW()
                      WHERE id=$1 AND status='pending' AND provider_reference IS NULL`, [donationId]);
    }
    throw err;
  }

  // Embedded OpenFields spike (2026-09-24, isolated — not yet wired into the
  // real checkout, not yet exercised against a real card) — additive only,
  // opt-in via `embedded`, never changes the response shape a caller
  // already relies on today. `lowProfileId` is the ONLY thing the OpenFields
  // postMessage protocol actually consumes (verified directly against
  // billing/openfields-form.component.ts's own tokenize(): terminalNumber/
  // apiName are stored on that component but never referenced anywhere in
  // its doTransaction payload — only `lowProfileCode`, i.e. this same
  // LowProfileId, is). No terminal number, no API name, no credentials of
  // any kind returned here — this is a narrower surface than the already-
  // proven billing/init-openfields response, not a copy of it. Webhook/
  // ReturnValue/reconciliation are completely unchanged — this only adds a
  // second way for the SAME already-created LowProfile session to reach the
  // donor: driven via CardCom's iframes instead of a full-page redirect to
  // `url`. Both fields are still returned together — url stays a usable
  // fallback for as long as embedded mode is unproven.
  return {
    url: checkoutUrl,
    ...(reusable ? { resumeTicket: require('../payment/hosted-return').issue(
      donationId, campaign.id, cardcomData.LowProfileId, checkoutUrl, route.allowed, cardcomData.UrlToBit
    ) } : {}),
    paymentMethod: route.method,
    redirect: route.redirect,
    paymentMethods: allowed.filter(item => item.status === 'available').map(item => item.method),
    donationId,
    ...(embedded ? { lowProfileId: cardcomData.LowProfileId } : {}),
  };
};

/* ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€
   HANDLE CARDCOM RETURN
ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ */
// Donation CardCom fallback (2026-09-09) -- Hamonym's donation-facing
// platform credentials, used ONLY when an entity has no verified CardCom
// account of its own. Deliberately a separate credential set from
// HAMONYM_CARDCOM_* (the Billing/Collection Engine's own terminal --
// cardcom-token-charge.adapter.js -- proven live for real token charges).
// The two were never actually interchangeable: investigation on 2026-09-08/
// 09 found that fixing HAMONYM_CARDCOM_* on 2026-09-02 for Billing broke
// GetLpResult for this fallback, which had worked fine on whatever value it
// held before -- CardCom apparently requires the terminal itself to be
// provisioned per capability (token/no-CVV charging vs. LowProfile
// checkout), so one terminal cannot be assumed to do both. Rather than
// reconstruct the old value, this is being configured as a fresh,
// independent integration.
// Returns null (never throws) if any of the three are missing -- callers
// decide whether that's a hard failure or just "not configured yet".
function resolveDonationFallbackCredentials() {
  const terminalNumber = process.env.HAMONYM_DONATIONS_CARDCOM_TERMINAL;
  const apiName = process.env.HAMONYM_DONATIONS_CARDCOM_API_NAME;
  const apiPassword = process.env.HAMONYM_DONATIONS_CARDCOM_API_PASSWORD;
  if (!terminalNumber || !apiName || !apiPassword) return null;
  return { terminalNumber, apiName, apiPassword };
}
exports.resolveDonationFallbackCredentials = resolveDonationFallbackCredentials; // exported for scripts/test-donation-cardcom-separation.js only

// Same per-entity-vs-Hamonym-fallback rule as createDonation's Cardcom
// payload above, looked up independently for a donation that already exists
// (the Cardcom webhook only gives us a donationId via ReturnValue, not the
// campaign/entity context createDonation had at hand when it built the
// LowProfile in the first place). Throws clearly rather than silently
// falling back to the Billing terminal's credentials if the dedicated
// donation fallback isn't configured -- a wrong-but-present credential set
// fails as an ordinary CardCom 401 (recorded as a finding, exactly what
// this whole separation was built to stop happening silently); a MISSING
// one must fail immediately and loudly instead of quietly reusing the
// wrong rail's credentials.
function credentialsFromEntityRow(row) {
  const testCredentials = sandboxTestCredentials();
  if (testCredentials) return testCredentials;
  const hasVerifiedCardcom = !!(
    row?.cardcom_terminal_number &&
    row?.cardcom_api_username &&
    row?.cardcom_api_password_encrypted &&
    row?.cardcom_connection_status === 'success'
  );

  if (hasVerifiedCardcom) {
    return {
      terminalNumber: row.cardcom_terminal_number,
      apiName: row.cardcom_api_username,
      apiPassword: row.cardcom_api_password_encrypted,
    };
  }

  const fallback = resolveDonationFallbackCredentials();
  if (!fallback) {
    const err = new Error(
      'Donation CardCom fallback is not configured (HAMONYM_DONATIONS_CARDCOM_TERMINAL/API_NAME/API_PASSWORD) -- refusing to fall back to the Billing terminal credentials'
    );
    err.code = 'DONATION_CARDCOM_FALLBACK_NOT_CONFIGURED';
    throw err;
  }
  return fallback;
}

// Gate v1 (2026-08-28) — the minimal donation fields the verification gate
// cross-checks a GetLpResult against. Deliberately separate from
// resolveCardcomCredentials (which several other callers already depend on
// for its exact shape) rather than folding these columns into that query.
async function getDonationForVerification(donationId) {
  const res = await db.query(
    `SELECT id, amount, currency, status, low_profile_id, provider_reference, payment_terminal_ref, expected_operation, allowed_payment_methods FROM donations WHERE id = $1`,
    [donationId]
  );
  return res.rows[0] || null;
}
exports.getDonationForVerification = getDonationForVerification;

async function resolveCardcomCredentials(donationId) {
  const res = await db.query(
    `SELECT e.cardcom_terminal_number, e.cardcom_api_username, e.cardcom_api_password_encrypted,
            e.cardcom_connection_status
     FROM donations d
     JOIN campaigns c ON c.id = d.campaign_id
     JOIN entities e ON e.id = c.entity_id
     WHERE d.id = $1`,
    [donationId]
  );
  return credentialsFromEntityRow(res.rows[0]);
}
exports.resolveCardcomCredentials = resolveCardcomCredentials;

// Same resolution, keyed directly off entity_id — recurring_instructions
// already carries entity_id itself, no donation to join through (Pause/
// Resume act on the Master instruction, not any one charge).
async function resolveCardcomCredentialsForEntity(entityId) {
  const res = await db.query(
    `SELECT cardcom_terminal_number, cardcom_api_username, cardcom_api_password_encrypted,
            cardcom_connection_status
     FROM entities WHERE id = $1`,
    [entityId]
  );
  return credentialsFromEntityRow(res.rows[0]);
}
exports.resolveCardcomCredentialsForEntity = resolveCardcomCredentialsForEntity;

// Closes out a donation exactly once — the shared step for both the Cardcom
// Return Redirect (UX only, not authoritative — a donor can close the tab,
// lose connection, or hit Back before it fires) and the Cardcom Webhook (the
// actual source of truth, see docs/CARDCOM_INTEGRATION.md). Idempotent: a
// donation already 'paid' is a no-op, so both call sites can safely fire for
// the same donation without double-counting campaign totals.
//
// donation UPDATE → campaign aggregate UPDATE → receipt INSERT run inside
// one transaction (Operational Processes audit, 2026-08-15): before this,
// a crash between any two of those writes left a donation marked 'paid'
// with no matching campaign total and/or no receipt, silently and
// permanently — the `status != 'paid'` guard above would then block any
// later redelivery from ever repairing it, since as far as the guard is
// concerned this donation is already done. Now `status='paid'` and "fully
// finalized" are the same fact by construction: either all three writes
// land, or none do and the row rolls back to its pre-call state, so a
// retry (webhook redelivery, this function called again) sees a
// non-'paid' donation and finalizes it properly instead of skipping it.
// The guard itself doesn't need to change — it's exactly what makes this
// safe to call twice — only the atomicity behind it did. Rows already
// marked 'paid' from before this fix are not retroactively covered by
// this change; the aggregate-consistency job is the safety net for those.
// providerAmount/providerCoinId: what CardCom confirmed (already checked by
// the verification gate). fx: the representative-rate snapshot for a USD/EUR
// donation (fxSnapshotFor); it is applied only if the payment's own Israel
// date is the date it was resolved for -- otherwise, and when no rate could be
// resolved, the donation is still marked paid (the money was taken) with
// fx_status 'pending' and joins campaign progress once resolvePendingFx runs.
async function markDonationPaid(donationId, { providerReference, method = null, channel = null, providerAmount = null, providerCoinId = null, fx = null } = {}) {
  let receipt = null;
  const [fxStatus, fxRate, fxSource, fxRateDate] = fxColumns(fx);
  const outcome = await withTransaction(async (client) => {
    const updateRes = await client.query(
      `UPDATE donations
       SET status='paid', provider_reference=$1, completed_at=NOW(), updated_at=NOW(),
           provider_amount=$3, provider_coin_id=$4,
           verified_payment_method=$10, settlement_channel=$11,
           fx_status      = CASE WHEN $9::boolean THEN $5 ELSE fx_status END,
           fx_rate        = CASE WHEN $9::boolean THEN $6::numeric ELSE fx_rate END,
           fx_rate_source = CASE WHEN $9::boolean THEN $7 ELSE fx_rate_source END,
           fx_rate_date   = CASE WHEN $9::boolean THEN $8::date ELSE fx_rate_date END
       WHERE id=$2 AND status != 'paid'
       RETURNING amount, amount_ils, currency, fx_status, campaign_id, entity_id`,
      [providerReference || null, donationId, providerAmount, providerCoinId, fxStatus, fxRate, fxSource, fxRateDate,
       fxStatus === 'resolved' && fx.forDate === exchangeRates.israelDate(new Date()), method, channel]
    );

    const row = updateRes.rows[0];
    if (!row) return { updated: false };

    // Progress is in ILS: the ILS equivalent, nothing while it is pending.
    await client.query(
      `UPDATE campaigns
       SET current_amount   = current_amount   + COALESCE($1::numeric, 0),
           supporters_count = supporters_count + 1,
           updated_at = NOW()
       WHERE id = $2`,
      [row.amount_ils, row.campaign_id]
    );

    receipt = await finalizePaidDonation(donationId, client);

    return { updated: true, amount: row.amount, currency: row.currency, fxStatus: row.fx_status, campaignId: row.campaign_id, entityId: row.entity_id };
  });

  if (outcome.updated) {
    if (outcome.entityId) require('../dashboard/dashboard.service').invalidateDashboard(outcome.entityId);
    await queueReceiptEmail(receipt, donationId);
  }

  return outcome;
}
exports.markDonationPaid = markDonationPaid;

async function markDonationFailed(donationId, { providerReference } = {}) {
  await db.query(
    `UPDATE donations
     SET status='failed', provider_reference=$1, completed_at=NOW(), updated_at=NOW()
     WHERE id=$2 AND status = 'pending'`,
    [providerReference || null, donationId]
  );
}
exports.markDonationFailed = markDonationFailed;

// Phase 2 (2026-08-11) — UX only. The Webhook (payment.handler.js →
// markDonationPaid) is the sole source of truth for donation state; this
// function never decides paid/failed and never calls markDonationPaid or
// markDonationFailed. A cancellation or failure URL may precede the webhook.
exports.handleReturn = async ({ donationId, status }) => {
  const { rows: [row] } = await db.query(
    `SELECT d.id, d.status, d.amount, d.currency, c.slug, a.slug AS ambassador_slug
     FROM donations d
     JOIN campaigns c ON c.id = d.campaign_id
     LEFT JOIN campaign_ambassadors a ON a.id = d.ambassador_id AND a.campaign_id = d.campaign_id
          AND a.status='active' AND a.deleted_at IS NULL
     WHERE d.id = $1`,
    [donationId]
  );
  if (!row) return { notFound: true };
  const frontBase = process.env.FRONTEND_URL || 'http://localhost:4200';
  return { redirectUrl: frontBase.replace(/\/$/, '') + require('../payment/payment-methods').returnPath(row, status) };
};

/* ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€
   PUBLIC DONATION RESULT (for success page)
ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ */
// 2026-09-10 fix (Launch Closure): this is a public, unauthenticated
// endpoint keyed only by the donation's UUID -- previously returned
// donor_email and donor_user_id to anyone holding the URL, indefinitely,
// not just the donor themselves right after paying. Neither field is
// safe to expose here. donor_user_id's one real use (the success page's
// "create an account" prompt needs to know whether this donation is
// already linked to an account) is served by the has_account boolean
// below instead -- it answers the same question without exposing the id.
exports.getDonationPublic = async (donationId) => {
  const row = await getDonationPublicRow(donationId);
  if (!row) return null;
  // The thank-you page in the donor's language, also when opened in a new tab
  // (bilingual roadmap D-50): the donor's language and the published English title.
  const donorLanguage = require('./donor-language');
  row.donor_language = await donorLanguage.languageOfDonation(donationId);
  const enTitle = await donorLanguage.campaignTitleIn(row.campaign_id, 'en', null);
  if (enTitle) row.campaign_title_en = enTitle;
  return row;
};

async function getDonationPublicRow(donationId) {
  const res = await db.query(
    `SELECT d.id, d.amount, d.currency, d.created_at, d.status,
            CASE WHEN d.status='paid' THEN d.verified_payment_method END AS verified_payment_method,
            CASE WHEN d.is_anonymous IS TRUE THEN NULL ELSE d.donor_name END AS donor_name,
            (d.is_anonymous IS FALSE AND d.donor_user_id IS NOT NULL) AS has_account,
            c.id AS campaign_id, c.title AS campaign_title, c.slug AS campaign_slug,
            (SELECT a.slug FROM campaign_ambassadors a WHERE a.id=d.ambassador_id AND a.campaign_id=d.campaign_id
              AND a.status='active' AND a.deleted_at IS NULL) AS ambassador_slug,
            c.cover_image_url, e.display_name AS entity_name, e.logo_url AS entity_logo,
            e.ga_measurement_id AS entity_ga_measurement_id,
            r.id AS receipt_id
     FROM donations d
     JOIN campaigns c ON c.id = d.campaign_id
     JOIN entities  e ON e.id = d.entity_id
     LEFT JOIN receipts r ON r.donation_id = d.id
     WHERE d.id = $1`,
    [donationId]
  );
  return res.rows[0] || null;
}

exports.getReceipt = (receiptId, userId, proof = null) => require('./official-receipt.service').metadata(receiptId, userId, proof);

exports.getMyDonations = async (userId, proof = null) => {
  const res = await db.query(
    `SELECT d.id, d.amount, d.currency, d.completed_at, d.created_at, d.is_anonymous, d.note, d.status,
            c.title AS campaign_title, c.slug AS campaign_slug, c.cover_image_url,
            e.display_name AS entity_name, e.logo_url AS entity_logo,
            r.id AS receipt_id
     FROM donations d
     JOIN campaigns c ON c.id = d.campaign_id
     JOIN entities  e ON e.id = d.entity_id
     LEFT JOIN receipts r ON r.donation_id = d.id
     WHERE ${donationAccess.ownList}
     ORDER BY d.completed_at DESC`,
    [userId, proof]
  );
  return res.rows;
};

/* ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€
   LIVE DONATIONS (polling ג€” new since timestamp)
ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ */
exports.getLiveDonations = async (slug, since) => {
  const sinceDate = since ? new Date(since) : new Date(0);
  const res = await db.query(
    `SELECT CASE WHEN d.is_anonymous THEN NULL ELSE d.donor_name END AS name,
            d.amount::float AS amount,
            d.currency,
            d.completed_at,
            d.is_anonymous,
            CASE WHEN d.is_anonymous = false THEN d.note END AS note
     FROM donations d
     JOIN campaigns c ON c.id = d.campaign_id
     JOIN entities  e ON e.id = c.entity_id
     WHERE c.slug = $1
       AND d.status = 'paid'
       AND d.completed_at > $2
       AND c.status = 'published' AND e.status = 'active'
       AND c.is_hidden = false AND e.is_hidden = false AND c.deleted_at IS NULL
     ORDER BY d.completed_at ASC
     LIMIT 10`,
    [slug, sinceDate]
  );
  return res.rows;
};

/* ──────────────────────────────────────────────────────
   REWARD PURCHASE COUNTS (public — "X נרכשו מתוך Y" badge)
────────────────────────────────────────────────────── */
exports.getRewardCounts = async (slug) => {
  const res = await db.query(
    `SELECT elem->>'id' AS reward_id, COUNT(*)::int AS count
     FROM donations d
     JOIN campaigns c ON c.id = d.campaign_id
     JOIN entities  e ON e.id = c.entity_id
     CROSS JOIN LATERAL jsonb_array_elements(d.rewards) AS elem
     WHERE c.slug = $1
       AND d.status = 'paid'
       AND c.is_hidden = false AND e.is_hidden = false AND c.deleted_at IS NULL
       AND c.status = 'published' AND e.status = 'active'
       AND elem->>'id' IS NOT NULL
     GROUP BY elem->>'id'`,
    [slug]
  );
  const counts = {};
  for (const row of res.rows) counts[row.reward_id] = row.count;
  return counts;
};

/* ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€
   PUBLIC DONORS LIST (for campaign page)
ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ */
exports.getCampaignDonors = async (slug, period) => {
  let periodClause = '';
  if (period === 'today')      periodClause = `AND camp.completed_at >= date_trunc('day', NOW())`;
  else if (period === 'week')  periodClause = `AND camp.completed_at >= NOW() - INTERVAL '7 days'`;

  const [listRes, topRes] = await Promise.all([
    db.query(
      `WITH camp AS (
         SELECT d.id, d.donor_name, d.donor_email, d.donor_phone, d.amount::float AS amount, d.currency,
                d.completed_at, d.is_anonymous, d.note,
                CASE WHEN d.is_anonymous = false THEN a.full_name END AS ambassador_name
         FROM donations d
         JOIN campaigns c ON c.id = d.campaign_id
         JOIN entities  e ON e.id = c.entity_id
         LEFT JOIN campaign_ambassadors a ON a.id = d.ambassador_id AND a.campaign_id = c.id AND a.status = 'active'
         WHERE c.slug = $1 AND d.status = 'paid'
           AND c.status = 'published' AND e.status = 'active'
           AND c.is_hidden = false AND e.is_hidden = false AND c.deleted_at IS NULL
       ),
       first_ids AS (
         SELECT DISTINCT ON (COALESCE(NULLIF(donor_email, ''), NULLIF(donor_phone, ''), id::text)) id
         FROM camp
         ORDER BY COALESCE(NULLIF(donor_email, ''), NULLIF(donor_phone, ''), id::text), completed_at ASC
       )
       SELECT
         CASE WHEN camp.is_anonymous THEN 'תורם אנונימי' ELSE camp.donor_name END AS name,
         camp.amount,
         camp.currency,
         camp.completed_at,
         camp.is_anonymous,
         CASE WHEN camp.is_anonymous = false THEN camp.note END AS note,
         camp.ambassador_name,
         (camp.id IN (SELECT id FROM first_ids)) AS is_first
       FROM camp
       WHERE TRUE ${periodClause}
       ORDER BY camp.completed_at DESC
       LIMIT 30`,
      [slug]
    ),
    db.query(
      `SELECT d.donor_name AS name, SUM(d.amount_ils)::float AS total
       FROM donations d
       JOIN campaigns c ON c.id = d.campaign_id
       JOIN entities  e ON e.id = c.entity_id
       WHERE c.slug = $1 AND d.status = 'paid' AND d.is_anonymous = false
         AND c.status = 'published' AND e.status = 'active'
         AND c.is_hidden = false AND e.is_hidden = false AND c.deleted_at IS NULL
       GROUP BY d.donor_name
       ORDER BY total DESC
       LIMIT 10`,
      [slug]
    ),
  ]);

  return { donors: listRes.rows, topDonors: topRes.rows };
};

/* ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€
   HANDLE MOCK PAYMENT COMPLETION (dev only)
ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ג”€ */

/* ─────────────────────────────────────────
   ENTITY DONATIONS PAGE (authenticated)
───────────────────────────────────────── */
const SORT_COLUMNS = {
  donor:    'd.donor_name',
  campaign: 'c.title',
  amount:   'd.amount',
  date:     'd.created_at',
  status:   'd.status',
  // entity/type -- getPlatformDonations only (joins entities e; is_recurring
  // is a derived expression, not a real column). getEntityDonations never
  // passes these as sortBy since its own UI has no entity column and no
  // type column to sort by.
  entity:   'e.display_name',
  type:     '(d.recurring_instruction_id IS NOT NULL)',
  // Admin global "new paid donation" toast (paid-donation-toast component)
  // -- distinct from `date` (created_at) on purpose: a donation can sit
  // 'pending' for a while (webhook lag) before flipping to 'paid', so
  // sorting by created_at would miss/misorder it relative to more
  // recently-CREATED donations that happened to confirm instantly. Not
  // exposed in the admin list's own UI, only used by that poll.
  completedAt: 'd.completed_at',
};

exports.getCampaignRewardClaims = async (entityId, campaignId) => {
  const { rows } = await db.query(
    `SELECT item->>'id' AS id, COUNT(*)::int AS claimed
     FROM donations d
     CROSS JOIN LATERAL jsonb_array_elements(
       CASE WHEN jsonb_typeof(d.rewards) = 'array' THEN d.rewards ELSE '[]'::jsonb END
     ) AS item
     WHERE d.entity_id = $1 AND d.campaign_id = $2 AND d.status = 'paid' AND item->>'id' IS NOT NULL
     GROUP BY item->>'id'`,
    [entityId, campaignId],
  );
  return rows;
};

const AVAILABLE_RECEIPT_FOR_DONATION = `(
  SELECT r.id
  FROM receipts r
  WHERE r.donation_id = d.id AND EXISTS (
    SELECT 1 FROM receipt_documents rd
    WHERE rd.receipt_id = r.id AND rd.document_status = 'available'
  )
  ORDER BY r.id LIMIT 1
)`;

exports.getEntityDonations = async (entityId, { status, campaignId, period, search, sortBy, sortDir, fromDate, toDate, donorKey, rewardPurchases, receipt, currency, ambassadorName, unassignedAmbassador, page = 0, limit = 25 }) => {
  // period/campaignId/search are legitimate scoping for the KPI summary too
  // (a manager filtering to one campaign or one month expects the summary to
  // match) -- only `status` is list-view-only, built separately below.
  const baseWhere  = ['d.entity_id = $1'];
  const baseParams = [entityId];
  let idx = 2;

  const sortCol = SORT_COLUMNS[sortBy] || 'd.created_at';
  const sortOrd = sortDir === 'asc' ? 'ASC' : 'DESC';

  if (period === 'month') {
    baseWhere.push(`d.created_at >= date_trunc('month', NOW())`);
  } else if (period === 'last_month') {
    baseWhere.push(`d.created_at >= date_trunc('month', NOW() - INTERVAL '1 month')`);
    baseWhere.push(`d.created_at <  date_trunc('month', NOW())`);
  } else if (period === 'quarter') {
    baseWhere.push(`d.created_at >= NOW() - INTERVAL '3 months'`);
  }

  if (fromDate) {
    baseWhere.push(`d.created_at >= ($${idx++}::date::timestamp AT TIME ZONE 'Asia/Jerusalem')`);
    baseParams.push(fromDate);
  }
  if (toDate) {
    baseWhere.push(`d.created_at < (($${idx++}::date + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem')`);
    baseParams.push(toDate);
  }
  if (rewardPurchases) {
    baseWhere.push("CASE WHEN jsonb_typeof(d.rewards) = 'array' THEN jsonb_array_length(d.rewards) > 0 ELSE false END");
  }

  if (campaignId) {
    baseWhere.push(`d.campaign_id = $${idx++}`);
    baseParams.push(campaignId);
  }

  if (donorKey) {
    baseWhere.push(`COALESCE(NULLIF(d.donor_email, ''), NULLIF(d.donor_phone, ''), ('transaction:' || d.id::text)) = $${idx++}`);
    baseParams.push(donorKey);
  }

  if (currency) {
    baseWhere.push(`d.currency = $${idx++}`);
    baseParams.push(currency);
  }
  if (receipt === 'issued' || receipt === 'missing') {
    baseWhere.push(`${AVAILABLE_RECEIPT_FOR_DONATION} IS ${receipt === 'issued' ? 'NOT NULL' : 'NULL'}`);
  }

  if (unassignedAmbassador) {
    baseWhere.push('d.ambassador_id IS NULL');
  } else if (ambassadorName?.trim()) {
    baseWhere.push(`EXISTS (
      SELECT 1 FROM campaign_ambassadors a
      WHERE a.id = d.ambassador_id AND a.campaign_id = d.campaign_id AND a.full_name ILIKE $${idx++}
    )`);
    baseParams.push(`%${ambassadorName.trim()}%`);
  }

  if (search) {
    baseWhere.push(`(d.donor_name ILIKE $${idx} OR d.donor_email ILIKE $${idx} OR d.donor_phone ILIKE $${idx})`);
    baseParams.push(`%${search}%`);
    idx++;
  }

  // Financial summary (paid/failed/pending counts, total raised, avg) must
  // stay stable regardless of which status the list is currently filtered
  // to -- it answers "what happened here overall", not "what happened among
  // rows matching the status I picked". Found live 2026-09-22: filtering the
  // list to "pending" made every summary card read ₪0/0, because this used
  // to share the status-filtered WHERE clause with the list query -- a
  // FILTER (WHERE d.status='paid') over a result set already restricted to
  // status='pending' can only ever be empty.
  const summaryWhereStr = baseWhere.join(' AND ');
  const summaryParams = [...baseParams];

  // The list itself, and the pagination total tied to it, DOES respect the
  // status filter -- a manager choosing "pending" wants only pending rows,
  // and the page count must match what's actually being shown.
  const listWhere = [...baseWhere];
  const listParams = [...baseParams];
  if (status && status !== 'all') {
    listWhere.push(`d.status = $${idx++}`);
    listParams.push(status);
  }
  const listWhereStr = listWhere.join(' AND ');

  const [listRes, listTotalRes, summaryRes, campaignsRes] = await Promise.all([
    db.query(
      `SELECT d.id, d.amount::float, d.donor_name, d.donor_email, d.donor_phone,
              d.status, d.completed_at, d.created_at, d.is_anonymous, d.failure_reason, d.note,
              d.verified_payment_method, d.settlement_channel, d.provider_reference,
              (SELECT json_agg(json_build_object('kind', ev.kind, 'reference', ev.external_reference,
                       'grossMinor', ev.gross_minor, 'feeMinor', ev.fee_minor, 'netMinor', ev.net_minor,
                       'currency', ev.currency) ORDER BY ev.recorded_at)
                 FROM donation_settlement_evidence ev WHERE ev.donation_id=d.id) AS settlement_evidence,
              d.source, (d.recurring_instruction_id IS NOT NULL) AS is_recurring, d.currency, d.amount_ils::float, d.fx_status, d.rewards,
              ${AVAILABLE_RECEIPT_FOR_DONATION} AS receipt_id,
              d.campaign_id, d.ambassador_id, a.full_name AS ambassador_name,
              c.title AS campaign_title, c.slug AS campaign_slug
       FROM donations d
       JOIN campaigns c ON c.id = d.campaign_id
       LEFT JOIN campaign_ambassadors a ON a.id = d.ambassador_id AND a.campaign_id = d.campaign_id
       WHERE ${listWhereStr}
       ORDER BY ${sortCol} ${sortOrd}, d.id
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...listParams, limit, page * limit]
    ),
    db.query(
      `SELECT COUNT(*)::int AS total FROM donations d WHERE ${listWhereStr}`,
      listParams
    ),
    db.query(
      `SELECT
         COUNT(*) FILTER (WHERE d.status = 'paid')::int    AS paid_count,
         COUNT(DISTINCT COALESCE(NULLIF(d.donor_email, ''), NULLIF(d.donor_phone, '')))
           FILTER (WHERE d.status = 'paid')::int AS identified_donor_count,
         COUNT(*) FILTER (WHERE d.status = 'paid' AND d.amount_ils IS NULL)::int AS unconverted_paid_count,
         COUNT(*) FILTER (WHERE d.status = 'failed')::int  AS failed_count,
         COUNT(*) FILTER (WHERE d.status = 'pending')::int AS pending_count,
         COALESCE(SUM(d.amount_ils) FILTER (WHERE d.status = 'paid'), 0)::float AS total_raised,
         COALESCE(AVG(d.amount_ils) FILTER (WHERE d.status = 'paid'), 0)::float AS avg_amount
       FROM donations d
       WHERE ${summaryWhereStr}`,
      summaryParams
    ),
    db.query(
      `SELECT id::text, title FROM campaigns WHERE entity_id = $1 AND status != 'draft' ORDER BY title ASC`,
      [entityId]
    ),
  ]);

  const listTotal = listTotalRes.rows[0].total;
  const summary = summaryRes.rows[0];
  return {
    donations: listRes.rows,
    kpi: {
      totalRaised:  summary.total_raised,
      paidCount:    summary.paid_count,
      identifiedDonorCount: summary.identified_donor_count,
      unconvertedPaidCount: summary.unconverted_paid_count,
      failedCount:  summary.failed_count,
      pendingCount: summary.pending_count,
      avgAmount:    summary.avg_amount,
      total:        listTotal,
    },
    campaigns: campaignsRes.rows,
    total:     listTotal,
    page,
    limit,
  };
};

/* ─────────────────────────────────────────
   PLATFORM ADMIN DONATIONS BROWSER (2026-09-15)
───────────────────────────────────────── */
// Cross-entity read-only browser for Platform Admin -- see the product
// decision this implements: "תרومות" should primarily let an operator find
// and identify a real donation, not just show engine health. Deliberately
// NOT getEntityDonations reused via a nullable entityId (that function is
// wired to requireEntityOwnership() at the route level -- this is a
// genuinely separate, requireSuperAdmin-gated query) but the same shape/
// conventions: same SORT_COLUMNS, same status/period semantics, same
// {rows,total,page,limit} envelope every other Platform Admin list uses.
//
// All donation records are visible. Only verified paid status contributes
// to paid totals; the provider terminal does not classify a donation.
//
// Privacy: donor_email/donor_phone are deliberately NOT selected here, even
// though getEntityDonations (a different, entity-owner-scoped endpoint)
// does return them for that entity's own manager. A cross-platform browser
// exposing every donor's contact info platform-wide is a materially
// different privacy posture than one entity seeing its own donors -- out of
// scope for this pass; donor_name is enough to identify a case.
exports.getPlatformDonations = async ({ status, entityId, campaignId, period, search, sortBy, sortDir, page = 0, limit = 25 }) => {
  const where  = ['TRUE'];
  const params = [];
  let idx = 1;

  const sortCol = SORT_COLUMNS[sortBy] || 'd.created_at';
  const sortOrd = sortDir === 'asc' ? 'ASC' : 'DESC';

  // Dashboard deep-link only: Israel calendar boundaries, identical to
  // dashboard-read.service. Preserve all existing period options unchanged.
  if (period === 'this_month_israel') {
    where.push(`d.created_at >= (date_trunc('month', NOW() AT TIME ZONE 'Asia/Jerusalem') AT TIME ZONE 'Asia/Jerusalem')`);
    where.push(`d.created_at < ((date_trunc('month', NOW() AT TIME ZONE 'Asia/Jerusalem') + INTERVAL '1 month') AT TIME ZONE 'Asia/Jerusalem')`);
  } else if (period === 'month') {
    where.push(`d.created_at >= date_trunc('month', NOW())`);
  } else if (period === 'last_month') {
    where.push(`d.created_at >= date_trunc('month', NOW() - INTERVAL '1 month')`);
    where.push(`d.created_at <  date_trunc('month', NOW())`);
  } else if (period === 'quarter') {
    where.push(`d.created_at >= NOW() - INTERVAL '3 months'`);
  }

  if (status && status !== 'all') {
    where.push(`d.status = $${idx++}`);
    params.push(status);
  }
  if (entityId) {
    where.push(`d.entity_id = $${idx++}`);
    params.push(entityId);
  }
  if (campaignId) {
    where.push(`d.campaign_id = $${idx++}`);
    params.push(campaignId);
  }
  if (search) {
    where.push(`(d.donor_name ILIKE $${idx} OR c.title ILIKE $${idx} OR e.display_name ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx++;
  }

  const whereStr = where.join(' AND ');

  const [listRes, totalRes] = await Promise.all([
    db.query(
      `SELECT d.id, d.amount::float, d.currency, d.amount_ils::float, d.fx_status, d.donor_name, d.status, d.completed_at, d.created_at,
              d.is_anonymous, d.failure_reason, d.verified_payment_method, d.settlement_channel, d.provider_reference,
              (SELECT json_agg(json_build_object('kind', ev.kind, 'reference', ev.external_reference,
                       'grossMinor', ev.gross_minor, 'feeMinor', ev.fee_minor, 'netMinor', ev.net_minor,
                       'currency', ev.currency) ORDER BY ev.recorded_at)
                 FROM donation_settlement_evidence ev WHERE ev.donation_id=d.id) AS settlement_evidence,
              (SELECT r.id FROM receipts r WHERE r.donation_id=d.id) AS receipt_id,
              (d.recurring_instruction_id IS NOT NULL) AS is_recurring,
              c.id AS campaign_id, c.title AS campaign_title, c.slug AS campaign_slug,
              e.id AS entity_id, e.display_name AS entity_name
       FROM donations d
       JOIN campaigns c ON c.id = d.campaign_id
       JOIN entities  e ON e.id = d.entity_id
       WHERE ${whereStr}
       ORDER BY ${sortCol} ${sortOrd}
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, page * limit]
    ),
    db.query(`SELECT count(*)::int AS total FROM donations d JOIN campaigns c ON c.id = d.campaign_id JOIN entities e ON e.id = d.entity_id WHERE ${whereStr}`, params),
  ]);

  return {
    donations: listRes.rows,
    total: totalRes.rows[0].total,
    page,
    limit,
  };
};

// Just the donation list + aggregate KPIs (donorCount folded into the same
// aggregate scan) — none of getEntityDonations' campaign-dropdown sub-query,
// for callers (like the platform org detail page) that don't render a filter.
exports.getEntityDonationsSummary = async (entityId, { limit = 25, page = 0 } = {}) => {
  const [listRes, aggRes] = await Promise.all([
    db.query(
      `SELECT d.id, d.amount::float, d.currency, d.amount_ils::float, d.fx_status, d.donor_name, d.donor_email, d.donor_phone,
              d.status, d.completed_at, d.created_at, d.is_anonymous, d.failure_reason, d.verified_payment_method,
              c.title AS campaign_title, c.slug AS campaign_slug
       FROM donations d
       JOIN campaigns c ON c.id = d.campaign_id
       WHERE d.entity_id = $1
       ORDER BY d.created_at DESC
       LIMIT $2 OFFSET $3`,
      [entityId, limit, page * limit]
    ),
    db.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE d.status = 'paid')::int    AS paid_count,
         COUNT(*) FILTER (WHERE d.status = 'failed')::int  AS failed_count,
         COUNT(*) FILTER (WHERE d.status = 'pending')::int AS pending_count,
         COALESCE(SUM(d.amount_ils) FILTER (WHERE d.status = 'paid'), 0)::float AS total_raised,
         COALESCE(AVG(d.amount_ils) FILTER (WHERE d.status = 'paid'), 0)::float AS avg_amount,
         COUNT(DISTINCT COALESCE(NULLIF(d.donor_email, ''), NULLIF(d.donor_phone, ''), d.donor_name))
           FILTER (WHERE d.status = 'paid')::int AS donor_count
       FROM donations d
       WHERE d.entity_id = $1`,
      [entityId]
    ),
  ]);

  const agg = aggRes.rows[0];
  return {
    donations: listRes.rows,
    kpi: {
      totalRaised:  agg.total_raised,
      paidCount:    agg.paid_count,
      failedCount:  agg.failed_count,
      pendingCount: agg.pending_count,
      avgAmount:    agg.avg_amount,
      total:        agg.total,
    },
    donorCount: agg.donor_count,
  };
};

/* ─────────────────────────────────────────
   ENTITY DONORS PAGE (authenticated)
   — donations grouped by donor identity
───────────────────────────────────────── */
const DONOR_SORT_COLUMNS = {
  name:  'display_name',
  total: 'total_donated',
  count: 'donation_count',
  last:  'last_donation_at',
};

exports.getEntityDonors = async (entityId, { campaignId, search, sortBy, sortDir, page = 0, limit = 25, ambassadorName, keepUnidentifiedSeparate }) => {
  const fallbackKey = keepUnidentifiedSeparate ? "('transaction:' || d.id::text)" : 'd.donor_name';
  const donorKey = `COALESCE(NULLIF(d.donor_email, ''), NULLIF(d.donor_phone, ''), ${fallbackKey})`;
  const where  = ['d.entity_id = $1', `d.status = 'paid'`];
  const params = [entityId];
  let idx = 2;

  if (campaignId) {
    where.push(`d.campaign_id = $${idx++}`);
    params.push(campaignId);
  }

  if (search) {
    where.push(`(d.donor_name ILIKE $${idx} OR d.donor_email ILIKE $${idx} OR d.donor_phone ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx++;
  }

  if (ambassadorName?.trim()) {
    where.push(`EXISTS (
      SELECT 1 FROM campaign_ambassadors a
      WHERE a.id = d.ambassador_id AND a.campaign_id = d.campaign_id AND a.full_name ILIKE $${idx++}
    )`);
    params.push(`%${ambassadorName.trim()}%`);
  }

  const whereStr = where.join(' AND ');
  const sortCol   = DONOR_SORT_COLUMNS[sortBy] || 'total_donated';
  const sortOrd   = sortDir === 'asc' ? 'ASC' : 'DESC';

  const [listRes, kpiRes] = await Promise.all([
    db.query(
      `WITH base AS (
         SELECT
           ${donorKey} AS donor_key,
           d.donor_name, d.donor_email, d.donor_phone, d.amount_ils AS amount, d.completed_at,
           d.campaign_id, d.is_anonymous, a.full_name AS ambassador_name
         FROM donations d
         LEFT JOIN campaign_ambassadors a ON a.id = d.ambassador_id AND a.campaign_id = d.campaign_id
         WHERE ${whereStr}
       )
       SELECT
         donor_key,
         MAX(donor_email) AS email,
         MAX(donor_phone) AS phone,
         COALESCE(MAX(CASE WHEN NOT is_anonymous THEN donor_name END), 'תורם/ת אנונימי/ת') AS display_name,
         BOOL_OR(is_anonymous)                AS has_anonymous,
         SUM(amount)::float                   AS total_donated,
         COUNT(*)::int                        AS donation_count,
         MIN(completed_at)                    AS first_donation_at,
         MAX(completed_at)                    AS last_donation_at,
         COUNT(DISTINCT campaign_id)::int     AS campaigns_count,
         STRING_AGG(DISTINCT ambassador_name, ', ' ORDER BY ambassador_name) AS ambassador_names
       FROM base
       GROUP BY donor_key
       ORDER BY ${sortCol} ${sortOrd}, donor_key
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, page * limit]
    ),
    db.query(
      `SELECT
         COUNT(DISTINCT ${donorKey})::int AS donor_count,
         COALESCE(SUM(d.amount_ils), 0)::float AS total_raised
       FROM donations d
       WHERE ${whereStr}`,
      params
    ),
  ]);

  const kpi        = kpiRes.rows[0];
  const donorCount = kpi.donor_count;

  return {
    donors: listRes.rows,
    kpi: {
      donorCount,
      totalRaised: kpi.total_raised,
      avgPerDonor: donorCount > 0 ? kpi.total_raised / donorCount : 0,
    },
    total: donorCount,
    page,
    limit,
  };
};

/* ─────────────────────────────────────────
   MANUAL DONATION ENTRY (authenticated, entity manager)
   — logs an offline donation (bank transfer/check/cash/other) directly as
   paid, bypassing Cardcom. Mirrors the campaign-totals update + receipt/
   donor-linking side effects of the real payment flow (handleReturn above)
   so a manual entry behaves identically to an online one everywhere else
   in the app.
───────────────────────────────────────── */
const MANUAL_DONATION_SOURCES = ['bank_transfer', 'check', 'cash', 'other'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A retry of the same submission intent must come back to exactly the
// donation that intent already created — never a second one. Only
// campaignId/amount/source are compared: those are the financial payload an
// idempotency key is supposed to identify (F4.1 audit, 2026-08-23); donor
// contact fields are operational metadata, not part of "what was paid for".
// A mismatch means the SAME key was reused for a DIFFERENT financial
// intent — that must fail loudly, not be silently treated as "already
// done", or a client bug could silently attribute one donor's money to
// another campaign/amount.
function assertIdempotentMatch(existingRow, { campaignId, amt, source }) {
  const matches = existingRow.campaign_id === campaignId
    && Number(existingRow.amount) === amt
    && existingRow.source === source;
  if (!matches) {
    const err = new Error('Idempotency key already used with a different campaign/amount/source');
    err.status = 409;
    err.code = 'IDEMPOTENCY_KEY_MISMATCH';
    throw err;
  }
  return { donationId: existingRow.id, idempotent: true };
}

exports.createManualDonation = async (entityId, { campaignId, amount, source, supportersCount, donorName, donorEmail, donorPhone, note, clientSubmissionKey }, enteredByUserId) => {
  if (!campaignId) throw new Error('חסר מזהה קמפיין');
  const amt = Number(amount);
  if (!amt || amt <= 0) throw new Error('סכום לא תקין');
  if (!MANUAL_DONATION_SOURCES.includes(source)) throw new Error('מקור תרומה לא תקין');
  const count = Math.max(1, parseInt(supportersCount, 10) || 1);

  // Optional — omitting it reproduces the exact pre-F4.1 behavior (no
  // idempotency protection), so any caller that hasn't adopted the new
  // frontend field yet is unaffected. Format-validated here for a clean
  // 400 instead of a raw DB type-cast error; the UUID column itself is the
  // real backstop.
  const key = clientSubmissionKey || null;
  if (key && !UUID_RE.test(key)) throw new Error('מזהה בקשה לא תקין');

  // requireEntityOwnership already confirmed the acting user manages
  // entityId — this closes the gap where campaignId in the body could
  // belong to a DIFFERENT entity.
  await require('../campaigns/fundraising-access').requireManualCollection(db, entityId, campaignId);

  // Fast path — a sequential retry of an already-committed intent. Not
  // sufficient alone for correctness (a concurrent request could still race
  // past this SELECT before either commits) — the UNIQUE constraint caught
  // below is the actual guarantee; this just avoids opening a transaction
  // for the common case.
  if (key) {
    const existing = await db.query(
      `SELECT id, campaign_id, amount, source FROM donations WHERE entity_id=$1 AND client_submission_key=$2`,
      [entityId, key]
    );
    if (existing.rows[0]) return assertIdempotentMatch(existing.rows[0], { campaignId, amt, source });
  }

  // Same atomicity as markDonationPaid: donation insert, campaign
  // aggregate, and receipt are one transaction; email queued only after
  // COMMIT.
  let receipt = null;
  let donationId;
  try {
    donationId = await withTransaction(async (client) => {
      const donationRes = await client.query(
        `INSERT INTO donations (
           campaign_id, entity_id, amount, donor_name, donor_email, donor_phone, is_anonymous,
           rewards, status, source, supporters_count, entered_by, note,
           completed_at, client_submission_key
         ) VALUES ($1,$2,$3,$4,$5,$6,false,'[]','paid',$7,$8,$9,$10,NOW(),$11)
         RETURNING id`,
        [campaignId, entityId, amt, donorName || null, donorEmail || null, donorPhone || null, source, count, enteredByUserId, note || null, key]
      );
      const id = donationRes.rows[0].id;

      await client.query(
        `UPDATE campaigns
         SET current_amount   = current_amount   + $1,
             supporters_count = supporters_count + $2,
             updated_at = NOW()
         WHERE id = $3`,
        [amt, count, campaignId]
      );

      receipt = await finalizePaidDonation(id, client);
      return id;
    });
  } catch (err) {
    // Real concurrency case: two requests carrying the same key raced past
    // the fast-path SELECT above; one committed first, this one hit the
    // UNIQUE constraint (23505) instead. Only treat THIS specific
    // constraint as an idempotency race — any other unique violation is a
    // genuine error and must propagate.
    if (key && err.code === '23505' && err.constraint === 'uq_donations_entity_client_submission_key') {
      const existing = await db.query(
        `SELECT id, campaign_id, amount, source FROM donations WHERE entity_id=$1 AND client_submission_key=$2`,
        [entityId, key]
      );
      if (existing.rows[0]) return assertIdempotentMatch(existing.rows[0], { campaignId, amt, source });
    }
    throw err;
  }

  require('../dashboard/dashboard.service').invalidateDashboard(entityId);
  await queueReceiptEmail(receipt, donationId);

  return { donationId };
};

function round2(n) { return Math.round(n * 100) / 100; }

// The representative-rate snapshot for a payment in `currency` at `instant`
// (null for ILS). Never throws: when no rate can be resolved the donation is
// recorded with fx_status 'pending' and a finding, and resolvePendingFx
// completes it later -- a payment the provider confirmed is never rejected
// because a rate source is down.
async function fxSnapshotFor(currency, instant, { subjectId = null } = {}) {
  if (!currency || currency === currencyConfig.DEFAULT_CURRENCY) return null;
  try {
    const r = await exchangeRates.rateAt(currency, instant);
    return { status: 'resolved', forDate: r.forDate, rate: r.rate, source: r.source, rateDate: r.rateDate };
  } catch (err) {
    console.error('[donations] exchange rate pending:', currency, err.reason || err.code || err.message);
    try {
      await require('../../jobs/reconciliation-findings').recordFinding(db, {
        jobName: 'donation_fx_snapshot', findingType: 'fx_rate_pending', severity: 'warning',
        subjectType: 'donation', subjectId, details: { currency, reason: err.reason || err.code || 'unknown' },
      });
    } catch (_) { /* the finding is visibility only */ }
    return { status: 'pending' };
  }
}
exports.fxSnapshotFor = fxSnapshotFor;

function fxColumns(fx) {
  if (!fx || fx.status !== 'resolved') return ['pending', null, null, null];
  return ['resolved', fx.rate, fx.source, fx.rateDate];
}

// Completes paid USD/EUR donations still waiting for a representative rate:
// the rate for each payment's own Israel date (the same rule as at payment
// time, so a late resolution gives the same rate), then campaign progress.
// Safe to re-run: a donation is resolved once (WHERE fx_status='pending').
async function resolvePendingFx({ limit = 100 } = {}) {
  const { rows } = await db.query(
    `SELECT id, currency, completed_at FROM donations
     WHERE status = 'paid' AND fx_status = 'pending' ORDER BY completed_at LIMIT $1`,
    [limit]
  );
  let resolved = 0, stillPending = 0;
  for (const row of rows) {
    let rate;
    try { rate = await exchangeRates.rateAt(row.currency, row.completed_at); }
    catch (_) { stillPending++; continue; }
    const done = await withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE donations SET fx_status='resolved', fx_rate=$2, fx_rate_source=$3, fx_rate_date=$4, updated_at=NOW()
         WHERE id=$1 AND status='paid' AND fx_status='pending'
         RETURNING amount_ils, campaign_id, entity_id`,
        [row.id, rate.rate, rate.source, rate.rateDate]
      );
      const updated = res.rows[0];
      if (!updated) return null;
      await client.query(
        `UPDATE campaigns SET current_amount = current_amount + $1, updated_at = NOW() WHERE id = $2`,
        [updated.amount_ils, updated.campaign_id]
      );
      return updated;
    });
    if (done) {
      resolved++;
      if (done.entity_id) require('../dashboard/dashboard.service').invalidateDashboard(done.entity_id);
    }
  }
  return { checked: rows.length, resolved, stillPending };
}
exports.resolvePendingFx = resolvePendingFx;

