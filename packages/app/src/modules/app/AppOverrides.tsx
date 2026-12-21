/**
 * NFS app-level module that provides core API overrides, custom icons,
 * and sign-in page.
 *
 * In Backstage 1.48+, only modules with pluginId: 'app' can override
 * core APIs and provide app-level extensions like SignInPage and icons.
 */
import {
  createFrontendModule,
  analyticsApiRef,
  ApiBlueprint,
  AppRootElementBlueprint,
  PageLayout,
} from '@backstage/frontend-plugin-api';
import {
  IconBundleBlueprint,
  SignInPageBlueprint,
  SwappableComponentBlueprint,
  ThemeBlueprint,
} from '@backstage/plugin-app-react';
import DarkIcon from '@material-ui/icons/Brightness2';
import LightIcon from '@material-ui/icons/WbSunny';
import {
  configApiRef,
  discoveryApiRef,
  errorApiRef,
  fetchApiRef,
  githubAuthApiRef,
  identityApiRef,
  oauthRequestApiRef,
  storageApiRef,
} from '@backstage/core-plugin-api';
import {
  ScmAuth,
  ScmIntegrationsApi,
  scmIntegrationsApiRef,
} from '@backstage/integration-react';
import { GithubAuth } from '@backstage/core-app-api';
import {
  GSDiscoveryApiClient,
  SignedInConfigLoader,
} from '@giantswarm/backstage-plugin-gs';
import {
  gsAuthProvidersApiRef,
  useCredentialPages,
} from '@giantswarm/backstage-plugin-gs-react';
import { signalApiRef } from '@backstage/plugin-signals-react';
import { errorReporterApiRef } from '@giantswarm/backstage-plugin-error-reporter-react';
import {
  ExternalUrlConsentDialogHost,
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
} from '@giantswarm/backstage-plugin-ui-react';
import { grafanaPlugin } from '@backstage-community/plugin-grafana';
import { SentryErrorReporter } from '../../apis/errorReporter';
import { TelemetryDeckAnalyticsApi } from '../../apis/analytics';
import {
  AWSIcon,
  AzureIcon,
  GiantSwarmIcon,
  GrafanaIcon,
} from '../../assets/icons/CustomIcons';
import { BrandingFavicon } from '../branding';
import { LoginRequestDialog } from './LoginRequestDialog';
import { AgentationToolbar } from './AgentationToolbar';
import { DarkThemeProvider, LightThemeProvider } from './customThemes';
import { GSPageLayout } from './GSPageLayout';
import { ScopedStorageApi } from './scopedStorageApi';
import { getOptionalMainAuthApi } from '../auth/getOptionalMainAuthApi';
import { createBackstageFetchApi } from './backstageFetch';

// The Grafana plugin is a legacy plugin whose API factory is not
// auto-registered in the NFS. Extract it and provide via ApiBlueprint.
const [grafanaApiFactory] = grafanaPlugin.getApis();

/** The consent dialog, told the installations' credential pages. */
function CredentialAwareConsentDialogHost() {
  const credentialPages = useCredentialPages();
  return <ExternalUrlConsentDialogHost credentialPages={credentialPages} />;
}

