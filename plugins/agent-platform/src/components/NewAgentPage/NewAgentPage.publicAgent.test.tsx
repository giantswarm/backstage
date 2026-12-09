import { Route, Routes } from 'react-router-dom';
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
  publicAgentRefused,
  type PublicAgentTarget,
} from '../../lib/publicNamespaces';
import { modelsRouteRef } from '../../routes';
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
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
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
 * Environment field does, and Hold the public place sets `target` as a
 * draft brought back would, or its organization on another environment.
 */
function Step({
  target,
  picks,
}: {
  target: PublicAgentTarget;
  picks: (tenant: string) => string[];
}) {
  const { state, fieldErrors, setToolset, setInstallation, setPublicAgent } =
    useNewAgentForm();
  const { isLoadingOf } = useOrganizationDirectory();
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
      <button type="button" onClick={() => setInstallation(INSTALLATION)}>
        {`Environment ${INSTALLATION}`}
      </button>
      <button type="button" onClick={() => setInstallation(OTHER_INSTALLATION)}>
        {`Environment ${OTHER_INSTALLATION}`}
      </button>
      <button type="button" onClick={() => setPublicAgent(target)}>
        Hold the public place
      </button>
      <button
        type="button"
        onClick={() =>
          setPublicAgent({ ...target, installation: OTHER_INSTALLATION })
        }
      >
        {`Hold the public place on ${OTHER_INSTALLATION}`}
      </button>
    </>
  );
}

/**
 * The Details step, with the public namespace of the person's organization
 * of `role` as the owner: picked in the Owner field (`field`, an admin's
 * way), or held by the form as a draft brings it back (`draft`).
 * `publicListing`: `list_agents` with `public: true` waits until the test
 * calls `answerPublicListing` (`held`), or fails (`failed`).
 * `modelReads`: `list_model_configs` waits until the test calls
 * `answerModelReads` (`held`).
 */
