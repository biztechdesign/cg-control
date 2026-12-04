import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import react from '@astrojs/react';
import keystatic from '@keystatic/astro';
import cloudflare from '@astrojs/cloudflare';

// The canonical 301 map (proposal doc §4 + everything found crawling the
// live site while building the new templates). This is the single source:
// `redirects` below makes Astro emit a meta-refresh stub per entry, and the
// Cloudflare adapter writes the real HTTP 301s (both the trailing-slash and
// slash-less forms) into dist/client/_redirects at build time. Do NOT also
// create public/_redirects — two copies cause "Duplicate rule" deploy errors.
export const redirectMap = {
  '/automation-systems/': '/services/automation/',
  '/safety-systems/': '/services/automation/',
  '/scada-systems/': '/services/scada-hmi/',
  '/machine-vision/': '/services/machine-vision/',
  '/service-level-agreements-maintenance-support/': '/services/support/',
  '/smartvis-device-management/': '/products/smartvis/',
  '/vial-counting-solutions/': '/products/vial-counting/',
  '/sector_pharmaceutical/': '/industries/pharma-life-sciences/',
  '/sector_medical/': '/industries/medical-devices/',
  '/sector_food_beverage-html/': '/industries/food-beverage-dairy/',
  '/21cfr11-control-system/': '/projects/secondary-pharma-control-system/',
  '/production-downtime-monitoring/': '/projects/dairy-downtime-monitoring/',
  '/vision-system/': '/projects/machine-vision-integration/',
  '/integrated-automation-solution/': '/projects/meat-processing-automation/',
  '/about-us/': '/about/',
  '/contact-us/': '/contact/',
  '/privacy-policy-2/': '/privacy/',
  // Thin/placeholder pages and WordPress archive pages found by the live-site crawl.
  '/industry-4-0/': '/industries/industrial-manufacturing/',
  '/testimonials/': '/about/',
  '/category/projects/automation-systems/': '/projects/',
  '/category/projects/machine-vision/': '/projects/',
};

// The GitHub Pages preview build (.github/workflows/deploy-preview.yml)
// serves from a repo subpath, not the real domain, and sets this env var
// to say so — every other build (local dev, the real cgcontrols.ie
// build) is unaffected. See CLAUDE.md: this is a temporary review link,
// not the production hosting decision (still Cloudflare Pages/Netlify/
// Vercel, still not provisioned).
const isPreviewBuild = process.env.GITHUB_PAGES_PREVIEW === 'true';

export default defineConfig({
  site: isPreviewBuild ? 'https://biztechdesign.github.io' : 'https://cgcontrols.ie',
  base: isPreviewBuild ? '/cg-control' : undefined,
  output: 'static',
  // Keystatic (see docs/CMS-KEYSTATIC.md) injects its own /keystatic and
  // /api/keystatic routes with `prerender: false`; every other route stays
  // statically prerendered. The adapter below only runs those two on-demand
  // routes — it doesn't turn the whole site into an SSR app. Keystatic's
  // `local` storage mode (used only for local dev/testing) needs a real
  // Node.js runtime and does NOT work under this adapter's Workers runtime
  // — confirmed empirically, see docs/CMS-KEYSTATIC-SPIKE.md. Not a blocker
  // on its own: `github` mode (the real, edge-compatible production mode
  // configured below) is the one actually deployed behind this adapter.
  // `astro dev` skips the adapter: Keystatic's `local` storage (used for the
  // offline dev admin) does not work under the Cloudflare Workers runtime.
  // Builds always include it.
  adapter: process.argv.includes('dev') ? undefined : cloudflare(),
  compressHTML: true,
  redirects: redirectMap,
  // Every page's CSS is small (component-scoped styles, no CSS framework),
  // so inlining it into <head> avoids a render-blocking stylesheet request
  // entirely rather than trading it for one more request on the critical
  // path — matches the spec's "critical CSS inlined" performance MUST.
  build: {
    inlineStylesheets: 'always',
  },
  integrations: [
    react(),
    keystatic(),
    sitemap({
      // The meta-refresh redirect stubs have no business in search
      // results — the admin panel (now /keystatic/, via Keystatic's own
      // integration) is never prerendered as a static page at all, so it
      // was never a sitemap candidate to filter out here in the first
      // place. Compare the exact pathname, not a substring/endsWith check
      // — "/machine-vision/" as a redirect source must not also match
      // "/services/machine-vision/", which happens to end with the same
      // characters but is a real page.
      filter: (page) => !(new URL(page).pathname in redirectMap),
    }),
  ],
});
