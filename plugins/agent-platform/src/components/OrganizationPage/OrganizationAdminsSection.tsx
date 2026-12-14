import { useEffect, useRef, useState } from 'react';
import { identityApiRef, useApi } from '@backstage/frontend-plugin-api';
import { makeStyles } from '@material-ui/core';
import { Alert, Button, Flex, Text, TextField } from '@backstage/ui';
import {
  ConfirmDialog,
  FactList,
  PageSection,
  useFieldValidation,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentManagerInfo } from '../../hooks/useAgentManager';
import { useOrganizationAdminsUpdate } from '../../hooks/useOrganization';
import {
  CONNECTOR_PREFIX_HINT,
  CONTENT_PULL_REQUEST_NEXT,
  CONTENT_PULL_REQUEST_UNCHANGED,
  organizationContentMode,
  sameAdmins,
  type ListedOrganization,
  type OrganizationAdmins,
  type OrganizationCommit,
} from '../../lib/organizations';
import { PullRequestOutcome } from '../PullRequestOutcome';
import { GitOpsUnconfirmedNote } from './GitOpsUnconfirmedNote';

type AdminKind = 'group' | 'person';

type AdminRef = { kind: AdminKind; name: string };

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
  // With Add and its field, the fact list's own padding leaves the last
  // control close to the rule under it: one more step, open or closed.
  editable: {
    paddingBottom: 'var(--bui-space-2)',
  },
});

/**
 * The signed-in person's email, as their profile gives it, to tell them
 * apart among the admins. Absent until read, and where the profile has none.
 */
