import type { Config } from '@backstage/config';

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

  const configuredOrigin = block.getOptionalString('agentgateway.origin');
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
        `gs.installations.${name}.agentPlatform.agentgateway.origin must be an HTTPS origin`,
      );
    }
    agentgatewayOrigin = url.origin;
  }

  return {
    musterEnabled: block.getOptionalBoolean('muster.enabled'),
    kagentEnabled: block.getOptionalBoolean('kagent.enabled'),
    agentgatewayOrigin,
  };
}
