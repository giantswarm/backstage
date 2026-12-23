import { dehydrate, QueryClient } from '@tanstack/react-query';
import { persistQueryClientRestore } from '@tanstack/react-query-persist-client';
import {
  createPluginQueryPersister,
  LEGACY_SHARED_PERSISTER_KEY,
  type PersistedQueryClient,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  AGENT_PLATFORM_CACHE_BUSTER,
  AGENT_PLATFORM_PERSISTER_KEY,
  markRestoredListsStale,
  shouldDehydrateAgentPlatformQuery,
  shouldPersistAgentPlatformQuery,
  shouldRetryQuery,
} from './QueryClientProvider';
import * as queryKeys from '../lib/queryKeys';
import { modelCostQueryKey } from '../lib/queryKeys';
import { CONNECTOR_CREDENTIALS_QUERY_KEY } from '../hooks/useConnectorCredentials';
import {
  connectorNamesQueryKey,
  MusterTokenMintError,
  MusterUnauthorizedError,
} from '@giantswarm/backstage-plugin-muster-react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- GPU node pools and model hosting go through cluster-manager.
import { classifyClusterManagerError } from '@giantswarm/backstage-plugin-cluster-manager';
import { classifyModelManagerToolError } from '../lib/modelManagerBackends';
import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';

describe('AGENT_PLATFORM_PERSISTER_KEY', () => {
  it("is this plugin's own localStorage key, not the shared library default", () => {
    // Sharing the default key with the gs and flux providers merged the three
    // caches into one blob that grew towards the origin's quota.
    expect(AGENT_PLATFORM_PERSISTER_KEY).toBe(
      'agent-platform-react-query-cache',
    );
    expect(AGENT_PLATFORM_PERSISTER_KEY).not.toBe(LEGACY_SHARED_PERSISTER_KEY);
  });
});

describe('shouldDehydrateAgentPlatformQuery', () => {
  it.each([
    ['sessions', ['agent-platform', 'kagent', 'sessions', 'gazelle']],
    ['identity', ['agent-platform', 'kagent', 'me', 'gazelle']],
    [
      // `sessionUsageQueryKey()`: what one person ran, which agents they spent
      // on and which tools they reached for — a behavioural profile, and small
      // enough that nothing but this rule keeps it off the disk.
      'the usage summary',
      ['agent-platform', 'kagent', 'session-usage', 'gazelle'],
    ],
    [
      // One person's model spend; the backend answers it `no-store`.
      'the model cost',
      modelCostQueryKey('gazelle', 30),
    ],
    [
      // `musterToolsetResolutionQueryKey`: toolset ∩ the caller's own session
      // catalogue, read for the Tools step and the agent page.
      'toolset resolutions',
      [
        'muster',
        'agent-platform',
        'toolset-resolution',
        'gazelle',
        'preset:read-only',
      ],
    ],
    [
      'the per-session tool catalogue',
      ['muster', 'agent-platform', 'tool-catalogue', 'gazelle'],
    ],
    [
      // The muster plugin's `useServerSignIn` keys, when its hook renders
      // inline under this client.
      "the muster plugin's per-session auth status",
      ['muster', 'auth-status', 'gazelle'],
    ],
    [
      // `useConnectorLabels`: the connector names muster lists for the person.
      'the connector names',
      ['muster-connector-names', 'gazelle'],
    ],
    [
      // `useConnectorCredentials`: the connectors of the person's
      // organizations and the secret each one reads.
      'the connector credentials',
      [
        ...CONNECTOR_CREDENTIALS_QUERY_KEY,
        'gazelle',
        'org-acme',
        'acme',
        false,
      ],
    ],
    [
      // The connector credentials' key before they moved under `muster`: the
      // restore filter drops what a browser still holds under it.
      'the connector credentials under their earlier key',
      ['connector-credentials', 'gazelle', 'org-acme', 'acme', false],
    ],
  ])('never persists user-scoped %s data', (_label, queryKey) => {
    // These hold one user's chat titles and their email. Persisting them would
    // leave them on disk after sign-out and let PersistQueryClientProvider
    // rehydrate them for the next user on a shared workstation.
    expect(shouldDehydrateAgentPlatformQuery(queryKey)).toBe(false);
  });

  it.each([
    [
      // `kagentInstallationsQueryKey()`: the backend's list with per-installation
      // reachability. The 'v2' segment is what keeps a rehydrated names-only
      // entry from the previous key from ever being read as this shape.
      'the kagent installation list with reachability',
      ['agent-platform', 'kagent', 'installations', 'v2'],
    ],
    [
      'fleet agents',
      ['cluster', 'gazelle', 'list', 'api.kagent.dev', 'v1alpha3', 'agents'],
    ],
    [
      'fleet toolset carriers',
      [
        'cluster',
        'gazelle',
        'list',
        'api.kagent.dev',
        'v1alpha3',
        'remotemcpservers',
      ],
    ],
    [
      'fleet model configs',
      [
        'cluster',
        'gazelle',
        'list',
        'api.kagent.dev',
        'v1alpha3',
        'modelconfigs',
      ],
    ],
    [
      // The gs hook's key (`installationInventoryQueryKey`): which platform
      // components an installation runs, one GET /apis per installation. Fleet
      // state, and the reason a reload does not re-probe the whole fleet.
      'the installation inventory',
      ['gs', 'installation-inventory', 'v1', 'gazelle'],
    ],
  ])('still persists installation-wide %s', (_label, queryKey) => {
    // Identical for every user, so caching across reloads is the whole point.
    expect(shouldDehydrateAgentPlatformQuery(queryKey)).toBe(true);
  });

  it('does not over-match a similarly shaped key from elsewhere', () => {
    expect(
      shouldDehydrateAgentPlatformQuery(['other-plugin', 'kagent', 'sessions']),
    ).toBe(true);
    expect(
      shouldDehydrateAgentPlatformQuery([
        'agent-platform',
        'other',
        'sessions',
      ]),
    ).toBe(true);
  });

  it('tolerates short and empty keys', () => {
    expect(shouldDehydrateAgentPlatformQuery([])).toBe(true);
    expect(shouldDehydrateAgentPlatformQuery(['agent-platform'])).toBe(true);
  });
});

