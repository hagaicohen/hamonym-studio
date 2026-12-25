'use strict';
// A browser cancellation and an incomplete LP are both inconclusive on their own.
// CardCom's language-specific TimeOut is 5..1440 minutes. Never infer its default.
// Allow for the gap between inserting the donation and creating the provider page.
const GRACE_MINUTES = 5;
const MAX_MINUTES = 1440;
function timeoutMinutes(row, config = process.env.CARDCOM_CONFIRMED_LP_TIMEOUTS) {
  if (!config || row.donor_language === 'en') return MAX_MINUTES;
  try {
    const t = JSON.parse(config)?.[row.payment_terminal_ref];
    const created = Date.parse(row.created_at);
    if (Number.isInteger(t?.minutes) && t.minutes >= 5 && t.minutes <= MAX_MINUTES &&
        created >= Date.parse(t.since) && created <= Date.parse(t.through)) return t.minutes;
  } catch { /* No reliable confirmation for this attempt. */ }
  return MAX_MINUTES;
}

function expired(row, minutes) {
  return row.status === 'pending' && row.low_profile_id && row.payment_terminal_ref &&
    !row.provider_reference && !row.completed_at && !row.held && !row.settled &&
    Number(row.age_seconds) >= (minutes + GRACE_MINUTES) * 60 &&
    ((row.expected_operation === 'ChargeOnly' && !row.recurring_instruction_id) ||
     (row.expected_operation === 'ChargeAndCreateToken' && row.signup_pending));
}

function incomplete(row, result, terminal) {
  return result?.ResponseCode === 5119 &&
    !!row.id && result.ReturnValue === row.id &&
    !!row.low_profile_id && result.LowProfileId === row.low_profile_id &&
    String(result.TerminalNumber) === String(terminal) && result.Operation === row.expected_operation &&
    [undefined, null, 0, '0'].includes(result.TranzactionId) && !result.TranzactionInfo &&
    !result.TokenInfo && !result.SuspendedInfo && !result.DocumentInfo &&
    !result.PendingReason && !result.ExternalPaymentVector;
}

const lookup = `SELECT d.id,d.campaign_id,d.status,d.payment_terminal_ref,d.expected_operation,
  d.created_at,d.donor_language,d.completed_at,d.low_profile_id,d.provider_reference,d.recurring_instruction_id,
  EXTRACT(EPOCH FROM now()-d.created_at) AS age_seconds,
  EXISTS(SELECT 1 FROM reconciliation_findings WHERE subject_type='donation' AND subject_id=d.id AND resolved_at IS NULL) AS held,
  EXISTS(SELECT 1 FROM receipts WHERE donation_id=d.id) OR
  EXISTS(SELECT 1 FROM donation_settlement_evidence WHERE donation_id=d.id) AS settled,
  EXISTS(SELECT 1 FROM recurring_instructions WHERE id=d.recurring_instruction_id
    AND status='pending_payment' AND cardcom_recurring_id IS NULL) AS signup_pending
  FROM donations d WHERE d.id=$1 AND d.campaign_id=$2`;
const release = `UPDATE donations d SET status='failed', failure_reason='checkout_expired_unpaid', updated_at=NOW()
  WHERE id=$1 AND campaign_id=$2 AND status='pending' AND low_profile_id=$3
    AND payment_terminal_ref=$4 AND provider_reference IS NULL AND completed_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM reconciliation_findings WHERE subject_type='donation' AND subject_id=d.id AND resolved_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM receipts WHERE donation_id=d.id)
    AND NOT EXISTS(SELECT 1 FROM donation_settlement_evidence WHERE donation_id=d.id)
    AND (recurring_instruction_id IS NULL OR EXISTS(SELECT 1 FROM recurring_instructions
      WHERE id=d.recurring_instruction_id AND status='pending_payment' AND cardcom_recurring_id IS NULL))
  RETURNING id, campaign_id, status`;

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
  if (result?.ResponseCode === 0 && !row.held && !row.settled && !row.provider_reference && !row.completed_at) {
    // Same recovery path as the stale donation job. Re-fetch and run every
    // verification gate before accepting a result, including recurring signup.
    await require('./handlers/payment.handler').handle({ReturnValue:id, LowProfileId:row.low_profile_id});
  } else if (incomplete(row,result,credentials.terminalNumber)) {
    const minutes = timeoutMinutes(row);
    if (!expired(row,minutes)) {
      const fresh = await read();
      return {...view(fresh), canReturn: Boolean(fresh.status === 'pending' &&
        fresh.low_profile_id === row.low_profile_id && !fresh.held && !fresh.settled &&
        !fresh.provider_reference && !fresh.completed_at && Number(fresh.age_seconds) < minutes * 60)};
    }
    const updated=await db.query(release,[id,campaignId,row.low_profile_id,row.payment_terminal_ref]);
    if (updated.rows.length) return view(updated.rows[0]);
  }
  return view(await read());
}
module.exports = {recheck, timeoutMinutes, expired, incomplete, lookup, release};
