// Local SQLite store for everything the poller has seen and what you decided about it.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const DIR = new URL('./data/', import.meta.url);
mkdirSync(DIR, { recursive: true });
export const db = new DatabaseSync(new URL('studio.db', DIR).pathname);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    date TEXT NOT NULL,
    excerpt TEXT,
    thumbnail TEXT,
    extra TEXT,
    status TEXT NOT NULL DEFAULT 'new',   -- new | approved | skipped | old | thread (X thread continuation, hidden)
    note TEXT,
    first_seen TEXT NOT NULL,
    decided_at TEXT
  );
  CREATE INDEX IF NOT EXISTS items_status_date ON items(status, date DESC);
  CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    new_count INTEGER DEFAULT 0,
    errors TEXT
  );
  CREATE TABLE IF NOT EXISTS source_status (
    source_id TEXT PRIMARY KEY,
    last_ok TEXT,
    last_error TEXT,
    last_error_at TEXT,
    last_count INTEGER
  );
`);

export const itemId = (url) => createHash('sha1').update(url).digest('hex').slice(0, 16);

const insert = db.prepare(`INSERT OR IGNORE INTO items (id, source_id, title, url, date, excerpt, thumbnail, extra, status, first_seen)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

/** Inserts unseen items. Posts older than `oldAfterDays` go straight to "old" so the first run doesn't flood the inbox. */
export function addItems(items, { oldAfterDays = 3 } = {}) {
  const now = new Date().toISOString();
  const cutoff = Date.now() - oldAfterDays * 864e5;
  const fresh = [];
  for (const i of items) {
    const status = i.status ?? (new Date(i.date).getTime() < cutoff ? 'old' : 'new');
    const r = insert.run(itemId(i.url), i.sourceId, i.title, i.url, i.date, i.excerpt ?? '', i.thumbnail ?? null, i.extra ? JSON.stringify(i.extra) : null, status, now);
    if (r.changes && status === 'new') fresh.push(i);
  }
  return fresh;
}

export function setSourceStatus(id, { ok, error, count }) {
  const now = new Date().toISOString();
  if (ok) {
    db.prepare(`INSERT INTO source_status (source_id, last_ok, last_error, last_error_at, last_count) VALUES (?, ?, NULL, NULL, ?)
      ON CONFLICT(source_id) DO UPDATE SET last_ok = excluded.last_ok, last_error = NULL, last_error_at = NULL, last_count = excluded.last_count`).run(id, now, count ?? 0);
  } else {
    db.prepare(`INSERT INTO source_status (source_id, last_error, last_error_at) VALUES (?, ?, ?)
      ON CONFLICT(source_id) DO UPDATE SET last_error = excluded.last_error, last_error_at = excluded.last_error_at`).run(id, error, now);
  }
}

const row = (r) => r && { ...r, extra: r.extra ? JSON.parse(r.extra) : null };

