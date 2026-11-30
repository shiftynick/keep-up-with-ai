// Regenerates the source list in README.md (between the sources markers) from
// src/data/sources.yaml. Run with `npm run readme`; the studio's Publish runs it too.
import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'yaml';
import { validateSources, groupOf } from '../src/lib/core/sources-core.mjs';

const ROOT = new URL('../', import.meta.url);
const START = '<!-- sources:start -->';
const END = '<!-- sources:end -->';
const GROUPS = [
  ['read', 'Newsletters & blogs'],
  ['watch', 'YouTube'],
  ['listen', 'Podcasts'],
  ['follow', 'X accounts'],
];

const md = (s) => String(s).replace(/([\\`*_[\]|<>])/g, '\\$1');

export function renderList(sources) {
  return GROUPS.map(([g, title]) => {
    const list = sources.filter((s) => groupOf(s.kind) === g);
    if (!list.length) return null;
    const rows = list.map((s) => {
      const name = s.kind === 'x' ? `${s.name} (@${s.handle})` : s.name;
      const by = s.author && s.author !== s.name ? ` · ${md(s.author)}` : '';
      return `- **[${md(name)}](${s.url})**${by}: ${md(s.note)}`;
    });
    return `### ${title}\n\n${rows.join('\n')}`;
  })
    .filter(Boolean)
    .join('\n\n');
}

export function updateReadme() {
  const sources = validateSources(parse(readFileSync(new URL('src/data/sources.yaml', ROOT), 'utf8')));
  const path = new URL('README.md', ROOT);
  const readme = readFileSync(path, 'utf8');
  const a = readme.indexOf(START);
  const b = readme.indexOf(END);
  if (a < 0 || b < a) throw new Error(`README.md needs ${START} and ${END} markers`);
  const next = `${readme.slice(0, a + START.length)}\n\n${renderList(sources)}\n\n${readme.slice(b)}`;
  if (next !== readme) writeFileSync(path, next);
  return next !== readme;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(updateReadme() ? 'README.md source list updated' : 'README.md source list already up to date');
}
