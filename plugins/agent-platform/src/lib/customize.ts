import { ModelConfigConditionType } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  countNoun,
  matchesQuery,
  type StatusDotTone,
  type StatusLabelIntent,
} from '@giantswarm/backstage-plugin-ui-react';
import type { AgentRow } from '../components/AgentsDataProvider';
import {
  newestFirst,
  timestampValue,
} from '../components/SessionsDataProvider/helpers';
import type { ModelRow } from '../components/ModelsTable';
import { READINESS_PRESENTATION } from '../components/AgentsTable/readinessStatus';
import type { AgentManagerModelConfig } from './agentManager';
import { matches } from './search';
import { providerName } from './modelConfigs';
import {
  MODEL_CONFIGURED_LABEL,
  modelConfiguredDetail,
} from './modelConfigStatus';
import { SERVED_MODEL_READINESS } from './serving';
import {
  canonicalSkillId,
  normalizedRepoUrl,
  type DiscoveredSkill,
  repoSlug,
  skillTags,
} from './skills';

/** A state as the shell's Customize screen shows it: a dot and a few words. */
export type CustomizeStatus = {
  label: string;
  tone: StatusDotTone;
  /** Explanation of the state, for a hint beside it. */
  detail?: string;
};

const INTENT_TONE: Record<StatusLabelIntent, StatusDotTone> = {
  positive: 'success',
  warning: 'warning',
  negative: 'danger',
  info: 'info',
  neutral: 'neutral',
};

export function toneOfIntent(intent: StatusLabelIntent): StatusDotTone {
  return INTENT_TONE[intent];
}

/**
 * An agent's state: its readiness, except that an agent whose model nothing
 * answers for says so, since its turns fail whatever its own readiness.
 */
export function agentStatus(row: AgentRow): CustomizeStatus {
  if (row.modelServing?.readiness === 'notServing') {
    return { label: 'Model not serving', tone: 'warning' };
  }
  const { label, intent } = READINESS_PRESENTATION[row.readiness];
  return { label, tone: toneOfIntent(intent) };
}

/**
 * The Harnesses the agents run on, by name, each with the title the first of
 * its agents carries. An inline Harness has no name and is not counted.
 */
export function agentHarnesses(
  rows: readonly AgentRow[],
): Map<string, string | undefined> {
  const titles = new Map<string, string | undefined>();
  for (const row of rows) {
    if (row.harness !== undefined && !titles.get(row.harness)) {
      titles.set(row.harness, row.harnessTitle);
    }
  }
  return titles;
}

/** "Claude Code (claude-code)", or the name alone before the title is read. */
export function harnessLabel(name: string, title?: string): string {
  return title ? `${title} (${name})` : name;
}

/** Why a model whose latest change the controller has not reconciled is Pending. */
export const STALE_MODEL_DETAIL =
  'The controller has not reconciled the latest change yet.';

/**
 * Why a model agent-manager reports Incomplete is so: agent-manager names
 * the condition but not its message.
 */
export const MISSING_KEY_DETAIL =
  'Its key was not found: agents on this model do not run until the key is entered.';

/** What a model's state is read from ({@link modelStatus}). */
export type ModelStatusInput = Pick<
  ModelRow,
  | 'readiness'
  | 'readinessMessage'
  | 'failedCondition'
  | 'isStale'
  | 'apiKeySecret'
  | 'servedBy'
>;

/**
 * A model's state: the controller's verdict on the ModelConfig first, then
 * what the serving layer says about the model behind it — in the Running
 * models table's words. An accepted configuration without serving evidence
 * is Configured: the controller does not test provider access.
 *
 * A failure is named by the condition that failed: "Not accepted" when kagent
 * rejects the settings (`Accepted`), "Incomplete" when it accepts them but
 * cannot find what they refer to, such as the key Secret (`ResolvedRefs`).
 */
export function modelStatus(row: ModelStatusInput): CustomizeStatus {
  if (row.readiness === 'notAccepted') {
    return {
      label:
        row.failedCondition === ModelConfigConditionType.ResolvedRefs
          ? 'Incomplete'
          : 'Not accepted',
      tone: 'danger',
      detail: row.readinessMessage,
    };
  }
  if (row.readiness === 'pending') {
    return {
      label: 'Pending',
      tone: 'neutral',
      // A stale status is pending for that reason alone; its conditions, and
      // so its message, describe the previous spec.
      detail: row.isStale ? STALE_MODEL_DETAIL : row.readinessMessage,
    };
  }
  const readiness = row.servedBy?.readiness;
  if (readiness === undefined) {
    return {
      label: MODEL_CONFIGURED_LABEL,
      tone: 'success',
      detail: modelConfiguredDetail(row.apiKeySecret),
    };
  }
  const { label, intent } = SERVED_MODEL_READINESS[readiness];
  return { label, tone: toneOfIntent(intent) };
}

/**
 * The state of a model as agent-manager's `list_model_configs` reports it,
 * in {@link modelStatus}'s words. `accepted` and `resolvedRefs` mirror the
 * controller's two conditions, checked in its order: a `false` fails, a
 * `null` is not reported yet (Pending), and a `resolvedRefs` left out, by an
 * agent-manager older than the field, says nothing, so `accepted` decides.
 * `message` is the Accepted condition's, so it explains Not accepted only.
 */
