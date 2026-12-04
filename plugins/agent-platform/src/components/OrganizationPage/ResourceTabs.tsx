import { useRef, useState } from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  Alert,
  Button,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  Link,
  Table,
  Tag,
  TagGroup,
  Text,
  TextField,
  Select,
} from '@backstage/ui';
import {
  ConfirmDialog,
  EmptyStateCard,
  PageSection,
  StatusDot,
  StatusHint,
  tableRowId,
  useFieldValidation,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentManagerEgressPolicies } from '../../hooks/useAgentManagerEgressPolicies';
import { useAgentManagerModelConfigs } from '../../hooks/useAgentManagerModelConfigs';
import { useOrganizationConnectors } from '../../hooks/useOrganization';
import { useOrganizationAccess } from '../../hooks/useOrganizationAccess';
import {
  type CredentialRequest,
  useOrganizationCredentialRequest,
} from '../../hooks/useOrganizationCredentialRequest';
import { credentialRequestErrorMessage } from '../../lib/credentialRequestErrors';
import { reportedModelStatus } from '../../lib/customize';
import type {
  AgentManagerEgressPolicy,
  AgentManagerError,
  AgentManagerModelConfig,
} from '../../lib/agentManager';
import {
  LISTENER_PROVIDERS,
  MODEL_PROVIDER_OPTIONS,
  modelNameError,
} from '../../lib/modelConfigs';
import { slugify } from '../../lib/slugify';
import {
  INITIAL_MODEL_SETTINGS,
  modelSettingsSummary,
  type ModelSettingsValues,
  refusedSettingErrors,
} from '../../lib/modelSettings';
import { useModelSettingsSupport } from '../../hooks/useModelSettingsSupport';
import { ModelSettingsFields } from '../ModelConfigForm';
import {
  CONTENT_PULL_REQUEST_NEXT,
  CONTENT_PULL_REQUEST_UNCHANGED,
  type OrganizationConnector,
  type OrganizationNamespace,
} from '../../lib/organizations';
import {
  contentNotKustomized,
  publicWriteRefusal,
  type PublicOwner,
} from '../../lib/publicNamespaces';
import { PublicBadge } from '../PublicBadge';
import { PullRequestOutcome } from '../PullRequestOutcome';
import { WrappingCellText } from './WrappingCellText';
import { modelDetailRouteRef } from '../../routes';

/**
 * The pull request a dialog's write opened, in mode commit: the dialog stays
 * open with it, and nothing is listed until it is merged.
 */
function DialogPullRequest({
  request,
}: {
  request: ReturnType<typeof useOrganizationCredentialRequest>;
}) {
  const commit = request.data?.form ? undefined : request.data?.commit;
  return commit ? (
    <PullRequestOutcome
      commit={commit}
      next={CONTENT_PULL_REQUEST_NEXT}
      unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
      testId="organization-content-pull-request"
    />
  ) : null;
}

/** Whether a dialog's write ended in a pull request, which it shows. */
function openedPullRequest(
  request: ReturnType<typeof useOrganizationCredentialRequest>,
): boolean {
  return Boolean(request.data?.commit && !request.data.form);
}

/**
 * A credential request's refusal: the public path's missing kustomization
 * file in plain words, any other as the credential form words it.
 */
function credentialRefusalMessage(error: Error): string {
  return contentNotKustomized(error as AgentManagerError)
    ? publicWriteRefusal(error)
    : credentialRequestErrorMessage(error);
}

type TabProps = {
  installation: string;
  organization: OrganizationNamespace;
};

/**
 * A tab that writes: with `changesDisabledBy` (the id of the line that says
 * why, on Pending erase and while Erasing) its rows stay listed and every
 * change is off.
 */
type WritingTabProps = TabProps & { changesDisabledBy?: string };

/** A read's state before its rows: reading, or why it could not be read. */
function ReadState({
  isLoading,
  failure,
  noun,
}: {
  isLoading: boolean;
  failure?: { message: string };
  noun: string;
}) {
  if (isLoading) {
    return <Text color="secondary">Reading the {noun}…</Text>;
  }
  if (failure) {
    return (
      <Alert
        status="warning"
        title={`Could not read the ${noun}`}
        description={failure.message}
      />
    );
  }
  return null;
}

