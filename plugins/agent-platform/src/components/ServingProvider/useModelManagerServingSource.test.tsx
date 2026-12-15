import { PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  musterApiRef,
  MusterUnauthorizedError,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import { modelManagerApiRef } from '../../apis';
import type { ModelManagerApi } from '../../apis/ModelManagerApi';
import backendOllama from '../../lib/__fixtures__/model-manager.backend.ollama.json';
import backendKserve from '../../lib/__fixtures__/model-manager.backend.kserve.json';
import modelsOllama from '../../lib/__fixtures__/model-manager.models.ollama.json';
import modelsKserve from '../../lib/__fixtures__/model-manager.models.kserve.json';
import nodesKserve from '../../lib/__fixtures__/model-manager.nodes.kserve.json';
import nodesOllama from '../../lib/__fixtures__/model-manager.nodes.ollama.json';
import {
  modelManagerBackendSchema,
  modelManagerModelSchema,
  modelManagerNodeSchema,
  parseModelManagerList,
  type ModelManagerModel,
} from '../../lib/modelManager';
import { NO_SERVING_CAPABILITIES } from '../../lib/serving';
import { classifyModelManagerToolError } from '../../lib/modelManagerBackends';
import { MODEL_POLL_ACTIVE_MS } from '../../lib/modelLifecycle';
import {
  BACKEND_REFETCH_MS,
  MODELS_REFETCH_MS,
  useModelManagerServingSource,
} from './useModelManagerServingSource';
import {
  isModelManagerQueryOf,
  modelManagerBackendQueryKey,
  modelManagerBackendsQueryKey,
} from '../../lib/queryKeys';
import { answerInventory } from '../../lib/__fixtures__/installationInventory';

jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallationInventory: jest.requireActual(
    '../../lib/__fixtures__/installationInventory',
  ).useFakeInstallationInventory,
}));

const listBackends = jest.fn();
const listModels = jest.fn();
const listNodes = jest.fn();
/** muster's `core_mcpserver_list` per installation: which musters register model-manager. */
const listServers = jest.fn();

const modelManagerApi = {
  listBackends,
  listModels,
  listNodes,
} as unknown as ModelManagerApi;
// Every installation's muster signs the person in: model-manager runs as them.
const listInstallations = jest.fn(async () => ({
  installations: [] as { name: string; requiresAuth: boolean }[],
}));
const musterApi = { listServers, listInstallations } as unknown as MusterApi;

/** The installations whose muster lists model-manager, as `listServers` answers it. */
function modelManagerOn(installations: string[]) {
  listInstallations.mockImplementation(async () => ({
    installations: installations.map(name => ({ name, requiresAuth: true })),
  }));
  listServers.mockImplementation(async (installation: string) => ({
    mcpServers: installations.includes(installation)
      ? [{ name: 'mcp-kubernetes' }, { name: 'model-manager' }]
      : [{ name: 'mcp-kubernetes' }],
  }));
}

const ollama = modelManagerBackendSchema.parse(backendOllama);
const kserve = modelManagerBackendSchema.parse(backendKserve);
const ollamaModels = parseModelManagerList(
  modelsOllama,
  'models',
  modelManagerModelSchema,
);
const kserveModels = parseModelManagerList(
  modelsKserve,
  'models',
  modelManagerModelSchema,
);
const kserveNodes = parseModelManagerList(
  nodesKserve,
  'nodes',
  modelManagerNodeSchema,
);

function namedError(name: string, message = name) {
  const error = new Error(message);
  error.name = name;
  return error;
}

