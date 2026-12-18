/**
 * The toolset an agent declares: the selector grammar, the presets, how a
 * declared toolset is read back off an agent's carrier `RemoteMCPServer`,
 * and how muster's
 * resolution of one is grouped for display.
 *
 * A toolset is composition, not authorization: it bounds which of the
 * gateway's tools the agent's meta-tools can see and call, within whatever the
 * invoking person may reach. Nothing here says "restricted", "enforced" or
 * "permission", because none of that is what a toolset does.
 *
 * Pure functions over plain data, so the wizard step, the review page, the
 * detail card and the composer agree by construction and every rule is
 * testable without a DOM.
 */

import type {
  Agent,
  AgentMcpBinding,
  RemoteMCPServer,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  CONNECTOR_REACH_LABELS,
  connectorDisplayNames,
  isOrganizationServerKey,
  mcpServerStateSeverity,
  TOOL_GROUPS,
  type MCPServerState,
  type FilterToolsResponse,
  type ToolGroupKey,
  type ToolSummary,
  type ToolsetPreset,
} from '@giantswarm/backstage-plugin-muster-react';
import { countNoun, INITIAL_ROWS } from '@giantswarm/backstage-plugin-ui-react';
import { namespaceOfServerKey, type PublicOwner } from './publicNamespaces';
import { isPlatformNamespace } from './tenants';

/** The request header the Generic chart renders a toolset into. */
export const TOOLSET_HEADER = 'X-Muster-Toolset';

/**
 * Name of the muster gateway `RemoteMCPServer`: what the Generic chart's
 * per-agent carrier is a copy of, and the name a hand-written template binds
 * a shared gateway server by. Matched on the name alone, not the namespace —
 * bindings are same-namespace on API v2, and installations may place the
 * gateway wherever they like.
 */
export const MUSTER_MCP_SERVER_NAME = 'muster';

export const SELECTOR_KINDS = ['preset', 'server', 'workflow', 'tool'] as const;
export type SelectorKind = (typeof SELECTOR_KINDS)[number];

/** `<kind>:<exact name>`; a name never contains whitespace or a comma. */
export const SELECTOR_PATTERN = /^(preset|server|workflow|tool):[^\s,]+$/;

export const PRESET_READ_ONLY = 'preset:read-only';
export const PRESET_NONE = 'preset:none';
export const PRESET_FULL = 'preset:full';

/**
 * The presets built into muster — offered even when muster cannot be asked
 * (the muster plugin is not installed, or the aggregator predates toolsets).
 */
export const BUILT_IN_PRESETS: ToolsetPreset[] = [
  {
    name: 'read-only',
    description:
      "Includes every tool whose connector marks it read-only and every workflow whose steps only use such tools. It is evaluated live, so it follows the connectors' own annotations.",
    built_in: true,
  },
  {
    name: 'none',
    description:
      'No tools at all. The agent gets no gateway entry and chats from its prompt and skills alone.',
    built_in: true,
  },
  {
    name: 'full',
    description:
      "Includes everything the gateway exposes to whoever invokes the agent, platform tools included. This makes today's unbounded behaviour explicit.",
    built_in: true,
  },
];

/** A parsed selector. */
export type Selector = { kind: SelectorKind; name: string };

export function parseSelector(raw: string): Selector | undefined {
  const match = SELECTOR_PATTERN.exec(raw);
  if (!match) {
    return undefined;
  }
  return {
    kind: match[1] as SelectorKind,
    name: raw.slice(match[1].length + 1),
  };
}

export function formatSelector(selector: Selector): string {
  return `${selector.kind}:${selector.name}`;
}

/**
 * Why a selector is not acceptable inline, in the words muster would use — or
 * `undefined` when it is fine. Mirrors the grammar the chart schema and
 * agent-manager enforce, so the wizard refuses what they would refuse.
 */
export function selectorProblem(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return 'Enter a selector, e.g. server:pro.';
  }
  if (trimmed.startsWith('toolset:')) {
    return `"${trimmed}" is reserved for shared toolsets, which do not exist yet.`;
  }
  if (trimmed.startsWith('label:')) {
    return `"${trimmed}" selects by label, which is allowed inside presets only. Ask a platform admin for a preset.`;
  }
  if (!SELECTOR_PATTERN.test(trimmed)) {
    return `"${trimmed}" is not a selector. Use preset:<name>, server:<name>, workflow:<name> or tool:<name> with the exact name.`;
  }
  return undefined;
}

/**
 * Selector grammar and advertised count problems for immediate feedback.
 * An empty list is not reported here:
 * the step reads "nothing chosen yet" as its own state. `describeCap` words
 * the cap problem where the catalogue can say what to reduce.
 */
export function toolsetProblems(
  selectors: string[],
  describeCap?: (selectors: string[]) => string,
  maxSelectors?: number,
): string[] {
  const problems = selectors
    .map(selectorProblem)
    .filter((problem): problem is string => problem !== undefined);
  if (maxSelectors !== undefined && selectors.length > maxSelectors) {
    problems.push(
      describeCap?.(selectors) ??
        `This toolset needs ${selectors.length} selectors but may list at most ${maxSelectors}, so choose fewer connectors or tools.`,
    );
  }
  return problems;
}

/** Splits a rendered header back into its selectors (`a, b ,c` → `[a, b, c]`). */
export function parseToolsetHeader(value: string): string[] {
  return value
    .split(',')
    .map(part => part.trim())
    .filter(part => part !== '');
}

export function presetSelector(name: string): string {
  return `preset:${name}`;
}

/** The preset name of a `preset:` selector, else `undefined`. */
export function presetNameOf(selector: string): string | undefined {
  const parsed = parseSelector(selector);
  return parsed?.kind === 'preset' ? parsed.name : undefined;
}

const PRESET_LABELS: ReadonlyMap<string, string> = new Map([
  ['read-only', 'Read-only tools'],
  ['none', 'No tools'],
  ['full', 'Full gateway'],
  ['infrastructure', 'Infrastructure'],
  ['agent-platform', 'Agent Platform'],
]);

/**
 * The label a preset card or row shows: the preset's own label, else its name
 * — the selector beside it says it is a preset.
 */
