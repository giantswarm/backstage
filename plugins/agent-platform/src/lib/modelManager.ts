// Wire shapes of the model-manager REST API (giantswarm/model-manager,
// `api/openapi.yaml`), as the portal reads them through the
// agent-platform-backend pass-through. Backend-agnostic by contract: the same
// documents describe an Ollama-backed lab and a KServe-backed GPU install, and
// `capabilities` says which operations the backend behind an installation
// offers — the UI renders per flag, never per backend name.
//
// Parsing is forgiving on purpose (unknown fields pass through, a missing or
// mistyped optional degrades to `undefined`) so that a field added upstream
// never blanks a row; only the identity fields are required.

import { z } from 'zod';

/** A string that is present and non-empty, else `undefined`. */
const wireString = z
  .unknown()
  .transform(value =>
    typeof value === 'string' && value !== '' ? value : undefined,
  )
  .optional();

/** A finite number, else `undefined`. */
const wireNumber = z
  .unknown()
  .transform(value =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined,
  )
  .optional();

const wireBoolean = (fallback: boolean) =>
  z
    .unknown()
    .transform(value => (typeof value === 'boolean' ? value : fallback))
    .optional()
    .transform(value => value ?? fallback);

/**
 * A boolean that is present, else `undefined` — for flags whose absence means
 * "this backend does not say", which is not the same as false.
 */
const wireOptionalBoolean = z
  .unknown()
  .transform(value => (typeof value === 'boolean' ? value : undefined))
  .optional();

/** The non-empty strings of an array, else `undefined`. */
const wireStringList = z
  .unknown()
  .transform(value =>
    Array.isArray(value)
      ? value.filter(
          (item): item is string => typeof item === 'string' && item !== '',
        )
      : undefined,
  )
  .optional();

/**
 * How a model is placed on kserve (model-manager#190): `split` — one model
 * across the nodes of a fast link, tensor parallel over it — or `copies`,
 * one copy per node.
 */
export type ModelManagerPlacement = 'split' | 'copies';

const wirePlacement = z
  .unknown()
  .transform(value =>
    value === 'split' || value === 'copies'
      ? (value as ModelManagerPlacement)
      : undefined,
  )
  .optional();

/**
 * The capability flags `GET /api/v1/backend` reports. A false flag means the
 * matching operation answers `501 unsupported` on this installation, so the
 * UI must not offer it. Absent flags read as false: a backend that does not
 * mention a capability does not have it.
 */
export const modelManagerCapabilitiesSchema = z.looseObject({
  /** Import a model by reference. */
  pull: wireBoolean(false),
  /** Pull jobs report bytes completed/total. */
  pullProgress: wireBoolean(false),
  delete: wireBoolean(false),
  /** Load into memory / start serving. */
  load: wireBoolean(false),
  /** Evict from memory / stop serving. */
  unload: wireBoolean(false),
  /** Loaded models are listed with their memory use. */
  loadedModels: wireBoolean(false),
  /** Creates kagent ModelConfigs (needs Kubernetes access). */
  wire: wireBoolean(false),
  /** Curated serving presets (KServe). */
  presets: wireBoolean(false),
  /** Node-memory fit check (KServe). */
  fitCheck: wireBoolean(false),
  /** Per-node inventory (KServe). */
  nodeInventory: wireBoolean(false),
  /** Model hub search (KServe). */
  search: wireBoolean(false),
});

export type ModelManagerCapabilities = z.infer<
  typeof modelManagerCapabilitiesSchema
>;

/**
 * How the backend brings a model into memory (`GET /api/v1/backend`
 * `loading`). What the portal's wording for a not-loaded model keys off:
 * `onDemand` makes it "Idle — loads on first request" instead of a fault. A
 * model-manager predating the block reports none, and the portal then assumes
 * nothing.
 */
