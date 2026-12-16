import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import {
  mockContainerWidth,
  type MockedContainerWidth,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';

import type { EgressBlocksView } from '../../hooks/useEgressBlocks';
import { networkPoliciesRouteRef } from '../../routes';
import { BlockedConnectionsPage } from './BlockedConnectionsPage';
import { FOLDED, NPM, TCP, view } from './testDestinations';

const mockBlocks = jest.fn<EgressBlocksView, [{ window: string }]>();
jest.mock('../../hooks/useEgressBlocks', () => ({
  useEgressBlocks: (options: { window: string }) => mockBlocks(options),
}));
jest.mock('../EnvironmentSelect', () => ({
  EnvironmentSelect: () => null,
}));

let container: MockedContainerWidth;
beforeEach(() => {
  container = mockContainerWidth(1200);
  mockBlocks.mockReset();
});
afterEach(() => container.restore());

function renderPage(path = '/customize/netpolicies/blocked') {
  return renderInTestApp(<BlockedConnectionsPage />, {
    mountedRoutes: { '/customize/netpolicies': networkPoliciesRouteRef },
    initialRouteEntries: [path],
  });
}

describe('BlockedConnectionsPage', () => {
  it('lists each destination, most attempts first, each row a link to its page', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [FOLDED, TCP, NPM] }));
    await renderPage();

    const table = screen.getByRole('grid');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(
      rows.map(row => within(row).getAllByRole('rowheader')[0].textContent),
    ).toEqual([
      'https://registry.npmjs.org',
      'tcp://db.example.internal:5432',
      'Unnamed hosthttps',
    ]);
    expect(within(rows[0]).getByText('coder')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Yes')).toBeInTheDocument();
    expect(within(rows[1]).getByText('No, not HTTP')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Not known')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Host not named')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'https://registry.npmjs.org' }),
    ).toHaveAttribute(
      'href',
      '/customize/netpolicies/blocked/lab/https/registry.npmjs.org/443',
    );
    expect(screen.getByRole('link', { name: /Unnamed host/ })).toHaveAttribute(
      'href',
      '/customize/netpolicies/blocked/lab/https/-/-',
    );
  });

  it('reads the window the address names, and keeps it on the links', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [NPM] }));
    await renderPage('/customize/netpolicies/blocked?window=30d');

    expect(mockBlocks).toHaveBeenLastCalledWith(
      expect.objectContaining({ window: '30d' }),
    );
    expect(
      screen.getByRole('link', { name: 'https://registry.npmjs.org' }),
    ).toHaveAttribute(
      'href',
      '/customize/netpolicies/blocked/lab/https/registry.npmjs.org/443?window=30d',
    );
  });

  it('changes the window from its select', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [NPM] }));
    await renderPage();
    expect(mockBlocks).toHaveBeenLastCalledWith(
      expect.objectContaining({ window: '7d' }),
    );

    await userEvent.click(screen.getByRole('button', { name: /Time range/ }));
    await userEvent.click(
      screen.getByRole('option', { name: 'Last 24 hours' }),
    );
    expect(mockBlocks).toHaveBeenLastCalledWith(
      expect.objectContaining({ window: '24h' }),
    );
  });

  it('says there are none in the window', async () => {
    mockBlocks.mockReturnValue(view({}));
    await renderPage();
    expect(screen.getByText('No blocked connections')).toBeInTheDocument();
    expect(
      screen.getByText(
        'The egress gateway refused no outgoing connection of an agent here in the last 7 days.',
      ),
    ).toBeInTheDocument();
  });

  it('names what could not be read, never that nothing was blocked', async () => {
    mockBlocks.mockReturnValue(
      view({ failures: [{ installation: 'lab', message: 'Mimir is down.' }] }),
    );
    await renderPage();
    expect(
      screen.getByText('Could not read the blocked connections on lab'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('No blocked connections'),
    ).not.toBeInTheDocument();
  });

  it('stacks a row per destination where the columns do not fit', async () => {
    container.restore();
    container = mockContainerWidth(340);
    mockBlocks.mockReturnValue(view({ destinations: [NPM] }));
    await renderPage();
    const list = screen.getByRole('list', {
      name: 'Blocked outgoing connections',
    });
    expect(
      within(list).getByRole('link', { name: 'https://registry.npmjs.org' }),
    ).toBeInTheDocument();
    expect(within(list).getByText(/Can be allowed: Yes/)).toBeInTheDocument();
  });
});