type ModelRow = AgentManagerModelConfig & { id: string };

/**
 * A new model of the organization: its name, provider and model id, and,
 * where the installation's agent-manager takes them, its settings (a new
 * Anthropic model caches its prompts). The
 * technical name is filled in from the name. The key
 * is not asked here: agent-manager prepares a credential request for it and
 * the next page, the credential form, takes it.
 */
function AddModelDialog({
  isOpen,
  onOpenChange,
  request,
  settings,
  isPublic = false,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  request: ReturnType<typeof useOrganizationCredentialRequest>;
  /** Whether to offer the model's settings. */
  settings: boolean;
  /** The model is the public namespace's. */
  isPublic?: boolean;
}) {
  const [name, setName] = useState('');
  const [settingsValues, setSettingsValues] = useState<ModelSettingsValues>(
    INITIAL_MODEL_SETTINGS,
  );
  const [provider, setProvider] = useState<string>(LISTENER_PROVIDERS[0]);
  const [model, setModel] = useState('');
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope, { isOpen });
  const displayName = name.trim();
  const technicalName = slugify(displayName);
  const trimmedModel = model.trim();
  // The dialog has no technical name field: a name it cannot be made from is
  // refused in terms of the name.
  let nameError: string | undefined;
  if (!displayName) {
    nameError = 'Enter a name for the model.';
  } else if (!technicalName) {
    nameError =
      'Use at least one letter a–z or digit in the name: the model’s technical name is made from them.';
  } else {
    nameError = modelNameError(technicalName);
  }
  const modelError = trimmedModel
    ? undefined
    : "Enter the provider's model id.";
  // A refused setting shows under it, and leaves once it changes.
  const settingErrors = refusedSettingErrors(request.error);
  const hasSettingError = Object.keys(settingErrors).length > 0;
  const close = (open: boolean) => {
    if (!open) {
      setName('');
      setModel('');
      setProvider(LISTENER_PROVIDERS[0]);
      setSettingsValues(INITIAL_MODEL_SETTINGS);
    }
    onOpenChange(open);
  };
  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={close}
      title={isPublic ? 'Add a public model' : 'Add a model'}
      confirmLabel="Continue to the key"
      busyLabel="Preparing…"
      isBusy={request.isPending}
      isDone={openedPullRequest(request)}
      error={
        hasSettingError || !request.error
          ? undefined
          : publicWriteRefusal(request.error)
      }
      onConfirm={() => {
        if (nameError || modelError) {
          validation.reveal();
          return;
        }
        request.mutate(
          {
            kind: 'model',
            name: technicalName,
            displayName,
            provider,
            model: trimmedModel,
            ...(settings ? { settings: settingsValues } : {}),
          },
          {
            onSuccess: ({ form, commit }) => {
              if (!form && !commit) close(false);
            },
          },
        );
      }}
    >
      <Flex direction="column" gap="3" ref={scope}>
        <TextField
          label="Name"
          description={
            technicalName
              ? `People creating agents see the model under this name. Its technical name is ${technicalName}; it cannot be changed once the model exists.`
              : 'People creating agents see the model under this name, e.g. Claude Sonnet.'
          }
          isRequired
          value={name}
          onChange={setName}
          {...validation.textFieldProps('name', nameError)}
        />
        <Select
          label="Provider"
          selectedKey={provider}
          options={LISTENER_PROVIDERS.map(id => ({
            id,
            label:
              MODEL_PROVIDER_OPTIONS.find(option => option.id === id)?.label ??
              id,
          }))}
          onSelectionChange={key => key && setProvider(String(key))}
        />
        <TextField
          label="Model"
          description="The provider's model id, e.g. claude-sonnet-4-6."
          isRequired
          value={model}
          onChange={setModel}
          {...validation.textFieldProps('model', modelError)}
        />
        {settings && (
          <ModelSettingsFields
            provider={provider}
            values={settingsValues}
            onChange={patch => {
              if (Object.keys(patch).some(field => field in settingErrors)) {
                request.reset();
              }
              setSettingsValues(previous => ({ ...previous, ...patch }));
            }}
            framed={false}
            errors={settingErrors}
          />
        )}
        <Text color="secondary">
          You enter the organization's key for it on the next page. It is never
          shown back.
        </Text>
        <DialogPullRequest request={request} />
      </Flex>
    </ConfirmDialog>
  );
}

