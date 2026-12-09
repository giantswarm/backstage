import { OAuth2, OAuth2Session } from '@backstage/core-app-api';
import {
  AuthRequestOptions,
  ConfigApi,
  OAuthRequestApi,
  SessionState,
} from '@backstage/core-plugin-api';
import { GSAuthProvidersApiCreateOptions } from './types';
import {
  AuthApi,
  AuthProvider,
  LastingAuthApi,
  GSAuthProvidersApi,
  gsAuthProvidersApiRef,
  MainSessionEnd,
} from '@giantswarm/backstage-plugin-gs-react';
import { MainSessionEndStore } from './mainSessionEnd';
import { GiantSwarmIcon } from '../../assets/icons/CustomIcons';
import {
  ClusterToken,
  ClusterTokenError,
  ClusterTokenErrorReason,
  ClusterTokenRequest,
  DefaultAuthConnector,
} from './DefaultAuthConnector';
import { LastingIdTokens } from './LastingIdTokens';
import { DiscoveryApiClient } from '../discovery/DiscoveryApiClient';
import { getOIDCScopes } from './scopes';
import { toOAuth2Session } from './toOAuth2Session';
import { GithubGrantAuthConnector } from './GithubGrantAuthConnector';
import {
  LocalStorageSignInConnectorMemory,
  SignInConnectorMemory,
} from './signInConnectorMemory';
import { ClusterAccessStatusApi } from '@giantswarm/backstage-plugin-gs-react';
import { SUBJECT_TOKEN_HEADER } from '@giantswarm/backstage-plugin-gs-common';
import { SESSION_EXPIRED_MESSAGE } from '@giantswarm/backstage-plugin-kubernetes-react';
import { getSignedInConfig } from '@giantswarm/backstage-plugin-gs-react';
import {
  InstallationConfig,
  readInstallationsConfig,
} from '@giantswarm/backstage-plugin-gs-react';
import { hasUserGesture } from './userGesture';
import {
  asLoginRequestCaller,
  asLoginRequestCallerApi,
} from './loginRequestCaller';
import type { ExternalUrlConsentApi } from '@giantswarm/backstage-plugin-ui-react';

const OIDC_PROVIDER_NAME_PREFIX = 'oidc-';
const MCP_PROVIDER_NAME_PREFIX = 'mcp-';

/**
 * `oidc-<installation>` -> `<installation>`; other provider names are shown as
 * they are.
 */
function mainProviderDisplayName(providerName: string): string {
  return providerName.startsWith(OIDC_PROVIDER_NAME_PREFIX)
    ? providerName.split(OIDC_PROVIDER_NAME_PREFIX)[1]
    : providerName;
}

/** Human-readable text shown in the cluster-access status popover. */
const CLUSTER_TOKEN_ERROR_MESSAGES: Record<ClusterTokenErrorReason, string> = {
  'session-expired': SESSION_EXPIRED_MESSAGE,
  subject_invalid: 'Your session was rejected, sign in again.',
  broker_unreachable: 'Token broker is unreachable',
  broker_timeout: 'Token broker did not answer in time -- try again shortly',
  broker_unavailable:
    'Token broker is briefly unavailable -- try again shortly',
  broker_client_invalid:
    'The portal could not authenticate to the token broker -- contact your platform team',
  exchange_failed: 'Token exchange failed',
  unknown: 'Cluster access failed',
};

const CLUSTER_TOKEN_ERROR_REASONS: ReadonlySet<string> = new Set([
  'broker_unreachable',
  'broker_timeout',
  'broker_unavailable',
  'broker_client_invalid',
  'exchange_failed',
  'subject_invalid',
]);

/**
 * Maps a failed cluster-token backend response to a coarse, UI-facing reason.
 * Prefers the backend's explicit `reason` field (Phase 2 enrichment) and falls
 * back to the HTTP status when the body is unparseable or unknown.
 */
