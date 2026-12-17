import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TestApiProvider } from '@backstage/test-utils';
import { aiChatApiRef } from '@giantswarm/backstage-plugin-ai-chat-react';
import { ShellScopeProvider } from '@giantswarm/backstage-plugin-ui-react';
import type {
  AgentSessionPanelApi,
  AgentSessionPanelAvailability,
} from '../../api';
import { agentSessionPanelApiRef } from '../../api';
import { AgentPromptButton } from './AgentPromptButton';

jest.mock('@giantswarm/backstage-plugin-ai-chat-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-ai-chat-react'),
  AIChatButtonBui: ({ label }: { label?: string }) => (
    <button type="button">legacy {label ?? 'Inspect with AI'}</button>
  ),
}));

function panelApi(
  availability: AgentSessionPanelAvailability,
): AgentSessionPanelApi & { open: jest.Mock } {
  return {
    open: jest.fn(),
    getAvailability: () => availability,
    subscribe: () => () => {},
  };
}

const items = [{ message: 'Look at cluster x', title: 'Cluster x' }];

describe('AgentPromptButton', () => {
  it('in the shell, starts a session in the panel with the prompt and the title', async () => {
    const panel = panelApi('available');
    render(
      <TestApiProvider apis={[[agentSessionPanelApiRef, panel]]}>
        <ShellScopeProvider>
          <AgentPromptButton troubleshoot items={items} />
        </ShellScopeProvider>
      </TestApiProvider>,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Troubleshoot with AI' }),
    );
    expect(panel.open).toHaveBeenCalledWith({
      prompt: 'Look at cluster x',
      title: 'Cluster x',
    });
  });

  it('in the shell, offers several prompts as a menu', async () => {
    const panel = panelApi('available');
    render(
      <TestApiProvider apis={[[agentSessionPanelApiRef, panel]]}>
        <ShellScopeProvider>
          <AgentPromptButton
            items={[
              { label: 'Explain', message: 'explain' },
              { label: 'Fix', message: 'fix' },
            ]}
          />
        </ShellScopeProvider>
      </TestApiProvider>,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Inspect with AI' }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Fix' }));
    expect(panel.open).toHaveBeenCalledWith({
      prompt: 'fix',
      title: undefined,
    });
  });

  it.each(['unknown', 'unavailable'] as const)(
    'in the shell, renders nothing while the panel is %s',
    availability => {
      render(
        <TestApiProvider
          apis={[
            [agentSessionPanelApiRef, panelApi(availability)],
            [aiChatApiRef, {}],
          ]}
        >
          <ShellScopeProvider>
            <AgentPromptButton items={items} />
          </ShellScopeProvider>
        </TestApiProvider>,
      );
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    },
  );

  it('in the shell, renders nothing without the session panel', () => {
    render(
      <TestApiProvider apis={[[aiChatApiRef, {}]]}>
        <ShellScopeProvider>
          <AgentPromptButton items={items} />
        </ShellScopeProvider>
      </TestApiProvider>,
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('on a classic page, is the legacy AI chat button, panel or not', () => {
    render(
      <TestApiProvider
        apis={[[agentSessionPanelApiRef, panelApi('available')]]}
      >
        <AgentPromptButton label="Explain this error" items={items} />
      </TestApiProvider>,
    );
    expect(
      screen.getByRole('button', { name: 'legacy Explain this error' }),
    ).toBeInTheDocument();
  });

  it('renders nothing without prompts', () => {
    const { container } = render(
      <TestApiProvider
        apis={[[agentSessionPanelApiRef, panelApi('available')]]}
      >
        <ShellScopeProvider>
          <AgentPromptButton items={[]} />
        </ShellScopeProvider>
      </TestApiProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
