import { type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import type { AgentManagerEgressPolicy } from '../lib/agentManager';
import type { OrganizationListing } from '../lib/organizations';
import { useNetworkPolicies } from './useNetworkPolicies';

type Info = {
  capabilities?: Record<string, boolean>;
  namespaces?: { default?: string };
};

let mockInfos: Record<string, Info | Error>;
let mockListings: Record<string, OrganizationListing | undefined>;
let mockListingFailures: Record<string, string>;
let mockPolicies: Record<string, AgentManagerEgressPolicy[] | Error>;
const mockRecheck = jest.fn();
const mockListEgressPolicies = jest.fn();

jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterPluginApi: () => ({}),
}));

jest.mock('./useAgentManager', () => ({
  agentManagerInfoQuery: (_: unknown, installation: string) => ({
    queryKey: ['info', installation],
    queryFn: async () => {
      const info = mockInfos[installation];
      if (info instanceof Error) {
        throw info;
      }
      return info;
    },
    retry: false,
  }),
  useAgentManagerClients: () => (installation: string) => ({
    listEgressPolicies: (namespace: string) =>
      mockListEgressPolicies(installation, namespace),
  }),
}));

jest.mock('../components/OrganizationDirectoryProvider', () => ({
  useOrganizationDirectory: () => ({
    organizationsOf: (installation: string) => mockListings[installation],
    failureOf: (installation: string) => mockListingFailures[installation],
    isLoadingOf: () => false,
    recheck: mockRecheck,
  }),
}));

const EGRESS = { egressPolicies: true };

function policy(
  name: string,
  namespace: string,
  header?: string,
): AgentManagerEgressPolicy {
  return {
    name,
    namespace,
    destinations: [
      {
        origin: `https://${name}.example.com:443`,
        ...(header && {
          credentialHeader: header,
          credentialSecret: `tenant-credential-${name}`,
          credentialKey: 'token',
        }),
      },
    ],
  };
}

function listing(
  ...organizations: { name: string; displayName?: string; public?: boolean }[]
): OrganizationListing {
  return {
    organizations: organizations.map(organization => ({
      name: organization.name,
      displayName: organization.displayName,
      namespace: `agents-${organization.name}`,
      ...(organization.public && {
        publicNamespace: `public-agents-${organization.name}`,
      }),
      permissions: { listAgents: true, updateOrganization: false },
    })),
  } as OrganizationListing;
}

function render(installations: string[], membersOnly = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useNetworkPolicies(installations, { membersOnly }), {
    wrapper,
  });
}

