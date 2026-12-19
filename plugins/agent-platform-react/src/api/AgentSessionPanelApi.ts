import { createApiRef } from '@backstage/core-plugin-api';

/** What a page asks the session panel to start. */
export type AgentSessionPanelRequest = {
  /** The session's first message, sent as soon as the session exists. */
  prompt: string;
  /**
   * The session's title, where the prompt would title it badly: a prompt the
   * portal wrote opens with its framing, not with its subject.
   */
  title?: string;
};

/**
 * Whether the panel can start a session: `unknown` while the agent it would
 * start one with is still being worked out, `unavailable` when there is none
 * (no `agentPlatform.metaAgents.portalAssistant`, and no default agent), or
 * none a session can start with from this portal.
 */
export type AgentSessionPanelAvailability =
  'unknown' | 'available' | 'unavailable';

/**
 * The Agent Platform's session panel: a side panel, mounted once for the whole
 * app, that runs an agent platform session beside whatever page the person is
 * on and stays open, with its session, while they move around the portal.
 *
 * The agent-platform plugin provides it (`api:agent-platform/session-panel`);
 * other plugins open it with {@link AgentPromptButton}, or through this API.
 */
export interface AgentSessionPanelApi {
  /** Starts a new session with the request's prompt and shows it in the panel. */
  open(request: AgentSessionPanelRequest): void;
  /** The panel's availability, as {@link subscribe} reports its changes. */
  getAvailability(): AgentSessionPanelAvailability;
  /**
   * Calls `listener` whenever the availability changes. While anything is
   * subscribed, the panel works out its availability; with no subscriber it
   * does nothing, so pages without a button that opens it cost nothing.
   */
  subscribe(listener: () => void): () => void;
}

export const agentSessionPanelApiRef = createApiRef<AgentSessionPanelApi>({
  id: 'plugin.agent-platform.session-panel',
});
