import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import type { Loader, LoaderContext } from 'astro/loaders';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  servicesSchema,
  productsSchema,
  industriesSchema,
  projectsSchema,
  landingSchema,
  homeSchema,
  headerSchema,
  footerSchema,
  aboutSchema,
  contactSchema,
  legalPageSchema,
  newsSchema,
} from './lib/content-schemas';

// Only loaders live here. Every collection's *shape* is in
// src/lib/content-schemas.ts (pure Zod, shared with the drift guard, the
// content validator and the scaffold script) — read the comments there
// for why each field exists. A new collection needs: a schema there, a
// loader here, a matching collection/singleton in keystatic.config.ts, and
// an entry in `collectionSchemas()` so the checks cover it.

// Singletons (home/header/footer/about/contact/privacy/cookies/
// accessibility) are one JSON file whose top-level keys ARE the fields
// directly — e.g. header.json is `{ "ctaLabel": "...", "navItems": [...] }`,
// not wrapped in a `{ "header": { ... } }` object. That wrapper used to
// exist to match Decap's `files` collection shape; Keystatic's singleton()
// writes fields unwrapped at the top level (confirmed against a real save,
// not assumed — see docs/CMS-KEYSTATIC.md), so this loader reads the whole
// file as one entry, with a fixed id matching the collection name, instead
// of Astro's built-in file() loader (which treats each top-level KEY as a
// separate entry id — wrong shape for a singleton with no wrapper).
function singletonLoader(id: string, fileName: string): Loader {
  return {
    name: 'singleton-loader',
    load: async (context: LoaderContext) => {
      const url = new URL(fileName, context.config.root);
      const filePath = fileURLToPath(url);
      // store.set wants a path relative to the site root, not absolute
      // (matching Astro's own file() loader — confirmed by the error
      // thrown without this).
      const relativeFilePath = path.relative(fileURLToPath(context.config.root), filePath);
      const sync = async () => {
        if (!existsSync(filePath)) return;
        const raw = JSON.parse(await readFile(filePath, 'utf-8'));
        const parsedData = await context.parseData({ id, data: raw, filePath });
        context.store.clear();
        context.store.set({ id, data: parsedData, filePath: relativeFilePath });
      };
      await sync();
      context.watcher?.add(filePath);
      context.watcher?.on('change', async (changedPath: string) => {
        if (changedPath === filePath) await sync();
      });
    },
  };
}

const services = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/services' }),
  schema: ({ image }) => servicesSchema(image),
});

const products = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/products' }),
  schema: ({ image }) => productsSchema(image),
});

const industries = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/industries' }),
  schema: ({ image }) => industriesSchema(image),
});

const projects = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/projects' }),
  schema: ({ image }) => projectsSchema(image),
});

// Block-based free-form pages, served at /<slug>/ (src/pages/[slug].astro).
// Files starting with `_` (e.g. _template.json) are ignored by Astro's glob
// loader, so a scaffold can live in the folder without becoming a page.
const landing = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/landing' }),
  schema: ({ image }) => landingSchema(image),
});

// News posts, served at /news/<slug>/ (src/pages/news/[slug].astro) and
// listed newest-first at /news/. Same `_`-prefix-ignored scaffold
// convention as landing.
const news = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/news' }),
  schema: ({ image }) => newsSchema(image),
});

const home = defineCollection({
  loader: singletonLoader('home', './src/content/home.json'),
  schema: homeSchema(),
});

const header = defineCollection({
  loader: singletonLoader('header', './src/content/header.json'),
  schema: headerSchema(),
});

const footer = defineCollection({
  loader: singletonLoader('footer', './src/content/footer.json'),
  schema: footerSchema(),
});

const about = defineCollection({
  loader: singletonLoader('about', './src/content/about.json'),
  schema: aboutSchema(),
});

const contact = defineCollection({
  loader: singletonLoader('contact', './src/content/contact.json'),
  schema: contactSchema(),
});

const privacy = defineCollection({
  loader: singletonLoader('privacy', './src/content/privacy.json'),
  schema: legalPageSchema(),
});

const cookies = defineCollection({
  loader: singletonLoader('cookies', './src/content/cookies.json'),
  schema: legalPageSchema(),
});

const accessibility = defineCollection({
  loader: singletonLoader('accessibility', './src/content/accessibility.json'),
  schema: legalPageSchema(),
});

export const collections = {
  services,
  products,
  industries,
  projects,
  landing,
  news,
  home,
  header,
  footer,
  about,
  contact,
  privacy,
  cookies,
  accessibility,
};
