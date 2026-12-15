const axios = require('axios');
const requireAuth = require('./require-auth');

const cookieName = 'hamonym_sandbox';
const enabled = () => process.env.HAMONYM_ENV !== 'production';
function exposurePolicy() {
  const configured = process.env.HAMONYM_EXPOSURE;
  if (configured === undefined) return enabled() ? 'legacy' : 'public';
  return configured === 'public' && !enabled() ? 'public' : 'restricted';
}

const restrictedAccess = () => exposurePolicy() !== 'public';
const permitted = email => typeof email === 'string' &&
  (process.env.HAMONYM_SANDBOX_EMAILS || '').split(',').map(value => value.trim().toLowerCase())
    .filter(Boolean).includes(email.trim().toLowerCase());

function paymentMode() {
  if (process.env.HAMONYM_ENV === 'production' && process.env.HAMONYM_CARDCOM_MODE === 'live') return 'live';
  if (process.env.HAMONYM_ENV === 'sandbox' && process.env.HAMONYM_CARDCOM_MODE === 'test' &&
      process.env.HAMONYM_CARDCOM_TEST_VERIFIED === '1' &&
      /^\d+$/.test(process.env.HAMONYM_CARDCOM_TEST_TERMINAL || '') && process.env.HAMONYM_CARDCOM_TEST_API_NAME &&
      process.env.HAMONYM_CARDCOM_TEST_API_PASSWORD) return 'test';
  return 'disabled';
}

function sandboxTestCredentials() {
  if (paymentMode() !== 'test') return null;
  return {
    terminalNumber: process.env.HAMONYM_CARDCOM_TEST_TERMINAL,
    apiName: process.env.HAMONYM_CARDCOM_TEST_API_NAME,
    apiPassword: process.env.HAMONYM_CARDCOM_TEST_API_PASSWORD,
  };
}

function testRequest(data) {
  const fields = data instanceof URLSearchParams ? data : typeof data === 'string'
    ? new URLSearchParams(data) : new URLSearchParams(Object.entries(data || {}));
  const single = (key, expected) => {
    const values = fields.getAll(key);
    return values.length === 1 && values[0] === expected;
  };
  const terminal = process.env.HAMONYM_CARDCOM_TEST_TERMINAL;
  const apiName = process.env.HAMONYM_CARDCOM_TEST_API_NAME;
  return single('TerminalNumber', terminal) &&
    (fields.has('ApiName') ? !fields.has('UserName') && single('ApiName', apiName) : single('UserName', apiName)) &&
    (!fields.has('ApiPassword') || single('ApiPassword', process.env.HAMONYM_CARDCOM_TEST_API_PASSWORD)) &&
    (!fields.has('RecurringPayments.ChargeInTerminal') || single('RecurringPayments.ChargeInTerminal', terminal));
}

function restrictCardcom() {
  axios.interceptors.request.use(config => {
    if (!config.url) return config;
    const url = new URL(config.url, config.baseURL || 'http://localhost');
    if (!/(^|\.)cardcom\.(?:solutions|co\.il)$/.test(url.hostname.toLowerCase())) return config;
    const mode = paymentMode();
    if (mode === 'live') return config;
    if (mode === 'test' && url.protocol === 'https:' && testRequest(config.data)) {
      return { ...config, maxRedirects: 0 };
    }
    throw Object.assign(new Error('CardCom requests disabled for this environment or terminal'), {
      code: 'SANDBOX_PAYMENT_DISABLED',
    });
  });
}

function cookieOptions() {
  return { httpOnly: true, secure: true, sameSite: 'lax', path: '/' };
}

function issueSandboxCookie(res, token) {
  if (restrictedAccess()) res.cookie(cookieName, token, { ...cookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 });
}