export function reportedModelStatus(
  model: Pick<AgentManagerModelConfig, 'accepted' | 'resolvedRefs' | 'message'>,
): CustomizeStatus {
  const { accepted, message } = model;
  const resolvedRefs =
    model.resolvedRefs === undefined ? accepted : model.resolvedRefs;
  if (accepted === false) {
    return modelStatus({
      readiness: 'notAccepted',
      failedCondition: ModelConfigConditionType.Accepted,
      readinessMessage: message || undefined,
    });
  }
  if (resolvedRefs === false) {
    return modelStatus({
      readiness: 'notAccepted',
      failedCondition: ModelConfigConditionType.ResolvedRefs,
      readinessMessage: MISSING_KEY_DETAIL,
    });
  }
  return modelStatus({
    readiness: accepted && resolvedRefs ? 'accepted' : 'pending',
  });
}

/** How many agents use something: "1 agent", "3 agents"; none for 0. */
export function agentCount(count: number): string | undefined {
  return count === 0 ? undefined : countNoun(count, 'agent');
}

/**
 * A count of agents under a "Used by" header: "3 agents", or a dash for none,
 * with a title that says so in words.
 */
export function usedByCell(
  count: number,
  noun: string,
): { label: string; title?: string } {
  const label = agentCount(count);
  return label === undefined
    ? { label: '–', title: `No agent uses this ${noun}` }
    : { label };
}

/** "Used by 2 agents", or "Not used yet": where no "Used by" header says it. */
export function usedByLabel(count: number): string {
  const label = agentCount(count);
  return label === undefined ? 'Not used yet' : `Used by ${label}`;
}

/** How many of the agents run on each model, by model row id. */
export function agentsByModel(agents: AgentRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const agent of agents) {
    if (agent.modelConfigId) {
      counts.set(
        agent.modelConfigId,
        (counts.get(agent.modelConfigId) ?? 0) + 1,
      );
    }
  }
  return counts;
}

/** How many of the agents mount each skill, by canonical skill id. */
export function agentsBySkill(agents: AgentRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const agent of agents) {
    for (const id of new Set(agent.skillIds ?? [])) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

export function searchAgents(rows: AgentRow[], search: string): AgentRow[] {
  const needle = search.trim().toLowerCase();
  return needle
    ? rows.filter(row =>
        matches(needle, [
          row.name,
          row.technicalName,
          row.description,
          row.model,
          row.harness,
          row.harnessTitle,
          ...row.tags,
        ]),
      )
    : rows;
}

/** How the Agents list is ordered. */
export type AgentSort = 'lastUsed' | 'recent' | 'name';

export const AGENT_SORTS: ReadonlyArray<{ id: AgentSort; label: string }> = [
  { id: 'lastUsed', label: 'Last used' },
  { id: 'recent', label: 'Recently added' },
  { id: 'name', label: 'Name' },
];

/**
 * The rows in the list's order: by when the person last used each agent
 * (`lastUsedAt`, epoch ms by row id; an agent never used goes last), by
 * creation, newest first, or by name. The name breaks every tie.
 */
export function sortAgents(
  rows: readonly AgentRow[],
  sort: AgentSort,
  lastUsedAt: ReadonlyMap<string, number> = new Map(),
): AgentRow[] {
  const byName = (a: AgentRow, b: AgentRow) => a.name.localeCompare(b.name);
  return [...rows].sort((a, b) => {
    let order = 0;
    if (sort === 'lastUsed') {
      order = newestFirst(lastUsedAt.get(a.id), lastUsedAt.get(b.id));
    } else if (sort === 'recent') {
      order = newestFirst(
        timestampValue(a.createdAt),
        timestampValue(b.createdAt),
      );
    }
    return order || byName(a, b);
  });
}

/**
 * The models a search finds: by name, model id and provider, as the spec
 * names it and as the list does, and by owner, as the list names it.
 */
export function searchModels<T extends ModelRow & { owner?: string }>(
  rows: T[],
  search: string,
): T[] {
  const needle = search.trim().toLowerCase();
  return needle
    ? rows.filter(row =>
        matches(needle, [
          row.displayName,
          row.name,
          row.provider,
          providerName(row.provider),
          row.model,
          row.owner,
        ]),
      )
    : rows;
}

/**
 * The skill catalog's one search, for Customize › Skills and the agent
 * wizard's skill step alike: token-boundary matching (`matchesQuery`) over the
 * name, description, path, source and tags, so one query finds the same
 * skills in both places.
 */
export function searchSkills<T extends DiscoveredSkill>(
  skills: T[],
  search: string,
): T[] {
  const query = search.trim();
  return query
    ? skills.filter(skill =>
        matchesQuery(
          query,
          [
            skill.name,
            skill.description,
            skill.path,
            skillSource(skill),
            ...skillTags(skill),
          ].join(' '),
        ),
      )
    : skills;
}

/** Where a skill comes from, as `owner/repo` in the case it is written in. */
export function skillSource(skill: Pick<DiscoveredSkill, 'repoUrl'>): string {
  return repoSlug(normalizedRepoUrl(skill.repoUrl));
}

/** One entry per skill, however many ways its repository is written. */
export function uniqueSkills(skills: DiscoveredSkill[]): DiscoveredSkill[] {
  const unique = new Map<string, DiscoveredSkill>();
  for (const skill of skills) {
    unique.set(canonicalSkillId(skill), skill);
  }
  return [...unique.values()];
}

/** The skills most used first, then by name; one entry per skill. */
export function rankSkills(
  skills: DiscoveredSkill[],
  usage: Map<string, number>,
): DiscoveredSkill[] {
  return uniqueSkills(skills).sort(
    (a, b) =>
      (usage.get(canonicalSkillId(b)) ?? 0) -
        (usage.get(canonicalSkillId(a)) ?? 0) || a.name.localeCompare(b.name),
  );
}
