import {
  AGENT_PAGE_TABS,
  MODEL_PAGE_TABS,
  ORGANIZATION_PAGE_TABS,
  WORKSPACE_PAGE_TABS,
} from '@giantswarm/backstage-plugin-agent-platform';
import {
  CONNECTOR_PAGE_TAB_PATHS,
  toolPageTabs,
  WORKFLOW_PAGE_TABS,
} from '@giantswarm/backstage-plugin-muster';
import { ORGANIZATION_CONNECTOR_SEGMENT } from '@giantswarm/backstage-plugin-muster-react';
import { CUSTOMIZE_TAB_IDS } from '../modules/agentShell/customizeTabIds';
import { PLATFORM_TAB_IDS } from '../modules/agentShell/platformTabIds';
import { SOFTWARE_TAB_IDS } from '../modules/agentShell/softwareTabIds';
import {
  PLATFORM_CLUSTER_PAGE_TABS,
  SOFTWARE_APP_PAGE_TABS,
  SOFTWARE_CATALOG_ENTITY_PAGE_TABS,
} from '@giantswarm/backstage-plugin-gs';

/** The `/customize/:tab` tabs, a fixed set safe to report as a view. */
const CUSTOMIZE_TABS: ReadonlySet<string> = new Set(CUSTOMIZE_TAB_IDS);

/** The `/platform/:tab` tabs, a fixed set safe to report as a view. */
const PLATFORM_TABS: ReadonlySet<string> = new Set(PLATFORM_TAB_IDS);

/** The `/software/:tab` tabs, a fixed set safe to report as a view. */
const SOFTWARE_TABS: ReadonlySet<string> = new Set(SOFTWARE_TAB_IDS);

/**
 * A Platform cluster page's tabs below its own address (Overview, the index,
 * left out), from the page's own list. The node pool a person selects is in
 * the query, which no view reports.
 */
const PLATFORM_CLUSTER_TABS: ReadonlySet<string> = new Set(
  PLATFORM_CLUSTER_PAGE_TABS.map(tab => tab.path).filter(Boolean),
);

/**
 * A Software app page's tabs below its own address (Overview, the index,
 * left out), from the page's own list.
 */
const SOFTWARE_APP_TABS: ReadonlySet<string> = new Set(
  SOFTWARE_APP_PAGE_TABS.map(tab => tab.path as string).filter(Boolean),
);

/**
 * A Software catalog entity page's tabs below its own address (Overview,
 * the index, left out), from the page's own list.
 */
const SOFTWARE_CATALOG_ENTITY_TABS: ReadonlySet<string> = new Set(
  SOFTWARE_CATALOG_ENTITY_PAGE_TABS.map(tab => tab.path as string).filter(
    Boolean,
  ),
);

/**
 * The catalog's own kinds, safe to report in an entity page's route; any
 * other kind (a catalog may define its own) reports as `:kind`.
 */
const CATALOG_KINDS: ReadonlySet<string> = new Set([
  'component',
  'api',
  'system',
  'domain',
  'resource',
  'group',
  'user',
  'template',
  'location',
]);

/**
 * The kinds of a workload only Mimir reports, whose address in the Software
 * section names its cluster (`<installation>/<kind>/<cluster>/<namespace>/
 * <name>`); an App's or a HelmRelease's names none. Every kind is a fixed
 * set, safe to report in the route.
 */
const SOFTWARE_WORKLOAD_KINDS: ReadonlySet<string> = new Set([
  'deployment',
  'statefulset',
  'daemonset',
]);

/** The steps of deploying an app after its first, `/software/apps/deploy/<step>`. */
const DEPLOY_APP_STEPS: ReadonlySet<string> = new Set([
  'cluster',
  'configuration',
  'review',
]);

/** The steps of creating a cluster after its first, `/platform/clusters/new/<step>`. */
const NEW_CLUSTER_STEPS: ReadonlySet<string> = new Set(['review']);

/**
 * The connector wizard's steps after its first, by path segment, and the
 * view each reports: a step keeps the view of its former segment, which
 * now only redirects.
 */
const CONNECTOR_WIZARD_STEP_VIEWS: Record<string, string> = {
  'sign-in': 'auth',
  test: 'verify',
  auth: 'redirect',
  verify: 'redirect',
};

/**
 * Whether the segments of a path are a skill's edit address,
 * `customize/skills/<detail path>/edit`, whose detail path names a
 * repository: `<owner>/<repo>[/<dir…>]`, or `-/<host>/<repo path>[…]`.
 */
function isSkillEditPath(segments: readonly string[]): boolean {
  if (segments[0] !== 'customize' || segments[1] !== 'skills') {
    return false;
  }
  const detail = segments.slice(2, -1);
  return (
    segments[segments.length - 1] === 'edit' &&
    detail.length >= (detail[0] === '-' ? 3 : 2)
  );
}

/**
 * A workflow page's tabs below its own address (Overview, the index, left
 * out), a fixed set too.
 */
const WORKFLOW_TABS: ReadonlySet<string> = new Set(
  WORKFLOW_PAGE_TABS.map(tab => tab.path).filter(Boolean),
);

/**
 * The forms of a connector's address below
 * `/customize/connectors/:installation/` (muster's `lib/connectorAddress.ts`),
 * each with the route template it reports as and how many segments it
 * takes: an organization's connector's, `-/<namespace>/<server>`, then any
 * other's, `<server>`. The connector and tool page cases read them through
 * {@link connectorAddressOf}, so a change to either form is made here once.
 */
const CONNECTOR_ADDRESSES: ReadonlyArray<{
  template: string;
  matches: (segments: readonly string[]) => boolean;
  length: number;
}> = [
  {
    template: `:installation/${ORGANIZATION_CONNECTOR_SEGMENT}/:namespace/:server`,
    matches: segments =>
      segments[0] === ORGANIZATION_CONNECTOR_SEGMENT && segments.length >= 3,
    length: 3,
  },
  { template: ':installation/:server', matches: () => true, length: 1 },
];

