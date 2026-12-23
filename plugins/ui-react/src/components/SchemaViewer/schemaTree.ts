import { preview } from './preview';
import {
  ignoresRefSiblings,
  isObject,
  type PlacedSchema,
  type Schema,
  schemaRefs,
  within,
} from './schemaRefs';

/** Part of a line: the portal's own words, or text of the schema as code. */
export type TextPart = string | { code: string };

/** A line of the tree: one of the schema's values, or one of its rules. */
export type SchemaRow = {
  /** Where it is in the tree, unique in it. */
  id: string;
  label: TextPart[];
  /** A value's name; none for a rule ("Each item", "Option 2"). */
  name?: string;
  /** Where the value goes: `tenants[].name`. */
  path: string;
  isRequired: boolean;
  /** The schemas that all apply to it. */
  schemas: PlacedSchema[];
  /** The parts of a condition, each a row below it. */
  parts?: [string, PlacedSchema][];
  /** The rows it is under, which a reference to one of them leads back to. */
  above?: Above;
  /** The default value at its place, where it has a single one that is set. */
  actual?: { value: unknown };
  /** What the default of an object above it, in the schema, sets it to. */
  inherited?: { value: unknown };
};

type Above = {
  path: string;
  /** The schemas the row is the same as: its own, by whatever reference. */
  same: Set<unknown>;
  /** All schemas that apply to the row. */
  schemas: Set<unknown>;
  up?: Above;
};

/** What a row says of itself. */
export type SchemaFacts = {
  /** Empty for a rule that is about something else. */
  type: string;
  isRequired: boolean;
  isDeprecated: boolean;
  /** The other file its schema is in. */
  file?: string;
  default?: {
    text: string;
    /** More of it, where `text` is cut. */
    long?: string;
    isFromSchema: boolean;
    /** Only the part of an object that none of its rows shows. */
    isRest?: true;
  };
  allowed: string[];
  constraints: TextPart[][];
  description?: string;
  /** The paths of the rows above that it repeats; empty for the whole schema. */
  sameAs: string[];
  /** It has rules besides the ones of the row it repeats. */
  hasOwnRules: boolean;
  /** References to nothing in the files. */
  missing: string[];
  /**
   * Takes no values but the listed ones. `named`: not even those that only an
   * option or a condition below it lists.
   */
  closed?: 'listed' | 'named';
  /** The schema has rules for it that no row says. */
  hasMoreRules: boolean;
};

/** A schema that applies to a row, in the keywords its draft knows. */
type Layer = PlacedSchema & {
  schema: Schema;
  /** Null is allowed as well, whatever it says. */
  orNull: boolean;
  /** The number of the layer it is a part of, or -1. */
  up: number;
};

type Choice = {
  word: 'one' | 'any';
  orNull: boolean;
  /** The number of the layer that offers it. */
  layer: number;
  /** The schema that offers it. */
  from: PlacedSchema;
  options: PlacedSchema[];
};

/** A row's schemas with their references followed and their `allOf` joined. */
type Reading = {
  /** All of them apply. */
  layers: Layer[];
  /** Repeats a row above: described, and not followed. */
  repeated: { schema: unknown; orNull: boolean }[];
  /** Where a description or a default is read, the closest first. */
  annotations: Schema[];
  choices: Choice[];
  /** Values listed as options: each list applies. */
  constants: unknown[][];
  isNever: boolean;
  sameAs: string[];
  missing: string[];
  files: string[];
  same: Set<unknown>;
};

export type SchemaTree = {
  root: SchemaRow;
  /** The rows one level below; read when asked for, once. */
  childrenOf: (row: SchemaRow) => SchemaRow[];
  factsOf: (row: SchemaRow) => SchemaFacts;
  /** How many schemas a row is made of: what reading it costs. */
  sizeOf: (row: SchemaRow) => number;
};

export type SchemaTreeOptions = {
  /** The other files the schema references, by their path from its own. */
  refs?: Record<string, unknown>;
  filename?: string;
  /** The values that apply where a person sets none. */
  defaultValues?: unknown;
};

/**
 * A JSON Schema as rows, one level at a time: a reference is followed when
 * its row is read, and one that leads back to a row above ends there, so
 * neither a large nor an endless schema costs more than what is open.
 */
export function schemaTree(
  schema: Schema,
  { refs = {}, filename = 'schema.json', defaultValues }: SchemaTreeOptions,
): SchemaTree {
  const { root: document, resolve } = schemaRefs(schema, refs, filename);
  const readings = new WeakMap<SchemaRow, Reading>();
  const children = new WeakMap<SchemaRow, SchemaRow[]>();

  const readingOf = (row: SchemaRow): Reading => {
    const known = readings.get(row);
    if (known) {
      return known;
    }
    const reading = read(row, resolve);
    readings.set(row, reading);
    return reading;
  };

  const childrenOf = (row: SchemaRow): SchemaRow[] => {
    const known = children.get(row);
    if (known) {
      return known;
    }
    const rows = rowsBelow(row, readingOf(row));
    children.set(row, rows);
    return rows;
  };

  return {
    root: {
      id: '',
      label: [],
      path: '',
      isRequired: false,
      schemas: [document],
      actual:
        defaultValues === undefined ? undefined : { value: defaultValues },
    },
    childrenOf,
    factsOf: row =>
      factsOf(
        row,
        readingOf(row),
        new Set(childrenOf(row).flatMap(child => child.name ?? [])),
        defaultValues !== undefined,
      ),
    sizeOf: row => readingOf(row).layers.length,
  };
}