export function presetLabel(name: string): string {
  return PRESET_LABELS.get(name) ?? name;
}

/**
 * The label of a `preset:` selector naming a preset that has one, else
 * `undefined`. An installation's own preset has no label: muster reports no
 * display name, and its bare name would hide that it is a preset.
 */
export function labelOfPresetSelector(selector: string): string | undefined {
  const preset = presetNameOf(selector);
  return preset === undefined ? undefined : PRESET_LABELS.get(preset);
}

/**
 * The text a selector is shown by where it stands alone: a labelled preset by
 * its label, any other selector as written.
 */
export function selectorLabel(selector: string): string {
  return labelOfPresetSelector(selector) ?? selector;
}

// Presets lead with the safe choices and end with the powerful one: the
// constrained agent is one click, the unbounded one takes deliberate effort
// past everything else. Installation-defined presets sit between the shipped
// ones and `full`, alphabetically.
const PRESET_RANK: Record<string, number> = {
  'read-only': 0,
  none: 1,
  infrastructure: 2,
  'agent-platform': 3,
};
const FULL_RANK = Number.MAX_SAFE_INTEGER;

export function orderPresets(presets: ToolsetPreset[]): ToolsetPreset[] {
  const rank = (preset: ToolsetPreset) =>
    preset.name === 'full' ? FULL_RANK : (PRESET_RANK[preset.name] ?? 100);
  return [...presets].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
}

/**
 * Merges what muster reports with the built-ins, so the three shipped presets
 * are always known even if an aggregator's list omits one, and muster's own
 * description wins when it has one.
 */
export function withBuiltInPresets(reported: ToolsetPreset[]): ToolsetPreset[] {
  const byName = new Map<string, ToolsetPreset>();
  for (const preset of BUILT_IN_PRESETS) {
    byName.set(preset.name, preset);
  }
  for (const preset of reported) {
    const known = byName.get(preset.name);
    byName.set(preset.name, {
      ...known,
      ...preset,
      description: preset.description || known?.description,
    });
  }
  return orderPresets([...byName.values()]);
}

/**
 * The presets the Tools step offers as cards: muster's list without `none`. On
 * the step, no tools is what the empty selection means — there is nothing to
 * pick for it, and a card for it among the presets read as one more thing to
 * add. `preset:none` stays what the wizard declares for the empty selection
 * ({@link declaredToolset}); it is just not a card.
 */
export function offeredPresets(presets: ToolsetPreset[]): ToolsetPreset[] {
  return presets.filter(preset => preset.name !== 'none');
}

/**
 * `full` stands alone: adding anything to "everything" changes nothing, so
 * choosing it replaces the selection and choosing anything else drops it.
 */
export const EXCLUSIVE_PRESETS: ReadonlySet<string> = new Set([PRESET_FULL]);

/**
 * Toggles one selector in the step's selection. `preset:none` is not a
 * selection on the step but the empty one ({@link declaredToolset}), so toggling
 * it clears the selection, and it never survives inside one.
 */
export function toggleSelector(current: string[], selector: string): string[] {
  if (selector === PRESET_NONE) {
    return [];
  }
  if (current.includes(selector)) {
    return current.filter(entry => entry !== selector);
  }
  if (EXCLUSIVE_PRESETS.has(selector)) {
    return [selector];
  }
  return [
    ...current.filter(
      entry => entry !== PRESET_NONE && !EXCLUSIVE_PRESETS.has(entry),
    ),
    selector,
  ];
}

/**
 * A selector list as the step holds it: without `preset:none`, because on the
 * step no tools is the empty selection. What a copied toolset passes through.
 */
export function normalizeSelection(selectors: string[]): string[] {
  return selectors.filter(selector => selector !== PRESET_NONE);
}

/**
 * Whether a namespace of an installation is an organization's public
 * namespace, as agent-manager names the namespace's organization: `undefined`
 * while that is not known yet.
 */
export type PublicNamespaceCheck = (namespace: string) => boolean | undefined;

/**
 * The namespace in the name muster gives a tool of a server outside its own
 * namespace, `x_<namespace>_<segment>_…` (a namespace has no `_`); for one of
 * muster's own servers, the first segment of its prefix.
 */
function namespaceOfToolName(name: string): string | undefined {
  const end = name.indexOf('_', 2);
  return name.startsWith('x_') && end > 2 ? name.slice(2, end) : undefined;
}

/**
 * The selection an agent keeps when its namespace changes from `leaving` to
 * `tenant`: without the servers of another namespace than `tenant`
 * (`server:<namespace>/<name>`), which its agents alone are offered, nor the
 * tools picked one by one from the servers of the organization it leaves
 * (`tool:x_<leaving>_…`; muster refuses a shared server whose exposed names
 * start like that), except the platform's namespace (`platform`, as the
 * installation's `get_info` names it), whose name a shared server's tools may
 * start with. While the platform's namespace is unknown no tool goes by its
 * name: the namespace left may be the platform's. `tenant` `null` is no
 * namespace of this installation, for an agent moved to another one: every
 * organization's servers go. The selection as it is while no namespace is
 * chosen (`undefined`), when every server is offered.
 *
 * A public namespace's connectors (`isPublicNamespace`) are offered in every
 * namespace, so they stay while the installation does, the tools picked one
 * by one from them too, also from the public namespace left; while it is not
 * known whether a namespace is public, its servers stay. On another
 * installation they go: the tools of every namespace known to be public, by
 * the namespace in their name, as well as the servers.
 */
export function selectionForTenant(
  selectors: string[],
  leaving: string | undefined,
  tenant: string | null | undefined,
  platform: string | undefined,
  isPublicNamespace: PublicNamespaceCheck = () => false,
): string[] {
  if (tenant === undefined || leaving === tenant) {
    return selectors;
  }
  const leftTools =
    leaving &&
    platform &&
    !isPlatformNamespace(leaving, platform) &&
    (tenant === null || isPublicNamespace(leaving) !== true)
      ? `x_${leaving}_`
      : undefined;
  const kept = selectors.filter(selector => {
    const parsed = parseSelector(selector);
    if (parsed?.kind === 'server') {
      const namespace = namespaceOfServerKey(parsed.name);
      return (
        !isOrganizationServerKey(parsed.name) ||
        (tenant !== null &&
          (parsed.name.startsWith(`${tenant}/`) ||
            (namespace !== undefined &&
              isPublicNamespace(namespace) !== false)))
      );
    }
    if (parsed?.kind !== 'tool') {
      return true;
    }
    if (leftTools && parsed.name.startsWith(leftTools)) {
      return false;
    }
    const namespace = namespaceOfToolName(parsed.name);
    return !(
      tenant === null &&
      namespace !== undefined &&
      isPublicNamespace(namespace) === true
    );
  });
  return kept.length === selectors.length ? selectors : kept;
}

