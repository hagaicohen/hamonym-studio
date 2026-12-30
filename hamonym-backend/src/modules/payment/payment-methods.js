const { createHash } = require('node:crypto');
const paymentMode = () => require('../../middleware/sandbox-access').paymentMode();

const wallets = ['apple_pay', 'google_pay', 'bit'];
// CardCom wallet checkout is hosted on live merchant terminals only.
// Returning true is necessary but never sufficient: require a verified row too.
function released(method, mode) {
  return mode === 'live' && wallets.includes(method);
}

function redirectUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['secure.cardcom.solutions', 'secure.cardcom.co.il'].includes(url.hostname))
    throw new Error('Invalid CardCom checkout URL');
  return url.href;
}

function chooseRoute(method, available, recurring, mixed, sharedProfile = false) {
  const eligibleWallets = recurring || mixed ? [] : available
    .filter(item => wallets.includes(item.method) && item.rule && item.status === 'available')
    .map(item => item.method);
  // Legacy callers still use the existing hosted page when wallets are available.
  const legacy = method === undefined;
  if (!legacy && !(method === 'card' && available.some(item => item.method === 'card' && item.status === 'available'))
      && !eligibleWallets.includes(method)) {
    throw Object.assign(new Error('Payment method unavailable'), {code: 'PAYMENT_METHOD_UNAVAILABLE'});
  }
  // Only a shared hosted page may settle via another eligible wallet.
  const field = method === 'bit' && !sharedProfile ? 'UrlToBit' : 'Url';
  return {
    field, method,
    redirect: legacy ? eligibleWallets.length > 0 : method !== 'card',
    // The shared CardCom page can offer other approved methods. A dedicated
    // redirect must be confirmed as the requested wallet by GetLpResult.
    allowed: field === 'Url' ? ['card', ...eligibleWallets] : [method],
  };
}

function checkoutUrl(route, response) {
  if (route.field === 'Url') {
    if (!wallets.includes(route.method)) return redirectUrl(response.Url);
    try { return redirectUrl(response.Url); }
    catch {
      throw Object.assign(new Error('Hosted wallet page unavailable'), {code:'PAYMENT_LINK_UNAVAILABLE',method:route.method});
    }
  }
  try {
    const target = redirectUrl(response[route.field]);
    if (response.Url && target.split('#')[0] === new URL(response.Url).href.split('#')[0])
      throw new Error('Generic checkout destination');
    return target;
  } catch {
    throw Object.assign(new Error('Direct wallet link unavailable'), {code: 'PAYMENT_LINK_UNAVAILABLE', method: route.method});
  }
}

// The browser redirect never decides whether money moved. The existing
// status page polls the stored donation even on cancellation or a late webhook.
function returnPath(row, outcome) {
  const campaign = '/campaigns/' + encodeURIComponent(row.slug);
  const params = new URLSearchParams();
  params.set('ref', row.id);
  params.set('amount', row.amount);
  if (row.currency && row.currency !== 'ILS') params.set('currency', row.currency);
  if (outcome === 'cancelled' && row.status === 'pending') params.set('return', 'cancelled');
  if (row.ambassador_slug) params.set('a', row.ambassador_slug);
  return campaign + '/success?' + params.toString();
}

function lowProfileOptions(recurring) {
  return {
    Operation: recurring ? 'ChargeAndCreateToken' : 'ChargeOnly',
    AdvancedDefinition: { MinNumOfPayments: 1, MaxNumOfPayments: 1, SelectedNumOfPayments: 1 },
  };
}

function terminalRef(terminal, environment = paymentMode()) {
  return createHash('sha256').update(JSON.stringify([environment, String(terminal).trim()])).digest('hex');
}

