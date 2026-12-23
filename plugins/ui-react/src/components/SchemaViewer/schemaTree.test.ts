import {
  EXAMPLE_DEFAULTS,
  EXAMPLE_REFS,
  EXAMPLE_SCHEMA,
  largeSchema,
  SELF_REFERENCING_SCHEMA,
} from './exampleSchemas';
import { preview } from './preview';
import { indexOf, MAX_MATCHES, search } from './schemaSearch';
import {
  type SchemaRow,
  schemaTree,
  type SchemaTreeOptions,
  type TextPart,
} from './schemaTree';

const textOf = (parts: TextPart[]) =>
  parts.map(part => (typeof part === 'string' ? part : part.code)).join('');

/** A tree with rows found by their labels: `at('service', 'port')`. */
function read(schema: object, options: SchemaTreeOptions = {}) {
  const tree = schemaTree(schema as Record<string, unknown>, options);
  const below = (row: SchemaRow) =>
    tree.childrenOf(row).map(child => textOf(child.label));
  const at = (...labels: string[]): SchemaRow =>
    labels.reduce((row, label) => {
      const found = tree
        .childrenOf(row)
        .find(child => textOf(child.label) === label);
      if (!found) {
        throw new Error(`No ${label} in ${below(row).join(', ')}`);
      }
      return found;
    }, tree.root);
  return {
    tree,
    at,
    labels: (...labels: string[]) => below(at(...labels)),
    facts: (...labels: string[]) => tree.factsOf(at(...labels)),
    constraints: (...labels: string[]) =>
      tree.factsOf(at(...labels)).constraints.map(textOf),
  };
}

const value = (schema: unknown) => ({ properties: { a: schema } });

