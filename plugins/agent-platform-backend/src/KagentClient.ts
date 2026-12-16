import { LoggerService } from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';
import { ConflictError, InputError, NotFoundError } from '@backstage/errors';
import {
  create,
  toJson,
  type DescMethod,
  type JsonObject,
} from '@bufbuild/protobuf';
import { MESSAGE_TEXT_MAX_LENGTH } from '@giantswarm/backstage-plugin-agent-platform-common';
import { readInstallationAgentPlatform } from '@giantswarm/backstage-plugin-gs-node';
import type { MessageImagePart } from './messageImages';
import {
  Code,
  ConnectError,
  createClient,
  type Client,
  type Transport,
} from '@connectrpc/connect';
import {
  A2AService,
  ListTasksResponseSchema,
  Role,
  SendMessageRequestSchema,
  SendMessageResponseSchema,
  StreamResponseSchema,
  TaskSchema,
  type Part,
  type StreamResponse,
  type Task,
} from './kagent/gen/a2a_pb';
import {
  CreateSessionShareResponseSchema,
  DeleteSessionResponseSchema,
  GetSessionResponseSchema,
  ListSessionSharesResponseSchema,
  ListSessionsResponseSchema,
  RevokeSessionShareResponseSchema,
  SessionService,
  SessionSharePermission,
  UpdateSessionNameResponseSchema,
  type Session,
  type SessionShare,
} from './kagent/gen/kagent/api/v1/sessions_pb';
import { SystemService } from './kagent/gen/kagent/api/v1/system_pb';
import { AgentService } from './kagent/gen/kagent/api/v1/agents_pb';
import {
  ErrorContext,
  httpStatusOf,
  isTransportFailure,
  isSocketFailure,
  isTurnActive,
  isUnsupportedOperation,
  isUpstreamError,
  mapConnectError,
  boundedMessage,
  readSendNotAccepted,
  rpcName,
  sendNotAcceptedError,
  turnPendingError,
} from './kagent/errors';
import {
  A2A_EXTENSIONS_HEADER,
  buildHitlResponse,
  HITL_EXTENSION_URI,
  readHitlRequest,
  type HitlAnswer,
} from './kagent/hitl';
import { A2A_PROTOCOL_VERSION, A2A_VERSION_HEADER } from './kagent/protocol';
import {
  createKagentTransport,
  deriveKagentApiBaseUrl,
  isAbsoluteHttpUrl,
  type KagentInstallationConfig,
} from './kagent/transport';

export {
  isTransportFailure,
  isTurnPendingError,
  TURN_PENDING_ERROR_NAME,
} from './kagent/errors';
export {
  deriveKagentApiBaseUrl,
  type KagentInstallationConfig,
} from './kagent/transport';

/**
 * Header the agent-platform frontend uses to forward the user's
 * per-installation Dex OIDC ID token, which this proxy sets as
 * `authorization: Bearer` toward kagent.
 *
 * Mirrors muster's `backstage-muster-authorization`: kept off `Authorization`
 * because that header carries the Backstage identity on the inbound leg.
 *
 * Must match KAGENT_AUTH_HEADER in plugins/agent-platform.
 */
export const KAGENT_AUTH_HEADER = 'backstage-kagent-authorization';

/** Default per-request timeout toward a kagent controller. */
export const DEFAULT_KAGENT_TIMEOUT_MS = 10_000;

/**
 * How long to await a unary turn or a streaming send's first event, including
 * runtime startup or restore. This bounds the response wait, not the turn.
 * A message recorded in the task history can be followed through the poll
 * after its transport fails. The budget must stay below the front proxy's
 * request timeout so the backend can answer before that proxy does.
 */
export const DEFAULT_KAGENT_TURN_TIMEOUT_MS = 30_000;

/**
 * Longest session name this proxy will store.
 *
 * The controller caps a Session name at 200 characters
 * (`CreateSessionRequest.name` / `UpdateSessionNameRequest.name`,
 * `max_len: 200`) and refuses control characters and surrounding whitespace.
 * Enforced here as well as in the dialog, because a client-side `maxLength` is a
 * nicety and not a guard. Reads stay unbounded: a longer name set by kagent's own
 * UI must still render.
 *
 * Must match SESSION_NAME_MAX_LENGTH in plugins/agent-platform.
 */
export const SESSION_NAME_MAX_LENGTH = 200;

/**
 * Longest message this proxy will forward to an agent: the one bound the
 * frontend's composers and hand-offs stop before too, shared through
 * agent-platform-common. The router raises its JSON body limit to keep this
 * the bound a caller actually meets, rather than the body parser's.
 */
export { MESSAGE_TEXT_MAX_LENGTH };

/**
 * Longest lifetime this proxy will request for a session share, in seconds.
 *
 * Ours, not the controller's: the `CreateSessionShareRequest.ttl` field is an
 * unbounded Duration, and the controller may cap it with its own maximum share
 * lifetime. A year is far beyond any TTL the dialog offers; the bound exists so
 * a hand-made request cannot ask for a share that effectively never expires
 * while claiming a TTL.
 */
export const SESSION_SHARE_MAX_TTL_SECONDS = 365 * 24 * 60 * 60;

/**
 * How a share grants access, as the routes take it. Maps onto the controller's
 * `SessionSharePermission`: read-only is A2A get/list/subscribe, read-write
 * adds send and cancel.
 */
export type SessionSharePermissionInput = 'read-only' | 'read-write';

/** An Agent as the A2A gateway routes by: the `tenant` of every A2A request. */
export type AgentRef = { namespace: string; name: string };

/** The `tenant` the A2A gateway resolves an Agent from: `<namespace>/<name>`. */
export function agentTenant(agent: AgentRef): string {
  return `${agent.namespace}/${agent.name}`;
}

/** Sessions whose Agent this client has learned, so a task read need not re-read the Session. */
const MAX_REMEMBERED_AGENTS = 1_000;

/**
 * Page size for the paged listings. The controller caps `ListTasks` at 100 and
 * `ListSessions` at 100; both are walked to the end below, so this only
 * sets how many round trips a long list costs.
 */
const PAGE_SIZE = 100;

/**
 * How many pages a listing is followed for before it is cut. A thousand turns
 * or two thousand sessions is far beyond any conversation or account this
 * plugin renders; the bound exists so a misbehaving `next_page_token` cannot
 * loop forever.
 */
const MAX_TASK_PAGES = 10;

/**
 * The most `ListTasks` calls one read makes, retries at a smaller page
 * included. A conversation whose pages had to shrink is read as far as this
 * goes rather than in hundreds of calls that would outlast the poll.
 */
const MAX_TASK_REQUESTS = 100;
/**
 * How many `ListSessions` pages a listing follows. A listing cut here says so
 * (`truncated: true`), so a caller never takes it for every session there is.
 */
const MAX_SESSION_PAGES = 20;
// A session has a handful of shares at most; the bound only guards the loop.
const MAX_SHARE_PAGES = 5;
/** Pages of {@link PAGE_SIZE} Agents read for their namespaces; the rest are not walked. */
const MAX_AGENT_PAGES = 20;

/**
 * The header a request id travels in toward the controller route, and back to
 * the browser: the id a failed read is logged with, so it can be matched with
 * the gateway's and the controller's logs.
 */
export const REQUEST_ID_HEADER = 'x-request-id';

const SSE_CONTENT_TYPE = 'text/event-stream; charset=utf-8';