function renderSource(
  reachable = ['lab', 'gpu', 'plain'],
  seed?: (queryClient: QueryClient) => void,
) {
  // Retries off so a rejected read settles immediately.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  seed?.(queryClient);
  const wrapper = ({ children }: PropsWithChildren<{}>) => (
    <TestApiProvider
      apis={[
        [modelManagerApiRef, modelManagerApi],
        [musterApiRef, musterApi],
      ]}
    >
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  return renderHook(() => useModelManagerServingSource(reachable), {
    wrapper,
  });
}

beforeEach(() => {
  // Every installation the tests name runs muster: whether it has a
  // model-manager is its muster's answer.
  answerInventory({ muster: ['lab', 'gpu', 'plain'] });
  listServers.mockReset();
  listBackends.mockReset();
  listModels.mockReset();
  listNodes.mockReset();
  listNodes.mockResolvedValue(kserveNodes);
  modelManagerOn(['lab', 'gpu']);
  // One backend per installation, as a model-manager before 0.17 (or one
  // running a single backend) reports it.
  listBackends.mockImplementation(async (installation: string) => [
    installation === 'gpu' ? kserve : ollama,
  ]);
  listModels.mockImplementation(async (installation: string) =>
    installation === 'gpu' ? kserveModels : ollamaModels,
  );
});

describe('useModelManagerServingSource', () => {
  it('reads only the reachable installations whose muster lists model-manager', async () => {
    const { result } = renderSource(['lab', 'plain']);

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(listServers).toHaveBeenCalledWith('lab');
    expect(listServers).toHaveBeenCalledWith('plain');
    expect(listBackends).toHaveBeenCalledTimes(1);
    expect(listBackends).toHaveBeenCalledWith('lab');
    expect(listModels).toHaveBeenCalledWith('lab');
    expect(result.current.installations).toEqual(['lab']);
  });

  it('contributes nothing when no installation has a model-manager', async () => {
    modelManagerOn([]);

    const { result } = renderSource();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current).toEqual({
      isLoading: false,
      isLoadingServedModels: false,
      installations: [],
      backends: {},
      sourceBackends: {},
      capabilities: {},
      backendCapabilities: {},
      loading: {},
      backendLoading: {},
      sharedHosts: {},
      unreachableInstallations: [],
      signInRequiredInstallations: [],
      servedModels: [],
      gpuNodes: [],
      gpuCapacityUnavailable: {},
    });
    expect(listBackends).not.toHaveBeenCalled();
  });

  it('reports how the backend loads and the host every model answers on, once the inventory is read', async () => {
    listBackends.mockImplementation(async (installation: string) => [
      installation === 'gpu'
        ? kserve
        : modelManagerBackendSchema.parse({
            ...backendOllama,
            loading: {
              onDemand: true,
              idleEviction: true,
              keepAliveDefault: '5m',
              keepAliveScope: 'request',
            },
          }),
    ]);

    const { result } = renderSource(['lab', 'gpu']);

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // The Ollama installation says how it loads; the KServe fixture predates
    // the block and says nothing.
    expect(result.current.loading).toEqual({
      lab: {
        onDemand: true,
        idleEviction: true,
        keepAliveDefault: '5m',
        keepAliveScope: 'request',
      },
    });
    // Ollama is a multi-model host; KServe predictors each have their own.
    expect(result.current.sharedHosts).toEqual({ lab: ['172.21.0.1:11434'] });
    // And its not-loaded models read as Idle, not Available.
    const notLoaded = result.current.servedModels.filter(
      model => model.installation === 'lab' && !model.loaded,
    );
    expect(notLoaded.length).toBeGreaterThan(0);
    expect(new Set(notLoaded.map(model => model.readiness))).toEqual(
      new Set(['idle']),
    );
  });

  it("stays silent when an installation's muster server list cannot be read", async () => {
    // Whether the installation has a model-manager is unknown then — not
    // "no", not "unreachable": nothing of model-manager's is read or shown.
    listServers.mockRejectedValue(namedError('ServiceUnavailableError'));

    const { result } = renderSource();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.installations).toEqual([]);
    expect(result.current.unreachableInstallations).toEqual([]);
    expect(listBackends).not.toHaveBeenCalled();
  });

  it('maps each installation to its backend, capabilities and served models', async () => {
    const { result } = renderSource();

    await waitFor(() => expect(result.current.servedModels).toHaveLength(6));

    expect(result.current.installations).toEqual(['lab', 'gpu']);
    expect(result.current.backends).toEqual({ lab: 'ollama', gpu: 'kserve' });
    expect(result.current.capabilities?.lab).toMatchObject({
      pull: true,
      load: true,
      delete: true,
      wire: true,
      presets: false,
      nodeInventory: false,
    });
    expect(result.current.capabilities?.gpu).toMatchObject({
      presets: true,
      fitCheck: true,
      nodeInventory: true,
    });
    expect(
      result.current.servedModels.map(model => [
        model.installation,
        model.backend,
        model.name,
        model.readiness,
      ]),
    ).toEqual([
      ['lab', 'ollama', 'qwen3.5:9b', 'available'],
      ['lab', 'ollama', 'qwen3:0.6b', 'available'],
      ['lab', 'ollama', 'gemma3:270m', 'available'],
      // A served KServe model is named after its LLMInferenceService; a cached
      // one after its repository, "downloaded on <node>".
      ['gpu', 'kserve', 'qwen3-14b', 'ready'],
      [
        'gpu',
        'kserve',
        'mistralai/Devstral-Small-2-24B-Instruct-2512',
        'available',
      ],
      ['gpu', 'kserve', 'hf-internal-testing/tiny-random-gpt2', 'available'],
    ]);
    // Only the backend with a node inventory is asked for its nodes.
    await waitFor(() => expect(result.current.gpuNodes).toHaveLength(1));
    expect(listNodes).toHaveBeenCalledTimes(1);
    expect(listNodes).toHaveBeenCalledWith('gpu');
    expect(result.current.gpuNodes[0]).toMatchObject({
      id: 'gpu/gpu-node-1',
      installation: 'gpu',
      name: 'gpu-node-1',
      product: 'NVIDIA-GB10',
      memoryBudgetBytes: 92417933312,
      memoryFreeBytes: 30140907520,
      cache: { claim: 'hf-cache', models: 3 },
    });
    expect(result.current.gpuCapacityUnavailable).toEqual({});
  });

  it('keeps the models and flags the panel when the node view cannot be read', async () => {
    listNodes.mockRejectedValue(
      namedError('ForbiddenError', 'nodes are not yours'),
    );
    const { result } = renderSource(['gpu']);

    await waitFor(() =>
      expect(result.current.gpuCapacityUnavailable).toEqual({
        gpu: 'forbidden',
      }),
    );
    expect(result.current.servedModels).toHaveLength(3);
    expect(result.current.gpuNodes).toEqual([]);
    expect(result.current.unreachableInstallations).toEqual([]);
  });

  it('surfaces an installation whose backend descriptor cannot be read', async () => {
    listBackends.mockImplementation(async (installation: string) => {
      if (installation === 'gpu') {
        throw namedError('UnauthorizedError', 'token rejected at the gateway');
      }
      return [ollama];
    });

    const { result } = renderSource();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.installations).toEqual(['lab']);
    expect(result.current.unreachableInstallations).toEqual(['gpu']);
    // No inventory read for an installation whose descriptor failed.
    expect(listModels).not.toHaveBeenCalledWith('gpu');
  });

  it('keeps an installation whose inventory failed in view, marked unreadable', async () => {
    listModels.mockImplementation(async (installation: string) => {
      if (installation === 'lab') {
        throw namedError('ServiceUnavailableError', 'host Ollama is down');
      }
      return kserveModels;
    });

    const { result } = renderSource();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.installations).toEqual(['lab', 'gpu']);
    expect(result.current.backends.lab).toBe('ollama');
    expect(result.current.unreachableInstallations).toEqual(['lab']);
    expect(
      result.current.servedModels.every(model => model.installation === 'gpu'),
    ).toBe(true);
  });

  it('skips an installation whose backend this portal does not know', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    listBackends.mockImplementation(async (installation: string) => [
      installation === 'gpu' ? { ...kserve, backend: 'triton' } : ollama,
    ]);

    const { result } = renderSource();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.installations).toEqual(['lab']);
    expect(result.current.unreachableInstallations).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("'triton'"));
    warn.mockRestore();
  });

  it('lists an installation whose model-manager runs no backend yet as a serving layer with nothing registered', async () => {
    // model-manager ships with zero backends (and the last registered one
    // may just have been removed): the list is empty, the inventory is not
    // read, and the installation is in view — unlabelled, without
    // capabilities, never unreachable — so a backend can be registered on
    // its Serving page.
    listBackends.mockImplementation(async (installation: string) =>
      installation === 'lab' ? [] : [kserve],
    );

    const { result } = renderSource();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.installations).toEqual(['lab', 'gpu']);
    expect(result.current.unreachableInstallations).toEqual([]);
    expect(result.current.backends).toEqual({ gpu: 'kserve' });
    expect(result.current.sourceBackends?.lab).toEqual([]);
    expect(result.current.capabilities?.lab).toEqual(NO_SERVING_CAPABILITIES);
    expect(result.current.loading?.lab).toBeUndefined();
    expect(
      result.current.servedModels.map(model => model.installation),
    ).not.toContain('lab');
    expect(listModels.mock.calls.map(call => call[0])).not.toContain('lab');
  });

  it('is loading until the configured list, descriptors and inventories answered', async () => {
    const { result } = renderSource();

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.servedModels.length).toBeGreaterThan(0);
  });

  describe('polling', () => {
    /** muster's 401 for a person not signed in to model-manager on `gpu`. */
    const signInRequired = () =>
      classifyModelManagerToolError(
        new MusterUnauthorizedError(
          'sign in to model-manager',
          'server_sign_in_required',
          'model-manager',
          'gpu',
        ),
      );
    const backendCallsOn = (installation: string) =>
      listBackends.mock.calls.filter(([name]) => name === installation).length;
    const advance = async (ms: number) => {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
      });
    };

    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      focusManager.setFocused(undefined);
      jest.useRealTimers();
    });

    it('reads list_backends once where muster asks for a sign-in to model-manager, not once a minute', async () => {
      listBackends.mockImplementation(async (installation: string) => {
        if (installation === 'gpu') {
          throw signInRequired();
        }
        return [ollama];
      });

      const { result } = renderSource();
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.unreachableInstallations).toEqual(['gpu']);
      expect(result.current.signInRequiredInstallations).toEqual(['gpu']);

      await advance(10 * BACKEND_REFETCH_MS);

      expect(backendCallsOn('gpu')).toBe(1);
      // The installation the person is signed in to keeps polling.
      expect(backendCallsOn('lab')).toBe(11);
    });

    it('polls again once the sign-in landed and the reads were invalidated', async () => {
      let signedIn = false;
      listBackends.mockImplementation(async (installation: string) => {
        if (installation === 'gpu' && !signedIn) {
          throw signInRequired();
        }
        return [installation === 'gpu' ? kserve : ollama];
      });
      let client: QueryClient | undefined;
      const { result } = renderSource(undefined, queryClient => {
        client = queryClient;
      });
      await waitFor(() =>
        expect(result.current.signInRequiredInstallations).toEqual(['gpu']),
      );

      // What the Serving view's sign-in card does once muster connects.
      signedIn = true;
      await act(async () => {
        await client!.invalidateQueries({
          predicate: isModelManagerQueryOf('gpu'),
        });
      });
      await waitFor(() =>
        expect(result.current.installations).toEqual(['lab', 'gpu']),
      );
      expect(result.current.signInRequiredInstallations).toEqual([]);
      expect(backendCallsOn('gpu')).toBe(2);

      await advance(2 * BACKEND_REFETCH_MS);
      expect(backendCallsOn('gpu')).toBe(4);
    });

    it('reads nothing from a hidden tab, and reads again as it becomes visible', async () => {
      const { result } = renderSource();
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      const calls = () =>
        listBackends.mock.calls.length +
        listModels.mock.calls.length +
        listNodes.mock.calls.length;
      const before = calls();

      act(() => focusManager.setFocused(false));
      await advance(10 * BACKEND_REFETCH_MS);
      expect(calls()).toBe(before);

      // Back in front after a while: the served models and their timelines
      // are read at once, not at the next tick (giantswarm/backstage#2446).
      act(() => focusManager.setFocused(true));
      await advance(0);
      expect(backendCallsOn('gpu')).toBe(2);
      expect(
        listModels.mock.calls.filter(([name]) => name === 'gpu'),
      ).toHaveLength(2);
    });

    it('does not read a query stopped on a sign-in again as the tab becomes visible', async () => {
      listBackends.mockImplementation(async (installation: string) => {
        if (installation === 'gpu') {
          throw signInRequired();
        }
        return [ollama];
      });
      const { result } = renderSource();
      await waitFor(() =>
        expect(result.current.signInRequiredInstallations).toEqual(['gpu']),
      );

      act(() => focusManager.setFocused(false));
      await advance(2 * BACKEND_REFETCH_MS);
      act(() => focusManager.setFocused(true));
      await advance(0);

      // Only the sign-in reads it again.
      expect(backendCallsOn('gpu')).toBe(1);
    });

    it('offers the sign-in where list_models asks for it while the backends still read, and stops that poll', async () => {
      listModels.mockImplementation(async (installation: string) => {
        if (installation === 'gpu') {
          throw signInRequired();
        }
        return ollamaModels;
      });

      const { result } = renderSource();
      await waitFor(() =>
        expect(result.current.signInRequiredInstallations).toEqual(['gpu']),
      );
      expect(result.current.unreachableInstallations).toEqual(['gpu']);

      await advance(10 * MODELS_REFETCH_MS);
      expect(
        listModels.mock.calls.filter(([name]) => name === 'gpu'),
      ).toHaveLength(1);
    });

    it('keeps reading the inventory from a hidden tab while a served model is on its way in, and stops once it answers (giantswarm/backstage#2446)', async () => {
      const [model] = kserveModels;
      const loading = {
        ...model,
        running: {
          ...model.running!,
          phase: 'downloading',
          steps: [{ name: 'downloading', state: 'inProgress' }],
        },
      } as ModelManagerModel;
      let answered = false;
      listModels.mockImplementation(async (installation: string) => {
        if (installation === 'gpu') {
          return answered ? kserveModels : [loading];
        }
        return ollamaModels;
      });
      const modelCallsOn = (installation: string) =>
        listModels.mock.calls.filter(([name]) => name === installation).length;
      const { result } = renderSource();
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      act(() => focusManager.setFocused(false));
      await advance(3 * MODEL_POLL_ACTIVE_MS);
      expect(modelCallsOn('gpu')).toBe(4);
      // Nothing else from the hidden tab: lab's inventory is settled, and
      // the descriptors wait for the person.
      expect(modelCallsOn('lab')).toBe(1);
      expect(backendCallsOn('gpu')).toBe(1);

      // The read that shows the model answering ends it.
      answered = true;
      await advance(MODEL_POLL_ACTIVE_MS);
      const settled = modelCallsOn('gpu');
      await advance(10 * MODELS_REFETCH_MS);
      expect(modelCallsOn('gpu')).toBe(settled);
    });
  });

  it('lists the host of an Ollama-backed model-manager that reports a node inventory, off the rows', async () => {
    // model-manager 0.7+: the Ollama driver reports its host as a node and
    // nodeInventory becomes true.
    const ollamaWithHost = modelManagerBackendSchema.parse({
      ...backendOllama,
      capabilities: { ...backendOllama.capabilities, nodeInventory: true },
    });
    const ollamaNodes = parseModelManagerList(
      nodesOllama,
      'nodes',
      modelManagerNodeSchema,
    );
    listBackends.mockImplementation(async (installation: string) => [
      installation === 'gpu' ? kserve : ollamaWithHost,
    ]);
    listNodes.mockImplementation(async (installation: string) =>
      installation === 'gpu' ? kserveNodes : ollamaNodes,
    );
    listModels.mockImplementation(async (installation: string) =>
      installation === 'gpu'
        ? kserveModels
        : [
            ollamaModels[0],
            {
              ...ollamaModels[1],
              loaded: true,
              running: {
                name: ollamaModels[1].name,
                sizeBytes: 5403658158,
                vramBytes: 5403658158,
                contextLength: 40960,
                expiresAt: '2026-09-02T13:05:00Z',
              },
            },
            ollamaModels[2],
          ],
    );

    const { result } = renderSource();

    await waitFor(() => expect(result.current.gpuNodes).toHaveLength(2));
    expect(listNodes).toHaveBeenCalledWith('lab');
    expect(result.current.capabilities?.lab.nodeInventory).toBe(true);
    expect(
      result.current.gpuNodes.find(node => node.installation === 'lab'),
    ).toMatchObject({
      // A backend host is one row per backend (a lab host may run Ollama and
      // Lemonade side by side): the backend is part of its id.
      id: 'lab/ollama/172.21.0.1',
      backend: 'ollama',
      name: '172.21.0.1',
      memoryBudgetSource: 'host-meminfo',
      memoryBudgetBytes: 92417933312,
      memoryReservedBytes: 5403658158,
      memoryFreeBytes: 87014275154,
      accelerated: true,
      product: undefined,
      labeledCount: undefined,
    });

    // The host is the capacity view's row, never the served rows' placement:
    // no Ollama row carries a node, so the Serving table keeps its Node and
    // GPUs columns off for them.
    const labRows = result.current.servedModels.filter(
      model => model.installation === 'lab',
    );
    expect(labRows).toHaveLength(3);
    expect(labRows.every(model => model.node === undefined)).toBe(true);
    expect(labRows.find(model => model.loaded)).toMatchObject({
      memoryBytes: 5403658158,
      memoryVramBytes: 5403658158,
    });
  });
});