async function readClusterTokenErrorReason(
  response: Response,
): Promise<ClusterTokenErrorReason> {
  try {
    const body = (await response.json()) as { reason?: string };
    if (body.reason && CLUSTER_TOKEN_ERROR_REASONS.has(body.reason)) {
      return body.reason as ClusterTokenErrorReason;
    }
  } catch {
    // Body was not JSON or had no reason -- fall back to the status code.
  }
  return response.status >= 500 ? 'broker_unreachable' : 'exchange_failed';
}

/**
 * A client for authenticating towards Giant Swarm Management APIs.
 *
 * @public
 */
export class GSAuthProviders implements GSAuthProvidersApi {
  private readonly configApi?: ConfigApi;
  private readonly discoveryApi: DiscoveryApiClient;
  private readonly oauthRequestApi: OAuthRequestApi;
  private readonly externalUrlConsentApi: ExternalUrlConsentApi;

  // Per-installation kubernetes auth providers/APIs are populated lazily by
  // `ensureInitialized()` once the signed-in config (with the installations)
  // loads from the authenticated backend endpoint (post main sign-in). They
  // start empty.
  private kubernetesAuthProviders: AuthProvider[] = [];
  private kubernetesAuthApis: { [providerName: string]: LastingAuthApi } = {};
  // The silent broker path, from the signed-in config, so known once
  // `ensureInitialized()` has run; empty until then, when there are no
  // per-installation providers to filter anyway. `gs.clusterTokenBroker.tokenUrl`
  // (muster) serves the installations marked with `clusterTokenAudience`; the
  // names under `gs.clusterTokenBroker.targets` are the installations whose
  // own Dex mints their token, with or without muster.
  private musterBrokerConfigured = false;
  private dexBrokerTargets = new Set<string>();
  private initialized = false;
  private initPromise: Promise<void> | undefined;

  // The main sign-in auth API is built synchronously from `gs.authProvider`
  // alone (which stays frontend-visible). It does NOT need `gs.installations`,
  // so sign-in works before installations are loaded.
  private readonly mainAuthApi?: LastingAuthApi;
  // The login page's fallback card: the main provider pinned to another Dex
  // connector. Built on first use, since most deployments configure none.
  private fallbackSignInAuthApi?: LastingAuthApi;

  private readonly mcpAuthProviders: AuthProvider[];
  private readonly mcpAuthApis: { [providerName: string]: AuthApi };

  // Backstage's standard GitHub auth API on the person's GitHub grant in
  // muster (`gs.github`). Built on first use; undefined when not configured.
  private githubAuthApi?: OAuth2;

  private readonly clusterAccessStatusApi?: ClusterAccessStatusApi;

  // Shared by the main sign-in API and the fallback card: the fallback card
  // records the connector it signed in with, the main API's re-login popups
  // read it. Per-installation and MCP providers have no say in it.
  private readonly signInConnectorMemory: SignInConnectorMemory;

  // Whether a person started what runs now: only then may a cluster-token
  // mint open the main sign-in.
  private readonly hasUserGesture: () => boolean;

  // Recorded by the main provider's connectors, cleared once either of its
  // APIs holds a session again.
  private readonly mainSessionEnd = new MainSessionEndStore();

  constructor(options: GSAuthProvidersApiCreateOptions) {
    this.configApi = options.configApi;
    this.discoveryApi = options.discoveryApi;
    this.oauthRequestApi = options.oauthRequestApi;
    this.externalUrlConsentApi = options.externalUrlConsentApi;
    this.clusterAccessStatusApi = options.clusterAccessStatusApi;
    this.signInConnectorMemory =
      options.signInConnectorMemory ?? new LocalStorageSignInConnectorMemory();
    this.hasUserGesture = options.hasUserGesture ?? hasUserGesture;

    this.mainAuthApi = this.createMainAuthApi();

    this.mcpAuthProviders = this.getMCPAuthProvidersFromConfig();
    this.mcpAuthApis = this.createMCPAuthApis();
  }

