/**
 * model-manager's tools, as the portal calls them through muster as the
 * signed-in person.
 *
 * model-manager ships with every installation and starts with no backend.
 * A backend — Ollama, LM Studio, Lemonade or a
 * KServe cluster — is registered at runtime as a **backend document**: a
 * ConfigMap in model-manager's namespace found by label, validated when it is
 * read (`docs/backends.md` of giantswarm/model-manager). The portal writes
 * nothing itself: `add_serving_backend` renders the document (`dryRun`) and writes it
 * (`mode: apply`) as the signed-in person, reached through the installation's
 * muster where the tools appear as `x_model-manager_<tool>`; `remove_serving_backend`
 * unwires the ModelConfigs of the backend and deletes the document. The
 * inventory reads and the per-model operations go the same way
 * (`ModelManagerApiClient`): the portal knows model-manager only as the
 * MCPServer its muster registers, never as a URL.
 */

import {
  looksNotConnected,
  type ModelManagerFailureCode,
  type ModelManagerRefusalCode,
  parseToolErrorCode,
  MODEL_MANAGER_SERVER,
} from '@giantswarm/backstage-plugin-gs-common';
import { musterSignInRequiredOf } from '@giantswarm/backstage-plugin-muster-react';
import { safeWebURL } from '@giantswarm/backstage-plugin-ui-react';

import type { CommitAgentResult } from './agentManager';

/** The MCPServer name muster registers model-manager under. */
export { MODEL_MANAGER_SERVER };

/**
 * The tools this plugin calls, by their model-manager name (`internal/api/mcp.go`
 * of giantswarm/model-manager; every tool answers the JSON its REST route does).
 */
export const MODEL_MANAGER_TOOLS = {
  getBackend: 'get_serving_backend',
  listBackends: 'list_serving_backends',
  listModels: 'list_downloaded_models',
  listAgentModels: 'list_models',
  getAgentModel: 'get_model',
  createModel: 'create_model',
  updateModel: 'update_model',
  setDefaultModel: 'set_default_model',
  deleteAgentModel: 'delete_model',
  replaceModelKey: 'replace_model_key',
  getModel: 'get_downloaded_model',
  listLoadedModels: 'list_served_models',
  pullModel: 'download_model',
  loadModel: 'serve_model',
  unloadModel: 'stop_serving_model',
  deleteModel: 'delete_downloaded_model',
  wireModel: 'wire_model',
  unwireModel: 'unwire_model',
  listJobs: 'list_jobs',
  getJob: 'get_job',
  cancelJob: 'cancel_job',
  listPresets: 'list_serving_presets',
  searchModels: 'search_model_catalog',
  checkFit: 'check_model_fit',
  listNodes: 'list_serving_nodes',
  addBackend: 'add_serving_backend',
  removeBackend: 'remove_serving_backend',
} as const;

export type ModelManagerTool =
  (typeof MODEL_MANAGER_TOOLS)[keyof typeof MODEL_MANAGER_TOOLS];

export const MODEL_MANAGER_LEGACY_TOOLS: Partial<
  Record<ModelManagerTool, string>
> = {
  get_serving_backend: 'get_backend',
  list_serving_backends: 'list_backends',
  list_downloaded_models: 'list_models',
  get_downloaded_model: 'get_model',
  list_served_models: 'list_loaded_models',
  download_model: 'pull_model',
  serve_model: 'load_model',
  stop_serving_model: 'unload_model',
  delete_downloaded_model: 'delete_model',
  list_serving_presets: 'list_presets',
  search_model_catalog: 'search_models',
  check_model_fit: 'check_fit',
  list_serving_nodes: 'list_nodes',
  add_serving_backend: 'add_backend',
  remove_serving_backend: 'remove_backend',
};

/** `x_<server>_<tool>`: how muster exposes an aggregated server's tool. */
export function modelManagerToolName(tool: string): string {
  return `x_${MODEL_MANAGER_SERVER}_${tool}`;
}

/** The drivers a backend document may name (`spec.kind`). */
export const BACKEND_KINDS = [
  'ollama',
  'lmstudio',
  'lemonade',
  'kserve',
] as const;
export type BackendKind = (typeof BACKEND_KINDS)[number];

/** The kinds reached at a host URL; `kserve` is reached at a cluster instead. */
export const HOST_BACKEND_KINDS: readonly BackendKind[] = [
  'ollama',
  'lmstudio',
  'lemonade',
];

export function isHostBackendKind(kind: BackendKind): boolean {
  return HOST_BACKEND_KINDS.includes(kind);
}

export const BACKEND_KIND_LABEL: Record<BackendKind, string> = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  lemonade: 'Lemonade',
  kserve: 'KServe',
};

