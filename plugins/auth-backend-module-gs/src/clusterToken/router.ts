import { createHash } from 'node:crypto';
import express from 'express';
import Router from 'express-promise-router';
import {
  HttpAuthService,
  LoggerService,
  RootConfigService,
} from '@backstage/backend-plugin-api';
import { Config, readDurationFromConfig } from '@backstage/config';
import { InputError, NotFoundError } from '@backstage/errors';
import { durationToMilliseconds } from '@backstage/types';
// The header the frontend forwards the user's main Dex ID token in, which the
// broker exchanges for a per-management-cluster token. Backstage does not
// expose provider sessions server-side, so the token travels alongside the
// regular Backstage credentials (same pattern the AI chat uses for MCP auth).
import {
  jwtLifetimeSeconds,
  SUBJECT_TOKEN_HEADER,
} from '@giantswarm/backstage-plugin-gs-common';
import {
  classifyProbeFailure,
  SharedCallCache,
} from '@giantswarm/backstage-plugin-gs-node';
import { oauthTokenErrorCode } from '../oauth2/errors';

const TOKEN_EXCHANGE_GRANT_TYPE =
  'urn:ietf:params:oauth:grant-type:token-exchange';
const ID_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:id_token';

/**
 * Minimum remaining lifetime before a cached token is re-exchanged. Must be
 * larger than the frontend's session refresh margin (3 minutes in OAuth2's
 * sessionShouldRefresh), so a refresh-triggering request never gets a token
 * that immediately triggers another refresh.
 *
 * A request that needs more names it in `minLifetimeLeft` (an agent turn,
 * whose token has to outlast the turn): see {@link readMinLifetimeLeft}.
 */
const EXPIRY_SKEW_SECONDS = 240;

/** Fallback lifetime when the broker response carries no expires_in. */
const DEFAULT_EXPIRES_IN_SECONDS = 300;

/** Includes the response body and fits within the caller's 15 s deadline. */
const BROKER_TIMEOUT_MS = 10_000;

/** Default of `gs.clusterTokenBroker.failedExchangeTtl`. */
const DEFAULT_FAILED_EXCHANGE_TTL_MS = 30_000;

type CachedToken = {
  token: string;
  /**
   * The token's whole lifetime: its `exp` − `iat` when it is a JWT (both on
   * the issuer's clock), else its `expires_in`, as if just issued.
   */
  lifetimeMs: number;
  /** When it expires on this backend's clock: the exchange plus expires_in. */
  expiresAt: number;
};

/**
 * The `minLifetimeLeft` query parameter: the share of its lifetime (0 to 1)
 * a cached token must still have to be served, so the caller gets a token
 * that lasts. Undefined when absent; anything but a number in (0, 1] is an
 * InputError.
 */
function readMinLifetimeLeft(req: express.Request): number | undefined {
  const raw = req.query.minLifetimeLeft;
  if (raw === undefined) {
    return undefined;
  }
  const value = typeof raw === 'string' ? Number(raw) : NaN;
  if (!(value > 0 && value <= 1)) {
    throw new InputError(
      'minLifetimeLeft must be a number greater than 0 and at most 1',
    );
  }
  return value;
}

/**
 * One RFC 8693 token endpoint and the confidential client the portal
 * authenticates to it with. `muster` is the broker behind
 * `gs.clusterTokenBroker.tokenUrl`, `dex` an installation's own Dex under
 * `gs.clusterTokenBroker.targets.<installation>`.
 */
type TokenEndpoint = {
  kind: 'muster' | 'dex';
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
};

/**
 * A Dex that mints an installation's cluster token itself, for a portal
 * without a muster broker. Its `connectorId` names the Dex OIDC connector
 * that trusts the portal's main Dex issuer, and `scopes` the scope set of the
 * issued id_token, including Dex's cross-client scope for the apiserver's
 * client (`audience:server:client_id:<client>`).
 */
