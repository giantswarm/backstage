import type { ReactNode } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  MCPServer,
  musterApiRef,
  MusterUnauthorizedError,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';
import { mockPhoneLayout } from '@giantswarm/backstage-plugin-ui-react/testUtils';

import { AGENT_CREATED_STATE_KEY } from '../../hooks/useAgentCreatedHandoff';
import type {
  AgentManagerAgent,
  AgentManagerInfo,
  AgentSkillEntry,
  AgentUpdate,
  CommitAgentResult,
} from '../../lib/agentManager';
import { STALE_AGENT_TITLE } from '../../lib/agentManager';
import { committedTo } from '../../lib/__fixtures__/gitOpsCommit';
import { signInLands } from '@giantswarm/backstage-plugin-muster-react/testUtils';
import {
  musterAgentManagerAgentQueryKey,
  musterCommitAgentUpdateDryRunQueryKey,
} from '../../lib/queryKeys';
import type { PublicOwner } from '../../lib/publicNamespaces';
import { agentsRouteRef } from '../../routes';
import { EditAgentPage } from './EditAgentPage';
import { Harness } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
} from '@giantswarm/backstage-plugin-ui-react';

const HEAD = 'cb1fb768ba1d1b1e62c6e0b32c39a6b4bd3b58a1';
const OTHER = '9f2c1a7e0b4d6c8a2e1f3b5d7c9a1b3d5e7f9a1b';
const REPO = 'https://github.com/giantswarm/agent-skills';

jest.mock('@giantswarm/backstage-plugin-muster-react', () =>
  jest
    .requireActual('@giantswarm/backstage-plugin-muster-react/testUtils')
    .musterWithSignInLands(),
);
jest.mock('../../hooks/useSkillCatalog', () => ({
  useSkillCatalog: () => ({
    privateRepositories: new Set(),
    skills: [
      {
        name: 'PR review',
        description: 'Review pull requests.',
        repoUrl: 'https://github.com/giantswarm/agent-skills',
        path: 'pr-review',
        ref: 'main',
        commit: '9f2c1a7e0b4d6c8a2e1f3b5d7c9a1b3d5e7f9a1b',
      },
      {
        name: 'Incident responder',
        description: 'Triage.',
        repoUrl: 'https://github.com/giantswarm/agent-skills',
        path: 'incident',
        ref: 'main',
        commit: '9f2c1a7e0b4d6c8a2e1f3b5d7c9a1b3d5e7f9a1b',
      },
    ],
    plugins: [],
    isLoading: false,
    error: null,
    hasRepositories: true,
    failedRepositories: [],
    truncated: false,
  }),
}));

/** The workspaces the person's Organizations have on the installation. */
const mockWorkspaceNames = jest.fn<string[], []>(() => []);
jest.mock('../../hooks/useSessionWorkspaces', () => ({
  ...jest.requireActual('../../hooks/useSessionWorkspaces'),
  useSessionWorkspaces: () => ({
    workspaces: mockWorkspaceNames().map(name => ({ name })),
    isLoading: false,
  }),
}));

// The model list as kagent reads it: two in the agent's namespace and one in
// another, which an edit cannot move the agent to.
function modelConfig(name: string, namespace: string, displayName: string) {
  return {
    getName: () => name,
    getNamespace: () => namespace,
    getDisplayName: () => displayName,
    getDisplayNameAnnotation: () => displayName,
    isPersonalChatGptLogin: () => false,
    getModel: () => `${name}-model`,
    getProvider: () => 'Anthropic',
  };
}
jest.mock('../ModelConfigsProvider', () => ({
  ModelConfigsProvider: ({ children }: { children: ReactNode }) => children,
  useModelConfigs: () => ({
    isLoading: false,
    unreachableInstallations: [],
    modelConfigsFor: () => [
      modelConfig('anthropic-main', 'kagent', 'Claude Sonnet'),
      modelConfig('opus-4-7', 'kagent', 'Claude Opus'),
      modelConfig('elsewhere', 'other-team', 'Elsewhere'),
    ],
  }),
}));

// The Tools step has its own suite; here it only hands over to Review, through
// the wizard's own links, and unpicks the organization's connectors as its
// section does.
jest.mock('../NewAgentToolsPage', () => ({
  NewAgentToolsPage: function MockToolsStep() {
    const { useNavigate } = jest.requireActual('react-router-dom');
    const { useAgentWizardLinks } = jest.requireActual('../AgentWizardFrame');
    const { useNewAgentForm } = jest.requireActual('../NewAgentFormProvider');
    const navigate = useNavigate();
    const { review } = useAgentWizardLinks();
    const { setConnectors, setToolset, setApprovalDefault, state } =
      useNewAgentForm();
    return (
      <>
        <button type="button" onClick={() => setConnectors([])}>
          Unpick the organization's connectors
        </button>
        <button
          type="button"
          onClick={() => setToolset([...state.toolset, 'server:pagerduty'])}
        >
          Add PagerDuty
        </button>
        <button type="button" onClick={() => setApprovalDefault('Block')}>
          Default Block
        </button>
        <button type="button" onClick={() => review && navigate(review())}>
          To review
        </button>
      </>
    );
  },
}));
jest.mock('../AgentAvatarPreview', () => ({ AgentAvatarPreview: () => null }));

// The organization whose public namespace the agent's is, where a case names
// one, as agent-manager names it.
let mockPublicOwner: PublicOwner | undefined;
afterEach(() => {
  mockPublicOwner = undefined;
});
// The page renders outside the plugin's providers: the directory reads no
// `get_info`, so it is given the platform's namespace agent-manager names.
jest.mock('../OrganizationDirectoryProvider', () => {
  const actual = jest.requireActual('../OrganizationDirectoryProvider');
  const { withTestPlatformNamespace } = jest.requireActual(
    '../../lib/__fixtures__/organizations',
  );
  return {
    ...actual,
    useOrganizationDirectory: () => {
      const directory = withTestPlatformNamespace(
        actual.useOrganizationDirectory(),
      );
      return mockPublicOwner
        ? { ...directory, publicOwnerOf: () => mockPublicOwner }
        : directory;
    },
  };
});
// The skills step reads the fleet's agents for its Usage filter (T60); the
// filters have their own suite, so here no agent is known.
jest.mock('../AgentsDataProvider', () => ({
  ...jest.requireActual('../AgentsDataProvider'),
  AgentsDataProvider: ({ children }: { children: ReactNode }) => children,
  useAgents: () => ({ rows: [], isLoading: false }),
}));
jest.mock('../CreateAgentAssist', () => ({
  CreateAgentAssist: () => <p>create assist</p>,
}));
jest.mock('../../hooks/useToolsetResolution', () => ({
  useToolsetResolution: () => ({
    tools: [],
    unmatched: [],
    truncated: false,
    isLoading: false,
    status: 'resolved',
  }),
}));
/** The HelmRelease verbs the person may not use on the agent's release. */
let mockDeniedVerbs = new Set<string>();
/** The installation's MCPServer CRs; none unless a test says otherwise. */
let mockServerCrs: unknown[] = [];
// The namespace's Harnesses, which say the edited agent's runtime.
let mockHarnesses: unknown[] = [];
let mockHarnessesLoading = false;
/** Whether the MCPServer CRs are still being read. */
let mockServersLoading = false;
afterEach(() => {
  mockDeniedVerbs = new Set();
  mockServerCrs = [];
  mockServersLoading = false;
  mockHarnesses = [];
  mockHarnessesLoading = false;
});
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useResources: (_clusters: string[], resourceClass: { kind?: string }) => {
    if (resourceClass?.kind === 'Harness') {
      return {
        resources: mockHarnesses,
        isLoading: mockHarnessesLoading,
        errors: [],
      };
    }
    return {
      resources: resourceClass?.kind === 'MCPServer' ? mockServerCrs : [],
      isLoading: resourceClass?.kind === 'MCPServer' && mockServersLoading,
      errors: [],
    };
  },
  useSelfSubjectAccessReview: (
    _cluster: string,
    attributes: { verb: string },
  ) => ({ allowed: !mockDeniedVerbs.has(attributes.verb), isLoading: false }),
}));
// The review fold-out's targeted ModelConfig read: what the agent's model runs.
jest.mock('../../hooks/useUnderlyingModel', () => ({
  ...jest.requireActual('../../hooks/useUnderlyingModel'),
  useUnderlyingModel: (
    _installation: string,
    name: string | undefined,
    namespace: string | undefined,
  ) => (name && namespace ? `${name}-model · Anthropic` : undefined),
}));
jest.mock('@giantswarm/backstage-plugin-ui-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-ui-react'),
  FileView: ({ content, filename }: { content: string; filename: string }) => (
    <pre data-testid={`code-${filename}`}>{content}</pre>
  ),
}));

const PR_REVIEW: AgentSkillEntry = {
  name: 'pr-review',
  path: 'pr-review',
  git: { url: REPO, commit: HEAD },
};
const OCI_SKILL: AgentSkillEntry = {
  name: 'runbooks',
  oci: 'gsoci.azurecr.io/giantswarm/skills/runbooks@sha256:0123456789abcdef',
};

const AGENT: AgentManagerAgent = {
  name: 'pr-reviewer',
  namespace: 'kagent',
  exists: true,
  displayName: 'PR reviewer',
  description: 'Reviews pull requests.',
  systemMessage: 'You review pull requests.',
  modelConfig: 'opus-4-7',
  harness: 'claude-code',
  skills: [PR_REVIEW, OCI_SKILL],
  toolset: ['preset:read-only'],
  ready: true,
  managed: 'helmrelease',
  values: { agent: { name: 'pr-reviewer' } },
};

const GITOPS_AGENT: AgentManagerAgent = { ...AGENT, managed: 'gitops' };

const INFO: Partial<AgentManagerInfo> = {
  capabilities: { create: true, validate: true, commit: false, tags: true },
  harness: { name: 'kagent' },
};

const PULL_REQUEST = 'https://github.com/giantswarm/agents/pull/42';
const ACCESS_PULL_REQUEST = 'https://github.com/giantswarm/agents/pull/43';

type Scenario = {
  agent?: AgentManagerAgent;
  /** What `get_agent` fails with, as agent-manager answers a refused read. */
  getAgentError?: string;
  /** muster's session is not connected to agent-manager: every tool fails. */
  notConnected?: boolean;
  info?: Partial<AgentManagerInfo>;
  violations?: string[];
  approvalPreviewRefusal?: string;
  approvalPreviewUnconfirmed?: boolean;
  approvalPreviewSchemaUnread?: boolean;
  approvalPreviewUnsupported?: boolean;
  /** validate_agent declares no etag or expectedGeneration (agent-manager 4.x). */
  previewTakesNoPrecondition?: boolean;
  /** What `/installations` reports for example; true unless said otherwise. */
  requiresAuth?: boolean;
  /** What the empty commit dry run fails with; it passes otherwise. */
  commitDryRunError?: string;
  /** What the pull request itself is refused with. */
  commitError?: string;
  /** `get_agent` never answers. */
  getAgentPending?: boolean;
  /** What muster's `auth://status` reports for agent-manager. */
  agentManagerAuth?: 'auth_required' | 'connected';
  /**
   * agent-manager and muster with tool approval: the split update tools, the
   * agent's list with its settings, and muster's report of it.
   */
  approval?: boolean;
  /** What get_agent answers after the first read (someone saved meanwhile). */
  agentAfterOpen?: AgentManagerAgent;
  /** What set_agent_approval does: succeed, or throw this. */
  approvalError?: string;
  /** Whether create_agent's schema can be read (`false`: it fails). */
  schemaReadable?: boolean;
};

