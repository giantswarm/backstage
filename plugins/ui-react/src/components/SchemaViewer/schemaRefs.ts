export type Schema = Record<string, unknown>;

export function isObject(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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

/** The files' own addresses: relative references resolve in it, nothing reads it. */
const BASE = 'schema://files/';

/** A file of the schema, and the draft it is written in. */
export type SchemaFile = {
  name: string;
  /** Before 2019-09 only a description or a default counts beside a `$ref`. */
  ignoresRefSiblings: boolean;
};

/** A schema with where it stands, which its references are relative to. */
export type PlacedSchema = { schema: unknown; base: string; file: SchemaFile };

export type SchemaRefs = {
  root: PlacedSchema;
  /** What a schema's `$ref` points to; `undefined` for nothing in the files. */
  resolve: (ref: string, from: PlacedSchema) => PlacedSchema | undefined;
};

/**
 * Finds what the references of a schema point to: in the schema itself, in
 * the `refs` that came with it, or nothing. Never reads a URL or a file.
 */
export function schemaRefs(
  schema: unknown,
  refs: Record<string, unknown>,
  filename: string,
): SchemaRefs {
  // Schemas by their address: each file, and each schema with an `$id` or an
  // anchor of its own.
  const byAddress = new Map<string, PlacedSchema>();

  const addFile = (document: unknown, name: string): PlacedSchema => {
    const draft =
      isObject(document) && typeof document.$schema === 'string'
        ? document.$schema
        : '';
    const address = fileAddress(name);
    const placed: PlacedSchema = {
      schema: document,
      base: baseWithin(document, address),
      file: { name, ignoresRefSiblings: /draft-0[467]/.test(draft) },
    };
    byAddress.set(address, placed);
    return placed;
  };
  const files = Object.entries(refs).map(([name, document]) =>
    addFile(document, name),
  );
  const root = addFile(schema, filename);

  const found = new Map<string, PlacedSchema | undefined>();

  // Read once, on the first reference to need it.
  let isIndexed = false;
  const index = () => {
    isIndexed = true;
    [...files, root].forEach(file => addNamed(file, byAddress));
  };

  const find = (ref: string, base: string): PlacedSchema | undefined => {
    if (!isIndexed) {
      index();
    }
    const target = resolved(ref, base);
    if (target === undefined) {
      return undefined;
    }
    const hash = target.indexOf('#');
    const address = hash < 0 ? target : target.slice(0, hash);
    const fragment = hash < 0 ? '' : target.slice(hash + 1);
    if (fragment && !fragment.startsWith('/')) {
      return byAddress.get(`${address}#${fragment}`);
    }
    const document = byAddress.get(address);
    return document && follow(document, fragment);
  };

  return {
    root,
    resolve: (ref, { base }) => {
      const key = `${base} ${ref}`;
      if (!found.has(key)) {
        found.set(key, find(ref, base));
      }
      return found.get(key);
    },
  };
}

/** A schema inside another one, in the same file. */
export function within(outer: PlacedSchema, schema: unknown): PlacedSchema {
  return { schema, base: baseWithin(schema, outer.base), file: outer.file };
}

function fileAddress(name: string): string {
  try {
    return new URL(encodeURI(name), BASE).href;
  } catch {
    return BASE;
  }
}

function resolved(ref: string, base: string): string | undefined {
  try {
    return new URL(ref, base).href;
  } catch {
    return undefined;
  }
}

/** The address references inside a schema are relative to: its `$id`, if any. */
function baseWithin(schema: unknown, base: string): string {
  const own = isObject(schema) && (schema.$id ?? schema.id);
  if (typeof own !== 'string' || own.startsWith('#')) {
    return base;
  }
  return resolved(own, base)?.split('#')[0] ?? base;
}

/** Adds each schema of a file that has an address of its own. */
function addNamed(file: PlacedSchema, byAddress: Map<string, PlacedSchema>) {
  const add = (address: string, schema: PlacedSchema) => {
    if (!byAddress.has(address)) {
      byAddress.set(address, schema);
    }
  };
  // A list, not recursion: a schema may be nested deeper than the stack.
  const left: { node: unknown; base: string; isNames: boolean }[] = [
    { node: file.schema, base: file.base, isNames: false },
  ];
  add(file.base, file);
  while (left.length > 0) {
    const { node, base: outer, isNames } = left.pop()!;
    if (Array.isArray(node)) {
      node.forEach(entry =>
        left.push({ node: entry, base: outer, isNames: false }),
      );
    } else if (isObject(node)) {
      const base = isNames ? outer : baseWithin(node, outer);
      if (!isNames) {
        const placed = { schema: node, base, file: file.file };
        if (base !== outer) {
          add(base, placed);
        }
        const { $id, id, $anchor, $dynamicAnchor } = node;
        [$anchor, $dynamicAnchor].forEach(name => {
          if (typeof name === 'string') {
            add(`${base}#${name}`, placed);
          }
        });
        // An anchor was an id once.
        const old = $id ?? id;
        if (typeof old === 'string' && old.startsWith('#')) {
          add(`${base}${old}`, placed);
        }
      }
      Object.entries(node).forEach(([key, entry]) => {
        if (isNames || !VALUES.has(key)) {
          left.push({
            node: entry,
            base,
            isNames: !isNames && NAMED_SCHEMAS.has(key),
          });
        }
      });
    }
  }
}

/** What a JSON pointer names inside a schema. */
function follow(
  document: PlacedSchema,
  pointer: string,
): PlacedSchema | undefined {
  let { schema, base } = document;
  for (const part of pointer.split('/').slice(1)) {
    const key = pointerKey(part);
    if (
      typeof schema !== 'object' ||
      schema === null ||
      key === undefined ||
      !Object.hasOwn(schema, key)
    ) {
      return undefined;
    }
    schema = (schema as Schema)[key];
    base = baseWithin(schema, base);
  }
  return { schema, base, file: document.file };
}

function pointerKey(part: string): string | undefined {
  try {
    return decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~');
  } catch {
    return undefined;
  }
}
