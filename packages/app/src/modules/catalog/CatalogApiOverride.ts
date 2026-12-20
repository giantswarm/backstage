import {
  ApiBlueprint,
  configApiRef,
  discoveryApiRef,
  fetchApiRef,
} from '@backstage/frontend-plugin-api';
import { type CatalogApi, CatalogClient } from '@backstage/catalog-client';
import { catalogApiRef } from '@backstage/plugin-catalog-react';
import { lazyApi } from '@giantswarm/backstage-plugin-ui-react';

/**
 * A `CatalogApi` that loads on its first call (`lazyApi`), its `stream…`
 * methods, which answer an async iterable rather than a promise, included.
 * A load that fails is not kept: the next call loads again, as `lazyApi`'s
 * own do.
 */
export function lazyCatalogApi(load: () => Promise<CatalogApi>): CatalogApi {
  let loading: Promise<CatalogApi> | undefined;
  const loaded = () => {
    loading ??= load().catch(error => {
      loading = undefined;
      throw error;
    });
    return loading;
  };
  const lazy = lazyApi(loaded as () => Promise<any>);
  return new Proxy(lazy, {
    get(target, property, receiver) {
      if (typeof property === 'string' && property.startsWith('stream')) {
        return async function* stream(...args: unknown[]) {
          const api = (await loaded()) as any;
          yield* api[property](...args);
        };
      }
      return Reflect.get(target, property, receiver);
    },
  }) as CatalogApi;
}

/**
 * The catalog plugin's `CatalogApi` (`api:catalog`), as the plugin makes it;
 * with `gs.fixtures: true`, outside production builds, the fixture catalog
 * of the data set instead (docs/fixtures.md), so the Software section's
 * Catalog list and the classic `/catalog` show entities without a backend
 * that has any.
 */
export const CatalogApiOverride = ApiBlueprint.make({
  params: defineParams =>
    defineParams({
      api: catalogApiRef,
      deps: {
        configApi: configApiRef,
        discoveryApi: discoveryApiRef,
        fetchApi: fetchApiRef,
      },
      factory: ({ configApi, discoveryApi, fetchApi }) => {
        if (
          process.env.NODE_ENV !== 'production' &&
          configApi.getOptionalBoolean('gs.fixtures')
        ) {
          return lazyCatalogApi(async () => {
            const { catalogFixtureApi } =
              await import('@giantswarm/backstage-plugin-gs/fixtures');
            return catalogFixtureApi();
          });
        }
        return new CatalogClient({ discoveryApi, fetchApi });
      },
    }),
});
