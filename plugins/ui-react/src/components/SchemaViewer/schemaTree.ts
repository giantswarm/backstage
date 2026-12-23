import { preview } from './preview';
import {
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
  };
  allowed: string[];
  constraints: TextPart[][];
  description?: string;
  /** The path of the row above that it repeats; empty for the whole schema. */
  sameAs?: string;
  /** References to nothing in the files. */
  missing: string[];
  /** Whether it takes the listed values only. */
  isExhaustive: boolean;
};

type Choice = {
  word: 'one' | 'any';
  /** The schema that offers it. */
  from: PlacedSchema;
  options: PlacedSchema[];
};

/** A row's schemas with their references followed and their `allOf` joined. */
type Reading = {
  /** All of them apply. */
  layers: PlacedSchema[];
  /** Repeats a row above: described, and not followed. */
  repeated: PlacedSchema[];
  /** Where a description or a default is read, the closest first. */
  annotations: Schema[];
  choices: Choice[];
  allowed?: unknown[];
  isNullable: boolean;
  isNever: boolean;
  sameAs?: string;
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
        childrenOf(row).some(child => child.name !== undefined),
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

function read(
  row: SchemaRow,
  resolve: ReturnType<typeof schemaRefs>['resolve'],
): Reading {
  const reading: Reading = {
    layers: [],
    repeated: [],
    annotations: [],
    choices: [],
    isNullable: false,
    isNever: false,
    missing: [],
    files: [],
    same: new Set(),
  };
  // The one schema that is all there is to the row, while there is one.
  let only = row.schemas.length === 1 ? row.schemas[0].schema : undefined;
  const seen = new Set<unknown>();
  // The next one last: a list, so that a long chain of references does not
  // run out of stack.
  const left = [...row.schemas].reverse();

  while (left.length > 0) {
    const placed = left.pop()!;
    const { schema, file } = placed;
    if (schema === false) {
      reading.isNever = true;
    }
    if (!isObject(schema) || seen.has(schema)) {
      continue;
    }
    seen.add(schema);
    reading.annotations.push(schema);
    if (schema === only) {
      reading.same.add(schema);
    }
    const next: PlacedSchema[] = [];

    const ref = [schema.$ref, schema.$dynamicRef, schema.$recursiveRef].find(
      value => typeof value === 'string',
    ) as string | undefined;
    if (ref !== undefined) {
      const target = resolve(ref, placed);
      const repeats = target && rowAbove(row.above, target.schema);
      if (!target) {
        reading.missing.push(ref);
      } else if (repeats) {
        reading.sameAs = repeats.path;
        reading.repeated.push(target);
        if (isObject(target.schema)) {
          reading.annotations.push(target.schema);
        }
      } else {
        if (target.file !== file) {
          reading.files.push(target.file.name);
        }
        if (
          schema === only &&
          (file.ignoresRefSiblings ||
            Object.keys(schema).every(key => BESIDE_REF.has(key)))
        ) {
          only = target.schema;
        }
        next.push(target);
      }
    }
    if (ref === undefined || !file.ignoresRefSiblings) {
      reading.layers.push(placed);
      schemasIn(schema.allOf).forEach(part => next.push(within(placed, part)));
      (['one', 'any'] as const).forEach(word => {
        const options = schemasIn(schema[`${word}Of`]);
        const others = options.filter(option => !isNull(option));
        reading.isNullable ||= others.length < options.length;
        const constants = others.map(constantsOf);
        if (others.length === 1) {
          next.push(within(placed, others[0]));
        } else if (others.length > 1 && constants.every(Boolean)) {
          reading.allowed ??= constants.flatMap(values => values!);
        } else if (others.length > 1) {
          reading.choices.push({
            word,
            from: placed,
            options: others.map(option => within(placed, option)),
          });
        }
      });
    }
    left.push(...next.reverse());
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

/** What a constant says beside its value. */
const BESIDE_CONSTANT = new Set([
  'const',
  'enum',
  'type',
  'title',
  'description',
]);

/** The values of a schema that lists them and says nothing else. */
function constantsOf(schema: unknown): unknown[] | undefined {
  if (
    !isObject(schema) ||
    Object.keys(schema).some(key => !BESIDE_CONSTANT.has(key))
  ) {
    return undefined;
  }
  if ('const' in schema) {
    return [schema.const];
  }
  return Array.isArray(schema.enum) ? schema.enum : undefined;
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
    const { properties, required: names } = layer.schema as Schema;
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
  values.forEach((schemas, name) => {
    const value = row.actual?.value;
    add(`value ${name}`, [{ code: name || '""' }], schemas, {
      name,
      path: pathOf(row.path, name),
      isRequired: required.has(name),
      actual:
        isObject(value) && Object.hasOwn(value, name)
          ? { value: value[name] }
          : undefined,
    });
  });

  layers.forEach((layer, index) => {
    const schema = layer.schema as Schema;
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
        `${row.path}.*`,
      ),
    );
    [additionalProperties, schema.unevaluatedProperties].forEach(
      (part, which) => {
        if (isObject(part) && Object.keys(part).length > 0) {
          rule(
            `any name ${which}`,
            [
              values.size > 0 || patterns.length > 0
                ? 'Any other name'
                : 'Any name',
            ],
            part,
            `${row.path}.*`,
          );
        }
      },
    );

    const tuple = Array.isArray(items) ? items : schemasIn(schema.prefixItems);
    tuple.forEach((part, item) =>
      rule(`item ${item}`, [`Item ${item + 1}`], part, `${row.path}[${item}]`),
    );
    const others = Array.isArray(items) ? schema.additionalItems : items;
    if (isObject(others)) {
      rule(
        'items',
        [tuple.length > 0 ? 'Each further item' : 'Each item'],
        others,
        `${row.path}[]`,
      );
    }
    if (isObject(schema.contains)) {
      rule('contains', ['At least one item'], schema.contains, `${row.path}[]`);
    }
  });

  row.parts?.forEach(([word, part]) => add(`part ${word}`, [word], [part]));
  addChoices(row, reading.choices, rows, above);

  layers.forEach((layer, index) => {
    const schema = layer.schema as Schema;
    const rule = (key: string, label: TextPart[], part: unknown) =>
      add(`${key} ${index}`, label, [within(layer, part)]);

    if (isObject(schema.if)) {
      const { if: condition, then, else: otherwise } = schema;
      const when = conditionText(condition as Schema);
      if (!when) {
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
      if (isObject(part)) {
        rule(`with ${name}`, ['When ', { code: cut(name) }, ' is set'], part);
      }
    });
    if (isObject(schema.not)) {
      rule('not', ['Not allowed'], schema.not);
    }
  });
  return rows;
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
function conditionText(condition: Schema): TextPart[] | undefined {
  const { properties, required, type: _type, ...others } = condition;
  const asked = entriesOf(properties);
  if (Object.keys(others).length > 0 || asked.length > 2) {
    return undefined;
  }
  const texts = asked.map(([name, schema]): TextPart[] | undefined => {
    const values = constantsOf(schema);
    return values && values.length > 0 && values.length <= 3
      ? [
          { code: cut(name) },
          ' is ',
          ...joined(
            values.map(value => [{ code: preview(value, 40) }]),
            ' or ',
          ),
        ]
      : undefined;
  });
  const set = namesIn(required)
    .filter(name => !asked.some(([known]) => known === name))
    .map((name): TextPart[] => [{ code: cut(name) }, ' is set']);
  const all = [...texts, ...set];
  return all.length > 0 && all.length <= 3 && all.every(Boolean)
    ? joined(all as TextPart[][], ' and ')
    : undefined;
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

function factsOf(
  row: SchemaRow,
  reading: Reading,
  hasValues: boolean,
  knowsDefaults: boolean,
): SchemaFacts {
  const { layers, annotations, missing, files, sameAs } = reading;
  const schemas = layers.map(layer => layer.schema as Schema);
  const allowed = allowedOf(reading, schemas);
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
  const constraints = constraintsOf(schemas);
  const type = typeText(reading, schemas, allowed);
  // "When kind is s3: any type" would only get in the way of what it requires.
  const isRule = row.name === undefined && constraints.length > 0;
  return {
    type: type || (isRule ? '' : 'any type'),
    isRequired: row.isRequired,
    isDeprecated: annotations.some(schema => schema.deprecated === true),
    file: files[0],
    default: defaultOf(row, annotations, hasValues, knowsDefaults),
    allowed: (allowed ?? []).map(value => preview(value)),
    constraints,
    description:
      text('description')?.trim() ?? (isTitleNews ? title : undefined),
    sameAs,
    missing: missing.map(ref => cut(ref, 200)),
    isExhaustive:
      hasValues &&
      schemas.some(
        schema =>
          schema.additionalProperties === false ||
          schema.unevaluatedProperties === false,
      ),
  };
}

function allowedOf(
  { allowed }: Reading,
  schemas: Schema[],
): unknown[] | undefined {
  for (const schema of schemas) {
    if (Object.hasOwn(schema, 'const')) {
      return [schema.const];
    }
    if (Array.isArray(schema.enum)) {
      return schema.enum;
    }
  }
  return allowed;
}

/** The most shown of a default, on request: what is longer is read in its file. */
const LONG_DEFAULT = 2_000;

function defaultOf(
  row: SchemaRow,
  annotations: Schema[],
  hasValues: boolean,
  knowsDefaults: boolean,
): SchemaFacts['default'] {
  const own = annotations.find(schema => Object.hasOwn(schema, 'default'));
  const value = row.actual ? row.actual.value : own?.default;
  if (!row.actual && !own) {
    return undefined;
  }
  // Its values are rows of their own, each with its default.
  if (hasValues && isObject(value)) {
    return undefined;
  }
  const text = preview(value);
  const long = preview(value, LONG_DEFAULT);
  return {
    text,
    long: long === text ? undefined : long,
    isFromSchema: knowsDefaults && !row.actual,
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
  { isNever, isNullable, choices, repeated }: Reading,
  schemas: Schema[],
  allowed: unknown[] | undefined,
): string {
  if (isNever) {
    return 'not allowed';
  }
  const all = [...schemas, ...repeated.map(({ schema }) => schema as Schema)];
  let types = typesOf(all);
  if (types.length === 0 && allowed) {
    types = [...new Set(allowed.map(typeOfValue))];
  }
  const names = types
    .filter(type => type !== 'null')
    .map(type => {
      const inner = innerType(type, all);
      const word = { array: 'array of ', object: 'map of ' }[type];
      return inner && word ? `${word}${inner}` : cut(type, 40);
    });
  if (isNullable || types.includes('null')) {
    names.push('null');
  }
  const choice = choices.map(
    ({ word, options }) => `${word} of ${options.length} options`,
  );
  // "null" alone would hide that there is more to it.
  const known = names.length === 1 && names[0] === 'null' && choice.length > 0;
  return [known ? '' : names.join(' or '), ...choice, known ? 'or null' : '']
    .filter(Boolean)
    .join(', ');
}

/** The types a schema names, or those its other rules are about. */
function typesOf(schemas: unknown[]): string[] {
  const all = schemas.filter(isObject);
  for (const { type } of all) {
    if (typeof type === 'string') {
      return [type];
    }
    if (namesIn(type).length > 0) {
      return namesIn(type);
    }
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
    const items = schemas.map(schema => schema.items).find(isObject);
    return items && pluralOf(items);
  }
  if (
    type === 'object' &&
    !schemas.some(schema => isObject(schema.properties))
  ) {
    const entries = schemas.flatMap(
      ({ additionalProperties, patternProperties }) =>
        [
          additionalProperties,
          ...entriesOf(patternProperties).map(([, part]) => part),
        ].filter(isObject),
    );
    return entries.length === 1 ? pluralOf(entries[0]) : undefined;
  }
  return undefined;
}

function pluralOf(schema: Schema): string | undefined {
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

function constraintsOf(schemas: Schema[]): TextPart[][] {
  const known = new Set(
    schemas.flatMap(schema => entriesOf(schema.properties).map(([n]) => n)),
  );
  const found = new Map<string, TextPart[]>();
  const add = (...parts: TextPart[]) => found.set(JSON.stringify(parts), parts);

  schemas.forEach(schema => {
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
    const { propertyNames } = schema;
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
  if (least !== undefined && most !== undefined) {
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
