import { render, screen } from '@testing-library/react';

import { useModelBackendControls } from './useModelBackendControls';

let mockSource: string;

jest.mock('@backstage/frontend-plugin-api', () => ({
  ...jest.requireActual('@backstage/frontend-plugin-api'),
  useApi: () => ({ post: jest.fn() }),
  useRouteRef: () => undefined,
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallations: () => ({ installations: [{ name: 'gazelle' }] }),
  useInstallationScope: () => ({ scope: 'gazelle' }),
}));
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterPluginApi: () => ({}),
}));
jest.mock('../../hooks/useHostingFlow', () => ({
  useOpenHostingFlow: () => jest.fn(),
}));
jest.mock('../../hooks/useReachableInstallations', () => ({
  useReachableInstallations: () => ({ installations: ['gazelle'] }),
}));
jest.mock('../../hooks/useModelManagerInstallations', () => ({
  useModelManagerInstallations: () => ({
    installations: ['gazelle'],
    isLoading: false,
  }),
}));
jest.mock('../../hooks/useModelManagerBackends', () => ({
  ...jest.requireActual('../../hooks/useModelManagerBackends'),
  useRegisteredBackends: () => ({
    backends: [],
    find: () => ({ kind: 'kserve', source: mockSource }),
    isLoading: false,
  }),
}));

function GroupActions() {
  const { renderGroupActions } = useModelBackendControls();
  return (
    <>
      {renderGroupActions({
        installation: 'gazelle',
        backend: 'kserve',
        rows: [],
      })}
    </>
  );
}

describe('useModelBackendControls', () => {
  it.each([
    ['person', 'Registered from the portal', true],
    ['cluster-manager', 'Registered by cluster-manager', false],
    ['static', "Configured by the chart's values", false],
  ])(
    'for the source %s shows "%s", with Remove backend: %s',
    (source, label, removable) => {
      mockSource = source;
      render(<GroupActions />);
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(
        screen.queryAllByRole('button', { name: 'Remove backend' }),
      ).toHaveLength(removable ? 1 : 0);
    },
  );
});
