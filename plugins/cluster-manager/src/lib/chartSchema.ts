import { expandedSize, MAX_SCHEMA_SIZE, targetOf } from './expandedSize';

type Schema = Record<string, unknown>;

/** Keywords that hold schemas by name, whose names are no keywords. */
const NAMED_SCHEMAS = new Set([
  'properties',
  'patternProperties',
  '$defs',
  'definitions',
  'dependentSchemas',
  'dependencies',
]);

/** Keywords that hold a value, not a schema. */
const VALUES = new Set(['enum', 'const', 'default', 'example', 'examples']);

/** A schema document with each schema in it changed, the outer ones first. */
export function mapSchemas(
  schema: unknown,
  change: (schema: Schema) => Schema,
): unknown {
  if (Array.isArray(schema)) {
    return schema.map(entry => mapSchemas(entry, change));
  }
  if (!isObject(schema)) {
    return schema;
  }
  return mapped(change(schema), (value, key) => {
    if (VALUES.has(key)) {
      return value;
    }
    return NAMED_SCHEMAS.has(key) && isObject(value)
      ? mapped(value, entry => mapSchemas(entry, change))
      : mapSchemas(value, change);
  });
}

function mapped(
  value: Schema,
  change: (entry: unknown, key: string) => unknown,
): Schema {
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, change(entry, key)]),
  );
}

/** Where the chart's referenced files sit in the bundled schema. */
const FILES_KEY = 'x-chart-files';

/** A chart file as a URL, for relative references only: nothing reads it. */
const CHART_BASE = 'chart://archive/';

/**
 * The schema and the chart files it references as one document: a relative
 * `$ref` to a file cluster-manager sent becomes a reference inside the
 * document. Any other reference stays as it is, and resolves to nothing. Each
 * file is read by its own draft, as cluster-manager's validator reads it, and
 * written as 2020-12 (`asLatestDraft`). Throws where its references make it
 * too large to walk.
 */
export function bundleChartSchema(
  schema: unknown,
  refs: Record<string, unknown> = {},
): unknown {
  const names = Object.keys(refs);
  const pointers = new Map([
    [`${CHART_BASE}values.schema.json`, '#'],
    ...names.map((name, index): [string, string] => [
      new URL(encodeURI(name), CHART_BASE).href,
      `#/${FILES_KEY}/${index}`,
    ]),
  ]);

  const bundled = (document: unknown, file: string): unknown => {
    if (!isObject(document)) {
      return document;
    }
    // The document's own address, which its references may use: they are
    // rewritten to where it sits now.
    const { $id, id, $schema: _draft, ...rest } = document;
    const version = draftOf(document);
    const own = version === 4 ? id : $id;
    const fileUrl = new URL(encodeURI(file), CHART_BASE).href;
    const base = (typeof own === 'string' && resolved(own, fileUrl)) || fileUrl;
    const here = pointers.get(fileUrl) ?? '#';

    const pointerOf = (ref: string): string | undefined => {
      const target = resolved(ref, base);
      if (!target) {
        return undefined;
      }
      const [address, fragment = ''] = target.split('#');
      const pointer =
        address === base.split('#')[0] ? here : pointers.get(address);
      if (pointer === undefined) {
        return undefined;
      }
      // An anchor's name holds in the whole document.
      return fragment && !fragment.startsWith('/')
        ? `#${fragment}`
        : `${pointer}${fragment}`;
    };
    return mapSchemas(rest, node =>
      asLatestDraft(
        typeof node.$ref === 'string'
          ? { ...node, $ref: pointerOf(node.$ref) ?? node.$ref }
          : node,
        version,
      ),
    );
  };

  const root = bundled(schema, 'values.schema.json');
  const bundle =
    names.length > 0 && isObject(root)
      ? {
          ...root,
          [FILES_KEY]: Object.fromEntries(
            names.map((name, index) => [index, bundled(refs[name], name)]),
          ),
        }
      : root;
  if (expandedSchemaSize(bundle) > MAX_SCHEMA_SIZE) {
    throw new Error('The schema is too large to check');
  }
  return bundle;
}

/** The size of a schema with each `$ref` written out; throws where one is missing. */
function expandedSchemaSize(root: unknown): number {
  const schemas = new Set<object>();
  const named = new Map<string, Schema>();
  mapSchemas(root, node => {
    schemas.add(node);
    const { $id, $anchor, $dynamicAnchor } = node;
    [$anchor, $dynamicAnchor].forEach(name => named.set(`#${name}`, node));
    if (typeof $id === 'string') {
      named.set($id, node);
    }
    return node;
  });
  return expandedSize(root, node => {
    const { $ref } = node as Schema;
    if (typeof $ref !== 'string' || !schemas.has(node)) {
      return undefined;
    }
    const target = named.get($ref) ?? targetOf(root, $ref);
    if (target === undefined) {
      throw new Error('The schema has a reference to nothing in the chart');
    }
    return target;
  });
}

/**
 * The schema for an editor's completions. They match patterns with
 * JavaScript's own engine as the person types, where a chart's `^(a+)*$`
 * freezes the page, and need none to offer keys.
 */
