import type { ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { screen } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { softwareRouteRef } from '../routes';
import { SoftwarePage } from './SoftwarePage';

jest.mock('@giantswarm/backstage-plugin-gs', () => {
  const { createContext, useContext } = jest.requireActual('react');
  const Links = createContext(undefined);
  return {
    useSoftwareAppsCount: () => 3,
    SoftwareAppsProvider: ({ children }: { children: ReactNode }) => (
      <div data-testid="apps-provider">{children}</div>
    ),
    SoftwareAppsPanel: () => <div data-testid="apps-panel" />,
    SoftwareCatalogPanel: () => <div data-testid="catalog-panel" />,
    SoftwareLinksProvider: ({
      links,
      children,
    }: {
      links: unknown;
      children: ReactNode;
    }) => <Links.Provider value={links}>{children}</Links.Provider>,
    // The app's page, showing the links the page gave it.
    SoftwareAppRoute: () => {
      const links = useContext(Links);
      return (
        <div data-testid="app-page">
          <a href={links.apps}>apps</a>
          <a
            href={links.app({
              installationName: 'meadow',
              kind: 'app',
              namespace: 'giantswarm',
              name: 'kyverno',
            })}
          >
            app
          </a>
          <a
            href={links.app({
              installationName: 'meadow',
              kind: 'deployment',
              cluster: 'thyme-juniper',
              namespace: 'payments',
              name: 'payments-api',
            })}
          >
            workload
          </a>
          <span data-testid="cluster-link">
            {links.cluster ? 'cluster' : 'no cluster'}
          </span>
        </div>
      );
    },
  };
});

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

  it('opens an app’s page below the list, with the section’s links', async () => {
    await renderAt('/software/apps/meadow/app/giantswarm/kyverno');

    expect(screen.getByTestId('apps-provider')).toContainElement(
      screen.getByTestId('app-page'),
    );
    expect(screen.getByRole('link', { name: 'apps' })).toHaveAttribute(
      'href',
      '/software/apps',
    );
    expect(screen.getByRole('link', { name: 'app' })).toHaveAttribute(
      'href',
      '/software/apps/meadow/app/giantswarm/kyverno',
    );
    expect(screen.getByRole('link', { name: 'workload' })).toHaveAttribute(
      'href',
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api',
    );
    // Without the Platform section, a cluster has no page to link to.
    expect(screen.getByTestId('cluster-link')).toHaveTextContent('no cluster');
  });

  it('sends an address too short for an app to the Apps tab', async () => {
    await renderAt('/software/apps/meadow');

    expect(await screen.findByTestId('apps-panel')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/software/apps');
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
