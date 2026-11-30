// Reads recent posts from public X profiles with a headless Chromium, logged out.
// No account, no cookies, nothing touches your own browser. X can change its markup or
// throttle logged-out views at any time, so failures are reported per account and the
// rest of the poll carries on. Swap this module out if you move to an API.
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser'];
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

// X post IDs are snowflakes: the top bits are milliseconds since the Twitter epoch.
const snowflakeDate = (id) => new Date(Number(BigInt(id) >> 22n) + 1288834974657).toISOString();

const clip = (s, n) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n) > n * 0.6 ? s.lastIndexOf(' ', n) : n) + '…');

async function readProfile(page, source) {
  const handle = source.handle.replace(/^@/, '');
  await page.goto(`https://x.com/${handle}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.waitForSelector('article', { timeout: 25_000 });
  await page.waitForTimeout(1500);

  const raw = await page.$$eval(
    'article',
    (articles, handle) =>
      articles.map((a) => {
        // An article can contain a quoted post; the outer post's own link comes first.
        const own = [...a.querySelectorAll('a[href*="/status/"]')]
          .map((l) => l.getAttribute('href'))
          .find((h) => new RegExp(`^/${handle}/status/\\d+$`, 'i').test(h));
        const anyStatus = [...a.querySelectorAll('a[href*="/status/"]')]
          .map((l) => l.getAttribute('href'))
          .find((h) => /^\/[^/]+\/status\/\d+$/.test(h));
        const textEl = a.querySelector('div[lang]');
        const img = a.querySelector('img[src*="pbs.twimg.com/media"], img[src*="pbs.twimg.com/ext_tw_video_thumb"], img[src*="pbs.twimg.com/amplify_video_thumb"]');
        const head = a.innerText.split('\n').slice(0, 4).join(' ');
        return {
          own,
          anyStatus,
          text: textEl ? textEl.innerText : '',
          image: img?.getAttribute('src') ?? null,
          pinned: /^Pinned/.test(a.innerText),
          repost: / reposted$/m.test(head),
          nested: !!a.parentElement?.closest('article'),
        };
      }),
    handle,
  );

  const seen = new Set();
  const items = [];
  for (const r of raw) {
    if (r.nested) continue; // quoted post inside another article
    const href = r.own ?? (r.repost ? r.anyStatus : null);
    if (!href) continue;
    const id = href.split('/').pop();
    if (seen.has(id)) continue;
    seen.add(id);
    const text = r.text.replace(/\s+\n/g, '\n').replace(/\s*Show more$/, '').trim();
    const oneLine = text.replace(/\s+/g, ' ');
    items.push({
      sourceId: source.id,
      title: clip(oneLine || '(post with media)', 400),
      excerpt: '',
      url: `https://x.com${href}`,
      date: snowflakeDate(id),
      thumbnail: r.image ? r.image.replace(/name=\w+/, 'name=small') : undefined,
      extra: { pinned: r.pinned, repost: r.repost, text },
    });
  }
  return items;
}

/** @returns {Promise<{items: any[], errors: Record<string,string>}>} */
export async function fetchXPosts(sources) {
  const executablePath = BROWSERS.find((p) => p && existsSync(p));
  if (!executablePath) return { items: [], errors: Object.fromEntries(sources.map((s) => [s.id, 'No Chromium found (set CHROMIUM_PATH)'])) };

  const browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ userAgent: UA, viewport: { width: 1200, height: 2400 }, locale: 'en-US' });
  await context.route('**/*', (route) => (['font', 'media'].includes(route.request().resourceType()) ? route.abort() : route.continue()));
  const items = [];
  const errors = {};
  try {
    for (const source of sources) {
      const page = await context.newPage();
      try {
        const got = await readProfile(page, source);
        if (!got.length) throw new Error('no posts found (X may be limiting logged-out views)');
        items.push(...got);
      } catch (err) {
        errors[source.id] = err.message.split('\n')[0];
      } finally {
        await page.close();
      }
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2000)); // be gentle
    }
  } finally {
    await browser.close();
  }
  return { items, errors };
}
