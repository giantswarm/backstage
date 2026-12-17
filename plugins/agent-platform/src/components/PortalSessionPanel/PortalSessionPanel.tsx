import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Alert, Button, Flex, Text } from '@backstage/ui';
import { makeStyles, useMediaQuery } from '@material-ui/core';
import { Progress } from '@backstage/core-components';
import type { AgentSessionPanelRequest } from '@giantswarm/backstage-plugin-agent-platform-react';
import {
  SHELL_SIDE_PANEL_INSET,
  usePhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react';

import type { AgentSessionPanel } from '../../apis/AgentSessionPanel';
import { useAgentAvatarUrl } from '../../hooks/useAgentAvatarUrl';
import {
  useCreateSession,
  SessionStartCancelledError,
} from '../../hooks/useCreateSession';
import { usePortalAssistant } from '../../hooks/usePortalAssistant';
import { AgentPlatformCookieAuth } from '../AgentPlatformCookieAuth';
import type { AgentRow } from '../AgentsDataProvider';
import { AgentsDataProvider } from '../AgentsDataProvider';
import { ModelConfigsProvider } from '../ModelConfigsProvider';
import { OrganizationDirectoryProvider } from '../OrganizationDirectoryProvider';
import { QueryClientProvider } from '../QueryClientProvider';
import { newFirstMessage, type FirstMessage } from '../../lib/firstMessages';
import { SessionPanelConversation } from '../SessionPanelConversation';
import {
  useSidePanelWidth,
  SessionSidePanel,
  useSidePanelSlot,
} from '../SessionSidePanel';

/**
 * From this window width the panel docks beside the page: the rail and the
 * panel leave the page about 640px. Narrower, it covers the screen.
 */
const DOCKED_QUERY = '(min-width: 1280px)';

const useStyles = makeStyles(theme => ({
  status: {
    padding: theme.spacing(2),
  },
}));

/**
 * A request the panel was opened with, numbered so each one starts afresh,
 * with the first message its session gets, made once per click.
 */
type OpenRequest = AgentSessionPanelRequest & {
  key: number;
  firstMessage: FirstMessage;
};

/**
 * Whether the document is on a page of the Agent Platform shell: the app's
 * `AgentShellThemeRoot` marks the document's root with `data-agent-shell`
 * there, and only there.
 */
function useShellDocument(): boolean {
  const read = () => document.documentElement.hasAttribute('data-agent-shell');
  const [inShell, setInShell] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setInShell(read()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-agent-shell'],
    });
    setInShell(read());
    return () => observer.disconnect();
  }, []);
  return inShell;
}

/**
 * The session panel the shell's "Inspect with AI" and "Troubleshoot with AI"
 * buttons open (`AgentPromptButton`, through `agentSessionPanelApiRef`).
 *
<<<<<<< HEAD
 * Mounted once, by the app's layout (through `SessionPanelGate`), inside the
 * shell's providers, so its times are local and shared components behave as
 * on the shell's pages, and outside the routes, so moving to another page
 * leaves it, and its session, where they are. It loads nothing until a button that can open it is on
=======
 * Mounted once, at the app's root (`app-root-element:agent-platform/session-panel`,
 * through `SessionPanelGate`), outside the routes, so moving to another page leaves it, and its session,
 * where they are. It loads nothing until a button that can open it is on
>>>>>>> origin/main
 * screen; from then it works out its agent (`usePortalAssistant`) and tells
 * the buttons whether to show. A click starts a new session with the page's
 * prompt and shows it here, as the create-agent assist does; a later click
 * starts another. Closing only hides it. On a classic page it is not shown.
 */
export function PortalSessionPanel({ panel }: { panel: AgentSessionPanel }) {
  const interested = useSyncExternalStore(
    panel.subscribeInterest,
    panel.hasInterest,
  );
  const [request, setRequest] = useState<OpenRequest>();
  const [isOpen, setOpen] = useState(false);
  // Where focus goes back to on closing: the button that opened the panel,
  // while it is still on the page.
  const opener = useRef<HTMLElement | null>(null);

  useEffect(
    () =>
      panel.registerOpener(next => {
        opener.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const firstMessage = newFirstMessage(next.prompt);
        setRequest(previous => ({
          ...next,
          key: (previous?.key ?? 0) + 1,
          firstMessage,
        }));
        setOpen(true);
      }),
    [panel],
  );

  const handleClose = useCallback(() => setOpen(false), []);

  // In an effect, after the panel's own effects have lifted a modal's `inert`
  // off the page, which would otherwise refuse the focus.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !isOpen && opener.current?.isConnected) {
      opener.current.focus();
    }
    wasOpen.current = isOpen;
  }, [isOpen]);

  if (!interested && !request) {
    return null;
  }
  return (
    <QueryClientProvider>
      <OrganizationDirectoryProvider>
        <ModelConfigsProvider>
          <AgentsDataProvider>
            <PanelController
              panel={panel}
              request={request}
              isOpen={isOpen}
              onClose={handleClose}
            />
          </AgentsDataProvider>
        </ModelConfigsProvider>
      </OrganizationDirectoryProvider>
    </QueryClientProvider>
  );
}

