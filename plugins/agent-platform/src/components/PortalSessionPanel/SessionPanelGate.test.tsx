import { render, screen, waitFor } from '@testing-library/react';
import { errorApiRef } from '@backstage/core-plugin-api';
import { TestApiProvider } from '@backstage/test-utils';
import { agentSessionPanelApiRef } from '@giantswarm/backstage-plugin-agent-platform-react';
import { AgentSessionPanel } from '../../apis/AgentSessionPanel';
import { SessionPanelGate } from './SessionPanelGate';

// The panel's code, as a chunk gone after a deploy or a render bug: it throws.
jest.mock('./PortalSessionPanel', () => ({
  PortalSessionPanel: () => {
    throw new Error('Loading chunk 123 failed.');
  },
}));

describe('SessionPanelGate', () => {
  it('keeps a failing panel to itself: the page stays, and the error is reported', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const panel = new AgentSessionPanel();
    const errorApi = { post: jest.fn(), error$: jest.fn() };
    // A button on the page subscribes, so the gate loads the panel.
    const unsubscribe = panel.subscribe(() => {});

    render(
      <TestApiProvider
        apis={[
          [agentSessionPanelApiRef, panel],
          [errorApiRef, errorApi],
        ]}
      >
        <main>The page</main>
        <SessionPanelGate />
      </TestApiProvider>,
    );

    await waitFor(() => expect(errorApi.post).toHaveBeenCalledTimes(1));
    expect(errorApi.post.mock.calls[0][0].message).toBe(
      'The session panel failed: Loading chunk 123 failed.',
    );
    expect(screen.getByRole('main')).toHaveTextContent('The page');
    unsubscribe();
    // eslint-disable-next-line no-console
    jest.mocked(console.error).mockRestore();
  });

  it('renders nothing where the app has no panel API', () => {
    const { container } = render(
      <TestApiProvider apis={[]}>
        <SessionPanelGate />
      </TestApiProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
