/** How a deployment's kind (`DeploymentData.kind`, lower case) reads. */
export const DEPLOYMENT_KIND_LABELS: Record<string, string> = {
  app: 'App',
  helmrelease: 'HelmRelease',
  deployment: 'Deployment',
  statefulset: 'StatefulSet',
  daemonset: 'DaemonSet',
};
