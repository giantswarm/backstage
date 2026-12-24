import type { MusterApi } from '@giantswarm/backstage-plugin-muster-react';
import {
  MusterInputNotAcceptedError,
  MusterInputRequiredError,
  portalSessionError,
  PortalSessionEndedError,
} from '@giantswarm/backstage-plugin-muster-react';

import {
  loadedModelOf,
  modelManagerFitResultSchema,
  modelManagerLoadAnswerSchema,
  type ModelManagerFitResult,
  type ModelManagerLoadAnswer,
  type ModelManagerPlacement,
} from '../lib/modelManager';
import {
  addBackendArgs,
  legacyAddBackendArgs,
  classifyModelManagerToolError,
  isHostBackendKind,
  MODEL_MANAGER_LEGACY_TOOLS,
  MODEL_MANAGER_TOOLS,
  ModelManagerNotConnectedError,
  ModelManagerToolError,
  modelManagerToolName,
  writeArgs,
  type AddBackendInput,
  type AddBackendResult,
  type BackendKind,
  type BackendWriteOptions,
  type ModelManagerTool,
  type RemoveBackendResult,
} from '../lib/modelManagerBackends';
import { credentialPagePurpose, isToolNotFound } from '../lib/musterTools';
import type { ModelSettingsArguments } from '../lib/modelSettings';
import { type CommitResult, KeyNotSavedError } from '../lib/resourceResults';

/**
 * One model-manager tool call on one installation, as the signed-in person.
 *
 * The seam is the muster plugin's own client — the same one agent-manager's
 * and cluster-manager's tools go through: `musterApi.callTool()` sends the
 * person's token for the installation's muster, and muster runs the tool with
 * the person's own grant for model-manager, so what a write lands is written
 * as the person, under the person's RBAC. muster's proxy hands the tool's
 * JSON text back parsed; a tool that answered a bare string is parsed here.
 * What the call threw is classified: muster's "not connected" answers become
 * `ModelManagerNotConnectedError`, model-manager's refusals keep their status
 * word as `ModelManagerToolError` (see `classifyModelManagerToolError`).
 */
export async function callModelManagerTool<T>(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools'>,
  installation: string,
  tool: string,
  args: Record<string, unknown> = {},
  legacyArgs = args,
  options?: Parameters<MusterApi['callTool']>[3],
): Promise<T> {
  let result: unknown;
  const name = modelManagerToolName(tool);
  try {
    try {
      result = await (options
        ? musterApi.callTool(name, args, installation, options)
        : musterApi.callTool(name, args, installation));
    } catch (error) {
      const legacy = MODEL_MANAGER_LEGACY_TOOLS[tool as ModelManagerTool];
      // Only a missing registration can establish that a write did not run.
      if (
        !legacy ||
        !(error instanceof Error) ||
        error.message !== `tool not found: ${name}`
      ) {
        throw error;
      }
      const legacyName = modelManagerToolName(legacy);
      const { tools } = await musterApi.listTools(installation);
      if (!tools?.some(entry => entry.name === legacyName)) {
        throw error;
      }
      result = await musterApi.callTool(legacyName, legacyArgs, installation);
    }
  } catch (error) {
    // The portal refusing the session token is said as that, never in its
    // words: nothing reached muster (`lib/portalSession.ts`).
    const ended = portalSessionError(error);
    throw ended instanceof PortalSessionEndedError
      ? ended
      : classifyModelManagerToolError(error);
  }
  if (typeof result === 'string') {
    try {
      return JSON.parse(result) as T;
    } catch {
      throw new Error(
        `model-manager's ${tool} answered text, not JSON: ${result}`,
      );
    }
  }
  return result as T;
}

/** A write of a model agents call, by its model-manager tool. */
export type AgentModelWriteTool =
  | typeof MODEL_MANAGER_TOOLS.createModel
  | typeof MODEL_MANAGER_TOOLS.updateModel
  | typeof MODEL_MANAGER_TOOLS.setDefaultModel
  | typeof MODEL_MANAGER_TOOLS.deleteAgentModel
  | typeof MODEL_MANAGER_TOOLS.replaceModelKey;

