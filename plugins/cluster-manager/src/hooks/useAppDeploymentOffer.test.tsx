import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { DeployAppButton } from '../components/DeployAppButton';
import { deployableChartOf } from '../lib/appDeployments';
import { useAppDeploymentOffers } from './useAppDeploymentOffer';

const CHARTS = [deployableChartOf('registry.example/charts/loki')];
const ENTITY = {
  metadata: {
    name: 'loki',
    tags: ['helmchart-deployable'],
    annotations: { 'giantswarm.io/helmcharts': CHARTS[0].ref },
  },
};

/** Each environment's answers: get_info's tools, and the chart's versions. */
let mockAnswers: Record<string, { info?: Error; chart?: Error }>;
/** The environments whose muster could not be read. */
let mockUnreachable: string[];
/** The installations' own list is still read. */
let mockLoadingInstallations: boolean;
const mockRecheck = jest.fn(async () => {});
const mockCallTool = jest.fn(
  async (name: string, _args: unknown, installation: string) => {
    const { info, chart } = mockAnswers[installation];
    if (name === 'x_cluster-manager_get_info') {
      if (info) {
        throw info;
      }
      return { tools: ['deploy_app', 'list_chart_versions'] };
    }
    if (chart) {
      throw chart;
    }
    return { chart: CHARTS[0].url, versions: ['1.0.0'], prereleases: false };
  },
);

jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallations: () => ({
    installations: [...Object.keys(mockAnswers), ...mockUnreachable].map(
      name => ({ name }),
    ),
    isLoading: mockLoadingInstallations,
  }),
}));
const mockMusterApi = { callTool: mockCallTool };
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterPluginApi: () => mockMusterApi,
}));
jest.mock('./useClusterManager', () => ({
  ...jest.requireActual('./useClusterManager'),
  useClusterManagerAvailability: () => ({
    available: Object.keys(mockAnswers),
    presenceOf: (name: string) =>
      mockUnreachable.includes(name) ? 'unknown' : 'available',
    failedOf: (name: string) => mockUnreachable.includes(name),
    errorOf: () => undefined,
    isLoading: false,
    recheck: mockRecheck,
  }),
}));

function wrapper({ children }: { children: ReactNode }) {
  return (
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        {children}
      </QueryClientProvider>
    </MemoryRouter>
  );
}

const NOT_ALLOWED = new Error('registry x is not on the allow list');

beforeEach(() => {
  mockAnswers = {};
  mockUnreachable = [];
  mockLoadingInstallations = false;
  mockCallTool.mockClear();
  mockRecheck.mockClear();
});

async function settledOffers() {
  const { result } = renderHook(() => useAppDeploymentOffers(CHARTS), {
    wrapper,
  });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  return result;
}

describe('useAppDeploymentOffers', () => {
  it('names an environment that could not be read, at whichever read it failed', async () => {
    mockAnswers = {
      up: {},
      info: { info: new Error('get_info timed out') },
      chart: { chart: new Error('502 from the registry') },
      closed: { chart: NOT_ALLOWED },
    };
    mockUnreachable = ['far'];
    const result = await settledOffers();
    const [offer] = result.current.charts;
    expect(offer.installations).toEqual(['up']);
    expect(offer.failures).toEqual([
      { installation: 'info', message: 'get_info timed out' },
      { installation: 'far', message: 'The portal cannot reach its muster.' },
      { installation: 'chart', message: '502 from the registry' },
    ]);
  });

  it('may deploy while an environment could not be read, and reads it again on retry', async () => {
    mockAnswers = {
      info: { info: new Error('get_info timed out') },
      closed: { chart: NOT_ALLOWED },
    };
    const result = await settledOffers();
    expect(result.current.mayDeploy).toBe(true);

    mockAnswers.info = {};
    result.current.retry();
    await waitFor(() =>
      expect(result.current.charts[0].installations).toEqual(['info']),
    );
    expect(result.current.charts[0].failures).toEqual([]);
    expect(mockRecheck).toHaveBeenCalledTimes(1);
  });

  it('is loading while the installations themselves are', () => {
    mockLoadingInstallations = true;
    const { result } = renderHook(() => useAppDeploymentOffers(CHARTS), {
      wrapper,
    });
    expect(result.current.isLoading).toBe(true);
  });

  it('may not deploy once every environment answered that it does not', async () => {
    mockAnswers = { closed: { chart: NOT_ALLOWED } };
    const result = await settledOffers();
    expect(result.current.mayDeploy).toBe(false);
  });
});

describe('DeployAppButton', () => {
  it('stays where an environment could not be read', async () => {
    mockAnswers = { info: { info: new Error('get_info timed out') } };
    render(<DeployAppButton entity={ENTITY} href="/deploy" />, { wrapper });
    await waitFor(() => expect(mockCallTool).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(screen.getByRole('link', { name: 'Deploy' })).toBeInTheDocument();
  });

  it('goes once every environment answered that it deploys none', async () => {
    mockAnswers = { closed: { chart: NOT_ALLOWED } };
    render(<DeployAppButton entity={ENTITY} href="/deploy" />, { wrapper });
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Deploy' })).toBeNull(),
    );
  });
});
