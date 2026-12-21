import { useConnectorAccess } from '../../hooks/useConnectorAccess';
import { familyAccess, instanceAccess } from '../../lib/connectorAccess';
import { useServerPageLinks } from '../shared/useServerPageLinks';
import { FamilySignIn } from '../FamilySignIn';
import { ReactElement, ReactNode, useMemo, useState } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  BreadcrumbItem,
  type Fact,
  CopyButton,
  DateComponent,
  DisabledAction,
  EmptyStateCard,
  LoadingIndicator,
  MoreActionsMenu,
  type MoreActionsMenuItem,
  RouteTabSpec,
  ShellDocumentTitle,
  ShellPage,
  ShellPageBadgeSkeleton,
  StatusDot,
  TagList,
  useSplatBasePath,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  lastDaysLabel,
  parseUsageWindowParam,
  USAGE_WINDOW_PARAM,
} from '@giantswarm/backstage-plugin-gs-react';

import {
  toastApiRef,
  useApi,
  useRouteRef,
} from '@backstage/frontend-plugin-api';
import {
  Alert,
  Button,
  ButtonIcon,
  Flex,
  Link,
  Skeleton,
  Text,
} from '@backstage/ui';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import {
  connectorAuthName,
  connectorToolNamePrefix,
  isOrganizationServer,
  MCPServer,
  MUSTER_NAMESPACE,
  type MCPServerSeverity,
  mcpServerStateSeverity,
  worstSeverity,
  withInstallationQuery,
  isReadOnly,
  serverPageResolver,
  INFRASTRUCTURE_FAMILY_NOTE,
  MUSTER_PAGE_DESCRIPTION,
  rowTags,
  familyGroups,
  familyToolGroup,
  fleetManagementClusters,
  partitionServers,
  mcpServerDisplayNames,
  type ServerPageRow,
  type ConnectorAddressResolution,
  serverPageKey,
  serverRowDisplayName,
  serverRowKey,
  connectorPageKeyLabel,
  deactivatedSignInGate,
  type ExplainedStatusText,
  portalOnlyStatus,
  ServerAuthActions,
  SEVERITY_DOT_TONE,
  useServerSignIn,
  type ConnectorPageTarget,
  ConnectorPageTargetProvider,
  ConnectorLogo,
} from '@giantswarm/backstage-plugin-muster-react';
import { isGitOpsManaged } from '../../lib/gitops';
import { mcpServersRouteRef } from '../../routes';
import { useConnectorAddress } from '../../hooks/useConnectorAddress';
import { ConnectorNameChoice } from './ConnectorNameChoice';
import { useMusterInstance, useMusterSession } from '../MusterInstanceProvider';
import {
  noInstanceToolsExplanation,
  noToolsExplanation,
  type NoToolsExplanation,
} from '../McpServersPage/serverDetail';
import { type ConnectorPageTabPath } from './connectorTabs';
import { useConnectorWizardLinks } from '../NewMcpServerEditGate';
import {
  AdHocServerDialog,
  ConfirmActionDialog,
  LiveAction,
  serverLiveActions,
} from '../ServerPage/serverActions';
import { ServerCapabilityTab } from '../ServerPage/ServerCapabilityTab';
import { ServerInstancesTab } from '../ServerPage/ServerInstancesTab';
import {
  representativeServer,
  useServerTools,
} from '../ServerPage/useServerPageData';
import { useServerCapabilityCounts } from '../McpServersPage/serverDetail';
import {
  familyHealthLabel,
  serverStateLabel,
  StatusWithHint,
  SessionGate,
  useConnectorIcon,
  useConnectorListPaths,
} from '../shared';
// Imported directly: the shared barrel stays free of flux-react.
import { GitOpsEditDialog } from '../shared/GitOpsEditDialog';
import { addedAt, healthLine, signInLabel } from './connectorFacts';
import { CallsFactValue } from './CallsFactValue';
import { ConnectorToolsTab, useToolSearchState } from './ConnectorToolsTab';
import { ConnectorCannotConnect } from './ConnectorCannotConnect';
import { ConnectorDetailsTab } from './ConnectorDetailsTab';
import { ConnectorUsageTab } from './ConnectorUsageTab';
import { useConnectorUsage } from './hooks/useConnectorUsage';
import { CONNECTOR_USAGE_DAYS, rowServers } from './utils/connectorUsage';
import {
  connectorEditBlock,
  noDeleteRightsReason,
  noEditRightsReason,
  ACTIONS_PENDING_REASON,
  SESSION_ACTIONS_REASON,
} from './connectorEdit';
import { useConnectorWriter } from '../../hooks/useConnectorWriter';
import type { ConnectorManagerEdit } from '../shared/hooks';

