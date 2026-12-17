const MESSAGE = Symbol.for('message');

/**
 * Replaces config secrets with `***`, in the root logger's line and in what
 * reaches Sentry alike.
 */
export type SecretRedacter = {
  /** Adds secrets to redact; the ones already known stay. */
  add(secrets: Iterable<string>): void;
  /** The string with every secret in it replaced. */
  redactString(value: string): string;
  /**
   * A copy of the value with every secret in its strings and its object keys
   * replaced. Objects and arrays are copied, never changed in place: a log
   * call's metadata may be the caller's own objects. An error becomes a plain
   * object with its name, message, stack and cause, as Sentry would send it.
   */
  redact<T>(value: T): T;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The root logger's own redaction (`DefaultRootLoggerService.redacter()`)
 * covers only the formatted line, which the Sentry transport does not read,
 * and builds its pattern in the order the secrets were added: a secret that
 * is the start of a longer one then leaves the rest of the longer one in
 * clear (`***-rest`). This one keeps upstream's rules (values trimmed, those
 * of one character skipped) and tries the longest secret first.
 */
export function createSecretRedacter(): SecretRedacter {
  const secrets = new Set<string>();
  let pattern: RegExp | undefined;

  function redactString(value: string): string {
    return pattern ? value.replace(pattern, '***') : value;
  }

  function redactValue(
    value: unknown,
    seen: WeakMap<object, unknown>,
  ): unknown {
    if (typeof value === 'string') {
      return redactString(value);
    }
    if (typeof value !== 'object' || value === null) {
      return value;
    }
    if (seen.has(value)) {
      return seen.get(value);
    }
    if (Array.isArray(value)) {
      const copy: unknown[] = [];
      seen.set(value, copy);
      for (const item of value) {
        copy.push(redactValue(item, seen));
      }
      return copy;
    }
    const copy: Record<string, unknown> = {};
    seen.set(value, copy);
    if (value instanceof Error) {
      copy.name = redactValue(value.name, seen);
      copy.message = redactValue(value.message, seen);
      copy.stack = redactValue(value.stack, seen);
      if ('cause' in value) {
        copy.cause = redactValue(value.cause, seen);
      }
    }
    for (const [key, item] of Object.entries(value)) {
      copy[redactString(key)] = redactValue(item, seen);
    }
    return copy;
  }

  return {
    add(added) {
      let changed = false;
      for (const untrimmed of added) {
        const secret = untrimmed?.trim();
        if (secret && secret.length > 1 && !secrets.has(secret)) {
          secrets.add(secret);
          changed = true;
        }
      }
      if (changed) {
        const alternatives = Array.from(secrets)
          .sort((a, b) => b.length - a.length)
          .map(escapeRegExp);
        pattern = new RegExp(alternatives.join('|'), 'g');
      }
    },
    redactString,
    redact<T>(value: T): T {
      return pattern ? (redactValue(value, new WeakMap()) as T) : value;
    },
  };
}

/** A logger format: what winston's formats and Backstage's have in common. */
type LogFormat = {
  transform(info: any, options?: any): any;
  options?: any;
};

/**
 * The format with the secrets redacted from the line it writes, the same way
 * as in Sentry events.
 */
export function redactingFormat(
  base: LogFormat,
  redacter: SecretRedacter,
): LogFormat {
  return {
    options: base.options,
    transform(info, options) {
      const formatted = base.transform(info, options ?? base.options);
      if (formatted && typeof formatted[MESSAGE] === 'string') {
        formatted[MESSAGE] = redacter.redactString(formatted[MESSAGE]);
      }
      return formatted;
    },
  };
}
