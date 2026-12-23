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
    expect(example.facts('image').isExhaustive).toBe(true);
    expect(example.facts('service').isExhaustive).toBe(false);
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
      'When kind is "s3"',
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
    expect(facts('extra')).toMatchObject({ type: 'object', sameAs: '' });
    expect(labels('extra')).toEqual([]);
    expect(facts('route', 'routes', 'Each item').sameAs).toBe('route');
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
    expect(facts('a', 'child').sameAs).toBeUndefined();
    expect(labels('a', 'child')).toEqual(['child']);
    expect(facts('a', 'child', 'child').sameAs).toBe('a.child');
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
