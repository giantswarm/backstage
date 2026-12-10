import { useMemo, useState } from 'react';
import {
  toastApiRef,
  useApi,
  useRouteRef,
} from '@backstage/frontend-plugin-api';
import {
  Alert,
  Button,
  ButtonIcon,
  Cell,
  CellText,
  ColumnConfig,
  Flex,
  Menu,
  MenuItem,
  MenuTrigger,
  Table,
  Text,
} from '@backstage/ui';
import DeleteOutlineIcon from '@material-ui/icons/DeleteOutline';
import EditIcon from '@material-ui/icons/Edit';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import SyncIcon from '@material-ui/icons/Sync';
import {
  CatalogNoMatch,
  EmptyStateCard,
  getRelativeDate,
  formatLocalDateFull,
  useNow,
  INITIAL_ROWS,
  LoadingIndicator,
  MENU_WIDTH,
  ShowMore,
  StatusDot,
  StackedRowList,
  StatusHint,
  countNoun,
  tableMinWidth,
  useCompactLayout,
} from '@giantswarm/backstage-plugin-ui-react';

import { useWorkspaceActions } from '../../hooks/useWorkspaceActions';
import { workspaceDetailRouteRef, workspaceEditRouteRef } from '../../routes';
import {
  sharedIdentityReason,
  sharedIdentityTitle,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  searchWorkspaces,
  sizeLabel,
  storedLabel,
  syncState,
  WORKSPACES_BLOCKED,
  WORKSPACES_VIA,
  type WorkspaceRow,
} from '../../lib/workspaceList';
import { CreateWorkspaceButton } from '../CreateWorkspaceButton';
import { PortalSessionEndedAlert } from '../PortalSessionEndedAlert';
import { SharedIdentityNote } from '../SharedIdentityNote';
import { WorkspaceDeleteDialog } from '../WorkspaceDeleteDialog';
import { WorkspaceManagerSignIn } from '../WorkspaceManagerSignIn';
import { useWorkspacesData } from '../WorkspacesDataProvider';

/**
 * Each column's minimum width, px: its header, and its usual value ("1023.9
 * MiB of 100Gi ↑", "Not synchronized yet" with its dot); the actions
 * column as wide as bui lays it out (react-aria's 75px minimum).
 */
const WORKSPACE_COLUMN_MIN_WIDTHS = {
  name: 180,
  repositories: 120,
  stored: 168,
  lastSync: 180,
  sessions: 100,
  actions: 75,
};

/** Long enough to read two lines, short enough not to follow you to the next page. */
const TOAST_TIMEOUT_MS = 6000;

export type CustomizeWorkspacesPanelProps = {
  search: string;
};

/**
 * What the volume stores, from the list. A manager whose list does not carry
 * it yet, and a workspace before its first sync, show none.
 */
function StoredCell({ row }: { row: WorkspaceRow }) {
  return (
    <CellText
      title={
        row.storedBytes === undefined
          ? '—'
          : storedLabel(row.storedBytes, row.volumeSize, row.grewFrom)
      }
      description={
        row.grewFrom
          ? `Grown from ${sizeLabel(row.grewFrom)} at the last synchronization`
          : undefined
      }
    />
  );
}

/**
 * The sync's state now, or the last cycle's result: the dot and its label,
 * and behind the info hint when it happened and the manager's words. The
 * workspace's page and its Synchronize button say the same (`syncState`).
 */
function SyncStatus({ row, now }: { row: WorkspaceRow; now: number }) {
  const state = syncState(row, row.awaitedSync);
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--bui-space-1)',
      }}
    >
      <StatusDot tone={state.tone} label={state.label} />
      <StatusHint
        subject={row.name}
        explanation={[
          ...(state.when
            ? [
                `${state.when.verb} ${getRelativeDate(state.when.at, new Date(now))}. ${formatLocalDateFull(state.when.at)}`,
              ]
            : []),
          ...(state.detail ? [state.detail] : []),
        ]}
      />
    </span>
  );
}

