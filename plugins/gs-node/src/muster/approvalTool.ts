import {
  Client,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  StreamableHTTPClientTransport,
  isInputRequiredResult,
  type CallToolResult,
  type InputRequiredResult,
} from '@modelcontextprotocol/client';
import { describeMcpFailure, isUnauthorizedTransportError } from '../mcp';
import type { MusterInstallationConfig } from './MusterMcpClient';
import { createMusterFetch } from './musterFetch';

export const MUSTER_CLIENT_WORKLOAD_HEADER = 'X-Muster-Approval-Client';

export type MusterApprovalRefusal = {
  status: number;
  error: string;
  message: string;
  decided?: string;
};

export type MusterApprovalViewAnswer =
  | { view: Record<string, unknown> & { digest: string } }
  | { refusal: MusterApprovalRefusal };

export type MusterApprovalDecisionAnswer =
  { status: 'approved' | 'declined' } | { refusal: MusterApprovalRefusal };

type ApprovalOptions = {
  installation: MusterInstallationConfig;
  personToken: string;
  workloadToken?: string;
  timeoutMs: number;
  fetchFn?: typeof fetch;
};

type ApprovalGetOptions = ApprovalOptions & {
  tool: 'core_approval_get';
  arguments: { id: string };
};

type ApprovalDecideOptions = ApprovalOptions & {
  tool: 'core_approval_decide';
  arguments: { id: string; decision: 'approve' | 'decline'; digest: string };
};

const approvalFetch = createMusterFetch();

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function approvalAnswer(
  result: CallToolResult | InputRequiredResult,
  tool: ApprovalGetOptions['tool'] | ApprovalDecideOptions['tool'],
): MusterApprovalViewAnswer | MusterApprovalDecisionAnswer {
  const body =
    !isInputRequiredResult(result) && 'structuredContent' in result
      ? result.structuredContent
      : undefined;
  const failed = 'isError' in result && result.isError === true;
  if (isRecord(body)) {
    const refusal = body.refusal;
    if (
      isRecord(refusal) &&
      !('view' in body) &&
      !('status' in body) &&
      typeof refusal.status === 'number' &&
      Number.isInteger(refusal.status) &&
      refusal.status >= 400 &&
      refusal.status <= 599 &&
      typeof refusal.error === 'string' &&
      refusal.error.length > 0 &&
      typeof refusal.message === 'string' &&
      refusal.message.length > 0 &&
      (refusal.decided === undefined || typeof refusal.decided === 'string')
    ) {
      return {
        refusal: {
          status: refusal.status,
          error: refusal.error,
          message: refusal.message,
          ...(refusal.decided !== undefined && { decided: refusal.decided }),
        },
      };
    }
    if (!failed && !('refusal' in body)) {
      if (
        tool === 'core_approval_get' &&
        !('status' in body) &&
        isRecord(body.view) &&
        typeof body.view.digest === 'string' &&
        body.view.digest.length > 0
      ) {
        return { view: { ...body.view, digest: body.view.digest } };
      }
      if (
        tool === 'core_approval_decide' &&
        !('view' in body) &&
        (body.status === 'approved' || body.status === 'declined')
      ) {
        return { status: body.status };
      }
    }
  }
  return {
    refusal: {
      status: 502,
      error: failed ? 'tool_error' : 'invalid_result',
      message:
        'Muster did not return a valid approval answer. Use Open in muster to check this request before deciding again.',
    },
  };
}

export function callMusterApprovalTool(
  options: ApprovalGetOptions,
): Promise<MusterApprovalViewAnswer>;
export function callMusterApprovalTool(
  options: ApprovalDecideOptions,
): Promise<MusterApprovalDecisionAnswer>;
/** MCP clients and sessions are isolated; HTTP connections may be pooled. */
export async function callMusterApprovalTool(
  options: ApprovalGetOptions | ApprovalDecideOptions,
): Promise<MusterApprovalViewAnswer | MusterApprovalDecisionAnswer> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  const fetchFn = options.fetchFn ?? approvalFetch;
  const headers = new Headers(options.installation.headers);
  headers.set('Authorization', `Bearer ${options.personToken}`);
  headers.delete(MUSTER_CLIENT_WORKLOAD_HEADER);
  if (options.workloadToken) {
    headers.set(MUSTER_CLIENT_WORKLOAD_HEADER, options.workloadToken);
  }
  const transport = new StreamableHTTPClientTransport(
    new URL(options.installation.url),
    {
      requestInit: { headers },
      fetch: (input, init) =>
        fetchFn(input, {
          ...init,
          redirect: 'error',
          signal: init?.signal
            ? AbortSignal.any([signal, init.signal])
            : signal,
        }),
    },
  );
  const client = new Client(
    { name: 'backstage-approvals', version: '1.0.0' },
    {
      versionNegotiation: { mode: 'auto' },
      inputRequired: { autoFulfill: false },
    },
  );
  const closeOnDeadline = () => void transport.close();
  signal.addEventListener('abort', closeOnDeadline, { once: true });
  try {
    await client.connect(transport, { signal, timeout: options.timeoutMs });
    const result = await client.callTool(
      {
        name: 'call_tool',
        arguments: { name: options.tool, arguments: options.arguments },
      },
      { signal, timeout: options.timeoutMs },
    );
    return approvalAnswer(result, options.tool);
  } catch (error) {
    let status = 502;
    let reason = 'protocol_error';
    let message = 'Muster could not complete the approval tool call.';
    if (
      signal.aborted ||
      (error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout)
    ) {
      status = 504;
      reason = 'timeout';
      message = 'Muster did not finish the approval request in time.';
    } else if (isUnauthorizedTransportError(error)) {
      status = 401;
      reason = 'authentication_required';
      message = 'Muster rejected your sign-in token. Sign in again.';
    } else if (error instanceof SdkHttpError) {
      status = error.status;
      reason = 'http_error';
      message = `Muster answered HTTP ${status}.`;
    } else if (
      describeMcpFailure(error instanceof SdkError ? error.cause : error)
    ) {
      reason = 'unreachable';
      message = 'Muster could not be reached.';
    }
    return {
      refusal: {
        status,
        error: reason,
        message: `${message} Use Open in muster to check this request before deciding again.`,
      },
    };
  } finally {
    try {
      await transport.terminateSession().catch(() => undefined);
      await client.close();
    } finally {
      signal.removeEventListener('abort', closeOnDeadline);
    }
  }
}
