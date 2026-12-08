import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  tagsFieldUpdaters,
  type TagsFieldUpdaters,
  draftProblem,
  useSessionDraft,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  supportsTags,
  type AgentManagerAgent,
  type AgentPluginEntry,
  type AgentSkillEntry,
  type WriteMode,
  type AgentApprovalSetting,
} from '../../lib/agentManager';
import { useAgentManagerInfo } from '../../hooks/useAgentManager';
import type { AgentApprovalDraft } from '../../lib/agentApproval';
import { useToolsetSelectorLimit } from '../../hooks/useToolsetSelectorLimit';
import {
  changedFields,
  editStateOf,
  editStateOfForm,
  skillEntryKey,
} from '../../lib/agentEdit';
import { slugify } from '../../lib/slugify';
import {
  defaultTenant,
  ownerOf,
  tenantGroups,
  tenantKindOf,
  type TenantKind,
} from '../../lib/tenants';
import { systemMessageProblem } from '../../lib/systemMessage';
import { egressProblem, parseEgressText } from '../../lib/egress';
import type { HarnessRuntime } from '@giantswarm/backstage-plugin-kubernetes-react';
import { isCodingRuntime, type HarnessChoice } from '../../lib/harnesses';
import { DiscoveredSkill, skillId } from '../../lib/skills';
import {
  allSkillNamesOf,
  DiscoveredPlugin,
  pluginEntryKey,
  pluginId,
  pluginRunsOn,
  SelectedPlugin,
} from '../../lib/plugins';
import {
  publicAgentRefused,
  type PublicAgentTarget,
} from '../../lib/publicNamespaces';
import { withoutSignInTool } from '../../lib/signInTool';
import {
  normalizeSelection,
  type PublicNamespaceCheck,
  publicToolNamespaces,
  selectionForTenant,
  toggleSelector,
  toolsetProblems,
} from '../../lib/toolset';
import {
  createAgentsRefusedIn,
  createAgentsRefusedOn,
  ORGANIZATIONS_CAPABILITY,
  type OrganizationDirectory,
} from '../../lib/organizations';
import { useOrganizationDirectory } from '../OrganizationDirectoryProvider';

/** Why a form has no tenant choices: see `NewAgentFormState.tenantChoicesUnread`. */
export type TenantChoicesUnread = 'failed' | 'unlisted';

export type NewAgentFormState = {
  name: string;
  slug: string;
  description: string;
  /** Keywords to find the agent by, normalized and unique, as added. */
  tags: string[];
  /**
   * What the Tags field holds but has not added yet. Not part of the agent;
   * kept here so a draft that cannot be a tag blocks Continue like any other
   * invalid field.
   */
  tagDraft?: string;
  installation: string | undefined;
  /**
   * Creating only: the tenants (namespaces) on the installation in which the
   * person may create an agent, as agent-manager's `get_info` answers them
   * for the caller (`namespaces.managed`, a `SelfSubjectAccessReview` per
   * namespace). `undefined` until it has answered.
   */
  tenantChoices?: string[];
  /**
   * Creating only: the organization namespaces the person belongs to but may
   * not create agents in (`list_organizations`' `createAgents` false), which
   * the Organization field shows disabled with the reason. Never part of
   * {@link tenantChoices}. Set with them; not kept in the draft.
   */
  tenantChoicesBlocked?: string[];
  /**
   * Creating only: why there are no {@link tenantChoices} to pick from:
   * agent-manager's `get_info` could not be read on the installation
   * (`failed`), or it answered without a `managed` list (`unlisted`, an
   * agent-manager that does not say: no owner is required, and the create
   * call gets its own answer). Not kept in the draft.
   */
  tenantChoicesUnread?: TenantChoicesUnread;
  /**
   * Creating only: the tenant, one of {@link tenantChoices}, the agent is
   * created in -- the namespace its model, Harness and release live in.
   */
  tenant?: string;
  /**
   * Creating only: the public namespace of an organization picked as the
   * agent's Public owner (its admins only). While set, it is the one place
   * offered on its installation; picking Organization clears it, as does
   * another environment and Start over. Part of the draft, so a reload
   * keeps it.
   */
  publicAgent?: PublicAgentTarget;
  /**
   * Creating only: the tenant the person last picked themselves, so another
   * environment that offers it too picks it again instead of its default.
   * Part of the draft, cleared by Start over.
   */
  ownTenant?: string;
  /**
   * Creating only: the person's own last pick of each kind, so choosing
   * Organization again brings back theirs.
   */
  ownTenantByKind?: Partial<Record<TenantKind, string>>;
  modelConfigName: string | undefined;
  modelConfigNamespace: string | undefined;
  /**
   * The picked model's display name, for the plain summaries (the review
   * step's Model row). Undefined falls back to the ModelConfig's name.
   */
  modelDisplayName: string | undefined;
  /**
   * The Harness the agent runs on, when the person picked one other than the
   * platform Harness. Undefined is the platform Harness: `harness` is then
   * left out of the request and agent-manager composes its own.
   */
  harness: HarnessChoice | undefined;
  /**
   * The name of a picked Harness a later installation or model change dropped,
   * until the person picks a runtime again: what tells them the pick is gone.
   */
  droppedHarness: string | undefined;
  systemMessage: string;
  /**
   * Extra HTTP(S) origins the agent may reach, one per line as typed
   * (`Agent.spec.egress`). Empty means none beyond what its revision compiles.
   */
  egressText: string;
  /**
   * Names of the namespace's EgressPolicies the agent picks
   * (`Agent.spec.egressPolicyRefs`), in the order picked. Always empty on a
   * coding Harness, which reaches its platform list only.
   */
  egressPolicyRefs: string[];
  /**
   * The organization's own connectors the agent binds (`connectors`), names
   * of `list_organization_connectors`, in the order picked. Empty outside an
   * organization and on a coding Harness, which takes none.
   */
  connectors: string[];
  /**
   * agent-manager's refusal of {@link connectors}, in its own words, as the
   * review step's dry run or write reported it: the Tools step shows it by
   * its connectors while the selection is the one refused. Not part of the
   * agent; never kept in a draft.
   */
  connectorsRefusal?: ConnectorsRefusal;
  /**
   * The extra origins and EgressPolicies a move to a coding Harness took out,
   * which reaches its platform list only: what tells the person they are
   * gone, once. Replaced by the next Harness pick; never kept in a draft.
   */
  droppedEgress?: DroppedEgress;
  /**
   * The agent runs on a coding Harness, whose egress the platform sets: the
   * form shows no Extra egress origins, so they are not checked, and creating
   * drops what was entered (`droppedEgress`). Set by the details step once
   * the runtime is known (`setEgressSetByPlatform`); never kept in a draft.
   */
  egressSetByPlatform?: boolean;
  /**
   * The name of the workspace the agent's Sessions start in unless the person
   * picks another or none (written as `<namespace>/<name>`, see
   * `lib/defaultWorkspace`). `''` for none, the start.
   */
  defaultWorkspace: string;
  /**
   * Skills the user picked, in selection order, each with the commit the
   * skills step showed — the pin agent-manager writes. Optional — may be empty.
   */
  selectedSkills: DiscoveredSkill[];
  /**
   * Editing only: the agent's skills no configured repository lists (another
   * repository, an OCI digest), kept exactly as pinned until removed. Always
   * empty when creating.
   */
  keptSkills: AgentSkillEntry[];
  /**
   * The plugins the person picked, in selection order, each at the commit the
   * skills step showed (an edited agent's at its pin). Optional.
   */
  selectedPlugins: SelectedPlugin[];
  /**
   * Editing only: the agent's plugins no configured repository lists, kept
   * exactly as pinned until removed. Always empty when creating.
   */
  keptPlugins: AgentPluginEntry[];
  /**
   * The agent's toolset as selected: inline selectors (`preset:`, `server:`,
   * `workflow:`, `tool:`), in selection order. Starts empty on purpose —
   * nothing the author did not consciously add — and empty is a complete
   * answer: no tools. The wizard declares that as `preset:none`
   * (`declaredToolset`), so `preset:none` itself never sits in this list.
   */
  toolset: string[];
  /**
   * The namespaces of the tools picked one by one (`tool:x_<namespace>_…`)
   * that the organization directory has named public while the form held
   * them, on the form's environment: another environment drops those tools
   * also where the directory cannot say it at that moment (it still reads
   * the environment left, that read failed, or the installation inventory
   * cannot read it). Only added to while the environment stays; part of the
   * draft, so a restored one keeps it. Not part of the agent.
   */
  publicToolNamespaces?: string[];
  /**
   * The Tools step's *Nothing outside the chat*: the toolset is empty and the
   * step's selection below is turned off until another access level is
   * picked. Declared like any empty selection (`preset:none`); while editing,
   * it also counts as a change for an agent that declares no toolset.
   */
  toolsChatOnly?: boolean;
  /**
   * The preset the Tools step compacts the toolset against (B1, R2-1): the
   * one the toolset was built on, kept once a change wrote it out, so undoing
   * that change collapses back to it. Held here rather than in the step, so a
   * step round trip keeps it as long as the draft (R2 re-review N2). Not part
   * of the agent: nothing saves it.
   */
  toolsetBase?: string;
  /**
   * The person removed the sign-in tool the wizard adds for a connector that
   * needs it (`lib/signInTool`), so it is not added again. Set only by that
   * removal on the Tools step; *Add it back*, the last such connector going,
   * or *Nothing outside the chat* clears it.
   */
  signInToolDeclined?: boolean;
  /**
   * The approval settings on the tool list's entries, by selector, and the
   * list's default (tool approval). A setting on a selector no longer
   * selected is kept but not saved, so picking it again brings it back.
   */
  approval?: AgentApprovalDraft;
};

