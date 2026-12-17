import { type FormEvent, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Flex,
  Select,
  Text,
  TextField,
} from '@backstage/ui';
import { isValidDNSSubdomainName } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  BusyDialog,
  DIALOG_FORM_STYLE,
  useFieldValidation,
  useSelectFieldError,
} from '@giantswarm/backstage-plugin-ui-react';
import { organizationOwnerLabel } from '@giantswarm/backstage-plugin-muster-react';

import {
  egressPolicyTargetKey,
  type EgressPolicyTarget,
} from '../../hooks/useEgressPolicyAccess';
import type { NetworkPolicyRow } from '../../hooks/useNetworkPolicies';
import { useOrganizationContentModeOf } from '../../hooks/useOrganizationContentMode';
import { useSaveEgressPolicy } from '../../hooks/useSaveEgressPolicy';
import {
  AgentManagerError,
  type EgressDestination,
} from '../../lib/agentManager';
import {
  CONTENT_PULL_REQUEST_NEXT,
  CONTENT_PULL_REQUEST_UNCHANGED,
} from '../../lib/organizations';
import { PullRequestOutcome } from '../PullRequestOutcome';
import { credentialPairsOf } from './networkPolicyCredentials';

type OriginField = {
  id: string;
  authenticated: boolean;
  destination: EgressDestination;
};

function originField(
  destination: EgressDestination = { origin: '' },
): OriginField {
  return {
    id: crypto.randomUUID(),
    authenticated: Boolean(destination.credentialHeader),
    destination,
  };
}

