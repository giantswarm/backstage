import type { CreateAppOptions } from '@backstage/frontend-defaults';
import { FrontendFeature } from '@backstage/frontend-plugin-api';

// App-level and nav modules:
import { appOverrides } from './modules/app';
import { navModule } from './modules/nav';
import {
  agentPlatformLegacyPages,
  agentShellModule,
} from './modules/agentShell';
import { customizeRouteRef, homeRouteRef } from './modules/agentShell/routes';

// GS plugins:
import gsPlugin from '@giantswarm/backstage-plugin-gs';
import fluxPlugin from '@giantswarm/backstage-plugin-flux';
import { fluxPluginOverrides } from './modules/flux';
import aiChatPlugin from '@giantswarm/backstage-plugin-ai-chat';
import { aiChatPluginOverrides } from './modules/ai-chat';
import musterPlugin from '@giantswarm/backstage-plugin-muster';
import { musterPluginOverrides } from './modules/muster';
import { plansPluginOverrides } from './modules/plans';
import { roadmapPluginOverrides } from './modules/roadmap';
import { repositoriesPluginOverrides } from './modules/repositories';
import { platformCapabilitiesPluginOverrides } from './modules/platform-capabilities';
import agentPlatformPlugin from '@giantswarm/backstage-plugin-agent-platform';
import plansPlugin from '@giantswarm/backstage-plugin-plans';
import roadmapPlugin from '@giantswarm/backstage-plugin-roadmap';
import repositoriesPlugin from '@giantswarm/backstage-plugin-repositories';
import platformCapabilitiesPlugin from '@giantswarm/backstage-plugin-platform-capabilities';
import botPrsPlugin from '@giantswarm/backstage-plugin-bot-prs';
import clusterManagerPlugin from '@giantswarm/backstage-plugin-cluster-manager';
import reviewQueuePlugin from '@giantswarm/backstage-plugin-review-queue';

// Upstream NFS plugins:
import catalogPlugin from '@backstage/plugin-catalog/alpha';
import { catalogPluginOverrides } from './modules/catalog';
import catalogGraphPlugin from '@backstage/plugin-catalog-graph/alpha';
import homePlugin from '@backstage/plugin-home/alpha';
import { homePluginOverrides } from './modules/home';
import orgPlugin from '@backstage/plugin-org/alpha';
import scaffolderPlugin from '@backstage/plugin-scaffolder/alpha';
import { scaffolderPluginOverrides } from './modules/scaffolder';
import searchPlugin from '@backstage/plugin-search/alpha';
import techdocsPlugin from '@backstage/plugin-techdocs/alpha';
import userSettingsPlugin from '@backstage/plugin-user-settings/alpha';
import { userSettingsPluginOverrides } from './modules/userSettings';
import kubernetesPlugin from '@backstage/plugin-kubernetes/alpha';
import { kubernetesPluginOverrides } from './modules/kubernetes';
import apiDocsPlugin from '@backstage/plugin-api-docs/alpha';
import { apiDocsPluginOverrides } from './modules/api-docs';
import githubActionsPlugin from '@backstage-community/plugin-github-actions/alpha';
import { githubActionsPluginOverrides } from './modules/github-actions';
import pagerDutyPlugin from '@pagerduty/backstage-plugin/alpha';
import signalsPlugin from '@backstage/plugin-signals/alpha';

// Legacy plugins (compat-converted for NFS route ref discovery):
import {
  circleCINfsPlugin,
  githubPullRequestsNfsPlugin,
} from './legacyPlugins';

/**
 * Every feature the app installs (`App.tsx`), besides `@backstage/plugin-app`
 * itself, which `createApp` adds. Its own module so that
 * `appExtensions.test.ts` can build the same app without importing `App.tsx`,
 * whose top level creates the app.
 */
export const appFeatures: FrontendFeature[] = [
  // App-level overrides (core APIs, icons, sign-in page, feature flags):
  appOverrides,
  // Nav sidebar layout:
  navModule,
  agentShellModule,

  // GS plugins:
  gsPlugin,
  fluxPlugin,
  fluxPluginOverrides,
  aiChatPlugin,
  aiChatPluginOverrides,
  // The Customize page's tabs come from both plugins: agent-platform
  // attaches Agents, Skills and Models, muster Connectors and Workflows
  // (`attachTo: page:app/agent-shell-customize`). The page orders them
  // itself (`CUSTOMIZE_TAB_IDS`), so the order here does not matter for
  // them. Both plugins' pages are mounted only where the agent shell is
  // available (`AGENT_SHELL_ON`): the classic portal has none of them. The
  // old `/agent-platform/**` addresses redirect through the app's mapping
  // (`agentPlatformLegacyPages`).
  agentPlatformPlugin,
  agentPlatformLegacyPages,
  // Create cluster and Delete on the gs plugin's Clusters pages
  // (`attachTo: page:gs/clusters`), through cluster-manager over muster.
  clusterManagerPlugin,
  musterPlugin,
  musterPluginOverrides,
  plansPluginOverrides,
  roadmapPluginOverrides,
  repositoriesPluginOverrides,
  platformCapabilitiesPluginOverrides,
  plansPlugin,
  roadmapPlugin,
  repositoriesPlugin,
  platformCapabilitiesPlugin,
  botPrsPlugin,
  reviewQueuePlugin,

  // Upstream NFS plugins:
  catalogPlugin,
  catalogPluginOverrides,
  catalogGraphPlugin,
  homePlugin,
  homePluginOverrides,
  orgPlugin,
  scaffolderPlugin,
  scaffolderPluginOverrides,
  searchPlugin,
  techdocsPlugin,
  userSettingsPlugin,
  userSettingsPluginOverrides,
  kubernetesPlugin,
  kubernetesPluginOverrides,
  apiDocsPlugin,
  apiDocsPluginOverrides,
  githubActionsPlugin,
  githubActionsPluginOverrides,
  pagerDutyPlugin,
  signalsPlugin,

  // Legacy plugins (compat-converted for NFS route ref discovery):
  circleCINfsPlugin,
  githubPullRequestsNfsPlugin,
];

/** The app's route bindings (`App.tsx`), shared with `appExtensions.test.ts`. */
export const bindAppRoutes: NonNullable<CreateAppOptions['bindRoutes']> = ({
  bind,
}) => {
  // The shell's Customize page and home belong to the app, which no plugin
  // can name as a default target. Both plugins link to pages under
  // Customize through their `customize` external route; agent-platform's
  // "New session" links reach the home through `newSession`. A connector's
  // Usage tab opens agent-platform's Usage → Connectors, which muster does
  // not depend on, through `usageConnectors`.
  bind(musterPlugin.externalRoutes, {
    customize: customizeRouteRef,
    usageConnectors: agentPlatformPlugin.routes.usageConnectors,
  });
  bind(agentPlatformPlugin.externalRoutes, {
    customize: customizeRouteRef,
    newSession: homeRouteRef,
  });
};
