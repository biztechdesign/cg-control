// Scaffold a new content entry from its schema — the safe way to start a page.
//
//   npm run new:entry -- <collection> <slug> "<Headline>"
//   npm run new:entry -- landing  parts-and-spares "Parts & Spares"
//   npm run new:entry -- services machine-learning "Machine Learning"
//
// The skeleton comes straight from src/lib/content-schemas.ts, so it can never
// be stale: every required field is present, filled with a "[ TODO: field ]"
// marker, and `npm run content:check` (and the build) refuses to pass while any
// marker is left — except on a draft landing page, which is scaffolded with
// `draft: true` so it can be developed without breaking the build.
//
// Fill it in, then run `npm run content:check`. Nothing is overwritten.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, schemasFor } from './lib/schemas.mjs';
import { reservedTopLevel } from './lib/routes.mjs';
import { redirectMap } from '../astro.config.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const folderCollections = Object.entries(schemasFor())
  .filter(([, v]) => v.kind === 'folder')
  .map(([name]) => name);

const [collection, slug, ...rest] = process.argv.slice(2);
const headline = rest.join(' ').trim() || undefined;

function usage(problem) {
  if (problem) console.error(`\n  ✗ ${problem}\n`);
  console.error('Usage: npm run new:entry -- <collection> <slug> "<Headline>"\n');
  console.error(`  collection  one of: ${folderCollections.join(', ')}`);
  console.error('  slug        lowercase-hyphenated, becomes the file name and the URL');
  console.error('  Headline    optional; used for the page headline and <title>\n');
  process.exit(1);
}

if (!collection) usage();
if (!folderCollections.includes(collection))
  usage(`"${collection}" is not a collection you can scaffold`);
if (!slug || !SLUG.test(slug)) usage('slug must be lowercase-hyphenated, e.g. machine-vision');

// Folder-per-entry layout (<slug>/index.json, not a flat <slug>.json):
// Keystatic's image fields resolve/write relative to the entry's own
// folder, so a flat layout silently drops existing photo references on an
// unrelated save — see docs/CMS-KEYSTATIC.md.
const dir = path.join(root, 'src/content', collection);
const entryDir = path.join(dir, slug);
const target = path.join(entryDir, 'index.json');
if (existsSync(entryDir))
  usage(`${path.relative(root, entryDir)}/ already exists — refusing to overwrite`);

if (collection === 'landing') {
  if ((await reservedTopLevel(root)).has(slug)) {
    usage(
      `"${slug}" is already a page or a file in public/ — a real route would always win over a landing page`,
    );
  }
  if (`/${slug}/` in redirectMap)
    usage(`/${slug}/ is a 301 source in astro.config.mjs — it would be redirected away`);
}

// Next display order: one past the highest existing `order`.
let nextOrder = 1;
for (const entryName of existsSync(dir) ? await readdir(dir) : []) {
  if (entryName.startsWith('_')) continue;
  const entryFile = path.join(dir, entryName, 'index.json');
  if (!existsSync(entryFile)) continue;
  const order = JSON.parse(await readFile(entryFile, 'utf-8')).order;
  if (typeof order === 'number') nextOrder = Math.max(nextOrder, order + 1);
}

// `topLevel` is true only for the entry's own fields — nested objects (a
// feature's `title`, say) are not the page title and must not be filled as one.
function skeleton(d, key, topLevel = false) {
  if (d.hasDefault) return d.defaultValue;
  if (!d.required) return undefined; // optional fields are left out; add them only if needed

  switch (d.kind) {
    case 'string':
      if (topLevel && key === 'title') {
        return headline
          ? `${headline} | CG Controls`
          : '[ TODO: page title, 60 characters max ] | CG Controls';
      }
      if (topLevel && (key === 'headline' || key === 'projectTitle') && headline) return headline;
      return `[ TODO: ${key} ]`;
    case 'number':
      return key === 'order' ? nextOrder : 0;
    case 'boolean':
      return false;
    case 'enum':
      return d.options[0];
    case 'literal':
      return d.value;
    case 'array':
      return [skeleton(d.element, key)].filter((v) => v !== undefined);
    case 'object':
      return Object.fromEntries(
        Object.entries(d.fields)
          .map(([k, child]) => [k, skeleton(child, k, topLevel)])
          .filter(([, v]) => v !== undefined),
      );
    default:
      return undefined; // required images only occur inside arrays, which default to []
  }
}

const entry = skeleton(describe(schemasFor()[collection].schema), '', true);
if (collection === 'landing') entry.draft = true; // develop without breaking the build

await mkdir(entryDir, { recursive: true });
await writeFile(target, `${JSON.stringify(entry, null, 2)}\n`, 'utf-8');

const url = collection === 'landing' ? `/${slug}/` : `/${collection}/${slug}/`;
console.log(`\n  ✓ Created ${path.relative(root, target)}  →  ${url}\n`);
console.log('  Next:');
console.log(
  `   1. Replace every "[ TODO: ... ]" with real content (never invent facts — leave a flagged gap instead).`,
);
if (collection === 'landing') {
  console.log(
    '   2. Add content blocks — see src/content/landing/_template.json for every block type.',
  );
  console.log(
    '   3. Preview with `npm run dev` (draft pages render locally with a banner), then set "draft": false to publish.',
  );
} else {
  console.log(
    `   2. Images go in src/content/${collection}/${slug}/images/ (this entry's own folder) and are referenced as "images/<file>" with alt text. Give each image file a globally-unique name (e.g. prefix it with "${collection}-${slug}-") — a filename reused by a different entry breaks the build, see CLAUDE.md.`,
  );
}
console.log('   → npm run content:check   (must pass), then npm run build.\n');
