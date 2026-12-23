import {
  type MusterApi,
  MusterInputNotAcceptedError,
  MusterInputRequiredError,
} from '@giantswarm/backstage-plugin-muster-react';

import {
  AGENT_MANAGER_TOOLS,
  AgentManagerError,
  agentManagerToolName,
  classifyAgentManagerError,
  isStaleWriteConflict,
  type AgentManagerAgent,
  type AgentManagerEgressPolicy,
  type OrganizationEgressPolicyRequest,
  type AgentManagerInfo,
  type AgentManagerModelConfig,
  type AgentManagerTool,
  type AgentSpec,
  type AgentStatus,
  type AgentUpdate,
  type AgentApprovalChange,
  type AgentApprovalGrant,
  type SetAgentApprovalResult,
  splitAgentUpdate,
  agentPreconditionOf,
  proposalFailure,
  refusalReason,
  preconditionOf,
  UNVERSIONED_WRITE,
  withoutPrecondition,
  type WriteMode,
  type CommitAgentResult,
  type CreateAgentResult,
  type DeleteAgentResult,
  type UpdateAgentCommitDryRun,
  type StartSessionRequest,
  type StartSessionResult,
  type ToolchainUsage,
  type UpdateAgentResult,
  type ValidateAgentResult,
} from '../lib/agentManager';
import { KeyNotSavedError, type ResourceResult } from '../lib/resourceResults';
import { credentialPagePurpose, isToolNotFound } from '../lib/musterTools';
import { modelEndpointProblem } from '../lib/modelEndpoint';
import { isPlatformNamespace } from '../lib/tenants';
import {
  MODEL_MANAGER_TOOLS,
  ModelManagerToolError,
  classifyModelManagerToolError,
  modelManagerToolName,
} from '../lib/modelManagerBackends';
import { callModelManagerTool } from './ModelManagerToolsClient';
import {
  agentPlaceOf,
  modeArgument,
  modelNamespaceRefused,
  ORGANIZATIONS_CAPABILITY,
  organizationOfNamespace,
  organizationPermissionsOf,
  type AgentPlace,
  type OrganizationReads,
} from '../lib/organizations';
import {
  NO_PUBLIC_LISTING,
  publicListingOf,
  publicOwnerOf,
  type PublicAgentListing,
  type PublicOwner,
} from '../lib/publicNamespaces';
import type {
  AgentMoveRequest,
  AgentMoveResult,
  OrganizationAgent,
} from '../lib/agentMoves';
import type {
  MemberRequest,
  MemberResult,
  OrganizationListing,
  OrganizationConnector,
  OrganizationCredentialReplacement,
  OrganizationModelRequest,
  OrganizationSummary,
  OrganizationAdminsUpdate,
  OrganizationCreateRequest,
  OrganizationCreateResult,
  OrganizationDeleteResult,
  OrganizationUpdateResult,
  OrganizationDetails,
  OrganizationErasure,
  OrganizationMembers,
} from '../lib/organizations';

/**
 * A session's toolchains for `start_session`, named only when the person
 * changed the agent's defaults: none is said with `noToolchains`, since an
 * empty list means the defaults.
 */
function toolchainArgs(toolchains: StartSessionRequest['toolchains']) {
  if (!toolchains) return {};
  return toolchains.length > 0 ? { toolchains } : { noToolchains: true };
}

/**
 * A refusal of the second write of an update, after the first landed: said
 * so, keeping agent-manager's code and words.
 */
export class PartialAgentWriteError extends AgentManagerError {
  constructor(
    code: AgentManagerError['code'],
    message: string,
    /** The tool that refused; everything written before it landed. */
    readonly failedTool: string,
    options?: ErrorOptions,
  ) {
    super(code, message, options);
  }
}

