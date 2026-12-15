import { Alert, Flex, Text } from '@backstage/ui';
import { EffectBadge } from '@giantswarm/backstage-plugin-ui-react';
import {
  ServerSignIn,
  toolEffect,
  ToolTable,
  toolTableItem,
  type ToolTableItem,
  type ToolSummary,
} from '@giantswarm/backstage-plugin-muster-react';

import {
  bucketLabel,
  CatalogueGroup,
  countNoun,
  groupWorkflows,
  connectionLabel,
  type ConnectorConnection,
  shownConnection,
  selectorForTool,
  ServerBucket,
  serverSelector,
  rowToolNamePrefixes,
  shownToolNames,
  workflowNameOf,
} from '../../lib/toolset';
import { Disclosures, type DisclosureEntry } from '../Disclosures';
import { useSelectableCardStyles } from '../SelectableCard';
import { ShowMore } from '../ShowMore';

/**
 * One catalogue entry as a checkbox row. A workflow is shown under its own
 * name, without the `workflow_` prefix it carries as a tool; a connector's
 * tool under `shownName`, with its full name in the row's tooltip.
 *
 * Every row says what the tool does — Reads or Changes things — as the
 * Connector Tools tab and the CreateAgentTools artboard do (T60): it is what
 * the catalogue's effect filter sorts by, and an unannotated tool counts as
 * changing things. The server's own markers would only repeat the badge, so
 * the row carries none.
 */
function toolRowItem(
  tool: ToolSummary,
  shownName: string,
  selected: boolean,
  onToggle: (selector: string) => void,
): ToolTableItem {
  const selector = selectorForTool(tool);
  const isWorkflow = selector.startsWith('workflow:');
  const title = isWorkflow ? workflowNameOf(tool.name) : shownName;
  return toolTableItem(tool, {
    name: title,
    ...(title !== tool.name && { nameTooltip: tool.name }),
    annotations: undefined,
    meta: <EffectBadge effect={toolEffect(tool)} />,
    ariaLabel: `${isWorkflow ? 'Workflow' : 'Tool'} ${title}`,
    mode: {
      kind: 'select',
      role: 'checkbox',
      checked: selected,
      onToggle: () => onToggle(selector),
    },
  });
}

/**
 * Compact rows, the first few at once and the rest behind *Show all*. Under a
 * whole connector every row is ticked, since the connector covers it.
 */
function ToolRows({
  tools,
  prefixes,
  ariaLabel,
  noun,
  selected,
  covered = false,
  onToggle,
}: {
  tools: ToolSummary[];
  /** The connector's tool-name prefixes, which its rows are shown without. */
  prefixes?: readonly string[];
  ariaLabel: string;
  noun: 'tool' | 'workflow';
  selected: ReadonlySet<string>;
  covered?: boolean;
  onToggle: (selector: string) => void;
}) {
  // Over the whole list, not the rows on show: a clash behind Show all still
  // keeps the full names.
  const shown = shownToolNames(tools, prefixes);
  return (
    <ShowMore items={tools} noun={noun}>
      {visible => (
        <ToolTable
          role="group"
          ariaLabel={ariaLabel}
          items={visible.map(tool =>
            toolRowItem(
              tool,
              shown.get(tool.name) ?? tool.name,
              covered || selected.has(selectorForTool(tool)),
              onToggle,
            ),
          )}
        />
      )}
    </ShowMore>
  );
}

function pickedSuffix(count: number, whole = false): string {
  if (whole) {
    return ' · all tools selected';
  }
  return count > 0 ? ` · ${count} selected` : '';
}

function pickedTools(
  tools: ToolSummary[],
  selected: ReadonlySet<string>,
): number {
  return tools.filter(tool => selected.has(selectorForTool(tool))).length;
}

/** Below the whole-server row: the sign-in, the tool rows, or why there are none. */
function ServerTools({
  bucket,
  installation,
  signInAvailable,
  wholeServerSelected,
  selected,
  onToggle,
}: {
  bucket: ServerBucket;
  installation: string | undefined;
  signInAvailable: boolean;
  wholeServerSelected: boolean;
  selected: ReadonlySet<string>;
  onToggle: (selector: string) => void;
}) {
  if (bucket.needsSignIn) {
    return (
      <Flex direction="column" gap="2">
        <Alert
          status="info"
          title={`Sign in to see the tools of ${bucketLabel(bucket)}`}
          description={
            wholeServerSelected
              ? `Selected without a sign-in: it resolves for people with access to ${bucketLabel(
                  bucket,
                )}. Sign in to list and pick its tools.`
              : 'Sign in to list and pick its tools. The whole connector can be selected without it.'
          }
        />
        {/* muster naming the server in servers_requiring_auth is reason enough
            to offer its sign-in — a muster running from configuration rather
            than CRs has no MCPServer resource to go with it. */}
        {signInAvailable && bucket.canSignIn && (
          <ServerSignIn
            noun="connector"
            serverName={bucket.name}
            displayName={bucketLabel(bucket)}
            installation={installation}
          />
        )}
      </Flex>
    );
  }
  if (bucket.tools.length > 0) {
    return (
      <ToolRows
        tools={bucket.tools}
        prefixes={rowToolNamePrefixes(bucket)}
        ariaLabel={`Tools of ${bucketLabel(bucket)}`}
        noun="tool"
        selected={selected}
        covered={wholeServerSelected}
        onToggle={onToggle}
      />
    );
  }
  return (
    <Text variant="body-small" color="secondary">
      No tools listed right now{bucket.state ? ` (${bucket.state})` : ''}. The
      whole connector can still be selected.
    </Text>
  );
}

