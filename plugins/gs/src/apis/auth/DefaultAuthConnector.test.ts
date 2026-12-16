import { ConfigApi, OAuthRequestApi } from '@backstage/core-plugin-api';
import { openLoginPopup } from '@backstage/core-app-api';
import {
  ClusterTokenError,
  DefaultAuthConnector,
} from './DefaultAuthConnector';
import { ProviderCookieQueue } from './providerCookieQueue';
import { isPopupBlockedError, type PopupBlockedError } from './loginFlow';

jest.mock('@backstage/core-app-api', () => ({
  ...jest.requireActual('@backstage/core-app-api'),
  openLoginPopup: jest.fn(),
}));
import {
  DiscoveryApiClient,
  NO_INSTALLATION,
} from '../discovery/DiscoveryApiClient';

const configApi = {
  getOptionalBoolean: jest.fn().mockReturnValue(false),
} as unknown as ConfigApi;

const oauthRequestApi: OAuthRequestApi = {
  createAuthRequester: jest.fn(() => jest.fn()),
  authRequest$: jest.fn(),
};

const discoveryApi = {
  getBaseUrl: jest.fn().mockResolvedValue('http://backend/api/auth'),
} as unknown as DiscoveryApiClient;

function createConnector(
  clusterTokenProvider?: (request?: {
    minLifetimeLeft?: number;
  }) => Promise<{ token: string; expiresInSeconds?: number } | undefined>,
  cookieQueue = new ProviderCookieQueue(undefined),
) {
  return new DefaultAuthConnector({
    cookieQueue,
    configApi,
    discoveryApi,
    environment: 'development',
    provider: { id: 'oidc-golem', title: 'golem', icon: () => null },
    oauthRequestApi,
    clusterTokenProvider,
  });
}

const legacyRefreshResponse = {
  providerInfo: {
    idToken: 'legacy-id-token',
    accessToken: 'legacy-access-token',
    scope: 'openid',
    expiresInSeconds: 1800,
  },
};

