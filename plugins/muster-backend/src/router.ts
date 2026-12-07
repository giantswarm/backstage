import {
  HttpAuthService,
  LoggerService,
  RootLifecycleService,
} from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';
import {
  InputError,
  NotAllowedError,
  ServiceUnavailableError,
} from '@backstage/errors';
import express from 'express';
import Router from 'express-promise-router';
import {
  AUTH_LOGIN_TOOL,
  AUTH_LOGOUT_TOOL,
  AUTH_STATUS_RESOURCE,
  isInfrastructureError,
  isMusterInputAnswer,
  isTokenExpired,
  type ConnectorName,
  type MusterInputAnswer,
  MusterInputRequiredError,
  type MusterUrlElicitation,
  musterTokenExpiredError,
  musterTokenMissingError,
  MusterUnreachableError,
  toMusterUnauthorizedError,
  parseAuthLoginResult,
  parseAuthLogoutResult,
  reportedErrorHandler,
  SharedCallCache,
} from '@giantswarm/backstage-plugin-gs-node';
import {
  MusterInstallationConfig,
  MusterMcpClient,
  musterInstallationRequiresAuth,
  MUSTER_CONNECT_TIMEOUT_MS,
  probeEndpoint,
  ReachabilityCache,
  reachabilityFields,
  resolveMusterInstallations,
} from '@giantswarm/backstage-plugin-gs-node';
import {
  findPrometheusServer,
  getMcpToolLatency,
  readMcpUsage,
  type McpToolLatencyResponse,
  type McpUsageRead,
} from './mcpUsage';
import { USAGE_CACHE_TTL_MS, usageCacheKey } from './usageCache';
import { isOnMusterPages, requestHandoffTicket } from './handoff';
import {
  type WorkloadTokenSource,
  workloadInstallationOf,
  workloadTokenSource,
} from './workloadToken';
import { assertOwnToken } from './ownToken';
import type { CatalogService } from '@backstage/plugin-catalog-node';
import { approvalIdOf, fetchApproval, decideApproval } from './approvals';

const EXECUTION_STATUSES = ['inprogress', 'completed', 'failed'] as const;

/** A shared identity cannot safely own a cached authorization result. */
const SHARED_GUEST_USER = 'user:default/guest';

/**
 * Header the muster frontend uses to forward the user's OAuth token for the
 * target installation's `authProvider`. Mirrors ai-chat's
 * `backstage-ai-chat-authorization-<provider>` scheme; the proxy talks to one
 * installation per request, so no provider suffix is needed.
 */
export const MUSTER_AUTH_HEADER = 'backstage-muster-authorization';

/**
 * The tools `/call` runs on an installation without a per-user session:
 * muster's own core tools, except its per-user auth (`core_auth_*`, which
 * `/auth/*` refuses there). Everything else -- an aggregated server's tools
 * (`x_<server>_*`, under any server name or prefix), a workflow
 * (`workflow_*`, whose steps call those tools) or a meta-tool wrapping
 * another call (`call_tool`) -- acts for the caller and would run under
 * muster's shared identity.
 */
function runsWithoutPerson(name: string): boolean {
  return name.startsWith('core_') && !name.startsWith('core_auth_');
}

export interface RouterOptions {
  logger: LoggerService;
  config: Config;
  /** Overridable for tests; used as the client for every installation. */
  client?: MusterMcpClient;
  /**
   * The cache of unauthenticated reachability probes behind `/installations`.
   * Overridable for tests; defaults to one that probes for real with the
   * budget a muster call has to connect (`MUSTER_CONNECT_TIMEOUT_MS`) and a
   * 5 min TTL (30 s for a negative answer).
   */
  reachability?: ReachabilityCache;
  /**
   * When given, the reachability cache is warmed from its startup hook --
   * once every plugin has initialised -- rather than while they all are. The
   * probes measure the network with a wall-clock budget, and a backend
   * initialising under a CPU quota is exactly the process too busy to notice
   * an answer in time. Tests leave it out and get an immediate warm-up.
   */
  lifecycle?: Pick<RootLifecycleService, 'addStartupHook'>;
  /** Names the Backstage user a usage answer is cached for. */
  httpAuth: HttpAuthService;
  /**
   * Overridable for tests: how the sign-in handoff and the decision API
   * reach muster.
   */
  handoffFetch?: typeof fetch;
  /**
   * Overridable for tests: the portal backend's workload token for muster
   * (`workloadToken.ts`); defaults to the file `muster.workloadTokenFile`
   * names.
   */
  workloadToken?: WorkloadTokenSource;
  /**
   * Where a staff person is looked up to tell whether the token forwarded
   * for the approval routes and the handoff is theirs (`ownToken.ts`).
   * Without it, such a person's token is refused there.
   */
  catalog?: CatalogService;
}

/**
 * The URL the reachability probe GETs for a muster installation: the
 * aggregator's OAuth protected-resource metadata (RFC 9728), served
 * unauthenticated next to its `/mcp` endpoint. Any HTTP answer proves the
 * route from where the portal runs; the probe carries no token and no user
 * data and never opens an MCP session.
 */
export function musterProbeUrl(endpoint: string): string {
  const base = endpoint.replace(/\/+$/, '').replace(/\/mcp$/, '');
  return `${base}/.well-known/oauth-protected-resource`;
}

/** How the installation authenticates, for the start-up log line. */
function authNote(installation: MusterInstallationConfig): string {
  if (installation.authProvider) {
    return ` (per-user auth via provider '${installation.authProvider}')`;
  }
  if (musterInstallationRequiresAuth(installation)) {
    return " (per-user auth with the installation's token)";
  }
  return '';
}

/**
 * A failure inside a streamed answer, in the fields the error middleware
 * gives a non-streamed one: the name the frontend keys on, the message, and
 * a tool's further text blocks.
 */
function serializeStreamError(error: unknown): {
  name: string;
  message: string;
  details?: string[];
  elicitations?: MusterUrlElicitation[];
  requestState?: string;
} {
  if (!(error instanceof Error)) {
    return { name: 'Error', message: String(error) };
  }
  const { details } = error as { details?: unknown };
  return {
    name: error.name,
    message: error.message,
    ...(Array.isArray(details) &&
    details.every(detail => typeof detail === 'string')
      ? { details }
      : {}),
    ...(error instanceof MusterInputRequiredError
      ? {
          elicitations: error.elicitations,
          ...(error.requestState !== undefined
            ? { requestState: error.requestState }
            : {}),
        }
      : {}),
  };
}

/**
 * The retry's answer to muster's `input_required` in a `/call` body's
 * `input`, when it has one.
 */
function readInputAnswer(body: unknown): MusterInputAnswer | undefined {
  const input = (body as { input?: unknown } | undefined)?.input;
  if (input === undefined) {
    return undefined;
  }
  if (!isMusterInputAnswer(input)) {
    throw new InputError(
      'input must hold inputResponses, each with an action of accept, decline or cancel, and an optional requestState string',
    );
  }
  return input;
}

