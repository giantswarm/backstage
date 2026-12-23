import {
  createContext,
  type CSSProperties,
  useContext,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button, Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import ChevronRight from '@material-ui/icons/ChevronRight';
import classNames from 'classnames';
import { countNoun } from '../../utils/countNoun';
import { ShowMore } from '../ShowMore';
import { hasTopFacts, SchemaRowFacts } from './SchemaRowFacts';
import {
  indexOf,
  MAX_MATCHES,
  queryOf,
  search,
  type SchemaIndex,
  type SchemaMatches,
} from './schemaSearch';
import type { SchemaRow, SchemaTree } from './schemaTree';

/** The rows of a level shown at once; the widest seen in real charts has 176. */
const LEVEL_ROWS = 100;

/** Too narrow for the facts to stand beside the name. */
const NARROW = '@container (max-width: 560px)';

const useStyles = makeStyles({
  // `--schema-depth` is the level of a list, from 0. The indent stops growing
  // at `--schema-levels`, and the facts of all levels line up.
  root: {
    '--schema-indent': '16px',
    '--schema-levels': 10,
    '--schema-name': 'min(320px, 38cqi)',
    [NARROW]: {
      '--schema-indent': '12px',
      '--schema-levels': 5,
    },
  },
  list: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
  },
  nested: {
    // The line is part of the indent.
    marginLeft:
      'calc(clamp(0, var(--schema-levels) + 1 - var(--schema-depth), 1) * var(--schema-indent) - 1px)',
    borderLeft: '1px solid var(--bui-border-2)',
  },
  row: {
    display: 'grid',
    alignItems: 'start',
    gridTemplateColumns:
      'calc(var(--schema-name) - min(var(--schema-depth), var(--schema-levels)) * var(--schema-indent)) minmax(0, 1fr)',
    columnGap: 'var(--bui-space-3)',
    padding: 'var(--bui-space-2) 0',
    borderBottom: '1px solid var(--bui-border-1)',
    [NARROW]: {
      gridTemplateColumns: 'minmax(0, 1fr)',
      rowGap: 'var(--bui-space-1)',
    },
  },
  name: {
    display: 'flex',
    alignItems: 'flex-start',
    minWidth: 0,
    paddingLeft: 24,
    fontFamily: 'var(--bui-font-regular)',
    fontSize: 'var(--bui-font-size-3)',
    lineHeight: '20px',
    color: 'var(--bui-fg-primary)',
    textAlign: 'left',
    overflowWrap: 'anywhere',
  },
  toggle: {
    width: '100%',
    // 24px to press, on a line of 20.
    margin: '-2px 0',
    padding: '2px 0',
    border: 'none',
    borderRadius: 'var(--bui-radius-2)',
    background: 'none',
    cursor: 'pointer',
    // The label's size on a narrow screen is too small a target.
    [NARROW]: {
      minHeight: 32,
      alignItems: 'center',
    },
    '&:hover svg': {
      color: 'var(--bui-fg-primary)',
    },
    '&:focus-visible': {
      outline: '2px solid var(--bui-ring)',
    },
  },
  caret: {
    flex: 'none',
    width: 20,
    height: 20,
    marginRight: 'var(--bui-space-1)',
    color: 'var(--bui-fg-secondary)',
  },
  caretOpen: {
    transform: 'rotate(90deg)',
  },
  label: {
    minWidth: 0,
  },
  facts: {
    minWidth: 0,
    [NARROW]: {
      paddingLeft: 24,
    },
  },
  code: {
    fontFamily: 'var(--bui-font-monospace)',
    unicodeBidi: 'isolate',
  },
  match: {
    background: 'var(--bui-warning-bg-subdued)',
    color: 'inherit',
    borderRadius: 2,
    boxShadow: 'inset 0 -2px 0 var(--bui-warning-border)',
  },
  top: {
    paddingBottom: 'var(--bui-space-2)',
  },
  note: {
    padding: 'var(--bui-space-2) 0 var(--bui-space-2) 24px',
  },
});

