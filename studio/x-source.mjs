// X accounts: FxTwitter's free per-profile RSS first (fast, no browser), falling back to
// the logged-out headless reader if FxTwitter is down. Both are unofficial; swap in the
// X API here if both stop working.
import { fetchFeed } from '../src/lib/core/feed-parse.mjs';
import { fetchXPosts } from './x-headless.mjs';

// FxTwitter's feeds intermittently 404, so try it, its fixupx.com mirror, then it again.
const FEED_HOSTS = ['https://fxtwitter.com', 'https://fixupx.com', 'https://fxtwitter.com'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fromFx(s, handle) {
  let lastErr;
  for (const [n, host] of FEED_HOSTS.entries()) {
    try {
      const got = await fetchFeed({ ...s, feed: `${host}/${handle}/feed.xml` }, 20, { dedupe: false, excerptMax: 1000 });
      if (got.length) return got;
      lastErr = new Error('empty feed');
    } catch (err) {
      lastErr = err;
    }
    await sleep(1500 * (n + 1));
  }
  throw lastErr;
}

export async function fetchXSources(sources) {
  const items = [];
  const errors = {};
  const fallback = [];

  for (const s of sources) {
    const handle = s.handle.replace(/^@/, '');
    try {
      const got = await fromFx(s, handle);
      for (const i of got) {
        const author = i.url.match(/x\.com\/([^/]+)\/status/i)?.[1];
        i.extra = { repost: !!author && author.toLowerCase() !== handle.toLowerCase(), via: 'fxtwitter' };
        // A post's feed "title" is its text cut short; the description has the whole post
        // (plus a trailing "Media" label when it has attachments). Show the full text once.
        const full = i.excerpt.replace(/\s*\bMedia$/, '').trim();
        const stem = i.title.replace(/(…|\.\.\.)$/, '').trim();
        if (full && (full.startsWith(stem.slice(0, 40)) || i.title.endsWith('…'))) i.title = full;
        i.excerpt = '';
      }
      items.push(...got);
    } catch {
      fallback.push(s);
    }
    await sleep(400);
  }

  if (fallback.length) {
    const r = await fetchXPosts(fallback).catch((err) => ({ items: [], errors: Object.fromEntries(fallback.map((s) => [s.id, err.message])) }));
    items.push(...r.items);
    Object.assign(errors, r.errors);
  }
  return { items, errors };
}
