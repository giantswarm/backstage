import type {
  AgentSessionPanelApi,
  AgentSessionPanelAvailability,
  AgentSessionPanelRequest,
} from '@giantswarm/backstage-plugin-agent-platform-react';

type Listener = () => void;

/**
 * The session panel's API (`api:agent-platform/session-panel`): the meeting
 * point between the buttons that open the panel, anywhere in the app, and the
 * panel itself, mounted once at the app's root (`PortalSessionPanel`).
 *
 * The buttons subscribe to the availability; the panel watches whether any
 * button is subscribed ({@link hasInterest}) and only then works out its
 * agent, so pages without such a button load nothing for it. The panel
 * registers the opener; a request made before it has is kept and handed to
 * it when it does.
 */
export class AgentSessionPanel implements AgentSessionPanelApi {
  private availability: AgentSessionPanelAvailability = 'unknown';
  private readonly listeners = new Set<Listener>();
  private readonly interestListeners = new Set<Listener>();
  private opener: ((request: AgentSessionPanelRequest) => void) | undefined;
  private queued: AgentSessionPanelRequest | undefined;

  open = (request: AgentSessionPanelRequest): void => {
    if (this.opener) {
      this.opener(request);
    } else {
      this.queued = request;
    }
  };

  getAvailability = (): AgentSessionPanelAvailability => this.availability;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      this.interestListeners.forEach(notify => notify());
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.interestListeners.forEach(notify => notify());
      }
    };
  };

  /** Whether any button is subscribed to the availability. For the panel. */
  hasInterest = (): boolean => this.listeners.size > 0;

  /** Calls `listener` when {@link hasInterest} changes. For the panel. */
  subscribeInterest = (listener: Listener): (() => void) => {
    this.interestListeners.add(listener);
    return () => {
      this.interestListeners.delete(listener);
    };
  };

  /** Sets the availability the buttons read. For the panel. */
  setAvailability(availability: AgentSessionPanelAvailability): void {
    if (availability === this.availability) {
      return;
    }
    this.availability = availability;
    this.listeners.forEach(notify => notify());
  }

  /** Registers the panel's opener; returns its unregistration. For the panel. */
  registerOpener(
    opener: (request: AgentSessionPanelRequest) => void,
  ): () => void {
    this.opener = opener;
    const queued = this.queued;
    this.queued = undefined;
    if (queued) {
      opener(queued);
    }
    return () => {
      if (this.opener === opener) {
        this.opener = undefined;
      }
    };
  }
}
