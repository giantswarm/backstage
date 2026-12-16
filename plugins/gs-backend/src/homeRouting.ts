import type {
  LoggerService,
  RootConfigService,
} from '@backstage/backend-plugin-api';
import type { JsonObject } from '@backstage/types';
import {
  readInstallationAgentPlatform,
  readKagentInstallationsFromConfig,
  resolveMusterInstallations,
} from '@giantswarm/backstage-plugin-gs-node';

export function resolveHomeRouting(
  config: RootConfigService,
  logger: LoggerService,
): JsonObject {
  const fleet = config.getOptionalConfig('gs.installations');
  const kagentAllowlist = config.has('agentPlatform.kagent.installations');
  const kagent = readKagentInstallationsFromConfig(config, logger);
  const muster = resolveMusterInstallations(config, logger).installations;

  return Object.fromEntries(
    (fleet?.keys() ?? []).map(name => {
      const platform = readInstallationAgentPlatform(fleet, name);
      const musterTarget = muster.get(name);
      return [
        name,
        {
          ...((kagentAllowlist || platform.kagentEnabled !== undefined) && {
            kagent: kagent.has(name),
          }),
          ...((musterTarget?.source === 'configured' ||
            platform.musterEnabled !== undefined) && {
            muster: muster.has(name),
          }),
        },
      ];
    }),
  );
}
