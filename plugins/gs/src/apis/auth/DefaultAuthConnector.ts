/*
 * This is a copy of the https://github.com/backstage/backstage/blob/v1.40.1/packages/core-app-api/src/lib/AuthConnector/DefaultAuthConnector.ts
 * that uses a custom DiscoveryApiClient.
 */

/*
 * Copyright 2020 The Backstage Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import {
  AuthConnector,
  AuthConnectorCreateSessionOptions,
  AuthConnectorRefreshSessionOptions,
  openLoginPopup,
  PopupOptions,
} from '@backstage/core-app-api';
import {
  AuthProviderInfo,
  ConfigApi,
  OAuthRequestApi,
  OAuthRequester,
} from '@backstage/core-plugin-api';
import {
  DiscoveryApiClient,
  NO_INSTALLATION,
} from '../discovery/DiscoveryApiClient';
import {
  CONNECTOR_ID_PARAM,
  SignInConnectorMemory,
} from './signInConnectorMemory';
import {
  ClusterTokenError,
  type ClusterTokenErrorReason,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import {
  ProviderCookieQueue,
  providerCookieQueue,
} from './providerCookieQueue';
import { sessionEndReasonOf } from './mainSessionEnd';
import {
  canLoginByRedirect,
  isPopupBlocked,
  loginCancelledError,
  PopupBlockedError,
  prefersRedirectLogin,
} from './loginFlow';
import { hasUserGesture as defaultHasUserGesture } from './userGesture';
import type { MainSessionEndReason } from '@giantswarm/backstage-plugin-gs-react';

let warned = false;

/**
 * How long a `/refresh` or `/logout` may take: the provider's other cookie
 * requests wait for it (see {@link ProviderCookieQueue}), so one that stalls
 * fails instead of holding them for the rest of the page's life.
 */
const COOKIE_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Short-lived cluster token minted by the cluster token broker.
 */
export type ClusterToken = {
  token: string;
  expiresInSeconds?: number;
};

/**
 * What a cluster token mint may ask for: `minLifetimeLeft`, the share of its
 * lifetime (0 to 1) the token must still have, so a token the broker cached
 * with less is exchanged anew.
 */
export type ClusterTokenRequest = {
  minLifetimeLeft?: number;
};

/**
 * {@link DefaultAuthConnector.refreshSession}'s options: Backstage's, plus
 * {@link ClusterTokenRequest.minLifetimeLeft} for a broker-backed cluster. A
 * cookie refresh always comes back with a new token.
 */
export type RefreshSessionOptions = AuthConnectorRefreshSessionOptions &
  ClusterTokenRequest;

export { ClusterTokenError, type ClusterTokenErrorReason };