  static create(
    options: GSAuthProvidersApiCreateOptions,
  ): typeof gsAuthProvidersApiRef.T {
    return new GSAuthProviders(options);
  }

  /**
   * Builds the main sign-in OAuth2 client from `gs.authProvider` only, without
   * touching `gs.installations`. The main provider never uses the cluster-token
   * broker path (its own session IS the broker's subject token), so no
   * per-installation config is required.
   */
  private createMainAuthApi(): LastingAuthApi | undefined {
    const mainProviderName =
      this.configApi?.getOptionalString('gs.authProvider');
    if (!mainProviderName) {
      return undefined;
    }

    return this.createKubernetesAuthApi(
      mainProviderName,
      mainProviderDisplayName(mainProviderName),
      undefined,
      true,
    );
  }

  /**
   * Lazily builds the per-installation kubernetes auth providers/APIs once the
   * signed-in config has loaded from the backend. Safe to call repeatedly;
   * the work runs at most once.
   */
  async ensureInitialized(): Promise<void> {
    if (this.initialized) {
      return;
    }
    if (!this.initPromise) {
      this.initPromise = (async () => {
        try {
          const config = await getSignedInConfig();
          this.musterBrokerConfigured = Boolean(
            config.getOptionalString('gs.clusterTokenBroker.tokenUrl'),
          );
          this.dexBrokerTargets = new Set(
            config.getOptionalConfig('gs.clusterTokenBroker.targets')?.keys(),
          );
          this.kubernetesAuthProviders = this.buildKubernetesAuthProviders(
            readInstallationsConfig(config),
          );
          this.kubernetesAuthApis = this.buildKubernetesAuthApis(
            this.kubernetesAuthProviders,
          );
          this.initialized = true;
        } catch (error) {
          // Never latch a rejected promise: a permanently-cached rejection
          // would make every later `ensureInitialized()` re-await the same
          // failure and break k8s OIDC auth fleet-wide. Reset so a later call
          // can retry.
          this.initPromise = undefined;
          throw error;
        }
      })();
    }
    await this.initPromise;
  }

  private buildKubernetesAuthProviders(
    installations: InstallationConfig[],
  ): AuthProvider[] {
    // A single malformed installation entry must not take down auth for the
    // whole fleet: skip entries with a non-`oidc` auth provider or a
    // missing/invalid OIDC token provider (logging a warning) so the valid
    // installations still build.
    return installations.flatMap(installation => {
      const installationName = installation.name;
      const authProvider = installation.authProvider;
      if (!authProvider || authProvider !== 'oidc') {
        // eslint-disable-next-line no-console
        console.warn(
          `Skipping installation "${installationName}": OIDC auth provider is not configured.`,
        );
        return [];
      }
      const oidcTokenProvider = installation.oidcTokenProvider;

      if (
        !oidcTokenProvider ||
        !oidcTokenProvider.startsWith(OIDC_PROVIDER_NAME_PREFIX)
      ) {
        // eslint-disable-next-line no-console
        console.warn(
          `Skipping installation "${installationName}": OIDC token provider is not configured.`,
        );
        return [];
      }

      const providerDisplayName = oidcTokenProvider.split(
        OIDC_PROVIDER_NAME_PREFIX,
      )[1];

      return [
        {
          providerName: oidcTokenProvider,
          providerDisplayName,
          installationName,
          clusterTokenAudience: installation.clusterTokenAudience,
        },
      ];
    });
  }

  /**
   * Whether the installation is reached through the main login alone, so its
   * cluster token comes from the broker route and its own provider entry
   * leaves the settings page: a Dex target, or muster with the installation
   * marked covered (`clusterTokenAudience`). An installation muster does not
   * serve is never exchanged there: the broker would only answer
   * `invalid_target`.
   */
  private isBrokerCovered({
    installationName,
    clusterTokenAudience,
  }: AuthProvider): boolean {
    return (
      this.dexBrokerTargets.has(installationName) ||
      (this.musterBrokerConfigured && Boolean(clusterTokenAudience))
    );
  }