/**
 * Whether the page's call declares URL elicitation: yes unless the body says
 * `urlElicitation: false`.
 */
function readUrlElicitation(body: unknown): boolean {
  const value = (body as { urlElicitation?: unknown } | undefined)
    ?.urlElicitation;
  if (value === undefined) {
    return true;
  }
  if (typeof value !== 'boolean') {
    throw new InputError('urlElicitation must be a boolean when provided');
  }
  return value;
}

function parseOptionalInt(value: unknown, name: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = parseInt(String(value), 10);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new InputError(`${name} must be a non-negative integer`);
  }
  return parsed;
}

function singleQueryValue(value: unknown, name: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new InputError(`${name} must be provided at most once`);
  }
  return value;
}

/**
 * How many connectors one `/usage` read may narrow to: a family's instances,
 * one per management cluster, with room to spare.
 */
const MAX_USAGE_SERVERS = 256;

/**
 * A Kubernetes resource name (a DNS-1123 subdomain), which an MCPServer's is.
 * Checked before it goes into a PromQL selector, which escapes it as well.
 */
function isResourceName(value: string): boolean {
  return (
    value.length <= 253 &&
    /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/.test(
      value,
    )
  );
}

/** How long a tool name `/usage` narrows to may be. */
const MAX_USAGE_TOOL_LENGTH = 512;

/**
 * Whether a value can be the tool label muster records a call under: any
 * name muster exposes, whatever characters its downstream server gave it, so
 * only what cannot be one is refused (empty, overlong, control characters).
 * The PromQL selector escapes the rest.
 */
