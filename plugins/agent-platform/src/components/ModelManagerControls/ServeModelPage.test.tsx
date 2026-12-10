import { PropsWithChildren, useState } from 'react';
import {
  renderInTestApp,
  TestApiProvider,
} from '@backstage/frontend-test-utils';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { modelManagerApiRef } from '../../apis';
import type { ModelManagerApi } from '../../apis/ModelManagerApi';
import type {
  ModelManagerFitResult,
  ModelManagerLoadAnswer,
} from '../../lib/modelManager';
import {
  NO_SERVING_CAPABILITIES,
  type ServedModel,
  type ServingCapabilities,
} from '../../lib/serving';
import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';
import { ServeModelPage, type LoadTarget } from './ServeModelPage';

const checkFit = jest.fn();
const loadModel = jest.fn();
const listPresets = jest.fn();
const listNodes = jest.fn();
const onServed = jest.fn();
let musterConnected = true;

jest.mock('../../hooks/useModelManagerBackends', () => ({
  useModelManagerToolsClient: (installation: string | undefined) =>
    musterConnected && installation
      ? { installation, checkFit, loadModel }
      : undefined,
}));
jest.mock('../../hooks/useServedModelAction', () => ({
  useInvalidateModelManagerReads: () => jest.fn(),
}));

const modelManagerApi = {
  listPresets,
  listNodes,
} as unknown as ModelManagerApi;

const poolCapabilities: ServingCapabilities = {
  ...NO_SERVING_CAPABILITIES,
  load: true,
  unload: true,
  loadedModels: true,
  wire: true,
  presets: true,
  fitCheck: true,
};
const hostCapabilities: ServingCapabilities = {
  ...NO_SERVING_CAPABILITIES,
  pull: true,
  load: true,
  unload: true,
  loadedModels: true,
};

const pool: LoadTarget = {
  name: 'gazelle',
  backend: 'kserve',
  capabilities: poolCapabilities,
};
const host: LoadTarget = {
  name: 'lab',
  backend: 'ollama',
  capabilities: hostCapabilities,
};

const presets = [
  {
    name: 'qwen3-4b-instruct',
    displayName: 'Qwen3 4B Instruct',
    description: 'Chat and tools, 32k context',
    model: 'Qwen/Qwen3-4B-Instruct-2507',
    weightsBytes: 8_060_000_000,
    gpus: 1,
  },
  {
    name: 'qwen3-8b-fp8',
    displayName: 'Qwen3 8B FP8',
    model: 'Qwen/Qwen3-8B-FP8',
    gpus: 1,
  },
];

const fits: ModelManagerFitResult = {
  model: 'qwen3-4b-instruct',
  fits: true,
  presets: [],
  instanceType: 'g6.xlarge',
  budgetSource: 'pool-scale-from-zero',
  cached: true,
  cacheSource: 'index',
  gated: false,
  private: false,
  tokenConfigured: false,
};
const NO_SIZE =
  'no size of the pool hosts qwen3-8b-fp8: needs 21.1 GB, the largest size g6.xlarge has 22 GB usable';
const doesNotFit: ModelManagerFitResult = {
  ...fits,
  model: 'qwen3-8b-fp8',
  fits: false,
  reason: NO_SIZE,
  cached: false,
  cacheSource: 'unknown',
};

const loaded: ModelManagerLoadAnswer = {
  name: 'qwen3-4b-instruct',
  backend: 'kserve',
  loaded: false,
  running: {
    resource: 'qwen3-4b-instruct',
    kind: 'LLMInferenceService',
    status: 'Pending',
    reason: 'WaitingForPod',
    phase: 'scheduling',
    steps: [
      {
        name: 'scheduling',
        state: 'inProgress',
        reason: 'WaitingForPod',
        message: 'waiting for the predictor pod',
      },
    ],
  },
  fit: fits,
};

const cachedOnHost: ServedModel = {
  id: 'lab/ollama/smollm2:135m',
  installation: 'lab',
  backend: 'ollama',
  name: 'smollm2:135m',
  readiness: 'available',
  endpointHosts: [],
  downloaded: true,
  loaded: false,
  sizeBytes: 270_000_000,
};