/** agent-manager's refusal of the selected connectors. */
export type ConnectorsRefusal = {
  /** The selection it refused. */
  connectors: string[];
  messages: string[];
};

/** What a move to a coding Harness took out of the form, as entered. */
export type DroppedEgress = {
  origins: string[];
  policies: string[];
};

/**
 * The wizard in edit mode: the agent it changes, as agent-manager read it when
 * the wizard opened (the baseline the review compares against), and how a save
 * lands. The technical name, installation, namespace and Harness are fixed.
 */
export type AgentWizardEdit = {
  agent: AgentManagerAgent;
  installation: string;
  /** `apply` saves live; `commit` (an agent applied from git) opens a PR. */
  writeMode: WriteMode;
  /** The agent's page: where Close leads and a saved change lands. */
  detailHref: string | undefined;
};

export type NewAgentFormContextValue = TagsFieldUpdaters & {
  state: NewAgentFormState;
  /** Set when the wizard edits an existing agent rather than creating one. */
  edit: AgentWizardEdit | undefined;
  setName: (name: string) => void;
  setSlug: (slug: string) => void;
  setDescription: (description: string) => void;
  setInstallation: (installation: string | undefined) => void;
  /**
   * Sets {@link NewAgentFormState.tenantChoices}. The tenant held stays when
   * it is still a choice; else the person's own last pick, when it is one
   * (it survives an environment change); else the platform, or the first
   * choice offered where the platform is none. `blocked` sets
   * {@link NewAgentFormState.tenantChoicesBlocked}; a held tenant that is
   * blocked stays held, so the form refuses it with the reason instead of
   * moving the agent to another organization unseen.
   */
  setTenantChoices: (choices: string[], blocked?: string[]) => void;
  /** Sets {@link NewAgentFormState.tenantChoicesUnread}. */
  setTenantChoicesUnread: (unread: TenantChoicesUnread | undefined) => void;
  /**
   * Creates the agent in an organization's public namespace (its
   * installation picked with it), or, with `undefined`, offers the owners of
   * the person's organizations again.
   */
  setPublicAgent: (target: PublicAgentTarget | undefined) => void;
  /** Picks the tenant; a model of another namespace is dropped. */
  selectTenant: (tenant: string) => void;
  /**
   * Chooses the kind of owner (Platform, Organization, Other namespace) and
   * picks a tenant of it at once, so the kind's dropdown always has a value:
   * the person's own last pick of that kind where it is still a choice, else
   * the kind's first.
   */
  selectTenantKind: (kind: TenantKind) => void;
  selectModelConfig: (
    name: string,
    namespace: string,
    displayName?: string,
  ) => void;
  /** Undefined picks the platform Harness. */
  selectHarness: (harness: HarnessChoice | undefined) => void;
  setSystemMessage: (systemMessage: string) => void;
  setEgressText: (egressText: string) => void;
  /** Sets {@link NewAgentFormState.egressSetByPlatform}. */
  setEgressSetByPlatform: (setByPlatform: boolean) => void;
  /** Replaces the picked EgressPolicies (names, in the order picked). */
  setEgressPolicyRefs: (names: string[]) => void;
  /** Replaces the organization's connectors picked (names, in order). */
  setConnectors: (names: string[]) => void;
  /**
   * Records agent-manager's refusal of the selected connectors, or clears it
   * with `undefined`.
   */
  setConnectorsRefusal: (refusal: ConnectorsRefusal | undefined) => void;
  /** `''` removes the default workspace. */
  setDefaultWorkspace: (defaultWorkspace: string) => void;
  /** Adds the skill if not selected, removes it if already selected. */
  toggleSkill: (skill: DiscoveredSkill) => void;
  /** Editing only: drops one of the kept skills (see `keptSkills`). */
  removeKeptSkill: (skill: AgentSkillEntry) => void;
  /**
   * Adds the plugin if not picked, removes it if picked. A Claude Code plugin
   * is added whole; an Agent Plugins package with every skill it lists.
   */
  togglePlugin: (plugin: DiscoveredPlugin) => void;
  /**
   * An Agent Plugins package: enables every skill it lists at the commit the
   * skills step shows, and pins it to that commit.
   */
  selectAllPluginSkills: (plugin: DiscoveredPlugin) => void;
  /**
   * An Agent Plugins package: enables or disables one of its skills. The
   * package is picked while at least one of its skills is enabled.
   */
  togglePluginSkill: (plugin: DiscoveredPlugin, skill: string) => void;
  /** Editing only: drops one of the kept plugins (see `keptPlugins`). */
  removeKeptPlugin: (plugin: AgentPluginEntry) => void;
  /**
   * Drops the picked plugins a Harness of this runtime cannot load (Claude
   * Code plugins off the `claude` Harness), so a runtime changed after the
   * skills step sends none agent-manager would refuse.
   */
  dropPluginsNotRunningOn: (runtime: HarnessRuntime | undefined) => void;
  /**
   * Adds the selector if absent, removes it if present. `preset:full` replaces
   * the whole selection and adding anything else drops it; `preset:none` clears
   * the selection, since no tools is the empty selection (see `toggleSelector`).
   */
  toggleToolsetSelector: (selector: string) => void;
  /**
   * Replaces the whole selection — start from an existing agent's toolset, or
   * clear it. `preset:none` in the list is dropped: it is the empty selection.
   */
  setToolset: (selectors: string[]) => void;
  /**
   * *Nothing outside the chat*: clears the toolset and the organization's
   * connectors, and turns the step's selection off (`toolsChatOnly`). Any other toolset change turns it on
   * again.
   */
  setToolsChatOnly: () => void;
  /** Sets or clears {@link NewAgentFormState.toolsetBase}. */
  setToolsetBase: (base: string | undefined) => void;
  /** Sets an entry's approval setting, or removes it (`undefined`). */
  setApprovalSetting: (
    selector: string,
    setting: AgentApprovalSetting | undefined,
  ) => void;
  /** Sets the tool list's default approval setting, or removes it. */
  setApprovalDefault: (setting: AgentApprovalSetting | undefined) => void;
  /** Sets {@link NewAgentFormState.signInToolDeclined}. */
  setSignInToolDeclined: (declined: boolean) => void;
  /**
   * Whether selectors satisfy the grammar and the advertised count. The empty
   * selection represents no tools. Server validation checks the remaining
   * constraints.
   */
  isToolsetValid: boolean;
  /** Why the toolset cannot be applied, empty when it can. */
  toolsetProblems: string[];
  maxInlineSelectors?: number;
  reset: () => void;
  /**
   * The kept draft has been looked for (see `persistDraft`): until then the
   * create steps wait, so a reload on a later step is not sent back to the
   * first one before its draft is in. Always true without a draft.
   */
  isDraftLoaded: boolean;
  /**
   * The form came back with a kept draft and the person has neither started
   * over nor closed the note that says so, nor moved on from the step it
   * showed on.
   */
  isDraftRestored: boolean;
  /**
   * The wizard step the note about the restored draft showed on, once a step
   * claimed it (`claimDraftNotice`): another step closes it instead.
   */
  draftNoticeStep: string | undefined;
  /** Records the step the note shows on; the first claim stands. */
  claimDraftNotice: (step: string) => void;
  /** Closes the note about the restored draft; the draft stays. */
  dismissDraftNotice: () => void;
  /**
   * Drops the kept draft and empties the form: "Start over", "Discard
   * changes", and a created agent.
   */
  discardDraft: () => void;
  /**
   * Drops the kept draft but keeps the form as it is: a pull request was
   * proposed, and the review step still shows it. A further change is kept
   * again.
   */
  clearSavedDraft: () => void;
  /**
   * Whether leaving now would lose the person's work, so the wizard's Close
   * and Cancel ask first. Editing: any change the review would save.
   * Creating: anything typed or chosen beyond the start — the environment
   * and model are left out, since the form picks those itself.
   */
  isDirty: boolean;
  /**
   * Whether the installation's agent-manager keeps tags. False until its
   * `get_info` is read: the Tags field is shown, and its problems count, only
   * while true.
   */
  tagsOffered: boolean;
  /** An edited agent's tags as read, for the Tags field; none on create. */
  storedTags: readonly string[];
  /** True when the form has no validation errors. */
  isComplete: boolean;
  /**
   * Human-readable validation problems, in form order. Empty when the form is
   * valid. Drives the submit-time feedback.
   */
  validationErrors: string[];
  /**
   * The same problems by the field each belongs to, for the per-field
   * feedback: the field shows its own message once a Continue is blocked.
   */
  fieldErrors: NewAgentFieldErrors;
};

