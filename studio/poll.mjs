// One check of every source: RSS/Atom feeds in parallel, then X profiles in a headless browser.
import { execFile } from 'node:child_process';
import { fetchFeed } from '../src/lib/core/feed-parse.mjs';
import { fetchXSources } from './x-source.mjs';
import { readSources } from './sources-file.mjs';
import { addItems, keepNewestOnFirstCheck, setSourceStatus, startRun, finishRun, pruneRemovedSources, hasItem, threadRootOf, uncheckedXItems, saveClassification } from './db.mjs';
import { classifyThreads } from './x-threads.mjs';

let running = null;
export const isPolling = () => !!running;

export function poll({ notify = true, only } = {}) {
  running ??= doPoll({ notify, only }).finally(() => (running = null));
  return running;
}

async function doPoll({ notify, only }) {
  const run = startRun();
  const errors = {};
  const fresh = [];
  let sources = readSources();
  pruneRemovedSources(sources.map((s) => s.id));
  if (only) sources = sources.filter((s) => only.includes(s.id));

  await Promise.all(
    sources.filter((s) => s.feed).map(async (s) => {
      try {
        const items = await fetchFeed(s, 20);
        fresh.push(...addItems(keepNewestOnFirstCheck(s.id, items)));
        setSourceStatus(s.id, { ok: true, count: items.length });
      } catch (err) {
        errors[s.id] = err.message;
        setSourceStatus(s.id, { ok: false, error: err.message });
      }
    }),
  );

  const xSources = sources.filter((s) => s.kind === 'x' && s.handle);
  if (xSources.length && process.env.KUWAI_SKIP_X !== '1') {
    try {
      const { items, errors: xErr } = await fetchXSources(xSources);
      // Oldest first, so a thread's first post is stored before its replies.
      const unseen = items.filter((i) => !hasItem(i.url)).sort((a, b) => a.date.localeCompare(b.date));
      const seenNow = new Map();
      await classifyThreads(unseen, (id) => seenNow.get(id) ?? threadRootOf(id));
      for (const s of xSources) keepNewestOnFirstCheck(s.id, unseen.filter((i) => i.sourceId === s.id && i.status !== 'thread'));
      for (const i of unseen) {
        const sid = i.extra?.statusId;
        if (sid) seenNow.set(sid, i.status === 'thread' ? i.extra.threadRoot : sid);
        fresh.push(...addItems([i]));
      }
      // Inbox posts from before thread detection existed, or whose lookup failed last time.
      const unchecked = uncheckedXItems(xSources.map((s) => s.id));
      if (unchecked.length) {
        await classifyThreads(unchecked.sort((a, b) => a.date.localeCompare(b.date)), (id) => threadRootOf(id));
        unchecked.forEach(saveClassification);
      }
      for (const s of xSources) {
        if (xErr[s.id]) { errors[s.id] = xErr[s.id]; setSourceStatus(s.id, { ok: false, error: xErr[s.id] }); }
        else setSourceStatus(s.id, { ok: true, count: items.filter((i) => i.sourceId === s.id).length });
      }
    } catch (err) {
      for (const s of xSources) { errors[s.id] = err.message; setSourceStatus(s.id, { ok: false, error: err.message }); }
    }
  }

  finishRun(run, fresh.length, errors);
  console.log(`[poll] ${new Date().toISOString()} ${fresh.length} new, ${Object.keys(errors).length} errors`);
  if (notify && fresh.length) {
    const names = [...new Set(fresh.map((i) => sources.find((s) => s.id === i.sourceId)?.name))].slice(0, 4).join(', ');
    execFile('notify-send', ['-a', 'Keep Up With AI', `${fresh.length} new post${fresh.length === 1 ? '' : 's'} to review`, `From ${names}. Open http://127.0.0.1:4330`], () => {});
  }
  return { newCount: fresh.length, errors };
}
