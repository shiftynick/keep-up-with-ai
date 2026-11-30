import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Netlify sets URL to the site's primary address (your custom domain once connected).
// SITE_URL overrides it; BASE_PATH is only needed when hosting under a subpath.
const base = (process.env.BASE_PATH ?? '/').replace(/\/?$/, '/');

export default defineConfig({
  site: process.env.SITE_URL ?? process.env.URL ?? 'https://keepupwithai.org',
  base,
  trailingSlash: 'ignore',
  integrations: [sitemap()],
});
