import {
  coreExtensionData,
  createExtensionInput,
  createFrontendPlugin,
  PageBlueprint,
  ApiBlueprint,
  ExtensionDefinition,
} from '@backstage/frontend-plugin-api';
import {
  EntityCardBlueprint,
  EntityContentBlueprint,
  EntityContentLayoutBlueprint,
} from '@backstage/plugin-catalog-react/alpha';
import {
  FormFieldBlueprint,
  createFormField,
} from '@backstage/plugin-scaffolder-react/alpha';
import {
  configApiRef,
  discoveryApiRef,
  fetchApiRef,
  oauthRequestApiRef,
} from '@backstage/core-plugin-api';
import StorageIcon from '@material-ui/icons/Storage';
import CloudUploadIcon from '@material-ui/icons/CloudUpload';
import ApartmentIcon from '@material-ui/icons/Apartment';

import {
  appDeploymentTemplateRouteRef,
  clustersRouteRef,
  deploymentDetailsRouteRef,
  deploymentsRouteRef,
  entityDeploymentsRouteRef,
  fluxOverviewExternalRouteRef,
  fluxResourcesExternalRouteRef,
  installationsRouteRef,
  rootRouteRef,
} from './routes';
import {
  isEntityHelmChartTagged,
  isEntityInstallationResource,
  isEntityReadinessAvailable,
  isEntityKlausPersonality,
  isEntityWithOciRepository,
} from './components/utils/entity';
import { GSAuthProviders } from './apis/auth';
import {
  gsAuthProvidersApiRef,
  gsAuthApiRef,
  gsFallbackSignInAuthApiRef,
} from '@giantswarm/backstage-plugin-gs-react';
import { ClusterAccessStatusStore } from './apis/clusterAccessStatus';
import { clusterAccessStatusApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { MutedInstallationsStore } from './apis/mutedInstallations';
import { mutedInstallationsApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { isFixtureInstallation } from '@giantswarm/backstage-plugin-gs-common';
import { installationColumnsDataRef } from '@giantswarm/backstage-plugin-gs-react';
import { DiscoveryApiClient } from './apis/discovery/DiscoveryApiClient';
import {
  getInstallationsConfigSnapshot,
  subscribeInstallationsConfig,
} from '@giantswarm/backstage-plugin-gs-react';
import {
  ContainerRegistryClient,
  containerRegistryApiRef,
} from './apis/containerRegistry';
import { GitHubClient, gitHubApiRef } from './apis/github';
import { MimirClient } from './apis/mimir';
import { mimirApiRef } from '@giantswarm/backstage-plugin-gs-react';
import {
  ManagementClustersClient,
  managementClustersApiRef,
} from './apis/managementClusters';
import {
  externalUrlConsentApiRef,
  lazyApi,
} from '@giantswarm/backstage-plugin-ui-react';

// Pages
// The Clusters pages take actions other plugins contribute, by node id
// (`page:gs/clusters`): `listActions` beside the list's header, `clusterActions`
// beside a cluster's (the cluster-manager plugin's Create cluster and
// Delete). An attachment rather than an import, so this plugin depends on
// none of them and a deployment without one shows nothing in its
// place; a cluster action reads its cluster with `useClusterPageTarget`.
const clustersPage = PageBlueprint.makeWithOverrides({
  name: 'clusters',
  disabled: true,
  inputs: {
    listActions: createExtensionInput([coreExtensionData.reactElement]),
    clusterActions: createExtensionInput([coreExtensionData.reactElement]),
  },
  factory(originalFactory, { inputs }) {
    const elementsOf = (input: typeof inputs.listActions) =>
      input.map(action => action.get(coreExtensionData.reactElement));
    return originalFactory({
      title: 'Clusters',
      icon: <StorageIcon />,
      // The clusters pages render their own bui PluginHeader (list + detail),
      // so suppress the app-shell header to avoid stacking two headers.
      noHeader: true,
      path: '/clusters',
      routeRef: clustersRouteRef,
      loader: async () => {
        const { Router } = await import('./components/clusters/Router');
        return (
          <Router
            listActions={elementsOf(inputs.listActions)}
            clusterActions={elementsOf(inputs.clusterActions)}
          />
        );
      },
    });
  },
});

const deploymentsPage = PageBlueprint.make({
  name: 'deployments',
  disabled: true,
  params: {
    title: 'Deployments',
    icon: <CloudUploadIcon />,
    // The deployments pages render their own bui PluginHeader (list + detail),
    // so suppress the app-shell header to avoid stacking two headers.
    noHeader: true,
    path: '/deployments',
    routeRef: deploymentsRouteRef,
    loader: async () => {
      const { Router } = await import('./components/deployments/Router');
      return <Router />;
    },
  },
});

// The Installations page takes columns other plugins contribute, by node id
// (`page:gs/installations`, input `columns`, through `InstallationColumnsBlueprint`
// of gs-react): the platform-capabilities plugin's capability columns. A
// deployment without the contributing plugin shows the table without them.
const installationsPage = PageBlueprint.makeWithOverrides({
  name: 'installations',
  disabled: true,
  inputs: {
    columns: createExtensionInput([installationColumnsDataRef]),
  },
  factory(originalFactory, { inputs }) {
    const columnHooks = inputs.columns.map(column =>
      column.get(installationColumnsDataRef),
    );
    return originalFactory({
      title: 'Installations',
      icon: <ApartmentIcon />,
      path: '/installations',
      routeRef: installationsRouteRef,
      loader: async () => {
        const { InstallationsPage } =
          await import('./components/catalog/InstallationsPage');
        return <InstallationsPage columnHooks={columnHooks} />;
      },
    });
  },
});

// APIs
const clusterAccessStatusApi = ApiBlueprint.make({
  name: 'cluster-access-status',
  params: defineParams =>
    defineParams({
      api: clusterAccessStatusApiRef,
      deps: { configApi: configApiRef },
      factory: ({ configApi }) => {
        const store = ClusterAccessStatusStore.create();
        // `gs.fixtures: true`: the fixture Kubernetes API serves the fixture
        // installations without a sign-in, so their access is healthy once
        // the config names them. Any other installation keeps its own access
        // state. Outside production builds only (docs/fixtures.md).
        if (
          process.env.NODE_ENV !== 'production' &&
          configApi.getOptionalBoolean('gs.fixtures')
        ) {
          const recordHealthy = () => {
            for (const { name } of getInstallationsConfigSnapshot() ?? []) {
              if (isFixtureInstallation(name)) {
                store.recordHealthy(name);
              }
            }
          };
          recordHealthy();
          subscribeInstallationsConfig(recordHealthy);
        }
        return store;
      },
    }),
});

const mutedInstallationsApi = ApiBlueprint.make({
  name: 'muted-installations',
  params: defineParams =>
    defineParams({
      api: mutedInstallationsApiRef,
      deps: {},
      factory: () => MutedInstallationsStore.create(),
    }),
});

const gsAuthProvidersApi = ApiBlueprint.make({
  name: 'auth-providers',
  params: defineParams =>
    defineParams({
      api: gsAuthProvidersApiRef,
      deps: {
        configApi: configApiRef,
        discoveryApi: discoveryApiRef,
        oauthRequestApi: oauthRequestApiRef,
        externalUrlConsentApi: externalUrlConsentApiRef,
        clusterAccessStatusApi: clusterAccessStatusApiRef,
      },
      factory: ({
        configApi,
        discoveryApi,
        oauthRequestApi,
        externalUrlConsentApi,
        clusterAccessStatusApi: clusterAccessStatus,
      }) =>
        GSAuthProviders.create({
          configApi,
          discoveryApi: discoveryApi as DiscoveryApiClient,
          oauthRequestApi,
          externalUrlConsentApi,
          clusterAccessStatusApi: clusterAccessStatus,
        }),
    }),
});

const gsAuthApi = ApiBlueprint.make({
  name: 'auth',
  params: defineParams =>
    defineParams({
      api: gsAuthApiRef,
      deps: {
        gsAuthProvidersApi: gsAuthProvidersApiRef,
      },
      factory: ({ gsAuthProvidersApi: authProviders }) => {
        return authProviders.getMainAuthApi();
      },
    }),
});

/**
 * The login page's fallback card: the main login provider pinned to another
 * Dex connector. Only instantiated when the card is rendered, i.e. when
 * `gs.signInFallbackProvider.connectorId` is configured.
 */
const gsFallbackSignInAuthApi = ApiBlueprint.make({
  name: 'auth-fallback-sign-in',
  params: defineParams =>
    defineParams({
      api: gsFallbackSignInAuthApiRef,
      deps: {
        gsAuthProvidersApi: gsAuthProvidersApiRef,
      },
      factory: ({ gsAuthProvidersApi: authProviders }) => {
        return authProviders.getFallbackSignInAuthApi();
      },
    }),
});

const containerRegistryApi = ApiBlueprint.make({
  name: 'container-registry',
  params: defineParams =>
    defineParams({
      api: containerRegistryApiRef,
      deps: {
        discoveryApi: discoveryApiRef,
        fetchApi: fetchApiRef,
      },
      factory: ({ discoveryApi, fetchApi }) =>
        new ContainerRegistryClient({ discoveryApi, fetchApi }),
    }),
});

const gitHubApi = ApiBlueprint.make({
  name: 'github',
  params: defineParams =>
    defineParams({
      api: gitHubApiRef,
      deps: {
        discoveryApi: discoveryApiRef,
        fetchApi: fetchApiRef,
      },
      factory: ({ discoveryApi, fetchApi }) =>
        new GitHubClient({ discoveryApi, fetchApi }),
    }),
});

const mimirApi = ApiBlueprint.make({
  name: 'mimir',
  params: defineParams =>
    defineParams({
      api: mimirApiRef,
      deps: {
        configApi: configApiRef,
        discoveryApi: discoveryApiRef,
        fetchApi: fetchApiRef,
      },
      factory: ({ configApi, discoveryApi, fetchApi }) => {
        // `gs.fixtures: true`: the fixture installations' gateway metrics
        // from the fixture data set. Outside production builds only
        // (docs/fixtures.md).
        if (
          process.env.NODE_ENV !== 'production' &&
          configApi.getOptionalBoolean('gs.fixtures')
        ) {
          return lazyApi(async () => {
            const { mimirFixtureApi } =
              await import('./apis/mimir/fixtures/MimirFixtureApi');
            return mimirFixtureApi();
          });
        }
        return new MimirClient({ discoveryApi, fetchApi });
      },
    }),
});

const managementClustersApi = ApiBlueprint.make({
  name: 'management-clusters',
  params: defineParams =>
    defineParams({
      api: managementClustersApiRef,
      deps: {
        configApi: configApiRef,
        discoveryApi: discoveryApiRef,
        fetchApi: fetchApiRef,
        authProvidersApi: gsAuthProvidersApiRef,
      },
      factory: ({ configApi, discoveryApi, fetchApi, authProvidersApi }) => {
        const client = new ManagementClustersClient({
          discoveryApi,
          fetchApi,
          authProvidersApi,
        });
        // `gs.fixtures: true`: the fixture installations' access from the
        // fixture data set. Outside production builds only
        // (docs/fixtures.md).
        if (
          process.env.NODE_ENV !== 'production' &&
          configApi.getOptionalBoolean('gs.fixtures')
        ) {
          return lazyApi(async () => {
            const { managementClustersFixtureApi } =
              await import('./apis/managementClusters/fixtures/ManagementClustersFixtureApi');
            return managementClustersFixtureApi(client);
          });
        }
        return client;
      },
    }),
});

// Entity cards for the catalog entity overview page
const appDeploymentEntityCard = EntityCardBlueprint.make({
  name: 'app-deployment',
  params: {
    type: 'info',
    filter: entity =>
      (entity.metadata.tags ?? []).includes('helmchart-deployable'),
    loader: async () => {
      const { EntityAppDeploymentCard } =
        await import('./components/catalog/EntityAppDeploymentCard');
      return <EntityAppDeploymentCard />;
    },
  },
});

const installationDetailsEntityCard = EntityCardBlueprint.make({
  name: 'installation-details',
  params: {
    type: 'content',
    filter: entity => isEntityInstallationResource(entity),
    loader: async () => {
      const { EntityInstallationDetailsCard } =
        await import('./components/catalog/EntityInstallationDetailsCard');
      return <EntityInstallationDetailsCard />;
    },
  },
});

const versionHistoryEntityCard = EntityCardBlueprint.make({
  name: 'version-history',
  params: {
    type: 'content',
    filter: entity => isEntityWithOciRepository(entity),
    loader: async () => {
      const { EntityVersionHistoryCard } =
        await import('./components/catalog/EntityVersionHistoryCard');
      return <EntityVersionHistoryCard />;
    },
  },
});

const helmChartVersionHistoryEntityCard = EntityCardBlueprint.make({
  name: 'helm-chart-version-history',
  params: {
    type: 'content',
    filter: entity => isEntityHelmChartTagged(entity),
    loader: async () => {
      const { EntityHelmChartVersionHistoryCard } =
        await import('./components/catalog/EntityHelmChartVersionHistoryCard');
      return <EntityHelmChartVersionHistoryCard />;
    },
  },
});

const appReadinessEntityCard = EntityCardBlueprint.make({
  name: 'app-readiness',
  params: {
    type: 'info',
    // Present wherever there is readiness data from either source — the
    // catalog importer's chart-metadata verdict as much as
    // AppReadinessProcessor's release verdict — rather than rendering an empty
    // shell where there is neither.
    filter: entity => isEntityReadinessAvailable(entity),
    loader: async () => {
      const { EntityAppReadinessCard } =
        await import('./components/catalog/EntityAppReadinessCard');
      return <EntityAppReadinessCard />;
    },
  },
});

const readmeEntityCard = EntityCardBlueprint.make({
  name: 'readme',
  params: {
    type: 'content',
    filter: entity => isEntityHelmChartTagged(entity),
    loader: async () => {
      const { EntityReadmeCard } =
        await import('./components/catalog/EntityReadmeCard');
      return <EntityReadmeCard />;
    },
  },
});

const soulEntityCard = EntityCardBlueprint.make({
  name: 'klaus-soul',
  params: {
    type: 'content',
    filter: entity => isEntityKlausPersonality(entity),
    loader: async () => {
      const { EntitySoulCard } =
        await import('./components/catalog/EntitySoulCard');
      return <EntitySoulCard />;
    },
  },
});

// Entity content tabs for the catalog entity page
const deploymentsEntityContent = EntityContentBlueprint.make({
  name: 'deployments',
  params: {
    path: '/deployments',
    title: 'Deployments',
    routeRef: entityDeploymentsRouteRef,
    filter: entity => isEntityHelmChartTagged(entity),
    loader: async () => {
      const { EntityDeploymentsContent } =
        await import('./components/deployments/EntityDeploymentsContent');
      return <EntityDeploymentsContent />;
    },
  },
});

const versionHistoryEntityContent = EntityContentBlueprint.make({
  name: 'version-history',
  params: {
    path: '/version-history',
    title: 'Version History',
    filter: entity => isEntityWithOciRepository(entity),
    loader: async () => {
      const { EntityVersionHistoryContent } =
        await import('./components/catalog/EntityVersionHistoryContent');
      return <EntityVersionHistoryContent />;
    },
  },
});

const helmChartVersionHistoryEntityContent = EntityContentBlueprint.make({
  name: 'helm-chart-version-history',
  params: {
    path: '/version-history',
    title: 'Version History',
    filter: entity => isEntityHelmChartTagged(entity),
    loader: async () => {
      const { EntityHelmChartVersionHistoryContent } =
        await import('./components/catalog/EntityHelmChartVersionHistoryContent');
      return <EntityHelmChartVersionHistoryContent />;
    },
  },
});

// Content layout for helm chart entities — wraps cards in EntityChartProvider
const helmChartContentLayout = EntityContentLayoutBlueprint.make({
  name: 'helm-chart',
  params: {
    filter: entity => isEntityHelmChartTagged(entity),
    loader: async () => {
      const { HelmChartContentLayout } =
        await import('./components/catalog/HelmChartContentLayout');
      return HelmChartContentLayout;
    },
  },
});

// Scaffolder form field extensions
const chartPickerFormField = FormFieldBlueprint.make({
  name: 'chart-picker',
  params: {
    field: () =>
      import('./components/scaffolder/ChartPicker').then(m =>
        createFormField({
          name: 'GSChartPicker',
          component: m.ChartPicker,
          schema: m.ChartPickerFieldSchema,
        }),
      ),
  },
});

const chartTagPickerFormField = FormFieldBlueprint.make({
  name: 'chart-tag-picker',
  params: {
    field: () =>
      import('./components/scaffolder/ChartTagPicker').then(m =>
        createFormField({
          name: 'GSChartTagPicker',
          component: m.ChartTagPicker,
          schema: m.ChartTagPickerFieldSchema,
        }),
      ),
  },
});

const clusterPickerFormField = FormFieldBlueprint.make({
  name: 'cluster-picker',
  params: {
    field: () =>
      import('./components/scaffolder/ClusterPicker').then(m =>
        createFormField({
          name: 'GSClusterPicker',
          component: m.ClusterPicker,
          schema: m.ClusterPickerFieldSchema,
          validation: m.clusterPickerValidation,
        }),
      ),
  },
});

const providerConfigPickerFormField = FormFieldBlueprint.make({
  name: 'provider-config-picker',
  params: {
    field: () =>
      import('./components/scaffolder/ProviderConfigPicker').then(m =>
        createFormField({
          name: 'GSProviderConfigPicker',
          component: m.ProviderConfigPicker,
          schema: m.ProviderConfigPickerFieldSchema,
        }),
      ),
  },
});

const oidcTokenFormField = FormFieldBlueprint.make({
  name: 'oidc-token',
  params: {
    field: () =>
      import('./components/scaffolder/OIDCToken').then(m =>
        createFormField({
          name: 'GSOIDCToken',
          component: m.OIDCToken,
          schema: m.OIDCTokenFieldSchema,
        }),
      ),
  },
});

const installationPickerFormField = FormFieldBlueprint.make({
  name: 'installation-picker',
  params: {
    field: () =>
      import('./components/scaffolder/InstallationPicker').then(m =>
        createFormField({
          name: 'GSInstallationPicker',
          component: m.InstallationPicker,
          schema: m.InstallationPickerFieldSchema,
          validation: m.installationPickerValidation,
        }),
      ),
  },
});

const releasePickerFormField = FormFieldBlueprint.make({
  name: 'release-picker',
  params: {
    field: () =>
      import('./components/scaffolder/ReleasePicker').then(m =>
        createFormField({
          name: 'GSReleasePicker',
          component: m.ReleasePicker,
          schema: m.ReleasePickerFieldSchema,
        }),
      ),
  },
});

const organizationPickerFormField = FormFieldBlueprint.make({
  name: 'organization-picker',
  params: {
    field: () =>
      import('./components/scaffolder/OrganizationPicker').then(m =>
        createFormField({
          name: 'GSOrganizationPicker',
          component: m.OrganizationPicker,
          schema: m.OrganizationPickerFieldSchema,
        }),
      ),
  },
});

const secretStorePickerFormField = FormFieldBlueprint.make({
  name: 'secret-store-picker',
  params: {
    field: () =>
      import('./components/scaffolder/SecretStorePicker').then(m =>
        createFormField({
          name: 'GSSecretStorePicker',
          component: m.SecretStorePicker,
          schema: m.SecretStorePickerFieldSchema,
        }),
      ),
  },
});

const templateStringInputFormField = FormFieldBlueprint.make({
  name: 'template-string-input',
  params: {
    field: () =>
      import('./components/scaffolder/TemplateStringInput').then(m =>
        createFormField({
          name: 'GSTemplateStringInput',
          component: m.TemplateStringInput,
          schema: m.TemplateStringInputFieldSchema,
        }),
      ),
  },
});

const entityPickerFormField = FormFieldBlueprint.make({
  name: 'entity-picker',
  params: {
    field: () =>
      import('./components/scaffolder/EntityPicker').then(m =>
        createFormField({
          name: 'GSEntityPicker',
          component: m.EntityPicker,
          schema: m.EntityPickerFieldSchema,
        }),
      ),
  },
});

const deploymentPickerFormField = FormFieldBlueprint.make({
  name: 'deployment-picker',
  params: {
    field: () =>
      import('./components/scaffolder/DeploymentPicker').then(m =>
        createFormField({
          name: 'GSDeploymentPicker',
          component: m.DeploymentPicker,
          schema: m.DeploymentPickerFieldSchema,
        }),
      ),
  },
});

const multiSourceDeploymentPickerFormField = FormFieldBlueprint.make({
  name: 'multi-source-deployment-picker',
  params: {
    field: () =>
      import('./components/scaffolder/MultiSourceDeploymentPicker').then(m =>
        createFormField({
          name: 'GSMultiSourceDeploymentPicker',
          component: m.MultiSourceDeploymentPicker,
          schema: m.MultiSourceDeploymentPickerFieldSchema,
          validation: m.multiSourceDeploymentPickerValidation,
        }),
      ),
  },
});

const yamlValuesEditorFormField = FormFieldBlueprint.make({
  name: 'yaml-values-editor',
  params: {
    field: () =>
      import('./components/scaffolder/YamlValuesEditor').then(m =>
        createFormField({
          name: 'GSYamlValuesEditor',
          component: m.YamlValuesEditor,
          schema: m.YamlValuesEditorFieldSchema,
          validation: m.yamlValuesEditorValidation,
        }),
      ),
  },
});

const secretYamlValuesEditorFormField = FormFieldBlueprint.make({
  name: 'secret-yaml-values-editor',
  params: {
    field: () =>
      import('./components/scaffolder/SecretYamlValuesEditor').then(m =>
        createFormField({
          name: 'GSSecretYamlValuesEditor',
          component: m.SecretYamlValuesEditor,
          schema: m.SecretYamlValuesEditorFieldSchema,
          validation: m.secretYamlValuesEditorValidation,
        }),
      ),
  },
});

const valueSourcesEditorFormField = FormFieldBlueprint.make({
  name: 'value-sources-editor',
  params: {
    field: () =>
      import('./components/scaffolder/ValueSourcesEditor').then(m =>
        createFormField({
          name: 'GSValueSourcesEditor',
          component: m.ValueSourcesEditor,
          schema: m.ValueSourcesEditorFieldSchema,
          validation: m.valueSourcesEditorValidation,
        }),
      ),
  },
});

const yamlValuesValidationFormField = FormFieldBlueprint.make({
  name: 'yaml-values-validation',
  params: {
    field: () =>
      import('./components/scaffolder/YamlValuesValidation').then(m =>
        createFormField({
          name: 'GSYamlValuesValidation',
          component: m.YamlValuesValidation,
          schema: m.YamlValuesValidationFieldSchema,
        }),
      ),
  },
});

export const gsPlugin = createFrontendPlugin({
  pluginId: 'gs',
  extensions: [
    clustersPage,
    deploymentsPage,
    installationsPage,
    clusterAccessStatusApi,
    mutedInstallationsApi,
    gsAuthProvidersApi,
    gsAuthApi,
    gsFallbackSignInAuthApi,
    containerRegistryApi,
    gitHubApi,
    mimirApi,
    managementClustersApi,
    // Entity cards
    appDeploymentEntityCard,
    appReadinessEntityCard,
    installationDetailsEntityCard,
    readmeEntityCard,
    soulEntityCard,
    versionHistoryEntityCard,
    helmChartVersionHistoryEntityCard,
    // Entity content tabs
    deploymentsEntityContent,
    versionHistoryEntityContent,
    helmChartVersionHistoryEntityContent,
    // Entity content layout
    helmChartContentLayout,
    // Scaffolder form fields
    chartPickerFormField,
    chartTagPickerFormField,
    clusterPickerFormField,
    providerConfigPickerFormField,
    oidcTokenFormField,
    installationPickerFormField,
    releasePickerFormField,
    organizationPickerFormField,
    secretStorePickerFormField,
    templateStringInputFormField,
    entityPickerFormField,
    deploymentPickerFormField,
    multiSourceDeploymentPickerFormField,
    yamlValuesEditorFormField,
    secretYamlValuesEditorFormField,
    yamlValuesValidationFormField,
    valueSourcesEditorFormField,
  ] as ExtensionDefinition[],
  routes: {
    root: rootRouteRef,
    clustersPage: clustersRouteRef,
    deploymentsPage: deploymentsRouteRef,
    // Exposed so other plugins can deep-link to one deployment — the
    // agent-platform detail page links a kagent Agent to the HelmRelease that
    // deployed it, where the Flux status and GitOps source already live.
    deploymentDetails: deploymentDetailsRouteRef,
    // Exposed so the agent-platform tabs can send someone to where a platform
    // capability is enabled on an installation that lacks it.
    installationsPage: installationsRouteRef,
    entityContent: entityDeploymentsRouteRef,
  },
  externalRoutes: {
    fluxOverview: fluxOverviewExternalRouteRef,
    fluxResources: fluxResourcesExternalRouteRef,
    appDeploymentTemplate: appDeploymentTemplateRouteRef,
  },
});
