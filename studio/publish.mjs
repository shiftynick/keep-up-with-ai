// Writes approved posts to src/data/picks.json (what the public site shows), and can
// commit and push that change so the deploy picks it up.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { approvedItems as allApproved } from './db.mjs';
import { readSources } from './sources-file.mjs';
import { updateReadme } from '../scripts/readme-list.mjs';

// Picks from sources you've since removed are left out of the published file.
const approvedItems = () => {
  const ids = new Set(readSources().map((s) => s.id));
  return allApproved().filter((i) => ids.has(i.source_id));
};

const run = promisify(execFile);
const ROOT = new URL('../', import.meta.url).pathname;
export const PICKS_PATH = new URL('../src/data/picks.json', import.meta.url).pathname;

const toPick = (i) => ({
  id: i.id,
  sourceId: i.source_id,
  title: i.title,
  url: i.url,
  date: i.date,
  excerpt: i.excerpt || '',
  ...(i.thumbnail ? { thumbnail: i.thumbnail } : {}),
  ...(i.note ? { note: i.note } : {}),
  pickedAt: i.decided_at,
});

const serialize = (list) => JSON.stringify(list, null, 2) + '\n';

export function picksState() {
  const next = serialize(approvedItems().map(toPick));
  const cur = existsSync(PICKS_PATH) ? readFileSync(PICKS_PATH, 'utf8') : '[]\n';
  const published = new Set(JSON.parse(cur).map((p) => p.id));
  const curById = Object.fromEntries(JSON.parse(cur).map((p) => [p.id, JSON.stringify(p)]));
  const approved = approvedItems().map(toPick);
  const changes =
    approved.filter((p) => curById[p.id] !== JSON.stringify(p)).length + [...published].filter((id) => !approved.some((p) => p.id === id)).length;
  return { dirty: next !== cur, changes, published };
}

export function writePicks() {
  const list = approvedItems().map(toPick);
  writeFileSync(PICKS_PATH, serialize(list));
  return list.length;
}

export async function gitState() {
  try {
    await run('git', ['rev-parse', '--is-inside-work-tree'], { cwd: ROOT });
  } catch {
    return { repo: false };
  }
  const out = async (...args) => (await run('git', args, { cwd: ROOT }).catch(() => ({ stdout: '' }))).stdout.trim();
  const remote = await out('remote');
  const branch = await out('branch', '--show-current');
  // Uncommitted edits to the curated data, and local commits not yet pushed.
  const dataDirty = !!(await out('status', '--porcelain', '--', 'src/data/sources.yaml'));
  const ahead = Number((await out('rev-list', '--count', '@{u}..HEAD')) || 0);
  return { repo: true, remote: !!remote, branch, dataDirty, ahead };
}

/** Commits picks.json, sources.yaml, stories.json and the README list, then pushes. Only called when you press Publish. */
export async function commitAndPush() {
  const g = await gitState();
  if (!g.repo) throw new Error('This folder is not a git repository yet');
  updateReadme(); // keep the README's source list in step with sources.yaml
  const files = ['src/data/picks.json', 'src/data/sources.yaml', 'README.md'];
  if (existsSync(new URL('../src/data/stories.json', import.meta.url))) files.push('src/data/stories.json');
  await run('git', ['add', ...files], { cwd: ROOT });
  const staged = (await run('git', ['diff', '--cached', '--name-only'], { cwd: ROOT })).stdout.trim();
  if (staged) await run('git', ['commit', '-m', `Update picks (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`], { cwd: ROOT });
  if (!g.remote) return { committed: !!staged, pushed: false, reason: 'no remote configured' };
  await run('git', ['push'], { cwd: ROOT, timeout: 60_000 });
  return { committed: !!staged, pushed: true };
}
