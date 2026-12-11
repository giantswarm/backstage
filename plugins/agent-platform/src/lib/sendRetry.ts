import { isSendNotAcceptedError, retryAfterMsOf } from '../apis';

/** What the page says while a message or an answer is being sent again. */
export const SEND_RETRYING_STATUS =
  "The agent's workspace is being restored. Sending again…";

/**
 * How long a send kagent did not take is sent again for, from the first
 * attempt: about as long as a runtime takes to come back when its workspace
 * has to be attached again on another node.
 */
export const SEND_RETRY_BUDGET_MS = 45_000;

/** The pause before each retry, doubling to the last, which repeats. */
export const SEND_RETRY_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000] as const;

/** The longest pause, whatever delay kagent asks for. */
const MAX_SEND_RETRY_DELAY_MS = 10_000;

/**
 * The pause before retry number `retry` (from 0): the backoff, or kagent's
 * `retryAfterMs` when that is longer. Undefined once the pause would end
 * after {@link SEND_RETRY_BUDGET_MS} from the first attempt: the send is
 * reported then.
 */
export function sendRetryDelay(
  retry: number,
  retryAfterMs: number | undefined,
  elapsedMs: number,
): number | undefined {
  const backoff =
    SEND_RETRY_BACKOFF_MS[Math.min(retry, SEND_RETRY_BACKOFF_MS.length - 1)];
  const delay = Math.min(
    MAX_SEND_RETRY_DELAY_MS,
    Math.max(backoff, retryAfterMs ?? 0),
  );
  return elapsedMs + delay > SEND_RETRY_BUDGET_MS ? undefined : delay;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    // The timer outliving an abort only resolves a settled promise again.
    const onAbort = () => resolve();
    setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Send, and send again while kagent answers that it did not take the
 * message because the session's runtime cannot take it yet
 * (`SendNotAcceptedError`): nothing was recorded, so the same message goes
 * again, after {@link sendRetryDelay}. `onRetrying` hears `true` when a
 * pause begins, for the page to say so. Any other failure, an abort, or
 * the budget spent rejects with the last error.
 */
export async function sendUntilAccepted<T>(
  send: () => Promise<T>,
  options: {
    signal?: AbortSignal;
    onRetrying?: () => void;
    now?: () => number;
  } = {},
): Promise<T> {
  const { signal, onRetrying, now = Date.now } = options;
  const startedAt = now();
  for (let retry = 0; ; retry += 1) {
    try {
      return await send();
    } catch (error) {
      if (!isSendNotAcceptedError(error) || signal?.aborted) {
        throw error;
      }
      const delay = sendRetryDelay(
        retry,
        retryAfterMsOf(error),
        now() - startedAt,
      );
      if (delay === undefined) {
        throw error;
      }
      onRetrying?.();
      await wait(delay, signal);
      if (signal?.aborted) {
        throw error;
      }
    }
  }
}
