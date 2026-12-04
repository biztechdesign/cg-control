// The one place every content collection's shape is defined.
//
// This file is deliberately pure Zod — no `astro:*` imports at runtime — so
// that Node scripts can load it directly (Node strips the types natively):
//   - scripts/check-cms-schema.mjs  fails CI when public/admin/config.yml
//                                   (what editors see) drifts from these
//                                   schemas (what the build accepts)
//   - scripts/check-content.mjs     validates every content file against them
//   - scripts/new-entry.mjs         scaffolds a new entry from them
// src/content.config.ts only adds the loaders on top. Change a field here,
// then mirror it in public/admin/config.yml — `npm run cms:check` tells you
// if you forgot.
import { z } from 'zod';
import type { ImageFunction } from 'astro:content';

// Keystatic has no "entirely optional object" field: an object field always
// serializes something, so an optional whole-object value (e.g. a legal
// page section's table, or a news post's image) is represented as a
// fields.conditional() in keystatic.config.ts, which stores
// `{ discriminant: true, value: {...} }` when present or
// `{ discriminant: false }` (or the key is simply absent) when not —
// confirmed against a real save, not assumed (see docs/CMS-KEYSTATIC.md).
// This wraps a schema with that exact shape on the way in, so every
// consumer (Astro components, check-content.mjs, new-entry.mjs) keeps
// seeing the plain `T | undefined` shape it already expects — the
// CMS-specific wrapper detail stays contained to this one spot, as pure
// Zod has no runtime dependency on Keystatic.
const optionalViaConditional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((val) => {
    if (val && typeof val === 'object' && 'discriminant' in (val as Record<string, unknown>)) {
      const wrapped = val as { discriminant: boolean; value?: unknown };
      return wrapped.discriminant ? wrapped.value : undefined;
    }
    return val;
  }, schema.optional());

// Every service/industry/product detail page shares the same shape for its
// optional inline sections (see ServicePageLayout/IndustryPageLayout's
// <slot /> usage before this collection existed) — a single eyebrow/h2/p
// block, alternating background. Kept generic rather than per-collection
// since every existing page's extra content fits this exact shape.
const extraSection = z.object({
  variant: z.enum(['default', 'alt']).default('default'),
  eyebrow: z.string(),
  heading: z.string(),
  body: z.string(),
});

const feature = z.object({
  n: z.string(),
  title: z.string(),
  detail: z.string(),
});

// Real product/technical photography (see CLAUDE.md for sourcing notes),
// editable via Keystatic like everything else in these collections. Each
// collection's `image()` schema helper resolves paths relative to that
// entry's own folder (see keystatic.config.ts — folder-per-entry is
// required so each entry's `fields.image()` writes into its own
// `images/` subfolder), so an editor's upload through the CMS lands
// somewhere `image()` can find and astro:assets can still optimize —
// unlike a plain `public/` upload, which would bypass optimization
// entirely and violate this project's own Performance standard.
//
// `alt` must be non-empty: it is a WCAG requirement, and an empty string
// is exactly what a rushed editor (or agent) would otherwise leave behind.
const mediaItem = (image: ImageFunction) =>
  z.object({
    image: image(),
    alt: z.string().min(1),
    caption: z.string().optional(),
    // Short label above the caption on the image card, e.g. "Safety Systems".
    category: z.string().optional(),
    frameColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
  });

export const servicesSchema = (image: ImageFunction) =>
  z.object({
    order: z.number(),
    cardIcon: z.enum(['gear', 'monitor', 'shield', 'stack', 'eye', 'wrench']),
    cardDescription: z.string(),
    isNew: z.boolean().default(false),
    title: z.string(),
    description: z.string(),
    eyebrow: z.string(),
    headline: z.string(),
    // Optional: only needed when the full headline is too long for a
    // nav dropdown (see SiteHeader.astro) — falls back to headline
    // when unset, so most entries never need to set this at all.
    navLabel: z.string().optional(),
    intro: z.string(),
    // Visible title for the numbered list below (e.g. "Your benefits at a
    // glance"). Optional: the layout falls back to "Features".
    featuresHeading: z.string().optional(),
    features: z.array(feature),
    standards: z.array(z.string()).default([]),
    media: z.array(mediaItem(image)).default([]),
    // Optional full-width hero background photograph (decorative, so it
    // carries no alt text). Pages without one keep the plain navy hero.
    heroImage: image().optional(),
    extraSections: z.array(extraSection).default([]),
  });

