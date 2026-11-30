// Pulls the site's Cloudflare Web Analytics numbers into the studio. Uses the Cloudflare
// CLI's own login: running `cloudflare auth whoami` refreshes its OAuth token, which is then
// read from the CLI's config and sent to Cloudflare's GraphQL Analytics API. The account and
// site tags live in studio/data/settings.json (cfAccountTag, cfSiteTag).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { settings } from './settings.mjs';

const run = promisify(execFile);
const OUT = new URL('./data/analytics.json', import.meta.url);
const CF_CONFIG = `${homedir()}/.config/cloudflare/config/default.json`;

const QUERY = `query ($account: string!, $site: string!, $d7: Time!, $d30: Time!, $end: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    byDay: rumPageloadEventsAdaptiveGroups(limit: 31, filter: { siteTag: $site, datetime_geq: $d30, datetime_lt: $end }, orderBy: [date_ASC]) { count sum { visits } dimensions { date } }
    pages: rumPageloadEventsAdaptiveGroups(limit: 12, filter: { siteTag: $site, datetime_geq: $d7, datetime_lt: $end }, orderBy: [count_DESC]) { count dimensions { requestPath } }
    referrers: rumPageloadEventsAdaptiveGroups(limit: 10, filter: { siteTag: $site, datetime_geq: $d7, datetime_lt: $end }, orderBy: [count_DESC]) { count dimensions { refererHost } }
    countries: rumPageloadEventsAdaptiveGroups(limit: 10, filter: { siteTag: $site, datetime_geq: $d7, datetime_lt: $end }, orderBy: [count_DESC]) { count dimensions { countryName } }
    devices: rumPageloadEventsAdaptiveGroups(limit: 5, filter: { siteTag: $site, datetime_geq: $d7, datetime_lt: $end }, orderBy: [count_DESC]) { count dimensions { deviceType } }
  } }
}`;

export function readAnalytics() {
  return existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
}

export async function refreshAnalytics() {
  const { cfAccountTag: account, cfSiteTag: site } = settings();
  if (!account || !site) throw new Error('Set cfAccountTag and cfSiteTag in studio/data/settings.json');
  await run('cloudflare', ['auth', 'whoami'], { timeout: 30_000 }); // refreshes the CLI's login if it expired
  const token = JSON.parse(readFileSync(CF_CONFIG, 'utf8')).oauth_token;
  if (!token) throw new Error('Cloudflare CLI is not logged in (run: cloudflare auth login)');

  const end = new Date();
  const ago = (days) => new Date(end - days * 864e5).toISOString();
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { account, site, d7: ago(7), d30: ago(30), end: end.toISOString() } }),
    signal: AbortSignal.timeout(30_000),
  });
  const json = await res.json();
  if (!res.ok || json.errors?.length) throw new Error(json.errors?.[0]?.message ?? `HTTP ${res.status}`);
  const a = json.data.viewer.accounts[0];
  const rows = (g, key) => g.map((r) => ({ name: r.dimensions[key] || '(none)', views: r.count }));

  // Fill missing days with zeros so the chart has one bar per day.
  const counts = Object.fromEntries(a.byDay.map((r) => [r.dimensions.date, { views: r.count, visits: r.sum.visits }]));
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(end - i * 864e5).toISOString().slice(0, 10);
    days.push({ date: d, ...(counts[d] ?? { views: 0, visits: 0 }) });
  }

  // Totals come from the daily rows so every number on the page agrees (Cloudflare samples
  // each query separately, so separate total queries can disagree slightly).
  const sum = (list) => list.reduce((t, d) => ({ views: t.views + d.views, visits: t.visits + d.visits }), { views: 0, visits: 0 });
  const data = {
    fetchedAt: end.toISOString(),
    totals: { day: sum(days.slice(-1)), week: sum(days.slice(-7)), month: sum(days) },
    days,
    pages: rows(a.pages, 'requestPath'),
    referrers: rows(a.referrers, 'refererHost'),
    countries: rows(a.countries, 'countryName'),
    devices: rows(a.devices, 'deviceType'),
  };
  writeFileSync(OUT, JSON.stringify(data, null, 2));
  return data;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const d = await refreshAnalytics();
  console.log(JSON.stringify(d.totals));
}
