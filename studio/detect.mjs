// Turns a pasted URL or @handle into a draft source: works out the kind, the feed URL
// and a name, so adding a source is mostly paste-and-save.
import { parseFeed } from '../src/lib/core/feed-parse.mjs';
import { slugify } from '../src/lib/core/sources-core.mjs';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const get = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en-US,en' }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  return { text: await res.text(), url: res.url, type: res.headers.get('content-type') || '' };
};
const meta = (html, prop) =>
  html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${prop}["'][^>]+content=["']([^"']+)`, 'i'))?.[1] ??
  html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["']${prop}["']`, 'i'))?.[1];
const decodeHtml = (s = '') => s.replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').trim();

function looksLikeFeed(text) {
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<(rss|feed|rdf:RDF)\b/i.test(text);
}

async function fromFeed(feedUrl, pageUrl) {
  const { text } = await get(feedUrl);
  if (!looksLikeFeed(text)) throw new Error('That URL is not an RSS or Atom feed');
  const title = decodeHtml(text.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1] ?? '');
  const link = text.match(/<link>([^<]+)<\/link>/i)?.[1] ?? text.match(/<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)/i)?.[1];
  // Newsletter platforms (Substack especially) add podcast markup to every feed, so only call it
  // a podcast when most posts actually carry audio.
  const items = text.split(/<item[\s>]/i).length - 1;
  const audio = (text.match(/<enclosure[^>]+type=["']audio\//gi) ?? []).length;
  const isPodcast = items > 0 && audio / items > 0.5;
  // Newsletter platforms, recognised by address or by the feed's own contents (custom domains).
  const isNewsletter = /substack|beehiiv|buttondown|ghost\.io|convertkit/i.test(feedUrl + (link ?? '') + text.slice(0, 4000));
  const sample = parseFeed(text, { id: 'probe', url: pageUrl ?? link ?? feedUrl }).slice(0, 3);
  return {
    name: title || new URL(feedUrl).hostname,
    kind: isPodcast ? 'podcast' : isNewsletter ? 'newsletter' : 'blog',
    url: pageUrl || link || feedUrl,
    feed: feedUrl,
    sample,
  };
}

export async function detectSource(input) {
  const raw = input.trim();
  let draft;

  const xMatch = raw.match(/^@([A-Za-z0-9_]{1,15})$/) || raw.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/?(?:[?#].*)?$/i);
  if (xMatch) {
    const handle = xMatch[1];
    draft = { name: handle, kind: 'x', handle, url: `https://x.com/${handle}`, sample: [] };
  } else {
    const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const u = new URL(url);

    if (/(^|\.)youtube\.com$/.test(u.hostname) || u.hostname === 'youtu.be') {
      let channelId = u.pathname.match(/\/channel\/(UC[\w-]{22})/)?.[1];
      const { text } = await get(url);
      // The page mentions many channels (recommendations); the canonical link is the page's own.
      channelId ??=
        text.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1] ??
        meta(text, 'og:url')?.match(/channel\/(UC[\w-]{22})/)?.[1] ??
        text.match(/"externalId":"(UC[\w-]{22})"/)?.[1];
      const name = decodeHtml(meta(text, 'og:title'));
      if (!channelId) throw new Error("Couldn't find the YouTube channel ID on that page");
      const feed = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
      const f = await fromFeed(feed, `https://www.youtube.com/channel/${channelId}`);
      draft = { ...f, name: name || f.name, kind: 'youtube' };
    } else if (u.hostname === 'podcasts.apple.com') {
      const id = u.pathname.match(/id(\d+)/)?.[1];
      if (!id) throw new Error('No podcast ID in that Apple Podcasts link');
      const r = await (await fetch(`https://itunes.apple.com/lookup?id=${id}`, { signal: AbortSignal.timeout(15_000) })).json();
      const p = r.results?.[0];
      if (!p?.feedUrl) throw new Error('Apple Podcasts lookup returned no feed');
      const f = await fromFeed(p.feedUrl, url.split('?')[0]);
      draft = { ...f, name: p.collectionName ?? f.name, author: p.artistName, kind: 'podcast' };
    } else {
      const page = await get(url).catch(() => ({ text: '', url, blocked: true }));
      if (looksLikeFeed(page.text)) {
        draft = await fromFeed(page.url);
      } else {
        const alt = [...page.text.matchAll(/<link[^>]+>/gi)]
          .map((m) => m[0])
          .filter((t) => /rel=["']alternate["']/i.test(t) && /application\/(rss|atom)\+xml/i.test(t))
          .map((t) => t.match(/href=["']([^"']+)/i)?.[1])
          .filter(Boolean);
        const guesses = [...alt.map((h) => new URL(decodeHtml(h), page.url).href), new URL('/feed', page.url).href, new URL('/rss.xml', page.url).href, new URL('/feed.xml', page.url).href, new URL('/index.xml', page.url).href];
        let lastErr;
        for (const g of [...new Set(guesses)]) {
          try { draft = await fromFeed(g, page.url); break; } catch (e) { lastErr = e; }
        }
        if (!draft) throw new Error(`No RSS feed found for that site${page.blocked ? ' (it blocks automated requests)' : ''}. Paste its feed URL directly.`);
        // The feed's own title names the publication; the site name is only a fallback
        // (on a network like NPR it would name the network, not the show).
        const siteName = decodeHtml(meta(page.text, 'og:site_name') ?? '');
        if (siteName && (!draft.name || draft.name === new URL(draft.feed).hostname)) draft.name = siteName;
      }
    }
  }
  return { id: slugify(draft.kind === 'x' ? `x-${draft.handle}` : draft.name), note: '', ...draft };
}