/** The sync's state as the table's cell. */
function LastSyncCell({ row, now }: { row: WorkspaceRow; now: number }) {
  return (
    <Cell>
      <SyncStatus row={row} now={now} />
    </Cell>
  );
}

/** Edit, Synchronize and Delete for one workspace; its name opens it. */
function RowActions({ row }: { row: WorkspaceRow }) {
  return (
    <Cell>
      <RowActionsMenu row={row} />
    </Cell>
  );
}

/** The ⋯ menu of {@link RowActions}, for the table's cell or a stacked row. */
function RowActionsMenu({ row }: { row: WorkspaceRow }) {
  const toastApi = useApi(toastApiRef);
  const { sync, remove } = useWorkspaceActions(row.installation, row.name);
  const editRoute = useRouteRef(workspaceEditRouteRef);
  const editHref = editRoute?.({
    installation: row.installation,
    organization: row.organization,
    name: row.name,
  });
  const [isDeleteOpen, setDeleteOpen] = useState(false);

  // As the page's Synchronize: it waits for a sync the manager reports, not
  // for one only expected.
  const { reported } = syncState(row, row.awaitedSync);

  const syncNow = () =>
    sync.mutate(
      { after: row.lastSync?.time ?? '' },
      {
        onSuccess: () =>
          toastApi.post({
            title: `Synchronization of ${row.name} requested`,
            status: 'success',
            timeout: TOAST_TIMEOUT_MS,
          }),
        onError: error =>
          toastApi.post({
            title: `${row.name} could not be synchronized`,
            description: error.message,
            status: 'danger',
          }),
      },
    );

  const confirmDelete = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        setDeleteOpen(false);
        toastApi.post({
          title: `${row.name} is being deleted`,
          status: 'success',
          timeout: TOAST_TIMEOUT_MS,
        });
      },
    });

  return (
    <>
      <MenuTrigger>
        <ButtonIcon
          icon={<MoreVertIcon />}
          aria-label={`Actions for ${row.name}`}
          variant="tertiary"
          size="small"
        />
        <Menu maxWidth={MENU_WIDTH}>
          <MenuItem
            iconStart={<EditIcon />}
            isDisabled={row.deleting || !editHref}
            href={editHref}
          >
            Edit
          </MenuItem>
          <MenuItem
            iconStart={<SyncIcon />}
            isDisabled={row.deleting || reported || sync.isPending}
            onAction={syncNow}
          >
            Synchronize…
          </MenuItem>
          <MenuItem
            color="danger"
            iconStart={<DeleteOutlineIcon />}
            isDisabled={row.deleting}
            onAction={() => {
              remove.reset();
              setDeleteOpen(true);
            }}
          >
            Delete…
          </MenuItem>
        </Menu>
      </MenuTrigger>
      <WorkspaceDeleteDialog
        row={row}
        isOpen={isDeleteOpen}
        onOpenChange={setDeleteOpen}
        isDeleting={remove.isPending}
        error={remove.error?.message}
        onConfirm={confirmDelete}
      />
    </>
  );
}

/** The installations whose workspaces could not be read, and why. */
function ReadFailures({
  failures,
  isEverything,
  onRetry,
}: {
  failures: Record<string, string>;
  isEverything: boolean;
  onRetry: () => void;
}) {
  const entries = Object.entries(failures);
  if (entries.length === 0) {
    return null;
  }
  const names = entries.map(([installation]) => installation).join(', ');
  return (
    <Alert
      status={isEverything ? 'danger' : 'warning'}
      icon
      title={
        isEverything
          ? 'Your workspaces could not be read'
          : `Workspaces on ${names} could not be read; the list shows the rest`
      }
      description={
        <Flex direction="column" gap="1">
          {entries.map(([installation, message]) => (
            <Text key={installation} variant="body-medium">
              {installation}: {message}
            </Text>
          ))}
        </Flex>
      }
      customActions={
        <Button variant="secondary" size="small" onPress={onRetry}>
          Try again
        </Button>
      }
    />
  );
}

