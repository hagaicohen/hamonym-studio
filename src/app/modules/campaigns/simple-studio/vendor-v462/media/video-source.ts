export type VideoSource =
  | { kind: 'file'; url: string }
  | { kind: 'youtube' | 'vimeo'; id: string; url: string; embedUrl: string };

export function resolveVideoSource(input: unknown): VideoSource | null {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (/^blob:https?:\/\//.test(value)) return {kind: 'file', url: value};
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname;
  if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
    const match = url.pathname.match(host === 'player.vimeo.com'
      ? /^\/video\/(\d{1,20})\/?$/ : /^\/(\d{1,20})(?:\/([a-zA-Z0-9]{6,64}))?\/?$/);
    if (!match) return null;
    const hashes = url.searchParams.getAll('h');
    if (hashes.length > 1 || (match[2] && hashes.length)) return null;
    const privacy = match[2] ?? hashes[0];
    if (privacy !== undefined && !/^[a-zA-Z0-9]{6,64}$/.test(privacy)) return null;
    const embed = new URL('https://player.vimeo.com/video/' + match[1]);
    if (privacy) embed.searchParams.set('h', privacy);
    embed.searchParams.set('autoplay', '1');
    return {kind: 'vimeo', id: match[1], url: value, embedUrl: embed.href};
  }
  if (['www.youtube.com', 'youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com', 'youtu.be'].includes(host)) {
    const path = url.pathname;
    const id = host === 'youtu.be' ? path.slice(1) : path === '/watch' ? url.searchParams.get('v') :
      path.match(/^\/(?:embed|shorts)\/([\w-]+)\/?$/)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    return {kind: 'youtube', id, url: value,
      embedUrl: `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0&controls=1`};
  }
  // Existing HTTPS file URLs can be signed or served by an extensionless endpoint.
  return {kind: 'file', url: value};
}
