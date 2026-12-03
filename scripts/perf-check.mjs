// Performance budget check: serves dist/, runs Lighthouse (via
// chrome-launcher, no puppeteer — see the note below) against a
// representative sample of templates, and fails on a category score or
// resource-size budget miss. Run after `npm run build`; wired into CI.
//
// This deliberately does NOT use @lhci/cli: it pulls in puppeteer-core's
// browser-fetcher, which drags in vulnerable extract-zip/tmp/uuid versions
// (npm audit flags 10, 7 of them high) that no @lhci/cli version currently
// avoids. `lighthouse` + `chrome-launcher` alone audit clean and do the
// same job for a static-dist check like this one.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

const here = path.dirname(fileURLToPath(import.meta.url));
// @astrojs/cloudflare splits the build into a static dist/client (every
// real public page) and a dist/server Worker (just the two Keystatic
// admin routes) — this check serves root-relative routes like '/' and
// '/contact/', so it must point at dist/client, not dist/ itself.
const distDir = path.join(here, '../dist/client');
const port = 4174;

const mimeTypes = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml',
};

// Every real static host this project would deploy to (Cloudflare Pages,
// Netlify, Vercel) gzip/brotli-compresses text responses by default —
// the size budgets below are calibrated against that, not raw bytes. A
// plain http.Server has no such thing, so without this the "script
// transfer size" audit measures uncompressed bytes and fails on assets
// that would be well under budget once actually deployed.
const compressibleTypes = new Set(['.html', '.css', '.js', '.svg', '.xml']);

