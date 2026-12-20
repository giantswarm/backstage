import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router-dom';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { AgentSessionsView } from '../../hooks/useAgentSessions';
import type { AgentStatusState } from '../../hooks/useAgentStatus';
import type {
  AgentManagerAgent,
  AgentSkillEntry,
} from '../../lib/agentManager';
import {
  agentsRouteRef,
  modelsRouteRef,
  skillsRouteRef,
  usageRouteRef,
} from '../../routes';
import { QueryClientProvider } from '../QueryClientProvider';
import { AgentDetailPage } from './AgentDetailPage';

/*
 * R1-1 (giantswarm/backstage#3695): a write dialog keeps the mode it opened
 * with, so a fresh read that takes every write away while it is open must
 * still stop it. The page and its real write dialogs, with agent-manager's
 * reading of the agent as one store that both read, as react-query's cache
 * is: a fresh `get_agent` answer reaches the page and the open dialog at once.
 */

const PINNED = 'cb1fb768ba1d1b1e62c6e0b32c39a6b4bd3b58a1';
const HEAD = '9f2c1a7e0b4d6c8a2e1f3b5d7c9a1b3d5e7f9a1b';
const REPO = 'https://github.com/giantswarm/agent-skills';
const skillAt = (commit: string): AgentSkillEntry[] => [
  { name: 'pr-review', path: 'pr-review', git: { url: REPO, commit } },
];

const MANAGED_BY_GIT: AgentManagerAgent = {
  name: 'pr-reviewer',
  namespace: 'agent-platform',
  exists: true,
  displayName: 'PR reviewer',
  skills: skillAt(PINNED),
  toolset: ['preset:read-only'],
  ready: true,
  managed: 'gitops',
};

const UNCONFIRMED: AgentManagerAgent = {
  ...MANAGED_BY_GIT,
  managed: 'unconfirmed',
  helmRelease: {
    name: 'pr-reviewer',
    namespace: 'agent-platform',
    ready: true,
    suspended: false,
    gitOpsOwned: false,
    gitOpsUnconfirmed:
      "agent-manager cannot confirm that the Flux Kustomization flux-giantswarm/agents, which the release's labels name, applies it (not GitOps-applied: labels unconfirmed: HelmRelease agent-platform/pr-reviewer is labelled as applied by Kustomization flux-giantswarm/agents, which does not exist): Flux may apply it, so mode apply refuses it",
    deleting: false,
  },
};

/** agent-manager's reading of the agent, which a fresh read replaces. */
const mockManagerAgent = {
  value: MANAGED_BY_GIT as AgentManagerAgent | undefined,
  listeners: new Set<() => void>(),
};
function answerGetAgent(agent: AgentManagerAgent) {
  mockManagerAgent.value = agent;
  mockManagerAgent.listeners.forEach(listener => listener());
}
jest.mock('../../hooks/useAgentManagerAgent', () => {
  const { useSyncExternalStore } = jest.requireActual('react');
  const subscribe = (listener: () => void) => {
    mockManagerAgent.listeners.add(listener);
    return () => mockManagerAgent.listeners.delete(listener);
  };
  return {
    ...jest.requireActual('../../hooks/useAgentManagerAgent'),
    useAgentManagerAgent: () => ({
      agent: useSyncExternalStore(subscribe, () => mockManagerAgent.value),
      isLoading: false,
      failure: undefined,
    }),
  };
});

// agent-manager on the installation, able to open pull requests.
jest.mock('../../hooks/useAgentManager', () => ({
  ...jest.requireActual('../../hooks/useAgentManager'),
  useAgentManagerAvailability: () => ({
    available: ['gazelle'],
    missing: [],
    presenceOf: () => 'available',
    isLoading: false,
    isUnavailable: false,
  }),
  useAgentManagerInfo: () => ({
    info: { capabilities: { commit: true } },
    isLoading: false,
    error: null,
  }),
}));

// The writes: what must not be called once the writes are withdrawn.
const mockCommitUpdate = jest.fn();
const mockCommitDelete = jest.fn();
jest.mock('../../hooks/useUpdateAgent', () => ({
  useUpdateAgent: () => ({
    update: jest.fn(),
    isUpdating: false,
    commit: mockCommitUpdate,
    isCommitting: false,
    failure: undefined,
    reset: jest.fn(),
  }),
}));
jest.mock('../../hooks/useAgentDeletion', () => ({
  useAgentDeletion: () => ({
    deleteAgent: jest.fn(),
    isDeleting: false,
    commit: mockCommitDelete,
    isCommitting: false,
    failure: undefined,
    reset: jest.fn(),
  }),
}));