describe("this plugin's muster query keys", () => {
  type KeyHelper = (...args: unknown[]) => readonly unknown[];
  const musterHelpers = Object.entries(queryKeys).flatMap(([name, value]) =>
    /^muster\w*Key$/.test(name) && typeof value === 'function'
      ? [[name, value as KeyHelper] as const]
      : [],
  );

  it('finds the helpers', () => {
    expect(musterHelpers.length).toBeGreaterThan(20);
  });

  // Named for a read through muster, so keyed as one: the key is what keeps
  // it out of the browser's storage.
  it.each(musterHelpers)('%s keys a read through muster', (_name, helper) => {
    const queryKey = helper('gazelle', ['preset:read-only'], 'x', 'y', 'z');
    expect(shouldDehydrateAgentPlatformQuery(queryKey)).toBe(false);
  });
});

describe('shouldPersistAgentPlatformQuery', () => {
  it("writes the fleet's lists and none of the person's muster reads", async () => {
    const queryClient = new QueryClient();
    const read = (queryKey: readonly unknown[]) =>
      queryClient.prefetchQuery({ queryKey, queryFn: async () => [] });
    // `useConnectorLabels`' query, by its key alone (its meta says it again).
    await read(connectorNamesQueryKey('gazelle'));
    await read([
      ...CONNECTOR_CREDENTIALS_QUERY_KEY,
      'gazelle',
      'org-acme',
      'acme',
      false,
    ]);
    await read(['muster', 'installations']);
    await read(['cluster', 'gazelle', 'list', 'api.kagent.dev', 'agents']);
    await read(queryKeys.modelManagerModelsQueryKey('gazelle'));

    const persisted = dehydrate(queryClient, {
      shouldDehydrateQuery: shouldPersistAgentPlatformQuery,
    }).queries.map(query => query.queryKey);

    expect(persisted).toEqual([
      ['cluster', 'gazelle', 'list', 'api.kagent.dev', 'agents'],
      ['agent-platform', 'model-manager', 'models', 'gazelle'],
    ]);
  });
});