export function completionSchema(
  schema: unknown,
  refs?: Record<string, unknown>,
): unknown {
  return mapSchemas(
    bundleChartSchema(schema, refs),
    ({ pattern, patternProperties, format, ...rest }) => rest,
  );
}

/** The draft of a file, as a number: 2020-12 where it names none. */
function draftOf(document: Schema): number {
  const name = typeof document.$schema === 'string' ? document.$schema : '';
  const old = /draft-0([467])/.exec(name);
  if (old) {
    return Number(old[1]);
  }
  return name.includes('2019-09') ? 2019 : 2020;
}

/**
 * The draft each keyword came with, from cluster-manager's validator
 * (`jsonschema` v6, `objcompiler.go`), which ignores it in an earlier one.
 * Those of draft-04 are not listed.
 */
const KEYWORD_SINCE: Record<string, number> = {
  const: 6,
  contains: 6,
  propertyNames: 6,
  if: 7,
  then: 7,
  else: 7,
  $anchor: 2019,
  $recursiveRef: 2019,
  $recursiveAnchor: 2019,
  minContains: 2019,
  maxContains: 2019,
  dependentRequired: 2019,
  dependentSchemas: 2019,
  unevaluatedItems: 2019,
  unevaluatedProperties: 2019,
  $dynamicRef: 2020,
  $dynamicAnchor: 2020,
  prefixItems: 2020,
};

/** Ajv's own keywords, which no draft has: `$async` makes its answer a promise. */
const AJV_ONLY = new Set(['nullable', '$async', 'discriminator']);

/**
 * Up to draft-07 what stands beside a `$ref` is ignored, but for what a
 * reference may point into and for `const`, which the validator still checks.
 */
const KEPT_WITH_REF = new Set(['$ref', '$defs', 'definitions', 'const']);

/** Marks a schema with a rule that only cluster-manager checks. */
export const REVIEW_ONLY = 'x-review-only';

/** Whether a schema has a rule that means something else to Ajv. */
function isReviewOnly(schema: Schema, version: number): boolean {
  return (
    (version >= 2019 && typeof schema.$recursiveRef === 'string') ||
    // Ajv follows it to an anchor of the root document alone.
    (version >= 2020 && typeof schema.$dynamicRef === 'string') ||
    // Ajv counts other items beside `contains` as evaluated.
    (version >= 2019 && schema.unevaluatedItems !== undefined)
  );
}

/**
 * One schema of a draft written as 2020-12, so that a single validator checks
 * the files of every draft: without what cluster-manager's validator ignores
 * in that draft, and with what was spelled another way.
 */
function asLatestDraft(schema: Schema, version: number): Schema {
  const {
    $id,
    id,
    items,
    additionalItems,
    minimum,
    maximum,
    exclusiveMinimum,
    exclusiveMaximum,
    ...rest
  } = schema;
  if (typeof schema.$schema === 'string' && ($id ?? id) !== undefined) {
    // A document of its own, with its own draft.
    throw new Error('A schema inside another with its own $schema');
  }
  const result: Schema = Object.fromEntries(
    Object.entries(rest).filter(
      ([key]) =>
        !AJV_ONLY.has(key) &&
        !(KEYWORD_SINCE[key] > version) &&
        // Checked up to draft-07 only.
        !(key === 'format' && version >= 2019),
    ),
  );
  const own = version === 4 ? id : $id;
  if (typeof own === 'string') {
    // An anchor's name was an id once.
    const anchor = version < 2019 && /^#([^/].*)$/.exec(own);
    result[anchor ? '$anchor' : '$id'] = anchor ? anchor[1] : own;
  }
  if (version < 2020 && Array.isArray(items)) {
    result.prefixItems = items;
    if (additionalItems !== undefined) {
      result.items = additionalItems;
    }
  } else if (items !== undefined) {
    result.items = items;
  }
  Object.assign(
    result,
    limit('minimum', 'exclusiveMinimum', minimum, exclusiveMinimum),
    limit('maximum', 'exclusiveMaximum', maximum, exclusiveMaximum),
  );
  if (isReviewOnly(schema, version)) {
    delete result.$recursiveRef;
    delete result.$dynamicRef;
    delete result.unevaluatedItems;
    result[REVIEW_ONLY] = true;
  }
  return version < 2019 && typeof schema.$ref === 'string'
    ? Object.fromEntries(
        Object.entries(result).filter(([key]) => KEPT_WITH_REF.has(key)),
      )
    : result;
}

/** A limit, whose exclusive form was `true` beside it in draft-04. */
function limit(
  key: string,
  exclusiveKey: string,
  value: unknown,
  exclusive: unknown,
): Schema {
  if (exclusive === true) {
    return value === undefined ? {} : { [exclusiveKey]: value };
  }
  return {
    ...(value !== undefined && { [key]: value }),
    ...(typeof exclusive === 'number' && { [exclusiveKey]: exclusive }),
  };
}

function resolved(ref: string, base: string): string | undefined {
  try {
    return new URL(ref, base).href;
  } catch {
    return undefined;
  }
}

export function isObject(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
