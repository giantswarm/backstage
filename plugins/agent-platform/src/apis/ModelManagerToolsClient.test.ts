import {
  MusterUnauthorizedError,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';

import { ModelManagerNotConnectedError } from '../lib/modelManagerBackends';
import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';
import { ModelManagerToolsClient } from './ModelManagerToolsClient';

/**
 * The portal's backend refusing the session token before muster-backend runs:
 * Backstage's `AuthenticationError`, which muster's client keeps as
 * `errorName`.
 */
const portalRefusal = () =>
  new MusterUnauthorizedError(
    'Failed user token verification',
    undefined,
    undefined,
    'gazelle',
    'AuthenticationError',
  );

function makeMusterApi(answer: unknown = {}) {
  const callTool = jest.fn(
    async (_name: string, _args: Record<string, unknown>) => answer,
  );
  return { api: { callTool } as unknown as MusterApi, callTool };
}

describe('ModelManagerToolsClient', () => {
  it('dry-runs add_backend as the person on the installation and answers the document', async () => {
    const { api, callTool } = makeMusterApi({
      dryRun: true,
      document: 'apiVersion: agent-platform.giantswarm.io/v1alpha1\n',
      configMap: { namespace: 'agent-platform', name: 'model-backend-ollama' },
    });
    const client = new ModelManagerToolsClient(api, 'inst-1');
    const result = await client.addBackend(
      { kind: 'ollama', endpoint: 'http://ollama.lab:11434' },
      { dryRun: true },
    );
    expect(callTool).toHaveBeenCalledWith(
      'x_model-manager_add_serving_backend',
      {
        kind: 'ollama',
        host: { endpoint: 'http://ollama.lab:11434' },
        dryRun: true,
      },
      'inst-1',
    );
    expect(result.document).toMatch(/^apiVersion/);
    expect(result.configMap.name).toBe('model-backend-ollama');
  });

  it('deploys with mode apply and commits with mode commit', async () => {
    const { api, callTool } = makeMusterApi();
    const client = new ModelManagerToolsClient(api, 'inst-1');
    await client.addBackend(
      { kind: 'ollama', endpoint: 'http://x' },
      { mode: 'apply' },
    );
    await client.addBackend(
      { kind: 'ollama', endpoint: 'http://x' },
      { mode: 'commit' },
    );
    expect(
      callTool.mock.calls.map(
        call => (call[1] as Record<string, unknown>).mode,
      ),
    ).toEqual(['apply', 'commit']);
    expect(callTool.mock.calls[0][1]).not.toHaveProperty('dryRun');
  });

  it('calls remove_backend with the kind, dry or real', async () => {
    const { api, callTool } = makeMusterApi({
      modelConfigs: ['kagent/llama3'],
    });
    const client = new ModelManagerToolsClient(api, 'inst-1');
    const plan = await client.removeBackend('ollama', { dryRun: true });
    await client.removeBackend('ollama', { mode: 'apply' });
    expect(callTool.mock.calls[0]).toEqual([
      'x_model-manager_remove_serving_backend',
      { kind: 'ollama', dryRun: true },
      'inst-1',
    ]);
    expect(callTool.mock.calls[1][1]).toEqual({
      kind: 'ollama',
      mode: 'apply',
    });
    expect(plan.modelConfigs).toEqual(['kagent/llama3']);
  });

  const loadedOnKserve = {
    name: 'qwen3-8b-fp8',
    backend: 'kserve',
    loaded: false,
    running: { kind: 'LLMInferenceService', resource: 'qwen3-8b-fp8' },
    fit: { model: 'qwen3-8b-fp8', fits: true },
  };

  it.each([
    ['flat', loadedOnKserve],
    [
      'under result (model-manager 2.0.0)',
      { dryRun: false, mode: 'apply', result: loadedOnKserve },
    ],
  ])(
    'reads a load_model answer %s as the loaded model',
    async (_shape, answer) => {
      const { api, callTool } = makeMusterApi(answer);
      const client = new ModelManagerToolsClient(api, 'inst-1');
      const loaded = await client.loadModel({
        model: 'qwen3-8b-fp8',
        backend: 'kserve',
      });
      expect(callTool).toHaveBeenCalledWith(
        'x_model-manager_serve_model',
        { model: 'qwen3-8b-fp8', backend: 'kserve' },
        'inst-1',
      );
      expect(loaded).toMatchObject({
        name: 'qwen3-8b-fp8',
        backend: 'kserve',
        running: { kind: 'LLMInferenceService', resource: 'qwen3-8b-fp8' },
        fit: { fits: true },
      });
    },
  );

  it.each([
    ['without a model', { loaded: true }],
    ['with an envelope and no model', { dryRun: false, mode: 'apply' }],
    [
      'with a result that is no model',
      { dryRun: false, mode: 'apply', result: { loaded: true } },
    ],
  ])('refuses a load_model answer %s', async (_shape, answer) => {
    const { api } = makeMusterApi(answer);
    const client = new ModelManagerToolsClient(api, 'inst-1');
    await expect(
      client.loadModel({ model: 'qwen3-8b-fp8', backend: 'kserve' }),
    ).rejects.toThrow(/name/);
  });

  it('parses a text answer and classifies a not-connected muster', async () => {
    const text = new ModelManagerToolsClient(
      { callTool: async () => '{"dryRun":true}' } as unknown as MusterApi,
      'inst-1',
    );
    await expect(
      text.removeBackend('kserve', { dryRun: true }),
    ).resolves.toEqual({ dryRun: true });
    const gone = new ModelManagerToolsClient(
      {
        listTools: async () => ({ tools: [] }),
        callTool: async () => {
          throw new Error(
            'tool not found: x_model-manager_remove_serving_backend',
          );
        },
      } as unknown as MusterApi,
      'inst-1',
    );
    await expect(gone.removeBackend('kserve')).rejects.toBeInstanceOf(
      ModelManagerNotConnectedError,
    );
  });

  it('says the portal session ended when the portal refuses the session token', async () => {
    const { api, callTool } = makeMusterApi();
    callTool.mockRejectedValue(portalRefusal());

    const error = await new ModelManagerToolsClient(api, 'gazelle')
      .addBackend({ kind: 'ollama', endpoint: 'http://x' }, { dryRun: true })
      .catch(e => e);

    expect(error).toBeInstanceOf(PortalSessionEndedError);
    expect(error.message).not.toMatch(/token verification/);
  });
});
