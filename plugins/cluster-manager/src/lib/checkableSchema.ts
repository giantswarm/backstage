import { goRegExp } from './goRegExp';

type Schema = Record<string, unknown>;

/**
 * The formats Ajv refuses nothing of that cluster-manager's validator takes.
 */
export const CHECKED_FORMATS = [
  'date',
  'time',
  'date-time',
  'duration',
  'hostname',
  'ipv4',
  'ipv6',
  'uuid',
  'json-pointer',
  'relative-json-pointer',
] as const;

/**
 * The formats cluster-manager's validator checks and the portal does not:
 * Ajv lacks them, or refuses values it takes (`a@localhost`,
 * `https://ä.example`). It ignores every other format, such as `url`.
 */
const SKIPPED_FORMATS = new Set([
  'email',
  'uri',
  'uri-reference',
  'uri-template',
  'iri',
  'iri-reference',
  'period',
  'semver',
  'regex',
]);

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

/**
 * Where a rule left out of a subschema makes the keyword refuse more, not
 * less: the keyword goes as a whole, with what depends on it.
 */
const REVERSING: Record<string, string[]> = {
  not: [],
  oneOf: [],
  if: ['then', 'else'],
  contains: ['minContains', 'maxContains'],
};

/**
 * A bundled schema without the rules JavaScript cannot check as
 * cluster-manager does, and whether there were any. A rule left out never
 * makes a value fail that cluster-manager takes: a mismatch reported here
 * is one there.
 */
export function checkableSchema(
  root: unknown,
  /** Whether formats are checked, by where the schema comes from. */
  checksFormats: { root: boolean; files: boolean[] },
  filesKey: string,
): { schema: unknown; isPartial: boolean } {
  let isPartial = false;

  const isSkipped = (key: string, value: unknown, formats: boolean) =>
    (key === 'pattern' && typeof value === 'string' && !goRegExp(value)) ||
    (key === 'format' && formats && SKIPPED_FORMATS.has(String(value)));

  /** Whether a rule is skipped in a schema or in one it refers to. */
  const isLossy = (schema: unknown, seen = new Set<unknown>()): boolean => {
    if (typeof schema !== 'object' || schema === null || seen.has(schema)) {
      return false;
    }
    seen.add(schema);
    if (Array.isArray(schema)) {
      return schema.some(entry => isLossy(entry, seen));
    }
    return Object.entries(schema).some(([key, value]) => {
      if (VALUES.has(key)) {
        return false;
      }
      if (key === '$ref' && typeof value === 'string') {
        const target = targetOf(root, value);
        // An anchor, say: not followed, so not trusted.
        return target === undefined || isLossy(target, seen);
      }
      if (key === '$dynamicRef' || key === '$recursiveRef') {
        return true;
      }
      return (
        // Formats count wherever they are: the draft may be another file's.
        isSkipped(key, value, true) ||
        (key === 'patternProperties' &&
          isObject(value) &&
          Object.keys(value).some(name => !goRegExp(name))) ||
        (NAMED_SCHEMAS.has(key) && isObject(value)
          ? Object.values(value).some(entry => isLossy(entry, seen))
          : isLossy(value, seen))
      );
    });
  };

  const reduced = (schema: unknown, formats: boolean): unknown => {
    if (Array.isArray(schema)) {
      return schema.map(entry => reduced(entry, formats));
    }
    if (!isObject(schema)) {
      return schema;
    }
    const left = new Set<string>();
    const names = Object.keys(
      isObject(schema.patternProperties) ? schema.patternProperties : {},
    );
    if (names.some(name => !goRegExp(name))) {
      // A key only that pattern allows would count as additional.
      left.add('additionalProperties');
      isPartial = true;
    }
    for (const [key, dependents] of Object.entries(REVERSING)) {
      if (key in schema && isLossy(schema[key])) {
        [key, ...dependents].forEach(name => left.add(name));
        isPartial = true;
      }
    }
    const entries: [string, unknown][] = [];
    for (const [key, value] of Object.entries(schema)) {
      if (left.has(key)) {
        continue;
      }
      if (isSkipped(key, value, formats)) {
        isPartial = true;
      } else if (key === 'format' && typeof value === 'string') {
        if (formats) {
          entries.push([key, value]);
        }
      } else if (VALUES.has(key)) {
        entries.push([key, value]);
      } else if (key === filesKey && schema === root && isObject(value)) {
        entries.push([
          key,
          mapped(value, (file, name) =>
            reduced(file, checksFormats.files[Number(name)]),
          ),
        ]);
      } else if (NAMED_SCHEMAS.has(key) && isObject(value)) {
        const kept =
          key === 'patternProperties'
            ? Object.fromEntries(
                Object.entries(value).filter(([name]) => goRegExp(name)),
              )
            : value;
        entries.push([key, mapped(kept, entry => reduced(entry, formats))]);
      } else {
        entries.push([key, reduced(value, formats)]);
      }
    }
    return Object.fromEntries(entries);
  };

  const schema = reduced(root, checksFormats.root);
  return {
    // What a rule left out had evaluated would count as unevaluated.
    schema: isPartial ? withoutUnevaluated(schema) : schema,
    isPartial,
  };
}

function withoutUnevaluated(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map(withoutUnevaluated);
  }
  if (!isObject(schema)) {
    return schema;
  }
  const kept = Object.entries(schema).filter(
    ([key]) => key !== 'unevaluatedProperties' && key !== 'unevaluatedItems',
  );
  return Object.fromEntries(
    kept.map(([key, value]) => {
      if (VALUES.has(key)) {
        return [key, value];
      }
      return [
        key,
        NAMED_SCHEMAS.has(key) && isObject(value)
          ? mapped(value, withoutUnevaluated)
          : withoutUnevaluated(value),
      ];
    }),
  );
}

/** What a reference inside the document points to; none for an anchor. */
function targetOf(root: unknown, ref: string): unknown {
  if (ref !== '#' && !ref.startsWith('#/')) {
    return undefined;
  }
  let target: unknown = root;
  for (const part of ref.split('/').slice(1)) {
    const key = decodeURIComponent(part)
      .replace(/~1/g, '/')
      .replace(/~0/g, '~');
    if (
      typeof target !== 'object' ||
      target === null ||
      !Object.hasOwn(target, key)
    ) {
      return undefined;
    }
    target = (target as Schema)[key];
  }
  return target;
}

function mapped(
  value: Schema,
  change: (entry: unknown, key: string) => unknown,
): Schema {
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, change(entry, key)]),
  );
}

function isObject(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
