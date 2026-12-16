import {
  LocalStorageSignInConnectorMemory,
  PENDING_SIGN_IN_CONNECTOR_STORAGE_KEY,
  SIGN_IN_CONNECTOR_STORAGE_KEY,
} from './signInConnectorMemory';

describe('LocalStorageSignInConnectorMemory', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('remembers nothing until a connector is recorded', () => {
    expect(new LocalStorageSignInConnectorMemory().get()).toBeUndefined();
  });

  it('round-trips the connector through localStorage under gs.auth.connector', () => {
    const memory = new LocalStorageSignInConnectorMemory();

    memory.remember('giantswarm-ad');

    expect(window.localStorage.getItem(SIGN_IN_CONNECTOR_STORAGE_KEY)).toBe(
      'giantswarm-ad',
    );
    // A fresh instance (another tab, a reload) sees the same connector.
    expect(new LocalStorageSignInConnectorMemory().get()).toBe('giantswarm-ad');

    memory.forget();

    expect(memory.get()).toBeUndefined();
    expect(
      window.localStorage.getItem(SIGN_IN_CONNECTOR_STORAGE_KEY),
    ).toBeNull();
  });

  it('degrades to remembering nothing when the storage throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    const memory = new LocalStorageSignInConnectorMemory(throwing);

    expect(() => memory.remember('giantswarm-ad')).not.toThrow();
    expect(memory.get()).toBeUndefined();
    expect(() => memory.forget()).not.toThrow();
  });

  it('keeps a pending connector in this tab until it is committed', () => {
    const memory = new LocalStorageSignInConnectorMemory();

    memory.rememberPending('giantswarm-ad');

    expect(memory.get()).toBeUndefined();
    expect(
      window.sessionStorage.getItem(PENDING_SIGN_IN_CONNECTOR_STORAGE_KEY),
    ).toBe('giantswarm-ad');

    memory.commitPending();

    expect(memory.get()).toBe('giantswarm-ad');
    expect(
      window.sessionStorage.getItem(PENDING_SIGN_IN_CONNECTOR_STORAGE_KEY),
    ).toBeNull();
  });

  it('drops a pending connector without remembering it', () => {
    const memory = new LocalStorageSignInConnectorMemory();
    memory.remember('default-connector');

    memory.rememberPending('giantswarm-ad');
    memory.dropPending();
    memory.commitPending();

    expect(memory.get()).toBe('default-connector');
  });

  it('commits nothing when nothing is pending', () => {
    const memory = new LocalStorageSignInConnectorMemory();
    memory.remember('giantswarm-ad');

    memory.commitPending();

    expect(memory.get()).toBe('giantswarm-ad');
  });
});
