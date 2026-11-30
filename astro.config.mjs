import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// SITE_URL and BASE_PATH are set by the deploy workflow. Change the defaults once you have a domain.
const base = (process.env.BASE_PATH ?? '/').replace(/\/?$/, '/');

export default defineConfig({
  site: process.env.SITE_URL ?? 'https://keepupwithai.org',
  base,
  trailingSlash: 'ignore',
  integrations: [sitemap()],
});