export const modelManagerLoadingSchema = z.looseObject({
  /** The backend loads a model on the first inference request naming it. */
  onDemand: wireBoolean(false),
  /** The backend evicts idle models on its own. */
  idleEviction: wireBoolean(false),
  /**
   * model-manager's default keep-alive for its own load requests (Ollama).
   * Not the host's `OLLAMA_KEEP_ALIVE`, which is unobservable.
   */
  keepAliveDefault: wireString,
  /** `request` — every request re-arms the timer; `server` — fixed. */
  keepAliveScope: z
    .unknown()
    .transform(value =>
      value === 'request' || value === 'server' ? value : undefined,
    )
    .optional(),
});

export type ModelManagerLoading = z.infer<typeof modelManagerLoadingSchema>;

/** `GET /api/v1/backend`. */
export const modelManagerBackendSchema = z.looseObject({
  /** `ollama`, `kserve` or `lemonade` today; kept open for what comes next. */
  backend: z.string(),
  /**
   * Every backend this model-manager runs, in order — the first is the
   * default backend, the one this descriptor describes when `GET /backend`
   * was asked without a name (model-manager 0.17 on: one process fronts
   * several servers). Absent on an older model-manager, which runs one.
   */
  backends: z
    .unknown()
    .transform(value =>
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : undefined,
    )
    .optional(),
  /** Backend server version, when known. */
  version: wireString,
  /** The backend endpoint as model-manager reaches it. */
  endpoint: wireString,
  /**
   * The backend endpoint as agent pods reach it — the host model-manager
   * writes into the ModelConfigs it wires (Ollama: `--ollama-agent-host`,
   * defaulting to `endpoint`). Absent before model-manager 0.8, and on KServe,
   * where every served model has a predictor URL of its own.
   */
  agentEndpoint: wireString,
  healthy: wireBoolean(false),
  message: wireString,
  /**
   * Who registered the backend (model-manager 0.22 on): `static` — the chart's
   * values, `person` — `add_backend` from the portal or an agent,
   * `cluster-manager` — written with a GPU node pool. Absent before.
   */
  source: wireString,
  capabilities: modelManagerCapabilitiesSchema
    .optional()
    .transform(value => value ?? modelManagerCapabilitiesSchema.parse({})),
  wiring: z
    .looseObject({
      namespace: wireString,
      apiVersion: wireString,
      autoWire: wireBoolean(false),
    })
    .optional(),
  /** Absent on a model-manager that does not report loading semantics. */
  loading: z
    .unknown()
    .transform(value => {
      if (value === null || typeof value !== 'object') {
        return undefined;
      }
      const parsed = modelManagerLoadingSchema.safeParse(value);
      return parsed.success ? parsed.data : undefined;
    })
    .optional(),
});

export type ModelManagerBackend = z.infer<typeof modelManagerBackendSchema>;

/**
 * The kagent ModelConfig of a model as model-manager reports it: the one it
 * created, or — on kserve — one somebody else created for the same predictor
 * (the portal's serve flow), which it recognises but never touches.
 */
export const modelConfigRefSchema = z.looseObject({
  name: z.string(),
  namespace: z.string(),
  apiVersion: wireString,
  provider: wireString,
  model: wireString,
  /** `spec.model` — the name the provider serves the model under (kserve: `spec.model.name` of the LLMInferenceService). */
  providerModel: wireString,
  /** `openAI.baseUrl` or `ollama.host`. */
  endpoint: wireString,
  /**
   * Whether model-manager created it (only those are updated or deleted by
   * it). Absent on a model-manager that predates the field, which only ever
   * reported its own — hence true.
   */
  managed: wireBoolean(true),
  /** Mirrors the kagent `Accepted` condition. */
  ready: wireBoolean(false),
  message: wireString,
  /**
   * The backend the ModelConfig belongs to (the
   * `model-manager.giantswarm.io/backend` label): with the model reference it
   * identifies the ModelConfig — the same reference on two backends is two
   * ModelConfigs. Absent on an older model-manager or a label-less ModelConfig.
   */
  backend: wireString,
});

export type ModelConfigRef = z.infer<typeof modelConfigRefSchema>;

