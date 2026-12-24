import { LoggerService } from '@backstage/backend-plugin-api';
import {
  ConflictError,
  CustomErrorBase,
  InputError,
  NotAllowedError,
  NotFoundError,
} from '@backstage/errors';
import type { DescMethod } from '@bufbuild/protobuf';
import { BinaryReader, BinaryWriter, WireType } from '@bufbuild/protobuf/wire';
import { Code, ConnectError } from '@connectrpc/connect';
import { errorCode } from '@giantswarm/backstage-plugin-gs-node';
import {
  INSTALLATION_AUTHENTICATION_ERROR_NAME,
  InstallationAuthenticationError,
} from '../installationAuthenticationError';

/**
 * kagent answered (or was reachable) and then failed: an `Internal`, an
 * `Unknown`, a timeout, a stream that could not be read.
 *
 * Deliberately **not** the same error as "kagent is absent". That case is a 404
 * (see {@link transportFailure}): silenced by the frontend, and below the
 * `>= 500` threshold at which `MiddlewareFactory.error()` logs to Sentry, which
 * matters because it is the expected outcome on most installations.
 *
 * This one surfaces as a 500, so the frontend reports it *and* it reaches Sentry —
 * both correct here. A deployed-but-degraded kagent is rare and genuinely
 * actionable, and its sessions silently vanishing from the fleet-merged list would
 * be the worse failure. It reaches Sentry **once**: {@link mapConnectError}
 * attaches the call ({@link withKagentFailure}), and the router answers the 500 itself with one
 * warning per call and cause, rather than throwing it for
 * `MiddlewareFactory.error()` to report a second time, once per route and
 * installation (see `kagentErrorHandler.ts`).
 */
export function upstreamError(
  message: string,
  reason: UpstreamReason = 'server-error',
): Error {
  const error = new Error(message);
  error.name = 'UpstreamError';
  // An own enumerable property, so Backstage's error serializer carries it to
  // the browser beside the name: a timeout and a 5xx share the status.
  (error as Error & { reason: UpstreamReason }).reason = reason;
  return error;
}

/** The {@link UpstreamReason} of an upstream error, when it has one. */
export function upstreamReasonOf(error: unknown): UpstreamReason | undefined {
  return (error as { reason?: UpstreamReason } | undefined)?.reason;
}

/**
 * An RPC's name as `Service/Method`, read off its descriptor:
 * `SessionService/ListSessions`. The one spelling of a call in the logs and
 * the metrics, so the two cannot drift apart.
 */
export function rpcName(method: DescMethod): string {
  return `${method.parent.name}/${method.name}`;
}

/** Longest upstream message carried into a log line. */
const MAX_LOGGED_ERROR = 300;

/** An upstream message, bounded for a log line. */
export function boundedMessage(message: string): string {
  return message.length > MAX_LOGGED_ERROR
    ? `${message.slice(0, MAX_LOGGED_ERROR)}…`
    : message;
}

/**
 * Why kagent, reachable, did not answer: what the portal tells a person whose
 * installation it could not read. Authentication and permission need no
 * reason; their statuses say it.
 */
export type UpstreamReason = 'timeout' | 'unavailable' | 'server-error';

/** Name of the error for a send kagent did not take and asks to retry. */
export const SEND_NOT_ACCEPTED_ERROR_NAME = 'SendNotAcceptedError';

/** Name of the error for a send refused while an earlier turn is open. */
export const TURN_ACTIVE_ERROR_NAME = 'TurnActiveError';

/** The HTTP status `MiddlewareFactory.error()` answers a mapped error with. */
export function httpStatusOf(error: Error): number {
  switch (error.name) {
    case 'InputError':
      return 400;
    case 'AuthenticationError':
    case INSTALLATION_AUTHENTICATION_ERROR_NAME:
      return 401;
    case 'NotAllowedError':
      return 403;
    case 'NotFoundError':
      return 404;
    case 'ConflictError':
    case TURN_ACTIVE_ERROR_NAME:
      return 409;
    case 'ServiceUnavailableError':
    case SEND_NOT_ACCEPTED_ERROR_NAME:
      return 503;
    default:
      return 500;
  }
}

