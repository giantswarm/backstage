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
  },
};

const SERVICE_MONITOR_SCHEMA = {
  type: 'object',
  properties: {
    enabled: { type: 'boolean' },
    interval: { type: 'string', pattern: '^[0-9]+[ms]$' },
  },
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
 * schema with a reference out of the chart), `loki` (`tenants`, with a rule
 * the portal cannot check) and `grafana-agent` (each file's
 * first read fails).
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
          },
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
          properties: { ...files.schema.properties, tenants: TENANTS_SCHEMA },
        },
        refs: files.refs,
      };
    case 'grafana-agent':
      return { ...files, failsOnce: true };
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