/**
 * One step of a served model's timeline (model-manager 0.24.0, kserve):
 * `scheduling`, `nodeStarting`, `downloadingWeights`, `pullingImage`,
 * `loading`, `routing`, `ready`, in that order. The `downloadingWeights`
 * step carries the weights' size (`bytesTotal`), the progress where the
 * cache agent reports it (`bytesCompleted`) and, once done, whether the
 * claim already held the weights (`cached`).
 */
export const modelManagerServeStepSchema = z.looseObject({
  name: z.string(),
  state: wireString,
  since: wireString,
  finishedAt: wireString,
  reason: wireString,
  message: wireString,
  bytesTotal: wireNumber,
  bytesCompleted: wireNumber,
  cached: wireOptionalBoolean,
});
export type ModelManagerServeStep = z.infer<typeof modelManagerServeStepSchema>;

/** One entry of `GET /api/v1/loaded`, and `Model.running`. */
/** KServe (model-manager 1.1.0 on) — the runtime serving a Ready model, as its server reports it. */
export const modelManagerRuntimeSchema = z.looseObject({
  /** `vllm`, what the llm-d template starts. */
  name: z.string(),
  /** The server's `GET /version`, as it answers (a source build: `0.1.dev1+g<commit>`). */
  version: wireString,
});

/**
 * KServe (model-manager 1.1.0 on) — one API a served model answers: a route
 * its running server registered, in agentgateway's format vocabulary.
 */
export const modelManagerInterfaceSchema = z.looseObject({
  /** `Completions` (chat completions), `Responses`, `Messages`, `AnthropicTokenCount`, `Embeddings`. */
  type: z.string(),
  /** The route, relative to the model's `endpoint` (`/v1/chat/completions`). */
  path: z.string(),
});

export type ModelManagerInterface = z.infer<typeof modelManagerInterfaceSchema>;

