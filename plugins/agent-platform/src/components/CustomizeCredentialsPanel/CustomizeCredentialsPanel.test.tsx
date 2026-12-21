import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';

import type { NetworkPoliciesState } from '../../hooks/useNetworkPolicies';
import type { CredentialConnectorRow } from '../../hooks/useConnectorCredentials';
import type { ModelRow } from '../ModelsTable';
import { CustomizeCredentialsPanel } from './CustomizeCredentialsPanel';
import { OLD_STYLE_KEY_NOTE } from './credentialRows';

const BRAMBLE = { namespace: 'agents-bramble', organization: 'bramble' };

let mockModels: ModelRow[];
let mockConnectorRows: CredentialConnectorRow[];
let mockMayReplace: boolean;
let mockOrganizations: {
  name: string;
  namespace: string;
  displayName?: string;
  permissions: { member: boolean };
  deleting?: boolean;
}[];
const mockMutate = jest.fn();

const NO_POLICIES: NetworkPoliciesState = {
  rows: [],
  failures: [],
  installationFailures: [],
  unsupportedInstallations: [],
  supportedInstallations: ['meadow'],
  isLoading: false,
  recheck: jest.fn(),
} as unknown as NetworkPoliciesState;

jest.mock('../../hooks/useNetworkPolicies', () => ({
  useNetworkPolicies: () => NO_POLICIES,
}));
jest.mock('../../hooks/useConnectorCredentials', () => ({
  useConnectorCredentials: () => ({
    rows: mockConnectorRows,
    isLoading: false,
    hasError: false,
    hasStaleRows: false,
  }),
  CONNECTOR_CREDENTIALS_QUERY_KEY: [
    'muster',
    'agent-platform',
    'connector-credentials',
  ],
}));
jest.mock('../CustomizeDataProvider', () => ({
  useCustomizeData: () => ({ modelRows: mockModels }),
}));
jest.mock('../ModelConfigsProvider', () => ({
  useModelConfigs: () => ({
    isLoading: false,
    hasInstallations: true,
    unreachableInstallations: [],
  }),
}));
jest.mock('../../hooks/useCustomizePaths', () => ({
  useCustomizePaths: () => ({
    modelDetail: ({ name }: { name: string }) => `/customize/models/${name}`,
  }),
}));
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useSelfSubjectAccessReview: (
    _installation: string,
    _attributes: { resource: string; verb: string },
    options: { enabled?: boolean },
  ) => ({
    allowed: options.enabled !== false && mockMayReplace,
    isLoading: false,
  }),
}));
jest.mock('../../hooks/useReplaceOrganizationCredential', () => ({
  useReplaceOrganizationCredential: () => ({
    mutate: mockMutate,
    reset: jest.fn(),
    isPending: false,
    error: null,
    data: undefined,
  }),
}));
jest.mock('../OrganizationDirectoryProvider', () => ({
  useOrganizationDirectory: () => ({
    installations: ['meadow'],
    uncheckedInstallations: [],
    isLoading: false,
    directory: new Map(
      mockOrganizations.map(organization => [
        organization.namespace,
        {
          namespace: organization.namespace,
          organization: organization.name,
          displayName: organization.displayName,
        },
      ]),
    ),
    organizationsOf: () => ({ organizations: mockOrganizations }),
    platformNamespaceOf: () => 'kagent',
    recheck: jest.fn(),
  }),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallationScope: () => ({ scope: 'meadow' }),
}));
jest.mock('@backstage/frontend-plugin-api', () => ({
  ...jest.requireActual('@backstage/frontend-plugin-api'),
  useRouteRef: () => () => '/customize/models/new',
}));

function model(over: Partial<ModelRow> & { name: string }): ModelRow {
  return {
    id: `meadow/${over.namespace ?? BRAMBLE.namespace}/${over.name}`,
    installation: 'meadow',
    namespace: BRAMBLE.namespace,
    displayName: over.name,
    provider: 'OpenAI',
    model: 'gpt-4.1',
    endpoint: '',
    apiKeySecret: 'tenant-credential-modelconfig-default',
    apiKeySecretKey: 'OPENAI_API_KEY',
    readiness: 'accepted',
    resolvedRefs: { status: 'True' },
    ...over,
  } as ModelRow;
}

const PLATFORM_MODEL = model({
  name: 'platform-default',
  namespace: 'kagent',
  apiKeySecret: 'kagent-openai',
});

beforeEach(() => {
  mockConnectorRows = [];
  mockMayReplace = true;
  mockMutate.mockReset();
  mockOrganizations = [
    {
      name: BRAMBLE.organization,
      namespace: BRAMBLE.namespace,
      displayName: 'Bramble Heather',
      permissions: { member: true },
    },
  ];
  mockModels = [
    PLATFORM_MODEL,
    model({ name: 'GPT' }),
    model({ name: 'GPT mini' }),
  ];
});

const rowOf = (secret: string) =>
  screen.getByRole('rowheader', { name: new RegExp(secret) }).closest('tr')!;

