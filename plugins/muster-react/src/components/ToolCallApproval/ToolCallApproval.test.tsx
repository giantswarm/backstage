import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ApprovalView } from '@giantswarm/backstage-plugin-gs-common';

import { ToolCallApproval } from './ToolCallApproval';

const decideApproval = jest.fn();

jest.mock('../../hooks/useMusterPluginApi', () => ({
  useMusterPluginApi: () => ({ decideApproval }),
}));

const pendingOf = (id: string) => ({
  url: `https://muster.meadow.example.com/approvals/${id}`,
  installation: 'meadow',
  view: {
    id,
    status: 'pending',
    heading: 'Approve this action?',
    message: `Request ${id}`,
    tool: { title: 'Deploy app', name: 'deploy_app', kind: 'tool' },
    arguments: [],
    digest: `digest-${id}`,
  } as unknown as ApprovalView,
});

describe('ToolCallApproval', () => {
  it('opens the next request afresh, without the refusal of the one before', async () => {
    decideApproval.mockResolvedValueOnce({
      refusal: { error: 'expired', message: 'The request expired.' },
    });
    const onSettled = jest.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <ToolCallApproval pending={pendingOf('A')} onSettled={onSettled} />,
    );
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('The request expired.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSettled).toHaveBeenCalledWith('cancel', pendingOf('A').url);

    // The queue moves on to B without the card leaving the page.
    rerender(
      <ToolCallApproval pending={pendingOf('B')} onSettled={onSettled} />,
    );
    expect(screen.getByText('Request B')).toBeInTheDocument();
    expect(screen.queryByText('The request expired.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
  });
});
