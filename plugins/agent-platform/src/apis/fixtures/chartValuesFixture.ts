type Values = Record<string, unknown>;

/** A made-up chart version's `values.yaml` and `values.schema.json`. */
export type FixtureChartFiles = {
  /** `values.yaml` as shipped; none for a chart without one. */
  values?: string;
  /** `values.schema.json`; none for a chart without one. */
  schema?: {
    properties: Record<string, { type?: string } & Values>;
  } & Values;
  /** The chart's other files the schema references. */
  refs?: Record<string, unknown>;
  /** Why the schema does not compile, in cluster-manager's words. */
  compileError?: string;
  /** Reading either file fails the first time. */
  failsOnce?: boolean;
};

const DEFAULT_VALUES = `# How many replicas run.
replicaCount: 1

image:
  registry: gsoci.azurecr.io
  # Empty: the chart's own version.
  tag: ""

service:
  type: ClusterIP
  port: 9100

# See schemas/resources.json for the keys it takes.
resources:
  requests:
    cpu: 100m
    memory: 128Mi

# Sign-in for the endpoint. Give the password as a secret value.
auth:
  enabled: false
  username: ""
  password: ""
`;

const SERVICE_MONITOR_VALUES = `
# Scraped by Prometheus.
serviceMonitor:
  enabled: true
  interval: 60s
`;

const RESOURCES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    requests: { $ref: '#/$defs/quantities' },
    limits: { $ref: '#/$defs/quantities' },
  },
  $defs: {
    quantities: {
      type: 'object',
      additionalProperties: false,
      properties: {
        cpu: { type: ['string', 'number'] },
        memory: { type: 'string' },
      },
    },
  },
};

const SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  properties: {
    global: { type: 'object' },
    replicaCount: {
      type: 'integer',
      minimum: 0,
      description: 'How many replicas run.',
    },
    image: {
      type: 'object',
      properties: {
        registry: { type: 'string' },
        tag: { type: 'string' },
      },
    },
    service: {
      type: 'object',
      properties: {
        type: { enum: ['ClusterIP', 'NodePort', 'LoadBalancer'] },
        port: { type: 'integer', minimum: 1, maximum: 65535 },
      },
    },
    resources: { $ref: 'schemas/resources.json' },
    auth: {
      type: 'object',
      additionalProperties: false,
      properties: {
        enabled: { type: 'boolean' },
        username: { type: 'string' },
        password: { type: 'string' },
      },
    },
    extraEnv: {
      type: 'array',
      description: 'Environment variables added to the container.',
      items: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1 },
          source: {
            description: 'Where the value comes from.',
            oneOf: [
              {
                title: 'Text',
                type: 'object',
                required: ['value'],
                properties: { value: { type: 'string' } },
              },
              {
                title: 'Key of a Secret',
                type: 'object',
                required: ['secret', 'key'],
                properties: {
                  secret: { type: 'string' },
                  key: { type: 'string', default: 'value' },
                },
              },
            ],
          },
        },
      },
    },
    podAnnotations: {
      type: 'object',
      additionalProperties: { type: 'string' },
    },
    persistence: {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { enum: ['none', 'volume', 'bucket'], default: 'none' },
        size: {
          type: 'string',
          pattern: '^[0-9]+(Mi|Gi)$',
          default: '10Gi',
          description:
            'The size of the volume. It is set when the volume is created, and a later change only takes effect where the storage class lets volumes grow: the claim is then resized in place, without a restart. Where it does not, the upgrade fails and the release stays at the version before. A volume never shrinks.\nFor a bucket it is ignored.',
        },
        bucket: {
          type: 'object',
          properties: {
            name: { type: 'string', maxLength: 63 },
            region: { type: 'string', examples: ['fennel-1'] },
            path: { type: 'string', deprecated: true },
          },
        },
      },
      if: { properties: { kind: { const: 'bucket' } }, required: ['kind'] },
      then: { required: ['bucket'] },
    },
  },
};

/** Routes of log lines, each with routes of its own. */
const ROUTE_SCHEMA = {
  type: 'object',
  properties: {
    match: {
      type: 'object',
      description: 'Labels a line must have.',
      additionalProperties: { type: 'string' },
    },
    receiver: { type: 'string' },
    routes: {
      type: 'array',
      description: 'Tried in order before this one.',
      items: { $ref: '#/definitions/route' },
    },
  },
};

/** As many values as the largest real charts have: about 2,000 rows. */
const COMPONENTS_SCHEMA = {
  type: 'object',
  properties: schemasNamed('component', 60, component => ({
    type: 'object',
    description: `Settings of component ${component}.`,
    properties: {
      ...schemasNamed('option', 8, () => ({ type: 'string' })),
      probes: {
        type: 'object',
        properties: schemasNamed('probe', 8, () => ({
          type: 'object',
          properties: {
            periodSeconds: { type: 'integer', minimum: 1 },
            failureThreshold: { type: 'integer', minimum: 1 },
          },
        })),
      },
    },
  })),
};

function schemasNamed(
  name: string,
  count: number,
  schemaOf: (number: number) => Values,
): Record<string, Values> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      `${name}${index + 1}`,
      schemaOf(index + 1),
    ]),
  );
}