export const productsSchema = (image: ImageFunction) =>
  z.object({
    order: z.number(),
    cardDescription: z.string(),
    title: z.string(),
    description: z.string(),
    eyebrow: z.string(),
    headline: z.string(),
    navLabel: z.string().optional(),
    intro: z.string(),
    // Visible title for the numbered list below (e.g. "Your benefits at a
    // glance"). Optional: the layout falls back to "Features".
    featuresHeading: z.string().optional(),
    features: z.array(feature),
    standards: z.array(z.string()).default([]),
    media: z.array(mediaItem(image)).default([]),
    heroImage: image().optional(),
    extraSections: z.array(extraSection).default([]),
  });

export const industriesSchema = (image: ImageFunction) =>
  z.object({
    order: z.number(),
    cardDetail: z.string(),
    title: z.string(),
    description: z.string(),
    eyebrow: z.string(),
    headline: z.string(),
    navLabel: z.string().optional(),
    intro: z.string(),
    solutions: z.array(z.string()),
    certifications: z.array(z.string()).default([]),
    media: z.array(mediaItem(image)).default([]),
    // Same optional hero background photograph as services and products.
    heroImage: image().optional(),
    extraSections: z.array(extraSection).default([]),
  });

export const projectsSchema = (image: ImageFunction) =>
  z.object({
    order: z.number(),
    diagramFrameColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    heroImage: image().optional(),
    // The 4 fixed filter chips on /projects/ — kept distinct from `sector`
    // below, which is the (sometimes more specific) sector text shown on
    // the case study's own page and doesn't have to match a filter chip.
    filterSector: z.enum([
      'Pharma & Life Sciences',
      'Medical Devices',
      'Food, Beverage & Dairy',
      'Industrial Manufacturing',
    ]),
    listSummary: z.string(),
    // Service pages' "related projects" section (spec §9: Service template
    // = "...→ related projects → CTA"). Slugs of src/content/services/
    // entries, based on the project's actual technologies/scope — not
    // every service has a matching case study yet (IT/OT & Cybersecurity,
    // Infrastructure & Virtualisation and Support are all too new), and
    // that section is simply omitted on those pages rather than forced.
    relatedServiceSlugs: z.array(z.string()).default([]),
    title: z.string(),
    description: z.string(),
    projectTitle: z.string(),
    sector: z.string(),
    client: z.string(),
    clientNote: z.string().optional(),
    // Optional: not one of the 4 existing case studies has a confirmed
    // real year on the live site (the original audit flagged this too —
    // "no date, no outcome figures") — left unset rather than guessed.
    year: z.string().optional(),
    location: z.string(),
    contractType: z.string(),
    summary: z.string(),
    requirements: z.array(z.string()),
    technologies: z.array(z.string()),
    outcome: z.string(),
    benefits: z.array(z.string()),
    // A real project diagram (e.g. system architecture) — optional,
    // most case studies don't have one yet. Same image() treatment as
    // `media` above.
    diagramImage: image().optional(),
    diagramAlt: z.string().optional(),
    diagramCaption: z.string().optional(),
  });

export const newsSchema = (image: ImageFunction) =>
  z.object({
    draft: z.boolean().default(false),
    title: z.string(),
    description: z.string(),
    // ISO date (YYYY-MM-DD) — kept as a plain string, not parsed/validated
    // further here: scripts/check-content.mjs and the listing page both
    // only need to sort and display it, and a hand-typed free date is
    // exactly the kind of thing this project's "never invent a fact"
    // discipline says to flag rather than coerce into looking valid.
    date: z.string(),
    headline: z.string(),
    summary: z.string(),
    // Same rich-text convention as the legal pages (src/lib/richtext.ts):
    // plain text, blank line = new paragraph, with the tiny safe inline
    // subset for a link or emphasis — never HTML/Markdown.
    body: z.string(),
    image: optionalViaConditional(mediaItem(image)),
  });

