/**
 * Coarse health of a person's access to one installation's cluster.
 * `session-expired` is fixed by one main sign-in, `degraded` only by the
 * cluster or the token broker recovering. `connecting` means no answer yet.
 */
export type ClusterAccessState =
  'connecting' | 'healthy' | 'degraded' | 'session-expired';

export type ClusterAccess = {
  state: ClusterAccessState;
  /** Short explanation of a `degraded` or `session-expired` state. */
  reason?: string;
};

/** The answer of `GET /api/gs/installations/access`. */
export type FleetAccessResponse = {
  /** The access of every installation the backend checks as the person. */
  installations: Record<string, ClusterAccess>;
  /** The installations only the browser can check as the person. */
  readInBrowser: string[];
};