const SERVICE_MONITOR_SCHEMA = {
  type: 'object',
  properties: {
    enabled: { type: 'boolean' },
    interval: { type: 'string', pattern: '^[0-9]+[ms]$' },
  },
};

/** A default set on the object, and a condition that holds without `kind`. */
const PROBE_SCHEMA = {
  type: 'object',
  default: { interval: '30s', module: 'http_2xx' },
  properties: {
    kind: { enum: ['http', 'tcp'] },
    interval: { type: 'string' },
    path: { type: 'string' },
    port: { type: 'integer' },
  },
  if: { properties: { kind: { const: 'http' } } },
  then: { required: ['path'] },
  else: { required: ['port'], not: { required: ['path'] } },
};

const TENANTS_VALUES = `
# Who may write logs.
tenants:
  - name: bramble-heather
    contact: ops@localhost
  - name: nettle-ivy
`;

/** Objects to compare, and a format the portal leaves to the review. */
const TENANTS_SCHEMA = {
  uniqueItems: true,
  items: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      contact: { type: 'string', format: 'email' },
    },
  },
};

/**
 * What a chart ships at a version, by the chart's name. Every chart has the
 * same defaults and schema, with one reference to another file of the chart,
 * and `serviceMonitor` from 2.0.0 on, except `ingress-nginx` (no schema),
 * `toolbox-agent` (no `values.yaml`), `prometheus-blackbox-exporter` (a
 * schema with references out of the chart, one of them at its top, and `probe`,
 * with a default for the whole object and a condition), `loki` (`tenants`, with a rule
 * the portal cannot check, and `route`, which refers to itself) and
 * `grafana-agent` (each file's first read fails, and `components` makes the
 * schema as large as the largest real ones).
 */
export function chartValuesFilesOf(
  name: string,
  version: string,
): FixtureChartFiles {
  const isOld = version.startsWith('1.');
  const files = {
    values: isOld
      ? DEFAULT_VALUES
      : `${DEFAULT_VALUES}${SERVICE_MONITOR_VALUES}`,
    schema: isOld
      ? SCHEMA
      : {
          ...SCHEMA,
          properties: {
            ...SCHEMA.properties,
            serviceMonitor: SERVICE_MONITOR_SCHEMA,
          },
        },
    refs: { 'schemas/resources.json': RESOURCES_SCHEMA },
  };
  switch (name) {
    case 'ingress-nginx':
      return { values: files.values };
    case 'toolbox-agent':
      return { schema: files.schema, refs: files.refs };
    case 'prometheus-blackbox-exporter':
      return {
        values: files.values,
        schema: {
          ...files.schema,
          properties: {
            ...files.schema.properties,
            resources: { $ref: 'https://schemas.example.org/resources.json' },
            probe: PROBE_SCHEMA,
          },
          // Said of the whole schema, not of a value.
          required: ['replicaCount', 'clusterName'],
          allOf: [{ $ref: 'https://schemas.example.org/common.json' }],
        },
        compileError:
          "refused to load https://schemas.example.org/resources.json: a chart's schema may only reference files inside the chart archive",
      };
    case 'loki':
      return {
        values: `${files.values}${TENANTS_VALUES}`,
        schema: {
          ...files.schema,
          // Formats are checked up to this draft only.
          $schema: 'http://json-schema.org/draft-07/schema#',
          properties: {
            ...files.schema.properties,
            tenants: TENANTS_SCHEMA,
            route: { $ref: '#/definitions/route' },
          },
          definitions: { route: ROUTE_SCHEMA },
        },
        refs: files.refs,
      };
    case 'grafana-agent':
      return {
        ...files,
        schema: {
          ...files.schema,
          properties: {
            ...files.schema.properties,
            components: COMPONENTS_SCHEMA,
          },
        },
        failsOnce: true,
      };
    default:
      return files;
  }
}

/**
 * Why cluster-manager refuses the values by the chart's schema, checked at
 * the top level only: a key the schema does not know, or a value of another
 * type. A secret value's problem names its path alone.
 */
export function schemaRefusalOf(
  files: FixtureChartFiles,
  values: Values,
  secretValues: Values,
): string | undefined {
  if (files.compileError) {
    return `compile values.schema.json: ${files.compileError}`;
  }
  const properties = files.schema?.properties;
  if (!properties) {
    return undefined;
  }
  const problems = Object.entries({ ...secretValues, ...values }).flatMap(
    ([key, value]) => {
      if (!Object.hasOwn(properties, key)) {
        return [`/: additional properties '${key}' not allowed`];
      }
      const { type } = properties[key];
      if (!type || value === null || isOfType(value, type)) {
        return [];
      }
      return [
        Object.hasOwn(secretValues, key)
          ? `/${key}: a secret value does not match the schema (not shown)`
          : `/${key}: want ${type}`,
      ];
    },
  );
  return problems.length > 0
    ? `the values do not match the schema: ${problems.join('; ')}`
    : undefined;
}

function isOfType(value: unknown, type: string): boolean {
  return type === 'integer'
    ? Number.isInteger(value)
    : typeof value === type && !Array.isArray(value);
}