/** How long a success toast stays, as on the platform's other deletes. */
const TOAST_TIMEOUT_MS = 6000;

/**
 * muster's endpoint, the address an MCP client connects to, with its copy
 * button: under the page's title, above its tabs, since it is what the page
 * is opened for more often than its tools.
 */
function MusterEndpoint({ endpoint }: { endpoint: string }) {
  // Inline: the page's description is a paragraph.
  return (
    <>
      Endpoint{' '}
      <Text
        as="span"
        variant="body-medium"
        color="primary"
        style={{ fontFamily: 'monospace', wordBreak: 'break-all' }}
      >
        {endpoint}
      </Text>{' '}
      <span style={{ display: 'inline-flex', verticalAlign: 'middle' }}>
        <CopyButton text={endpoint} label="Copy endpoint" size="compact" />
      </span>
    </>
  );
}

/**
 * The line under the connector's name: its description; for muster, what it
 * is and that it is fixed; for an infrastructure family, that it has an
 * instance per management cluster.
 */
function connectorMeta(
  row: ServerPageRow,
  description: string | undefined,
): string | undefined {
  if (row.kind === 'core') {
    return MUSTER_PAGE_DESCRIPTION;
  }
  if (
    row.kind === 'family' &&
    familyToolGroup(row.servers) === 'infrastructure'
  ) {
    if (!description) {
      return INFRASTRUCTURE_FAMILY_NOTE;
    }
    const sentence = /[.!?]$/.test(description.trim())
      ? description.trim()
      : `${description.trim()}.`;
    return `${sentence} ${INFRASTRUCTURE_FAMILY_NOTE}`;
  }
  return description;
}

/**
 * The connector's state beside its name: a dot and its words, as the
 * Customize list and the agent, model and session headers draw a state. The
 * words stay muster's own (`serverStateLabel`, `familyHealthLabel`), with the
 * Ready condition's explanation as the tooltip.
 */
function StatusBadge({
  row,
  displayName,
  portalOnly,
}: {
  row: ServerPageRow;
  displayName: string;
  /**
   * The person's sign-in serves this muster session only, so the state says
   * so in place of muster's healthy one, as the Customize list does.
   */
  portalOnly?: ExplainedStatusText;
}) {
  if (row.kind === 'server' && portalOnly) {
    return (
      <StatusWithHint
        {...portalOnly}
        subject={displayName}
        title={row.server.getStateExplanation()}
      />
    );
  }
  if (row.kind === 'server') {
    return (
      <span title={row.server.getStateExplanation()}>
        <StatusDot
          tone={
            SEVERITY_DOT_TONE[mcpServerStateSeverity(row.server.getState())]
          }
          label={serverStateLabel(row.server)}
        />
      </span>
    );
  }
  if (row.kind === 'family') {
    const worst = row.servers
      .map(server => mcpServerStateSeverity(server.getState()))
      .reduce<MCPServerSeverity>(worstSeverity, 'ok');
    return (
      <StatusDot
        tone={SEVERITY_DOT_TONE[worst]}
        label={familyHealthLabel(row.servers)}
      />
    );
  }
  return null;
}

