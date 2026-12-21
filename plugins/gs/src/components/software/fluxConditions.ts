/** How a condition of a Flux object reads: its dot's tone, and whether its message is an error. */
export type ConditionTone = 'success' | 'danger' | 'warning' | 'info';

/**
 * The conditions Flux sets in an "abnormal-true" polarity, where `True`
 * means something is wrong or under way (`fluxcd/pkg` `apis/meta`
 * `StalledCondition` and `ReconcilingCondition`; helm-controller's
 * `DriftedCondition`), and the tone each takes when `True`. Every other
 * condition reads normally: `Ready`, `Released`, `TestSuccess`, `Healthy`.
 */
const ABNORMAL_TRUE: Record<string, ConditionTone> = {
  Stalled: 'danger',
  Reconciling: 'info',
  Drifted: 'warning',
};

/**
 * The tone of a Flux condition by its type's polarity. helm-controller's
 * `Remediated` is an error whatever its status: True after a rollback or an
 * uninstall that followed a failed release, False when that failed too
 * ("Any remediated state is considered an error", its `summarize`).
 */
export function conditionTone(type: string, status: string): ConditionTone {
  if (type === 'Remediated') {
    return 'danger';
  }
  const abnormal = ABNORMAL_TRUE[type];
  if (abnormal) {
    if (status === 'True') {
      return abnormal;
    }
    return status === 'False' ? 'success' : 'info';
  }
  if (status === 'True') {
    return 'success';
  }
  return status === 'False' ? 'danger' : 'info';
}
