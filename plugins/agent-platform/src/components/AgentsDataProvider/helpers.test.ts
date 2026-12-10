import {
  Agent,
  AgentCondition,
  AgentInterface,
  AgentStatus,
  Harness,
  ModelConfig,
  ModelConfigInterface,
  RemoteMCPServer,
  RemoteMCPServerInterface,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import type { InstallationInventoryEntry } from '@giantswarm/backstage-plugin-gs-react';
import type { ServedModel } from '../../lib/serving';
import {
  agentManagerSessionGate,
  getAgentsRefetchInterval,
  resolveModelConfig,
  sortAgentRows,
  toAgentRow,
  describeKagentSwitchedOff,
  selectAgentsInventoryFailure,
  selectKagentMissing,
  selectUnknownPin,
  withPublicAgents,
} from './helpers';
import type { PublicAgentSummary } from '../../lib/publicNamespaces';
import { organizationDirectory } from '../../lib/organizations';

function makeAgent(
  partial: {
    name?: string;
    namespace?: string;
    displayName?: string;
    description?: string;
    /** The `ui.giantswarm.io/tags` annotation as written. */
    tags?: string;
    modelConfig?: string;
    /** The Harness `spec.harnessRef` names; `null` leaves the ref out. */
    harness?: string | null;
    skills?: number;
    /** Bindings to same-namespace RemoteMCPServers, by name. */
    servers?: string[];
    /** The status the controller wrote; none = no status at all. */
    status?: Omit<AgentStatus, 'observedGeneration'>;
    generation?: number;
    observedGeneration?: number;
    creationTimestamp?: string;
  },
  cluster = 'installation-1',
): Agent {
  const {
    name = 'agent-1',
    namespace = 'team-a',
    displayName,
    description,
    tags,
    modelConfig,
    harness = 'kagent',
    skills = 0,
    servers = [],
    status,
    generation = 1,
    observedGeneration = 1,
    creationTimestamp,
  } = partial;

  const json = {
    apiVersion: 'api.kagent.dev/v1alpha3',
    kind: 'Agent',
    metadata: {
      name,
      namespace,
      generation,
      creationTimestamp,
      annotations:
        displayName || tags !== undefined
          ? {
              ...(displayName && {
                'ui.giantswarm.io/display-name': displayName,
              }),
              ...(tags !== undefined && { 'ui.giantswarm.io/tags': tags }),
            }
          : undefined,
    },
    status: status ? { ...status, observedGeneration } : undefined,
    spec: {
      ...(harness !== null && { harnessRef: { name: harness } }),
      template: {
        description,
        modelConfig: modelConfig ? { name: modelConfig } : undefined,
        tools: servers.map(server => ({
          mcp: { server: { kind: 'RemoteMCPServer', name: server } },
        })),
        skills:
          skills > 0
            ? Array.from({ length: skills }, (_, i) => ({
                name: `skill-${i}`,
                source: {
                  git: {
                    url: 'https://github.com/giantswarm/skills',
                    commit: 'a'.repeat(40),
                  },
                },
              }))
            : undefined,
      },
    },
  } as AgentInterface;

  return new Agent(json, cluster);
}

function makeModelConfig(
  partial: {
    name: string;
    namespace?: string;
    displayName?: string;
    model?: string;
  },
  cluster = 'installation-1',
): ModelConfig {
  const {
    name,
    namespace = 'team-a',
    displayName,
    model = 'claude-sonnet-4-6',
  } = partial;

  const json = {
    apiVersion: 'api.kagent.dev/v1alpha3',
    kind: 'ModelConfig',
    metadata: {
      name,
      namespace,
      annotations: displayName
        ? { 'ui.giantswarm.io/display-name': displayName }
        : undefined,
    },
    spec: { model, provider: 'Anthropic' },
  } as ModelConfigInterface;

  return new ModelConfig(json, cluster);
}

/** A carrier RemoteMCPServer, with the toolset header when given. */
function makeCarrier(
  name: string,
  toolset?: string,
  namespace = 'team-a',
  cluster = 'installation-1',
): RemoteMCPServer {
  return new RemoteMCPServer(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'RemoteMCPServer',
      metadata: { name, namespace },
      spec: {
        description: 'gateway',
        url: 'http://muster.agent-platform.svc.cluster.local:8090/mcp',
        headersFrom: toolset
          ? [{ name: 'X-Muster-Toolset', value: toolset }]
          : undefined,
      },
    } as RemoteMCPServerInterface,
    cluster,
  );
}

