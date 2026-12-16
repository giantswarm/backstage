import { BinaryWriter, WireType } from '@bufbuild/protobuf/wire';
import { Code, ConnectError } from '@connectrpc/connect';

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
    .string(info.domain ?? 'a2a-protocol.org');
  for (const [key, value] of Object.entries(info.metadata ?? {})) {
    writer.tag(3, WireType.LengthDelimited).fork();
    writer.tag(1, WireType.LengthDelimited).string(key);
    writer.tag(2, WireType.LengthDelimited).string(value);
    writer.join();
  }
  return { type: 'google.rpc.ErrorInfo', value: writer.finish() };
}

/** kagent's message for a send it did not take (`ErrSendNotAccepted`). */
export const SEND_NOT_ACCEPTED_MESSAGE =
  'input was not accepted; retry after the session becomes available';

/**
 * kagent 1.34's refusal of a send its session's runtime could not take yet,
 * as it arrives over gRPC: `FailedPrecondition`, its message, and the
 * `ErrorInfo` naming `KAGENT_SEND_NOT_ACCEPTED` with `retryAfterMs`.
 */
export function sendNotAccepted(retryAfterMs = '100'): ConnectError {
  return withDetails(
    new ConnectError(SEND_NOT_ACCEPTED_MESSAGE, Code.FailedPrecondition),
    errorInfoDetail({
      reason: 'UNSUPPORTED_OPERATION',
      metadata: { reason: 'KAGENT_SEND_NOT_ACCEPTED', retryAfterMs },
    }),
  );
}

/**
 * kagent's refusal of a send while an earlier turn of the session is open, as
 * it arrives over gRPC: `FailedPrecondition`, a generic conflict message, and
 * the `ErrorInfo` naming `KAGENT_TURN_ACTIVE`.
 */
export function turnActive(): ConnectError {
  return withDetails(
    new ConnectError('resource conflict', Code.FailedPrecondition),
    errorInfoDetail({
      reason: 'UNSUPPORTED_OPERATION',
      metadata: { reason: 'KAGENT_TURN_ACTIVE' },
    }),
  );
}

/**
 * A Connect error with details as they arrive off the wire (`type` and
 * bytes), which Connect also sends on as they are.
 */
export function withDetails(
  error: ConnectError,
  ...details: ReturnType<typeof errorInfoDetail>[]
): ConnectError {
  error.details.push(...details);
  return error;
}
