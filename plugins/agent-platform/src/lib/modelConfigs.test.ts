import {
  ModelConfig,
  ModelConfigInterface,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  INITIAL_MODEL_CONFIG_FORM,
  isListenerRouted,
  modelConfigFieldErrors,
  modelNameError,
  modelConfigFormChanged,
  isEditOwnerUndecided,
  modelConfigEditOwner,
  modelConfigFormValues,
  modelConfigOwner,
  ModelConfigFormValues,
  modelOrganizationOf,
  modelPlaceArguments,
  providerName,
  providersFor,
  serviceAccountKeyError,
  serviceAccountKeySummary,
  validateModelConfigForm,
} from './modelConfigs';
import {
  organizationDirectory,
  type OrganizationListing,
} from './organizations';

// The organization agent-manager names `org-acme` as; the namespace's name
// says nothing.
const directory = organizationDirectory([
  { namespace: 'org-acme', organization: 'acme' },
]);

/** acme's public namespace, as `list_organizations` names it. */
const ACME_PUBLIC = 'acme-shared-x7k2q';

/** The person's organizations: acme, with its public namespace. */
const PUBLIC_LISTING: OrganizationListing = {
  organizations: [
    {
      name: 'acme',
      namespace: 'org-acme',
      publicNamespace: ACME_PUBLIC,
      permissions: { manage: false, member: true },
    },
  ],
};

const CLUSTER = 'gazelle';

describe('modelNameError', () => {
  it.each(['a', 'a'.repeat(63), 'model-1'])('accepts %s', name =>
    expect(modelNameError(name)).toBeUndefined(),
  );
  it.each(['', ' ', 'a'.repeat(64), '-model', 'model-', 'Model', 'model.name'])(
    'rejects %s',
    name => expect(modelNameError(name)).toBeDefined(),
  );
});

function makeModelConfig(
  overrides: {
    metadata?: Partial<ModelConfigInterface['metadata']>;
    spec?: ModelConfigInterface['spec'];
  } = {},
): ModelConfig {
  return new ModelConfig(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'ModelConfig',
      metadata: { name: 'qwen3', namespace: 'kagent', ...overrides.metadata },
      spec: overrides.spec ?? {
        provider: 'OpenAI',
        model: 'qwen3-8-27b',
        apiKeySecret: 'kagent-qwen3',
        apiKeySecretKey: 'OPENAI_API_KEY',
        openAI: { baseUrl: 'https://vllm.example.test/v1' },
      },
    } as ModelConfigInterface,
    CLUSTER,
  );
}

function values(
  overrides: Partial<ModelConfigFormValues> = {},
): ModelConfigFormValues {
  return {
    ...INITIAL_MODEL_CONFIG_FORM,
    displayName: 'Qwen 3',
    name: 'qwen3',
    model: 'qwen3-8-27b',
    ...overrides,
  };
}