type DexTarget = TokenEndpoint & {
  kind: 'dex';
  connectorId: string;
  scopes: string;
};

function readDexTargets(brokerConfig: Config): Map<string, DexTarget> {
  const targetsConfig = brokerConfig.getOptionalConfig('targets');
  const targets = new Map<string, DexTarget>();
  for (const installation of targetsConfig?.keys() ?? []) {
    const target = targetsConfig!.getConfig(installation);
    targets.set(installation, {
      kind: 'dex',
      tokenUrl: target.getString('tokenUrl'),
      clientId: target.getString('clientId'),
      clientSecret: target.getString('clientSecret'),
      connectorId: target.getString('connectorId'),
      scopes: target.getString('scopes'),
    });
  }
  return targets;
}

/** Why an exchange gave no token, as the frontend reads it in `reason`. */
type ExchangeFailureReason =
  | 'broker_unreachable'
  | 'broker_timeout'
  | 'broker_unavailable'
  | 'broker_client_invalid'
  | 'subject_invalid'
  | 'exchange_failed';

/** What one exchange at the broker answered. */
type TokenExchangeResult =
  | { kind: 'success'; token: string; expiresInSeconds: number }
  | { kind: 'failure'; reason: ExchangeFailureReason; error: string };

/**
 * The key one exchange is shared and its failure kept under: the person, the
 * installation and a hash of the subject token, so a new sign-in is never
 * answered with the previous session's failure. The token itself is never
 * kept.
 */
function exchangeKey(
  userEntityRef: string,
  installation: string,
  subjectToken: string,
): string {
  return JSON.stringify([
    userEntityRef,
    installation,
    createHash('sha256').update(subjectToken).digest('base64url'),
  ]);
}

function readFailedExchangeTtlMs(brokerConfig: Config): number {
  if (!brokerConfig.has('failedExchangeTtl')) {
    return DEFAULT_FAILED_EXCHANGE_TTL_MS;
  }
  return durationToMilliseconds(
    readDurationFromConfig(brokerConfig, { key: 'failedExchangeTtl' }),
  );
}

/**
 * Extracts the OAuth 2.0 `error` code (RFC 6749 section 5.2) from a broker
 * error response body. Returns undefined for non-JSON bodies (e.g. an HTML
 * error page from a proxy sitting in front of the broker).
 */
function parseOAuthError(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as { error?: unknown };
    return oauthTokenErrorCode(parsed.error);
  } catch {
    return undefined;
  }
}

/** RFC 6749 §2.3.1 encodes each credential before joining them with a colon. */
function encodeClientCredential(value: string): string {
  return new URLSearchParams({ value }).toString().slice('value='.length);
}

export interface ClusterTokenRouterOptions {
  config: RootConfigService;
  logger: LoggerService;
  httpAuth: HttpAuthService;
}

/**
 * Creates the cluster token service router, exposed as
 * `POST /api/auth/cluster-token/:installation`.
 *
 * Given the caller's authenticated Backstage session and their main Dex ID
 * token (forwarded in the `gs-subject-token` header), it mints a short-lived
 * per-management-cluster token (RFC 8693 token exchange) and caches it per
 * (user, installation) with expiry-aware re-exchange; `?minLifetimeLeft=`
 * asks for a token with at least that share of its lifetime left, which a
 * cached one may not have. An installation with an
 * entry under `gs.clusterTokenBroker.targets` is exchanged at its own Dex;
 * every other one at the muster broker (`gs.clusterTokenBroker.tokenUrl`),
 * when one is configured. Exchanged tokens are returned to the frontend as
 * short-lived credentials and are never persisted.
 *
 * Concurrent requests of one person, installation and subject token share
 * one exchange, and a failed one is answered again for
 * `gs.clusterTokenBroker.failedExchangeTtl` without asking the broker. A
 * broker that does not answer within {@link BROKER_TIMEOUT_MS} gets
 * `broker_timeout`, which is not kept.
 *
 * Returns undefined when no broker is configured (`gs.clusterTokenBroker`).
 */
