import type { StatusOptions } from '../deployments/utils/getStatus';

/**
 * How the Software section reads an App's or a HelmRelease's status: a
 * HelmRelease with a `Remediated` condition is Failed, as helm-controller
 * counts it. The classic pages read it as they always have.
 */
export const SOFTWARE_STATUS_OPTIONS: StatusOptions = {
  remediatedIsFailed: true,
};
