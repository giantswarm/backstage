import { act, waitFor } from '@testing-library/react';
import {
  renderInTestApp,
  TestApiProvider,
} from '@backstage/frontend-test-utils';
import { ConfigReader } from '@backstage/config';
import { configApiRef, errorApiRef } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { gsAuthProvidersApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { ClusterAccessStatusStore } from '../../apis/clusterAccessStatus';
import { clusterAccessStatusApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { MutedInstallationsStore } from '../../apis/mutedInstallations';
import { mutedInstallationsApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { managementClustersApiRef } from '../../apis/managementClusters';
import { ClusterAccessConnector } from './ClusterAccessConnector';

/** The browser probes every installation itself. */
const BROWSER_PROBE_CONFIG = new ConfigReader({
  gs: { clusterAccess: { readOnServer: false } },
});

/** Never asked while the browser probes. */
const managementClustersApi = {
  getAccess: jest.fn(async () => {
    throw new Error('asked the backend with readOnServer off');
  }),
  getVersions: jest.fn(),
};

function fakeAuthProviders(broker: string[]) {
  return {
    ensureInitialized: () => Promise.resolve(),
    getBrokerCoveredInstallations: () => broker,
    getKubernetesAuthApis: () => ({}),
    getProviders: () => [],
    getMainAuthApi: () => ({
      getIdToken: () => Promise.resolve('main-token'),
      getAccessToken: () => Promise.resolve('main-token'),
      sessionState$: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
    }),
  } as any;
}

function stateByInstallation(store: ClusterAccessStatusStore) {
  return Object.fromEntries(
    store.getSnapshot().map(entry => [entry.installation, entry.state]),
  );
}

describe('ClusterAccessConnector', () => {
  beforeEach(() => window.localStorage.clear());

  it('does not reset already-healthy installations to connecting when another is muted', async () => {
    const statusApi =
      ClusterAccessStatusStore.create() as ClusterAccessStatusStore;
    const mutedApi = MutedInstallationsStore.create();
    const kubernetesApi = {
      proxy: jest.fn(async () => ({ ok: true, status: 200 })),
    } as any;

    await renderInTestApp(
      <TestApiProvider
        apis={[
          [errorApiRef, { post: jest.fn(), error$: jest.fn() }],
          [configApiRef, BROWSER_PROBE_CONFIG],
          [managementClustersApiRef, managementClustersApi],
          [configApiRef, BROWSER_PROBE_CONFIG],
          [managementClustersApiRef, managementClustersApi],
          [kubernetesApiRef, kubernetesApi],
          [gsAuthProvidersApiRef, fakeAuthProviders(['alpha', 'beta'])],
          [clusterAccessStatusApiRef, statusApi],
          [mutedInstallationsApiRef, mutedApi],
        ]}
      >
        <ClusterAccessConnector />
      </TestApiProvider>,
    );

    // Both installations probe healthy.
    await waitFor(() =>
      expect(stateByInstallation(statusApi)).toEqual({
        alpha: 'healthy',
        beta: 'healthy',
      }),
    );

    // From here on, muting one installation must not re-seed the other back to
    // "connecting" (the reported grey-flicker regression).
    const recordConnecting = jest.spyOn(statusApi, 'recordConnecting');

    act(() => {
      mutedApi.setMuted('alpha', true);
    });

    // alpha drops off the status set; beta stays put and healthy.
    await waitFor(() =>
      expect(statusApi.getSnapshot().map(e => e.installation)).toEqual([
        'beta',
      ]),
    );
    expect(recordConnecting).not.toHaveBeenCalledWith('beta');
    expect(stateByInstallation(statusApi)).toEqual({ beta: 'healthy' });
    expect(managementClustersApi.getAccess).not.toHaveBeenCalled();
  });
});
