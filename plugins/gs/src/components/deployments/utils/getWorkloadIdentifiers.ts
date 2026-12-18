import {
  App,
  HelmRelease,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { sha256Hex } from '../../utils/sha256';

/** Helm's longest release name, past which Flux shortens it. */
const MAX_RELEASE_NAME_LENGTH = 53;
const SHORT_HASH_LENGTH = 12;

/**
 * A release name as Flux's helm-controller shortens it (`ShortenName`):
 * past 53 characters, its first 40, a hyphen, and the first 12 hex digits of
 * the SHA-256 of the whole name.
 */
export function shortenReleaseName(name: string): string {
  if (name.length <= MAX_RELEASE_NAME_LENGTH) {
    return name;
  }
  const head = name.slice(0, MAX_RELEASE_NAME_LENGTH - SHORT_HASH_LENGTH - 1);
  return `${head}-${sha256Hex(name).slice(0, SHORT_HASH_LENGTH)}`;
}

/**
 * The name of a HelmRelease's Helm release: the one Flux recorded in its
 * history, else as Flux derives it (`GetReleaseName`, then `ShortenName`):
 * `spec.releaseName`, else `<spec.targetNamespace>-<name>` where a target
 * namespace is set, else its name.
 */
export function helmReleaseName(release: HelmRelease): string {
  const history = (release.jsonData.status?.history ?? []) as {
    name?: string;
  }[];
  const recorded = history[0]?.name;
  if (recorded) {
    return recorded;
  }
  const targetNamespace = release.getTargetNamespace();
  const name =
    release.getReleaseName() ||
    (targetNamespace
      ? `${targetNamespace}-${release.getName()}`
      : release.getName());
  return shortenReleaseName(name);
}

/**
 * Derives the namespace where the workload pods actually run.
 * - For HelmRelease CRs: `spec.targetNamespace` (falls back to the CR namespace).
 * - For App CRs: `spec.namespace` is the target deployment namespace.
 */
export function getWorkloadNamespace(deployment: App | HelmRelease): string {
  if (deployment instanceof HelmRelease) {
    return deployment.getTargetNamespace() ?? deployment.getNamespace() ?? '';
  }
  return deployment.getSpec()?.namespace ?? deployment.getNamespace() ?? '';
}

/**
 * Derives the pod name prefix for the workload.
 * - For HelmRelease CRs: its Helm release's name ({@link helmReleaseName}).
 * - For App CRs: `spec.name` (the Helm release name, falls back to the CR name).
 */
export function getWorkloadPodPrefix(deployment: App | HelmRelease): string {
  if (deployment instanceof HelmRelease) {
    return helmReleaseName(deployment);
  }
  return deployment.getSpec()?.name ?? deployment.getName();
}
