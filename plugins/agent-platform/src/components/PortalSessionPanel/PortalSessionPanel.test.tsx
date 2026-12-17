import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import type { AgentSessionPanelAvailability } from '@giantswarm/backstage-plugin-agent-platform-react';

import { AgentSessionPanel } from '../../apis/AgentSessionPanel';
import type { AgentRow } from '../AgentsDataProvider';
import { resetSidePanelSlot } from '../SessionSidePanel/useSidePanelSlot';
import { resetSidePanelWidth } from '../SessionSidePanel/useSidePanelWidth';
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
let mockCookieReady = true;
jest.mock('../AgentPlatformCookieAuth', () => ({
  AgentPlatformCookieAuth: ({ children }: { children: React.ReactNode }) =>
    mockCookieReady ? <>{children}</> : <div>Issuing the cookie</div>,
}));

type Assistant = {
  agent: AgentRow | undefined;
  availability: AgentSessionPanelAvailability;
};
/** What `usePortalAssistant` answers; `set` re-renders its readers. */
const mockAssistant = {
  value: undefined as unknown as Assistant,
  listeners: new Set<() => void>(),
  set(next: Assistant) {
    this.value = next;
    this.listeners.forEach(notify => notify());
  },
};
jest.mock('../../hooks/usePortalAssistant', () => {
  const { useSyncExternalStore } = jest.requireActual('react');
  return {
    usePortalAssistant: () =>
      useSyncExternalStore(
        (listener: () => void) => {
          mockAssistant.listeners.add(listener);
          return () => mockAssistant.listeners.delete(listener);
        },
        () => mockAssistant.value,
      ),
  };
});

jest.mock('../../hooks/useAgentAvatarUrl', () => ({
  useAgentAvatarUrl: () => () => undefined,
}));

const createSession = jest.fn();
let creationError: Error | null = null;
let capturedEntryPoint: string | undefined;
jest.mock('../../hooks/useCreateSession', () => ({
  SessionStartCancelledError: class SessionStartCancelledError extends Error {},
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
    firstMessage: { id: string; text: string };
  }) => (
    <div data-testid="conversation" data-message-id={firstMessage.id}>
      {sessionId}: {firstMessage.text}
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
    mockAssistant.value = { agent: laurel, availability: 'available' };
    mockCookieReady = true;
    resetSidePanelSlot();
    resetSidePanelWidth();
    window.localStorage.clear();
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

  it('keeps a running session while the agent is unavailable, and never starts it again', async () => {
    createSession.mockResolvedValue('s-1');
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));
    expect(await screen.findByTestId('conversation')).toHaveTextContent(
      's-1: first',
    );

    act(() =>
      mockAssistant.set({ agent: undefined, availability: 'unavailable' }),
    );
    expect(screen.getByRole('complementary')).toBeInTheDocument();
    expect(screen.getByTestId('conversation')).toHaveTextContent('s-1: first');

    act(() => mockAssistant.set({ agent: laurel, availability: 'available' }));
    expect(screen.getByTestId('conversation')).toHaveTextContent('s-1: first');
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it('gives each click one first message, kept while the buttons come and go and the conversation mounts again', async () => {
    createSession.mockResolvedValue('s-1');
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));
    const messageId = (await screen.findByTestId('conversation')).getAttribute(
      'data-message-id',
    );
    expect(messageId).toBeTruthy();

    // The button leaves the page and comes back.
    let unsubscribe = () => {};
    act(() => {
      unsubscribe = panel.subscribe(() => {});
    });
    act(() => unsubscribe());
    act(() => {
      panel.subscribe(() => {});
    });
    // The conversation goes and mounts again (the cookie check, for one).
    mockCookieReady = false;
    act(() => mockAssistant.set({ agent: laurel, availability: 'available' }));
    expect(screen.queryByTestId('conversation')).not.toBeInTheDocument();
    mockCookieReady = true;
    act(() => mockAssistant.set({ agent: laurel, availability: 'available' }));

    expect(screen.getByTestId('conversation')).toHaveAttribute(
      'data-message-id',
      messageId,
    );
    expect(createSession).toHaveBeenCalledTimes(1);

    createSession.mockResolvedValue('s-2');
    act(() => panel.open({ prompt: 'first' }));
    await waitFor(() =>
      expect(screen.getByTestId('conversation')).toHaveTextContent('s-2'),
    );
    expect(
      screen.getByTestId('conversation').getAttribute('data-message-id'),
    ).not.toBe(messageId);
  });

  it('keeps the agent a session started with when another one resolves later', async () => {
    createSession.mockResolvedValue('s-1');
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));
    await screen.findByTestId('conversation');
    act(() =>
      mockAssistant.set({
        agent: { ...laurel, id: 'meadow/kagent/other', name: 'Other' },
        availability: 'available',
      }),
    );
    expect(
      screen.getByRole('complementary', { name: 'Session with Laurel' }),
    ).toBeInTheDocument();
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it('shows the wait for the avatar cookie inside the panel', async () => {
    mockCookieReady = false;
    createSession.mockResolvedValue('s-1');
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));

    const region = await screen.findByRole('complementary', {
      name: 'Session with Laurel',
    });
    expect(region).toHaveTextContent('Issuing the cookie');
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

  it('closes when the start is cancelled on the public-agent notice, and offers it again', async () => {
    const { SessionStartCancelledError } = jest.requireMock(
      '../../hooks/useCreateSession',
    );
    createSession.mockRejectedValueOnce(new SessionStartCancelledError());
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));

    await waitFor(() =>
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/Starting a session/)).not.toBeInTheDocument();
    expect(screen.getByText('The session was not started.')).not.toBeVisible();
    expect(
      document.documentElement.style.getPropertyValue(
        '--agent-shell-side-panel-inset',
      ),
    ).toBe('');
  });

  it("keeps the page clear of the panel as its edge changes the panel's width", async () => {
    createSession.mockResolvedValue('s-1');
    const panel = renderPanel();
    act(() => panel.open({ prompt: 'first' }));
    await screen.findByTestId('conversation');

    const edge = screen.getByRole('separator', { name: 'Resize panel' });
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(
      document.documentElement.style.getPropertyValue(
        '--agent-shell-side-panel-inset',
      ),
    ).toBe('436px');
    expect(screen.getByRole('complementary')).toHaveStyle({ width: '436px' });
  });
});
