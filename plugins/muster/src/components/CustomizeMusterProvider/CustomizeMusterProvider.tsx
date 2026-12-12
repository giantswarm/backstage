import { type ReactNode, useMemo } from 'react';
import type { RouteTabCount } from '@giantswarm/backstage-plugin-ui-react';
import {
  isPlatformRow,
  serverPageRows,
} from '@giantswarm/backstage-plugin-muster-react';
import { MusterProviders } from '../MusterProviders';
import { useMusterInstance } from '../MusterInstanceProvider';
import { usePlatformConnectorsShown } from '../PlatformConnectorsMenu';

/** What the Customize screen's tab strip counts; `'loading'` while loading. */
export type MusterCustomizeCounts = {
  connectors?: RouteTabCount;
  workflows?: RouteTabCount;
};

const LOADING: Required<MusterCustomizeCounts> = {
  connectors: 'loading',
  workflows: 'loading',
};

/**
 * The connectors the Connectors tab lists (one per server family and singular
 * server; muster, where it runs, and the platform's own connectors only while
 * the tab shows them, `usePlatformConnectorsShown`) and the workflows of the
 * active muster. Must be called inside a `CustomizeMusterProvider`, under the
 * router.
 */
export function useMusterCustomizeCounts(): MusterCustomizeCounts {
  const {
    mcpServers,
    workflows,
    isLoading,
    isLoadingWorkflows,
    activeInstallation,
  } = useMusterInstance();
  const [platformShown] = usePlatformConnectorsShown();
  const withMuster = activeInstallation !== undefined;
  const connectors = useMemo(
    () =>
      serverPageRows(mcpServers).filter(row =>
        isPlatformRow(row)
          ? // muster itself counts only where it runs: without a muster
            // installation the list does not show it.
            platformShown && (row.kind !== 'core' || withMuster)
          : true,
      ).length,
    [mcpServers, platformShown, withMuster],
  );
  if (isLoading) {
    return LOADING;
  }
  return {
    connectors,
    // A separate read: the servers can land first, and a 0 meanwhile would
    // jump to the real number.
    workflows: isLoadingWorkflows ? 'loading' : workflows.length,
  };
}

/**
 * The muster state the shell's Customize screen reads: the active muster
 * installation, its servers and its workflows. The children render inside
 * muster's query client.
 */
export function CustomizeMusterProvider({ children }: { children: ReactNode }) {
  return <MusterProviders>{children}</MusterProviders>;
}
