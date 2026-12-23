/**
 * The check of a deployment's values against the chart's own
 * `values.schema.json`, as the person types: what cluster-manager's dry run
 * checks (`ValidateAppValues`), before it is asked. It only informs; the dry
 * run decides.
 *
 * The schema is the chart author's, so it is untrusted. A `$ref` resolves
 * inside the schema and the chart files cluster-manager sent with it, never
 * from a URL or a file: Ajv loads nothing, and a reference left over makes
 * the schema one the portal cannot check.
 */

import { type CodeKeywordDefinition, type ErrorObject, str } from 'ajv';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { RE2JS } from 're2js';

import type { ChartValuesSchema } from './appDeployments';
import { bundleChartSchema, isObject, mapSchemas } from './chartSchema';
import { CHECKED_FORMATS, checkableSchema } from './checkableSchema';
import { expandedSize, MAX_VALUES_SIZE } from './expandedSize';

type Values = Record<string, unknown>;

/** A value the chart's schema refuses: where, and what the schema wants there. */
export type SchemaProblem = { path: string; message: string };

type Layers = { defaults: Values; secretValues: Values; values: Values };

/** The check of a chart version's values. */
export type ValuesCheck = {
  /**
   * The merged values' problems; `undefined` where the check failed, or the
   * values' aliases make them too large for it.
   */
  problemsOf: (layers: Layers) => SchemaProblem[] | undefined;
  /** Some of the schema's rules are left out: only the review checks them. */
  isPartial: boolean;
};

/**
 * The check of a chart version's schema; `undefined` where the portal cannot
 * run it (a reference to nothing it has, or too many of them). Neither compiling nor checking
 * throws: the check only informs, and must not take the page with it.
 */
export function compileValuesCheck(
  answer: Pick<ChartValuesSchema, 'schema' | 'refs'>,
): ValuesCheck | undefined {
  try {
    const { schema, isPartial } = checkableSchema(
      bundleChartSchema(answer.schema, answer.refs),
    );
    const validate = createAjv().compile(schema as object | boolean);
    const declared = declaredKeys(schema);
    return {
      isPartial,
      problemsOf: layers => {
        const { defaults, secretValues, values } = layers;
        try {
          if (
            expandedSize([defaults, secretValues, values]) > MAX_VALUES_SIZE
          ) {
            return undefined;
          }
          return validate(merged(merged(defaults, secretValues), values))
            ? []
            : problemsOf(validate.errors ?? [], layers, declared);
        } catch {
          return undefined;
        }
      },
    };
  } catch {
    return undefined;
  }
}

/**
 * The validator, with cluster-manager's rules, of a schema already written as
 * 2020-12 (`bundleChartSchema`) with only rules checked here
 * (`checkableSchema`). cluster-manager compiled the schema already, so it is
 * not checked against its meta-schema.
 */
function createAjv(): Ajv2020 {
  // Go's own syntax, and as there no pattern takes more than linear time:
  // JavaScript's engine would let a chart's `^(a+)*$` freeze the page.
  const regExp = (pattern: string) => RE2JS.compile(pattern);
  regExp.code = 'RE2JS.compile';
  const ajv = new Ajv2020({
    allErrors: true,
    strict: false,
    validateSchema: false,
    logger: false,
    // No `constructor` and `toString` on every mapping.
    ownProperties: true,
    code: { regExp },
  });
  ajv.removeKeyword('multipleOf');
  ajv.addKeyword({
    keyword: 'multipleOf',
    type: 'number',
    schemaType: 'number',
    validate: (factor: number, value: number) => isMultipleOf(value, factor),
    error: {
      message: ({ schemaCode }) => str`must be multiple of ${schemaCode}`,
    },
  });
  for (const keyword of ['anyOf', 'oneOf']) {
    reportAsOne(ajv, keyword);
  }
  ajv.addFormat('regex', isGoPattern);
  addFormats(ajv, [...CHECKED_FORMATS]);
  return ajv;
}

/**
 * Has a keyword of alternatives report itself alone: the errors of each
 * alternative, beside it, read as if all of them had to be met.
 */
function reportAsOne(ajv: Ajv2020, keyword: string) {
  const definition = ajv.getKeyword(keyword) as CodeKeywordDefinition;
  ajv.removeKeyword(keyword);
  ajv.addKeyword({
    ...definition,
    code: (cxt, ruleType) => {
      const report = cxt.error.bind(cxt);
      cxt.error = () => {
        cxt.reset();
        report();
      };
      definition.code(cxt, ruleType);
    },
  });
}

/**
 * A layer merged over the values below as Helm merges it: mappings key by
 * key, anything else replaces, and a null removes the key. Neither is
 * changed, and no key, `__proto__` included, is more than a key.
 */
function merged(below: Values, layer: Values): Values {
  const result = new Map(Object.entries(below));
  for (const [key, value] of Object.entries(layer)) {
    const current = result.get(key);
    if (value === null || value === undefined) {
      result.delete(key);
    } else {
      result.set(
        key,
        isObject(value) && isObject(current) ? merged(current, value) : value,
      );
    }
  }
  return Object.fromEntries(result);
}

/**
 * Whether a number is a multiple of another as written in decimals, exactly
 * as cluster-manager's validator counts: 0.3 is one of 0.1.
 */
