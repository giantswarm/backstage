import { Navigate, Route, Routes } from 'react-router-dom';
import { identityApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import { createFixtureDataSet } from '@giantswarm/backstage-plugin-gs-common/fixtures';
import type { ModelConfigInterface } from '@giantswarm/backstage-plugin-kubernetes-react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- agent-manager is read through the Muster API.
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';

import { AgentManagerFixtureState } from '../../apis/fixtures/agentManagerFixtureState';
import { agentManagerFixtureServer } from '../../apis/fixtures/mcpServers/agentManager';
import { musterApiOf } from '../../lib/__testUtils__/musterApiOf';
import { newPublicAgentState } from '../../lib/publicNamespaces';
import { agentsRouteRef, customizeExternalRouteRef } from '../../routes';
import { NewAgentFormProvider, useNewAgentForm } from '../NewAgentFormProvider';
import { NewAgentStep } from '../NewAgentStep';
import { OrganizationDirectoryProvider } from '../OrganizationDirectoryProvider';
import { NewAgentPage } from './NewAgentPage';

/** Where the organization's page starts the public agent. */
const INSTALLATION = 'meadow';
/** The installation Customize is pinned to (`?installation=`). */
const PINNED = 'fennel';
const PERSON = 'user:default/alice';
const NOW = Date.parse('2026-11-14T12:00:00Z');

// Both installations run kagent; Customize is pinned to the other one.
jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs'),
  useInstallations: () => ({
    installations: [{ name: 'fennel' }, { name: 'meadow' }],
    isLoading: false,
  }),
  useHomeInstallation: () => ({ home: undefined, isLoading: false }),
  useInstallationInventory: () => ({
    entries: [],
    home: undefined,
    isLoading: false,
    isProbing: false,
    installationsWith: (component: string) =>
      component === 'kagent' ? ['fennel', 'meadow'] : [],
    refresh: () => {},
  }),
  useInstallationScope: () => ({
    scope: 'fennel',
    setScope: () => {},
    installations: [],
    home: undefined,
    isSingleInstallation: false,
    isLoading: false,
  }),
}));

// The ModelConfigs each installation lists, read only where they are asked
// for: the reads follow the scope they are given.
let mockModels: Record<string, ModelConfigInterface[]> = {};
const mockAnswers = new Map<string, unknown>();
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => {
  const actual = jest.requireActual(
    '@giantswarm/backstage-plugin-kubernetes-react',
  );
  return {
    ...actual,
    useResources: (installations: string[]) => {
      const key = installations.join(',');
      if (!mockAnswers.has(key)) {
        mockAnswers.set(key, {
          resources: installations.flatMap(cluster =>
            (mockModels[cluster] ?? []).map(
              json => new actual.ModelConfig(json, cluster),
            ),
          ),
          clustersData: installations.map(cluster => ({
            cluster,
            data: mockModels[cluster] ?? [],
          })),
          errors: [],
          isLoading: false,
        });
      }
      return mockAnswers.get(key);
    },
  };
});

// What the Details step holds apart from the fields it shows.
jest.mock('../../hooks/useSkillCatalog', () => ({
  useSkillCatalog: () => ({ hasRepositories: false }),
}));
jest.mock('../HarnessPicker', () => ({
  HarnessPicker: () => null,
  useRuntimeChoices: () => ({
    choices: [],
    platformHarness: 'kagent',
    platformChoice: undefined,
  }),
}));
jest.mock('../DefaultWorkspacePicker', () => ({
  DefaultWorkspacePicker: () => null,
}));
jest.mock('../EgressPolicyPicker', () => ({ EgressPolicyPicker: () => null }));
jest.mock('../CreateAgentAssist', () => ({ CreateAgentAssist: () => null }));
jest.mock('../AgentAvatarPreview', () => ({ AgentAvatarPreview: () => null }));

/** A ModelConfig as kagent lists it, accepted with its references found. */
function modelConfigJson(
  name: string,
  namespace: string,
): ModelConfigInterface {
  return {
    apiVersion: 'api.kagent.dev/v1alpha3',
    kind: 'ModelConfig',
    metadata: { name, namespace },
    spec: { provider: 'OpenAI', model: 'gpt-5' },
    status: {
      conditions: [
        { type: 'Accepted', status: 'True' },
        { type: 'ResolvedRefs', status: 'True' },
      ],
    },
  } as ModelConfigInterface;
}

/** What the form holds. */
function FormProbe() {
  const { state } = useNewAgentForm();
  return (
    <output aria-label="form">
      {`installation=${state.installation ?? ''} tenant=${
        state.tenant ?? ''
      } model=${state.modelConfigNamespace ?? ''}/${
        state.modelConfigName ?? ''
      }`}
    </output>
  );
}

describe('New agent: an organization’s public agent while Customize is pinned to another environment', () => {
  it('keeps the public place the organization’s page started it in, with the public namespace’s model', async () => {
    const data = createFixtureDataSet({ now: NOW });
    const state = new AgentManagerFixtureState(data, () => NOW);
    const musterApi = {
      ...musterApiOf(agentManagerFixtureServer(() => state)),
      listInstallations: jest.fn(async () => ({
        installations: [
          { name: PINNED, requiresAuth: true },
          { name: INSTALLATION, requiresAuth: true },
        ],
      })),
      listServers: jest.fn(async () => ({
        mcpServers: [{ name: 'agent-manager' }],
      })),
    } as unknown as MusterApi;
    const listed = state
      .listOrganizations(INSTALLATION)
      .organizations.find(
        organization =>
          organization.permissions.manage && organization.publicNamespace,
      )!;
    const target = {
      installation: INSTALLATION,
      organization: listed.name,
      namespace: listed.publicNamespace!,
    };
    mockAnswers.clear();
    mockModels = {
      [PINNED]: [modelConfigJson('platform-default', 'kagent')],
      [INSTALLATION]: state
        .managedNamespaces(INSTALLATION)
        .flatMap(namespace =>
          state
            .listModelConfigs(INSTALLATION, namespace)
            .map(model => modelConfigJson(model.name, namespace)),
        ),
    };
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    await renderInTestApp(
      <TestApiProvider
        apis={[
          [musterApiRef, musterApi],
          [kubernetesApiRef, {}],
        ]}
      >
        <QueryClientProvider client={queryClient}>
          <PageHeaderActionsProvider>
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
                        <NewAgentPage />
                        <FormProbe />
                      </NewAgentStep>
                    }
                  />
                </Routes>
              </NewAgentFormProvider>
            </OrganizationDirectoryProvider>
          </PageHeaderActionsProvider>
        </QueryClientProvider>
      </TestApiProvider>,
      {
        initialRouteEntries: ['/start'],
        mountedRoutes: {
          '/customize/agents': agentsRouteRef,
          '/customize': customizeExternalRouteRef,
        },
        apis: [[identityApiRef, mockApis.identity({ userEntityRef: PERSON })]],
      },
    );

    // The public namespace's own model is picked: its environment's models
    // were read, and the place was not replaced by the pinned environment.
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'form' })).toHaveTextContent(
        `installation=${INSTALLATION} tenant=${target.namespace} model=${target.namespace}/default`,
      ),
    );
    expect(
      screen.getByText(new RegExp(`shared with everyone on ${INSTALLATION}`)),
    ).toHaveTextContent(listed.displayName ?? listed.name);
    expect(screen.getByText('Public')).toBeInTheDocument();
    expect(screen.getByText(/^Runs in Environment:/)).toHaveTextContent(
      INSTALLATION,
    );
  });
});