export const modelManagerLoadedModelSchema = z.looseObject({
  name: z.string(),
  digest: wireString,
  /** Memory footprint. */
  sizeBytes: wireNumber,
  vramBytes: wireNumber,
  contextLength: wireNumber,
  /** When the backend will evict the model; absent = forever / unknown. */
  expiresAt: wireString,
  /** Inference URL (KServe). */
  endpoint: wireString,
  node: wireString,
  /** KServe — how the model is placed: `split` across `nodes`, or `copies`. */
  placement: wirePlacement,
  /** KServe — the nodes of a split, in rank order (the first serves the API). */
  nodes: wireStringList,
  /**
   * Ollama `loaded`; KServe — the serving object's state: `Ready`,
   * `NotReady` (a condition says so), `Pending` (no verdict yet, or — from
   * model-manager 0.23.4 — the predictor pod waits for a node or an image,
   * whatever the conditions say) or `Terminating` (being deleted).
   */
  status: wireString,
  /**
   * KServe — why the model is not ready: the reason and the condition's (or
   * the pod's) text as one line, `Unschedulable 0/3 nodes are available…`.
   */
  message: wireString,
  /**
   * KServe — the short word for a non-Ready `status` (model-manager 0.23.4
   * on): the Ready condition's reason (`HTTPRoutesNotReady`), a failed
   * load's, or the predictor pod's while it waits (`Unschedulable`,
   * `ImagePullBackOff`). `message` then starts with it.
   */
  reason: wireString,
  /** KServe — the serving object's name (also the served model name). */
  resource: wireString,
  /**
   * KServe — the serving object's kind behind `resource`: `LLMInferenceService`
   * (model-manager 0.23.4 on; absent before).
   */
  kind: wireString,
  /** KServe — the preset the LLMInferenceService was composed from. */
  preset: wireString,
  /** KServe — accelerators the predictor requests. */
  gpus: wireNumber,
  /** KServe — `app.kubernetes.io/managed-by` of the LLMInferenceService (model-manager, …). */
  managedBy: wireString,
  /** The backend serving it (model-manager 0.17 on); absent = the descriptor's. */
  backend: wireString,
  /** Lemonade — where the model runs as the server reports it: `npu`, `gpu`, `cpu`, or several (`gpu npu`). */
  device: wireString,
  /** Lemonade — exempt from slot eviction (loaded with keepAlive -1). */
  pinned: wireOptionalBoolean,
  /**
   * KServe (model-manager 0.24.0 on) — where the serve stands:
   * `scheduling`, `nodeStarting`, `downloadingWeights`, `pullingImage`,
   * `loading`, `routing`, `ready`, `failed` or `terminating`. Absent on the
   * backends without a serve lifecycle (Ollama, LM Studio, Lemonade).
   */
  phase: wireString,
  /** KServe (0.24.0 on) — the whole timeline, one step per phase in order. */
  steps: z.array(modelManagerServeStepSchema).optional(),
  /** KServe (1.1.0 on) — the runtime of a Ready model, as its server reports it. */
  runtime: z
    .unknown()
    .transform(value => {
      const parsed = modelManagerRuntimeSchema.safeParse(value);
      return parsed.success ? parsed.data : undefined;
    })
    .optional(),
  /**
   * KServe (1.1.0 on) — the API interfaces the Ready model's server
   * registered; absent before the model is Ready, empty with
   * `interfacesReason` when the read found none. An entry that is no
   * interface is dropped.
   */
  interfaces: z
    .unknown()
    .transform(value =>
      Array.isArray(value)
        ? value.flatMap(item => {
            const parsed = modelManagerInterfaceSchema.safeParse(item);
            return parsed.success ? [parsed.data] : [];
          })
        : undefined,
    )
    .optional(),
  /** KServe (1.1.0 on) — why `interfaces` is empty on a Ready model. */
  interfacesReason: wireString,
  /**
   * KServe (1.2.0 on), on an installation with the platform's LLM endpoint —
   * the model's name there, what a client sends as `model`; `endpoint` is
   * then the endpoint's URL.
   */
  publicName: wireString,
  /** KServe (1.2.0 on) — why a served model is not on the LLM endpoint. */
  publicNameReason: wireString,
});

export type ModelManagerLoadedModel = z.infer<
  typeof modelManagerLoadedModelSchema
>;

/** One entry of `GET /api/v1/models`: a downloaded model, enriched. */
export const modelManagerModelSchema = z.looseObject({
  name: z.string(),
  /**
   * The backend holding the model (model-manager 0.17 on, when one process
   * fronts several); absent = the installation's one descriptor's backend.
   */
  backend: wireString,
  /**
   * What the backend runs the model with, on backends that have several
   * (Lemonade: the recipe — `flm` is FastFlowLM on the NPU, `llamacpp`,
   * `ryzenai-llm`, …); absent on Ollama (one runtime) and KServe (the preset
   * says).
   */
  runtime: wireString,
  digest: wireString,
  /** On-disk size. */
  sizeBytes: wireNumber,
  modifiedAt: wireString,
  format: wireString,
  family: wireString,
  parameterSize: wireString,
  quantization: wireString,
  contextLength: wireNumber,
  /** Model features: completion, tools, vision, embedding, thinking, … */
  capabilities: z
    .unknown()
    .transform(value =>
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : undefined,
    )
    .optional(),
  /** Node holding the cache entry (KServe). */
  node: wireString,
  /**
   * KServe — whether the weights are in the node's cache: false for a model
   * known only from a preset or a running LLMInferenceService whose weights are
   * not cached yet. Absent (undefined) means the backend lists downloads only.
   */
  downloaded: z
    .unknown()
    .transform(value => (typeof value === 'boolean' ? value : undefined))
    .optional(),
  /** KServe — the cache directory, which is the LLMInferenceService name the storage-initializer uses. */
  path: wireString,
  /** KServe — the serving preset whose model this is. */
  preset: wireString,
  loaded: wireBoolean(false),
  running: z
    .unknown()
    .transform(value => {
      const parsed = modelManagerLoadedModelSchema.safeParse(value);
      return parsed.success ? parsed.data : undefined;
    })
    .optional(),
  modelConfig: z
    .unknown()
    .transform(value => {
      const parsed = modelConfigRefSchema.safeParse(value);
      return parsed.success ? parsed.data : undefined;
    })
    .optional(),
});

