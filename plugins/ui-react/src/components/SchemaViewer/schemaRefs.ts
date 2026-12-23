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
  /** Its number, or its year from 2019-09 on: 2020-12 where it names none. */
  draft: number;
};

/** Before 2019-09 only a description or a default counts beside a `$ref`. */
export function ignoresRefSiblings({ draft }: SchemaFile): boolean {
  return draft < 2019;
}

function draftOf(document: unknown): number {
  const uri = isObject(document) ? document.$schema : undefined;
  const name = typeof uri === 'string' ? uri : '';
  const old = /draft-0([467])/.exec(name);
  if (old) {
    return Number(old[1]);
  }
  return name.includes('2019-09') ? 2019 : 2020;
}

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
    const file = { name, draft: draftOf(document) };
    const address = fileAddress(name);
    const placed: PlacedSchema = {
      schema: document,
      base: baseWithin(document, address, file),
      file,
    };
    byAddress.set(address, placed);
    return placed;
  };
  const files = Object.entries(refs).map(([name, document]) =>
    addFile(document, name),
  );
  const root = addFile(schema, filename);

  // Read once, on the first reference to need them.
  const inFile = new Map<SchemaFile, Map<string, PlacedSchema>>();
  const addressesIn = (file: PlacedSchema) => {
    const known = inFile.get(file.file);
    if (known) {
      return known;
    }
    const addresses = new Map<string, PlacedSchema>();
    addNamed(file, addresses);
    inFile.set(file.file, addresses);
    return addresses;
  };
  const documents = new Map([...files, root].map(file => [file.file, file]));
  let isIndexed = false;
  const inAll = () => {
    if (!isIndexed) {
      isIndexed = true;
      documents.forEach(file =>
        addressesIn(file).forEach((placed, address) => {
          if (!byAddress.has(address)) {
            byAddress.set(address, placed);
          }
        }),
      );
    }
    return byAddress;
  };

  const find = (
    ref: string,
    { base, file }: PlacedSchema,
  ): PlacedSchema | undefined => {
    const target = resolved(ref, base);
    if (target === undefined) {
      return undefined;
    }
    const hash = target.indexOf('#');
    const address = hash < 0 ? target : target.slice(0, hash);
    const fragment = hash < 0 ? '' : target.slice(hash + 1);
    const isAnchor = fragment !== '' && !fragment.startsWith('/');
    // Several files may carry the same `$id`: its own comes first.
    const own = addressesIn(documents.get(file)!);
    const addresses = own.has(address) ? own : inAll();
    if (isAnchor) {
      return addresses.get(`${address}#${fragment}`);
    }
    const document = addresses.get(address);
    return document && follow(document, fragment);
  };

  const found = new Map<SchemaFile, Map<string, PlacedSchema | undefined>>();
  return {
    root,
    resolve: (ref, from) => {
      const known = found.get(from.file) ?? new Map();
      found.set(from.file, known);
      const key = `${from.base} ${ref}`;
      if (!known.has(key)) {
        known.set(key, find(ref, from));
      }
      return known.get(key);
    },
  };
}

/** A schema inside another one, in the same file. */
export function within(outer: PlacedSchema, schema: unknown): PlacedSchema {
  const { file } = outer;
  return { schema, base: baseWithin(schema, outer.base, file), file };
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

/** A schema's own address: `id` in draft-04 alone, and `$id` since. */
function idOf(schema: Schema, file: SchemaFile): string | undefined {
  const id = file.draft === 4 ? schema.id : schema.$id;
  const isIgnored = ignoresRefSiblings(file) && typeof schema.$ref === 'string';
  return typeof id === 'string' && !isIgnored ? id : undefined;
}

/** The address references inside a schema are relative to: its own, if any. */
function baseWithin(schema: unknown, base: string, file: SchemaFile): string {
  const own = isObject(schema) ? idOf(schema, file) : undefined;
  if (own === undefined || own.startsWith('#')) {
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
      const base = isNames ? outer : baseWithin(node, outer, file.file);
      if (!isNames) {
        const placed = { schema: node, base, file: file.file };
        if (base !== outer) {
          add(base, placed);
        }
        const { $anchor, $dynamicAnchor } = node;
        [$anchor, $dynamicAnchor].forEach(name => {
          if (typeof name === 'string') {
            add(`${base}#${name}`, placed);
          }
        });
        // An anchor was an id once.
        const old = idOf(node, file.file);
        if (old?.startsWith('#')) {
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
    base = baseWithin(schema, base, document.file);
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
