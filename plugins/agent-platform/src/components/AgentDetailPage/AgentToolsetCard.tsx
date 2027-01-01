import { useCallback, useMemo } from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import { Alert, Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import { Agent } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  ApprovalBadge,
  approvalSourceLabel,
  reportedSetting,
  serverPageResolver,
  ServerSignIn,
  useConnectorLabels,
  withInstallationQuery,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  InfoCard,
  INITIAL_ROWS,
  LoadingIndicator,
  ShowMore,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentManagerInfo } from '../../hooks/useAgentManager';
import { useAgentToolset } from '../../hooks/useAgentToolset';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';
import { useMusterServers } from '../../hooks/useMusterServers';
import { useMusterToolCatalogue } from '../../hooks/useMusterToolCatalogue';
import { useToolsetResolution } from '../../hooks/useToolsetResolution';
import { useAgentApproval } from '../../hooks/useAgentApproval';
import {
  AGENT_APPROVAL_SETTING_HINTS,
  APPROVAL_NOT_ENFORCED_NOTE,
  reportSummary,
} from '../../lib/agentApproval';
import {
  publicOwnerName,
  publicServerOwnerOf,
  type PublicOwner,
} from '../../lib/publicNamespaces';
import { OWNER_LABEL } from '../../lib/tenants';
import {
  buildCatalogue,
  parseSelector,
  labelOfPresetSelector,
  selectorLabel,
  toolsetHasTools,
  toolsetShape,
  unsignedServerSelectors,
} from '../../lib/toolset';
import { musterServersExternalRouteRef } from '../../routes';
import { useConnectorPageLinks } from '../../hooks/useConnectorPageLinks';
import { ToolsetResolutionList } from '../ToolsetResolutionList';
import { useOrganizationDirectory } from '../OrganizationDirectoryProvider';
import { PublicBadge } from '../PublicBadge';

const useStyles = makeStyles(theme => ({
  selectors: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
  },
  selector: {
    fontSize: 13,
    padding: theme.spacing(0.25, 1),
    borderRadius: 999,
    border: `1px solid ${theme.palette.divider}`,
    // A selector written out is one long token (a server prefix, a tool
    // name): it breaks inside its chip rather than run past the card.
    minWidth: 0,
    maxWidth: '100%',
    boxSizing: 'border-box',
    overflowWrap: 'anywhere',
  },
  selectorCode: {
    fontFamily: 'monospace',
  },
  selectorUnmatched: {
    borderStyle: 'dashed',
    color: theme.palette.text.secondary,
    textDecoration: 'line-through',
  },
  // The organization beside a public namespace's server reads as text, not
  // as part of the selector.
  publicOwner: {
    fontFamily: theme.typography.fontFamily,
    textDecoration: 'none',
    display: 'inline-block',
  },
  heading: {
    marginTop: theme.spacing(1),
  },
}));

function selectorTitle(selector: string, isUnmatched: boolean) {
  return isUnmatched
    ? `${selector} — matches nothing for you right now`
    : selector;
}

/**
 * The declared selectors as chips — a preset by its label, anything else as
 * written — the ones matching nothing for the viewer struck through. A
 * public namespace's server (`publicOwnerOf`) names its organization, with
 * the Public badge.
 */
function DeclaredSelectors({
  selectors,
  unmatched,
  publicOwnerOf,
}: {
  selectors: string[];
  unmatched: string[];
  publicOwnerOf: (selector: string) => PublicOwner | undefined;
}) {
  const classes = useStyles();
  const missing = new Set(unmatched);
  return (
    // A page of chips at a time: a toolset written out tool by tool can run
    // to hundreds of selectors.
    <ShowMore items={selectors} initial={INITIAL_ROWS} noun="selection">
      {visible => (
        <div
          className={classes.selectors}
          role="list"
          aria-label="Declared toolset"
        >
          {visible.map(selector => {
            const isUnmatched = missing.has(selector);
            const publicOwner = publicOwnerOf(selector);
            return (
              <span
                key={selector}
                role="listitem"
                className={[
                  classes.selector,
                  labelOfPresetSelector(selector) === undefined
                    ? classes.selectorCode
                    : '',
                  isUnmatched ? classes.selectorUnmatched : '',
                ].join(' ')}
                title={selectorTitle(selector, isUnmatched)}
              >
                {selectorLabel(selector)}
                {isUnmatched ? ' (matches nothing for you)' : ''}
                {publicOwner && (
                  <span className={classes.publicOwner}>
                    {` · ${OWNER_LABEL}: ${publicOwnerName(publicOwner)} `}
                    <PublicBadge owner={publicOwner} noun="connector" />
                  </span>
                )}
              </span>
            );
          })}
        </div>
      )}
    </ShowMore>
  );
}

/**
 * How muster holds the agent to its toolset, in agent-manager's words
 * (`get_info`'s `toolsetBound`): where the installation trusts the actor JWT,
 * agent-manager binds the toolset to each session at muster when it starts,
 * so every process in the sandbox is held to it whatever header it sends;
 * elsewhere the runtime only declares it in the `X-Muster-Toolset` header.
 */
