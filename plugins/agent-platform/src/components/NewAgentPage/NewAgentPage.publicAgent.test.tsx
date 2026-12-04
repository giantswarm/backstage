import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { identityApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createFixtureDataSet,
  FOREIGN_ORGANIZATION,
  fixturePublicNamespaceOf,
  type OrganizationRole,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Organization choices are read through the Muster API.
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster';

import { AgentManagerFixtureState } from '../../apis/fixtures/agentManagerFixtureState';
import { agentManagerFixtureServer } from '../../apis/fixtures/mcpServers/agentManager';
import { answerInventory } from '../../lib/__fixtures__/installationInventory';
import { musterApiOf } from '../../lib/__testUtils__/musterApiOf';
import {
  newPublicAgentState,
  publicAgentRefused,
  type PublicAgentTarget,
} from '../../lib/publicNamespaces';
import { NewAgentFormProvider, useNewAgentForm } from '../NewAgentFormProvider';
import { NewAgentStep } from '../NewAgentStep';
import { ModelConfigPicker } from '../ModelConfigPicker';
import {
  OrganizationDirectoryProvider,
  useOrganizationDirectory,
} from '../OrganizationDirectoryProvider';
import { useOwnerField } from './hooks/useOwnerField';

const INSTALLATION = 'meadow';
/** Another environment the Environment field offers. */
const OTHER_INSTALLATION = 'gazelle';
const PERSON = 'user:default/alice';
const NOW = Date.parse('2026-11-14T12:00:00Z');
/** Another organization's public namespace, which holds a connector. */
const QUINCE_PUBLIC = fixturePublicNamespaceOf(FOREIGN_ORGANIZATION.name);

// The environment's ModelConfigs as the cluster lists them to the person:
// those of the namespaces agent-manager names as managed, the public
// namespace of an organization they are an admin of among them.
let mockListed: { name: string; namespace: string }[] = [];
jest.mock('../ModelConfigsProvider', () => ({
  useModelConfigs: () => ({
    isLoading: false,
    unreachableInstallations: [],
    modelConfigsFor: () =>
      mockListed.map(mc => ({
        getName: () => mc.name,
        getNamespace: () => mc.namespace,
        getDisplayName: () => mc.name,
        getDisplayNameAnnotation: () => undefined,
        isPersonalChatGptLogin: () => false,
        getModel: () => 'gpt-5',
        getProvider: () => 'OpenAI',
      })),
  }),
}));

// The portal's installations: the form's warm-up reads them. No inventory
// unless a test says: the organization directory asks muster's whole list.
jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs'),
  useInstallations: () => ({
    installations: [{ name: 'meadow' }],
    isLoading: false,
  }),
  useHomeInstallation: () => ({ home: undefined, isLoading: false }),
  useInstallationInventory: jest.requireActual(
    '../../lib/__fixtures__/installationInventory',
  ).useFakeInstallationInventory,
}));

/**
 * The Owner field and the model picker as the Details step places them, and
 * what the form holds; Pick connectors sets the toolset the Tools step would
 * (`picks`, by the owner held), Environment picks another environment as the
 * Environment field does, and New public agent is the organization page's
 * button for `target`, or for its organization on another environment.
 */