/**
 * The connector a path under `/customize/connectors/<installation>/` names:
 * its route template (`base`), its page key and the segments after it. None
 * for the list, an installation alone or the registration wizard (`new`).
 */
function connectorAddressOf(
  segments: readonly string[],
): { base: string; key: string; rest: string[] } | undefined {
  if (
    segments[0] !== 'customize' ||
    segments[1] !== 'connectors' ||
    segments[2] === 'new' ||
    segments.length < 4
  ) {
    return undefined;
  }
  const below = segments.slice(3);
  const form = CONNECTOR_ADDRESSES.find(f => f.matches(below))!;
  return {
    base: `/customize/connectors/${form.template}`,
    key: below.slice(0, form.length).join('/'),
    rest: below.slice(form.length),
  };
}

/**
 * A connector tool's page tabs below its own address (Overview, the index,
 * left out), a fixed set too: the page's own for the connector the address
 * names, so muster's own tools, which have no Usage tab, report `usage` as a
 * redirect.
 */
function toolTabs(server: string): ReadonlySet<string> {
  return new Set(
    toolPageTabs(server)
      .map(tab => tab.path)
      .filter(Boolean),
  );
}

/**
 * A workspace page's tabs below its own address (Repositories, the index,
 * left out), a fixed set too.
 */
const WORKSPACE_TABS: ReadonlySet<string> = new Set(
  WORKSPACE_PAGE_TABS.map(tab => tab.path).filter(Boolean),
);

/**
 * An organization page's tabs below its own address (Members, the index,
 * left out), a fixed set too.
 */
const ORGANIZATION_TABS: ReadonlySet<string> = new Set(
  ORGANIZATION_PAGE_TABS.map(tab => tab.path).filter(Boolean),
);

/**
 * A model page's tabs below its own address (Overview, the index, left out),
 * a fixed set too.
 */
const MODEL_TABS: ReadonlySet<string> = new Set(
  MODEL_PAGE_TABS.map(tab => tab.path).filter(Boolean),
);

/**
 * An agent page's tabs below its own address (Overview, the index, left
 * out), a fixed set too.
 */
const AGENT_TABS: ReadonlySet<string> = new Set(
  AGENT_PAGE_TABS.map(tab => tab.path).filter(Boolean),
);

/**
 * A connector page's tabs below its own address (Tools, the index, left
 * out), a fixed set too.
 */
const CONNECTOR_TABS: ReadonlySet<string> = new Set(CONNECTOR_PAGE_TAB_PATHS);

/** Usage's views below its own address (Overview, the bare path, left out). */
const USAGE_VIEWS: Record<string, string> = {
  cost: 'cost',
  // "Your sessions", under the view name its old `conversations` path gave
  // it, so its numbers stay continuous.
  'your-sessions': 'conversations',
  connectors: 'connectors',
};

/** Usage's paths below its own address, the keys of `USAGE_VIEWS`. */
const USAGE_PATHS: ReadonlySet<string> = new Set(Object.keys(USAGE_VIEWS));

/**
 * Model hosting's views by their path below `hosting`, as the `view` names
 * they carried as views of the Models page.
 */
const HOSTING_VIEWS: Record<string, string> = {
  '': 'serving',
  capacity: 'capacity',
  cache: 'cache',
};

/** Model hosting's create flows by their last path segment, as page names. */
const HOSTING_FLOW_PAGES: Record<string, string> = {
  serve: 'Serve model',
  import: 'Import model',
  pull: 'Pull model',
  'add-backend': 'Add model backend',
  'add-pool': 'Add GPU node pool',
};

/**
 * The catalog's entity kinds, as its URLs spell them. A closed set: any other
 * segment in a kind's place is reported as `other`.
 */
const ENTITY_KINDS: ReadonlySet<string> = new Set([
  'api',
  'component',
  'domain',
  'group',
  'location',
  'resource',
  'system',
  'template',
  'user',
]);

/**
 * An entity page's tabs below its own address (Overview, the index, left
 * out): the entity contents the app mounts, from this app, our plugins and
 * Backstage's. A fixed set; any other segment is reported as `other`.
 */
const ENTITY_TABS: ReadonlySet<string> = new Set([
  'apis',
  'capabilities',
  'circleci',
  'definition',
  'dependencies',
  'deployments',
  'docs',
  'github-actions',
  'graph',
  'kubernetes',
  'pull-requests',
  'version-history',
]);

/** A cluster page's tabs below its own address, a fixed set too. */
const CLUSTER_TABS: ReadonlySet<string> = new Set([
  'deployments',
  'node-pools',
  'rbac',
  'ssh-access',
]);

/** A deployment page's tabs below its own address, a fixed set too. */
const DEPLOYMENT_TABS: ReadonlySet<string> = new Set(['routes']);

/** The kinds of deployment a deployment page's URL names. */
const DEPLOYMENT_KINDS: ReadonlySet<string> = new Set(['app', 'helmrelease']);

/** The user settings page's tabs (`general` is its index). */
const SETTINGS_TABS: ReadonlySet<string> = new Set([
  'general',
  'auth-providers',
  'feature-flags',
]);

/** The scaffolder's pages below `/create` that name nothing. */
const SCAFFOLDER_PAGES: ReadonlySet<string> = new Set([
  'actions',
  'custom-fields',
  'edit',
  'tasks',
  'template-form',
  'templating-extensions',
]);

/** The Flux page's views below its own address. */
const FLUX_VIEWS: ReadonlySet<string> = new Set(['list', 'tree']);

/** The AI Chat page's views below its own address. */
const AI_CHAT_VIEWS: ReadonlySet<string> = new Set(['history']);

/** What a page view reports for a path no page below matches. */
const UNKNOWN_ROUTE = 'unknown';

/** The path's segments, without the empty ones its slashes leave. */
function segmentsOf(pathname: string): string[] {
  return pathname.split('/').filter(Boolean);
}

/**
 * The route template of a page with tabs below `base`: `base` for its index,
 * `base/<tab>` for one of its `tabs`, `base/*` for any other address. With
 * `nested`, a tab owns the addresses below it too (`base/<tab>/*`), as an
 * entity content does.
 */
