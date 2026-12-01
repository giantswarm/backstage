import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, Button, Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import { ShieldCheck, TriangleAlert } from 'lucide-react';
import {
  CollapsibleToggle,
  EffectBadge,
  type Fact,
  FactList,
  InfoCard,
} from '@giantswarm/backstage-plugin-ui-react';
import type {
  ApprovalDecisionResult,
  ApprovalLookup,
  ApprovalRefusal,
  ApprovalStepView,
  ApprovalValue,
  ApprovalView,
} from '@giantswarm/backstage-plugin-muster';
import { InputBlock } from './InputBlock';

/** How the chat reads and decides the person's pending approvals. */
export type InlineApprovals = {
  get: (url: string) => Promise<ApprovalLookup>;
  decide: (
    url: string,
    decision: 'approve' | 'decline',
    digest: string,
  ) => Promise<ApprovalDecisionResult>;
};

/** The agent the chat talks to: the session's agent. */
export type SessionAgent = { namespace: string; name: string };

/** A value longer than this, or on several lines, starts collapsed. */
const LONG_VALUE = 160;

/**
 * How long Approve and Decline stay inert after the request, with them below
 * it, came into view on a visible page: as muster's own page, so a click
 * meant for something else, or one before the request was read, decides
 * nothing.
 */
export const ARM_AFTER_MS = 1_000;

/** Whether a value starts collapsed. */
export function isCollapsed(value: ApprovalValue): boolean {
  return value.value.length > LONG_VALUE || value.value.includes('\n');
}

/** The id of a value on the card, unique across arguments, preset and steps. */
function valueId(section: string, key: string): string {
  return `${section}\u0000${key}`;
}

function stepSection(step: ApprovalStepView): string {
  return `step:${step.workflow ?? ''}/${step.id}`;
}

/** Why an approval asks, by muster's `source`, in plain words. */
const WHY: Record<string, string> = {
  tool: "the tool's own setting on this connector",
  connector: "the connector's setting for its tools",
  unreviewed: "the connector's tools have not been reviewed yet",
  agent: "this agent's setting",
  'agent-exception': "this agent's exception",
  governance: "the platform's governance (agents are asked here)",
  builtin: 'a built-in rule (this tool always asks agents)',
  unavailable: 'the approval settings could not be read, so it asks',
};

export function whyItAsks(source: string): string {
  return WHY[source] ?? `${source} setting`;
}

/** "in 4 min", "in less than a minute", "now". */
export function expiresIn(expiresAt: string, now = Date.now()): string {
  const ms = Date.parse(expiresAt) - now;
  if (Number.isNaN(ms) || ms <= 0) {
    return 'now';
  }
  const minutes = Math.floor(ms / 60_000);
  return minutes < 1 ? 'in less than a minute' : `in ${minutes} min`;
}

/** An asking agent as the chat names it. */
export type AskingAgent = {
  /** The display name when the binding carries one, else `technical`. */
  name: string;
  /** `namespace/name`, the secondary detail. */
  technical: string;
  /** The display name is shown, so the technical name is secondary. */
  hasDisplayName: boolean;
};

/**
 * The asking agent differs from the session's agent (a sub-agent the
 * session's agent invoked, or another one): only then the chat names it, by
 * display name with `namespace/name` as secondary detail.
 */
export function otherAgent(
  view: ApprovalView,
  sessionAgent: SessionAgent | undefined,
): AskingAgent | undefined {
  if (!view.agent || !sessionAgent) {
    return undefined;
  }
  const sameName = view.agent.name === sessionAgent.name;
  const sameNamespace =
    !view.agent.namespace || view.agent.namespace === sessionAgent.namespace;
  if (sameName && sameNamespace) {
    return undefined;
  }
  const technical = view.agent.namespace
    ? `${view.agent.namespace}/${view.agent.name}`
    : view.agent.name;
  const displayName = view.agent.displayName?.trim();
  return {
    name: displayName || technical,
    technical,
    hasDisplayName: Boolean(displayName),
  };
}

/** `namespace/name` of the asking agent, as muster names it. */
function technicalName(agent: NonNullable<ApprovalView['agent']>): string {
  return agent.namespace ? `${agent.namespace}/${agent.name}` : agent.name;
}