// The dialogs' dry runs, each passing: the pull request can be opened.
jest.mock('../../hooks/useValidateAgentUpdate', () => ({
  useValidateAgentUpdate: (_installation: string, update: unknown) => ({
    result: update
      ? {
          valid: true,
          mode: 'update',
          schemaVersion: '1.0.0',
          schemaSource: 'registry',
          manifests: {
            ociRepository: '',
            helmRelease: '',
            values: { skills: [{ ...skillAt(HEAD)[0] }] },
          },
        }
      : undefined,
    isLoading: false,
  }),
}));
jest.mock('../../hooks/useCommitAgentUpdateDryRun', () => ({
  useCommitAgentUpdateDryRun: (_installation: string, update: unknown) => ({
    result: update ? { skills: [{ ...skillAt(HEAD)[0] }] } : undefined,
    isLoading: false,
    isFetching: false,
  }),
}));
jest.mock('../../hooks/useAgentCommitCheck', () => ({
  ...jest.requireActual('../../hooks/useAgentCommitCheck'),
  useAgentCommitCheck: () => ({ status: 'passed' }),
}));
jest.mock('../../hooks/useHarnessChoices', () => ({
  useHarnessChoices: () => ({
    choices: [
      { name: 'kagent', runtime: 'kagent' },
      { name: 'claude', runtime: 'claude' },
    ],
    platformHarness: 'kagent',
    errors: [],
    isLoading: false,
  }),
}));

// What the page reads besides, which these writes do not turn on.
jest.mock('../../hooks/useAgentApprovalReport', () => ({
  useAgentApprovalReport: () => ({
    status: 'idle',
    tools: [],
    truncated: false,
  }),
}));
jest.mock('../../hooks/useAgentAvatarUrl', () => ({
  useAgentAvatarUrl: () => () =>
    'https://avatars.example/v1/96/pr-reviewer.png',
}));
const NO_SESSIONS: AgentSessionsView = {
  rows: [],
  installation: 'gazelle',
  isLoading: false,
  isNotUserScoped: false,
  isUnavailable: false,
  sessionEnded: false,
  retry: () => {},
  isRetrying: false,
};
jest.mock('../../hooks/useAgentSessions', () => ({
  useAgentSessions: () => NO_SESSIONS,
}));
const NO_STATUS: AgentStatusState = {
  status: undefined,
  isSettling: false,
  isNotFound: false,
  error: null,
};
jest.mock('../../hooks/useAgentStatus', () => ({
  useAgentStatus: () => NO_STATUS,
}));
jest.mock('../../hooks/useCreateSession', () => ({
  useCreateSession: () => ({
    createSession: jest.fn(),
    isCreating: false,
    error: null,
    reset: jest.fn(),
  }),
}));
jest.mock('../ServingProvider', () => ({
  ServingProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useServing: () => ({ servingStateFor: () => undefined }),
}));
jest.mock('./AgentPlainOverview', () => ({
  ...jest.requireActual('./AgentPlainOverview'),
  AgentPlainOverview: () => <div data-testid="agent-overview" />,
}));
jest.mock('../NewSessionDialog', () => ({ NewSessionDialog: () => null }));

const AGENT_PATH = '/customize/agents/gazelle/agent-platform/pr-reviewer';

const AGENT_JSON = {
  apiVersion: 'api.kagent.dev/v1alpha3',
  kind: 'Agent',
  metadata: {
    name: 'pr-reviewer',
    namespace: 'agent-platform',
    generation: 1,
    creationTimestamp: '2026-07-21T09:00:00Z',
    annotations: { 'ui.giantswarm.io/display-name': 'PR reviewer' },
  },
  spec: {
    harnessRef: { name: 'kagent' },
    template: { description: 'Reviews pull requests in depth.' },
  },
  status: {
    observedGeneration: 1,
    conditions: [
      {
        type: 'Ready',
        status: 'True',
        reason: 'RevisionReady',
        message: 'Revision rev-1 is ready',
        lastTransitionTime: '2026-07-31T10:02:00Z',
      },
    ],
  },
};

