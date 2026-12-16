import type { LoggerService } from '@backstage/backend-plugin-api';
import type { Config } from '@backstage/config';
import { readInstallationAgentPlatform } from './agentPlatform';

/** One installation's kagent controller. */
export interface KagentInstallationConfig {
  /** Installation name, as in `gs.installations`. */
  name: string;
  /**
   * The gRPC origin of the kagent controller route — `https://<host>[:port]`,
   * no path. The service paths (`/kagent.api.v1alpha1.SessionService/…`,
   * `/lf.a2a.v1.A2AService/…`) are what the transport appends.
   */
  apiBaseUrl: string;
}

/**
 * Derive the controller's gRPC origin for an installation from its base domain.
 *
 * The hostname matches the `agent-platform-connectivity` chart's controller
 * route hostname (`agent-platform.kagent.controllerHostname`, which defaults to
 * `agentgateway.<codename>.<base>`, exactly `agentgateway.<baseDomain>`), on
 * which the chart's `GRPCRoute` serves the controller's services through
 * agentgateway. It is the same origin the chart writes into the Backstage
 * app-config as `apiBaseUrl` when it renders that file itself. No path: gRPC is
 * matched by service, not by prefix.
 *
 * Returns undefined when the installation has no `baseDomain`.
 */
export function deriveKagentApiBaseUrl(
  baseDomain: string | undefined,
): string | undefined {
  if (!baseDomain) {
    return undefined;
  }
  return `https://agentgateway.${baseDomain}`;
}

/** Whether a configured URL is absolute and http(s), so a transport can use it. */
function isAbsoluteHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Resolve the installations this proxy can target, keyed by name.
 *
 * The explicit kagent allowlist controls membership when present. Otherwise
 * fleet entries are eligible unless kagent is disabled for them.
 * Installations that resolve to no URL are logged once at init and omitted.
 */
export function readKagentInstallationsFromConfig(
  config: Config,
  logger: LoggerService,
): Map<string, KagentInstallationConfig> {
  const result = new Map<string, KagentInstallationConfig>();

  const gsInstallations = config.getOptionalConfig('gs.installations');
  const overrides = config.getOptionalConfig(
    'agentPlatform.kagent.installations',
  );
  const names = overrides?.keys() ?? gsInstallations?.keys() ?? [];

  for (const name of names) {
    const platform = readInstallationAgentPlatform(gsInstallations, name);
    if (!overrides && platform.kagentEnabled === false) {
      continue;
    }
    const explicitUrl = overrides?.getOptionalString(`${name}.apiBaseUrl`);
    const apiBaseUrl =
      explicitUrl ??
      platform.agentgatewayOrigin ??
      deriveKagentApiBaseUrl(
        gsInstallations?.getOptionalString(`${name}.baseDomain`),
      );

    if (!apiBaseUrl) {
      logger.info(
        `Skipping kagent proxy for installation '${name}': no apiBaseUrl configured and no baseDomain to derive one from.`,
      );
      continue;
    }

    // Reject a non-absolute URL here rather than letting it fail per request:
    // an operator omitting the scheme would otherwise surface as an opaque
    // transport failure on every call instead of one clear message at startup.
    if (!isAbsoluteHttpUrl(apiBaseUrl)) {
      logger.warn(
        `Skipping kagent proxy for installation '${name}': apiBaseUrl must be an absolute http(s) URL.`,
        { apiBaseUrl },
      );
      continue;
    }

    result.set(name, {
      name,
      apiBaseUrl: apiBaseUrl.replace(/\/+$/, ''),
    });
  }

  return result;
}
