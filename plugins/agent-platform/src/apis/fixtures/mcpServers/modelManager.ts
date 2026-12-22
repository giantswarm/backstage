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
        models: models.map(model => ({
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
        })),
      };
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
      const name = text(args, 'name');
      const model = agents
        .listModelConfigs(installation, namespace)
        .find(candidate => candidate.name === name);
      if (!model?.credentialSecret || !model.credentialKey) {
        throw new Error(
          'invalid_request: this model has no API key reference to replace',
        );
      }
      const mode = args.mode === 'commit' ? 'commit' : 'apply';
      const { commit } = agents.replaceCredential(installation, {
        namespace,
        secret: model.credentialSecret,
        key: model.credentialKey,
        requestId: text(args, 'newKeyRequestId'),
        ...(mode === 'commit' && { mode }),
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
          newKeyRequestId: { type: 'string' },
          organization: { type: 'string' },
          public: { type: 'boolean' },
          dryRun: { type: 'boolean' },
          mode: { type: 'string', enum: ['apply', 'commit'] },
        },
        required: ['name', 'newKeyRequestId'],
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

/** model-manager's tools in fixture mode. */
export const modelManager: FixtureMcpServer = modelManagerFixtureServer();
