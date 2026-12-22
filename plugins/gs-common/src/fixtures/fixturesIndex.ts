import { fixturePublicAgentsOf } from './builders';
import { WITHOUT_EGRESS_POLICIES } from './networkPolicyBuilders';
import { fixtureAppPath, onClusterName } from './appBuilders';
import { fixtureClusterNamespaceOf } from './clusterBuilders';
import { FIXTURE_INSTALLATIONS } from '../fixtureMode';
import { PLATFORM_OWNER_KEY } from '../organizationNamespace';
import { createFixtureDataSet, type FixtureDataSet } from './dataSet';
import {
  FIXTURE_SERVING_PRESETS,
  isUnlistedHostedModel,
  type FixtureHostedModel,
} from './hostingBuilders';

/**
 * The index of seeded states (docs/fixtures-index.md): per page, one row per
 * state an item of the base data set shows (its `shows` note), with the
 * item's name and the path that opens it. `yarn fixtures index` writes it,
 * formatted by Prettier; `fixturesIndex.test.ts` fails when the committed
 * file differs.
 */

/** One state on a page: what shows it, what it shows, where. */
export type FixtureIndexRow = {
  /** The item's name as the page lists it. */
  name: string;
  shows: string;
  /**
   * The path in the base scenario, without the host, unless it names
   * another with `?fixtures=`.
   */
  path: string;
};

/** A page of the index: its heading, its route and its rows. */
export type FixtureIndexPage = {
  title: string;
  /**
   * The route template, as the app mounts the page; absent for a group whose
   * rows each name the page that shows their state.
   */
  route?: string;
  rows: (data: FixtureDataSet) => FixtureIndexRow[];
};

/** The installations whose items a page can open: those the portal reaches. */
function reachable(data: FixtureDataSet): Set<string> {
  return new Set(
    data.installations
      .filter(installation => installation.state === 'reachable')
      .map(installation => installation.name),
  );
}

/**
 * The first item of each note, in the order of the list, from the
 * installations the portal reaches.
 */
function firstOfEachNote<T extends { installation: string; shows: string }>(
  data: FixtureDataSet,
  items: readonly T[],
  row: (item: T) => Omit<FixtureIndexRow, 'shows'>,
): FixtureIndexRow[] {
  const served = reachable(data);
  return firstOfEach(
    items.filter(item => served.has(item.installation)),
    row,
  );
}

/**
 * The first item of each note, in the order of the list, from every
 * installation: for a page whose items on an unreachable installation show
 * a state of their own.
 */
function firstOfEach<T extends { shows: string }>(
  items: readonly T[],
  row: (item: T) => Omit<FixtureIndexRow, 'shows'>,
): FixtureIndexRow[] {
  const rows = new Map<string, FixtureIndexRow>();
  for (const item of items) {
    if (!rows.has(item.shows)) {
      rows.set(item.shows, { ...row(item), shows: item.shows });
    }
  }
  return [...rows.values()];
}

/** Model hosting's address, scoped to one installation by its Environment selector. */
const HOSTING = '/customize/models/hosting';
const scoped = (path: string, installation: string) =>
  `${path}?installation=${installation}`;

/**
 * A hosted model as Running models names it: a KServe download by its
 * Hugging Face repository, anything else by its own name.
 */
function hostedModelName(data: FixtureDataSet, model: FixtureHostedModel) {
  const kserve = data.modelBackends.some(
    b =>
      b.installation === model.installation &&
      b.name === model.backend &&
      b.kind === 'kserve',
  );
  const download =
    model.state === 'downloading' || model.state === 'pullFailed';
  return (
    (kserve &&
      download &&
      FIXTURE_SERVING_PRESETS.find(p => p.name === model.preset)?.model) ||
    model.name
  );
}

/**
 * The states of a Software app's Routes tab, by the app (its name before a
 * workload cluster's prefix) whose namespace has them, in the first
 * installation unless another is named; `overview` for the line on its
 * Overview.
 */