// Only public constraints leave the server, never a merchant or terminal identifier.
function ruleFor(row, now = Date.now()) {
  if (!row?.enabled_by_manager || !wallets.includes(row.method) || !Array.isArray(row.currencies)) return null;
  // Explicit terminal activation is separate from verified payment evidence.
  // Activation requires an explicit operator record scoped to this method and terminal.
  const activated = row.verified_at === null && row.valid_until === null &&
    (row.method === 'bit' ? row.verification_ref?.startsWith('activation:')
      : row.verification_ref?.startsWith('activation:' + row.method + ':'));
  if (!activated && (!row.verified_at || !(Date.parse(row.verified_at) <= now) || !(Date.parse(row.valid_until) > now))) return null;
  const currencies = row.currencies.filter(code => /^[A-Z]{3}$/.test(code)
    && (row.method !== 'bit' || code === 'ILS'));
  let maxMinor = row.max_minor == null ? null : Number(row.max_minor);
  if (!currencies.length || (maxMinor !== null && (!Number.isSafeInteger(maxMinor) || maxMinor <= 0))) return null;
  if (row.method === 'bit') maxMinor = Math.min(maxMinor ?? 500000, 500000);
  return {method: row.method, currencies, maxMinor, expiresAt: row.valid_until, ...(activated ? {activated:true} : {})};
}

function eligible(row, { currency, minor, recurring, mixed }, now = Date.now()) {
  const rule = ruleFor(row, now);
  return !!rule && !recurring && !mixed && Number.isSafeInteger(minor) && minor > 0
    && rule.currencies.includes(currency) && (rule.maxMinor === null || minor <= rule.maxMinor);
}

async function status(db, entityId, context) {
  const mode = paymentMode();
  const { rows: [e] } = await db.query(
    `SELECT id AS entity_id, status, is_hidden, entity_type, cardcom_terminal_number, cardcom_connection_status,
            NULLIF(cardcom_api_username,'') IS NOT NULL AS cardcom_api_username,
            NULLIF(cardcom_api_password_encrypted,'') IS NOT NULL AS cardcom_api_password_encrypted, cardcom_is_production
       FROM entities WHERE id=$1 AND deleted_at IS NULL`, [entityId]);
  if (!e) return [];
  const own = mode === 'live' && e.cardcom_connection_status === 'success' &&
    e.cardcom_api_username && e.cardcom_api_password_encrypted && e.cardcom_terminal_number;
  const test = require('../../middleware/sandbox-access').sandboxTestCredentials();
  const fallback = mode === 'live' && !own && require('../donations/donations.service').resolveDonationFallbackCredentials();
  let active = mode !== 'disabled' && e.status === 'active' && !e.is_hidden;
  if (active) {
    try { await require('../entities/commercial-entity').assertCommercialPaymentReady(db, e); }
    catch (error) {
      if (error.code !== 'COMMERCIAL_PAYMENT_NOT_READY') throw error;
      active = false;
    }
  }
  const card = active && (own || test || fallback);
  const terminal = own && e.cardcom_is_production && e.cardcom_terminal_number;
  return resolveMethods(db, entityId, context, {mode, active, card, terminal});
}

async function resolveMethods(db, entityId, context, {mode, active, card, terminal}) {
  const methods = [{method:'card', status:card ? 'available' : active ? 'unconfigured' : 'unavailable'}];
  const originalTerminal = !context.attemptRef || (terminal && context.attemptRef === terminalRef(terminal, mode));
  const rows = card && terminal && originalTerminal && active ? (await db.query(
    `SELECT method, currencies, max_minor, enabled_by_manager, verification_ref, verified_at, valid_until
     FROM entity_payment_methods WHERE entity_id=$1 AND terminal_ref=$2 AND environment=$3`,
    [entityId, terminalRef(terminal, mode), mode])).rows : [];
  for (const method of wallets) {
    const row = rows.find(r => r.method === method);
    let state = 'unconfigured';
    if (!active) state = 'unavailable';
    else if (row) {
      const rule = ruleFor(row);
      const matches = !context.attemptRef || eligible(row, context);
      if (released(method, mode) && rule && matches) {
        methods.push({method, status:'available', verified: !!row.verified_at, rule});
        continue;
      }
      state = row.enabled_by_manager && !row.verified_at && !rule ? 'pending' : 'unavailable';
    }
    methods.push({method, status:state});
  }
  return methods;
}

async function safeStatus(db, entityId, context = {}) {
  try { return await status(db, entityId, context); }
  catch (err) {
    // Optional badges must not disable the existing hosted checkout.
    console.warn('Payment method metadata unavailable', err.code || 'unknown');
    return [];
  }
}

