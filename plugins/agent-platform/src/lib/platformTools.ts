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
 * kagent's sessions and the other managers):
 *
 * - `on`: its toolset selects `preset:agent-platform` without a Block;
 * - `full`: it selects every tool (`preset:full`, or implicit full access
 *   before agent chart 4.0), the platform's among them;
 * - `off`: it selects none of them, or Blocks the preset with no exception;
 * - `partial`: the preset is Blocked (or not selected), but a more specific
 *   entry selects a platform server or tool, which wins over the Block;
 * - `chat-only`: it binds no gateway (`preset:none`);
 * - `unknown`: the toolset could not be read.
 *
 * Availability, not access: governance decides whether a platform write asks.
 */
export type PlatformToolsStatus =
  'on' | 'full' | 'off' | 'partial' | 'chat-only' | 'unknown';

const STRICTNESS: Record<string, number> = { Allow: 0, Ask: 1, Block: 2 };

/** The strictest of the settings given, if any. */
function strictest(...settings: (string | undefined)[]): string | undefined {
  return settings
    .filter((s): s is string => s !== undefined && s in STRICTNESS)
    .sort((a, b) => STRICTNESS[b] - STRICTNESS[a])[0];
}

/**
 * The status of an agent's platform tools from its rendered toolset (the
 * carrier's `X-Muster-Toolset`), its tool list with settings and default
 * (agent-manager's `get_agent`, when it reports one) and which selectors name
 * a platform server or tool (`isPlatformSelector`, by the servers' tool-group
 * label). The exceptions are the entries that make an opt-out partial.
 *
 * Settings resolve as muster resolves them: a selector's own setting, else
 * the setting of the presets that cover the platform's tools
 * (`preset:agent-platform`, `preset:full`; the strictest where both carry
 * one), else the agent's default. A selector without a setting of its own
 * never wins over a Block.
 */
export function platformToolsStatus(
  declared: DeclaredToolset,
  entries: readonly AgentToolEntry[] | undefined,
  isPlatformSelector: (selector: string) => boolean,
  defaultApproval?: string | null,
): { status: PlatformToolsStatus; exceptions: string[] } {
  switch (declared.state) {
    case 'no-gateway':
      return { status: 'chat-only', exceptions: [] };
    case 'implicit-full':
      return defaultApproval === 'Block'
        ? { status: 'off', exceptions: [] }
        : { status: 'full', exceptions: [] };
    case 'declared':
      break;
    default:
      return { status: 'unknown', exceptions: [] };
  }
  const { selectors } = declared;
  const own = (selector: string) => {
    const entry = entries?.find(e => entrySelector(e) === selector);
    return entry ? entrySetting(entry) : undefined;
  };
  const presets = [PLATFORM_TOOLS_PRESET, 'preset:full'].filter(preset =>
    selectors.includes(preset),
  );
  // What the platform's tools get where nothing more specific sets them.
  const covering =
    strictest(...presets.map(own)) ?? defaultApproval ?? undefined;
  if (presets.length > 0 && covering !== 'Block') {
    return {
      status: presets.includes('preset:full') ? 'full' : 'on',
      exceptions: [],
    };
  }
  const exceptions = selectors.filter(selector => {
    if (selector.startsWith('preset:') || !isPlatformSelector(selector)) {
      return false;
    }
    return (own(selector) ?? covering) !== 'Block';
  });
  return exceptions.length > 0
    ? { status: 'partial', exceptions }
    : { status: 'off', exceptions: [] };
}

/** The status in a few words, for the agent's Overview. */
export const PLATFORM_TOOLS_LABELS: Record<PlatformToolsStatus, string> = {
  on: 'On',
  full: 'On, with every tool',
  off: 'Off',
  partial: 'Partly on',
  'chat-only': 'Off: a chat-only agent',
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
