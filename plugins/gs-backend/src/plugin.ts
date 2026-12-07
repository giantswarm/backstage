import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import { actionsRegistryServiceRef } from '@backstage/backend-plugin-api/alpha';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import {
  DefaultGithubCredentialsProvider,
  ScmIntegrations,
} from '@backstage/integration';
import { registerMcpActions } from './mcpActions';
import { createRouter } from './router';
import {
  containerRegistryServiceRef,
  mimirServiceRef,
} from '@giantswarm/backstage-plugin-gs-node';
import { ManagementClusterVersionsService } from './services/ManagementClusterVersions';
import { FleetAccessService } from './services/FleetAccess';
import { InstallationReader } from './services/InstallationReader';

/**
 * GS backend plugin
 *
 * @public
 */
export const gsPlugin = createBackendPlugin({
  pluginId: 'gs',
  register(env) {
    env.registerInit({
      deps: {
        httpRouter: coreServices.httpRouter,
        logger: coreServices.logger,
        config: coreServices.rootConfig,
        auth: coreServices.auth,
        httpAuth: coreServices.httpAuth,
        discovery: coreServices.discovery,
        containerRegistry: containerRegistryServiceRef,
        mimir: mimirServiceRef,
        actionsRegistry: actionsRegistryServiceRef,
        catalog: catalogServiceRef,
      },
      async init({
        httpRouter,
        logger,
        config,
        auth,
        httpAuth,
        discovery,
        containerRegistry,
        mimir,
        actionsRegistry,
        catalog,
      }) {
        const integrations = ScmIntegrations.fromConfig(config);
        const githubCredentialsProvider =
          DefaultGithubCredentialsProvider.fromIntegrations(integrations);

        const installationReader = new InstallationReader({
          config,
          auth,
          discovery,
        });
        httpRouter.use(
          await createRouter({
            config,
            containerRegistry,
            mimir,
            githubCredentialsProvider,
            httpAuth,
            managementClusterVersions: new ManagementClusterVersionsService({
              reader: installationReader,
              logger,
            }),
            fleetAccess: new FleetAccessService({
              reader: installationReader,
              logger,
            }),
            logger,
          }),
        );

        registerMcpActions(
          actionsRegistry,
          containerRegistry,
          githubCredentialsProvider,
          catalog,
          logger,
        );
      },
    });
  },
});
