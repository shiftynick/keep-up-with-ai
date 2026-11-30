// Fetches every source's RSS/Atom feed once per build (for the per-source pages and as a
// fallback stream). A feed that fails is logged and skipped, so one dead source never
// breaks the site.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fetchFeed } from './core/feed-parse.mjs';
import { sources } from './sources';
import { site } from '../site.config';
import picksJson from '../data/picks.json';

export interface Item {
  sourceId: string;
  title: string;
  url: string;
  date: string; // ISO
  excerpt: string;
  thumbnail?: string;
  note?: string; // curator's comment (picks only)
  pickedAt?: string; // when it was approved (picks only)
}

export interface FeedResult {
  items: Item[];
  bySource: Record<string, Item[]>;
  failed: string[];
  fetchedAt: string;
}

// In `astro dev`, reuse results for 30 minutes so reloads stay fast.
const CACHE_DIR = 'node_modules/.cache/kuwai';
const CACHE_FILE = `${CACHE_DIR}/feeds.json`;
const CACHE_MS = 30 * 60 * 1000;

async function fetchAll(): Promise<FeedResult> {
  if (import.meta.env.DEV && existsSync(CACHE_FILE) && Date.now() - statSync(CACHE_FILE).mtimeMs < CACHE_MS) {
    return JSON.parse(readFileSync(CACHE_FILE, 'utf8'));
  }

  const withFeeds = sources.filter((s) => s.feed);
  const failed: string[] = [];
  const results = await Promise.all(
    withFeeds.map(async (s) => {
      try {
        return [s.id, (await fetchFeed(s, site.perSource)) as Item[]] as const;
      } catch (err) {
        console.warn(`[feeds] ${s.id}: ${(err as Error).message}`);
        failed.push(s.id);
        return [s.id, [] as Item[]] as const;
      }
    }),
  );

  const bySource = Object.fromEntries(results) as Record<string, Item[]>;
  const items = results
    .flatMap(([, list]) => list)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, site.streamLimit);

  const result = { items, bySource, failed, fetchedAt: new Date().toISOString() };

  // Last-changed dates for the sitemap (read by astro.config.mjs).
  const lastmod: Record<string, string> = { '/': newestPick ?? items[0]?.date ?? result.fetchedAt };
  for (const [id, list] of Object.entries(bySource)) {
    const dates = [list[0]?.date, ...picks.filter((p) => p.sourceId === id).map((p) => p.pickedAt ?? p.date)].filter(Boolean) as string[];
    if (dates.length) lastmod[`/s/${id}/`] = dates.sort().at(-1)!;
  }
  for (const p of picks) {
    const page = `/picks/${dayOf(p)}/`;
    const t = p.pickedAt ?? p.date;
    if (!lastmod[page] || t > lastmod[page]) lastmod[page] = t;
    if (!lastmod['/picks/'] || t > lastmod['/picks/']) lastmod['/picks/'] = t;
  }
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(`${CACHE_DIR}/lastmod.json`, JSON.stringify(lastmod));
  console.log(`[feeds] ${withFeeds.length - failed.length}/${withFeeds.length} feeds ok, ${items.length} items`);

  if (import.meta.env.DEV) {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(CACHE_FILE, JSON.stringify(result));
  }
  return result;
}

let pending: Promise<FeedResult> | undefined;
export const getFeeds = () => (pending ??= fetchAll());

// Posts you approved in the studio and published. Only picks from sources still in the
// list are shown.
const known = new Set(sources.map((s) => s.id));
const pickDay = new Intl.DateTimeFormat('en-CA', { timeZone: site.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayOf = (p: Item) => pickDay.format(new Date(p.date)); // the day the post was published
export const picks: Item[] = (picksJson as Item[])
  .filter((p) => known.has(p.sourceId))
  .sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || b.date.localeCompare(a.date));

export const newestPick = picks.map((p) => p.pickedAt ?? p.date).sort().at(-1);

/** The public stream: your picks, or the automatic stream until you've published any. */
export async function getStream(): Promise<{ items: Item[]; curated: boolean; updatedAt: string }> {
  await getFeeds(); // also records sitemap dates
  if (picks.length) return { items: picks.slice(0, site.streamLimit), curated: true, updatedAt: newestPick! };
  const { items, fetchedAt } = await getFeeds();
  return { items, curated: false, updatedAt: fetchedAt };
}
