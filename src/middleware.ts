import { defineMiddleware } from 'astro:middleware';

// The static site still connects directly to the user's local server. During
// local Astro development, use a same-origin loopback proxy just like the ZIP.
export const onRequest = defineMiddleware(async ({ request, url }, next) => {
  if (!import.meta.env.DEV || !['/api/playground', '/api/model', '/api/wiki', '/api/images'].includes(url.pathname)) return next();
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!localHost || (request.headers.get('origin') && request.headers.get('origin') !== url.origin)) return json(403, { error: 'Use the local playground origin.' });
  if (url.pathname === '/api/images') {
    const query = url.searchParams.get('q') || '';
    const source = url.searchParams.get('source');
    if (request.method !== 'GET' || !query || query.length > 100 || !['nasa', 'loc'].includes(source || '')) return json(400, { error: 'A short archive search is required.' });
    const target = source === 'nasa'
      ? 'https://images-api.nasa.gov/search?' + new URLSearchParams({ q: query, media_type: 'image', page_size: '12' })
      : 'https://www.loc.gov/pictures/search/?' + new URLSearchParams({ q: query, fo: 'json', c: '12' });
    try {
      const response = await fetch(target, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]) });
      return new Response(await response.text(), { status: response.status, headers: { 'Content-Type': 'application/json' } });
    } catch { return json(502, { error: 'Image archive unavailable.' }); }
  }
  if (url.pathname === '/api/wiki') {
    const title = url.searchParams.get('title') || '';
    if (request.method !== 'GET' || !title || title.length > 180) return json(400, { error: 'A short Wikipedia title is required.' });
    const image = url.searchParams.get('kind') === 'image';
    const media = url.searchParams.get('kind') === 'media';
    const target = image
      ? 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', prop: 'imageinfo', iiprop: 'extmetadata', titles: 'File:' + title }).toString()
      : 'https://en.wikipedia.org/api/rest_v1/page/' + (media ? 'media-list/' : 'summary/') + encodeURIComponent(title);
    try {
      const response = await fetch(target, { headers: { 'User-Agent': 'TechBClassNotebook/1.0 (educational creative coding)' }, signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]) });
      return new Response(await response.text(), { status: response.status, headers: { 'Content-Type': 'application/json' } });
    } catch { return json(502, { error: 'Wikipedia is unavailable.' }); }
  }
  if (url.pathname === '/api/playground') return json(200, { localPlayground: true });
  if (request.method !== 'POST' || !request.headers.get('content-type')?.startsWith('application/json')) return json(415, { error: 'JSON POST required.' });
  try {
    const input = await request.text();
    if (input.length > 150000) return json(413, { error: 'Request too large.' });
    const { base, path, body } = JSON.parse(input);
    const target = new URL(base);
    if (target.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || target.username || target.password) return json(400, { error: 'Use a loopback model server.' });
    if (!['/v1/models', '/v1/chat/completions', '/v1/embeddings'].includes(path)) return json(400, { error: 'Unsupported model route.' });
    const upstream = await fetch(target.origin + path, {
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(120000)]),
    });
    if (body?.stream && upstream.ok) return new Response(upstream.body, { status: upstream.status, headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
    return new Response(await upstream.text(), { status: upstream.status, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return json(502, { error: e instanceof Error ? e.message : 'Local model request failed.' });
  }
});
