import type { ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  ModelConfig,
  type ModelConfigInterface,
} from '@giantswarm/backstage-plugin-kubernetes-react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Organization requests use the Muster API.
import { musterApiRef } from '@giantswarm/backstage-plugin-muster';
import {
  DateTimeZoneProvider,
  PageHeaderActionsProvider,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  CREDENTIAL_OPERATION,
  fakeOrganizationAccess,
  fakeOrganizationsMuster,
  toolCalls,
  type OrganizationsScenario,
} from '../../lib/__fixtures__/agentManagerOrganizations';
import {
  agentsRouteRef,
  customizeExternalRouteRef,
  modelsRouteRef,
} from '../../routes';
import { ModelsRouter } from './ModelsRouter';

// A model's page reached through the Models tab's router, with its real
// organization directory (`list_organizations` from a fake muster) and the
// person's access reviews from a fake Kubernetes proxy: whether its actions
// menu offers Replace key depends on both. The model itself and what the
// page reads besides are fixed answers.
let mockModel: ModelConfig;
// The plugin's query client, fresh per test and without the persister: an
// access review one test answered would otherwise answer the next.
let mockQueryClient: QueryClient;
jest.mock('../QueryClientProvider', () => {
  const { QueryClientProvider } = jest.requireActual('@tanstack/react-query');
  return {
    QueryClientProvider: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={mockQueryClient}>
        {children}
      </QueryClientProvider>
    ),
  };
});
jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs'),
  useInstallationInventory: jest.requireActual(
    '../../lib/__fixtures__/installationInventory',
  ).useFakeInstallationInventory,
}));
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useResource: () => ({ resource: mockModel, isLoading: false, errors: [] }),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useSignedInConfig: () => ({
    config: { getOptional: () => undefined },
    isLoading: false,
  }),
}));
jest.mock('../ServingProvider', () => ({
  ServingProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  hasServingLayer: () => false,
  useOptionalServing: () => undefined,
  useServing: () => ({
    servingStateFor: () => undefined,
    capabilitiesFor: () => ({}),
    backends: {},
  }),
}));
jest.mock('../ModelConfigsProvider', () => ({
  ModelConfigsProvider: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
  useModelConfigs: () => ({ modelConfigsFor: () => [], isLoading: false }),
}));
jest.mock('../ServedModelRowsProvider', () => ({
  ServedModelRowsProvider: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock('../AgentsDataProvider', () => ({
  AgentsDataProvider: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
  useAgents: () => ({
    rows: [],
    isLoading: false,
    unreachableInstallations: [],
  }),
}));
jest.mock('../../hooks/useLlmUsage', () => ({
  useLlmUsage: () => ({
    usage: undefined,
    isLoading: false,
    isError: false,
    isAvailable: false,
  }),
}));
jest.mock('../../hooks/useAgentAvatarUrl', () => ({
  useAgentAvatarUrl: () => () => undefined,
}));
jest.mock('../InstallationChip', () => ({
  InstallationChip: () => null,
}));
// Delete is offered on every page here, so the menu is always there and the
// tests look at its items.
jest.mock('../../hooks/useDeleteModelConfig', () => ({
  useDeleteModelConfig: () => ({
    isDeletable: true,
    isCheckingDeletable: false,
    deleteModelConfig: jest.fn(),
    isDeleting: false,
    error: null,
    reset: jest.fn(),
  }),
}));
jest.mock('../../hooks/useSetDefaultModelConfig', () => ({
  useSetDefaultModelConfig: () => ({
    setDefault: jest.fn(),
    isSetting: false,
    error: null,
    reset: jest.fn(),
  }),
}));

const PAYMENTS = {
  namespace: 'agents-payments-x7k2q',
  organization: 'payments',
  publicNamespace: 'agents-payments-public-x7k2q',
};

/** The model's key Secret and key, as the ModelConfig names them. */
const KEY = { secret: 'tenant-credential-claude-sonnet', key: 'apiKey' };

const ADMIN: OrganizationsScenario = {
  mine: { organizations: [PAYMENTS] },
  modelKeys: { 'claude-sonnet': KEY },
};

function LocationProbe() {
  const { pathname } = useLocation();
  return <div data-testid="location">{pathname}</div>;
}

function modelIn(namespace: string, withKey = true) {
  return new ModelConfig(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'ModelConfig',
      metadata: {
        name: 'claude-sonnet',
        namespace,
        labels: { 'app.kubernetes.io/managed-by': 'agent-manager' },
      },
      spec: {
        provider: 'Anthropic',
        model: 'claude-sonnet-4-6',
        ...(withKey
          ? { apiKeySecret: KEY.secret, apiKeySecretKey: KEY.key }
          : {}),
      },
    } as ModelConfigInterface,
    'gazelle',
  );
}

async function renderModelPage(
  namespace: string,
  scenario: OrganizationsScenario = ADMIN,
  { withKey = true }: { withKey?: boolean } = {},
) {
  mockModel = modelIn(namespace, withKey);
  const { api, callTool } = fakeOrganizationsMuster(scenario);
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, api],
        [
          kubernetesApiRef,
          fakeOrganizationAccess(
            scenario.access,
            scenario.modelKeys,
            scenario.namespaceAccess,
          ),
        ],
        [analyticsApiRef, mockApis.analytics.mock()],
      ]}
    >
      <DateTimeZoneProvider timeZone="local">
        <PageHeaderActionsProvider>
          <Routes>
            <Route
              path="/customize/models/credentials/*"
              element={<LocationProbe />}
            />
            <Route path="/customize/models/*" element={<ModelsRouter />} />
          </Routes>
        </PageHeaderActionsProvider>
      </DateTimeZoneProvider>
    </TestApiProvider>,
    {
      initialRouteEntries: [
        `/customize/models/gazelle/${namespace}/claude-sonnet`,
      ],
      mountedRoutes: {
        '/customize/models': modelsRouteRef,
        '/customize': customizeExternalRouteRef,
        '/customize/agents': agentsRouteRef,
      },
    },
  );
  return { callTool };
}

