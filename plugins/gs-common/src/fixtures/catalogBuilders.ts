import { fitName, MAX_NAME_LENGTH } from './names';

/**
 * One entity of the software catalog, as the Software section's Catalog
 * list (and the classic `/catalog`) reads it. Plain fields: the app's
 * fixture catalog API makes Backstage entities of them, with the `ownedBy`
 * relation the catalog backend would add.
 */
export type FixtureCatalogEntity = {
  kind: string;
  namespace: string;
  name: string;
  title?: string;
  description?: string;
  /** `spec.type`. */
  type?: string;
  /**
   * `spec.owner`, an entity reference: a group's name alone (in the
   * entity's namespace), `<namespace>/<name>`, or `user:<name>`.
   */
  owner?: string;
  lifecycle?: string;
  tags: string[];
  /**
   * The references its spec names, resolved like the owner (the name alone
   * is in the entity's namespace, of the kind the field implies): the
   * fixture catalog API makes the relations of them the catalog backend
   * would add, both ways. A reference may name an entity the catalog does
   * not hold, as a YAML file may.
   */
  /** `spec.system` of a Component, an API or a Resource. */
  system?: string;
  /** `spec.domain` of a System. */
  domain?: string;
  /** `spec.subdomainOf` of a Domain. */
  subdomainOf?: string;
  /** `spec.subcomponentOf` of a Component. */
  subcomponentOf?: string;
  /** `spec.providesApis` of a Component. */
  providesApis?: string[];
  /** `spec.consumesApis` of a Component. */
  consumesApis?: string[];
  /** `spec.dependsOn` of a Component or a Resource: `kind:name` each. */
  dependsOn?: string[];
  /** `spec.parent` of a Group. */
  parent?: string;
  /** `spec.memberOf` of a User. */
  memberOf?: string[];
  /** `spec.profile.email` of a Group or a User. */
  email?: string;
  /** `metadata.links`. */
  links?: { url: string; title: string; icon?: string }[];
  /** `metadata.annotations`. */
  annotations?: Record<string, string>;
  /** `spec.definition` of an API. */
  definition?: string;
  /** The titles of a Template's `spec.parameters` steps. */
  steps?: string[];
  /** Errors the catalog reports for it (`status.items`). */
  errors?: string[];
  /** One sentence, for the fixtures index, on the entities that show a state. */
  shows?: string;
  /**
   * One sentence, for the fixtures index, on the state an entity's own page
   * shows.
   */
  pageShows?: string;
  /**
   * One sentence, for the fixtures index, on the state the Deployments tab
   * of an entity tagged `helmchart` shows.
   */
  deploymentsShows?: string;
};

/**
 * The tag that gives an entity its Deployments tab, as the classic page's
 * filter (`isEntityHelmChartTagged`): kept as it is where long names make
 * the other tags long, so the tab stays.
 */
const HELM_CHART_TAG = 'helmchart';

/**
 * The tag that offers Deploy on an entity's page in the Software section,
 * kept as it is where long names make the other tags long, as the classic
 * catalog's Deploy card keys on it.
 */
const DEPLOYABLE_TAG = 'helmchart-deployable';

/**
 * The name of a resource some entities depend on that the fixture catalog
 * API refuses to read: a read of related entities that names it fails, so
 * an entity's page shows its relations without them (a partial read).
 */
export const UNREADABLE_CATALOG_ENTITY = 'ledger-archive';

/** A template's annotations, less the Helm charts it is of. */
function withoutHelmCharts(
  template: Template,
): Record<string, string> | undefined {
  if (!template.annotations) {
    return undefined;
  }
  const { 'giantswarm.io/helmcharts': _charts, ...rest } = template.annotations;
  return rest;
}

/** A source repository's annotations, for the entities that have one. */
function repositoryAnnotations(repository: string): Record<string, string> {
  return {
    'github.com/project-slug': `example/${repository}`,
    'backstage.io/source-location': `url:https://github.com/example/${repository}/tree/main/`,
    'backstage.io/edit-url': `https://github.com/example/${repository}/edit/main/catalog-info.yaml`,
  };
}

const PAYMENTS_OPENAPI = `openapi: 3.0.0
info:
  title: Payments REST API
  version: 1.4.0
paths:
  /payments:
    post:
      summary: Take a card payment
      responses:
        '201':
          description: The payment was taken.
  /payments/{id}/refunds:
    post:
      summary: Refund a payment
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        '201':
          description: The refund was made.
`;

