import { useLayoutEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Cell,
  CellText,
  type ColumnConfig,
  Link,
  type SortDescriptor,
  Table,
  useTable,
} from '@backstage/ui';
import {
  StatusDot,
  stopRowPress,
  usePhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react';

/** One organization the signed-in person manages or belongs to. */
export type OrganizationRow = {
  /** `<installation>/<name>`: a name is unique on one installation only. */
  id: string;
  installation: string;
  /** The organization's name. */
  name: string;
  /** The display name, else the name. */
  label: string;
  href?: string;
  notReady: boolean;
  /** The person manages it (`permissions.updateOrganization`). */
  isAdmin: boolean;
};

/**
 * The role's label, or nothing: only Admin is named so far. The labels for
 * the other roles are still to be decided.
 */
function roleLabel(row: OrganizationRow): string {
  return row.isAdmin ? 'Admin' : '';
}

/** The table's accessible name. */
export const TABLE_LABEL = 'Your organizations';

const BY_NAME: SortDescriptor = { column: 'name', direction: 'ascending' };

/**
 * Sorts by the column, then, ascending, by the label the table shows (the
 * display name, else the name), the name and the environment.
 */
export function sortOrganizationsBy(
  rows: OrganizationRow[],
  sort: SortDescriptor,
): OrganizationRow[] {
  const column = String(sort.column);
  const factor = sort.direction === 'ascending' ? 1 : -1;
  const value = (row: OrganizationRow): string => {
    switch (column) {
      case 'installation':
        return row.installation;
      case 'role':
        return roleLabel(row);
      default:
        return row.label;
    }
  };
  const compare = (x: string, y: string) =>
    x.localeCompare(y, undefined, { sensitivity: 'base' });
  return [...rows].sort(
    (a, b) =>
      compare(value(a), value(b)) * factor ||
      compare(a.label, b.label) ||
      a.name.localeCompare(b.name) ||
      a.installation.localeCompare(b.installation),
  );
}

/**
 * On a desktop the name stays on one line, with the rest on hover. At phone
 * width it wraps to two lines, then an ellipsis.
 */
const NAME_ONE_LINE = {
  display: 'block',
  minWidth: 0,
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;
const NAME_TWO_LINES = {
  minWidth: 0,
  maxWidth: '100%',
  overflowWrap: 'anywhere',
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
  whiteSpace: 'normal',
} as const;

/**
 * The status follows the name on its line, and moves to a line of its own
 * only where the cell has no room for both: a name longer than the cell
 * takes the first line whole, shortened as above.
 */
const NAME_AND_STATUS = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  columnGap: 'var(--bui-space-2)',
  minWidth: 0,
} as const;
const STATUS = { flexShrink: 0, whiteSpace: 'nowrap' } as const;

/**
 * The person's organizations on every environment, in one table: the name
 * (a link to the organization, with "Not ready yet" after it while the
 * operator sets it up), the environment and the person's role. Three
 * columns fit at phone width, so the table stays a table there.
 */
export function OrganizationsTable({ rows }: { rows: OrganizationRow[] }) {
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  // bui's Table names its grid "Data table" and passes no name of its own
  // through: name it here, after every render, as a remount resets it.
  useLayoutEffect(() => {
    rootRef.current
      ?.querySelector('[role="grid"]')
      ?.setAttribute('aria-label', TABLE_LABEL);
  });
  const isPhone = usePhoneLayout();

  const columnConfig = useMemo<ColumnConfig<OrganizationRow>[]>(
    () => [
      {
        id: 'name',
        label: 'Name',
        isSortable: true,
        isRowHeader: true,
        defaultWidth: '3fr',
        minWidth: 120,
        cell: row => (
          <Cell>
            <div style={NAME_AND_STATUS}>
              {row.href ? (
                <Link
                  href={row.href}
                  title={row.label}
                  style={isPhone ? NAME_TWO_LINES : NAME_ONE_LINE}
                  onPointerDown={stopRowPress}
                  onPointerUp={stopRowPress}
                  onClick={stopRowPress}
                >
                  {row.label}
                </Link>
              ) : (
                <span
                  title={row.label}
                  style={isPhone ? NAME_TWO_LINES : NAME_ONE_LINE}
                >
                  {row.label}
                </span>
              )}
              {row.notReady && (
                <span style={STATUS}>
                  <StatusDot tone="warning" label="Not ready yet" />
                </span>
              )}
            </div>
          </Cell>
        ),
      },
      {
        id: 'installation',
        label: 'Environment',
        isSortable: true,
        // "Environment" beside the sort arrow, and the cell's padding.
        defaultWidth: '1fr',
        minWidth: 130,
        cell: row => <CellText title={row.installation} />,
      },
      {
        id: 'role',
        label: 'Your role',
        defaultWidth: '1fr',
        minWidth: 88,
        cell: row => <CellText title={roleLabel(row)} />,
      },
    ],
    [isPhone],
  );

  const { tableProps } = useTable<OrganizationRow>({
    mode: 'complete',
    data: rows,
    sortFn: sortOrganizationsBy,
    initialSort: BY_NAME,
    paginationOptions: { type: 'none' },
  });

  return (
    <div ref={rootRef}>
      <Table<OrganizationRow>
        {...tableProps}
        columnConfig={columnConfig}
        rowConfig={{
          // The whole row opens the organization too, as the models table's.
          onClick: row => {
            if (row.href) {
              navigate(row.href);
            }
          },
        }}
      />
    </div>
  );
}
