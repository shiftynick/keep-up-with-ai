// Shared by the site build and the local studio: what a source is, how to validate the
// list, and how to write it back to sources.yaml.
import { stringify } from 'yaml';

export const KINDS = ['newsletter', 'blog', 'youtube', 'podcast', 'x'];

export const kindLabel = { newsletter: 'Newsletter', blog: 'Blog', youtube: 'YouTube', podcast: 'Podcast', x: 'X' };

export const groupOf = (k) => (k === 'youtube' ? 'watch' : k === 'podcast' ? 'listen' : k === 'x' ? 'follow' : 'read');

const FIELDS = ['id', 'name', 'kind', 'author', 'handle', 'url', 'feed', 'note'];

/** Throws a readable error for the first invalid entry. */
export function validateSources(raw) {
  if (!Array.isArray(raw)) throw new Error('sources.yaml must be a list');
  const seen = new Set();
  return raw.map((s, i) => {
    const where = `sources.yaml entry ${i + 1} (${s?.id ?? s?.name ?? '?'})`;
    for (const f of ['id', 'name', 'kind', 'url', 'note']) {
      if (!s?.[f]) throw new Error(`${where}: missing "${f}"`);
    }
    if (!KINDS.includes(s.kind)) throw new Error(`${where}: kind must be one of ${KINDS.join(', ')}`);
    if (!/^[a-z0-9-]+$/.test(s.id)) throw new Error(`${where}: id must be lowercase letters, digits and dashes`);
    if (s.kind === 'x' && !s.handle) throw new Error(`${where}: X sources need a "handle"`);
    if (seen.has(s.id)) throw new Error(`${where}: duplicate id`);
    seen.add(s.id);
    return s;
  });
}

export const SOURCES_HEADER = `# The curated list. Edit here or in the local studio (npm run studio).
#
# kind:  newsletter | blog | youtube | podcast | x
# feed:  RSS/Atom URL. Sources with a feed are checked for new posts.
#        YouTube: https://www.youtube.com/feeds/videos.xml?channel_id=<UC... id>
#        X has no feed; the studio reads X profiles with a headless browser.
# note:  one line on why it's worth following. This is what readers (and search
#        engines) see, so write it in your own voice.
`;

export function serializeSources(list) {
  const clean = list.map((s) => Object.fromEntries(FIELDS.filter((f) => s[f]).map((f) => [f, s[f]])));
  const body = clean.map((s) => stringify([s], { lineWidth: 0 }).trimEnd()).join('\n\n');
  return `${SOURCES_HEADER}\n${body}\n`;
}

export function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'source';
}
