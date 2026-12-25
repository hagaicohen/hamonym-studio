'use strict';

// Match across browsers and methods. Contact matching is only a collision
// guard for guests, never authorization to retrieve another checkout.
const collision = `SELECT id, status, checkout_user_id FROM donations
 WHERE campaign_id=$1 AND expected_operation=$2 AND
   (checkout_user_id=$3 OR (lower(trim(donor_email))=$4 AND $4<>'' AND
     regexp_replace(donor_phone,'[^0-9]','','g')=$5 AND $5<>''))
 AND (status='pending' OR (status='paid' AND completed_at >= now()-interval '5 minutes'
      AND amount=$6 AND currency=$7 AND ambassador_id IS NOT DISTINCT FROM $8))
 ORDER BY (status='paid') DESC, created_at DESC LIMIT 1`;

function conflict(row, user) {
  const owned = user && String(row?.checkout_user_id) === String(user);
  return Object.assign(new Error('Checkout requires verification'), {
    code:'CHECKOUT_PENDING', paidId:owned && row.status === 'paid' ? row.id : undefined
  });
}

async function reserve(db, input, insert) {
  const {campaignId, checkoutUserId:user, donor, recurring, amount, currency} = input;
  const email = String(donor.email || '').trim().toLowerCase();
  const phone = String(donor.phone || '').replace(/[^0-9]/g,'');
  const operation = recurring ? 'ChargeAndCreateToken' : 'ChargeOnly';
  const args = [campaignId,operation,user,email,phone,amount,currency,input.ambassadorId ?? null];
  const keys = [];
  const scope = String(campaignId).toLowerCase() + ':' + operation;
  if (user) keys.push(scope + ':user:' + user);
  if (email && phone) keys.push(scope + ':contact:' + email + ':' + phone);
  // The lock covers the read and committed pending row only. Never hold
  // a database connection while waiting for CardCom.
  for (let round=0; round<2; round++) {
    const client = await db.connect();
    let previous;
    try {
      await client.query('BEGIN');
      for (const key of keys.sort()) {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
      }
      previous = keys.length && (await client.query(collision,args)).rows[0];
      if (!previous) {
        const id = await insert(client);
        await client.query('COMMIT');
        return id;
      }
      await client.query('ROLLBACK');
    } catch (err) {
      await client.query('ROLLBACK').catch(()=>{});
      throw err;
    } finally { client.release(); }
    if (round || previous.status !== 'pending') throw conflict(previous,user);
    const state = await require('./checkout-retry').recheck(previous.id,campaignId).catch(()=>null);
    if (state?.status !== 'failed') throw conflict({...previous,status:state?.status},user);
  }
}
module.exports = {reserve,collision};
