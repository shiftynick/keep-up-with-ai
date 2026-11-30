// One check of every source: RSS/Atom feeds in parallel, then X profiles in a headless browser.
import { execFile } from 'node:child_process';
import { fetchFeed } from '../src/lib/core/feed-parse.mjs';
import { fetchXSources } from './x-source.mjs';
import { readSources } from './sources-file.mjs';
import { addItems, setSourceStatus, startRun, finishRun, pruneRemovedSources } from './db.mjs';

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
        fresh.push(...addItems(items));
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
      fresh.push(...addItems(items));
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