/**
 * Whether the installation's model-manager takes this write of a model in
 * `namespace`: `tool` with the arguments `inputs` names. The caller goes
 * through agent-manager otherwise. Up to 2.1, model-manager's `delete_model`
 * deletes downloaded weights, so the tool's schema decides, never its name.
 * Throws when model-manager resolves `place` to another namespace: the write
 * would land there. muster answers "tool not found" to a person who has not
 * signed in to model-manager too: with `opensPages` they are asked to sign in
 * and the check goes on, and without a sign-in it throws
 * `ModelManagerNotConnectedError`.
 */
export async function canWriteThroughModelManager(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools' | 'describeTool'>,
  installation: string,
  {
    tool,
    inputs = [],
    namespace,
    place,
    name,
    opensPages = false,
  }: {
    tool: AgentModelWriteTool;
    /** The arguments the write sends beyond the model's name and place. */
    inputs?: readonly string[];
    namespace: string;
    /** The model's organization, as the model tools take it. */
    place: { organization?: string; public?: true };
    /** The stored model the write is for; none for a create. */
    name?: string;
    /** The person started the write with a click, so it may open a sign-in. */
    opensPages?: boolean;
  },
): Promise<boolean> {
  const describe = () =>
    musterApi
      .describeTool(modelManagerToolName(tool), installation)
      .catch(error => {
        if (isToolNotFound(error)) return undefined;
        const ended = portalSessionError(error);
        throw ended instanceof PortalSessionEndedError
          ? ended
          : classifyModelManagerToolError(error);
      });
  let detail = await describe();
  if (!detail) {
    await ensureSignedInToModelManager(musterApi, installation, opensPages);
    if (opensPages) {
      detail = await describe();
    }
  }
  const fields = detail?.inputSchema?.properties;
  if (!fields?.name || !fields.organization || fields.backend) {
    return false;
  }
  if ([...inputs, ...Object.keys(place)].some(input => !fields[input])) {
    return false;
  }
  const resolved = await callModelManagerTool<{ namespace: string }>(
    musterApi,
    installation,
    // A person may hold rights on one named model only, which no list allows.
    name === undefined
      ? MODEL_MANAGER_TOOLS.listAgentModels
      : MODEL_MANAGER_TOOLS.getAgentModel,
    name === undefined ? place : { name, ...place },
  ).catch(error => {
    // model-manager with agent wiring off lists the tools and refuses them.
    if (
      error instanceof ModelManagerToolError &&
      error.code === 'unsupported'
    ) {
      return undefined;
    }
    throw error;
  });
  if (!resolved) {
    return false;
  }
  if (resolved.namespace !== namespace) {
    throw new ModelManagerToolError(
      `Model Manager resolved the namespace ${resolved.namespace} instead of ${namespace}. Nothing was changed.`,
    );
  }
  return true;
}

/**
 * Throws `ModelManagerNotConnectedError` for a person who has not signed in to
 * model-manager: only a call of one of its tools says so, whether or not the
 * installation's version has that tool. With `opensPages` muster asks them to
 * sign in first, and answers once they did.
 */
async function ensureSignedInToModelManager(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools'>,
  installation: string,
  opensPages: boolean,
): Promise<void> {
  try {
    await callModelManagerTool(
      musterApi,
      installation,
      MODEL_MANAGER_TOOLS.listAgentModels,
      {},
      {},
      opensPages ? { urlElicitation: true } : undefined,
    );
  } catch (error) {
    if (
      error instanceof ModelManagerNotConnectedError ||
      error instanceof PortalSessionEndedError
    ) {
      throw error;
    }
  }
}

/**
 * Whether the person may delete the model, by model-manager's `get_model`;
 * undefined when it could not tell.
 */
export async function mayDeleteAgentModel(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools'>,
  installation: string,
  target: Pick<ModelWriteTarget, 'name' | 'organization' | 'public'>,
): Promise<boolean | undefined> {
  const { permissions } = await callModelManagerTool<{
    permissions?: { deleteModelConfig?: boolean };
  }>(musterApi, installation, MODEL_MANAGER_TOOLS.getAgentModel, target);
  return permissions?.deleteModelConfig;
}

/** model-manager's refusal of a call whose key page the person cancelled. */
const KEY_ENTRY_CANCELLED = /^conflict: .*key entry was cancelled/;

/** Which model a write is for, and how it is written. */
type ModelWriteTarget = {
  name: string;
  organization?: string;
  public?: boolean;
  mode?: 'apply' | 'commit';
};

