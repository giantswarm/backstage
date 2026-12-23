import { expandedSize, MAX_VALUES_SIZE } from './expandedSize';
import { loadHelmYaml } from './helmYaml';

/** The chart's defaults as Helm reads them; `undefined` where they are no mapping. */
export function parsedDefaults(
  text: string | undefined,
): Record<string, unknown> | undefined {
  if (text === undefined) {
    return undefined;
  }
  // js-yaml refuses a document without content: comments alone are none.
  if (!text.split('\n').some(line => /^\s*[^\s#]/.test(line))) {
    return {};
  }
  try {
    const parsed = loadHelmYaml(text) ?? {};
    return typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The chart's defaults to show beside its schema: none where they cannot be
 * read, or where their aliases write out to more than the check takes.
 */
export function shownDefaults(
  text: string | undefined,
): Record<string, unknown> {
  const defaults = parsedDefaults(text) ?? {};
  return expandedSize(defaults) > MAX_VALUES_SIZE ? {} : defaults;
}