/**
 * The namespaces known to be public of the tools a selection picks one by
 * one (`tool:x_<namespace>_…`): `known`, and each one `isPublicNamespace`
 * answers `true` for. Nothing leaves `known`: what was known when a tool was
 * picked holds on its installation also while the directory cannot say it.
 */
export function publicToolNamespaces(
  selectors: string[],
  known: string[] | undefined,
  isPublicNamespace: PublicNamespaceCheck,
): string[] | undefined {
  const added = new Set<string>();
  for (const selector of selectors) {
    const parsed = parseSelector(selector);
    const namespace =
      parsed?.kind === 'tool' ? namespaceOfToolName(parsed.name) : undefined;
    if (
      namespace !== undefined &&
      !known?.includes(namespace) &&
      isPublicNamespace(namespace) === true
    ) {
      added.add(namespace);
    }
  }
  return added.size === 0 ? known : [...(known ?? []), ...added];
}

/**
 * The toolset the wizard declares for a selection. The empty selection is *no
 * tools*, declared as `preset:none`: an empty `toolset` list is a render error
 * in the chart and an absent value is the unscoped default, so "nothing chosen"
 * has to reach the release as the one selector that means nothing. Anything
 * else is declared as selected.
 */
export function declaredToolset(selection: string[]): string[] {
  return selection.length === 0 ? [PRESET_NONE] : selection;
}

/** What a toolset amounts to, for the loud labels. */
export type ToolsetShape = 'none' | 'full' | 'composed';

export function toolsetShape(selectors: string[]): ToolsetShape {
  if (selectors.length === 1 && selectors[0] === PRESET_NONE) {
    return 'none';
  }
  if (selectors.includes(PRESET_FULL)) {
    return 'full';
  }
  return 'composed';
}

/**
 * The toolset an agent declares, read off the `RemoteMCPServer` its gateway
 * binding names.
 *
 * - `declared`: the carrier carries the `X-Muster-Toolset` header the chart
 *   rendered from the `toolset` value.
 * - `implicit-full`: the agent binds the gateway but the carrier has no header
 *   — a hand-written template, or a release without the value. It reaches
 *   everything the gateway exposes to its invoker, and the page says so.
 * - `no-gateway`: no binding reaches the gateway, which is what `preset:none`
 *   renders to. The agent has no tools.
 * - `unresolved`: the agent binds the gateway, but the carrier named by the
 *   binding could not be read (not loaded yet, not readable, or missing), so
 *   nothing can be said about the toolset. Distinct from `implicit-full`: an
 *   unreadable carrier is not evidence of full access.
 */
export type DeclaredToolset =
  | { state: 'declared'; selectors: string[]; carrier: string }
  | { state: 'implicit-full'; carrier: string }
  | { state: 'no-gateway' }
  | {
      state: 'unresolved';
      carrier: string;
      /** The carrier exists; its header is sourced (valueFrom) and unread. */
      sourced?: true;
    };

/**
 * What the toolset read needs from a `RemoteMCPServer`. Structural so the read
 * is testable with bare objects and the roster can pass its cluster-wide list.
 */
export type ToolsetCarrier = Pick<
  RemoteMCPServer,
  'getName' | 'getNamespace' | 'getHeaderValue'
> &
  Partial<Pick<RemoteMCPServer, 'getHeader'>>;

/**
 * Whether an MCP binding reaches the muster gateway: the Generic chart renders
 * the gateway into a `RemoteMCPServer` **named after the agent** in its own
 * namespace (the per-agent toolset carrier), and a hand-written template may
 * still bind a shared gateway server by the conventional name. A name match,
 * like the detail page's link to muster's MCP servers: any other server is some other
 * MCP server, whatever its URL.
 */
export function isGatewayBinding(
  agent: Pick<Agent, 'getName'>,
  binding: AgentMcpBinding,
  gatewayName: string,
): boolean {
  const name = binding.server.name;
  return name === agent.getName() || name === gatewayName;
}

/** The agent's bindings that reach the gateway, in declaration order. */
export function gatewayBindings(
  agent: Pick<Agent, 'getName' | 'getMcpBindings'>,
  gatewayName: string,
): AgentMcpBinding[] {
  return agent
    .getMcpBindings()
    .filter(binding => isGatewayBinding(agent, binding, gatewayName));
}

/**
 * Whether the agent binds the gateway at all: what `toolsetOfAgent` reads as
 * anything but `no-gateway`. Known from the agent alone, before its carrier is
 * read.
 */
export function bindsGateway(
  agent: Pick<Agent, 'getName' | 'getMcpBindings'>,
  gatewayName: string = MUSTER_MCP_SERVER_NAME,
): boolean {
  return gatewayBindings(agent, gatewayName).length > 0;
}

/**
 * The toolset an agent declares: its gateway bindings, joined with the
 * `RemoteMCPServer`s of its namespace to read the `X-Muster-Toolset` header
 * off the carrier each binding names. `carriers` undefined means the servers
 * have not been read yet — every gateway binding is then `unresolved`, never
 * mistaken for implicit full access.
 */