export type ModelManagerModel = z.infer<typeof modelManagerModelSchema>;

export const MODEL_MANAGER_JOB_PHASES = [
  'pending',
  'running',
  'succeeded',
  'failed',
  'cancelled',
] as const;

export type ModelManagerJobPhase = (typeof MODEL_MANAGER_JOB_PHASES)[number];

/** A background operation (`type: pull`), polled through `GET /api/v1/jobs/{id}`. */
export const modelManagerJobSchema = z.looseObject({
  id: z.string(),
  /** The backend the job runs on (model-manager 0.17 on); absent = the installation's one backend. */
  backend: wireString,
  type: wireString,
  model: z.string(),
  phase: z.unknown().transform((value): ModelManagerJobPhase =>
    MODEL_MANAGER_JOB_PHASES.includes(value as ModelManagerJobPhase)
      ? (value as ModelManagerJobPhase)
      : // An unknown phase is treated as still in flight: the poll keeps
        // going and a later, known phase settles it.
        'running',
  ),
  /** Backend progress message, e.g. "pulling manifest". */
  status: wireString,
  bytesCompleted: wireNumber,
  bytesTotal: wireNumber,
  percent: wireNumber,
  error: wireString,
  createdAt: wireString,
  startedAt: wireString,
  finishedAt: wireString,
  /** Whether the job wires the model into kagent on success. */
  wire: wireBoolean(false),
  /**
   * KServe: the node whose cache receives the download — the one the request
   * named, else the one model-manager picked after its fit check (reported
   * since model-manager 0.9). Absent on Ollama, and on a shared cache.
   */
  node: wireString,
  /**
   * KServe: the serving preset the download is for — the one the request
   * named, else the single preset serving the model. Absent on Ollama.
   */
  preset: wireString,
  /** For a pull with wire: the ModelConfig created. */
  result: z
    .unknown()
    .transform(value => {
      const parsed = modelConfigRefSchema.safeParse(value);
      return parsed.success ? parsed.data : undefined;
    })
    .optional(),
});

export type ModelManagerJob = z.infer<typeof modelManagerJobSchema>;

/** Whether a job is still doing something (worth polling for). */
export function isJobActive(job: Pick<ModelManagerJob, 'phase'>): boolean {
  return job.phase === 'pending' || job.phase === 'running';
}

/** One entry of `GET /api/v1/presets` (kserve): a published ServingPreset, resolved for clients. */
export const modelManagerPresetSchema = z.looseObject({
  /** Also the LLMInferenceService name a load creates. */
  name: z.string(),
  displayName: wireString,
  description: wireString,
  /** `shipped` or `values`. */
  source: wireString,
  /** Hugging Face repository (`owner/name`). */
  model: wireString,
  storageUri: wireString,
  format: wireString,
  runtime: wireString,
  contextLength: wireNumber,
  capabilities: z
    .unknown()
    .transform(value =>
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : undefined,
    )
    .optional(),
  gpus: wireNumber,
  weightsBytes: wireNumber,
  overheadBytes: wireNumber,
  requiredBytes: wireNumber,
});

export type ModelManagerPreset = z.infer<typeof modelManagerPresetSchema>;

/** One hit of `GET /api/v1/search` (kserve — the Hugging Face Hub). */
export const modelManagerSearchResultSchema = z.looseObject({
  /** Repository id, `owner/name`. */
  id: z.string(),
  author: wireString,
  downloads: wireNumber,
  likes: wireNumber,
  /** Needs a hub token with access to download. */
  gated: wireBoolean(false),
  private: wireBoolean(false),
  pipelineTag: wireString,
  library: wireString,
  tags: z
    .unknown()
    .transform(value =>
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : [],
    )
    .optional()
    .transform(value => value ?? []),
  lastModified: wireString,
  /** Serving presets that serve exactly this model. */
  presets: z
    .unknown()
    .transform(value =>
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : [],
    )
    .optional()
    .transform(value => value ?? []),
});