const SOFTWARE_ROUTE_STATES: ReadonlyArray<{
  app: string;
  shows: string;
  installation?: string;
  overview?: boolean;
}> = [
  {
    app: 'checkout',
    shows:
      "Only its own route, matched by its backend Service: two hostnames, each a link that opens in a new tab, with its certificate; not checkout-worker's route in the same namespace.",
  },
  {
    app: 'checkout-worker',
    shows:
      "Only its own routes (hooks.…, callbacks.legacy.…), not checkout's, though both run in shop; callbacks' certificate is being issued (neutral, no alert).",
  },
  {
    app: 'checkout',
    installation: FIXTURE_INSTALLATIONS[1],
    shows:
      'A cluster whose metrics name no route backends: every route of shop, with the line above the table saying so; the one on a plain HTTP listener has no certificate.',
  },
  {
    app: 'shop-frontend',
    shows:
      'A chart that names its Deployment storefront, not after the release: the routes to the Services storefront, storefront-next and storefront-legacy.',
  },
  {
    app: 'payments-api',
    shows:
      'Two hostnames whose certificate expires in 5 days: a warning in their rows and above the table.',
  },
  {
    app: 'payments-api',
    overview: true,
    shows:
      "The Overview's Status panel: Routes, 2 hostnames (a link to the Routes tab) · 1 certificate expires in 5 days.",
  },
  {
    app: 'orders-db',
    shows: 'No routes in its namespace: a one-line empty state.',
  },
  {
    app: 'redis',
    shows:
      'The routes could not be read: a warning with the error and Copy error.',
  },
  {
    app: 'shipping-label-renderer-batch-processor-primary-eu',
    shows:
      'The routes were read but not their certificates: a warning with Copy error, the hostnames listed with a dash for the certificate.',
  },
];

/**
 * The pages of the index. An area whose items carry notes adds its page
 * here.
 */
