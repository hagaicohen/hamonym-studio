import archiveAliases from '../../src/app/modules/onboarding/pages/portal-home/portal-archive-aliases.json' with { type: 'json' };

const api = 'https://hamonym-studio.onrender.com';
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
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url).pathname); }
  catch { return new Response(null, {status: 400, headers: {'X-Robots-Tag': 'noindex'}}); }
  const isApi = /^\/(?:api|auth)(?:\/|$)/i.test(pathname);
  const mode = Netlify.env.get('HAMONYM_ENV') === 'production' ? 'production' : 'sandbox';
  const configuredExposure = Netlify.env.get('HAMONYM_EXPOSURE');
  const exposure = configuredExposure === undefined
    ? mode === 'sandbox' ? 'legacy' : 'public'
    : configuredExposure === 'public' && mode === 'production' ? 'public' : 'restricted';
  const headers = exposure !== 'public'
    ? { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store' }
    : publicPage(pathname) ? {} : { 'X-Robots-Tag': 'noindex, nofollow, noarchive' };

  const legacyPath = pathname.normalize('NFC').replace(/\/+$/, '');
  if (pathname === '/robots.txt') {
    return new Response('User-agent: *\nAllow: /\n', {headers: {...headers, 'Content-Type': 'text/plain; charset=utf-8'}});
  }

  const archiveAlias = ['GET', 'HEAD'].includes(request.method) && Object.hasOwn(archiveAliases, legacyPath);
  const openPage = exposure === 'legacy' ? publicPage(pathname) || archiveAlias :
    /^\/login\/?$/.test(pathname) || /^\/[a-z0-9-]+\.(?:js|css|woff2?|png|svg|ico|webp)$/i.test(pathname);
  if (exposure !== 'public' && !isApi && !openPage) {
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
    if (!allowed) return new Response(null, {status: 302, headers: {...headers, Location: '/login'}});
  }
  if (archiveAlias) {
    return new Response(null, {status:301, headers:{...headers, Location:archiveAliases[legacyPath]}});
  }

  if (isApi) {
    try {
      const readiness = await fetch(api + '/sandbox-ready', {redirect: 'manual', signal: AbortSignal.timeout(8000)});
      const backendExposure = readiness.headers.get('x-hamonym-exposure');
      const exposureMatches = backendExposure === exposure || (backendExposure === null && configuredExposure === undefined);
      if (readiness.status !== 204 || readiness.headers.get('x-hamonym-environment') !== mode || !exposureMatches) {
        return new Response('HAMONYM API unavailable', {status: 503, headers});
      }
    } catch { return new Response('HAMONYM API unavailable', {status: 503, headers}); }
  }
  const response = await context.next();
  const outgoing = new Headers(response.headers);
  for (const [key, value] of Object.entries(headers)) outgoing.set(key, value);
  return new Response(response.body, {status: response.status, headers: outgoing});
};