export type ModelManagerSearchResult = z.infer<
  typeof modelManagerSearchResultSchema
>;

/**
 * `POST /api/v1/models/fit-check` (kserve): weights resolved from the hub,
 * plus overhead, against a node's memory budget. `fits: false` arrives as a
 * 200 with `reason`; pull and load refuse such a model with 412.
 */
export const modelManagerFitResultSchema = z.looseObject({
  model: z.string(),
  fits: wireBoolean(false),
  /** Human-readable explanation of the numbers. */
  reason: wireString,
  /** Preset used for overhead (and weights when the hub could not tell). */
  preset: wireString,
  /** Every preset serving the model. */
  presets: z
    .unknown()
    .transform(value =>
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : [],
    )
    .optional()
    .transform(value => value ?? []),
  weightsBytes: wireNumber,
  /** `safetensors-index`, `tree` or `preset`. */
  weightsSource: wireString,
  overheadBytes: wireNumber,
  requiredBytes: wireNumber,
  /** What a pull fetches (all repository files; a model image's layers, 0 on a node that holds it). */
  downloadBytes: wireNumber,
  /** oci:// presets: the nodes whose kubelet holds the model image already. */
  prePulledNodes: wireStringList,
  /** The nodes the preset serves on already. */
  servingNodes: wireStringList,
  /** Node the check was made against. */
  node: wireString,
  budgetBytes: wireNumber,
  /** `gpu-labels` or `allocatable`. */
  budgetSource: wireString,
  /** Needed by the models already served on the node. */
  reservedBytes: wireNumber,
  freeBytes: wireNumber,
  gated: wireBoolean(false),
  private: wireBoolean(false),
  /** A hub token Secret is configured on the installation. */
  tokenConfigured: wireBoolean(false),
  /** The model is already in the node's cache. */
  cached: wireBoolean(false),
  /** How `cached` was decided (model-manager 0.24.0): `scan`, `index`, `unknown` — then `cached: false` is no verdict — or `oci-image`, a preset served from its model image. */
  cacheSource: wireString,
  /** The instance type the pool's node comes as when the load scales it from zero. */
  instanceType: wireString,
  /** The placement judged: `copies`, or `split` across `nodes` (`node` their first, the figures the tightest node's). */
  placement: wirePlacement,
  /** A split's nodes, in rank order. */
  nodes: wireStringList,
  /** The fast link a split runs over. */
  fastLink: wireString,
  /** The placement model-manager recommends for the model here; absent before model-manager#190. */
  recommended: wirePlacement,
  /** The nodes of the recommendation. */
  recommendedNodes: wireStringList,
});

export type ModelManagerFitResult = z.infer<typeof modelManagerFitResultSchema>;

/**
 * The loaded model in `load_model`'s answer. model-manager#519 answers it
 * under `result` (`{dryRun, mode, result}`); earlier releases answer the model
 * itself. Whatever is not an object under `result` is taken as the model, so
 * the schema that parses it decides.
 */
export function loadModelAnswerModel(answer: unknown): unknown {
  if (typeof answer !== 'object' || answer === null) {
    return answer;
  }
  const result = (answer as { result?: unknown }).result;
  return typeof result === 'object' && result !== null && !Array.isArray(result)
    ? result
    : answer;
}

/**
 * `load_model`'s answer: the object it created (`running.resource`,
 * `running.kind`), the fit verdict the load was judged by (`fit`, the
 * `check_fit` shape) and the initial timeline (`running.phase`, `running.steps`).
 */
