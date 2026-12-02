import { Navigate, Route, Routes } from 'react-router-dom';
import { identityApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createFixtureDataSet,
  type OrganizationRole,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Organization choices are read through the Muster API.
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster';

import { AgentManagerFixtureState } from '../../apis/fixtures/agentManagerFixtureState';
import { agentManagerFixtureServer } from '../../apis/fixtures/mcpServers/agentManager';
import { musterApiOf } from '../../lib/__testUtils__/musterApiOf';
import {
  newPublicAgentState,
  publicAgentRefused,
} from '../../lib/publicNamespaces';
import { NewAgentFormProvider, useNewAgentForm } from '../NewAgentFormProvider';
import { NewAgentStep } from '../NewAgentStep';
import { ModelConfigPicker } from '../ModelConfigPicker';
import { OrganizationDirectoryProvider } from '../OrganizationDirectoryProvider';
import { useOwnerField } from './hooks/useOwnerField';

const INSTALLATION = 'meadow';
const NOW = Date.parse('2026-11-14T12:00:00Z');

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

// The portal's installations: the form's warm-up reads them.
jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  useInstallations: () => ({
    installations: [{ name: 'meadow' }],
    isLoading: false,
  }),
  useHomeInstallation: () => ({ home: undefined, isLoading: false }),
}));

/**
 * The Owner field and the model picker as the Details step places them, and
 * what the form holds.
 */
function Step() {
  const { state, fieldErrors } = useNewAgentForm();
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
    </>
  );
}

/**
 * The Details step, opened by an organization's page with New public agent
 * for the public namespace of the person's organization of `role`.
 */
async function openFor(
  role: OrganizationRole,
  { reopen = false }: { reopen?: boolean } = {},
) {
  const data = createFixtureDataSet({ now: NOW });
  const state = new AgentManagerFixtureState(data, () => NOW);
  const musterApi = {
    ...musterApiOf(agentManagerFixtureServer(() => state)),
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
                    <Step />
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
  return { listed, target };
}

const PERSON = 'user:default/alice';

const form = () => screen.getByRole('status', { name: 'form' });

beforeEach(() => {
  window.sessionStorage.clear();
});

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