describe('schemaTree', () => {
  const example = read(EXAMPLE_SCHEMA, {
    refs: EXAMPLE_REFS,
    filename: 'values.schema.json',
  });

  it('describes values, one level at a time', () => {
    expect(example.labels()).toEqual(Object.keys(EXAMPLE_SCHEMA.properties));
    expect(example.facts('replicaCount')).toMatchObject({
      type: 'integer',
      isRequired: true,
      default: { text: '2', isFromSchema: false },
      description: 'How many replicas run.',
    });
    expect(example.constraints('replicaCount')).toEqual(['≥ 0']);
    expect(example.constraints('service', 'port')).toEqual(['1 to 65535']);
    expect(example.facts('service', 'type')).toMatchObject({
      type: 'string',
      allowed: ['"ClusterIP"', '"NodePort"', '"LoadBalancer"'],
    });
    expect(example.facts('image').closed).toBe('listed');
    expect(example.facts('service').closed).toBeUndefined();
  });

  it('names what arrays and maps hold', () => {
    expect(example.facts('tenants').type).toBe('array of objects');
    expect(example.labels('tenants')).toEqual(['Each item']);
    expect(example.at('tenants', 'Each item', 'name').path).toBe(
      'tenants[].name',
    );
    expect(example.facts('service', 'annotations').type).toBe('map of strings');
    expect(example.labels('service', 'annotations')).toEqual(['Any name']);
    expect(example.labels('labels')).toEqual(['Names matching ^x-']);
    const tuple = read(
      value({
        items: [{ type: 'string' }, {}],
        additionalItems: { type: 'null' },
      }),
    );
    expect(tuple.labels('a')).toEqual([
      'Item 1',
      'Item 2',
      'Each further item',
    ]);
  });

  it('shows choices, and folds null and constants into the value', () => {
    expect(example.facts('tenants', 'Each item', 'storage').type).toBe(
      'one of 2 options',
    );
    expect(example.labels('tenants', 'Each item', 'storage')).toEqual([
      'Bucket',
      'Volume',
    ]);
    expect(
      read(value({ anyOf: [{ type: 'string' }, { type: 'null' }] })).facts('a')
        .type,
    ).toBe('string or null');
    expect(
      read(value({ oneOf: [{ const: 'x' }, { const: 'y' }] })).facts('a'),
    ).toMatchObject({ type: 'string', allowed: ['"x"', '"y"'] });
    const beside = read(
      value({
        properties: { b: {} },
        anyOf: [{ required: ['b'] }, { required: ['c'] }],
      }),
    );
    expect(beside.labels('a')).toEqual(['b', 'Any of these']);
    expect(beside.constraints('a', 'Any of these', 'Option 2')).toEqual([
      'requires c',
    ]);
  });

  it('joins allOf, with one row for a value in several parts', () => {
    const { labels, facts, constraints } = read(
      value({
        allOf: [
          { properties: { b: { type: 'string' } } },
          { properties: { b: { minLength: 3 }, c: {} }, required: ['b'] },
        ],
      }),
    );
    expect(labels('a')).toEqual(['b', 'c']);
    expect(facts('a', 'b')).toMatchObject({ type: 'string', isRequired: true });
    expect(constraints('a', 'b')).toEqual(['at least 3 characters']);
  });

  it('says when a condition applies', () => {
    expect(example.labels('storage').slice(3)).toEqual([
      'When kind is "s3" or not set',
      'Otherwise',
    ]);
    expect(example.facts('storage', 'Otherwise').type).toBe('');
    const { labels } = read(
      value({ if: { minProperties: 2 }, then: { required: ['x'] } }),
    );
    expect(labels('a')).toEqual(['Conditional']);
    expect(labels('a', 'Conditional')).toEqual(['If', 'Then']);
  });

  it('follows references into the other files, keeping what is beside them', () => {
    expect(example.facts('resources')).toMatchObject({
      type: 'object',
      file: 'schemas/resources.json',
      description: 'What each replica asks for.',
    });
    expect(example.facts('resources', 'limits', 'cpu').type).toBe(
      'string or number',
    );
  });

  it('keeps a description beside a draft-07 reference, but no rule', () => {
    const { facts, constraints } = read({
      $schema: 'http://json-schema.org/draft-07/schema#',
      ...value({ $ref: '#/definitions/b', description: 'Mine', minLength: 2 }),
      definitions: { b: { type: 'string', description: 'Theirs' } },
    });
    expect(facts('a')).toMatchObject({ type: 'string', description: 'Mine' });
    expect(constraints('a')).toEqual([]);
  });

  it('resolves $id, anchors and paths between files', () => {
    const { facts } = read({
      $id: 'https://example.org/chart.json',
      properties: {
        id: { $ref: 'https://example.org/b.json' },
        anchor: { $ref: '#c' },
        inner: { $ref: 'b.json#/$defs/x~1y' },
      },
      $defs: {
        b: {
          $id: 'b.json',
          type: 'integer',
          $defs: { 'x/y': { type: 'boolean' } },
        },
        c: { $anchor: 'c', type: 'string' },
      },
    });
    expect(facts('id').type).toBe('integer');
    expect(facts('anchor').type).toBe('string');
    expect(facts('inner').type).toBe('boolean');
    const files = read(value({ $ref: 'dir/one.json' }), {
      refs: {
        'dir/one.json': { $ref: '../two.json#/definitions/x' },
        'two.json': { definitions: { x: { type: 'number' } } },
      },
    });
    expect(files.facts('a')).toMatchObject({ type: 'number', missing: [] });
  });

  it('ends a self-reference at the row it repeats', () => {
    const { facts, labels } = read(SELF_REFERENCING_SCHEMA);
    expect(facts('extra')).toMatchObject({ type: 'object', sameAs: [''] });
    expect(labels('extra')).toEqual([]);
    expect(facts('route', 'routes', 'Each item').sameAs).toEqual(['route']);
    expect(labels('route', 'routes', 'Each item')).toEqual([]);
  });

  it('does not call a part of a row above the same as it', () => {
    const { facts, labels } = read({
      ...value({
        allOf: [{ $ref: '#/$defs/base' }, { properties: { own: {} } }],
      }),
      $defs: {
        base: { properties: { child: { $ref: '#/$defs/base' } } },
      },
    });
    expect(facts('a', 'child').sameAs).toEqual([]);
    expect(labels('a', 'child')).toEqual(['child']);
    expect(facts('a', 'child', 'child').sameAs).toEqual(['a.child']);
  });

  it.each([
    ['to itself', { $ref: '#/properties/a' }],
    ['to itself in allOf', { allOf: [{ $ref: '#/properties/a' }] }],
    [
      'in allOf of a child',
      { properties: { b: { allOf: [{ $ref: '#/properties/a' }] } } },
    ],
    [
      'in a choice',
      { anyOf: [{ type: 'string' }, { $ref: '#/properties/a' }] },
    ],
    ['in a condition', { if: { $ref: '#' }, then: { $ref: '#/properties/a' } }],
  ])('ends a reference %s', (_, schema) => {
    const { tree } = read(value(schema));
    expect(indexOf(tree).rows.length).toBeLessThan(50);
  });

  it('says which reference leads nowhere', () => {
    const { facts } = read({
      properties: {
        outside: { $ref: 'https://example.org/x.json', description: 'D' },
        gone: { $ref: '#/$defs/gone' },
        broken: { $ref: '#/%E0%A4%A' },
      },
    });
    expect(facts('outside')).toMatchObject({
      type: 'any type',
      missing: ['https://example.org/x.json'],
      description: 'D',
    });
    expect(facts('gone').missing).toEqual(['#/$defs/gone']);
    expect(facts('broken').missing).toEqual(['#/%E0%A4%A']);
  });

  it('takes a default from the values where the row has one place in them', () => {
    const { facts } = read(EXAMPLE_SCHEMA, {
      refs: EXAMPLE_REFS,
      defaultValues: EXAMPLE_DEFAULTS,
    });
    expect(facts('replicaCount').default).toEqual({
      text: '1',
      isFromSchema: false,
    });
    expect(facts('image', 'tag').default?.text).toBe('""');
    expect(facts('resources', 'requests', 'cpu').default?.text).toBe('"100m"');
    expect(facts('service', 'annotations').default?.text).toBe('{}');
    // Its values say theirs.
    expect(facts('service').default).toBeUndefined();
    // Not by name inside an item or an alternative.
    expect(facts('tenants', 'Each item', 'name').default).toBeUndefined();
    expect(
      facts('tenants', 'Each item', 'storage', 'Volume', 'size').default,
    ).toEqual({ text: '"10Gi"', isFromSchema: true });
    const chosen = read(
      { oneOf: [{ properties: { x: {} } }, { properties: { y: {} } }] },
      { defaultValues: { x: 1 } },
    );
    expect(chosen.facts('Option 1', 'x').default).toBeUndefined();
  });

  it('reads id as an address in draft-04 only, and $id from draft-06 on', () => {
    const schema = (draft: string, key: string) => ({
      $schema: `http://json-schema.org/${draft}/schema#`,
      ...value({
        [key]: 'svc',
        properties: { port: { $ref: '#/definitions/p' } },
        definitions: { p: { type: 'string' } },
      }),
      definitions: { p: { type: 'integer' } },
    });
    const type = (draft: string, key: string) =>
      read(schema(draft, key)).facts('a', 'port').type;
    expect(type('draft-07', 'id')).toBe('integer');
    expect(type('draft-07', '$id')).toBe('string');
    expect(type('draft-04', 'id')).toBe('string');
    expect(type('draft-04', '$id')).toBe('integer');
    const file = read(
      {
        $schema: 'http://json-schema.org/draft-07/schema#',
        id: 'https://example.org/chart.json',
        ...value({ $ref: 'b.json' }),
      },
      { refs: { 'b.json': { type: 'string' } } },
    );
    expect(file.facts('a')).toMatchObject({ type: 'string', missing: [] });
  });

  it('leaves out what the draft of the file does not know', () => {
    const { facts, labels } = read({
      $schema: 'http://json-schema.org/draft-04/schema#',
      ...value({ const: 'x', if: {}, then: { required: ['b'] } }),
    });
    expect(facts('a')).toMatchObject({ type: 'any type', allowed: [] });
    expect(labels('a')).toEqual([]);
  });

  it("passes an object's default on to its values, and keeps the rest of it", () => {
    const image = {
      default: { tag: 'x', other: 1 },
      properties: { tag: { default: 'own' }, port: { default: 80 } },
    };
    const own = read(value(image));
    expect(own.facts('a', 'tag').default?.text).toBe('"x"');
    expect(own.facts('a', 'port').default?.text).toBe('80');
    expect(own.facts('a').default).toMatchObject({
      text: '{"other": 1}',
      isRest: true,
    });
    const { facts, tree } = read(value(image), {
      defaultValues: { a: { tag: 't', foo: 'bar' }, unnamed: true },
    });
    expect(facts('a', 'tag').default).toMatchObject({
      text: '"t"',
      isFromSchema: false,
    });
    expect(facts('a', 'port').default?.isFromSchema).toBe(true);
    expect(facts('a').default).toMatchObject({
      text: '{"foo": "bar"}',
      isRest: true,
      isFromSchema: false,
    });
    expect(tree.factsOf(tree.root).default?.text).toBe('{"unnamed": true}');
  });

  it('says where a condition also holds without the value', () => {
    const labelsOf = (schema: object) => read(value(schema)).labels('a');
    const kind = { properties: { kind: { const: 's3' } } };
    const then = { required: ['b'] };
    expect(labelsOf({ if: kind, then })).toEqual([
      'When kind is "s3" or not set',
    ]);
    expect(labelsOf({ if: kind, else: then })).toEqual([
      'Unless kind is "s3" or not set',
    ]);
    expect(labelsOf({ if: { ...kind, required: ['kind'] }, then })).toEqual([
      'When kind is "s3"',
    ]);
    expect(labelsOf({ if: { ...kind, required: ['x'] }, then })).toEqual([
      'When kind is "s3" or not set, and x is set',
    ]);
    expect(labelsOf({ if: { ...kind, type: 'array' }, then })).toEqual([
      'Conditional',
    ]);
  });

  it('applies the branch of a condition that is always the same', () => {
    const a = (condition: boolean) =>
      read(
        value({ if: condition, then: { minimum: 1 }, else: { minimum: 2 } }),
      ).constraints('a');
    expect(a(true)).toEqual(['≥ 1']);
    expect(a(false)).toEqual(['≥ 2']);
  });

  it('says what not forbids', () => {
    const a = (not: unknown) => read(value({ not }));
    expect(a({ required: ['x', 'y'] }).constraints('a')).toEqual([
      'not allowed: x is set and y is set',
    ]);
    expect(a({ properties: { k: { const: 1 } } }).constraints('a')).toEqual([
      'not allowed: k is 1 or not set',
    ]);
    expect(a({ enum: ['x', 'y'] }).constraints('a')).toEqual([
      'not "x" or "y"',
    ]);
    expect(a({ type: 'string' }).labels('a')).toEqual(['Must not match']);
    expect(a({}).facts('a').type).toBe('not allowed');
    expect(a(true).facts('a').type).toBe('not allowed');
    expect(a(false).facts('a').type).toBe('any type');
  });

  it('joins what several parts say of the type and the allowed values', () => {
    const a = (...allOf: unknown[]) => read(value({ allOf })).facts('a');
    expect(a({ type: ['string', 'number'] }, { type: 'integer' }).type).toBe(
      'integer',
    );
    expect(a({ type: 'string' }, { type: 'integer' }).type).toBe(
      'no value fits',
    );
    expect(a({ enum: ['x', 'y', 'z'] }, { enum: ['z', 'y'] }).allowed).toEqual([
      '"y"',
      '"z"',
    ]);
    expect(a({ enum: ['x', 'y'], const: 'y' }).allowed).toEqual(['"y"']);
    expect(a({ enum: ['x'], const: 'y' }).type).toBe('no value fits');
    const nullable = { anyOf: [{ enum: ['x'] }, { type: 'null' }] };
    expect(a(nullable)).toMatchObject({
      type: 'string or null',
      allowed: ['"x"', 'null'],
    });
    expect(a(nullable, { type: 'string' })).toMatchObject({
      type: 'string',
      allowed: ['"x"'],
    });
  });

  it('applies the closed part of an allOf to the values of the others', () => {
    const closed = { properties: { b: {} }, additionalProperties: false };
    const { facts } = read(
      value({ allOf: [closed, { properties: { b: {}, c: {} } }] }),
    );
    expect(facts('a', 'b').type).toBe('any type');
    expect(facts('a', 'c').type).toBe('not allowed');
    const typed = read(
      value({
        properties: { b: {} },
        allOf: [{ additionalProperties: { type: 'string' } }],
      }),
    );
    expect(typed.facts('a', 'b').type).toBe('string');
    // Whether a name matches a pattern is not looked up.
    const patterned = { ...closed, patternProperties: { '^c': {} } };
    expect(
      read(value({ allOf: [patterned, { properties: { c: {} } }] })).facts('a')
        .hasMoreRules,
    ).toBe(true);
  });

  it('says how closed an object is', () => {
    const a = (schema: object) => read(value(schema));
    const named = { properties: { b: {} } };
    const option = { oneOf: [{ properties: { c: {} } }, { type: 'object' }] };
    expect(a({ ...named, additionalProperties: false }).facts('a').closed).toBe(
      'listed',
    );
    expect(
      a({ ...named, ...option, additionalProperties: false }).facts('a').closed,
    ).toBe('named');
    expect(
      a({ ...named, ...option, unevaluatedProperties: false }).facts('a')
        .closed,
    ).toBe('listed');
    expect(a({ additionalProperties: false }).constraints('a')).toEqual([
      'no values allowed',
    ]);
    expect(
      a({ patternProperties: { x: {} }, additionalProperties: false }).facts(
        'a',
      ).closed,
    ).toBe('listed');
    expect(
      a({
        allOf: [named, { unevaluatedProperties: false }],
      }).facts('a').hasMoreRules,
    ).toBe(true);
  });

  it('says what an array does not take', () => {
    const a = (schema: object) => read(value(schema));
    expect(a({ prefixItems: [{}], items: false }).constraints('a')).toEqual([
      'no further items',
    ]);
    expect(a({ items: false }).constraints('a')).toEqual(['no items']);
    expect(a({ contains: {}, minContains: 2 }).labels('a')).toEqual([
      'At least 2 items',
    ]);
    expect(a({ contains: {}, maxContains: 3 }).labels('a')).toEqual([
      '1 to 3 items',
    ]);
    expect(
      a({
        allOf: [{ items: { minLength: 1 } }, { items: { type: 'string' } }],
      }).labels('a'),
    ).toEqual(['Each item']);
    // The first item is no string.
    expect(
      a({ prefixItems: [{}], items: { type: 'string' } }).facts('a').type,
    ).toBe('array');
  });

  it('shows what a value brings with it', () => {
    const { labels, facts, constraints } = read(
      value({
        dependentRequired: { b: ['c'] },
        dependentSchemas: { d: { required: ['e'] }, f: false, g: true },
      }),
    );
    expect(constraints('a')).toEqual(['b requires c']);
    expect(labels('a')).toEqual(['When d is set', 'When f is set']);
    expect(facts('a', 'When f is set').type).toBe('not allowed');
  });

  it('keeps both limits of a range, and points out rules it does not show', () => {
    expect(
      read(value({ minimum: 0, exclusiveMinimum: 1, maximum: 9 })).constraints(
        'a',
      ),
    ).toEqual(['≥ 0', '> 1', '≤ 9']);
    const more = (schema: object) =>
      read(value(schema)).facts('a').hasMoreRules;
    expect(more({ propertyNames: { maxLength: 3 } })).toBe(true);
    expect(more({ propertyNames: { pattern: 'x' } })).toBe(false);
    expect(more({ unevaluatedItems: false })).toBe(true);
    expect(more({ type: 'string', 'x-own': 1 })).toBe(false);
  });

  it('does not call a map one of what only some of its names hold', () => {
    const patternProperties = { '^x-': { type: 'string' } };
    const type = (schema: object) => read(value(schema)).facts('a').type;
    expect(type({ patternProperties })).toBe('object');
    expect(type({ patternProperties, additionalProperties: false })).toBe(
      'map of strings',
    );
  });

  it('says when a row has more to it than the one it repeats', () => {
    const { facts } = read({
      ...value({
        properties: {
          b: { allOf: [{ $ref: '#/properties/a' }, { required: ['x'] }] },
          c: { anyOf: [{ $ref: '#/properties/a' }, { type: 'null' }] },
        },
      }),
    });
    expect(facts('a', 'b')).toMatchObject({ sameAs: ['a'], hasOwnRules: true });
    expect(facts('a', 'c')).toMatchObject({
      sameAs: ['a'],
      hasOwnRules: false,
    });
  });

  it('keeps apart constants that are described', () => {
    const { labels } = read(
      value({ oneOf: [{ const: 1, description: 'Low' }, { const: 2 }] }),
    );
    expect(labels('a')).toEqual(['Option 1', 'Option 2']);
  });

  it('looks a reference up in its own file first, where files share an address', () => {
    const file = (type: string) => ({
      $id: 'http://example.com/example.json',
      properties: { p: { $ref: '#/$defs/x' }, q: { $ref: '#y' } },
      $defs: { x: { type }, y: { $anchor: 'y', type } },
    });
    const { facts } = read(
      {
        ...file('boolean'),
        properties: {
          own: { $ref: '#/$defs/x' },
          a: { $ref: 'schema://files/a.json' },
          b: { $ref: 'schema://files/b.json' },
        },
      },
      { refs: { 'a.json': file('string'), 'b.json': file('integer') } },
    );
    expect(facts('own').type).toBe('boolean');
    expect(facts('a', 'p').type).toBe('string');
    expect(facts('b', 'p').type).toBe('integer');
    expect(facts('b', 'q').type).toBe('integer');
  });

  it('leaves out what more than one option of a oneOf takes', () => {
    const a = (schema: object) => read(value(schema));
    const enums = [{ enum: ['a', 'b'] }, { enum: ['b', 'c', 'c'] }];
    expect(a({ oneOf: enums }).facts('a').allowed).toEqual(['"a"', '"c"']);
    expect(a({ anyOf: enums }).facts('a').allowed).toEqual([
      '"a"',
      '"b"',
      '"c"',
    ]);
    const none = { type: 'null' };
    expect(
      a({ oneOf: [{ enum: ['a', null] }, none] }).facts('a').allowed,
    ).toEqual(['"a"']);
    const some = { type: ['string', 'null'] };
    expect(a({ anyOf: [some, none] }).facts('a').type).toBe('string or null');
    const twice = a({ oneOf: [some, none] });
    expect(twice.facts('a').type).toBe('one of 2 options');
    expect(twice.labels('a')).toEqual(['Option 1', 'Option 2']);
    expect(twice.facts('a', 'Option 2').type).toBe('null');
    // Without a type it takes null as well.
    expect(a({ oneOf: [{ minLength: 1 }, none] }).labels('a')).toHaveLength(2);
    const referred = read({
      ...value({ oneOf: [{ $ref: '#/$defs/x' }, none] }),
      $defs: { x: { allOf: [{ type: 'string' }] } },
    });
    expect(referred.facts('a').type).toBe('string or null');
    expect(referred.labels('a')).toEqual([]);
  });

  it('survives keywords of the wrong type and names of Object', () => {
    const { tree, labels, facts } = read({
      properties: {
        constructor: { type: 'constructor', enum: 'x', required: 3 },
        ['__proto__x']: null,
        hasOwnProperty: { properties: [], items: 'x', allOf: {}, oneOf: [3] },
        never: false,
      },
      required: 'constructor',
      patternProperties: 7,
      dependencies: null,
    });
    expect(labels()).toHaveLength(4);
    tree.childrenOf(tree.root).forEach(row => tree.factsOf(row));
    expect(facts('never').type).toBe('not allowed');
  });

  it('follows a chain of references longer than the stack', () => {
    const $defs = Object.fromEntries(
      Array.from({ length: 20_000 }, (_, i) => [
        `d${i}`,
        i === 19_999 ? { type: 'string' } : { $ref: `#/$defs/d${i + 1}` },
      ]),
    );
    expect(
      read({ ...value({ $ref: '#/$defs/d0' }), $defs }).facts('a').type,
    ).toBe('string');
  });
});

