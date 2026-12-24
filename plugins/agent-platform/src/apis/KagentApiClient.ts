import {
  createApiRef,
  DiscoveryApi,
  FetchApi,
} from '@backstage/core-plugin-api';
import {
  KubernetesApi,
  KubernetesAuthProvidersApi,
} from '@backstage/plugin-kubernetes-react';
import {
  hasIdTokenLifetimeLeft,
  idTokenLifetimeLeft,
} from '@giantswarm/backstage-plugin-gs-react';
import { getInstallationOidcToken } from '../lib/installationOidcToken';
import { portalSessionError } from '@giantswarm/backstage-plugin-muster-react';
import {
  isKagentUnavailable,
  KAGENT_UNAVAILABLE_MESSAGE,
  type KagentRequestErrorFields,
} from '../lib/readFailure';
import {
  KagentInstallation,
  parseKagentInstallations,
} from '../lib/kagentInstallations';
import {
  A2aTaskWire,
  KagentSession,
  KagentSessionDetail,
  SessionListDrift,
  kagentMeWireSchema,
  normalizeSessionDetail,
  normalizeSessionList,
  normalizeSessionStates,
  normalizeSessionUsage,
  SessionStatesResponse,
  SessionUsageResponse,
  ModelCostResponse,
  normalizeTaskList,
} from '@giantswarm/backstage-plugin-agent-platform-common';
import { createSseDataDecoder, readStreamFrame } from '../lib/kagentStreamTurn';
import {
  ConfirmationAnswerRequest,
  KAGENT_AUTH_HEADER,
  KagentApi,
  KagentIdentity,
  OutboundMessage,
  RawSessionBodies,
  REQUEST_ID_HEADER,
  StreamEnd,
  KagentSessionAgents,
} from './types';

export const kagentApiRef = createApiRef<KagentApi>({
  id: 'plugin.agent-platform.kagent',
});

/**
 * The share of its lifetime a turn's token must still have when the turn is
 * sent: 25 of the 30 minutes of an installation's Dex ID token, the same share
 * of any other lifetime.
 *
 * The kagent runtime sends the turn's token on every MCP call of the turn and
 * cannot refresh it, so a turn runs only as long as that token lasts. The
 * session's cached token alone may have as little as 3 minutes left, when
 * Backstage refreshes it; a turn asks for one with this much left, which
 * refreshes the session first when needed. Reads keep the cached token.
 *
 * The cost: while a person keeps chatting, a turn refreshes the session at
 * most once per 5 minutes per installation (the token refreshed to is kept
 * until it drops below this share), each a refresh-token grant at Dex, or for
 * a broker-covered installation a main refresh and a token exchange, ahead of
 * that one send. A smaller share would make that rarer and cap the turns that
 * can finish; no turn length is known up front to size it by.
 */
export const TURN_TOKEN_MIN_LIFETIME_LEFT = 25 / 30;

/**
 * Say so when a turn goes out with a token that has less than
 * {@link TURN_TOKEN_MIN_LIFETIME_LEFT} of its lifetime left: the refresh before
 * it failed or came back no better, so a long turn may fail part-way with
 * `Unauthorized`. The turn is still sent, since the token is valid and most
 * turns are short.
 */
function checkTurnTokenLifetime(installation: string, token: string) {
  if (hasIdTokenLifetimeLeft(token, TURN_TOKEN_MIN_LIFETIME_LEFT)) {
    return;
  }
  const left = Math.round((idTokenLifetimeLeft(token) ?? 0) * 100);
  // eslint-disable-next-line no-console
  console.warn(
    `kagent turn on installation '${installation}' sent with a token that has ${left}% of its lifetime left; a turn that outlasts it fails part-way.`,
  );
}

/**
 * Drift already reported, keyed by installation + **endpoint** + drift *kind*.
 *
 * Keying on the kind rather than the formatted message matters in both
 * directions: `skipped-rows` messages embed a varying count, so a message key
 * would report the same problem repeatedly, while a bounded set of kinds keeps
 * this from growing without limit in a tab left open for days.
 *
 * The endpoint is in the key because three reads now share this set and all three
 * can emit `skipped-rows`. Without it, whichever fired first would permanently
 * silence the others for that installation — so a session list that dropped one
 * row would mute a task list that later dropped thirty, and the timeline would
 * render half a conversation with nothing logged anywhere.
 */
const reportedDrift = new Set<string>();

/**
 * An error the caller's failure path will surface.
 *
 * `UpstreamError` is deliberate: the sessions provider treats `NotFoundError` and
 * `ServiceUnavailableError` as "kagent isn't deployed here" and stays silent, so
 * a read that genuinely failed must not borrow either name.
 */
export const UPSTREAM_ERROR_NAME = 'UpstreamError';

function upstreamError(message: string): Error {
  const error = new Error(message);
  error.name = UPSTREAM_ERROR_NAME;
  return error;
}

export function isUpstreamError(error: unknown): boolean {
  return (error as Error | undefined)?.name === UPSTREAM_ERROR_NAME;
}

/**
 * What a failed response's body and headers say: the backend's message, and
 * the fields `describeReadFailure` turns into the page's words — the status,
 * the backend's failure reason and the request id it sent toward kagent.
 */
