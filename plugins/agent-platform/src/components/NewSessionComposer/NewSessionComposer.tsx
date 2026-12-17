import {
  FormEvent,
  KeyboardEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  ButtonIcon,
  Flex,
  Select,
  Skeleton,
  Text,
  TextAreaField,
} from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import ArrowForwardIcon from '@material-ui/icons/ArrowForward';
import {
  ComposerFrame,
  matchesQuery,
  searchableIf,
  useCompactLayout,
  useTouchInput,
} from '@giantswarm/backstage-plugin-ui-react';
import { useAgentAvatarUrl } from '../../hooks/useAgentAvatarUrl';
import { AvatarSize } from '../../lib/agentAvatar';
import {
  isServingFailure,
  SERVED_MODEL_READINESS,
  SERVING_BACKEND_LABEL,
  type ClientServingSummary,
} from '../../lib/serving';
import type { AgentRow } from '../AgentsDataProvider';
import { isStartableAgent } from '../../lib/startableAgent';

export { isStartableAgent };
import { MESSAGE_TEXT_MAX_LENGTH } from '../SessionComposer';
import {
  isSendKey,
  SEND_KEY_CAPTIONS,
  sendEnterKeyHint,
} from '../../lib/sendKey';
import { SendKeyHint } from '../SendKeyHint';
import { AgentAvatar } from '../AgentAvatar';
import { ConnectAgentManagerAlert } from '../ConnectAgentManagerAlert';
import { AgentManagerNotConnectedError } from '../../lib/agentManager';
import { STABLE_CLASS_NAMES } from '../../lib/stableClassNames';
import {
  ComposerImage,
  imagesUnsupportedReason,
} from '../../lib/messageImages';
import { DROP_LABEL, useComposerImages } from '../../hooks/useComposerImages';
import { ComposerImageList } from '../ComposerImageList';
import type { Workspace } from '../../lib/workspaceManager';
import { WorkspacePicker } from '../WorkspacePicker';
import { ToolchainPicker } from '../ToolchainPicker';
import {
  carryToolchains,
  imageTag,
  mergeToolchainChoice,
  toolchainEntry,
  type CarriedToolchains,
  type ToolchainOffer,
  type ToolchainPick,
} from '../../lib/toolchainManager';
import {
  WorkspaceStartNotice,
  workspaceStartNoticeSays,
} from '../WorkspaceStartNotice';

/** What the picker says on the installation's default agent (`leadingAgentId`). */
const DEFAULT_AGENT_TAG = 'Default';

/** Rows the textarea shows before and after it expands. */
const COLLAPSED_ROWS = 1;
const EXPANDED_ROWS = 3;
const MAX_ROWS = 12;

/** Matches the sessions table's row avatar: one line of text, 2× for hi-dpi. */
const OPTION_AVATAR_SIZE: AvatarSize = 48;

/** Id of the picker's last option, an action rather than an agent. */
const FOOTER_ACTION_ID = 'action:picker-footer';

/**
 * The composer's width, in px, below which its controls row is compact: the
 * agent, the workspace, the toolchains button with its caret and the start
 * button no longer fit at their natural widths, and the toolchains button
 * leaves out its caret.
 */
const CONTROLS_MIN_WIDTH = 460;
const TOP_PICKER_MIN_WIDTH = 620;

const useStyles = makeStyles(theme => ({
  // bui sets a leading icon flush against the label, which suits a line icon but
  // not an avatar: a filled circle needs real space or the two read as one
  // smudged block. Applies to the trigger and the options alike.
  agentAvatar: {
    display: 'inline-flex',
    marginRight: theme.spacing(0.75),
  },
  // Kept compact rather than filling the row, matching the prototype: the prompt
  // is the hero and the knobs are secondary, which a full-width picker undoes.
  // At most 260px; at least its avatar and caret. How it shares a row is the
  // row's: `controlsPickers` and `pickerRow`.
  agentSelect: {
    // The avatar, the caret's box and bui's gaps.
    minWidth: 82,
    '& .bui-SelectTrigger': {
      maxWidth: 260,
    },
  },
  // The agent where there is no other to choose: its avatar and name, without
  // a select's caret. At least its avatar and a few letters.
  agentFixed: {
    minWidth: 64,
    display: 'flex',
  },
  agentFixedContent: {
    display: 'flex',
    alignItems: 'center',
    minWidth: 0,
    maxWidth: 260,
    minHeight: '2rem',
    paddingInline: 'var(--bui-space-1) var(--bui-space-2)',
    fontSize: 'var(--bui-font-size-3)',
    color: 'var(--bui-fg-primary)',
  },
  agentFixedName: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // The agent-first invitation, per the prototype's Main artboard: while no
  // agent is chosen the picker carries an accent ring and a soft glow, so the
  // first step is the thing that visibly asks to be pressed. The literal glow
  // colour mirrors the artboard (#009fff at 12%); the ring itself follows the
  // theme's accent.
  agentSelectAttention: {
    '& .bui-SelectTrigger': {
      boxShadow:
        '0 0 0 1.5px var(--bui-accent-bg, #009fff), 0 0 0 5px rgba(0, 159, 255, 0.12)',
      borderRadius: 'var(--bui-radius-2)',
    },
  },
  // The picker heading the box (`pickerPlacement: 'top'`), per the Main
  // artboard: its own row above the text, set off by a hairline. The label
  // shares the text's left edge (the frame's padding plus `--bui-space-1`);
  // the row wraps at phone width rather than squeezing the picker.
  // The toolchain line, set apart from the caption under it once it says
  // something.
  toolchainNotice: {
    '&:not(:empty)': {
      marginBottom: 'var(--bui-space-2)',
    },
  },
  pickerRow: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    // Each picker as wide as its name needs, so the row wraps rather than
    // sharing. bui's Select is `width: 100%`.
    '& > .bui-Select, & > $agentFixed': {
      flex: '0 1 auto',
      width: 'auto',
    },
    gap: 'var(--bui-space-2)',
    paddingBottom: 'var(--bui-space-2)',
    borderBottom: '1px solid var(--bui-border-1)',
  },
  pickerGrid: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 20rem) minmax(0, 14rem) 4.5rem',
    gridTemplateAreas: '"agent workspace toolchains"',
    alignItems: 'center',
    gap: 'var(--bui-space-2)',
    paddingBottom: 'var(--bui-space-2)',
    borderBottom: '1px solid var(--bui-border-1)',
    '& > div': { minWidth: 0, minHeight: '2rem' },
    '& > div > .bui-Button': { width: '100%' },
  },
  compactPickerGrid: {
    gridTemplateColumns: 'minmax(0, 1fr) 4.5rem',
    gridTemplateAreas: '"agent agent" "workspace toolchains"',
  },
  pickerAgentSlot: {
    gridArea: 'agent',
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--bui-space-2)',
    '& > .bui-Select, & > $agentFixed': { flex: 1 },
  },
  pickerWorkspaceSlot: { gridArea: 'workspace' },
  pickerToolchainSlot: { gridArea: 'toolchains' },
  // The pickers in the box's one-line controls row: each as wide as its name
  // needs, and short of room the agent and workspace share it equally, so
  // both stay readable (giantswarm/giantswarm#39204). The toolchains button
  // keeps its width.
  controlsPickers: {
    display: 'flex',
    alignItems: 'center',
    minWidth: 0,
    '& > .bui-Select, & > $agentFixed': {
      flex: '1 1 0',
      width: 'auto',
      maxWidth: 'max-content',
    },
  },
  pickerLabel: {
    paddingInlineStart: 'var(--bui-space-1)',
    whiteSpace: 'nowrap',
  },
  '@global': {
    [`[role="listbox"] [data-key="${FOOTER_ACTION_ID}"]`]: {
      borderTopWidth: 1,
      borderTopStyle: 'solid',
      borderTopColor: 'var(--bui-border-1)',
      marginTop: 4,
    },
  },
}));

function PickerLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label}>
      <Skeleton width="100%" height={32} rounded />
    </div>
  );
}

/**
 * The model state worth warning about before a session starts: the serving
 * layer says nothing answers for the agent's model (`notServing`) or it is
 * failing (`notReady`), so the first turn will fail. A warning, not a block —
 * kagent accepts the session either way, the model may be back by the time
 * the turn runs (a Load is in flight, an LLMInferenceService is rolling out), and
 * the fix is one click away on the Serving view. `idle` is deliberately not
 * one: the first turn loads the model.
 */
export function modelWarningFor(
  agent: AgentRow | undefined,
): ClientServingSummary | undefined {
  const serving = agent?.modelServing;
  return serving && isServingFailure(serving.readiness) ? serving : undefined;
}

/** What {@link NewSessionComposerProps.renderFooter} receives. */
export type NewSessionComposerFooterContext = {
  selectedAgent?: AgentRow;
  /** Selects a startable agent, as picking it in the picker would. */
  selectAgent: (agent: AgentRow) => void;
};

/**
 * Prefixes of the option ids in the Recent and Favorites groups, which repeat
 * agents listed below them: an option id is unique across the list, so each
 * repeat needs its own.
 */
const RECENT_OPTION_PREFIX = 'recent:';
const FAVORITE_OPTION_PREFIX = 'favorite:';

/** The agent id behind an option id, without a group's prefix. */
function agentIdOfOption(id: string): string {
  for (const prefix of [RECENT_OPTION_PREFIX, FAVORITE_OPTION_PREFIX]) {
    if (id.startsWith(prefix)) {
      return id.slice(prefix.length);
    }
  }
  return id;
}

/** An action listed last in the agent picker, e.g. a link to manage agents. */
export type NewSessionComposerPickerAction = {
  label: string;
  onAction: () => void;
};

export type NewSessionComposerProps = {
  /**
   * Agents to offer, in display order. Non-ready ones are filtered out unless
   * {@link NewSessionComposerProps.showUnavailable} is set.
   */
  agents: AgentRow[];
  /**
   * Lists non-ready agents too, as disabled options whose description is the
   * reason (`readinessMessage`). They are never selected.
   */
  showUnavailable?: boolean;
  /**
   * Groups the options by namespace, headed by the namespace, instead of by
   * installation.
   */
  groupByNamespace?: boolean;
  /**
   * Agent ids listed first, in this order, under a "Recent" heading, while the
   * search box is empty. Only read with `groupByNamespace`; ids not on offer
   * are skipped.
   */
  recentAgentIds?: string[];
  /**
   * The person's favorite agents, all of them, listed under a "Favorites"
   * heading after the Recent group, in display order, while the search box is
   * empty. An agent that is both stays in both, so the favorites read the same
   * whatever was used last. Only read with `groupByNamespace`; ids not on
   * offer are skipped.
   */
  favoriteAgentIds?: string[];
  /**
   * The agent listed first, ahead of the Recent group, while the search box is
   * empty: the installation's default agent. Only read with
   * `groupByNamespace`; an id not on offer is skipped.
   */
  leadingAgentId?: string;
  /** Gives the picker a search box whatever the number of agents. */
  searchable?: boolean;
  /** What the picker says while no agent is selected. */
  pickerPlaceholder?: string;
  /**
   * Where the agent picker sits: in the controls row under the text
   * (`controls`, the default), or as the box's first row above it (`top`),
   * the Main artboard's picker-first order — the agent is chosen before the
   * message is written, so it comes first in reading and tab order too.
   */
  pickerPlacement?: 'controls' | 'top';
  /**
   * The words before the picker when it heads the box (`pickerPlacement:
   * 'top'`), for the selected agent or for none — the artboard's "First
   * choose an agent", then "Agent". Not read in the controls row.
   */
  pickerLabel?: (agent: AgentRow | undefined) => string;
  /**
   * Listed last in the picker, after the agents and whatever the search:
   * choosing it runs the action and selects nothing.
   */
  pickerFooterAction?: NewSessionComposerPickerAction;
  /** The prompt the field starts with, while {@link prompt} is not given. */
  initialPrompt?: string;
  /**
   * The prompt, held by the caller (`StartNewSession`, which keeps it as a
   * draft); {@link onPromptChange} then receives every edit. Without it the
   * composer holds the prompt itself, starting from {@link initialPrompt}.
   */
  prompt?: string;
  /** The field's placeholder for the selected agent, or for none. */
  promptPlaceholder?: (agent: AgentRow | undefined) => string;
  /** Rendered beside the agent picker. */
  renderPickerAccessory?: (agent: AgentRow | undefined) => ReactNode;
  /** Rendered under the composer. */
  renderFooter?: (context: NewSessionComposerFooterContext) => ReactNode;
  /**
   * Called with the selected agent whenever it changes, and whether the person
   * picked it (`byPerson`) or the composer preselected it (a default, a sole
   * agent).
   */
  onSelectedAgentChange?: (
    agent: AgentRow | undefined,
    selection: { byPerson: boolean },
  ) => void;
  /** Called with the prompt on every edit the person makes. */
  onPromptChange?: (prompt: string) => void;
  /** Some installations are still being queried, so more agents may appear. */
  isLoadingAgents?: boolean;
  /** Highlights the agent picker and disables Start while no agent is chosen. */
  agentFirst?: boolean;
  /**
   * Preselected agent. The sessions list passes the last one used; the agent
   * detail page passes the agent whose page it is.
   */
  defaultAgent?: AgentRow;
  /**
   * Start with a single-line text field and grow it on focus. The inline
   * placement uses this so the list below stays the main event; the dialog does
   * not, since it is already a deliberate act.
   */
  collapsible?: boolean;
  autoFocus?: boolean;
  /**
   * Focuses the prompt field with the caret after its text, once, as soon as
   * it takes input (on an agent-first surface: once an agent is selected).
   * Not while the focus is on anything else, such as the open picker. For a
   * prompt a link brought, which the person goes on writing; the caller turns
   * it off once the person has done anything on the page.
   */
  focusPromptAtEnd?: boolean;
  /**
   * The `defaultAgent` is adopted when it arrives even after the person has
   * typed, until they pick an agent: a link named it, so it is the agent the
   * person came for, and typing while it loads must not leave another one
   * selected.
   */
  defaultOverridesTyping?: boolean;
  isStarting: boolean;
  /**
   * Why the last start failed. An `AgentManagerNotConnectedError` (sessions
   * start through agent-manager over muster) shows muster's sign-in for the
   * server instead of a dead-end message.
   */
  error?: string | Error;
  /**
   * Lets the box take images — pasted or dropped on it — which go
   * with the prompt as the session's first message. For the surfaces whose
   * session page sends that message (`useNewSessionHandoff`). Off, the box
   * takes text only.
   */
  acceptsImages?: boolean;
  /**
   * Offers a workspace beside the agent picker: the workspaces of the chosen
   * agent's installation, or none (the default). Off for surfaces whose
   * session is not the person's own work, agent creation's assistant for
   * one. The chosen workspace reaches {@link onStart}, which starts the
   * session in it (`useCreateSession`'s `workspace`). The same surfaces
   * offer the session's toolchains beside it, preset to the agent's
   * defaults (`useCreateSession`'s `toolchains`).
   */
  offersWorkspaces?: boolean;
  /**
   * Receives the chosen agent, the trimmed prompt, the attached images (none
   * without {@link acceptsImages}), the chosen workspace's name (none
   * without {@link offersWorkspaces}) and, where the person made a choice of
   * toolchains (kept across agents), the session's toolchains as
   * `start_session` names them (`name[@version]`; an empty list mounts none):
   * the picks the agent's installation lists. Without a choice, or where the
   * installation's toolchains cannot be read or are none, `undefined`: the
   * agent's defaults. The toolchains are offered beside the workspace.
   */
  onStart: (
    agent: AgentRow,
    prompt: string,
    images: ComposerImage[],
    workspace?: string,
    toolchains?: string[],
  ) => void;
};