function publicRead(req) {
  if (!['GET', 'HEAD'].includes(req.method)) return false;
  const path = req.path.toLowerCase().replace(/\/+$/, '');
  return /^\/api\/campaigns\/(?:discover|public\/[^/]+|[^/]+\/ambassadors\/(?:public|by-slug\/[^/]+))$/.test(path) ||
    /^\/api\/(?:comments\/campaign|campaign-partners\/public)\/[^/]+$/.test(path) ||
    /^\/api\/donations\/(?:currencies|campaign\/[^/]+\/(?:donors|live|reward-counts))$/.test(path) ||
    /^\/api\/local\/historical-campaigns\/portal\/(?:home(?:\/hero\/[a-f0-9]{64}\.(?:webp|png|jpg))?|content\/public(?:\/[^/]+|\/media\/[a-f0-9]{64}\.(?:webp|png|jpg))?)$/.test(path);
}

function sandboxAccess(req, res, next) {
  const sandbox = enabled();
  const exposure = exposurePolicy();
  if (exposure !== 'public') res.set({ 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'no-store' });
  const path = req.path.toLowerCase().replace(/\/+$/, '') || '/';
  if (path === '/sandbox-ready' && req.method === 'GET') {
    res.set('X-Hamonym-Environment', sandbox ? 'sandbox' : 'production');
    res.set('X-Hamonym-Exposure', exposure);
    return res.sendStatus(204);
  }
  if (path === '/auth/sandbox-logout' && req.method === 'GET') {
    res.clearCookie(cookieName, cookieOptions());
    return res.redirect('/login');
  }
  if (exposure === 'public') return next();
  const loginRequest = req.method === 'POST' && ['/auth/login', '/auth/google'].includes(path);
  const origin = req.headers.origin;
  const localLogin = loginRequest && origin === 'http://localhost:4200';
  const guidedOrigin = process.env.HAMONYM_GUIDED_NETLIFY_ORIGIN;
  const guidedCampaignId = process.env.HAMONYM_GUIDED_CAMPAIGN_ID;
  const guidedRequest = process.env.HAMONYM_ENV === 'sandbox'
    && /^https:\/\/[a-z0-9-]+--hamonym\.netlify\.app$/.test(guidedOrigin || '')
    && origin === guidedOrigin;
  const guidedWrite = guidedRequest && (loginRequest || (req.method === 'PATCH'
    && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(guidedCampaignId || '')
    && [`/api/campaigns/${guidedCampaignId}`, `/api/campaigns/${guidedCampaignId}/studio-design`].includes(path)));
  if (guidedRequest && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !guidedWrite) return res.sendStatus(403);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin &&
      origin !== process.env.FRONTEND_URL && !localLogin && !guidedWrite) return res.sendStatus(403);
  if (loginRequest) return next();
  if (['/auth/register', '/auth/forgot-password', '/auth/reset-password'].includes(path)) return res.sendStatus(403);
  if (path === '/' || (exposure === 'legacy' && publicRead(req))) return next();
  if (paymentMode() !== 'disabled' && req.method === 'POST' && /^\/api\/payment\/(?:webhook|recurring-webhook)$/.test(path)) {
    return next(); // The existing webhook handlers validate the provider secret.
  }
  if (!/^\/(?:api|auth)(?:\/|$)/.test(path)) return res.sendStatus(404);
  if (!req.headers.authorization) {
    const cookie = (req.headers.cookie || '').split(';').map(value => value.trim())
      .find(value => value.startsWith(cookieName + '='));
    if (cookie) req.headers.authorization = 'Bearer ' + cookie.slice(cookieName.length + 1);
  }
  return requireAuth(req, res, () => {
    if (!permitted(req.authEmail) || req.user.impersonatedBy) return res.sendStatus(403);
    if (path === '/auth/sandbox-session' && req.method === 'GET') return res.sendStatus(204);
    if (path === '/api/donations' && req.method === 'POST' && paymentMode() === 'disabled') return res.sendStatus(503);
    return next();
  });
}

module.exports = { enabled, exposurePolicy, restrictedAccess, permitted, publicRead, paymentMode, sandboxTestCredentials, sandboxAccess, issueSandboxCookie, restrictCardcom };