describe('AGENT_PLATFORM_CACHE_BUSTER', () => {
  class MemoryStorage {
    readonly map = new Map<string, string>();
    getItem(key: string) {
      return this.map.get(key) ?? null;
    }
    setItem(key: string, value: string) {
      this.map.set(key, value);
    }
    removeItem(key: string) {
      this.map.delete(key);
    }
  }

  /** A blob a previous release wrote: one fleet list of kagent 0.10 Agents. */
  function previousReleaseBlob(buster: string): PersistedQueryClient {
    const queryKey = [
      'cluster',
      'gazelle',
      'list',
      'kagent.dev',
      'v1alpha3',
      'agenttemplates',
    ];
    const now = Date.now();
    return {
      timestamp: now,
      buster,
      clientState: {
        mutations: [],
        queries: [
          {
            queryKey,
            queryHash: JSON.stringify(queryKey),
            dehydratedAt: now,
            state: {
              data: [{ kind: 'Agent', metadata: { name: 'stale' } }],
              dataUpdatedAt: now,
              dataUpdateCount: 1,
              error: null,
              errorUpdatedAt: 0,
              errorUpdateCount: 0,
              fetchFailureCount: 0,
              fetchFailureReason: null,
              fetchMeta: null,
              isInvalidated: false,
              status: 'success',
              fetchStatus: 'idle',
            },
          },
        ],
      },
    } as PersistedQueryClient;
  }

  const PERSON_KEY = `${AGENT_PLATFORM_PERSISTER_KEY}:user:default/alice`;

  async function restore(storedBuster: string) {
    const storage = new MemoryStorage();
    const persister = createPluginQueryPersister({
      key: AGENT_PLATFORM_PERSISTER_KEY,
      getUserEntityRef: async () => 'user:default/alice',
      storage,
    });
    storage.setItem(
      PERSON_KEY,
      JSON.stringify(previousReleaseBlob(storedBuster)),
    );
    const queryClient = new QueryClient();
    await persistQueryClientRestore({
      queryClient,
      persister,
      buster: AGENT_PLATFORM_CACHE_BUSTER,
      maxAge: 1000 * 60 * 60,
    });
    return { queryClient, storage };
  }

  it('drops what an earlier release wrote and this one keeps off the disk', async () => {
    const storage = new MemoryStorage();
    const blob = previousReleaseBlob(AGENT_PLATFORM_CACHE_BUSTER);
    const [list] = blob.clientState.queries;
    const entry = (queryKey: unknown[]) => ({
      ...list,
      queryKey,
      queryHash: JSON.stringify(queryKey),
    });
    blob.clientState.queries.push(
      entry(['connector-credentials', 'gazelle', 'org-acme', 'acme', false]),
      entry(['muster', 'servers', 'gazelle']),
    );
    storage.setItem(PERSON_KEY, JSON.stringify(blob));
    const persister = createPluginQueryPersister({
      key: AGENT_PLATFORM_PERSISTER_KEY,
      getUserEntityRef: async () => 'user:default/alice',
      storage,
      shouldRestoreQueryKey: shouldDehydrateAgentPlatformQuery,
    });
    const queryClient = new QueryClient();

    await persistQueryClientRestore({
      queryClient,
      persister,
      buster: AGENT_PLATFORM_CACHE_BUSTER,
      maxAge: 1000 * 60 * 60,
    });

    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .map(query => query.queryKey[0]),
    ).toEqual(['cluster']);
  });

  it('names the API version the readers expect', () => {
    expect(AGENT_PLATFORM_CACHE_BUSTER).toBe('api.kagent.dev/v1alpha3');
  });

  // The upgrade case: a browser holding the previous release's blob. Its rows
  // are kagent 0.10 Agents; none of them may reach the v1alpha3 readers, and
  // the blob must not be kept and rewritten for the rest of its maxAge.
  it('discards a blob a portal on another API version wrote', async () => {
    const { queryClient, storage } = await restore('');

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(storage.getItem(PERSON_KEY)).toBeNull();
  });

  it('restores a blob written under the current version', async () => {
    const { queryClient } = await restore(AGENT_PLATFORM_CACHE_BUSTER);

    expect(queryClient.getQueryCache().getAll()).toHaveLength(1);
  });
});

