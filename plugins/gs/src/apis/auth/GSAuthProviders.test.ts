import { ConfigApi, OAuthRequestApi } from '@backstage/core-plugin-api';
import { openLoginPopup } from '@backstage/core-app-api';
import { GSAuthProviders } from './GSAuthProviders';
import { SIGN_IN_CONNECTOR_STORAGE_KEY } from './signInConnectorMemory';
import { LOGIN_REQUESTED_BY_ATTRIBUTE } from './loginRequestCaller';
import { DiscoveryApiClient } from '../discovery/DiscoveryApiClient';
import { InstallationConfig } from '../installations';
import { ClusterAccessStatusApi } from '../clusterAccessStatus';
import { Config, ConfigReader } from '@backstage/config';
import { SESSION_EXPIRED_MESSAGE } from '@giantswarm/backstage-plugin-kubernetes-react';
import { SUBJECT_TOKEN_HEADER } from '@giantswarm/backstage-plugin-gs-common';
import { ExternalUrlConsentManager } from '@giantswarm/backstage-plugin-ui-react';

jest.mock('@backstage/core-app-api', () => ({
  ...jest.requireActual('@backstage/core-app-api'),
  openLoginPopup: jest.fn(),
}));

// Replace the module-level signed-in config source so the test drives what
// `ensureInitialized()` sees (and can make it reject on demand).
jest.mock('@giantswarm/backstage-plugin-gs-react', () => {
  const actual = jest.requireActual('@giantswarm/backstage-plugin-gs-react');
  return { ...actual, getSignedInConfig: jest.fn() };
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getSignedInConfig } =
  require('@giantswarm/backstage-plugin-gs-react') as {
    getSignedInConfig: jest.Mock<Promise<Config>>;
  };

/** A signed-in config that carries exactly these installations. */
function signedInConfig(installations: InstallationConfig[]): Config {
  return new ConfigReader({
    gs: {
      installations: Object.fromEntries(
        installations.map(({ name, ...rest }) => [name, rest]),
      ),
    },
  });
}

const configApi = {
  // No main provider, no broker: keeps getProviders returning exactly the
  // built per-installation providers, and avoids the broker filter.
  getOptionalString: jest.fn().mockReturnValue(undefined),
  getOptionalConfig: jest.fn().mockReturnValue(undefined),
  getOptionalStringArray: jest.fn().mockReturnValue(undefined),
  getString: jest.fn().mockReturnValue('http://backend'),
  getOptionalBoolean: jest.fn().mockReturnValue(false),
} as unknown as ConfigApi;

const oauthRequestApi: OAuthRequestApi = {
  createAuthRequester: jest.fn(() => jest.fn()),
  authRequest$: jest.fn(),
};

const discoveryApi = {
  getBaseUrl: jest.fn().mockResolvedValue('http://backend/api/auth'),
} as unknown as DiscoveryApiClient;

function createApi() {
  return GSAuthProviders.create({
    externalUrlConsentApi: new ExternalUrlConsentManager(jest.fn()),
    configApi,
    discoveryApi,
    oauthRequestApi,
  });
}

describe('GSAuthProviders.ensureInitialized', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    getSignedInConfig.mockReset();
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('skips malformed installation entries and still builds the valid ones', async () => {
    getSignedInConfig.mockResolvedValue(
      signedInConfig([
        {
          name: 'valid',
          authProvider: 'oidc',
          oidcTokenProvider: 'oidc-valid',
        },
        // Non-oidc auth provider -> skipped.
        { name: 'bad-auth', authProvider: 'saml', oidcTokenProvider: 'oidc-x' },
        // Missing oidcTokenProvider -> skipped.
        { name: 'bad-missing', authProvider: 'oidc' },
        // oidcTokenProvider without the `oidc-` prefix -> skipped.
        {
          name: 'bad-prefix',
          authProvider: 'oidc',
          oidcTokenProvider: 'weird',
        },
      ]),
    );

    const api = createApi();
    await api.ensureInitialized();

    const providerNames = api.getProviders().map(p => p.providerName);
    expect(providerNames).toEqual(['oidc-valid']);
    // One warning per skipped entry.
    expect(warnSpy).toHaveBeenCalledTimes(3);
  });

  it('does not latch a rejected promise: a later call retries and succeeds', async () => {
    getSignedInConfig
      .mockRejectedValueOnce(new Error('signed-in config source failed'))
      .mockResolvedValueOnce(
        signedInConfig([
          {
            name: 'valid',
            authProvider: 'oidc',
            oidcTokenProvider: 'oidc-valid',
          },
        ]),
      );

    const api = createApi();

    // First init rejects (transient failure).
    await expect(api.ensureInitialized()).rejects.toThrow(
      'signed-in config source failed',
    );

    // A later call must NOT re-await the cached rejection -- it retries.
    await expect(api.ensureInitialized()).resolves.toBeUndefined();
    expect(getSignedInConfig).toHaveBeenCalledTimes(2);
    expect(api.getProviders().map(p => p.providerName)).toEqual(['oidc-valid']);
  });
});