function ServerPanel({
  bucket,
  installation,
  signInAvailable,
  selected,
  onToggle,
}: {
  bucket: ServerBucket;
  installation: string | undefined;
  signInAvailable: boolean;
  selected: ReadonlySet<string>;
  onToggle: (selector: string) => void;
}) {
  const cardClasses = useSelectableCardStyles();
  const selector = serverSelector(bucket.name);
  const wholeServerSelected = selected.has(selector);
  return (
    <>
      {/* The whole-server row is a table of one, sharing the row design but not
          the tracks: `subgrid` ties rows to their own list's columns, so this
          table sizes its name column from its own single item and does not
          line up with the tools below it. Only the checkbox does, both being
          the leading `auto` track at the same padding. It reads as different
          because its text is -- a sentence rather than a tool name, with the
          selector itself as the meta. */}
      <ToolTable
        role="group"
        ariaLabel={`Whole connector ${bucketLabel(bucket)}`}
        items={[
          {
            key: selector,
            name: `Every tool of ${bucketLabel(bucket)}`,
            ariaLabel: `Connector ${bucketLabel(bucket)}`,
            meta: (
              <Text variant="body-x-small" color="secondary">
                <span className={cardClasses.code}>{selector}</span>
                {bucket.state ? ` · ${bucket.state}` : ''}
              </Text>
            ),
            description: bucket.isFamily
              ? 'A federated family exposes one tool surface across its management clusters.'
              : 'It also includes tools added later.',
            mode: {
              kind: 'select',
              role: 'checkbox',
              checked: wholeServerSelected,
              onToggle: () => onToggle(selector),
            },
          },
        ]}
      />
      <ServerTools
        bucket={bucket}
        installation={installation}
        signInAvailable={signInAvailable}
        wholeServerSelected={wholeServerSelected}
        selected={selected}
        onToggle={onToggle}
      />
    </>
  );
}

/** The order a group's summary counts its connectors' connections in. */
const CONNECTION_ORDER: readonly ConnectorConnection[] = [
  'not-connected',
  'partial',
  'deactivated',
];

/** What a connector's row says after its name, before what is picked. */
export function serverSummary(bucket: ServerBucket): string {
  if (bucket.needsSignIn) {
    return 'sign in to see its tools';
  }
  const connection = shownConnection(bucket);
  return connection
    ? `${connectionLabel(connection).toLowerCase()}, no tools listed`
    : countNoun(bucket.tools.length, 'tool');
}

function serverEntries(
  group: CatalogueGroup,
  props: Pick<
    ToolCatalogueProps,
    'installation' | 'signInAvailable' | 'selected' | 'onToggle'
  >,
): DisclosureEntry[] {
  return group.servers.map(bucket => {
    const whole = props.selected.has(serverSelector(bucket.name));
    const summary = serverSummary(bucket);
    return {
      key: `${group.key}/${bucket.name}`,
      trigger: `${bucketLabel(bucket)} — ${summary}${pickedSuffix(
        pickedTools(bucket.tools, props.selected),
        whole,
      )}`,
      panel: () => (
        <ServerPanel
          bucket={bucket}
          installation={props.installation}
          signInAvailable={props.signInAvailable}
          selected={props.selected}
          onToggle={props.onToggle}
        />
      ),
    };
  });
}

/** muster's own core tools: warned, collapsed, selectable one by one (D7). */
function platformAdministrationEntry(
  group: CatalogueGroup,
  selected: ReadonlySet<string>,
  onToggle: (selector: string) => void,
): DisclosureEntry {
  const tools = group.platformAdministration;
  return {
    key: `${group.key}/platform-administration`,
    trigger: `Platform tools — ${countNoun(
      tools.length,
      'tool',
    )}${pickedSuffix(pickedTools(tools, selected))}`,
    panel: () => (
      <>
        <Alert
          status="warning"
          title="These tools manage the platform itself"
          description="The Agent Platform's own tools register connectors, run and change workflows, and change configuration. Read-only tools includes only those that read; Full gateway includes all of them."
        />
        <ToolRows
          tools={tools}
          ariaLabel="Platform tools"
          noun="tool"
          selected={selected}
          onToggle={onToggle}
        />
      </>
    ),
  };
}

/**
 * The workflows, grouped by name prefix when there are enough of them to need
 * it — one collapsed group per prefix with its count — and one plain list when
 * there are not.
 */