/** The fields `create_model` and `update_model` share. */
export type ModelFields = ModelSettingsArguments & {
  model?: string;
  displayName?: string;
  /** An installation's model only: its custom endpoint. */
  baseUrl?: string;
  /** A Vertex AI model only: its Google location. */
  location?: string;
};

/** What `create_model` and `update_model` answer. */
export type ModelWriteAnswer = {
  model?: { name: string; default?: boolean };
  commit?: CommitResult;
};

/**
 * `create_model`. With `requestId` the person enters the key on
 * credential-api's page, and the call answers once it is saved there.
 */
export function createModel(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools'>,
  installation: string,
  args: ModelWriteTarget &
    ModelFields & { provider: string; model: string; projectID?: string } & (
      | { requestId: string }
      | { credential: { name: string; key: string } }
      | { noCredential: true }
    ),
): Promise<ModelWriteAnswer> {
  return callWithKeyPage(
    musterApi,
    installation,
    MODEL_MANAGER_TOOLS.createModel,
    args,
  );
}

/** The pages a model write may ask the person to open. */
const modelWriteElicitationOptions = {
  urlElicitation: true,
  pagePurpose: credentialPagePurpose,
};

/**
 * `update_model`: an omitted field keeps the stored value. In mode commit
 * model-manager may first ask the person to connect GitHub, on its own page.
 */
export function updateModel(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools'>,
  installation: string,
  args: ModelWriteTarget & ModelFields,
): Promise<ModelWriteAnswer> {
  return callModelManagerTool(
    musterApi,
    installation,
    MODEL_MANAGER_TOOLS.updateModel,
    args,
    args,
    modelWriteElicitationOptions,
  );
}

/** `set_default_model`: may first ask to connect GitHub, as `update_model`. */
export function setDefaultModel(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools'>,
  installation: string,
  args: ModelWriteTarget,
): Promise<{ commit?: CommitResult }> {
  return callModelManagerTool(
    musterApi,
    installation,
    MODEL_MANAGER_TOOLS.setDefaultModel,
    args,
    args,
    modelWriteElicitationOptions,
  );
}

/**
 * `delete_model`: may first ask to connect GitHub, as `update_model`. A dry
 * run runs without the person asking for it, so it opens no page.
 */
export function deleteAgentModel(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools'>,
  installation: string,
  args: ModelWriteTarget & { dryRun?: boolean },
): Promise<{ deleted?: boolean; commit?: CommitResult }> {
  return callModelManagerTool(
    musterApi,
    installation,
    MODEL_MANAGER_TOOLS.deleteAgentModel,
    args,
    args,
    args.dryRun ? undefined : modelWriteElicitationOptions,
  );
}

/**
 * Whether model-manager's refusal is about the person's GitHub connection,
 * which the call itself offers to make when it may open a page.
 */
export function needsGitHubConnection(error: unknown): boolean {
  return (
    error instanceof ModelManagerToolError &&
    (error.code === 'auth_required' ||
      error.cause instanceof MusterInputRequiredError)
  );
}

/**
 * `replace_model_key`: a new key for one model, entered on credential-api's
 * page. The call answers once the key is saved there. model-manager writes a
 * new Secret and points the model at it, so another model that reads the
 * former Secret keeps its key. `baseUrl` moves the model to that address in
 * the same write: model-manager never sends a stored key to a new address.
 */
export function replaceModelKey(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools'>,
  installation: string,
  args: ModelWriteTarget & {
    /** One replacement: the same ID answers with the same key page. */
    requestId: string;
    baseUrl?: string;
  },
): Promise<{ commit?: CommitResult }> {
  return callWithKeyPage(
    musterApi,
    installation,
    MODEL_MANAGER_TOOLS.replaceModelKey,
    args,
  );
}