/**
 * Longest description a picker option will carry.
 *
 * A bound is needed, not cosmetic. `readinessMessage` for a `failed` agent is
 * the controller's raw reconcile error, and a real one on an internal installation
 * is a 400-character
 * multi-line Postgres dial failure repeated twice — which turns one option into a
 * wall of text and pushes every other agent off the screen. The full message is on
 * the Agents tab and the agent's own page, where there is room for it.
 */
const DESCRIPTION_MAX_LENGTH = 100;

/**
 * The picker's label for an agent: its name, and -- when the offered agents
 * span more than one installation -- the installation it runs on, so the
 * selected value and every row tell two same-named agents apart. Exported for
 * the callers that mirror the label (tests, the sessions list's default).
 */
export function agentOptionLabel(
  agent: Pick<AgentRow, 'name' | 'installation'>,
  multipleInstallations: boolean,
): string {
  return multipleInstallations
    ? `${agent.name} · ${agent.installation}`
    : agent.name;
}

/**
 * The line under the box naming the person's toolchains the selected agent's
 * installation does not offer: "Your toolchains go 0.1.0 and rust aren't
 * offered on fennel, so the session starts without them."
 */
export function droppedToolchainsLine(
  dropped: readonly ToolchainPick[],
  installation: string,
): string {
  const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(
    dropped.map(({ name, version }) =>
      version ? `${name} ${imageTag(version)}` : name,
    ),
  );
  return dropped.length === 1
    ? `Your toolchain ${names} isn’t offered on ${installation}, so the session starts without it.`
    : `Your toolchains ${names} aren’t offered on ${installation}, so the session starts without them.`;
}

/**
 * The line under the box saying what became of the person's toolchain choice
 * on the selected agent's installation, if anything is to be said.
 */