const ORDERS_ASYNCAPI = `asyncapi: 2.6.0
info:
  title: Orders events
  version: 2.0.0
channels:
  orders.placed:
    subscribe:
      message:
        payload:
          type: object
          properties:
            orderId:
              type: string
`;

const RECOMMENDATIONS_PROTO = `syntax = "proto3";

package recommendations.v1;

service Recommendations {
  rpc Suggest (SuggestRequest) returns (SuggestResponse);
}

message SuggestRequest {
  string customer_id = 1;
}

message SuggestResponse {
  repeated string product_ids = 1;
}
`;

export type FixtureCatalogSettings = {
  /**
   * How many components and APIs: the base set's repeated with a number
   * where there are more; 0 leaves the catalog empty, groups and users too.
   */
  catalog?: { count?: number; nameLength?: number };
};

type Template = Omit<FixtureCatalogEntity, 'namespace'> & {
  namespace?: string;
};

/** The owners: groups, and users that own a few things themselves. */
const OWNERS: Template[] = [
  {
    kind: 'Group',
    name: 'team-alder',
    title: 'Team Alder',
    type: 'team',
    parent: 'platform',
    email: 'team-alder@example.com',
    tags: [],
  },
  {
    kind: 'Group',
    name: 'team-birch',
    title: 'Team Birch',
    type: 'team',
    parent: 'platform',
    email: 'team-birch@example.com',
    tags: [],
  },
  {
    kind: 'Group',
    name: 'team-cedar',
    title: 'Team Cedar',
    type: 'team',
    parent: 'platform',
    email: 'team-cedar@example.com',
    tags: [],
  },
  {
    kind: 'Group',
    name: 'team-hazel',
    title: 'Team Hazel',
    type: 'team',
    parent: 'platform',
    email: 'team-hazel@example.com',
    tags: [],
  },
  {
    kind: 'Group',
    name: 'platform',
    title: 'Platform',
    description: 'Every team that runs the platform.',
    type: 'department',
    email: 'platform@example.com',
    links: [
      { url: 'https://chat.example.com/platform', title: 'Chat channel' },
    ],
    tags: [],
    shows: 'A group, an owner the Owner filter offers.',
    pageShows:
      'A department: its subgroups, no members of its own, and what it owns.',
  },
  {
    kind: 'User',
    name: 'fern',
    title: 'Fern',
    memberOf: ['team-alder', 'team-birch'],
    email: 'fern@example.com',
    tags: [],
    pageShows: 'A person in two teams who owns a component and an API.',
  },
  {
    kind: 'User',
    name: 'sorrel',
    title: 'Sorrel',
    memberOf: ['team-hazel'],
    email: 'sorrel@example.com',
    tags: [],
  },
];

/** The structure the components and APIs belong to. */
const STRUCTURE: Template[] = [
  {
    kind: 'Domain',
    name: 'payments',
    title: 'Payments',
    description: 'Taking and refunding payments.',
    owner: 'team-alder',
    tags: [],
    pageShows: 'A domain: its system and its subdomain.',
  },
  {
    kind: 'Domain',
    name: 'observability',
    description: 'Metrics, logs and traces of every environment.',
    owner: 'platform',
    subdomainOf: 'payments',
    tags: [],
  },
  {
    kind: 'System',
    name: 'checkout',
    title: 'Checkout',
    description: 'The shop’s checkout, from cart to receipt.',
    owner: 'team-alder',
    domain: 'payments',
    tags: [],
    pageShows:
      'A system: its components, resources and APIs, and the Graph tab.',
  },
  {
    kind: 'System',
    name: 'monitoring',
    description: 'Collects and alerts on the platform’s metrics.',
    owner: 'team-hazel',
    domain: 'observability',
    tags: ['observability'],
  },
  {
    kind: 'Resource',
    name: 'orders-db',
    description: 'The orders database.',
    type: 'database',
    owner: 'team-alder',
    lifecycle: 'production',
    system: 'checkout',
    links: [
      {
        url: 'https://grafana.example.com/d/orders-db',
        title: 'Dashboard',
        icon: 'dashboard',
      },
    ],
    tags: ['postgres'],
    pageShows: 'A resource: its system and the components that depend on it.',
  },
  {
    kind: 'Resource',
    name: 'artifacts-bucket',
    description: 'Build artifacts, kept for 90 days.',
    type: 's3-bucket',
    owner: 'team-cedar',
    lifecycle: 'production',
    tags: ['aws'],
  },
  {
    kind: 'Resource',
    name: 'events-topic',
    type: 'kafka-topic',
    owner: 'team-birch',
    lifecycle: 'experimental',
    system: 'checkout',
    tags: ['kafka'],
  },
  {
    kind: 'Template',
    name: 'go-service',
    title: 'Go service',
    description: 'A Go service with its Helm chart and CI.',
    type: 'service',
    owner: 'platform',
    steps: ['Name and owner', 'Repository', 'Helm chart'],
    annotations: repositoryAnnotations('templates'),
    tags: ['go', 'helm'],
    pageShows: 'A template: the steps it asks for, and Use template.',
  },
  {
    kind: 'Template',
    name: 'static-website',
    title: 'Static website',
    description: 'A website served from a bucket.',
    type: 'website',
    owner: 'platform',
    steps: ['Name and owner', 'Bucket'],
    tags: ['frontend'],
  },
];

