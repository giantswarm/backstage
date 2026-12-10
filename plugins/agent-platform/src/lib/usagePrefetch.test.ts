import {
  browserStorage,
  claimUsagePrefetch,
  rememberUsageWindowDays,
  USAGE_PREFETCH_EVERY_MS,
  usagePrefetchWindows,
} from './usagePrefetch';

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: key => void items.delete(key),
    clear: () => items.clear(),
    key: index => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}

describe('claimUsagePrefetch', () => {
  it('claims once per interval', () => {
    const storage = memoryStorage();
    expect(claimUsagePrefetch(storage, 1_000)).toBe(true);
    expect(claimUsagePrefetch(storage, 2_000)).toBe(false);
    expect(claimUsagePrefetch(storage, 1_000 + USAGE_PREFETCH_EVERY_MS)).toBe(
      true,
    );
  });

  it('claims nothing without storage, or where it throws', () => {
    expect(claimUsagePrefetch(undefined)).toBe(false);
    expect(
      claimUsagePrefetch({
        getItem: () => null,
        setItem: () => {
          throw new Error('quota');
        },
      }),
    ).toBe(false);
  });
});

describe('usagePrefetchWindows', () => {
  it('is the default window until another was chosen', () => {
    const storage = memoryStorage();
    expect(usagePrefetchWindows(storage)).toEqual([30]);
    rememberUsageWindowDays(storage, 30);
    expect(usagePrefetchWindows(storage)).toEqual([30]);
  });

  it('adds the window last chosen', () => {
    const storage = memoryStorage();
    rememberUsageWindowDays(storage, 90);
    expect(usagePrefetchWindows(storage)).toEqual([30, 90]);
  });

  it('ignores a remembered value that is no window', () => {
    const storage = memoryStorage();
    rememberUsageWindowDays(storage, 45);
    expect(usagePrefetchWindows(storage)).toEqual([30]);
  });
});

describe('browserStorage', () => {
  it('is undefined where reading the storage throws', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage',
    );
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    try {
      expect(browserStorage('localStorage')).toBeUndefined();
      expect(usagePrefetchWindows(browserStorage('localStorage'))).toEqual([
        30,
      ]);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', descriptor!);
    }
  });
});
