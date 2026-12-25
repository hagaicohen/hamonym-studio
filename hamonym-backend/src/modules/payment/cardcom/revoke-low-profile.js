'use strict';

// No route, job, environment flag or caller enables this operation. Any activation
// requires a separate reviewed change after CardCom confirms wallet finality.
const REVOCATION_APPROVED = false;
const endpoint = 'https://secure.cardcom.solutions/Interface/RevokeLowProfileDeal.aspx';
const {lookup, unencumbered, incomplete, matches, pendingDiagnostic} = require('../checkout-retry');

function revokeParams({terminalNumber, apiName, lowProfileId}) {
  if (!/^[1-9][0-9]*$/.test(String(terminalNumber)) || typeof apiName !== 'string' || !apiName.trim() ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(lowProfileId)) {
    throw new Error('Invalid CardCom revocation parameters');
  }
  return new URLSearchParams({terminalnumber:String(terminalNumber), username:apiName, LPDCode:lowProfileId});
}

// Never interpret an HTTP acknowledgement as cancellation or authorization to retry.
function responseCode(body) {
  if (typeof body !== 'string') return null;
  const fields = [...new URLSearchParams(body.trim())].filter(([key]) => /^responsecode$/i.test(key));
  return fields.length === 1 && /^\d{1,9}$/.test(fields[0][1]) ? Number(fields[0][1]) : null;
}

async function revokeOpenProfile(donationId, campaignId) {
  if (!REVOCATION_APPROVED) throw new Error('CardCom revocation disabled');
  const db = require('../../../db/db');
  const read = async () => (await db.query(lookup,[donationId,campaignId])).rows[0];
  const row = await read();
  if (!unencumbered(row)) throw new Error('Checkout not eligible for revocation');
  const credentials = await require('../../donations/donations.service').resolveCardcomCredentials(donationId);
  if (require('../payment-methods').terminalRef(credentials.terminalNumber) !== row.payment_terminal_ref)
    throw new Error('Terminal mismatch');
  const provider = require('../donation-provider').getDonationProvider();
  if (provider.name !== 'cardcom') throw new Error('Unexpected provider');
  const args = {...credentials,lowProfileId:row.low_profile_id};
  const params = revokeParams(args);
  const inspect = async () => {
    try { return await provider.getLpResult(args); }
    catch { return null; }
  };
  const before = await inspect();
  const current = await read();
  if (!unencumbered(current) || current.payment_terminal_ref !== row.payment_terminal_ref ||
      current.low_profile_id !== row.low_profile_id || !incomplete(current,before,credentials.terminalNumber)) {
    return {state:'held',before:pendingDiagnostic(before),canRetry:false};
  }

  let acknowledgement = null;
  try {
    // Name To Value, as documented in CardCom KB 543. No password in the URL.
    const response = await require('axios').get(endpoint, {
      params, maxRedirects:0, timeout:15000, responseType:'text', maxContentLength:16384,
      headers:{'Cache-Control':'no-store'}
    });
    acknowledgement = responseCode(response.data);
  } catch { /* Ambiguous result. Never retry the command or log a credential-bearing URL. */ }
  // Also check after timeout, malformed replies or network errors. Never mark a
  // donation paid or failed here. Existing verified settlement stays authoritative.
  const after = await inspect();
  const latest = await read();
  const matched = matches(row, after, credentials.terminalNumber);
  return {
    state:latest?.status === 'paid' ? 'paid' : 'held',
    acknowledgement, before:pendingDiagnostic(before),
    after:matched ? pendingDiagnostic(after) : null,
    resultCode:matched && Number.isSafeInteger(after.ResponseCode) ? after.ResponseCode : null,
    requiresReconciliation:true, canRetry:false
  };
}

module.exports = {revokeOpenProfile, revokeParams, responseCode};
