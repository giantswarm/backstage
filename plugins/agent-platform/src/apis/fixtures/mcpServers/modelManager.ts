import type { OrganizationModelRequest } from '../../../lib/organizations';
import type { FixtureMcpServer } from '@giantswarm/backstage-plugin-muster-react';

import {
  MODEL_MANAGER_SERVER,
  MODEL_MANAGER_TOOLS,
} from '../../../lib/modelManagerBackends';
import type { ModelManagerPlacement } from '../../../lib/modelManager';
import {
  modelHostingFixtureState,
  type ModelHostingFixtureState,
} from '../modelHostingFixtureState';
import { asJson, text } from './jsonTools';
import { organizationPlace } from './agentManager';
import { agentManagerFixtureState } from '../agentManagerFixtureState';

/** An optional string argument, left out when empty. */
function optional(args: Record<string, unknown>, key: string) {
  const value = text(args, key);
  return value ? value : undefined;
}

function serveRequest(args: Record<string, unknown>) {
  return {
    model: optional(args, 'model'),
    preset: optional(args, 'preset'),
    node: optional(args, 'node'),
    nodes: Array.isArray(args.nodes) ? (args.nodes as string[]) : undefined,
    placement: optional(args, 'placement') as ModelManagerPlacement | undefined,
    backend: optional(args, 'backend'),
  };
}

/** The inputs `create_model` and `update_model` share, in part. */
const AGENT_MODEL_INPUTS = {
  name: { type: 'string' },
  organization: { type: 'string' },
  public: { type: 'boolean' },
  model: { type: 'string' },
  displayName: { type: 'string' },
  baseUrl: { type: 'string' },
  location: { type: 'string' },
  maxTokens: { type: 'integer' },
  promptCaching: { type: 'boolean' },
  cacheTTL: { type: 'string' },
  dryRun: { type: 'boolean' },
  mode: { type: 'string', enum: ['apply', 'commit'] },
};

/**
 * model-manager's tools in fixture mode, on `state` (the shared one by
 * default): the backends, models, nodes, presets and pulls of the data set,
 * and what a person serves, pulls and registers, kept in memory until the
 * page reloads.
 */