describe('CustomizeCredentialsPanel', () => {
  it('lets an admin replace the shared credential for both connectors', async () => {
    const secret = 'tenant-credential-connector-wiki-example';
    mockConnectorRows = ['wiki', 'wiki-search'].map(name => ({
      name,
      installation: 'meadow',
      namespace: BRAMBLE.namespace,
      permissions: { updateConnector: true },
      credentialReferences: [
        { secret, key: 'token', status: 'applied', rotatable: true },
      ],
    }));
    await renderInTestApp(<CustomizeCredentialsPanel search="" />);

    const row = rowOf(secret);
    expect(within(row).getByText(/wiki-search/)).toBeVisible();
    expect(within(row).getByText('Applied by Flux')).toBeVisible();
    await userEvent.click(
      within(row).getByRole('button', { name: /Replace the credential/ }),
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Continue' }),
    );
    expect(mockMutate).toHaveBeenCalledWith(
      { kind: 'connector-credential', secret },
      expect.anything(),
    );
  });

  it('shows a connector credential only to organization members and offers no action to an editor', async () => {
    const secret = 'tenant-credential-connector-wiki-example';
    mockConnectorRows = ['wiki', 'foreign'].map(name => ({
      name,
      installation: 'meadow',
      namespace: name === 'wiki' ? BRAMBLE.namespace : 'agents-foreign',
      permissions: { updateConnector: false },
      credentialReferences: [
        { secret, key: 'token', status: 'unconfirmed', rotatable: true },
      ],
    }));
    await renderInTestApp(<CustomizeCredentialsPanel search="" />);

    const row = rowOf(secret);
    expect(within(row).getByText('Unconfirmed')).toBeVisible();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText('foreign')).not.toBeInTheDocument();
  });

  it('lists a key two models read once, and lets an admin replace it', async () => {
    await renderInTestApp(<CustomizeCredentialsPanel search="" />);
    const row = rowOf('tenant-credential-modelconfig-default');
    expect(within(row).getByRole('link', { name: 'GPT' })).toHaveAttribute(
      'href',
      '/customize/models/GPT',
    );
    expect(within(row).getByRole('link', { name: 'GPT mini' })).toBeVisible();
    expect(within(row).getByText('Bramble Heather')).toBeVisible();
    expect(within(row).getByText('Model references found')).toBeVisible();

    await userEvent.click(
      within(row).getByRole('button', { name: /Replace the credential/ }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        'Replace credentials in Secret tenant-credential-modelconfig-default?',
      ),
    ).toBeVisible();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Continue' }),
    );
    expect(mockMutate).toHaveBeenCalledWith(
      {
        kind: 'credential',
        secret: 'tenant-credential-modelconfig-default',
        key: 'OPENAI_API_KEY',
      },
      expect.anything(),
    );
  });

  it('marks an old-style organization key and leaves a key named after its kind alone', async () => {
    mockModels = [
      model({ name: 'GPT' }),
      model({ name: 'legacy', apiKeySecret: 'tenant-credential-legacy' }),
    ];
    await renderInTestApp(<CustomizeCredentialsPanel search="" />);
    expect(
      within(rowOf('tenant-credential-legacy')).getByText(OLD_STYLE_KEY_NOTE),
    ).toBeVisible();
    expect(
      within(rowOf('tenant-credential-modelconfig-default')).queryByText(
        OLD_STYLE_KEY_NOTE,
      ),
    ).not.toBeInTheDocument();
  });

  it("shows an editor the organization's keys with no Replace", async () => {
    mockMayReplace = false;
    await renderInTestApp(<CustomizeCredentialsPanel search="" />);
    const row = rowOf('tenant-credential-modelconfig-default');
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(row).getByText('Organization admins replace it'),
    ).toBeVisible();
  });

  it("lists only the platform's keys, read-only, without organizations", async () => {
    mockOrganizations = [];
    mockModels = [PLATFORM_MODEL, model({ name: 'private' })];
    await renderInTestApp(<CustomizeCredentialsPanel search="" />);
    const row = rowOf('kagent-openai');
    expect(within(row).getByText('Platform')).toBeVisible();
    expect(within(row).getByText('Managed by the platform')).toBeVisible();
    expect(
      screen.queryByText('tenant-credential-modelconfig-default'),
    ).not.toBeInTheDocument();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers no Replace in an organization being erased', async () => {
    mockOrganizations[0].deleting = true;
    await renderInTestApp(<CustomizeCredentialsPanel search="" />);
    const row = rowOf('tenant-credential-modelconfig-default');
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows how to recover a missing Secret without offering replacement', async () => {
    mockModels = [
      model({
        name: 'missing',
        resolvedRefs: { status: 'False', reason: 'APIKeySecretNotFound' },
      }),
    ];
    await renderInTestApp(<CustomizeCredentialsPanel search="" />);
    const row = rowOf('tenant-credential-modelconfig-default');
    expect(within(row).getByText('Secret missing')).toBeVisible();
    expect(within(row).getByText('Reconfigure the model')).toBeVisible();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('says how a credential gets here when there is none', async () => {
    mockModels = [];
    await renderInTestApp(<CustomizeCredentialsPanel search="" />);
    expect(screen.getByText('No credentials yet')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Add a model' })).toHaveAttribute(
      'href',
      '/customize/models/new',
    );
  });
});
