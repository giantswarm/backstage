import { CONNECTOR_MANAGER_SERVER } from '@giantswarm/backstage-plugin-gs-common';
import { fixtureScenario } from '@giantswarm/backstage-plugin-gs-common/fixtures';
import type { FixtureMcpServer } from '@giantswarm/backstage-plugin-muster-react';
import { musterFixtureState } from './musterFixtureState';

/** A connector's place, as connector-manager's tools take it. */
const PLACE = {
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

/** The many scenario keeps the older connector-manager without etag. */
const INPUT_SCHEMAS: NonNullable<FixtureMcpServer['inputSchemas']> = {
  list_connectors: {
    type: 'object',
    properties: { organization: PLACE.organization, public: PLACE.public },
  },
  replace_connector_credential: {
    type: 'object',
    properties: {
      ...PLACE,
      mode: { type: 'string', enum: ['apply', 'commit'] },
      requestId: { type: 'string' },
    },
    required: ['name', 'organization'],
  },
  get_connector: {
    type: 'object',
    properties: PLACE,
    required: ['name'],
  },
  set_connector_approval: () => ({
    type: 'object',
    properties: {
      ...PLACE,
      approval: {
        type: 'object',
        properties: {
          rule: SETTING,
          tools: { type: 'object', additionalProperties: SETTING },
        },
      },
      preset: {
        type: 'string',
        enum: ['recommended', 'allow-all', 'ask-all'],
      },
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
 * `get_connector`, with the person's rights, and `set_connector_approval`,
 * which write the connectors muster's fixture keeps. Served where the data
 * set's installation runs connector-manager (every one but the second).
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
