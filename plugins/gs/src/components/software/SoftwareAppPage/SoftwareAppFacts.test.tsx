import { screen, within } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import type { MimirWorkload } from '../../hooks/useMimirWorkloads';
import { viewOfWorkload } from '../softwareAppView';
import { CurrentSoftwareAppProvider } from '../useCurrentSoftwareApp';
import { SoftwareAppFacts } from './SoftwareAppFacts';

jest.mock('../../hooks', () => ({
  ...jest.requireActual('../../hooks'),
  useCatalogEntitiesForDeployments: () => ({
    catalogEntities: [],
    catalogEntitiesMap: {},
    isLoading: false,
    isReading: false,
    error: new Error('The catalog answered 500'),
  }),
}));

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
  it('says the catalog could not be read, with the reason to copy, and a dash for the component', async () => {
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