/** The step-1 fields a validation problem can belong to. */
export type NewAgentField =
  | 'name'
  | 'tags'
  | 'systemMessage'
  | 'installation'
  | 'tenant'
  | 'model'
  | 'slug'
  | 'egress';

export type NewAgentFieldErrors = Partial<Record<NewAgentField, string>>;

const initialState: NewAgentFormState = {
  name: '',
  slug: '',
  description: '',
  tags: [],
  installation: undefined,
  modelConfigName: undefined,
  modelConfigNamespace: undefined,
  modelDisplayName: undefined,
  harness: undefined,
  droppedHarness: undefined,
  // An empty prompt is omitted from the spec so the chart supplies its default.
  systemMessage: '',
  egressText: '',
  egressPolicyRefs: [],
  connectors: [],
  defaultWorkspace: '',
  selectedSkills: [],
  keptSkills: [],
  selectedPlugins: [],
  keptPlugins: [],
  toolset: [],
  // A new agent starts at the Tools step's *Nothing outside the chat* (T81):
  // nothing the author did not consciously add.
  toolsChatOnly: true,
};

// RFC1123 DNS label: the slug becomes the Agent name and the
// HelmRelease name, so it must be a valid k8s object name
// (lowercase alphanumerics and hyphens, no leading/trailing hyphen, ≤63 chars).
const DNS_LABEL_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