describe('validateModelConfigForm', () => {
  it('accepts a custom endpoint with ordinary query parameters', () => {
    expect(
      modelConfigFieldErrors(
        values({
          endpoint: 'https://models.example/v1?api-version=2026-01-01',
        }),
      ).endpoint,
    ).toBeUndefined();
  });

  it.each([
    'https://user:synthetic-value@models.example/v1',
    'https://models.example/v1?api_key=synthetic-value',
    'https://models.example/v1?%61pi_key=synthetic-value',
    'https://models.example/v1?api_key_synthetic-value',
    'https://models.example/v1?safe=value;api_key=synthetic-value',
    'https://models.example/v1#synthetic-value',
  ])(
    'keeps credential-bearing endpoints on the endpoint field: %s',
    endpoint => {
      expect(modelConfigFieldErrors(values({ endpoint })).endpoint).toMatch(
        /credential/i,
      );
    },
  );

  it.each(['Gemini', 'AnthropicVertexAI', 'GeminiVertexAI'] as const)(
    'does not validate a hidden endpoint for %s',
    provider => {
      expect(
        modelConfigFieldErrors(
          values({
            provider,
            endpoint: 'not a URL',
            projectID: 'vertex-test',
            location: 'eu',
          }),
        ).endpoint,
      ).toBeUndefined();
    },
  );

  it('accepts a complete OpenAI form', () => {
    expect(validateModelConfigForm(values())).toEqual([]);
  });

  it('requires a DNS-label name', () => {
    expect(validateModelConfigForm(values({ name: '' }))).toContainEqual(
      expect.stringContaining('Enter a technical name.'),
    );
    expect(validateModelConfigForm(values({ name: 'Qwen_3' }))).toContainEqual(
      expect.stringContaining('lowercase'),
    );
  });

  it('takes the name of an existing model as it is', () => {
    expect(
      validateModelConfigForm(values({ name: 'sonnet.prod' }), {
        isEdit: true,
      }),
    ).toEqual([]);
  });

  it('requires the model id', () => {
    expect(validateModelConfigForm(values({ model: ' ' }))).toContainEqual(
      expect.stringContaining('Enter the model id.'),
    );
  });

  it('rejects a non-URL endpoint', () => {
    expect(
      validateModelConfigForm(values({ endpoint: 'vllm.example.test' })),
    ).toContainEqual(expect.stringContaining('http://'));
  });

  it('takes a new http:// endpoint only for a model without a key', () => {
    const endpoint = 'http://vllm.models:8000/v1';
    expect(modelConfigFieldErrors(values({ endpoint })).endpoint).toMatch(
      /^Enter an https:/,
    );
    expect(
      modelConfigFieldErrors(values({ endpoint, noCredential: true })).endpoint,
    ).toBeUndefined();
    expect(
      modelConfigFieldErrors(values({ endpoint }), {
        isEdit: true,
        original: values({ endpoint }),
      }).endpoint,
    ).toBeUndefined();
  });

  it('requires an endpoint for an OpenAI model without a key', () => {
    expect(
      modelConfigFieldErrors(values({ noCredential: true, endpoint: '' }))
        .endpoint,
    ).toMatch(/^Enter the endpoint/);
  });

  it('saves a ChatGPT subscription model, which has no key and no endpoint', () => {
    const original = values({ noCredential: true, endpoint: '' });
    expect(
      modelConfigFieldErrors(
        { ...original, displayName: 'Renamed' },
        { isEdit: true, original },
      ).endpoint,
    ).toBeUndefined();
  });

  it('requires the display name on create only', () => {
    // The technical name is filled in from it on create; an existing model
    // made with kubectl may have none and stays saveable as it is.
    expect(
      modelConfigFieldErrors(values({ displayName: ' ' })).displayName,
    ).toBe('Enter a name for the model.');
    expect(
      modelConfigFieldErrors(values({ displayName: '' }), { isEdit: true }),
    ).toEqual({});
  });
});

describe('modelConfigFormValues', () => {
  it('prefills from an existing CR with the key always blank', () => {
    expect(
      modelConfigFormValues(
        makeModelConfig({
          metadata: {
            name: 'qwen3',
            namespace: 'kagent',
            annotations: { 'ui.giantswarm.io/display-name': 'Qwen 3' },
          },
          spec: {
            provider: 'OpenAI',
            model: 'qwen3-8-27b',
            openAI: { baseUrl: 'https://vllm.example.test/v1' },
            tls: { disableVerify: true },
          },
        }),
      ),
    ).toEqual({
      name: 'qwen3',
      noCredential: true,
      displayName: 'Qwen 3',
      provider: 'OpenAI',
      model: 'qwen3-8-27b',
      endpoint: 'https://vllm.example.test/v1',
      projectID: '',
      location: '',
      insecureSkipTlsVerify: true,
      // No token limit stored, no caching on OpenAI.
      maxTokens: undefined,
      promptCaching: false,
      cacheTTL: '5m',
    });
  });

  it('returns undefined for providers the form does not speak', () => {
    expect(
      modelConfigFormValues(
        makeModelConfig({
          spec: { provider: 'Bedrock', model: 'claude-sonnet' },
        }),
      ),
    ).toBeUndefined();
  });
});

describe('modelConfigFormChanged', () => {
  it('sees a changed field or an entered key, nothing else', () => {
    const initial = values({});
    expect(modelConfigFormChanged({ ...initial }, initial)).toBe(false);
    // Whitespace around a value is not a change.
    expect(
      modelConfigFormChanged({ ...initial, model: ' qwen3-8-27b ' }, initial),
    ).toBe(false);
    expect(
      modelConfigFormChanged({ ...initial, model: 'qwen3-32b' }, initial),
    ).toBe(true);
    expect(
      modelConfigFormChanged(
        { ...initial, insecureSkipTlsVerify: true },
        initial,
      ),
    ).toBe(true);
  });
});