// Settlement must still recognize historic attempts and reject unexpected
// vectors on new attempts. Never use this set for checkout or activation.
const settlementWallets = new Set([...wallets, 'paypal']);
// GetLpResult.ExternalPaymentVector is a source indicator, not the checkout
// choice. Accept only known spellings. 3DS and NoneOrUnknown prove no brand.
const externalMethods = new Map([
  ['applepay','apple_pay'], ['googlepay','google_pay'], ['bit','bit'],
  ['cardcombit','bit'], ['paypal','paypal'], ['card','card'], ['creditcard','card']
]);
function paymentSource(result) {
  const values = [result.ExternalPaymentVector, result.TranzactionInfo?.ExternalPaymentVector]
    .filter(value => value != null && value !== '');
  const mapped = values.map(value => typeof value === 'string'
    ? externalMethods.get(value.toLowerCase().replace(/[ _-]/g,'')) : undefined);
  const distinct = new Set(mapped.filter(Boolean));
  const conflict = distinct.size > 1 || (distinct.size === 1 && mapped.includes(undefined));
  const method = conflict ? 'unknown' : mapped[0] || 'unknown';
  return {method, conflict};
}

function methodOf(result) {
  const {method} = paymentSource(result);
  return {method, channel: method === 'paypal' ? 'paypal' : method === 'unknown' ? null : 'cardcom'};
}

function verifyAttempt(donation, result, credentials, payload = {}, environment = paymentMode()) {
  if (!donation.expected_operation) return { reasons: [] }; // in-flight before 096
  const reasons = [];
  const info = result.TranzactionInfo || {};
  const id = String(result.TranzactionId);
  if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n ||
      (typeof result.TranzactionId === 'number' && !Number.isSafeInteger(result.TranzactionId)) ||
      [info.TranzactionId, payload.TranzactionId, donation.provider_reference].some(
        value => value != null && String(value) !== id)) reasons.push('transaction_id_mismatch');
  if (String(result.TerminalNumber) !== String(credentials.terminalNumber) ||
      terminalRef(credentials.terminalNumber, environment) !== donation.payment_terminal_ref ||
      (info.TerminalNumber != null && String(info.TerminalNumber) !== String(result.TerminalNumber)))
    reasons.push('terminal_mismatch');
  if (result.Operation !== donation.expected_operation) reasons.push('operation_mismatch');
  const actual = methodOf(result);
  if (paymentSource(result).conflict) reasons.push('conflicting_payment_vectors');
  // A nullable external indicator is normal for some card profiles. A supplied
  // but unrecognised indicator cannot establish eligibility for recurring billing.
  const vector = result.ExternalPaymentVector ?? info.ExternalPaymentVector;
  if (actual.method === 'unknown' && vector != null && String(vector).trim() &&
      (donation.expected_operation === 'ChargeAndCreateToken' ||
       donation.allowed_payment_methods?.some(method => settlementWallets.has(method))))
    reasons.push('unverified_payment_vector');
  const directWallet = donation.allowed_payment_methods?.length === 1 &&
    ['bit','paypal'].includes(donation.allowed_payment_methods[0]);
  if ((directWallet || settlementWallets.has(actual.method)) && !donation.allowed_payment_methods?.includes(actual.method))
    reasons.push('method_not_permitted_for_attempt');
  if (info.IsRefund === true || ['Cancel', 'Refund', 'BalanceQuery'].includes(info.DealType))
    reasons.push('not_a_charge');
  if (['bit','google_pay'].includes(actual.method) &&
      [info.NumberOfPayments, result.UIValues?.NumOfPayments].some(n => n != null && Number(n) > 1))
    reasons.push('unsupported_installments');
  if (donation.expected_operation === 'ChargeAndCreateToken' && !result.TokenInfo?.Token)
    reasons.push('recurring_token_missing');
  if (settlementWallets.has(actual.method) && donation.expected_operation !== 'ChargeOnly')
    reasons.push('unsupported_recurring_method');
  return { reasons, ...actual };
}

module.exports = { chooseRoute, checkoutUrl, returnPath, resolveMethods, redirectUrl, lowProfileOptions, released, ruleFor, safeStatus, terminalRef, verifyAttempt, eligible, methodOf };