function response(status: number, body: unknown) {
  return {
    ok: status === 200,
    status,
    statusText: status === 200 ? 'OK' : 'Not Found',
    headers: new Map(),
    json: async () => body,
    text: async () => JSON.stringify(body),
    // The page only touches ok/status/json/text; the rest of Response is unused.
  } as unknown as Response;
}

const proxy = jest.fn(async ({ path }: { path: string }) =>
  path.includes('/agents/pr-reviewer')
    ? response(200, AGENT_JSON)
    : response(404, { kind: 'Status', reason: 'NotFound', code: 404 }),
);

async function renderPage() {
  await renderInTestApp(
    <Routes>
      <Route
        path="/customize/agents/:installation/:namespace/:name/*"
        element={
          <QueryClientProvider>
            <AgentDetailPage />
          </QueryClientProvider>
        }
      />
    </Routes>,
    {
      apis: [[kubernetesApiRef, { proxy }]],
      mountedRoutes: {
        '/customize/agents': agentsRouteRef,
        '/customize/models': modelsRouteRef,
        '/customize/skills': skillsRouteRef,
        '/usage': usageRouteRef,
      },
      initialRouteEntries: [AGENT_PATH],
    },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  mockManagerAgent.value = MANAGED_BY_GIT;
  mockCommitUpdate.mockReset();
  mockCommitDelete.mockReset();
});

describe('AgentDetailPage: a write dialog open when a fresh read withdraws the writes', () => {
  it.each([
    ['Update all skills to latest…', mockCommitUpdate, async () => {}],
    [
      'Change Harness…',
      mockCommitUpdate,
      // The dry run is asked once another Harness is picked.
      () =>
        userEvent.click(screen.getByRole('radio', { name: /Harness claude/ })),
    ],
    ['Delete agent…', mockCommitDelete, async () => {}],
  ])(
    '%s opened as a pull request writes nothing once agent-manager answers unconfirmed, and says why',
    async (action, commit, prepare) => {
      await renderPage();
      await screen.findByRole('heading', { level: 1, name: 'PR reviewer' });

      // An agent applied from git, with the commit capability: a pull request.
      await userEvent.click(
        screen.getByRole('button', { name: 'Agent actions' }),
      );
      await userEvent.click(screen.getByRole('menuitem', { name: action }));
      const dialog = await screen.findByRole('dialog');
      await prepare();
      expect(
        within(dialog).getByRole('button', { name: 'Open pull request' }),
      ).toBeEnabled();

      // A fresh read: the Kustomization the release's labels name is gone.
      act(() => answerGetAgent(UNCONFIRMED));

      expect(
        within(dialog).queryByRole('button', { name: 'Open pull request' }),
      ).toBeNull();
      expect(
        within(dialog).getByText('You can no longer change this agent'),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          /^Flux may apply its release, .* read-only here\.$/,
        ),
      ).toBeInTheDocument();
      expect(commit).not.toHaveBeenCalled();
    },
  );
});

describe('AgentDetailPage: Change Harness', () => {
  it('proposes the change conditioned on the version the page read when the dialog opened', async () => {
    mockManagerAgent.value = { ...MANAGED_BY_GIT, etag: 'W/"opened-on"' };
    mockCommitUpdate.mockResolvedValue({ commit: { pullRequest: 'x' } });
    await renderPage();
    await screen.findByRole('heading', { level: 1, name: 'PR reviewer' });

    await userEvent.click(
      screen.getByRole('button', { name: 'Agent actions' }),
    );
    await userEvent.click(
      screen.getByRole('menuitem', { name: 'Change Harness…' }),
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(
      within(dialog).getByRole('radio', { name: /Harness claude/ }),
    );
    // The page's read refreshes while the dialog is open.
    act(() => answerGetAgent({ ...MANAGED_BY_GIT, etag: 'W/"read-later"' }));
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Open pull request' }),
    );

    expect(mockCommitUpdate).toHaveBeenCalledWith({
      namespace: 'agent-platform',
      name: 'pr-reviewer',
      harness: 'claude',
      etag: 'W/"opened-on"',
    });
  });
});
