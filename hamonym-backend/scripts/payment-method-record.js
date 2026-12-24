'use strict';
// Restricted operator tool. No HTTP route, provider requests, or financial postings.
// One reviewed record on stdin; never read credentials from a campaign or from input.
const {terminalRef, released} = require('../src/modules/payment/payment-methods');
function check(ok) { if (!ok) throw new Error('Evidence rejected'); }
function reference(s) { return typeof s === 'string' && /^[a-zA-Z0-9_.:/-]{1,128}$/.test(s); }

async function configure(client, record) {
  const {entityId, method, currencies, validUntil, maxMinor, terminalNumber, evidenceRef} = record;
  check(released(method, 'live') && reference(evidenceRef));
  const {rows:[entity]} = await client.query(
    `SELECT cardcom_terminal_number, cardcom_is_production, cardcom_connection_status,
            status, is_hidden FROM entities WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`, [entityId]);
  check(entity && typeof terminalNumber === 'string' && /^\d+$/.test(terminalNumber) &&
    String(entity.cardcom_terminal_number).trim() === terminalNumber);
  const ref = terminalRef(terminalNumber, 'live');
  if (record.action === 'disable') {
    const result = await client.query(
      `UPDATE entity_payment_methods SET enabled_by_manager=false
       WHERE entity_id=$1 AND terminal_ref=$2 AND environment='live' AND method=$3`,[entityId,ref,method]);
    check(result.rowCount === 1);
    return;
  }
  if (record.action === 'activateBit' || record.action === 'activate') {
    check(record.action !== 'activateBit' || method === 'bit');
    check(method !== 'paypal' || (record.paypalRecipientVerified === true &&
      record.paypalReconciliationVerified === true && record.paypalRefundVerified === true));
    check(entity.status === 'active' && !entity.is_hidden &&
      entity.cardcom_is_production && entity.cardcom_connection_status === 'success' &&
      record.managerApproved === true && (record.action === 'activateBit'
        ? record.bitActivationConfirmed === true : record.activationConfirmed === true));
    // Activation must never overwrite a verified record or invent transaction evidence.
    await client.query(
      `INSERT INTO entity_payment_methods(entity_id,terminal_ref,environment,method,currencies,max_minor,
        enabled_by_manager,verification_ref,verified_at,valid_until)
       VALUES ($1,$2,'live',$4,ARRAY['ILS'],CASE WHEN $4='bit' THEN 500000 END,true,$3,NULL,NULL)`,
      [entityId,ref,'activation:' + method + ':' + evidenceRef,method]);
    return;
  }
  check(entity.status === 'active' && !entity.is_hidden && entity.cardcom_is_production &&
    entity.cardcom_connection_status === 'success' && record.managerApproved === true &&
    record.terminalVerified === true && record.recurringCardOnlyConfirmed === true);
  check(method !== 'paypal' || (record.paypalRecipientVerified === true &&
    record.paypalReconciliationVerified === true && record.paypalRefundVerified === true));
  check(Array.isArray(currencies) && currencies.length &&
    currencies.every(code => ['ILS','EUR','USD'].includes(code) && (method !== 'bit' || code === 'ILS')));
  check(maxMinor == null || (Number.isSafeInteger(maxMinor) && maxMinor > 0));
  check(Date.parse(validUntil) > Date.now());
  await client.query(
    `INSERT INTO entity_payment_methods(entity_id,terminal_ref,environment,method,currencies,max_minor,
       enabled_by_manager,verification_ref,verified_at,valid_until)
     VALUES ($1,$2,'live',$3,$4,$5,true,$6,now(),$7)
     ON CONFLICT(entity_id,terminal_ref,environment,method) DO UPDATE
     SET currencies=EXCLUDED.currencies,max_minor=EXCLUDED.max_minor,enabled_by_manager=true,
         verification_ref=EXCLUDED.verification_ref,verified_at=now(),valid_until=EXCLUDED.valid_until`,
    [entityId,ref,method,currencies,maxMinor??null,evidenceRef,validUntil]);
}

async function reconcile(client, record) {
  const {donationId,entityId,channel,externalReference,providerReference,action,currency,
         grossMinor,feeMinor,netMinor,evidenceRef} = record;
  check(reference(externalReference) && reference(evidenceRef) && reference(providerReference) &&
    [grossMinor,feeMinor,netMinor].every(Number.isSafeInteger) &&
    grossMinor > 0 && grossMinor-feeMinor===netMinor && record.statementVerified === true);
  const {rows:[d]} = await client.query(
    `SELECT settlement_channel, verified_payment_method, provider_reference, currency,
       round(amount*100)::bigint AS minor FROM donations
     WHERE id=$1 AND entity_id=$2 AND status='paid' FOR UPDATE`, [donationId,entityId]);
  check(d && d.provider_reference === providerReference && channel === d.settlement_channel &&
    (channel==='paypal') === (d.verified_payment_method==='paypal') && d.currency===currency);
  if (action === 'capture') {
    check(grossMinor === Number(d.minor) && feeMinor >= 0 && netMinor >= 0);
  } else {
    check(action==='refund');
    const {rows:[total]}=await client.query(
      `SELECT count(*) FILTER(WHERE kind='capture') AS captures,
              coalesce(sum(gross_minor) FILTER(WHERE kind='refund'),0) AS refunds
       FROM donation_settlement_evidence WHERE donation_id=$1`,[donationId]);
    check(Number(total.captures)===1 && Number(total.refunds)+grossMinor<=Number(d.minor));
  }
  await client.query(
    `INSERT INTO donation_settlement_evidence(donation_id,channel,kind,external_reference,currency,
       gross_minor,fee_minor,net_minor,evidence_ref) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [donationId,channel,action,externalReference,currency,grossMinor,feeMinor,netMinor,evidenceRef]);
}

async function apply(client, record) {
  await client.query('BEGIN');
  try {
    if (['enable','disable','activateBit','activate'].includes(record.action)) await configure(client, record);
    else if (record.action==='capture' || record.action==='refund') await reconcile(client,record);
    else check(false);
    await client.query('COMMIT');
  } catch(error) { await client.query('ROLLBACK'); throw error; }
}
module.exports = {apply};
if (require.main===module) {
  (async () => {
    check(process.argv[2]==='--apply-reviewed-record' && process.env.HAMONYM_ENV==='production' &&
          process.env.HAMONYM_CARDCOM_MODE==='live');
    const record=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
    const pool=require('../src/db/db');
    try {
      const client=await pool.connect();
      try {await apply(client,record);} finally {client.release();}
    } finally {await pool.end();}
    console.log('Reviewed record stored');
  })().catch(()=>{console.error('Payment evidence not applied. Check authorization, evidence and existing records.');process.exitCode=1;});
}
