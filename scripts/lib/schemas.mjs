// Loads the content schemas (src/lib/content-schemas.ts) outside Astro and
// turns a Zod schema into a small plain-object description that the CMS
// drift guard, the content validator and the scaffold script all share.
//
// Needs Node >= 22.18 (native TypeScript type stripping) — see package.json
// "engines". content-schemas.ts is kept free of runtime `astro:*` imports
// precisely so this works.
import { z } from 'zod';

const mod = await import('../../src/lib/content-schemas.ts');

/**
 * Stand-in for Astro's `image()` helper, which only exists inside the Astro
 * build. Tagged so `describe()` can tell an image field from a plain string.
 * Pass your own (e.g. one that checks the file exists) to `schemasFor`.
 */
export const imageStub = () => z.string().meta({ cmsWidget: 'image' });

/** { services: { kind: 'folder' | 'file', schema }, ... } */
export function schemasFor(image = imageStub) {
  return mod.collectionSchemas(image);
}

/**
 * @typedef {{
 *   kind: 'string'|'number'|'boolean'|'enum'|'image'|'literal'|'array'|'object'|'union',
 *   required: boolean,
 *   hasDefault: boolean,
 *   defaultValue?: unknown,
 *   options?: string[],
 *   value?: unknown,
 *   element?: Descriptor,
 *   fields?: Record<string, Descriptor>,
 *   discriminator?: string,
 *   variants?: Record<string, Descriptor>,
 * }} Descriptor
 */

/** @returns {Descriptor} */
export function describe(schema) {
  let node = schema;
  let required = true;
  let hasDefault = false;
  let defaultValue;
  for (;;) {
    const def = node._zod.def;
    if (def.type === 'optional') {
      required = false;
      node = def.innerType;
    } else if (def.type === 'default') {
      required = false;
      hasDefault = true;
      defaultValue = def.defaultValue;
      node = def.innerType;
    } else if (def.type === 'pipe') {
      // z.preprocess(fn, schema) — content-schemas.ts's optionalViaConditional
      // wraps an otherwise-plain-object field this way so the CMS-specific
      // fields.conditional() wrapper Keystatic writes (`{ discriminant,
      // value }`) stays invisible to every other consumer. Follow `.out`
      // (the real, validated shape) and ignore `.in` (the preprocessing
      // step itself) — describe() only cares what a valid value looks like.
      node = def.out;
    } else {
      break;
    }
  }

  const def = node._zod.def;
  const base = { required, hasDefault, defaultValue };

  switch (def.type) {
    case 'string':
      return {
        ...base,
        kind: z.globalRegistry.get(node)?.cmsWidget === 'image' ? 'image' : 'string',
      };
    case 'number':
    case 'boolean':
      return { ...base, kind: def.type };
    case 'enum':
      return { ...base, kind: 'enum', options: Object.values(def.entries) };
    case 'literal':
      return { ...base, kind: 'literal', value: def.values[0] };
    case 'array':
      return { ...base, kind: 'array', element: describe(def.element) };
    case 'object':
      return {
        ...base,
        kind: 'object',
        fields: Object.fromEntries(
          Object.entries(def.shape).map(([name, child]) => [name, describe(child)]),
        ),
      };
    case 'union': {
      const variants = {};
      for (const option of def.options) {
        const described = describe(option);
        const key = def.discriminator;
        const tag = described.fields?.[key]?.value;
        if (!key || tag === undefined) {
          throw new Error('Only discriminated unions of objects are supported in content schemas.');
        }
        variants[String(tag)] = described;
      }
      return { ...base, kind: 'union', discriminator: def.discriminator, variants };
    }
    default:
      throw new Error(
        `Unsupported Zod type "${def.type}" in a content schema — extend scripts/lib/schemas.mjs.`,
      );
  }
}