/**
 * Asks before a new key or credential value is requested for an existing
 * object: the current one stays until the new one is saved on the form.
 */
function ReplaceCredentialDialog({
  target,
  onClose,
  request,
}: {
  target?: { label: string; request: CredentialRequest };
  onClose: () => void;
  request: ReturnType<typeof useOrganizationCredentialRequest>;
}) {
  return (
    <ConfirmDialog
      isOpen={target !== undefined}
      onOpenChange={open => !open && onClose()}
      title={target ? `Replace the credential of ${target.label}?` : ''}
      confirmLabel="Continue"
      busyLabel="Preparing…"
      isBusy={request.isPending}
      isDone={openedPullRequest(request)}
      error={
        request.error ? credentialRefusalMessage(request.error) : undefined
      }
      onConfirm={() =>
        target &&
        request.mutate(target.request, {
          onSuccess: ({ form, commit }) => {
            if (!form && !commit) onClose();
          },
        })
      }
    >
      <Flex direction="column" gap="3">
        <Text>
          You enter the new value on the next page, which lists every object
          that uses this credential and where each sends it. The current value
          stays in use until you save the new one there.
        </Text>
        <DialogPullRequest request={request} />
      </Flex>
    </ConfirmDialog>
  );
}

/**
 * An organization's models: those of its organization namespace, and, apart
 * from them, those of its public namespace, which its public agents run on.
 * The public ones show where the person's access review allows writing them
 * there: today the organization's admins.
 */
export function ModelsTab({
  installation,
  organization,
  publicNamespace,
  owner,
  changesDisabledBy,
}: WritingTabProps & {
  /** The organization's public namespace, from `list_organizations`. */
  publicNamespace?: string;
  /** The organization as the Public badge names it. */
  owner?: PublicOwner;
}) {
  return (
    <Flex direction="column" gap="5">
      <ModelsSection
        installation={installation}
        organization={organization}
        namespace={organization.namespace}
        changesDisabledBy={changesDisabledBy}
      />
      {publicNamespace && owner && (
        <ModelsSection
          installation={installation}
          organization={organization}
          namespace={publicNamespace}
          publicOwner={owner}
          changesDisabledBy={changesDisabledBy}
        />
      )}
    </Flex>
  );
}

/**
 * The models of one of the organization's namespaces, as agent-manager reads
 * its ModelConfigs (`list_model_configs`), with the default mark
 * agent-manager resolves. Every organization brings its own key: Add model
 * asks agent-manager for the model, which prepares a credential request, and
 * the person enters the key on the Dev Portal's credential form, where it is
 * never shown back. With `publicOwner`, the public namespace's: every call
 * goes out with `public: true`, and nothing shows to a person whose access
 * review does not allow adding a model there.
 */
