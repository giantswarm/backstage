import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ApprovalView,
  MusterElicitationAction,
} from '@giantswarm/backstage-plugin-gs-common';

import type { MusterApprovalPage, MusterCallOptions } from '../apis';
import { useMusterPluginApi } from './useMusterPluginApi';

/** A call waiting for the person's decision on muster's approval page. */
export type PendingToolCallApproval = {
  url: string;
  installation: string;
  /** The request as muster's page shows it, with the digest a decision carries. */
  view: ApprovalView;
};

export type ToolCallApprovalState = {
  /** The request on screen, while a call waits for it. */
  pending: PendingToolCallApproval | undefined;
  /**
   * Starts an action of the person's (one call, or several that belong
   * together) and returns the `approvalPage` option for its calls: a call
   * waits while the page shows its request inline. It belongs to that action:
   * once {@link ToolCallApprovalState.cancelAll} ran, a request of the
   * action that muster makes later is answered `cancel` and never shows.
   */
  startApproval: () => NonNullable<MusterCallOptions['approvalPage']>;
  /**
   * Ends the wait of the request at `url` with the person's answer: its call
   * goes on, or fails. Ignored for a request that is not on screen any more:
   * a decision that comes back late never answers the request after it.
   */
  settle: (action: MusterElicitationAction, url: string) => void;
  /**
   * Answers `cancel` to every request of the actions started so far: those
   * waiting, the one on screen, and those still on their way. The calls are
   * no longer wanted (the form they were for changed, or the page they
   * belong to was left).
   */
  cancelAll: () => void;
};

type QueuedApproval = PendingToolCallApproval & {
  resolve: (action: MusterElicitationAction) => void;
};

/**
 * Lets a page decide, inline, the approval muster asks for before a tool call
 * the person started (a tool whose connector is set to Ask): the call's
 * `approvalPage` ({@link ToolCallApprovalState.startApproval}) reads the
 * request (`getApproval`), shows it through
 * `pending` and waits for {@link ToolCallApprovalState.settle}, which
 * {@link ToolCallApproval} calls once the person decided. Requests of calls
 * that run side by side wait their turn: the person decides one at a time,
 * in the order muster asked. A request muster does not show the portal goes
 * to the consent dialog instead. Leaving the page answers `cancel` to every
 * request waiting.
 */
export function useToolCallApproval(installation: string | undefined) {
  const musterApi = useMusterPluginApi();
  const [pending, setPending] = useState<PendingToolCallApproval>();
  const queue = useRef<QueuedApproval[]>([]);
  // Moves on when the actions started so far are cancelled. An action keeps
  // the number it started with, so its late requests are told apart.
  const era = useRef(0);

  const show = useCallback(() => {
    const [next] = queue.current;
    setPending(
      next
        ? { url: next.url, installation: next.installation, view: next.view }
        : undefined,
    );
  }, []);

  const settle = useCallback(
    (action: MusterElicitationAction, url: string) => {
      if (queue.current[0]?.url !== url) {
        return;
      }
      const decided = queue.current.shift();
      show();
      decided?.resolve(action);
    },
    [show],
  );

  const cancelAll = useCallback(() => {
    era.current += 1;
    const waiting = queue.current;
    queue.current = [];
    setPending(undefined);
    waiting.forEach(request => request.resolve('cancel'));
  }, []);

  useEffect(
    () => () => {
      era.current += 1;
      const waiting = queue.current;
      queue.current = [];
      waiting.forEach(request => request.resolve('cancel'));
    },
    [],
  );

  const startApproval = useCallback(() => {
    const started = era.current;
    const isCancelled = () => era.current !== started;
    return async (
      page: MusterApprovalPage,
    ): Promise<MusterElicitationAction | undefined> => {
      if (isCancelled()) {
        return 'cancel';
      }
      if (!musterApi || !installation) {
        return undefined;
      }
      let lookup;
      try {
        lookup = await musterApi.getApproval(page.url, installation);
      } catch {
        lookup = undefined;
      }
      // Cancelled while the request was read: not queued, and not handed to
      // the consent dialog either.
      if (isCancelled()) {
        return 'cancel';
      }
      if (!lookup || !('view' in lookup)) {
        return undefined;
      }
      const { view } = lookup;
      // One request on screen at a time: a later one waits its turn.
      return new Promise<MusterElicitationAction>(resolve => {
        queue.current.push({
          url: page.url,
          installation,
          view,
          resolve,
        });
        if (queue.current.length === 1) {
          show();
        }
      });
    };
  }, [musterApi, installation, show]);

  return {
    pending,
    startApproval,
    settle,
    cancelAll,
  } satisfies ToolCallApprovalState;
}