export const appOverrides = createFrontendModule({
  pluginId: 'app',
  extensions: [
    ApiBlueprint.make({
      name: 'error-reporter',
      params: defineParams =>
        defineParams({
          api: errorReporterApiRef,
          deps: { configApi: configApiRef },
          factory: ({ configApi }) => SentryErrorReporter.fromConfig(configApi),
        }),
    }),
    ApiBlueprint.make({
      name: 'analytics',
      params: defineParams =>
        defineParams({
          api: analyticsApiRef,
          deps: {
            configApi: configApiRef,
            identityApi: identityApiRef,
            errorReporterApi: errorReporterApiRef,
          },
          factory: ({ configApi, identityApi, errorReporterApi }) =>
            TelemetryDeckAnalyticsApi.fromConfig({
              configApi,
              identityApi,
              errorReporterApi,
            }),
        }),
    }),
    ApiBlueprint.make({
      name: 'discovery',
      params: defineParams =>
        defineParams({
          api: discoveryApiRef,
          deps: { configApi: configApiRef },
          factory: ({ configApi }) =>
            GSDiscoveryApiClient.fromConfig(configApi),
        }),
    }),
    ApiBlueprint.make({
      name: 'fetch',
      params: defineParams =>
        defineParams({
          api: fetchApiRef,
          deps: {
            configApi: configApiRef,
            identityApi: identityApiRef,
            discoveryApi: discoveryApiRef,
            gsAuthProvidersApi: gsAuthProvidersApiRef,
          },
          factory: ({
            configApi,
            identityApi,
            discoveryApi,
            gsAuthProvidersApi,
          }) =>
            createBackstageFetchApi({
              configApi,
              discoveryApi,
              identityApi,
              mainAuthApi: getOptionalMainAuthApi(
                gsAuthProvidersApi,
                'portal-fetch',
              ),
            }),
        }),
    }),
    /**
     * StorageApi scoped by bucket: the agent platform's own bucket (pinned
     * sessions, favorite agents, dismissed hints) is kept per user in the
     * backend database via `@backstage/plugin-user-settings-backend`, so it
     * roams across browsers and devices; every other bucket (the classic
     * portal's starred entities, home visits, …) stays in WebStorage
     * (localStorage) exactly as the upstream default. With the signals API, a
     * change written in one tab reaches the person's other tabs. See
     * `ScopedStorageApi`.
     */
    ApiBlueprint.make({
      name: 'storage',
      params: defineParams =>
        defineParams({
          api: storageApiRef,
          deps: {
            discoveryApi: discoveryApiRef,
            errorApi: errorApiRef,
            fetchApi: fetchApiRef,
            identityApi: identityApiRef,
            signalApi: signalApiRef,
          },
          factory: ({
            discoveryApi,
            errorApi,
            fetchApi,
            identityApi,
            signalApi,
          }) =>
            ScopedStorageApi.create({
              discoveryApi,
              errorApi,
              fetchApi,
              identityApi,
              signalApi,
            }),
        }),
    }),
    ApiBlueprint.make({
      name: 'scm-integrations',
      params: defineParams =>
        defineParams({
          api: scmIntegrationsApiRef,
          deps: { configApi: configApiRef },
          factory: ({ configApi }) => ScmIntegrationsApi.fromConfig(configApi),
        }),
    }),
    ApiBlueprint.make({
      name: 'scm-auth',
      params: defineParams => defineParams(ScmAuth.createDefaultApiFactory()),
    }),
    /**
     * Custom GitHub API configuration to include all scopes needed by plugins.
     * ['read:user'] is used by default.
     * ['read:user', 'repo'] is required by @roadiehq/backstage-plugin-github-pull-requests.
     * ['read:user', 'repo', 'read:org'] is required by @backstage-community/plugin-github-actions.
     *
     * With `gs.github` configured the API runs on the person's own GitHub
     * grant in muster (no GitHub App or GitHub login in the portal): tokens
     * come from the auth backend's github-token route through muster's token
     * broker, a missing grant bounces once through muster's connect, and
     * signing out revokes the grant in muster. Without it the upstream
     * provider (`auth.providers.github`) is used. A portal with neither
     * does not offer the GitHub Actions and Pull Requests tabs
     * (`hasGithubLogin`). `scm-auth` above consumes whichever it is.
     */
    ApiBlueprint.make({
      name: 'github-auth',
      params: defineParams =>
        defineParams({
          api: githubAuthApiRef,
          deps: {
            configApi: configApiRef,
            discoveryApi: discoveryApiRef,
            oauthRequestApi: oauthRequestApiRef,
            gsAuthProvidersApi: gsAuthProvidersApiRef,
          },
          factory: ({
            configApi,
            discoveryApi,
            oauthRequestApi,
            gsAuthProvidersApi,
          }) =>
            gsAuthProvidersApi.getGithubAuthApi() ??
            GithubAuth.create({
              configApi,
              discoveryApi,
              oauthRequestApi,
              defaultScopes: ['read:user', 'repo', 'read:org'],
            }),
        }),
    }),
    IconBundleBlueprint.make({
      name: 'gs-icons',
      params: {
        icons: {
          giantswarm: <GiantSwarmIcon />,
          grafana: <GrafanaIcon />,
          aws: <AWSIcon />,
          azure: <AzureIcon />,
        },
      },
    }),
    /**
     * The one dialog through which the portal opens an address a server
     * provided: a sign-in, a connect, an MCP URL elicitation.
     */
    ApiBlueprint.make({
      name: 'external-url-consent',
      params: defineParams =>
        defineParams({
          api: externalUrlConsentApiRef,
          deps: {},
          factory: () => new ExternalUrlConsentManager(),
        }),
    }),
    AppRootElementBlueprint.make({
      name: 'external-url-consent-dialog',
      params: {
        element: <CredentialAwareConsentDialogHost />,
      },
    }),
    /**
     * Replaces upstream's `app-root-element:app/oauth-request-dialog`: the
     * same Login Required dialog, which also lets the person continue a
     * sign-in in this tab when the browser blocks its popup.
     */
    AppRootElementBlueprint.make({
      name: 'oauth-request-dialog',
      params: {
        element: <LoginRequestDialog />,
      },
    }),
    AppRootElementBlueprint.make({
      name: 'agentation-toolbar',
      params: {
        element: <AgentationToolbar />,
      },
    }),
    AppRootElementBlueprint.make({
      name: 'branding-favicon',
      params: {
        element: <BrandingFavicon />,
      },
    }),
    /**
     * Loads the signed-in config (`GET /api/gs/config`: the installations
     * map, admin groups, link templates, the muster and MCP server lists, ...)
     * once, after sign-in, and publishes it to the module-level source the
     * boot-time APIs and the UI read. None of it is in the unauthenticated
     * frontend config, which carries only what the sign-in page needs.
     */
    AppRootElementBlueprint.make({
      name: 'signed-in-config-loader',
      params: {
        element: <SignedInConfigLoader />,
      },
    }),
    /**
     * Override the NFS `PageLayout` swappable component so every page header —
     * and, crucially, the sub-page tabs rendered by `PageBlueprint` (flux
     * list/tree, muster, …) — uses the bui `PluginHeader` with absolute tab
     * links and active-state highlighting, instead of the upstream stub whose
     * relative `<a href>` tabs break navigation.
     */
    SwappableComponentBlueprint.make({
      name: 'page-layout',
      params: define =>
        define({
          component: PageLayout,
          loader: () => GSPageLayout,
        }),
    }),
    /**
     * Override the built-in `theme:app/light` and `theme:app/dark` extensions
     * so palette overrides under `app.branding.theme` in app-config take effect.
     * The `id`/`title`/`variant` match upstream defaults so the theme switcher
     * UI and persisted user selections continue to work unchanged.
     */
    ThemeBlueprint.make({
      name: 'light',
      params: {
        theme: {
          id: 'light',
          title: 'Light Theme',
          variant: 'light',
          icon: <LightIcon />,
          Provider: LightThemeProvider,
        },
      },
    }),
    ThemeBlueprint.make({
      name: 'dark',
      params: {
        theme: {
          id: 'dark',
          title: 'Dark Theme',
          variant: 'dark',
          icon: <DarkIcon />,
          Provider: DarkThemeProvider,
        },
      },
    }),
    ApiBlueprint.make({
      name: 'grafana-api',
      params: defineParams => defineParams(grafanaApiFactory),
    }),
    SignInPageBlueprint.make({
      params: {
        // Shell-styled where the deployment serves the Agent Platform,
        // upstream's classic page otherwise (see AppSignInPage).
        loader: async () => (await import('./AppSignInPage')).AppSignInPage,
      },
    }),
  ],
});