async function openFor(
  role: OrganizationRole,
  {
    reopen = false,
    entry = role === 'admin' ? 'field' : 'draft',
    picks = () => [],
    publicListing,
    modelReads,
  }: {
    reopen?: boolean;
    entry?: 'field' | 'draft' | 'none';
    picks?: (tenant: string) => string[];
    publicListing?: 'held' | 'failed';
    modelReads?: 'held';
  } = {},
) {
  const data = createFixtureDataSet({ now: NOW });
  const state = new AgentManagerFixtureState(data, () => NOW);
  const fixtureApi = musterApiOf(agentManagerFixtureServer(() => state));
  let answerPublicListing = () => {};
  const held = new Promise<void>(resolve => {
    answerPublicListing = resolve;
  });
  let answerModelReads = () => {};
  const modelReadsHeld = new Promise<void>(resolve => {
    answerModelReads = resolve;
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
      if (modelReads && name.endsWith('_list_model_configs')) {
        return modelReadsHeld.then(() =>
          fixtureApi.callTool(name, args, installation),
        );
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
      initialRouteEntries: ['/new'],
      mountedRoutes: { '/customize/models': modelsRouteRef },
      apis: [[identityApiRef, mockApis.identity({ userEntityRef: PERSON })]],
    },
  );
  if (!reopen && entry !== 'none') {
    await holdPublicPlace(target, entry, listed.displayName ?? listed.name);
  }
  return {
    data,
    state,
    listed,
    target,
    answerPublicListing,
    answerModelReads,
  };
}

const form = () => screen.getByRole('status', { name: 'form' });
/** The Owner field with Public picked. */
const publicPicked = async () =>
  expect(
    await screen.findByRole('radio', { name: /^Public/, checked: true }),
  ).toBeInTheDocument();
const toolset = () => screen.getByRole('status', { name: 'toolset' });
const directory = () => screen.getByRole('status', { name: 'directory' });

/** Picks `name` in the Owner field, where it is not picked already. */
async function pickOwner(name: string) {
  const user = userEvent.setup();
  const owner = await screen.findByRole('button', { name: /Owner$/ });
  if (owner.textContent?.includes(name)) {
    return;
  }
  await user.click(owner);
  await user.click(
    await screen.findByRole('option', { name: new RegExp(`^${name}`) }),
  );
}

/** The environment of the form, picked where it is not yet. */
async function pickEnvironment() {
  const user = userEvent.setup();
  const environment = await screen.findByRole('button', {
    name: `Environment ${INSTALLATION}`,
  });
  if (!form().textContent?.includes(`installation=${INSTALLATION} `)) {
    await user.click(environment);
  }
}

/**
 * The organization's public namespace as the agent's place, by `entry`: on
 * the field, its organization (`owner`) as Owner and Public as Visibility.
 */
async function holdPublicPlace(
  target: PublicAgentTarget,
  entry: 'field' | 'draft',
  owner: string,
) {
  const user = userEvent.setup();
  if (entry === 'draft') {
    await user.click(
      await screen.findByRole('button', { name: 'Hold the public place' }),
    );
    return;
  }
  await pickEnvironment();
  await pickOwner(owner);
  const publicRadio = await screen.findByRole('radio', { name: /^Public/ });
  await waitFor(() => expect(publicRadio).toBeEnabled());
  await user.click(publicRadio);
  await waitFor(() =>
    expect(form()).toHaveTextContent(`tenant=${target.namespace} `),
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
});
afterEach(() => answerInventory());

describe('New agent: an agent of an organization’s public namespace', () => {
  it('creates it in the public namespace an admin picks as its Public owner', async () => {
    const { listed, target } = await openFor('admin');

    await publicPicked();
    // Owner first, Visibility apart from it.
    expect(screen.getByRole('button', { name: /Owner$/ })).toHaveTextContent(
      listed.displayName ?? listed.name,
    );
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
    await publicPicked();
    cleanup();

    await openFor('admin', { reopen: true });

    await publicPicked();
    await waitFor(() =>
      expect(form()).toHaveTextContent(`tenant=${target.namespace} error=`),
    );
  });

  it("offers the person's organizations again on Organization", async () => {
    const user = userEvent.setup();
    const { listed, target } = await openFor('admin');
    await publicPicked();

    await user.click(screen.getByRole('radio', { name: /^Organization/ }));

    await waitFor(() =>
      expect(form()).toHaveTextContent(/tenant=agents-\S+ error=$/),
    );
    expect(form()).not.toHaveTextContent(target.namespace);
    expect(screen.getByRole('radio', { name: /^Organization/ })).toBeChecked();
    expect(listed.namespace).toBeDefined();
  });

  it('keeps the Owner and Visibility fields, and the focus, on a move between Public and Organization', async () => {
    const user = userEvent.setup();
    const { target } = await openFor('admin');
    await publicPicked();
    const owner = screen.getByRole('button', { name: /Owner$/ });
    const visibility = screen.getByRole('radiogroup', { name: 'Visibility' });

    await user.click(screen.getByRole('radio', { name: /^Organization/ }));
    await waitFor(() =>
      expect(form()).toHaveTextContent(/tenant=agents-\S+ error=$/),
    );
    // The same fields, never mounted again, and the radio keeps the focus.
    expect(owner).toBeInTheDocument();
    expect(visibility).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Organization/ })).toHaveFocus();
    expect(screen.queryByText('Loading your draft…')).toBeNull();

    await user.click(screen.getByRole('radio', { name: /^Public/ }));
    await waitFor(() =>
      expect(form()).toHaveTextContent(`tenant=${target.namespace} error=`),
    );
    expect(owner).toBeInTheDocument();
    expect(visibility).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Public/ })).toHaveFocus();
  });

  it('keeps Public chosen over an owner that does not offer it, for the next owner that does', async () => {
    const { state, listed, target } = await openFor('admin');
    await publicPicked();
    const empty = state
      .listOrganizations(INSTALLATION)
      .organizations.find(
        organization =>
          organization.permissions.manage &&
          organization.namespace &&
          organization.publicNamespace &&
          state.listModelConfigs(INSTALLATION, organization.publicNamespace)
            .length === 0,
      )!;
    expect(empty).toBeDefined();

    await pickOwner(empty.displayName ?? empty.name);
    await waitFor(() =>
      expect(form()).toHaveTextContent(`tenant=${empty.namespace} error=`),
    );
    expect(screen.getByRole('radio', { name: /^Organization/ })).toBeChecked();

    await pickOwner(listed.displayName ?? listed.name);
    await waitFor(() =>
      expect(form()).toHaveTextContent(`tenant=${target.namespace} error=`),
    );
    expect(screen.getByRole('radio', { name: /^Public/ })).toBeChecked();
  });

  it('keeps the public connectors picked on Organization', async () => {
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

    await user.click(screen.getByRole('radio', { name: /^Organization/ }));

    await waitFor(() =>
      expect(form()).toHaveTextContent(/tenant=agents-\S+ error=$/),
    );
    expect(toolset().textContent).toBe(picked);
  });

  it('drops the connectors of the organization left, and keeps the public ones, when Public is picked on the same environment', async () => {
    const user = userEvent.setup();
    const { listed, target } = await openFor('admin', {
      // The organization's own connectors, All and Read-only, and another
      // organization's public connector.
      picks: tenant => [
        `server:${tenant}/wiki`,
        `tool:x_${tenant}_notes_read`,
        `server:${QUINCE_PUBLIC}/handbook`,
      ],
    });
    await publicPicked();
    await user.click(screen.getByRole('radio', { name: /^Organization/ }));
    await waitFor(() =>
      expect(form()).toHaveTextContent(/tenant=agents-\S+ error=$/),
    );
    await waitFor(() => expect(directory()).toHaveTextContent(/^read$/));
    await user.click(screen.getByRole('button', { name: 'Pick connectors' }));

    await holdPublicPlace(target, 'field', listed.displayName ?? listed.name);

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
      'when the public place there is held while the public listing of the environment left is read',
      {
        publicListing: 'held',
        change: `Hold the public place on ${OTHER_INSTALLATION}`,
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

  it('offers Public only for the organizations the person is an admin of, and says why elsewhere', async () => {
    const { data, state } = await openFor('admin', { entry: 'none' });
    await pickEnvironment();
    const listed = state.listOrganizations(INSTALLATION).organizations;
    const nameOf = (name: string) => {
      const organization = listed.find(candidate => candidate.name === name);
      return organization?.displayName ?? name;
    };
    const withModels = (name: string) => {
      const publicNamespace = listed.find(
        candidate => candidate.name === name,
      )?.publicNamespace;
      return (
        publicNamespace !== undefined &&
        state.listModelConfigs(INSTALLATION, publicNamespace).length > 0
      );
    };
    const ofRole = (role: OrganizationRole) =>
      data.organizations
        .filter(
          organization =>
            organization.installation === INSTALLATION &&
            organization.role === role &&
            // Its changes are off on Pending erase and while Erasing.
            !['pendingErase', 'deleting'].includes(organization.state) &&
            listed.some(
              candidate =>
                candidate.name === organization.name &&
                candidate.namespace &&
                candidate.publicNamespace,
            ),
        )
        .map(organization => organization.name);
    const admins = ofRole('admin').filter(withModels);
    const editors = ofRole('editor');
    expect(admins.length).toBeGreaterThan(0);
    expect(editors.length).toBeGreaterThan(0);

    for (const name of admins) {
      await pickOwner(nameOf(name));
      const publicRadio = screen.getByRole('radio', { name: /^Public/ });
      await waitFor(() => expect(publicRadio).toBeEnabled());
    }
    for (const name of editors) {
      await pickOwner(nameOf(name));
      const publicRadio = screen.getByRole('radio', { name: /^Public/ });
      await waitFor(() => expect(publicRadio).toBeDisabled());
      expect(
        screen.getByRole('radiogroup', { name: 'Visibility' }),
      ).toHaveAccessibleDescription(
        `You may not create public agents for ${nameOf(name)}.`,
      );
      expect(
        screen.getByRole('radio', { name: /^Organization/ }),
      ).toBeChecked();
    }
  });

  it('holds back Public for an owner without a public model, and links to New model', async () => {
    const { state } = await openFor('admin', { entry: 'none' });
    const empty = state
      .listOrganizations(INSTALLATION)
      .organizations.find(
        organization =>
          organization.permissions.manage &&
          organization.namespace &&
          organization.publicNamespace &&
          state.listModelConfigs(INSTALLATION, organization.publicNamespace)
            .length === 0,
      )!;
    expect(empty).toBeDefined();
    const name = empty.displayName ?? empty.name;
    await pickEnvironment();
    await pickOwner(name);

    const publicRadio = screen.getByRole('radio', { name: /^Public/ });
    await waitFor(() => expect(publicRadio).toBeDisabled());
    expect(
      screen.getByRole('radiogroup', { name: 'Visibility' }),
    ).toHaveAccessibleDescription(
      `${name} has no public model yet: public agents run on one.`,
    );
    expect(publicRadio).toHaveAccessibleDescription(/^Add a public model/);
    expect(
      screen.getByRole('link', { name: /^Add a public model/ }),
    ).toHaveAttribute('href', '/customize/models/new');
    expect(screen.getByRole('radio', { name: /^Organization/ })).toBeChecked();
  });

  it('holds Public back until the public models are read, and then creates in the public namespace', async () => {
    const { listed, target, answerModelReads } = await openFor('admin', {
      entry: 'none',
      modelReads: 'held',
    });
    const user = userEvent.setup();
    const name = listed.displayName ?? listed.name;
    await pickEnvironment();
    await pickOwner(name);
    const publicRadio = await screen.findByRole('radio', { name: /^Public/ });
    expect(publicRadio).toBeDisabled();
    expect(
      screen.getByRole('radiogroup', { name: 'Visibility' }),
    ).toHaveAccessibleDescription(`Reading ${name}’s public models…`);

    await act(async () => answerModelReads());
    await waitFor(() => expect(publicRadio).toBeEnabled());
    await user.click(publicRadio);

    await waitFor(() =>
      expect(form()).toHaveTextContent(`tenant=${target.namespace} `),
    );
  });
});
