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
 *   entry selects a platform server or tool, which wins over the Block; or
 *   the preset is on and a `server:` Block keeps some platform servers out;
 * - `chat-only`: it binds no gateway (`preset:none`);
 * - `unknown`: the toolset could not be read, or another preset whose members
 *   this page does not know could change the answer.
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

/** A platform server (tool group `agent-platform`), as the catalogue reads it. */
export type PlatformServer = { name: string; toolNamePrefix: string };

/**
 * The status of an agent's platform tools from its rendered toolset (the
 * carrier's `X-Muster-Toolset`), its tool list with settings and default
 * (agent-manager's `get_agent`, when it reports one) and the platform's own
 * servers (by their tool-group label).
 *
 * Settings resolve as muster resolves them (`AgentApproval.Decide`): the most
 * specific entry with a setting that selects a tool decides — `tool:` over
 * `server:` over `preset:`, the strictest of equally specific ones — else the
 * agent's default. A selector without a setting of its own is no entry, so it
 * never wins over a Block.
 *
 * Where the presets that cover the platform's tools (`preset:agent-platform`,
 * `preset:full`) are selected without a Block, `blocked` names the platform
 * servers a `server:` Block still keeps out. Where they are not, `exceptions`
 * names the platform servers and tools still selected without a Block.
 */
export function platformToolsStatus(
  declared: DeclaredToolset,
  entries: readonly AgentToolEntry[] | undefined,
  platformServers: readonly PlatformServer[],
  defaultApproval?: string | null,
): { status: PlatformToolsStatus; exceptions: string[]; blocked: string[] } {
  const result = (
    status: PlatformToolsStatus,
    exceptions: string[] = [],
    blocked: string[] = [],
  ) => ({ status, exceptions, blocked });
  switch (declared.state) {
    case 'no-gateway':
      return result('chat-only');
    case 'implicit-full':
      return result(defaultApproval === 'Block' ? 'off' : 'full');
    case 'declared':
      break;
    default:
      return result('unknown');
  }
  const { selectors } = declared;
  const own = (selector: string) => {
    const entry = entries?.find(e => entrySelector(e) === selector);
    return entry ? entrySetting(entry) : undefined;
  };
  const presets = [PLATFORM_TOOLS_PRESET, 'preset:full'].filter(preset =>
    selectors.includes(preset),
  );
  const presetSetting = strictest(...presets.map(own));
  // Other presets (preset:read-only, an installation's own) may select some
  // of the platform's tools, which this page does not know: where one could
  // change the answer, none is given.
  const others = selectors.filter(
    selector =>
      selector.startsWith('preset:') &&
      selector !== 'preset:none' &&
      !presets.includes(selector),
  );
  // What a platform server's tools get where no tool: entry sets them.
  const serverSetting = (server: PlatformServer) =>
    own(`server:${server.name}`) ??
    presetSetting ??
    defaultApproval ??
    undefined;
  const serverSelected = (server: PlatformServer) =>
    presets.length > 0 || selectors.includes(`server:${server.name}`);
  const serverOf = (tool: string) =>
    platformServers.find(server =>
      tool.startsWith(`tool:${server.toolNamePrefix}_`),
    );
  const open = platformServers.filter(
    server => serverSelected(server) && serverSetting(server) !== 'Block',
  );
  const tools = selectors.filter(selector => {
    const server = serverOf(selector);
    return (
      server !== undefined &&
      !open.includes(server) &&
      (own(selector) ?? serverSetting(server)) !== 'Block'
    );
  });
  // The catalogue does not list a server's tools, so tool: Blocks may close
  // every tool of a server that looks open: unless some platform tool is
  // known to stay usable, no answer is given.
  const toolBlocked = (server: PlatformServer) =>
    selectors.some(
      selector => serverOf(selector) === server && own(selector) === 'Block',
    );
  // A tool of an open server known to stay usable: its own setting is not
  // a Block.
  const toolKeptOn = (server: PlatformServer) =>
    selectors.some(selector => {
      const setting = own(selector);
      return (
        serverOf(selector) === server &&
        setting !== undefined &&
        setting !== 'Block'
      );
    });
  const uncertain = (server: PlatformServer) =>
    toolBlocked(server) && !toolKeptOn(server);
  if (open.length > 0 && open.every(uncertain) && tools.length === 0) {
    return result('unknown');
  }
  if (presets.length > 0 && (presetSetting ?? defaultApproval) !== 'Block') {
    // An equally specific Block wins, so another preset's Block may close
    // platform tools it selects.
    if (others.some(preset => own(preset) === 'Block')) {
      return result('unknown');
    }
    const blocked = [
      ...platformServers
        .filter(server => own(`server:${server.name}`) === 'Block')
        .map(server => `server:${server.name}`),
      ...selectors.filter(
        selector =>
          serverOf(selector) !== undefined && own(selector) === 'Block',
      ),
    ];
    // Likewise, tool settings may reopen every tool of a Blocked server.
    if (
      platformServers.some(
        server =>
          own(`server:${server.name}`) === 'Block' &&
          selectors.some(
            selector =>
              serverOf(selector) === server &&
              own(selector) !== undefined &&
              own(selector) !== 'Block',
          ),
      )
    ) {
      return result('unknown');
    }
    if (blocked.length === 0) {
      return result(presets.includes('preset:full') ? 'full' : 'on');
    }
    return open.length === 0 && tools.length === 0
      ? result('off')
      : result('partial', [], blocked);
  }
  // Without the covering presets' own Block, another preset whose setting is
  // not a Block may select platform tools.
  if (
    presetSetting !== 'Block' &&
    others.some(preset => (own(preset) ?? defaultApproval) !== 'Block')
  ) {
    return result('unknown');
  }
  // Another preset's Block outranks a selector with no setting of its own, so
  // an exception stands only where a server: or tool: entry sets it.
  if (
    others.some(preset => own(preset) === 'Block') &&
    (open.some(server => own(`server:${server.name}`) === undefined) ||
      tools.some(
        tool =>
          own(tool) === undefined &&
          own(`server:${serverOf(tool)!.name}`) === undefined,
      ))
  ) {
    return result('unknown');
  }
  // A server named as still selected must be known to keep a tool.
  if (open.some(uncertain)) {
    return result('unknown');
  }
  const exceptions = [...open.map(server => `server:${server.name}`), ...tools];
  return exceptions.length > 0 ? result('partial', exceptions) : result('off');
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