export function toolsetOfAgent(
  agent: Pick<Agent, 'getName' | 'getNamespace' | 'getMcpBindings'>,
  gatewayName: string,
  carriers: readonly ToolsetCarrier[] | undefined,
): DeclaredToolset {
  const bindings = gatewayBindings(agent, gatewayName);
  if (bindings.length === 0) {
    return { state: 'no-gateway' };
  }
  const namespace = agent.getNamespace();
  let unresolved: string | undefined;
  let sourced: string | undefined;
  for (const binding of bindings) {
    const carrierName = binding.server.name;
    const carrier = carriers?.find(
      server =>
        server.getName() === carrierName && server.getNamespace() === namespace,
    );
    if (!carrier) {
      unresolved ??= carrierName;
      continue;
    }
    const header = carrier.getHeaderValue(TOOLSET_HEADER);
    if (header === undefined && carrier.getHeader?.(TOOLSET_HEADER)) {
      // Sourced from a ConfigMap or Secret (valueFrom): present, so not the
      // implicit full toolset, but its selectors are not readable here.
      sourced ??= carrierName;
      continue;
    }
    if (header !== undefined) {
      return {
        state: 'declared',
        selectors: parseToolsetHeader(header),
        carrier: carrierName,
      };
    }
  }
  if (sourced !== undefined) {
    return { state: 'unresolved', carrier: sourced, sourced: true };
  }
  return unresolved !== undefined
    ? { state: 'unresolved', carrier: unresolved }
    : { state: 'implicit-full', carrier: bindings[0].server.name };
}

/**
 * Whether a declared toolset gives the agent tools, which is when its page
 * has a Tools tab: it binds the gateway and does not declare `preset:none`.
 * An `unresolved` toolset counts: while its carrier is read, the tab stays
 * rather than flicker, and an unreadable or missing carrier is explained on
 * the tab.
 */
export function toolsetHasTools(toolset: DeclaredToolset): boolean {
  switch (toolset.state) {
    case 'no-gateway':
      return false;
    case 'declared':
      return toolsetShape(toolset.selectors) !== 'none';
    default:
      return true;
  }
}

/**
 * The declared toolset in a few words, for a table cell: the summary is the
 * cell's text, the detail its second line, and `inactive` marks an agent with
 * no tools at all, which the cell shows as an absence rather than a value. The
 * card on the detail page does the resolving; this only says what the carrier
 * declares.
 */
export function describeToolset(toolset: DeclaredToolset | undefined): {
  summary: string;
  detail?: string;
  inactive?: boolean;
} {
  if (!toolset || toolset.state === 'unresolved') {
    return {
      summary: '—',
      detail: toolset ? `${toolset.carrier} not readable` : 'carrier not read',
    };
  }
  switch (toolset.state) {
    case 'no-gateway':
      return { summary: 'No tools', inactive: true };
    case 'implicit-full':
      return { summary: 'Full gateway access', detail: 'no toolset declared' };
    default: {
      const { selectors } = toolset;
      const shape = toolsetShape(selectors);
      if (shape === 'none') {
        return { summary: 'No tools', detail: PRESET_NONE, inactive: true };
      }
      if (shape === 'full') {
        return { summary: 'Full gateway access', detail: PRESET_FULL };
      }
      // A lone labelled preset keeps its selector in view, as `none` and
      // `full` do.
      return {
        summary: selectors.map(selectorLabel).join(', '),
        detail:
          selectors.length === 1 &&
          labelOfPresetSelector(selectors[0]) !== undefined
            ? selectors[0]
            : countNoun(selectors.length, 'selector'),
      };
    }
  }
}

/**
 * What the grouping needs to know about one MCPServer CR. An adapter over the
 * muster plugin's `MCPServer`, kept structural so the grouping is testable
 * without building CRs.
 */
export interface ServerInfo {
  /**
   * muster's key for the server — the CR name, `<namespace>/<name>` for a
   * server outside muster's namespace (an organization's): what
   * `server:<name>` selects for a single server.
   */
  name: string;
  /**
   * The family name, for a federated family whose members share one tool
   * surface. `server:<family>` selects the family; muster reports the family
   * as the tool's `server`.
   */
  family?: string;
  group: ToolGroupKey;
  /** The `x_<segment>` prefix muster gives this server's tools. */
  toolNamePrefix: string;
  /** The CR's `.status.state`, e.g. `Auth Required`. */
  state?: string;
  /** Whether the CR is deactivated (`spec.suspended`). */
  suspended?: boolean;
  /** Whether the server declares per-user OAuth (`spec.auth.type: oauth`). */
  oauth: boolean;
  /**
   * Whether a session signs in to it through muster's `core_auth_login`: per
   * session, or once per person with a `subject` grant. Not for a server muster
   * connects with the caller's own token (`forwardToken`, `tokenExchange`),
   * which refuses that tool, nor for a server signing as muster (sigv4).
   */
  signInTool?: boolean;
  /** The CR's `ui.giantswarm.io/display-name`, when one is set. */
  displayName?: string;
  /** The CR's `ui.giantswarm.io/tags`; none when absent. */
  tags?: string[];
  /** The CR's `.status.icon`, for its logo (`ConnectorLogo`). */
  icon?: string;
}

/** The name a server surface goes by: the family for a family member, else the CR name. */
export function surfaceName(server: ServerInfo): string {
  return server.family ?? server.name;
}

/**
 * What people call each server surface, keyed by its surface name: the
 * muster plugin's one rule (`connectorDisplayNames`) — the display name its
 * CRs agree on, unless another connector would read the same, else the
 * surface name itself, which `server:` selectors, tool prefixes and URLs keep
 * using. Built once per server list; look names up in it.
 */
export function connectorLabels(
  servers: readonly ServerInfo[],
): ReadonlyMap<string, string> {
  return connectorDisplayNames(servers);
}

/**
 * The server surface a tool belongs to, by muster's `server` field when the
 * aggregator reports one, else by the longest matching `x_<segment>` prefix
 * (the way muster's server pages attribute tools on older aggregators).
 */
export function serverOfTool(
  tool: Pick<ToolSummary, 'name' | 'server'>,
  servers: ServerInfo[],
): string | undefined {
  if (tool.server) {
    return tool.server;
  }
  let best: ServerInfo | undefined;
  for (const server of servers) {
    const prefix = server.toolNamePrefix;
    if (tool.name === prefix || tool.name.startsWith(`${prefix}_`)) {
      if (!best || prefix.length > best.toolNamePrefix.length) {
        best = server;
      }
    }
  }
  return best ? surfaceName(best) : undefined;
}