export function toolchainNotice(
  carried: CarriedToolchains,
  installation: string,
): string | undefined {
  if (carried.notApplied === 'unreadable') {
    return `Your toolchain choice can’t be checked on ${installation}, so the agent’s defaults apply.`;
  }
  if (carried.notApplied === 'none') {
    return `No toolchains are offered on ${installation}, so the agent’s defaults apply.`;
  }
  return carried.dropped.length > 0
    ? droppedToolchainsLine(carried.dropped, installation)
    : undefined;
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * One line, bounded: a description is free text and a couple on an internal
 * installation run to several sentences, which would push the other options
 * off the screen.
 */
function oneShortLine(text: string): string {
  const collapsed = collapseWhitespace(text);
  return collapsed.length > DESCRIPTION_MAX_LENGTH
    ? `${collapsed.slice(0, DESCRIPTION_MAX_LENGTH).trimEnd()}…`
    : collapsed;
}

/**
 * What to say about an agent under its name in the picker: for one that cannot
 * be started, why not. `shorten` bounds the free text; the search reads it
 * whole, with only its whitespace collapsed.
 */
function describeAgent(
  agent: AgentRow,
  shorten: (text: string) => string = oneShortLine,
): string | undefined {
  if (!isStartableAgent(agent)) {
    if (agent.readiness === 'ready' && agent.isSessionPending) {
      return 'Loading…';
    }
    const reason = agent.sessionBlocker ?? agent.readinessMessage;
    return reason ? `Unavailable: ${shorten(reason)}` : 'Unavailable right now';
  }
  return agent.description ? shorten(agent.description) : undefined;
}

/**
 * The agents a picker search finds, in display order with those whose label
 * matches ahead of those found by what their option says under it. That is the
 * text each option shows (the description, or why an unavailable agent cannot
 * be started), so every match can be seen in the list. Token-prefix and
 * accent-insensitive (`matchesQuery`): "question" finds "Answers questions",
 * "re" does not match inside "measures". A blank query keeps every agent.
 */
function searchPickerAgents(
  agents: AgentRow[],
  query: string,
  multipleInstallations: boolean,
): AgentRow[] {
  const byLabel: AgentRow[] = [];
  const byDescription: AgentRow[] = [];
  for (const agent of agents) {
    const label = agentOptionLabel(agent, multipleInstallations);
    if (matchesQuery(query, label)) {
      byLabel.push(agent);
    } else if (
      matchesQuery(
        query,
        `${label} ${describeAgent(agent, collapseWhitespace) ?? ''}`,
      )
    ) {
      byDescription.push(agent);
    }
  }
  return [...byLabel, ...byDescription];
}

/**
 * Start a new session: a prompt, an agent, and Start.
 *
 * The prompt is the only required input in the spec's sense — but an agent has to
 * be chosen too, because unlike the prototype we have no canonical
 * "general purpose" agent to fall back on, and a wrong guess here starts a paid
 * turn against an agent that can act on a cluster. So nothing starts until both
 * are in hand — but a missing agent is said, not just refused: Start stays
 * pressable, and pressing it (or Enter) names the gap and moves focus to the
 * picker, which a disabled button could not.
 *
 * The textarea's growth on focus is deliberately **one-way**: shrinking it on
 * blur would move the controls under the cursor, which reads as a glitch.
 *
 * Not built on {@link SessionComposer}, which sends into an existing session.
 * Both axes that component takes (`isAgentWorking`, `isFinished`) and all three
 * of its captions are meaningless before a session exists, and what the two
 * genuinely share — trim, the length bound, Enter-to-send — is a handful of
 * lines. An abstraction over two callers would cost more than it saves; the
 * length bound and the send key are imported rather than restated.
 */
export function NewSessionComposer({
  agents,
  showUnavailable = false,
  groupByNamespace = false,
  recentAgentIds,
  favoriteAgentIds,
  leadingAgentId,
  searchable,
  pickerPlaceholder = 'Select an agent',
  pickerPlacement = 'controls',
  pickerLabel,
  pickerFooterAction,
  initialPrompt,
  prompt: controlledPrompt,
  promptPlaceholder,
  renderPickerAccessory,
  renderFooter,
  onSelectedAgentChange,
  onPromptChange,
  isLoadingAgents = false,
  agentFirst = false,
  defaultAgent,
  collapsible = false,
  autoFocus = false,
  focusPromptAtEnd = false,
  defaultOverridesTyping = false,
  isStarting,
  error,
  acceptsImages = false,
  offersWorkspaces = false,
  onStart,
}: NewSessionComposerProps) {
  const classes = useStyles();
  const touch = useTouchInput();
  const pickerOnTop = pickerPlacement === 'top';
  const stablePickerRow = pickerOnTop && offersWorkspaces;
  const [formRef, isCompact] = useCompactLayout(
    stablePickerRow ? TOP_PICKER_MIN_WIDTH : CONTROLS_MIN_WIDTH,
  );
  const buildAvatarUrl = useAgentAvatarUrl();
  const [ownPrompt, setOwnPrompt] = useState(initialPrompt ?? '');
  const prompt = controlledPrompt ?? ownPrompt;
  // Whether the person has typed: a default that arrives later no longer
  // replaces an agent they saw selected while typing.
  const typed = useRef(false);
  const setPrompt = (next: string) => {
    typed.current = true;
    if (controlledPrompt === undefined) {
      setOwnPrompt(next);
    }
    onPromptChange?.(next);
  };
  const [searchText, setSearchText] = useState('');
  const [isFocusExpanded, setExpanded] = useState(!collapsible);
  // A box with a prompt in it (one it starts with, a kept draft) shows it
  // whole, focused or not.
  const expanded = isFocusExpanded || prompt !== '';
  const [agentMissing, setAgentMissing] = useState(false);
  const agentSelectRef = useRef<HTMLDivElement>(null);
  // bui's field forwards its ref to the wrapper, not the textarea.
  const fieldRef = useRef<HTMLDivElement>(null);
  // Filtered once; every decision below reads the filtered list — what is offered,
  // what counts as a sole option, and whether a default is still valid.
  const offered = useMemo(() => agents.filter(isStartableAgent), [agents]);
  // What the picker lists: the startable agents, or every agent when the
  // unavailable ones are shown disabled.
  const listed = showUnavailable ? agents : offered;
  // No agent is read yet and more are coming: the composer stands in its place
  // with the picker waiting, so the page does not pop in when they arrive.
  const readingAgents = isLoadingAgents && listed.length === 0;
  // Every agent listed is still being checked for whether it can start a
  // session as the person: none can be chosen yet.
  const checkingSessions =
    isLoadingAgents &&
    offered.length === 0 &&
    listed.some(agent => agent.readiness === 'ready' && agent.isSessionPending);

  /**
   * The only agent on offer, when there is exactly one.
   *
   * A dropdown with a single item is not a choice, so it is preselected and the
   * control disabled. It still *names* the agent, which is worth keeping: the dialog
   * on an agent's page is about that agent, and seeing it named confirms the target
   * before you commit a paid turn to it. `useEnvironmentField` makes the same call
   * for a one-installation fleet.
   */
  const soleAgent = offered.length === 1 ? offered[0] : undefined;

  // A `defaultAgent` only counts if it is actually on offer. `useLastUsedAgent`
  // already drops one that has gone or stopped being ready, but it resolves against
  // whichever installations have answered so far, so a stale one does reach here.
  // Without this check it would suppress the sole-agent selection *and* leave the
  // picker disabled: one agent available, none selected, no way to pick it.
  const offeredDefault =
    defaultAgent && offered.some(agent => agent.id === defaultAgent.id)
      ? defaultAgent
      : undefined;
  const effectiveDefault = offeredDefault ?? soleAgent;

  const [selectedId, setSelectedId] = useState<string | undefined>(
    effectiveDefault?.id,
  );
  // The option that was picked, with its group's prefix, so the row the person
  // used is the one that carries the checkmark when the picker opens again.
  const [pickedOptionId, setPickedOptionId] = useState<string>();

  // Adopt the default when it *arrives*, not only if it happened to be resolved at
  // mount. The fleet-wide list resolves progressively — `useAgents().isLoading`
  // goes false as soon as the first installation answers, while `isLoadingMore`
  // is still true for the rest — so a remembered agent on a slower installation is
  // routinely absent at mount and shows up a moment later. Seeding once meant the
  // picker still said "Select an agent", defeating the whole point of remembering.
  //
  // Render-phase, and gated on the user not having touched the picker or typed,
  // so this can never overwrite a deliberate choice — including a deliberate
  // *clearing* — or switch the agent under someone writing to it.
  const touched = useRef(false);
  const adopted = useRef(effectiveDefault?.id);
  if (
    !touched.current &&
    // Typing keeps the agent shown; an empty picker still takes one.
    (!typed.current || selectedId === undefined || defaultOverridesTyping) &&
    effectiveDefault &&
    adopted.current !== effectiveDefault.id
  ) {
    adopted.current = effectiveDefault.id;
    setSelectedId(effectiveDefault.id);
    setPickedOptionId(undefined);
  }

  // A sole startable agent is no choice, unless unavailable ones are listed
  // beside it with their reasons or the picker also holds its footer action.
  // There is nothing to keep a person's earlier choice against, so it is the
  // selection: a pick of an agent that has since gone, or a stale default,
  // would leave a disabled picker with nothing selected.
  const noChoice =
    Boolean(soleAgent) && listed.length === 1 && !pickerFooterAction;
  if (noChoice && soleAgent && selectedId !== soleAgent.id) {
    setSelectedId(soleAgent.id);
    setPickedOptionId(undefined);
  }

  // The Recent and Favorites groups as they were when the picker opened. Both
  // can change while it is open: favorites are read from the user-settings
  // backend after the first render, and a session started elsewhere changes
  // Recent. Inserting or moving rows then would shift every option below them
  // under the pointer or the arrow keys; the next opening shows the change.
  const [openedWith, setOpenedWith] = useState<{
    recent?: string[];
    favorites?: string[];
  }>();
  const shownRecentIds = openedWith ? openedWith.recent : recentAgentIds;
  const shownFavoriteIds = openedWith ? openedWith.favorites : favoriteAgentIds;

  const selectedAgent = useMemo(
    () => offered.find(agent => agent.id === selectedId),
    [offered, selectedId],
  );
  // Derived rather than cleared on pick: an agent can also arrive by adopting a
  // late default, which the picker's change handler never sees.
  const showAgentMissing = agentMissing && !selectedAgent;

  // The workspace chosen for the agent it was chosen with: another agent
  // starts from its own preset, so a choice never carries over to an agent
  // on another installation.
  const [workspaceChoice, setWorkspaceChoice] = useState<{
    agentId: string;
    workspace: Workspace | undefined;
  }>();
  const workspace =
    offersWorkspaces && workspaceChoice?.agentId === selectedAgent?.id
      ? workspaceChoice?.workspace
      : undefined;
  const chooseWorkspace = useCallback(
    (agentId: string, next: Workspace | undefined) =>
      setWorkspaceChoice({ agentId, workspace: next }),
    [],
  );
  // The toolchains the person chose, kept for whichever agent is selected
  // next, unlike the workspace: on each installation, the picks it lists
  // (`carryToolchains`), the others kept for the next one. None chosen
  // keeps each agent's defaults.
  const [toolchainChoice, setToolchainChoice] = useState<ToolchainPick[]>();
  // What the selected agent's installation offers, as its picker reads it.
  const [toolchainOffer, setToolchainOffer] = useState<ToolchainOffer>();
  const carried = useMemo(
    () =>
      offersWorkspaces && selectedAgent
        ? carryToolchains(
            toolchainChoice,
            selectedAgent.installation,
            toolchainOffer,
          )
        : { picks: undefined, dropped: [], pending: false },
    [offersWorkspaces, selectedAgent, toolchainChoice, toolchainOffer],
  );
  const toolchains = carried.picks;
  // A Start pressed while the selected installation's toolchains are read,
  // which goes ahead once they are.
  const [queuedStart, setQueuedStart] = useState<{
    agentId: string;
    override?: { workspace: Workspace | undefined };
  }>();
  // The workspace the last Start asked for: what the notice above the box
  // speaks of, whatever is picked since.
  const [startedIn, setStartedIn] = useState<Workspace>();
  // The refusal a sign-in to agent-manager has answered since: the caller
  // keeps the start's error until the next start, so the alert that asked for
  // the sign-in would otherwise stay up after it landed.
  const [signedInPast, setSignedInPast] = useState<unknown>();
  // What the last Start sent, so a sign-in runs again exactly the start it
  // answered, never one the person did not press.
  const lastStart = useRef<{ agentId: string; text: string }>();

  // The same deterministic avatar the sessions table and the agent's own page
  // show, so one agent looks the same everywhere. Seeded from the technical name,
  // not the display name.
  const renderAvatar = useCallback(
    (agent: AgentRow) => (
      <span className={classes.agentAvatar}>
        <AgentAvatar
          size="small"
          purpose="decoration"
          name={agent.name}
          src={
            buildAvatarUrl(agent.installation, agent.technicalName, {
              size: OPTION_AVATAR_SIZE,
            }) ?? ''
          }
        />
      </span>
    ),
    [buildAvatarUrl, classes.agentAvatar],
  );

  // With `groupByNamespace`, grouped by namespace behind the Recent and
  // Favorites groups, or flat when that would be a single heading or while a
  // search is typed, so the matches read as one list. Otherwise grouped by
  // installation only when there is more than one, since a single
  // group heading repeating the only installation's name is pure noise. Order is
  // already home-then-installation-then-name from `sortAgentRows`, so grouping
  // keeps it. With more than one installation the label itself names the
  // installation too (`agentOptionLabel`): the group heading is only visible
  // in the open list, and the selected value must still tell an "SRE Agent"
  // on one installation from its namesake on another.
  const isSearchable = searchable ?? searchableIf(listed);
  const isSearching = searchText.trim() !== '';
  const installations = useMemo(
    () => [...new Set(listed.map(agent => agent.installation))],
    [listed],
  );
  const multipleInstallations = installations.length > 1;
  // Built once per list, not per keystroke: a search only picks and orders them.
  const optionsByAgentId = useMemo(
    () =>
      new Map(
        listed.map(agent => [
          agent.id,
          {
            id: agent.id,
            label: agentOptionLabel(agent, multipleInstallations),
            description: describeAgent(agent),
            leadingIcon: renderAvatar(agent),
            disabled: !isStartableAgent(agent),
          },
        ]),
      ),
    [listed, multipleInstallations, renderAvatar],
  );
  // The one decision about what a search matches: the options are built from
  // it, and bui's own filter lets them all through.
  const matched = useMemo(
    () =>
      isSearching
        ? searchPickerAgents(listed, searchText, multipleInstallations)
        : listed,
    [listed, isSearching, searchText, multipleInstallations],
  );
  const options = useMemo(() => {
    const toOption = (agent: AgentRow) => optionsByAgentId.get(agent.id)!;

    if (groupByNamespace) {
      if (isSearching) {
        return matched.map(toOption);
      }
      // Out of its namespace's group, so it is listed once there; Recent and
      // Favorites keep it, as they keep every agent of theirs.
      const leading = listed.find(agent => agent.id === leadingAgentId);
      const rest = leading ? listed.filter(agent => agent !== leading) : listed;
      const recent = (shownRecentIds ?? [])
        .map(id => listed.find(agent => agent.id === id))
        .filter((agent): agent is AgentRow => agent !== undefined);
      // Every favorite on offer, uncapped, in display order as Customize
      // lists them: the person's own shortlist matters more than keeping the
      // namespace groups near the top.
      const favoriteIds = new Set(shownFavoriteIds);
      const favorites = listed.filter(agent => favoriteIds.has(agent.id));
      // Said on the option itself: the installation's default agent.
      const leadingOptions = leading
        ? [
            {
              ...toOption(leading),
              description: [DEFAULT_AGENT_TAG, toOption(leading).description]
                .filter(Boolean)
                .join(' · '),
            },
          ]
        : [];
      // Grouped or flat by every agent on offer, the leading one included.
      if (
        recent.length === 0 &&
        favorites.length === 0 &&
        new Set(listed.map(agent => agent.namespace)).size <= 1
      ) {
        return [...leadingOptions, ...rest.map(toOption)];
      }
      const namespaces = [...new Set(rest.map(agent => agent.namespace))].sort(
        (a, b) => a.localeCompare(b),
      );
      const repeated = (title: string, prefix: string, group: AgentRow[]) =>
        group.length > 0
          ? [
              {
                title,
                options: group.map(agent => ({
                  ...toOption(agent),
                  id: `${prefix}${agent.id}`,
                })),
              },
            ]
          : [];
      return [
        ...leadingOptions,
        ...repeated('Recent', RECENT_OPTION_PREFIX, recent),
        ...repeated('Favorites', FAVORITE_OPTION_PREFIX, favorites),
        ...namespaces.map(namespace => ({
          title: namespace,
          options: rest
            .filter(agent => agent.namespace === namespace)
            .map(toOption),
        })),
      ];
    }

    if (!multipleInstallations) {
      return matched.map(toOption);
    }

    return installations
      .map(installation => ({
        title: installation,
        options: matched
          .filter(agent => agent.installation === installation)
          .map(toOption),
      }))
      .filter(group => group.options.length > 0);
  }, [
    listed,
    matched,
    installations,
    multipleInstallations,
    optionsByAgentId,
    groupByNamespace,
    leadingAgentId,
    shownRecentIds,
    shownFavoriteIds,
    isSearching,
  ]);

  // The footer action stays in view while some agent matches, so a search
  // that matches none shows the empty state.
  const pickerOptions = useMemo(
    () =>
      pickerFooterAction && matched.length > 0
        ? [
            ...options,
            { id: FOOTER_ACTION_ID, label: pickerFooterAction.label },
          ]
        : options,
    [options, matched, pickerFooterAction],
  );

  // The picked row while it is listed (a search drops the Recent and Favorites
  // groups), else the agent's row in its own group.
  const selectedKey = useMemo(() => {
    if (!selectedId) {
      return null;
    }
    const isListed = (id: string) =>
      options.some(entry =>
        'options' in entry
          ? entry.options.some(option => option.id === id)
          : entry.id === id,
      );
    return pickedOptionId &&
      agentIdOfOption(pickedOptionId) === selectedId &&
      isListed(pickedOptionId)
      ? pickedOptionId
      : selectedId;
  }, [options, pickedOptionId, selectedId]);

  // Every pick counts, the agent already selected included, so the caller
  // hears that the person chose it.
  const [pickCount, setPickCount] = useState(0);
  // `touched` is set before the pick's state update, so it is current here.
  useEffect(() => {
    onSelectedAgentChange?.(selectedAgent, { byPerson: touched.current });
  }, [onSelectedAgentChange, selectedAgent, pickCount]);

  const selectAgent = useCallback((agent: AgentRow) => {
    if (!isStartableAgent(agent)) {
      return;
    }
    touched.current = true;
    setSelectedId(agent.id);
    setPickedOptionId(undefined);
    setPickCount(count => count + 1);
  }, []);

  const awaitingAgent = agentFirst && !selectedAgent;

  const promptFocusSettled = useRef(false);
  useEffect(() => {
    if (!focusPromptAtEnd || awaitingAgent || promptFocusSettled.current) {
      return;
    }
    const textarea = fieldRef.current?.querySelector('textarea');
    if (!textarea || textarea.disabled) {
      return;
    }
    promptFocusSettled.current = true;
    const active = document.activeElement;
    if (active && active !== document.body && active !== textarea) {
      return;
    }
    textarea.focus();
    const end = textarea.value.length;
    textarea.setSelectionRange(end, end);
  }, [focusPromptAtEnd, awaitingAgent]);

  // Read for the agent chosen, so one that cannot take images says so the
  // moment an image meets it — or the moment it is chosen with images already
  // in the box, which then cannot start until they go or the agent changes.
  const unsupportedReason = selectedAgent
    ? imagesUnsupportedReason(selectedAgent)
    : undefined;
  const attached = useComposerImages({
    enabled: acceptsImages,
    paused: isStarting,
    unsupportedReason,
  });
  const imagesRefused =
    unsupportedReason && attached.images.length > 0
      ? `${unsupportedReason} Remove the images, or choose another agent.`
      : undefined;

  const text = prompt.trim();
  const isTooLong = text.length > MESSAGE_TEXT_MAX_LENGTH;
  const canSubmit =
    Boolean(text) &&
    !isTooLong &&
    !isStarting &&
    !imagesRefused &&
    !attached.problem &&
    !attached.isPreparing;

  // `override` starts in another workspace than the one picked: none, from
  // the notice's "Start without workspace", or the one the notice speaks of.
  const submit = (override?: { workspace: Workspace | undefined }) => {
    const inWorkspace = override ? override.workspace : workspace;
    if (!canSubmit) {
      return;
    }
    if (!selectedAgent) {
      setAgentMissing(true);
      agentSelectRef.current?.querySelector('button')?.focus();
      return;
    }
    // The choice reaches `start_session` only as the agent's installation
    // lists it: the start waits until it has answered.
    if (carried.pending) {
      setQueuedStart({ agentId: selectedAgent.id, override });
      return;
    }
    setStartedIn(inWorkspace);
    lastStart.current = { agentId: selectedAgent.id, text };
    onStart(
      selectedAgent,
      text,
      attached.images,
      inWorkspace?.name,
      toolchains?.map(toolchainEntry),
    );
    // Deliberately not cleared here. A create can fail, and this is the only
    // place the prompt still exists — the caller clears it by unmounting this
    // component (navigating away) once the session exists.
  };

  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    if (!queuedStart) {
      return;
    }
    if (queuedStart.agentId !== selectedAgent?.id) {
      setQueuedStart(undefined);
    } else if (!carried.pending) {
      setQueuedStart(undefined);
      submitRef.current(queuedStart.override);
    }
  }, [queuedStart, carried.pending, selectedAgent?.id]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit();
  };

  // On the field rather than the form: jsx-a11y forbids key handlers on a
  // <form>, and `TextAreaField` forwards this one to its textarea. Enter sends and
  // Shift+Enter breaks the line — on touch input Enter breaks it and the button
  // starts the session; see `isSendKey`.
  const handleKeyDown = (event: KeyboardEvent) => {
    if (!awaitingAgent && isSendKey(event, touch)) {
      event.preventDefault();
      submit();
    }
  };

  let caption: ReactNode;
  if (awaitingAgent && readingAgents) {
    caption = 'Reading your agents…';
  } else if (checkingSessions) {
    caption = 'Loading…';
  } else if (awaitingAgent) {
    caption = 'Choose an agent to start.';
  } else if (isTooLong) {
    caption = `That prompt is ${text.length} characters; the limit is ${MESSAGE_TEXT_MAX_LENGTH}.`;
  } else if (attached.isPreparing) {
    caption = 'Reading the images…';
  } else if (readingAgents) {
    caption = 'Reading your agents…';
  } else if (isLoadingAgents) {
    caption = 'Still checking the remaining environments for agents…';
  } else {
    caption = (
      <SendKeyHint options={SEND_KEY_CAPTIONS.newSession} touch={touch} />
    );
  }

  // A preselected agent whose model is gone is exactly what to know before
  // typing a prompt at it.
  const modelWarning = modelWarningFor(selectedAgent);

  const notice = selectedAgent
    ? toolchainNotice(carried, selectedAgent.installation)
    : undefined;

  // Said in place of the caption, as the problem it is.
  const imageProblem = isTooLong
    ? undefined
    : (imagesRefused ?? attached.notice ?? attached.problem);

  // A problem to fix before starting, said in place of the caption. The
  // missing agent first: an image problem waits until there is an agent to
  // judge it by.
  let problemLine: string | undefined;
  if (showAgentMissing && !isTooLong) {
    problemLine = 'Choose an agent to start.';
  } else if (imageProblem && !awaitingAgent) {
    problemLine = imageProblem;
  }

  const imageList = (
    <ComposerImageList
      images={attached.images}
      onRemove={attached.remove}
      onEmptied={() => fieldRef.current?.querySelector('textarea')?.focus()}
    />
  );

  const field = (
    <TextAreaField
      ref={fieldRef}
      aria-label="Prompt"
      placeholder={
        promptPlaceholder?.(selectedAgent) ?? 'What should the agent do?'
      }
      value={prompt}
      onChange={setPrompt}
      onFocus={() => setExpanded(true)}
      onKeyDown={handleKeyDown}
      onPaste={attached.onPaste}
      enterKeyHint={sendEnterKeyHint(touch)}
      // The rule guards against stealing focus on page load, which is why the
      // inline placement leaves this off. It is opt-in for the dialog, where
      // the user has just deliberately opened a box in order to type — and
      // react-aria focuses the dialog container rather than the field, so
      // without it the cursor is nowhere and the field has to be clicked
      // first. Focusing the first meaningful control is what the ARIA dialog
      // pattern asks for. Same exception, same reason, as
      // `SessionRenameDialog`.
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus={autoFocus}
    />
  );

  // Once every agent is read, a sole agent is named rather than offered;
  // while more may come, it stays a disabled picker.
  const fixedAgent = noChoice && !isLoadingAgents ? selectedAgent : undefined;

  const agentPicker = fixedAgent ? (
    <div className={classes.agentFixed} role="group" aria-label="Agent">
      <div className={classes.agentFixedContent} title={fixedAgent.name}>
        {renderAvatar(fixedAgent)}
        <span className={classes.agentFixedName}>{fixedAgent.name}</span>
      </div>
    </div>
  ) : (
    <Select
      ref={agentSelectRef}
      aria-label="Agent"
      className={
        awaitingAgent
          ? `${classes.agentSelect} ${classes.agentSelectAttention}`
          : classes.agentSelect
      }
      isInvalid={showAgentMissing}
      // `leadingIcon` only reaches the options; the trigger has its own
      // slot, and without this the chosen agent loses the avatar it had
      // in the list.
      icon={selectedAgent ? renderAvatar(selectedAgent) : undefined}
      options={pickerOptions}
      selectedKey={selectedKey}
      onSelectionChange={key => {
        setSearchText('');
        const id = key ? String(key) : undefined;
        if (id === FOOTER_ACTION_ID) {
          pickerFooterAction?.onAction();
          return;
        }
        touched.current = true;
        setSelectedId(id && agentIdOfOption(id));
        setPickedOptionId(id);
        setPickCount(count => count + 1);
      }}
      onOpenChange={isOpen => {
        setOpenedWith(
          isOpen
            ? { recent: recentAgentIds, favorites: favoriteAgentIds }
            : undefined,
        );
        if (!isOpen) {
          setSearchText('');
        }
      }}
      placeholder={readingAgents ? 'Reading your agents…' : pickerPlaceholder}
      // The search text is held here so the options can be the matches,
      // agents found by name first, and so the Recent and Favorites groups
      // can step aside while a search is typed. Without `groupByNamespace`
      // the box keeps bui's own placeholder.
      {...(isSearchable && {
        search: {
          inputValue: searchText,
          onInputChange: setSearchText,
          placeholder: groupByNamespace
            ? `Search ${listed.length} agents`
            : undefined,
          // `matched` already is the search's result.
          filter: () => true,
        },
      })}
      isDisabled={isStarting || noChoice || readingAgents}
    />
  );
  const workspaceLoading = stablePickerRow ? (
    <PickerLoading label="Loading workspace options" />
  ) : undefined;
  const toolchainLoading = stablePickerRow ? (
    <PickerLoading label="Loading toolchain options" />
  ) : undefined;
  const workspacePicker =
    offersWorkspaces && selectedAgent ? (
      <WorkspacePicker
        key={selectedAgent.id}
        agent={selectedAgent}
        value={workspace}
        onChange={next => chooseWorkspace(selectedAgent.id, next)}
        isDisabled={isStarting}
        loadingPlaceholder={workspaceLoading}
      />
    ) : (
      readingAgents && workspaceLoading
    );
  const toolchainPicker =
    offersWorkspaces && selectedAgent ? (
      <ToolchainPicker
        key={`toolchains:${selectedAgent.id}`}
        agent={selectedAgent}
        value={toolchains}
        onChange={picks =>
          setToolchainChoice(
            picks &&
              mergeToolchainChoice(
                toolchainChoice,
                toolchainOffer?.installation === selectedAgent.installation
                  ? toolchainOffer.toolchains
                  : [],
                picks,
              ),
          )
        }
        onOffer={setToolchainOffer}
        isDisabled={isStarting}
        isCompact={isCompact}
        loadingPlaceholder={toolchainLoading}
      />
    ) : (
      readingAgents && toolchainLoading
    );
  const picker = (
    <>
      {agentPicker}
      {workspacePicker}
      {toolchainPicker}
      {renderPickerAccessory?.(selectedAgent)}
    </>
  );
  const pickerHeading = pickerLabel && (
    <Text as="span" variant="body-small" className={classes.pickerLabel}>
      {pickerLabel(selectedAgent)}
    </Text>
  );
  const topPicker = stablePickerRow ? (
    <div
      className={
        isCompact
          ? `${classes.pickerGrid} ${classes.compactPickerGrid}`
          : classes.pickerGrid
      }
    >
      <div className={classes.pickerAgentSlot}>
        {pickerHeading}
        {agentPicker}
      </div>
      <div className={classes.pickerWorkspaceSlot}>{workspacePicker}</div>
      <div className={classes.pickerToolchainSlot}>{toolchainPicker}</div>
      {renderPickerAccessory?.(selectedAgent)}
    </div>
  ) : (
    <div className={classes.pickerRow}>
      {pickerHeading}
      {picker}
    </div>
  );

  // A start in a workspace says its access check, its sign-ins and its
  // refusal above the box; any other failure, of the workspace's too, is the
  // alert below.
  const workspaceNotice =
    startedIn && selectedAgent ? (
      <WorkspaceStartNotice
        installation={selectedAgent.installation}
        workspace={startedIn.name}
        repositories={startedIn.repositories}
        isStarting={isStarting}
        error={error}
        onRetry={() => submit({ workspace: startedIn })}
        onStartWithout={() => {
          chooseWorkspace(selectedAgent.id, undefined);
          submit({ workspace: undefined });
        }}
      />
    ) : null;
  const workspaceSaysError =
    Boolean(startedIn) && workspaceStartNoticeSays(error);

  return (
    <form ref={formRef} onSubmit={handleSubmit}>
      <Flex direction="column" gap="2">
        {workspaceNotice}
        {error instanceof AgentManagerNotConnectedError && selectedAgent
          ? error !== signedInPast && (
              <ConnectAgentManagerAlert
                installation={selectedAgent.installation}
                message={error.message}
                signInRequired={error.signInRequired}
                action="Sessions are started"
                // Signed in: the alert goes. Where the sign-in was made in
                // this tab, the start it answered goes again, as after a
                // workspace's sign-in, while the agent and the prompt are
                // the ones refused. A sign-in made in another tab only clears
                // the alert here: Start is the person's to press.
                onSignedIn={({ here }) => {
                  setSignedInPast(error);
                  const refused = lastStart.current;
                  if (
                    here &&
                    refused &&
                    refused.agentId === selectedAgent.id &&
                    refused.text === text
                  ) {
                    submit({ workspace: startedIn });
                  }
                }}
              />
            )
          : error &&
            !workspaceSaysError && (
              <Alert
                status="danger"
                title="Session not started"
                description={typeof error === 'string' ? error : error.message}
              />
            )}
        {modelWarning && selectedAgent && (
          <Alert
            status="warning"
            title={`${selectedAgent.name}'s model is ${
              SERVED_MODEL_READINESS[modelWarning.readiness].phrase
            }${modelWarning.reason ? ` (${modelWarning.reason})` : ''}`}
            description={`${SERVING_BACKEND_LABEL[modelWarning.backend]} ${
              modelWarning.namespace ? `${modelWarning.namespace}/` : ''
            }${modelWarning.name}: ${
              modelWarning.message
            } Its first turn fails until the model serves again — see Serving on the Models tab.`}
          />
        )}

        {/* The drop target is the box, and only the box: a drop beside it
        is refused page-wide (see `useComposerImages`). */}
        <div {...attached.dropTargetProps}>
          <ComposerFrame
            className={STABLE_CLASS_NAMES.composer}
            minRows={expanded ? EXPANDED_ROWS : COLLAPSED_ROWS}
            maxRows={MAX_ROWS}
            isDropTarget={attached.isDropTarget}
            dropLabel={unsupportedReason ?? DROP_LABEL}
            // Picker-first, the images sit under the picker row, with the text
            // they go with (in the input slot below).
            attachments={pickerOnTop ? undefined : imageList}
            // Picker-first, the frame's input slot carries the picker row and
            // then the text field: the frame stacks its children, so the row
            // heads the box without a slot of its own.
            input={
              pickerOnTop ? (
                <>
                  {topPicker}
                  {imageList}
                  {field}
                </>
              ) : (
                field
              )
            }
            leading={
              pickerOnTop ? undefined : (
                <div className={classes.controlsPickers}>{picker}</div>
              )
            }
            trailing={
              <>
                <ButtonIcon
                  type="submit"
                  aria-label="Start"
                  icon={<ArrowForwardIcon />}
                  // Not disabled while starting: pending keeps the button focused,
                  // so the wait is announced and a failure leaves focus in place.
                  // Agent-first, it waits with the field until an agent is chosen.
                  isDisabled={awaitingAgent || (!canSubmit && !isStarting)}
                  isPending={isStarting || Boolean(queuedStart)}
                />
              </>
            }
          />
        </div>

        <div>
          {/* Always there, so a screen reader announces the text it takes. */}
          <div
            role="status"
            aria-label="Toolchain choice"
            className={classes.toolchainNotice}
          >
            {notice && (
              <Text variant="body-small" color="secondary">
                {notice}
              </Text>
            )}
          </div>
          {problemLine ? (
            <Text variant="body-small" color="danger" role="alert">
              {problemLine}
            </Text>
          ) : (
            <Text variant="body-small" color="secondary">
              {caption}
            </Text>
          )}
        </div>
        {renderFooter?.({ selectedAgent, selectAgent })}
      </Flex>
    </form>
  );
}
