import { ReactNode, useEffect } from 'react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  MCPServer,
  musterApiRef,
  MusterUnauthorizedError,
  type MusterApi,
  type ToolSummary,
} from '@giantswarm/backstage-plugin-muster-react';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';
import { mockPhoneLayout } from '@giantswarm/backstage-plugin-ui-react/testUtils';

import { AGENT_CREATED_STATE_KEY } from '../../hooks/useAgentCreatedHandoff';
import type {
  AgentApprovalSetting,
  AgentManagerInfo,
  AgentSpec,
  ValidateAgentResult,
} from '../../lib/agentManager';
import type { HarnessChoice } from '../../lib/harnesses';
import type { DiscoveredSkill } from '../../lib/skills';
import { agentsRouteRef } from '../../routes';
import { NewAgentFormProvider, useNewAgentForm } from '../NewAgentFormProvider';
import { NewAgentReviewPage } from './NewAgentReviewPage';
import { committedTo } from '../../lib/__fixtures__/gitOpsCommit';
import { signInLands } from '@giantswarm/backstage-plugin-muster-react/testUtils';
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
} from '@giantswarm/backstage-plugin-ui-react';

const mockNavigate = jest.fn();
jest.mock('@giantswarm/backstage-plugin-muster-react', () =>
  jest
    .requireActual('@giantswarm/backstage-plugin-muster-react/testUtils')
    .musterWithSignInLands(),
);
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('../../hooks/useSkillCatalog', () => ({
  useSkillCatalog: () => ({
    privateRepositories: new Set(),
    skills: [],
    isLoading: false,
    error: null,
    hasRepositories: true,
    failedRepositories: [],
    truncated: false,
  }),
}));

// The MCPServer CRs the toolset section groups by list nothing, unless a
// test says otherwise.
let mockServerCrs: unknown[] = [];
/** Whether the MCPServer CRs are still being read. */
let mockServersLoading = false;
// The Harnesses the runtime field lists; none read unless a test says so.
let mockHarnesses: unknown[] = [];
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useResources: (_clusters: string[], resourceClass: { kind?: string }) => ({
    resources:
      (resourceClass?.kind === 'MCPServer' && mockServerCrs) ||
      (resourceClass?.kind === 'Harness' && mockHarnesses) ||
      [],
    isLoading: resourceClass?.kind === 'MCPServer' && mockServersLoading,
    errors: [],
  }),
}));

// The targeted ModelConfig read behind the fold-out's "Underlying model";
// unread (undefined) unless a test says what the ModelConfig runs.
const mockUseUnderlyingModel = jest.fn();
jest.mock('../../hooks/useUnderlyingModel', () => ({
  ...jest.requireActual('../../hooks/useUnderlyingModel'),
  useUnderlyingModel: (...args: unknown[]) => mockUseUnderlyingModel(...args),
}));

jest.mock('../../hooks/useAgentIconUrl', () => ({
  useAgentIconUrl: () => (installation: string, name: string) =>
    `https://avatars.${installation}.example/v1/${name}.png`,
}));

// CodeMirror does not lay out in jsdom; a plain block exposes the YAML the
// page hands it, which is what the assertions read.
jest.mock('@giantswarm/backstage-plugin-ui-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-ui-react'),
  FileView: ({ content, filename }: { content: string; filename: string }) => (
    <pre data-testid={`code-${filename}`}>{content}</pre>
  ),
}));

const HEAD = 'cb1fb768ba1d1b1e62c6e0b32c39a6b4bd3b58a1';

const SKILL: DiscoveredSkill = {
  name: 'Incident responder',
  description: 'Triage.',
  repoUrl: 'https://github.com/giantswarm/agent-skills',
  path: 'incident',
  ref: 'main',
  commit: HEAD,
};

const INFO: AgentManagerInfo = {
  version: '1.0.0',
  chart: {
    ociUrl: 'oci://gsoci.azurecr.io/charts/giantswarm/agent',
    semver: '1.x',
    latestVersion: '1.0.0',
    schemaVersion: '1.0.0',
    schemaSource: 'registry',
  },
  namespaces: { default: 'kagent', managed: ['kagent'] },
  capabilities: { create: true, validate: true, commit: false, tags: true },
  identity: 'caller',
  apiVersions: {
    agent: 'api.kagent.dev/v1alpha3',
    agentTemplate: 'api.kagent.dev/v1alpha3',
    harness: 'api.kagent.dev/v1alpha3',
    remoteMcpServer: 'api.kagent.dev/v1alpha3',
    modelConfig: 'api.kagent.dev/v1alpha3',
    helmRelease: 'helm.toolkit.fluxcd.io/v2',
    ociRepository: 'source.toolkit.fluxcd.io/v1',
  },
  flux: {
    helmReleaseInterval: '10m',
    ociRepositoryInterval: '30m',
    serviceAccountName: 'kagent-flux',
  },
  harness: { name: 'kagent' },
  muster: { url: '' },
  skillsRepositories: ['https://github.com/giantswarm/agent-skills'],
};

/** What agent-manager's dry run of `spec` renders — fixture, not composition. */
function dryRunOf(spec: AgentSpec): ValidateAgentResult {
  const values = {
    agent: {
      name: spec.name,
      displayName: spec.displayName,
      harness: 'kagent',
      ...(spec.systemMessage ? { systemMessage: spec.systemMessage } : {}),
    },
    modelConfig: { name: spec.modelConfig },
    toolset: spec.toolset,
    ...(spec.skills ? { skills: spec.skills } : {}),
  };
  return {
    valid: true,
    mode: 'create',
    schemaVersion: '1.0.0',
    schemaSource: 'registry',
    manifests: {
      ociRepository: [
        'apiVersion: source.toolkit.fluxcd.io/v1',
        'kind: OCIRepository',
        `metadata:\n  name: agent\n  namespace: ${spec.namespace}`,
        'spec:\n  url: oci://gsoci.azurecr.io/charts/giantswarm/agent\n  ref:\n    semver: 1.x\n',
      ].join('\n'),
      helmRelease: [
        'apiVersion: helm.toolkit.fluxcd.io/v2',
        'kind: HelmRelease',
        `metadata:\n  name: ${spec.name}\n  namespace: ${spec.namespace}`,
        `spec:\n  serviceAccountName: kagent-flux\n  values:\n    skills:\n      - git:\n          commit: ${
          spec.skills && 'git' in spec.skills[0]
            ? spec.skills[0].git.commit
            : ''
        }\n`,
      ].join('\n'),
      values,
    },
  };
}

