import { renderInTestApp } from '@backstage/frontend-test-utils';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DateTimeZoneProvider,
  formatLocalDateFull,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  mockContainerWidth,
  mockDesktopLayout,
  mockPhoneLayout,
  type MockedLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';

import type { ModelCacheRow } from '../../hooks/useGpuNodePools';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- GPU node pools and model hosting go through cluster-manager.
import type {
  CacheClaim,
  ManagedCluster,
} from '@giantswarm/backstage-plugin-cluster-manager';
import {
  CACHE_READ_ONLY_REASON,
  ModelCachePanel,
  NO_MODEL_CACHE,
  describeTotal,
  describeUse,
} from './ModelCachePanel';

const CLUSTER: ManagedCluster = {
  name: 'wc1',
  namespace: 'org-acme',
  organization: 'acme',
  releaseVersion: '31.0.0',
  ownCluster: false,
  gpuOperator: { status: 'absent' },
  serving: {
    status: 'present',
    provider: 'cluster-manager',
    readiness: {
      release: null,
      children: [],
      controllers: [],
      configs: null,
      backend: {},
      presets: null,
      modelsGateway: null,
      cache: { enabled: true, claim: 'hf-cache' },
    },
  },
  poolReleases: [],
  commitTarget: null,
};

const CREATED = '2026-09-18T20:31:04Z';

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-11-10T12:00:00Z'));
});

afterEach(() => jest.useRealTimers());

const CLAIM: CacheClaim = {
  namespace: 'model-serving',
  name: 'hf-cache',
  phase: 'Bound',
  volume: 'pvc-1',
  zone: 'eu-central-1b',
  capacity: '100Gi',
  capacityGiB: 100,
  storageClass: 'agent-platform-connectivity-hf-cache',
  tier: { type: 'gp3', iops: 3000, throughputMiBps: 500 },
  reclaimPolicy: 'Delete',
  created: CREATED,
  price: {
    monthlyUSD: 27.37,
    source: 'AWS EBS gp3 list price, EU (Frankfurt) (eu-central-1)',
    asOf: '2026-09-19',
  },
  mounted: true,
};

const row = (
  claim: CacheClaim,
  installation = 'inst-1',
  cluster = CLUSTER,
): ModelCacheRow => ({
  id: `${installation}/${cluster.name}/${claim.name}`,
  installation,
  cluster,
  claim,
});