/**
 * The actions menu's items, once the page offers the menu and every read
 * (the directory, the access reviews) has answered.
 */
async function menuItems(user: ReturnType<typeof userEvent.setup>) {
  const trigger = await screen.findByRole('button', { name: 'Model actions' });
  await waitFor(() => expect(mockQueryClient.isFetching()).toBe(0));
  await user.click(trigger);
  const menu = await screen.findByRole('menu');
  return within(menu)
    .getAllByRole('menuitem')
    .map(item => item.textContent);
}

/** Opens Replace key from the menu, once the page offers it. */
async function openReplaceKey(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole('button', { name: 'Model actions' }),
  );
  await user.click(
    await screen.findByRole('menuitem', { name: 'Replace key…' }),
  );
  return screen.findByRole('dialog', {
    name: 'Replace the credential of claude-sonnet?',
  });
}

beforeEach(() => {
  mockQueryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

describe("ModelsRouter · a model page's Replace key", () => {
  it("asks for a new key of an organization's model on the credential form", async () => {
    const user = userEvent.setup();
    const { callTool } = await renderModelPage(PAYMENTS.namespace);

    const dialog = await openReplaceKey(user);
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));

    // A rotation writes the Secret the model reads, never the model, and
    // names the organization, never its namespace.
    await waitFor(() =>
      expect(toolCalls(callTool, 'replace_organization_credential')).toEqual([
        {
          organization: PAYMENTS.organization,
          secret: KEY.secret,
          key: KEY.key,
          requestId: expect.any(String),
        },
      ]),
    );
    expect(toolCalls(callTool, 'set_organization_model')).toEqual([]);
    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/customize/models/credentials/gazelle/${PAYMENTS.namespace}/${CREDENTIAL_OPERATION}`,
    );
  });

  it('asks with public for a model of the organization’s public namespace', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderModelPage(PAYMENTS.publicNamespace);

    const dialog = await openReplaceKey(user);
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));

    await waitFor(() =>
      expect(toolCalls(callTool, 'replace_organization_credential')).toEqual([
        expect.objectContaining({
          organization: PAYMENTS.organization,
          public: true,
          secret: KEY.secret,
          key: KEY.key,
        }),
      ]),
    );
    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/customize/models/credentials/gazelle/${PAYMENTS.publicNamespace}/${CREDENTIAL_OPERATION}`,
    );
  });

  it('says in plain words why a key cannot be replaced, and keeps the dialog open', async () => {
    const user = userEvent.setup();
    await renderModelPage(PAYMENTS.namespace, {
      ...ADMIN,
      replaceError:
        'conflict: ModelConfig other reads key apiKey of Secret tenant-credential-claude-sonnet, which a write of key OPENAI_API_KEY would drop: the Secret is written whole, holding that one key',
    });

    const dialog = await openReplaceKey(user);
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));

    expect(
      await within(dialog).findByText(
        /Another object reads a different key of the same Secret/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('location')).not.toBeInTheDocument();
  });

  it.each([
    [
      'a member who may not replace its Secrets',
      PAYMENTS.namespace,
      { ...ADMIN, access: { secrets: false } },
    ],
    [
      'a member who may not add its models',
      PAYMENTS.namespace,
      { ...ADMIN, access: { modelconfigs: false } },
    ],
    [
      'a member who may not add models to its public namespace',
      PAYMENTS.publicNamespace,
      {
        ...ADMIN,
        namespaceAccess: {
          [PAYMENTS.publicNamespace]: { modelconfigs: false },
        },
      },
    ],
    ['nobody, for a platform model', 'kagent', ADMIN],
  ])(
    'offers Replace key to %s not at all',
    async (_who, namespace, scenario: OrganizationsScenario) => {
      const user = userEvent.setup();
      await renderModelPage(namespace, scenario);

      expect(await menuItems(user)).toEqual(['Delete model…']);
    },
  );

  it('offers no Replace key for an organization model without a key', async () => {
    const user = userEvent.setup();
    await renderModelPage(PAYMENTS.namespace, ADMIN, { withKey: false });

    expect(await menuItems(user)).toEqual(['Delete model…']);
  });

  it('offers Replace key before Delete to an admin', async () => {
    const user = userEvent.setup();
    await renderModelPage(PAYMENTS.namespace);

    await user.click(
      await screen.findByRole('button', { name: 'Model actions' }),
    );
    await screen.findByRole('menuitem', { name: 'Replace key…' });
    expect(
      within(screen.getByRole('menu'))
        .getAllByRole('menuitem')
        .map(item => item.textContent),
    ).toEqual(['Replace key…', 'Delete model…']);
  });
});

describe("ModelsRouter · a model page's Replace key, its organization deleted", () => {
  it.each([
    ['while it is Erasing', { deleting: true }],
    [
      'on Pending erase',
      {
        orphaned: {
          status: 'True',
          reason: 'DeleteMerged',
        },
      },
    ],
  ])(
    'keeps Replace key in the menu, off, with the reason, %s',
    async (_when, memberStatus) => {
      const user = userEvent.setup();
      await renderModelPage(PAYMENTS.namespace, {
        ...ADMIN,
        memberStatus: memberStatus as OrganizationsScenario['memberStatus'],
      });

      await user.click(
        await screen.findByRole('button', { name: 'Model actions' }),
      );
      const item = await screen.findByRole('menuitem', {
        name: /Replace key…/,
      });
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).toHaveTextContent(
        'Its organization is deleted: its keys can no longer be changed.',
      );
    },
  );
});
