import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  EmptyStateCard,
  PHONE_MEDIA,
  ShellDocumentTitle,
  UnreachableInstallationsAlert,
} from '@giantswarm/backstage-plugin-ui-react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import {
  identityApiRef,
  useApi,
  useRouteRef,
} from '@backstage/frontend-plugin-api';
import { Alert, Box, ButtonIcon, Container, Flex, Text } from '@backstage/ui';
import CloseIcon from '@material-ui/icons/Close';
import {
  ALL_INSTALLATIONS,
  InventoryFailureGate,
  useInstallationInventory,
  useInstallations,
} from '@giantswarm/backstage-plugin-gs-react';

import { makeStyles } from '@material-ui/core/styles';

import { useFavoriteAgentIds } from '../../hooks/useFavoriteAgents';
import { useDefaultAgentIds } from '../../hooks/useAgentManager';
import { useAgentManagerAgents } from '../../hooks/useAgentManagerAgents';
import { useLinkedPrompt } from '../../hooks/useLinkedPrompt';
import {
  type LinkedAgent,
  NEW_SESSION_AGENT_PARAM,
  resolveLinkedAgent,
  shownLinkedAgentRef,
} from '../../lib/newSessionLink';
import { recentAgents } from '../../lib/recentAgents';
import { agentDetailRouteRef, sessionDetailRouteRef } from '../../routes';
import { AgentReachLine } from '../AgentReachLine';
import {
  blockedDefaultAgents,
  defaultAgentsToRead,
  DefaultAgentsBlockedAlert,
} from '../DefaultAgentsBlockedAlert';
import { SESSION_NAME_MAX_LENGTH } from '../SessionDetailPage/SessionRenameDialog';
import { AgentPlatformCookieAuth } from '../AgentPlatformCookieAuth';
import {
  AgentsDataProvider,
  useAgents,
  type AgentRow,
} from '../AgentsDataProvider';
import { ModelConfigsProvider } from '../ModelConfigsProvider';
import {
  isStartableAgent,
  type NewSessionComposerFooterContext,
  type NewSessionComposerPickerAction,
} from '../NewSessionComposer';
import { RecentAgentChips } from '../RecentAgentChips';
import { QueryClientProvider } from '../QueryClientProvider';
import { ServingProvider } from '../ServingProvider';
import { SessionsDataProvider, useSessions } from '../SessionsDataProvider';
import { SlackPromoBanner } from '../SlackPromoBanner';
import { InstallAppBanner } from '../InstallAppBanner';
import { NEW_SESSION_DRAFT_NAME, StartNewSession } from '../StartNewSession';
import { greeting } from './helpers';
import { OrganizationDirectoryProvider } from '../OrganizationDirectoryProvider';

const UsagePrefetch = lazy(() =>
  import('../UsagePrefetch').then(module => ({
    default: module.UsagePrefetch,
  })),
);

const useStyles = makeStyles({
  /**
   * Centers the whole new-session block in the content area, vertically and
   * horizontally, as the prototype's Main artboard does. The height is the
   * viewport less the mobile bottom bar (`--agent-shell-mobile-bar-height` is
   * 0px on desktop and 56px + the home-indicator inset at phone width —
   * agent-shell.css owns it), so the centered block never hides behind the
   * bar. `min-height`, not `height`: content taller than the viewport pushes
   * the page into normal scrolling instead of clipping at the top.
   */
  centered: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    minHeight: 'calc(100dvh - var(--agent-shell-mobile-bar-height, 0px))',
    // JSS puts the fallback first, so browsers without dvh keep vh.
    fallbacks: {
      minHeight: 'calc(100vh - var(--agent-shell-mobile-bar-height, 0px))',
    },
  },
  /**
   * Under the composer: the recent agents, or the reach line once an agent is
   * chosen, or nothing while the agents are checked. The space is the recent
   * agents' (their label and one row of chips; on a phone the chips take two
   * lines of name) whichever shows, so the centered block keeps its height
   * and the composer does not move when one replaces another.
   */
  footer: {
    minHeight: 57,
    [PHONE_MEDIA]: {
      minHeight: 97,
    },
  },
  /**
   * What stands under the composer and can arrive after it (warnings,
   * banners) hangs below the centered block instead of being centered with
   * it, so it never moves the greeting and the composer when it shows. It
   * still scrolls into view: overflow below is part of the page.
   */
  below: {
    height: 0,
  },
  /**
   * The page's own bottom padding only follows in-flow content, so what hangs
   * below brings its own: the page's gutter, and the mobile bottom bar's
   * height (0px on desktop), so the last banner is never flush with the end
   * of the page or under the bar.
   */
  belowContent: {
    paddingBottom:
      'calc(var(--bui-space-6) + var(--agent-shell-mobile-bar-height, 0px))',
  },
});

