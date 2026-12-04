// Fixes up hardcoded root-relative hrefs/srcs (e.g. href="/services/") in
// the already-built dist/ output for the GitHub Pages PREVIEW build only,
// which serves from /cg-control/ instead of the domain root.
//
// Astro's own asset pipeline (astro:assets, CSS url()s, Astro.url-derived
// canonical links) already resolves correctly against `base` — this only
// covers plain string hrefs authored directly in components (nav links,
// breadcrumbs, cards, the favicon tag, the font preload), which Astro
// does not rewrite for you. Never run this against the real
// cgcontrols.ie build (base is '/' there, so it would be a no-op anyway,
// but it's only wired into deploy-preview.yml regardless).
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.argv[2];
if (!base || !base.startsWith('/')) {
  console.error('Usage: node scripts/rewrite-base-path.mjs /cg-control');
  process.exit(1);
}

const distDir = fileURLToPath(new URL('../dist/client', import.meta.url));

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.html')) yield full;
  }
}

const attrPattern = /(href|src)="(\/(?!\/)[^"]*)"/g;

let filesChanged = 0;
let linksRewritten = 0;

for await (const file of walk(distDir)) {
  const original = await readFile(file, 'utf-8');
  let changed = false;

  const updated = original.replace(attrPattern, (match, attr, value) => {
    if (value.startsWith(base + '/') || value === base) return match;
    changed = true;
    linksRewritten += 1;
    return `${attr}="${base}${value}"`;
  });

  if (changed) {
    await writeFile(file, updated);
    filesChanged += 1;
  }
}

console.log(
  `rewrite-base-path: ${linksRewritten} attribute(s) across ${filesChanged} file(s) prefixed with ${base}`,
);