function ConnectorPageContent({
  row,
  displayName,
  servers,
  installation,
  usedBy,
}: {
  row: ServerPageRow;
  /** What people call it; `serverRowKey(row)` stays what links and muster use. */
  displayName: string;
  servers: MCPServer[];
  installation: string;
  usedBy?: ReactElement;
}) {
  const session = useMusterSession();
  const { authenticated } = session;
  const navigate = useNavigate();
  const toastApi = useApi(toastApiRef);
  const basePath = useSplatBasePath();
  const paths = useConnectorListPaths();
  // The list, where its crumb, its tags and a removal lead.
  const listPath = paths.connectors;
  const { activeInstallationInfo } = useMusterInstance();
  const endpoint =
    row.kind === 'core'
      ? (activeInstallationInfo?.publicUrl ?? activeInstallationInfo?.endpoint)
      : undefined;
  const serversRoute = useRouteRef(mcpServersRouteRef);
  const name = serverRowKey(row);
  // Its address below the installation, which every link to it and its
  // tools' pages use: `name`, or `-/<namespace>/<name>` for an organization's.
  const pageKey = serverPageKey(row);
  const members = useMemo(() => rowServers(row), [row]);
  const representativeInfo = representativeServer(row, installation);
  const representative = representativeInfo?.server;
  const accessQuery = useConnectorAccess(installation, authenticated);
  const links = useServerPageLinks();
  const family =
    row.kind === 'family'
      ? familyAccess(row.servers, accessQuery.data)
      : undefined;
  const access =
    family ??
    (row.kind === 'server'
      ? instanceAccess(row.server, accessQuery.data)
      : undefined);
  const singular = row.kind === 'server' ? row.server : undefined;

  // Above the tabs, so a search on Tools survives a visit to another tab:
  // the tab links carry no query, and the page is keyed per
  // connector, so another connector starts afresh.
  const toolSearch = useToolSearchState();
  const tools = useServerTools(row, servers, installation, {
    enabled: authenticated,
  });
  const counts = useServerCapabilityCounts(representative, {
    enabled: authenticated,
  });
  const icon = useConnectorIcon(row, installation, authenticated);
  const fleetClusters = useMemo(
    () => fleetManagementClusters(familyGroups(partitionServers(servers))),
    [servers],
  );

  const serverNames = useMemo(
    // muster's key for a singular server, an organization's
    // `<namespace>/<name>`; a family's name and each instance's.
    () => [
      ...new Set([
        ...(singular ? [] : [name]),
        ...members.map(connectorAuthName),
      ]),
    ],
    [name, members, singular],
  );
  // One read for the Usage tab and the Details' calls, so the two agree;
  // none for muster itself, whose own tools no connector counts. Only on
  // those two tabs: Tools, where a connector opens, shows no usage, and
  // each connector's read repeats the installation-wide `data_start` query.
  const { '*': splat = '' } = useParams();
  // A trailing slash names the same tab, which the nested routes render.
  const tabPath = splat.replace(/\/+$/, '');
  // The Usage tab's window follows the `?window=` Usage → Connectors links
  // with, so a row's figures and the tab it opens agree. Details keeps its 30
  // days, which its label names.
  const [searchParams] = useSearchParams();
  const usageDays =
    tabPath === 'usage'
      ? parseUsageWindowParam(searchParams.get(USAGE_WINDOW_PARAM))
      : CONNECTOR_USAGE_DAYS;
  const usage = useConnectorUsage(row, installation, {
    enabled: authenticated && (tabPath === 'usage' || tabPath === 'details'),
    days: usageDays,
    withToolLatency: tabPath === 'usage',
  });

  // The person's own sign-in to the connector. Signing in is offered where its
  // absence shows — the Tools tab's gate, in place of the hidden tools — so
  // the header's actions are the same whatever this state is; signing out is
  // a menu entry.
  const canSignIn = Boolean(
    singular && authenticated && singular.canAuthenticateInteractively(),
  );
  const signIn = useServerSignIn(
    singular ? connectorAuthName(singular) : '',
    canSignIn ? installation : undefined,
    { noun: 'connector' },
  );
  // muster's report of this person's sign-in where it was read, so the badge
  // and the Customize list agree on "Portal only"; without one (no muster
  // session, still loading) nobody signed in, and the badge keeps muster's
  // state.
  const portalOnly = singular
    ? portalOnlyStatus(
        singular,
        displayName,
        canSignIn ? signIn.status : undefined,
      )
    : undefined;
  const canSignOut =
    canSignIn &&
    !signIn.isSsoManaged &&
    singular!.getAuth()?.type === 'oauth' &&
    signIn.isConnected;

  // Edit opens the connector wizard on this connector (its `edit` address),
  // the flow that added it; the wizard's edit gate seeds it from the server
  // list. Who writes it: connector-manager where muster serves one that
  // takes `organization`, at the connector's location, else muster.
  const writer = useConnectorWriter(singular, installation, {
    enabled: authenticated,
  });
  // The same block covers the tool settings, which change at the edit's
  // Test & Tools step.
  const editBlock = connectorEditBlock(row, authenticated, writer);
  const settingsBlock = editBlock;
  const wizardLinks = useConnectorWizardLinks();
  const editNamespace =
    singular && isOrganizationServer(singular)
      ? singular.getNamespace()
      : undefined;
  const editHref =
    singular && !editBlock
      ? wizardLinks('connect', {
          name: singular.getName(),
          installation,
          namespace: editNamespace,
        })
      : undefined;
  const gitOpsManaged = singular ? isGitOpsManaged(singular) : false;
  const settingsHref =
    singular && !settingsBlock
      ? wizardLinks('test', {
          name: singular.getName(),
          installation,
          namespace: editNamespace,
        })
      : undefined;
  // Whether this person may change the connector: connector-manager's review
  // as them (`get_connector`'s `permissions.updateConnector`), a hint the
  // write checks again. Unknown (connector-manager not used here, still
  // asked, a failed read) leaves Edit and the tool settings enabled; a
  // refused save then says why.
  const canEdit =
    writer.kind === 'connector-manager' ? writer.updateConnector : undefined;
  const noEditRights = canEdit === false;
  const noEditRightsText = noEditRightsReason(
    singular?.getNamespace() ?? MUSTER_NAMESPACE,
  );
  const blockedTools = useMemo(() => {
    const approval = singular?.getApproval();
    if (!singular || !approval?.tools) {
      return undefined;
    }
    // An organization's connector's tools carry its namespace.
    const prefix = connectorToolNamePrefix(singular);
    return Object.entries(approval.tools)
      .filter(([, setting]) => setting === 'Block')
      .map(([tool]) => `${prefix}_${tool}`)
      .sort();
  }, [singular]);

  const [action, setAction] = useState<LiveAction | undefined>();
  const [actionOpen, setActionOpen] = useState(false);
  const openAction = (next: LiveAction) => {
    setAction(next);
    setActionOpen(true);
  };
  const [gitOpsOpen, setGitOpsOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonEdit, setJsonEdit] = useState<ConnectorManagerEdit | undefined>();

  const menu: MoreActionsMenuItem[] = [];
  if (singular && gitOpsManaged) {
    menu.push({
      id: 'edit-in-git',
      label: 'Edit in Git…',
      onAction: () => setGitOpsOpen(true),
    });
  }
  if (singular && editBlock?.cause === 'wizard') {
    menu.push({
      id: 'edit-as-json',
      label: 'Edit as JSON…',
      onAction: () => {
        // The version the edit starts from, kept while the dialog is open.
        setJsonEdit(
          writer.kind === 'connector-manager'
            ? { location: writer.location, etag: writer.etag }
            : undefined,
        );
        setJsonOpen(true);
      },
    });
  }
  // Offered whenever the settings can be changed here, enabled unless
  // connector-manager said the person may not (as Edit is): where that is not
  // known a refused save explains itself, and the settings step says when
  // muster takes no tool settings. An organization's connector whose location
  // is not known says why its settings are not offered.
  if (singular && settingsHref) {
    menu.push({
      id: 'change-tool-settings',
      label: 'Change tool settings',
      href: noEditRights ? undefined : settingsHref,
      isDisabled: noEditRights,
      ...(noEditRights && { disabledReason: noEditRightsText }),
    });
  } else if (
    singular &&
    (settingsBlock?.cause === 'location-unknown' ||
      settingsBlock?.cause === 'platform-server')
  ) {
    menu.push({
      id: 'change-tool-settings',
      label: 'Change tool settings',
      isDisabled: true,
      disabledReason: settingsBlock.reason,
    });
  }
  if (canSignOut) {
    menu.push({
      id: 'sign-out',
      label: 'Sign out',
      onAction: () => signIn.signOut(),
    });
  }
  // connector-manager's writes wait for its read of the connector, which
  // says whether they open a pull request; a connector the portal sees in
  // git that connector-manager does not is left to Git.
  const managerWrites = writer.kind === 'connector-manager';
  const actionsOffered = managerWrites
    ? !writer.connectorReadPending &&
      (!gitOpsManaged || Boolean(writer.kustomization))
    : !gitOpsManaged;
  const noUpdateRights = managerWrites && writer.updateConnector === false;
  const noDeleteRights = managerWrites && writer.deleteConnector === false;
  const noRightsReason = (denied: boolean, reason: string) =>
    denied ? { isDisabled: true, disabledReason: reason } : {};
  if (singular && authenticated && actionsOffered) {
    const live = serverLiveActions(singular, writer);
    if (live.reconnect && !live.reconnectGate) {
      const reconnect = live.reconnect;
      menu.push({
        id: 'reconnect',
        label: 'Reconnect…',
        ...noRightsReason(noUpdateRights, noEditRightsText),
        onAction: () =>
          openAction({
            ...reconnect,
            label: `Reconnect "${displayName}"?`,
          }),
      });
    }
    if (live.deactivate) {
      const deactivate = live.deactivate;
      menu.push({
        id: 'turn-off',
        label: 'Turn off…',
        ...noRightsReason(noUpdateRights, noEditRightsText),
        onAction: () =>
          openAction({
            ...deactivate,
            label: `Turn off "${displayName}"?`,
            confirmLabel: 'Turn off',
          }),
      });
    }
    if (live.activate) {
      const activate = live.activate;
      menu.push({
        id: 'turn-on',
        label: 'Turn on…',
        ...noRightsReason(noUpdateRights, noEditRightsText),
        onAction: () =>
          openAction({
            ...activate,
            label: `Turn on "${displayName}"?`,
            confirmLabel: 'Turn on',
          }),
      });
    }
    const remove = live.remove;
    if (remove) {
      menu.push({
        id: 'remove',
        label: 'Remove…',
        danger: true,
        ...noRightsReason(
          noDeleteRights,
          noDeleteRightsReason(singular.getNamespace() ?? MUSTER_NAMESPACE),
        ),
        onAction: () =>
          openAction({
            ...remove,
            label: `Remove "${displayName}"?`,
            confirmLabel: 'Remove',
          }),
      });
    }
  }

  const readOnlyToolCount = tools.tools?.filter(isReadOnly).length;
  const target = useMemo<ConnectorPageTarget>(() => {
    const ownerOf = serverPageResolver(servers);
    return {
      name,
      installation,
      serverNames,
      ownsTool: toolName => ownerOf(toolName) === pageKey,
      readOnlyToolCount,
    };
  }, [name, pageKey, installation, serverNames, servers, readOnlyToolCount]);

  const sessionGate: ReactNode = authenticated ? undefined : (
    <SessionGate
      session={session}
      installation={installation}
      context="Tools need a Muster session."
    />
  );
  // An SSO connector that refused this person's sign-in hides its tools as a
  // missing sign-in does, but nothing signs in to it: the Customize list says
  // "Cannot connect" with the why in a hint, and this gate says it in full.
  let signInGate: ReactNode;
  if (singular && canSignIn && signIn.isSsoRefused) {
    signInGate = (
      <ConnectorCannotConnect
        displayName={displayName}
        error={signIn.status?.error}
      />
    );
  } else if (singular && canSignIn && signIn.needsLogin) {
    signInGate = (
      <Flex direction="column" gap="2" align="start">
        <Text as="p" variant="body-medium">
          {signIn.signInRefusal
            ? 'You cannot sign in to this connector here, so its tools stay hidden.'
            : 'Sign in to this connector to see its tools.'}
        </Text>
        <ServerAuthActions
          noun="connector"
          serverName={connectorAuthName(singular)}
          displayName={displayName}
          installation={installation}
          oauthConfigured={singular.getAuth()?.type === 'oauth'}
          signInGate={
            singular.getSuspended()
              ? deactivatedSignInGate('connector')
              : undefined
          }
        />
      </Flex>
    );
  }

  if (
    family &&
    family.reach !== 'connected' &&
    family.reach !== 'portal-only' &&
    family.reach !== 'deactivated'
  ) {
    const instancesExplanation = noInstanceToolsExplanation(members);
    signInGate = (
      <Alert
        status={
          family.waiting.length > 0 || instancesExplanation.tone === 'warning'
            ? 'warning'
            : 'info'
        }
        title={family.status.label}
        description={
          family.waiting.length === 0 && instancesExplanation.tone === 'warning'
            ? instancesExplanation.text
            : (family.status.explanation ?? instancesExplanation.text)
        }
        customActions={
          family.waiting.length > 0 ? (
            <FamilySignIn
              installation={installation}
              displayName={displayName}
              waiting={family.waiting}
              status={family.status}
            />
          ) : (
            <Link
              href={links.server(pageKey, installation, { tab: 'instances' })}
            >
              View instances
            </Link>
          )
        }
      />
    );
  }

  const explained = singular
    ? noToolsExplanation(singular)
    : noInstanceToolsExplanation(members);
  // One alert per problem: the sign-in error above the tabs already says it.
  const signInErrorShown = canSignIn && Boolean(signIn.error);
  const emptyExplanation: NoToolsExplanation = signInErrorShown
    ? { ...explained, tone: 'neutral' }
    : explained;

  const capabilities = (
    [
      ['resources', 'Resources', counts.resourcesCount],
      ['prompts', 'Prompts', counts.promptsCount],
    ] as const
  ).map(([capability, title, count]) => ({
    capability,
    title,
    count,
    shown: (count ?? 0) > 0,
  }));

  // A connector muster holds no connection to has nothing to count: "Tools
  // (0)" would read as a connector without tools.
  const reached =
    row.kind === 'core' ||
    (singular
      ? !singular.getSuspended() &&
        mcpServerStateSeverity(singular.getState()) === 'ok'
      : members.some(
          server => mcpServerStateSeverity(server.getState()) === 'ok',
        ));
  const toolsCount = tools.tools?.length;
  let toolsTabCount: RouteTabSpec['count'] = toolsCount;
  if (tools.isLoading || tools.connecting?.length) {
    toolsTabCount = 'loading';
  } else if (!reached && !toolsCount) {
    toolsTabCount = undefined;
  }
  const tabs: RouteTabSpec[] = [
    { id: 'tools', path: '', title: 'Tools', count: toolsTabCount },
  ];
  // Every other tab by its path, one of `CONNECTOR_PAGE_TAB_PATHS`.
  const addTab = (
    path: ConnectorPageTabPath,
    title: string,
    count?: RouteTabSpec['count'],
  ) => tabs.push({ id: path, path, title, count });
  for (const { capability, title, count, shown } of capabilities) {
    if (shown) {
      addTab(capability, title, count);
    }
  }
  // Before Used by, as on the model page; muster's own tools are counted
  // under no connector, so muster has none.
  const hasUsage = row.kind !== 'core';
  if (hasUsage) {
    addTab('usage', 'Usage');
  }
  if (usedBy && row.kind !== 'core') {
    addTab('used-by', 'Used by');
  }
  if (row.kind === 'family') {
    addTab('instances', 'Instances', row.servers.length);
  }

  // The Details tab's plain facts; the address and the rest of the MCPServer
  // are in its Technical details.
  const facts: Fact[] = [];
  const tags = rowTags(row);
  if (tags.length > 0) {
    facts.push({
      label: 'Tags',
      value: (
        <TagList
          tags={tags}
          getHref={
            // On the connector's own installation: the list's scope may be
            // another one, which does not list it.
            listPath
              ? tag =>
                  withInstallationQuery(listPath, installation, { tags: tag })
              : undefined
          }
        />
      ),
    });
  }
  if (representative) {
    facts.push({ label: 'Sign-in', value: signInLabel(representative) });
  }
  if (members.length > 0) {
    facts.push({ label: 'Health', value: healthLine(members) });
  }
  // From the first paint, with a skeleton while the session and the read are
  // pending, so the facts below it do not move when the figure lands.
  if (hasUsage) {
    facts.push({
      label: `Calls, ${lastDaysLabel(CONNECTOR_USAGE_DAYS)}`,
      value: <CallsFactValue usage={usage} session={session} />,
    });
  }
  const added = addedAt(members);
  if (added) {
    facts.push({
      label: 'Added',
      value: <DateComponent value={added} relative />,
    });
  }
  // Last, as the agent page's Overview is first: the tab people open least.
  // muster itself has neither facts nor an MCPServer, so no Details.
  const hasDetails = row.kind !== 'core';
  if (hasDetails) {
    addTab('details', 'Details');
  }

  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Customize', href: paths.customize },
    { label: 'Connectors', href: listPath },
    { label: displayName },
  ];

  const toIndex = <Navigate to={basePath} replace />;

  // The same two controls in the same place for every connector, whatever
  // its sign-in state or session: Edit, disabled with the reason where it
  // cannot be used, then the menu — itself disabled with the reason while
  // nothing in it is available. Only muster itself, which is never edited,
  // has neither.
  let editAction: ReactNode;
  if (row.kind !== 'core') {
    editAction =
      editHref && !noEditRights ? (
        <Button variant="secondary" onPress={() => navigate(editHref)}>
          Edit
        </Button>
      ) : (
        <DisabledAction
          reason={
            noEditRights
              ? noEditRightsText
              : (editBlock?.reason ??
                'The connector wizard is not available here.')
          }
        >
          {describedBy => (
            <Button
              variant="secondary"
              isDisabled
              aria-describedby={describedBy}
            >
              Edit
            </Button>
          )}
        </DisabledAction>
      );
  }
  let menuAction: ReactNode;
  if (menu.length > 0) {
    menuAction = <MoreActionsMenu items={menu} />;
  } else if (singular) {
    // Without a muster session, every action runs through it; with one, only
    // while the installation's writer is asked.
    menuAction = (
      <DisabledAction
        reason={authenticated ? ACTIONS_PENDING_REASON : SESSION_ACTIONS_REASON}
      >
        {describedBy => (
          <ButtonIcon
            icon={<MoreVertIcon />}
            aria-label="More actions"
            variant="tertiary"
            isDisabled
            aria-describedby={describedBy}
          />
        )}
      </DisabledAction>
    );
  }

  return (
    <ConnectorPageTargetProvider target={target}>
      <ShellPage
        title={displayName}
        breadcrumbs={breadcrumbs}
        leading={
          <ConnectorLogo name={displayName} icon={icon} size={56} decorative />
        }
        badges={
          access ? (
            <StatusWithHint {...access.status} subject={displayName} />
          ) : (
            <StatusBadge
              row={row}
              displayName={displayName}
              portalOnly={portalOnly}
            />
          )
        }
        meta={connectorMeta(row, representative?.getDescription())}
        description={
          endpoint ? <MusterEndpoint endpoint={endpoint} /> : undefined
        }
        actions={editAction}
        menu={menuAction}
        tabs={tabs}
      >
        <Flex direction="column" gap="3">
          {canSignIn && signIn.error && (
            <Alert status="danger" description={signIn.error} />
          )}
          {canSignIn && signIn.note && (
            <Alert status="info" description={signIn.note} />
          )}
          <Routes>
            <Route
              index
              element={
                <ConnectorToolsTab
                  server={pageKey}
                  installation={installation}
                  tools={tools}
                  emptyExplanation={emptyExplanation}
                  sessionGate={sessionGate}
                  signInGate={signInGate}
                  searchState={toolSearch}
                  blockedTools={blockedTools}
                  settingsHref={settingsHref}
                  mayChangeSettings={canEdit}
                  settingsInGit={gitOpsManaged}
                  newToolsRule={singular?.getApproval()?.rule}
                />
              }
            />
            {capabilities.map(({ capability, shown }) => (
              <Route
                key={capability}
                path={capability}
                element={
                  !representativeInfo || (counts.isLoaded && !shown) ? (
                    toIndex
                  ) : (
                    <ServerCapabilityTab
                      capability={capability}
                      row={row}
                      representative={representativeInfo}
                      sessionGate={sessionGate}
                    />
                  )
                }
              />
            ))}
            {hasUsage && (
              <Route
                path="usage"
                element={
                  <ConnectorUsageTab
                    row={row}
                    server={pageKey}
                    installation={installation}
                    days={usageDays}
                    usage={usage}
                    tools={tools}
                    ownsTool={target.ownsTool}
                    sessionGate={
                      authenticated ? undefined : (
                        <SessionGate
                          session={session}
                          installation={installation}
                          context="Usage figures need a Muster session."
                        />
                      )
                    }
                  />
                }
              />
            )}
            {usedBy && row.kind !== 'core' && (
              <Route path="used-by" element={usedBy} />
            )}
            {row.kind === 'family' && (
              <Route
                path="instances"
                element={
                  <ServerInstancesTab
                    instances={row.servers}
                    fleetClusters={fleetClusters}
                    authenticated={authenticated}
                    windowed
                    accessData={accessQuery.data}
                  />
                }
              />
            )}
            {hasDetails && (
              <Route
                path="details"
                element={
                  <ConnectorDetailsTab
                    row={row}
                    facts={facts}
                    representative={representative}
                    installation={installation}
                  />
                }
              />
            )}
            <Route path="*" element={toIndex} />
          </Routes>
        </Flex>
        {singular && gitOpsManaged && (
          <GitOpsEditDialog
            resource={singular}
            isOpen={gitOpsOpen}
            onOpenChange={setGitOpsOpen}
          />
        )}
        {singular && editBlock?.cause === 'wizard' && (
          <AdHocServerDialog
            server={singular}
            open={jsonOpen}
            onClose={() => setJsonOpen(false)}
            connectorManagerEdit={jsonEdit}
          />
        )}
        {singular && actionsOffered && (
          <ConfirmActionDialog
            server={singular}
            action={action}
            open={actionOpen}
            onClose={() => setActionOpen(false)}
            onDone={done => {
              const away = listPath ?? serversRoute?.();
              if (done.destructive && !done.commit && away) {
                // Leaving the page takes the dialog's own confirmation with
                // it, so the removal is acknowledged as the platform's other
                // deletes are: a toast on the list it returns to.
                toastApi.post({
                  title: `Connector "${displayName}" removed`,
                  status: 'success',
                  timeout: TOAST_TIMEOUT_MS,
                });
                navigate(away);
              }
            }}
          />
        )}
      </ShellPage>
    </ConnectorPageTargetProvider>
  );
}

