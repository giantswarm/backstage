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

import { type ErrorObject, str } from 'ajv';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { RE2JS } from 're2js';

import type { ChartValuesSchema } from './appDeployments';
import { bundleChartSchema, isObject } from './chartSchema';
import { CHECKED_FORMATS, checkableSchema } from './checkableSchema';

type Values = Record<string, unknown>;

/** A value the chart's schema refuses: where, and what the schema wants there. */
export type SchemaProblem = { path: string; message: string };

/** The check of a chart version's values. */
export type ValuesCheck = {
  /** The merged values' problems; `undefined` where the check failed. */
  problemsOf: (layers: {
    defaults: Values;
    secretValues: Values;
    values: Values;
  }) => SchemaProblem[] | undefined;
  /** Some of the schema's rules are left out: only the review checks them. */
  isPartial: boolean;
};

/**
 * The check of a chart version's schema; `undefined` where the portal cannot
 * run it (a reference to nothing it has). Neither compiling nor checking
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
    return {
      isPartial,
      problemsOf: ({ defaults, secretValues, values }) => {
        try {
          return validate(merged(merged(defaults, secretValues), values))
            ? []
            : problemsOf(validate.errors ?? [], { secretValues, values });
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
  ajv.addFormat('regex', isGoPattern);
  addFormats(ajv, [...CHECKED_FORMATS]);
  return ajv;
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
 * values is named by its path alone; a key the schema does not know, or
 * misses, is named wherever it stands, as that shows no value.
 */
function problemsOf(
  errors: ErrorObject[],
  layers: { secretValues: Values; values: Values },
): SchemaProblem[] {
  const problems = new Map<string, SchemaProblem>();
  for (const error of errors) {
    // These only sum up the errors of their branches, listed beside them.
    const isSummary =
      error.keyword === 'if' ||
      error.keyword === 'anyOf' ||
      (error.keyword === 'oneOf' && error.params.passingSchemas === null);
    if (!isSummary || errors.length === 1) {
      const path = error.instancePath || '/';
      const message =
        keyMessageOf(error) ??
        (isSecret(error.instancePath, layers)
          ? 'a secret value does not match the schema (not shown)'
          : messageOf(error));
      problems.set(`${path} ${message}`, { path, message });
    }
  }
  return [...problems.values()].sort((a, b) => a.path.localeCompare(b.path));
}

function keyMessageOf({ keyword, params }: ErrorObject): string | undefined {
  switch (keyword) {
    case 'additionalProperties':
      return `the schema does not know the key ${params.additionalProperty}`;
    case 'unevaluatedProperties':
      return `the schema does not know the key ${params.unevaluatedProperty}`;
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
    default:
      return message ?? `does not match ${keyword}`;
  }
}

/**
 * Whether the merged value at a JSON pointer holds anything of the secret
 * values. Values wins: what it sets there instead is not secret. A mapping
 * both set is secret, since either may be what the schema refuses.
 */
function isSecret(
  pointer: string,
  layers: { secretValues: Values; values: Values },
): boolean {
  if (!pointer) {
    return false;
  }
  let secret: unknown = layers.secretValues;
  let above: unknown = layers.values;
  for (const part of pointer.slice(1).split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    // A path into a list or a scalar of the secret values: all of it is.
    secret = isObject(secret) ? ownValue(secret, key) : secret;
    above = ownValue(above, key);
    const isReplaced =
      above !== undefined && !(isObject(above) && isObject(secret));
    if (isReplaced || secret === undefined || secret === null) {
      return false;
    }
  }
  return true;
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
