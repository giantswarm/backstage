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
   * The `approvalPage` option of a call the person started: the call waits
   * while the page shows the request inline.
   */
  approvalPage: NonNullable<MusterCallOptions['approvalPage']>;
  /** Ends the wait with the person's answer: the call goes on, or fails. */
  settle: (action: MusterElicitationAction) => void;
  /**
   * Answers `cancel` to every request waiting, the one on screen too: the
   * calls that asked are no longer wanted (the form they were for changed,
   * or the page they belong to was left). Nothing of them runs.
   */
  cancelAll: () => void;
};

type QueuedApproval = PendingToolCallApproval & {
  resolve: (action: MusterElicitationAction) => void;
};

/**
 * Lets a page decide, inline, the approval muster asks for before a tool call
 * the person started (a tool whose connector is set to Ask): the call's
 * `approvalPage` reads the request (`getApproval`), shows it through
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

  const show = useCallback(() => {
    const [next] = queue.current;
    setPending(
      next
        ? { url: next.url, installation: next.installation, view: next.view }
        : undefined,
    );
  }, []);

  const settle = useCallback(
    (action: MusterElicitationAction) => {
      const decided = queue.current.shift();
      show();
      decided?.resolve(action);
    },
    [show],
  );

  const cancelAll = useCallback(() => {
    const waiting = queue.current;
    queue.current = [];
    setPending(undefined);
    waiting.forEach(request => request.resolve('cancel'));
  }, []);

  useEffect(
    () => () => {
      const waiting = queue.current;
      queue.current = [];
      waiting.forEach(request => request.resolve('cancel'));
    },
    [],
  );

  const approvalPage = useCallback(
    async (
      page: MusterApprovalPage,
    ): Promise<MusterElicitationAction | undefined> => {
      if (!musterApi || !installation) {
        return undefined;
      }
      let lookup;
      try {
        lookup = await musterApi.getApproval(page.url, installation);
      } catch {
        return undefined;
      }
      if (!('view' in lookup)) {
        return undefined;
      }
      // One request on screen at a time: a later one waits its turn.
      return new Promise<MusterElicitationAction>(resolve => {
        queue.current.push({
          url: page.url,
          installation,
          view: lookup.view,
          resolve,
        });
        if (queue.current.length === 1) {
          show();
        }
      });
    },
    [musterApi, installation, show],
  );

  return {
    pending,
    approvalPage,
    settle,
    cancelAll,
  } satisfies ToolCallApprovalState;
}
