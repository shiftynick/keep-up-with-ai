// Checks src/data/sources.yaml: validates every entry, then fetches the feed of each
// source. Feed failures fail the check only for sources that are new or changed compared
// with the base branch (so a contributor's broken link is caught, but an existing source
// having a bad day doesn't block unrelated pull requests).
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parse } from 'yaml';
import { validateSources } from '../src/lib/core/sources-core.mjs';
import { fetchFeed } from '../src/lib/core/feed-parse.mjs';

const base = process.env.BASE_REF ?? 'origin/main';
let sources;
try {
  sources = validateSources(parse(readFileSync(new URL('../src/data/sources.yaml', import.meta.url), 'utf8')));
} catch (err) {
  console.error(`✗ ${err.message}`);
  process.exit(1);
}
console.log(`✓ ${sources.length} sources are valid`);

let baseById = new Map();
try {
  const old = parse(execFileSync('git', ['show', `${base}:src/data/sources.yaml`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  baseById = new Map((old ?? []).map((s) => [s.id, JSON.stringify(s)]));
} catch {
  console.log(`(no ${base} to compare against; treating every source as new)`);
}
const changed = (s) => baseById.get(s.id) !== JSON.stringify(s);

let failed = 0;
for (const s of sources) {
  if (s.kind === 'x') {
    if (changed(s)) console.log(`• ${s.id}: X account @${s.handle} (not fetched; X has no public feed)`);
    continue;
  }
  if (!s.feed) continue;
  try {
    const items = await fetchFeed(s, 3);
    if (!items.length) throw new Error('feed has no posts');
    if (changed(s)) console.log(`✓ ${s.id}: feed OK, latest "${items[0].title}" (${items[0].date.slice(0, 10)})`);
  } catch (err) {
    const blocking = changed(s);
    if (blocking) failed++;
    console.log(`${blocking ? '✗' : '!'} ${s.id}: ${err.message}${blocking ? '' : ' (existing source, not blocking)'}`);
  }
}
if (failed) {
  console.error(`\n${failed} new or changed source${failed === 1 ? '' : 's'} could not be fetched.`);
  process.exit(1);
}
console.log('\nAll new and changed sources look good.');
