import { renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MusterApi } from '@giantswarm/backstage-plugin-muster-react';
import {
  musterApiRef,
  musterInstallationsQueryKey,
  MusterUnauthorizedError,
} from '@giantswarm/backstage-plugin-muster-react';

import { fakeOrganizationsMuster } from '../../lib/__fixtures__/agentManagerOrganizations';
import { answerInventory } from '../../lib/__fixtures__/installationInventory';
import {
  OrganizationDirectoryProvider,
  organizationsUndecided,
  useOrganizationDirectory,
  useOrganizationsAvailable,
} from './OrganizationDirectoryProvider';

// Which installations run muster, as the test answers it: none known (no
// inventory) unless a test says.
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallationInventory: jest.requireActual(
    '../../lib/__fixtures__/installationInventory',
  ).useFakeInstallationInventory,
}));

const INSTALLATIONS = ['gazelle', 'golem', 'ozone', 'kestrel'];

/** What the directory can tell about each installation. */
function Probe() {
  const value = useOrganizationDirectory();
  const signIn = value.signInOf('gazelle');
  return (
    <ul>
      {signIn && (
        <li>
          {`gazelle sign-in: ${signIn.message}`}
          <button type="button" onClick={() => value.recheck('gazelle')}>
            Signed in
          </button>
        </li>
      )}
      {INSTALLATIONS.map(installation => (
        <li key={installation}>
          {`${installation}: ${
            organizationsUndecided(value, installation) ?? 'decided'
          }`}
        </li>
      ))}
    </ul>
  );
}

function newQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

async function renderProbe(api: MusterApi, client = newQueryClient()) {
  await renderInTestApp(
    <TestApiProvider apis={[[musterApiRef, api]]}>
      <QueryClientProvider client={client}>
        <OrganizationDirectoryProvider>
          <Probe />
        </OrganizationDirectoryProvider>
      </QueryClientProvider>
    </TestApiProvider>,
  );
}

const STILL_READING = 'The organizations are still being read.';

