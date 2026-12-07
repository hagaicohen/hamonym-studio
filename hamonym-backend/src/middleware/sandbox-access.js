const axios = require('axios');
const requireAuth = require('./require-auth');

const cookieName = 'hamonym_sandbox';
const enabled = () => process.env.HAMONYM_SANDBOX === '1';
const permitted = email => typeof email === 'string' &&
  (process.env.HAMONYM_SANDBOX_EMAILS || '').split(',').map(value => value.trim().toLowerCase())
    .filter(Boolean).includes(email.trim().toLowerCase());

function restrictCardcom() {
  if (!enabled()) return;
  // Current real CardCom integrations share this client. Enable a test
  // terminal only after the provider configuration has been verified.
  axios.interceptors.request.use(config => {
    if (!config.url) return config;
    const host = new URL(config.url, config.baseURL || 'http://localhost').hostname.toLowerCase();
    if (/(^|\.)cardcom\.(?:solutions|co\.il)$/.test(host)) {
      throw Object.assign(new Error('Payments disabled in sandbox'), { code: 'SANDBOX_PAYMENT_DISABLED' });
    }
    return config;
  });
}

function cookieOptions() {
  return { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };
}

function issueSandboxCookie(res, token) {
  if (enabled()) res.cookie(cookieName, token, { ...cookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 });
}

function sandboxAccess(req, res, next) {
  if (!enabled()) return next();
  res.set({ 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'no-store' });
  const path = req.path.toLowerCase().replace(/\/+$/, '') || '/';
  if (path === '/sandbox-ready' && req.method === 'GET') return res.sendStatus(204);
  if (path === '/auth/sandbox-logout' && req.method === 'GET') {
    res.clearCookie(cookieName, cookieOptions());
    return res.redirect('/login');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin &&
      req.headers.origin !== process.env.FRONTEND_URL) return res.sendStatus(403);
  if (path === '/auth/login' && req.method === 'POST') return next();
  if (['/auth/register', '/auth/google', '/auth/forgot-password', '/auth/reset-password'].includes(path)) {
    return res.sendStatus(403);
  }
  const isApi = /^\/(?:api|auth)(?:\/|$)/.test(path);
  if (isApi && !req.headers.authorization) {
    const cookie = (req.headers.cookie || '').split(';').map(value => value.trim())
      .find(value => value.startsWith(cookieName + '='));
    if (cookie) req.headers.authorization = 'Bearer ' + cookie.slice(cookieName.length + 1);
  }
  if (!isApi) return path === '/' ? next() : res.sendStatus(404);
  return requireAuth(req, res, () => (
    permitted(req.authEmail) && req.user.isSuperAdmin && !req.user.impersonatedBy
      ? (path === '/auth/sandbox-session' && req.method === 'GET' ? res.sendStatus(204) : next())
      : res.sendStatus(403)
  ));
}

module.exports = { enabled, permitted, sandboxAccess, issueSandboxCookie, restrictCardcom };
