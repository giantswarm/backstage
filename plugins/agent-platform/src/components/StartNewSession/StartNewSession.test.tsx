import { identityApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { useState } from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { NEW_SESSION_STATE_KEY } from '../../hooks/useNewSessionHandoff';
import {
  agentsRouteRef,
  installationsExternalRouteRef,
  sessionsRouteRef,
} from '../../routes';
import type { AgentRow, AgentsContextValue } from '../AgentsDataProvider';
import {
  NEW_SESSION_DRAFT_NAME,
  StartNewSession,
  type StartNewSessionProps,
} from './StartNewSession';

jest.mock('../../hooks/useAgentAvatarUrl', () => ({
  useAgentAvatarUrl: () => () => 'https://avatars.example/agent.png',
}));

// The picker's reads are the hook's own tests'; here the installation offers none.
jest.mock('../../hooks/useSessionWorkspaces', () => ({
  ...jest.requireActual('../../hooks/useSessionWorkspaces'),
  useSessionWorkspaces: () => ({ workspaces: [], isLoading: false }),
}));

// The toolchain picker's reads are its own tests'; here it is not offered.
jest.mock('../ToolchainPicker', () => ({ ToolchainPicker: () => null }));

const mockUseAgents = jest.fn<AgentsContextValue, []>();
jest.mock('../AgentsDataProvider', () => ({
  ...jest.requireActual('../AgentsDataProvider'),
  useAgents: () => mockUseAgents(),
}));

const mockCreateSession = jest.fn();
const mockUseCreateSession = jest.fn();
jest.mock('../../hooks/useCreateSession', () => ({
  useCreateSession: (entryPoint: string) => mockUseCreateSession(entryPoint),
}));

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

const sre: AgentRow = {
  id: 'gazelle/kagent/sre-agent',
  installation: 'gazelle',
  namespace: 'kagent',
  name: 'SRE Agent',
  technicalName: 'sre-agent',
  description: 'Investigates incidents',
  tags: [],
  skillCount: 3,
  readiness: 'ready',
};

const loadedAgents: AgentsContextValue = {
  rows: [sre],
  scope: 'all',
  installations: ['gazelle'],
  isLoading: false,
  isLoadingMore: false,
  hasInstallations: true,
  unreachableInstallations: [],
  noAccessInstallations: [],
  kagentMissing: undefined,
  kagentSwitchedOff: [],
  unknownPin: undefined,
  inventoryFailure: undefined,
  retry: async () => {},
};

function render(props: StartNewSessionProps, { agentsBound = true } = {}) {
  return renderInTestApp(<StartNewSession {...props} />, {
    mountedRoutes: {
      '/sessions': sessionsRouteRef,
      ...(agentsBound && { '/customize/agents': agentsRouteRef }),
      '/installations': installationsExternalRouteRef,
    },
  });
}

const prompt = () => screen.getByRole('textbox', { name: 'Prompt' });

/** The new-session drafts the tab keeps, whoever they belong to. */
function storedDrafts(): unknown[] {
  return Object.keys(window.sessionStorage)
    .filter(key => key.startsWith(`gs-draft:${NEW_SESSION_DRAFT_NAME}:`))
    .map(key => JSON.parse(window.sessionStorage.getItem(key)!).value);
}

const agentPicker = () =>
  screen
    .getAllByRole('button')
    .find(button => button.getAttribute('aria-haspopup') === 'listbox')!;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  mockNavigate.mockReset();
  mockCreateSession.mockReset();
  mockCreateSession.mockResolvedValue('new-session-id');
  mockUseCreateSession.mockReset();
  mockUseCreateSession.mockReturnValue({
    createSession: mockCreateSession,
    isCreating: false,
    error: null,
    reset: jest.fn(),
  });
  mockUseAgents.mockReturnValue(loadedAgents);
});