describe('markRestoredListsStale', () => {
  const agentsKey = [
    'cluster',
    'gazelle',
    'list',
    'api.kagent.dev',
    'v1alpha3',
    'agents',
  ];
  const modelsKey = [
    'cluster',
    'gazelle',
    'list',
    'api.kagent.dev',
    'v1alpha3',
    'modelconfigs',
  ];
  const inventoryKey = ['gs', 'installation-inventory', 'gazelle'];

  /**
   * A client as a page load restores it: the lists as the blob held them,
   * written seconds ago -- before the agent the list now holds was deployed.
   */
  function restoredClient() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: 60_000 } },
    });
    queryClient.setQueryData(agentsKey, []);
    queryClient.setQueryData(modelsKey, [{ name: 'anthropic-main' }]);
    queryClient.setQueryData(inventoryKey, { kagent: true });
    return queryClient;
  }

  const readAgents = (queryClient: QueryClient, agents: unknown[]) =>
    queryClient.fetchQuery({
      queryKey: agentsKey,
      queryFn: async () => agents,
    });

  it('trusts a restored list for the stale time without it', async () => {
    const queryClient = restoredClient();

    expect(await readAgents(queryClient, [{ name: 'sre-agent' }])).toEqual([]);
  });

  it('reads a restored list again, so a load right after a change shows the current list', async () => {
    const queryClient = restoredClient();

    await markRestoredListsStale(queryClient);

    expect(await readAgents(queryClient, [{ name: 'sre-agent' }])).toEqual([
      { name: 'sre-agent' },
    ]);
  });

  it('never shows a restored empty list: it waits for the read', async () => {
    const queryClient = restoredClient();

    await markRestoredListsStale(queryClient);

    expect(queryClient.getQueryData(agentsKey)).toBeUndefined();
  });

  it('keeps showing a restored list with rows until the read replaces it', async () => {
    const queryClient = restoredClient();

    await markRestoredListsStale(queryClient);

    expect(queryClient.getQueryData(modelsKey)).toEqual([
      { name: 'anthropic-main' },
    ]);
    expect(queryClient.getQueryState(modelsKey)?.isInvalidated).toBe(true);
  });

  it('keeps what is not a cluster list, such as the installation inventory, fresh', async () => {
    const queryClient = restoredClient();

    await markRestoredListsStale(queryClient);

    expect(queryClient.getQueryState(inventoryKey)?.isInvalidated).toBe(false);
  });
});

/**
 * giantswarm/giantswarm#38779: a 401 from muster was retried after 1, 2 and
 * 4 seconds, because the cluster-manager and model-manager clients wrap it in
 * their own errors. It is never retried, wrapped or not.
 */
describe('shouldRetryQuery', () => {
  const signIn = new MusterUnauthorizedError(
    "auth_required: server 'cluster-manager' requires authentication; sign in to it to use its tools.",
    'server_sign_in_required',
    'cluster-manager',
  );

  it.each([
    ['as muster answered it', signIn],
    ['wrapped by cluster-manager', classifyClusterManagerError(signIn)],
    [
      'wrapped by model-manager',
      classifyModelManagerToolError(
        new MusterUnauthorizedError('expired', 'token_expired'),
      ),
    ],
    [
      'when the portal session is gone',
      new MusterTokenMintError('gazelle', 'session-expired', 'expired'),
    ],
  ])('never retries a muster auth failure %s', (_label, error) => {
    expect(shouldRetryQuery(0, error)).toBe(false);
  });

  it('never retries a read the portal refused the session token for', () => {
    expect(shouldRetryQuery(0, new PortalSessionEndedError())).toBe(false);
  });

  it.each(['forbidden: configmaps', 'no_backend: 0 backends'])(
    "never retries model-manager's %j",
    message => {
      expect(
        shouldRetryQuery(0, classifyModelManagerToolError(new Error(message))),
      ).toBe(false);
    },
  );

  it('never retries a write kagent rejected', () => {
    expect(
      shouldRetryQuery(
        0,
        Object.assign(new Error('rejected'), { name: 'RejectedError' }),
      ),
    ).toBe(false);
  });

  it('retries a token mint that failed for another reason than a gone session', () => {
    expect(
      shouldRetryQuery(
        0,
        new MusterTokenMintError('golem', 'mint-failed', 'broker unreachable'),
      ),
    ).toBe(true);
  });

  it('retries any other failure up to three times', () => {
    const error = classifyClusterManagerError(new Error('connection reset'));

    expect(shouldRetryQuery(0, error)).toBe(true);
    expect(shouldRetryQuery(2, error)).toBe(true);
    expect(shouldRetryQuery(3, error)).toBe(false);
  });
});