function condition(
  type: string,
  status: 'True' | 'False' | 'Unknown',
  reason: string,
  message = '',
  ageMs = 0,
  now = Date.parse('2026-07-31T12:00:00Z'),
): AgentCondition {
  return {
    type,
    status,
    reason,
    message,
    lastTransitionTime: new Date(now - ageMs).toISOString(),
  };
}

/** The status the controller writes, `desiredRevision` defaulting to a compiled-and-current one. */
function reported(
  conditions: AgentCondition[],
  extra: Omit<AgentStatus, 'conditions' | 'observedGeneration'> = {},
): Omit<AgentStatus, 'observedGeneration'> {
  return {
    desiredRevision: 'rev-1',
    latestSuccessfulRevision: 'rev-1',
    ...extra,
    conditions,
  };
}

const readyStatus = (ageMs = 0) =>
  reported([
    condition('Accepted', 'True', 'Admitted', '', ageMs),
    condition(
      'Ready',
      'True',
      'RevisionReady',
      'Revision rev-1 is ready',
      ageMs,
    ),
  ]);

describe('toAgentRow', () => {
  it('maps an agent to a plain row', () => {
    const agent = makeAgent({
      name: 'triager',
      namespace: 'sre-team',
      displayName: 'Incident triager',
      description: 'Triages incidents',
      tags: 'sre, incidents',
      modelConfig: 'sonnet-4-6',
      skills: 3,
    });
    const modelConfigs = [
      makeModelConfig({
        name: 'sonnet-4-6',
        namespace: 'sre-team',
        displayName: 'Claude Sonnet 4.6',
      }),
    ];

    expect(toAgentRow(agent, modelConfigs)).toEqual({
      id: 'installation-1/sre-team/triager',
      installation: 'installation-1',
      namespace: 'sre-team',
      name: 'Incident triager',
      technicalName: 'triager',
      description: 'Triages incidents',
      tags: ['sre', 'incidents'],
      model: 'Claude Sonnet 4.6',
      // The display label and the model string are deliberately different
      // fields: only `modelName` matches what the gateway calls the model
      // (`gen_ai_response_model`), so only it can price a session.
      modelName: 'claude-sonnet-4-6',
      modelProvider: 'Anthropic',
      harness: 'kagent',
      skillCount: 3,
      skillIds: Array.from(
        { length: 3 },
        () => 'https://github.com/giantswarm/skills#',
      ),
      skillPins: { 'https://github.com/giantswarm/skills#': 'a'.repeat(40) },
      modelConfigId: 'installation-1/sre-team/sonnet-4-6',
      // No status written by the fixture, so no Harness has reported yet.
      readiness: 'pending',
      readinessMessage: undefined,
      tenant: 'namespace sre-team',
    });
  });

  it('carries the creator agent-manager recorded, for display and filtering', () => {
    const agent = makeAgent({ name: 'triager', namespace: 'org-acme' });
    agent.jsonData.metadata.annotations = {
      'agent-platform.giantswarm.io/created-by': 'ana@acme.example',
    };

    // The organization as agent-manager names the namespace.
    const organizations = organizationDirectory([
      { namespace: 'org-acme', organization: 'acme' },
    ]);
    expect(
      toAgentRow(agent, [], undefined, undefined, undefined, organizations),
    ).toMatchObject({
      tenant: 'acme',
      createdBy: 'ana@acme.example',
    });
  });

  // The platform's namespace is the one the installation's get_info names:
  // `kagent` before the change-over, `public-agents` after it.
  it.each([
    ['kagent', 'public-agents'],
    ['public-agents', 'kagent'],
  ])(
    'names an agent in %s, the platform namespace, Platform, and one in %s a namespace',
    (platform, other) => {
      const directory = organizationDirectory([]);
      const ownerIn = (namespace: string) =>
        toAgentRow(
          makeAgent({ name: 'helper', namespace }),
          [],
          undefined,
          undefined,
          undefined,
          directory,
          platform,
        ).tenant;
      expect(ownerIn(platform)).toBe('Platform');
      expect(ownerIn(other)).toBe(`namespace ${other}`);
    },
  );

  it('names no owner while the installation is read, but an organization it knows', () => {
    const organizations = organizationDirectory([
      { namespace: 'org-acme', organization: 'acme' },
    ]);
    const pendingOwnerIn = (namespace: string) =>
      toAgentRow(
        makeAgent({ name: 'helper', namespace }),
        [],
        undefined,
        undefined,
        undefined,
        organizations,
        undefined,
        true,
      );
    expect(pendingOwnerIn('kagent')).not.toHaveProperty('tenant');
    expect(pendingOwnerIn('org-acme').tenant).toBe('acme');
  });

  it('carries the creator’s name where one is recorded', () => {
    const agent = makeAgent({ name: 'triager', namespace: 'kagent' });
    agent.jsonData.metadata.annotations = {
      'agent-platform.giantswarm.io/created-by': 'ana@acme.example',
      'agent-platform.giantswarm.io/created-by-name': ' Ana Example ',
    };
    expect(toAgentRow(agent, [])).toMatchObject({
      createdBy: 'ana@acme.example',
      createdByName: 'Ana Example',
    });
    expect(toAgentRow(makeAgent({ name: 'plain' }), [])).not.toHaveProperty(
      'createdByName',
    );
  });

  it('carries when the agent was created, for the list’s sort', () => {
    expect(
      toAgentRow(
        makeAgent({ name: 'new', creationTimestamp: '2026-10-30T09:00:00Z' }),
        [],
      ).createdAt,
    ).toBe('2026-10-30T09:00:00Z');
    expect(toAgentRow(makeAgent({ name: 'plain' }), [])).not.toHaveProperty(
      'createdAt',
    );
  });

  it('carries the default workspace by its name, for the session pickers', () => {
    const agent = makeAgent({ name: 'triager', namespace: 'kagent' });
    agent.jsonData.metadata.annotations = {
      'agent-platform.giantswarm.io/default-workspace': 'kagent/platform-mix',
    };
    expect(toAgentRow(agent, []).defaultWorkspace).toBe('platform-mix');
    expect(toAgentRow(makeAgent({ name: 'plain' }), [])).not.toHaveProperty(
      'defaultWorkspace',
    );
  });

  it('carries the default toolchains with their versions, for the session pickers', () => {
    const agent = makeAgent({ name: 'coder', namespace: 'kagent' });
    agent.jsonData.metadata.annotations = {
      'agent-platform.giantswarm.io/default-toolchains': 'go@0.2.0,node',
    };
    expect(toAgentRow(agent, []).defaultToolchains).toEqual([
      { name: 'go', version: '0.2.0' },
      { name: 'node' },
    ]);
    expect(toAgentRow(makeAgent({ name: 'plain' }), [])).not.toHaveProperty(
      'defaultToolchains',
    );
  });

  it('identifies git skills as the catalog does and leaves the others out', () => {
    const agent = makeAgent({ name: 'triager' });
    agent.jsonData.spec!.template!.skills = [
      {
        name: 'triage',
        source: {
          path: 'skills/triage',
          git: { url: 'https://github.com/giantswarm/skills', commit: 'abc' },
        },
      },
      {
        name: 'packaged',
        source: { oci: 'ghcr.io/giantswarm/skill@sha256:abc' },
      },
    ];

    const row = toAgentRow(agent, []);
    expect(row.skillIds).toEqual([
      'https://github.com/giantswarm/skills#skills/triage',
    ]);
    // The pin under the same id, so a skill's page can tell who is behind.
    expect(row.skillPins).toEqual({
      'https://github.com/giantswarm/skills#skills/triage': 'abc',
    });
    expect(row.modelConfigId).toBeUndefined();
  });

  it('identifies a git skill by its canonical repository URL', () => {
    const agent = makeAgent({ name: 'triager' });
    agent.jsonData.spec!.template!.skills = [
      {
        name: 'triage',
        source: {
          path: './skills/triage/',
          git: {
            url: 'https://github.com/GiantSwarm/skills.git',
            commit: 'abc',
          },
        },
      },
    ];

    expect(toAgentRow(agent, []).skillIds).toEqual([
      'https://github.com/giantswarm/skills#skills/triage',
    ]);
  });

  it('carries readiness and the explanation through', () => {
    const agent = makeAgent({
      name: 'triager',
      status: reported(
        [
          condition('Accepted', 'True', 'Admitted'),
          condition('Ready', 'False', 'Compiling', 'Compiling revision rev-2'),
        ],
        { desiredRevision: 'rev-2' },
      ),
    });

    const row = toAgentRow(agent, []);
    expect(row.readiness).toBe('notReady');
    expect(row.readinessMessage).toBe('Compiling revision rev-2');
  });

  it('reports an agent its Harness rejects as failed, with the reason', () => {
    const row = toAgentRow(
      makeAgent({
        name: 'rejected',
        status: reported([
          condition(
            'Accepted',
            'False',
            'Rejected',
            'Harness "kagent" runs no Claude templates',
          ),
        ]),
      }),
      [],
    );

    expect(row.readiness).toBe('failed');
    expect(row.readinessMessage).toBe(
      'Harness "kagent" runs no Claude templates',
    );
  });

  it('carries the Harness the agent runs on', () => {
    expect(toAgentRow(makeAgent({ harness: 'claude-go' }), []).harness).toBe(
      'claude-go',
    );
    expect(
      toAgentRow(makeAgent({ harness: null }), []).harness,
    ).toBeUndefined();
  });

  it('carries the title of the Harness it runs on, once that is read', () => {
    const harness = (name: string, namespace: string, displayName?: string) =>
      new Harness(
        {
          apiVersion: 'api.kagent.dev/v1alpha3',
          kind: 'Harness',
          metadata: {
            name,
            namespace,
            ...(displayName && {
              annotations: { 'ui.giantswarm.io/display-name': displayName },
            }),
          },
          spec: { claude: {}, workload: { image: 'registry.example/h' } },
        } as never,
        'inst-1',
      );
    const agent = makeAgent({ harness: 'claude-go' });
    const namespace = agent.getNamespace();

    expect(
      toAgentRow(agent, [], undefined, undefined, [
        harness('claude-go', 'elsewhere', 'Not this one'),
        harness('claude-go', namespace!),
      ]).harnessTitle,
    ).toBe('Claude Code');
    expect(
      toAgentRow(agent, [], undefined, undefined, [
        harness('claude-go', namespace!, 'Go coder Harness'),
      ]).harnessTitle,
    ).toBe('Go coder Harness');
    expect(toAgentRow(agent, []).harnessTitle).toBeUndefined();
    // Its runtime too, which decides whether a message may carry images.
    expect(
      toAgentRow(agent, [], undefined, undefined, [
        harness('claude-go', namespace!),
      ]).harnessRuntime,
    ).toBe('claude');
    expect(toAgentRow(agent, []).harnessRuntime).toBeUndefined();
  });

  it('carries the Harness warnings', () => {
    const row = toAgentRow(
      makeAgent({
        status: reported([condition('Ready', 'True', 'RevisionReady')], {
          warnings: ['memory tools downgraded'],
        }),
      }),
      [],
    );

    expect(row.warnings).toEqual(['memory tools downgraded']);
  });

  it('uses the resource name and empty description as fallbacks', () => {
    const agent = makeAgent({ name: 'agent-x', displayName: undefined });

    const row = toAgentRow(agent, []);
    expect(row.name).toBe('agent-x');
    expect(row.description).toBe('');
    expect(row.model).toBeUndefined();
    expect(row.skillCount).toBe(0);
  });

  describe('toolset', () => {
    // The header lives on the agent's own carrier, named after the agent.
    it('reads the declared toolset off the carrier named after the agent', () => {
      const agent = makeAgent({ name: 'triager', servers: ['triager'] });

      expect(
        toAgentRow(agent, [], undefined, [
          makeCarrier('triager', 'preset:read-only,server:kubernetes'),
        ]).toolset,
      ).toEqual({
        state: 'declared',
        selectors: ['preset:read-only', 'server:kubernetes'],
        carrier: 'triager',
      });
    });

    it('reports implicit full access when the carrier has no header', () => {
      const agent = makeAgent({ name: 'triager', servers: ['triager'] });

      expect(
        toAgentRow(agent, [], undefined, [makeCarrier('triager')]).toolset,
      ).toEqual({ state: 'implicit-full', carrier: 'triager' });
    });

    it('reports no gateway when no binding reaches it', () => {
      const agent = makeAgent({ name: 'triager', servers: ['grafana'] });

      expect(
        toAgentRow(agent, [], undefined, [makeCarrier('grafana', 'x')]).toolset,
      ).toEqual({ state: 'no-gateway' });
    });

    it('leaves the toolset unresolved when the carrier is missing, and absent without carriers', () => {
      const agent = makeAgent({ name: 'triager', servers: ['triager'] });

      expect(toAgentRow(agent, [], undefined, []).toolset).toEqual({
        state: 'unresolved',
        carrier: 'triager',
      });
      // Only the agent's own namespace counts.
      expect(
        toAgentRow(agent, [], undefined, [
          makeCarrier('triager', 'preset:full', 'elsewhere'),
        ]).toolset,
      ).toEqual({ state: 'unresolved', carrier: 'triager' });
      expect(toAgentRow(agent, []).toolset).toBeUndefined();
    });
  });
});

