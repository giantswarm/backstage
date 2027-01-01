import {
  AuthConnector,
  AuthConnectorCreateSessionOptions,
  AuthConnectorRefreshSessionOptions,
  OAuth2Session,
} from '@backstage/core-app-api';
import {
  BackstageIdentityApi,
  OpenIdConnectApi,
  ProfileInfoApi,
} from '@backstage/core-plugin-api';
// The header the user's main Dex ID token travels in, which the backend
// exchanges through the muster token broker.
import { SUBJECT_TOKEN_HEADER } from '@giantswarm/backstage-plugin-gs-common';
import {
  LastSignInAttempt,
  withPostLoginRedirect,
} from '@giantswarm/backstage-plugin-muster-react';
import type {
  ExternalUrlConsentAnswer,
  ExternalUrlConsentApi,
} from '@giantswarm/backstage-plugin-ui-react';

/** The `sessionStorage` key of this tab's last GitHub connect. */
const SIGN_IN_ATTEMPT_KEY = 'gs.github.sign-in-attempt';

/** The backend route minting and revoking the GitHub token. */
export const GITHUB_TOKEN_PATH = '/api/auth/github-token';

/**
 * Coarse reason why the GitHub token could not be minted, mirroring the
 * backend route's `reason` field.
 */
export type GithubTokenErrorReason =
  | 'no_grant'
  | 'session-expired'
  | 'broker_unreachable'
  | 'broker_client_invalid'
  | 'subject_invalid'
  | 'exchange_failed'
  | 'unknown';

/**
 * The person holds no GitHub grant in muster (yet). `authUrl` is muster's
 * connect URL: one full-page visit connects the account, for this and every
 * later session, and comes back to the page that needed the token.
 */
export class GithubTokenError extends Error {
  readonly name = 'GithubTokenError';
  constructor(
    readonly reason: GithubTokenErrorReason,
    message?: string,
    readonly authUrl?: string,
  ) {
    super(message ?? `GitHub token request failed: ${reason}`);
  }
}

const GITHUB_TOKEN_ERROR_REASONS: ReadonlySet<string> = new Set([
  'no_grant',
  'broker_unreachable',
  'broker_client_invalid',
  'subject_invalid',
  'exchange_failed',
]);

async function readGithubTokenError(
  response: Response,
): Promise<GithubTokenError> {
  let reason: GithubTokenErrorReason =
    response.status >= 500 ? 'broker_unreachable' : 'exchange_failed';
  let message: string | undefined;
  let authUrl: string | undefined;
  try {
    const body = (await response.json()) as {
      error?: string;
      reason?: string;
      authUrl?: string;
    };
    if (body.reason && GITHUB_TOKEN_ERROR_REASONS.has(body.reason)) {
      reason = body.reason as GithubTokenErrorReason;
    }
    if (typeof body.error === 'string') {
      message = body.error;
    }
    if (typeof body.authUrl === 'string' && body.authUrl !== '') {
      authUrl = body.authUrl;
    }
  } catch {
    // Not JSON; the status decides.
  }
  return new GithubTokenError(reason, message, authUrl);
}

export type GithubGrantAuthConnectorOptions = {
  /** `backend.baseUrl`; the token route is served by the main backend. */
  backendBaseUrl: string;
  /**
   * The main login provider's API: its ID token is the broker's subject
   * token, its Backstage token authenticates the route, its profile is what
   * the settings card shows for "GitHub".
   */
  mainAuthApi: OpenIdConnectApi & BackstageIdentityApi & ProfileInfoApi;
  /** Defaults to the global fetch. */
  fetch?: typeof fetch;
  /**
   * Asks the person before muster's connect page replaces the current one;
   * nothing navigates without their click.
   */
  externalUrlConsentApi: Pick<ExternalUrlConsentApi, 'open'>;
  /** Defaults to the current window location. */
  currentUrl?: () => string;
  /** Defaults to the one this tab keeps in `sessionStorage`. */
  lastAttempt?: Pick<LastSignInAttempt, 'isRecent' | 'record' | 'clear'>;
};

/**
 * `AuthConnector` for Backstage's standard `githubAuthApiRef` on the person's
 * own GitHub grant in muster. There is no GitHub OAuth flow in the portal:
 *
 * - `refreshSession` and `createSession` mint from `POST /api/auth/github-token`,
 *   which exchanges the person's Dex ID token through muster's token broker
 *   for the grant's access token. The requested scopes are echoed as granted
 *   (a GitHub App user token carries none), and `expiresAt` is the token's
 *   remaining lifetime, so `OAuth2` re-mints three minutes before it ends
 *   while muster refreshes the grant underneath.
 * - When the person holds no grant, `createSession` asks them to open
 *   muster's connect page (the external URL consent dialog, showing the full
 *   address), which then replaces the current page and returns to it. A
 *   connect they do not open, or one that comes back without a grant, is not
 *   asked again at once: the consumer gets the error instead.
 * - `removeSession` revokes the grant in muster (`core_auth_logout`) for
 *   every session and every server of that issuer.
 */
export class GithubGrantAuthConnector implements AuthConnector<OAuth2Session> {
  private readonly backendBaseUrl: string;
  private readonly mainAuthApi: OpenIdConnectApi &
    BackstageIdentityApi &
    ProfileInfoApi;
  private readonly fetchFn: typeof fetch;
  private readonly externalUrlConsentApi: Pick<ExternalUrlConsentApi, 'open'>;
  private readonly currentUrl: () => string;
  private readonly lastAttempt: NonNullable<
    GithubGrantAuthConnectorOptions['lastAttempt']
  >;
  private consentPrompt?: Promise<ExternalUrlConsentAnswer>;

