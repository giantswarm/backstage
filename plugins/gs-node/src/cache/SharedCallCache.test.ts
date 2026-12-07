import { SharedCallCache } from './SharedCallCache';

const TTL_MS = 60_000;

describe('SharedCallCache', () => {
  afterEach(() => jest.restoreAllMocks());

  it('reuses an answer for the time keepFor gives it', async () => {
    let now = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const cache = new SharedCallCache<{ n: number }>();
    let loads = 0;
    const load = jest.fn(async () => {
      loads += 1;
      return { n: loads };
    });

    const first = await cache.read('k', load, () => TTL_MS);
    now = TTL_MS - 1;
    expect(await cache.read('k', load, () => TTL_MS)).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);

    now = TTL_MS;
    expect(await cache.read('k', load, () => TTL_MS)).toEqual({ n: 2 });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps each answer for the time chosen from that answer', async () => {
    let now = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const cache = new SharedCallCache<string>();
    const keepFor = (answer: string) => (answer === 'short' ? 10 : 1_000);

    await cache.read('a', async () => 'short', keepFor);
    await cache.read('b', async () => 'long', keepFor);
    now = 10;

    const load = jest.fn(async () => 'again');
    expect(await cache.read('a', load, keepFor)).toBe('again');
    expect(await cache.read('b', load, keepFor)).toBe('long');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('runs one load for concurrent reads of a key', async () => {
    const cache = new SharedCallCache<string>();
    let resolve: (value: string) => void = () => {};
    const load = jest.fn(
      () =>
        new Promise<string>(r => {
          resolve = r;
        }),
    );

    const reads = [
      cache.read('k', load, () => TTL_MS),
      cache.read('k', load, () => TTL_MS),
    ];
    resolve('answer');

    expect(await Promise.all(reads)).toEqual(['answer', 'answer']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps an answer given no time only for the reads already waiting on it', async () => {
    const cache = new SharedCallCache<{ available: boolean }>();
    const load = jest.fn(async () => ({ available: false }));
    const keepFor = (answer: { available: boolean }) =>
      answer.available ? TTL_MS : 0;

    await cache.read('k', load, keepFor);
    await cache.read('k', load, keepFor);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('stores no failure, and gives every waiter its error', async () => {
    const cache = new SharedCallCache<string>();
    const load = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new Error('mimir 504'))
      .mockResolvedValueOnce('answer');

    const reads = [
      cache.read('k', load, () => TTL_MS),
      cache.read('k', load, () => TTL_MS),
    ];
    await expect(reads[0]).rejects.toThrow('mimir 504');
    await expect(reads[1]).rejects.toThrow('mimir 504');

    expect(await cache.read('k', load, () => TTL_MS)).toBe('answer');
  });

  it('shares nothing without a key', async () => {
    const cache = new SharedCallCache<string>();
    const load = jest.fn(async () => 'answer');

    await cache.read(undefined, load, () => TTL_MS);
    await cache.read(undefined, load, () => TTL_MS);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('loads again after an answer was forgotten', async () => {
    const cache = new SharedCallCache<string>();
    const load = jest.fn(async () => 'answer');

    await cache.read('k', load, () => TTL_MS);
    cache.forget('k');
    await cache.read('k', load, () => TTL_MS);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('drops the oldest answer beyond maxEntries', async () => {
    const cache = new SharedCallCache<string>({ maxEntries: 2 });
    const load = jest.fn(async () => 'answer');

    await cache.read('a', load, () => TTL_MS);
    await cache.read('b', load, () => TTL_MS);
    await cache.read('c', load, () => TTL_MS);
    await cache.read('b', load, () => TTL_MS);
    await cache.read('a', load, () => TTL_MS);

    expect(load).toHaveBeenCalledTimes(4);
  });

  describe('peek', () => {
    it('answers nothing while loading, then the stored answer, with one load', async () => {
      const cache = new SharedCallCache<string>();
      let resolve: (value: string) => void = () => {};
      const load = jest.fn(
        () =>
          new Promise<string>(r => {
            resolve = r;
          }),
      );

      expect(cache.peek('k', load, () => TTL_MS)).toBeUndefined();
      expect(cache.peek('k', load, () => TTL_MS)).toBeUndefined();
      resolve('answer');
      await cache.read('k', load, () => TTL_MS);

      expect(cache.peek('k', load, () => TTL_MS)).toEqual({ value: 'answer' });
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('loads again once the stored answer has expired', async () => {
      let now = 0;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      const cache = new SharedCallCache<string>();
      const load = jest
        .fn<Promise<string>, []>()
        .mockResolvedValueOnce('first')
        .mockResolvedValueOnce('second');

      await cache.read('k', load, () => TTL_MS);
      now = TTL_MS;

      expect(cache.peek('k', load, () => TTL_MS)).toBeUndefined();
      expect(await cache.read('k', load, () => TTL_MS)).toBe('second');
      expect(load).toHaveBeenCalledTimes(2);
    });

    it('stores nothing from a rejected load and loads again on the next peek', async () => {
      const cache = new SharedCallCache<string>();
      const load = jest
        .fn<Promise<string>, []>()
        .mockRejectedValueOnce(new Error('broker down'))
        .mockResolvedValueOnce('answer');

      expect(cache.peek('k', load, () => TTL_MS)).toBeUndefined();
      await new Promise(process.nextTick);

      expect(cache.peek('k', load, () => TTL_MS)).toBeUndefined();
      await new Promise(process.nextTick);
      expect(cache.peek('k', load, () => TTL_MS)).toEqual({ value: 'answer' });
      expect(load).toHaveBeenCalledTimes(2);
    });
  });
});
