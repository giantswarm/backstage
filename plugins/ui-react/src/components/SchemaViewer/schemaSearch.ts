import type { SchemaRow, SchemaTree } from './schemaTree';

/** The most a filter reads: many times the largest real charts, in about a tenth of a second. */
export const MAX_ROWS = 50_000;
/** Rows are made of schemas, and thousands of them may share one with many. */
const MAX_SCHEMAS = 500_000;
/** Deeper than any real schema; React renders the rows inside each other. */
const MAX_DEPTH = 60;

/** The matches shown at once. */
export const MAX_MATCHES = 200;

export type SchemaIndex = {
  /** Every row, the ones of a level together, with its parent's number. */
  rows: { row: SchemaRow; parent: number; depth: number }[];
  /** The schema has more rows than are read. */
  isPartial: boolean;
};

/** Reads the tree level by level, so that a limit leaves out the deepest rows. */
export function indexOf(tree: SchemaTree, maxRows = MAX_ROWS): SchemaIndex {
  const rows: SchemaIndex['rows'] = [];
  let isPartial = false;
  let schemas = 0;
  const readBelow = (row: SchemaRow, parent: number, depth: number) => {
    if (rows.length >= maxRows || schemas >= MAX_SCHEMAS) {
      isPartial = true;
      return;
    }
    schemas += tree.sizeOf(row);
    const below = tree.childrenOf(row);
    if (depth > MAX_DEPTH) {
      isPartial ||= below.length > 0;
      return;
    }
    schemas += below.length;
    for (const child of below) {
      if (rows.length >= maxRows) {
        isPartial = true;
        return;
      }
      rows.push({ row: child, parent, depth });
    }
  };
  readBelow(tree.root, -1, 1);
  for (let i = 0; i < rows.length; i++) {
    readBelow(rows[i].row, i, rows[i].depth + 1);
    if (isPartial && rows.length >= maxRows) {
      break;
    }
  }
  return { rows, isPartial };
}

export type SchemaMatches = {
  /** What was looked for, as it is compared. */
  query: string;
  matches: Set<SchemaRow>;
  /** The matches and the rows above them. */
  shown: Set<SchemaRow>;
  /** All matches, of which `matches` has the first. */
  total: number;
};

/**
 * The values whose name has the text, or whose path has it up to their name,
 * and the items and the like whose path ends in it: `tenants[]`.
 */
export function search(index: SchemaIndex, text: string): SchemaMatches {
  const query = queryOf(text);
  const matches = new Set<SchemaRow>();
  const shown = new Set<SchemaRow>();
  let total = 0;
  for (const { row, parent } of index.rows) {
    if (isMatch(row, query)) {
      total++;
      if (matches.size < MAX_MATCHES) {
        matches.add(row);
        shown.add(row);
        for (let i = parent; i >= 0 && !shown.has(index.rows[i].row);) {
          shown.add(index.rows[i].row);
          i = index.rows[i].parent;
        }
      }
    }
  }
  return { query, matches, shown, total };
}

export function queryOf(text: string): string {
  return text.trim().toLowerCase();
}

function isMatch(
  { name, path, above: outer }: SchemaRow,
  query: string,
): boolean {
  if (name === undefined) {
    // Options and conditions have the path of the row they are under.
    return (
      path !== outer?.path &&
      /[\]*]$/.test(query) &&
      path.toLowerCase().endsWith(query)
    );
  }
  const lowerName = name.toLowerCase();
  if (lowerName.includes(query)) {
    return true;
  }
  if (!/[.[\]]/.test(query)) {
    return false;
  }
  const lowerPath = path.toLowerCase();
  // `tenants.name` finds `tenants[].name` as well.
  return [lowerPath, lowerPath.replace(/\[\]/g, '')].some(where => {
    const at = where.indexOf(query);
    // Only where the path of the row above does not match already, or each
    // value below a match would match as well.
    const above = where.length - lowerName.length - 1;
    return at >= 0 && at + query.length > above;
  });
}
