// Keep Up With AI studio: a local-only app for curating sources and approving posts.
// Serves the UI, a small JSON API, and checks every source every 15 minutes.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import * as store from './db.mjs';
import { poll, isPolling } from './poll.mjs';
import { readSources, writeSources } from './sources-file.mjs';
import { detectSource } from './detect.mjs';
import { picksState, writePicks, gitState, commitAndPush } from './publish.mjs';
import { groupOf, slugify } from '../src/lib/core/sources-core.mjs';
import { notifyNew } from './notify.mjs';
import { settings } from './settings.mjs';
import { updateStories } from './stories.mjs';
import { readAnalytics, refreshAnalytics } from './analytics.mjs';
import { deploy } from '../scripts/deploy.mjs';

const PORT = Number(process.env.KUWAI_PORT ?? 4330);
const HOST = '127.0.0.1';
const INTERVAL_MS = Number(process.env.KUWAI_INTERVAL_MIN ?? 15) * 60_000;
const UI = new URL('./ui/', import.meta.url);
const ORIGINS = new Set([`http://${HOST}:${PORT}`, `http://localhost:${PORT}`]);

let nextPollAt = null;

function schedule() {
  const last = store.lastRun();
  const due = last ? new Date(last.finished_at).getTime() + INTERVAL_MS : Date.now();
  const wait = Math.max(5_000, due - Date.now());
  nextPollAt = new Date(Date.now() + wait).toISOString();
  setTimeout(async () => {
    await poll().catch((e) => console.error('[poll] failed', e));
    schedule();
  }, wait);
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function sourcesWithStatus() {
  const status = store.sourceStatuses();
  return readSources().map((s) => ({ ...s, group: groupOf(s.kind), status: status[s.id] ?? null }));
}

const routes = {
  'GET /api/state': async () => {
    const sources = sourcesWithStatus();
    store.pruneRemovedSources(sources.map((s) => s.id)); // catches sources removed by editing sources.yaml directly
    return {
      counts: store.counts(sources.map((s) => s.id)),
      lastRun: store.lastRun() ?? null,
      polling: isPolling(),
      nextPollAt,
      intervalMin: INTERVAL_MS / 60_000,
      sources,
      picks: (({ dirty, changes, published }) => ({ dirty, changes, publishedCount: published.size }))(picksState()),
      git: await gitState(),
    };
  },

  'GET /api/items': async (req, url) => {
    const status = url.searchParams.get('status') || 'new';
    const group = url.searchParams.get('group');
    const source = url.searchParams.get('source') || undefined;
    const kindSources = group ? readSources().filter((s) => groupOf(s.kind) === group).map((s) => s.id) : undefined;
    const { published } = picksState();
    const threads = store.threadCounts();
    const current = new Set(readSources().map((s) => s.id));
    // The inbox loads everything; other tabs load a page at a time ("Load more").
    const limit = status === 'new' ? 1000 : Math.min(Number(url.searchParams.get('limit')) || 100, 500);
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    return store
      .listItems({ status, source, kindSources, limit, offset })
      .filter((i) => current.has(i.source_id))
      .map((i) => ({ ...i, published: published.has(i.id), threadMore: (i.extra?.statusId && threads[i.extra.statusId]) || 0 }));
  },

  'PATCH /api/items/:id': async (req, url, [id]) => {
    const { status, note } = await body(req);
    if (status && !['new', 'approved', 'skipped'].includes(status)) throw Object.assign(new Error('bad status'), { status: 400 });
    const item = store.updateItem(id, { status, note: typeof note === 'string' ? note.trim() || null : undefined });
    if (!item) throw Object.assign(new Error('not found'), { status: 404 });
    return item;
  },

  'POST /api/items/bulk': async (req) => {
    const { ids, status } = await body(req);
    if (!Array.isArray(ids) || !['skipped', 'approved'].includes(status)) throw Object.assign(new Error('bad request'), { status: 400 });
    return { changed: store.bulkStatus(ids, status) };
  },

  'POST /api/poll': async () => {
    if (isPolling()) return { started: false, reason: 'already checking' };
    poll().catch((e) => console.error('[poll] failed', e));
    return { started: true };
  },

  'POST /api/sources/detect': async (req) => {
    const { input } = await body(req);
    if (!input?.trim()) throw Object.assign(new Error('Paste a URL or @handle'), { status: 400 });
    const draft = await detectSource(input);
    const existing = readSources();
    const norm = (u) => (u ?? '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    const dupe = existing.find((s) => (draft.feed && norm(s.feed) === norm(draft.feed)) || (draft.handle && s.handle?.toLowerCase() === draft.handle.toLowerCase()));
    if (dupe) throw Object.assign(new Error(`Already in your list as "${dupe.name}"`), { status: 409 });
    const taken = new Set(existing.map((s) => s.id));
    let id = draft.id;
    for (let n = 2; taken.has(id); n++) id = `${draft.id}-${n}`;
    return { ...draft, id };
  },

  'POST /api/sources': async (req) => {
    const { source, position } = await body(req);
    const list = readSources();
    const clean = cleanSource(source);
    if (!clean.id) clean.id = slugify(clean.kind === 'x' ? `x-${clean.handle}` : clean.name);
    if (position === 'top') {
      const firstOfGroup = list.findIndex((s) => groupOf(s.kind) === groupOf(clean.kind));
      list.splice(firstOfGroup < 0 ? list.length : firstOfGroup, 0, clean);
    } else list.push(clean);
    writeSources(list);
    poll({ notify: false, only: [clean.id] }).catch(() => {});
    return clean;
  },

  'PUT /api/sources/:id': async (req, url, [id]) => {
    const { source } = await body(req);
    const list = readSources();
    const i = list.findIndex((s) => s.id === id);
    if (i < 0) throw Object.assign(new Error('not found'), { status: 404 });
    list[i] = { ...cleanSource(source), id };
    writeSources(list);
    return list[i];
  },

  'POST /api/sources/:id/move': async (req, url, [id]) => {
    const { direction } = await body(req);
    const list = readSources();
    const i = list.findIndex((s) => s.id === id);
    if (i < 0) throw Object.assign(new Error('not found'), { status: 404 });
    const group = groupOf(list[i].kind);
    const step = direction === 'up' ? -1 : 1;
    let j = i + step;
    while (j >= 0 && j < list.length && groupOf(list[j].kind) !== group) j += step;
    if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
    writeSources(list);
    return { ok: true };
  },

  'DELETE /api/sources/:id': async (req, url, [id]) => {
    const list = readSources();
    const next = list.filter((s) => s.id !== id);
    if (next.length === list.length) throw Object.assign(new Error('not found'), { status: 404 });
    writeSources(next);
    return { ok: true, removedPosts: store.pruneRemovedSources(next.map((s) => s.id)) };
  },

  'GET /api/notify': async () => {
    const s = settings();
    return { ntfyTopic: s.ntfyTopic ?? null, ntfyServer: s.ntfyServer ?? 'https://ntfy.sh', studioUrl: s.studioUrl ?? null };
  },

  'POST /api/notify/test': async () => {
    await notifyNew([{ sourceId: 'test' }], [{ id: 'test', name: 'a test from the studio' }]);
    return { sent: true };
  },

  'GET /api/analytics': async () => readAnalytics() ?? { fetchedAt: null },

  'POST /api/analytics/refresh': async () => refreshAnalytics(),

  'POST /api/publish': async () => {
    const count = writePicks();
    // Tag the top stories of any day whose picks changed (Claude Haiku via the claude CLI).
    // A failure here never blocks publishing; the site just keeps the previous tags.
    const stories = await updateStories({ log: (m) => console.log(m) }).catch((e) => ({ error: e.message }));
    const git = await gitState();
    // Commit and push keep the repo in sync; the deploy to Cloudflare Pages is what updates the site.
    const pushed = git.repo ? await commitAndPush().catch((e) => ({ pushed: false, reason: e.message })) : { pushed: false, reason: 'not a git repository' };
    let deployed;
    try {
      deployed = await deploy({ log: (m) => console.log(m) });
    } catch (e) {
      deployed = { error: e.message.split('\n').slice(-3).join(' ').slice(0, 300) };
    }
    const result = { count, stories, ...pushed, deployed };
    // Grab the latest analytics while we're at it (never blocks publishing).
    refreshAnalytics().catch((e) => console.warn(`[analytics] ${e.message}`));
    return result;
  },

};

function cleanSource(s = {}) {
  const pick = (k) => (typeof s[k] === 'string' && s[k].trim() ? s[k].trim() : undefined);
  const out = { id: pick('id'), name: pick('name'), kind: pick('kind'), author: pick('author'), handle: pick('handle')?.replace(/^@/, ''), url: pick('url'), feed: pick('feed'), note: pick('note') };
  if (out.kind === 'x') delete out.feed;
  else delete out.handle;
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

function match(method, pathname) {
  for (const [key, fn] of Object.entries(routes)) {
    const [m, pattern] = key.split(' ');
    if (m !== method) continue;
    const re = new RegExp('^' + pattern.replace(/:\w+/g, '([^/]+)') + '$');
    const hit = pathname.match(re);
    if (hit) return [fn, hit.slice(1).map(decodeURIComponent)];
  }
  return null;
}

const TYPES = { '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      // Local-only API: refuse requests from other web pages (CSRF) and non-JSON writes.
      if (req.method !== 'GET') {
        // Same-origin only. Behind `tailscale serve` the page's origin is https://<machine>.ts.net:<port>,
        // which matches the Host header Tailscale forwards; another website's origin never does.
        const origin = req.headers.origin;
        const sameOrigin = origin && [`https://${req.headers.host}`, `http://${req.headers.host}`].includes(origin);
        if (origin && !ORIGINS.has(origin) && !sameOrigin) return json(res, 403, { error: 'forbidden origin' });
        if (!String(req.headers['content-type'] || '').includes('application/json')) return json(res, 415, { error: 'send JSON' });
      }
      const hit = match(req.method, url.pathname);
      if (!hit) return json(res, 404, { error: 'not found' });
      return json(res, 200, await hit[0](req, url, hit[1]));
    }
    if (url.pathname === '/') {
      // One line per page open, so remote access (e.g. over Tailscale) can be checked in the logs.
      const who = req.headers['tailscale-user-login'] ? `${req.headers['x-forwarded-for'] ?? '?'} via tailscale` : req.socket.remoteAddress;
      console.log(`[open] ${who} ${req.headers['user-agent']?.match(/iPhone|iPad|Android|Mac|Windows|Linux/)?.[0] ?? ''}`);
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!/^[\w.-]+$/.test(file)) return json(res, 404, { error: 'not found' });
    const data = await readFile(new URL(file, UI));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch (err) {
    if (err.code === 'ENOENT') return json(res, 404, { error: 'not found' });
    console.error(err);
    json(res, err.status ?? 500, { error: err.message });
  }
});

// Exit promptly on stop/restart, even mid-check (a check that's cut short just runs again next time).
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));

// Optional extra address, e.g. this machine's Tailscale IP ("100.x.y.z:4331"), for devices that
// can't resolve the .ts.net name. Set "extraListen" in studio/data/settings.json. Only ever
// use a private-network address here: the studio has no login.
const extra = settings().extraListen;
if (extra) {
  const [h, p] = extra.split(':');
  if (!/^(100\.|10\.|192\.168\.|127\.)/.test(h)) console.warn(`[studio] refusing extraListen on non-private address ${h}`);
  else
    createServer((req, res) => server.emit('request', req, res))
      .on('error', (e) => console.warn(`[studio] extraListen failed: ${e.message}`))
      .listen(Number(p), h, () => console.log(`Also listening on http://${extra}`));
}

server.listen(PORT, HOST, () => {
  console.log(`Keep Up With AI studio: http://${HOST}:${PORT} (checking every ${INTERVAL_MS / 60_000} min)`);
  schedule();
});