export function isUpstreamError(error: unknown): boolean {
  return (error as Error | undefined)?.name === 'UpstreamError';
}

/** Name of the error for a recorded message whose send lost its transport. */
export const TURN_PENDING_ERROR_NAME = 'KagentTurnPendingError';

/**
 * The client verified the outbound message in the task history after its
 * send lost the transport. The router answers 202, and the conversation
 * poll supplies the task's outcome.
 */
export function turnPendingError(message: string): Error {
  const error = new Error(message);
  error.name = TURN_PENDING_ERROR_NAME;
  return error;
}

export function isTurnPendingError(error: unknown): boolean {
  return (error as Error | undefined)?.name === TURN_PENDING_ERROR_NAME;
}

/**
 * Marks a `NotFoundError` that came from the **transport** rather than from
 * kagent.
 *
 * An unreachable host is reported as a 404 deliberately: on a fleet where most
 * installations run no kagent, that is the normal outcome and must stay off the
 * 5xx path. But the same branch also catches a socket that died *mid-request*,
 * which for a send is a lost connection, not an absent kagent.
 *
 * Carried as a property rather than a distinct error name because the name is
 * load-bearing: the frontend keys "no kagent here, stay silent" off `NotFoundError`,
 * and renaming it would make every kagent-less installation noisy.
 */
const TRANSPORT_FAILURE = Symbol.for('kagent.transportFailure');

export function transportFailure(message: string): Error {
  const error = new NotFoundError(message);
  (error as unknown as Record<symbol, boolean>)[TRANSPORT_FAILURE] = true;
  return error;
}

export function isTransportFailure(error: unknown): boolean {
  return Boolean(
    (error as unknown as Record<symbol, boolean> | undefined)?.[
      TRANSPORT_FAILURE
    ],
  );
}

/**
 * Node error codes that mean nobody answered at the socket level: no such
 * host, nothing listening, a TLS refusal. connect-node reports these under
 * `Unavailable` as well as a gateway's 502/503, and only the socket-level ones
 * mean "kagent is not deployed here".
 */
const SOCKET_FAILURE_CODES =
  /^(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|EAI_FAIL|EAI_NONAME|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EPROTO|ERR_TLS_|ERR_SSL_|ERR_OSSL_|ERR_HTTP2_)/;

/**
 * Whether a Connect failure is the network saying nobody is there. The cause
 * chain carries the socket error; the message is not consulted, because it
 * embeds the hostname.
 */
export function isSocketFailure(error: ConnectError): boolean {
  const code = errorCode(error.cause ?? error);
  return Boolean(
    code && (SOCKET_FAILURE_CODES.test(code) || /CERT|SELF_SIGNED/.test(code)),
  );
}

/**
 * What the logs need to know about the kagent call behind an upstream error.
 * The browser gets none of it beyond the error's own message and reason.
 */
export interface KagentFailure {
  installation: string;
  /** The RPC, as `Service/Method`: `SessionService/ListSessions`. */
  call: string;
  /** The Connect code kagent (or the transport) answered: `DeadlineExceeded`. */
  code: string;
  /**
   * The message, bounded, for `Unavailable` and `DeadlineExceeded` only: the
   * transport's or the gateway's words ("PING timed out", "upstream connect
   * error"). Left out for every other code, whose message is kagent's own and
   * may name a user, a session or a task (see {@link messageIsTransports}).
   */
  error?: string;
  /** The `x-request-id` the call was sent with, when it had one. */
  requestId?: string;
}

/**
 * Whether a Connect code's message is the transport's or the gateway's, and so
 * safe to log at `warn`, which lands in Sentry. The other codes reaching
 * {@link KagentFailure} (`Internal`, `Unknown`, `InvalidArgument`,
 * `ResourceExhausted`, …) carry kagent's own message, which can quote a
 * user's id, a session id or a prompt: the browser shows it, Sentry does not.
 */