function Step({
  target,
  picks,
}: {
  target: PublicAgentTarget;
  picks: (tenant: string) => string[];
}) {
  const { state, fieldErrors, setToolset, setInstallation } = useNewAgentForm();
  const { isLoadingOf } = useOrganizationDirectory();
  const navigate = useNavigate();
  // Every problem shows at once, as after a blocked Continue.
  const owner = useOwnerField({ errorFor: (_field, problem) => problem });
  return (
    <>
      {owner.field}
      <ModelConfigPicker />
      <output aria-label="form">
        {`installation=${state.installation ?? ''} tenant=${
          state.tenant ?? ''
        } error=${fieldErrors.tenant ?? ''}`}
      </output>
      <output aria-label="model">
        {`${state.modelConfigNamespace ?? ''}/${state.modelConfigName ?? ''}`}
      </output>
      <output aria-label="toolset">{state.toolset.join(' | ')}</output>
      <output aria-label="directory">
        {isLoadingOf(INSTALLATION) ? 'reading' : 'read'}
      </output>
      <button
        type="button"
        onClick={() => setToolset(picks(state.tenant ?? ''))}
      >
        Pick connectors
      </button>
      <button type="button" onClick={() => setInstallation(OTHER_INSTALLATION)}>
        {`Environment ${OTHER_INSTALLATION}`}
      </button>
      <button
        type="button"
        onClick={() => navigate('/new', { state: newPublicAgentState(target) })}
      >
        New public agent
      </button>
      <button
        type="button"
        onClick={() =>
          navigate('/new', {
            state: newPublicAgentState({
              ...target,
              installation: OTHER_INSTALLATION,
            }),
          })
        }
      >
        {`New public agent on ${OTHER_INSTALLATION}`}
      </button>
    </>
  );
}

/**
 * The Details step, opened by an organization's page with New public agent
 * for the public namespace of the person's organization of `role`.
 * `publicListing`: `list_agents` with `public: true` waits until the test
 * calls `answerPublicListing` (`held`), or fails (`failed`).
 */
async function openFor(
  role: OrganizationRole,
  {
    reopen = false,
    picks = () => [],
    publicListing,
  }: {
    reopen?: boolean;
    picks?: (tenant: string) => string[];
    publicListing?: 'held' | 'failed';
  } = {},
) {
  const data = createFixtureDataSet({ now: NOW });
  const state = new AgentManagerFixtureState(data, () => NOW);
  const fixtureApi = musterApiOf(agentManagerFixtureServer(() => state));
  let answerPublicListing = () => {};
  const held = new Promise<void>(resolve => {
    answerPublicListing = resolve;
  });
  const musterApi = {
    ...fixtureApi,
    callTool: (
      name: string,
      args: Record<string, unknown>,
      installation: string,
    ) => {
      if (publicListing && name.endsWith('_list_agents') && args.public) {
        return publicListing === 'held'
          ? held.then(() => fixtureApi.callTool(name, args, installation))
          : Promise.reject(new Error('agent-manager did not answer'));
      }
      return fixtureApi.callTool(name, args, installation);
    },
    listInstallations: jest.fn(async () => ({
      installations: [{ name: INSTALLATION, requiresAuth: true }],
    })),
    listServers: jest.fn(async () => ({
      mcpServers: [{ name: 'agent-manager' }],
    })),
  } as unknown as MusterApi;
  const listed = state
    .listOrganizations(INSTALLATION)
    .organizations.find(
      organization =>
        organization.permissions.manage === (role === 'admin') &&
        data.organizations.some(
          candidate =>
            candidate.name === organization.name &&
            candidate.state === 'ready' &&
            candidate.role === role,
        ),
    )!;
  const target = {
    installation: INSTALLATION,
    organization: listed.name,
    namespace: listed.publicNamespace!,
  };
  mockListed = state
    .managedNamespaces(INSTALLATION)
    .flatMap(namespace =>
      state
        .listModelConfigs(INSTALLATION, namespace)
        .map(model => ({ name: model.name, namespace })),
    );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  await renderInTestApp(
    <TestApiProvider apis={[[musterApiRef, musterApi]]}>
      <QueryClientProvider client={queryClient}>
        <OrganizationDirectoryProvider>
          <NewAgentFormProvider persistDraft>
            <Routes>
              <Route
                path="/start"
                element={
                  <Navigate
                    to="/new"
                    replace
                    state={newPublicAgentState(target)}
                  />
                }
              />
              <Route
                path="/new"
                element={
                  <NewAgentStep details>
                    <Step target={target} picks={picks} />
                  </NewAgentStep>
                }
              />
            </Routes>
          </NewAgentFormProvider>
        </OrganizationDirectoryProvider>
      </QueryClientProvider>
    </TestApiProvider>,
    {
      // Reopened: the form's own address, as a reload brings it back.
      initialRouteEntries: [reopen ? '/new' : '/start'],
      apis: [[identityApiRef, mockApis.identity({ userEntityRef: PERSON })]],
    },
  );
  return { listed, target, answerPublicListing };
}

