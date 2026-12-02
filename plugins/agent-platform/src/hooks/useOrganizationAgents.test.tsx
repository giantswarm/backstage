import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- agent-manager is reached through muster.
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster';

import type { OrganizationAgent } from '../lib/agentMoves';
import {
  TRANSITIONAL_AGENTS_INTERVAL_MS,
  useOrganizationAgents,
} from './useOrganizationAgents';

const agent = (overrides: Partial<OrganizationAgent>): OrganizationAgent => ({
  name: 'triage',
  namespace: 'share-91c',
  exists: true,
  ready: true,
  managed: 'helmrelease',
  ...overrides,
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useOrganizationAgents', () => {
  it('reads a list again while an agent is on its way, until it settles', async () => {
    jest.useFakeTimers();
    // Right after a move: the target's release has not rendered the Agent,
    // then it has; agent-manager answers each read in turn.
    const answers = [[agent({ exists: false, ready: null })], [agent({})]];
    const callTool = jest.fn(async () => ({
      agents: answers.shift() ?? [agent({})],
    }));
    const musterApi = { callTool } as unknown as MusterApi;
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <TestApiProvider apis={[[musterApiRef, musterApi]]}>
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      </TestApiProvider>
    );

    const { result } = renderHook(
      () => useOrganizationAgents('gazelle', 'payments', true),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current.agents).toEqual([
        agent({ exists: false, ready: null }),
      ]),
    );

    await act(async () => {
      await jest.advanceTimersByTimeAsync(TRANSITIONAL_AGENTS_INTERVAL_MS);
    });
    await waitFor(() => expect(result.current.agents).toEqual([agent({})]));
    const reads = callTool.mock.calls.length;

    // Settled: no more reads.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3 * TRANSITIONAL_AGENTS_INTERVAL_MS);
    });
    expect(callTool).toHaveBeenCalledTimes(reads);
  });
});
