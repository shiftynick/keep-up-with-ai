// The combined stream as one RSS feed, so people can follow the whole kit in their reader.
import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { site } from '../site.config';
import { sources } from '../lib/sources';
import { getStream } from '../lib/feeds';

export async function GET(context: APIContext) {
  const { items } = await getStream();
  const name = (id: string) => sources.find((s) => s.id === id)?.name ?? id;
  return rss({
    title: `${site.name}: latest picks`,
    description: site.description,
    site: context.site!,
    items: items.map((i) => ({
      title: `${i.title} (${name(i.sourceId)})`,
      link: i.url,
      pubDate: new Date(i.date),
      description: [i.note, i.excerpt].filter(Boolean).join('\n\n'),
      author: name(i.sourceId),
    })),
  });
}