export interface ConnectorPageProps {
  /**
   * The Used by tab's content, attached by another plugin to the MCP servers
   * sub-page's `usedBy` input. Without it the tab is left out.
   */
  usedBy?: ReactElement;
}

/**
 * One connector's page in the agent-platform shell: Tools (the index), Used
 * by, a family's Instances, Resources and Prompts when it exposes any, and
 * Details with its facts and technical details. `:server` names a server, a
 * server family or muster itself on the installation the address names (the
 * muster providers are pinned to it).
 *
 * Edit opens the connector wizard pre-filled
 * (`<installation>/<server>/edit`), the flow that added the
 * connector, the way agents and skills are edited. Where the
 * wizard cannot edit the connector — applied from Git, a family, no muster
 * session, settings the wizard cannot represent — Edit stays in place,
 * disabled, saying why.
 */
export function ConnectorPage({ usedBy }: ConnectorPageProps) {
  const { key, resolution, deciding } = useConnectorAddress();
  const { mcpServers } = useMusterInstance();
  const row = resolution.kind === 'row' ? resolution.row : undefined;
  // What people read: the display name once the connector is read (a cached
  // row names it while it is read again), its URL name until then. `key`
  // stays what links, muster and the URL use.
  const shownName = useMemo(
    () =>
      row
        ? serverRowDisplayName(row, mcpServerDisplayNames(mcpServers))
        : connectorPageKeyLabel(key),
    [row, mcpServers, key],
  );
  // Above every state the page can be in; the form an agent's page uses.
  return (
    <>
      <ShellDocumentTitle title={[shownName, 'Connectors']} />
      <ConnectorPageBody
        serverKey={key}
        resolution={resolution}
        deciding={deciding}
        shownName={shownName}
        usedBy={usedBy}
      />
    </>
  );
}

