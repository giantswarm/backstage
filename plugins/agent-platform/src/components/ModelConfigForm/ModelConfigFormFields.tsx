import {
  Card,
  CardBody,
  Flex,
  Select,
  Switch,
  Text,
  TextField,
} from '@backstage/ui';
import {
  MoreOptions,
  SectionHeader,
  type FieldValidation,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  isVertexAIProvider,
  MODEL_PROVIDER_OPTIONS,
  ModelConfigFieldErrors,
  type ModelProvider,
  ModelConfigFormValues,
  providerHasEndpoint,
} from '../../lib/modelConfigs';
import { type ModelSettingField } from '../../lib/modelSettings';
import { ModelSettingsFields } from './ModelSettingsFields';

export type ModelConfigFormFieldsProps = {
  values: ModelConfigFormValues;
  onChange: (patch: Partial<ModelConfigFormValues>) => void;
  mode: 'create' | 'edit';
  /** Each field's current problem (`modelConfigFieldErrors`). */
  errors?: ModelConfigFieldErrors;
  /**
   * The page's `useFieldValidation`, which decides when a field shows its
   * problem: once the person leaves it, or once a submit was blocked.
   */
  validation: Pick<FieldValidation, 'textFieldProps' | 'errorFor'>;
  /**
   * Whether "More options" is open. The page owns it, so a blocked submit
   * can open it on a field inside.
   */
  moreOptionsOpen: boolean;
  onMoreOptionsOpenChange: (open: boolean) => void;
  /** The providers to offer; every one the form speaks when absent. */
  providers?: readonly ModelProvider[];
  /**
   * Organization models use managed endpoints; the form asks for no override.
   */
  routed?: boolean;
  /** Whether this is a ChatGPT subscription model, which takes no endpoint. */
  subscription?: boolean;
  /**
   * Whether the save asks the person for a new key.
   */
  replaceKey?: boolean;
  onReplaceKeyChange?: (replaceKey: boolean) => void;
  /** The changed endpoint needs its key: the person cannot keep the stored one. */
  requiresNewKey?: boolean;
  /**
   * Whether to offer the model's settings (token limit, prompt caching): an
   * organization's model on an installation whose agent-manager takes them.
   */
  settings?: boolean;
  /** agent-manager's refusal of a setting, under that setting. */
  settingErrors?: Partial<Record<ModelSettingField, string>>;
};

function modelPlaceholder(provider: ModelConfigFormValues['provider']): string {
  switch (provider) {
    case 'Ollama':
      return 'e.g. qwen3:8b';
    case 'AnthropicVertexAI':
      return 'e.g. claude-sonnet-4-5@20250929';
    case 'GeminiVertexAI':
    case 'Gemini':
      return 'e.g. gemini-2.5-pro';
    default:
      return 'e.g. claude-sonnet-4-6';
  }
}

/**
 * The fields shared by the create and edit flows (`NewModelPage`). Pure
 * presentation: values and validation live with the page, which hands the
 * problems back as `errors` for each field to show under itself.
 */
