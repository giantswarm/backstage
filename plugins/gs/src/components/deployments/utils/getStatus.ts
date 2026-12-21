import {
  App,
  HelmRelease,
} from '@giantswarm/backstage-plugin-kubernetes-react';

export const AppStatuses = {
  Unknown: 'unknown',
  Deployed: 'deployed',
  Uninstalled: 'uninstalled',
  Superseded: 'superseded',
  Failed: 'failed',
  Uninstalling: 'uninstalling',
  PendingInstall: 'pending-install',
  PendingUpgrade: 'pending-upgrade',
  PendingRollback: 'pending-rollback',
} as const;

export const HelmReleaseStatuses = {
  Unknown: 'unknown',
  Failed: 'failed',
  Stalled: 'stalled',
  Reconciling: 'reconciling',
  Reconciled: 'reconciled',
} as const;

function getAppStatus(app: App) {
  const status = app.getStatus();

  return status?.release.status;
}

export type StatusOptions = {
  /**
   * Whether a HelmRelease with a `Remediated` condition is Failed, as
   * helm-controller counts it (a rollback or uninstall that followed a
   * failed release). The Software section's pages pass it; the classic
   * pages read the status as they always have.
   */
  remediatedIsFailed?: boolean;
};

function getHelmReleaseStatus(
  helmRelease: HelmRelease,
  { remediatedIsFailed = false }: StatusOptions,
) {
  const conditions = helmRelease.getStatusConditions();
  if (!conditions) {
    return undefined;
  }

  if (
    conditions.some(
      c =>
        (c.type === 'Ready' && c.status === 'False') ||
        (remediatedIsFailed && c.type === 'Remediated'),
    )
  ) {
    return HelmReleaseStatuses.Failed;
  }

  if (conditions.some(c => c.type === 'Stalled' && c.status === 'True')) {
    return HelmReleaseStatuses.Stalled;
  }

  if (conditions.some(c => c.type === 'Reconciling' && c.status === 'True')) {
    return HelmReleaseStatuses.Reconciling;
  }

  if (conditions.some(c => c.type === 'Ready' && c.status === 'True')) {
    return HelmReleaseStatuses.Reconciled;
  }

  return HelmReleaseStatuses.Unknown;
}

export function getStatus(
  deployment: App | HelmRelease,
  options: StatusOptions = {},
) {
  if (deployment instanceof App) {
    return getAppStatus(deployment);
  }

  if (deployment instanceof HelmRelease) {
    return getHelmReleaseStatus(deployment, options);
  }

  return undefined;
}

export function getAggregatedStatus(
  deployment: App | HelmRelease,
  options: StatusOptions = {},
) {
  const status = getStatus(deployment, options);

  if (!status) {
    return undefined;
  }

  const successfulStatuses = ['reconciled', 'deployed'];

  const pendingStatuses = [
    'reconciling',
    'pending-install',
    'pending-upgrade',
    'pending-rollback',
    'uninstalling',
  ];

  if (successfulStatuses.includes(status)) {
    return 'successful';
  }

  if (pendingStatuses.includes(status)) {
    return 'pending';
  }

  return 'failed';
}
