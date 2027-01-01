import { KubeObject } from './KubeObject';
import { KAGENT_API_GROUP, type ModelConfigInterface } from './kagentApi';

/** A `status.conditions` entry as the kagent controller writes it. */
export type ModelConfigCondition = NonNullable<
  NonNullable<ModelConfigInterface['status']>['conditions']
>[number];

/**
 * Condition types the kagent controller sets on a ModelConfig, written
 * separately: `Accepted` reports whether the spec itself is valid for the
 * provider, `ResolvedRefs` whether what it references (the key Secret, a
 * provider config) resolves. There is no `Ready`, since a ModelConfig has no
 * workload of its own.
 */
export const ModelConfigConditionType = {
  Accepted: 'Accepted',
  ResolvedRefs: 'ResolvedRefs',
} as const;

const READINESS_CONDITIONS = [
  ModelConfigConditionType.Accepted,
  ModelConfigConditionType.ResolvedRefs,
];

/**
 * The conditions in the order the controller evaluates them: whether the spec
 * is valid, then whether what it references resolves.
 */
export const MODEL_CONFIG_CONDITION_ORDER: readonly string[] =
  READINESS_CONDITIONS;

/**
 * Readiness of a ModelConfig, derived from its status conditions.
 *
 * - `accepted` — both `Accepted` and `ResolvedRefs` are `True`: the runtime can
 *   mount it.
 * - `notAccepted` — the controller rejected it: either condition is `False`
 *   (a malformed spec, a missing key Secret).
 * - `pending` — not reconciled yet, reconciled against an older generation, or a
 *   verdict still `Unknown`. Distinct from `notAccepted`: it means "not known
 *   yet", not "broken".
 */
export type ModelConfigReadiness = 'accepted' | 'notAccepted' | 'pending';

function findCondition(
  json: ModelConfigInterface,
  type: string,
): ModelConfigCondition | undefined {
  return json.status?.conditions?.find(condition => condition.type === type);
}

/**
 * Whether a ModelConfig's status describes an older spec: the controller
 * recorded the generation it reconciled, and it is behind. Absent means
 * "cannot tell", same reasoning as {@link isAgentStatusStale} in `Agent.ts`.
 * Exported as a free function for callers holding raw list data.
 */
export function isModelConfigStatusStale(json: ModelConfigInterface): boolean {
  const generation = json.metadata?.generation;
  const observedGeneration = json.status?.observedGeneration;
  return (
    typeof generation === 'number' &&
    typeof observedGeneration === 'number' &&
    observedGeneration < generation
  );
}

/**
 * Derive a ModelConfig's readiness from its raw status conditions. Exported as
 * a free function (not only a method) for callers holding raw list data.
 *
 * A stale status ({@link isModelConfigStatusStale}) is `pending`: its
 * conditions describe the previous spec.
 */
export function deriveModelConfigReadiness(
  json: ModelConfigInterface,
): ModelConfigReadiness {
  const conditions = json.status?.conditions;

  // The controller has not written a status at all yet.
  if (!conditions?.length) {
    return 'pending';
  }

  if (isModelConfigStatusStale(json)) {
    return 'pending';
  }

  const statuses = READINESS_CONDITIONS.map(
    type => findCondition(json, type)?.status,
  );
  if (statuses.some(status => status === 'False')) {
    return 'notAccepted';
  }
  return statuses.every(status => status === 'True') ? 'accepted' : 'pending';
}

/**
 * What a person's own ChatGPT login is called wherever a model is named: the
 * model runs each Session on the ChatGPT subscription its person connected.
 */
export const PERSONAL_CHATGPT_MODEL_LABEL = 'ChatGPT (your subscription)';

/** The backend that serves codex turns on a ChatGPT login. */
const CHATGPT_CODEX_BASE_URL = 'https://chatgpt.com/backend-api/codex';

/**
 * kagent ModelConfig — a platform-admin-provisioned reference to a model, its
 * provider and (via a Secret) its credential. Agents pick one by name; the
 * Agent Platform section's Models tab lists and manages them.
 */
export class ModelConfig extends KubeObject<ModelConfigInterface> {
  static readonly supportedVersions = ['v1alpha3'] as const;
  static readonly group = KAGENT_API_GROUP;
  static readonly kind = 'ModelConfig' as const;
  static readonly plural = 'modelconfigs';

  /**
   * The `ui.giantswarm.io/display-name` annotation, or `undefined` when it is
   * missing or blank.
   */
  getDisplayNameAnnotation(): string | undefined {
    const value = this.getAnnotations()?.['ui.giantswarm.io/display-name'];
    return value?.trim() ? value : undefined;
  }

  /**
   * Friendly name for pickers. {@link PERSONAL_CHATGPT_MODEL_LABEL} for a
   * person's own ChatGPT login; else the `ui.giantswarm.io/display-name`
   * annotation when set, otherwise the resource name.
   */
  getDisplayName() {
    if (this.isPersonalChatGptLogin()) {
      return PERSONAL_CHATGPT_MODEL_LABEL;
    }
    return this.getDisplayNameAnnotation() ?? this.getName();
  }