/**
 * The connector an `x_*` tool name belongs to, by its longest matching
 * prefix, with the tool's own part: `x_agentlab-mcp-kubernetes_get_pods` →
 * `{ connector: 'kubernetes', tool: 'get_pods' }` for a server of the
 * kubernetes family. The connector is named as Customize names it (the family
 * for a family member, by its display name where it has one), with the
 * matched server's `.status.icon` where it has one. `undefined` for a name no
 * server's prefix matches.
 */
export function connectorOfTool(
  name: string,
  servers: ServerInfo[],
  labels: ReadonlyMap<string, string> = connectorLabels(servers),
): { connector: string; tool: string; icon?: string } | undefined {
  const best = longestPrefixMatch(
    name,
    servers,
    server => server.toolNamePrefix,
  );
  return best
    ? {
        connector: labels.get(surfaceName(best)) ?? surfaceName(best),
        tool: name.slice(best.toolNamePrefix.length + 1),
        ...(best.icon && { icon: best.icon }),
      }
    : undefined;
}

/**
 * The candidate whose `x_<segment>` prefix is the longest one `name` starts
 * with, followed by `_`: longest, so a server whose own name holds `_` or `-`
 * wins over a shorter one it begins with.
 */
function longestPrefixMatch<T>(
  name: string,
  candidates: readonly T[],
  prefixOf: (candidate: T) => string | undefined,
): T | undefined {
  let best: T | undefined;
  let bestLength = -1;
  for (const candidate of candidates) {
    const prefix = prefixOf(candidate);
    if (prefix && name.startsWith(`${prefix}_`) && prefix.length > bestLength) {
      best = candidate;
      bestLength = prefix.length;
    }
  }
  return best;
}

/**
 * A tool's name within its connector: `x_tcp-tools_dns_domain_ready` →
 * `dns_domain_ready` for the prefix `x_tcp-tools`. By the connector's known
 * prefixes ({@link ServerBucket.toolNamePrefixes}), never by guessing where
 * the server's name ends; the name itself when none matches or nothing would
 * be left.
 */
export function localToolName(
  name: string,
  prefixes: readonly string[] | undefined,
): string {
  const prefix = longestPrefixMatch(name, prefixes ?? [], entry => entry);
  const local = prefix ? name.slice(prefix.length + 1) : '';
  return local || name;
}

/**
 * The prefixes a connector's rows are named without: its CRs' where there are
 * any; otherwise, for a server no CR describes, the one muster's key for it
 * gives (`x_<name>`, `x_<namespace>_<name>` for an organization's) when muster
 * named that server for every tool, never a segment read off a tool's name.
 * A server whose CR sets another prefix then simply keeps its full names.
 */
export function rowToolNamePrefixes(
  bucket: Pick<ServerBucket, 'name' | 'tools' | 'toolNamePrefixes'>,
): string[] | undefined {
  if (bucket.toolNamePrefixes?.length) {
    return bucket.toolNamePrefixes;
  }
  if (
    bucket.tools.length > 0 &&
    bucket.tools.every(tool => tool.server === bucket.name)
  ) {
    return [`x_${bucket.name.replace('/', '_')}`];
  }
  return undefined;
}

/**
 * The name each row shows, by tool name: a connector's tool by its name within
 * the connector (`x_tcp-tools_dns_domain_ready` → `dns_domain_ready`), by the
 * connector's own prefixes. Two tools that would read the same — a family's
 * members each listing it — keep their full names, so no two rows look alike.
 */
export function shownToolNames(
  tools: readonly ToolSummary[],
  prefixes: readonly string[] | undefined,
): Map<string, string> {
  const shown = new Map(
    tools.map(tool => [tool.name, localToolName(tool.name, prefixes)]),
  );
  const counts = new Map<string, number>();
  for (const name of shown.values()) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const [name, local] of shown) {
    if ((counts.get(local) ?? 0) > 1) {
      shown.set(name, name);
    }
  }
  return shown;
}

/**
 * A muster server as Customize names it — the family for a family member, by
 * its display name where it has one — from its CR name or its tool-name
 * segment (`agentlab-mcp-kubernetes` → `kubernetes`); the name itself when no
 * server matches.
 */
export function connectorName(
  server: string,
  servers: ServerInfo[],
  labels: ReadonlyMap<string, string> = connectorLabels(servers),
): string {
  const match = servers.find(
    candidate =>
      candidate.name === server || candidate.toolNamePrefix === `x_${server}`,
  );
  if (!match) {
    return server;
  }
  return labels.get(surfaceName(match)) ?? surfaceName(match);
}

export function isCoreTool(tool: Pick<ToolSummary, 'name' | 'kind'>): boolean {
  return tool.kind === 'core' || (!tool.kind && tool.name.startsWith('core_'));
}

export function isWorkflowTool(
  tool: Pick<ToolSummary, 'name' | 'kind'>,
): boolean {
  return (
    tool.kind === 'workflow' ||
    (!tool.kind && tool.name.startsWith('workflow_'))
  );
}

/** The workflow name behind a `workflow_<name>` tool. */
export function workflowNameOf(toolName: string): string {
  return toolName.startsWith('workflow_')
    ? toolName.slice('workflow_'.length)
    : toolName;
}

/** The selector that picks exactly this catalogue entry. */
export function selectorForTool(
  tool: Pick<ToolSummary, 'name' | 'kind'>,
): string {
  return isWorkflowTool(tool)
    ? `workflow:${workflowNameOf(tool.name)}`
    : `tool:${tool.name}`;
}

export {
  isReadOnly,
  isDestructive,
} from '@giantswarm/backstage-plugin-muster-react';

/**
 * A group on the Tools step and the detail card: the muster plugin's three
 * server groups plus Workflows, which span servers and so are their own group.
 */
export type PickerGroupKey = ToolGroupKey | 'workflows';

/**
 * The picker's order — Infrastructure first, as the PRD lists the groups for
 * an author browsing tools; the MCP servers page leads with Agent Platform
 * (`TOOL_GROUP_ORDER` in the muster plugin). Same names, same membership.
 */
export const PICKER_GROUP_ORDER: readonly PickerGroupKey[] = [
  'infrastructure',
  'agent-platform',
  'registered',
  'workflows',
];