function ModelsSection({
  installation,
  organization,
  namespace,
  publicOwner,
  changesDisabledBy,
}: WritingTabProps & {
  /** The section's namespace: the organization's, or its public one. */
  namespace: string;
  /** The organization, when `namespace` is its public namespace. */
  publicOwner?: PublicOwner;
}) {
  const off = changesDisabledBy !== undefined;
  const isPublic = publicOwner !== undefined;
  const access = useOrganizationAccess(installation, namespace);
  // The public namespace's models are read only for a person who may add
  // one there: nobody else sees them.
  const models = useAgentManagerModelConfigs(
    installation,
    isPublic && !access.models ? '' : namespace,
  );
  const request = useOrganizationCredentialRequest(installation, {
    ...organization,
    namespace,
    ...(isPublic ? { public: true } : {}),
  });
  // The settings show where the installation's agent-manager takes and
  // reports them; an older one reports none.
  const settings = useModelSettingsSupport(installation) === true;
  // Each model's page, where it is edited, made the default or deleted.
  const modelDetailLink = useRouteRef(modelDetailRouteRef);
  const [adding, setAdding] = useState(false);
  const [replacing, setReplacing] = useState<{
    label: string;
    request: CredentialRequest;
  }>();
  // A dialog open when the changes turn off closes: its confirm would write.
  const dialogs = (
    <>
      <AddModelDialog
        isOpen={adding && !off}
        onOpenChange={open => {
          setAdding(open);
          request.reset();
        }}
        request={request}
        settings={settings}
        isPublic={isPublic}
      />
      <ReplaceCredentialDialog
        target={off ? undefined : replacing}
        onClose={() => {
          setReplacing(undefined);
          request.reset();
        }}
        request={request}
      />
    </>
  );
  const addModel = access.models ? (
    <Button
      variant="secondary"
      isDisabled={off}
      aria-describedby={changesDisabledBy}
      onPress={() => setAdding(true)}
    >
      Add model
    </Button>
  ) : undefined;

  // The public namespace's models are its admins' alone: nothing shows to
  // anybody else.
  if (isPublic && !access.models) {
    return null;
  }
  if (models.isLoading || access.isLoading || models.failure) {
    return (
      <ReadState
        isLoading={models.isLoading || access.isLoading}
        failure={models.failure}
        noun={isPublic ? 'public models' : 'models'}
      />
    );
  }
  if (models.modelConfigs.length === 0) {
    // With the changes off no model is added any more; the status alert
    // above says why.
    let emptyDescription: string | undefined;
    if (isPublic) {
      emptyDescription = off
        ? undefined
        : 'Public agents run on a public model, with the organization’s own key. Add one before you create a public agent. The key is entered once and never shown back.';
    } else if (!off) {
      emptyDescription = access.models
        ? 'Add a model with your own key to run agents. The key is entered once and never shown back.'
        : 'An admin of the organization adds a model with its own key to run agents.';
    }
    return (
      <>
        <EmptyStateCard
          title={
            isPublic
              ? 'No public model yet'
              : 'This organization has no model yet'
          }
          description={emptyDescription}
          actions={addModel}
        />
        {dialogs}
      </>
    );
  }

  const columns: ColumnConfig<ModelRow>[] = [
    {
      id: 'name',
      label: 'Name',
      isRowHeader: true,
      defaultWidth: '2fr',
      cell: row => {
        const href = modelDetailLink?.({
          installation,
          namespace,
          name: row.name,
        });
        const title = row.displayName || row.name;
        if (!publicOwner) {
          return (
            <CellText
              title={title}
              description={row.displayName ? row.name : undefined}
              href={href}
            />
          );
        }
        // A public model's name keeps its badge beside it: the cell holds
        // the badge's own button, so it is no link as a whole.
        return (
          <Cell>
            <Flex align="center" gap="2" style={{ flexWrap: 'wrap' }}>
              {href ? <Link href={href}>{title}</Link> : <Text>{title}</Text>}
              <PublicBadge owner={publicOwner} noun="model" />
            </Flex>
          </Cell>
        );
      },
    },
    {
      id: 'model',
      label: 'Model',
      defaultWidth: '2fr',
      cell: row => (
        <CellText
          title={row.model ?? '—'}
          description={row.provider ?? undefined}
        />
      ),
    },
    ...(settings
      ? [
          {
            id: 'settings',
            label: 'Settings',
            defaultWidth: '2fr',
            // "Token limit 128,000" and "Prompt caching, 5 minutes" whole.
            minWidth: 200,
            cell: (row: ModelRow) => {
              const summary = modelSettingsSummary(row);
              return (
                <CellText
                  title={summary?.tokens ?? summary?.caching ?? '—'}
                  description={summary?.tokens ? summary.caching : undefined}
                />
              );
            },
          } satisfies ColumnConfig<ModelRow>,
        ]
      : []),
    {
      id: 'default',
      label: 'Default',
      defaultWidth: '1fr',
      cell: row => (
        <Cell>
          {row.default ? (
            <TagGroup aria-label={`${row.name} marks`}>
              <Tag id="default">Default</Tag>
            </TagGroup>
          ) : null}
        </Cell>
      ),
    },
    {
      id: 'status',
      label: 'Status',
      defaultWidth: '2fr',
      // "Not accepted" whole, with its dot and hint, as on Customize › Models.
      minWidth: 152,
      cell: row => {
        const status = reportedModelStatus(row);
        return (
          <Cell>
            <Flex align="center" gap="1" style={{ flexWrap: 'nowrap' }}>
              <StatusDot tone={status.tone} label={status.label} />
              <StatusHint
                subject={row.displayName || row.name}
                explanation={status.detail}
              />
            </Flex>
          </Cell>
        );
      },
    },
    {
      id: 'key',
      label: 'Key',
      defaultWidth: '1fr',
      // "Replace key" whole.
      minWidth: 110,
      cell: row => (
        <Cell>
          {access.credentials ? (
            <Button
              variant="tertiary"
              size="small"
              aria-label={`Replace the key of ${row.name}`}
              isDisabled={off}
              aria-describedby={changesDisabledBy}
              onPress={() =>
                setReplacing({
                  label: row.name,
                  request: { kind: 'model-key', name: row.name },
                })
              }
            >
              Replace key
            </Button>
          ) : null}
        </Cell>
      ),
    },
  ];
  const hasDefault = models.modelConfigs.some(model => model.default);

  return (
    <PageSection
      title={isPublic ? 'Public models' : 'Models'}
      description={
        isPublic
          ? "The models the organization's public agents run on, each with the organization's own key."
          : "The models the organization's agents run on, each with the organization's own key."
      }
      action={addModel}
    >
      <Flex direction="column" gap="3">
        {/* The public namespace holds no curated agent to run on its default. */}
        {!hasDefault && !isPublic && (
          <Alert
            status="warning"
            title="No default model"
            description="The organization's curated agents run on its default model. An admin marks one as the default."
          />
        )}
        <Table<ModelRow>
          columnConfig={columns}
          data={models.modelConfigs.map(model => ({
            ...model,
            id: tableRowId('model', model.name),
          }))}
          pagination={{ type: 'none' }}
        />
      </Flex>
      {dialogs}
    </PageSection>
  );
}

