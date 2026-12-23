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

import Ajv, { type ErrorObject, type Options } from 'ajv';
import Ajv2019 from 'ajv/dist/2019';
import Ajv2020 from 'ajv/dist/2020';
import Ajv04 from 'ajv-draft-04';
import addFormats from 'ajv-formats';

import type { ChartValuesSchema } from './appDeployments';

type Values = Record<string, unknown>;

/** A value the chart's schema refuses: where, and what the schema wants there. */
export type SchemaProblem = { path: string; message: string };

/** Checks the merged values of a chart version. */
export type ValuesCheck = (layers: {
  defaults: Values;
  secretValues: Values;
  values: Values;
}) => SchemaProblem[];

/** Where the chart's referenced files sit in the bundled schema. */
const FILES_KEY = 'x-chart-files';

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

  const isOld = isOldDraft(schema);

  const bundled = (document: unknown, file: string): unknown => {
    if (!isObject(document)) {
      return document;
    }
    // The document's own address, which its references may use: they are
    // rewritten to where it sits now. Its draft is the root's.
    const { $id, id, $schema: _draft, ...rest } = document;
    const own = $id ?? id;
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
      // Ajv checks a `type` beside a `$ref` whatever its options say.
      const ignoresType = isOld && typeof node.$ref === 'string';
      const entries = Object.entries(node).filter(
        ([key]) => !(ignoresType && key === 'type'),
      );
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
 * run it (a reference to nothing it has, a pattern JavaScript does not take).
 */
export function compileValuesCheck(
  answer: Pick<ChartValuesSchema, 'schema' | 'refs'>,
): ValuesCheck | undefined {
  try {
    const validate = ajvFor(answer.schema).compile(
      bundleChartSchema(answer.schema, answer.refs) as object | boolean,
    );
    return ({ defaults, secretValues, values }) => {
      const merged = layered(defaults, secretValues, values);
      if (validate(merged)) {
        return [];
      }
      return problemsOf(validate.errors ?? [], secretValues);
    };
  } catch {
    return undefined;
  }
}

/**
 * The validator of the schema's draft, with cluster-manager's rules: 2020-12
 * without a `$schema`; up to draft-07 formats are checked and what stands
 * beside a `$ref` is ignored, since 2019-09 neither. cluster-manager
 * compiled the schema already, so it is not checked against its meta-schema.
 */
function ajvFor(schema: unknown): Ajv {
  const draft = draftOf(schema);
  const isOld = isOldDraft(schema);
  const options: Options = {
    allErrors: true,
    strict: false,
    validateSchema: false,
    logger: false,
    // Go's patterns escape freely (`[a-z\-]`), which the `u` flag refuses.
    unicodeRegExp: false,
    validateFormats: isOld,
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
  return addFormats(ajv);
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
 * The layers merged as Helm merges them: mappings key by key, anything else
 * replaces, and a null removes the key. Without a prototype, so a schema's
 * property `constructor` is not found on every mapping.
 */
function layered(...layers: Values[]): Values {
  const merge = (into: Values, layer: Values) => {
    for (const [key, value] of Object.entries(layer)) {
      const current = into[key];
      if (value === null || value === undefined) {
        delete into[key];
      } else if (isObject(value) && isObject(current)) {
        merge(current, value);
      } else {
        into[key] = copied(value);
      }
    }
    return into;
  };
  // The first layer, the chart's defaults, keeps its nulls.
  const [first, ...rest] = layers;
  return rest.reduce(merge, copied(first) as Values);
}

function copied(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(copied);
  }
  if (!isObject(value)) {
    return value;
  }
  const copy: Values = Object.create(null);
  for (const [key, entry] of Object.entries(value)) {
    copy[key] = copied(entry);
  }
  return copy;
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
