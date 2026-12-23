import { identityApiRef } from '@backstage/frontend-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  musterApiRef,
  MusterUnauthorizedError,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  mutedInstallationsApiRef,
  type MutedInstallationsApi,
} from '@giantswarm/backstage-plugin-gs-react';
/* eslint-enable @backstage/no-mixed-plugin-imports */
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
  PageHeaderActionsProvider,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  fakeOrganizationAccess,
  fakeOrganizationsMuster,
  type OrganizationsScenario,
} from '../../lib/__fixtures__/agentManagerOrganizations';
import { answerInventory } from '../../lib/__fixtures__/installationInventory';
import { organizationsRouteRef } from '../../routes';
import { OrganizationDirectoryProvider } from '../OrganizationDirectoryProvider';
import { OrganizationsIndexPage } from './OrganizationsIndexPage';

// Which installations run muster, as the test answers it: none known (no
// inventory) unless a test says.
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallationInventory: jest.requireActual(
    '../../lib/__fixtures__/installationInventory',
  ).useFakeInstallationInventory,
}));

/** The person's Environments setting, with the installations turned off. */
function fakeEnvironments(off: string[]) {
  let muted = [...off].sort();
  const listeners = new Set<(next: string[]) => void>();
  const api = {
    getSnapshot: () => [...muted],
    muted$: () => ({
      subscribe: (listener: (next: string[]) => void) => {
        listeners.add(listener);
        return { unsubscribe: () => listeners.delete(listener) };
      },
    }),
  } as unknown as MutedInstallationsApi;
  const turnOn = (installation: string) => {
    muted = muted.filter(name => name !== installation);
    listeners.forEach(listener => listener([...muted]));
  };
  return { api, turnOn };
}

/**
 * muster lists `names`; each installation's server list answers as
 * `servers` says: agent-manager listed, not listed, or the error thrown.
 */
function withInstallations(
  names: string[],
  servers: (installation: string) => 'agent-manager' | 'none' | Error,
) {
  return (api: MusterApi) => {
    jest.spyOn(api, 'listInstallations').mockResolvedValue({
      installations: names.map(name => ({ name, requiresAuth: true })),
    });
    jest
      .spyOn(api, 'listServers')
      .mockImplementation(async (installation?: string) => {
        const answer = servers(installation ?? '');
        if (answer instanceof Error) {
          throw answer;
        }
        return {
          mcpServers: answer === 'none' ? [] : [{ name: 'agent-manager' }],
        } as Awaited<ReturnType<MusterApi['listServers']>>;
      });
  };
}

/** muster's answer when its installation's muster did not answer. */
function didNotAnswer(installation: string) {
  return Object.assign(new Error(`${installation} did not answer`), {
    status: 503,
  });
}

/**
 * The answer for an installation that runs no muster: the backend still
 * derives a muster address for it, and that address answers 404.
 */
function noMuster(installation: string) {
  return Object.assign(new Error(`${installation}: 404 Not Found`), {
    status: 404,
  });
}

/**
 * muster lists gazelle, plain and remote: gazelle answers, plain runs no
 * muster, and remote's muster does not answer.
 */
const GAZELLE_PLAIN_REMOTE = withInstallations(
  ['gazelle', 'plain', 'remote'],
  installation => {
    if (installation === 'gazelle') {
      return 'agent-manager';
    }
    return installation === 'plain'
      ? noMuster(installation)
      : didNotAnswer(installation);
  },
);

/** The installations whose muster was asked for its servers. */
function askedOf(api: MusterApi): Set<string | undefined> {
  return new Set(jest.mocked(api.listServers).mock.calls.map(([name]) => name));
}

/** The warning cards on the page (bui's Alert has no role of its own). */
function warnings(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.bui-Alert'));
}

/** agent-manager's answer on graveler when the person's sign-in to it is gone. */
const SIGN_IN_GONE =
  "auth_required: server 'agent-manager' requires authentication; sign in to it to use its tools.";

/**
 * gazelle answers with payments; graveler serves organizations too, but its
 * `list_organizations` is refused for a missing sign-in to agent-manager,
 * which signs in through muster's own session there (SSO), muster
 * reporting it as `ssoStatus`.
 */