export function createClusterTokenRouter(
  options: ClusterTokenRouterOptions,
): express.Router | undefined {
  const { config, logger, httpAuth } = options;

  const brokerConfig = config.getOptionalConfig('gs.clusterTokenBroker');
  if (!brokerConfig) {
    return undefined;
  }

  const musterTokenUrl = brokerConfig.getOptionalString('tokenUrl');
  const muster: TokenEndpoint | undefined = musterTokenUrl
    ? {
        kind: 'muster',
        tokenUrl: musterTokenUrl,
        clientId: brokerConfig.getString('clientId'),
        clientSecret: brokerConfig.getString('clientSecret'),
      }
    : undefined;
  const scope = brokerConfig.getOptionalString('scope');
  const dexTargets = readDexTargets(brokerConfig);
  if (!muster && dexTargets.size === 0) {
    throw new Error(
      "gs.clusterTokenBroker needs a tokenUrl (the muster broker) or at least one entry under targets (an installation's own Dex)",
    );
  }

  const failedExchangeTtlMs = readFailedExchangeTtlMs(brokerConfig);

  const tokenCache = new Map<string, CachedToken>();
  const exchanges = new SharedCallCache<TokenExchangeResult>();
  const keepFor = (answer: TokenExchangeResult) =>
    answer.kind === 'failure' &&
    answer.reason !== 'broker_timeout' &&
    answer.reason !== 'broker_unreachable'
      ? failedExchangeTtlMs
      : 0;

  const pruneExpired = (now: number) => {
    for (const [key, value] of tokenCache) {
      if (value.expiresAt <= now) {
        tokenCache.delete(key);
      }
    }
  };

  const exchange = async (request: {
    endpoint: TokenEndpoint;
    dexTarget: DexTarget | undefined;
    audience: string;
    subjectToken: string;
    installation: string;
    cacheKey: string;
  }): Promise<TokenExchangeResult> => {
    const { endpoint, dexTarget, audience, installation } = request;
    const params = new URLSearchParams({
      grant_type: TOKEN_EXCHANGE_GRANT_TYPE,
      subject_token: request.subjectToken,
      subject_token_type: ID_TOKEN_TYPE,
    });
    if (dexTarget) {
      // Dex picks the upstream by connector_id and ignores `audience`; the
      // audience of the issued id_token comes from the cross-client scope.
      // An id_token, since Dex's default access token is opaque to the
      // kube-apiserver.
      params.set('connector_id', dexTarget.connectorId);
      params.set('scope', dexTarget.scopes);
      params.set('requested_token_type', ID_TOKEN_TYPE);
    } else {
      params.set('audience', audience);
      if (scope) {
        params.set('scope', scope);
      }
    }

    // One signal for the whole answer, body included.
    const signal = AbortSignal.timeout(BROKER_TIMEOUT_MS);
    const timedOut = (): TokenExchangeResult => {
      logger.warn('Cluster token exchange failed: token broker timed out', {
        installation,
        broker: endpoint.kind,
        reason: 'broker_timeout',
        timeoutMs: BROKER_TIMEOUT_MS,
      });
      return {
        kind: 'failure',
        reason: 'broker_timeout',
        error: 'Token broker did not answer in time',
      };
    };

    let response: Response;
    try {
      response = await fetch(endpoint.tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${Buffer.from(
            `${encodeClientCredential(endpoint.clientId)}:${encodeClientCredential(endpoint.clientSecret)}`,
          ).toString('base64')}`,
        },
        body: params.toString(),
        signal,
        redirect: 'error',
      });
    } catch (error) {
      if (signal.aborted) {
        return timedOut();
      }
      // A broker fault, not a user problem. Keep the installation out of the
      // message so the winston->Sentry bridge groups every installation's
      // outage into a single issue instead of one per installation.
      logger.warn('Cluster token exchange failed: token broker unreachable', {
        installation,
        broker: endpoint.kind,
        reason: 'broker_unreachable',
        cause: classifyProbeFailure(error, BROKER_TIMEOUT_MS),
      });
      return {
        kind: 'failure',
        reason: 'broker_unreachable',
        error: 'Token broker is unreachable',
      };
    }

    if (!response.ok) {
      let body = '';
      try {
        body = await response.text();
      } catch {
        if (signal.aborted) {
          return timedOut();
        }
      }
      tokenCache.delete(request.cacheKey);

      const oauthError = parseOAuthError(body);

      // The body stays out: an OAuth error_description can name the person.
      // The installation goes into metadata, never the message, so that Sentry
      // groups one broker fault into one issue.
      const meta = {
        installation,
        broker: endpoint.kind,
        status: response.status,
        oauthError: oauthError ?? null,
      };

      // The portal's own client credentials were refused: a broker
      // misconfiguration that hits every installation, not an expired session.
      if (oauthError === 'invalid_client') {
        logger.warn(
          'Cluster token exchange failed: portal could not authenticate to the broker (invalid_client)',
          { ...meta, reason: 'broker_client_invalid' },
        );
        return {
          kind: 'failure',
          reason: 'broker_client_invalid',
          error: 'Token exchange failed',
        };
      }

      // RFC 6749 §5.2 has no error code for an outage or a rate limit; the
      // status is the signal.
      if (response.status === 503 || response.status === 429) {
        logger.warn(
          'Cluster token exchange failed: token broker temporarily unavailable',
          { ...meta, reason: 'broker_unavailable' },
        );
        return {
          kind: 'failure',
          reason: 'broker_unavailable',
          error: 'Token broker is temporarily unavailable',
        };
      }

      // RFC 8693 §2.2.2 answers an invalid or unacceptable subject token with
      // invalid_request, which is what muster (mcp-oauth) sends. Dex sends
      // access_denied for a subject token its connector refuses, and
      // invalid_request only for a malformed request.
      const subjectRejected =
        oauthError === 'invalid_grant' ||
        oauthError === 'invalid_token' ||
        (endpoint.kind === 'muster' && oauthError === 'invalid_request') ||
        (endpoint.kind === 'dex' && oauthError === 'access_denied');
      if (subjectRejected) {
        logger.info(
          'Cluster token exchange rejected: subject token invalid or expired',
          { ...meta, reason: 'subject_invalid' },
        );
        return {
          kind: 'failure',
          reason: 'subject_invalid',
          error: 'Token exchange failed',
        };
      }

      // E.g. invalid_target: the broker does not serve this installation.
      logger.warn(
        'Cluster token exchange failed: broker rejected the exchange',
        { ...meta, reason: 'exchange_failed' },
      );
      return {
        kind: 'failure',
        reason: 'exchange_failed',
        error: 'Token exchange failed',
      };
    }

    let tokenResponse: unknown;
    try {
      tokenResponse = await response.json();
    } catch {
      if (signal.aborted) {
        return timedOut();
      }
      tokenResponse = {};
    }
    if (
      typeof tokenResponse !== 'object' ||
      tokenResponse === null ||
      !('access_token' in tokenResponse) ||
      typeof tokenResponse.access_token !== 'string' ||
      tokenResponse.access_token.length === 0 ||
      !('issued_token_type' in tokenResponse) ||
      typeof tokenResponse.issued_token_type !== 'string' ||
      tokenResponse.issued_token_type.length === 0 ||
      (dexTarget && tokenResponse.issued_token_type !== ID_TOKEN_TYPE) ||
      !('token_type' in tokenResponse) ||
      typeof tokenResponse.token_type !== 'string' ||
      !['bearer', 'n_a'].includes(tokenResponse.token_type.toLowerCase()) ||
      ('expires_in' in tokenResponse &&
        (typeof tokenResponse.expires_in !== 'number' ||
          !Number.isFinite(tokenResponse.expires_in) ||
          tokenResponse.expires_in <= 0))
    ) {
      logger.warn('Cluster token exchange failed: invalid token response', {
        installation,
        broker: endpoint.kind,
        reason: 'exchange_failed',
      });
      return {
        kind: 'failure',
        reason: 'exchange_failed',
        error: 'Token exchange failed',
      };
    }

    const now = Date.now();
    const expiresInSeconds =
      'expires_in' in tokenResponse
        ? (tokenResponse.expires_in as number)
        : DEFAULT_EXPIRES_IN_SECONDS;
    // The token's own lifetime when it says: a broker that hands out a
    // token it cached itself reports only what is left of it in
    // expires_in. What is left is still measured on this backend's clock
    // (now + expires_in), so no clock but the issuer's enters the lifetime.
    const token: CachedToken = {
      token: tokenResponse.access_token,
      lifetimeMs:
        (jwtLifetimeSeconds(tokenResponse.access_token) ?? expiresInSeconds) *
        1000,
      expiresAt: now + expiresInSeconds * 1000,
    };
    tokenCache.set(request.cacheKey, token);

    logger.debug('Cluster token exchanged', { installation, expiresInSeconds });

    return { kind: 'success', token: token.token, expiresInSeconds };
  };

  const router = Router();

  router.post(
    '/cluster-token/:installation',
    async (req: express.Request, res: express.Response) => {
      const credentials = await httpAuth.credentials(req, { allow: ['user'] });
      const userEntityRef = credentials.principal.userEntityRef;

      const { installation } = req.params;
      if (typeof installation !== 'string') {
        throw new InputError('Invalid installation parameter');
      }
      const installationsConfig = config.getOptionalConfig('gs.installations');
      if (!installationsConfig || !installationsConfig.has(installation)) {
        throw new NotFoundError(`Unknown installation "${installation}"`);
      }
      const audience =
        installationsConfig
          .getConfig(installation)
          .getOptionalString('clusterTokenAudience') ?? installation;

      const dexTarget = dexTargets.get(installation);
      const endpoint = dexTarget ?? muster;
      if (!endpoint) {
        throw new NotFoundError(
          `Installation "${installation}" has no cluster token broker target`,
        );
      }

      const subjectToken = req.header(SUBJECT_TOKEN_HEADER);
      if (!subjectToken) {
        throw new InputError(`Missing ${SUBJECT_TOKEN_HEADER} header`);
      }
      const minLifetimeLeft = readMinLifetimeLeft(req);

      res.setHeader('Cache-Control', 'no-store');

      const now = Date.now();
      pruneExpired(now);

      // The subject token's hash is part of the key, so a token minted for one
      // portal session is never handed to another session of the same person.
      const cacheKey = exchangeKey(userEntityRef, installation, subjectToken);
      const cached = tokenCache.get(cacheKey);
      const lastsLongEnough = (token: CachedToken) =>
        token.expiresAt - now > EXPIRY_SKEW_SECONDS * 1000 &&
        (minLifetimeLeft === undefined ||
          token.expiresAt - now >= minLifetimeLeft * token.lifetimeMs);
      if (cached && lastsLongEnough(cached)) {
        res.json({
          token: cached.token,
          expiresInSeconds: Math.floor((cached.expiresAt - now) / 1000),
        });
        return;
      }

      const answer = await exchanges.read(
        cacheKey,
        () =>
          exchange({
            endpoint,
            dexTarget,
            audience,
            subjectToken,
            installation,
            cacheKey,
          }),
        keepFor,
      );
      if (answer.kind === 'failure') {
        res.status(502).json({ error: answer.error, reason: answer.reason });
        return;
      }
      res.json({
        token: answer.token,
        expiresInSeconds: answer.expiresInSeconds,
      });
    },
  );

  return router;
}