/**
 * Why the card warns about the asking agent, unless muster positively names
 * this conversation's agent (same namespace and name):
 * - `other`: muster names another agent;
 * - `unnamed`: muster names no agent (a delegated token, a binding without
 *   an approval sender, a person's own call);
 * - `unverified`: muster names an agent, but not its namespace, or this
 *   conversation's agent is not known here.
 */
export type AskerNotice =
  | { kind: 'other'; asker: AskingAgent }
  | { kind: 'unnamed' }
  | { kind: 'unverified'; asker: AskingAgent };

export function askerNotice(
  view: ApprovalView,
  sessionAgent: SessionAgent | undefined,
): AskerNotice | undefined {
  if (!view.agent) {
    return { kind: 'unnamed' };
  }
  const technical = technicalName(view.agent);
  const displayName = view.agent.displayName?.trim();
  const asker = {
    name: displayName || technical,
    technical,
    hasDisplayName: Boolean(displayName),
  };
  if (!sessionAgent) {
    return { kind: 'unverified', asker };
  }
  if (view.agent.name !== sessionAgent.name) {
    return { kind: 'other', asker };
  }
  if (!view.agent.namespace) {
    return { kind: 'unverified', asker };
  }
  return view.agent.namespace === sessionAgent.namespace
    ? undefined
    : { kind: 'other', asker };
}

/**
 * Arms the decision: false until `target` has been in view, with the page
 * visible, for `delayMs` without a break; then true until `key` changes (a
 * new request, or the same one shown again after it changed). Without
 * IntersectionObserver the element counts as in view.
 */
export function useArmed(
  target: RefObject<Element>,
  key: string,
  delayMs: number,
): boolean {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    setArmed(false);
    const element = target.current;
    if (!element) {
      return undefined;
    }
    let done = false;
    let inView = typeof IntersectionObserver === 'undefined';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (done) {
        return;
      }
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (inView && document.visibilityState === 'visible') {
        timer = setTimeout(() => {
          done = true;
          setArmed(true);
        }, delayMs);
      }
    };
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(entries => {
            inView = entries.some(entry => entry.isIntersecting);
            update();
          });
    observer?.observe(element);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      done = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      observer?.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, [target, key, delayMs]);
  return armed;
}

const useStyles = makeStyles(theme => ({
  // No inner scroll box: the card grows with the request, and Approve and
  // Decline come after all of it.
  // One text size for the whole card body (the title above it is the only
  // larger text); labels are bold, technical names in brackets.
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1.5),
    overflowWrap: 'anywhere',
    fontSize: 'var(--bui-font-size-3, 0.875rem)',
  },
  // Section labels: the same style as a row's label.
  label: { margin: 0, fontWeight: 600 },
  // Secondary lines: the same size, muted.
  note: {
    margin: 0,
    color: `var(--bui-fg-secondary, ${theme.palette.text.secondary})`,
  },
  stack: { display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5) },
  tag: {
    display: 'inline-block',
    marginLeft: theme.spacing(1),
    padding: '0 6px',
    borderRadius: 4,
    background: 'var(--bui-warning-bg-subdued, #fff4e5)',
    color: 'var(--bui-warning-fg-subdued, #8a4b00)',
  },
  // The tool's name and its effect badge, wrapping as a pair.
  tool: {
    display: 'inline-flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: theme.spacing(1),
    rowGap: theme.spacing(0.5),
  },
  says: {
    margin: theme.spacing(0.5, 0, 0),
    padding: theme.spacing(0.75, 1),
    border: '1px solid var(--bui-border-1, #c0c0c0)',
    borderRadius: 8,
    whiteSpace: 'pre-wrap',
  },
  warning: {
    display: 'flex',
    gap: theme.spacing(1),
    alignItems: 'flex-start',
    padding: 'var(--bui-space-3)',
    borderRadius: 8,
    background: 'var(--bui-warning-bg-subdued, #fff4e5)',
    color: 'var(--bui-warning-fg-subdued, #8a4b00)',
    '& > svg': { flexShrink: 0 },
  },
  warningText: { display: 'flex', flexDirection: 'column', gap: 4 },
  warningLead: { fontWeight: 600 },
  // The heading: the request's own words beside the shield.
  heading: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: theme.spacing(1.5),
    '& > svg': { marginTop: 2, flexShrink: 0 },
  },
  // The text token: #009fff is only 2.9:1 on white, the text colour clears 3:1
  // in light and dark.
  headerIcon: {
    color: `var(--bui-fg-primary, ${theme.palette.text.primary})`,
  },
  actions: { flexWrap: 'wrap' },
}));