function ConnectorPageBody({
  serverKey: key,
  resolution,
  deciding,
  shownName,
  usedBy,
}: ConnectorPageProps & {
  serverKey: string;
  resolution: ConnectorAddressResolution;
  deciding: boolean;
  shownName: string;
}) {
  const { mcpServers, activeInstallation } = useMusterInstance();
  const { installation = '', '*': tab = '' } = useParams();
  const { search } = useLocation();
  const paths = useConnectorListPaths();
  const links = useServerPageLinks();
  const listPath = paths.connectors;

  // Until the address is decided, its loading state: never a redirect or a
  // "not found" made before muster's keys tell its connectors apart.
  if (deciding) {
    // The loaded page's frame from the first paint — trail, tile, badge row,
    // tab strip — with skeletons where the read will fill in
    // (T95). Tools is the one tab every connector has; the rest join it.
    return (
      <ShellPage
        title={shownName}
        breadcrumbs={[
          { label: 'Customize', href: paths.customize },
          { label: 'Connectors', href: listPath },
          { label: shownName },
        ]}
        // The logo's place held: the letter, then the icon, would flicker.
        leading={<Skeleton width={56} height={56} />}
        badges={<ShellPageBadgeSkeleton />}
        // Tools with its count's place held, so the tab keeps its width as
        // the page and then the tools land.
        tabs={[{ id: 'tools', path: '', title: 'Tools', count: 'loading' }]}
      >
        <LoadingIndicator label="Reading the environment's connectors…" />
      </ShellPage>
    );
  }
  if (!activeInstallation) {
    return (
      <ShellPage
        title={shownName}
        breadcrumbs={[
          { label: 'Customize', href: paths.customize },
          { label: 'Connectors', href: listPath },
          { label: shownName },
        ]}
      >
        <EmptyStateCard
          title="Environment not available"
          description={`Connectors on ${installation} cannot be read here. It may be turned off under Cluster access, or run no muster.`}
          actions={
            paths.connectors ? (
              <Link href={paths.connectors}>Back to connectors</Link>
            ) : undefined
          }
        />
      </ShellPage>
    );
  }
  // An address the connector no longer has (an organization's before it had
  // its own, `<installation>/<name>`): its page, once decided; a choice where
  // several organizations' connectors have that name.
  if (resolution.kind === 'moved') {
    const href = links.server(resolution.key, installation);
    if (href) {
      return (
        <Navigate to={`${href}${tab ? `/${tab}` : ''}${search}`} replace />
      );
    }
  }
  if (resolution.kind === 'choice') {
    return (
      <ConnectorNameChoice
        name={key}
        installation={activeInstallation}
        named={resolution.named}
        servers={mcpServers}
      />
    );
  }
  if (resolution.kind !== 'row') {
    return (
      <ShellPage
        title={shownName}
        breadcrumbs={[
          { label: 'Customize', href: paths.customize },
          { label: 'Connectors', href: listPath },
          { label: shownName },
        ]}
      >
        <EmptyStateCard
          title={`No connector “${shownName}” on ${activeInstallation}`}
          description="It may be on another environment, or removed."
          actions={
            paths.connectors ? (
              <Link href={paths.connectors}>Back to connectors</Link>
            ) : undefined
          }
        />
      </ShellPage>
    );
  }
  return (
    <ConnectorPageContent
      key={`${activeInstallation}/${key}`}
      row={resolution.row}
      displayName={shownName}
      servers={mcpServers}
      installation={activeInstallation}
      usedBy={usedBy}
    />
  );
}