describe('search', () => {
  const { tree } = read(EXAMPLE_SCHEMA, { refs: EXAMPLE_REFS });
  const paths = (text: string) =>
    [...search(indexOf(tree), text).matches].map(row => row.path);

  it('finds an item by its path, and starts no path with a dot', () => {
    const maps = read({
      patternProperties: { '^x': { properties: { b: {} } } },
      additionalProperties: {
        type: 'array',
        items: { oneOf: [{ properties: { c: {} } }, { type: 'array' }] },
      },
    });
    const index = indexOf(maps.tree);
    const pathsOf = (text: string) =>
      [...search(index, text).matches].map(row => row.path);
    expect(pathsOf('*.b')).toEqual(['*.b']);
    expect(pathsOf('*[]')).toEqual(['*[]']);
    expect(pathsOf('.*')).toEqual([]);
    const examples = search(
      indexOf(schemaTree(EXAMPLE_SCHEMA, {})),
      'tenants[]',
    );
    expect([...examples.matches].map(row => row.path)).toEqual(['tenants[]']);
    expect(examples.shown.size).toBe(2);
  });

  it('finds values by name and by path, with the rows above them', () => {
    expect(paths('CPU')).toEqual([
      'resources.requests.cpu',
      'resources.limits.cpu',
    ]);
    expect(paths('limits.c')).toEqual(['resources.limits.cpu']);
    expect(paths('tenants[].name')).toEqual(['tenants[].name']);
    expect(paths('tenants.name')).toEqual(['tenants[].name']);
    // Not everything below a match.
    expect(paths('resources')).toEqual(['resources']);
    expect(paths('service.')).toEqual([
      'service.type',
      'service.port',
      'service.annotations',
    ]);
    const { shown } = search(indexOf(tree), 'bucket');
    expect([...shown].map(row => textOf(row.label))).toEqual(
      expect.arrayContaining(['tenants', 'Each item', 'storage', 'Bucket']),
    );
  });

  it('shows the first matches and counts all', () => {
    const large = read(largeSchema()).tree;
    const { matches, total } = search(indexOf(large), 'periodSeconds');
    expect(total).toBe(480);
    expect(matches.size).toBe(MAX_MATCHES);
  });

  it('stops at its limit where shared parts double with every level', () => {
    const $defs = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [
        `d${i}`,
        {
          properties: {
            a: { $ref: `#/$defs/d${i + 1}` },
            b: { $ref: `#/$defs/d${i + 1}` },
          },
        },
      ]),
    );
    const index = indexOf(read({ $ref: '#/$defs/d0', $defs }).tree, 5_000);
    expect(index.isPartial).toBe(true);
    expect(index.rows).toHaveLength(5_000);
    expect(indexOf(tree).isPartial).toBe(false);
  });

  it('stops at its limit in a schema nested thousands deep', () => {
    let schema: object = {};
    for (let i = 0; i < 5_000; i++) {
      schema = value(schema);
    }
    const index = indexOf(read(schema).tree);
    expect(index.isPartial).toBe(true);
    expect(index.rows.length).toBeLessThan(100);
  });
});

describe('preview', () => {
  it('writes JSON on one line and stops at the limit', () => {
    expect(preview({ a: [1, 'x', null], b: {} })).toBe(
      '{"a": [1, "x", null], "b": {}}',
    );
    let shared: unknown = 'x';
    for (let i = 0; i < 60; i++) {
      shared = [shared, shared];
    }
    expect(preview(shared).length).toBe(81);
    expect(preview('x'.repeat(1e6)).length).toBe(81);
  });
});
