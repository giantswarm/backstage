/** One file of a commit: its content shown on a dry run only. */
export type CommitFile = {
  path: string;
  action: string;
  content?: string;
};

/**
 * A write in mode `commit` (giantswarm/agent-manager#24): the repository that
 * owns the release, the directory and files, and — not on a dry run, and not
 * when the repository already says so — the pull request opened as the person;
 * `liveSteps` are what the merge alone does not do. agent-manager,
 * cluster-manager and model-manager answer it in the same shape.
 */
export type GitOpsCommit = {
  repository: string;
  base: string;
  directory: string;
  /** The Flux Kustomization that lands the files; empty for a named target. */
  kustomization?: string;
  prune: boolean;
  branch: string;
  files: CommitFile[];
  pullRequest?: string;
  number?: number;
  author?: string;
  liveSteps?: string[];
};
