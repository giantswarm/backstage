import {
  create,
  fromJson,
  isMessage,
  toJson,
  type DescMessage,
  type DescMethodUnary,
  type DescService,
  type JsonObject,
  type JsonValue,
  type MessageInitShape,
  type MessageShape,
} from '@bufbuild/protobuf';
import {
  Code,
  ConnectError,
  type StreamResponse,
  type Transport,
  type UnaryResponse,
} from '@connectrpc/connect';
import type { KagentInstallationConfig } from '@giantswarm/backstage-plugin-gs-node';
import { errorInfoDetail, errorInfosOf, TURN_ACTIVE_REASON } from './errors';
import { AgentService } from './gen/kagent/api/v1/agents_pb';
import { SessionService } from './gen/kagent/api/v1/sessions_pb';
import { SystemService } from './gen/kagent/api/v1/system_pb';
import { AgentService as AgentServiceV1alpha1 } from './gen/kagent/api/v1alpha1/agents_pb';
import { SessionService as SessionServiceV1alpha1 } from './gen/kagent/api/v1alpha1/sessions_pb';
import { SystemService as SystemServiceV1alpha1 } from './gen/kagent/api/v1alpha1/system_pb';
import { createKagentTransport } from './transport';

/**
 * Support for installations on kagent 1.x, which serve the control plane as
 * `kagent.api.v1alpha1` where kagent 2 serves `kagent.api.v1`. A portal reads
 * several installations, and each moves to kagent 2 on its own.
 *
 * Everything else in the backend speaks v1. This transport finds out which
 * version an installation serves and translates for a 1.x one. Dropping kagent
 * 1.x is deleting this file and `gen/kagent/api/v1alpha1`, with its callers
 * back on `createKagentTransport` and `toJson`.
 */
type ApiVersion = 'v1' | 'v1alpha1';

const V1ALPHA1_SERVICES = new Map<string, DescService>([
  [AgentService.typeName, AgentServiceV1alpha1],
  [SessionService.typeName, SessionServiceV1alpha1],
  [SystemService.typeName, SystemServiceV1alpha1],
]);

/** Budget for asking an installation which version it serves. */
const DETECT_TIMEOUT_MS = 5_000;

/**
 * The codes a call to a version the installation does not serve ends with:
 * `Unimplemented` from kagent or a gateway without the route, `Unknown` from a
 * gateway whose catch-all route takes the call.
 */
const NOT_SERVED_CODES: ReadonlySet<Code> = new Set([
  Code.Unimplemented,
  Code.Unknown,
]);

/**
 * kagent 1.x's messages for a send during an open turn. Its other conflicts,
 * such as a checkpoint being created, name their own cause before the same
 * last words.
 */
const TURN_ACTIVE_MESSAGE =
  /^(?:session \S+ already has an active task: )?resource conflict$/;

/** The transport toward an installation on kagent 2 or 1.x. */
export function createVersionAwareKagentTransport(
  installation: KagentInstallationConfig,
  options?: Parameters<typeof createKagentTransport>[1],
): Transport {
  return withV1alpha1(createKagentTransport(installation, options));
}

/** Wraps a transport so that v1 calls also reach a kagent that serves v1alpha1. */
export function withV1alpha1(transport: Transport): Transport {
  let known: ApiVersion | undefined;
  let detecting: Promise<ApiVersion> | undefined;

  /**
   * Asks for a version with a `GetVersion` that carries no token: it is
   * answered, or refused for the missing token, only where that version is
   * routed. `undefined` when it is served, the failure otherwise.
   */
  const probe = async (
    service: DescService,
  ): Promise<ConnectError | undefined> => {
    try {
      await transport.unary(
        service.method.getVersion as DescMethodUnary,
        undefined,
        DETECT_TIMEOUT_MS,
        undefined,
        {},
      );
      return undefined;
    } catch (error) {
      const failure = ConnectError.from(error);
      return failure.code === Code.Unauthenticated ? undefined : failure;
    }
  };

  /**
   * Throws when neither version answered, so that a person's token is sent
   * only to a route known to be kagent's. The next call asks again.
   */
  const detect = (): Promise<ApiVersion> => {
    detecting ??= Promise.all([
      probe(SystemService),
      probe(SystemServiceV1alpha1),
    ])
      .then(([v1, v1alpha1]): ApiVersion => {
        known = undefined;
        if (v1 && v1alpha1) {
          // The one that says why kagent did not answer.
          throw NOT_SERVED_CODES.has(v1.code) ? v1alpha1 : v1;
        }
        known = v1 ? 'v1alpha1' : 'v1';
        return known;
      })
      .finally(() => {
        detecting = undefined;
      });
    return detecting;
  };

  const version = async () => known ?? (await detect());

  /** Names a kagent 1.x refusal the way kagent 2 names it. */
  const translateError = async (error: unknown): Promise<unknown> => {
    const connectError = ConnectError.from(error);
    if (
      connectError.code === Code.FailedPrecondition &&
      TURN_ACTIVE_MESSAGE.test(connectError.rawMessage) &&
      !errorInfosOf(connectError).some(info => info.metadata.reason) &&
      (await version().catch(() => undefined)) === 'v1alpha1'
    ) {
      connectError.details.push(
        errorInfoDetail({
          reason: 'UNSUPPORTED_OPERATION',
          metadata: { reason: TURN_ACTIVE_REASON },
        }),
      );
      return connectError;
    }
    return error;
  };

  async function* translateStream<T>(messages: AsyncIterable<T>) {
    try {
      yield* messages;
    } catch (error) {
      throw await translateError(error);
    }
  }

  return {
    async unary(method, signal, timeoutMs, header, input, contextValues) {
      const older = V1ALPHA1_SERVICES.get(method.parent.typeName);
      if (!older) {
        try {
          return await transport.unary(
            method,
            signal,
            timeoutMs,
            header,
            input,
            contextValues,
          );
        } catch (error) {
          throw await translateError(error);
        }
      }

      const send = (served: ApiVersion) =>
        served === 'v1alpha1'
          ? unaryV1alpha1(older, method, input, (olderMethod, olderInput) =>
              transport.unary(
                olderMethod,
                signal,
                timeoutMs,
                header,
                olderInput,
                contextValues,
              ),
            )
          : transport.unary(
              method,
              signal,
              timeoutMs,
              header,
              input,
              contextValues,
            );

      const served = await version();
      try {
        return await send(served);
      } catch (error) {
        // The installation may have moved to the other version since.
        if (!NOT_SERVED_CODES.has(ConnectError.from(error).code)) {
          throw error;
        }
        const now = await detect().catch(() => served);
        if (now === served) {
          throw error;
        }
        return send(now);
      }
    },

    async stream(method, signal, timeoutMs, header, input, contextValues) {
      try {
        const response = await transport.stream(
          method,
          signal,
          timeoutMs,
          header,
          input,
          contextValues,
        );
        return {
          ...response,
          message: translateStream(response.message),
        } as StreamResponse<typeof method.input, typeof method.output>;
      } catch (error) {
        throw await translateError(error);
      }
    },
  };
}

