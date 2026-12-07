const api = 'https://hamonym-studio.onrender.com';

export default async (request, context) => {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const isApi = /^\/(?:api|auth)(?:\/|$)/i.test(pathname);
  const isLogin = pathname === '/login' || pathname === '/login/';
  const isBootstrap = /^\/(?:[a-z0-9-]+\.(?:js|css|woff2)|favicon\.ico|logo(?:-[a-z-]+)?\.(?:svg|png))$/i.test(pathname);
  const headers = { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store' };

  if (!isApi && !isLogin && !isBootstrap) {
    const cookie = request.headers.get('cookie');
    let allowed = false;
    if (cookie?.includes('hamonym_sandbox=')) {
      try {
        const session = await fetch(api + '/auth/sandbox-session', {
          headers: {cookie}, redirect: 'manual', signal: AbortSignal.timeout(8000)
        });
        allowed = session.status === 204 && session.headers.get('x-robots-tag')?.includes('noindex');
      } catch { /* Fail closed while the origin is unavailable. */ }
    }
    if (!allowed) return new Response(null, {status: 302, headers: {...headers, Location: '/login'}});
  }
  if (isApi) {
    // The Netlify frontend stays closed while Render is on the old build.
    try {
      const readiness = await fetch(api + '/sandbox-ready', {redirect: 'manual', signal: AbortSignal.timeout(8000)});
      if (readiness.status !== 204 || readiness.headers.get('x-robots-tag')?.includes('noindex') !== true) {
        return new Response('Sandbox API unavailable', {status: 503, headers});
      }
    } catch { return new Response('Sandbox API unavailable', {status: 503, headers}); }
  }
  const response = await context.next();
  const outgoing = new Headers(response.headers);
  for (const [key, value] of Object.entries(headers)) outgoing.set(key, value);
  return new Response(response.body, {status: response.status, headers: outgoing});
};
