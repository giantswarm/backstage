/**
 * The agent-platform plugin's fixture data for other fixture modules
 * (docs/fixtures.md). A subpath of its own
 * (`@giantswarm/backstage-plugin-agent-platform/fixtures`) so nothing reaches
 * a production build through the package's main entry; only fixture modules
 * and tests import it.
 */
import type { KubeObjectInterface } from '@giantswarm/backstage-plugin-kubernetes-react';

import { agentManagerFixtureState } from './agentManagerFixtureState';
import { clusterCreationFixtureState } from './clusterCreationFixtureState';
import { appDeploymentFixtureState } from './appDeploymentFixtureState';

export {
  FOREIGN_PUBLIC_AGENT,
  OWN_PUBLIC_AGENT,
} from './agentManagerFixtureState';

/**
 * The agent-platform objects of an installation, as its Kubernetes API lists
 * them: each organization namespace's Harness and models, each agent's Agent
 * and carrier `RemoteMCPServer`, the data set's and the public agents' of
 * {@link OWN_PUBLIC_AGENT} and {@link FOREIGN_PUBLIC_AGENT} beside them,
 * with what agent-manager's fixture wrote since the page loaded. The same
 * array while nothing changed.
 */
export function agentPlatformKubernetesObjectsOf(
  installation: string,
): KubeObjectInterface[] {
  return agentManagerFixtureState().kubernetesObjectsOf(installation);
}

/**
 * The clusters created in fixture mode with cluster-manager's
 * `create_cluster` in mode `apply`, as an installation's Kubernetes API lists
 * them: their ConfigMap and HelmRelease.
 */
export function clusterCreationKubernetesObjectsOf(
  installation: string,
): readonly KubeObjectInterface[] {
  return clusterCreationFixtureState().kubernetesObjectsOf(installation);
}

/**
 * The app deployments applied in fixture mode with cluster-manager's
 * `deploy_app` in mode `apply`, as an installation's Kubernetes API lists
 * them: their OCIRepository and HelmRelease.
 */
export function appDeploymentKubernetesObjectsOf(
  installation: string,
): readonly KubeObjectInterface[] {
  return appDeploymentFixtureState().kubernetesObjectsOf(installation);
}

/**
 * The agent-platform fixtures' answer to an access review of an
 * installation: whether the person may create an organization, or change its
 * models, members or credentials, from their role there. Undefined for a
 * review they don't decide.
 */
export function agentPlatformAccessReviewOf(
  installation: string,
  attributes: {
    verb?: string;
    group?: string;
    resource?: string;
    namespace?: string;
    name?: string;
  },
): boolean | undefined {
  return agentManagerFixtureState().allows(installation, attributes);
}

export {
  portalSkillRepositories,
  portalSkillSourceOf,
} from './SkillDiscoveryFixtureApi';