const server = createServer(async (req, res) => {
  let filePath = path.join(distDir, decodeURIComponent(req.url.split('?')[0]));
  try {
    if ((await stat(filePath)).isDirectory()) filePath = path.join(filePath, 'index.html');
  } catch {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  try {
    const content = await readFile(filePath);
    const ext = path.extname(filePath);
    const acceptsGzip = (req.headers['accept-encoding'] ?? '').includes('gzip');
    const headers = { 'Content-Type': mimeTypes[ext] ?? 'application/octet-stream' };

    if (compressibleTypes.has(ext) && acceptsGzip) {
      headers['Content-Encoding'] = 'gzip';
      headers.Vary = 'Accept-Encoding';
      res.writeHead(200, headers);
      res.end(gzipSync(content));
    } else {
      res.writeHead(200, headers);
      res.end(content);
    }
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

await new Promise((resolve) => server.listen(port, resolve));

// Templates share one layout/script/style bundle, so a per-page budget
// on every one of the 27 pages would be redundant. This sample covers
// every distinct page *type*: homepage, a Service page, a Project case
// study, and Contact (the only page with a form) — plus the Product pages
// and the SCADA & HMI service page specifically, since (along with the
// homepage and the Automation/secondary-pharma-control-system routes
// already above) they're the pages that carry real, eager-loaded product
// photography or project diagrams (see CLAUDE.md) and so carry the most
// real risk of a budget regression from that.
const routes = [
  '/',
  '/services/automation/',
  '/services/scada-hmi/',
  '/projects/secondary-pharma-control-system/',
  '/contact/',
  '/products/smartvis/',
  '/products/vial-counting/',
];

// Matches the client spec's §3 goals table exactly: "Lighthouse mobile
// ≥ 90 Performance, 100 Accessibility, 100 Best Practices, ≥ 95 SEO".
// Performance is timing-based (LCP/TBT/CPU-throttled simulation) and
// genuinely noisy on a shared CI runner — a single run scored 86-87 in
// GitHub Actions against 98-100 locally, on an identical build — but
// median-of-3 sampling (below) absorbs that, and self-hosting fonts
// (removing a console-error-causing third-party request) closed the gap
// that used to sit between local and CI scores. Accessibility/best-
// practices are far more deterministic than performance (mostly static
// DOM/HTML properties, not timing), so holding them to the spec's literal
// 100 — not a padded-down number — is realistic, not just aspirational.
const categoryThresholds = {
  performance: 0.9,
  accessibility: 1,
  'best-practices': 1,
  seo: 0.95,
};

const runsPerRoute = 3;

function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

// Matches CLAUDE.md's "whole site ships under 2KB of JS, inlined" standard
// — generous headroom over that, but still catches a dependency that
// meaningfully changes the JS payload. `total` here (500KB) is already
// stricter than the spec's home-page budget (< 1MB), so one check covers
// both; image budget covers the one raster asset the site has (the logo)
// plus fonts/HTML/CSS.
const sizeBudgetsBytes = {
  script: 51_200,
  image: 204_800,
  total: 512_000,
};

// Spec's home-page-specific budget: "< 1 MB, < 40 requests". The byte
// half is covered by sizeBudgetsBytes.total above; this is the request
// count, which nothing else here was tracking.
const homeRequestCountBudget = 40;

const chrome = await chromeLauncher.launch({
  chromeFlags: ['--headless=new', '--no-sandbox'],
  chromePath: process.env.CHROME_PATH,
});

let failed = false;
const results = [];

try {
  for (const route of routes) {
    const url = `http://localhost:${port}${route}`;
    const samples = [];
    let byType = {};
    let requestCount = 0;

    for (let i = 0; i < runsPerRoute; i += 1) {
      const runnerResult = await lighthouse(url, {
        port: chrome.port,
        output: 'json',
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
      });

      const { lhr } = runnerResult;
      samples.push(
        Object.fromEntries(
          Object.entries(categoryThresholds).map(([key]) => [key, lhr.categories[key].score]),
        ),
      );

      // Transfer sizes and request count are deterministic for a given
      // static build — no need to sample these, just keep the last run's
      // numbers.
      const resourceItems = lhr.audits['resource-summary']?.details?.items ?? [];
      byType = Object.fromEntries(
        resourceItems.map((item) => [item.resourceType, item.transferSize]),
      );
      requestCount = lhr.audits['network-requests']?.details?.items?.length ?? 0;
    }

    const scores = Object.fromEntries(
      Object.keys(categoryThresholds).map((key) => [key, median(samples.map((s) => s[key]))]),
    );

    const routeFailures = [];
    for (const [category, threshold] of Object.entries(categoryThresholds)) {
      if (scores[category] < threshold) {
        routeFailures.push(
          `${category} score ${(scores[category] * 100).toFixed(0)} below threshold ${threshold * 100}`,
        );
      }
    }
    for (const [type, maxBytes] of Object.entries(sizeBudgetsBytes)) {
      const actual = byType[type] ?? 0;
      if (actual > maxBytes) {
        routeFailures.push(
          `${type} transfer size ${(actual / 1024).toFixed(1)}KB exceeds budget ${(maxBytes / 1024).toFixed(1)}KB`,
        );
      }
    }
    if (route === '/' && requestCount > homeRequestCountBudget) {
      routeFailures.push(
        `home page made ${requestCount} requests, exceeds budget of ${homeRequestCountBudget}`,
      );
    }

    results.push({ route, scores, byType, requestCount, routeFailures });
    if (routeFailures.length > 0) failed = true;
  }
} finally {
  chrome.kill();
  server.close();
}

for (const { route, scores, requestCount, routeFailures } of results) {
  const scoreLine = Object.entries(scores)
    .map(([k, v]) => `${k}: ${(v * 100).toFixed(0)}`)
    .join('  ');
  if (route === '/') console.log(`\n(home page: ${requestCount} requests)`);
  console.log(`\n${route}\n  ${scoreLine}`);
  for (const failure of routeFailures) {
    console.log(`  [FAIL] ${failure}`);
  }
}

console.log(
  failed ? '\nPerformance budget check failed.' : '\nAll pages within performance budget.',
);

if (failed) {
  process.exit(1);
}
