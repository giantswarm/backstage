import { useState } from 'react';
import { act } from '@testing-library/react';
import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Harness } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  musterApiRef,
  MusterUnauthorizedError,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';

import { useUpdateAgent } from '../../hooks/useUpdateAgent';
import { committedTo } from '../../lib/__fixtures__/gitOpsCommit';
import { signInLands } from '@giantswarm/backstage-plugin-muster-react/testUtils';

jest.mock('@giantswarm/backstage-plugin-muster-react', () =>
  jest
    .requireActual('@giantswarm/backstage-plugin-muster-react/testUtils')
    .musterWithSignInLands(),
);
import type {
  AgentManagerAgent,
  AgentWritePrecondition,
} from '../../lib/agentManager';
import { AgentChangeHarnessDialog } from './AgentChangeHarnessDialog';
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
} from '@giantswarm/backstage-plugin-ui-react';

const mockUseResources = jest.fn();
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useResources: (...args: unknown[]) => mockUseResources(...args),
}));

function harness(
  name: string,
  runtime: 'kagent' | 'claude' | 'codex',
): Harness {
  return new Harness(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'Harness',
      metadata: { name, namespace: 'kagent' },
      spec: {
        [runtime]: {},
        workload: { image: `registry.example/${name}-harness@sha256:0123` },
      },
    } as never,
    'gazelle',
  );
}

const HARNESSES = [
  harness('kagent', 'kagent'),
  harness('claude', 'claude'),
  harness('codex', 'codex'),
];

const AGENT: AgentManagerAgent = {
  name: 'pr-reviewer',
  namespace: 'kagent',
  exists: true,
  displayName: 'PR reviewer',
  harness: 'kagent',
  toolset: ['preset:read-only'],
  ready: true,
  managed: 'helmrelease',
};

const CODEX_REFUSAL =
  'modelConfig anthropic-main (provider Anthropic, model claude-sonnet-4-6): Harness codex runs Codex, which speaks the OpenAI Responses API only: pick an OpenAI ModelConfig with openAI.apiFormat responses, or a Bedrock gpt-* one';

type Scenario = {
  /** validate_agent's violations, per Harness. */
  violations?: Record<string, string[]>;
  validateError?: Error;
  updateError?: Error;
  /** What the pull request's dry run throws (validate_agent passes). */
  commitDryRunError?: Error;
  /** The dialog is open in commit mode: an agent applied from git. */
  commit?: boolean;
  /** The version of the agent the page read. */
  precondition?: AgentWritePrecondition;
};

function makeMusterApi(scenario: Scenario = {}) {
  const callTool = jest.fn(
    async (name: string, args: Record<string, unknown>) => {
      switch (name) {
        case 'x_agent-manager_get_info':
          return { harness: { name: 'kagent' } };
        case 'x_agent-manager_validate_agent': {
          if (scenario.validateError) {
            throw scenario.validateError;
          }
          const errors = scenario.violations?.[args.harness as string];
          return {
            valid: !errors,
            errors,
            mode: 'update',
            manifests: { ociRepository: '', helmRelease: '', values: {} },
          };
        }
        case 'x_agent-manager_update_agent':
          if (scenario.updateError) {
            throw scenario.updateError;
          }
          if (args.mode === 'commit' && args.dryRun) {
            if (scenario.commitDryRunError) {
              throw scenario.commitDryRunError;
            }
            return {
              ...committedTo(),
              dryRun: true,
              agent: AGENT,
              before: {},
              after: {},
              changed: ['agent.harness'],
              manifests: { ociRepository: '', helmRelease: '', values: {} },
            };
          }
          if (args.mode === 'commit') {
            return committedTo('https://github.com/giantswarm/agents/pull/9');
          }
          return {
            agent: { ...AGENT, harness: args.harness },
            before: { agent: { harness: 'kagent' } },
            after: { agent: { harness: args.harness } },
            changed: ['agent.harness'],
            manifests: { ociRepository: '', helmRelease: '', values: {} },
            requestedBy: 'admin@lab.local',
          };
        default:
          throw new Error(`unexpected tool ${name}`);
      }
    },
  );
  // validate_agent takes the read's version; nothing else is described.
  const describeTool = jest.fn(async (name: string) => {
    if (name === 'x_agent-manager_validate_agent') {
      return {
        name,
        inputSchema: { properties: { etag: {}, expectedGeneration: {} } },
      };
    }
    throw new Error(`Tool not found: ${name}`);
  });
  return { api: { callTool, describeTool } as unknown as MusterApi, callTool };
}

const analyticsApi = mockApis.analytics.mock();
const onChanged = jest.fn();
const onOpenChange = jest.fn();

/** Hands the page's read a newer version, as its query refreshing would. */
let refreshRead: (precondition: AgentWritePrecondition) => void = () => {};

