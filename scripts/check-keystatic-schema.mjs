// CMS drift guard (Keystatic replacement for the old Decap-based
// check-cms-schema.mjs): fails when keystatic.config.ts (what editors can
// see and save) disagrees with src/lib/content-schemas.ts (what the build
// accepts) — same purpose and same two schemas compared, just read from
// Keystatic's config shape instead of config.yml's widget list.
//
// Run: npm run cms:check   (also part of `npm run build` and CI)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, schemasFor } from './lib/schemas.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const keystaticConfig = (await import(pathToFileURL(path.join(root, 'keystatic.config.ts')).href))
  .default;

const errors = [];
const warnings = [];

/**
 * Keystatic field object -> the same Descriptor shape scripts/lib/schemas.mjs
 * produces, so the comparison logic below can be shared with intent (even
 * though this file doesn't literally import check-cms-schema.mjs's compare()
 * — the two check genuinely different source shapes and are easier to keep
 * correct as separate, readable functions than forced into one).
 */
function describeKeystaticField(field) {
  const isRequired = field.validation?.isRequired !== false;
  const base = { required: isRequired, hasDefault: field.defaultValue !== undefined };

  if (field.kind === 'array') {
    const element =
      field.element?.kind === 'conditional'
        ? describeUnion(field.element)
        : describeKeystaticField(field.element);
    return { ...base, kind: 'array', element };
  }

  if (field.kind === 'object') {
    return {
      ...base,
      kind: 'object',
      fields: Object.fromEntries(
        Object.entries(field.fields).map(([name, child]) => [name, describeKeystaticField(child)]),
      ),
    };
  }

  if (field.kind === 'conditional') {
    // Two uses in this config: a discriminated union as a bare field (not
    // inside an array — not used currently, but handled for completeness),
    // and the "optional whole object" pattern (a boolean discriminant with
    // branches keyed "true"/"false", used for a legal section's table and
    // a news post's image — see content-schemas.ts's optionalViaConditional
    // for why). Distinguish by the discriminant's own branch keys.
    const branchKeys = new Set(Object.keys(field.values));
    if (branchKeys.size === 2 && branchKeys.has('true') && branchKeys.has('false')) {
      const trueBranch = field.values.true;
      if (trueBranch.kind !== 'object') {
        throw new Error(
          'Expected the "true" branch of an optional-object conditional to be an object field.',
        );
      }
      return {
        required: false,
        hasDefault: false,
        kind: 'object',
        fields: Object.fromEntries(
          Object.entries(trueBranch.fields).map(([name, child]) => [
            name,
            describeKeystaticField(child),
          ]),
        ),
      };
    }
    return { ...base, ...describeUnion(field) };
  }

  // Leaf "form" fields: text/integer/number/checkbox/select/slug/image/
  // relationship/multiRelationship. formKind distinguishes the few that
  // don't serialize as a plain scalar.
  if (field.formKind === 'slug') return { ...base, kind: 'string' };
  if (field.formKind === 'asset') return { ...base, kind: 'image' };
  if (field.options) return { ...base, kind: 'enum', options: field.options.map((o) => o.value) };

  const sample = field.defaultValue?.();
  if (Array.isArray(sample))
    return {
      ...base,
      kind: 'array',
      element: { kind: 'string', required: true, hasDefault: false },
    };
  if (typeof sample === 'boolean') return { ...base, kind: 'boolean' };
  if (typeof sample === 'number') return { ...base, kind: 'number' };
  return { ...base, kind: 'string' };
}

/** A fields.conditional() used as a discriminated union (e.g. landing's blocks). */
function describeUnion(conditionalField) {
  const variants = {};
  for (const [tag, variant] of Object.entries(conditionalField.values)) {
    if (variant.kind !== 'object') {
      throw new Error(`Union variant "${tag}" must be an object field.`);
    }
    variants[tag] = {
      kind: 'object',
      required: true,
      hasDefault: false,
      fields: Object.fromEntries(
        Object.entries(variant.fields).map(([name, child]) => [
          name,
          describeKeystaticField(child),
        ]),
      ),
    };
  }
  return { kind: 'union', discriminator: 'type', required: true, hasDefault: false, variants };
}

