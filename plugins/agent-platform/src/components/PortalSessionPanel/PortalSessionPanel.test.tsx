import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import type { AgentSessionPanelAvailability } from '@giantswarm/backstage-plugin-agent-platform-react';

import { AgentSessionPanel } from '../../apis/AgentSessionPanel';
import type { AgentRow } from '../AgentsDataProvider';
import { PortalSessionPanel } from './PortalSessionPanel';

function mockPassThrough({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
jest.mock('../QueryClientProvider', () => ({
  QueryClientProvider: mockPassThrough,
}));
jest.mock('../OrganizationDirectoryProvider', () => ({
  OrganizationDirectoryProvider: mockPassThrough,
}));
jest.mock('../ModelConfigsProvider', () => ({
  ModelConfigsProvider: mockPassThrough,
}));
jest.mock('../AgentsDataProvider', () => ({
  AgentsDataProvider: mockPassThrough,
}));
jest.mock('../AgentPlatformCookieAuth', () => ({
  AgentPlatformCookieAuth: mockPassThrough,
}));

let assistant: {
  agent: AgentRow | undefined;
  availability: AgentSessionPanelAvailability;
};
jest.mock('../../hooks/usePortalAssistant', () => ({
  usePortalAssistant: () => assistant,
}));

jest.mock('../../hooks/useAgentAvatarUrl', () => ({
  useAgentAvatarUrl: () => () => undefined,
}));

const createSession = jest.fn();
let creationError: Error | null = null;
let capturedEntryPoint: string | undefined;
jest.mock('../../hooks/useCreateSession', () => ({
  useCreateSession: (entryPoint: string) => {
    capturedEntryPoint = entryPoint;
    return {
      createSession,
      isCreating: false,
      error: creationError,
      reset: jest.fn(),
    };
  },
}));

// The conversation is covered by its own tests; here it only shows which
// session it runs.
jest.mock('../SessionPanelConversation', () => ({
  SessionPanelConversation: ({
    sessionId,
    firstMessage,
  }: {
    sessionId: string;
    firstMessage: string;
  }) => (
    <div data-testid="conversation">
      {sessionId}: {firstMessage}
    </div>
  ),
}));

jest.mock('@material-ui/core', () => ({
  ...jest.requireActual('@material-ui/core'),
  useMediaQuery: () => true,
}));

const laurel = {
  id: 'meadow/kagent/laurel',
  installation: 'meadow',
  namespace: 'kagent',
  name: 'Laurel',
  technicalName: 'laurel',
  readiness: 'ready',
} as AgentRow;

function renderPanel(panel = new AgentSessionPanel()) {
  renderInTestApp(<PortalSessionPanel panel={panel} />);
  return panel;
}

describe('PortalSessionPanel', () => {
  beforeEach(() => {
    document.documentElement.setAttribute('data-agent-shell', '');
    assistant = { agent: laurel, availability: 'available' };
    creationError = null;
    createSession.mockReset();
  });
  afterEach(() => {
    document.documentElement.removeAttribute('data-agent-shell');
    document.documentElement.style.removeProperty(
      '--agent-shell-side-panel-inset',
    );
  });

  it('loads nothing while no button is interested and nothing was opened', () => {
    const panel = renderPanel();
    expect(panel.getAvailability()).toBe('unknown');
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('tells the buttons that it can start a session once one subscribes', async () => {
    const panel = new AgentSessionPanel();
    panel.subscribe(() => {});
    renderPanel(panel);
    await waitFor(() => expect(panel.getAvailability()).toBe('available'));
  });

  it('starts a session with the prompt and the title, and shows it docked beside the page', async () => {
    createSession.mockResolvedValue('s-1');
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'Check cluster x', title: 'Cluster x' }));

    expect(
      await screen.findByRole('complementary', { name: 'Session with Laurel' }),
    ).toBeInTheDocument();
    expect(await screen.findByTestId('conversation')).toHaveTextContent(
      's-1: Check cluster x',
    );
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(createSession).toHaveBeenCalledWith({
      agent: laurel,
      prompt: 'Check cluster x',
      title: 'Cluster x',
    });
    expect(capturedEntryPoint).toBe('sessionPanel');
    expect(
      document.documentElement.style.getPropertyValue(
        '--agent-shell-side-panel-inset',
      ),
    ).toBe('420px');
  });

  it('starts another session on the next click', async () => {
    createSession.mockResolvedValueOnce('s-1').mockResolvedValueOnce('s-2');
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));
    expect(await screen.findByTestId('conversation')).toHaveTextContent(
      's-1: first',
    );
    act(() => panel.open({ prompt: 'second' }));
    await waitFor(() =>
      expect(screen.getByTestId('conversation')).toHaveTextContent(
        's-2: second',
      ),
    );
    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it('only hides on closing, and gives the room back', async () => {
    createSession.mockResolvedValue('s-1');
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));
    await screen.findByTestId('conversation');

    await userEvent.click(
      screen.getByRole('button', { name: 'Close session panel' }),
    );
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByTestId('conversation')).not.toBeVisible();
    expect(
      document.documentElement.style.getPropertyValue(
        '--agent-shell-side-panel-inset',
      ),
    ).toBe('');
  });

  it('gives focus back to the button that opened it', async () => {
    createSession.mockResolvedValue('s-1');
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));
    await screen.findByTestId('conversation');

    await userEvent.click(
      screen.getByRole('button', { name: 'Close session panel' }),
    );
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('is not shown on a classic page, and comes back in the shell', async () => {
    createSession.mockResolvedValue('s-1');
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));
    await screen.findByRole('complementary');

    act(() => document.documentElement.removeAttribute('data-agent-shell'));
    await waitFor(() =>
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument(),
    );
    act(() => document.documentElement.setAttribute('data-agent-shell', ''));
    expect(await screen.findByRole('complementary')).toBeInTheDocument();
  });

  it('says why a session could not start, with Try again', async () => {
    creationError = new Error('agent-manager refused');
    createSession.mockRejectedValue(creationError);
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));

    expect(
      await screen.findByText('The session could not be started'),
    ).toBeInTheDocument();
    expect(screen.getByText('agent-manager refused')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(createSession).toHaveBeenCalledTimes(2);
  });
});
