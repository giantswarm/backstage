import { useRef, useState } from 'react';
import { makeStyles } from '@material-ui/core';
import { Alert, Button, Flex, Text, TextField } from '@backstage/ui';
import {
  FactList,
  PageSection,
  useFieldValidation,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentManagerInfo } from '../../hooks/useAgentManager';
import { useOrganizationAdminsUpdate } from '../../hooks/useOrganization';
import {
  adminsOf,
  CONNECTOR_PREFIX_HINT,
  CONTENT_PULL_REQUEST_NEXT,
  CONTENT_PULL_REQUEST_UNCHANGED,
  organizationContentMode,
  type ListedOrganization,
  type OrganizationAdmins,
} from '../../lib/organizations';
import { PullRequestOutcome } from '../PullRequestOutcome';

type AdminKind = 'group' | 'person';

const KEY: Record<AdminKind, keyof OrganizationAdmins> = {
  group: 'adminGroups',
  person: 'adminUsers',
};

const useStyles = makeStyles({
  names: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--bui-space-1)',
  },
  name: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 'var(--bui-space-3)',
    minWidth: 0,
  },
  nameText: {
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
});

/** The field and button that add one admin of a kind. */
function AddAdmin({
  kind,
  current,
  isDisabled,
  changesDisabledBy,
  onAdd,
}: {
  kind: AdminKind;
  current: string[];
  isDisabled: boolean;
  changesDisabledBy?: string;
  onAdd: (name: string, onAdded: () => void) => void;
}) {
  const [name, setName] = useState('');
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope);
  const trimmed = name.trim();
  let error: string | undefined;
  if (!trimmed) {
    error = `Enter the ${kind === 'group' ? "group's name" : "person's user name"}.`;
  } else if (current.includes(trimmed)) {
    error = `${trimmed} is an admin already.`;
  }

  return (
    <Flex direction="column" gap="2" align="start" ref={scope}>
      <TextField
        label={kind === 'group' ? 'Add a group' : 'Add a person'}
        description={
          kind === 'group'
            ? `An identity provider group, as the cluster sees it. ${CONNECTOR_PREFIX_HINT}`
            : `Their user name, as the cluster sees it, when no group fits. ${CONNECTOR_PREFIX_HINT}`
        }
        isDisabled={isDisabled}
        aria-describedby={changesDisabledBy}
        value={name}
        onChange={setName}
        {...validation.textFieldProps(`admin-${kind}`, error)}
      />
      <Button
        variant="secondary"
        size="small"
        aria-label={kind === 'group' ? 'Add admin group' : 'Add admin person'}
        isDisabled={isDisabled}
        aria-describedby={changesDisabledBy}
        onPress={() => {
          if (error) {
            validation.reveal();
            return;
          }
          onAdd(trimmed, () => {
            setName('');
            validation.reset();
          });
        }}
      >
        Add
      </Button>
    </Flex>
  );
}

/** The admins of one kind, each with Remove, and the field to add one. */
function AdminNames({
  kind,
  names,
  mayChange,
  isDisabled,
  removing,
  changesDisabledBy,
  onRemove,
  onAdd,
}: {
  kind: AdminKind;
  names: string[];
  mayChange: boolean;
  isDisabled: boolean;
  /** The name a pending write removes. */
  removing?: string;
  changesDisabledBy?: string;
  onRemove: (name: string) => void;
  onAdd: (name: string, onAdded: () => void) => void;
}) {
  const classes = useStyles();
  return (
    <Flex direction="column" gap="3">
      {names.length > 0 ? (
        <ul
          className={classes.names}
          aria-label={kind === 'group' ? 'Admin groups' : 'Admin people'}
        >
          {names.map(name => (
            <li key={name} className={classes.name}>
              <Text variant="body-medium" className={classes.nameText}>
                {name}
              </Text>
              {mayChange && (
                <Button
                  size="small"
                  variant="secondary"
                  aria-label={`Remove ${name} as admin`}
                  isDisabled={isDisabled}
                  aria-describedby={changesDisabledBy}
                  onPress={() => onRemove(name)}
                >
                  {removing === name ? 'Removing…' : 'Remove'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Text variant="body-medium" color="secondary">
          None
        </Text>
      )}
      {mayChange && (
        <AddAdmin
          kind={kind}
          current={names}
          isDisabled={isDisabled}
          changesDisabledBy={changesDisabledBy}
          onAdd={onAdd}
        />
      )}
    </Flex>
  );
}

/**
 * The organization's admins, as its `Organization` names them
 * (`spec.admins`, the summary `list_organizations` gives a person who
 * manages it), edited in place by that person: each add and each remove
 * sends both kinds whole to `update_organization`. A refusal is
 * agent-manager's, shown in its words. The operator then binds them to
 * `agent-platform:admin` in the organization namespace. For an organization
 * applied from git, a change opens a pull request and nothing is bound until
 * it is merged.
 */
export function OrganizationAdminsSection({
  installation,
  organization,
  changesDisabledBy,
}: {
  installation: string;
  organization: ListedOrganization;
  changesDisabledBy?: string;
}) {
  const current = adminsOf(organization.organization?.admins);
  const mayChange = organization.permissions.manage;
  const update = useOrganizationAdminsUpdate(installation, organization.name);
  const info = useAgentManagerInfo(installation);
  const fromGit =
    organizationContentMode(
      organization,
      info.info?.capabilities?.commit === true,
    ) === 'commit';
  const isDisabled = changesDisabledBy !== undefined || update.isPending;
  const [removing, setRemoving] = useState<string>();

  const write = (admins: OrganizationAdmins, onSuccess?: () => void) => {
    update.mutate(
      { organization, ...admins },
      {
        onSuccess: () => onSuccess?.(),
        onSettled: () => setRemoving(undefined),
      },
    );
  };

  const namesOf = (kind: AdminKind) =>
    kind === 'group' ? current.adminGroups : current.adminUsers;

  const fact = (kind: AdminKind) => ({
    label: kind === 'group' ? 'Groups' : 'People',
    value: (
      <AdminNames
        kind={kind}
        names={namesOf(kind)}
        mayChange={mayChange}
        isDisabled={isDisabled}
        removing={removing}
        changesDisabledBy={changesDisabledBy}
        onRemove={name => {
          setRemoving(name);
          write({
            ...current,
            [KEY[kind]]: namesOf(kind).filter(other => other !== name),
          });
        }}
        onAdd={(name, onAdded) =>
          write({ ...current, [KEY[kind]]: [...namesOf(kind), name] }, onAdded)
        }
      />
    ),
  });

  return (
    <PageSection
      title="Admins"
      description="Admins manage everything related to an organization, including membership."
    >
      {mayChange && fromGit && (
        <Text variant="body-medium" color="secondary">
          This organization is applied from git: a change of its admins opens a
          pull request, and nothing changes until it is merged.
        </Text>
      )}
      <FactList facts={[fact('group'), fact('person')]} labelWidth={120} />
      {update.error && (
        <Alert
          status="danger"
          title="Could not change the admins"
          description={update.error.message}
        />
      )}
      {update.data?.commit && (
        <PullRequestOutcome
          commit={update.data.commit}
          next={CONTENT_PULL_REQUEST_NEXT}
          unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
          testId="organization-admins-pull-request"
        />
      )}
    </PageSection>
  );
}
