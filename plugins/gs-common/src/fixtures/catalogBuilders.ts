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
  /** One sentence, for the fixtures index, on the entities that show a state. */
  shows?: string;
};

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
    tags: [],
  },
  {
    kind: 'Group',
    name: 'team-birch',
    title: 'Team Birch',
    type: 'team',
    tags: [],
  },
  {
    kind: 'Group',
    name: 'team-cedar',
    title: 'Team Cedar',
    type: 'team',
    tags: [],
  },
  {
    kind: 'Group',
    name: 'team-hazel',
    title: 'Team Hazel',
    type: 'team',
    tags: [],
  },
  {
    kind: 'Group',
    name: 'platform',
    title: 'Platform',
    description: 'Every team that runs the platform.',
    type: 'department',
    tags: [],
    shows: 'A group, an owner the Owner filter offers.',
  },
  { kind: 'User', name: 'fern', title: 'Fern', tags: [] },
  { kind: 'User', name: 'sorrel', title: 'Sorrel', tags: [] },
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
  },
  {
    kind: 'Domain',
    name: 'observability',
    description: 'Metrics, logs and traces of every environment.',
    owner: 'platform',
    tags: [],
  },
  {
    kind: 'System',
    name: 'checkout',
    title: 'Checkout',
    description: 'The shop’s checkout, from cart to receipt.',
    owner: 'team-alder',
    tags: [],
  },
  {
    kind: 'System',
    name: 'monitoring',
    description: 'Collects and alerts on the platform’s metrics.',
    owner: 'team-hazel',
    tags: ['observability'],
  },
  {
    kind: 'Resource',
    name: 'orders-db',
    description: 'The orders database.',
    type: 'database',
    owner: 'team-alder',
    lifecycle: 'production',
    tags: ['postgres'],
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
    tags: ['kafka'],
  },
  {
    kind: 'Template',
    name: 'go-service',
    title: 'Go service',
    description: 'A Go service with its Helm chart and CI.',
    type: 'service',
    owner: 'platform',
    tags: ['go', 'helm'],
  },
  {
    kind: 'Template',
    name: 'static-website',
    title: 'Static website',
    description: 'A website served from a bucket.',
    type: 'website',
    owner: 'platform',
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
    tags: ['go', 'grpc'],
    shows: 'A component with a title, its name under it.',
  },
  {
    kind: 'Component',
    name: 'checkout-web',
    title: 'Checkout',
    description: 'The checkout pages of the shop.',
    type: 'website',
    owner: 'team-alder',
    lifecycle: 'production',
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
    tags: ['go', 'kafka', 'postgres'],
    shows: 'A component with a description too long for its cell.',
  },
  {
    kind: 'Component',
    name: 'legacy-billing',
    description: 'Bills the customers of the old shop.',
    type: 'service',
    owner: 'team-birch',
    lifecycle: 'deprecated',
    tags: ['java'],
    shows: 'A deprecated component.',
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
    tags: ['go', 'observability'],
    shows: 'A component in a namespace other than default.',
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
    tags: ['observability'],
    shows: 'A component without a description.',
  },
  {
    kind: 'Component',
    name: 'ingress-chart',
    description: 'The Helm chart of the ingress controller.',
    type: 'helm-chart',
    owner: 'team-cedar',
    lifecycle: 'production',
    tags: ['helm'],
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
    tags: ['rest'],
    shows: 'An API.',
  },
  {
    kind: 'API',
    name: 'orders-events',
    description: 'The events the orders service publishes.',
    type: 'asyncapi',
    owner: 'team-birch',
    lifecycle: 'production',
    tags: ['kafka'],
  },
  {
    kind: 'API',
    name: 'recommendations-grpc',
    description: 'Asks for product suggestions.',
    type: 'grpc',
    owner: 'user:fern',
    lifecycle: 'experimental',
    tags: ['grpc'],
  },
];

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
      // Long names make long tags too: a tag may be as long as a name.
      tags: nameLength ? template.tags.map(rename) : template.tags,
      title: title && nameLength ? longTitle(title, nameLength) : title,
      // Only the first of each template is the one the index names.
      shows: round === 0 ? template.shows : undefined,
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