/** The display name — the muster plugin's for its three groups. */
export function toolGroupTitle(key: PickerGroupKey): string {
  return key === 'workflows' ? 'Workflows' : TOOL_GROUPS[key].title;
}

/** One server surface inside a group, with the tools listed for the caller. */
export interface ServerBucket {
  /** The surface name — `server:<name>` selects it. */
  name: string;
  /**
   * What people call it ({@link connectorLabels}); absent where it is
   * {@link name}. Read it through {@link bucketLabel}.
   */
  displayName?: string;
  /** Whether this is a federated family (several CRs, one surface). */
  isFamily: boolean;
  tools: ToolSummary[];
  /** The caller's session has not authenticated with this server, so its tools are not listed. */
  needsSignIn: boolean;
  /** Whether a person can sign in to it at all (a sigv4 server cannot). */
  canSignIn: boolean;
  /** `.status.state` of the CR (the worst one, for a family). */
  state?: string;
  /**
   * Whether muster can reach it, as the Customize page's Connection says
   * ({@link connectionOf}); absent while it is connected, and for a server no
   * CR describes.
   */
  connection?: ConnectorConnection;
  /** The `x_<segment>` prefixes of its tools, every member's for a family. */
  toolNamePrefixes?: string[];
  /** Present when muster listed tools for a server no CR describes. */
  unknownServer: boolean;
  /** The CRs' tags, every member's for a family; none when absent. */
  tags?: string[];
  /**
   * A server of an organization's own namespace (muster keys it
   * `<namespace>/<name>`), not one of muster's shared servers nor one of a
   * public namespace.
   */
  organizationOwn?: boolean;
  /**
   * The organization whose public namespace the server is in, which shares
   * it with everyone: as agent-manager names the namespace's organization,
   * never from its name.
   */
  publicOwner?: PublicOwner;
}

/** A bucket's name as people read it: its display name, else its name. */
export function bucketLabel(
  bucket: Pick<ServerBucket, 'name' | 'displayName'>,
) {
  return bucket.displayName ?? bucket.name;
}

/** A connector muster does not reach in full: the Customize page's terms. */
export type ConnectorConnection =
  'not-connected' | 'partial' | 'deactivated' | 'connecting';

/** How a connector's connection reads, as the Customize page's Connection. */
export function connectionLabel(connection: ConnectorConnection): string {
  return CONNECTOR_REACH_LABELS[connection];
}

/**
 * How muster reaches a connector's CRs, by the rule of the Customize page's
 * `connectorReach`: a single server is deactivated when suspended, else not
 * connected unless its state's severity is `ok`; a family is partly connected
 * while some members are `ok`, not connected while none is. Undefined when
 * it is connected.
 */
export function connectionOf(
  members: readonly Pick<ServerInfo, 'state' | 'suspended'>[],
  isFamily: boolean,
): ConnectorConnection | undefined {
  const healthy = members.filter(
    member =>
      mcpServerStateSeverity(member.state as MCPServerState | undefined) ===
      'ok',
  ).length;
  if (isFamily) {
    if (healthy === members.length) {
      return undefined;
    }
    return healthy > 0 ? 'partial' : 'not-connected';
  }
  if (members.some(member => member.suspended)) {
    return 'deactivated';
  }
  return healthy === members.length ? undefined : 'not-connected';
}

/**
 * The connection a connector shows in place of its tool count: it is not
 * connected (in full) and lists none of its tools, so "0 tools" would read as
 * a connector without tools. Undefined otherwise, including while it awaits
 * a sign-in, which has its own wording.
 */
export function shownConnection(
  bucket: Pick<ServerBucket, 'needsSignIn' | 'tools' | 'connection'>,
): ConnectorConnection | undefined {
  if (bucket.connection === 'connecting') return 'connecting';
  return bucket.needsSignIn || bucket.tools.length > 0
    ? undefined
    : bucket.connection;
}

export interface CatalogueGroup {
  key: PickerGroupKey;
  title: string;
  servers: ServerBucket[];
  /**
   * muster's own `core_*` tools, only under Agent Platform. Selectable
   * explicitly, never through a shipped preset except `full` — they manage the
   * platform itself, which is why they are set apart and warned about.
   */
  platformAdministration: ToolSummary[];
  /** Workflow tools, only under Workflows. */
  workflows: ToolSummary[];
}

/**
 * Whether a group still holds anything worth a row. Three call sites arrive at
 * an empty group by different routes — the catalogue's own assembly, a search
 * that matched nothing in it, and a resolution dropping the servers with
 * nothing matched — and an empty one must reach neither picker nor resolved
 * list, where it renders as a disclosure with an empty summary over an empty
 * panel.
 */
export function hasEntries(group: CatalogueGroup): boolean {
  return (
    group.servers.length > 0 ||
    group.platformAdministration.length > 0 ||
    group.workflows.length > 0
  );
}

/**
 * Arranges the catalogue the way the platform thinks about it: the three
 * server groups from the tool-group label, plus Workflows. Every CR the
 * installation has is listed — as an empty, sign-in-gated bucket when the
 * caller's session cannot see its tools — so an author can pick a whole server
 * they cannot browse themselves. Tools muster attributes to a server no CR
 * describes still appear (under Registered connectors) so nothing is hidden.
 * Empty groups are dropped.
 *
 * A server of a public namespace carries its organization
 * (`publicOwnerOf`, by muster's key) and is not the organization's own; any
 * other server outside muster's namespace (`<namespace>/<name>`) is.
 */
