import { PropsWithChildren } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { musterPublicAgentsQueryKey } from '../lib/queryKeys';
import { useMusterServers } from './useMusterServers';

const mockFetchResourceList = jest.fn();
const mockUseResources = jest.fn();
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  fetchResourceList: (...args: unknown[]) => mockFetchResourceList(...args),
  useResources: (...args: unknown[]) => mockUseResources(...args),
}));

// The public namespaces `list_agents` with `public: true` names, as the
// organization directory read them; their names say nothing of their
// organization.
const PUBLIC_LISTING = {
  agents: [],
  publicNamespaces: [
    'shared-zz9',
    'shared-empty',
    'shared-refused',
    'shared-broken',
  ].map(namespace => ({ namespace, organization: `org-of-${namespace}` })),
};

function named(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

function mcpServerJson(namespace: string, name: string) {
  return {
    apiVersion: 'muster.giantswarm.io/v1alpha1',
    kind: 'MCPServer',
    metadata: { name, namespace },
    spec: { type: 'streamable-http' },
    status: { state: 'Connected' },
  };
}

function renderServers() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(
    musterPublicAgentsQueryKey('gazelle'),
    PUBLIC_LISTING,
  );
  const wrapper = ({ children }: PropsWithChildren) => (
    <TestApiProvider apis={[[kubernetesApiRef, {}]]}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  return renderHook(() => useMusterServers('gazelle'), { wrapper });
}

describe('useMusterServers in public namespaces', () => {
  beforeEach(() => {
    mockFetchResourceList.mockReset();
    mockUseResources.mockReset();
    mockFetchResourceList.mockImplementation(
      async ({ namespace }: { namespace: string }) => {
        switch (namespace) {
          case 'shared-zz9':
            return [mcpServerJson(namespace, 'handbook')];
          case 'shared-empty':
            return [];
          case 'shared-refused':
            throw named('ForbiddenError', 'mcpservers is forbidden');
          default:
            throw new Error('HTTP 500');
        }
      },
    );
  });

  it('lists the servers of each public namespace where the cluster-wide list is refused, leaving out an empty, refused or failed one without an error', async () => {
    // `agent-platform:platform-user` lets a person list MCPServers in a
    // public namespace, not across the installation.
    mockUseResources.mockReturnValue({
      resources: [],
      isLoading: false,
      errors: [
        {
          cluster: 'gazelle',
          error: named('ForbiddenError', 'mcpservers is forbidden'),
        },
      ],
    });

    const { result } = renderServers();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.servers.map(server => server.name)).toEqual([
      'shared-zz9/handbook',
    ]);
    expect(result.current.isUnavailable).toBe(false);
    expect(
      mockFetchResourceList.mock.calls.map(([options]) => options.namespace),
    ).toEqual([
      'shared-zz9',
      'shared-empty',
      'shared-refused',
      'shared-broken',
    ]);
  });

  it('reads no namespace on its own where the cluster-wide list answers', async () => {
    mockUseResources.mockReturnValue({
      resources: [],
      isLoading: false,
      errors: [],
    });

    const { result } = renderServers();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mockFetchResourceList).not.toHaveBeenCalled();
  });
});
