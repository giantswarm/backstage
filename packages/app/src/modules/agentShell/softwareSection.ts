import { configApiRef, useApiHolder } from '@backstage/core-plugin-api';
import type { FilterPredicate } from '@backstage/filter-predicates';
import { agentShellOn } from './predicates';

/** The config key that turns the shell's Software section on. */
export const SOFTWARE_SECTION_CONFIG_KEY =
  'gs.features.softwareSection.enabled';

/**
 * The feature flag the Software section's extensions key on. It is not
 * registered, so the settings page never lists it: `PortalFeatureFlags`
 * reports it from {@link SOFTWARE_SECTION_CONFIG_KEY} alone, because extension
 * predicates can only read feature flags.
 */
export const SOFTWARE_SECTION_FLAG = 'software-section';

/** Whether the deployment turned the Software section on; off by default. */
export function isSoftwareSectionConfigured(config: {
  getOptionalBoolean(key: string): boolean | undefined;
}): boolean {
  return config.getOptionalBoolean(SOFTWARE_SECTION_CONFIG_KEY) === true;
}

/**
 * The extension predicate of the Software section's page: the shell is
 * available and the deployment turned the section on.
 */
export const softwareSectionOn: FilterPredicate = {
  $all: [agentShellOn, { featureFlags: { $contains: SOFTWARE_SECTION_FLAG } }],
};

/**
 * Whether this deployment turned the Software section on, for the chrome:
 * `/software` is in the agent area only then, so with the section off the
 * address renders as it did before the section existed.
 */
export function useSoftwareSectionConfigured(): boolean {
  const config = useApiHolder().get(configApiRef);
  return config ? isSoftwareSectionConfigured(config) : false;
}
