import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { readFileSync } from 'node:fs';

// The site's public address. scripts/deploy.mjs sets SITE_URL; change the fallback when you add
// a custom domain. BASE_PATH is only needed when hosting under a subpath.
const base = (process.env.BASE_PATH ?? '/').replace(/\/?$/, '/');

// Written during the build by src/lib/feeds.ts: the date each page's content last changed.
const lastmod = (url) => {
  try {
    const map = JSON.parse(readFileSync('node_modules/.cache/kuwai/lastmod.json', 'utf8'));
    return map['/' + new URL(url).pathname.slice(base.length)];
  } catch {
    return undefined;
  }
};

export default defineConfig({
  site: process.env.SITE_URL ?? 'https://keep-up-with-ai.pages.dev',
  base,
  trailingSlash: 'ignore',
  // Keep the line breaks between text and links in templates (compression drops those spaces).
  compressHTML: false,
  integrations: [
    sitemap({
      serialize(item) {
        const lm = lastmod(item.url);
        return lm ? { ...item, lastmod: lm } : item;
      },
    }),
  ],
});
