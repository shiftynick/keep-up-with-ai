// Groups published picks into days (in the curator's time zone) for the daily pages.
import { site } from '../site.config';
import type { Item } from './feeds';

const keyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: site.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });

/** The moment a pick went on the site (falls back to the post's own date). */
export const pickTime = (p: Item) => p.pickedAt ?? p.date;

/** YYYY-MM-DD in the site's time zone. */
export const dayKey = (iso: string) => keyFmt.format(new Date(iso));

const asDate = (key: string) => new Date(`${key}T12:00:00Z`);
export const dayLabel = (key: string) =>
  asDate(key).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
export const dayShort = (key: string) => asDate(key).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
export const monthLabel = (key: string) => asDate(key).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });

export interface Day {
  key: string;
  items: Item[];
}

/** Newest day first; within a day, newest post first. */
export function groupByDay(picks: Item[]): Day[] {
  const map = new Map<string, Item[]>();
  for (const p of picks) {
    const k = dayKey(pickTime(p));
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(p);
  }
  return [...map.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, items]) => ({ key, items: items.sort((a, b) => b.date.localeCompare(a.date)) }));
}
