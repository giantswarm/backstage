import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Button, Flex, SearchField, Text } from '@backstage/ui';
import {
  ToolTable,
  toolTableItem,
  ConnectingServersNotice,
  type ToolSummary,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  CatalogNoMatch,
  isSearchableList,
  LoadingIndicator,
} from '@giantswarm/backstage-plugin-ui-react';

import type { ToolsetResolution } from '../../hooks/useToolsetResolution';
import { PortalSessionEndedAlert } from '../PortalSessionEndedAlert';
import { filterCatalogue } from '../../lib/filterCatalogue';
import {
  bucketLabel,
  buildCatalogue,
  CatalogueGroup,
  catalogueInventory,
  countNoun,
  groupWorkflows,
  hasEntries,
  ServerInfo,
  rowToolNamePrefixes,
  shownToolNames,
} from '../../lib/toolset';
import { Disclosures, type DisclosureEntry } from '../Disclosures';
import { ShowMore } from '../ShowMore';

/**
 * Up to this many resolved tools the list opens itself: collapsing a handful
 * of rows would hide what already fits on the screen. Above it every section
 * starts shut. The search does not follow this bound: it is there from
 * `SEARCH_MIN` tools on (`isSearchableList`), open sections or not.
 */
export const AUTO_EXPAND_MAX = 20;

/** The rows of one section — a page at a time, the rest on request. */
function ToolRows({
  tools,
  prefixes,
  toolHref,
  trailingOf,
  noun = 'tool',
}: {
  tools: ToolSummary[];
  /**
   * The connector's tool-name prefixes: its rows name a tool without one,
   * the full name in their tooltip.
   */
  prefixes?: readonly string[];
  toolHref?: (name: string) => string | undefined;
  trailingOf?: (tool: ToolSummary) => ReactNode;
  noun?: 'tool' | 'workflow';
}) {
  const shown = shownToolNames(tools, prefixes);
  return (
    <ShowMore items={tools} noun={noun}>
      {visible => (
        <ToolTable
          ariaLabel={noun === 'workflow' ? 'Workflows' : 'Tools'}
          items={visible.map(tool => {
            // A tool only links where the muster plugin's routes are bound; in
            // a portal without them the name is shown, not linked.
            const href = toolHref?.(tool.name);
            const name = shown.get(tool.name) ?? tool.name;
            return toolTableItem(tool, {
              name,
              ...(name !== tool.name && { nameTooltip: tool.name }),
              mode: href ? { kind: 'link', href } : { kind: 'static' },
              ...(trailingOf && { trailing: trailingOf(tool) }),
            });
          })}
        />
      )}
    </ShowMore>
  );
}

/**
 * The resolved workflows, grouped by name prefix like the catalogue when there
 * are enough to need it, so a preset that resolves to hundreds of workflows
 * reads as a handful of collapsed sections rather than one wall of rows.
 */
function Workflows({
  workflows,
  query,
  defaultExpanded,
  toolHref,
  trailingOf,
}: {
  workflows: ToolSummary[];
  query: string;
  defaultExpanded: boolean;
  toolHref?: (name: string) => string | undefined;
  trailingOf?: (tool: ToolSummary) => ReactNode;
}) {
  const groups = groupWorkflows(workflows);
  if (!groups) {
    return (
      <ToolRows
        tools={workflows}
        toolHref={toolHref}
        trailingOf={trailingOf}
        noun="workflow"
      />
    );
  }
  return (
    <Disclosures
      nested
      query={query}
      defaultExpanded={defaultExpanded}
      entries={groups.map(group => ({
        key: `workflows/${group.key}`,
        trigger: `${group.label} — ${countNoun(
          group.workflows.length,
          'workflow',
        )}`,
        panel: () => (
          <ToolRows
            tools={group.workflows}
            toolHref={toolHref}
            trailingOf={trailingOf}
            noun="workflow"
          />
        ),
      }))}
    />
  );
}

/**
 * The trigger line of a group: what it resolved to, in counts that say what
 * they count — "3 connectors with 24 tools · 16 platform tools".
 */
function groupSummary(group: CatalogueGroup): string {
  const parts: string[] = [];
  if (group.servers.length > 0) {
    parts.push(
      `${countNoun(group.servers.length, 'connector')} with ${countNoun(
        group.servers.reduce((sum, bucket) => sum + bucket.tools.length, 0),
        'tool',
      )}`,
    );
  }
  if (group.platformAdministration.length > 0) {
    parts.push(countNoun(group.platformAdministration.length, 'platform tool'));
  }
  if (group.workflows.length > 0) {
    parts.push(countNoun(group.workflows.length, 'workflow'));
  }
  return parts.join(' · ');
}