function ToolsetEnforcement({ isBound }: { isBound: boolean }) {
  return (
    <Flex direction="column" gap="1">
      <Text variant="body-small">
        {isBound
          ? 'Bound to each session at its start. A change applies to new sessions.'
          : 'Declared: the agent sends it as the X-Muster-Toolset header, and a process in its sandbox that omits the header is not held to it.'}
      </Text>
      <Text variant="body-small" color="secondary">
        Composition, not authorization: never more than your own access.
      </Text>
    </Flex>
  );
}

/**
 * The agent's toolset: what it declares, and what that resolves to for the
 * person looking at it.
 *
 * Reads the declaration off the agent's carrier `RemoteMCPServer` — the
 * `X-Muster-Toolset` header the chart renders from the `toolset` value onto the
 * per-agent gateway server the template binds — so this page, `kubectl get
 * remotemcpserver -o yaml` and agent-manager tell the same story. Resolves it
 * through the viewer's own muster session, which is
 * what an agent invoked by them would get: toolset ∩ their access. Where the
 * viewer's own access is what is missing (a server they have not signed in
 * to), the sign-in is offered instead of an empty list.
 *
 * Loud where it matters: an agent with no toolset at all is labelled
 * *implicit full access*, and `preset:full` is *Full gateway access*. A
 * toolset naming a preset the installation no longer defines shows muster's
 * own error (D12) — never a quietly empty list.
 *
 * Rendered for an agent with tools only (`toolsetHasTools`): the page has no
 * Tools tab for a chat-only agent and sends `…/tools` to its Overview, so this
 * card draws nothing for one.
 */
