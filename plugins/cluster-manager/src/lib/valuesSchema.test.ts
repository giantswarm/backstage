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
  return compileValuesCheck({ schema, refs })?.({
    defaults: yaml(defaults),
    secretValues: yaml(secretValues),
    values: yaml(values),
  }).map(({ path, message }) => `${path}: ${message}`);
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
        mail: { type: 'string', format: 'email' },
        ref: { $ref: '#/definitions/any', type: 'string' },
      },
    });
    const values = 'mail: nobody\nref: 1';
    expect(
      problems(of('http://json-schema.org/draft-07/schema#'), values),
    ).toEqual(['/mail: must match format "email"']);
    expect(
      problems(of('https://json-schema.org/draft/2020-12/schema'), values),
    ).toEqual(['/ref: must be string']);
  });

  it('takes a pattern that escapes as Go allows', () => {
    const pattern = { properties: { a: { pattern: '^[a-z\\-]+$' } } };
    expect(problems(pattern, 'a: b-c')).toEqual([]);
  });

  it('gives no check for a schema JavaScript cannot run', () => {
    expect(
      compileValuesCheck({
        schema: { properties: { a: { pattern: '(?i)^a$' } } },
      }),
    ).toBeUndefined();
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