async function readRequestError(response: Response): Promise<{
  message?: string;
  name?: string;
  /** How long the backend asks to wait before a retry, when it said. */
  retryAfterMs?: number;
  fields: KagentRequestErrorFields;
}> {
  const errorData = await response.json().catch(() => ({}));
  const { message, reason, name, retryAfterMs } =
    (
      errorData as {
        error?: {
          message?: string;
          reason?: string;
          name?: unknown;
          retryAfterMs?: unknown;
        };
      }
    )?.error ?? {};
  return {
    message,
    name: typeof name === 'string' ? name : undefined,
    retryAfterMs: readRetryAfterMs(retryAfterMs, response),
    fields: {
      status: response.status,
      reason,
      requestId: response.headers.get(REQUEST_ID_HEADER) ?? undefined,
    },
  };
}

/**
 * The backend's message as the `cause` of an error that says something
 * friendlier, so the installation and the upstream detail survive for the
 * console and Sentry; nothing when the body carried none.
 */
function backendCause(message: string | undefined): { cause?: Error } {
  return message ? { cause: new Error(message) } : {};
}

export const SEND_NOT_ACCEPTED_MESSAGE =
  "The agent's workspace could not be restored in time, so the message did not start. It is back in the box: send it again in a moment.";

/** The same, for an answer to the agent's question or approval request. */
export const ANSWER_NOT_ACCEPTED_MESSAGE =
  "The agent's workspace could not be restored in time, so your answer did not reach the agent. Send it again in a moment.";

/** The same, for a request that is neither, such as a unary call. */
const NOT_ACCEPTED_MESSAGE =
  "The agent's workspace could not be restored in time, so the request did not start. Try again in a moment.";

/** How `relayStream`'s errors name the request they are about. */
type StreamWording = {
  /** What an in-band refusal refused. */
  what: string;
  /** What was under way when the connection failed. */
  request: string;
  /** The stream itself. */
  stream: string;
  /** What a `SendNotAcceptedError` says once its retries are spent. */
  notAccepted: string;
};

const SEND_WORDING: StreamWording = {
  what: 'the message',
  request: 'sending the message',
  stream: 'streaming send',
  notAccepted: SEND_NOT_ACCEPTED_MESSAGE,
};

// An answer's other failures read as a send's, as they always have.
const ANSWER_WORDING: StreamWording = {
  ...SEND_WORDING,
  notAccepted: ANSWER_NOT_ACCEPTED_MESSAGE,
};

const SUBSCRIBE_WORDING: StreamWording = {
  what: 'the subscription to the running turn',
  request: 'subscribing to the running turn',
  stream: 'subscription to the running turn',
  notAccepted: NOT_ACCEPTED_MESSAGE,
};

/**
 * A streaming send failed in a way that says nothing about whether the message
 * reached kagent: the connection died, a gateway answered in kagent's stead, a
 * 5xx swallowed the outcome.
 *
 * The name is the contract with `useSendMessage`: this — and only this — is the
 * failure it verifies against the session history before deciding whether
 * anything actually went wrong, mirroring `KagentClient.dispatch`'s
 * verify-not-report rule in the backend. Every other error is a decision and is
 * reported as made.
 */
export const STREAM_TRANSPORT_ERROR_NAME = 'StreamTransportError';

function streamTransportError(message: string): Error {
  const error = new Error(message);
  error.name = STREAM_TRANSPORT_ERROR_NAME;
  return error;
}

export function isStreamTransportError(error: unknown): boolean {
  return (error as Error | undefined)?.name === STREAM_TRANSPORT_ERROR_NAME;
}

/**
 * Whether a failed resubscription to a running turn is worth another try: the
 * connection failed or a gateway answered (`StreamTransportError`), or the
 * backend said in-band that the controller is unavailable or slow — what a
 * controller rollout looks like (`UpstreamError`). Anything else is a decision
 * no retry changes.
 */
export function isResubscribeRetryable(error: unknown): boolean {
  return isStreamTransportError(error) || isUpstreamError(error);
}

/**
 * A streaming send the backend gave up on before kagent's first event: its
 * request timeout ran out (`reason: "timeout"`). A transport failure like any
 * other — whether the message landed is still for the caller to check.
 */
export function isFirstEventTimeout(error: unknown): boolean {
  return (
    isStreamTransportError(error) &&
    (error as KagentRequestErrorFields).reason === 'timeout'
  );
}

/**
 * A kagent envelope reporting a failure in-band on an otherwise successful
 * response.
 *
 * Deliberately narrow — `error === true` and nothing else. The reads go through
 * the zod layer for this; the write path has no payload to parse, so it checks the
 * one field that can turn a 200 into a failure.
 */
function isErrorEnvelope(body: unknown): body is Record<string, unknown> {
  if (typeof body !== 'object' || body === null) {
    return false;
  }
  return (body as { error?: unknown }).error === true;
}

/**
 * The delay before a retry: kagent's `retryAfterMs` from the body, else the
 * `Retry-After` header's seconds; nothing when neither says.
 */
function readRetryAfterMs(
  bodyValue: unknown,
  response: Response,
): number | undefined {
  if (typeof bodyValue === 'number' && Number.isFinite(bodyValue)) {
    return Math.max(0, bodyValue);
  }
  const seconds = Number(response.headers.get('retry-after') ?? '');
  return response.headers.has('retry-after') && Number.isFinite(seconds)
    ? Math.max(0, seconds * 1000)
    : undefined;
}

