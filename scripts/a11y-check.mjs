// Automated accessibility check: serves dist/, crawls every real page
// (skipping the 301-redirect stub pages), and runs axe-core against each.
// Fails (non-zero exit) on any 'serious' or 'critical' violation — matching
// the proposal doc's "0 critical/serious axe issues" target. Run after
// `npm run build`; wired into CI as its own step.
import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(here, '../dist');
const port = 4173;

const mimeTypes = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml',
};

async function findPages(dir, base = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  let pages = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      pages = pages.concat(await findPages(full, `${base}/${entry.name}`));
    } else if (entry.name === 'index.html') {
      const html = await readFile(full, 'utf-8');
      if (html.includes('Redirecting from')) continue; // 301-redirect stub, not real content
      pages.push(base === '' ? '/' : `${base}/`);
    }
  }
  return pages;
}

// wcag2a/wcag2aa/wcag22aa alone miss rules axe tags 'best-practice' instead
// of a WCAG success criterion — heading-order among them, even though the
// spec's own accessibility table lists "no skipped heading levels" as a
// MUST. Including it means this scan actually covers what's asked for
// instead of just what axe's WCAG tags happen to bucket that way.
const axeTags = ['wcag2a', 'wcag2aa', 'wcag22aa', 'best-practice'];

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
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] ?? 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

await new Promise((resolve) => server.listen(port, resolve));

const pages = await findPages(distDir);
console.log(`Checking ${pages.length} pages for accessibility issues...\n`);

const browser = await chromium.launch();
// --dark (see npm run a11y:dark) exercises tokens.css's
// prefers-color-scheme block with the same axe contrast checks as the
// default light-mode run — dark mode has its own, separately-computed
// palette (see tokens.css's comments), so it needs its own real pass
// rather than being assumed safe because light mode is. A CLI flag, not an
// env var, so `npm run a11y:dark` works the same on Windows and POSIX.
const colorScheme = process.argv.includes('--dark') ? 'dark' : 'light';
console.log(`(${colorScheme} color scheme)\n`);
// The site's own scroll-reveal only hides content once JS commits to
// re-revealing it (see site.ts / global.css) and never does so under
// prefers-reduced-motion — so emulating that here is what makes below-
// the-fold sections show up in the DOM as they truly render, instead of
// axe silently skipping their contrast checks because data-visible is
// still "false" pre-scroll.
const context = await browser.newContext({ reducedMotion: 'reduce', colorScheme });
const page = await context.newPage();

let totalSerious = 0;
const report = [];

for (const route of pages) {
  await page.goto(`http://localhost:${port}${route}`, { waitUntil: 'networkidle' });
  const results = await new AxeBuilder({ page }).withTags(axeTags).analyze();

  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  const minor = results.violations.filter((v) => v.impact !== 'serious' && v.impact !== 'critical');

  if (serious.length > 0 || minor.length > 0) {
    report.push({ route, serious, minor });
  }
  totalSerious += serious.length;
}

// SiteHeader's mega-menu and mobile accordion are hidden by default
// (the [hidden] attribute) and only reachable by opening their triggers.
// They're identical on every page, so checking them once here — rather
// than static-scanning 27 already-hidden copies — is what actually
// exercises the DOM state a real user opens. Toggling the same
// aria-expanded/hidden state site.ts's click handlers set (rather than
// driving a real .click()) sidesteps Playwright's actionability wait,
// which was flaking on this page's web-font swap reflow post-networkidle.
async function openFirstTrigger() {
  await page.evaluate(() => {
    const trigger = document.querySelector('[data-mega-trigger]');
    if (!trigger) return;
    trigger.setAttribute('aria-expanded', 'true');
    const panelId = trigger.getAttribute('aria-controls');
    const panel = panelId ? document.getElementById(panelId) : null;
    if (panel) panel.hidden = false;
  });
}

await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' });
if ((await page.locator('[data-mega-trigger]').count()) > 0) {
  await openFirstTrigger();
  const megaResults = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  const megaSerious = megaResults.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  if (megaSerious.length > 0) {
    report.push({ route: '/ (mega-menu open)', serious: megaSerious, minor: [] });
    totalSerious += megaSerious.length;
  }
}

await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' });
if ((await page.locator('[data-nav-toggle]').count()) > 0) {
  await page.evaluate(() => {
    const toggle = document.querySelector('[data-nav-toggle]');
    const menu = document.querySelector('[data-mobile-menu]');
    if (!toggle || !menu) return;
    toggle.setAttribute('aria-expanded', 'true');
    menu.hidden = false;
  });
  await openFirstTrigger();
  const mobileResults = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  const mobileSerious = mobileResults.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  if (mobileSerious.length > 0) {
    report.push({ route: '/ (mobile menu open)', serious: mobileSerious, minor: [] });
    totalSerious += mobileSerious.length;
  }
}

await browser.close();
server.close();

if (report.length === 0) {
  console.log('No accessibility issues found on any page.');
} else {
  for (const { route, serious, minor } of report) {
    console.log(`\n${route}`);
    for (const v of [...serious, ...minor]) {
      console.log(`  [${v.impact}] ${v.id}: ${v.description} (${v.nodes.length} node(s))`);
      for (const node of v.nodes.slice(0, 3)) {
        console.log(`    - ${node.target.join(' ')}`);
      }
    }
  }
}

console.log(`\n${totalSerious} serious/critical violation(s) across ${pages.length} pages.`);

if (totalSerious > 0) {
  process.exit(1);
}