export function messageIsTransports(code: Code): boolean {
  return code === Code.Unavailable || code === Code.DeadlineExceeded;
}

const KAGENT_FAILURE = Symbol.for('kagent.failure');

/**
 * Attach the call behind an upstream error, for the router to log it once
 * (see `kagentErrorHandler.ts`). Non-enumerable, so Backstage's error
 * serializer leaves it out of the body the browser gets.
 */
export function withKagentFailure(error: Error, failure: KagentFailure): Error {
  Object.defineProperty(error, KAGENT_FAILURE, {
    value: failure,
    enumerable: false,
  });
  return error;
}

/** The call behind an upstream error, when the kagent client attached it. */
export function kagentFailureOf(error: unknown): KagentFailure | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  return (error as Record<symbol, KagentFailure | undefined>)[KAGENT_FAILURE];
}

/** How one RPC's failures read to the user. */
export interface ErrorContext {
  /**
   * The RPC, as `Service/Method` ({@link rpcName}), for the logs: what Sentry
   * groups a failure by, so it never carries an installation or an id.
   */
  call: string;
  /**
   * The `x-request-id` the call was sent with, for the logs. `KagentClient`
   * fills it from the request's options for every call.
   */
  requestId?: string;
  /** What `NotFound` means when **kagent** answered it: the resource is gone. */
  missingResource: string;
  /** Short name of the RPC, used when kagent does not implement it. */
  endpoint: string;
  /** What a rejected request means for this call; the generic upstream failure otherwise. */
  invalidArgument?: (reason: string) => Error;
  /**
   * What a `FailedPrecondition` means for this call; a generic conflict
   * otherwise. The error is there for the details kagent attaches.
   */
  failedPrecondition?: (reason: string, error: ConnectError) => Error;
}

/**
 * Map a Connect failure onto the error the caller should see.
 *
 * - `Unauthenticated` / `PermissionDenied` are kagent's (or the gateway's)
 *   decisions about the forwarded identity: 401 / 403. The 401 is an
 *   {@link InstallationAuthenticationError}, never Backstage's
 *   `AuthenticationError`, which means the portal refused the session token.
 * - `NotFound` is kagent saying the resource is gone (or somebody else's): 404
 *   with the endpoint's own wording. `Unimplemented` is a controller that
 *   predates the RPC.
 * - `InvalidArgument` is a rejected request; each caller says what that means.
 * - `AlreadyExists` / `FailedPrecondition` / `Aborted` are conflicts.
 * - `DeadlineExceeded` / `Canceled` is a timeout. A send verifies that its
 *   message was recorded before reporting it pending.
 * - A socket-level cause (nothing listening, no such host, a TLS refusal),
 *   whatever code it arrived under, is "kagent is not deployed here" — a 404
 *   the frontend silences, marked transport-borne so a send verifies rather
 *   than reports. `Unavailable` without one is a gateway or kagent answering
 *   5xx, an upstream failure.
 * - Everything else (`Internal`, `Unknown`, …) is an upstream failure.
 */
