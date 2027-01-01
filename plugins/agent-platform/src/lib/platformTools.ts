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

/** The presets that select every platform tool. */
const COVERING = [PLATFORM_TOOLS_PRESET, 'preset:full'];

/**
 * The status of an agent's platform tools from its rendered toolset (the
 * carrier's `X-Muster-Toolset`) and its tool list with settings and default
 * (agent-manager's `get_agent`, when it reports one).
 *
 * Settings resolve as muster resolves them (`AgentApproval.Decide`): the most
 * specific entry with a setting decides, the strictest of equally specific
 * ones, else the agent's default. Rather than resolve each tool, which needs
 * what this page cannot read, any entry with a setting other than the
 * covering presets' counts as able to reach a platform tool: a `server:` or
 * `tool:` may name one by a name or prefix the catalogue does not show.
 */
export function platformToolsStatus(
  declared: DeclaredToolset,
  entries: readonly AgentToolEntry[] | undefined,
  defaultApproval?: string | null,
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
  const presets = COVERING.filter(preset => selectors.includes(preset));
  // Entries other than the covering presets that set something.
  const othersSetting = (matches: (setting: string) => boolean) =>
    settings.some(
      entry =>
        entry.setting !== undefined &&
        matches(entry.setting) &&
        !COVERING.includes(entry.selector),
    );
  if (presets.length > 0) {
    const presetOwn = strictest(...presets.map(own));
    if ((presetOwn ?? defaultApproval) !== 'Block') {
      // Every platform tool is selected; only a Block could close one.
      if (othersSetting(setting => setting === 'Block')) {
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
    return settings.some(
      entry =>
        entry.setting !== undefined &&
        entry.setting !== 'Block' &&
        !COVERING.includes(entry.selector) &&
        !(presetOwn === 'Block' && entry.selector.startsWith('preset:')),
    )
      ? 'unknown'
      : 'off';
  }
  // Without the covering presets: with a default Block, only a setting could
  // open a platform tool; without one, any selector might select one.
  if (defaultApproval === 'Block') {
    return othersSetting(setting => setting !== 'Block') ? 'unknown' : 'off';
  }
  return selectors.every(selector => selector === 'preset:none')
    ? 'off'
    : 'unknown';
}

/**
 * Whether the rendered selection is the one agent-manager binds from the
 * agent's tool list: the list's selectors, plus `preset:agent-platform` where
 * the release's chart composes it (`composes`, from its chart version); without a list (or an empty one), whatever is
 * rendered. An edited carrier fails this, and the claim is withheld.
 */
export function selectionMatchesSettings(
  declared: DeclaredToolset,
  entries: readonly AgentToolEntry[] | undefined,
  composes = false,
): boolean {
  if (!entries || entries.length === 0) return true;
  if (declared.state !== 'declared') return false;
  const listed = new Set(entries.map(entrySelector));
  const rendered = new Set(declared.selectors);
  const composed = new Set([...listed, PLATFORM_TOOLS_PRESET]);
  const same = (a: Set<string>, b: Set<string>) =>
    a.size === b.size && [...a].every(selector => b.has(selector));
  return same(rendered, listed) || (composes && same(rendered, composed));
}

/**
 * Whether new sessions run the agent's current revision: kagent pins a new
 * session to the latest successful revision, which lags the desired one
 * while it prepares or after it failed.
 */
export function runsCurrentRevision(
  status:
    | {
        generation?: number;
        observedGeneration?: number;
        desiredRevision?: string;
        latestSuccessfulRevision?: string;
      }
    | undefined,
): boolean {
  return Boolean(
    status?.desiredRevision &&
    status.desiredRevision === status.latestSuccessfulRevision &&
    status.generation !== undefined &&
    status.generation === status.observedGeneration,
  );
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
