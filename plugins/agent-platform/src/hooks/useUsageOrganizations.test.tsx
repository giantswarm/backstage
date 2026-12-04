import { renderHook } from '@testing-library/react';
import type { AgentRow } from '../components/AgentsDataProvider';
import type { OrganizationListing } from '../lib/organizations';
import { useUsageOrganizations } from './useUsageOrganizations';

type MimirAnswer = {
  data: { result: { metric: Record<string, string> }[] };
};

const mimirState: {
  data: MimirAnswer | undefined;
  /**
   * The answer to the cluster's namespaces, where a case gives one; the
   * gateway's answer otherwise, which names no `namespace`.
   */
  present?: MimirAnswer;
  isLoading: boolean;
  /** Whether `data` is the previous key's answer, held while the new key fetches. */
  isPlaceholderData: boolean;
  lastOptions: Record<string, unknown> | undefined;
} = {
  data: undefined,
  isLoading: false,
  isPlaceholderData: false,
  lastOptions: undefined,
};

// Only the query hook is stubbed: the query builder reads the metric
// constants from the same package.
jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs'),
  useMimirQuery: (options: Record<string, unknown>) => {
    if (String(options.query).includes('kube_namespace_created')) {
      return {
        data: mimirState.present ?? mimirState.data,
        isLoading: mimirState.isLoading,
        isPlaceholderData: false,
      };
    }
    mimirState.lastOptions = options;
    return {
      data: mimirState.data,
      isLoading: mimirState.isLoading,
      isPlaceholderData: mimirState.isPlaceholderData,
    };
  },
}));

const agentsState: { rows: AgentRow[]; isLoading: boolean } = {
  rows: [],
  isLoading: false,
};

/** The installation's `list_organizations` answer; none by default. */
const organizationsState: {
  listing: OrganizationListing | undefined;
  isLoading: boolean;
} = { listing: undefined, isLoading: false };

// The hook renders outside the plugin's providers: the platform's namespace
// the installation's get_info names is given, and its organizations.
jest.mock('../components/OrganizationDirectoryProvider', () => {
  const actual = jest.requireActual(
    '../components/OrganizationDirectoryProvider',
  );
  const { withTestPlatformNamespace } = jest.requireActual(
    '../lib/__fixtures__/organizations',
  );
  return {
    ...actual,
    useOrganizationDirectory: () => ({
      ...withTestPlatformNamespace(actual.useOrganizationDirectory()),
      organizationsOf: () => organizationsState.listing,
      isLoadingOf: () => organizationsState.isLoading,
    }),
  };
});
jest.mock('../components/AgentsDataProvider', () => ({
  useAgents: () => agentsState,
}));

function seen(...namespaces: string[]) {
  return {
    data: {
      result: namespaces.map(namespace => ({
        metric: { agent_namespace: namespace },
      })),
    },
  };
}

/** kube-state-metrics' namespaces, one series each. */
function present(...namespaces: string[]): MimirAnswer {
  return {
    data: { result: namespaces.map(namespace => ({ metric: { namespace } })) },
  };
}

function agent(installation: string, namespace: string): AgentRow {
  return { installation, namespace } as AgentRow;
}