describe('useModelManagerServingSource · several backends on one installation', () => {
  const lemonade = modelManagerBackendSchema.parse({
    backend: 'lemonade',
    version: '11.9.0',
    endpoint: 'http://172.21.0.1:13305',
    agentEndpoint: 'http://172.21.0.1:13305/api/v1',
    healthy: true,
    capabilities: {
      pull: true,
      pullProgress: true,
      delete: true,
      load: true,
      unload: true,
      loadedModels: true,
      wire: true,
      presets: false,
      fitCheck: false,
      nodeInventory: true,
      search: false,
    },
    loading: { onDemand: true, idleEviction: false },
  });
  const ollamaWithHost = modelManagerBackendSchema.parse({
    ...backendOllama,
    backends: ['ollama', 'lemonade'],
    capabilities: { ...backendOllama.capabilities, nodeInventory: true },
  });
  const lemonadeModel = modelManagerModelSchema.parse({
    name: 'qwen3-4b-FLM',
    backend: 'lemonade',
    runtime: 'flm',
    sizeBytes: 3_100_000_000,
    loaded: true,
    running: {
      name: 'qwen3-4b-FLM',
      backend: 'lemonade',
      sizeBytes: 3_100_000_000,
      device: 'npu',
      pinned: true,
    },
  });

  it('files every backend, its flags and its rows under the one installation', async () => {
    modelManagerOn(['lab']);
    listBackends.mockResolvedValue([ollamaWithHost, lemonade]);
    listModels.mockResolvedValue([
      ...ollamaModels.map(model => ({ ...model, backend: 'ollama' })),
      lemonadeModel,
    ]);
    listNodes.mockResolvedValue(
      parseModelManagerList(
        {
          nodes: [
            { ...nodesOllama.nodes[0], backend: 'ollama' },
            {
              ...nodesOllama.nodes[0],
              backend: 'lemonade',
              budgetSource: 'system-info',
              gpuCount: 2,
              gpuProduct: 'AMD NPU (NPU Strix)',
            },
          ],
        },
        'nodes',
        modelManagerNodeSchema,
      ),
    );

    const { result } = renderSource(['lab']);
    await waitFor(() => expect(result.current.servedModels).toHaveLength(4));
    await waitFor(() => expect(result.current.gpuNodes).toHaveLength(2));

    // One read of each: the inventory and the nodes are aggregated by
    // model-manager, every entry naming its backend.
    expect(listBackends).toHaveBeenCalledWith('lab');
    expect(listModels).toHaveBeenCalledTimes(1);
    expect(listModels).toHaveBeenCalledWith('lab');
    expect(listNodes).toHaveBeenCalledTimes(1);

    // The installation's label is its default (first) backend; both have a say.
    expect(result.current.backends).toEqual({ lab: 'ollama' });
    expect(result.current.sourceBackends).toEqual({
      lab: ['ollama', 'lemonade'],
    });
    expect(result.current.backendCapabilities?.lab?.ollama?.nodeInventory).toBe(
      true,
    );
    expect(result.current.backendCapabilities?.lab?.lemonade?.search).toBe(
      false,
    );
    expect(result.current.backendLoading?.lab?.lemonade).toEqual({
      onDemand: true,
      idleEviction: false,
    });
    // Both host servers are shared by their models, each on its own port.
    expect(result.current.sharedHosts?.lab).toEqual(
      expect.arrayContaining(['172.21.0.1:11434', '172.21.0.1:13305']),
    );
    // Rows carry their own backend, and are rendered with its descriptor.
    const flm = result.current.servedModels.find(
      model => model.name === 'qwen3-4b-FLM',
    );
    expect(flm).toMatchObject({
      backend: 'lemonade',
      runtime: 'lemonade 11.9.0',
      engine: 'flm',
      device: 'npu',
      pinned: true,
      endpointHosts: ['172.21.0.1:13305'],
    });
    expect(
      result.current.servedModels.filter(model => model.backend === 'ollama'),
    ).toHaveLength(3);
    // One capacity row per backend host.
    expect(result.current.gpuNodes.map(node => node.id).sort()).toEqual([
      'lab/lemonade/172.21.0.1',
      'lab/ollama/172.21.0.1',
    ]);
  });
});