/**
 * The components and APIs, every type, owner, lifecycle and tag the
 * filters offer among them, repeated with a number for a larger catalog.
 */
const TEMPLATES: Template[] = [
  {
    kind: 'Component',
    name: 'payments-api',
    title: 'Payments API',
    description: 'Takes card payments and refunds them.',
    type: 'service',
    owner: 'team-alder',
    lifecycle: 'production',
    system: 'checkout',
    providesApis: ['payments-openapi'],
    dependsOn: ['resource:orders-db', 'resource:payments-cache'],
    links: [
      {
        url: 'https://runbooks.example.com/payments-api',
        title: 'Runbook',
        icon: 'docs',
      },
      {
        url: 'https://grafana.example.com/d/payments-api',
        title: 'Dashboard',
        icon: 'dashboard',
      },
    ],
    annotations: {
      ...repositoryAnnotations('payments-api'),
      // The Software app payments-api, a workload Mimir reports, is of it.
      'giantswarm.io/helmcharts': 'gsoci.azurecr.io/charts/payments-api',
    },
    tags: ['go', 'grpc', HELM_CHART_TAG],
    shows: 'A component with a title, its name under it.',
    pageShows:
      'A component with a system, an API it provides, links, a source repository, and a dependency the catalog does not hold (payments-cache).',
    deploymentsShows:
      'One chart deployed only as workloads Mimir reports, matched by their name: a row per environment.',
  },
  {
    kind: 'Component',
    name: 'checkout-web',
    title: 'Checkout',
    description: 'The checkout pages of the shop.',
    type: 'website',
    owner: 'team-alder',
    lifecycle: 'production',
    system: 'checkout',
    consumesApis: ['payments-openapi'],
    dependsOn: ['component:payments-api'],
    annotations: repositoryAnnotations('checkout-web'),
    tags: ['typescript', 'frontend'],
  },
  {
    kind: 'Component',
    name: 'orders',
    description:
      'Keeps the orders of the shop, from the moment one is placed until it is delivered or refunded, and tells the warehouse what to pack.',
    type: 'service',
    owner: 'team-birch',
    lifecycle: 'production',
    system: 'checkout',
    providesApis: ['orders-events'],
    dependsOn: [
      'resource:orders-db',
      'resource:events-topic',
      `resource:${UNREADABLE_CATALOG_ENTITY}`,
    ],
    tags: ['go', 'kafka', 'postgres'],
    shows: 'A component with a description too long for its cell.',
    pageShows:
      'A partial read: one of the entities it depends on cannot be read, so its relations show without links and a warning says why.',
  },
  {
    kind: 'Component',
    name: 'legacy-billing',
    description: 'Bills the customers of the old shop.',
    type: 'service',
    owner: 'team-birch',
    lifecycle: 'deprecated',
    tags: ['java'],
    errors: [
      'Policy check failed for component:default/legacy-billing; caused by Error: "spec.owner" is required in catalog-info.yaml',
    ],
    shows: 'A deprecated component.',
    pageShows:
      'A deprecated component the catalog reports an error for: Troubleshoot with AI.',
  },
  {
    kind: 'Component',
    name: 'design-system',
    title: 'Design system',
    description: 'The shop’s components and styles.',
    type: 'library',
    owner: 'team-cedar',
    lifecycle: 'production',
    tags: [
      'typescript',
      'frontend',
      'react',
      'storybook',
      'accessibility',
      'design-tokens',
      'css',
    ],
    shows: 'A component with more tags than fit its cell.',
  },
  {
    kind: 'Component',
    name: 'recommendations',
    description: 'Suggests products from what a customer looked at.',
    type: 'service',
    owner: 'user:fern',
    lifecycle: 'experimental',
    providesApis: ['recommendations-grpc'],
    consumesApis: ['orders-events'],
    tags: ['python'],
    shows: 'An experimental component a user owns.',
  },
  {
    kind: 'Component',
    name: 'metrics-exporter',
    description: 'Exports the platform’s metrics to Prometheus.',
    type: 'service',
    // Its owner in default, named with the namespace: in its own
    // namespace the name alone would be a group there.
    owner: 'default/team-hazel',
    lifecycle: 'production',
    namespace: 'platform',
    system: 'default/monitoring',
    // A chart no fixture app installs: its Deployments tab has no row.
    annotations: {
      'giantswarm.io/helmcharts':
        'gsoci.azurecr.io/charts/giantswarm/metrics-exporter',
    },
    tags: ['go', 'observability', HELM_CHART_TAG, DEPLOYABLE_TAG],
    shows: 'A component in a namespace other than default.',
    deploymentsShows:
      'A chart no environment runs: Not deployed, with the chart named.',
    pageShows:
      'Deploy in the header: one chart with a values schema, pre-releases to include, meadow and tarragon to deploy to (fennel’s cluster-manager deploys no apps).',
  },
  {
    kind: 'Component',
    name: 'alert-router',
    type: 'service',
    // Its owner in default, named with the namespace: in its own
    // namespace the name alone would be a group there.
    owner: 'default/team-hazel',
    lifecycle: 'production',
    namespace: 'platform',
    subcomponentOf: 'metrics-exporter',
    tags: ['observability'],
    shows: 'A component without a description.',
    pageShows: 'A subcomponent, in a namespace other than default.',
  },
  {
    kind: 'Component',
    name: 'ingress-chart',
    description: 'The Helm chart of the ingress controller.',
    type: 'helm-chart',
    // The chart the App thyme-juniper-ingress-nginx installs.
    annotations: {
      'giantswarm.io/helmcharts':
        'gsoci.azurecr.io/charts/giantswarm/ingress-nginx',
    },
    owner: 'team-cedar',
    lifecycle: 'production',
    tags: ['helm', HELM_CHART_TAG, DEPLOYABLE_TAG],
    pageShows:
      'Deploy of a chart that ships no values schema: the review says the values were checked as YAML only.',
    deploymentsShows:
      'One chart an App installs on a workload cluster of each environment, its upgrade pending: a row each, which opens the app’s page.',
  },
  {
    kind: 'Component',
    name: 'observability-charts',
    title: 'Observability charts',
    description: 'The Helm charts of the platform’s logs, metrics and probes.',
    type: 'helm-chart',
    // The charts of the HelmReleases loki, grafana-agent and
    // blackbox-exporter: one stalled, one reconciled, one rolled back.
    annotations: {
      'giantswarm.io/helmcharts': [
        'gsoci.azurecr.io/charts/giantswarm/loki',
        'gsoci.azurecr.io/charts/giantswarm/grafana-agent',
        'gsoci.azurecr.io/charts/giantswarm/prometheus-blackbox-exporter',
      ].join(','),
    },
    owner: 'team-hazel',
    lifecycle: 'production',
    tags: ['helm', 'observability', HELM_CHART_TAG, DEPLOYABLE_TAG],
    pageShows:
      'Deploy of an entity that names three charts: the Version step offers a Chart picker. On the Configuration step, loki’s schema has a rule only the review checks and a value that refers to itself (route), grafana-agent’s defaults and schema fail their first read (Try again reads them) and its schema has about 2,000 values, and prometheus-blackbox-exporter’s schema refers to a file outside the chart, so it cannot be used: the Schema tab names the references, one of them above the tree, and probe has a default for the whole object and a condition that also holds without kind.',
    deploymentsShows:
      'Three charts, deployed in every environment: the Chart column and the Chart filter, failing releases first when sorted by status.',
  },
  {
    kind: 'Component',
    name: 'private-dashboard',
    description: 'A dashboard whose chart lives in a private registry.',
    type: 'helm-chart',
    annotations: {
      'giantswarm.io/helmcharts': 'registry.example/charts/private-dashboard',
    },
    owner: 'team-cedar',
    lifecycle: 'production',
    tags: ['helm', HELM_CHART_TAG, DEPLOYABLE_TAG],
    pageShows:
      'Deploy of a chart from a private registry: the review refuses it until the Cluster step’s Registry credentials are filled in.',
    deploymentsShows: 'A private chart no environment runs: Not deployed.',
  },
  {
    kind: 'Component',
    name: 'unlisted-tool',
    description:
      'A tool whose chart lives in a registry cluster-manager does not allow.',
    type: 'helm-chart',
    annotations: {
      'giantswarm.io/helmcharts': 'charts.example.org/tools/unlisted-tool',
    },
    owner: 'team-cedar',
    lifecycle: 'experimental',
    tags: ['helm', HELM_CHART_TAG, DEPLOYABLE_TAG],
    pageShows:
      'Deploy of a chart no environment that answers allows: it stays because tarragon cannot be read, and /software/apps/deploy?entity=component:default/unlisted-tool names tarragon on its Version step, with Try again.',
    deploymentsShows: 'A chart no environment runs: Not deployed.',
  },
  {
    kind: 'Component',
    name: 'toolbox-charts',
    title: 'Toolbox charts',
    description:
      'Two charts: one from a registry cluster-manager does not allow, one it does.',
    type: 'helm-chart',
    // The first chart cannot be deployed anywhere, the second can.
    annotations: {
      'giantswarm.io/helmcharts': [
        'charts.example.org/tools/toolbox',
        'gsoci.azurecr.io/charts/giantswarm/toolbox-agent',
      ].join(','),
    },
    owner: 'team-cedar',
    lifecycle: 'experimental',
    tags: ['helm', HELM_CHART_TAG, DEPLOYABLE_TAG],
    pageShows:
      'Deploy of an entity whose first chart no environment deploys: the flow preselects the second, and the Chart picker says of the first that not every environment could be read. The second ships no values.yaml: Defaults on the Configuration step says so.',
    deploymentsShows: 'Two charts no environment runs: Not deployed.',
  },
  {
    kind: 'Component',
    name: 'preview-tool',
    description: 'A tool without a stable release yet.',
    type: 'helm-chart',
    annotations: {
      'giantswarm.io/helmcharts':
        'gsoci.azurecr.io/charts/giantswarm/preview-tool',
    },
    owner: 'team-cedar',
    lifecycle: 'experimental',
    tags: ['helm', HELM_CHART_TAG, DEPLOYABLE_TAG],
    pageShows:
      'Deploy of a chart with pre-releases only: the Version step lists none until they are included. With a version range (Advanced) and no version, the Configuration step says that no version is known, so there are no defaults and no schema to show.',
    deploymentsShows: 'A chart no environment runs: Not deployed.',
  },
  {
    kind: 'Component',
    name: 'search',
    description: 'Full-text search over the shop’s products.',
    type: 'service',
    owner: 'user:sorrel',
    lifecycle: 'experimental',
    tags: [],
    shows: 'A component without tags.',
  },
  {
    kind: 'API',
    name: 'payments-openapi',
    title: 'Payments REST API',
    description: 'The payments service’s public API.',
    type: 'openapi',
    owner: 'team-alder',
    lifecycle: 'production',
    system: 'checkout',
    definition: PAYMENTS_OPENAPI,
    tags: ['rest'],
    shows: 'An API.',
    pageShows:
      'An OpenAPI API: its provider and consumer, and the Definition tab.',
  },
  {
    kind: 'API',
    name: 'orders-events',
    description: 'The events the orders service publishes.',
    type: 'asyncapi',
    owner: 'team-birch',
    lifecycle: 'production',
    system: 'checkout',
    definition: ORDERS_ASYNCAPI,
    tags: ['kafka'],
  },
  {
    kind: 'API',
    name: 'recommendations-grpc',
    description: 'Asks for product suggestions.',
    type: 'grpc',
    owner: 'user:fern',
    lifecycle: 'experimental',
    definition: RECOMMENDATIONS_PROTO,
    tags: ['grpc'],
  },
];

