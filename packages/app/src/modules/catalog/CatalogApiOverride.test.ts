import type { CatalogApi } from '@backstage/catalog-client';
import { lazyCatalogApi } from './CatalogApiOverride';

const entity = { apiVersion: 'v1', kind: 'Component', metadata: { name: 'a' } };

function fakeCatalog(): CatalogApi {
  return {
    getEntities: async () => ({ items: [entity] }),
    async *streamEntities() {
      yield [entity];
    },
  } as unknown as CatalogApi;
}

describe('lazyCatalogApi', () => {
  it('loads once, on the first call', async () => {
    const load = jest.fn(async () => fakeCatalog());
    const api = lazyCatalogApi(load);
    expect(load).not.toHaveBeenCalled();

    await api.getEntities();
    await api.getEntities();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('loads again after a load that failed', async () => {
    const load = jest
      .fn<Promise<CatalogApi>, []>()
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValue(fakeCatalog());
    const api = lazyCatalogApi(load);

    await expect(api.getEntities()).rejects.toThrow('chunk failed');
    await expect(api.getEntities()).resolves.toEqual({ items: [entity] });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('streams through a load that failed once, too', async () => {
    const load = jest
      .fn<Promise<CatalogApi>, []>()
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValue(fakeCatalog());
    const api = lazyCatalogApi(load);
    const read = async () => {
      const pages = [];
      for await (const page of api.streamEntities()) pages.push(page);
      return pages;
    };

    await expect(read()).rejects.toThrow('chunk failed');
    await expect(read()).resolves.toEqual([[entity]]);
  });
});
