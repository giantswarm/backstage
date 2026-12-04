import { mockServices } from '@backstage/backend-test-utils';
import { AuthService } from '@backstage/backend-plugin-api';
import { JsonObject } from '@backstage/types';
import { InstallationReader } from '../InstallationReader';

const CAPI = 'cluster.x-k8s.io';

export type Cluster = {
  /** `/version` of the API server; a number is an HTTP error status, 'hang' runs into the timeout. */
  version: string | number | 'hang';
  /** The release label of the management cluster's own Cluster. */
  release?: string;
  /** The installation serves no CAPI. */
  noCapi?: boolean;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** What the cluster-token route answers: a token, or its 502 with the reason. */
export type Mint =
  { token: true } | { status: number; reason?: string } | 'down';

/** The auth plugin's cluster-token route and the Kubernetes proxy for a fleet. */
export function backend(
  fleet: Record<string, Cluster>,
  mint: Mint = { token: true },
) {
  return jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = init?.headers as Record<string, string>;
    const minted = url.match(/^http:\/\/auth\/cluster-token\/(.+)$/);
    if (minted) {
      if (mint === 'down') {
        throw new TypeError('fetch failed');
      }
      return 'token' in mint
        ? json({ token: `token-${minted[1]}`, expiresInSeconds: 600 })
        : json(
            { error: 'Token exchange failed', reason: mint.reason },
            mint.status,
          );
    }
    const name = headers['Backstage-Kubernetes-Cluster'];
    const cluster = fleet[name];
    const path = url.replace('http://kubernetes/proxy', '');
    if (path === '/version') {
      if (cluster.version === 'hang') {
        // What fetch rejects with once `AbortSignal.timeout` fires.
        throw new DOMException('The operation timed out.', 'TimeoutError');
      }
      return typeof cluster.version === 'number'
        ? json({}, cluster.version)
        : json({ gitVersion: cluster.version });
    }
    if (path === `/apis/${CAPI}`) {
      return cluster.noCapi
        ? json({}, 404)
        : json({ preferredVersion: { groupVersion: `${CAPI}/v1beta2` } });
    }
    if (
      path ===
      `/apis/${CAPI}/v1beta2/namespaces/org-giantswarm/clusters/${name}`
    ) {
      return json({
        metadata: {
          name,
          labels: cluster.release
            ? { 'release.giantswarm.io/version': cluster.release }
            : {},
        },
      });
    }
    return json({}, 404);
  });
}

/**
 * A reader for installations `main` (the main session's) and the given
 * others, each covered by the muster broker unless overridden.
 */
export function reader(
  installations: Record<string, Record<string, string>>,
  broker: JsonObject | null = { tokenUrl: 'http://muster/token' },
  auth: AuthService = mockServices.auth(),
) {
  const config = mockServices.rootConfig({
    data: {
      gs: {
        authProvider: 'oidc-main',
        ...(broker ? { clusterTokenBroker: broker } : {}),
        installations: Object.fromEntries(
          Object.entries(installations).map(([name, overrides]) => [
            name,
            // An empty override drops the key.
            Object.fromEntries(
              Object.entries({
                authProvider: 'oidc',
                oidcTokenProvider: `oidc-${name}`,
                clusterTokenAudience: name,
                ...overrides,
              }).filter(([, value]) => value !== ''),
            ),
          ]),
        ),
      },
    },
  });
  return new InstallationReader({
    config,
    auth,
    discovery: {
      getBaseUrl: async (pluginId: string) => `http://${pluginId}`,
      getExternalBaseUrl: async (pluginId: string) => `http://${pluginId}`,
    },
  });
}
