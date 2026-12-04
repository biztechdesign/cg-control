// Keystatic CMS config — the real content layer, replacing Decap.
//
// Every field here mirrors src/lib/content-schemas.ts (the build's actual
// source of truth) field-for-field; `scripts/check-keystatic-schema.mjs`
// fails the build if they drift. See docs/CMS-KEYSTATIC.md for how editors
// use this, what's verified end-to-end vs. not, and the manual setup steps
// a human still needs to do (GitHub App, Cloudflare env vars, branch
// protection). See docs/CMS-KEYSTATIC-SPIKE.md for the go/no-go spike that
// preceded this and found/fixed the real image-field bug this file's
// comments below reference.
//
// Folder-per-entry layout (`path: '<collection>/*/'`, trailing slash) is
// required, not a style choice: Keystatic's image fields resolve/write
// relative to the entry's own folder, so a flat `<collection>/<slug>.json`
// layout (Decap's shape) silently drops existing photo references on an
// unrelated save — confirmed empirically, see the spike doc. Moving every
// entry into its own `<slug>/index.json` folder (with its images moved
// alongside, same relative path strings) fixed this with zero content
// drift — verified by diffing every migrated entry's parsed JSON against
// its pre-migration value.
//
// A second real bug, also found empirically: Astro's content-layer image()
// resolution breaks across DIFFERENT entries that happen to reference an
// identically-named file (e.g. two entries both using "images/foo.jpg"),
// even in different collections — its build-time asset map is keyed by the
// bare path string, not scoped per entry. Fixed by renaming every colliding
// file to a globally-unique name (e.g. "foo-services-automation.jpg") when
// migrating; this is now a hard rule for any new image added to more than
// one entry (cg-media should give every upload a collection+slug-qualified
// filename, not reuse a generic one like "photo.jpg").
import { config, fields, collection, singleton } from '@keystatic/core';

// Shared across services/products/industries — the alternating-background
// inline section every one of those detail pages can add, matching
// content-schemas.ts's `extraSection`.
const extraSections = () =>
  fields.array(
    fields.object({
      variant: fields.select({
        label: 'Background',
        options: [
          { label: 'default', value: 'default' },
          { label: 'alt', value: 'alt' },
        ],
        defaultValue: 'default',
      }),
      eyebrow: fields.text({ label: 'Eyebrow' }),
      heading: fields.text({ label: 'Heading' }),
      body: fields.text({ label: 'Body', multiline: true }),
    }),
    { label: 'Extra sections', itemLabel: (props) => props.fields.heading.value || 'Section' },
  );

// Shared across services/products/industries/projects/landing galleries —
// matches content-schemas.ts's `mediaItem()`. `directory` is the
// COLLECTION's own folder (not a nested .../images subfolder) — see the
// file header comment above for why.
const mediaField = (collectionDir: string) =>
  fields.array(
    fields.object({
      image: fields.image({ label: 'Image', directory: collectionDir }),
      alt: fields.text({
        label: 'Alt text (describe what is actually shown — required for accessibility)',
      }),
      caption: fields.text({ label: 'Caption', validation: { isRequired: false } }),
      category: fields.text({ label: 'Category label', validation: { isRequired: false } }),
      frameColor: fields.text({
        label: 'Frame colour, e.g. #030305 (optional)',
        validation: { isRequired: false },
      }),
    }),
    { label: 'Photos', itemLabel: (props) => props.fields.alt.value || 'Photo' },
  );

const features = () =>
  fields.array(
    fields.object({
      n: fields.text({ label: 'Number (e.g. 01)' }),
      title: fields.text({ label: 'Title' }),
      detail: fields.text({ label: 'Detail', multiline: true }),
    }),
    { label: 'Features', itemLabel: (props) => props.fields.title.value || 'Feature' },
  );

