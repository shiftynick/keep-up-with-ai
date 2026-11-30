// Tags the top stories of each day of picks (e.g. "Gemini 4 released") using Claude Haiku
// through the Claude Code CLI in headless mode. Each day is tagged on its own, in one call
// with only that day's posts. Results go to src/data/stories.json, which the site shows as
// filter tags under each day's heading. Days whose picks haven't changed since the last run
// (with the same prompt and model) are skipped.
//
//   node studio/stories.mjs          # tag days that changed
//   node studio/stories.mjs --all    # re-tag every day (after tuning the prompt)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { parse } from 'yaml';
import { site } from '../src/site.config.ts';
import { settings } from './settings.mjs';

const ROOT = new URL('../', import.meta.url);
const PICKS = new URL('src/data/picks.json', ROOT);
const SOURCES = new URL('src/data/sources.yaml', ROOT);
export const STORIES = new URL('src/data/stories.json', ROOT);
const PROMPT = new URL('./stories-prompt.md', import.meta.url);
const MAX_STORIES = 5;

const SCHEMA = {
  type: 'object',
  properties: {
    stories: {
      type: 'array',
      maxItems: MAX_STORIES,
      items: {
        type: 'object',
        properties: {
          tag: { type: 'string' },
          kind: { type: 'string', enum: ['event', 'theme'] },
          ids: { type: 'array', items: { type: 'string' } },
        },
        required: ['tag', 'kind', 'ids'],
      },
    },
    labels: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, label: { type: 'string' } },
        required: ['id', 'label'],
      },
    },
  },
  required: ['stories', 'labels'],
};

// Same grouping as the site: the day each post was published, in the site's time zone.
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: site.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayOf = (iso) => dayFmt.format(new Date(iso));

function claude(input, model) {
  return new Promise((resolve, reject) => {
    const args = [
      '-p', '--model', model, '--tools', '', '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA),
      '--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands',
    ];
    // Run outside the project so no project instructions or memory are picked up.
    const child = execFile('claude', args, { cwd: tmpdir(), timeout: 180_000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`claude failed: ${(stderr || err.message).trim().slice(0, 300)}`));
      try {
        const out = JSON.parse(stdout);
        if (out.is_error) return reject(new Error(`claude error: ${String(out.result).slice(0, 300)}`));
        const stories = out.structured_output?.stories ?? JSON.parse(out.result).stories;
        const labels = out.structured_output?.labels ?? JSON.parse(out.result).labels ?? [];
        resolve({ stories, labels, cost: out.total_cost_usd ?? 0 });
      } catch (e) {
        reject(new Error(`unexpected claude output: ${e.message}`));
      }
    });
    child.stdin.end(input);
  });
}

export async function updateStories({ all = false, log = console.log } = {}) {
  const picks = JSON.parse(readFileSync(PICKS, 'utf8'));
  const names = Object.fromEntries((parse(readFileSync(SOURCES, 'utf8')) ?? []).map((s) => [s.id, s.name]));
  const prompt = readFileSync(PROMPT, 'utf8');
  const model = settings().storiesModel || 'haiku';
  const store = existsSync(STORIES) ? JSON.parse(readFileSync(STORIES, 'utf8')) : {};
  const prev = store.days ?? {};

  const byDay = new Map();
  for (const p of picks) {
    const d = dayOf(p.date);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(p);
  }
  const days = [...byDay.keys()].sort();

  const next = {};
  let tagged = 0;
  let skipped = 0;
  let failed = 0;
  let cost = 0;
  for (const day of days) {
    const items = byDay.get(day).sort((a, b) => a.date.localeCompare(b.date));
    const hash = createHash('sha1')
      .update(prompt + model + JSON.stringify(items.map((p) => [p.id, p.title])))
      .digest('hex')
      .slice(0, 16);
    if (!all && prev[day]?.hash === hash) {
      next[day] = prev[day];
      skipped++;
      continue;
    }
    const posts = items.map((p) => ({
      id: p.id,
      source: names[p.sourceId] ?? p.sourceId,
      title: p.title.slice(0, 300),
      excerpt: (p.excerpt || '').slice(0, 240),
    }));
    const input = `${prompt}\n\nDay: ${day}\n\nPosts:\n${JSON.stringify(posts)}`;
    try {
      const result = await claude(input, model);
      cost += result.cost;
      const valid = new Set(items.map((p) => p.id));
      const used = new Set();
      const clean = result.stories
        .map((s) => {
          const ids = [...new Set(s.ids)].filter((id) => valid.has(id) && !used.has(id));
          ids.forEach((id) => used.add(id));
          return { tag: String(s.tag).trim().replace(/[."]+$/, ''), kind: s.kind, ids };
        })
        // Themes need at least two posts; the model doesn't always follow that rule on its own.
        .filter((s) => s.tag && s.ids.length && !(s.kind === 'theme' && s.ids.length < 2))
        .map(({ tag, ids }) => ({ tag, ids }))
        .slice(0, MAX_STORIES);
      // A few words per post saying what it is, shown above the post in the site's lists.
      const labels = {};
      for (const l of result.labels ?? []) {
        const text = String(l.label ?? '').trim().replace(/[.:]+$/, '');
        if (valid.has(l.id) && text && text.length <= 60) labels[l.id] = text;
      }
      next[day] = { hash, stories: clean, labels };
      tagged++;
      log(`[stories] ${day}: ${clean.map((s) => `${s.tag} (${s.ids.length})`).join(', ') || 'no stories'}; ${Object.keys(labels).length}/${items.length} labels`);
    } catch (err) {
      failed++;
      if (prev[day]) next[day] = prev[day]; // keep the old tags rather than losing them
      log(`[stories] ${day}: ${err.message}`);
    }
  }

  const out = { model, days: next };
  const changed = JSON.stringify(out) !== JSON.stringify(store);
  if (changed) writeFileSync(STORIES, JSON.stringify(out, null, 2) + '\n');
  log(`[stories] ${tagged} tagged, ${skipped} unchanged, ${failed} failed, $${cost.toFixed(4)}`);
  return { tagged, skipped, failed, cost, changed };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await updateStories({ all: process.argv.includes('--all') });
}
