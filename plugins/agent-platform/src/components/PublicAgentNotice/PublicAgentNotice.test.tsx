import { useState } from 'react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ToolSummary } from '@giantswarm/backstage-plugin-muster-react';

import type { ToolsetResolution } from '../../hooks/useToolsetResolution';
import { agentsRouteRef } from '../../routes';
import {
  PublicAgentNoticeProvider,
  usePublicAgentNotice,
  type PublicAgentNoticeRequest,
} from './PublicAgentNotice';

// What the toolset resolves to for the person, through their muster session.
let resolution: ToolsetResolution;
jest.mock('../../hooks/useToolsetResolution', () => ({
  useToolsetResolution: () => resolution,
}));
jest.mock('../../hooks/useMusterServers', () => ({
  useMusterServers: () => ({ servers: [] }),
}));
// agent-manager's `get_agent`, for a row that carries no toolset.
let agentRead: {
  agent?: {
    toolset?: string[];
    implicitFullAccess?: boolean;
    releaseWithheld?: string;
  };
  isLoading: boolean;
};
jest.mock('../../hooks/useAgentManagerAgent', () => ({
  useAgentManagerAgent: (
    _installation: string,
    _namespace: string,
    _name: string,
    options: { enabled: boolean },
  ) => (options.enabled ? agentRead : { isLoading: false }),
}));

const RESOLVED: ToolsetResolution = {
  tools: [
    { name: 'x_github_search_issues', kind: 'tool' } as ToolSummary,
    { name: 'x_github_get_issue', kind: 'tool' } as ToolSummary,
  ],
  unmatched: [],
  truncated: false,
  isLoading: false,
  status: 'resolved',
};

const DECLARED: PublicAgentNoticeRequest = {
  agent: {
    name: 'Onboarding guide',
    technicalName: 'onboarding-guide',
    namespace: 'share-c07',
    installation: 'gazelle',
    toolset: {
      state: 'declared',
      selectors: ['server:github'],
      carrier: 'onboarding-guide',
    },
  },
  owner: { organization: 'quince', displayName: 'Quince', member: false },
};

/** A page that starts a public agent, and says what the notice answered. */
function Starter({ request }: { request: PublicAgentNoticeRequest }) {
  const confirm = usePublicAgentNotice()!;
  const [answer, setAnswer] = useState('');
  return (
    <>
      <button
        type="button"
        onClick={() =>
          confirm(request).then(start => setAnswer(start ? 'start' : 'cancel'))
        }
      >
        Start
      </button>
      <output>{answer}</output>
    </>
  );
}

async function openNotice(request: PublicAgentNoticeRequest = DECLARED) {
  await renderInTestApp(
    <PublicAgentNoticeProvider>
      <Starter request={request} />
    </PublicAgentNoticeProvider>,
    { mountedRoutes: { '/customize/agents': agentsRouteRef } },
  );
  await userEvent.click(screen.getByRole('button', { name: 'Start' }));
  return screen.findByRole('dialog');
}

beforeEach(() => {
  resolution = RESOLVED;
  agentRead = { isLoading: false };
});

describe('PublicAgentNoticeProvider', () => {
  it('names the organization, says the agent acts as the person, and lists its tools before the start', async () => {
    const dialog = await openNotice();

    expect(dialog).toHaveTextContent('Start a session with Onboarding guide?');
    expect(dialog).toHaveTextContent(
      'Onboarding guide is a public agent of the Quince organization, and you are not a member of it.',
    );
    expect(dialog).toHaveTextContent(
      'It acts as you: every tool it calls runs with your rights.',
    );
    expect(dialog).toHaveTextContent('x_github_search_issues');

    await userEvent.click(
      screen.getByRole('button', { name: 'Start session' }),
    );

    expect(screen.getByRole('status')).toHaveTextContent('start');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('starts nothing on Cancel', async () => {
    await openNotice();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('status')).toHaveTextContent('cancel');
  });

  it('holds Start session while the tools are still resolved', async () => {
    resolution = { ...RESOLVED, tools: [], status: 'loading', isLoading: true };
    await openNotice();

    expect(
      screen.getByRole('button', { name: 'Start session' }),
    ).toBeDisabled();
  });

  it('reads the toolset from agent-manager for a row that carries none, and lists its tools', async () => {
    agentRead = { agent: { toolset: ['server:github'] }, isLoading: false };
    const dialog = await openNotice({
      ...DECLARED,
      agent: { ...DECLARED.agent, toolset: undefined },
    });

    expect(dialog).toHaveTextContent('x_github_search_issues');
    expect(screen.getByRole('button', { name: 'Start session' })).toBeEnabled();
  });

  it.each([
    ['a carrier read still pending', undefined],
    [
      'a carrier list denied',
      { state: 'unresolved', carrier: 'onboarding-guide' } as const,
    ],
  ])(
    "does not take agent-manager's full access as proof with %s",
    async (_case, toolset) => {
      // It reads only a literal header, so a sourced one looks absent to it.
      agentRead = {
        agent: { implicitFullAccess: true, releaseWithheld: 'forbidden' },
        isLoading: false,
      };
      const dialog = await openNotice({
        ...DECLARED,
        agent: { ...DECLARED.agent, toolset },
      });

      expect(dialog).toHaveTextContent("Could not read the agent's tools");
      expect(dialog).not.toHaveTextContent('Full gateway access');
    },
  );

  it('says full gateway access where the carrier itself has no header', async () => {
    const dialog = await openNotice({
      ...DECLARED,
      agent: {
        ...DECLARED.agent,
        toolset: { state: 'implicit-full', carrier: 'onboarding-guide' },
      },
    });

    expect(dialog).toHaveTextContent('Full gateway access');
  });

  it('keeps a sourced toolset unknown rather than reading it as full access', async () => {
    // agent-manager cannot read a sourced header either: it calls it absent.
    agentRead = {
      agent: { implicitFullAccess: true, releaseWithheld: 'forbidden' },
      isLoading: false,
    };
    const dialog = await openNotice({
      ...DECLARED,
      agent: {
        ...DECLARED.agent,
        toolset: {
          state: 'unresolved',
          carrier: 'onboarding-guide',
          sourced: true,
        },
      },
    });

    expect(dialog).toHaveTextContent("Could not read the agent's tools");
    expect(dialog).not.toHaveTextContent('Full gateway access');
  });

  it('says so when the agent’s tools cannot be read, rather than listing none', async () => {
    // Neither its carrier nor agent-manager could be read.
    const dialog = await openNotice({
      ...DECLARED,
      agent: {
        ...DECLARED.agent,
        toolset: { state: 'unresolved', carrier: 'onboarding-guide' },
      },
    });

    expect(dialog).toHaveTextContent("Could not read the agent's tools");
    expect(screen.getByRole('button', { name: 'Start session' })).toBeEnabled();
  });
});