/**
 * The Workspaces tab's heading, above its search: whose workspaces these are
 * and what they are for. Nothing while there is no Organization. Must be
 * mounted inside a `WorkspacesDataProvider`.
 */
export function CustomizeWorkspacesIntro() {
  const { organization } = useWorkspacesData();
  if (!organization) {
    return null;
  }
  return (
    <Flex direction="column" gap="1">
      <Text variant="title-small" as="h2">
        Workspaces of {organization}
      </Text>
      <Text variant="body-medium" color="secondary">
        The repositories an agent works on. Everyone in {organization} can use
        and change them.
      </Text>
    </Flex>
  );
}

/**
 * The Workspaces tab of the shell's Customize screen: the workspaces of the
 * scope's Organization on the installations in scope — repositories,
 * what the volume stores, the last sync and the Sessions on it — with Sync now
 * and Delete per row. Must be mounted inside the plugin's
 * `CustomizeDataProvider`.
 */
export function CustomizeWorkspacesPanel({
  search,
}: CustomizeWorkspacesPanelProps) {
  const {
    isAvailable,
    rows: allRows,
    organization,
    installations,
    sharedIdentity,
    isLoading,
    failures,
    signIns,
    sessionEnded,
    retry,
  } = useWorkspacesData();
  const rows = useMemo(
    () => searchWorkspaces(allRows, search),
    [allRows, search],
  );
  const now = useNow(60_000, allRows.length > 0);
  const showInstallation =
    new Set(allRows.map(row => row.installation)).size > 1;
  const detailRoute = useRouteRef(workspaceDetailRouteRef);

  const columns: ColumnConfig<WorkspaceRow>[] = [
    {
      id: 'name',
      label: 'Workspace',
      isRowHeader: true,
      defaultWidth: '3fr',
      minWidth: WORKSPACE_COLUMN_MIN_WIDTHS.name,
      cell: row => (
        <CellText
          title={row.name}
          href={detailRoute?.({
            installation: row.installation,
            organization: row.organization,
            name: row.name,
          })}
          description={showInstallation ? row.installation : undefined}
        />
      ),
    },
    {
      id: 'repositories',
      label: 'Repositories',
      defaultWidth: '1fr',
      // Fits its header without cutting it.
      minWidth: WORKSPACE_COLUMN_MIN_WIDTHS.repositories,
      cell: row => (
        <CellText title={row.lastSync ? String(row.repositories) : '—'} />
      ),
    },
    {
      id: 'stored',
      label: 'Stored',
      defaultWidth: '1fr',
      // Fits "1023.9 MiB of 100Gi ↑" without cutting it.
      minWidth: WORKSPACE_COLUMN_MIN_WIDTHS.stored,
      cell: row => <StoredCell row={row} />,
    },
    {
      id: 'lastSync',
      label: 'Last synchronization',
      defaultWidth: '2fr',
      // Fits its header, and "Not synchronized yet" with its dot.
      minWidth: WORKSPACE_COLUMN_MIN_WIDTHS.lastSync,
      cell: row => <LastSyncCell row={row} now={now} />,
    },
    {
      id: 'sessions',
      label: 'Sessions',
      defaultWidth: '1fr',
      minWidth: WORKSPACE_COLUMN_MIN_WIDTHS.sessions,
      cell: row => <CellText title={String(row.sessions)} />,
    },
    {
      id: 'actions',
      label: '',
      width: 56,
      cell: row => <RowActions row={row} />,
    },
  ];
  // Each workspace is a stacked row (the tables skill) at phone width, and
  // wherever the content column is narrower than the columns' minimums
  // (beside the side rail): a table there scrolled sideways and cut
  // Repositories.
  const [containerRef, isPhone] = useCompactLayout(
    tableMinWidth(columns, WORKSPACE_COLUMN_MIN_WIDTHS),
  );

  // A read muster refused for want of the person's sign-in to
  // workspace-manager (the 401's reason, `signIns`) offers that sign-in, not
  // the refusal's text.
  const otherFailures = Object.fromEntries(
    Object.entries(failures).filter(
      ([installation]) => !signIns.includes(installation),
    ),
  );

  const isReading = isLoading && allRows.length === 0;
  const failed = Object.keys(failures).length > 0;
  const isEverythingFailed =
    failed && !isLoading && installations.every(name => name in failures);

  let body;
  if (isEverythingFailed) {
    // The alert above says why, with a way to try again.
    body = null;
  } else if (isAvailable === false && sharedIdentity.length > 0) {
    body = (
      <EmptyStateCard
        title={sharedIdentityTitle(WORKSPACES_BLOCKED, sharedIdentity)}
        description={sharedIdentityReason(WORKSPACES_VIA, sharedIdentity)}
      />
    );
  } else if (isAvailable === false) {
    body = (
      <EmptyStateCard
        title="Workspaces are not available here"
        description="Workspaces are turned on for no environment in scope. Pick another environment, or ask your platform team to turn workspaces on."
      />
    );
  } else if (isReading || isAvailable === undefined) {
    body = <LoadingIndicator label="Reading your workspaces…" />;
  } else if (!organization) {
    body = failed ? null : (
      <EmptyStateCard
        title="No Organization to show workspaces of"
        description="Workspaces belong to an Organization, and you are a member of none here. An admin of your Organization can add you."
      />
    );
  } else if (allRows.length === 0) {
    body = (
      <EmptyStateCard
        title={`No workspaces in ${organization} yet`}
        description="A workspace holds the repositories a session works on, synchronized for every member of the Organization."
        actions={<CreateWorkspaceButton />}
      />
    );
  } else if (rows.length === 0) {
    body = <CatalogNoMatch plural="workspaces" search={search} />;
  } else {
    body = (
      <div ref={containerRef}>
        <ShowMore
          key={search.trim()}
          items={rows}
          initial={INITIAL_ROWS}
          noun="workspace"
        >
          {page =>
            isPhone ? (
              <StackedRowList
                aria-label="Workspaces"
                rows={page.map(row => ({
                  id: row.id,
                  title: row.name,
                  href: detailRoute?.({
                    installation: row.installation,
                    organization: row.organization,
                    name: row.name,
                  }),
                  status: <SyncStatus row={row} now={now} />,
                  facts: [
                    row.lastSync
                      ? countNoun(
                          row.repositories,
                          'repository',
                          'repositories',
                        )
                      : '',
                    row.storedBytes === undefined
                      ? ''
                      : storedLabel(
                          row.storedBytes,
                          row.volumeSize,
                          row.grewFrom,
                        ),
                    countNoun(row.sessions, 'session'),
                    showInstallation ? row.installation : '',
                  ],
                  actions: <RowActionsMenu row={row} />,
                }))}
              />
            ) : (
              <Table<WorkspaceRow>
                columnConfig={columns}
                data={page}
                pagination={{ type: 'none' }}
              />
            )
          }
        </ShowMore>
      </div>
    );
  }

  return (
    <Flex direction="column" gap="5">
      {signIns.map(installation => (
        <WorkspaceManagerSignIn
          key={installation}
          installation={installation}
          onSignedIn={retry}
        />
      ))}
      {/* The portal refused the session token: every read fails the same
          way until a sign-in, which is the one thing to say. */}
      {sessionEnded ? (
        <PortalSessionEndedAlert />
      ) : (
        <ReadFailures
          failures={otherFailures}
          isEverything={isEverythingFailed && signIns.length === 0}
          onRetry={retry}
        />
      )}
      {isAvailable && (
        <SharedIdentityNote
          installations={sharedIdentity}
          blocked={WORKSPACES_BLOCKED}
          via={WORKSPACES_VIA}
        />
      )}
      {body}
    </Flex>
  );
}