type Rows = {
  tree: SchemaTree;
  found?: SchemaMatches;
  isOpen: (row: SchemaRow) => boolean;
  toggle: (row: SchemaRow) => void;
  /** Rows under a filter that show all below them, not the matches alone. */
  whole: ReadonlySet<string>;
  showWhole: (row: SchemaRow) => void;
};

const RowsContext = createContext<Rows | undefined>(undefined);

function useRows(): Rows {
  return useContext(RowsContext)!;
}

/** What a person opened and closed under one filter. */
type FilterState = {
  query: string;
  toggled: ReadonlyMap<string, boolean>;
  whole: ReadonlySet<string>;
};

const NOTHING_TOGGLED = {
  toggled: new Map<string, boolean>(),
  whole: new Set<string>(),
};

/** The tree of a schema: nested lists whose rows open like disclosures. */
export function SchemaRows({
  tree,
  filter,
  onClearFilter,
}: {
  tree: SchemaTree;
  filter: string;
  onClearFilter: () => void;
}) {
  const classes = useStyles();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // Typing goes on while the matches of the text before are drawn.
  const query = useDeferredValue(queryOf(filter));
  // Read by the first filter, and once.
  const index = useRef<{ tree: SchemaTree; index: SchemaIndex }>();
  const found = useMemo(() => {
    if (!query) {
      return undefined;
    }
    if (index.current?.tree !== tree) {
      index.current = { tree, index: indexOf(tree) };
    }
    return search(index.current.index, query);
  }, [tree, query]);

  const [filterState, setFilterState] = useState<FilterState>({
    query: '',
    ...NOTHING_TOGGLED,
  });
  const { toggled, whole } =
    filterState.query === query ? filterState : NOTHING_TOGGLED;

  const isOpen = (row: SchemaRow) =>
    found
      ? (toggled.get(row.id) ??
        tree.childrenOf(row).some(child => found.shown.has(child)))
      : open.has(row.id);
  const toggle = (row: SchemaRow) => {
    if (found) {
      setFilterState({
        query,
        whole,
        toggled: new Map(toggled).set(row.id, !isOpen(row)),
      });
      return;
    }
    const next = new Set(open);
    if (!next.delete(row.id)) {
      next.add(row.id);
    }
    setOpen(next);
  };
  const showWhole = (row: SchemaRow) =>
    setFilterState({ query, toggled, whole: new Set(whole).add(row.id) });

  const top = hasTopFacts(tree) && (
    <div className={classes.top}>
      <SchemaRowFacts row={tree.root} tree={tree} />
    </div>
  );
  if (tree.childrenOf(tree.root).length === 0) {
    return (
      <>
        {top}
        {tree.factsOf(tree.root).missing.length === 0 && (
          <Text as="p" variant="body-medium" color="secondary">
            The schema names no values.
          </Text>
        )}
      </>
    );
  }
  return (
    <RowsContext.Provider
      value={{ tree, found, isOpen, toggle, whole, showWhole }}
    >
      <div className={classes.root}>
        {top}
        <div role="status">
          {found && (
            <Text as="p" variant="body-small" color="secondary">
              {matchesText(found, index.current?.index)}
            </Text>
          )}
        </div>
        {found?.total === 0 ? (
          <Button size="small" variant="secondary" onPress={onClearFilter}>
            Clear filter
          </Button>
        ) : (
          <Level row={tree.root} depth={0} />
        )}
      </div>
    </RowsContext.Provider>
  );
}

function matchesText(
  { total }: SchemaMatches,
  index: SchemaIndex | undefined,
): string {
  const count =
    total > MAX_MATCHES
      ? `The first ${MAX_MATCHES} of ${total} matching values.`
      : `${countNoun(total, 'value')} ${total === 1 ? 'matches' : 'match'}.`;
  return index?.isPartial
    ? `${count} The schema is too large to search all of it: values nested deeper may be missing.`
    : count;
}

