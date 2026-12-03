---
'@giantswarm/backstage-plugin-auth-backend-module-gs': minor
'@giantswarm/backstage-plugin-gs-node': minor
'@giantswarm/backstage-plugin-muster-backend': patch
'@giantswarm/backstage-plugin-gs-backend': patch
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-kubernetes-react': patch
---

The cluster-token route coalesces exchanges per person, installation and subject token. Failed broker responses are cached for `gs.clusterTokenBroker.failedExchangeTtl` (default 30 seconds, `0s` disables it); transport failures and the new `broker_timeout` reason are not cached. Broker requests have a 10-second deadline, form-encoded client credentials, redirect rejection and validated token responses. `invalid_grant`, `invalid_token`, muster's `invalid_request` (RFC 8693 §2.2.2) and Dex's `access_denied` count as a rejected subject token (`subject_invalid`); Dex's `invalid_request` (a malformed request) and a bare 401 map to `exchange_failed`, and a 429 to `broker_unavailable`. Cached cluster tokens are keyed by the subject token's hash too, so a token minted for one session is never handed to another. The frontend knows `broker_client_invalid`. A rejected subject token, muster reachability refusals and failed refreshes log at `info`; broker faults (client authentication refused, 503, an exchange the broker rejects, an invalid token response, a timeout, an unreachable broker) stay at `warn`. No log carries broker response bodies or identity values. `gs-node` exports the in-memory `SharedCallCache` used by token exchanges and muster usage reads.