/** What may stand beside a `$ref` without adding to it. */
const BESIDE_REF = new Set([
  '$ref',
  '$defs',
  'definitions',
  '$comment',
  '$schema',
  '$id',
  'id',
  'title',
  'description',
  'default',
  'examples',
  'deprecated',
]);

/** What an option may say beside its value without needing a row. */
const BESIDE_CONSTANT = new Set(['const', 'enum', 'type', '$comment']);
/** What is left out where a condition is put in words. */
const REMARKS = new Set([
  '$comment',
  'title',
  'description',
  'default',
  'examples',
]);

/** The draft a keyword came with, where that is not draft-04. */
const KEYWORD_SINCE: Record<string, number> = {
  const: 6,
  contains: 6,
  propertyNames: 6,
  if: 7,
  then: 7,
  else: 7,
  $recursiveRef: 2019,
  minContains: 2019,
  maxContains: 2019,
  dependentRequired: 2019,
  dependentSchemas: 2019,
  unevaluatedItems: 2019,
  unevaluatedProperties: 2019,
  $dynamicRef: 2020,
  prefixItems: 2020,
};

/** A schema without the keywords that mean nothing in its draft. */
function inDraft(schema: Schema, draft: number): Schema {
  const isNewer = (key: string) =>
    Object.hasOwn(KEYWORD_SINCE, key) && KEYWORD_SINCE[key] > draft;
  return draft < 2020 && Object.keys(schema).some(isNewer)
    ? Object.fromEntries(
        Object.entries(schema).filter(([key]) => !isNewer(key)),
      )
    : schema;
}

/** Whether a schema allows everything. */
function isAnything(schema: unknown): boolean {
  return (
    schema === true || (isObject(schema) && Object.keys(schema).length === 0)
  );
}

function read(
  row: SchemaRow,
  resolve: ReturnType<typeof schemaRefs>['resolve'],
): Reading {
  const reading: Reading = {
    layers: [],
    repeated: [],
    annotations: [],
    choices: [],
    constants: [],
    isNever: false,
    sameAs: [],
    missing: [],
    files: [],
    same: new Set(),
  };
  // The one schema that is all there is to the row, while there is one.
  let only = row.schemas.length === 1 ? row.schemas[0].schema : undefined;
  const seen = new Set<unknown>();
  // The next one last: a list, so that a long chain of references does not
  // run out of stack.
  const left = row.schemas
    .map(placed => ({ placed, orNull: false, up: -1 }))
    .reverse();

  while (left.length > 0) {
    const { placed, orNull, up } = left.pop()!;
    const { schema: written, file } = placed;
    if (written === false) {
      if (orNull) {
        reading.layers.push({
          ...placed,
          schema: { type: 'null' },
          orNull,
          up,
        });
      } else {
        reading.isNever = true;
      }
    }
    if (!isObject(written) || seen.has(written)) {
      continue;
    }
    seen.add(written);
    const schema = inDraft(written, file.draft);
    reading.annotations.push(schema);
    if (written === only) {
      reading.same.add(written);
    }
    const refs = [schema.$ref, schema.$dynamicRef, schema.$recursiveRef].filter(
      (ref): ref is string => typeof ref === 'string',
    );
    const isRefAlone = refs.length > 0 && ignoresRefSiblings(file);
    const layer = isRefAlone ? up : reading.layers.length;
    const next: typeof left = [];
    const add = (part: PlacedSchema, isNullToo = orNull) =>
      next.push({ placed: part, orNull: isNullToo, up: layer });

    for (const ref of refs) {
      const target = resolve(ref, placed);
      const repeats = target && rowAbove(row.above, target.schema);
      if (!target) {
        reading.missing.push(ref);
      } else if (repeats) {
        reading.sameAs.push(repeats.path);
        reading.repeated.push({ schema: target.schema, orNull });
        if (isObject(target.schema)) {
          reading.annotations.push(target.schema);
        }
      } else {
        if (target.file !== file) {
          reading.files.push(target.file.name);
        }
        if (
          written === only &&
          (isRefAlone || Object.keys(schema).every(key => BESIDE_REF.has(key)))
        ) {
          only = target.schema;
        }
        add(target);
      }
    }
    if (isRefAlone) {
      // The one rule that cluster-manager's validator checks all the same.
      if (Object.hasOwn(schema, 'const')) {
        reading.constants.push(orNull ? [schema.const, null] : [schema.const]);
      }
    } else {
      reading.layers.push({ ...placed, schema, orNull, up });
      schemasIn(schema.allOf).forEach(part => add(within(placed, part)));
      if (typeof schema.if === 'boolean' || isAnything(schema.if)) {
        const branch = schema.if === false ? schema.else : schema.then;
        if (branch !== undefined) {
          add(within(placed, branch));
        }
      }
      if (isAnything(schema.not)) {
        add(within(placed, false));
      }
      (['one', 'any'] as const).forEach(word => {
        const options = schemasIn(schema[`${word}Of`]);
        if (options.length === 0) {
          return;
        }
        const constants = options.map(option =>
          isNull(option)
            ? [null]
            : constantsOf(option, file.draft, BESIDE_CONSTANT),
        );
        if (constants.every(Boolean)) {
          const taken = optionValues(word, constants as unknown[][]);
          reading.constants.push(orNull ? [...taken, null] : taken);
          return;
        }
        const placedIn = (option: unknown) => within(placed, option);
        const others = options.filter(option => !isNull(option));
        const nulls = options.length - others.length;
        // `oneOf` refuses null where another option takes it as well: that
        // is left to the options' own rows.
        const isFolded =
          nulls > 0 &&
          (word === 'any' ||
            (nulls === 1 &&
              others.every(option => refusesNull(placedIn(option), resolve))));
        const shown = isFolded ? others : options;
        if (shown.length === 1) {
          add(placedIn(shown[0]), orNull || isFolded);
        } else {
          reading.choices.push({
            word,
            orNull: orNull || isFolded,
            layer,
            from: placed,
            options: shown.map(placedIn),
          });
        }
      });
    }
    // One at a time: there may be more than a call takes arguments.
    next.reverse().forEach(part => left.push(part));
  }
  return reading;
}

