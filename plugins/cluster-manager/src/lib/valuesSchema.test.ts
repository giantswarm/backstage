import { loadHelmYaml } from './helmYaml';
import { bundleChartSchema, compileValuesCheck } from './valuesSchema';

const yaml = (text: string) =>
  (text ? loadHelmYaml(text) : {}) as Record<string, unknown>;

/** The problems of values given as YAML, as `path: message` lines. */
function problems(
  schema: unknown,
  values: string,
  {
    refs,
    defaults = '',
    secretValues = '',
  }: {
    refs?: Record<string, unknown>;
    defaults?: string;
    secretValues?: string;
  } = {},
): string[] | undefined {
  return compileValuesCheck({ schema, refs })
    ?.problemsOf({
      defaults: yaml(defaults),
      secretValues: yaml(secretValues),
      values: yaml(values),
    })
    ?.map(({ path, message }) => `${path}: ${message}`);
}

describe('compileValuesCheck', () => {
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['name'],
    properties: {
      name: { type: 'string' },
      mode: { type: 'integer' },
      enabled: { type: 'boolean' },
      from: { type: 'string' },
      list: { type: 'array', items: { type: 'string' } },
      db: {
        type: 'object',
        properties: { password: { type: 'string', enum: ['long-enough'] } },
      },
    },
  };

  it('names each value the schema refuses, with its path', () => {
    expect(problems(schema, 'mode: two\nextra: 1\nlist: [a, 2]')).toEqual([
      '/: the key name is missing',
      '/: the schema does not know the key extra',
      '/list/1: must be string',
      '/mode: must be integer',
    ]);
  });

  it('reads the values as YAML 1.1, as Helm does', () => {
    expect(
      problems(schema, 'name: a\nmode: 0644\nenabled: no\nfrom: 2024-01-01'),
    ).toEqual([]);
  });

  it('merges the values over the defaults: maps by key, lists whole, null removes', () => {
    const defaults = 'name: chart\nlist: [1]\ndb: { password: long-enough }';
    expect(problems(schema, 'list: [a]', { defaults })).toEqual([]);
    expect(problems(schema, 'name: null\nlist: []', { defaults })).toEqual([
      '/: the key name is missing',
    ]);
  });

  it('names a secret value by its path, never with the value or what it must be', () => {
    const found = problems(schema, 'name: a', {
      secretValues: 'db: { password: hunter2 }',
    });
    expect(found).toEqual([
      '/db/password: a secret value does not match the schema (not shown)',
    ]);
  });

  it('does not take a mapping for having a key of every object', () => {
    expect(
      problems(
        {
          properties: { constructor: { type: 'string' } },
          required: ['toString'],
        },
        'a: 1',
      ),
    ).toEqual(['/: the key toString is missing']);
  });

  it.each([
    ['draft-04', 'http://json-schema.org/draft-04/schema#', true],
    ['draft-06', 'http://json-schema.org/draft-06/schema#', false],
    ['draft-07', 'http://json-schema.org/draft-07/schema#', false],
    ['2019-09', 'https://json-schema.org/draft/2019-09/schema', false],
    ['2020-12', 'https://json-schema.org/draft/2020-12/schema', false],
    ['the latest', 'http://json-schema.org/schema#', false],
  ])('checks a schema of %s', (_, $schema, booleanBound) => {
    const port = booleanBound
      ? { type: 'integer', minimum: 0, exclusiveMinimum: true }
      : { type: 'integer', exclusiveMinimum: 0 };
    const draft = { $schema, properties: { port } };
    expect(problems(draft, 'port: 1')).toEqual([]);
    expect(problems(draft, 'port: 0')).toEqual(['/port: must be > 0']);
  });

  it('checks formats and what stands beside a $ref as cluster-manager does for the draft', () => {
    const of = ($schema: string) => ({
      $schema,
      definitions: { any: {} },
      properties: {
        host: { type: 'string', format: 'hostname' },
        ref: { $ref: '#/definitions/any', type: 'string' },
      },
    });
    const values = 'host: no_host\nref: 1';
    expect(
      problems(of('http://json-schema.org/draft-07/schema#'), values),
    ).toEqual(['/host: must match format "hostname"']);
    expect(
      problems(of('https://json-schema.org/draft/2020-12/schema'), values),
    ).toEqual(['/ref: must be string']);
  });

  it('takes a pattern that escapes as Go allows', () => {
    const pattern = { properties: { a: { pattern: '^[a-z\\-]+$' } } };
    expect(problems(pattern, 'a: b-c')).toEqual([]);
  });

  const isPartial = (schemaOf: unknown) =>
    compileValuesCheck({ schema: schemaOf })?.isPartial;

  it('compares objects in uniqueItems, enum and const', () => {
    const lists = {
      properties: {
        a: { uniqueItems: true },
        b: { enum: [{ size: 2 }] },
        c: { const: { z: [1] } },
      },
    };
    expect(
      problems(lists, 'b: { size: 2 }\nc: { z: [1] }', {
        defaults: 'a: [{ b: 1 }, { b: 2 }]',
      }),
    ).toEqual([]);
    expect(problems(lists, 'a: [{ b: 1 }, { b: 1 }]')).toEqual([
      '/a: must NOT have duplicate items (items ## 0 and 1 are identical)',
    ]);
  });

  it('gives no answer, and does not throw, where checking fails', () => {
    // Ajv calls the values' own valueOf to compare them.
    expect(
      problems(
        { properties: { a: { uniqueItems: true } } },
        'a: [{ valueOf: 1 }, { valueOf: 1 }]',
      ),
    ).toBeUndefined();
  });

  it('takes __proto__ for a key like any other', () => {
    expect(
      problems({ additionalProperties: false }, '__proto__: { polluted: 1 }'),
    ).toEqual(['/: the schema does not know the key __proto__']);
    expect({}).not.toHaveProperty('polluted');
  });

  it('counts multipleOf in decimals', () => {
    const steps = {
      properties: { a: { multipleOf: 0.1 }, b: { multipleOf: 1e-7 } },
    };
    expect(problems(steps, 'a: 0.3\nb: 0.0000003')).toEqual([]);
    expect(problems(steps, 'a: 10000000000.7')).toEqual([]);
    expect(problems(steps, 'a: 0.35')).toEqual(['/a: must be multiple of 0.1']);
  });

  it('matches patterns as Go does', () => {
    const patterns = {
      properties: {
        a: { pattern: '^\\p{L}+$' },
        b: { pattern: '\\Aabc\\z' },
      },
      patternProperties: { '\\Ax-': { type: 'integer' } },
      additionalProperties: false,
    };
    expect(problems(patterns, 'a: äb\nb: abc\nx-a: 1')).toEqual([]);
    expect(problems(patterns, 'b: abcd\nx-a: b')).toEqual([
      '/b: must match pattern "\\Aabc\\z"',
      '/x-a: must be integer',
    ]);
    expect(isPartial(patterns)).toBe(false);
  });

  it('leaves out a pattern JavaScript cannot match, and nothing else', () => {
    const patterns = {
      properties: {
        a: { type: 'string', pattern: '\\Qa.b\\E' },
        // A key of these names is no rule.
        pattern: { type: 'string' },
        format: { type: 'string' },
      },
      default: { pattern: '\\Qa\\E' },
    };
    expect(problems(patterns, 'a: x')).toEqual([]);
    expect(problems(patterns, 'a: 1\npattern: 1')).toEqual([
      '/a: must be string',
      '/pattern: must be string',
    ]);
    expect(isPartial(patterns)).toBe(true);
    expect(
      isPartial({ ...patterns, properties: { a: { type: 'string' } } }),
    ).toBe(false);
  });

  it.each<[string, object]>([
    ['not', { not: { pattern: '\\Qa\\E' } }],
    ['not by $ref', { not: { $ref: '#/$defs/quoted' } }],
    ['oneOf', { oneOf: [{ pattern: '\\Qa\\E' }, { pattern: '^b$' }] }],
    ['if', { if: { pattern: '\\Qa\\E' }, then: { const: 'a' } }],
  ])('reports no mismatch for a rule left out under %s', (_, rule) => {
    const schemaOf = {
      $defs: { quoted: { pattern: '\\Qa\\E' } },
      properties: { v: { ...rule, type: 'string' } },
    };
    expect(problems(schemaOf, 'v: b')).toEqual([]);
    expect(problems(schemaOf, 'v: 1')).toEqual(['/v: must be string']);
    expect(isPartial(schemaOf)).toBe(true);
  });

  it('reports no key as additional that a pattern left out may allow', () => {
    expect(
      problems(
        {
          patternProperties: { '\\Qa.b\\E': {} },
          additionalProperties: false,
        },
        'a.b: 1',
      ),
    ).toEqual([]);
  });

  // Checked against cluster-manager's validator, jsonschema v6.0.3.
  it.each([
    ['url', 'svc:80', false],
    ['byte', 'x', false],
    ['iso-time', 'x', false],
    ['email', 'a@localhost', true],
    ['uri', 'https://ä.example', true],
    ['regex', '(?i)a', true],
  ])('refuses nothing for the format %s', (format, value, partial) => {
    const formats = {
      $schema: 'http://json-schema.org/draft-07/schema#',
      properties: { a: { format } },
    };
    expect(problems(formats, `a: ${value}`)).toEqual([]);
    expect(isPartial(formats)).toBe(partial);
    // Later drafts check no format at all: nothing is left out.
    expect(isPartial({ ...formats, $schema: undefined })).toBe(false);
  });

  it("checks a referenced file by its own file's draft", () => {
    const old = 'http://json-schema.org/draft-07/schema#';
    const file = {
      definitions: { any: {} },
      properties: {
        ip: { format: 'ipv4' },
        ref: { $ref: '#/definitions/any', minimum: 5 },
      },
    };
    const refs = (of: object) => ({ refs: { 'f.json': of } });
    const values = 'ip: x\nref: 1';
    expect(
      problems({ $schema: old, $ref: 'f.json' }, values, refs(file)),
    ).toEqual([]);
    expect(
      problems({ $ref: 'f.json' }, values, refs({ $schema: old, ...file })),
    ).toEqual(['/ip: must match format "ipv4"']);
  });

  describe('$ref', () => {
    const refs = {
      'schemas/common.json': {
        $id: 'https://example.org/common.json',
        definitions: {
          port: { type: 'integer' },
          ports: { type: 'array', items: { $ref: '#/definitions/port' } },
          named: { $anchor: 'named', type: 'string' },
        },
      },
      'schemas/app.json': {
        properties: {
          ports: { $ref: 'common.json#/definitions/ports' },
          children: { type: 'array', items: { $ref: '#' } },
          name: { $ref: './common.json#named' },
          top: { $ref: '../values.schema.json#/$defs/flag' },
        },
      },
    };
    const root = {
      $id: 'https://example.org/values.schema.json',
      $defs: { flag: { type: 'boolean' } },
      properties: {
        app: { $ref: 'schemas/app.json' },
        flag: { $ref: 'https://example.org/values.schema.json#/$defs/flag' },
      },
    };

    it('resolves references between the chart files, each from its own place', () => {
      const relative = {
        $defs: root.$defs,
        properties: { app: root.properties.app },
      };
      const values = [
        'app:',
        '  ports: [80, http]',
        '  name: 1',
        '  top: 1',
        '  children: [{ ports: 1 }]',
      ].join('\n');
      expect(problems(relative, values, { refs })).toEqual([
        '/app/children/0/ports: must be array',
        '/app/name: must be string',
        '/app/ports/1: must be integer',
        '/app/top: must be boolean',
      ]);
    });

    it("resolves a reference to the document's own address", () => {
      expect(
        problems(
          { ...root, properties: { flag: root.properties.flag } },
          'flag: 1',
        ),
      ).toEqual(['/flag: must be boolean']);
    });

    it.each([
      'https://schemas.example.org/x.json',
      'file:///etc/passwd',
      '/schemas/missing.json',
      'missing.json',
    ])('reads nothing for %s, and gives no check', $ref => {
      const fetchSpy = jest.fn();
      const original = global.fetch;
      global.fetch = fetchSpy;
      try {
        const schemaOf = { properties: { a: { $ref } } };
        expect(compileValuesCheck({ schema: schemaOf, refs })).toBeUndefined();
        expect(bundleChartSchema(schemaOf, refs)).toMatchObject(schemaOf);
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        global.fetch = original;
      }
    });
  });
});
