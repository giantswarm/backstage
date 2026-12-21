import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useApi } from '@backstage/core-plugin-api';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import CheckIcon from '@material-ui/icons/Check';
import {
  countNoun,
  LoadingIndicator,
  useProvidePageHeaderActions,
  WizardStepHeading,
  type PollingQuery,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  musterServerListQueryKey,
  musterApiRef,
  musterPollingOptions,
  connectingServersRefetchInterval,
  ConnectingServersNotice,
  isForbiddenError,
  type McpServerListResponse,
  type ToolSummary,
  mcpServerStateSeverity,
  type MCPServerState,
  connectorAuthName,
  connectorToolNamePrefix,
  musterOwnServer,
  MUSTER_NAMESPACE,
  toolEffect,
  approvalOf,
  approvalRefusalNote,
  approvalRefusalReason,
  GOVERNANCE_MODE_UNKNOWN_NOTE,
  isSettingsUnreadable,
  ruleOptionsOf,
  storedRule,
  ServerSignIn,
  severityTone,
  useServerSignedIn,
} from '@giantswarm/backstage-plugin-muster-react';
import { takesArgument } from '../../lib/mcpServerDefinition';
import {
  isConnectorManagerForbidden,
  SET_CONNECTOR_APPROVAL_TOOL,
} from '../../lib/connectorManager';
import { useGovernanceMode } from '../../hooks/useGovernanceMode';
import {
  type ConnectorWriter,
  MUSTER_WRITER,
  PENDING_WRITER,
  useConnectorWriter,
} from '../../hooks/useConnectorWriter';
import {
  noEditRightsMessage,
  noEditRightsReason,
  PLATFORM_SERVER_EDIT_BLOCK,
  unknownLocationReason,
} from '../ConnectorPage/connectorEdit';
import { useMusterInstance, useMusterSession } from '../MusterInstanceProvider';
import { useNewMcpServerForm } from '../NewMcpServerFormProvider';
import { StateBadge } from '../shared';
import { toolArgumentsQuery } from '../shared/hooks';
import {
  useConnectorWizardLinks,
  wizardOrganizationServer,
  wizardServerDisplayName,
} from '../NewMcpServerEditGate';
import {
  ToolApprovalEditor,
  useToolApprovalDraft,
} from '../ToolApprovalEditor';
import {
  SET_APPROVAL_TOOL,
  ToolApprovalConflictError,
  useSaveToolApproval,
} from './useSaveToolApproval';
import {
  ConnectorWizardFrame,
  useConnectorWizardCloseHref,
} from './ConnectorWizardFrame';

/** How often the runtime list is re-read while the server is still settling. */
const TEST_POLL_INTERVAL_MS = 5_000;
/** Once connected the panel only confirms; the slow poll covers drift. */
const SETTLED_POLL_INTERVAL_MS = 30_000;

const useStyles = makeStyles({
  connected: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '14px 16px',
    borderRadius: 12,
    background: 'var(--bui-success-bg-subdued, #e7f6ec)',
    color: 'var(--bui-success-fg-subdued, #14612a)',
    fontSize: 14,
    '& svg': { width: 18, height: 18, flex: 'none' },
  },
  // A heading not decided yet keeps its place, so nothing below moves.
  heldHeading: {
    visibility: 'hidden',
  },
  code: {
    fontFamily: 'monospace',
    overflowWrap: 'anywhere',
  },
});

/** "N tools — X that read and Y that change things." */
export function toolCountsLine(tools: ToolSummary[]): string {
  const reads = tools.filter(tool => toolEffect(tool) === 'reads').length;
  const changes = tools.length - reads;
  const noun = tools.length === 1 ? 'tool' : 'tools';
  return `${tools.length} ${noun} — ${reads} that read and ${changes} that change things`;
}

const CHANGES_KEPT = 'Your changes are kept: press Done again once it can.';

