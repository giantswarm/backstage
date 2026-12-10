import { useCallback, useMemo, useRef, useState } from 'react';
import { useApiHolder } from '@backstage/core-plugin-api';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  useTrackedMutation,
  type PortalEventAttributes,
} from '@giantswarm/backstage-plugin-analytics-react';
import { kagentApiRef } from '../apis';
import type { KagentApi } from '../apis/types';
import { WorkspaceManagerClient } from '../apis/WorkspaceManagerClient';
import { authorizationError } from '../lib/workspaceManager';
import { parseToolErrorCode } from '@giantswarm/backstage-plugin-gs-common';
import {
  AgentManagerError,
  AgentManagerNotConnectedError,
} from '../lib/agentManager';
import { tenantInSentence } from '../lib/tenants';
import type { AgentRow } from '../components/AgentsDataProvider';
import { sessionsQueryKey, sessionStatesQueryKey } from '../lib/queryKeys';
import { deriveSessionTitle } from '../lib/sessionTitle';
import { useAgentManagerClients } from './useAgentManager';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';
import { usePortalStartedRecorder } from './useSessionNotificationRecord';
import type { AgentPlace, OrganizationDirectory } from '../lib/organizations';
import { publicOwnerName, type PublicOwner } from '../lib/publicNamespaces';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import {
  usePublicAgentNotice,
  type ConfirmPublicAgent,
} from '../components/PublicAgentNotice';
import { toAgentIdentifier } from '../components/SessionsDataProvider/helpers';
import type { AgentManagerClient } from '../apis/AgentManagerClient';

/** What the composer submits: an agent, and the prompt to open the session with. */
export type NewSession = {
  agent: AgentRow;
  prompt: string;
  /**
   * What to title the session by, when the prompt would title it badly: a
   * prompt the portal wrote opens with its framing, not with the topic.
   * Derived from the prompt when absent.
   */
  title?: string;
  /**
   * The workspace on the agent's installation the session starts in, by
   * name; absent, the plain session.
   */
  workspace?: string;
  /**
   * The toolchains the session mounts, `name[@version]` each, where the
   * person changed the agent's defaults; an empty list mounts none. Absent,
   * the agent's default toolchains.
   */
  toolchains?: string[];
};

/**
 * One submission of the composer, with the idempotency key it was given.
 *
 * The key is minted **once per submission**, outside the mutation, so every
 * retry of that submission — the mutation's own, or the user pressing Start
 * again on the same prompt after a lost answer — carries the same one and
 * agent-manager answers the same session instead of creating a second.
 */
type NewSessionRequest = NewSession & {
  requestId: string;
  /**
   * Where the agent was found before the notice was decided, so the session
   * starts where it was checked; read again by the start otherwise.
   */
  place?: AgentPlace;
};

/**
 * The person chose Cancel on the notice before a public agent's first
 * session: nothing was started, nothing is reported, and the prompt stays
 * where it was typed. Every entry point already reads a rejected start as
 * "stay and show the hook's `error`", which this leaves unset.
 */
export class SessionStartCancelledError extends Error {
  readonly name = 'SessionStartCancelledError';
  constructor() {
    super('The session was not started.');
  }
}

/** Why a public agent cannot be started where no notice can be shown. */
export const PUBLIC_AGENT_NOTICE_MISSING =
  'This page cannot show the notice for a public agent of another organization, so the session was not started. Start it from the Sessions page or the agent’s page.';

/**
 * Whether the person has a session of the agent already, from the
 * installation's sessions as the sessions list reads them. Not known (no
 * kagent API, a failed read) counts as none, so the notice shows.
 */
async function hasSessionOf(
  queryClient: QueryClient,
  kagentApi: KagentApi | undefined,
  agent: AgentRow,
): Promise<boolean> {
  if (!kagentApi) {
    return false;
  }
  const agentId = toAgentIdentifier(agent.namespace, agent.technicalName);
  try {
    const sessions = await queryClient.fetchQuery({
      queryKey: sessionsQueryKey(agent.installation),
      queryFn: () => kagentApi.listSessions(agent.installation),
    });
    return sessions.some(session => session.agentId === agentId);
  } catch {
    return false;
  }
}

