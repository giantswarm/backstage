import { useMemo } from 'react';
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
  /** The display name, else the name. */
  label: string;
  href?: string;
  notReady: boolean;
  /** The person manages it (`permissions.manage`). */
  isAdmin: boolean;
};

/**
 * The role's label, or nothing: only Admin is named so far. The labels for
 * the other roles are still to be decided.
 */
function roleLabel(row: OrganizationRow): string {
  return row.isAdmin ? 'Admin' : '';
}

const BY_NAME: SortDescriptor = { column: 'name', direction: 'descending' };

/** Sorts by the column, then by name and environment, ascending. */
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
  return [...rows].sort((a, b) => {
    const primary =
      value(a).localeCompare(value(b), undefined, { sensitivity: 'base' }) *
      factor;
    return primary !== 0 ? primary : a.id.localeCompare(b.id);
  });
}

/**
 * On a desktop the name stays on one line, with the rest on hover. At phone
 * width it wraps to two lines, then an ellipsis.
 */
const NAME_ONE_LINE = {
  display: 'block',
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
 * The person's organizations on every environment, in one table: the name
 * (a link to the organization, with "Not ready yet" under it while the
 * operator sets it up), the environment and the person's role. Three
 * columns fit at phone width, so the table stays a table there.
 */
export function OrganizationsTable({ rows }: { rows: OrganizationRow[] }) {
  const navigate = useNavigate();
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
              <StatusDot tone="warning" label="Not ready yet" wrap />
            )}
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
  );
}
