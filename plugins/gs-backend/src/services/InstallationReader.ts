import {
  AuthService,
  BackstageCredentials,
  BackstageUserPrincipal,
  DiscoveryService,
  RootConfigService,
} from '@backstage/backend-plugin-api';
import {
  ManagementClusterVersionCell,
  SUBJECT_TOKEN_HEADER,
} from '@giantswarm/backstage-plugin-gs-common';

/**
 * Bounds one installation's whole answer (token exchange and every read after
 * it), so an unreachable one cannot hold the caller. The muster broker issues
 * a person's cold exchanges for a full fleet one after another, about six
 * seconds for the last of 28; a reachable cluster answers in under two
 * seconds after that.
 */
export const INSTALLATION_DEADLINE_MS = 15_000;

/**
 * The Kubernetes plugin's auth providers it authenticates on the server, with
 * no token from the browser.
 */
const SERVER_SIDE_AUTH_PROVIDERS = new Set([
  'aws',
  'azure',
  'googleServiceAccount',
  'localKubectlProxy',
  'serviceAccount',
]);

export const NOT_SIGNED_IN: ManagementClusterVersionCell = {
  state: 'failed',
  reason: 'Not signed in',
  detail: 'Not signed in to the installation: sign in to the portal again',
};
const TIMED_OUT: ManagementClusterVersionCell = {
  state: 'failed',
  reason: 'Timed out',
  detail: `The installation did not answer within ${
    INSTALLATION_DEADLINE_MS / 1000
  } seconds`,
};
const UNREACHABLE: ManagementClusterVersionCell = {
  state: 'failed',
  reason: 'Unreachable',
  detail: "The installation's API server could not be reached",
};
const BROKER_UNAVAILABLE: ManagementClusterVersionCell = {
  state: 'failed',
  reason: 'Token broker unavailable',
  detail: 'The cluster token broker could not be reached; try again shortly',
};
const EXCHANGE_FAILED: ManagementClusterVersionCell = {
  state: 'failed',
  reason: 'Token exchange failed',
  detail: "The cluster token broker did not issue the installation's token",
};
export const READ_FAILED: ManagementClusterVersionCell = {
  state: 'failed',
  reason: 'Read failed',
  detail: "The installation's versions could not be read",
};

/** The cell for a failed management cluster response. */
export function failedStatus(status: number): ManagementClusterVersionCell {
  switch (status) {
    case 401:
      return NOT_SIGNED_IN;
    case 403:
      return {
        state: 'failed',
        reason: 'Access forbidden',
        detail: 'You may not read this from the management cluster',
      };
    case 404:
      return {
        state: 'failed',
        reason: 'API not found',
        detail: "The portal does not know the installation's API server",
      };
    default:
      return {
        state: 'failed',
        reason: `HTTP ${status}`,
        detail: `The management cluster answered HTTP ${status}`,
      };
  }
}

/** A read that failed, with the cell it shows. */
export class ReadFailed extends Error {
  constructor(readonly cell: ManagementClusterVersionCell) {
    super(cell.state === 'failed' ? cell.reason : 'read failed');
  }
}

/** The cell for anything a read threw: a timeout, a refused connection, a bad body. */
export function failedCell(
  error: unknown,
  signal: AbortSignal,
): ManagementClusterVersionCell {
  if (error instanceof ReadFailed) {
    return error.cell;
  }
  const name = (error as Error | undefined)?.name;
  if (signal.aborted || name === 'TimeoutError' || name === 'AbortError') {
    return TIMED_OUT;
  }
  // What fetch rejects with when it cannot connect at all.
  return error instanceof TypeError ? UNREACHABLE : READ_FAILED;
}

export type Installation = {
  name: string;
  /**
   * How the backend authenticates to the cluster as the person: the main
   * session itself, a token from the cluster-token route, or nothing (the
   * Kubernetes plugin authenticates on the server).
   */
  token: 'main' | 'exchanged' | 'none';
  /** `Backstage-Kubernetes-Authorization-*` header the token goes in. */
  authHeader?: string;
};

/** What every installation's read uses alike: resolved once per request. */
export type Clients = {
  kubernetesUrl: string;
  kubernetesToken: string;
  authUrl: string;
  authToken: string;
};

/**
 * A GET of a path on one installation's API server as the person: the body,
 * undefined for a 404, and a {@link ReadFailed} for any other failed status.
 */
export type InstallationGet = <T>(path: string) => Promise<T | undefined>;

/**
 * Reads management clusters as one person: the main installation with their
 * main Dex session, each one covered by the cluster token broker with the
 * token the cluster-token route exchanges it for, each one the Kubernetes
 * plugin authenticates to itself as is, all through the Kubernetes plugin's
 * proxy. The others (their own OIDC sign-in, or a `backendUrl` override) are
 * left to the browser.
 */
export class InstallationReader {
  constructor(
    private readonly options: {
      config: RootConfigService;
      auth: AuthService;
      discovery: DiscoveryService;
    },
  ) {}

