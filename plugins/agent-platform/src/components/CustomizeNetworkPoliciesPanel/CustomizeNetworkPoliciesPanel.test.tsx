import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { useReducer } from 'react';
import { useLocation } from 'react-router-dom';

import type {
  NetworkPoliciesState,
  NetworkPolicyRow,
  NetworkPolicySource,
} from '../../hooks/useNetworkPolicies';
import type { AgentManagerEgressPolicy } from '../../lib/agentManager';
import { CustomizeNetworkPoliciesPanel } from './CustomizeNetworkPoliciesPanel';

let mockState: NetworkPoliciesState;
let mockScope = 'meadow';
let mockMayReplace = true;
let mockEditablePolicies: NetworkPolicySource[] = [];
const mockMutate = jest.fn();
const mockReplacementScope = jest.fn();
let mockListingError: string | undefined;
let mockOrganizations: {
  namespace: string;
  publicNamespace?: string;
  deleting?: boolean;
}[];
const mockRefetchQueries = jest.fn();

// The notice reads the egress gateway's refusals: its own test covers it.
jest.mock('../BlockedConnectionsNotice', () => ({
  BlockedConnectionsNotice: () => null,
}));
jest.mock('../../hooks/useNetworkPolicies', () => ({
  useNetworkPolicies: () => mockState,
}));
jest.mock('../../hooks/useEgressPolicyAccess', () => ({
  egressPolicyTargetKey: (source: NetworkPolicySource) =>
    `${source.installation}/${source.namespace}`,
  useEgressPolicyAccess: () => ({
    createTargets: mockEditablePolicies,
    editTargets: new Set(
      mockEditablePolicies.map(
        source => `${source.installation}/${source.namespace}`,
      ),
    ),
  }),
}));
jest.mock('../../hooks/useOrganizationAccess', () => ({
  useModelKeyAccess: (
    _installation: string,
    _namespace: string,
    options: { enabled?: boolean },
  ) => ({
    credentials: options.enabled !== false && mockMayReplace,
    models: false,
    isLoading: false,
  }),
}));
jest.mock('../../hooks/useReplaceOrganizationCredential', () => ({
  useReplaceOrganizationCredential: (
    installation: string,
    organization: unknown,
  ) => {
    mockReplacementScope(installation, organization);
    return {
      mutate: mockMutate,
      reset: jest.fn(),
      isPending: false,
      error: null,
      data: undefined,
    };
  },
}));
jest.mock('../OrganizationDirectoryProvider', () => ({
  useOrganizationDirectory: () => ({
    installations: mockListingError ? [] : ['meadow', 'fennel'],
    listingError: mockListingError,
    uncheckedInstallations: [],
    isLoading: false,
    organizationsOf: () => ({ organizations: mockOrganizations }),
    recheck: jest.fn(),
  }),
}));
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQueryClient: () => ({ refetchQueries: mockRefetchQueries }),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallationScope: () => ({ scope: mockScope }),
}));

const PLATFORM: NetworkPolicySource = {
  installation: 'meadow',
  namespace: 'kagent',
  kind: 'platform',
  owner: '-',
  ownerName: 'Platform',
};
const BRAMBLE: NetworkPolicySource = {
  installation: 'meadow',
  namespace: 'agents-bramble',
  kind: 'organization',
  owner: 'agents-bramble',
  ownerName: 'Bramble Heather',
  organization: { namespace: 'agents-bramble', organization: 'bramble' },
};
const BRAMBLE_PUBLIC: NetworkPolicySource = {
  installation: 'meadow',
  namespace: 'public-agents-bramble',
  kind: 'public',
  owner: 'public-agents-bramble',
  ownerName: 'Bramble Heather',
  organization: {
    namespace: 'public-agents-bramble',
    organization: 'bramble',
    public: true,
  },
};
const JUNIPER: NetworkPolicySource = {
  ...BRAMBLE,
  namespace: 'agents-juniper',
  owner: 'agents-juniper',
  ownerName: 'Juniper Sage',
  organization: { namespace: 'agents-juniper', organization: 'juniper' },
};

function row(
  source: NetworkPolicySource,
  policy: Omit<AgentManagerEgressPolicy, 'namespace'>,
): NetworkPolicyRow {
  return {
    ...policy,
    namespace: source.namespace,
    id: `${source.namespace}/${policy.name}`,
    installation: source.installation,
    source,
  };
}

const REGISTRY = {
  name: 'package-registry',
  destinations: [
    {
      origin: 'https://registry.example.com:443',
      credentialHeader: 'Authorization',
      credentialSecret: 'tenant-credential-registry',
      credentialKey: 'token',
    },
  ],
};

function state(over: Partial<NetworkPoliciesState> = {}): NetworkPoliciesState {
  return {
    rows: [
      row(PLATFORM, {
        name: 'model-providers',
        destinations: [{ origin: 'https://models.example.com:443' }],
      }),
      row(BRAMBLE, REGISTRY),
      row(BRAMBLE_PUBLIC, {
        name: 'shared-docs',
        destinations: [{ origin: 'https://handbook.example.com:443' }],
      }),
      row(JUNIPER, {
        name: 'docs-sites',
        destinations: [
          { origin: 'https://docs.example.com:443' },
          { origin: 'https://status.example.com:443' },
        ],
      }),
    ],
    isLoading: false,
    sources: [PLATFORM, BRAMBLE, BRAMBLE_PUBLIC, JUNIPER],
    failures: [],
    installationFailures: [],
    unsupportedInstallations: [],
    supportedInstallations: ['meadow'],
    recheck: jest.fn(),
    ...over,
  };
}

