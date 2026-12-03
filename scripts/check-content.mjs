// Content validator: everything the Zod schemas can't express, plus the
// schemas themselves, run over every content file before a build.
//
//   - every file validates against src/lib/content-schemas.ts (and every
//     referenced image file exists)
//   - slugs are lowercase-hyphenated
//   - <title> <= 60 chars (spec SEO MUST); meta description outside 50-160
//     chars is a warning only
//   - titles and descriptions are unique across the site
//   - no unfinished "[ TODO: ... ]" scaffold text (draft landing pages exempt)
//   - no two pages share a route; a landing slug can't shadow a real page,
//     a public/ file, or a 301 source in astro.config.mjs's redirectMap
//   - every internal link (nav, footer, landing CTAs) points at a real page
//   - slug lists (featured services/projects, related services) resolve
//
// Run: npm run content:check   (also part of `npm run build` and CI)
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';
import { redirectMap } from '../astro.config.mjs';
import { schemasFor } from './lib/schemas.mjs';
import { reservedTopLevel, staticRoutes } from './lib/routes.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const content = path.join(root, 'src/content');

const TITLE_MAX = 60;
const DESC_MIN = 50;
const DESC_MAX = 160;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TODO = /\[\s*TODO\b/i;

const errors = [];
const warnings = [];
const rel = (file) => path.relative(root, file).replaceAll('\\', '/');
const fail = (where, msg) => errors.push(`${where}: ${msg}`);

/** Stand-in for Astro's image(): same relative-to-the-content-file resolution, checked on disk. */
const imageFor = (file, skip) => () =>
  z.string().refine((value) => skip || existsSync(path.resolve(path.dirname(file), value)), {
    message: 'image file not found (path is relative to this JSON file)',
  });

async function jsonFiles(dir, base = dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    // Astro's glob loader ignores any file or folder starting with "_".
    if (entry.name.startsWith('_')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await jsonFiles(full, base)));
    else if (entry.name.endsWith('.json')) out.push(full);
  }
  return out;
}

// ── Load + schema-validate every entry ──────────────────────────────────────
/** @type {{ collection: string, id: string, file: string, data: any }[]} */
const entries = [];
const names = Object.keys(schemasFor());

for (const name of names) {
  const { kind } = schemasFor()[name];

  if (kind === 'folder') {
    const dir = path.join(content, name);
    const files = await jsonFiles(dir);
    // The scaffold template is not a page, but it must stay valid so agents
    // can trust it as a reference. TODO text is expected there.
    const template = path.join(dir, '_template.json');
    if (existsSync(template)) files.push(template);

    for (const file of files) {
      // Folder-per-entry layout: entries/live/exist/count/is <slug>/index.json
      // — astro's glob loader drops the trailing "/index" when deriving an
      // entry's id for a file literally named index.json, so this must
      // match or every id (and everything that looks one up by slug) would
      // be off by "/index".
      const id = path
        .relative(dir, file)
        .replace(/\.json$/, '')
        .replaceAll('\\', '/')
        .replace(/\/index$/, '');
      const isTemplate = path.basename(file) === '_template.json';
      let raw;
      try {
        raw = JSON.parse(await readFile(file, 'utf-8'));
      } catch (e) {
        fail(rel(file), `not valid JSON — ${e.message}`);
        continue;
      }
      const parsed = schemasFor(imageFor(file, isTemplate))[name].schema.safeParse(raw);
      if (!parsed.success) {
        for (const issue of parsed.error.issues)
          fail(rel(file), `${issue.path.join('.') || '(root)'} — ${issue.message}`);
        continue;
      }
      if (!isTemplate) entries.push({ collection: name, id, file, data: parsed.data });
    }
  } else {
    // Singletons: the file's top-level keys ARE the fields directly (e.g.
    // header.json is `{ "ctaLabel": "...", ... }`) — not wrapped in a
    // `{ "header": { ... } }` object. That wrapper matched Decap's `files`
    // collection shape; Keystatic's singleton() writes fields unwrapped at
    // the top level (confirmed against a real save — see
    // docs/CMS-KEYSTATIC.md), matching src/content.config.ts's
    // singletonLoader.
    const file = path.join(content, `${name}.json`);
    let raw;
    try {
      raw = JSON.parse(await readFile(file, 'utf-8'));
    } catch (e) {
      fail(rel(file), `missing or not valid JSON — ${e.message}`);
      continue;
    }
    const parsed = schemasFor(imageFor(file, false))[name].schema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        fail(rel(file), `${issue.path.join('.') || '(root)'} — ${issue.message}`);
      continue;
    }
    entries.push({ collection: name, id: name, file, data: parsed.data });
  }
}

const byCollection = (name) => entries.filter((e) => e.collection === name);
const where = (e) => `${rel(e.file)}`;

// ── Per-entry rules ─────────────────────────────────────────────────────────
function scanStrings(value, visit, pathParts = []) {
  if (typeof value === 'string') visit(value, pathParts.join('.'));
  else if (Array.isArray(value)) value.forEach((v, i) => scanStrings(v, visit, [...pathParts, i]));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) scanStrings(v, visit, [...pathParts, k]);
  }
}

const seenTitles = new Map();
const seenDescriptions = new Map();

