import type { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';

import type {
  ModelConfigFormValues,
  modelPlaceArguments,
} from '../../lib/modelConfigs';
import type { CommitResult } from '../../lib/resourceResults';

/** Where a model is written, and how. */
export type ModelWriteScope = {
  installation: string;
  namespace: string;
  /** The model's organization, as the model tools take it. */
  place: ReturnType<typeof modelPlaceArguments>;
  /**
   * Whether the model is an organization's: it has settings and goes through
   * the platform's gateway, where the installation's has its own endpoint.
   */
  isOrganizationModel: boolean;
  /** The `mode` argument of a write: `commit` for content applied from git. */
  mode: () => Promise<{ mode?: 'commit' }>;
};

export type NewModel = {
  name: string;
  values: ModelConfigFormValues;
  /** The Secret and key of another model to use; none asks for a new key. */
  existingCredential?: { secret: string; key: string };
  /** Move the namespace's default mark to the new model. */
  makeDefault: boolean;
  /** Make the new model the default if no model is marked by then. */
  defaultIfNone: boolean;
};

export type ModelChange = {
  original: ModelConfig;
  values: ModelConfigFormValues;
  /** What the form opened with: only what differs from it is written. */
  initial: ModelConfigFormValues;
};

export type KeyReplacement = {
  original: ModelConfig;
  /** The address the model moves to in the same write as its new key. */
  baseUrl?: string;
};

export type CreatedModel = {
  isDefault: boolean;
  /** Why the model that was added is not the default. */
  defaultProblem?: string;
  commit?: CommitResult;
};

export type ChangedModel = {
  /** Whether the model is its namespace's default after the write. */
  isDefault: boolean;
  /** Whether the change is live: a pull request changes nothing yet. */
  changed: boolean;
  commit?: CommitResult;
};

/**
 * Writes models through one manager, as the signed-in person. `can…` answers
 * whether the manager takes that write on this installation, and writes
 * nothing.
 */
export interface ModelWriter {
  /**
   * Whether a new key also changes the model's own manifest, so that in mode
   * commit it cannot be proposed beside another change of the model.
   */
  readonly keyChangesModelManifest: boolean;

  canCreate(model: NewModel): Promise<boolean>;
  create(model: NewModel): Promise<CreatedModel>;

  canUpdate(change: ModelChange): Promise<boolean>;
  update(change: ModelChange): Promise<ChangedModel>;

  canReplaceKey(replacement: KeyReplacement): Promise<boolean>;
  /** Asks the person for the key; answers once it is saved. */
  replaceKey(replacement: KeyReplacement): Promise<{ commit?: CommitResult }>;
}
