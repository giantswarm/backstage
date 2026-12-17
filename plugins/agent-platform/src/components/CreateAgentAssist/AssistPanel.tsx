import { useCallback, useState } from 'react';
import { Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import ArrowBackIcon from '@material-ui/icons/ArrowBack';
import {
  usePhoneLayout,
  useWizardFrameAside,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentAvatarUrl } from '../../hooks/useAgentAvatarUrl';
import { useCreateSession } from '../../hooks/useCreateSession';
import type { AgentRow } from '../AgentsDataProvider';
import { useNewAgentForm } from '../NewAgentFormProvider';
import { NewSessionComposer } from '../NewSessionComposer';
import { newFirstMessage, type FirstMessage } from '../../lib/firstMessages';
import { SessionPanelConversation } from '../SessionPanelConversation';
import {
  SESSION_SIDE_PANEL_WIDTH,
  SIDE_PANEL_MIN_WIDTH,
  useSidePanelWidth,
  SessionSidePanel,
  useSidePanelSlot,
} from '../SessionSidePanel';
import { AssistSuggestionStrip } from './AssistSuggestionStrip';
import { assistOpeningPrompt } from './assistPrompt';

const useStyles = makeStyles(theme => ({
  start: {
    padding: theme.spacing(2),
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBottom: `calc(${theme.spacing(2)}px + env(safe-area-inset-bottom, 0px))`,
  },
}));

export type AssistPanelProps = {
  /** The agent configured as `metaAgents.agentManagement` (decision D6). */
  assistant: AgentRow;
  /**
   * Whether the panel shows. A closed panel stays mounted, hidden: closing it
   * to look at the form — a phone has no room for both — keeps the draft
   * prompt or the conversation, which carry on when it is opened again.
   */
  isOpen: boolean;
  onClose: () => void;
  /** Counts the presses that open the panel: each takes the side-panel slot back. */
  openCount?: number;
};

/**
 * The create-agent assist: a side chat with the configured agent-management
 * agent (the "Swarm Operator" of decision D6), next to the create form.
 *
 * Starting works like the Evaluate flow: a `NewSessionComposer` with the
 * assistant preselected and a create-agent-context prompt prefilled and
 * editable; the session is created on Start (`entryPoint: 'createAgentAssist'`)
 * and the conversation then runs **in the panel** rather than navigating away —
 * the person is mid-wizard, and the form must stay on screen for suggestions
 * to be accepted into it.
 *
 * Beside the wizard where it has room (the form's step and footer kept clear
 * of it); elsewhere — a phone, a narrow window — a full-screen modal, closed
 * by Escape or "Back to form" (`SessionSidePanel`).
 */
export function AssistPanel({
  assistant,
  isOpen,
  onClose,
  openCount,
}: AssistPanelProps) {
  const classes = useStyles();
  const { state } = useNewAgentForm();
  const creation = useCreateSession('createAgentAssist');
  const [started, setStarted] = useState<{
    sessionId: string;
    firstMessage: FirstMessage;
  } | null>(null);

  // One side panel at a time: while the session panel is open over this one,
  // this one is hidden (keeping its conversation) and the form gets its room
  // back.
  const isShown = useSidePanelSlot(isOpen, openCount);
  const isPhone = usePhoneLayout();
  // Whether it docks depends on the frame alone, never on the width a
  // person chose by dragging its edge: docked, the shared width is clamped to
  // what the frame can give beside the step's column.
  const { width: chosenWidth } = useSidePanelWidth();
  const aside = useWizardFrameAside(chosenWidth, isShown && !isPhone, {
    dockWidth: SESSION_SIDE_PANEL_WIDTH,
    minWidth: SIDE_PANEL_MIN_WIDTH,
  });
  const docked = aside.docked;

  const { createSession } = creation;
  const handleStart = useCallback(
    (agent: AgentRow, prompt: string) => {
      createSession({ agent, prompt })
        .then(sessionId =>
          setStarted({ sessionId, firstMessage: newFirstMessage(prompt) }),
        )
        // Left to the composer, which renders the hook's `error` and keeps
        // the prompt.
        .catch(() => {});
    },
    [createSession],
  );

  const buildAvatarUrl = useAgentAvatarUrl();
  const avatarUrl = buildAvatarUrl(
    assistant.installation,
    assistant.technicalName,
    { size: 48 },
  );

  return (
    <SessionSidePanel
      isOpen={isShown}
      onClose={onClose}
      docked={!isPhone && docked}
      maxWidth={aside.maxWidth}
      label={`${assistant.name} assist`}
      agentName={assistant.name}
      agentAvatarUrl={avatarUrl}
      description="Helps you set up this agent. Nothing changes in the form until you accept it."
      closeLabel="Close assistant"
      modalCloseLabel="Back to form"
      modalCloseIcon={<ArrowBackIcon />}
    >
      {started ? (
        <SessionPanelConversation
          installation={assistant.installation}
          sessionId={started.sessionId}
          agent={{
            namespace: assistant.namespace,
            name: assistant.technicalName,
          }}
          agentName={assistant.name}
          agentAvatarUrl={avatarUrl}
          firstMessage={started.firstMessage}
          renderAfterTimeline={timeline => (
            <AssistSuggestionStrip timeline={timeline} />
          )}
        />
      ) : (
        <div className={classes.start}>
          <Flex direction="column" gap="2">
            <Text variant="body-medium">
              Tell {assistant.name} what the agent is for. It drafts the
              instructions and suggests skills; you accept what fits into the
              form.
            </Text>
            <NewSessionComposer
              agents={[assistant]}
              defaultAgent={assistant}
              initialPrompt={assistOpeningPrompt(state)}
              isStarting={creation.isCreating}
              error={creation.error ?? undefined}
              onStart={handleStart}
              // The person just opened the panel in order to type; see the
              // dialogs that make the same exception.
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
            />
          </Flex>
        </div>
      )}
    </SessionSidePanel>
  );
}