export function mapConnectError(
  error: unknown,
  context: ErrorContext,
  installationName: string,
  logger: LoggerService,
): Error {
  // A Backstage error thrown by our own code inside an RPC callback (a
  // validation failure while building a reply) must pass through untouched.
  if (error instanceof InputError || error instanceof ConflictError) {
    return error;
  }
  const connectError = ConnectError.from(error);
  const reason = connectError.rawMessage || connectError.message;
  // Every upstream error carries the call behind it, for the router to log
  // it once (`kagentErrorHandler.ts`).
  const upstream = (message: string, upstreamReason?: UpstreamReason) =>
    withKagentFailure(upstreamError(message, upstreamReason), {
      installation: installationName,
      call: context.call,
      code: Code[connectError.code],
      ...(messageIsTransports(connectError.code) && {
        error: boundedMessage(reason),
      }),
      ...(context.requestId && { requestId: context.requestId }),
    });

  // Checked before the code: connect-node reports a socket-level failure as
  // `Unavailable` in the normal case but as `Internal` where the Node error
  // arrives from another realm (a test sandbox); the cause chain's error code
  // is the reliable tell. DNS failure, TLS error or connection refused: nothing
  // is reachable at that host, i.e. kagent is not deployed on this
  // installation. On a fleet where only a couple of installations run kagent,
  // this is the normal, expected outcome for most of them on every page view,
  // so it is a 404 and not a 5xx `MiddlewareFactory.error()` would forward to
  // Sentry once per installation per page view.
  if (isSocketFailure(connectError)) {
    logger.debug(
      `kagent is not reachable for installation '${installationName}'`,
      { code: errorCode(connectError.cause ?? connectError) },
    );
    return transportFailure(
      `The kagent API is not available for installation '${installationName}'.`,
    );
  }

  switch (connectError.code) {
    case Code.Unauthenticated:
      logDenial(logger, installationName, connectError);
      return new InstallationAuthenticationError(
        `Not authenticated against the kagent API for installation '${installationName}'${denialReason(connectError.rawMessage)}`,
      );
    case Code.PermissionDenied:
      logDenial(logger, installationName, connectError);
      return new NotAllowedError(
        `Not authorized to use the kagent API for installation '${installationName}'${denialReason(connectError.rawMessage)}`,
      );
    case Code.NotFound:
      return new NotFoundError(context.missingResource);
    case Code.Unimplemented:
      return new NotFoundError(
        `The kagent API for installation '${installationName}' has no ${context.endpoint} endpoint; it is probably running a version that predates it.`,
      );
    case Code.InvalidArgument:
      return context.invalidArgument
        ? context.invalidArgument(reason)
        : upstream(
            `The kagent API for installation '${installationName}' rejected the request: ${reason}`,
          );
    case Code.FailedPrecondition:
      if (context.failedPrecondition) {
        return context.failedPrecondition(reason, connectError);
      }
      return new ConflictError(
        `The kagent API for installation '${installationName}' reported a conflict: ${reason}`,
      );
    case Code.AlreadyExists:
    case Code.Aborted:
      return new ConflictError(
        `The kagent API for installation '${installationName}' reported a conflict: ${reason}`,
      );
    case Code.DeadlineExceeded:
    case Code.Canceled:
      logger.debug(
        `kagent request timed out for installation '${installationName}'`,
        { endpoint: context.endpoint },
      );
      return upstream(
        `The kagent API for installation '${installationName}' did not respond in time.`,
        'timeout',
      );
    case Code.Unavailable:
      // A gateway or kagent answering 5xx: deployed and unwell, not absent.
      logger.debug(
        `kagent API unavailable for installation '${installationName}'`,
        { error: reason },
      );
      return upstream(
        `The kagent API for installation '${installationName}' is unavailable: ${reason}`,
        'unavailable',
      );
    default:
      logger.debug(
        `kagent API returned an error for installation '${installationName}'`,
        { code: Code[connectError.code], error: reason },
      );
      return upstream(
        `The kagent API for installation '${installationName}' failed: ${reason}`,
      );
  }
}

/** Longest denial reason carried into a user-facing message. */
const MAX_DENIAL_REASON = 300;

/**
 * The tail of a 401/403 message: the edge's or kagent's reason, or a full stop.
 *
 * agentgateway's JWT policy answers a rejected token with a trailers-only gRPC
 * status whose `grpc-message` names the cause ("authentication failure: token
 * uses the unknown key …", "… no bearer token found"). Without it an expired
 * token, a token from a recreated Dex and a missing token all read the same.
 * connect-node's `HTTP <status>` placeholder, used when a proxy answered without
 * a gRPC status, says nothing the error class does not, so it is dropped; so
 * is Connect's `[code]` prefix, which is why this reads `rawMessage`.
 */
function denialReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed || /^HTTP \d{3}$/.test(trimmed)) {
    return '.';
  }
  const bounded =
    trimmed.length > MAX_DENIAL_REASON
      ? `${trimmed.slice(0, MAX_DENIAL_REASON)}…`
      : trimmed;
  return `: ${bounded}`;
}

function logDenial(
  logger: LoggerService,
  installationName: string,
  error: ConnectError,
) {
  logger.debug(
    `kagent API denied a request for installation '${installationName}'`,
    { code: Code[error.code], error: error.rawMessage },
  );
}

/** The `ErrorInfo` domain of an A2A error (A2A 1.0, section 10.6). */
const A2A_ERROR_DOMAIN = 'a2a-protocol.org';

function a2aErrorInfosOf(error: ConnectError): ErrorInfo[] {
  return errorInfosOf(error).filter(info => info.domain === A2A_ERROR_DOMAIN);
}

/**
 * Whether A2A refused the call with its `UnsupportedOperationError`: gRPC
 * `FailedPrecondition` with the `ErrorInfo` reason `UNSUPPORTED_OPERATION`.
 */
export function isUnsupportedOperation(error: ConnectError): boolean {
  return a2aErrorInfosOf(error).some(
    info => info.reason === 'UNSUPPORTED_OPERATION',
  );
}

/** kagent's `ErrorInfo` metadata reason for a send refused during an open turn. */
export const TURN_ACTIVE_REASON = 'KAGENT_TURN_ACTIVE';

/**
 * Whether kagent refused a send because an earlier turn of the session is
 * still open: `FailedPrecondition` with an A2A `ErrorInfo` whose metadata
 * carries `reason: KAGENT_TURN_ACTIVE`. Decided by that reason alone; the
 * message is a generic conflict.
 */
export function isTurnActive(error: ConnectError): boolean {
  return a2aErrorInfosOf(error).some(
    info => info.metadata.reason === TURN_ACTIVE_REASON,
  );
}

/**
 * A send refused because an earlier turn of the session is open: a 409.
 * `statusCode` is what `MiddlewareFactory.error()` answers with for a name it
 * does not know.
 */
export class TurnActiveError extends CustomErrorBase {
  override name = TURN_ACTIVE_ERROR_NAME;
  readonly statusCode = 409;
}

/** kagent's `ErrorInfo` metadata reason for a send it did not take. */
const SEND_NOT_ACCEPTED_REASON = 'KAGENT_SEND_NOT_ACCEPTED';

/**
 * A send kagent refused without taking its input, because the session's
 * runtime cannot take it yet: a suspended runtime being resumed, its
 * workspace volume still being attached. Nothing was recorded, and the same
 * message may be sent again. Answered as a 503 with `Retry-After`
 * (`kagentErrorHandler.ts`), never as the 409 of a turn in progress.
 *
 * `retryAfterMs` is kagent's own hint, an own enumerable property so
 * Backstage's error serializer carries it to the browser.
 */
export function sendNotAcceptedError(
  message: string,
  retryAfterMs?: number,
): Error {
  const error = new Error(message);
  error.name = SEND_NOT_ACCEPTED_ERROR_NAME;
  if (retryAfterMs !== undefined) {
    (error as Error & { retryAfterMs: number }).retryAfterMs = retryAfterMs;
  }
  return error;
}

export function isSendNotAcceptedError(error: unknown): boolean {
  return (error as Error | undefined)?.name === SEND_NOT_ACCEPTED_ERROR_NAME;
}

/** kagent's retry hint on a {@link sendNotAcceptedError}, when it gave one. */
export function retryAfterMsOf(error: unknown): number | undefined {
  const value = (error as { retryAfterMs?: unknown } | undefined)?.retryAfterMs;
  return typeof value === 'number' ? value : undefined;
}

/** The type of the `google.rpc.ErrorInfo` detail, as Connect reads it. */
const ERROR_INFO_TYPE = 'google.rpc.ErrorInfo';

