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
  agentMoveRefusal,
  agentMoveWords,
  modelChangeWords,
  othersMovedSessions,
  othersUncountedReason,
  yourMovedSessions,
  type AgentMovePlace,
  type AgentMoveRequest,
  type AgentMoveResult,
  type AgentMoveSessions,
} from '../../lib/agentMoves';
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
 * The model the agent runs on after the move, where the target lacks its
 * own and agent-manager switches it to the target's default model
 * (`modelChange`, giantswarm/agent-manager#569). An agent-manager before
 * that names no switch, and the dialog shows none.
 */
function ModelChange({
  result,
  place,
}: {
  result: AgentMoveResult;
  place: AgentMovePlace;
}) {
  if (!result.modelChange) {
    return null;
  }
  const { title, reason } = modelChangeWords(result.modelChange, place);
  return <Alert status="info" title={title} description={reason} />;
}

/**
 * What the move's dry run says beyond the sessions: the connectors a public
 * agent cannot reach for everyone, in plain words, then agent-manager's
 * other warnings and its notes on what does not move, as it says them.
 */
function MoveFindings({ result }: { result: AgentMoveResult }) {
  const privateServers = result.privateServers ?? [];
  // The warning about those connectors is said here in plain words, and the
  // note about the model switch by `ModelChange`.
  const warnings = (result.warnings ?? []).filter(
    warning =>
      privateServers.length === 0 ||
      !privateServers.some(server => warning.includes(server)),
  );
  const notes = (result.notes ?? []).filter(
    note => note !== result.modelChange?.reason,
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
      {notes.length > 0 && (
        <Flex direction="column" gap="1">
          <Text variant="body-small" weight="bold">
            What does not move
          </Text>
          <ul style={{ margin: 0, paddingInlineStart: '1.25rem' }}>
            {notes.map(note => (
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
 * agent-manager for the move's dry run: the model the agent then runs on
 * where the target lacks its own, the person's own sessions that end, that
 * every other person's end too (counted where the person may list them), and
 * the connectors the agent's tools name outside the public namespaces.
 * Make public (or Limit to the organization) moves it; Cancel moves
 * nothing. A refused dry run offers no confirm, and says why in plain words. A move in mode commit shows its
 * pull request instead of closing; a live one's toast names the model the
 * agent now runs on where the move switched it, and it calls `onMoved` with
 * where the agent went, its address having changed with its namespace.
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
  // The move the confirm started, kept while it runs.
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
  const place = { toPublic, organizationLabel };
  const words = agentMoveWords(target?.to ?? 'public', organizationLabel);
  const label = target?.label ?? 'the agent';
  const done = Boolean(move.data?.commit);

  let body;
  if (dryRun.isLoading) {
    body = <LoadingIndicator label="Checking the move…" />;
  } else if (dryRun.error) {
    body = (
      <Alert
        status="danger"
        title={words.failed(label)}
        description={agentMoveRefusal(dryRun.error, place)}
      />
    );
  } else if (dryRun.data) {
    body = (
      <>
        <Text>
          {toPublic
            ? `Everyone on ${installation} can then use it, each person as themselves.`
            : `Only the members of ${organizationLabel} can then use it.`}
        </Text>
        <Text color="secondary">
          {toPublic
            ? `It may use ${organizationLabel}'s credentials. Its page moves to a new address.`
            : 'Its page moves to a new address.'}
        </Text>
        <ModelChange result={dryRun.data} place={place} />
        <MovedSessions sessions={dryRun.data.sessions} />
        <MoveFindings result={dryRun.data} />
        {target?.mode === 'commit' && !done && (
          <Text color="secondary">
            The agent is applied from git, so this opens a pull request. It
            changes once the pull request is merged.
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
      title={target ? words.ask(target.label) : ''}
      confirmLabel={words.action}
      busyLabel={words.busy}
      // Its sessions end, and do not come back with a move back.
      destructive
      isBusy={move.isPending}
      isConfirmDisabled={!dryRun.data}
      isDone={done}
      error={move.error ? agentMoveRefusal(move.error, place) : undefined}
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
              title: words.done(label),
              // The move's own answer, which may differ from its dry run's.
              ...(result.modelChange && {
                description: `It now runs on ${result.modelChange.to}.`,
              }),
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
        {done && move.data ? (
          <>
            <CommitOutcome result={move.data} />
            {move.data.modelChange && (
              <Text>
                Once the pull request is merged, it runs on{' '}
                {move.data.modelChange.to}.
              </Text>
            )}
          </>
        ) : (
          body
        )}
      </Flex>
    </ConfirmDialog>
  );
}
