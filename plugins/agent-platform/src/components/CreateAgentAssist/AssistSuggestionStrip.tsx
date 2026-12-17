import { useMemo, useState } from 'react';
import { extractFencedBlocks, type FencedBlock } from '../../lib/fencedBlocks';
import type { SessionTimeline } from '../../lib/kagentTimeline';
import { useNewAgentForm } from '../NewAgentFormProvider';
import { AssistSuggestions } from './AssistSuggestions';

export type AssistSuggestionStripProps = {
  /** The conversation as it is on screen, live turn included. */
  timeline: SessionTimeline;
};

/**
 * What makes the side chat the create-agent *assist*: the fenced code blocks
 * of the agent's newest reply, each with a "Use these instructions" button
 * into the form (see `AssistSuggestions` for why that is the whole accept
 * mechanism).
 */
export function AssistSuggestionStrip({
  timeline,
}: AssistSuggestionStripProps) {
  // The newest reply that carries fenced blocks is the current proposal; an
  // older reply's draft is superseded the moment a newer one arrives.
  const suggestion = useMemo<
    { messageId: string; blocks: FencedBlock[] } | undefined
  >(() => {
    for (let index = timeline.items.length - 1; index >= 0; index -= 1) {
      const item = timeline.items[index];
      if (item.kind === 'agent-message') {
        const blocks = extractFencedBlocks(item.text);
        if (blocks.length > 0) {
          return { messageId: item.id, blocks };
        }
      }
    }
    return undefined;
  }, [timeline.items]);

  // Accept-into-form, with the one-step undo the artboard shows. The previous
  // value is kept so "Undo" restores exactly what the field held — including
  // empty, which means "use the chart's default prompt".
  const { state: formState, setSystemMessage } = useNewAgentForm();
  const [applied, setApplied] = useState<{
    messageId: string;
    index: number;
    previous: string;
  } | null>(null);

  if (!suggestion) {
    return null;
  }

  const handleUse = (index: number, code: string) => {
    setApplied({
      messageId: suggestion.messageId,
      index,
      previous: formState.systemMessage,
    });
    setSystemMessage(code.trim());
  };
  const handleUndo = () => {
    if (!applied) {
      return;
    }
    setSystemMessage(applied.previous);
    setApplied(null);
  };
  const appliedIndex =
    applied && applied.messageId === suggestion.messageId
      ? applied.index
      : undefined;

  return (
    <AssistSuggestions
      blocks={suggestion.blocks}
      appliedIndex={appliedIndex}
      onUse={handleUse}
      onUndo={handleUndo}
    />
  );
}
