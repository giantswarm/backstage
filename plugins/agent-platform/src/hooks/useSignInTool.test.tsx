import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useSignInTool } from './useSignInTool';

const mockFilterTools = jest.fn();
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterPluginApi: () => ({ filterTools: mockFilterTools }),
}));
jest.mock('./useMusterServers', () => ({
  useMusterServers: () => ({
    servers: [],
    labels: new Map(),
    isLoading: false,
  }),
}));
jest.mock('./useToolsetSelectorLimit', () => ({
  useToolsetSelectorLimit: () => 100,
}));

describe('preset coverage of the built-in sign-in tool', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockFilterTools.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it.each([{ tools: [] }, { tools: [{ name: 'core_auth_login' }] }])(
    'does not wait or poll for downstream connections with core tools $tools',
    async ({ tools }) => {
      mockFilterTools.mockResolvedValue({
        tools,
        toolset: ['preset:example'],
        connecting: ['wiki'],
      });
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      const { result } = renderHook(
        () => useSignInTool('example', ['preset:example'], false),
        { wrapper },
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1);
      });
      expect(result.current.isLoading).toBe(false);
      mockFilterTools.mockRejectedValue(new Error('Session expired'));
      await act(async () => {
        await client.invalidateQueries();
        await jest.advanceTimersByTimeAsync(1);
      });
      expect(result.current.isLoading).toBe(false);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(60_000);
      });
      expect(mockFilterTools).toHaveBeenCalledTimes(2);
      mockFilterTools.mockResolvedValue({
        tools: [],
        toolset: ['preset:example'],
      });
      await act(async () => {
        await client.invalidateQueries();
        await jest.advanceTimersByTimeAsync(1);
      });
      expect(result.current.isLoading).toBe(false);
    },
  );
});