// Privacy/Cookies/Accessibility share this exact shape — content-schemas.ts's
// `legalPageSchema`.
function legalPageFields() {
  return {
    title: fields.text({
      label: 'Page title (<title> tag)',
      validation: { length: { max: 60 } },
    }),
    description: fields.text({ label: 'Meta description', multiline: true }),
    eyebrow: fields.text({ label: 'Eyebrow', defaultValue: 'Legal' }),
    heading: fields.text({ label: 'Heading (page <h1>)' }),
    lastUpdated: fields.text({
      label:
        'Meta line under the heading, label included (e.g. "Last updated: ..." or Accessibility\'s "Last audited: ...")',
      validation: { isRequired: false },
    }),
    flag: fields.text({
      label: 'Flag callout (optional bordered note above the sections)',
      multiline: true,
      validation: { isRequired: false },
    }),
    sections: fields.array(
      fields.object({
        heading: fields.text({ label: 'Heading (<h2>)' }),
        body: fields.text({
          label: 'Body (a blank line starts a new paragraph)',
          multiline: true,
          validation: { isRequired: false },
        }),
        listItems: fields.array(fields.text({ label: 'Item' }), { label: 'Bullet list items' }),
        table: fields.conditional(
          fields.checkbox({ label: 'Add a data table?', defaultValue: false }),
          {
            false: fields.empty(),
            true: fields.object({
              headers: fields.array(fields.text({ label: 'Header' }), { label: 'Column headers' }),
              rows: fields.array(fields.array(fields.text({ label: 'Cell' }), { label: 'Row' }), {
                label: 'Rows (omit and use Note instead for a single merged-cell row)',
              }),
              note: fields.text({
                label: 'Note (renders as one row spanning every column)',
                validation: { isRequired: false },
              }),
            }),
          },
        ),
      }),
      {
        label: 'Sections (in page order)',
        itemLabel: (props) => props.fields.heading.value || 'Section',
      },
    ),
  };
}

// This file is bundled into the browser (Keystatic's admin UI imports it), so
// it must not touch `process` directly — doing so threw "process is not
// defined" and left /keystatic blank. It is also loaded by Node for
// scripts/check-keystatic-schema.mjs, where `import.meta.env` does not exist.
// Both cases are handled below.
const viteEnv: Record<string, string | boolean | undefined> =
  (import.meta as { env?: Record<string, string | boolean | undefined> }).env ?? {};
const nodeEnv: Record<string, string | undefined> =
  typeof process !== 'undefined' && process.env ? process.env : {};
// PUBLIC_-prefixed values are inlined into the browser bundle by Vite and are
// also read on the server; the un-prefixed names still work for server-only/Node use.
const envValue = (name: string): string | undefined =>
  (viteEnv[`PUBLIC_${name}`] as string | undefined) ?? nodeEnv[`PUBLIC_${name}`] ?? nodeEnv[name];

// `astro dev` runs without the Cloudflare adapter (see astro.config.mjs) and
// uses Keystatic's `local` storage so the admin works offline with no GitHub
// App. Production builds always use GitHub storage; set
// PUBLIC_KEYSTATIC_STORAGE=github to force it in dev as well.
const useLocalStorage = viteEnv.DEV === true && envValue('KEYSTATIC_STORAGE') !== 'github';

