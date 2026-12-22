import { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TestApiProvider } from '@backstage/test-utils';
import { musterApiRef } from '@giantswarm/backstage-plugin-muster-react';
import {
  connectorOwnerArguments,
  PLATFORM_OWNER,
  useConnectorOwnerChoices,
} from './useConnectorWriter';

/**
 * agent-manager's organizations, and connector-manager's rights for each
 * owner, as `createConnectors` names them by `organization/public`
 * (`platform` for the platform).
 */
function api(createConnectors: Record<string, boolean | undefined>) {
  return {
    callTool: async (tool: string, args: Record<string, unknown>) => {
      if (tool === 'x_agent-manager_list_organizations') {
        return {
          organizations: [
            {
              name: 'acme',
              displayName: 'Acme Corp',
              namespace: 'org-acme',
              publicNamespace: 'public-agents-acme',
            },
            { name: 'globex', namespace: 'org-globex' },
            { name: 'initech', namespace: 'org-initech' },
          ],
        };
      }
      if (tool === 'x_connector-manager_list_connectors') {
        const key =
          args.organization === undefined
            ? 'platform'
            : `${args.organization}/${args.public === true}`;
        return {
          connectors: [],
          permissions: { createConnectors: createConnectors[key] },
        };
      }
      throw new Error(`unexpected tool ${tool}`);
    },
  };
}

function render(musterApi: ReturnType<typeof api>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestApiProvider apis={[[musterApiRef, musterApi as never]]}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  return renderHook(() => useConnectorOwnerChoices('gazelle', true), {
    wrapper,
  });
}

describe('useConnectorOwnerChoices', () => {
  it('offers the platform, then each organization by its display name with the namespaces the person may add connectors to', async () => {
    const { result } = render(
      api({
        platform: true,
        'acme/false': true,
        'acme/true': false,
        // Not known: offered, the create is checked as the person.
        'globex/false': undefined,
        'initech/false': false,
      }),
    );

    await waitFor(() =>
      expect(result.current.choices).toEqual([
        PLATFORM_OWNER,
        {
          id: 'organization/acme',
          label: 'Acme Corp',
          name: 'acme',
          isOrganization: true,
          namespace: 'org-acme',
        },
        {
          id: 'organization/globex',
          label: 'globex',
          name: 'globex',
          isOrganization: true,
          namespace: 'org-globex',
        },
      ]),
    );
  });

  it('leaves the platform out where the person may not add connectors there', async () => {
    const { result } = render(api({ platform: false, 'acme/true': true }));

    await waitFor(() =>
      expect(result.current.choices.map(choice => choice.id)).toEqual([
        'organization/acme',
        'organization/globex',
        'organization/initech',
      ]),
    );
  });
});

describe('connectorOwnerArguments', () => {
  const acme = {
    id: 'organization/acme',
    label: 'Acme Corp',
    name: 'acme',
    isOrganization: true,
    namespace: 'org-acme',
    publicNamespace: 'public-agents-acme',
  };

  it('names an organization, with public for its public namespace, and nothing for the platform', () => {
    expect(connectorOwnerArguments(PLATFORM_OWNER, 'public')).toEqual({});
    expect(connectorOwnerArguments(acme, 'organization')).toEqual({
      organization: 'acme',
    });
    expect(connectorOwnerArguments(acme, 'public')).toEqual({
      organization: 'acme',
      public: true,
    });
  });
});
