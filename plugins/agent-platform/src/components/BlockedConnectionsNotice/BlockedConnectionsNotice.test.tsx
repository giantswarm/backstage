import { screen } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';

import type { EgressBlocksView } from '../../hooks/useEgressBlocks';
import { networkPoliciesRouteRef } from '../../routes';
import { NPM, TCP, view } from '../BlockedConnectionsPage/testDestinations';
import { BlockedConnectionsNotice } from './BlockedConnectionsNotice';

const mockBlocks = jest.fn<
  EgressBlocksView,
  [{ window: string; withSessions?: boolean }]
>();
jest.mock('../../hooks/useEgressBlocks', () => ({
  useEgressBlocks: (options: { window: string; withSessions?: boolean }) =>
    mockBlocks(options),
}));

function renderNotice() {
  return renderInTestApp(<BlockedConnectionsNotice />, {
    mountedRoutes: { '/customize/netpolicies': networkPoliciesRouteRef },
  });
}

describe('BlockedConnectionsNotice', () => {
  it('counts the destinations of the last 30 days, without reading sessions, and links to them', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [NPM, TCP] }));
    await renderNotice();

    expect(mockBlocks).toHaveBeenLastCalledWith(
      expect.objectContaining({ window: '30d', withSessions: false }),
    );
    expect(
      screen.getByText(
        'Agents were refused 2 destinations in the last 30 days.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Blocked outgoing connections' }),
    ).toHaveAttribute('href', '/customize/netpolicies/blocked?window=30d');
    // A neutral row, not an alert.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([
    ['while it reads', view({ isLoading: true })],
    ['when nothing was refused', view({})],
  ])('shows nothing %s', async (_, blocks) => {
    mockBlocks.mockReturnValue(blocks);
    await renderNotice();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/were refused/)).not.toBeInTheDocument();
  });

  it('counts only what was read, and names what could not be checked', async () => {
    mockBlocks.mockReturnValue(
      view({
        destinations: [NPM, TCP],
        failures: [
          {
            installation: 'field',
            message: 'Its agents are not reachable from this portal.',
          },
        ],
      }),
    );
    await renderNotice();
    expect(
      screen.getByText(
        'Agents were refused 2 destinations on lab in the last 30 days. Could not check field for blocked connections.',
      ),
    ).toBeInTheDocument();
  });

  it('says it could not check where the rest refused nothing', async () => {
    mockBlocks.mockReturnValue(
      view({
        failures: [
          {
            installation: 'field',
            message: 'Its agents are not reachable from this portal.',
          },
        ],
      }),
    );
    await renderNotice();
    expect(
      screen.getByText('Could not check field for blocked connections.'),
    ).toBeInTheDocument();
  });

  it('shows nothing when nothing could be read', async () => {
    mockBlocks.mockReturnValue(
      view({
        installations: [],
        read: [],
        environmentsUnread: true,
        failures: [
          {
            installation: 'field',
            message: 'Its agents are not reachable from this portal.',
          },
        ],
      }),
    );
    await renderNotice();
    expect(
      screen.queryByText(/refused|Could not check/),
    ).not.toBeInTheDocument();
  });
});
