import { LoggerService } from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';
import {
  MusterInstallationConfig,
  readMusterServerFromConfig,
} from './MusterMcpClient';

/**
 * Whether requests to the installation must carry the person's token: when
 * its entry declares an `authProvider`.
 */
export function musterInstallationRequiresAuth(
  installation: Pick<MusterInstallationConfig, 'authProvider'>,
): boolean {
  return Boolean(installation.authProvider);
}

export type MusterInstallationCounts = {
  /** Entries listed in `muster.installations`. */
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
 * name: the entries of `muster.installations`, each with its `url`. A portal
 * lists the musters it reaches; nothing is guessed from `gs.installations`,
 * where most entries run no muster this portal can reach.
 *
 * When `muster.installations` is not set, the legacy single `aiChat.mcp` entry
 * selected by `muster.serverName` (default `muster`) is used, as before.
 */
export function resolveMusterInstallations(
  config: Config,
  logger: LoggerService,
): ResolvedMusterInstallations {
  const installations = new Map<string, MusterInstallationConfig>();

  for (const entry of config.getOptionalConfigArray('muster.installations') ??
    []) {
    const name = entry.getString('name');
    if (installations.has(name)) {
      logger.warn(
        `Duplicate muster installation '${name}' in muster.installations; keeping the first.`,
      );
      continue;
    }
    const url = entry.getOptionalString('url');
    if (!url) {
      logger.warn(
        `Skipping muster installation '${name}' from muster.installations: it has no url.`,
      );
      continue;
    }
    installations.set(name, {
      name,
      url,
      authProvider: entry.getOptionalString('authProvider'),
      headers: readHeaders(entry.getOptionalConfig('headers')),
      prometheusServer: entry.getOptionalString('prometheusServer'),
      publicUrl: entry.getOptionalString('publicUrl'),
    });
  }
  const configured = installations.size;

  if (installations.size === 0) {
    const legacy = readMusterServerFromConfig(config, logger);
    if (legacy) {
      const name = config.getOptionalString('muster.serverName') ?? 'muster';
      installations.set(name, { name, ...legacy });
    }
  }

  return {
    installations,
    counts: { configured, total: installations.size },
  };
}