type Opened = {
  /** Whether the collapsed value `id` was opened. */
  isOpen: (id: string) => boolean;
  /** The person opened the collapsed value `id`. */
  open: (id: string) => void;
};

function Value({
  value,
  id,
  opened,
}: {
  value: ApprovalValue;
  id: string;
  opened: Opened;
}) {
  const classes = useStyles();
  const text = (
    <>
      <span>{value.value}</span>
      {value.type && <span className={classes.note}> ({value.type})</span>}
    </>
  );
  if (!isCollapsed(value)) {
    return text;
  }
  // Collapsed, never cut: the summary says how much is hidden, the whole
  // value is behind "Show all". Opening it is the person's choice; Approve
  // does not wait for it.
  const open = opened.isOpen(id);
  return (
    <details
      data-testid="approval-collapsed-value"
      onToggle={event => {
        if ((event.currentTarget as HTMLDetailsElement).open) {
          opened.open(id);
        }
      }}
    >
      <summary>
        <span>{value.value.slice(0, 60)}…</span>{' '}
        <span className={classes.label}>
          {open ? 'Showing all' : 'Show all'} {value.value.length} characters
        </span>
        {!open && (
          <span className={classes.note}>
            {' '}
            ({value.value.length - 60} characters hidden)
          </span>
        )}
      </summary>
      {text}
    </details>
  );
}

function Values({
  values,
  section,
  opened,
  testIdPrefix = 'approval-argument',
}: {
  values: ApprovalValue[];
  section: string;
  opened: Opened;
  testIdPrefix?: string;
}) {
  return (
    <FactList
      maxWidth={null}
      preserveWhitespace
      facts={values.map(value => ({
        label: withTechnical(value.label, value.key),
        // A `div`: a collapsed value is a `<details>`, flow content.
        value: (
          <div data-testid={`${testIdPrefix}-${value.key}`}>
            <Value
              value={value}
              id={valueId(section, value.key)}
              opened={opened}
            />
          </div>
        ),
      }))}
    />
  );
}

/**
 * The note when muster does not name this conversation's agent as the one
 * that asks. Another agent can ask here: muster passes on the pages other
 * servers link to, so the link the chat shows can be any pending request of
 * the person's, and an agent this one hands work to asks in its own name.
 */
function AskerWarning({ notice }: { notice: AskerNotice }) {
  const classes = useStyles();
  const named = (asker: AskingAgent) => (
    <>
      <span title={asker.technical} data-testid="approval-asker-name">
        {asker.name}
      </span>
      {asker.hasDisplayName && (
        <>
          {' '}
          (<span data-testid="approval-asker-technical">{asker.technical}</span>
          )
        </>
      )}
    </>
  );
  let lead: ReactNode;
  let advice: ReactNode;
  switch (notice.kind) {
    case 'other':
      lead = (
        <>
          Asked by another agent, {named(notice.asker)}, not by the agent of
          this conversation.
        </>
      );
      advice = (
        <>
          Approve only if you expect it here, for example because you asked this
          conversation&apos;s agent to hand work to {notice.asker.name}.
          Otherwise decline: approving lets {notice.asker.name} run the tool
          below as you.
        </>
      );
      break;
    case 'unverified':
      lead = (
        <>
          Asked by {named(notice.asker)}: the portal cannot confirm that this is
          the agent of this conversation.
        </>
      );
      advice = (
        <>Approve only if you expect this request here; otherwise decline.</>
      );
      break;
    default:
      lead = (
        <>
          muster does not know which agent asks, so this request may not come
          from the agent of this conversation.
        </>
      );
      advice = (
        <>Approve only if you expect this request here; otherwise decline.</>
      );
  }
  return (
    <div
      className={classes.warning}
      role="note"
      data-testid={
        notice.kind === 'other'
          ? 'approval-other-agent'
          : 'approval-unconfirmed-agent'
      }
    >
      <TriangleAlert size="1.25em" aria-hidden />
      <span className={classes.warningText}>
        <span className={classes.warningLead}>{lead}</span>
        <span>{advice}</span>
      </span>
    </div>
  );
}

