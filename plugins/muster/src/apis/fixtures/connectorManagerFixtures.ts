import { CONNECTOR_MANAGER_SERVER } from '@giantswarm/backstage-plugin-gs-common';
import { fixtureScenario } from '@giantswarm/backstage-plugin-gs-common/fixtures';
import type { FixtureMcpServer } from '@giantswarm/backstage-plugin-muster-react';
import { musterFixtureState } from './musterFixtureState';

/** A connector's location, as connector-manager's tools take it. */
const LOCATION = {
  name: {
    type: 'string',
    description: 'Name of the connector (the MCPServer)',
  },
  organization: {
    type: 'string',
    description:
      "The organization's name: its connectors, in the namespace its Organization reports. Omit for the platform's Public connectors",
  },
  public: {
    type: 'boolean',
    description:
      'With organization: its public namespace, shared with every person, in place of its own (default false)',
  },
};

const SETTING = { type: 'string', enum: ['Allow', 'Ask', 'Block'] };

/** The `dryRun` and `mode` of every write, commit mode on. */
const WRITE = {
  dryRun: {
    type: 'boolean',
    description:
      'Write nothing: the API server checks the write as you; mode commit shows the pull request',
  },
  mode: {
    type: 'string',
    enum: ['apply', 'commit'],
    description:
      'apply (default): write live as you. commit: check as you, then open a pull request as you where Flux applies it from',
  },
};

const SPEC = {
  type: 'object',
  description:
    'A muster MCPServer spec: type (streamable-http or sse), url, description, toolPrefix, timeout, headers, headersFrom, auth',
  additionalProperties: true,
};

const ETAG = {
  type: 'string',
  description:
    'The etag get_connector or list_connectors answered: refused (conflict) when the connector changed since; read it again with get_connector',
};

const PRESET = {
  type: 'string',
  enum: ['recommended', 'allow-all', 'ask-all'],
};

/** The many scenario keeps the older connector-manager without etag. */
const INPUT_SCHEMAS: NonNullable<FixtureMcpServer['inputSchemas']> = {
  list_connectors: {
    type: 'object',
    properties: {
      organization: LOCATION.organization,
      public: LOCATION.public,
    },
  },
  replace_connector_credential: {
    type: 'object',
    properties: {
      ...LOCATION,
      mode: { type: 'string', enum: ['apply', 'commit'] },
      requestId: { type: 'string' },
    },
    required: ['name', 'organization'],
  },
  get_connector: {
    type: 'object',
    properties: LOCATION,
    required: ['name'],
  },
  create_connector: {
    type: 'object',
    properties: {
      ...LOCATION,
      spec: SPEC,
      preset: PRESET,
      approval: { type: 'object' },
      ...WRITE,
    },
    required: ['name', 'spec'],
  },
  update_connector: {
    type: 'object',
    properties: { ...LOCATION, spec: SPEC, etag: ETAG, ...WRITE },
    required: ['name', 'spec'],
  },
  delete_connector: {
    type: 'object',
    properties: { ...LOCATION, ...WRITE },
    required: ['name'],
  },
  suspend_connector: {
    type: 'object',
    properties: {
      ...LOCATION,
      suspended: {
        type: 'boolean',
        default: true,
        description: 'true (default) suspends, false resumes',
      },
      ...WRITE,
    },
    required: ['name'],
  },
  restart_connector: {
    type: 'object',
    properties: { ...LOCATION, ...WRITE },
    required: ['name'],
  },
  set_connector_approval: () => ({
    type: 'object',
    properties: {
      ...LOCATION,
      approval: {
        type: 'object',
        properties: {
          rule: SETTING,
          tools: { type: 'object', additionalProperties: SETTING },
        },
      },
      preset: PRESET,
      ...(fixtureScenario() !== 'many' && { etag: { type: 'string' } }),
      ifMatch: {
        type: 'string',
        description:
          'The etag get_connector or list_connectors answered: refused (precondition_failed) when the connector changed since',
      },
    },
    required: ['name'],
  }),
};

/**
 * connector-manager behind muster (docs/fixtures.md, "muster"): its
 * `get_connector`, with the person's rights, and its writes
 * (`create_connector`, `update_connector`, `set_connector_approval`,
 * `suspend_connector`, `restart_connector`, `delete_connector`), which write
 * the connectors muster's fixture keeps; mode `commit` answers a pull
 * request and writes nothing. Served where the data set's installation runs
 * connector-manager (every one but the second).
 */
export const connectorManagerFixtureServer: FixtureMcpServer = {
  server: CONNECTOR_MANAGER_SERVER,
  tools: {
    list_connectors: (args, { installation }) =>
      musterFixtureState().listCredentialConnectors(installation, args),
    replace_connector_credential: (args, { installation }) =>
      musterFixtureState().replaceConnectorCredential(installation, args),
    get_connector: (args, { installation }) =>
      musterFixtureState().getConnector(installation, args),
    set_connector_approval: (args, { installation }) =>
      musterFixtureState().setConnectorApproval(installation, args),
    create_connector: (args, { installation }) =>
      musterFixtureState().createConnector(installation, args),
    update_connector: (args, { installation }) =>
      musterFixtureState().updateConnector(installation, args),
    delete_connector: (args, { installation }) =>
      musterFixtureState().deleteConnector(installation, args),
    suspend_connector: (args, { installation }) =>
      musterFixtureState().suspendConnector(installation, args),
    restart_connector: (args, { installation }) =>
      musterFixtureState().restartConnector(installation, args),
  },
  inputSchemas: INPUT_SCHEMAS,
  unservedTools: installation =>
    musterFixtureState().servesConnectorManager(installation)
      ? []
      : Object.keys(INPUT_SCHEMAS),
};

/** The MCP servers muster's own fixture serves, besides the contributed ones. */
export const MUSTER_FIXTURE_SERVERS: FixtureMcpServer[] = [
  connectorManagerFixtureServer,
];