export function modelManagerFixtureServer(
  state: () => ModelHostingFixtureState = modelHostingFixtureState,
): FixtureMcpServer {
  const tools: FixtureMcpServer['tools'] = {
    [MODEL_MANAGER_TOOLS.getBackend]: (args, { installation }) =>
      state().getBackend(installation, optional(args, 'backend')),
    [MODEL_MANAGER_TOOLS.listBackends]: (_, { installation }) =>
      state().listBackends(installation),
    [MODEL_MANAGER_TOOLS.listAgentModels]: (args, { installation }) => {
      const agents = agentManagerFixtureState();
      const { namespace } = organizationPlace(agents, installation, args, {
        optional: true,
      });
      const models = agents.listModelConfigs(installation, namespace);
      return {
        namespace,
        models: models.map(model => agentModel(namespace, model)),
      };
    },
    [MODEL_MANAGER_TOOLS.getAgentModel]: (args, { installation }) => {
      const agents = agentManagerFixtureState();
      const { namespace } = organizationPlace(agents, installation, args, {
        optional: true,
      });
      const name = text(args, 'name');
      const model = agents
        .listModelConfigs(installation, namespace)
        .find(candidate => candidate.name === name);
      if (!model) {
        throw new Error(`not_found: ModelConfig ${namespace}/${name}`);
      }
      return agentModel(namespace, model);
    },
    [MODEL_MANAGER_TOOLS.createModel]: (args, { installation }) =>
      writeAgentModel(installation, args, {
        create: true,
        provider: text(args, 'provider'),
        noCredential: args.noCredential === true,
      }),
    [MODEL_MANAGER_TOOLS.updateModel]: (args, { installation }) => {
      const agents = agentManagerFixtureState();
      const { namespace } = organizationPlace(agents, installation, args, {
        optional: true,
      });
      const name = text(args, 'name');
      const model = agents
        .listModelConfigs(installation, namespace)
        .find(candidate => candidate.name === name);
      if (!model) {
        throw new Error(`not_found: ModelConfig ${namespace}/${name}`);
      }
      if (typeof args.baseUrl === 'string' && model.credentialSecret) {
        throw new Error(
          'invalid_request: a new baseUrl needs a new key, or the stored one is sent to the new address: use replace_model_key with baseUrl',
        );
      }
      return writeAgentModel(installation, args, {
        provider: model.provider,
        model: optional(args, 'model') ?? model.model,
        noCredential: !model.credentialSecret,
      });
    },
    [MODEL_MANAGER_TOOLS.setDefaultModel]: (args, { installation }) => {
      const agents = agentManagerFixtureState();
      const { namespace } = organizationPlace(agents, installation, args, {
        optional: true,
      });
      return agents.setDefaultModel(
        installation,
        namespace,
        text(args, 'name'),
        args.mode === 'commit' ? 'commit' : 'apply',
        args.dryRun === true,
      );
    },
    [MODEL_MANAGER_TOOLS.deleteAgentModel]: (args, { installation }) => {
      const agents = agentManagerFixtureState();
      const { namespace } = organizationPlace(agents, installation, args, {
        optional: true,
      });
      const name = text(args, 'name');
      const dryRun = args.dryRun === true;
      const { deleted } = agents.deleteOrganizationObject(installation, {
        namespace,
        name,
        kind: 'model',
        dryRun,
      });
      return { name, namespace, deleted, dryRun, mode: 'apply' };
    },
    [MODEL_MANAGER_TOOLS.replaceModelKey]: (args, { installation }) => {
      const agents = agentManagerFixtureState();
      const { namespace } = organizationPlace(agents, installation, args, {
        optional: true,
      });
      const { mode, commit } = agents.replaceModelKey(installation, {
        namespace,
        name: text(args, 'name'),
        requestId: text(args, 'requestId'),
        // "" returns to the provider's address; omitted keeps the stored one.
        baseUrl: typeof args.baseUrl === 'string' ? args.baseUrl : undefined,
        mode: args.mode === 'commit' ? 'commit' : 'apply',
      });
      return { mode, dryRun: false, ...(commit && { commit }) };
    },
    [MODEL_MANAGER_TOOLS.listModels]: (args, { installation }) => {
      const inventory = state().listModels(
        installation,
        optional(args, 'backend'),
      );
      return {
        ...inventory,
        models: (inventory.models as Record<string, unknown>[]).filter(
          model => model.downloaded !== false,
        ),
      };
    },
    [MODEL_MANAGER_TOOLS.getModel]: (args, { installation }) => {
      const name = text(args, 'model');
      const { models } = state().listModels(
        installation,
        optional(args, 'backend'),
      ) as { models: { name: string }[] };
      const model = models.find(m => m.name === name);
      if (!model) {
        throw new Error(`not_found: model ${name}`);
      }
      return model;
    },
    [MODEL_MANAGER_TOOLS.listLoadedModels]: (args, { installation }) =>
      state().listLoaded(installation, optional(args, 'backend')),
    [MODEL_MANAGER_TOOLS.pullModel]: (args, { installation }) =>
      state().pullModel(installation, {
        model: text(args, 'model'),
        ...(typeof args.createModelConfig === 'boolean' && {
          wire: args.createModelConfig,
        }),
        preset: optional(args, 'preset'),
        node: optional(args, 'node'),
        backend: optional(args, 'backend'),
        mode: optional(args, 'mode'),
      }),
    [MODEL_MANAGER_TOOLS.loadModel]: (args, { installation }) => ({
      dryRun: false,
      mode: 'apply',
      result: state().loadModel(installation, {
        ...serveRequest(args),
        keepAlive: optional(args, 'keepAlive'),
        mode: optional(args, 'mode'),
      }),
    }),
    [MODEL_MANAGER_TOOLS.unloadModel]: (args, { installation }) =>
      state().unloadModel(installation, {
        model: text(args, 'model'),
        backend: optional(args, 'backend'),
      }),
    [MODEL_MANAGER_TOOLS.deleteModel]: (args, { installation }) =>
      state().deleteModel(installation, {
        model: text(args, 'model'),
        ...(args.deleteModelConfig === false && { unwire: false }),
        backend: optional(args, 'backend'),
      }),
    [MODEL_MANAGER_TOOLS.wireModel]: (args, { installation }) =>
      state().wireModel(installation, {
        model: text(args, 'model'),
        backend: optional(args, 'backend'),
      }),
    [MODEL_MANAGER_TOOLS.unwireModel]: (args, { installation }) =>
      state().unwireModel(installation, {
        model: text(args, 'model'),
        backend: optional(args, 'backend'),
      }),
    [MODEL_MANAGER_TOOLS.listJobs]: (args, { installation }) =>
      state().listJobs(installation, optional(args, 'backend')),
    [MODEL_MANAGER_TOOLS.getJob]: (args, { installation }) =>
      state().getJob(installation, text(args, 'id')),
    [MODEL_MANAGER_TOOLS.cancelJob]: (args, { installation }) =>
      state().cancelJob(installation, text(args, 'id')),
    [MODEL_MANAGER_TOOLS.listPresets]: (args, { installation }) =>
      state().listPresets(installation, optional(args, 'backend')),
    [MODEL_MANAGER_TOOLS.searchModels]: (args, { installation }) =>
      state().searchModels(installation, {
        query: text(args, 'query'),
        ...(typeof args.limit === 'number' && { limit: args.limit }),
        backend: optional(args, 'backend'),
      }),
    [MODEL_MANAGER_TOOLS.checkFit]: (args, { installation }) =>
      state().checkFit(installation, serveRequest(args)),
    [MODEL_MANAGER_TOOLS.listNodes]: (args, { installation }) =>
      state().listNodes(installation, optional(args, 'backend')),
    [MODEL_MANAGER_TOOLS.addBackend]: (args, { installation }) =>
      state().addBackend(installation, {
        ...args,
        ...(args.kind === 'kserve'
          ? (args.kserve as object)
          : (args.host as object)),
      }),
    [MODEL_MANAGER_TOOLS.removeBackend]: (args, { installation }) =>
      state().removeBackend(installation, args),
  };
  return {
    server: MODEL_MANAGER_SERVER,
    tools: asJson(tools),
    inputSchemas: {
      [MODEL_MANAGER_TOOLS.createModel]: {
        type: 'object',
        properties: {
          ...AGENT_MODEL_INPUTS,
          provider: { type: 'string' },
          projectID: { type: 'string' },
          credential: { type: 'object' },
          requestId: { type: 'string' },
          noCredential: { type: 'boolean' },
        },
        required: ['name', 'provider'],
      },
      [MODEL_MANAGER_TOOLS.updateModel]: {
        type: 'object',
        properties: AGENT_MODEL_INPUTS,
        required: ['name'],
      },
      [MODEL_MANAGER_TOOLS.setDefaultModel]: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          organization: { type: 'string' },
          public: { type: 'boolean' },
          dryRun: { type: 'boolean' },
          mode: { type: 'string', enum: ['apply', 'commit'] },
        },
        required: ['name'],
      },
      [MODEL_MANAGER_TOOLS.deleteAgentModel]: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          organization: { type: 'string' },
          public: { type: 'boolean' },
          dryRun: { type: 'boolean' },
          mode: { type: 'string', enum: ['apply', 'commit'] },
        },
        required: ['name'],
      },
      [MODEL_MANAGER_TOOLS.replaceModelKey]: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          requestId: { type: 'string' },
          baseUrl: { type: 'string' },
          organization: { type: 'string' },
          public: { type: 'boolean' },
          dryRun: { type: 'boolean' },
          mode: { type: 'string', enum: ['apply', 'commit'] },
        },
        required: ['name', 'requestId'],
      },
      [MODEL_MANAGER_TOOLS.listAgentModels]: {
        type: 'object',
        properties: {
          organization: { type: 'string' },
          public: { type: 'boolean' },
        },
      },
    },
  };
}