/**
 * A send kagent did not take because the session's runtime could not take it
 * yet — a suspended runtime being resumed, its workspace still being attached:
 * the backend's 503 `SendNotAcceptedError`. Nothing was recorded, and no turn
 * is running: `useSendMessage` sends it again after `retryAfterMs`, and
 * reports it in these words once its retries are spent.
 */
export const SEND_NOT_ACCEPTED_ERROR_NAME = 'SendNotAcceptedError';

export function sendNotAcceptedError(
  retryAfterMs?: number,
  backendMessage?: string,
  message: string = SEND_NOT_ACCEPTED_MESSAGE,
): Error {
  const error = Object.assign(
    new Error(message),
    retryAfterMs === undefined ? {} : { retryAfterMs },
    backendCause(backendMessage),
  );
  error.name = SEND_NOT_ACCEPTED_ERROR_NAME;
  return error;
}

export function isSendNotAcceptedError(error: unknown): boolean {
  return (error as Error | undefined)?.name === SEND_NOT_ACCEPTED_ERROR_NAME;
}

/** The delay a {@link sendNotAcceptedError} asks for, when it said. */
export function retryAfterMsOf(error: unknown): number | undefined {
  const value = (error as { retryAfterMs?: unknown } | undefined)?.retryAfterMs;
  return typeof value === 'number' ? value : undefined;
}

/** A send refused while an earlier turn is open, as the backend names it. */
export const TURN_ACTIVE_ERROR_NAME = 'TurnActiveError';

export function isTurnActiveError(error: unknown): boolean {
  return (error as Error | undefined)?.name === TURN_ACTIVE_ERROR_NAME;
}

/** The backend's other 409s, as {@link KagentApiClient.throwIfNotOk} names them. */
export const CONFLICT_ERROR_NAME = 'ConflictError';

export function isConflictError(error: unknown): boolean {
  return (error as Error | undefined)?.name === CONFLICT_ERROR_NAME;
}

/**
 * A request refused for the person's installation token: the backend's 401,
 * as {@link KagentApiClient.throwIfNotOk} names it, when kagent (or its
 * gateway) refused the token or the request carried none. The portal's own
 * refusal of the session token is a `PortalSessionEndedError` instead
 * (`lib/portalSession.ts`).
 */
export const UNAUTHORIZED_ERROR_NAME = 'UnauthorizedError';

export function isUnauthorizedError(error: unknown): boolean {
  return (error as Error | undefined)?.name === UNAUTHORIZED_ERROR_NAME;
}

/**
 * The body both answer routes take, with the optional fields omitted rather
 * than sent as `undefined` — one shape whether the answer goes unary or
 * streaming.
 */
function answerBody(
  agent: { namespace: string; name: string },
  answer: ConfirmationAnswerRequest,
) {
  return {
    agentNamespace: agent.namespace,
    agentName: agent.name,
    messageId: answer.messageId,
    taskId: answer.taskId,
    decision: answer.decision,
    ...(answer.answers && { answers: answer.answers }),
    ...(answer.rejectionReason && {
      rejectionReason: answer.rejectionReason,
    }),
    ...(answer.text && { text: answer.text }),
    ...(answer.askedIn && { askedIn: answer.askedIn }),
  };
}

/** Which read produced the drift — part of the dedupe key and of the message. */
type DriftSource = 'sessions' | 'session' | 'session tasks';

function reportDrift(
  installation: string,
  source: DriftSource,
  drift: SessionListDrift,
) {
  const key = `${installation}:${source}:${drift.kind}`;
  if (reportedDrift.has(key)) {
    return;
  }
  reportedDrift.add(key);
  // eslint-disable-next-line no-console
  console.warn(
    `kagent ${source} response drift on installation '${installation}': ${drift.message}`,
  );
}

/**
 * Client for kagent, via the agent-platform-backend's JSON/SSE routes (the
 * backend speaks gRPC to the controller; the browser never does).
 *
 * Two responsibilities beyond plain fetching:
 *
 * - **Per-installation auth.** Every installation has its own Dex, so a token is
 *   minted per request for the target installation and forwarded in
 *   `KAGENT_AUTH_HEADER`. Tokens are never cached here: callers put results in a
 *   react-query cache that is persisted to localStorage, and a credential must
 *   not be written to disk.
 *   A turn asks for a token with most of its lifetime left, since kagent holds
 *   on to it for the whole turn ({@link TURN_TOKEN_MIN_LIFETIME_LEFT}).
 * - **Schema tolerance.** Responses are normalized through the zod layer, so a
 *   kagent version difference between installations stays out of the UI.
 */
export class KagentApiClient implements KagentApi {
  private readonly discoveryApi: DiscoveryApi;
  private readonly fetchApi: FetchApi;
  private readonly kubernetesApi: KubernetesApi;
  private readonly kubernetesAuthProvidersApi: KubernetesAuthProvidersApi;

