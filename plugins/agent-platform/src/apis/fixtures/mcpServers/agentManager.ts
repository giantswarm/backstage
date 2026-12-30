import type { FixtureMcpServer } from '@giantswarm/backstage-plugin-muster-react';
import {
  OLDER_AGENT_MANAGER_INSTALLATION,
  WITHOUT_EGRESS_POLICIES,
  fixtureDataSet,
  inInstallation,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

import {
  AGENT_MANAGER_SERVER,
  AGENT_MANAGER_TOOLS,
  EGRESS_POLICIES_CAPABILITY,
  TAGS_CAPABILITY,
  type AgentManagerInfo,
  type OrganizationEgressPolicyRequest,
  type AgentSpec,
  type AgentUpdate,
  type StartSessionRequest,
} from '../../../lib/agentManager';
import {
  MODEL_OPERATION_FIELDS,
  ORGANIZATIONS_CAPABILITY,
  type OrganizationAdminsUpdate,
  type OrganizationCreateRequest,
  type OrganizationCredentialReplacement,
  type OrganizationModelRequest,
} from '../../../lib/organizations';
import { DEFAULT_WORKSPACE_CAPABILITY } from '../../../lib/defaultWorkspace';
import { MODEL_SETTINGS_FIELDS } from '../../../lib/modelSettings';
import { TOOLCHAINS_CAPABILITY } from '../../../lib/toolchainManager';
import type { ListModelConfigsAnswer } from '../../AgentManagerClient';
import {
  agentManagerFixtureState,
  ORGANIZATION_PULL_REQUEST_INSTALLATION,
  refusal,
  WITHOUT_AGENT_ETAG,
  type AgentManagerFixtureState,
  type FixtureMemberRequest,
} from '../agentManagerFixtureState';
import {
  FIXTURE_HARNESS,
  FIXTURE_PLATFORM_NAMESPACE,
} from '../agentPlatformFixtureData';
import { asJson, text } from './jsonTools';
import {
  ACCESS_ARGS,
  DESCRIBING_ARGS,
  takesToolApproval,
} from '../agentApprovalFixtures';

/**
 * The installation whose agent-manager predates model credential operations:
 * its `set_organization_model` takes none of {@link MODEL_OPERATION_FIELDS},
 * so the portal refuses every model write there. The data set's older
 * agent-manager, which predates tool approval too (`WITHOUT_TOOL_APPROVAL`).
 */
export const WITHOUT_MODEL_OPERATIONS = OLDER_AGENT_MANAGER_INSTALLATION;

/**
 * The installation whose agent-manager predates `connectors` (3.2 and
 * earlier): its `create_agent` and `update_agent` do not take them, so the
 * Tools step does not offer the organization's connectors there. The same
 * older agent-manager as {@link WITHOUT_MODEL_OPERATIONS}.
 */
export const WITHOUT_CONNECTORS = WITHOUT_MODEL_OPERATIONS;

/** The write tools' arguments as agent-manager 3.3 declares them, in part. */
const agentWriteSchema = (installation: string) => ({
  type: 'object',
  properties: Object.fromEntries(
    [
      'organization',
      'namespace',
      'name',
      ...(takesToolApproval(installation)
        ? ['tools', 'default', 'toolset']
        : ['toolset']),
      'egressPolicyRefs',
      ...(installation === WITHOUT_CONNECTORS ? [] : ['connectors']),
    ].map(field => [field, {}]),
  ),
});

/**
 * The preconditions the four agent write tools take (`update_agent`,
 * `update_agent_access`, `set_agent_approval`, `validate_agent`): with tool
 * approval `expectedGeneration`, and `etag` too except on
 * {@link WITHOUT_AGENT_ETAG}; none before tool approval.
 */
const versionArgs = (installation: string) =>
  takesToolApproval(installation)
    ? {
        expectedGeneration: { type: 'integer' },
        ...(installation !== WITHOUT_AGENT_ETAG && {
          etag: { type: 'string' },
        }),
      }
    : {};

/**
 * `update_agent`'s arguments: everything on the older agent-manager, what an
 * agent is once it has tool approval (the rest is `update_agent_access`'s).
 */
const updateSchema = (installation: string) =>
  takesToolApproval(installation)
    ? {
        type: 'object',
        properties: {
          ...Object.fromEntries(
            ['namespace', 'name', ...DESCRIBING_ARGS].map(field => [field, {}]),
          ),
          ...versionArgs(installation),
        },
      }
    : agentWriteSchema(installation);

const accessSchema = (installation: string) => ({
  type: 'object',
  properties: {
    ...Object.fromEntries(
      ['namespace', 'name', ...ACCESS_ARGS]
        .filter(
          field =>
            field !== 'connectors' || installation !== WITHOUT_CONNECTORS,
        )
        .map(field => [field, {}]),
    ),
    ...versionArgs(installation),
  },
});

/** `set_agent_approval`'s arguments, as agent-manager declares them. */
const approvalSchema = (installation: string) => ({
  type: 'object',
  properties: {
    ...Object.fromEntries(
      [
        'organization',
        'namespace',
        'name',
        'settings',
        'default',
        'mode',
        'dryRun',
        'force',
        'repository',
        'branch',
        'path',
      ].map(field => [field, {}]),
    ),
    ...versionArgs(installation),
  },
});

/** The tools an agent-manager before tool approval does not serve. */
const APPROVAL_TOOLS = [
  AGENT_MANAGER_TOOLS.updateAgentAccess,
  AGENT_MANAGER_TOOLS.setAgentApproval,
  AGENT_MANAGER_TOOLS.listApprovalGrants,
];

/** What the fixture agent-manager of an installation composes and can do. */
const infoOf = (installation: string, managed: string[]): AgentManagerInfo => ({
  version: installation === WITHOUT_CONNECTORS ? '3.2.0' : '3.3.4',
  chart: {
    ociUrl: 'oci://registry.example.com/charts/agent',
    semver: '1.x',
    latestVersion: '1.0.0',
    schemaVersion: '1.0.0',
    schemaSource: 'registry',
  },
  namespaces: { default: FIXTURE_PLATFORM_NAMESPACE, managed },
  capabilities: {
    create: true,
    validate: true,
    commit: installation === ORGANIZATION_PULL_REQUEST_INSTALLATION,
    [TAGS_CAPABILITY]: true,
    [EGRESS_POLICIES_CAPABILITY]: installation !== WITHOUT_EGRESS_POLICIES,
    [ORGANIZATIONS_CAPABILITY]: true,
    [TOOLCHAINS_CAPABILITY]: true,
    [DEFAULT_WORKSPACE_CAPABILITY]: true,
  },
  identity: 'caller',
  apiVersions: {
    agent: 'api.kagent.dev/v1alpha3',
    agentTemplate: 'api.kagent.dev/v1alpha3',
    harness: 'api.kagent.dev/v1alpha3',
    remoteMcpServer: 'api.kagent.dev/v1alpha3',
    modelConfig: 'api.kagent.dev/v1alpha3',
    helmRelease: 'helm.toolkit.fluxcd.io/v2',
    ociRepository: 'source.toolkit.fluxcd.io/v1',
  },
  flux: { helmReleaseInterval: '10m', ociRepositoryInterval: '30m' },
  harness: { name: FIXTURE_HARNESS },
  muster: { url: `https://muster.${installation}.example.com/mcp` },
  skillsRepositories: [],
  // The platform namespace only: an organization's agent needs its own.
  skillsGitHosts: [
    {
      host: 'gitlab.example.com',
      namespace: FIXTURE_PLATFORM_NAMESPACE,
      secretName: 'gitlab-skills',
      state: 'ok',
      expiresAt: '2027-06-30',
    },
  ],
});

/** A tool's arguments without `organization` and `namespace`, and the namespace found. */
type Placed = {
  rest: Record<string, unknown>;
  namespace: string;
  /** The organization the call addressed, which the answer names. */
  organization?: string;
  /** The call addressed the organization's public namespace. */
  public?: boolean;
};

/** Splits off the arguments that say where a tool acts. */
function split(args: Record<string, unknown>) {
  const { organization, namespace, public: isPublic, ...rest } = args;
  if (isPublic !== undefined && typeof isPublic !== 'boolean') {
    throw refusal('invalid_request', 'public must be true or false');
  }
  return {
    rest,
    organization: typeof organization === 'string' ? organization : '',
    namespace: typeof namespace === 'string' ? namespace : '',
    public: isPublic === true,
  };
}

/**
 * Where an agent tool acts, as agent-manager places it: `organization`
 * alone is the organization's namespace, with `public: true` its public
 * namespace; without it `namespace` is an installation namespace, and an
 * organization's namespace, or its public namespace, is refused with the
 * organization to pass.
 */
function agentPlace(
  state: AgentManagerFixtureState,
  installation: string,
  args: Record<string, unknown>,
): Placed {
  const { rest, organization, namespace, public: isPublic } = split(args);
  if (organization) {
    if (namespace) {
      throw refusal(
        'invalid_request',
        `namespace ${namespace} with organization ${organization}: the organization decides the namespace; pass organization alone`,
      );
    }
    if (isPublic) {
      return {
        rest,
        namespace: state.publicNamespace(installation, organization),
        organization,
        public: true,
      };
    }
    return {
      rest,
      namespace: state.organizationNamespace(installation, organization),
      organization,
    };
  }
  if (isPublic) {
    throw refusal(
      'invalid_request',
      'public: true needs organization: the organization whose public namespace the call reaches',
    );
  }
  const owner = state.organizationOfNamespace(installation, namespace);
  if (owner) {
    throw refusal(
      'invalid_request',
      `namespace ${namespace} is the namespace of organization ${owner}: pass organization "${owner}" instead of namespace`,
    );
  }
  const publicOwner = state.organizationOfPublicNamespace(
    installation,
    namespace,
  );
  if (publicOwner) {
    throw refusal(
      'invalid_request',
      `namespace ${namespace} is the public namespace of organization ${publicOwner}: pass organization "${publicOwner}" and public: true instead of namespace`,
    );
  }
  return { rest, namespace };
}

/**
 * Where an organization tool acts: the organization, by its name, and with
 * `public: true` its public namespace. The tools bind their arguments
 * strictly, so the namespace they once took is refused. With `optional`
 * (the model tools), no organization is the installation's models. The
 * member tools (`members`) refuse `public: true`: an organization's members
 * are those of its organization namespace.
 */
export function organizationPlace(
  state: AgentManagerFixtureState,
  installation: string,
  args: Record<string, unknown>,
  how: { optional?: boolean; members?: boolean } = {},
): Placed {
  if (Object.hasOwn(args, 'namespace')) {
    throw refusal(
      'invalid_request',
      'unknown argument namespace: pass organization, the name of the Organization',
    );
  }
  const { rest, organization, public: isPublic } = split(args);
  if (isPublic && how.members) {
    throw refusal(
      'invalid_request',
      "public: an organization's members are those of its organization namespace; the public namespace has no members of its own",
    );
  }
  if (!organization) {
    if (isPublic) {
      throw refusal(
        'invalid_request',
        'public: true needs organization: the organization whose public namespace the call reaches',
      );
    }
    if (how.optional) {
      return { rest, namespace: FIXTURE_PLATFORM_NAMESPACE };
    }
    throw refusal('invalid_request', 'organization is required');
  }
  if (isPublic) {
    return {
      rest,
      namespace: state.publicNamespace(installation, organization),
      organization,
      public: true,
    };
  }
  return {
    rest,
    namespace: state.organizationNamespace(installation, organization),
    organization,
  };
}

/**
 * An answer naming the organization the call addressed, and `public: true`
 * where it addressed the public namespace, as agent-manager's do.
 */
function naming<T>(
  answer: T,
  organization: string | undefined,
  isPublic = false,
): T {
  return organization && answer && typeof answer === 'object'
    ? { organization, ...(isPublic && { public: true }), ...answer }
    : answer;
}

/**
 * agent-manager's tools in fixture mode, on `state` (the shared one by
 * default): the organizations and agents of the data set, and every write
 * kept in memory until the page reloads.
 */
export function agentManagerFixtureServer(
  state: () => AgentManagerFixtureState = agentManagerFixtureState,
): FixtureMcpServer {
  const tools: FixtureMcpServer['tools'] = {
    [AGENT_MANAGER_TOOLS.getInfo]: (_, { installation }) =>
      infoOf(installation, state().managedNamespaces(installation)),
    [AGENT_MANAGER_TOOLS.getToolchainUsage]: (args, { installation }) => {
      const name = text(args, 'name');
      const version = text(args, 'version').replace(/^v/, '');
      return {
        agents: inInstallation(fixtureDataSet().agents, installation).flatMap(
          agent =>
            (agent.defaultToolchains ?? []).flatMap(toolchain => {
              const [selected, pinned] = toolchain.split('@');
              return selected === name &&
                (!version || pinned?.replace(/^v/, '') === version)
                ? [{ namespace: agent.namespace, name: agent.name, toolchain }]
                : [];
            }),
        ),
        sessions: inInstallation(
          fixtureDataSet().sessions,
          installation,
        ).flatMap(session =>
          (session.toolchains ?? []).flatMap(toolchain =>
            toolchain.name === name &&
            (!version || toolchain.version.replace(/^v/, '') === version)
              ? [
                  {
                    id: session.id,
                    namespace: session.agent.namespace,
                    agent: session.agent.name,
                    image: toolchain.image,
                  },
                ]
              : [],
          ),
        ),
      };
    },
    [AGENT_MANAGER_TOOLS.listOrganizations]: (_, { installation }) =>
      state().listOrganizations(installation),
    [AGENT_MANAGER_TOOLS.getOrganization]: (args, { installation }) => {
      const { organization, erases } = state().getOrganization(
        installation,
        text(args, 'name'),
      );
      return { ...organization, ...(erases && { erases }) };
    },
    [AGENT_MANAGER_TOOLS.deleteOrganization]: (args, { installation }) =>
      state().deleteOrganization(installation, {
        name: text(args, 'name'),
        ...(typeof args.confirm === 'string' && { confirm: args.confirm }),
        ...(typeof args.mode === 'string' && { mode: args.mode }),
      }),
    [AGENT_MANAGER_TOOLS.createOrganization]: (args, { installation }) =>
      state().createOrganization(
        installation,
        args as OrganizationCreateRequest,
      ),
    [AGENT_MANAGER_TOOLS.updateOrganization]: (args, { installation }) =>
      state().updateOrganizationAdmins(
        installation,
        args as OrganizationAdminsUpdate,
      ),
    [AGENT_MANAGER_TOOLS.listOrganizationMembers]: (args, { installation }) => {
      const at = organizationPlace(state(), installation, args, {
        members: true,
      });
      return naming(
        { members: state().listMembers(installation, at.namespace) },
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.addOrganizationMember]: (args, { installation }) => {
      const at = organizationPlace(state(), installation, args, {
        members: true,
      });
      return state().addMember(installation, {
        ...at.rest,
        namespace: at.namespace,
      } as FixtureMemberRequest);
    },
    [AGENT_MANAGER_TOOLS.removeOrganizationMember]: (
      args,
      { installation },
    ) => {
      const at = organizationPlace(state(), installation, args, {
        members: true,
      });
      return state().removeMember(installation, {
        ...at.rest,
        namespace: at.namespace,
      } as FixtureMemberRequest);
    },
    [AGENT_MANAGER_TOOLS.listOrganizationConnectors]: (
      args,
      { installation },
    ) => {
      const at = organizationPlace(state(), installation, args);
      return {
        organization: at.organization,
        connectors: state()
          .listConnectors(installation, at.namespace)
          // An agent-manager older than 3.3.4 does not mark the muster bindings.
          .map(({ musterBindingOf, ...connector }) =>
            installation === WITHOUT_CONNECTORS
              ? connector
              : { ...connector, ...(musterBindingOf && { musterBindingOf }) },
          ),
      };
    },
    [AGENT_MANAGER_TOOLS.setOrganizationModel]: (args, { installation }) => {
      const at = organizationPlace(state(), installation, args, {
        optional: true,
      });
      return naming(
        state().setOrganizationModel(installation, {
          ...at.rest,
          namespace: at.namespace,
        } as OrganizationModelRequest),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.deleteOrganizationObject]: (
      args,
      { installation },
    ) => {
      const at = organizationPlace(state(), installation, args, {
        optional: true,
      });
      return naming(
        state().deleteOrganizationObject(installation, {
          namespace: at.namespace,
          name: text(args, 'name'),
          kind: text(args, 'kind'),
          dryRun: args.dryRun === true,
        }),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.replaceOrganizationCredential]: (
      args,
      { installation },
    ) => {
      const at = organizationPlace(state(), installation, args, {
        optional: true,
      });
      return naming(
        state().replaceCredential(installation, {
          ...at.rest,
          namespace: at.namespace,
        } as OrganizationCredentialReplacement),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.listModelConfigs]: (
      args,
      { installation },
    ): ListModelConfigsAnswer => {
      const at = agentPlace(state(), installation, args);
      return naming(
        {
          modelConfigs: state().listModelConfigs(installation, at.namespace),
        },
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.listEgressPolicies]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      return naming(
        {
          egressPolicies: state().listEgressPolicies(
            installation,
            at.namespace,
          ),
        },
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.setOrganizationEgressPolicy]: (
      args,
      { installation },
    ) => {
      const at = organizationPlace(state(), installation, args);
      return naming(
        state().setOrganizationEgressPolicy(installation, at.namespace, {
          ...at.rest,
          organization: at.organization,
        } as OrganizationEgressPolicyRequest),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.validateAgent]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      const placed = { ...at.rest, namespace: at.namespace };
      return naming(
        args.update === true
          ? state().validateUpdate(
              installation,
              placed as AgentUpdate & { mode?: string },
            )
          : state().validateAgent(installation, placed as AgentSpec),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.createAgent]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      return naming(
        state().createAgent(installation, {
          ...at.rest,
          namespace: at.namespace,
        } as AgentSpec & { mode?: string }),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.getAgent]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      return naming(
        state().getAgent(installation, at.namespace, text(args, 'name')),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.getAgentStatus]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      return naming(
        state().getAgentStatus(installation, at.namespace, text(args, 'name')),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.updateAgent]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      return naming(
        state().updateAgent(installation, {
          ...at.rest,
          namespace: at.namespace,
        } as AgentUpdate & { mode?: string; dryRun?: boolean }),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.updateAgentAccess]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      return naming(
        state().updateAgent(
          installation,
          {
            ...at.rest,
            namespace: at.namespace,
          } as AgentUpdate & { mode?: string; dryRun?: boolean },
          'update_agent_access',
        ),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.setAgentApproval]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      return naming(
        state().setAgentApproval(installation, {
          ...at.rest,
          namespace: at.namespace,
        } as Parameters<AgentManagerFixtureState['setAgentApproval']>[1]),
        at.organization,
        at.public,
      );
    },
    [AGENT_MANAGER_TOOLS.listApprovalGrants]: (args, { installation }) => {
      const placed =
        typeof args.namespace === 'string' ||
        typeof args.organization === 'string'
          ? agentPlace(state(), installation, args)
          : undefined;
      return naming(
        state().listApprovalGrants(
          installation,
          placed?.namespace,
          typeof args.server === 'string' ? args.server : undefined,
        ),
        placed?.organization,
        placed?.public,
      );
    },
    [AGENT_MANAGER_TOOLS.deleteAgent]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      return naming(
        state().deleteAgent(
          installation,
          at.namespace,
          text(args, 'name'),
          typeof args.mode === 'string' ? args.mode : undefined,
        ),
        at.organization,
        at.public,
      );
    },
    // `list_agents` with `public: true` alone: the agents of every public
    // namespace; with `organization` (and `public: true`), those of one of
    // the organization's namespaces. The portal reads no other list from
    // agent-manager.
    [AGENT_MANAGER_TOOLS.listAgents]: (args, { installation }) => {
      if (typeof args.organization === 'string') {
        const at = agentPlace(state(), installation, args);
        return naming(
          { agents: state().listAgentsIn(installation, at.namespace) },
          at.organization,
          at.public,
        );
      }
      if (args.public !== true) {
        throw refusal(
          'invalid_request',
          'fixture mode answers list_agents with organization or public: true',
        );
      }
      return state().listPublicAgents(installation);
    },
    // `move_agent`: both namespaces of the organization, by its name; `to`
    // in place of `public`.
    [AGENT_MANAGER_TOOLS.moveAgent]: (args, { installation }) =>
      naming(
        state().moveAgent(installation, {
          organization: text(args, 'organization'),
          name: text(args, 'name'),
          to: typeof args.to === 'string' ? args.to : '',
          ...(typeof args.mode === 'string' && { mode: args.mode }),
          dryRun: args.dryRun === true,
        }),
        text(args, 'organization'),
      ),
    [AGENT_MANAGER_TOOLS.startSession]: (args, { installation }) => {
      const at = agentPlace(state(), installation, args);
      return naming(
        state().startSession(installation, {
          ...at.rest,
          namespace: at.namespace,
        } as StartSessionRequest & { noWorkspace?: boolean }),
        at.organization,
        at.public,
      );
    },
  };
  return {
    server: AGENT_MANAGER_SERVER,
    tools: asJson(tools),
    unservedTools: installation =>
      takesToolApproval(installation) ? [] : APPROVAL_TOOLS,
    inputSchemas: {
      [AGENT_MANAGER_TOOLS.setOrganizationEgressPolicy]: {
        type: 'object',
        properties: Object.fromEntries(
          [
            'organization',
            'public',
            'name',
            'destinations',
            'expectedDestinations',
            'create',
            'mode',
            'requestId',
          ].map(field => [field, {}]),
        ),
      },
      [AGENT_MANAGER_TOOLS.createAgent]: agentWriteSchema,
      [AGENT_MANAGER_TOOLS.validateAgent]: installation => ({
        type: 'object',
        properties: {
          ...agentWriteSchema(installation).properties,
          ...(takesToolApproval(installation) && {
            approval: { type: 'object' },
          }),
          ...versionArgs(installation),
        },
      }),
      [AGENT_MANAGER_TOOLS.updateAgent]: updateSchema,
      [AGENT_MANAGER_TOOLS.updateAgentAccess]: accessSchema,
      [AGENT_MANAGER_TOOLS.setAgentApproval]: approvalSchema,
      [AGENT_MANAGER_TOOLS.setOrganizationModel]: installation => ({
        type: 'object',
        properties: Object.fromEntries(
          [
            'organization',
            'name',
            'provider',
            'model',
            'create',
            'default',
            'requestId',
            'insecureSkipTLSVerify',
            'dryRun',
            ...(installation === WITHOUT_MODEL_OPERATIONS
              ? []
              : [...MODEL_OPERATION_FIELDS, ...MODEL_SETTINGS_FIELDS]),
          ].map(field => [field, {}]),
        ),
      }),
    },
  };
}

/** agent-manager's tools in fixture mode. */
export const agentManager: FixtureMcpServer = agentManagerFixtureServer();