/** The agent with an exception a GitHub admin granted, on an agent-manager with tool approval. */
const APPROVAL_AGENT: AgentManagerAgent = {
  ...AGENT,
  generation: 7,
  toolset: ['server:github', 'tool:x_github_merge'],
  toolSettings: ['server:github', { 'tool:x_github_merge': 'Allow' }],
  approvalSettings: true,
  grants: [
    {
      entry: 'tool:x_github_merge',
      server: 'github',
      connectorUid: 'uid-github',
      grantedBy: 'dana@example.com',
    },
  ],
};

/** muster's report of that list. */
const APPROVAL_REPORT = [
  {
    name: 'x_github_merge',
    server: 'github',
    kind: 'tool',
    approval: {
      setting: 'allow',
      source: 'agent-exception',
      entry: 'tool:x_github_merge',
      admin: { setting: 'ask', source: 'tool' },
    },
  },
];

// agent-manager's answers in mode `commit`, as they come over MCP (see
// `missingReleaseFile`'s test for the first).
const MISSING_RELEASE_FILE =
  "conflict: conflict: HelmRelease flux-giantswarm/pr-reviewer is not in agent-manager's directory management-clusters/example/extras/agent-manager of giantswarm/giantswarm-management-clusters (no management-clusters/example/extras/agent-manager/pr-reviewer.yaml there): change it in the file that defines it";
const AUTH_REQUIRED =
  'auth_required: commit mode opens the pull request with your GitHub authorization, and this call carries none: connect agent-manager in muster (core_auth_login server=agent-manager), then call again';
const TOKEN_REFUSED =
  'auth_required: GitHub refused your token on get contents (status 404): reconnect agent-manager in muster (core_auth_login server=agent-manager); the App must be installed on the repository and your account allowed to push to it';

function makeMusterApi(scenario: Scenario = {}) {
  const agent = scenario.agent ?? (scenario.approval ? APPROVAL_AGENT : AGENT);
  let reads = 0;
  const callTool = jest.fn(
    async (name: string, args: Record<string, unknown>) => {
      if (scenario.notConnected) {
        throw new Error('server agent-manager not connected');
      }
      switch (name) {
        case 'x_agent-manager_get_info':
          return { ...INFO, ...scenario.info };
        case 'x_agent-manager_get_agent':
          if (scenario.getAgentPending) {
            return new Promise(() => {});
          }
          if (scenario.getAgentError) {
            throw new Error(scenario.getAgentError);
          }
          reads += 1;
          return reads > 1 && scenario.agentAfterOpen
            ? scenario.agentAfterOpen
            : agent;
        case 'x_agent-manager_get_agent_status':
          return { agent: { generation: 3 } };
        case 'x_agent-manager_validate_agent':
          if (args.approval && scenario.approvalPreviewRefusal) {
            return {
              valid: false,
              mode: 'update',
              refused: [scenario.approvalPreviewRefusal],
              errors: [scenario.approvalPreviewRefusal],
              manifests: { ociRepository: '', helmRelease: '', values: {} },
            };
          }
          return {
            valid: !scenario.violations,
            approvalChecked: Boolean(
              args.approval && !scenario.approvalPreviewUnconfirmed,
            ),
            dropped: scenario.approval
              ? [
                  {
                    entry: 'tool:x_github_merge',
                    server: 'github',
                    reason: 'Caller cannot retain this grant.',
                  },
                ]
              : [],
            mode: 'update',
            errors: scenario.violations,
            schemaVersion: '1.0.0',
            schemaSource: 'registry',
            manifests: {
              ociRepository: '',
              helmRelease: '',
              values: { agent: { description: args.description } },
            },
          };
        case 'x_agent-manager_update_agent_access':
        case 'x_agent-manager_set_agent_approval':
          if (
            name === 'x_agent-manager_set_agent_approval' &&
            scenario.approvalError
          ) {
            throw new Error(scenario.approvalError);
          }
          return {
            agent,
            before: {},
            after: {},
            changed: [],
            manifests: { ociRepository: '', helmRelease: '', values: {} },
          };
        case 'x_agent-manager_update_agent':
          if (args.mode === 'commit' && args.dryRun) {
            if (scenario.commitDryRunError) {
              throw new Error(scenario.commitDryRunError);
            }
            return { ...committedTo(), dryRun: true, after: {} };
          }
          if (args.mode === 'commit') {
            if (scenario.commitError) {
              throw new Error(scenario.commitError);
            }
            return committedTo(PULL_REQUEST);
          }
          return {
            agent,
            before: {},
            after: {},
            changed: ['agent.description'],
            manifests: { ociRepository: '', helmRelease: '', values: {} },
            requestedBy: 'admin@lab.local',
          };
        default:
          throw new Error(`unexpected tool ${name}`);
      }
    },
  );
  const listServers = jest.fn(async () => ({
    mcpServers: [{ name: 'agent-manager' }],
  }));
  const filterTools = jest.fn(
    async (options: { agentTools?: unknown; toolset?: string[] }) => ({
      total: 0,
      filtered_count: 0,
      truncated: false,
      tools: scenario.approval && options.agentTools ? APPROVAL_REPORT : [],
      presets: [],
      ...(scenario.approval &&
        (options.agentTools || options.toolset) && {
          toolset: options.toolset ?? [],
        }),
      ...(scenario.approval && options.agentTools
        ? { agentTools: { entries: [], settings: [] } }
        : {}),
    }),
  );
  const describeTool = jest.fn(async (name: string) => {
    if (
      scenario.schemaReadable === false ||
      (scenario.approvalPreviewSchemaUnread &&
        name === 'x_agent-manager_validate_agent')
    ) {
      throw new Error('muster answered 503');
    }
    if (scenario.approval) {
      return {
        name,
        inputSchema: {
          properties: {
            tools: {},
            default: {},
            connectors: {},
            ...(!scenario.approvalPreviewUnsupported && { approval: {} }),
            // validate_agent before etag (agent-manager 4.x) declares neither.
            ...(name === 'x_agent-manager_validate_agent' &&
              !scenario.previewTakesNoPrecondition && {
                etag: {},
                expectedGeneration: {},
              }),
          },
        },
      };
    }
    throw new Error(`Tool not found: ${name}`);
  });
  const listInstallations = jest.fn(async () => ({
    installations: [
      { name: 'example', requiresAuth: scenario.requiresAuth ?? true },
    ],
  }));
  return {
    api: {
      callTool,
      listServers,
      filterTools,
      describeTool,
      listInstallations,
      getAuthStatus: jest.fn(async () => ({
        servers: [
          {
            name: 'agent-manager',
            status: scenario.agentManagerAuth ?? 'connected',
          },
        ],
      })),
    } as unknown as MusterApi,
    callTool,
  };
}

const BASE = '/customize/agents/example/kagent/pr-reviewer/edit';

function DetailProbe() {
  const location = useLocation();
  const handoff = (location.state as Record<string, unknown> | null)?.[
    AGENT_CREATED_STATE_KEY
  ];
  return (
    <>
      <p>
        agent detail
        {handoff ? ` after ${(handoff as { action: string }).action}` : ''}
      </p>
      <Link to={BASE}>Edit again</Link>
    </>
  );
}

async function renderEdit(
  path: string,
  scenario: Scenario = {},
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
) {
  const { api, callTool } = makeMusterApi(scenario);
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, api],
        [externalUrlConsentApiRef, new ExternalUrlConsentManager(jest.fn())],
      ]}
    >
      <QueryClientProvider client={queryClient}>
        <PageHeaderActionsProvider>
          <Routes>
            <Route
              path="/customize/agents/:installation/:namespace/:name/edit/*"
              element={<EditAgentPage />}
            />
            <Route
              path="/customize/agents/:installation/:namespace/:name"
              element={<DetailProbe />}
            />
          </Routes>
        </PageHeaderActionsProvider>
      </QueryClientProvider>
    </TestApiProvider>,
    {
      initialRouteEntries: [path],
      mountedRoutes: { '/customize/agents': agentsRouteRef },
    },
  );
  return { callTool, queryClient };
}

/** Changes what the agent is for, then walks Skills and Tools to Review. */
async function changeDescriptionAndReview(
  user: ReturnType<typeof userEvent.setup>,
) {
  const description = await screen.findByLabelText(/^What is it for\?/);
  await user.clear(description);
  await user.type(description, 'Reviews every pull request.');
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('checkbox', { name: 'Skill PR review' });
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await user.click(await screen.findByRole('button', { name: 'To review' }));
  await screen.findByRole('heading', { name: 'Check and save' });
}

function callsOf(callTool: jest.Mock, tool: string) {
  return callTool.mock.calls.filter(([name]) => name === tool);
}

/** A connector muster signs in to per session, as `grafana-cloud` is. */
function grafanaCloud() {
  return new MCPServer(
    {
      apiVersion: 'muster.giantswarm.io/v1alpha1',
      kind: 'MCPServer',
      metadata: {
        name: 'grafana-cloud',
        namespace: 'agent-platform',
        annotations: { 'ui.giantswarm.io/display-name': 'Grafana Cloud' },
      },
      spec: { type: 'streamable-http', auth: { type: 'oauth' } },
    } as never,
    'example',
  );
}