  constructor(options: {
    discoveryApi: DiscoveryApi;
    fetchApi: FetchApi;
    kubernetesApi: KubernetesApi;
    kubernetesAuthProvidersApi: KubernetesAuthProvidersApi;
  }) {
    this.discoveryApi = options.discoveryApi;
    this.fetchApi = options.fetchApi;
    this.kubernetesApi = options.kubernetesApi;
    this.kubernetesAuthProvidersApi = options.kubernetesAuthProvidersApi;
  }

  async listInstallations(): Promise<KagentInstallation[]> {
    // No installation named, so no token is minted: this is the one kagent
    // route that carries no user at all. The backend's reachability per
    // installation rides along; `parseKagentInstallations` tolerates the
    // previous names-only shape (→ `'unknown'`).
    const body = await this.get<unknown>('/kagent/installations');
    return parseKagentInstallations(body);
  }

  async listSessions(installation: string): Promise<KagentSession[]> {
    const { sessions } = await this.readSessionList(installation);
    return sessions;
  }

  async listSessionAgents(installation: string): Promise<KagentSessionAgents> {
    const body = await this.get<unknown>(
      '/kagent/session-agents',
      installation,
    );
    return parseSessionAgents(body);
  }

  async listSessionsIfComplete(
    installation: string,
  ): Promise<KagentSession[] | undefined> {
    const { sessions, drift } = await this.readSessionList(installation);
    // Any drift that did not throw left sessions out: rows that did not parse,
    // a body that did not parse at all (read as no sessions), or a listing
    // the backend cut at its page limit.
    return drift ? undefined : sessions;
  }

  private async readSessionList(installation: string) {
    const body = await this.get<unknown>('/kagent/sessions', installation);
    const { sessions, drift } = normalizeSessionList(body, installation);

    if (drift) {
      reportDrift(installation, 'sessions', drift);
    }

    // Two drift kinds mean we cannot claim to have read this installation's
    // sessions, so they must reach the caller's failure path rather than
    // resolving as an empty list:
    //
    // - `error-envelope`: kagent reported a failure in-band on a 200. Resolving
    //   with [] would be indistinguishable from "this user has no sessions".
    // - `data-not-array`: the contract moved and we dropped every row.
    //
    // A console warning alone is not enough — nobody is watching it. Throwing
    // puts the installation into `unreachableInstallations`, which is visible.
    //
    // `skipped-rows` deliberately does *not* throw: partial data is still worth
    // showing, and the warning records what was dropped.
    if (drift?.kind === 'error-envelope' || drift?.kind === 'data-not-array') {
      throw upstreamError(drift.message);
    }

    return { sessions, drift };
  }

  async getSessionDetail(
    installation: string,
    sessionId: string,
  ): Promise<KagentSessionDetail | undefined> {
    const body = await this.get<unknown>(
      `/kagent/sessions/${encodeURIComponent(sessionId)}`,
      installation,
    );
    const { detail, drift } = normalizeSessionDetail(body, installation);

    if (drift) {
      reportDrift(installation, 'session', drift);
    }

    // Same reasoning as `listSessions`: an in-band error on a 200 must reach the
    // caller's failure path, or a broken read looks like a missing session.
    if (
      drift?.kind === 'error-envelope' ||
      drift?.kind === 'unparseable-body'
    ) {
      throw upstreamError(drift.message);
    }

    // `undefined` rather than a throw when the body was readable but held no
    // session: that is the same condition as a 404, and the page renders one
    // "not found" state for both.
    return detail;
  }

  /**
   * Derived state for this installation's sessions, for the session lists.
   *
   * The backend does the work: a session's state lives in its tasks, and reading
   * every session's conversation in the browser to learn one string each is not
   * affordable. What comes back is a few hundred bytes.
   *
   * Parsed permissively, like every other read here, but with one difference —
   * a malformed summary is **not** fatal. The rail is an aid beside a page that
   * works without it, so an unreadable entry is dropped and the rest render.
   */
  async listSessionStates(
    installation: string,
  ): Promise<SessionStatesResponse> {
    const body = await this.get<unknown>(
      '/kagent/session-states',
      installation,
    );
    return normalizeSessionStates(body);
  }

  /**
   * The caller's usage summary for one installation.
   *
   * Parsed the same permissive way as the states summary, and for the same
   * reason: the page renders it beside copy that already admits it can be
   * incomplete, so a malformed row is dropped rather than costing every number.
   */
  async getSessionUsage(installation: string): Promise<SessionUsageResponse> {
    const body = await this.get<unknown>('/kagent/session-usage', installation);
    return normalizeSessionUsage(body);
  }

  async getModelCost(
    installation: string,
    days: number,
  ): Promise<ModelCostResponse> {
    return this.get<ModelCostResponse>(
      `/usage/model-cost?days=${encodeURIComponent(String(days))}`,
      installation,
    );
  }

  async listSessionTasks(
    installation: string,
    sessionId: string,
  ): Promise<A2aTaskWire[]> {
    const body = await this.get<unknown>(
      `/kagent/sessions/${encodeURIComponent(sessionId)}/tasks`,
      installation,
    );
    const { tasks, drift } = normalizeTaskList(body);

    if (drift) {
      reportDrift(installation, 'session tasks', drift);
    }

    if (
      drift?.kind === 'error-envelope' ||
      drift?.kind === 'data-not-array' ||
      drift?.kind === 'unparseable-body'
    ) {
      throw upstreamError(drift.message);
    }

    // A session with no tasks is ordinary — created but never run — so an empty
    // list is a success, not a drift.
    return tasks;
  }