function gravelerSignInLost(ssoStatus: Record<string, unknown> = {}) {
  return (api: MusterApi) => {
    withInstallations(['gazelle', 'graveler'], () => 'agent-manager')(api);
    const answer = jest.mocked(api.callTool).getMockImplementation()!;
    jest
      .mocked(api.callTool)
      .mockImplementation(async (name, args, installation, options) => {
        if (
          installation === 'graveler' &&
          name === 'x_agent-manager_list_organizations'
        ) {
          throw new MusterUnauthorizedError(
            SIGN_IN_GONE,
            'server_sign_in_required',
            'agent-manager',
            'graveler',
          );
        }
        return answer(name, args, installation, options);
      });
    Object.assign(api, {
      getAuthStatus: jest.fn(async () => ({
        servers: [
          {
            name: 'agent-manager',
            status: 'auth_required',
            token_exchange_enabled: true,
            ...ssoStatus,
          },
        ],
      })),
      listConnectorNames: jest.fn(async () => ({ servers: [] })),
    });
  };
}

/** Opens the disclosure of the one installation not checked, and its row. */
async function openTheOneUnchecked(): Promise<HTMLElement> {
  await userEvent.click(
    await screen.findByRole('button', {
      name: 'Organizations could not be checked on 1 environment',
    }),
  );
  const list = screen.getByRole('list', { name: 'Environments not checked' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  return list;
}

const PAYMENTS = {
  mine: {
    organizations: [
      {
        namespace: 'agents-payments-x7k2q',
        organization: 'payments',
      },
    ],
  },
};

async function renderList(
  scenario: OrganizationsScenario,
  configure?: (api: MusterApi) => void,
  environments?: MutedInstallationsApi,
  signOut: () => Promise<void> = jest.fn(async () => {}),
) {
  const { api } = fakeOrganizationsMuster(scenario);
  configure?.(api);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, api],
        [
          kubernetesApiRef,
          fakeOrganizationAccess(
            scenario.access,
            undefined,
            undefined,
            scenario.accessFails,
          ),
        ],
        [externalUrlConsentApiRef, new ExternalUrlConsentManager(jest.fn())],
        [identityApiRef, { signOut } as unknown as typeof identityApiRef.T],
        ...(environments
          ? [[mutedInstallationsApiRef, environments] as const]
          : []),
      ]}
    >
      <QueryClientProvider client={queryClient}>
        <OrganizationDirectoryProvider>
          <PageHeaderActionsProvider>
            <OrganizationsIndexPage />
          </PageHeaderActionsProvider>
        </OrganizationDirectoryProvider>
      </QueryClientProvider>
    </TestApiProvider>,
    { mountedRoutes: { '/organizations': organizationsRouteRef } },
  );
  return api;
}