export function listItems({ status = 'new', kindSources, source, limit = 300, offset = 0 } = {}) {
  const where = ['status = ?'];
  const args = [status];
  if (source) { where.push('source_id = ?'); args.push(source); }
  if (kindSources) { where.push(`source_id IN (${kindSources.map(() => '?').join(',') || "''"})`); args.push(...kindSources); }
  const order = status === 'new' ? 'date DESC' : 'COALESCE(decided_at, date) DESC';
  return db.prepare(`SELECT * FROM items WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, limit, offset).map(row);
}

/** Posts per status, counting only sources still in the list (when given). */
export function counts(sourceIds) {
  const sql = sourceIds
    ? 'SELECT status, COUNT(*) n FROM items WHERE source_id IN (SELECT value FROM json_each(?)) GROUP BY status'
    : 'SELECT status, COUNT(*) n FROM items GROUP BY status';
  const rows = sourceIds ? db.prepare(sql).all(JSON.stringify(sourceIds)) : db.prepare(sql).all();
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

export function updateItem(id, { status, note }) {
  const cur = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!cur) return null;
  const nextStatus = status ?? cur.status;
  const decided = status && status !== cur.status ? (status === 'new' ? null : new Date().toISOString()) : cur.decided_at;
  db.prepare('UPDATE items SET status = ?, note = ?, decided_at = ? WHERE id = ?').run(nextStatus, note !== undefined ? note : cur.note, decided, id);
  return row(db.prepare('SELECT * FROM items WHERE id = ?').get(id));
}

export function bulkStatus(ids, status) {
  const stmt = db.prepare('UPDATE items SET status = ?, decided_at = ? WHERE id = ? AND status = ?');
  const now = new Date().toISOString();
  let n = 0;
  for (const id of ids) n += stmt.run(status, now, id, 'new').changes;
  return n;
}

export function approvedItems() {
  return db.prepare("SELECT * FROM items WHERE status = 'approved' ORDER BY date DESC").all().map(row);
}

/** Drops unreviewed posts (and check status) for sources no longer in the list. Approved and skipped posts are kept. */
export function pruneRemovedSources(keepIds) {
  const keep = JSON.stringify([...keepIds]);
  const items = db.prepare("DELETE FROM items WHERE status IN ('new', 'old') AND source_id NOT IN (SELECT value FROM json_each(?))").run(keep).changes;
  db.prepare('DELETE FROM source_status WHERE source_id NOT IN (SELECT value FROM json_each(?))').run(keep);
  return items;
}

export const sourceHasItems = (sourceId) => !!db.prepare('SELECT 1 FROM items WHERE source_id = ? LIMIT 1').get(sourceId);

/** On a source's first check, its newest post goes to the inbox even if it's older than the backlog cutoff. */
export function keepNewestOnFirstCheck(sourceId, items) {
  if (!items.length || sourceHasItems(sourceId)) return items;
  const newest = items.reduce((a, b) => (b.date > a.date ? b : a));
  newest.status ??= 'new';
  return items;
}

export const hasItem = (url) => !!db.prepare('SELECT 1 FROM items WHERE id = ?').get(itemId(url));

/** Thread root (status id) for a known X post, by its status id. */
export function threadRootOf(statusId) {
  const r = db.prepare("SELECT status, json_extract(extra, '$.threadRoot') root FROM items WHERE json_extract(extra, '$.statusId') = ?").get(statusId);
  if (!r) return null;
  return r.status === 'thread' ? r.root : statusId;
}

/** X posts in the inbox that were never checked for being a thread continuation. */
export function uncheckedXItems(sourceIds) {
  if (!sourceIds.length) return [];
  return db
    .prepare(`SELECT * FROM items WHERE status = 'new' AND source_id IN (SELECT value FROM json_each(?)) AND COALESCE(json_extract(extra, '$.replyChecked'), 0) = 0`)
    .all(JSON.stringify(sourceIds))
    .map(row);
}

export function saveClassification(item) {
  db.prepare('UPDATE items SET status = ?, extra = ? WHERE id = ?').run(item.status, JSON.stringify(item.extra), item.id);
}

/** Number of hidden thread parts under each thread root (by status id). */
export function threadCounts() {
  return Object.fromEntries(
    db.prepare("SELECT json_extract(extra, '$.threadRoot') root, COUNT(*) n FROM items WHERE status = 'thread' GROUP BY 1").all().map((r) => [r.root, r.n]),
  );
}

export function sourceStatuses() {
  return Object.fromEntries(db.prepare('SELECT * FROM source_status').all().map((r) => [r.source_id, r]));
}

export function startRun() {
  return Number(db.prepare('INSERT INTO runs (started_at) VALUES (?)').run(new Date().toISOString()).lastInsertRowid);
}
export function finishRun(id, newCount, errors) {
  db.prepare('UPDATE runs SET finished_at = ?, new_count = ?, errors = ? WHERE id = ?').run(new Date().toISOString(), newCount, JSON.stringify(errors), id);
}
export function lastRun() {
  const r = db.prepare('SELECT * FROM runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1').get();
  return r && { ...r, errors: JSON.parse(r.errors || '{}') };
}
