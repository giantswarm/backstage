import type { AgentRow } from '../components/AgentsDataProvider';
import type { ModelRow } from '../components/ModelsTable';
import {
  agentHarnesses,
  agentsByModel,
  agentsBySkill,
  agentStatus,
  harnessLabel,
  MISSING_KEY_DETAIL,
  modelStatus,
  reportedModelStatus,
  STALE_MODEL_DETAIL,
  rankSkills,
  searchAgents,
  searchModels,
  searchSkills,
  sortAgents,
  usedByCell,
  usedByLabel,
} from './customize';
import type { DiscoveredSkill } from './skills';

function agent(overrides: Partial<AgentRow> = {}): AgentRow {
  return {
    id: 'golem/support/triage',
    installation: 'golem',
    namespace: 'support',
    name: 'Support triage',
    technicalName: 'triage',
    description: 'Sorts tickets',
    tags: [],
    skillCount: 0,
    readiness: 'ready',
    ...overrides,
  };
}

function model(overrides: Partial<ModelRow> = {}): ModelRow {
  return {
    id: 'golem/support/sonnet',
    installation: 'golem',
    name: 'sonnet',
    namespace: 'support',
    displayName: 'Sonnet 4.5',
    provider: 'Anthropic',
    model: 'claude-sonnet-4-5',
    endpoint: '',
    readiness: 'accepted',
    ...overrides,
  };
}

function skill(name: string, path = name): DiscoveredSkill {
  return {
    name,
    description: `About ${name}`,
    repoUrl: 'https://github.com/giantswarm/skills',
    path,
    ref: 'main',
    commit: 'abc',
  };
}

describe('agentStatus', () => {
  it('uses the readiness label and its tone', () => {
    expect(agentStatus(agent())).toEqual({ label: 'Ready', tone: 'success' });
    expect(agentStatus(agent({ readiness: 'failed' }))).toEqual({
      label: 'Failed',
      tone: 'danger',
    });
  });

  it('says when nothing answers for the model', () => {
    expect(
      agentStatus(
        agent({
          modelServing: {
            installation: 'golem',
            backend: 'ollama',
            readiness: 'notServing',
            name: 'qwen',
            message: 'gone',
          },
        }),
      ),
    ).toEqual({ label: 'Model not serving', tone: 'warning' });
  });
});

describe('modelStatus', () => {
  it('reads the ModelConfig verdict first', () => {
    expect(modelStatus(model({ readiness: 'notAccepted' }))).toEqual({
      label: 'Not accepted',
      tone: 'danger',
    });
    expect(modelStatus(model({ readiness: 'pending' }))).toEqual({
      label: 'Pending',
      tone: 'neutral',
    });
  });

  it('names a failure by the condition that failed', () => {
    expect(
      modelStatus(
        model({ readiness: 'notAccepted', failedCondition: 'Accepted' }),
      ).label,
    ).toBe('Not accepted');
    // kagent accepted the settings but cannot find the key Secret.
    expect(
      modelStatus(
        model({ readiness: 'notAccepted', failedCondition: 'ResolvedRefs' }),
      ),
    ).toEqual({ label: 'Incomplete', tone: 'danger' });
  });

  it('says a stale model is Pending because its change is not reconciled yet', () => {
    expect(
      modelStatus(
        model({
          readiness: 'pending',
          isStale: true,
          readinessMessage: 'Secret support/old-key not found',
        }),
      ),
    ).toEqual({
      label: 'Pending',
      tone: 'neutral',
      detail: STALE_MODEL_DETAIL,
    });
  });

  it("carries the controller's message as the verdict's detail", () => {
    expect(
      modelStatus(
        model({
          readiness: 'notAccepted',
          readinessMessage: 'Secret kagent/openai-key not found',
        }),
      ),
    ).toEqual({
      label: 'Not accepted',
      tone: 'danger',
      detail: 'Secret kagent/openai-key not found',
    });
  });

  it('reports accepted configuration without claiming provider access', () => {
    expect(modelStatus(model())).toEqual({
      label: 'Configured',
      tone: 'success',
      detail: 'Settings accepted. Provider access has not been tested.',
    });
    expect(modelStatus(model({ apiKeySecret: 'provider-key' }))).toEqual({
      label: 'Configured',
      tone: 'success',
      detail:
        'Settings accepted and the key Secret was found. The key itself has not been tested.',
    });
  });

  it('preserves the serving verdict when it is available', () => {
    const servedBy = {
      installation: 'golem',
      backend: 'kserve' as const,
      name: 'qwen',
      message: '',
    };
    expect(
      modelStatus(model({ servedBy: { ...servedBy, readiness: 'ready' } })),
    ).toEqual({
      label: 'Ready',
      tone: 'success',
    });
    expect(
      modelStatus(
        model({ servedBy: { ...servedBy, readiness: 'notServing' } }),
      ),
    ).toEqual({ label: 'Not serving', tone: 'warning' });
    expect(
      modelStatus(model({ servedBy: { ...servedBy, readiness: 'idle' } })),
    ).toEqual({ label: 'Idle', tone: 'neutral' });
    expect(
      modelStatus(model({ servedBy: { ...servedBy, readiness: 'starting' } }))
        .label,
    ).toBe('Starting');
  });
});