function tabRoute(
  base: string,
  tab: string,
  tabs: ReadonlySet<string>,
  { nested = false }: { nested?: boolean } = {},
): string {
  if (tab === '') {
    return base;
  }
  if (tabs.has(tab)) {
    return `${base}/${tab}`;
  }
  const [first] = tab.split('/');
  return nested && tabs.has(first) ? `${base}/${first}/*` : `${base}/*`;
}

/**
 * The `tab` attribute of a page whose tabs own the addresses below them, as
 * `tabRoute` with `nested` reads them: `overview` for the index, the tab when
 * it is one of `tabs`, `other` for anything else.
 */
function tabAttribute(tab: string, tabs: ReadonlySet<string>): string {
  if (tab === '') {
    return 'overview';
  }
  const [first] = tab.split('/');
  return tabs.has(first) ? first : 'other';
}

/**
 * The `pageview` signal's attributes for a pathname (no query string, no
 * hash): the page's name, its `view` and the like, and as `path` the
 * template of the route it matched (`/sessions/:installation/:sessionId`),
 * never the pathname itself. A pathname carries the names of installations,
 * namespaces, agents, models, connectors, clusters and entities, and session
 * ids; none of those may reach TelemetryDeck (see docs/telemetry.md). Every
 * attribute is a fixed string or one of a closed set; a segment outside its
 * set is reported as `other`, `redirect` or `*`, and a path no case matches
 * as `Unknown page` and `unknown`.
 */