function originProblem(value: string, authenticated: boolean) {
  const origin = value.trim().replace(/\/$/, '');
  if (!origin) return 'Enter an origin.';
  const match = /^(https?|tls):\/\/([^:/?#@\\\s]+)(?::([0-9]+))?$/.exec(origin);
  if (!match || (match[1] === 'tls' && !match[3])) {
    return 'Use http://host, https://host or tls://host:port, without a path.';
  }
  if (authenticated && (match[1] !== 'https' || match[2].includes('*'))) {
    return 'A credential needs an exact HTTPS hostname.';
  }
  return undefined;
}

function policyNameProblem(name: string, duplicate: boolean) {
  if (!name) return 'Enter a policy name.';
  if (!isValidDNSSubdomainName(name)) {
    return 'Use lowercase letters, digits, hyphens and dots, starting and ending with a letter or digit.';
  }
  return duplicate ? 'A network policy already uses this name.' : undefined;
}

function headerProblem({ authenticated, destination }: OriginField) {
  if (!authenticated) return undefined;
  const header = destination.credentialHeader?.trim();
  if (!header) return 'Enter the header that receives the credential.';
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(header)) {
    return 'Use an HTTP header name, for example Authorization.';
  }
  return undefined;
}

function toDestination({
  authenticated,
  destination,
}: OriginField): EgressDestination {
  const origin = destination.origin.trim().replace(/\/$/, '');
  if (!authenticated) return { origin };
  const secret = destination.credentialSecret?.trim();
  const key = destination.credentialKey?.trim();
  return {
    origin,
    credentialHeader: destination.credentialHeader?.trim(),
    ...(destination.credentialPrefix
      ? { credentialPrefix: destination.credentialPrefix }
      : {}),
    ...(secret ? { credentialSecret: secret } : {}),
    ...(key ? { credentialKey: key } : {}),
  };
}

export function EgressPolicyDialog({
  targets,
  policy,
  policies = [],
  onClose,
}: {
  targets: EgressPolicyTarget[];
  policy?: NetworkPolicyRow;
  policies?: NetworkPolicyRow[];
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(
    () => targets[0] && egressPolicyTargetKey(targets[0]),
  );
  const [name, setName] = useState(policy?.name ?? '');
  const [origins, setOrigins] = useState(() =>
    policy?.destinations.length
      ? policy.destinations.map(originField)
      : [originField()],
  );
  const target = targets.find(
    candidate => egressPolicyTargetKey(candidate) === selected,
  );
  const credentials = new Map(
    policies
      .filter(
        row =>
          row.installation === target?.installation &&
          row.namespace === target.namespace,
      )
      .flatMap(credentialPairsOf)
      .map(pair => [`${pair.secret}/${pair.key}`, pair]),
  );
  if (policy) {
    for (const pair of credentialPairsOf(policy)) {
      credentials.set(`${pair.secret}/${pair.key}`, pair);
    }
  }
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope, { isOpen: true });
  const save = useSaveEgressPolicy();
  const mode = useOrganizationContentModeOf(
    target?.installation,
    target?.namespace,
  );
  const commit = save.data?.commit;
  const title = policy
    ? `Edit network policy ${policy.name}`
    : 'Add network policy';
  const duplicate =
    save.error instanceof AgentManagerError &&
    save.error.code === 'already_exists';
  const nameError = policyNameProblem(name.trim(), duplicate);
  const destinations = origins.map(toDestination);
  const originErrors = origins.map(
    ({ destination, authenticated }, index) =>
      originProblem(destination.origin, authenticated) ??
      (destinations.findIndex(
        entry => entry.origin === destinations[index].origin,
      ) < index
        ? 'Enter an origin that is not already in this policy.'
        : undefined),
  );
  const headerErrors = origins.map(headerProblem);
  const credentialErrors = origins.map(({ authenticated, destination }) =>
    authenticated &&
    destination.credentialSecret &&
    !credentials.has(
      `${destination.credentialSecret}/${destination.credentialKey}`,
    )
      ? 'Choose a credential from this organization.'
      : undefined,
  );

  function changeOrigin(id: string, changes: Partial<EgressDestination>) {
    setOrigins(current =>
      current.map(entry =>
        entry.id === id
          ? { ...entry, destination: { ...entry.destination, ...changes } }
          : entry,
      ),
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!target || save.isPending || commit) return;
    if (
      nameError ||
      [...originErrors, ...headerErrors, ...credentialErrors].some(Boolean)
    ) {
      validation.reveal();
      return;
    }
    save.mutate(
      {
        target,
        name: name.trim(),
        destinations,
        original: policy?.destinations,
      },
      {
        onSuccess: result => {
          if (!result.commit) onClose();
        },
      },
    );
  }

  return (
    <BusyDialog
      isOpen
      onOpenChange={open => {
        if (!open) onClose();
      }}
      isBusy={save.isPending}
      width="min(90vw, 680px)"
    >
      {close => (
        <form noValidate onSubmit={submit} style={DIALOG_FORM_STYLE}>
          <DialogHeader>{title}</DialogHeader>
          <DialogBody>
            {commit ? (
              <PullRequestOutcome
                commit={commit}
                next={CONTENT_PULL_REQUEST_NEXT}
                unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
              />
            ) : (
              <Flex direction="column" gap="4" ref={scope}>
                {!policy && targets.length > 1 ? (
                  <Select
                    label="Owner"
                    isRequired
                    isDisabled={save.isPending}
                    options={targets.map(candidate => ({
                      id: egressPolicyTargetKey(candidate),
                      label: `${organizationOwnerLabel(candidate.ownerName, candidate.kind === 'public')} · ${candidate.installation}`,
                    }))}
                    selectedKey={selected ?? null}
                    onSelectionChange={key => {
                      if (key) setSelected(String(key));
                      save.reset();
                    }}
                  />
                ) : (
                  target && (
                    <Text>
                      {organizationOwnerLabel(
                        target.ownerName,
                        target.kind === 'public',
                      )}{' '}
                      · {target.installation}
                    </Text>
                  )
                )}
                {!policy && (
                  <TextField
                    label="Name"
                    isRequired
                    isDisabled={save.isPending}
                    description="Use lowercase letters, digits, hyphens and dots."
                    value={name}
                    onChange={value => {
                      setName(value);
                      if (duplicate) save.reset();
                    }}
                    {...validation.textFieldProps('name', nameError)}
                  />
                )}
                {origins.map(({ id, authenticated, destination }, index) => (
                  <Flex
                    direction="column"
                    gap="2"
                    key={id}
                    role="group"
                    aria-label={`Origin ${index + 1}`}
                  >
                    <TextField
                      label={`Origin ${index + 1}`}
                      description="For example https://api.example.com or https://*.example.com."
                      isRequired
                      isDisabled={save.isPending}
                      value={destination.origin}
                      onChange={origin => changeOrigin(id, { origin })}
                      {...validation.textFieldProps(
                        `${id}-origin`,
                        originErrors[index],
                      )}
                    />
                    <Checkbox
                      isSelected={authenticated}
                      isDisabled={save.isPending}
                      onChange={checked =>
                        setOrigins(current =>
                          current.map(entry =>
                            entry.id === id
                              ? { ...entry, authenticated: checked }
                              : entry,
                          ),
                        )
                      }
                    >
                      Send a credential to this origin
                    </Checkbox>
                    {authenticated && (
                      <>
                        <TextField
                          label="Credential header"
                          isRequired
                          isDisabled={save.isPending}
                          value={destination.credentialHeader ?? ''}
                          onChange={credentialHeader =>
                            changeOrigin(id, { credentialHeader })
                          }
                          {...validation.textFieldProps(
                            `${id}-header`,
                            headerErrors[index],
                          )}
                        />
                        <TextField
                          label="Header prefix"
                          secondaryLabel="optional"
                          description="Text before the value, including any spaces. For example, Bearer followed by a space."
                          isDisabled={save.isPending}
                          value={destination.credentialPrefix ?? ''}
                          onChange={credentialPrefix =>
                            changeOrigin(id, { credentialPrefix })
                          }
                        />
                        <CredentialChoice
                          credentials={credentials}
                          destination={destination}
                          disabled={save.isPending}
                          error={validation.errorFor(
                            `${id}-credential`,
                            credentialErrors[index],
                          )}
                          onChange={fields => changeOrigin(id, fields)}
                        />
                      </>
                    )}
                    {origins.length > 1 && (
                      <div>
                        <Button
                          variant="tertiary"
                          size="small"
                          isDisabled={save.isPending}
                          onPress={() =>
                            setOrigins(current =>
                              current.filter(entry => entry.id !== id),
                            )
                          }
                        >
                          Remove origin {index + 1}
                        </Button>
                      </div>
                    )}
                  </Flex>
                ))}
                <div>
                  <Button
                    variant="secondary"
                    isDisabled={save.isPending}
                    onPress={() =>
                      setOrigins(current => [...current, originField()])
                    }
                  >
                    Add origin
                  </Button>
                </div>
                {!target && (
                  <Alert
                    status="warning"
                    title="This organization no longer accepts policy changes here"
                  />
                )}
                {save.error && !duplicate && (
                  <Alert
                    status="danger"
                    title="Could not save network policy"
                    description={save.error.message}
                  />
                )}
              </Flex>
            )}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              isDisabled={save.isPending}
              onClick={close}
            >
              {commit ? 'Close' : 'Cancel'}
            </Button>
            {!commit && (
              <Button
                variant="primary"
                type="submit"
                isPending={save.isPending}
                isDisabled={!target}
              >
                {mode === 'commit'
                  ? 'Open pull request'
                  : 'Save network policy'}
              </Button>
            )}
          </DialogFooter>
        </form>
      )}
    </BusyDialog>
  );
}

function CredentialChoice({
  credentials,
  destination,
  disabled,
  error,
  onChange,
}: {
  credentials: ReadonlyMap<string, { secret: string; key: string }>;
  destination: EgressDestination;
  disabled: boolean;
  error?: string;
  onChange: (
    fields: Pick<EgressDestination, 'credentialSecret' | 'credentialKey'>,
  ) => void;
}) {
  const validation = useSelectFieldError(error);
  const selected = destination.credentialSecret
    ? `${destination.credentialSecret}/${destination.credentialKey}`
    : 'default';
  return (
    <>
      <Select
        label="Credential"
        description="Origins without a selected credential can share the new key created for this policy."
        isDisabled={disabled}
        selectedKey={selected}
        options={[
          { id: 'default', label: 'Use the current credential or add one' },
          ...Array.from(credentials.keys(), id => ({ id, label: id })),
        ]}
        onSelectionChange={id => {
          const pair = credentials.get(String(id));
          onChange({
            credentialSecret: pair?.secret,
            credentialKey: pair?.key,
          });
        }}
        {...validation.selectProps}
      />
      {validation.message}
    </>
  );
}