  constructor(options: GithubGrantAuthConnectorOptions) {
    this.backendBaseUrl = options.backendBaseUrl;
    this.mainAuthApi = options.mainAuthApi;
    this.fetchFn = options.fetch ?? ((...args) => fetch(...args));
    this.externalUrlConsentApi = options.externalUrlConsentApi;
    this.currentUrl = options.currentUrl ?? (() => window.location.href);
    this.lastAttempt =
      options.lastAttempt ?? new LastSignInAttempt(SIGN_IN_ATTEMPT_KEY);
  }

  async createSession(
    options: AuthConnectorCreateSessionOptions,
  ): Promise<OAuth2Session> {
    try {
      return await this.mint(options.scopes);
    } catch (error) {
      if (
        error instanceof GithubTokenError &&
        error.reason === 'no_grant' &&
        error.authUrl
      ) {
        const answer = await this.askToConnect(error.authUrl);
        if (answer === undefined) {
          throw new GithubTokenError(
            'no_grant',
            'GitHub is not connected in muster. Connect GitHub in muster and reload.',
            error.authUrl,
          );
        }
        if (answer !== 'accept') {
          throw new GithubTokenError(
            'no_grant',
            'GitHub is not connected: the connect page was not opened.',
            error.authUrl,
          );
        }
        // The page is navigating away; nothing to resolve.
        return new Promise(() => {});
      }
      throw error;
    }
  }

  /**
   * One consent prompt at a time: concurrent sessions share its answer, so a
   * decline reaches all of them. Every answer is recorded as an attempt, or
   * each token request would ask again. Resolves `undefined` when the last
   * attempt is recent.
   */
  private askToConnect(
    authUrl: string,
  ): Promise<ExternalUrlConsentAnswer | undefined> {
    if (this.consentPrompt) {
      return this.consentPrompt;
    }
    if (this.lastAttempt.isRecent()) {
      return Promise.resolve(undefined);
    }
    const prompt = this.externalUrlConsentApi
      .open({
        url: withPostLoginRedirect(authUrl, this.currentUrl()),
        requester: 'muster (GitHub connect)',
        message:
          'Connect your GitHub account in muster. The page comes back here once it is connected.',
        target: 'page',
      })
      .then(answer => {
        this.lastAttempt.record();
        return answer;
      })
      .finally(() => {
        this.consentPrompt = undefined;
      });
    this.consentPrompt = prompt;
    return prompt;
  }

  async refreshSession(
    options?: AuthConnectorRefreshSessionOptions,
  ): Promise<OAuth2Session> {
    return this.mint(options?.scopes);
  }

  async removeSession(): Promise<void> {
    const { token, subjectToken } = await this.credentials();
    const response = await this.fetchFn(
      `${this.backendBaseUrl}${GITHUB_TOKEN_PATH}/logout`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          [SUBJECT_TOKEN_HEADER]: subjectToken,
        },
      },
    ).catch(error => {
      throw new Error(`GitHub sign-out request failed, ${error}`);
    });
    if (!response.ok) {
      const error: any = new Error(
        `GitHub sign-out request failed, ${response.statusText}`,
      );
      error.status = response.status;
      throw error;
    }
  }

  private async credentials(): Promise<{
    token: string;
    subjectToken: string;
  }> {
    let subjectToken: string;
    let identity: Awaited<
      ReturnType<BackstageIdentityApi['getBackstageIdentity']>
    >;
    try {
      // The non-optional getters trigger the single main Dex login when the
      // main session is gone -- the only popup this connector ever causes.
      subjectToken = await this.mainAuthApi.getIdToken();
      identity = await this.mainAuthApi.getBackstageIdentity();
    } catch (error) {
      throw new GithubTokenError(
        'session-expired',
        'Main session expired and re-login did not complete',
      );
    }
    if (!subjectToken || !identity) {
      throw new GithubTokenError('session-expired');
    }
    return { token: identity.token, subjectToken };
  }

  private async mint(scopes?: Set<string>): Promise<OAuth2Session> {
    const { token, subjectToken } = await this.credentials();

    let response: Response;
    try {
      response = await this.fetchFn(
        `${this.backendBaseUrl}${GITHUB_TOKEN_PATH}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            [SUBJECT_TOKEN_HEADER]: subjectToken,
          },
        },
      );
    } catch (error) {
      throw new GithubTokenError(
        'broker_unreachable',
        `GitHub token request failed: ${error}`,
      );
    }
    if (!response.ok) {
      throw await readGithubTokenError(response);
    }

    const body = (await response.json()) as {
      token?: string;
      expiresInSeconds?: number;
    };
    if (!body.token) {
      throw new GithubTokenError('exchange_failed');
    }
    this.lastAttempt.clear();

    const profile =
      (await this.mainAuthApi.getProfile({ optional: true })) ?? {};

    return {
      providerInfo: {
        idToken: '',
        accessToken: body.token,
        // A GitHub App user access token carries no scopes; the grant is the
        // App's permissions. Echo what was asked so the session satisfies
        // the consumer's request.
        scopes: new Set(scopes ?? []),
        expiresAt: body.expiresInSeconds
          ? new Date(Date.now() + body.expiresInSeconds * 1000)
          : undefined,
      },
      profile,
    };
  }
}
