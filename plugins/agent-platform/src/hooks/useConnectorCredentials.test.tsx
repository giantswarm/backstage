import { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';

import {
  CONNECTOR_CREDENTIALS_QUERY_KEY,
  useConnectorCredentials,
} from './useConnectorCredentials';

const mockCallTool = jest.fn();

jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterPluginApi: () => ({ callTool: mockCallTool }),
}));

jest.mock('../components/OrganizationDirectoryProvider', () => ({
  useOrganizationDirectory: () => ({
    organizationsOf: () => ({
      organizations: [
        {
          name: 'payments',
          namespace: 'agents-payments',
          permissions: { member: true },
        },
      ],
    }),
  }),
}));

const CONNECTOR = { name: 'jira', namespace: 'agents-payments' };

function render() {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useConnectorCredentials(['gazelle']), {
    wrapper,
  });
  return { ...view, queryClient };
}

describe('useConnectorCredentials', () => {
  beforeEach(() => {
    mockCallTool.mockReset();
  });

  it('keeps the rows of a source whose reload fails, and reports the error', async () => {
    mockCallTool.mockResolvedValueOnce({ connectors: [CONNECTOR] });
    const { result, queryClient } = render();
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.hasError).toBe(false);

    mockCallTool.mockRejectedValueOnce(new Error('unauthorized'));
    await act(() =>
      queryClient.invalidateQueries({
        queryKey: CONNECTOR_CREDENTIALS_QUERY_KEY,
      }),
    );

    await waitFor(() => expect(result.current.hasError).toBe(true));
    expect(result.current.hasStaleRows).toBe(true);
    expect(result.current.rows).toEqual([
      { ...CONNECTOR, installation: 'gazelle' },
    ]);
  });

  it('shows no rows for a source whose first load fails', async () => {
    mockCallTool.mockRejectedValueOnce(new Error('unauthorized'));
    const { result } = render();
    await waitFor(() => expect(result.current.hasError).toBe(true));
    expect(result.current.hasStaleRows).toBe(false);
    expect(result.current.rows).toEqual([]);
  });
});