describe('ModelCachePanel', () => {
  it('lists each claim with its size, price, when it was created and what uses it, and offers Remove cache where cluster-manager has the tool', async () => {
    const onRemove = jest.fn();
    await renderInTestApp(
      <DateTimeZoneProvider timeZone="local">
        <ModelCachePanel
          rows={[
            row(CLAIM),
            row(
              {
                ...CLAIM,
                name: 'hf-cache-eu-central-1a',
                zone: 'eu-central-1a',
                mounted: undefined,
                price: undefined,
                tier: undefined,
                tierNote:
                  'StorageClass old of claim model-serving/hf-cache-eu-central-1a cannot be read',
                priceNote:
                  "no price: the volume's tier is not known (its StorageClass could not be read)",
              },
              'inst-2',
            ),
          ]}
          isLoading={false}
          removable={['inst-1']}
          onRemove={onRemove}
        />
      </DateTimeZoneProvider>,
    );
    expect(
      screen.getByText(
        /Standing: \$27\.37\/month across 1 claim at list prices, 1 more without a price/,
      ),
    ).toBeInTheDocument();
    const rowOf = (installation: string) =>
      screen.getByText(installation).closest('tr') as HTMLElement;
    const mounted = rowOf('inst-1');
    expect(
      within(mounted).getByText('100 GiB gp3 at 500 MiB/s'),
    ).toBeInTheDocument();
    expect(within(mounted).getByText('$27.37/month')).toBeInTheDocument();
    expect(within(mounted).getByText('eu-central-1b')).toBeInTheDocument();
    const created = within(mounted).getByText('about 2 months ago');
    expect(created).toHaveAttribute('title', formatLocalDateFull(CREATED));
    expect(
      within(mounted).getByText(
        'Mounted by the serving slice — every pool of the cluster serves from it',
      ),
    ).toBeInTheDocument();
    const unpriced = rowOf('inst-2');
    expect(within(unpriced).getByText('no price')).toBeInTheDocument();
    expect(within(unpriced).getByText('100 GiB')).toBeInTheDocument();
    expect(within(unpriced).getByText('read-only')).toBeInTheDocument();
    expect(screen.getByTestId('cache-read-only')).toHaveTextContent(
      'inst-2: the environment’s cluster-manager does not offer remove_model_cache yet'.replace(
        '’',
        "'",
      ),
    );

    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.click(
      screen.getByRole('button', { name: 'Remove cache hf-cache on wc1' }),
    );
    expect(onRemove).toHaveBeenCalledWith(row(CLAIM));
  });

  it('leaves out the Installation column when asked to', async () => {
    await renderInTestApp(
      <ModelCachePanel
        rows={[row(CLAIM)]}
        isLoading={false}
        removable={['inst-1']}
        onRemove={jest.fn()}
        hideColumns={['installation']}
      />,
    );
    expect(
      screen.getByRole('columnheader', { name: 'Claim' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('columnheader', { name: 'Environment' }),
    ).not.toBeInTheDocument();
  });

  it('says nothing stands when there is no claim, without an empty table', async () => {
    await renderInTestApp(
      <ModelCachePanel
        rows={[]}
        isLoading={false}
        removable={[]}
        onRemove={jest.fn()}
      />,
    );
    expect(screen.getByText(NO_MODEL_CACHE)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cache-read-only')).not.toBeInTheDocument();
  });

  it('shows a loading indicator, not an empty table, while the claims are read', async () => {
    await renderInTestApp(
      <ModelCachePanel
        rows={[]}
        isLoading
        removable={[]}
        onRemove={jest.fn()}
      />,
    );
    expect(
      await screen.findByRole('progressbar', { name: 'Reading model caches…' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(NO_MODEL_CACHE)).not.toBeInTheDocument();
  });
});

describe('describeUse', () => {
  it('tells a mounted claim from one kept beside the slice’s and from one nothing mounts', () => {
    expect(describeUse(row(CLAIM))).toMatch(/^Mounted by the serving slice/);
    expect(describeUse(row({ ...CLAIM, mounted: undefined }))).toBe(
      'Kept — the serving slice mounts another claim',
    );
    const off: ManagedCluster = {
      ...CLUSTER,
      serving: { status: 'absent' },
    };
    expect(
      describeUse(row({ ...CLAIM, mounted: undefined }, 'inst-1', off)),
    ).toBe('Kept — nothing mounts it');
  });
});

describe('describeTotal', () => {
  it('sums the priced claims and counts the rest apart', () => {
    expect(describeTotal([])).toBeUndefined();
    expect(
      describeTotal([row({ ...CLAIM, price: undefined })]),
    ).toBeUndefined();
    expect(
      describeTotal([
        row(CLAIM),
        row({
          ...CLAIM,
          name: 'b',
          price: { ...CLAIM.price!, monthlyUSD: 65.45 },
        }),
        row({ ...CLAIM, name: 'c', price: undefined }),
      ]),
    ).toBe(
      '$92.82/month across 2 claims at list prices, 1 more without a price (its tier is not known)',
    );
  });
});

// T22 B16: nine columns clipped Remove cache, and the read-only reason lived
// only in `title=`.
describe('ModelCachePanel at phone width', () => {
  let layout: MockedLayout;
  afterEach(() => layout.restore());

  const ROWS = [row(CLAIM), row({ ...CLAIM, name: 'old-cache' }, 'inst-2')];

  it('names where a claim is under it in a card too narrow for every column, then stacks the rows', async () => {
    layout = mockDesktopLayout();
    const container = mockContainerWidth(1200);
    try {
      await renderInTestApp(
        <DateTimeZoneProvider timeZone="local">
          <ModelCachePanel
            rows={ROWS}
            isLoading={false}
            removable={['inst-1']}
            onRemove={jest.fn()}
          />
        </DateTimeZoneProvider>,
      );
      const headers = () =>
        screen
          .getAllByRole('columnheader')
          .map(cell => cell.textContent?.trim());
      expect(headers()).toContain('Environment');

      act(() => container.setWidth(1000));
      expect(headers()).not.toContain('Environment');
      expect(headers()).not.toContain('Cluster');
      expect(
        screen.getAllByText(
          `model-serving · ${CLUSTER.name} · ${CLUSTER.organization} · inst-1`,
        ),
      ).not.toHaveLength(0);

      expect(
        screen.getByRole('columnheader', { name: 'Claim' }),
      ).toHaveAttribute('aria-sort', 'ascending');

      act(() => container.setWidth(700));
      expect(screen.queryByRole('grid')).toBeNull();
    } finally {
      container.restore();
    }
  });

  it('lists each claim as a stacked row, Remove cache in its menu, a read-only one saying why', async () => {
    layout = mockPhoneLayout();
    const onRemove = jest.fn();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderInTestApp(
      <DateTimeZoneProvider timeZone="local">
        <ModelCachePanel
          rows={ROWS}
          isLoading={false}
          removable={['inst-1']}
          onRemove={onRemove}
        />
      </DateTimeZoneProvider>,
    );

    expect(screen.queryByRole('grid')).toBeNull();
    const items = within(
      screen.getByRole('list', { name: 'Model cache claims' }),
    ).getAllByRole('listitem');
    const [removable, readOnly] = items;
    expect(within(removable).getByText('hf-cache')).toBeVisible();
    expect(
      within(removable).getByText('100 GiB gp3 at 500 MiB/s'),
    ).toBeVisible();
    for (const fact of ['wc1', 'eu-central-1b', 'inst-1', '$27.37/month']) {
      expect(within(removable).getByText(fact)).toBeVisible();
    }
    expect(within(removable).getByText('about 2 months ago')).toHaveAttribute(
      'title',
      formatLocalDateFull(CREATED),
    );
    expect(
      within(removable).getByText(
        'Mounted by the serving slice — every pool of the cluster serves from it',
      ),
    ).toBeVisible();
    expect(within(removable).queryByText(/^Read-only/)).toBeNull();

    // The reason in words, and no menu with nothing to offer.
    expect(
      within(readOnly).getByText(`Read-only: ${CACHE_READ_ONLY_REASON}`),
    ).toBeVisible();
    expect(
      within(readOnly).queryByRole('button', { name: /more actions/i }),
    ).toBeNull();

    await user.click(
      within(removable).getByRole('button', {
        name: 'Actions for cache hf-cache on wc1',
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: 'Remove cache…' }),
    );
    expect(onRemove).toHaveBeenCalledWith(ROWS[0]);
  });

  it('keeps the table on a desktop', async () => {
    layout = mockDesktopLayout();
    await renderInTestApp(
      <ModelCachePanel
        rows={ROWS}
        isLoading={false}
        removable={['inst-1']}
        onRemove={jest.fn()}
      />,
    );

    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove cache hf-cache on wc1' }),
    ).toBeInTheDocument();
  });
});