function render(
  props: Partial<React.ComponentProps<typeof ServeModelPage>> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const Wrapper = ({ children }: PropsWithChildren<{}>) => (
    <TestApiProvider apis={[[modelManagerApiRef, modelManagerApi]]}>
      <QueryClientProvider client={queryClient}>
        <PageHeaderActionsProvider>{children}</PageHeaderActionsProvider>
      </QueryClientProvider>
    </TestApiProvider>
  );
  return renderInTestApp(
    <Wrapper>
      <ServeModelPage
        closeHref="/customize/models/hosting"
        targets={[pool]}
        models={[]}
        onServed={onServed}
        {...props}
      />
    </Wrapper>,
  );
}

const serveButton = () => screen.getByRole('button', { name: /^Serve/ });

describe('ServeModelPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    musterConnected = true;
    listPresets.mockResolvedValue(presets);
    checkFit.mockImplementation(async ({ model }: { model: string }) =>
      model === 'qwen3-8b-fp8' ? doesNotFit : fits,
    );
    loadModel.mockResolvedValue(loaded);
  });

  it('lists the presets model-manager publishes, shows check_fit’s verdict, and serves with one load_model as the person', async () => {
    await render();

    await waitFor(() =>
      expect(listPresets).toHaveBeenCalledWith('gazelle', {
        backend: 'kserve',
      }),
    );
    await waitFor(() =>
      expect(checkFit).toHaveBeenCalledWith({
        model: 'qwen3-4b-instruct',
        backend: 'kserve',
      }),
    );
    const verdict = await screen.findByTestId('serve-fit-verdict');
    expect(verdict).toHaveTextContent('Fits — the node comes as g6.xlarge');
    expect(verdict).toHaveTextContent('weights cached (index)');
    expect(screen.getByText(/Chat and tools, 32k context/)).toBeInTheDocument();
    await waitFor(() => expect(serveButton()).toBeEnabled());

    await userEvent.click(serveButton());

    await waitFor(() =>
      expect(loadModel).toHaveBeenCalledWith({
        model: 'qwen3-4b-instruct',
        backend: 'kserve',
      }),
    );
    expect(loadModel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onServed).toHaveBeenCalledWith(pool, loaded));
  });

  it('cannot serve a preset no size of the pool hosts, and says why', async () => {
    await render();
    await screen.findByTestId('serve-fit-verdict');

    await userEvent.click(screen.getByRole('button', { name: /Preset/ }));
    await userEvent.click(
      await screen.findByRole('option', { name: 'Qwen3 8B FP8' }),
    );

    await waitFor(() =>
      expect(checkFit).toHaveBeenCalledWith({
        model: 'qwen3-8b-fp8',
        backend: 'kserve',
      }),
    );
    const verdict = screen.getByTestId('serve-fit-verdict');
    await waitFor(() =>
      expect(verdict).toHaveTextContent(
        `Cannot be served on this pool: ${NO_SIZE}`,
      ),
    );
    expect(serveButton()).toBeDisabled();
    expect(loadModel).not.toHaveBeenCalled();
  });

  it('preselects the recommended split across fast-linked nodes and serves it there', async () => {
    const sparkFit: ModelManagerFitResult = {
      ...fits,
      instanceType: undefined,
      node: 'spark-a',
      placement: 'copies',
      recommended: 'split',
      recommendedNodes: ['spark-a', 'spark-b'],
    };
    const splitFit: ModelManagerFitResult = {
      ...sparkFit,
      placement: 'split',
      nodes: ['spark-a', 'spark-b'],
      fastLink: 'sparks',
    };
    checkFit.mockImplementation(
      async ({ placement }: { placement?: string }) =>
        placement === 'split' ? splitFit : sparkFit,
    );
    await render();

    const split = await screen.findByRole('radio', {
      name: /Split across spark-a and spark-b.*\(recommended\)/,
    });
    await waitFor(() => expect(split).toBeChecked());
    // The placement is a knob whose default fits: under More options, which
    // says what it is set to.
    const more = screen.getByText('More options').closest('details')!;
    expect(more).not.toHaveAttribute('open');
    expect(more).toContainElement(screen.getByTestId('serve-placement'));
    expect(more).toHaveTextContent(
      'split across fast-linked nodes (recommended)',
    );
    const verdict = screen.getByTestId('serve-fit-verdict');
    await waitFor(() =>
      expect(verdict).toHaveTextContent(
        'Fits — split across spark-a and spark-b (fast link sparks)',
      ),
    );
    await waitFor(() => expect(serveButton()).toBeEnabled());
    await userEvent.click(serveButton());

    await waitFor(() =>
      expect(loadModel).toHaveBeenCalledWith({
        model: 'qwen3-4b-instruct',
        backend: 'kserve',
        placement: 'split',
        nodes: ['spark-a', 'spark-b'],
      }),
    );
  });

  it('serves one copy when the person picks it over the recommended split', async () => {
    const sparkFit: ModelManagerFitResult = {
      ...fits,
      instanceType: undefined,
      node: 'spark-a',
      placement: 'copies',
      recommended: 'split',
    };
    checkFit.mockImplementation(
      async ({ placement }: { placement?: string }) =>
        placement === 'split'
          ? { ...sparkFit, placement: 'split', nodes: ['spark-a', 'spark-b'] }
          : sparkFit,
    );
    await render();

    await userEvent.click(
      await screen.findByRole('radio', { name: /One copy/ }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('serve-fit-verdict')).toHaveTextContent(
        /^Fits/,
      ),
    );
    expect(screen.getByTestId('serve-fit-verdict')).not.toHaveTextContent(
      'spark-a',
    );
    await userEvent.click(serveButton());
    await waitFor(() =>
      expect(loadModel).toHaveBeenCalledWith({
        model: 'qwen3-4b-instruct',
        backend: 'kserve',
      }),
    );
  });

  describe('on a cluster of several GPU nodes', () => {
    const GIB = 1024 ** 3;
    const gpuNode = (name: string, extra: object = {}) => ({
      name,
      ready: true,
      eligible: true,
      gpuCount: 1,
      budgetBytes: 110 * GIB,
      freeBytes: 100 * GIB,
      ...extra,
    });
    const copyFit: ModelManagerFitResult = {
      ...fits,
      instanceType: undefined,
      node: 'spark-b',
    };
    beforeEach(() => {
      listNodes.mockResolvedValue([
        gpuNode('spark-a'),
        gpuNode('spark-b'),
        gpuNode('spark-c', {
          eligible: false,
          eligibilityReason: 'outside the serving node selector',
        }),
      ]);
      checkFit.mockImplementation(
        async ({ node, nodes }: { node?: string; nodes?: string[] }) => ({
          ...copyFit,
          ...(node ? { node } : {}),
          ...(nodes ? { placement: 'copies', nodes, node: nodes[0] } : {}),
        }),
      );
    });
    const renderNodes = () =>
      render({
        targets: [
          {
            ...pool,
            capabilities: { ...poolCapabilities, nodeInventory: true },
          },
        ],
      });

    it('serves a copy on the node the person ticks, and lists a node it cannot land on disabled', async () => {
      await renderNodes();

      const verdict = await screen.findByTestId('serve-fit-verdict');
      await waitFor(() =>
        expect(verdict).toHaveTextContent('Fits on spark-a and spark-b'),
      );
      expect(checkFit).toHaveBeenCalledWith({
        model: 'qwen3-4b-instruct',
        node: 'spark-a',
        backend: 'kserve',
      });
      expect(checkFit).not.toHaveBeenCalledWith(
        expect.objectContaining({ node: 'spark-c' }),
      );

      const nodes = screen.getByTestId('serve-nodes');
      expect(
        within(nodes).getByRole('checkbox', { name: /spark-c/ }),
      ).toBeDisabled();
      expect(nodes).toHaveTextContent(
        'not a serving target: outside the serving node selector',
      );
      await userEvent.click(
        within(nodes).getByRole('checkbox', { name: /spark-a/ }),
      );

      await waitFor(() =>
        expect(verdict).toHaveTextContent('Fits — will be placed on spark-a'),
      );
      await userEvent.click(serveButton());
      await waitFor(() =>
        expect(loadModel).toHaveBeenCalledWith({
          model: 'qwen3-4b-instruct',
          backend: 'kserve',
          node: 'spark-a',
        }),
      );
    });

    it('serves one copy on each of the nodes that fit, judged together', async () => {
      await renderNodes();

      await userEvent.click(
        await screen.findByRole('button', { name: 'All 2 nodes that fit' }),
      );

      const verdict = screen.getByTestId('serve-fit-verdict');
      await waitFor(() =>
        expect(verdict).toHaveTextContent(
          'Fits as 2 copies on spark-a and spark-b',
        ),
      );
      expect(checkFit).toHaveBeenCalledWith({
        model: 'qwen3-4b-instruct',
        placement: 'copies',
        nodes: ['spark-a', 'spark-b'],
        backend: 'kserve',
      });
      await userEvent.click(serveButton());
      await waitFor(() =>
        expect(loadModel).toHaveBeenCalledWith({
          model: 'qwen3-4b-instruct',
          backend: 'kserve',
          placement: 'copies',
          nodes: ['spark-a', 'spark-b'],
        }),
      );
    });

    it('blocks Serve with the reason when a ticked node cannot host a copy', async () => {
      checkFit.mockImplementation(
        async ({ node, nodes }: { node?: string; nodes?: string[] }) =>
          nodes
            ? {
                ...copyFit,
                fits: false,
                placement: 'copies',
                nodes,
                reason: '1 of 2 nodes cannot host a copy — spark-b: too small',
              }
            : { ...copyFit, ...(node ? { node } : {}) },
      );
      await renderNodes();
      const nodes = await screen.findByTestId('serve-nodes');
      await userEvent.click(
        within(nodes).getByRole('checkbox', { name: /spark-a/ }),
      );
      await userEvent.click(
        within(nodes).getByRole('checkbox', { name: /spark-b/ }),
      );

      await waitFor(() =>
        expect(screen.getByTestId('serve-fit-verdict')).toHaveTextContent(
          '1 of 2 nodes cannot host a copy — spark-b: too small',
        ),
      );
      expect(serveButton()).toBeDisabled();
    });
  });

  it('disables split with model-manager’s reason where no nodes share a fast link', async () => {
    const poolFit: ModelManagerFitResult = {
      ...fits,
      placement: 'copies',
      recommended: 'copies',
    };
    checkFit.mockImplementation(
      async ({ placement }: { placement?: string }) =>
        placement === 'split'
          ? {
              ...poolFit,
              fits: false,
              placement: 'split',
              reason: 'no fast link joins nodes on this cluster',
            }
          : poolFit,
    );
    await render();

    const split = await screen.findByRole('radio', {
      name: /Split across fast-linked nodes/,
    });
    await waitFor(() => expect(split).toBeDisabled());
    expect(
      screen.getByText('no fast link joins nodes on this cluster'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: /One copy.*\(recommended\)/ }),
    ).toBeChecked();
  });

  describe('preselecting a preset', () => {
    const cpuPreset = {
      name: 'qwen2-5-0-5b-cpu',
      displayName: 'Qwen2.5 0.5B Instruct (CPU)',
      model: 'Qwen/Qwen2.5-0.5B-Instruct',
      gpus: 0,
    };
    const noAccelerator: ModelManagerFitResult = {
      ...fits,
      fits: false,
      reason: 'no accelerator node',
    };
    const renderWithInventory = () =>
      render({
        targets: [
          {
            ...pool,
            capabilities: { ...poolCapabilities, nodeInventory: true },
          },
        ],
      });

    it('skips presets that need more GPUs than the nodes have', async () => {
      listPresets.mockResolvedValue([...presets, cpuPreset]);
      listNodes.mockResolvedValue([
        { name: 'worker', ready: true, eligible: true, gpuCount: 0 },
      ]);
      await renderWithInventory();

      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: /Preset/ }),
        ).toHaveTextContent('Qwen2.5 0.5B Instruct (CPU)'),
      );
      expect(checkFit).not.toHaveBeenCalledWith(
        expect.objectContaining({ model: 'qwen3-4b-instruct' }),
      );
    });

    it('keeps the first preset where check_fit says it fits, even with no GPU node yet (a pool scaling from zero)', async () => {
      listNodes.mockResolvedValue([]);
      await renderWithInventory();

      const verdict = await screen.findByTestId('serve-fit-verdict');
      await waitFor(() =>
        expect(verdict).toHaveTextContent('Fits — the node comes as g6.xlarge'),
      );
      expect(screen.getByRole('button', { name: /Preset/ })).toHaveTextContent(
        'Qwen3 4B Instruct',
      );
    });

    it('moves to a preset that needs no GPU when check_fit turns its pick down and the nodes are not known', async () => {
      listPresets.mockResolvedValue([...presets, cpuPreset]);
      checkFit.mockImplementation(async ({ model }: { model: string }) =>
        model === 'qwen2-5-0-5b-cpu'
          ? { ...fits, model: 'Qwen/Qwen2.5-0.5B-Instruct' }
          : { ...noAccelerator, model: 'Qwen/Qwen3-4B-Instruct-2507' },
      );
      await render();

      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: /Preset/ }),
        ).toHaveTextContent('Qwen2.5 0.5B Instruct (CPU)'),
      );
      expect(checkFit).toHaveBeenCalledTimes(2);
    });

    it('chooses nothing when check_fit turns its pick down', async () => {
      listNodes.mockResolvedValue([]);
      checkFit.mockResolvedValue(noAccelerator);
      await renderWithInventory();

      await waitFor(() => expect(checkFit).toHaveBeenCalled());
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: /Preset/ }),
        ).not.toHaveTextContent(/Qwen3 4B Instruct|Qwen3 8B FP8/),
      );
      expect(screen.queryByTestId('serve-fit-verdict')).not.toBeInTheDocument();
      expect(checkFit).toHaveBeenCalledTimes(1);
    });
  });

  it('says on the preset field that there is nothing to serve when Serve is pressed', async () => {
    listPresets.mockResolvedValue([]);
    await render();
    await waitFor(() => expect(listPresets).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Preset/ })).toHaveTextContent(
        'No preset is published for this cluster',
      ),
    );

    await userEvent.click(serveButton());

    expect(loadModel).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: /Preset/ }),
    ).toHaveAccessibleDescription(/No preset is published for this cluster/);
  });

  it('offers no placement where model-manager recommends none', async () => {
    await render();
    await screen.findByTestId('serve-fit-verdict');
    expect(screen.queryByTestId('serve-placement')).not.toBeInTheDocument();
    expect(checkFit).not.toHaveBeenCalledWith(
      expect.objectContaining({ placement: 'split' }),
    );
  });

  it('keeps the chosen preset when the served list refetches the same targets', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    // The Serving page passes a new targets array on every poll.
    let refetch = () => {};
    const Harness = () => {
      const [targets, setTargets] = useState<LoadTarget[]>([pool]);
      refetch = () => setTargets([{ ...pool }]);
      return (
        <TestApiProvider apis={[[modelManagerApiRef, modelManagerApi]]}>
          <QueryClientProvider client={queryClient}>
            <PageHeaderActionsProvider>
              <ServeModelPage
                closeHref="/customize/models/hosting"
                targets={targets}
                models={[]}
              />
            </PageHeaderActionsProvider>
          </QueryClientProvider>
        </TestApiProvider>
      );
    };
    await renderInTestApp(<Harness />);
    await screen.findByTestId('serve-fit-verdict');

    await userEvent.click(screen.getByRole('button', { name: /Preset/ }));
    await userEvent.click(
      await screen.findByRole('option', { name: 'Qwen3 8B FP8' }),
    );
    await waitFor(() =>
      expect(checkFit).toHaveBeenCalledWith({
        model: 'qwen3-8b-fp8',
        backend: 'kserve',
      }),
    );
    act(() => refetch());

    expect(screen.getByRole('button', { name: /Preset/ })).toHaveTextContent(
      'Qwen3 8B FP8',
    );
  });

  it('blocks Serve while the fit check is pending or failed — never a guess', async () => {
    checkFit.mockRejectedValue(new Error('model-manager: deadline exceeded'));
    await render();

    const verdict = await screen.findByTestId('serve-fit-verdict');
    await waitFor(() =>
      expect(verdict).toHaveTextContent('Could not check the fit'),
    );
    expect(verdict).toHaveTextContent('model-manager: deadline exceeded');
    expect(serveButton()).toBeDisabled();
  });

  it('says the portal session ended, with Sign in again, when the portal refuses the presets read', async () => {
    listPresets.mockRejectedValue(new PortalSessionEndedError());
    await render();

    expect(
      await screen.findByText('Your portal session ended'),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: 'Sign in again' }),
    ).toHaveLength(1);
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument();
  });

  it('says the portal session ended, with Sign in again, when the portal refuses the fit check', async () => {
    checkFit.mockRejectedValue(new PortalSessionEndedError());
    await render();

    const verdict = await screen.findByTestId('serve-fit-verdict');
    await waitFor(() =>
      expect(verdict).toHaveTextContent('Your portal session ended'),
    );
    expect(
      within(verdict).getByRole('button', { name: 'Sign in again' }),
    ).toBeInTheDocument();
    expect(verdict).not.toHaveTextContent('Could not check the fit');
    expect(serveButton()).toBeDisabled();
  });

  it('keeps the words alone when the portal refuses the load', async () => {
    loadModel.mockRejectedValue(new PortalSessionEndedError());
    await render();
    await waitFor(() =>
      expect(screen.getByTestId('serve-fit-verdict')).toHaveTextContent('Fits'),
    );
    await waitFor(() => expect(serveButton()).toBeEnabled());

    await userEvent.click(serveButton());

    expect(
      await screen.findByText(/^Your portal session ended, for example/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Sign in again' }),
    ).not.toBeInTheDocument();
  });

  it('opens on the pool the link names, installation and pool preselected', async () => {
    await render({
      targets: [host, pool],
      seed: {
        installation: 'gazelle',
        cluster: 'gazelle',
        pool: 'gpu-l4',
      },
    });

    expect(screen.getByTestId('serve-target')).toHaveTextContent(
      'On GPU pool gpu-l4 of cluster gazelle (gazelle)',
    );
    await waitFor(() =>
      expect(listPresets).toHaveBeenCalledWith('gazelle', {
        backend: 'kserve',
      }),
    );
    expect(
      screen.getByRole('button', { name: /Environment and backend/ }),
    ).toHaveTextContent('gazelle · KServe');
  });

  it('serves a cached model on a host backend without a fit check', async () => {
    await render({ targets: [host], models: [cachedOnHost] });

    expect(screen.queryByTestId('serve-fit-verdict')).not.toBeInTheDocument();
    expect(listPresets).not.toHaveBeenCalled();
    await waitFor(() => expect(serveButton()).toBeEnabled());
    expect(screen.getByRole('button', { name: /Model/ })).toHaveTextContent(
      'smollm2:135m',
    );

    await userEvent.click(serveButton());

    await waitFor(() =>
      expect(loadModel).toHaveBeenCalledWith({
        model: 'smollm2:135m',
        backend: 'ollama',
      }),
    );
    expect(checkFit).not.toHaveBeenCalled();
  });

  it('shows a preset that serves already in its Running models state, and never serves it again', async () => {
    const servedPreset: ServedModel = {
      id: 'gazelle/kserve/kserve/qwen3-4b-instruct',
      installation: 'gazelle',
      backend: 'kserve',
      name: 'qwen3-4b-instruct',
      preset: 'qwen3-4b-instruct',
      readiness: 'ready',
      node: 'gpu-a',
      endpointHosts: [],
    };
    await render({
      models: [servedPreset],
      seed: { installation: 'gazelle', model: 'qwen3-4b-instruct' },
    });

    const note = await screen.findByTestId('serve-already-serving');
    expect(note).toHaveTextContent(
      'Qwen3 4B Instruct is in Running models: Ready on gpu-a',
    );
    expect(note).toHaveTextContent('Stop it there');
    expect(serveButton()).toBeDisabled();
    expect(checkFit).not.toHaveBeenCalledWith(
      expect.objectContaining({ model: 'qwen3-4b-instruct' }),
    );
    expect(loadModel).not.toHaveBeenCalled();
  });

  it('opens unseeded on the first preset that does not serve yet', async () => {
    const servedPreset: ServedModel = {
      id: 'gazelle/kserve/kserve/qwen3-4b-instruct',
      installation: 'gazelle',
      backend: 'kserve',
      name: 'qwen3-4b-instruct',
      preset: 'qwen3-4b-instruct',
      readiness: 'starting',
      node: 'gpu-a',
      endpointHosts: [],
    };
    await render({ models: [servedPreset] });

    await waitFor(() =>
      expect(checkFit).toHaveBeenCalledWith({
        model: 'qwen3-8b-fp8',
        backend: 'kserve',
      }),
    );
    expect(screen.queryByTestId('serve-already-serving')).toBeNull();
  });

  it('is a page with Serve in its footer and Cancel back to where it was opened from; it hands over once the load lands', async () => {
    let land: (answer: ModelManagerLoadAnswer) => void = () => {};
    loadModel.mockReturnValue(
      new Promise(resolve => {
        land = resolve;
      }),
    );
    await render();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Serve model' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/customize/models/hosting',
    );
    await waitFor(() =>
      expect(screen.getByTestId('serve-fit-verdict')).toHaveTextContent('Fits'),
    );
    await waitFor(() => expect(serveButton()).toBeEnabled());

    await userEvent.click(serveButton());
    expect(
      await screen.findByRole('button', { name: /Serving…/ }),
    ).toBeDisabled();
    expect(onServed).not.toHaveBeenCalled();
    land(loaded);
    await waitFor(() => expect(onServed).toHaveBeenCalledWith(pool, loaded));
  });

  it('keeps a refused load on the page', async () => {
    loadModel.mockRejectedValue(
      new Error('does_not_fit: no size of the pool hosts the preset'),
    );
    await render();
    // Enabled before the presets are read too (Serve then points at the
    // empty field); the verdict is what a person serves on.
    await waitFor(() =>
      expect(screen.getByTestId('serve-fit-verdict')).toHaveTextContent('Fits'),
    );
    await waitFor(() => expect(serveButton()).toBeEnabled());

    await userEvent.click(serveButton());

    expect(
      await screen.findByText(
        'does_not_fit: no size of the pool hosts the preset',
      ),
    ).toBeInTheDocument();
    expect(onServed).not.toHaveBeenCalled();
  });

  it('says when muster is not connected and offers no Serve', async () => {
    musterConnected = false;
    await render();

    expect(
      await screen.findByText(/muster is not connected for gazelle/),
    ).toBeInTheDocument();
    expect(serveButton()).toBeDisabled();
  });
});