type Scenario = {
  /** Extra egress origins typed on the first step, one per line. */
  egressText?: string;
  info?: Partial<AgentManagerInfo>;
  /** Violations the dry run reports instead of a clean result. */
  violations?: string[];
  /** Checks a clean dry run could not make. */
  notes?: string[];
  /** What create_agent does: succeed, or throw this error. */
  createError?: Error;
  /** The dry run itself is refused (thrown), e.g. a not-connected session. */
  validateError?: Error;
  /** The Harness picked on the details step; none is the platform Harness. */
  harness?: HarnessChoice;
  /** The toolset picked on the Tools step; `preset:read-only` by default. */
  toolset?: string[];
  /** The agent's namespace; the platform's (`kagent`) by default. */
  tenant?: string;
  /** The organization's own connectors picked on the Tools step. */
  connectors?: string[];
  /**
   * agent-manager takes approval settings (`create_agent` declares `tools`),
   * and muster reports these tools for the agent's list.
   */
  approvalReport?: ToolSummary[];
  /** The approval settings set on the Tools step, by selector. */
  approval?: Record<string, AgentApprovalSetting>;
  /** What set_agent_approval does after the create: succeed, or throw this. */
  approvalError?: Error;
  /**
   * agent-manager's preview of the approval follow-up (`validate_agent` with
   * `approval`): it confirms by default; `unsupported`: an agent-manager
   * older than 4.8.0, whose `validate_agent` takes no `approval`.
   */
  approvalPreview?: 'refused' | 'unchecked' | 'unsupported';
  /** Whether validate_agent's schema can be read (`false`: it fails). */
  previewSchemaReadable?: boolean;
  /** Whether create_agent's schema can be read (`false`: it fails). */
  schemaReadable?: boolean;
};

function makeMusterApi(scenario: Scenario = {}) {
  const info = { ...INFO, ...scenario.info };
  const callTool = jest.fn(
    async (name: string, args: Record<string, unknown>) => {
      switch (name) {
        case 'x_agent-manager_get_info':
          return info;
        case 'x_agent-manager_validate_agent': {
          if (scenario.validateError) {
            throw scenario.validateError;
          }
          const result = dryRunOf(args as AgentSpec);
          if (args.approval && scenario.approvalPreview === 'refused') {
            return {
              ...result,
              valid: false,
              errors: ['Only a connector admin can grant this exception.'],
            };
          }
          if (args.approval && !scenario.approvalPreview) {
            return { ...result, approvalChecked: true };
          }
          if (scenario.violations) {
            return { ...result, valid: false, errors: scenario.violations };
          }
          return scenario.notes ? { ...result, notes: scenario.notes } : result;
        }
        case 'x_agent-manager_set_agent_approval':
          if (scenario.approvalError) {
            throw scenario.approvalError;
          }
          return { grants: [], dropped: [] };
        case 'x_agent-manager_create_agent': {
          if (scenario.createError) {
            throw scenario.createError;
          }
          const spec = args as AgentSpec;
          return {
            agent: { name: spec.name, namespace: spec.namespace },
            manifests: dryRunOf(spec).manifests,
            created: { ociRepository: true, helmRelease: true },
            requestedBy: 'admin@lab.local',
            ...(args.mode === 'commit'
              ? committedTo('https://github.com/org/gitops/pull/7')
              : {}),
          };
        }
        default:
          throw new Error(`unexpected tool ${name}`);
      }
    },
  );
  const filterTools = jest.fn(async (options: { agentTools?: unknown }) => ({
    total: 0,
    filtered_count: 0,
    truncated: false,
    tools: options.agentTools ? (scenario.approvalReport ?? []) : [],
    ...(options.agentTools
      ? { agentTools: { entries: [], settings: [] } }
      : {}),
    toolset: ['preset:read-only'],
    toolset_unmatched: [],
  }));
  const describeTool = jest.fn(async (name: string) => {
    if (scenario.schemaReadable === false) {
      throw new Error('muster answered 503');
    }
    if (scenario.approvalReport && name === 'x_agent-manager_create_agent') {
      return { name, inputSchema: { properties: { tools: {}, default: {} } } };
    }
    if (scenario.approvalReport && name === 'x_agent-manager_validate_agent') {
      if (scenario.previewSchemaReadable === false) {
        throw new Error('muster answered 503');
      }
      return {
        name,
        inputSchema: {
          properties:
            scenario.approvalPreview === 'unsupported' ? {} : { approval: {} },
        },
      };
    }
    throw new Error(`Tool not found: ${name}`);
  });
  const listTools = jest.fn(async () => ({
    tools: [],
    servers_requiring_auth: [],
  }));
  const getAuthStatus = jest.fn(async () => ({ servers: [] }));
  const signInServer = jest.fn(async () => ({
    status: 'connected' as const,
    message: 'Already connected.',
  }));
  return {
    api: {
      callTool,
      filterTools,
      describeTool,
      listTools,
      getAuthStatus,
      signInServer,
    } as unknown as MusterApi,
    callTool,
  };
}

