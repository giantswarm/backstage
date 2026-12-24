import {
  LoggerService,
  RootLifecycleService,
} from '@backstage/backend-plugin-api';
import type { MetricsService } from '@backstage/backend-plugin-api/alpha';
import { Config } from '@backstage/config';
import { InputError, ServiceUnavailableError } from '@backstage/errors';
import { randomUUID } from 'crypto';
import { InstallationAuthenticationError } from './installationAuthenticationError';
import express from 'express';
import Router from 'express-promise-router';
import {
  MODEL_COST_MAX_DAYS,
  STREAM_MAX_DURATION_MS,
} from '@giantswarm/backstage-plugin-agent-platform-common';
import {
  ReachabilityCache,
  reachabilityFields,
} from '@giantswarm/backstage-plugin-gs-node';
import {
  DEFAULT_KAGENT_TIMEOUT_MS,
  DEFAULT_KAGENT_TURN_TIMEOUT_MS,
  isTurnPendingError,
  KAGENT_AUTH_HEADER,
  KagentClient,
  KagentInstallationConfig,
  MESSAGE_TEXT_MAX_LENGTH,
  readKagentInstallationsFromConfig,
  REQUEST_ID_HEADER,
  SESSION_NAME_MAX_LENGTH,
  SESSION_SHARE_MAX_TTL_SECONDS,
  type SessionSharePermissionInput,
} from './KagentClient';
import { probeKagentGrpc } from './kagent/reachability';
import {
  assertSessionImageBudget,
  MessageImagePart,
  readMessageImages,
} from './messageImages';
import { SessionStateReader } from './sessionStates';
import { SessionUsageReader } from './sessionUsage';
import { MimirQuerier, readModelCost } from './modelCost';
import { createAvatarRouter } from './avatarRouter';
import { createTryRouter } from './tryRouter';
import { kagentErrorHandler } from './kagentErrorHandler';
import { createKagentCallHistogram } from './kagent/metrics';
import { createVersionAwareKagentTransport } from './kagent/v1alpha1';
import {
  KAGENT_PING_INTERVAL_MS,
  KAGENT_PING_TIMEOUT_MS,
} from './kagent/transport';

export interface RouterOptions {
  logger: LoggerService;
  config: Config;
  /** Overridable for tests; used as the client for every installation. */
  client?: KagentClient;
  /**
   * The cache of unauthenticated reachability probes behind
   * `/kagent/installations`. Overridable for tests; defaults to one that
   * probes for real with a 3 s budget and a 5 min TTL (30 s for a negative
   * answer).
   */
  reachability?: ReachabilityCache;
  /**
   * When given, the reachability cache is warmed from its startup hook --
   * once every plugin has initialised -- rather than while they all are. The
   * probes measure the network with a wall-clock budget, and a backend
   * initialising under a CPU quota is exactly the process too busy to notice
   * an answer in time. Tests leave it out and get an immediate warm-up. Its
   * shutdown hook closes the avatar router's connections.
   */
  lifecycle?: Pick<RootLifecycleService, 'addStartupHook' | 'addShutdownHook'>;
  /**
   * The installations' Mimir, queried with the person's token, for their own
   * model cost. The plugin always passes the shared `mimirServiceRef`; tests
   * of other routes leave it out, and the cost route then answers `no-mimir`
   * as for an installation without one.
   */
  mimir?: MimirQuerier;
  /**
   * The plugin's metrics, for the duration of every kagent call
   * (`kagent/metrics.ts`). The plugin always passes it; tests leave it out.
   */
  metrics?: MetricsService;
}

/**
 * The origin the reachability probe calls for an installation: the
 * controller's gRPC origin itself, i.e. exactly what the client dials. The
 * probe (`probeKagentGrpc`) makes one unauthenticated `SystemService/GetVersion`
 * call there; behind agentgateway's JWT policy that answers `Unauthenticated`,
 * which is a perfectly good proof that the route exists from where the portal
 * runs. It carries no token and no user data, and never reads a session.
 */