function useOwnEmail(): string | undefined {
  const identityApi = useApi(identityApiRef);
  const [email, setEmail] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    identityApi
      .getProfileInfo()
      .then(info => {
        if (!cancelled) setEmail(info.email?.trim() || undefined);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [identityApi]);
  return email;
}

/** A person admin's name is the email, with or without a connector prefix. */
function isOwnEntry(admin: AdminRef, email: string | undefined): boolean {
  if (admin.kind !== 'person' || !email) {
    return false;
  }
  const name = admin.name.toLowerCase();
  const own = email.toLowerCase();
  return name === own || name.endsWith(`:${own}`);
}

/**
 * Add group or Add person, which opens the field that adds one admin of that
 * kind, with its submit and Cancel. Cancel, Escape and a successful add
 * close it and return focus to the button; a failed add leaves it open.
 */
function AddAdmin({
  kind,
  current,
  isDisabled,
  isBusy,
  changesDisabledBy,
  onAdd,
}: {
  kind: AdminKind;
  current: string[];
  isDisabled: boolean;
  /** A write of the admins is under way. */
  isBusy: boolean;
  changesDisabledBy?: string;
  onAdd: (name: string, onAdded: () => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closed = useRef(false);
  useEffect(() => {
    if (!open && closed.current) {
      closed.current = false;
      opener.current?.focus();
    }
  }, [open]);
  const close = () => {
    closed.current = true;
    setOpen(false);
  };
  const noun = kind === 'group' ? 'group' : 'person';

  if (!open) {
    return (
      <div>
        <Button
          ref={opener}
          variant="secondary"
          size="small"
          aria-label={`Add ${noun} as admin`}
          isDisabled={isDisabled}
          aria-describedby={changesDisabledBy}
          onPress={() => setOpen(true)}
        >
          {`Add ${noun}`}
        </Button>
      </div>
    );
  }
  return (
    <AddAdminField
      kind={kind}
      current={current}
      isDisabled={isDisabled}
      isBusy={isBusy}
      changesDisabledBy={changesDisabledBy}
      onAdd={name => onAdd(name, close)}
      onCancel={close}
    />
  );
}

/** The open field of {@link AddAdmin}: emptied whenever it closes. */
function AddAdminField({
  kind,
  current,
  isDisabled,
  isBusy,
  changesDisabledBy,
  onAdd,
  onCancel,
}: {
  kind: AdminKind;
  current: string[];
  isDisabled: boolean;
  isBusy: boolean;
  changesDisabledBy?: string;
  onAdd: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope);
  useEffect(() => {
    scope.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, []);
  const trimmed = name.trim();
  const noun = kind === 'group' ? 'group' : 'person';
  let error: string | undefined;
  if (!trimmed) {
    error = `Enter the ${kind === 'group' ? "group's name" : "person's user name"}.`;
  } else if (current.includes(trimmed)) {
    error = `${trimmed} is an admin already.`;
  }

  return (
    <Flex
      direction="column"
      gap="2"
      align="start"
      ref={scope}
      onKeyDown={event => {
        if (event.key === 'Escape' && !isBusy) {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <TextField
        label={kind === 'group' ? 'Admin group' : 'Admin person'}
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
      <Flex gap="2">
        <Button
          variant="secondary"
          size="small"
          isDisabled={isBusy}
          onPress={onCancel}
        >
          Cancel
        </Button>
        <Button
          variant="primary"
          size="small"
          aria-label={`Add admin ${noun}`}
          isDisabled={isDisabled}
          aria-describedby={changesDisabledBy}
          onPress={() => {
            if (error) {
              validation.reveal();
              return;
            }
            onAdd(trimmed);
          }}
        >
          {isBusy ? 'Adding…' : 'Add'}
        </Button>
      </Flex>
    </Flex>
  );
}

/** The admins of one kind, each with Remove, and Add to add one. */
function AdminNames({
  kind,
  names,
  mayChange,
  isDisabled,
  isBusy,
  removing,
  changesDisabledBy,
  onRemove,
  onAdd,
}: {
  kind: AdminKind;
  names: string[];
  mayChange: boolean;
  isDisabled: boolean;
  isBusy: boolean;
  /** The admin a pending write removes. */
  removing?: AdminRef;
  changesDisabledBy?: string;
  onRemove: (name: string) => void;
  onAdd: (name: string, onAdded: () => void) => void;
}) {
  const classes = useStyles();
  return (
    <Flex
      direction="column"
      gap="3"
      className={mayChange ? classes.editable : undefined}
    >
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
                  {removing?.kind === kind && removing.name === name
                    ? 'Removing…'
                    : 'Remove'}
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
          isBusy={isBusy}
          changesDisabledBy={changesDisabledBy}
          onAdd={onAdd}
        />
      )}
    </Flex>
  );
}

/**
 * The organization's admins, as its `Organization` names them
 * (`spec.admins`): from the summary `list_organizations` gives a person who
 * manages it, else from the members that come from it. Everyone who reads
 * the organization sees them; the person who manages it edits them in
 * place: each add and each remove sends both kinds whole to
 * `update_organization`. A refusal is agent-manager's, shown in its words.
 * The operator then binds them to `agent-platform:admin` in the
 * organization namespace. For an organization applied from git, or one Flux
 * may apply (`gitOpsUnconfirmed`, whose reason the note shows), a change
 * opens a pull request; until the admins agent-manager reports change, the
 * section shows it and takes no other change, so a second pull request,
 * built from the same `spec.admins`, cannot undo the first.
 */
export function OrganizationAdminsSection({
  installation,
  name,
  admins: current,
  organization,
  changesDisabledBy,
}: {
  installation: string;
  /** The organization's name, which `update_organization` takes. */
  name: string;
  admins: OrganizationAdmins;
  /** The organization as `list_organizations` lists it to a person who manages it. */
  organization?: ListedOrganization;
  changesDisabledBy?: string;
}) {
  const mayChange = organization?.permissions.updateOrganization === true;
  const update = useOrganizationAdminsUpdate(installation, name);
  const info = useAgentManagerInfo(installation);
  const fromGit =
    organizationContentMode(
      organization,
      info.info?.capabilities?.commit === true,
    ) === 'commit';
  // Flux may apply it, unconfirmed: the note says why.
  const unconfirmed = organization?.organization?.gitOpsUnconfirmed;
  const [removing, setRemoving] = useState<AdminRef>();
  // The admin the person is asked to confirm the removal of.
  const [confirming, setConfirming] = useState<AdminRef>();
  const ownEmail = useOwnEmail();
  // The pull request a change opened, and the admins it was made from.
  const [opened, setOpened] = useState<{
    commit: OrganizationCommit;
    from: OrganizationAdmins;
  }>();
  const waiting =
    opened && sameAdmins(opened.from, current) ? opened.commit : undefined;
  const pullRequest = waiting ?? update.data?.commit;
  const isDisabled =
    changesDisabledBy !== undefined || update.isPending || Boolean(waiting);

  const write = (
    admins: OrganizationAdmins,
    onSuccess?: (commit: OrganizationCommit | undefined) => void,
  ) => {
    if (!organization) {
      return;
    }
    const from = current;
    update.mutate(
      { organization, ...admins },
      {
        onSuccess: result => {
          if (result.commit && !result.commit.unchanged) {
            setOpened({ commit: result.commit, from });
          }
          onSuccess?.(result.commit);
        },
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
        isBusy={update.isPending}
        removing={removing}
        changesDisabledBy={changesDisabledBy}
        onRemove={removed => {
          update.reset();
          setConfirming({ kind, name: removed });
        }}
        onAdd={(added, onAdded) =>
          write({ ...current, [KEY[kind]]: [...namesOf(kind), added] }, () =>
            onAdded(),
          )
        }
      />
    ),
  });

  return (
    <PageSection
      title="Admins"
      description="Admins manage everything related to an organization, including membership."
    >
      {mayChange &&
        fromGit &&
        !waiting &&
        (unconfirmed ? (
          <GitOpsUnconfirmedNote
            report={unconfirmed}
            consequence="So a change of its admins goes through a pull request, and nothing changes until it is merged."
            secondary
          />
        ) : (
          <Text variant="body-medium" color="secondary">
            This organization is applied from git: a change of its admins opens
            a pull request, and nothing changes until it is merged.
          </Text>
        ))}
      <FactList facts={[fact('group'), fact('person')]} labelWidth={120} />
      {update.error && !confirming && (
        <Alert
          status="danger"
          title="Could not change the admins"
          description={update.error.message}
        />
      )}
      {waiting && (
        <Text variant="body-medium" color="secondary">
          The admins can be changed again once this pull request is merged and
          applied.
        </Text>
      )}
      {pullRequest && (
        <PullRequestOutcome
          commit={pullRequest}
          next={CONTENT_PULL_REQUEST_NEXT}
          unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
          testId="organization-admins-pull-request"
        />
      )}
      <ConfirmDialog
        // Closed when the changes turn off: its confirm would write.
        isOpen={confirming !== undefined && changesDisabledBy === undefined}
        onOpenChange={open => {
          if (!open) {
            setConfirming(undefined);
          }
        }}
        title={
          confirming
            ? `Remove ${confirming.kind} "${confirming.name}" as admin?`
            : ''
        }
        confirmLabel="Remove"
        busyLabel="Removing…"
        destructive
        isBusy={update.isPending}
        isDone={Boolean(update.data?.commit)}
        error={
          update.error && confirming ? (
            <>
              <strong>{confirming.name} was not removed.</strong>{' '}
              {update.error.message}
            </>
          ) : undefined
        }
        onConfirm={() => {
          if (!confirming) {
            return;
          }
          const { kind, name: removed } = confirming;
          setRemoving(confirming);
          write(
            {
              ...current,
              [KEY[kind]]: namesOf(kind).filter(other => other !== removed),
            },
            commit => {
              // In mode commit the dialog stays with the pull request.
              if (!commit) setConfirming(undefined);
            },
          );
        }}
      >
        {confirming && (
          <Flex direction="column" gap="3">
            <Text>
              {confirming.name} is then no longer an admin of this organization.
            </Text>
            {isOwnEntry(confirming, ownEmail) && (
              <Text weight="bold">
                This is you: you lose your admin rights in this organization,
                unless one of its admin groups includes you.
              </Text>
            )}
            {current.adminGroups.length + current.adminUsers.length === 1 && (
              <Text weight="bold">
                This is the last admin: no one is left to manage the
                organization or its members.
              </Text>
            )}
            {update.data?.commit && (
              <PullRequestOutcome
                commit={update.data.commit}
                next={CONTENT_PULL_REQUEST_NEXT}
                unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
                testId="organization-admin-removal-pull-request"
              />
            )}
          </Flex>
        )}
      </ConfirmDialog>
    </PageSection>
  );
}