export function isBackendKind(value: string): value is BackendKind {
  return (BACKEND_KINDS as readonly string[]).includes(value);
}

/** Who wrote a backend: the chart's values, a person, or cluster-manager. */
export type BackendSource = 'static' | 'person' | 'cluster-manager';

/** The source of a backend as a phrase for a group header. */
/**
 * The registered backends that have no group on the Serving page — nothing
 * served yet (a KServe without a pool, an Ollama before its first pull) — so
 * the page can list them all the same.
 * `present` is what the table shows: one (installation, backend) per group.
 */
export function backendsWithoutModels<
  T extends { installation: string; kind: string },
>(
  registered: readonly T[],
  present: readonly { installation: string; backend: string }[],
): T[] {
  return registered.filter(
    backend =>
      !present.some(
        group =>
          group.installation === backend.installation &&
          group.backend === backend.kind,
      ),
  );
}

export function describeBackendSource(source: string | undefined): string {
  switch (source) {
    case 'person':
      return 'Registered from the portal';
    case 'cluster-manager':
      return 'Registered by cluster-manager';
    case 'static':
      return "Configured by the chart's values";
    default:
      return '';
  }
}

/** A write's mode: land the ConfigMap live, or open a pull request. */
export type WriteMode = 'apply' | 'commit';

/** What the dialog sends to `add_serving_backend`; the tool fills every default. */
export type AddBackendInput = {
  kind: BackendKind;
  /** Host kinds: the base URL as model-manager reaches it. */
  endpoint?: string;
  /** Host kinds: the base URL as agent pods reach it (default: `endpoint`). */
  agentEndpoint?: string;
  /** A Secret holding a token — a reference, never the token itself. */
  credentialsSecret?: string;
  credentialsKey?: string;
  /** kserve: the target cluster; `local` is the cluster model-manager runs on. */
  cluster?: string;
  organization?: string;
  apiServer?: string;
  caBundle?: string;
  servingNamespace?: string;
  discoveryNamespace?: string;
  discoveryName?: string;
};

const KSERVE_ONLY_FIELDS = [
  'cluster',
  'organization',
  'apiServer',
  'caBundle',
  'servingNamespace',
  'discoveryNamespace',
  'discoveryName',
] as const;

const HOST_ONLY_FIELDS = ['endpoint', 'agentEndpoint'] as const;

export type BackendWriteOptions = { dryRun?: boolean; mode?: WriteMode };

/**
 * The arguments of an `add_serving_backend` call: the fields the person set, trimmed,
 * empty ones dropped, and the fields the kind does not accept dropped too —
 * model-manager refuses `endpoint` on kserve and `kserve.*` on a host kind, so
 * a value left over from switching the kind in the form never reaches it.
 */
export function legacyAddBackendArgs(
  input: AddBackendInput,
  options: BackendWriteOptions = {},
): Record<string, unknown> {
  return { ...backendStringArgs(input), ...writeArgs(options) };
}

function backendStringArgs(input: AddBackendInput): Record<string, string> {
  const dropped: readonly string[] = isHostBackendKind(input.kind)
    ? KSERVE_ONLY_FIELDS
    : HOST_ONLY_FIELDS;
  const args: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (dropped.includes(key) || typeof value !== 'string') {
      continue;
    }
    const trimmed = value.trim();
    if (trimmed) {
      args[key] = trimmed;
    }
  }
  return args;
}

export function addBackendArgs(
  input: AddBackendInput,
  options: BackendWriteOptions = {},
): Record<string, unknown> {
  const {
    kind,
    endpoint,
    agentEndpoint,
    organization,
    discoveryNamespace,
    discoveryName,
    credentialsSecret,
    credentialsKey,
    cluster,
    apiServer,
    caBundle,
    servingNamespace,
  } = backendStringArgs(input);
  if (isHostBackendKind(input.kind)) {
    return {
      kind,
      host: { endpoint, ...(agentEndpoint && { agentEndpoint }) },
      ...writeArgs(options),
    };
  }
  return {
    kind,
    kserve: {
      ...(cluster && { cluster }),
      ...(organization && { clusterOrganization: organization }),
      ...(apiServer && { apiServer }),
      ...(caBundle && { caBundle }),
      servingNamespace,
      ...((discoveryNamespace || discoveryName) && {
        discovery: { namespace: discoveryNamespace, name: discoveryName },
      }),
      ...(credentialsSecret && {
        huggingFaceTokenSecretRef: {
          name: credentialsSecret,
          key: credentialsKey,
        },
      }),
    },
    ...writeArgs(options),
  };
}