/** Calls a write that may ask the person for a key on credential-api's page. */
async function callWithKeyPage<T>(
  musterApi: Pick<MusterApi, 'callTool' | 'listTools'>,
  installation: string,
  tool: AgentModelWriteTool,
  args: Record<string, unknown>,
): Promise<T> {
  try {
    return await callModelManagerTool<T>(
      musterApi,
      installation,
      tool,
      args,
      args,
      modelWriteElicitationOptions,
    );
  } catch (error) {
    // A write that asks for no key can still ask to connect GitHub.
    if (args.requestId === undefined) throw error;
    const cause = error instanceof Error ? error.cause : undefined;
    if (
      cause instanceof MusterInputNotAcceptedError ||
      (error instanceof ModelManagerToolError &&
        KEY_ENTRY_CANCELLED.test(error.message))
    ) {
      throw new KeyNotSavedError({ cause: error, cancelled: true });
    }
    if (cause instanceof MusterInputRequiredError) {
      throw new KeyNotSavedError({ cause: error });
    }
    throw error;
  }
}

/** What `check_fit` and `load_model` judge or start: a preset by name or a model reference, on one backend. */
export type ServeRequest = {
  /** The preset name on kserve (`qwen3-4b-instruct`), the model reference on a host backend. */
  model: string;
  backend?: string;
  /** kserve: `split` across the nodes of a fast link, or `copies` (the default). */
  placement?: ModelManagerPlacement;
  /** kserve: placement `split`, the nodes to split across (default the recommended fast link's); placement `copies`, one copy on each. */
  nodes?: string[];
  /** kserve, one copy: the node to pin it to; default any node that fits. */
  node?: string;
};

/**
 * model-manager's backend-registration and serving tools on one installation,
 * called as the signed-in person ({@link callModelManagerTool}): the writes
 * of the backend registry and the two calls Serve model makes. The
 * inventory reads and the per-model operations of the Models pages take the
 * same hop through `ModelManagerApiClient`.
 */
export class ModelManagerToolsClient {
  constructor(
    private readonly musterApi: MusterApi,
    readonly installation: string,
  ) {}

  private call<T>(
    tool: string,
    args: Record<string, unknown>,
    legacyArgs?: Record<string, unknown>,
  ): Promise<T> {
    return callModelManagerTool<T>(
      this.musterApi,
      this.installation,
      tool,
      args,
      legacyArgs,
    );
  }

  /**
   * `add_backend`: with `dryRun`, the rendered backend document and the
   * ConfigMap it would become, nothing written; otherwise the write as the
   * person (`mode: apply`, or `commit` once model-manager offers it).
   */
  addBackend(
    input: AddBackendInput,
    options: BackendWriteOptions = {},
  ): Promise<AddBackendResult> {
    const legacy = legacyAddBackendArgs(input, options);
    if (isHostBackendKind(input.kind) && input.credentialsSecret?.trim()) {
      return Promise.reject(
        new ModelManagerToolError(
          'invalid_request: credentialsSecret is supported only for KServe backends',
          'invalid_request',
        ),
      );
    }
    return this.call<AddBackendResult>(
      MODEL_MANAGER_TOOLS.addBackend,
      addBackendArgs(input, options),
      legacy,
    );
  }

  /**
   * `check_fit`: whether the preset fits the backend — on a GPU pool judged
   * against the pool's instance shapes (`instanceType` names the node the
   * load would launch) — with the cache verdict (`cached`, `cacheSource`).
   * `fits: false` is an answer with a `reason`, not an error.
   */
  async checkFit(request: ServeRequest): Promise<ModelManagerFitResult> {
    const answer = await this.call<unknown>(MODEL_MANAGER_TOOLS.checkFit, {
      ...request,
    });
    return modelManagerFitResultSchema.parse(answer);
  }

  /**
   * `load_model`: starts serving as the person. On kserve the answer names
   * the object model-manager composed (`running.kind`, `running.resource`),
   * echoes the fit it was judged by and carries the initial timeline.
   */
  async loadModel(request: ServeRequest): Promise<ModelManagerLoadAnswer> {
    const answer = await this.call<unknown>(MODEL_MANAGER_TOOLS.loadModel, {
      ...request,
    });
    return modelManagerLoadAnswerSchema.parse(loadedModelOf(answer));
  }

  /**
   * `remove_backend`: with `dryRun`, the ConfigMap and the ModelConfigs that
   * would go; otherwise the unwire and the delete as the person.
   */
  removeBackend(
    kind: BackendKind,
    options: BackendWriteOptions = {},
  ): Promise<RemoveBackendResult> {
    return this.call<RemoveBackendResult>(MODEL_MANAGER_TOOLS.removeBackend, {
      kind,
      ...writeArgs(options),
    });
  }
}
