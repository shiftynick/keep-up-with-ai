import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { readFileSync } from 'node:fs';

// Netlify sets URL to the site's primary address (your custom domain once connected).
// SITE_URL overrides it; BASE_PATH is only needed when hosting under a subpath.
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
  site: process.env.SITE_URL ?? process.env.URL ?? 'https://keep-up-with-ai.netlify.app',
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
