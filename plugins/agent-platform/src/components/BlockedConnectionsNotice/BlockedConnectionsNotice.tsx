import { useRouteRef } from '@backstage/frontend-plugin-api';

import { useEgressBlocks } from '../../hooks/useEgressBlocks';
import { NOTICE_BLOCK_WINDOW } from '../../lib/egressBlocks';
import { BLOCKED_CONNECTIONS_COPY as COPY } from '../../lib/egressCopy';
import { listOf } from '../../lib/listOf';
import { blockedConnectionsRouteRef } from '../../routes';
import { blockWindowSearch } from '../BlockWindowSelect';
import { EntryCard } from '@giantswarm/backstage-plugin-ui-react';

/**
 * The Network policies tab's pointer to Blocked outgoing connections: how
 * many destinations the egress gateway refused on the installations in scope
 * in the last 30 days, shown only when it refused any or some installation
 * could not be checked. Counts only, so it reads no Session. A neutral row
 * linking to the list (`EntryCard`, as Model hosting on Customize › Models),
 * not an alert.
 */
export function BlockedConnectionsNotice() {
  const listRoute = useRouteRef(blockedConnectionsRouteRef);
  const blocks = useEgressBlocks({
    window: NOTICE_BLOCK_WINDOW,
    withSessions: false,
    enabled: listRoute !== undefined,
  });
  const count = blocks.destinations.length;
  // A count speaks only for what was read: the rest is named as unchecked,
  // and nothing is said when nothing could be read.
  const unchecked = blocks.failures.map(failure => failure.installation);
  if (!listRoute || blocks.isLoading || blocks.read.length === 0) {
    return null;
  }
  if (count === 0 && unchecked.length === 0 && !blocks.environmentsUnread) {
    return null;
  }
  let uncheckedText: string | undefined;
  if (unchecked.length > 0) {
    uncheckedText = COPY.noticeUnchecked(listOf(unchecked));
  } else if (blocks.environmentsUnread) {
    uncheckedText = COPY.noticeUncheckedEnvironments;
  }
  let description: string;
  if (count === 0) {
    description = uncheckedText ?? '';
  } else if (uncheckedText) {
    description = `${COPY.noticeOn(count, listOf(blocks.read))} ${uncheckedText}`;
  } else {
    description = COPY.notice(count);
  }
  return (
    <EntryCard
      href={`${listRoute()}${blockWindowSearch(NOTICE_BLOCK_WINDOW)}`}
      title={COPY.noticeLink}
      description={description}
    />
  );
}
