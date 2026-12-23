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

/** What a reference may point into beside a `$ref`. */
const KEPT_WITH_REF = new Set(['$ref', '$defs', 'definitions']);

/** A chart file as a URL, for relative references only: nothing reads it. */
const CHART_BASE = 'chart://archive/';

/**
 * The schema and the chart files it references as one document: a relative
 * `$ref` to a file cluster-manager sent becomes a reference inside the
 * document. Any other reference stays as it is, and resolves to nothing. What
 * cluster-manager's validator ignores by the draft of each file is left out.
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

  const isRootOld = isOldDraft(schema);

  const bundled = (document: unknown, file: string): unknown => {
    if (!isObject(document)) {
      return document;
    }
    // The document's own address, which its references may use: they are
    // rewritten to where it sits now. Its draft is the root's.
    const { $id, id, $schema: _draft, ...rest } = document;
    const own = $id ?? id;
    const isOld = isOldDraft(document);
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
    return mapSchemas(rest, node => {
      const hasRef = typeof node.$ref === 'string';
      const isIgnored = (key: string) =>
        // Up to draft-07 what stands beside a `$ref` is ignored. Ajv's option
        // for it holds for the root's draft, and never for a `type`.
        (isOld &&
          hasRef &&
          (key === 'type' || (!isRootOld && !KEPT_WITH_REF.has(key)))) ||
        // Later drafts check no format.
        (!isOld && key === 'format' && typeof node.format === 'string');
      return Object.fromEntries(
        Object.entries(node)
          .filter(([key]) => !isIgnored(key))
          .map(([key, value]) => [
            key,
            key === '$ref' && typeof value === 'string'
              ? (pointerOf(value) ?? value)
              : value,
          ]),
      );
    });
  };

  const root = bundled(schema, 'values.schema.json');
  return names.length > 0 && isObject(root)
    ? {
        ...root,
        [FILES_KEY]: Object.fromEntries(
          names.map((name, index) => [index, bundled(refs[name], name)]),
        ),
      }
    : root;
}

export function draftOf(schema: unknown): string {
  return isObject(schema) && typeof schema.$schema === 'string'
    ? schema.$schema
    : '';
}

/** Up to draft-07. */
export function isOldDraft(schema: unknown): boolean {
  return /draft-0[467]/.test(draftOf(schema));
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