/**
 * Makes a v1 call as its v1alpha1 counterpart. The two versions name their
 * fields and enum values alike but number some of them differently, so a
 * message crosses as protobuf JSON, and what one version lacks is dropped.
 */
async function unaryV1alpha1<I extends DescMessage, O extends DescMessage>(
  older: DescService,
  method: DescMethodUnary<I, O>,
  input: MessageInitShape<I>,
  send: (
    method: DescMethodUnary,
    input: MessageInitShape<DescMessage>,
  ) => Promise<UnaryResponse>,
): Promise<UnaryResponse<I, O>> {
  const olderMethod = older.method[method.localName] as
    DescMethodUnary | undefined;
  if (!olderMethod) {
    throw new ConnectError(
      `kagent 1.x has no ${method.name}`,
      Code.Unimplemented,
    );
  }
  const response = await send(
    olderMethod,
    fromJson(
      olderMethod.input,
      toJson(method.input, create(method.input, input)),
      { ignoreUnknownFields: true },
    ),
  );
  const json = toJson(olderMethod.output, response.message) as JsonObject;
  const message = fromJson(
    method.output,
    method.parent.typeName === SessionService.typeName
      ? withAgentProvenance(json)
      : json,
    { ignoreUnknownFields: true },
  );
  rememberProviders(message, json);
  return {
    stream: false,
    service: method.parent,
    method,
    header: response.header,
    trailer: response.trailer,
    message,
  };
}

/**
 * A Session's `agent` is the Agent's reference on v1alpha1, and an
 * `AgentProvenance` holding that reference and the Agent's uid on v1.
 */
function withAgentProvenance(response: JsonObject): JsonObject {
  const convert = (session: JsonValue): JsonValue =>
    isObject(session) && session.agent
      ? { ...session, agent: { ref: session.agent } }
      : session;
  return {
    ...response,
    ...(response.session && { session: convert(response.session) }),
    ...(Array.isArray(response.sessions) && {
      sessions: response.sessions.map(convert),
    }),
  };
}

/**
 * What each v1 Session made from a v1alpha1 one acts as the person on. The v1
 * Session has no field for it.
 */
const sessionProviders = new WeakMap<object, JsonValue>();

function sessionsOf(response: object): unknown[] {
  const { session, sessions } = response as {
    session?: unknown;
    sessions?: unknown;
  };
  return Array.isArray(sessions) ? sessions : [session];
}

function rememberProviders(message: object, json: JsonObject) {
  const older = sessionsOf(json) as (JsonObject | undefined)[];
  sessionsOf(message).forEach((session, index) => {
    if (isMessage(session)) {
      sessionProviders.set(session, older[index]?.providers ?? []);
    }
  });
}

/**
 * A SessionService answer as JSON, each Session with the `providers` kagent
 * 1.x named for it.
 */
export function sessionResponseToJson<Desc extends DescMessage>(
  schema: Desc,
  response: MessageShape<Desc>,
): JsonObject {
  const json = toJson(schema, response) as JsonObject;
  const sessions = sessionsOf(json) as (JsonObject | undefined)[];
  sessionsOf(response).forEach((session, index) => {
    const providers = isMessage(session)
      ? sessionProviders.get(session)
      : undefined;
    const target = sessions[index];
    if (providers && target) {
      target.providers = providers;
    }
  });
  return json;
}

function isObject(value: JsonValue): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
