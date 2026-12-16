import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import {
  mockContainerWidth,
  type MockedContainerWidth,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';

import type { EgressBlocksView } from '../../hooks/useEgressBlocks';
import { networkPoliciesRouteRef } from '../../routes';
import {
  BlockedConnectionsPage,
  firstSortOf,
  sortBlockedDestinations,
} from './BlockedConnectionsPage';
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

  it('shows only that nothing in scope has metrics, never that nothing was blocked', async () => {
    mockBlocks.mockReturnValue(
      view({ installations: [], withoutMetrics: ['lab'] }),
    );
    await renderPage();
    expect(
      screen.getByText(
        'lab has no metrics, so its blocked connections cannot be read.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('No blocked connections'),
    ).not.toBeInTheDocument();
  });

  it('sorts by its header: a column ascending reads A to Z', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [TCP, NPM, FOLDED] }));
    await renderPage();
    const titles = () =>
      within(screen.getByRole('grid'))
        .getAllByRole('row')
        .slice(1)
        .map(row => within(row).getAllByRole('rowheader')[0].textContent);

    await userEvent.click(
      screen.getByRole('columnheader', { name: /Destination/ }),
    );
    expect(titles()).toEqual([
      'https://registry.npmjs.org',
      'tcp://db.example.internal:5432',
      'Unnamed hosthttps',
    ]);
    await userEvent.click(
      screen.getByRole('columnheader', { name: /Destination/ }),
    );
    expect(titles()).toEqual([
      'Unnamed hosthttps',
      'tcp://db.example.internal:5432',
      'https://registry.npmjs.org',
    ]);
  });
});

describe('BlockedConnectionsPage, its columns', () => {
  const rowTitles = () =>
    within(screen.getByRole('grid'))
      .getAllByRole('row')
      .slice(1)
      .map(row => within(row).getAllByRole('rowheader')[0].textContent);

  it('shows the environment in a column of its own, also for one', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [NPM] }));
    await renderPage();
    const grid = screen.getByRole('grid');

    expect(
      within(grid).getByRole('columnheader', { name: /Environment/ }),
    ).toBeInTheDocument();
    expect(within(grid).getByRole('rowheader')).toHaveTextContent(
      /^https:\/\/registry\.npmjs\.org$/,
    );
  });

  it('sorts Last seen newest first on its first click', async () => {
    const older = { ...TCP, attempts: 50, lastAt: NPM.lastAt - 86_400_000 };
    mockBlocks.mockReturnValue(view({ destinations: [older, NPM] }));
    await renderPage();

    await userEvent.click(
      screen.getByRole('columnheader', { name: /Last seen/ }),
    );
    expect(rowTitles()).toEqual([
      'https://registry.npmjs.org',
      'tcp://db.example.internal:5432',
    ]);
  });

  it('sorts Sessions most first on its first click', async () => {
    const more = { ...TCP, attempts: 1, sessionCount: 9 };
    mockBlocks.mockReturnValue(view({ destinations: [NPM, more] }));
    await renderPage();

    await userEvent.click(
      screen.getByRole('columnheader', { name: /Sessions/ }),
    );
    expect(rowTitles()).toEqual([
      'tcp://db.example.internal:5432',
      'https://registry.npmjs.org',
    ]);
  });
});

describe('firstSortOf', () => {
  it('starts counts and times high to low, names A to Z, and lets a second click turn them', () => {
    const current = { column: 'destination', direction: 'ascending' } as const;
    for (const column of ['attempts', 'sessions', 'lastSeen']) {
      expect(
        firstSortOf({ column, direction: 'ascending' }, current).direction,
      ).toBe('descending');
    }
    expect(
      firstSortOf({ column: 'installation', direction: 'ascending' }, current)
        .direction,
    ).toBe('ascending');
    expect(
      firstSortOf(
        { column: 'lastSeen', direction: 'ascending' },
        { column: 'lastSeen', direction: 'descending' },
      ).direction,
    ).toBe('ascending');
  });
});

describe('BlockedConnectionsPage, where something was not read', () => {
  beforeEach(() => {
    container = mockContainerWidth(1200);
    mockBlocks.mockReset();
  });
  afterEach(() => container.restore());

  it('names an unreachable installation as not read beside the rows of the rest', async () => {
    mockBlocks.mockReturnValue(
      view({
        destinations: [NPM],
        failures: [
          {
            installation: 'field',
            message: 'Its agents are not reachable from this portal.',
          },
        ],
      }),
    );
    await renderPage();
    expect(
      screen.getByText('Could not read the blocked connections on field'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'https://registry.npmjs.org' }),
    ).toBeInTheDocument();
  });

  it('never says nothing was blocked where only some installations were read and the rest refused nothing', async () => {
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
    await renderPage();
    expect(
      screen.queryByText('No blocked connections'),
    ).not.toBeInTheDocument();
  });

  it('says the installations that run agents could not be read, with Check again', async () => {
    const recheck = jest.fn();
    mockBlocks.mockReturnValue(
      view({
        installations: [],
        read: [],
        environmentsUnread: true,
        recheck,
      }),
    );
    await renderPage();
    expect(
      screen.getByText('Could not read which environments run agents'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('No blocked connections'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('No environment in scope runs agents with metrics.'),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(recheck).toHaveBeenCalled();
  });
});

describe('sortBlockedDestinations', () => {
  const at = (installation: string) => ({ ...NPM, installation });

  it('orders the environment A to Z ascending and Z to A descending', () => {
    const rows = [at('beta'), at('alpha'), at('gamma')];
    expect(
      sortBlockedDestinations(rows, {
        column: 'installation',
        direction: 'ascending',
      }).map(row => row.installation),
    ).toEqual(['alpha', 'beta', 'gamma']);
    expect(
      sortBlockedDestinations(rows, {
        column: 'installation',
        direction: 'descending',
      }).map(row => row.installation),
    ).toEqual(['gamma', 'beta', 'alpha']);
  });

  it('orders the attempts fewest first ascending', () => {
    expect(
      sortBlockedDestinations([NPM, FOLDED, TCP], {
        column: 'attempts',
        direction: 'ascending',
      }).map(row => row.attempts),
    ).toEqual([3, 5, 21]);
  });
});