describe('OrganizationDirectoryProvider', () => {
  afterEach(() => answerInventory());

  // The profile menu's Organizations entry: hidden only where no
  // installation serves organizations, kept where a check failed, so the
  // page that explains the failure stays reachable.
  it.each([
    ['serves none', 'none' as const, 'hidden'],
    ['could not be checked', 'fails' as const, 'shown'],
  ])(
    'decides the Organizations entry when the installation %s',
    async (_case, servers, entry) => {
      const { api } = fakeOrganizationsMuster({});
      Object.assign(api, {
        listServers: jest.fn(async () => {
          if (servers === 'fails') {
            throw Object.assign(new Error('gazelle did not answer'), {
              status: 503,
            });
          }
          return { mcpServers: [] };
        }),
      });
      function Entry() {
        const { isLoading } = useOrganizationDirectory();
        const available = useOrganizationsAvailable();
        if (isLoading) {
          return null;
        }
        return <p>{`Organizations entry ${available ? 'shown' : 'hidden'}`}</p>;
      }
      await renderInTestApp(
        <TestApiProvider apis={[[musterApiRef, api]]}>
          <QueryClientProvider client={newQueryClient()}>
            <OrganizationDirectoryProvider>
              <Entry />
            </OrganizationDirectoryProvider>
          </QueryClientProvider>
        </TestApiProvider>,
      );

      expect(
        await screen.findByText(`Organizations entry ${entry}`),
      ).toBeInTheDocument();
    },
  );

  it('names the organization of every public namespace that shares an agent, and its agents', async () => {
    const { api } = fakeOrganizationsMuster({
      mine: {
        organizations: [
          { namespace: 'agents-payments', organization: 'payments' },
        ],
      },
      publicListing: {
        public: true,
        agents: [
          {
            name: 'guide',
            namespace: 'share-3fa',
            organization: 'quince',
            public: true,
            ready: true,
          },
        ],
        publicNamespaces: [{ namespace: 'share-3fa', organization: 'quince' }],
      },
    });
    function Public() {
      const { isLoading, publicOwnerOf, publicAgentsOf } =
        useOrganizationDirectory();
      if (isLoading) {
        return null;
      }
      const owner = publicOwnerOf('gazelle', 'share-3fa');
      return (
        <p>
          {`share-3fa: ${owner?.organization}, member ${owner?.member}; ` +
            `agents-payments: ${
              publicOwnerOf('gazelle', 'agents-payments')?.organization
            }; agents: ${publicAgentsOf('gazelle')
              .map(agent => agent.name)
              .join(',')}`}
        </p>
      );
    }
    await renderInTestApp(
      <TestApiProvider apis={[[musterApiRef, api]]}>
        <QueryClientProvider client={newQueryClient()}>
          <OrganizationDirectoryProvider>
            <Public />
          </OrganizationDirectoryProvider>
        </QueryClientProvider>
      </TestApiProvider>,
    );

    expect(
      await screen.findByText(
        'share-3fa: quince, member false; agents-payments: undefined; agents: guide',
      ),
    ).toBeInTheDocument();
  });

  it("keeps each installation's discovery failure to that installation", async () => {
    // gazelle serves organizations, golem's muster has no per-user sign-in,
    // and ozone runs no agent-manager.
    const { api } = fakeOrganizationsMuster({ mine: { organizations: [] } });
    Object.assign(api, {
      listInstallations: jest.fn(async () => ({
        installations: [
          { name: 'gazelle', requiresAuth: true },
          { name: 'golem', requiresAuth: false },
          { name: 'ozone', requiresAuth: true },
        ],
      })),
      listServers: jest.fn(async (installation: string) => ({
        mcpServers: installation === 'ozone' ? [] : [{ name: 'agent-manager' }],
      })),
    });
    await renderProbe(api);

    expect(await screen.findByText('gazelle: decided')).toBeInTheDocument();
    expect(
      screen.getByText(
        'golem: The portal reaches Muster on golem without a per-user sign-in. Organizations are read as you, so they cannot be read on golem.',
      ),
    ).toBeInTheDocument();
    // golem's failure says nothing about ozone, known to run no agent-manager.
    expect(screen.getByText('ozone: decided')).toBeInTheDocument();
  });

  it('takes an installation muster does not list for unknown, not decided', async () => {
    const { api } = fakeOrganizationsMuster({ mine: { organizations: [] } });
    await renderProbe(api);

    expect(await screen.findByText('gazelle: decided')).toBeInTheDocument();
    expect(
      screen.getByText(
        'kestrel: muster does not list kestrel, so whether it serves organizations is unknown.',
      ),
    ).toBeInTheDocument();
  });

  it("waits only for an installation's own reads", async () => {
    // golem's server list never answers.
    const { api } = fakeOrganizationsMuster({ mine: { organizations: [] } });
    Object.assign(api, {
      listInstallations: jest.fn(async () => ({
        installations: [
          { name: 'gazelle', requiresAuth: true },
          { name: 'golem', requiresAuth: true },
        ],
      })),
      listServers: jest.fn((installation: string) =>
        installation === 'golem'
          ? new Promise(() => {})
          : Promise.resolve({ mcpServers: [{ name: 'agent-manager' }] }),
      ),
    });
    await renderProbe(api);

    expect(await screen.findByText('gazelle: decided')).toBeInTheDocument();
    expect(screen.getByText(`golem: ${STILL_READING}`)).toBeInTheDocument();
  });

  it('asks nothing while the inventory loads, and only what runs muster once it answers', async () => {
    // muster lists gazelle and ozone; ozone runs no muster, so the address
    // the backend derives for it answers 404.
    const { api } = fakeOrganizationsMuster({ mine: { organizations: [] } });
    const client = newQueryClient();
    client.setQueryData(musterInstallationsQueryKey(), {
      installations: [
        { name: 'gazelle', requiresAuth: true },
        { name: 'ozone', requiresAuth: true },
      ],
    });
    Object.assign(api, {
      listServers: jest.fn(async (installation: string) => {
        if (installation === 'ozone') {
          throw Object.assign(new Error('ozone: 404 Not Found'), {
            status: 404,
          });
        }
        return { mcpServers: [{ name: 'agent-manager' }] };
      }),
    });
    answerInventory({ loading: true });
    await renderProbe(api, client);

    expect(screen.getByText(`gazelle: ${STILL_READING}`)).toBeInTheDocument();
    expect(screen.getByText(`ozone: ${STILL_READING}`)).toBeInTheDocument();
    expect(api.listServers).not.toHaveBeenCalled();

    answerInventory({ muster: ['gazelle'], pending: ['ozone'] });

    expect(await screen.findByText('gazelle: decided')).toBeInTheDocument();
    expect(screen.getByText(`ozone: ${STILL_READING}`)).toBeInTheDocument();

    answerInventory({ muster: ['gazelle'], without: ['ozone'] });

    expect(
      await screen.findByText(
        'ozone: ozone runs no Muster, so the portal cannot check whether it serves organizations.',
      ),
    ).toBeInTheDocument();
    expect(api.listServers).not.toHaveBeenCalledWith('ozone');
  });

  it("keeps deciding from muster's last list when a refetch of it fails", async () => {
    const { api } = fakeOrganizationsMuster({ mine: { organizations: [] } });
    const client = newQueryClient();
    // A list read long ago, so the mount reads it again, and that read
    // fails. ozone runs no agent-manager.
    client.setQueryData(
      musterInstallationsQueryKey(),
      {
        installations: [
          { name: 'gazelle', requiresAuth: true },
          { name: 'ozone', requiresAuth: true },
        ],
      },
      { updatedAt: 1 },
    );
    Object.assign(api, {
      listInstallations: jest.fn(async () => {
        throw new Error('muster did not answer');
      }),
      listServers: jest.fn(async (installation: string) => ({
        mcpServers: installation === 'ozone' ? [] : [{ name: 'agent-manager' }],
      })),
    });
    await renderProbe(api, client);

    await waitFor(() =>
      expect(client.getQueryState(musterInstallationsQueryKey())?.status).toBe(
        'error',
      ),
    );
    expect(await screen.findByText('ozone: decided')).toBeInTheDocument();
    expect(screen.getByText('gazelle: decided')).toBeInTheDocument();
  });

  it('tells a missing sign-in from a failure, and reads again once it is given', async () => {
    const { api, callTool } = fakeOrganizationsMuster({
      mine: { organizations: [] },
    });
    const SIGN_IN =
      "auth_required: server 'agent-manager' requires authentication; sign in to it to use its tools.";
    const answer = callTool.getMockImplementation()!;
    let signedIn = false;
    callTool.mockImplementation(async (name: string, ...rest: unknown[]) => {
      if (name === 'x_agent-manager_get_info' && !signedIn) {
        throw new MusterUnauthorizedError(
          SIGN_IN,
          'server_sign_in_required',
          'agent-manager',
          'gazelle',
        );
      }
      return (answer as (...args: unknown[]) => unknown)(name, ...rest);
    });
    await renderProbe(api);

    expect(
      await screen.findByText(`gazelle sign-in: ${SIGN_IN}`),
    ).toBeInTheDocument();

    signedIn = true;
    await userEvent.click(screen.getByRole('button', { name: 'Signed in' }));

    expect(await screen.findByText('gazelle: decided')).toBeInTheDocument();
    expect(screen.queryByText(/gazelle sign-in/)).toBeNull();
  });
});