describe('EditAgentPage', () => {
  it('opens the create wizard prefilled from the agent, its fixed parts shown, not offered', async () => {
    await renderEdit(BASE);

    // The wizard, once the agent is read; its frame says it is an edit.
    expect(await screen.findByLabelText(/^Name/)).toHaveValue('PR reviewer');
    expect(
      screen.getByRole('heading', { name: 'Edit agent' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Customize / Agents / PR reviewer'),
    ).toBeInTheDocument();
    // The document title names the agent, like the skill edit frames.
    await waitFor(() =>
      expect(document.title).toBe('Edit PR reviewer · Agents'),
    );
    expect(screen.getByLabelText(/^What is it for\?/)).toHaveValue(
      'Reviews pull requests.',
    );
    expect(screen.getByLabelText(/^Instructions/)).toHaveValue(
      'You review pull requests.',
    );
    // No Swarm Operator assist and no installation picker: it is an edit.
    expect(screen.queryByText('create assist')).not.toBeInTheDocument();

    // More options: the agent's model preselected, only its namespace's
    // models offered; its technical name and runtime fixed.
    expect(screen.getByText(/Runs on Claude Opus/)).toBeInTheDocument();
    const modelHint = screen.getByRole('button', {
      name: 'Model details for Claude Opus',
    });
    // A bui tooltip opens on keyboard focus: a key press sets the modality.
    await userEvent.keyboard('{Shift}');
    act(() => modelHint.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'opus-4-7-model · Anthropic',
    );
    expect(
      screen.getByRole('radio', { name: 'Select model Claude Opus' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('radio', { name: 'Select model Claude Opus' }),
    ).toHaveTextContent('opus-4-7-model · Anthropic');
    expect(
      screen.queryByRole('radio', { name: 'Select model Elsewhere' }),
    ).not.toBeInTheDocument();
    // The locked technical name is shown under the name, stated once.
    expect(screen.queryByLabelText(/^Technical name/)).not.toBeInTheDocument();
    expect(
      screen.getByText((_, element) =>
        Boolean(
          element?.tagName === 'P' &&
          /^Its technical name is \S+; it cannot be changed\.$/.test(
            element.textContent ?? '',
          ),
        ),
      ),
    ).toBeInTheDocument();
    const runtime = screen.getByRole('list', { name: 'Runtime' });
    expect(runtime).toHaveTextContent('Harness claude-code');
    expect(within(runtime).queryByRole('radio')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "What runs the agent. Change it with Change Harness in the Agent actions menu on the agent's page.",
      ),
    ).toBeInTheDocument();
  });

  it('shows the skills step with the agent’s pins and the skills from elsewhere', async () => {
    await renderEdit(`${BASE}/skills`);

    const card = await screen.findByRole('checkbox', {
      name: 'Skill PR review',
    });
    expect(card).toHaveAttribute('aria-checked', 'true');
    // At its pin, with where the branch is now.
    expect(card).toHaveTextContent(
      `pinned at ${HEAD.slice(0, 7)} · main is at ${OTHER.slice(0, 7)}`,
    );
    expect(
      screen.getByRole('checkbox', { name: 'Skill Incident responder' }),
    ).toHaveAttribute('aria-checked', 'false');
    const kept = screen.getByRole('list', { name: 'Skills from elsewhere' });
    expect(within(kept).getByText('runbooks')).toBeInTheDocument();
  });

  describe('the egress of an agent on a coding Harness', () => {
    // agent-manager wrote the platform's origins as the agent's egress.
    const PLATFORM_ORIGINS = ['https://github.com', 'https://api.github.com'];
    const CODING_AGENT: AgentManagerAgent = {
      ...AGENT,
      egress: PLATFORM_ORIGINS,
    };
    const harnessOf = (runtime: string) =>
      new Harness(
        {
          apiVersion: 'api.kagent.dev/v1alpha3',
          kind: 'Harness',
          metadata: { name: 'claude-code', namespace: 'kagent' },
          spec: {
            [runtime]: {},
            workload: { image: 'registry.example/claude@sha256:0123' },
          },
        } as never,
        'example',
      );
    // Technical details, folded: its terms are in the document all the same.
    const technical = () =>
      screen.getByText('Technical details').closest('details')!;
    const hasItem = (label: string) =>
      within(technical()).queryByText(label, { exact: true }) !== null;

    it('lists no Extra egress on a review opened directly, as after a reload', async () => {
      mockHarnesses = [harnessOf('claude')];
      await renderEdit(`${BASE}/review`, { agent: CODING_AGENT });
      await screen.findByText('Nothing changed yet.');

      expect(hasItem('Harness')).toBe(true);
      expect(hasItem('Extra egress')).toBe(false);
      expect(technical()).not.toHaveTextContent('https://github.com');
    });

    it('lists no Extra egress while the Harnesses are read', async () => {
      mockHarnessesLoading = true;
      await renderEdit(`${BASE}/review`, { agent: CODING_AGENT });
      await screen.findByText('Nothing changed yet.');

      expect(hasItem('Harness')).toBe(true);
      expect(hasItem('Extra egress')).toBe(false);
    });

    it('lists the Extra egress of an agent on the kagent runtime', async () => {
      mockHarnesses = [harnessOf('kagent')];
      await renderEdit(`${BASE}/review`, { agent: CODING_AGENT });
      await screen.findByText('Nothing changed yet.');

      expect(hasItem('Extra egress')).toBe(true);
      expect(technical()).toHaveTextContent(
        'https://github.com, https://api.github.com',
      );
    });
  });

  it('reviews an untouched agent as no change, with Save changes locked', async () => {
    const { callTool } = await renderEdit(`${BASE}/review`);

    expect(await screen.findByText('Nothing changed yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(callsOf(callTool, 'x_agent-manager_validate_agent')).toHaveLength(0);
    // Reached without step 1: the fold-out still names the model the agent's
    // ModelConfig runs, beside the ModelConfig itself (PO decision L6).
    const underlying = screen.getByText('Underlying model').parentElement;
    expect(underlying).toHaveTextContent('opus-4-7-model · Anthropic');
  });

  it('summarises the review in words, the Harness and selectors only under Technical details', async () => {
    await renderEdit(`${BASE}/review`);
    await screen.findByText('Nothing changed yet.');
    const summary = screen.getByLabelText('Summary');
    const row = (label: string) =>
      within(summary).queryByText(label, { selector: 'dt' })
        ?.nextElementSibling;

    expect(row('Tools')).toHaveTextContent('Read-only tools');
    expect(summary).not.toHaveTextContent('preset:');
    // A Harness known by its name alone has no title: no raw name outside.
    expect(row('Runtime')).toBeUndefined();
    expect(summary).not.toHaveTextContent('claude-code');
    const harness = screen.getByText('Harness').parentElement;
    expect(harness).toHaveTextContent('claude-code');
    expect(harness?.closest('details')).not.toBeNull();
  });

  it('calls the platform Harness by the runtime field’s mark', async () => {
    await renderEdit(`${BASE}/review`, {
      agent: { ...AGENT, harness: 'kagent' },
    });
    await screen.findByText('Nothing changed yet.');

    expect(
      screen.getByText('Runtime', { selector: 'dt' }).nextElementSibling,
    ).toHaveTextContent('Platform default');
  });

  // The save's refusal is the mutation's, kept until the next write: once
  // the sign-in lands it goes, and Save is the person's to press again.
  it('clears the connect step of a refused save once the sign-in lands', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE);
    const scripted = callTool.getMockImplementation()!;
    callTool.mockImplementation(async (name, args) => {
      if (name === 'x_agent-manager_update_agent' && !args.dryRun) {
        throw new MusterUnauthorizedError(
          "auth_required: server 'agent-manager' requires authentication; sign in to it to use its tools.",
          'server_sign_in_required',
          'agent-manager',
          'example',
        );
      }
      return scripted(name, args);
    });

    await changeDescriptionAndReview(user);
    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    expect(
      await screen.findByText('Sign in to agent-manager'),
    ).toBeInTheDocument();

    await signInLands();

    await waitFor(() =>
      expect(
        screen.queryByText('Sign in to agent-manager'),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it('saves only what changed through update_agent and hands over to the agent’s page', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE);

    await changeDescriptionAndReview(user);

    const changes = await screen.findByRole('list', { name: 'Changed fields' });
    expect(within(changes).getAllByRole('listitem')).toHaveLength(1);
    expect(within(changes).getByText("What it's for")).toBeInTheDocument();
    // The dry run of exactly that change, in mode apply.
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toBeEnabled(),
    );
    const [, dryRunArgs] = callsOf(
      callTool,
      'x_agent-manager_validate_agent',
    )[0];
    expect(dryRunArgs).toMatchObject({
      namespace: 'kagent',
      name: 'pr-reviewer',
      description: 'Reviews every pull request.',
    });
    expect(dryRunArgs).not.toHaveProperty('skills');
    expect(dryRunArgs).not.toHaveProperty('toolset');

    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(
      await screen.findByText('agent detail after updated'),
    ).toBeInTheDocument();
    const [, written] = callsOf(callTool, 'x_agent-manager_update_agent')[0];
    expect(written).toEqual({
      namespace: 'kagent',
      name: 'pr-reviewer',
      description: 'Reviews every pull request.',
    } satisfies AgentUpdate);
  });

  it("sends the organization's connectors only when they changed, and [] once all are unpicked", async () => {
    const agent = { ...AGENT, connectors: ['jira'] };
    const user = userEvent.setup();
    const untouched = await renderEdit(BASE, { agent });

    await changeDescriptionAndReview(user);
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('agent detail after updated');
    expect(
      callsOf(untouched.callTool, 'x_agent-manager_update_agent')[0][1],
    ).not.toHaveProperty('connectors');

    // Edit again: unpick them on the Tools step.
    await user.click(screen.getByRole('link', { name: 'Edit again' }));
    await user.click(await screen.findByRole('button', { name: 'Continue' }));
    await screen.findByRole('checkbox', { name: 'Skill PR review' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(
      await screen.findByRole('button', {
        name: "Unpick the organization's connectors",
      }),
    );
    await user.click(screen.getByRole('button', { name: 'To review' }));
    const changes = await screen.findByRole('list', { name: 'Changed fields' });
    expect(
      within(changes).getByText(
        "Connectors with the organization's credential",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('agent detail after updated');
    const writes = callsOf(untouched.callTool, 'x_agent-manager_update_agent');
    expect(writes[writes.length - 1][1]).toEqual({
      namespace: 'kagent',
      name: 'pr-reviewer',
      connectors: [],
    } satisfies AgentUpdate);
  });

  it('gives an agent whose connector needs a sign-in the tool to start it, shown in the review', async () => {
    mockServerCrs = [grafanaCloud()];
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      agent: { ...AGENT, toolset: ['server:grafana-cloud'] },
    });

    await changeDescriptionAndReview(user);

    const changes = await screen.findByRole('list', { name: 'Changed fields' });
    expect(within(changes).getAllByRole('listitem')).toHaveLength(2);
    const tools = within(changes).getByText('Tools').closest('li');
    expect(tools).toHaveTextContent(
      'Adds core_auth_login, which lets the agent start the sign-in to Grafana Cloud.',
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toBeEnabled(),
    );
    const [, dryRunArgs] = callsOf(
      callTool,
      'x_agent-manager_validate_agent',
    ).at(-1)!;
    expect(dryRunArgs).toMatchObject({
      toolset: ['server:grafana-cloud', 'tool:core_auth_login'],
    });

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText('agent detail after updated'),
    ).toBeInTheDocument();
    const [, written] = callsOf(callTool, 'x_agent-manager_update_agent')[0];
    expect(written).toEqual({
      namespace: 'kagent',
      name: 'pr-reviewer',
      description: 'Reviews every pull request.',
      toolset: ['server:grafana-cloud', 'tool:core_auth_login'],
    } satisfies AgentUpdate);
  });

  it('reviews an agent that already has the sign-in tool its connector needs as no change', async () => {
    mockServerCrs = [grafanaCloud()];
    await renderEdit(`${BASE}/review`, {
      agent: {
        ...AGENT,
        // Saved anywhere in the list, as another client may have put it.
        toolset: ['tool:core_auth_login', 'server:grafana-cloud'],
      },
    });

    expect(await screen.findByText('Nothing changed yet.')).toBeInTheDocument();
  });

  it('takes the sign-in tool away once no connector of the agent needs it', async () => {
    mockServerCrs = [grafanaCloud()];
    const { callTool } = await renderEdit(`${BASE}/review`, {
      agent: {
        ...AGENT,
        toolset: ['tool:x_docs_search', 'tool:core_auth_login'],
      },
    });

    const changes = await screen.findByRole('list', { name: 'Changed fields' });
    expect(within(changes).getByText('Tools').closest('li')).toHaveTextContent(
      'Removes core_auth_login: no connector in the toolset needs it any more.',
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toBeEnabled(),
    );
    const [, dryRunArgs] = callsOf(
      callTool,
      'x_agent-manager_validate_agent',
    ).at(-1)!;
    expect(dryRunArgs).toMatchObject({ toolset: ['tool:x_docs_search'] });
  });

  it('holds Save while it is still read whether a connector needs the sign-in tool', async () => {
    mockServerCrs = [grafanaCloud()];
    mockServersLoading = true;
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      agent: { ...AGENT, toolset: ['server:grafana-cloud'] },
    });

    await changeDescriptionAndReview(user);

    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(callsOf(callTool, 'x_agent-manager_validate_agent')).toHaveLength(0);
  });

  it('opens an agent whose connector needs a sign-in without counting the added tool as the person’s change', async () => {
    mockServerCrs = [grafanaCloud()];
    const user = userEvent.setup();
    await renderEdit(BASE, {
      agent: { ...AGENT, toolset: ['server:grafana-cloud'] },
    });

    await screen.findByLabelText(/^What is it for\?/);
    await user.click(screen.getByRole('link', { name: 'Cancel' }));

    expect(await screen.findByText('agent detail')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  describe('the default workspace', () => {
    afterEach(() => mockWorkspaceNames.mockReturnValue([]));

    async function pickDefault(
      user: ReturnType<typeof userEvent.setup>,
      option: RegExp,
    ) {
      await screen.findByLabelText(/^What is it for\?/);
      await user.click(screen.getByText('More options'));
      await user.click(
        await screen.findByRole('button', { name: /Default workspace/ }),
      );
      await user.click(await screen.findByRole('option', { name: option }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await screen.findByRole('checkbox', { name: 'Skill PR review' });
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(
        await screen.findByRole('button', { name: 'To review' }),
      );
      await screen.findByRole('heading', { name: 'Check and save' });
    }

    it('sets one of the environment’s workspaces, in the agent’s namespace', async () => {
      mockWorkspaceNames.mockReturnValue(['platform-mcp', 'platform-mix']);
      const user = userEvent.setup();
      const { callTool } = await renderEdit(BASE, {
        info: { ...INFO, capabilities: { defaultWorkspace: true } },
      });

      await pickDefault(user, /^platform-mix$/);

      const changes = await screen.findByRole('list', {
        name: 'Changed fields',
      });
      expect(
        within(changes).getByText('Default workspace'),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Save changes' }),
        ).toBeEnabled(),
      );
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      await screen.findByText('agent detail after updated');
      const [, written] = callsOf(callTool, 'x_agent-manager_update_agent')[0];
      expect(written).toEqual({
        namespace: 'kagent',
        name: 'pr-reviewer',
        defaultWorkspace: 'kagent/platform-mix',
      } satisfies AgentUpdate);
    });

    it('removes the default, offered even when it is no longer listed', async () => {
      mockWorkspaceNames.mockReturnValue(['platform-mcp']);
      const user = userEvent.setup();
      const { callTool } = await renderEdit(BASE, {
        agent: { ...AGENT, defaultWorkspace: 'kagent/gone' },
        info: { ...INFO, capabilities: { defaultWorkspace: true } },
      });

      await screen.findByLabelText(/^What is it for\?/);
      expect(
        screen.getByText('More options').closest('summary'),
      ).toHaveTextContent(/default workspace gone/);
      await pickDefault(user, /^No default workspace$/);

      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Save changes' }),
        ).toBeEnabled(),
      );
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      await screen.findByText('agent detail after updated');
      const [, written] = callsOf(callTool, 'x_agent-manager_update_agent')[0];
      expect(written).toEqual({
        namespace: 'kagent',
        name: 'pr-reviewer',
        defaultWorkspace: '',
      } satisfies AgentUpdate);
    });

    it('is not offered where agent-manager does not start sessions in a default', async () => {
      mockWorkspaceNames.mockReturnValue(['platform-mcp']);
      await renderEdit(BASE);
      await screen.findByLabelText(/^What is it for\?/);
      expect(
        screen.queryByRole('button', { name: /Default workspace/ }),
      ).not.toBeInTheDocument();
    });
  });

  it('keeps the agent’s tags and an added one on the review, through the dry run', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      agent: { ...AGENT, tags: ['review'] },
    });

    const tags = await screen.findByRole('textbox', { name: /^Tags/ });
    await user.type(tags, 'go');
    // Leaving the field with Continue adds what is typed.
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('checkbox', { name: 'Skill PR review' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'To review' }));
    await screen.findByRole('heading', { name: 'Check and save' });

    const tagsRow = () =>
      within(screen.getByLabelText('Summary')).getByText('Tags', {
        selector: 'dt',
      }).nextElementSibling;
    expect(tagsRow()).toHaveTextContent('review, go');
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toBeEnabled(),
    );
    expect(tagsRow()).toHaveTextContent('review, go');
    const [, dryRunArgs] = callsOf(
      callTool,
      'x_agent-manager_validate_agent',
    )[0];
    expect(dryRunArgs).toMatchObject({ tags: ['review', 'go'] });
  });

  it('says None for tags all removed, and sends the empty list', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      agent: { ...AGENT, tags: ['review'] },
    });

    const tags = await screen.findByRole('grid', { name: 'Tags' });
    await user.click(
      within(within(tags).getByRole('row', { name: /review/ })).getByRole(
        'button',
      ),
    );
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('checkbox', { name: 'Skill PR review' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'To review' }));
    await screen.findByRole('heading', { name: 'Check and save' });

    expect(
      within(screen.getByLabelText('Summary')).getByText('Tags', {
        selector: 'dt',
      }).nextElementSibling,
    ).toHaveTextContent('None');
    await waitFor(() =>
      expect(
        callsOf(callTool, 'x_agent-manager_validate_agent'),
      ).not.toHaveLength(0),
    );
    const [, dryRunArgs] = callsOf(
      callTool,
      'x_agent-manager_validate_agent',
    )[0];
    expect(dryRunArgs).toMatchObject({ tags: [] });
  });

  it('offers no Tags field and sends no tags where agent-manager takes none', async () => {
    await renderEdit(BASE, {
      agent: { ...AGENT, tags: ['review'] },
      info: { ...INFO, capabilities: { tags: false } },
    });

    await screen.findByRole('button', { name: 'Continue' });
    expect(
      screen.queryByRole('textbox', { name: /^Tags/ }),
    ).not.toBeInTheDocument();
  });

  it('goes on past step 1 with more than 50 tags written elsewhere, left as they are', async () => {
    const user = userEvent.setup();
    await renderEdit(BASE, {
      agent: {
        ...AGENT,
        tags: Array.from({ length: 51 }, (_, index) => `tag-${index}`),
      },
      info: { ...INFO, capabilities: { tags: false } },
    });

    await changeDescriptionAndReview(user);

    expect(
      screen.getByRole('heading', { name: 'Check and save' }),
    ).toBeInTheDocument();
  });

  it('leaves an untouched edit without asking', async () => {
    const user = userEvent.setup();
    await renderEdit(BASE);

    await screen.findByLabelText(/^What is it for\?/);
    await user.click(screen.getByRole('link', { name: 'Cancel' }));

    expect(await screen.findByText('agent detail')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks before Close or Cancel discards a change, on any step', async () => {
    const user = userEvent.setup();
    await renderEdit(BASE);

    await changeDescriptionAndReview(user);
    await user.click(screen.getByRole('link', { name: 'Close' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Discard your changes?');
    await user.click(
      within(dialog).getByRole('button', { name: 'Keep editing' }),
    );
    expect(
      screen.getByRole('heading', { name: 'Check and save' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Discard changes',
      }),
    );
    expect(await screen.findByText('agent detail')).toBeInTheDocument();
  });

  it('reopens on the saved values, not a cached pre-save reading', async () => {
    // Live round 2 (R2): opening the wizard straight after a save prefilled the
    // pre-save description, and a second save would have diffed against it.
    // agent-manager's read can lag its own write for a moment, so the reading
    // taken as the save lands may still be the old one; the reopened wizard
    // must read the agent again rather than seed from that.
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE);
    let current = AGENT;
    let lagging = false;
    const scripted = callTool.getMockImplementation()!;
    callTool.mockImplementation(async (name, args) => {
      if (name === 'x_agent-manager_update_agent') {
        lagging = true;
        current = { ...AGENT, description: args.description as string };
      }
      if (name === 'x_agent-manager_get_agent') {
        if (lagging) {
          lagging = false;
          return AGENT;
        }
        return current;
      }
      return scripted(name, args);
    });

    await changeDescriptionAndReview(user);
    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await screen.findByText('agent detail after updated');

    await user.click(screen.getByRole('link', { name: 'Edit again' }));

    await waitFor(() =>
      expect(screen.getByLabelText(/^What is it for\?/)).toHaveValue(
        'Reviews every pull request.',
      ),
    );
    // And the next save diffs against the saved values: nothing changed yet.
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('checkbox', { name: 'Skill PR review' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'To review' }));
    expect(await screen.findByText('Nothing changed yet.')).toBeInTheDocument();
  });

  it('shows agent-manager’s refusal and keeps Save changes locked', async () => {
    const user = userEvent.setup();
    await renderEdit(BASE, { violations: ['agent.description: too long'] });

    await changeDescriptionAndReview(user);

    expect(
      await screen.findByText('This change cannot be saved'),
    ).toBeInTheDocument();
    expect(screen.getByText('agent.description: too long')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it.each([
    [{}, {}],
    [
      { etag: 'W/"pr-reviewer-7"', generation: 7 },
      { etag: 'W/"pr-reviewer-7"' },
    ],
    [{ generation: 7 }, { expectedGeneration: 7 }],
  ])(
    'proposes the change as a pull request with the precondition it read: %j',
    async (read, sent) => {
      const user = userEvent.setup();
      const { callTool } = await renderEdit(BASE, {
        agent: { ...GITOPS_AGENT, ...read },
        info: { ...INFO, capabilities: { commit: true } },
      });

      await changeDescriptionAndReview(user);
      const propose = await screen.findByRole('button', {
        name: 'Propose changes as pull request',
      });
      await waitFor(() => expect(propose).toBeEnabled());
      await user.click(propose);

      expect(
        await screen.findByRole('button', { name: 'Proposed' }),
      ).toBeDisabled();
      const [, written] = callsOf(
        callTool,
        'x_agent-manager_update_agent',
      ).find(([, args]) => !args.dryRun)!;
      expect(written).toEqual({
        namespace: 'kagent',
        name: 'pr-reviewer',
        mode: 'commit',
        description: 'Reviews every pull request.',
        ...sent,
      });
    },
  );

  it('keeps the pull-request footer to one row at phone width', async () => {
    const layout = mockPhoneLayout();
    try {
      const user = userEvent.setup();
      await renderEdit(BASE, {
        agent: GITOPS_AGENT,
        info: { ...INFO, capabilities: { commit: true } },
      });

      // The title over its context, the step strip one line.
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Edit agent' }),
      ).toBeInTheDocument();
      expect(
        await screen.findByText(/^Step 1 of \d · Details$/),
      ).toBeInTheDocument();

      await changeDescriptionAndReview(user);
      const footer = screen.getByRole('contentinfo');
      const propose = await within(footer).findByRole('button', {
        name: 'Propose as pull request',
      });
      expect(
        within(footer).getByRole('button', { name: 'Back' }),
      ).not.toHaveTextContent('Back');
      await waitFor(() => expect(propose).toBeEnabled());
    } finally {
      layout.restore();
    }
  });

  it('has no form for an agent applied from git without the commit capability', async () => {
    await renderEdit(BASE, { agent: GITOPS_AGENT });

    expect(
      await screen.findByText('This agent cannot be edited from here'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
  });

  it('has no form, nor a pull request, for an agent whose Flux labels agent-manager cannot confirm', async () => {
    const { callTool } = await renderEdit(BASE, {
      agent: { ...AGENT, managed: 'unconfirmed' },
      info: { ...INFO, capabilities: { commit: true } },
    });

    expect(
      await screen.findByText('This agent cannot be edited from here'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Flux may apply its release, .* read-only here\.$/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
    // Not even the pull request's dry run.
    expect(callsOf(callTool, 'x_agent-manager_update_agent')).toHaveLength(0);
  });

  it('has no form for a person who may not update the agent’s release, and says whose role may', async () => {
    mockDeniedVerbs = new Set(['update']);
    await renderEdit(BASE);

    expect(
      await screen.findByText('You cannot change this agent'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/needs the agent-platform:editor role/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
  });

  it('names the admins of the organization that shares a public agent as who may change it', async () => {
    mockDeniedVerbs = new Set(['update']);
    mockPublicOwner = { organization: 'quince', member: false };
    await renderEdit(BASE);

    expect(
      await screen.findByText('You cannot change this agent'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Changing the agents that the quince organization shares with everyone is up to its admins. Ask one of them.',
      ),
    ).toBeInTheDocument();
  });

  it('refuses a person who may not update the agent’s release, rather than reporting the read their role does not allow', async () => {
    // agent-platform:user may not get HelmReleases, so agent-manager's
    // get_agent fails as them before the page knows the agent.
    mockDeniedVerbs = new Set(['update']);
    await renderEdit(BASE, {
      getAgentError:
        'get helmrelease kagent/pr-reviewer: helmreleases.helm.toolkit.fluxcd.io "pr-reviewer" is forbidden: User "oidc:alice@lab.local" cannot get resource "helmreleases"',
    });

    expect(
      await screen.findByText('You cannot change this agent'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Changing the agents of the platform needs the agent-platform:editor role/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('agent-manager could not read this agent'),
    ).not.toBeInTheDocument();
  });

  it('asks to connect to agent-manager first where muster is not connected, whatever the access review says', async () => {
    mockDeniedVerbs = new Set(['update']);
    await renderEdit(BASE, { notConnected: true });

    // Not muster's request for a sign-in: its answer stays in sight.
    expect(
      await screen.findByText(/server agent-manager not connected/),
    ).toBeInTheDocument();
    expect(screen.getByText('Connect to agent-manager')).toBeInTheDocument();
    expect(
      screen.queryByText('You cannot change this agent'),
    ).not.toBeInTheDocument();
  });

  // A read, not a write: muster's status moving to connected reads every
  // muster query again (`useServerSignIn`), this one with them.
  it('opens the form once the sign-in lands, from the status alone', async () => {
    const scenario: Scenario = {
      notConnected: true,
      agentManagerAuth: 'auth_required',
    };
    const { queryClient } = await renderEdit(BASE, scenario);
    expect(
      await screen.findByText('Connect to agent-manager'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible(),
    );

    // Signed in, here or in another tab: the status read says so.
    scenario.notConnected = false;
    scenario.agentManagerAuth = 'connected';
    await act(() =>
      queryClient.invalidateQueries({
        queryKey: ['muster', 'auth-status', 'example'],
      }),
    );

    expect(await screen.findByLabelText(/^Name/)).toBeInTheDocument();
    expect(
      screen.queryByText('Connect to agent-manager'),
    ).not.toBeInTheDocument();
  });

  it('has no form, and says why, where muster runs under its shared identity', async () => {
    const { callTool } = await renderEdit(BASE, { requiresAuth: false });

    expect(
      await screen.findByText('This agent cannot be edited from here'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /muster on example has no per-user sign-in in this portal/i,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
    // Nothing is asked of agent-manager: muster-backend would refuse it.
    expect(callTool).not.toHaveBeenCalled();
  });

  describe('an agent applied from git, before the form', () => {
    const COMMIT: Scenario = {
      agent: GITOPS_AGENT,
      info: { ...INFO, capabilities: { commit: true } },
    };
    const commitDryRuns = (callTool: jest.Mock) =>
      callsOf(callTool, 'x_agent-manager_update_agent').filter(
        ([, args]) => args.dryRun,
      );

    it('opens the form once agent-manager says it can open the pull request', async () => {
      const { callTool } = await renderEdit(BASE, COMMIT);

      expect(await screen.findByLabelText(/^Name/)).toBeInTheDocument();
      // The empty commit dry run: nothing to change, nothing written.
      expect(commitDryRuns(callTool)).toEqual([
        [
          'x_agent-manager_update_agent',
          {
            namespace: 'kagent',
            name: 'pr-reviewer',
            mode: 'commit',
            dryRun: true,
          },
          'example',
        ],
      ]);
    });

    it('keeps reading the agent while agent-manager is asked', async () => {
      // A cached reading says the agent is applied from git, so the check is
      // asked while get_agent is still out.
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      queryClient.setQueryData(
        musterAgentManagerAgentQueryKey('example', 'kagent', 'pr-reviewer'),
        GITOPS_AGENT,
      );
      const { callTool } = await renderEdit(
        BASE,
        { ...COMMIT, getAgentPending: true },
        queryClient,
      );

      expect(await screen.findByText('Reading the agent…')).toBeInTheDocument();
      await waitFor(() => expect(commitDryRuns(callTool)).toHaveLength(1));
      expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
    });

    it('does not open the form on an answer cached before the page', async () => {
      // An earlier visit, or the Delete dialog, found the pull request
      // possible; the repository has changed since.
      // Trusted for a minute, as the plugin's client trusts an entry.
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
      });
      queryClient.setQueryData(
        musterCommitAgentUpdateDryRunQueryKey(
          'example',
          JSON.stringify({ namespace: 'kagent', name: 'pr-reviewer' }),
        ),
        { skills: undefined },
      );
      await renderEdit(
        BASE,
        { ...COMMIT, commitDryRunError: MISSING_RELEASE_FILE },
        queryClient,
      );

      expect(
        await screen.findByRole('heading', {
          name: 'This agent cannot be edited here',
        }),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
    });

    it('has no form for an agent defined outside agent-manager’s directory, and says where to change it', async () => {
      const user = userEvent.setup();
      await renderEdit(BASE, {
        ...COMMIT,
        commitDryRunError: MISSING_RELEASE_FILE,
      });

      expect(
        await screen.findByRole('heading', {
          name: 'This agent cannot be edited here',
        }),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
      expect(
        screen.getByText(
          /^This agent is defined in Git outside the directory the portal writes to\. Change it in the file that defines it in/,
        ),
      ).toHaveTextContent(
        'in giantswarm/giantswarm-management-clusters (opens in a new tab).',
      );
      // Only what agent-manager reports is linked: the repository, never a
      // guess at where the release is defined.
      expect(
        screen.getByRole('link', {
          name: 'giantswarm/giantswarm-management-clusters (opens in a new tab)',
        }),
      ).toHaveAttribute(
        'href',
        'https://github.com/giantswarm/giantswarm-management-clusters',
      );
      // What agent-manager checked is technical: folded away.
      expect(
        screen.getByText(
          'management-clusters/example/extras/agent-manager/pr-reviewer.yaml',
        ),
      ).not.toBeVisible();
      expect(
        screen
          .getAllByRole('link')
          .map(link => link.getAttribute('href'))
          .filter(href => href?.startsWith('https://github.com/')),
      ).toEqual([
        'https://github.com/giantswarm/giantswarm-management-clusters',
      ]);
      expect(
        screen.getByRole('link', { name: 'Back to the agent' }),
      ).toBeInTheDocument();
      // Information, not a failure.
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await user.click(
        screen.getByRole('button', { name: 'Technical details' }),
      );
      expect(
        await screen.findByText(/is not in agent-manager's directory/),
      ).toBeVisible();
      expect(
        screen.getByText(
          'management-clusters/example/extras/agent-manager/pr-reviewer.yaml',
        ),
      ).toBeVisible();
    });

    it('asks for the GitHub authorization first, and opens the form once it is given', async () => {
      const scenario: Scenario = {
        ...COMMIT,
        commitDryRunError: AUTH_REQUIRED,
        agentManagerAuth: 'auth_required',
      };
      const { queryClient } = await renderEdit(BASE, scenario);

      expect(
        await screen.findByText('Authorize GitHub for agent-manager'),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();

      // A completed sign-in reads every muster query again.
      scenario.commitDryRunError = undefined;
      scenario.agentManagerAuth = 'connected';
      await act(() => queryClient.invalidateQueries({ queryKey: ['muster'] }));

      expect(await screen.findByLabelText(/^Name/)).toBeInTheDocument();
      expect(
        screen.queryByText('Authorize GitHub for agent-manager'),
      ).not.toBeInTheDocument();
    });

    it('keeps an open form when a later re-read of the check is refused', async () => {
      const scenario: Scenario = { ...COMMIT };
      const { callTool, queryClient } = await renderEdit(BASE, scenario);
      expect(await screen.findByLabelText(/^Name/)).toBeInTheDocument();

      // A sign-in elsewhere reads every muster query again; this time the
      // repository refuses.
      scenario.commitDryRunError = MISSING_RELEASE_FILE;
      await act(() => queryClient.invalidateQueries({ queryKey: ['muster'] }));
      await waitFor(() => expect(commitDryRuns(callTool)).toHaveLength(2));

      expect(screen.getByLabelText(/^Name/)).toBeInTheDocument();
      expect(
        screen.queryByText('This agent cannot be edited here'),
      ).not.toBeInTheDocument();
    });

    it('opens the form where a sign-in cannot give the authorization: agent-manager already connected', async () => {
      await renderEdit(BASE, {
        ...COMMIT,
        commitDryRunError: AUTH_REQUIRED,
        agentManagerAuth: 'connected',
      });

      expect(await screen.findByLabelText(/^Name/)).toBeInTheDocument();
      expect(
        screen.queryByText('Authorize GitHub for agent-manager'),
      ).not.toBeInTheDocument();
    });

    it('opens the form where GitHub refused the token, which no sign-in fixes', async () => {
      await renderEdit(BASE, {
        ...COMMIT,
        commitDryRunError: TOKEN_REFUSED,
        agentManagerAuth: 'auth_required',
      });

      expect(await screen.findByLabelText(/^Name/)).toBeInTheDocument();
    });

    it('opens the form when the check fails some other way, and leaves the answer to the save', async () => {
      await renderEdit(BASE, {
        ...COMMIT,
        commitDryRunError: 'backend_error: GitHub answered 502',
      });

      expect(await screen.findByLabelText(/^Name/)).toBeInTheDocument();
      expect(screen.queryByText(/GitHub answered 502/)).not.toBeInTheDocument();
    });

    it('is not asked for an agent written live', async () => {
      const { callTool } = await renderEdit(BASE, {
        info: { ...INFO, capabilities: { commit: true } },
      });

      expect(await screen.findByLabelText(/^Name/)).toBeInTheDocument();
      expect(commitDryRuns(callTool)).toHaveLength(0);
    });

    it('still explains a pull request refused at the end for a release outside agent-manager’s directory', async () => {
      // The check passed; the repository changed while the person edited.
      const user = userEvent.setup();
      await renderEdit(BASE, { ...COMMIT, commitError: MISSING_RELEASE_FILE });

      await changeDescriptionAndReview(user);
      const propose = await screen.findByRole('button', {
        name: 'Propose changes as pull request',
      });
      await waitFor(() => expect(propose).toBeEnabled());
      await user.click(propose);

      expect(
        await screen.findByText('This agent cannot be edited here'),
      ).toBeInTheDocument();
    });

    it('asks for the GitHub authorization when the pull request at the end needs it', async () => {
      const user = userEvent.setup();
      await renderEdit(BASE, { ...COMMIT, commitError: AUTH_REQUIRED });

      await changeDescriptionAndReview(user);
      const propose = await screen.findByRole('button', {
        name: 'Propose changes as pull request',
      });
      await waitFor(() => expect(propose).toBeEnabled());
      await user.click(propose);

      expect(
        await screen.findByText('Authorize GitHub for agent-manager'),
      ).toBeInTheDocument();
    });
  });
});

describe('EditAgentPage: tool approval', () => {
  it('says before saving which exceptions a save removes, and saves what the agent is with update_agent alone', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, { approval: true });
    await changeDescriptionAndReview(user);

    expect(
      await screen.findByText('Caller cannot retain this grant.'),
    ).toBeInTheDocument();

    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await screen.findByText(/agent detail/);
    expect(callsOf(callTool, 'x_agent-manager_update_agent')).toEqual([
      [
        'x_agent-manager_update_agent',
        {
          namespace: 'kagent',
          name: 'pr-reviewer',
          description: 'Reviews every pull request.',
          expectedGeneration: 7,
        },
        'example',
      ],
    ]);
    expect(callsOf(callTool, 'x_agent-manager_update_agent_access')).toEqual(
      [],
    );
    expect(callsOf(callTool, 'x_agent-manager_set_agent_approval')).toEqual([]);
  });

  it('sends the etag it read in place of expectedGeneration', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: { ...APPROVAL_AGENT, etag: 'W/"pr-reviewer-7"' },
    });
    await changeDescriptionAndReview(user);

    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await screen.findByText(/agent detail/);
    expect(callsOf(callTool, 'x_agent-manager_update_agent')).toEqual([
      [
        'x_agent-manager_update_agent',
        {
          namespace: 'kagent',
          name: 'pr-reviewer',
          description: 'Reviews every pull request.',
          etag: 'W/"pr-reviewer-7"',
        },
        'example',
      ],
    ]);
  });
});

describe('EditAgentPage: tool approval saves', () => {
  /** Changes the description, adds PagerDuty and a default on the Tools step. */
  async function changeAllAndReview(user: ReturnType<typeof userEvent.setup>) {
    const description = await screen.findByLabelText(/^What is it for\?/);
    await user.clear(description);
    await user.type(description, 'Reviews every pull request.');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('checkbox', { name: 'Skill PR review' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(
      await screen.findByRole('button', { name: 'Add PagerDuty' }),
    );
    await user.click(screen.getByRole('button', { name: 'Default Block' }));
    await user.click(screen.getByRole('button', { name: 'To review' }));
    await screen.findByRole('heading', { name: 'Check and save' });
  }

  it('conditions each write on the etag the write before it returned', async () => {
    const user = userEvent.setup();
    const read = { ...APPROVAL_AGENT, etag: 'W/"as-read"' };
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: read,
    });
    await changeAllAndReview(user);
    const original = callTool.getMockImplementation()!;
    const written: Record<string, string> = {
      'x_agent-manager_update_agent': 'W/"after-description"',
      'x_agent-manager_update_agent_access': 'W/"after-access"',
    };
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        const answer = (await original(name, args)) as Record<string, unknown>;
        return name in written
          ? { ...answer, agent: { ...read, etag: written[name] } }
          : answer;
      },
    );
    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await screen.findByText(/agent detail/);

    const etagOf = (tool: string) => callsOf(callTool, tool).at(-1)?.[1].etag;
    expect(etagOf('x_agent-manager_update_agent')).toBe('W/"as-read"');
    expect(etagOf('x_agent-manager_update_agent_access')).toBe(
      'W/"after-description"',
    );
    expect(etagOf('x_agent-manager_set_agent_approval')).toBe(
      'W/"after-access"',
    );
    for (const tool of [
      'x_agent-manager_update_agent',
      'x_agent-manager_update_agent_access',
      'x_agent-manager_set_agent_approval',
    ]) {
      expect(callsOf(callTool, tool).at(-1)?.[1]).not.toHaveProperty(
        'expectedGeneration',
      );
    }
  });

  it('writes no settings after a conditioned access write that named no version', async () => {
    const user = userEvent.setup();
    // Read with no version; the description write answers an etag, the
    // access write conditioned on it answers none.
    const read = { ...APPROVAL_AGENT, generation: undefined };
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: read,
    });
    await changeAllAndReview(user);
    const original = callTool.getMockImplementation()!;
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        const answer = (await original(name, args)) as Record<string, unknown>;
        if (name === 'x_agent-manager_update_agent') {
          return { ...answer, agent: { ...read, etag: 'W/"described"' } };
        }
        if (name === 'x_agent-manager_update_agent_access') {
          return { ...answer, agent: read };
        }
        return answer;
      },
    );
    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);

    expect(await screen.findByText(STALE_AGENT_TITLE)).toBeInTheDocument();
    expect(
      callsOf(callTool, 'x_agent-manager_update_agent_access').at(-1)?.[1],
    ).toMatchObject({ etag: 'W/"described"' });
    expect(callsOf(callTool, 'x_agent-manager_set_agent_approval')).toEqual([]);
  });

  it('keeps the pull request it opened in sight when the next proposal meets a stale etag', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: { ...APPROVAL_AGENT, managed: 'gitops', etag: 'W/"as-read"' },
      info: { ...INFO, capabilities: { commit: true } },
    });
    await changeAllAndReview(user);
    const original = callTool.getMockImplementation()!;
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        if (
          name === 'x_agent-manager_update_agent_access' &&
          args.mode === 'commit'
        ) {
          throw new Error(
            'conflict: Operation cannot be fulfilled on helmreleases "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
          );
        }
        return original(name, args);
      },
    );
    const propose = await screen.findByRole('button', {
      name: 'Propose changes as pull request',
    });
    await waitFor(() => expect(propose).toBeEnabled());
    await user.click(propose);

    expect(await screen.findByText(STALE_AGENT_TITLE)).toBeInTheDocument();
    expect(
      screen.getByText(/^Someone saved .* while this change was proposed\./),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Review pull request/ }),
    ).toHaveAttribute('href', PULL_REQUEST);
    expect(screen.queryByText(/Part of your change was saved/)).toBeNull();
    expect(screen.queryByText(/^Saved:/)).toBeNull();
    expect(screen.queryByText(/merge them in the order below/)).toBeNull();
    expect(
      callsOf(callTool, 'x_agent-manager_update_agent_access').at(-1)?.[1],
    ).toMatchObject({ mode: 'commit', etag: 'W/"as-read"' });
    expect(callsOf(callTool, 'x_agent-manager_set_agent_approval')).toEqual([]);
  });

  it('keeps the pull requests it opened in sight when the settings proposal meets a stale etag', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: { ...APPROVAL_AGENT, managed: 'gitops', etag: 'W/"as-read"' },
      info: { ...INFO, capabilities: { commit: true } },
    });
    await changeAllAndReview(user);
    const original = callTool.getMockImplementation()!;
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        if (
          name === 'x_agent-manager_set_agent_approval' &&
          args.mode === 'commit'
        ) {
          throw new Error(
            'conflict: Operation cannot be fulfilled on helmreleases "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
          );
        }
        if (
          name === 'x_agent-manager_update_agent_access' &&
          args.mode === 'commit'
        ) {
          return committedTo(ACCESS_PULL_REQUEST);
        }
        return original(name, args);
      },
    );
    const propose = await screen.findByRole('button', {
      name: 'Propose changes as pull request',
    });
    await waitFor(() => expect(propose).toBeEnabled());
    await user.click(propose);

    expect(await screen.findByText(STALE_AGENT_TITLE)).toBeInTheDocument();
    expect(
      screen.getByText(/^Someone saved .* while this change was proposed\./),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: /Review pull request/ })
        .map(link => link.getAttribute('href')),
    ).toEqual([PULL_REQUEST, ACCESS_PULL_REQUEST]);
    expect(screen.queryByText(/Part of your change was saved/)).toBeNull();
    expect(screen.queryByText(/^Saved:/)).toBeNull();
    expect(
      callsOf(callTool, 'x_agent-manager_set_agent_approval').at(-1)?.[1],
    ).toMatchObject({ mode: 'commit', etag: 'W/"as-read"' });

    // No second proposal of the part already open.
    expect(screen.getByRole('button', { name: 'Proposed' })).toBeDisabled();
    // The settings were never proposed: leaving still asks first.
    await user.click(screen.getByRole('link', { name: 'Close' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Discard your changes?',
    );
  });

  /** A GitOps agent whose access proposal opens #42, then `fails`. */
  async function proposeSplitThen(
    user: ReturnType<typeof userEvent.setup>,
    fails: () => Promise<never>,
    /** What update_agent's proposal answers instead, from what it would. */
    firstAnswers?: (answer: CommitAgentResult) => CommitAgentResult,
  ) {
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: { ...APPROVAL_AGENT, managed: 'gitops', etag: 'W/"as-read"' },
      info: { ...INFO, capabilities: { commit: true } },
    });
    await changeAllAndReview(user);
    const original = callTool.getMockImplementation()!;
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        if (
          name === 'x_agent-manager_update_agent_access' &&
          args.mode === 'commit'
        ) {
          return fails();
        }
        if (
          firstAnswers &&
          name === 'x_agent-manager_update_agent' &&
          args.mode === 'commit' &&
          !args.dryRun
        ) {
          return firstAnswers(
            (await original(name, args)) as CommitAgentResult,
          );
        }
        return original(name, args);
      },
    );
    const propose = await screen.findByRole('button', {
      name: 'Propose changes as pull request',
    });
    await waitFor(() => expect(propose).toBeEnabled());
    await user.click(propose);
    return callTool;
  }

  const proposals = (callTool: jest.Mock) =>
    callTool.mock.calls.filter(
      ([name, args]) =>
        /update_agent|set_agent_approval/.test(name) &&
        args.mode === 'commit' &&
        !args.dryRun,
    );

  it('keeps the opened pull request and the lock after going back to Tools and returning', async () => {
    const user = userEvent.setup();
    const callTool = await proposeSplitThen(user, () => {
      throw new Error(
        'conflict: Operation cannot be fulfilled on helmreleases "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
      );
    });
    await screen.findByText(STALE_AGENT_TITLE);
    const sent = proposals(callTool).length;

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('button', { name: 'To review' }));
    await screen.findByRole('heading', { name: 'Check and save' });

    expect(
      screen.getByRole('link', { name: /Review pull request/ }),
    ).toHaveAttribute('href', PULL_REQUEST);
    expect(
      screen.getByText('Only part of this change is proposed'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Proposed' })).toBeDisabled();
    expect(proposals(callTool)).toHaveLength(sent);
  });

  it.each([
    [
      'a commit Git already held, with no pull request',
      (answer: CommitAgentResult) => ({
        ...answer,
        commit: answer.commit && {
          ...answer.commit,
          pullRequest: undefined,
          number: undefined,
        },
      }),
    ],
    [
      'no commit',
      (answer: CommitAgentResult) => ({ ...answer, commit: undefined }),
    ],
  ])(
    'shows the refusal and offers the proposal again when the first write answered %s',
    async (_answer, firstAnswers) => {
      const user = userEvent.setup();
      const callTool = await proposeSplitThen(
        user,
        () => {
          throw new Error('backend_error: GitHub answered 502');
        },
        firstAnswers,
      );

      expect(
        await screen.findByText(/GitHub answered 502/),
      ).toBeInTheDocument();
      expect(screen.queryByText(/^Proposed:/)).toBeNull();
      expect(
        screen.queryByText('Only part of this change is proposed'),
      ).toBeNull();
      expect(
        screen.queryByRole('link', { name: /Review pull request/ }),
      ).toBeNull();
      const propose = screen.getByRole('button', {
        name: 'Propose changes as pull request',
      });
      await waitFor(() => expect(propose).toBeEnabled());
      const sent = proposals(callTool).length;
      await user.click(propose);
      await waitFor(() =>
        expect(proposals(callTool).length).toBeGreaterThan(sent),
      );
    },
  );

  it('stays locked after a whole split proposal whose last write named no pull request', async () => {
    const user = userEvent.setup();
    // update_agent opens #42; update_agent_access and set_agent_approval
    // answer with no commit.
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: { ...APPROVAL_AGENT, managed: 'gitops', etag: 'W/"as-read"' },
      info: { ...INFO, capabilities: { commit: true } },
    });
    await changeAllAndReview(user);
    const propose = await screen.findByRole('button', {
      name: 'Propose changes as pull request',
    });
    await waitFor(() => expect(propose).toBeEnabled());
    await user.click(propose);

    expect(
      await screen.findByRole('link', { name: /Review pull request/ }),
    ).toHaveAttribute('href', PULL_REQUEST);
    const sent = proposals(callTool).length;
    const proposed = screen.getByRole('button', { name: 'Proposed' });
    expect(proposed).toBeDisabled();
    await user.click(proposed);
    expect(proposals(callTool)).toHaveLength(sent);
  });

  it('stays locked after a refused settings proposal whose access write named no pull request', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: { ...APPROVAL_AGENT, managed: 'gitops', etag: 'W/"as-read"' },
      info: { ...INFO, capabilities: { commit: true } },
      // update_agent opens #42; update_agent_access answers no commit.
      approvalError:
        'conflict: Operation cannot be fulfilled on helmreleases "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
    });
    await changeAllAndReview(user);
    const propose = await screen.findByRole('button', {
      name: 'Propose changes as pull request',
    });
    await waitFor(() => expect(propose).toBeEnabled());
    await user.click(propose);

    expect(
      await screen.findByRole('link', { name: /Review pull request/ }),
    ).toHaveAttribute('href', PULL_REQUEST);
    const sent = proposals(callTool).length;
    const proposed = screen.getByRole('button', { name: 'Proposed' });
    expect(proposed).toBeDisabled();
    await user.click(proposed);
    expect(proposals(callTool)).toHaveLength(sent);
  });

  it('proposes nothing again when Review is left and opened again while a split proposal runs', async () => {
    const user = userEvent.setup();
    let refuse: () => void = () => {};
    const held = new Promise<void>(resolve => (refuse = resolve));
    const callTool = await proposeSplitThen(user, () =>
      held.then(() => {
        throw new Error(
          'conflict: Operation cannot be fulfilled on helmreleases "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
        );
      }),
    );
    await waitFor(() =>
      expect(
        callsOf(callTool, 'x_agent-manager_update_agent_access').some(
          ([, args]) => args.mode === 'commit',
        ),
      ).toBe(true),
    );
    const sent = proposals(callTool).length;

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('button', { name: 'To review' }));
    await screen.findByRole('heading', { name: 'Check and save' });
    const proposing = await screen.findByRole('button', {
      name: 'Proposing…',
    });
    expect(proposing).toBeDisabled();
    await user.click(proposing);
    expect(proposals(callTool)).toHaveLength(sent);

    refuse();
    expect(
      await screen.findByRole('link', { name: /Review pull request/ }),
    ).toHaveAttribute('href', PULL_REQUEST);
    expect(screen.getByRole('button', { name: 'Proposed' })).toBeDisabled();
    expect(proposals(callTool)).toHaveLength(sent);
  });

  it('asks before Close or Cancel discards approval settings a refused proposal left unsent, with the rest of the form restored', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: { ...APPROVAL_AGENT, managed: 'gitops', etag: 'W/"as-read"' },
      info: { ...INFO, capabilities: { commit: true } },
    });
    const description = await screen.findByLabelText(/^What is it for\?/);
    await user.clear(description);
    await user.type(description, 'Reviews every pull request.');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('checkbox', { name: 'Skill PR review' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(
      await screen.findByRole('button', { name: 'Default Block' }),
    );
    await user.click(screen.getByRole('button', { name: 'To review' }));
    await screen.findByRole('heading', { name: 'Check and save' });
    const original = callTool.getMockImplementation()!;
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        if (
          name === 'x_agent-manager_set_agent_approval' &&
          args.mode === 'commit'
        ) {
          throw new Error(
            'conflict: Operation cannot be fulfilled on helmreleases "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
          );
        }
        return original(name, args);
      },
    );
    const propose = await screen.findByRole('button', {
      name: 'Propose changes as pull request',
    });
    await waitFor(() => expect(propose).toBeEnabled());
    await user.click(propose);
    await screen.findByRole('link', { name: /Review pull request/ });

    // The description back as it was: only the unsent default differs.
    await user.click(screen.getByRole('link', { name: 'Details' }));
    const restored = await screen.findByLabelText(/^What is it for\?/);
    await user.clear(restored);
    await user.type(restored, APPROVAL_AGENT.description!);

    await user.click(screen.getByRole('link', { name: 'Close' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Discard your changes?');
    await user.click(
      within(dialog).getByRole('button', { name: 'Keep editing' }),
    );
    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Discard your changes?',
    );
  });

  it('asks before Close or Cancel leaves while the approval settings are still being proposed, with the rest of the form restored', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: { ...APPROVAL_AGENT, managed: 'gitops', etag: 'W/"as-read"' },
      info: { ...INFO, capabilities: { commit: true } },
    });
    const description = await screen.findByLabelText(/^What is it for\?/);
    await user.clear(description);
    await user.type(description, 'Reviews every pull request.');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('checkbox', { name: 'Skill PR review' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(
      await screen.findByRole('button', { name: 'Default Block' }),
    );
    await user.click(screen.getByRole('button', { name: 'To review' }));
    await screen.findByRole('heading', { name: 'Check and save' });
    let refuse: () => void = () => {};
    const held = new Promise<void>(resolve => (refuse = resolve));
    const original = callTool.getMockImplementation()!;
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        if (
          name === 'x_agent-manager_set_agent_approval' &&
          args.mode === 'commit'
        ) {
          await held;
          throw new Error(
            'conflict: Operation cannot be fulfilled on helmreleases "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
          );
        }
        return original(name, args);
      },
    );
    const propose = await screen.findByRole('button', {
      name: 'Propose changes as pull request',
    });
    await waitFor(() => expect(propose).toBeEnabled());
    await user.click(propose);
    // update_agent opened its pull request; the settings' one is on its way.
    await waitFor(() =>
      expect(
        callsOf(callTool, 'x_agent-manager_set_agent_approval').some(
          ([, args]) => args.mode === 'commit',
        ),
      ).toBe(true),
    );

    await user.click(screen.getByRole('link', { name: 'Details' }));
    const restored = await screen.findByLabelText(/^What is it for\?/);
    await user.clear(restored);
    await user.type(restored, APPROVAL_AGENT.description!);

    await user.click(screen.getByRole('link', { name: 'Close' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Discard your changes?');
    await user.click(
      within(dialog).getByRole('button', { name: 'Keep editing' }),
    );
    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Discard your changes?',
    );
    refuse();
  });

  it('keeps the opened pull request and asks for the sign-in when a later proposal finds agent-manager not connected', async () => {
    const user = userEvent.setup();
    await proposeSplitThen(user, () => {
      throw new MusterUnauthorizedError(
        "auth_required: server 'agent-manager' requires authentication; sign in to it to use its tools.",
        'server_sign_in_required',
        'agent-manager',
        'example',
      );
    });

    expect(
      await screen.findByText('Only part of this change is proposed'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Review pull request/ }),
    ).toHaveAttribute('href', PULL_REQUEST);
    expect(screen.getByRole('button', { name: 'Proposed' })).toBeDisabled();
    expect(screen.getByText('Sign in to agent-manager')).toBeInTheDocument();
  });

  it('leaves without asking once the whole change is proposed', async () => {
    const user = userEvent.setup();
    await renderEdit(BASE, {
      agent: { ...GITOPS_AGENT, etag: 'W/"as-read"' },
      info: { ...INFO, capabilities: { commit: true } },
    });
    await changeDescriptionAndReview(user);
    const propose = await screen.findByRole('button', {
      name: 'Propose changes as pull request',
    });
    await waitFor(() => expect(propose).toBeEnabled());
    await user.click(propose);
    expect(
      await screen.findByRole('button', { name: 'Proposed' }),
    ).toBeDisabled();

    await user.click(screen.getByRole('link', { name: 'Close' }));
    expect(await screen.findByText('agent detail')).toBeInTheDocument();
    expect(screen.queryByText('Discard your changes?')).toBeNull();
  });

  it('writes what the agent is, what it reaches, then its settings, in that order', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, { approval: true });
    await changeAllAndReview(user);
    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    expect(
      callsOf(callTool, 'x_agent-manager_validate_agent').at(-1)?.[1],
    ).toMatchObject({ approval: { default: 'Block' } });
    await user.click(save);
    await screen.findByText(/agent detail/);
    const writes = callTool.mock.calls
      .map(([name]) => name)
      .filter(name =>
        /update_agent|update_agent_access|set_agent_approval/.test(name),
      );
    expect(writes).toEqual([
      'x_agent-manager_update_agent',
      'x_agent-manager_update_agent_access',
      'x_agent-manager_set_agent_approval',
    ]);
    expect(
      callsOf(callTool, 'x_agent-manager_update_agent_access')[0][1],
    ).toEqual(
      expect.objectContaining({
        tools: [
          'server:github',
          { 'tool:x_github_merge': 'Allow' },
          'server:pagerduty',
        ],
      }),
    );
    expect(
      callsOf(callTool, 'x_agent-manager_set_agent_approval')[0][1],
    ).toEqual(expect.objectContaining({ default: 'Block' }));
  });

  it.each([
    { approvalPreviewUnconfirmed: true },
    { approvalPreviewSchemaUnread: true },
  ])(
    'blocks an edit with an unconfirmed approval preview: %j',
    async scenario => {
      const user = userEvent.setup();
      const { callTool } = await renderEdit(BASE, {
        approval: true,
        ...scenario,
      });
      await changeAllAndReview(user);
      expect(
        await screen.findByText('The approval change could not be checked'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toBeDisabled();
      expect(callsOf(callTool, 'x_agent-manager_update_agent')).toHaveLength(0);
    },
  );

  it('shows the approval refusal before the first write', async () => {
    const user = userEvent.setup();
    const reason = 'A connector admin must grant the proposed exception.';
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      approvalPreviewRefusal: reason,
    });
    await changeAllAndReview(user);
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(callsOf(callTool, 'x_agent-manager_update_agent')).toHaveLength(0);
  });

  it.each([false, true])(
    'reports partial saves when the approval write is refused (preview unsupported: %s)',
    async approvalPreviewUnsupported => {
      const user = userEvent.setup();
      const { callTool } = await renderEdit(BASE, {
        approval: true,
        approvalPreviewUnsupported,
        approvalError: 'invalid_request: default: refused',
      });
      await changeAllAndReview(user);
      const save = screen.getByRole('button', { name: 'Save changes' });
      await waitFor(() => expect(save).toBeEnabled());
      await user.click(save);
      expect(
        await screen.findByText(
          /Saved: every other change, the tool list included\. Not saved \(set_agent_approval refused it\): default Block\./,
        ),
      ).toBeInTheDocument();
      const preview = callsOf(callTool, 'x_agent-manager_validate_agent').at(
        -1,
      )?.[1];
      expect(preview).toBeDefined();
      expect(preview?.approval).toEqual(
        approvalPreviewUnsupported ? undefined : { default: 'Block' },
      );
      expect(
        callTool.mock.calls
          .map(([name]) => name)
          .filter(name => /update_agent|set_agent_approval/.test(name)),
      ).toEqual([
        'x_agent-manager_update_agent',
        'x_agent-manager_update_agent_access',
        'x_agent-manager_set_agent_approval',
      ]);
      expect(screen.queryByText(/agent detail/)).toBeNull();
    },
  );

  it('does not say nothing was saved when the chart takes no settings and the tool list already landed', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      approvalError:
        'unsupported: the agent chart 1.4.0 has no tool approval settings (tools, default); use a chart that has them',
    });
    await changeAllAndReview(user);
    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    expect(
      await screen.findByText(
        /Every other change, the tool list included, was saved/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/so nothing was saved/)).toBeNull();
    expect(
      callsOf(callTool, 'x_agent-manager_update_agent_access'),
    ).toHaveLength(1);
  });

  it('saves nothing over a change someone else saved meanwhile, and offers a reload', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agentAfterOpen: {
        ...APPROVAL_AGENT,
        generation: 8,
        toolSettings: ['server:github', { 'tool:x_github_merge': 'Block' }],
      },
    });
    await changeDescriptionAndReview(user);
    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    expect(
      await screen.findByText('This agent changed since you opened it'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Reload the agent' }),
    ).toBeInTheDocument();
    expect(callsOf(callTool, 'x_agent-manager_update_agent')).toEqual([]);
    expect(save).toBeDisabled();
  });

  /** Saves a description change that agent-manager refuses with `refusal`. */
  async function saveRefusedWith(agent: AgentManagerAgent, refusal: string) {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, { approval: true, agent });
    await changeDescriptionAndReview(user);
    const original = callTool.getMockImplementation()!;
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        if (name === 'x_agent-manager_update_agent') {
          throw new Error(refusal);
        }
        return original(name, args);
      },
    );
    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
  }

  /** What a stale refusal shows, whatever its wording: only the shared alert. */
  async function expectOnlyTheStaleAlert(raw: RegExp) {
    expect(
      await screen.findByText('This agent changed since you opened it'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Someone saved its tools, settings or exceptions meanwhile. Saving now would write back what you started from, so nothing was saved. Reload the agent and make your change again.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Could not save the change')).toBeNull();
    expect(screen.queryByText(raw)).toBeNull();
  }

  it('shows a stale expectedGeneration refusal as a conflict', async () => {
    await saveRefusedWith(
      APPROVAL_AGENT,
      'conflict: agent kagent/pr-reviewer changed since it was read (generation 8 now, expectedGeneration 7): read it again with get_agent and apply the change to what it holds now',
    );
    await expectOnlyTheStaleAlert(/expectedGeneration 7/);
    expect(
      screen.getByRole('button', { name: 'Reload the agent' }),
    ).toBeInTheDocument();
  });

  it('shows a stale etag refusal as the same conflict', async () => {
    await saveRefusedWith(
      { ...APPROVAL_AGENT, etag: 'W/"pr-reviewer-7"' },
      'conflict: Operation cannot be fulfilled on helmreleases.helm.toolkit.fluxcd.io "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again: read it again with get_agent and apply the change to what it holds now',
    );
    await expectOnlyTheStaleAlert(/has been modified/);
    expect(
      screen.getByRole('button', { name: 'Reload the agent' }),
    ).toBeInTheDocument();
  });

  it('previews the version it read, and offers no save when that one is stale', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      agent: { ...APPROVAL_AGENT, etag: 'W/"as-read"' },
    });
    const original = callTool.getMockImplementation()!;
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        if (name === 'x_agent-manager_validate_agent') {
          throw new Error(
            'conflict: Operation cannot be fulfilled on helmreleases.helm.toolkit.fluxcd.io "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
          );
        }
        return original(name, args);
      },
    );
    await changeDescriptionAndReview(user);

    await expectOnlyTheStaleAlert(/has been modified/);
    expect(screen.queryByText('Could not check the change')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(
      callsOf(callTool, 'x_agent-manager_validate_agent').at(-1)?.[1],
    ).toMatchObject({ etag: 'W/"as-read"' });
    expect(
      callsOf(callTool, 'x_agent-manager_update_agent').filter(
        ([, args]) => !args.dryRun,
      ),
    ).toEqual([]);
  });

  it('previews without the generation where validate_agent takes none, and saves with it', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, {
      approval: true,
      previewTakesNoPrecondition: true,
      agent: APPROVAL_AGENT,
    });
    await changeDescriptionAndReview(user);

    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    for (const [, args] of callsOf(
      callTool,
      'x_agent-manager_validate_agent',
    )) {
      expect(args).not.toHaveProperty('expectedGeneration');
      expect(args).not.toHaveProperty('etag');
    }
    await user.click(save);
    await screen.findByText(/agent detail/);
    expect(callsOf(callTool, 'x_agent-manager_update_agent')).toEqual([
      [
        'x_agent-manager_update_agent',
        {
          namespace: 'kagent',
          name: 'pr-reviewer',
          description: 'Reviews every pull request.',
          expectedGeneration: 7,
        },
        'example',
      ],
    ]);
  });

  it.each([
    [
      'etag',
      { etag: 'W/"as-read"' },
      'agent kagent/pr-reviewer changed since it was read (etag W/"as-read"): read it again with get_agent and apply the change to what it holds now',
    ],
    [
      'generation',
      {},
      'agent kagent/pr-reviewer changed since it was read (generation 8 now, expectedGeneration 7): read it again with get_agent and apply the change to what it holds now',
    ],
  ])(
    'offers no save when the preview answers a stale %s as a violation',
    async (_version, read, refusal) => {
      const user = userEvent.setup();
      const { callTool } = await renderEdit(BASE, {
        approval: true,
        agent: { ...APPROVAL_AGENT, ...read },
      });
      const original = callTool.getMockImplementation()!;
      callTool.mockImplementation(
        async (name: string, args: Record<string, unknown>) => {
          if (name === 'x_agent-manager_validate_agent') {
            // As agent-manager answers it: no values, the reason a violation.
            return {
              valid: false,
              errors: [refusal],
              mode: 'update',
              manifests: { ociRepository: '', helmRelease: '', values: null },
            };
          }
          return original(name, args);
        },
      );
      await changeDescriptionAndReview(user);

      await expectOnlyTheStaleAlert(/changed since it was read \(/);
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toBeDisabled();
      expect(
        callsOf(callTool, 'x_agent-manager_update_agent').filter(
          ([, args]) => !args.dryRun,
        ),
      ).toEqual([]);
    },
  );

  /** A save whose access write, after the first landed, is refused stale. */
  async function partlySavedThenRefused(
    agent: AgentManagerAgent,
    refusal: string,
  ) {
    const user = userEvent.setup();
    const { callTool } = await renderEdit(BASE, { approval: true, agent });
    await changeAllAndReview(user);
    const original = callTool.getMockImplementation()!;
    callTool.mockImplementation(
      async (name: string, args: Record<string, unknown>) => {
        if (name === 'x_agent-manager_update_agent_access') {
          throw new Error(refusal);
        }
        return original(name, args);
      },
    );
    const save = screen.getByRole('button', { name: 'Save changes' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);

    expect(
      await screen.findByText('This agent changed since you opened it'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Part of your change was saved, as said below/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/so nothing was saved/)).toBeNull();
    // What landed and what not, with the stale refusal in the shared words.
    expect(
      screen.getByText(
        "Saved: the agent's name, description, instructions and model. Not saved (update_agent_access refused it): what it can reach and its approval settings. This agent changed since you opened it: someone changed it since it was read.",
      ),
    ).toBeInTheDocument();
  }

  it('says what landed when a stale etag stops a later write of the save', async () => {
    await partlySavedThenRefused(
      { ...APPROVAL_AGENT, etag: 'W/"pr-reviewer-7"' },
      'conflict: Operation cannot be fulfilled on helmreleases.helm.toolkit.fluxcd.io "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
    );
    expect(screen.queryByText(/has been modified/)).toBeNull();
  });

  it('says what landed in the same words when a stale generation stops a later write of the save', async () => {
    await partlySavedThenRefused(
      APPROVAL_AGENT,
      'conflict: agent kagent/pr-reviewer changed since it was read (generation 8 now, expectedGeneration 7): read it again with get_agent and apply the change to what it holds now',
    );
    expect(screen.queryByText(/expectedGeneration 7/)).toBeNull();
  });

  it("saves nothing for an agent with settings while agent-manager's support cannot be told", async () => {
    const user = userEvent.setup();
    await renderEdit(BASE, { approval: true, schemaReadable: false });
    await changeDescriptionAndReview(user);
    expect(
      await screen.findByText(
        "The approval settings can't be checked right now",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });
});
