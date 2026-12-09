import { act } from '@testing-library/react';
import {
  renderInTestApp,
  TestApiProvider,
} from '@backstage/frontend-test-utils';
import { ConfigReader } from '@backstage/config';
import { OAuth2, type OAuth2Session } from '@backstage/core-app-api';
import {
  configApiRef,
  errorApiRef,
  SessionState,
} from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import {
  gsAuthProvidersApiRef,
  type AuthApi,
} from '@giantswarm/backstage-plugin-gs-react';
import { getOIDCScopes } from '../../apis/auth/scopes';
import { ClusterAccessStatusStore } from '../../apis/clusterAccessStatus';
import { clusterAccessStatusApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { MutedInstallationsStore } from '../../apis/mutedInstallations';
import { mutedInstallationsApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { managementClustersApiRef } from '../../apis/managementClusters';
import { ClusterAccessConnector } from './ClusterAccessConnector';

const KUBERNETES_SCOPE = 'audience:server:client_id:dex-k8s-authenticator';

/** The browser probes every installation itself. */
const BROWSER_PROBE_CONFIG = new ConfigReader({
  gs: {
    clusterAccess: { readOnServer: false },
    auth: { extraScopes: [KUBERNETES_SCOPE] },
  },
});

/** Never asked while the browser probes. */
const managementClustersApi = {
  getAccess: jest.fn(async () => {
    throw new Error('asked the backend with readOnServer off');
  }),
  getVersions: jest.fn(),
};

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

function fakeMainAuthApi() {
  const listeners: Array<(state: SessionState) => void> = [];
  let token: string | undefined = 'main-token';
  return {
    getIdToken: jest.fn(async () => token),
    getAccessToken: jest.fn(async () => token),
    sessionState$: () => ({
      subscribe: (listener: (state: SessionState) => void) => {
        listeners.push(listener);
        return { unsubscribe: () => {} };
      },
    }),
    expire: () => {
      token = undefined;
    },
    signIn: () => {
      token = 'main-token';
      listeners.forEach(listener => listener(SessionState.SignedIn));
    },
  };
}

async function renderConnector(
  kubernetesApi: { proxy: jest.Mock },
  mainAuthApi:
    | Pick<AuthApi, 'getIdToken' | 'getAccessToken' | 'sessionState$'>
    | ReturnType<typeof fakeMainAuthApi>,
) {
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [errorApiRef, { post: jest.fn(), error$: jest.fn() }],
        [configApiRef, BROWSER_PROBE_CONFIG],
        [managementClustersApiRef, managementClustersApi],
        [kubernetesApiRef, kubernetesApi as any],
        [
          gsAuthProvidersApiRef,
          {
            ensureInitialized: () => Promise.resolve(),
            getBrokerCoveredInstallations: () => ['alpha', 'beta'],
            getKubernetesAuthApis: () => ({}),
            getProviders: () => [],
            getMainAuthApi: () => mainAuthApi,
          } as any,
        ],
        [clusterAccessStatusApiRef, ClusterAccessStatusStore.create()],
        [mutedInstallationsApiRef, MutedInstallationsStore.create()],
      ]}
    >
      <ClusterAccessConnector />
    </TestApiProvider>,
  );
}

describe('ClusterAccessConnector with an expired main session', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('probes nothing and asks the main session once per tick while it is gone', async () => {
    const kubernetesApi = {
      proxy: jest.fn(async () => ({ ok: true, status: 200 })),
    };
    const mainAuthApi = fakeMainAuthApi();
    await renderConnector(kubernetesApi, mainAuthApi);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(kubernetesApi.proxy).toHaveBeenCalledTimes(2);

    mainAuthApi.expire();
    kubernetesApi.proxy.mockClear();
    mainAuthApi.getAccessToken.mockClear();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS * 2);
    });

    expect(kubernetesApi.proxy).not.toHaveBeenCalled();
    expect(mainAuthApi.getAccessToken).toHaveBeenCalledTimes(2);
    expect(mainAuthApi.getAccessToken).toHaveBeenCalledWith(
      expect.arrayContaining([KUBERNETES_SCOPE]),
      { optional: true },
    );
  });

  it('refreshes once per tick when the Kubernetes-scoped session is gone but the default session remains', async () => {
    const mainAuthApi = fakeMainAuthApi();
    const refresh = jest.fn(async () => undefined);
    mainAuthApi.getAccessToken.mockImplementation(
      async (...parameters: unknown[]) => {
        const [scopes] = parameters as [string[]];
        return scopes.includes(KUBERNETES_SCOPE) ? refresh() : 'main-token';
      },
    );
    const kubernetesApi = {
      proxy: jest.fn(async () => ({ ok: true, status: 200 })),
    };
    await renderConnector(kubernetesApi, mainAuthApi);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(kubernetesApi.proxy).not.toHaveBeenCalled();
    expect(await mainAuthApi.getIdToken()).toBe('main-token');

    for (let tick = 2; tick <= 4; tick++) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS);
      });
      expect(refresh).toHaveBeenCalledTimes(tick);
      expect(kubernetesApi.proxy).not.toHaveBeenCalled();
    }
  });

  it('resumes probing as soon as the person signs in again', async () => {
    const kubernetesApi = {
      proxy: jest.fn(async () => ({ ok: true, status: 200 })),
    };
    const mainAuthApi = fakeMainAuthApi();
    await renderConnector(kubernetesApi, mainAuthApi);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    mainAuthApi.expire();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS);
    });
    kubernetesApi.proxy.mockClear();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS);
    });
    expect(kubernetesApi.proxy).not.toHaveBeenCalled();

    await act(async () => {
      mainAuthApi.signIn();
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(kubernetesApi.proxy).toHaveBeenCalledTimes(2);
  });

  it('uses the upstream OAuth scope check when a fresh cached session has only openid', async () => {
    const session: OAuth2Session = {
      providerInfo: {
        accessToken: 'access-token',
        idToken: 'id-token',
        scopes: new Set(['openid']),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
      profile: {},
    };
    const refreshSession = jest
      .fn()
      .mockResolvedValueOnce(session)
      .mockRejectedValue(new Error('Refresh refused'));
    const createSession = jest.fn();
    const authApi = OAuth2.create({
      authConnector: {
        refreshSession,
        createSession,
        removeSession: jest.fn(),
      },
      defaultScopes: getOIDCScopes(BROWSER_PROBE_CONFIG),
    });
    expect(await authApi.getIdToken({ optional: true })).toBe('id-token');
    const kubernetesApi = {
      proxy: jest.fn(async () => ({ ok: true, status: 200 })),
    };
    await renderConnector(kubernetesApi, authApi);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(kubernetesApi.proxy).not.toHaveBeenCalled();
    expect(refreshSession).toHaveBeenCalledTimes(2);
    expect(refreshSession).toHaveBeenLastCalledWith({
      scopes: new Set(getOIDCScopes(BROWSER_PROBE_CONFIG)),
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS);
    });
    expect(refreshSession).toHaveBeenCalledTimes(3);
    expect(kubernetesApi.proxy).not.toHaveBeenCalled();
    expect(createSession).not.toHaveBeenCalled();
  });

  it('does not retry a probe whose token could not be had', async () => {
    const sessionExpired = new Error('Your session expired, sign in again.');
    const kubernetesApi = {
      proxy: jest.fn(async () => {
        throw sessionExpired;
      }),
    };
    await renderConnector(kubernetesApi, fakeMainAuthApi());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });

    expect(kubernetesApi.proxy).toHaveBeenCalledTimes(2);
  });
});