export const modelManagerLoadAnswerSchema = z.looseObject({
  name: z.string(),
  backend: wireString,
  loaded: wireBoolean(false),
  running: z
    .looseObject({
      resource: wireString,
      kind: wireString,
      status: wireString,
      reason: wireString,
      message: wireString,
      phase: wireString,
      steps: z.array(modelManagerServeStepSchema).optional(),
    })
    .optional(),
  fit: modelManagerFitResultSchema.optional(),
  /** The preset served already: nothing was created (model-manager#188). */
  alreadyServing: wireOptionalBoolean,
  /** The nodes the already-served preset runs on; empty while unknown. */
  servingNodes: wireStringList,
});
export type ModelManagerLoadAnswer = z.infer<
  typeof modelManagerLoadAnswerSchema
>;

/**
 * One entry of `GET /api/v1/nodes`: a node's memory budget and download cache.
 * On kserve one per cluster node (GPU labels, device-plugin count, the cache);
 * on ollama the one host the backend proxies, whose budget is the host's
 * memory (`budgetSource: host-meminfo`), which counts no GPUs — Ollama's API
 * does not expose the accelerator — but says whether a loaded model sits on
 * one (`accelerated`).
 */
export const modelManagerNodeSchema = z.looseObject({
  name: z.string(),
  /** The backend reporting the node (model-manager 0.17 on); absent = the installation's one backend. */
  backend: wireString,
  ready: wireBoolean(false),
  architecture: wireString,
  allocatableMemoryBytes: wireNumber,
  /** Accelerators on the node (kserve); `0` on ollama, which cannot count them. */
  gpuCount: wireNumber,
  /** Memory of one GPU, from the node labels. */
  gpuMemoryBytes: wireNumber,
  gpuProduct: wireString,
  /**
   * ollama only: whether any loaded model has memory on the accelerator
   * (`running.vramBytes` > 0). Absent on backends that count GPUs instead.
   */
  accelerated: wireOptionalBoolean,
  budgetBytes: wireNumber,
  /** `gpu-labels`, `allocatable` or `annotation` (kserve); `host-meminfo` or `override` (ollama). */
  budgetSource: wireString,
  /** The backend's note on the budget: an ignored annotation, or what the host figures mean. */
  message: wireString,
  reservedBytes: wireNumber,
  freeBytes: wireNumber,
  /**
   * Whether the backend can place a model here — ready, inside the serving
   * node selector, able to mount the cache (model-manager 0.11 on; absent
   * before, when every listed node passed for a target).
   */
  eligible: wireOptionalBoolean,
  /** Why not, when `eligible` is false. */
  eligibilityReason: wireString,
  /**
   * `eligible` false only for the cache-claim pin: the node still serves a
   * preset from its model image (oci://), just not a Hugging Face one.
   */
  modelImageEligible: wireOptionalBoolean,
  /** The fast link the node belongs to (kserve): a model can be split across its nodes. */
  fastLink: wireString,
  /** The download cache on this node; absent when the node holds none. */
  cache: z
    .unknown()
    .transform(value => {
      const parsed = z
        .looseObject({
          claim: wireString,
          mountPath: wireString,
          models: wireNumber,
          bytesUsed: wireNumber,
          scannedAt: wireString,
          /** Network storage visible from every node. */
          shared: wireBoolean(false),
          /** Last scan failure; contents may be stale. */
          error: wireString,
        })
        .safeParse(value);
      return parsed.success && value !== null && typeof value === 'object'
        ? parsed.data
        : undefined;
    })
    .optional(),
});

export type ModelManagerNode = z.infer<typeof modelManagerNodeSchema>;

/**
 * Parse a list envelope (`{ models: [...] }`, `{ jobs: [...] }`, …), dropping
 * rows that fail their schema rather than failing the whole list — one
 * malformed model must not blank the inventory.
 */
export function parseModelManagerList<T>(
  body: unknown,
  key: string,
  schema: z.ZodType<T>,
): T[] {
  const items = (body as Record<string, unknown> | undefined)?.[key];
  if (!Array.isArray(items)) {
    return [];
  }
  return items.flatMap(item => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}