// Free-form pages built from content blocks — landing pages, campaign
// pages, anything that is not a service/product/industry/project. An
// editor or agent assembles a page from the block types below without any
// code change; a genuinely new block *type* is a developer task (add a
// component under src/components/blocks/, a variant here, and a `types`
// entry in public/admin/config.yml).
//
// Served at /<slug>/ by src/pages/[slug].astro. `draft: true` pages render
// under `npm run dev` (with a banner) but are not built for production, so
// work-in-progress never ships or reaches the sitemap.
//
// Bodies are plain text — a blank line starts a new paragraph. No HTML or
// Markdown, on purpose: nothing an editor types can break the markup, and
// there is no sanitising step to get wrong.
const blockVariant = z.enum(['default', 'alt']).default('default');

const richTextBlock = z.object({
  type: z.literal('richText'),
  variant: blockVariant,
  eyebrow: z.string().optional(),
  heading: z.string(),
  body: z.string(),
});

const featureGridBlock = z.object({
  type: z.literal('featureGrid'),
  variant: blockVariant,
  eyebrow: z.string().optional(),
  heading: z.string(),
  intro: z.string().optional(),
  items: z
    .array(
      z.object({
        n: z.string().optional(),
        title: z.string(),
        detail: z.string(),
      }),
    )
    .min(1),
});

const galleryBlock = (image: ImageFunction) =>
  z.object({
    type: z.literal('gallery'),
    variant: blockVariant,
    eyebrow: z.string().optional(),
    heading: z.string(),
    items: z.array(mediaItem(image)).min(1),
  });

const ctaBlock = z.object({
  type: z.literal('cta'),
  heading: z.string(),
  body: z.string().optional(),
  buttonLabel: z.string(),
  // An internal path ("/contact/") or an https:// / mailto: / tel: URL.
  // scripts/check-content.mjs verifies internal paths point at a real page.
  buttonHref: z.string(),
});

// Keystatic represents "one of several named shapes" (content-schemas.ts's
// `z.discriminatedUnion('type', [...])`) as a fields.conditional() array
// element, which stores each item as `{ discriminant: "richText", value:
// {...the block's own fields...} }` — confirmed against a real save, not
// assumed (see docs/CMS-KEYSTATIC.md) — not the flat `{ type: "richText",
// ...fields }` shape the rest of the codebase already expects. Normalize on
// the way in so every other consumer never has to know this wrapper exists.
const conditionalBlockToFlat = (val: unknown) => {
  if (val && typeof val === 'object' && 'discriminant' in (val as Record<string, unknown>)) {
    const wrapped = val as { discriminant: string; value?: Record<string, unknown> };
    return { type: wrapped.discriminant, ...(wrapped.value ?? {}) };
  }
  return val;
};

export const landingSchema = (image: ImageFunction) =>
  z.object({
    draft: z.boolean().default(false),
    title: z.string(),
    description: z.string(),
    eyebrow: z.string().optional(),
    headline: z.string(),
    intro: z.string(),
    blocks: z.preprocess(
      (val) => (Array.isArray(val) ? val.map(conditionalBlockToFlat) : val),
      z
        .array(
          z.discriminatedUnion('type', [
            richTextBlock,
            featureGridBlock,
            galleryBlock(image),
            ctaBlock,
          ]),
        )
        .default([]),
    ),
    // The closing band every page ends with — defaults match the other
    // templates' copy; override only when the page needs its own ask.
    ctaHeading: z.string().optional(),
    ctaBody: z.string().optional(),
  });