function Location() {
  const { search } = useLocation();
  return <span data-testid="search">{search}</span>;
}

/** Renders the panel again, as a refetch would: set by `Harness`. */
let rerenderPanel = () => {};

function Harness() {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  rerenderPanel = tick;
  return (
    <>
      <CustomizeNetworkPoliciesPanel search="" />
      <Location />
    </>
  );
}

function renderPanel(path = '/customize/netpolicies') {
  return renderInTestApp(<Harness />, { initialRouteEntries: [path] });
}

const bodyRows = () => screen.getAllByRole('row').slice(1);

describe('CustomizeNetworkPoliciesPanel', () => {
  it('only offers create and edit in writable organization namespaces', async () => {
    mockEditablePolicies = [BRAMBLE];
    mockState = state();
    await renderPanel();
    expect(
      screen.getByRole('button', { name: 'Add network policy' }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'Edit network policy package-registry',
      }),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', {
        name: 'Edit network policy model-providers',
      }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Edit network policy shared-docs' }),
    ).toBeNull();
  });
  beforeEach(() => {
    mockState = state();
    mockScope = 'meadow';
    mockMayReplace = true;
    mockEditablePolicies = [];
    mockMutate.mockReset();
    mockListingError = undefined;
    mockOrganizations = [
      { namespace: 'agents-bramble', publicNamespace: 'public-agents-bramble' },
      { namespace: 'agents-juniper' },
    ];
    mockRefetchQueries.mockReset();
  });

  it('lists each policy with its owner and origins, the added header named', async () => {
    await renderPanel();

    expect(
      screen.getAllByRole('columnheader').map(header => header.textContent),
    ).toEqual(['Name', 'Owner', 'Origins', '']);
    const registry = bodyRows().find(item =>
      item.textContent?.includes('package-registry'),
    )!;
    expect(within(registry).getByText('Bramble Heather')).toBeInTheDocument();
    expect(
      within(registry).getByText(
        'https://registry.example.com:443 (adds Authorization)',
      ),
    ).toBeInTheDocument();
    // A public namespace adds its namespace, so it never reads as its
    // organization's own.
    const table = screen.getByRole('grid');
    expect(
      within(table).getByText('Bramble Heather · Public'),
    ).toBeInTheDocument();
    expect(within(table).getByText('Platform')).toBeInTheDocument();
  });

  it('offers Replace credential only on a policy of an organization namespace with a Secret, to who may replace it', async () => {
    await renderPanel();

    expect(
      screen.getAllByRole('button', { name: /^Replace the credential/ }),
    ).toHaveLength(1);
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Replace the credential of package-registry',
      }),
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Continue' }),
    );
    expect(mockMutate).toHaveBeenCalledWith(
      {
        kind: 'credential',
        secret: 'tenant-credential-registry',
        key: 'token',
      },
      expect.anything(),
    );
  });

  it('targets the public namespace and closes when its organization is erased', async () => {
    mockState = state({ rows: [row(BRAMBLE_PUBLIC, REGISTRY)] });
    await renderPanel();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Replace the credential of package-registry',
      }),
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(mockReplacementScope).toHaveBeenLastCalledWith('meadow', {
      namespace: 'public-agents-bramble',
      organization: 'bramble',
      public: true,
    });

    mockOrganizations[0].deleting = true;
    await act(async () => rerenderPanel());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers one Replace per Secret and key, named by header', async () => {
    mockState = state({
      rows: [
        row(BRAMBLE, {
          name: 'gateways',
          destinations: [
            {
              origin: 'https://a.example.com:443',
              credentialHeader: 'Authorization',
              credentialSecret: 'tenant-credential-a',
              credentialKey: 'token',
            },
            {
              origin: 'https://b.example.com:443',
              credentialHeader: 'X-Api-Key',
              credentialSecret: 'tenant-credential-b',
              credentialKey: 'token',
            },
            {
              origin: 'https://c.example.com:443',
              credentialHeader: 'Authorization',
              credentialSecret: 'tenant-credential-a',
              credentialKey: 'token',
            },
          ],
        }),
      ],
    });
    await renderPanel();

    expect(
      screen
        .getAllByRole('button', { name: /^Replace the credential/ })
        .map(button => button.textContent),
    ).toEqual(['Replace Authorization', 'Replace X-Api-Key']);
  });

  it('offers no Replace to a person who may not replace the credentials, nor on a destination without a Secret', async () => {
    mockMayReplace = false;
    await renderPanel();
    expect(
      screen.queryByRole('button', { name: /^Replace/ }),
    ).not.toBeInTheDocument();
  });

  it('offers no Replace on an organization whose changes are off', async () => {
    mockState = state({
      rows: [row({ ...BRAMBLE, changesOff: true }, REGISTRY)],
    });
    await renderPanel();
    expect(
      screen.queryByRole('button', { name: /^Replace/ }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
  });

  it('filters by owner, from the address and into it', async () => {
    await renderPanel('/customize/netpolicies?owner=agents-juniper');

    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText('docs-sites')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: /Filter by owner/ }),
    );
    expect(
      screen.getAllByRole('option').map(option => option.textContent),
    ).toEqual([
      expect.stringMatching(/^Platform/),
      expect.stringMatching(/^Bramble Heather \d/),
      expect.stringMatching(/^Bramble Heather · Public/),
      expect.stringMatching(/^Juniper Sage/),
    ]);
    await userEvent.click(screen.getByRole('option', { name: /^Platform/ }));
    expect(screen.getByTestId('search')).toHaveTextContent(
      '?owner=agents-juniper,-',
    );
  });

  it('names an organization whose read failed and lists the rest, with Check again', async () => {
    const recheck = jest.fn();
    mockState = state({
      failures: [{ source: JUNIPER, message: 'the server is busy' }],
      recheck,
    });
    await renderPanel();

    expect(
      screen.getByText('Could not read the network policies of Juniper Sage'),
    ).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(recheck).toHaveBeenCalled();
    expect(screen.queryByText('No network policies')).not.toBeInTheDocument();
  });

  it('says an installation whose agent-manager lacks the capability does not support network policies, never that it has none', async () => {
    mockScope = 'fennel';
    mockState = state({
      rows: [],
      supportedInstallations: [],
      unsupportedInstallations: ['fennel'],
    });
    await renderPanel();

    expect(
      screen.getByText('Network policies are not available here'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'agent-manager on fennel does not support network policies.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('No network policies')).not.toBeInTheDocument();
  });

  it('says beside the rows which installation does not support them', async () => {
    mockScope = 'all';
    mockState = state({ unsupportedInstallations: ['fennel'] });
    await renderPanel();

    expect(
      screen.getByText(
        'agent-manager on fennel does not support network policies',
      ),
    ).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(4);
  });

  it('says it could not read the policies at all, with Check again', async () => {
    mockState = state({
      rows: [],
      supportedInstallations: [],
      installationFailures: [
        {
          installation: 'meadow',
          message: 'agent-manager did not answer.',
          what: 'installation',
        },
      ],
    });
    await renderPanel();

    expect(
      screen.getByText('Could not read the network policies'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Check again' }),
    ).toBeInTheDocument();
  });

  it('says there are none only once every read answered', async () => {
    mockState = state({ rows: [] });
    await renderPanel();
    expect(screen.getByText('No network policies')).toBeInTheDocument();
  });

  it('is loading until a read answers', async () => {
    mockState = state({ rows: [], isLoading: true });
    await renderPanel();
    expect(
      await screen.findByLabelText('Reading your network policies…'),
    ).toBeInTheDocument();
    expect(screen.queryByText('No network policies')).not.toBeInTheDocument();
  });
  it('says what failed and where nothing is served when no installation could be read', async () => {
    mockScope = 'all';
    mockState = state({
      rows: [],
      supportedInstallations: [],
      unsupportedInstallations: ['fennel'],
      installationFailures: [
        {
          installation: 'meadow',
          message: 'agent-manager did not answer.',
          what: 'installation',
        },
      ],
    });
    await renderPanel();

    expect(
      screen.getByText('Could not read the network policies'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'agent-manager did not answer. agent-manager on fennel does not support network policies.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Check again' }),
    ).toBeInTheDocument();
  });

  it('says the environments could not be read, and reads them again', async () => {
    mockListingError = 'muster did not answer.';
    mockState = state({ rows: [], supportedInstallations: [] });
    await renderPanel();

    expect(
      screen.getByText('Could not read the network policies'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The environments could not be read: muster did not answer.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Network policies are not available here'),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(mockRefetchQueries).toHaveBeenCalled();
  });

  it('names the organizations as unread where the platform policies are listed', async () => {
    mockState = state({
      installationFailures: [
        {
          installation: 'meadow',
          message: 'list_organizations failed.',
          what: 'organizations',
        },
      ],
    });
    await renderPanel();

    expect(
      screen.getByText(
        'Could not read the network policies of your organizations on meadow',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Could not read the network policies on meadow'),
    ).not.toBeInTheDocument();
  });

  it('names a public namespace apart even where only it has policies', async () => {
    mockState = state({
      rows: state().rows.filter(item => item.source.owner !== 'agents-bramble'),
    });
    await renderPanel();

    expect(
      within(screen.getByRole('grid')).getByText('Bramble Heather · Public'),
    ).toBeInTheDocument();
  });

  it('closes Replace when the organization turns Erasing', async () => {
    await renderPanel();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Replace the credential of package-registry',
      }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    mockOrganizations = [
      { namespace: 'agents-bramble', deleting: true },
      { namespace: 'agents-juniper' },
    ];
    mockState = state();
    await act(async () => rerenderPanel());

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockMutate).not.toHaveBeenCalled();
  });
});
