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

import Ajv, { type ErrorObject, type Options, str } from 'ajv';
import Ajv2019 from 'ajv/dist/2019';
import Ajv2020 from 'ajv/dist/2020';
import Ajv04 from 'ajv-draft-04';
import addFormats from 'ajv-formats';

import type { ChartValuesSchema } from './appDeployments';
import { CHECKED_FORMATS, checkableSchema } from './checkableSchema';
import { goRegExp } from './goRegExp';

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

/** Where the chart's referenced files sit in the bundled schema. */
const FILES_KEY = 'x-chart-files';

/** What a reference may point into beside a `$ref`. */
const KEPT_WITH_REF = new Set(['$ref', '$defs', 'definitions']);

/** A chart file as a URL, for relative references only: nothing reads it. */
const CHART_BASE = 'chart://archive/';

/**
 * The schema and the chart files it references as one document: a relative
 * `$ref` to a file cluster-manager sent becomes a reference inside the
 * document. Any other reference stays as it is, and resolves to nothing.
 */
export function bundleChartSchema(
  schema: unknown,
  refs: Record<string, unknown> = {},
): unknown {
  const names = Object.keys(refs);
  const pointers = new Map([
    [`${CHART_BASE}values.schema.json`, '#'],
    ...names.map((name, index): [string, string] => [
      new URL(encodeURI(name), CHART_BASE).href,
      `#/${FILES_KEY}/${index}`,
    ]),
  ]);

  const isRootOld = isOldDraft(schema);

  const bundled = (document: unknown, file: string): unknown => {
    if (!isObject(document)) {
      return document;
    }
    // The document's own address, which its references may use: they are
    // rewritten to where it sits now. Its draft is the root's.
    const { $id, id, $schema: _draft, ...rest } = document;
    const own = $id ?? id;
    const isOld = isOldDraft(document);
    const fileUrl = new URL(encodeURI(file), CHART_BASE).href;
    const base = (typeof own === 'string' && resolved(own, fileUrl)) || fileUrl;
    const here = pointers.get(fileUrl) ?? '#';

    const pointerOf = (ref: string): string | undefined => {
      const target = resolved(ref, base);
      if (!target) {
        return undefined;
      }
      const [address, fragment = ''] = target.split('#');
      const pointer =
        address === base.split('#')[0] ? here : pointers.get(address);
      if (pointer === undefined) {
        return undefined;
      }
      // An anchor's name holds in the whole document.
      return fragment && !fragment.startsWith('/')
        ? `#${fragment}`
        : `${pointer}${fragment}`;
    };
    const rewrite = (node: unknown): unknown => {
      if (Array.isArray(node)) {
        return node.map(rewrite);
      }
      if (!isObject(node)) {
        return node;
      }
      // Up to draft-07 what stands beside a `$ref` is ignored. Ajv's option
      // for it holds for the root's draft, and never for a `type`.
      const isIgnored = (key: string) =>
        isOld &&
        typeof node.$ref === 'string' &&
        (key === 'type' || (!isRootOld && !KEPT_WITH_REF.has(key)));
      const entries = Object.entries(node).filter(([key]) => !isIgnored(key));
      return Object.fromEntries(
        entries.map(([key, value]) => [
          key,
          key === '$ref' && typeof value === 'string'
            ? (pointerOf(value) ?? value)
            : rewrite(value),
        ]),
      );
    };
    return rewrite(rest);
  };

  const root = bundled(schema, 'values.schema.json');
  return names.length > 0 && isObject(root)
    ? {
        ...root,
        [FILES_KEY]: Object.fromEntries(
          names.map((name, index) => [index, bundled(refs[name], name)]),
        ),
      }
    : root;
}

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
      {
        root: isOldDraft(answer.schema),
        files: Object.values(answer.refs ?? {}).map(isOldDraft),
      },
      FILES_KEY,
    );
    const validate = ajvFor(answer.schema).compile(schema as object | boolean);
    return {
      isPartial,
      problemsOf: ({ defaults, secretValues, values }) => {
        try {
          return validate(merged(merged(defaults, secretValues), values))
            ? []
            : problemsOf(validate.errors ?? [], secretValues);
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
 * The validator of the schema's draft, with cluster-manager's rules: 2020-12
 * without a `$schema`; up to draft-07 what stands beside a `$ref` is
 * ignored. `checkableSchema` leaves only formats that are checked.
 * cluster-manager compiled the schema already, so it is not checked against
 * its meta-schema.
 */
function ajvFor(schema: unknown): Ajv {
  const draft = draftOf(schema);
  const isOld = isOldDraft(schema);
  // Reached for patterns `checkableSchema` left in only.
  const regExp = (pattern: string) => goRegExp(pattern) ?? new RegExp(pattern);
  regExp.code = 'goRegExp';
  const options: Options = {
    allErrors: true,
    strict: false,
    validateSchema: false,
    logger: false,
    // No `constructor` and `toString` on every mapping.
    ownProperties: true,
    code: { regExp },
    ignoreKeywordsWithRef: isOld,
  };
  let ajv: Ajv;
  if (draft.includes('draft-04')) {
    ajv = new Ajv04(options);
  } else if (isOld) {
    ajv = new Ajv(options);
  } else if (draft.includes('2019-09')) {
    ajv = new Ajv2019(options);
  } else {
    ajv = new Ajv2020(options);
  }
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
  return addFormats(ajv, [...CHECKED_FORMATS]);
}

function draftOf(schema: unknown): string {
  return isObject(schema) && typeof schema.$schema === 'string'
    ? schema.$schema
    : '';
}

/** Up to draft-07. */
function isOldDraft(schema: unknown): boolean {
  return /draft-0[467]/.test(draftOf(schema));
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
 * Ajv's errors, one per place and reason. A value the secret values set is
 * named by its path alone, as cluster-manager names it.
 */
function problemsOf(
  errors: ErrorObject[],
  secretValues: Values,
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
      const message = isInLayer(secretValues, error.instancePath)
        ? 'a secret value does not match the schema (not shown)'
        : messageOf(error);
      problems.set(`${path} ${message}`, { path, message });
    }
  }
  return [...problems.values()].sort((a, b) => a.path.localeCompare(b.path));
}

function messageOf({ keyword, message, params }: ErrorObject): string {
  switch (keyword) {
    case 'additionalProperties':
      return `the schema does not know the key ${params.additionalProperty}`;
    case 'unevaluatedProperties':
      return `the schema does not know the key ${params.unevaluatedProperty}`;
    case 'required':
      return `the key ${params.missingProperty} is missing`;
    case 'enum':
      return `must be one of ${params.allowedValues.map((v: unknown) => JSON.stringify(v)).join(', ')}`;
    case 'const':
      return `must be ${JSON.stringify(params.allowedValue)}`;
    default:
      return message ?? `does not match ${keyword}`;
  }
}

/** Whether a layer sets the value at a JSON pointer, or a value it leads into. */
function isInLayer(layer: Values, pointer: string): boolean {
  if (!pointer) {
    return false;
  }
  let current: unknown = layer;
  for (const part of pointer.slice(1).split('/')) {
    if (!isObject(current)) {
      return current !== null && current !== undefined;
    }
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!Object.hasOwn(current, key)) {
      return false;
    }
    current = current[key];
  }
  return true;
}

function resolved(ref: string, base: string): string | undefined {
  try {
    return new URL(ref, base).href;
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Values {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
