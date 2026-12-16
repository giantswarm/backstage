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
let mockKagent = {
  proxied: ['lab'],
  notReachable: [] as string[],
  isLoading: false,
  isError: false,
};
jest.mock('./useKagentInstallations', () => ({
  useKagentInstallations: () => mockKagent,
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

const EMPTY = {
  status: 'success',
  data: { resultType: 'matrix', result: [] },
};
/** Coarse answers in turn; a fine read (a 60s step) answers nothing. */
let coarse: Array<() => Promise<unknown>> = [];
function coarseAnswers() {
  mockRange.mockImplementation((options: { step: string }) =>
    options.step === '60'
      ? Promise.resolve(EMPTY)
      : (coarse.shift() ?? (() => Promise.resolve(EMPTY)))(),
  );
}

beforeEach(() => {
  coarse = [];
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  mockMimirOff = [];
  mockKagent = {
    proxied: ['lab'],
    notReachable: [],
    isLoading: false,
    isError: false,
  };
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
    coarseAnswers();
    coarse.push(() => Promise.resolve(answer('a.example.com')));
    const { result, rerender } = renderHook(
      ({ window }: { window: BlockWindow }) =>
        useEgressBlocks({ window, withSessions: false }),
      { wrapper, initialProps: { window: '7d' } },
    );
    await waitFor(() => expect(result.current.destinations).toHaveLength(1));

    let answerNext: (value: unknown) => void = () => {};
    coarse.push(
      () =>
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
    coarseAnswers();
    coarse.push(() => Promise.resolve(answer('a.example.com')));
    const { result, rerender } = renderHook(
      ({ window }: { window: BlockWindow }) =>
        useEgressBlocks({ window, withSessions: false }),
      { wrapper, initialProps: { window: '7d' } },
    );
    await waitFor(() => expect(result.current.destinations).toHaveLength(1));

    coarse.push(() => Promise.reject(new Error('Mimir is down.')));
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

  it('names an installation reported unreachable as not read, never as none', async () => {
    mockKagent = { ...mockKagent, notReachable: ['field'] };
    mockRange.mockResolvedValue(answer('a.example.com'));
    const { result } = renderHook(
      () => useEgressBlocks({ window: '7d', withSessions: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.read).toEqual(['lab']));
    expect(result.current.failures).toEqual([
      {
        installation: 'field',
        message: 'Its agents are not reachable from this portal.',
      },
    ]);
  });

  it('says when the installations that run agents could not be read', async () => {
    mockKagent = { ...mockKagent, proxied: [], isError: true };
    const { result } = renderHook(
      () => useEgressBlocks({ window: '7d', withSessions: false }),
      { wrapper },
    );
    expect(result.current.environmentsUnread).toBe(true);
    expect(result.current.read).toEqual([]);
  });

  it('dates the newest refusal from a fine read of the step before it', async () => {
    // Coarse: born at the newest point. Fine: first seen at its last point.
    mockRange.mockImplementation(async (options: { step: string }) =>
      options.step === '60'
        ? {
            status: 'success',
            data: {
              resultType: 'matrix',
              result: [
                {
                  metric: labels('a.example.com'),
                  values: [[NOW / 1000 - 120, '2']],
                },
              ],
            },
          }
        : answer('a.example.com'),
    );
    const { result } = renderHook(
      () => useEgressBlocks({ window: '30d', withSessions: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.destinations).toHaveLength(1));
    expect(mockRange).toHaveBeenCalledWith(
      expect.objectContaining({ step: '60' }),
    );
    // No later than the refusal: up to two minutes before the sample.
    expect(result.current.destinations[0].lastAt).toBe(NOW - 240_000);
  });
});