export const FIXTURE_INDEX_PAGES: readonly FixtureIndexPage[] = [
  {
    title: 'Session',
    route: '/sessions/:installation/:sessionId',
    rows: data => {
      const rows = firstOfEachNote(data, data.sessions, session => ({
        name: session.title,
        path: `/sessions/${session.installation}/${session.id}`,
      }));
      // A send kagent does not take while the runtime comes back, on the
      // session whose runtime is suspended: send a message to see it.
      const suspended = data.sessions.find(
        session =>
          session.state === 'suspended' &&
          reachable(data).has(session.installation),
      );
      if (suspended) {
        const path = `/sessions/${suspended.installation}/${suspended.id}`;
        rows.push(
          {
            name: 'send-not-accepted',
            shows:
              "Send a message: kagent does not take it until its fourth try; the page says the agent's workspace is being restored and sends it again, then the turn runs.",
            path: `${path}?fixtures=send-not-accepted`,
          },
          {
            name: 'send-never-accepted',
            shows:
              'Send a message: kagent never takes it; after about 40 seconds of sending again the message is back in the box, with Send again.',
            path: `${path}?fixtures=send-never-accepted`,
          },
        );
      }
      // The same for an answer, on a session waiting on an approval.
      const approval = data.sessions.find(
        session =>
          session.turn === 'approval' &&
          reachable(data).has(session.installation),
      );
      if (approval) {
        const path = `/sessions/${approval.installation}/${approval.id}`;
        rows.push(
          {
            name: 'send-not-accepted (answer)',
            shows:
              "Allow the tool call: kagent does not take the answer until its fourth try; the card says the agent's workspace is being restored and sends it again.",
            path: `${path}?fixtures=send-not-accepted`,
          },
          {
            name: 'send-never-accepted (answer)',
            shows:
              'Allow the tool call: kagent never takes the answer; after about 40 seconds the card says the answer was not sent, with Send again.',
            path: `${path}?fixtures=send-never-accepted`,
          },
        );
      }
      return rows;
    },
  },
  {
    title: 'Agent',
    route: '/customize/agents/:installation/:namespace/:name',
    rows: data =>
      firstOfEachNote(
        data,
        [
          ...data.agents,
          ...data.installations.flatMap(installation =>
            fixturePublicAgentsOf(data.organizations, installation.name),
          ),
        ],
        agent => ({
          name: agent.displayName,
          path: `/customize/agents/${agent.installation}/${agent.namespace}/${agent.name}`,
        }),
      ),
  },
  {
    title: 'Connector',
    route: '/customize/connectors/:installation/:server',
    rows: data => [
      ...firstOfEachNote(data, data.connectors, connector => ({
        name: connector.displayName,
        path: `/customize/connectors/${connector.installation}/${connector.name}`,
      })),
      // A family's page is at its family's name, not an instance's.
      ...firstOfEachNote(data, data.connectorFamilies ?? [], connector => ({
        name: connector.displayName,
        path: `/customize/connectors/${connector.installation}/${connector.family ?? connector.name}`,
      })),
    ],
  },
  {
    title: "An organization's connector",
    // `-` marks the address of a connector outside muster's namespace.
    route: '/customize/connectors/:installation/-/:namespace/:server',
    rows: data =>
      firstOfEachNote(data, data.organizationConnectors, connector => ({
        name: connector.displayName,
        path: `/customize/connectors/${connector.installation}/-/${connector.namespace}/${connector.name}`,
      })),
  },
  {
    // Each policy opens the list filtered to its owner, on its installation.
    title: 'Network policies',
    route: '/customize/netpolicies',
    rows: data => [
      ...firstOfEachNote(data, data.egressPolicies, policy => ({
        name: `${policy.name} (${policy.ownerName})`,
        path: `/customize/netpolicies?installation=${policy.installation}&owner=${
          policy.organization ? policy.namespace : PLATFORM_OWNER_KEY
        }`,
      })),
      ...firstOfEachNote(data, data.egressReadFailures, failure => ({
        name: failure.ownerName,
        path: `/customize/netpolicies?installation=${failure.installation}`,
      })),
      {
        name: WITHOUT_EGRESS_POLICIES,
        shows:
          'agent-manager there does not support network policies: the list says so, never that there are none.',
        path: `/customize/netpolicies?installation=${WITHOUT_EGRESS_POLICIES}`,
      },
      {
        name: 'empty',
        shows:
          'Every read answered and no namespace has a network policy: No network policies.',
        path: '/customize/netpolicies?fixtures=empty',
      },
    ],
  },
  {
    // The egress gateway's refusals of each installation's first Sessions
    // (`egressRefusalSeries`); the list reads every installation in scope.
    title: 'Blocked outgoing connections',
    route: '/customize/netpolicies/blocked/:installation/:scheme/:host/:port',
    rows: data => {
      const installation = data.sessions.find(session =>
        reachable(data).has(session.installation),
      )?.installation;
      if (!installation) {
        return [];
      }
      const blocked = `/customize/netpolicies/blocked/${installation}`;
      return [
        {
          name: 'Blocked outgoing connections',
          shows:
            'One row per destination, most attempts first, with its Environment column, and tarragon (unreachable) named as not read; Network policies shows the notice with the count of the last 30 days and tarragon as not checked.',
          path: '/customize/netpolicies/blocked',
        },
        {
          name: 'https://registry.npmjs.org',
          shows:
            "Refused to three of your sessions and two of other people's, on two gateway pods, one restarted: each agent by display name with what allows it, an edit for the one on the platform Harness and a toolchain for the one on Claude Code, your sessions named, someone else's of an agent you can see by its id and agent, the one of an agent you cannot see counted.",
          path: `${blocked}/https/registry.npmjs.org/443`,
        },
        ...data.sessions
          .map(session => session.installation)
          .filter(
            (other, index, all) =>
              other !== installation &&
              reachable(data).has(other) &&
              all.indexOf(other) === index,
          )
          .slice(0, 1)
          .map(other => ({
            name: `https://registry.npmjs.org on ${other}`,
            shows:
              "Where kagent does not tell the person which agent other people's sessions run: they are counted, with no alert.",
            path: `/customize/netpolicies/blocked/${other}/https/registry.npmjs.org/443`,
          })),
        {
          name: 'tcp://db.example.internal:5432',
          shows:
            'Raw TCP refused 12 days ago, so in the last 30 days only: no egress setting can allow it.',
          path: `${blocked}/tcp/db.example.internal/5432?window=30d`,
        },
        {
          name: 'Unnamed host',
          shows: 'A host the gateway did not name (`host="other"`).',
          path: `${blocked}/https/-/-`,
        },
        {
          name: 'https://pypi.org',
          shows:
            'Refused only to sessions the gateway did not name: no agent and no session is known.',
          path: `${blocked}/https/pypi.org/443`,
        },
        {
          name: 'empty',
          shows:
            'No session, so no refusal: No blocked connections, and no notice on Network policies.',
          path: '/customize/netpolicies/blocked?fixtures=empty',
        },
      ];
    },
  },
  {
    title: 'Credentials',
    route: '/customize/credentials',
    rows: data => {
      const of = (state: string) =>
        data.models.find(model => model.state === state);
      const shared = of('organizationSharedKey');
      const missing = of('organizationIncomplete');
      return [
        ...(shared
          ? [
              {
                name: 'A key two models use',
                shows:
                  'One row for the Secret both models read, Used by both, Model references found, and Replace credential for the organization admin.',
                path: `/customize/credentials?installation=${shared.installation}&owner=${shared.namespace}`,
              },
              {
                name: 'Wiki connector credential',
                shows:
                  'The Wiki connector’s authorization key reference, resolved by Muster, with Replace credential for the organization admin.',
                path: `/customize/credentials?installation=${shared.installation}&owner=${shared.namespace}`,
              },
            ]
          : []),
        ...(missing
          ? [
              {
                name: 'A key no model finds',
                shows:
                  'The Incomplete model references a missing Secret. The row points to model configuration.',
                path: `/customize/credentials?installation=${missing.installation}&owner=${missing.namespace}`,
              },
            ]
          : []),
        {
          name: 'empty',
          shows:
            'No model, network policy or connector names a credential: No credentials yet, with Add a model.',
          path: '/customize/credentials?fixtures=empty',
        },
      ];
    },
  },
  {
    title: 'Workspace',
    route: '/customize/workspaces/:installation/:organization/:name',
    rows: data =>
      firstOfEachNote(data, data.workspaces, workspace => ({
        name: workspace.name,
        path: `/customize/workspaces/${workspace.installation}/${workspace.organization}/${workspace.name}`,
      })),
  },
  {
    title: 'Toolchain',
    route: '/customize/toolchains/:installation/:name',
    rows: data =>
      firstOfEachNote(data, data.toolchains, toolchain => {
        const shared =
          data.toolchains.filter(
            other =>
              other.installation === toolchain.installation &&
              other.name === toolchain.name,
          ).length > 1;
        return {
          name: toolchain.name,
          path: `/customize/toolchains/${toolchain.installation}/${toolchain.name}${
            shared ? `?source=${toolchain.source}` : ''
          }`,
        };
      }),
  },
  {
    title: 'Toolchain source',
    route: '/customize/toolchains',
    rows: data =>
      firstOfEachNote(data, data.toolchainSources, source => ({
        name: source.repository,
        path: '/customize/toolchains',
      })),
  },
  {
    title: 'Workflow',
    route: '/customize/workflows/:installation/:name',
    rows: data =>
      firstOfEachNote(data, data.workflows, workflow => ({
        name: workflow.name,
        path: `/customize/workflows/${workflow.installation}/${workflow.name}`,
      })),
  },
  {
    title: 'Cluster',
    route: '/platform/clusters/:installation/:namespace/:name',
    rows: data =>
      firstOfEachNote(data, data.clusters, cluster => ({
        name: cluster.name,
        path: `/platform/clusters/${cluster.installation}/${fixtureClusterNamespaceOf(cluster)}/${cluster.name}`,
      })),
  },
  {
    // Each state is an app's page, which its row in the list opens.
    title: 'Software app',
    route: '/software/apps/:installation/:kind/[:cluster/]:namespace/:name',
    rows: data => [
      ...firstOfEachNote(data, data.apps, app => ({
        name: app.name,
        path: fixtureAppPath(app),
      })),
      {
        name: 'gone',
        shows:
          'An address that names no App: No App gone in meadow, with Back to apps.',
        path: '/software/apps/meadow/app/giantswarm/gone',
      },
      {
        name: 'nowhere',
        shows:
          'An environment the portal does not know: No environment, with Back to apps.',
        path: '/software/apps/nowhere/app/giantswarm/kyverno',
      },
      {
        name: 'error',
        shows:
          'Every read fails: Could not read kyverno, with Try again and Back to apps.',
        path: '/software/apps/meadow/app/giantswarm/kyverno?fixtures=error',
      },
    ],
  },
  {
    // Each state is an app's Routes tab: the HTTPRoutes of the namespace it
    // runs in on its cluster (`gatewayApiSeries` in gs-common), the
    // environment's first.
    title: 'Software app routes',
    route:
      '/software/apps/:installation/:kind/[:cluster/]:namespace/:name/routes',
    rows: data =>
      SOFTWARE_ROUTE_STATES.flatMap(
        ({ app: name, shows, installation, overview }) => {
          const app = data.apps.find(
            candidate =>
              candidate.installation ===
                (installation ?? FIXTURE_INSTALLATIONS[0]) &&
              (candidate.name === name ||
                candidate.name === onClusterName(candidate.cluster, name)),
          );
          return app
            ? [
                {
                  name: app.name,
                  shows,
                  path: overview
                    ? fixtureAppPath(app)
                    : `${fixtureAppPath(app)}/routes`,
                },
              ]
            : [];
        },
      ),
  },
  {
    // Each state is a row of the list, found by its kind and its name in
    // the search, both kept in the address.
    title: 'Software catalog',
    route: '/software/catalog',
    rows: data =>
      firstOfEach(
        data.catalogEntities.flatMap(entity =>
          entity.shows ? [{ ...entity, shows: entity.shows }] : [],
        ),
        entity => ({
          name: entity.name,
          path: `/software/catalog?kind=${entity.kind.toLowerCase()}&q=${entity.name}`,
        }),
      ),
  },
  {
    // An entity's page, kind first, the namespace always.
    title: 'Software catalog entity',
    route: '/software/catalog/:kind/:namespace/:name',
    rows: data => [
      ...data.catalogEntities.flatMap(entity =>
        entity.pageShows
          ? [
              {
                name: entity.name,
                shows: entity.pageShows,
                path: `/software/catalog/${entity.kind.toLowerCase()}/${entity.namespace}/${entity.name}`,
              },
            ]
          : [],
      ),
      {
        name: 'gone',
        shows:
          'An address that names no entity: No component gone in namespace default, with Back to catalog.',
        path: '/software/catalog/component/default/gone',
      },
      {
        name: 'error',
        shows:
          'The read of the entity fails: Could not read payments-api, with Try again and Back to catalog.',
        path: '/software/catalog/component/default/payments-api?fixtures=error',
      },
      {
        name: 'sign-in-needed',
        shows:
          'Not signed in to cluster-manager on meadow: Deploy shows all the same; the flow’s Version step offers the sign-in, then lists the versions.',
        path: '/software/catalog/component/platform/metrics-exporter?fixtures=sign-in-needed',
      },
    ],
  },
  {
    // The Deployments tab of an entity tagged `helmchart`: the rows of the
    // Software Apps list that deploy one of its charts.
    title: 'Software catalog entity: Deployments',
    route: '/software/catalog/:kind/:namespace/:name/deployments',
    rows: data => [
      ...data.catalogEntities.flatMap(entity =>
        entity.deploymentsShows
          ? [
              {
                name: entity.name,
                shows: entity.deploymentsShows,
                path: `/software/catalog/${entity.kind.toLowerCase()}/${entity.namespace}/${entity.name}/deployments`,
              },
            ]
          : [],
      ),
      {
        name: 'kubernetes-partial',
        shows:
          'Partly read: tarragon’s apps cannot be read, so a warning names it above the rows meadow and fennel have.',
        path: '/software/catalog/component/default/observability-charts/deployments?fixtures=kubernetes-partial',
      },
      {
        name: 'kubernetes-partial',
        shows:
          'Nothing found, but tarragon did not answer: the warning naming it, then Not found in what could be read, and no count on the tab.',
        path: '/software/catalog/component/platform/metrics-exporter/deployments?fixtures=kubernetes-partial',
      },
      {
        name: 'kubernetes-error',
        shows:
          'No environment’s apps can be read: Could not read your apps, naming every environment, with Try again.',
        path: '/software/catalog/component/default/ingress-chart/deployments?fixtures=kubernetes-error',
      },
    ],
  },
  {
    // What the person may do on the list, by scenario: Create organization
    // follows their right to create an `Organization`.
    title: 'Organizations',
    route: '/organizations',
    rows: () => [
      {
        name: 'base',
        shows:
          'You may create organizations: Create organization, which offers every environment that answered.',
        path: '/organizations',
      },
      {
        name: 'no-org-create',
        shows:
          'You may create no organization (no agent-platform:organizations-admin): no Create organization.',
        path: '/organizations?fixtures=no-org-create',
      },
    ],
  },
  {
    title: 'Organization',
    route: '/organizations/:installation/:name',
    rows: data =>
      firstOfEach(data.organizations, organization => ({
        name: organization.displayName,
        path: `/organizations/${organization.installation}/${organization.name}`,
      })),
  },
  {
    // An installation has no page of its own in fixture mode: each row opens
    // the page where its state shows.
    title: 'Installations',
    rows: data =>
      data.installations
        .filter(installation =>
          (FIXTURE_INSTALLATIONS as readonly string[]).includes(
            installation.name,
          ),
        )
        .map(installation => ({
          name: installation.name,
          shows: installation.shows,
          path:
            installation.state === 'reachable'
              ? `/customize/connectors?installation=${installation.name}`
              : '/organizations',
        })),
  },
  {
    title: 'Model',
    route: '/customize/models/:installation/:namespace/:name',
    // The model pages read the ModelConfigs from the cluster, so a model of
    // an installation whose muster the portal cannot reach opens too.
    rows: data =>
      firstOfEach(data.models, model => ({
        name: model.displayName ?? model.name,
        path: `/customize/models/${model.installation}/${model.namespace}/${model.name}`,
      })),
  },
  {
    title: 'Usage',
    route: '/usage/cost',
    // The Organization filter offers a removed organization's namespace
    // where the window reaches back to its spend: Cost, over the default 30
    // days.
    rows: data =>
      firstOfEachNote(data, data.removedNamespaces, removed => ({
        name: removed.namespace,
        path: scoped('/usage/cost', removed.installation),
      })),
  },
  {
    title: 'Model hosting: Running models',
    route: HOSTING,
    rows: data => [
      ...firstOfEachNote(data, data.modelBackends, backend => ({
        name: backend.kind === 'kserve' ? 'KServe' : 'Ollama',
        path: scoped(HOSTING, backend.installation),
      })),
      ...firstOfEachNote(
        data,
        data.hostedModels.filter(m => !isUnlistedHostedModel(m)),
        model => ({
          name: hostedModelName(data, model),
          path: scoped(HOSTING, model.installation),
        }),
      ),
    ],
  },
  {
    title: 'Model hosting: GPU pools',
    route: `${HOSTING}/capacity`,
    rows: data =>
      firstOfEachNote(data, data.gpuPools, pool => ({
        name: pool.name,
        path: scoped(`${HOSTING}/capacity`, pool.installation),
      })),
  },
  {
    title: 'Model hosting: Model cache',
    route: `${HOSTING}/cache`,
    rows: data => [
      ...firstOfEachNote(data, data.gpuClusters, cluster => ({
        name: cluster.name,
        path: scoped(`${HOSTING}/cache`, cluster.installation),
      })),
      ...firstOfEachNote(data, data.cacheClaims, claim => ({
        name: claim.name,
        path: scoped(`${HOSTING}/cache`, claim.installation),
      })),
    ],
  },
];

