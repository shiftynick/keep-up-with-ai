// Reads and writes src/data/sources.yaml, the single source of truth shared with the site.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { parse } from 'yaml';
import { validateSources, serializeSources } from '../src/lib/core/sources-core.mjs';

export const SOURCES_PATH = new URL('../src/data/sources.yaml', import.meta.url).pathname;

export const readSources = () => validateSources(parse(readFileSync(SOURCES_PATH, 'utf8')));

export function writeSources(list) {
  const valid = validateSources(list); // throws before anything is written
  const tmp = `${SOURCES_PATH}.tmp`;
  writeFileSync(tmp, serializeSources(valid));
  renameSync(tmp, SOURCES_PATH);
  return valid;
}