function compareFields(at, zFields, kFields, skip = []) {
  const zNames = Object.keys(zFields).filter((n) => !skip.includes(n));
  const kNames = Object.keys(kFields).filter((n) => !skip.includes(n));

  for (const name of zNames) {
    if (!kNames.includes(name)) {
      errors.push(
        `${at}.${name}: in the schema but has no field in keystatic.config.ts — editors can never set it`,
      );
    }
  }
  for (const name of kNames) {
    if (!zNames.includes(name)) {
      errors.push(
        `${at}.${name}: has a field in keystatic.config.ts but is not in the schema — Zod would silently drop it`,
      );
    }
  }
  for (const name of zNames) {
    if (kNames.includes(name)) compare(`${at}.${name}`, zFields[name], kFields[name]);
  }
}

function compare(at, z, k) {
  if (z.kind !== k.kind) {
    errors.push(
      `${at}: schema expects a ${z.kind}, but keystatic.config.ts's field produces a ${k.kind}`,
    );
    return;
  }

  if (z.required && !k.required) {
    errors.push(
      `${at}: required in the schema but optional in keystatic.config.ts — an editor could save an entry that fails the build`,
    );
  } else if (
    !z.required &&
    k.required &&
    !k.hasDefault &&
    z.kind !== 'boolean' &&
    z.kind !== 'array' &&
    z.kind !== 'object'
  ) {
    warnings.push(
      `${at}: optional in the schema but required in keystatic.config.ts (stricter than needed)`,
    );
  }

  switch (z.kind) {
    case 'enum': {
      const zo = [...z.options].sort().join(' | ');
      const ko = [...(k.options ?? [])].sort().join(' | ');
      if (zo !== ko)
        errors.push(`${at}: enum options differ — schema [${zo}] vs keystatic.config.ts [${ko}]`);
      break;
    }
    case 'array':
      compare(`${at}[]`, z.element, k.element);
      break;
    case 'object':
      compareFields(at, z.fields, k.fields);
      break;
    case 'union': {
      const zv = Object.keys(z.variants);
      const kv = Object.keys(k.variants);
      for (const v of zv) {
        if (!kv.includes(v))
          errors.push(
            `${at}: block type "${v}" is in the schema but has no matching conditional branch in keystatic.config.ts`,
          );
      }
      for (const v of kv) {
        if (!zv.includes(v))
          errors.push(`${at}: block type "${v}" is in keystatic.config.ts but not in the schema`);
      }
      for (const v of zv) {
        if (kv.includes(v))
          compareFields(`${at}<${v}>`, z.variants[v].fields, k.variants[v].fields, ['type']);
      }
      break;
    }
  }
}

// ── Map every schema collection/singleton to its Keystatic counterpart ─────
const schemas = schemasFor();
const matched = new Set();

for (const [name, { kind, schema }] of Object.entries(schemas)) {
  const z = describe(schema);
  const target =
    kind === 'folder' ? keystaticConfig.collections?.[name] : keystaticConfig.singletons?.[name];

  if (!target) {
    errors.push(
      `${name}: ${kind === 'folder' ? 'collection' : 'singleton'} exists in the schemas but not in keystatic.config.ts`,
    );
    continue;
  }
  matched.add(name);

  const kFields = Object.fromEntries(
    Object.entries(target.schema).map(([fname, field]) => [fname, describeKeystaticField(field)]),
  );
  compareFields(name, z.fields, kFields);
}

for (const name of Object.keys(keystaticConfig.collections ?? {})) {
  if (!matched.has(name))
    errors.push(
      `${name}: collection exists in keystatic.config.ts but not in src/lib/content-schemas.ts`,
    );
}
for (const name of Object.keys(keystaticConfig.singletons ?? {})) {
  if (!matched.has(name))
    errors.push(
      `${name}: singleton exists in keystatic.config.ts but not in src/lib/content-schemas.ts`,
    );
}

for (const w of warnings) console.warn(`  warn  ${w}`);
if (errors.length > 0) {
  console.error(
    `\nCMS drift: keystatic.config.ts and content-schemas.ts disagree (${errors.length} problem${errors.length === 1 ? '' : 's'}):\n`,
  );
  for (const e of errors) console.error(`  ✗ ${e}`);
  console.error('\nFix whichever side is wrong — they must describe the same fields.');
  process.exit(1);
}
console.log(
  `cms:check ok — ${matched.size} collections/singletons in sync between keystatic.config.ts and content-schemas.ts`,
);
