import { Config } from '@backstage/config';

export type InstallationAgentPlatform = {
  musterEnabled?: boolean;
  kagentEnabled?: boolean;
  agentgatewayOrigin?: string;
};

/** Reads the backend routing settings for a gs.installations entry. */
export function readInstallationAgentPlatform(
  installations: Config | undefined,
  name: string,
): InstallationAgentPlatform {
  const block = installations?.getOptionalConfig(`${name}.agentPlatform`);
  if (!block) {
    return {};
  }

  const configuredOrigin = block.getOptionalString('agentgatewayOrigin');
  let agentgatewayOrigin: string | undefined;
  if (configuredOrigin !== undefined) {
    const url = URL.canParse(configuredOrigin)
      ? new URL(configuredOrigin)
      : undefined;
    if (
      !url ||
      url.protocol !== 'https:' ||
      !/^https:\/\/[^/?#@\\]+\/?$/i.test(configuredOrigin)
    ) {
      throw new Error(
        `gs.installations.${name}.agentPlatform.agentgatewayOrigin must be an HTTPS origin`,
      );
    }
    agentgatewayOrigin = url.origin;
  }

  return {
    musterEnabled: block.getOptionalBoolean('musterEnabled'),
    kagentEnabled: block.getOptionalBoolean('kagentEnabled'),
    agentgatewayOrigin,
  };
}