  /**
   * The installations the portal is connected to (`gs.installations` with an
   * `authProvider`), split into the ones this backend reads as the person and
   * the ones only the browser can: the frontend's own rule
   * (`GSAuthProviders.isBrokerCovered`), and a `backendUrl` override, whose
   * cluster another backend serves.
   */
  installations(): { read: Installation[]; readInBrowser: string[] } {
    const { config } = this.options;
    const mainProvider = config.getOptionalString('gs.authProvider');
    const broker = config.getOptionalConfig('gs.clusterTokenBroker');
    const musterBroker = Boolean(broker?.getOptionalString('tokenUrl'));
    const dexTargets = new Set(broker?.getOptionalConfig('targets')?.keys());

    const read: Installation[] = [];
    const readInBrowser: string[] = [];
    const installations = config.getOptionalConfig('gs.installations');
    for (const name of installations?.keys() ?? []) {
      const installation = installations!.getConfig(name);
      const authProvider = installation.getOptionalString('authProvider');
      if (!authProvider) {
        continue;
      }
      if (installation.getOptionalString('backendUrl')) {
        readInBrowser.push(name);
        continue;
      }
      if (SERVER_SIDE_AUTH_PROVIDERS.has(authProvider)) {
        read.push({ name, token: 'none' });
        continue;
      }
      if (authProvider !== 'oidc') {
        readInBrowser.push(name);
        continue;
      }

      const oidcTokenProvider =
        installation.getOptionalString('oidcTokenProvider');
      const authHeader = [
        'Backstage-Kubernetes-Authorization-oidc',
        oidcTokenProvider,
      ]
        .filter(Boolean)
        .join('-');
      if (mainProvider && oidcTokenProvider === mainProvider) {
        read.push({ name, token: 'main', authHeader });
      } else if (
        mainProvider &&
        (dexTargets.has(name) ||
          (musterBroker &&
            Boolean(installation.getOptionalString('clusterTokenAudience'))))
      ) {
        read.push({ name, token: 'exchanged', authHeader });
      } else {
        readInBrowser.push(name);
      }
    }
    return { read, readInBrowser };
  }

  /** The Kubernetes plugin's proxy and the auth plugin's route, as the person. */
  async clients(
    credentials: BackstageCredentials<BackstageUserPrincipal>,
  ): Promise<Clients> {
    const { auth, discovery } = this.options;
    const [kubernetesUrl, kubernetes, authUrl, authPlugin] = await Promise.all([
      discovery.getBaseUrl('kubernetes'),
      auth.getPluginRequestToken({
        onBehalfOf: credentials,
        targetPluginId: 'kubernetes',
      }),
      discovery.getBaseUrl('auth'),
      auth.getPluginRequestToken({
        onBehalfOf: credentials,
        targetPluginId: 'auth',
      }),
    ]);
    return {
      kubernetesUrl,
      kubernetesToken: kubernetes.token,
      authUrl,
      authToken: authPlugin.token,
    };
  }

  /**
   * A GET on the installation as the person, its token exchanged first when
   * the installation needs one. Throws a {@link ReadFailed} for a token that
   * could not be had; every read honours `signal`.
   */
  async connect(
    installation: Installation,
    clients: Clients,
    subjectToken: string,
    signal: AbortSignal,
  ): Promise<InstallationGet> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${clients.kubernetesToken}`,
      'Backstage-Kubernetes-Cluster': installation.name,
    };
    if (installation.authHeader) {
      headers[installation.authHeader] =
        installation.token === 'main'
          ? subjectToken
          : await this.clusterToken(
              installation.name,
              clients,
              subjectToken,
              signal,
            );
    }
    return async <T>(path: string): Promise<T | undefined> => {
      const response = await fetch(`${clients.kubernetesUrl}/proxy${path}`, {
        headers,
        signal,
      });
      if (response.status === 404) {
        return undefined;
      }
      if (!response.ok) {
        throw new ReadFailed(failedStatus(response.status));
      }
      return (await response.json()) as T;
    };
  }

  /**
   * The installation's token from the cluster-token route, which answers a
   * rejected subject token with 502 `subject_invalid`, a broker it could
   * not reach with 502 `broker_unreachable` / `broker_unavailable`, and a
   * broker that did not answer in time with 502 `broker_timeout`.
   */
  private async clusterToken(
    name: string,
    clients: Clients,
    subjectToken: string,
    signal: AbortSignal,
  ): Promise<string> {
    let response: Response;
    try {
      response = await fetch(
        `${clients.authUrl}/cluster-token/${encodeURIComponent(name)}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${clients.authToken}`,
            [SUBJECT_TOKEN_HEADER]: subjectToken,
          },
          signal,
        },
      );
    } catch (error) {
      throw signal.aborted ? error : new ReadFailed(BROKER_UNAVAILABLE);
    }
    const body = (await response.json().catch(() => ({}))) as {
      token?: string;
      reason?: string;
    };
    if (response.ok && body.token) {
      return body.token;
    }
    if (
      response.status === 401 ||
      response.status === 403 ||
      body.reason === 'subject_invalid'
    ) {
      throw new ReadFailed(NOT_SIGNED_IN);
    }
    if (
      body.reason === 'broker_unreachable' ||
      body.reason === 'broker_unavailable'
    ) {
      throw new ReadFailed(BROKER_UNAVAILABLE);
    }
    if (body.reason === 'broker_timeout' || signal.aborted) {
      throw new ReadFailed(TIMED_OUT);
    }
    throw new ReadFailed(EXCHANGE_FAILED);
  }
}