type ConnectorRow = OrganizationConnector & { id: string };

/**
 * A connector's credential Secrets and keys, once each, with the headers
 * that send each: several headers may read the same pair.
 */
function credentialPairsOf(
  connector: OrganizationConnector,
): { secret: string; key: string; headers: string[] }[] {
  const pairs = new Map<
    string,
    { secret: string; key: string; headers: string[] }
  >();
  for (const credential of connector.credentials) {
    const id = `${credential.secret}/${credential.key}`;
    const pair = pairs.get(id) ?? {
      secret: credential.secret,
      key: credential.key,
      headers: [],
    };
    pair.headers.push(credential.header);
    pairs.set(id, pair);
  }
  return [...pairs.values()];
}

/** An organization's connectors, its RemoteMCPServers. */
export function ConnectorsTab({
  installation,
  organization,
  changesDisabledBy,
}: WritingTabProps) {
  const connectors = useOrganizationConnectors(
    installation,
    organization.organization,
  );
  const request = useOrganizationCredentialRequest(installation, organization);
  const access = useOrganizationAccess(installation, organization.namespace);
  const [replacing, setReplacing] = useState<{
    label: string;
    request: CredentialRequest;
  }>();
  if (connectors.isLoading || access.isLoading || connectors.failure) {
    return (
      <ReadState
        isLoading={connectors.isLoading || access.isLoading}
        failure={connectors.failure}
        noun="connectors"
      />
    );
  }
  const rows = connectors.data ?? [];
  const columns: ColumnConfig<ConnectorRow>[] = [
    {
      id: 'name',
      label: 'Name',
      isRowHeader: true,
      defaultWidth: '2fr',
      cell: row => (
        <CellText
          title={row.name}
          description={row.curated ? 'curated by the platform' : undefined}
        />
      ),
    },
    {
      id: 'url',
      label: 'URL',
      defaultWidth: '3fr',
      cell: row => <CellText title={row.url} description={row.description} />,
    },
    {
      id: 'credentials',
      label: 'Credentials',
      defaultWidth: '2fr',
      // The header whole beside Replace credential.
      minWidth: 130,
      // Every header and Secret, read whole: the lines wrap.
      cell: row => (
        <WrappingCellText
          title={
            row.credentials.length === 0
              ? 'None'
              : row.credentials
                  .map(
                    credential => `${credential.header} ← ${credential.secret}`,
                  )
                  .join(', ')
          }
        />
      ),
    },
    {
      id: 'replace',
      label: '',
      defaultWidth: '1fr',
      // The button's whole label, on a phone too, as on the Egress tab.
      minWidth: 160,
      cell: row => {
        if (!access.credentials || row.curated) {
          return <Cell />;
        }
        // One Replace per Secret and key: a rotation writes that Secret
        // only, for every object that reads it; the connector is not sent.
        const pairs = credentialPairsOf(row);
        return (
          <Cell>
            <Flex gap="1" style={{ flexWrap: 'wrap' }}>
              {pairs.map(pair => {
                const what =
                  pairs.length === 1
                    ? row.name
                    : `${row.name} (${pair.headers.join(', ')})`;
                return (
                  <Button
                    key={`${pair.secret}/${pair.key}`}
                    variant="tertiary"
                    size="small"
                    aria-label={`Replace the credential of ${what}`}
                    isDisabled={changesDisabledBy !== undefined}
                    aria-describedby={changesDisabledBy}
                    onPress={() =>
                      setReplacing({
                        label: what,
                        request: {
                          kind: 'credential',
                          secret: pair.secret,
                          key: pair.key,
                        },
                      })
                    }
                  >
                    {pairs.length === 1
                      ? 'Replace credential'
                      : `Replace ${pair.headers.join(', ')}`}
                  </Button>
                );
              })}
            </Flex>
          </Cell>
        );
      },
    },
  ];
  return (
    <PageSection
      title="Connectors"
      description="The connectors the organization's agents reach, each credential by its Secret's name, never its value."
    >
      {rows.length === 0 ? (
        <Text color="secondary">
          The organization has no connector of its own.
        </Text>
      ) : (
        <Table<ConnectorRow>
          columnConfig={columns}
          data={rows.map(row => ({
            ...row,
            id: tableRowId('connector', row.name),
          }))}
          pagination={{ type: 'none' }}
        />
      )}
      <ReplaceCredentialDialog
        // Closed when the changes turn off: its confirm would write.
        target={changesDisabledBy === undefined ? replacing : undefined}
        onClose={() => {
          setReplacing(undefined);
          request.reset();
        }}
        request={request}
      />
    </PageSection>
  );
}