/** A model agents call, as `list_models` and `get_model` answer it. */
function agentModel(
  namespace: string,
  model: ReturnType<
    ReturnType<typeof agentManagerFixtureState>['listModelConfigs']
  >[number],
) {
  return {
    namespace,
    name: model.name,
    provider: model.provider,
    model: model.model,
    displayName: model.displayName,
    default: model.default,
    accepted: model.accepted,
    keyState: model.resolvedRefs === false ? 'unresolved' : 'resolved',
    ready: model.accepted === true && model.resolvedRefs !== false,
    message: model.message ?? '',
  };
}

/** `create_model` or `update_model` on the models agent-manager's state holds. */
function writeAgentModel(
  installation: string,
  args: Record<string, unknown>,
  fields: Partial<OrganizationModelRequest>,
) {
  const agents = agentManagerFixtureState();
  const { namespace } = organizationPlace(agents, installation, args, {
    optional: true,
  });
  const { baseUrl, credential, organization, ...rest } = args;
  const reference = credential as { name: string; key: string } | undefined;
  const { model, commit } = agents.writeAgentModel(installation, {
    ...rest,
    ...fields,
    namespace,
    ...(baseUrl !== undefined && { endpoint: baseUrl }),
    ...(reference && {
      credentialSecret: reference.name,
      credentialKey: reference.key,
    }),
  } as OrganizationModelRequest);
  return {
    model,
    mode: args.mode === 'commit' ? 'commit' : 'apply',
    dryRun: args.dryRun === true,
    ...(commit && { commit }),
  };
}

/** model-manager's tools in fixture mode. */
export const modelManager: FixtureMcpServer = modelManagerFixtureServer();
