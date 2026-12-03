// Route discovery shared by the content validator and the scaffold script.
// Reads src/pages and public/ directly — no Astro runtime needed.
import { readdir } from 'node:fs/promises';
import path from 'node:path';

/** Routes backed by a real file in src/pages (dynamic `[param]` files are skipped). */
export async function staticRoutes(root) {
  const routes = new Set();

  async function walk(dir, prefix) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        await walk(path.join(dir, entry.name), `${prefix}${entry.name}/`);
        continue;
      }
      if (entry.name.startsWith('[')) continue;
      const match = entry.name.match(/^(.+)\.(astro|html|md|mdx)$/);
      if (!match) continue; // endpoints such as robots.txt.ts are not pages
      routes.add(match[1] === 'index' ? `/${prefix}` : `/${prefix}${match[1]}/`);
    }
  }

  await walk(path.join(root, 'src/pages'), '');
  return routes;
}

/**
 * First path segments a top-level landing page must NOT use: every existing
 * route's first segment, plus every file/folder at the top of public/ (a
 * landing page called "images" or "admin" would collide with those).
 */
export async function reservedTopLevel(root) {
  const reserved = new Set();
  for (const route of await staticRoutes(root)) {
    const first = route.split('/')[1];
    if (first) reserved.add(first);
  }
  for (const entry of await readdir(path.join(root, 'public'), { withFileTypes: true })) {
    reserved.add(entry.name);
  }
  return reserved;
}