  /**
   * `spec.openAI.credentialType`: `chatgptOAuth` for a ChatGPT subscription
   * login rather than an API key. Read untyped: the generated CRD types
   * predate the field.
   */
  getOpenAICredentialType(): string | undefined {
    const openAI = this.jsonData.spec?.openAI as
      { credentialType?: unknown } | undefined;
    return typeof openAI?.credentialType === 'string'
      ? openAI.credentialType
      : undefined;
  }

  /**
   * Whether the model is served by the ChatGPT Codex backend on a ChatGPT
   * login: kagent 2 says it by `spec.openAI.baseUrl`, kagent 1 by the
   * credential type `chatgptOAuth`.
   */
  private usesChatGptLogin(): boolean {
    if (this.getOpenAICredentialType() === 'chatgptOAuth') {
      return true;
    }
    const openAI = this.jsonData.spec?.openAI as
      { baseUrl?: unknown } | undefined;
    return (
      typeof openAI?.baseUrl === 'string' &&
      openAI.baseUrl.replace(/\/+$/, '') === CHATGPT_CODEX_BASE_URL
    );
  }

  /**
   * A person's own ChatGPT login: a ChatGPT model without a Secret.
   * Each Session runs on the ChatGPT subscription its person connected in the
   * portal (muster's provider App `chatgpt`), and a person who has not
   * connected one cannot run a turn on it.
   */
  isPersonalChatGptLogin(): boolean {
    return this.usesChatGptLogin() && !this.getApiKeySecret();
  }

  /**
   * Runs on a ChatGPT subscription, a person's own login or
   * the installation's: its calls are paid for by the subscription, not per
   * token, so no per-token price applies to them.
   */
  isSubscription(): boolean {
    return this.usesChatGptLogin();
  }

  getModel() {
    return this.jsonData.spec?.model;
  }

  getProvider() {
    return this.jsonData.spec?.provider;
  }

  /** Name of the Secret holding the provider API key, if one is referenced. */
  getApiKeySecret() {
    return this.jsonData.spec?.apiKeySecret;
  }

  /** Key inside {@link getApiKeySecret} — the provider's canonical env var. */
  getApiKeySecretKey() {
    return this.jsonData.spec?.apiKeySecretKey;
  }

  getOpenAI() {
    return this.jsonData.spec?.openAI;
  }

  getAnthropic() {
    return this.jsonData.spec?.anthropic;
  }

  getOllama() {
    return this.jsonData.spec?.ollama;
  }

  getAnthropicVertexAI() {
    return this.jsonData.spec?.anthropicVertexAI;
  }

  getGeminiVertexAI() {
    return this.jsonData.spec?.geminiVertexAI;
  }

  getTls() {
    return this.jsonData.spec?.tls;
  }

  /**
   * The endpoint this config points at, for display: the provider-specific
   * base URL/host when one is set, `undefined` when the config relies on the
   * provider's default endpoint.
   */
  getEndpoint(): string | undefined {
    const spec = this.jsonData.spec;
    return (
      spec?.openAI?.baseUrl ??
      spec?.anthropic?.baseUrl ??
      spec?.ollama?.host ??
      spec?.azureOpenAI?.azureEndpoint ??
      spec?.sapAICore?.baseUrl
    );
  }

  getReadiness(): ModelConfigReadiness {
    return deriveModelConfigReadiness(this.jsonData);
  }

  getCondition(type: string): ModelConfigCondition | undefined {
    return findCondition(this.jsonData, type);
  }

  /** The controller's conditions on the ModelConfig, in the order it wrote them. */
  getConditions(): ModelConfigCondition[] {
    return [...(this.jsonData.status?.conditions ?? [])];
  }

  /** Whether the conditions describe an older spec ({@link isModelConfigStatusStale}). */
  isStale(): boolean {
    return isModelConfigStatusStale(this.jsonData);
  }

  /**
   * The condition that failed (`False`): the first in the order the
   * controller evaluates them, so `ResolvedRefs` when only the references
   * fail and `Accepted` holds, then any other the controller may add.
   * `undefined` when none has failed, including while the status is stale,
   * since its conditions then describe the previous spec.
   */
  getFailedCondition(): ModelConfigCondition | undefined {
    if (this.isStale()) {
      return undefined;
    }
    const conditions = this.getConditions();
    const known = READINESS_CONDITIONS.map(type =>
      conditions.find(condition => condition.type === type),
    );
    return [
      ...known,
      ...conditions.filter(
        condition =>
          !(READINESS_CONDITIONS as readonly string[]).includes(condition.type),
      ),
    ].find(condition => condition?.status === 'False');
  }

  /**
   * The controller's explanation for a readiness short of `accepted`: the
   * message of the first condition that is `False` (e.g. which Secret could
   * not be found), since that is why it is `notAccepted`; otherwise of the
   * first that is not `True` (still `Unknown`, why it is `pending`).
   * `undefined` when nothing is failing.
   */
  getReadinessMessage(): string | undefined {
    const conditions = READINESS_CONDITIONS.map(type =>
      this.getCondition(type),
    );
    const failing =
      conditions.find(condition => condition?.status === 'False') ??
      conditions.find(condition => condition && condition.status !== 'True');
    return failing?.message || undefined;
  }
}
