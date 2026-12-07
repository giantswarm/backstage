/** Entries kept at most by default; the oldest go first beyond it. */
const DEFAULT_MAX_ENTRIES = 500;

/**
 * In-memory TTL cache with one pending load per key. A zero TTL shares the
 * result only with pending reads. Rejections are never retained. An undefined
 * key bypasses caching and request coalescing. State is local to this process.
 */
export class SharedCallCache<T> {
  private readonly entries = new Map<string, { value: T; expires: number }>();
  private readonly inFlight = new Map<string, Promise<T>>();
  private readonly maxEntries: number;

  constructor(options: { maxEntries?: number } = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  }

  /**
   * The answer under `key`: a stored one, the one being loaded, or a new
   * load. `keepFor` gives, from the answer, how many milliseconds to keep it.
   */
  read(
    key: string | undefined,
    load: () => Promise<T>,
    keepFor: (value: T) => number,
  ): Promise<T> {
    if (key === undefined) {
      return load();
    }
    const entry = this.entries.get(key);
    if (entry && entry.expires > Date.now()) {
      return Promise.resolve(entry.value);
    }
    const running = this.inFlight.get(key);
    if (running) {
      return running;
    }
    const loading = load()
      .then(value => {
        const ttlMs = keepFor(value);
        if (ttlMs > 0) {
          this.store(key, value, ttlMs);
        }
        return value;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });
    this.inFlight.set(key, loading);
    return loading;
  }

  /**
   * The answer stored under `key`, without waiting: undefined while there is
   * none, in which case the load starts (or the running one continues) in the
   * background and a later peek or read finds its answer. An answer kept for
   * zero milliseconds is never stored, so peek never sees it; a rejected load
   * leaves nothing stored and the next peek loads again.
   */
  peek(
    key: string,
    load: () => Promise<T>,
    keepFor: (value: T) => number,
  ): { value: T } | undefined {
    const entry = this.entries.get(key);
    if (entry && entry.expires > Date.now()) {
      return { value: entry.value };
    }
    this.read(key, load, keepFor).catch(() => undefined);
    return undefined;
  }

  /** Drops the answer stored under `key`, if any. */
  forget(key: string | undefined) {
    if (key !== undefined) {
      this.entries.delete(key);
    }
  }

  private store(key: string, value: T, ttlMs: number) {
    const now = Date.now();
    for (const [stored, entry] of this.entries) {
      if (entry.expires <= now) {
        this.entries.delete(stored);
      }
    }
    this.entries.delete(key);
    this.entries.set(key, { value, expires: now + ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.entries.delete(oldest);
    }
  }
}
