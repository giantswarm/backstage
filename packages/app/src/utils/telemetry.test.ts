import { getTelemetryPageViewPayload } from './telemetry';

describe('getTelemetryPageViewPayload', () => {
  it('should return correct payload for home page', () => {
    const result = getTelemetryPageViewPayload('/');
    expect(result).toEqual({
      page: 'Home',
      path: '/',
    });
  });

  describe('catalog', () => {
    it('should return correct payload for catalog index page', () => {
      expect(getTelemetryPageViewPayload('/catalog')).toEqual({
        page: 'Catalog index',
        path: '/catalog',
      });
    });

    it('reports an entity page by its kind and its route, not its names', () => {
      expect(
        getTelemetryPageViewPayload('/catalog/acme/component/payments-api'),
      ).toEqual({
        page: 'Catalog entity',
        entityKind: 'component',
        tab: 'overview',
        path: '/catalog/:namespace/:kind/:name',
      });
    });

    it('reports an entity page’s tab', () => {
      expect(
        getTelemetryPageViewPayload(
          '/catalog/acme/component/payments-api/pull-requests',
        ),
      ).toEqual({
        page: 'Catalog entity',
        entityKind: 'component',
        tab: 'pull-requests',
        path: '/catalog/:namespace/:kind/:name/pull-requests',
      });
    });

    it('reports the pages below a tab as that tab', () => {
      expect(
        getTelemetryPageViewPayload(
          '/catalog/acme/component/payments-api/docs/runbooks/outage',
        ),
      ).toEqual({
        page: 'Catalog entity',
        entityKind: 'component',
        tab: 'docs',
        path: '/catalog/:namespace/:kind/:name/docs/*',
      });
    });

    it('reports an unknown kind and tab without their text', () => {
      expect(
        getTelemetryPageViewPayload('/catalog/acme/acme-kind/x/acme-tab'),
      ).toEqual({
        page: 'Catalog entity',
        entityKind: 'other',
        tab: 'other',
        path: '/catalog/:namespace/:kind/:name/*',
      });
    });

    it('should return correct payload for catalog graph page', () => {
      expect(getTelemetryPageViewPayload('/catalog-graph')).toEqual({
        page: 'Catalog graph',
        path: '/catalog-graph',
      });
    });

    it('should return correct payload for docs index page', () => {
      expect(getTelemetryPageViewPayload('/docs')).toEqual({
        page: 'Docs index',
        path: '/docs',
      });
    });

    it('reports an entity’s docs by its kind and its route', () => {
      expect(
        getTelemetryPageViewPayload('/docs/acme/component/payments-api'),
      ).toEqual({
        page: 'Docs entity',
        entityKind: 'component',
        path: '/docs/:namespace/:kind/:name',
      });
      expect(
        getTelemetryPageViewPayload(
          '/docs/acme/component/payments-api/runbooks/outage',
        ),
      ).toEqual({
        page: 'Docs entity',
        entityKind: 'component',
        path: '/docs/:namespace/:kind/:name/*',
      });
    });
  });

  describe('scaffolder', () => {
    it('should return correct payload for software templates index page', () => {
      expect(getTelemetryPageViewPayload('/create')).toEqual({
        page: 'Software Templates index',
        path: '/create',
      });
    });

    it('reports a template’s form by its route, not its names', () => {
      expect(
        getTelemetryPageViewPayload('/create/templates/acme/acme-cluster'),
      ).toEqual({
        page: 'Software Template',
        path: '/create/templates/:namespace/:templateName',
      });
    });

    it.each([
      [
        '/create/tasks/0c4b2f5e-9a3d-4f1e-8b7a-2d6c1e0f9a3b',
        '/create/tasks/:taskId',
      ],
      ['/create/tasks', '/create/tasks'],
      ['/create/acme/template/acme-cluster', '/create/*'],
    ])('reports %s as %s', (pathname, route) => {
      expect(getTelemetryPageViewPayload(pathname)).toEqual({
        page: 'Software Template',
        path: route,
      });
    });
  });

  it.each([
    ['/settings', '/settings'],
    ['/settings/feature-flags', '/settings/feature-flags'],
    ['/settings/acme', '/settings/*'],
  ])('reports the settings page %s as %s', (pathname, route) => {
    expect(getTelemetryPageViewPayload(pathname)).toEqual({
      page: 'Settings',
      path: route,
    });
  });

  describe('Customize', () => {
    it('should return correct payload for the customize page', () => {
      expect(getTelemetryPageViewPayload('/customize')).toEqual({
        page: 'Customize',
        path: '/customize',
      });
    });

    it.each([
      'agents',
      'skills',
      'connectors',
      'models',
      'netpolicies',
      'credentials',
      'workflows',
      'workspaces',
    ])('reports the %s Customize tab as its view', tab => {
      expect(getTelemetryPageViewPayload(`/customize/${tab}`)).toEqual({
        page: 'Customize',
        view: tab,
        path: `/customize/${tab}`,
      });
    });

    it.each(['infrastructure', 'families', 'internal'])(
      'reports the retired %s sub-tab without a subview, as it redirects',
      sub => {
        expect(
          getTelemetryPageViewPayload(`/customize/connectors/${sub}`),
        ).toEqual({
          page: 'Customize',
          view: 'connectors',
          path: '/customize/connectors/*',
        });
      },
    );

    it('reports an unknown Customize tab without a view or its text', () => {
      expect(getTelemetryPageViewPayload('/customize/acme')).toEqual({
        page: 'Customize',
        path: '/customize/*',
      });
    });
  });

  describe('classic portal pages', () => {
    it('should return correct payload for installations index page', () => {
      expect(getTelemetryPageViewPayload('/installations')).toEqual({
        page: 'Installations index',
        path: '/installations',
      });
    });

    it('should return correct payload for clusters index page', () => {
      expect(getTelemetryPageViewPayload('/clusters')).toEqual({
        page: 'Clusters index',
        path: '/clusters',
      });
    });

    it('reports a cluster page by its route, not its names', () => {
      expect(
        getTelemetryPageViewPayload('/clusters/acme-prod/org-acme/payments01'),
      ).toEqual({
        page: 'Cluster details',
        tab: 'overview',
        path: '/clusters/:installationName/:namespace/:name',
      });
    });

    it('reports a cluster page’s tab', () => {
      expect(
        getTelemetryPageViewPayload(
          '/clusters/acme-prod/org-acme/payments01/ssh-access',
        ),
      ).toEqual({
        page: 'Cluster details',
        tab: 'ssh-access',
        path: '/clusters/:installationName/:namespace/:name/ssh-access',
      });
    });

    it('reports a deployment page by its kind and its route, not its names', () => {
      expect(
        getTelemetryPageViewPayload(
          '/deployments/acme-prod/helmrelease/org-acme/payments-api',
        ),
      ).toEqual({
        page: 'Deployment details',
        deploymentKind: 'helmrelease',
        tab: 'overview',
        path: '/deployments/:installationName/:kind/:namespace/:name',
      });
    });

    it('reports a deployment page’s tab, and an unknown one without its text', () => {
      expect(
        getTelemetryPageViewPayload(
          '/deployments/acme-prod/app/org-acme/payments-api/routes',
        ),
      ).toEqual({
        page: 'Deployment details',
        deploymentKind: 'app',
        tab: 'routes',
        path: '/deployments/:installationName/:kind/:namespace/:name/routes',
      });
      expect(
        getTelemetryPageViewPayload(
          '/deployments/acme-prod/app/org-acme/payments-api/acme-tab',
        ),
      ).toEqual({
        page: 'Deployment details',
        deploymentKind: 'app',
        tab: 'other',
        path: '/deployments/:installationName/:kind/:namespace/:name/*',
      });
    });

    it.each<[string, Record<string, string>]>([
      ['/flux', { page: 'Flux index', path: '/flux' }],
      ['/flux/tree', { page: 'Flux', view: 'tree', path: '/flux/tree' }],
      ['/flux/list', { page: 'Flux', view: 'list', path: '/flux/list' }],
      ['/flux/acme', { page: 'Flux', view: 'other', path: '/flux/*' }],
      ['/ai-chat', { page: 'AI Chat', path: '/ai-chat' }],
      [
        '/ai-chat/history',
        { page: 'AI Chat', view: 'history', path: '/ai-chat/history' },
      ],
      ['/ai-chat/acme', { page: 'AI Chat', view: 'other', path: '/ai-chat/*' }],
    ])('reports %s', (pathname, payload) => {
      expect(getTelemetryPageViewPayload(pathname)).toEqual(payload);
    });
  });

  // Each page of the Agent Platform keeps the page and view names it carried
  // at its old `/agent-platform/…` address, so the numbers stay continuous
  // across the move (giantswarm/giantswarm#38510); `path` is its route.
  it.each<[string, Record<string, string>, string]>([
    ['/sessions', { page: 'Sessions index' }, '/sessions'],
    ['/find', { page: 'Search' }, '/find'],
    [
      '/sessions/acme-prod/0c4b2f5e-9a3d-4f1e-8b7a-2d6c1e0f9a3b',
      { page: 'Session detail' },
      '/sessions/:installation/:sessionId',
    ],
    ['/usage', { page: 'Usage', view: 'overview' }, '/usage'],
    ['/usage/cost', { page: 'Usage', view: 'cost' }, '/usage/cost'],
    [
      '/usage/your-sessions',
      { page: 'Usage', view: 'conversations' },
      '/usage/your-sessions',
    ],
    // The view's path before it took its label, never released: no view.
    ['/usage/conversations', { page: 'Usage', view: 'redirect' }, '/usage/*'],
    [
      '/usage/connectors',
      { page: 'Usage', view: 'connectors' },
      '/usage/connectors',
    ],
    ['/usage/whatever', { page: 'Usage', view: 'redirect' }, '/usage/*'],
    ['/profile', { page: 'Profile' }, '/profile'],
    ['/profile/', { page: 'Profile' }, '/profile'],
    ['/profile/whatever', { page: 'Profile' }, '/profile/*'],
    ['/organizations', { page: 'Organizations' }, '/organizations'],
    [
      '/organizations/acme-prod/payments',
      { page: 'Organization detail' },
      '/organizations/:installation/:name',
    ],
    // The former Connectors tab redirects to the Connectors list.
    [
      '/organizations/acme-prod/payments/connectors',
      { page: 'Organization detail', view: 'redirect' },
      '/organizations/:installation/:name/*',
    ],
    // The former Egress tab lands on Members, as an unknown tab does.
    [
      '/organizations/acme-prod/payments/egress',
      { page: 'Organization detail', view: 'redirect' },
      '/organizations/:installation/:name/*',
    ],
    // The former Models tab redirects to Members.
    [
      '/organizations/acme-prod/payments/models',
      { page: 'Organization detail', view: 'redirect' },
      '/organizations/:installation/:name/*',
    ],
    [
      '/organizations/acme-prod/payments/whatever',
      { page: 'Organization detail', view: 'redirect' },
      '/organizations/:installation/:name/*',
    ],
    [
      '/organizations/acme-prod',
      { page: 'Organizations redirect' },
      '/organizations/*',
    ],
    ['/sessions/', { page: 'Sessions index' }, '/sessions'],
    ['/usage/', { page: 'Usage', view: 'overview' }, '/usage'],
    [
      '/customize/agents/new',
      { page: 'Agents', view: 'agents/new' },
      '/customize/agents/new',
    ],
    [
      '/customize/agents/new/skills',
      { page: 'Agents', view: 'agents/new/skills' },
      '/customize/agents/new/skills',
    ],
    [
      '/customize/agents/new/review',
      { page: 'Agents', view: 'agents/new/review' },
      '/customize/agents/new/review',
    ],
    [
      '/customize/agents/acme-prod/team-payments/invoice-helper',
      { page: 'Agent detail' },
      '/customize/agents/:installation/:namespace/:name',
    ],
    [
      '/customize/agents/acme-prod/team-payments/invoice-helper/tools',
      { page: 'Agent detail', view: 'tools' },
      '/customize/agents/:installation/:namespace/:name/tools',
    ],
    [
      '/customize/agents/acme-prod/team-payments/invoice-helper/sessions',
      { page: 'Agent detail', view: 'sessions' },
      '/customize/agents/:installation/:namespace/:name/sessions',
    ],
    [
      '/customize/agents/acme-prod/team-payments/invoice-helper/usage',
      { page: 'Agent detail', view: 'usage' },
      '/customize/agents/:installation/:namespace/:name/usage',
    ],
    [
      '/customize/agents/acme-prod/team-payments/invoice-helper/skills',
      { page: 'Agent detail', view: 'redirect' },
      '/customize/agents/:installation/:namespace/:name/*',
    ],
    [
      '/customize/agents/acme-prod/team-payments/invoice-helper/edit',
      { page: 'Agent edit' },
      '/customize/agents/:installation/:namespace/:name/edit',
    ],
    [
      '/customize/agents/acme-prod/team-payments/invoice-helper/edit/tools',
      { page: 'Agent edit', view: 'tools' },
      '/customize/agents/:installation/:namespace/:name/edit/tools',
    ],
    ['/customize/skills/new', { page: 'Add skill' }, '/customize/skills/new'],
    [
      '/customize/skills/acme/agent-skills/ticket-triage/edit',
      { page: 'Edit skill' },
      '/customize/skills/*/edit',
    ],
    [
      '/customize/skills/acme/agent-skills/edit',
      { page: 'Edit skill' },
      '/customize/skills/*/edit',
    ],
    [
      '/customize/skills/-/git.acme.example/platform/skills/-/ticket-triage/edit',
      { page: 'Edit skill' },
      '/customize/skills/*/edit',
    ],
    // A repository named `edit`: its root skill's page, no edit.
    [
      '/customize/skills/acme/edit',
      { page: 'Skill detail' },
      '/customize/skills/*',
    ],
    // The former address only redirects to the form's own.
    [
      '/customize/skills/edit/acme/agent-skills/ticket-triage',
      { page: 'Edit skill', view: 'redirect' },
      '/customize/skills/edit/*',
    ],
    [
      '/customize/skills/acme/agent-skills/ticket-triage',
      { page: 'Skill detail' },
      '/customize/skills/*',
    ],
    [
      '/customize/skills/acme/agent-skills/ticket-triage/used-by',
      { page: 'Skill detail', view: 'used-by' },
      '/customize/skills/*/used-by',
    ],
    [
      '/customize/skills/-/git.acme.example/platform/skills/-/ticket-triage',
      { page: 'Skill detail' },
      '/customize/skills/*',
    ],
    [
      '/customize/skills/-/git.acme.example/platform/skills/-/ticket-triage/instructions',
      { page: 'Skill detail', view: 'instructions' },
      '/customize/skills/*/instructions',
    ],
    [
      '/customize/connectors/new',
      { page: 'Connector registration', view: 'server' },
      '/customize/connectors/new',
    ],
    // The steps keep the views of their former segments.
    [
      '/customize/connectors/new/sign-in',
      { page: 'Connector registration', view: 'auth' },
      '/customize/connectors/new/sign-in',
    ],
    [
      '/customize/connectors/new/test',
      { page: 'Connector registration', view: 'verify' },
      '/customize/connectors/new/test',
    ],
    [
      '/customize/connectors/new/auth',
      { page: 'Connector registration', view: 'redirect' },
      '/customize/connectors/new/auth',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/edit',
      { page: 'Connector registration', view: 'server' },
      '/customize/connectors/:installation/:server/edit',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/edit/sign-in',
      { page: 'Connector registration', view: 'auth' },
      '/customize/connectors/:installation/:server/edit/sign-in',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/edit/test',
      { page: 'Connector registration', view: 'verify' },
      '/customize/connectors/:installation/:server/edit/test',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/edit/verify',
      { page: 'Connector registration', view: 'redirect' },
      '/customize/connectors/:installation/:server/edit/verify',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira',
      { page: 'Connector', view: 'tools' },
      '/customize/connectors/:installation/:server',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/details',
      { page: 'Connector', view: 'details' },
      '/customize/connectors/:installation/:server/details',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/usage',
      { page: 'Connector', view: 'usage' },
      '/customize/connectors/:installation/:server/usage',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/whatever',
      { page: 'Connector', view: 'redirect' },
      '/customize/connectors/:installation/:server/*',
    ],
    // An installation named like a retired sub-tab: two segments name a
    // connector.
    [
      '/customize/connectors/infrastructure/x',
      { page: 'Connector', view: 'tools' },
      '/customize/connectors/:installation/:server',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/tools/x_acme_create_invoice',
      { page: 'Connector tool', view: 'overview' },
      '/customize/connectors/:installation/:server/tools/:tool',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/tools/x_acme_create_invoice/run',
      { page: 'Connector tool', view: 'run' },
      '/customize/connectors/:installation/:server/tools/:tool/run',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/tools/x_acme_create_invoice/usage',
      { page: 'Connector tool', view: 'usage' },
      '/customize/connectors/:installation/:server/tools/:tool/usage',
    ],
    [
      '/customize/connectors/acme-prod/acme-jira/tools/x_acme_create_invoice/x',
      { page: 'Connector tool', view: 'redirect' },
      '/customize/connectors/:installation/:server/tools/:tool/*',
    ],
    // muster's own tools have no Usage tab: the address only redirects.
    [
      '/customize/connectors/acme-prod/muster/tools/core_service_list/usage',
      { page: 'Connector tool', view: 'redirect' },
      '/customize/connectors/:installation/:server/tools/:tool/*',
    ],
    [
      '/customize/connectors/acme-prod/muster/tools/core_service_list/run',
      { page: 'Connector tool', view: 'run' },
      '/customize/connectors/:installation/:server/tools/:tool/run',
    ],
    // An organization's connector, at `-/<namespace>/<server>`.
    [
      '/customize/connectors/acme-prod/-/org-acme/wiki',
      { page: 'Connector', view: 'tools' },
      '/customize/connectors/:installation/-/:namespace/:server',
    ],
    [
      '/customize/connectors/acme-prod/-/org-acme/wiki/usage',
      { page: 'Connector', view: 'usage' },
      '/customize/connectors/:installation/-/:namespace/:server/usage',
    ],
    // Its edit: the same wizard's steps under its own address.
    [
      '/customize/connectors/acme-prod/-/org-acme/wiki/edit',
      { page: 'Connector registration', view: 'server' },
      '/customize/connectors/:installation/-/:namespace/:server/edit',
    ],
    [
      '/customize/connectors/acme-prod/-/org-acme/wiki/edit/sign-in',
      { page: 'Connector registration', view: 'auth' },
      '/customize/connectors/:installation/-/:namespace/:server/edit/sign-in',
    ],
    [
      '/customize/connectors/acme-prod/-/org-acme/wiki/edit/test',
      { page: 'Connector registration', view: 'verify' },
      '/customize/connectors/:installation/-/:namespace/:server/edit/test',
    ],
    [
      '/customize/connectors/acme-prod/-/org-acme/wiki/tools/x_org-acme_wiki_search',
      { page: 'Connector tool', view: 'overview' },
      '/customize/connectors/:installation/-/:namespace/:server/tools/:tool',
    ],
    // An organization's connector named `muster` is not muster: its tools
    // have Usage.
    [
      '/customize/connectors/acme-prod/-/org-acme/muster/tools/x_org-acme_muster_x/usage',
      { page: 'Connector tool', view: 'usage' },
      '/customize/connectors/:installation/-/:namespace/:server/tools/:tool/usage',
    ],
    [
      '/customize/workflows/acme-prod/rotate-payments-keys',
      { page: 'Workflow', view: 'overview' },
      '/customize/workflows/:installation/:name',
    ],
    [
      '/customize/workflows/acme-prod/rotate-payments-keys/run',
      { page: 'Workflow', view: 'run' },
      '/customize/workflows/:installation/:name/run',
    ],
    [
      '/customize/workflows/acme-prod/rotate-payments-keys/x',
      { page: 'Workflow', view: 'redirect' },
      '/customize/workflows/:installation/:name/*',
    ],
    [
      '/customize/workspaces/new',
      { page: 'Create workspace' },
      '/customize/workspaces/new',
    ],
    [
      '/customize/workspaces/gazelle/acme/platform-mcp/edit',
      { page: 'Edit workspace' },
      '/customize/workspaces/:installation/:organization/:name/edit',
    ],
    [
      '/customize/workspaces/gazelle/acme/platform-mcp',
      { page: 'Workspace detail' },
      '/customize/workspaces/:installation/:organization/:name',
    ],
    [
      '/customize/workspaces/gazelle/acme/platform-mcp/sessions',
      { page: 'Workspace detail', view: 'sessions' },
      '/customize/workspaces/:installation/:organization/:name/sessions',
    ],
    [
      '/customize/workspaces/gazelle/acme/platform-mcp/x',
      { page: 'Workspace detail', view: 'redirect' },
      '/customize/workspaces/:installation/:organization/:name/*',
    ],
    [
      '/platform/clusters/new',
      { page: 'Platform', view: 'clusters/new' },
      '/platform/clusters/new',
    ],
    [
      '/platform/clusters/new/review',
      { page: 'Platform', view: 'clusters/new/review' },
      '/platform/clusters/new/review',
    ],
    [
      '/platform/clusters/new/x/y',
      { page: 'Platform', view: 'redirect' },
      '/platform/clusters/new/*',
    ],
    [
      '/software/apps/deploy',
      { page: 'Software', view: 'apps/deploy' },
      '/software/apps/deploy',
    ],
    [
      '/software/apps/deploy/cluster',
      { page: 'Software', view: 'apps/deploy/cluster' },
      '/software/apps/deploy/cluster',
    ],
    [
      '/software/apps/deploy/configuration',
      { page: 'Software', view: 'apps/deploy/configuration' },
      '/software/apps/deploy/configuration',
    ],
    [
      '/software/apps/deploy/review',
      { page: 'Software', view: 'apps/deploy/review' },
      '/software/apps/deploy/review',
    ],
    [
      '/software/apps/deploy/helmrelease/x/y',
      { page: 'Software', view: 'redirect' },
      '/software/apps/deploy/*',
    ],
    [
      '/platform/clusters/meadow/org-fern/alder-birch',
      { page: 'Platform cluster' },
      '/platform/clusters/:installation/:namespace/:name',
    ],
    [
      '/platform/clusters/meadow/org-fern/alder-birch/node-pools',
      { page: 'Platform cluster', view: 'node-pools' },
      '/platform/clusters/:installation/:namespace/:name/node-pools',
    ],
    [
      '/platform/clusters/meadow/org-fern/alder-birch/gateways',
      { page: 'Platform cluster', view: 'gateways' },
      '/platform/clusters/:installation/:namespace/:name/gateways',
    ],
    [
      '/platform/clusters/meadow/org-giantswarm/meadow/rbac',
      { page: 'Platform cluster', view: 'rbac' },
      '/platform/clusters/:installation/:namespace/:name/rbac',
    ],
    [
      '/platform/clusters/meadow/org-fern/alder-birch/ssh-access',
      { page: 'Platform cluster', view: 'ssh-access' },
      '/platform/clusters/:installation/:namespace/:name/ssh-access',
    ],
    [
      '/platform/clusters/meadow/org-fern/alder-birch/apps',
      { page: 'Platform cluster', view: 'redirect' },
      '/platform/clusters/:installation/:namespace/:name/*',
    ],
    [
      '/platform/clusters/meadow',
      { page: 'Platform', view: 'redirect' },
      '/platform/*',
    ],
    [
      '/platform/environments',
      { page: 'Platform', view: 'environments' },
      '/platform/environments',
    ],
    ['/software', { page: 'Software', view: 'redirect' }, '/software'],
    ['/software/apps', { page: 'Software', view: 'apps' }, '/software/apps'],
    [
      '/software/catalog',
      { page: 'Software', view: 'catalog' },
      '/software/catalog',
    ],
    ['/software/x', { page: 'Software', view: 'redirect' }, '/software/*'],
    [
      '/software/apps/meadow',
      { page: 'Software', view: 'redirect' },
      '/software/*',
    ],
    [
      '/software/apps/meadow/app/giantswarm/kyverno',
      { page: 'Software app' },
      '/software/apps/:installation/app/:namespace/:name',
    ],
    [
      '/software/apps/meadow/helmrelease/monitoring/grafana-agent',
      { page: 'Software app' },
      '/software/apps/:installation/helmrelease/:namespace/:name',
    ],
    [
      '/software/apps/meadow/helmrelease/monitoring/grafana-agent/routes',
      { page: 'Software app', view: 'routes' },
      '/software/apps/:installation/helmrelease/:namespace/:name/routes',
    ],
    [
      '/software/apps/meadow/deployment/thyme-juniper/shop/checkout/routes',
      { page: 'Software app', view: 'routes' },
      '/software/apps/:installation/deployment/:cluster/:namespace/:name/routes',
    ],
    [
      '/software/apps/meadow/helmrelease/monitoring/grafana-agent/x',
      { page: 'Software app', view: 'redirect' },
      '/software/apps/:installation/helmrelease/:namespace/:name/*',
    ],
    [
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api',
      { page: 'Software app' },
      '/software/apps/:installation/deployment/:cluster/:namespace/:name',
    ],
    [
      '/software/apps/meadow/statefulset/thyme-juniper/orders/orders-db/x',
      { page: 'Software app', view: 'redirect' },
      '/software/apps/:installation/statefulset/:cluster/:namespace/:name/*',
    ],
    [
      '/software/apps/meadow/secret/a/b',
      { page: 'Software', view: 'redirect' },
      '/software/*',
    ],
    [
      '/software/catalog/component/default/payments-api',
      { page: 'Software catalog entity' },
      '/software/catalog/component/:namespace/:name',
    ],
    [
      '/software/catalog/component/default/ingress-chart/deployments',
      { page: 'Software catalog entity', view: 'deployments' },
      '/software/catalog/component/:namespace/:name/deployments',
    ],
    [
      '/software/catalog/api/default/payments-openapi/definition',
      { page: 'Software catalog entity', view: 'definition' },
      '/software/catalog/api/:namespace/:name/definition',
    ],
    [
      '/software/catalog/system/default/checkout/x',
      { page: 'Software catalog entity', view: 'redirect' },
      '/software/catalog/system/:namespace/:name/*',
    ],
    [
      '/software/catalog/customkind/default/thing',
      { page: 'Software catalog entity' },
      '/software/catalog/:kind/:namespace/:name',
    ],
    [
      '/software/catalog/component',
      { page: 'Software', view: 'redirect' },
      '/software/*',
    ],
    [
      '/platform/environments/meadow',
      { page: 'Platform environment' },
      '/platform/environments/:installation',
    ],
    [
      '/platform/environments/meadow/x',
      { page: 'Platform environment', view: 'redirect' },
      '/platform/environments/:installation/*',
    ],
    [
      '/customize/toolchains/new',
      { page: 'Create toolchain' },
      '/customize/toolchains/new',
    ],
    [
      '/customize/toolchains/gazelle/go',
      { page: 'Toolchain detail' },
      '/customize/toolchains/:installation/:name',
    ],
    [
      '/customize/netpolicies/blocked',
      { page: 'Blocked connections' },
      '/customize/netpolicies/blocked',
    ],
    [
      '/customize/netpolicies/blocked/gazelle/https/registry.npmjs.org/443',
      { page: 'Blocked destination' },
      '/customize/netpolicies/blocked/:installation/:scheme/:host/:port',
    ],
    [
      '/customize/models/new',
      { page: 'Models', view: 'new' },
      '/customize/models/new',
    ],
    [
      '/customize/models/hosting',
      { page: 'Models', view: 'serving' },
      '/customize/models/hosting',
    ],
    [
      '/customize/models/hosting/capacity',
      { page: 'Models', view: 'capacity' },
      '/customize/models/hosting/capacity',
    ],
    [
      '/customize/models/hosting/cache',
      { page: 'Models', view: 'cache' },
      '/customize/models/hosting/cache',
    ],
    [
      '/customize/models/hosting/x',
      { page: 'Models', view: 'redirect' },
      '/customize/models/hosting/*',
    ],
    [
      '/customize/models/hosting/serve',
      { page: 'Serve model' },
      '/customize/models/hosting/serve',
    ],
    [
      '/customize/models/hosting/import',
      { page: 'Import model' },
      '/customize/models/hosting/import',
    ],
    [
      '/customize/models/hosting/pull',
      { page: 'Pull model' },
      '/customize/models/hosting/pull',
    ],
    [
      '/customize/models/hosting/add-backend',
      { page: 'Add model backend' },
      '/customize/models/hosting/add-backend',
    ],
    [
      '/customize/models/hosting/capacity/add-pool',
      { page: 'Add GPU node pool' },
      '/customize/models/hosting/capacity/add-pool',
    ],
    [
      '/customize/models/acme-prod/team-payments/acme-llm',
      { page: 'Model detail' },
      '/customize/models/:installation/:namespace/:name',
    ],
    [
      '/customize/models/acme-prod/team-payments/acme-llm/usage',
      { page: 'Model detail', view: 'usage' },
      '/customize/models/:installation/:namespace/:name/usage',
    ],
    [
      '/customize/models/acme-prod/team-payments/acme-llm/edit',
      { page: 'Model edit' },
      '/customize/models/:installation/:namespace/:name/edit',
    ],
  ])('reports %s under its page name', (pathname, payload, route) => {
    expect(getTelemetryPageViewPayload(pathname)).toEqual({
      ...payload,
      path: route,
    });
  });

  // The old tree only redirects, in one hop; the page the visit lands on
  // reports itself right after, so these neither count as that page nor open
  // a dimension with their segments.
  it.each([
    '/agent-platform/sessions',
    '/agent-platform/agents/acme-prod/team-payments/invoice-helper/tools',
    '/agent-platform/connectors/acme-jira',
    '/agent-platform/mcp-servers/acme-jira',
    '/agent-platform/models/serving',
    '/agent-platform/usage/overview',
    '/agent-platform/profile',
  ])('reports the old address %s as a redirect', pathname => {
    expect(getTelemetryPageViewPayload(pathname)).toEqual({
      page: 'Agent Platform redirect',
      path: '/agent-platform/*',
    });
  });

  it('reports the old tree’s root as a redirect', () => {
    expect(getTelemetryPageViewPayload('/agent-platform')).toEqual({
      page: 'Agent Platform redirect',
      path: '/agent-platform',
    });
  });

  it.each([
    ['/agents', '/agents'],
    ['/agents/new', '/agents/*'],
    ['/agents/acme-prod/team-payments/invoice-helper', '/agents/*'],
  ])('reports the older short path %s as a redirect', (pathname, route) => {
    expect(getTelemetryPageViewPayload(pathname)).toEqual({
      page: 'Agents redirect',
      path: route,
    });
  });

  it.each<[string, Record<string, string>]>([
    ['/plans', { page: 'Plans index', path: '/plans' }],
    // No `view`: the only varying segment is a pull request number, so
    // echoing it would emit a page name per plan.
    ['/plans/pr/22', { page: 'Plan detail', path: '/plans/pr/:number' }],
    ['/bot-prs', { page: 'Bot PRs', path: '/bot-prs' }],
    ['/product', { page: 'Product magazine', path: '/product' }],
    ['/roadmap', { page: 'Roadmap index', path: '/roadmap' }],
    [
      '/roadmap/items/PVTI_abc123',
      { page: 'Roadmap item', path: '/roadmap/items/:id' },
    ],
    // Seen in Sentry: the item route is navigated to with an empty id while
    // the board is still resolving. It must not fall through to 'Unknown
    // page'.
    ['/roadmap/items/', { page: 'Roadmap item', path: '/roadmap/items/:id' }],
    ['/hive', { page: 'Hive now', path: '/hive' }],
    ['/hive/now', { page: 'Hive now', path: '/hive/now' }],
    ['/hive/history', { page: 'Hive history', path: '/hive/history' }],
    ['/hive/roadmap', { page: 'Hive roadmap', path: '/hive/roadmap' }],
    [
      '/hive/roadmap/items/PVTI_x',
      { page: 'Hive roadmap item', path: '/hive/roadmap/items/:id' },
    ],
    ['/hive/plans', { page: 'Hive plans', path: '/hive/plans' }],
    [
      '/hive/plans/pr/22',
      { page: 'Hive plan detail', path: '/hive/plans/pr/:number' },
    ],
    ['/hive/knowledge', { page: 'Hive knowledge', path: '/hive/knowledge' }],
    ['/hive/reviews', { page: 'Hive reviews', path: '/hive/reviews' }],
    ['/metrics', { page: 'Metrics', path: '/metrics' }],
    ['/search', { page: 'Search', path: '/search' }],
  ])('reports %s', (pathname, payload) => {
    expect(getTelemetryPageViewPayload(pathname)).toEqual(payload);
  });

  // A trailing slash is the same page, as the router has it: the index, not
  // a detail page, and never an unknown one.
  it.each<[string, Record<string, string>]>([
    ['/catalog/', { page: 'Catalog index', path: '/catalog' }],
    ['/catalog-graph/', { page: 'Catalog graph', path: '/catalog-graph' }],
    ['/docs/', { page: 'Docs index', path: '/docs' }],
    ['/create/', { page: 'Software Templates index', path: '/create' }],
    ['/customize/', { page: 'Customize', path: '/customize' }],
    [
      '/customize/connectors/',
      { page: 'Customize', view: 'connectors', path: '/customize/connectors' },
    ],
    [
      '/customize/agents/acme-prod/team-payments/invoice-helper/tools/',
      {
        page: 'Agent detail',
        view: 'tools',
        path: '/customize/agents/:installation/:namespace/:name/tools',
      },
    ],
    [
      '/installations/',
      { page: 'Installations index', path: '/installations' },
    ],
    ['/clusters/', { page: 'Clusters index', path: '/clusters' }],
    ['/deployments/', { page: 'Deployments index', path: '/deployments' }],
    ['/flux/', { page: 'Flux index', path: '/flux' }],
    ['/ai-chat/', { page: 'AI Chat', path: '/ai-chat' }],
    ['/plans/', { page: 'Plans index', path: '/plans' }],
    ['/roadmap/', { page: 'Roadmap index', path: '/roadmap' }],
    ['/hive/', { page: 'Hive now', path: '/hive' }],
    ['/hive/now/', { page: 'Hive now', path: '/hive/now' }],
    ['/hive/history/', { page: 'Hive history', path: '/hive/history' }],
    ['/hive/roadmap/', { page: 'Hive roadmap', path: '/hive/roadmap' }],
    ['/bot-prs/', { page: 'Bot PRs', path: '/bot-prs' }],
    ['/product/', { page: 'Product magazine', path: '/product' }],
    ['/metrics/', { page: 'Metrics', path: '/metrics' }],
    ['/search/', { page: 'Search', path: '/search' }],
  ])('reports %s as the page without the slash', (pathname, payload) => {
    expect(getTelemetryPageViewPayload(pathname)).toEqual(payload);
  });

  it.each<[string, Record<string, string>]>([
    ['/api-docs', { page: 'API docs', path: '/api-docs' }],
    ['/repositories', { page: 'Repositories', path: '/repositories' }],
    [
      '/repositories/create',
      { page: 'Create repository', path: '/repositories/create' },
    ],
    ['/repositories/acme', { page: 'Repositories', path: '/repositories/*' }],
  ])('reports %s', (pathname, payload) => {
    expect(getTelemetryPageViewPayload(pathname)).toEqual(payload);
  });

  it('reports a roadmap address deeper than an item as no item', () => {
    expect(getTelemetryPageViewPayload('/roadmap/items/a/b/c')).toEqual({
      page: 'Roadmap item',
      path: '/roadmap/*',
    });
  });

  // `Object.prototype`'s keys are no views: the view comes from the closed
  // set's own keys, never from what an object inherits.
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'reports the hosting address %s as a redirect',
    key => {
      expect(
        getTelemetryPageViewPayload(`/customize/models/hosting/${key}`),
      ).toEqual({
        page: 'Models',
        view: 'redirect',
        path: '/customize/models/hosting/*',
      });
    },
  );

  // A path that only starts like a page (`/docsx`) is no page: it reports
  // as unknown, so a registered route there would reach Sentry as untracked
  // rather than send a page name with an unknown `path`.
  it.each([
    '/catalog-import',
    '/catalogx',
    '/docsx',
    '/createx',
    '/settingsx',
    '/clustersx',
    '/deploymentsx',
    '/fluxx',
    '/ai-chatx',
    '/plansx',
    '/roadmapx',
  ])('reports %s as unknown', pathname => {
    expect(getTelemetryPageViewPayload(pathname)).toEqual({
      page: 'Unknown page',
      path: 'unknown',
    });
  });

  it('reports an unknown path as unknown, never the path itself', () => {
    expect(
      getTelemetryPageViewPayload('/acme-prod/team-payments/invoice-helper'),
    ).toEqual({
      page: 'Unknown page',
      path: 'unknown',
    });
  });

  // The rule the mapping is there for: no name or id from the path reaches
  // an attribute (docs/telemetry.md). Each path is built from made-up names
  // of the shape real ones have, and none of them may appear in any value.
  it.each([
    '/catalog/acme/component/payments-api/docs/payments-runbook',
    '/docs/acme/component/payments-api/payments-runbook',
    '/create/templates/acme/acme-cluster',
    '/create/tasks/0c4b2f5e-9a3d-4f1e-8b7a-2d6c1e0f9a3b',
    '/clusters/acme-prod/org-acme/payments01/acme-tab',
    '/deployments/acme-prod/acme-kind/org-acme/payments-api/acme-tab',
    '/sessions/acme-prod/0c4b2f5e-9a3d-4f1e-8b7a-2d6c1e0f9a3b',
    '/customize/agents/acme-prod/team-payments/invoice-helper/acme-tab',
    '/customize/agents/acme-prod/team-payments/invoice-helper/edit/tools',
    '/customize/models/acme-prod/team-payments/acme-llm/acme-tab',
    '/customize/connectors/acme-prod/acme-jira/tools/x_acme_create_invoice',
    '/customize/connectors/acme-prod/acme-jira/tools/x_acme_create_invoice/acme-tab',
    '/customize/workflows/acme-prod/rotate-payments-keys/acme-tab',
    '/customize/skills/acme/payments-skills/invoice-triage/used-by',
    '/customize/skills/edit/acme/payments-skills/invoice-triage',
    '/customize/skills/acme/payments-skills/invoice-triage/edit',
    '/customize/acme-tab',
    '/agent-platform/agents/acme-prod/team-payments/invoice-helper',
    '/agents/acme-prod/team-payments/invoice-helper',
    '/settings/acme-tab',
    '/flux/acme-tab',
    '/ai-chat/acme-tab',
    '/usage/acme-tab',
    '/profile/acme-tab',
    '/plans/acme-tab',
    '/roadmap/acme-tab',
    '/hive/plans/acme-tab',
    '/acme-prod/payments-api',
  ])('carries no name or id from %s', pathname => {
    const values = Object.values(getTelemetryPageViewPayload(pathname));
    for (const value of values) {
      expect(value).not.toMatch(
        /acme|payments|invoice|0c4b2f5e|rotate|team-|org-/,
      );
    }
  });

  // Guard rail: every registered top-level route must map to a named page
  // and a route. A registered route that falls through to 'Unknown page' is
  // reported to Sentry as an "Untracked page view" warning on every visit
  // (see TelemetryDeckAnalyticsApi.captureEvent). When you add a new
  // page/route, add a case to getTelemetryPageViewPayload and list a
  // representative path here so a forgotten mapping fails CI instead of
  // flooding Sentry.
  describe('all known top-level routes resolve to a named page', () => {
    const knownTopLevelPaths = [
      '/',
      '/catalog',
      '/catalog/default/component/my-component',
      '/catalog-graph',
      '/docs',
      '/docs/default/component/my-component',
      '/create',
      '/create/templates/default/my-template',
      '/create/tasks/abc',
      '/settings',
      '/settings/general',
      '/customize',
      '/platform',
      '/platform/clusters',
      '/platform/environments',
      '/platform/environments/meadow',
      '/platform/clusters/new',
      '/platform/clusters/new/review',
      '/platform/clusters/meadow/org-fern/alder-birch',
      '/platform/clusters/meadow/org-fern/alder-birch/node-pools',
      '/platform/clusters/meadow/org-fern/alder-birch/gateways',
      '/platform/clusters/meadow/org-giantswarm/meadow/rbac',
      '/platform/clusters/meadow/org-fern/alder-birch/ssh-access',
      '/software',
      '/software/apps',
      '/software/apps/deploy',
      '/software/apps/deploy/cluster',
      '/software/apps/deploy/configuration',
      '/software/apps/deploy/review',
      '/software/apps/meadow/app/giantswarm/kyverno',
      '/software/apps/meadow/app/giantswarm/kyverno/routes',
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api',
      '/software/catalog',
      '/software/catalog/component/default/payments-api',
      '/software/catalog/component/default/payments-api/dependencies',
      '/customize/agents',
      '/customize/skills',
      '/customize/connectors',
      '/customize/connectors/infrastructure',
      '/customize/connectors/families',
      '/customize/connectors/internal',
      '/customize/models',
      '/customize/netpolicies',
      '/customize/netpolicies/blocked',
      '/customize/netpolicies/blocked/gazelle/https/registry.npmjs.org/443',
      '/customize/credentials',
      '/customize/models/gazelle/agent-platform/gpt-4o',
      '/customize/models/gazelle/agent-platform/gpt-4o/usage',
      '/customize/models/gazelle/agent-platform/gpt-4o/used-by',
      '/customize/workflows',
      '/customize/workspaces',
      '/customize/toolchains',
      '/customize/toolchains/new',
      '/customize/toolchains/gazelle/go',
      '/customize/workspaces/new',
      '/customize/workspaces/gazelle/acme/platform-mcp/edit',
      '/customize/workspaces/gazelle/acme/platform-mcp',
      '/customize/workspaces/gazelle/acme/platform-mcp/details',
      '/customize/agents/new',
      '/customize/agents/new/skills',
      '/customize/agents/new/tools',
      '/customize/agents/new/review',
      '/customize/agents/gazelle/agent-platform/pr-reviewer',
      '/customize/agents/gazelle/agent-platform/pr-reviewer/tools',
      '/customize/agents/gazelle/agent-platform/pr-reviewer/sessions',
      '/customize/agents/gazelle/agent-platform/pr-reviewer/usage',
      '/customize/agents/gazelle/agent-platform/pr-reviewer/edit',
      '/customize/agents/gazelle/agent-platform/pr-reviewer/edit/skills',
      '/customize/agents/gazelle/agent-platform/pr-reviewer/edit/tools',
      '/customize/agents/gazelle/agent-platform/pr-reviewer/edit/review',
      '/customize/skills/new',
      '/customize/skills/edit/giantswarm/agent-skills/ticket-triage',
      '/customize/skills/giantswarm/agent-skills/ticket-triage/edit',
      '/customize/skills/giantswarm/agent-skills/ticket-triage',
      '/customize/skills/giantswarm/agent-skills/ticket-triage/instructions',
      '/customize/skills/giantswarm/agent-skills/ticket-triage/used-by',
      '/customize/skills/-/gitea.lab.local/lab/skills/-/ticket-triage',
      '/customize/connectors/new',
      '/customize/connectors/new/sign-in',
      '/customize/connectors/new/test',
      '/customize/connectors/new/auth',
      '/customize/connectors/new/verify',
      '/customize/connectors/gazelle/kubernetes',
      '/customize/connectors/gazelle/kubernetes/details',
      '/customize/connectors/gazelle/kubernetes/usage',
      '/customize/connectors/gazelle/kubernetes/used-by',
      '/customize/connectors/gazelle/kubernetes/tools/x_kubernetes_get_pods',
      '/customize/connectors/gazelle/kubernetes/tools/x_kubernetes_get_pods/run',
      '/customize/connectors/gazelle/kubernetes/tools/x_kubernetes_get_pods/usage',
      '/customize/connectors/gazelle/-/org-gazelle/wiki',
      '/customize/connectors/gazelle/-/org-gazelle/wiki/usage',
      '/customize/connectors/gazelle/-/org-gazelle/wiki/tools/x_org-gazelle_wiki_search',
      '/customize/connectors/gazelle/-/org-gazelle/wiki/tools/x_org-gazelle_wiki_search/run',
      '/customize/connectors/gazelle/-/org-gazelle/wiki/edit/test',
      '/customize/connectors/gazelle/jira/edit',
      '/customize/connectors/gazelle/jira/edit/sign-in',
      '/customize/connectors/gazelle/jira/edit/test',
      '/customize/connectors/gazelle/jira/edit/auth',
      '/customize/connectors/gazelle/jira/edit/verify',
      '/customize/workflows/gazelle/my-workflow',
      '/customize/workflows/gazelle/my-workflow/run',
      '/customize/workflows/gazelle/my-workflow/usage',
      '/customize/workflows/gazelle/my-workflow/details',
      '/customize/models/new',
      '/customize/models/gazelle/agent-platform/gpt-4o/edit',
      '/customize/models/hosting',
      '/customize/models/hosting/capacity',
      '/customize/models/hosting/cache',
      '/customize/models/hosting/serve',
      '/customize/models/hosting/import',
      '/customize/models/hosting/pull',
      '/customize/models/hosting/add-backend',
      '/customize/models/hosting/capacity/add-pool',
      '/sessions',
      '/find',
      '/sessions/gazelle/abc123',
      '/usage',
      '/usage/cost',
      '/usage/your-sessions',
      '/usage/connectors',
      '/profile',
      '/organizations',
      '/organizations/acme-prod/payments/egress',
      // The old tree, redirect-only until the end of 2026.
      '/agent-platform',
      '/agent-platform/agents/gazelle/agent-platform/pr-reviewer',
      '/agent-platform/connectors/kubernetes',
      '/agents',
      '/agents/new',
      '/installations',
      '/clusters',
      '/clusters/installation/org-demo/demo-cluster',
      '/clusters/installation/org-demo/demo-cluster/node-pools',
      '/deployments',
      '/deployments/gorilla/helmrelease/org-demo/my-app',
      '/deployments/gorilla/app/org-demo/my-app/routes',
      '/flux',
      '/flux/tree',
      '/ai-chat',
      '/ai-chat/history',
      // Pre-existing gaps in this list, closed while adding the one above.
      '/plans',
      '/bot-prs',
      '/plans/pr/22',
      '/roadmap',
      '/roadmap/items/PVTI_abc123',
      '/product',
      '/hive',
      '/hive/now',
      '/hive/history',
      '/hive/roadmap',
      '/hive/roadmap/items/PVTI_x',
      '/hive/plans',
      '/hive/plans/pr/22',
      '/hive/knowledge',
      '/hive/reviews',
      '/api-docs',
      '/repositories',
      '/repositories/create',
      '/metrics',
      '/search',
    ];

    it.each(knownTopLevelPaths)('%s', pathname => {
      const payload = getTelemetryPageViewPayload(pathname);
      expect(payload.page).not.toBe('Unknown page');
      // A route template, with every segment of a fixed set and a
      // placeholder for the rest: never `unknown`, never a `*` at the top.
      expect(payload.path).toMatch(/^\/([a-z-]+(\/.*)?)?$/);
    });
  });
});
