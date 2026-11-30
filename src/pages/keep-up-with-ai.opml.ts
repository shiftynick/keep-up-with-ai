// Every source feed as OPML, so the whole kit can be imported into any RSS reader in one step.
import { site } from '../site.config';
import { sources, kindLabel } from '../lib/sources';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function GET() {
  const kinds = [...new Set(sources.filter((s) => s.feed).map((s) => s.kind))];
  const body = kinds
    .map((k) => {
      const outlines = sources
        .filter((s) => s.kind === k && s.feed)
        .map((s) => `      <outline type="rss" text="${esc(s.name)}" title="${esc(s.name)}" xmlUrl="${esc(s.feed!)}" htmlUrl="${esc(s.url)}"/>`)
        .join('\n');
      return `    <outline text="${kindLabel[k]}">\n${outlines}\n    </outline>`;
    })
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>${esc(site.name)}</title></head>
  <body>
${body}
  </body>
</opml>
`;
  return new Response(xml, { headers: { 'content-type': 'text/x-opml; charset=utf-8' } });
}
