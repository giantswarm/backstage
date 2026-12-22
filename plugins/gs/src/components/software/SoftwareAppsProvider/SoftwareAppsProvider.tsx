import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
} from 'react';
import { ErrorsProvider } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  type RouteTabCount,
  useTableColumns,
} from '@giantswarm/backstage-plugin-ui-react';
import { useMainSessionEnd } from '@giantswarm/backstage-plugin-gs-react';
import {
  type InstallationScope,
  useInstallationScope,
} from '../../hooks/useInstallationScope';
import {
  DeploymentsDataProvider,
  useDeploymentsData,
} from '../../deployments/DeploymentsDataProvider';
import { QueryClientProvider } from '../../QueryClientProvider';
import {
  type SoftwareAppColumn,
  visibleAppColumnsOf,
} from '../SoftwareAppsPanel/softwareAppColumns';

/** Where the list keeps a person's columns, per browser. */
export const SOFTWARE_APPS_TABLE_ID = 'software-apps';

/**
 * What the list can say about its apps as a whole:
 * - `loading`: no answer yet;
 * - `session-ended`: the portal session ended, so nothing can be read;
 * - `installations-failed`: the list of environments could not be read;
 * - `no-installations`: no environment is configured or switched on;
 * - `failed`: no app to show and an environment could not be read;
 * - `empty`: every environment answered, and none has an app;
 * - `ready`: there are apps to show.
 */
export type SoftwareAppsStatus =
  | 'loading'
  | 'session-ended'
  | 'installations-failed'
  | 'no-installations'
  | 'failed'
  | 'empty'
  | 'ready';

type SoftwareAppsState = {
  status: SoftwareAppsStatus;
  /** Why the list of environments could not be read, in `installations-failed`. */
  installationsError?: Error;
  /** Reads the list of environments again. */
  retryInstallations: () => void;
  /** The environments the apps are read from, once they are known. */
  installations: string[];
  visibleColumns: SoftwareAppColumn[];
  setVisibleColumns: (columns: string[]) => void;
};

const SoftwareAppsContext = createContext<SoftwareAppsState | undefined>(
  undefined,
);

export function useSoftwareAppsState(): SoftwareAppsState {
  const value = useContext(SoftwareAppsContext);
  if (!value) {
    throw new Error(
      'useSoftwareAppsState must be used inside a SoftwareAppsProvider',
    );
  }
  return value;
}

function SoftwareAppsStatusProvider({
  scope,
  children,
}: {
  scope: InstallationScope;
  children: ReactNode;
}) {
  const { data, isLoading, unlistedInstallations } = useDeploymentsData();
  const sessionEnd = useMainSessionEnd();
  const { visibleColumns: saved, saveVisibleColumns } = useTableColumns(
    SOFTWARE_APPS_TABLE_ID,
  );
  const visibleColumns = useMemo(() => visibleAppColumnsOf(saved), [saved]);
  const setVisibleColumns = useCallback(
    (columns: string[]) => saveVisibleColumns(['name', ...columns]),
    [saveVisibleColumns],
  );

  let status: SoftwareAppsStatus;
  if (data.length > 0) {
    status = 'ready';
  } else if (sessionEnd) {
    status = 'session-ended';
  } else if (scope.error) {
    status = 'installations-failed';
  } else if (scope.isResolving) {
    status = 'loading';
  } else if (scope.installations.length === 0) {
    status = 'no-installations';
  } else if (isLoading) {
    status = 'loading';
  } else if (unlistedInstallations.length > 0) {
    status = 'failed';
  } else {
    status = 'empty';
  }

  const value = useMemo(
    () => ({
      status,
      installationsError: scope.error,
      retryInstallations: scope.retry,
      installations: scope.installations,
      visibleColumns,
      setVisibleColumns,
    }),
    [
      status,
      scope.error,
      scope.retry,
      scope.installations,
      visibleColumns,
      setVisibleColumns,
    ],
  );

  return (
    <SoftwareAppsContext.Provider value={value}>
      {children}
    </SoftwareAppsContext.Provider>
  );
}

function SoftwareAppsScope({ children }: { children: ReactNode }) {
  const scope = useInstallationScope();
  return (
    // The installations go in as a prop, so the provider reads them from its
    // first render: an effect would leave one commit with no installation
    // and nothing loading, which read as "no apps".
    <DeploymentsDataProvider
      installations={scope.isResolving ? [] : scope.installations}
      variant="software"
    >
      <SoftwareAppsStatusProvider scope={scope}>
        {children}
      </SoftwareAppsStatusProvider>
    </DeploymentsDataProvider>
  );
}

/**
 * The data of the shell's Apps list, for the Software page to mount above
 * its routes, so the Apps tab's count and its list read once: the legacy
 * Deployments list's provider (`DeploymentsDataProvider`) over every
 * reachable installation, with the same sources (Apps, HelmReleases and
 * their OCIRepositories, the workloads Mimir reports, the catalog's
 * components). The list names its failed reads itself
 * (`unlistedInstallations`), so the classic error boxes are not drawn.
 */
export function SoftwareAppsProvider({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider>
      <ErrorsProvider ignoreError={hideClassicErrors}>
        <SoftwareAppsScope>{children}</SoftwareAppsScope>
      </ErrorsProvider>
    </QueryClientProvider>
  );
}

function hideClassicErrors(): boolean {
  return true;
}

/**
 * The Apps tab's count: `'loading'` until the list has its answer, the
 * number of apps once it has, and left out where 0 would claim there are
 * none although they could not be read.
 */
export function useSoftwareAppsCount(): RouteTabCount | undefined {
  const { data } = useDeploymentsData();
  const { status } = useSoftwareAppsState();
  switch (status) {
    case 'loading':
      return 'loading';
    case 'ready':
    case 'empty':
    case 'no-installations':
      return data.length;
    default:
      return undefined;
  }
}
