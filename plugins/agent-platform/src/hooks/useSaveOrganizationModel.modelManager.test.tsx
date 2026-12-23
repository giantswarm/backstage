import type { ReactNode } from 'react';
import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis } from '@backstage/frontend-test-utils';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import {
  ModelConfig,
  type ModelConfigInterface,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { musterApiRef } from '@giantswarm/backstage-plugin-muster-react';

import { DEFAULT_MODEL_ANNOTATION } from '../lib/defaultModel';
import {
  INITIAL_MODEL_CONFIG_FORM,
  modelConfigFormValues,
} from '../lib/modelConfigs';
import {
  type SaveOrganizationModelInput,
  useSaveOrganizationModel,
} from './useSaveOrganizationModel';

const PLATFORM = 'kagent';
const PAYMENTS = {
  namespace: 'agents-payments-x7k2q',
  organization: 'payments',
};

let mockMode: 'apply' | 'commit' = 'apply';
let models: { name: string; default: boolean }[];
let failsReads = false;
let wiringDisabled = false;
/** The models that carry the default mark. */
let marked: string[] = [];
jest.mock('./useOrganizationContentMode', () => ({
  useOrganizationContentMode: () => async () => mockMode,
}));
jest.mock('../components/OrganizationDirectoryProvider', () => ({
  useOrganizationDirectory: () => ({
    directory: new Map(),
    platformNamespaceOf: () => 'kagent',
    organizationsOf: () => undefined,
    failureOf: () => undefined,
    isLoadingOf: () => false,
    signInOf: () => undefined,
  }),
}));
jest.mock('./modelScope', () => ({
  modelScopeRefusal: () => undefined,
  platformModelsUnknown: () => 'unknown',
}));

const TOOL_FIELDS: Record<string, string[]> = {
  create_model: [
    'provider',
    'model',
    'displayName',
    'baseUrl',
    'projectID',
    'location',
    'maxTokens',
    'promptCaching',
    'cacheTTL',
    'credential',
    'noCredential',
    'requestId',
    'mode',
    'public',
  ],
  update_model: [
    'model',
    'displayName',
    'baseUrl',
    'location',
    'mode',
    'public',
  ],
  replace_model_key: ['requestId', 'baseUrl', 'mode', 'public'],
  set_default_model: ['mode', 'public'],
};

const AGENT_MANAGER_FIELDS = [
  'projectID',
  'location',
  'endpoint',
  'displayName',
  'noCredential',
  'create',
];

function stored(
  spec: Record<string, unknown>,
  namespace = PLATFORM,
  managedBy = 'agent-manager',
): ModelConfig {
  return new ModelConfig(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'ModelConfig',
      metadata: {
        name: 'sonnet',
        namespace,
        labels: { 'app.kubernetes.io/managed-by': managedBy },
      },
      spec: {
        model: 'claude-sonnet-4-5',
        apiKeySecret: 'tenant-credential-model-abcde',
        apiKeySecretKey: 'apiKey',
        ...spec,
      },
    } as ModelConfigInterface,
    'gazelle',
  );
}

const NEW_MODEL = {
  ...INITIAL_MODEL_CONFIG_FORM,
  name: 'sonnet',
  displayName: 'Sonnet',
  provider: 'Anthropic' as const,
  model: 'claude-sonnet-4-6',
};

/** A model that carries the default mark. */
const markedModel = (name: string) => ({
  apiVersion: 'kagent.dev/v1alpha3',
  kind: 'ModelConfig',
  metadata: {
    name,
    namespace: PLATFORM,
    annotations: { [DEFAULT_MODEL_ANNOTATION]: 'true' },
  },
});

