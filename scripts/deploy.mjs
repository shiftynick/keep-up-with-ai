// Builds the site and uploads it to Cloudflare Pages (project "keep-up-with-ai").
// Auth comes from the Cloudflare CLI's own login: `cloudflare auth whoami` refreshes it, and
// its OAuth token is passed to wrangler. The account ID is read from CLOUDFLARE_ACCOUNT_ID or
// studio/data/settings.json (cfAccountTag).
//
//   npm run deploy
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';

const run = promisify(execFile);
const ROOT = new URL('../', import.meta.url).pathname;
export const PROJECT = 'keep-up-with-ai';
export const SITE_URL = 'https://keep-up-with-ai.pages.dev';

function accountId() {
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID;
  const p = new URL('../studio/data/settings.json', import.meta.url);
  const id = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).cfAccountTag : null;
  if (!id) throw new Error('Set CLOUDFLARE_ACCOUNT_ID or cfAccountTag in studio/data/settings.json');
  return id;
}

export async function deploy({ log = console.log } = {}) {
  const account = accountId();
  await run('cloudflare', ['auth', 'whoami'], { timeout: 30_000 }); // refresh the CLI's login if needed
  const token = JSON.parse(readFileSync(`${homedir()}/.config/cloudflare/config/default.json`, 'utf8')).oauth_token;
  if (!token) throw new Error('Cloudflare CLI is not logged in (run: cloudflare auth login)');

  const env = { ...process.env, SITE_URL: process.env.SITE_URL ?? SITE_URL };
  log('[deploy] building…');
  await run('npm', ['run', 'build'], { cwd: ROOT, env, timeout: 600_000, maxBuffer: 50 * 1024 * 1024 });

  const git = async (...a) => (await run('git', a, { cwd: ROOT }).catch(() => ({ stdout: '' }))).stdout.trim();
  const args = ['wrangler', 'pages', 'deploy', 'dist', '--project-name', PROJECT, '--branch', 'main'];
  const hash = await git('rev-parse', 'HEAD');
  if (hash) args.push('--commit-hash', hash, '--commit-message', (await git('log', '-1', '--format=%s')).slice(0, 200));
  args.push('--commit-dirty', String(!!(await git('status', '--porcelain'))));

  log('[deploy] uploading to Cloudflare Pages…');
  const { stdout } = await run('npx', args, {
    cwd: ROOT,
    env: { ...env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account },
    timeout: 600_000,
    maxBuffer: 50 * 1024 * 1024,
  });
  const url = stdout.match(/https:\/\/[^\s]+\.pages\.dev/)?.[0];
  log(`[deploy] done: ${SITE_URL}${url ? ` (this deploy: ${url})` : ''}`);
  return { url: SITE_URL, deployUrl: url };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await deploy();
}