describe('getAgentsRefetchInterval', () => {
  const BASELINE = 60_000;
  const FAST = 5_000;
  const NOW = Date.parse('2026-07-31T12:00:00Z');

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /** A query whose data is the raw list items for one installation. */
  function query(agents: Agent[]) {
    return {
      state: { data: agents.map(agent => agent.jsonData) },
    } as Parameters<typeof getAgentsRefetchInterval>[0];
  }

  const readyAgent = (name: string, ageMs = 0) =>
    makeAgent({ name, status: readyStatus(ageMs) });

  const notReadyAgent = (name: string, ageMs = 0) =>
    makeAgent({
      name,
      status: reported([
        condition('Accepted', 'True', 'Admitted', '', ageMs),
        condition('Ready', 'False', 'Compiling', '', ageMs),
      ]),
    });

  it('uses the baseline interval when every agent is ready', () => {
    expect(
      getAgentsRefetchInterval(query([readyAgent('a'), readyAgent('b')])),
    ).toBe(BASELINE);
  });

  it('uses the baseline interval for an empty installation', () => {
    expect(getAgentsRefetchInterval(query([]))).toBe(BASELINE);
  });

  it('uses the baseline interval before the first fetch resolves', () => {
    const pending = { state: { data: undefined } } as Parameters<
      typeof getAgentsRefetchInterval
    >[0];

    expect(getAgentsRefetchInterval(pending)).toBe(BASELINE);
  });

  it('polls fast while an agent is still converging', () => {
    expect(
      getAgentsRefetchInterval(query([readyAgent('a'), notReadyAgent('b')])),
    ).toBe(FAST);
  });

  it('polls fast for an agent no Harness has reported on yet', () => {
    const fresh = makeAgent({
      name: 'brand-new',
      creationTimestamp: new Date(NOW - 2_000).toISOString(),
    });

    expect(getAgentsRefetchInterval(query([fresh]))).toBe(FAST);
  });

  // The bound that stops a permanently broken agent pinning its installation to
  // the fast interval forever (which is what kagent's own UI does).
  it('backs off to the baseline for an agent stuck non-ready', () => {
    const stuck = notReadyAgent('stuck', 10 * 60_000);

    expect(getAgentsRefetchInterval(query([stuck]))).toBe(BASELINE);
  });

  // An agent the controller never reported on does not resolve on its own
  // either; once its creation is past the window it stops costing the
  // installation the fast tier.
  it('backs off to the baseline for an agent the controller never reported on', () => {
    const orphan = makeAgent({
      name: 'orphan',
      creationTimestamp: new Date(NOW - 10 * 60_000).toISOString(),
    });

    expect(orphan.getReadiness()).toBe('pending');
    expect(getAgentsRefetchInterval(query([orphan]))).toBe(BASELINE);
  });

  it('still polls fast just inside the converging window', () => {
    const recent = notReadyAgent('recent', 2 * 60_000);

    expect(getAgentsRefetchInterval(query([recent]))).toBe(FAST);
  });

  // Documents a deliberate limit of the age bound: editing a long-broken agent
  // makes it `pending`, but the age basis is still its last *condition*
  // transition, which is old — so the fix is picked up on the baseline (within a
  // minute) rather than immediately. Accepted in exchange for keeping the bound
  // hard: a "pending always polls fast" rule would let a stalled controller
  // fast-poll forever, which is the failure mode this bound exists to prevent.
  it('keeps a long-broken agent on the baseline even after an edit', () => {
    const edited = makeAgent({
      name: 'stuck',
      generation: 2,
      observedGeneration: 1,
      status: reported([
        condition('Accepted', 'True', 'Admitted', '', 10 * 60_000),
        condition('Ready', 'False', 'Compiling', '', 10 * 60_000),
      ]),
    });

    expect(edited.getReadiness()).toBe('pending');
    expect(getAgentsRefetchInterval(query([edited]))).toBe(BASELINE);
  });

  it('ignores a stuck agent when another one is actively converging', () => {
    const stuck = notReadyAgent('stuck', 10 * 60_000);
    const converging = notReadyAgent('converging', 5_000);

    expect(getAgentsRefetchInterval(query([stuck, converging]))).toBe(FAST);
  });
});

