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
};

/**
 * Lets a page decide, inline, the approval muster asks for before a tool call
 * the person started (a tool whose connector is set to Ask): the call's
 * `approvalPage` reads the request (`getApproval`), shows it through
 * `pending` and waits for {@link ToolCallApprovalState.settle}, which
 * {@link ToolCallApproval} calls once the person decided. A request muster
 * does not show the portal goes to the consent dialog instead. Leaving the
 * page answers `cancel`.
 */
export function useToolCallApproval(installation: string | undefined) {
  const musterApi = useMusterPluginApi();
  const [pending, setPending] = useState<PendingToolCallApproval>();
  const resolver = useRef<(action: MusterElicitationAction) => void>();

  const settle = useCallback((action: MusterElicitationAction) => {
    const resolve = resolver.current;
    resolver.current = undefined;
    setPending(undefined);
    resolve?.(action);
  }, []);

  useEffect(() => () => resolver.current?.('cancel'), []);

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
      // One request at a time: an earlier one still on screen is cancelled.
      resolver.current?.('cancel');
      return new Promise<MusterElicitationAction>(resolve => {
        resolver.current = resolve;
        setPending({ url: page.url, installation, view: lookup.view });
      });
    },
    [musterApi, installation],
  );

  return { pending, approvalPage, settle } satisfies ToolCallApprovalState;
}