function Level({ row, depth }: { row: SchemaRow; depth: number }) {
  const classes = useStyles();
  const { tree, found, whole, showWhole } = useRows();
  const all = tree.childrenOf(row);
  const { closed } = tree.factsOf(row);
  const where = depth > 0 && row.name ? ` in ${row.name}` : '';
  const matching = found ? all.filter(child => found.shown.has(child)) : [];
  const isNarrowed = matching.length > 0 && !whole.has(row.id);
  const list = (rows: SchemaRow[]) => (
    <ul
      className={classNames(classes.list, depth > 0 && classes.nested)}
      style={{ '--schema-depth': depth } as CSSProperties}
      aria-label={depth === 0 ? 'Values' : undefined}
    >
      {rows.map(child => (
        <Row key={child.id} row={child} depth={depth} />
      ))}
    </ul>
  );
  if (isNarrowed) {
    const hidden = all.length - matching.length;
    return (
      <>
        {list(matching)}
        {found!.matches.has(row) && hidden > 0 && (
          <Flex className={classes.note}>
            <Button
              size="small"
              variant="tertiary"
              onPress={() => showWhole(row)}
            >
              {`Show ${hidden} more in ${row.name ?? row.path}`}
            </Button>
          </Flex>
        )}
      </>
    );
  }
  return (
    <>
      {matching.length > 0 ? (
        // The matches stay, wherever they are among the others.
        <ShowMore
          items={all.filter(child => !found!.shown.has(child))}
          initial={LEVEL_ROWS}
          noun="row without a match"
          plural="rows without a match"
        >
          {others => {
            const shown = new Set([...matching, ...others]);
            return list(all.filter(child => shown.has(child)));
          }}
        </ShowMore>
      ) : (
        <ShowMore items={all} initial={LEVEL_ROWS} noun="row">
          {list}
        </ShowMore>
      )}
      {closed && (
        <Text
          as="p"
          variant="body-small"
          color="secondary"
          className={classes.note}
        >
          {closed === 'listed'
            ? `No other values allowed${where}.`
            : `Only the values listed directly${where || ' here'} are allowed, even where an option or a condition names more.`}
        </Text>
      )}
    </>
  );
}

function Row({ row, depth }: { row: SchemaRow; depth: number }) {
  const classes = useStyles();
  const { tree, found, isOpen, toggle } = useRows();
  const canOpen = tree.childrenOf(row).length > 0;
  const isShown = canOpen && isOpen(row);
  const isItemFound = row.name === undefined && found?.matches.has(row);
  const label = (
    <span className={classes.label}>
      {row.label.map((part, index) => {
        if (typeof part !== 'string') {
          return (
            <code key={index} className={classes.code}>
              {found?.matches.has(row) ? (
                <Marked text={part.code} query={found.query} />
              ) : (
                part.code
              )}
            </code>
          );
        }
        return isItemFound ? (
          <mark key={index} className={classes.match}>
            {part}
          </mark>
        ) : (
          part
        );
      })}
    </span>
  );
  return (
    <li>
      <div className={classes.row}>
        {canOpen ? (
          <button
            type="button"
            aria-expanded={isShown}
            className={classNames(classes.name, classes.toggle)}
            onClick={() => toggle(row)}
          >
            <ChevronRight
              aria-hidden
              className={classNames(
                classes.caret,
                isShown && classes.caretOpen,
              )}
            />
            {label}
          </button>
        ) : (
          <div className={classes.name}>{label}</div>
        )}
        <div className={classes.facts}>
          <SchemaRowFacts row={row} tree={tree} />
        </div>
      </div>
      {isShown && <Level row={row} depth={depth + 1} />}
    </li>
  );
}

/** A name with the text looked for marked; all of it where its path matches. */
function Marked({ text, query }: { text: string; query: string }) {
  const classes = useStyles();
  const at = text.toLowerCase().indexOf(query);
  const [start, end] = at < 0 ? [0, text.length] : [at, at + query.length];
  return (
    <>
      {text.slice(0, start)}
      <mark className={classes.match}>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}