describe('sortAgentRows', () => {
  it('orders by installation then display name', () => {
    const rows = [
      toAgentRow(makeAgent({ name: 'b', displayName: 'Beta' }, 'inst-b'), []),
      toAgentRow(makeAgent({ name: 'z', displayName: 'Zeta' }, 'inst-a'), []),
      toAgentRow(makeAgent({ name: 'a', displayName: 'Alpha' }, 'inst-a'), []),
    ];

    expect(sortAgentRows(rows).map(r => `${r.installation}:${r.name}`)).toEqual(
      ['inst-a:Alpha', 'inst-a:Zeta', 'inst-b:Beta'],
    );
  });
});

describe('toAgentRow with a serving resolver', () => {
  const agent = makeAgent({
    name: 'triager',
    namespace: 'sre-team',
    modelConfig: 'qwen',
  });
  const modelConfigs = [
    makeModelConfig({
      name: 'qwen',
      namespace: 'sre-team',
      displayName: 'Qwen 3',
    }),
  ];
  const served: ServedModel = {
    id: 'installation-1/ollama//qwen3:0.6b',
    installation: 'installation-1',
    backend: 'ollama',
    name: 'qwen3:0.6b',
    readiness: 'idle',
    endpointHosts: ['172.21.0.1:11434'],
  };

  it('carries the serving state of the model behind the agent, without the row object', () => {
    const resolve = jest.fn(() => ({
      installation: 'installation-1',
      backend: 'ollama' as const,
      readiness: 'idle' as const,
      name: 'qwen3:0.6b',
      message: 'Downloaded; not loaded.',
      model: served,
    }));

    const row = toAgentRow(agent, modelConfigs, resolve);

    expect(resolve).toHaveBeenCalledWith(modelConfigs[0]);
    expect(row.model).toBe('Qwen 3');
    expect(row.modelServing).toEqual({
      installation: 'installation-1',
      backend: 'ollama',
      readiness: 'idle',
      name: 'qwen3:0.6b',
      message: 'Downloaded; not loaded.',
    });
  });

  it('asks nothing when the ModelConfig is not found, and carries no state when the resolver has none', () => {
    const resolve = jest.fn(() => undefined);

    expect(toAgentRow(agent, [], resolve).modelServing).toBeUndefined();
    expect(resolve).not.toHaveBeenCalled();

    expect(toAgentRow(agent, modelConfigs, resolve).modelServing).toBe(
      undefined,
    );
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('resolves the ModelConfig itself by name and namespace', () => {
    expect(resolveModelConfig(agent, modelConfigs)).toBe(modelConfigs[0]);
    expect(
      resolveModelConfig(agent, [
        makeModelConfig({ name: 'qwen', namespace: 'elsewhere' }),
      ]),
    ).toBeUndefined();
    expect(resolveModelConfig(makeAgent({}), modelConfigs)).toBeUndefined();
  });
});

describe('toAgentRow model fields', () => {
  it('names a person\'s own ChatGPT login "ChatGPT (your subscription)"', () => {
    const chatgpt = new ModelConfig(
      {
        apiVersion: 'api.kagent.dev/v1alpha3',
        kind: 'ModelConfig',
        metadata: { name: 'codex-personal', namespace: 'team-a' },
        spec: {
          provider: 'OpenAI',
          model: 'gpt-5.5',
          openAI: { credentialType: 'chatgptOAuth' },
        },
      } as unknown as ModelConfigInterface,
      'installation-1',
    );
    const row = toAgentRow(
      makeAgent({ name: 'coder', modelConfig: 'codex-personal' }),
      [chatgpt],
    );

    expect(row.model).toBe('ChatGPT (your subscription)');
    expect(row.modelName).toBe('gpt-5.5');
  });

  it('keeps the display label and the model string apart', () => {
    // `model` is for a reader; `modelName` is `spec.model` verbatim, because it
    // has to match the gateway's `gen_ai_response_model` to price anything.
    const row = toAgentRow(
      makeAgent({ name: 'chef', modelConfig: 'anthropic-opus-5' }),
      [
        makeModelConfig({
          name: 'anthropic-opus-5',
          namespace: 'team-a',
          displayName: 'Claude Opus 5',
          model: 'claude-opus-5',
        }),
      ],
    );

    expect(row.model).toBe('Claude Opus 5');
    expect(row.modelName).toBe('claude-opus-5');
  });

  it('labels the model by spec.model when the ModelConfig has no display name', () => {
    // Without the annotation `getDisplayName()` is the resource name
    // (`anthropic-main`), which says nothing about the model.
    const row = toAgentRow(
      makeAgent({ name: 'chef', modelConfig: 'anthropic-main' }),
      [
        makeModelConfig({
          name: 'anthropic-main',
          namespace: 'team-a',
          model: 'claude-sonnet-4-6',
        }),
      ],
    );

    expect(row.model).toBe('claude-sonnet-4-6');
  });

  it('has no model string when the ModelConfig is not in view', () => {
    // A rate must not be guessed from a name we cannot resolve, so this stays
    // undefined and the session strip shows an em dash.
    const row = toAgentRow(
      makeAgent({ name: 'chef', modelConfig: 'somewhere-else' }),
      [],
    );

    expect(row.model).toBe('somewhere-else');
    expect(row.modelName).toBeUndefined();
  });
});

function inventoryEntry(
  installation: string,
  overrides: Partial<InstallationInventoryEntry> & { kagent?: boolean } = {},
): InstallationInventoryEntry {
  const { kagent = true, ...rest } = overrides;
  return {
    installation,
    home: false,
    accessState: 'healthy',
    muted: false,
    probe: 'answered',
    components: { kagent, muster: true, kserve: false, capi: true },
    ...rest,
  };
}

const failedProbe = (name: string) => Object.assign(new Error(name), { name });

describe('selectKagentMissing', () => {
  it('offers another environment when one outside the scope runs kagent', () => {
    expect(
      selectKagentMissing(
        [inventoryEntry('golem'), inventoryEntry('dingo', { kagent: false })],
        'dingo',
      ),
    ).toEqual({ installations: ['dingo'], canChooseAnother: true });
  });

  it('offers none when no environment runs kagent', () => {
    expect(
      selectKagentMissing(
        [
          inventoryEntry('golem', { kagent: false }),
          inventoryEntry('dingo', { kagent: false }),
        ],
        'all',
      ),
    ).toEqual({ installations: ['golem', 'dingo'], canChooseAnother: false });
  });

  it('offers none where the only other kagent environment is out of reach', () => {
    // A signed-out environment is not one the composer can offer agents of.
    expect(
      selectKagentMissing(
        [
          inventoryEntry('golem', { accessState: 'session-expired' }),
          inventoryEntry('dingo', { kagent: false }),
        ],
        'dingo',
      ),
    ).toEqual({ installations: ['dingo'], canChooseAnother: false });
  });

  it('is undefined where the scope runs kagent', () => {
    expect(
      selectKagentMissing(
        [inventoryEntry('golem'), inventoryEntry('dingo', { kagent: false })],
        'golem',
      ),
    ).toBeUndefined();
  });
});

describe('describeKagentSwitchedOff', () => {
  it('says it of one environment', () => {
    expect(describeKagentSwitchedOff(['lab'])).toBe(
      'lab runs kagent but is switched off in Cluster access, so its agents are not read.',
    );
  });

  it('says it of several', () => {
    expect(describeKagentSwitchedOff(['lab', 'dingo'])).toBe(
      'lab, dingo run kagent but are switched off in Cluster access, so their agents are not read.',
    );
  });
});

describe('selectUnknownPin', () => {
  const entries = [inventoryEntry('golem')];

  it('names a pin the inventory does not know', () => {
    expect(selectUnknownPin({ entries, isLoading: false }, 'old-lab')).toBe(
      'old-lab',
    );
  });

  it('names none for a known pin, under All, or before the inventory answers', () => {
    expect(
      selectUnknownPin({ entries, isLoading: false }, 'golem'),
    ).toBeUndefined();
    expect(
      selectUnknownPin({ entries, isLoading: false }, 'all'),
    ).toBeUndefined();
    expect(
      selectUnknownPin({ entries, isLoading: true }, 'old-lab'),
    ).toBeUndefined();
    expect(
      selectUnknownPin({ entries: [], isLoading: false }, 'old-lab'),
    ).toBeUndefined();
  });
});

describe('selectAgentsInventoryFailure', () => {
  const home = inventoryEntry('golem', {
    home: true,
    probe: 'failed',
    error: failedProbe('UnauthorizedError'),
  });
  const other = inventoryEntry('dingo', {
    probe: 'failed',
    error: failedProbe('ForbiddenError'),
  });

  it('names the home environment under All environments', () => {
    expect(
      selectAgentsInventoryFailure(
        { entries: [home, other], home: 'golem' },
        'all',
        { unknownPin: undefined, listsNothing: false },
      ),
    ).toMatchObject({ installation: 'golem', kind: 'unauthorized' });
  });

  it('names another environment only when nothing is listed and nothing can be read', () => {
    const inventory = {
      entries: [inventoryEntry('golem', { home: true, kagent: false }), other],
      home: 'golem',
    };
    expect(
      selectAgentsInventoryFailure(inventory, 'all', {
        unknownPin: undefined,
        listsNothing: false,
      }),
    ).toBeUndefined();
    expect(
      selectAgentsInventoryFailure(inventory, 'all', {
        unknownPin: undefined,
        listsNothing: true,
      }),
    ).toMatchObject({ installation: 'dingo', kind: 'forbidden' });
  });

  it('names none for an unknown pin', () => {
    expect(
      selectAgentsInventoryFailure(
        { entries: [home, other], home: 'golem' },
        'old-lab',
        { unknownPin: 'old-lab', listsNothing: true },
      ),
    ).toBeUndefined();
  });
});

describe('agentManagerSessionGate', () => {
  const availability = (
    presence: string,
    { isLoading = false, isUnavailable = false } = {},
  ) => ({
    presenceOf: () => presence as never,
    isLoading,
    isUnavailable,
  });

  it('blocks where muster runs under its shared identity or lists no agent-manager', () => {
    expect(
      agentManagerSessionGate(availability('sharedIdentity'), 'golem')
        .sessionBlocker,
    ).toMatch(/^Muster on golem has no per-user sign-in in this portal/);
    expect(agentManagerSessionGate(availability('missing'), 'golem')).toEqual({
      sessionBlocker: 'Muster on golem lists no agent-manager.',
    });
  });

  it('holds the agent back while the reads are in flight', () => {
    expect(
      agentManagerSessionGate(
        availability('unknown', { isLoading: true }),
        'golem',
      ),
    ).toEqual({ isSessionPending: true });
  });

  it('leaves a settled unknown to the start, which offers the sign-in', () => {
    expect(agentManagerSessionGate(availability('unknown'), 'golem')).toEqual(
      {},
    );
  });

  it('leaves the agent offered where agent-manager is available, or without the muster plugin', () => {
    expect(agentManagerSessionGate(availability('available'), 'golem')).toEqual(
      {},
    );
    expect(
      agentManagerSessionGate(
        availability('unknown', { isUnavailable: true }),
        'golem',
      ),
    ).toEqual({});
  });
});

describe('withPublicAgents', () => {
  // Opaque names: the owner comes from agent-manager's answers only.
  const owners: Record<string, { organization: string; member: boolean }> = {
    'share-3fa': { organization: 'lumen', member: false },
    'share-91c': { organization: 'payments', member: true },
  };
  const ownerOf = (namespace: string) => owners[namespace];
  const summary = (
    partial: Partial<PublicAgentSummary> & { name: string; namespace: string },
  ): PublicAgentSummary => ({
    organization: owners[partial.namespace].organization,
    ready: true,
    ...partial,
  });

  it('names the organization of a public agent the read holds, once', () => {
    const read = [
      toAgentRow(makeAgent({ name: 'guide', namespace: 'share-3fa' }), []),
      toAgentRow(makeAgent({ name: 'helper', namespace: 'team-a' }), []),
    ];
    const rows = withPublicAgents(
      read,
      'installation-1',
      [summary({ name: 'guide', namespace: 'share-3fa' })],
      ownerOf,
    );
    expect(
      rows.map(row => [row.id, row.tenant, row.publicOwner?.organization]),
    ).toEqual([
      ['installation-1/share-3fa/guide', 'lumen', 'lumen'],
      ['installation-1/team-a/helper', 'namespace team-a', undefined],
    ]);
  });

  it('joins a public agent the read does not hold, from its summary', () => {
    const [row] = withPublicAgents(
      [],
      'installation-1',
      [
        summary({
          name: 'triage',
          namespace: 'share-91c',
          displayName: 'Triage desk',
          toolset: ['preset:read-only'],
          ready: null,
          defaultWorkspace: 'share-91c/notes',
          defaultToolchains: ['go@0.1.0'],
        }),
      ],
      ownerOf,
    );
    expect(row).toMatchObject({
      id: 'installation-1/share-91c/triage',
      name: 'Triage desk',
      technicalName: 'triage',
      tenant: 'payments',
      publicOwner: { organization: 'payments' },
      readiness: 'pending',
      defaultWorkspace: 'notes',
      defaultToolchains: [{ name: 'go', version: '0.1.0' }],
      toolset: {
        state: 'declared',
        selectors: ['preset:read-only'],
        carrier: 'triage',
      },
    });
  });

  it.each([
    [
      'no toolset but muster bound',
      { implicitFullAccess: true },
      { state: 'implicit-full' },
    ],
    ['no toolset and no muster', {}, { state: 'no-gateway' }],
  ])('says a summary with %s as its toolset', (_case, fields, toolset) => {
    const [row] = withPublicAgents(
      [],
      'installation-1',
      [summary({ name: 'guide', namespace: 'share-3fa', ...fields })],
      ownerOf,
    );
    expect(row.toolset).toMatchObject(toolset);
  });
});
