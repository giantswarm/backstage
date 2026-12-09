import { act, waitFor } from '@testing-library/react';
import {
  renderInTestApp,
  TestApiProvider,
} from '@backstage/frontend-test-utils';
import { ConfigReader } from '@backstage/config';
import { configApiRef, errorApiRef } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { FleetAccessResponse } from '@giantswarm/backstage-plugin-gs-common';
import { gsAuthProvidersApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { ClusterAccessStatusStore } from '../../apis/clusterAccessStatus';
import { clusterAccessStatusApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { managementClustersApiRef } from '../../apis/managementClusters';
import { MutedInstallationsStore } from '../../apis/mutedInstallations';
import { mutedInstallationsApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { ClusterAccessConnector } from './ClusterAccessConnector';
import { CONNECTING_REFETCH_MS } from './useServerAccess';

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

function entries(store: ClusterAccessStatusStore) {
  return Object.fromEntries(
    store
      .getSnapshot()
      .map(({ installation, state, reason }) => [
        installation,
        reason ? `${state}: ${reason}` : state,
      ]),
  );
}

async function renderConnector(
  getAccess: jest.Mock<Promise<FleetAccessResponse>, []>,
  broker = ['alpha', 'beta', 'gamma'],
) {
  const statusApi =
    ClusterAccessStatusStore.create() as ClusterAccessStatusStore;
  const kubernetesApi = {
    proxy: jest.fn(async () => ({ ok: true, status: 200 })),
  };
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [errorApiRef, { post: jest.fn(), error$: jest.fn() }],
        [configApiRef, new ConfigReader({})],
        [kubernetesApiRef, kubernetesApi as any],
        [gsAuthProvidersApiRef, fakeAuthProviders(broker)],
        [clusterAccessStatusApiRef, statusApi],
        [mutedInstallationsApiRef, MutedInstallationsStore.create()],
        [managementClustersApiRef, { getAccess, getVersions: jest.fn() }],
      ]}
    >
      <ClusterAccessConnector />
    </TestApiProvider>,
  );
  return { statusApi, kubernetesApi };
}

describe('ClusterAccessConnector reading access on the server', () => {
  beforeEach(() => window.localStorage.clear());

  it('makes one fleet access call and no browser probe for a covered fleet', async () => {
    const getAccess = jest.fn(async () => ({
      installations: {
        alpha: { state: 'healthy' as const },
        beta: { state: 'degraded' as const, reason: 'Timed out' },
        gamma: { state: 'session-expired' as const, reason: 'Not signed in' },
      },
      readInBrowser: [],
    }));

    const { statusApi, kubernetesApi } = await renderConnector(getAccess);

    await waitFor(() =>
      expect(entries(statusApi)).toEqual({
        alpha: 'healthy',
        beta: 'degraded: Timed out',
        gamma: 'session-expired: Not signed in',
      }),
    );
    expect(getAccess).toHaveBeenCalledTimes(1);
    expect(kubernetesApi.proxy).not.toHaveBeenCalled();
  });

  it('probes in the browser only what the answer leaves out', async () => {
    const getAccess = jest.fn(async () => ({
      installations: { alpha: { state: 'healthy' as const } },
      readInBrowser: ['beta'],
    }));

    const { statusApi, kubernetesApi } = await renderConnector(getAccess, [
      'alpha',
      'beta',
    ]);

    await waitFor(() =>
      expect(entries(statusApi)).toEqual({ alpha: 'healthy', beta: 'healthy' }),
    );
    expect(kubernetesApi.proxy).toHaveBeenCalledTimes(1);
    expect(kubernetesApi.proxy).toHaveBeenCalledWith(
      expect.objectContaining({ clusterName: 'beta', path: '/version' }),
    );
  });

  it('falls back to the browser probe when the backend cannot answer', async () => {
    const getAccess = jest.fn(async (): Promise<FleetAccessResponse> => {
      throw new Error('HTTP 500');
    });

    const { statusApi, kubernetesApi } = await renderConnector(getAccess, [
      'alpha',
      'beta',
    ]);

    await waitFor(() =>
      expect(entries(statusApi)).toEqual({ alpha: 'healthy', beta: 'healthy' }),
    );
    expect(kubernetesApi.proxy).toHaveBeenCalledTimes(2);
  });

  it('asks again while an installation is connecting, without greying out a settled one', async () => {
    jest.useFakeTimers();
    try {
      const getAccess = jest
        .fn<Promise<FleetAccessResponse>, []>()
        .mockResolvedValueOnce({
          installations: {
            alpha: { state: 'healthy' },
            beta: { state: 'connecting' },
          },
          readInBrowser: [],
        })
        .mockResolvedValue({
          installations: {
            alpha: { state: 'connecting' },
            beta: { state: 'healthy' },
          },
          readInBrowser: [],
        });

      const { statusApi, kubernetesApi } = await renderConnector(getAccess, [
        'alpha',
        'beta',
      ]);
      // Long enough for the persisted cache to restore and the first answer
      // to land, well short of the next ask.
      for (let step = 0; step < 10; step++) {
        await act(async () => {
          await jest.advanceTimersByTimeAsync(10);
        });
      }
      expect(getAccess).toHaveBeenCalledTimes(1);
      expect(entries(statusApi)).toEqual({
        alpha: 'healthy',
        beta: 'connecting',
      });

      await act(async () => {
        await jest.advanceTimersByTimeAsync(CONNECTING_REFETCH_MS);
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10);
      });

      expect(getAccess).toHaveBeenCalledTimes(2);
      expect(entries(statusApi)).toEqual({ alpha: 'healthy', beta: 'healthy' });
      expect(kubernetesApi.proxy).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
