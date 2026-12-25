'use strict';
// A browser cancellation and an incomplete LP are both inconclusive on their own.
// CardCom's language-specific TimeOut is 5..1440 minutes. Never infer its default.
const MAX_MINUTES = 1440;
const terminalWindows = require('./cardcom/confirmed-lp-timeouts.json');

// Only the value confirmed for the actual LP language and creation window is
// evidence of terminal configuration. The documented ceiling is not a setting.
function confirmedMinutes(ref, language, createdAt, config = process.env.CARDCOM_CONFIRMED_LP_TIMEOUTS) {
  if (!createdAt || !ref || !['he','en'].includes(language)) return null;
  const created = new Date(createdAt).getTime();
  // Apply the versioned terminal setting only to attempts created from its
  // effective instant. An earlier attempt retains its previous lookup policy.
  const setting = terminalWindows[ref]?.[language];
  if (setting && created >= Date.parse(setting.since)) {
    return Number.isInteger(setting.minutes) && setting.minutes >= 5 &&
      setting.minutes <= MAX_MINUTES ? setting.minutes : null;
  }
  if (!config) return null;
  try {
    const entry = JSON.parse(config)?.[ref];
    const window = entry?.[language] ?? (language === 'he' ? entry : null);
    if (Number.isInteger(window?.minutes) && window.minutes >= 5 && window.minutes <= MAX_MINUTES &&
        created >= Date.parse(window.since) && created <= Date.parse(window.through)) return window.minutes;
  } catch { /* Unconfirmed. Never substitute a presumed terminal default. */ }
  return null;
}

// Use the exact v11 Language passed to Create, not the donor's UI locale.
// The API does not return a creation timestamp. Record local request time as such.
function profileTiming(ref, language, requestedAt, config) {
  if (!['he','en'].includes(language) || !(requestedAt instanceof Date) ||
      !Number.isFinite(requestedAt.getTime())) throw new Error('Invalid checkout timing');
  return Object.freeze({
    requestedAt:requestedAt.toISOString(), language,
    timeoutMinutes:confirmedMinutes(ref,language,requestedAt,config)
  });
}

// Persist before the outbound request. A second writer must never overwrite
// a previous snapshot or open another provider page for the same donation.
async function recordProfileTiming(db, id, ref, language) {
  const timing = profileTiming(ref, language, new Date());
  const saved = await db.query(
    `UPDATE donations SET lp_requested_at=$3,lp_page_language=$4,lp_timeout_minutes=$5
      WHERE id=$1 AND payment_terminal_ref=$2 AND status='pending'
        AND low_profile_id IS NULL AND lp_requested_at IS NULL
        AND provider_reference IS NULL AND completed_at IS NULL
      RETURNING id`,
    [id, ref, timing.requestedAt, timing.language, timing.timeoutMinutes]);
  if (saved.rows.length !== 1) throw new Error('Checkout timing reservation unavailable');
}

// Redacted, internal diagnostics only. A failed sub-attempt is not a final LP result.
function pendingDiagnostic(result) {
  if (![5117,5118,5119].includes(result?.ResponseCode)) return null;
  const reason = result.PendingReason;
  return {
    pendingCode: result.ResponseCode,
    hasReason: reason != null,
    lastFailureCode: Number.isSafeInteger(reason?.ResponseCode) ? reason.ResponseCode : null,
    hasAttemptReference: /^[1-9][0-9]*$/.test(String(reason?.TranzactionId))
  };
}

function unencumbered(row) {
  return row?.status === 'pending' && !!row.low_profile_id && !!row.payment_terminal_ref &&
    !row.provider_reference && !row.completed_at && !row.held && !row.settled &&
    ((row.expected_operation === 'ChargeOnly' && !row.recurring_instruction_id) ||
     (row.expected_operation === 'ChargeAndCreateToken' && !!row.signup_pending));
}

function matches(row, result, terminal) {
  return !!result && !!row.id && result.ReturnValue === row.id &&
    !!row.low_profile_id && result.LowProfileId === row.low_profile_id &&
    String(result.TerminalNumber) === String(terminal) && result.Operation === row.expected_operation;
}

function incomplete(row, result, terminal) {
  return matches(row,result,terminal) && result.ResponseCode === 5119 &&
    [undefined, null, 0, '0'].includes(result.TranzactionId) && !result.TranzactionInfo &&
    !result.TokenInfo && !result.SuspendedInfo && !result.DocumentInfo &&
    result.PendingReason == null && !result.ExternalPaymentVector;
}

// Only the obsolete bit spelling mismatch can be re-evaluated. Never clear
// another reconciliation hold, or accept a checkout selection as payment proof.
const bitMismatch = `job_name='payment_verification_gate' AND finding_type='gate_v1_mismatch'
  AND (details->'reasons')::jsonb='["unverified_payment_vector","method_not_permitted_for_attempt"]'::jsonb`;
