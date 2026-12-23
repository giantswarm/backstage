import { mapSchemas, REVIEW_ONLY } from './chartSchema';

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

/** Whether a schema has a rule of its own that only cluster-manager checks. */
function hasSkippedRule(schema: Record<string, unknown>): boolean {
  return SKIPPED_FORMATS.has(schema.format) || schema[REVIEW_ONLY] === true;
}

/**
 * A tuple in a schema of its own: inside a `not`, Ajv skips the rules beside
 * it where the list is shorter than the tuple.
 */
function withTupleApart(schema: Record<string, unknown>) {
  const { prefixItems, items, allOf, ...rest } = schema;
  if (
    !Array.isArray(prefixItems) ||
    !('contains' in rest || 'uniqueItems' in rest)
  ) {
    return schema;
  }
  const tuple = { prefixItems, ...(items !== undefined && { items }) };
  return { ...rest, allOf: [...(Array.isArray(allOf) ? allOf : []), tuple] };
}

/**
 * A bundled schema without the rules Ajv does not check as cluster-manager
 * does, and whether there were any. A rule left out never makes a value fail
 * that cluster-manager takes: a mismatch reported here is one there.
 */
export function checkableSchema(bundled: unknown): {
  schema: unknown;
  isPartial: boolean;
} {
  const root = mapSchemas(bundled, withTupleApart);
  let isPartial = false;
  mapSchemas(root, schema => {
    isPartial ||=
      hasSkippedRule(schema) ||
      Object.keys(REVERSING).some(key => isLossy(schema[key], root));
    return schema;
  });
  if (!isPartial) {
    return { schema: root, isPartial };
  }
  const schema = mapSchemas(root, node => {
    // What a rule left out had evaluated would count as unevaluated.
    const left = new Set(['unevaluatedProperties']);
    if (hasSkippedRule(node)) {
      left.add('format');
      left.add(REVIEW_ONLY);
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

/**
 * Whether a rule is left out of a schema, or of one it refers to. What is
 * evaluated differs between the validators where a keyword reverses it.
 */
function isLossy(
  schema: unknown,
  root: unknown,
  seen = new Set<string>(),
): boolean {
  let lossy = false;
  mapSchemas(schema, node => {
    const { $ref } = node;
    lossy ||= hasSkippedRule(node) || node.unevaluatedProperties !== undefined;
    if (!lossy && typeof $ref === 'string' && !seen.has($ref)) {
      seen.add($ref);
      // An anchor is not followed: so not trusted.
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