function isMultipleOf(value: number, factor: number): boolean {
  const [a, b] = [decimalOf(value), decimalOf(factor)];
  const exponent = Math.min(a.exponent, b.exponent);
  const scaled = ({ digits, exponent: own }: typeof a) =>
    digits * 10n ** BigInt(own - exponent);
  return b.digits !== 0n && scaled(a) % scaled(b) === 0n;
}

function decimalOf(value: number): { digits: bigint; exponent: number } {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return {
    digits: BigInt(whole + fraction),
    exponent: Number(exponent) - fraction.length,
  };
}

/**
 * Ajv's errors, one per place and reason. A value that comes from the secret
 * values is never shown, and neither is a key that only they set: a chart may
 * take tokens as keys. A path ends before one.
 */
function problemsOf(
  errors: ErrorObject[],
  layers: Layers,
  declared: Set<string>,
): SchemaProblem[] {
  const problems = new Map<string, SchemaProblem>();
  for (const error of errors) {
    // It only sums up the errors of its branch, listed beside it.
    if (error.keyword !== 'if' || errors.length === 1) {
      const keys = keysOf(error.instancePath);
      const path = shownPath(keys, layers, declared);
      const message =
        keyMessageOf(error, keys, layers) ??
        (isSecret(keys, layers)
          ? 'a secret value does not match the schema (not shown)'
          : messageOf(error));
      problems.set(`${path} ${message}`, { path, message });
    }
  }
  return [...problems.values()].sort((a, b) => a.path.localeCompare(b.path));
}

function keyMessageOf(
  { keyword, params }: ErrorObject,
  keys: string[],
  layers: Layers,
): string | undefined {
  switch (keyword) {
    case 'additionalProperties':
    case 'unevaluatedProperties': {
      const key = params.additionalProperty ?? params.unevaluatedProperty;
      return isSetOpenly([...keys, key], layers)
        ? `the schema does not know the key ${key}`
        : 'the schema does not know a key of the secret values (not shown)';
    }
    // The schema's own names.
    case 'required':
    case 'dependencies':
    case 'dependentRequired':
      return `the key ${params.missingProperty} is missing`;
    default:
      return undefined;
  }
}

function messageOf({ keyword, message, params }: ErrorObject): string {
  switch (keyword) {
    case 'enum':
      return `must be one of ${params.allowedValues.map((v: unknown) => JSON.stringify(v)).join(', ')}`;
    case 'const':
      return `must be ${JSON.stringify(params.allowedValue)}`;
    case 'anyOf':
      return 'matches none of the alternatives the schema allows';
    case 'oneOf':
      return params.passingSchemas
        ? 'matches more than one of the alternatives of which the schema allows one'
        : 'matches none of the alternatives the schema allows';
    default:
      return message ?? `does not match ${keyword}`;
  }
}

/** The keys of a JSON pointer. */
function keysOf(pointer: string): string[] {
  return pointer
    .split('/')
    .slice(1)
    .map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/**
 * Whether the merged value at a path holds anything of the secret values.
 * Values wins: what it sets there instead is not secret. A mapping both set
 * is secret, since either may be what the schema refuses.
 */
function isSecret(keys: string[], { secretValues, values }: Layers): boolean {
  let secret: unknown = secretValues;
  let above: unknown = values;
  for (const key of keys) {
    // A path into a list or a scalar of the secret values: all of it is.
    secret = isObject(secret) ? ownValue(secret, key) : secret;
    above = ownValue(above, key);
    const isReplaced =
      above !== undefined && !(isObject(above) && isObject(secret));
    if (isReplaced || secret === undefined || secret === null) {
      return false;
    }
  }
  return keys.length > 0;
}

/** Whether Values or the defaults set a path, so that its keys may be shown. */
function isSetOpenly(keys: string[], { defaults, values }: Layers): boolean {
  return [defaults, values].some(
    layer => keys.reduce<unknown>(entryOf, layer) !== undefined,
  );
}

/**
 * A path as a JSON pointer, up to the first key that only the secret values
 * have: neither Values nor the defaults set it, nor does the schema name it.
 */
function shownPath(
  keys: string[],
  layers: Layers,
  declared: Set<string>,
): string {
  const hidden = keys.findIndex((key, index) => {
    const parent = keys
      .slice(0, index)
      .reduce<unknown>(entryOf, layers.secretValues);
    return !(
      Array.isArray(parent) ||
      declared.has(key) ||
      isSetOpenly(keys.slice(0, index + 1), layers)
    );
  });
  const shown = (hidden < 0 ? keys : keys.slice(0, hidden)).map(
    key => `/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`,
  );
  return `${shown.join('')}${hidden < 0 ? '' : '/…'}` || '/';
}

/** The keys a schema names itself, in any of its `properties`. */
function declaredKeys(schema: unknown): Set<string> {
  const keys = new Set<string>();
  mapSchemas(schema, node => {
    if (isObject(node.properties)) {
      Object.keys(node.properties).forEach(key => keys.add(key));
    }
    return node;
  });
  return keys;
}

/** An entry of a mapping or a list. */
function entryOf(value: unknown, key: string): unknown {
  return typeof value === 'object' &&
    value !== null &&
    Object.hasOwn(value, key)
    ? (value as Values)[key]
    : undefined;
}

function ownValue(value: unknown, key: string): unknown {
  return isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
}

function isGoPattern(text: string): boolean {
  try {
    RE2JS.compile(text);
    return true;
  } catch {
    return false;
  }
}
