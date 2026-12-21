import { type ReactNode, useMemo } from 'react';
import type { Entity } from '@backstage/catalog-model';
import {
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  Table,
  Text,
} from '@backstage/ui';
import {
  CellSkeleton,
  CopyableErrorAlert,
  StackedRowList,
  usePhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react';
import { PlatformPanel } from '../../platform/PlatformPanel';
import { CatalogEntityRefLink } from './CatalogEntityRefLink';
import { typeOf } from './catalogEntityView';
import type { RelatedEntities } from './useCatalogEntityRead';

type RelatedRow = {
  id: string;
  entity?: Entity | null;
  unlinked: boolean;
};

/** A value's cell, cut to one line with the whole on hover, or a dash. */
function valueCell(value: string | undefined, isLoading: boolean) {
  if (isLoading) {
    return (
      <Cell>
        <CellSkeleton width="60%" />
      </Cell>
    );
  }
  return value ? (
    <CellText title={value} />
  ) : (
    <Cell>
      <Text variant="body-medium" color="secondary">
        —
      </Text>
    </Cell>
  );
}

/** A stacked row's description, with the whole of it on hover. */
function descriptionOf(entity: Entity | null | undefined) {
  const description = entity?.metadata.description?.trim();
  return description ? (
    <span title={description}>{description}</span>
  ) : undefined;
}

/**
 * The least widths of the columns, in px, cell padding included: the four
 * of a panel that mixes kinds fit the 414px a panel has in a 768px window.
 * The description takes what is left.
 */
const MIN_WIDTHS = { name: 128, kind: 72, type: 80, description: 120 };

/**
 * A panel of an entity's Overview or Dependencies that lists the entities
 * one kind of relation names: each a link to its page, its kind where the
 * list mixes kinds, its type and its description. Where the related
 * entities could not be read, a warning says so and the references show
 * without links; a reference the catalog holds no entity for says so.
 */
export function RelatedEntitiesPanel({
  title,
  icon,
  refs,
  related,
  empty,
  showKind = false,
}: {
  title: string;
  icon: ReactNode;
  refs: readonly string[];
  related: RelatedEntities;
  /** What the panel says where the relation names nothing. */
  empty: string;
  showKind?: boolean;
}) {
  const failed = Boolean(related.error);
  const rows = useMemo<RelatedRow[]>(
    () =>
      refs.map(ref => ({
        id: ref,
        entity: related.byRef?.get(ref),
        unlinked: failed,
      })),
    [refs, related.byRef, failed],
  );
  const isLoading = related.isLoading;
  const isPhone = usePhoneLayout();
  const columns = useMemo<ColumnConfig<RelatedRow>[]>(() => {
    const result: ColumnConfig<RelatedRow>[] = [
      {
        id: 'name',
        label: 'Name',
        isRowHeader: true,
        minWidth: MIN_WIDTHS.name,
        cell: row => (
          <Cell>
            <span style={{ display: 'flex', minWidth: 0 }}>
              <CatalogEntityRefLink
                entityRef={row.id}
                entity={row.entity}
                withKind={showKind}
                unlinked={row.unlinked}
              />
            </span>
          </Cell>
        ),
      },
    ];
    if (showKind) {
      result.push({
        id: 'kind',
        label: 'Kind',
        minWidth: MIN_WIDTHS.kind,
        cell: row => valueCell(row.entity?.kind, isLoading),
      });
    }
    result.push(
      {
        id: 'type',
        label: 'Type',
        minWidth: MIN_WIDTHS.type,
        cell: row =>
          valueCell(row.entity ? typeOf(row.entity) : undefined, isLoading),
      },
      {
        id: 'description',
        label: 'Description',
        minWidth: MIN_WIDTHS.description,
        cell: row =>
          valueCell(row.entity?.metadata.description?.trim(), isLoading),
      },
    );
    return result;
  }, [showKind, isLoading]);

  let list: ReactNode;
  if (refs.length === 0) {
    list = (
      <Text as="p" variant="body-medium" color="secondary">
        {empty}
      </Text>
    );
  } else if (isPhone) {
    // At phone width one row per entity: its name, then its kind and type,
    // then its description.
    list = (
      <StackedRowList
        aria-label={title}
        rows={rows.map(row => ({
          id: row.id,
          title: (
            <CatalogEntityRefLink
              entityRef={row.id}
              entity={row.entity}
              withKind={showKind}
              unlinked={row.unlinked}
            />
          ),
          facts: [
            showKind ? row.entity?.kind : undefined,
            row.entity ? typeOf(row.entity) : undefined,
          ].filter((fact): fact is string => Boolean(fact)),
          // Cut to two lines: the whole on hover.
          description: descriptionOf(row.entity),
        }))}
      />
    );
  } else {
    list = (
      <Table<RelatedRow>
        aria-label={title}
        columnConfig={columns}
        data={rows}
        pagination={{ type: 'none' }}
      />
    );
  }

  return (
    <PlatformPanel title={title} icon={icon}>
      <Flex direction="column" gap="3">
        {failed && refs.length > 0 && (
          <CopyableErrorAlert
            title="Could not read the related entities"
            message={related.error!.message}
          />
        )}
        {list}
      </Flex>
    </PlatformPanel>
  );
}
