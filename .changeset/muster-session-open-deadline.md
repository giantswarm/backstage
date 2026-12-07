---
'@giantswarm/backstage-plugin-gs-node': minor
'@giantswarm/backstage-plugin-muster-backend': patch
---

Opening an MCP session to a muster now has one deadline for the whole sequence, `MUSTER_SESSION_OPEN_TIMEOUT_MS` (5 s): protocol discovery, the fallback to `initialize` and every connection they open. Before, only each connection was bounded, and a cold call to an endpoint that never answered took about 16 s. A 404 while opening the session now reads "no MCP endpoint answers at this address" instead of "the MCP session was lost", and the call is not retried. `MusterUnreachableError` carries `reason` and `endpointUnreachable`, and `ReachabilityCache` gains `markUnreachable(url, reason)`.

When no session can be opened at an installation's address (deadline, failed connection, or a 404), muster-backend refuses the next calls to it at once, for the reachability cache's negative TTL, instead of waiting for the same failure on every call.