function groupEntries(
  groups: CatalogueGroup[],
  query: string,
  defaultExpanded: boolean,
  toolHref?: (name: string) => string | undefined,
  trailingOf?: (tool: ToolSummary) => ReactNode,
): DisclosureEntry[] {
  return groups.map(group => ({
    key: group.key,
    trigger: `${group.title} — ${groupSummary(group)}`,
    panel: () => (
      <>
        {group.servers.length > 0 && (
          <Disclosures
            nested
            query={query}
            defaultExpanded={defaultExpanded}
            entries={group.servers.map(bucket => ({
              key: `${group.key}/${bucket.name}`,
              trigger: `${bucketLabel(bucket)} — ${countNoun(
                bucket.tools.length,
                'tool',
              )}`,
              panel: () => (
                <ToolRows
                  tools={bucket.tools}
                  prefixes={rowToolNamePrefixes(bucket)}
                  toolHref={toolHref}
                  trailingOf={trailingOf}
                />
              ),
            }))}
          />
        )}
        {group.platformAdministration.length > 0 && (
          <Disclosures
            nested
            query={query}
            defaultExpanded={defaultExpanded}
            entries={[
              {
                key: `${group.key}/platform-administration`,
                trigger: `Platform tools — ${countNoun(
                  group.platformAdministration.length,
                  'tool',
                )}`,
                panel: () => (
                  <>
                    <Alert
                      status="info"
                      title="Platform tools"
                      description="These are the Agent Platform's own tools. They act on its connectors, workflows and configuration."
                    />
                    <ToolRows
                      tools={group.platformAdministration}
                      toolHref={toolHref}
                      trailingOf={trailingOf}
                    />
                  </>
                ),
              },
            ]}
          />
        )}
        {group.workflows.length > 0 && (
          <Workflows
            workflows={group.workflows}
            query={query}
            defaultExpanded={defaultExpanded}
            toolHref={toolHref}
            trailingOf={trailingOf}
          />
        )}
      </>
    ),
  }));
}

export type ToolsetResolutionListProps = {
  resolution: ToolsetResolution;
  /** The installation's MCPServer CRs, for the grouping. */
  servers: ServerInfo[];
  /** Where a tool name links — its page beneath its MCP server, when the muster plugin routes are bound. */
  toolHref?: (name: string) => string | undefined;
  /** What to say when the toolset resolves to nothing at all. */
  emptyText?: string;
  /**
   * A cell at each row's end: the agent's approval of the tool (its options on
   * the Tools step, its badge on the agent's page).
   */
  trailingOf?: (tool: ToolSummary) => ReactNode;
};

/**
 * The tools a toolset resolves to for the caller, grouped the way the platform
 * groups its servers (Infrastructure / Agent Platform / Registered connectors /
 * Workflows), with muster's core tools set apart as *Platform administration*.
 *
 * A preset resolves to hundreds of tools on a real installation, so the list
 * opens as its counts: every section collapsed behind a one-line inventory,
 * the same disclosure structure the Tools step's catalogue uses, and a search
 * that opens the sections its matches are in. A resolution small enough to fit
 * on the screen ({@link AUTO_EXPAND_MAX}) opens every section. The search and
 * inventory line follow the list rule instead: from `SEARCH_MIN` tools on
 * (`isSearchableList`), so a resolution of a few tools has them above sections
 * that are already open, and kept while a query is typed.
 *
 * Renders the resolution's other outcomes — an unknown preset, an aggregator
 * that predates toolsets, a failed read — as the messages they deserve rather
 * than as an empty list, which would read as "no tools".
 */