export function ModelConfigFormFields({
  values,
  onChange,
  mode,
  errors = {},
  validation,
  moreOptionsOpen,
  onMoreOptionsOpenChange,
  providers,
  routed = false,
  subscription = false,
  replaceKey = false,
  onReplaceKeyChange,
  requiresNewKey = false,
  settings = false,
  settingErrors,
}: ModelConfigFormFieldsProps) {
  const providerOption = MODEL_PROVIDER_OPTIONS.find(
    option => option.id === values.provider,
  );
  const providerOptions = providers
    ? MODEL_PROVIDER_OPTIONS.filter(option => providers.includes(option.id))
    : MODEL_PROVIDER_OPTIONS;
  const hasEndpoint =
    providerHasEndpoint(values.provider) && !routed && !subscription;
  const isOllama = values.provider === 'Ollama';
  // A ChatGPT subscription model, only ever edited here, has no endpoint.
  const requiresEndpoint =
    isOllama ||
    (mode === 'create' && values.provider === 'OpenAI' && values.noCredential);
  let endpointDescription =
    'Leave empty for the provider’s own endpoint, or set a compatible one like vLLM, llama.cpp or OpenRouter. One that takes a key needs https.';
  if (isOllama) {
    endpointDescription = 'Enter the Ollama server to talk to.';
  } else if (requiresEndpoint) {
    endpointDescription =
      'Enter the endpoint that takes no key, like vLLM, llama.cpp or another compatible one.';
  }
  const { textFieldProps } = validation;
  const isVertexAI = isVertexAIProvider(values.provider);

  // The disclosure's one line of what it holds now.
  const moreOptionsSummary = [
    values.name && mode === 'create'
      ? `technical name ${values.name}`
      : undefined,
    hasEndpoint && values.insecureSkipTlsVerify
      ? 'TLS verification skipped'
      : undefined,
  ]
    .filter(Boolean)
    .join(', ');

  // A stored credential is bound to its provider.
  const providerLocked = mode === 'edit';
  let providerDescription = providerOption?.description;
  if (isVertexAI) {
    providerDescription =
      'Calls use Google Vertex AI through the platform credential provider. LLM gateway metering, rate limits and spend reporting are unavailable.';
    if (providerLocked) {
      providerDescription += ' To use another provider, add a model.';
    }
  } else if (providerLocked) {
    providerDescription =
      'It cannot be changed: the stored key is this provider’s. For another provider, add a model.';
  } else if (routed) {
    providerDescription =
      'Calls go through the platform’s LLM gateway, which passes your key on and counts the usage for your organization.';
  }

  return (
    <>
      <Card>
        <CardBody>
          <SectionHeader
            variant="title-x-small"
            title="Name"
            description="People creating agents see the model under this name."
          />
          <TextField
            label="Name"
            isRequired={mode === 'create'}
            value={values.displayName}
            onChange={displayName => onChange({ displayName })}
            placeholder="e.g. Sonnet 4.5"
            {...textFieldProps('displayName', errors.displayName)}
          />
          {values.name && (
            <Text
              as="p"
              variant="body-small"
              color="secondary"
              style={{
                marginTop: 'var(--bui-space-1)',
                overflowWrap: 'anywhere',
              }}
            >
              Its technical name is <code>{values.name}</code>;{' '}
              {mode === 'edit'
                ? 'it cannot be changed.'
                : 'it cannot be changed once the model exists.'}
            </Text>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardBody>
          <SectionHeader
            variant="title-x-small"
            title="Provider"
            description="Choose where the model runs."
          />
          <Flex direction="column" gap="4">
            <Select
              label="Provider"
              isRequired
              options={providerOptions.map(option => ({
                id: option.id,
                label: option.label,
              }))}
              selectedKey={values.provider}
              isDisabled={providerLocked}
              onSelectionChange={key => {
                if (key) {
                  onChange({
                    provider: String(key) as ModelConfigFormValues['provider'],
                  });
                }
              }}
              description={providerDescription}
            />
            {hasEndpoint && (
              <TextField
                label={isOllama ? 'Host' : 'Base URL'}
                secondaryLabel={requiresEndpoint ? undefined : 'optional'}
                isRequired={requiresEndpoint}
                value={values.endpoint}
                onChange={endpoint => onChange({ endpoint })}
                placeholder={
                  isOllama
                    ? 'http://ollama.ollama:11434'
                    : 'https://vllm.example.com/v1'
                }
                description={endpointDescription}
                {...textFieldProps('endpoint', errors.endpoint)}
              />
            )}

            {isVertexAI && (
              <TextField
                label="Google Cloud project"
                isRequired
                value={values.projectID}
                onChange={projectID => onChange({ projectID })}
                description={
                  mode === 'edit'
                    ? 'The project belongs to the existing credential. Add another model to use a different project.'
                    : 'The project Vertex AI runs the model in. The service account of the key you upload needs Vertex AI access there.'
                }
                isDisabled={mode === 'edit'}
                {...textFieldProps('projectID', errors.projectID)}
              />
            )}
            {isVertexAI && (
              <TextField
                label="Location"
                isRequired
                value={values.location}
                onChange={location => onChange({ location })}
                placeholder="e.g. europe-west4"
                description="Where Vertex AI serves the model: global, the us or eu multi-region, or a region such as europe-west4. The model must be offered there."
                {...textFieldProps('location', errors.location)}
              />
            )}
          </Flex>
        </CardBody>
      </Card>

      {values.provider !== 'Ollama' && (
        <Card>
          <CardBody>
            <SectionHeader
              variant="title-x-small"
              title="Credential"
              description="Entered in a separate window and never shown again."
            />
            {mode === 'create' && values.provider === 'OpenAI' && !routed && (
              <Switch
                label="Endpoint requires no credential"
                isSelected={values.noCredential}
                onChange={noCredential => onChange({ noCredential })}
              />
            )}
            {values.noCredential ? (
              <Text>This endpoint is used without a credential.</Text>
            ) : null}
            {!values.noCredential && mode === 'create' && (
              <Text>
                After you save, enter the key in the credential window. You may
                need to sign in there.
              </Text>
            )}
            {!values.noCredential && mode === 'edit' && (
              <Switch
                label="Enter a new key"
                isSelected={replaceKey}
                isDisabled={requiresNewKey}
                onChange={selected => onReplaceKeyChange?.(selected)}
              />
            )}
            {mode === 'edit' && (
              <Text
                as="p"
                variant="body-small"
                color="secondary"
                style={{ marginTop: 'var(--bui-space-1)' }}
              >
                {requiresNewKey
                  ? 'The endpoint changed, and the stored key is not sent to a new address. After you save, a window opens where you enter its key; that finishes saving the endpoint. The portal never sees the key.'
                  : 'Off keeps the current key. When it is on, a window opens after you save, where you enter the new key. The portal never sees it. If this model shares its key with other models or egress policies, they may get the new key too: that depends on the manager this installation runs.'}
              </Text>
            )}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardBody>
          <SectionHeader variant="title-x-small" title="Model" />
          <TextField
            label="Model"
            isRequired
            value={values.model}
            onChange={model => onChange({ model })}
            placeholder={modelPlaceholder(values.provider)}
            description="Enter the model id as the provider names it."
            {...textFieldProps('model', errors.model)}
          />
        </CardBody>
      </Card>

      {settings && (
        <ModelSettingsFields
          provider={values.provider}
          values={values}
          onChange={onChange}
          errors={settingErrors}
        />
      )}

      {/* Edit keeps nothing here without an endpoint: the technical name is
          locked and said under the name. */}
      {(mode === 'create' || hasEndpoint) && (
        <MoreOptions
          open={moreOptionsOpen}
          onOpenChange={onMoreOptionsOpenChange}
          summary={moreOptionsSummary || undefined}
        >
          <Text variant="body-small" color="secondary">
            The defaults work for most models.
          </Text>
          {mode === 'create' && (
            <TextField
              label="Technical name"
              secondaryLabel="filled in from the name"
              isRequired
              value={values.name}
              onChange={name => onChange({ name })}
              placeholder="e.g. sonnet-4-5"
              description="Lowercase letters, numbers and hyphens. Names the resource in the cluster."
              {...textFieldProps('name', errors.name)}
            />
          )}
          {hasEndpoint && (
            <Switch
              label="Skip TLS certificate verification (for endpoints with self-signed certificates)"
              isSelected={values.insecureSkipTlsVerify}
              onChange={insecureSkipTlsVerify =>
                onChange({ insecureSkipTlsVerify })
              }
            />
          )}
        </MoreOptions>
      )}
    </>
  );
}
