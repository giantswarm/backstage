import { useEffect, useState } from 'react';
import { Alert, Flex, Text } from '@backstage/ui';
import { useApi } from '@backstage/core-plugin-api';
import { toastApiRef } from '@backstage/frontend-plugin-api';
import {
  ConfirmDialog,
  LoadingIndicator,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentMove, useAgentMoveDryRun } from '../../hooks/useAgentMove';
import {
  othersMovedSessions,
  othersUncountedReason,
  yourMovedSessions,
  type AgentMoveRequest,
  type AgentMoveResult,
  type AgentMoveSessions,
} from '../../lib/agentMoves';
import { publicWriteRefusal } from '../../lib/publicNamespaces';
import { CommitOutcome } from '../CommitOutcome';

/** One agent to move, and where. */
export type AgentMoveTarget = Omit<AgentMoveRequest, 'dryRun'> & {
  /** The agent as the page names it. */
  label: string;
};

/** How many of the person's own sessions a list shows before "and N more". */
const LISTED_SESSIONS = 10;

/**
 * The sessions a move ends: the person's own, each by its name and state,
 * and every other person's, counted where agent-manager could count them,
 * else with its reason.
 */
function MovedSessions({ sessions }: { sessions: AgentMoveSessions }) {
  const yours = sessions.yours ?? [];
  const reason = othersUncountedReason(sessions);
  return (
    <Flex direction="column" gap="1">
      <Text>{yourMovedSessions(sessions)}</Text>
      {yours.length > 0 && (
        <ul style={{ margin: 0, paddingInlineStart: '1.25rem' }}>
          {yours.slice(0, LISTED_SESSIONS).map(session => (
            <li key={session.id}>
              <Text variant="body-small">
                {session.name || session.id} ({session.state.toLowerCase()})
              </Text>
            </li>
          ))}
          {yours.length > LISTED_SESSIONS && (
            <li>
              <Text variant="body-small">
                and {yours.length - LISTED_SESSIONS} more
              </Text>
            </li>
          )}
        </ul>
      )}
      <Text>{othersMovedSessions(sessions)}</Text>
      {reason && (
        <Text variant="body-small" color="secondary">
          {reason}
        </Text>
      )}
    </Flex>
  );
}

/**
 * What the move's dry run says beyond the sessions: the connectors a public
 * agent cannot reach for everyone, in plain words, then agent-manager's
 * other warnings and its notes on what does not move, as it says them.
 */
function MoveFindings({ result }: { result: AgentMoveResult }) {
  const privateServers = result.privateServers ?? [];
  // The warning about those connectors is said here in plain words.
  const warnings = (result.warnings ?? []).filter(
    warning =>
      privateServers.length === 0 ||
      !privateServers.some(server => warning.includes(server)),
  );
  return (
    <>
      {privateServers.length > 0 && (
        <Alert
          status="warning"
          title="Some of its tools are not public"
          description={`Its tools name connectors outside the public namespaces: ${privateServers.join(
            ', ',
          )}. People who are not members of their organization get none of their tools, so the agent works for them in part. The move takes no connector along.`}
        />
      )}
      {warnings.map(warning => (
        <Alert key={warning} status="warning" description={warning} />
      ))}
      {(result.notes ?? []).length > 0 && (
        <Flex direction="column" gap="1">
          <Text variant="body-small" weight="bold">
            What does not move
          </Text>
          <ul style={{ margin: 0, paddingInlineStart: '1.25rem' }}>
            {(result.notes ?? []).map(note => (
              <li key={note}>
                <Text variant="body-small">{note}</Text>
              </li>
            ))}
          </ul>
        </Flex>
      )}
    </>
  );
}

/**
 * Asks before an organization's agent moves between its organization
 * namespace and its public namespace (`move_agent`). Opening it asks
 * agent-manager for the move's dry run: the person's own sessions that end,
 * that every other person's end too (counted where the person may list
 * them), and the connectors the agent's tools name outside the public
 * namespaces. Move agent moves it; Cancel moves nothing. A refused dry run
 * offers no Move agent, and says why in plain words. A move in mode commit
 * shows its pull request instead of closing; a live one calls `onMoved`
 * with where the agent went, its address having changed with its namespace.
 * A move in progress keeps the dialog on its agent until it answers, even
 * where the page takes `target` away meanwhile; without one, the dialog
 * closes (`onClose`) once the page does.
 */
