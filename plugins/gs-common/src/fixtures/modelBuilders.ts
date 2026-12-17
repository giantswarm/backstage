import { FIXTURE_INSTALLATION } from '../fixtureMode';
import {
  FOREIGN_ORGANIZATION,
  fixturePublicAgentsOf,
  SUBSCRIPTION_MODEL_CONFIG,
  type FixtureAgent,
  type FixtureInstallation,
  type FixtureOrganization,
  type FixtureShows,
} from './builders';

/**
 * The models (kagent's ModelConfigs) of each installation, which
 * agent-manager's fixture keeps: records only, which the agent-platform
 * fixtures turn into ModelConfigs. Drawn from no random number, so adding
 * them left every other list as it was.
 */

/**
 * The platform's namespace, where an installation keeps its own models: that
 * of an installation before the platform public namespace's change-over.
 */
export const FIXTURE_PLATFORM_NAMESPACE = 'kagent';

/** The ModelConfig every fixture agent reads: each namespace's default. */
export const FIXTURE_MODEL_CONFIG = 'default';

/** The Vertex AI model each organization has and no agent uses. */
export const UNUSED_VERTEX_MODEL = 'gemini-vertex';

/**
 * A second OpenAI model of the organization the person administers on
 * {@link FIXTURE_INSTALLATION}, which reads the key of its default model:
 * one credential that two models use.
 */
export const SHARED_KEY_MODEL = 'gpt-mini';

/** The installation's default model, which its Helm release renders. */
export const HELM_PLATFORM_MODEL = 'platform-default';

/**
 * Where the one model whose key Secret is missing lives: in the first
 * namespace of this installation, which no organization is, so
 * Customize › Models shows an Incomplete model, unused, owned by a bare
 * namespace.
 */
export const INCOMPLETE_MODEL_INSTALLATION = 'tarragon';
export const INCOMPLETE_MODEL = 'claude-direct';

/**
 * The model whose key Secret is missing in an organization the person is an
 * admin of: in both namespaces of the organization that shares
 * `triage-desk` (`fixturePublicAgentsOf`) on {@link FIXTURE_INSTALLATION},
 * whose agent-manager takes model writes. Each namespace holds one
 * Incomplete model, which Replace key in its page's actions menu turns
 * Configured.
 */
export const INCOMPLETE_ORGANIZATION_MODEL = 'claude-haiku';

/**
 * What a seeded model is: an organization's default, which its agents use;
 * the same model where nobody marked it the default, in the organization
 * that is missing from git, which the person administers;
 * the Vertex AI model no agent uses; the model whose key Secret is missing,
 * in a namespace no organization owns, or in either namespace of an
 * organization the person administers; the installation's own default, which
 * Helm renders; and the default of a public namespace: of an organization
 * the person administers, or of another organization
 * ({@link FOREIGN_ORGANIZATION}), which agent-manager asserts.
 */
export const MODEL_STATES = [
  'organizationDefault',
  'organizationNoDefault',
  'unused',
  'incomplete',
  'organizationIncomplete',
  'ownPublicIncomplete',
  'platform',
  'ownPublicDefault',
  'foreignPublicDefault',
  'subscription',
  'organizationSharedKey',
] as const;
export type ModelState = (typeof MODEL_STATES)[number];

/** A model of a namespace, as agent-manager's fixture seeds it. */
export type FixtureModelConfig = FixtureShows & {
  installation: string;
  namespace: string;
  name: string;
  /** The name the pages list it by, where it has one of its own. */
  displayName?: string;
  state: ModelState;
};

/** What each kind of model shows on its page, by its state. */
const MODEL_SHOWS: Record<ModelState, string> = {
  organizationDefault:
    "An organization's default model, Configured and used by its agents, with spend per day on Usage.",
  organizationNoDefault:
    "An organization's model its agents use, which nobody marked as the default: Set as default, and its organization's page tells its admins No default model, with Models.",
  unused:
    'A Configured Vertex AI model no agent uses: Set as default, Used by (0), and a note that Usage does not meter Vertex AI.',
  incomplete:
    'An Incomplete model: Agents cannot use this model, as the API key it needs cannot be found; Usage shows no calls.',
  organizationIncomplete:
    'An Incomplete model of your organization, its key missing: Incomplete with its hint, and Replace key in the actions menu, which, once the new key is saved, turns it Configured.',
  ownPublicIncomplete:
    "An Incomplete model of your organization's public namespace, its key missing: Incomplete with its hint, the Public badge, and Replace key in the actions menu, which, once the new key is saved, turns it Configured.",
  platform:
    "The installation's default model in its platform namespace, managed by Helm: no Edit, and a note that Helm would revert edits.",
  ownPublicDefault:
    "The default model of your organization's public namespace: Public, and Edit, saved through agent-manager.",
  foreignPublicDefault:
    "The default model of another organization's public namespace: no Edit, and a note that agent-manager would revert edits.",
  organizationSharedKey:
    "A second model of your organization that reads its default model's key: Customize › Credentials lists that key once, used by both models.",
  subscription:
    "A person's own ChatGPT login, named ChatGPT (your subscription), which an agent of the namespace runs on: its sessions show no cost.",
};