/** One SSE event carrying `payload` as its JSON `data:`. */
function sseFrame(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

/**
 * The in-band `{error}` frame a relayed stream ends with, or a subscription
 * that could not open answers: the gRPC code and the controller's words.
 */
function errorFrame(error: ConnectError) {
  return { error: { code: Code[error.code], message: error.rawMessage } };
}

/** An A2A server stream opened as far as its first event. */
type OpenedStream = {
  iterator: AsyncIterator<StreamResponse>;
  first: IteratorResult<StreamResponse>;
};

/** The A2A context (the session) one stream event names, when it names one. */
function streamContextId(event: StreamResponse): string | undefined {
  const { payload } = event;
  switch (payload.case) {
    case 'task':
    case 'statusUpdate':
    case 'artifactUpdate':
    case 'message':
      return payload.value.contextId || undefined;
    default:
      return undefined;
  }
}

/**
 * The codes on which a task subscription that failed to open is a decision no
 * retry changes: the person may not read the task, it does not exist (or is
 * somebody else's), the request is malformed, the controller predates the
 * call or refuses it for the task's state. Everything else — unavailable,
 * timed out, cancelled, internal — is what a rollout looks like.
 */
const SUBSCRIBE_DECISION_CODES = new Set<Code>([
  Code.Unauthenticated,
  Code.PermissionDenied,
  Code.NotFound,
  Code.InvalidArgument,
  Code.Unimplemented,
  Code.FailedPrecondition,
]);

/**
 * How long a session delete waits, between attempts, for the session's last
 * turn to settle.
 *
 * Right after a turn ends the controller still runs the turn's runtime cleanup
 * and refuses to begin the delete (`FailedPrecondition`, "not yet settled");
 * a moment later the same delete goes through. The person pressed Delete once,
 * so the backend retries that one refusal with a doubling backoff. The waits
 * add up to about 16 s, which keeps the attempts and their own request
 * timeouts inside the front door's 60 s. Each wait is logged at `info`; a
 * session still unsettled after them answers the 409 with kagent's reason.
 */
export const DELETE_SETTLE_RETRY_DELAYS_MS: readonly number[] = [
  250, 500, 1_000, 2_000, 4_000, 4_000, 4_000,
];

/** Whether a `FailedPrecondition` reason is the controller waiting for a turn to settle. */
function isNotYetSettledReason(reason: string): boolean {
  return reason.includes('not yet settled');
}

/** The controller's refusal to begin a Session operation while a turn settles. */
function isNotYetSettled(error: unknown): boolean {
  const connectError = ConnectError.from(error);
  return (
    connectError.code === Code.FailedPrecondition &&
    isNotYetSettledReason(connectError.rawMessage)
  );
}

/** Who a call is made as. */
export interface KagentRequestOptions {
  /**
   * The user's Dex ID token, forwarded as `authorization: Bearer` toward the
   * controller route. Optional because `GetCurrentUser` is useful even when no
   * token could be minted — it then reports what the route makes of a missing
   * one; everything touching a Session requires one.
   */
  userToken?: string;
  /**
   * Sent as {@link REQUEST_ID_HEADER} and logged with a failure. Only the
   * session list carries one so far: its failures are what the Sessions page
   * reports as an installation it could not read.
   */
  requestId?: string;
}

/** What one `ListTasks` read asks the controller to shape each task like. */
export interface ListSessionTasksOptions {
  /**
   * The session-state summary reads many of these in one pass and gives each a
   * shorter leash than the client default, so one hung connection cannot spend
   * the whole pass's budget.
   */
  timeoutMs?: number;
  /**
   * How many history entries per task. Absent means all of them; `0` means none
   * — right for a caller that only reads `status`.
   */
  historyLength?: number;
  /**
   * Whether to include each task's artifacts — the agent's output on this line.
   * Defaults to true; the state summary turns it off.
   */
  includeArtifacts?: boolean;
}

/**
 * Resolve the installations this proxy can target, keyed by name.
 *
 * The explicit kagent allowlist controls membership when present. Otherwise
 * fleet entries are eligible unless kagent is disabled for them.
 * Installations that resolve to no URL are logged once at init and omitted.
 */
export function readKagentInstallationsFromConfig(
  config: Config,
  logger: LoggerService,
): Map<string, KagentInstallationConfig> {
  const result = new Map<string, KagentInstallationConfig>();

  const gsInstallations = config.getOptionalConfig('gs.installations');
  const overrides = config.getOptionalConfig(
    'agentPlatform.kagent.installations',
  );
  const names = overrides?.keys() ?? gsInstallations?.keys() ?? [];

  for (const name of names) {
    const platform = readInstallationAgentPlatform(gsInstallations, name);
    if (!overrides && platform.kagentEnabled === false) {
      continue;
    }
    const explicitUrl = overrides?.getOptionalString(`${name}.apiBaseUrl`);
    const apiBaseUrl =
      explicitUrl ??
      platform.agentgatewayOrigin ??
      deriveKagentApiBaseUrl(
        gsInstallations?.getOptionalString(`${name}.baseDomain`),
      );

    if (!apiBaseUrl) {
      logger.info(
        `Skipping kagent proxy for installation '${name}': no apiBaseUrl configured and no baseDomain to derive one from.`,
      );
      continue;
    }

    // Reject a non-absolute URL here rather than letting it fail per request:
    // an operator omitting the scheme would otherwise surface as an opaque
    // transport failure on every call instead of one clear message at startup.
    if (!isAbsoluteHttpUrl(apiBaseUrl)) {
      logger.warn(
        `Skipping kagent proxy for installation '${name}': apiBaseUrl must be an absolute http(s) URL.`,
        { apiBaseUrl },
      );
      continue;
    }

    result.set(name, {
      name,
      apiBaseUrl: apiBaseUrl.replace(/\/+$/, ''),
    });
  }

  return result;
}

/** A `Part` as `create(SendMessageRequestSchema, …)` accepts it. */
type PartInit = Pick<Part, 'content'> &
  Partial<Pick<Part, 'mediaType' | 'filename'>>;

/** A message the person typed: its text, and the images attached to it. */
export type OutboundUserMessage = {
  messageId: string;
  text: string;
  images?: readonly MessageImagePart[];
};

/**
 * The parts of a message the person typed: the text first, then each image as
 * a `raw` part with its type and name, which kagent's Go ADK runtime hands the
 * model as inline image data.
 */
function userMessageParts(message: OutboundUserMessage): PartInit[] {
  return [
    { content: { case: 'text', value: message.text } },
    ...(message.images ?? []).map(image => ({
      content: { case: 'raw' as const, value: image.bytes },
      mediaType: image.mediaType,
      ...(image.name ? { filename: image.name } : {}),
    })),
  ];
}

/** A message as {@link KagentClient.dispatch} sends it. */
type OutboundMessage = {
  messageId: string;
  parts: PartInit[];
  /** Set means "resume this task"; empty means "start a new one". */
  taskId?: string;
  extensions?: string[];
  metadata?: JsonObject;
};

/** Where an A2A call goes: the Agent (the gateway's `tenant`) and the session's A2A context. */
type Target = { tenant: string; contextId: string };

/**
 * Client for one installation's kagent API v2 controller, over native gRPC.
 *
 * Speaks the control plane (`SessionService`,
 * `SystemService`) and the A2A v1 service (`A2AService`), and answers with the
 * **proto3 JSON** of the controller's responses — `{sessions: […]}`,
 * `{tasks: […]}`, a `Task`, a `StreamResponse` per SSE frame. Nothing is
 * reshaped here: the split is the one it always was, backend = transport,
 * frontend = schema, and the schema tolerance for these shapes lives in
 * `agent-platform-common`.
 *
 * A "session" in the method names is the controller's Session record: one
 * conversation of one person with one Agent (plan decision D10). The A2A
 * gateway reads no session header: it resolves the Agent from the request's
 * `tenant` (`<namespace>/<name>`) and the session from `message.contextId`
 * (the session's A2A context, which the controller keeps equal to the session
 * id) or from the task named. A send with neither would start a new session,
 * so every A2A call here carries both. The Agent is the caller's when the
 * route has it, else read once off the Session and remembered.
 *
 * **Identity is the bearer and nothing else.** Every call carries
 * `authorization: Bearer <the person's Dex ID token>`; agentgateway validates
 * it on the controller route and derives the caller from its `email` claim,
 * dropping any inbound identity header. This client therefore never sends one
 * — a test asserts it — because a header the gateway would drop is at best dead
 * weight and, against a controller reached without the gateway, impersonation.
 */
export class KagentClient {
  private readonly transport: Transport;
  private sessions?: Client<typeof SessionService>;
  private a2a?: Client<typeof A2AService>;
  private system?: Client<typeof SystemService>;
  private agentsService?: Client<typeof AgentService>;
  /** The Agent of each session this client has seen, by session id. */
  private readonly agents = new Map<string, AgentRef>();
  /**
   * The `ListTasks` page size that fitted, for each session whose task list
   * did not fit pages of {@link PAGE_SIZE}: what its next read starts at,
   * instead of being refused again on every poll.
   */
  private readonly taskPageSizes = new Map<string, number>();

  constructor(
    private readonly installation: KagentInstallationConfig,
    private readonly logger: LoggerService,
    /** Overridable for tests (`createRouterTransport`); defaults to native gRPC toward `apiBaseUrl`. */
    transport?: Transport,
    private readonly timeoutMs: number = DEFAULT_KAGENT_TIMEOUT_MS,
    /** Budget for a unary turn or a stream's first event, including runtime startup. */
    private readonly turnTimeoutMs: number = DEFAULT_KAGENT_TURN_TIMEOUT_MS,
    /** Overridable for tests; see {@link DELETE_SETTLE_RETRY_DELAYS_MS}. */
    private readonly deleteRetryDelaysMs: readonly number[] = DELETE_SETTLE_RETRY_DELAYS_MS,
  ) {
    this.transport = transport ?? createKagentTransport(installation);
  }

  private get sessionService() {
    this.sessions ??= createClient(SessionService, this.transport);
    return this.sessions;
  }

  private get a2aService() {
    this.a2a ??= createClient(A2AService, this.transport);
    return this.a2a;
  }

  private get agentService() {
    this.agentsService ??= createClient(AgentService, this.transport);
    return this.agentsService;
  }

  private get systemService() {
    this.system ??= createClient(SystemService, this.transport);
    return this.system;
  }

  /**
   * `SessionService/ListSessions` — the caller's sessions, walked to the end
   * of the listing, as `{sessions: […]}`. A listing longer than
   * `MAX_SESSION_PAGES` pages is cut there and adds `truncated: true`: the
   * sessions it leaves out still exist.
   *
   * **For the caller only, never `all_creators`.** The controller scopes the
   * list to the identity agentgateway derived from the bearer. The one
   * cross-user read is {@link listSessionAgents}, which returns no more than
   * each session's id and Agent.
   *
   * `agent` narrows the listing to one agent's sessions server-side — what an
   * agent page's "Recent sessions" asks.
   */
  async listSessions(
    options: KagentRequestOptions,
    filter: { agent?: { namespace: string; name: string } } = {},
  ): Promise<unknown> {
    const context: ErrorContext = {
      call: rpcName(SessionService.method.listSessions),
      endpoint: 'session list',
      missingResource: `The kagent API for installation '${this.installation.name}' has no Sessions for this agent.`,
    };
    const sessions: Session[] = [];
    let pageToken = '';
    for (let page = 0; page < MAX_SESSION_PAGES; page += 1) {
      // A per-iteration copy: the RPC closure must not capture the variable
      // the loop rewrites.
      const token = pageToken;
      const response = await this.call(
        () =>
          this.sessionService.listSessions(
            {
              page: { limit: PAGE_SIZE, pageToken: token },
              ...(filter.agent && { agent: filter.agent }),
            },
            this.callOptions(options),
          ),
        context,
        options,
        true,
      );
      sessions.push(...response.sessions);
      for (const session of response.sessions) {
        this.remember(session);
      }
      pageToken = response.page?.nextPageToken ?? '';
      if (!pageToken) {
        break;
      }
    }
    const listing = toJson(
      ListSessionsResponseSchema,
      create(ListSessionsResponseSchema, { sessions }),
    ) as Record<string, unknown>;
    return pageToken ? { ...listing, truncated: true } : listing;
  }

  /**
   * Which Agent each session on the installation runs, everyone's included:
   * `SessionService/ListSessions` with `all_creators`, which the controller
   * allows only to a caller its authorizer grants `get` on the
   * `SessionAllCreators` pseudo-resource. Only each session's id and Agent
   * leave this method, never a title, an owner or a state: Blocked outgoing
   * connections names the agent of a session the gateway refused, and the
   * session by its id.
   *
   * A refusal is an answer, not a failure: `{available: false}`, so the page
   * counts those sessions instead.
   */
  async listSessionAgents(options: KagentRequestOptions): Promise<{
    available: boolean;
    sessions: { id: string; agent: AgentRef }[];
    truncated?: boolean;
  }> {
    const context: ErrorContext = {
      call: rpcName(SessionService.method.listSessions),
      endpoint: 'session agents',
      missingResource: `The kagent API for installation '${this.installation.name}' has no sessions.`,
    };
    const sessions: { id: string; agent: AgentRef }[] = [];
    let pageToken = '';
    try {
      for (let page = 0; page < MAX_SESSION_PAGES; page += 1) {
        const token = pageToken;
        const response = await this.sessionService.listSessions(
          { allCreators: true, page: { limit: PAGE_SIZE, pageToken: token } },
          this.callOptions(options),
        );
        for (const session of response.sessions) {
          const agent = session.agent;
          if (session.id && agent?.namespace && agent.name) {
            sessions.push({
              id: session.id,
              agent: { namespace: agent.namespace, name: agent.name },
            });
          }
        }
        pageToken = response.page?.nextPageToken ?? '';
        if (!pageToken) {
          break;
        }
      }
    } catch (error) {
      const code = ConnectError.from(error).code;
      if (code === Code.PermissionDenied || code === Code.Unauthenticated) {
        return { available: false, sessions: [] };
      }
      throw this.mapError(error, context, options);
    }
    return pageToken
      ? { available: true, sessions, truncated: true }
      : { available: true, sessions };
  }

  /**
   * `SessionService/GetSession` — one session, as `{session}`.
   *
   * The controller scopes this by the caller, so a session belonging to
   * somebody else is indistinguishable from one that does not exist: both
   * answer `NotFound`. That is an expected outcome for a stale or shared deep
   * link, mapped to a 404 rather than a 5xx.
   */
  async getSession(
    sessionId: string,
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const response = await this.call(
      () =>
        this.sessionService.getSession(
          { sessionId },
          this.callOptions(options),
        ),
      {
        call: rpcName(SessionService.method.getSession),
        endpoint: 'session detail',
        // The id is left out on purpose: it is opaque and high-cardinality, and
        // the user already has it in the URL they followed.
        missingResource: `That session does not exist on installation '${this.installation.name}'. It may have been deleted, or it may belong to another user.`,
        invalidArgument: () =>
          new InputError('The session id is not a Session id.'),
      },
      options,
    );
    this.remember(response.session);
    return toJson(GetSessionResponseSchema, response);
  }

  /**
   * The images the person's messages in a session already carry: the bytes
   * and the number of the image parts in the user messages of its tasks,
   * which every turn sends the model again. Read before a message with images
   * is sent, to hold the session to `SESSION_IMAGES_MAX_BYTES` and
   * `SESSION_IMAGES_MAX_COUNT`.
   */
  async readSessionImageUsage(
    sessionId: string,
    agent: AgentRef,
    options: KagentRequestOptions,
  ): Promise<{ bytes: number; count: number }> {
    const { tasks } = await this.readTasks(
      this.targetOf(sessionId, agent),
      options,
      { includeArtifacts: false },
    );
    const usage = { bytes: 0, count: 0 };
    for (const task of tasks) {
      for (const message of task.history) {
        if (message.role !== Role.USER) {
          continue;
        }
        for (const part of message.parts) {
          if (
            part.content.case === 'raw' &&
            part.mediaType.startsWith('image/')
          ) {
            usage.bytes += part.content.value.length;
            usage.count += 1;
          }
        }
      }
    }
    return usage;
  }

  /**
   * `A2AService/ListTasks` for one session — the conversation, its state and
   * per-message token usage — walked to the end, as `{tasks: […], totalSize}`.
   * A read cut by the page or request bound keeps the `nextPageToken` it did
   * not follow, so a caller that needs every task (a Session export) can tell.
   *
   * The call is addressed to the session's Agent (`tenant`) and filtered by
   * the session's A2A context, which the gateway scopes the listing to. Tasks
   * come back oldest first.
   */
  async listSessionTasks(
    sessionId: string,
    options: KagentRequestOptions,
    extra: ListSessionTasksOptions = {},
  ): Promise<unknown> {
    const { tasks, totalSize, nextPageToken } = await this.readTasks(
      await this.target(sessionId, options),
      options,
      extra,
    );
    return toJson(
      ListTasksResponseSchema,
      create(ListTasksResponseSchema, { tasks, totalSize, nextPageToken }),
    );
  }

  /** `A2AService/GetTask` for one turn of a session, as a `Task`. */
  async getTask(
    sessionId: string,
    taskId: string,
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const { tenant } = await this.target(sessionId, options);
    const task = await this.call(
      () =>
        this.a2aService.getTask(
          { tenant, id: taskId },
          {
            headers: this.turnHeaders(options),
            timeoutMs: this.timeoutMs,
          },
        ),
      {
        call: rpcName(A2AService.method.getTask),
        endpoint: 'task detail',
        missingResource: `That turn does not exist on installation '${this.installation.name}'.`,
      },
      options,
    );
    return toJson(TaskSchema, task);
  }

  /**
   * Send one message to a session's agent, as a turn of the conversation, and
   * wait for the turn — `A2AService/SendMessage` addressed to the Agent
   * (`tenant`) with the session's context on the message and the HITL
   * extension requested, answering the `SendMessageResponse` as JSON (`{task}`;
   * a bare `{message}` for an agent that answered without a task).
   *
   * The agent's namespace and name are the gateway's route: a message without
   * them, or without the session's context, would start a new session.
   *
   * **It answers with the finished task**, not an acknowledgement, and a failed
   * turn is still a success at the transport: `status.state` carries the
   * outcome. Waiting a turn out is usually impossible — see the gateway note on
   * {@link DEFAULT_KAGENT_TURN_TIMEOUT_MS} — so a lost connection is verified
   * against the session's tasks rather than reported as a failed message.
   */
  async sendMessage(
    sessionId: string,
    agent: AgentRef,
    message: OutboundUserMessage,
    options: KagentRequestOptions,
  ): Promise<unknown> {
    return this.dispatch(
      this.targetOf(sessionId, agent),
      {
        messageId: message.messageId,
        parts: userMessageParts(message),
      },
      options,
    );
  }

  /**
   * Send one message, **streaming** the turn's events as the agent produces
   * them.
   *
   * `A2AService/SendStreamingMessage` (server-streaming gRPC) addressed like
   * {@link sendMessage}, with the HITL extension requested on every turn — a confirmation that
   * arrives on this turn is then a typed request the answer panel can render.
   * Each `StreamResponse` is relayed as one SSE `data:` frame carrying its JSON
   * (`{task}`, `{message}`, `{statusUpdate}`, `{artifactUpdate}`), so the router
   * relays bytes and the frontend interprets. The returned {@link Response} has
   * been opened (its first event awaited under the turn timeout, including
   * runtime startup) so a rejection before the turn starts surfaces as an error
   * here rather than as an empty stream; the caller relays its body and owns
   * its lifetime through `signal`.
   *
   * A stream that dies mid-turn — a gateway's request timeout, an Envoy drain —
   * ends with one `{error}` frame and closes. The turn survives that as it
   * survives a cut `SendMessage`: losing this connection does not stop the
   * agent, and the conversation poll shows it finish.
   */
  async streamMessage(
    sessionId: string,
    agent: AgentRef,
    message: OutboundUserMessage,
    options: KagentRequestOptions,
    /**
     * Aborts the upstream stream — wired by the router to the client connection,
     * so a browser that goes away stops the relay without stopping the turn.
     */
    signal: AbortSignal,
  ): Promise<Response> {
    return this.openStream(
      this.targetOf(sessionId, agent),
      {
        messageId: message.messageId,
        parts: userMessageParts(message),
      },
      options,
      signal,
    );
  }

  /**
   * {@link answerConfirmation} over `SendStreamingMessage`: the same resume of
   * the same task, with the turn's events relayed as {@link streamMessage}
   * relays them.
   *
   * The streaming call is what the answer path should prefer. A unary
   * `SendMessage` is held open only until {@link DEFAULT_KAGENT_TURN_TIMEOUT_MS}
   * and then reported pending — and on the kagent API v2 line the caller's
   * deadline reached the runtime, so the turn set off by the answer was
   * cancelled at 30 s and the task left `submitted` with nothing to poll for.
   * Over a stream the browser follows the turn's events as they happen, a cut
   * stream is visible as such, and no deadline of ours bounds the agent's work.
   */
  async streamAnswer(
    sessionId: string,
    agent: AgentRef,
    answer: HitlAnswer & {
      messageId: string;
      taskId: string;
      text?: string;
    },
    options: KagentRequestOptions,
    signal: AbortSignal,
  ): Promise<Response> {
    const target = this.targetOf(sessionId, agent);
    const message = await this.buildAnswerMessage(target, answer, options);
    return this.openStream(target, message, options, signal);
  }

  /**
   * Open a `SendStreamingMessage` for one outbound message and answer it as an
   * SSE {@link Response} — the shared half of {@link streamMessage} and
   * {@link streamAnswer}, so the two cannot drift in how a turn's stream is
   * opened, bounded and ended.
   */
  private async openStream(
    target: Target,
    message: OutboundMessage,
    options: KagentRequestOptions,
    signal: AbortSignal,
  ): Promise<Response> {
    const request = this.buildRequest(target, message);
    let opened: OpenedStream;
    try {
      opened = await this.openFirst(
        this.a2aService.sendStreamingMessage(request, {
          headers: this.turnHeaders(options),
          signal,
        }),
        signal,
        this.turnTimeoutMs,
      );
    } catch (error) {
      if (signal.aborted) {
        // The caller hung up before kagent answered. Nothing to report to
        // anyone — rethrown for the router to swallow as a closed connection.
        throw error;
      }
      const failure = this.mapError(
        error,
        this.sendContext(A2AService.method.sendStreamingMessage),
        options,
      );
      await this.verifySendFailure(failure, target, message.messageId, options);
      throw failure;
    }

    return this.relayAsSse(opened, signal);
  }

  /**
   * Follow a turn already running, **resubscribing** to its task: what the
   * page asks for when the stream of the turn ended before the turn did — a
   * controller rollout cuts every stream in flight, while the turn itself runs
   * on.
   *
   * `A2AService/SubscribeToTask`, addressed and authorized like the stream it
   * stands in for: to the session's Agent (`tenant`), as the person (their
   * token, with HITL requested so a question the turn reaches arrives typed).
   * The Agent the caller names is used for this call only and never
   * remembered as the session's: unlike a send, a subscription carries no
   * context the gateway checks, so the caller's word for it proves nothing.
   * What does is the task itself: a first event whose context is another
   * session's is refused as a turn this session does not have.
   * The controller answers the task's current snapshot first and the turn's
   * events from then on, relayed exactly as {@link streamMessage} relays them;
   * a task already over yields its final event.
   *
   * **The subscription failing to open is answered in-band, not thrown**,
   * whenever a retry could succeed — the controller unavailable, slow or gone
   * mid-rollout: one `{error}` frame, the same frame a stream that dies
   * mid-turn ends with. The page retries that with a short backoff and then
   * falls back to the poll, so it is an expected, handled outcome, and as a
   * 5xx it would reach Sentry once per running turn per rollout. A **decision**
   * — the person may not read the task, it does not exist, the controller
   * predates the call — is thrown and mapped as on every other route, because
   * no retry changes it.
   */
  async subscribeToTask(
    sessionId: string,
    agent: AgentRef,
    taskId: string,
    options: KagentRequestOptions,
    signal: AbortSignal,
  ): Promise<Response> {
    const missingResource = `That turn does not exist in this session on installation '${this.installation.name}'.`;
    let opened: OpenedStream;
    try {
      opened = await this.openFirst(
        this.a2aService.subscribeToTask(
          { tenant: agentTenant(agent), id: taskId },
          { headers: this.turnHeaders(options), signal },
        ),
        signal,
      );
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
      const connectError = ConnectError.from(error);
      const isDecision =
        (SUBSCRIBE_DECISION_CODES.has(connectError.code) ||
          isUnsupportedOperation(connectError.rawMessage)) &&
        !isSocketFailure(connectError);
      if (isDecision) {
        throw this.mapError(
          error,
          {
            call: rpcName(A2AService.method.subscribeToTask),
            endpoint: 'task subscription',
            missingResource,
            invalidArgument: reason =>
              new InputError(
                `kagent on installation '${this.installation.name}' did not accept the subscription: ${reason}`,
              ),
            // A task already over: there is nothing left to follow.
            unsupportedOperation: reason =>
              new ConflictError(
                `That turn on installation '${this.installation.name}' cannot be followed any more: ${reason}`,
              ),
          },
          options,
        );
      }
      // `info`, not `warn`: the page retries and then follows the poll.
      this.logger.info(
        'A kagent task subscription could not be opened; the client retries or falls back to polling',
        {
          installation: this.installation.name,
          code: Code[connectError.code],
        },
      );
      return new Response(sseFrame(errorFrame(connectError)), {
        status: 200,
        headers: { 'content-type': SSE_CONTENT_TYPE },
      });
    }

    const contextId = opened.first.done
      ? undefined
      : streamContextId(opened.first.value);
    if (contextId && contextId !== sessionId) {
      void opened.iterator.return?.(undefined);
      throw new NotFoundError(missingResource);
    }
    return this.relayAsSse(opened, signal);
  }

  /**
   * Open an A2A server stream as far as its first event, awaited under the
   * caller's startup budget. Rejects as the stream does; each caller reads
   * the failure its own way.
   */
  private async openFirst(
    stream: AsyncIterable<StreamResponse>,
    signal: AbortSignal,
    timeoutMs = this.timeoutMs,
  ): Promise<OpenedStream> {
    const iterator = stream[Symbol.asyncIterator]();
    const first = await this.withTimeout(iterator.next(), timeoutMs, signal);
    return { iterator, first };
  }

  /**
   * Relay an opened A2A stream as an SSE {@link Response}: each
   * `StreamResponse` as one `data:` frame of its JSON, and a stream that dies
   * mid-turn ended with one `{error}` frame. Shared by every streamed call, so
   * a turn's stream reads the same whatever opened it.
   */
  private relayAsSse(
    { iterator: stream, first }: OpenedStream,
    signal: AbortSignal,
  ): Response {
    const logger = this.logger;
    const installationName = this.installation.name;
    const encoder = new TextEncoder();

    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          let next = first;
          while (!next.done) {
            controller.enqueue(
              encoder.encode(
                sseFrame(toJson(StreamResponseSchema, next.value)),
              ),
            );
            next = await stream.next();
          }
        } catch (error) {
          // The stream died mid-turn (a gateway's request timeout, an Envoy
          // drain, a controller rollout, a runtime failure the gateway reports
          // in-band). One error frame says so; the turn keeps running
          // regardless, and an unterminated stream is the frontend's cue to
          // resubscribe, then to fall back to the poll.
          const connectError = ConnectError.from(error);
          logger.debug(
            `A kagent event stream for installation '${installationName}' ended before the turn did`,
            { code: Code[connectError.code], error: connectError.rawMessage },
          );
          if (!signal.aborted) {
            controller.enqueue(
              encoder.encode(sseFrame(errorFrame(connectError))),
            );
          }
        } finally {
          controller.close();
        }
      },
      cancel() {
        void stream.return?.(undefined);
      },
    });

    return new Response(body, {
      status: 200,
      headers: { 'content-type': SSE_CONTENT_TYPE },
    });
  }

  /**
   * Answer the confirmation or question an agent is suspended on, resuming **the
   * same task**.
   *
   * A pending confirmation is not answerable with a plain message: a reply with
   * no `task_id` starts a new task and strands the suspended one. Naming the task
   * is what turns the reply into a resume. The decision travels as the HITL
   * extension's typed response in the message's metadata — built from **the
   * request the controller recorded** on the task (`GetTask`), never from
   * anything the browser claims about it, because the controller validates a
   * reply strictly (every requested tool decided exactly once, every question
   * answered, the correlation id echoed). The browser only says approve/reject
   * and the answers in the order asked; see `kagent/hitl.ts`.
   *
   * A text part carries the user's own words for the transcript — or, when
   * none were given, a plain rendering of the decision, so the message is never
   * empty.
   */
  async answerConfirmation(
    sessionId: string,
    agent: AgentRef,
    answer: HitlAnswer & {
      messageId: string;
      taskId: string;
      /** What to show in the transcript as the user's words. */
      text?: string;
    },
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const target = this.targetOf(sessionId, agent);
    const message = await this.buildAnswerMessage(target, answer, options);
    return this.dispatch(target, message, options);
  }

  /**
   * The message that answers a confirmation: the typed HITL response built from
   * the request the controller recorded on the task, addressed to that task.
   * Shared by the unary and the streaming answer so both resume the same task
   * with the same payload.
   */
  private async buildAnswerMessage(
    target: Target,
    answer: HitlAnswer & {
      messageId: string;
      taskId: string;
      text?: string;
    },
    options: KagentRequestOptions,
  ): Promise<OutboundMessage> {
    const task = await this.call(
      () =>
        this.a2aService.getTask(
          { tenant: target.tenant, id: answer.taskId, historyLength: 0 },
          {
            headers: this.turnHeaders(options),
            timeoutMs: this.timeoutMs,
          },
        ),
      {
        call: rpcName(A2AService.method.getTask),
        endpoint: 'task detail',
        missingResource: `The turn this answer belongs to does not exist on installation '${this.installation.name}'.`,
      },
      options,
    );
    const request = readHitlRequest(task);
    if (!request) {
      throw new ConflictError(
        `The agent on installation '${this.installation.name}' is not waiting for a decision on this turn; it may already have been answered.`,
      );
    }
    if (answer.askedIn && task.status?.message?.messageId !== answer.askedIn) {
      throw new ConflictError(
        `The agent on installation '${this.installation.name}' is waiting on another decision now; the one this answers was already answered.`,
      );
    }
    const payload = buildHitlResponse(request, answer);

    return {
      messageId: answer.messageId,
      parts: [
        {
          content: {
            case: 'text',
            value: answer.text ?? renderDecision(answer),
          },
        },
      ],
      taskId: answer.taskId,
      extensions: [HITL_EXTENSION_URI],
      metadata: { [HITL_EXTENSION_URI]: payload },
    };
  }

  /**
   * `A2AService/CancelTask` — stop the turn server-side. The gateway cancels
   * the run at the harness and, when the runtime cannot, quiesces the actor and
   * records the task canceled itself; either way the returned `Task` carries
   * the terminal state. Canceling a turn that already ended answers the task as
   * it is — not an error, and nothing to undo.
   */
  async cancelTask(
    sessionId: string,
    taskId: string,
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const { tenant } = await this.target(sessionId, options);
    const task = await this.call(
      () =>
        this.a2aService.cancelTask(
          { tenant, id: taskId },
          {
            headers: this.turnHeaders(options),
            // Cancelling waits for the ingester to drain and the actor to
            // quiesce; give it the turn's budget rather than a read's.
            timeoutMs: this.turnTimeoutMs,
          },
        ),
      {
        call: rpcName(A2AService.method.cancelTask),
        endpoint: 'task cancel',
        missingResource: `That turn does not exist on installation '${this.installation.name}'.`,
        invalidArgument: reason =>
          new InputError(
            `kagent on installation '${this.installation.name}' did not accept the cancel: ${reason}`,
          ),
      },
      options,
    );
    return toJson(TaskSchema, task);
  }

  /**
   * `SessionService/DeleteSession` — scoped to the caller, like the reads. The
   * controller answers the session as it moves to `DELETING`, passed through
   * as `{session}`. A refusal because the last turn has not yet settled is
   * retried; see {@link DELETE_SETTLE_RETRY_DELAYS_MS}.
   */
  async deleteSession(
    sessionId: string,
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const response = await this.call(
      async () => {
        for (let attempt = 0; ; attempt += 1) {
          try {
            return await this.sessionService.deleteSession(
              { sessionId },
              this.callOptions(options),
            );
          } catch (error) {
            const delayMs = this.deleteRetryDelaysMs[attempt];
            if (delayMs === undefined || !isNotYetSettled(error)) {
              throw error;
            }
            // `info`: an expected refusal the retry recovers from, not a fault.
            this.logger.info(
              'kagent session delete waits for the last turn to settle',
              {
                installation: this.installation.name,
                attempt: attempt + 1,
                delayMs,
                requestId: options.requestId,
              },
            );
            await new Promise(resolve => setTimeout(resolve, delayMs));
          }
        }
      },
      {
        call: rpcName(SessionService.method.deleteSession),
        endpoint: 'session delete',
        missingResource: `That session does not exist on installation '${this.installation.name}'.`,
        invalidArgument: () =>
          new InputError('The session id is not a Session id.'),
        failedPrecondition: reason =>
          new ConflictError(
            isNotYetSettledReason(reason)
              ? `The session on installation '${this.installation.name}' is still settling its last turn; try deleting it again in a moment. (${reason})`
              : `The kagent API for installation '${this.installation.name}' reported a conflict: ${reason}`,
          ),
      },
      options,
    );
    return toJson(DeleteSessionResponseSchema, response);
  }

  /**
   * `SessionService/UpdateSessionName` — rename one session.
   *
   * The controller validates the name itself (200 characters, no control
   * characters, no leading or trailing whitespace); a rejected name is the
   * caller's mistake and answers 400.
   */
  async updateSessionName(
    sessionId: string,
    name: string,
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const response = await this.call(
      () =>
        this.sessionService.updateSessionName(
          { sessionId, name },
          this.callOptions(options),
        ),
      {
        call: rpcName(SessionService.method.updateSessionName),
        endpoint: 'session rename',
        missingResource: `That session does not exist on installation '${this.installation.name}'. It may have been deleted, or it may belong to another user.`,
        invalidArgument: reason =>
          new InputError(
            `kagent on installation '${this.installation.name}' rejected the session name: ${reason}`,
          ),
      },
      options,
    );
    return toJson(UpdateSessionNameResponseSchema, response);
  }

  /**
   * `SessionService/CreateSessionShare` — mint a share for one session.
   *
   * The answer carries the share's metadata and, **only on this answer**, the
   * token that grants the access: the controller stores a hash of it, so
   * nothing can read the token back later. Passed through as `{share, token}`
   * for the dialog to show exactly once.
   *
   * `ttlSeconds` becomes the share's lifetime, counted from its creation. Left
   * unset, the controller applies its own maximum share lifetime — or, where
   * none is configured, the share lasts until it is revoked or the session
   * deleted.
   *
   * The caller must own the session: the controller scopes the create exactly
   * as it scopes the reads, so sharing somebody else's session answers
   * `NotFound` like reading it would.
   */
  async createSessionShare(
    sessionId: string,
    share: { permission: SessionSharePermissionInput; ttlSeconds?: number },
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const response = await this.call(
      () =>
        this.sessionService.createSessionShare(
          {
            sessionId,
            permission:
              share.permission === 'read-write'
                ? SessionSharePermission.READ_WRITE
                : SessionSharePermission.READ_ONLY,
            ...(share.ttlSeconds !== undefined && {
              ttl: { seconds: BigInt(share.ttlSeconds) },
            }),
          },
          this.callOptions(options),
        ),
      {
        call: rpcName(SessionService.method.createSessionShare),
        endpoint: 'session share create',
        missingResource: `That session does not exist on installation '${this.installation.name}'. It may have been deleted, or it may belong to another user.`,
        invalidArgument: reason =>
          new InputError(
            `kagent on installation '${this.installation.name}' did not accept the share: ${reason}`,
          ),
        // kagent refuses to share a Session whose Agent's Harness runs code
        // from each turn (claude, codex, BYO), or whose Agent is gone, with a
        // reason written for the person: passed on as it is.
        failedPrecondition: reason => new ConflictError(reason),
      },
      options,
    );
    return toJson(CreateSessionShareResponseSchema, response);
  }

  /**
   * `SessionService/ListSessionShares` — the shares that exist for one
   * session, walked to the end of the listing, as `{shares: […]}`.
   *
   * No token is ever in here: the controller keeps only a hash, so a listed
   * share can be revoked but never re-copied.
   */
  async listSessionShares(
    sessionId: string,
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const context: ErrorContext = {
      call: rpcName(SessionService.method.listSessionShares),
      endpoint: 'session share list',
      missingResource: `That session does not exist on installation '${this.installation.name}'. It may have been deleted, or it may belong to another user.`,
      invalidArgument: () =>
        new InputError('The session id is not a Session id.'),
    };
    const shares: SessionShare[] = [];
    let pageToken = '';
    for (let page = 0; page < MAX_SHARE_PAGES; page += 1) {
      // A per-iteration copy: the RPC closure must not capture the variable
      // the loop rewrites.
      const token = pageToken;
      const response = await this.call(
        () =>
          this.sessionService.listSessionShares(
            { sessionId, page: { limit: PAGE_SIZE, pageToken: token } },
            this.callOptions(options),
          ),
        context,
        options,
      );
      shares.push(...response.shares);
      pageToken = response.page?.nextPageToken ?? '';
      if (!pageToken) {
        break;
      }
    }
    return toJson(
      ListSessionSharesResponseSchema,
      create(ListSessionSharesResponseSchema, { shares }),
    );
  }

  /**
   * `SessionService/RevokeSessionShare` — end one share now. The token stops
   * granting access as soon as the controller answers; the answer itself is
   * empty, passed through as `{}`.
   */
  async revokeSessionShare(
    shareId: string,
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const response = await this.call(
      () =>
        this.sessionService.revokeSessionShare(
          { shareId },
          this.callOptions(options),
        ),
      {
        call: rpcName(SessionService.method.revokeSessionShare),
        endpoint: 'session share revoke',
        missingResource: `That share does not exist on installation '${this.installation.name}'. It may already have been revoked.`,
        invalidArgument: () =>
          new InputError('The share id is not a share id.'),
      },
      options,
    );
    return toJson(RevokeSessionShareResponseSchema, response);
  }

  /**
   * `AgentService/ListAgents` with no namespace — the namespaces of the
   * Agents the caller may list, as `{namespaces: […]}`, sorted.
   *
   * With the controller's Kubernetes authorizer, a collection read answers
   * the Agents of the namespaces in which the caller may `list` them, so this
   * names the caller's tenants that hold an agent. The roster still reads the
   * Agents themselves through the Kubernetes API as the person: this only
   * tells it where to look when the person may not list Agents
   * cluster-wide. Only the namespaces leave the backend.
   */
  async listAgentNamespaces(
    options: KagentRequestOptions,
  ): Promise<{ namespaces: string[] }> {
    // Untraced: a refusal or a controller without the RPC is an answer the
    // roster expects and reads past; a traced call would log it at `info`.
    const context: ErrorContext = {
      call: rpcName(AgentService.method.listAgents),
      endpoint: 'agent list',
      missingResource: `The kagent API for installation '${this.installation.name}' has no agent list.`,
    };
    const namespaces = new Set<string>();
    let pageToken = '';
    for (let page = 0; page < MAX_AGENT_PAGES; page += 1) {
      // A per-iteration copy: the RPC closure must not capture the variable
      // the loop rewrites.
      const token = pageToken;
      const response = await this.call(
        () =>
          this.agentService.listAgents(
            { namespace: '', page: { limit: PAGE_SIZE, pageToken: token } },
            this.callOptions(options),
          ),
        context,
        options,
      );
      for (const agent of response.agents) {
        const namespace = agent.ref?.namespace;
        if (namespace) {
          namespaces.add(namespace);
        }
      }
      pageToken = response.page?.nextPageToken ?? '';
      if (!pageToken) {
        break;
      }
    }
    return { namespaces: [...namespaces].sort() };
  }

  /**
   * `SystemService/GetCurrentUser` — the claims the controller resolved for the
   * call, as a plain object: `{sub: <the email agentgateway set>}` on the line
   * as pinned, the token's full claims once the controller re-derives the
   * identity itself. Either way `sub` is the caller, which is what the
   * frontend's "is this list mine" probe keys on.
   */
  async getMe(options: KagentRequestOptions): Promise<unknown> {
    const response = await this.call(
      () => this.systemService.getCurrentUser({}, this.callOptions(options)),
      {
        call: rpcName(SystemService.method.getCurrentUser),
        endpoint: 'current user',
        missingResource: 'current user',
      },
      options,
    );
    return response.claims ?? {};
  }

  /**
   * Post one A2A message and report honestly on what became of it.
   *
   * Shared by {@link sendMessage} and {@link answerConfirmation} because the
   * hard part is identical for both and must not drift: a turn outliving its
   * transport.
   */
  private async dispatch(
    target: Target,
    message: OutboundMessage,
    options: KagentRequestOptions,
  ): Promise<unknown> {
    const request = this.buildRequest(target, message);

    let response;
    try {
      response = await this.call(
        () =>
          this.a2aService.sendMessage(request, {
            headers: this.turnHeaders(options),
            timeoutMs: this.turnTimeoutMs,
          }),
        this.sendContext(A2AService.method.sendMessage),
        options,
      );
    } catch (error) {
      await this.verifySendFailure(error, target, message.messageId, options);
      throw error;
    }

    return toJson(SendMessageResponseSchema, response);
  }

  private async verifySendFailure(
    error: unknown,
    target: Target,
    messageId: string,
    options: KagentRequestOptions,
  ): Promise<void> {
    if (!isUpstreamError(error) && !isTransportFailure(error)) {
      return;
    }
    if (!(await this.hasMessageLanded(target, messageId, options))) {
      return;
    }
    throw turnPendingError(
      `The message on installation '${this.installation.name}' was recorded; follow the session for its outcome.`,
    );
  }

  /**
   * The `SendMessageRequest` for one outbound message — the same request
   * whether it goes out unary or streaming: the Agent as `tenant`, the
   * session's context on the message.
   */
  private buildRequest(target: Target, message: OutboundMessage) {
    return create(SendMessageRequestSchema, {
      tenant: target.tenant,
      message: {
        messageId: message.messageId,
        contextId: target.contextId,
        role: Role.USER,
        parts: message.parts,
        // Set means "resume this task"; empty means "start a new one". Naming a
        // terminal task is rejected outright, so an ordinary message omits it.
        ...(message.taskId && { taskId: message.taskId }),
        ...(message.extensions && { extensions: message.extensions }),
        ...(message.metadata && { metadata: message.metadata }),
      },
    });
  }

  /**
   * How a send's failures read: the session is gone, or busy, or refused it.
   */
  private sendContext(rpc: DescMethod): ErrorContext {
    const busy = (reason: string) =>
      new ConflictError(
        `The agent on installation '${this.installation.name}' is still working on the previous message: ${reason}`,
      );
    return {
      call: rpcName(rpc),
      endpoint: 'agent messaging',
      missingResource: `That session does not exist on installation '${this.installation.name}'. It may have been deleted, or it may belong to another user.`,
      invalidArgument: reason =>
        new InputError(
          `The agent on installation '${this.installation.name}' did not accept the message: ${reason}`,
        ),
      // kagent refusing a send it did not take, because the session's runtime
      // cannot take it yet (resumed, its workspace still attaching), is no
      // turn in progress: a 503 the page sends again after kagent's delay.
      // One open turn per session: a second message during a turn is not a
      // queued reply but a competing one, and kagent refuses it with
      // KAGENT_TURN_ACTIVE. A 409 the composer already explains ("the agent
      // is working"). Every other refusal is a generic 409.
      failedPrecondition: (reason, error) => {
        const notAccepted = readSendNotAccepted(error);
        if (notAccepted) {
          return sendNotAcceptedError(
            `The agent on installation '${this.installation.name}' could not take the message yet; send it again once the session is available: ${reason}`,
            notAccepted.retryAfterMs,
          );
        }
        return isTurnActive(error)
          ? busy(reason)
          : new ConflictError(
              `The kagent API for installation '${this.installation.name}' reported a conflict: ${reason}`,
            );
      },
    };
  }

  /**
   * Whether a message we sent is in the session's tasks.
   *
   * Only asked after the send's transport failed, so there has been ample time
   * for the gateway to have written it — and a read failure here answers
   * "cannot tell", which keeps the original error rather than inventing a
   * second one.
   */
  private async hasMessageLanded(
    target: Target,
    messageId: string,
    options: KagentRequestOptions,
  ): Promise<boolean> {
    try {
      const { tasks } = await this.readTasks(target, options, {
        includeArtifacts: false,
      });
      return tasks.some(task =>
        task.history.some(entry => entry.messageId === messageId),
      );
    } catch (error) {
      this.logger.debug(
        `Could not confirm whether a message reached installation '${this.installation.name}'`,
        { error: String(error) },
      );
      return false;
    }
  }

  private async readTasks(
    target: Target,
    options: KagentRequestOptions,
    extra: ListSessionTasksOptions,
  ): Promise<{ tasks: Task[]; totalSize: number; nextPageToken: string }> {
    const context: ErrorContext = {
      call: rpcName(A2AService.method.listTasks),
      endpoint: 'task list',
      missingResource: `That session does not exist on installation '${this.installation.name}'. It may have been deleted, or it may belong to another user.`,
    };
    const tasks: Task[] = [];
    let totalSize = 0;
    let pageToken = '';
    // Halved when a page is too large to answer: the controller answers at
    // most 16 MiB at once, and a task carries the images of its message, up
    // to `MESSAGE_IMAGES_MAX_TOTAL_BYTES` each. A conversation of a handful
    // of turns with images fills a page of 100. Kept for the session's next
    // reads, so a poll is not refused before every answer.
    let pageSize = this.taskPageSizes.get(target.contextId) ?? PAGE_SIZE;
    let requests = 0;
    // The page bound, counted in tasks asked for so smaller pages read as far.
    for (
      let budget = MAX_TASK_PAGES * PAGE_SIZE;
      budget > 0 && requests < MAX_TASK_REQUESTS;
      budget -= pageSize
    ) {
      // Per-iteration copies, as in `listSessions`.
      const token = pageToken;
      const size = pageSize;
      const read = await this.call(
        () => this.listTasksPage(target, options, extra, token, size),
        context,
        options,
      );
      requests += read.requests;
      if (read.pageSize < pageSize) {
        pageSize = read.pageSize;
        this.rememberTaskPageSize(target.contextId, pageSize);
      }
      const { response } = read;
      tasks.push(...response.tasks);
      totalSize = response.totalSize;
      pageToken = response.nextPageToken;
      if (!pageToken) {
        break;
      }
    }
    // The token not followed, when a bound cut the read: the one sign of a
    // cut that does not depend on the controller filling `total_size`.
    return {
      tasks,
      totalSize: Math.max(totalSize, tasks.length),
      nextPageToken: pageToken,
    };
  }

  /**
   * One page of `ListTasks`, asked again at half the size for as long as the
   * controller answers that it is too large to send (`ResourceExhausted`), down
   * to a page of one. Answers the page and the size that fitted, which the
   * rest of the read keeps.
   */
  private async listTasksPage(
    target: Target,
    options: KagentRequestOptions,
    extra: ListSessionTasksOptions,
    pageToken: string,
    initialPageSize: number,
  ) {
    let pageSize = initialPageSize;
    for (let requests = 1; ; requests += 1) {
      try {
        const response = await this.a2aService.listTasks(
          {
            tenant: target.tenant,
            contextId: target.contextId,
            pageSize,
            pageToken,
            includeArtifacts: extra.includeArtifacts ?? true,
            ...(extra.historyLength !== undefined && {
              historyLength: extra.historyLength,
            }),
          },
          {
            headers: this.turnHeaders(options),
            timeoutMs: extra.timeoutMs ?? this.timeoutMs,
          },
        );
        return { response, pageSize, requests };
      } catch (error) {
        if (
          pageSize === 1 ||
          ConnectError.from(error).code !== Code.ResourceExhausted
        ) {
          throw error;
        }
        pageSize = Math.ceil(pageSize / 2);
      }
    }
  }

  /**
   * The metadata of a control-plane call: the bearer, and nothing else that
   * identifies anyone — see the class note.
   */
  private callOptions(options: KagentRequestOptions) {
    return {
      headers: bearerHeaders(options),
      timeoutMs: this.timeoutMs,
    };
  }

  /**
   * The metadata of an A2A call: the bearer, the A2A protocol version and the
   * HITL extension requested so a confirmation on this turn arrives typed. The
   * session is addressed in the request, not in metadata.
   */
  private turnHeaders(options: KagentRequestOptions): Record<string, string> {
    return {
      ...bearerHeaders(options),
      [A2A_VERSION_HEADER]: A2A_PROTOCOL_VERSION,
      [A2A_EXTENSIONS_HEADER]: HITL_EXTENSION_URI,
    };
  }

  /**
   * Where a call on `sessionId` goes when the caller names the Agent: the
   * session's A2A context is its id.
   *
   * **Why the session id is the right `contextId` (T62).** On the controller this
   * client targets, a Session's `context_id` is not a separate value that has to
   * be read back: the proto documents it as "Output only. A2A conversation ID,
   * equal to this session's ID", and the controller's own schema enforces it —
   * its `session` table carries `CHECK (context_id = id)` (seen on kagent
   * controller 1.5.0 in agentlab, where every stored session satisfies it). The
   * gateway resolves the session from `tenant` + `message.contextId` and refuses
   * a context id that names another session, so a mismatch fails loudly with an
   * error; it never opens or misroutes to a second context. klaus-gateway relies
   * on the same equality and refuses a created Session that breaks it.
   *
   * The recorded fixtures `sessions.kagent-a8353a0.json` /
   * `tasks.kagent-4a91c273.json` show `contextId != id`: those were recorded
   * (2026-09) on earlier controller builds that predate the equality, and are
   * kept for their shapes, not as a version this client supports. Should a future controller
   * decouple the two again, read `session.contextId` off the Session (as
   * agentlab's driver does) instead of reusing the id here and in
   * {@link target}.
   */
  private targetOf(sessionId: string, agent: AgentRef): Target {
    this.agents.set(sessionId, agent);
    return { tenant: agentTenant(agent), contextId: sessionId };
  }

  /**
   * Where a call on `sessionId` goes when the caller names no Agent: the one
   * remembered from a list or a read of the session, else read off
   * the Session now. The context is the session id, as in {@link targetOf} —
   * see there for why that is correct rather than a shortcut.
   */
  private async target(
    sessionId: string,
    options: KagentRequestOptions,
  ): Promise<Target> {
    const known = this.agents.get(sessionId);
    if (known) {
      return { tenant: agentTenant(known), contextId: sessionId };
    }
    const response = await this.call(
      () =>
        this.sessionService.getSession(
          { sessionId },
          this.callOptions(options),
        ),
      {
        call: rpcName(SessionService.method.getSession),
        endpoint: 'session detail',
        missingResource: `That session does not exist on installation '${this.installation.name}'. It may have been deleted, or it may belong to another user.`,
        invalidArgument: () =>
          new InputError('The session id is not a Session id.'),
      },
      options,
    );
    const agent = this.remember(response.session);
    if (!agent) {
      throw new ConflictError(
        `Session '${sessionId}' on installation '${this.installation.name}' names no Agent, so no call can be addressed to it.`,
      );
    }
    return { tenant: agentTenant(agent), contextId: sessionId };
  }

  /** Remember a session's Agent for the task reads that follow. */
  private rememberTaskPageSize(sessionId: string, pageSize: number): void {
    this.taskPageSizes.delete(sessionId);
    if (this.taskPageSizes.size >= MAX_REMEMBERED_AGENTS) {
      const oldest = this.taskPageSizes.keys().next().value;
      if (oldest !== undefined) {
        this.taskPageSizes.delete(oldest);
      }
    }
    this.taskPageSizes.set(sessionId, pageSize);
  }

  private remember(session: Session | undefined): AgentRef | undefined {
    const agent = session?.agent?.ref;
    if (!session?.id || !agent?.namespace || !agent.name) {
      return undefined;
    }
    if (this.agents.size >= MAX_REMEMBERED_AGENTS) {
      const oldest = this.agents.keys().next().value;
      if (oldest !== undefined) {
        this.agents.delete(oldest);
      }
    }
    this.agents.set(session.id, {
      namespace: agent.namespace,
      name: agent.name,
    });
    return this.agents.get(session.id);
  }

  /**
   * Run one RPC and translate its failure into the error the caller should
   * see. A traced call also logs the failures the browser gets as a 4xx: see
   * {@link logFailedCall}.
   */
  private async call<T>(
    rpc: () => Promise<T>,
    context: ErrorContext,
    options: KagentRequestOptions,
    traced = false,
  ): Promise<T> {
    try {
      return await rpc();
    } catch (error) {
      const mapped = this.mapError(error, context, options);
      if (traced) {
        this.logFailedCall(context.call, options.requestId, error, mapped);
      }
      throw mapped;
    }
  }

  /**
   * One line per failed traced call that the browser gets as a 4xx: the call,
   * the status, the controller's code and message, and the request id it was
   * sent with, so a failure the page names can be found afterwards.
   *
   * A 404 is kagent absent or the resource gone, the expected answer on most
   * installations, so it stays at `debug`; another 4xx (a refused token, a
   * conflict) is a decision the page reports, logged at `info`, which keeps it
   * out of Sentry (`docs/logging.md`). A 5xx is not logged here: the router
   * answers it and logs it once, as `kagentErrorHandler` does for every call,
   * traced or not.
   */
  private logFailedCall(
    call: string,
    requestId: string | undefined,
    error: unknown,
    mapped: Error,
  ) {
    const status = httpStatusOf(mapped);
    if (status >= 500) {
      return;
    }
    const connectError = ConnectError.from(error);
    const fields = {
      installation: this.installation.name,
      call,
      status,
      code: Code[connectError.code],
      requestId,
      error: boundedMessage(connectError.rawMessage || connectError.message),
    };
    const line = `kagent ${call} failed with status ${status}`;
    if (status === 404) {
      this.logger.debug(line, fields);
    } else {
      this.logger.info(line, fields);
    }
  }

  /**
   * The error the caller should see; an upstream failure carries the call and
   * the request id for the router's one log line (see `mapConnectError`).
   */
  private mapError(
    error: unknown,
    context: ErrorContext,
    options: KagentRequestOptions,
  ): Error {
    return mapConnectError(
      error,
      { ...context, requestId: options.requestId },
      this.installation.name,
      this.logger,
    );
  }

  private withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new ConnectError('first event timed out', Code.DeadlineExceeded),
        );
      }, timeoutMs);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new ConnectError('aborted', Code.Canceled));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        value => {
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
          resolve(value);
        },
        error => {
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
          reject(error);
        },
      );
    });
  }
}

/**
 * The transcript's rendering of a decision the user gave no words for: the
 * answers as given, else the verdict — so the reply message is never empty.
 */
function renderDecision(answer: HitlAnswer): string {
  if (answer.answers && answer.answers.length > 0) {
    return answer.answers.map(values => values.join(', ')).join('\n');
  }
  return answer.decision === 'approve' ? 'Approved.' : 'Rejected.';
}

/**
 * `authorization: Bearer <token>` when a token is known, else nothing. The one
 * place identity is put on the wire, so that "no identity header, ever" is a
 * property of one function rather than of every call site.
 */
function bearerHeaders(options: KagentRequestOptions): Record<string, string> {
  return {
    ...(options.userToken && { authorization: `Bearer ${options.userToken}` }),
    ...(options.requestId && { [REQUEST_ID_HEADER]: options.requestId }),
  };
}