describe('useModelManagerServingSource · the persisted cache of an older portal', () => {
  beforeEach(() => {
    modelManagerOn(['lab']);
    listBackends.mockResolvedValue([ollama]);
    listModels.mockResolvedValue(ollamaModels);
    listNodes.mockResolvedValue([]);
  });

  it('reads the backends list under its own key, next to the single descriptor an older portal persisted', async () => {
    // The plugin persists its query cache across releases. A portal before
    // this change stored ONE descriptor object under the `backend` key; the
    // list must live under a key of its own, or the object is rehydrated
    // where an array is iterated.
    const { result } = renderSource(['lab'], queryClient => {
      queryClient.setQueryData(modelManagerBackendQueryKey('lab'), ollama);
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(listBackends).toHaveBeenCalledWith('lab');
    expect(result.current.sourceBackends).toEqual({ lab: ['ollama'] });
    expect(result.current.servedModels.length).toBeGreaterThan(0);
  });

  it('treats a persisted entry of another shape under the list key as not answered yet', async () => {
    const { result } = renderSource(['lab'], queryClient => {
      // A corrupt or foreign store: an object where the list belongs.
      queryClient.setQueryData(modelManagerBackendsQueryKey('lab'), ollama, {
        updatedAt: Date.now(),
      });
    });
    // Fresh data is not refetched; the hook must still not throw and must
    // render the installation as pending rather than crash the page.
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.installations).toEqual([]);
    expect(result.current.unreachableInstallations).toEqual([]);
  });
});
