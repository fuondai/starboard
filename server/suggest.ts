// Real pages, places and pictures from the web that fit an idea. The person who had the idea picks one for the board.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Suggestion } from '../shared/types';

const AGENT = 'Starboard/0.1 (meeting whiteboard)';
const TIMEOUT_MS = 6000;
const MAX_HTML = 400_000;

export const MAX_SUGGESTIONS = 4;

const site = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/** A link that opens Google Maps with the search filled in. It needs no key. */
export function mapsSuggestion(place: string): Suggestion {
  return {
    title: place[0].toUpperCase() + place.slice(1), note: '', image: null, source: 'Google Maps',
    url: `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: place })}`,
  };
}

interface WikiPage {
  index?: number;
  title: string;
  description?: string;
  fullurl?: string;
  thumbnail?: { source: string };
}

export function fromWikipedia(pages: WikiPage[]): Suggestion[] {
  return [...pages]
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .filter((p) => p.fullurl?.startsWith('https://') && !/disambiguation/i.test(p.description ?? ''))
    .map((p) => ({ title: p.title, note: p.description ?? '', url: p.fullurl!, source: 'Wikipedia', image: p.thumbnail?.source ?? null }));
}

/** The best article for each name. Used when Google Search is not available for the key. */
export async function searchWikipedia(names: string[]): Promise<Suggestion[]> {
  const found = await Promise.all(names.map(async (name) => {
    const query = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', redirects: '1',
      generator: 'search', gsrsearch: name, gsrlimit: '2',
      prop: 'pageimages|description|info', piprop: 'thumbnail', pithumbsize: '400', inprop: 'url',
    });
    const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, {
      headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`);
    const body = (await response.json()) as { query?: { pages?: WikiPage[] } };
    return fromWikipedia(body.query?.pages ?? []);
  }).map((p) => p.catch((error) => {
    console.warn(`[suggest] ${(error as Error).message}`);
    return [];
  })));
  // Only the best match: the second one is often about something else.
  return unique(found.flatMap((f) => f.slice(0, 1)));
}

export const unique = (list: Suggestion[]): Suggestion[] => [...new Map(list.map((s) => [s.url, s])).values()].slice(0, MAX_SUGGESTIONS);

const privateAddress = (ip: string) =>
  /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(ip) || /^(::1?$|f[cd]|fe[89ab]|::ffff:)/i.test(ip);

/** Pasted links are fetched by this server, so they must never reach machines inside the local network. */
async function assertPublic(url: URL): Promise<void> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Not a web address');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addresses.length === 0 || addresses.some(privateAddress)) throw new Error('Not a public address');
}

const decode = (text: string) =>
  text
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, code) => String.fromCodePoint(Math.min(0x10ffff, parseInt(code, hex ? 16 : 10))))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();

/** Title, description and picture a page offers for link previews. */
export function readPreview(html: string, url: string): Suggestion {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attribute = (name: string) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(2).find((v) => v !== undefined);
    const key = (attribute('property') ?? attribute('name'))?.toLowerCase();
    const value = attribute('content');
    if (key && value && !meta.has(key)) meta.set(key, decode(value));
  }
  const title = meta.get('og:title') ?? meta.get('twitter:title') ?? decode(/<title[^>]*>([^<]*)/i.exec(html)?.[1] ?? '');
  const picture = meta.get('og:image:secure_url') ?? meta.get('og:image') ?? meta.get('twitter:image');
  const image = picture && URL.canParse(picture, url) ? new URL(picture, url).href.replace(/^http:/, 'https:') : null;
  return {
    title: (title || site(url)).slice(0, 160), note: (meta.get('og:description') ?? meta.get('description') ?? '').slice(0, 200),
    url, source: site(url), image: image?.startsWith('https://') && image.length < 1500 ? image : null,
  };
}

export async function preview(address: string): Promise<Suggestion> {
  let url = new URL(address);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  for (let hop = 0; hop < 6; hop++) {
    await assertPublic(url);
    const response = await fetch(url, { signal, redirect: 'manual', headers: { 'User-Agent': `Mozilla/5.0 (compatible; ${AGENT})`, Accept: 'text/html,image/*' } });
    const next = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    const type = response.headers.get('content-type') ?? '';
    if (type.startsWith('image/') && url.protocol === 'https:') {
      void response.body?.cancel();
      return { title: decodeURIComponent(url.pathname.split('/').pop() || site(url.href)), note: '', url: url.href, source: site(url.href), image: url.href };
    }
    let html = '';
    const decoder = new TextDecoder();
    for await (const chunk of response.ok && type.includes('html') ? (response.body ?? []) : []) {
      html += decoder.decode(chunk as Uint8Array, { stream: true });
      if (html.length > MAX_HTML) break;
    }
    return readPreview(html, url.href);
  }
  throw new Error('Too many redirects');
}

/** Turns bare search results into cards with a picture. A page that cannot be read is left out. */
export async function previews(addresses: string[]): Promise<Suggestion[]> {
  const read = await Promise.allSettled(addresses.slice(0, MAX_SUGGESTIONS + 2).map(preview));
  return unique(read.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])));
}
