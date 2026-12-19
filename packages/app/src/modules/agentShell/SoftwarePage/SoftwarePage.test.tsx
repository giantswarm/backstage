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
  SoftwareCatalogPanel: () => <div data-testid="catalog-panel" />,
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

  it('shows the Catalog tab after Apps, without a count, keeping its query', async () => {
    await renderAt('/software/catalog?kind=api&q=orders');

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toHaveTextContent(/^Apps/);
    expect(tabs[1]).toHaveTextContent(/^Catalog$/);
    const tab = screen.getByRole('tab', { name: 'Catalog' });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(tab).not.toHaveTextContent(/\d/);
    expect(screen.getByTestId('apps-provider')).toContainElement(
      screen.getByTestId('catalog-panel'),
    );
    expect(screen.queryByTestId('apps-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/software/catalog?kind=api&q=orders',
    );
  });

  it('sends an unknown address to the Apps tab', async () => {
    await renderAt('/software/nothing/here');

    expect(await screen.findByTestId('apps-panel')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/software/apps');
  });
});
