import type { AgentToolEntry } from './agentManager';
import {
  entrySelector,
  entrySetting,
  type AgentApprovalDraft,
} from './agentApproval';
import type { DeclaredToolset } from './toolset';

/** The preset agent chart 4.0 composes into every agent's tools. */
export const PLATFORM_TOOLS_PRESET = 'preset:agent-platform';

/**
 * Whether an agent can use the platform's tools (agent-manager, model-manager,
 * kagent's sessions and the other managers), said only where it holds
 * whatever this page cannot read (another preset's members, a server's tools,
 * a family's grouping, a tool's other names):
 *
 * - `on`: it selects `preset:agent-platform` (or `preset:full`) without a
 *   Block, and no Block could reach a platform tool;
 * - `full`: it selects every tool (`preset:full` with no Block anywhere, or
 *   implicit full access before agent chart 4.0), the platform's among them;
 * - `off`: the preset is Blocked and no setting could reopen a platform tool,
 *   or nothing in its toolset could select one;
 * - `no-gateway`: it binds no gateway (`preset:none`), so no platform tool;
 * - `unknown`: anything else, or the toolset could not be read. The Tools tab
 *   shows each tool.
 *
 * Availability, not access: governance decides whether a platform write asks.
 */
export type PlatformToolsStatus =
  'on' | 'full' | 'off' | 'no-gateway' | 'unknown';

const STRICTNESS: Record<string, number> = { Allow: 0, Ask: 1, Block: 2 };

/** The strictest of the settings given, if any. */
function strictest(...settings: (string | undefined)[]): string | undefined {
  return settings
    .filter((s): s is string => s !== undefined && s in STRICTNESS)
    .sort((a, b) => STRICTNESS[b] - STRICTNESS[a])[0];
}

/** A platform server (tool group `agent-platform`), as the catalogue reads it. */
export type PlatformServer = {
  name: string;
  toolNamePrefix: string;
  family?: string;
};

/** The presets that select every platform tool. */
const COVERING = [PLATFORM_TOOLS_PRESET, 'preset:full'];

/**
 * The status of an agent's platform tools from its rendered toolset (the
 * carrier's `X-Muster-Toolset`), its tool list with settings and default
 * (agent-manager's `get_agent`, when it reports one) and the platform's own
 * servers (by their tool-group label) and the others, read whenever the
 * toolset names a `server:` or `tool:`.
 *
 * Settings resolve as muster resolves them (`AgentApproval.Decide`): the most
 * specific entry with a setting decides, the strictest of equally specific
 * ones, else the agent's default. Rather than resolve each tool, which needs
 * what this page cannot read, it asks only whether an entry could reach a
 * platform tool at all: a `server:` or `tool:` entry that names no platform
 * server, family or tool prefix cannot.
 */