export function MoveAgentDialog({
  installation,
  organizationLabel: pageOrganizationLabel,
  target: pageTarget,
  onClose,
  onMoved,
}: {
  installation: string;
  /** The organization as the page names it. */
  organizationLabel: string;
  /** The move to ask about; the dialog is closed without one. */
  target?: AgentMoveTarget;
  onClose: () => void;
  /** After a live move, with `move_agent`'s answer: `to` names the new namespace. */
  onMoved?: (result: AgentMoveResult) => void;
}) {
  // The move Move agent started, kept while it runs.
  const [started, setStarted] = useState<{
    target: AgentMoveTarget;
    organizationLabel: string;
  }>();
  const move = useAgentMove(installation);
  const running = move.isPending ? started : undefined;
  const target = running?.target ?? pageTarget;
  const organizationLabel = running?.organizationLabel ?? pageOrganizationLabel;
  // The page took the move away (its offer went), and none is running.
  const withdrawn = target === undefined;
  useEffect(() => {
    if (withdrawn) {
      onClose();
    }
  }, [withdrawn, onClose]);
  const request = target
    ? {
        organization: target.organization,
        name: target.name,
        to: target.to,
        ...(target.mode ? { mode: target.mode } : {}),
      }
    : undefined;
  const dryRun = useAgentMoveDryRun(installation, request);
  const toastApi = useApi(toastApiRef);
  const toPublic = target?.to === 'public';
  const done = Boolean(move.data?.commit);

  let body;
  if (dryRun.isLoading) {
    body = <LoadingIndicator label="Checking the move…" />;
  } else if (dryRun.error) {
    body = (
      <Alert
        status="danger"
        title={`Could not move ${target?.label ?? 'the agent'}`}
        description={publicWriteRefusal(dryRun.error)}
      />
    );
  } else if (dryRun.data) {
    body = (
      <>
        <Text>
          {toPublic
            ? `Everyone on ${installation} can then find and run it, each person as themselves. It may use ${organizationLabel}'s credentials.`
            : `Only the members of ${organizationLabel} can then run it.`}
        </Text>
        <MovedSessions sessions={dryRun.data.sessions} />
        <MoveFindings result={dryRun.data} />
        {target?.mode === 'commit' && !done && (
          <Text color="secondary">
            The agent is applied from git, so this opens a pull request. It
            moves once the pull request is merged.
          </Text>
        )}
      </>
    );
  }

  return (
    <ConfirmDialog
      isOpen={target !== undefined}
      onOpenChange={open => {
        if (!open) {
          move.reset();
          onClose();
        }
      }}
      title={
        target
          ? `Move agent "${target.label}" to ${
              toPublic ? 'public' : organizationLabel
            }?`
          : ''
      }
      confirmLabel="Move agent"
      busyLabel="Moving…"
      // Its sessions end, and do not come back with a move back.
      destructive
      isBusy={move.isPending}
      isConfirmDisabled={!dryRun.data}
      isDone={done}
      error={move.error ? publicWriteRefusal(move.error) : undefined}
      onConfirm={() => {
        if (!request || !target) {
          return;
        }
        setStarted({ target, organizationLabel });
        move.mutate(request, {
          onSuccess: result => {
            if (result.commit) {
              return;
            }
            toastApi.post({
              title: `Moved ${target?.label ?? 'the agent'} to ${
                toPublic ? 'public' : organizationLabel
              }`,
              status: 'success',
              timeout: 5000,
            });
            onClose();
            onMoved?.(result);
          },
        });
      }}
    >
      <Flex direction="column" gap="3">
        {done && move.data ? <CommitOutcome result={move.data} /> : body}
      </Flex>
    </ConfirmDialog>
  );
}
