import { PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { analyticsApiRef } from '@backstage/core-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';

import { createFixtureDataSet } from '@giantswarm/backstage-plugin-gs-common/fixtures';

import { useUpdateAgent } from './useUpdateAgent';
import { committedTo } from '../lib/__fixtures__/gitOpsCommit';
import { answeringInfo } from '../lib/__testUtils__/answeringInfo';
import { musterApiOf } from '../lib/__testUtils__/musterApiOf';
import { AgentManagerFixtureState } from '../apis/fixtures/agentManagerFixtureState';
import { agentManagerFixtureServer } from '../apis/fixtures/mcpServers/agentManager';

const callTool = jest.fn();
// An agent tool reads get_info first; `callTool` records only the others.
const musterApi = { callTool: answeringInfo(callTool) } as unknown as MusterApi;
const analyticsApi = mockApis.analytics.mock();

function expectAgentUpdated(
  mode: 'apply' | 'commit',
  change: 'edited' | 'skillsRefreshed',
) {
  expect(analyticsApi.captureEvent).toHaveBeenCalledTimes(1);
  expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'AgentPlatform.agentUpdated',
      attributes: { mode, change },
    }),
  );
}

function renderWith(
  installation: string | undefined = 'gazelle',
  muster: MusterApi = musterApi,
) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  const invalidateQueries = jest.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: PropsWithChildren<{}>) => (
    <TestApiProvider
      apis={[
        [musterApiRef, muster],
        [analyticsApiRef, analyticsApi],
      ]}
    >
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  return {
    ...renderHook(() => useUpdateAgent(installation), { wrapper }),
    invalidateQueries,
  };
}

beforeEach(() => {
  callTool.mockReset();
  jest.mocked(analyticsApi.captureEvent).mockClear();
});

