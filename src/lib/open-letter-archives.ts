import type { WikiImage } from './open-letter-wikipedia';

const localPreview = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const cache = new Map<string, WikiImage[]>();
const shown = new Set<string>();
const themes = [
  { match: /artificial intelligence|\bAI\b|comput|NVIDIA|GPU|tokens|language models/i, nasa: 'computer', loc: 'computer' },
  { match: /research|experiment|training|classify|\bdata\b/i, nasa: 'research laboratory', loc: 'laboratory' },
  { match: /teacher|education|school|college|classroom|teaching|class\b/i, loc: 'classroom' },
  { match: /artists|designers|design schools|making|make them tangible/i, loc: 'design studio' },
  { match: /knowledge|resources|share|collectively/i, loc: 'library reading room' },
  { match: /ecolog|energy|power|environment/i, nasa: 'earth environment', loc: 'power plant' },
];
type Archive = 'nasa' | 'loc';
async function search(source: Archive, query: string, signal: AbortSignal): Promise<WikiImage[]> {
  const key = source + ':' + query;
  if (cache.has(key)) return cache.get(key)!;
  try {
    const url = localPreview ? '/api/images?' + new URLSearchParams({ source, q: query })
      : source === 'nasa' ? 'https://images-api.nasa.gov/search?' + new URLSearchParams({ q: query, media_type: 'image', page_size: '12' })
      : 'https://www.loc.gov/pictures/search/?' + new URLSearchParams({ q: query, fo: 'json', c: '12' });
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]) });
    if (!response.ok) return [];
    const data = await response.json();
    const images: WikiImage[] = [];
    if (source === 'nasa') for (const item of data.collection?.items || []) {
      const meta = item.data?.[0];
      const link = item.links?.find((link: { href: string }) => /~small\./.test(link.href)) || item.links?.find((link: { render: string }) => link.render === 'image');
      if (!meta || !link || /AI.generated|artist.s (concept|impression)|illustration|rendering|simulation/i.test(meta.title + ' ' + meta.description)) continue;
      if (!link.href.startsWith('https://images-assets.nasa.gov/')) continue;
      images.push({ source: link.href, title: meta.title, page: 'https://images.nasa.gov/details/' + encodeURIComponent(meta.nasa_id), credit: [meta.photographer, meta.center, 'NASA'].filter(Boolean).join(' — ') });
    }
    else for (const item of data.results || []) {
      if (!item.image?.full?.startsWith('https://tile.loc.gov/') || !item.links?.item?.startsWith('https://www.loc.gov/')) continue;
      if (/AI.generated|DALL.E|midjourney|stable.diffusion/i.test(item.title)) continue;
      images.push({ source: item.image.full, title: item.title, page: item.links.item, credit: [item.creator, 'Library of Congress', item.call_number].filter(Boolean).join(' — ') });
    }
    cache.set(key, images);
    return images;
  } catch { return []; }
}

export async function retrieveArchiveImages(text: string, limit: number, signal: AbortSignal, offset = 0): Promise<WikiImage[]> {
  const relevant = themes.filter(theme => theme.match.test(text));
  const nasa = relevant.find(theme => 'nasa' in theme) as { nasa: string } | undefined;
  const loc = relevant.find(theme => theme.loc);
  const pools = await Promise.all([
    nasa ? search('nasa', nasa.nasa, signal) : Promise.resolve([]),
    loc ? search('loc', loc.loc!, signal) : Promise.resolve([]),
  ]);
  const fresh = pools.map(pool => pool.filter(item => !shown.has(item.page)));
  const result: WikiImage[] = [];
  // Alternate archives so the fastest endpoint does not monopolize the imagery.
  for (let i = 0; i < 12 && result.length < limit; i++) for (const pool of fresh) {
    if (!pool.length || result.length >= limit) continue;
    const item = pool[(i + offset) % pool.length];
    if (shown.has(item.page)) continue;
    result.push(item); shown.add(item.page);
  }
  return result;
}