function Host({
  mode,
  precondition: read,
}: {
  mode: 'apply' | 'commit';
  precondition?: AgentWritePrecondition;
}) {
  const updating = useUpdateAgent('gazelle');
  const [precondition, setPrecondition] = useState(read);
  refreshRead = setPrecondition;
  return (
    <AgentChangeHarnessDialog
      installation="gazelle"
      namespace="kagent"
      name="pr-reviewer"
      displayName="PR reviewer"
      currentHarness="kagent"
      isOpen
      mode={mode}
      onOpenChange={onOpenChange}
      updating={updating}
      precondition={precondition}
      editHref="/agents/gazelle/kagent/pr-reviewer/edit"
      onChanged={onChanged}
    />
  );
}

async function renderDialog(scenario: Scenario = {}) {
  const { api, callTool } = makeMusterApi(scenario);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, api],
        [externalUrlConsentApiRef, new ExternalUrlConsentManager(jest.fn())],
        [analyticsApiRef, analyticsApi],
      ]}
    >
      <QueryClientProvider client={queryClient}>
        <Host
          mode={scenario.commit ? 'commit' : 'apply'}
          precondition={scenario.precondition}
        />
      </QueryClientProvider>
    </TestApiProvider>,
  );
  return { callTool };
}

function calls(callTool: jest.Mock, tool: string) {
  return callTool.mock.calls
    .filter(([name]) => name === `x_agent-manager_${tool}`)
    .map(([, args]) => args);
}

beforeEach(() => {
  onChanged.mockReset();
  onOpenChange.mockReset();
  mockUseResources.mockReset();
  mockUseResources.mockReturnValue({
    resources: HARNESSES,
    errors: [],
    isLoading: false,
  });
});