describe('modelConfigOwner', () => {
  it.each([
    [
      'Helm-rendered (chart default)',
      { 'app.kubernetes.io/managed-by': 'Helm' },
      'Helm',
    ],
    [
      'Flux HelmRelease-rendered',
      { 'helm.toolkit.fluxcd.io/name': 'agent-platform' },
      'Helm',
    ],
    [
      'Flux Kustomization-applied',
      { 'kustomize.toolkit.fluxcd.io/name': 'models' },
      'Flux',
    ],
    [
      'agentlab-owned',
      { 'app.kubernetes.io/managed-by': 'agentlab' },
      'agentlab',
    ],
  ])('%s is tool-owned', (_case, labels, owner) => {
    expect(modelConfigOwner(makeModelConfig({ metadata: { labels } }))).toBe(
      owner,
    );
  });

  it('treats portal-created and hand-applied CRs as writable', () => {
    expect(
      modelConfigOwner(
        makeModelConfig({
          metadata: {
            labels: { 'app.kubernetes.io/managed-by': 'giantswarm-backstage' },
          },
        }),
      ),
    ).toBeUndefined();
    expect(modelConfigOwner(makeModelConfig())).toBeUndefined();
  });
});

describe("an Organization's model", () => {
  it('asks for a display name, as every new model does', () => {
    expect(
      modelConfigFieldErrors(values({ displayName: '', name: '' }), {
        isEdit: false,
        routed: true,
      }),
    ).toEqual({
      displayName: 'Enter a name for the model.',
      name: 'Enter a technical name.',
    });
  });

  it('refuses a Google Cloud project name in place of its ID', () => {
    const vertex = (projectID: string) =>
      modelConfigFieldErrors(
        values({
          provider: 'GeminiVertexAI',
          model: 'gemini-2.5-pro',
          location: 'europe-west4',
          projectID,
        }),
        { isEdit: false, routed: true },
      ).projectID;
    expect(vertex('my-project-123456')).toBeUndefined();
    expect(vertex('foo. br')).toMatch(/project ID/);
    expect(vertex('Foo-Bar-1')).toMatch(/project ID/);
    expect(vertex('short')).toMatch(/project ID/);
  });

  it('is edited through agent-manager when agent-manager wrote it', () => {
    const written = (namespace: string) =>
      makeModelConfig({
        metadata: {
          namespace,
          labels: { 'app.kubernetes.io/managed-by': 'agent-manager' },
        },
      });
    expect(
      modelConfigEditOwner(written('org-acme'), {
        directory,
        listing: undefined,
        platform: 'kagent',
      }),
    ).toBe(undefined);
  });

  it('is edited through model-manager when it wrote it, unless a serving backend owns it', () => {
    const editOwner = (labels: Record<string, string>) =>
      modelConfigEditOwner(
        makeModelConfig({
          metadata: {
            namespace: 'kagent',
            labels: {
              'app.kubernetes.io/managed-by': 'model-manager',
              ...labels,
            },
          },
        }),
        { directory, listing: undefined, platform: 'kagent' },
      );
    expect(editOwner({})).toBeUndefined();
    expect(editOwner({ 'model-manager.giantswarm.io/backend': 'kserve' })).toBe(
      'model-manager',
    );
  });

  // The installation's models are in the platform's namespace its
  // `get_info` names: `kagent` before the change-over, `public-agents`
  // after it. agent-manager's write in the other one is no model of the
  // installation, so it stays agent-manager's; while none is named, so are
  // both.
  it.each([
    ['kagent', 'public-agents'],
    ['public-agents', 'kagent'],
  ])(
    "edits the installation's models through agent-manager in %s, not in %s",
    (platform, other) => {
      const written = (namespace: string) =>
        makeModelConfig({
          metadata: {
            namespace,
            labels: { 'app.kubernetes.io/managed-by': 'agent-manager' },
          },
        });
      expect(
        modelConfigEditOwner(written(platform), {
          directory,
          listing: undefined,
          platform,
        }),
      ).toBeUndefined();
      expect(
        modelConfigEditOwner(written(other), {
          directory,
          listing: undefined,
          platform,
        }),
      ).toBe('agent-manager');
      expect(
        modelConfigEditOwner(written(platform), {
          directory,
          listing: undefined,
          platform: undefined,
        }),
      ).toBe('agent-manager');
    },
  );

  it("holds the edit owner of agent-manager's model outside the organizations while no platform namespace is named", () => {
    const written = (namespace: string, managedBy = 'agent-manager') =>
      makeModelConfig({
        metadata: {
          namespace,
          labels: { 'app.kubernetes.io/managed-by': managedBy },
        },
      });
    const undecided = (
      namespace: string,
      platform?: string,
      managedBy?: string,
    ) =>
      isEditOwnerUndecided(
        written(namespace, managedBy),
        directory,
        platform,
        PUBLIC_LISTING,
      );
    expect(undecided('kagent')).toBe(true);
    expect(undecided('kagent', 'kagent')).toBe(false);
    expect(undecided('org-acme')).toBe(false);
    expect(undecided(ACME_PUBLIC)).toBe(false);
    expect(undecided('kagent', undefined, 'agentlab')).toBe(false);
  });

  it('goes through the listener in organization namespaces and their public namespaces only', () => {
    const routed = (namespace: string) =>
      isListenerRouted(namespace, directory, PUBLIC_LISTING);
    expect(routed('org-acme')).toBe(true);
    expect(routed(ACME_PUBLIC)).toBe(true);
    expect(routed('kagent')).toBe(false);
    expect(routed('org-')).toBe(false);
  });

  it('is offered the providers the listener can serve', () => {
    expect(providersFor('org-acme', directory, undefined)).toEqual([
      'Anthropic',
      'OpenAI',
      'AnthropicVertexAI',
      'GeminiVertexAI',
    ]);
    expect(providersFor('kagent', directory, undefined)).toContain(
      'AnthropicVertexAI',
    );
  });
});

