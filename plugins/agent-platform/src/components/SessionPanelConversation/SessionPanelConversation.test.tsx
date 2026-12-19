import { render, screen } from '@testing-library/react';
import { newFirstMessage } from '../../lib/firstMessages';
import { SessionPanelConversation } from './SessionPanelConversation';

const sendMessage = jest.fn(() => Promise.resolve());

jest.mock('@backstage/frontend-plugin-api', () => ({
  ...jest.requireActual('@backstage/frontend-plugin-api'),
  useRouteRef: () => undefined,
}));
jest.mock('../../hooks/useSessionDetail', () => ({
  useSessionDetail: () => ({ isLoading: false, timeline: { items: [] } }),
}));
jest.mock('../../hooks/useSendMessage', () => ({
  useSendMessage: () => ({ sendMessage, pending: null, stream: null }),
}));
jest.mock('../../hooks/useAnswerConfirmation', () => ({
  useAnswerConfirmation: () => ({ stream: null }),
}));
jest.mock('../../hooks/useKagentCapabilities', () => ({
  useKagentCapabilities: () => ({ isUserScoped: false }),
}));
jest.mock('./mergeLiveTimeline', () => ({
  mergeLiveTimeline: (timeline: unknown) => timeline,
}));
jest.mock('../SessionTimeline', () => ({
  SessionTimeline: () => <p>Timeline</p>,
  StreamLossPhase: {},
}));
jest.mock('../SessionComposer', () => ({
  SessionComposer: () => <p>Composer</p>,
}));

function renderConversation(firstMessage = newFirstMessage('Inspect it')) {
  const view = render(
    <SessionPanelConversation
      installation="meadow"
      sessionId="session-1"
      agent={{ namespace: 'org-a', name: 'helper' }}
      agentName="Helper"
      firstMessage={firstMessage}
    />,
  );
  return { ...view, firstMessage };
}

describe('SessionPanelConversation', () => {
  beforeEach(() => sendMessage.mockClear());

  it('sends the first message with its own id', async () => {
    const { firstMessage } = renderConversation();
    await screen.findByText('Composer');
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(
      'Inspect it',
      undefined,
      firstMessage.id,
    );
  });

  it('sends it once however often the conversation mounts again', async () => {
    const { firstMessage, unmount } = renderConversation();
    unmount();
    // What a remount above the conversation does: a refreshed module, the
    // cookie check's Retry, a re-render with the same message.
    const again = renderConversation(firstMessage);
    again.rerender(
      <SessionPanelConversation
        installation="meadow"
        sessionId="session-1"
        agent={{ namespace: 'org-a', name: 'helper' }}
        agentName="Helper"
        firstMessage={{ ...firstMessage }}
      />,
    );
    again.unmount();
    renderConversation(firstMessage);
    await screen.findByText('Composer');
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it('sends the first message of a later click', async () => {
    renderConversation(newFirstMessage('Inspect it')).unmount();
    renderConversation(newFirstMessage('Inspect it'));
    await screen.findByText('Composer');
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });
});