/** An organization's connector that left the list of the step's muster. */
function notListedReason(installation: string | undefined): string {
  return `This connector is not listed on ${installation} now, so its tool settings can't be saved. ${CHANGES_KEPT}`;
}

/**
 * An organization's connector where connector-manager does not (any more)
 * write: none, or one older than 0.3.0, which does not find it.
 */
function connectorManagerUnavailableReason(
  installation: string | undefined,
): string {
  return `An organization's connector's tool settings are saved through connector-manager, which is not available on ${installation} now. ${CHANGES_KEPT}`;
}

/**
 * Step 3 (Test & Tools) of the shell's connector wizard. The connector is
 * already registered when this opens (step 2's "Add connector" created it),
 * so this is a live status panel, not a gate: it follows the CR and the
 * per-session runtime view until the connector is connected, then lists what
 * it offers — each tool with whether it only reads or changes things, and
 * its approval setting (`ToolApprovalEditor`): options unless
 * connector-manager says the person may not change the connector, pre-filled
 * by the preset the governance mode picks on a connector nobody reviewed
 * (*Recommended*, with a note, when the mode cannot be read) or by the preset
 * a create stored as a rule alone; the settings read-only otherwise. *Done*
 * saves the explicit settings through connector-manager's
 * `set_connector_approval` where it is used, else muster's
 * `core_mcpserver_set_approval`; a failed save keeps the person on the step
 * with the reason. The edit flow reuses the step, and the Tools tab's
 * *Review* leads straight to it. An organization's connector
 * (`registeredNamespace`) is written through connector-manager alone: where
 * it is not (any more) the writer, this step has no Connect or Sign-in step
 * to go back to, and *Done* keeps a changed draft on the step with the
 * reason.
 *
 * `Auth Required` is a normal state here: an OAuth connector needs this
 * person's one-time sign-in before it can be tested as them, offered inline
 * through the same machinery the connector page uses. Leaving mid-test is
 * safe — the connector keeps connecting either way.
 */