function partialWriteError(error: unknown, tool: AgentManagerTool): Error {
  if (error instanceof AgentManagerError) {
    return new PartialAgentWriteError(
      error.code,
      `Saved: the agent's name, description, instructions and model. Not saved (${tool} refused it): what it can reach and its approval settings. ${refusalReason(error)}`,
      tool,
      { cause: error },
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * A write after another of the same update: its precondition is the etag (or,
 * from an older agent-manager, the generation) the one before wrote, whether
 * or not the first write carried one. When that answer names neither but the
 * save was conditioned, the write is refused rather than sent unconditioned:
 * someone else may have saved in between. An agent-manager that names a
 * version nowhere (neither the read nor the write) is written as before.
 */
function chainPrecondition(
  args: AgentUpdate,
  previous: UpdateAgentResult,
  update: AgentUpdate,
): AgentUpdate {
  const written = agentPreconditionOf(previous.agent);
  if (written) {
    return { ...withoutPrecondition(args), ...written };
  }
  if (preconditionOf(update) || previous.conditioned) {
    throw new AgentManagerError('conflict', UNVERSIONED_WRITE);
  }
  return args;
}

/**
 * The tools whose writes may ask the person for a key. agent-manager asks
 * through an MCP URL elicitation for credential-api's page: the call declares
 * it, muster-react opens the page in a new window after the person consents,
 * and the call answers once the key is saved there. The portal never sees the
 * key. A new such tool belongs here.
 */
const URL_ELICITATION_TOOLS: ReadonlySet<AgentManagerTool> = new Set([
  AGENT_MANAGER_TOOLS.setOrganizationModel,
  AGENT_MANAGER_TOOLS.setOrganizationEgressPolicy,
  AGENT_MANAGER_TOOLS.replaceOrganizationCredential,
]);

/**
 * `erases` with every list present: agent-manager answers them `null` when
 * the organization has no namespace yet and only organization-operator's
 * namespace goes with it. `sessions` keeps its `null`, which says they could
 * not be counted.
 */
function erasureOf(erases: OrganizationErasure): OrganizationErasure {
  return {
    ...erases,
    namespace: erases.namespace ?? '',
    agents: erases.agents ?? [],
    helmReleases: erases.helmReleases ?? [],
    models: erases.models ?? [],
    connectors: erases.connectors ?? [],
    egressPolicies: erases.egressPolicies ?? [],
    credentials: erases.credentials ?? [],
    members: erases.members ?? [],
  };
}

/** `list_model_configs`' answer, as the client reads it. */
export type ListModelConfigsAnswer = {
  modelConfigs?: AgentManagerModelConfig[];
};

/**
 * agent-manager's tools on one installation, called as the signed-in person.
 *
 * The seam is the muster plugin's own client: `musterApi.callTool()` sends the
 * person's token for the installation's muster (the main-login token on the
 * home installation, the brokered one elsewhere) and muster runs the tool with
 * the person's own grant for the server — so the HelmRelease a create writes
 * names the person, not a ServiceAccount. No agent-manager URL, no REST client:
 * the portal knows agent-manager only as `x_agent-manager_<tool>` in muster.
 */
export class AgentManagerClient {
  constructor(
    private readonly musterApi: MusterApi,
    readonly installation: string,
    reads?: OrganizationReads,
  ) {
    this.reads = {
      info: () => this.getInfo(),
      listing: () => this.listOrganizations(),
      publicListing: () => this.listPublicAgents(),
      ...reads,
    };
  }

  /**
   * `get_info`, `list_organizations` and `list_agents` with `public: true`,
   * which tell an organization's namespaces and the installation's own;
   * cached where the caller has a cache, read afresh otherwise.
   */
  private readonly reads: Required<OrganizationReads>;

  /**
   * The organization's name whose namespace `namespace` is, if any. `info`:
   * the `get_info` answer the caller already read, so it is not read again.
   */
  private organizationOf(
    namespace: string,
    info?: Awaited<ReturnType<OrganizationReads['info']>>,
  ): Promise<string | undefined> {
    return organizationOfNamespace(
      namespace,
      info ? { ...this.reads, info: async () => info } : this.reads,
    );
  }

  /**
   * Where an agent tool acts on `namespace`, and the owner of a public
   * namespace: an organization's namespace by the organization's name, as
   * agent-manager takes it; an organization's public namespace by the name
   * and `public: true`; any other namespace as it is (`agentPlaceOf`). The
   * platform's namespace, the one `get_info` names (`namespaces.default`),
   * needs no read of the organizations. A failed read of `get_info` or
   * `list_organizations` fails the call with its own reason: sent as it is,
   * the namespace would come back refused in words about the tool's
   * arguments.
   */
  async findPlace(
    namespace: string,
  ): Promise<{ place: AgentPlace; owner?: PublicOwner }> {
    if (!namespace) {
      return { place: { namespace } };
    }
    const info = await this.reads.info();
    if (isPlatformNamespace(namespace, info.namespaces?.default)) {
      return { place: { namespace } };
    }
    return agentPlaceOf(namespace, { ...this.reads, info: async () => info });
  }

  /** Where an agent tool acts on `namespace` ({@link findPlace}). */
  private async agentPlace(namespace: string): Promise<AgentPlace> {
    return (await this.findPlace(namespace)).place;
  }

  /**
   * Where a model tool acts on `namespace`: no organization for the
   * installation's models, in the platform namespace `get_info` names
   * (`namespaces.default`), the organization's name for an organization's
   * namespace (`known`, when the caller knows it), and the name with
   * `public: true` for its public namespace (`isPublic` with `known`, or the
   * `publicNamespace` of the person's own organizations). Any other namespace
   * is refused before the call: without an organization agent-manager acts on
   * its own platform namespace's models, whatever namespace the portal meant.
   * `get_info` is read afresh here.
   */
  private async modelPlace(
    namespace: string,
    known?: string,
    isPublic?: boolean,
  ): Promise<{ organization?: string; public?: true }> {
    if (known) {
      return isPublic
        ? { organization: known, public: true }
        : { organization: known };
    }
    // Read afresh, not from the cache: a write goes where agent-manager's
    // configuration says now.
    const info = await this.getInfo();
    if (isPlatformNamespace(namespace, info.namespaces?.default)) {
      return {};
    }
    const organization = await this.organizationOf(namespace, info);
    if (organization) {
      return { organization };
    }
    // The public namespace of one of the person's own organizations: its
    // admins write its models. Only `list_organizations` names it here.
    if (info.capabilities?.[ORGANIZATIONS_CAPABILITY] === true) {
      const owner = publicOwnerOf(
        namespace,
        await this.reads.listing(),
        undefined,
      );
      if (owner) {
        return { organization: owner.organization, public: true };
      }
    }
    throw new Error(modelNamespaceRefused(namespace));
  }

  private splitUpdates?: Promise<boolean>;

  /**
   * Whether this agent-manager splits an update over `update_agent` (what an
   * agent is) and `update_agent_access` (what it can reach), as it does
   * since tool approval: `update_agent_access` can be described. Read once
   * per client. A failed read is an older agent-manager (one `update_agent`
   * takes everything), or a transient failure, after which a new one refuses
   * the single update in its own words before writing anything.
   */
  takesSplitUpdates(): Promise<boolean> {
    // A muster API that describes no tools (a reduced one) has none to ask.
    if (typeof this.musterApi.describeTool !== 'function') {
      return Promise.resolve(false);
    }
    this.splitUpdates ??= Promise.resolve()
      .then(() =>
        this.musterApi.describeTool(
          agentManagerToolName(AGENT_MANAGER_TOOLS.updateAgentAccess),
          this.installation,
        ),
      )
      .then(
        detail => Boolean(detail),
        error => {
          // Only a tool muster does not know is an older agent-manager; any
          // other failure is asked again next time, never remembered.
          if (isToolNotFound(error)) {
            return false;
          }
          this.splitUpdates = undefined;
          throw error;
        },
      );
    return this.splitUpdates;
  }

  private async call<T>(
    tool: AgentManagerTool,
    args: Record<string, unknown>,
  ): Promise<T> {
    let result: unknown;
    try {
      result = await this.musterApi.callTool(
        agentManagerToolName(tool),
        args,
        this.installation,
        ...(URL_ELICITATION_TOOLS.has(tool) && args.dryRun !== true
          ? [
              {
                urlElicitation: true,
                pagePurpose: credentialPagePurpose,
              },
            ]
          : []),
      );
    } catch (error) {
      const failure = classifyAgentManagerError(error);
      if (URL_ELICITATION_TOOLS.has(tool)) {
        if (
          error instanceof MusterInputNotAcceptedError ||
          (failure instanceof AgentManagerError &&
            failure.code === 'conflict' &&
            /^entering credential \S+ was cancelled; nothing was written\./.test(
              failure.message,
            ))
        ) {
          throw new KeyNotSavedError({ cause: error, cancelled: true });
        }
        if (error instanceof MusterInputRequiredError) {
          throw new KeyNotSavedError({ cause: error });
        }
      }
      throw failure;
    }
    // The proxy parses a JSON text payload for us; a tool that answered a
    // bare string (an older aggregator, a plain-text answer) is parsed here.
    if (typeof result === 'string') {
      try {
        return JSON.parse(result) as T;
      } catch {
        throw new Error(
          `agent-manager's ${tool} answered text, not JSON: ${result}`,
        );
      }
    }
    return result as T;
  }

  /** What this installation's agent-manager composes and can do. */
  getInfo(): Promise<AgentManagerInfo> {
    return this.call<AgentManagerInfo>(AGENT_MANAGER_TOOLS.getInfo, {});
  }

  getToolchainUsage(name: string, version?: string): Promise<ToolchainUsage> {
    return this.call<ToolchainUsage>(AGENT_MANAGER_TOOLS.getToolchainUsage, {
      name,
      version,
    });
  }

  /** The dry run: the manifests a create would apply, and every violation. */
  async validateAgent(
    spec: AgentSpec & { approval?: AgentApprovalChange },
  ): Promise<ValidateAgentResult> {
    return this.call<ValidateAgentResult>(
      AGENT_MANAGER_TOOLS.validateAgent,
      await this.placed(spec),
    );
  }

  /** Applies the release as the person. */
  async createAgent(spec: AgentSpec): Promise<CreateAgentResult> {
    return this.call<CreateAgentResult>(
      AGENT_MANAGER_TOOLS.createAgent,
      await this.placed(spec),
    );
  }

  /** An agent tool's arguments with `namespace` as {@link agentPlace} says. */
  private async placed<T extends { namespace: string }>(
    args: T,
  ): Promise<Omit<T, 'namespace'> & AgentPlace> {
    const { namespace, ...rest } = args;
    return { ...rest, ...(await this.agentPlace(namespace)) };
  }

  /**
   * Lands the manifests as a pull request instead (`mode: commit`,
   * giantswarm/agent-manager#24). Offered only when `get_info` reports the
   * `commit` capability.
   */
  async commitAgent(spec: AgentSpec): Promise<CommitAgentResult> {
    return this.call<CommitAgentResult>(AGENT_MANAGER_TOOLS.createAgent, {
      ...(await this.placed(spec)),
      mode: 'commit',
    });
  }

  /** One verdict on the Agent's readiness on the Harness it names. */
  async getAgentStatus(namespace: string, name: string): Promise<AgentStatus> {
    return this.call<AgentStatus>(
      AGENT_MANAGER_TOOLS.getAgentStatus,
      await this.placed({ namespace, name }),
    );
  }

  /** The agent as agent-manager reads it: what an edit starts from. */
  async getAgent(namespace: string, name: string): Promise<AgentManagerAgent> {
    return this.call<AgentManagerAgent>(
      AGENT_MANAGER_TOOLS.getAgent,
      await this.placed({ namespace, name }),
    );
  }

  /** The ModelConfigs of a namespace — the values `modelConfig` may take. */
  async listModelConfigs(
    namespace: string,
  ): Promise<AgentManagerModelConfig[]> {
    const result = await this.call<ListModelConfigsAnswer>(
      AGENT_MANAGER_TOOLS.listModelConfigs,
      await this.agentPlace(namespace),
    );
    return result.modelConfigs ?? [];
  }

  async listModelsForAgents(namespace: string): Promise<{
    modelConfigs: AgentManagerModelConfig[];
    fromModelManager: boolean;
  }> {
    const readLegacyModels = async () => ({
      modelConfigs: await this.listModelConfigs(namespace),
      fromModelManager: false,
    });
    const tool = MODEL_MANAGER_TOOLS.listAgentModels;
    const detail = await this.musterApi
      .describeTool?.(modelManagerToolName(tool), this.installation)
      .catch(error => {
        if (!isToolNotFound(error)) throw classifyModelManagerToolError(error);
        return undefined;
      });
    const fields = detail?.inputSchema?.properties;
    // Older model-manager releases expose the same tool name for downloads.
    if (!fields?.organization || !fields.public || fields.backend) {
      return readLegacyModels();
    }

    const { place } = await this.findPlace(namespace);
    if (
      'namespace' in place &&
      !isPlatformNamespace(
        namespace,
        (await this.reads.info()).namespaces?.default,
      )
    ) {
      return readLegacyModels();
    }
    const result = await callModelManagerTool<{
      namespace: string;
      models: (AgentManagerModelConfig & { keyState: string })[];
    }>(
      this.musterApi,
      this.installation,
      tool,
      'organization' in place ? place : {},
    );
    if (
      result?.namespace !== namespace ||
      !Array.isArray(result.models) ||
      result.models.some(model => model.namespace !== namespace)
    ) {
      throw new ModelManagerToolError(
        `Model Manager returned an invalid model list for ${namespace}.`,
      );
    }
    return {
      fromModelManager: true,
      modelConfigs: result.models.map(model => ({
        ...model,
        resolvedRefs:
          model.keyState === 'resolved' || model.keyState === 'unresolved'
            ? model.keyState === 'resolved'
            : null,
      })),
    };
  }

  /**
   * The EgressPolicies of a namespace, as the caller reads them — the names
   * `egressPolicyRefs` may take — each origin with its credential header's
   * name, never the Secret.
   */
  async listEgressPolicies(
    namespace: string,
  ): Promise<AgentManagerEgressPolicy[]> {
    const result = await this.call<{
      egressPolicies?: AgentManagerEgressPolicy[];
    }>(
      AGENT_MANAGER_TOOLS.listEgressPolicies,
      await this.agentPlace(namespace),
    );
    return result.egressPolicies ?? [];
  }

  setOrganizationEgressPolicy(
    request: OrganizationEgressPolicyRequest,
  ): Promise<ResourceResult> {
    return this.call<ResourceResult>(
      AGENT_MANAGER_TOOLS.setOrganizationEgressPolicy,
      request,
    );
  }

  /**
   * The dry run of an update: the values and manifests agent-manager would
   * write for `update` — with `refreshSkills`, every git skill re-pinned to its
   * default-branch head — and every violation. Nothing is written. `commit`
   * answers as `commitUpdateAgent` would: an agent applied from git is
   * validated rather than refused with `gitops_owned`.
   */
  async validateUpdate(
    update: AgentUpdate,
    mode: WriteMode = 'apply',
  ): Promise<ValidateAgentResult> {
    // The read's version goes along only where validate_agent takes it: before
    // etag, agent-manager's strict preview schema refuses expectedGeneration,
    // which its writes take. The write itself always carries it.
    const precondition = preconditionOf(update);
    const takes = precondition ? await this.previewTakes() : new Set<string>();
    const args =
      precondition && !Object.keys(precondition).every(key => takes.has(key))
        ? withoutPrecondition(update)
        : update;
    const result = await this.call<ValidateAgentResult>(
      AGENT_MANAGER_TOOLS.validateAgent,
      {
        ...(await this.placed(args)),
        update: true,
        ...(mode === 'commit' ? { mode } : {}),
      },
    );
    // agent-manager answers a stale version in the preview as a violation;
    // the pages handle it as the conflict a write meets.
    const stale = result.errors?.find(error =>
      isStaleWriteConflict({ code: 'conflict', message: error }),
    );
    if (result.valid === false && stale) {
      throw new AgentManagerError('conflict', stale);
    }
    return result;
  }

  private previewPreconditions?: Promise<ReadonlySet<string>>;

  /**
   * The preconditions validate_agent declares (`etag`, `expectedGeneration`).
   * Read once per client; a failed read declares none and is asked again.
   */
  private previewTakes(): Promise<ReadonlySet<string>> {
    if (typeof this.musterApi.describeTool !== 'function') {
      return Promise.resolve(new Set());
    }
    this.previewPreconditions ??= Promise.resolve()
      .then(() =>
        this.musterApi.describeTool(
          agentManagerToolName(AGENT_MANAGER_TOOLS.validateAgent),
          this.installation,
        ),
      )
      .then(
        detail => {
          const properties = detail?.inputSchema?.properties ?? {};
          return new Set(
            ['etag', 'expectedGeneration'].filter(key =>
              Object.hasOwn(properties, key),
            ),
          );
        },
        () => {
          this.previewPreconditions = undefined;
          return new Set<string>();
        },
      );
    return this.previewPreconditions;
  }

  /**
   * The writes of one update, in order: `update_agent` with everything on an
   * older agent-manager; on one with tool approval, `update_agent` with what
   * the agent is, then `update_agent_access` with what it can reach, each
   * only when it carries a field.
   */
  private async updateWrites(
    update: AgentUpdate,
  ): Promise<{ tool: AgentManagerTool; args: AgentUpdate }[]> {
    if (!(await this.takesSplitUpdates())) {
      return [{ tool: AGENT_MANAGER_TOOLS.updateAgent, args: update }];
    }
    const { describe, access } = splitAgentUpdate(update);
    // The precondition goes with the first write; each next one carries the
    // one the write before it left (`chainPrecondition`).
    const precondition = preconditionOf(update);
    const first = describe ?? access;
    if (precondition && first) {
      Object.assign(first, precondition);
    }
    const writes: { tool: AgentManagerTool; args: AgentUpdate }[] = [];
    if (describe) {
      writes.push({ tool: AGENT_MANAGER_TOOLS.updateAgent, args: describe });
    }
    if (access) {
      writes.push({
        tool: AGENT_MANAGER_TOOLS.updateAgentAccess,
        args: access,
      });
    }
    // Nothing to change still answers the agent as it is.
    return writes.length > 0
      ? writes
      : [{ tool: AGENT_MANAGER_TOOLS.updateAgent, args: update }];
  }

  /**
   * Merges `update` into the release's values and writes it, as the person:
   * one write, or two on an agent-manager with tool approval. When the
   * second is refused after the first landed, the refusal says so.
   */
  async updateAgent(update: AgentUpdate): Promise<UpdateAgentResult> {
    const writes = await this.updateWrites(update);
    let merged: UpdateAgentResult | undefined;
    for (const write of writes) {
      let result: UpdateAgentResult;
      try {
        const args = merged
          ? chainPrecondition(write.args, merged, update)
          : write.args;
        result = {
          ...(await this.call<UpdateAgentResult>(
            write.tool,
            await this.placed(args),
          )),
          conditioned: preconditionOf(args) !== undefined,
        };
      } catch (error) {
        throw merged ? partialWriteError(error, write.tool) : error;
      }
      merged = merged
        ? {
            ...result,
            before: merged.before,
            changed: [...new Set([...merged.changed, ...result.changed])],
            dropped: [...(merged.dropped ?? []), ...(result.dropped ?? [])],
            warnings: [...(merged.warnings ?? []), ...(result.warnings ?? [])],
            ...((merged.sessionsUpdated === false ||
              result.sessionsUpdated === false) && { sessionsUpdated: false }),
          }
        : result;
    }
    return merged!;
  }

  /**
   * Lands the update as a pull request in the owning GitOps repository instead
   * (`mode: commit`, giantswarm/agent-manager#24). Offered only when `get_info`
   * reports the `commit` capability. On an agent-manager with tool approval a
   * change to what the agent is and to what it can reach are a pull request
   * each: the earlier one is in `earlier`.
   */
  async commitUpdateAgent(update: AgentUpdate): Promise<CommitAgentResult> {
    const writes = await this.updateWrites(update);
    // A pull request leaves the release as it was, so every proposal is
    // composed from the same read and carries its precondition.
    const precondition = preconditionOf(update);
    const results: CommitAgentResult[] = [];
    for (const write of writes) {
      try {
        results.push(
          await this.call<CommitAgentResult>(write.tool, {
            ...(await this.placed({ ...write.args, ...precondition })),
            mode: 'commit',
          }),
        );
      } catch (error) {
        // The pull requests opened before stay open: handed back with any
        // failure, never said to be saved.
        throw proposalFailure(error, write.tool, results);
      }
    }
    const last = results[results.length - 1];
    return results.length > 1
      ? { ...last, earlier: results.slice(0, -1) }
      : last;
  }

  /**
   * `set_agent_approval`: the settings on entries of the agent's tool list
   * and its default — the only write that lets the agent skip a connector's
   * `Ask` (agent-manager checks the person is that connector's admin and
   * records the grant). Live only for a grant: a release in git carries none.
   */
  async setAgentApproval(
    namespace: string,
    name: string,
    change: AgentApprovalChange,
    mode: WriteMode = 'apply',
  ): Promise<SetAgentApprovalResult & CommitAgentResult> {
    return this.call<SetAgentApprovalResult & CommitAgentResult>(
      AGENT_MANAGER_TOOLS.setAgentApproval,
      {
        ...(await this.placed({ namespace, name })),
        ...change,
        ...(mode === 'commit' ? { mode } : {}),
      },
    );
  }

  /**
   * `list_approval_grants`: the agents of a namespace that may skip a
   * connector's `Ask`, and who let them. Read as the person.
   */
  async listApprovalGrants(options: {
    namespace?: string;
    server?: string;
  }): Promise<AgentApprovalGrant[]> {
    const result = await this.call<{ grants?: AgentApprovalGrant[] }>(
      AGENT_MANAGER_TOOLS.listApprovalGrants,
      {
        ...(options.namespace && (await this.agentPlace(options.namespace))),
        ...(options.server && { server: options.server }),
      },
    );
    return result.grants ?? [];
  }

  /**
   * The dry run of `commitUpdateAgent`: the merged values and the pull request
   * it would open, nothing opened. Unlike `validateUpdate` it reads the
   * repository's base branch as the person, so it refuses up front what the
   * commit would, such as a release whose file is not in agent-manager's
   * directory.
   */
  async dryRunCommitUpdateAgent(
    update: AgentUpdate,
  ): Promise<UpdateAgentCommitDryRun> {
    // On an agent-manager with tool approval, the write that carries what the
    // agent can reach (skills, Harness) is the one that would be refused.
    const writes = await this.updateWrites(update);
    const write = writes[writes.length - 1];
    return this.call<UpdateAgentCommitDryRun>(write.tool, {
      ...(await this.placed(write.args)),
      mode: 'commit',
      dryRun: true,
    });
  }

  /**
   * Deletes the agent's HelmRelease (helm-controller uninstalls the Agent
   * and the agent's RemoteMCPServer with it) and the shared OCIRepository only
   * when nothing else references it. Never with `force`: a GitOps-owned or
   * suspended release is agent-manager's refusal to show, not ours to override.
   */
  async deleteAgent(
    namespace: string,
    name: string,
  ): Promise<DeleteAgentResult> {
    return this.call<DeleteAgentResult>(
      AGENT_MANAGER_TOOLS.deleteAgent,
      await this.placed({ namespace, name }),
    );
  }

  /**
   * Removes the agent's files from the owning GitOps repository as a pull
   * request instead (`mode: commit`, giantswarm/agent-manager#24). Offered only
   * when `get_info` reports the `commit` capability.
   */
  async commitDeleteAgent(
    namespace: string,
    name: string,
  ): Promise<CommitAgentResult> {
    return this.call<CommitAgentResult>(AGENT_MANAGER_TOOLS.deleteAgent, {
      ...(await this.placed({ namespace, name })),
      mode: 'commit',
    });
  }

  /**
   * Starts a session with an agent, as the person: one `start_session`, the
   * only way a session starts, so every surface passes the same checks (a
   * workspace grant's among them). Without `message` it only creates the
   * session. `requestId` makes a retry answer the session the first attempt
   * created.
   */
  async startSession(
    request: StartSessionRequest,
    /**
     * Where the caller already found the agent ({@link findPlace}), so the
     * session starts where the caller checked it (the notice before a public
     * agent's first session); read here otherwise.
     */
    place?: AgentPlace,
  ): Promise<StartSessionResult & { sessionId: string }> {
    const result = await this.call<StartSessionResult>(
      AGENT_MANAGER_TOOLS.startSession,
      {
        ...(place ?? (await this.agentPlace(request.namespace))),
        name: request.name,
        ...(request.message ? { message: request.message } : {}),
        requestId: request.requestId,
        ...(request.sessionName ? { sessionName: request.sessionName } : {}),
        // Without a grant the session starts without a workspace, said
        // explicitly: a call naming neither starts in the agent's default.
        ...(request.workspaceGrant
          ? { workspaceGrant: request.workspaceGrant }
          : { noWorkspace: true }),
        ...toolchainArgs(request.toolchains),
      },
    );
    // The id is where the person is taken next: an answer without one has
    // nowhere to go, so it fails rather than resolving into a broken link.
    const sessionId = result?.session?.id;
    if (typeof sessionId !== 'string' || !sessionId) {
      throw new Error(
        "agent-manager's start_session answered without a session id.",
      );
    }
    return { ...result, sessionId };
  }

  /**
   * `list_agents` with `public: true` and no `organization`: the agents of
   * every public namespace the person may list, each with its organization,
   * and the public namespaces that hold an agent or an MCP server. An
   * agent-manager without public namespaces names none: it answers without
   * `public: true` (`publicListingOf`), or refuses the argument or the
   * listing (`invalid_request`, `unsupported`).
   */
  async listPublicAgents(): Promise<PublicAgentListing> {
    let answer: unknown;
    try {
      answer = await this.call<unknown>(AGENT_MANAGER_TOOLS.listAgents, {
        public: true,
      });
    } catch (error) {
      if (
        error instanceof AgentManagerError &&
        (error.code === 'invalid_request' || error.code === 'unsupported')
      ) {
        return NO_PUBLIC_LISTING;
      }
      throw error;
    }
    return publicListingOf(answer);
  }

  /**
   * The organizations the person can access, each with what they may do
   * with it, asked with their own token.
   */
  async listOrganizations(): Promise<OrganizationListing> {
    const result = await this.call<Partial<OrganizationListing>>(
      AGENT_MANAGER_TOOLS.listOrganizations,
      {},
    );
    return {
      ...result,
      organizations: (result.organizations ?? []).map(organization => ({
        ...organization,
        permissions: organizationPermissionsOf(organization.permissions),
      })),
    };
  }

  /**
   * One organization, by its name, and what a delete would erase.
   * agent-manager answers the organization's fields and `erases` side by
   * side.
   */
  async getOrganization(name: string): Promise<OrganizationDetails> {
    const { erases, ...organization } = await this.call<
      OrganizationSummary & { erases?: OrganizationErasure }
    >(AGENT_MANAGER_TOOLS.getOrganization, { name });
    return {
      organization,
      ...(erases ? { erases: erasureOf(erases) } : {}),
    };
  }

  /**
   * Creates an organization as the person: one `Organization` with the
   * Agent Platform on and its admins in `spec.admins`. agent-manager writes
   * no RoleBinding and does not wait for the operator.
   */
  createOrganization(
    request: OrganizationCreateRequest,
  ): Promise<OrganizationCreateResult> {
    return this.call<OrganizationCreateResult>(
      AGENT_MANAGER_TOOLS.createOrganization,
      {
        name: request.name,
        ...(request.displayName ? { displayName: request.displayName } : {}),
        ...(request.adminGroups?.length
          ? { adminGroups: request.adminGroups }
          : {}),
        ...(request.adminUsers?.length
          ? { adminUsers: request.adminUsers }
          : {}),
        ...modeArgument(request.mode),
      },
    );
  }

  /**
   * Changes an organization's admins as the person: each kind given
   * replaces that kind of `spec.admins`, `[]` removes them, and a kind left
   * out stays.
   */
  updateOrganizationAdmins(
    request: OrganizationAdminsUpdate,
  ): Promise<OrganizationUpdateResult> {
    return this.call<OrganizationUpdateResult>(
      AGENT_MANAGER_TOOLS.updateOrganization,
      {
        name: request.name,
        ...(request.adminGroups ? { adminGroups: request.adminGroups } : {}),
        ...(request.adminUsers ? { adminUsers: request.adminUsers } : {}),
        ...(request.mode ? { mode: request.mode } : {}),
      },
    );
  }

  /**
   * Deletes an organization as the person. Without `confirm` it opens the
   * pull request that removes it from git (`mode: commit`); with `confirm`
   * (its name, as typed) it erases it.
   */
  deleteOrganization(request: {
    name: string;
    confirm?: string;
    mode?: 'commit';
  }): Promise<OrganizationDeleteResult> {
    return this.call<OrganizationDeleteResult>(
      AGENT_MANAGER_TOOLS.deleteOrganization,
      {
        name: request.name,
        ...(request.confirm ? { confirm: request.confirm } : {}),
        ...(request.mode ? { mode: request.mode } : {}),
      },
    );
  }

  /**
   * An organization's members, by the organization's name: groups first,
   * each with its role.
   */
  async listOrganizationMembers(
    organization: string,
  ): Promise<OrganizationMembers> {
    const result = await this.call<Partial<OrganizationMembers>>(
      AGENT_MANAGER_TOOLS.listOrganizationMembers,
      { organization },
    );
    return {
      organization: result.organization ?? organization,
      members: result.members ?? [],
    };
  }

  /**
   * Binds a group (offered first) or a person to a role in an organization,
   * by its name, as the person.
   */
  addOrganizationMember(request: MemberRequest): Promise<MemberResult> {
    return this.call<MemberResult>(AGENT_MANAGER_TOOLS.addOrganizationMember, {
      ...request,
    });
  }

  /**
   * Unbinds a group or a person from the editor or user role, as the
   * person. An admin stays one: the admins are the `Organization`'s
   * `spec.admins`, and agent-manager's `note` says so.
   */
  removeOrganizationMember(request: MemberRequest): Promise<MemberResult> {
    return this.call<MemberResult>(
      AGENT_MANAGER_TOOLS.removeOrganizationMember,
      { ...request },
    );
  }

  /** An organization's connectors (RemoteMCPServers), by its name. */
  async listOrganizationConnectors(
    organization: string,
  ): Promise<OrganizationConnector[]> {
    const result = await this.call<{ connectors?: OrganizationConnector[] }>(
      AGENT_MANAGER_TOOLS.listOrganizationConnectors,
      { organization },
    );
    return result.connectors ?? [];
  }

  /**
   * Creates or changes an organization's model. Never takes a key: a
   * missing one is entered on credential-api's page before the call answers.
   * Callers check the installation's tool first (`useEnsureModelOperations`).
   */
  async setOrganizationModel(
    request: OrganizationModelRequest,
  ): Promise<ResourceResult> {
    const endpointProblem = modelEndpointProblem(request.endpoint ?? '');
    if (endpointProblem) throw new Error(endpointProblem);
    const { namespace, organization, public: isPublic, ...rest } = request;
    return this.call<ResourceResult>(AGENT_MANAGER_TOOLS.setOrganizationModel, {
      ...(await this.modelPlace(namespace, organization, isPublic)),
      ...rest,
    });
  }

  /**
   * Deletes a model as the caller. With `dryRun`, agent-manager checks the
   * deletion as the caller and writes nothing: its answer is whether the
   * caller may delete the model.
   */
  async deleteModel(
    namespace: string,
    name: string,
    options: {
      dryRun?: boolean;
      mode?: 'commit';
      /** The organization of `namespace`, by its name, when known. */
      organization?: string;
      /** `namespace` is that organization's public namespace. */
      public?: boolean;
    } = {},
  ): Promise<ResourceResult> {
    return this.call<ResourceResult>(
      AGENT_MANAGER_TOOLS.deleteOrganizationObject,
      {
        ...(await this.modelPlace(
          namespace,
          options.organization,
          options.public,
        )),
        name,
        kind: 'model',
        ...(options.dryRun ? { dryRun: true } : {}),
        ...(options.mode ? { mode: options.mode } : {}),
      },
    );
  }

  /**
   * Asks for a new value of one key of an organization's credential Secret
   * (`replace_organization_credential`), entered on credential-api's page
   * before the call answers. Writes the Secret only, for every object that
   * reads it.
   */
  async replaceOrganizationCredential(
    request: OrganizationCredentialReplacement,
  ): Promise<ResourceResult> {
    const { namespace, organization, public: isPublic, ...rest } = request;
    return this.call<ResourceResult>(
      AGENT_MANAGER_TOOLS.replaceOrganizationCredential,
      {
        ...(await this.modelPlace(namespace, organization, isPublic)),
        ...rest,
      },
    );
  }

  /**
   * The agents of one of an organization's namespaces, by the organization's
   * name: `list_agents` with `organization`, and `public: true` for its
   * public namespace. agent-manager lists each Agent with its release, and a
   * release that has not rendered its Agent yet, so a moved or created agent
   * shows where it is at once.
   */
  async listOrganizationAgents(
    organization: string,
    isPublic: boolean,
  ): Promise<OrganizationAgent[]> {
    const result = await this.call<{ agents?: OrganizationAgent[] }>(
      AGENT_MANAGER_TOOLS.listAgents,
      { organization, ...(isPublic ? { public: true } : {}) },
    );
    return result.agents ?? [];
  }

  /**
   * `move_agent`: moves an organization's agent from its organization
   * namespace to its public namespace (`to: public`) or back, as the person.
   * With `dryRun` agent-manager checks the move and answers what it ends,
   * writing nothing. It takes `to`, not `public`: a move acts in both
   * namespaces.
   */
  moveAgent(request: AgentMoveRequest): Promise<AgentMoveResult> {
    return this.call<AgentMoveResult>(AGENT_MANAGER_TOOLS.moveAgent, {
      organization: request.organization,
      name: request.name,
      to: request.to,
      ...(request.mode ? { mode: request.mode } : {}),
      ...(request.dryRun ? { dryRun: true } : {}),
    });
  }
}