describe('useUpdateAgent', () => {
  it('sends exactly the update it is given to x_agent-manager_update_agent and drops the cached reads', async () => {
    callTool.mockResolvedValue({
      agent: {
        name: 'pr-reviewer',
        namespace: 'kagent',
        managed: 'helmrelease',
      },
      before: { agent: { description: 'old' } },
      after: { agent: { description: 'new' } },
      changed: ['agent.description'],
      manifests: { ociRepository: '', helmRelease: '', values: {} },
      requestedBy: 'admin@lab.local',
    });
    const { result, invalidateQueries } = renderWith();

    let outcome;
    await act(async () => {
      outcome = await result.current.update({
        namespace: 'kagent',
        name: 'pr-reviewer',
        description: 'new',
      });
    });

    expect(callTool).toHaveBeenCalledWith(
      'x_agent-manager_update_agent',
      { namespace: 'kagent', name: 'pr-reviewer', description: 'new' },
      'gazelle',
    );
    expect(outcome).toMatchObject({
      changed: ['agent.description'],
      requestedBy: 'admin@lab.local',
    });
    // An edit applied live; nothing of what changed reaches the event.
    expectAgentUpdated('apply', 'edited');
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['cluster', 'gazelle', 'get', 'api.kagent.dev'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: [
        'muster',
        'agent-platform',
        'agent-manager-agent',
        'gazelle',
        'kagent',
        'pr-reviewer',
      ],
      // Read again even with nobody watching it: the edit wizard seeds from it.
      refetchType: 'all',
    });
  });

  it('passes refreshSkills through untouched — the only argument of Update skills', async () => {
    callTool.mockResolvedValue({
      agent: {
        name: 'pr-reviewer',
        namespace: 'kagent',
        managed: 'helmrelease',
      },
      before: {},
      after: {},
      changed: ['skills'],
      manifests: { ociRepository: '', helmRelease: '', values: {} },
    });
    const { result } = renderWith();

    await act(async () => {
      await result.current.update({
        namespace: 'kagent',
        name: 'pr-reviewer',
        refreshSkills: true,
      });
    });

    // The write is preceded by a `get_agent_status`, which is where the
    // pre-write template generation comes from; the update itself carries
    // nothing but the refresh.
    expect(callTool.mock.calls[0][0]).toBe('x_agent-manager_get_agent_status');
    expect(callTool.mock.calls[1][0]).toBe('x_agent-manager_update_agent');
    expect(callTool.mock.calls[1][1]).toEqual({
      namespace: 'kagent',
      name: 'pr-reviewer',
      refreshSkills: true,
    });
    expectAgentUpdated('apply', 'skillsRefreshed');
  });

  it('reads the Agent generation before writing, and hands it back', async () => {
    // The progress on the detail page needs it to tell this write's verdict
    // from the one that was already there.
    callTool
      .mockResolvedValueOnce({
        name: 'pr-reviewer',
        namespace: 'kagent',
        verdict: 'ready',
        summary: 'Ready.',
        agent: { exists: true, generation: 7, observedGeneration: 7 },
      })
      .mockResolvedValue({
        agent: { name: 'pr-reviewer', namespace: 'kagent' },
        before: {},
        after: {},
        changed: ['skills'],
        manifests: { ociRepository: '', helmRelease: '', values: {} },
      });
    const { result } = renderWith();

    let outcome;
    await act(async () => {
      outcome = await result.current.update({
        namespace: 'kagent',
        name: 'pr-reviewer',
        refreshSkills: true,
      });
    });

    expect(outcome).toEqual(expect.objectContaining({ fromGeneration: 7 }));
  });

  it('still writes when the generation cannot be read', async () => {
    // Best effort: an installation that cannot answer the status read still
    // gets its write, and the progress then falls back to the verdict alone.
    callTool
      .mockRejectedValueOnce(new Error('forbidden: not your namespace'))
      .mockResolvedValue({
        agent: { name: 'pr-reviewer', namespace: 'kagent' },
        before: {},
        after: {},
        changed: ['skills'],
        manifests: { ociRepository: '', helmRelease: '', values: {} },
      });
    const { result } = renderWith();

    let outcome;
    await act(async () => {
      outcome = await result.current.update({
        namespace: 'kagent',
        name: 'pr-reviewer',
        refreshSkills: true,
      });
    });

    expect(outcome).toEqual(
      expect.objectContaining({ fromGeneration: undefined }),
    );
  });

  it('writes the approval settings with the etag the update left', async () => {
    callTool.mockImplementation(async (name: string) => {
      if (name === 'x_agent-manager_get_agent_status') {
        return { agent: { exists: true, generation: 3 } };
      }
      if (name === 'x_agent-manager_set_agent_approval') {
        return { toolSettings: [], grants: [] };
      }
      return {
        agent: {
          name: 'pr-reviewer',
          namespace: 'kagent',
          generation: 8,
          etag: 'W/"after-update"',
        },
        before: {},
        after: {},
        changed: ['agent.description'],
        manifests: { ociRepository: '', helmRelease: '', values: {} },
      };
    });
    const { result } = renderWith();

    await act(async () => {
      await result.current.update({
        namespace: 'kagent',
        name: 'pr-reviewer',
        description: 'new',
        etag: 'W/"as-read"',
        approval: { default: 'Ask' },
      });
    });

    const writes = callTool.mock.calls.filter(
      ([name]) => name !== 'x_agent-manager_get_agent_status',
    );
    expect(writes.map(([name, args]) => [name, args])).toEqual([
      [
        'x_agent-manager_update_agent',
        {
          namespace: 'kagent',
          name: 'pr-reviewer',
          description: 'new',
          etag: 'W/"as-read"',
        },
      ],
      [
        'x_agent-manager_set_agent_approval',
        {
          namespace: 'kagent',
          name: 'pr-reviewer',
          default: 'Ask',
          etag: 'W/"after-update"',
        },
      ],
    ]);
  });

  it('writes the approval settings with the generation the update left, on an agent-manager without etag', async () => {
    callTool.mockImplementation(async (name: string) => {
      if (name === 'x_agent-manager_get_agent_status') {
        return { agent: { exists: true, generation: 3 } };
      }
      if (name === 'x_agent-manager_set_agent_approval') {
        return { toolSettings: [], grants: [] };
      }
      return {
        agent: { name: 'pr-reviewer', namespace: 'kagent', generation: 8 },
        before: {},
        after: {},
        changed: ['agent.description'],
        manifests: { ociRepository: '', helmRelease: '', values: {} },
      };
    });
    const { result } = renderWith();

    await act(async () => {
      await result.current.update({
        namespace: 'kagent',
        name: 'pr-reviewer',
        description: 'new',
        expectedGeneration: 7,
        approval: { default: 'Ask' },
      });
    });

    const writes = callTool.mock.calls.filter(
      ([name]) => name !== 'x_agent-manager_get_agent_status',
    );
    expect(writes.map(([name, args]) => [name, args])).toEqual([
      [
        'x_agent-manager_update_agent',
        {
          namespace: 'kagent',
          name: 'pr-reviewer',
          description: 'new',
          expectedGeneration: 7,
        },
      ],
      [
        'x_agent-manager_set_agent_approval',
        {
          namespace: 'kagent',
          name: 'pr-reviewer',
          default: 'Ask',
          expectedGeneration: 8,
        },
      ],
    ]);
  });

  it('in fixture mode saves with the current etag and is refused a stale one', async () => {
    const now = Date.parse('2026-11-14T12:00:00Z');
    const data = createFixtureDataSet({ now });
    const state = new AgentManagerFixtureState(data, () => now);
    const installation = 'meadow';
    // An agent the guest may write to: in a ready organization it administers.
    const organization = data.organizations.find(
      candidate =>
        candidate.installation === installation &&
        candidate.state === 'ready' &&
        candidate.role === 'admin',
    )!;
    const ref = state
      .agentRefs(installation)
      .find(candidate => candidate.namespace === organization.namespace)!;
    const read = state.getAgent(installation, ref.namespace, ref.name);
    const { result } = renderWith(
      installation,
      musterApiOf(agentManagerFixtureServer(() => state)),
    );
    const at = { namespace: read.namespace, name: read.name };

    let saved: Awaited<ReturnType<typeof result.current.update>> | undefined;
    await act(async () => {
      saved = await result.current.update({
        ...at,
        description: 'Changed.',
        etag: read.etag,
        approval: { default: 'Ask' },
      });
    });
    expect(saved?.changed).toEqual(
      expect.arrayContaining([expect.stringContaining('description')]),
    );
    expect(
      state.getAgent(installation, at.namespace, at.name).defaultApproval,
    ).toBe('Ask');

    // The etag it read is stale now.
    await act(async () => {
      await result.current
        .update({ ...at, description: 'Again.', etag: read.etag })
        .catch(() => undefined);
    });
    await waitFor(() => {
      expect(result.current.failure?.code).toBe('conflict');
    });
    expect(
      state.getAgent(installation, at.namespace, at.name).description,
    ).toBe('Changed.');
  });

  it.each([{ etag: 'W/"as-read"' }, { expectedGeneration: 7 }])(
    'writes an approval-only change with set_agent_approval alone: %j',
    async precondition => {
      callTool.mockResolvedValue({ toolSettings: [], grants: [] });
      const { result } = renderWith();

      await act(async () => {
        await result.current.update({
          namespace: 'kagent',
          name: 'pr-reviewer',
          ...precondition,
          approval: { default: 'Ask' },
        });
      });

      const writes = callTool.mock.calls.filter(
        ([name]) => name !== 'x_agent-manager_get_agent_status',
      );
      expect(writes.map(([name, args]) => [name, args])).toEqual([
        [
          'x_agent-manager_set_agent_approval',
          {
            namespace: 'kagent',
            name: 'pr-reviewer',
            default: 'Ask',
            ...precondition,
          },
        ],
      ]);
    },
  );

  it('writes no settings after an update that names no version of the agent', async () => {
    // A read now could already be someone else's save: nothing to condition
    // the settings on.
    callTool.mockImplementation(async (name: string) => {
      switch (name) {
        case 'x_agent-manager_get_agent_status':
          return { agent: { exists: true, generation: 3 } };
        case 'x_agent-manager_get_agent':
          return {
            name: 'pr-reviewer',
            namespace: 'kagent',
            generation: 9,
            etag: 'W/"someone-else"',
          };
        case 'x_agent-manager_set_agent_approval':
          return { toolSettings: [], grants: [] };
        default:
          return {
            agent: { name: 'pr-reviewer', namespace: 'kagent' },
            before: {},
            after: {},
            changed: ['agent.description'],
            manifests: { ociRepository: '', helmRelease: '', values: {} },
          };
      }
    });
    const { result } = renderWith();

    await act(async () => {
      await result.current
        .update({
          namespace: 'kagent',
          name: 'pr-reviewer',
          description: 'new',
          etag: 'W/"as-read"',
          approval: { default: 'Ask' },
        })
        .catch(() => undefined);
    });

    await waitFor(() => {
      expect(result.current.failure?.code).toBe('conflict');
    });
    expect(result.current.failure?.message).toMatch(
      /^Saved: every other change, the tool list included\. Not saved \(set_agent_approval refused it\): default Ask\./,
    );
    expect(callTool.mock.calls.map(([name]) => name)).not.toContain(
      'x_agent-manager_set_agent_approval',
    );
  });

  it('conditions the settings on the version the update returned even when the edit carried none', async () => {
    callTool.mockImplementation(async (name: string) => {
      if (name === 'x_agent-manager_get_agent_status') {
        return { agent: { exists: true, generation: 3 } };
      }
      if (name === 'x_agent-manager_set_agent_approval') {
        return { toolSettings: [], grants: [] };
      }
      return {
        agent: { name: 'pr-reviewer', namespace: 'kagent', etag: 'W/"new"' },
        before: {},
        after: {},
        changed: ['agent.description'],
        manifests: { ociRepository: '', helmRelease: '', values: {} },
      };
    });
    const { result } = renderWith();

    await act(async () => {
      await result.current.update({
        namespace: 'kagent',
        name: 'pr-reviewer',
        description: 'new',
        approval: { default: 'Ask' },
      });
    });

    expect(
      callTool.mock.calls.find(
        ([name]) => name === 'x_agent-manager_set_agent_approval',
      )?.[1],
    ).toEqual({
      namespace: 'kagent',
      name: 'pr-reviewer',
      default: 'Ask',
      etag: 'W/"new"',
    });
  });

  it.each([{ etag: 'W/"as-read"' }, { expectedGeneration: 7 }])(
    'proposes the approval settings with the precondition it read: %j',
    async precondition => {
      callTool.mockImplementation(async () =>
        committedTo('https://github.com/org/gitops/pull/5'),
      );
      const { result } = renderWith();

      await act(async () => {
        await result.current.commit({
          namespace: 'kagent',
          name: 'pr-reviewer',
          description: 'new',
          ...precondition,
          approval: { default: 'Ask' },
        });
      });

      expect(
        callTool.mock.calls.find(
          ([name]) => name === 'x_agent-manager_set_agent_approval',
        )?.[1],
      ).toEqual({
        namespace: 'kagent',
        name: 'pr-reviewer',
        default: 'Ask',
        ...precondition,
        mode: 'commit',
      });
    },
  );

  it("surfaces agent-manager's refusal for a suspended release verbatim", async () => {
    callTool.mockRejectedValue(
      new Error(
        'conflict: HelmRelease kagent/pr-reviewer is suspended: Flux will not act on a change. Resume it first, or pass force',
      ),
    );
    const { result } = renderWith();

    await act(async () => {
      await result.current
        .update({ namespace: 'kagent', name: 'pr-reviewer', description: 'x' })
        .catch(() => undefined);
    });

    await waitFor(() => {
      expect(result.current.failure).toEqual({
        kind: 'refused',
        code: 'conflict',
        message:
          'HelmRelease kagent/pr-reviewer is suspended: Flux will not act on a change. Resume it first, or pass force',
      });
    });
  });

  it("surfaces the apiserver's Forbidden for a viewer", async () => {
    callTool.mockRejectedValue(
      new Error(
        'forbidden: update HelmRelease kagent/pr-reviewer: helmreleases.helm.toolkit.fluxcd.io "pr-reviewer" is forbidden: User "oidc:viewer@lab.local" cannot update resource "helmreleases"',
      ),
    );
    const { result } = renderWith();

    await act(async () => {
      await result.current
        .update({
          namespace: 'kagent',
          name: 'pr-reviewer',
          refreshSkills: true,
        })
        .catch(() => undefined);
    });

    await waitFor(() => {
      expect(result.current.failure?.code).toBe('forbidden');
    });
    // A failed write reports nothing.
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  it('commits through update_agent with mode: commit', async () => {
    callTool.mockResolvedValue(
      committedTo('https://github.com/org/gitops/pull/3'),
    );
    const { result } = renderWith();

    let outcome;
    await act(async () => {
      outcome = await result.current.commit({
        namespace: 'kagent',
        name: 'pr-reviewer',
        description: 'x',
      });
    });

    expect(callTool.mock.calls[0][1]).toMatchObject({ mode: 'commit' });
    expect(outcome).toEqual(
      committedTo('https://github.com/org/gitops/pull/3'),
    );
    expectAgentUpdated('commit', 'edited');
  });

  it('reports a committed skills refresh as mode commit, change skillsRefreshed', async () => {
    callTool.mockResolvedValue(
      committedTo('https://github.com/org/gitops/pull/4'),
    );
    const { result } = renderWith();

    await act(async () => {
      await result.current.commit({
        namespace: 'kagent',
        name: 'pr-reviewer',
        refreshSkills: true,
      });
    });

    expect(callTool.mock.calls[0][1]).toEqual({
      namespace: 'kagent',
      name: 'pr-reviewer',
      refreshSkills: true,
      mode: 'commit',
    });
    expectAgentUpdated('commit', 'skillsRefreshed');
  });
});
