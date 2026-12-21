import { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TestApiProvider } from '@backstage/test-utils';
import { musterApiRef } from '@giantswarm/backstage-plugin-muster-react';
import {
  PLATFORM_LOCATION_OPTION,
  useConnectorLocationOptions,
} from './useConnectorWriter';

/**
 * agent-manager's organizations, and connector-manager's rights at each
 * location, as `createConnectors` names them by `organization/public`.
 */
function api(createConnectors: Record<string, boolean | undefined>) {
  return {
    callTool: jest.fn(async (tool: string, args: Record<string, unknown>) => {
      if (tool === 'x_agent-manager_list_organizations') {
        return {
          organizations: [
            {
              name: 'acme',
              namespace: 'org-acme',
              publicNamespace: 'public-agents-acme',
            },
            { name: 'globex', namespace: 'org-globex' },
          ],
        };
      }
      if (tool === 'x_connector-manager_list_connectors') {
        const key = `${args.organization}/${args.public === true}`;
        return {
          connectors: [],
          permissions: { createConnectors: createConnectors[key] },
        };
      }
      throw new Error(`unexpected tool ${tool}`);
    }),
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
  return renderHook(() => useConnectorLocationOptions('gazelle', true), {
    wrapper,
  });
}

describe('useConnectorLocationOptions', () => {
  it('offers the platform first, then each organization the person may create connectors in', async () => {
    const { result } = render(
      api({
        'acme/false': true,
        'acme/true': false,
        // Not known: offered, the create is checked as the person.
        'globex/false': undefined,
      }),
    );

    await waitFor(() =>
      expect(result.current.options.map(option => option.id)).toEqual([
        PLATFORM_LOCATION_OPTION.id,
        'organization/acme',
        'organization/globex',
      ]),
    );
    expect(result.current.options[1]).toEqual({
      id: 'organization/acme',
      label: 'acme (members only)',
      location: { organization: 'acme' },
    });
  });
});
