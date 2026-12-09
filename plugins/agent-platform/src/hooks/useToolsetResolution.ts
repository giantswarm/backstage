import { useQuery } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- These pages share muster's session catalogue and connector UI.
import {
  connectingServersRefetchInterval,
  type ToolSummary,
} from '@giantswarm/backstage-plugin-muster';

import { musterToolsetResolutionQueryKey } from '../lib/queryKeys';
import {
  isToolsetRefusal,
  isUnknownPresetError,
  toolsetWasEvaluated,
} from '../lib/toolset';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster';
import {
  portalSessionError,
  PortalSessionEndedError,
} from '@giantswarm/backstage-plugin-muster';

/**
 * Large enough to hold any real resolution in one page: the biggest gateway
 * today exposes a few hundred tools, and `filter_tools` defaults to five.
 * `truncated` still says when even this was not enough.
 */
export const RESOLUTION_PAGE_SIZE = 1000;

export type ToolsetResolution = {
  /** The tools the toolset resolves to for the caller, when muster answered. */
  tools: ToolSummary[];
  connecting?: string[];
  /** Selectors that match nothing for the caller (a renamed tool, a server they cannot see). */
  unmatched: string[];
  /** The page did not hold the whole resolution. */
  truncated: boolean;
  isLoading: boolean;
  /**
   * `resolved`: muster evaluated the toolset. `unknown-preset`: muster refused
   * it for naming a preset it does not know (`error` carries muster's message).
   * `error`: another failure. `unsupported`: this muster predates toolsets and
   * answered the unscoped catalogue instead, which is not a resolution.
   * `unavailable`: the muster plugin is not installed. `idle`: nothing to
   * resolve yet.
   */
  status:
    | 'idle'
    | 'loading'
    | 'resolved'
    | 'unknown-preset'
    | 'error'
    | 'unsupported'
    | 'unavailable';
  error?: string;
  /**
   * The `error` is the portal refusing the person's session token
   * (`PortalSessionEndedError`): a sign-in to the portal is the way on.
   */
  sessionEnded?: boolean;
  /**
   * With `error`: muster refused the toolset itself, so it cannot be saved as
   * is. Otherwise muster did not answer, and the save checks it again.
   */
  refused?: boolean;
  refetch?: () => Promise<unknown>;
};

// Shared, so a consumer's memo over `tools` holds while nothing resolves.
const empty = { tools: [], unmatched: [], truncated: false };

/**
 * What a toolset resolves to *for the caller*, from `filter_tools({ toolset })`
 * in the caller's own muster session: the Tools step shows it while the author
 * composes, the agent page shows a viewer what the agent can use through them.
 * Never persisted (per user) and re-read when the muster plugin's sign-in
 * completes (its `['muster']` invalidation) — see `lib/queryKeys.ts`.
 */
export function useToolsetResolution(
  installation: string | undefined,
  selectors: string[],
): ToolsetResolution {
  const musterApi = useMusterPluginApi();
  const enabled =
    Boolean(installation) && Boolean(musterApi) && selectors.length > 0;

  const { data, error, isPending, fetchStatus, refetch } = useQuery({
    queryKey: musterToolsetResolutionQueryKey(installation ?? '', selectors),
    enabled,
    refetchInterval: connectingServersRefetchInterval,
    queryFn: () =>
      musterApi!
        .filterTools({
          installation,
          toolset: selectors,
          limit: RESOLUTION_PAGE_SIZE,
        })
        // The portal refusing the session token is said as that, never in
        // its words (`lib/portalSession.ts`).
        .catch(failure => {
          throw portalSessionError(failure);
        }),
    // A refused toolset stays refused; retrying only delays the message.
    retry: false,
  });
  const isLoading = isAwaitingData({ isPending, fetchStatus });

  if (!musterApi) {
    return { ...empty, isLoading: false, status: 'unavailable' };
  }
  if (!enabled) {
    return { ...empty, isLoading: false, status: 'idle' };
  }
  if (error) {
    const message = (error as Error).message;
    return {
      ...empty,
      isLoading: false,
      status: isUnknownPresetError(message) ? 'unknown-preset' : 'error',
      error: message,
      sessionEnded: error instanceof PortalSessionEndedError,
      refused: isToolsetRefusal(error),
      refetch,
    };
  }
  if (!data) {
    return { ...empty, isLoading, status: 'loading' };
  }
  if (!toolsetWasEvaluated(data)) {
    return { ...empty, isLoading: false, status: 'unsupported' };
  }
  return {
    tools: data.tools ?? [],
    unmatched: data.connecting?.length ? [] : (data.toolset_unmatched ?? []),
    connecting: data.connecting,
    truncated: Boolean(data.truncated),
    isLoading: false,
    status: 'resolved',
  };
}