describe('useUsageOrganizations', () => {
  beforeEach(() => {
    mimirState.data = undefined;
    mimirState.present = undefined;
    mimirState.isLoading = false;
    mimirState.isPlaceholderData = false;
    mimirState.lastOptions = undefined;
    agentsState.rows = [];
    agentsState.isLoading = false;
    organizationsState.listing = undefined;
    organizationsState.isLoading = false;
  });

  it('offers a list held across the clock, not one held from another installation', () => {
    mimirState.data = seen('org-alpha');
    const { result, rerender } = renderHook(
      ({ installation }: { installation: string }) =>
        useUsageOrganizations(installation, { kind: 'days', days: 30 }),
      { initialProps: { installation: 'gazelle' } },
    );
    expect(result.current.namespaces).toEqual(['org-alpha']);

    // A month's query re-keys with the clock: the list stays.
    mimirState.isPlaceholderData = true;
    rerender({ installation: 'gazelle' });
    expect(result.current.namespaces).toEqual(['org-alpha']);
    expect(result.current.isLoading).toBe(false);

    // Another installation: gazelle's list is not its, and an organization
    // picked from it might not exist there.
    rerender({ installation: 'graveler' });
    expect(result.current.namespaces).toEqual([]);
    expect(result.current.isLoading).toBe(true);

    mimirState.isPlaceholderData = false;
    mimirState.data = seen('org-beta');
    rerender({ installation: 'graveler' });
    expect(result.current.namespaces).toEqual(['org-beta']);
    expect(result.current.isLoading).toBe(false);
  });

  it('offers a removed organization’s namespace after the current ones, marked as removed', () => {
    mimirState.data = seen(
      'agents-gone-x1',
      'org-alpha',
      'team-x',
      'agents-running',
    );
    // The cluster no longer has agents-gone-x1; nor agents-running, where the
    // roster still runs an agent, so it is current.
    mimirState.present = present('kagent', 'org-alpha', 'team-x');
    agentsState.rows = [agent('gazelle', 'agents-running')];

    const { result } = renderHook(() =>
      useUsageOrganizations('gazelle', { kind: 'days', days: 30 }),
    );

    // The current ones by the name the select shows (`org-alpha` reads as
    // `alpha`), then the removed one.
    expect(result.current.namespaces).toEqual([
      'agents-running',
      'org-alpha',
      'team-x',
      'agents-gone-x1',
    ]);
    expect([...result.current.removed]).toEqual(['agents-gone-x1']);
  });

  it('joins the namespaces the gateway saw with the roster’s, platform first, then organizations by name, then other namespaces', () => {
    mimirState.data = seen('org-zulu', 'team-x', 'org-marian');
    agentsState.rows = [
      agent('gazelle', 'kagent'),
      agent('gazelle', 'org-alpha'),
      agent('other', 'org-elsewhere'),
    ];

    const { result } = renderHook(() =>
      useUsageOrganizations('gazelle', { kind: 'days', days: 30 }),
    );

    expect(result.current.namespaces).toEqual([
      'kagent',
      'org-alpha',
      'org-marian',
      // By the name the select shows: `org-zulu` reads as `zulu`.
      'team-x',
      'org-zulu',
    ]);
  });

  it('offers an organization once for its two lines, and a namespace only named like a public one as it is', () => {
    const permissions = { manage: false, member: true };
    organizationsState.listing = {
      organizations: [
        {
          name: 'acme',
          namespace: 'org-acme',
          publicNamespace: 'public-agents-acme',
          permissions,
        },
        { name: 'beta', namespace: 'org-beta', permissions },
      ],
    };
    // Only the public line spent; beta's look-alike no listing names.
    mimirState.data = seen('public-agents-acme', 'public-agents-beta');
    agentsState.rows = [agent('gazelle', 'public-agents-acme')];
    // While the organizations are read, no option is offered that would
    // then fold into its organization.
    organizationsState.isLoading = true;

    const { result, rerender } = renderHook(() =>
      useUsageOrganizations('gazelle', { kind: 'days', days: 30 }),
    );
    expect(result.current.namespaces).toEqual([]);
    expect(result.current.isLoading).toBe(true);

    organizationsState.isLoading = false;
    rerender();
    expect(result.current.namespaces).toEqual([
      'org-acme',
      'public-agents-beta',
    ]);
  });

  it('leaves unattributed traffic out: it has no namespace to narrow to', () => {
    mimirState.data = seen('unknown', '', 'org-alpha');

    const { result } = renderHook(() =>
      useUsageOrganizations('gazelle', { kind: 'days', days: 30 }),
    );

    expect(result.current.namespaces).toEqual(['org-alpha']);
  });

  it('asks the gateway for the window, never narrowed to an organization', () => {
    renderHook(() =>
      useUsageOrganizations('gazelle', { kind: 'days', days: 7 }),
    );

    expect(mimirState.lastOptions).toMatchObject({
      installationName: 'gazelle',
      enabled: true,
    });
    expect(String(mimirState.lastOptions?.query)).toContain('[7d]');
    expect(String(mimirState.lastOptions?.query)).not.toContain(
      'agent_namespace=',
    );
  });

  it('starts no query and offers nothing without an installation', () => {
    agentsState.rows = [agent('gazelle', 'org-alpha')];

    const { result } = renderHook(() =>
      useUsageOrganizations(undefined, { kind: 'days', days: 30 }),
    );

    expect(mimirState.lastOptions).toMatchObject({ enabled: false });
    // Without an installation the roster is every installation's, and none
    // of it is this page's.
    expect(result.current.namespaces).toEqual([]);
    expect(result.current.isLoading).toBe(false);
  });
});