export function AgentToolsetCard({ agent }: { agent: Agent }) {
  const classes = useStyles();
  const installation = agent.cluster;
  const namespace = agent.getNamespace();
  // Memoized on the read, so `selectors` keeps its identity across renders
  // (the resolution and grouping memos below depend on it).
  const { declared, isReading, isUnreadable } = useAgentToolset(agent);
  const selectors = useMemo(
    () => (declared.state === 'declared' ? declared.selectors : []),
    [declared],
  );
  const shape = toolsetShape(selectors);
  // The organization of a public namespace's server the toolset names, as
  // agent-manager names the namespace's organization.
  const { publicOwnerOf } = useOrganizationDirectory();
  const publicOwnerOfSelector = useCallback(
    (selector: string) => {
      const parsed = parseSelector(selector);
      return parsed?.kind === 'server'
        ? publicServerOwnerOf(parsed.name, serverNamespace =>
            publicOwnerOf(installation, serverNamespace),
          )
        : undefined;
    },
    [publicOwnerOf, installation],
  );
  const { info: managerInfo } = useAgentManagerInfo(installation);
  // The agent's approval of each tool (tool approval), when agent-manager
  // reports its settings: a column of the list below.
  const approval = useAgentApproval(installation, namespace, agent.getName());
  const approvalReady = approval.active && approval.report.status === 'ready';
  const isBound = managerInfo?.capabilities?.toolsetBound === true;

  const musterApi = useMusterPluginApi();
  const catalogue = useMusterToolCatalogue(installation);
  const {
    servers,
    resources: serverResources,
    labels,
    isLoading: isLoadingServers,
  } = useMusterServers(installation);
  // `preset:none` is exactly "no tools"; asking muster what it resolves to
  // would only ever answer nothing.
  const resolution = useToolsetResolution(
    installation,
    shape === 'none' ? [] : selectors,
  );
  const unsignedServers = useMemo(
    () =>
      unsignedServerSelectors(
        selectors,
        buildCatalogue(
          catalogue.tools,
          servers,
          catalogue.serversRequiringAuth,
        ),
      ),
    [selectors, catalogue.tools, servers, catalogue.serversRequiringAuth],
  );
  const unsignedNames = useMemo(
    () =>
      unsignedServers.map(
        selector => parseSelector(selector)?.name ?? selector,
      ),
    [unsignedServers],
  );
  // One source for the card: the MCPServers' labels it names every connector
  // by. Only a connector the person cannot read the MCPServer of (no access to
  // its namespace) is named as muster-backend names it for everyone, rather
  // than by its key.
  const unlabelled = useMemo(
    () => unsignedNames.filter(name => !labels.has(name)),
    [unsignedNames, labels],
  );
  const connectorLabel = useConnectorLabels(installation, unlabelled);
  const labelOfSelector = (selector: string) => {
    const name = parseSelector(selector)?.name ?? selector;
    return labels.get(name) ?? connectorLabel(name);
  };

  // Each tool links to its page beneath the server offering it, by muster's
  // own rule, so the page lists the tool; a tool nothing attributes lands on
  // the servers list, searched for its name. No links until the servers are
  // read, so none change under the pointer.
  const serversRoute = useRouteRef(musterServersExternalRouteRef);
  const connectorLinks = useConnectorPageLinks();
  const toolHref = useMemo(() => {
    if (isLoadingServers) {
      return undefined;
    }
    const pageOfTool = serverPageResolver(serverResources);
    return (name: string): string | undefined => {
      const server = pageOfTool(name);
      const href = server
        ? connectorLinks.tool(server, name, installation)
        : undefined;
      if (href) {
        return href;
      }
      return serversRoute
        ? withInstallationQuery(serversRoute(), installation, { q: name })
        : undefined;
    };
  }, [
    isLoadingServers,
    serverResources,
    installation,
    connectorLinks,
    serversRoute,
  ]);

  if (!toolsetHasTools(declared)) {
    return null;
  }

  let body: React.ReactNode;
  if (isReading) {
    // Until the carrier read answers, nothing can be said — and saying it
    // cannot be read would be wrong on every healthy agent. The indicator
    // holds itself back for 250ms, so a read served from cache shows nothing
    // at all.
    body = <LoadingIndicator label="Reading the agent's toolset…" />;
  } else if (declared.state === 'unresolved' && declared.sourced) {
    body = (
      <Alert
        status="info"
        title="Toolset not shown"
        description={`Gateway server ${declared.carrier} takes its X-Muster-Toolset header from a ConfigMap or Secret, which the portal does not read, so the toolset cannot be shown.`}
      />
    );
  } else if (declared.state === 'unresolved') {
    body = isUnreadable ? (
      <Alert
        status="info"
        title="Toolset not readable"
        description={`The RemoteMCPServers in ${namespace} on ${installation} could not be read — unreachable, or your account may not list them. The toolset is declared on ${declared.carrier}, so it cannot be shown.`}
      />
    ) : (
      <Alert
        status="warning"
        title="Gateway server missing"
        description={`This agent binds the gateway through RemoteMCPServer ${declared.carrier}, which does not exist in ${namespace}. It reaches nothing, and its toolset cannot be read.`}
      />
    );
  } else if (declared.state === 'implicit-full') {
    body = (
      <Alert
        status="warning"
        title="Implicit full access"
        description={`No toolset declared: gateway server ${declared.carrier} carries no X-Muster-Toolset header, so this agent can call every tool the gateway exposes to whoever invokes it, platform tools included. Assign one with agent-manager's update_agent or the chart's toolset value.`}
      />
    );
  } else {
    body = (
      <Flex direction="column" gap="3">
        <DeclaredSelectors
          selectors={selectors}
          unmatched={resolution.unmatched}
          publicOwnerOf={publicOwnerOfSelector}
        />
        <ToolsetEnforcement isBound={isBound} />
        {shape === 'full' && (
          <Alert
            status="warning"
            title="Full gateway access"
            description="The full preset: this agent can call every tool the gateway exposes to whoever invokes it, platform tools included."
          />
        )}
        {unsignedServers.length > 0 && musterApi && (
          <Flex direction="column" gap="2">
            <Alert
              status="info"
              title="Sign in to see these connectors' tools"
              description={`${unsignedServers
                .map(labelOfSelector)
                .join(
                  ', ',
                )} — in the toolset, but you are not signed in to them: their tools are missing below, and the agent cannot reach them through you.`}
            />
            {unsignedServers.map(selector => {
              const name = parseSelector(selector)?.name ?? selector;
              return (
                <ServerSignIn
                  noun="connector"
                  key={selector}
                  serverName={name}
                  displayName={labelOfSelector(selector)}
                  installation={installation}
                  showName
                />
              );
            })}
          </Flex>
        )}
        {/* h3, not h4: bui's AccordionTrigger wraps every disclosure
                heading in an h3 at every depth, so an h4 here would put this
                section's own heading *below* the headings it contains. Flat
                is the best available outline until the trigger's level can be
                set. */}
        <Text
          as="h3"
          variant="body-medium"
          weight="bold"
          className={classes.heading}
        >
          Resolves to, for you
          {resolution.status === 'resolved' && !resolution.connecting?.length
            ? ` (${resolution.tools.length})`
            : ''}
        </Text>
        {approvalReady && (
          <Text variant="body-small">
            Approval for this agent:{' '}
            {reportSummary(
              approval.report,
              approval.notEnforced,
              approval.pending,
            )}
            .
          </Text>
        )}
        {approval.active && approval.notEnforced && (
          <Alert
            status="warning"
            title="Approval settings not enforced"
            description={APPROVAL_NOT_ENFORCED_NOTE}
          />
        )}
        <ToolsetResolutionList
          resolution={resolution}
          servers={servers}
          toolHref={toolHref}
          trailingOf={
            approvalReady
              ? tool => {
                  const reported = approval.byName.get(tool.name)?.approval;
                  if (!reported) {
                    return null;
                  }
                  return (
                    <span
                      title={
                        approval.notEnforced
                          ? `${approvalSourceLabel(reported.source)} (saved, not enforced)`
                          : approvalSourceLabel(reported.source)
                      }
                    >
                      <ApprovalBadge
                        setting={reportedSetting(reported)}
                        builtIn={reported.source === 'builtin'}
                        hint={
                          AGENT_APPROVAL_SETTING_HINTS[
                            reportedSetting(reported)
                          ]
                        }
                      />
                    </span>
                  );
                }
              : undefined
          }
        />
      </Flex>
    );
  }

  return <InfoCard title="Toolset">{body}</InfoCard>;
}
