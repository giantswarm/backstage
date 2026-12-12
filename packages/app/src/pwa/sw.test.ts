// The worker is a plain script served as is, not a module: the test reads it
// from disk and runs it in a global of its own.
// eslint-disable-next-line no-restricted-imports
import { readFileSync } from 'fs';
// eslint-disable-next-line no-restricted-imports
import { resolve } from 'path';
// eslint-disable-next-line no-restricted-imports
import { runInNewContext } from 'vm';

/**
 * `public/sw.js` run as a browser would, in a global of its own with the
 * service-worker APIs it uses faked: what it precaches, what it clears, and
 * which requests it answers.
 */
const SOURCE = readFileSync(resolve(__dirname, '../../public/sw.js'), 'utf8');

type Listener = (event: any) => void;

/** A worker resolves a relative URL against its own address. */
class WorkerRequest extends Request {
  constructor(url: string, init?: RequestInit) {
    super(new URL(url, 'https://portal.example.com/sw.js'), init);
  }
}

function startWorker({
  cacheNames = [] as string[],
  // null: the offline page is not in the cache.
  offlinePage = new Response('offline') as Response | null,
  navigationPreload = true,
} = {}) {
  const listeners = new Map<string, Listener>();
  const addAll = jest.fn().mockResolvedValue(undefined);
  const caches = {
    open: jest.fn().mockResolvedValue({ addAll }),
    keys: jest.fn().mockResolvedValue(cacheNames),
    delete: jest.fn().mockResolvedValue(true),
    match: jest.fn().mockResolvedValue(offlinePage ?? undefined),
  };
  const enablePreload = jest.fn().mockResolvedValue(undefined);
  const self = {
    addEventListener: (type: string, listener: Listener) =>
      listeners.set(type, listener),
    skipWaiting: jest.fn().mockResolvedValue(undefined),
    clients: { claim: jest.fn().mockResolvedValue(undefined) },
    registration: {
      navigationPreload: navigationPreload
        ? { enable: enablePreload }
        : undefined,
    },
  };
  const fetch = jest.fn();
  runInNewContext(SOURCE, {
    self,
    caches,
    fetch,
    Request: WorkerRequest,
    Promise,
  });

  /** Dispatches an event and waits for what it handed `waitUntil`. */
  async function extendable(type: string) {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({ waitUntil: (p: Promise<unknown>) => (work = p) });
    await work;
  }

  /** Dispatches a fetch; undefined when the worker leaves it to the network. */
  function request(
    mode: RequestMode,
    preloadResponse: Promise<Response | undefined> = Promise.resolve(undefined),
  ): Promise<Response> | undefined {
    let answer: Promise<Response> | undefined;
    listeners.get('fetch')!({
      request: { mode, url: 'https://portal.example.com/sessions' },
      preloadResponse,
      respondWith: (p: Promise<Response>) => (answer = p),
    });
    return answer;
  }

  return {
    self,
    caches,
    addAll,
    enablePreload,
    fetch,
    extendable,
    request,
  };
}

describe('the service worker (public/sw.js)', () => {
  it('precaches only the offline page, past the HTTP cache, and takes over at once', async () => {
    const worker = startWorker();

    await worker.extendable('install');

    expect(worker.caches.open).toHaveBeenCalledWith('portal-shell-v1');
    const [requests] = worker.addAll.mock.calls[0];
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toMatch(/offline\.html$/);
    expect(requests[0].cache).toBe('reload');
    expect(worker.self.skipWaiting).toHaveBeenCalled();
  });

  it('drops the caches of earlier versions on activation and claims the open pages', async () => {
    const worker = startWorker({
      cacheNames: ['portal-shell-v0', 'portal-shell-v1', 'something-else'],
    });

    await worker.extendable('activate');

    expect(worker.caches.delete.mock.calls.map(([name]) => name)).toEqual([
      'portal-shell-v0',
      'something-else',
    ]);
    expect(worker.enablePreload).toHaveBeenCalled();
    expect(worker.self.clients.claim).toHaveBeenCalled();
  });

  it('activates where the browser has no navigation preload', async () => {
    const worker = startWorker({ navigationPreload: false });

    await expect(worker.extendable('activate')).resolves.toBeUndefined();
    expect(worker.self.clients.claim).toHaveBeenCalled();
  });

  it.each<RequestMode>(['cors', 'no-cors', 'same-origin'])(
    'leaves a %s request (an API call, a bundle) to the network, uncached',
    mode => {
      const worker = startWorker();

      expect(worker.request(mode)).toBeUndefined();
      expect(worker.fetch).not.toHaveBeenCalled();
      expect(worker.caches.match).not.toHaveBeenCalled();
    },
  );

  it('answers a page load with the preloaded response', async () => {
    const worker = startWorker();
    const page = new Response('page');

    await expect(
      worker.request('navigate', Promise.resolve(page)),
    ).resolves.toBe(page);
    expect(worker.fetch).not.toHaveBeenCalled();
  });

  it('fetches a page load the browser did not preload', async () => {
    const worker = startWorker();
    const page = new Response('page');
    worker.fetch.mockResolvedValue(page);

    await expect(worker.request('navigate')).resolves.toBe(page);
  });

  it('answers a failed page load with the offline page', async () => {
    const offline = new Response('offline');
    const worker = startWorker({ offlinePage: offline });
    worker.fetch.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(worker.request('navigate')).resolves.toBe(offline);
    expect(worker.caches.match).toHaveBeenCalledWith('offline.html', {
      cacheName: 'portal-shell-v1',
    });
  });

  it('lets a failed page load fail when the offline page is not cached', async () => {
    const worker = startWorker({ offlinePage: null });
    const failure = new TypeError('Failed to fetch');
    worker.fetch.mockRejectedValue(failure);

    await expect(worker.request('navigate')).rejects.toBe(failure);
  });
});
