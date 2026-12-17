import { DiscoveryApi, FetchApi } from '@backstage/core-plugin-api';
import {
  KubernetesApi,
  KubernetesAuthProvidersApi,
} from '@backstage/plugin-kubernetes-react';
import {
  MusterUnauthorizedError,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import backendOllama from '../lib/__fixtures__/model-manager.backend.ollama.json';
import modelsOllama from '../lib/__fixtures__/model-manager.models.ollama.json';
import jobs from '../lib/__fixtures__/model-manager.jobs.json';
import { ModelManagerNotConnectedError } from '../lib/modelManagerBackends';
import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';
import { SERVED_MODEL_AUTH_HEADER } from './ModelManagerApi';
import {
  ModelManagerApiClient,
  SERVED_MODEL_TRY_PATH,
} from './ModelManagerApiClient';

describe('ModelManagerApiClient', () => {
  const callTool = jest.fn();
  const listTools = jest.fn();
  const fetchMock = jest.fn();
  const getCluster = jest.fn();
  const getCredentials = jest.fn();

  const musterApi = { callTool, listTools } as unknown as MusterApi;
  const discoveryApi: DiscoveryApi = {
    getBaseUrl: async () => 'http://backend/api/agent-platform',
  };
  const fetchApi = { fetch: fetchMock } as unknown as FetchApi;
  const kubernetesApi = { getCluster } as unknown as KubernetesApi;
  const kubernetesAuthProvidersApi = {
    getCredentials,
  } as unknown as KubernetesAuthProvidersApi;

  function buildClient() {
    return new ModelManagerApiClient({
      musterApi,
      discoveryApi,
      fetchApi,
      kubernetesApi,
      kubernetesAuthProvidersApi,
    });
  }

  /** The tool names and arguments of every call so far, in order. */
  function calls() {
    return callTool.mock.calls.map(([name, args, installation]) => ({
      name,
      args,
      installation,
    }));
  }

  beforeEach(() => {
    callTool.mockReset();
    listTools.mockReset().mockResolvedValue({ tools: [] });
    fetchMock.mockReset();
    getCluster.mockReset();
    getCredentials.mockReset();
    getCluster.mockResolvedValue({
      authProvider: 'oidc',
      oidcTokenProvider: 'oidc-lab',
    });
    getCredentials.mockResolvedValue({ token: 'dex-token' });
  });

  it('calls every read as an x_model-manager tool on the installation, through muster as the person', async () => {
    callTool.mockResolvedValue({ backends: [backendOllama] });

    const backends = await buildClient().listBackends('lab');

    expect(backends).toHaveLength(1);
    expect(backends[0].backend).toBe('ollama');
    expect(backends[0].capabilities.pull).toBe(true);
    expect(calls()).toEqual([
      {
        name: 'x_model-manager_list_serving_backends',
        args: {},
        installation: 'lab',
      },
    ]);
    // No REST, no token of its own: the muster client carries the person.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getCredentials).not.toHaveBeenCalled();
  });

  it('parses a tool that answered its JSON as text', async () => {
    callTool.mockResolvedValue(JSON.stringify(backendOllama));

    const backend = await buildClient().getBackend('lab');

    expect(backend.backend).toBe('ollama');
    expect(calls()[0].name).toBe('x_model-manager_get_serving_backend');
  });

  it('answers an empty list for a model-manager with no backend registered yet, and refuses an answer without one', async () => {
    callTool.mockResolvedValueOnce({ backends: null });
    await expect(buildClient().listBackends('lab')).resolves.toEqual([]);

    callTool.mockResolvedValueOnce({ unexpected: true });
    await expect(buildClient().listBackends('lab')).rejects.toMatchObject({
      name: 'UpstreamError',
    });
  });

  it('parses the inventory, dropping rows it cannot read', async () => {
    callTool.mockResolvedValue({
      models: [...modelsOllama.models, { loaded: true }],
    });

    const models = await buildClient().listModels('lab');

    expect(models).toHaveLength(modelsOllama.models.length);
    expect(models.map(model => model.name)).toEqual(
      modelsOllama.models.map(model => model.name),
    );
  });

  it('includes KServe rollouts before their weights are downloaded', async () => {
    callTool
      .mockResolvedValueOnce({
        models: [{ name: 'cached', backend: 'kserve', path: 'cached' }],
      })
      .mockResolvedValueOnce({
        loaded: [
          {
            name: 'cached',
            backend: 'kserve',
            resource: 'cached',
            kind: 'LLMInferenceService',
          },
          {
            name: 'hf/model',
            backend: 'kserve',
            resource: 'starting',
            kind: 'LLMInferenceService',
            phase: 'downloadingWeights',
            modelConfig: { name: 'starting', namespace: 'kagent' },
          },
        ],
      });

    expect(await buildClient().listModels('lab')).toEqual([
      expect.objectContaining({ name: 'cached' }),
      expect.objectContaining({
        name: 'hf/model',
        path: 'starting',
        downloaded: false,
        running: expect.objectContaining({ phase: 'downloadingWeights' }),
        modelConfig: expect.objectContaining({ name: 'starting' }),
      }),
    ]);
  });

  it('scopes reads and mutations to a backend only when asked', async () => {
    callTool.mockResolvedValue({ models: [] });
    const client = buildClient();

    await client.listModels('lab');
    await client.listModels('lab', { backend: 'lemonade' });
    await client.listPresets('lab', { backend: 'kserve' });
    await client.listNodes('lab');
    await client.listLoaded('lab', { backend: 'ollama' });
    await client.unloadModel('lab', 'qwen3:0.6b', { backend: 'ollama' });

    expect(calls()).toEqual([
      {
        name: 'x_model-manager_list_downloaded_models',
        args: {},
        installation: 'lab',
      },
      {
        name: 'x_model-manager_list_served_models',
        args: {},
        installation: 'lab',
      },
      {
        name: 'x_model-manager_list_downloaded_models',
        args: { backend: 'lemonade' },
        installation: 'lab',
      },
      {
        name: 'x_model-manager_list_serving_presets',
        args: { backend: 'kserve' },
        installation: 'lab',
      },
      {
        name: 'x_model-manager_list_serving_nodes',
        args: {},
        installation: 'lab',
      },
      {
        name: 'x_model-manager_list_served_models',
        args: { backend: 'ollama' },
        installation: 'lab',
      },
      {
        name: 'x_model-manager_stop_serving_model',
        args: { model: 'qwen3:0.6b', backend: 'ollama' },
        installation: 'lab',
      },
    ]);
  });

  it('starts a pull and answers the job with whether it was created', async () => {
    callTool.mockResolvedValue({ job: jobs.jobs[0], created: false });

    const pulled = await buildClient().pullModel('lab', {
      model: 'qwen2.5:0.5b',
      wire: false,
      preset: 'qwen3-4b-instruct',
      node: undefined,
    });

    expect(pulled.created).toBe(false);
    expect(pulled.job.id).toBe('910aff50c27e666b');
    expect(calls()).toEqual([
      {
        name: 'x_model-manager_download_model',
        // Fields the caller left out are not sent as null.
        args: {
          model: 'qwen2.5:0.5b',
          createModelConfig: false,
          preset: 'qwen3-4b-instruct',
        },
        installation: 'lab',
      },
    ]);
  });

  it('refuses a pull answer without a job to follow', async () => {
    callTool.mockResolvedValue({ created: true });

    await expect(
      buildClient().pullModel('lab', { model: 'x' }),
    ).rejects.toMatchObject({ name: 'UpstreamError' });
  });

  it('preserves the ModelConfig when asked to delete just the download', async () => {
    callTool.mockResolvedValue({ deleted: true });
    const client = buildClient();

    await client.deleteModel('lab', 'hf.co/org/repo:Q4_K_M');
    await client.deleteModel('lab', 'smollm2:135m', { unwire: false });
    await client.deleteModel('lab', 'smollm2:135m', {
      unwire: true,
      backend: 'ollama',
    });

    expect(calls().map(call => call.args)).toEqual([
      { model: 'hf.co/org/repo:Q4_K_M' },
      { model: 'smollm2:135m', deleteModelConfig: false },
      { model: 'smollm2:135m', backend: 'ollama' },
    ]);
    expect(
      calls().every(
        call => call.name === 'x_model-manager_delete_downloaded_model',
      ),
    ).toBe(true);
  });

  it('uses the legacy delete arguments only when Muster advertises the alias', async () => {
    callTool
      .mockRejectedValueOnce(
        new Error('tool not found: x_model-manager_delete_downloaded_model'),
      )
      .mockResolvedValueOnce({ deleted: true });
    listTools.mockResolvedValueOnce({
      tools: [{ name: 'x_model-manager_delete_model' }],
    });

    await buildClient().deleteModel('lab', 'smollm2:135m', { unwire: false });

    expect(listTools).toHaveBeenCalledWith('lab');
    expect(calls()).toEqual([
      {
        name: 'x_model-manager_delete_downloaded_model',
        args: { model: 'smollm2:135m', deleteModelConfig: false },
        installation: 'lab',
      },
      {
        name: 'x_model-manager_delete_model',
        args: { model: 'smollm2:135m', unwire: false },
        installation: 'lab',
      },
    ]);
  });

  it('loads, wires and unwires with the model reference, by preset where given', async () => {
    callTool.mockResolvedValueOnce({ name: 'qwen3:0.6b', loaded: true });
    const loaded = await buildClient().loadModel('lab', {
      model: 'qwen3:0.6b',
      keepAlive: '10m',
    });
    callTool.mockResolvedValueOnce({
      name: 'qwen3-4b-instruct',
      loaded: false,
    });
    await buildClient().loadModel('gpu', {
      preset: 'qwen3-4b-instruct',
      backend: 'kserve',
    });
    callTool.mockResolvedValueOnce({
      model: 'qwen3:0.6b',
      modelConfig: { name: 'qwen3-0-6b', namespace: 'kagent', ready: false },
    });
    const wired = await buildClient().wireModel('lab', 'qwen3:0.6b');
    callTool.mockResolvedValueOnce({ model: 'qwen3:0.6b', modelConfig: null });
    await buildClient().unwireModel('lab', 'qwen3:0.6b');

    expect(loaded.loaded).toBe(true);
    expect(wired).toMatchObject({ name: 'qwen3-0-6b', namespace: 'kagent' });
    expect(calls()).toEqual([
      {
        name: 'x_model-manager_serve_model',
        args: { model: 'qwen3:0.6b', keepAlive: '10m' },
        installation: 'lab',
      },
      {
        name: 'x_model-manager_serve_model',
        args: { preset: 'qwen3-4b-instruct', backend: 'kserve' },
        installation: 'gpu',
      },
      {
        name: 'x_model-manager_wire_model',
        args: { model: 'qwen3:0.6b' },
        installation: 'lab',
      },
      {
        name: 'x_model-manager_unwire_model',
        args: { model: 'qwen3:0.6b' },
        installation: 'lab',
      },
    ]);
  });

  it.each([
    ['flat', { name: 'qwen3:0.6b', backend: 'ollama', loaded: true }],
    [
      'under result (model-manager 2.0.0)',
      {
        dryRun: false,
        mode: 'apply',
        result: { name: 'qwen3:0.6b', backend: 'ollama', loaded: true },
      },
    ],
  ])('reads a load answer %s as the loaded model', async (_shape, answer) => {
    callTool.mockResolvedValueOnce(answer);
    const loaded = await buildClient().loadModel('lab', {
      model: 'qwen3:0.6b',
    });
    expect(loaded).toMatchObject({
      name: 'qwen3:0.6b',
      backend: 'ollama',
      loaded: true,
    });
  });

  it.each([
    ['without a model', { loaded: true }],
    ['with an envelope and no model', { dryRun: false, mode: 'apply' }],
    [
      'with a result that is no model',
      { dryRun: false, mode: 'apply', result: { loaded: true } },
    ],
  ])('refuses a load answer %s', async (_shape, answer) => {
    callTool.mockResolvedValueOnce(answer);
    await expect(
      buildClient().loadModel('lab', { model: 'qwen3:0.6b' }),
    ).rejects.toThrow(/answered a model this portal cannot read/);
  });

  it('checks a fit by model or preset and searches the hub with a limit', async () => {
    callTool.mockResolvedValueOnce({ model: 'Qwen/Qwen3-4B', fits: true });
    const fit = await buildClient().fitCheck('gpu', {
      model: 'Qwen/Qwen3-4B',
      preset: 'qwen3-4b-instruct',
      node: 'gpu-node-1',
      backend: 'kserve',
    });
    callTool.mockResolvedValueOnce({
      query: 'qwen',
      results: [{ id: 'Qwen/Qwen3-4B', downloads: 10 }],
    });
    const hits = await buildClient().searchModels('gpu', 'qwen', 5);

    expect(fit.fits).toBe(true);
    expect(hits.map(hit => hit.id)).toEqual(['Qwen/Qwen3-4B']);
    expect(calls()).toEqual([
      {
        name: 'x_model-manager_check_model_fit',
        args: {
          model: 'Qwen/Qwen3-4B',
          preset: 'qwen3-4b-instruct',
          node: 'gpu-node-1',
          backend: 'kserve',
        },
        installation: 'gpu',
      },
      {
        name: 'x_model-manager_search_model_catalog',
        args: { query: 'qwen', limit: 5 },
        installation: 'gpu',
      },
    ]);
  });

  it('reads and cancels jobs by id', async () => {
    callTool.mockResolvedValueOnce(jobs);
    callTool.mockResolvedValueOnce(jobs.jobs[1]);
    callTool.mockResolvedValueOnce({ ...jobs.jobs[1], phase: 'cancelled' });

    const list = await buildClient().listJobs('lab');
    const one = await buildClient().getJob('lab', '4104e3dc0b52e0f3');
    const cancelled = await buildClient().cancelJob('lab', '4104e3dc0b52e0f3');

    expect(list).toHaveLength(2);
    expect(one.model).toBe('smollm2:135m');
    expect(cancelled.phase).toBe('cancelled');
    expect(calls().slice(1)).toEqual([
      {
        name: 'x_model-manager_get_job',
        args: { id: '4104e3dc0b52e0f3' },
        installation: 'lab',
      },
      {
        name: 'x_model-manager_cancel_job',
        args: { id: '4104e3dc0b52e0f3' },
        installation: 'lab',
      },
    ]);
  });

  describe('error names', () => {
    it.each([
      ['not_found: model nope is not downloaded', 'NotFoundError'],
      ['unsupported: kserve does not pull by reference', 'ForbiddenError'],
      ['conflict: smollm2:135m exists on ollama and lemonade', 'ConflictError'],
      [
        'does_not_fit: needs 21.1 GB, the largest size has 22 GB usable',
        'PreconditionFailedError',
      ],
      [
        'backend_error: dial tcp: connection refused',
        'ServiceUnavailableError',
      ],
      ['invalid_request: model or preset is required', 'InputError'],
    ])(
      "maps model-manager's refusal %p to %s, message kept verbatim",
      async (message, name) => {
        callTool.mockRejectedValue(new Error(message));

        await expect(buildClient().listModels('lab')).rejects.toMatchObject({
          name,
          message,
        });
      },
    );

    it('keeps muster’s own answers: not connected, and its HTTP names', async () => {
      callTool.mockRejectedValueOnce(
        new Error('tool not found: x_model-manager_list_downloaded_models'),
      );
      await expect(buildClient().listModels('lab')).rejects.toBeInstanceOf(
        ModelManagerNotConnectedError,
      );

      const unauthorized = new Error('muster: token rejected');
      unauthorized.name = 'UnauthorizedError';
      callTool.mockRejectedValueOnce(unauthorized);
      // A refusal without a status word keeps the class name, not muster's:
      // what matters to the callers is that it is not retried as transient.
      await expect(buildClient().listModels('lab')).rejects.toMatchObject({
        message: 'muster: token rejected',
      });
    });
  });

  describe('when the portal refuses the session token', () => {
    // Backstage's AuthenticationError, before muster-backend or the try
    // route runs: the restart of a portal without a database lost its keys.
    it('says the session ended on a read through muster', async () => {
      callTool.mockRejectedValue(
        new MusterUnauthorizedError(
          'Failed user token verification',
          undefined,
          undefined,
          'lab',
          'AuthenticationError',
        ),
      );

      const error = await buildClient()
        .listModels('lab')
        .catch(e => e);

      expect(error).toBeInstanceOf(PortalSessionEndedError);
      expect(error.message).not.toMatch(/token verification/);
    });

    it('says the session ended on a try', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({
          error: {
            name: 'AuthenticationError',
            message: 'Failed user token verification',
          },
        }),
      } as Response);

      await expect(
        buildClient().tryModel('lab', { model: 'qwen', url: 'https://x' }),
      ).rejects.toBeInstanceOf(PortalSessionEndedError);
    });

    it("keeps the try route's refusal of the installation token as it came", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({
          error: {
            name: 'InstallationAuthenticationError',
            message:
              'The request did not include a user token for the target installation.',
          },
        }),
      } as Response);

      const error = await buildClient()
        .tryModel('lab', { model: 'qwen', url: 'https://x' })
        .catch(e => e);

      expect(error).not.toBeInstanceOf(PortalSessionEndedError);
      expect(error.message).toBe(
        'The request did not include a user token for the target installation.',
      );
    });
  });

  describe('tryModel', () => {
    it('posts the try to the portal’s backend with the installation token in its own header', async () => {
      const answer = {
        url: 'https://models.example.test/model-serving/qwen/v1/chat/completions',
        model: 'qwen',
        without: { status: 401 },
        with: { status: 200, content: 'pong', latencyMs: 12 },
      };
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => answer,
      } as Response);

      const result = await buildClient().tryModel('lab', {
        model: 'qwen',
        url: 'https://models.example.test/model-serving/qwen',
      });

      expect(result).toEqual(answer);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        `http://backend/api/agent-platform${SERVED_MODEL_TRY_PATH}`,
      );
      expect(init.method).toBe('POST');
      expect(init.headers[SERVED_MODEL_AUTH_HEADER]).toBe('dex-token');
      expect(JSON.parse(init.body)).toEqual({
        installation: 'lab',
        model: 'qwen',
        url: 'https://models.example.test/model-serving/qwen',
      });
      expect(callTool).not.toHaveBeenCalled();
    });

    it('surfaces the backend’s refusal with its message', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          error: { message: "'x' is not under the installation's domain" },
        }),
      } as Response);

      await expect(
        buildClient().tryModel('lab', { model: 'qwen', url: 'https://x' }),
      ).rejects.toThrow(/not under the installation's domain/);
    });
  });
});
