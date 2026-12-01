import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import type { MusterInstallationConfig } from './MusterMcpClient';
import { createMusterFetch } from './musterFetch';

const approvalFetch = createMusterFetch();

/** One isolated MCP interaction; credentials and connections are never cached. */
export async function callMusterApprovalTool(options: {
  installation: MusterInstallationConfig;
  token: string;
  workloadToken?: string;
  tool: 'core_approval_get' | 'core_approval_decide';
  arguments: Record<string, unknown>;
  timeoutMs: number;
  fetchFn?: typeof fetch;
}): Promise<unknown> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  const fetchFn = options.fetchFn ?? approvalFetch;
  const headers = new Headers(options.installation.headers);
  headers.set('Authorization', `Bearer ${options.token}`);
  headers.delete('X-Muster-Approval-Client');
  if (options.workloadToken) {
    headers.set('X-Muster-Approval-Client', options.workloadToken);
  }
  const transport = new StreamableHTTPClientTransport(
    new URL(options.installation.url),
    {
      requestInit: { headers },
      fetch: (input, init) =>
        fetchFn(input, { ...init, redirect: 'error', signal }),
    },
  );
  const client = new Client(
    { name: 'backstage-approvals', version: '1.0.0' },
    {
      versionNegotiation: { mode: 'auto' },
      inputRequired: { autoFulfill: false },
    },
  );
  try {
    await client.connect(transport);
    let result: unknown = await client.callTool(
      {
        name: 'call_tool',
        arguments: { name: options.tool, arguments: options.arguments },
      },
      { signal },
    );
    let failed = false;
    for (let depth = 0; depth < 3; depth++) {
      if (!result || typeof result !== 'object') {
        throw new Error('Invalid approval result');
      }
      const envelope = result as {
        structuredContent?: unknown;
        content?: Array<{ type: string; text?: string }>;
        isError?: boolean;
      };
      failed ||= envelope.isError === true;
      if (
        envelope.structuredContent &&
        typeof envelope.structuredContent === 'object'
      ) {
        if (failed && !('refusal' in envelope.structuredContent)) {
          throw new Error('Approval tool refused the request');
        }
        return envelope.structuredContent;
      }
      const text = envelope.content?.find(item => item.type === 'text')?.text;
      if (text === undefined) {
        if (failed && !('refusal' in result)) {
          throw new Error('Approval tool refused the request');
        }
        return result;
      }
      result = JSON.parse(text);
    }
    throw new Error('Invalid approval result nesting');
  } finally {
    await transport.terminateSession().catch(() => undefined);
    await client.close();
  }
}