  async getRawSession(
    installation: string,
    sessionId: string,
  ): Promise<RawSessionBodies> {
    const path = `/kagent/sessions/${encodeURIComponent(sessionId)}`;
    // One after the other, not together: see `KagentApi.getRawSession`. A
    // read, so the cached token will do; only a turn needs one that lasts.
    const sessionBody = await this.get<unknown>(path, installation);
    const tasksBody = await this.get<unknown>(`${path}/tasks`, installation);
    return { sessionBody, tasksBody };
  }

  async deleteSession(installation: string, sessionId: string): Promise<void> {
    const { url, headers } = await this.prepare(
      `/kagent/sessions/${encodeURIComponent(sessionId)}`,
      installation,
    );
    const response = await this.fetchApi.fetch(url, {
      method: 'DELETE',
      headers,
    });

    await this.throwIfNotOk(response);

    // The body is read but not required. kagent answers 200 with its usual
    // `{error, data, message}` envelope, and the envelope carries nothing worth
    // returning — but a `200 error: true` would be a failure reported in-band, the
    // same shape the session and list readers already refuse to treat as success.
    //
    // An empty body still counts as a success: requiring JSON here would fail a
    // delete that actually happened. That tolerance only reaches all the way
    // through because `KagentClient.request` in agent-platform-backend has the
    // matching half — it returns an upstream 204 as an empty success instead of
    // reporting a missing content-type as a sign-in page, and the route passes it
    // on as a 204. Both halves are needed; neither is any use alone.
    const body = await response.json().catch(() => undefined);
    if (isErrorEnvelope(body)) {
      throw upstreamError(
        typeof body.message === 'string' && body.message
          ? body.message
          : 'kagent reported an error while deleting the session, without saying what.',
      );
    }
  }

  async cancelTask(
    installation: string,
    sessionId: string,
    taskId: string,
  ): Promise<void> {
    const { url, headers } = await this.prepare(
      `/kagent/sessions/${encodeURIComponent(
        sessionId,
      )}/tasks/${encodeURIComponent(taskId)}/cancel`,
      installation,
    );
    const response = await this.fetchApi.fetch(url, {
      method: 'POST',
      headers,
    });

    // `badRequestIsMissing: false` for the same reason as the other writes: a
    // 400 here is a rejected cancel, nothing like "kagent is absent".
    await this.throwIfNotOk(response, { badRequestIsMissing: false });

    // The body is the task as the controller left it — canceled, or already
    // finished. Nothing here needs it: the caller refreshes the conversation,
    // which is the honest record of what the turn became.
  }

  async renameSession(
    installation: string,
    sessionId: string,
    name: string,
  ): Promise<void> {
    const { url, headers } = await this.prepare(
      `/kagent/sessions/${encodeURIComponent(sessionId)}`,
      installation,
    );
    const response = await this.fetchApi.fetch(url, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });

    // `badRequestIsMissing: false` — this route answers 400 for a rejected name,
    // which is nothing like "kagent is absent from this installation". See
    // `throwIfNotOk`.
    await this.throwIfNotOk(response, { badRequestIsMissing: false });