/** Saves `input`; answers the write calls and what the save resolved to. */
async function save(
  input: SaveOrganizationModelInput,
  answers: Record<string, () => unknown> = {},
  toolFields = TOOL_FIELDS,
) {
  const writes: { tool: string; args: Record<string, unknown> }[] = [];
  const opensPages: string[] = [];
  const callTool = async (
    name: string,
    args: Record<string, unknown>,
    _installation: string,
    options?: { urlElicitation?: boolean },
  ) => {
    const tool = name.replace(/^x_(model|agent)-manager_/, '');
    if (tool === 'list_models') {
      if (wiringDisabled) {
        throw new Error('unsupported: agent wiring is disabled');
      }
      return {
        namespace: args.organization ? PAYMENTS.namespace : PLATFORM,
        models: [],
      };
    }
    if (failsReads) throw new Error('unavailable: try again');
    if (tool === 'list_model_configs') return { modelConfigs: models };
    if (tool === 'get_info') return { namespaces: { default: PLATFORM } };
    writes.push({ tool, args });
    if (options?.urlElicitation) opensPages.push(tool);
    return answers[tool]?.() ?? { model: { name: 'sonnet' } };
  };
  const describeTool = async (name: string) => {
    const fields = name.startsWith('x_model-manager_')
      ? toolFields[name.replace('x_model-manager_', '')]
      : AGENT_MANAGER_FIELDS;
    if (!fields) throw new Error(`tool not found: ${name}`);
    return {
      inputSchema: {
        properties: Object.fromEntries(
          ['name', 'organization', ...fields].map(field => [field, {}]),
        ),
      },
    };
  };
  const proxy = async () => {
    if (failsReads) {
      return {
        ok: false,
        status: 503,
        json: async () => ({ message: 'unavailable' }),
      };
    }
    return { ok: true, json: async () => ({ items: marked.map(markedModel) }) };
  };
  const { result } = renderHook(() => useSaveOrganizationModel('gazelle'), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <TestApiProvider
        apis={[
          [musterApiRef, { callTool, describeTool } as never],
          [kubernetesApiRef, { proxy } as never],
          [analyticsApiRef, mockApis.analytics.mock()],
        ]}
      >
        <QueryClientProvider client={new QueryClient()}>
          {children}
        </QueryClientProvider>
      </TestApiProvider>
    ),
  });
  const outcome = await result.current.save(input).then(
    saved => ({ saved }),
    (error: Error) => ({ error }),
  );
  return { writes, opensPages, ...outcome } as {
    writes: typeof writes;
    opensPages: string[];
    saved?: unknown;
    error?: Error;
  };
}

beforeEach(() => {
  mockMode = 'apply';
  models = [{ name: 'opus', default: true }];
  failsReads = false;
  wiringDisabled = false;
  marked = [];
});