/** Fills the whole form the way the three earlier steps would. */
function Seed({
  children,
  withSkill = true,
  harness,
  egressText,
  toolset = ['preset:read-only'],
  tenant = 'kagent',
  connectors = [],
  approval = {},
}: {
  approval?: Record<string, AgentApprovalSetting>;
  children: ReactNode;
  withSkill?: boolean;
  harness?: HarnessChoice;
  egressText?: string;
  toolset?: string[];
  tenant?: string;
  connectors?: string[];
}) {
  const {
    setName,
    setDescription,
    addTags,
    setSystemMessage,
    setEgressText,
    setInstallation,
    setTenantChoices,
    selectModelConfig,
    selectHarness,
    toggleSkill,
    setToolset,
    setConnectors,
    setApprovalSetting,
    isComplete,
  } = useNewAgentForm();
  useEffect(() => {
    setName('Go service reviewer');
    setDescription('Reviews pull requests.');
    addTags(['review', 'go']);
    setSystemMessage('You review pull requests.');
    if (egressText) {
      setEgressText(egressText);
    }
    setInstallation('example');
    setTenantChoices([tenant]);
    selectModelConfig('opus-4-7', tenant);
    selectHarness(harness);
    if (withSkill) {
      toggleSkill(SKILL);
    }
    setToolset(toolset);
    setConnectors(connectors);
    for (const [selector, setting] of Object.entries(approval)) {
      setApprovalSetting(selector, setting);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return isComplete ? <>{children}</> : null;
}

async function renderReview(
  scenario: Scenario = {},
  withSkill = true,
  persistDraft = false,
) {
  const { api, callTool } = makeMusterApi(scenario);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, api],
        [externalUrlConsentApiRef, new ExternalUrlConsentManager(jest.fn())],
      ]}
    >
      <QueryClientProvider client={queryClient}>
        {/* The step's actions land in the wizard frame's footer through the
            page-header slot, which is what is driven. */}
        <PageHeaderActionsProvider>
          <NewAgentFormProvider persistDraft={persistDraft}>
            <Seed
              withSkill={withSkill}
              harness={scenario.harness}
              egressText={scenario.egressText}
              toolset={scenario.toolset}
              tenant={scenario.tenant}
              connectors={scenario.connectors}
              approval={scenario.approval}
            >
              <NewAgentReviewPage />
              <ConnectorsRefusalProbe />
            </Seed>
          </NewAgentFormProvider>
        </PageHeaderActionsProvider>
      </QueryClientProvider>
    </TestApiProvider>,
    { mountedRoutes: { '/customize/agents': agentsRouteRef } },
  );
  return { callTool };
}

/** agent-manager's refusal of the connectors, as the Tools step reads it. */
function ConnectorsRefusalProbe() {
  const { state } = useNewAgentForm();
  return (
    <output data-testid="connectors-refusal">
      {state.connectorsRefusal?.messages.join(' | ') ?? ''}
    </output>
  );
}

/** The drafts kept in the tab (its other entries are not the form's). */
const draftCount = () =>
  Object.keys(window.sessionStorage).filter(key => key.startsWith('gs-draft:'))
    .length;

/** The review step's refusal, by its title. */
async function refusalAlert(title: string): Promise<HTMLElement> {
  const heading = await screen.findByText(title);
  return heading.closest('.bui-Alert') as HTMLElement;
}

const deployButton = () =>
  screen.getByRole('button', { name: /^(Create agent|Creating…)$/ });

/** The plain summary's answer for `label`. */
const plainRow = (label: string) =>
  screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement;

function specSentTo(callTool: jest.Mock, tool: string): AgentSpec {
  const call = callTool.mock.calls.find(([name]) => name === tool);
  expect(call).toBeDefined();
  return call![1] as AgentSpec;
}

beforeEach(() => {
  mockNavigate.mockReset();
  mockUseUnderlyingModel.mockReset();
  mockServerCrs = [];
  mockServersLoading = false;
  mockHarnesses = [];
  window.sessionStorage.clear();
});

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

