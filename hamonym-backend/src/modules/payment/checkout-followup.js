'use strict';

// Pending rows are the durable work list. A restart only resets pacing.
// Never initiate a payment, expire a donation, or infer a failure from age.
const candidates = `SELECT d.id, d.campaign_id,
  extract(epoch from now()-d.created_at) AS seconds
  FROM donations d WHERE d.status='pending' AND d.low_profile_id IS NOT NULL
    AND d.payment_terminal_ref IS NOT NULL AND d.expected_operation IN ('ChargeOnly','ChargeAndCreateToken')
    AND d.provider_reference IS NULL AND d.completed_at IS NULL
    AND d.created_at < now()-interval '30 seconds'
    AND (d.created_at > now()-interval '24 hours' OR EXISTS (
      SELECT 1 FROM reconciliation_findings f WHERE f.subject_type='donation'
        AND f.subject_id=d.id AND f.resolved_at IS NULL AND f.finding_type='gate_v1_mismatch'
        AND f.details->'reasons' @> '["unverified_payment_vector"]'::jsonb))
    AND NOT (d.id=ANY($1::uuid[]))
    ORDER BY d.created_at LIMIT 12`;

function interval(seconds) {
  return seconds < 600 ? 60000 : seconds < 3600 ? 300000 : 3600000;
}

function start() {
  const db = require('../../db/db');
  const { recheck } = require('./checkout-retry');
  const due = new Map();
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      for (const [id, time] of due) if (time <= Date.now()) due.delete(id);
      const {rows} = await db.query(candidates, [[...due.keys()]]);
      for (let i=0; i<rows.length; i+=3) {
        await Promise.all(rows.slice(i,i+3).map(async row => {
          due.set(row.id, Date.now()+interval(Number(row.seconds)));
          try { await recheck(row.id,row.campaign_id); }
          catch { console.warn('[checkout] verification deferred'); }
        }));
      }
    } catch { console.error('[checkout] follow-up query failed'); }
    finally { running = false; }
  }
  const timer = setInterval(tick, 30000);
  timer.unref();
  return timer;
}
module.exports = { start, interval, candidates };
