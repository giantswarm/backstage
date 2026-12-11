import { renderHook } from '@testing-library/react';

import { useGithubInstallation } from './useReviewsClient';

const availability = {
  available: ['gazelle'],
  unreachable: [] as string[],
  sharedIdentity: [] as string[],
  isLoading: false,
  error: undefined,
  installationsError: undefined,
  registeredNameOf: () => 'github',
};

jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterInstallations: () => ({
    installations: [{ name: 'gazelle' }, { name: 'alba' }],
    isLoading: false,
  }),
  useMusterServerAvailability: () => availability,
}));

jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallationScope: () => ({ home: 'gazelle' }),
}));

describe('useGithubInstallation', () => {
  beforeEach(() => {
    availability.available = ['gazelle'];
    availability.isLoading = false;
  });

  it('keeps the installation it chose while a server list is read again', () => {
    const { result, rerender } = renderHook(() => useGithubInstallation());
    expect(result.current.installation).toBe('gazelle');

    // Another installation's muster answered 503: its list is polled again,
    // and is pending again while that read runs.
    availability.isLoading = true;
    availability.available = [];
    rerender();

    expect(result.current.isLoading).toBe(false);
    expect(result.current.installation).toBe('gazelle');
  });

  it('loads until the lists have answered once', () => {
    availability.isLoading = true;
    availability.available = [];
    const { result } = renderHook(() => useGithubInstallation());
    expect(result.current.isLoading).toBe(true);
  });
});
