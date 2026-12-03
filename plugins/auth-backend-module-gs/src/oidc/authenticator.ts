import { LoggerService } from '@backstage/backend-plugin-api';
import { AuthenticationError } from '@backstage/errors';
import { OAuthAuthenticator } from '@backstage/plugin-auth-node';
import {
  oidcAuthenticator,
  OidcAuthResult,
} from '@backstage/plugin-auth-backend-module-oidc-provider';

type OidcContext = ReturnType<typeof oidcAuthenticator.initialize>;
type DiscoveryPromise = OidcContext['promise'];

/**
 * Dex's `connector_id` authorization parameter: it skips Dex's connector
 * picker and sends the user straight to one upstream identity provider.
 *
 * A deployment pins its default connector with the upstream
 * `startUrlSearchParams.connector_id` provider setting; a sign-in request may
 * ask for another one by passing the same parameter on `/start`, which is how
 * the login page offers a fallback connector next to the default.
 */
export const CONNECTOR_ID_PARAM = 'connector_id';

/** Dex connector ids are plain identifiers; anything else is ignored. */
const CONNECTOR_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * The Dex connector a sign-in request asks for via the `/start` query, or
 * undefined when the request carries none (or a malformed one).
 */
export function requestedConnectorId(req: {
  query?: unknown;
}): string | undefined {
  const query = req.query as Record<string, unknown> | undefined;
  const value = query?.[CONNECTOR_ID_PARAM];
  if (typeof value !== 'string' || !CONNECTOR_ID_PATTERN.test(value)) {
    return undefined;
  }
  return value;
}

const REFRESH_FAILURE_REASONS = new Set([
  'invalid_request',
  'invalid_client',
  'invalid_grant',
  'unauthorized_client',
  'unsupported_grant_type',
  'invalid_scope',
  'invalid_target',
  'invalid_token',
  'server_error',
  'temporarily_unavailable',
  'access_denied',
  'login_required',
  'interaction_required',
  'consent_required',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'Error',
  'TypeError',
  'OPError',
  'RPError',
  'AggregateError',
  'TimeoutError',
  'AbortError',
  'AuthenticationError',
]);

/** Only known error codes and names are safe to log from an issuer response. */
function refreshFailureReason(error: unknown): string {
  if (typeof error !== 'object' || error === null) {
    return 'unknown';
  }
  const {
    error: oauthError,
    code,
    name,
  } = error as {
    error?: unknown;
    code?: unknown;
    name?: unknown;
  };
  for (const reason of [oauthError, code, name]) {
    if (typeof reason === 'string' && REFRESH_FAILURE_REASONS.has(reason)) {
      return reason;
    }
  }
  return 'unknown';
}

const SCOPE_WIDENED_REASON = 'scope_widened';

export interface GsOidcAuthenticatorOptions {
  /** The auth provider id, e.g. `oidc-golem`, named in the refresh log. */
  providerId: string;
  logger: LoggerService;
}

/**
 * The upstream oidc authenticator performs issuer discovery once in
 * initialize() and every request awaits that same promise, so a single failed
 * discovery (e.g. Dex briefly unreachable right after startup) is cached for
 * the lifetime of the process and permanently breaks login until the pod is
 * restarted.
 *
 * This wrapper memoizes discovery only on success: while discovery keeps
 * failing, each login attempt triggers a fresh one, and login recovers as
 * soon as the issuer is reachable again. Concurrent requests share the
 * in-flight attempt, so a flapping issuer is not hammered.
 *
 * It also lets a sign-in request choose the Dex connector: a `connector_id`
 * on `/start` replaces the configured default for that authorization request
 * (see {@link requestedConnectorId}).
 *
 * And it refuses to refresh a session with fewer scopes than the request asks
 * for (see `refresh`), so a widened `gs.auth.extraScopes` makes existing
 * sessions sign in again instead of forwarding a token that lacks the new
 * scopes.
 *
 * A failed refresh is logged at warn with the provider and
 * {@link refreshFailureReason}, never a token or identity value.
 */
export function createGsOidcAuthenticator(
  options: GsOidcAuthenticatorOptions,
): OAuthAuthenticator<OidcContext, OidcAuthResult> {
  const { providerId, logger } = options;
  const logRefreshFailure = (reason: string) =>
    logger.warn('Session refresh failed', { provider: providerId, reason });

  return {
    ...oidcAuthenticator,
    initialize(input) {
      let discovery: DiscoveryPromise | undefined;

      const track = (promise: DiscoveryPromise): DiscoveryPromise => {
        const attempt: DiscoveryPromise = promise.catch(err => {
          if (discovery === attempt) {
            discovery = undefined;
          }
          throw err;
        });
        // The rejection reaches whichever request awaits the promise; this
        // no-op handler only prevents an unhandled rejection when the failure
        // happens before any request is in flight.
        attempt.catch(() => {});
        return attempt;
      };

      // Initialize eagerly so config errors still fail startup, and use the
      // resulting discovery as the first attempt.
      const ctx = oidcAuthenticator.initialize(input);
      discovery = track(ctx.promise);

      return {
        initializedPrompt: ctx.initializedPrompt,
        searchParams: ctx.searchParams,
        get promise() {
          if (!discovery) {
            discovery = track(oidcAuthenticator.initialize(input).promise);
          }
          return discovery;
        },
      };
    },
    async start(input, ctx) {
      const connectorId = requestedConnectorId(input.req);
      if (!connectorId) {
        return oidcAuthenticator.start(input, ctx);
      }
      // Connector overrides are request-specific; issuer discovery stays lazy.
      const pinned: OidcContext = {
        initializedPrompt: ctx.initializedPrompt,
        searchParams: {
          ...ctx.searchParams,
          [CONNECTOR_ID_PARAM]: connectorId,
        },
        get promise() {
          return ctx.promise;
        },
      };
      return oidcAuthenticator.start(input, pinned);
    },
    async refresh(input, ctx) {
      // Refresh cannot widen a grant (RFC 6749 section 6). Refusing a wider
      // scope set prevents the adapter from reporting ungranted scopes.
      if (input.scopeAlreadyGranted === false) {
        logRefreshFailure(SCOPE_WIDENED_REASON);
        throw new AuthenticationError(
          'The session was signed in with fewer scopes than this refresh asks for; a refresh cannot widen the grant, so the person has to sign in again.',
        );
      }
      try {
        return await oidcAuthenticator.refresh(input, ctx);
      } catch (error) {
        logRefreshFailure(refreshFailureReason(error));
        throw error;
      }
    },
  };
}
