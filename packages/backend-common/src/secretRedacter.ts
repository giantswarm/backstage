import { DefaultRootLoggerService } from '@backstage/backend-defaults/rootLogger';

const MESSAGE = Symbol.for('message');

/**
 * Replaces config secrets with `***` in any value, the way the root logger
 * does in its formatted line.
 */
export type SecretRedacter = {
  /** Adds secrets to redact; the ones already known stay. */
  add(secrets: Iterable<string>): void;
  /**
   * A copy of the value with every secret in its strings replaced. Objects and
   * arrays are copied, never changed in place: a log call's metadata may be
   * the caller's own objects. An error becomes a plain object with its name,
   * message, stack and cause, as Sentry would send it.
   */
  redact<T>(value: T): T;
};

/**
 * The root logger redacts only the formatted line (`info[MESSAGE]`), which
 * the Sentry transport does not read: it sends the message, the stack and the
 * metadata as they were logged. This redacter applies the same rules (the
 * upstream redacter's own: values trimmed, those of one character skipped) to
 * a whole Sentry event.
 */
export function createSecretRedacter(): SecretRedacter {
  const upstream = DefaultRootLoggerService.redacter();
  let empty = true;

  function redactString(value: string): string {
    const info = { [MESSAGE]: value };
    upstream.format.transform(info as any);
    return info[MESSAGE];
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
      copy[key] = redactValue(item, seen);
    }
    return copy;
  }

  return {
    add(secrets) {
      const list = Array.from(secrets);
      upstream.add(list);
      if (list.some(secret => secret?.trim().length > 1)) {
        empty = false;
      }
    },
    redact<T>(value: T): T {
      return empty ? value : (redactValue(value, new WeakMap()) as T);
    },
  };
}