/** The fields of an entity that name other entities. */
const SINGLE_REF_FIELDS = [
  'system',
  'domain',
  'subdomainOf',
  'subcomponentOf',
  'parent',
] as const;
const LIST_REF_FIELDS = [
  'providesApis',
  'consumesApis',
  'dependsOn',
  'memberOf',
] as const;

/** Its references to other entities, each through `rename`. */
function renamedRefs(
  template: Template,
  rename: (ref: string | undefined) => string | undefined,
): Partial<FixtureCatalogEntity> {
  const result: Partial<FixtureCatalogEntity> = {};
  for (const field of SINGLE_REF_FIELDS) {
    if (template[field]) {
      result[field] = rename(template[field]);
    }
  }
  for (const field of LIST_REF_FIELDS) {
    const refs = template[field];
    if (refs) {
      result[field] = refs.map(ref => rename(ref)!);
    }
  }
  return result;
}

/** A name made longer, to `length`, from the words of the name itself. */
function longName(name: string, length: number): string {
  let long = name;
  while (long.length < length) {
    long = `${long}-${name}`;
  }
  return fitName(long, Math.min(length, MAX_NAME_LENGTH));
}

/** A title made longer, to at least `length`, by repeating its words. */
function longTitle(title: string, length: number): string {
  let long = title;
  while (long.length < length) {
    long = `${long} ${title}`;
  }
  return long;
}

