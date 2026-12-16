import { useRouteRef } from '@backstage/frontend-plugin-api';
import { Alert, Link } from '@backstage/ui';

import { useEgressBlocks } from '../../hooks/useEgressBlocks';
import { NOTICE_BLOCK_WINDOW } from '../../lib/egressBlocks';
import { BLOCKED_CONNECTIONS_COPY as COPY } from '../../lib/egressCopy';
import { blockedConnectionsRouteRef } from '../../routes';
import { blockWindowSearch } from '../BlockWindowSelect';

/**
 * The Network policies tab's pointer to Blocked outgoing connections: how
 * many destinations the egress gateway refused on the installations in scope
 * in the last 30 days, shown only when it refused any. Counts only, so it
 * reads no Session.
 */
export function BlockedConnectionsNotice() {
  const listRoute = useRouteRef(blockedConnectionsRouteRef);
  const blocks = useEgressBlocks({
    window: NOTICE_BLOCK_WINDOW,
    withSessions: false,
    enabled: listRoute !== undefined,
  });
  const count = blocks.destinations.length;
  if (!listRoute || count === 0) {
    return null;
  }
  return (
    <Alert
      status="info"
      title={COPY.notice(count)}
      description={
        <Link href={`${listRoute()}${blockWindowSearch(NOTICE_BLOCK_WINDOW)}`}>
          {COPY.noticeLink}
        </Link>
      }
    />
  );
}
