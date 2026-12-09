import { ReactNode } from 'react';
import { CompoundEntityRef, Entity } from '@backstage/catalog-model';
import { TableColumn } from '@backstage/core-components';
import {
  createExtensionBlueprint,
  createExtensionDataRef,
} from '@backstage/frontend-plugin-api';

/**
 * A row of the Installations table: the shape of `CatalogTableRow` of
 * `@backstage/plugin-catalog`, written out because a library does not import
 * a frontend plugin. The page's type check fails if the two drift apart.
 */
export interface InstallationRow {
  entity: Entity;
  resolved: {
    name: string;
    entityRef: string;
    partOfSystemRelationTitle?: string;
    partOfSystemRelations: CompoundEntityRef[];
    ownedByRelationsTitle?: string;
    ownedByRelations: CompoundEntityRef[];
  };
}

/** Columns another plugin adds to the Installations table. */
export interface InstallationColumns {
  /** Appended after the table's own columns, in order. */
  columns: TableColumn<InstallationRow>[];
  /** What to show above the table, such as the error of the columns' source. */
  notice?: ReactNode;
}

/**
 * A hook returning the columns. The page calls every attached hook on each
 * render, in the order the app attached them: the set is fixed when the app
 * starts, so the order of the hooks never changes.
 */
export type UseInstallationColumns = () => InstallationColumns;

export const installationColumnsDataRef =
  createExtensionDataRef<UseInstallationColumns>().with({
    id: 'gs.installation-columns.hook',
  });

/**
 * Adds columns to the Installations page of the gs plugin
 * (`page:gs/installations`, input `columns`). A deployment without the
 * contributing plugin shows the table without them.
 */
export const InstallationColumnsBlueprint = createExtensionBlueprint({
  kind: 'installation-columns',
  attachTo: { id: 'page:gs/installations', input: 'columns' },
  output: [installationColumnsDataRef],
  dataRefs: { hook: installationColumnsDataRef },
  factory(params: { useColumns: UseInstallationColumns }) {
    return [installationColumnsDataRef(params.useColumns)];
  },
});