export function ToolsetResolutionList({
  resolution,
  servers,
  toolHref,
  emptyText = 'This toolset resolves to no tools for you right now.',
  trailingOf,
}: ToolsetResolutionListProps) {
  const [query, setQuery] = useState('');
  const trimmed = query.trim();

  // Only a resolution has tools; the other outcomes render as their own
  // message below. Memoised so the grouping is not redone on every keystroke.
  const tools = useMemo(
    () => (resolution.status === 'resolved' ? resolution.tools : []),
    [resolution.status, resolution.tools],
  );

  // Short enough to read at a glance: nothing collapsed.
  const isShort = tools.length <= AUTO_EXPAND_MAX;
  // The search, from SEARCH_MIN tools on (`isSearchableList`), and kept while
  // a query is typed, so a selection that shrinks the resolution leaves the
  // query that narrows it visible and clearable.
  const hidesSearch = !isSearchableList(tools.length, trimmed !== '');
  const activeQuery = trimmed;

  const groups: CatalogueGroup[] = useMemo(
    () =>
      buildCatalogue(tools, servers, [])
        .map(group => ({
          ...group,
          // A resolution lists what matched; a server with nothing matched is
          // not a row here (the sign-in affordance lives with the selectors).
          servers: group.servers.filter(bucket => bucket.tools.length > 0),
        }))
        // Dropping those servers can empty a group that `buildCatalogue` kept,
        // and an empty group is a disclosure with no summary over no panel.
        .filter(hasEntries),
    [tools, servers],
  );
  const visibleGroups = useMemo(
    () => filterCatalogue(groups, activeQuery),
    [groups, activeQuery],
  );
  const inventory = useMemo(() => catalogueInventory(groups), [groups]);
  const matches = useMemo(
    () => catalogueInventory(visibleGroups),
    [visibleGroups],
  );

  switch (resolution.status) {
    case 'idle':
      return null;
    case 'loading':
      // The label says what is being waited on, the bar that it is still being
      // waited on: `filter_tools` against a large catalogue takes a few
      // seconds, and a static line gives no sign of progress. Both are held
      // back briefly, so a resolution served from cache — or one selector
      // toggled in the Tools step — does not flash an indicator.
      return <LoadingIndicator label="Resolving the toolset…" />;
    case 'unavailable':
      return (
        <Alert
          status="info"
          title="Resolution not available in this portal"
          description="The muster plugin is not installed here, so what this toolset resolves to cannot be shown. The declaration itself is unaffected."
        />
      );
    case 'unsupported':
      return (
        <Alert
          status="warning"
          title="This environment's muster does not evaluate toolsets yet"
          description="It answered with its whole catalogue instead of a resolution, so the resolved list cannot be shown. An agent carries the toolset it declares, but this muster ignores it until it is upgraded — until then the agent sees everything the gateway exposes to whoever invokes it."
        />
      );
    case 'unknown-preset':
      return (
        <Alert
          status="danger"
          title="The toolset names a preset this environment does not define"
          description={resolution.error}
        />
      );
    case 'error':
      if (resolution.sessionEnded) {
        return <PortalSessionEndedAlert />;
      }
      return (
        <Alert
          status="warning"
          title="Could not resolve the toolset"
          description={resolution.error}
        />
      );
    default:
      break;
  }

  const inventoryLine =
    activeQuery === ''
      ? [
          countNoun(inventory.servers, 'connector'),
          countNoun(inventory.tools + inventory.platformAdministration, 'tool'),
          countNoun(inventory.workflows, 'workflow'),
        ].join(' · ')
      : `${countNoun(
          matches.tools + matches.platformAdministration,
          'tool',
        )} and ${countNoun(matches.workflows, 'workflow')} match`;

  return (
    <Flex direction="column" gap="3">
      <ConnectingServersNotice names={resolution.connecting ?? []} />
      {resolution.unmatched.length > 0 && (
        <Alert
          status="warning"
          title="Some selectors match nothing for you"
          description={`${resolution.unmatched.join(
            ', ',
          )} — a renamed or removed tool, a workflow that is not available, or a connector you have not signed in to. They select nothing until that changes.`}
        />
      )}
      {resolution.truncated && (
        <Alert
          status="info"
          title="Resolved list cut short"
          description="The toolset resolves to more tools than fit in one page; only the first are listed."
        />
      )}
      {tools.length === 0 ? (
        !resolution.connecting?.length && (
          <Text color="secondary">{emptyText}</Text>
        )
      ) : (
        <>
          {!hidesSearch && (
            <Flex align="center" gap="2" style={{ flexWrap: 'wrap' }}>
              <Flex grow basis="240px" direction="column">
                <SearchField
                  aria-label="Search the resolved tools"
                  placeholder="Search the resolved tools…"
                  value={query}
                  onChange={setQuery}
                />
              </Flex>
              {activeQuery !== '' && (
                <Button
                  variant="tertiary"
                  size="small"
                  onPress={() => setQuery('')}
                >
                  Clear the search
                </Button>
              )}
              <Text variant="body-small" color="secondary">
                {inventoryLine}
              </Text>
            </Flex>
          )}
          {visibleGroups.length === 0 ? (
            <CatalogNoMatch plural="tools" search={activeQuery} />
          ) : (
            <Disclosures
              query={activeQuery}
              ariaLabel="Resolved toolset"
              defaultExpanded={isShort}
              entries={groupEntries(
                visibleGroups,
                activeQuery,
                isShort,
                toolHref,
                trailingOf,
              )}
            />
          )}
        </>
      )}
    </Flex>
  );
}