describe('OrganizationsIndexPage', () => {
  afterEach(() => answerInventory());

  it.each([
    {
      inventory: 'says which installations run muster',
      answer: { muster: ['gazelle', 'remote'], without: ['plain'] },
      asked: ['gazelle', 'remote'],
      line: 'Organizations could not be checked on 1 environment',
      unchecked: ['remote'],
    },
    {
      inventory: 'is absent',
      answer: {},
      asked: ['gazelle', 'plain', 'remote'],
      line: 'Organizations could not be checked on 2 environments',
      unchecked: ['plain', 'remote'],
    },
  ])(
    'asks the installations muster lists, those that run it where the inventory $inventory',
    async ({ answer, asked, line, unchecked }) => {
      answerInventory(answer);
      const api = await renderList(PAYMENTS, GAZELLE_PLAIN_REMOTE);

      expect(
        await screen.findByRole('row', { name: /payments/ }),
      ).toBeInTheDocument();
      await userEvent.click(await screen.findByRole('button', { name: line }));
      const list = screen.getByRole('list', {
        name: 'Environments not checked',
      });
      expect(
        within(list)
          .getAllByRole('listitem')
          .map(item => within(item).getByText(/^(plain|remote)$/).textContent),
      ).toEqual(unchecked);
      expect(askedOf(api)).toEqual(new Set(asked));
    },
  );

  it('counts an installation the inventory could not read, with why, without asking it', async () => {
    // Only gazelle is known to run muster on a cluster the portal reaches:
    // remote's cluster access is degraded, ozone's session expired, and
    // plain's probe failed.
    answerInventory({
      muster: ['gazelle'],
      degraded: ['remote'],
      signedOut: ['ozone'],
      failed: ['plain'],
    });
    const api = await renderList(
      PAYMENTS,
      withInstallations(
        ['gazelle', 'plain', 'remote', 'ozone'],
        () => 'agent-manager',
      ),
    );

    expect(
      await screen.findByRole('row', { name: /payments/ }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Organizations could not be checked on 3 environments',
      }),
    );
    const list = screen.getByRole('list', {
      name: 'Environments not checked',
    });
    const [plain, remote, ozone] = within(list).getAllByRole('listitem');
    expect(
      within(plain).getByText(
        /^The portal could not check whether plain runs Muster\. Reading the API groups of plain failed/,
      ),
    ).toBeInTheDocument();
    expect(
      within(remote).getByText(
        'The portal has no working access to remote now, so it could not check whether remote runs Muster.',
      ),
    ).toBeInTheDocument();
    expect(
      within(ozone).getByText(/^Your sign-in to the portal has expired/),
    ).toBeInTheDocument();
    expect(askedOf(api)).toEqual(new Set(['gazelle']));
  });

  it('counts nothing the inventory may still add or drop while it reads', async () => {
    // remote runs muster, which does not answer; gazelle and plain are not
    // known yet.
    answerInventory({ muster: ['remote'], pending: ['gazelle', 'plain'] });
    const api = await renderList(PAYMENTS, GAZELLE_PLAIN_REMOTE);

    expect(
      await screen.findByRole('button', {
        name: 'Organizations could not be checked on 1 environment',
      }),
    ).toBeInTheDocument();
    // Not "could not check any environment": gazelle may yet be checked.
    expect(warnings()).toHaveLength(0);

    answerInventory({ muster: ['gazelle', 'remote'], without: ['plain'] });

    expect(
      await screen.findByRole('row', { name: /payments/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Organizations could not be checked on 1 environment',
      }),
    ).toBeInTheDocument();
    expect(askedOf(api)).toEqual(new Set(['gazelle', 'remote']));
  });

  it('reports unavailable only after agent-manager answers without organization support', async () => {
    await renderList({}, api => {
      jest.spyOn(api, 'callTool').mockResolvedValue({
        capabilities: { organizations: false },
      });
    });

    expect(
      await screen.findByText('Organizations are not available here'),
    ).toBeInTheDocument();
    expect(warnings()).toHaveLength(0);
  });

  it('shows a failed installation inventory instead of claiming organizations are unavailable', async () => {
    await renderList({}, api => {
      jest
        .spyOn(api, 'listInstallations')
        .mockRejectedValue(new Error('Portal inventory is unavailable.'));
    });

    expect(
      await screen.findByText('Portal inventory is unavailable.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Organizations are not available here'),
    ).not.toBeInTheDocument();
  });

  it('puts the environments it could not check behind one closed line', async () => {
    const failing = Array.from({ length: 14 }, (_, i) => `remote-${i + 1}`);
    // remote-1 answers once it is asked again.
    let remoteOneUp = false;
    const api = await renderList(
      PAYMENTS,
      withInstallations(['gazelle', ...failing], installation => {
        if (installation === 'gazelle') {
          return 'agent-manager';
        }
        return installation === 'remote-1' && remoteOneUp
          ? 'none'
          : didNotAnswer(installation);
      }),
    );

    expect(
      await screen.findByRole('row', { name: /payments/ }),
    ).toBeInTheDocument();
    const line = screen.getByRole('button', {
      name: 'Organizations could not be checked on 14 environments',
    });
    expect(line).toHaveAttribute('aria-expanded', 'false');
    expect(warnings()).toHaveLength(0);

    await userEvent.click(line);

    expect(line).toHaveAttribute('aria-expanded', 'true');
    const list = screen.getByRole('list', {
      name: 'Environments not checked',
    });
    const first = within(list).getAllByRole('listitem')[0];
    expect(within(first).getByText('remote-1')).toBeInTheDocument();
    expect(
      within(first).getByText('Muster on this environment did not answer.'),
    ).toBeInTheDocument();

    remoteOneUp = true;
    await userEvent.click(
      within(first).getByRole('button', { name: 'Check remote-1 again' }),
    );

    expect(
      await screen.findByRole('button', {
        name: 'Organizations could not be checked on 13 environments',
      }),
    ).toBeInTheDocument();
    expect(within(list).queryByText('remote-1')).not.toBeInTheDocument();
    expect(api.listServers).toHaveBeenCalledWith('remote-1');
  });

  it('keeps the answer of a connector that is not connected, which no sign-in fixes', async () => {
    await renderList({}, api => {
      jest
        .spyOn(api, 'callTool')
        .mockRejectedValue(new Error('server agent-manager not connected'));
    });

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Organizations could not be checked on 1 environment',
      }),
    );

    expect(
      screen.getByText(/server agent-manager not connected/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/You have not signed in to the/),
    ).not.toBeInTheDocument();
  });

  it('shows an installation whose SSO connector lost its sign-in once, in the list, with the portal sign-out', async () => {
    const signOut = jest.fn(async () => {});
    await renderList(PAYMENTS, gravelerSignInLost(), undefined, signOut);

    expect(
      await screen.findByRole('row', { name: /payments/ }),
    ).toBeInTheDocument();
    // gazelle answered: no warning, graveler only behind the quiet line.
    expect(warnings()).toHaveLength(0);
    expect(
      screen.queryByRole('heading', { name: 'graveler' }),
    ).not.toBeInTheDocument();
    const list = await openTheOneUnchecked();
    expect(
      await within(list).findByText(
        /has no valid sign-in for agent-manager now\. .* sign out of the portal and sign in again, then check again\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(SIGN_IN_GONE)).not.toBeInTheDocument();
    expect(
      within(list).queryByText(/nothing to sign in to/),
    ).not.toBeInTheDocument();
    expect(
      within(list).getByRole('button', { name: 'Check graveler again' }),
    ).toBeInTheDocument();

    await userEvent.click(
      within(list).getByRole('button', { name: 'Sign out of the portal' }),
    );
    expect(signOut).toHaveBeenCalled();
  });

  it('lets the explanation of an SSO connector that refused the sign-in stand alone', async () => {
    await renderList(
      PAYMENTS,
      gravelerSignInLost({ sso_attempt_failed: true }),
    );

    const list = await openTheOneUnchecked();
    expect(
      await within(list).findByText(/An administrator needs to add/),
    ).toBeInTheDocument();
    expect(
      within(list).queryByText(/You have not signed in to the/),
    ).not.toBeInTheDocument();
    expect(
      within(list).queryByRole('button', { name: /Sign (in|out)/ }),
    ).not.toBeInTheDocument();
  });

  it('does not call organizations unavailable where an installation serves them and only their read failed', async () => {
    await renderList(
      { mine: { organizations: [] }, mineFailures: 1 },
      withInstallations(['gazelle', 'ozone'], installation =>
        installation === 'ozone' ? 'none' : 'agent-manager',
      ),
    );

    expect(
      await screen.findByText('Your organizations could not be read'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Organizations are not available here'),
    ).not.toBeInTheDocument();
    expect(warnings()).toHaveLength(0);
    const list = await openTheOneUnchecked();
    expect(within(list).getByText('gazelle')).toBeInTheDocument();
  });

  it('leaves out an installation that answered without organizations', async () => {
    await renderList(
      PAYMENTS,
      withInstallations(['gazelle', 'quiet', 'remote'], installation => {
        if (installation === 'quiet') {
          return 'none';
        }
        return installation === 'remote'
          ? didNotAnswer(installation)
          : 'agent-manager';
      }),
    );

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Organizations could not be checked on 1 environment',
      }),
    );

    const list = screen.getByRole('list', {
      name: 'Environments not checked',
    });
    expect(within(list).getByText('remote')).toBeInTheDocument();
    expect(within(list).queryByText('quiet')).not.toBeInTheDocument();
  });

  it('warns once, saying where to sign in, when no installation could be checked', async () => {
    await renderList(
      {},
      withInstallations(
        ['gazelle', 'graveler', 'remote'],
        () => new MusterUnauthorizedError('Unauthorized', 'token_missing'),
      ),
    );

    expect(
      await screen.findByText(
        'Could not check any environment for organizations',
      ),
    ).toBeInTheDocument();
    expect(warnings()).toHaveLength(1);
    expect(
      within(warnings()[0]).getByText(
        /Sign in to Muster for the environment you use/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Organizations are not available here'),
    ).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', {
        name: 'Organizations could not be checked on 3 environments',
      }),
    );
    expect(
      screen.getAllByText(
        'You are not signed in to Muster for this environment.',
      ),
    ).toHaveLength(3);
  });

  it('asks only the installations the person turned on, and one turned on later', async () => {
    const known = Array.from({ length: 26 }, (_, i) => `inst-${i + 1}`);
    const environments = fakeEnvironments(
      known.filter(name => name !== 'inst-1' && name !== 'inst-2'),
    );
    const api = await renderList(
      {},
      withInstallations(known, installation =>
        installation === 'inst-1' || installation === 'inst-2'
          ? 'agent-manager'
          : didNotAnswer(installation),
      ),
      environments.api,
    );

    expect(
      await screen.findByText('You belong to no organization'),
    ).toBeInTheDocument();
    expect(askedOf(api)).toEqual(new Set(['inst-1', 'inst-2']));
    expect(warnings()).toHaveLength(0);
    expect(
      screen.queryByRole('button', { name: /could not be checked/ }),
    ).not.toBeInTheDocument();

    act(() => environments.turnOn('inst-3'));

    expect(
      await screen.findByRole('button', {
        name: 'Organizations could not be checked on 1 environment',
      }),
    ).toBeInTheDocument();
    expect(askedOf(api)).toEqual(new Set(['inst-1', 'inst-2', 'inst-3']));
  });

  it("lists the person's organizations of every environment in one table, by name", async () => {
    await renderList(
      {
        mine: {
          organizations: [
            { namespace: 'agents-analytics-a1b2c', organization: 'analytics' },
            { namespace: 'agents-payments-x7k2q', organization: 'payments' },
            { namespace: 'agents-billing-d3e4f', organization: 'billing' },
          ],
        },
        // The one the person manages.
        organization: {
          name: 'billing',
          namespace: 'agents-billing-d3e4f',
          harnesses: [],
          workerReplicas: 1,
          ready: { status: 'True' },
        },
      },
      withInstallations(['gazelle', 'meadow'], () => 'agent-manager'),
    );

    const table = await screen.findByRole('grid', {
      name: 'Your organizations',
    });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map(header => header.textContent),
    ).toEqual(['Name', 'Environment', 'Your role']);
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map(row => Array.from(row.children).map(cell => cell.textContent));
    // Admin where the person manages it; no label yet for the other roles.
    expect(rows).toEqual([
      [expect.stringMatching(/^analytics/), 'gazelle', ''],
      [expect.stringMatching(/^analytics/), 'meadow', ''],
      ['billing', 'gazelle', 'Admin'],
      ['billing', 'meadow', 'Admin'],
      [expect.stringMatching(/^payments/), 'gazelle', ''],
      [expect.stringMatching(/^payments/), 'meadow', ''],
    ]);
    // The name links to the organization; the namespace shows nowhere.
    expect(
      within(table).getAllByRole('link', { name: 'billing' })[0],
    ).toHaveAttribute('href', '/organizations/gazelle/billing');
    expect(table).not.toHaveTextContent(/agents-/);
    expect(
      screen.queryByRole('heading', { name: 'gazelle' }),
    ).not.toBeInTheDocument();
  });

  it("shows the person's own organizations first, and the rest they reach behind one switch", async () => {
    await renderList(
      {
        mine: {
          organizations: [
            { namespace: 'agents-analytics-a1b2c', organization: 'analytics' },
            { namespace: 'agents-payments-x7k2q', organization: 'payments' },
            { namespace: 'agents-billing-d3e4f', organization: 'billing' },
          ],
        },
        // A member of payments only; the other two it reaches with wider
        // rights.
        member: {
          'agents-analytics-a1b2c': false,
          'agents-payments-x7k2q': true,
          'agents-billing-d3e4f': false,
        },
      },
      withInstallations(['gazelle'], () => 'agent-manager'),
    );

    const names = () =>
      within(screen.getByRole('grid', { name: 'Your organizations' }))
        .getAllByRole('row')
        .slice(1)
        .map(row => row.children[0].textContent);
    await screen.findByRole('grid', { name: 'Your organizations' });
    expect(names()).toEqual([expect.stringMatching(/^payments/)]);
    expect(
      screen.getByText('2 organizations you are not a member of are hidden.'),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(names()).toEqual([
      expect.stringMatching(/^analytics/),
      expect.stringMatching(/^billing/),
      expect.stringMatching(/^payments/),
    ]);

    await userEvent.click(
      screen.getByRole('button', { name: 'Show only yours' }),
    );
    expect(names()).toEqual([expect.stringMatching(/^payments/)]);
  });

  it('shows the whole list, without the switch, to a person who is a member of none', async () => {
    await renderList(
      {
        mine: {
          organizations: [
            { namespace: 'agents-analytics-a1b2c', organization: 'analytics' },
            { namespace: 'agents-payments-x7k2q', organization: 'payments' },
          ],
        },
        member: {
          'agents-analytics-a1b2c': false,
          'agents-payments-x7k2q': false,
        },
      },
      withInstallations(['gazelle'], () => 'agent-manager'),
    );

    const table = await screen.findByRole('grid', {
      name: 'Your organizations',
    });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(
      screen.queryByRole('button', { name: 'Show all' }),
    ).not.toBeInTheDocument();
  });

  it('shows the whole list, without the switch, where agent-manager does not say who is a member', async () => {
    await renderList(
      {
        mine: {
          organizations: [
            { namespace: 'agents-analytics-a1b2c', organization: 'analytics' },
            { namespace: 'agents-payments-x7k2q', organization: 'payments' },
          ],
        },
      },
      withInstallations(['gazelle'], () => 'agent-manager'),
    );

    const table = await screen.findByRole('grid', {
      name: 'Your organizations',
    });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(
      screen.queryByRole('button', { name: 'Show all' }),
    ).not.toBeInTheDocument();
  });

  it('puts the note on the environments it could not check above the table', async () => {
    await renderList(
      PAYMENTS,
      withInstallations(['gazelle', 'remote'], installation =>
        installation === 'remote'
          ? didNotAnswer(installation)
          : 'agent-manager',
      ),
    );

    const table = await screen.findByRole('grid', {
      name: 'Your organizations',
    });
    const note = screen.getByRole('button', {
      name: 'Organizations could not be checked on 1 environment',
    });
    expect(
      note.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('marks an organization the operator has not reported ready', async () => {
    await renderList({
      mine: { organizations: [] },
      organization: {
        name: 'payments',
        harnesses: [],
        workerReplicas: 1,
        ready: { status: 'False', reason: 'NamespacePending' },
      },
    });

    expect(
      await screen.findByRole('row', { name: /payments/ }),
    ).toHaveTextContent(/Not ready yet/);
  });

  it('offers Create organization only where the person may create an Organization', async () => {
    await renderList({
      mine: { organizations: [] },
      access: { organizations: false },
    });

    expect(
      await screen.findByText('You belong to no organization'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Create organization' }),
    ).not.toBeInTheDocument();
  });

  it('offers Create organization where the person may create an Organization', async () => {
    await renderList({
      mine: { organizations: [] },
      access: { organizations: true },
    });

    expect(
      await screen.findByRole('button', { name: 'Create organization' }),
    ).toBeInTheDocument();
  });

  it('offers no Create organization when the access review fails', async () => {
    await renderList({
      mine: { organizations: [] },
      accessFails: ['organizations'],
    });

    expect(
      await screen.findByText('You belong to no organization'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Create organization' }),
    ).not.toBeInTheDocument();
  });

  it('tells a person in no organization who can add them, in agent-manager’s words', async () => {
    await renderList({
      mine: {
        organizations: [],
        none: 'you belong to no organization: an admin of an organization adds you (add_organization_member), or someone with agent-platform:organizations-admin creates one with you as its first admin',
      },
    });

    expect(
      await screen.findByText('You belong to no organization'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /^You belong to no organization: an admin of an organization adds you/,
      ),
    ).toBeInTheDocument();
  });
});
