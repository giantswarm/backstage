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
 * - `full`: it selects every tool (`preset:full` with no Block anywhere, or
 *   implicit full access before agent chart 4.0), the platform's among them;
 * - `off`: it selects none of them, or Blocks the preset with no exception;
 * - `partial`: some platform tool is known to stay and some known to be out;
 * - `chat-only`: it binds no gateway (`preset:none`);
 * - `unknown`: the toolset could not be read, or the answer turns on what
 *   this page cannot read (another preset's members, a server's tool list).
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
export type PlatformServer = {
  name: string;
  toolNamePrefix: string;
  family?: string;
};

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
 * Every claim holds for every way the unreadable parts could fall. Where the
 * presets that cover the platform's tools are selected without a Block,
 * `blocked` names the platform servers and tools known to be out; where they
 * are not, `exceptions` names those known to stay.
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
  const covering = [PLATFORM_TOOLS_PRESET, 'preset:full'];
  const presets = covering.filter(preset => selectors.includes(preset));
  // Other presets (preset:read-only, an installation's own) may or may not
  // select a platform tool: this page does not know their members, so every
  // way they could fall is tried.
  const others = selectors.filter(
    selector =>
      selector.startsWith('preset:') &&
      selector !== 'preset:none' &&
      !covering.includes(selector),
  );
  if (others.length > 6) {
    return result('unknown');
  }
  // Every tool, the platform's and the rest, selected with no Block anywhere.
  if (
    selectors.includes('preset:full') &&
    (own('preset:full') ?? defaultApproval) !== 'Block' &&
    !(entries ?? []).some(entry => entrySetting(entry) === 'Block')
  ) {
    return result('full');
  }
  const tools = selectors.filter(selector => selector.startsWith('tool:'));
  const serversOf = (tool: string) =>
    platformServers.filter(server =>
      tool.startsWith(`tool:${server.toolNamePrefix}_`),
    );
  // A prefix several servers share (a family's) leaves a tool's server open.
  if (tools.some(tool => serversOf(tool).length > 1)) {
    return result('unknown');
  }
  // `server:` selects a server by its name or its family's, at one rank.
  const serverSelectors = (server: PlatformServer) =>
    [server.name, server.family]
      .filter((name): name is string => Boolean(name))
      .map(name => `server:${name}`);
  /**
   * Whether a platform tool of `server` (`tool`, where the toolset names it;
   * else any other) can be used, for every way the other presets could fall.
   */
  const outcomes = (server: PlatformServer, tool?: string) => {
    const toolSetting = tool ? own(tool) : undefined;
    if (toolSetting !== undefined) {
      return new Set([toolSetting !== 'Block']);
    }
    const serverSetting = strictest(...serverSelectors(server).map(own));
    const found = new Set<boolean>();
    for (let mask = 0; mask < 1 << others.length; mask++) {
      const selecting = others.filter((_, i) => mask & (1 << i));
      const selected =
        tool !== undefined ||
        presets.length > 0 ||
        selecting.length > 0 ||
        serverSelectors(server).some(selector => selectors.includes(selector));
      if (!selected) {
        found.add(false);
        continue;
      }
      const setting =
        serverSetting ??
        strictest(...presets.map(own), ...selecting.map(own)) ??
        defaultApproval;
      found.add(setting !== 'Block');
    }
    return found;
  };
  const certainly = (found: Set<boolean>, usable: boolean) =>
    found.size === 1 && found.has(usable);
  // Without the catalogue (read only where an entry needs it), one server
  // stands for all: only the presets and the default decide then.
  const servers: readonly PlatformServer[] =
    platformServers.length > 0
      ? platformServers
      : [{ name: '', toolNamePrefix: '' }];
  const named = (server: PlatformServer) =>
    tools.filter(tool => serversOf(tool)[0] === server);
  // The catalogue does not list a server's tools: a server is wholly in or
  // out only where its unnamed tools and every tool named under it are.
  const wholly = (server: PlatformServer, usable: boolean) =>
    certainly(outcomes(server), usable) &&
    named(server).every(tool => certainly(outcomes(server, tool), usable));
  const toolsCertainly = (usable: boolean) =>
    servers.flatMap(server =>
      wholly(server, usable)
        ? []
        : named(server).filter(tool =>
            certainly(outcomes(server, tool), usable),
          ),
    );
  if (servers.every(server => wholly(server, true))) {
    return result('on');
  }
  if (servers.every(server => wholly(server, false))) {
    return result('off');
  }
  const kept = [
    ...servers
      .filter(server => wholly(server, true))
      .map(server => `server:${server.name}`),
    ...toolsCertainly(true),
  ];
  const lost = [
    ...servers
      .filter(server => wholly(server, false))
      .map(server => `server:${server.name}`),
    ...toolsCertainly(false),
  ];
  // Partly on only with a tool known to stay and one known to be out.
  if (kept.length === 0 || lost.length === 0) {
    return result('unknown');
  }
  const presetOpen =
    presets.length > 0 &&
    (strictest(...presets.map(own)) ?? defaultApproval) !== 'Block';
  return presetOpen ? result('partial', [], lost) : result('partial', kept, []);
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
