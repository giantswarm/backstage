import { dehydrate, QueryClient } from '@tanstack/react-query';
import {
  isMusterQueryKey,
  shouldPersistQuery,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import * as musterReact from './index';
import type { MusterApi } from './apis';
import { connectorNamesQueryOptions } from './hooks/useConnectorLabels';

/**
 * Every exported query key helper of this library: the reads through muster
 * that other plugins' query clients hold, persisted ones included.
 */
const queryKeyHelpers = Object.entries(musterReact).filter(
  (entry): entry is [string, (...args: unknown[]) => readonly unknown[]] =>
    entry[0].endsWith('QueryKey') && typeof entry[1] === 'function',
);

describe("muster-react's query keys", () => {
  it('finds the helpers', () => {
    expect(queryKeyHelpers.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        'authStatusQueryKey',
        'connectorNamesQueryKey',
        'musterInstallationsQueryKey',
        'musterServerListQueryKey',
      ]),
    );
  });

  // The rule that keeps one person's muster reads out of the browser's
  // storage goes by the key (`isMusterQueryKey`): a helper outside it would
  // be persisted by the gs, flux and agent-platform clients.
  it.each(queryKeyHelpers)('%s keys a read through muster', (_name, helper) => {
    expect(isMusterQueryKey(helper('gazelle', 24))).toBe(true);
  });
});

describe("useConnectorLabels' query", () => {
  it('is not persisted, by its key alone', async () => {
    const api = {
      listConnectorNames: jest.fn(async () => ({
        servers: [{ name: 'agent-manager', displayName: 'Agent Manager' }],
      })),
    } as unknown as MusterApi;
    const queryClient = new QueryClient();
    const { meta: _meta, ...withoutMeta } = connectorNamesQueryOptions(
      api,
      'gazelle',
    );
    await queryClient.prefetchQuery(withoutMeta);
    await queryClient.prefetchQuery({
      queryKey: ['cluster', 'gazelle', 'list'],
      queryFn: async () => [],
    });

    const persisted = dehydrate(queryClient, {
      shouldDehydrateQuery: shouldPersistQuery,
    }).queries.map(query => query.queryKey);

    expect(persisted).toEqual([['cluster', 'gazelle', 'list']]);
  });
});
