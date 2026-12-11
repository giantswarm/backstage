import { type ReactNode, useMemo } from 'react';
import type { RouteTabCount } from '@giantswarm/backstage-plugin-ui-react';
import {
  isPlatformRow,
  serverPageRows,
} from '@giantswarm/backstage-plugin-muster-react';
import { MusterProviders } from '../MusterProviders';
import { useMusterInstance } from '../MusterInstanceProvider';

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
 * The connectors the Connectors tab lists at first (one per server family and
 * singular server; muster and the platform's own connectors wait behind its
 * switch, `isPlatformRow`, so they are not counted) and the workflows of the
 * active muster. Must be called inside a `CustomizeMusterProvider`.
 */
export function useMusterCustomizeCounts(): MusterCustomizeCounts {
  const { mcpServers, workflows, isLoading, isLoadingWorkflows } =
    useMusterInstance();
  const connectors = useMemo(
    () => serverPageRows(mcpServers).filter(row => !isPlatformRow(row)).length,
    [mcpServers],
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
