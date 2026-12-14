import type { KubernetesApi } from '@backstage/plugin-kubernetes-react';
import type { MusterApi } from '@giantswarm/backstage-plugin-muster-react';

import type { AgentManagerModelConfig } from '../agentManager';
import type {
  OrganizationSummary,
  ListedOrganization,
  MemberResult,
  OrganizationDeleteResult,
  OrganizationErasure,
  OrganizationConnector,
  OrganizationMember,
  OrganizationNamespace,
  OrganizationListing,
  OrganizationCreateResult,
  OrganizationUpdateResult,
} from '../organizations';

/** The resources whose access reviews a scenario answers. */
type AccessResource =
  'rolebindings' | 'modelconfigs' | 'secrets' | 'organizations';

/**
 * What agent-manager answers on one installation, `gazelle`, through its
 * muster, as its organization tools shape their answers
 * (giantswarm/agent-manager `internal/organizations`).
 */
export type OrganizationsScenario = {
  /**
   * The organizations the person belongs to, as `list_organizations` lists
   * them for a member; `organization` below is listed as one they manage.
   */
  mine?: {
    /** Each with the public namespace `list_organizations` names, if any. */
    organizations: (OrganizationNamespace & { publicNamespace?: string })[];
    none?: string;
  };
  /** The status `list_organizations` gives a member with each of `mine`. */
  memberStatus?: Pick<ListedOrganization, 'orphaned' | 'deleting'>;
  /**
   * `permissions.createAgents` of each of `mine`, by organization namespace;
   * left out of the listing for a namespace not named, as an agent-manager
   * older than the field answers.
   */
  createAgents?: Record<string, boolean>;
  /**
   * `membership` of each of `mine` and of `organization`, by organization
   * namespace; left out for a namespace not named, as for an organization
   * the person reaches without being a member. Given, the listing says
   * `membershipKnown`.
   */
  membership?: Record<string, OrganizationMember>;
  /** How many `list_organizations` calls fail first, as a timeout would. */
  mineFailures?: number;
  /** `list_organization_members`. */
  members?: OrganizationMember[];
  /** `list_model_configs`, per namespace. */
  models?: Record<string, AgentManagerModelConfig[]>;
  /**
   * Whether `set_organization_model` takes the model settings (`maxTokens`,
   * `promptCaching`, `cacheTTL`), as agent-manager 3.1.0 and later do.
   */
  modelSettings?: boolean;
  /** `list_organization_connectors`. */
  connectors?: OrganizationConnector[];
  /** `list_egress_policies`' policies. */
  egressPolicies?: {
    name: string;
    namespace: string;
    destinations: {
      origin: string;
      credentialHeader?: string;
      credentialSecret?: string;
      credentialKey?: string;
    }[];
    managedBy?: string;
  }[];
  /**
   * `get_organization`'s organization, as an organizations-admin reads it;
   * without it the call is refused, as for a member.
   */
  organization?: OrganizationSummary;
  /**
   * `false`: the person may read `organization` but not manage it
   * (`permissions.manage` false). The listing still carries its summary, so
   * a test pins that the page decides on `manage`, not on having the object.
   * Managed when left out.
   */
  manage?: boolean;
  /**
   * What the person's access reviews in an organization namespace answer,
   * by resource; an organization admin's (all allowed) when left out.
   */
  access?: Partial<
    Record<
      | AccessResource
      // One verb on a resource, over the resource's answer.
      | `${AccessResource}/${'create' | 'update' | 'delete'}`,
      boolean
    >
  >;
  /** The resources whose access reviews fail, as an API server's 500. */
  accessFails?: AccessResource[];
  /** The same per namespace, over `access`, for the namespaces named. */
  namespaceAccess?: Record<string, OrganizationsScenario['access']>;
  /** The namespaces `get_info` lists as managed; none when left out. */
  managed?: string[];
  /** `get_organization` answers `not_found`, as once the operator erased it. */
  organizationErased?: boolean;
  /** `get_organization`'s `erases`: what a delete would erase. */
  erases?: OrganizationErasure;
  /**
   * What `delete_organization` answers; `deleted` with `confirm`, the pull
   * request in mode commit, when left out.
   */
  deleteResult?: Partial<OrganizationDeleteResult>;
  /** What `delete_organization` fails with, as muster passes it on. */
  deleteError?: string;
  /** A prepared credential request answered without its operation id. */
  withoutOperation?: boolean;
  /** What `remove_organization_member` fails with, as muster passes it on. */
  removeError?: string;
  /**
   * The key Secret and key each model of the organization reads, as its
   * ModelConfig says (`spec.apiKeySecret`, `spec.apiKeySecretKey`).
   */
  modelKeys?: Record<string, { secret: string; key: string }>;
  /** What `replace_organization_credential` fails with. */
  replaceError?: string;
  /**
   * `replace_organization_credential` is finished at once: nothing is left
   * to enter on the credential form.
   */
  replaceDone?: boolean;
  /** The Secret a replacement names does not exist yet. */
  secretMissing?: boolean;
  /**
   * `set_organization_model` on a model whose key Secret exists: the write
   * is finished, with no credential request.
   */
  modelKeyPresent?: boolean;
  /** What `set_organization_model` fails with. */
  modelError?: string;
  /** What `add_organization_member` fails with. */
  addError?: string;
  /** What `create_organization` fails with. */
  createError?: string;
  /** What `update_organization` fails with. */
  updateError?: string;
  /**
   * `get_info` reports the `commit` capability: agent-manager opens pull
   * requests on this installation.
   */
  commitMode?: boolean;
  /** `get_info`'s `version`; none, as from a build that is no release. */
  agentManagerVersion?: string;
  /**
   * `list_agents` with `public: true`: the public agents of every
   * organization; none when left out.
   */
  publicListing?: unknown;
};

