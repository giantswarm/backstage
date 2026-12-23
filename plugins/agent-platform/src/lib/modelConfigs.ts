import {
  BACKSTAGE_FIELD_MANAGER,
  ModelConfig,
  readProvenance,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import {
  type OrganizationDirectory,
  type OrganizationListing,
  type OrganizationNamespace,
  type OrganizationWriteMode,
} from './organizations';
import { modelEndpointProblem } from './modelEndpoint';
import { publicOwnerOf, type PublicOwner } from './publicNamespaces';
import { isPlatformNamespace } from './tenants';
import {
  INITIAL_MODEL_SETTINGS,
  modelSettingsChanged,
  type ModelSettingsValues,
  storedModelSettings,
} from './modelSettings';

/**
 * The organization a model in `namespace` belongs to, as agent-manager's
 * organization tools take it: `namespace` is the model's namespace, and
 * `public` says it is the organization's public namespace.
 */
export type ModelOrganization = OrganizationNamespace & {
  /** `namespace` is the organization's public namespace. */
  public?: true;
  /** The organization as the Public badge names it, for a public namespace. */
  publicOwner?: PublicOwner;
};

/**
 * The organization whose model a ModelConfig in `namespace` is: an
 * organization namespace `directory` names, or the public namespace of one
 * of the person's own organizations, as `listing` (`list_organizations` on
 * the model's installation) names it in `publicNamespace`. The same place
 * `AgentManagerClient.modelPlace` finds for a write. `undefined` for any
 * other namespace: the platform's, one agent-manager names nowhere, and the
 * public namespace of an organization the person is not in, which only
 * `list_agents` names. Never from the namespace's name.
 */
export function modelOrganizationOf(
  namespace: string,
  directory: OrganizationDirectory,
  listing: OrganizationListing | undefined,
): ModelOrganization | undefined {
  const organization = directory.get(namespace);
  if (organization) {
    return organization;
  }
  const owner = publicOwnerOf(namespace, listing, undefined);
  return owner
    ? {
        namespace,
        organization: owner.organization,
        ...(owner.displayName ? { displayName: owner.displayName } : {}),
        public: true,
        publicOwner: owner,
      }
    : undefined;
}

/**
 * The arguments that name a model's organization to agent-manager's model
 * tools: its name, and `public: true` for its public namespace. Never the
 * name alone for a public namespace: that is the organization namespace.
 * None for a model of no organization.
 */
export function modelPlaceArguments(
  organization: { organization: string; public?: boolean } | undefined,
): { organization?: string; public?: true } {
  if (!organization) {
    return {};
  }
  return organization.public
    ? { organization: organization.organization, public: true }
    : { organization: organization.organization };
}

/**
 * Whether a ModelConfig in `namespace` goes through the platform's LLM
 * listener: an organization's namespace or its public namespace
 * ({@link modelOrganizationOf}), where admission fills in the listener as the
 * base URL and refuses any other, and refuses a provider the listener does
 * not serve.
 */
export function isListenerRouted(
  namespace: string,
  directory: OrganizationDirectory,
  /** The person's organizations on the model's installation. */
  listing: OrganizationListing | undefined,
): boolean {
  return modelOrganizationOf(namespace, directory, listing) !== undefined;
}

/** Providers the create/edit form speaks. A subset of the CRD's enum: the
 * others (AzureOpenAI, Bedrock, SAPAICore, Foundry, Mistral) carry provider
 * blocks this form has no fields for, so CRs using them render read-only and
 * stay kubectl territory. */
export type ModelProvider =
  | 'OpenAI'
  | 'Anthropic'
  | 'Gemini'
  | 'AnthropicVertexAI'
  | 'GeminiVertexAI'
  | 'Ollama';

export type VertexAIProvider = Extract<
  ModelProvider,
  'AnthropicVertexAI' | 'GeminiVertexAI'
>;

export const MODEL_PROVIDER_OPTIONS: {
  id: ModelProvider;
  /** How the form offers it. */
  label: string;
  /** How a list names it, in a column or a filter: short, no qualifier. */
  name: string;
  description: string;
}[] = [
  {
    id: 'OpenAI',
    label: 'OpenAI (or compatible)',
    name: 'OpenAI',
    description:
      'OpenAI itself, or any OpenAI-compatible endpoint: vLLM, llama.cpp, OpenRouter, …',
  },
  {
    id: 'Anthropic',
    label: 'Anthropic',
    name: 'Anthropic',
    description: 'Claude models via the Anthropic API.',
  },
  {
    id: 'Gemini',
    label: 'Gemini',
    name: 'Gemini',
    description: 'Gemini models via the Google AI API.',
  },
  {
    id: 'AnthropicVertexAI',
    label: 'Claude on Vertex AI',
    name: 'Claude on Vertex AI',
    description:
      'Claude models in your Google Cloud project, with a service account key.',
  },
  {
    id: 'GeminiVertexAI',
    label: 'Gemini on Vertex AI',
    name: 'Gemini on Vertex AI',
    description:
      'Gemini models in your Google Cloud project, with a service account key.',
  },
  {
    id: 'Ollama',
    label: 'Ollama',
    name: 'Ollama',
    description: 'Models served by an Ollama host. No API key involved.',
  },
];

/**
 * The names of the providers the CRD knows and the form does not speak, for
 * the lists that show their models.
 */
const OTHER_PROVIDER_NAMES: Readonly<Record<string, string>> = {
  AzureOpenAI: 'Azure OpenAI',
  Bedrock: 'Amazon Bedrock',
  SAPAICore: 'SAP AI Core',
  Foundry: 'Microsoft Foundry',
  Mistral: 'Mistral',
};

/**
 * A ModelConfig's provider as a list names it ("Gemini on Vertex AI" for
 * `GeminiVertexAI`); a value none of the names cover reads as it is.
 */
export function providerName(provider: string): string {
  return (
    MODEL_PROVIDER_OPTIONS.find(option => option.id === provider)?.name ??
    OTHER_PROVIDER_NAMES[provider] ??
    provider
  );
}

/**
 * The providers the form offers for an Organization's model: the ones the
 * LLM listener can serve and the form speaks. Which of them an installation's
 * listener serves is its `llmRouting.models`; admission names them when it
 * refuses another.
 */
export const LISTENER_PROVIDERS: readonly ModelProvider[] = [
  'Anthropic',
  'OpenAI',
  'AnthropicVertexAI',
  'GeminiVertexAI',
];

/** The providers the form offers for a model in `namespace`. */
export function providersFor(
  namespace: string,
  directory: OrganizationDirectory,
  listing: OrganizationListing | undefined,
): readonly ModelProvider[] {
  return isListenerRouted(namespace, directory, listing)
    ? LISTENER_PROVIDERS
    : MODEL_PROVIDER_OPTIONS.map(option => option.id);
}

export function isSupportedProvider(
  provider: string | undefined,
): provider is ModelProvider {
  return MODEL_PROVIDER_OPTIONS.some(option => option.id === provider);
}

export function isVertexAIProvider(
  provider: string | undefined,
): provider is VertexAIProvider {
  return provider === 'AnthropicVertexAI' || provider === 'GeminiVertexAI';
}

/** The annotation `ModelConfig.getDisplayName()` prefers. */
const DISPLAY_NAME_ANNOTATION = 'ui.giantswarm.io/display-name';

/**
 * Nonsecret configuration collected before a credential operation, with the
 * model's settings (token limit, prompt caching), which only an
 * organization's model shows and sends.
 */
export type ModelConfigFormValues = ModelSettingsValues & {
  noCredential: boolean;
  /** ModelConfig CR name; immutable after creation. */
  name: string;
  /** Optional friendly name (the display-name annotation). */
  displayName: string;
  provider: ModelProvider;
  /** Provider model id, e.g. `claude-sonnet-4-6` or `qwen3-8-27b`. */
  model: string;
  /**
   * Base URL (OpenAI/Anthropic; empty = the provider's default endpoint) or
   * Ollama host. Unused for Gemini and Vertex AI.
   */
  endpoint: string;
  /**
   * Vertex AI only: the Google Cloud project the model runs in. Not typed:
   * kagent accepts only a key of the model's own project, so it is the key's
   * `project_id` ({@link serviceAccountKeyProject}), or the stored model's.
   */
  projectID: string;
  /** Vertex AI only: `global`, the `us`/`eu` multi-region, or a region. */
  location: string;
  /** `spec.tls.disableVerify`, for self-signed lab endpoints. */
  insecureSkipTlsVerify: boolean;
};

export const INITIAL_MODEL_CONFIG_FORM: ModelConfigFormValues = {
  noCredential: false,
  name: '',
  displayName: '',
  provider: 'OpenAI',
  model: '',
  endpoint: '',
  projectID: '',
  location: '',
  insecureSkipTlsVerify: false,
  ...INITIAL_MODEL_SETTINGS,
};

/** Whether the endpoint field applies to this provider at all. */
export function providerHasEndpoint(provider: ModelProvider): boolean {
  return provider !== 'Gemini' && !isVertexAIProvider(provider);
}

// RFC1123 DNS label: the name becomes the ModelConfig CR name (and the key
// Secret's name suffix), so it must be a valid k8s object name.
const DNS_LABEL_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

/** The model form's fields a validation problem can belong to. */
export type ModelConfigField =
  'displayName' | 'name' | 'model' | 'endpoint' | 'location' | 'projectID';

export type ModelConfigFieldErrors = Partial<Record<ModelConfigField, string>>;

/** The fields in form order: the order {@link validateModelConfigForm} lists. */
const MODEL_CONFIG_FIELDS: readonly ModelConfigField[] = [
  'displayName',
  'name',
  'model',
  'endpoint',
  'location',
  'projectID',
];

/**
 * The locations kagent knows how to reach (its `VertexAIHostname`): the
 * global endpoint, the `us` and `eu` multi-regions, or a region such as
 * `europe-west4`.
 */
const VERTEX_AI_LOCATION_PATTERN = /^(global|us|eu|[a-z]+-[a-z]+[0-9]+)$/;

/** Google's project ID format, as agent-manager and the chart's admission hold it. */
const GOOGLE_PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

/**
 * Why kagent would refuse this service account key, or `undefined` when it
 * would accept it: the checks of kagent's `ValidateGoogleServiceAccountKey`,
 * run here so the problem shows on the field instead of on the agent later.
 */
export function serviceAccountKeyError(raw: string): string | undefined {
  let key: unknown;
  try {
    key = JSON.parse(raw);
  } catch {
    return 'This file is not a JSON key. Choose the JSON key file of a service account, as Google Cloud downloads it.';
  }
  if (typeof key !== 'object' || key === null || Array.isArray(key)) {
    return 'This file is not a JSON key. Choose the JSON key file of a service account, as Google Cloud downloads it.';
  }
  const {
    type,
    project_id: keyProject,
    token_uri: tokenURI,
  } = key as Record<string, unknown>;
  if (type !== 'service_account') {
    return 'This file is not a service account key. Create a JSON key for a service account in Google Cloud, then choose that file.';
  }
  if (typeof keyProject !== 'string' || !keyProject) {
    return 'This key names no project. Create a new JSON key in Google Cloud, then choose that file.';
  }
  if (tokenURI !== undefined && tokenURI !== '') {
    let host: string | undefined;
    let protocol: string | undefined;
    try {
      const url = new URL(String(tokenURI));
      host = url.hostname;
      protocol = url.protocol;
    } catch {
      host = undefined;
    }
    if (protocol !== 'https:' || host !== 'oauth2.googleapis.com') {
      return 'This key gets its tokens from somewhere other than https://oauth2.googleapis.com, so agents cannot use it. Choose a key Google Cloud created.';
    }
  }
  return undefined;
}

/** What a service account key file says about itself, none of it secret. */
export type ServiceAccountKeySummary = {
  projectID?: string;
  clientEmail?: string;
};

/**
 * The project and account a service account key file names, for the form to
 * show what it read and to take the project from. `undefined` when the text
 * is not a JSON object.
 */
export function serviceAccountKeySummary(
  raw: string,
): ServiceAccountKeySummary | undefined {
  let key: unknown;
  try {
    key = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof key !== 'object' || key === null || Array.isArray(key)) {
    return undefined;
  }
  const { project_id: projectID, client_email: clientEmail } = key as Record<
    string,
    unknown
  >;
  return {
    projectID:
      typeof projectID === 'string' && projectID ? projectID : undefined,
    clientEmail:
      typeof clientEmail === 'string' && clientEmail ? clientEmail : undefined,
  };
}

export type ModelConfigValidationOptions = {
  isEdit: boolean;
  /** Edit only: the form as the model stood on the cluster. */
  original?: ModelConfigFormValues;
  /**
   * An organization's model (`isListenerRouted`): its calls go through the
   * LLM gateway, so it takes no endpoint.
   */
  routed?: boolean;
};

export function modelNameError(name: string): string | undefined {
  if (!name.trim()) {
    return 'Enter a technical name.';
  }
  if (name.length > 63 || !DNS_LABEL_PATTERN.test(name)) {
    return 'Technical name must be lowercase letters, numbers and hyphens (max 63 characters), e.g. qwen3-vllm';
  }
  return undefined;
}

/**
 * Validation problems by the field each belongs to; empty when the form can
 * be saved. The form shows each on its own field.
 *
 * The display name is required on create only: the technical name is filled
 * in from it, and it is what people see when they choose a model. An existing
 * model without one (made with kubectl) stays saveable as it is. The API key
 * is not required for the API-key providers, where an empty one means the
 * endpoint needs none. A Vertex AI model needs a service account key on
 * create, and on an edit whose stored key cannot serve it (see
 * {@link keyRequired}); a key entered is checked as kagent checks it.
 */
export function modelConfigFieldErrors(
  values: ModelConfigFormValues,
  options: ModelConfigValidationOptions = { isEdit: false },
): ModelConfigFieldErrors {
  const errors: ModelConfigFieldErrors = {};

  if (!options.isEdit && !values.displayName.trim()) {
    errors.displayName = 'Enter a name for the model.';
  }

  // An existing model keeps its name, which may have dots.
  const nameError = options.isEdit ? undefined : modelNameError(values.name);
  if (nameError) errors.name = nameError;

  if (!values.model.trim()) {
    errors.model = 'Enter the model id.';
  }

  if (!options.routed && providerHasEndpoint(values.provider)) {
    if (values.provider === 'Ollama' && !values.endpoint.trim()) {
      errors.endpoint =
        'Enter the Ollama host, e.g. http://ollama.ollama:11434.';
    } else {
      const endpointProblem = modelEndpointProblem(values.endpoint);
      const { original } = options;
      if (endpointProblem) {
        errors.endpoint = endpointProblem;
      } else if (
        !values.noCredential &&
        values.provider !== 'Ollama' &&
        /^http:/i.test(values.endpoint.trim()) &&
        values.endpoint.trim() !== original?.endpoint.trim()
      ) {
        errors.endpoint =
          'Enter an https:// URL: over http:// the key is sent unencrypted.';
      } else if (
        values.noCredential &&
        values.provider === 'OpenAI' &&
        !values.endpoint.trim() &&
        // A ChatGPT subscription model has neither a key nor an endpoint.
        !(original?.noCredential && !original.endpoint.trim())
      ) {
        errors.endpoint =
          'Enter the endpoint: without a key, the model needs one of its own.';
      }
    }
  }

  if (isVertexAIProvider(values.provider)) {
    const location = values.location.trim();
    if (!location) {
      errors.location = 'Enter the location, e.g. global or europe-west4.';
    } else if (!VERTEX_AI_LOCATION_PATTERN.test(location)) {
      errors.location =
        'Enter global, us, eu or a region such as europe-west4.';
    }

    const projectID = values.projectID.trim();
    if (!projectID) {
      errors.projectID = 'Enter the Google Cloud project.';
    } else if (
      projectID !== options.original?.projectID.trim() &&
      !GOOGLE_PROJECT_ID_PATTERN.test(projectID)
    ) {
      errors.projectID =
        'Enter the project ID, not its name: 6 to 30 lowercase letters, digits or hyphens, starting with a letter, e.g. my-project-123456.';
    }
  }

  return errors;
}

/**
 * Validation problems, in form order; empty when the form can be saved. The
 * list form of {@link modelConfigFieldErrors}, for a summary of them all.
 */
export function validateModelConfigForm(
  values: ModelConfigFormValues,
  options: ModelConfigValidationOptions = { isEdit: false },
): string[] {
  const errors = modelConfigFieldErrors(values, options);
  return MODEL_CONFIG_FIELDS.map(field => errors[field]).filter(
    (error): error is string => Boolean(error),
  );
}

/**
 * Whether the edit form holds anything to save: a field differs from what it
 * started from, or a key was entered (the key field always starts empty).
 */
export function modelConfigFormChanged(
  values: ModelConfigFormValues,
  initial: ModelConfigFormValues,
): boolean {
  return (
    values.displayName.trim() !== initial.displayName.trim() ||
    values.provider !== initial.provider ||
    values.model.trim() !== initial.model.trim() ||
    values.endpoint.trim() !== initial.endpoint.trim() ||
    values.projectID.trim() !== initial.projectID.trim() ||
    values.location.trim() !== initial.location.trim() ||
    values.noCredential !== initial.noCredential ||
    values.insecureSkipTlsVerify !== initial.insecureSkipTlsVerify ||
    modelSettingsChanged(values.provider, values, initial)
  );
}

/** The Google project and location of a Vertex AI model. */
export function vertexFields(values: ModelConfigFormValues): {
  projectID?: string;
  location?: string;
} {
  return isVertexAIProvider(values.provider)
    ? {
        projectID: values.projectID.trim(),
        location: values.location.trim(),
      }
    : {};
}

/**
 * Whether the form changes the TLS verification of the model's own endpoint;
 * a new model verifies it unless told otherwise.
 */
export function changesTlsVerification(
  values: ModelConfigFormValues,
  initial: ModelConfigFormValues | undefined,
  isOrganizationModel: boolean,
): boolean {
  return (
    !isOrganizationModel &&
    providerHasEndpoint(values.provider) &&
    values.insecureSkipTlsVerify !== (initial?.insecureSkipTlsVerify ?? false)
  );
}

/**
 * Prefill for the edit form. `undefined` when the CR's provider is not one
 * this form speaks — the model then offers no edit.
 */
export function modelConfigFormValues(
  modelConfig: ModelConfig,
): ModelConfigFormValues | undefined {
  const provider = modelConfig.getProvider();
  if (!isSupportedProvider(provider)) {
    return undefined;
  }

  let endpoint: string | undefined;
  let vertex: { projectID?: string; location?: string } | undefined;
  if (provider === 'AnthropicVertexAI') {
    vertex = modelConfig.getAnthropicVertexAI();
  } else if (provider === 'GeminiVertexAI') {
    vertex = modelConfig.getGeminiVertexAI();
  } else if (provider === 'Ollama') {
    endpoint = modelConfig.getOllama()?.host;
  } else if (provider === 'Anthropic') {
    endpoint = modelConfig.getAnthropic()?.baseUrl;
  } else if (provider === 'OpenAI') {
    endpoint = modelConfig.getOpenAI()?.baseUrl;
  }

  const displayName =
    modelConfig.getAnnotations()?.[DISPLAY_NAME_ANNOTATION] ?? '';

  return {
    noCredential: !modelConfig.getApiKeySecret(),
    name: modelConfig.getName(),
    displayName,
    provider,
    model: modelConfig.getModel() ?? '',
    endpoint: endpoint ?? '',
    projectID: vertex?.projectID ?? '',
    location: vertex?.location ?? '',
    insecureSkipTlsVerify: modelConfig.getTls()?.disableVerify === true,
    ...storedModelSettings(modelConfig),
  };
}

/**
 * Who owns this ModelConfig, when it is not the portal: a human-readable name
 * for the tool whose reconciler would fight portal edits, or `undefined` when
 * the portal may write it.
 *
 * Tool-owned means rendered by Helm, applied by a Flux Kustomization, or
 * labeled `app.kubernetes.io/managed-by` by anything other than the portal
 * itself (agentlab, for one, prunes and re-asserts its models on every run).
 * A CR with no markers at all — hand-applied with kubectl — is *not*
 * tool-owned: adopting those into portal management is the point.
 */
export function modelConfigOwner(modelConfig: ModelConfig): string | undefined {
  const provenance = readProvenance(modelConfig);

  if (provenance.helmRelease || provenance.fluxHelmRelease) {
    return 'Helm';
  }
  if (provenance.fluxKustomization) {
    return 'Flux';
  }
  if (
    provenance.managedBy &&
    provenance.managedBy !== BACKSTAGE_FIELD_MANAGER
  ) {
    return provenance.managedBy;
  }

  return undefined;
}

/** The `app.kubernetes.io/managed-by` value of what agent-manager writes. */
export const AGENT_MANAGER_MANAGED_BY = 'agent-manager';

/** The `app.kubernetes.io/managed-by` value of what model-manager writes. */
export const MODEL_MANAGER_MANAGED_BY = 'model-manager';

/** Whether model-manager wrote this model, also where Flux applies it. */
export function isManagedByModelManager(modelConfig: ModelConfig): boolean {
  return readProvenance(modelConfig).managedBy === MODEL_MANAGER_MANAGED_BY;
}

/** The label model-manager puts on the ModelConfig of a model it serves. */
const SERVING_BACKEND_LABEL = 'model-manager.giantswarm.io/backend';

/**
 * Whether one of the managers the portal saves models through wrote this one:
 * agent-manager, or model-manager unless the ModelConfig belongs to a serving
 * backend, which model-manager changes with the served model only.
 */
function isEditableManagerModel(modelConfig: ModelConfig): boolean {
  const owner = modelConfigOwner(modelConfig);
  return (
    owner === AGENT_MANAGER_MANAGED_BY ||
    (owner === MODEL_MANAGER_MANAGED_BY && !isServingBackendModel(modelConfig))
  );
}

function isServingBackendModel(modelConfig: ModelConfig): boolean {
  return Boolean(modelConfig.getLabels()?.[SERVING_BACKEND_LABEL]);
}

/**
 * Whether a model's edit owner is not known yet: agent-manager or
 * model-manager wrote it, in a namespace no organization is known for
 * ({@link modelOrganizationOf}), while the platform's namespace on its
 * installation is not known (`platform`). It may be the installation's own
 * model, which the portal saves through them, so it is neither withheld as
 * theirs nor offered.
 */
export function isEditOwnerUndecided(
  modelConfig: ModelConfig,
  directory: OrganizationDirectory,
  platform: string | undefined,
  /** The person's organizations on the model's installation. */
  listing: OrganizationListing | undefined,
): boolean {
  return (
    !platform &&
    isEditableManagerModel(modelConfig) &&
    !modelOrganizationOf(modelConfig.getNamespace() ?? '', directory, listing)
  );
}

/**
 * Who would revert an edit made with the portal's form ({@link
 * modelConfigOwner}), except that agent-manager and model-manager are no
 * owners to step back for: the form saves an installation's or an
 * organization's model ({@link modelOrganizationOf}) through them. A model of
 * a serving backend stays model-manager's: it changes with the served model.
 */
export function modelConfigEditOwner(
  modelConfig: ModelConfig,
  {
    directory,
    listing,
    platform,
    contentMode,
  }: {
    directory: OrganizationDirectory;
    /**
     * The person's organizations on the model's installation
     * (`list_organizations`): they name the public namespaces of their own
     * organizations. `undefined` while unknown.
     */
    listing: OrganizationListing | undefined;
    /**
     * The platform's namespace on the model's installation (`get_info`'s
     * `namespaces.default`), where agent-manager writes the installation's
     * models; `undefined` while unknown.
     */
    platform: string | undefined;
    /**
     * How the organization's content is written
     * (`useOrganizationContentModeOf`): in mode commit a model Flux applies
     * from the organization's git path is no owner to step back for either,
     * since the form changes it by pull request.
     */
    contentMode?: OrganizationWriteMode;
  },
): string | undefined {
  const owner = modelConfigOwner(modelConfig);
  const namespace = modelConfig.getNamespace() ?? '';
  const isOrganizations =
    modelOrganizationOf(namespace, directory, listing) !== undefined;
  if (
    isEditableManagerModel(modelConfig) &&
    (isPlatformNamespace(namespace, platform) || isOrganizations)
  ) {
    return undefined;
  }
  if (
    owner === 'Flux' &&
    contentMode === 'commit' &&
    isOrganizations &&
    isEditableInGit(modelConfig)
  ) {
    return undefined;
  }
  return owner;
}

/**
 * A ModelConfig a Flux Kustomization applies that no other tool claims: no
 * Helm release, and `app.kubernetes.io/managed-by` absent or agent-manager's
 * or model-manager's or the portal's, the owners mode commit writes for. A
 * model of a serving backend is none.
 */
function isEditableInGit(modelConfig: ModelConfig): boolean {
  const provenance = readProvenance(modelConfig);
  return (
    Boolean(provenance.fluxKustomization) &&
    !provenance.helmRelease &&
    !provenance.fluxHelmRelease &&
    (!provenance.managedBy ||
      provenance.managedBy === AGENT_MANAGER_MANAGED_BY ||
      (provenance.managedBy === MODEL_MANAGER_MANAGED_BY &&
        !isServingBackendModel(modelConfig)) ||
      provenance.managedBy === BACKSTAGE_FIELD_MANAGER)
  );
}