export function buildCatalogue(
  tools: ToolSummary[],
  servers: ServerInfo[],
  serversRequiringAuth: string[],
  publicOwnerOf?: (key: string) => PublicOwner | undefined,
  connecting: readonly string[] = [],
): CatalogueGroup[] {
  // A public namespace's server is checked first: an agent of a public
  // namespace has that namespace as its own.
  const ownershipOf = (
    key: string,
  ): Pick<ServerBucket, 'organizationOwn' | 'publicOwner'> => {
    const publicOwner = publicOwnerOf?.(key);
    if (publicOwner) {
      return { publicOwner };
    }
    return isOrganizationServerKey(key) ? { organizationOwn: true } : {};
  };
  const groups = new Map<PickerGroupKey, CatalogueGroup>();
  const group = (key: PickerGroupKey): CatalogueGroup => {
    const existing = groups.get(key);
    if (existing) {
      return existing;
    }
    const created: CatalogueGroup = {
      key,
      title: toolGroupTitle(key),
      servers: [],
      platformAdministration: [],
      workflows: [],
    };
    groups.set(key, created);
    return created;
  };

  // One bucket per surface, seeded from the CRs so unlisted servers exist.
  const buckets = new Map<string, ServerBucket & { group: ToolGroupKey }>();
  const needsAuth = new Set(serversRequiringAuth);
  // muster names family *members* in servers_requiring_auth (`kubernetes-a`),
  // while the surface a member belongs to is the family (`kubernetes`).
  const surfaceOfCr = new Map(
    servers.map(server => [server.name, surfaceName(server)] as const),
  );
  const labels = connectorLabels(servers);
  const members = new Map<string, ServerInfo[]>();
  for (const server of servers) {
    members.set(surfaceName(server), [
      ...(members.get(surfaceName(server)) ?? []),
      server,
    ]);
    const name = surfaceName(server);
    const existing = buckets.get(name);
    const needsSignIn =
      needsAuth.has(name) ||
      needsAuth.has(server.name) ||
      server.state === 'Auth Required';
    if (existing) {
      existing.isFamily = true;
      existing.needsSignIn = existing.needsSignIn || needsSignIn;
      existing.canSignIn = existing.canSignIn || server.oauth;
      existing.state = worstState(existing.state, server.state);
      existing.toolNamePrefixes = [
        ...new Set([
          ...(existing.toolNamePrefixes ?? []),
          server.toolNamePrefix,
        ]),
      ];
      if (server.tags?.length) {
        existing.tags = [
          ...new Set([...(existing.tags ?? []), ...server.tags]),
        ];
      }
      continue;
    }
    const displayName = labels.get(name) ?? name;
    buckets.set(name, {
      name,
      ...(displayName !== name ? { displayName } : {}),
      isFamily: server.family !== undefined,
      tools: [],
      needsSignIn,
      canSignIn: server.oauth || needsSignIn,
      state: server.state,
      toolNamePrefixes: [server.toolNamePrefix],
      unknownServer: false,
      ...(server.tags?.length ? { tags: [...server.tags] } : {}),
      ...ownershipOf(name),
      group: server.group,
    });
  }

  for (const tool of tools) {
    if (isCoreTool(tool)) {
      group('agent-platform').platformAdministration.push(tool);
      continue;
    }
    if (isWorkflowTool(tool)) {
      group('workflows').workflows.push(tool);
      continue;
    }
    const surface = serverOfTool(tool, servers) ?? segmentOf(tool.name);
    let bucket = buckets.get(surface);
    if (!bucket) {
      bucket = {
        name: surface,
        isFamily: false,
        tools: [],
        needsSignIn: needsAuth.has(surface),
        canSignIn: needsAuth.has(surface),
        unknownServer: true,
        ...ownershipOf(surface),
        group: 'registered',
      };
      buckets.set(surface, bucket);
    }
    bucket.tools.push(tool);
  }

  // A server muster reports as needing auth but no CR and no tool named — not
  // a family member, whose sign-in state already sits on the family's bucket.
  for (const name of new Set([...needsAuth, ...connecting])) {
    if (!buckets.has(surfaceOfCr.get(name) ?? name)) {
      buckets.set(name, {
        name,
        isFamily: false,
        tools: [],
        needsSignIn: needsAuth.has(name),
        canSignIn: needsAuth.has(name),
        unknownServer: true,
        ...ownershipOf(name),
        group: 'registered',
      });
    }
  }

  for (const bucket of buckets.values()) {
    const { group: key, ...rest } = bucket;
    // Tools listed means the session sees the server: the CR-level state is
    // then stale for this caller, and the sign-in offer would be misleading.
    const crs = members.get(rest.name);
    const pending = connecting.some(
      name => name === rest.name || crs?.some(server => server.name === name),
    );
    const needsSignIn = !pending && rest.tools.length === 0 && rest.needsSignIn;
    let connection = crs ? connectionOf(crs, rest.isFamily) : undefined;
    if (pending) {
      connection = 'connecting';
    }
    group(key).servers.push({
      ...rest,
      needsSignIn,
      ...(connection ? { connection } : {}),
    });
  }

  for (const entry of groups.values()) {
    // By what people read, as the Customize list and the rail sort.
    entry.servers.sort(
      (a, b) =>
        bucketLabel(a).localeCompare(bucketLabel(b)) ||
        a.name.localeCompare(b.name),
    );
    // By the name a row shows, which a family's several prefixes would
    // otherwise scatter.
    for (const bucket of entry.servers) {
      const prefixes = rowToolNamePrefixes(bucket);
      const shown = (tool: ToolSummary) => localToolName(tool.name, prefixes);
      bucket.tools.sort(
        (a, b) =>
          shown(a).localeCompare(shown(b)) || a.name.localeCompare(b.name),
      );
    }
    entry.platformAdministration.sort((a, b) => a.name.localeCompare(b.name));
    entry.workflows.sort((a, b) => a.name.localeCompare(b.name));
  }

  return PICKER_GROUP_ORDER.map(key => groups.get(key)).filter(
    (entry): entry is CatalogueGroup =>
      entry !== undefined && hasEntries(entry),
  );
}

/** The bare `<segment>` of an `x_<segment>_…` tool name, for an unattributed tool. */
function segmentOf(name: string): string {
  if (name.startsWith('x_')) {
    return name.slice(2).split('_')[0] || name;
  }
  return name.split('_')[0] || name;
}

const STATE_SEVERITY: Record<string, number> = {
  Failed: 4,
  Disconnected: 3,
  Stopped: 3,
  'Auth Required': 2,
  Connecting: 1,
  Starting: 1,
  Connected: 0,
  Running: 0,
};

function worstState(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return (STATE_SEVERITY[a] ?? 0) >= (STATE_SEVERITY[b] ?? 0) ? a : b;
}

