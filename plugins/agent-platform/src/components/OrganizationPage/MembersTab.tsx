import { useEffect, useRef, useState } from 'react';
import { makeStyles } from '@material-ui/core';
import {
  Alert,
  Button,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  Radio,
  RadioGroup,
  Select,
  Table,
  Text,
  TextField,
} from '@backstage/ui';
import {
  ConfirmDialog,
  PageSection,
  useFieldValidation,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  useOrganizationMembers,
  useOrganizationMemberWrites,
} from '../../hooks/useOrganization';
import { useOrganizationAccess } from '../../hooks/useOrganizationAccess';
import {
  CONTENT_PULL_REQUEST_NEXT,
  CONTENT_PULL_REQUEST_UNCHANGED,
  CONNECTOR_PREFIX_HINT,
  MEMBER_FORM_ROLES,
  adminsOf,
  adminsOfMembers,
  MEMBER_ROLE_DESCRIPTIONS,
  memberKindLabel,
  memberRoleLabel,
  type ListedOrganization,
  type MemberFormRole,
  type MemberRequest,
  type OrganizationMember,
  type OrganizationNamespace,
} from '../../lib/organizations';
import { PullRequestOutcome } from '../PullRequestOutcome';
import { OrganizationAdminsSection } from './OrganizationAdminsSection';

/** A group comes first: membership then changes in the identity provider. */
type MemberKind = 'group' | 'person';

type MemberRow = OrganizationMember & { id: string };

function memberRequest(
  organization: string,
  kind: MemberKind,
  name: string,
  role?: MemberFormRole,
): MemberRequest {
  return kind === 'group'
    ? { organization, group: name, ...(role ? { role } : {}) }
    : { organization, user: name, ...(role ? { role } : {}) };
}

const useStyles = makeStyles({
  // bui marks a disabled field box with `data-disabled` and only fades it,
  // and the agent shell paints every field box white with an edge: a
  // disabled one then looks like an active one next to the greyed radios
  // and button. It takes the look of a disabled bui secondary button (the
  // Remove buttons) instead: the buttons' fill (the agent shell's, bui's
  // raised neutral outside it), no edge, the disabled text colour.
  form: {
    '& .bui-Input[data-disabled], & .bui-SelectTrigger[data-disabled]': {
      opacity: 1,
      backgroundColor: 'var(--agent-shell-button-bg, var(--bui-bg-neutral-2))',
      boxShadow: 'none',
      color: 'var(--bui-fg-disabled)',
      cursor: 'not-allowed',
    },
    // The selector's value sets its own text colour.
    '& .bui-SelectTrigger[data-disabled] .bui-SelectValue': {
      color: 'var(--bui-fg-disabled)',
    },
  },
  heading: {
    margin: 0,
  },
  // Between the members and the admins.
  divider: {
    width: '100%',
    margin: 'var(--bui-space-3) 0',
    border: 'none',
    borderTop: '1px solid var(--bui-border-1)',
  },
});

/**
 * The form that binds a group (first) or a person to a role, shown on
 * demand. A live add closes it; a pull request stays in it until Close.
 */