/**
 * The notice before a person's first session on a public agent of an
 * organization they are not a member of (security review SR1), decided from
 * the answers that place the start itself (`findPlace`, read now, not
 * from a page's snapshot): shown for an agent of a public namespace whose
 * organization the person is not known to be a member of, and with which
 * they have no session yet. Resolves with where the start goes, or rejects
 * with {@link SessionStartCancelledError} on Cancel. A failed read of where
 * the agent is fails the start with its reason: read again by the start, it
 * could place a public agent no notice was decided for.
 */
async function passNotice(
  client: AgentManagerClient,
  agent: AgentRow,
  confirm: ConfirmPublicAgent | undefined,
  hasSession: () => Promise<boolean>,
): Promise<AgentPlace> {
  const { place, owner } = await client.findPlace(agent.namespace);
  if (!owner || owner.member === true || (await hasSession())) {
    return place;
  }
  if (!confirm) {
    throw new Error(PUBLIC_AGENT_NOTICE_MISSING);
  }
  if (!(await confirm({ agent, owner }))) {
    throw new SessionStartCancelledError();
  }
  return place;
}

/** Where the person started the session from, as the analytics event says. */
export type SessionEntryPoint =
  PortalEventAttributes<'AgentPlatform.sessionStarted'>['entryPoint'];

export type UseCreateSessionOptions = {
  /** Passed to `deriveSessionTitle`; its default applies when absent. */
  titleMaxLength?: number;
};

/**
 * The controller's refusal of a session (`PermissionDenied`, which
 * agent-manager answers as `forbidden: kagent: …`) said as a refusal that
 * names the agent's tenant, not as a generic failure: the person may not use
 * that tenant's agents. Any other error as it is, a `forbidden` of another
 * origin (muster refusing the sandbox bind) included.
 */
function refusalNamingTenant(
  error: unknown,
  agent: AgentRow,
  directory: OrganizationDirectory,
  /** The platform's namespace on the agent's installation. */
  platform: string | undefined,
  /** The organization whose public namespace the agent is in, if it is. */
  publicOwner: PublicOwner | undefined,
): unknown {
  if (
    !(error instanceof AgentManagerError) ||
    error.code !== 'forbidden' ||
    !error.message.startsWith('kagent:')
  ) {
    return error;
  }
  if (publicOwner) {
    return new AgentManagerError(
      'forbidden',
      `You may not start a session with ${agent.name}: it is a public agent of the ${publicOwnerName(
        publicOwner,
      )} organization, and you are not among the people ${agent.installation} shares public agents with. Ask your platform team for access. (${error.message})`,
    );
  }
  return new AgentManagerError(
    'forbidden',
    `You may not start a session with ${agent.name}: it belongs to ${tenantInSentence(
      agent.namespace,
      directory,
      platform,
    )}, and you have no access to its agents on ${agent.installation}. Ask your platform team for the agent-platform:user role in its namespace. (${error.message})`,
  );
}

/**
 * Whether a failed start was answered: agent-manager (or the workspace
 * manager before it) refused it in its own words. Nothing is left behind by
 * such a start: a session kagent created for it was deleted again, which
 * spends its key at kagent ("request_id belongs to a deleted Session"), so
 * the next press is a new submission with a new key. Only a failure without
 * an answer (the network, a timeout, a sign-in) keeps the key, since the
 * session may have started.
 */
function startWasAnswered(error: unknown): boolean {
  if (error instanceof AgentManagerError) {
    return ![
      'unauthenticated',
      'auth_required',
      'backend_error',
      'unknown',
    ].includes(error.code);
  }
  return (
    error instanceof Error &&
    !(error instanceof AgentManagerNotConnectedError) &&
    parseToolErrorCode(error.message) !== undefined
  );
}