/**
 * Whether the aggregator evaluated the toolset. An aggregator from before
 * toolsets ignores the argument and answers the unscoped catalogue without
 * echoing `toolset`; treating that answer as "the resolution" would show the
 * author the whole gateway as if their selection resolved to it.
 */
export function toolsetWasEvaluated(
  response: Pick<FilterToolsResponse, 'toolset'>,
): boolean {
  return Array.isArray(response.toolset);
}

/** Whether muster refused the toolset for naming a preset it does not know (D12). */
export function isUnknownPresetError(message: string): boolean {
  return /unknown preset/i.test(message);
}

/** Whether the resolution endpoint refused the toolset itself. */
export function isToolsetRefusal(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const status = (error as Error & { status?: unknown }).status;
  return status === 422;
}

/** The `server:` selectors of a toolset whose server the caller cannot see. */
export function unsignedServerSelectors(
  selectors: string[],
  catalogue: CatalogueGroup[],
): string[] {
  const gated = new Set(
    catalogue.flatMap(entry =>
      entry.servers.filter(bucket => bucket.needsSignIn).map(b => b.name),
    ),
  );
  return selectors.filter(selector => {
    const parsed = parseSelector(selector);
    return parsed?.kind === 'server' && gated.has(parsed.name);
  });
}

/** The whole-server selector of a bucket. */
export function serverSelector(name: string): string {
  return `server:${name}`;
}

// `countNoun` and `INITIAL_ROWS` live in ui-react beside `ShowMore` (muster
// uses them too); re-exported here for this plugin's existing imports.
export { countNoun, INITIAL_ROWS };

/**
 * Below this many workflows there is nothing to group — one short list reads
 * better than a handful of one-entry groups.
 */
export const WORKFLOW_GROUPING_MIN = 12;

/**
 * The key of the group gathering workflows whose name prefix nothing else
 * shares.
 *
 * Every other group is keyed by its leading name segment, and {@link
 * nameSegments} splits on `-` and `_` — so a leading segment never contains a
 * hyphen and this hyphenated key cannot collide with one. It has to be
 * collision-proof: two groups sharing a key are one React key and one
 * accordion id, which makes them open and close together.
 */
export const OTHER_WORKFLOWS_KEY = 'other-workflows';

/** A run of workflows that share a name prefix, for the picker and the resolved list. */
export interface WorkflowGroup {
  /** Stable within a catalogue — the shared leading segment, or {@link OTHER_WORKFLOWS_KEY}. */
  key: string;
  /** The prefix the members share (`cert-manager`, `mc`), or *Other workflows*. */
  label: string;
  workflows: ToolSummary[];
}

function nameSegments(name: string): string[] {
  return name.split(/[-_]/).filter(segment => segment !== '');
}

/** The leading segments every name shares, in order. */
function commonLeadingSegments(names: string[][]): string[] {
  if (names.length === 0) {
    return [];
  }
  const shortest = Math.min(...names.map(segments => segments.length));
  const common: string[] = [];
  for (let index = 0; index < shortest; index += 1) {
    const segment = names[0][index];
    if (names.every(segments => segments[index] === segment)) {
      common.push(segment);
    } else {
      break;
    }
  }
  return common;
}

function compareByName(a: ToolSummary, b: ToolSummary): number {
  return a.name.localeCompare(b.name);
}

/**
 * Groups workflows by the leading segment of their name — the one structure a
 * workflow catalogue reliably carries. muster's `filter_tools` reports a
 * workflow's `kind`, `labels` (its CR labels, which on a GitOps-managed catalogue
 * are Helm ownership plus whatever the chart adds) and the derived
 * `readOnlyHint`; neither it nor `core_workflow_list` exposes a workflow's steps,
 * and reading each workflow's definition to learn its servers would be one call
 * per workflow. The name prefix needs no extra call and, where authors name
 * workflows `<component>-<what>` (`cert-manager-down`, `mc-etcd-…`), it *is* the
 * component grouping.
 *
 * A group's label is the longest prefix its members share (`cert-manager`, not
 * `cert`); workflows whose leading segment nothing else shares are gathered under
 * *Other workflows*, last. `undefined` when there are too few workflows to group.
 */
export function groupWorkflows(
  workflows: ToolSummary[],
): WorkflowGroup[] | undefined {
  if (workflows.length <= WORKFLOW_GROUPING_MIN) {
    return undefined;
  }
  const byLeadingSegment = new Map<string, ToolSummary[]>();
  for (const workflow of workflows) {
    const name = workflowNameOf(workflow.name);
    const leading = nameSegments(name)[0] ?? name;
    const members = byLeadingSegment.get(leading);
    if (members) {
      members.push(workflow);
    } else {
      byLeadingSegment.set(leading, [workflow]);
    }
  }
  const groups: WorkflowGroup[] = [];
  const singles: ToolSummary[] = [];
  for (const [leading, members] of byLeadingSegment) {
    if (members.length < 2) {
      singles.push(...members);
      continue;
    }
    const common = commonLeadingSegments(
      members.map(member => nameSegments(workflowNameOf(member.name))),
    );
    groups.push({
      key: leading,
      label: common.length > 0 ? common.join('-') : leading,
      workflows: [...members].sort(compareByName),
    });
  }
  groups.sort((a, b) => a.label.localeCompare(b.label));
  if (singles.length > 0) {
    groups.push({
      key: OTHER_WORKFLOWS_KEY,
      label: 'Other workflows',
      workflows: singles.sort(compareByName),
    });
  }
  return groups;
}

/** What a catalogue holds, for the one-line inventory before it is opened. */
export interface CatalogueInventory {
  servers: number;
  /** Tools of aggregated servers — not core tools, not workflows. */
  tools: number;
  platformAdministration: number;
  workflows: number;
}

export function catalogueInventory(
  groups: CatalogueGroup[],
): CatalogueInventory {
  const inventory: CatalogueInventory = {
    servers: 0,
    tools: 0,
    platformAdministration: 0,
    workflows: 0,
  };
  for (const group of groups) {
    inventory.servers += group.servers.length;
    for (const bucket of group.servers) {
      inventory.tools += bucket.tools.length;
    }
    inventory.platformAdministration += group.platformAdministration.length;
    inventory.workflows += group.workflows.length;
  }
  return inventory;
}
