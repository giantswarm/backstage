import { bundleChartSchema, completionSchema } from './chartSchema';
import { loadHelmYaml } from './helmYaml';
import { compileValuesCheck } from './valuesSchema';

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

  describe('with secret values beside Values', () => {
    const auth = {
      properties: {
        auth: {
          additionalProperties: false,
          required: ['password'],
          maxProperties: 2,
          properties: {
            password: { type: 'string' },
            user: { type: 'string' },
            hosts: { items: { type: 'string' } },
          },
        },
      },
    };
    const hidden = 'a secret value does not match the schema (not shown)';

    it.each([
      [
        'an unknown key of the secret values, not named',
        'auth: {password: x, hunter2: admin}',
        '',
        [
          '/auth: the schema does not know a key of the secret values (not shown)',
        ],
      ],
      [
        'an unknown key under Values',
        'auth: {password: x}',
        'auth: {usr: admin}',
        ['/auth: the schema does not know the key usr'],
      ],
      [
        'a missing key',
        'auth: {user: x}',
        '',
        ['/auth: the key password is missing'],
      ],
      [
        'a value under Values, in a mapping of both',
        'auth: {password: x}',
        'auth: {user: 90210}',
        ['/auth/user: must be string'],
      ],
      [
        'a secret value that Values overrides',
        'auth: {password: x}',
        'auth: {password: 90210}',
        ['/auth/password: must be string'],
      ],
      [
        'a secret value',
        'auth: {password: 90210}',
        'auth: {user: a}',
        [`/auth/password: ${hidden}`],
      ],
      [
        'an entry of a secret list',
        'auth: {password: x, hosts: [90210]}',
        '',
        [`/auth/hosts/0: ${hidden}`],
      ],
      [
        'a mapping of both, where either may be wrong',
        'auth: {password: x, user: a}',
        'auth: {hosts: []}',
        [`/auth: ${hidden}`],
      ],
    ])('attributes %s', (_, secretValues, values, expected) => {
      expect(problems(auth, values, { secretValues })).toEqual(expected);
    });
  });

  it('ends a path before a key that only the secret values have', () => {
    const tokens = {
      properties: {
        tokens: {
          additionalProperties: {
            type: 'object',
            properties: { user: { type: 'string' } },
            additionalProperties: { type: 'string' },
          },
        },
      },
    };
    const secretValues = 'tokens: {hunter2: {user: 1}, open: {user: 2, x: 3}}';
    const lines = problems(tokens, 'tokens: {open: {x: a}}', { secretValues });
    expect(lines).toEqual([
      '/tokens/…: a secret value does not match the schema (not shown)',
      '/tokens/open/user: a secret value does not match the schema (not shown)',
    ]);
    // Set in the defaults as well, the key is no secret.
    expect(
      problems(tokens, '', {
        secretValues: 'tokens: {a: {user: 1}}',
        defaults: 'tokens: {a: {}}',
      }),
    ).toEqual([
      '/tokens/a/user: a secret value does not match the schema (not shown)',
    ]);
  });

  it('sums up alternatives in one line, beside the other problems', () => {
    const text = { type: 'string' };
    const port = {
      properties: { port: { type: 'integer' } },
      required: ['port'],
    };
    const root = {
      $defs: { port },
      properties: {
        any: { anyOf: [text, { $ref: '#/$defs/port' }], maxProperties: 1 },
        one: { oneOf: [text, port] },
        both: { oneOf: [text, { minLength: 1 }] },
      },
    };
    expect(problems(root, 'any: {a: 1, b: 2}\none: 1.5\nboth: a')).toEqual([
      '/any: matches none of the alternatives the schema allows',
      '/any: must NOT have more than 1 properties',
      '/both: matches more than one of the alternatives of which the schema allows one',
    ]);
    expect(problems(root, 'one: {port: a}')).toEqual([
      '/one: matches none of the alternatives the schema allows',
    ]);
  });

  describe('where a chart nests what doubles with each level', () => {
    const levels = (count: number, level: (n: number) => string) =>
      Array.from({ length: count }, (_, n) => level(n + 1)).join('\n');
    const aliases = (count: number) =>
      `a0: &a0 [x]\n${levels(count, n => `a${n}: &a${n} [*a${n - 1}, *a${n - 1}]`)}`;
    const nested = (count: number, name = (n: number) => `#/$defs/l${n}`) => ({
      $defs: Object.fromEntries([
        ['l0', { $anchor: 'l0', type: 'object' }],
        ...Array.from({ length: count }, (_, n) => [
          `l${n + 1}`,
          {
            $anchor: `l${n + 1}`,
            allOf: [{ $ref: name(n) }, { $ref: name(n) }],
          },
        ]),
      ]),
      properties: { a: { type: 'integer' } },
      $ref: name(count),
    });
    const recursive = {
      $defs: { list: { items: { $ref: '#/$defs/list' } } },
      additionalProperties: { $ref: '#/$defs/list' },
    };

    it.each(['defaults', 'secretValues'])('checks no %s of aliases', layer => {
      expect(problems(recursive, '', { [layer]: aliases(40) })).toBeUndefined();
      expect(problems(recursive, '', { [layer]: aliases(8) })).toEqual([]);
    });

    it('checks no schema of references, and completes no keys from it', () => {
      const byName = nested(40, n => `#l${n}`);
      for (const root of [nested(40), byName]) {
        expect(compileValuesCheck({ schema: root })).toBeUndefined();
        expect(() => completionSchema(root)).toThrow();
      }
      expect(problems(nested(8), 'a: x')).toEqual(['/a: must be integer']);
    });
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

  it.each([
    ['^\\pL+$', 'ä', true],
    ['^[[:alpha:]]+$', 'a1', false],
    ['^\\Qa.b\\E$', 'axb', false],
    ['^(?-s).$', 'a', true],
    ['(?i)^AbC$', 'aBc', true],
    ['^\\s$', '\u00a0', false],
    ['^[a-z\\-]+$', 'b-c', true],
  ])("reads the pattern %s in Go's syntax", (pattern, value, matches) => {
    const check = compileValuesCheck({
      schema: { properties: { a: { pattern } } },
    });
    const found = check?.problemsOf({
      defaults: {},
      secretValues: {},
      values: { a: value },
    });
    expect(found).toHaveLength(matches ? 0 : 1);
    expect(check?.isPartial).toBe(false);
  });

  it('matches a pattern of nested repeats in linear time', () => {
    // JavaScript's own engine takes 15 seconds for 32 letters.
    const started = performance.now();
    expect(
      problems(
        { properties: { a: { pattern: '^([a-z0-9]+)*$' } } },
        `a: ${'a'.repeat(20_000)}_`,
      ),
    ).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('leaves out a format it cannot check, and nothing else', () => {
    const formats = {
      $schema: 'http://json-schema.org/draft-07/schema#',
      properties: {
        a: { type: 'string', format: 'email' },
        // Keys of these names are no rules.
        pattern: { type: 'string' },
        format: { type: 'string' },
      },
      default: { format: 'email' },
    };
    expect(problems(formats, 'a: x')).toEqual([]);
    expect(problems(formats, 'a: 1\nformat: 1')).toEqual([
      '/a: must be string',
      '/format: must be string',
    ]);
    expect(isPartial(formats)).toBe(true);
    expect(isPartial({ ...formats, properties: {} })).toBe(false);
  });

  it.each<[string, object]>([
    ['not', { not: { format: 'email' } }],
    ['not by $ref', { not: { $ref: '#/definitions/mail' } }],
    ['oneOf', { oneOf: [{ format: 'email' }, { pattern: '^b$' }] }],
    ['if', { if: { format: 'email' }, then: { const: 'a' } }],
  ])('reports no mismatch for a rule left out under %s', (_, rule) => {
    const schemaOf = {
      $schema: 'http://json-schema.org/draft-07/schema#',
      definitions: { mail: { format: 'email' } },
      properties: { v: { ...rule, type: 'string' } },
    };
    expect(problems(schemaOf, 'v: b')).toEqual([]);
    expect(problems(schemaOf, 'v: 1')).toEqual(['/v: must be string']);
    expect(isPartial(schemaOf)).toBe(true);
  });

  it('leaves a value that looks like a schema alone', () => {
    const data = {
      properties: { a: { enum: [{ format: 'email', $ref: 'x' }] } },
    };
    expect(problems(data, 'a: { format: email, $ref: x }')).toEqual([]);
  });

  // Checked against cluster-manager's validator, jsonschema v6.0.3.
  it.each([
    ['url', 'svc:80', false],
    ['byte', 'x', false],
    ['iso-time', 'x', false],
    ['email', 'a@localhost', true],
    ['uri', 'https://ä.example', true],
    ['regex', '(?i)a', false],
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

  // What cluster-manager's validator answers, from its own run.
  describe('reads a keyword only from the draft on that brought it', () => {
    const drafts: [number, string][] = [
      [4, 'http://json-schema.org/draft-04/schema#'],
      [6, 'http://json-schema.org/draft-06/schema#'],
      [7, 'http://json-schema.org/draft-07/schema#'],
      [2019, 'https://json-schema.org/draft/2019-09/schema'],
      [2020, 'https://json-schema.org/draft/2020-12/schema'],
    ];
    const integer = { type: 'integer' };

    it.each<[number, string, object, string]>([
      [6, 'const', { const: 'x' }, 'y'],
      [6, 'contains', { contains: integer }, '[a]'],
      [6, 'propertyNames', { propertyNames: { maxLength: 1 } }, '{ab: 1}'],
      [7, 'if and then', { if: true, then: integer }, 'y'],
      [7, 'if and else', { if: false, else: integer }, 'y'],
      [2019, 'minContains', { contains: integer, minContains: 2 }, '[1]'],
      [2019, 'maxContains', { contains: integer, maxContains: 1 }, '[1, 2]'],
      [
        2019,
        'dependentRequired',
        { dependentRequired: { b: ['c'] } },
        '{b: 1}',
      ],
      [
        2019,
        'dependentSchemas',
        { dependentSchemas: { b: { required: ['c'] } } },
        '{b: 1}',
      ],
      [
        2019,
        'unevaluatedProperties',
        { unevaluatedProperties: false },
        '{b: 1}',
      ],
      [2020, 'prefixItems', { prefixItems: [integer] }, '[a]'],
    ])('%s: %s', (since, _, rule, value) => {
      const refused = drafts.filter(
        ([, $schema]) =>
          problems({ $schema, properties: { a: rule } }, `a: ${value}`)!
            .length > 0,
      );
      expect(refused.map(([draft]) => draft)).toEqual(
        drafts.map(([draft]) => draft).filter(draft => draft >= since),
      );
    });

    it.each<[string, object, string]>([
      ['dependencies', { dependencies: { b: ['c'] } }, '{b: 1}'],
      ['a boolean limit', { minimum: 1, exclusiveMinimum: true }, '1'],
      ['a number as limit', { exclusiveMaximum: 1 }, '1'],
    ])('in every draft: %s', (_, rule, value) => {
      for (const [, $schema] of drafts) {
        expect(
          problems({ $schema, properties: { a: rule } }, `a: ${value}`),
        ).toHaveLength(1);
      }
    });

    it.each([4, 6, 7, 2019])('a list of items as a tuple in %s', version => {
      const root = {
        $schema: drafts.find(([draft]) => draft === version)![1],
        properties: { a: { items: [integer], additionalItems: false } },
      };
      expect(problems(root, 'a: [1]')).toEqual([]);
      expect(problems(root, 'a: [x]')).toEqual(['/a/0: must be integer']);
      expect(problems(root, 'a: [1, 2]')).toHaveLength(1);
    });

    it('no draft has the keywords of Ajv alone', () => {
      const rule = {
        properties: { a: { type: 'string', nullable: true, $async: true } },
        discriminator: { propertyName: 'a' },
        $async: true,
      };
      for (const [, $schema] of drafts) {
        expect(
          problems({ $schema, ...rule }, '', { defaults: 'a: null' }),
        ).toEqual(['/a: must be string']);
      }
    });

    it('checks const, and nothing else, beside a $ref up to draft-07', () => {
      const rule = { $ref: '#/definitions/any', const: 'x', maxLength: 0 };
      const beside = ($schema: string) =>
        problems(
          { $schema, definitions: { any: {} }, properties: { a: rule } },
          'a: y',
        );
      expect(beside(drafts[0][1])).toEqual([]);
      expect(beside(drafts[2][1])).toEqual(['/a: must be "x"']);
    });
  });

  it('checks a tuple beside other rules for a list, inside a not', () => {
    const list = { contains: { type: 'integer' }, prefixItems: [{ const: 1 }] };
    expect(problems({ properties: { a: { not: list } } }, 'a: []')).toEqual([]);
    expect(
      problems({ properties: { a: { not: list } } }, 'a: [1]'),
    ).toHaveLength(1);
  });

  it.each<[string, object]>([
    ['unevaluatedItems', { unevaluatedItems: false }],
    ['a $dynamicRef', { $dynamicRef: '#/$defs/none' }],
    [
      'unevaluatedProperties inside a not',
      { not: { unevaluatedProperties: false } },
    ],
  ])('leaves %s to the review', (_, rule) => {
    const root = {
      $defs: { none: false },
      properties: { a: rule, b: { type: 'integer' } },
    };
    expect(problems(root, 'a: [1]\nb: x')).toEqual(['/b: must be integer']);
    expect(isPartial(root)).toBe(true);
  });

  it('gives the editors a schema without patterns, whose keys still complete', () => {
    const slow = '^([a-z0-9]+)*$';
    const root = {
      properties: {
        pattern: { type: 'string', pattern: slow, description: 'A key' },
        a: {
          oneOf: [{ format: 'regex' }, { patternProperties: { [slow]: {} } }],
        },
        b: { $ref: 'f.json' },
      },
    };
    const completions = completionSchema(root, {
      'f.json': { items: { pattern: slow } },
    });
    expect(JSON.stringify(completions)).not.toContain(slow);
    expect(JSON.stringify(completions)).not.toContain('regex');
    expect(completions).toMatchObject({
      properties: {
        pattern: { type: 'string', description: 'A key' },
        a: { oneOf: [{}, {}] },
      },
    });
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
    ).toEqual(['/ref: must be >= 5']);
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
        expect(() => bundleChartSchema(schemaOf, refs)).toThrow();
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        global.fetch = original;
      }
    });
  });
});