export function NewConnectorTestPage() {
  const classes = useStyles();
  const navigate = useNavigate();
  const musterApi = useApi(musterApiRef);
  const wizardLinks = useConnectorWizardLinks();
  const closeHref = useConnectorWizardCloseHref();
  const {
    state,
    registeredName,
    registeredInstallation,
    registeredNamespace,
    lastSave,
    lastSaveAt,
    reset,
  } = useNewMcpServerForm();
  const { mcpServers, mcpServersUpdatedAt, retry } = useMusterInstance();
  const { authenticated, pending: sessionPending } = useMusterSession();

  const installation = state.installation;
  const serverName = registeredName;

  // The CR was just created, but the provider's CRD read refreshes on a 30s
  // interval — kick one refresh on mount so the panel doesn't open on a stale
  // list. Ref'd so the effect runs exactly once.
  const retryRef = useRef(retry);
  retryRef.current = retry;
  useEffect(() => {
    retryRef.current();
  }, []);

  const cr = useMemo(
    () =>
      // The wizard registers in muster's own namespace, never an
      // organization's server of the same name; an organization's connector
      // is edited by its namespace.
      registeredNamespace
        ? wizardOrganizationServer(
            mcpServers,
            installation,
            registeredNamespace,
            serverName,
          )
        : musterOwnServer(mcpServers, installation, serverName),
    [mcpServers, serverName, installation, registeredNamespace],
  );
  // muster's key for it: the name, `<namespace>/<name>` for an
  // organization's; its runtime entry and sign-in go by it. An
  // organization's keeps its namespace while its MCPServer is not listed, so
  // the step never reads muster's own connector of the same name.
  let serverKey = serverName;
  if (cr) {
    serverKey = connectorAuthName(cr);
  } else if (registeredNamespace && serverName) {
    serverKey = `${registeredNamespace}/${serverName}`;
  }
  const namespace =
    cr?.getNamespace() ?? registeredNamespace ?? MUSTER_NAMESPACE;

  // After an update the CR keeps the previous configuration's status until
  // muster reconciles the new spec, so a "Connected" read would confirm a
  // change not yet applied. The Ready condition's observedGeneration trailing
  // metadata.generation says so; the verdict waits until they agree. Until
  // the server list is read again after the update, the CR in hand is the
  // pre-update one (its generations agree), so that counts as applying too.
  const isPreUpdateRead =
    lastSave === 'update' &&
    lastSaveAt !== undefined &&
    (mcpServersUpdatedAt ?? 0) < lastSaveAt;
  const applying = isPreUpdateRead || Boolean(cr?.isReconcilePending());
  useEffect(() => {
    if (!applying) {
      return undefined;
    }
    const timer = setInterval(() => retryRef.current(), TEST_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [applying]);

  // Live per-session runtime view; shares the query key with the connector
  // page's capability counts (`useServerCapabilityCounts`) so the two agree.
  // Not from a hidden tab: the connector takes up to a minute to connect,
  // the window where the person switches tabs, and the next tick, seconds
  // after this tab becomes visible again, shows where it got to (no read on
  // becoming visible on top: the client keeps focus refetches off and
  // `staleTime` at 0). Not after muster refused the person either.
  const { data: runtimeData, isPending: runtimePending } = useQuery({
    queryKey: musterServerListQueryKey(installation),
    queryFn: () => musterApi.listServers(installation),
    enabled: Boolean(installation && serverName),
    ...musterPollingOptions(
      (query: PollingQuery<McpServerListResponse>) => {
        if (applying) {
          return TEST_POLL_INTERVAL_MS;
        }
        const runtimeState = (query.state.data?.mcpServers ?? []).find(
          s => (s.key ?? s.name) === serverKey,
        )?.state;
        return runtimeState === 'Connected' ||
          runtimeState === 'Running' ||
          runtimeState === 'Awaiting Session'
          ? SETTLED_POLL_INTERVAL_MS
          : TEST_POLL_INTERVAL_MS;
      },
      { refetchOnVisible: false },
    ),
  });
  const runtime = (runtimeData?.mcpServers ?? []).find(
    s => (s.key ?? s.name) === serverKey,
  );

  const serverState = (
    applying ? undefined : (runtime?.state ?? cr?.getState())
  ) as MCPServerState | undefined;
  const severity = mcpServerStateSeverity(serverState);
  // A sigv4 connector signs as muster's own machine identity — a 401 on it is
  // a config error, never something a sign-in fixes.
  const connectorAuthRequired =
    serverState === 'Auth Required' && state.authMode !== 'sigv4';
  // The connector's state is muster's, not the person's: the sign-in is
  // hidden only while muster positively reports this person as signed in to
  // it. A status not read yet, or not readable, leaves it offered; the read
  // repeats while the connector asks for a sign-in.
  const signedIn = useServerSignedIn(serverKey ?? '', installation, {
    enabled: Boolean(authenticated && serverName && connectorAuthRequired),
    refetchIntervalMs: TEST_POLL_INTERVAL_MS,
  });
  const authRequired = connectorAuthRequired && !signedIn;
  const awaitingSession = serverState === 'Awaiting Session';
  const connected = serverState === 'Connected' || serverState === 'Running';
  const failed = severity === 'error';
  const toolsCount = runtime?.toolsCount;

  // The connector's tools, read from the same aggregated catalogue agents use.
  let prefix = `x_${serverName}`;
  if (cr) {
    prefix = connectorToolNamePrefix(cr);
  } else if (registeredNamespace) {
    prefix = `x_${registeredNamespace}_${serverName}`;
  }
  const pattern = `${prefix}_*`;
  const toolsEnabled = Boolean(
    authenticated &&
    installation &&
    serverName &&
    (connected || (toolsCount ?? 0) > 0),
  );
  const toolsQuery = useQuery({
    queryKey: ['muster', 'server-tools', installation, pattern],
    queryFn: () => musterApi.filterTools({ installation, pattern, limit: 200 }),
    enabled: toolsEnabled,
    ...musterPollingOptions(connectingServersRefetchInterval, {
      refetchOnVisible: false,
    }),
  });
  const tools = useMemo(() => toolsQuery.data?.tools ?? [], [toolsQuery.data]);
  // muster answers one page (the 200 asked for); its total counts every match,
  // so a larger connector is said to be larger rather than cut silently.
  const toolsTotal = Math.max(toolsQuery.data?.total ?? 0, tools.length);
  const partial = toolsTotal > tools.length;

  const displayName = cr
    ? wizardServerDisplayName(
        mcpServers,
        installation,
        cr.getName(),
        registeredNamespace,
      )
    : state.name.trim() || serverName || 'The connector';

  // Tool approval: what is stored, who may change it, whether muster can
  // save it here.
  const { mode, settled: modeSettled } = useGovernanceMode(installation);
  const stored = runtime?.approval ?? cr?.getApproval();
  const approval = useToolApprovalDraft({ tools, prefix, stored, mode });
  // The settings are offered once the tools are read and there is something
  // to set: tools muster lists, or stored settings. Not on the visible count
  // alone: muster hides blocked tools, so a connector whose every tool is
  // blocked, or whose rule alone is Block, lists none and still needs its
  // settings to unblock them.
  const settingsOffered =
    toolsQuery.isSuccess && (tools.length > 0 || stored !== undefined);
  // Who saves them: connector-manager at the connector's location where muster
  // serves one that takes `organization`, else muster. A connector not read
  // yet is muster's own, as before.
  const asked = useConnectorWriter(cr, installation, {
    enabled: Boolean(authenticated && settingsOffered),
  });
  // An organization's connector whose MCPServer is not listed (any more) has
  // no writer: muster's would write its own connector of the same name.
  const unlisted = registeredNamespace ? PENDING_WRITER : MUSTER_WRITER;
  const writer: ConnectorWriter = cr ? asked : unlisted;
  const byConnectorManager = writer.kind === 'connector-manager';
  // An organization's connector's settings are saved through
  // connector-manager alone, never through muster: why they cannot be saved
  // now, where it is not (any more) the writer.
  let organizationBlock: string | undefined;
  if (registeredNamespace && !cr) {
    organizationBlock = notListedReason(installation);
  } else if (registeredNamespace && writer.kind === 'muster') {
    organizationBlock = connectorManagerUnavailableReason(installation);
  } else if (writer.kind === 'location-unknown') {
    organizationBlock = `${unknownLocationReason(writer.namespace)} ${CHANGES_KEPT}`;
  } else if (writer.kind === 'platform-server') {
    organizationBlock = PLATFORM_SERVER_EDIT_BLOCK.reason;
  }
  // Done held a changed draft that could not be saved.
  const [held, setHeld] = useState(false);
  const setApprovalSchema = useQuery({
    ...toolArgumentsQuery(
      musterApi,
      byConnectorManager ? SET_CONNECTOR_APPROVAL_TOOL : SET_APPROVAL_TOOL,
      installation,
    ),
    enabled: Boolean(
      authenticated &&
      installation &&
      settingsOffered &&
      (writer.kind === 'muster' || byConnectorManager),
    ),
  });
  // Unknown while the writer is asked; one without the tool cannot save, and
  // nothing saves a connector whose location is not known.
  let canSave: boolean | undefined;
  if (organizationBlock) {
    canSave = false;
  } else if (writer.kind === 'pending') {
    // A schema read before (cached) says nothing of who writes.
    canSave = undefined;
  } else if (setApprovalSchema.isSuccess) {
    canSave = takesArgument(setApprovalSchema.data.inputSchema, 'approval');
  } else if (setApprovalSchema.isError) {
    canSave = false;
  }
  const reportsApproval = tools.some(tool => tool.approval);
  const unavailable = isSettingsUnreadable(tools);
  const refusalReason = approvalRefusalReason(tools);
  // connector-manager's review of the person's right; elsewhere not known.
  const admin = byConnectorManager ? writer.updateConnector : undefined;
  // Read-only until connector-manager said whether the person may change it.
  const connectorReadPending =
    byConnectorManager && writer.connectorReadPending;
  const view =
    canSave && !connectorReadPending && admin !== false ? 'edit' : 'read';
  const save = useSaveToolApproval();

  // The heading, decided once it is known whether the step shows the tool
  // settings, and kept until the next decision, so it never shows one title
  // and then flips: *Tool permissions* while the tool settings show (on any
  // installation), *Test the connection* otherwise, connecting or waiting for
  // a sign-in included. Until the first decision it holds its place,
  // invisible.
  // Not known yet while the session, the connector's state, the first read
  // of its tools or whether muster can save them is still being asked.
  const undecided =
    sessionPending ||
    runtimePending ||
    (toolsEnabled && toolsQuery.isPending) ||
    (settingsOffered && canSave === undefined) ||
    (settingsOffered && connectorReadPending);
  let decidedTitle: string | undefined;
  if (settingsOffered && canSave !== undefined) {
    decidedTitle = 'Tool permissions';
  } else if (!undecided) {
    decidedTitle = 'Test the connection';
  }
  const shownTitle = useRef<string | undefined>(undefined);
  if (decidedTitle) {
    shownTitle.current = decidedTitle;
  }
  const title = shownTitle.current;

  // With no row to write (every tool hidden, none stored), a save holds the
  // rule alone, and only a changed rule is worth one.
  const savesSomething =
    approval.rows.length > 0 ||
    (stored !== undefined && approval.draft.rule !== storedRule(stored.rule));
  const onDone = useCallback(async () => {
    // A changed draft of an organization's connector waits for
    // connector-manager: kept on the step, with the reason, never saved
    // through muster.
    if (registeredNamespace && !byConnectorManager && approval.dirty) {
      setHeld(true);
      return;
    }
    if (
      view === 'edit' &&
      !unavailable &&
      savesSomething &&
      approval.dirty &&
      serverName &&
      (writer.kind === 'muster' || writer.kind === 'connector-manager')
    ) {
      try {
        await save.mutateAsync({
          name: serverName,
          installation,
          writer:
            writer.kind === 'connector-manager'
              ? {
                  kind: 'connector-manager',
                  location: writer.location,
                  namespace,
                  versionArgument: (['etag', 'ifMatch'] as const).find(
                    argument =>
                      takesArgument(
                        setApprovalSchema.data?.inputSchema,
                        argument,
                      ),
                  ),
                }
              : {
                  kind: 'muster',
                  takesExpectedGeneration: takesArgument(
                    setApprovalSchema.data?.inputSchema,
                    'expectedGeneration',
                  ),
                },
          approval: approvalOf(approval.draft),
          base: stored,
        });
      } catch {
        // Shown in place; the person stays on the step.
        return;
      }
    }
    reset();
    navigate(closeHref);
  }, [
    view,
    unavailable,
    savesSomething,
    approval,
    serverName,
    save,
    stored,
    setApprovalSchema.data,
    byConnectorManager,
    writer,
    namespace,
    registeredNamespace,
    installation,
    reset,
    navigate,
    closeHref,
  ]);

  const onBackToSignIn = useCallback(() => {
    const signIn = wizardLinks('sign-in', {
      name: registeredName,
      installation: registeredInstallation,
      namespace: registeredNamespace,
    });
    if (signIn) {
      navigate(signIn);
    }
  }, [
    wizardLinks,
    navigate,
    registeredName,
    registeredInstallation,
    registeredNamespace,
  ]);
  // An organization's connector has the earlier steps only where
  // connector-manager writes it.
  const fullEdit = !registeredNamespace || byConnectorManager;
  const onBack = fullEdit ? onBackToSignIn : undefined;

  const actions = useMemo(
    () => (
      <Button variant="primary" onPress={onDone} loading={save.isPending}>
        Done
      </Button>
    ),
    [onDone, save.isPending],
  );

  const isRedirecting = !serverName;
  useProvidePageHeaderActions(isRedirecting ? null : actions);

  // No registered connector in this wizard run (deep link, reload, reset) —
  // there is nothing to test yet.
  if (isRedirecting) {
    return <Navigate to={wizardLinks('connect') ?? '..'} replace />;
  }

  let status;
  if (toolsQuery.error) {
    status = (
      <Alert
        status="danger"
        title="Could not read the tools"
        description={(toolsQuery.error as Error).message}
      />
    );
  } else if (toolsQuery.data?.connecting?.includes(serverName)) {
    status = <ConnectingServersNotice names={[displayName]} />;
  } else if (connected && tools.length > 0) {
    status = (
      <div className={classes.connected}>
        <CheckIcon aria-hidden />
        <span>
          <strong style={{ fontWeight: 500 }}>Connected.</strong> {displayName}{' '}
          offers{' '}
          {partial ? countNoun(toolsTotal, 'tool') : toolCountsLine(tools)}.
        </span>
      </div>
    );
  } else if (connected) {
    status = (
      <div className={classes.connected}>
        <CheckIcon aria-hidden />
        <span>
          <strong style={{ fontWeight: 500 }}>Connected.</strong>{' '}
          {toolsQuery.isFetching
            ? 'Asking the connector what it can do…'
            : 'No tools reported yet — discovery can take a moment.'}
        </span>
      </div>
    );
  } else {
    status = (
      <Flex align="center" gap="3">
        {applying || !serverState ? (
          <StateBadge tone="neutral" label="Connecting…" />
        ) : (
          <StateBadge
            tone={severityTone(severity)}
            label={serverState}
            title={cr?.getStateExplanation()}
          />
        )}
        <Text variant="body-small" color="secondary">
          {applying || !serverState
            ? 'Registered. This updates automatically once Muster connects it.'
            : (runtime?.statusMessage ?? cr?.getStateExplanation() ?? '')}
        </Text>
      </Flex>
    );
  }

  return (
    <ConnectorWizardFrame step="test" onBack={onBack}>
      <WizardStepHeading
        title={
          title ?? (
            <span className={classes.heldHeading} aria-hidden>
              Test the connection
            </span>
          )
        }
      >
        The connector <span className={classes.code}>{serverName}</span> is
        registered on <strong>{installation}</strong>, tested as you. You can
        leave any time and finish later on the connector&apos;s page.
      </WizardStepHeading>

      {status}

      {authRequired && (
        <Flex direction="column" gap="3">
          <Alert
            status="info"
            title="This connector needs your sign-in — that's normal"
            description="Each person signs in once before its tools appear. Sign in now to test it, or later on the connector's page."
          />
          <ServerSignIn
            noun="connector"
            serverName={serverKey ?? serverName}
            displayName={displayName}
            installation={installation}
          />
        </Flex>
      )}

      {awaitingSession && (
        <Alert
          status="info"
          title="This connector connects per session — that's normal"
          description={
            cr?.getStateExplanation() ??
            'It connects with each person’s own identity; its tools appear once Muster has connected it for your session.'
          }
        />
      )}

      {!applying && (failed || runtime?.error) && (
        <Flex direction="column" gap="3">
          <Alert
            status="danger"
            title="The connector is not connecting"
            description={
              runtime?.statusMessage ??
              runtime?.error ??
              'Muster reports a failure.'
            }
          />
          <Text variant="body-small" color="secondary">
            {!fullEdit
              ? 'Muster keeps retrying.'
              : 'Muster keeps retrying. To fix the address or sign-in, go Back — your entries are kept and saved as an update to this connector.'}
          </Text>
        </Flex>
      )}

      {settingsOffered && (
        <ToolsSection
          installation={installation}
          loading={canSave === undefined || connectorReadPending}
          unavailable={unavailable}
          refusalReason={refusalReason}
          canSave={canSave}
          reportsApproval={reportsApproval}
          admin={admin}
          namespace={namespace}
          blockReason={organizationBlock}
          held={held}
          saveError={save.error}
          modeNote={
            view === 'edit' && !approval.reviewed && modeSettled && !mode
              ? GOVERNANCE_MODE_UNKNOWN_NOTE
              : undefined
          }
        >
          <ToolApprovalEditor
            approval={approval}
            view={view}
            ruleOptions={ruleOptionsOf(setApprovalSchema.data?.inputSchema)}
            partialNote={
              partial
                ? `Only the first ${tools.length} of ${toolsTotal} tools are listed.${
                    view === 'edit'
                      ? ' The others follow the rule for new tools.'
                      : ''
                  }`
                : undefined
            }
          />
        </ToolsSection>
      )}
    </ConnectorWizardFrame>
  );
}

/**
 * What stands around the tool settings: a reading state, why they cannot be
 * changed or applied here, and a failed save.
 */
function ToolsSection({
  installation,
  loading,
  unavailable,
  refusalReason,
  canSave,
  reportsApproval,
  admin,
  namespace,
  blockReason,
  held,
  saveError,
  modeNote,
  children,
}: {
  installation: string | undefined;
  loading: boolean;
  unavailable: boolean;
  refusalReason: string | undefined;
  canSave: boolean | undefined;
  reportsApproval: boolean;
  /** connector-manager's review: `false` when the person may not change it. */
  admin: boolean | undefined;
  /** The connector's namespace, where the right to change it is. */
  namespace: string;
  /** Why an organization's connector's settings cannot be saved now. */
  blockReason: string | undefined;
  /** Done kept a changed draft that could not be saved. */
  held: boolean;
  saveError: Error | null;
  /** Why the pre-selection is the stricter one: the mode is unknown. */
  modeNote?: string;
  children: ReactNode;
}) {
  if (loading) {
    return <LoadingIndicator label="Reading the tool settings…" />;
  }
  if (unavailable) {
    return (
      <Alert
        status="warning"
        title="The tool settings can't be read"
        description="Muster could not read this connector's tool approval settings. It reports every tool as Ask and does not run them until it can read the settings. Try again later; Done saves nothing here."
      />
    );
  }
  let note: ReactNode;
  if (blockReason) {
    note = (
      <Alert
        status="warning"
        title={held ? 'The tool settings were not saved' : undefined}
        description={blockReason}
      />
    );
  } else if (!canSave) {
    note = (
      <Alert
        status="info"
        description={
          reportsApproval
            ? `Muster on ${installation} can't save tool settings from the portal yet. They are shown as they are, and Done saves nothing; set them in the connector's MCPServer (spec.approval) instead.`
            : `Muster on ${installation} doesn't support tool approval yet: every tool runs without asking.`
        }
      />
    );
  } else if (admin === false) {
    note = <Alert status="info" description={noEditRightsReason(namespace)} />;
  }
  return (
    <Flex direction="column" gap="3">
      {refusalReason && (
        <Alert status="warning" {...approvalRefusalNote(refusalReason)} />
      )}
      {note}
      {modeNote && <Alert status="info" description={modeNote} />}
      {saveError instanceof ToolApprovalConflictError && (
        <Alert
          status="warning"
          title="The tool settings changed meanwhile"
          description={saveError.message}
        />
      )}
      {saveError && !(saveError instanceof ToolApprovalConflictError) && (
        <Alert
          status="danger"
          title="The tool settings were not saved"
          description={
            isForbiddenError(saveError) ||
            isConnectorManagerForbidden(saveError)
              ? noEditRightsMessage(namespace)
              : `${saveError.message} Nothing changed; press Done to try again, or leave and set them later on the connector's Tools tab.`
          }
        />
      )}
      {children}
    </Flex>
  );
}