describe('AgentChangeHarnessDialog', () => {
  it("lists the namespace's Harnesses with the current one shown and not pickable, and asks nothing until another is picked", async () => {
    const { callTool } = await renderDialog();

    const runtime = screen.getByRole('radiogroup', { name: 'Runtime' });
    const cards = within(runtime).getAllByRole('radio');
    expect(cards).toHaveLength(3);
    const current = within(runtime).getByRole('radio', {
      name: /Harness kagent, current runtime/,
    });
    expect(current).toHaveAttribute('aria-disabled', 'true');
    expect(current).toHaveTextContent('Current runtime');
    expect(
      screen.getByText(/Running Sessions stay on Declarative \(Go ADK\)/),
    ).toBeInTheDocument();
    expect(calls(callTool, 'validate_agent')).toHaveLength(0);
    expect(
      screen.getByRole('button', { name: 'Change Harness' }),
    ).toBeDisabled();
  });

  it('words an extra egress origin the coding Harness refuses, and links to the edit page', async () => {
    await renderDialog({
      violations: {
        codex: [
          'invalid request: egress origin "https://registry.npmjs.org" is not one of Harness codex\'s origins (https://github.com): a coding agent reaches its Harness\'s origins only, which the platform sets',
        ],
      },
    });

    await userEvent.click(
      screen.getByRole('radio', { name: /Codex, Harness codex/ }),
    );

    expect(
      await screen.findByText(
        'Codex agents can only reach addresses the platform allows. Remove https://registry.npmjs.org, or ask your platform team to allow it.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/checks refused/)).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Edit the agent' }),
    ).toHaveAttribute('href', '/agents/gazelle/kagent/pr-reviewer/edit');
    expect(
      screen.getByRole('button', { name: 'Change Harness' }),
    ).toBeDisabled();
  });

  it('lists every check the new Harness refuses, blocks the change and links to the edit page', async () => {
    const { callTool } = await renderDialog({
      violations: { codex: [CODEX_REFUSAL] },
    });

    await userEvent.click(
      screen.getByRole('radio', { name: /Codex, Harness codex/ }),
    );

    expect(
      await screen.findByText('This agent cannot be moved to Codex'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The platform’s checks refused this configuration. Change what the technical details name, or ask your platform team for help.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Technical details' }),
    );
    const violations = screen.getByRole('list', { name: 'Violations' });
    expect(violations).toHaveTextContent(
      'speaks the OpenAI Responses API only',
    );
    expect(
      screen.getByRole('link', { name: 'Edit the agent' }),
    ).toHaveAttribute('href', '/agents/gazelle/kagent/pr-reviewer/edit');
    expect(
      screen.getByRole('button', { name: 'Change Harness' }),
    ).toBeDisabled();
    expect(calls(callTool, 'validate_agent')).toEqual([
      {
        namespace: 'kagent',
        name: 'pr-reviewer',
        harness: 'codex',
        update: true,
      },
    ]);
    expect(calls(callTool, 'update_agent')).toHaveLength(0);
  });

  it("shows agent-manager's refusal of the dry run itself and blocks the change", async () => {
    await renderDialog({
      validateError: new Error(
        'invalid_request: harness "opencode" does not exist in namespace kagent',
      ),
    });

    await userEvent.click(
      screen.getByRole('radio', { name: /Codex, Harness codex/ }),
    );

    expect(
      await screen.findByText('agent-manager refuses the change'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/does not exist in namespace kagent/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Change Harness' }),
    ).toBeDisabled();
  });

  it('moves the agent with harness and nothing else once every check passes, and reports the runtimes before and after', async () => {
    const { callTool } = await renderDialog({
      violations: { codex: [CODEX_REFUSAL] },
    });

    await userEvent.click(
      screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
    );
    expect(await screen.findByText(/Every check passes/)).toBeInTheDocument();
    expect(
      screen.getByText(
        /new Sessions start on Claude Code once its revision is Ready/,
      ),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Change Harness' }),
    );

    await waitFor(() =>
      expect(onChanged).toHaveBeenCalledWith(
        'Declarative (Go ADK)',
        'Claude Code',
        'admin@lab.local',
        undefined,
      ),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(calls(callTool, 'update_agent')).toEqual([
      { namespace: 'kagent', name: 'pr-reviewer', harness: 'claude' },
    ]);
  });

  it.each([
    [{ etag: 'W/"pr-reviewer-7"' }],
    [{ expectedGeneration: 7 }],
  ] as const)(
    'moves the agent conditioned on the version the page read: %j',
    async precondition => {
      const { callTool } = await renderDialog({ precondition });

      await userEvent.click(
        screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
      );
      await screen.findByText(/Every check passes/);
      await userEvent.click(
        screen.getByRole('button', { name: 'Change Harness' }),
      );

      await waitFor(() => expect(onChanged).toHaveBeenCalled());
      expect(calls(callTool, 'update_agent')).toEqual([
        {
          namespace: 'kagent',
          name: 'pr-reviewer',
          harness: 'claude',
          ...precondition,
        },
      ]);
    },
  );

  it.each([
    [
      { etag: 'W/"pr-reviewer-7"' },
      'conflict: Operation cannot be fulfilled on helmreleases.helm.toolkit.fluxcd.io "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
    ],
    [
      { expectedGeneration: 7 },
      'conflict: agent kagent/pr-reviewer changed since it was read (generation 8 now, expectedGeneration 7): read it again with get_agent and apply the change to what it holds now',
    ],
  ] as const)(
    'says the agent changed since it was opened for a stale %j',
    async (precondition, refusal) => {
      await renderDialog({ precondition, updateError: new Error(refusal) });

      await userEvent.click(
        screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
      );
      await screen.findByText(/Every check passes/);
      await userEvent.click(
        screen.getByRole('button', { name: 'Change Harness' }),
      );

      expect(
        await screen.findByText(/^This agent changed since you opened it\./),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/has been modified|expectedGeneration 7/),
      ).toBeNull();
      expect(onChanged).not.toHaveBeenCalled();
    },
  );

  it('writes with the version it opened on, not one the page read later', async () => {
    const { callTool } = await renderDialog({
      precondition: { etag: 'W/"opened-on"' },
    });

    await userEvent.click(
      screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
    );
    await screen.findByText(/Every check passes/);
    act(() => refreshRead({ etag: 'W/"read-later"' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Change Harness' }),
    );

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls(callTool, 'update_agent')).toEqual([
      {
        namespace: 'kagent',
        name: 'pr-reviewer',
        harness: 'claude',
        etag: 'W/"opened-on"',
      },
    ]);
  });

  it('keeps the dialog open with the write refused in agent-manager’s words', async () => {
    await renderDialog({
      updateError: new Error(
        'invalid_request: egress origin "https://example.com" is not one of Harness claude\'s origins',
      ),
    });

    await userEvent.click(
      screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
    );
    await screen.findByText(/Every check passes/);
    await userEvent.click(
      screen.getByRole('button', { name: 'Change Harness' }),
    );

    expect(
      await screen.findByText(/is not one of Harness claude's origins/),
    ).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  // The write's refusal for want of the sign-in used to hide the dialog's
  // error and show no alert. Signed in, it is cleared; the person confirms
  // again.
  it('asks for the sign-in when the change is refused for want of it, and clears it once it lands', async () => {
    const { callTool } = await renderDialog({
      updateError: new MusterUnauthorizedError(
        "auth_required: server 'agent-manager' requires authentication; sign in to it to use its tools.",
        'server_sign_in_required',
        'agent-manager',
        'gazelle',
      ),
    });
    await userEvent.click(
      screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
    );
    await screen.findByText(/Every check passes/);
    await userEvent.click(
      screen.getByRole('button', { name: 'Change Harness' }),
    );
    expect(
      await screen.findByText('Sign in to agent-manager'),
    ).toBeInTheDocument();

    await signInLands();

    await waitFor(() =>
      expect(
        screen.queryByText('Sign in to agent-manager'),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.getByRole('button', { name: 'Change Harness' }),
    ).toBeEnabled();
    expect(
      callTool.mock.calls.filter(
        ([tool]) => tool === 'x_agent-manager_update_agent',
      ),
    ).toHaveLength(1);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('says in plain words where the Harness is changed instead when agent-manager has no file for the release', async () => {
    await renderDialog({
      commit: true,
      updateError: new Error(
        "conflict: conflict: HelmRelease flux-giantswarm/pr-reviewer is not in agent-manager's directory management-clusters/gazelle/extras/agent-manager of giantswarm/giantswarm-management-clusters (no management-clusters/gazelle/extras/agent-manager/pr-reviewer.yaml there): change it in the file that defines it",
      ),
    });
    await userEvent.click(
      screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
    );

    expect(
      await screen.findByText('The Harness cannot be changed here'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /^This agent is defined in Git outside the directory the portal writes to\. Change the Harness in the file that defines it in/,
      ),
    ).toBeInTheDocument();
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
        'management-clusters/gazelle/extras/agent-manager/pr-reviewer.yaml',
      ),
    ).not.toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Open pull request' }),
    ).not.toBeInTheDocument();
  });

  it('previews the version it opened on and offers no change when that one is stale', async () => {
    const { callTool } = await renderDialog({
      precondition: { etag: 'W/"pr-reviewer-7"' },
      validateError: new Error(
        'conflict: Operation cannot be fulfilled on helmreleases.helm.toolkit.fluxcd.io "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
      ),
    });

    await userEvent.click(
      screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
    );

    expect(
      await screen.findByText(/^This agent changed since you opened it\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/has been modified/)).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Change Harness' }),
    ).toBeDisabled();
    expect(calls(callTool, 'validate_agent')[0]).toMatchObject({
      etag: 'W/"pr-reviewer-7"',
    });
    expect(
      calls(callTool, 'update_agent').filter(args => !args.dryRun),
    ).toEqual([]);
  });

  it.each([
    [
      'etag',
      'conflict: Operation cannot be fulfilled on helmreleases.helm.toolkit.fluxcd.io "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
    ],
    [
      'generation',
      'conflict: agent kagent/pr-reviewer changed since it was read (generation 8 now, expectedGeneration 7): read it again with get_agent and apply the change to what it holds now',
    ],
  ])(
    'offers no pull request when its dry run meets a stale %s',
    async (_kind, refusal) => {
      const { callTool } = await renderDialog({
        commit: true,
        precondition: { etag: 'W/"pr-reviewer-7"' },
        commitDryRunError: new Error(refusal),
      });

      await userEvent.click(
        screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
      );

      expect(
        await screen.findByText(
          'This agent changed since you opened it. Nothing was changed. Close this dialog, reload the agent and change its Harness again.',
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/has been modified|expectedGeneration 7/),
      ).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Open pull request' }),
      ).toBeDisabled();
      expect(
        calls(callTool, 'update_agent').filter(args => !args.dryRun),
      ).toEqual([]);
    },
  );

  it('opens a pull request for an agent applied from git and shows it', async () => {
    const { callTool } = await renderDialog({
      commit: true,
      precondition: { etag: 'W/"pr-reviewer-7"' },
    });

    expect(
      screen.getByText(/agent-manager opens a pull request as you/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('radio', { name: /Claude Code, Harness claude/ }),
    );
    expect(
      await screen.findByText(
        /Confirming opens a pull request moving the agent to Claude Code/,
      ),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Open pull request' }),
    );

    expect(
      await screen.findByRole('link', { name: /Review pull request/ }),
    ).toHaveAttribute('href', 'https://github.com/giantswarm/agents/pull/9');
    expect(onChanged).not.toHaveBeenCalled();
    expect(calls(callTool, 'validate_agent')).toEqual([
      {
        namespace: 'kagent',
        name: 'pr-reviewer',
        harness: 'claude',
        // The preview is of the version the write carries.
        etag: 'W/"pr-reviewer-7"',
        update: true,
        mode: 'commit',
      },
    ]);
    expect(
      calls(callTool, 'update_agent').filter(args => !args.dryRun),
    ).toEqual([
      {
        namespace: 'kagent',
        name: 'pr-reviewer',
        harness: 'claude',
        etag: 'W/"pr-reviewer-7"',
        mode: 'commit',
      },
    ]);
  });
});
