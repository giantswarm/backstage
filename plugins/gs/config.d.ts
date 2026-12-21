/**
 * Configuration of the Giant Swarm plugin.
 *
 * Two tiers reach the browser. `@visibility frontend` marks what the sign-in
 * page needs before anyone is signed in; it is served to every visitor in the
 * unauthenticated `index.html`, so it is the minimum: the main provider, the
 * login scopes, the two sign-in cards. Everything else here keeps the default
 * (backend) visibility and reaches the browser through the authenticated
 * `GET /api/gs/config` after sign-in, listed in the gs-backend plugin's
 * `SIGNED_IN_CONFIG_PATHS` and read through
 * `@giantswarm/backstage-plugin-gs-react`. A new key that the browser reads
 * goes there; `@visibility frontend` is only for what the sign-in needs.
 */
export interface Config {
  gs?: {
    /**
     * Serve the Kubernetes API of the installations from built-in fixtures
     * instead of the clusters: one installation, `meadow` (which
     * `gs.installations` must name), with the Agent Platform's API groups and
     * no objects, for local development and layout checks without a cluster.
     * No effect in a production build, which contains no fixture code
     * (docs/fixtures.md). Never set on a deployed portal.
     * @visibility frontend
     */
    fixtures?: boolean;
    /** Optional parts of the portal, each off unless enabled here. */
    features?: {
      /**
       * The Platform section of the Agent Platform shell (`/platform`, the
       * clusters list) with its rail item. Off by default: without it,
       * neither the route nor the rail item exists. Public because the app
       * decides which pages to mount as it starts, before sign-in.
       */
      platformSection?: {
        /** @visibility frontend */
        enabled?: boolean;
      };
      /**
       * The Software section of the Agent Platform shell (`/software`, the
       * apps list) with its rail item. Off by default: without it, neither
       * the route nor the rail item exists. Public because the app decides
       * which pages to mount as it starts, before sign-in.
       */
      softwareSection?: {
        /** @visibility frontend */
        enabled?: boolean;
      };
    };
    /**
     * Groups whose members the portal treats as Giant Swarm staff (the
     * cluster-access and SSH cards), matched against the installation
     * token's `groups`. Signed-in config.
     */
    adminGroups?: string[];

    /**
     * Name of the main login provider under `auth.providers`; the sign-in
     * page initiates its flow, so it is public. Unset (local development,
     * fixture mode), the guest signs in.
     * @visibility frontend
     */
    authProvider?: string;

    /**
     * Settings shared by the Giant Swarm OIDC login providers (the main sign-in
     * provider, the per-installation cluster-access providers and the `mcp-*`
     * providers). Both scope lists are requested by the sign-in itself, so
     * they are public.
     */
    auth?: {
      /**
       * Full replacement for the default base scope set (`openid profile
       * email groups offline_access`), for issuers that reject scopes they
       * don't know. Google fails the whole authorization request on
       * `groups`/`offline_access` and needs `[openid, profile, email]` here.
       * Unset keeps the default base set.
       * @visibility frontend
       */
      scopes?: string[];

      /**
       * OIDC scopes requested on top of the base scope set (`openid profile
       * email groups offline_access`, or `scopes` when set). Applies to every
       * login provider, and has no
       * default: an issuer-specific scope belongs to the deployment.
       *
       * A Dex deployment needs `federated:id`, which carries the
       * `federated_claims` the sign-in resolver maps onto a catalog entity, and
       * a cross-client `audience:server:client_id:<client>` scope for every
       * client whose audience a forwarded token must satisfy. Keycloak and
       * Entra ID reject both, and need no extra scope at all.
       *
       * Widening this list (or `scopes`) on a running instance signs everyone
       * in again: an existing session was granted the previous set, a token
       * refresh cannot add a scope to that grant, and the login provider
       * refuses to refresh a session with fewer scopes than the configuration
       * now requests. The next page load starts a fresh sign-in (a popup) that
       * asks for the new set; no manual sign-out is needed.
       * @visibility frontend
       */
      extraScopes?: string[];
    };

    /**
     * Sign-in page card of the main login provider. The defaults name Dex,
     * the Giant Swarm fleet's IdP; a deployment backed by another OIDC
     * issuer (Google, Keycloak, Entra ID) overrides these so the card
     * matches what actually handles the login. Rendered before sign-in, so
     * public.
     */
    signInProvider?: {
      /**
       * Card title. Default: `Dex`.
       * @visibility frontend
       */
      title?: string;
      /**
       * Card message. Default: `Sign in using Dex`. The Agent Platform's
       * sign-in page shows only a message other than the default, as the
       * default just repeats its button.
       * @visibility frontend
       */
      message?: string;
    };

    /**
     * Second sign-in card next to the main provider's, signing in through the
     * same OIDC login provider but pinned to another Dex connector
     * (`connector_id` on the authorization request). The main card uses the
     * deployment's default connector -- set it with the login provider's
     * `startUrlSearchParams.connector_id` -- and this card is the fallback for
     * people that connector cannot sign in. Both cards yield the same portal
     * session. Without `connectorId` the login page shows the main card alone
     * and signs in automatically. Rendered before sign-in, so public.
     */
    signInFallbackProvider?: {
      /**
       * Dex connector id, e.g. `giantswarm-ad`. Optional as the login page
       * treats it: without it the card is not shown.
       * @visibility frontend
       */
      connectorId?: string;
      /**
       * Card title. Default: `Other identity provider`.
       * @visibility frontend
       */
      title?: string;
      /**
       * Card message. Default: `Sign in through another identity
       * provider`. The Agent Platform's sign-in page shows only a message
       * other than the default, as the default just repeats its button.
       * @visibility frontend
       */
      message?: string;
    };

    /**
     * Cluster token broker used to silently mint per-management-cluster
     * tokens from the user's main Dex session, replacing the per-cluster OAuth
     * popups for covered installations: muster (`tokenUrl`) for every
     * installation, an installation's own Dex (`targets`) for the ones listed
     * there, or both, the targets winning for their installations. At least
     * one of the two is required.
     */
    clusterTokenBroker?: {
      /**
       * OAuth token endpoint of the muster broker, e.g.
       * https://muster.example.com/oauth/token. Its presence enables the silent
       * broker path for every installation in the frontend, which learns it
       * from the signed-in config: the URL names an internal host.
       */
      tokenUrl?: string;
      /**
       * Confidential client ID registered with the muster broker; required
       * with `tokenUrl`.
       * @visibility backend
       */
      clientId?: string;
      /**
       * Required with `tokenUrl`.
       * @visibility secret
       */
      clientSecret?: string;
      /**
       * Installations whose own Dex mints their cluster token, for a portal
       * without muster: the RFC 8693 exchange with Dex's `connector_id`
       * extension. The installation is broker-covered without
       * `clusterTokenAudience`. The frontend learns only the installation
       * names (signed-in config); every field is required.
       */
      targets?: {
        [installationName: string]: {
          /**
           * The installation's Dex token endpoint, e.g.
           * https://dex.example.gigantic.io/token.
           * @visibility backend
           */
          tokenUrl: string;
          /**
           * Confidential client on that Dex the portal exchanges as.
           * @visibility backend
           */
          clientId: string;
          /**
           * @visibility secret
           */
          clientSecret: string;
          /**
           * The Dex OIDC connector that trusts the portal's main Dex issuer.
           * @visibility backend
           */
          connectorId: string;
          /**
           * Scope of the issued id_token, including Dex's cross-client scope
           * for the apiserver's client, e.g.
           * `openid email groups audience:server:client_id:dex-k8s-authenticator`.
           * @visibility backend
           */
          scopes: string;
        };
      };
      /**
       * How long a failed exchange is answered again without asking the
       * broker, for one person, installation and subject token, e.g. `30s` or
       * `PT1M`. `0s` turns it off. Default 30 seconds. Transport failures and
       * timeouts are never kept.
       * @visibility backend
       */
      failedExchangeTtl?: string;
      /**
       * Optional scope sent with the RFC 8693 exchange request. Usually unset:
       * the broker's per-audience configuration owns the scope set.
       * @visibility backend
       */
      scope?: string;
    };

    /**
     * GitHub as the signed-in person for Backstage's standard GitHub auth API
     * (`githubAuthApiRef`, used by the GitHub Actions and Pull Requests tabs,
     * `ScmAuth` and the scaffolder pickers) without a GitHub App or GitHub
     * login in the portal: the token is the person's own GitHub grant held
     * by muster (the grant behind `plans.muster` / `roadmap.muster`),
     * released to the portal's backend through muster's token broker
     * (`gs.clusterTokenBroker` credentials, RFC 8693, audience
     * `brokerAudience`). A person without a grant is sent through muster's
     * connect once -- a full-page bounce that comes straight back for an App
     * they already authorized at their login -- never a "Login Required"
     * dialog. Signing out of GitHub in the settings revokes the grant in
     * muster for every session. Unset keeps the upstream GitHub auth
     * provider (`auth.providers.github`); a portal with neither does not
     * offer the GitHub Actions and Pull Requests tabs.
     */
    github?: {
      /**
       * Audience of the broker grant target that releases the GitHub grant
       * (`tokenExchangeBroker.targets.<audience>.grantIssuer` in muster).
       * Its presence switches the frontend's GitHub auth API to muster. The
       * app decides that when it constructs its utility APIs, before anyone
       * is signed in, so this stays public: an audience name, and the one
       * key of this block the browser sees.
       * @visibility frontend
       */
      brokerAudience: string;
      /**
       * Choose exactly one of server or app for GitHub sign-in
       * (`core_auth_login`) and sign-out (`core_auth_logout`).
       * @visibility backend
       */
      muster: {
        /** Name of a Muster installation resolved from portal configuration. */
        installation: string;
        /** Name of the MCPServer in that muster, e.g. `github`. */
        server?: string;
        /** Name of the provider App in muster, e.g. `github`, independent of any MCPServer. */
        app?: string;
        /** Tool prefix muster exposes the server's tools under; default: the server name. */
        toolPrefix?: string;
      };
    };

    /**
     * Link templates on the cluster details page. They carry the fleet's
     * hostnames, so they are signed-in config.
     */
    clusterDetails?: {
      resources?: {
        label: string;
        icon: string;
        url: string;
        clusterType?: 'management' | 'workload';
      }[];
    };

    /** Link templates on the deployment details page. Signed-in config. */
    deploymentDetails?: {
      resources?: {
        label: string;
        icon: string;
        url: string;
      }[];
    };

    /** Links on the home page. Signed-in config. */
    homepage?: {
      resources?: {
        label: string;
        icon: string;
        url: string;
      }[];
    };

    /**
     * The full installations map is intentionally backend-only: shipping it to
     * the unauthenticated frontend config deanonymizes customers (via
     * `baseDomain`) and leaks the installation topology. The SPA reads it from
     * the signed-in config after sign-in.
     * @visibility backend
     */
    installations: {
      [installationName: string]: {
        pipeline: string;
        providers?: string[];
        authProvider: string;
        oidcTokenProvider?: string;
        /**
         * Audience requested from the cluster token broker for this
         * installation (typically the installation name). Setting it marks the
         * installation as fully covered by the broker and removes its entry
         * from the provider settings page. Without it (and without a Dex
         * target) the installation's token is never requested from muster.
         */
        clusterTokenAudience?: string;
        backendUrl?: string;
        baseDomain?: string;
        region?: string;
        /**
         * Whether the installation runs the Giant Swarm observability stack
         * (Mimir at `observability.<baseDomain>`). Defaults to true. Standalone
         * installations set this to false so metrics-backed UI renders neutral
         * "unavailable" states instead of errors — `baseDomain` alone can't
         * carry this meaning because other features (e.g. agent avatars)
         * require it on every installation.
         */
        mimirEnabled?: boolean;
        /**
         * Where the installation's metrics are queried, when not in its own
         * Mimir: for a platform on a workload cluster whose series land in
         * its management cluster's Mimir. `mimirEnabled: false` still turns
         * the metrics off.
         */
        mimir?: {
          /**
           * The Mimir's address, without `/prometheus`. Defaults to
           * `https://observability.<baseDomain>`.
           */
          url?: string;
          /**
           * The tenant (`X-Scope-OrgID`), not empty. Defaults to
           * `giantswarm`.
           */
          tenant?: string;
          /**
           * Label matchers added to every series selector of every query of
           * the installation, as label name to value, e.g.
           * `cluster_id: <workload cluster>`. A query that can't carry them
           * is refused, never sent without them: one about another cluster
           * reads as no data, one that doesn't parse as an error. Values must
           * not be empty.
           */
          matchers?: { [label: string]: string };
        };
        /**
         * The currency the Agent Platform shows costs in for this
         * installation. The gateway prices calls in USD, so `usdRate` is the
         * amount of `code` one USD buys. A code other than USD without a
         * `usdRate` shows USD. Defaults to USD.
         */
        currency?: {
          /** ISO 4217 code, e.g. EUR. */
          code: string;
          usdRate?: number;
        };
        apiVersionOverrides?: {
          [pluralKind: string]: string;
        };
        /** Backend routing settings for this installation, rendered by Platform Manager. */
        agentPlatform?: {
          muster?: {
            /** Whether to derive a Muster route. Unset keeps base-domain derivation. */
            enabled?: boolean;
          };
          kagent?: {
            /** Whether to derive a kagent route when the kagent allowlist is absent. */
            enabled?: boolean;
          };
          agentgateway?: {
            /**
             * HTTPS origin of the agentgateway tunnel. Muster uses its /mcp route;
             * kagent uses the gRPC service routes on the same origin.
             */
            origin?: string;
          };
          credentialApi?: {
            /**
             * HTTPS origin of the installation's credential-api page
             * (`https://credentials.<baseDomain>` with the agent-platform
             * chart's default). The portal names a URL elicitation on it as the
             * installation's credential page, in its own words.
             * The only key of `agentPlatform` the signed-in config serves.
             */
            origin?: string;
          };
        };
      };
    };

    /**
     * Which Kubernetes annotations the cluster and deployment pages show, and
     * how. Signed-in config.
     */
    friendlyAnnotations?: {
      selector: string;
      key?: string;
      valueMap?: {
        [v: string]: string;
      };
    }[];

    /**
     * Which Kubernetes labels the cluster and deployment pages show, and how.
     * Signed-in config.
     */
    friendlyLabels?: {
      selector: string;
      key?: string;
      valueMap?: {
        [v: string]: string;
      };
      variant?: string;
    }[];

    /** End-of-life dates per Kubernetes minor version. Signed-in config. */
    kubernetesVersions?: {
      [minorVersion: string]: {
        eolDate: string;
        minorVersion: string;
      };
    };

    /** Tuning of the frontend's Kubernetes proxy client. Signed-in config. */
    kubernetes?: {
      /**
       * Per-request timeout (in milliseconds) for the Kubernetes proxy. Bounds
       * how long an unreachable management cluster can keep a request in-flight
       * before it becomes a fast, typed per-cluster error, so a single down
       * cluster cannot freeze the whole clusters list. Defaults to 10000.
       */
      proxyTimeoutMs?: number;
      /**
       * Maximum number of simultaneous in-flight Kubernetes proxy requests
       * across the whole app (including broker token mints). Bounds the
       * startup fan-out when every configured installation connects at once,
       * which otherwise overwhelms the broker and apiservers and produces
       * spurious timeouts that only resolve on retry. Defaults to 6.
       */
      proxyMaxConcurrency?: number;
    };

    /** How the sidebar checks cluster access. Signed-in config. */
    clusterAccess?: {
      /**
       * Whether the backend checks the person's access to every installation
       * it can read as them, in one request per page
       * (`GET /api/gs/installations/access`). When false, the browser probes
       * each broker-covered installation itself. Defaults to true.
       */
      readOnServer?: boolean;
    };
  };
}