function PanelController({
  panel,
  request,
  isOpen,
  onClose,
}: {
  panel: AgentSessionPanel;
  request: OpenRequest | undefined;
  isOpen: boolean;
  onClose: () => void;
}) {
  const { agent, availability } = usePortalAssistant();
  useEffect(() => {
    panel.setAvailability(availability);
  }, [panel, availability]);
  // Back to not known when the panel stops working it out, so a button that
  // comes later waits for the answer instead of reading a stale one.
  useEffect(() => () => panel.setAvailability('unknown'), [panel]);

  // Each request with the agent it was made under, taken once: a session
  // that is running stays, with its agent, whatever the resolution says
  // later (the agent redeploying, a refetch, a changed config), and is never
  // started again on its own.
  const [run, setRun] = useState<{ request: OpenRequest; agent: AgentRow }>();
  useEffect(() => {
    if (request && agent && request.key !== run?.request.key) {
      setRun({ request, agent });
    }
  }, [request, agent, run]);

  if (!run) {
    return null;
  }
  return (
    <PanelSession
      key={run.request.key}
      agent={run.agent}
      request={run.request}
      isOpen={isOpen}
      onClose={onClose}
    />
  );
}

function PanelSession({
  agent,
  request,
  isOpen,
  onClose,
}: {
  agent: AgentRow;
  request: OpenRequest;
  isOpen: boolean;
  onClose: () => void;
}) {
  const classes = useStyles();
  const creation = useCreateSession('sessionPanel');
  const [sessionId, setSessionId] = useState<string>();
  // Cancel on the public-agent notice: nothing to wait for, so the panel
  // closes, and offers the start again should it show.
  const [cancelled, setCancelled] = useState(false);

  const { createSession } = creation;
  const start = useCallback(() => {
    setCancelled(false);
    createSession({ agent, prompt: request.prompt, title: request.title })
      .then(setSessionId)
      .catch(error => {
        if (error instanceof SessionStartCancelledError) {
          setCancelled(true);
          onClose();
        }
        // Any other failure is shown from the hook's `error`, with Try again.
      });
  }, [createSession, agent, request.prompt, request.title, onClose]);

  // Once per request: the panel was opened in order to start it.
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      start();
    }
  }, [start]);

  const inShell = useShellDocument();
  const isPhone = usePhoneLayout();
  const wide = useMediaQuery(DOCKED_QUERY, { noSsr: true });
  const docked = wide && !isPhone;
  // One side panel at a time (the create-agent assist is another): this one
  // hides, keeping its session, while a later one is open.
  const isShown = useSidePanelSlot(isOpen && inShell, request.key);

  // The shell's content region keeps clear of the docked panel, following
  // its width live while its edge is dragged.
  const { width: panelWidth } = useSidePanelWidth();
  const insetShown = isShown && docked;
  useEffect(() => {
    if (!insetShown) {
      return undefined;
    }
    document.documentElement.style.setProperty(
      SHELL_SIDE_PANEL_INSET,
      `${panelWidth}px`,
    );
    return undefined;
  }, [insetShown, panelWidth]);
  useEffect(() => {
    if (!insetShown) {
      return undefined;
    }
    return () => {
      document.documentElement.style.removeProperty(SHELL_SIDE_PANEL_INSET);
    };
  }, [insetShown]);

  const buildAvatarUrl = useAgentAvatarUrl();
  const avatarUrl = buildAvatarUrl(agent.installation, agent.technicalName, {
    size: 48,
  });

  let body;
  if (sessionId) {
    body = (
      <SessionPanelConversation
        installation={agent.installation}
        sessionId={sessionId}
        agent={{ namespace: agent.namespace, name: agent.technicalName }}
        agentName={agent.name}
        agentAvatarUrl={avatarUrl}
        firstMessage={request.firstMessage}
      />
    );
  } else if (cancelled) {
    body = (
      <Flex direction="column" gap="3" className={classes.status}>
        <Text variant="body-medium">The session was not started.</Text>
        <div>
          <Button variant="secondary" onPress={start}>
            Start session
          </Button>
        </div>
      </Flex>
    );
  } else if (creation.error) {
    body = (
      <Flex direction="column" gap="3" className={classes.status}>
        <Alert
          status="danger"
          title="The session could not be started"
          description={creation.error.message}
        />
        <div>
          <Button
            variant="secondary"
            onPress={start}
            loading={creation.isCreating}
          >
            Try again
          </Button>
        </div>
      </Flex>
    );
  } else {
    body = (
      <Flex direction="column" gap="2" className={classes.status}>
        <Text variant="body-medium">Starting a session with {agent.name}…</Text>
        <Progress aria-label={`Starting a session with ${agent.name}`} />
      </Flex>
    );
  }

  return (
    <SessionSidePanel
      isOpen={isShown}
      onClose={onClose}
      docked={docked}
      label={`Session with ${agent.name}`}
      agentName={agent.name}
      agentAvatarUrl={avatarUrl}
      description="Stays open while you move around the portal."
      closeLabel="Close session panel"
    >
      {/* The cookie the avatars load with: its wait and its failure show in
          the panel, where the session is. */}
      <AgentPlatformCookieAuth>{body}</AgentPlatformCookieAuth>
    </SessionSidePanel>
  );
}
