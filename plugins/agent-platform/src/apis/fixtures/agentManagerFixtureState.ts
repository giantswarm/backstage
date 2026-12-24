import { dump } from 'js-yaml';
import {
  buildModels,
  FIXTURE_AGENT_MODEL,
  HELM_PLATFORM_MODEL,
  INCOMPLETE_MODEL,
  INCOMPLETE_MODEL_INSTALLATION,
  INCOMPLETE_ORGANIZATION_MODEL,
  SHARED_KEY_MODEL,
  UNUSED_VERTEX_MODEL,
  type FixtureModelConfig,
  FOREIGN_ORGANIZATION,
  FOREIGN_PUBLIC_AGENT,
  fixtureDataSet,
  fixtureScenario,
  fixturePublicAgentsOf,
  fixturePublicNamespaceOf,
  organizationShows,
  OWN_PUBLIC_AGENT,
  onFixtureScenarioReset,
  inInstallation,
  ORGANIZATION_PULL_REQUEST_INSTALLATION,
  UNCONFIRMED_AGENT_INSTALLATION,
  type AgentState,
  type FixtureDataSet,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import {
  ModelConfig,
  type KubeObjectInterface,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import { hasChanges } from '../../lib/agentEdit';
import type {
  AgentApprovalChange,
  AgentApprovalGrant,
  AgentManagerAgent,
  AgentToolEntry,
  AgentManagerEgressPolicy,
  OrganizationEgressPolicyRequest,
  AgentManagerModelConfig,
  AgentManifests,
  AgentSpec,
  AgentStatus,
  AgentStatusVerdict,
  AgentUpdate,
  CommitAgentResult,
  CreateAgentResult,
  DeleteAgentResult,
  StartSessionRequest,
  StartSessionResult,
  UpdateAgentResult,
  ValidateAgentResult,
} from '../../lib/agentManager';
import type { GitOpsCommit } from '@giantswarm/backstage-plugin-muster-react';
import type { ResourceResult } from '../../lib/resourceResults';
import {
  FIRST_ADMINS_BINDING,
  adminsOf,
  type MemberRequest,
  type MemberResult,
  type MemberRole,
  type OrganizationAgentSessions,
  type OrganizationCommit,
  type OrganizationConnector,
  type OrganizationCredentialReplacement,
  type OrganizationDeleteResult,
  type OrganizationDetails,
  type OrganizationErasure,
  type OrganizationListing,
  type OrganizationMember,
  type OrganizationModelRequest,
  type ListedOrganization,
  type OrganizationAdminsUpdate,
  type OrganizationCreateRequest,
  type OrganizationCreateResult,
  type OrganizationSubject,
  type OrganizationUpdateResult,
} from '../../lib/organizations';
import {
  FIXTURE_CODING_HARNESS,
  FIXTURE_CODING_HARNESS_EGRESS,
  FIXTURE_HARNESS,
  FIXTURE_MODEL_CONFIG,
  FIXTURE_TOOLSET,
  agentManagerAgentOf,
  agentObjectOf,
  carrierObjectOf,
  fixtureAdminsOf,
  codingHarnessObjectOf,
  harnessObjectOf,
  isGitOpsUnconfirmed,
  isVertexProvider,
  listedOrganizationOf,
  modelConfigObjectOf,
  permissionsOf,
  providerBlockKey,
  FIXTURE_PLATFORM_NAMESPACE,
  type FixtureAgentRecord,
  type FixtureModel,
  type FixtureOrganizationState,
} from './agentPlatformFixtureData';
import { DEFAULT_CACHE_TTL, providerSettings } from '../../lib/modelSettings';
import { FIXTURE_USER } from './fixtureIdentity';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the seeded exception is on a connector of muster's fixture.
import { musterAgentToolReportOf } from '@giantswarm/backstage-plugin-muster/fixtures';
import {
  grantsOfApproval,
  refuseAllowOverAsk,
  refuseOtherToolsArgs,
  settleGrants,
  takesToolApproval,
  toolListOf,
} from './agentApprovalFixtures';
import { entrySelector, isApprovalSetting } from '../../lib/agentApproval';
import { kagentFixtureState, KagentFixtureState } from './kagentFixtureState';
import type {
  PublicAgentSummary,
  PublicNamespace,
} from '../../lib/publicNamespaces';
import type {
  AgentMoveModelChange,
  AgentMoveResult,
  OrganizationAgent,
} from '../../lib/agentMoves';

/**
 * agent-manager's state in fixture mode (docs/fixtures.md): the base data
 * set's organizations and agents of each installation, plus each
 * organization's models, members, connectors and egress policies. Writes
 * change it in memory only, so they last until the page reloads. Its methods
 * hand out what they hold; the fixture server copies every answer, as a tool
 * call parses a fresh one. A write that needs a key answers as if the person
 * had entered it on credential-api's page.
 *
 * A write settles the way the controller would: an agent created or changed
 * reports its new generation at once and the controller's verdict on it
 * {@link SETTLE_MS} later, so the pages' progress shows before the result.
 * An organization being erased takes one such step per stage of the erasure
 * and is gone after the last.
 */

/** How long the controller takes to reach a verdict on a written agent. */
export const SETTLE_MS = 4000;

/**
 * The installation whose agent-manager reports an agent's `generation` but no
 * `etag` (the 4.x line, before giantswarm/agent-manager#705): its writes take
 * `expectedGeneration` alone. The other installations with tool approval
 * report both and take either; the one without tool approval reports
 * neither.
 */
export const WITHOUT_AGENT_ETAG = INCOMPLETE_MODEL_INSTALLATION;

/**
 * The agent's etag as agent-manager builds it (`k8s.ETag` of its
 * HelmRelease): weak, from the release's uid and its generation, so a
 * release deleted and created again under the same name has another.
 * Opaque to the portal.
 */
function etagOf(agent: {
  namespace: string;
  name: string;
  uid?: string;
  generation?: number;
}) {
  const uid = agent.uid ?? `${agent.namespace}/${agent.name}`;
  return `W/"${uid}-${agent.generation ?? 1}"`;
}

/** A new release's uid: never one a release had before. */
let releasesCreated = 0;
function newReleaseUid(): string {
  releasesCreated += 1;
  return `release-${releasesCreated}`;
}

/** The stages of an erase the operator goes through, one per {@link SETTLE_MS}. */
export const ERASURE_STEPS = ['sessions', 'agents', 'namespace'] as const;

/** The model the agents the data set builds as failed read: none has it. */
export const RETIRED_MODEL_CONFIG = 'retired';

/**
 * The models the data set seeds by name (`modelBuilders.ts` in gs-common):
 * the Vertex AI model no agent uses, the installation's Helm-rendered
 * default, the model whose key Secret is missing, on its installation, and
 * the one in both namespaces of an organization the person is an admin of.
 */
export {
  HELM_PLATFORM_MODEL,
  INCOMPLETE_MODEL,
  INCOMPLETE_MODEL_INSTALLATION,
  INCOMPLETE_ORGANIZATION_MODEL,
  SHARED_KEY_MODEL,
  UNUSED_VERTEX_MODEL,
};

/**
 * The installation whose agent-manager reports the `commit` capability and
 * answers `create_organization`, `create_agent`, `update_agent` and
 * `delete_agent` in mode commit with a pull request (and `validate_agent`
 * with a validation), so the Create organization dialog and the New agent
 * review offer the choice there. It must be an installation the data set
 * keeps reachable. Nothing live comes of it:
 * the pull request is never merged. Every other write in mode commit is
 * refused, there too. The data set names it, as it places the agent whose
 * Flux labels agent-manager cannot confirm there.
 */
export { ORGANIZATION_PULL_REQUEST_INSTALLATION };

/** The pull request a create of `name` in mode commit opens. */
export function organizationCreatePullRequest(
  name: string,
): OrganizationCommit {
  return {
    repository: 'example/fennel-configs',
    base: 'main',
    branch: `agent-manager/create-${name}_f1x7`,
    pullRequest: 'https://github.com/example/fennel-configs/pull/41',
    number: 41,
    review:
      "the platform team reviews it: the repository's CODEOWNERS names them for the organization paths, and an organization's admin cannot approve it alone",
    liveSteps: [
      'after the merge Flux applies the object; agent-platform-operator creates the organization namespace and binds spec.admins to agent-platform:admin there',
    ],
  };
}

/** The API group of the cluster-scoped `Organization`. */
const ORGANIZATION_GROUP = 'security.giantswarm.io';

/**
 * The resources of an organization namespace only its admins write
 * (`group/resource`): its RoleBindings, which the member tools write, and
 * its Secrets, which hold its keys and credentials.
 */
const ADMIN_WRITES = new Set([
  'rbac.authorization.k8s.io/rolebindings',
  '/secrets',
  'api.kagent.dev/egresspolicies',
]);

/** The Secrets agent-manager owns, and writes, in the installation namespace. */
const PLATFORM_CREDENTIAL_PREFIX = 'tenant-credential-';

/** agent-manager's checks of a Vertex AI model's location and project. */
const VERTEX_LOCATION = /^(global|us|eu|[a-z]+-[a-z]+[0-9]+)$/;
const GOOGLE_PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

const DAY = 24 * 60 * 60 * 1000;

/**
 * A member tool's request as the state takes it: the organization's
 * namespace, which the fixture server finds from the organization's name.
 */
export type FixtureMemberRequest = Omit<MemberRequest, 'organization'> & {
  namespace: string;
};

/** The error of a refusal, in agent-manager's words: `<code>: <message>`. */
export function refusal(code: string, message: string): Error {
  return new Error(`${code}: ${message}`);
}

type StoredAgent = FixtureAgentRecord & {
  /** The release's uid when the fixture created it; the data set's agents go by name. */
  uid?: string;
  /** When the agent was created; the data set's creation time if unset. */
  createdAt?: string;
  /** When the last write was made. */
  writtenAt?: number;
  /** When the controller reaches its verdict on the last write. */
  settlesAt?: number;
  /** The state the agent settles in. */
  settledState?: AgentState;
  /** The model of the generation the controller last reported on. */
  previousModelConfig?: string;
  /** agent-manager's own records of the agent's exceptions (tool approval). */
  grants?: AgentApprovalGrant[];
  /**
   * When the release's Flux labels turn unconfirmed (`writesWithdrawn`):
   * {@link RELABEL_MS} after its first read, unset before it.
   */
  relabelsAt?: number;
};

/** What `set_agent_approval` declares. */
const SET_APPROVAL_ARGS = new Set([
  'name',
  'namespace',
  'organization',
  'cluster',
  'settings',
  'default',
  'expectedGeneration',
  'etag',
  'mode',
  'dryRun',
  'force',
  'repository',
  'branch',
  'path',
]);

/** Who granted the exception the data set seeds: not the guest. */
export const SEEDED_GRANTOR = 'dana@example.com';

type InstallationState = {
  organizations: FixtureOrganizationState[];
  /**
   * Each public namespace, with the organization whose it is: one for every
   * organization with a namespace, and the one of
   * {@link FOREIGN_ORGANIZATION}, which no listing of the person's
   * organizations names.
   */
  publicNamespaces: Map<string, string>;
  agents: Map<string, StoredAgent>;
  models: Map<string, FixtureModel>;
  members: Map<string, OrganizationMember[]>;
  /** When the erase of an organization started, by its name. */
  erasing: Map<string, number>;
  /** When an organization created here was written, by its name. */
  creating: Map<string, number>;
};

/**
 * The organization the fixture person is no member of, on every
 * installation: `list_organizations` does not list it, and its public
 * namespace shares {@link FOREIGN_PUBLIC_AGENT} and a connector with
 * everyone (the data set's, `@giantswarm/backstage-plugin-gs-common`).
 */
export { FOREIGN_ORGANIZATION };

/**
 * The public agents (the data set's, `fixturePublicAgentsOf`): {@link
 * OWN_PUBLIC_AGENT} of the first organization the person is an admin of, a
 * member's, so its start shows no notice, and {@link FOREIGN_PUBLIC_AGENT} of
 * {@link FOREIGN_ORGANIZATION}, whose start shows it. The other
 * organizations' public namespaces stay empty, and are named nowhere. The
 * gateway's fixture metrics charge their calls to these namespaces.
 */
export { FOREIGN_PUBLIC_AGENT, OWN_PUBLIC_AGENT };

/**
 * An organization's public namespace, as the fixture's operator names it.
 * Only the state reads it: the fixture server finds a namespace's
 * organization by the state, never by this name.
 */
const publicNamespaceName = fixturePublicNamespaceOf;

/**
 * Where an admin comes from, in agent-manager's words
 * (`list_organization_members`' `from`).
 */
export const ADMINS_FROM =
  "the Organization's spec.admins, which agent-platform-operator binds to agent-platform:admin; update_organization (adminGroups, adminUsers) changes them";

/** `get_agent_status`'s verdict on an agent the release rendered. */
const VERDICT_OF: Record<AgentState, AgentStatusVerdict> = {
  ready: 'ready',
  notReady: 'progressing',
  pending: 'progressing',
  failed: 'failed',
};

const keyOf = (namespace: string, name: string) => `${namespace}/${name}`;

/** Lowercase letters, digits and `-`, a letter first and none last: a release name. */
const AGENT_NAME = /^[a-z]([-a-z0-9]{0,51}[a-z0-9])?$/;

/** The environment variable a provider's key goes in. */
function keyNameOf(provider: string | undefined): string {
  switch (provider) {
    case 'OpenAI':
    case 'AzureOpenAI':
      return 'OPENAI_API_KEY';
    case 'Anthropic':
      return 'ANTHROPIC_API_KEY';
    case 'Gemini':
      return 'GOOGLE_API_KEY';
    case 'AnthropicVertexAI':
    case 'GeminiVertexAI':
      return 'GOOGLE_APPLICATION_CREDENTIALS';
    default:
      return 'API_KEY';
  }
}

/** The RoleBinding of a role: one per role, holding its subjects. */
function bindingOf(role: MemberRole): string {
  return role === 'admin' ? FIRST_ADMINS_BINDING : `organization-${role}s`;
}

/** Groups first, as `list_organization_members` answers. */
function groupsFirst(members: OrganizationMember[]): OrganizationMember[] {
  return [
    ...members.filter(member => member.kind === 'Group'),
    ...members.filter(member => member.kind !== 'Group'),
  ];
}

/**
 * The admins' members: the operator binds the `Organization`'s
 * `spec.admins` to the admin role in `organization-admins`.
 */
function adminMembersOf(
  admins: readonly OrganizationSubject[],
): OrganizationMember[] {
  return admins.map(admin => ({
    kind: admin.kind,
    name: admin.name,
    role: 'admin',
    binding: FIRST_ADMINS_BINDING,
    from: ADMINS_FROM,
  }));
}

/**
 * The members an organization starts with: its admins, a group of
 * developers and the person in their role.
 */
function membersOf(
  organization: FixtureOrganizationState,
): OrganizationMember[] {
  const member = (
    kind: string,
    name: string,
    role: MemberRole,
  ): OrganizationMember => ({ kind, name, role, binding: bindingOf(role) });
  return groupsFirst([
    ...adminMembersOf(organization.admins ?? fixtureAdminsOf(organization)),
    member('Group', `${organization.name}-developers`, 'editor'),
    ...(organization.role === 'none' || organization.role === 'admin'
      ? []
      : [member('User', FIXTURE_USER.email, organization.role)]),
  ]);
}

/**
 * The RemoteMCPServer the agent chart renders for an agent of the data set:
 * `list_organization_connectors` lists it too, and agent-manager refuses it
 * as a connector.
 */
const MUSTER_BINDING = 'helpdesk';

/** The chart values an agent's release carries. */
function valuesOf(agent: FixtureAgentRecord): Record<string, unknown> {
  return {
    agent: {
      name: agent.name,
      displayName: agent.displayName,
      ...(agent.description && { description: agent.description }),
      ...(agent.tags?.length && { tags: agent.tags }),
      ...(agent.systemMessage && { systemMessage: agent.systemMessage }),
      modelConfig: agent.modelConfig ?? FIXTURE_MODEL_CONFIG,
      harness: agent.harness ?? FIXTURE_HARNESS,
      ...(agent.iconUrl && { iconUrl: agent.iconUrl }),
      skills: agent.skills ?? [],
      plugins: agent.plugins ?? [],
      ...(agent.tools
        ? {
            tools: agent.tools,
            ...(agent.defaultApproval && { default: agent.defaultApproval }),
          }
        : { toolset: agent.toolset ?? FIXTURE_TOOLSET }),
      egress: agent.egress ?? [],
      egressPolicyRefs: agent.egressPolicyRefs ?? [],
      ...(agent.defaultWorkspace && {
        defaultWorkspace: agent.defaultWorkspace,
      }),
    },
    ...(agent.connectors?.length && {
      extraTools: agent.connectors.map(name => ({
        mcp: { server: { kind: 'RemoteMCPServer', name } },
      })),
    }),
  };
}

/** The objects a write of the agent applies, as YAML, and their values. */
function manifestsOf(agent: FixtureAgentRecord): AgentManifests {
  const values = valuesOf(agent);
  return {
    ociRepository: dump({
      apiVersion: 'source.toolkit.fluxcd.io/v1',
      kind: 'OCIRepository',
      metadata: { name: 'agent-chart', namespace: agent.namespace },
      spec: {
        interval: '30m',
        url: 'oci://registry.example.com/charts/agent',
        ref: { semver: '1.x' },
      },
    }),
    helmRelease: dump({
      apiVersion: 'helm.toolkit.fluxcd.io/v2',
      kind: 'HelmRelease',
      metadata: { name: agent.name, namespace: agent.namespace },
      spec: {
        interval: '10m',
        chartRef: { kind: 'OCIRepository', name: 'agent-chart' },
        values,
      },
    }),
    values,
  };
}

/** The dotted paths whose values differ between two value trees. */
function changedPaths(before: unknown, after: unknown, prefix = ''): string[] {
  const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  if (isObject(before) && isObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys]
      .sort()
      .flatMap(key =>
        changedPaths(
          before[key],
          after[key],
          prefix ? `${prefix}.${key}` : key,
        ),
      );
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [prefix];
}

/** A field of an update: absent keeps it, `""` clears it. */
function updated(
  current: string | undefined,
  next: string | undefined,
): string | undefined {
  if (next === undefined) {
    return current;
  }
  return next === '' ? undefined : next;
}

/** A create's refusal of a name the namespace has. */
function nameTaken(agent: FixtureAgentRecord): string {
  return `a HelmRelease named ${agent.name} already exists in namespace ${agent.namespace}`;
}

/** The repository the commit installation's agent-manager opens pull requests in. */
const FIXTURE_CONFIGS_REPOSITORY = 'example/fennel-configs';

/**
 * Whether a write of an agent in `mode` opens a pull request rather than
 * writing live: in mode `commit`, where agent-manager reports the `commit`
 * capability. Elsewhere mode `commit` is refused.
 */
function commitsAgent(mode: unknown, installation: string): boolean {
  if (mode !== 'commit') {
    return false;
  }
  if (installation !== ORGANIZATION_PULL_REQUEST_INSTALLATION) {
    throw refusal(
      'unsupported',
      'this agent-manager writes live only: it has no commit capability',
    );
  }
  return true;
}

/**
 * agent-manager's refusals of a delete or a change of `organization` in mode
 * commit: where it reports no `commit` capability (`unsupported`), and for
 * an organization whose `Organization` carries no Flux labels, written live
 * (`conflict`, in its words). Labels are carried by the organizations
 * applied from git (Missing from git, Pending erase) and by the one whose
 * labels it cannot confirm.
 */
function mustCommitOrganization(
  installation: string,
  organization: FixtureOrganizationState,
): void {
  if (installation !== ORGANIZATION_PULL_REQUEST_INSTALLATION) {
    throw refusal(
      'unsupported',
      'mode commit is not configured for organizations on this installation (no organizations repository): use mode apply',
    );
  }
  const { state } = organization;
  if (
    state !== 'orphaned' &&
    state !== 'pendingErase' &&
    !isGitOpsUnconfirmed(organization)
  ) {
    throw refusal(
      'conflict',
      `Organization ${organization.name} was written live, not applied from git: use mode apply`,
    );
  }
}

/**
 * The pull request a delete or a change of an organization in mode commit
 * opens: its file removed or changed. It is never merged, so the
 * organization stays as it is.
 */
function organizationPullRequest(
  action: 'delete' | 'update',
  name: string,
): OrganizationCommit {
  const number = action === 'delete' ? 43 : 44;
  return {
    repository: FIXTURE_CONFIGS_REPOSITORY,
    base: 'main',
    branch: `agent-manager/${action}-${name}_f1x7`,
    pullRequest: `https://github.com/${FIXTURE_CONFIGS_REPOSITORY}/pull/${number}`,
    number,
    author: FIXTURE_USER.email,
    review:
      "the platform team reviews it: the repository's CODEOWNERS names them for the organization paths, and an organization's admin cannot approve it alone",
  };
}

/** The pull request a model-manager write opens in mode commit. */
function modelManagerPullRequest(action: string, name: string) {
  return {
    ...organizationPullRequest('update', name),
    branch: `model-manager/${action}-${name}`,
  };
}

/**
 * The answer of a key replacement in mode commit: the pull request that
 * carries the encrypted value, never merged, so nothing live changes.
 */
function committedCredential({
  namespace,
  kind,
  name,
  credentials = [],
}: ResourceResult): ResourceResult {
  return {
    namespace,
    kind,
    name,
    credentials: credentials.map(pair => ({ ...pair, state: 'committed' })),
    commit: {
      repository: FIXTURE_CONFIGS_REPOSITORY,
      base: 'main',
      branch: `agent-manager/credential-${name}_f1x7`,
      pullRequest: `https://github.com/${FIXTURE_CONFIGS_REPOSITORY}/pull/45`,
      number: 45,
      author: FIXTURE_USER.email,
    },
  };
}

/**
 * The pull request a write of `agent` in mode commit opens: its HelmRelease
 * file written or removed. A dry run opens none and carries the file's
 * content instead. It is never merged, so the agent stays as it is.
 */
function agentCommit(
  action: 'create' | 'update' | 'delete',
  agent: FixtureAgentRecord,
  dryRun: boolean,
): CommitAgentResult {
  const directory = `flux/agent-manager/${agent.namespace}`;
  return {
    mode: 'commit',
    dryRun,
    commit: {
      repository: FIXTURE_CONFIGS_REPOSITORY,
      base: 'main',
      directory,
      kustomization: 'flux-giantswarm/agents',
      prune: true,
      branch: `agent-manager/${action}-${agent.name}_f1x7`,
      files: [
        {
          path: `${directory}/${agent.name}.yaml`,
          action,
          ...(dryRun &&
            action !== 'delete' && {
              content: manifestsOf(agent).helmRelease,
            }),
        },
      ],
      ...(!dryRun && {
        pullRequest: 'https://github.com/example/fennel-configs/pull/42',
        number: 42,
        author: FIXTURE_USER.email,
      }),
    } satisfies GitOpsCommit,
  };
}

/**
 * One exception the data set starts with, so the agent's Tools step, its
 * detail and the connector's Tools tab show one, and saving shows it go: an
 * `Allow` over the first asking tool of the agent's organization connector,
 * which muster's fixture starts reviewed, granted by someone else. On the
 * agent the data set marks (`seeded` has `approvalException`), whose note
 * says so; should muster's report not offer one there, on the last ready
 * agent whose connector does. The guest is no admin of an organization's
 * connector, so a save of theirs drops it.
 */
function seedException(
  installation: string,
  agents: Map<string, StoredAgent>,
): void {
  const ready = [...agents.values()]
    .reverse()
    .filter(
      agent =>
        agent.state === 'ready' &&
        agent.namespace !== FIXTURE_PLATFORM_NAMESPACE,
    );
  const marked = (agent: StoredAgent) =>
    Boolean(agent.seeded?.includes('approvalException'));
  for (const agent of [
    ...ready.filter(marked),
    ...ready.filter(candidate => !marked(candidate)),
  ]) {
    const connector = `server:${agent.namespace}/wiki`;
    let report;
    try {
      report = musterAgentToolReportOf(installation, { tools: [connector] });
    } catch {
      continue;
    }
    const asking = report.find(
      tool => tool.approval?.setting === 'ask' && tool.connectors?.length,
    );
    if (!asking) {
      continue;
    }
    const entry = `tool:${asking.name}`;
    agent.toolset = [...FIXTURE_TOOLSET, connector, entry];
    agent.tools = [...FIXTURE_TOOLSET, connector, { [entry]: 'Allow' }];
    const ref = asking.connectors![0];
    agent.grants = [
      {
        entry,
        server: ref.server,
        namespace: ref.namespace,
        connectorUid: ref.uid,
        ...(ref.tool && { tools: [ref.tool] }),
        grantedBy: SEEDED_GRANTOR,
        grantedAt: new Date(Date.now() - 3 * DAY).toISOString(),
        generation: agent.generation ?? 1,
      },
    ];
    return;
  }
}

/**
 * Where agent-manager reports one agent `managed: 'unconfirmed'`, and a
 * second one from {@link RELABEL_MS} after its first read:
 * {@link ORGANIZATION_PULL_REQUEST_INSTALLATION}, so its page shows that no
 * pull request is offered for it either. The data set names it and marks
 * the agents.
 */
export { UNCONFIRMED_AGENT_INSTALLATION };

/** The Flux Kustomization that the unconfirmed agent's release labels name, and that is gone. */
const GONE_KUSTOMIZATION = { namespace: 'flux-giantswarm', name: 'agents' };
const GONE_KUSTOMIZATION_REF = `${GONE_KUSTOMIZATION.namespace}/${GONE_KUSTOMIZATION.name}`;

/**
 * Why the Kustomization cannot confirm the labels, as agent-manager's
 * resolver (gitops-commit's `target`) words a Kustomization that is gone.
 */
function goneKustomizationOf(agent: FixtureAgentRecord): string {
  return `not GitOps-applied: labels unconfirmed: HelmRelease ${agent.namespace}/${agent.name} is labelled as applied by Kustomization ${GONE_KUSTOMIZATION_REF}, which does not exist`;
}

/**
 * One agent whose release carries the Flux labels of a Kustomization that is
 * gone, so agent-manager reports it `managed: 'unconfirmed'` with its reason,
 * and refuses its writes (`mustConfirmFlux`): the one the data set marks
 * (`seeded: 'gitOpsUnconfirmed'`), the ready agent of the first ready
 * organization the person is an editor of, whose role would let them change
 * it otherwise. None of the fixtures' tests writes to it. A data set without
 * such an agent has none.
 */
function seedUnconfirmed(agents: Map<string, StoredAgent>): void {
  const agent = [...agents.values()].find(candidate =>
    candidate.seeded?.includes('gitOpsUnconfirmed'),
  );
  if (agent) {
    labelUnconfirmed(agent);
  }
}

/**
 * The agent the data set marks `codingHarness` runs on
 * {@link FIXTURE_CODING_HARNESS}, so agent-manager wrote the platform's
 * origins for it as its egress.
 */
function seedCodingHarness(agents: Map<string, StoredAgent>): void {
  for (const agent of agents.values()) {
    if (agent.seeded?.includes('codingHarness')) {
      agent.harness = FIXTURE_CODING_HARNESS;
      agent.egress = [...FIXTURE_CODING_HARNESS_EGRESS];
    }
  }
}

/** The namespaces that hold {@link FIXTURE_CODING_HARNESS}: its agent's. */
function codingHarnessNamespaces(
  agents: Map<string, StoredAgent>,
): Set<string> {
  return new Set(
    [...agents.values()]
      .filter(agent => agent.seeded?.includes('codingHarness'))
      .map(agent => agent.namespace),
  );
}

/** The release's Flux labels name {@link GONE_KUSTOMIZATION}: unconfirmed. */
function labelUnconfirmed(agent: StoredAgent): void {
  agent.managed = 'unconfirmed';
  agent.gitOpsUnconfirmed = `agent-manager cannot confirm that the Flux Kustomization ${GONE_KUSTOMIZATION_REF}, which the release's labels name, applies it (${goneKustomizationOf(agent)}): Flux may apply it, so mode apply refuses it`;
}

/**
 * How long after its first `get_agent` the agent the data set marks
 * `writesWithdrawn` reads unconfirmed, as if its release's Flux labels then
 * named {@link GONE_KUSTOMIZATION}. Shorter than the 15 seconds the agent
 * page trusts its reading for (`useAgentManagerAgent`), so the read Update
 * all skills to latest… makes when it opens after those finds it so, while
 * the dialog holds the mode it opened with.
 */
export const RELABEL_MS = 10_000;

/**
 * agent-manager's refusals of a write to a release whose Flux labels it
 * cannot confirm, in its words (`gitOpsRefusal`, `targetError`): mode apply
 * is `gitops_owned`, since Flux may apply the release and undo the write;
 * mode commit is a `conflict`, since agent-manager finds no target of its own
 * and the caller must name one, here the organization's content path. The
 * fixture takes no named target, so it refuses mode commit too.
 */
function mustConfirmFlux(agent: StoredAgent, commits: boolean): void {
  if (agent.managed !== 'unconfirmed') {
    return;
  }
  const nameTarget = `name the organization's content path (repository ${FIXTURE_CONFIGS_REPOSITORY}, branch main, path "organizations/${agent.organization}")`;
  if (commits) {
    throw refusal(
      'conflict',
      `${goneKustomizationOf(agent)}: ${nameTarget}, or call again once Flux applied the Kustomization`,
    );
  }
  throw refusal(
    'gitops_owned',
    `HelmRelease ${agent.namespace}/${agent.name} carries the labels of Flux Kustomization "${GONE_KUSTOMIZATION.name}", which agent-manager cannot confirm or follow to a commit target (${goneKustomizationOf(agent)}): Flux may apply it and undo a live write. Use mode commit, and ${nameTarget} where it finds none`,
  );
}

/**
 * agent-manager's stale-write refusal: the release moved past the etag or
 * generation the write was composed from. An `etag` wins over
 * `expectedGeneration`; an agent-manager without etags refuses the argument,
 * as it refuses any it does not declare.
 */
function mustBeAt(
  installation: string,
  agent: StoredAgent,
  args: { etag?: unknown; expectedGeneration?: unknown },
): void {
  if (args.etag !== undefined) {
    if (installation === WITHOUT_AGENT_ETAG) {
      throw refusal('invalid_request', 'unknown argument etag');
    }
    const now = etagOf(agent);
    if (args.etag !== now) {
      throw refusal(
        'conflict',
        `Operation cannot be fulfilled on helmreleases.helm.toolkit.fluxcd.io "${agent.name}": the object has been modified (etag ${now} now, etag ${String(
          args.etag,
        )} sent): read it again with get_agent and apply the change to what it holds now`,
      );
    }
    return;
  }
  const now = agent.generation ?? 1;
  const expected = args.expectedGeneration;
  if (typeof expected === 'number' && expected !== now) {
    throw refusal(
      'conflict',
      `agent ${agent.namespace}/${agent.name} changed since it was read (generation ${now} now, expectedGeneration ${expected}): read it again with get_agent and apply the change to that`,
    );
  }
}

/**
 * The chart an organization's older agent chart source serves: the first
 * organization of {@link INCOMPLETE_MODEL_INSTALLATION}'s namespace, so
 * settings there are refused as agent-manager refuses them.
 */
export const OLDER_CHART = '1.4.0';

/** The installation states whose first organization serves {@link OLDER_CHART}. */
const OLDER_CHART_INSTALLATIONS = new WeakSet<InstallationState>();

function servesOlderChart(
  state: InstallationState,
  namespace: string,
): boolean {
  return (
    state.organizations.find(organization => organization.namespace)
      ?.namespace === namespace &&
    namespace !== FIXTURE_PLATFORM_NAMESPACE &&
    OLDER_CHART_INSTALLATIONS.has(state)
  );
}

/** A list's selectors: what the chart renders as the toolset header. */
function selectorsOf(tools: readonly AgentToolEntry[]): string[] {
  return tools.map(entrySelector);
}

export class AgentManagerFixtureState {
  private readonly installations = new Map<string, InstallationState>();
  private readonly editedEgressPolicies = new Map<
    string,
    AgentManagerEgressPolicy
  >();
  /** The answers of the writes that take an idempotency key, by key. */
  private readonly answered = new Map<string, unknown>();
  private revision = 0;
  private readonly objectsCache = new Map<
    string,
    { revision: number; validUntil: number; objects: KubeObjectInterface[] }
  >();
  /** When the data set's objects were created. */
  private readonly createdAt: string;

  /** Where a started session is created, for kagent to serve it. */
  private readonly kagent: () => KagentFixtureState;

  constructor(
    private readonly data: FixtureDataSet = fixtureDataSet(),
    private readonly now: () => number = Date.now,
    /**
     * kagent's state, the shared one for the page's data set
     * (`fixtureDataSet()`); another data set gets a state of its own, so its
     * sessions stay out of the shared one.
     */
    kagent?: () => KagentFixtureState,
  ) {
    let own: KagentFixtureState | undefined;
    this.kagent =
      kagent ??
      (data === fixtureDataSet()
        ? kagentFixtureState
        : () => {
            own ??= new KagentFixtureState(data, now);
            return own;
          });
    this.createdAt = new Date(this.now() - 7 * DAY).toISOString();
  }

  private stateOf(installation: string): InstallationState {
    let state = this.installations.get(installation);
    if (!state) {
      const organizations = inInstallation(
        this.data.organizations,
        installation,
      ).map(organization => ({ ...organization }));
      const agents = new Map<string, StoredAgent>(
        inInstallation(this.data.agents, installation).map(agent => [
          keyOf(agent.namespace, agent.name),
          {
            ...agent,
            modelConfig:
              agent.state === 'failed'
                ? RETIRED_MODEL_CONFIG
                : (agent.modelConfig ?? FIXTURE_MODEL_CONFIG),
            toolset: [...FIXTURE_TOOLSET],
          },
        ]),
      );
      const publicNamespaces = new Map<string, string>(
        [
          ...organizations
            .filter(organization => organization.namespace)
            .map(organization => organization.name),
          FOREIGN_ORGANIZATION.name,
        ].map(name => [publicNamespaceName(name), name]),
      );
      const displayNameOf = (organization: string) =>
        organizations.find(listed => listed.name === organization)
          ?.displayName ?? FOREIGN_ORGANIZATION.displayName;
      const publicAgents: StoredAgent[] = fixturePublicAgentsOf(
        organizations,
        installation,
      )
        .map(agent => ({
          ...agent,
          description:
            agent.name === OWN_PUBLIC_AGENT
              ? `Sorts the requests ${displayNameOf(agent.organization)} receives from other teams.`
              : `Answers questions about working with ${displayNameOf(agent.organization)}.`,
        }))
        .map(agent => ({
          ...agent,
          state: 'ready' as const,
          release: 'ready' as const,
          modelConfig: FIXTURE_MODEL_CONFIG,
          toolset: [...FIXTURE_TOOLSET],
        }));
      for (const agent of publicAgents) {
        agents.set(keyOf(agent.namespace, agent.name), agent);
      }
      // Built as the data set builds them (`models`), but from the
      // organizations the state starts with, which the public agents above
      // come from too: every agent's model exists, also where a test
      // changed an organization after the data set was built.
      const models = new Map<string, FixtureModel>(
        buildModels(
          [
            this.data.installations.find(i => i.name === installation) ?? {
              name: installation,
              state: 'reachable',
            },
          ],
          organizations,
          inInstallation(this.data.agents, installation),
        ).map(model => [
          keyOf(model.namespace, model.name),
          fixtureModelOf(model),
        ]),
      );
      const members = new Map<string, OrganizationMember[]>();
      for (const organization of organizations) {
        if (organization.namespace) {
          members.set(organization.namespace, membersOf(organization));
        }
      }
      if (takesToolApproval(installation)) {
        seedException(installation, agents);
      }
      if (installation === UNCONFIRMED_AGENT_INSTALLATION) {
        seedUnconfirmed(agents);
      }
      seedCodingHarness(agents);
      state = {
        organizations,
        publicNamespaces,
        agents,
        models,
        members,
        erasing: new Map(),
        creating: new Map(),
      };
      if (installation === INCOMPLETE_MODEL_INSTALLATION) {
        OLDER_CHART_INSTALLATIONS.add(state);
      }
      this.installations.set(installation, state);
    }
    this.finishErasures(state);
    this.finishCreates(state);
    this.finishRelabels(state);
    return state;
  }

  /**
   * Turns the release of the agent marked `writesWithdrawn` unconfirmed
   * once its time is up: from then on every read and write finds it so.
   */
  private finishRelabels(state: InstallationState): void {
    for (const agent of state.agents.values()) {
      if (agent.relabelsAt !== undefined && this.now() >= agent.relabelsAt) {
        delete agent.relabelsAt;
        labelUnconfirmed(agent);
      }
    }
  }

  private changed(): void {
    this.revision++;
  }

  /**
   * Answers a write that takes an idempotency key once: a retry with the
   * same key gets the first answer and writes nothing.
   */
  private once<T>(
    installation: string,
    tool: string,
    requestId: unknown,
    write: () => T,
  ): T {
    if (typeof requestId !== 'string' || !requestId) {
      return write();
    }
    const key = `${installation}/${tool}/${requestId}`;
    if (!this.answered.has(key)) {
      this.answered.set(key, write());
    }
    return this.answered.get(key) as T;
  }

  // Organizations

  private erasureKey(organization: FixtureOrganizationState): string {
    return organization.name;
  }

  /**
   * Gives an organization created here its namespace and members once the
   * operator would have reported it ready: {@link SETTLE_MS} after the
   * create.
   */
  private finishCreates(state: InstallationState): void {
    let done = false;
    for (const [name, since] of state.creating) {
      if (this.now() - since < SETTLE_MS) {
        continue;
      }
      state.creating.delete(name);
      const organization = state.organizations.find(
        candidate => candidate.name === name,
      );
      if (!organization) {
        continue;
      }
      organization.namespace = `agents-${name}`;
      organization.state = 'ready';
      state.publicNamespaces.set(publicNamespaceName(name), name);
      state.members.set(organization.namespace, membersOf(organization));
      done = true;
    }
    if (done) {
      this.changed();
    }
  }

  /** Drops the organizations whose erase went through its last step. */
  private finishErasures(state: InstallationState): void {
    const done = state.organizations.filter(organization => {
      const since = state.erasing.get(this.erasureKey(organization));
      return (
        since !== undefined &&
        this.now() - since >= ERASURE_STEPS.length * SETTLE_MS
      );
    });
    for (const organization of done) {
      state.erasing.delete(this.erasureKey(organization));
      state.organizations = state.organizations.filter(
        other => other !== organization,
      );
      const { namespace } = organization;
      const publicNamespace = this.publicNamespaceOf(state, organization.name);
      if (namespace) {
        state.members.delete(namespace);
      }
      for (const erased of [namespace, publicNamespace]) {
        if (!erased) {
          continue;
        }
        for (const [key, agent] of state.agents) {
          if (agent.namespace === erased) state.agents.delete(key);
        }
        for (const [key, model] of state.models) {
          if (model.namespace === erased) state.models.delete(key);
        }
      }
      if (publicNamespace) {
        state.publicNamespaces.delete(publicNamespace);
      }
    }
    if (done.length > 0) {
      this.changed();
    }
  }

  /** An organization as agent-manager lists it, on its erase's current step. */
  private listed(
    installation: string,
    organization: FixtureOrganizationState,
  ): ListedOrganization {
    const state = this.stateOf(installation);
    const publicNamespace = this.publicNamespaceOf(state, organization.name);
    const listed: ListedOrganization = {
      ...listedOrganizationOf(organization),
      ...(publicNamespace && { publicNamespace }),
    };
    if (publicNamespace && listed.organization) {
      listed.organization = { ...listed.organization, publicNamespace };
    }
    const since = state.erasing.get(this.erasureKey(organization));
    if (since !== undefined && listed.organization) {
      const step = Math.min(
        Math.floor((this.now() - since) / SETTLE_MS),
        ERASURE_STEPS.length - 1,
      );
      listed.organization.erasureStep = ERASURE_STEPS[step];
    }
    return listed;
  }

  private organizationIn(
    installation: string,
    namespace: string,
  ): FixtureOrganizationState {
    const organization = this.stateOf(installation).organizations.find(
      candidate => candidate.namespace === namespace,
    );
    if (!organization) {
      throw refusal(
        'not_found',
        `no organization has the namespace ${namespace}`,
      );
    }
    return organization;
  }

  /** An organization whose namespace may still be written to. */
  private writableIn(
    installation: string,
    namespace: string,
  ): FixtureOrganizationState {
    const organization = this.organizationIn(installation, namespace);
    if (organization.state === 'deleting') {
      throw refusal(
        'conflict',
        `the organization ${organization.name} is being erased`,
      );
    }
    return organization;
  }

  /**
   * Refuses a write of an agent in `namespace` the person may not make: in
   * an organization namespace, the editor role; in a public namespace, its
   * organization's admins only, as agent-platform-operator binds no member
   * there. Neither while the organization is being erased.
   */
  private mustWriteAgentsIn(installation: string, namespace: string): void {
    const state = this.stateOf(installation);
    const owner = state.publicNamespaces.get(namespace);
    if (owner === undefined) {
      this.mustCreateAgentsIn(this.writableIn(installation, namespace));
      return;
    }
    const organization = state.organizations.find(
      candidate => candidate.name === owner,
    );
    if (!organization || !permissionsOf(organization.role).manage) {
      throw refusal(
        'forbidden',
        `${FIXTURE_USER.email} may not write agents in the public namespace of the organization ${owner}: only its admins do.`,
      );
    }
    if (organization.state === 'deleting') {
      throw refusal(
        'conflict',
        `the organization ${organization.name} is being erased`,
      );
    }
  }

  /**
   * Refuses a namespace that is neither an organization namespace nor a
   * public namespace, as agent-manager refuses an organization it does not
   * know.
   */
  private mustKnowNamespace(installation: string, namespace: string): void {
    if (!this.stateOf(installation).publicNamespaces.has(namespace)) {
      this.organizationIn(installation, namespace);
    }
  }

  private organizationNamed(
    installation: string,
    name: string,
  ): FixtureOrganizationState {
    const organization = this.stateOf(installation).organizations.find(
      candidate => candidate.name === name,
    );
    if (!organization) {
      throw refusal('not_found', `Organization ${name} not found`);
    }
    return organization;
  }

  private mustManage(organization: FixtureOrganizationState): void {
    if (!permissionsOf(organization.role).manage) {
      throw refusal(
        'forbidden',
        `${FIXTURE_USER.email} may not manage the organization ${organization.name}: that needs the admin role there.`,
      );
    }
  }

  private mustCreateAgentsIn(organization: FixtureOrganizationState): void {
    if (!permissionsOf(organization.role).createAgents) {
      throw refusal(
        'forbidden',
        `${FIXTURE_USER.email} may not create agents in the organization ${organization.name}: that needs the editor role there.`,
      );
    }
  }

  listOrganizations(installation: string): OrganizationListing {
    return {
      organizations: this.stateOf(installation).organizations.map(
        organization => this.listed(installation, organization),
      ),
    };
  }

  /**
   * The namespace of the organization `name`, as agent-manager finds it for
   * every tool that takes an organization by its name: refused, nothing
   * written, while the organization does not exist or the operator has not
   * reported its namespace.
   */
  organizationNamespace(installation: string, name: string): string {
    const organization = this.stateOf(installation).organizations.find(
      candidate => candidate.name === name,
    );
    if (!organization) {
      throw refusal(
        'not_found',
        `organization ${name} not found; list_organizations lists yours`,
      );
    }
    if (!organization.namespace) {
      throw refusal(
        'conflict',
        `organization ${name} is not ready yet: agent-platform-operator has not reported its namespace (the agentPlatform entry of status.namespaces); nothing was written, try again shortly`,
      );
    }
    return organization.namespace;
  }

  /** The name of the organization whose namespace `namespace` is, if any. */
  organizationOfNamespace(
    installation: string,
    namespace: string,
  ): string | undefined {
    return this.stateOf(installation).organizations.find(
      candidate => candidate.namespace === namespace,
    )?.name;
  }

  /** The public namespace of the organization `name`, if it has one. */
  private publicNamespaceOf(
    state: InstallationState,
    name: string,
  ): string | undefined {
    for (const [namespace, organization] of state.publicNamespaces) {
      if (organization === name) {
        return namespace;
      }
    }
    return undefined;
  }

  /**
   * The public namespace of the organization `name`, as agent-manager finds
   * it for a tool called with `organization` and `public: true`: every
   * person reaches it, member or not. Refused while the organization has
   * none.
   */
  publicNamespace(installation: string, name: string): string {
    const namespace = this.publicNamespaceOf(this.stateOf(installation), name);
    if (!namespace) {
      throw refusal(
        'not_found',
        `organization ${name} not found; list_agents with public: true lists the public namespaces you may read`,
      );
    }
    return namespace;
  }

  /**
   * The organization whose public namespace `namespace` is, by the
   * namespace's labels as agent-manager reads them; `undefined` for any
   * other namespace.
   */
  organizationOfPublicNamespace(
    installation: string,
    namespace: string,
  ): string | undefined {
    return this.stateOf(installation).publicNamespaces.get(namespace);
  }

  /**
   * `list_agents` with `public: true` and no `organization`: the agents of
   * every public namespace, each with its organization, and the public
   * namespaces that hold one or a muster MCP server (the data set's
   * connectors of the public namespaces). An empty public namespace is named
   * nowhere.
   */
  listPublicAgents(installation: string): {
    agents: (PublicAgentSummary & { public: true })[];
    publicNamespaces: PublicNamespace[];
    public: true;
  } {
    const state = this.stateOf(installation);
    const agents = [...state.agents.values()]
      .filter(agent => state.publicNamespaces.has(agent.namespace))
      .map(stored => {
        const answer = this.getAgent(
          installation,
          stored.namespace,
          stored.name,
        );
        return {
          name: answer.name,
          namespace: answer.namespace,
          organization: state.publicNamespaces.get(stored.namespace)!,
          public: true as const,
          ...(answer.displayName && { displayName: answer.displayName }),
          ...(answer.description && { description: answer.description }),
          ...(answer.tags && { tags: answer.tags }),
          ...(answer.modelConfig && { modelConfig: answer.modelConfig }),
          ...(answer.harness && { harness: answer.harness }),
          ...(answer.toolset && { toolset: answer.toolset }),
          ...(answer.defaultWorkspace && {
            defaultWorkspace: answer.defaultWorkspace,
          }),
          ready: answer.ready,
        };
      })
      .sort(
        (a, b) =>
          a.namespace.localeCompare(b.namespace) ||
          a.name.localeCompare(b.name),
      );
    const withServers = inInstallation(
      this.data.organizationConnectors ?? [],
      installation,
    ).flatMap(connector =>
      connector.namespace && state.publicNamespaces.has(connector.namespace)
        ? [connector.namespace]
        : [],
    );
    const publicNamespaces = [
      ...new Set([...agents.map(agent => agent.namespace), ...withServers]),
    ]
      .sort()
      .map(namespace => ({
        namespace,
        organization: state.publicNamespaces.get(namespace)!,
      }));
    return { agents, publicNamespaces, public: true };
  }

  private erasureOf(
    installation: string,
    organization: FixtureOrganizationState,
  ): OrganizationErasure | undefined {
    const { namespace } = organization;
    if (!namespace) {
      return undefined;
    }
    const agents = this.agentsIn(installation, namespace).map(
      agent => agent.name,
    );
    const models = this.modelsIn(installation, namespace);
    return {
      namespace,
      agents,
      helmReleases: agents,
      models: models.map(model => model.name),
      connectors: connectorsOf().map(connector => connector.name),
      egressPolicies: this.egressPoliciesIn(installation, namespace).map(
        policy => policy.name,
      ),
      credentials: [
        // A Secret that does not exist is not erased.
        ...models.flatMap(model =>
          model.secret && !model.keyMissing ? [model.secret] : [],
        ),
        ...connectorsOf().flatMap(connector =>
          connector.credentials.map(credential => credential.secret),
        ),
      ],
      members: [
        ...new Set(
          (this.stateOf(installation).members.get(namespace) ?? []).map(
            member => member.binding,
          ),
        ),
      ],
      sessions: this.sessionsOf(installation, namespace),
      organizationNamespace: `org-${organization.name}`,
      kept: "The organization's history in git, and the session tombstones.",
    };
  }

  /** The sessions an erase of the namespace deletes, per agent. */
  private sessionsOf(
    installation: string,
    namespace: string,
  ): OrganizationAgentSessions[] {
    const counts = new Map<string, OrganizationAgentSessions>();
    for (const session of inInstallation(this.data.sessions, installation)) {
      if (session.agent.namespace !== namespace) {
        continue;
      }
      const agent = session.agent.name;
      const entry = counts.get(agent) ?? { agent, running: 0, stopped: 0 };
      if (session.state === 'suspended' || session.state === 'failed') {
        entry.stopped++;
      } else {
        entry.running++;
      }
      counts.set(agent, entry);
    }
    return [...counts.values()];
  }

  getOrganization(installation: string, name: string): OrganizationDetails {
    const organization = this.organizationNamed(installation, name);
    this.mustManage(organization);
    const { organization: details } = this.listed(installation, organization);
    const erases = this.erasureOf(installation, organization);
    return { organization: details!, ...(erases && { erases }) };
  }

  deleteOrganization(
    installation: string,
    request: { name: string; confirm?: string; mode?: string },
  ): OrganizationDeleteResult {
    const organization = this.organizationNamed(installation, request.name);
    this.mustManage(organization);
    // Without the typed name, mode commit is the pull request that removes
    // its file, never merged: the organization stays as it is. With it, an
    // erase: Erase now sends both.
    if (request.mode === 'commit' && request.confirm === undefined) {
      mustCommitOrganization(installation, organization);
      const erases = this.erasureOf(installation, organization);
      const commit = organizationPullRequest('delete', organization.name);
      return {
        organization: this.listed(installation, organization).organization!,
        ...(erases && { erases }),
        deleted: false,
        next: `merge the pull request ${commit.pullRequest}; ${commit.review}`,
        commit,
      };
    }
    const expected = this.erasureKey(organization);
    if (request.confirm !== expected) {
      throw refusal(
        'invalid_request',
        `confirm with ${expected} to erase the organization`,
      );
    }
    const erases = this.erasureOf(installation, organization);
    const { erasing } = this.stateOf(installation);
    if (!erasing.has(expected)) {
      erasing.set(expected, this.now());
      organization.state = 'deleting';
      this.changed();
    }
    const { organization: details } = this.listed(installation, organization);
    return {
      organization: details!,
      ...(erases && { erases }),
      deleted: true,
      next: 'The operator erases the organization namespace, step by step.',
    };
  }

  createOrganization(
    installation: string,
    request: OrganizationCreateRequest,
  ): OrganizationCreateResult {
    const state = this.stateOf(installation);
    const name = request.name ?? '';
    // As agent-manager checks `create` on Organizations first.
    if (fixtureScenario() === 'no-org-create') {
      throw refusal(
        'forbidden',
        `${FIXTURE_USER.email} may not create Organizations: that needs the agent-platform:organizations-admin role`,
      );
    }
    if (!/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(name) || name.length > 56) {
      throw refusal(
        'invalid_request',
        `Organization name ${JSON.stringify(name)}: lowercase letters, digits and hyphens, at most 56 characters`,
      );
    }
    if (state.organizations.some(candidate => candidate.name === name)) {
      throw refusal(
        'conflict',
        `Organization ${name} exists with the Agent Platform; update_organization changes it`,
      );
    }
    const admins: OrganizationSubject[] = [
      ...(request.adminGroups ?? []).map(group => ({
        kind: 'Group',
        name: group,
      })),
      ...(request.adminUsers ?? []).map(user => ({ kind: 'User', name: user })),
    ];
    if (request.mode === 'commit') {
      if (installation !== ORGANIZATION_PULL_REQUEST_INSTALLATION) {
        throw refusal(
          'unsupported',
          'mode commit is not configured for organizations on this installation (no organizations repository): use mode apply',
        );
      }
      // Nothing live: the organization exists once the pull request merges.
      const commit = organizationCreatePullRequest(name);
      return {
        organization: {
          name,
          ...(request.displayName && { displayName: request.displayName }),
          admins,
          harnesses: [],
          workerReplicas: 1,
        },
        created: false,
        next: `merge the pull request ${commit.pullRequest}; ${commit.review}`,
        commit,
      };
    }
    const organization: FixtureOrganizationState = {
      installation,
      name,
      displayName: request.displayName ?? '',
      state: 'pending',
      // The person who created it manages it.
      role: 'admin',
      shows: organizationShows(
        this.data.installations.find(i => i.name === installation)?.state ??
          'unknown',
        'pending',
        'admin',
      ),
      admins,
    };
    state.organizations.push(organization);
    state.creating.set(name, this.now());
    this.changed();
    return {
      organization: this.listed(installation, organization).organization!,
      created: true,
      next: 'agent-platform-operator creates the organization namespace and binds spec.admins to agent-platform:admin there; list_organizations and get_organization show the namespace once it reports it',
    };
  }

  updateOrganizationAdmins(
    installation: string,
    request: OrganizationAdminsUpdate,
  ): OrganizationUpdateResult {
    const organization = this.organizationNamed(installation, request.name);
    this.mustManage(organization);
    const before = this.listed(installation, organization).organization!;
    if (request.mode === 'commit') {
      // The pull request that changes its file, never merged: the admins
      // stay as they are.
      mustCommitOrganization(installation, organization);
      return {
        before,
        after: before,
        changed: ['admins'],
        commit: organizationPullRequest('update', organization.name),
      };
    }
    const current = adminsOf(before.admins);
    const groups = request.adminGroups ?? current.adminGroups;
    const users = request.adminUsers ?? current.adminUsers;
    organization.admins = [
      ...groups.map(group => ({ kind: 'Group', name: group })),
      ...users.map(user => ({ kind: 'User', name: user })),
    ];
    const { namespace } = organization;
    if (namespace) {
      const members = this.stateOf(installation).members.get(namespace) ?? [];
      this.stateOf(installation).members.set(
        namespace,
        groupsFirst([
          ...adminMembersOf(organization.admins),
          ...members.filter(member => member.binding !== FIRST_ADMINS_BINDING),
        ]),
      );
    }
    this.changed();
    return {
      before,
      after: this.listed(installation, organization).organization!,
      changed: ['admins'],
    };
  }

  listMembers(installation: string, namespace: string): OrganizationMember[] {
    this.organizationIn(installation, namespace);
    return this.stateOf(installation).members.get(namespace) ?? [];
  }

  addMember(installation: string, request: FixtureMemberRequest): MemberResult {
    const organization = this.writableIn(installation, request.namespace);
    this.mustManage(organization);
    if ((request.role as string | undefined) === 'admin') {
      throw refusal(
        'invalid_request',
        `the member tools do not give or remove the admin role: the admins are ${ADMINS_FROM}`,
      );
    }
    const role = request.role ?? 'user';
    const member: OrganizationMember = {
      kind: request.group ? 'Group' : 'User',
      name: request.group ?? request.user!,
      role,
      binding: bindingOf(role),
    };
    const members = this.listMembers(installation, request.namespace);
    const exists = members.some(
      candidate =>
        candidate.kind === member.kind &&
        candidate.name === member.name &&
        candidate.role === role,
    );
    if (!exists) {
      this.stateOf(installation).members.set(
        request.namespace,
        groupsFirst([...members, member]),
      );
      this.changed();
    }
    return {
      organization: organization.name,
      namespace: request.namespace,
      member,
      changed: !exists,
      bindings: [member.binding],
    };
  }

  removeMember(
    installation: string,
    request: FixtureMemberRequest,
  ): MemberResult {
    const organization = this.writableIn(installation, request.namespace);
    this.mustManage(organization);
    const kind = request.group ? 'Group' : 'User';
    const name = request.group ?? request.user!;
    const members = this.listMembers(installation, request.namespace);
    // An admin stays one: the admins are the Organization's spec.admins.
    const removed = members.filter(
      member =>
        member.kind === kind &&
        member.name === name &&
        member.role !== 'admin' &&
        (request.role === undefined || member.role === request.role),
    );
    if (removed.length === 0) {
      throw refusal(
        'not_found',
        `${name} has no role in the organization ${organization.name}`,
      );
    }
    const kept = members.filter(member => !removed.includes(member));
    this.stateOf(installation).members.set(request.namespace, kept);
    this.changed();
    return {
      organization: organization.name,
      namespace: request.namespace,
      member: removed[0],
      changed: true,
      bindings: removed.map(member => member.binding),
    };
  }

  listConnectors(
    installation: string,
    namespace: string,
  ): OrganizationConnector[] {
    this.organizationIn(installation, namespace);
    return connectorsOf();
  }

  listEgressPolicies(
    installation: string,
    namespace: string,
  ): AgentManagerEgressPolicy[] {
    if (namespace !== FIXTURE_PLATFORM_NAMESPACE) {
      this.mustKnowNamespace(installation, namespace);
    }
    const failure = this.data.egressReadFailures.find(
      candidate =>
        candidate.installation === installation &&
        candidate.namespace === namespace,
    );
    if (failure) {
      throw refusal(
        'backend_error',
        `listing the EgressPolicies of ${namespace}: the server is currently unable to handle the request`,
      );
    }
    return this.egressPoliciesIn(installation, namespace);
  }

  /** The EgressPolicies of a namespace, as the data set seeds them. */
  private egressPoliciesIn(
    installation: string,
    namespace: string,
  ): AgentManagerEgressPolicy[] {
    const seeded = this.data.egressPolicies
      .filter(
        policy =>
          policy.installation === installation &&
          policy.namespace === namespace,
      )
      .map(({ name, destinations }) => ({ name, namespace, destinations }));
    const prefix = `${installation}/${namespace}/`;
    const policies = new Map(seeded.map(policy => [policy.name, policy]));
    for (const [id, policy] of this.editedEgressPolicies) {
      if (id.startsWith(prefix)) policies.set(policy.name, policy);
    }
    return [...policies.values()];
  }

  setOrganizationEgressPolicy(
    installation: string,
    namespace: string,
    request: OrganizationEgressPolicyRequest,
  ): ResourceResult {
    const organization = this.writableNamed(installation, request.organization);
    this.mustManage(organization);
    return this.once(
      installation,
      'set_organization_egress_policy',
      request.requestId,
      () => {
        const { name, mode, create, expectedDestinations } = request;
        const current = this.egressPoliciesIn(installation, namespace).find(
          policy => policy.name === name,
        );
        if (current && create) {
          throw refusal(
            'already_exists',
            `EgressPolicy ${namespace}/${name} exists already.`,
          );
        }
        if (
          expectedDestinations &&
          (!current ||
            JSON.stringify(current.destinations) !==
              JSON.stringify(expectedDestinations))
        ) {
          throw refusal(
            'conflict',
            `EgressPolicy ${namespace}/${name} changed. Reload before editing it again.`,
          );
        }
        const result: ResourceResult = {
          namespace,
          name,
          kind: 'egressPolicy',
          created: !current,
        };
        if (mode === 'commit') {
          mustCommitOrganization(installation, organization);
          const { commit } = committedCredential(result);
          return { ...result, commit };
        }
        const destinations = request.destinations.map(destination => {
          if (!destination.credentialHeader) return destination;
          const previous = current?.destinations.find(
            entry => entry.origin === destination.origin,
          );
          return {
            ...destination,
            credentialSecret:
              destination.credentialSecret ??
              previous?.credentialSecret ??
              `tenant-credential-egresspolicy-${name}`,
            credentialKey: destination.credentialKey ?? 'token',
          };
        });
        this.editedEgressPolicies.set(`${installation}/${namespace}/${name}`, {
          namespace,
          name,
          destinations,
        });
        return result;
      },
    );
  }

  // Models and their keys

  private modelsIn(installation: string, namespace: string): FixtureModel[] {
    return [...this.stateOf(installation).models.values()].filter(
      model => model.namespace === namespace,
    );
  }

  listModelConfigs(
    installation: string,
    namespace: string,
  ): AgentManagerModelConfig[] {
    return this.modelsIn(installation, namespace).map(model => ({
      name: model.name,
      namespace: model.namespace,
      provider: model.provider,
      model: model.model,
      accepted: true,
      // kagent finds no key Secret for a model whose key is missing.
      resolvedRefs: !model.keyMissing,
      ...(model.secret && {
        credentialSecret: model.secret,
        credentialKey: model.key,
      }),
      default: model.default,
      ...(model.helmRelease && { managedBy: 'Helm' }),
      ...(model.displayName && { displayName: model.displayName }),
      ...(model.maxTokens && { maxTokens: model.maxTokens }),
      ...(providerSettings(model.provider).caching && {
        promptCaching: model.promptCaching === true,
        ...(model.promptCaching && model.cacheTTL
          ? { cacheTTL: model.cacheTTL }
          : {}),
      }),
    }));
  }

  /**
   * Where a model write lands: an organization's namespace, which takes its
   * admin role, or the installation's (`undefined`, platform scope), which
   * takes a cluster admin, as the fixture person is everywhere.
   */
  private modelTarget(
    installation: string,
    namespace: string,
  ): FixtureOrganizationState | undefined {
    if (namespace === FIXTURE_PLATFORM_NAMESPACE) {
      return undefined;
    }
    // A public namespace's model is written by its organization's admins.
    const owner = this.stateOf(installation).publicNamespaces.get(namespace);
    const organization =
      owner === undefined
        ? this.writableIn(installation, namespace)
        : this.writableNamed(installation, owner);
    this.mustManage(organization);
    return organization;
  }

  /** An organization, by its name, whose namespaces may still be written. */
  private writableNamed(
    installation: string,
    name: string,
  ): FixtureOrganizationState {
    const organization = this.organizationNamed(installation, name);
    if (organization.state === 'deleting') {
      throw refusal(
        'conflict',
        `the organization ${organization.name} is being erased`,
      );
    }
    return organization;
  }

  /** agent-manager's refusal to write a model another tool renders. */
  private mustNotBeHelms(model: FixtureModel): void {
    if (model.helmRelease) {
      throw refusal(
        'gitops_owned',
        `ModelConfig ${model.namespace}/${model.name} is managed by Helm: change it through that owner`,
      );
    }
  }

  private markDefault(installation: string, model: FixtureModel): void {
    for (const other of this.modelsIn(installation, model.namespace)) {
      other.default = other === model;
    }
  }

  private defaultModelIn(
    installation: string,
    namespace: string,
  ): string | undefined {
    return this.modelsIn(installation, namespace).find(model => model.default)
      ?.name;
  }

  setOrganizationModel(
    installation: string,
    request: OrganizationModelRequest,
  ): ResourceResult {
    const organization = this.modelTarget(installation, request.namespace);
    if (request.dryRun) {
      return this.writeModel(installation, organization, request);
    }
    return this.once(
      installation,
      'set_organization_model',
      request.requestId,
      () => this.writeModel(installation, organization, request),
    );
  }

  /**
   * model-manager's `create_model` and `update_model`. Unlike agent-manager's
   * write, a first model does not become the default, and mode commit changes
   * nothing live.
   */
  writeAgentModel(installation: string, request: OrganizationModelRequest) {
    const { namespace, name } = request;
    const organization = this.modelTarget(installation, namespace);
    const before = this.modelsIn(installation, namespace).find(
      model => model.default,
    )?.name;
    const commits = request.mode === 'commit';
    this.writeModel(installation, organization, {
      ...request,
      dryRun: request.dryRun || commits,
    });
    const written = this.modelsIn(installation, namespace).find(
      model => model.name === name,
    );
    if (written && request.create) {
      written.managedBy = 'model-manager';
      if (before === undefined) written.default = false;
    }
    return {
      model: { name, default: written?.default === true },
      ...(commits && {
        commit: modelManagerPullRequest(
          request.create ? 'create' : 'update',
          name,
        ),
      }),
    };
  }

  /**
   * model-manager's `replace_model_key`: a new Secret this model alone reads,
   * and its new endpoint in the same write.
   */
  replaceModelKey(
    installation: string,
    request: {
      namespace: string;
      name: string;
      requestId: string;
      baseUrl?: string;
      mode: 'apply' | 'commit';
    },
  ): { mode: 'apply' | 'commit'; commit?: OrganizationCommit } {
    const { namespace, name, requestId, baseUrl, mode } = request;
    this.modelTarget(installation, namespace);
    const model = this.modelsIn(installation, namespace).find(
      candidate => candidate.name === name,
    );
    if (!model?.secret) {
      throw refusal(
        'invalid_request',
        'this model has no API key reference to replace',
      );
    }
    this.mustNotBeHelms(model);
    if (baseUrl?.toLowerCase().startsWith('http:')) {
      throw refusal(
        'invalid_request',
        'a model with a key needs an https baseUrl, or the key is sent unencrypted',
      );
    }
    if (mode === 'commit') {
      return { mode, commit: modelManagerPullRequest('replace-key', name) };
    }
    return this.once(installation, 'replace_model_key', requestId, () => {
      if (baseUrl !== undefined) {
        this.configureModel(model, {
          namespace,
          name,
          endpoint: baseUrl,
        } as OrganizationModelRequest);
      }
      model.secret = `tenant-credential-model-${requestId.slice(0, 5)}`;
      delete model.keyMissing;
      this.changed();
      return { mode };
    });
  }

  setDefaultModel(
    installation: string,
    namespace: string,
    name: string,
    mode: 'apply' | 'commit',
    dryRun: boolean,
  ) {
    this.modelTarget(installation, namespace);
    const models = this.modelsIn(installation, namespace);
    const model = models.find(candidate => candidate.name === name);
    if (!model) {
      throw refusal('not_found', `ModelConfig ${namespace}/${name}`);
    }
    const previous = models.filter(
      candidate => candidate !== model && candidate.default,
    );
    const result = { name, namespace, mode, dryRun };
    if (model.default && previous.length === 0) {
      return result;
    }
    for (const candidate of [model, ...previous]) {
      this.mustNotBeHelms(candidate);
    }
    if (mode === 'commit') {
      return {
        ...result,
        commit: {
          ...modelManagerPullRequest('set-default', name),
          ...(dryRun && { pullRequest: undefined, number: undefined }),
        },
      };
    }
    if (!dryRun) {
      this.markDefault(installation, model);
      this.changed();
    }
    return result;
  }

  /** `delete_organization_object` for a model: the ModelConfig and its key. */
  deleteOrganizationObject(
    installation: string,
    request: {
      namespace: string;
      name: string;
      kind: string;
      dryRun?: boolean;
    },
  ): ResourceResult {
    if (request.kind !== 'model') {
      throw refusal(
        'invalid_request',
        `fixture mode deletes models only, not a ${request.kind}`,
      );
    }
    this.modelTarget(installation, request.namespace);
    const { models } = this.stateOf(installation);
    const key = keyOf(request.namespace, request.name);
    const model = models.get(key);
    if (!model) {
      throw refusal(
        'not_found',
        `model ${request.name} not found in ${request.namespace}`,
      );
    }
    this.mustNotBeHelms(model);
    if (!request.dryRun) {
      models.delete(key);
      this.changed();
    }
    return {
      namespace: request.namespace,
      kind: 'model',
      name: request.name,
      deleted: !request.dryRun,
      defaultModel: this.defaultModelIn(installation, request.namespace),
      note: 'its credential Secret, if any, stays: another object may name it',
    };
  }

  /**
   * Writes the request's settings into the model as agent-manager does, and
   * refuses what it refuses: Vertex AI settings on another provider, a
   * Vertex AI model without a valid location and project, an endpoint the
   * provider has no field for. Answers whether anything changed.
   */
  private configureModel(
    model: FixtureModel,
    request: OrganizationModelRequest,
    fresh = false,
  ): boolean {
    const before = JSON.stringify(model);
    if (isVertexProvider(model.provider)) {
      if (request.projectID) model.projectID = request.projectID;
      if (request.location) model.location = request.location;
      if (!VERTEX_LOCATION.test(model.location ?? '')) {
        throw refusal(
          'invalid_request',
          'Vertex AI requires a location: global, us, eu or a Google region such as europe-west1',
        );
      }
      if (!GOOGLE_PROJECT_ID.test(model.projectID ?? '')) {
        throw refusal(
          'invalid_request',
          'Vertex AI requires a Google project ID: 6 to 30 lowercase letters, digits or hyphens, starting with a letter',
        );
      }
    } else if (request.projectID || request.location) {
      throw refusal(
        'invalid_request',
        'projectID and location apply only to Vertex AI models',
      );
    }
    if (request.endpoint !== undefined) {
      if (!['OpenAI', 'Anthropic', 'Ollama'].includes(model.provider ?? '')) {
        if (request.endpoint) {
          throw refusal(
            'invalid_request',
            'endpoint is not supported for this provider',
          );
        }
      } else {
        model.endpoint = request.endpoint || undefined;
      }
    }
    if (request.displayName !== undefined) {
      model.displayName = request.displayName || undefined;
    }
    this.configureSettings(model, request, fresh);
    if (request.model) {
      model.model = request.model;
    }
    return JSON.stringify(model) !== before;
  }

  /**
   * The token limit and prompt caching, as agent-manager writes them: an
   * omitted setting keeps its value, `maxTokens: 0` removes the limit, a new
   * Anthropic model caches with `5m`, and a setting the provider's block
   * lacks is refused as the API server's strict dry run refuses it, naming
   * the field.
   */
  private configureSettings(
    model: FixtureModel,
    request: OrganizationModelRequest,
    fresh = false,
  ): void {
    const { maxTokens, caching } = providerSettings(model.provider);
    const unknown = (field: string) =>
      refusal(
        'invalid_request',
        `dry run of ${fresh ? 'create' : 'update'} ModelConfig ${model.namespace}/${model.name}: strict decoding error: unknown field "spec.${providerBlockKey(model.provider)}.${field}"`,
      );
    if (request.maxTokens !== undefined) {
      if (!maxTokens) throw unknown('maxTokens');
      if (request.maxTokens < 0) {
        throw refusal(
          'invalid_request',
          `maxTokens must be 0 (the provider's default) or more, not ${request.maxTokens}`,
        );
      }
      model.maxTokens = request.maxTokens || undefined;
    }
    let promptCaching = request.promptCaching;
    if (
      promptCaching === undefined &&
      fresh &&
      model.provider === 'Anthropic'
    ) {
      promptCaching = true;
    }
    if (promptCaching !== undefined) {
      if (!caching) throw unknown('promptCaching');
      model.promptCaching = promptCaching;
    }
    if (request.cacheTTL !== undefined && request.cacheTTL !== '') {
      if (!caching) throw unknown('cacheTTL');
      if (request.cacheTTL !== '5m' && request.cacheTTL !== '1h') {
        throw refusal(
          'invalid_request',
          `dry run of ${fresh ? 'create' : 'update'} ModelConfig ${model.namespace}/${model.name}: spec.${providerBlockKey(model.provider)}.cacheTTL: Unsupported value: "${request.cacheTTL}": supported values: "5m", "1h"`,
        );
      }
      model.cacheTTL = request.cacheTTL;
    } else if (promptCaching && !model.cacheTTL) {
      model.cacheTTL = DEFAULT_CACHE_TTL;
    }
  }

  private writeModel(
    installation: string,
    organization: FixtureOrganizationState | undefined,
    request: OrganizationModelRequest,
  ): ResourceResult {
    const { namespace, name } = request;
    const { models } = this.stateOf(installation);
    const existing = models.get(keyOf(namespace, name));
    if (existing && request.create) {
      throw refusal(
        'already_exists',
        `ModelConfig ${namespace}/${name} exists already: pick another name, or call without create to change or replace it`,
      );
    }
    if (
      installation === ORGANIZATION_PULL_REQUEST_INSTALLATION &&
      request.mode === 'commit' &&
      /secret|credential/.test(name)
    ) {
      throw refusal(
        'invalid_request',
        `layout: content/${namespace}/modelconfig-${name}.yaml is a secret file by its name or .sops.yaml: only v1 Secrets may be written to a secret file`,
      );
    }
    if (
      organization &&
      (request.endpoint ||
        request.insecureSkipTLSVerify ||
        request.noCredential)
    ) {
      throw refusal(
        'invalid_request',
        `endpoint, insecureSkipTLSVerify and noCredential apply only to installation models (namespace ${FIXTURE_PLATFORM_NAMESPACE})`,
      );
    }
    if (existing) {
      this.mustNotBeHelms(existing);
    }
    if (request.default) {
      for (const other of this.modelsIn(installation, namespace)) {
        if (other.default && other !== existing) {
          this.mustNotBeHelms(other);
        }
      }
    }
    if (existing) {
      if (request.provider && request.provider !== existing.provider) {
        throw refusal(
          'invalid_request',
          `model ${existing.name} keeps its provider ${existing.provider}: its key is that provider's`,
        );
      }
      // On a copy, kept only when every setting passes: a refused write
      // changes nothing, as the API server's dry run refuses it whole.
      const draft = { ...existing };
      const changed = this.configureModel(draft, request);
      if (request.dryRun) {
        return { namespace, kind: 'model', name, dryRun: true };
      }
      Object.assign(existing, draft);
      const makeDefault = Boolean(request.default) && !existing.default;
      if (makeDefault) {
        this.markDefault(installation, existing);
      }
      if (changed || makeDefault) {
        this.changed();
      }
      return {
        namespace,
        kind: 'model',
        name,
        created: false,
        defaultModel: this.defaultModelIn(installation, namespace),
      };
    }
    const provider = (request.provider ?? 'OpenAI') as FixtureModel['provider'];
    const vertex = isVertexProvider(provider);
    const credential = request.credentialSecret
      ? this.modelsIn(installation, namespace).find(
          other =>
            other.secret === request.credentialSecret &&
            other.key === request.credentialKey &&
            other.provider === provider &&
            !other.keyMissing,
        )
      : undefined;
    if (request.credentialSecret && !credential) {
      throw refusal(
        'not_found',
        'No model uses that credential reference in this namespace.',
      );
    }
    const model: FixtureModel = {
      namespace,
      name,
      provider,
      model: request.model ?? '',
      default: false,
      secret:
        credential?.secret ??
        (organization
          ? `${name}-model-key`
          : `${PLATFORM_CREDENTIAL_PREFIX}${name}`),
      key: credential?.key ?? keyNameOf(provider),
    };
    this.configureModel(model, request, true);
    if (request.noCredential) {
      if (vertex) {
        throw refusal(
          'invalid_request',
          'Vertex AI requires a service account credential',
        );
      }
      model.secret = '';
      model.key = '';
    }
    if (request.dryRun) {
      return { namespace, kind: 'model', name, dryRun: true };
    }
    // The key is entered on credential-api's page before the write
    // answers.
    models.set(keyOf(model.namespace, model.name), model);
    const isFirst = this.modelsIn(installation, model.namespace).length === 1;
    if (request.default || isFirst) {
      this.markDefault(installation, model);
    }
    this.changed();
    return {
      namespace: model.namespace,
      kind: 'model',
      name: model.name,
      created: true,
      defaultModel: this.defaultModelIn(installation, model.namespace),
      ...(model.secret && {
        credentials: [
          { secret: model.secret, key: model.key, state: 'present' as const },
        ],
      }),
    };
  }

  /** The objects of the namespace that read a Secret's key. */
  private readersOf(
    installation: string,
    namespace: string,
    secret: string,
    key: string,
  ): { kind: string; name: string }[] {
    const models = this.modelsIn(installation, namespace)
      .filter(model => model.secret === secret && model.key === key)
      .map(model => ({ kind: 'ModelConfig', name: model.name }));
    if (namespace === FIXTURE_PLATFORM_NAMESPACE) {
      return models;
    }
    return [
      ...models,
      ...this.egressPoliciesIn(installation, namespace)
        .filter(policy =>
          policy.destinations.some(
            destination =>
              destination.credentialSecret === secret &&
              destination.credentialKey === key,
          ),
        )
        .map(policy => ({ kind: 'EgressPolicy', name: policy.name })),
    ];
  }

  replaceCredential(
    installation: string,
    request: OrganizationCredentialReplacement,
  ): ResourceResult {
    const organization = this.modelTarget(installation, request.namespace);
    if (
      !organization &&
      !request.secret.startsWith(PLATFORM_CREDENTIAL_PREFIX)
    ) {
      throw refusal(
        'invalid_request',
        `agent-manager writes only ${PLATFORM_CREDENTIAL_PREFIX}* Secrets in the installation namespace: replace the value of Secret ${request.secret} where it is managed`,
      );
    }
    if (
      organization &&
      connectorsOf().some(connector =>
        connector.credentials.some(
          credential => credential.secret === request.secret,
        ),
      )
    ) {
      throw refusal(
        'unsupported',
        "a connector's credential cannot be entered yet; nothing was written",
      );
    }
    const readers = this.readersOf(
      installation,
      request.namespace,
      request.secret,
      request.key,
    );
    if (readers.length === 0) {
      throw refusal(
        'not_found',
        `no object of the organization reads ${request.secret}/${request.key}`,
      );
    }
    // In mode commit the write opens a pull request with the encrypted value
    // in the organization's content path.
    const commits = request.mode === 'commit' && organization !== undefined;
    if (commits) {
      mustCommitOrganization(installation, organization);
    }
    return this.once(
      installation,
      'replace_organization_credential',
      request.requestId,
      () => {
        const result: ResourceResult = {
          namespace: request.namespace,
          kind: 'credential',
          name: request.secret,
          created: false,
          credentials: [
            { secret: request.secret, key: request.key, state: 'present' },
          ],
        };
        if (commits) {
          return committedCredential(result);
        }
        // The key is entered on credential-api's page before the write
        // answers: models whose key Secret was missing now have it.
        for (const model of this.modelsIn(installation, request.namespace)) {
          if (
            model.keyMissing &&
            model.secret === request.secret &&
            model.key === request.key
          ) {
            delete model.keyMissing;
          }
        }
        this.changed();
        return result;
      },
    );
  }

  // Agents

  /**
   * An agent as it reads now: settled once the controller's time is up.
   * Until then the controller's verdict is still about the generation
   * before the write, and names that generation's model.
   */
  private view(agent: StoredAgent): FixtureAgentRecord {
    const {
      settlesAt,
      settledState,
      writtenAt,
      previousModelConfig,
      relabelsAt: _relabelsAt,
      createdAt: _,
      ...record
    } = agent;
    const generation = record.generation ?? 1;
    if (settlesAt === undefined || this.now() >= settlesAt) {
      return {
        ...record,
        state: settledState ?? record.state,
        observedGeneration: generation,
        ...(settlesAt !== undefined && {
          changedAt: new Date(settlesAt).toISOString(),
        }),
      };
    }
    return {
      ...record,
      observedGeneration: generation - 1,
      ...(previousModelConfig !== undefined && {
        observedModelConfig: previousModelConfig,
      }),
      ...(writtenAt !== undefined && {
        changedAt: new Date(writtenAt).toISOString(),
      }),
    };
  }

  /** The agents of an installation, by namespace and name. */
  agentRefs(installation: string): { namespace: string; name: string }[] {
    return [...this.stateOf(installation).agents.values()].map(agent => ({
      namespace: agent.namespace,
      name: agent.name,
    }));
  }

  private agentsIn(
    installation: string,
    namespace?: string,
  ): FixtureAgentRecord[] {
    return [...this.stateOf(installation).agents.values()]
      .filter(agent => namespace === undefined || agent.namespace === namespace)
      .map(agent => this.view(agent));
  }

  private stored(
    installation: string,
    namespace: string,
    name: string,
  ): StoredAgent {
    const agent = this.stateOf(installation).agents.get(keyOf(namespace, name));
    if (!agent) {
      throw refusal('not_found', `HelmRelease ${namespace}/${name} not found`);
    }
    return agent;
  }

  private agentAnswerOf(
    installation: string,
    agent: FixtureAgentRecord,
    grants: readonly AgentApprovalGrant[] = [],
    pending = false,
  ): AgentManagerAgent {
    const answer: AgentManagerAgent = {
      ...agentManagerAgentOf(agent),
      values: valuesOf(agent),
      // The kagent template's binding of the agent's muster server.
      tools: [{ server: agent.name }],
    };
    if (!takesToolApproval(installation)) {
      return answer;
    }
    return {
      ...answer,
      toolSettings: agent.tools ?? agent.toolset ?? FIXTURE_TOOLSET,
      ...(agent.defaultApproval && { defaultApproval: agent.defaultApproval }),
      ...(grants.length > 0 && { grants: grants.map(grant => ({ ...grant })) }),
      generation: agent.generation ?? 1,
      ...(installation !== WITHOUT_AGENT_ETAG && { etag: etagOf(agent) }),
      approvalSettings: true,
      // Bound to Sessions once the release ran its current generation.
      ...(pending
        ? { approvalEnforcement: 'pending' }
        : { approvalEnforcement: 'enforced', approvalEnforced: true }),
    };
  }

  getAgent(
    installation: string,
    namespace: string,
    name: string,
  ): AgentManagerAgent {
    const stored = this.stored(installation, namespace, name);
    // The first read of the agent marked `writesWithdrawn` sets the time
    // its labels turn unconfirmed; it still reads as it was.
    if (
      stored.seeded?.includes('writesWithdrawn') &&
      stored.managed === undefined &&
      stored.relabelsAt === undefined
    ) {
      stored.relabelsAt = this.now() + RELABEL_MS;
    }
    return this.agentAnswerOf(
      installation,
      this.view(stored),
      stored.grants,
      stored.settlesAt !== undefined && this.now() < stored.settlesAt,
    );
  }

  /**
   * `list_approval_grants`: the grants of a namespace's agents, all or on one
   * connector (muster's server key).
   */
  listApprovalGrants(
    installation: string,
    namespace: string | undefined,
    server: string | undefined,
  ): {
    grants: AgentApprovalGrant[];
    unreadable: string[];
    unreadableCount: number;
  } {
    // As agent-manager's review (`list helmreleases` in the namespace): the
    // guest reads where it manages agents. Without a namespace, every one it
    // may read; of the others, an organization's are only counted, never
    // named, the rest named as unreadable.
    const readable = this.managedNamespaces(installation);
    if (namespace !== undefined && !readable.includes(namespace)) {
      throw refusal(
        'forbidden',
        `you may not list helmreleases in namespace ${namespace}`,
      );
    }
    const scope = namespace ? [namespace] : readable;
    const agents = [...this.stateOf(installation).agents.values()];
    const others = namespace
      ? []
      : [
          ...new Set(
            agents
              .map(agent => agent.namespace)
              .filter(ns => !readable.includes(ns)),
          ),
        ].sort();
    const organizationNamespaces = new Set(
      this.stateOf(installation).organizations.map(
        organization => organization.namespace,
      ),
    );
    const unreadable = others.filter(ns => !organizationNamespaces.has(ns));
    const unreadableCount = others.length - unreadable.length;
    return {
      grants: agents
        .filter(agent => scope.includes(agent.namespace))
        .flatMap(agent =>
          (agent.grants ?? [])
            .filter(grant => !server || grant.server === server)
            .map(grant => ({
              ...grant,
              agent: { namespace: agent.namespace, name: agent.name },
              agentDisplayName: agent.displayName,
            })),
        ),
      unreadable,
      unreadableCount,
    };
  }

  /**
   * `set_agent_approval`: settings on entries of the list and its default;
   * an `Allow` over a connector's `Ask` only by its connector admin, which
   * records a grant. The save drops the other grants the guest is no admin
   * of, as every save does.
   */
  setAgentApproval(
    installation: string,
    args: AgentApprovalChange & {
      namespace: string;
      name: string;
      mode?: string;
    } & Record<string, unknown>,
  ) {
    // A grant lives on the release only: a release in git carries none.
    if (commitsAgent(args.mode, installation)) {
      throw refusal(
        'unsupported',
        'set_agent_approval writes live only here: a release in git carries no grant',
      );
    }
    refuseOtherToolsArgs('set_agent_approval', args);
    // As agent-manager: it refuses any argument it does not declare.
    for (const key of Object.keys(args)) {
      if (!SET_APPROVAL_ARGS.has(key)) {
        throw refusal(
          'invalid_request',
          `set_agent_approval does not take ${key}`,
        );
      }
    }
    this.mustWriteAgentsIn(installation, args.namespace);
    const agent = this.stored(installation, args.namespace, args.name);
    mustBeAt(installation, agent, args);
    const { before, tools, fallback, granted, kept, dropped, generation } =
      this.prepareApprovalChange(installation, agent, args);
    agent.tools = tools;
    agent.toolset = selectorsOf(tools);
    agent.defaultApproval = fallback;
    agent.grants = [...kept, ...granted];
    agent.generation = generation;
    agent.writtenAt = this.now();
    this.changed();
    return {
      agent: { namespace: agent.namespace, name: agent.name },
      tools,
      default: fallback ?? null,
      before: { tools: before, default: null },
      toolSettings: tools,
      defaultApproval: fallback,
      grants: agent.grants,
      dropped,
      sessionsUpdated: true,
      warnings: [],
      dryRun: false,
    };
  }

  private prepareApprovalChange(
    installation: string,
    agent: StoredAgent,
    args: AgentApprovalChange & { namespace: string },
  ) {
    this.mustTakeSettings(
      installation,
      args.namespace,
      Object.entries(args.settings ?? {})
        .filter(([, value]) => value)
        .map(([selector, value]) => ({ [selector]: value as never })),
      args.default,
    );
    if (args.settings === undefined && args.default === undefined) {
      throw refusal(
        'invalid_request',
        'set_agent_approval needs settings or default',
      );
    }
    const before = agent.tools ?? agent.toolset ?? FIXTURE_TOOLSET;
    const named = new Set<string>();
    const tools = [...before];
    for (const [selector, value] of Object.entries(args.settings ?? {})) {
      const index = tools.findIndex(entry => entrySelector(entry) === selector);
      if (index < 0) {
        throw refusal(
          'invalid_request',
          `settings: ${selector} is not an entry of the agent's tools; add it with update_agent_access first`,
        );
      }
      if (value !== '' && !isApprovalSetting(value)) {
        throw refusal(
          'invalid_request',
          `settings: ${selector}: must be Allow, Ask, Block or ""`,
        );
      }
      tools[index] = value === '' ? selector : { [selector]: value };
      named.add(selector);
    }
    let fallback = agent.defaultApproval;
    if (args.default !== undefined) {
      if (args.default !== '' && !isApprovalSetting(args.default)) {
        throw refusal(
          'invalid_request',
          'default: must be Allow, Ask, Block or ""',
        );
      }
      fallback = args.default === '' ? undefined : args.default;
      named.add('default');
    }
    const generation = (agent.generation ?? 1) + 1;
    const granted = grantsOfApproval(
      installation,
      tools,
      fallback,
      named,
      generation,
    );
    const { kept, dropped } = settleGrants(
      installation,
      (agent.grants ?? []).filter(
        grant =>
          !granted.some(
            next => next.entry === grant.entry && next.server === grant.server,
          ),
      ),
      tools,
      fallback,
      generation,
    );
    return { before, tools, fallback, granted, kept, dropped, generation };
  }

  getAgentStatus(
    installation: string,
    namespace: string,
    name: string,
  ): AgentStatus {
    const view = this.view(this.stored(installation, namespace, name));
    const answer = agentManagerAgentOf(view);
    const verdict: AgentStatusVerdict =
      !answer.exists || view.state === 'failed'
        ? 'failed'
        : VERDICT_OF[view.state];
    const summary = {
      ready: `${name} is ready on Harness ${answer.harness}.`,
      progressing: `The Harness is starting ${name}.`,
      failed: answer.exists
        ? `${name} failed: ModelConfig "${view.observedModelConfig ?? view.modelConfig}" not found.`
        : `The release of ${name} failed: ${answer.helmRelease?.message ?? ''}`,
      unknown: `The state of ${name} is not known.`,
    }[verdict];
    return {
      name,
      namespace,
      verdict,
      summary,
      ...(answer.status && { agent: answer.status }),
      ...(answer.helmRelease && {
        helmRelease: {
          exists: true,
          ready: answer.helmRelease.ready,
          suspended: answer.helmRelease.suspended,
          gitOpsOwned: answer.helmRelease.gitOpsOwned,
          deleting: answer.helmRelease.deleting,
        },
      }),
    };
  }

  /** The violations of an agent as it would be written. */
  private violationsOf(
    installation: string,
    agent: FixtureAgentRecord,
    mode: 'create' | 'update',
  ): string[] {
    const errors: string[] = [];
    if (!AGENT_NAME.test(agent.name)) {
      errors.push(
        `name: "${agent.name}" must be lowercase letters, digits and "-", start with a letter, end with a letter or digit, and be at most 53 characters long`,
      );
    }
    if (
      mode === 'create' &&
      this.stateOf(installation).agents.has(keyOf(agent.namespace, agent.name))
    ) {
      errors.push(`name: ${nameTaken(agent)}`);
    }
    if (!agent.displayName?.trim()) {
      errors.push('agent.displayName: is required');
    }
    const model = agent.modelConfig ?? FIXTURE_MODEL_CONFIG;
    if (!this.stateOf(installation).models.has(keyOf(agent.namespace, model))) {
      errors.push(
        `modelConfig: ModelConfig "${model}" not found in namespace ${agent.namespace}`,
      );
    }
    const harness = agent.harness ?? FIXTURE_HARNESS;
    const coding =
      harness === FIXTURE_CODING_HARNESS &&
      codingHarnessNamespaces(this.stateOf(installation).agents).has(
        agent.namespace,
      );
    if (harness !== FIXTURE_HARNESS && !coding) {
      errors.push(
        `harness: Harness "${agent.harness}" not found in namespace ${agent.namespace}`,
      );
    }
    // As agent-manager words it (`guardCoding`): a coding agent reaches its
    // Harness's origins only.
    for (const origin of coding ? (agent.egress ?? []) : []) {
      if (!FIXTURE_CODING_HARNESS_EGRESS.includes(origin)) {
        errors.push(
          `egress origin "${origin}" is not one of Harness ${harness}'s origins (${FIXTURE_CODING_HARNESS_EGRESS.join(
            ', ',
          )}): a coding agent reaches its Harness's origins only, which the platform sets`,
        );
      }
    }
    for (const ref of agent.egressPolicyRefs ?? []) {
      if (
        !this.egressPoliciesIn(installation, agent.namespace).some(
          policy => policy.name === ref,
        )
      ) {
        errors.push(
          `egressPolicyRefs: EgressPolicy "${ref}" not found in namespace ${agent.namespace}`,
        );
      }
    }
    // As agent-manager words its refusals (`requireConnectors`).
    const connectors = agent.connectors ?? [];
    const known = connectorsOf().map(connector => connector.name);
    const missing = connectors.filter(name => !known.includes(name));
    if (missing.length > 0) {
      errors.push(
        `connectors: RemoteMCPServer ${missing
          .map(name => `"${name}"`)
          .join(
            ', ',
          )} does not exist in namespace ${agent.namespace} (list_organization_connectors lists the organization's connectors)`,
      );
    }
    for (const name of connectors) {
      if (name === agent.name || name === MUSTER_BINDING) {
        errors.push(
          `connectors: RemoteMCPServer "${name}" is rendered by HelmRelease ${name}: it is an agent's muster binding, no connector (list_organization_connectors)`,
        );
      }
    }
    return errors;
  }

  private recordOf(installation: string, spec: AgentSpec): FixtureAgentRecord {
    const organization = this.stateOf(installation).organizations.find(
      candidate => candidate.namespace === spec.namespace,
    );
    return {
      installation,
      organization: organization?.name ?? spec.namespace,
      namespace: spec.namespace,
      name: spec.name,
      displayName: spec.displayName,
      description: spec.description ?? '',
      state: 'pending',
      release: 'ready',
      shows: 'An agent created while the page was open.',
      tags: spec.tags ?? [],
      systemMessage: spec.systemMessage,
      modelConfig: spec.modelConfig,
      harness: spec.harness || FIXTURE_HARNESS,
      iconUrl: spec.iconUrl,
      skills: spec.skills ?? [],
      plugins: spec.plugins ?? [],
      toolset: spec.tools ? selectorsOf(spec.tools) : (spec.toolset ?? []),
      ...(spec.tools && { tools: spec.tools }),
      ...(spec.default && { defaultApproval: spec.default }),
      egress: spec.egress ?? [],
      egressPolicyRefs: spec.egressPolicyRefs ?? [],
      connectors: spec.connectors ?? [],
      defaultWorkspace: spec.defaultWorkspace,
      generation: 1,
    };
  }

  private validation(
    installation: string,
    agent: FixtureAgentRecord,
    mode: 'create' | 'update',
  ): ValidateAgentResult {
    const errors = this.violationsOf(installation, agent, mode);
    return {
      valid: errors.length === 0,
      mode,
      ...(errors.length > 0 && { errors }),
      schemaVersion: '1.0.0',
      schemaSource: 'registry',
      manifests: manifestsOf(agent),
    };
  }

  /** `create_agent`'s and `validate_agent`'s checks of the tool list. */
  /**
   * agent-manager's refusal of settings for a namespace whose agent chart
   * source serves a chart without them.
   */
  private mustTakeSettings(
    installation: string,
    namespace: string,
    tools: readonly AgentToolEntry[] | undefined,
    fallback: unknown,
  ): void {
    const hasSettings =
      (tools ?? []).some(entry => typeof entry !== 'string') ||
      (fallback !== undefined && fallback !== '');
    if (
      hasSettings &&
      servesOlderChart(this.stateOf(installation), namespace)
    ) {
      throw refusal(
        'unsupported',
        `the agent chart ${OLDER_CHART} has no tool approval settings (tools, default); use a chart that has them`,
      );
    }
  }

  private checkCreateList(installation: string, spec: AgentSpec): void {
    if (!takesToolApproval(installation)) {
      if (spec.tools !== undefined || spec.default !== undefined) {
        throw refusal(
          'invalid_request',
          'create_agent does not take tools or default',
        );
      }
      return;
    }
    if (spec.tools !== undefined && spec.toolset !== undefined) {
      throw refusal(
        'invalid_request',
        'pass tools or toolset (deprecated), not both',
      );
    }
    if (spec.tools !== undefined) {
      toolListOf(spec.tools);
    }
    this.mustTakeSettings(
      installation,
      spec.namespace,
      spec.tools,
      spec.default,
    );
    if (spec.default !== undefined && !isApprovalSetting(spec.default)) {
      throw refusal('invalid_request', 'default: must be Allow, Ask or Block');
    }
    refuseAllowOverAsk(
      installation,
      'create_agent',
      [],
      spec.tools ?? [],
      spec.default,
      true,
    );
  }

  validateAgent(
    installation: string,
    spec: AgentSpec & { approval?: AgentApprovalChange },
  ): ValidateAgentResult {
    this.mustKnowNamespace(installation, spec.namespace);
    this.checkCreateList(installation, spec);
    const record = this.recordOf(installation, spec);
    const validation = this.validation(installation, record, 'create');
    if (!spec.approval || !validation.valid) return validation;
    try {
      this.mustWriteAgentsIn(installation, spec.namespace);
      this.prepareApprovalChange(installation, record, {
        ...spec.approval,
        namespace: spec.namespace,
      });
      return { ...validation, approvalChecked: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return {
        ...validation,
        valid: false,
        errors: [reason],
        refused: [reason],
      };
    }
  }

  createAgent(
    installation: string,
    spec: AgentSpec & { mode?: string },
  ): CreateAgentResult | CommitAgentResult {
    const commits = commitsAgent(spec.mode, installation);
    this.mustWriteAgentsIn(installation, spec.namespace);
    if (commits) {
      this.mustBeKustomized(installation, spec.namespace);
    }
    this.checkCreateList(installation, spec);
    const record = this.recordOf(installation, spec);
    if (
      this.stateOf(installation).agents.has(keyOf(spec.namespace, spec.name))
    ) {
      throw refusal('conflict', nameTaken(record));
    }
    const validation = this.validation(installation, record, 'create');
    if (!validation.valid) {
      throw refusal('invalid_request', validation.errors!.join('; '));
    }
    if (commits) {
      return agentCommit('create', record, false);
    }
    this.stateOf(installation).agents.set(keyOf(spec.namespace, spec.name), {
      ...record,
      uid: newReleaseUid(),
      createdAt: new Date(this.now()).toISOString(),
      writtenAt: this.now(),
      settlesAt: this.now() + SETTLE_MS,
      settledState: 'ready',
    });
    this.changed();
    return {
      agent: {
        name: spec.name,
        namespace: spec.namespace,
        skills: spec.skills ?? [],
      },
      manifests: validation.manifests,
      created: {
        ociRepository: this.agentsIn(installation, spec.namespace).length === 1,
        helmRelease: true,
      },
      status: this.getAgentStatus(installation, spec.namespace, spec.name),
      requestedBy: FIXTURE_USER.email,
    };
  }

  /** The agent as `update` would leave it. */
  private merged(agent: StoredAgent, update: AgentUpdate): StoredAgent {
    return {
      ...agent,
      displayName: update.displayName || agent.displayName,
      description: updated(agent.description, update.description) ?? '',
      tags: update.tags ?? agent.tags,
      systemMessage: updated(agent.systemMessage, update.systemMessage),
      modelConfig: updated(agent.modelConfig, update.modelConfig),
      iconUrl: updated(agent.iconUrl, update.iconUrl),
      skills: update.skills ?? agent.skills,
      plugins: update.plugins ?? agent.plugins,
      toolset: update.tools
        ? selectorsOf(update.tools)
        : (update.toolset ?? agent.toolset),
      tools: update.tools ?? (update.toolset ? undefined : agent.tools),
      egress: update.egress ?? agent.egress,
      egressPolicyRefs: update.egressPolicyRefs ?? agent.egressPolicyRefs,
      connectors: update.connectors ?? agent.connectors,
      defaultWorkspace: updated(
        agent.defaultWorkspace,
        update.defaultWorkspace,
      ),
      harness:
        update.harness === undefined
          ? agent.harness
          : update.harness || FIXTURE_HARNESS,
    };
  }

  /** `update_agent_access`'s check: it never grants. */
  private checkAccessList(
    installation: string,
    agent: StoredAgent,
    update: AgentUpdate,
  ): void {
    if (!takesToolApproval(installation) || update.tools === undefined) {
      return;
    }
    if (update.toolset !== undefined) {
      throw refusal(
        'invalid_request',
        'pass tools or toolset (deprecated), not both',
      );
    }
    this.mustTakeSettings(
      installation,
      agent.namespace,
      update.tools,
      undefined,
    );
    refuseAllowOverAsk(
      installation,
      'update_agent_access',
      agent.tools ?? agent.toolset ?? [],
      toolListOf(update.tools),
      agent.defaultApproval,
      false,
    );
  }

  validateUpdate(
    installation: string,
    update: AgentUpdate & { mode?: string; approval?: AgentApprovalChange },
  ): ValidateAgentResult {
    commitsAgent(update.mode, installation);
    const agent = this.stored(installation, update.namespace, update.name);
    if (takesToolApproval(installation)) {
      mustBeAt(installation, agent, update);
    }
    this.checkAccessList(installation, agent, update);
    const next = this.merged(agent, update);
    const validation = this.validation(installation, next, 'update');
    if (!validation.valid) return validation;
    const {
      approval,
      mode: _mode,
      expectedGeneration: _generation,
      etag: _etag,
      ...agentUpdate
    } = update;
    const previous = agent.grants ?? [];
    const firstSave =
      !approval || hasChanges(agentUpdate)
        ? settleGrants(
            installation,
            previous,
            next.tools ?? next.toolset ?? [],
            next.defaultApproval,
            next.generation ?? 1,
          )
        : { kept: previous, dropped: [] };
    if (approval) {
      try {
        const { tools, fallback, dropped } = this.prepareApprovalChange(
          installation,
          { ...next, grants: firstSave.kept },
          {
            ...approval,
            namespace: update.namespace,
          },
        );
        return {
          ...this.validation(
            installation,
            { ...next, tools, defaultApproval: fallback },
            'update',
          ),
          approvalChecked: true,
          dropped: [...firstSave.dropped, ...dropped],
        };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return {
          ...validation,
          valid: false,
          errors: [reason],
          refused: [reason],
        };
      }
    }
    return { ...validation, dropped: firstSave.dropped };
  }

  /**
   * `update_agent`, and `update_agent_access` (`tool`) on an agent-manager
   * with tool approval: each refuses the other's fields in its words, and
   * every save drops the grants the guest is no connector admin of.
   */
  updateAgent(
    installation: string,
    update: AgentUpdate & { mode?: string; dryRun?: boolean },
    tool: 'update_agent' | 'update_agent_access' = 'update_agent',
  ): UpdateAgentResult | (UpdateAgentResult & CommitAgentResult) {
    const commits = commitsAgent(update.mode, installation);
    if (takesToolApproval(installation)) {
      refuseOtherToolsArgs(tool, update as Record<string, unknown>);
    }
    this.mustWriteAgentsIn(installation, update.namespace);
    const agent = this.stored(installation, update.namespace, update.name);
    mustConfirmFlux(agent, commits);
    if (takesToolApproval(installation)) {
      mustBeAt(installation, agent, update);
    }
    this.checkAccessList(installation, agent, update);
    const { expectedGeneration: _expected, etag: _etag, ...fields } = update;
    const next = this.merged(agent, fields);
    const validation = this.validation(installation, next, 'update');
    if (!validation.valid) {
      throw refusal('invalid_request', validation.errors!.join('; '));
    }
    const before = valuesOf(agent);
    const after = valuesOf(next);
    const changed = changedPaths(before, after);
    if (commits) {
      return {
        agent: this.getAgent(installation, agent.namespace, agent.name),
        before,
        after,
        changed,
        manifests: validation.manifests,
        requestedBy: FIXTURE_USER.email,
        ...agentCommit('update', next, update.dryRun === true),
      };
    }
    if (changed.length > 0 || update.refreshSkills) {
      const current = this.view(agent);
      // What the agent settles in after the writes before this one, which
      // may still be settling.
      const settling = agent.settledState ?? current.state;
      this.stateOf(installation).agents.set(
        keyOf(agent.namespace, agent.name),
        {
          ...next,
          generation: (agent.generation ?? 1) + 1,
          state: current.state,
          writtenAt: this.now(),
          settlesAt: this.now() + SETTLE_MS,
          previousModelConfig:
            current.observedModelConfig ?? current.modelConfig,
          // A model that resolves again makes a failed agent ready.
          settledState:
            next.modelConfig !== agent.modelConfig && settling === 'failed'
              ? 'ready'
              : settling,
        },
      );
      this.changed();
    }
    // Any save settles the grants, a save that changed nothing too.
    let dropped: UpdateAgentResult['dropped'];
    const saved = this.stateOf(installation).agents.get(
      keyOf(agent.namespace, agent.name),
    );
    if (saved && (saved.grants ?? []).length > 0) {
      const settled = settleGrants(
        installation,
        saved.grants ?? [],
        saved.tools ?? saved.toolset ?? [],
        saved.defaultApproval,
        saved.generation ?? 1,
      );
      saved.grants = settled.kept;
      dropped = settled.dropped;
      this.changed();
    }
    return {
      agent: this.getAgent(installation, agent.namespace, agent.name),
      before,
      after,
      changed,
      manifests: validation.manifests,
      requestedBy: FIXTURE_USER.email,
      ...(dropped && dropped.length > 0 && { dropped }),
      sessionsUpdated: true,
      warnings: [],
    };
  }

  deleteAgent(
    installation: string,
    namespace: string,
    name: string,
    mode?: string,
  ): DeleteAgentResult | CommitAgentResult {
    const commits = commitsAgent(mode, installation);
    this.mustWriteAgentsIn(installation, namespace);
    const agent = this.stored(installation, namespace, name);
    mustConfirmFlux(agent, commits);
    if (commits) {
      return agentCommit('delete', agent, false);
    }
    this.stateOf(installation).agents.delete(keyOf(namespace, name));
    this.changed();
    const others = this.agentsIn(installation, namespace);
    return {
      name,
      namespace,
      ...(agent.grants?.length && {
        dropped: agent.grants.map(grant => ({
          entry: grant.entry,
          server: grant.server,
          reason: 'agent deleted',
        })),
      }),
      helmReleaseDeleted: true,
      agentDeleted: agent.release === 'ready',
      remoteMcpServerDeleted: agent.release === 'ready',
      ociRepositoryDeleted: others.length === 0,
      ...(others.length > 0 && {
        ociRepositoryKept: `${others.length} other releases of ${namespace} reference it`,
      }),
      requestedBy: FIXTURE_USER.email,
    };
  }

  /**
   * `list_agents` with `organization` (and `public: true`): the agents of
   * one of the organization's namespaces, each as agent-manager summarizes
   * it. Its organization namespace lists to its members and managers only;
   * its public namespace to every person.
   */
  listAgentsIn(installation: string, namespace: string): OrganizationAgent[] {
    const state = this.stateOf(installation);
    if (!state.publicNamespaces.has(namespace)) {
      const organization = this.organizationIn(installation, namespace);
      const permissions = permissionsOf(organization.role);
      if (!permissions.member && !permissions.manage) {
        throw refusal(
          'not_found',
          `organization ${organization.name} not found; list_organizations lists yours`,
        );
      }
    }
    return this.agentsIn(installation, namespace)
      .map(agent => {
        const answer = agentManagerAgentOf(agent);
        return {
          name: answer.name,
          namespace: answer.namespace,
          exists: answer.exists,
          ...(answer.displayName && { displayName: answer.displayName }),
          ...(answer.description && { description: answer.description }),
          ready: answer.ready,
          managed: answer.managed,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Refuses a write in mode commit into an organization's public path
   * while its content path has no kustomization file, in agent-manager's
   * words (`ContentNotKustomized`). An organization created in mode apply
   * has none: here, every organization of the data set but those applied
   * from git (Missing from git, Pending erase), whose content path has one.
   * The one whose Flux labels are unconfirmed has none either: its labels
   * say nothing of its content path.
   */
  private mustBeKustomized(installation: string, namespace: string): void {
    const owner = this.stateOf(installation).publicNamespaces.get(namespace);
    if (owner === undefined) {
      return;
    }
    const { state } = this.organizationNamed(installation, owner);
    if (state === 'orphaned' || state === 'pendingErase') {
      return;
    }
    const content = `organizations/${owner}`;
    throw refusal(
      'conflict',
      `the content path ${content} in ${FIXTURE_CONFIGS_REPOSITORY} has no kustomization file (kustomization.yaml, kustomization.yml, Kustomization): Flux then generates its kustomization from every file and subdirectory, so the organization's own Kustomization would apply the public path ${content}/public into the organization namespace too. Add a kustomization.yaml to ${content} that lists its files and directories and not public/, then call again; nothing was written`,
    );
  }

  /**
   * `move_agent`: moves an organization's agent between its organization
   * namespace and its public namespace, as agent-manager does. The writes
   * of both namespaces are the person's (an admin of the organization);
   * the target must not hold the name, and a model it lacks becomes its
   * default model (`moveModel`). The
   * dry run, and the move, name the person's own sessions that end and say
   * that every other person's end too: an organization's admin may not count
   * them. On a move to the public namespace, the tool list's selectors of an
   * MCP server outside the public namespaces are named. In mode commit the
   * answer is a pull request and nothing moves.
   */
  moveAgent(
    installation: string,
    request: {
      organization: string;
      name: string;
      to: string;
      mode?: string;
      dryRun?: boolean;
    },
  ): AgentMoveResult {
    if (request.to !== 'public' && request.to !== 'private') {
      throw refusal(
        'invalid_request',
        'to is required: public moves the agent from the organization namespace to its public namespace, private moves it back; nothing was read',
      );
    }
    const commits = commitsAgent(request.mode, installation);
    const own = this.organizationNamespace(installation, request.organization);
    const shared = this.publicNamespace(installation, request.organization);
    const toPublic = request.to === 'public';
    const [from, to] = toPublic ? [own, shared] : [shared, own];
    this.mustWriteAgentsIn(installation, from);
    this.mustWriteAgentsIn(installation, to);
    const agent = this.stored(installation, from, request.name);
    const state = this.stateOf(installation);
    if (state.agents.has(keyOf(to, request.name))) {
      throw refusal(
        'conflict',
        `a HelmRelease named ${request.name} already exists in namespace ${to}; the agent moves only into a namespace where its name is free; nothing was written`,
      );
    }
    const modelChange = this.moveModel(installation, to, agent.modelConfig);
    if (commits) {
      this.mustBeKustomized(installation, shared);
    }
    const yours = this.kagent()
      .listSessions(installation)
      .filter(
        session =>
          session.agent?.namespace === from &&
          session.agent?.name === request.name,
      )
      .map(session => ({
        id: session.sessionId,
        ...(session.title && { name: session.title }),
        state: (session.state ?? 'unknown').toUpperCase(),
      }));
    const privateServers = toPublic
      ? (agent.toolset ?? FIXTURE_TOOLSET).filter(selector => {
          const [kind, rest = ''] = selector.split(':', 2);
          if (kind === 'server' && rest.includes('/')) {
            return !state.publicNamespaces.has(rest.split('/')[0]);
          }
          return (
            kind === 'tool' &&
            state.organizations.some(
              organization =>
                organization.namespace &&
                rest.startsWith(`x_${organization.namespace}_`),
            )
          );
        })
      : [];
    const result: AgentMoveResult = {
      name: request.name,
      from: { namespace: from, public: !toPublic },
      to: { namespace: to, public: toPublic },
      moved: false,
      sessions: {
        yours,
        others: null,
        othersUnavailable: `the Sessions of every other person who ran the agent go too, and are not counted: kagent answered PermissionDenied: ${FIXTURE_USER.email} may not list sessions in the whole cluster`,
        note: `kagent deletes every Session of the agent's Agent in ${from} with it, running and stopped ones: yours, and those of every other person who ran the agent`,
      },
      ...(modelChange && { modelChange, notes: [modelChange.reason] }),
      ...(privateServers.length > 0 && {
        privateServers,
        warnings: [
          `the agent's tool list names MCP servers outside the public namespaces and muster's own namespace (${privateServers.join(', ')}): a person who is no member of their namespace gets none of their tools, so the agent works for them in part. move_agent moves no MCP server: create the server in the public namespace (the credential is entered again) and change the tool list with update_agent_access`,
        ],
      }),
      mode: commits ? 'commit' : 'apply',
      dryRun: request.dryRun === true,
    };
    if (request.dryRun) {
      return result;
    }
    // The moved release names the target's default model in place of one
    // the target lacks.
    const moved = modelChange ? { modelConfig: modelChange.to } : {};
    if (commits) {
      const { commit } = agentCommit(
        'create',
        { ...this.view(agent), namespace: to, ...moved },
        false,
      );
      return { ...result, moved: true, commit };
    }
    // A model that resolves again makes a failed agent ready once it
    // settled, as `update_agent` does.
    const current = this.view(agent);
    const recovers =
      modelChange !== undefined &&
      (agent.settledState ?? current.state) === 'failed';
    state.agents.delete(keyOf(from, request.name));
    state.agents.set(keyOf(to, request.name), {
      ...agent,
      // A release of its own in the namespace it moved to.
      uid: newReleaseUid(),
      namespace: to,
      ...moved,
      ...(recovers && {
        state: current.state,
        settlesAt: this.now() + SETTLE_MS,
        settledState: 'ready' as const,
      }),
    });
    this.changed();
    return { ...result, moved: true };
  }

  /**
   * The model the agent runs on in the move's target, as agent-manager's
   * `moveModel` decides it (giantswarm/agent-manager#569): the model stays
   * where the target holds one of its name, and values that name no model
   * stay as they are. A model the target lacks becomes the target's default
   * model, which the answer names as its `modelChange`; a target without
   * exactly one default model refuses the move, in agent-manager's words.
   */
  private moveModel(
    installation: string,
    to: string,
    model: string | undefined,
  ): AgentMoveModelChange | undefined {
    if (!model || this.stateOf(installation).models.has(keyOf(to, model))) {
      return undefined;
    }
    const models = this.modelsIn(installation, to);
    if (models.length === 0) {
      throw refusal(
        'invalid_request',
        `modelConfig "${model}" does not exist in namespace ${to}, which has no ModelConfigs, so no default model for the move to switch the agent to: an admin of the organization adds one in the portal or with set_organization_model, then call again; nothing was written`,
      );
    }
    const marked = models
      .filter(candidate => candidate.default)
      .map(candidate => candidate.name)
      .sort();
    if (marked.length !== 1) {
      const several =
        marked.length > 1
          ? ` (${marked.join(', ')} are all marked as the default)`
          : '';
      const names = models.map(candidate => candidate.name).sort();
      throw refusal(
        'invalid_request',
        `modelConfig "${model}" does not exist in namespace ${to}, and ${to} has no default model${several} for the move to switch the agent to (ModelConfigs there: ${names.join(', ')}): have an admin mark one as the default (annotation agent-platform.giantswarm.io/is-default-model-config=true), or change the agent's model, first; nothing was written`,
      );
    }
    const [def] = marked;
    return {
      from: model,
      to: def,
      reason: `modelConfig ${model} does not exist in namespace ${to}: the move switches the agent to ${def}, the default model of ${to}`,
    };
  }

  /**
   * Starts a session: creates it in kagent's fixture, which serves it from
   * then on, and answers its id.
   */
  startSession(
    installation: string,
    request: StartSessionRequest & { noWorkspace?: boolean },
  ): StartSessionResult {
    const agent = this.view(
      this.stored(installation, request.namespace, request.name),
    );
    if (agent.state !== 'ready') {
      throw refusal(
        'conflict',
        `${request.name} is not ready, so it cannot start sessions`,
      );
    }
    return this.once(installation, 'start_session', request.requestId, () => {
      const id = globalThis.crypto.randomUUID();
      this.kagent().createSession(installation, {
        id,
        agent: { namespace: request.namespace, name: request.name },
        ...(request.sessionName && { name: request.sessionName }),
      });
      return {
        session: {
          id,
          contextId: id,
          ...(request.sessionName && { name: request.sessionName }),
        },
        ...(request.workspaceGrant && { workspace: request.workspaceGrant }),
      };
    });
  }

  /**
   * The namespaces `get_info` reports as `managed`, where the person may
   * create agents: the platform's, the namespaces of their organizations
   * whose role allows it, and the public namespaces of those they are an
   * admin of, except one being erased.
   */
  managedNamespaces(installation: string): string[] {
    const state = this.stateOf(installation);
    const writable = state.organizations.filter(
      organization => organization.state !== 'deleting',
    );
    const organizations = writable
      .filter(organization => permissionsOf(organization.role).createAgents)
      .flatMap(organization =>
        organization.namespace ? [organization.namespace] : [],
      );
    const shared = writable
      .filter(organization => permissionsOf(organization.role).manage)
      .flatMap(organization => {
        const namespace = this.publicNamespaceOf(state, organization.name);
        return namespace ? [namespace] : [];
      });
    return [
      FIXTURE_PLATFORM_NAMESPACE,
      ...[...organizations, ...shared].sort(),
    ];
  }

  /**
   * Whether the person may do `verb` on `resource` of `group` in `namespace`,
   * for an access review the fixture Kubernetes API answers, from their role
   * in the organization: a model (`ModelConfig`) of an organization is
   * written by its admins only, as `set_organization_model` requires, and so
   * are its RoleBindings (its members) and Secrets (its keys and
   * credentials). An `Organization` is created by an organizations-admin,
   * whom the `no-org-create` scenario takes away, and deleted by one who
   * manages it. Undefined for anything else.
   */
  allows(
    installation: string,
    {
      verb,
      group,
      resource,
      namespace,
      name,
    }: {
      verb?: string;
      group?: string;
      resource?: string;
      namespace?: string;
      name?: string;
    },
  ): boolean | undefined {
    const state = this.stateOf(installation);
    if (group === ORGANIZATION_GROUP && resource === 'organizations') {
      if (verb === 'create') {
        return fixtureScenario() !== 'no-org-create';
      }
      if (verb === 'delete' || verb === 'update') {
        const named = state.organizations.find(
          candidate => candidate.name === name,
        );
        return Boolean(named && permissionsOf(named.role).manage);
      }
      return undefined;
    }
    // A public namespace: agent-platform-operator binds its organization's
    // admins there, and every person only to use its agents.
    const owner = namespace ? state.publicNamespaces.get(namespace) : undefined;
    if (owner !== undefined) {
      if (verb === 'get' || verb === 'list' || verb === 'watch') {
        return true;
      }
      const organization = state.organizations.find(
        candidate => candidate.name === owner,
      );
      return Boolean(
        organization &&
        permissionsOf(organization.role).manage &&
        organization.state !== 'deleting',
      );
    }
    const organization = state.organizations.find(
      candidate => candidate.namespace && candidate.namespace === namespace,
    );
    if (organization && ADMIN_WRITES.has(`${group ?? ''}/${resource}`)) {
      return verb === 'get' || verb === 'list' || verb === 'watch'
        ? undefined
        : permissionsOf(organization.role).manage;
    }
    if (
      !organization ||
      group !== ModelConfig.group ||
      resource !== ModelConfig.plural ||
      verb !== 'create'
    ) {
      return undefined;
    }
    return (
      permissionsOf(organization.role).manage &&
      organization.state !== 'deleting'
    );
  }

  /**
   * The namespaces kagent lists Agents in for the person: their
   * organizations' namespaces and every public namespace that hold an
   * agent.
   */
  agentNamespaces(installation: string): string[] {
    const state = this.stateOf(installation);
    const member = new Set([
      ...state.organizations
        .filter(organization => organization.role !== 'none')
        .map(organization => organization.namespace),
      // Every person may list the agents of every public namespace.
      ...state.publicNamespaces.keys(),
    ]);
    return [
      ...new Set(
        [...state.agents.values()]
          .map(agent => agent.namespace)
          .filter(namespace => member.has(namespace)),
      ),
    ].sort();
  }

  // The Kubernetes API

  /**
   * The installation's agent-platform objects as its Kubernetes API lists
   * them: each organization namespace's Harness and models, each agent's
   * Agent and carrier. The same array while nothing changed, so a reader can
   * tell by identity.
   */
  kubernetesObjectsOf(installation: string): KubeObjectInterface[] {
    const state = this.stateOf(installation);
    const now = this.now();
    const cached = this.objectsCache.get(installation);
    if (
      cached &&
      cached.revision === this.revision &&
      now < cached.validUntil
    ) {
      return cached.objects;
    }
    const at = this.createdAt;
    const objects: KubeObjectInterface[] = [
      ...state.organizations.flatMap(organization =>
        organization.namespace
          ? [harnessObjectOf(organization.namespace, at)]
          : [],
      ),
      // The curated Harness the operator copies into a public namespace.
      ...[
        ...new Set(
          [...state.agents.values()]
            .map(agent => agent.namespace)
            .filter(namespace => state.publicNamespaces.has(namespace)),
        ),
      ].map(namespace => harnessObjectOf(namespace, at)),
      ...[...codingHarnessNamespaces(state.agents)].map(namespace =>
        codingHarnessObjectOf(namespace, at),
      ),
      ...[...state.models.values()].map(model =>
        modelConfigObjectOf(model, at),
      ),
      ...[...state.agents.values()].flatMap(stored => {
        const agent = this.view(stored);
        const created = stored.createdAt ?? at;
        return [
          agentObjectOf(agent, created),
          carrierObjectOf(agent, created),
        ].filter((object): object is NonNullable<typeof object> =>
          Boolean(object),
        );
      }),
    ] as KubeObjectInterface[];
    const upcoming = [
      ...[...state.agents.values()].map(agent => agent.settlesAt ?? 0),
      ...[...state.erasing.values()].map(
        since => since + ERASURE_STEPS.length * SETTLE_MS,
      ),
    ].filter(time => time > now);
    this.objectsCache.set(installation, {
      revision: this.revision,
      validUntil: upcoming.length > 0 ? Math.min(...upcoming) : Infinity,
      objects,
    });
    return objects;
  }
}

/**
 * The connectors (RemoteMCPServers) every organization has, one in each state
 * the agent form tells apart: ready, its credential missing, not accepted by
 * kagent, one that another Helm chart renders, and an agent's muster binding
 * (`musterBindingOf`, which an agent-manager older than 3.3.4 does not send).
 */
function connectorsOf(): OrganizationConnector[] {
  return [
    {
      name: 'issue-tracker',
      url: 'https://issues.example.com/mcp',
      description: 'Reads and comments on the issues of the team.',
      credentials: [
        {
          header: 'Authorization',
          secret: 'issue-tracker-token',
          key: 'token',
          state: 'present',
        },
      ],
      accepted: true,
      reason: 'DiscoverySucceeded',
      managedBy: 'agent-manager',
    },
    {
      name: 'docs-search',
      url: 'https://docs.example.com/mcp',
      description: 'Searches the platform documentation.',
      credentials: [],
      curated: true,
      managedBy: 'agent-platform',
      accepted: true,
      reason: 'DiscoverySucceeded',
    },
    {
      name: 'deepwiki',
      url: 'https://mcp.deepwiki.com/mcp',
      description: 'Answers questions about public repositories.',
      credentials: [
        {
          header: 'Authorization',
          secret: 'tenant-credential-deepwiki',
          key: 'token',
          state: 'missing',
        },
      ],
      accepted: false,
      reason: 'DiscoveryFailed',
      message: 'secret tenant-credential-deepwiki not found',
      managedBy: 'agent-manager',
    },
    {
      name: 'status-page',
      url: 'https://status.example.com/mcp',
      description: 'Reads the status of the services the team runs.',
      credentials: [],
      accepted: true,
      reason: 'DiscoverySucceeded',
      managedBy: 'Helm',
    },
    {
      name: MUSTER_BINDING,
      url: 'https://muster.example.com/mcp',
      credentials: [],
      accepted: true,
      managedBy: 'Helm',
      musterBindingOf: MUSTER_BINDING,
    },
  ];
}

let state: AgentManagerFixtureState | undefined;
onFixtureScenarioReset(() => {
  state = undefined;
});

/** The state every agent-manager fixture reads: built on first use. */
export function agentManagerFixtureState(): AgentManagerFixtureState {
  state ??= new AgentManagerFixtureState();
  return state;
}

/** A seeded model as agent-manager's fixture keeps it, by what it is. */
function fixtureModelOf(model: FixtureModelConfig): FixtureModel {
  const { namespace, name, displayName } = model;
  const named = { namespace, name, ...(displayName && { displayName }) };
  switch (model.state) {
    case 'subscription':
      return {
        ...named,
        provider: 'OpenAI',
        model: 'gpt-5.1-codex',
        default: false,
        secret: '',
        key: '',
        credentialType: 'chatgptOAuth',
      };
    case 'unused':
      return {
        ...named,
        provider: 'GeminiVertexAI',
        model: 'gemini-2.5-flash',
        default: false,
        secret: `${name}-model-key`,
        key: keyNameOf('GeminiVertexAI'),
        projectID: 'fixture-models',
        location: 'europe-west1',
        managedBy: 'model-manager',
      };
    case 'incomplete':
    case 'organizationIncomplete':
    case 'ownPublicIncomplete':
      return {
        ...named,
        provider: 'Anthropic',
        model:
          model.state === 'incomplete'
            ? 'claude-sonnet-4-5'
            : 'claude-haiku-4-5',
        default: false,
        secret: `${name}-model-key`,
        key: keyNameOf('Anthropic'),
        keyMissing: true,
      };
    case 'organizationSharedKey':
      return {
        ...named,
        provider: 'OpenAI',
        model: 'gpt-4.1-mini',
        default: false,
        secret: `${FIXTURE_MODEL_CONFIG}-model-key`,
        key: keyNameOf('OpenAI'),
      };
    case 'platform':
      return {
        ...named,
        provider: 'OpenAI',
        model: 'gpt-4.1',
        default: true,
        secret: 'kagent-openai',
        key: keyNameOf('OpenAI'),
        helmRelease: 'kagent',
      };
    default:
      return {
        ...named,
        provider: 'OpenAI',
        model: FIXTURE_AGENT_MODEL,
        default: model.state !== 'organizationNoDefault',
        secret: `${name}-model-key`,
        key: keyNameOf('OpenAI'),
        ...((model.state === 'organizationDefault' ||
          model.state === 'organizationNoDefault') && { maxTokens: 8192 }),
      };
  }
}
