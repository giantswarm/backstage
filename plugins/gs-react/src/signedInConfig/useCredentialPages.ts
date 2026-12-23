import { useMemo } from 'react';
import { Config } from '@backstage/config';
import type { CredentialPage } from '@giantswarm/backstage-plugin-ui-react';
import { useSignedInConfig } from './useSignedInConfig';

/**
 * The installations' credential pages
 * (`gs.installations.<name>.agentPlatform.credentialApi.origin`), sorted by
 * installation. Empty until the signed-in config has loaded.
 */
export function credentialPagesOf(
  config: Config | undefined,
): CredentialPage[] {
  const installations = config?.getOptionalConfig('gs.installations');
  if (!installations) {
    return [];
  }
  return installations
    .keys()
    .flatMap(installation => {
      const origin = installations.getOptionalString(
        `${installation}.agentPlatform.credentialApi.origin`,
      );
      return origin ? [{ installation, origin }] : [];
    })
    .sort((a, b) => a.installation.localeCompare(b.installation));
}

/** {@link credentialPagesOf} the signed-in config, stable across renders. */
export function useCredentialPages(): CredentialPage[] {
  const { config } = useSignedInConfig();
  return useMemo(() => credentialPagesOf(config), [config]);
}