    // Same tolerance as the delete: the envelope carries nothing worth
    // returning and an empty body is still a success, but a `200 error: true` is
    // a failure reported in-band and must not pass for one.
    const body = await response.json().catch(() => undefined);
    if (isErrorEnvelope(body)) {
      throw upstreamError(
        typeof body.message === 'string' && body.message
          ? body.message
          : 'kagent reported an error while renaming the session, without saying what.',
      );
    }
  }

  async sendMessage(
    installation: string,
    sessionId: string,
    agent: { namespace: string; name: string },
    message: OutboundMessage,
  ): Promise<void> {
    const { url, headers } = await this.prepare(
      `/kagent/sessions/${encodeURIComponent(sessionId)}/messages`,
      installation,
      { turn: true },
    );
    const response = await this.fetchApi.fetch(url, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agentNamespace: agent.namespace,
        agentName: agent.name,
        messageId: message.messageId,
        text: message.text,
        ...(message.images?.length ? { images: message.images } : {}),
      }),
    });

    // `badRequestIsMissing: false` for the same reason as the rename: this route
    // answers 400 for a rejected message, which is nothing like "kagent is absent
    // from this installation".
    await this.throwIfNotOk(response, { badRequestIsMissing: false });

    // A 202 means the turn outlived the backend's turn timeout and is still
    // running. Deliberately indistinguishable from a completed turn here: the
    // caller's next move — refresh the conversation and let the poll follow it —
    // is identical, and the task itself is the honest record of what happened.
    //
    // Same envelope tolerance as the other writes: nothing worth returning, an
    // empty body is still a success, but a `200 error: true` is a failure
    // reported in-band and must not pass for one.
    const body = await response.json().catch(() => undefined);
    if (isErrorEnvelope(body)) {
      throw upstreamError(
        typeof body.message === 'string' && body.message
          ? body.message
          : 'kagent reported an error while sending the message, without saying what.',
      );
    }
  }

  async streamMessage(
    installation: string,
    sessionId: string,
    agent: { namespace: string; name: string },
    message: OutboundMessage,
    onEvent: (result: unknown) => void,
    signal?: AbortSignal,
  ): Promise<StreamEnd> {
    return this.relayStream(
      installation,
      `/kagent/sessions/${encodeURIComponent(sessionId)}/messages/stream`,
      {
        agentNamespace: agent.namespace,
        agentName: agent.name,
        messageId: message.messageId,
        text: message.text,
        ...(message.images?.length ? { images: message.images } : {}),
      },
      onEvent,
      signal,
    );
  }

  async streamAnswer(
    installation: string,
    sessionId: string,
    agent: { namespace: string; name: string },
    answer: ConfirmationAnswerRequest,
    onEvent: (result: unknown) => void,
    signal?: AbortSignal,
  ): Promise<StreamEnd> {
    return this.relayStream(
      installation,
      `/kagent/sessions/${encodeURIComponent(sessionId)}/answer/stream`,
      answerBody(agent, answer),
      onEvent,
      signal,
      ANSWER_WORDING,
    );
  }

  async subscribeToTask(
    installation: string,
    sessionId: string,
    agent: { namespace: string; name: string },
    taskId: string,
    onEvent: (result: unknown) => void,
    signal?: AbortSignal,
  ): Promise<StreamEnd> {
    return this.relayStream(
      installation,
      `/kagent/sessions/${encodeURIComponent(
        sessionId,
      )}/tasks/${encodeURIComponent(taskId)}/subscribe`,
      { agentNamespace: agent.namespace, agentName: agent.name },
      onEvent,
      signal,
      SUBSCRIBE_WORDING,
    );
  }

  /**
   * POST a body to one of the backend's streaming routes and hand every event
   * frame to `onEvent` — the shared half of {@link streamMessage},
   * {@link streamAnswer} and {@link subscribeToTask}, so a message, an answer
   * and a resubscription classify a broken stream identically. See
   * {@link KagentApi.streamMessage} for the contract. `wording` names the
   * request in the errors it rejects with.
   *
   * `signal` reaches the fetch, so an abort ends the body read as well as a
   * request still waiting for its headers; both land in the same classification
   * below as any other cut.
   */
  private async relayStream(
    installation: string,
    path: string,
    body: unknown,
    onEvent: (result: unknown) => void,
    signal?: AbortSignal,
    wording: StreamWording = SEND_WORDING,
  ): Promise<StreamEnd> {
    const { url, headers } = await this.prepare(path, installation, {
      turn: true,
    });

    let response: Response;
    try {
      response = await this.fetchApi.fetch(url, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      // The request never got an answer — a dropped connection, a door that
      // reset it. Whether the message was dispatched is unknowable from here,
      // which is exactly what this name tells the caller to go and check.
      throw streamTransportError(
        `The connection failed while ${wording.request}: ${String(error)}`,
      );
    }

    if (!response.ok) {
      if (response.status >= 500) {
        // A 502/504 is the shape a gateway cut takes when it fires before the
        // stream opens. The backend's own 5xx looks identical from here. Either
        // way the send may or may not have reached kagent — verify, don't
        // report. The backend's own says why: `reason: "timeout"` is its wait
        // for kagent's first event running out, and several of those in a
        // row read as a runtime that cannot start (`useSendMessage`).
        //
        // `reason: "unavailable"` is kagent or its gateway answering gRPC
        // `Unavailable`: the controller is down for a moment, and the person
        // hears that in place of a bare status.
        const { message, name, retryAfterMs, fields } =
          await readRequestError(response);
        // Except kagent saying it did not take the message: a decision,
        // nothing landed, and the send goes again (`useSendMessage`).
        if (name === SEND_NOT_ACCEPTED_ERROR_NAME) {
          throw Object.assign(
            sendNotAcceptedError(retryAfterMs, message, wording.notAccepted),
            fields,
          );
        }
        throw Object.assign(
          streamTransportError(
            isKagentUnavailable(fields)
              ? KAGENT_UNAVAILABLE_MESSAGE
              : `The ${wording.stream} failed with status ${response.status}.`,
          ),
          fields,
          backendCause(message),
        );
      }
      // 4xx: a decision — a malformed message, a rejected token, an unknown
      // agent. Mapped to the same names as every other write, so callers
      // classify them identically.
      await this.throwIfNotOk(response, { badRequestIsMissing: false });
    }

    if (response.status === 202) {
      // The answer route's "still running", as on the unary routes: the
      // resumed turn outlived the wait for its first event. Resolved like a
      // stream that ended without one, so the caller follows the turn through
      // the poll.
      return {};
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('text/event-stream') || !response.body) {
      // A 200 that is not a stream is something between us and the backend
      // answering in its stead — nothing kagent decided. Verify, don't report.
      throw streamTransportError(
        `Expected an event stream but received '${contentType || 'no content type'}'.`,
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const sse = createSseDataDecoder();
    let sawEvent = false;
    const end: StreamEnd = {};

    const consumeFrame = (data: string) => {
      const frame = readStreamFrame(data);
      if (frame.kind === 'event') {
        sawEvent = true;
        onEvent(frame.result);
        return;
      }
      if (frame.kind === 'error') {
        // A2A reports failures in-band. Before any event this is kagent
        // declining the turn — a decision, reported with its own words. After
        // events have flowed, the turn already exists: the task history is the
        // honest record of what became of it, so the caller reconciles through
        // the poll rather than hearing a failure that may only have cut the
        // preview short.
        if (!sawEvent) {
          throw upstreamError(
            `The agent on ${installation} did not accept ${wording.what}: ${frame.message}`,
          );
        }
        end.error = frame.message;
      }
      // 'unreadable' frames cost their own liveness and nothing else.
    };

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        for (const data of sse.push(decoder.decode(value, { stream: true }))) {
          consumeFrame(data);
        }
      }
      const tail = decoder.decode();
      for (const data of [...sse.push(tail), ...sse.end()]) {
        consumeFrame(data);
      }
    } catch (error) {
      if (isUpstreamError(error)) {
        throw error;
      }
      // The stream died mid-read — the gateway's request timeout is the routine
      // cause. With events already seen the turn is dispatched and the poll
      // finishes the job; without any, the caller verifies.
      if (!sawEvent) {
        throw streamTransportError(
          `The ${wording.stream} ended before the agent produced anything: ${String(error)}`,
        );
      }
    }
    return end;
  }

  async answerConfirmation(
    installation: string,
    sessionId: string,
    agent: { namespace: string; name: string },
    answer: ConfirmationAnswerRequest,
  ): Promise<void> {
    const { url, headers } = await this.prepare(
      `/kagent/sessions/${encodeURIComponent(sessionId)}/answer`,
      installation,
      { turn: true },
    );
    const response = await this.fetchApi.fetch(url, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(answerBody(agent, answer)),
    });

    // `badRequestIsMissing: false` for the same reason as the other writes: this
    // route answers 400 for a rejected body, which is nothing like "kagent is
    // absent from this installation".
    await this.throwIfNotOk(response, { badRequestIsMissing: false });

    // A 202 means the agent is still working on what it was told; the answer
    // itself has landed. Deliberately indistinguishable from a finished turn, as
    // on the messages route.
    const body = await response.json().catch(() => undefined);
    if (isErrorEnvelope(body)) {
      throw upstreamError(
        typeof body.message === 'string' && body.message
          ? body.message
          : 'kagent reported an error while answering the question, without saying what.',
      );
    }
  }

  async getIdentity(installation: string): Promise<KagentIdentity> {
    // Best-effort token: the backend reads it as optional here, so a broker or
    // Dex-session failure must not stop the probe. This is the one installation
    // where the answer matters most — an `unsecure` deployment presenting a
    // shared list as the user's own — so losing the diagnostic to a mint failure
    // would be exactly the wrong trade.
    const body = await this.get<unknown>('/kagent/me', installation, {
      tokenRequired: false,
    });
    const parsed = kagentMeWireSchema.safeParse(body);
    return parsed.success
      ? { sub: parsed.data.sub, email: parsed.data.email }
      : { sub: undefined };
  }

  async listAgentNamespaces(installation: string): Promise<string[]> {
    const body = await this.get<{ namespaces?: unknown }>(
      '/kagent/agent-namespaces',
      installation,
    );
    return Array.isArray(body?.namespaces)
      ? body.namespaces.filter(
          (namespace): namespace is string =>
            typeof namespace === 'string' && namespace !== '',
        )
      : [];
  }

  /** GET a backend route, forwarding the target installation's Dex token. */
  private async get<T>(
    path: string,
    installation?: string,
    options: { tokenRequired?: boolean } = {},
  ): Promise<T> {
    const { url, headers } = await this.prepare(path, installation, {
      tokenRequired: options.tokenRequired,
    });
    const response = await this.fetchApi.fetch(url, { headers });
    return this.handleResponse<T>(response);
  }

  /**
   * Resolve a backend route to a URL and headers, minting the installation's Dex
   * token on the way.
   *
   * The token is minted lazily, per call: a mint failure then fails only this
   * installation's request, which is what lets the fleet fan-out degrade one
   * installation at a time.
   *
   * `tokenRequired: false` mirrors the backend routes that read the token
   * optionally — the request still goes out without it rather than failing
   * before it is sent.
   *
   * `turn: true` for a request that starts or resumes an agent turn: its token
   * has to last the turn, see {@link TURN_TOKEN_MIN_LIFETIME_LEFT}.
   */
  private async prepare(
    path: string,
    installation?: string,
    {
      tokenRequired = true,
      turn = false,
    }: { tokenRequired?: boolean; turn?: boolean } = {},
  ): Promise<{ url: string; headers: Record<string, string> }> {
    const baseUrl = await this.discoveryApi.getBaseUrl('agent-platform');
    const url = new URL(`${baseUrl}${path}`);

    const headers: Record<string, string> = {};
    if (installation) {
      url.searchParams.set('installation', installation);
      const token = await this.mintToken(installation, tokenRequired, turn);
      if (token) {
        headers[KAGENT_AUTH_HEADER] = token;
      }
    }

    return { url: url.toString(), headers };
  }

  private async mintToken(
    installation: string,
    required: boolean,
    turn: boolean,
  ): Promise<string | undefined> {
    if (required) {
      let token: string;
      try {
        token = await getInstallationOidcToken(
          this.kubernetesApi,
          this.kubernetesAuthProvidersApi,
          installation,
          turn ? { minLifetimeLeft: TURN_TOKEN_MIN_LIFETIME_LEFT } : {},
        );
      } catch (error) {
        // The request never left the browser: say so, rather than let the
        // failure read like one of the backend's.
        throw Object.assign(error as Error, { reason: 'token' });
      }
      if (turn) {
        checkTurnTokenLifetime(installation, token);
      }
      return token;
    }
    try {
      return await getInstallationOidcToken(
        this.kubernetesApi,
        this.kubernetesAuthProvidersApi,
        installation,
      );
    } catch {
      return undefined;
    }
  }

  /**
   * Map status codes onto error names.
   *
   * These specific names matter twice over: the plugin's QueryClientProvider
   * short-circuits its retry predicate on them, and the sessions provider
   * classifies "kagent isn't deployed here" (404/503, silent) apart from "we
   * couldn't read it" (everything else, surfaced).
   */
  private async handleResponse<T>(response: Response): Promise<T> {
    await this.throwIfNotOk(response);
    return response.json() as Promise<T>;
  }

  /**
   * {@link handleResponse}'s status handling, shared with the write paths.
   *
   * `badRequestIsMissing` governs the 400 mapping below, and defaults to the
   * reads' behaviour. Writes that validate their input have to turn it off: they
   * answer 400 for a bad *request*, which must not borrow the name the plugin
   * reserves for "kagent isn't deployed here".
   */
  private async throwIfNotOk(
    response: Response,
    options: { badRequestIsMissing?: boolean } = {},
  ): Promise<void> {
    const { badRequestIsMissing = true } = options;
    if (!response.ok) {
      const {
        message: bodyMessage,
        name,
        retryAfterMs,
        fields,
      } = await readRequestError(response);
      if (name === SEND_NOT_ACCEPTED_ERROR_NAME) {
        throw Object.assign(
          sendNotAcceptedError(retryAfterMs, bodyMessage, NOT_ACCEPTED_MESSAGE),
          fields,
        );
      }
      // kagent down for a moment reads as that, not as the backend's message,
      // which quotes the gateway ("upstream call failed: Connect: Connection
      // refused"). The status, reason and request id still travel on the error.
      // The backend's own message stays on the error as its `cause`, for the
      // console and Sentry: the installation and the gateway's words.
      const unavailable = isKagentUnavailable(fields);
      const message = unavailable
        ? KAGENT_UNAVAILABLE_MESSAGE
        : (bodyMessage ??
          `The Agent Platform request failed with status ${response.status}.`);
      const error = Object.assign(
        new Error(message),
        fields,
        unavailable ? backendCause(bodyMessage) : {},
      );
      // A 400 from this proxy means the backend has no kagent endpoint
      // configured for the requested installation (its `resolveInstallation`
      // raises InputError for a name outside the allowlist). That allowlist is
      // `gs.installations` entries with a `baseDomain`, which is not the same set
      // as the installations the frontend considers reachable — so this is
      // ordinary operation, not a coding error, and belongs on the same silent
      // "kagent isn't available here" path as a 404. Left unmapped it would be
      // retried with backoff and surfaced to the user as a read failure.
      //
      // Only for callers that cannot produce a 400 of their own — see
      // `badRequestIsMissing`.
      if (response.status === 400 && badRequestIsMissing) {
        error.name = 'NotFoundError';
      }
      if (response.status === 401) {
        error.name = UNAUTHORIZED_ERROR_NAME;
      }
      if (response.status === 403) {
        error.name = 'ForbiddenError';
      }
      if (response.status === 404) {
        error.name = 'NotFoundError';
      }
      // kagent holds one open turn per session. A send it refuses for that is
      // named apart, so the page can explain it and offer to stop the turn.
      if (response.status === 409) {
        error.name =
          name === TURN_ACTIVE_ERROR_NAME
            ? TURN_ACTIVE_ERROR_NAME
            : CONFLICT_ERROR_NAME;
      }
      if (response.status === 503) {
        error.name = 'ServiceUnavailableError';
      }
      // The portal's backend refusing the person's session token (a 401
      // named `AuthenticationError`, before any route runs) is said as that,
      // never in its words: a sign-in to the portal is the way on. kagent's
      // refusal of the installation token has a name of its own
      // (`InstallationAuthenticationError`) and keeps its message.
      throw portalSessionError(Object.assign(error, { errorName: name }));
    }
  }
}

/** The backend's session agents, keeping only well-formed entries. */
export function parseSessionAgents(body: unknown): KagentSessionAgents {
  const raw = (body ?? {}) as { available?: unknown; sessions?: unknown };
  if (raw.available !== true || !Array.isArray(raw.sessions)) {
    return { available: false, sessions: [] };
  }
  const sessions = raw.sessions.flatMap(entry => {
    const { id, agent } = (entry ?? {}) as {
      id?: unknown;
      agent?: { namespace?: unknown; name?: unknown };
    };
    return typeof id === 'string' &&
      typeof agent?.namespace === 'string' &&
      typeof agent?.name === 'string'
      ? [{ id, agent: { namespace: agent.namespace, name: agent.name } }]
      : [];
  });
  return { available: true, sessions };
}
