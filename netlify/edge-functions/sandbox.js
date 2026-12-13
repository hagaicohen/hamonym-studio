import archiveAliases from '../../src/app/modules/onboarding/pages/portal-home/portal-archive-aliases.json' with { type: 'json' };

const stableApi = 'https://hamonym-studio.onrender.com';
const stableHost = 'hamonym.netlify.app';
const noIndex = { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store' };

function guidedOrigin() {
  // The shared backend must be selected explicitly in the Guided deploy context.
  return Netlify.env.get('HAMONYM_GUIDED_API_ORIGIN') === stableApi ? stableApi : null;
}
const privateCampaignSegments = new Set([
  'admin', 'ambassador-studio', 'ambassadors', 'checkout', 'classic', 'create', 'dashboard',
  'donation', 'donations', 'donors', 'edit', 'preview', 'registration', 'registrations', 'reports',
  'rewards', 'settings', 'simple-studio', 'sponsors', 'studio', 'success', 'updates', 'visibility',
]);

function publicPage(pathname) {
  if (/^\/(?:login|help|campaigns\/discover|news\/[^/]+|archive\/[^/]+|legal-review\/(?:terms|privacy|accessibility))?\/?$/.test(pathname)) return true;
  if (['/simple-studio/v462/styles.css', '/simple-studio/v462/assets/legacy/original-styles.css'].includes(pathname)) return true;
  if (/^\/(?:portal\/archive-(?:pages|covers)\/|[a-z0-9-]+\.(?:js|css|woff2?|png|svg|ico|webp)$)/i.test(pathname)) return true;
  const campaign = /^\/campaigns\/([^/]+)(?:\/([^/]+))?\/?$/.exec(pathname);
  return Boolean(campaign && !campaign.slice(1).some(segment => segment && privateCampaignSegments.has(segment.toLowerCase())));
}

export default async (request, context) => {
  const url = new URL(request.url);
  const guided = url.hostname !== stableHost;
  const api = guided ? guidedOrigin() : stableApi;
  if (!api) return new Response('HAMONYM Guided Design unavailable', { status: 503, headers: noIndex });
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url).pathname); }
  catch { return new Response(null, {status: 400, headers: {'X-Robots-Tag': 'noindex'}}); }
  const isApi = /^\/(?:api|auth)(?:\/|$)/i.test(pathname);
  const writes = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  if (guided && isApi && writes && request.headers.get('origin') !== url.origin) {
    return new Response(null, {status: 403, headers: noIndex});
  }
  const mode = !guided && Netlify.env.get('HAMONYM_ENV') === 'production' ? 'production' : 'sandbox';
  const headers = mode === 'sandbox'
    ? { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store' }
    : publicPage(pathname) ? {} : { 'X-Robots-Tag': 'noindex, nofollow, noarchive' };

  const legacyPath = pathname.normalize('NFC').replace(/\/+$/, '');
  if (['GET', 'HEAD'].includes(request.method) && Object.hasOwn(archiveAliases, legacyPath)) {
    return new Response(null, {status:301, headers:{...headers, Location:archiveAliases[legacyPath]}});
  }

  if (pathname === '/robots.txt') {
    return new Response('User-agent: *\nAllow: /\n', {headers: {...headers, 'Content-Type': 'text/plain; charset=utf-8'}});
  }

  const login = pathname === '/login' || (request.method === 'POST' && ['/auth/login', '/auth/google'].includes(pathname));
  const asset = !isApi && /\.(?:js|css|woff2?|png|svg|ico|webp|jpg|jpeg|gif|avif|mp4)$/i.test(pathname);
  if (mode === 'sandbox' && (guided ? !login && !asset : !isApi && !publicPage(pathname))) {
    const cookie = request.headers.get('cookie');
    let allowed = false;
    if (cookie?.includes('hamonym_sandbox=')) {
      try {
        const session = await fetch(api + '/auth/sandbox-session', {
          headers: {cookie}, redirect: 'manual', signal: AbortSignal.timeout(8000)
        });
        allowed = session.status === 204 && session.headers.get('x-robots-tag')?.includes('noindex');
      } catch { /* Keep private routes closed while the origin is unavailable. */ }
    }
    if (!allowed) return isApi ? new Response(null, {status: 401, headers})
      : new Response(null, {status: 302, headers: {...headers, Location: '/login'}});
  }
  if (isApi) {
    try {
      const readiness = await fetch(api + '/sandbox-ready', {redirect: 'manual', signal: AbortSignal.timeout(8000)});
      if (readiness.status !== 204 || readiness.headers.get('x-hamonym-environment') !== mode) {
        return new Response('HAMONYM API unavailable', {status: 503, headers});
      }
    } catch { return new Response('HAMONYM API unavailable', {status: 503, headers}); }
  }
  let response;
  if (isApi) {
    // Set path/query on an already validated origin. Never resolve a request path as a new URL.
    const upstream = new URL(api);
    upstream.pathname = url.pathname;
    upstream.search = url.search;
    const forwarded = new Headers(request.headers);
    forwarded.delete('host');
    try {
      response = await fetch(new Request(upstream, new Request(request, { headers: forwarded, redirect: 'manual' })));
    } catch {
      return new Response('HAMONYM API unavailable', { status: 503, headers });
    }
  } else {
    response = await context.next();
  }
  const outgoing = new Headers(response.headers);
  for (const [key, value] of Object.entries(headers)) outgoing.set(key, value);
  return new Response(response.body, {status: response.status, headers: outgoing});
};
