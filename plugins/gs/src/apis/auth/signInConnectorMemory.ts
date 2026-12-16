/**
 * Dex's `connector_id` authorization parameter, as forwarded by the Giant
 * Swarm OIDC authenticator from the login provider's `/start` query.
 */
export const CONNECTOR_ID_PARAM = 'connector_id';

/** localStorage key holding the Dex connector this browser signed in with. */
export const SIGN_IN_CONNECTOR_STORAGE_KEY = 'gs.auth.connector';

/**
 * sessionStorage key holding the connector of a redirect sign-in under way in
 * this tab, until the page comes back with a session.
 */
export const PENDING_SIGN_IN_CONNECTOR_STORAGE_KEY = 'gs.auth.pendingConnector';

/**
 * Where a browser remembers the Dex connector the person signed in with
 * through a pinned entry point (the login page's fallback card). The unpinned
 * main login provider reads it so that its silent re-logins -- the popups
 * that AI chat, cluster access or muster open once the refresh token is gone
 * -- return to that connector instead of the deployment's default one.
 *
 * Signing out, or explicitly picking the unpinned card again, forgets it.
 *
 * A redirect sign-in leaves the page before its outcome is known, so its
 * connector is only pending: it becomes the remembered one when the page
 * next gets a session, and is dropped when it does not.
 */
export interface SignInConnectorMemory {
  /** The remembered connector id, or undefined when none is remembered. */
  get(): string | undefined;
  remember(connectorId: string): void;
  forget(): void;
  /** Holds the connector of a redirect sign-in that is starting. */
  rememberPending(connectorId: string): void;
  /** The pending connector, if any, becomes the remembered one. */
  commitPending(): void;
  /** Drops the pending connector: the sign-in did not complete. */
  dropPending(): void;
}

function browserStorage(
  kind: 'localStorage' | 'sessionStorage',
): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window[kind];
  } catch {
    // Access itself throws when the browser blocks site data.
    return undefined;
  }
}

/**
 * {@link SignInConnectorMemory} kept in localStorage under
 * {@link SIGN_IN_CONNECTOR_STORAGE_KEY}, so it survives reloads and is shared
 * by every tab of the portal; a pending connector is kept in this tab's
 * sessionStorage. Storage failures (blocked site data, quota) degrade to
 * "nothing remembered".
 */
export class LocalStorageSignInConnectorMemory implements SignInConnectorMemory {
  private readonly storage: Storage | undefined;
  private readonly pendingStorage: Storage | undefined;

  constructor(
    storage: Storage | undefined = browserStorage('localStorage'),
    pendingStorage: Storage | undefined = browserStorage('sessionStorage'),
  ) {
    this.storage = storage;
    this.pendingStorage = pendingStorage;
  }

  get(): string | undefined {
    try {
      return this.storage?.getItem(SIGN_IN_CONNECTOR_STORAGE_KEY) ?? undefined;
    } catch {
      return undefined;
    }
  }

  remember(connectorId: string): void {
    try {
      this.storage?.setItem(SIGN_IN_CONNECTOR_STORAGE_KEY, connectorId);
    } catch {
      // Nothing remembered; the next re-login uses the default connector.
    }
  }

  forget(): void {
    try {
      this.storage?.removeItem(SIGN_IN_CONNECTOR_STORAGE_KEY);
    } catch {
      // Nothing to forget when the storage is unavailable.
    }
  }

  rememberPending(connectorId: string): void {
    try {
      this.pendingStorage?.setItem(
        PENDING_SIGN_IN_CONNECTOR_STORAGE_KEY,
        connectorId,
      );
    } catch {
      // Nothing pending; the sign-in is simply not remembered.
    }
  }

  commitPending(): void {
    let pending: string | null | undefined;
    try {
      pending = this.pendingStorage?.getItem(
        PENDING_SIGN_IN_CONNECTOR_STORAGE_KEY,
      );
    } catch {
      return;
    }
    if (pending) {
      this.remember(pending);
    }
    this.dropPending();
  }

  dropPending(): void {
    try {
      this.pendingStorage?.removeItem(PENDING_SIGN_IN_CONNECTOR_STORAGE_KEY);
    } catch {
      // Nothing to drop when the storage is unavailable.
    }
  }
}
