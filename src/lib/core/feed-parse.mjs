// Shared RSS/Atom fetching and parsing, used by the site build and the local studio.
import { XMLParser } from 'fast-xml-parser';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  isArray: (name) => ['item', 'entry', 'link'].includes(name),
});

const text = (v) => {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return text(v[0]);
  return text(v['#text'] ?? v['@href'] ?? '');
};

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…',
};

export function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function excerpt(html, max = 220) {
  const plain = decode(html.replace(/<(script|style|figure|figcaption)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= max) return plain;
  return plain.slice(0, plain.lastIndexOf(' ', max)).replace(/[,.;:]$/, '') + '…';
}

const toIso = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
};

// Many feeds start the summary with the title again; drop that so the excerpt adds information.
function dedupeTitle(item) {
  const t = item.title.trim().replace(/(…|\.\.\.)$/, '').trim();
  let e = item.excerpt;
  if (t && e.toLowerCase().startsWith(t.toLowerCase())) e = e.slice(t.length).replace(/^[\s\-–—:|.]+/, '');
  return { ...item, excerpt: e };
}

const first = (v) => (Array.isArray(v) ? v[0] : v);
function imageOf(it) {
  const thumb = first(it['media:thumbnail'])?.['@url'];
  if (thumb) return thumb;
  const media = [].concat(it['media:content'] ?? []).find((m) => /^image\//.test(m?.['@type'] ?? '') || m?.['@medium'] === 'image');
  if (media?.['@url']) return media['@url'];
  const enc = first(it.enclosure);
  if (enc?.['@url'] && /^image\//.test(enc['@type'] ?? '')) return enc['@url'];
  return undefined;
}

export function parseFeed(xml, source, { dedupe = true, excerptMax = 220 } = {}) {
  const doc = parser.parse(xml);
  let items;
  if (doc.feed) {
    items = (doc.feed.entry ?? []).map((e) => {
      const links = e.link ?? [];
      const link = links.find((l) => !l['@rel'] || l['@rel'] === 'alternate') ?? links[0];
      const videoId = text(e['yt:videoId']);
      const media = e['media:group'];
      return {
        sourceId: source.id,
        title: decode(text(e.title)).replace(/\s+/g, ' ').trim(),
        url: text(link?.['@href']) || source.url,
        date: toIso(text(e.published) || text(e.updated)),
        excerpt: excerpt(text(e.summary) || text(e.content) || text(media?.['media:description']), excerptMax),
        thumbnail: videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : undefined,
      };
    });
  } else {
    const channel = doc.rss?.channel ?? doc['rdf:RDF'];
    if (!channel) throw new Error('not an RSS or Atom feed');
    items = (channel.item ?? doc['rdf:RDF']?.item ?? []).map((it) => ({
      sourceId: source.id,
      title: decode(text(it.title)).replace(/\s+/g, ' ').trim(),
      url: [text(it.link), text(it.guid)].find((u) => /^https?:\/\//.test(u.trim()))?.trim() || source.url,
      date: toIso(text(it.pubDate) || text(it['dc:date'])),
      excerpt: excerpt(text(it.description) || text(it['content:encoded']), excerptMax),
      thumbnail: imageOf(it),
    }));
  }
  return items
    .filter((i) => i.title && i.date)
    .map((i) => (dedupe ? dedupeTitle(i) : i))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function fetchFeed(source, limit = 20, parseOpts) {
  const res = await fetch(source.feed, {
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; feed-reader/1.0)',
      accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseFeed(await res.text(), source, parseOpts).slice(0, limit);
}