  /**
   * Returns a function that silently mints a per-cluster token through the
   * cluster token broker (the backend's /api/auth/cluster-token route), or
   * undefined when the installation is not broker-covered. The main auth
   * provider is excluded: its session is the broker's subject token.
   */
  private createClusterTokenProvider(
    provider: AuthProvider,
  ):
    | ((request?: ClusterTokenRequest) => Promise<ClusterToken | undefined>)
    | undefined {
    if (!this.configApi) {
      return undefined;
    }
    const { installationName, providerName } = provider;
    const mainProviderName =
      this.configApi.getOptionalString('gs.authProvider');
    if (
      !this.isBrokerCovered(provider) ||
      !mainProviderName ||
      providerName === mainProviderName
    ) {
      return undefined;
    }

    // The cluster token route is served by the main backend, not by
    // per-installation backend overrides.
    const backendBaseUrl = this.configApi.getString('backend.baseUrl');
    const statusApi = this.clusterAccessStatusApi;

    const mint = async ({ minLifetimeLeft }: ClusterTokenRequest = {}): Promise<
      ClusterToken | undefined
    > => {
      const mainAuthApi = this.getMainAuthApi();

      // Auto re-auth, only when a person acts: the interactive getters return
      // silently when the main Dex session exists and trigger the single main
      // SSO login when it is gone -- the only popup a broker-backed cluster
      // ever causes. A background read (a poll, a refetch, a probe) takes the
      // optional path instead, which refreshes silently where it can and ends
      // as session-expired without prompting. A declined/failed login
      // surfaces as the same typed session-expired error.
      //
      // A mint for a token that has to last always takes the optional path:
      // it runs only while the cluster session still holds a valid token,
      // which the caller falls back to, so it must never wait on a sign-in.
      const optional = minLifetimeLeft !== undefined || !this.hasUserGesture();
      // A sign-in a person's read opens is named as the mint's
      // (`data-login-requested-by`), apart from the portal fetch's.
      // A token that has to last is exchanged for a subject token that does
      // too, so the exchange never hinges on the main session's 3 minutes.
      const askMainLogin = async () => ({
        idToken:
          minLifetimeLeft === undefined
            ? await mainAuthApi.getIdToken({ optional })
            : await mainAuthApi.getLastingIdToken(minLifetimeLeft, {
                optional,
              }),
        identity: await mainAuthApi.getBackstageIdentity({ optional }),
      });
      let main: Awaited<ReturnType<typeof askMainLogin>>;
      try {
        main = await (optional
          ? askMainLogin()
          : asLoginRequestCaller('cluster-token-mint', askMainLogin));
      } catch (error) {
        throw new ClusterTokenError(
          installationName,
          'session-expired',
          'Main session expired and re-login did not complete',
        );
      }
      const { idToken, identity } = main;
      if (!idToken || !identity) {
        throw new ClusterTokenError(installationName, 'session-expired');
      }

      const url = new URL(
        `${backendBaseUrl}/api/auth/cluster-token/${encodeURIComponent(
          installationName,
        )}`,
      );
      if (minLifetimeLeft !== undefined) {
        url.searchParams.set('minLifetimeLeft', String(minLifetimeLeft));
      }

      let response: Response;
      try {
        response = await fetch(url.toString(), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${identity.token}`,
            [SUBJECT_TOKEN_HEADER]: idToken,
          },
        });
      } catch (error) {
        throw new ClusterTokenError(
          installationName,
          'broker_unreachable',
          `Cluster token request failed: ${error}`,
        );
      }
      if (!response.ok) {
        const reason = await readClusterTokenErrorReason(response);
        throw new ClusterTokenError(installationName, reason);
      }

      const { token, expiresInSeconds } = await response.json();
      if (!token) {
        throw new ClusterTokenError(installationName, 'exchange_failed');
      }
      return { token, expiresInSeconds };
    };

    return async request => {
      try {
        const clusterToken = await mint(request);
        // A successful token mint only proves the broker is reachable, not that
        // the cluster's apiserver is — so it must NOT be recorded as healthy here
        // (that showed a misleading green, e.g. right after un-muting an
        // unreachable installation, until the real probe corrected it to
        // degraded). Health is owned by the authoritative `/version` probe in
        // ClusterAccessConnector; the catch below still records the precise
        // broker-level failure states, which that probe defers to.
        return clusterToken;
      } catch (error) {
        // A failed mint for a token that has to last says nothing new about
        // access: the cluster session's own token is still valid and in use,
        // and the regular mint and the probe record what is wrong with it.
        if (
          error instanceof ClusterTokenError &&
          request?.minLifetimeLeft === undefined
        ) {
          const message = CLUSTER_TOKEN_ERROR_MESSAGES[error.reason];
          // A rejected/expired main session is fixed by the single SSO
          // re-login, so it is a session-expired state rather than a degraded
          // cluster.
          if (
            error.reason === 'session-expired' ||
            error.reason === 'subject_invalid'
          ) {
            statusApi?.recordSessionExpired(installationName, message);
          } else {
            statusApi?.recordDegraded(installationName, message);
          }
        }
        throw error;
      }
    };
  }

  /**
   * Builds the map of per-installation kubernetes auth APIs. The provider whose
   * name matches the main provider (`gs.authProvider`) reuses the already-built
   * main auth API instance, so the sign-in session and the per-cluster
   * credential source are one and the same OAuth2 client.
   */
  private buildKubernetesAuthApis(providers: AuthProvider[]): {
    [providerName: string]: LastingAuthApi;
  } {
    const mainProviderName =
      this.configApi?.getOptionalString('gs.authProvider');

    const entries = providers.map(provider => {
      const { providerName, providerDisplayName } = provider;
      if (providerName === mainProviderName && this.mainAuthApi) {
        return [providerName, this.mainAuthApi] as const;
      }
      return [
        providerName,
        this.createKubernetesAuthApi(
          providerName,
          providerDisplayName,
          this.createClusterTokenProvider(provider),
        ),
      ] as const;
    });

    return Object.fromEntries(entries);
  }

  /**
   * Creates a single kubernetes (OIDC) OAuth2 auth API. Shared by the main
   * sign-in provider (no cluster-token provider) and the lazily-built
   * per-installation providers (broker-backed cluster-token provider). Only
   * the main provider's instances -- the sign-in API and the fallback card --
   * take part in remembering the Dex connector of the browser's sign-in.
   *
   * The API carries `getLastingIdToken` (see {@link LastingIdTokens}), which
   * refreshes through the same connector.
   */
  private createKubernetesAuthApi(
    providerName: string,
    providerDisplayName: string,
    clusterTokenProvider?: (
      request?: ClusterTokenRequest,
    ) => Promise<ClusterToken | undefined>,
    isMainProvider = false,
    startParams?: Record<string, string>,
  ): LastingAuthApi {
    const authConnector = new DefaultAuthConnector({
      configApi: this.configApi,
      discoveryApi: this.discoveryApi,
      oauthRequestApi: this.oauthRequestApi,
      environment:
        this.configApi?.getOptionalString('auth.environment') ?? 'development',
      provider: {
        id: providerName,
        title: providerDisplayName,
        icon: GiantSwarmIcon,
      },
      clusterTokenProvider,
      isMainProvider,
      startParams,
      signInConnectorMemory: isMainProvider
        ? this.signInConnectorMemory
        : undefined,
      onSessionEnded: isMainProvider
        ? reason => this.mainSessionEnd.record(reason)
        : undefined,
      sessionTransform: toOAuth2Session,
      popupOptions: {
        size: {
          width: 600,
          height: 600,
        },
      },
    });

    const defaultScopes = getOIDCScopes(this.configApi);
    const authApi = OAuth2.create({ authConnector, defaultScopes });
    if (isMainProvider) {
      // The main API and the fallback card share one backend session: a
      // sign-in through either one restores it.
      authApi.sessionState$().subscribe(state => {
        if (state === SessionState.SignedIn) {
          this.mainSessionEnd.clear();
        }
      });
    }
    const lasting = new LastingIdTokens({
      authApi,
      refresh: async minLifetimeLeft => {
        const session: OAuth2Session = await authConnector.refreshSession({
          scopes: new Set(defaultScopes),
          minLifetimeLeft,
        });
        return session.providerInfo.idToken;
      },
    });
    return Object.assign(authApi, {
      getLastingIdToken: (
        minLifetimeLeft: number,
        request?: AuthRequestOptions,
      ) => lasting.getIdToken(minLifetimeLeft, request),
    });
  }

  private getMCPAuthProvidersFromConfig(): AuthProvider[] {
    const authProvidersConfig =
      this.configApi?.getOptionalConfig('auth.providers');
    if (!authProvidersConfig) {
      return [];
    }

    const providerNames = authProvidersConfig.keys();
    return providerNames
      .filter(providerName => providerName.startsWith(MCP_PROVIDER_NAME_PREFIX))
      .map(providerName => {
        const providerDisplayName = providerName.replace(/-/g, ' ');
        return {
          providerName,
          providerDisplayName,
          installationName: '',
        };
      });
  }

  private createMCPAuthApis() {
    const entries = this.mcpAuthProviders.map(
      ({ providerName, providerDisplayName }) => {
        const authConnector = new DefaultAuthConnector({
          configApi: this.configApi,
          discoveryApi: this.discoveryApi,
          oauthRequestApi: this.oauthRequestApi,
          environment:
            this.configApi?.getOptionalString('auth.environment') ??
            'development',
          provider: {
            id: providerName,
            title: providerDisplayName,
            icon: GiantSwarmIcon,
          },
          sessionTransform: toOAuth2Session,
          popupOptions: {
            size: {
              width: 600,
              height: 600,
            },
          },
        });

        return [
          providerName,
          OAuth2.create({
            authConnector,
            defaultScopes: getOIDCScopes(this.configApi),
          }),
        ];
      },
    );

    return Object.fromEntries(entries);
  }

  getProviders() {
    // Installations covered by the cluster token broker get their tokens
    // silently through the main login, so their separate provider entries
    // disappear from the settings page. The main login itself always stays.
    const mainProviderName =
      this.configApi?.getOptionalString('gs.authProvider');

    const kubernetesAuthProviders = this.kubernetesAuthProviders.filter(
      provider =>
        provider.providerName === mainProviderName ||
        !this.isBrokerCovered(provider),
    );

    return [...kubernetesAuthProviders, ...this.mcpAuthProviders];
  }

  getMainSessionEnd(): MainSessionEnd {
    return this.mainSessionEnd;
  }

  getBrokerCoveredInstallations(): string[] {
    const mainProviderName =
      this.configApi?.getOptionalString('gs.authProvider');

    return this.kubernetesAuthProviders
      .filter(
        provider =>
          provider.providerName !== mainProviderName &&
          this.isBrokerCovered(provider),
      )
      .map(({ installationName }) => installationName);
  }

  /**
   * The main login provider pinned to the fallback Dex connector
   * (`gs.signInFallbackProvider.connectorId`): same backend provider,
   * cookies and session as {@link getMainAuthApi}, with `connector_id` on the
   * authorization request so Dex skips its connector picker and sends the
   * user to that upstream IdP instead of the deployment's default one. A
   * sign-in through it is remembered for this browser, so the main API's
   * later re-login popups return to the same connector.
   */
  getFallbackSignInAuthApi(): LastingAuthApi {
    const mainProviderName =
      this.configApi?.getOptionalString('gs.authProvider');
    const connectorId = this.configApi?.getOptionalString(
      'gs.signInFallbackProvider.connectorId',
    );
    if (!mainProviderName || !connectorId) {
      throw new Error(
        'No fallback sign-in configured. "gs.signInFallbackProvider.connectorId" (with "gs.authProvider") is missing.',
      );
    }
    if (!this.fallbackSignInAuthApi) {
      this.fallbackSignInAuthApi = this.createKubernetesAuthApi(
        mainProviderName,
        mainProviderDisplayName(mainProviderName),
        undefined,
        true,
        { connector_id: connectorId },
      );
    }
    return this.fallbackSignInAuthApi;
  }

  /**
   * Backstage's standard GitHub auth API (`githubAuthApiRef`) implemented on
   * the person's own GitHub grant in muster: tokens are minted from
   * `POST /api/auth/github-token`, a missing grant asks the person to open
   * muster's connect (full-page, back to the current page), signing out
   * revokes the grant in muster. Configured by `gs.github`; returns undefined
   * otherwise, so the app can keep the upstream GitHub provider.
   *
   * The consumers -- the GitHub Actions and Pull Requests tabs, `ScmAuth`,
   * the scaffolder pickers -- keep their own GitHub clients; this only
   * supplies the token.
   */
  getGithubAuthApi(): AuthApi | undefined {
    if (!this.hasGithubAuthApi()) {
      return undefined;
    }
    if (!this.githubAuthApi) {
      const mainAuthApi = this.getMainAuthApi();
      const backendBaseUrl = this.configApi!.getString('backend.baseUrl');
      this.githubAuthApi = OAuth2.create({
        authConnector: new GithubGrantAuthConnector({
          backendBaseUrl,
          mainAuthApi: asLoginRequestCallerApi('github-grant', mainAuthApi),
          externalUrlConsentApi: this.externalUrlConsentApi,
        }),
        // What the portal's plugins ask for (see the app's github-auth
        // factory); echoed by the connector, since a GitHub App user token
        // carries no scopes of its own.
        defaultScopes: ['read:user', 'repo', 'read:org'],
      });
    }
    return this.githubAuthApi;
  }

  /** Whether `gs.github` puts the GitHub auth API on muster. */
  hasGithubAuthApi(): boolean {
    return Boolean(
      this.configApi?.getOptionalString('gs.github.brokerAudience') &&
      this.configApi?.getOptionalString('gs.authProvider'),
    );
  }

  getAuthApi(providerName: string) {
    if (this.mainAuthApi) {
      const mainProviderName =
        this.configApi?.getOptionalString('gs.authProvider');
      if (providerName === mainProviderName) {
        return this.mainAuthApi;
      }
    }
    return (
      this.kubernetesAuthApis[providerName] || this.mcpAuthApis[providerName]
    );
  }

  /**
   * Async lookup of a per-installation kubernetes auth API. Ensures the lazy
   * initialization (which needs installations loaded) has run first. Returns
   * `undefined` if the provider is not configured.
   */
  async getKubernetesAuthApi(
    providerName: string,
  ): Promise<LastingAuthApi | undefined> {
    await this.ensureInitialized();
    return this.kubernetesAuthApis[providerName];
  }

  getMainAuthApi(): LastingAuthApi {
    const authProviderName =
      this.configApi?.getOptionalString('gs.authProvider');

    if (!authProviderName) {
      throw new Error(
        'No main auth provider configured. "gs.authProvider" configuration is missing.',
      );
    }

    if (!this.mainAuthApi) {
      throw new Error(
        `Auth provider with name "${authProviderName}" is not configured.`,
      );
    }

    return this.mainAuthApi;
  }

  getKubernetesAuthApis() {
    return this.kubernetesAuthApis;
  }

  getMCPAuthApis() {
    return this.mcpAuthApis;
  }
}