const form = () => screen.getByRole('status', { name: 'form' });
const toolset = () => screen.getByRole('status', { name: 'toolset' });
const directory = () => screen.getByRole('status', { name: 'directory' });

beforeEach(() => {
  window.sessionStorage.clear();
});
afterEach(() => answerInventory());

describe('New agent: an agent of an organization’s public namespace', () => {
  it('creates it in the public namespace the organization’s page started it in, said with the Public badge', async () => {
    const { listed, target } = await openFor('admin');

    expect(
      await screen.findByText(
        new RegExp(`shared with everyone on ${INSTALLATION}`),
      ),
    ).toHaveTextContent(listed.displayName ?? listed.name);
    expect(screen.getByText('Public')).toBeInTheDocument();
    await waitFor(() =>
      expect(form()).toHaveTextContent(
        `installation=${INSTALLATION} tenant=${target.namespace} error=`,
      ),
    );
    // Its model is the public namespace's own, never the organization's.
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'model' })).toHaveTextContent(
        `${target.namespace}/default`,
      ),
    );
  });

  it('keeps the public place over a reload, with nothing typed yet', async () => {
    const { target } = await openFor('admin');
    await screen.findByText(/shared with everyone/);
    cleanup();

    await openFor('admin', { reopen: true });

    expect(await screen.findByText(/shared with everyone/)).toBeInTheDocument();
    await waitFor(() =>
      expect(form()).toHaveTextContent(`tenant=${target.namespace} error=`),
    );
  });

  it("offers the person's organizations again on Choose another owner", async () => {
    const user = userEvent.setup();
    const { listed, target } = await openFor('admin');
    await screen.findByText(/shared with everyone/);

    await user.click(
      screen.getByRole('button', { name: 'Choose another owner' }),
    );

    await waitFor(() =>
      expect(form()).toHaveTextContent(/tenant=agents-\S+ error=$/),
    );
    expect(form()).not.toHaveTextContent(target.namespace);
    expect(screen.queryByText('Public')).toBeNull();
    expect(listed.namespace).toBeDefined();
  });

  it('keeps the public connectors picked on Choose another owner', async () => {
    const user = userEvent.setup();
    const { target } = await openFor('admin', {
      // Another organization's public connector, All; the public
      // namespace's own, All and Read-only.
      picks: tenant => [
        `server:${QUINCE_PUBLIC}/handbook`,
        `server:${tenant}/notes`,
        `tool:x_${tenant}_wiki_search`,
      ],
    });
    await waitFor(() =>
      expect(form()).toHaveTextContent(`tenant=${target.namespace} error=`),
    );
    await waitFor(() => expect(directory()).toHaveTextContent(/^read$/));
    await user.click(screen.getByRole('button', { name: 'Pick connectors' }));
    const picked = `server:${QUINCE_PUBLIC}/handbook | server:${target.namespace}/notes | tool:x_${target.namespace}_wiki_search`;
    expect(toolset().textContent).toBe(picked);

    await user.click(
      screen.getByRole('button', { name: 'Choose another owner' }),
    );

    await waitFor(() =>
      expect(form()).toHaveTextContent(/tenant=agents-\S+ error=$/),
    );
    expect(toolset().textContent).toBe(picked);
  });

  it('drops the connectors of the organization left, and keeps the public ones, when New public agent starts on the same environment', async () => {
    const user = userEvent.setup();
    const { target } = await openFor('admin', {
      // The organization's own connectors, All and Read-only, and another
      // organization's public connector.
      picks: tenant => [
        `server:${tenant}/wiki`,
        `tool:x_${tenant}_notes_read`,
        `server:${QUINCE_PUBLIC}/handbook`,
      ],
    });
    await screen.findByText(/shared with everyone/);
    await user.click(
      screen.getByRole('button', { name: 'Choose another owner' }),
    );
    await waitFor(() =>
      expect(form()).toHaveTextContent(/tenant=agents-\S+ error=$/),
    );
    await waitFor(() => expect(directory()).toHaveTextContent(/^read$/));
    await user.click(screen.getByRole('button', { name: 'Pick connectors' }));

    await user.click(screen.getByRole('button', { name: 'New public agent' }));

    await waitFor(() =>
      expect(form()).toHaveTextContent(`tenant=${target.namespace} error=`),
    );
    expect(toolset()).toHaveTextContent(
      new RegExp(`^server:${QUINCE_PUBLIC}/handbook$`),
    );
  });

  // A draft comes back, after a reload or a sign-in redirect, where the
  // directory cannot say whether a namespace of the environment left is
  // public. `pickedWhileRead`: the picks were made before the public
  // listing answered; `change`: the button that leaves the environment.
  const environmentButton = `Environment ${OTHER_INSTALLATION}`;
  it.each<
    [
      string,
      {
        pickedWhileRead?: true;
        publicListing?: 'held' | 'failed';
        inventoryFails?: true;
        change: string;
      },
    ]
  >([
    [
      'while the public listing of the environment left is read',
      { publicListing: 'held', change: environmentButton },
    ],
    [
      'after the public listing of the environment left failed',
      { publicListing: 'failed', change: environmentButton },
    ],
    [
      'where the inventory cannot read the environment left',
      { inventoryFails: true, change: environmentButton },
    ],
    [
      'when New public agent starts there while the public listing of the environment left is read',
      {
        publicListing: 'held',
        change: `New public agent on ${OTHER_INSTALLATION}`,
      },
    ],
    [
      'when they were picked before the public listing answered, while it is read again',
      {
        pickedWhileRead: true,
        publicListing: 'held',
        change: environmentButton,
      },
    ],
  ])(
    "drops a restored public connector's Read-only picks on another environment %s",
    async (_case, reopened) => {
      const user = userEvent.setup();
      const { target, answerPublicListing } = await openFor('admin', {
        // Another organization's public connector, Read-only, and one of
        // muster's own tools.
        picks: () => [
          `tool:x_${QUINCE_PUBLIC}_handbook_search`,
          'tool:x_kubernetes_get_pods',
        ],
        publicListing: reopened.pickedWhileRead ? 'held' : undefined,
      });
      await waitFor(() =>
        expect(form()).toHaveTextContent(`tenant=${target.namespace} error=`),
      );
      // The directory as the picks are made: read, or still reading.
      await waitFor(() =>
        expect(directory()).toHaveTextContent(
          reopened.pickedWhileRead ? /^reading$/ : /^read$/,
        ),
      );
      await user.click(screen.getByRole('button', { name: 'Pick connectors' }));
      // A held listing answers now; one that answered already is unchanged.
      await act(async () => answerPublicListing());
      await waitFor(() => expect(directory()).toHaveTextContent(/^read$/));
      cleanup();

      if (reopened.inventoryFails) {
        answerInventory({ failed: [INSTALLATION] });
      }
      await openFor('admin', {
        reopen: true,
        publicListing: reopened.publicListing,
      });
      await waitFor(() =>
        expect(toolset().textContent).toBe(
          `tool:x_${QUINCE_PUBLIC}_handbook_search | tool:x_kubernetes_get_pods`,
        ),
      );
      await waitFor(() =>
        expect(directory()).toHaveTextContent(
          reopened.publicListing === 'held' ? /^reading$/ : /^read$/,
        ),
      );

      await user.click(screen.getByRole('button', { name: reopened.change }));

      await waitFor(() =>
        expect(form()).toHaveTextContent(`installation=${OTHER_INSTALLATION} `),
      );
      expect(toolset().textContent).toBe('tool:x_kubernetes_get_pods');
    },
  );

  it('refuses the public namespace of an organization the person is no admin of, and offers another owner', async () => {
    const { listed } = await openFor('editor');

    const refusal = publicAgentRefused(listed.name);
    await waitFor(() =>
      expect(form()).toHaveTextContent(`tenant= error=${refusal}`),
    );
    expect(screen.getByText(refusal)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Choose another owner' }),
    ).toBeInTheDocument();
  });
});