// About, Contact and the three legal pages (Privacy/Cookies/Accessibility)
// were still plain hardcoded Astro files — the one remaining gap the
// homepage/header/footer migration above didn't close. Same file()-loader
// singleton pattern, same anti-duplication rule (offices reuse the same
// shape as footerSchema's, not re-typed). Body copy that needs a real link
// or inline <code> (a GDPR/WCAG reference, a cross-link to another legal
// page) goes through src/lib/richtext.ts's tiny safe subset rather than
// HTML/Markdown — see that file for why.
const office = z.object({
  heading: z.string(),
  addressLines: z.array(z.string()),
  phones: z.array(z.string()).default([]),
  email: z.string().optional(),
  // A map/contact link is sometimes still pending (e.g. Cork's street
  // address, per CLAUDE.md) — optional rather than guessed.
  note: z.string().optional(),
  mapQuery: z.string().optional(),
});

export const aboutSchema = () =>
  z.object({
    title: z.string(),
    description: z.string(),
    heroEyebrow: z.string(),
    heroHeading: z.string(),
    heroIntro: z.string(),
    valuesEyebrow: z.string(),
    valuesHeading: z.string(),
    values: z.array(feature.omit({ n: true })).min(1),
    partnersEyebrow: z.string(),
    partnersHeading: z.string(),
    partnersIntro: z.string(),
    certifications: z
      .array(
        z.object({
          text: z.string(),
          logo: z.enum(['siemens', 'cognex']),
        }),
      )
      .default([]),
    partnersNote: z.string().optional(),
    reasonsEyebrow: z.string(),
    reasonsHeading: z.string(),
    reasons: z.array(feature).min(1),
    offices: z.array(office).min(1),
    teamEyebrow: z.string(),
    teamHeading: z.string(),
    teamBody: z.string(),
    ctaHeading: z.string(),
    ctaBody: z.string(),
  });

export const contactSchema = () =>
  z.object({
    title: z.string(),
    description: z.string(),
    heroEyebrow: z.string(),
    heroHeading: z.string(),
    heroIntro: z.string(),
    formHeading: z.string().optional(),
    offices: z.array(office).min(1),
  });

const legalTable = z.object({
  headers: z.array(z.string()).min(1),
  // Either real rows (one per array, matching headers' length) or a single
  // merged note row (e.g. Cookie Policy's "none set at publish time") —
  // never both, so the component never has to guess which to render.
  rows: z.array(z.array(z.string())).optional(),
  note: z.string().optional(),
});

const legalSection = z.object({
  heading: z.string(),
  body: z.string().optional(),
  listItems: z.array(z.string()).default([]),
  table: optionalViaConditional(legalTable),
});

export const legalPageSchema = () =>
  z.object({
    title: z.string(),
    description: z.string(),
    eyebrow: z.string().default('Legal'),
    heading: z.string(),
    // The full meta line under the h1, label included — pages mean
    // different things by it ("Last updated" vs. Accessibility's "Last
    // audited"), so the label isn't assumed/hardcoded by the layout.
    lastUpdated: z.string().optional(),
    // The bordered callout box Privacy/Cookies open with — not every legal
    // page needs one (Accessibility doesn't).
    flag: z.string().optional(),
    sections: z.array(legalSection).min(1),
  });

