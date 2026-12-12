import { PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';

import { useAgentApprovalSupport } from './useAgentApprovalSupport';
import { useAgentApprovalReport } from './useAgentApprovalReport';

function wrapperFor(api: Partial<MusterApi>, client: QueryClient) {
  return ({ children }: PropsWithChildren) => (
    <TestApiProvider apis={[[musterApiRef, api as MusterApi]]}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
}

describe('useAgentApprovalSupport', () => {
  it.each([
    { property: 'tools', tool: 'create_agent' },
    { property: 'approval', tool: 'validate_agent' },
  ] as const)(
    'reads $tool to discover $property',
    async ({ property, tool }) => {
      const describeTool = jest
        .fn()
        .mockResolvedValue({ inputSchema: { properties: { [property]: {} } } });
      const { result } = renderHook(
        () => useAgentApprovalSupport('example', property),
        {
          wrapper: wrapperFor({ describeTool }, new QueryClient()),
        },
      );
      await waitFor(() => expect(result.current).toBe('supported'));
      expect(describeTool).toHaveBeenCalledWith(
        `x_agent-manager_${tool}`,
        'example',
      );
    },
  );

  it('distinguishes an absent approval argument from an unreadable schema', async () => {
    const describeTool = jest
      .fn()
      .mockResolvedValueOnce({ inputSchema: { properties: {} } })
      .mockRejectedValue(new Error('muster answered 503'));
    const { result, rerender } = renderHook(
      (installation: string) =>
        useAgentApprovalSupport(installation, 'approval'),
      {
        initialProps: 'earlier-version',
        wrapper: wrapperFor({ describeTool }, new QueryClient()),
      },
    );
    await waitFor(() => expect(result.current).toBe('unsupported'));
    rerender('unavailable');
    await waitFor(() => expect(result.current).toBe('unread'));
  });

  it('keeps a known answer when a later re-read fails', async () => {
    const describeTool = jest
      .fn()
      .mockResolvedValueOnce({ inputSchema: { properties: { tools: {} } } })
      .mockRejectedValue(new Error('muster answered 503'));
    const client = new QueryClient();
    const { result } = renderHook(() => useAgentApprovalSupport('example'), {
      wrapper: wrapperFor({ describeTool }, client),
    });
    await waitFor(() => expect(result.current).toBe('supported'));
    await act(() => client.refetchQueries());
    expect(describeTool).toHaveBeenCalledTimes(2);
    expect(result.current).toBe('supported');
  });
});

describe('useAgentApprovalReport', () => {
  it('reads every page, and needs the echo of the list to call it a report', async () => {
    const filterTools = jest.fn(async ({ offset }: { offset?: number }) => ({
      total: 2,
      filtered_count: 2,
      truncated: !offset,
      tools: [{ name: offset ? 'x_b' : 'x_a' }],
      agentTools: { entries: ['server:x'], settings: [] },
    }));
    const { result } = renderHook(
      () => useAgentApprovalReport('example', { tools: ['server:x'] }),
      { wrapper: wrapperFor({ filterTools } as never, new QueryClient()) },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.tools.map(tool => tool.name)).toEqual(['x_a', 'x_b']);
    expect(filterTools.mock.calls.map(([options]) => options.offset)).toEqual([
      0, 500,
    ]);
  });

  it('reads an answer without the echo as a muster that does not evaluate agent lists', async () => {
    const filterTools = jest.fn(async () => ({
      total: 1,
      filtered_count: 1,
      truncated: false,
      tools: [{ name: 'x_a' }],
      toolset: ['server:x'],
    }));
    const { result } = renderHook(
      () => useAgentApprovalReport('example', { tools: ['server:x'] }),
      { wrapper: wrapperFor({ filterTools } as never, new QueryClient()) },
    );
    await waitFor(() => expect(result.current.status).toBe('unsupported'));
  });
});
