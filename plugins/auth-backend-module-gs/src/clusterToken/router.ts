import express from 'express';
import Router from 'express-promise-router';
import {
  HttpAuthService,
  LoggerService,
  RootConfigService,
} from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';
import { InputError, NotFoundError } from '@backstage/errors';
import { createHash } from 'crypto';
// The header the frontend forwards the user's main Dex ID token in, which the
// broker exchanges for a per-management-cluster token. Backstage does not
// expose provider sessions server-side, so the token travels alongside the
// regular Backstage credentials (same pattern the AI chat uses for MCP auth).
import {
  jwtLifetimeSeconds,
  SUBJECT_TOKEN_HEADER,
} from '@giantswarm/backstage-plugin-gs-common';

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

/**
 * Deadline for one broker exchange, the same per-installation deadline the
 * gs backend's management cluster versions read uses.
 */
const BROKER_TIMEOUT_MS = 15_000;

/**
 * How long a failed exchange is answered from the failure cache, unless
 * `gs.clusterTokenBroker.failureCacheTtlSeconds` says otherwise (`0` turns
 * the cache off).
 */
const DEFAULT_FAILURE_CACHE_TTL_SECONDS = 30;

/** What the route answers for a failed exchange. */
type ExchangeFailure = {
  status: number;
  error: string;
  reason: string;
};

type CachedFailure = {
  failure: ExchangeFailure;
  expiresAt: number;
};

type ExchangeOutcome =
  | { ok: true; token: CachedToken; expiresInSeconds: number }
  | { ok: false; failure: ExchangeFailure };

/** SHA-256 of the subject token, so no cache key holds the token itself. */
function subjectTokenHash(subjectToken: string): string {
  return createHash('sha256').update(subjectToken).digest('base64url');
}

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

/**
 * Extracts the OAuth 2.0 `error` code (RFC 6749 section 5.2) from a broker
 * error response body. Returns undefined for non-JSON bodies (e.g. an HTML
 * error page from a proxy sitting in front of the broker).
 */
