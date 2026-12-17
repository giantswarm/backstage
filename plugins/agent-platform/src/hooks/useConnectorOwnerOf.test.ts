import { renderHook } from '@testing-library/react';
import { PLATFORM_OWNER_KEY } from '@giantswarm/backstage-plugin-gs-common';
import { useConnectorOwnerOf } from './useConnectorOwnerOf';

let mockLoading = false;
jest.mock('../components/OrganizationDirectoryProvider', () => {
  const directory = new Map([
    [
      'agents-payments-x7k2q',
      {
        namespace: 'agents-payments-x7k2q',
        organization: 'payments',
        displayName: 'Payments',
      },
    ],
  ]);
  return {
    useOrganizationDirectory: () => ({
      directory,
      platformNamespaceOf: () => 'agents',
      publicOwnerOf: (_: string, namespace: string) =>
        namespace === 'public-payments'
          ? { organization: 'payments', displayName: 'Payments' }
          : undefined,
      isLoadingOf: () => mockLoading,
    }),
  };
});

describe('useConnectorOwnerOf', () => {
  beforeEach(() => {
    mockLoading = false;
  });

  it('names an organization, its public namespace, and another namespace', () => {
    const { result } = renderHook(() => useConnectorOwnerOf());
    expect(result.current('gazelle', 'agents-payments-x7k2q')).toBe('Payments');
    expect(result.current('gazelle', 'public-payments')).toBe(
      'Payments · Public',
    );
    expect(result.current('gazelle', 'team-x')).toBe('team-x');
  });

  it("names the platform's namespace by muster's platform key, so the list offers it once", () => {
    const { result } = renderHook(() => useConnectorOwnerOf());
    expect(result.current('gazelle', 'agents')).toBe(PLATFORM_OWNER_KEY);
  });

  it('names nothing while the organizations are read', () => {
    mockLoading = true;
    const { result } = renderHook(() => useConnectorOwnerOf());
    expect(result.current('gazelle', 'team-x')).toBeUndefined();
  });
});
