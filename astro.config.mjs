import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import vercel from '@astrojs/vercel';
import optimizeImages from './src/integrations/optimize-images.mjs';

// https://astro.build/config
export default defineConfig({
  // The ONLY place the site's domain lives — canonical URLs, og:url and the
  // sitemap all derive from it. Going live on the real domain = change this
  // line (plus adding the domain in Vercel).
  site: 'https://v7.vc',
  // Static site; only /api/deck-upload runs on demand (Vercel function).
  adapter: vercel(),
  integrations: [sitemap({ filter: (page) => !page.includes('/api/') }), optimizeImages()],
  // Warm every internal link on hover/touch, so by the time the 0.55s exit
  // animation finishes the next page is already in cache and swaps instantly
  // instead of starting its download only after the animation.
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  // Old project URLs (left over from the Framer template) keep working: they
  // redirect permanently to the slug that matches the company name.
  redirects: {
    '/projects/brand-protection': '/projects/e-gamers-world',
    '/projects/mental-health': '/projects/berry-street',
    '/projects/ai-workflow-automation': '/projects/v7-labs',
    '/projects/elephants-inc.': '/projects/elephants',
  },
  server: { host: true, port: 4321 },
});