type Options<AuthSession> = {
  /**
   * DiscoveryApi instance used to locate the auth backend endpoint.
   */
  discoveryApi: DiscoveryApiClient;
  /**
   * Environment hint passed on to auth backend, for example 'production' or 'development'
   */
  environment: string;
  /**
   * Information about the auth provider to be shown to the user.
   * The ID Must match the backend auth plugin configuration, for example 'google'.
   */
  provider: AuthProviderInfo;
  /**
   * API used to instantiate an auth requester.
   */
  oauthRequestApi: OAuthRequestApi;
  /**
   * Function used to join together a set of scopes, defaults to joining with a space character.
   */
  joinScopes?: (scopes: Set<string>) => string;
  /**
   * Function used to transform an auth response into the session type.
   */
  sessionTransform?(response: any): AuthSession | Promise<AuthSession>;
  /**
   * ConfigApi instance used to configure authentication flow of pop-up or redirect.
   */
  configApi?: ConfigApi;
  /**
   * Options used to configure auth popup
   */
  popupOptions?: PopupOptions;
  /**
   * Whether this device logs in through a redirect rather than a popup
   * (phones and tablets); {@link prefersRedirectLogin} unless a test brings
   * its own. `enableExperimentalRedirectFlow` makes every device redirect.
   */
  prefersRedirect?: () => boolean;
  /** Sends the page to the login redirect; a test brings its own. */
  navigate?: (url: string) => void;
  /**
   * Whether a click or tap started what runs now; the browser's user
   * activation unless a test brings its own. A sign-in without one never
   * leaves the page.
   */
  hasUserGesture?: () => boolean;
  /**
   * Optional function used to silently mint a cluster token through the
   * token broker. When provided, refreshSession tries it before the
   * cookie-based refresh, so broker-covered clusters never trigger a login
   * popup. Returning undefined or throwing falls back to the legacy flow.
   */
  clusterTokenProvider?: (
    request?: ClusterTokenRequest,
  ) => Promise<ClusterToken | undefined>;
  /**
   * True for the main sign-in provider (the one whose id equals
   * `gs.authProvider`). Its id may follow the `oidc-<name>` shape, but it is
   * NOT installation-scoped, so it must not derive an installation id from its
   * provider id (doing so wrongly drives auth discovery into the
   * installation-scoped, installations-dependent branch pre-sign-in).
   */
  isMainProvider?: boolean;
  /**
   * Extra query parameters for the backend's `/start` endpoint, i.e. for the
   * login popup (or redirect) only -- never for `/refresh`. The Giant Swarm
   * OIDC authenticator forwards `connector_id` to Dex, which pins the
   * upstream identity provider for that sign-in.
   */
  startParams?: Record<string, string>;
  /**
   * Where this browser remembers the Dex connector it signed in with. A
   * connector pinned through `startParams` records its connector after a
   * successful login popup; an unpinned connector sends the remembered one on
   * its popups and redirects (never on `/refresh`), so silent re-logins of the
   * main provider return to the connector the person can actually use.
   * Signing out, or an instant popup of an unpinned connector (the login
   * page's own card being picked), forgets it.
   */
  signInConnectorMemory?: SignInConnectorMemory;
  /**
   * Where the provider's cookie requests wait their turn; the page's shared
   * queue unless a test brings its own.
   */
  cookieQueue?: ProviderCookieQueue;
  /**
   * Told when the backend refuses a `/refresh` in a way that ends the
   * session, with the reason (see `sessionEndReasonOf`). The session manager
   * that called the refresh drops its error, so this is the only place the
   * reason is seen.
   */
  onSessionEnded?: (reason: MainSessionEndReason) => void;
};

function defaultJoinScopes(scopes: Set<string>) {
  return [...scopes].join(' ');
}

/**
 * DefaultAuthConnector is the default auth connector in Backstage. It talks to the
 * backend auth plugin through the standardized API, and requests user permission
 * via the OAuthRequestApi.
 */
export class DefaultAuthConnector<
  AuthSession,