function Workflows({
  workflows,
  query,
  selected,
  onToggle,
}: {
  workflows: ToolSummary[];
  query: string;
  selected: ReadonlySet<string>;
  onToggle: (selector: string) => void;
}) {
  const groups = groupWorkflows(workflows);
  if (!groups) {
    return (
      <ToolRows
        tools={workflows}
        ariaLabel="Workflows"
        noun="workflow"
        selected={selected}
        onToggle={onToggle}
      />
    );
  }
  return (
    <Disclosures
      nested
      query={query}
      entries={groups.map(group => ({
        key: `workflows/${group.key}`,
        trigger: `${group.label} — ${countNoun(
          group.workflows.length,
          'workflow',
        )}${pickedSuffix(pickedTools(group.workflows, selected))}`,
        panel: () => (
          <ToolRows
            tools={group.workflows}
            ariaLabel={`Workflows ${group.label}`}
            noun="workflow"
            selected={selected}
            onToggle={onToggle}
          />
        ),
      }))}
    />
  );
}

/** The trigger line of a group: what it holds, and how much of it is picked. */
export function groupSummary(
  group: CatalogueGroup,
  selected: ReadonlySet<string>,
): string {
  const parts: string[] = [];
  if (group.servers.length > 0) {
    parts.push(countNoun(group.servers.length, 'connector'));
    const tools = group.servers.reduce(
      (sum, bucket) => sum + bucket.tools.length,
      0,
    );
    const awaiting = group.servers.filter(bucket => bucket.needsSignIn).length;
    const connections = new Map<ConnectorConnection, number>();
    for (const bucket of group.servers) {
      const connection = shownConnection(bucket);
      if (connection) {
        connections.set(connection, (connections.get(connection) ?? 0) + 1);
      }
    }
    const notListing =
      awaiting + [...connections.values()].reduce((sum, n) => sum + n, 0);
    // A connector awaiting a sign-in or not connected lists no tools by
    // design: "0 tools" beside it would read as a contradiction, so the count
    // shows only while some connector could list tools.
    if (tools > 0 || notListing < group.servers.length) {
      parts.push(countNoun(tools, 'tool'));
    }
    if (awaiting > 0) {
      parts.push(`${awaiting} awaiting sign-in`);
    }
    for (const connection of CONNECTION_ORDER) {
      const count = connections.get(connection);
      if (count) {
        parts.push(`${count} ${connectionLabel(connection).toLowerCase()}`);
      }
    }
  }
  if (group.platformAdministration.length > 0) {
    parts.push(countNoun(group.platformAdministration.length, 'platform tool'));
  }
  if (group.workflows.length > 0) {
    parts.push(countNoun(group.workflows.length, 'workflow'));
  }
  const picked =
    group.servers.filter(bucket => selected.has(serverSelector(bucket.name)))
      .length +
    group.servers.reduce(
      (sum, bucket) => sum + pickedTools(bucket.tools, selected),
      0,
    ) +
    pickedTools(group.platformAdministration, selected) +
    pickedTools(group.workflows, selected);
  return `${parts.join(' · ')}${pickedSuffix(picked)}`;
}

export type ToolCatalogueProps = {
  groups: CatalogueGroup[];
  /** The active search term, for expansion re-seeding. */
  query: string;
  installation: string | undefined;
  /**
   * Whether the muster plugin's API is installed, and so whether the per-server
   * Sign in can be rendered at all (its hook reads `musterApiRef` directly).
   * Without it the registered servers are still listed from their CRs, just
   * without an affordance that could not work.
   */
  signInAvailable: boolean;
  selected: ReadonlySet<string>;
  onToggle: (selector: string) => void;
};

/**
 * The gateway's catalogue, grouped the way the platform thinks about it:
 * Infrastructure, Agent Platform (with muster's own core tools as a warned,
 * collapsed *Platform tools* entry), Registered connectors and
 * Workflows (by name prefix). Every group is collapsed until the author opens
 * it or a search matches inside it, and every list of rows shows a first page
 * before the rest, so no state of the page renders hundreds of options at
 * once. Every registered server is a row, signed in to or not; an *Auth
 * Required* server offers the muster plugin's Sign in right here, and its tools
 * become selectable once the callback lands.
 */
export function ToolCatalogue(props: ToolCatalogueProps) {
  const { groups, query, selected, onToggle } = props;
  return (
    <Disclosures
      query={query}
      ariaLabel="Tool catalogue"
      entries={groups.map(group => ({
        key: group.key,
        trigger: `${group.title} — ${groupSummary(group, selected)}`,
        panel: () => (
          <>
            {group.servers.length > 0 && (
              <Disclosures
                nested
                query={query}
                entries={serverEntries(group, props)}
              />
            )}
            {group.platformAdministration.length > 0 && (
              <Disclosures
                nested
                query={query}
                entries={[
                  platformAdministrationEntry(group, selected, onToggle),
                ]}
              />
            )}
            {group.workflows.length > 0 && (
              <Workflows
                workflows={group.workflows}
                query={query}
                selected={selected}
                onToggle={onToggle}
              />
            )}
          </>
        ),
      }))}
    />
  );
}