/** How muster's caller kinds read on the card. */
const CALLER: Record<string, string> = {
  'person bearer':
    'Your own sign-in token, presented directly (no agent session)',
  'actor JWT': 'An agent session acting for you',
  delegated: 'A client acting for you with a delegated token',
};

export function callerOf(kind: string): string {
  return CALLER[kind] ?? kind;
}

/** "Ask, set on this tool" from muster's setting and its source. */
export function settingOf(why: ApprovalView['why']): string {
  const because = `because of ${whyItAsks(why.source)}`;
  if (!why.setting) {
    return because.charAt(0).toUpperCase() + because.slice(1);
  }
  return `${why.setting.charAt(0).toUpperCase()}${why.setting.slice(1)}, ${because}`;
}

/** "Name (technical)", or the technical name alone when it is the name. */
function withTechnical(name: string | undefined, technical: string): string {
  const shown = name?.trim();
  return shown && shown !== technical ? `${shown} (${technical})` : technical;
}

/** A fact whose value carries a test id, as the card's rows do. */
function fact(label: string, testId: string, value: ReactNode): Fact {
  return { label, value: <span data-testid={testId}>{value}</span> };
}

/**
 * What the request shows: everything muster's page shows and the decision's
 * digest covers, as text. A field of the view is either rendered here or
 * named in the test that guards this (`InlineApproval.test.tsx`).
 *
 * The main part names who asks for what (agent, connector, tool, the agent's
 * words); Show details holds how it asks (caller, setting, session, expiry,
 * fingerprint) and the input, in full. Every label and value has the same
 * text style; the display name comes first, the technical name in brackets.
 */
