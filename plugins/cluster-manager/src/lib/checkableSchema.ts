import { mapSchemas } from './chartSchema';

/** The formats Ajv refuses nothing of that cluster-manager's validator takes. */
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
const SKIPPED_FORMATS = new Set<unknown>([
  'email',
  'uri',
  'uri-reference',
  'uri-template',
  'iri',
  'iri-reference',
  'period',
  'semver',
]);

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
 * A bundled schema without the formats Ajv does not check as cluster-manager
 * does, and whether there were any. A rule left out never makes a value fail
 * that cluster-manager takes: a mismatch reported here is one there.
 */
export function checkableSchema(root: unknown): {
  schema: unknown;
  isPartial: boolean;
} {
  let isPartial = false;
  mapSchemas(root, schema => {
    isPartial ||= SKIPPED_FORMATS.has(schema.format);
    return schema;
  });
  if (!isPartial) {
    return { schema: root, isPartial };
  }
  const schema = mapSchemas(root, node => {
    // What a rule left out had evaluated would count as unevaluated.
    const left = new Set(['unevaluatedProperties', 'unevaluatedItems']);
    if (SKIPPED_FORMATS.has(node.format)) {
      left.add('format');
    }
    for (const [key, dependents] of Object.entries(REVERSING)) {
      if (key in node && isLossy(node[key], root)) {
        [key, ...dependents].forEach(name => left.add(name));
      }
    }
    return Object.fromEntries(
      Object.entries(node).filter(([key]) => !left.has(key)),
    );
  });
  return { schema, isPartial };
}

/** Whether a rule is left out of a schema, or of one it refers to. */
function isLossy(
  schema: unknown,
  root: unknown,
  seen = new Set<string>(),
): boolean {
  let lossy = false;
  mapSchemas(schema, node => {
    const { $ref, $dynamicRef, $recursiveRef, format } = node;
    // These are not followed, and neither is an anchor: so not trusted.
    lossy ||=
      SKIPPED_FORMATS.has(format) ||
      typeof $dynamicRef === 'string' ||
      typeof $recursiveRef === 'string';
    if (!lossy && typeof $ref === 'string' && !seen.has($ref)) {
      seen.add($ref);
      const target = targetOf(root, $ref);
      lossy = target === undefined || isLossy(target, root, seen);
    }
    return node;
  });
  return lossy;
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
    target = (target as Record<string, unknown>)[key];
  }
  return target;
}
