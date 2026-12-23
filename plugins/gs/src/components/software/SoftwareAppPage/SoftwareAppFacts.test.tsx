import { screen, within } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import type { Entity } from '@backstage/catalog-model';
import { App } from '@giantswarm/backstage-plugin-kubernetes-react';
import type { MimirWorkload } from '../../hooks/useMimirWorkloads';
import { type SoftwareLinks, SoftwareLinksProvider } from '../SoftwareLinks';
import { viewOfResource, viewOfWorkload } from '../softwareAppView';
import { CurrentSoftwareAppProvider } from '../useCurrentSoftwareApp';
import { SoftwareAppFacts } from './SoftwareAppFacts';

const catalogRead: {
  catalogEntitiesMap: Record<string, Entity>;
  error: Error | undefined;
} = { catalogEntitiesMap: {}, error: undefined };

jest.mock('../../hooks', () => ({
  ...jest.requireActual('../../hooks'),
  useCatalogEntitiesForDeployments: () => ({
    catalogEntities: Object.values(catalogRead.catalogEntitiesMap),
    catalogEntitiesMap: catalogRead.catalogEntitiesMap,
    isLoading: false,
    isReading: false,
    error: catalogRead.error,
  }),
  // The chart's name is the App's spec.name, as the catalog matches it.
  useCatalogEntityForDeployment: (resource: App) => ({
    catalogEntity:
      catalogRead.catalogEntitiesMap[resource.getSpec()?.name ?? ''],
    isLoading: false,
    errorMessage: undefined,
  }),
  useDeploymentDetailsTemplateData: () => ({}),
}));

// No tools configured: the facts alone.
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useSignedInConfig: () => ({ config: undefined }),
}));

const LINKS: SoftwareLinks = {
  software: '/software',
  apps: '/software/apps',
  app: () => '/software/apps/x',
  catalog: '/software/catalog',
  entity: ({ kind, namespace, name }) =>
    `/software/catalog/${kind.toLocaleLowerCase('en-US')}/${namespace}/${name}`,
};

const component = (name: string, title?: string): Entity => ({
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Component',
  metadata: { name, namespace: 'default', ...(title ? { title } : {}) },
  spec: { type: 'service', owner: 'group:default/team-a' },
});

const kyvernoApp = new App(
  {
    apiVersion: 'application.giantswarm.io/v1alpha1',
    kind: 'App',
    metadata: { name: 'kyverno', namespace: 'giantswarm' },
    spec: {
      name: 'kyverno',
      namespace: 'kyverno',
      version: '3.2.0',
      catalog: 'giantswarm',
      kubeConfig: { inCluster: true },
    },
  } as any,
  'meadow',
);

const checkout: MimirWorkload = {
  installationName: 'meadow',
  kind: 'deployment',
  name: 'checkout',
  namespace: 'shop',
  clusterName: 'thyme-juniper',
  desiredReplicas: 2,
  readyReplicas: 2,
  createdTimestamp: undefined,
  kubeLabels: {},
  rawMetrics: [],
};

describe('SoftwareAppFacts', () => {
  beforeEach(() => {
    catalogRead.catalogEntitiesMap = {};
    catalogRead.error = undefined;
  });

  it("links an App's component to its page in the Software section, by its title", async () => {
    catalogRead.catalogEntitiesMap = {
      kyverno: component('kyverno', 'Kyverno'),
    };
    await renderInTestApp(
      <SoftwareLinksProvider links={LINKS}>
        <CurrentSoftwareAppProvider
          value={{
            address: {
              installationName: 'meadow',
              kind: 'app',
              namespace: 'giantswarm',
              name: 'kyverno',
            },
            view: viewOfResource(kyvernoApp),
          }}
        >
          <SoftwareAppFacts />
        </CurrentSoftwareAppProvider>
      </SoftwareLinksProvider>,
    );
    expect(screen.getByRole('link', { name: 'Kyverno' })).toHaveAttribute(
      'href',
      '/software/catalog/component/default/kyverno',
    );
  });

  it("links a workload's component to its page in the Software section, by its name", async () => {
    catalogRead.catalogEntitiesMap = { checkout: component('checkout') };
    await renderInTestApp(
      <SoftwareLinksProvider links={LINKS}>
        <CurrentSoftwareAppProvider
          value={{
            address: {
              installationName: 'meadow',
              kind: 'deployment',
              cluster: 'thyme-juniper',
              namespace: 'shop',
              name: 'checkout',
            },
            view: viewOfWorkload(checkout),
          }}
        >
          <SoftwareAppFacts />
        </CurrentSoftwareAppProvider>
      </SoftwareLinksProvider>,
    );
    expect(screen.getByRole('link', { name: 'checkout' })).toHaveAttribute(
      'href',
      '/software/catalog/component/default/checkout',
    );
  });

  it('says the catalog could not be read, with the reason to copy, and a dash for the component', async () => {
    catalogRead.error = new Error('The catalog answered 500');
    await renderInTestApp(
      <CurrentSoftwareAppProvider
        value={{
          address: {
            installationName: 'meadow',
            kind: 'deployment',
            cluster: 'thyme-juniper',
            namespace: 'shop',
            name: 'checkout',
          },
          view: viewOfWorkload(checkout),
        }}
      >
        <SoftwareAppFacts />
      </CurrentSoftwareAppProvider>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Could not read the software catalog');
    expect(alert).toHaveTextContent('The catalog answered 500');
    expect(
      within(alert).getByRole('button', { name: 'Copy error' }),
    ).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('marks the management cluster with its icon, not in words', async () => {
    await renderInTestApp(
      <CurrentSoftwareAppProvider
        value={{
          address: {
            installationName: 'meadow',
            kind: 'deployment',
            cluster: 'meadow',
            namespace: 'kyverno',
            name: 'kyverno',
          },
          view: viewOfWorkload({
            ...checkout,
            clusterName: 'meadow',
            namespace: 'kyverno',
            name: 'kyverno',
          }),
        }}
      >
        <SoftwareAppFacts />
      </CurrentSoftwareAppProvider>,
    );
    expect(screen.queryByText(/\(management\)/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Management cluster' }),
    ).toBeInTheDocument();
  });
});