function AddMember({
  installation,
  organization,
  changesDisabledBy,
  onClose,
}: {
  installation: string;
  organization: OrganizationNamespace;
  changesDisabledBy?: string;
  onClose: () => void;
}) {
  const classes = useStyles();
  const off = changesDisabledBy !== undefined;
  const { add } = useOrganizationMemberWrites(installation, organization);
  const [kind, setKind] = useState<MemberKind>('group');
  const [name, setName] = useState('');
  const [role, setRole] = useState<MemberFormRole>('user');
  const trimmed = name.trim();
  const noun = kind === 'group' ? 'group' : 'person';
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope);
  // Opened from the Add member button, which it replaces: the person goes on
  // in the form, at its first choice.
  useEffect(() => {
    scope.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, []);
  const nameError = trimmed
    ? undefined
    : `Enter the ${noun === 'group' ? "group's name" : "person's user name"}.`;

  return (
    <Flex direction="column" gap="3" ref={scope} className={classes.form}>
      <Text
        as="h3"
        variant="body-large"
        weight="bold"
        className={classes.heading}
      >
        Add a member
      </Text>
      <RadioGroup
        aria-label="Kind of member"
        orientation="horizontal"
        isDisabled={off}
        aria-describedby={changesDisabledBy}
        value={kind}
        onChange={value => {
          setKind(value as MemberKind);
          add.reset();
        }}
      >
        <Radio value="group">Group</Radio>
        <Radio value="person">Person</Radio>
      </RadioGroup>
      <Flex direction="column" gap="3" align="start">
        <TextField
          label={kind === 'group' ? 'Group' : 'Person'}
          description={
            kind === 'group'
              ? `An identity provider group, as the cluster sees it. Its members change in the identity provider. ${CONNECTOR_PREFIX_HINT}`
              : `Their user name, as the cluster sees it, when no group fits. ${CONNECTOR_PREFIX_HINT}`
          }
          isRequired
          isDisabled={off}
          aria-describedby={changesDisabledBy}
          value={name}
          onChange={setName}
          {...validation.textFieldProps('name', nameError)}
        />
        <Select
          label="Role"
          isDisabled={off}
          aria-describedby={changesDisabledBy}
          selectedKey={role}
          description="Admins are not added here: they are the organization's admins, below."
          options={MEMBER_FORM_ROLES.map(id => ({
            id,
            label: memberRoleLabel(id),
            description: MEMBER_ROLE_DESCRIPTIONS[id],
          }))}
          onSelectionChange={key => {
            if (key) {
              setRole(key as MemberFormRole);
            }
          }}
        />
        <Flex gap="2">
          <Button
            variant="secondary"
            isDisabled={add.isPending}
            onPress={onClose}
          >
            {add.data?.commit ? 'Close' : 'Cancel'}
          </Button>
          <Button
            variant="primary"
            isDisabled={off || add.isPending}
            aria-describedby={changesDisabledBy}
            onPress={() => {
              if (nameError) {
                validation.reveal();
                return;
              }
              add.mutate(
                memberRequest(organization.organization, kind, trimmed, role),
                {
                  onSuccess: result => {
                    if (result.commit) {
                      setName('');
                    } else {
                      onClose();
                    }
                  },
                },
              );
            }}
          >
            {add.isPending ? 'Adding…' : `Add ${noun}`}
          </Button>
        </Flex>
      </Flex>
      {add.error && (
        <Alert
          status="danger"
          title={`Could not add the ${noun}`}
          description={add.error.message}
        />
      )}
      {add.data?.commit && (
        <PullRequestOutcome
          commit={add.data.commit}
          next={CONTENT_PULL_REQUEST_NEXT}
          unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
          testId="organization-member-pull-request"
        />
      )}
    </Flex>
  );
}

/**
 * An organization's members: the groups and people bound to its roles, as
 * agent-manager reads its RoleBindings (`list_organization_members`), groups
 * first, then the Add member form on demand, and the Admins section last.
 * The admins come from the `Organization` (`spec.admins`): the table leaves
 * them out, and they are changed only in the Admins section. Adding offers a
 * group first and a person second, as an editor or a user; a refusal of
 * agent-manager is shown in its words. With `changesDisabledBy` (the id of
 * the line that says why, on Pending erase and while Erasing) the members
 * stay listed and every change is off.
 */
