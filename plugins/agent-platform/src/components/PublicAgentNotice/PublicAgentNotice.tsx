import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Alert, Text } from '@backstage/ui';
import { ConfirmDialog } from '@giantswarm/backstage-plugin-ui-react';

import type { AgentRow } from '../AgentsDataProvider/helpers';
import { useMusterServers } from '../../hooks/useMusterServers';
import { useToolsetResolution } from '../../hooks/useToolsetResolution';
import { publicOwnerName, type PublicOwner } from '../../lib/publicNamespaces';
import { toolsetShape } from '../../lib/toolset';
import { ToolsetResolutionList } from '../ToolsetResolutionList';

/** What the notice is about: the agent to start, and its public owner. */
export type PublicAgentNoticeRequest = {
  agent: Pick<AgentRow, 'name' | 'installation' | 'toolset'>;
  owner: PublicOwner;
};

/**
 * Shows the notice for `request` and answers whether the person chose to
 * start the session: `false` for Cancel, Escape, a click outside, a newer
 * notice in its place, and the notice's host leaving the page.
 */
export type ConfirmPublicAgent = (
  request: PublicAgentNoticeRequest,
) => Promise<boolean>;

const PublicAgentNoticeContext = createContext<ConfirmPublicAgent | undefined>(
  undefined,
);

/**
 * The notice's host: one per page, inside the organization directory's
 * reader (`OrganizationDirectoryProvider`), which every page that starts a
 * session mounts.
 */
export function PublicAgentNoticeProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [request, setRequest] = useState<PublicAgentNoticeRequest>();
  // The open notice's answer, apart from the state, so that a newer notice
  // or leaving the page answers it once.
  const answerRef = useRef<((start: boolean) => void) | undefined>(undefined);

  const confirm = useCallback<ConfirmPublicAgent>(
    next =>
      new Promise<boolean>(resolve => {
        answerRef.current?.(false);
        answerRef.current = resolve;
        setRequest(next);
      }),
    [],
  );
  useEffect(
    () => () => {
      answerRef.current?.(false);
      answerRef.current = undefined;
    },
    [],
  );
  const answer = useCallback((start: boolean) => {
    answerRef.current?.(start);
    answerRef.current = undefined;
    setRequest(undefined);
  }, []);

  return (
    <PublicAgentNoticeContext.Provider value={confirm}>
      {children}
      {request && (
        <PublicAgentNoticeDialog request={request} onAnswer={answer} />
      )}
    </PublicAgentNoticeContext.Provider>
  );
}

/**
 * The notice's `confirm`, or `undefined` outside its host: a start of a
 * public agent then has no way to ask, and must not start.
 */
export function usePublicAgentNotice(): ConfirmPublicAgent | undefined {
  return useContext(PublicAgentNoticeContext);
}

/**
 * What the notice says about the agent's tools, from the toolset its row
 * carries: what it resolves to for the person through their own muster
 * session (the agent page's resolution), or why that cannot be listed. Never
 * an empty list for a toolset that could not be read.
 */
function useNoticeTools(agent: PublicAgentNoticeRequest['agent']): {
  body: ReactNode;
  isLoading: boolean;
} {
  const { toolset, installation } = agent;
  const selectors = useMemo(
    () => (toolset?.state === 'declared' ? toolset.selectors : []),
    [toolset],
  );
  const callsNone =
    toolset?.state === 'declared' && toolsetShape(selectors) === 'none';
  const resolution = useToolsetResolution(
    installation,
    callsNone ? [] : selectors,
  );
  const { servers } = useMusterServers(
    toolset?.state === 'declared' && !callsNone ? installation : undefined,
  );

  if (toolset === undefined || toolset.state === 'unresolved') {
    return {
      isLoading: false,
      body: (
        <Alert
          status="warning"
          title="Could not read the agent's tools"
          description="Its toolset could not be read, so the tools it can use as you are not listed here."
        />
      ),
    };
  }
  if (toolset.state === 'implicit-full') {
    return {
      isLoading: false,
      body: (
        <Alert
          status="warning"
          title="Full gateway access"
          description="It declares no toolset, so it can call every tool the gateway gives you, platform tools included."
        />
      ),
    };
  }
  if (toolset.state === 'no-gateway' || callsNone) {
    return {
      isLoading: false,
      body: <Text as="p">It calls no tools through the gateway.</Text>,
    };
  }
  return {
    isLoading: resolution.status === 'loading',
    body: (
      <ToolsetResolutionList
        resolution={resolution}
        servers={servers}
        emptyText="It can use no tools for you right now."
      />
    ),
  };
}

/**
 * The notice before a person's first session on a public agent of an
 * organization they are not a member of (security review SR1): which
 * organization shares it, the tools it can use, and that it uses them as the
 * person, with their rights. Start session goes on; Cancel starts nothing.
 * Start session waits for the tools to show, so it is never pressed on a
 * list still being read.
 */
function PublicAgentNoticeDialog({
  request,
  onAnswer,
}: {
  request: PublicAgentNoticeRequest;
  onAnswer: (start: boolean) => void;
}) {
  const { agent, owner } = request;
  const organization = publicOwnerName(owner);
  const tools = useNoticeTools(agent);
  return (
    <ConfirmDialog
      isOpen
      onOpenChange={isOpen => {
        if (!isOpen) {
          onAnswer(false);
        }
      }}
      title={`Start a session with ${agent.name}?`}
      confirmLabel="Start session"
      isConfirmDisabled={tools.isLoading}
      onConfirm={() => onAnswer(true)}
      width="min(90vw, 640px)"
    >
      <Text as="p">
        {agent.name} is a public agent of the {organization} organization, and
        you are not a member of it. It acts as you: every tool it calls runs
        with your rights. Some tools may use {organization}'s own credentials
        instead.
      </Text>
      <Text as="h3" variant="body-medium" weight="bold">
        Tools it can use as you
      </Text>
      {tools.body}
    </ConfirmDialog>
  );
}
