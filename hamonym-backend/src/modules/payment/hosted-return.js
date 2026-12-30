'use strict';

// Only the browser holding the creation response can request the original URL.
// No new LowProfile, terminal parameters, method override or persisted URL.
const crypto = require('node:crypto');
const methods = require('./payment-methods');
const { lookup, canReturn } = require('./checkout-retry');

function key() {
  return crypto.hkdfSync('sha256', process.env.JWT_SECRET, '', 'hamonym/hosted-return/v1', 32);
}

function issue(id, campaign, profile, url, allowed, bitLink) {
  if (!process.env.JWT_SECRET) return undefined;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  // Both links must come from the same Create response. Never derive a wallet URL.
  let bitUrl;
  if (allowed.includes('bit') && bitLink) {
    try { bitUrl = methods.checkoutUrl({field: 'UrlToBit', method: 'bit'}, {Url: url, UrlToBit: bitLink}); }
    catch { /* The shared page remains available. */ }
  }
  const original = { id, campaign, profile, url, allowed };
  let data = JSON.stringify({ ...original, bitUrl });
  if (Buffer.byteLength(data) > 6116) data = JSON.stringify(original);
  return Buffer.concat([iv, cipher.update(data, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

function read(ticket) {
  if (typeof ticket !== 'string' || ticket.length > 8192 || ticket.length < 40) return null;
  try {
    const bytes = Buffer.from(ticket, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8'));
  } catch { return null; }
}

// Called only after a matching, unpaid GetLpResult. Re-read after that network
// round trip so a concurrent webhook, receipt or hold wins over navigation.
async function resume(id, campaign, ticket) {
  const original = read(ticket);
  if (!original || original.id !== id || original.campaign !== campaign) return null;
  const db = require('../../db/db');
  const { rows: [row] } = await db.query(
    `SELECT c.status, c.campaign_lifecycle, c.end_date, c.entity_id, d.amount, d.currency,
            d.is_anonymous, d.allowed_payment_methods, d.payment_terminal_ref,
            (c.layout->'allowAnonymousDonations' IS DISTINCT FROM 'false'::jsonb) AS allow_anonymous
       FROM donations d JOIN campaigns c ON c.id=d.campaign_id AND c.entity_id=d.entity_id
      WHERE d.id=$1 AND c.id=$2 AND d.status='pending' AND c.status='published'
        AND c.deleted_at IS NULL AND NOT COALESCE(c.is_hidden,false)
        AND d.expected_operation='ChargeOnly' AND d.recurring_instruction_id IS NULL`, [id, campaign]);
  if (!row) return null;
  require('../campaigns/donation-policy').assertDonationAllowed(row, row.is_anonymous);
  const current = await methods.safeStatus(db, row.entity_id, {
    attemptRef: row.payment_terminal_ref, currency: row.currency, minor: Math.round(Number(row.amount) * 100),
    recurring: false, mixed: false
  });
  if (!original.allowed.every(method => row.allowed_payment_methods?.includes(method) &&
      current.some(item => item.method === method && item.status === 'available'))) return null;
  const { rows: [fresh] } = await db.query(lookup, [id, campaign]);
  if (!fresh || fresh.low_profile_id !== original.profile ||
      fresh.payment_terminal_ref !== row.payment_terminal_ref || !canReturn(fresh, fresh)) return null;
  return {
    url: methods.redirectUrl(original.url),
    allowed: original.allowed,
    ...(original.bitUrl && original.allowed.includes('bit') ? { bitUrl: methods.redirectUrl(original.bitUrl) } : {})
  };
}

module.exports = { issue, resume };