> implements AuthConnector<AuthSession> {
  private readonly discoveryApi: DiscoveryApiClient;
  private readonly environment: string;
  private readonly provider: AuthProviderInfo;
  private readonly joinScopesFunc: (scopes: Set<string>) => string;
  private readonly authRequester: OAuthRequester<AuthSession>;
  private readonly sessionTransform: (response: any) => Promise<AuthSession>;
  private readonly enableExperimentalRedirectFlow: boolean;
  private readonly popupOptions: PopupOptions | undefined;
  private readonly prefersRedirect: () => boolean;
  private readonly navigate: (url: string) => void;
  private readonly hasUserGesture: () => boolean;
  private readonly clusterTokenProvider?: (
    request?: ClusterTokenRequest,
  ) => Promise<ClusterToken | undefined>;
  private readonly isMainProvider: boolean;
  private readonly startParams: Record<string, string>;
  private readonly signInConnectorMemory?: SignInConnectorMemory;
  private readonly cookieQueue: ProviderCookieQueue;
  private readonly onSessionEnded?: (reason: MainSessionEndReason) => void;
  constructor(options: Options<AuthSession>) {
    const {
      configApi,
      discoveryApi,
      environment,
      provider,
      joinScopes = defaultJoinScopes,
      oauthRequestApi,
      sessionTransform = id => id,
      popupOptions,
      prefersRedirect = prefersRedirectLogin,
      navigate = url => {
        window.location.href = url;
      },
      hasUserGesture = defaultHasUserGesture,
      clusterTokenProvider,
      isMainProvider = false,
      startParams = {},
      signInConnectorMemory,
      cookieQueue = providerCookieQueue,
      onSessionEnded,
    } = options;

    if (!warned && !configApi) {
      // eslint-disable-next-line no-console
      console.warn(
        'DEPRECATION WARNING: Authentication providers require a configApi instance to configure the authentication flow. Please provide one to the authentication provider constructor.',
      );
      warned = true;
    }

    this.enableExperimentalRedirectFlow = configApi
      ? (configApi.getOptionalBoolean('enableExperimentalRedirectFlow') ??
        false)
      : false;

    this.authRequester = oauthRequestApi.createAuthRequester({
      provider,
      onAuthRequest: scopes => this.login(scopes, 'dialog'),
    });

    this.discoveryApi = discoveryApi;
    this.environment = environment;
    this.provider = provider;
    this.joinScopesFunc = joinScopes;
    this.sessionTransform = sessionTransform;
    this.popupOptions = popupOptions;
    this.prefersRedirect = prefersRedirect;
    this.navigate = navigate;
    this.hasUserGesture = hasUserGesture;
    this.clusterTokenProvider = clusterTokenProvider;
    this.isMainProvider = isMainProvider;
    this.startParams = startParams;
    this.signInConnectorMemory = signInConnectorMemory;
    this.cookieQueue = cookieQueue;
    this.onSessionEnded = onSessionEnded;
  }

  async createSession(
    options: AuthConnectorCreateSessionOptions,
  ): Promise<AuthSession> {
    // Broker-backed clusters never open a per-cluster login popup. A new
    // session is minted exactly like a refresh -- through the broker, which
    // itself triggers the single main Dex login when the main session is gone.
    if (this.clusterTokenProvider) {
      return this.mintBrokerSession(options.scopes);
    }
    if (options.instantPopup) {
      // An instant popup is the login page's own card being picked. The
      // unpinned card stands for the deployment's default connector, so
      // choosing it explicitly drops whatever connector this browser
      // remembered from an earlier sign-in through a pinned card.
      if (!this.pinnedConnectorId()) {
        this.signInConnectorMemory?.forget();
      }
      return this.login(options.scopes, 'signInPage');
    }
    return this.authRequester(options.scopes);
  }

  async refreshSession(options?: RefreshSessionOptions): Promise<any> {
    // Broker-backed clusters are broker-only: no cookie `/refresh`, no popup.
    // A failure surfaces as a typed ClusterTokenError instead of silently
    // falling back to a legacy flow that 404s for private clusters.
    if (this.clusterTokenProvider) {
      return this.mintBrokerSession(options?.scopes, {
        minLifetimeLeft: options?.minLifetimeLeft,
      });
    }

    let authInfo: unknown;
    try {
      authInfo = await this.cookieQueue.refresh(
        this.provider.id,
        options?.scopes,
        () => this.fetchRefresh(options?.scopes),
      );
    } catch (error) {
      // A redirect sign-in that comes back without a session did not
      // complete: its connector is not remembered.
      this.signInConnectorMemory?.dropPending();
      throw error;
    }
    this.signInConnectorMemory?.commitPending();
    return await this.sessionTransform(authInfo);
  }

  private async fetchRefresh(scopes?: Set<string>): Promise<unknown> {
    const res = await fetch(
      await this.buildUrl('/refresh', {
        optional: true,
        ...(scopes && { scope: this.joinScopesFunc(scopes) }),
      }),
      {
        headers: {
          'x-requested-with': 'XMLHttpRequest',
        },
        credentials: 'include',
        signal: AbortSignal.timeout(COOKIE_REQUEST_TIMEOUT_MS),
      },
    ).catch(error => {
      throw new Error(`Auth refresh request failed, ${error}`);
    });

    if (!res.ok) {
      const error: any = new Error(
        `Auth refresh request failed, ${res.statusText}`,
      );
      error.status = res.status;
      if (this.onSessionEnded && res.status === 401) {
        const body = await res.json().catch(() => undefined);
        const reason = sessionEndReasonOf(body);
        if (reason) {
          this.onSessionEnded(reason);
        }
      }
      throw error;
    }

    const authInfo = await res.json();

    if (authInfo.error) {
      const error = new Error(authInfo.error.message);
      if (authInfo.error.name) {
        error.name = authInfo.error.name;
      }
      throw error;
    }
    return authInfo;
  }

  /**
   * Mints a session for a broker-backed cluster through the injected
   * `clusterTokenProvider`. The provider triggers the single main Dex login
   * when the main session is missing and throws a typed {@link ClusterTokenError}
   * on a real broker failure -- both propagate to the caller unchanged so the
   * cluster-access status UI can react. No cookie refresh, no per-cluster popup.
   */
  private async mintBrokerSession(
    scopes?: Set<string>,
    request?: ClusterTokenRequest,
  ): Promise<AuthSession> {
    const clusterToken = await this.clusterTokenProvider!(request);
    if (!clusterToken) {
      throw new ClusterTokenError(
        this.installationId() ?? this.provider.id,
        'unknown',
      );
    }
    return await this.sessionTransform({
      providerInfo: {
        idToken: clusterToken.token,
        accessToken: clusterToken.token,
        scope: scopes ? this.joinScopesFunc(scopes) : '',
        expiresInSeconds: clusterToken.expiresInSeconds,
      },
    });
  }

  async removeSession(): Promise<void> {
    const logoutUrl = await this.buildUrl('/logout');
    const res = await this.cookieQueue
      .endSession(this.provider.id, () =>
        fetch(logoutUrl, {
          method: 'POST',
          headers: {
            'x-requested-with': 'XMLHttpRequest',
          },
          credentials: 'include',
          signal: AbortSignal.timeout(COOKIE_REQUEST_TIMEOUT_MS),
        }),
      )
      .catch(error => {
        throw new Error(`Logout request failed, ${error}`);
      });

    if (!res.ok) {
      const error: any = new Error(`Logout request failed, ${res.statusText}`);
      error.status = res.status;
      throw error;
    }

    // Signing out ends the sign-in this memory belongs to; the next login
    // page visit starts from the deployment's default connector again.
    this.signInConnectorMemory?.forget();
  }

  /** The connector this connector instance is pinned to, if any. */
  private pinnedConnectorId(): string | undefined {
    return this.startParams[CONNECTOR_ID_PARAM];
  }

  /**
   * Query parameters for the next `/start`: the explicit pin wins; an
   * unpinned connector falls back to the connector this browser remembers.
   */
  private loginStartParams(): Record<string, string> {
    const remembered = this.pinnedConnectorId()
      ? undefined
      : this.signInConnectorMemory?.get();
    return remembered
      ? { ...this.startParams, [CONNECTOR_ID_PARAM]: remembered }
      : { ...this.startParams };
  }

  /** Records the connector a successful login went through, if it named one. */
  private rememberConnector(startParams: Record<string, string>): void {
    const connectorId = startParams[CONNECTOR_ID_PARAM];
    if (connectorId) {
      this.signInConnectorMemory?.remember(connectorId);
    }
  }

  /**
   * Logs in interactively, from the sign-in page (`signInPage`, nothing on
   * the page to lose) or from the login dialog (`dialog`, a re-login
   * mid-session):
   *
   * - `enableExperimentalRedirectFlow` redirects, always;
   * - a phone or tablet redirects, when the scopes can come back from a
   *   redirect signed in (see {@link canLoginByRedirect}); on the sign-in
   *   page only after a click or tap, so loading the page never leaves it;
   * - otherwise the popup opens. When the browser blocks it, the sign-in
   *   page redirects (after a click or tap), and the dialog rejects with a
   *   {@link PopupBlockedError} that lets the person choose the redirect.
   *
   * A popup the person closes stays a failed login.
   */
  private async login(
    scopes: Set<string>,
    from: 'signInPage' | 'dialog',
  ): Promise<AuthSession> {
    if (this.enableExperimentalRedirectFlow) {
      return this.executeRedirect(scopes);
    }
    const redirectable = canLoginByRedirect(scopes);
    const tapped = from === 'dialog' || this.hasUserGesture();
    if (redirectable && this.prefersRedirect()) {
      if (!tapped) {
        throw loginCancelledError(
          'Signing in on this device starts with a tap on the sign-in button.',
        );
      }
      return this.executeRedirect(scopes);
    }
    try {
      return await this.showPopup(scopes);
    } catch (error) {
      if (!isPopupBlocked(error) || !redirectable || !tapped) {
        throw error;
      }
      if (from === 'dialog') {
        throw new PopupBlockedError(() => this.executeRedirect(scopes));
      }
      return this.executeRedirect(scopes);
    }
  }

  private async showPopup(scopes: Set<string>): Promise<AuthSession> {
    const scope = this.joinScopesFunc(scopes);
    const startParams = this.loginStartParams();
    const popupUrl = await this.buildUrl('/start', {
      ...startParams,
      scope,
      origin: window.location.origin,
      flow: 'popup',
    });

    const width = this.popupOptions?.size?.fullscreen
      ? window.screen.width
      : this.popupOptions?.size?.width || 450;

    const height = this.popupOptions?.size?.fullscreen
      ? window.screen.height
      : this.popupOptions?.size?.height || 730;

    const payload = await openLoginPopup({
      url: popupUrl,
      name: `${this.provider.title} Login`,
      width,
      height,
    });

    // Only a completed login counts: a closed or failed popup leaves the
    // memory as it was.
    this.rememberConnector(startParams);
    // The popup set a new session cookie: no refresh sent for the previous
    // session is joined or sent for this one.
    this.cookieQueue.sessionChanged(this.provider.id);
    return await this.sessionTransform(payload);
  }

  private async executeRedirect(scopes: Set<string>): Promise<never> {
    const scope = this.joinScopesFunc(scopes);
    const startParams = this.loginStartParams();
    // The redirect leaves the page, so its outcome cannot be observed here:
    // the connector stays pending until the page comes back with a session.
    const connectorId = startParams[CONNECTOR_ID_PARAM];
    if (connectorId) {
      this.signInConnectorMemory?.rememberPending(connectorId);
    }
    // Back from the login, the browser may restore this page from its
    // back/forward cache, with this login still under way: end it there, so
    // the sign-in buttons work again.
    const cancelled = new Promise<never>((_, reject) => {
      const onPageShow = (event: PageTransitionEvent) => {
        if (!event.persisted) {
          return;
        }
        window.removeEventListener('pageshow', onPageShow);
        this.signInConnectorMemory?.dropPending();
        reject(loginCancelledError('Sign-in was cancelled.'));
      };
      window.addEventListener('pageshow', onPageShow);
    });
    // The auth backend sends the person back to this very page.
    this.navigate(
      await this.buildUrl('/start', {
        ...startParams,
        scope,
        origin: window.location.origin,
        redirectUrl: window.location.href,
        flow: 'redirect',
      }),
    );
    // Settles only when the person comes back to this very page.
    return cancelled;
  }

  /**
   * Installation name encoded in the provider id (e.g. `oidc-golem` -> `golem`).
   * Returns undefined when the id does not follow the `oidc-` convention, and
   * always for the main sign-in provider: even though its id may share the
   * `oidc-<name>` shape, it is not installation-scoped, so treating it as such
   * would route pre-sign-in auth discovery through the installations-dependent
   * branch and deadlock the boot sequence.
   */
  private installationId(): string | undefined {
    if (this.isMainProvider) {
      return undefined;
    }
    return this.provider.id.split('oidc-')[1];
  }

  private async buildUrl(
    path: string,
    query?: { [key: string]: string | boolean | undefined },
  ): Promise<string> {
    // The main sign-in provider is not installation-scoped: pass the sentinel
    // so getBaseUrl neither consults the static current-installation fallback
    // nor applies a per-installation `backendUrl` override (either would
    // mis-scope its token refresh). Per-installation providers pass their own
    // installation name (or undefined when the id is not `oidc-`-scoped).
    const installation = this.isMainProvider
      ? NO_INSTALLATION
      : this.installationId();
    const baseUrl = await this.discoveryApi.getBaseUrl('auth', installation);

    const queryString = this.buildQueryString({
      ...query,
      env: this.environment,
    });

    return `${baseUrl}/${this.provider.id}${path}${queryString}`;
  }

  private buildQueryString(query?: {
    [key: string]: string | boolean | undefined;
  }): string {
    if (!query) {
      return '';
    }

    const queryString = Object.entries<string | boolean | undefined>(query)
      .map(([key, value]) => {
        if (typeof value === 'string') {
          return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
        } else if (value) {
          return encodeURIComponent(key);
        }
        return undefined;
      })
      .filter(Boolean)
      .join('&');

    if (!queryString) {
      return '';
    }
    return `?${queryString}`;
  }
}