export default config({
  // GitHub storage mode — the repo identity below is read from environment
  // variables, falling back to a visible placeholder when unset (e.g. for
  // this file's own drift check, which only inspects the config's shape
  // and never actually talks to GitHub). The GitHub App credentials
  // themselves (KEYSTATIC_GITHUB_CLIENT_ID/CLIENT_SECRET, KEYSTATIC_SECRET)
  // are never referenced here at all — @keystatic/astro's own API routes
  // read those straight from the environment at request time. No real
  // value for any of this lives anywhere in this repo; see
  // docs/CMS-KEYSTATIC.md's manual-steps checklist for creating the real
  // GitHub App (a human does this, not an agent).
  storage: useLocalStorage
    ? { kind: 'local' }
    : {
        kind: 'github',
        repo: {
          owner: envValue('KEYSTATIC_GITHUB_REPO_OWNER') || 'REPLACE_WITH_GITHUB_OWNER',
          name: envValue('KEYSTATIC_GITHUB_REPO_NAME') || 'REPLACE_WITH_REPO_NAME',
        },
      },
  collections: {
    services: collection({
      label: 'Services',
      path: 'src/content/services/*/',
      format: { data: 'json' },
      slugField: 'headline',
      schema: {
        headline: fields.slug({
          name: { label: 'Headline', validation: { isRequired: true } },
        }),
        order: fields.integer({ label: 'Listing order', defaultValue: 0 }),
        cardIcon: fields.select({
          label: 'Card icon',
          options: [
            { label: 'gear', value: 'gear' },
            { label: 'monitor', value: 'monitor' },
            { label: 'shield', value: 'shield' },
            { label: 'stack', value: 'stack' },
            { label: 'eye', value: 'eye' },
            { label: 'wrench', value: 'wrench' },
          ],
          defaultValue: 'gear',
        }),
        cardDescription: fields.text({
          label: 'Card description (on /services/)',
          multiline: true,
        }),
        isNew: fields.checkbox({ label: 'New service badge', defaultValue: false }),
        title: fields.text({
          label: 'Page title (<title> tag)',
          validation: { length: { max: 60 } },
        }),
        description: fields.text({ label: 'Meta description', multiline: true }),
        eyebrow: fields.text({ label: 'Eyebrow' }),
        navLabel: fields.text({
          label: 'Nav label (optional — only if the headline is too long for the header dropdown)',
          validation: { isRequired: false },
        }),
        intro: fields.text({ label: 'Intro', multiline: true }),
        featuresHeading: fields.text({
          label: 'Title above the features list (optional — defaults to "Features")',
          validation: { isRequired: false },
        }),
        features: features(),
        standards: fields.array(fields.text({ label: 'Item' }), {
          label: 'Standards & technologies',
        }),
        media: mediaField('src/content/services'),
        heroImage: fields.image({
          label: 'Hero background photo (optional — full-width, behind the hero text)',
          directory: 'src/content/services',
          validation: { isRequired: false },
        }),
        extraSections: extraSections(),
      },
    }),

    products: collection({
      label: 'Products',
      path: 'src/content/products/*/',
      format: { data: 'json' },
      slugField: 'headline',
      schema: {
        headline: fields.slug({
          name: { label: 'Headline', validation: { isRequired: true } },
        }),
        order: fields.integer({ label: 'Listing order', defaultValue: 0 }),
        cardDescription: fields.text({
          label: 'Card description (on /products/)',
          multiline: true,
        }),
        title: fields.text({
          label: 'Page title (<title> tag)',
          validation: { length: { max: 60 } },
        }),
        description: fields.text({ label: 'Meta description', multiline: true }),
        eyebrow: fields.text({ label: 'Eyebrow' }),
        navLabel: fields.text({
          label: 'Nav label (optional — only if the headline is too long for the header dropdown)',
          validation: { isRequired: false },
        }),
        intro: fields.text({ label: 'Intro', multiline: true }),
        featuresHeading: fields.text({
          label: 'Title above the features list (optional — defaults to "Features")',
          validation: { isRequired: false },
        }),
        features: features(),
        standards: fields.array(fields.text({ label: 'Item' }), {
          label: 'Standards & technologies',
        }),
        media: mediaField('src/content/products'),
        heroImage: fields.image({
          label: 'Hero background photo (optional — full-width, behind the hero text)',
          directory: 'src/content/products',
          validation: { isRequired: false },
        }),
        extraSections: extraSections(),
      },
    }),

    industries: collection({
      label: 'Industries',
      path: 'src/content/industries/*/',
      format: { data: 'json' },
      slugField: 'headline',
      schema: {
        headline: fields.slug({
          name: { label: 'Headline', validation: { isRequired: true } },
        }),
        order: fields.integer({ label: 'Listing order', defaultValue: 0 }),
        cardDetail: fields.text({ label: 'Card detail (on /industries/)' }),
        title: fields.text({
          label: 'Page title (<title> tag)',
          validation: { length: { max: 60 } },
        }),
        description: fields.text({ label: 'Meta description', multiline: true }),
        eyebrow: fields.text({ label: 'Eyebrow' }),
        navLabel: fields.text({
          label: 'Nav label (optional — only if the headline is too long for the header dropdown)',
          validation: { isRequired: false },
        }),
        intro: fields.text({ label: 'Intro', multiline: true }),
        solutions: fields.array(fields.text({ label: 'Item' }), {
          label: 'Solutions delivered',
        }),
        certifications: fields.array(fields.text({ label: 'Item' }), {
          label: 'Certifications & standards',
        }),
        media: mediaField('src/content/industries'),
        heroImage: fields.image({
          label: 'Hero background photo (optional — full-width, behind the hero text)',
          directory: 'src/content/industries',
          validation: { isRequired: false },
        }),
        extraSections: extraSections(),
      },
    }),

    projects: collection({
      label: 'Projects / case studies',
      path: 'src/content/projects/*/',
      format: { data: 'json' },
      slugField: 'projectTitle',
      schema: {
        projectTitle: fields.slug({
          name: { label: 'Project title', validation: { isRequired: true } },
        }),
        order: fields.integer({ label: 'Listing order', defaultValue: 0 }),
        diagramFrameColor: fields.text({
          label: 'Diagram frame colour, e.g. #030305 (optional)',
          validation: { isRequired: false },
        }),
        heroImage: fields.image({
          label: 'Hero background photo (optional)',
          directory: 'src/content/projects',
          validation: { isRequired: false },
        }),
        relatedServiceSlugs: fields.multiRelationship({
          label:
            "Related service slugs (used on those services' Related projects section — e.g. automation, scada-hmi)",
          collection: 'services',
        }),
        filterSector: fields.select({
          label: 'Filter sector (matches a filter chip on /projects/)',
          options: [
            { label: 'Pharma & Life Sciences', value: 'Pharma & Life Sciences' },
            { label: 'Medical Devices', value: 'Medical Devices' },
            { label: 'Food, Beverage & Dairy', value: 'Food, Beverage & Dairy' },
            { label: 'Industrial Manufacturing', value: 'Industrial Manufacturing' },
          ],
          defaultValue: 'Industrial Manufacturing',
        }),
        listSummary: fields.text({ label: 'List summary (on /projects/)', multiline: true }),
        title: fields.text({
          label: 'Page title (<title> tag)',
          validation: { length: { max: 60 } },
        }),
        description: fields.text({ label: 'Meta description', multiline: true }),
        sector: fields.text({
          label: 'Sector (shown on the case study page — can differ from filter sector)',
        }),
        client: fields.text({ label: 'Client' }),
        clientNote: fields.text({
          label: 'Client note (e.g. publish-permission caveat)',
          multiline: true,
          validation: { isRequired: false },
        }),
        year: fields.text({
          label: 'Year (optional — leave blank rather than guessing)',
          validation: { isRequired: false },
        }),
        location: fields.text({ label: 'Location' }),
        contractType: fields.text({ label: 'Contract type' }),
        summary: fields.text({ label: 'Summary', multiline: true }),
        requirements: fields.array(fields.text({ label: 'Item' }), {
          label: 'Requirements & challenges',
        }),
        technologies: fields.array(fields.text({ label: 'Item' }), { label: 'Technologies' }),
        outcome: fields.text({ label: 'Outcome (heading)' }),
        benefits: fields.array(fields.text({ label: 'Item' }), { label: 'Benefits' }),
        diagramImage: fields.image({
          label: 'Diagram image (e.g. system architecture — optional)',
          directory: 'src/content/projects',
          validation: { isRequired: false },
        }),
        diagramAlt: fields.text({
          label: 'Diagram alt text (required for accessibility if an image is set)',
          validation: { isRequired: false },
        }),
        diagramCaption: fields.text({
          label: 'Diagram caption',
          validation: { isRequired: false },
        }),
      },
    }),

    // Block-based free-form pages (src/pages/[slug].astro). No real entries
    // yet (src/content/landing/ only holds _template.json) — this config
    // is written to match content-schemas.ts's discriminated union exactly,
    // but has NOT been round-trip tested against a real save the way
    // services/products/industries/projects have, since there is nothing
    // real to test with yet. Verify this against a real entry before
    // trusting it blindly — see docs/CMS-KEYSTATIC.md.
    landing: collection({
      label: 'Pages (block-based)',
      path: 'src/content/landing/*/',
      format: { data: 'json' },
      slugField: 'headline',
      schema: {
        headline: fields.slug({
          name: {
            label: 'Headline (page <h1> — also becomes the URL)',
            validation: { isRequired: true },
          },
        }),
        draft: fields.checkbox({
          label: 'Draft — hidden from the live site (visible only while developing locally)',
          defaultValue: false,
        }),
        title: fields.text({
          label: 'Page title (<title> tag, 60 characters max)',
          validation: { length: { max: 60 } },
        }),
        description: fields.text({
          label: 'Meta description (50–160 characters)',
          multiline: true,
        }),
        eyebrow: fields.text({
          label: 'Eyebrow (small label above the headline)',
          validation: { isRequired: false },
        }),
        intro: fields.text({ label: 'Intro paragraph', multiline: true }),
        blocks: fields.array(
          fields.conditional(
            fields.select({
              label: 'Block type',
              options: [
                { label: 'Text section', value: 'richText' },
                { label: 'Feature grid', value: 'featureGrid' },
                { label: 'Photo gallery', value: 'gallery' },
                { label: 'Call to action band', value: 'cta' },
              ],
              defaultValue: 'richText',
            }),
            {
              richText: fields.object({
                variant: fields.select({
                  label: 'Background',
                  options: [
                    { label: 'default', value: 'default' },
                    { label: 'alt', value: 'alt' },
                  ],
                  defaultValue: 'default',
                }),
                eyebrow: fields.text({ label: 'Eyebrow', validation: { isRequired: false } }),
                heading: fields.text({ label: 'Heading' }),
                body: fields.text({
                  label: 'Body (a blank line starts a new paragraph; plain text only)',
                  multiline: true,
                }),
              }),
              featureGrid: fields.object({
                variant: fields.select({
                  label: 'Background',
                  options: [
                    { label: 'default', value: 'default' },
                    { label: 'alt', value: 'alt' },
                  ],
                  defaultValue: 'default',
                }),
                eyebrow: fields.text({ label: 'Eyebrow', validation: { isRequired: false } }),
                heading: fields.text({ label: 'Heading' }),
                intro: fields.text({
                  label: 'Intro',
                  multiline: true,
                  validation: { isRequired: false },
                }),
                items: fields.array(
                  fields.object({
                    n: fields.text({
                      label: 'Number (e.g. 01)',
                      validation: { isRequired: false },
                    }),
                    title: fields.text({ label: 'Title' }),
                    detail: fields.text({ label: 'Detail', multiline: true }),
                  }),
                  { label: 'Items', itemLabel: (props) => props.fields.title.value || 'Item' },
                ),
              }),
              gallery: fields.object({
                variant: fields.select({
                  label: 'Background',
                  options: [
                    { label: 'default', value: 'default' },
                    { label: 'alt', value: 'alt' },
                  ],
                  defaultValue: 'default',
                }),
                eyebrow: fields.text({ label: 'Eyebrow', validation: { isRequired: false } }),
                heading: fields.text({ label: 'Heading' }),
                items: mediaField('src/content/landing'),
              }),
              cta: fields.object({
                heading: fields.text({ label: 'Heading' }),
                body: fields.text({
                  label: 'Body',
                  multiline: true,
                  validation: { isRequired: false },
                }),
                buttonLabel: fields.text({ label: 'Button label' }),
                buttonHref: fields.text({
                  label:
                    'Button link (a page path like /contact/, or an https:// / mailto: / tel: URL)',
                }),
              }),
            },
          ),
          { label: 'Content blocks (in page order)' },
        ),
        ctaHeading: fields.text({
          label: 'Closing band heading (optional — defaults to the standard "Ready to talk" copy)',
          validation: { isRequired: false },
        }),
        ctaBody: fields.text({
          label: 'Closing band body (optional)',
          multiline: true,
          validation: { isRequired: false },
        }),
      },
    }),

    // Ships with zero real posts (src/content/news/ only holds
    // _template.json) — same not-round-trip-tested caveat as `landing`
    // above, specifically for the optional `image` field below.
    news: collection({
      label: 'News',
      path: 'src/content/news/*/',
      format: { data: 'json' },
      slugField: 'headline',
      schema: {
        headline: fields.slug({
          name: {
            label: 'Headline (post <h1> — also becomes the URL)',
            validation: { isRequired: true },
          },
        }),
        draft: fields.checkbox({
          label: 'Draft — hidden from the live site (visible only while developing locally)',
          defaultValue: false,
        }),
        title: fields.text({
          label: 'Page title (<title> tag, 60 characters max)',
          validation: { length: { max: 60 } },
        }),
        description: fields.text({
          label: 'Meta description (50–160 characters)',
          multiline: true,
        }),
        date: fields.text({ label: 'Publish date (e.g. 2026-01-15)' }),
        summary: fields.text({ label: 'Summary (teaser shown on /news/)', multiline: true }),
        body: fields.text({
          label:
            'Body (a blank line starts a new paragraph; plain text plus [label](url), `code`, **bold**)',
          multiline: true,
        }),
        // content-schemas.ts's `image` is `mediaItem(image).optional()` — a
        // whole object that can be entirely absent. Keystatic has no
        // direct "optional object" primitive, so this uses a checkbox
        // discriminant via fields.conditional to approximate the same
        // present-or-absent semantic. NOT verified against a real save
        // (no real news entries exist yet) — check this works as expected
        // before publishing the first post with an image.
        image: fields.conditional(
          fields.checkbox({ label: 'Add an image?', defaultValue: false }),
          {
            false: fields.empty(),
            true: fields.object({
              image: fields.image({ label: 'Image', directory: 'src/content/news' }),
              alt: fields.text({
                label: 'Alt text (describe what is actually shown — required for accessibility)',
              }),
              caption: fields.text({ label: 'Caption', validation: { isRequired: false } }),
              category: fields.text({ label: 'Category label', validation: { isRequired: false } }),
              frameColor: fields.text({
                label: 'Frame colour, e.g. #030305 (optional)',
                validation: { isRequired: false },
              }),
            }),
          },
        ),
      },
    }),
  },

  singletons: {
    home: singleton({
      label: 'Homepage',
      path: 'src/content/home',
      format: { data: 'json' },
      schema: {
        heroEyebrow: fields.text({ label: 'Hero eyebrow' }),
        heroHeadline: fields.text({ label: 'Hero headline (page <h1>)' }),
        heroLede: fields.text({ label: 'Hero intro paragraph', multiline: true }),
        heroNote: fields.text({ label: 'Hero note (below the hero buttons)' }),
        stats: fields.array(
          fields.object({
            value: fields.number({ label: 'Value', defaultValue: 0 }),
            suffix: fields.text({
              label: 'Suffix (e.g. +)',
              validation: { isRequired: false },
              defaultValue: '',
            }),
            label: fields.text({ label: 'Label' }),
          }),
          {
            label: 'Stat strip (exactly 4 numbers)',
            validation: { length: { min: 4, max: 4 } },
            itemLabel: (props) => props.fields.label.value || 'Stat',
          },
        ),
        statsFootnote: fields.text({ label: 'Stat strip footnote', multiline: true }),
        servicesEyebrow: fields.text({ label: 'Services section eyebrow' }),
        servicesHeading: fields.text({ label: 'Services section heading' }),
        servicesIntro: fields.text({ label: 'Services section intro', multiline: true }),
        featuredServiceSlugs: fields.multiRelationship({
          label:
            'Featured services (in display order — title/description/icon always come live from the Services collection)',
          collection: 'services',
        }),
        reasonsEyebrow: fields.text({ label: '"Why us" section eyebrow' }),
        reasonsHeading: fields.text({ label: '"Why us" section heading' }),
        reasons: fields.array(
          fields.object({
            n: fields.text({ label: 'Number (e.g. 01)' }),
            title: fields.text({ label: 'Title' }),
            detail: fields.text({ label: 'Detail', multiline: true }),
          }),
          {
            label: '"Why us" reason tiles',
            itemLabel: (props) => props.fields.title.value || 'Reason',
          },
        ),
        industriesEyebrow: fields.text({ label: 'Industries section eyebrow' }),
        industriesHeading: fields.text({ label: 'Industries section heading' }),
        projectsEyebrow: fields.text({ label: 'Projects section eyebrow' }),
        projectsHeading: fields.text({ label: 'Projects section heading' }),
        featuredProjectSlugs: fields.multiRelationship({
          label:
            'Featured projects (in display order — title/summary always come live from the Projects collection)',
          collection: 'projects',
        }),
        partnersLabel: fields.text({ label: 'Partners & standards label' }),
        partnerCertChips: fields.array(fields.text({ label: 'Item' }), {
          label: 'Certification/standard chips (e.g. GAMP 5, 21 CFR Part 11)',
        }),
        ctaHeading: fields.text({ label: 'CTA band heading' }),
        ctaBody: fields.text({ label: 'CTA band body', multiline: true }),
      },
    }),

    header: singleton({
      label: 'Header',
      path: 'src/content/header',
      format: { data: 'json' },
      schema: {
        ctaLabel: fields.text({ label: 'CTA button label (top right, both desktop and mobile)' }),
        navItems: fields.array(
          fields.object({
            label: fields.text({ label: 'Label' }),
            href: fields.text({ label: 'Link' }),
            childrenSource: fields.select({
              label:
                "Dropdown children (leave as None for a plain link — the dropdown always shows that collection's real entries, never re-typed here)",
              options: [
                { label: 'None (plain link)', value: 'none' },
                { label: 'Services collection', value: 'services' },
                { label: 'Industries collection', value: 'industries' },
                { label: 'Products collection', value: 'products' },
              ],
              defaultValue: 'none',
            }),
          }),
          {
            label: 'Nav items (in display order)',
            itemLabel: (props) => props.fields.label.value || 'Item',
          },
        ),
      },
    }),

    footer: singleton({
      label: 'Footer',
      path: 'src/content/footer',
      format: { data: 'json' },
      schema: {
        wordmark: fields.text({ label: 'Wordmark' }),
        blurb: fields.text({ label: 'Blurb', multiline: true }),
        blurbHighlight: fields.text({
          label: 'Highlighted line after the blurb',
          validation: { isRequired: false },
        }),
        offices: fields.array(
          fields.object({
            heading: fields.text({ label: 'Heading (e.g. Dublin)' }),
            tag: fields.text({
              label: 'Tag (e.g. Head office)',
              validation: { isRequired: false },
            }),
            addressLines: fields.array(fields.text({ label: 'Line' }), {
              label: 'Address lines (one per line)',
            }),
            phones: fields.array(fields.text({ label: 'Phone' }), {
              label: 'Phone numbers',
            }),
            email: fields.text({ label: 'Email', validation: { isRequired: false } }),
          }),
          { label: 'Offices', itemLabel: (props) => props.fields.heading.value || 'Office' },
        ),
        companyLinks: fields.array(
          fields.object({
            label: fields.text({ label: 'Label' }),
            href: fields.text({ label: 'Link' }),
          }),
          { label: 'Company links', itemLabel: (props) => props.fields.label.value || 'Link' },
        ),
        copyrightSuffix: fields.text({ label: 'Copyright suffix (after "© <year>")' }),
        bottomTagline: fields.text({ label: 'Bottom tagline' }),
      },
    }),

    about: singleton({
      label: 'About',
      path: 'src/content/about',
      format: { data: 'json' },
      schema: {
        title: fields.text({
          label: 'Page title (<title> tag)',
          validation: { length: { max: 60 } },
        }),
        description: fields.text({ label: 'Meta description', multiline: true }),
        heroEyebrow: fields.text({ label: 'Hero eyebrow' }),
        heroHeading: fields.text({ label: 'Hero heading (page <h1>)' }),
        heroIntro: fields.text({ label: 'Hero intro paragraph', multiline: true }),
        valuesEyebrow: fields.text({ label: '"How we work" eyebrow' }),
        valuesHeading: fields.text({ label: '"How we work" heading' }),
        values: fields.array(
          fields.object({
            title: fields.text({ label: 'Title' }),
            detail: fields.text({ label: 'Detail', multiline: true }),
          }),
          {
            label: '"How we work" value tiles',
            itemLabel: (props) => props.fields.title.value || 'Value',
          },
        ),
        partnersEyebrow: fields.text({ label: 'Partners eyebrow' }),
        partnersHeading: fields.text({ label: 'Partners heading' }),
        partnersIntro: fields.text({ label: 'Partners intro', multiline: true }),
        certifications: fields.array(
          fields.object({
            text: fields.text({ label: 'Text' }),
            logo: fields.select({
              label: 'Badge',
              options: [
                { label: 'siemens', value: 'siemens' },
                { label: 'cognex', value: 'cognex' },
              ],
              defaultValue: 'siemens',
            }),
          }),
          {
            label: 'Certifications',
            itemLabel: (props) => props.fields.text.value || 'Certification',
          },
        ),
        partnersNote: fields.text({
          label: 'Partners note (e.g. a reconfirm-before-launch flag)',
          validation: { isRequired: false },
        }),
        reasonsEyebrow: fields.text({ label: '"Why us" eyebrow' }),
        reasonsHeading: fields.text({ label: '"Why us" heading' }),
        reasons: fields.array(
          fields.object({
            n: fields.text({ label: 'Number (e.g. 01)' }),
            title: fields.text({ label: 'Title' }),
            detail: fields.text({ label: 'Detail', multiline: true }),
          }),
          {
            label: '"Why us" reason tiles',
            itemLabel: (props) => props.fields.title.value || 'Reason',
          },
        ),
        offices: fields.array(
          fields.object({
            heading: fields.text({ label: 'Heading (e.g. Dublin)' }),
            addressLines: fields.array(fields.text({ label: 'Line' }), {
              label: 'Address lines (one per line)',
            }),
            phones: fields.array(fields.text({ label: 'Phone' }), { label: 'Phone numbers' }),
            email: fields.text({ label: 'Email', validation: { isRequired: false } }),
            note: fields.text({
              label: 'Note (e.g. "address pending")',
              validation: { isRequired: false },
            }),
            mapQuery: fields.text({
              label: 'Map search query (leave blank for no map link)',
              validation: { isRequired: false },
            }),
          }),
          { label: 'Offices', itemLabel: (props) => props.fields.heading.value || 'Office' },
        ),
        teamEyebrow: fields.text({ label: 'Team & careers eyebrow' }),
        teamHeading: fields.text({ label: 'Team & careers heading' }),
        teamBody: fields.text({ label: 'Team & careers body', multiline: true }),
        ctaHeading: fields.text({ label: 'Closing band heading' }),
        ctaBody: fields.text({ label: 'Closing band body', multiline: true }),
      },
    }),

    contact: singleton({
      label: 'Contact',
      path: 'src/content/contact',
      format: { data: 'json' },
      schema: {
        title: fields.text({
          label: 'Page title (<title> tag)',
          validation: { length: { max: 60 } },
        }),
        description: fields.text({ label: 'Meta description', multiline: true }),
        heroEyebrow: fields.text({ label: 'Hero eyebrow' }),
        heroHeading: fields.text({ label: 'Hero heading (page <h1>)' }),
        heroIntro: fields.text({ label: 'Hero intro paragraph', multiline: true }),
        formHeading: fields.text({
          label: 'Enquiry form title',
          validation: { isRequired: false },
        }),
        offices: fields.array(
          fields.object({
            heading: fields.text({ label: 'Heading (e.g. Dublin)' }),
            addressLines: fields.array(fields.text({ label: 'Line' }), {
              label: 'Address lines (one per line — leave empty for a non-address card)',
            }),
            phones: fields.array(fields.text({ label: 'Phone' }), { label: 'Phone numbers' }),
            email: fields.text({ label: 'Email', validation: { isRequired: false } }),
            note: fields.text({ label: 'Note', validation: { isRequired: false } }),
            mapQuery: fields.text({ label: 'Map search query', validation: { isRequired: false } }),
          }),
          {
            label: 'Offices / contact cards (e.g. Dublin, Cork, Email)',
            itemLabel: (props) => props.fields.heading.value || 'Card',
          },
        ),
      },
    }),

    privacy: singleton({
      label: 'Privacy Policy',
      path: 'src/content/privacy',
      format: { data: 'json' },
      schema: legalPageFields(),
    }),

    cookies: singleton({
      label: 'Cookie Policy',
      path: 'src/content/cookies',
      format: { data: 'json' },
      schema: legalPageFields(),
    }),

    accessibility: singleton({
      label: 'Accessibility Statement',
      path: 'src/content/accessibility',
      format: { data: 'json' },
      schema: legalPageFields(),
    }),
  },
});
