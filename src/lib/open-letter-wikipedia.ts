import { imageRelevance } from './open-letter-images.js';
export type WikiContext = { title: string; extract: string; url: string; image?: string; imagePage?: string; imageCredit?: string };
const cache = new Map<string, WikiContext>();
const localPreview = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
async function wikiRequest(title: string, signal: AbortSignal, kind: 'summary' | 'image' | 'media' = 'summary') {
  const url = localPreview ? `/api/wiki?title=${encodeURIComponent(title)}${kind !== 'summary' ? '&kind=' + kind : ''}` : kind === 'image'
    ? 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', origin: '*', prop: 'imageinfo', iiprop: 'extmetadata', titles: 'File:' + title })
    : `https://en.wikipedia.org/api/rest_v1/page/${kind === 'media' ? 'media-list' : 'summary'}/${encodeURIComponent(title)}`;
  return fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
}
export async function retrieveContext(word: string, signal: AbortSignal): Promise<WikiContext | null> {
  const key = word.toLowerCase();
  if (cache.has(key)) return cache.get(key)!;
  try {
    const title = word[0].toUpperCase() + word.slice(1).toLowerCase();
    const response = await wikiRequest(title, signal);
    if (!response.ok) return null;
    const page = await response.json();
    if (page.type === 'disambiguation' || !page.extract) return null;
    const context: WikiContext = { title: page.title, extract: page.extract.slice(0, 1600), url: page.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}` };
    cache.set(key, context);
    return context;
  } catch { return null; }
}

export type WikiImage = { source: string; title: string; page: string; credit: string };
type MediaItem = { title: string; type: string; leadImage?: boolean; srcset?: { src: string }[]; caption?: { text?: string } };
const galleries = new Map<string, MediaItem[]>();
const displayed = new Set<string>();
export async function retrieveImages(context: WikiContext, limit: number, signal: AbortSignal, offset = 0, sentence = ''): Promise<WikiImage[]> {
  try {
    let gallery = galleries.get(context.title);
    if (!gallery) {
      const response = await wikiRequest(context.title, signal, 'media');
      if (!response.ok) return [];
      const data = await response.json();
      gallery = (data.items || []).filter((item: MediaItem) => item.type === 'image' && /\.(jpe?g|png|webp)$/i.test(item.title) && !/AI.generated|DALL.E|midjourney|stable.diffusion|logo|icon|flag|signature/i.test(item.title + ' ' + (item.caption?.text || '')));
      galleries.set(context.title, gallery!);
    }
    const fresh = gallery!.filter(item => !displayed.has(item.title) && imageRelevance(item.title + ' ' + (item.caption?.text || ''), context.title, sentence) > 0);
    fresh.sort((a,b) => imageRelevance(b.title + ' ' + (b.caption?.text || ''), context.title, sentence) - imageRelevance(a.title + ' ' + (a.caption?.text || ''), context.title, sentence));
    if (!fresh.length) return [];
    // Rotate through the article's images instead of repeatedly selecting its lead thumbnail.
    const candidates = [...fresh.slice(offset % fresh.length), ...fresh.slice(0, offset % fresh.length)];
    const images: WikiImage[] = [];
    for (const item of candidates.slice(0, 5)) {
      if (signal.aborted || images.length >= limit) break;
      const filename = item.title.replace(/^File:/, '');
      const response = await wikiRequest(filename, signal, 'image');
      if (!response.ok) continue;
      const data = await response.json();
      const info = Object.values(data.query?.pages || {})[0] as { imageinfo?: { extmetadata?: Record<string, { value: string }> }[] };
      const details = info?.imageinfo?.[0]?.extmetadata;
      if (!details?.LicenseShortName || /AI.generated|DALL.E|midjourney|stable.diffusion|generated.with|synthetic.image/i.test(JSON.stringify(details))) continue;
      const rawSource = item.srcset?.[0]?.src;
      const source = rawSource?.startsWith('//') ? 'https:' + rawSource : rawSource;
      if (!source || !/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(source)) continue;
      const author = new DOMParser().parseFromString(details.Artist?.value || '', 'text/html').body.textContent || 'Wikimedia Commons';
      images.push({ source, title: item.caption?.text || context.title, page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(filename)}`, credit: `${author.trim().slice(0,100)} — ${details.LicenseShortName.value}` });
      displayed.add(item.title);
    }
    return images;
  } catch { return []; }
}
