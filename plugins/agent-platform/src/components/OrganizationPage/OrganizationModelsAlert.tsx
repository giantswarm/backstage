import { useRouteRef } from '@backstage/frontend-plugin-api';
import { Alert, ButtonLink } from '@backstage/ui';

import { useAgentManagerModelConfigs } from '../../hooks/useAgentManagerModelConfigs';
import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import { useModelKeyAccess } from '../../hooks/useOrganizationAccess';
import { newModelRouteRef } from '../../routes';

export type OrganizationModelsAlertProps = {
  installation: string;
  /** The organization namespace. */
  namespace: string;
  /** The organization's changes are off: nothing to ask of its admins. */
  changesOff?: boolean;
};

/**
 * Tells the organization's admins (those who may add its models) that it has
 * no model, or none marked as the default, and links to where they fix it.
 * Says nothing to anyone else, while a read is out or failed, or with the
 * organization's changes off.
 */
export function OrganizationModelsAlert({
  installation,
  namespace,
  changesOff = false,
}: OrganizationModelsAlertProps) {
  const access = useModelKeyAccess(installation, namespace, {
    enabled: !changesOff,
  });
  // Read for its admins only: an empty namespace asks nothing.
  const models = useAgentManagerModelConfigs(
    installation,
    access.models ? namespace : '',
    true,
  );
  const newModelRoute = useRouteRef(newModelRouteRef);
  const { models: modelsPath } = useCustomizePaths();

  if (changesOff || !access.models || models.isLoading || models.failure) {
    return null;
  }
  if (models.modelConfigs.length === 0) {
    const href = newModelRoute?.();
    return (
      <Alert
        status="warning"
        icon
        title="This organization has no model yet"
        description="Its agents run on a model with the organization's own key. Add one; the key is entered once and never shown back."
        customActions={
          href ? (
            <ButtonLink href={href} size="small" variant="secondary">
              New model
            </ButtonLink>
          ) : undefined
        }
      />
    );
  }
  if (!models.modelConfigs.some(model => model.default)) {
    return (
      <Alert
        status="warning"
        icon
        title="No default model"
        description="The organization's curated agents run on its default model. Mark one of its models as the default."
        customActions={
          modelsPath ? (
            <ButtonLink href={modelsPath} size="small" variant="secondary">
              Models
            </ButtonLink>
          ) : undefined
        }
      />
    );
  }
  return null;
}