for (const e of entries) {
  const isFolder = schemasFor()[e.collection].kind === 'folder';
  const isDraft = (e.collection === 'landing' || e.collection === 'news') && e.data.draft;

  if (isFolder) {
    const slug = e.id.split('/').pop();
    if (!SLUG.test(slug))
      fail(where(e), `file name "${slug}" must be lowercase-hyphenated (e.g. machine-vision)`);
  }

  if (typeof e.data.title === 'string') {
    if (e.data.title.length > TITLE_MAX) {
      fail(
        where(e),
        `title is ${e.data.title.length} characters — the spec's maximum is ${TITLE_MAX}`,
      );
    }
    const key = e.data.title.trim().toLowerCase();
    if (seenTitles.has(key))
      fail(where(e), `title duplicates ${seenTitles.get(key)} — every page needs a unique <title>`);
    else seenTitles.set(key, where(e));
  }

  if (typeof e.data.description === 'string') {
    const len = e.data.description.length;
    // Warnings, not errors: the spec only fixes the title length. Search engines
    // truncate long descriptions and ignore very short ones, so flag it, but
    // don't block a build over a heuristic.
    if (len > DESC_MAX)
      warnings.push(
        `${where(e)}: meta description is ${len} characters — search results truncate past ~${DESC_MAX}`,
      );
    else if (len < DESC_MIN && !isDraft)
      warnings.push(
        `${where(e)}: meta description is only ${len} characters — aim for ${DESC_MIN}+`,
      );
    const key = e.data.description.trim().toLowerCase();
    if (seenDescriptions.has(key))
      fail(where(e), `meta description duplicates ${seenDescriptions.get(key)}`);
    else seenDescriptions.set(key, where(e));
  }

  if (!isDraft) {
    scanStrings(e.data, (text, at) => {
      if (TODO.test(text))
        fail(where(e), `unfinished scaffold text at ${at}: "${text.slice(0, 50)}"`);
    });
  }
}

// ── Routes: collisions + the set of real pages for link checking ────────────
const routePrefix = {
  services: '/services/',
  products: '/products/',
  industries: '/industries/',
  projects: '/projects/',
  landing: '/',
  news: '/news/',
};
const routes = new Map(); // route -> where it comes from
for (const r of await staticRoutes(root)) routes.set(r, 'src/pages');
for (const e of entries) {
  if (!(e.collection in routePrefix)) continue;
  if ((e.collection === 'landing' || e.collection === 'news') && e.data.draft) continue; // not built for production
  const route = `${routePrefix[e.collection]}${e.id}/`;
  if (routes.has(route)) fail(where(e), `route ${route} is already served by ${routes.get(route)}`);
  routes.set(route, where(e));
}

const reserved = await reservedTopLevel(root);
for (const e of byCollection('landing')) {
  const slug = e.id;
  if (reserved.has(slug)) {
    fail(
      where(e),
      `slug "${slug}" shadows an existing page or public/ file — pick another (a real route always wins over a landing page)`,
    );
  }
  if (e.id.includes('/'))
    fail(where(e), 'landing pages are served at /<slug>/ — nested folders are not supported');
  if (`/${slug}/` in redirectMap) {
    fail(
      where(e),
      `/${slug}/ is a 301 source in astro.config.mjs's redirectMap — the page would be redirected away`,
    );
  }
}

// ── Links ───────────────────────────────────────────────────────────────────
function checkHref(at, href) {
  if (!href) return;
  if (/^(mailto:|tel:)/i.test(href) || href.startsWith('#')) return;
  if (/^https:\/\//i.test(href)) return;
  if (/^http:\/\//i.test(href)) return fail(at, `"${href}" is not https`);
  if (!href.startsWith('/'))
    return fail(
      at,
      `"${href}" must be an absolute path (/page/), an https:// URL, mailto: or tel:`,
    );

  const pathname = href.split(/[?#]/)[0];
  if (/\.[a-z0-9]+$/i.test(pathname)) {
    if (!existsSync(path.join(root, 'public', pathname)))
      fail(at, `"${href}" — no such file in public/`);
    return;
  }
  const withSlash = pathname.endsWith('/') ? pathname : `${pathname}/`;
  if (!routes.has(withSlash)) fail(at, `"${href}" does not match any page`);
  else if (withSlash !== pathname) warnings.push(`${at}: "${href}" is missing its trailing slash`);
  if (withSlash in redirectMap)
    warnings.push(
      `${at}: "${href}" is a redirected URL — link to ${redirectMap[withSlash]} instead`,
    );
}

for (const e of byCollection('header')) {
  e.data.navItems.forEach((item, i) => checkHref(`${where(e)} navItems[${i}].href`, item.href));
}
for (const e of byCollection('footer')) {
  e.data.companyLinks.forEach((item, i) =>
    checkHref(`${where(e)} companyLinks[${i}].href`, item.href),
  );
}
for (const e of byCollection('landing')) {
  e.data.blocks.forEach((block, i) => {
    if (block.type === 'cta') checkHref(`${where(e)} blocks[${i}].buttonHref`, block.buttonHref);
  });
}

// ── Slug references ─────────────────────────────────────────────────────────
const slugs = (collection) => new Set(byCollection(collection).map((e) => e.id));
const services = slugs('services');
const projects = slugs('projects');

for (const home of byCollection('home')) {
  for (const s of home.data.featuredServiceSlugs)
    if (!services.has(s)) fail(where(home), `featuredServiceSlugs: no service "${s}"`);
  for (const s of home.data.featuredProjectSlugs)
    if (!projects.has(s)) fail(where(home), `featuredProjectSlugs: no project "${s}"`);
}
for (const p of byCollection('projects')) {
  for (const s of p.data.relatedServiceSlugs)
    if (!services.has(s)) fail(where(p), `relatedServiceSlugs: no service "${s}"`);
}

// ── Report ──────────────────────────────────────────────────────────────────
for (const w of warnings) console.warn(`  warn  ${w}`);
if (errors.length > 0) {
  console.error(
    `\ncontent:check failed — ${errors.length} problem${errors.length === 1 ? '' : 's'}:\n`,
  );
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log(`content:check ok — ${entries.length} entries, ${routes.size} routes, no problems`);