/**
 * Start a session with an agent: agent-manager's `start_session`, through
 * muster as the person, without a message — it creates the Session only.
 *
 * It is the only way a session starts, on every entry point, so every surface
 * passes the same checks. **Creating it says nothing to the agent.** The
 * prompt is sent separately, as an A2A turn on the new session: the session
 * detail page, which the caller navigates to with the prompt in hand, sends
 * it streamed and with the human-in-the-loop extension requested, as every
 * reply. See "Starting a session" in docs/agent-platform.md for why it is
 * split that way rather than done here.
 *
 * The installation is not a parameter: an agent's identity *is*
 * installation/namespace/name, so picking the agent picks the installation, and
 * taking both would let them disagree.
 *
 * A started session is recorded as **portal-started** in the person's
 * notification record (`usePortalStartedRecorder`): kagent's Session
 * names no surface that started it, so the portal says so itself, and the
 * Notification inbox reports a portal-started session's failures and
 * finished turns, which a session started from Slack reports in Slack.
 *
 * The title is derived here rather than by the caller so every entry point —
 * the sessions list, the agent detail page and the session detail page —
 * produces the same one; `entryPoint` only says which one it was.
 */
export function useCreateSession(
  entryPoint: SessionEntryPoint,
  { titleMaxLength }: UseCreateSessionOptions = {},
) {
  const musterApi = useMusterPluginApi();
  const agentManagerOf = useAgentManagerClients();
  const queryClient = useQueryClient();
  const markPortalStarted = usePortalStartedRecorder();
  const { directory, platformNamespaceOf, publicOwnerOf } =
    useOrganizationDirectory();
  const confirmPublicAgent = usePublicAgentNotice();
  const kagentApi = useApiHolder().get(kagentApiRef);
  // A failure before the start's own call (where the agent is could not be
  // read, the notice could not be shown), which the mutation's `error` does
  // not hold.
  const [noticeError, setNoticeError] = useState<Error | null>(null);
  // Where the agent is, and whether the notice shows, is being decided: the
  // start is under way though its call has not gone out.
  const [isDeciding, setDeciding] = useState(false);

  const mutation = useTrackedMutation({
    event: (_result, { workspace }: NewSessionRequest) => ({
      name: 'AgentPlatform.sessionStarted',
      attributes: { entryPoint, workspace: workspace ? 'picked' : 'none' },
    }),
    mutationFn: async ({
      agent,
      prompt,
      title,
      workspace,
      toolchains,
      requestId,
      place,
    }: NewSessionRequest) => {
      if (!musterApi || !agentManagerOf) {
        // agent-manager is reached through muster only; a portal without the
        // muster plugin has no way to start a session.
        throw new AgentManagerNotConnectedError(
          'agent-manager is reached through muster, and the muster plugin is not installed in this portal.',
        );
      }
      // kagent never titles a session, so one started untitled stays that way
      // in every list: a prompt with nothing to title it by starts nothing.
      const sessionName = deriveSessionTitle(title ?? prompt, titleMaxLength);
      if (!sessionName) {
        throw new Error('A session starts with a prompt; this one is empty.');
      }
      // The access check comes first and as the person: kagent admits a
      // Session on a workspace only with the grant it returns, which is
      // passed on and never kept. Refused or connect_required is thrown as
      // the error the composer shows.
      let workspaceGrant: string | undefined;
      if (workspace) {
        const authorization = await new WorkspaceManagerClient(
          musterApi,
          agent.installation,
        ).authorizeWorkspace(workspace);
        const refusal = authorizationError(authorization);
        if (refusal) {
          throw refusal;
        }
        workspaceGrant = authorization.grant;
      }
      try {
        const { sessionId } = await agentManagerOf(
          agent.installation,
        ).startSession(
          {
            // The agent's *technical* name, the `Agent` object's name. `name`
            // is the display annotation and would not match anything.
            namespace: agent.namespace,
            name: agent.technicalName,
            requestId,
            sessionName,
            workspaceGrant,
            toolchains,
          },
          place,
        );
        return { sessionId };
      } catch (error) {
        throw refusalNamingTenant(
          error,
          agent,
          directory,
          platformNamespaceOf(agent.installation),
          publicOwnerOf(agent.installation, agent.namespace),
        );
      }
    },
    onSuccess: ({ sessionId }, { agent }) => {
      // Not awaited either. A lost write costs only the session's failure and
      // finished-turn notifications, never the start of the session.
      markPortalStarted(agent.installation, sessionId).catch(() => {});
      // With the default `refetchType: 'active'`, so observers that stay
      // mounted through the navigation — the shell rail's session history is
      // the one that matters — re-read at once instead of waiting out their
      // poll interval: a session started anywhere appears in the rail
      // immediately. Deliberately not awaited (and not returned), so landing
      // on the new conversation never waits on a fleet-wide list refetch.
      queryClient.invalidateQueries({
        queryKey: sessionsQueryKey(agent.installation),
      });
      // The rail joins the list with the derived states; without this the new
      // row would sit ungrouped/unmarked until the states' next poll.
      queryClient.invalidateQueries({
        queryKey: sessionStatesQueryKey(agent.installation),
      });
    },
  });

  const { mutateAsync, reset } = mutation;

  // The key of the submission in flight, or of the last one that failed
  // without an answer. Kept so that starting the *same* prompt with the same
  // agent again — the natural retry after a network failure — reuses it, while
  // a different prompt or agent, or a retry after a refusal
  // (startWasAnswered), is a new submission with a new key.
  const lastRequest = useRef<NewSessionRequest | undefined>(undefined);
  // The start under way and what it was asked: a second press of the same
  // submission while it runs, the notice open included, answers it rather
  // than asking or starting again.
  const underWay = useRef<{ key: string; run: Promise<string> } | undefined>(
    undefined,
  );

  const start = useCallback(
    async (newSession: NewSession) => {
      setNoticeError(null);
      let place: AgentPlace | undefined;
      if (agentManagerOf) {
        setDeciding(true);
        try {
          place = await passNotice(
            agentManagerOf(newSession.agent.installation),
            newSession.agent,
            confirmPublicAgent,
            () => hasSessionOf(queryClient, kagentApi, newSession.agent),
          );
        } catch (error) {
          if (!(error instanceof SessionStartCancelledError)) {
            setNoticeError(error as Error);
          }
          throw error;
        } finally {
          setDeciding(false);
        }
      }
      const previous = lastRequest.current;
      const request: NewSessionRequest =
        previous &&
        previous.agent.id === newSession.agent.id &&
        previous.prompt === newSession.prompt &&
        previous.workspace === newSession.workspace &&
        previous.toolchains?.join(',') === newSession.toolchains?.join(',')
          ? { ...newSession, requestId: previous.requestId, place }
          : { ...newSession, requestId: crypto.randomUUID(), place };
      lastRequest.current = request;
      let sessionId: string;
      try {
        ({ sessionId } = await mutateAsync(request));
      } catch (error) {
        if (startWasAnswered(error)) {
          lastRequest.current = undefined;
        }
        throw error;
      }
      // Started: the next identical prompt is a new conversation, not a retry.
      lastRequest.current = undefined;
      return sessionId;
    },
    [mutateAsync, agentManagerOf, confirmPublicAgent, queryClient, kagentApi],
  );

  const createSession = useCallback(
    (newSession: NewSession): Promise<string> => {
      const key = JSON.stringify([
        newSession.agent.id,
        newSession.prompt,
        newSession.title,
        newSession.workspace,
        newSession.toolchains,
      ]);
      if (underWay.current?.key === key) {
        return underWay.current.run;
      }
      const run = start(newSession);
      const entry = { key, run };
      underWay.current = entry;
      const settle = () => {
        if (underWay.current === entry) {
          underWay.current = undefined;
        }
      };
      run.then(settle, settle);
      return run;
    },
    [start],
  );

  const resetAll = useCallback(() => {
    setNoticeError(null);
    reset();
  }, [reset]);

  return useMemo(
    () => ({
      createSession,
      isCreating: mutation.isPending || isDeciding,
      error: (mutation.error as Error | null) ?? noticeError,
      reset: resetAll,
    }),
    [
      createSession,
      mutation.isPending,
      isDeciding,
      mutation.error,
      noticeError,
      resetAll,
    ],
  );
}

export type UseCreateSessionResult = ReturnType<typeof useCreateSession>;