type EgressRow = AgentManagerEgressPolicy & { id: string };

/**
 * An egress policy's credential Secrets and keys, once each, with the
 * headers and origins that send each: several destinations may read the same
 * pair. A destination that names no Secret and key (none, or an
 * agent-manager older than giantswarm/agent-manager#371) gives none.
 */
function egressCredentialPairsOf(
  policy: AgentManagerEgressPolicy,
): { secret: string; key: string; headers: string[]; origins: string[] }[] {
  const pairs = new Map<
    string,
    { secret: string; key: string; headers: string[]; origins: string[] }
  >();
  for (const destination of policy.destinations) {
    const { credentialSecret: secret, credentialKey: key } = destination;
    if (!secret || !key) {
      continue;
    }
    const id = `${secret}/${key}`;
    const pair = pairs.get(id) ?? { secret, key, headers: [], origins: [] };
    if (
      destination.credentialHeader &&
      !pair.headers.includes(destination.credentialHeader)
    ) {
      pair.headers.push(destination.credentialHeader);
    }
    pair.origins.push(destination.origin);
    pairs.set(id, pair);
  }
  return [...pairs.values()];
}

/**
 * What tells a policy's pairs apart: their headers, as on the Connectors
 * tab, or their origins when two pairs have the same headers.
 */
