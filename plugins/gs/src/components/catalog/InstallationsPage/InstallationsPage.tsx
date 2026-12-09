/**
 * InstallationsPage component is based on the DefaultCatalogPage.tsx - https://github.com/backstage/backstage/blob/v1.16.0/plugins/catalog/src/components/CatalogPage/DefaultCatalogPage.tsx
 */

import { Content, TableProps } from '@backstage/core-components';

import {
  CatalogFilterLayout,
  EntityListProvider,
  EntityTypePicker,
  EntityKindPicker,
} from '@backstage/plugin-catalog-react';
import {
  CatalogTable,
  CatalogTableColumnsFunc,
  CatalogTableRow,
} from '@backstage/plugin-catalog';
import { Fragment, ReactNode, useCallback } from 'react';
import {
  InstallationColumns,
  UseInstallationColumns,
} from '@giantswarm/backstage-plugin-gs-react';
import { CustomCatalogTable } from '../CustomCatalogTable';
import { EntityProviderPicker } from '../EntityProviderPicker';
import { EntityPipelinePicker } from '../EntityPipelinePicker';
import { EntityCustomerPicker } from '../EntityCustomerPicker';
import {
  autoWidthColumn,
  columnFactories,
  hiddenColumn,
  noWrapColumn,
} from '../columns';
import { QueryClientProvider } from '../../QueryClientProvider';
import { useManagementClusterVersionColumns } from './useManagementClusterVersionColumns';

const baseColumns: CatalogTableColumnsFunc = () => {
  return [
    autoWidthColumn(
      CatalogTable.columns.createNameColumn({ defaultKind: 'resource' }),
    ),
    noWrapColumn(columnFactories.createCustomerColumn()),
    noWrapColumn(columnFactories.createProviderColumn()),
    noWrapColumn(columnFactories.createPipelineColumn()),
    noWrapColumn(columnFactories.createRegionColumn()),
    hiddenColumn(columnFactories.createBaseColumn()),
    hiddenColumn(columnFactories.createAccountEngineerColumn()),
  ];
};

export interface InstallationsPageProps {
  tableOptions?: TableProps<CatalogTableRow>['options'];
  emptyContent?: ReactNode;
  /**
   * The hooks of the columns other plugins attach to the page's `columns`
   * input. The list must not change between renders.
   */
  columnHooks?: UseInstallationColumns[];
}

const NO_COLUMN_HOOKS: UseInstallationColumns[] = [];

/**
 * Calls each hook once per render. The list is fixed when the app starts,
 * so the hooks run in the same order on every render.
 */
function useContributedColumns(
  hooks: UseInstallationColumns[],
): InstallationColumns[] {
  return hooks.map(hook => hook());
}

export function InstallationsPage(props: InstallationsPageProps) {
  // The version columns read the installations through the plugin's
  // Kubernetes queries, which need its query client.
  return (
    <QueryClientProvider>
      <InstallationsPageContent {...props} />
    </QueryClientProvider>
  );
}

function InstallationsPageContent(props: InstallationsPageProps) {
  const {
    tableOptions = {
      padding: 'dense',
      pageSize: 50,
      emptyRowsWhenPaging: false,
    },
    emptyContent,
    columnHooks = NO_COLUMN_HOOKS,
  } = props;

  // The columns of other plugins: the platform-capabilities plugin's, one
  // per capability with its state on the installation.
  const contributed = useContributedColumns(columnHooks);
  // Each management cluster's Kubernetes version and release, read live
  // from the installation: the catalog entities carry no version.
  const versionColumns = useManagementClusterVersionColumns();
  const columnsFunc: CatalogTableColumnsFunc = useCallback(
    context => [
      ...baseColumns(context),
      ...versionColumns,
      ...contributed.flatMap(c => c.columns),
    ],
    // Each contributing hook memoizes its own columns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [versionColumns, ...contributed.map(c => c.columns)],
  );

  return (
    <Content>
      {contributed.map((c, i) => (
        <Fragment key={i}>{c.notice}</Fragment>
      ))}
      <EntityListProvider>
        <CatalogFilterLayout>
          <CatalogFilterLayout.Filters>
            <EntityKindPicker initialFilter="resource" hidden />
            <EntityTypePicker initialFilter="installation" hidden />
            <EntityCustomerPicker />
            <EntityProviderPicker />
            <EntityPipelinePicker />
          </CatalogFilterLayout.Filters>
          <CatalogFilterLayout.Content>
            <CustomCatalogTable
              columns={columnsFunc}
              tableOptions={tableOptions}
              emptyContent={emptyContent}
            />
          </CatalogFilterLayout.Content>
        </CatalogFilterLayout>
      </EntityListProvider>
    </Content>
  );
}