/**
 * The software catalog: groups and users that own things, domains,
 * systems, resources and templates, and the components and APIs, each
 * type, owner, lifecycle, namespace and tag the Catalog list's filters
 * offer. Made from fixed templates, drawing nothing, so adding them left
 * every other list as it was.
 */
export function buildCatalogEntities(
  settings: FixtureCatalogSettings = {},
): FixtureCatalogEntity[] {
  const count = settings.catalog?.count ?? TEMPLATES.length;
  if (count === 0) {
    return [];
  }
  const nameLength = settings.catalog?.nameLength;
  const rename = (name: string) =>
    nameLength ? longName(name, nameLength) : name;
  // An owner's reference follows its entity's name: `user:<name>` or a
  // group's name alone.
  const ownerRef = (owner: string | undefined) => {
    if (!owner) {
      return undefined;
    }
    // `[kind:][namespace/]name`: only the name follows its entity's.
    const match = /^((?:[^:/]+:)?(?:[^:/]+\/)?)(.+)$/.exec(owner)!;
    return `${match[1]}${rename(match[2])}`;
  };
  const entity = (template: Template, round = 0): FixtureCatalogEntity => {
    const base = round === 0 ? template.name : `${template.name}-${round + 1}`;
    const title =
      template.title && round > 0
        ? `${template.title} ${round + 1}`
        : template.title;
    return {
      ...template,
      namespace: template.namespace ?? 'default',
      name: rename(base),
      owner: ownerRef(template.owner),
      ...renamedRefs(template, ownerRef),
      // Long names make long tags too: a tag may be as long as a name.
      tags: nameLength
        ? template.tags.map(tag =>
            tag === HELM_CHART_TAG || tag === DEPLOYABLE_TAG
              ? tag
              : rename(tag),
          )
        : template.tags,
      title: title && nameLength ? longTitle(title, nameLength) : title,
      // Only the first of each template is of a chart, so a larger catalog
      // does not move an app's Component to a copy.
      annotations:
        round === 0 ? template.annotations : withoutHelmCharts(template),
      // Only the first of each template is the one the index names.
      shows: round === 0 ? template.shows : undefined,
      pageShows: round === 0 ? template.pageShows : undefined,
      deploymentsShows: round === 0 ? template.deploymentsShows : undefined,
    };
  };
  const repeated: FixtureCatalogEntity[] = [];
  for (let index = 0; index < count; index++) {
    repeated.push(
      entity(
        TEMPLATES[index % TEMPLATES.length],
        Math.floor(index / TEMPLATES.length),
      ),
    );
  }
  return [
    ...OWNERS.map(template => entity(template)),
    ...STRUCTURE.map(template => entity(template)),
    ...repeated,
  ];
}
