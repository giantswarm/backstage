/**
 * How large a document is once every shared part is written out: each alias
 * of a YAML anchor, and each `$ref` of a schema. A few hundred bytes nested in
 * levels that each name the one before twice double with every level, and what
 * walks them freezes the page. Counted once per part, so in linear time.
 */

/**
 * The most a schema and the values may hold, written out. The largest found in
 * real charts hold about 32,000 and 2,500; at the limits a check takes about a
 * tenth of a second.
 */
export const MAX_SCHEMA_SIZE = 1_000_000;
export const MAX_VALUES_SIZE = 100_000;

/** The entries of a document; a part that leads back to itself counts once. */
export function expandedSize(
  root: unknown,
  referenced: (node: object) => unknown = () => undefined,
): number {
  const sizes = new Map<object, number>();
  const sizeOf = (node: unknown): number => {
    if (typeof node !== 'object' || node === null) {
      return 1;
    }
    const known = sizes.get(node);
    if (known !== undefined) {
      return known;
    }
    sizes.set(node, 1);
    let size = 1 + sizeOf(referenced(node));
    for (const entry of Object.values(node)) {
      size += sizeOf(entry);
    }
    sizes.set(node, size);
    return size;
  };
  return sizeOf(root);
}

/** What a reference inside the document points to; none for an anchor. */
export function targetOf(root: unknown, ref: string): unknown {
  if (ref !== '#' && !ref.startsWith('#/')) {
    return undefined;
  }
  let target: unknown = root;
  for (const part of ref.split('/').slice(1)) {
    const key = decodeURIComponent(part)
      .replace(/~1/g, '/')
      .replace(/~0/g, '~');
    if (
      typeof target !== 'object' ||
      target === null ||
      !Object.hasOwn(target, key)
    ) {
      return undefined;
    }
    target = (target as Record<string, unknown>)[key];
  }
  return target;
}