describe('reportedModelStatus', () => {
  it.each([
    {
      reported: { accepted: true, resolvedRefs: true },
      label: 'Configured',
    },
    {
      reported: { accepted: true, resolvedRefs: false, message: 'accepted' },
      label: 'Incomplete',
      detail: MISSING_KEY_DETAIL,
    },
    {
      reported: {
        accepted: false,
        resolvedRefs: false,
        message: 'unsupported provider',
      },
      label: 'Not accepted',
      detail: 'unsupported provider',
    },
    { reported: { accepted: true, resolvedRefs: null }, label: 'Pending' },
    { reported: { accepted: null, resolvedRefs: null }, label: 'Pending' },
    // An agent-manager older than `resolvedRefs` reports `accepted` alone.
    { reported: { accepted: true }, label: 'Configured' },
    { reported: { accepted: null }, label: 'Pending' },
  ])(
    'reads $reported as $label',
    ({
      reported,
      label,
      detail,
    }: {
      reported: Parameters<typeof reportedModelStatus>[0];
      label: string;
      detail?: string;
    }) => {
      expect(reportedModelStatus(reported)).toMatchObject({
        label,
        ...(detail && { detail }),
      });
    },
  );
});

describe('usage', () => {
  const agents = [
    agent({
      id: 'a',
      modelConfigId: 'golem/support/sonnet',
      skillIds: [
        'https://github.com/giantswarm/skills#triage',
        'https://github.com/giantswarm/skills#triage',
      ],
    }),
    agent({
      id: 'b',
      modelConfigId: 'golem/support/sonnet',
      skillIds: ['https://github.com/giantswarm/skills#notes'],
    }),
    agent({ id: 'c' }),
  ];

  it('counts the agents per model', () => {
    expect(agentsByModel(agents).get('golem/support/sonnet')).toBe(2);
  });

  it('counts an agent once per skill', () => {
    const usage = agentsBySkill(agents);
    expect(usage.get('https://github.com/giantswarm/skills#triage')).toBe(1);
    expect(usage.get('https://github.com/giantswarm/skills#notes')).toBe(1);
  });

  it('ranks the most used skills first, then by name', () => {
    const usage = new Map([['https://github.com/giantswarm/skills#notes', 3]]);
    expect(
      rankSkills([skill('zeta'), skill('alpha'), skill('notes')], usage).map(
        s => s.name,
      ),
    ).toEqual(['notes', 'alpha', 'zeta']);
  });

  it('words the usage', () => {
    expect(usedByLabel(0)).toBe('Not used yet');
    expect(usedByLabel(1)).toBe('Used by 1 agent');
    expect(usedByLabel(3)).toBe('Used by 3 agents');
  });

  it('counts the agents under a Used by header, a dash for none', () => {
    expect(usedByCell(0, 'model')).toEqual({
      label: '–',
      title: 'No agent uses this model',
    });
    expect(usedByCell(1, 'model')).toEqual({ label: '1 agent' });
    expect(usedByCell(3, 'skill')).toEqual({ label: '3 agents' });
  });
});

describe('search', () => {
  it('searches what a reader looks things up by', () => {
    expect(searchAgents([agent()], 'TICKETS')).toHaveLength(1);
    expect(searchAgents([agent()], 'nothing')).toHaveLength(0);
    const onCodex = agent({ harness: 'codex', harnessTitle: 'Codex CLI' });
    expect(searchAgents([onCodex], 'codex')).toHaveLength(1);
    expect(searchAgents([onCodex], 'cli')).toHaveLength(1);
    const tagged = agent({ tags: ['util', 'marketing'] });
    expect(searchAgents([tagged], 'MARKET')).toHaveLength(1);
    expect(searchAgents([agent()], 'util')).toHaveLength(0);
    expect(searchModels([model()], 'anthropic')).toHaveLength(1);
    expect(searchSkills([skill('triage')], 'giantswarm/skills')).toHaveLength(
      1,
    );
    const taggedSkill = { ...skill('notes'), tags: ['on-call', 'kubernetes'] };
    expect(searchSkills([taggedSkill], 'kubernetes')).toHaveLength(1);
    expect(searchSkills([skill('notes')], 'kubernetes')).toHaveLength(0);
  });
});

describe('Harnesses', () => {
  it('collects the named Harnesses with the first title read', () => {
    expect(
      agentHarnesses([
        agent({ harness: 'claude-code' }),
        agent({ harness: 'claude-code', harnessTitle: 'Claude Code' }),
        agent({ harness: 'codex' }),
        // An inline Harness has no name.
        agent(),
      ]),
    ).toEqual(
      new Map([
        ['claude-code', 'Claude Code'],
        ['codex', undefined],
      ]),
    );
  });

  it('labels a Harness by title and name, or name alone', () => {
    expect(harnessLabel('claude-code', 'Claude Code')).toBe(
      'Claude Code (claude-code)',
    );
    expect(harnessLabel('codex')).toBe('codex');
  });
});

describe('sortAgents', () => {
  const alpha = agent({
    id: 'a',
    name: 'Alpha',
    createdAt: '2026-01-01T00:00:00Z',
  });
  const bravo = agent({
    id: 'b',
    name: 'bravo',
    createdAt: '2026-10-01T00:00:00Z',
  });
  const charlie = agent({ id: 'c', name: 'Charlie' });
  const rows = [charlie, bravo, alpha];
  const names = (sorted: AgentRow[]) => sorted.map(row => row.name);

  it('sorts by name, A–Z', () => {
    expect(names(sortAgents(rows, 'name'))).toEqual([
      'Alpha',
      'bravo',
      'Charlie',
    ]);
  });

  it('sorts by creation, newest first, an unknown one last', () => {
    expect(names(sortAgents(rows, 'recent'))).toEqual([
      'bravo',
      'Alpha',
      'Charlie',
    ]);
  });

  it('sorts by last use, the never used last by name', () => {
    expect(
      names(sortAgents(rows, 'lastUsed', new Map([['c', 1_000]]))),
    ).toEqual(['Charlie', 'Alpha', 'bravo']);
  });
});
