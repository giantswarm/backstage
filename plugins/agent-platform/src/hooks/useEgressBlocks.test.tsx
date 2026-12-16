import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import type { BlockWindow } from '../lib/egressBlocks';
import { useEgressBlocks } from './useEgressBlocks';

const mockRange = jest.fn();
const mockInstant = jest.fn();
let mockMimirOff: string[] = [];
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallationScope: () => ({ scope: { kind: 'all' } }),
  applyInstallationScope: (installations: string[]) => installations,
  useInstallations: () => ({
    isLoading: false,
    installations: mockMimirOff.map(name => ({ name, mimirEnabled: false })),
  }),
  useMimirRangeQueryFn: () => mockRange,
  useMimirQueryFn: () => mockInstant,
  mimirQueryRetry: false,
}));
jest.mock('./useKagentInstallations', () => ({
  useKagentInstallations: () => ({ proxied: ['lab'], isLoading: false }),
}));
jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: () => ({ listSessions: async () => [] }),
}));

const NOW = Date.UTC(2026, 11, 16, 12);
const labels = (host: string) => ({
  pod: 'egress-1',
  ate_atespace: 'team-a',
  ate_actor_name: 'session-abc',
  scheme: 'https',
  host,
  port: '443',
});

/** A range answer whose one series is born in the window, for `host`. */
function answer(host: string) {
  return {
    status: 'success',
    data: {
      resultType: 'matrix',
      result: [{ metric: labels(host), values: [[NOW / 1000 - 60, '2']] }],
    },
  };
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  mockMimirOff = [];
  mockRange.mockReset();
  mockInstant.mockReset();
  mockInstant.mockResolvedValue({
    status: 'success',
    data: { resultType: 'vector', result: [] },
  });
});
afterEach(() => jest.restoreAllMocks());

describe('useEgressBlocks', () => {
  it('reads the range up to now, with the count at its start', async () => {
    mockRange.mockResolvedValue(answer('a.example.com'));
    const { result } = renderHook(
      () => useEgressBlocks({ window: '7d', withSessions: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.destinations).toHaveLength(1));
    expect(mockRange).toHaveBeenCalledWith(
      expect.objectContaining({ end: String(NOW / 1000) }),
    );
    expect(mockInstant).toHaveBeenCalledWith(
      'lab',
      expect.stringContaining('[1d] @ '),
    );
  });

  it("is loading on another window, never showing the last window's rows", async () => {
    mockRange.mockResolvedValueOnce(answer('a.example.com'));
    const { result, rerender } = renderHook(
      ({ window }: { window: BlockWindow }) =>
        useEgressBlocks({ window, withSessions: false }),
      { wrapper, initialProps: { window: '7d' } },
    );
    await waitFor(() => expect(result.current.destinations).toHaveLength(1));

    let answerNext: (value: unknown) => void = () => {};
    mockRange.mockReturnValueOnce(
      new Promise(resolve => {
        answerNext = resolve;
      }),
    );
    rerender({ window: '30d' });
    expect(result.current.isLoading).toBe(true);
    expect(result.current.destinations).toEqual([]);

    await act(async () => answerNext(answer('b.example.com')));
    await waitFor(() =>
      expect(result.current.destinations[0]?.host).toBe('b.example.com'),
    );
  });

  it('reports a failed read of another window', async () => {
    mockRange.mockResolvedValueOnce(answer('a.example.com'));
    const { result, rerender } = renderHook(
      ({ window }: { window: BlockWindow }) =>
        useEgressBlocks({ window, withSessions: false }),
      { wrapper, initialProps: { window: '7d' } },
    );
    await waitFor(() => expect(result.current.destinations).toHaveLength(1));

    mockRange.mockRejectedValueOnce(new Error('Mimir is down.'));
    rerender({ window: '24h' });
    await waitFor(() =>
      expect(result.current.failures).toEqual([
        { installation: 'lab', message: 'Mimir is down.' },
      ]),
    );
    expect(result.current.destinations).toEqual([]);
  });

  it('reads nothing on an installation without metrics, and names it', async () => {
    mockMimirOff = ['lab'];
    const { result } = renderHook(
      () => useEgressBlocks({ window: '7d', withSessions: false }),
      { wrapper },
    );
    expect(result.current.installations).toEqual([]);
    expect(result.current.withoutMetrics).toEqual(['lab']);
    expect(mockRange).not.toHaveBeenCalled();
  });
});