/**
 * The row above that a reference leads back to. A row that has more to it
 * than the schema is not the same, but where the schema applies to two rows
 * above it goes round all the same.
 */
function rowAbove(
  above: Above | undefined,
  schema: unknown,
): Above | undefined {
  let first: Above | undefined;
  for (let row = above; row; row = row.up) {
    if (row.same.has(schema)) {
      return row;
    }
    if (row.schemas.has(schema)) {
      if (first) {
        return first;
      }
      first = row;
    }
  }
  return undefined;
}

function schemasIn(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isNull(schema: unknown): boolean {
  return isObject(schema) && (schema.type === 'null' || schema.const === null);
}

/** The values of a schema that lists them and says nothing else. */
function constantsOf(
  written: unknown,
  draft: number,
  beside: ReadonlySet<string>,
): unknown[] | undefined {
  if (!isObject(written)) {
    return undefined;
  }
  const schema = inDraft(written, draft);
  if (Object.keys(schema).some(key => !beside.has(key))) {
    return undefined;
  }
  const lists = listsOf(schema);
  if (lists.length === 0) {
    return undefined;
  }
  const types = namedTypes(schema);
  return common(lists).filter(
    value => !types || types.some(type => fits(value, type)),
  );
}

/** What options that list values allow: `oneOf` refuses what two of them take. */
function optionValues(word: Choice['word'], lists: unknown[][]): unknown[] {
  if (word === 'any') {
    return lists.flat();
  }
  const counts = new Map<string, number>();
  lists.forEach(list =>
    new Set(list.map(keyOf)).forEach(key =>
      counts.set(key, (counts.get(key) ?? 0) + 1),
    ),
  );
  return lists.flat().filter(value => counts.get(keyOf(value)) === 1);
}

/** How many schemas are read to tell whether an option refuses null. */
const MAX_READ_FOR_NULL = 100;

/** Whether a schema surely refuses null, as far as it is read. */
function refusesNull(
  option: PlacedSchema,
  resolve: ReturnType<typeof schemaRefs>['resolve'],
): boolean {
  let count = 0;
  const refuses = (placed: PlacedSchema): boolean => {
    if (placed.schema === false) {
      return true;
    }
    if (!isObject(placed.schema) || ++count > MAX_READ_FOR_NULL) {
      return false;
    }
    const schema = inDraft(placed.schema, placed.file.draft);
    const { $ref } = schema;
    const target = typeof $ref === 'string' && resolve($ref, placed);
    if (target && refuses(target)) {
      return true;
    }
    if (typeof $ref === 'string' && ignoresRefSiblings(placed.file)) {
      return false;
    }
    const types = namedTypes(schema);
    const part = (inner: unknown) => refuses(within(placed, inner));
    return (
      (types !== undefined && !types.includes('null')) ||
      listsOf(schema).some(list => !list.includes(null)) ||
      schemasIn(schema.allOf).some(part) ||
      [schema.anyOf, schema.oneOf]
        .map(schemasIn)
        .some(options => options.length > 0 && options.every(part))
    );
  };
  return refuses(option);
}

/** What `enum` and `const` allow, of which both apply. */
function listsOf(schema: Schema): unknown[][] {
  return [
    ...(Array.isArray(schema.enum) ? [schema.enum] : []),
    ...(Object.hasOwn(schema, 'const') ? [[schema.const]] : []),
  ];
}

/** The values that all of the lists have. */
function common([first, ...others]: unknown[][]): unknown[] {
  return others.reduce((values, list) => {
    const keys = new Set(list.map(keyOf));
    return values.filter(value => keys.has(keyOf(value)));
  }, first);
}

/** The same text for equal values, in whatever order an object has its keys. */
function keyOf(value: unknown): string {
  return JSON.stringify(value, (_, part) =>
    isObject(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : part,
  );
}

function namedTypes({ type }: Schema): string[] | undefined {
  const types = typeof type === 'string' ? [type] : namesIn(type);
  return types.length > 0 ? types : undefined;
}

function fits(value: unknown, type: string): boolean {
  return (
    typeOfValue(value) === type ||
    (type === 'number' && typeof value === 'number')
  );
}

function entriesOf(value: unknown): [string, unknown][] {
  return isObject(value) ? Object.entries(value) : [];
}

function namesIn(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((name): name is string => typeof name === 'string')
    : [];
}

function rowsBelow(row: SchemaRow, reading: Reading): SchemaRow[] {
  const { layers } = reading;
  const above: Above = {
    same: reading.same,
    schemas: new Set(reading.annotations),
    path: row.path,
    up: row.above,
  };
  const rows: SchemaRow[] = [];
  const add = (
    key: string,
    label: TextPart[],
    schemas: PlacedSchema[],
    more: Partial<SchemaRow> = {},
  ) =>
    rows.push({
      id: `${row.id}/${key.length}:${key}`,
      label,
      path: row.path,
      isRequired: false,
      schemas,
      above,
      ...more,
    });

  // A value described in several parts is one row, to which all of them apply.
  const values = new Map<string, PlacedSchema[]>();
  const required = new Set<string>();
  layers.forEach(layer => {
    const { properties, required: names } = layer.schema;
    entriesOf(properties).forEach(([name, schema]) => {
      const placed = within(layer, schema);
      const known = values.get(name);
      if (known) {
        known.push(placed);
      } else {
        values.set(name, [placed]);
      }
    });
    namesIn(names).forEach(name => required.add(name));
  });
  addOthers(layers, values);
  const setIn = (outer: { value: unknown } | undefined, name: string) =>
    isObject(outer?.value) && Object.hasOwn(outer.value, name)
      ? { value: outer.value[name] }
      : undefined;
  const ownDefault = row.inherited ?? schemaDefault(reading.annotations);
  values.forEach((schemas, name) => {
    add(`value ${name}`, [{ code: name || '""' }], schemas, {
      name,
      path: pathOf(row.path, name),
      isRequired: required.has(name),
      actual: setIn(row.actual, name),
      inherited: setIn(ownDefault, name),
    });
  });

  // Several rules for each item are one row, but not beside a list of items
  // by their place, which may leave some to only one of the rules.
  const hasPlaces = layers.some(({ schema }) => placesIn(schema).length > 0);
  const itemRules = layers.filter(({ schema }) => isObject(schema.items));
  const unevaluated = unevaluatedOf(reading);

  layers.forEach((layer, index) => {
    const { schema } = layer;
    const { items, additionalProperties } = schema;
    const placed = (part: unknown) => [within(layer, part)];
    // A rule of its own: only one of the schemas says it.
    const rule = (
      key: string,
      label: TextPart[],
      part: unknown,
      path = row.path,
    ) => add(`${key} ${index}`, label, placed(part), { path });

    const patterns = entriesOf(schema.patternProperties);
    patterns.forEach(([pattern, part]) =>
      rule(
        `names ${pattern}`,
        ['Names matching ', { code: cut(pattern) }],
        part,
        pathOf(row.path, '*'),
      ),
    );
    const rest =
      unevaluated.get(index) === 'moot' ? true : schema.unevaluatedProperties;
    [additionalProperties, rest].forEach((part, which) => {
      if (isObject(part) && Object.keys(part).length > 0) {
        rule(
          `any name ${which}`,
          [
            values.size > 0 || patterns.length > 0
              ? 'Any other name'
              : 'Any name',
          ],
          part,
          pathOf(row.path, '*'),
        );
      }
    });

    const places = placesIn(schema);
    places.forEach((part, item) =>
      rule(`item ${item}`, [`Item ${item + 1}`], part, `${row.path}[${item}]`),
    );
    const others = Array.isArray(items) ? schema.additionalItems : items;
    if (isObject(others) && (hasPlaces || layer === itemRules[0])) {
      add(
        `items ${index}`,
        [places.length > 0 ? 'Each further item' : 'Each item'],
        hasPlaces
          ? placed(others)
          : itemRules.map(each => within(each, each.schema.items)),
        { path: `${row.path}[]` },
      );
    }
    const some = containsText(schema);
    if (some) {
      rule('contains', [some], schema.contains, `${row.path}[]`);
    }
  });

  row.parts?.forEach(([word, part]) => add(`part ${word}`, [word], [part]));
  addChoices(row, reading.choices, rows, above);

  layers.forEach((layer, index) => {
    const { schema, file } = layer;
    const rule = (key: string, label: TextPart[], part: unknown) =>
      add(`${key} ${index}`, label, [within(layer, part)]);

    if (isObject(schema.if) && !isAnything(schema.if)) {
      const { if: condition } = schema;
      const [then, otherwise] = [schema.then, schema.else].map(part =>
        isAnything(part) ? undefined : part,
      );
      const when = conditionText(schema.if, file.draft);
      if (then === undefined && otherwise === undefined) {
        // Nothing depends on it.
      } else if (!when) {
        add(`if ${index}`, ['Conditional'], [], {
          parts: [
            ['If', condition],
            ['Then', then],
            ['Else', otherwise],
          ]
            .filter(([, part]) => part !== undefined)
            .map(([word, part]) => [word as string, within(layer, part)]),
        });
      } else {
        if (then !== undefined) {
          rule('then', ['When ', ...when], then);
        }
        if (otherwise !== undefined) {
          rule(
            'else',
            then === undefined ? ['Unless ', ...when] : ['Otherwise'],
            otherwise,
          );
        }
      }
    }
    [
      ...entriesOf(schema.dependentSchemas),
      ...entriesOf(schema.dependencies),
    ].forEach(([name, part]) => {
      if (part === false || (isObject(part) && !isAnything(part))) {
        rule(`with ${name}`, ['When ', { code: cut(name) }, ' is set'], part);
      }
    });
    if (
      isObject(schema.not) &&
      !isAnything(schema.not) &&
      !notText(schema.not, file.draft)
    ) {
      rule('not', ['Must not match'], schema.not);
    }
  });
  return rows;
}

/** The schemas of an array's first items, by their place. */
function placesIn({ items, prefixItems }: Schema): unknown[] {
  return Array.isArray(items) ? items : schemasIn(prefixItems);
}

/** How many items `contains` is about; none where it asks for nothing. */
function containsText(schema: Schema): string | undefined {
  if (!isObject(schema.contains)) {
    return undefined;
  }
  const { minContains: min = 1, maxContains: max } = schema;
  if (min === 1 && max === undefined) {
    return 'At least one item';
  }
  const text = countText(min, max, 'item', 'items');
  return text && text[0].toUpperCase() + text.slice(1);
}

/** What a row's rules are about at most: comparing more takes too long. */
const MAX_COMPARED = 200_000;

/** The layers that say what applies to the names they do not list. */
function layersOnOthers(layers: Layer[]): Layer[] {
  return layers.filter(
    ({ schema: { additionalProperties: others } }) =>
      others === false || (isObject(others) && !isAnything(others)),
  );
}

/**
 * Adds to each value what a layer that does not list it says of all others.
 * Not where that layer has patterns, which the name may match: a pattern of
 * the schema is never run, as it may take forever.
 */
function addOthers(layers: Layer[], values: Map<string, PlacedSchema[]>) {
  const onOthers = layersOnOthers(layers);
  if (onOthers.length * values.size > MAX_COMPARED) {
    return;
  }
  onOthers.forEach(layer => {
    const { properties, patternProperties, additionalProperties } =
      layer.schema;
    if (entriesOf(patternProperties).length > 0) {
      return;
    }
    values.forEach((schemas, name) => {
      if (!isObject(properties) || !Object.hasOwn(properties, name)) {
        schemas.push(within(layer, additionalProperties));
      }
    });
  });
}

/** Whether `addOthers` left something out. */
function leavesOutOthers(layers: Layer[], names: Set<string>): boolean {
  const onOthers = layersOnOthers(layers);
  return (
    onOthers.length * names.size > MAX_COMPARED ||
    onOthers.some(
      ({ schema: { properties, patternProperties } }) =>
        entriesOf(patternProperties).length > 0 &&
        [...names].some(
          name => !isObject(properties) || !Object.hasOwn(properties, name),
        ),
    )
  );
}

/**
 * What `unevaluatedProperties` of a layer is about: all that is listed
 * (`whole`), only a part, as it does not know of the schemas beside its own,
 * or nothing, as another keyword takes all names.
 */
function unevaluatedOf({
  layers,
  choices,
}: Reading): Map<number, 'whole' | 'part' | 'moot'> {
  const found = new Map<number, 'whole' | 'part' | 'moot'>();
  const asked = layers.flatMap(({ schema }, index) =>
    schema.unevaluatedProperties === undefined ||
    isAnything(schema.unevaluatedProperties)
      ? []
      : [index],
  );
  if (asked.length === 0) {
    return found;
  }
  // The parts of a layer come right after it.
  const sizes = layers.map(() => 1);
  for (let i = layers.length - 1; i >= 0; i--) {
    if (layers[i].up >= 0) {
      sizes[layers[i].up] += sizes[i];
    }
  }
  const naming = layers.flatMap(({ schema }, index) =>
    [
      'properties',
      'patternProperties',
      'additionalProperties',
      'if',
      'dependentSchemas',
    ].some(key => schema[key] !== undefined)
      ? [index]
      : [],
  );
  naming.push(...choices.map(({ layer }) => layer));
  const takesAll = layers.flatMap(({ schema }, index) =>
    (schema.additionalProperties ?? false) === false ? [] : [index],
  );
  asked.slice(0, 100).forEach(index => {
    const isInside = (other: number) =>
      other >= index && other < index + sizes[index];
    if (takesAll.some(isInside)) {
      found.set(index, 'moot');
    } else {
      found.set(index, naming.every(isInside) ? 'whole' : 'part');
    }
  });
  return found;
}

/** Whether an option or a condition may list a value that `names` has not. */
function mayName(schema: unknown, names: Set<string>): boolean {
  return (
    isObject(schema) &&
    (['$ref', 'allOf', 'anyOf', 'oneOf', 'if'].some(key => key in schema) ||
      entriesOf(schema.properties).some(([name]) => !names.has(name)))
  );
}

/** Whether a row takes no other values than the listed ones, or none at all. */
function closedOf(
  reading: Reading,
  names: Set<string>,
): SchemaFacts['closed'] | 'empty' {
  const { layers, choices } = reading;
  const hasPatterns = ({ schema }: Layer) =>
    entriesOf(schema.patternProperties).length > 0;
  const closing = layers.filter(
    ({ schema }) => schema.additionalProperties === false,
  );
  if (
    closing.some(
      layer =>
        !hasPatterns(layer) && entriesOf(layer.schema.properties).length === 0,
    )
  ) {
    return 'empty';
  }
  const parts = [
    ...choices.flatMap(({ options }) => options.map(({ schema }) => schema)),
    ...layers.flatMap(({ schema }) => [
      schema.if === undefined ? undefined : schema.then,
      schema.if === undefined ? undefined : schema.else,
      ...entriesOf(schema.dependentSchemas).map(([, part]) => part),
      ...entriesOf(schema.dependencies).map(([, part]) => part),
    ]),
  ];
  if (closing.length > 0) {
    return parts.some(part => mayName(part, names)) ? 'named' : 'listed';
  }
  const isClosed = [...unevaluatedOf(reading)].some(
    ([index, about]) =>
      about === 'whole' && layers[index].schema.unevaluatedProperties === false,
  );
  if (!isClosed) {
    return undefined;
  }
  return names.size > 0 || layers.some(hasPatterns) || parts.some(isObject)
    ? 'listed'
    : 'empty';
}

/** Whether something applies to a row that neither it nor a row below says. */
function hasMoreRules(reading: Reading, names: Set<string>): boolean {
  const { layers } = reading;
  return (
    layers.some(({ schema }) => {
      const { propertyNames, contains, unevaluatedItems } = schema;
      return (
        (unevaluatedItems !== undefined && !isAnything(unevaluatedItems)) ||
        typeof contains === 'boolean' ||
        (isObject(propertyNames) &&
          Object.keys(propertyNames).some(
            key => key !== 'pattern' && key !== 'type' && !REMARKS.has(key),
          ))
      );
    }) ||
    [...unevaluatedOf(reading).values()].includes('part') ||
    leavesOutOthers(layers, names)
  );
}

/** The options of `oneOf` and `anyOf`: directly, or below a row per choice. */
function addChoices(
  row: SchemaRow,
  choices: Choice[],
  rows: SchemaRow[],
  above: Above,
) {
  const isOnly = choices.length === 1 && rows.length === 0;
  choices.forEach(({ word, from, options }, index) => {
    const base = {
      path: row.path,
      isRequired: false,
      above,
    };
    if (isOnly) {
      options.forEach((option, number) => {
        const title = isObject(option.schema) && option.schema.title;
        rows.push({
          ...base,
          id: `${row.id}/option ${number}`,
          label: [
            typeof title === 'string' && title.trim()
              ? cut(title)
              : `Option ${number + 1}`,
          ],
          schemas: [option],
        });
      });
      return;
    }
    rows.push({
      ...base,
      id: `${row.id}/choice ${index}`,
      label: [`${word === 'one' ? 'One' : 'Any'} of these`],
      schemas: [
        within(from, {
          [`${word}Of`]: options.map(option => option.schema),
        }),
      ],
    });
  });
}

/** A condition in words, where it asks for given values or a value to be set. */
function conditionText(
  condition: Schema,
  draft: number,
): TextPart[] | undefined {
  const { properties, required, type, ...others } = inDraft(condition, draft);
  const asked = entriesOf(properties);
  if (
    Object.keys(others).some(key => !REMARKS.has(key)) ||
    (type !== undefined && !(namedTypes({ type }) ?? []).includes('object')) ||
    asked.length > 2
  ) {
    return undefined;
  }
  const needed = namesIn(required);
  const texts = asked.map(([name, schema]): TextPart[] | undefined => {
    const values = constantsOf(
      schema,
      draft,
      new Set([...BESIDE_CONSTANT, ...REMARKS]),
    );
    return values && values.length > 0 && values.length <= 3
      ? [
          { code: cut(name) },
          ' is ',
          ...valuesText(values),
          // A schema for a value says nothing where there is none.
          ...(needed.includes(name) ? [] : [' or not set']),
        ]
      : undefined;
  });
  const set = needed
    .filter(name => !asked.some(([known]) => known === name))
    .map((name): TextPart[] => [{ code: cut(name) }, ' is set']);
  const all = [...texts, ...set];
  return all.length > 0 && all.length <= 3 && all.every(Boolean)
    ? joined(
        all as TextPart[][],
        // "a or b and c" could be read in two ways.
        all.some(text => text!.some(part => /^ or /.test(String(part))))
          ? ', and '
          : ' and ',
      )
    : undefined;
}

function valuesText(values: unknown[]): TextPart[] {
  return joined(
    values.map(value => [{ code: preview(value, 40) }]),
    ' or ',
  );
}

/** What `not` forbids, where that fits in a line. */
function notText(schema: Schema, draft: number): TextPart[] | undefined {
  const values = constantsOf(
    schema,
    draft,
    new Set([...BESIDE_CONSTANT, ...REMARKS]),
  );
  if (values) {
    return values.length > 0 && values.length <= 10
      ? ['not ', ...valuesText(values)]
      : undefined;
  }
  const text = conditionText(schema, draft);
  return text && ['not allowed: ', ...text];
}

function joined(texts: TextPart[][], separator: string): TextPart[] {
  return texts.flatMap((text, index) =>
    index > 0 ? [separator, ...text] : text,
  );
}

function pathOf(parent: string, name: string): string {
  if (/[.[\]\s"]/.test(name) || !name) {
    return `${parent}["${name}"]`;
  }
  return parent ? `${parent}.${name}` : name;
}

/** Text of the schema for one line. */
function cut(text: string, max = 120): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** Keywords with a rule that is shown on the row or below it. */
const OWN_RULES = [
  'enum',
  'const',
  'properties',
  'required',
  'patternProperties',
  'additionalProperties',
  'unevaluatedProperties',
  'items',
  'prefixItems',
  'contains',
  'if',
  'not',
  'dependencies',
  'dependentSchemas',
];

function factsOf(
  row: SchemaRow,
  reading: Reading,
  /** The values that have a row below it. */
  names: Set<string>,
  knowsDefaults: boolean,
): SchemaFacts {
  const { layers, annotations, missing, files, sameAs } = reading;
  const values = valuesOf(reading);
  const text = (key: string) =>
    annotations
      .map(schema => schema[key])
      .find(
        (value): value is string =>
          typeof value === 'string' && value.trim() !== '',
      );
  const title = text('title');
  const isTitleNews =
    title !== undefined &&
    !row.label.some(
      part =>
        title.toLowerCase() ===
        (typeof part === 'string' ? part : part.code).toLowerCase(),
    );
  const closed = closedOf(reading, names);
  const constraints = constraintsOf(layers);
  if (closed === 'empty') {
    constraints.push(['no values allowed']);
  }
  const type = typeText(reading, values);
  // "When kind is s3: any type" would only get in the way of what it requires.
  const isRule = row.name === undefined && constraints.length > 0;
  return {
    type: type || (isRule ? '' : 'any type'),
    isRequired: row.isRequired,
    isDeprecated: annotations.some(schema => schema.deprecated === true),
    file: files[0],
    default: defaultOf(row, annotations, names, knowsDefaults),
    allowed: (values.allowed ?? []).map(value => preview(value)),
    constraints,
    description:
      text('description')?.trim() ?? (isTitleNews ? title : undefined),
    sameAs: [...new Set(sameAs)],
    hasOwnRules:
      constraints.length > 0 ||
      reading.choices.length > 0 ||
      reading.constants.length > 0 ||
      layers.some(({ schema }) => OWN_RULES.some(key => key in schema)),
    missing: [...new Set(missing)].map(ref => cut(ref, 200)),
    closed: closed === 'empty' ? undefined : closed,
    hasMoreRules: hasMoreRules(reading, names),
  };
}

/** The types and values that fit all of a row's schemas; none for any. */
type Fitting = { types?: string[]; allowed?: unknown[] };

function valuesOf({ layers, repeated, constants }: Reading): Fitting {
  const lists = [...constants];
  let types: string[] | undefined;
  [...layers, ...repeated].forEach(({ schema, orNull }) => {
    if (!isObject(schema)) {
      return;
    }
    listsOf(schema).forEach(list =>
      lists.push(orNull ? [...list, null] : list),
    );
    const named = namedTypes(schema);
    if (named) {
      const own = orNull ? [...new Set([...named, 'null'])] : named;
      types = types ? commonTypes(types, own) : own;
    }
  });
  if (lists.length === 0) {
    return { types };
  }
  const isFitting = (value: unknown) =>
    !types || types.some(type => fits(value, type));
  const allowed = [
    ...new Map(
      common(lists)
        .filter(isFitting)
        .map(value => [keyOf(value), value]),
    ).values(),
  ];
  return {
    allowed,
    types: types
      ? types.filter(type => allowed.some(value => fits(value, type)))
      : [...new Set(allowed.map(typeOfValue))],
  };
}

function commonTypes(some: string[], others: string[]): string[] {
  const has = (types: string[], type: string) =>
    types.includes(type) || (type === 'integer' && types.includes('number'));
  return [...new Set([...some, ...others])].filter(
    type => has(some, type) && has(others, type),
  );
}

/** The most shown of a default, on request: what is longer is read in its file. */
const LONG_DEFAULT = 2_000;

function schemaDefault(annotations: Schema[]): { value: unknown } | undefined {
  const own = annotations.find(schema => Object.hasOwn(schema, 'default'));
  return own && { value: own.default };
}

function defaultOf(
  row: SchemaRow,
  annotations: Schema[],
  names: Set<string>,
  knowsDefaults: boolean,
): SchemaFacts['default'] {
  const set = row.actual ?? row.inherited ?? schemaDefault(annotations);
  if (!set) {
    return undefined;
  }
  let { value } = set;
  const isRest = names.size > 0 && isObject(value);
  if (isRest) {
    // The others are rows of their own, each with its default.
    value = Object.fromEntries(
      Object.entries(value as Schema).filter(([name]) => !names.has(name)),
    );
  }
  // The whole schema has no line of its own to say that nothing is set.
  if (
    (isRest || !row.above) &&
    isObject(value) &&
    Object.keys(value).length === 0
  ) {
    return undefined;
  }
  const text = preview(value);
  const long = preview(value, LONG_DEFAULT);
  return {
    text,
    long: long === text ? undefined : long,
    isFromSchema: knowsDefaults && !row.actual,
    ...(isRest && { isRest: true as const }),
  };
}

const PLURALS: Record<string, string> = {
  string: 'strings',
  object: 'objects',
  integer: 'integers',
  number: 'numbers',
  boolean: 'booleans',
  array: 'arrays',
};

function typeText(
  { isNever, choices, layers, repeated }: Reading,
  { types: known, allowed }: Fitting,
): string {
  if (isNever) {
    return 'not allowed';
  }
  if (known?.length === 0) {
    return 'no value fits';
  }
  const all = [...layers, ...repeated];
  const schemas = all.map(({ schema }) => schema).filter(isObject);
  const types = known ?? typesOf(schemas);
  const names = types
    .filter(type => type !== 'null')
    .map(type => {
      const inner = allowed ? undefined : innerType(type, schemas);
      const word = { array: 'array of ', object: 'map of ' }[type];
      return inner && word ? `${word}${inner}` : cut(type, 40);
    });
  const isNullable = known
    ? known.includes('null')
    : choices.some(({ orNull }) => orNull) ||
      (types.length > 0 && all.some(({ orNull }) => orNull));
  if (isNullable) {
    names.push('null');
  }
  const choice = choices.map(
    ({ word, options }) => `${word} of ${options.length} options`,
  );
  // "null" alone would hide that there is more to it.
  const isLast = names.length === 1 && names[0] === 'null' && choice.length > 0;
  return [isLast ? '' : names.join(' or '), ...choice, isLast ? 'or null' : '']
    .filter(Boolean)
    .join(', ');
}

/** The types a schema names, or those its other rules are about. */
function typesOf(all: Schema[]): string[] {
  const named = all.map(namedTypes).find(Boolean);
  if (named) {
    return named;
  }
  if (
    all.some(
      ({ properties, patternProperties, additionalProperties }) =>
        isObject(properties) ||
        isObject(patternProperties) ||
        isObject(additionalProperties),
    )
  ) {
    return ['object'];
  }
  return all.some(({ items, prefixItems }) => items ?? prefixItems)
    ? ['array']
    : [];
}

/** What an array or a map holds, where that is one type: "strings". */
function innerType(type: string, schemas: Schema[]): string | undefined {
  if (type === 'array') {
    return schemas.some(schema => placesIn(schema).length > 0)
      ? undefined
      : schemas.map(({ items }) => pluralOf(items)).find(Boolean);
  }
  if (
    type !== 'object' ||
    schemas.some(schema => isObject(schema.properties))
  ) {
    return undefined;
  }
  const held = schemas.flatMap(
    ({ patternProperties, additionalProperties }) => {
      const byPattern = entriesOf(patternProperties).map(([, part]) => part);
      const isOpen = byPattern.length > 0 && additionalProperties === undefined;
      return [
        ...byPattern,
        // Names that match no pattern take anything.
        ...(isOpen ? [true] : []),
        ...((additionalProperties ?? false) === false
          ? []
          : [additionalProperties]),
      ].map(pluralOf);
    },
  );
  return held.every(each => each === held[0]) ? held[0] : undefined;
}

function pluralOf(schema: unknown): string | undefined {
  if (!isObject(schema) || '$ref' in schema) {
    return undefined;
  }
  const types = typesOf([schema]);
  return types.length === 1 && Object.hasOwn(PLURALS, types[0])
    ? PLURALS[types[0]]
    : undefined;
}

function typeOfValue(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return Number.isInteger(value) ? 'integer' : typeof value;
}

function constraintsOf(layers: Layer[]): TextPart[][] {
  const known = new Set(
    layers.flatMap(({ schema }) =>
      entriesOf(schema.properties).map(([n]) => n),
    ),
  );
  const found = new Map<string, TextPart[]>();
  const add = (...parts: TextPart[]) => found.set(JSON.stringify(parts), parts);

  layers.forEach(({ schema, file }) => {
    limitTexts(schema).forEach(text => add(text));
    const counts: [string, string, string, string][] = [
      ['minLength', 'maxLength', 'character', 'characters'],
      ['minItems', 'maxItems', 'item', 'items'],
      ['minProperties', 'maxProperties', 'value', 'values'],
    ];
    counts.forEach(([min, max, one, many]) => {
      const text = countText(schema[min], schema[max], one, many);
      if (text) {
        add(text);
      }
    });
    if (schema.uniqueItems === true) {
      add('unique items');
    }
    if (typeof schema.multipleOf === 'number') {
      add(`multiple of ${schema.multipleOf}`);
    }
    if (typeof schema.pattern === 'string') {
      add('matches ', { code: cut(schema.pattern) });
    }
    if (typeof schema.format === 'string') {
      add('format ', { code: cut(schema.format) });
    }
    const { propertyNames, items } = schema;
    if (propertyNames === false) {
      add('no values allowed');
    }
    if ((Array.isArray(items) ? schema.additionalItems : items) === false) {
      add(placesIn(schema).length > 0 ? 'no further items' : 'no items');
    }
    const not = isObject(schema.not) && notText(schema.not, file.draft);
    if (not) {
      add(...not);
    }
    if (isObject(propertyNames) && typeof propertyNames.pattern === 'string') {
      add('names match ', { code: cut(propertyNames.pattern) });
    }
    const missing = namesIn(schema.required).filter(name => !known.has(name));
    if (missing.length > 0) {
      add('requires ', { code: cut(missing.join(', ')) });
    }
    [
      ...entriesOf(schema.dependentRequired),
      ...entriesOf(schema.dependencies),
    ].forEach(([name, names]) => {
      if (namesIn(names).length > 0) {
        add({ code: cut(name) }, ' requires ', {
          code: cut(namesIn(names).join(', ')),
        });
      }
    });
  });
  return [...found.values()];
}

function limitTexts(schema: Schema): string[] {
  const number = (key: string) =>
    typeof schema[key] === 'number' ? (schema[key] as number) : undefined;
  // In draft-04 the exclusive form is `true` beside the limit.
  const above =
    schema.exclusiveMinimum === true
      ? number('minimum')
      : number('exclusiveMinimum');
  const below =
    schema.exclusiveMaximum === true
      ? number('maximum')
      : number('exclusiveMaximum');
  const least =
    schema.exclusiveMinimum === true ? undefined : number('minimum');
  const most = schema.exclusiveMaximum === true ? undefined : number('maximum');
  if (
    least !== undefined &&
    most !== undefined &&
    above === undefined &&
    below === undefined
  ) {
    return [`${least} to ${most}`];
  }
  return [
    least !== undefined && `≥ ${least}`,
    above !== undefined && `> ${above}`,
    most !== undefined && `≤ ${most}`,
    below !== undefined && `< ${below}`,
  ].filter((text): text is string => Boolean(text));
}

function countText(
  min: unknown,
  max: unknown,
  one: string,
  many: string,
): string | undefined {
  const noun = (count: number) => `${count} ${count === 1 ? one : many}`;
  const hasMin = typeof min === 'number' && min > 0;
  if (typeof max === 'number') {
    if (!hasMin) {
      return `at most ${noun(max)}`;
    }
    return min === max ? noun(max) : `${min} to ${noun(max)}`;
  }
  return hasMin ? `at least ${noun(min)}` : undefined;
}