function useDisplayName(): string | undefined {
  const identityApi = useApi(identityApiRef);
  const [displayName, setDisplayName] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    identityApi
      .getProfileInfo()
      .then(info => {
        if (!cancelled) {
          setDisplayName(info.displayName);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [identityApi]);
  return displayName;
}

/**
 * The field's placeholder: once an agent is chosen it names it; before that
 * the artboard's "Then …" says the field is step two of the sequence the
 * picker starts.
 */
function promptPlaceholder(agent: AgentRow | undefined): string {
  return agent
    ? `What can ${agent.name} help you with?`
    : 'Then type your message here.';
}

/**
 * Beside the picker: only the reminder that the agent is required. The model
 * chip that used to stand here is deliberately gone from this surface — the
 * model is the agent detail page's information, not a decision made while
 * starting a session.
 */
function pickerAccessory(agent: AgentRow | undefined) {
  return agent ? null : (
    <Text variant="body-small" color="secondary">
      Required to start
    </Text>
  );
}

/**
 * Before the picker, which heads the composer: an instruction, not a noun, so
 * it reads as a required step with and without a remembered agent selected.
 */
function pickerLabel(): string {
  return 'Select agent';
}

/**
 * Why the agent a link names is not selected, by cause; `undefined` when
 * there is nothing to say.
 */
function linkedAgentProblem(
  linked: LinkedAgent<AgentRow>,
  ref: string,
  {
    unreachableInstallations,
    kagentSwitchedOff,
    scope,
  }: {
    unreachableInstallations: string[];
    kagentSwitchedOff: string[];
    scope: string;
  },
): ReactNode {
  const shown = shownLinkedAgentRef(ref);
  const named = shown ? <code>{shown}</code> : undefined;
  switch (linked.status) {
    case 'found':
      return undefined;
    case 'unavailable':
      return `${linked.agent.name} cannot start sessions right now.`;
    case 'ambiguous':
      return <>More than one environment has the agent {named}; choose one.</>;
    case 'missing':
    default: {
      const { installation } = linked;
      if (installation && unreachableInstallations.includes(installation)) {
        return `The linked agent is on ${installation}, which cannot be reached right now.`;
      }
      if (installation && kagentSwitchedOff.includes(installation)) {
        return `The linked agent is on ${installation}, which is switched off in Cluster access.`;
      }
      if (
        installation &&
        scope !== ALL_INSTALLATIONS &&
        scope !== installation
      ) {
        return `The linked agent is on ${installation}, outside the environment selected.`;
      }
      return named ? (
        <>No agent {named} was found.</>
      ) : (
        'The agent the link names was not found.'
      );
    }
  }
}

export type AgentPlatformHomeProps = {
  /**
   * Where "Manage agents", the agent picker's last entry, leads; the entry is
   * left out without one.
   */
  manageAgentsHref?: string;
};

function AgentPlatformHomeContent({
  manageAgentsHref,
}: AgentPlatformHomeProps) {
  const classes = useStyles();
  const displayName = useDisplayName();
  const {
    rows: agents,
    scope,
    isLoading,
    isLoadingMore,
    unreachableInstallations,
    kagentSwitchedOff,
    inventoryFailure,
  } = useAgents();
  // Every installation the portal knows, in scope or not, read or not: a link
  // naming one of them is never matched on another.
  const { installations: configuredInstallations, isLoading: isLoadingConfig } =
    useInstallations();
  const knownInstallations = useMemo(
    () => configuredInstallations.map(installation => installation.name),
    [configuredInstallations],
  );
  const { refresh: refreshInventory } = useInstallationInventory();
  const { rows: sessions } = useSessions();
  const [selectedAgent, setSelectedAgent] = useState<AgentRow>();
  const navigate = useNavigate();
  // `#prompt=` prefills the prompt; the person still starts the session.
  const linkedPrompt = useLinkedPrompt();
  // `?agent=<id>` (a "New session" link from elsewhere, e.g. Customize →
  // Agents, or one an agent wrote) preselects that agent, when it is one that
  // can be started.
  const [searchParams] = useSearchParams();
  const requestedAgentId = searchParams.get(NEW_SESSION_AGENT_PARAM);
  const linked = useMemo(
    () =>
      requestedAgentId && !isLoadingConfig
        ? resolveLinkedAgent(
            agents,
            requestedAgentId,
            isStartableAgent,
            knownInstallations,
          )
        : undefined,
    [agents, requestedAgentId, isLoadingConfig, knownInstallations],
  );
  const requestedAgent = linked?.status === 'found' ? linked.agent : undefined;
  // More installations are still read, so the linked agent may yet arrive.
  const isLoadingAgents = isLoading || isLoadingMore || isLoadingConfig;
  const linkedAgentPending =
    Boolean(requestedAgentId) && !requestedAgent && isLoadingAgents;
  // The link the person picked an agent or closed the notice under: that
  // answers the notice of that link only, not one followed later in the
  // same tab.
  const link = `${linkedPrompt.key}|${requestedAgentId ?? ''}`;
  const linkRef = useRef(link);
  linkRef.current = link;
  const [answeredUnder, setAnsweredUnder] = useState<string>();
  const onSelectedAgentChange = useCallback(
    (agent: AgentRow | undefined, selection: { byPerson: boolean }) => {
      setSelectedAgent(agent);
      if (selection.byPerson) {
        setAnsweredUnder(linkRef.current);
      }
    },
    [],
  );
  // A linked agent that cannot be selected is said, once every installation
  // has answered, until the person picks another agent or closes the notice.
  // (A pick of the agent already selected is not reported by the picker.)
  const linkedNotice =
    linked && requestedAgentId && !isLoadingAgents && answeredUnder !== link
      ? linkedAgentProblem(linked, requestedAgentId, {
          unreachableInstallations,
          kagentSwitchedOff,
          scope,
        })
      : undefined;
  // The installation's default agent, as agent-manager names it: preselected
  // when nothing else is, and listed first. The home installation's wins.
  // An installation whose agents are still being checked counts already, so
  // its default is not preceded by another one's that the check then replaces
  // in front of the person.
  const startableInstallations = useMemo(
    () => [
      ...new Set(
        agents
          .filter(
            agent =>
              isStartableAgent(agent) ||
              (agent.readiness === 'ready' && agent.isSessionPending),
          )
          .map(agent => agent.installation),
      ),
    ],
    [agents],
  );
  const defaultAgentIds = useDefaultAgentIds(startableInstallations);
  const defaultAgent = useMemo(
    () =>
      agents.find(
        agent => defaultAgentIds.has(agent.id) && isStartableAgent(agent),
      ),
    [agents, defaultAgentIds],
  );
  // The default agents that cannot start: the picker only says each is
  // unavailable, and they share one display name, so the alert names their
  // environments and namespaces. Only an environment with an agent that is
  // not ready can hold one, so only those are asked for their default agent.
  const unreadyInstallations = useMemo(
    () => [
      ...new Set(
        agents
          .filter(agent => agent.readiness !== 'ready')
          .map(agent => agent.installation),
      ),
    ],
    [agents],
  );
  const unreadyDefaultIds = useDefaultAgentIds(unreadyInstallations, {
    everywhere: true,
  });
  const managedToRead = useMemo(
    () =>
      defaultAgentsToRead(agents, unreadyDefaultIds).map(agent => ({
        installation: agent.installation,
        namespace: agent.namespace,
        name: agent.technicalName,
      })),
    [agents, unreadyDefaultIds],
  );
  const managedReadings = useAgentManagerAgents(managedToRead);
  const blockedDefaults = useMemo(
    () => blockedDefaultAgents(agents, unreadyDefaultIds, managedReadings),
    [agents, unreadyDefaultIds, managedReadings],
  );
  // The composer's pick, only while it can still be started: it reports a
  // pick, never that the agent left the offer (its installation turned out
  // not to start sessions as the person, or it stopped being ready).
  const startingWith = useMemo(
    () =>
      selectedAgent &&
      agents.some(
        agent => agent.id === selectedAgent.id && isStartableAgent(agent),
      )
        ? selectedAgent
        : undefined,
    [agents, selectedAgent],
  );
  const recent = useMemo(
    () => recentAgents(sessions, agents),
    [sessions, agents],
  );
  const recentAgentIds = useMemo(() => recent.map(agent => agent.id), [recent]);
  // Starred on Customize → Agents.
  const favoriteAgentIds = useFavoriteAgentIds();
  const agentDetailRoute = useRouteRef(agentDetailRouteRef);

  // The chips stand in for a choice not yet made; once an agent is chosen the
  // line says what it can reach.
  const renderFooter = useCallback(
    ({
      selectedAgent: agent,
      selectAgent,
    }: NewSessionComposerFooterContext) => (
      <Flex
        direction="column"
        align="center"
        gap="3"
        mt="2"
        className={classes.footer}
      >
        {agent ? (
          <AgentReachLine
            toolset={agent.toolset}
            installation={agent.installation}
            // The agent page's Tools view lists every tool by id.
            toolsHref={
              agentDetailRoute
                ? `${agentDetailRoute({
                    installation: agent.installation,
                    namespace: agent.namespace,
                    name: agent.technicalName,
                  })}/tools`
                : undefined
            }
          />
        ) : (
          <RecentAgentChips agents={recent} onPick={selectAgent} />
        )}
      </Flex>
    ),
    [recent, agentDetailRoute, classes.footer],
  );
  const manageAgents = useMemo<NewSessionComposerPickerAction | undefined>(
    () =>
      manageAgentsHref
        ? { label: 'Manage agents', onAction: () => navigate(manageAgentsHref) }
        : undefined,
    [manageAgentsHref, navigate],
  );

  return (
    // `mb="0"`: bui's Container adds a bottom margin of its own, which made
    // the page ~32px taller than the view it centres in — a scroll for
    // nothing, on every phone (T22 P6).
    <Container py="6" mb="0" className={classes.centered}>
      <Box maxWidth="720px" mx="auto" width="100%">
        <Flex direction="column" gap="6">
          <Flex direction="column" align="center" gap="2">
            <Text as="h1" variant="title-medium">
              {greeting(new Date(), displayName)}
            </Text>
            <Text as="p" variant="body-medium" color="secondary">
              {startingWith
                ? `You're starting a session with ${startingWith.name}.`
                : 'Choose an agent, then say what you need.'}
            </Text>
          </Flex>
          {linkedNotice && (
            <Alert
              status="warning"
              icon
              title="The linked agent is not selected"
              customActions={
                <ButtonIcon
                  variant="tertiary"
                  size="small"
                  icon={<CloseIcon fontSize="small" />}
                  aria-label="Close"
                  onPress={() => setAnsweredUnder(link)}
                />
              }
              description={
                <>
                  {linkedNotice}{' '}
                  {startingWith
                    ? `${startingWith.name} is selected instead.`
                    : 'Choose an agent to start.'}
                </>
              }
            />
          )}
          <StartNewSession
            // A link followed while the page is open starts the composer over
            // from its prompt.
            key={linkedPrompt.key}
            linkedPrompt={linkedPrompt.prompt}
            linkedAgentPending={linkedAgentPending}
            suggestedAgent={defaultAgent}
            entryPoint="home"
            layout="standalone"
            // An unsent prompt outlives a reload or a sign-in that leaves the
            // page (giantswarm/giantswarm#39043).
            draftName={NEW_SESSION_DRAFT_NAME}
            // The rename dialog's bound, less the ellipsis a clipped title
            // ends in.
            titleMaxLength={SESSION_NAME_MAX_LENGTH - 1}
            composerProps={{
              // The agent is unmistakably the first step: the picker carries
              // the accent ring and the prompt field waits, per the artboard.
              agentFirst: true,
              // Picker-first, as the Main artboard draws it: the agent row
              // heads the box and the message follows under it.
              pickerPlacement: 'top',
              pickerLabel,
              defaultAgent: requestedAgent,
              defaultOverridesTyping: Boolean(requestedAgent),
              showUnavailable: true,
              groupByNamespace: true,
              recentAgentIds,
              favoriteAgentIds,
              leadingAgentId: defaultAgent?.id,
              pickerPlaceholder: 'Choose an agent',
              pickerFooterAction: manageAgents,
              promptPlaceholder,
              renderPickerAccessory: pickerAccessory,
              renderFooter,
              onSelectedAgentChange,
            }}
          />
          <div className={classes.below}>
            <Flex direction="column" gap="6" className={classes.belowContent}>
              <DefaultAgentsBlockedAlert blocked={blockedDefaults} />
              {/* The Main artboard's order: composer (recent agents or reach
              line under it), then the Slack banner. The read warnings stand
              between the two only when they have something to say — they
              render nothing otherwise — and they belong under the composer,
              whose empty state points at "the warning below". */}
              {/* The failure Customize › Agents explains, from the same value:
              the one the composer's silence leaves to it. */}
              {inventoryFailure && (
                <InventoryFailureGate
                  failure={inventoryFailure}
                  onRetry={refreshInventory}
                  context="Which environments run kagent is read through their Kubernetes API."
                />
              )}
              <UnreachableInstallationsAlert
                installations={unreachableInstallations}
                resourceName="agents"
                isLoading={isLoading}
              />
              {/* Phones only, and only where the portal can be installed. */}
              <InstallAppBanner />
              <SlackPromoBanner />
            </Flex>
          </div>
        </Flex>
      </Box>
    </Container>
  );
}

/**
 * The home page of the Agent Platform shell: a greeting, and the composer that
 * starts a new session, with the person's recent agents one press away.
 *
 * Mounts the same providers as the Sessions tab, so the composer's agent
 * picker, avatars and model-serving warning behave as they do there and share
 * its query cache.
 */
export function AgentPlatformHome({
  manageAgentsHref,
}: AgentPlatformHomeProps) {
  const sessionDetailRoute = useRouteRef(sessionDetailRouteRef);

  if (!sessionDetailRoute) {
    return (
      <EmptyStateCard
        title="Agent Platform is not enabled"
        description="Sessions need it enabled on this portal."
      />
    );
  }

  return (
    <AgentPlatformCookieAuth>
      {/* The rail names this screen "New session"; titled like the section's
          tabs ("Sessions · Agent Platform"), so arriving here from another
          page never keeps that page's title (live round 2, R5). */}
      <ShellDocumentTitle title="New session" />
      <QueryClientProvider>
        <OrganizationDirectoryProvider>
          <ModelConfigsProvider>
            <ServingProvider>
              <AgentsDataProvider>
                <SessionsDataProvider>
                  <AgentPlatformHomeContent
                    manageAgentsHref={manageAgentsHref}
                  />
                </SessionsDataProvider>
                {/* Reads the Usage screen's Cost tab ahead, after the
                    home page's own reads, so its first view opens from
                    the cache. Renders nothing. */}
                <Suspense fallback={null}>
                  <UsagePrefetch />
                </Suspense>
              </AgentsDataProvider>
            </ServingProvider>
          </ModelConfigsProvider>
        </OrganizationDirectoryProvider>
      </QueryClientProvider>
    </AgentPlatformCookieAuth>
  );
}
