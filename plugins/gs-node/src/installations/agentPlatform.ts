import { Config } from '@backstage/config';

/**
 * What a `gs.installations` entry says about the Agent Platform on that
 * installation (`gs.installations.<name>.agentPlatform`), as
 * giantswarm-platform-manager renders it.
 */
export type InstallationAgentPlatform = {
  /**
   * Whether the installation runs the Agent Platform. `false`: no muster or
   * kagent endpoint is derived for it and nothing is asked there. Unset: the
   * endpoints are derived from the base domain.
   */
  enabled?: boolean;
  /**
   * The origin this portal reaches the platform through when it is not on the
   * installation's public hosts, e.g. a tunnel to agentgateway's in-cluster
   * listener: muster at `<gatewayUrl>/mcp`, the kagent controller at
   * `<gatewayUrl>`. Without a trailing slash.
   */
  gatewayUrl?: string;
};

/** The `agentPlatform` block of the `gs.installations` entry `name`. */
export function readInstallationAgentPlatform(
  installations: Config | undefined,
  name: string,
): InstallationAgentPlatform {
  const block = installations?.getOptionalConfig(`${name}.agentPlatform`);
  if (!block) {
    return {};
  }
  return {
    enabled: block.getOptionalBoolean('enabled'),
    gatewayUrl: block.getOptionalString('gatewayUrl')?.replace(/\/+$/, ''),
  };
}
