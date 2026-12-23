import { Component, type ReactNode, useMemo, useState } from 'react';
import { SearchField, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import { FileView } from '../FileView';
import { LIST_SEARCH_MAX_WIDTH } from '../ListToolbar';
import { SegmentedRadioGroup } from '../SegmentedRadioGroup';
import { SchemaRows } from './SchemaRows';
import { isObject } from './schemaRefs';
import { schemaTree } from './schemaTree';

const useStyles = makeStyles({
  // The rows and the toolbar answer to the width of the viewer, not of the
  // window: it may sit in a narrow column of a wide page.
  root: {
    containerType: 'inline-size',
  },
  toolbar: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 'var(--bui-space-2) var(--bui-space-4)',
    marginBottom: 'var(--bui-space-3)',
  },
  filter: {
    flex: '1 1 240px',
    minWidth: 0,
    maxWidth: LIST_SEARCH_MAX_WIDTH,
  },
  files: {
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--bui-space-4)',
  },
});

export type SchemaViewerProps = {
  /** The JSON Schema, parsed. */
  schema: unknown;
  /**
   * The other files the schema references, by their path from the schema's own
   * folder. A reference is only ever looked up here and in the schema itself.
   */
  refs?: Record<string, unknown>;
  /** The schema's own file name, which its references are relative to. */
  filename?: string;
  /** Secondary text beside a file's name in the JSON view, such as a version. */
  path?: string;
  /**
   * The values that apply where a person sets none, parsed, where they are
   * known: a row then shows its default from here, and the schema's own as
   * "schema default" only where these have none. Without them the schema's
   * is the default.
   */
  defaultValues?: unknown;
};

type View = 'tree' | 'json';

/** Shows the fallback where the tree of a schema cannot be read. */
class TreeBoundary extends Component<
  { schema: unknown; fallback: ReactNode; children: ReactNode },
  { failed?: boolean }
> {
  static getDerivedStateFromError() {
    return { failed: true };
  }

  state: { failed?: boolean } = {};

  componentDidUpdate(previous: { schema: unknown }) {
    if (this.state.failed && previous.schema !== this.props.schema) {
      this.setState({ failed: undefined });
    }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * What values a JSON Schema takes, to read: a tree of them that opens a level
 * at a time, with a filter by name or path, and the files as JSON behind a
 * switch. Reads nothing itself and shows all of the schema's text as text. A
 * schema it cannot show as a tree is shown as JSON.
 *
 * It keeps its filter and what is open while it is mounted: give it a `key`
 * of what the schema belongs to (a chart and its version) to start afresh.
 */
export function SchemaViewer(props: SchemaViewerProps) {
  const { schema } = props;
  const classes = useStyles();
  const [view, setView] = useState<View>('tree');
  const [filter, setFilter] = useState('');
  const unreadable = (
    <div className={classes.files}>
      <Text as="p" variant="body-medium" color="secondary">
        This schema cannot be shown as a tree, so here it is as JSON.
      </Text>
      <SchemaFiles {...props} />
    </div>
  );
  if (!isObject(schema)) {
    return unreadable;
  }
  return (
    <TreeBoundary schema={schema} fallback={unreadable}>
      <div className={classes.root}>
        <div className={classes.toolbar}>
          {view === 'tree' && (
            <div className={classes.filter}>
              <SearchField
                aria-label="Filter values by name or path"
                placeholder="Filter values by name or path"
                value={filter}
                onChange={setFilter}
              />
            </div>
          )}
          <SegmentedRadioGroup<View>
            aria-label="Show the schema as"
            options={[
              { value: 'tree', label: 'Tree' },
              { value: 'json', label: 'JSON' },
            ]}
            value={view}
            onChange={setView}
          />
        </div>
        {/* Hidden, not unmounted: what is open stays open. */}
        <div hidden={view !== 'tree'}>
          <Tree
            {...props}
            schema={schema}
            filter={filter}
            onFilter={setFilter}
          />
        </div>
        {view === 'json' && (
          <div className={classes.files}>
            <SchemaFiles {...props} />
          </div>
        )}
      </div>
    </TreeBoundary>
  );
}

function Tree({
  schema,
  refs,
  filename,
  defaultValues,
  filter,
  onFilter,
}: SchemaViewerProps & {
  schema: Record<string, unknown>;
  filter: string;
  onFilter: (filter: string) => void;
}) {
  const tree = useMemo(
    () => schemaTree(schema, { refs, filename, defaultValues }),
    [schema, refs, filename, defaultValues],
  );
  return (
    <SchemaRows
      tree={tree}
      filter={filter}
      onClearFilter={() => onFilter('')}
    />
  );
}

function SchemaFiles({
  schema,
  refs,
  filename = 'schema.json',
  path,
}: SchemaViewerProps) {
  const files = useMemo(
    () =>
      [[filename, schema] as const, ...Object.entries(refs ?? {})].map(
        ([name, content]) => ({
          name,
          text: JSON.stringify(content, null, 2) ?? '',
        }),
      ),
    [schema, refs, filename],
  );
  return (
    <>
      {files.map(({ name, text }) => (
        <FileView
          key={name}
          filename={name}
          path={path}
          content={text}
          language="json"
        />
      ))}
    </>
  );
}