function isValidSlug(slug: string): boolean {
  return slug.length <= 63 && DNS_LABEL_PATTERN.test(slug);
}

/**
 * What a create draft keeps (`useSessionDraft`): everything entered and picked
 * on the four steps, as plain data. The tenant choices are left out -- they are
 * the installation's answer, read again -- and the form holds no secret or
 * token to leave out.
 */
type NewAgentDraft = {
  state: Omit<
    NewAgentFormState,
    | 'tenantChoices'
    | 'droppedEgress'
    | 'egressSetByPlatform'
    | 'connectorsRefusal'
  >;
  slugEdited: boolean;
};

/** Bumped when {@link NewAgentDraft}'s shape changes: an older draft is dropped. */
const DRAFT_VERSION = 1;

/** The draft's name in the storage key, with the person's entity ref. */
export const NEW_AGENT_DRAFT_NAME = 'agent-platform-new-agent';

/** A new agent's form holds work of the person's own (see `isDirty`). */
function hasCreateInput(state: NewAgentFormState): boolean {
  return (
    [
      state.name,
      state.slug,
      state.description,
      state.systemMessage,
      state.egressText,
      state.tagDraft ?? '',
    ].some(text => text.trim() !== '') ||
    state.harness !== undefined ||
    state.egressPolicyRefs.length > 0 ||
    state.connectors.length > 0 ||
    state.defaultWorkspace !== '' ||
    state.tags.length > 0 ||
    state.selectedSkills.length > 0 ||
    state.selectedPlugins.length > 0 ||
    state.toolset.length > 0 ||
    state.toolsChatOnly !== initialState.toolsChatOnly ||
    // A Public owner picked: kept as a draft, so a reload creates the agent
    // where it was picked.
    state.publicAgent !== undefined
  );
}

/**
 * The state with `tenant` picked by the person themselves ({@link withTenant}),
 * remembered as their own pick, overall and of its kind.
 */
function withOwnTenant(
  state: NewAgentFormState,
  tenant: string,
  directory: OrganizationDirectory,
  platform: string | undefined,
  isPublicNamespace: PublicNamespaceCheck,
): NewAgentFormState {
  return withTenant(
    {
      ...state,
      ownTenant: tenant,
      ownTenantByKind: {
        ...state.ownTenantByKind,
        [tenantKindOf(tenant, directory, platform)]: tenant,
      },
    },
    tenant,
    platform,
    isPublicNamespace,
  );
}

/**
 * The state with `tenant` picked: the agent's namespace, so a model (and the
 * Harness it brought) of another namespace is dropped, and the model picker
 * preselects the tenant's default instead. EgressPolicies are the namespace's
 * own, so the picked ones go too, and so do the connectors of another
 * organization's namespace ({@link selectionForTenant}), but not those of a
 * public namespace (`isPublicNamespace`), and the organization's own connectors
 * picked. `platform`: the platform's namespace on the form's installation,
 * as its `get_info` names it.
 */
function withTenant(
  state: NewAgentFormState,
  tenant: string | undefined,
  platform: string | undefined,
  isPublicNamespace: PublicNamespaceCheck,
): NewAgentFormState {
  if (state.tenant === tenant) {
    return state;
  }
  const toolset = selectionForTenant(
    state.toolset,
    state.tenant,
    tenant,
    platform,
    isPublicNamespace,
  );
  if (!state.modelConfigNamespace || state.modelConfigNamespace === tenant) {
    return { ...state, tenant, toolset, egressPolicyRefs: [], connectors: [] };
  }
  return {
    ...state,
    tenant,
    toolset,
    egressPolicyRefs: [],
    connectors: [],
    modelConfigName: undefined,
    modelConfigNamespace: undefined,
    modelDisplayName: undefined,
    harness: undefined,
    droppedHarness: state.harness?.name ?? state.droppedHarness,
  };
}

/**
 * The state with its extra origins and EgressPolicies taken out, and what was
 * taken out recorded for the notice; unchanged when there was none.
 */
function withEgressDropped(state: NewAgentFormState): NewAgentFormState {
  const origins = parseEgressText(state.egressText);
  const policies = state.egressPolicyRefs;
  if (origins.length === 0 && policies.length === 0) {
    return state;
  }
  return {
    ...state,
    egressText: '',
    egressPolicyRefs: [],
    droppedEgress: { origins, policies },
  };
}

/**
 * The agent as the form compares an edit with: without the sign-in tool,
 * which the form leaves to the Tools step (`formStateOfAgent`), so opening the
 * editor is not a change of the person's.
 */
function baselineOf(agent: AgentManagerAgent): AgentManagerAgent {
  return agent.toolset
    ? { ...agent, toolset: withoutSignInTool(agent.toolset) }
    : agent;
}

const NO_TAGS: readonly string[] = [];

const NewAgentFormContext = createContext<NewAgentFormContextValue | undefined>(
  undefined,
);

/**
 * The state with an Agent Plugins package picked with every skill it lists,
 * pinned to the commit the skills step shows: the names are read at that
 * commit, so a package an edited agent pinned earlier moves its pin with
 * them, or it would name skills its pinned commit may not have. Unchanged
 * for a package that lists no skills, whose empty selection would load
 * nothing.
 */