function RequestDetails({
  view,
  sessionAgent,
  opened,
}: {
  view: ApprovalView;
  sessionAgent?: SessionAgent;
  opened: Opened;
}) {
  const classes = useStyles();
  const notice = askerNotice(view, sessionAgent);
  const [showDetails, setShowDetails] = useState(false);
  const moreId = useId();
  const saysId = useId();
  const main: Fact[] = [
    fact(
      'Agent',
      'approval-agent',
      view.agent
        ? withTechnical(view.agent.displayName, technicalName(view.agent))
        : 'Not named by muster',
    ),
    ...(view.connector
      ? [
          fact(
            'Connector',
            'approval-connector',
            withTechnical(view.connector.displayName, view.connector.server),
          ),
        ]
      : []),
    fact(
      view.tool.kind === 'workflow' ? 'Workflow' : 'Tool',
      'approval-tool',
      <span className={classes.tool}>
        <span>{withTechnical(view.tool.title, view.tool.name)}</span>
        {view.changesData && (
          <EffectBadge
            effect="changes"
            subject={view.tool.kind === 'workflow' ? 'workflow' : 'tool'}
          />
        )}
      </span>,
    ),
  ];
  const details: Fact[] = showDetails
    ? [
        fact('Caller', 'approval-caller-kind', callerOf(view.callerKind)),
        fact(
          'Acts for',
          'approval-acts-for',
          <span
            title={`${view.actsFor.subject} at ${view.actsFor.issuer}`}
            data-testid="approval-acts-for-name"
          >
            {view.actsFor.name?.trim() || 'You'}
          </span>,
        ),
        ...(view.tool.exposed
          ? [fact('Called as', 'approval-exposed', view.tool.exposed)]
          : []),
        fact('Setting', 'approval-setting', settingOf(view.why)),
        ...(view.session
          ? [fact('Session', 'approval-session', view.session)]
          : []),
        ...(view.client
          ? [fact('Client', 'approval-client', view.client)]
          : []),
        ...(view.installation
          ? [fact('Installation', 'approval-installation', view.installation)]
          : []),
        fact(
          'Expires',
          'approval-expires',
          <>
            {new Date(view.expiresAt).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}{' '}
            ({expiresIn(view.expiresAt)})
          </>,
        ),
        fact(
          'Fingerprint',
          'approval-fingerprint',
          `SHA-256 ${view.argumentsHash}`,
        ),
        {
          label: 'Input',
          value: <InputBlock canonical={view.canonicalArguments} />,
        },
      ]
    : [];
  return (
    <div className={classes.body} data-testid="approval-details">
      {notice && <AskerWarning notice={notice} />}
      <FactList maxWidth={null} preserveWhitespace facts={main} />
      {view.changes && view.changes.length > 0 && (
        <div className={classes.stack}>
          <p className={classes.label}>What changes</p>
          <FactList
            maxWidth={null}
            preserveWhitespace
            facts={view.changes.map(change => ({
              label: change.field,
              value: `${change.old} → ${change.new}`,
            }))}
          />
        </div>
      )}
      {view.preset && view.preset.length > 0 && (
        <div className={classes.stack}>
          <p className={classes.label}>Approval settings written</p>
          <Values
            values={view.preset}
            section="preset"
            opened={opened}
            testIdPrefix="approval-preset"
          />
        </div>
      )}
      {view.steps && view.steps.length > 0 && (
        <div className={classes.stack}>
          <p className={classes.label}>Steps</p>
          <ol style={{ margin: 0 }}>
            {view.steps.map(step => (
              <li
                key={`${step.workflow ?? ''}/${step.id}`}
                data-testid={`approval-step-${step.id}`}
              >
                <span style={step.asks ? { fontWeight: 600 } : undefined}>
                  {step.workflow && `in workflow ${step.workflow}: `}
                  {withTechnical(step.label, step.tool)}
                  {step.asks && <span className={classes.tag}>Asks</span>}
                </span>
                {step.arguments && step.arguments.length > 0 && (
                  <Values
                    values={step.arguments}
                    section={stepSection(step)}
                    opened={opened}
                    testIdPrefix={`approval-step-${step.id}-argument`}
                  />
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
      {view.agentSays && (
        <div data-testid="approval-agent-says" className={classes.stack}>
          <p className={classes.label} id={saysId}>
            Agent says
          </p>
          <blockquote className={classes.says} aria-labelledby={saysId}>
            {view.agentSays}
          </blockquote>
          <p className={classes.note} data-testid="approval-says-note">
            This is the agent&apos;s own description, and nothing checks it.
            What will actually run is the{' '}
            {view.tool.kind === 'workflow' ? 'workflow' : 'tool'} above with the
            input under Show details.
          </p>
        </div>
      )}
      {/*
        How it asks, and the input: behind Show details, hidden until the
        person opens them. Approve does not wait for it.
      */}
      <div>
        <CollapsibleToggle
          variant="disclosure"
          state={{
            expanded: showDetails,
            toggle: () => setShowDetails(open => !open),
            viewportId: moreId,
          }}
          labels={{ expand: 'Show details', collapse: 'Hide details' }}
        />
      </div>
      <div
        id={moreId}
        hidden={!showDetails}
        data-testid={showDetails ? 'approval-more' : undefined}
      >
        {showDetails && (
          <FactList maxWidth={null} preserveWhitespace facts={details} />
        )}
      </div>
    </div>
  );
}

export type InlineApprovalProps = {
  /** The approval page muster's elicitation links to. */
  url: string;
  approvals: InlineApprovals;
  sessionAgent?: SessionAgent;
  /**
   * The request is decided (here, or already elsewhere): the chat answers
   * the elicitation so the agent goes on.
   */
  onDecided: (status: 'approved' | 'declined') => void;
  /** muster shows nothing here (not trusted, unreachable, ...). */
  onUnavailable?: (refusal: ApprovalRefusal) => void;
  /**
   * muster refused a decision, or it could not be sent, for a reason a
   * retry on the card may not fix (unavailable, an untrusted workload, ...):
   * the panel offers its own ways on beside Approve and Decline.
   */
  onDecisionFailed?: (refusal: ApprovalRefusal) => void;
  /** Whether the chat is sending an answer now. */
  isAnswering: boolean;
  /**
   * How long Approve and Decline stay inert once the request is in view
   * (`ARM_AFTER_MS`). Tests only.
   */
  armAfterMs?: number;
  /** Shown at the end of the card's body, e.g. an answer that was not sent. */
  extra?: ReactNode;
  /**
   * The ways on when the card cannot decide (muster shows nothing here, the
   * request is over, or muster refused a decision): in the card's footer,
   * beside Approve and Decline while the request is pending. Never for a
   * request already approved or declined, which offers Continue only.
   */
  fallbackActions?: ReactNode;
  /** The card's frame. */
  className?: string;
};

/** The heading of a card that shows no request (yet). */
const PLAIN_HEADING = 'Approval request';

type State =
  | { phase: 'loading' }
  | { phase: 'shown'; view: ApprovalView; notice?: string }
  | { phase: 'refused'; refusal: ApprovalRefusal };

/**
 * A pending approval of muster, shown in the chat with everything muster's
 * page shows, and Approve / Decline. Only the person's click decides: the
 * decision goes to muster with the person's token and the digest of exactly
 * what is shown here, and muster refuses it if the request is not that one.
 */
export function InlineApproval(props: InlineApprovalProps) {
  // One card per request: a card reused for the next approval would keep the
  // previous request's view, live buttons and "decided" mark until the new
  // one loads.
  return <InlineApprovalCard key={props.url} {...props} />;
}

function InlineApprovalCard({
  url,
  approvals,
  sessionAgent,
  onDecided,
  onUnavailable,
  onDecisionFailed,
  isAnswering,
  armAfterMs = ARM_AFTER_MS,
  extra,
  fallbackActions,
  className,
}: InlineApprovalProps) {
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [deciding, setDeciding] = useState<'approve' | 'decline'>();
  const [error, setError] = useState<string>();
  const decided = useRef(false);
  const latest = useRef({ onDecided, onUnavailable, onDecisionFailed });
  latest.current = { onDecided, onUnavailable, onDecisionFailed };

  const finish = useCallback((status: 'approved' | 'declined') => {
    if (decided.current) {
      return;
    }
    decided.current = true;
    latest.current.onDecided(status);
  }, []);

  const load = useCallback(
    async (notice?: string) => {
      try {
        const lookup = await approvals.get(url);
        if ('view' in lookup) {
          setState({ phase: 'shown', view: lookup.view, notice });
          const { status } = lookup.view;
          if (
            status !== 'pending' &&
            status !== 'approved' &&
            status !== 'declined'
          ) {
            // Expired (or otherwise over) and not decided: nothing to
            // decide here, so the panel offers its own way on.
            latest.current.onUnavailable?.({
              status: 410,
              error: status,
              message: `This request is ${status}.`,
            });
          }
          return;
        }
        setState({ phase: 'refused', refusal: lookup.refusal });
        latest.current.onUnavailable?.(lookup.refusal);
      } catch (e) {
        const refusal = {
          status: 0,
          error: 'unreachable',
          message:
            e instanceof Error ? e.message : 'The request could not be read.',
        };
        setState({ phase: 'refused', refusal });
        latest.current.onUnavailable?.(refusal);
      }
    },
    [approvals, url],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Back from muster's page in another tab: show what stands now.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !decided.current) {
        void load();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  const decide = async (
    view: ApprovalView,
    decision: 'approve' | 'decline',
  ) => {
    setDeciding(decision);
    setError(undefined);
    try {
      const result = await approvals.decide(url, decision, view.digest);
      if ('status' in result) {
        finish(result.status);
        return;
      }
      const { refusal } = result;
      if (
        refusal.error === 'decided' &&
        (refusal.decided === 'approved' || refusal.decided === 'declined')
      ) {
        // Decided meanwhile (on muster's page): the chat goes on with what
        // stands, which the person's click asked for.
        finish(refusal.decided);
        return;
      }
      if (refusal.error === 'changed') {
        await load(
          'The request is not the one shown before. Check it again before you decide.',
        );
        return;
      }
      setError(refusal.message);
      // A retry may meet the same refusal (unavailable, an untrusted
      // workload): the panel offers its own ways on beside Approve and
      // Decline, so the person is never stuck.
      latest.current.onDecisionFailed?.(refusal);
      // Expired, gone, or muster refuses this page now: read again, so the
      // card shows what stands and the panel offers its own way on when
      // nothing can be decided here.
      await load();
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'The decision could not be sent.';
      setError(message);
      latest.current.onDecisionFailed?.({
        status: 0,
        error: 'unreachable',
        message,
      });
    } finally {
      setDeciding(undefined);
    }
  };

  if (state.phase !== 'shown') {
    return (
      <ApprovalFrame
        heading={PLAIN_HEADING}
        className={className}
        footer={fallbackActions}
      >
        {state.phase === 'loading' ? (
          <Text as="p" variant="body-medium" color="secondary" role="status">
            Loading the request…
          </Text>
        ) : (
          <Alert
            status={state.refusal.error === 'foreign' ? 'danger' : 'warning'}
            title={
              state.refusal.error === 'foreign'
                ? 'This request is someone else’s'
                : 'The request can’t be shown here'
            }
            description={state.refusal.message}
            data-testid="approval-refused"
          />
        )}
        {extra}
      </ApprovalFrame>
    );
  }

  return (
    <ShownApproval
      key={state.view.digest}
      view={state.view}
      notice={state.notice}
      error={error}
      deciding={deciding}
      isAnswering={isAnswering}
      sessionAgent={sessionAgent}
      armAfterMs={armAfterMs}
      onDecide={decision => void decide(state.view, decision)}
      onContinue={finish}
      extra={extra}
      fallbackActions={fallbackActions}
      className={className}
    />
  );
}

/**
 * The card: the request's heading over a rule, the request, and its
 * decision under a rule (`InfoCard` with dividers).
 */
function ApprovalFrame({
  heading,
  footer,
  className,
  children,
}: {
  heading: string;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const classes = useStyles();
  return (
    <InfoCard
      dividers
      footerAlign="start"
      titleAs="h3"
      className={className}
      data-testid="approval-card"
      title={
        <span className={classes.heading}>
          <ShieldCheck
            size="1.25em"
            aria-hidden
            className={classes.headerIcon}
          />
          <span>{heading}</span>
        </span>
      }
      footerActions={footer}
    >
      <Flex direction="column" gap="3">
        {children}
      </Flex>
    </InfoCard>
  );
}

/**
 * One shown view of a request. Keyed by its digest: shown again after it
 * changed, it starts unarmed with every collapsed value closed.
 */
function ShownApproval({
  view,
  notice,
  error,
  deciding,
  isAnswering,
  sessionAgent,
  armAfterMs,
  onDecide,
  onContinue,
  extra,
  fallbackActions,
  className,
}: {
  view: ApprovalView;
  notice?: string;
  error?: string;
  deciding?: 'approve' | 'decline';
  isAnswering: boolean;
  sessionAgent?: SessionAgent;
  armAfterMs: number;
  onDecide: (decision: 'approve' | 'decline') => void;
  onContinue: (status: 'approved' | 'declined') => void;
  extra?: ReactNode;
  fallbackActions?: ReactNode;
  className?: string;
}) {
  const classes = useStyles();
  const actions = useRef<HTMLDivElement>(null);
  const armed = useArmed(actions, view.digest, armAfterMs);
  const [openedIds, setOpenedIds] = useState<ReadonlySet<string>>(new Set());
  const opened = useMemo<Opened>(
    () => ({
      isOpen: id => openedIds.has(id),
      open: id =>
        setOpenedIds(previous =>
          previous.has(id) ? previous : new Set([...previous, id]),
        ),
    }),
    [openedIds],
  );
  const pending = view.status === 'pending';
  const busy = Boolean(deciding) || isAnswering;
  const footer = pending ? (
    <Flex
      ref={actions}
      gap="2"
      className={classes.actions}
      data-testid="approval-actions"
    >
      <Button
        variant="primary"
        size="small"
        isDisabled={!armed || busy}
        onPress={() => onDecide('approve')}
      >
        {deciding === 'approve' ? 'Approving…' : 'Approve'}
      </Button>
      <Button
        variant="secondary"
        size="small"
        isDisabled={!armed || busy}
        onPress={() => onDecide('decline')}
      >
        {deciding === 'decline' ? 'Declining…' : 'Decline'}
      </Button>
      {fallbackActions}
    </Flex>
  ) : (
    <Flex gap="2" align="center" className={classes.actions}>
      <Text as="p" variant="body-small" role="status">
        This request was already {view.status}.
      </Text>
      {/*
        Decided already: Continue goes on with what stands. Done or Not now
        beside it would answer the agent against muster's decision.
      */}
      {view.status === 'approved' || view.status === 'declined' ? (
        <Button
          variant="primary"
          size="small"
          isDisabled={isAnswering}
          onPress={() => onContinue(view.status as 'approved' | 'declined')}
        >
          Continue
        </Button>
      ) : (
        fallbackActions
      )}
    </Flex>
  );
  return (
    <ApprovalFrame heading={view.heading} className={className} footer={footer}>
      {notice && <Alert status="warning" description={notice} />}
      <RequestDetails view={view} sessionAgent={sessionAgent} opened={opened} />
      {error && (
        <Alert
          status="danger"
          title="Nothing was decided"
          description={error}
        />
      )}
      {extra}
    </ApprovalFrame>
  );
}
