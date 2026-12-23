/** Made-up schemas for the stories and tests. */

export const EXAMPLE_REFS = {
  'schemas/resources.json': {
    type: 'object',
    additionalProperties: false,
    properties: {
      requests: { $ref: '#/$defs/quantities' },
      limits: { $ref: '#/$defs/quantities' },
    },
    $defs: {
      quantities: {
        type: 'object',
        properties: {
          cpu: { type: ['string', 'number'] },
          memory: { type: 'string', description: 'Such as 128Mi.' },
        },
      },
    },
  },
};

export const EXAMPLE_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  required: ['replicaCount'],
  properties: {
    replicaCount: {
      type: 'integer',
      minimum: 0,
      default: 2,
      description: 'How many replicas run.',
    },
    image: {
      type: 'object',
      additionalProperties: false,
      required: ['repository'],
      properties: {
        registry: { type: 'string', default: 'registry.example.com' },
        repository: { type: 'string', minLength: 1 },
        pullPolicy: { enum: ['Always', 'IfNotPresent', 'Never'] },
        tag: {
          type: 'string',
          deprecated: true,
          description:
            'The tag of the image. The chart sets the version it was released with, and installing another one is not supported: the templates only know the flags of the version they were written for. Leave it empty.\nUse digest where an exact image is needed.',
        },
      },
    },
    service: {
      type: 'object',
      properties: {
        type: {
          enum: ['ClusterIP', 'NodePort', 'LoadBalancer'],
          default: 'ClusterIP',
        },
        port: { type: 'integer', minimum: 1, maximum: 65535 },
        annotations: {
          type: 'object',
          additionalProperties: { type: 'string' },
        },
      },
    },
    resources: {
      $ref: 'schemas/resources.json',
      description: 'What each replica asks for.',
    },
    tenants: {
      type: 'array',
      uniqueItems: true,
      items: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', pattern: '^[a-z][a-z0-9-]*$' },
          storage: {
            oneOf: [
              {
                title: 'Bucket',
                type: 'object',
                properties: { bucket: { type: 'string' } },
              },
              {
                title: 'Volume',
                type: 'object',
                properties: { size: { type: 'string', default: '10Gi' } },
              },
            ],
          },
        },
      },
    },
    labels: {
      type: 'object',
      patternProperties: { '^x-': { type: 'string', maxLength: 63 } },
    },
    storage: {
      type: 'object',
      properties: {
        kind: { enum: ['s3', 'file'] },
        bucket: { type: 'string' },
        path: { type: 'string' },
      },
      if: { properties: { kind: { const: 's3' } } },
      then: { required: ['bucket'] },
      else: { required: ['path'] },
    },
  },
};

/** The same place in the values the schema describes. */
export const EXAMPLE_DEFAULTS = {
  replicaCount: 1,
  image: { registry: 'registry.example.com', repository: 'heather', tag: '' },
  service: { type: 'ClusterIP', port: 9100, annotations: {} },
  resources: { requests: { cpu: '100m' } },
  tenants: [{ name: 'nettle' }],
};

export const SELF_REFERENCING_SCHEMA = {
  type: 'object',
  properties: {
    route: { $ref: '#/$defs/route' },
    extra: { $ref: '#' },
  },
  $defs: {
    route: {
      type: 'object',
      properties: {
        receiver: { type: 'string' },
        routes: { type: 'array', items: { $ref: '#/$defs/route' } },
      },
    },
  },
};

export const UNRESOLVED_SCHEMA = {
  type: 'object',
  properties: {
    outside: { $ref: 'https://schemas.example.org/resources.json' },
    gone: { $ref: '#/$defs/gone', description: 'Was here once.' },
    replicaCount: { type: 'integer' },
  },
};

/** As large as the largest real charts, with about 2,000 rows. */
export function largeSchema(groups = 60, values = 8) {
  const names = (prefix: string, count: number, of: (i: number) => object) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`${prefix}${i + 1}`, of(i)]),
    );
  return {
    type: 'object',
    properties: names('component', groups, group => ({
      type: 'object',
      description: `Settings of component ${group + 1}.`,
      properties: {
        ...names('option', values, () => ({ type: 'string', default: 'on' })),
        probes: {
          type: 'object',
          properties: names('probe', values, () => ({
            type: 'object',
            properties: {
              periodSeconds: { type: 'integer', minimum: 1 },
              failureThreshold: { type: 'integer' },
            },
          })),
        },
      },
    })),
  };
}