function mockLegacyRefresh(): jest.SpyInstance {
  return jest.spyOn(global, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(legacyRefreshResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('DefaultAuthConnector', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('refreshSession', () => {
    it('mints the session through the broker without touching the cookie refresh', async () => {
      const fetchSpy = mockLegacyRefresh();
      const clusterTokenProvider = jest
        .fn()
        .mockResolvedValue({ token: 'mc-token', expiresInSeconds: 1740 });

      const session = await createConnector(
        clusterTokenProvider,
      ).refreshSession({ scopes: new Set(['openid', 'groups']) });

      expect(clusterTokenProvider).toHaveBeenCalledTimes(1);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(session).toEqual({
        providerInfo: {
          idToken: 'mc-token',
          accessToken: 'mc-token',
          scope: 'openid groups',
          expiresInSeconds: 1740,
        },
      });
    });

    it('asks the broker for the share of lifetime the refresh needs', async () => {
      const clusterTokenProvider = jest
        .fn()
        .mockResolvedValue({ token: 'mc-token', expiresInSeconds: 1800 });

      await createConnector(clusterTokenProvider).refreshSession({
        scopes: new Set(['openid']),
        minLifetimeLeft: 0.8,
      });

      expect(clusterTokenProvider).toHaveBeenCalledWith({
        minLifetimeLeft: 0.8,
      });
    });

    it('propagates the broker error and never falls back to the cookie refresh', async () => {
      const fetchSpy = mockLegacyRefresh();
      const brokerError = new ClusterTokenError('golem', 'broker_unreachable');
      const clusterTokenProvider = jest.fn().mockRejectedValue(brokerError);

      await expect(
        createConnector(clusterTokenProvider).refreshSession({
          scopes: new Set(['openid']),
        }),
      ).rejects.toBe(brokerError);

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('throws a typed error when the broker yields no token', async () => {
      const fetchSpy = mockLegacyRefresh();
      const clusterTokenProvider = jest.fn().mockResolvedValue(undefined);

      await expect(
        createConnector(clusterTokenProvider).refreshSession({
          scopes: new Set(['openid']),
        }),
      ).rejects.toMatchObject({
        name: 'ClusterTokenError',
        installation: 'golem',
        reason: 'unknown',
      });

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('uses the cookie-based refresh when no broker is configured', async () => {
      const fetchSpy = mockLegacyRefresh();

      const session = await createConnector().refreshSession({
        scopes: new Set(['openid']),
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(session).toEqual(legacyRefreshResponse);
    });

    describe('a refused refresh that ends the session', () => {
      const CLAIMED =
        'Refresh token is invalid or has already been claimed by another client.';

      /**
       * The auth backend's body for a refresh the issuer refused: an
       * `AuthenticationError` whose `cause` is the issuer's OAuth error.
       */
      function refusedRefresh(
        status: number,
        cause?: { error: string; error_description: string },
      ) {
        const causeMessage = cause
          ? `${cause.error} (${cause.error_description})`
          : 'fetch failed';
        jest.spyOn(global, 'fetch').mockResolvedValue(
          new Response(
            JSON.stringify({
              error: {
                name: 'AuthenticationError',
                message: `Refresh failed; caused by OPError: ${causeMessage}`,
                ...(cause && {
                  cause: { name: 'OPError', message: causeMessage, ...cause },
                }),
              },
              response: { statusCode: status },
            }),
            { status, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }

      function connectorTelling(onSessionEnded: jest.Mock) {
        return new DefaultAuthConnector({
          cookieQueue: new ProviderCookieQueue(undefined),
          configApi,
          discoveryApi,
          environment: 'development',
          provider: { id: 'oidc-gazelle', title: 'gazelle', icon: () => null },
          oauthRequestApi,
          isMainProvider: true,
          onSessionEnded,
        });
      }

      it.each(['invalid_request', 'invalid_grant'])(
        'says the person signed in elsewhere when Dex answers %s for a claimed token',
        async dexError => {
          refusedRefresh(401, { error: dexError, error_description: CLAIMED });
          const onSessionEnded = jest.fn();

          await expect(
            connectorTelling(onSessionEnded).refreshSession({
              scopes: new Set(['openid']),
            }),
          ).rejects.toMatchObject({ status: 401 });

          expect(onSessionEnded).toHaveBeenCalledWith('signed-in-elsewhere');
        },
      );

      it.each([
        [
          'an expired refresh token',
          401,
          {
            error: 'invalid_grant',
            error_description: 'Refresh token expired.',
          },
        ],
        ['an unreachable issuer', 401, undefined],
        [
          'another OAuth error with the same text',
          401,
          { error: 'server_error', error_description: CLAIMED },
        ],
        [
          'a refusal that is not a 401',
          500,
          { error: 'invalid_grant', error_description: CLAIMED },
        ],
      ])('says nothing for %s', async (_name, status, cause) => {
        refusedRefresh(status, cause);
        const onSessionEnded = jest.fn();

        await expect(
          connectorTelling(onSessionEnded).refreshSession({
            scopes: new Set(['openid']),
          }),
        ).rejects.toMatchObject({ status });

        expect(onSessionEnded).not.toHaveBeenCalled();
      });

      it('says nothing for a 401 without a JSON body', async () => {
        jest
          .spyOn(global, 'fetch')
          .mockResolvedValue(new Response('Unauthorized', { status: 401 }));
        const onSessionEnded = jest.fn();

        await expect(
          connectorTelling(onSessionEnded).refreshSession({
            scopes: new Set(['openid']),
          }),
        ).rejects.toMatchObject({ status: 401 });

        expect(onSessionEnded).not.toHaveBeenCalled();
      });
    });

    describe('cookie refreshes', () => {
      /** A fetch that answers after `ms`, counting the requests open at once. */
      function slowRefresh(ms = 5) {
        const seen = { open: 0, mostOpen: 0 };
        const spy = jest.spyOn(global, 'fetch').mockImplementation(async () => {
          seen.open += 1;
          seen.mostOpen = Math.max(seen.mostOpen, seen.open);
          await new Promise(resolve => setTimeout(resolve, ms));
          seen.open -= 1;
          return new Response(JSON.stringify(legacyRefreshResponse), {
            status: 200,
          });
        });
        return { spy, seen };
      }

      function scopesSent(spy: jest.SpyInstance): (string | null)[] {
        return spy.mock.calls
          .map(([url]) => new URL(String(url)))
          .filter(url => url.pathname.endsWith('/refresh'))
          .map(url => url.searchParams.get('scope'));
      }

      it('sends one refresh of a provider at a time, across its connectors', async () => {
        const queue = new ProviderCookieQueue(undefined);
        const { spy, seen } = slowRefresh();

        const sessions = await Promise.all([
          createConnector(undefined, queue).refreshSession({
            scopes: new Set(['openid']),
          }),
          createConnector(undefined, queue).refreshSession({
            scopes: new Set(['email']),
          }),
          createConnector(undefined, queue).refreshSession({
            scopes: new Set(['groups']),
          }),
        ]);

        expect(seen.mostOpen).toBe(1);
        expect(scopesSent(spy)).toEqual(['openid', 'email', 'groups']);
        expect(sessions).toEqual([
          legacyRefreshResponse,
          legacyRefreshResponse,
          legacyRefreshResponse,
        ]);
      });

      it('joins a pending refresh whose scopes cover the ones asked for', async () => {
        const queue = new ProviderCookieQueue(undefined);
        const { spy } = slowRefresh();

        await Promise.all([
          // The session manager's: the defaults plus what the backend granted.
          createConnector(undefined, queue).refreshSession({
            scopes: new Set(['openid', 'groups', 'offline_access']),
          }),
          // A lasting-token refresh: the defaults only.
          createConnector(undefined, queue).refreshSession({
            scopes: new Set(['openid', 'groups']),
          }),
          // Another scope, then the first one's again: it joins the first.
          createConnector(undefined, queue).refreshSession({
            scopes: new Set(['email']),
          }),
          createConnector(undefined, queue).refreshSession({
            scopes: new Set(['openid']),
          }),
        ]);

        expect(scopesSent(spy)).toEqual([
          'openid groups offline_access',
          'email',
        ]);
      });

      it('sends a refresh queued behind a failing one', async () => {
        const queue = new ProviderCookieQueue(undefined);
        const spy = jest
          .spyOn(global, 'fetch')
          .mockResolvedValueOnce(new Response('{}', { status: 401 }))
          .mockResolvedValueOnce(
            new Response(JSON.stringify(legacyRefreshResponse), {
              status: 200,
            }),
          );

        const [failed, refreshed] = await Promise.allSettled([
          createConnector(undefined, queue).refreshSession({
            scopes: new Set(['openid']),
          }),
          createConnector(undefined, queue).refreshSession({
            scopes: new Set(['openid', 'groups']),
          }),
        ]);

        expect(failed).toMatchObject({
          status: 'rejected',
          reason: { status: 401 },
        });
        expect(refreshed).toEqual({
          status: 'fulfilled',
          value: legacyRefreshResponse,
        });
        expect(scopesSent(spy)).toEqual(['openid', 'openid groups']);
      });

      it('bounds each refresh, so a stalled one does not hold the queue', async () => {
        const fetchSpy = mockLegacyRefresh();

        await createConnector().refreshSession({ scopes: new Set(['openid']) });

        const [, init] = fetchSpy.mock.calls[0];
        expect((init as RequestInit).signal).toBeInstanceOf(AbortSignal);
      });

      it('sends no refresh that waited across a sign-out, and the logout waits its turn', async () => {
        const queue = new ProviderCookieQueue(undefined);
        const { spy, seen } = slowRefresh();
        const connector = createConnector(undefined, queue);

        const inFlight = connector.refreshSession({
          scopes: new Set(['openid']),
        });
        const waiting = connector.refreshSession({
          scopes: new Set(['email']),
        });
        const logout = connector.removeSession();

        await expect(inFlight).resolves.toEqual(legacyRefreshResponse);
        await expect(waiting).rejects.toMatchObject({
          name: 'AuthRefreshAbandonedError',
        });
        await logout;
        expect(seen.mostOpen).toBe(1);
        expect(
          spy.mock.calls.map(([url]) => new URL(String(url)).pathname),
        ).toEqual([
          '/api/auth/oidc-golem/refresh',
          '/api/auth/oidc-golem/logout',
        ]);
      });

      it('never hands a new session a refresh pending from the one before', async () => {
        const queue = new ProviderCookieQueue(undefined);
        const { spy } = slowRefresh();
        const connector = createConnector(undefined, queue);

        const before = connector.refreshSession({
          scopes: new Set(['openid']),
        });
        // The first refresh is on the wire when the new session begins.
        await new Promise(resolve => setTimeout(resolve, 1));
        expect(spy).toHaveBeenCalledTimes(1);
        queue.sessionChanged('oidc-golem');
        const after = connector.refreshSession({ scopes: new Set(['openid']) });
        await Promise.all([before, after]);

        expect(scopesSent(spy)).toEqual(['openid', 'openid']);
      });
    });
  });

  describe('installation scoping (buildUrl)', () => {
    function createConnectorForProvider(options: {
      providerId: string;
      isMainProvider?: boolean;
    }) {
      const getBaseUrl = jest.fn().mockResolvedValue('http://backend/api/auth');
      const scopedDiscoveryApi = {
        getBaseUrl,
      } as unknown as DiscoveryApiClient;
      const connector = new DefaultAuthConnector({
        cookieQueue: new ProviderCookieQueue(undefined),
        configApi,
        discoveryApi: scopedDiscoveryApi,
        environment: 'development',
        provider: {
          id: options.providerId,
          title: options.providerId,
          icon: () => null,
        },
        oauthRequestApi,
        isMainProvider: options.isMainProvider,
      });
      return { connector, getBaseUrl };
    }

    it('does not scope the main sign-in provider to an installation', async () => {
      // Even though the id follows the `oidc-<name>` shape, the main provider
      // (id === gs.authProvider) is not installation-scoped, so auth discovery
      // must be resolved with the NO_INSTALLATION sentinel -- otherwise the
      // static current-installation fallback could mis-scope it to a
      // per-installation backend override (and pre-sign-in discovery would hit
      // the installations-dependent branch).
      mockLegacyRefresh();
      const { connector, getBaseUrl } = createConnectorForProvider({
        providerId: 'oidc-gazelle',
        isMainProvider: true,
      });

      await connector.refreshSession({ scopes: new Set(['openid']) });

      expect(getBaseUrl).toHaveBeenCalledWith('auth', NO_INSTALLATION);
    });

    it('scopes a genuine per-installation provider to its installation', async () => {
      mockLegacyRefresh();
      const { connector, getBaseUrl } = createConnectorForProvider({
        providerId: 'oidc-gazelle',
      });

      await connector.refreshSession({ scopes: new Set(['openid']) });

      expect(getBaseUrl).toHaveBeenCalledWith('auth', 'gazelle');
    });
  });
  describe('startParams', () => {
    const popupResponse = { providerInfo: { idToken: 'id', scope: 'openid' } };

    function createPinnedConnector() {
      return new DefaultAuthConnector({
        cookieQueue: new ProviderCookieQueue(undefined),
        configApi,
        discoveryApi,
        environment: 'production',
        provider: { id: 'oidc-gazelle', title: 'gazelle', icon: () => null },
        oauthRequestApi,
        isMainProvider: true,
        startParams: { connector_id: 'giantswarm-ad' },
      });
    }

    it('adds the pinned parameters to the login popup URL', async () => {
      (openLoginPopup as jest.Mock).mockResolvedValue(popupResponse);

      const session = await createPinnedConnector().createSession({
        scopes: new Set(['openid']),
        instantPopup: true,
      });

      expect(session).toEqual(popupResponse);
      const { url } = (openLoginPopup as jest.Mock).mock.calls[0][0];
      const query = new URL(url).searchParams;
      expect(
        url.startsWith('http://backend/api/auth/oidc-gazelle/start?'),
      ).toBe(true);
      expect(query.get('connector_id')).toBe('giantswarm-ad');
      expect(query.get('scope')).toBe('openid');
      expect(query.get('flow')).toBe('popup');
      expect(query.get('env')).toBe('production');
    });

    it('never sends the pinned parameters on a session refresh', async () => {
      const fetchSpy = mockLegacyRefresh();

      await createPinnedConnector().refreshSession({
        scopes: new Set(['openid']),
      });

      const [url] = fetchSpy.mock.calls[0];
      expect(String(url)).toContain('/oidc-gazelle/refresh?');
      expect(String(url)).not.toContain('connector_id');
    });
  });

  describe('sign-in connector memory', () => {
    const popupResponse = { providerInfo: { idToken: 'id', scope: 'openid' } };

    function fakeMemory(initial?: string) {
      let value = initial;
      let pending: string | undefined;
      return {
        get: jest.fn(() => value),
        remember: jest.fn((connectorId: string) => {
          value = connectorId;
        }),
        forget: jest.fn(() => {
          value = undefined;
        }),
        rememberPending: jest.fn((connectorId: string) => {
          pending = connectorId;
        }),
        commitPending: jest.fn(() => {
          if (pending) {
            value = pending;
          }
          pending = undefined;
        }),
        dropPending: jest.fn(() => {
          pending = undefined;
        }),
        pending: () => pending,
      };
    }

    // Stands in for the OAuthRequestApi's login dialog: the person confirms
    // the queued request right away, which opens the popup.
    const confirmingOauthRequestApi = {
      createAuthRequester: jest.fn(
        ({ onAuthRequest }: { onAuthRequest: (s: Set<string>) => unknown }) =>
          (scopes: Set<string>) =>
            onAuthRequest(scopes),
      ),
      authRequest$: jest.fn(),
    } as unknown as OAuthRequestApi;

    function createMainConnector(options: {
      memory: ReturnType<typeof fakeMemory>;
      startParams?: Record<string, string>;
      configApi?: ConfigApi;
    }) {
      return new DefaultAuthConnector({
        cookieQueue: new ProviderCookieQueue(undefined),
        configApi: options.configApi ?? configApi,
        discoveryApi,
        environment: 'production',
        provider: { id: 'oidc-gazelle', title: 'gazelle', icon: () => null },
        oauthRequestApi: confirmingOauthRequestApi,
        isMainProvider: true,
        startParams: options.startParams,
        signInConnectorMemory: options.memory,
      });
    }

    function popupQuery(call = 0): URLSearchParams {
      const { url } = (openLoginPopup as jest.Mock).mock.calls[call][0];
      return new URL(url).searchParams;
    }

    beforeEach(() => {
      (openLoginPopup as jest.Mock).mockReset();
    });

    it('remembers the connector once a pinned login popup succeeds', async () => {
      (openLoginPopup as jest.Mock).mockResolvedValue(popupResponse);
      const memory = fakeMemory();
      const connector = createMainConnector({
        memory,
        startParams: { connector_id: 'giantswarm-ad' },
      });

      await connector.createSession({
        scopes: new Set(['openid']),
        instantPopup: true,
      });

      expect(popupQuery().get('connector_id')).toBe('giantswarm-ad');
      expect(memory.remember).toHaveBeenCalledWith('giantswarm-ad');
      expect(memory.get()).toBe('giantswarm-ad');
    });

    it('leaves the memory alone when the pinned login popup fails', async () => {
      (openLoginPopup as jest.Mock).mockRejectedValue(
        new Error('Login failed, popup was closed'),
      );
      const memory = fakeMemory();
      const connector = createMainConnector({
        memory,
        startParams: { connector_id: 'giantswarm-ad' },
      });

      await expect(
        connector.createSession({
          scopes: new Set(['openid']),
          instantPopup: true,
        }),
      ).rejects.toThrow('popup was closed');

      expect(memory.remember).not.toHaveBeenCalled();
      expect(memory.forget).not.toHaveBeenCalled();
    });

    it('sends the remembered connector on a re-login popup of the unpinned main provider', async () => {
      (openLoginPopup as jest.Mock).mockResolvedValue(popupResponse);
      const memory = fakeMemory('giantswarm-ad');
      const connector = createMainConnector({ memory });

      // No instant popup: the request goes through the login dialog, as the
      // re-login of an expired session does.
      const session = await connector.createSession({
        scopes: new Set(['openid']),
      });

      expect(session).toEqual(popupResponse);
      expect(popupQuery().get('connector_id')).toBe('giantswarm-ad');
      expect(memory.forget).not.toHaveBeenCalled();
    });

    it('sends nothing extra when no connector is remembered', async () => {
      (openLoginPopup as jest.Mock).mockResolvedValue(popupResponse);
      const memory = fakeMemory();
      const connector = createMainConnector({ memory });

      await connector.createSession({ scopes: new Set(['openid']) });

      expect(popupQuery().has('connector_id')).toBe(false);
      expect(memory.remember).not.toHaveBeenCalled();
    });

    it('lets an explicit pin win over the memory and records the pin', async () => {
      (openLoginPopup as jest.Mock).mockResolvedValue(popupResponse);
      const memory = fakeMemory('giantswarm-ad');
      const connector = createMainConnector({
        memory,
        startParams: { connector_id: 'giantswarm-github' },
      });

      await connector.createSession({ scopes: new Set(['openid']) });

      expect(popupQuery().get('connector_id')).toBe('giantswarm-github');
      expect(memory.get()).toBe('giantswarm-github');
    });

    it('never sends the remembered connector on a session refresh', async () => {
      const fetchSpy = mockLegacyRefresh();
      const memory = fakeMemory('giantswarm-ad');

      await createMainConnector({ memory }).refreshSession({
        scopes: new Set(['openid']),
      });

      const [url] = fetchSpy.mock.calls[0];
      expect(String(url)).toContain('/oidc-gazelle/refresh?');
      expect(String(url)).not.toContain('connector_id');
    });

    it('forgets the connector when the unpinned card is picked on the login page', async () => {
      (openLoginPopup as jest.Mock).mockResolvedValue(popupResponse);
      const memory = fakeMemory('giantswarm-ad');
      const connector = createMainConnector({ memory });

      // The login page's card opens its popup instantly; picking the unpinned
      // card means "the default connector", whatever this browser remembered.
      await connector.createSession({
        scopes: new Set(['openid']),
        instantPopup: true,
      });

      expect(memory.forget).toHaveBeenCalledTimes(1);
      expect(popupQuery().has('connector_id')).toBe(false);
      expect(memory.get()).toBeUndefined();
    });

    it('keeps the memory when the pinned card is picked on the login page', async () => {
      (openLoginPopup as jest.Mock).mockResolvedValue(popupResponse);
      const memory = fakeMemory('giantswarm-ad');
      const connector = createMainConnector({
        memory,
        startParams: { connector_id: 'giantswarm-ad' },
      });

      await connector.createSession({
        scopes: new Set(['openid']),
        instantPopup: true,
      });

      expect(memory.forget).not.toHaveBeenCalled();
      expect(memory.get()).toBe('giantswarm-ad');
    });

    it('forgets the connector on sign-out', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(new Response('', { status: 200 }));
      const memory = fakeMemory('giantswarm-ad');

      await createMainConnector({ memory }).removeSession();

      expect(String(fetchSpy.mock.calls[0][0])).toContain(
        '/oidc-gazelle/logout',
      );
      expect(memory.forget).toHaveBeenCalledTimes(1);
    });

    it('keeps the memory when the sign-out request fails', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(
          new Response('', { status: 500, statusText: 'Server Error' }),
        );
      const memory = fakeMemory('giantswarm-ad');

      await expect(
        createMainConnector({ memory }).removeSession(),
      ).rejects.toThrow('Logout request failed');

      expect(memory.forget).not.toHaveBeenCalled();
    });

    describe('through a redirect sign-in', () => {
      function startRedirectSignIn(memory: ReturnType<typeof fakeMemory>) {
        const navigate = jest.fn();
        const connector = new DefaultAuthConnector({
          cookieQueue: new ProviderCookieQueue(undefined),
          configApi,
          discoveryApi,
          environment: 'production',
          provider: {
            id: 'oidc-gazelle',
            title: 'gazelle',
            icon: () => null,
          },
          oauthRequestApi,
          isMainProvider: true,
          startParams: { connector_id: 'giantswarm-ad' },
          signInConnectorMemory: memory,
          prefersRedirect: () => true,
          hasUserGesture: () => true,
          navigate,
        });
        const session = connector.createSession({
          scopes: new Set(['openid', 'offline_access']),
          instantPopup: true,
        });
        // A later test's pageshow ends this sign-in too.
        session.catch(() => {});
        return { connector, navigate, session };
      }

      it('holds the connector as pending, not remembered, as the sign-in starts', async () => {
        const memory = fakeMemory();
        const { navigate } = startRedirectSignIn(memory);
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(navigate).toHaveBeenCalled();
        expect(memory.pending()).toBe('giantswarm-ad');
        expect(memory.remember).not.toHaveBeenCalled();
      });

      it('remembers the connector once the page comes back with a session', async () => {
        const memory = fakeMemory();
        const { connector } = startRedirectSignIn(memory);
        await new Promise(resolve => setTimeout(resolve, 0));
        mockLegacyRefresh();

        await connector.refreshSession({ scopes: new Set(['openid']) });

        expect(memory.get()).toBe('giantswarm-ad');
        expect(memory.pending()).toBeUndefined();
      });

      it('forgets the connector when the person gives up at Dex', async () => {
        const memory = fakeMemory();
        const { connector } = startRedirectSignIn(memory);
        await new Promise(resolve => setTimeout(resolve, 0));
        // Back on the portal without a session: the refresh finds none.
        jest
          .spyOn(global, 'fetch')
          .mockResolvedValue(new Response('', { status: 401 }));

        await expect(
          connector.refreshSession({ scopes: new Set(['openid']) }),
        ).rejects.toThrow();

        expect(memory.get()).toBeUndefined();
        expect(memory.pending()).toBeUndefined();
        // A later re-login goes to the default connector.
        mockLegacyRefresh();
        await connector.refreshSession({ scopes: new Set(['openid']) });
        expect(memory.get()).toBeUndefined();
      });

      it('forgets the connector when the person comes back with the Back button', async () => {
        const memory = fakeMemory();
        const { session } = startRedirectSignIn(memory);
        await new Promise(resolve => setTimeout(resolve, 0));

        window.dispatchEvent(pageShow({ persisted: true }));

        await expect(session).rejects.toThrow('Sign-in was cancelled.');
        expect(memory.get()).toBeUndefined();
        expect(memory.pending()).toBeUndefined();
      });
    });
  });

  describe('login flow', () => {
    const popupResponse = { providerInfo: { idToken: 'id', scope: 'openid' } };
    const scopes = new Set(['openid', 'offline_access']);

    function popupError(name: string, message: string): Error {
      const error = new Error(message);
      error.name = name;
      return error;
    }

    function createLoginConnector(options: {
      prefersRedirect: boolean;
      hasUserGesture?: boolean;
      redirectFlowConfigured?: boolean;
    }) {
      const navigate = jest.fn();
      let onAuthRequest: (s: Set<string>) => Promise<unknown> = () =>
        Promise.resolve();
      const connector = new DefaultAuthConnector({
        cookieQueue: new ProviderCookieQueue(undefined),
        configApi: {
          getOptionalBoolean: jest
            .fn()
            .mockReturnValue(options.redirectFlowConfigured ?? false),
        } as unknown as ConfigApi,
        discoveryApi,
        environment: 'production',
        provider: { id: 'oidc-gazelle', title: 'gazelle', icon: () => null },
        oauthRequestApi: {
          createAuthRequester: jest.fn(requesterOptions => {
            onAuthRequest = requesterOptions.onAuthRequest;
            return jest.fn();
          }),
          authRequest$: jest.fn(),
        } as unknown as OAuthRequestApi,
        isMainProvider: true,
        prefersRedirect: () => options.prefersRedirect,
        hasUserGesture: () => options.hasUserGesture ?? true,
        navigate,
      });
      return {
        connector,
        navigate,
        // The sign-in page's card, picked (or the page loading, without a
        // user gesture).
        signIn: (s = scopes) =>
          handled(connector.createSession({ scopes: s, instantPopup: true })),
        // The login dialog's Log in button, for a re-login mid-session.
        dialogLogin: (s = scopes) => handled(onAuthRequest(s)),
      };
    }

    // A redirect never resolves: let the navigation happen instead.
    async function settle() {
      await new Promise(resolve => setTimeout(resolve, 0));
    }

    function redirectQuery(navigate: jest.Mock): URLSearchParams {
      expect(navigate).toHaveBeenCalledTimes(1);
      const [url] = navigate.mock.calls[0];
      expect(
        String(url).startsWith('http://backend/api/auth/oidc-gazelle/start?'),
      ).toBe(true);
      return new URL(url).searchParams;
    }

    beforeEach(() => {
      (openLoginPopup as jest.Mock).mockReset();
    });

    describe('on the sign-in page', () => {
      it('opens the popup on a desktop', async () => {
        (openLoginPopup as jest.Mock).mockResolvedValue(popupResponse);
        const { signIn, navigate } = createLoginConnector({
          prefersRedirect: false,
        });

        await expect(signIn()).resolves.toEqual(popupResponse);

        expect(openLoginPopup).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
      });

      it('redirects on a phone or tablet after a tap, back to the page it started from', async () => {
        const { signIn, navigate } = createLoginConnector({
          prefersRedirect: true,
        });

        signIn();
        await settle();
        const query = redirectQuery(navigate);

        expect(openLoginPopup).not.toHaveBeenCalled();
        expect(query.get('flow')).toBe('redirect');
        expect(query.get('redirectUrl')).toBe(window.location.href);
        expect(query.get('origin')).toBe(window.location.origin);
        expect(query.get('scope')).toBe('openid offline_access');
      });

      it('never redirects a phone or tablet without a tap (the page loading)', async () => {
        const { signIn, navigate } = createLoginConnector({
          prefersRedirect: true,
          hasUserGesture: false,
        });

        await expect(signIn()).rejects.toMatchObject({
          name: 'PopupClosedError',
        });

        expect(navigate).not.toHaveBeenCalled();
        expect(openLoginPopup).not.toHaveBeenCalled();
      });

      it('falls back to the redirect when the browser blocks the popup after a click', async () => {
        (openLoginPopup as jest.Mock).mockRejectedValue(
          popupError('PopupRejectedError', 'Failed to open auth popup.'),
        );
        const { signIn, navigate } = createLoginConnector({
          prefersRedirect: false,
        });

        signIn();
        await settle();
        const query = redirectQuery(navigate);

        expect(openLoginPopup).toHaveBeenCalledTimes(1);
        expect(query.get('flow')).toBe('redirect');
        expect(query.get('redirectUrl')).toBe(window.location.href);
      });

      it('keeps a blocked popup an error when no click started it (the page loading)', async () => {
        (openLoginPopup as jest.Mock).mockRejectedValue(
          popupError('PopupRejectedError', 'Failed to open auth popup.'),
        );
        const { signIn, navigate } = createLoginConnector({
          prefersRedirect: false,
          hasUserGesture: false,
        });

        await expect(signIn()).rejects.toMatchObject({
          name: 'PopupRejectedError',
        });

        expect(navigate).not.toHaveBeenCalled();
      });

      it('does not redirect when the person closes the popup', async () => {
        (openLoginPopup as jest.Mock).mockRejectedValue(
          popupError('PopupClosedError', 'Login failed, popup was closed'),
        );
        const { signIn, navigate } = createLoginConnector({
          prefersRedirect: false,
        });

        await expect(signIn()).rejects.toThrow('popup was closed');

        expect(navigate).not.toHaveBeenCalled();
      });

      it('keeps the popup without offline_access, which a redirect needs to come back signed in', async () => {
        (openLoginPopup as jest.Mock).mockRejectedValue(
          popupError('PopupRejectedError', 'Failed to open auth popup.'),
        );
        const { signIn, navigate } = createLoginConnector({
          prefersRedirect: true,
        });

        await expect(
          signIn(new Set(['openid', 'profile', 'email'])),
        ).rejects.toMatchObject({ name: 'PopupRejectedError' });

        expect(openLoginPopup).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
      });

      it('redirects every device when the redirect flow is configured', async () => {
        const { signIn, navigate } = createLoginConnector({
          prefersRedirect: false,
          redirectFlowConfigured: true,
        });

        signIn();
        await settle();

        expect(openLoginPopup).not.toHaveBeenCalled();
        expect(redirectQuery(navigate).get('flow')).toBe('redirect');
      });

      it('ends the sign-in when the person comes back from Dex with the Back button', async () => {
        const { signIn, navigate } = createLoginConnector({
          prefersRedirect: true,
        });

        const session = signIn();
        await settle();
        expect(navigate).toHaveBeenCalledTimes(1);
        // A page shown afresh is not a return to this one.
        window.dispatchEvent(pageShow({ persisted: false }));
        window.dispatchEvent(pageShow({ persisted: true }));

        await expect(session).rejects.toMatchObject({
          name: 'PopupClosedError',
          message: 'Sign-in was cancelled.',
        });
      });
    });

    describe('in the login dialog', () => {
      it('opens the popup on a desktop', async () => {
        (openLoginPopup as jest.Mock).mockResolvedValue(popupResponse);
        const { dialogLogin, navigate } = createLoginConnector({
          prefersRedirect: false,
        });

        await expect(dialogLogin()).resolves.toEqual(popupResponse);

        expect(navigate).not.toHaveBeenCalled();
      });

      it('asks before leaving the page when the browser blocks the popup', async () => {
        (openLoginPopup as jest.Mock).mockRejectedValue(
          popupError('PopupRejectedError', 'Failed to open auth popup.'),
        );
        const { dialogLogin, navigate } = createLoginConnector({
          prefersRedirect: false,
        });

        const error = (await dialogLogin().catch(e => e)) as PopupBlockedError;
        await settle();

        expect(isPopupBlockedError(error)).toBe(true);
        expect(navigate).not.toHaveBeenCalled();

        // The person chooses to continue in this tab.
        error.continueInThisTab();
        await settle();
        expect(redirectQuery(navigate).get('flow')).toBe('redirect');
      });

      it('offers no redirect without offline_access', async () => {
        (openLoginPopup as jest.Mock).mockRejectedValue(
          popupError('PopupRejectedError', 'Failed to open auth popup.'),
        );
        const { dialogLogin } = createLoginConnector({
          prefersRedirect: false,
        });

        const error = (await dialogLogin(new Set(['openid'])).catch(
          e => e,
        )) as Error;

        expect(error.name).toBe('PopupRejectedError');
        expect(isPopupBlockedError(error)).toBe(false);
      });

      it('redirects on a phone or tablet', async () => {
        const { dialogLogin, navigate } = createLoginConnector({
          prefersRedirect: true,
        });

        dialogLogin();
        await settle();

        expect(openLoginPopup).not.toHaveBeenCalled();
        expect(redirectQuery(navigate).get('flow')).toBe('redirect');
      });
    });

    describe('back from a redirect', () => {
      it('does not start another login when the page finds no session', async () => {
        const { connector, navigate } = createLoginConnector({
          prefersRedirect: true,
        });
        jest
          .spyOn(global, 'fetch')
          .mockResolvedValue(new Response('', { status: 401 }));

        await expect(
          connector.refreshSession({ scopes }),
        ).rejects.toMatchObject({ status: 401 });

        expect(navigate).not.toHaveBeenCalled();
        expect(openLoginPopup).not.toHaveBeenCalled();
      });
    });
  });
});

function pageShow({ persisted }: { persisted: boolean }): Event {
  const event = new Event('pageshow');
  Object.defineProperty(event, 'persisted', { value: persisted });
  return event;
}

/**
 * The promise, marked handled: a redirect a test leaves under way is ended
 * by a later test's pageshow, which must not fail that test.
 */
function handled<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  return promise;
}
