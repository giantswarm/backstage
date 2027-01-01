import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import { createRouter } from './router';

/**
 * musterPlugin backend plugin
 *
 * Thin REST proxy over the muster MCP server's core workflow tools
 * (core_workflow_list, and core_workflow_run_list/get or, before muster 6,
 * core_workflow_execution_list/get), consumed by the muster frontend plugin
 * for workflow visualization.
 *
 * @public
 */
export const musterPlugin = createBackendPlugin({
  pluginId: 'muster',
  register(env) {
    env.registerInit({
      deps: {
        httpRouter: coreServices.httpRouter,
        logger: coreServices.logger,
        config: coreServices.rootConfig,
        lifecycle: coreServices.rootLifecycle,
        httpAuth: coreServices.httpAuth,
        catalog: catalogServiceRef,
      },
      async init({ httpRouter, logger, config, lifecycle, httpAuth, catalog }) {
        httpRouter.use(
          await createRouter({
            logger,
            config,
            lifecycle,
            httpAuth,
            catalog,
          }),
        );
      },
    });
  },
});
