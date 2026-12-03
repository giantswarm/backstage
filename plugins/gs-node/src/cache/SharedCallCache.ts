/** Entries kept at most by default; the oldest go first beyond it. */
const DEFAULT_MAX_ENTRIES = 500;

/**
 * Answers by key, each kept for as long as `keepFor` says, and one load per
 * key at a time: requests for a key whose load is running wait for it. An
 * answer `keepFor` gives 0 (or less) is shared only by the requests already
 * waiting on it; a load that throws is not stored, and every waiter sees its
 * error. Without a key nothing is shared: `load` runs.
 *
 * Not `coreServices.cache`: that stores serialised values with no way to
 * share a load in flight, which is most of what this saves; the answers are
 * per process and short-lived.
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