/** A markdown table cell: on one line, its pipes escaped. */
export function tableCell(text: string): string {
  return text.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
}

/**
 * A markdown table, unpadded: Prettier pads its columns by the text's
 * display width, which `yarn fixtures index` leaves to it.
 */
function table(header: string[], rows: string[][]): string[] {
  const line = (row: string[]) => `| ${row.map(tableCell).join(' | ')} |`;
  return [
    line(header),
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map(line),
  ];
}

/**
 * The index's markdown, from the base data set unless another is given, as
 * Prettier reads it: `yarn fixtures index` writes it through Prettier.
 */
export function fixturesIndexMarkdown(
  data: FixtureDataSet = createFixtureDataSet(),
  pages: readonly FixtureIndexPage[] = FIXTURE_INDEX_PAGES,
): string {
  const lines = [
    '<!-- Generated by `yarn fixtures index` from the `shows` notes of the fixture data set. Do not edit it by hand: change the note and regenerate. -->',
    '',
    '# Fixture mode: seeded states',
    '',
    "Where fixture mode's base data set shows each state, by page: the item's name, what it shows and its path. Add the path to the URL `yarn fixtures start` prints. How the index is made and how to add a note: [`fixtures.md`](fixtures.md#the-index-of-seeded-states).",
  ];
  for (const page of pages) {
    lines.push(
      '',
      `## ${page.title}`,
      '',
      ...(page.route ? [`\`${page.route}\``, ''] : []),
      ...table(
        ['Name', 'Shows', 'Path'],
        page.rows(data).map(row => [row.name, row.shows, `\`${row.path}\``]),
      ),
    );
  }
  return `${lines.join('\n')}\n`;
}