export function getTelemetryPageViewPayload(rawPathname: string): {
  [key: string]: string;
} {
  // A trailing slash is the same page, as the router has it.
  const pathname = rawPathname.replace(/\/+$/, '') || '/';
  const segments = segmentsOf(pathname);
  const connector = connectorAddressOf(segments);
  let payload = {};
  let route = UNKNOWN_ROUTE;

  switch (true) {
    case pathname === '/':
      payload = { page: 'Home' };
      route = '/';
      break;

    case pathname === '/catalog':
      payload = { page: 'Catalog index' };
      route = '/catalog';
      break;

    case pathname === '/catalog-graph':
      payload = { page: 'Catalog graph' };
      route = '/catalog-graph';
      break;

    // One entity: `/catalog/<namespace>/<kind>/<name>`, optionally followed
    // by one of its tabs. The namespace and the name stay out: the kind and
    // the tab are the only attributes, each from its closed set.
    case pathname.startsWith('/catalog/'): {
      if (segments.length >= 4) {
        const kind = segments[2].toLocaleLowerCase('en-US');
        const tab = segments.slice(4).join('/');
        payload = {
          page: 'Catalog entity',
          entityKind: ENTITY_KINDS.has(kind) ? kind : 'other',
          tab: tabAttribute(tab, ENTITY_TABS),
        };
        route = tabRoute('/catalog/:namespace/:kind/:name', tab, ENTITY_TABS, {
          nested: true,
        });
      } else {
        payload = { page: 'Catalog entity' };
        route = '/catalog/*';
      }
      break;
    }

    case pathname === '/docs':
      payload = { page: 'Docs index' };
      route = '/docs';
      break;

    // One entity's docs: `/docs/<namespace>/<kind>/<name>`, then the page of
    // the docs. The kind is the only attribute.
    case pathname.startsWith('/docs/'): {
      if (segments.length >= 4) {
        const kind = segments[2].toLocaleLowerCase('en-US');
        payload = {
          page: 'Docs entity',
          entityKind: ENTITY_KINDS.has(kind) ? kind : 'other',
        };
        route =
          segments.length > 4
            ? '/docs/:namespace/:kind/:name/*'
            : '/docs/:namespace/:kind/:name';
      } else {
        payload = { page: 'Docs entity' };
        route = '/docs/*';
      }
      break;
    }

    case pathname === '/create':
      payload = { page: 'Software Templates index' };
      route = '/create';
      break;

    // A template's form, `/create/templates/<namespace>/<name>`, a task, or
    // one of the scaffolder's own pages. The template's names stay out.
    case pathname.startsWith('/create/'): {
      payload = { page: 'Software Template' };
      const [, sub, ...rest] = segments;
      if (sub === 'templates' && rest.length === 2) {
        route = '/create/templates/:namespace/:templateName';
      } else if (sub === 'tasks' && rest.length === 1) {
        route = '/create/tasks/:taskId';
      } else if (SCAFFOLDER_PAGES.has(sub) && rest.length === 0) {
        route = `/create/${sub}`;
      } else {
        route = '/create/*';
      }
      break;
    }

    case pathname === '/settings' || pathname.startsWith('/settings/'):
      payload = { page: 'Settings' };
      route = tabRoute('/settings', segments.slice(1).join('/'), SETTINGS_TABS);
      break;

    case pathname === '/customize':
      payload = { page: 'Customize' };
      route = '/customize';
      break;

    // What lives below the Customize tabs' lists, under the names these
    // pages carried at their old `/agent-platform/…` addresses, so the
    // numbers stay continuous across the move. Above the model page and the
    // generic tab case, which would report them as a model or a tab.
    //
    // The agent create wizard: `/customize/agents/new`, then its `skills`,
    // `tools` and `review` steps. The old generic case named it the Agents
    // page with the path as its view, `agents/new[/<step>]`; a closed set.
    case /^\/customize\/agents\/new(\/(skills|tools|review))?$/.test(
      pathname,
    ): {
      const step = segments[3];
      payload = {
        page: 'Agents',
        view: step ? `agents/new/${step}` : 'agents/new',
      };
      route = step ? `/customize/agents/new/${step}` : '/customize/agents/new';
      break;
    }

    // The edit wizard for one agent:
    // `/customize/agents/<installation>/<namespace>/<name>/edit`, then its
    // `skills`, `tools` and `review` steps. One page; the step goes in
    // `view` — a fixed, public set like the detail page's tabs — and the
    // identifying segments stay out of every attribute. Above the
    // agent-detail case, which would read `edit` as an unknown tab.
    case /^\/customize\/agents\/[^/]+\/[^/]+\/[^/]+\/edit(\/(skills|tools|review))?$/.test(
      pathname,
    ): {
      const step = segments[6];
      payload = step
        ? { page: 'Agent edit', view: step }
        : { page: 'Agent edit' };
      route = `/customize/agents/:installation/:namespace/:name/edit${
        step ? `/${step}` : ''
      }`;
      break;
    }

    // One agent: `/customize/agents/<installation>/<namespace>/<name>`,
    // optionally followed by one of its tabs. The three identifying segments
    // are kept out of every attribute: `path` carries them as placeholders.
    // The tab belongs in `view`: a fixed, public set. Overview is the index
    // and carries no `view`, so the `Agent detail` numbers stay continuous;
    // any other address under the agent only redirects to Overview.
    case /^\/customize\/agents\/[^/]+\/[^/]+\/[^/]+(\/.*)?$/.test(pathname): {
      const tab = segments.slice(5).join('/');
      if (tab === '') {
        payload = { page: 'Agent detail' };
      } else {
        payload = {
          page: 'Agent detail',
          view: AGENT_TABS.has(tab) ? tab : 'redirect',
        };
      }
      route = tabRoute(
        '/customize/agents/:installation/:namespace/:name',
        tab,
        AGENT_TABS,
      );
      break;
    }

    // The add-skill form. Above the skill-detail case, whose prefix match
    // would otherwise swallow it.
    case pathname === '/customize/skills/new':
      payload = { page: 'Add skill' };
      route = '/customize/skills/new';
      break;

    // The edit form's former address, `/customize/skills/edit/<…>`, which
    // only redirects to the form's own. Above the skill-detail case, whose
    // prefix match would otherwise swallow it.
    case pathname.startsWith('/customize/skills/edit/'):
      payload = { page: 'Edit skill', view: 'redirect' };
      route = '/customize/skills/edit/*';
      break;

    // Editing a skill: `/customize/skills/<owner>/<repo>[/<dir>]/edit`, or
    // the `-/<host>/…` form, with a repository before the `edit`. No `view`,
    // like the skill page itself. A skill directory named `edit` keeps its
    // page (`skillEditSplat`), which this, reading the path alone, counts as
    // its parent's edit.
    case isSkillEditPath(segments):
      payload = { page: 'Edit skill' };
      route = '/customize/skills/*/edit';
      break;

    // One skill: `/customize/skills/<owner>/<repo>[/<skill dir>]`, or
    // `/customize/skills/-/<host>/<repo path>[/-/<skill dir>]` for a skill
    // outside github.com. The varying segments name a repository and a skill
    // directory, of any depth, so `path` has them as one `*`, and the only
    // `view` is the tab — a closed set, the trailing `instructions` or
    // `used-by` (the Overview, the skill's own path, has none).
    case /^\/customize\/skills\/[^/]+\/./.test(pathname): {
      const tab = /\/(instructions|used-by)$/.exec(pathname)?.[1];
      payload = tab
        ? { page: 'Skill detail', view: tab }
        : { page: 'Skill detail' };
      route = tab ? `/customize/skills/*/${tab}` : '/customize/skills/*';
      break;
    }

    // The connector wizard: registering one (`/customize/connectors/new`) or
    // editing one (`…/<installation>/<server>/edit`), with the step as the
    // view. Both runs are the same steps, and were one page at their old
    // address (`…/new?edit=<name>`), so they keep one name. The wizard's
    // first step is its index, `server`. The steps' views keep the names of
    // their former segments (`sign-in` was `auth`, `test` was `verify`), so
    // the numbers stay continuous; a former segment only redirects.
    case /^\/customize\/connectors\/(new|[^/]+\/[^/]+\/edit)(\/(sign-in|test|auth|verify))?$/.test(
      pathname,
    ): {
      const step = /\/(sign-in|test|auth|verify)$/.exec(pathname)?.[1];
      const view = step ? CONNECTOR_WIZARD_STEP_VIEWS[step] : 'server';
      payload = { page: 'Connector registration', view };
      const base =
        segments[2] === 'new'
          ? '/customize/connectors/new'
          : '/customize/connectors/:installation/:server/edit';
      route = step ? `${base}/${step}` : base;
      break;
    }

    // An organization's connector's edit, the same wizard's steps under its
    // own address (`…/-/<namespace>/<server>/edit[/<step>]`): the same page
    // and views as any edit's.
    case segments[0] === 'customize' &&
      segments[1] === 'connectors' &&
      segments[3] === ORGANIZATION_CONNECTOR_SEGMENT &&
      segments[6] === 'edit' &&
      (segments.length === 7 ||
        (segments.length === 8 &&
          (segments[7] === 'sign-in' || segments[7] === 'test'))): {
      const step = segments[7] as 'sign-in' | 'test' | undefined;
      payload = {
        page: 'Connector registration',
        view: step ? CONNECTOR_WIZARD_STEP_VIEWS[step] : 'server',
      };
      const base = `/customize/connectors/:installation/${ORGANIZATION_CONNECTOR_SEGMENT}/:namespace/:server/edit`;
      route = step ? `${base}/${step}` : base;
      break;
    }

    // A tool's page beneath its connector, in either address form
    // (`CONNECTOR_ADDRESSES`), with its tab as the view (never its name). Its
    // tabs are a closed set; any other address under it only redirects to
    // Overview, so that momentary view is a 'redirect'.
    case connector?.rest[0] === 'tools' && connector.rest.length >= 2: {
      const tab = connector!.rest.slice(2).join('/');
      const tabs = toolTabs(connector!.key);
      let view = 'redirect';
      if (tab === '') {
        view = 'overview';
      } else if (tabs.has(tab)) {
        view = tab;
      }
      payload = { page: 'Connector tool', view };
      route = tabRoute(`${connector!.base}/tools/:tool`, tab, tabs);
      break;
    }

    // A connector's page, in either address form (`CONNECTOR_ADDRESSES`),
    // with its tab as the view: Tools, the index, by name. Two segments at
    // least, so the list's retired sub-tabs (one) never reach it.
    case connector !== undefined: {
      const tab = connector!.rest.join('/');
      let view = 'redirect';
      if (tab === '') {
        view = 'tools';
      } else if (CONNECTOR_TABS.has(tab)) {
        view = tab;
      }
      payload = { page: 'Connector', view };
      route = tabRoute(connector!.base, tab, CONNECTOR_TABS);
      break;
    }

    // A workflow's page, `/customize/workflows/<installation>/<name>`, with
    // its tab as the view (never its name). Its tabs are a closed set; any
    // other address under it only redirects to Overview, so that momentary
    // view is a 'redirect' rather than a second Overview visit.
    case /^\/customize\/workflows\/[^/]+\/[^/]+(\/.*)?$/.test(pathname): {
      const tab = segments.slice(4).join('/');
      let view = 'redirect';
      if (tab === '') {
        view = 'overview';
      } else if (WORKFLOW_TABS.has(tab)) {
        view = tab;
      }
      payload = { page: 'Workflow', view };
      route = tabRoute(
        '/customize/workflows/:installation/:name',
        tab,
        WORKFLOW_TABS,
      );
      break;
    }

    // Connecting a model, under the name its old address carried.
    case pathname === '/customize/models/new':
      payload = { page: 'Models', view: 'new' };
      route = '/customize/models/new';
      break;

    // Model hosting's create flows, each a page of its own under the view it
    // adds to: `…/models/hosting/{serve,import,pull,add-backend}` and
    // `…/models/hosting/capacity/add-pool`. One page each, so a flow is
    // counted apart from the view it was opened on. A fixed path each.
    case /^\/customize\/models\/hosting\/(serve|import|pull|add-backend|capacity\/add-pool)$/.test(
      pathname,
    ):
      payload = { page: HOSTING_FLOW_PAGES[segments[segments.length - 1]] };
      route = pathname;
      break;

    // Model hosting's views, under the Models page's names: Running models,
    // the bare `hosting`, is `serving` as it was. Any other address only
    // redirects to it.
    case /^\/customize\/models\/hosting(\/.*)?$/.test(pathname): {
      const view = segments.slice(3).join('/');
      if (Object.hasOwn(HOSTING_VIEWS, view)) {
        payload = { page: 'Models', view: HOSTING_VIEWS[view] };
        route = `/customize/models/hosting${view ? `/${view}` : ''}`;
      } else {
        payload = { page: 'Models', view: 'redirect' };
        route = '/customize/models/hosting/*';
      }
      break;
    }

    // Editing one model, `…/models/<installation>/<namespace>/<name>/edit`.
    // One page, the model in no attribute. Above the model page, which
    // would read `edit` as an unknown tab.
    case /^\/customize\/models\/[^/]+\/[^/]+\/[^/]+\/edit$/.test(pathname):
      payload = { page: 'Model edit' };
      route = '/customize/models/:installation/:namespace/:name/edit';
      break;

    // One model: `/customize/models/<installation>/<namespace>/<name>`,
    // optionally followed by one of its tabs. One page, the model in no
    // attribute: `path` has it as placeholders. The tab goes in `view`, a
    // closed set; Overview, the index, carries none, so the `Model detail`
    // numbers stay continuous across the split into tabs, and any other
    // address under the model's only redirects to Overview, so it reports
    // as a 'redirect' rather than a view named by free text from the URL.
    // Above the tab case, which would report it as the Models tab.
    case /^\/customize\/models\/[^/]+\/[^/]+\/[^/]+(\/.*)?$/.test(pathname): {
      const tab = segments.slice(5).join('/');
      if (tab === '') {
        payload = { page: 'Model detail' };
      } else {
        payload = {
          page: 'Model detail',
          view: MODEL_TABS.has(tab) ? tab : 'redirect',
        };
      }
      route = tabRoute(
        '/customize/models/:installation/:namespace/:name',
        tab,
        MODEL_TABS,
      );
      break;
    }

    // The workspace editor: creating one (`/customize/workspaces/new`) and
    // editing one (`…/workspaces/<installation>/<organization>/<name>/edit`),
    // and one workspace's page, whose segments name a workspace and stay out
    // of every attribute. Above the tab case, which would report them as the
    // Workspaces tab.
    case pathname === '/customize/workspaces/new':
      payload = { page: 'Create workspace' };
      route = '/customize/workspaces/new';
      break;

    case /^\/customize\/workspaces\/[^/]+\/[^/]+\/[^/]+\/edit$/.test(pathname):
      payload = { page: 'Edit workspace' };
      route = '/customize/workspaces/:installation/:organization/:name/edit';
      break;

    // One workspace's page (`…/workspaces/<installation>/<organization>/<name>`),
    // optionally followed by one of its tabs, the workspace in no attribute:
    // the tab goes in `view`, a closed set; Repositories, the index, carries
    // none.
    case /^\/customize\/workspaces\/[^/]+\/[^/]+\/[^/]+(\/.*)?$/.test(
      pathname,
    ): {
      const tab = segments.slice(5).join('/');
      payload =
        tab === ''
          ? { page: 'Workspace detail' }
          : {
              page: 'Workspace detail',
              view: WORKSPACE_TABS.has(tab) ? tab : 'redirect',
            };
      route = tabRoute(
        '/customize/workspaces/:installation/:organization/:name',
        tab,
        WORKSPACE_TABS,
      );
      break;
    }

    // The toolchain create flow (`/customize/toolchains/new`) and one
    // toolchain's page (`…/toolchains/<installation>/<name>`), whose segments
    // name a toolchain and stay out of every attribute. Above the tab case,
    // which would report them as the Toolchains tab.
    case pathname === '/customize/toolchains/new':
      payload = { page: 'Create toolchain' };
      route = '/customize/toolchains/new';
      break;

    case /^\/customize\/toolchains\/[^/]+\/[^/]+$/.test(pathname):
      payload = { page: 'Toolchain detail' };
      route = '/customize/toolchains/:installation/:name';
      break;

    // Blocked outgoing connections (`/customize/netpolicies/blocked`) and one
    // destination's page (`…/blocked/<installation>/<scheme>/<host>/<port>`),
    // whose segments name a host and stay out of every attribute. Above the
    // tab case, which would report them as the Network policies tab.
    case pathname === '/customize/netpolicies/blocked':
      payload = { page: 'Blocked connections' };
      route = '/customize/netpolicies/blocked';
      break;

    case /^\/customize\/netpolicies\/blocked\/[^/]+\/[^/]+\/[^/]+\/[^/]+$/.test(
      pathname,
    ):
      payload = { page: 'Blocked destination' };
      route =
        '/customize/netpolicies/blocked/:installation/:scheme/:host/:port';
      break;

    // A Customize tab, with the tab as the view. Only the known tabs: the
    // segment comes from the URL, and an unknown one redirects to the Agents tab.
    // The Connectors tab's retired sub-tabs (`/customize/connectors/<group>`)
    // only redirect to its list, so they report as `/customize/connectors/*`.
    case pathname.startsWith('/customize/'): {
      const [, tab] = segments;
      if (!CUSTOMIZE_TABS.has(tab)) {
        payload = { page: 'Customize' };
        route = '/customize/*';
      } else {
        payload = { page: 'Customize', view: tab };
        route =
          segments.length > 2 ? `/customize/${tab}/*` : `/customize/${tab}`;
      }
      break;
    }

    case pathname === '/installations':
      payload = { page: 'Installations index' };
      route = '/installations';
      break;

    case pathname === '/clusters':
      payload = { page: 'Clusters index' };
      route = '/clusters';
      break;

    // One cluster: `/clusters/<installation>/<namespace>/<name>`, optionally
    // followed by one of its tabs. The tab is the only attribute.
    case pathname.startsWith('/clusters/'): {
      if (segments.length >= 4) {
        const tab = segments.slice(4).join('/');
        payload = {
          page: 'Cluster details',
          tab: tabAttribute(tab, CLUSTER_TABS),
        };
        route = tabRoute(
          '/clusters/:installationName/:namespace/:name',
          tab,
          CLUSTER_TABS,
          { nested: true },
        );
      } else {
        payload = { page: 'Cluster details' };
        route = '/clusters/*';
      }
      break;
    }

    case pathname === '/deployments':
      payload = { page: 'Deployments index' };
      route = '/deployments';
      break;

    // One deployment: `/deployments/<installation>/<kind>/<namespace>/<name>`,
    // optionally followed by one of its tabs. The kind and the tab are the
    // only attributes, each from its closed set.
    case pathname.startsWith('/deployments/'): {
      if (segments.length >= 5) {
        const tab = segments.slice(5).join('/');
        payload = {
          page: 'Deployment details',
          deploymentKind: DEPLOYMENT_KINDS.has(segments[2])
            ? segments[2]
            : 'other',
          tab: tabAttribute(tab, DEPLOYMENT_TABS),
        };
        route = tabRoute(
          '/deployments/:installationName/:kind/:namespace/:name',
          tab,
          DEPLOYMENT_TABS,
          { nested: true },
        );
      } else {
        payload = { page: 'Deployment details' };
        route = '/deployments/*';
      }
      break;
    }

    case pathname === '/flux':
      payload = { page: 'Flux index' };
      route = '/flux';
      break;

    case pathname.startsWith('/flux/'): {
      const view = segments.slice(1).join('/');
      payload = {
        page: 'Flux',
        view: FLUX_VIEWS.has(view) ? view : 'other',
      };
      route = tabRoute('/flux', view, FLUX_VIEWS);
      break;
    }

    case pathname === '/ai-chat':
      payload = { page: 'AI Chat' };
      route = '/ai-chat';
      break;

    case pathname.startsWith('/ai-chat/'): {
      const view = segments.slice(1).join('/');
      payload = {
        page: 'AI Chat',
        view: AI_CHAT_VIEWS.has(view) ? view : 'other',
      };
      route = tabRoute('/ai-chat', view, AI_CHAT_VIEWS);
      break;
    }

    // The rail's Sessions: the list, and one session at
    // `/sessions/<installation>/<id>`. The session carries no `view`: those
    // segments are an installation name and an opaque session id, so
    // including them would emit a distinct page name per session — useless
    // as a metric, and it would record which installations a user reads.
    case pathname === '/sessions':
      payload = { page: 'Sessions index' };
      route = '/sessions';
      break;

    // A phone's Search, the ⌘K palette's search as a page.
    case pathname === '/find':
      payload = { page: 'Search' };
      route = '/find';
      break;

    case pathname.startsWith('/sessions/'):
      payload = { page: 'Session detail' };
      route =
        segments.length === 3
          ? '/sessions/:installation/:sessionId'
          : '/sessions/*';
      break;

    // The rail's Usage, with its view: Overview is the bare path and keeps
    // its name, `overview`, so the numbers stay continuous across the move
    // from `/agent-platform/usage/overview`. The views are a fixed, public
    // set; any other address only redirects to Overview.
    case pathname === '/usage' || pathname.startsWith('/usage/'): {
      const view = segments.slice(1).join('/');
      let usageView = 'redirect';
      if (view === '') {
        usageView = 'overview';
      } else if (USAGE_PATHS.has(view)) {
        usageView = USAGE_VIEWS[view];
      }
      payload = { page: 'Usage', view: usageView };
      route = tabRoute('/usage', view, USAGE_PATHS);
      break;
    }

    // Creating a cluster in the Platform section, a wizard:
    // `/platform/clusters/new[/review]`. Its step goes in `view`; an unknown
    // step redirects to the first. Before a cluster's page, whose
    // installation segment `new` is reserved for it.
    case pathname === '/platform/clusters/new' ||
      pathname.startsWith('/platform/clusters/new/'): {
      const step = segments.slice(3).join('/');
      let view = 'redirect';
      if (step === '') {
        view = 'clusters/new';
      } else if (NEW_CLUSTER_STEPS.has(step)) {
        view = `clusters/new/${step}`;
      }
      payload = { page: 'Platform', view };
      route = tabRoute('/platform/clusters/new', step, NEW_CLUSTER_STEPS);
      break;
    }

    // A cluster's page in the Platform section
    // (`/platform/clusters/<installation>/<namespace>/<name>`), its segments
    // in no attribute: its tab goes in `view`, a closed set; Overview, the
    // index, carries none.
    case /^\/platform\/clusters\/[^/]+\/[^/]+\/[^/]+(\/.*)?$/.test(pathname): {
      const tab = segments.slice(5).join('/');
      payload =
        tab === ''
          ? { page: 'Platform cluster' }
          : {
              page: 'Platform cluster',
              view: PLATFORM_CLUSTER_TABS.has(tab) ? tab : 'redirect',
            };
      route = tabRoute(
        '/platform/clusters/:installation/:namespace/:name',
        tab,
        PLATFORM_CLUSTER_TABS,
      );
      break;
    }

    // An environment's page in the Platform section
    // (`/platform/environments/<installation>`), the installation in no
    // attribute. Anything below it only redirects.
    case /^\/platform\/environments\/[^/]+(\/.*)?$/.test(pathname): {
      const rest = segments.slice(3).join('/');
      payload =
        rest === ''
          ? { page: 'Platform environment' }
          : { page: 'Platform environment', view: 'redirect' };
      route =
        rest === ''
          ? '/platform/environments/:installation'
          : '/platform/environments/:installation/*';
      break;
    }

    // The shell's Platform section, where a deployment turned it on: the
    // bare path redirects to its first tab, Clusters. Any other address
    // only redirects to it.
    case pathname === '/platform' || pathname.startsWith('/platform/'): {
      const tab = segments.slice(1).join('/');
      payload = {
        page: 'Platform',
        view: PLATFORM_TABS.has(tab) ? tab : 'redirect',
      };
      route = tabRoute('/platform', tab, PLATFORM_TABS);
      break;
    }

    // Deploying a catalog app in the Software section, a wizard:
    // `/software/apps/deploy[/<step>]`, the entity in the query string, in
    // no attribute. Its step goes in `view`; an unknown step redirects to
    // the first. Before an app's page, whose installation segment `deploy`
    // is reserved for it.
    case pathname === '/software/apps/deploy' ||
      pathname.startsWith('/software/apps/deploy/'): {
      const step = segments.slice(3).join('/');
      let view = 'redirect';
      if (step === '') {
        view = 'apps/deploy';
      } else if (DEPLOY_APP_STEPS.has(step)) {
        view = `apps/deploy/${step}`;
      }
      payload = { page: 'Software', view };
      route = tabRoute('/software/apps/deploy', step, DEPLOY_APP_STEPS);
      break;
    }

    // An app's page in the Software section: its kind, a fixed set, in the
    // route, the other segments in no attribute; its tab goes in `view`, a
    // closed set; Overview, the index, carries none.
    case /^\/software\/apps\/[^/]+\/(app|helmrelease)\/[^/]+\/[^/]+(\/.*)?$/.test(
      pathname,
    ) ||
      /^\/software\/apps\/[^/]+\/(deployment|statefulset|daemonset)\/[^/]+\/[^/]+\/[^/]+(\/.*)?$/.test(
        pathname,
      ): {
      const kind = segments[3];
      const isWorkload = SOFTWARE_WORKLOAD_KINDS.has(kind);
      const base = isWorkload
        ? `/software/apps/:installation/${kind}/:cluster/:namespace/:name`
        : `/software/apps/:installation/${kind}/:namespace/:name`;
      const tab = segments.slice(isWorkload ? 7 : 6).join('/');
      payload =
        tab === ''
          ? { page: 'Software app' }
          : {
              page: 'Software app',
              view: SOFTWARE_APP_TABS.has(tab) ? tab : 'redirect',
            };
      route = tabRoute(base, tab, SOFTWARE_APP_TABS);
      break;
    }

    // A catalog entity's page in the Software section: its kind in the
    // route where it is one of the catalog's own, the namespace and name in
    // no attribute; its tab goes in `view`, a closed set; Overview, the
    // index, carries none.
    case /^\/software\/catalog\/[^/]+\/[^/]+\/[^/]+(\/.*)?$/.test(pathname): {
      const kind = segments[2];
      const base = `/software/catalog/${CATALOG_KINDS.has(kind) ? kind : ':kind'}/:namespace/:name`;
      const tab = segments.slice(5).join('/');
      payload =
        tab === ''
          ? { page: 'Software catalog entity' }
          : {
              page: 'Software catalog entity',
              view: SOFTWARE_CATALOG_ENTITY_TABS.has(tab) ? tab : 'redirect',
            };
      route = tabRoute(base, tab, SOFTWARE_CATALOG_ENTITY_TABS);
      break;
    }

    // The shell's Software section, where a deployment turned it on: the
    // bare path redirects to its first tab, Apps. Any other address only
    // redirects to it.
    case pathname === '/software' || pathname.startsWith('/software/'): {
      const tab = segments.slice(1).join('/');
      payload = {
        page: 'Software',
        view: SOFTWARE_TABS.has(tab) ? tab : 'redirect',
      };
      route = tabRoute('/software', tab, SOFTWARE_TABS);
      break;
    }

    // The shell's Organizations: the list of the person's organizations (the
    // bare path) and one organization's page
    // (`/organizations/<installation>/<name>`), whose segments name
    // an organization and stay out of every attribute; its tab goes in
    // `view`, a closed set, Members, the index, carrying none. Any other
    // address only redirects to the list.
    case pathname === '/organizations':
      payload = { page: 'Organizations' };
      route = '/organizations';
      break;

    case /^\/organizations\/[^/]+\/[^/]+(\/.*)?$/.test(pathname): {
      const tab = segments.slice(3).join('/');
      payload =
        tab === ''
          ? { page: 'Organization detail' }
          : {
              page: 'Organization detail',
              view: ORGANIZATION_TABS.has(tab) ? tab : 'redirect',
            };
      route = tabRoute(
        '/organizations/:installation/:name',
        tab,
        ORGANIZATION_TABS,
      );
      break;
    }

    case pathname.startsWith('/organizations/'):
      payload = { page: 'Organizations redirect' };
      route = '/organizations/*';
      break;

    // The shell's minimal "Profile and settings" page: who is signed in, with
    // sign out — the rail's profile menu links here instead of the classic
    // `/settings`. The page has no sub-routes: anything below it renders
    // the same page, so it carries the same name.
    case pathname === '/profile' || pathname.startsWith('/profile/'):
      payload = { page: 'Profile' };
      route = segments.length > 1 ? '/profile/*' : '/profile';
      break;

    // The Agent Platform's old URL tree, which only redirects now, in one
    // hop, to its place under `/`, `/sessions`, `/usage`, `/profile` and
    // `/customize` (the app's `legacyAgentPlatformTarget`); the page the
    // visit lands on reports itself right after. One name and one route for
    // every old address, so a stale link neither counts as the page it
    // leads to nor brings its segments along — the names in them included.
    case pathname === '/agent-platform' ||
      pathname.startsWith('/agent-platform/'):
      payload = { page: 'Agent Platform redirect' };
      route = segments.length > 1 ? '/agent-platform/*' : '/agent-platform';
      break;

    // `/agents` and below, the older short path, redirect the same way.
    case pathname === '/agents' || pathname.startsWith('/agents/'):
      payload = { page: 'Agents redirect' };
      route = segments.length > 1 ? '/agents/*' : '/agents';
      break;

    case pathname === '/plans':
      payload = { page: 'Plans index' };
      route = '/plans';
      break;

    // One plan: `/plans/pr/<number>`. Deliberately carries no `view`: the only
    // varying segment is a pull request number, which would emit a distinct
    // page name per plan — useless as a metric.
    case pathname.startsWith('/plans/'):
      payload = { page: 'Plan detail' };
      route =
        segments[1] === 'pr' && segments.length === 3
          ? '/plans/pr/:number'
          : '/plans/*';
      break;

    // The Bot PRs page (`/bot-prs`): the team and the filters live in the
    // query string, which `pathname` never carries, so one page name covers
    // every team.
    case pathname === '/bot-prs':
      payload = { page: 'Bot PRs' };
      route = '/bot-prs';
      break;

    case pathname === '/roadmap':
      payload = { page: 'Roadmap index' };
      route = '/roadmap';
      break;

    // One roadmap item: `/roadmap/items/<id>`. No `view`, for the same reason
    // as Plan detail — the varying segment is an opaque item id.
    // Seen navigated to with no id while the board is still resolving: the
    // same route, its id empty.
    case pathname.startsWith('/roadmap/'):
      payload = { page: 'Roadmap item' };
      route =
        segments[1] === 'items' && segments.length <= 3
          ? '/roadmap/items/:id'
          : '/roadmap/*';
      break;

    // The Magazine page (`/product`): its tab, history window and knowledge
    // document live in the query string, so one page name covers them all.
    case pathname === '/product':
      payload = { page: 'Product magazine' };
      route = '/product';
      break;

    // Hive (`/hive`): one page name per tab, a bare `/hive` landing on Now.
    // The board's items and the plans' reviews are details without `view`,
    // like Roadmap item and Plan detail: the varying segment is an id.
    case pathname === '/hive' || pathname === '/hive/now':
      payload = { page: 'Hive now' };
      route = pathname;
      break;

    case pathname === '/hive/history':
      payload = { page: 'Hive history' };
      route = '/hive/history';
      break;

    case pathname === '/hive/roadmap':
      payload = { page: 'Hive roadmap' };
      route = '/hive/roadmap';
      break;

    case pathname.startsWith('/hive/roadmap/'):
      payload = { page: 'Hive roadmap item' };
      route =
        segments[2] === 'items' && segments.length === 4
          ? '/hive/roadmap/items/:id'
          : '/hive/roadmap/*';
      break;

    case pathname === '/hive/plans':
      payload = { page: 'Hive plans' };
      route = '/hive/plans';
      break;

    case pathname.startsWith('/hive/plans/'):
      payload = { page: 'Hive plan detail' };
      route =
        segments[2] === 'pr' && segments.length === 4
          ? '/hive/plans/pr/:number'
          : '/hive/plans/*';
      break;

    case pathname === '/hive/knowledge':
      payload = { page: 'Hive knowledge' };
      route = '/hive/knowledge';
      break;

    case pathname === '/hive/reviews':
      payload = { page: 'Hive reviews' };
      route = '/hive/reviews';
      break;

    // Backstage's API explorer (`/api-docs`), a list without sub-routes.
    case pathname === '/api-docs' || pathname.startsWith('/api-docs/'):
      payload = { page: 'API docs' };
      route = segments.length > 1 ? '/api-docs/*' : '/api-docs';
      break;

    // The Repositories page (`/repositories`) and its create form.
    case pathname === '/repositories':
      payload = { page: 'Repositories' };
      route = '/repositories';
      break;

    case pathname === '/repositories/create':
      payload = { page: 'Create repository' };
      route = '/repositories/create';
      break;

    case pathname.startsWith('/repositories/'):
      payload = { page: 'Repositories' };
      route = '/repositories/*';
      break;

    case pathname === '/metrics':
      payload = { page: 'Metrics' };
      route = '/metrics';
      break;

    case pathname === '/search':
      payload = { page: 'Search' };
      route = '/search';
      break;

    default:
      break;
  }

  // A page with no route is no page: never a named page whose `path` is
  // unknown, which the Sentry check for untracked page views would miss.
  if (route === UNKNOWN_ROUTE) {
    return { page: 'Unknown page', path: UNKNOWN_ROUTE };
  }
  return {
    ...payload,
    path: route,
  };
}