/** `dryRun` only when asked; `mode` on a real write. */
export function writeArgs(
  options: BackendWriteOptions,
): Record<string, unknown> {
  if (options.dryRun) {
    return { dryRun: true };
  }
  return { mode: options.mode ?? 'apply' };
}

/** The ConfigMap a write names: `model-backend-<kind>` in model-manager's namespace. */
export type BackendConfigMapRef = {
  namespace: string;
  name: string;
  labels?: Record<string, string>;
};

/** `add_serving_backend`: the rendered document, and what an apply did. */
export type AddBackendResult = {
  dryRun: boolean;
  /** The backend document (`kind: ModelBackend`), YAML. */
  document: string;
  configMap: BackendConfigMapRef;
  /** An apply: whether the ConfigMap was created (else replaced). */
  created?: boolean;
  /** An apply: whether model-manager's watch delivered it in time. */
  registered?: boolean;
  /** An apply: the backend as `list_serving_backends` reports it. */
  backend?: { backend?: string; endpoint?: string; healthy?: boolean };
} & CommitAgentResult;

/** `remove_serving_backend`: what would go, or went. */
export type RemoveBackendResult = {
  dryRun: boolean;
  configMap: BackendConfigMapRef;
  /** A dry run: the ModelConfigs model-manager wired for the backend. */
  modelConfigs?: string[];
  /** An apply: the ModelConfigs removed. */
  unwired?: string[];
  removed?: boolean;
  deregistered?: boolean;
} & CommitAgentResult;

/** A base URL a host backend is reached at: `http(s)://host[:port][/path]`. */
export function isValidEndpoint(value: string): boolean {
  return safeWebURL(value) !== undefined;
}

/**
 * The error name a refusal carries, by model-manager's status word — the names
 * `@backstage/errors` gives the same HTTP statuses, which is what the plugin's
 * reads and mutations key on: the QueryClientProvider does not retry them, the
 * serving source reads them as "unreachable", `useStopServedModel` falls back
 * to the CR delete on `NotFoundError`, and a `PreconditionFailedError` is the
 * fit check's verdict rather than a fault. A word this table does not know
 * (and an answer without one) keeps the class name.
 */
export const MODEL_MANAGER_ERROR_NAMES: Readonly<
  Record<
    ModelManagerRefusalCode | ModelManagerFailureCode | 'backend_error',
    string
  >
> = {
  not_found: 'NotFoundError',
  forbidden: 'ForbiddenError',
  unsupported: 'ForbiddenError',
  conflict: 'ConflictError',
  already_exists: 'ConflictError',
  does_not_fit: 'PreconditionFailedError',
  backend_error: 'ServiceUnavailableError',
  no_backend: 'ServiceUnavailableError',
  invalid_request: 'InputError',
};

/**
 * A refusal model-manager answered, in its own words. `code` is the status
 * word the tool prefixes (`conflict`, `not_found`, `invalid_request`,
 * `unsupported`, …); the message keeps the whole answer verbatim, and `name`
 * is the error name that word maps to ({@link MODEL_MANAGER_ERROR_NAMES}).
 */
export class ModelManagerToolError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name =
      (code !== undefined
        ? (MODEL_MANAGER_ERROR_NAMES as Readonly<Record<string, string>>)[code]
        : undefined) ?? 'ModelManagerToolError';
  }
}

/**
 * The person's muster session holds no connection to model-manager yet (the
 * frontend counterpart of gs-node's `MusterServerNotConnectedError`).
 */
export class ModelManagerNotConnectedError extends Error {
  readonly name = 'ModelManagerNotConnectedError';

  /**
   * muster asked for the person's sign-in to the server (its 401 with
   * `server_sign_in_required`, kept as the cause), rather than answering
   * "not connected" some other way, which a sign-in may not fix.
   */
  get signInRequired(): boolean {
    return Boolean(musterSignInRequiredOf(this.cause));
  }
}

/**
 * Classifies what a tool call threw: muster's 401 asking for the person's
 * sign-in, whatever its words, and its "not connected" answers become
 * {@link ModelManagerNotConnectedError}; everything else is model-manager's
 * refusal (or the apiserver's answer through it), kept verbatim as
 * {@link ModelManagerToolError}.
 */
export function classifyModelManagerToolError(error: unknown): Error {
  if (
    error instanceof ModelManagerToolError ||
    error instanceof ModelManagerNotConnectedError
  ) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (musterSignInRequiredOf(error) || looksNotConnected(message)) {
    return new ModelManagerNotConnectedError(message, { cause: error });
  }
  return new ModelManagerToolError(message, parseToolErrorCode(message)?.code, {
    cause: error,
  });
}