describe('useNetworkPolicies', () => {
  beforeEach(() => {
    mockInfos = {
      meadow: { capabilities: EGRESS, namespaces: { default: 'kagent' } },
    };
    mockListings = {
      meadow: listing(
        { name: 'bramble', displayName: 'Bramble Heather', public: true },
        { name: 'juniper', displayName: 'Juniper Sage' },
      ),
    };
    mockListingFailures = {};
    mockPolicies = {
      'meadow/kagent': [policy('models', 'kagent')],
      'meadow/agents-bramble': [
        policy('registry', 'agents-bramble', 'Authorization'),
      ],
      'meadow/public-agents-bramble': [
        policy('handbook', 'public-agents-bramble'),
      ],
      'meadow/agents-juniper': [policy('docs', 'agents-juniper')],
    };
    mockRecheck.mockReset();
    mockListEgressPolicies.mockReset();
    mockListEgressPolicies.mockImplementation(
      async (installation: string, namespace: string) => {
        const answer = mockPolicies[`${installation}/${namespace}`];
        if (answer instanceof Error) {
          throw answer;
        }
        return answer ?? [];
      },
    );
  });

  it('reads the platform namespace and each organization namespace, own and public, once each', async () => {
    const { result } = render(['meadow']);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(mockListEgressPolicies.mock.calls.sort()).toEqual([
      ['meadow', 'agents-bramble'],
      ['meadow', 'agents-juniper'],
      ['meadow', 'kagent'],
      ['meadow', 'public-agents-bramble'],
    ]);
    expect(
      result.current.rows.map(row => [
        row.name,
        row.source.kind,
        row.source.ownerName,
        row.source.owner,
      ]),
    ).toEqual([
      ['handbook', 'public', 'Bramble Heather', 'public-agents-bramble'],
      ['registry', 'organization', 'Bramble Heather', 'agents-bramble'],
      ['docs', 'organization', 'Juniper Sage', 'agents-juniper'],
      ['models', 'platform', 'Platform', '-'],
    ]);
    expect(
      result.current.rows.find(row => row.name === 'registry')?.source
        .organization,
    ).toEqual({ namespace: 'agents-bramble', organization: 'bramble' });
    expect(
      result.current.rows.find(row => row.name === 'handbook')?.source
        .organization,
    ).toEqual({
      namespace: 'public-agents-bramble',
      organization: 'bramble',
      public: true,
    });
    expect(result.current.failures).toEqual([]);
    expect(result.current.supportedInstallations).toEqual(['meadow']);
  });

  it('skips the namespaces of an organization the caller only manages in member scope', async () => {
    const meadow = mockListings.meadow!;
    meadow.organizations[0].permissions = {
      manage: true,
      member: false,
    };
    const { result } = render(['meadow'], true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(mockListEgressPolicies.mock.calls.sort()).toEqual([
      ['meadow', 'agents-juniper'],
      ['meadow', 'kagent'],
    ]);
    expect(result.current.rows.map(row => row.name)).toEqual([
      'docs',
      'models',
    ]);
  });

  it('lists the rest and names an organization whose read failed', async () => {
    mockPolicies['meadow/agents-juniper'] = new Error('the server is busy');
    const { result } = render(['meadow']);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.rows.map(row => row.name)).toEqual([
      'handbook',
      'registry',
      'models',
    ]);
    expect(
      result.current.failures.map(failure => [
        failure.source.ownerName,
        failure.message,
      ]),
    ).toEqual([['Juniper Sage', 'the server is busy']]);

    mockPolicies['meadow/agents-juniper'] = [policy('docs', 'agents-juniper')];
    act(() => result.current.recheck());
    await waitFor(() => expect(result.current.failures).toEqual([]));
    expect(result.current.rows).toHaveLength(4);
  });

  it('reads nothing where agent-manager lacks the egressPolicies capability, and says so', async () => {
    mockInfos.fennel = { capabilities: {}, namespaces: { default: 'kagent' } };
    mockListings.fennel = listing({ name: 'moss' });
    const { result } = render(['meadow', 'fennel']);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.unsupportedInstallations).toEqual(['fennel']);
    expect(result.current.supportedInstallations).toEqual(['meadow']);
    expect(
      mockListEgressPolicies.mock.calls.filter(
        ([installation]) => installation === 'fennel',
      ),
    ).toEqual([]);
  });

  it('reports an installation whose agent-manager or organizations could not be read', async () => {
    mockInfos.fennel = new Error('agent-manager did not answer');
    mockInfos.tarragon = { capabilities: EGRESS };
    mockListingFailures.tarragon = 'Your organizations could not be read.';
    const { result } = render(['meadow', 'fennel', 'tarragon']);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.installationFailures).toEqual([
      {
        installation: 'fennel',
        message: 'agent-manager did not answer',
        what: 'installation',
      },
      // Without a platform namespace, nothing of tarragon was read.
      {
        installation: 'tarragon',
        message: 'Your organizations could not be read.',
        what: 'installation',
      },
    ]);
    expect(result.current.rows).toHaveLength(4);

    act(() => result.current.recheck());
    expect(mockRecheck).toHaveBeenCalledWith('tarragon');
  });

  it('says only the organizations failed where the platform policies were read', async () => {
    mockListings = {};
    mockListingFailures.meadow = 'Your organizations could not be read.';
    const { result } = render(['meadow']);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.installationFailures).toEqual([
      {
        installation: 'meadow',
        message: 'Your organizations could not be read.',
        what: 'organizations',
      },
    ]);
    expect(result.current.rows.map(row => row.name)).toEqual(['models']);
  });

  it('is empty with every read answered when no namespace has a policy', async () => {
    mockPolicies = {};
    const { result } = render(['meadow']);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.rows).toEqual([]);
    expect(result.current.failures).toEqual([]);
    expect(result.current.installationFailures).toEqual([]);
  });

  it('is loading until the reads answer', async () => {
    mockListEgressPolicies.mockImplementation(() => new Promise(() => {}));
    const { result } = render(['meadow']);
    await waitFor(() =>
      expect(mockListEgressPolicies).toHaveBeenCalledTimes(4),
    );
    expect(result.current.isLoading).toBe(true);
    expect(result.current.rows).toEqual([]);
  });
});