describe('ServeModelPage · the selects at scale', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    musterConnected = true;
    checkFit.mockResolvedValue(fits);
    loadModel.mockResolvedValue(loaded);
  });

  const presetSelect = () => screen.findByRole('button', { name: /Preset/ });

  it('offers type-ahead over three targets, none over two presets', async () => {
    listPresets.mockResolvedValue(presets);
    await render({
      targets: [pool, host, { ...pool, name: 'golem' }],
    });

    await userEvent.click(
      screen.getByRole('button', { name: /Environment and backend/ }),
    );
    expect(
      await screen.findByRole('option', { name: /golem/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    // Focus returns to the trigger a frame later; wait, or it steals focus
    // from the next popover.
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /Environment and backend/ }),
      ).toHaveFocus(),
    );

    await waitFor(() => expect(listPresets).toHaveBeenCalled());
    await userEvent.click(await presetSelect());
    expect(
      await screen.findByRole('option', { name: /Qwen3 8B FP8/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('offers type-ahead over 300 targets and 300 presets', async () => {
    listPresets.mockResolvedValue([
      presets[0],
      ...Array.from({ length: 299 }, (_, i) => ({
        name: `preset-${i + 1}`,
        displayName: `Preset ${i + 1}`,
        model: `org/model-${i + 1}`,
        gpus: 1,
      })),
    ]);
    await render({
      targets: Array.from({ length: 300 }, (_, i) => ({
        ...pool,
        name: `inst-${i + 1}`,
      })),
    });

    await userEvent.click(
      screen.getByRole('button', { name: /Environment and backend/ }),
    );
    expect(await screen.findByRole('searchbox')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull());

    await waitFor(() => expect(listPresets).toHaveBeenCalled());
    await userEvent.click(await presetSelect());
    expect(await screen.findByRole('searchbox')).toBeInTheDocument();
    // 300 options each: slow on a loaded CI runner.
  }, 30_000);
});