describe('NewAgentReviewPage', () => {
  it('leads with the plain summary and keeps the manifests under Technical details', async () => {
    await renderReview();

    expect(
      screen.getByRole('heading', { name: 'Check and create' }),
    ).toBeInTheDocument();
    expect(plainRow('Name')).toHaveTextContent('Go service reviewer');
    expect(plainRow("What it's for")).toHaveTextContent(
      'Reviews pull requests.',
    );
    // Once agent-manager says it takes tags.
    await screen.findByText('Tags', { selector: 'dt' });
    expect(plainRow('Tags')).toHaveTextContent('review, go');
    // The owner the Details step asked for, here a namespace the directory
    // does not name, so no organization and no Visibility.
    expect(plainRow('Owner')).toHaveTextContent('namespace kagent');
    expect(
      within(screen.getByLabelText('Summary')).queryByText('Visibility', {
        selector: 'dt',
      }),
    ).toBeNull();
    // No display name was handed over, so the ModelConfig's name stands in.
    expect(plainRow('Model')).toHaveTextContent('opus-4-7');
    // The runtime field's mark; its title too, once the Harness is read.
    expect(plainRow('Runtime')).toHaveTextContent('Platform default');
    expect(plainRow('Skills')).toHaveTextContent('Incident responder');
    expect(plainRow('Tools')).toHaveTextContent('Read-only tools');

    // The release and its manifests sit in a collapsed disclosure.
    const release = await screen.findByTestId('code-go-service-reviewer.yaml');
    const technical = release.closest('details') as HTMLDetailsElement;
    expect(technical).not.toBeNull();
    expect(technical.open).toBe(false);
    expect(
      within(technical).getByText('Technical details'),
    ).toBeInTheDocument();
    await waitFor(() => expect(deployButton()).toBeEnabled());
    // Nothing read about the ModelConfig: no underlying-model line.
    expect(within(technical).queryByText('Underlying model')).toBeNull();
  });

  it('sends no tags where agent-manager takes none', async () => {
    const { callTool } = await renderReview({
      info: { capabilities: { ...INFO.capabilities, tags: false } },
    });

    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_agent-manager_validate_agent',
        expect.anything(),
        'example',
      ),
    );
    expect(
      specSentTo(callTool, 'x_agent-manager_validate_agent'),
    ).not.toHaveProperty('tags');
    expect(
      within(screen.getByLabelText('Summary')).queryByText('Tags', {
        selector: 'dt',
      }),
    ).not.toBeInTheDocument();
  });

  it('keeps the ModelConfig name and names the model it runs under Technical details', async () => {
    mockUseUnderlyingModel.mockReturnValue('claude-sonnet-4-6 · Anthropic');

    await renderReview();

    // The plain summary keeps the ModelConfig's name (PO decision L6).
    expect(plainRow('Model')).toHaveTextContent('opus-4-7');
    expect(plainRow('Model')).not.toHaveTextContent('claude-sonnet-4-6');
    // The model is one disclosure away, beside the ModelConfig it belongs to.
    const release = await screen.findByTestId('code-go-service-reviewer.yaml');
    const technical = release.closest('details') as HTMLDetailsElement;
    const item = within(technical).getByText('Underlying model').parentElement;
    expect(item).toHaveTextContent('claude-sonnet-4-6 · Anthropic');
    expect(mockUseUnderlyingModel).toHaveBeenCalledWith(
      'example',
      'opus-4-7',
      'kagent',
    );
  });

  it('sends the extra egress origins and names them in the summary', async () => {
    const { callTool } = await renderReview({
      egressText: 'https://github.com:443\nhttps://*.githubusercontent.com',
    });
    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_agent-manager_validate_agent',
        expect.anything(),
        'example',
      ),
    );
    expect(
      specSentTo(callTool, 'x_agent-manager_validate_agent').egress,
    ).toEqual(['https://github.com:443', 'https://*.githubusercontent.com']);
    expect(screen.getByText('Extra egress')).toBeInTheDocument();
    expect(
      screen.getByText(
        'https://github.com:443, https://*.githubusercontent.com',
      ),
    ).toBeInTheDocument();
  });

  it('creates an agent with its Ask and Block settings in create_agent alone', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderReview({
      toolset: ['server:github'],
      approval: {
        'server:github': 'Block',
        'tool:x_github_merge': 'Allow',
      },
      approvalReport: [
        {
          name: 'x_github_merge',
          server: 'github',
          kind: 'tool',
          approval: {
            setting: 'ask',
            source: 'tool',
            entry: 'tool:x_github_merge',
            admin: { setting: 'ask', source: 'tool' },
          },
        },
      ],
    });
    await waitFor(() => expect(deployButton()).toBeEnabled());
    const sent = specSentTo(callTool, 'x_agent-manager_validate_agent');
    // The extra tool entry waits for the resolution to say it is covered;
    // here the resolution lists nothing, so it is not written.
    expect(sent.toolset).toBeUndefined();
    expect(sent.tools).toEqual([{ 'server:github': 'Block' }]);

    await user.click(deployButton());
    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_agent-manager_create_agent',
        expect.anything(),
        'example',
      ),
    );
    expect(callTool).not.toHaveBeenCalledWith(
      'x_agent-manager_set_agent_approval',
      expect.anything(),
      'example',
    );
  });

  it.each(['refused', 'unchecked'] as const)(
    'keeps Create disabled when the approval preview is %s',
    async approvalPreview => {
      const { callTool } = await renderReview({
        approvalPreview,
        toolset: ['tool:x_github_merge'],
        approval: { 'tool:x_github_merge': 'Allow' },
        approvalReport: [
          {
            name: 'x_github_merge',
            server: 'github',
            kind: 'tool',
            approval: {
              setting: 'ask',
              source: 'tool',
              entry: 'tool:x_github_merge',
              admin: { setting: 'ask', source: 'tool' },
            },
          },
        ],
      });
      expect(
        await screen.findByText(
          approvalPreview === 'refused'
            ? 'Only a connector admin can grant this exception.'
            : 'The connector exception could not be checked',
        ),
      ).toBeInTheDocument();
      expect(deployButton()).toBeDisabled();
      expect(callTool).not.toHaveBeenCalledWith(
        'x_agent-manager_create_agent',
        expect.anything(),
        'example',
      );
    },
  );

  it.each([undefined, 'unsupported'] as const)(
    'offers the created agent, never a second create, when its exceptions are refused after the create (approval preview: %s)',
    async approvalPreview => {
      const user = userEvent.setup();
      const { callTool } = await renderReview({
        approvalPreview,
        toolset: ['tool:x_github_merge'],
        approval: { 'tool:x_github_merge': 'Allow' },
        approvalError: new Error(
          'forbidden: allowing tool:x_github_merge over the Ask of connector github needs a connector admin of it',
        ),
        approvalReport: [
          {
            name: 'x_github_merge',
            server: 'github',
            kind: 'tool',
            approval: {
              setting: 'ask',
              source: 'tool',
              entry: 'tool:x_github_merge',
              admin: { setting: 'ask', source: 'tool' },
            },
          },
        ],
      });
      await waitFor(() => expect(deployButton()).toBeEnabled());
      await user.click(deployButton());

      expect(
        await screen.findByText(
          'The agent was created without some of its approval settings',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Not saved: x_github_merge Allow\./),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/agent-manager said: allowing/),
      ).toBeInTheDocument();
      expect(deployButton()).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Open the agent' }));
      expect(mockNavigate).toHaveBeenCalled();
      expect(
        callTool.mock.calls.filter(
          ([name]) => name === 'x_agent-manager_create_agent',
        ),
      ).toHaveLength(1);
    },
  );

  it('creates nothing while it cannot tell whether agent-manager takes the chosen settings', async () => {
    await renderReview({
      toolset: ['server:github'],
      approval: { 'server:github': 'Block' },
      approvalReport: [],
      schemaReadable: false,
    });
    expect(
      await screen.findByText(
        "The approval settings can't be checked right now",
      ),
    ).toBeInTheDocument();
    expect(deployButton()).toBeDisabled();
  });

  it.each([
    { preview: 'supported', scenario: {}, previewed: true },
    {
      preview: 'unsupported',
      scenario: { approvalPreview: 'unsupported' as const },
      previewed: false,
    },
    {
      preview: 'schema unread',
      scenario: { previewSchemaReadable: false },
      previewed: true,
    },
  ])(
    "leaves an Allow over a connector's Ask out of create_agent and grants it after (approval preview: $preview)",
    async ({ scenario, previewed }) => {
      const user = userEvent.setup();
      const { callTool } = await renderReview({
        ...scenario,
        toolset: ['tool:x_github_merge'],
        approval: { 'tool:x_github_merge': 'Allow' },
        approvalReport: [
          {
            name: 'x_github_merge',
            server: 'github',
            kind: 'tool',
            approval: {
              setting: 'ask',
              source: 'tool',
              entry: 'tool:x_github_merge',
              admin: { setting: 'ask', source: 'tool' },
            },
          },
        ],
      });
      await waitFor(() => expect(deployButton()).toBeEnabled());
      // Without the preview, the dry run carries no follow-up, and
      // set_agent_approval decides after the create. An unread schema still
      // sends it, and the dry run confirms it.
      const dryRun = callTool.mock.calls
        .filter(([name]) => name === 'x_agent-manager_validate_agent')
        .at(-1)?.[1] as { approval?: unknown };
      expect(dryRun.approval).toEqual(
        previewed
          ? { settings: { 'tool:x_github_merge': 'Allow' } }
          : undefined,
      );
      await user.click(deployButton());
      await waitFor(() =>
        expect(callTool).toHaveBeenCalledWith(
          'x_agent-manager_set_agent_approval',
          {
            namespace: 'kagent',
            name: expect.any(String),
            settings: { 'tool:x_github_merge': 'Allow' },
          },
          'example',
        ),
      );
      expect(
        specSentTo(callTool, 'x_agent-manager_create_agent').tools,
      ).toEqual(['tool:x_github_merge']);
      const order = callTool.mock.calls.map(([name]) => name);
      expect(order.indexOf('x_agent-manager_create_agent')).toBeLessThan(
        order.indexOf('x_agent-manager_set_agent_approval'),
      );
    },
  );

  it('creates an agent with a connector that needs a sign-in able to start it', async () => {
    mockServerCrs = [grafanaCloud()];
    const user = userEvent.setup();
    const { callTool } = await renderReview({
      toolset: ['server:grafana-cloud', 'tool:x_docs_search'],
    });

    expect(plainRow('Tools')).toHaveTextContent(
      'Adds core_auth_login, which lets the agent start the sign-in to Grafana Cloud.',
    );
    await waitFor(() => expect(deployButton()).toBeEnabled());
    expect(
      specSentTo(callTool, 'x_agent-manager_validate_agent').toolset,
    ).toEqual([
      'server:grafana-cloud',
      'tool:x_docs_search',
      'tool:core_auth_login',
    ]);

    await user.click(deployButton());
    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_agent-manager_create_agent',
        expect.anything(),
        'example',
      ),
    );
    expect(
      specSentTo(callTool, 'x_agent-manager_create_agent').toolset,
    ).toEqual([
      'server:grafana-cloud',
      'tool:x_docs_search',
      'tool:core_auth_login',
    ]);
  });

  it("creates an organization's agent with its own connector by muster's key, able to sign in to it", async () => {
    // A server of the organization's namespace, which muster keys
    // `<namespace>/<name>`, and which signs each person in.
    mockServerCrs = [
      new MCPServer(
        {
          apiVersion: 'muster.giantswarm.io/v1alpha1',
          kind: 'MCPServer',
          metadata: { name: 'wiki', namespace: 'agents-payments-x7k2q' },
          spec: { type: 'streamable-http', auth: { type: 'oauth' } },
        } as never,
        'example',
      ),
    ];
    const user = userEvent.setup();
    const { callTool } = await renderReview({
      tenant: 'agents-payments-x7k2q',
      toolset: ['server:agents-payments-x7k2q/wiki'],
    });

    await waitFor(() => expect(deployButton()).toBeEnabled());
    await user.click(deployButton());
    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_agent-manager_create_agent',
        expect.anything(),
        'example',
      ),
    );
    const spec = specSentTo(callTool, 'x_agent-manager_create_agent');
    expect(spec.namespace).toBe('agents-payments-x7k2q');
    expect(spec.toolset).toEqual([
      'server:agents-payments-x7k2q/wiki',
      'tool:core_auth_login',
    ]);
  });

  it("creates an organization's agent with the organization's own connectors picked", async () => {
    const user = userEvent.setup();
    const { callTool } = await renderReview({
      tenant: 'agents-payments-x7k2q',
      connectors: ['jira'],
    });

    await waitFor(() => expect(deployButton()).toBeEnabled());
    expect(
      specSentTo(callTool, 'x_agent-manager_validate_agent').connectors,
    ).toEqual(['jira']);
    expect(
      plainRow("Connectors with the organization's credential"),
    ).toHaveTextContent('jira');
    await user.click(deployButton());
    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_agent-manager_create_agent',
        expect.anything(),
        'example',
      ),
    );
    expect(
      specSentTo(callTool, 'x_agent-manager_create_agent').connectors,
    ).toEqual(['jira']);
  });

  it("hands agent-manager's refusal of the connectors to the Tools step in its own words", async () => {
    const refused =
      'connectors: RemoteMCPServer "jira" does not exist in namespace agents-payments-x7k2q (list_organization_connectors lists the organization\'s connectors)';
    await renderReview({
      tenant: 'agents-payments-x7k2q',
      connectors: ['jira'],
      violations: [refused, 'agent.displayName: is required'],
    });

    await waitFor(() =>
      expect(screen.getByTestId('connectors-refusal')).toHaveTextContent(
        refused,
      ),
    );
    expect(screen.getByTestId('connectors-refusal')).not.toHaveTextContent(
      'displayName',
    );
  });

  it('holds Create while it is still read whether a connector needs the sign-in tool', async () => {
    mockServerCrs = [grafanaCloud()];
    mockServersLoading = true;
    const { callTool } = await renderReview({
      toolset: ['server:grafana-cloud'],
    });

    expect(deployButton()).toBeDisabled();
    expect(
      callTool.mock.calls.filter(
        ([name]) => name === 'x_agent-manager_validate_agent',
      ),
    ).toHaveLength(0);
  });

  it("renders agent-manager's dry run: the 1.x OCIRepository, the HelmRelease with the pinned skill, the chart and the Harness", async () => {
    const { callTool } = await renderReview();

    // The dry run is agent-manager's, from the form as its contract.
    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_agent-manager_validate_agent',
        expect.anything(),
        'example',
      ),
    );
    const spec = specSentTo(callTool, 'x_agent-manager_validate_agent');
    expect(spec).toEqual({
      namespace: 'kagent',
      name: 'go-service-reviewer',
      displayName: 'Go service reviewer',
      description: 'Reviews pull requests.',
      tags: ['review', 'go'],
      systemMessage: 'You review pull requests.',
      modelConfig: 'opus-4-7',
      iconUrl: 'https://avatars.example.example/v1/go-service-reviewer.png',
      skills: [
        {
          name: 'Incident responder',
          path: 'incident',
          git: {
            url: 'https://github.com/giantswarm/agent-skills',
            commit: HEAD,
          },
        },
      ],
      toolset: ['preset:read-only'],
    });
    expect(spec).not.toHaveProperty('runtime');
    expect(spec).not.toHaveProperty('harness');
    expect(spec).not.toHaveProperty('egress');

    // What agent-manager rendered is what is shown, verbatim.
    const oci = await screen.findByTestId('code-agent.yaml');
    expect(oci).toHaveTextContent('kind: OCIRepository');
    expect(oci).toHaveTextContent('semver: 1.x');
    const release = screen.getByTestId('code-go-service-reviewer.yaml');
    expect(release).toHaveTextContent('kind: HelmRelease');
    expect(release).toHaveTextContent(`commit: ${HEAD}`);

    // The chart and the Harness come from get_info, not from the portal.
    expect(
      screen.getByText('oci://gsoci.azurecr.io/charts/giantswarm/agent:1.x'),
    ).toBeInTheDocument();
    expect(screen.getByText('latest 1.0.0')).toBeInTheDocument();
    expect(screen.getByText('Harness').parentElement).toHaveTextContent(
      'kagent',
    );
    // The technical summary names the skill's pin and the selectors.
    expect(screen.getByText('cb1fb76').parentElement).toHaveTextContent(
      /^@cb1fb76$/,
    );
    expect(screen.getByText('Toolset').parentElement).toHaveTextContent(
      'preset:read-only',
    );
    // Validated against the chart schema agent-manager named.
    expect(
      screen.getByText(/Values validated against the chart's schema/),
    ).toHaveTextContent('1.0.0 (registry)');
  });

  it('names the platform Harness as the runtime field does, once it is read', async () => {
    const { Harness } = jest.requireActual(
      '@giantswarm/backstage-plugin-kubernetes-react',
    );
    mockHarnesses = [
      new Harness(
        {
          apiVersion: 'api.kagent.dev/v1alpha3',
          kind: 'Harness',
          metadata: { name: 'kagent', namespace: 'kagent' },
          spec: {
            kagent: {},
            workload: { image: 'registry.example/kagent-harness@sha256:0123' },
          },
        },
        'example',
      ),
    ];
    await renderReview();

    expect(
      await screen.findByText('Declarative (Go ADK) · Platform default'),
    ).toBeInTheDocument();
  });

  it('shows no limits for a Claude Code Harness', async () => {
    await renderReview({ harness: { name: 'claude', runtime: 'claude' } });

    await screen.findByText('Claude Code');
    expect(screen.queryByRole('group', { name: 'Limits' })).toBeNull();
    expect(screen.queryByText(/per turn/)).toBeNull();
  });

  it('validates and creates on the Harness picked, and names it in the review', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderReview({
      harness: {
        name: 'claude',
        runtime: 'claude',
        imageName: 'claude-harness',
      },
    });

    await waitFor(() =>
      expect(
        specSentTo(callTool, 'x_agent-manager_validate_agent'),
      ).toMatchObject({ harness: 'claude' }),
    );
    // The plain summary names the runtime, the technical one the Harness.
    expect(plainRow('Runtime')).toHaveTextContent('Claude Code');
    expect(screen.getByText('Harness').parentElement).toHaveTextContent(
      'claude',
    );
    expect(
      screen.getByText(/the agent runs on the Harness/),
    ).toBeInTheDocument();

    await screen.findByTestId('code-agent.yaml');
    await waitFor(() => expect(deployButton()).toBeEnabled());
    await user.click(deployButton());
    await waitFor(() =>
      expect(
        specSentTo(callTool, 'x_agent-manager_create_agent'),
      ).toMatchObject({ harness: 'claude' }),
    );
  });

  it("leads a refusal it does not recognise plainly, with the dry run's violations folded, and withholds Deploy", async () => {
    await renderReview({
      violations: [
        'modelConfig "opus-4-7" not found in namespace kagent; valid: anthropic-main',
        'skills[0].git.commit: must be a full commit id',
      ],
    });

    const alert = await refusalAlert('This agent cannot be created');
    expect(
      within(alert).getByText(
        'The platform’s checks refused this configuration. Change what the technical details name, or ask your platform team for help.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(
      within(alert).getByRole('button', { name: 'Technical details' }),
    );
    const list = within(alert).getByRole('list', { name: 'Violations' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(list).toHaveTextContent('valid: anthropic-main');
    expect(deployButton()).toBeDisabled();
  });

  it('words an egress origin refused on a coding Harness, agent-manager’s text folded', async () => {
    const refusal =
      'invalid request: egress origin "https://registry.npmjs.org" is not one of Harness claude\'s origins (https://github.com, https://api.github.com): a coding agent reaches its Harness\'s origins only, which the platform sets';
    await renderReview({
      harness: { name: 'claude', runtime: 'claude' },
      violations: [refusal],
    });

    const alert = await refusalAlert('This agent cannot be created');
    expect(
      within(alert).getByText(
        'Claude Code agents can only reach addresses the platform allows. Remove https://registry.npmjs.org, or ask your platform team to allow it.',
      ),
    ).toBeInTheDocument();
    expect(within(alert).queryByText(/checks refused/)).toBeNull();
    await userEvent.click(
      within(alert).getByRole('button', { name: 'Technical details' }),
    );
    expect(
      within(within(alert).getByRole('list', { name: 'Violations' })).getByText(
        refusal,
      ),
    ).toBeInTheDocument();
  });

  it('words a recognised refusal beside one it does not recognise', async () => {
    await renderReview({
      harness: { name: 'claude', runtime: 'claude' },
      violations: [
        'egress origin "https://registry.npmjs.org" is not one of Harness claude\'s origins (none): a coding agent reaches its Harness\'s origins only, which the platform sets',
        'egress origin "https://proxy.golang.org" is not one of Harness claude\'s origins (none): a coding agent reaches its Harness\'s origins only, which the platform sets',
        'skills[0].git.commit: must be a full commit id',
      ],
    });

    const alert = await refusalAlert('This agent cannot be created');
    expect(
      within(alert).getByText(
        'Claude Code agents can only reach addresses the platform allows. Remove https://registry.npmjs.org and https://proxy.golang.org, or ask your platform team to allow them.',
      ),
    ).toBeInTheDocument();
    expect(
      within(alert).getByText(
        'The platform’s checks refused more of it. Change what the technical details name, or ask your platform team for help.',
      ),
    ).toBeInTheDocument();
  });

  it("shows the dry run's notes beside a valid result and keeps Deploy", async () => {
    await renderReview({
      notes: [
        'the name "go-service-reviewer" could not be checked for a clash: forbidden',
      ],
    });

    const list = await screen.findByRole('list', { name: 'Notes' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(list).toHaveTextContent('could not be checked for a clash');
    expect(
      screen.queryByRole('list', { name: 'Violations' }),
    ).not.toBeInTheDocument();
    expect(deployButton()).toBeEnabled();
  });

  it('shows no notes when the dry run reports none', async () => {
    await renderReview();

    await screen.findByTestId('code-agent.yaml');
    expect(
      screen.queryByRole('list', { name: 'Notes' }),
    ).not.toBeInTheDocument();
    expect(deployButton()).toBeEnabled();
  });

  it('deploys through create_agent as given and lands on the detail page with the create handed over', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderReview();

    await screen.findByTestId('code-agent.yaml');
    await waitFor(() => expect(deployButton()).toBeEnabled());
    await user.click(deployButton());

    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_agent-manager_create_agent',
        expect.anything(),
        'example',
      ),
    );
    const created = specSentTo(callTool, 'x_agent-manager_create_agent');
    expect(created).toEqual(
      specSentTo(callTool, 'x_agent-manager_validate_agent'),
    );
    expect(created).not.toHaveProperty('mode');
    expect(created).not.toHaveProperty('force');

    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith(
        '/customize/agents/example/kagent/go-service-reviewer',
        {
          state: {
            [AGENT_CREATED_STATE_KEY]: {
              installation: 'example',
              namespace: 'kagent',
              name: 'go-service-reviewer',
              requestedBy: 'admin@lab.local',
            },
          },
        },
      ),
    );
  });

  it('drops the kept draft once the agent is created', async () => {
    const user = userEvent.setup();
    await renderReview({}, true, true);

    await screen.findByTestId('code-agent.yaml');
    await waitFor(() => expect(draftCount()).toBe(1));
    await waitFor(() => expect(deployButton()).toBeEnabled());
    await user.click(deployButton());

    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
    expect(draftCount()).toBe(0);
  });

  it('keeps the draft when the create is refused', async () => {
    const user = userEvent.setup();
    await renderReview(
      { createError: new Error('conflict: agent already exists') },
      true,
      true,
    );

    await screen.findByTestId('code-agent.yaml');
    await waitFor(() => expect(deployButton()).toBeEnabled());
    await user.click(deployButton());

    expect(await screen.findByText('Refused')).toBeInTheDocument();
    expect(draftCount()).toBe(1);
  });

  it("shows a viewer's Forbidden in agent-manager's words and stays on the page", async () => {
    const user = userEvent.setup();
    await renderReview({
      createError: new Error(
        'forbidden: helmreleases.helm.toolkit.fluxcd.io is forbidden: User "oidc:viewer@lab.local" cannot create resource "helmreleases" in the namespace "kagent"',
      ),
    });

    await screen.findByTestId('code-agent.yaml');
    await waitFor(() => expect(deployButton()).toBeEnabled());
    await user.click(deployButton());

    expect(await screen.findByText('Not permitted')).toBeInTheDocument();
    expect(
      screen.getByText(/User "oidc:viewer@lab.local" cannot create/),
    ).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows a conflict for an existing name as agent-manager reports it', async () => {
    const user = userEvent.setup();
    await renderReview({
      createError: new Error(
        'conflict: agent kagent/go-service-reviewer already exists',
      ),
    });

    await screen.findByTestId('code-agent.yaml');
    await waitFor(() => expect(deployButton()).toBeEnabled());
    await user.click(deployButton());

    expect(await screen.findByText('Refused')).toBeInTheDocument();
    expect(
      screen.getByText('agent kagent/go-service-reviewer already exists'),
    ).toBeInTheDocument();
  });

  it("says plainly what a public pull request needs when the organization's folder has no kustomization file", async () => {
    const user = userEvent.setup();
    await renderReview({
      info: { capabilities: { ...INFO.capabilities, commit: true } },
      // agent-manager's refusal of a public write in mode commit.
      createError: new Error(
        "conflict: the content path organizations/acme in example/configs has no kustomization file (kustomization.yaml, kustomization.yml, Kustomization): Flux then generates its kustomization from every file and subdirectory, so the organization's own Kustomization would apply the public path organizations/acme/public into the organization namespace too. Add a kustomization.yaml to organizations/acme that lists its files and directories and not public/, then call again; nothing was written",
      ),
    });

    await screen.findByTestId('code-agent.yaml');
    const commit = await screen.findByRole('button', {
      name: 'Propose as pull request instead',
    });
    await waitFor(() => expect(commit).toBeEnabled());
    await user.click(commit);

    expect(
      await screen.findByText(
        "Nothing was written. The organization's folder organizations/acme in example/configs has no kustomization.yaml, so a pull request cannot add anything public to it yet. Someone who can change example/configs adds a kustomization.yaml to organizations/acme that lists its files and folders but not public/. Then try again.",
      ),
    ).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('offers the connect step when the muster session is not connected to agent-manager', async () => {
    await renderReview({
      validateError: new Error(
        'failed to connect to server agent-manager: user not authenticated to server agent-manager',
      ),
    });

    expect(
      await screen.findByText('Connect to agent-manager'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(deployButton()).toBeDisabled();
  });

  // The create's refusal is the mutation's, kept until the next write: once
  // the sign-in lands it goes, and Create is the person's to press again.
  it('clears the connect step of a refused create once the sign-in lands', async () => {
    const user = userEvent.setup();
    await renderReview({
      createError: new MusterUnauthorizedError(
        "auth_required: server 'agent-manager' requires authentication; sign in to it to use its tools.",
        'server_sign_in_required',
        'agent-manager',
        'example',
      ),
    });
    await screen.findByTestId('code-agent.yaml');
    await waitFor(() => expect(deployButton()).toBeEnabled());
    await user.click(deployButton());
    expect(
      await screen.findByText('Sign in to agent-manager'),
    ).toBeInTheDocument();

    await signInLands();

    await waitFor(() =>
      expect(
        screen.queryByText('Sign in to agent-manager'),
      ).not.toBeInTheDocument(),
    );
    expect(deployButton()).toBeEnabled();
  });

  it('hides the pull-request alternative while agent-manager does not report the capability', async () => {
    await renderReview();
    await screen.findByTestId('code-agent.yaml');
    expect(
      screen.queryByRole('button', { name: /Propose as pull request/ }),
    ).not.toBeInTheDocument();
  });

  it('offers the pull-request alternative once agent-manager reports it, and shows the pull request it opened', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderReview({
      info: { capabilities: { ...INFO.capabilities, commit: true } },
    });

    await screen.findByTestId('code-agent.yaml');
    const commit = await screen.findByRole('button', {
      name: 'Propose as pull request instead',
    });
    await waitFor(() => expect(commit).toBeEnabled());
    await user.click(commit);

    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_agent-manager_create_agent',
        expect.objectContaining({ mode: 'commit' }),
        'example',
      ),
    );
    expect(
      await screen.findByText(/Pull request #7 opened/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: 'Review pull request (opens in a new tab)',
      }),
    ).toHaveAttribute('href', 'https://github.com/org/gitops/pull/7');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('drops the kept draft once the pull request is open, and keeps showing the form', async () => {
    const user = userEvent.setup();
    await renderReview(
      { info: { capabilities: { ...INFO.capabilities, commit: true } } },
      true,
      true,
    );

    await screen.findByTestId('code-agent.yaml');
    await waitFor(() => expect(draftCount()).toBe(1));
    const commit = await screen.findByRole('button', {
      name: 'Propose as pull request instead',
    });
    await waitFor(() => expect(commit).toBeEnabled());
    await user.click(commit);

    expect(
      await screen.findByText(/Pull request #7 opened/),
    ).toBeInTheDocument();
    expect(draftCount()).toBe(0);
    expect(plainRow('Name')).toHaveTextContent('Go service reviewer');
  });

  it('moves the pull-request alternative out of the footer at phone width', async () => {
    const layout = mockPhoneLayout();
    try {
      const user = userEvent.setup();
      const { callTool } = await renderReview({
        info: { capabilities: { ...INFO.capabilities, commit: true } },
      });

      await screen.findByTestId('code-agent.yaml');
      const commit = await screen.findByRole('button', {
        name: 'Propose as pull request instead',
      });
      // One row in the footer: Back (an icon) and Create; the alternative is
      // on the page, above the technical details.
      const footer = screen.getByRole('contentinfo');
      expect(footer).not.toContainElement(commit);
      expect(
        within(footer)
          .getAllByRole('button')
          .map(
            button => button.getAttribute('aria-label') ?? button.textContent,
          ),
      ).toEqual(['Back', 'Create agent']);

      await waitFor(() => expect(commit).toBeEnabled());
      await user.click(commit);
      await waitFor(() =>
        expect(callTool).toHaveBeenCalledWith(
          'x_agent-manager_create_agent',
          expect.objectContaining({ mode: 'commit' }),
          'example',
        ),
      );
    } finally {
      layout.restore();
    }
  });

  it("renders the manual fallback from agent-manager's values and chart", async () => {
    await renderReview({}, false);

    await screen.findByTestId('code-agent.yaml');
    const values = screen.getByTestId('code-go-service-reviewer-values.yaml');
    expect(values).toHaveTextContent('name: go-service-reviewer');
    expect(values).toHaveTextContent('harness: kagent');
    expect(values).not.toHaveTextContent('skills');
    const command =
      screen.getByText(/^helm install /, { selector: 'pre' }).textContent ?? '';
    expect(command).toContain('helm install go-service-reviewer');
    expect(command).toContain('oci://gsoci.azurecr.io/charts/giantswarm/agent');
    expect(command).toContain('--version 1.0.0');
    expect(command).toContain('--namespace kagent');
    expect(command).toContain('--values go-service-reviewer-values.yaml');
  });
});