describe("a model of an organization's public namespace", () => {
  const model = (namespace: string, labels: Record<string, string>) =>
    makeModelConfig({ metadata: { namespace, labels } });
  const byAgentManager = { 'app.kubernetes.io/managed-by': 'agent-manager' };
  const fromGit = {
    'kustomize.toolkit.fluxcd.io/name': 'acme',
    ...byAgentManager,
  };

  it('is its organization’s, by the name and public, as list_organizations names it', () => {
    expect(modelOrganizationOf(ACME_PUBLIC, directory, PUBLIC_LISTING)).toEqual(
      {
        namespace: ACME_PUBLIC,
        organization: 'acme',
        public: true,
        publicOwner: { organization: 'acme', member: true },
      },
    );
    expect(
      modelPlaceArguments(
        modelOrganizationOf(ACME_PUBLIC, directory, PUBLIC_LISTING),
      ),
    ).toEqual({ organization: 'acme', public: true });
    // The organization namespace goes by the name alone.
    expect(
      modelPlaceArguments(
        modelOrganizationOf('org-acme', directory, PUBLIC_LISTING),
      ),
    ).toEqual({ organization: 'acme' });
  });

  it.each([
    ['agent-manager wrote', byAgentManager, 'apply'],
    ['Flux applies from the organization in mode commit', fromGit, 'commit'],
  ] as const)(
    'is edited through agent-manager when %s it',
    (_case, labels, contentMode) => {
      expect(
        modelConfigEditOwner(model(ACME_PUBLIC, labels), {
          directory,
          listing: PUBLIC_LISTING,
          platform: 'kagent',
          contentMode,
        }),
      ).toBeUndefined();
    },
  );

  // A namespace list_organizations does not name as the public namespace of
  // one of the person's organizations is none, whatever its name says.
  it.each([
    ["named like acme's public namespace", 'org-acme-public', PUBLIC_LISTING],
    ['while the organizations are read', ACME_PUBLIC, undefined],
  ] as const)(
    'is no organization’s in a namespace %s',
    (_case, namespace, listing) => {
      expect(
        modelOrganizationOf(namespace, directory, listing),
      ).toBeUndefined();
      expect(isListenerRouted(namespace, directory, listing)).toBe(false);
      expect(
        modelConfigEditOwner(model(namespace, byAgentManager), {
          directory,
          listing,
          platform: 'kagent',
        }),
      ).toBe('agent-manager');
    },
  );
});

describe('the default mark on create', () => {});