/** `create_organization`'s `next`: what the operator does after the write. */
export const CREATED_NEXT =
  'agent-platform-operator creates the organization namespace and binds spec.admins to agent-platform:admin there';

/** The pull request a content write in mode commit opens. */
export const CONTENT_PULL_REQUEST = {
  repository: 'giantswarm/gazelle-configs',
  base: 'main',
  branch: 'agent-manager/set-payments-x_a1b2',
  pullRequest: 'https://github.com/giantswarm/gazelle-configs/pull/7',
  number: 7,
  review: 'the platform team reviews it',
};

/**
 * `gitOpsUnconfirmed` of an organization, as agent-manager 4.3 words it
 * (giantswarm/agent-manager#570, `fluxGate.state`): the Kustomization its
 * labels name may not be read by anyone, so agent-manager answers neither
 * `gitops` nor a live write.
 */
export const ORGANIZATION_GITOPS_UNCONFIRMED =
  'agent-manager cannot confirm that the Flux Kustomization flux-giantswarm/agent-platform-organizations, which its labels name, applies it (kustomizations.kustomize.toolkit.fluxcd.io "agent-platform-organizations" is forbidden: User "lead@example.com" cannot get resource "kustomizations" in API group "kustomize.toolkit.fluxcd.io" in the namespace "flux-giantswarm"): Flux may apply it, so mode apply refuses a change of it';

/** `commit` for a write called with `mode: commit`. */
function commitOf(args: Record<string, unknown>) {
  return args.mode === 'commit' ? { commit: CONTENT_PULL_REQUEST } : {};
}

/**
 * `list_organizations` for a scenario: the organizations the person belongs
 * to with their status only, and the one `get_organization` answers, if
 * any, as one they manage.
 */
export function listedOrganizations(
  scenario: OrganizationsScenario,
): OrganizationListing {
  const managed = scenario.organization;
  const isManaged = (name: string) => managed?.name === name;
  const manages = scenario.manage ?? true;
  const listed: ListedOrganization[] = (scenario.mine?.organizations ?? []).map(
    organization => {
      const readable = isManaged(organization.organization);
      const manage = readable && manages;
      const createAgents = scenario.createAgents?.[organization.namespace];
      const membership = scenario.membership?.[organization.namespace];
      return {
        name: organization.organization,
        namespace: organization.namespace,
        ...(organization.publicNamespace
          ? { publicNamespace: organization.publicNamespace }
          : {}),
        ...(readable
          ? {
              displayName: managed?.displayName,
              orphaned: managed?.orphaned,
              deleting: managed?.deleting,
              organization: managed,
            }
          : scenario.memberStatus),
        permissions: {
          manage,
          member: true,
          ...(createAgents === undefined ? {} : { createAgents }),
        },
        ...(membership ? { membership } : {}),
      };
    },
  );
  if (managed && !listed.some(organization => isManaged(organization.name))) {
    listed.push({
      name: managed.name,
      displayName: managed.displayName,
      namespace: managed.namespace,
      orphaned: managed.orphaned,
      deleting: managed.deleting,
      permissions: { manage: manages, member: false },
      ...(managed.namespace && scenario.membership?.[managed.namespace]
        ? { membership: scenario.membership[managed.namespace] }
        : {}),
      organization: managed,
    });
  }
  return {
    organizations: listed,
    ...(scenario.membership ? { membershipKnown: true } : {}),
    ...(scenario.mine?.none ? { none: scenario.mine.none } : {}),
  };
}

