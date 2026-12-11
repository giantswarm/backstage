import type { AgentToolEntry } from './agentManager';
import { entrySelector, entrySetting } from './agentApproval';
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

/**
 * The status of an agent's platform tools from its rendered toolset (the
 * carrier's `X-Muster-Toolset`), its tool list with settings (agent-manager's
 * `get_agent`, when it reports one) and which selectors name a platform
 * server or tool (`isPlatformSelector`, by the servers' tool-group label).
 * The exceptions are the entries that make an opt-out partial.
 */
export function platformToolsStatus(
  declared: DeclaredToolset,
  entries: readonly AgentToolEntry[] | undefined,
  isPlatformSelector: (selector: string) => boolean,
): { status: PlatformToolsStatus; exceptions: string[] } {
  switch (declared.state) {
    case 'no-gateway':
      return { status: 'chat-only', exceptions: [] };
    case 'implicit-full':
      return { status: 'full', exceptions: [] };
    case 'declared':
      break;
    default:
      return { status: 'unknown', exceptions: [] };
  }
  const { selectors } = declared;
  if (selectors.includes('preset:full')) {
    return { status: 'full', exceptions: [] };
  }
  const setting = (selector: string) => {
    const entry = entries?.find(e => entrySelector(e) === selector);
    return entry ? entrySetting(entry) : undefined;
  };
  const exceptions = selectors.filter(
    selector =>
      selector !== PLATFORM_TOOLS_PRESET &&
      isPlatformSelector(selector) &&
      setting(selector) !== 'Block',
  );
  const presetOn =
    selectors.includes(PLATFORM_TOOLS_PRESET) &&
    setting(PLATFORM_TOOLS_PRESET) !== 'Block';
  if (presetOn) {
    return { status: 'on', exceptions: [] };
  }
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