describe('Vertex AI', () => {
  function serviceAccountKey(overrides: Record<string, unknown> = {}) {
    return JSON.stringify({
      type: 'service_account',
      project_id: 'my-project-123',
      private_key_id: 'abc',
      private_key: 'not-a-key',
      client_email: 'kagent@my-project-123.iam.gserviceaccount.com',
      token_uri: 'https://oauth2.googleapis.com/token',
      ...overrides,
    });
  }

  function vertex(
    overrides: Partial<ModelConfigFormValues> = {},
  ): ModelConfigFormValues {
    return values({
      provider: 'AnthropicVertexAI',
      name: 'sonnet-vertex',
      model: 'claude-sonnet-4-5@20250929',
      projectID: 'my-project-123',
      location: 'europe-west4',
      ...overrides,
    });
  }

  describe('serviceAccountKeyError', () => {
    it('accepts a service account key', () => {
      expect(serviceAccountKeyError(serviceAccountKey())).toBeUndefined();
    });

    it('leaves a key of another project to agent-manager, which accepts it with a note', () => {
      expect(
        serviceAccountKeyError(serviceAccountKey({ project_id: 'central-sa' })),
      ).toBeUndefined();
    });

    it('accepts a key without token_uri, as kagent does', () => {
      expect(
        serviceAccountKeyError(serviceAccountKey({ token_uri: undefined })),
      ).toBeUndefined();
    });

    it.each([
      ['not JSON', 'sk-ant-123', 'This file is not a JSON key'],
      ['a JSON array', '[]', 'This file is not a JSON key'],
      [
        'another kind of credential',
        serviceAccountKey({ type: 'authorized_user' }),
        'This file is not a service account key',
      ],
      [
        'a key naming no project',
        serviceAccountKey({ project_id: undefined }),
        'This key names no project',
      ],
      [
        'a token endpoint other than Google’s',
        serviceAccountKey({ token_uri: 'https://evil.example.com/token' }),
        'https://oauth2.googleapis.com',
      ],
      [
        'Google’s token endpoint over plain HTTP',
        serviceAccountKey({ token_uri: 'http://oauth2.googleapis.com/token' }),
        'https://oauth2.googleapis.com',
      ],
    ])('rejects %s', (_, raw, message) => {
      expect(serviceAccountKeyError(raw)).toContain(message);
    });
  });

  describe('serviceAccountKeySummary', () => {
    it('names the project and the account, nothing secret', () => {
      expect(serviceAccountKeySummary(serviceAccountKey())).toEqual({
        projectID: 'my-project-123',
        clientEmail: 'kagent@my-project-123.iam.gserviceaccount.com',
      });
    });

    it.each(['sk-ant-123', '[]', 'null'])('reads nothing from %s', raw => {
      expect(serviceAccountKeySummary(raw)).toBeUndefined();
    });
  });

  describe('modelConfigFieldErrors', () => {
    it('accepts a complete form', () => {
      expect(modelConfigFieldErrors(vertex())).toEqual({});
    });

    it.each(['global', 'us', 'eu', 'europe-west4', 'us-central1'])(
      'accepts the location %s',
      location => {
        expect(modelConfigFieldErrors(vertex({ location })).location).toBe(
          undefined,
        );
      },
    );

    it.each(['Europe', 'europe-west4-a', 'europe west4'])(
      'rejects the location %s',
      location => {
        expect(modelConfigFieldErrors(vertex({ location })).location).toMatch(
          /^Enter global, us, eu or a region/,
        );
      },
    );

    it('does not check the project an edit keeps', () => {
      const original = vertex({ projectID: 'example.com:models' });
      expect(modelConfigFieldErrors(original).projectID).toBeDefined();
      expect(
        modelConfigFieldErrors(
          { ...original, location: 'global' },
          { isEdit: true, original },
        ),
      ).toEqual({});
    });

    it('keeps the stored key on an edit of the same project', () => {
      const original = vertex({});
      expect(
        modelConfigFieldErrors(
          vertex({
            location: 'global',
            provider: 'GeminiVertexAI',
          }),
          { isEdit: true, original },
        ),
      ).toEqual({});
    });
  });

  it('prefills the form from the CR, and offers no edit for unsupported ones', () => {
    const modelConfig = makeModelConfig({
      spec: {
        provider: 'GeminiVertexAI',
        model: 'gemini-2.5-pro',
        apiKeySecret: 'kagent-qwen3',
        apiKeySecretKey: 'GOOGLE_APPLICATION_CREDENTIALS',
        geminiVertexAI: { projectID: 'my-project-123', location: 'us' },
      },
    });
    expect(modelConfigFormValues(modelConfig)).toMatchObject({
      provider: 'GeminiVertexAI',
      projectID: 'my-project-123',
      location: 'us',
      endpoint: '',
    });
  });

  it('counts a project or location edit as a change', () => {
    const initial = vertex({});
    expect(modelConfigFormChanged(initial, initial)).toBe(false);
    expect(
      modelConfigFormChanged({ ...initial, location: 'global' }, initial),
    ).toBe(true);
    expect(
      modelConfigFormChanged({ ...initial, projectID: 'new-project' }, initial),
    ).toBe(true);
  });
});

describe('providerName', () => {
  it('names a provider as the form does, without its qualifier', () => {
    expect(providerName('OpenAI')).toBe('OpenAI');
    expect(providerName('GeminiVertexAI')).toBe('Gemini on Vertex AI');
  });

  it('names the providers the form does not speak, and leaves others as they are', () => {
    expect(providerName('Bedrock')).toBe('Amazon Bedrock');
    expect(providerName('SAPAICore')).toBe('SAP AI Core');
    expect(providerName('vLLM')).toBe('vLLM');
  });
});
