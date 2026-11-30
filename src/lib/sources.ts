import { parse } from 'yaml';
import sourcesYaml from '../data/sources.yaml?raw';
import { validateSources, kindLabel as labels, groupOf as group } from './core/sources-core.mjs';

export type Kind = 'newsletter' | 'blog' | 'youtube' | 'podcast' | 'x';

export interface Source {
  id: string;
  name: string;
  kind: Kind;
  url: string;
  note: string;
  author?: string;
  feed?: string;
  handle?: string;
}

export const kindLabel = labels as Record<Kind, string>;
export const groupOf = group as (k: Kind) => 'read' | 'watch' | 'listen' | 'follow';

export const sources = validateSources(parse(sourcesYaml)) as Source[];

export const groups = [
  { id: 'read', title: 'Newsletters & blogs', kinds: ['newsletter', 'blog'] as Kind[] },
  { id: 'watch', title: 'YouTube', kinds: ['youtube'] as Kind[] },
  { id: 'listen', title: 'Podcasts', kinds: ['podcast'] as Kind[] },
  { id: 'follow', title: 'X / Twitter', kinds: ['x'] as Kind[] },
].map((g) => ({ ...g, sources: sources.filter((s) => g.kinds.includes(s.kind)) }));
