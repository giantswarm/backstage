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
import {
  musterApiRef,
  MusterUnauthorizedError,
} from '@giantswarm/backstage-plugin-muster-react';

import {
  clusterModel,
  type ListedModel,
} from '../lib/__fixtures__/clusterModel';
import { DEFAULT_MODEL_ANNOTATION } from '../lib/defaultModel';
import {
  INITIAL_MODEL_CONFIG_FORM,
  modelConfigFormValues,
} from '../lib/modelConfigs';
import { ModelManagerNotConnectedError } from '../lib/modelManagerBackends';
import { type SaveModelInput, useSaveModel } from './useSaveModel';

const PLATFORM = 'kagent';
const PAYMENTS = {
  namespace: 'agents-payments-x7k2q',
  organization: 'payments',
};

let mockMode: 'apply' | 'commit' = 'apply';
/** The models of the namespace, unmarked. */
let models: ListedModel[];
let failsReads = false;
let wiringDisabled = false;
let mayNotList = false;
let signedOut = false;
let signsIn = false;
let cancelsSignIn = false;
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
  input: SaveModelInput,
  answers: Record<string, () => unknown> = {},
  toolFields = TOOL_FIELDS,
) {
  const writes: { tool: string; args: Record<string, unknown> }[] = [];
  const opensPages: string[] = [];
  const tools: string[] = [];
  const callTool = async (
    name: string,
    args: Record<string, unknown>,
    _installation: string,
    options?: { urlElicitation?: boolean },
  ) => {
    tools.push(name);
    if (signsIn && options?.urlElicitation) signedOut = false;
    if (cancelsSignIn && options?.urlElicitation) {
      throw new MusterUnauthorizedError(
        'The tool did not run: the person answered cancel to signing in to model-manager.',
        'server_sign_in_required',
        'model-manager',
      );
    }
    if (signedOut && name.startsWith('x_model-manager_')) {
      throw new Error(
        "auth_required: server 'model-manager' requires authentication; sign in to it to use its tools.",
      );
    }
    const tool = name.replace(/^x_(model|agent)-manager_/, '');
    if (tool === 'list_models' || tool === 'get_model') {
      if (tool === 'list_models' && mayNotList) {
        throw new Error('forbidden: you may not list modelconfigs');
      }
      if (wiringDisabled) {
        throw new Error('unsupported: agent wiring is disabled');
      }
      return {
        namespace: args.organization ? PAYMENTS.namespace : PLATFORM,
        models: [],
      };
    }
    if (failsReads) throw new Error('unavailable: try again');
    if (tool === 'get_info') return { namespaces: { default: PLATFORM } };
    writes.push({ tool, args });
    if (options?.urlElicitation) opensPages.push(tool);
    return answers[tool]?.() ?? { model: { name: 'sonnet' } };
  };
  const describeTool = async (name: string) => {
    tools.push(name);
    const fields = name.startsWith('x_model-manager_')
      ? toolFields[name.replace('x_model-manager_', '')]
      : AGENT_MANAGER_FIELDS;
    if (!fields || (signedOut && name.startsWith('x_model-manager_'))) {
      throw new Error(`Tool not found: ${name}`);
    }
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
    return {
      ok: true,
      json: async () => ({
        items: [...models.map(clusterModel), ...marked.map(markedModel)],
      }),
    };
  };
  const { result } = renderHook(() => useSaveModel('gazelle'), {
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
  return { writes, opensPages, tools, ...outcome } as {
    writes: typeof writes;
    opensPages: string[];
    /** Every tool called or described. */
    tools: string[];
    saved?: unknown;
    error?: Error;
  };
}

beforeEach(() => {
  mockMode = 'apply';
  models = [{ name: 'opus' }];
  failsReads = false;
  wiringDisabled = false;
  mayNotList = false;
  signedOut = false;
  signsIn = false;
  cancelsSignIn = false;
  marked = [];
});

describe('useSaveModel through model-manager', () => {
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

  it('creates a model with the key of another one, unless that is gone', async () => {
    const input = {
      organization: PAYMENTS,
      values: NEW_MODEL,
      existingCredential: { secret: 'tenant-credential-model-a', key: 'token' },
    };
    models = [
      {
        name: 'opus',
        namespace: PAYMENTS.namespace,
        provider: 'Anthropic',
        model: 'claude-opus-4-8',
        accepted: true,
        resolvedRefs: true,
        credentialSecret: 'tenant-credential-model-a',
        credentialKey: 'token',
      },
    ];
    const { writes } = await save(input);
    expect(writes[0].tool).toBe('create_model');
    expect(writes[0].args).toMatchObject({
      credential: { name: 'tenant-credential-model-a', key: 'token' },
    });
    expect(writes[0].args).not.toHaveProperty('requestId');

    models = [];
    const gone = await save(input);
    expect(gone.error?.message).toMatch(/no longer available/);
    expect(gone.writes).toEqual([]);
  });

  it("adds a model without agent-manager's model tools", async () => {
    const { writes, error, tools } = await save({ values: NEW_MODEL });
    expect(error).toBeUndefined();
    expect(writes.map(({ tool }) => tool)).toEqual(['create_model']);
    expect(tools.filter(tool => tool.startsWith('x_agent-manager_'))).toEqual(
      [],
    );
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
    models = [{ name: 'opus' }, { name: 'haiku' }];
    const { writes, saved } = await save({ values: NEW_MODEL });
    expect(writes.map(({ tool }) => tool)).toEqual(['create_model']);
    expect(saved).toEqual({ isDefault: false });
  });

  it('makes the new model the default beside unmarked ones', async () => {
    models = [{ name: 'default-model-config' }];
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

  it.each([
    'already_exists: already exists: create ModelConfig kagent/sonnet: modelconfigs.kagent.dev "sonnet" already exists',
    'conflict: create ModelConfig kagent/sonnet: modelconfigs.kagent.dev "sonnet" already exists',
  ])('says a name taken meanwhile is taken: %s', async refusal => {
    const { error } = await save(
      { values: NEW_MODEL },
      {
        create_model: () => {
          throw new Error(refusal);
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

  it.each(['a new model', 'a change', 'a new key'])(
    'asks a person who is signed out of model-manager to sign in for %s',
    async write => {
      signedOut = true;
      const original = stored(
        { provider: 'Anthropic' },
        PLATFORM,
        'model-manager',
      );
      const values = modelConfigFormValues(original)!;
      const { writes, error } = await save(
        {
          'a new model': { values: NEW_MODEL },
          'a change': { original, values: { ...values, displayName: 'New' } },
          'a new key': { original, values, replaceKey: true },
        }[write]!,
      );
      expect(error).toBeInstanceOf(ModelManagerNotConnectedError);
      expect(writes).toEqual([]);
    },
  );

  it('still asks for the sign-in when the person cancelled it', async () => {
    signedOut = true;
    cancelsSignIn = true;
    const original = stored(
      { provider: 'Anthropic' },
      PLATFORM,
      'model-manager',
    );
    const { writes, error } = await save({
      original,
      values: { ...modelConfigFormValues(original)!, displayName: 'New' },
    });
    expect(error).toBeInstanceOf(ModelManagerNotConnectedError);
    expect(error).toMatchObject({ signInRequired: true });
    expect(writes).toEqual([]);
  });

  it('goes on with the save once the person signed in to model-manager', async () => {
    signedOut = true;
    signsIn = true;
    const original = stored(
      { provider: 'Anthropic' },
      PLATFORM,
      'model-manager',
    );
    const { writes, error } = await save({
      original,
      values: { ...modelConfigFormValues(original)!, displayName: 'New' },
    });
    expect(error).toBeFalsy();
    expect(writes).toEqual([
      { tool: 'update_model', args: { name: 'sonnet', displayName: 'New' } },
    ]);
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

  describe('in mode commit', () => {
    const COMMIT = {
      repository: 'giantswarm/configs',
      pullRequest: 'https://github.com/giantswarm/configs/pull/7',
    };
    const original = stored(
      { provider: 'Anthropic' },
      PAYMENTS.namespace,
      'model-manager',
    );
    const values = modelConfigFormValues(original)!;

    beforeEach(() => {
      mockMode = 'commit';
    });

    it('edits a model model-manager wrote by its pull request', async () => {
      const { writes, opensPages, saved } = await save(
        {
          original,
          organization: PAYMENTS,
          values: { ...values, displayName: 'New' },
        },
        { update_model: () => ({ commit: COMMIT }) },
      );
      expect(writes).toEqual([
        {
          tool: 'update_model',
          args: {
            name: 'sonnet',
            organization: 'payments',
            displayName: 'New',
            mode: 'commit',
          },
        },
      ]);
      expect(opensPages).toEqual(['update_model']);
      expect(saved).toEqual({
        isDefault: false,
        changed: false,
        commit: COMMIT,
      });
    });

    it('replaces only its key by pull request', async () => {
      const { writes, saved } = await save(
        { original, organization: PAYMENTS, values, replaceKey: true },
        { replace_model_key: () => ({ commit: COMMIT }) },
      );
      expect(writes).toEqual([
        {
          tool: 'replace_model_key',
          args: {
            name: 'sonnet',
            organization: 'payments',
            requestId: expect.any(String),
            mode: 'commit',
          },
        },
      ]);
      expect(saved).toMatchObject({ keyReplaced: false, commit: COMMIT });
    });

    it('opens no two pull requests for the file of one model', async () => {
      const { writes, error } = await save({
        original,
        organization: PAYMENTS,
        values: { ...values, displayName: 'New' },
        replaceKey: true,
      });
      expect(error?.message).toMatch(/two pull requests for the same file/);
      expect(writes).toEqual([]);
    });
  });

  it('edits a model for a person who may read and change only that one', async () => {
    mayNotList = true;
    const original = stored({ provider: 'Anthropic' });
    const { writes } = await save({
      original,
      values: { ...modelConfigFormValues(original)!, displayName: 'New' },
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

  it.each(['agent-manager', 'model-manager'])(
    "saves no new endpoint for %s's model where model-manager has none of the model tools",
    async managedBy => {
      const original = stored({ provider: 'Anthropic' }, PLATFORM, managedBy);
      const { writes, error } = await save(
        {
          original,
          values: {
            ...modelConfigFormValues(original)!,
            endpoint: 'https://llm.example.com',
          },
          replaceKey: true,
        },
        {},
        {},
      );
      expect(error?.message).toContain(
        'cannot save an endpoint together with its key',
      );
      expect(writes).toEqual([]);
    },
  );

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
        tool: 'replace_model_key',
        args: {
          name: 'sonnet',
          baseUrl: 'https://llm.example.com',
          requestId: expect.any(String),
        },
      },
      {
        tool: 'update_model',
        args: { name: 'sonnet', displayName: 'Sonnet' },
      },
    ]);

    const cancelled = await save(
      { original, values, replaceKey: true },
      {
        replace_model_key: () => {
          throw new Error('conflict: key entry was cancelled');
        },
      },
    );
    expect(cancelled.error?.name).toBe('KeyNotSavedError');
    expect(cancelled.writes.map(({ tool }) => tool)).toEqual([
      'replace_model_key',
    ]);

    const half = await save(
      { original, values, replaceKey: true },
      {
        update_model: () => {
          throw new Error('unavailable: try again');
        },
      },
    );
    expect(half.error?.message).toMatch(
      /endpoint and its key are saved.*Reload the page.*unavailable/,
    );
  });
});