function egressPairNames(
  pairs: ReturnType<typeof egressCredentialPairsOf>,
): string[] {
  const byHeaders = pairs.map(pair => pair.headers.join(', '));
  return byHeaders.every(
    (name, index) => name && byHeaders.indexOf(name) === index,
  )
    ? byHeaders
    : pairs.map(pair => pair.origins.join(', '));
}

/** An organization's egress policies: the origins its agents may reach. */
export function EgressTab({
  installation,
  organization,
  changesDisabledBy,
}: WritingTabProps) {
  const policies = useAgentManagerEgressPolicies(
    installation,
    organization.namespace,
  );
  const request = useOrganizationCredentialRequest(installation, organization);
  const access = useOrganizationAccess(installation, organization.namespace);
  const [replacing, setReplacing] = useState<{
    label: string;
    request: CredentialRequest;
  }>();
  if (policies.isLoading || access.isLoading || policies.failure) {
    return (
      <ReadState
        isLoading={policies.isLoading || access.isLoading}
        failure={policies.failure}
        noun="egress policies"
      />
    );
  }
  // One Replace per Secret and key: a rotation writes that Secret only, for
  // every object that reads it; the policy and its destinations are not
  // sent. `managedBy` (app.kubernetes.io/managed-by, Helm for one) does not
  // say the platform owns the policy: agent-manager refuses a copy the
  // platform curates, and the dialog says why.
  const replaceable = (row: AgentManagerEgressPolicy) =>
    access.credentials ? egressCredentialPairsOf(row) : [];
  const columns: ColumnConfig<EgressRow>[] = [
    {
      id: 'name',
      label: 'Name',
      isRowHeader: true,
      defaultWidth: '1fr',
      cell: row => <CellText title={row.name} />,
    },
    {
      id: 'origins',
      label: 'Origins',
      defaultWidth: '3fr',
      cell: row => (
        <CellText
          title={row.destinations
            .map(destination =>
              destination.credentialHeader
                ? `${destination.origin} (adds ${destination.credentialHeader})`
                : destination.origin,
            )
            .join(', ')}
        />
      ),
    },
  ];
  // Without a credential to replace, the tab stays as it was: no empty
  // column.
  if (policies.egressPolicies.some(row => replaceable(row).length > 0)) {
    columns.push({
      id: 'replace',
      label: '',
      defaultWidth: '1fr',
      // The button's whole label, on a phone too.
      minWidth: 160,
      cell: row => {
        const pairs = replaceable(row);
        const names = egressPairNames(pairs);
        return (
          <Cell>
            <Flex gap="1" style={{ flexWrap: 'wrap' }}>
              {pairs.map((pair, index) => {
                const what =
                  pairs.length === 1
                    ? row.name
                    : `${row.name} (${names[index]})`;
                return (
                  <Button
                    key={`${pair.secret}/${pair.key}`}
                    variant="tertiary"
                    size="small"
                    aria-label={`Replace the credential of ${what}`}
                    isDisabled={changesDisabledBy !== undefined}
                    aria-describedby={changesDisabledBy}
                    onPress={() =>
                      setReplacing({
                        label: what,
                        request: {
                          kind: 'credential',
                          secret: pair.secret,
                          key: pair.key,
                        },
                      })
                    }
                  >
                    {pairs.length === 1
                      ? 'Replace credential'
                      : `Replace ${names[index]}`}
                  </Button>
                );
              })}
            </Flex>
          </Cell>
        );
      },
    });
  }
  return (
    <PageSection
      title="Egress"
      description="The origins the organization's agents may reach besides their own, and the credential header the egress gateway adds."
    >
      {policies.egressPolicies.length === 0 ? (
        <Text color="secondary">The organization has no egress policy.</Text>
      ) : (
        <Table<EgressRow>
          columnConfig={columns}
          data={policies.egressPolicies.map(policy => ({
            ...policy,
            id: tableRowId('egress-policy', policy.name),
          }))}
          pagination={{ type: 'none' }}
        />
      )}
      <ReplaceCredentialDialog
        // Closed when the changes turn off: its confirm would write.
        target={changesDisabledBy === undefined ? replacing : undefined}
        onClose={() => {
          setReplacing(undefined);
          request.reset();
        }}
        request={request}
      />
    </PageSection>
  );
}
