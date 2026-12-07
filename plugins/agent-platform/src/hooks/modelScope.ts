import {
  organizationsUndecided,
  type OrganizationDirectoryValue,
} from '../components/OrganizationDirectoryProvider';
import { isPlatformNamespace } from '../lib/tenants';

/**
 * Why a model write in `namespace` is refused because the portal cannot tell
 * whether the namespace is an organization's or the installation's (the
 * platform's namespace its `get_info` names), or `undefined` when it can.
 * The scope decides which credential form finishes the write, so it is
 * never guessed.
 */
export function modelScopeRefusal(
  organizations: OrganizationDirectoryValue,
  installation: string,
  namespace: string,
): string | undefined {
  if (
    isPlatformNamespace(
      namespace,
      organizations.platformNamespaceOf(installation),
    ) ||
    organizations.directory.get(namespace)
  ) {
    return undefined;
  }
  const undecided = organizationsUndecided(organizations, installation);
  return undecided
    ? `Could not tell whether ${namespace} is an organization's namespace or the installation's, so no model was written. Try again once agent-manager answers: ${undecided}`
    : undefined;
}

/**
 * Why a model of the installation's own can be neither added nor saved on
 * `installation`: its `get_info` has not named the platform's namespace,
 * where those models live.
 */
export function platformModelsUnknown(
  organizations: OrganizationDirectoryValue,
  installation: string,
): string {
  const undecided = organizationsUndecided(organizations, installation);
  return `Could not tell which namespace holds the models of ${installation}, so no model was written.${
    undecided ? ` Try again once agent-manager answers: ${undecided}` : ''
  }`;
}