/**
 * The Kubernetes proxy answering only the person's SelfSubjectAccessReviews,
 * as `access` and, for the namespaces it names, `namespaceAccess` say.
 */
export function fakeOrganizationAccess(
  access: OrganizationsScenario['access'] = {},
  modelKeys: OrganizationsScenario['modelKeys'] = {},
  namespaceAccess: OrganizationsScenario['namespaceAccess'] = {},
  accessFails: OrganizationsScenario['accessFails'] = [],
) {
  const proxy = jest.fn(
    async ({ path, init }: { path: string; init?: RequestInit }) => {
      // The organization's ModelConfigs, as the person reads them: only
      // their key references matter here.
      const models = path.match(
        /\/namespaces\/([^/]+)\/modelconfigs\/?(?:\?|$)/,
      );
      if (models) {
        return new Response(
          JSON.stringify({
            items: Object.entries(modelKeys).map(([name, ref]) => ({
              apiVersion: 'kagent.dev/v1alpha2',
              kind: 'ModelConfig',
              metadata: { name, namespace: models[1] },
              spec: {
                provider: 'Anthropic',
                model: 'claude',
                apiKeySecret: ref.secret,
                apiKeySecretKey: ref.key,
              },
            })),
          }),
          { status: 200 },
        );
      }
      if (!path.endsWith('/selfsubjectaccessreviews')) {
        throw new Error(`unexpected Kubernetes request ${path}`);
      }
      const { namespace, resource, verb } = JSON.parse(String(init?.body)).spec
        .resourceAttributes as {
        namespace: string;
        resource: AccessResource;
        verb: 'create' | 'update' | 'delete';
      };
      if (accessFails.includes(resource)) {
        return new Response(JSON.stringify({ message: 'internal error' }), {
          status: 500,
        });
      }
      const answer = (of: OrganizationsScenario['access'] = {}) =>
        of[`${resource}/${verb}`] ?? of[resource];
      const allowed =
        answer(namespaceAccess[namespace]) ?? answer(access) ?? true;
      return new Response(JSON.stringify({ status: { allowed } }), {
        status: 201,
      });
    },
  );
  return { proxy } as unknown as KubernetesApi;
}

/** The operation id the fake's credential requests link to. */
export const CREDENTIAL_OPERATION = 'b2'.repeat(24);

/**
 * A credential-request tool's call that declares URL elicitation is asked to
 * open the form's page instead (MCP input_required); the portal's muster
 * client puts it to the person as an external page and, after the save,
 * fails with agent-manager's message. The portal declares none for them.
 */
function requireNoUrlElicitation(
  name: string,
  args: Record<string, unknown>,
  options: { urlElicitation?: boolean } | undefined,
) {
  if (options?.urlElicitation !== false) {
    throw new Error(
      `[agent-manager] Enter the value in the credential UI (${name} for ${String(args.secret ?? args.name)} declared URL elicitation).`,
    );
  }
}

/**
 * The namespace a call addresses, as agent-manager finds it: `organization`
 * by its name, from the organizations the scenario lists. With `strict` (the
 * organization tools) the namespace they once took is refused; with
 * `optional` (the model tools) no organization is the installation's
 * `kagent`; otherwise (the agent tools) `namespace` is taken unless it is an
 * organization's.
 */
function namespaceOf(
  scenario: OrganizationsScenario,
  args: Record<string, unknown>,
  how: 'strict' | 'optional' | 'agent',
): string {
  const listed = listedOrganizations(scenario).organizations;
  if (how !== 'agent' && Object.hasOwn(args, 'namespace')) {
    throw new Error(
      'invalid_request: unknown argument namespace: pass organization, the name of the Organization',
    );
  }
  if (typeof args.organization === 'string') {
    const organization = listed.find(
      candidate => candidate.name === args.organization,
    );
    if (!organization) {
      throw new Error(
        `not_found: organization ${args.organization} not found; list_organizations lists yours`,
      );
    }
    if (!organization.namespace) {
      throw new Error(
        `conflict: organization ${args.organization} is not ready yet: agent-platform-operator has not reported its namespace (the agentPlatform entry of status.namespaces); nothing was written, try again shortly`,
      );
    }
    return organization.namespace;
  }
  if (how === 'strict') {
    throw new Error('invalid_request: organization is required');
  }
  if (how === 'optional') {
    return 'kagent';
  }
  const owner = listed.find(
    candidate => candidate.namespace === args.namespace,
  );
  if (owner) {
    throw new Error(
      `invalid_request: namespace ${String(args.namespace)} is the namespace of organization ${owner.name}: pass organization "${owner.name}" instead of namespace`,
    );
  }
  return String(args.namespace ?? '');
}

