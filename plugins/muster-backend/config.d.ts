export interface Config {
  /** Configuration for the muster plugin */
  muster?: {
    /**
     * Name of the entry in the `aiChat.mcp` server list that points at the
     * muster MCP server. Used only for the legacy single-installation setup
     * (when `muster.installations` is not set). Defaults to `muster`.
     */
    serverName?: string;

    /**
     * File holding the portal backend's own projected ServiceAccount token
     * for muster (audience `muster`), sent beside the person's token to
     * muster's decision API and sign-in handoff endpoint
     * (`X-Muster-Approval-Client`): muster takes a person's approval decision
     * from the portal only with it. Read on every request (the kubelet
     * rotates it). Defaults to
     * `/var/run/secrets/muster.giantswarm.io/serviceaccount/token`, where the
     * Agent Platform chart projects it; `agentlab portal dev` points it at a
     * token it mints for the lab portal's ServiceAccount.
     */
    workloadTokenFile?: string;

    /**
     * The installation whose muster gets the workload token above: the one
     * the portal's ServiceAccount belongs to, where the token is valid. No
     * other muster receives it, so inline approval and the sign-in handoff
     * work there only. Defaults to the `gs.installations` entry whose
     * `oidcTokenProvider` is `gs.authProvider` (the home installation), else
     * the only muster installation.
     */
    workloadInstallation?: string;

    /**
     * The muster installations the proxy targets: every muster this portal
     * reaches, each with its endpoint. Nothing is derived from
     * `gs.installations`. Routes select the active installation via the
     * `?installation=<name>` query parameter. When nothing is listed here,
     * the proxy falls back to the legacy single `aiChat.mcp` entry selected
     * by `serverName`.
     */
    installations?: Array<{
      /**
       * Stable installation id used for routing and as the client cache scope,
       * the installation's `gs.installations` key.
       */
      name: string;
      /**
       * Muster MCP aggregator endpoint, e.g. https://muster.<mc>.<domain>/mcp.
       */
      url: string;
      /**
       * Marks this installation as requiring a per-user token: requests
       * without a forwarded token are rejected with 401, and `/installations`
       * reports it as `requiresAuth`.
       *
       * Which token the frontend forwards depends on the installation. For the
       * HOME installation (the `gs.installations` entry whose
       * `oidcTokenProvider` is `gs.authProvider`; the only installation on a
       * standalone install) it is this provider's token -- with no dedicated
       * `mcp-*` provider configured, the person's main-login Dex ID token,
       * which the home muster trusts. For every OTHER installation the value
       * is not used to pick a token: the frontend forwards the token the
       * cluster token broker mints for that installation (issued by its own
       * Dex, `aud: [dex-k8s-authenticator, …]`), which that muster trusts and
       * the kagent/model-manager proxies already send. The frontend reads it
       * from the signed-in config (a provider name, not a secret).
       */
      authProvider?: string;
      /**
       * Where this muster serves its own pages (its approval page and sign-in
       * start): muster's `muster.oauth.mcpClient.publicUrl`. Needed only when
       * that is not on the host of `url` (a `url` that reaches muster from
       * inside the cluster, say): the portal returns a person to the session
       * from muster's pages only for links there, and otherwise trusts the
       * origin of `url`. Reported by `GET /installations`.
       */
      publicUrl?: string;
      /** Static headers added to every request to this installation. */
      headers?: { [key: string]: string };
      /**
       * Name of the MCP server (as registered in muster) fronting this
       * installation's own Prometheus/Mimir, used by the MCP usage view.
       * Defaults to the `<name>-mcp-prometheus` naming convention, then to
       * the only prometheus-ish server registered.
       */
      prometheusServer?: string;
    }>;
  };
}