function withAllPluginSkills(
  prev: NewAgentFormState,
  plugin: DiscoveredPlugin,
): NewAgentFormState {
  const skills = allSkillNamesOf(plugin);
  if (skills.length === 0) {
    return prev;
  }
  const id = pluginId(plugin);
  const picked = { plugin, skills };
  return {
    ...prev,
    selectedPlugins: prev.selectedPlugins.some(
      selected => pluginId(selected.plugin) === id,
    )
      ? prev.selectedPlugins.map(selected =>
          pluginId(selected.plugin) === id ? picked : selected,
        )
      : [...prev.selectedPlugins, picked],
  };
}

/**
 * The wizard's state, shared by its steps. Creating starts empty; editing
 * (`edit` with `initialState`, see `EditAgentPage`) starts from the agent and
 * keeps its technical name fixed — renaming never re-derives it.
 *
 * With `persistDraft`, creating keeps a draft in the tab's `sessionStorage`
 * per person (`useSessionDraft`), so a reload, a sign-in redirect, Back or a
 * link followed in the same tab does not lose the input: the form comes back
 * with it. Editing never keeps one; it starts from the agent each time.
 */
export function NewAgentFormProvider({
  children,
  edit,
  initialState: seed = initialState,
  persistDraft = false,
}: {
  children: ReactNode;
  edit?: AgentWizardEdit;
  initialState?: NewAgentFormState;
  persistDraft?: boolean;
}) {
  const [state, setState] = useState<NewAgentFormState>(seed);
  // The slug auto-derives from the name until the user edits it by hand — and
  // never while editing: an existing agent's technical name cannot change.
  const [slugEdited, setSlugEdited] = useState(Boolean(edit));
  const [draftNoticeStep, setDraftNoticeStep] = useState<string>();

  const { info: agentManagerInfo } = useAgentManagerInfo(state.installation);
  const maxInlineSelectors = useToolsetSelectorLimit(state.installation);
  const { directory, platformNamespaceOf, publicOwnerOf, isLoadingOf } =
    useOrganizationDirectory();
  // The platform's namespace on an installation, as its `get_info` names it.
  const platformOf = useCallback(
    (installation: string | undefined) =>
      platformNamespaceOf(installation ?? ''),
    [platformNamespaceOf],
  );
  // Whether a namespace of an installation is a public namespace, as
  // agent-manager names the namespace's organization: its connectors stay
  // when the owner changes, and go with the installation. While the
  // directory still reads the installation, any namespace it names no
  // organization for may be one (`undefined`): its servers stay rather than
  // go without a word, and nothing goes for being public.
  const publicNamespaceOf = useCallback(
    (installation: string | undefined) =>
      (namespace: string): boolean | undefined => {
        if (publicOwnerOf(installation ?? '', namespace) !== undefined) {
          return true;
        }
        return isLoadingOf(installation ?? '') ? undefined : false;
      },
    [publicOwnerOf, isLoadingOf],
  );
  // The same check on a change of environment, for the one left: a namespace
  // whose picked tools the form recorded as public (`publicToolNamespaces`)
  // is public, whatever the directory can say now.
  const publicNamespaceLeftOf = useCallback(
    (prev: NewAgentFormState): PublicNamespaceCheck => {
      const isPublic = publicNamespaceOf(prev.installation);
      return namespace =>
        prev.publicToolNamespaces?.includes(namespace) || isPublic(namespace);
    },
    [publicNamespaceOf],
  );
  // Records the public namespaces of the tools picked one by one
  // (`publicToolNamespaces`) once the directory names them: when a tool is
  // picked, or later, when the directory has read the installation.
  useEffect(() => {
    setState(prev => {
      const recorded = publicToolNamespaces(
        prev.toolset,
        prev.publicToolNamespaces,
        publicNamespaceOf(prev.installation),
      );
      return recorded === prev.publicToolNamespaces
        ? prev
        : { ...prev, publicToolNamespaces: recorded };
    });
  }, [publicNamespaceOf, state.toolset, state.installation]);
  // Where agent-manager serves the organization tools, the choices are the
  // organizations the person belongs to.
  const byOrganization =
    agentManagerInfo?.capabilities?.[ORGANIZATIONS_CAPABILITY] === true;
  const tagsOffered = supportsTags(agentManagerInfo);

  // Text left in a Tags field the installation does not offer is out of
  // sight, so it does not make the form one to keep.
  const isDirtyCreate =
    !edit &&
    hasCreateInput(tagsOffered ? state : { ...state, tagDraft: undefined });
  const draftValue = useMemo<NewAgentDraft>(() => {
    // The notice of a removal is said once, and whether the platform sets the
    // egress is read again, like the tenant choices.
    const {
      tenantChoices: _choices,
      tenantChoicesBlocked: _blocked,
      tenantChoicesUnread: _unread,
      droppedEgress: _dropped,
      egressSetByPlatform: _setByPlatform,
      connectorsRefusal: _refusal,
      ...kept
    } = state;
    return { state: kept, slugEdited };
  }, [state, slugEdited]);
  const onRestore = useCallback((draft: NewAgentDraft) => {
    setState({
      ...initialState,
      ...draft.state,
      tenantChoices: undefined,
      tenantChoicesBlocked: undefined,
    });
    setSlugEdited(draft.slugEdited);
  }, []);
  const draft = useSessionDraft<NewAgentDraft>({
    name: persistDraft && !edit ? NEW_AGENT_DRAFT_NAME : undefined,
    value: draftValue,
    isDirty: isDirtyCreate,
    version: DRAFT_VERSION,
    onRestore,
  });
  const {
    clear: clearDraft,
    isLoaded: isDraftLoaded,
    wasRestored: isDraftRestored,
    dismissRestored: dismissDraftNotice,
  } = draft;

  // An edited agent's tags as read: past the limit they may stay.
  const storedTags = useMemo(
    () => (edit ? editStateOf(edit.agent).tags : NO_TAGS),
    [edit],
  );
  const tagUpdaters = useMemo(
    () => tagsFieldUpdaters<NewAgentFormState>(setState, storedTags),
    [storedTags],
  );

  const value = useMemo<NewAgentFormContextValue>(() => {
    // An empty system prompt is valid: the chart ships a default
    // agent.systemMessage, so an empty field means "use the chart default"
    // (agentSpecOf omits it). Only its length is checked.
    const fieldErrors: NewAgentFieldErrors = {};
    fieldErrors.systemMessage = systemMessageProblem(state.systemMessage);
    // Not shown on a coding Harness, so not checked there.
    fieldErrors.egress = state.egressSetByPlatform
      ? undefined
      : egressProblem(parseEgressText(state.egressText));
    // Not offered where agent-manager keeps no tags, so not checked there.
    fieldErrors.tags = tagsOffered
      ? draftProblem(state.tagDraft ?? '', state.tags, storedTags)
      : undefined;
    if (!state.name.trim()) {
      fieldErrors.name = 'Enter a name for the agent.';
    }
    if (state.slug.trim()) {
      // The slug is emitted verbatim as a k8s object name — reject anything that
      // isn't a valid DNS-1123 label so the deploy can't fail late at apply time.
      if (!isValidSlug(state.slug)) {
        fieldErrors.slug =
          'Technical name must be lowercase letters, numbers and hyphens (max 63 characters), e.g. my-agent';
      }
    } else if (state.name.trim()) {
      // Only flag a missing slug once there's a name (it derives from the name).
      fieldErrors.slug = 'Enter a technical name.';
    }
    if (!state.installation) {
      fieldErrors.installation = 'Choose an environment.';
    }
    // No agent is created without its place: Continue waits for agent-manager
    // to say where the person may create, and stops where it could not. An
    // agent-manager that answers without a list says nothing either way
    // (`useCreatesAgentsNowhere` counts it as one the person may create on):
    // the create call gets its own answer.
    if (
      !edit &&
      state.publicAgent &&
      state.installation === state.publicAgent.installation &&
      state.tenantChoices?.length === 0
    ) {
      // agent-manager does not list the public namespace among those the
      // person may create agents in: only the organization's admins may.
      fieldErrors.tenant = publicAgentRefused(state.publicAgent.organization);
    } else if (
      !edit &&
      state.installation &&
      state.tenant &&
      state.tenantChoicesBlocked?.includes(state.tenant)
    ) {
      // Held, as a draft brought it back, but the person may not create
      // agents there: never submitted. Where they may create in none of
      // their organizations, there is no other one to choose.
      fieldErrors.tenant =
        state.tenantChoices?.length === 0
          ? createAgentsRefusedOn(state.installation)
          : createAgentsRefusedIn(
              ownerOf(state.tenant, directory, platformOf(state.installation)),
            );
    } else if (
      !edit &&
      state.installation &&
      state.tenant &&
      state.tenantChoices === undefined &&
      state.tenantChoicesUnread !== 'unlisted'
    ) {
      // Held, as a draft brought it back, before agent-manager said where
      // the person may create (or where it could not say): not submitted
      // until it is known to be one of theirs.
      fieldErrors.tenant =
        state.tenantChoicesUnread === 'failed'
          ? 'Could not read where you may create agents.'
          : 'Still reading where you may create agents.';
    } else if (
      !edit &&
      state.installation &&
      !state.tenant &&
      state.tenantChoicesUnread !== 'unlisted'
    ) {
      if (
        state.tenantChoices?.length === 0 &&
        state.tenantChoicesBlocked?.length
      ) {
        fieldErrors.tenant = createAgentsRefusedOn(state.installation);
      } else if (state.tenantChoices?.length === 0) {
        fieldErrors.tenant = byOrganization
          ? `You belong to no organization on ${state.installation}. Choose another environment, or ask to be added to an organization.`
          : `You may not create agents on ${state.installation}. Choose another environment, or ask your platform team for the agent-platform:editor role.`;
      } else if (state.tenantChoices) {
        // A guard only: a choice is always picked once there are choices
        // (`setTenantChoices`).
        fieldErrors.tenant = 'Choose an owner.';
      } else if (state.tenantChoicesUnread === 'failed') {
        fieldErrors.tenant = 'Could not read where you may create agents.';
      } else {
        fieldErrors.tenant = 'Still reading where you may create agents.';
      }
    }
    if (!state.modelConfigName || !state.modelConfigNamespace) {
      fieldErrors.model = 'Choose a model.';
    }
    // The list keeps its historical order (the summary's, and the tests').
    const validationErrors = (
      [
        'systemMessage',
        'egress',
        'name',
        'tags',
        'slug',
        'installation',
        'tenant',
        'model',
      ] as const
    )
      .map(field => fieldErrors[field])
      .filter((error): error is string => Boolean(error));
    const isComplete = validationErrors.length === 0;

    // Kept apart from `isComplete`: the step-1 fields decide whether the later
    // steps may render at all (a deep link without them goes back to step 1),
    // while the toolset is step 3's own output and gates only the way forward —
    // and only when it cannot be applied; nothing selected is no tools.
    const problems = toolsetProblems(
      state.toolset,
      undefined,
      maxInlineSelectors,
    );
    const isToolsetValid = problems.length === 0;

    const isDirty = edit
      ? changedFields(
          baselineOf(edit.agent),
          editStateOfForm(edit.agent, state),
        ).length > 0
      : isDirtyCreate;
    const reset = () => {
      setSlugEdited(Boolean(edit));
      setState(seed);
    };

    return {
      state,
      edit,
      setName: name =>
        setState(prev => ({
          ...prev,
          name,
          slug: slugEdited ? prev.slug : slugify(name),
        })),
      setSlug: slug => {
        setSlugEdited(true);
        setState(prev => ({ ...prev, slug }));
      },
      setDescription: description =>
        setState(prev => ({ ...prev, description })),
      ...tagUpdaters,
      // Changing the installation clears the model and Harness selections:
      // both are scoped to an installation, so the previous pick may not exist
      // here; so are an organization's connectors and a public namespace's,
      // with the tools picked one by one from them.
      setInstallation: installation =>
        setState(prev => ({
          ...prev,
          installation,
          // A public namespace is one installation's.
          publicAgent:
            prev.publicAgent?.installation === installation
              ? prev.publicAgent
              : undefined,
          toolset:
            prev.installation === installation
              ? prev.toolset
              : selectionForTenant(
                  prev.toolset,
                  prev.tenant,
                  null,
                  platformOf(prev.installation),
                  publicNamespaceLeftOf(prev),
                ),
          publicToolNamespaces:
            prev.installation === installation
              ? prev.publicToolNamespaces
              : undefined,
          tenantChoices: undefined,
          tenantChoicesBlocked: undefined,
          tenantChoicesUnread: undefined,
          tenant: undefined,
          defaultWorkspace: '',
          egressPolicyRefs: [],
          connectors: [],
          modelConfigName: undefined,
          modelConfigNamespace: undefined,
          modelDisplayName: undefined,
          harness: undefined,
          droppedHarness: prev.harness?.name ?? prev.droppedHarness,
        })),
      setTenantChoices: (choices, blocked = []) =>
        setState(prev => {
          const sameBlocked =
            (prev.tenantChoicesBlocked ?? []).join(',') === blocked.join(',');
          if (
            prev.tenantChoices?.join(',') === choices.join(',') &&
            sameBlocked &&
            (prev.tenant === undefined
              ? choices.length === 0
              : choices.includes(prev.tenant) || blocked.includes(prev.tenant))
          ) {
            return prev;
          }
          let tenant = prev.tenant;
          // A held tenant the person may not create agents in stays held:
          // the form refuses it with the reason, rather than moving the
          // agent to another organization without a word.
          if (
            !tenant ||
            !(choices.includes(tenant) || blocked.includes(tenant))
          ) {
            const own = prev.ownTenant;
            tenant =
              own && choices.includes(own)
                ? own
                : defaultTenant(
                    choices,
                    directory,
                    platformOf(prev.installation),
                  );
          }
          return withTenant(
            {
              ...prev,
              tenantChoices: choices,
              tenantChoicesBlocked: blocked.length > 0 ? blocked : undefined,
              tenantChoicesUnread: undefined,
            },
            tenant,
            platformOf(prev.installation),
            publicNamespaceOf(prev.installation),
          );
        }),
      setTenantChoicesUnread: unread =>
        setState(prev =>
          prev.tenantChoicesUnread === unread
            ? prev
            : { ...prev, tenantChoicesUnread: unread },
        ),
      setPublicAgent: target =>
        setState(prev => {
          if (
            prev.publicAgent?.namespace === target?.namespace &&
            prev.publicAgent?.installation === target?.installation
          ) {
            return prev;
          }
          // Another place: what belonged to the one before goes, the
          // selectors of its namespace among them. On the same environment
          // the public namespaces' connectors stay, as on a change of owner;
          // Choose another owner leaves the toolset to the owner picked next
          // (`withTenant`), since the place it leaves is a public namespace,
          // whose connectors every owner is offered. Another environment
          // drops every namespace's. The choices are read again for the new
          // place: until then nothing is picked, so the agent goes nowhere
          // unseen.
          const installation = target?.installation ?? prev.installation;
          const sameInstallation = installation === prev.installation;
          return {
            ...prev,
            publicAgent: target,
            installation,
            toolset: selectionForTenant(
              prev.toolset,
              prev.tenant,
              sameInstallation ? target?.namespace : null,
              platformOf(prev.installation),
              sameInstallation
                ? publicNamespaceOf(prev.installation)
                : publicNamespaceLeftOf(prev),
            ),
            publicToolNamespaces: sameInstallation
              ? prev.publicToolNamespaces
              : undefined,
            tenantChoices: undefined,
            tenantChoicesBlocked: undefined,
            tenantChoicesUnread: undefined,
            tenant: undefined,
            defaultWorkspace: '',
            egressPolicyRefs: [],
            connectors: [],
            modelConfigName: undefined,
            modelConfigNamespace: undefined,
            modelDisplayName: undefined,
            harness: undefined,
            droppedHarness: prev.harness?.name ?? prev.droppedHarness,
          };
        }),
      selectTenant: tenant =>
        setState(prev =>
          withOwnTenant(
            prev,
            tenant,
            directory,
            platformOf(prev.installation),
            publicNamespaceOf(prev.installation),
          ),
        ),
      selectTenantKind: kind =>
        setState(prev => {
          const platform = platformOf(prev.installation);
          if (
            prev.tenant &&
            tenantKindOf(prev.tenant, directory, platform) === kind
          ) {
            return prev;
          }
          const members = tenantGroups(
            prev.tenantChoices ?? [],
            directory,
            platform,
          ).byKind[kind];
          const own = prev.ownTenantByKind?.[kind];
          const tenant = own && members.includes(own) ? own : members[0];
          return tenant
            ? withOwnTenant(
                prev,
                tenant,
                directory,
                platform,
                publicNamespaceOf(prev.installation),
              )
            : prev;
        }),
      // The ModelConfig's namespace is the agent's, and an Agent names a
      // Harness of its own namespace, so a model in another namespace drops
      // the Harness pick. A model outside the picked tenant is not taken: a
      // preselection made before the tenant was known would create the agent
      // in the model's namespace instead (#3189).
      selectModelConfig: (name, namespace, displayName) =>
        setState(prev => {
          if (prev.tenant !== undefined && prev.tenant !== namespace) {
            return prev;
          }
          return prev.modelConfigNamespace === namespace
            ? { ...prev, modelConfigName: name, modelDisplayName: displayName }
            : {
                ...prev,
                modelConfigName: name,
                modelConfigNamespace: namespace,
                modelDisplayName: displayName,
                egressPolicyRefs: [],
                connectors: [],
                harness: undefined,
                droppedHarness: prev.harness?.name ?? prev.droppedHarness,
              };
        }),
      // A coding Harness reaches its platform list only: typed origins and
      // picked EgressPolicies go with the move to one, and the form says so.
      selectHarness: harness =>
        setState(prev => {
          const next = {
            ...prev,
            harness,
            droppedHarness: undefined,
            droppedEgress: undefined,
          };
          return isCodingRuntime(harness?.runtime)
            ? withEgressDropped({ ...next, connectors: [] })
            : next;
        }),
      // The same once the runtime is read, for a Harness picked or defaulted
      // before it was: the platform Harness may be a coding one. An edit
      // never drops the agent's egress; it only stops checking it.
      setEgressSetByPlatform: setByPlatform =>
        setState(prev => {
          if (Boolean(prev.egressSetByPlatform) === setByPlatform) {
            return prev;
          }
          const next = {
            ...prev,
            egressSetByPlatform: setByPlatform || undefined,
          };
          return setByPlatform && !edit
            ? withEgressDropped({ ...next, connectors: [] })
            : next;
        }),
      setSystemMessage: systemMessage =>
        setState(prev => ({ ...prev, systemMessage })),
      setEgressText: egressText => setState(prev => ({ ...prev, egressText })),
      setEgressPolicyRefs: egressPolicyRefs =>
        setState(prev => ({ ...prev, egressPolicyRefs })),
      setConnectors: connectors => setState(prev => ({ ...prev, connectors })),
      setConnectorsRefusal: connectorsRefusal =>
        setState(prev =>
          // Compared by content: a review re-renders with a new object.
          JSON.stringify(prev.connectorsRefusal) ===
          JSON.stringify(connectorsRefusal)
            ? prev
            : { ...prev, connectorsRefusal },
        ),
      setDefaultWorkspace: defaultWorkspace =>
        setState(prev => ({ ...prev, defaultWorkspace })),
      toggleToolsetSelector: selector =>
        setState(prev => ({
          ...prev,
          toolset: toggleSelector(prev.toolset, selector),
          toolsChatOnly: false,
        })),
      setToolset: selectors =>
        setState(prev => ({
          ...prev,
          toolset: normalizeSelection(selectors),
          toolsChatOnly: false,
        })),
      setToolsChatOnly: () =>
        setState(prev => ({
          ...prev,
          toolset: [],
          toolsChatOnly: true,
          signInToolDeclined: undefined,
          // Nothing outside the chat: the organization's connectors too.
          connectors: [],
        })),
      setToolsetBase: toolsetBase =>
        setState(prev =>
          prev.toolsetBase === toolsetBase ? prev : { ...prev, toolsetBase },
        ),
      setApprovalSetting: (selector, setting) =>
        setState(prev => {
          const { [selector]: _, ...rest } = prev.approval?.settings ?? {};
          return {
            ...prev,
            approval: {
              ...prev.approval,
              settings: setting ? { ...rest, [selector]: setting } : rest,
            },
          };
        }),
      setApprovalDefault: setting =>
        setState(prev => {
          const { default: _, ...rest } = prev.approval ?? { settings: {} };
          return {
            ...prev,
            approval: setting ? { ...rest, default: setting } : rest,
          };
        }),
      setSignInToolDeclined: declined =>
        setState(prev =>
          Boolean(prev.signInToolDeclined) === declined
            ? prev
            : { ...prev, signInToolDeclined: declined || undefined },
        ),
      isToolsetValid,
      toolsetProblems: problems,
      maxInlineSelectors,
      toggleSkill: skill =>
        setState(prev => {
          const id = skillId(skill);
          const isSelected = prev.selectedSkills.some(s => skillId(s) === id);
          return {
            ...prev,
            selectedSkills: isSelected
              ? prev.selectedSkills.filter(s => skillId(s) !== id)
              : [...prev.selectedSkills, skill],
          };
        }),
      removeKeptSkill: skill =>
        setState(prev => ({
          ...prev,
          keptSkills: prev.keptSkills.filter(
            kept => skillEntryKey(kept) !== skillEntryKey(skill),
          ),
        })),
      togglePlugin: plugin =>
        setState(prev => {
          const id = pluginId(plugin);
          if (
            prev.selectedPlugins.some(
              selected => pluginId(selected.plugin) === id,
            )
          ) {
            return {
              ...prev,
              selectedPlugins: prev.selectedPlugins.filter(
                selected => pluginId(selected.plugin) !== id,
              ),
            };
          }
          // A package is added the one way it can be: with every skill.
          if (plugin.format === 'agent-plugins') {
            return withAllPluginSkills(prev, plugin);
          }
          return {
            ...prev,
            selectedPlugins: [...prev.selectedPlugins, { plugin, skills: [] }],
          };
        }),
      selectAllPluginSkills: plugin =>
        setState(prev => withAllPluginSkills(prev, plugin)),
      togglePluginSkill: (plugin, skill) =>
        setState(prev => {
          const id = pluginId(plugin);
          const current = prev.selectedPlugins.find(
            selected => pluginId(selected.plugin) === id,
          );
          if (!current) {
            return {
              ...prev,
              selectedPlugins: [
                ...prev.selectedPlugins,
                { plugin, skills: [skill] },
              ],
            };
          }
          const skills = current.skills.includes(skill)
            ? current.skills.filter(name => name !== skill)
            : [...current.skills, skill];
          return {
            ...prev,
            // A package with nothing enabled loads nothing: it is unpicked.
            selectedPlugins:
              skills.length === 0
                ? prev.selectedPlugins.filter(selected => selected !== current)
                : prev.selectedPlugins.map(selected =>
                    selected === current ? { ...selected, skills } : selected,
                  ),
          };
        }),
      removeKeptPlugin: plugin =>
        setState(prev => ({
          ...prev,
          keptPlugins: prev.keptPlugins.filter(
            kept => pluginEntryKey(kept) !== pluginEntryKey(plugin),
          ),
        })),
      dropPluginsNotRunningOn: runtime =>
        setState(prev =>
          prev.selectedPlugins.every(({ plugin }) =>
            pluginRunsOn(plugin, runtime),
          )
            ? prev
            : {
                ...prev,
                selectedPlugins: prev.selectedPlugins.filter(({ plugin }) =>
                  pluginRunsOn(plugin, runtime),
                ),
              },
        ),
      reset,
      isDraftLoaded,
      isDraftRestored,
      draftNoticeStep,
      claimDraftNotice: step =>
        setDraftNoticeStep(prev => (prev === undefined ? step : prev)),
      dismissDraftNotice,
      discardDraft: () => {
        clearDraft();
        reset();
      },
      clearSavedDraft: clearDraft,
      isDirty,
      tagsOffered,
      storedTags,
      isComplete,
      validationErrors,
      fieldErrors,
    };
  }, [
    state,
    slugEdited,
    edit,
    seed,
    isDirtyCreate,
    isDraftLoaded,
    isDraftRestored,
    draftNoticeStep,
    dismissDraftNotice,
    clearDraft,
    tagUpdaters,
    tagsOffered,
    storedTags,
    directory,
    platformOf,
    publicNamespaceOf,
    publicNamespaceLeftOf,
    byOrganization,
    maxInlineSelectors,
  ]);

  return (
    <NewAgentFormContext.Provider value={value}>
      {children}
    </NewAgentFormContext.Provider>
  );
}

export function useNewAgentForm(): NewAgentFormContextValue {
  const ctx = useContext(NewAgentFormContext);
  if (!ctx) {
    throw new Error(
      'useNewAgentForm must be used within a NewAgentFormProvider',
    );
  }
  return ctx;
}
