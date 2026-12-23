import {
  defineScalarTag,
  floatYaml11Tag,
  intYaml11Tag,
  load,
  NOT_RESOLVED,
  timestampTag,
  YAML11_SCHEMA,
  YAMLException,
} from 'js-yaml';

/** A number as Go's YAML reader writes one, underscores removed. */
const GO_FLOAT = /^[-+]?(\.\d+|\d+(\.\d*)?)([eE][-+]?\d+)?$/;

/**
 * YAML 1.1 as Helm and cluster-manager read values (go-yaml), where js-yaml's
 * YAML 1.1 differs: a date stays the text written, `1:30` is text and no
 * base 60 number, and `1e3`, `08` and `0o17` are numbers. Without these the
 * check against a chart's schema reports a type Helm does not see.
 */
const HELM_YAML_SCHEMA = YAML11_SCHEMA.withTags(
  defineScalarTag(intYaml11Tag.tagName, {
    ...intYaml11Tag,
    resolve: (source, isExplicit, tagName) => {
      if (source.includes(':')) {
        return NOT_RESOLVED;
      }
      const octal = /^([-+]?)0o([0-7]+)$/.exec(source.replace(/_/g, ''));
      if (octal) {
        return (octal[1] === '-' ? -1 : 1) * parseInt(octal[2], 8);
      }
      return intYaml11Tag.resolve(source, isExplicit, tagName);
    },
  }),
  defineScalarTag(floatYaml11Tag.tagName, {
    ...floatYaml11Tag,
    resolve: (source, isExplicit, tagName) => {
      if (source.includes(':')) {
        return NOT_RESOLVED;
      }
      const plain = source.replace(/_/g, '');
      return GO_FLOAT.test(plain)
        ? Number(plain)
        : floatYaml11Tag.resolve(source, isExplicit, tagName);
    },
  }),
  defineScalarTag<string>(timestampTag.tagName, {
    implicit: true,
    implicitFirstChars: timestampTag.implicitFirstChars,
    resolve: (source, isExplicit, tagName) =>
      timestampTag.resolve(source, isExplicit, tagName) === NOT_RESOLVED
        ? NOT_RESOLVED
        : source,
    identify: () => false,
  }),
);

/** Values with an anchor inside what it names: Helm refuses them. */
export class SelfReferenceError extends Error {}

/**
 * A values text as Helm reads it, to check it here: what is sent is always
 * the text itself. Throws js-yaml's error, whose message quotes the text, or
 * a `SelfReferenceError`: js-yaml reads such values as endless ones.
 */
export function loadHelmYaml(text: string): unknown {
  const values = load(text, { schema: HELM_YAML_SCHEMA });
  if (containsItself(values)) {
    throw new SelfReferenceError('The YAML refers to itself.');
  }
  return values;
}

function containsItself(
  value: unknown,
  above = new Set<unknown>(),
  done = new Set<unknown>(),
): boolean {
  if (typeof value !== 'object' || value === null || done.has(value)) {
    return false;
  }
  if (above.has(value)) {
    return true;
  }
  above.add(value);
  const found = Object.values(value).some(entry =>
    containsItself(entry, above, done),
  );
  above.delete(value);
  done.add(value);
  return found;
}

/** Where a YAML error is, ` at line 2, column 5`, without any of the text. */
export function yamlErrorPlace(error: unknown): string {
  const mark = error instanceof YAMLException ? error.mark : undefined;
  return mark ? ` at line ${mark.line + 1}, column ${mark.column + 1}` : '';
}