export function platformToolsStatus(
  declared: DeclaredToolset,
  entries: readonly AgentToolEntry[] | undefined,
  platformServers: readonly PlatformServer[],
  defaultApproval?: string | null,
  otherServers: readonly PlatformServer[] = [],
): PlatformToolsStatus {
  switch (declared.state) {
    case 'no-gateway':
      return 'no-gateway';
    case 'implicit-full':
      return defaultApproval === 'Block' ? 'off' : 'full';
    case 'declared':
      break;
    default:
      return 'unknown';
  }
  const { selectors } = declared;
  const settings = (entries ?? []).map(entry => ({
    selector: entrySelector(entry),
    setting: entrySetting(entry),
  }));
  const own = (selector: string) =>
    settings.find(entry => entry.selector === selector)?.setting;
  // The names a platform server's tools and settings go by: its own, its
  // family's, and the prefixes its tools carry under either.
  const serverNames = new Set(
    platformServers.flatMap(server =>
      [server.name, server.family].filter((n): n is string => Boolean(n)),
    ),
  );
  const toolPrefixes = platformServers.flatMap(server => [
    `tool:${server.toolNamePrefix}_`,
    ...[...serverNames].map(name => `tool:x_${name}_`),
  ]);
  // A member's own tool prefix (spec.toolPrefix) is not in the catalogue's
  // reading of a family member, so a tool: counts as elsewhere only where it
  // carries another server's prefix and none of the platform's.
  const otherPrefixes = otherServers.map(
    server => `tool:${server.toolNamePrefix}_`,
  );
  // Whether a selector certainly reaches no platform tool: a server: or
  // tool: of another server. Presets and workflows may.
  const elsewhere = (selector: string) =>
    (selector.startsWith('server:') &&
      !serverNames.has(selector.slice('server:'.length))) ||
    (selector.startsWith('tool:') &&
      otherPrefixes.some(prefix => selector.startsWith(prefix)) &&
      !toolPrefixes.some(prefix => selector.startsWith(prefix)));
  const mayReach = (setting: (s: string | undefined) => boolean) =>
    settings.some(
      entry =>
        entry.setting !== undefined &&
        setting(entry.setting) &&
        !elsewhere(entry.selector),
    );
  const presets = COVERING.filter(preset => selectors.includes(preset));
  if (presets.length > 0) {
    const presetSetting =
      strictest(...presets.map(own)) ?? defaultApproval ?? undefined;
    if (presetSetting !== 'Block') {
      if (mayReach(setting => setting === 'Block')) {
        return 'unknown';
      }
      return selectors.includes('preset:full') &&
        (own('preset:full') ?? defaultApproval) !== 'Block' &&
        !settings.some(entry => entry.setting === 'Block')
        ? 'full'
        : 'on';
    }
    // A covering preset's own Block is at preset rank on every platform
    // tool, so another preset (equal rank, the strictest wins) cannot reopen
    // one: only a server:, tool: or workflow: entry could.
    const presetBlocks = strictest(...presets.map(own)) === 'Block';
    return settings.some(
      entry =>
        entry.setting !== undefined &&
        entry.setting !== 'Block' &&
        !elsewhere(entry.selector) &&
        !(presetBlocks && entry.selector.startsWith('preset:')),
    )
      ? 'unknown'
      : 'off';
  }
  // Without the covering presets, only a setting or selector that may reach
  // a platform tool could select one.
  if (defaultApproval === 'Block') {
    return mayReach(setting => setting !== 'Block') ? 'unknown' : 'off';
  }
  return selectors.every(
    selector => selector === 'preset:none' || elsewhere(selector),
  )
    ? 'off'
    : 'unknown';
}

/** The status in a few words, for the agent's Overview. */
export const PLATFORM_TOOLS_LABELS: Record<PlatformToolsStatus, string> = {
  on: 'On',
  full: 'On, with every tool',
  off: 'Off',
  'no-gateway': 'Off: no gateway tools',
  unknown: 'Not known',
};

/**
 * Whether an agent chart version (with or without a leading v) composes
 * {@link PLATFORM_TOOLS_PRESET} into every agent's tools: 4.0 and later.
 */
export function chartComposesPlatformTools(version?: string): boolean {
  const major = /^v?(\d+)\./.exec(version?.trim() ?? '');
  return major !== null && Number(major[1]) >= 4;
}

/** What the wizard knows of the platform's tools for the agent it saves. */
export type WizardPlatformTools = {
  /** The agent's chart composes the preset (4.x). */
  composes: boolean;
  /** The selection the wizard opened with named the preset (an edit). */
  seeded: boolean;
};

/**
 * The selection a save writes and the one muster reports, where the chart
 * composes the platform's tools. Removing the preset the agent had is an
 * opt-out: the chart would add it back, so it is written with a Block. A
 * selection that never named it is saved as it is, and reported as the chart
 * renders it, with the preset.
 */
export function platformToolsSelection(
  selection: readonly string[],
  draft: AgentApprovalDraft,
  platform?: WizardPlatformTools,
): { saved: string[]; reported: string[]; draft: AgentApprovalDraft } {
  const same = { saved: [...selection], reported: [...selection], draft };
  if (
    !platform?.composes ||
    selection.length === 0 ||
    selection.includes(PLATFORM_TOOLS_PRESET) ||
    (selection.length === 1 && selection[0] === 'preset:none')
  ) {
    return same;
  }
  const withPreset = [...selection, PLATFORM_TOOLS_PRESET];
  if (!platform.seeded) {
    return { ...same, reported: withPreset };
  }
  return {
    saved: withPreset,
    reported: withPreset,
    draft: {
      ...draft,
      settings: { ...draft.settings, [PLATFORM_TOOLS_PRESET]: 'Block' },
    },
  };
}
