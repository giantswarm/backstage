/** Which installations a fleet read asks now, and whether the home has settled. */
export type HomeFirst = {
  /**
   * Whether every installation may be asked: there is no home, the home is
   * not among `installations`, or it has answered.
   */
  homeSettled: boolean;
  /**
   * The installations to ask now: the home alone until it has settled, then
   * `installations` itself (the same array, so memos keyed on it hold).
   */
  queried: string[];
};

/**
 * Home first: the home installation is asked alone, and the others only once
 * it has answered (rows, an empty list, or a failure), so its data is on
 * screen before any other installation is asked. On a repeat visit its answer
 * comes from the persisted cache, so the others follow at once. A portal
 * without a home, or a scope that leaves the home out, asks every
 * installation from the start.
 *
 * `homeAnswered` is the read's own signal that the home's request settled,
 * whichever way the read keeps it.
 */
export function homeFirst(
  installations: string[],
  home: string | undefined,
  homeAnswered: boolean,
): HomeFirst {
  const homeSettled =
    home === undefined || !installations.includes(home) || homeAnswered;
  return {
    homeSettled,
    queried: homeSettled
      ? installations
      : installations.filter(installation => installation === home),
  };
}
