import type { ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { screen } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { softwareRouteRef } from '../routes';
import { SoftwarePage } from './SoftwarePage';

jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  useSoftwareAppsCount: () => 3,
  SoftwareAppsProvider: ({ children }: { children: ReactNode }) => (
    <div data-testid="apps-provider">{children}</div>
  ),
  SoftwareAppsPanel: () => <div data-testid="apps-panel" />,
}));

jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useMainSessionEnd: () => undefined,
}));

function Location() {
  const { pathname, search } = useLocation();
  return <div data-testid="location">{`${pathname}${search}`}</div>;
}

function renderAt(path: string) {
  return renderInTestApp(
    <>
      <Routes>
        <Route path="/software/*" element={<SoftwarePage />} />
      </Routes>
      <Location />
    </>,
    {
      initialRouteEntries: [path],
      mountedRoutes: { '/software': softwareRouteRef },
    },
  );
}

describe('SoftwarePage', () => {
  it('opens the Apps tab at /software, keeping the query', async () => {
    await renderAt('/software?fixtures=base');

    expect(await screen.findByTestId('apps-panel')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/software/apps?fixtures=base',
    );
  });

  it('shows the Apps tab, selected, with its count, under the provider', async () => {
    await renderAt('/software/apps');

    expect(screen.getByRole('heading', { name: 'Software' })).toBeVisible();
    const tab = screen.getByRole('tab', { name: /Apps/ });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(tab).toHaveTextContent('3');
    expect(screen.getByTestId('apps-provider')).toContainElement(
      screen.getByTestId('apps-panel'),
    );
  });

  it('sends an unknown address to the Apps tab', async () => {
    await renderAt('/software/nothing/here');

    expect(await screen.findByTestId('apps-panel')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/software/apps');
  });
});