describe('GSAuthProviders.getFallbackSignInAuthApi', () => {
  function createApiWithConfig(values: Record<string, string | undefined>) {
    const scopedConfigApi = {
      ...configApi,
      getOptionalString: jest.fn((key: string) => values[key]),
    } as unknown as ConfigApi;
    return GSAuthProviders.create({
      externalUrlConsentApi: new ExternalUrlConsentManager(jest.fn()),
      configApi: scopedConfigApi,
      discoveryApi,
      oauthRequestApi,
    });
  }

  it('throws while no fallback connector is configured', () => {
    const api = createApiWithConfig({ 'gs.authProvider': 'oidc-gazelle' });

    expect(() => api.getFallbackSignInAuthApi()).toThrow(
      /gs.signInFallbackProvider.connectorId/,
    );
  });

  it('builds one pinned sign-in API next to the main one', () => {
    const api = createApiWithConfig({
      'gs.authProvider': 'oidc-gazelle',
      'gs.signInFallbackProvider.connectorId': 'giantswarm-ad',
    });

    const fallback = api.getFallbackSignInAuthApi();

    expect(fallback).toBeDefined();
    expect(fallback).not.toBe(api.getMainAuthApi());
    // memoized: the login page and its session pickup share one instance
    expect(api.getFallbackSignInAuthApi()).toBe(fallback);
  });
});