const lookup = `SELECT d.id,d.campaign_id,d.status,d.payment_terminal_ref,d.expected_operation,
  d.created_at,d.lp_requested_at,d.lp_page_language,d.lp_timeout_minutes,d.completed_at,d.low_profile_id,d.provider_reference,d.recurring_instruction_id,
  EXTRACT(EPOCH FROM now()-COALESCE(d.lp_requested_at,d.created_at)) AS age_seconds,
  EXISTS(SELECT 1 FROM reconciliation_findings WHERE subject_type='donation' AND subject_id=d.id AND resolved_at IS NULL) AS held,
  NOT EXISTS(SELECT 1 FROM reconciliation_findings WHERE subject_type='donation' AND subject_id=d.id
    AND resolved_at IS NULL AND (${bitMismatch}) IS NOT TRUE) AS no_other_hold,
  EXISTS(SELECT 1 FROM receipts WHERE donation_id=d.id) OR
  EXISTS(SELECT 1 FROM donation_settlement_evidence WHERE donation_id=d.id) AS settled,
  EXISTS(SELECT 1 FROM recurring_instructions WHERE id=d.recurring_instruction_id
    AND status='pending_payment' AND cardcom_recurring_id IS NULL) AS signup_pending
  FROM donations d WHERE d.id=$1 AND d.campaign_id=$2`;
// Expiry may suppress a return link. It cannot prove the absence of a late capture.
function canReturn(row, fresh) {
  // Never resolve an old or unknown attempt using today's terminal settings.
  const minutes = row.lp_timeout_minutes ?? MAX_MINUTES;
  const age = Number(fresh?.age_seconds);
  return unencumbered(row) && unencumbered(fresh) && row.low_profile_id === fresh.low_profile_id &&
    row.payment_terminal_ref === fresh.payment_terminal_ref && row.expected_operation === fresh.expected_operation &&
    Number.isFinite(age) && age >= 0 && age < minutes * 60;
}

// Coalesce simultaneous reads only. A subsequent retry always gets a fresh result.
const checking = new Map();
async function recheck(id, campaignId) {
  const key = campaignId + ':' + id;
  if (checking.has(key)) return checking.get(key);
  if (checking.size >= 64) throw new Error('Checkout verification busy');
  const request = verify(id, campaignId).finally(() => checking.delete(key));
  checking.set(key, request);
  return request;
}
async function verify(id, campaignId) {
  const db = require('../../db/db');
  const read = async () => (await db.query(lookup,[id,campaignId])).rows[0];
  const row = await read();
  if (!row) return null;
  const view = r => ({id, campaign_id:campaignId, status:r.status});
  if (row.status !== 'pending' || !row.low_profile_id || !row.payment_terminal_ref) return view(row);
  const credentials = await require('../donations/donations.service').resolveCardcomCredentials(id);
  if (require('./payment-methods').terminalRef(credentials.terminalNumber) !== row.payment_terminal_ref) return view(row);
  const provider = require('./donation-provider').getDonationProvider();
  const result = await provider.getLpResult({...credentials,lowProfileId:row.low_profile_id});
  const diagnostic = matches(row,result,credentials.terminalNumber) && pendingDiagnostic(result);
  if (diagnostic?.hasReason) console.info('[checkout] CardCom pending attempt', diagnostic);
  let original;
  if (row.held && row.no_other_hold && result?.ResponseCode === 0 &&
      result.ExternalPaymentVector === 'CardcomBit' && matches(row,result,credentials.terminalNumber)) {
    original = (await db.query(`SELECT raw_payload FROM cardcom_webhook_events
      WHERE raw_payload->>'ReturnValue'=$1 AND raw_payload->>'LowProfileId'=$2
      AND raw_payload->>'TranzactionId'=$3 AND processed_at IS NOT NULL AND error IS NULL LIMIT 1`,
      [id,row.low_profile_id,String(result.TranzactionId)])).rows[0]?.raw_payload;
  }
  if (result?.ResponseCode === 0 && (!row.held || original) && !row.settled && !row.provider_reference && !row.completed_at) {
    // Same recovery path as the stale donation job. Re-fetch and run every
    // verification gate before accepting a result, including recurring signup.
    const outcome = await require('./handlers/payment.handler').handle(original || {ReturnValue:id, LowProfileId:row.low_profile_id});
    if (original && ['paid','already_paid'].includes(outcome.outcome)) {
      await db.query(`UPDATE reconciliation_findings SET resolved_at=NOW(),resolved_by='system'
        WHERE subject_type='donation' AND subject_id=$1 AND resolved_at IS NULL AND ${bitMismatch}
        AND EXISTS(SELECT 1 FROM donations WHERE id=$1 AND status='paid' AND verified_payment_method='bit'
          AND provider_reference=$2)`,[id,String(result.TranzactionId)]);
    }
  } else if (incomplete(row,result,credentials.terminalNumber)) {
    const fresh = await read();
    return {...view(fresh), canReturn:canReturn(row, fresh)};
  }
  return view(await read());
}
module.exports = {recordProfileTiming, recheck, profileTiming, confirmedMinutes, pendingDiagnostic, unencumbered, canReturn, incomplete, matches, lookup};