describe('useSaveOrganizationModel through model-manager', () => {
  it("creates an installation's model with its endpoint and asks for the key", async () => {
    const { writes, saved } = await save({
      values: { ...NEW_MODEL, endpoint: 'https://llm.example.com' },
    });
    expect(writes).toEqual([
      {
        tool: 'create_model',
        args: {
          name: 'sonnet',
          provider: 'Anthropic',
          model: 'claude-sonnet-4-6',
          displayName: 'Sonnet',
          baseUrl: 'https://llm.example.com',
          promptCaching: true,
          cacheTTL: '5m',
          requestId: expect.any(String),
        },
      },
    ]);
    expect(saved).toEqual({ isDefault: false });
  });

  it('goes through agent-manager where model-manager has agent wiring off', async () => {
    wiringDisabled = true;
    const { writes } = await save({ values: NEW_MODEL });
    expect(writes.map(({ tool }) => tool)).toEqual(['set_organization_model']);
  });

  it('sends no endpoint typed before the provider changed to one without', async () => {
    const { writes } = await save({
      values: {
        ...NEW_MODEL,
        provider: 'GeminiVertexAI',
        projectID: 'acme-models',
        location: 'global',
        endpoint: 'https://llm.example.com',
      },
    });
    expect(writes[0].tool).toBe('create_model');
    expect(writes[0].args).not.toHaveProperty('baseUrl');
  });

  it("creates an organization's model with its settings and no endpoint", async () => {
    const { writes } = await save({
      organization: PAYMENTS,
      values: { ...NEW_MODEL, provider: 'OpenAI', maxTokens: 4000 },
    });
    expect(writes[0].args).toMatchObject({
      organization: 'payments',
      maxTokens: 4000,
    });
    expect(writes[0].args).not.toHaveProperty('baseUrl');
  });

  it('creates a keyless Ollama model without a key request', async () => {
    const { writes } = await save({
      values: {
        ...NEW_MODEL,
        provider: 'Ollama',
        endpoint: 'http://ollama:11434',
      },
    });
    expect(writes[0].args).toMatchObject({ noCredential: true });
    expect(writes[0].args).not.toHaveProperty('requestId');
  });

  it('makes the new model the default in a second write', async () => {
    const { writes, saved } = await save({
      values: NEW_MODEL,
      makeDefault: true,
    });
    expect(writes.map(({ tool }) => tool)).toEqual([
      'create_model',
      'set_default_model',
    ]);
    expect(writes[1].args).toEqual({ name: 'sonnet' });
    expect(saved).toEqual({ isDefault: true });
  });

  it('leaves a namespace with several default marks alone', async () => {
    models = [
      { name: 'opus', default: false },
      { name: 'haiku', default: false },
    ];
    const { writes, saved } = await save({ values: NEW_MODEL });
    expect(writes.map(({ tool }) => tool)).toEqual(['create_model']);
    expect(saved).toEqual({ isDefault: false });
  });

  it('makes the new model the default beside unmarked ones', async () => {
    models = [{ name: 'default-model-config', default: false }];
    const { writes, saved } = await save({
      values: NEW_MODEL,
      defaultIfNone: true,
    });
    expect(writes.map(({ tool }) => tool)).toEqual([
      'create_model',
      'set_default_model',
    ]);
    expect(saved).toEqual({ isDefault: true });
  });

  it.each([[['opus']], [['opus', 'haiku']]])(
    'leaves the marks %j set while the key was entered',
    async names => {
      const { writes, saved } = await save(
        { values: NEW_MODEL, defaultIfNone: true },
        {
          create_model: () => {
            marked = names;
            return { model: { name: 'sonnet' } };
          },
        },
      );
      expect(writes.map(({ tool }) => tool)).toEqual(['create_model']);
      expect(saved).toEqual({ isDefault: false });
    },
  );

  it('says the model is added when only the default failed', async () => {
    const { saved } = await save(
      { values: NEW_MODEL, makeDefault: true },
      {
        set_default_model: () => {
          throw new Error('unavailable: try again');
        },
      },
    );
    expect(saved).toEqual({
      isDefault: false,
      defaultProblem: expect.stringContaining('unavailable: try again'),
    });
  });

  it('says the model is added when the default cannot be read again', async () => {
    models = [];
    const { saved } = await save(
      { values: NEW_MODEL, defaultIfNone: true },
      {
        create_model: () => {
          failsReads = true;
          return { model: { name: 'sonnet' } };
        },
      },
    );
    expect(saved).toMatchObject({
      defaultProblem: expect.stringContaining('unavailable'),
    });
  });

  it('says a name taken meanwhile is taken', async () => {
    const { error } = await save(
      { values: NEW_MODEL },
      {
        create_model: () => {
          throw new Error(
            'conflict: create ModelConfig kagent/sonnet: modelconfigs.kagent.dev "sonnet" already exists',
          );
        },
      },
    );
    expect(error?.message).toContain('sonnet');
    expect(error?.message).not.toContain('modelconfigs.kagent.dev');
  });

  it.each([
    ['TLS verification', { insecureSkipTlsVerify: true }, TOOL_FIELDS],
    [
      'these fields',
      { displayName: 'New' },
      { ...TOOL_FIELDS, update_model: ['model', 'mode', 'public'] },
    ],
  ])(
    'refuses a change of %s model-manager cannot make to a model it wrote',
    async (what, change, toolFields) => {
      const original = stored(
        { provider: 'Anthropic' },
        PLATFORM,
        'model-manager',
      );
      const { writes, error } = await save(
        {
          original,
          values: { ...modelConfigFormValues(original)!, ...change },
        },
        {},
        toolFields,
      );
      expect(error?.message).toContain(what);
      expect(writes).toEqual([]);
    },
  );

  it('refuses a new key for a model model-manager wrote where it cannot replace keys', async () => {
    const original = stored(
      { provider: 'Anthropic' },
      PLATFORM,
      'model-manager',
    );
    const { replace_model_key: _, ...toolFields } = TOOL_FIELDS;
    const { writes, error } = await save(
      {
        original,
        values: { ...modelConfigFormValues(original)!, displayName: 'New' },
        replaceKey: true,
      },
      {},
      toolFields,
    );
    expect(error?.message).toContain('cannot replace its key');
    expect(writes).toEqual([]);
  });

  it('sends agent-manager no endpoint for a change of the TLS verification alone', async () => {
    const original = stored({
      provider: 'Anthropic',
      anthropic: { baseUrl: 'https://former.example.com' },
    });
    const { writes } = await save({
      original,
      values: {
        ...modelConfigFormValues(original)!,
        insecureSkipTlsVerify: true,
      },
    });
    expect(writes).toEqual([
      {
        tool: 'set_organization_model',
        args: expect.objectContaining({ insecureSkipTLSVerify: true }),
      },
    ]);
    expect(writes[0].args).not.toHaveProperty('endpoint');
  });

  it('leaves what someone else changed since the form opened', async () => {
    const opened = modelConfigFormValues(stored({ provider: 'Anthropic' }))!;
    const { writes } = await save({
      original: stored({
        provider: 'Anthropic',
        model: 'claude-opus-4-8',
        anthropic: { baseUrl: 'https://moved.example.com' },
      }),
      initialValues: opened,
      values: { ...opened, displayName: 'New' },
    });
    expect(writes).toEqual([
      { tool: 'update_model', args: { name: 'sonnet', displayName: 'New' } },
    ]);
  });

  it('updates only what changed', async () => {
    const original = stored({
      provider: 'AnthropicVertexAI',
      anthropicVertexAI: {
        projectID: 'example.com:models',
        location: 'us-east5',
      },
    });
    const { writes, saved } = await save({
      original,
      values: {
        ...modelConfigFormValues(original)!,
        location: 'europe-west1',
      },
    });
    expect(writes).toEqual([
      {
        tool: 'update_model',
        args: { name: 'sonnet', location: 'europe-west1' },
      },
    ]);
    expect(saved).toEqual({ isDefault: false, changed: true });
  });

  it('moves a model with a key to a new endpoint together with its new key', async () => {
    const original = stored({ provider: 'Anthropic' });
    const values = {
      ...modelConfigFormValues(original)!,
      displayName: 'Sonnet',
      endpoint: 'https://llm.example.com',
    };
    const { writes } = await save({ original, values, replaceKey: true });
    expect(writes).toEqual([
      {
        tool: 'update_model',
        args: { name: 'sonnet', displayName: 'Sonnet' },
      },
      {
        tool: 'replace_model_key',
        args: {
          name: 'sonnet',
          baseUrl: 'https://llm.example.com',
          requestId: expect.any(String),
        },
      },
    ]);

    const kept = await save({ original, values });
    expect(kept.writes).toEqual([]);
    expect(kept.error?.message).toContain('The new endpoint needs its key');
  });

  it('edits another provider where update_model takes no location', async () => {
    const original = stored({ provider: 'Anthropic' });
    const { writes } = await save(
      {
        original,
        values: { ...modelConfigFormValues(original)!, displayName: 'New' },
      },
      {},
      { ...TOOL_FIELDS, update_model: ['model', 'displayName'] },
    );
    expect(writes.map(({ tool }) => tool)).toEqual(['update_model']);
  });

  it.each([
    [
      'the TLS verification changes too',
      { insecureSkipTlsVerify: true },
      TOOL_FIELDS,
      'one after the other',
    ],
    [
      'replace_model_key takes no endpoint',
      {},
      { ...TOOL_FIELDS, replace_model_key: ['requestId'] },
      'cannot save an endpoint together with its key',
    ],
    [
      'the installation has agent-manager only',
      {},
      {},
      'cannot save an endpoint together with its key',
    ],
  ])(
    'writes nothing for a new endpoint of a model with a key when %s',
    async (_case, changes, fields: Record<string, string[]>, message) => {
      const original = stored({ provider: 'Anthropic' });
      const { writes, error } = await save(
        {
          original,
          values: {
            ...modelConfigFormValues(original)!,
            displayName: 'Sonnet',
            endpoint: 'https://llm.example.com',
            ...changes,
          },
          replaceKey: true,
        },
        {},
        fields,
      );
      expect(writes).toEqual([]);
      expect(error?.message).toContain(message);
    },
  );

  it('opens no two pull requests for the file of one model', async () => {
    mockMode = 'commit';
    const original = stored(
      { provider: 'Anthropic' },
      PAYMENTS.namespace,
      'model-manager',
    );
    const { writes, error } = await save({
      organization: PAYMENTS,
      original,
      values: { ...modelConfigFormValues(original)!, displayName: 'New' },
      replaceKey: true,
    });
    expect(error?.message).toContain('two pull requests for the same file');
    expect(writes).toEqual([]);
  });

  it.each([
    ['model-manager', 'update_model', ['update_model']],
    ['agent-manager', 'set_organization_model', []],
  ])(
    'edits by pull request through %s where it wrote the model',
    async (managedBy, tool, pages) => {
      mockMode = 'commit';
      const commit = { pullRequest: 'https://github.com/acme/agents/pull/7' };
      const original = stored(
        { provider: 'Anthropic' },
        PAYMENTS.namespace,
        managedBy,
      );
      const { writes, opensPages, saved } = await save(
        {
          organization: PAYMENTS,
          original,
          values: { ...modelConfigFormValues(original)!, displayName: 'New' },
        },
        {
          update_model: () => ({ model: { name: 'sonnet' }, commit }),
          set_organization_model: () => ({ name: 'sonnet', commit }),
        },
      );
      expect(writes).toEqual([
        { tool, args: expect.objectContaining({ mode: 'commit' }) },
      ]);
      expect(opensPages).toEqual(expect.arrayContaining(pages));
      expect(saved).toMatchObject({ commit });
    },
  );

  it.each([
    [
      'TLS verification is skipped',
      {
        values: {
          ...NEW_MODEL,
          endpoint: 'https://llm.example.com',
          insecureSkipTlsVerify: true,
        },
      },
      TOOL_FIELDS,
    ],
    [
      'model-manager lacks the inputs',
      { values: NEW_MODEL },
      { ...TOOL_FIELDS, create_model: ['provider', 'model'] },
    ],
    [
      'model-manager has no such tool',
      { values: NEW_MODEL },
      { list_models: [] },
    ],
  ])(
    'goes through agent-manager when %s',
    async (_case, input, fields: Record<string, string[]>) => {
      const { writes } = await save(input, {}, fields);
      expect(writes.map(({ tool }) => tool)).toEqual([
        'set_organization_model',
      ]);
    },
  );

  it('adds a default model by one pull request, through agent-manager', async () => {
    mockMode = 'commit';
    const { writes } = await save({
      organization: PAYMENTS,
      values: NEW_MODEL,
      makeDefault: true,
    });
    expect(writes).toEqual([
      {
        tool: 'set_organization_model',
        args: expect.objectContaining({ default: true, mode: 'commit' }),
      },
    ]);
  });
});