describe('GSAuthProviders sign-in connector memory', () => {
  const scope = 'openid profile email groups offline_access';
  // What the auth backend posts back to the opener once Dex has signed the
  // person in: the provider session plus the Backstage identity.
  const popupPayload = {
    providerInfo: {
      idToken: 'dex-id-token',
      accessToken: 'dex-access-token',
      scope,
      expiresInSeconds: 3600,
    },
    backstageIdentity: {
      token: 'backstage-token',
      identity: {
        type: 'user',
        userEntityRef: 'user:default/someone',
        ownershipEntityRefs: [],
      },
      expiresInSeconds: 3600,
    },
    profile: {},
  };

  // The person confirms the login dialog right away.
  const confirmingOauthRequestApi = {
    createAuthRequester: jest.fn(
      ({ onAuthRequest }: { onAuthRequest: (s: Set<string>) => unknown }) =>
        (scopes: Set<string>) =>
          onAuthRequest(scopes),
    ),
    authRequest$: jest.fn(),
  } as unknown as OAuthRequestApi;

  function createSignInApi(values: Record<string, string | undefined>) {
    const scopedConfigApi = {
      ...configApi,
      getOptionalString: jest.fn((key: string) => values[key]),
    } as unknown as ConfigApi;
    return GSAuthProviders.create({
      externalUrlConsentApi: new ExternalUrlConsentManager(jest.fn()),
      configApi: scopedConfigApi,
      discoveryApi,
      oauthRequestApi: confirmingOauthRequestApi,
    });
  }

  function popupQuery(call: number): URLSearchParams {
    const { url } = (openLoginPopup as jest.Mock).mock.calls[call][0];
    return new URL(url).searchParams;
  }

  function startPath(call: number): string {
    const { url } = (openLoginPopup as jest.Mock).mock.calls[call][0];
    return new URL(url).pathname;
  }

  beforeEach(() => {
    window.localStorage.clear();
    getSignedInConfig.mockReset();
    (openLoginPopup as jest.Mock).mockReset();
    (openLoginPopup as jest.Mock).mockResolvedValue(popupPayload);
    // The refresh cookie is gone: every `/refresh` fails, sign-out succeeds.
    jest.spyOn(global, 'fetch').mockImplementation(async input => {
      const url = String(input);
      if (url.includes('/refresh')) {
        return new Response('', { status: 401, statusText: 'Unauthorized' });
      }
      if (url.includes('/logout')) {
        return new Response('', { status: 200 });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('remembers a fallback-card sign-in and reuses it for the main API re-login popup', async () => {
    const api = createSignInApi({
      'gs.authProvider': 'oidc-gazelle',
      'gs.signInFallbackProvider.connectorId': 'giantswarm-ad',
    });

    // The login page's fallback card.
    const identity = await api
      .getFallbackSignInAuthApi()
      .getBackstageIdentity({ instantPopup: true });

    expect(identity?.token).toBe('backstage-token');
    expect(startPath(0)).toBe('/api/auth/oidc-gazelle/start');
    expect(popupQuery(0).get('connector_id')).toBe('giantswarm-ad');
    expect(window.localStorage.getItem(SIGN_IN_CONNECTOR_STORAGE_KEY)).toBe(
      'giantswarm-ad',
    );

    // Later, a plugin needs the Dex ID token from the main API, the refresh
    // token is gone, and the person confirms the login dialog.
    const idToken = await api.getMainAuthApi().getIdToken();

    expect(idToken).toBe('dex-id-token');
    expect(openLoginPopup).toHaveBeenCalledTimes(2);
    expect(startPath(1)).toBe('/api/auth/oidc-gazelle/start');
    expect(popupQuery(1).get('connector_id')).toBe('giantswarm-ad');
    expect(popupQuery(1).get('flow')).toBe('popup');
  });

  it('forgets the remembered connector when the main card is picked', async () => {
    window.localStorage.setItem(SIGN_IN_CONNECTOR_STORAGE_KEY, 'giantswarm-ad');
    const api = createSignInApi({
      'gs.authProvider': 'oidc-gazelle',
      'gs.signInFallbackProvider.connectorId': 'giantswarm-ad',
    });

    await api.getMainAuthApi().getBackstageIdentity({ instantPopup: true });

    expect(popupQuery(0).has('connector_id')).toBe(false);
    expect(
      window.localStorage.getItem(SIGN_IN_CONNECTOR_STORAGE_KEY),
    ).toBeNull();
  });

  it('forgets the remembered connector on sign-out', async () => {
    const api = createSignInApi({
      'gs.authProvider': 'oidc-gazelle',
      'gs.signInFallbackProvider.connectorId': 'giantswarm-ad',
    });
    const fallback = api.getFallbackSignInAuthApi();
    await fallback.getBackstageIdentity({ instantPopup: true });
    expect(window.localStorage.getItem(SIGN_IN_CONNECTOR_STORAGE_KEY)).toBe(
      'giantswarm-ad',
    );

    // SignInPage signs out through the API that signed in.
    await fallback.signOut();

    expect(
      window.localStorage.getItem(SIGN_IN_CONNECTOR_STORAGE_KEY),
    ).toBeNull();
  });

  it('keeps per-installation providers out of it', async () => {
    window.localStorage.setItem(SIGN_IN_CONNECTOR_STORAGE_KEY, 'giantswarm-ad');
    getSignedInConfig.mockResolvedValue(
      signedInConfig([
        {
          name: 'golem',
          authProvider: 'oidc',
          oidcTokenProvider: 'oidc-golem',
        },
      ]),
    );
    const api = createSignInApi({ 'gs.authProvider': 'oidc-gazelle' });

    // No broker configured: the installation signs in through its own popup.
    const golem = await api.getKubernetesAuthApi('oidc-golem');
    await golem!.getIdToken();

    expect(startPath(0)).toBe('/api/auth/oidc-golem/start');
    expect(popupQuery(0).has('connector_id')).toBe(false);
    expect(window.localStorage.getItem(SIGN_IN_CONNECTOR_STORAGE_KEY)).toBe(
      'giantswarm-ad',
    );
  });
});

describe('GSAuthProviders.getGithubAuthApi', () => {
  function createApiWithConfig(values: Record<string, string | undefined>) {
    const scopedConfigApi = {
      ...configApi,
      getOptionalString: jest.fn((key: string) => values[key]),
      getString: jest.fn((key: string) => {
        if (key === 'backend.baseUrl') {
          return 'http://backend';
        }
        throw new Error(`unexpected getString(${key})`);
      }),
    } as unknown as ConfigApi;
    return GSAuthProviders.create({
      externalUrlConsentApi: new ExternalUrlConsentManager(jest.fn()),
      configApi: scopedConfigApi,
      discoveryApi,
      oauthRequestApi,
    });
  }

  it('is off without gs.github, so the app keeps the upstream GitHub provider', () => {
    const api = createApiWithConfig({ 'gs.authProvider': 'oidc-gazelle' });
    expect(api.hasGithubAuthApi()).toBe(false);
    expect(api.getGithubAuthApi()).toBeUndefined();
  });

  it('is off without a main login provider (nothing to exchange)', () => {
    const api = createApiWithConfig({ 'gs.github.brokerAudience': 'github' });
    expect(api.hasGithubAuthApi()).toBe(false);
    expect(api.getGithubAuthApi()).toBeUndefined();
  });

  it('builds one GitHub auth API on the grant when gs.github is configured', () => {
    const api = createApiWithConfig({
      'gs.authProvider': 'oidc-gazelle',
      'gs.github.brokerAudience': 'github',
    });
    expect(api.hasGithubAuthApi()).toBe(true);
    const github = api.getGithubAuthApi();
    expect(github).toBeDefined();
    expect(github).not.toBe(api.getMainAuthApi());
    // memoized: ScmAuth, the settings card and the plugins share one session
    expect(api.getGithubAuthApi()).toBe(github);
  });
});

describe('GSAuthProviders cluster token broker coverage', () => {
  const installations = {
    a: { authProvider: 'oidc', oidcTokenProvider: 'oidc-a' },
    b: { authProvider: 'oidc', oidcTokenProvider: 'oidc-b' },
    c: {
      authProvider: 'oidc',
      oidcTokenProvider: 'oidc-c',
      clusterTokenAudience: 'c',
    },
  };

  function createCoverageApi(clusterTokenBroker: object | undefined) {
    getSignedInConfig.mockResolvedValue(
      new ConfigReader({ gs: { installations, clusterTokenBroker } }),
    );
    return GSAuthProviders.create({
      externalUrlConsentApi: new ExternalUrlConsentManager(jest.fn()),
      configApi: {
        ...configApi,
        getOptionalString: jest.fn((key: string) =>
          key === 'gs.authProvider' ? 'oidc-a' : undefined,
        ),
      } as unknown as ConfigApi,
      discoveryApi,
      oauthRequestApi,
    });
  }

  beforeEach(() => {
    getSignedInConfig.mockReset();
  });

  it('covers only the Dex targets when there is no muster broker', async () => {
    const api = createCoverageApi({ targets: { b: {} } });
    await api.ensureInitialized();

    expect(api.getBrokerCoveredInstallations()).toEqual(['b']);
    // clusterTokenAudience alone means nothing without muster: c keeps its
    // own provider entry, b's leaves the settings page.
    expect(api.getProviders().map(p => p.providerName)).toEqual([
      'oidc-a',
      'oidc-c',
    ]);
  });

  it('covers the Dex targets and muster-covered installations together', async () => {
    const api = createCoverageApi({
      tokenUrl: 'https://muster.example.com/oauth/token',
      targets: { b: {} },
    });
    await api.ensureInitialized();

    expect(api.getBrokerCoveredInstallations()).toEqual(['b', 'c']);
    expect(api.getProviders().map(p => p.providerName)).toEqual(['oidc-a']);
  });

  it('exchanges at muster only for the installations it covers', async () => {
    const api = createCoverageApi({
      tokenUrl: 'https://muster.example.com/oauth/token',
    });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(async input => {
        const url = String(input);
        if (url.includes('/oidc-a/refresh')) {
          return new Response(
            JSON.stringify({
              providerInfo: {
                idToken: 'main-id-token',
                accessToken: 'main-access-token',
                scope: 'openid',
                expiresInSeconds: 3600,
              },
              backstageIdentity: {
                token: 'backstage-token',
                identity: {
                  type: 'user',
                  userEntityRef: 'user:default/someone',
                  ownershipEntityRefs: [],
                },
                expiresInSeconds: 3600,
              },
              profile: {},
            }),
          );
        }
        if (url.includes('/api/auth/cluster-token/')) {
          return new Response(
            JSON.stringify({ token: 'cluster-token', expiresInSeconds: 600 }),
          );
        }
        return new Response('', { status: 401 });
      });

    try {
      const covered = await api.getKubernetesAuthApi('oidc-c');
      await expect(covered!.getIdToken({ optional: true })).resolves.toBe(
        'cluster-token',
      );

      // b is not marked covered: muster would only answer invalid_target, so
      // it is never asked. b keeps its own sign-in, which has no session here.
      const uncovered = await api.getKubernetesAuthApi('oidc-b');
      await expect(uncovered!.getIdToken({ optional: true })).resolves.toBe('');

      const exchanged = fetchSpy.mock.calls
        .map(([input]) => String(input))
        .filter(url => url.includes('/api/auth/cluster-token/'));
      expect(exchanged).toEqual(['http://backend/api/auth/cluster-token/c']);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('covers nothing without a broker', async () => {
    const api = createCoverageApi(undefined);
    await api.ensureInitialized();

    expect(api.getBrokerCoveredInstallations()).toEqual([]);
    expect(api.getProviders().map(p => p.providerName)).toEqual([
      'oidc-a',
      'oidc-b',
      'oidc-c',
    ]);
  });
});

describe('GSAuthProviders cluster-token mint', () => {
  const installations = {
    a: { authProvider: 'oidc', oidcTokenProvider: 'oidc-a' },
    b: {
      authProvider: 'oidc',
      oidcTokenProvider: 'oidc-b',
      clusterTokenAudience: 'b',
    },
    c: {
      authProvider: 'oidc',
      oidcTokenProvider: 'oidc-c',
      clusterTokenAudience: 'c',
    },
  };

  const mainSession = {
    providerInfo: {
      idToken: 'main-id-token',
      accessToken: 'main-access-token',
      scope: 'openid',
      expiresInSeconds: 3600,
    },
    backstageIdentity: {
      token: 'backstage-token',
      identity: {
        type: 'user',
        userEntityRef: 'user:default/someone',
        ownershipEntityRefs: [],
      },
      expiresInSeconds: 3600,
    },
    profile: {},
  };

  // The main sign-in (Login Required): every prompt is recorded, and the
  // person declines it.
  let signInPrompts: jest.Mock;
  // What `data-login-requested-by` named at each prompt.
  let requestedBy: (string | null)[];
  let fetchSpy: jest.SpyInstance;

  function createMintApi(options: {
    sessionAlive: boolean;
    hasUserGesture: () => boolean;
  }) {
    getSignedInConfig.mockResolvedValue(
      new ConfigReader({
        gs: {
          installations,
          clusterTokenBroker: {
            tokenUrl: 'https://muster.example.com/oauth/token',
          },
        },
      }),
    );
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async input => {
      const url = String(input);
      if (url.includes('/oidc-a/refresh')) {
        return options.sessionAlive
          ? new Response(JSON.stringify(mainSession))
          : new Response('', { status: 401, statusText: 'Unauthorized' });
      }
      if (url.includes('/api/auth/cluster-token/')) {
        return new Response(
          JSON.stringify({ token: 'cluster-token', expiresInSeconds: 600 }),
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    const statusApi = {
      recordSessionExpired: jest.fn(),
      recordDegraded: jest.fn(),
    };
    const api = GSAuthProviders.create({
      externalUrlConsentApi: new ExternalUrlConsentManager(jest.fn()),
      configApi: {
        ...configApi,
        getOptionalString: jest.fn((key: string) =>
          key === 'gs.authProvider' ? 'oidc-a' : undefined,
        ),
      } as unknown as ConfigApi,
      discoveryApi,
      oauthRequestApi: {
        createAuthRequester: jest.fn(() => signInPrompts),
        authRequest$: jest.fn(),
      },
      clusterAccessStatusApi: statusApi as unknown as ClusterAccessStatusApi,
      hasUserGesture: options.hasUserGesture,
    });
    return { api, statusApi };
  }

  function clusterTokenRequests(): string[] {
    return fetchSpy.mock.calls
      .map(([input]) => String(input))
      .filter(url => url.includes('/api/auth/cluster-token/'));
  }

  beforeEach(() => {
    getSignedInConfig.mockReset();
    requestedBy = [];
    signInPrompts = jest.fn(async () => {
      requestedBy.push(
        document.body.getAttribute(LOGIN_REQUESTED_BY_ATTRIBUTE),
      );
      throw new Error('Login failed');
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('ends a background mint after the session is gone without a sign-in prompt', async () => {
    const { api, statusApi } = createMintApi({
      sessionAlive: false,
      hasUserGesture: () => false,
    });

    // Every covered installation, read the way a poll reads it (optional) and
    // the way a probe reads it (not optional): none opens the sign-in.
    for (const providerName of ['oidc-b', 'oidc-c']) {
      const clusterApi = await api.getKubernetesAuthApi(providerName);
      await expect(clusterApi!.getIdToken({ optional: true })).resolves.toBe(
        '',
      );
      await expect(clusterApi!.getIdToken()).rejects.toMatchObject({
        name: 'ClusterTokenError',
        reason: 'session-expired',
      });
    }

    expect(signInPrompts).not.toHaveBeenCalled();
    expect(clusterTokenRequests()).toEqual([]);
    expect(statusApi.recordSessionExpired).toHaveBeenCalledWith(
      'b',
      SESSION_EXPIRED_MESSAGE,
    );
    expect(statusApi.recordSessionExpired).toHaveBeenCalledWith(
      'c',
      SESSION_EXPIRED_MESSAGE,
    );
  });

  it('opens the sign-in for a read a person starts after the session is gone', async () => {
    const { api, statusApi } = createMintApi({
      sessionAlive: false,
      hasUserGesture: () => true,
    });

    const clusterApi = await api.getKubernetesAuthApi('oidc-b');
    await expect(clusterApi!.getIdToken()).rejects.toMatchObject({
      name: 'ClusterTokenError',
      reason: 'session-expired',
    });

    expect(signInPrompts).toHaveBeenCalled();
    // Every sign-in it opens is named as the mint’s while it is open.
    expect(new Set(requestedBy)).toEqual(new Set(['cluster-token-mint']));
    expect(document.body.hasAttribute(LOGIN_REQUESTED_BY_ATTRIBUTE)).toBe(
      false,
    );
    expect(clusterTokenRequests()).toEqual([]);
    expect(statusApi.recordSessionExpired).toHaveBeenCalledWith(
      'b',
      SESSION_EXPIRED_MESSAGE,
    );
  });

  it('mints silently in the background while the session is alive', async () => {
    const { api } = createMintApi({
      sessionAlive: true,
      hasUserGesture: () => false,
    });

    const b = await api.getKubernetesAuthApi('oidc-b');
    const c = await api.getKubernetesAuthApi('oidc-c');
    await expect(b!.getIdToken()).resolves.toBe('cluster-token');
    await expect(c!.getIdToken({ optional: true })).resolves.toBe(
      'cluster-token',
    );

    expect(signInPrompts).not.toHaveBeenCalled();
    expect(clusterTokenRequests()).toEqual([
      'http://backend/api/auth/cluster-token/b',
      'http://backend/api/auth/cluster-token/c',
    ]);
  });

  it.each([
    [
      'broker_client_invalid',
      'The portal could not authenticate to the token broker',
    ],
    ['exchange_failed', 'Token exchange failed'],
  ])('reports %s as a cluster connection failure', async (reason, message) => {
    const { api, statusApi } = createMintApi({
      sessionAlive: true,
      hasUserGesture: () => false,
    });
    const respond = fetchSpy.getMockImplementation()!;
    fetchSpy.mockImplementation(async (input, init) =>
      String(input).includes('/api/auth/cluster-token/')
        ? new Response(JSON.stringify({ reason }), { status: 502 })
        : respond(input, init),
    );

    const clusterApi = await api.getKubernetesAuthApi('oidc-b');
    await expect(clusterApi!.getIdToken()).rejects.toMatchObject({
      name: 'ClusterTokenError',
      reason,
    });

    expect(statusApi.recordDegraded).toHaveBeenCalledWith('b', message);
    expect(statusApi.recordSessionExpired).not.toHaveBeenCalled();
    expect(signInPrompts).not.toHaveBeenCalled();
  });
});

describe('GSAuthProviders lasting ID tokens', () => {
  const MINUTE = 60_000;
  const T0 = new Date('2026-10-19T06:30:00Z').getTime();
  const TURN = 25 / 30;

  const installations = {
    a: { authProvider: 'oidc', oidcTokenProvider: 'oidc-a' },
    b: {
      authProvider: 'oidc',
      oidcTokenProvider: 'oidc-b',
      clusterTokenAudience: 'b',
    },
  };

  /** A 30-minute ID token issued now, numbered so tests can tell them apart. */
  let issued = 0;
  function idTokenIssuedNow(name: string): string {
    const b64url = (value: object) =>
      btoa(JSON.stringify(value))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    const iat = Math.floor(Date.now() / 1000);
    return `${b64url({ alg: 'RS256' })}.${b64url({
      name: `${name}-${++issued}`,
      iat,
      exp: iat + 30 * 60,
    })}.signature`;
  }

  function minutesLeft(token: string): number {
    const exp = JSON.parse(atob(token.split('.')[1])).exp as number;
    return (exp * 1000 - Date.now()) / MINUTE;
  }

  let fetchSpy: jest.SpyInstance;
  let gesture: boolean;
  let signInPrompts: jest.Mock;
  let statusApi: { recordSessionExpired: jest.Mock; recordDegraded: jest.Mock };

  function requests(path: string): { url: string; subject?: string }[] {
    return fetchSpy.mock.calls
      .filter(([input]) => String(input).includes(path))
      .map(([input, init]) => ({
        url: String(input),
        subject: (init?.headers as Record<string, string> | undefined)?.[
          SUBJECT_TOKEN_HEADER
        ],
      }));
  }

  function createLastingApi() {
    getSignedInConfig.mockResolvedValue(
      new ConfigReader({
        gs: {
          installations,
          clusterTokenBroker: {
            tokenUrl: 'https://muster.example.com/oauth/token',
          },
        },
      }),
    );
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async input => {
      const url = String(input);
      if (url.includes('/oidc-a/refresh')) {
        // The main Dex session: every refresh is a new 30-minute token.
        const idToken = idTokenIssuedNow('main');
        return new Response(
          JSON.stringify({
            providerInfo: {
              idToken,
              accessToken: 'main-access-token',
              scope: 'openid',
              expiresInSeconds: 3600,
            },
            backstageIdentity: {
              token: 'backstage-token',
              identity: {
                type: 'user',
                userEntityRef: 'user:default/someone',
                ownershipEntityRefs: [],
              },
              expiresInSeconds: 3600,
            },
            profile: {},
          }),
        );
      }
      if (url.includes('/api/auth/cluster-token/')) {
        return new Response(
          JSON.stringify({
            token: idTokenIssuedNow('cluster'),
            expiresInSeconds: 1800,
          }),
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    return GSAuthProviders.create({
      externalUrlConsentApi: new ExternalUrlConsentManager(jest.fn()),
      configApi: {
        ...configApi,
        getOptionalString: jest.fn((key: string) =>
          key === 'gs.authProvider' ? 'oidc-a' : undefined,
        ),
      } as unknown as ConfigApi,
      discoveryApi,
      oauthRequestApi: {
        createAuthRequester: jest.fn(() => signInPrompts),
        authRequest$: jest.fn(),
      },
      clusterAccessStatusApi: statusApi as unknown as ClusterAccessStatusApi,
      hasUserGesture: () => gesture,
    });
  }

  beforeEach(() => {
    getSignedInConfig.mockReset();
    jest.useFakeTimers({ now: T0 });
    gesture = false;
    signInPrompts = jest.fn(async () => {
      throw new Error('Login failed');
    });
    statusApi = { recordSessionExpired: jest.fn(), recordDegraded: jest.fn() };
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("refreshes the main session for a token that has to last, and keeps reads on Backstage's 3 minutes", async () => {
    const api = createLastingApi();
    const main = await api.getKubernetesAuthApi('oidc-a');
    const signedIn = await main!.getIdToken({ optional: true });
    expect(requests('/oidc-a/refresh')).toHaveLength(1);

    // 24 of 30 minutes left: a read keeps the cached token.
    jest.setSystemTime(T0 + 6 * MINUTE);
    await expect(main!.getIdToken({ optional: true })).resolves.toBe(signedIn);
    expect(requests('/oidc-a/refresh')).toHaveLength(1);

    const lasting = await main!.getLastingIdToken(TURN, { optional: true });
    expect(requests('/oidc-a/refresh')).toHaveLength(2);
    expect(lasting).not.toBe(signedIn);
    expect(minutesLeft(lasting)).toBeGreaterThanOrEqual(25);

    // Reads still get the session's own token.
    await expect(main!.getIdToken({ optional: true })).resolves.toBe(signedIn);
  });

  it('exchanges a broker-covered token anew, for a subject token that lasts too', async () => {
    const api = createLastingApi();
    const cluster = await api.getKubernetesAuthApi('oidc-b');
    const first = await cluster!.getIdToken({ optional: true });
    expect(requests('/api/auth/cluster-token/')).toEqual([
      expect.objectContaining({
        url: 'http://backend/api/auth/cluster-token/b',
      }),
    ]);

    jest.setSystemTime(T0 + 6 * MINUTE);
    await expect(cluster!.getIdToken({ optional: true })).resolves.toBe(first);

    const lasting = await cluster!.getLastingIdToken(TURN, {
      optional: true,
    });

    expect(minutesLeft(lasting)).toBeGreaterThanOrEqual(25);
    const [, exchange] = requests('/api/auth/cluster-token/');
    expect(exchange.url).toBe(
      `http://backend/api/auth/cluster-token/b?minLifetimeLeft=${TURN}`,
    );
    // The subject is the main session's token refreshed for the occasion.
    expect(requests('/oidc-a/refresh')).toHaveLength(2);
    expect(minutesLeft(exchange.subject!)).toBeGreaterThanOrEqual(25);
  });

  it("keeps the cluster session's token when the lasting mint finds the main session gone, without a sign-in or a status change", async () => {
    const api = createLastingApi();
    const main = await api.getKubernetesAuthApi('oidc-a');
    await main!.getIdToken({ optional: true });
    // The cluster token is minted 10 minutes after the main sign-in.
    jest.setSystemTime(T0 + 10 * MINUTE);
    const cluster = await api.getKubernetesAuthApi('oidc-b');
    const first = await cluster!.getIdToken({ optional: true });

    // The main token is in its last 3 minutes and its Dex session is gone;
    // the cluster token is still valid, with 12 of its 30 minutes left.
    jest.setSystemTime(T0 + 28 * MINUTE);
    fetchSpy.mockImplementation(async input => {
      if (String(input).includes('/oidc-a/refresh')) {
        return new Response('', { status: 401, statusText: 'Unauthorized' });
      }
      throw new Error(`unexpected fetch ${String(input)}`);
    });

    // A person clicked Send: the turn would be allowed to open the sign-in.
    gesture = true;
    await expect(
      cluster!.getLastingIdToken(TURN, { optional: true }),
    ).resolves.toBe(first);

    expect(signInPrompts).not.toHaveBeenCalled();
    expect(statusApi.recordSessionExpired).not.toHaveBeenCalled();
    expect(statusApi.recordDegraded).not.toHaveBeenCalled();
  });

  it('leaves the cluster-access status alone when a lasting exchange fails', async () => {
    const api = createLastingApi();
    const cluster = await api.getKubernetesAuthApi('oidc-b');
    const first = await cluster!.getIdToken({ optional: true });

    jest.setSystemTime(T0 + 6 * MINUTE);
    const respond = fetchSpy.getMockImplementation()!;
    fetchSpy.mockImplementation(async (input, init) =>
      String(input).includes('/api/auth/cluster-token/')
        ? new Response(
            JSON.stringify({
              error: 'Token broker is temporarily unavailable',
              reason: 'broker_unavailable',
            }),
            { status: 502 },
          )
        : respond(input, init),
    );

    await expect(
      cluster!.getLastingIdToken(TURN, { optional: true }),
    ).resolves.toBe(first);
    expect(statusApi.recordDegraded).not.toHaveBeenCalled();
    expect(statusApi.recordSessionExpired).not.toHaveBeenCalled();
  });
});
