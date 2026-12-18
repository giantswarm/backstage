/**
 * The first message of a session a side panel starts, made once per click:
 * its `id` is the A2A `messageId` it goes with, so kagent takes it as one
 * turn however often it arrives.
 */
export type FirstMessage = { id: string; text: string };

export function newFirstMessage(text: string): FirstMessage {
  return { id: crypto.randomUUID(), text };
}

const claimed = new Set<string>();

/**
 * True the first time it is asked for a message, false ever after in this
 * page: the conversation that sends a session's first message can mount
 * again (a remount above it, a refreshed module) and must not send it twice.
 */
export function claimFirstMessage(message: FirstMessage): boolean {
  if (claimed.has(message.id)) {
    return false;
  }
  claimed.add(message.id);
  return true;
}