function parseOAuthError(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as { error?: unknown };
    return typeof parsed.error === 'string' ? parsed.error : undefined;
  } catch {
    return undefined;
  }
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
 * Concurrent requests for one person, installation and subject token share
 * one exchange, which times out after 15 seconds. A failed exchange other
 * than a timeout is answered from memory for
 * `gs.clusterTokenBroker.failureCacheTtlSeconds` (default 30, `0` turns it
 * off), keyed by person, installation and the subject token's SHA-256.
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

  const failureCacheTtlMs =
    (brokerConfig.getOptionalNumber('failureCacheTtlSeconds') ??
      DEFAULT_FAILURE_CACHE_TTL_SECONDS) * 1000;

  const tokenCache = new Map<string, CachedToken>();
  const failureCache = new Map<string, CachedFailure>();
  const inFlight = new Map<string, Promise<ExchangeOutcome>>();

  const pruneExpired = (now: number) => {
    for (const [key, value] of tokenCache) {
      if (value.expiresAt <= now) {
        tokenCache.delete(key);
      }
    }
    for (const [key, value] of failureCache) {
      if (value.expiresAt <= now) {
        failureCache.delete(key);
      }
    }
  };

  /**
   * One exchange at the broker. Caches its own outcome: a token in
   * `tokenCache`, a failure other than a timeout in `failureCache`. Failure
   * logs carry the installation, the broker and the reason, never the subject
   * token, the issued token, the person or the broker's response body.
   */
  const exchange = async (args: {
    installation: string;
    audience: string;
    endpoint: TokenEndpoint;
    dexTarget: DexTarget | undefined;
    subjectToken: string;
    cacheKey: string;
    failureKey: string;
    userEntityRef: string;
  }): Promise<ExchangeOutcome> => {
    const {
      installation,
      audience,
      endpoint,
      dexTarget,
      subjectToken,
      cacheKey,
      failureKey,
      userEntityRef,
    } = args;

    const fail = (
      message: string,
      failure: ExchangeFailure,
      meta: Record<string, unknown> = {},
      cache = true,
    ): ExchangeOutcome => {
      logger.warn(message, {
        installation,
        broker: endpoint.kind,
        reason: failure.reason,
        ...meta,
      });
      if (cache && failureCacheTtlMs > 0) {
        failureCache.set(failureKey, {
          failure,
          expiresAt: Date.now() + failureCacheTtlMs,
        });
      }
      return { ok: false, failure };
    };

    const params = new URLSearchParams({
      grant_type: TOKEN_EXCHANGE_GRANT_TYPE,
      subject_token: subjectToken,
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

    const signal = AbortSignal.timeout(BROKER_TIMEOUT_MS);
    const timedOut = (error: unknown) => {
      const name = (error as { name?: unknown } | null)?.name;
      return signal.aborted || name === 'TimeoutError' || name === 'AbortError';
    };
    const timeoutFailure = () =>
      fail(
        'Cluster token exchange failed: token broker did not answer in time',
        {
          status: 502,
          error: 'Token broker did not answer in time',
          reason: 'broker_unavailable',
        },
        { timeoutMs: BROKER_TIMEOUT_MS },
        false,
      );

    let response: Response;
    try {
      response = await fetch(endpoint.tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${Buffer.from(
            `${endpoint.clientId}:${endpoint.clientSecret}`,
          ).toString('base64')}`,
        },
        body: params.toString(),
        signal,
      });
    } catch (error) {
      if (timedOut(error)) {
        return timeoutFailure();
      }
      // A broker fault, not a user problem. Keep the installation out of the
      // message so the winston->Sentry bridge groups every installation's
      // outage into a single issue instead of one per installation.
      return fail(
        'Cluster token exchange failed: token broker unreachable',
        {
          status: 502,
          error: 'Token broker is unreachable',
          reason: 'broker_unreachable',
        },
        {
          error: String(error),
          // undici puts the actionable code (ECONNREFUSED/ENOTFOUND) on
          // error.cause; String(error) alone collapses to "TypeError: fetch
          // failed", which would make every outage cause look identical.
          cause:
            error instanceof Error && error.cause !== undefined
              ? String(error.cause)
              : null,
        },
      );
    }

    if (!response.ok) {
      let body: string;
      try {
        body = await response.text();
      } catch (error) {
        if (timedOut(error)) {
          return timeoutFailure();
        }
        body = '';
      }
      tokenCache.delete(cacheKey);

      const oauthError = parseOAuthError(body);

      // The high-cardinality installation goes into structured metadata,
      // never the log message. The Sentry transport fingerprints
      // `warn`/`error` on the message text, so a constant message per root
      // cause collapses a broker fault into one Sentry issue rather than one
      // per installation. The response body stays out: an OAuth
      // error_description can name the person.
      const meta = {
        status: response.status,
        oauthError: oauthError ?? null,
      };

      // OAuth `invalid_client` means the portal could not authenticate
      // ITSELF to the broker (e.g. its confidential client record in muster
      // was wiped, or the Dex target's client secret is wrong),
      // not that the user's subject token was rejected. This is a broker
      // outage that hits every cluster at once and must not be reported to
      // users as an expired session.
      if (oauthError === 'invalid_client') {
        return fail(
          'Cluster token exchange failed: portal could not authenticate to the broker (invalid_client)',
          {
            status: 502,
            error: 'Token exchange failed',
            reason: 'broker_client_invalid',
          },
          meta,
        );
      }

      // A 503 means the broker could not serve the request for a moment
      // (its token store or identity provider unreachable, OIDC discovery
      // pending after a restart), not that it rejected the exchange. The
      // token endpoint has no OAuth error code for an outage (RFC 6749
      // §5.2), so the status is the signal. It hits every installation at
      // once and clears by itself, so it gets its own message: one Sentry
      // issue per broker outage, apart from genuine rejections.
      if (response.status === 503) {
        return fail(
          'Cluster token exchange failed: token broker temporarily unavailable',
          {
            status: 502,
            error: 'Token broker is temporarily unavailable',
            reason: 'broker_unavailable',
          },
          meta,
        );
      }

      // An OAuth invalid_grant/invalid_token/invalid_request (or a bare 401
      // that is not invalid_client) means the forwarded subject token was
      // rejected: the user's main session, not the cluster, is the problem.
      // The failure cache is keyed by the subject token's hash, so the
      // next sign-in exchanges again at once.
      const subjectRejected =
        response.status === 401 ||
        oauthError === 'invalid_grant' ||
        oauthError === 'invalid_token' ||
        oauthError === 'invalid_request';
      if (subjectRejected) {
        return fail(
          'Cluster token exchange rejected: subject token invalid or expired',
          {
            status: 502,
            error: 'Token exchange failed',
            reason: 'subject_invalid',
          },
          meta,
        );
      }

      // Everything else is a broker-side exchange failure, e.g.
      // `invalid_target`, where the audience/installation is not served by
      // the broker. The frontend asks only for installations marked covered
      // (`clusterTokenAudience` or a Dex target), so this is a registration
      // gap in the broker.
      return fail(
        'Cluster token exchange failed: broker rejected the exchange',
        {
          status: 502,
          error: 'Token exchange failed',
          reason: 'exchange_failed',
        },
        meta,
      );
    }

    let tokenResponse: { access_token?: string; expires_in?: number };
    try {
      tokenResponse = (await response.json()) as typeof tokenResponse;
    } catch (error) {
      if (timedOut(error)) {
        return timeoutFailure();
      }
      tokenResponse = {};
    }
    if (!tokenResponse.access_token) {
      return fail(
        'Cluster token exchange failed: broker returned no access_token',
        {
          status: 502,
          error: 'Token exchange failed',
          reason: 'exchange_failed',
        },
      );
    }

    const now = Date.now();
    const expiresInSeconds =
      tokenResponse.expires_in ?? DEFAULT_EXPIRES_IN_SECONDS;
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
    tokenCache.set(cacheKey, token);

    logger.debug(
      `Minted cluster token for ${userEntityRef} on installation "${installation}" (${
        dexTarget ? `Dex ${dexTarget.tokenUrl}` : `audience "${audience}"`
      }, expires in ${expiresInSeconds}s)`,
    );

    return { ok: true, token, expiresInSeconds };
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

      const cacheKey = `${userEntityRef}:${installation}`;
      const lastsLongEnough = (token: CachedToken) =>
        token.expiresAt - now > EXPIRY_SKEW_SECONDS * 1000 &&
        (minLifetimeLeft === undefined ||
          token.expiresAt - now >= minLifetimeLeft * token.lifetimeMs);
      const cached = tokenCache.get(cacheKey);
      if (cached && lastsLongEnough(cached)) {
        res.json({
          token: cached.token,
          expiresInSeconds: Math.floor((cached.expiresAt - now) / 1000),
        });
        return;
      }

      // Keyed by the subject token's hash, never the token: a new sign-in
      // brings a new subject token and is never answered from here.
      const failureKey = `${cacheKey}:${subjectTokenHash(subjectToken)}`;
      const cachedFailure = failureCache.get(failureKey);
      if (cachedFailure) {
        const { status, error, reason } = cachedFailure.failure;
        res.status(status).json({ error, reason });
        return;
      }

      // Concurrent requests for one person, installation and subject token
      // share one broker exchange.
      let outcome = inFlight.get(failureKey);
      if (!outcome) {
        outcome = exchange({
          installation,
          audience,
          endpoint,
          dexTarget,
          subjectToken,
          cacheKey,
          failureKey,
          userEntityRef,
        }).finally(() => inFlight.delete(failureKey));
        inFlight.set(failureKey, outcome);
      }
      const result = await outcome;

      if (!result.ok) {
        const { status, error, reason } = result.failure;
        res.status(status).json({ error, reason });
        return;
      }
      res.json({
        token: result.token.token,
        expiresInSeconds: result.expiresInSeconds,
      });
    },
  );

  return router;
}