// The homepage's own copy — hero, stats, "why us" reasons, section
// intros and the CTA band — none of which has a dedicated collection of
// its own. A singleton, not a folder of many entries, so content.config.ts
// uses a custom singletonLoader rather than Astro's own file()/glob()
// loaders: file() treats a JSON object's top-level keys as entry ids,
// which doesn't fit "the whole file is one entry, unwrapped" — so
// home.json is flat top-level fields (no `{ "home": { ... } }` wrapper)
// and this collection always has exactly one entry, id "home" (see
// getEntry('home', 'home') in index.astro). Keystatic's home singleton in
// keystatic.config.ts writes that same flat shape directly, so what the
// CMS writes matches what this loader expects.
//
// Which service/project cards the homepage features (and in what order)
// is a slug list here, not duplicated blurb text — the card's title,
// description, icon and link always come live from the services/
// projects collections above, so editing a service's copy there is
// never silently out of sync with what the homepage shows. The
// industries teaser always shows all 4 (there are only 4), so it needs
// no such list.
export const homeSchema = () =>
  z.object({
    heroEyebrow: z.string(),
    heroHeadline: z.string(),
    heroLede: z.string(),
    heroNote: z.string(),
    stats: z
      .array(
        z.object({
          value: z.number(),
          suffix: z.string().default(''),
          label: z.string(),
        }),
      )
      .length(4),
    statsFootnote: z.string(),
    servicesEyebrow: z.string(),
    servicesHeading: z.string(),
    servicesIntro: z.string(),
    featuredServiceSlugs: z.array(z.string()),
    reasonsEyebrow: z.string(),
    reasonsHeading: z.string(),
    reasons: z.array(
      z.object({
        n: z.string(),
        title: z.string(),
        detail: z.string(),
      }),
    ),
    industriesEyebrow: z.string(),
    industriesHeading: z.string(),
    projectsEyebrow: z.string(),
    projectsHeading: z.string(),
    featuredProjectSlugs: z.array(z.string()),
    partnersLabel: z.string(),
    partnerCertChips: z.array(z.string()),
    ctaHeading: z.string(),
    ctaBody: z.string(),
  });

// Site chrome (header nav, footer) — same singleton file()-loader pattern
// as `home` above, and the same anti-duplication rule: a nav item that
// drills into one of the 3 real collections (Services/Industries/
// Products) declares which one via `childrenSource` rather than
// re-typing that collection's labels/links here, so adding or renaming a
// service never requires a second edit in the header. Top-level items
// with nothing to drill into (Projects/About/Contact) are plain
// label+href pairs.
export const headerSchema = () =>
  z.object({
    ctaLabel: z.string(),
    navItems: z.array(
      z.object({
        label: z.string(),
        href: z.string(),
        childrenSource: z.enum(['none', 'services', 'industries', 'products']).default('none'),
      }),
    ),
  });

// The footer's real content — office details, company links, legal
// line — all previously hardcoded directly in SiteFooter.astro. `year`
// stays computed at render time (see SiteFooter.astro), not a field
// here: it would silently go stale otherwise.
export const footerSchema = () =>
  z.object({
    wordmark: z.string(),
    blurb: z.string(),
    blurbHighlight: z.string().optional(),
    offices: z.array(
      z.object({
        heading: z.string(),
        tag: z.string().optional(),
        addressLines: z.array(z.string()),
        phones: z.array(z.string()).default([]),
        email: z.string().optional(),
      }),
    ),
    companyLinks: z.array(
      z.object({
        label: z.string(),
        href: z.string(),
      }),
    ),
    copyrightSuffix: z.string(),
    bottomTagline: z.string(),
  });

/**
 * Every collection's schema, keyed by Astro collection name. `kind` says how
 * the collection is stored: a folder of one-JSON-file-per-entry ('folder'),
 * or a single file holding one entry under its own name ('file').
 */
export const collectionSchemas = (image: ImageFunction) => ({
  services: { kind: 'folder', schema: servicesSchema(image) },
  products: { kind: 'folder', schema: productsSchema(image) },
  industries: { kind: 'folder', schema: industriesSchema(image) },
  projects: { kind: 'folder', schema: projectsSchema(image) },
  landing: { kind: 'folder', schema: landingSchema(image) },
  news: { kind: 'folder', schema: newsSchema(image) },
  home: { kind: 'file', schema: homeSchema() },
  header: { kind: 'file', schema: headerSchema() },
  footer: { kind: 'file', schema: footerSchema() },
  about: { kind: 'file', schema: aboutSchema() },
  contact: { kind: 'file', schema: contactSchema() },
  privacy: { kind: 'file', schema: legalPageSchema() },
  cookies: { kind: 'file', schema: legalPageSchema() },
  accessibility: { kind: 'file', schema: legalPageSchema() },
});