describe('StartNewSession', () => {
  it('reports sessions under the entry point it is given', async () => {
    await render({ entryPoint: 'home' });

    expect(mockUseCreateSession).toHaveBeenCalledWith('home');
  });

  it('starts a session and lands on it with the prompt in hand', async () => {
    await render({ entryPoint: 'home', layout: 'standalone' });

    await userEvent.type(prompt(), 'Why is the ingress failing?');
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));

    expect(mockCreateSession).toHaveBeenCalledWith({
      agent: sre,
      prompt: 'Why is the ingress failing?',
    });
    expect(mockNavigate).toHaveBeenCalledWith(
      '/sessions/gazelle/new-session-id',
      {
        state: {
          [NEW_SESSION_STATE_KEY]: {
            text: 'Why is the ingress failing?',
            agentNamespace: 'kagent',
            agentName: 'sre-agent',
          },
        },
      },
    );
  });

  it('inline, sits collapsed under its own heading', async () => {
    await render({ entryPoint: 'sessionsList' });

    expect(screen.getByText('Start a new session')).toBeInTheDocument();
    expect(prompt()).toHaveAttribute('rows', '1');
  });

  it('standalone, renders the expanded composer with no heading or card', async () => {
    await render({ entryPoint: 'home', layout: 'standalone' });

    expect(prompt()).toHaveAttribute('rows', '3');
    expect(screen.queryByText('Start a new session')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Start your first session' }),
    ).not.toBeInTheDocument();
  });

  it('on first run, renders the composer in the invitation card', async () => {
    await render({ entryPoint: 'sessionsList', layout: 'firstRun' });

    expect(
      screen.getByRole('heading', { name: 'Start your first session' }),
    ).toBeInTheDocument();
  });

  it('inline, renders nothing while the agents are loading', async () => {
    mockUseAgents.mockReturnValue({ ...loadedAgents, isLoading: true });

    await render({ entryPoint: 'sessionsList' });

    expect(screen.queryByTestId('progress')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: 'Prompt' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Start a new session')).not.toBeInTheDocument();
  });

  it('standalone, shows the composer with its picker waiting while the agents load', async () => {
    mockUseAgents.mockReturnValue({
      ...loadedAgents,
      rows: [],
      isLoading: true,
    });

    await render({ entryPoint: 'home', layout: 'standalone' });

    // The layout stands from the first render, so it does not pop in when
    // the agents arrive.
    expect(
      await screen.findByRole('textbox', { name: 'Prompt' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Reading your agents…').length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText('Start a new session')).not.toBeInTheDocument();
  });

  it('says kagent is missing in place of the composer, even while the agents load', async () => {
    mockUseAgents.mockReturnValue({
      ...loadedAgents,
      rows: [],
      scope: 'dingo',
      installations: [],
      isLoading: true,
      kagentMissing: { installations: ['dingo'], canChooseAnother: true },
    });

    await render({ entryPoint: 'home', layout: 'standalone' });

    expect(
      screen.getByRole('heading', { name: 'kagent is not installed on dingo' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Go to Installations' }),
    ).toHaveAttribute('href', '/installations');
    expect(
      screen.queryByRole('textbox', { name: 'Prompt' }),
    ).not.toBeInTheDocument();
  });

  it('inline, says no environment in reach runs kagent instead of a full card', async () => {
    mockUseAgents.mockReturnValue({
      ...loadedAgents,
      rows: [],
      scope: 'dingo',
      installations: [],
      kagentMissing: { installations: ['dingo'], canChooseAnother: true },
    });

    await render({ entryPoint: 'sessionsList' });

    expect(
      screen.getByText('No environment this portal can reach runs kagent.'),
    ).toHaveAttribute('data-variant', 'body-small');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  describe("when the agents' installation cannot start sessions as the person", () => {
    const blocker =
      "Muster on gazelle has no per-user sign-in in this portal, so agent-manager would act under muster's shared identity instead of as you.";

    beforeEach(() => {
      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [{ ...sre, sessionBlocker: blocker }],
      });
    });

    it('says nothing while it is still being asked', async () => {
      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [{ ...sre, isSessionPending: true }],
      });
      await render({ entryPoint: 'sessionsList' });

      expect(
        screen.queryByRole('textbox', { name: 'Prompt' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Sessions cannot start/),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/not ready/)).not.toBeInTheDocument();
    });

    it('keeps the home composer standing while it is still being asked', async () => {
      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [{ ...sre, isSessionPending: true }],
      });
      await render({
        entryPoint: 'home',
        layout: 'standalone',
        // As the home page lists them.
        composerProps: { showUnavailable: true },
      });

      expect(
        screen.getByRole('textbox', { name: 'Prompt' }),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Checking whether sessions can start…'),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/Sessions cannot start/),
      ).not.toBeInTheDocument();
    });

    it('offers no composer and says why, instead of a Start that ends in a refusal', async () => {
      await render({ entryPoint: 'sessionsList' });

      expect(
        screen.queryByRole('textbox', { name: 'Prompt' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(`Sessions cannot start from this portal. ${blocker}`),
      ).toBeInTheDocument();
    });
  });

  describe('when no agent is ready', () => {
    beforeEach(() => {
      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [{ ...sre, readiness: 'notReady' }],
      });
    });

    it('inline, points at the neighbouring Agents tab', async () => {
      await render({ entryPoint: 'sessionsList' });

      expect(
        screen.getByText(
          'The only agent is not ready for a session. The Agents tab says why.',
        ),
      ).toHaveAttribute('data-variant', 'body-small');
    });

    it('standalone, links to the Agents tab', async () => {
      await render({ entryPoint: 'home', layout: 'standalone' });

      expect(
        screen.getByRole('link', { name: 'See why on the Agents tab.' }),
      ).toHaveAttribute('href', '/customize/agents');
    });

    it('standalone, says only what is wrong when the Agents tab is not bound', async () => {
      await render(
        { entryPoint: 'home', layout: 'standalone' },
        { agentsBound: false },
      );

      expect(
        screen.getByText('The only agent is not ready for a session.'),
      ).toHaveAttribute('data-variant', 'body-medium');
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      expect(screen.queryByText(/Agents tab/)).not.toBeInTheDocument();
    });
  });

  describe('with a draft', () => {
    const docs: AgentRow = {
      ...sre,
      id: 'gazelle/kagent/docs-agent',
      name: 'Docs Agent',
      technicalName: 'docs-agent',
    };
    const props: StartNewSessionProps = {
      entryPoint: 'home',
      layout: 'standalone',
      draftName: NEW_SESSION_DRAFT_NAME,
    };

    beforeEach(() => {
      mockUseAgents.mockReturnValue({ ...loadedAgents, rows: [sre, docs] });
    });

    /** A draft the tab kept; the test app signs in as the guest. */
    function storeDraft(value: { prompt: string; agentId?: string }) {
      window.sessionStorage.setItem(
        `gs-draft:${NEW_SESSION_DRAFT_NAME}:user:default/guest`,
        JSON.stringify({ version: 1, value }),
      );
    }

    async function writeDraft() {
      await userEvent.click(agentPicker());
      await userEvent.click(
        await screen.findByRole('option', { name: /Docs Agent/ }),
      );
      await userEvent.type(prompt(), 'Summarise the runbook');
    }

    it('keeps the unsent prompt and the chosen agent in the tab', async () => {
      await render(props);
      await writeDraft();

      await waitFor(() =>
        expect(storedDrafts()).toEqual([
          { prompt: 'Summarise the runbook', agentId: docs.id },
        ]),
      );
    });

    it('gives them back when the page is opened again in the tab', async () => {
      const first = await render(props);
      await writeDraft();
      await waitFor(() => expect(storedDrafts()).toHaveLength(1));
      first.unmount();

      await render(props);

      await waitFor(() =>
        expect(prompt()).toHaveValue('Summarise the runbook'),
      );
      expect(agentPicker()).toHaveTextContent('Docs Agent');
    });

    it('restores the agent once it is read, over the one preselected meanwhile', async () => {
      storeDraft({ prompt: 'Summarise the runbook', agentId: docs.id });
      // Only the SRE agent is read so far, which the composer preselects as
      // the sole one.
      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [sre],
        isLoadingMore: true,
      });
      let readMore = () => {};
      function Page() {
        const [, setReads] = useState(0);
        readMore = () => setReads(count => count + 1);
        return <StartNewSession {...props} />;
      }
      await renderInTestApp(<Page />, {
        mountedRoutes: { '/sessions': sessionsRouteRef },
      });
      await waitFor(() =>
        expect(prompt()).toHaveValue('Summarise the runbook'),
      );
      expect(agentPicker()).toHaveTextContent('SRE Agent');
      // The preselection is not the person's: the restored agent stays kept,
      // for a reload before it is read.
      expect(storedDrafts()).toEqual([
        { prompt: 'Summarise the runbook', agentId: docs.id },
      ]);

      mockUseAgents.mockReturnValue({ ...loadedAgents, rows: [sre, docs] });
      act(() => readMore());

      await waitFor(() =>
        expect(agentPicker()).toHaveTextContent('Docs Agent'),
      );
      expect(storedDrafts()).toEqual([
        { prompt: 'Summarise the runbook', agentId: docs.id },
      ]);
    });

    it("keeps the person's pick and restores the prompt when the draft is read after it", async () => {
      storeDraft({ prompt: 'Summarise the runbook', agentId: docs.id });
      let identify: () => void = () => {};
      const identityRead = new Promise<void>(resolve => {
        identify = resolve;
      });
      await renderInTestApp(<StartNewSession {...props} />, {
        apis: [
          [
            identityApiRef,
            mockApis.identity.mock({
              getBackstageIdentity: async () => {
                await identityRead;
                return {
                  type: 'user',
                  userEntityRef: 'user:default/guest',
                  ownershipEntityRefs: [],
                };
              },
            }),
          ],
        ],
        mountedRoutes: { '/sessions': sessionsRouteRef },
      });

      await userEvent.click(agentPicker());
      await userEvent.click(
        await screen.findByRole('option', { name: /SRE Agent/ }),
      );
      await act(async () => identify());

      await waitFor(() =>
        expect(storedDrafts()).toEqual([
          { prompt: 'Summarise the runbook', agentId: sre.id },
        ]),
      );
      expect(agentPicker()).toHaveTextContent('SRE Agent');
      expect(prompt()).toHaveValue('Summarise the runbook');
    });

    it('keeps what the person typed when the draft is read after it', async () => {
      storeDraft({ prompt: 'Summarise the runbook', agentId: docs.id });
      let identify: () => void = () => {};
      const identityRead = new Promise<void>(resolve => {
        identify = resolve;
      });
      // A sole agent: the field takes text before any pick.
      mockUseAgents.mockReturnValue(loadedAgents);
      await renderInTestApp(<StartNewSession {...props} />, {
        apis: [
          [
            identityApiRef,
            mockApis.identity.mock({
              getBackstageIdentity: async () => {
                await identityRead;
                return {
                  type: 'user',
                  userEntityRef: 'user:default/guest',
                  ownershipEntityRefs: [],
                };
              },
            }),
          ],
        ],
        mountedRoutes: { '/sessions': sessionsRouteRef },
      });

      await userEvent.type(prompt(), 'Something new');
      await act(async () => identify());

      await waitFor(() =>
        expect(storedDrafts()).toEqual([
          { prompt: 'Something new', agentId: docs.id },
        ]),
      );
      expect(prompt()).toHaveValue('Something new');
    });

    it("prefers the caller's agent, a ?agent= link, over the restored one", async () => {
      storeDraft({ prompt: 'Summarise the runbook', agentId: docs.id });
      await render({ ...props, composerProps: { defaultAgent: sre } });

      await waitFor(() =>
        expect(prompt()).toHaveValue('Summarise the runbook'),
      );
      expect(agentPicker()).toHaveTextContent('SRE Agent');
    });

    it('restores a stored draft over the initial prompt', async () => {
      storeDraft({ prompt: 'Summarise the runbook', agentId: docs.id });
      await render({ ...props, composerProps: { initialPrompt: 'Hello' } });

      await waitFor(() =>
        expect(prompt()).toHaveValue('Summarise the runbook'),
      );
      expect(storedDrafts()).toEqual([
        { prompt: 'Summarise the runbook', agentId: docs.id },
      ]);
    });

    it('drops the draft once the session starts', async () => {
      await render(props);
      await writeDraft();
      await waitFor(() => expect(storedDrafts()).toHaveLength(1));

      await userEvent.click(screen.getByRole('button', { name: 'Start' }));

      await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
      expect(storedDrafts()).toEqual([]);
    });

    it('keeps the draft when the session could not start', async () => {
      mockCreateSession.mockRejectedValue(new Error('agent-manager is down'));
      await render(props);
      await writeDraft();

      await userEvent.click(screen.getByRole('button', { name: 'Start' }));

      await waitFor(() => expect(mockCreateSession).toHaveBeenCalled());
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(storedDrafts()).toEqual([
        { prompt: 'Summarise the runbook', agentId: docs.id },
      ]);
    });

    it('stores nothing without a draft name', async () => {
      await render({ entryPoint: 'home', layout: 'standalone' });
      await writeDraft();

      expect(Object.keys(window.sessionStorage)).toEqual([]);
    });
  });
});