/** A decoded `google.rpc.ErrorInfo`: `reason` = 1, `domain` = 2, `metadata` = 3. */
interface ErrorInfo {
  reason: string;
  domain: string;
  metadata: Record<string, string>;
}

/**
 * The `google.rpc.ErrorInfo` details of a Connect failure. Decoded by hand:
 * three fields, against generating the googleapis protos for one message.
 * A detail that does not decode is skipped.
 */
export function errorInfosOf(error: ConnectError): ErrorInfo[] {
  const infos: ErrorInfo[] = [];
  for (const detail of error.details) {
    if (!('type' in detail) || detail.type !== ERROR_INFO_TYPE) {
      continue;
    }
    try {
      infos.push(decodeErrorInfo(detail.value));
    } catch {
      // Not an ErrorInfo after all; nothing to read from it.
    }
  }
  return infos;
}

/**
 * A `google.rpc.ErrorInfo` detail as kagent's A2A gateway attaches it to a
 * gRPC status (a2a-go's `ToGRPCError`): the A2A reason, the A2A domain, and
 * kagent's own reason and hints in `metadata`.
 */
export function errorInfoDetail(info: {
  reason: string;
  domain?: string;
  metadata?: Record<string, string>;
}) {
  const writer = new BinaryWriter();
  writer.tag(1, WireType.LengthDelimited).string(info.reason);
  writer
    .tag(2, WireType.LengthDelimited)
    .string(info.domain ?? A2A_ERROR_DOMAIN);
  for (const [key, value] of Object.entries(info.metadata ?? {})) {
    writer.tag(3, WireType.LengthDelimited).fork();
    writer.tag(1, WireType.LengthDelimited).string(key);
    writer.tag(2, WireType.LengthDelimited).string(value);
    writer.join();
  }
  return { type: ERROR_INFO_TYPE, value: writer.finish() };
}

function decodeErrorInfo(bytes: Uint8Array): ErrorInfo {
  const info: ErrorInfo = { reason: '', domain: '', metadata: {} };
  const reader = new BinaryReader(bytes);
  while (reader.pos < reader.len) {
    const [field, wireType] = reader.tag();
    if (field === 1 && wireType === WireType.LengthDelimited) {
      info.reason = reader.string();
    } else if (field === 2 && wireType === WireType.LengthDelimited) {
      info.domain = reader.string();
    } else if (field === 3 && wireType === WireType.LengthDelimited) {
      const entry = new BinaryReader(reader.bytes());
      let key = '';
      let value = '';
      while (entry.pos < entry.len) {
        const [entryField, entryWireType] = entry.tag();
        if (entryField === 1 && entryWireType === WireType.LengthDelimited) {
          key = entry.string();
        } else if (
          entryField === 2 &&
          entryWireType === WireType.LengthDelimited
        ) {
          value = entry.string();
        } else {
          entry.skip(entryWireType);
        }
      }
      info.metadata[key] = value;
    } else {
      reader.skip(wireType);
    }
  }
  return info;
}

/**
 * Whether kagent refused a send without taking its input, and the retry
 * delay it asks for. kagent answers `FailedPrecondition` with an A2A
 * `ErrorInfo` whose metadata carries `reason: KAGENT_SEND_NOT_ACCEPTED` and
 * `retryAfterMs`; the reason decides. Only when no `ErrorInfo` arrived at all
 * (a proxy that drops the details) does kagent's message stand in for it.
 */
export function readSendNotAccepted(
  error: ConnectError,
): { retryAfterMs?: number } | undefined {
  const infos = errorInfosOf(error);
  if (infos.length === 0) {
    return /input was not accepted/i.test(error.rawMessage) ? {} : undefined;
  }
  const info = a2aErrorInfosOf(error).find(
    candidate => candidate.metadata.reason === SEND_NOT_ACCEPTED_REASON,
  );
  if (!info) {
    return undefined;
  }
  const retryAfterMs = Number(info.metadata.retryAfterMs);
  return Number.isFinite(retryAfterMs) && retryAfterMs >= 0
    ? { retryAfterMs }
    : {};
}