export function kagentProbeUrl(installation: KagentInstallationConfig): string {
  return installation.apiBaseUrl;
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
 * The cost route's `?days=`: a whole number of days up to the Usage screen's
 * widest window. Required, so the window is always the one the page names.
 */
function readCostWindowDays(req: express.Request): number {
  const raw = singleQueryValue(req.query.days, 'days');
  const days = Number(raw);
  if (
    !raw ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > MODEL_COST_MAX_DAYS
  ) {
    throw new InputError(
      `days must be a whole number from 1 to ${MODEL_COST_MAX_DAYS}`,
    );
  }
  return days;
}

/**
 * The body limit of the message routes: the text's ~96 kB worst case plus
 * `MESSAGE_IMAGES_MAX_TOTAL_BYTES` of images in base64, with headroom, so the
 * limits a caller meets are the ones `readMessageBody` names.
 */
const MESSAGE_BODY_LIMIT = '5mb';

/**
 * A required, non-empty string field from a JSON body.
 *
 * Trimmed before the emptiness check, so a field of pure whitespace is rejected
 * rather than forwarded to kagent as an empty value. An `InputError` answers 400
 * — `MiddlewareFactory.error()` forwards anything `>= 500` to Sentry, and a
 * malformed body is the caller's mistake, not a fault anyone can act on.
 */
function readRequiredString(
  body: Record<string, unknown>,
  field: string,
): string {
  const value = body[field];
  if (typeof value !== 'string') {
    throw new InputError(`${field} must be a string`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new InputError(`${field} must not be empty`);
  }
  return trimmed;
}

/** A session title, bounded as the controller bounds it. */
function readSessionName(body: Record<string, unknown>): string {
  const name = readRequiredString(body, 'name');
  if (name.length > SESSION_NAME_MAX_LENGTH) {
    throw new InputError(
      `name must be at most ${SESSION_NAME_MAX_LENGTH} characters`,
    );
  }
  return name;
}

/**
 * The body the share-create route takes: the permission (defaulting to
 * read-only, the only grant anyone should hand out unthinkingly) and an
 * optional lifetime in whole seconds.
 *
 * `ttlSeconds` left out is forwarded as an unset TTL, which the controller
 * fills with its own maximum share lifetime — so "no TTL" is never "forever"
 * unless the controller itself is configured that way.
 */
function readShareBody(req: express.Request): {
  permission: SessionSharePermissionInput;
  ttlSeconds?: number;
} {
  const body = (req.body ?? {}) as Record<string, unknown>;

  const permission = body.permission ?? 'read-only';
  if (permission !== 'read-only' && permission !== 'read-write') {
    throw new InputError("permission must be 'read-only' or 'read-write'");
  }

  let ttlSeconds: number | undefined;
  if (body.ttlSeconds !== undefined) {
    const value = body.ttlSeconds;
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value <= 0 ||
      value > SESSION_SHARE_MAX_TTL_SECONDS
    ) {
      throw new InputError(
        `ttlSeconds must be a positive integer of at most ${SESSION_SHARE_MAX_TTL_SECONDS}`,
      );
    }
    ttlSeconds = value;
  }

  return { permission, ttlSeconds };
}

/**
 * The body both send routes take. Shared so the streaming route cannot accept a
 * message its non-streaming sibling would refuse, or vice versa — the two are
 * one act over two transports.
 */
function readMessageBody(req: express.Request): {
  agentNamespace: string;
  agentName: string;
  messageId: string;
  text: string;
  images: MessageImagePart[];
} {
  const body = (req.body ?? {}) as Record<string, unknown>;

  const agentNamespace = readRequiredString(body, 'agentNamespace');
  const agentName = readRequiredString(body, 'agentName');
  const messageId = readRequiredString(body, 'messageId');

  // The one field not trimmed to its bounds check: leading and trailing
  // whitespace is insignificant for a prompt, but interior formatting is not,
  // so only the ends go. Checked after trimming so a message of pure
  // whitespace is rejected rather than sent as an empty turn.
  const rawText = body.text;
  if (typeof rawText !== 'string') {
    throw new InputError('text must be a string');
  }
  const text = rawText.trim();
  if (!text) {
    throw new InputError('text must not be empty');
  }
  if (text.length > MESSAGE_TEXT_MAX_LENGTH) {
    throw new InputError(
      `text must be at most ${MESSAGE_TEXT_MAX_LENGTH} characters`,
    );
  }

  return {
    agentNamespace,
    agentName,
    messageId,
    text,
    images: readMessageImages(body.images),
  };
}

/**
 * Hold a message with images to what the session can still carry. Costs one
 * read of the session's tasks, so only a message that carries images pays
 * it; a text message cannot take the session past its image budget.
 */
async function checkSessionImageBudget(
  client: KagentClient,
  sessionId: string,
  agent: { namespace: string; name: string },
  userToken: string | undefined,
  images: readonly MessageImagePart[],
): Promise<void> {
  if (images.length === 0) {
    return;
  }
  assertSessionImageBudget(
    await client.readSessionImageUsage(sessionId, agent, { userToken }),
    images,
  );
}

/**
 * The body both answer routes take — the unary one and its streaming sibling —
 * shared for the same reason as {@link readMessageBody}: one act over two
 * transports must accept exactly the same input.
 */
function readAnswerBody(req: express.Request): {
  agent: { namespace: string; name: string };
  answer: {
    messageId: string;
    taskId: string;
    decision: 'approve' | 'reject';
    answers?: string[][];
    rejectionReason?: string;
    text?: string;
    askedIn?: string;
  };
} {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const agentNamespace = readRequiredString(body, 'agentNamespace');
  const agentName = readRequiredString(body, 'agentName');
  const messageId = readRequiredString(body, 'messageId');
  const taskId = readRequiredString(body, 'taskId');

  const rawDecision = body.decision;
  if (rawDecision !== 'approve' && rawDecision !== 'reject') {
    throw new InputError("decision must be 'approve' or 'reject'");
  }

  // Positional and nested, so it needs its own check rather than
  // `readRequiredString`: a malformed answer would otherwise reach kagent as a
  // decision with no answers, which it accepts — resuming the task with the
  // question silently unanswered.
  let answers: string[][] | undefined;
  if (body.answers !== undefined) {
    if (!Array.isArray(body.answers)) {
      throw new InputError('answers must be an array');
    }
    answers = body.answers.map(entry => {
      if (!Array.isArray(entry)) {
        throw new InputError('each answer must be an array of strings');
      }
      return entry.map(value => {
        if (typeof value !== 'string') {
          throw new InputError('each answer must be an array of strings');
        }
        return value;
      });
    });
  }

  const readOptionalBounded = (field: string): string | undefined => {
    const value = body[field];
    if (value === undefined) {
      return undefined;
    }
    if (typeof value !== 'string') {
      throw new InputError(`${field} must be a string`);
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return undefined;
    }
    if (trimmed.length > MESSAGE_TEXT_MAX_LENGTH) {
      throw new InputError(
        `${field} must be at most ${MESSAGE_TEXT_MAX_LENGTH} characters`,
      );
    }
    return trimmed;
  };

  return {
    agent: { namespace: agentNamespace, name: agentName },
    answer: {
      messageId,
      taskId,
      decision: rawDecision,
      answers,
      rejectionReason: readOptionalBounded('rejectionReason'),
      text: readOptionalBounded('text'),
      askedIn: readOptionalBounded('askedIn'),
    },
  };
}

/**
 * Relay one upstream event stream to the browser as SSE.
 *
 * Shared by the streaming routes (a message, an answer, a resubscription to a
 * running turn): `open` opens the
 * upstream stream under the relay's abort signal, and everything after the
 * headers is the same for both. Failure semantics split at the headers, which
 * is inherent to streaming:
 *
 * - **Before the upstream stream opens**, errors propagate to the error
 *   middleware exactly as on the non-streaming routes — a malformed body is a
 *   400, an unknown agent a 404, a rejected token a 401, a session that is
 *   still working on the previous turn a 409. Nothing has been dispatched, and
 *   the caller hears so.
 * - **After it opens**, the route has already answered 200 and can only relay
 *   or stop. A relay that ends without a terminal event — kagent cut off by a
 *   gateway, this response cut off by the browser's own door, the duration
 *   bound — is not reported as anything, because the turn survives it: the
 *   frontend treats an unterminated stream as "still running", resubscribes
 *   to the turn, and follows the poll when that fails too — the same contract
 *   as the unary routes' 202.
 *
 * The duration bound (`STREAM_MAX_DURATION_MS`, shared with the page) keeps an
 * agent that never writes a terminal state from pinning a socket open. Each
 * relay holds it, and the page holds it across a turn's resubscriptions: it
 * stops resubscribing once it has followed the turn that long, so a chain of
 * fresh relays cannot get around it.
 *
 * The relay is flush-wrapped because Backstage's root router applies
 * `compression()` globally, which buffers `res.write()` until `res.end()` —
 * every event would arrive at once, after the turn. Same trap and same fix as
 * `ai-chat-backend`'s chat route.
 */
async function relayEventStream(
  res: express.Response,
  logger: LoggerService,
  open: (signal: AbortSignal) => Promise<Response>,
): Promise<void> {
  // One signal governs the whole relay: the browser going away and the
  // duration bound both abort the upstream read. Neither stops the turn.
  const upstreamControl = new AbortController();
  const stopRelay = () => upstreamControl.abort();
  res.on('close', stopRelay);
  const maxDurationTimer = setTimeout(stopRelay, STREAM_MAX_DURATION_MS);

  let upstream: Response;
  try {
    upstream = await open(upstreamControl.signal);
  } catch (error) {
    clearTimeout(maxDurationTimer);
    // The browser hung up while we were still connecting: there is nobody
    // to answer, and the error middleware writing to a closed response
    // would only log noise about it.
    if (res.writableEnded || upstreamControl.signal.aborted) {
      return;
    }
    throw error;
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  // Backstage's root HTTP router applies compression() middleware globally,
  // which buffers res.write() calls — for SSE that means every event is held
  // until res.end(), defeating the point of this route. Wrap res.write to
  // flush after each write so events reach the browser as kagent produces
  // them. Same fix as ai-chat-backend's chat route.
  const originalWrite = res.write;
  res.write = function flushingWrite(
    ...args: Parameters<typeof originalWrite>
  ) {
    const ret = originalWrite.apply(res, args);
    const flush = (res as { flush?: () => void }).flush;
    if (typeof flush === 'function') {
      flush.call(res);
    }
    return ret;
  } as typeof originalWrite;

  res.flushHeaders();

  const body = upstream.body;
  if (!body) {
    // Cannot happen for a 200 SSE response from a real kagent, but the type
    // allows it, and ending an empty stream is the honest degradation: the
    // frontend verifies and falls back to the poll.
    clearTimeout(maxDurationTimer);
    res.end();
    return;
  }

  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      res.write(value);
    }
  } catch (error) {
    // The upstream connection died mid-turn (a gateway's request timeout,
    // an Envoy drain) or the relay was aborted. Either way there is nothing
    // more to relay and nothing to report: an unterminated stream is the
    // frontend's cue to fall back to the poll, and the turn keeps running
    // regardless.
    logger.debug(
      'A kagent event stream ended before the turn did; the client falls back to polling',
      { error: String(error) },
    );
  } finally {
    clearTimeout(maxDurationTimer);
    res.end();
  }
}

