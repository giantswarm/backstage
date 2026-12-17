import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import type { BlockWindow } from '../lib/egressBlocks';
import { toAgentIdentifier } from '../components/SessionsDataProvider/helpers';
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
const mockSessionAgents = jest.fn();
/** The person's own list: whole by default, else cut short or failed. */
let mockOwn: 'complete' | 'incomplete' | 'failed' = 'complete';
jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: () => ({
    listSessions: async () => {
      if (mockOwn === 'failed') throw new Error('kagent is down');
      return [];
    },
    listSessionsIfComplete: async () => {
      if (mockOwn === 'failed') throw new Error('kagent is down');
      return mockOwn === 'complete' ? [] : undefined;
    },
    listSessionAgents: (installation: string) =>
      mockSessionAgents(installation),
  }),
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
  mockSessionAgents.mockReset();
  mockOwn = 'complete';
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
    expect(result.current.read).toEqual([]);
  });

  it('keeps an installation read, with its rows, when a refetch of the same window fails', async () => {
    coarseAnswers();
    coarse.push(() => Promise.resolve(answer('a.example.com')));
    const { result } = renderHook(
      () => useEgressBlocks({ window: '7d', withSessions: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.destinations).toHaveLength(1));

    coarse.push(() => Promise.reject(new Error('Mimir is down.')));
    act(() => result.current.recheck());
    await waitFor(() =>
      expect(
        mockRange.mock.calls.filter(([o]) => o.step !== '60'),
      ).toHaveLength(2),
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    // Either read or failed, never neither: here read, from its data.
    expect(result.current.read).toEqual(['lab']);
    expect(result.current.failures).toEqual([]);
    expect(result.current.destinations).toHaveLength(1);
  });

  it('keeps the coarse Last seen where a fine read fails, never the installation unread', async () => {
    mockRange.mockImplementation(async (options: { step: string }) => {
      if (options.step === '60') {
        throw new Error('Mimir is busy.');
      }
      return answer('a.example.com');
    });
    const { result } = renderHook(
      () => useEgressBlocks({ window: '30d', withSessions: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.destinations).toHaveLength(1));
    expect(result.current.failures).toEqual([]);
    expect(result.current.read).toEqual(['lab']);
    // A lower bound: no later than the sample it was first seen at.
    expect(result.current.destinations[0].lastAt).toBeLessThanOrEqual(
      NOW - 60_000,
    );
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

  describe("someone else's session", () => {
    /** `coder` in team-a, as the person can list it. */
    // The same key `useSessionAgentIndex` builds.
    const visible = () =>
      new Map([
        [
          `lab|${toAgentIdentifier('team-a', 'coder')}`,
          {
            installation: 'lab',
            namespace: 'team-a',
            technicalName: 'coder',
            name: 'Code Helper',
          },
        ],
      ]);

    it('is named by its agent and id where kagent tells whose agent it ran', async () => {
      coarse = [() => Promise.resolve(answer('a.example.com'))];
      coarseAnswers();
      mockSessionAgents.mockResolvedValue({
        available: true,
        sessions: [
          { id: 'abc', agent: { namespace: 'team-a', name: 'coder' } },
        ],
      });
      const agentIndex = visible();
      const { result } = renderHook(
        () => useEgressBlocks({ window: '7d', agentIndex }),
        { wrapper },
      );
      await waitFor(() =>
        expect(result.current.destinations[0]?.sessions).toHaveLength(1),
      );
      const [destination] = result.current.destinations;
      expect(destination.sessions[0]).toMatchObject({
        id: 'abc',
        agent: { name: 'coder', displayName: 'Code Helper' },
      });
      expect(destination.sessions[0].session).toBeUndefined();
      expect(destination.sessions[0].notYours).toBe(true);
      expect(destination.ownershipKnown).toBe(true);
      expect(destination.agents).toMatchObject([
        { name: 'coder', displayName: 'Code Helper', attempts: 2 },
      ]);
      expect(destination.otherSessions.count).toBe(0);
    });

    it('stays counted, without an alert, where kagent refuses the read', async () => {
      coarse = [() => Promise.resolve(answer('a.example.com'))];
      coarseAnswers();
      mockSessionAgents.mockResolvedValue({ available: false, sessions: [] });
      const agentIndex = visible();
      const { result } = renderHook(
        () => useEgressBlocks({ window: '7d', agentIndex }),
        { wrapper },
      );
      await waitFor(() => expect(mockSessionAgents).toHaveBeenCalled());
      await waitFor(() =>
        expect(result.current.destinations[0]?.otherSessions.count).toBe(1),
      );
      expect(result.current.destinations[0].sessions).toEqual([]);
      expect(result.current.failures).toEqual([]);
    });

    it('stays counted, without an alert, where the read fails', async () => {
      coarse = [() => Promise.resolve(answer('a.example.com'))];
      coarseAnswers();
      mockSessionAgents.mockRejectedValue(new Error('unreachable'));
      const agentIndex = visible();
      const { result } = renderHook(
        () => useEgressBlocks({ window: '7d', agentIndex }),
        { wrapper },
      );
      await waitFor(() => expect(mockSessionAgents).toHaveBeenCalled());
      await waitFor(() =>
        expect(result.current.destinations[0]?.otherSessions.count).toBe(1),
      );
      expect(result.current.failures).toEqual([]);
    });

    it.each(['incomplete', 'failed'] as const)(
      'is named by its agent, never as not yours, where the own list is %s',
      async own => {
        mockOwn = own;
        coarse = [() => Promise.resolve(answer('a.example.com'))];
        coarseAnswers();
        mockSessionAgents.mockResolvedValue({
          available: true,
          sessions: [
            { id: 'abc', agent: { namespace: 'team-a', name: 'coder' } },
          ],
        });
        const agentIndex = visible();
        const { result } = renderHook(
          () => useEgressBlocks({ window: '7d', agentIndex }),
          { wrapper },
        );
        await waitFor(() =>
          expect(result.current.destinations[0]?.sessions).toHaveLength(1),
        );
        const [destination] = result.current.destinations;
        expect(destination.sessions[0]).toMatchObject({
          id: 'abc',
          notYours: false,
          agent: { displayName: 'Code Helper' },
        });
        expect(destination.ownershipKnown).toBe(false);
      },
    );

    it('stays counted where its agent is not one the person can list', async () => {
      coarse = [() => Promise.resolve(answer('a.example.com'))];
      coarseAnswers();
      mockSessionAgents.mockResolvedValue({
        available: true,
        sessions: [
          { id: 'abc', agent: { namespace: 'team-a', name: 'night-watch' } },
        ],
      });
      const agentIndex = visible();
      const { result } = renderHook(
        () => useEgressBlocks({ window: '7d', agentIndex }),
        { wrapper },
      );
      await waitFor(() => expect(mockSessionAgents).toHaveBeenCalled());
      await waitFor(() =>
        expect(result.current.destinations[0]?.otherSessions.count).toBe(1),
      );
      expect(result.current.destinations[0].agents).toEqual([]);
    });
  });
});