function isToolLabel(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_USAGE_TOOL_LENGTH &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

/**
 * Every value of a query parameter that may repeat (`?toolset=a&toolset=b`),
 * in order, read from the raw query string. `req.query` is the root router's
 * `qs` parse, which turns more than 20 repeats into an index-keyed object and
 * drops everything past 1000 parameters; bracket syntax (`toolset[x]=`) is a
 * different key and is ignored.
 */
function repeatedQueryValues(
  req: express.Request,
  name: string,
): string[] | undefined {
  const values = new URL(
    req.originalUrl,
    'http://localhost',
  ).searchParams.getAll(name);
  return values.length > 0 ? values : undefined;
}

/**
 * What `core_auth_login` signs the person in to: one aggregated server, or
 * one provider App muster keeps (`app`), never both.
 */
function loginTarget(
  server: unknown,
  app: unknown,
): { server: string } | { app: string } {
  const hasServer = typeof server === 'string' && server !== '';
  const hasApp = typeof app === 'string' && app !== '';
  if (hasServer === hasApp) {
    throw new InputError(
      'either server or app is required in the request body',
    );
  }
  return hasServer ? { server: server as string } : { app: app as string };
}

/** What an approval route answers on an installation without per-user sessions. */
const NO_PERSON_REFUSAL = {
  status: 403,
  error: 'untrusted_client',
  message:
    'This muster takes no decisions from the portal: it runs without per-user sign-in.',
};

/**
 * What an approval route answers for an installation that is not the
 * portal's own (`workloadInstallationOf`): its muster gets no workload token,
 * so it takes no decision from the portal and is not asked.
 */
const NOT_WORKLOAD_INSTALLATION_REFUSAL = {
  status: 403,
  error: 'untrusted_workload',
  message:
    "This portal decides inline only on its own installation's muster: open muster's page to decide.",
};

/** The approval id of the body's `url`, which must be the installation's muster approval page. */
function approvalLinkId(
  req: express.Request,
  installation: MusterInstallationConfig,
): string {
  const url = nonEmptyString(req.body?.url);
  if (!url) {
    throw new InputError('url is required');
  }
  const id = approvalIdOf(url, installation);
  if (!id) {
    throw new InputError(
      `url is not an approval page of the muster of installation '${installation.name}'`,
    );
  }
  return id;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : undefined;
}

/**
 * The name, family and display name of each server in a `core_mcpserver_list`
 * answer (`{ mcpServers: [...] }`), and nothing else of it. A server is named
 * by muster's key for it: `key`, `<namespace>/<name>`, for a server outside
 * muster's namespace (a tenant's, muster#1508), as `auth://status`, the
 * `core_auth_*` tools and `server:` selectors name it; its `name` otherwise.
 * `displayName` is the `ui.giantswarm.io/display-name` annotation (muster
 * #1518, v5.53.1); an older muster answers none. An entry without a name is
 * left out.
 */
export function connectorNamesOf(result: unknown): ConnectorName[] {
  const servers = (result as { mcpServers?: unknown } | null)?.mcpServers;
  if (!Array.isArray(servers)) {
    return [];
  }
  return servers.flatMap((server): ConnectorName[] => {
    const entry = server as {
      name?: unknown;
      key?: unknown;
      family?: { name?: unknown };
      displayName?: unknown;
    } | null;
    const name = nonEmptyString(entry?.key) ?? nonEmptyString(entry?.name);
    if (!name) {
      return [];
    }
    const family = nonEmptyString(entry?.family?.name);
    const displayName = nonEmptyString(entry?.displayName);
    return [
      {
        name,
        ...(family ? { family } : {}),
        ...(displayName ? { displayName } : {}),
      },
    ];
  });
}

export async function createRouter(
  options: RouterOptions,
): Promise<express.Router> {
  const { logger, config } = options;
  const workloadToken =
    options.workloadToken ?? workloadTokenSource(config, logger);

  // The installations this proxy can target: one derived from every
  // `gs.installations` entry with a base domain (`https://muster.<baseDomain>/
  // mcp`), overridden or extended by `muster.installations`, or the legacy
  // single `aiChat.mcp` entry when neither is set. Whether an installation
  // actually runs muster is the frontend's question (the installation
  // inventory); whether its endpoint is reachable from here is the probe's.
  const { installations, counts: installationCounts } =
    resolveMusterInstallations(config, logger);
  logger.info(
    `Muster proxy installations: ${installationCounts.derived} derived from gs.installations base domains, ${installationCounts.configured} configured in muster.installations, ${installationCounts.total} total.`,
  );

  // Map each installation to a client. When a client is injected (tests),
  // reuse it for every installation; synthesize a default installation if
  // none is configured so routing still resolves.
  const clients = new Map<string, MusterMcpClient>();
  if (options.client) {
    if (installations.size === 0) {
      installations.set('muster', {
        name: 'muster',
        url: 'injected',
      });
    }
    for (const name of installations.keys()) {
      clients.set(name, options.client);
    }
  } else {
    for (const [name, installation] of installations) {
      clients.set(name, new MusterMcpClient(installation, logger));
      logger.info(
        `Muster proxy installation '${name}' (${
          installation.source ?? 'configured'
        }) connected to ${installation.url}${authNote(installation)}`,
      );
    }
  }

  // The one installation whose muster gets the portal's workload token.
  const workloadInstallation = workloadInstallationOf(
    config,
    [...installations.keys()],
    logger,
  );

  if (installations.size === 0) {
    logger.info(
      'No muster installations configured (no gs.installations entry has a baseDomain to derive one from, and neither muster.installations nor an aiChat.mcp entry named per muster.serverName, default "muster", is set); muster endpoints will return 503.',
    );
  }

  // Whether each installation's muster is reachable *from this portal*,
  // learned without a user: an unauthenticated GET of its RFC 9728 metadata,
  // cached five minutes (see gs-node's probeEndpoint for the classification).
  // Warmed rather than left to the first request so an `/installations`
  // answer soon after a pod start already carries the state -- but once the
  // backend has started (the startup hook), not here in the middle of every
  // plugin's initialisation, when the event loop is too saturated to notice a
  // probe's answer within its budget. Not awaited; the route answers 'unknown'
  // until a probe settles. Results are logged at INFO, one line per endpoint
  // per state change.
  const reachability =
    options.reachability ??
    new ReachabilityCache({
      logger,
      probe: url =>
        probeEndpoint(url, { timeoutMs: MUSTER_CONNECT_TIMEOUT_MS }),
    });
  const warmReachability = () => {
    for (const installation of installations.values()) {
      void reachability.refresh(musterProbeUrl(installation.url));
    }
  };
  if (options.lifecycle) {
    options.lifecycle.addStartupHook(warmReachability);
  } else {
    warmReachability();
  }

  const router = Router();
  router.use(express.json());

  router.get('/health', (_, res) => {
    res.json({ status: 'ok', configured: clients.size > 0 });
  });

  /**
   * The configured installations, each with whether its muster is reachable
   * from this portal: `reachable` is `true`, `false` or `'unknown'` (no probe
   * has settled yet -- the route never waits for one) and `reason` names the
   * failure class when `false`. The frontend does not run its per-user auth
   * probe against an installation reported `false` and says "not reachable
   * from this portal" instead of offering a connect that cannot help.
   */
  router.get('/installations', (_, res) => {
    res.json({
      installations: [...installations.values()].map(installation => ({
        name: installation.name,
        // The aggregator endpoint (shown atop the Servers view). Per-MC
        // domain isn't derivable from the name, so it comes from config rather
        // than being fabricated frontend-side.
        endpoint: installation.url,
        // Where muster serves its own pages, when not on the endpoint's host.
        ...(installation.publicUrl && { publicUrl: installation.publicUrl }),
        requiresAuth: musterInstallationRequiresAuth(installation),
        ...reachabilityFields(
          reachability.get(musterProbeUrl(installation.url)),
        ),
      })),
    });
  });

  /**
   * Whether calls to the installation are refused without a connection
   * attempt: the probe reports its muster unreachable from this portal. Not
   * while the probe has not settled (`'unknown'`).
   */
  const isRefused = (installation: MusterInstallationConfig): boolean =>
    reachability.get(musterProbeUrl(installation.url)).reachable === false;
  const refusalReason = (installation: MusterInstallationConfig) =>
    reachability.get(musterProbeUrl(installation.url)).reason ?? 'no answer';
  /**
   * The 503 a refused call fails with: not sent to Sentry, as the probe
   * reports each state change itself.
   */
  const refusalOf = (installation: MusterInstallationConfig) =>
    new MusterUnreachableError(
      installation.name,
      `not reachable from this portal (${refusalReason(installation)})`,
    );
  /**
   * Probes again at once after a call to the installation could not reach
   * its muster, unless calls are already refused: a muster that stopped
   * answering while its probe still says reachable would otherwise cost every
   * call a connection attempt until the probe's positive answer expires.
   * Deduplicated by the cache. When the address has no reachable MCP
   * endpoint at all (no connection, or a 404), calls are refused at once
   * instead: the probe cannot see every such case (an address with no MCP
   * endpoint answers it 404), and each call would wait for the same failure
   * again.
   */
  const reprobeAfter = (error: unknown) => {
    if (!(error instanceof MusterUnreachableError)) {
      return;
    }
    const installation = installations.get(error.installation);
    if (!installation || isRefused(installation)) {
      return;
    }
    const probeUrl = musterProbeUrl(installation.url);
    if (error.endpointUnreachable) {
      reachability.markUnreachable(probeUrl, error.reason);
    } else {
      void reachability.refresh(probeUrl);
    }
  };

  /**
   * Resolve the target installation for a request from `?installation=`.
   * Defaults to the only installation when exactly one is configured;
   * otherwise the parameter is required. Throws {@link refusalOf} for an
   * installation whose calls are refused ({@link isRefused}), unless
   * `allowUnreachable` leaves that to the route.
   */
  const resolveInstallation = (
    req: express.Request,
    { allowUnreachable = false }: { allowUnreachable?: boolean } = {},
  ): { config: MusterInstallationConfig; client: MusterMcpClient } => {
    if (clients.size === 0) {
      throw new ServiceUnavailableError(
        'No muster installation is configured. Set muster.installations, or add an entry named "muster" to aiChat.mcp.',
      );
    }

    const requested = singleQueryValue(req.query.installation, 'installation');
    let name = requested;
    if (!name) {
      if (clients.size > 1) {
        throw new InputError(
          `installation query parameter is required; configured installations: ${[
            ...clients.keys(),
          ].join(', ')}`,
        );
      }
      name = [...clients.keys()][0];
    }

    const client = clients.get(name);
    const installationConfig = installations.get(name);
    if (!client || !installationConfig) {
      throw new InputError(
        `Unknown muster installation '${name}'; configured installations: ${[
          ...clients.keys(),
        ].join(', ')}`,
      );
    }
    if (!allowUnreachable && isRefused(installationConfig)) {
      logger.info('Muster call refused: installation not reachable', {
        installation: installationConfig.name,
        reason: refusalReason(installationConfig),
      });
      throw refusalOf(installationConfig);
    }
    return { config: installationConfig, client };
  };

  /**
   * Whether calls to the installation carry the person's token: a configured
   * entry with an `authProvider`, or any derived entry. MusterMcpClient keys
   * its session cache on that token, so without one every portal user shares
   * a single muster session under muster's own identity -- one user's
   * completed `core_auth_login` would connect a downstream server for
   * everybody, and any tool would act for nobody in particular.
   */
  const hasPerUserSession = (installation: MusterInstallationConfig) =>
    musterInstallationRequiresAuth(installation);

  /** The token the request forwards for its installation, if any. */
  const forwardedToken = (req: express.Request): string | undefined => {
    const headerValue = req.headers[MUSTER_AUTH_HEADER];
    return Array.isArray(headerValue) ? headerValue[0] : headerValue;
  };

  /**
   * When the target installation requires per-user auth (a configured entry
   * with an `authProvider`, or any derived entry -- every muster gates), the
   * frontend must forward the person's token; without it, or with one whose
   * `exp` has passed, the muster server would reject the connection anyway,
   * so fail fast with a 401 whose reason the frontend can act on.
   */
  const readCallOptions = (
    req: express.Request,
    installation: MusterInstallationConfig,
  ): { authToken?: string } => {
    if (!musterInstallationRequiresAuth(installation)) {
      return {};
    }
    const authToken = forwardedToken(req);
    if (!authToken) {
      const why = installation.authProvider
        ? `for auth provider '${installation.authProvider}'`
        : 'for its muster (the endpoint is derived from the installation base domain)';
      throw musterTokenMissingError(installation.name, why);
    }
    if (isTokenExpired(authToken)) {
      throw musterTokenExpiredError(installation.name);
    }
    return { authToken };
  };

  /** Why an approval route asks no muster (see `presentedTokens`). */
  const refusalWithoutMuster = (installation: MusterInstallationConfig) =>
    hasPerUserSession(installation)
      ? NOT_WORKLOAD_INSTALLATION_REFUSAL
      : NO_PERSON_REFUSAL;

  /**
   * The person's token and the portal's workload token for a route that
   * presents both to muster (`/handoff`, `/approvals/*`), or `undefined` when
   * muster is not to be asked: no per-person token, or an installation that
   * is not the portal's own (its muster gets no workload token, which is
   * valid at the portal's own muster only). Refuses (403) a token that is not the signed-in person's own
   * before muster is called: the workload token tells muster that the portal
   * presents the person's token, so it presents nobody else's.
   */
  const presentedTokens = async (
    req: express.Request,
    installation: MusterInstallationConfig,
    route: string,
  ): Promise<{ token: string; workloadToken?: string } | undefined> => {
    const { authToken } = readCallOptions(req, installation);
    if (!authToken || installation.name !== workloadInstallation) {
      return undefined;
    }
    await assertOwnToken({
      req,
      token: authToken,
      httpAuth: options.httpAuth,
      catalog: options.catalog,
      logger,
      installation: installation.name,
      route,
    });
    return { token: authToken, workloadToken: await workloadToken() };
  };

  /**
   * The options of a tool call the page made: the page can put a URL
   * elicitation to the person (MCP 2026-07-28), so the call declares it, and
   * muster answers a sign-in the call needs, or a server's own page, with
   * MusterInputRequiredError (428). The page sends the call again with the
   * person's answer in the body's `input`.
   */
  const elicitableCallOptions = (
    req: express.Request,
    installation: MusterInstallationConfig,
  ) => {
    const input = readInputAnswer(req.body);
    // A page that opens a tool's page itself (the portal's own credential
    // form) declares none: the tool answers its result instead.
    if (!readUrlElicitation(req.body)) {
      if (input) {
        throw new InputError(
          'input answers a URL elicitation, which a call with urlElicitation false does not declare',
        );
      }
      return readCallOptions(req, installation);
    }
    return {
      ...readCallOptions(req, installation),
      urlElicitation: true,
      ...(input ? { input } : {}),
    };
  };

  /**
   * Without per-user auth muster runs a call under its own identity, shared
   * by every portal user. The discovery routes and muster's core tools
   * tolerate that; every other tool is refused before muster is called.
   */
  const assertRunsAsPerson = (
    name: string,
    installation: MusterInstallationConfig,
  ) => {
    if (hasPerUserSession(installation) || runsWithoutPerson(name)) {
      return;
    }
    throw new NotAllowedError(
      `The muster installation '${installation.name}' is configured without an authProvider, so '${name}' would run under muster's shared identity instead of yours. A platform admin can give the installation's muster entry an authProvider.`,
    );
  };

  // --- Tool discovery / execution (meta-tools) -----------------------------

  router.get('/tools', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const result = await client.listTools(readCallOptions(req, installation));
    res.json(result);
  });

  const filterTools = async (req: express.Request, res: express.Response) => {
    const { config: installation, client } = resolveInstallation(req);
    const args: Record<string, unknown> = {};

    const pattern = singleQueryValue(req.query.pattern, 'pattern');
    if (pattern !== undefined) {
      args.pattern = pattern;
    }
    const query = singleQueryValue(req.query.query, 'query');
    if (query !== undefined) {
      args.query = query;
    }
    const descriptionFilter = singleQueryValue(
      req.query.description_filter,
      'description_filter',
    );
    if (descriptionFilter !== undefined) {
      args.description_filter = descriptionFilter;
    }
    const includeSchema = singleQueryValue(
      req.query.include_schema,
      'include_schema',
    );
    if (includeSchema !== undefined) {
      args.include_schema = includeSchema === 'true';
    }
    const limit = parseOptionalInt(req.query.limit, 'limit');
    if (limit !== undefined) {
      args.limit = limit;
    }
    const offset = parseOptionalInt(req.query.offset, 'offset');
    if (offset !== undefined) {
      args.offset = offset;
    }
    const toolset =
      req.method === 'POST'
        ? req.body?.toolset
        : repeatedQueryValues(req, 'toolset');
    if (toolset !== undefined) {
      if (
        !Array.isArray(toolset) ||
        !toolset.every(selector => typeof selector === 'string')
      ) {
        throw new InputError('toolset must be a list of selector strings');
      }
      args.toolset = toolset;
    }
    const includePresets = singleQueryValue(
      req.query.include_presets,
      'include_presets',
    );
    if (includePresets !== undefined) {
      args.include_presets = includePresets === 'true';
    }
    // An agent's tool list to report approvals for (reporting only; muster
    // checks its shape and refuses it beside a toolset).
    const agentTools = req.method === 'POST' ? req.body?.agentTools : undefined;
    if (agentTools !== undefined) {
      if (
        typeof agentTools !== 'object' ||
        agentTools === null ||
        Array.isArray(agentTools) ||
        !Array.isArray((agentTools as { tools?: unknown }).tools)
      ) {
        throw new InputError('agentTools must be an object with a tools list');
      }
      args.agentTools = agentTools;
    }

    const result = await client.filterTools(
      args,
      readCallOptions(req, installation),
    );
    res.json(result);
  };
  router.get('/tools/filter', filterTools);
  router.post('/tools/filter', filterTools);

  // Resources and prompts mirror /tools/filter. `server` matters most for
  // resources: their scheme'd URIs are exposed unprefixed, so a pattern alone
  // cannot scope them to one server the way `x_<server>_*` does for tools.
  const capabilityFilterArgs = (
    req: express.Request,
  ): Record<string, unknown> => {
    const args: Record<string, unknown> = {};

    const server = singleQueryValue(req.query.server, 'server');
    if (server !== undefined) {
      args.server = server;
    }
    const pattern = singleQueryValue(req.query.pattern, 'pattern');
    if (pattern !== undefined) {
      args.pattern = pattern;
    }
    const limit = parseOptionalInt(req.query.limit, 'limit');
    if (limit !== undefined) {
      args.limit = limit;
    }
    const offset = parseOptionalInt(req.query.offset, 'offset');
    if (offset !== undefined) {
      args.offset = offset;
    }

    return args;
  };

  router.get('/resources/filter', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const result = await client.filterResources(
      capabilityFilterArgs(req),
      readCallOptions(req, installation),
    );
    res.json(result);
  });

  router.get('/prompts/filter', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const result = await client.filterPrompts(
      capabilityFilterArgs(req),
      readCallOptions(req, installation),
    );
    res.json(result);
  });

  router.get('/tools/:name', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const result = await client.describeTool(
      req.params.name,
      readCallOptions(req, installation),
    );
    res.json(result);
  });

  router.get('/core-tools', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const args: Record<string, unknown> = {};
    const includeSchema = singleQueryValue(
      req.query.include_schema,
      'include_schema',
    );
    if (includeSchema !== undefined) {
      args.include_schema = includeSchema === 'true';
    }
    const result = await client.listCoreTools(
      args,
      readCallOptions(req, installation),
    );
    res.json(result);
  });

  /**
   * Execute an aggregated tool. The UI executes whatever tools muster exposes;
   * the trust boundary is the downstream MCP server's deployment (e.g.
   * mcp-kubernetes is deployed read-only), not this proxy.
   */
  router.post('/call', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const { name, arguments: toolArgs } = req.body ?? {};

    if (typeof name !== 'string' || name === '') {
      throw new InputError('name is required in the request body');
    }
    if (
      toolArgs !== undefined &&
      (typeof toolArgs !== 'object' ||
        toolArgs === null ||
        Array.isArray(toolArgs))
    ) {
      throw new InputError('arguments must be a JSON object when provided');
    }
    assertRunsAsPerson(name, installation);

    // A tool error carries its status from the client: a refusal (agent-
    // manager's, or muster's of a connector write) answers 4xx, below the
    // 500 at which the error middleware sends it to Sentry. The error holds
    // muster's message and text blocks only, never the request's arguments
    // (which may carry a client secret).
    const callOptions = elicitableCallOptions(req, installation);
    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) {
        abort.abort();
      }
    });
    const result = await client.callTool(
      name,
      (toolArgs as Record<string, unknown>) ?? {},
      { ...callOptions, signal: abort.signal },
    );
    res.json(result);
  });

  /**
   * `/call` for a tool that reports progress while it works. The answer is
   * newline-delimited JSON: a `{"type":"progress",...}` line per
   * notification, then one `{"type":"result","result":...}` or
   * `{"type":"error","error":{name,message,details}}` line. A failure before
   * the first line is an ordinary error response with its status. A caller
   * that goes away cancels the call.
   */
  router.post('/call/progress', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const { name, arguments: toolArgs } = req.body ?? {};

    if (typeof name !== 'string' || name === '') {
      throw new InputError('name is required in the request body');
    }
    if (
      toolArgs !== undefined &&
      (typeof toolArgs !== 'object' ||
        toolArgs === null ||
        Array.isArray(toolArgs))
    ) {
      throw new InputError('arguments must be a JSON object when provided');
    }
    assertRunsAsPerson(name, installation);
    const callOptions = elicitableCallOptions(req, installation);

    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) {
        abort.abort();
      }
    });
    const writeLine = (line: unknown) => {
      if (!res.headersSent) {
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson',
          // Every line must reach the browser as it is written.
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        });
      }
      res.write(`${JSON.stringify(line)}\n`);
    };

    try {
      const result = await client.callToolWithProgress(
        name,
        (toolArgs as Record<string, unknown>) ?? {},
        {
          ...callOptions,
          onProgress: progress => writeLine({ type: 'progress', ...progress }),
          signal: abort.signal,
        },
      );
      writeLine({ type: 'result', result });
    } catch (error) {
      if (!res.headersSent) {
        throw error;
      }
      if (abort.signal.aborted) {
        return;
      }
      writeLine({ type: 'error', error: serializeStreamError(error) });
    }
    res.end();
  });

  // --- Downstream server authentication ------------------------------------

  // Downstream, per-server auth state is scoped to one muster MCP session (see
  // hasPerUserSession), so these two routes are inert unless the installation
  // forwards a user token.

  /**
   * Per-server authentication status for the calling user's muster session
   * (muster's `auth://status` resource). Read by the "Sign in" affordances to
   * tell an OAuth-loginable server from an SSO-managed one and to detect when a
   * browser sign-in has completed.
   *
   * An empty server list means "no sign-in affordance applies here". Every way
   * the resource can be unavailable -- a muster that doesn't register
   * `auth://status`, one whose transport doesn't answer `resources/read`, an
   * outage mid-flow -- answers 200 with `unavailable: true` rather than a >=500:
   * the frontend polls this every few seconds while a sign-in is outstanding, so
   * a failing status read would otherwise be a Sentry stream. The flag is what
   * lets the waiting row say the status is unreadable instead of claiming to
   * still be waiting for the user.
   */
  router.get('/auth/status', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req, {
      allowUnreachable: true,
    });
    if (!hasPerUserSession(installation)) {
      res.json({ servers: [] });
      return;
    }

    const callOptions = readCallOptions(req, installation);
    if (isRefused(installation)) {
      res.json({
        servers: [],
        unavailable: true,
        message: refusalOf(installation).message,
      });
      return;
    }

    try {
      res.json(await client.getResource(AUTH_STATUS_RESOURCE, callOptions));
    } catch (error) {
      reprobeAfter(error);
      const message = error instanceof Error ? error.message : String(error);
      logger.info(`Muster ${AUTH_STATUS_RESOURCE} is unavailable`, {
        installation: installation.name,
        message,
      });
      res.json({ servers: [], unavailable: true, message });
    }
  });

  /**
   * Start (or complete) the OAuth flow for one aggregated MCP server via
   * muster's `core_auth_login`. A challenge carries the sign-in URL as
   * `structuredContent.authUrl`; "already connected" outcomes are prose-only.
   * The response is normalised here. `{ app }` in place of `{ server }`
   * starts the person's grant of a provider App muster keeps
   * (`core_auth_login app=<instance>`), which answers the same way.
   *
   * Muster reports refusals (SSO-managed server, rate limit, undiscoverable
   * issuer) as MCP tool errors, which the client turns into a thrown Error.
   * Those are expected outcomes, so they are returned as a structured 200 --
   * with the message shown next to the button -- rather than a 5xx that
   * MiddlewareFactory would ship to Sentry. Infrastructure faults are NOT
   * swallowed: reporting "fetch failed" as if muster had deliberately declined
   * would hide an outage from both the user and Sentry.
   */
  router.post('/auth/login', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const { server, app } = req.body ?? {};
    const target = loginTarget(server, app);
    if (!hasPerUserSession(installation)) {
      res.json({
        status: 'error',
        message: `The muster installation '${installation.name}' is configured without an authProvider, so it has no per-user session to authenticate a downstream server for.`,
      });
      return;
    }

    const callOptions = readCallOptions(req, installation);

    let payload: { text?: string; structuredContent?: unknown };
    try {
      payload = await client.callToolWithStructured(
        AUTH_LOGIN_TOOL,
        target,
        callOptions,
      );
    } catch (error) {
      if (isInfrastructureError(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      logger.info(`${AUTH_LOGIN_TOOL} declined to connect the server`, {
        installation: installation.name,
        ...target,
        message,
      });
      res.json({ status: 'error', message });
      return;
    }

    res.json(parseAuthLoginResult(payload));
  });

  /**
   * Disconnect one aggregated MCP server from the calling user's muster
   * session via `core_auth_logout` -- the inverse of /auth/login. Muster
   * revokes the session's auth state for the server (and clears its issuer's
   * tokens when no other server shares them), so the server's tools re-gate
   * until the next sign-in. `{ app }` drops the person's grant of a provider
   * App instead.
   *
   * Same error contract as /auth/login: muster's refusals (unknown server,
   * SSO-managed server) are MCP tool errors returned as structured 200s so
   * MiddlewareFactory doesn't ship expected outcomes to Sentry, while
   * infrastructure faults keep their 5xx.
   */
  router.post('/auth/logout', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const { server, app } = req.body ?? {};
    const target = loginTarget(server, app);
    if (!hasPerUserSession(installation)) {
      res.json({
        status: 'error',
        message: `The muster installation '${installation.name}' is configured without an authProvider, so it has no per-user session to sign a downstream server out of.`,
      });
      return;
    }

    const callOptions = readCallOptions(req, installation);

    let payload: { text?: string; structuredContent?: unknown };
    try {
      payload = await client.callToolWithStructured(
        AUTH_LOGOUT_TOOL,
        target,
        callOptions,
      );
    } catch (error) {
      if (isInfrastructureError(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      logger.info(`${AUTH_LOGOUT_TOOL} declined to sign out the server`, {
        installation: installation.name,
        ...target,
        message,
      });
      res.json({ status: 'error', message });
      return;
    }

    res.json(parseAuthLogoutResult(payload));
  });

  /**
   * A one-time sign-in handoff ticket for one of muster's pages (its approval
   * page, its connector sign-in start), so the person signed in here is not
   * asked to sign in to muster again when the page opens
   * (contract-muster-approval.md §5a). Asked with the person's own token,
   * only when they open the page from the portal. Answers `{ ticket }`, or
   * `{}` when muster issues none (the link then opens as is and muster signs
   * the browser in itself). The ticket is never logged.
   */
  router.post('/handoff', async (req, res) => {
    const { config: installation } = resolveInstallation(req);
    const url = nonEmptyString(req.body?.url);
    if (!url) {
      throw new InputError('url is required');
    }
    if (!isOnMusterPages(url, installation)) {
      throw new InputError(
        `url is not on the muster pages of installation '${installation.name}'`,
      );
    }
    if (!hasPerUserSession(installation)) {
      res.json({});
      return;
    }
    const presented = await presentedTokens(req, installation, 'handoff');
    const ticket = presented
      ? await requestHandoffTicket({
          installation,
          url,
          ...presented,
          logger,
          ...(options.handoffFetch && { fetchFn: options.handoffFetch }),
        })
      : undefined;
    res.setHeader('Cache-Control', 'no-store');
    res.json(ticket ? { ticket } : {});
  });

  /**
   * The person's pending approval behind a link to the installation's muster
   * approval page, as muster's decision API shows it to a trusted client
   * (contract-muster-approval.md §5b), so the chat can show it and offer
   * Approve and Decline inline. Asked with the person's own token. Answers
   * `{ view }`, or `{ refusal: { status, error, message } }` when muster
   * shows nothing (not a trusted client, someone else's, expired, ...).
   */
  router.post('/approvals/view', async (req, res) => {
    const { config: installation } = resolveInstallation(req);
    const id = approvalLinkId(req, installation);
    res.setHeader('Cache-Control', 'no-store');
    const presented = await presentedTokens(
      req,
      installation,
      'approvals/view',
    );
    if (!presented) {
      res.json({ refusal: refusalWithoutMuster(installation) });
      return;
    }
    res.json(
      await fetchApproval({
        installation,
        id,
        ...presented,
        logger,
        ...(options.handoffFetch && { fetchFn: options.handoffFetch }),
      }),
    );
  });

  /**
   * The person's decision on that approval, posted on their click in the
   * chat with the digest of the view they saw. Answers `{ status }`
   * (`approved`, `declined`) or `{ refusal }`; nothing is decided on a
   * refusal.
   */
  router.post('/approvals/decision', async (req, res) => {
    const { config: installation } = resolveInstallation(req);
    const id = approvalLinkId(req, installation);
    const decision = req.body?.decision;
    if (decision !== 'approve' && decision !== 'decline') {
      throw new InputError('decision must be approve or decline');
    }
    const digest = nonEmptyString(req.body?.digest);
    if (!digest) {
      throw new InputError('digest is required');
    }
    res.setHeader('Cache-Control', 'no-store');
    const presented = await presentedTokens(
      req,
      installation,
      'approvals/decision',
    );
    if (!presented) {
      res.json({ refusal: refusalWithoutMuster(installation) });
      return;
    }
    res.json(
      await decideApproval({
        installation,
        id,
        decision,
        digest,
        ...presented,
        logger,
        ...(options.handoffFetch && { fetchFn: options.handoffFetch }),
      }),
    );
  });

  // --- MCP servers (runtime view via core_mcpserver_list) ------------------

  /**
   * `showAll` because muster hides `Failed` servers from the list by default
   * (a CLI ergonomic, muster issue #292) -- for the management UI a failing
   * server disappearing from the runtime view is exactly wrong: the server
   * detail and the registration wizard's verify panel are where its failure
   * must show up. `verbose` keeps the raw `error` alongside the friendly
   * `statusMessage`; both UIs render it.
   */
  router.get('/servers', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const result = await client.callTool(
      'core_mcpserver_list',
      { showAll: true, verbose: true },
      readCallOptions(req, installation),
    );
    res.json(result);
  });

  /**
   * What muster says of itself in its `initialize` result: `icon`, the logo
   * it announces in `serverInfo.icons` (muster v5.59.0 and later), when
   * gs-common's `serverInfoIconOf` accepts one. muster is no MCPServer, so it
   * has no `.status.icon`; this is where its row in the Connectors list and
   * its page take their logo from.
   *
   * Read off the caller's cached MCP session, the one their tool listings
   * use. A token that is missing, expired or refused by muster is the 401 the
   * frontend refreshes on. Any other failure answers `{ unavailable: true }`
   * with HTTP 200, logged at `info` -- the letter tile, and the frontend asks
   * again on its next read rather than keeping it: the icon is cosmetic, and
   * the caller's other reads report an unreachable muster.
   */
  router.get('/server-info', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const callOptions = readCallOptions(req, installation);
    let icon: string | undefined;
    try {
      icon = await client.serverIcon(callOptions);
    } catch (error) {
      // muster refusing the bearer is the 401 the frontend refreshes the
      // token on and reads again, as on `/servers/names`.
      if (
        toMusterUnauthorizedError(error, {
          installation: installation.name,
          authToken: callOptions.authToken,
        })
      ) {
        throw error;
      }
      logger.info('Muster could not be asked for its icon', {
        installation: installation.name,
        message: error instanceof Error ? error.message : String(error),
      });
      res.json({ unavailable: true });
      return;
    }
    res.json(icon ? { icon } : {});
  });

  /**
   * What people call the installation's connectors: each server's name, its
   * family and its `ui.giantswarm.io/display-name` (`displayName`), from
   * `core_mcpserver_list` as the person. muster lists exactly the servers the
   * person may see, the ones `auth://status` reports for them, so the sign-in
   * prompts can name every connector they list, for people without
   * Kubernetes access to the MCPServer objects too.
   *
   * A refusal of the list answers 200 with `unavailable: true`, and the
   * prompts keep the servers' own names. A token that is missing, expired or
   * refused by muster is still the 401 the frontend refreshes on, and an
   * infrastructure fault (muster unreachable) its 5xx, as on `/auth/login`:
   * the names are read once per installation, not polled.
   */
  router.get('/servers/names', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const callOptions = readCallOptions(req, installation);
    let result: unknown;
    try {
      result = await client.callTool(
        'core_mcpserver_list',
        { showAll: true },
        callOptions,
      );
    } catch (error) {
      // muster refusing the bearer, or reporting it expired, is the 401 the
      // frontend refreshes the token on and reads again.
      if (
        toMusterUnauthorizedError(error, {
          installation: installation.name,
          authToken: callOptions.authToken,
        })
      ) {
        throw error;
      }
      // An outage is not hidden behind an answer: read once per installation
      // (not polled like `/auth/status`), so a 5xx is what reports it.
      if (isInfrastructureError(error)) {
        throw error;
      }
      logger.info('Muster could not list the connectors to name them', {
        installation: installation.name,
        message: error instanceof Error ? error.message : String(error),
      });
      res.json({ servers: [], unavailable: true });
      return;
    }
    res.json({ servers: connectorNamesOf(result) });
  });

  // --- MCP usage (derived from muster's own Prometheus metrics) ------------

  const usageCache = new SharedCallCache<McpUsageRead>();
  const toolLatencyCache = new SharedCallCache<McpToolLatencyResponse>();
  const prometheusServerCache = new SharedCallCache<string | undefined>();

  /**
   * The authenticated Backstage user, excluding the shared guest identity:
   * a cache hit must not give one person another person's usage answer.
   */
  const usageReader = async (
    req: express.Request,
  ): Promise<string | undefined> => {
    const { principal } = await options.httpAuth.credentials(req, {
      allow: ['user'],
    });
    return principal.userEntityRef === SHARED_GUEST_USER
      ? undefined
      : principal.userEntityRef;
  };

  /**
   * The installation with the prometheus server its usage is read through,
   * found once per person for as long as a usage answer lasts, and shared by
   * concurrent reads, so a usage read does not first wait on
   * `core_mcpserver_list`.
   */
  const prometheusServerKey = (
    installation: MusterInstallationConfig,
    userEntityRef: string | undefined,
  ) => userEntityRef && JSON.stringify([installation.name, userEntityRef]);
  const withPrometheusServer = async (
    installation: MusterInstallationConfig,
    client: MusterMcpClient,
    callOptions: { authToken?: string },
    userEntityRef: string | undefined,
  ): Promise<MusterInstallationConfig> => {
    const prometheusServer = await prometheusServerCache.read(
      prometheusServerKey(installation, userEntityRef),
      () => findPrometheusServer(client, installation, callOptions),
      found => (found !== undefined ? USAGE_CACHE_TTL_MS : 0),
    );
    return prometheusServer
      ? { ...installation, prometheusServer }
      : installation;
  };
  /**
   * After a read that could not use the server found earlier (renamed,
   * replaced, failing), the next read looks it up again.
   */
  const forgetPrometheusServer = (
    installation: MusterInstallationConfig,
    userEntityRef: string | undefined,
    available: boolean,
  ) => {
    if (!available) {
      prometheusServerCache.forget(
        prometheusServerKey(installation, userEntityRef),
      );
    }
  };

  /** The window and the narrowing `/usage` and `/usage/tool-latency` take. */
  const readUsageParams = (req: express.Request) => {
    // Refused rather than ignored: a frontend loaded before `window=month`
    // went would otherwise read 24 hours as the month.
    if (req.query.window !== undefined) {
      throw new InputError('window is no longer supported; use hours');
    }
    const hours = parseOptionalInt(req.query.hours, 'hours');
    if (hours !== undefined && (hours < 1 || hours > 24 * 90)) {
      throw new InputError('hours must be between 1 and 2160');
    }
    const servers = repeatedQueryValues(req, 'server') ?? [];
    if (servers.length > MAX_USAGE_SERVERS) {
      throw new InputError(
        `server may be given at most ${MAX_USAGE_SERVERS} times`,
      );
    }
    for (const server of servers) {
      if (!isResourceName(server)) {
        throw new InputError('server must be an MCPServer name');
      }
    }
    const tool = singleQueryValue(req.query.tool, 'tool');
    if (tool !== undefined && !isToolLabel(tool)) {
      throw new InputError('tool must be a tool name');
    }
    return { hours: hours ?? 24, servers, tool };
  };

  /**
   * Usage statistics for the installation's muster: tool calls per bucket by
   * outcome, top tools, and per-server rollups. Sourced from muster's
   * downstream dispatch metrics via the prometheus MCP server federated
   * behind the same muster (no separate Prometheus access path). Answers
   * `available: false` with a reason instead of erroring when the
   * installation has no queryable prometheus server.
   *
   * `?server=` (repeatable) narrows it to those connectors' MCPServers, a
   * family's instances included, and lists every tool they were called with.
   * `?tool=` (once) narrows it to one tool, by the name muster exposes it as.
   * Each tool's p95 is `/usage/tool-latency`'s, except that one tool's.
   *
   * A complete, available answer is reused for five minutes per
   * installation, window, narrowing and Backstage user (`usageCacheKey`),
   * and concurrent identical reads share one: past daily buckets do not
   * change, and a 30-day read costs Mimir seconds.
   */
  router.get('/usage', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const { hours, servers, tool } = readUsageParams(req);
    const callOptions = readCallOptions(req, installation);
    const userEntityRef = await usageReader(req);
    const { usage } = await usageCache.read(
      userEntityRef &&
        usageCacheKey({
          route: 'usage',
          installation: installation.name,
          hours,
          servers,
          tool,
          userEntityRef,
        }),
      async () => {
        const read = await readMcpUsage(
          client,
          await withPrometheusServer(
            installation,
            client,
            callOptions,
            userEntityRef,
          ),
          callOptions,
          hours,
          servers,
          tool,
        );
        forgetPrometheusServer(
          installation,
          userEntityRef,
          read.usage.available,
        );
        return read;
      },
      read => (read.usage.available && read.complete ? USAGE_CACHE_TTL_MS : 0),
    );
    res.json(usage);
  });

  /**
   * The p95 latency of every tool called in the window, narrowed by
   * `?server=` as `/usage` is: the slowest of the usage queries, read apart
   * so the figures do not wait for it. No `?tool=`: narrowed to one tool,
   * `/usage` answers its p95 itself. Cached as `/usage` is.
   */
  router.get('/usage/tool-latency', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const { hours, servers, tool } = readUsageParams(req);
    if (tool !== undefined) {
      throw new InputError(
        "tool is not supported here; /usage answers one tool's p95",
      );
    }
    const callOptions = readCallOptions(req, installation);
    const userEntityRef = await usageReader(req);
    res.json(
      await toolLatencyCache.read(
        userEntityRef &&
          usageCacheKey({
            route: 'tool-latency',
            installation: installation.name,
            hours,
            servers,
            userEntityRef,
          }),
        async () => {
          const latency = await getMcpToolLatency(
            client,
            await withPrometheusServer(
              installation,
              client,
              callOptions,
              userEntityRef,
            ),
            callOptions,
            hours,
            servers,
          );
          forgetPrometheusServer(
            installation,
            userEntityRef,
            latency.available,
          );
          return latency;
        },
        answer => (answer.available ? USAGE_CACHE_TTL_MS : 0),
      ),
    );
  });

  // --- Workflows -----------------------------------------------------------

  router.get('/workflows', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const result = await client.callTool(
      'core_workflow_list',
      {},
      readCallOptions(req, installation),
    );
    res.json(result);
  });

  /**
   * Derived run statistics for a workflow. muster exposes no stats tool, so
   * aggregate over a bounded sample of executions. ponytail: single page (cap
   * `limit`) — `runs` is the authoritative total from muster, but rates and
   * durations are computed over the sampled page only. Upgrade path: page
   * until has_more is false, or a dedicated muster stats tool.
   */
  router.get('/workflows/:name/stats', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const callOptions = readCallOptions(req, installation);

    const sampleLimit = parseOptionalInt(req.query.limit, 'limit') ?? 200;
    const listed = (await client.callTool(
      'core_workflow_execution_list',
      { workflow_name: req.params.name, limit: sampleLimit, offset: 0 },
      callOptions,
    )) as {
      executions?: Array<{
        status?: string;
        duration_ms?: number;
        started_at?: string;
      }> | null;
      total?: number;
    } | null;

    const executions = listed?.executions ?? [];
    const total = listed?.total ?? executions.length;

    let completed = 0;
    let failed = 0;
    let inprogress = 0;
    let durationSum = 0;
    let durationCount = 0;
    let maxDuration = 0;
    const perDay = new Map<string, { completed: number; failed: number }>();

    for (const execution of executions) {
      const status = execution.status;
      const duration = execution.duration_ms ?? 0;
      const day = execution.started_at
        ? execution.started_at.slice(0, 10)
        : 'unknown';
      const bucket = perDay.get(day) ?? { completed: 0, failed: 0 };

      if (status === 'completed') {
        completed += 1;
        bucket.completed += 1;
      } else if (status === 'failed') {
        failed += 1;
        bucket.failed += 1;
      } else if (status === 'inprogress') {
        inprogress += 1;
      }

      if (status === 'completed' || status === 'failed') {
        durationSum += duration;
        durationCount += 1;
        if (duration > maxDuration) {
          maxDuration = duration;
        }
      }
      perDay.set(day, bucket);
    }

    const finished = completed + failed;
    res.json({
      workflow_name: req.params.name,
      runs: total,
      sampled: executions.length,
      completed,
      failed,
      inprogress,
      success_rate: finished > 0 ? completed / finished : null,
      avg_duration_ms: durationCount > 0 ? durationSum / durationCount : null,
      max_duration_ms: durationCount > 0 ? maxDuration : null,
      per_day: [...perDay.entries()]
        .filter(([day]) => day !== 'unknown')
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, counts]) => ({ date, ...counts })),
    });
  });

  // --- Workflow executions -------------------------------------------------

  router.get('/executions', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const workflowName = singleQueryValue(
      req.query.workflow_name,
      'workflow_name',
    );
    const status = singleQueryValue(req.query.status, 'status');

    if (
      status !== undefined &&
      !EXECUTION_STATUSES.includes(
        status as (typeof EXECUTION_STATUSES)[number],
      )
    ) {
      throw new InputError(
        `status must be one of: ${EXECUTION_STATUSES.join(', ')}`,
      );
    }

    const args: Record<string, unknown> = {};
    if (workflowName) {
      args.workflow_name = workflowName;
    }
    if (status !== undefined) {
      args.status = status;
    }
    const limit = parseOptionalInt(req.query.limit, 'limit');
    if (limit !== undefined) {
      args.limit = limit;
    }
    const offset = parseOptionalInt(req.query.offset, 'offset');
    if (offset !== undefined) {
      args.offset = offset;
    }

    const result = await client.callTool(
      'core_workflow_execution_list',
      args,
      readCallOptions(req, installation),
    );
    res.json(result);
  });

  router.get('/executions/:id', async (req, res) => {
    const { config: installation, client } = resolveInstallation(req);
    const result = await client.callTool(
      'core_workflow_execution_get',
      { execution_id: req.params.id, include_steps: true },
      readCallOptions(req, installation),
    );
    res.json(result);
  });

  /**
   * Every 401 a route answers says why, in `error.reason` (and the server
   * that needs the person's sign-in, in `error.server`, and the provider
   * Apps to grant with their sign-in links, in `error.apps`, when muster asks
   * for those), so the frontend can
   * pick its action: offer the sign-in, or refresh the token and send the
   * call once more. Logged at info: each is an expected state of the
   * person's session that the page acts on, not a fault. Neither the body nor
   * the log carries the token, the person's identity or muster's own text.
   */
  router.use(
    (
      error: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      const requested = req.query.installation;
      const installation =
        typeof requested === 'string'
          ? requested
          : ([...installations.keys()][0] ?? '');
      const unauthorized = toMusterUnauthorizedError(error, {
        installation,
        authToken: forwardedToken(req),
      });
      if (!unauthorized || res.headersSent) {
        next(error);
        return;
      }
      logger.info('Muster request answered 401', {
        installation,
        route: req.path,
        reason: unauthorized.reason,
        ...(unauthorized.server ? { server: unauthorized.server } : {}),
      });
      res.status(401).json({
        error: {
          name: unauthorized.name,
          message: unauthorized.message,
          reason: unauthorized.reason,
          ...(unauthorized.server ? { server: unauthorized.server } : {}),
          ...(unauthorized.apps.length > 0 ? { apps: unauthorized.apps } : {}),
        },
        request: { method: req.method, url: req.originalUrl },
        response: { statusCode: 401 },
      });
    },
  );

  router.use(
    (
      error: unknown,
      _req: express.Request,
      _res: express.Response,
      next: express.NextFunction,
    ) => {
      reprobeAfter(error);
      next(error);
    },
  );

  // Last, so that the handlers above see the error first.
  router.use(reportedErrorHandler());

  return router;
}