export async function createRouter(
  options: RouterOptions,
): Promise<express.Router> {
  const { logger, config } = options;

  const installations = readKagentInstallationsFromConfig(config, logger);
  const timeoutMs =
    config.getOptionalNumber('agentPlatform.kagent.timeoutMs') ??
    DEFAULT_KAGENT_TIMEOUT_MS;
  const turnTimeoutMs =
    config.getOptionalNumber('agentPlatform.kagent.turnTimeoutMs') ??
    DEFAULT_KAGENT_TURN_TIMEOUT_MS;
  // The keepalive gives a dead connection up within ping interval + timeout;
  // a request timeout at or below that runs out first, and the call that met
  // the dead connection times out as it did before the keepalive.
  const keepaliveMs = KAGENT_PING_INTERVAL_MS + KAGENT_PING_TIMEOUT_MS;
  if (timeoutMs <= keepaliveMs) {
    logger.warn(
      'agentPlatform.kagent.timeoutMs is too short for the kagent keepalive to replace a dead connection before a call on it times out',
      { timeoutMs, keepaliveMs },
    );
  }

  // One histogram for every installation's calls, the installation an
  // attribute: an instrument is created once per name.
  const callDuration = options.metrics
    ? createKagentCallHistogram(options.metrics)
    : undefined;

  // One client per installation. When a client is injected (tests), reuse it
  // for every installation, synthesizing one if none is configured so routing
  // still resolves.
  const clients = new Map<string, KagentClient>();
  if (options.client) {
    if (installations.size === 0) {
      installations.set('test', {
        name: 'test',
        apiBaseUrl: 'https://kagent.test',
      });
    }
    for (const name of installations.keys()) {
      clients.set(name, options.client);
    }
  } else {
    for (const [name, installation] of installations) {
      clients.set(
        name,
        new KagentClient(
          installation,
          logger,
          createVersionAwareKagentTransport(installation, { callDuration }),
          timeoutMs,
          turnTimeoutMs,
        ),
      );
      logger.info(
        `kagent proxy installation '${name}' speaks gRPC to ${installation.apiBaseUrl}`,
      );
    }
  }

  // One summariser per installation, each with its own short-lived cache. Built
  // here rather than per request so the cache survives between polls, which is
  // the entire point of it.
  const sessionStateOptions = {
    maxSessions: config.getOptionalNumber(
      'agentPlatform.kagent.sessionStates.maxSessions',
    ),
    maxAgeMs: config.getOptionalNumber(
      'agentPlatform.kagent.sessionStates.maxAgeMs',
    ),
    concurrency: config.getOptionalNumber(
      'agentPlatform.kagent.sessionStates.concurrency',
    ),
    taskTimeoutMs: config.getOptionalNumber(
      'agentPlatform.kagent.sessionStates.taskTimeoutMs',
    ),
    budgetMs: config.getOptionalNumber(
      'agentPlatform.kagent.sessionStates.budgetMs',
    ),
    cacheTtlMs: config.getOptionalNumber(
      'agentPlatform.kagent.sessionStates.cacheTtlMs',
    ),
  };
  const sessionStateReaders = new Map<string, SessionStateReader>();
  for (const [name, client] of clients) {
    sessionStateReaders.set(
      name,
      new SessionStateReader(client, logger, name, sessionStateOptions),
    );
  }

  // The usage summariser, same shape and its own bounds. Its numbers differ
  // from the session-states ones on purpose -- see the comments on each default
  // in ./sessionUsage -- because that pass is sized to a 10 s poll and this one
  // is read on a tab visit.
  const sessionUsageOptions = {
    windowDays: config.getOptionalNumber(
      'agentPlatform.kagent.sessionUsage.windowDays',
    ),
    maxSessions: config.getOptionalNumber(
      'agentPlatform.kagent.sessionUsage.maxSessions',
    ),
    maxAgeMs: config.getOptionalNumber(
      'agentPlatform.kagent.sessionUsage.maxAgeMs',
    ),
    concurrency: config.getOptionalNumber(
      'agentPlatform.kagent.sessionUsage.concurrency',
    ),
    taskTimeoutMs: config.getOptionalNumber(
      'agentPlatform.kagent.sessionUsage.taskTimeoutMs',
    ),
    budgetMs: config.getOptionalNumber(
      'agentPlatform.kagent.sessionUsage.budgetMs',
    ),
    cacheTtlMs: config.getOptionalNumber(
      'agentPlatform.kagent.sessionUsage.cacheTtlMs',
    ),
  };
  const sessionUsageReaders = new Map<string, SessionUsageReader>();
  for (const [name, client] of clients) {
    sessionUsageReaders.set(
      name,
      new SessionUsageReader(client, logger, name, sessionUsageOptions),
    );
  }

  if (installations.size === 0) {
    logger.info(
      'No kagent installations resolved (needs gs.installations entries with a baseDomain, or an explicit agentPlatform.kagent.installations block); kagent endpoints will return 503.',
    );
  }

  // Whether each installation's kagent controller is reachable *from this
  // portal*, learned without a user: one unauthenticated gRPC call per origin,
  // cached five minutes (see ./kagent/reachability for the classification).
  // The cache is lazy, so warm it rather than wait for the first request: the
  // frontend re-reads the installation list every few seconds only while an
  // entry is 'unknown', then caches it for an hour. Warmed once the backend
  // has started (the startup hook) rather than here, in the middle of every
  // plugin's initialisation, when the event loop is too saturated to notice a
  // probe's answer within its budget. Not awaited -- the router is usable
  // immediately and the route answers 'unknown' until a probe settles.
  // Results are logged at INFO, one line per endpoint per state change.
  const reachability =
    options.reachability ??
    new ReachabilityCache({ logger, probe: url => probeKagentGrpc(url) });
  const warmReachability = () => {
    for (const installation of installations.values()) {
      void reachability.refresh(kagentProbeUrl(installation));
    }
  };
  if (options.lifecycle) {
    options.lifecycle.addStartupHook(warmReachability);
  } else {
    warmReachability();
  }

  const router = Router();

  // Raised from the 100 kB default for headroom, so that
  // `MESSAGE_TEXT_MAX_LENGTH` is the limit a caller actually meets. That bound
  // counts UTF-16 code units, whose worst case in UTF-8 is three bytes each
  // (CJK) — 32,000 of them is ~96 kB, which clears the default by only a few kB
  // once the rest of the body is counted. Too close to rely on: a message the
  // proxy considers valid would be refused with a 413 that explains nothing.
  //
  // Everything under a session's `messages` takes more — today the messages
  // route and its streaming sibling, since `use` matches a path prefix —
  // because a message may carry images (`MESSAGE_IMAGES_MAX_TOTAL_BYTES`,
  // base64 in the JSON, so a third more). This parser runs first, and the
  // general one skips a body already read.
  router.use(
    '/kagent/sessions/:sessionId/messages',
    express.json({ limit: MESSAGE_BODY_LIMIT }),
  );
  router.use(express.json({ limit: '256kb' }));

  router.get('/health', (_, res) => {
    res.json({ status: 'ok', configured: clients.size });
  });

  /**
   * The installations this proxy has a kagent endpoint for, each with whether
   * that endpoint is reachable from this portal.
   *
   * `reachable` is `true`, `false` or `'unknown'` (no probe has settled yet --
   * the route never waits for one), and `reason` names the failure class when
   * `false`. The frontend skips the per-user calls for an installation reported
   * `false` and labels it "not reachable from this portal"; `'unknown'` is
   * treated as reachable, as everything was before the probe existed.
   *
   * No URL, on purpose: it is derived from `baseDomain`, which is backend-only
   * because it deanonymizes customers, and the probe's reasons are built from
   * error codes alone so they cannot leak it either.
   */
  router.get('/kagent/installations', (_, res) => {
    res.json({
      installations: [...installations.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(installation => ({
          name: installation.name,
          ...reachabilityFields(reachability.get(kagentProbeUrl(installation))),
        })),
    });
  });

  /**
   * Resolve the target installation from `?installation=`. Always required:
   * the fleet normally has several installations, so there is no sensible
   * default to fall back to.
   */
  const resolveInstallation = (
    req: express.Request,
  ): {
    config: KagentInstallationConfig;
    client: KagentClient;
    sessionStates: SessionStateReader;
    sessionUsage: SessionUsageReader;
  } => {
    if (clients.size === 0) {
      // Kept as a 503 — unlike "kagent is absent on this installation", nothing
      // configured at all is a genuine misconfiguration worth a Sentry event. It
      // also cannot spam: with no installations resolved, `/kagent/installations`
      // returns an empty list and the frontend queries nothing, so this is only
      // ever reached by a hand-made request.
      throw new ServiceUnavailableError(
        'No kagent installation is configured. Add gs.installations entries with a baseDomain, or set agentPlatform.kagent.installations.',
      );
    }

    const configured = [...clients.keys()].join(', ');
    const name = singleQueryValue(req.query.installation, 'installation');
    if (!name) {
      throw new InputError(
        `installation query parameter is required; configured installations: ${configured}`,
      );
    }

    const client = clients.get(name);
    const installationConfig = installations.get(name);
    if (!client || !installationConfig) {
      throw new InputError(
        `Unknown kagent installation '${name}'; configured installations: ${configured}`,
      );
    }
    // Present for every entry in `clients` by construction.
    const sessionStates = sessionStateReaders.get(name)!;
    const sessionUsage = sessionUsageReaders.get(name)!;
    return { config: installationConfig, client, sessionStates, sessionUsage };
  };

  /**
   * Read the forwarded per-installation Dex ID token.
   *
   * Required for data reads: kagent scopes sessions to the token's `sub`, so
   * without one the request would either be rejected or (under kagent's
   * `unsecure` mode) silently answered for a shared default user. Failing fast
   * with a 401 is something the frontend can act on.
   */
  const readUserToken = (
    req: express.Request,
    opts: { required: boolean },
  ): string | undefined => {
    const headerValue = req.headers[KAGENT_AUTH_HEADER];
    const token = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    if (!token && opts.required) {
      // Not Backstage's AuthenticationError: the page reads that name as the
      // portal refusing the session token.
      throw new InstallationAuthenticationError(
        'The request did not include a user token for the target kagent installation.',
      );
    }
    return token;
  };

  /**
   * Read the session id from the path.
   *
   * Session ids are **opaque**: real kagent responses mix 64-character hex
   * strings and UUIDs, so nothing here validates or normalizes one. In
   * particular there is deliberately no `trim()` — Express hands us the decoded
   * segment, so an id with surrounding whitespace would be trimmed here,
   * re-encoded on the way out, and a *different* id sent upstream, producing a
   * 404 indistinguishable from a missing session.
   *
   * This is purely a typing shim: `req.params` is loosely typed, but `:sessionId`
   * cannot match an empty segment, so `/kagent/sessions/` reaches the list route
   * above rather than arriving here empty (pinned by a test).
   */
  const readSessionId = (req: express.Request): string => {
    const raw = req.params.sessionId;
    return typeof raw === 'string' ? raw : '';
  };

  /**
   * Derived state for the caller's sessions on one installation — what the
   * session switcher rail groups by.
   *
   * **A sibling of `/kagent/sessions`, not a child.** `/kagent/sessions/states`
   * would sit under the `:sessionId` matcher below and resolve correctly only
   * because it is registered first; a session literally named `states` is not
   * impossible enough to bet on.
   *
   * **This is the one route that interprets kagent rather than forwarding it**,
   * and it earns the exception by arithmetic. A kagent `Session` carries no
   * state; the only way to learn one is to read the session's whole conversation
   * (2.8 MB across a real 21-session account) and look at its newest task. Doing
   * that per session in the browser is not affordable, so it happens here and
   * about 700 bytes go back. The derivation runs through the same parser and the
   * same state map the UI renders badges from, shared from
   * `agent-platform-common`, so the rail and the page cannot disagree.
   *
   * **No tuning parameters.** The fan-out bound is a cost lever, so it lives in
   * config, never in the query string.
   */
  router.get('/kagent/session-states', async (req, res) => {
    const { sessionStates } = resolveInstallation(req);
    const result = await sessionStates.read(
      readUserToken(req, { required: true })!,
    );
    // Derived from one user's session list; never store it anywhere shared.
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  /**
   * The caller's token, turn and tool usage on one installation, over a fixed
   * window — what the Usage tab reports.
   *
   * **A sibling of `/kagent/sessions`, not a child**, for the same reason the
   * states route is: `/kagent/sessions/usage` would sit under the `:sessionId`
   * matcher below and resolve only because it is registered first, and a
   * session literally named `usage` is more plausible than one named
   * `session-states`.
   *
   * **This can only ever be personal.** kagent's `GET /api/sessions` is
   * `WHERE user_id = <sub>` with no pagination, no date filter and no
   * cross-user endpoint at all, so no team or fleet view grows out of this
   * route — that needs a different data source, and the page's copy must not
   * imply otherwise.
   *
   * **No tuning parameters.** The fan-out bound is a cost lever, so it lives in
   * config, never in the query string.
   *
   * Answers 200 even when every task read failed, reporting them in
   * `unreadable` with zeroed totals. `MiddlewareFactory.error()` logs any status
   * >= 500 at `error` and the root logger forwards that to Sentry, so a 5xx here
   * would page someone for kagent having a moment.
   */
  router.get('/kagent/session-usage', async (req, res) => {
    const { sessionUsage } = resolveInstallation(req);
    const result = await sessionUsage.read(
      readUserToken(req, { required: true })!,
    );
    // A per-user breakdown of what someone ran and which tools they reached
    // for; never store it anywhere shared.
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  /**
   * The caller's own model cost on one installation over the last `days`
   * days, as the gateway priced it — what "Your sessions" shows in place of
   * an estimate.
   *
   * **Whose cost is never a parameter.** The person is whoever kagent's
   * `SystemService/GetCurrentUser` says the forwarded token belongs to, and
   * the PromQL is built here from that identity, so no query string or header
   * can point it at someone else. The generic `/api/gs/mimir/query` proxy
   * takes PromQL from the browser and so cannot make this promise; that is
   * why this is its own route.
   *
   * Every fallback the page acts on is a 200 with `status: 'unavailable'` and
   * a reason (see `readModelCost`), "no Mimir here" included; only a token
   * kagent or Mimir refused (401) is an error.
   */
  router.get('/usage/model-cost', async (req, res) => {
    const { config: installationConfig, client } = resolveInstallation(req);
    const days = readCostWindowDays(req);
    const userToken = readUserToken(req, { required: true })!;
    const result = await readModelCost({
      identity: client,
      mimir: options.mimir,
      installation: installationConfig.name,
      userToken,
      days,
      logger,
    });
    // One person's spend; never store it anywhere shared.
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  /**
   * The caller's sessions on one installation.
   *
   * Each read carries a fresh request id toward the controller route, logged
   * with a failure and answered in {@link REQUEST_ID_HEADER} — on an error too,
   * which is the point: the Sessions page names it beside an installation it
   * could not read, so the failure can be found in the gateway's logs.
   */
  router.get('/kagent/sessions', async (req, res) => {
    const requestId = randomUUID();
    res.setHeader(REQUEST_ID_HEADER, requestId);
    const { client } = resolveInstallation(req);
    const result = await client.listSessions({
      userToken: readUserToken(req, { required: true }),
      requestId,
    });
    res.json(result);
  });

  /**
   * Each session's id and Agent on one installation, everyone's included,
   * where kagent grants the person `SessionAllCreators`
   * (`listSessionAgents`); `{available: false}` where it does not. Blocked
   * outgoing connections names the agent of a session it cannot read.
   */
  router.get('/kagent/session-agents', async (req, res) => {
    const requestId = randomUUID();
    res.setHeader(REQUEST_ID_HEADER, requestId);
    const { client } = resolveInstallation(req);
    const result = await client.listSessionAgents({
      userToken: readUserToken(req, { required: true }),
      requestId,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  /**
   * One session's metadata and stored events. Express matches these paths
   * exactly, so this and the list route above do not shadow each other.
   *
   * A session that belongs to someone else answers 404 exactly as a deleted one
   * does — kagent scopes the lookup by user id. That is an expected outcome for a
   * stale deep link, so it stays a 404 and never becomes a 5xx (which
   * `MiddlewareFactory.error()` would forward to Sentry).
   */
  router.get('/kagent/sessions/:sessionId', async (req, res) => {
    const { client } = resolveInstallation(req);
    const result = await client.getSession(readSessionId(req), {
      userToken: readUserToken(req, { required: true }),
    });
    res.json(result);
  });

  /**
   * Delete one session (`SessionService/DeleteSession`), scoped to the caller
   * like the reads. kagent tears the session's runtime down and marks it
   * deleted; the record and its tasks stay in kagent's database, but no read
   * returns it again (it answers 404).
   *
   * The token is **required**, and it is the whole authorization story for this
   * route: kagent decides who the caller is from it, and a controller running in
   * `unsecure` mode would otherwise delete the shared default user's session on
   * behalf of nobody in particular.
   *
   * Nothing expected reaches a 5xx here. A session the controller does not find
   * for this caller — never existed, somebody else's, already deleted — is a
   * gRPC `NotFound`, which `KagentClient` maps to a 404, as it does an
   * unreachable installation — so this route should never hit
   * `MiddlewareFactory.error()`'s `>= 500` branch, which forwards to Sentry.
   */
  router.delete('/kagent/sessions/:sessionId', async (req, res) => {
    const { client } = resolveInstallation(req);
    const result = await client.deleteSession(readSessionId(req), {
      userToken: readUserToken(req, { required: true }),
    });

    // Pass an empty upstream success through as one, rather than as `res.json()`'s
    // empty body with a JSON content-type. Not reached today: the controller
    // answers the session as it moves to deleting, passed through as `{session}`.
    if (result === undefined) {
      res.status(204).end();
      return;
    }

    res.json(result);
  });

  /**
   * Rename one session.
   *
   * The token is **required** for the same reason the delete route requires it:
   * kagent decides whose session this is from the token alone, and under
   * `unsecure` mode this would otherwise rename the shared default user's
   * session on behalf of nobody in particular.
   *
   * The name is all this takes: it goes to `SessionService/UpdateSessionName`,
   * which changes the name and nothing else. It is trimmed and bounded here
   * ({@link readSessionName}) and validated again
   * by the controller (200 characters, no control characters, no surrounding
   * whitespace).
   *
   * A rejected name is the caller's mistake and answers 400, not a 5xx —
   * `MiddlewareFactory.error()` forwards anything `>= 500` to Sentry. So does a
   * session the controller does not find for this caller: 404.
   */
  router.put('/kagent/sessions/:sessionId', async (req, res) => {
    const { client } = resolveInstallation(req);

    const name = readSessionName((req.body ?? {}) as Record<string, unknown>);

    const result = await client.updateSessionName(readSessionId(req), name, {
      userToken: readUserToken(req, { required: true }),
    });

    // As on the delete: pass an empty upstream success through as one rather
    // than as an empty body with a JSON content-type.
    if (result === undefined) {
      res.status(204).end();
      return;
    }

    res.json(result);
  });

  /**
   * The shares that exist for one session — the dialog's "active shares" list.
   *
   * The controller scopes this to the caller like every other session read, so
   * the list is the owner's own. Shares carry no token (the controller stores
   * only a hash), but when a share expires and who holds one is still the
   * owner's business — hence `no-store`, like the other per-user reads.
   */
  router.get('/kagent/sessions/:sessionId/shares', async (req, res) => {
    const { client } = resolveInstallation(req);
    const result = await client.listSessionShares(readSessionId(req), {
      userToken: readUserToken(req, { required: true }),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  /**
   * Mint a share for one session: a token that grants A2A access to it —
   * read-only (get, list, subscribe) or read-write (also send and cancel) —
   * until the share expires or is revoked.
   *
   * The token is **in this answer and nowhere else**: the controller stores a
   * hash, so a token that is not copied now is gone, and `no-store` keeps the
   * only copy out of every cache between here and the dialog.
   *
   * The token is **required**, as on every other write: the controller decides
   * whose session this is — and therefore who may share it — from the identity
   * the gateway derived.
   *
   * Nothing expected reaches a 5xx: a malformed body is a 400, somebody else's
   * or a deleted session a 404 — `MiddlewareFactory.error()` forwards anything
   * `>= 500` to Sentry.
   */
  router.post('/kagent/sessions/:sessionId/shares', async (req, res) => {
    const { client } = resolveInstallation(req);
    const share = readShareBody(req);

    const result = await client.createSessionShare(readSessionId(req), share, {
      userToken: readUserToken(req, { required: true }),
    });

    res.setHeader('Cache-Control', 'no-store');
    // 201 for a create. The body is the controller's `CreateSessionShareResponse`
    // as JSON — `{share, token}` — and the token in it is the entire point.
    res.status(201).json(result);
  });

  /**
   * Revoke one share: the token stops granting access as soon as the
   * controller answers.
   *
   * The controller authorizes the revoke by the share id and the caller alone;
   * the session id in the path is the resource's address for the frontend's
   * benefit and is not forwarded. Share ids are opaque and pass through
   * undecorated, like session and task ids.
   */
  router.delete(
    '/kagent/sessions/:sessionId/shares/:shareId',
    async (req, res) => {
      const { client } = resolveInstallation(req);
      const rawShareId = req.params.shareId;
      const result = await client.revokeSessionShare(
        typeof rawShareId === 'string' ? rawShareId : '',
        { userToken: readUserToken(req, { required: true }) },
      );
      res.json(result);
    },
  );

  /** The session's A2A tasks — the conversation, its state and token usage. */
  router.get('/kagent/sessions/:sessionId/tasks', async (req, res) => {
    const { client } = resolveInstallation(req);
    const result = await client.listSessionTasks(readSessionId(req), {
      userToken: readUserToken(req, { required: true }),
    });
    res.json(result);
  });

  /**
   * Stop the turn a session is running: cancel its task server-side.
   *
   * The Stop control in the composer. Cancelling is `A2AService/CancelTask` on
   * the session, which ends the run at the harness (or quiesces the actor when
   * the runtime cannot) and records the task canceled — so a stopped turn stays
   * stopped when the tab is closed, unlike cutting the stream, which the turn
   * survives. Answers the task as the controller left it: `canceled`, or the
   * terminal state a turn that finished first already had, which is not an
   * error and nothing to undo.
   *
   * Task ids are opaque like session ids and pass through undecorated. The
   * token is **required**: the controller decides whose session this is from
   * the identity the gateway derived.
   */
  router.post(
    '/kagent/sessions/:sessionId/tasks/:taskId/cancel',
    async (req, res) => {
      const { client } = resolveInstallation(req);
      const rawTaskId = req.params.taskId;
      const result = await client.cancelTask(
        readSessionId(req),
        typeof rawTaskId === 'string' ? rawTaskId : '',
        { userToken: readUserToken(req, { required: true }) },
      );
      res.json(result);
    },
  );

  /**
   * Send a message to the session's agent — one turn of the conversation.
   *
   * Session-shaped because the session *is* the conversation. The agent's
   * namespace and name in the body are the A2A route (the gateway's `tenant`),
   * and the session id is the message's context; the A2A request is built in
   * the client, so the frontend never has to know A2A.
   *
   * Nothing expected here reaches a 5xx, which `MiddlewareFactory.error()` would
   * forward to Sentry: a malformed body is a 400, an unknown session a 404, a
   * second message during a turn a 409, and a turn that outruns its timeout a
   * **202** — it is still running, and the conversation poll will show it land.
   * A send kagent did not take because the session's runtime cannot take it
   * yet is a 503 with `Retry-After`, answered at `info` by
   * `kagentErrorHandler`: the page sends it again.
   */
  router.post('/kagent/sessions/:sessionId/messages', async (req, res) => {
    const { client } = resolveInstallation(req);

    const { agentNamespace, agentName, messageId, text, images } =
      readMessageBody(req);
    const sessionId = readSessionId(req);
    const agent = { namespace: agentNamespace, name: agentName };
    const userToken = readUserToken(req, { required: true });
    await checkSessionImageBudget(client, sessionId, agent, userToken, images);

    try {
      const result = await client.sendMessage(
        sessionId,
        agent,
        { messageId, text, images },
        { userToken },
      );
      res.json(result);
    } catch (error) {
      if (!isTurnPendingError(error)) {
        throw error;
      }
      // Accepted, not finished. The caller stops waiting and reads the outcome
      // from the conversation poll like any other progress.
      logger.debug(
        'A kagent turn outlived its timeout; answering 202 and leaving it running',
        { turnTimeoutMs },
      );
      res.status(202).json({ status: 'pending' });
    }
  });

  /**
   * Send a message to the session's agent, streaming the turn's events back.
   *
   * The streaming sibling of the messages route above: same body, same
   * validation — but `SendStreamingMessage` instead of `SendMessage`, each event
   * relayed as one SSE `data:` frame of its JSON instead of a single JSON
   * answer. The backend never interprets the events; the frontend does, and
   * reconciles with the conversation poll, which stays the source of truth.
   * The relay and its failure semantics are {@link relayEventStream}'s.
   */
  router.post(
    '/kagent/sessions/:sessionId/messages/stream',
    async (req, res) => {
      const { client } = resolveInstallation(req);

      const { agentNamespace, agentName, messageId, text, images } =
        readMessageBody(req);
      const sessionId = readSessionId(req);
      const agent = { namespace: agentNamespace, name: agentName };
      const userToken = readUserToken(req, { required: true });
      await checkSessionImageBudget(
        client,
        sessionId,
        agent,
        userToken,
        images,
      );

      try {
        await relayEventStream(res, logger, signal =>
          client.streamMessage(
            sessionId,
            agent,
            { messageId, text, images },
            { userToken },
            signal,
          ),
        );
      } catch (error) {
        if (!isTurnPendingError(error)) {
          throw error;
        }
        res.status(202).json({ status: 'pending' });
      }
    },
  );

  /**
   * Follow a running turn again, streaming its events from now on: the page's
   * way back into a turn whose stream ended before the turn did (a controller
   * rollout cuts every stream in flight; the turns run on).
   *
   * `A2AService/SubscribeToTask` as the person — their token, required, and
   * the controller decides as it does for the stream itself — addressed to the
   * Agent the body names, like the send routes. Relayed by
   * {@link relayEventStream}; a subscription that could not open for a reason
   * a retry may fix answers 200 with one `{error}` frame rather than a 5xx (see
   * `KagentClient.subscribeToTask`), while a decision — not the person's, no
   * such task, a task already over — is its 4xx.
   */
  router.post(
    '/kagent/sessions/:sessionId/tasks/:taskId/subscribe',
    async (req, res) => {
      const { client } = resolveInstallation(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const agent = {
        namespace: readRequiredString(body, 'agentNamespace'),
        name: readRequiredString(body, 'agentName'),
      };
      const sessionId = readSessionId(req);
      const rawTaskId = req.params.taskId;
      const taskId = typeof rawTaskId === 'string' ? rawTaskId : '';
      const userToken = readUserToken(req, { required: true });

      await relayEventStream(res, logger, signal =>
        client.subscribeToTask(sessionId, agent, taskId, { userToken }, signal),
      );
    },
  );

  // There is deliberately no version route. `SystemService/GetVersion` exists
  // and the reachability probe calls it, but nothing in the frontend gates on a
  // version string: tolerance lives in the permissive parsing in
  // agent-platform-common, and a feature that needs gating probes by behaviour.

  /**
   * The namespaces of the Agents the caller may list on one installation
   * (`AgentService/ListAgents` with no namespace, as the person): where the
   * roster reads Agents namespace by namespace when the person may not list
   * them cluster-wide. Only the namespaces are answered; the Agents are read
   * through the Kubernetes API as the person.
   */
  router.get('/kagent/agent-namespaces', async (req, res) => {
    const requestId = randomUUID();
    res.setHeader(REQUEST_ID_HEADER, requestId);
    const { client } = resolveInstallation(req);
    const result = await client.listAgentNamespaces({
      userToken: readUserToken(req, { required: true }),
      requestId,
    });
    res.json(result);
  });

  /**
   * Identity probe: the claims the controller resolved for the call
   * (`SystemService/GetCurrentUser`). Diagnoses the two ways a correct-looking
   * sessions list can be wrong: a `sub` that differs from the one kagent
   * recorded (empty list), and a controller that attributes every caller to its
   * built-in default user because nothing in front of it derived an identity
   * (shared list).
   */
  router.get('/kagent/me', async (req, res) => {
    const { client } = resolveInstallation(req);
    const result = await client.getMe({
      userToken: readUserToken(req, { required: false }),
    });
    res.json(result);
  });

  /**
   * Answer the confirmation a session is suspended on.
   *
   * Separate from the messages route because it is a different act, not a variant
   * of one: this resumes a named task, and getting that wrong strands the agent
   * rather than merely failing. Folding it into `POST …/messages` would have made
   * `taskId` an optional field there, and an optional field that silently changes
   * a reply into a resume is the wrong shape for something this consequential.
   *
   * `answers` is positional — one entry per question, in the order asked — and each
   * entry is a list even for a single-select. The frontend derives it from the same
   * `questions` array it rendered, so the ordering is the one kagent asked in.
   *
   * The token is **required**, like every other write: kagent decides whose session
   * this is from it alone.
   *
   * Nothing expected reaches a 5xx — `MiddlewareFactory.error()` forwards anything
   * `>= 500` to Sentry. A malformed body is a 400, a task kagent will not resume is
   * a 409, and a turn that outlives its transport is a 202.
   */
  router.post('/kagent/sessions/:sessionId/answer', async (req, res) => {
    const { client } = resolveInstallation(req);
    const { agent, answer } = readAnswerBody(req);

    try {
      const result = await client.answerConfirmation(
        readSessionId(req),
        agent,
        answer,
        { userToken: readUserToken(req, { required: true }) },
      );
      res.json(result);
    } catch (error) {
      // Same contract as the messages route: a turn still running is a 202, not a
      // failure. The answer has been accepted by then; only the agent's reply is
      // outstanding.
      if (!isTurnPendingError(error)) {
        throw error;
      }
      res.status(202).json({ status: 'pending' });
    }
  });

  /**
   * Answer the confirmation a session is suspended on, streaming the resumed
   * turn's events back.
   *
   * The streaming sibling of the answer route above, and the one the frontend
   * uses: same body, same validation, but `SendStreamingMessage` relayed as SSE
   * exactly like the messages route's streaming sibling. What it fixes is the
   * unary route's blind spot: that one is held for the turn timeout and then
   * answers 202, after which only the conversation poll can tell what became of
   * the turn — and if the turn never lands, the page has nothing to show. Over a
   * stream the events arrive as they happen and a cut stream is visible as such.
   *
   * A send whose stream could not open answers 202 only after the client
   * verifies its message in the task history; the page follows the poll.
   */
  router.post('/kagent/sessions/:sessionId/answer/stream', async (req, res) => {
    const { client } = resolveInstallation(req);
    const { agent, answer } = readAnswerBody(req);
    const userToken = readUserToken(req, { required: true });

    try {
      await relayEventStream(res, logger, signal =>
        client.streamAnswer(
          readSessionId(req),
          agent,
          answer,
          { userToken },
          signal,
        ),
      );
    } catch (error) {
      if (!isTurnPendingError(error)) {
        throw error;
      }
      res.status(202).json({ status: 'pending' });
    }
  });

  // The one served-model call the browser cannot make itself: a try of a
  // served model against the installation's models Gateway (tryRouter.ts).
  // Everything else about models goes through muster as the person.
  router.use(createTryRouter({ config }));

  // The agents' avatars, fetched from each installation's avatars host and
  // served same-origin (avatarRouter.ts), so the page's Content-Security-Policy
  // names no installation. Cookie-authenticated: see plugin.ts.
  router.use(
    createAvatarRouter({ config, logger, lifecycle: options.lifecycle }),
  );

  // Last, so that every kagent route above hands it its failures: a degraded
  // kagent is answered here and logged once, not reported again by
  // `MiddlewareFactory.error()` (kagentErrorHandler.ts).
  router.use(kagentErrorHandler(logger));

  return router;
}