/**
 * What a model of a namespace shows on an installation the portal cannot
 * reach through muster: the page reads the model from the cluster, and
 * agent-manager does not answer. Not the incomplete one, whose problem the
 * page leads with, nor the platform's, which Helm manages.
 */
const UNREACHABLE_SHOWS =
  'A model on an installation whose muster the portal cannot reach: Could not check whether you can delete this model, and the owner shown as its namespace.';

/**
 * Each installation's models: in each organization namespace its default
 * and the unused Vertex AI model; the default of each public namespace that
 * shares an agent; the platform namespace's default, which Helm renders;
 * on {@link INCOMPLETE_MODEL_INSTALLATION}, the model whose key is missing;
 * and on {@link FIXTURE_INSTALLATION}, {@link INCOMPLETE_ORGANIZATION_MODEL}
 * in both namespaces of the organization that shares its own public agent;
 * and {@link SUBSCRIPTION_MODEL_CONFIG} in the namespace of each agent that
 * runs on it.
 */
export function buildModels(
  installations: readonly Pick<FixtureInstallation, 'name' | 'state'>[],
  organizations: readonly FixtureOrganization[],
  agents: readonly Pick<
    FixtureAgent,
    'installation' | 'namespace' | 'modelConfig'
  >[] = [],
): FixtureModelConfig[] {
  const models: FixtureModelConfig[] = [];
  for (const { name: installation, state: reach } of installations) {
    const model = (
      namespace: string,
      name: string,
      state: ModelState,
      displayName?: string,
    ) =>
      models.push({
        installation,
        namespace,
        name,
        ...(displayName && { displayName }),
        state,
        shows:
          reach === 'unreachable' &&
          state !== 'incomplete' &&
          state !== 'platform'
            ? UNREACHABLE_SHOWS
            : MODEL_SHOWS[state],
      });
    const ofInstallation = organizations.filter(
      organization => organization.installation === installation,
    );
    const publicAgents = fixturePublicAgentsOf(organizations, installation);
    // The organization whose models miss their key: the one that shares its
    // own public agent, so both its namespaces show the state.
    const keyless =
      installation === FIXTURE_INSTALLATION
        ? publicAgents.find(
            agent => agent.organization !== FOREIGN_ORGANIZATION.name,
          )?.organization
        : undefined;
    const keylessModel = (namespace: string, state: ModelState) =>
      model(namespace, INCOMPLETE_ORGANIZATION_MODEL, state, 'Claude Haiku');
    for (const { name, namespace, state } of ofInstallation) {
      if (namespace) {
        model(
          namespace,
          FIXTURE_MODEL_CONFIG,
          state === 'orphaned'
            ? 'organizationNoDefault'
            : 'organizationDefault',
        );
        model(namespace, UNUSED_VERTEX_MODEL, 'unused', 'Gemini on Vertex AI');
        if (name === keyless) {
          keylessModel(namespace, 'organizationIncomplete');
          model(
            namespace,
            SHARED_KEY_MODEL,
            'organizationSharedKey',
            'GPT mini',
          );
        }
      }
    }
    for (const { namespace, organization } of publicAgents) {
      model(
        namespace,
        FIXTURE_MODEL_CONFIG,
        organization === FOREIGN_ORGANIZATION.name
          ? 'foreignPublicDefault'
          : 'ownPublicDefault',
      );
      if (organization === keyless) {
        keylessModel(namespace, 'ownPublicIncomplete');
      }
    }
    const subscribed = new Set(
      agents
        .filter(
          agent =>
            agent.installation === installation &&
            agent.modelConfig === SUBSCRIPTION_MODEL_CONFIG,
        )
        .map(agent => agent.namespace),
    );
    for (const namespace of subscribed) {
      model(namespace, SUBSCRIPTION_MODEL_CONFIG, 'subscription');
    }
    const first = ofInstallation.find(o => o.namespace)?.namespace;
    if (installation === INCOMPLETE_MODEL_INSTALLATION && first) {
      model(first, INCOMPLETE_MODEL, 'incomplete', 'Claude Sonnet');
    }
    model(FIXTURE_PLATFORM_NAMESPACE, HELM_PLATFORM_MODEL, 'platform');
  }
  return models;
}
