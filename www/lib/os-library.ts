import 'server-only';
import type { FoundArticle } from './os-roles';

// Finds published articles on our three sites so the team can attach them to the Library.
// Each source tries its best method first, then falls back to the sitemap, the RSS feed and the page's own links.

type Source = { name: FoundArticle['source']; home: string; page?: string; linkPattern?: RegExp; wordpress?: string };
export const SOURCES: Source[] = [
  { name: 'ROLA Report', home: 'https://www.rolaglobal.com', page: 'https://www.rolaglobal.com/rola-report', linkPattern: /\/article_[^"'#?]+\.html/i },
  { name: 'Law for Athletes', home: 'https://lawforathletes.com', wordpress: 'lawforathletes.com' },
  { name: 'nameimagelikeness.org', home: 'https://www.nameimagelikeness.org' },
];

const UA = { 'User-Agent': 'ROLA-OS-Library/1.0 (+https://rolaglobal.com)' };
async function get(url: string, ms = 9000): Promise<string> {
  const res = await fetch(url, { headers: UA, cache: 'no-store', signal: AbortSignal.timeout(ms), redirect: 'follow' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };
export function clean(s: string) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => entities[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}
export const normUrl = (u: string) => u.trim().replace(/^http:/, 'https:').replace(/^https:\/\/www\./, 'https://').replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase();

async function fromWordpress(site: string, source: Source['name']): Promise<FoundArticle[]> {
  try {
    const j = JSON.parse(await get(`https://public-api.wordpress.com/rest/v1.1/sites/${site}/posts/?number=100&fields=URL,title,date,excerpt`));
    if (Array.isArray(j.posts) && j.posts.length)
      return j.posts.map((p: { URL: string; title: string; date: string; excerpt: string }) => ({
        title: clean(p.title),
        url: p.URL,
        source,
        published: String(p.date || '').slice(0, 10),
        summary: clean(p.excerpt).slice(0, 400),
      }));
  } catch {}
  try {
    const j = JSON.parse(await get(`https://${site}/wp-json/wp/v2/posts?per_page=100&_fields=link,title,date,excerpt`));
    if (Array.isArray(j) && j.length)
      return j.map((p: { link: string; title: { rendered: string }; date: string; excerpt: { rendered: string } }) => ({
        title: clean(p.title?.rendered ?? ''),
        url: p.link,
        source,
        published: String(p.date || '').slice(0, 10),
        summary: clean(p.excerpt?.rendered ?? '').slice(0, 400),
      }));
  } catch {}
  return [];
}

async function fromFeed(home: string, source: Source['name']): Promise<FoundArticle[]> {
  for (const path of ['/feed/', '/rss.xml', '/feed.xml', '/blog-feed.xml']) {
    try {
      const xml = await get(home + path, 6000);
      const items = [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map((m) => m[0]);
      if (!items.length) continue;
      return items.map((it) => ({
        title: clean(it.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? ''),
        url: clean(it.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? ''),
        source,
        published: (() => {
          const d = new Date(clean(it.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? ''));
          return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
        })(),
        summary: clean(it.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? '').slice(0, 400),
      }));
    } catch {}
  }
  return [];
}

async function fromSitemap(home: string, source: Source['name']): Promise<FoundArticle[]> {
  try {
    let xml = await get(`${home}/sitemap.xml`, 6000);
    const subs = [...xml.matchAll(/<sitemap>[\s\S]*?<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
    if (subs.length) {
      const posts = subs.filter((s) => /post|article|blog|news/i.test(s));
      xml = (await Promise.all((posts.length ? posts : subs).slice(0, 4).map((s) => get(s, 6000).catch(() => '')))).join('\n');
    }
    const urls = [...xml.matchAll(/<url>[\s\S]*?<loc>([^<]+)<\/loc>(?:[\s\S]*?<lastmod>([^<]+)<\/lastmod>)?/g)];
    return urls
      .map((m) => ({ url: m[1].trim(), lastmod: (m[2] || '').slice(0, 10) }))
      .filter((u) => {
        const path = new URL(u.url).pathname.replace(/\/+$/, '');
        return path.split('/').filter(Boolean).length >= 1 && !/^\/(about|contact|privacy|terms|category|tag|author|page)(\/|$)/i.test(path);
      })
      .map((u) => ({ title: titleFromUrl(u.url), url: u.url, source, published: u.lastmod, summary: '' }));
  } catch {
    return [];
  }
}

function titleFromUrl(u: string) {
  const last = new URL(u).pathname.split('/').filter(Boolean).pop() ?? '';
  const t = last.replace(/\.html?$/, '').replace(/^article_pillar\d+_/i, '').replace(/[-_]+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : u;
}

async function fromPage(page: string, pattern: RegExp | undefined, home: string, source: Source['name']): Promise<FoundArticle[]> {
  try {
    const html = await get(page);
    const out = new Map<string, FoundArticle>();
    for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      let href = m[1];
      if (pattern && !pattern.test(href)) continue;
      try {
        href = new URL(href, page).toString();
      } catch {
        continue;
      }
      if (!href.startsWith(home.replace('www.', '')) && !href.startsWith(home)) continue;
      // Cards put the title in a heading and a short deck in a paragraph; plain links are just their text.
      const inner = m[2];
      const heading = clean(inner.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i)?.[1] ?? '');
      const text = heading || clean(inner);
      const deck = clean(inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? '').slice(0, 400);
      const month = m[0].match(/data-date=["'](\d{4}-\d{2}(?:-\d{2})?)["']/)?.[1] ?? '';
      const key = normUrl(href);
      const prev = out.get(key);
      // Keep the richest version: cards often have an image link and a title link.
      if (!prev || (deck && !prev.summary) || (!prev.summary && text.length > prev.title.length))
        out.set(key, { title: text || titleFromUrl(href), url: href, source, published: month, summary: deck });
    }
    return [...out.values()].filter((a) => a.title.length > 8);
  } catch {
    return [];
  }
}

export async function discover(): Promise<{ found: FoundArticle[]; errors: string[] }> {
  const errors: string[] = [];
  const lists = await Promise.all(
    SOURCES.map(async (s) => {
      let found: FoundArticle[] = [];
      if (s.wordpress) found = await fromWordpress(s.wordpress, s.name);
      if (!found.length && s.page) found = await fromPage(s.page, s.linkPattern, s.home, s.name);
      if (!found.length) found = await fromFeed(s.home, s.name);
      if (!found.length) found = await fromSitemap(s.home, s.name);
      if (!found.length && !s.page) found = await fromPage(s.home, undefined, s.home, s.name).then((l) => l.filter((a) => normUrl(a.url) !== normUrl(s.home) && !/\/about\/?$/.test(a.url)));
      if (!found.length) errors.push(`${s.name}: no articles found`);
      return found;
    }),
  );
  const seen = new Set<string>();
  const found = lists.flat().filter((a) => {
    const k = normUrl(a.url);
    if (!a.url || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { found, errors };
}
