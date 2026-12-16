import { LoggerService } from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';
import {
  MusterInstallationConfig,
  readMusterServerFromConfig,
} from './MusterMcpClient';
import { readInstallationAgentPlatform } from '../installations';

/**
 * Where a muster installation entry came from: `derived` from a
 * `gs.installations` entry's `baseDomain`, or `configured` in
 * `muster.installations` (which may override a derived entry of the same
 * name, or add one the fleet config does not know).
 */
export type MusterInstallationSource = NonNullable<
  MusterInstallationConfig['source']
>;

/**
 * The muster aggregator endpoint for an installation, from its base domain:
 * `https://muster.<baseDomain>/mcp` (the same derivation the kagent proxy uses
 * for `https://agentgateway.<baseDomain>`). Undefined without a base domain.
 */
export function deriveMusterUrl(
  baseDomain: string | undefined,
): string | undefined {
  if (!baseDomain) {
    return undefined;
  }
  return `https://muster.${baseDomain}/mcp`;
}

/**
 * Whether the endpoint requires a per-user token.
 */
export function musterInstallationRequiresAuth(
  installation: Pick<
    MusterInstallationConfig,
    'authProvider' | 'requiresUserToken' | 'source'
  >,
): boolean {
  return (
    Boolean(installation.authProvider || installation.requiresUserToken) ||
    installation.source === 'derived'
  );
}

export type MusterInstallationCounts = {
  /** Entries whose endpoint comes from a `gs.installations` base domain. */
  derived: number;
  /** Entries listed in `muster.installations` (overrides and additions). */
  configured: number;
  /** Entries in the resulting map. */
  total: number;
};

export type ResolvedMusterInstallations = {
  installations: Map<string, MusterInstallationConfig>;
  counts: MusterInstallationCounts;
};

function readHeaders(
  headersConfig: Config | undefined,
): Record<string, string> | undefined {
  if (!headersConfig) {
    return undefined;
  }
  const headers: Record<string, string> = {};
  for (const key of headersConfig.keys()) {
    headers[key] = headersConfig.getString(key);
  }
  return headers;
}

/**
 * Resolve the muster installations the proxy can target, keyed by installation
 * name: the union of the endpoints derived from the fleet configuration and
 * the entries configured for the plugin.
 *
 * 1. Fleet entries with a base domain and muster enabled or unspecified use
 *    the derived muster endpoint. A tunnel changes the connection address
 *    while the base domain still supplies the browser address.
 * 2. Every `muster.installations` entry overrides the derived entry of the same
 *    name field by field (`url`, `headers`, `prometheusServer`, `authProvider`)
 *    or, for a name the fleet configuration does not know, adds one -- then
 *    `url` is required.
 * 3. With legacy config only, an empty result falls back to the single
 *    `aiChat.mcp` entry selected by `muster.serverName` (default `muster`).
 *
 * `source` on each entry says which of `derived` / `configured` it is; the
 * counts feed the one start-up log line.
 */
export function resolveMusterInstallations(
  config: Config,
  logger: LoggerService,
): ResolvedMusterInstallations {
  return resolveInstallations(config, logger);
}

/** Resolves a named backend binding, including its legacy `muster.serverName` alias. */
export function resolveMusterInstallation(
  config: Config,
  logger: LoggerService,
  installationName: string,
): MusterInstallationConfig | undefined {
  return resolveInstallations(
    config,
    logger,
    installationName,
  ).installations.get(installationName);
}

function resolveInstallations(
  config: Config,
  logger: LoggerService,
  requestedInstallationName?: string,
): ResolvedMusterInstallations {
  const installations = new Map<string, MusterInstallationConfig>();
  let derived = 0;
  let configured = 0;
  let hasMusterRouting = false;

  const gsInstallations = config.getOptionalConfig('gs.installations');
  for (const name of gsInstallations?.keys() ?? []) {
    const platform = readInstallationAgentPlatform(gsInstallations, name);
    hasMusterRouting ||= platform.musterEnabled !== undefined;
    if (platform.musterEnabled === false) {
      continue;
    }
    const publicEndpoint = deriveMusterUrl(
      gsInstallations?.getOptionalString(`${name}.baseDomain`),
    );
    if (!publicEndpoint) {
      continue;
    }
    const origin = platform.agentgatewayOrigin;
    installations.set(name, {
      name,
      url: origin ? `${origin}/mcp` : publicEndpoint,
      ...(origin && { publicUrl: new URL(publicEndpoint).origin }),
      source: 'derived',
    });
    derived += 1;
  }

  const explicit = config.getOptionalConfigArray('muster.installations') ?? [];
  const seen = new Set<string>();
  for (const entry of explicit) {
    const name = entry.getString('name');
    if (seen.has(name)) {
      logger.warn(
        `Duplicate muster installation '${name}' in muster.installations; keeping the first.`,
      );
      continue;
    }
    seen.add(name);

    const base = installations.get(name);
    const explicitUrl = entry.getOptionalString('url');
    const url = explicitUrl ?? base?.url;
    if (!url) {
      logger.warn(
        `Skipping muster installation '${name}' from muster.installations: it has no url and no gs.installations entry with a baseDomain to derive one from.`,
      );
      continue;
    }

    installations.set(name, {
      name,
      url,
      authProvider:
        entry.getOptionalString('authProvider') ?? base?.authProvider,
      headers: readHeaders(entry.getOptionalConfig('headers')) ?? base?.headers,
      prometheusServer:
        entry.getOptionalString('prometheusServer') ?? base?.prometheusServer,
      publicUrl:
        entry.getOptionalString('publicUrl') ??
        (url === base?.url ? base.publicUrl : undefined),
      ...(explicitUrl === undefined &&
        base &&
        musterInstallationRequiresAuth(base) && { requiresUserToken: true }),
      source: 'configured',
    });
    if (base) {
      derived -= 1;
    }
    configured += 1;
  }

  if (!hasMusterRouting) {
    const name = config.getOptionalString('muster.serverName') ?? 'muster';
    const usesLegacyEntry =
      requestedInstallationName === undefined
        ? installations.size === 0
        : explicit.length === 0 &&
          requestedInstallationName === name &&
          !installations.has(name);
    if (usesLegacyEntry) {
      const legacy = readMusterServerFromConfig(config, logger);
      if (legacy) {
        installations.set(name, { name, ...legacy, source: 'configured' });
        configured += 1;
      }
    }
  }

  return {
    installations,
    counts: { derived, configured, total: installations.size },
  };
}
