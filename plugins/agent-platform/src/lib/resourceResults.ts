/**
 * What agent-manager answers a write of an organization's object
 * (`ResourceResult`). A write that needs a key asks the person for it through
 * an MCP URL elicitation for credential-api's page, and answers once the key
 * is saved there: the portal never sees a value.
 */

export type CredentialState = 'present' | 'committed' | 'missing' | 'replace';

export type CredentialPair = {
  secret: string;
  key: string;
  state: CredentialState;
  next?: string;
};

export type CommitResult = {
  repository?: string;
  base?: string;
  branch?: string;
  pullRequest?: string;
  number?: number;
  /** The GitHub login the pull request is opened as. */
  author?: string;
  /** Who reviews it. */
  review?: string;
};

/**
 * agent-manager's names of the objects a write writes; `credential` is a key
 * replacement, which writes the Secret only.
 */
export type ResourceKind =
  'model' | 'connector' | 'egressPolicy' | 'credential';

/** What a write answers. */
export type ResourceResult = {
  /** The organization the write is in, by its name; none for the installation's. */
  organization?: string;
  /** Its namespace, a detail. */
  namespace?: string;
  public?: boolean;
  kind?: ResourceKind;
  name?: string;
  created?: boolean;
  deleted?: boolean;
  /** Models only: the organization's default model after the write. */
  defaultModel?: string;
  /** Models only: the models whose default mark the write moved away. */
  unmarked?: string[];
  note?: string;
  /** The key is not saved, and nothing was written. */
  pending?: boolean;
  dryRun?: boolean;
  requestedBy?: string;
  credentials?: CredentialPair[];
  commit?: CommitResult;
};

/**
 * A write that ended without its key saved: the person left the key's page,
 * or the answer is still `pending`. Nothing was written.
 */
export class KeyNotSavedError extends Error {
  constructor(options?: { cause?: unknown; cancelled?: boolean }) {
    super(
      options?.cancelled
        ? 'Credential request cancelled. No changes were made.'
        : 'The key was not saved, so nothing was written.',
      options,
    );
    this.name = 'KeyNotSavedError';
  }
}

/**
 * `result`, once the write is finished. The call answers after the key is
 * saved on credential-api's page; an answer still `pending` is refused with
 * {@link KeyNotSavedError}.
 */
export function finishedWrite<T extends ResourceResult>(result: T): T {
  if (result.pending) {
    throw new KeyNotSavedError();
  }
  return result;
}