/** muster's `/installations` and server list with agent-manager on gazelle. */
export function fakeOrganizationsMuster(scenario: OrganizationsScenario) {
  let mineFailures = scenario.mineFailures ?? 0;
  const callTool = jest.fn(
    async (
      name: string,
      args: Record<string, unknown>,
      _installation?: string,
      options?: { urlElicitation?: boolean },
    ): Promise<unknown> => {
      switch (name) {
        case 'x_agent-manager_get_info':
          return {
            ...(scenario.agentManagerVersion && {
              version: scenario.agentManagerVersion,
            }),
            namespaces: { default: 'kagent', managed: scenario.managed ?? [] },
            capabilities: {
              organizations: true,
              egressPolicies: true,
              ...(scenario.commitMode ? { commit: true } : {}),
            },
          };
        case 'x_agent-manager_list_organizations':
          if (mineFailures > 0) {
            mineFailures -= 1;
            throw new Error(
              'backend_error: the API server did not answer in time',
            );
          }
          return listedOrganizations(scenario);
        case 'x_agent-manager_list_agents':
          return (
            scenario.publicListing ?? {
              public: true,
              agents: [],
              publicNamespaces: [],
            }
          );
        case 'x_agent-manager_get_organization':
          if (scenario.organizationErased) {
            throw new Error('not_found: get Organization payments');
          }
          // agent-manager answers the organization's fields and `erases`
          // side by side.
          if (scenario.organization) {
            return {
              ...scenario.organization,
              ...(scenario.erases ? { erases: scenario.erases } : {}),
            };
          }
          // A member may not read the Organization itself.
          throw new Error(
            'forbidden: you may not get organizations: agent-platform:organizations-admin grants it',
          );
        case 'x_agent-manager_delete_organization': {
          if (scenario.deleteError) {
            throw new Error(scenario.deleteError);
          }
          const confirmed = args.confirm === String(args.name);
          const result: OrganizationDeleteResult = {
            organization: scenario.organization!,
            ...(scenario.erases ? { erases: scenario.erases } : {}),
            deleted: confirmed,
            ...(args.mode === 'commit' && !args.confirm
              ? {
                  commit: {
                    repository: 'giantswarm/gazelle-configs',
                    base: 'main',
                    branch: 'agent-manager/delete-payments',
                    pullRequest:
                      'https://github.com/giantswarm/gazelle-configs/pull/42',
                    number: 42,
                    review: 'the platform team reviews it',
                  },
                }
              : {}),
            ...scenario.deleteResult,
          };
          return result;
        }
        case 'x_agent-manager_create_organization': {
          if (scenario.createError) {
            throw new Error(scenario.createError);
          }
          const result: OrganizationCreateResult = {
            organization: {
              name: String(args.name),
              ...(args.displayName
                ? { displayName: String(args.displayName) }
                : {}),
              admins: [
                ...((args.adminGroups as string[] | undefined) ?? []).map(
                  group => ({ kind: 'Group', name: group }),
                ),
                ...((args.adminUsers as string[] | undefined) ?? []).map(
                  user => ({ kind: 'User', name: user }),
                ),
              ],
              harnesses: [],
              workerReplicas: 1,
            },
            // In mode commit only the pull request is opened.
            created: args.mode !== 'commit',
            next: CREATED_NEXT,
            ...commitOf(args),
          };
          return result;
        }
        case 'x_agent-manager_update_organization': {
          if (scenario.updateError) {
            throw new Error(scenario.updateError);
          }
          const result: OrganizationUpdateResult = {
            before: scenario.organization,
            after: scenario.organization,
            changed: ['admins'],
            ...commitOf(args),
          };
          return result;
        }
        case 'x_agent-manager_list_organization_members':
          namespaceOf(scenario, args, 'strict');
          return {
            organization: args.organization,
            members: scenario.members ?? [],
          };
        case 'x_agent-manager_add_organization_member':
        case 'x_agent-manager_remove_organization_member': {
          if (
            name === 'x_agent-manager_remove_organization_member' &&
            scenario.removeError
          ) {
            throw new Error(scenario.removeError);
          }
          if (
            name === 'x_agent-manager_add_organization_member' &&
            scenario.addError
          ) {
            throw new Error(scenario.addError);
          }
          const result: MemberResult = {
            organization: String(args.organization),
            namespace: namespaceOf(scenario, args, 'strict'),
            member: {
              kind: args.group ? 'Group' : 'User',
              name: String(args.group ?? args.user),
              role: (args.role as OrganizationMember['role']) ?? 'user',
              binding: `organization-${String(args.role ?? 'user')}s`,
            },
            changed: true,
            ...commitOf(args),
          };
          return result;
        }
        case 'x_agent-manager_list_model_configs':
          return {
            modelConfigs:
              scenario.models?.[namespaceOf(scenario, args, 'agent')] ?? [],
          };
        case 'x_agent-manager_list_organization_connectors':
          namespaceOf(scenario, args, 'strict');
          return {
            organization: args.organization,
            connectors: scenario.connectors ?? [],
          };
        case 'x_agent-manager_list_egress_policies':
          namespaceOf(scenario, args, 'agent');
          return { egressPolicies: scenario.egressPolicies ?? [] };
        case 'x_agent-manager_set_organization_model':
          requireNoUrlElicitation(name, args, options);
          namespaceOf(scenario, args, 'optional');
          if (scenario.modelError) {
            throw new Error(scenario.modelError);
          }
          if (scenario.modelKeyPresent) {
            // A change of a model whose key exists: written at once.
            return {
              organization: args.organization,
              kind: 'model',
              name: args.name,
              ...(args.default ? { defaultModel: args.name } : {}),
              ...commitOf(args),
              credentials: [
                {
                  secret: `tenant-credential-${String(args.name)}`,
                  key: 'apiKey',
                  state: 'present',
                },
              ],
            };
          }
          // A new model: agent-manager prepares a credential request for
          // its missing key and answers its operation id and form link.
          return {
            organization: args.organization,
            kind: 'model',
            name: args.name,
            pending: true,
            ...(scenario.withoutOperation
              ? {}
              : { credentialOperation: CREDENTIAL_OPERATION }),
            credentials: [
              {
                secret: `tenant-credential-${String(args.name)}`,
                key: 'apiKey',
                state: 'missing',
                formUrl: `https://portal.example.com/credentials?operation=${CREDENTIAL_OPERATION}`,
              },
            ],
          };
        case 'x_agent-manager_replace_organization_credential':
          // A new value for one key of a Secret: the operation writes the
          // Secret only.
          requireNoUrlElicitation(name, args, options);
          namespaceOf(scenario, args, 'optional');
          if (scenario.replaceError) {
            throw new Error(scenario.replaceError);
          }
          if (scenario.replaceDone) {
            return {
              organization: args.organization,
              kind: 'credential',
              name: args.secret,
              pending: false,
            };
          }
          return {
            organization: args.organization,
            kind: 'credential',
            name: args.secret,
            pending: true,
            ...(scenario.withoutOperation
              ? {}
              : { credentialOperation: CREDENTIAL_OPERATION }),
            credentials: [
              {
                secret: args.secret,
                key: args.key,
                state: scenario.secretMissing ? 'missing' : 'replace',
              },
            ],
          };
        default:
          throw new Error(`unexpected tool ${name}`);
      }
    },
  );
  const api = {
    describeTool: jest.fn(async () => ({
      inputSchema: {
        properties: Object.fromEntries(
          [
            'projectID',
            'location',
            'endpoint',
            'displayName',
            'noCredential',
            ...(scenario.modelSettings
              ? ['maxTokens', 'promptCaching', 'cacheTTL']
              : []),
          ].map(key => [key, {}]),
        ),
      },
    })),
    callTool,
    listInstallations: jest.fn(async () => ({
      installations: [{ name: 'gazelle', requiresAuth: true }],
    })),
    listServers: jest.fn(async () => ({
      mcpServers: [{ name: 'agent-manager' }],
    })),
  } as unknown as MusterApi;
  return { api, callTool };
}

/** The arguments of every call of one agent-manager tool. */
export function toolCalls(callTool: jest.Mock, tool: string) {
  return callTool.mock.calls
    .filter(([name]) => name === `x_agent-manager_${tool}`)
    .map(([, args]) => args);
}