export function MembersTab({
  installation,
  organization,
  listed,
  changesDisabledBy,
}: {
  installation: string;
  /** The organization: its name, which the tools take, and its namespace. */
  organization: OrganizationNamespace;
  /** The organization as `list_organizations` lists it, if it does. */
  listed?: ListedOrganization;
  changesDisabledBy?: string;
}) {
  const members = useOrganizationMembers(
    installation,
    organization.organization,
  );
  const { remove } = useOrganizationMemberWrites(installation, organization);
  const access = useOrganizationAccess(installation, organization.namespace);
  const [removing, setRemoving] = useState<MemberRow>();
  const [adding, setAdding] = useState(false);
  // Back on Add member once the form it replaced closes.
  const addButton = useRef<HTMLButtonElement>(null);
  const closedForm = useRef(false);
  useEffect(() => {
    if (!adding && closedForm.current) {
      closedForm.current = false;
      addButton.current?.focus();
    }
  }, [adding]);
  const classes = useStyles();
  // The admins from `spec.admins` have a section of their own; another
  // admin binding (a ServiceAccount, one made by hand) stays in the table.
  const rows = (members.data ?? []).filter(member => !member.from);
  // From the summary of a person who manages the organization, else from
  // the members, so every reader sees whom to ask.
  let admins;
  if (listed?.organization) {
    admins = adminsOf(listed.organization.admins);
  } else if (members.data) {
    admins = adminsOfMembers(members.data);
  }
  const anyAdmin =
    admins !== undefined &&
    admins.adminGroups.length + admins.adminUsers.length > 0;

  const actionsColumn: ColumnConfig<MemberRow> = {
    id: 'actions',
    label: '',
    defaultWidth: '1fr',
    // "Remove" whole, on a phone too.
    minWidth: 100,
    // Only a group or a person is removed here, as an editor or a user;
    // another subject (a ServiceAccount) where it was bound.
    cell: row =>
      row.role !== 'admin' && (row.kind === 'Group' || row.kind === 'User') ? (
        <Cell>
          <Button
            size="small"
            variant="secondary"
            aria-label={`Remove ${row.name} as ${memberRoleLabel(row.role)}`}
            isDisabled={changesDisabledBy !== undefined}
            aria-describedby={changesDisabledBy}
            onPress={() => {
              remove.reset();
              setRemoving(row);
            }}
          >
            Remove
          </Button>
        </Cell>
      ) : (
        <CellText title="" />
      ),
  };
  const columns: ColumnConfig<MemberRow>[] = [
    {
      id: 'kind',
      label: 'Kind',
      defaultWidth: '1fr',
      cell: row => <CellText title={memberKindLabel(row.kind)} />,
    },
    {
      id: 'name',
      label: 'Name',
      isRowHeader: true,
      defaultWidth: '3fr',
      cell: row => <CellText title={row.name} />,
    },
    {
      id: 'role',
      label: 'Role',
      defaultWidth: '2fr',
      cell: row => <CellText title={memberRoleLabel(row.role)} />,
    },
    // Without the right to remove, no column of empty cells.
    ...(access.removeMembers ? [actionsColumn] : []),
  ];

  let body;
  if (members.isLoading || access.isLoading) {
    body = <Text color="secondary">Reading the members…</Text>;
  } else if (members.failure) {
    body = (
      <Alert
        status="warning"
        title="Could not read the members"
        description={members.failure.message}
      />
    );
  } else if (rows.length === 0) {
    body = (
      <Text color="secondary">
        {anyAdmin
          ? 'No group or person is a member yet, besides the admins.'
          : 'No group or person is a member yet.'}
      </Text>
    );
  } else {
    body = (
      <Table<MemberRow>
        columnConfig={columns}
        data={rows.map(member => ({
          ...member,
          id: `${member.binding}/${member.kind}/${member.name}`,
        }))}
        pagination={{ type: 'none' }}
      />
    );
  }

  return (
    <Flex direction="column" gap="5">
      <PageSection
        title="Members"
        description="Members of the organization and their roles."
      >
        {body}
        {!access.isLoading &&
          !access.membersUnknown &&
          !access.addMembers &&
          !access.removeMembers && (
            // Who does, where the person might look for Add member, once the
            // API server said they may neither add nor remove: no `create`
            // and `update`, and no `update` and `delete`, on the namespace's
            // RoleBindings. A review that failed says nothing either way.
            <Text variant="body-small" color="secondary">
              Only the organization’s admins add and remove members.
            </Text>
          )}
        {access.addMembers &&
          (adding ? (
            <AddMember
              installation={installation}
              organization={organization}
              changesDisabledBy={changesDisabledBy}
              onClose={() => {
                closedForm.current = true;
                setAdding(false);
              }}
            />
          ) : (
            <div>
              <Button
                ref={addButton}
                variant="secondary"
                isDisabled={changesDisabledBy !== undefined}
                aria-describedby={changesDisabledBy}
                onPress={() => setAdding(true)}
              >
                Add member
              </Button>
            </div>
          ))}
      </PageSection>
      <ConfirmDialog
        // Closed when the changes turn off: its confirm would write.
        isOpen={removing !== undefined && changesDisabledBy === undefined}
        onOpenChange={open => {
          if (!open) {
            setRemoving(undefined);
          }
        }}
        title={
          removing
            ? `Remove ${memberKindLabel(removing.kind).toLowerCase()} "${removing.name}"?`
            : ''
        }
        confirmLabel="Remove"
        busyLabel="Removing…"
        destructive
        isBusy={remove.isPending}
        isDone={Boolean(remove.data?.commit)}
        error={
          remove.error && removing ? (
            <>
              <strong>{removing.name} was not removed.</strong>{' '}
              {remove.error.message}
            </>
          ) : undefined
        }
        onConfirm={() => {
          if (!removing) {
            return;
          }
          remove.mutate(
            memberRequest(
              organization.organization,
              removing.kind === 'Group' ? 'group' : 'person',
              removing.name,
              removing.role === 'admin' ? undefined : removing.role,
            ),
            {
              // In mode commit the dialog stays with the pull request.
              onSuccess: result => {
                if (!result.commit) setRemoving(undefined);
              },
            },
          );
        }}
      >
        {removing && (
          <Flex direction="column" gap="3">
            <Text>
              {removing.name} loses the {memberRoleLabel(removing.role)} role in
              this organization.
            </Text>
            {remove.data?.commit && (
              <PullRequestOutcome
                commit={remove.data.commit}
                next={CONTENT_PULL_REQUEST_NEXT}
                unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
                testId="organization-member-pull-request"
              />
            )}
          </Flex>
        )}
      </ConfirmDialog>
      {admins && (
        <>
          <hr className={classes.divider} />
          <OrganizationAdminsSection
            installation={installation}
            name={organization.organization}
            admins={admins}
            organization={listed?.organization ? listed : undefined}
            changesDisabledBy={changesDisabledBy}
          />
        </>
      )}
    </Flex>
  );
}
