import { ReactNode } from 'react';
import { Alert, Badge, Flex } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import LoopIcon from '@material-ui/icons/Loop';

import {
  CANCELED_STATE,
  classifyFailureText,
  isCredentialsRefusedText,
} from '@giantswarm/backstage-plugin-agent-platform-common';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Connector identity is owned by the Muster plugin.
import { ConnectorLogo } from '@giantswarm/backstage-plugin-muster';
import { PHONE_MEDIA } from '@giantswarm/backstage-plugin-ui-react';
import { isUnansweredTurn, TimelineItem } from '../../lib/kagentTimeline';
import { ActivityRow, InertActivityRow } from './ActivityRow';
import { AttachmentEntry } from './AttachmentEntry';
import { EgressRefusedEntry, EgressSettingsLink } from './EgressRefusedEntry';
import { MessageMarkdown } from './MessageMarkdown';
import { PayloadBlock } from './PayloadBlock';
import { TurnFailureDetails } from './TurnFailureDetails';
import { UserMessage } from './UserMessage';
import { WorkspaceNoticeEntry } from './WorkspaceNoticeEntry';
import {
  agentCallLabel,
  builtinCallLine,
  CallLine,
  expandablePayloads,
  formatTokens,
  hasExpandableDetail,
  humanizeToolName,
  musterCallLine,
  summarizeArgs,
} from './helpers';

const useStyles = makeStyles(theme => ({
  triggerContent: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    minWidth: 0,
    flex: 1,
  },
  // The exact tool name in an opened row's detail, in monospace as the
  // arguments and result under it. One line that ellipsizes rather than
  // widening the row: at phone width a long tool name would otherwise push the
  // row past the viewport, since `nowrap` text cannot shrink below its content
  // without `minWidth: 0`.
  rowName: {
    fontFamily: 'monospace',
    fontSize: '0.8125rem',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    minWidth: 0,
  },
  // A collapsed row's title, a tool's exact name included: in the text's own
  // font, as the meta tools' labels; the exact call is in monospace once the
  // row is opened.
  rowTitle: {
    fontSize: '0.8125rem',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    minWidth: 0,
  },
  // A meta tool's label never gives way: it says what the row is.
  musterLabel: {
    fontSize: '0.8125rem',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    flexShrink: 0,
  },
  // The connector gives way only past a share of the row, so a long name
  // cannot squeeze the tool out.
  connector: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    fontSize: '0.8125rem',
    whiteSpace: 'nowrap',
    minWidth: 0,
    maxWidth: '40%',
    flexShrink: 0,
    '& > span:last-child': {
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    },
  },
  // The tool or argument after a label: ellipsized, and no wider than its
  // text, so the pending marker follows it.
  argument: {
    fontFamily: 'monospace',
    fontSize: '0.75rem',
    color: theme.palette.text.secondary,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    minWidth: 0,
  },
  // Under the exact name in an opened meta tool row: the wrapper it ran in.
  identifier: {
    fontFamily: 'monospace',
    fontSize: '0.75rem',
    color: theme.palette.text.secondary,
    overflowWrap: 'anywhere',
  },
  exactName: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.25),
    minWidth: 0,
    '& > span:first-child': {
      overflowWrap: 'anywhere',
    },
  },
  summary: {
    fontFamily: 'monospace',
    fontSize: '0.75rem',
    color: theme.palette.text.secondary,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    minWidth: 0,
    flex: 1,
  },
  spinner: {
    width: 14,
    height: 14,
    flexShrink: 0,
    color: theme.palette.text.secondary,
    animation: '$spin 1s linear infinite',
    '@media (prefers-reduced-motion)': {
      animation: 'none',
    },
  },
  '@keyframes spin': {
    from: { transform: 'rotate(0deg)' },
    to: { transform: 'rotate(-360deg)' },
  },
  reasoningBody: {
    borderLeft: `2px solid ${theme.palette.divider}`,
    paddingLeft: theme.spacing(1.5),
    color: theme.palette.text.secondary,
    fontStyle: 'italic',
    maxHeight: 320,
    overflowY: 'auto',
    // The payloads' rule (`PayloadBlock`): a scroller short enough on a phone
    // that a swipe can land beside it and move the conversation (T22 C3).
    [PHONE_MEDIA]: {
      maxHeight: 'min(320px, 40dvh)',
    },
  },
  payloads: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1.5),
  },
  questions: {
    // Indented to hang under the row's text, past the chevron gutter.
    paddingLeft: theme.spacing(3),
  },
  // The reason is the provider's or runtime's error verbatim — often a JSON body
  // with its own line breaks — so it keeps its shape rather than collapsing into
  // one long line, and wraps rather than widening the column.
  failureReason: {
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    fontFamily: 'monospace',
    fontSize: '0.8125rem',
  },
}));

/**
 * The connector a tool name belongs to, as Customize names it, with the
 * tool's own part — `undefined` when no connector's prefix matches.
 */
export type ConnectorOf = (
  toolName: string,
) => { connector: string; tool: string; icon?: string } | undefined;

export type TimelineEntryProps = {
  item: TimelineItem;
  /** Whether a collapsible entry starts open. */
  defaultExpanded?: boolean;
  /**
   * Whether the agent is mid-turn. A pending call then shows a spinner —
   * it is genuinely running — where a pending call in a finished session
   * shows "no result": nothing is coming.
   */
  isAgentWorking?: boolean;
  /**
   * The row's register. Plain (the default) heads each tool call, delegation
   * and approval with a readable line — what it did, via which connector, and
   * its status — and folds the exact call (tool identifier, arguments,
   * result) out in place. Technical heads it with the exact tool name and the
   * argument summary, as inside an opened work summary, except for the rows
   * `CallLineLabel` reads in words: muster's meta tools, whose tool drops the
   * prefix of the connector named beside it, and the built-ins
   * `builtinCallLine` knows. Either way the detail is a disclosure on the
   * row, never a view-wide switch.
   */
  technical?: boolean;
  /**
   * A user message only: a line under the bubble saying who wrote it when it
   * was not the person — the portal's prepared opener of a hand-off session.
   */
  caption?: string;
  /**
   * A user message only: whether a long one is shown whole, held by the
   * timeline so it outlives the row (see `UserMessage`).
   */
  isMessageExpanded?: boolean;
  onMessageExpandedChange?: (expanded: boolean) => void;
  /** Names a tool call's connector in the plain register (UX review M2). */
  connectorOf?: ConnectorOf;
  /** An egress refusal only: where the agent's egress is set. */
  egressSettings?: EgressSettingsLink;
};

/** Prose from the agent, rendered as markdown. */
function MessageBody({ text }: { text: string }) {
  return <MessageMarkdown text={text} />;
}

/**
 * What to call an entry's arguments.
 *
 * A confirmation request's payload is not something the agent did: for a permission
 * request it is the call it *proposed*, and for `ask_user` it is the questions
 * themselves.
 */
function argsLabel(item: TimelineItem): string {
  if (item.kind !== 'approval') {
    return 'Arguments';
  }
  return item.asks === 'input' ? 'Questions' : 'Proposed arguments';
}

/** Label and payloads for a tool call or a delegation. */
function CallDetail({ item }: { item: TimelineItem }) {
  const classes = useStyles();
  const payloads = expandablePayloads(item);
  if (!payloads) {
    return null;
  }
  const { args, result } = payloads;
  // A row's header names the tool in the text's font, in words in the plain
  // register; opening it is asking for the exact call, so the identifier
  // leads the detail, in monospace as the payloads.
  const exactName =
    item.kind === 'tool-call' || item.kind === 'approval'
      ? item.toolName
      : undefined;
  // A meta tool's detail also names the wrapper it ran in.
  const muster =
    item.kind === 'tool-call' || item.kind === 'approval'
      ? item.muster
      : undefined;
  const wrapper =
    muster && muster.identifier !== exactName ? muster.identifier : undefined;

  return (
    <div className={classes.payloads}>
      {exactName && (
        <span className={classes.exactName} data-testid="timeline-exact-name">
          <span className={classes.rowName}>{exactName}</span>
          {wrapper && (
            <span className={classes.identifier}>through {wrapper}</span>
          )}
        </span>
      )}
      {args && <PayloadBlock label={argsLabel(item)} content={args} />}
      {result && <PayloadBlock label="Result" content={result} />}
    </div>
  );
}

/**
 * Whether a pending call should read as running.
 *
 * `isPending` only says kagent recorded no result. While the agent works that
 * means "in flight"; once the session is done it means the result never came.
 */
function PendingMarker({
  isPending,
  isAgentWorking,
}: {
  isPending: boolean;
  isAgentWorking: boolean;
}) {
  const classes = useStyles();
  if (!isPending) {
    return null;
  }
  if (isAgentWorking) {
    return <LoopIcon className={classes.spinner} aria-label="running" />;
  }
  return <Badge size="small">no result</Badge>;
}

/**
 * A tool as a row names it. Plain: the tool's name as words and the connector
 * as Customize names it, or the proxy when no connector matches (the servers
 * are still loading, or none has the prefix), so a proxied call never reads as
 * a direct one. Technical: the exact identifier and the proxy.
 */
function ToolLabel({
  toolName,
  via,
  technical,
  connectorOf,
}: {
  toolName: string;
  via?: string;
  technical: boolean;
  connectorOf?: ConnectorOf;
}) {
  const classes = useStyles();
  if (technical) {
    return (
      <>
        <span className={classes.rowTitle} title={toolName}>
          {toolName}
        </span>
        {via && <Badge size="small">via {via}</Badge>}
      </>
    );
  }
  const owner = connectorOf?.(toolName);
  return (
    <>
      <span className={classes.rowTitle}>
        {humanizeToolName(owner?.tool ?? toolName)}
      </span>
      {owner && <Badge size="small">{owner.connector}</Badge>}
      {!owner && via && <Badge size="small">via {via}</Badge>}
    </>
  );
}

/**
 * A row in words: what the agent did ("Find tools", "Write file"), the
 * connector and tool a `call_tool` or `describe_tool` names, or the argument
 * the call looked for or acted on. Never the toolserver's prefix or the raw
 * arguments: those are in the detail. The tool is named without its
 * connector's `x_<server>_` prefix, which the connector beside it already
 * says: exactly in the technical register (every row in a work summary), in
 * words in the plain one (an approval). Its hover title keeps the whole name,
 * so two servers of one connector family can be told apart. The values are
 * the agent's, so they are only ever rendered as text.
 */
function CallLineLabel({
  line,
  technical,
  connectorOf,
}: {
  line: CallLine;
  technical: boolean;
  connectorOf?: ConnectorOf;
}) {
  const classes = useStyles();
  const owner = line.tool ? connectorOf?.(line.tool) : undefined;
  // `||`: a tool named exactly the prefix leaves no own part.
  let toolText = owner?.tool || line.tool;
  if (toolText && !technical) {
    toolText = humanizeToolName(toolText);
  }
  const detail = toolText ?? line.summary;
  return (
    <>
      <span className={classes.musterLabel}>
        {line.label}
        {detail ? ':' : ''}
      </span>
      {/* The spaces are for the row's accessible name; the flex gap spaces
          it on screen. */}
      {owner && ' '}
      {owner && (
        <span className={classes.connector} data-testid="timeline-connector">
          <ConnectorLogo
            name={owner.connector}
            icon={owner.icon}
            size={18}
            round
            decorative
          />
          <span title={owner.connector}>{owner.connector}</span>
        </span>
      )}
      {detail && ' '}
      {detail && (
        <span className={classes.argument} title={line.tool ?? detail}>
          {detail}
        </span>
      )}
    </>
  );
}

/**
 * The one-line header of a trace entry.
 *
 * `technical` decides the register. Plain names what happened in words — the
 * tool's name split into a phrase, the connector it went via, its status — and
 * omits the argument summary, which is exactly the raw payload the plain view
 * exists to spare the reader. Technical keeps the exact identifiers, except
 * where `CallLineLabel` reads a row in words.
 */
function CollapsedSummary({
  item,
  isAgentWorking = false,
  technical = false,
  connectorOf,
}: {
  item: TimelineItem;
  isAgentWorking?: boolean;
  technical?: boolean;
  connectorOf?: ConnectorOf;
}) {
  const classes = useStyles();

  switch (item.kind) {
    case 'reasoning':
      return (
        <span className={classes.triggerContent}>
          <span className={classes.rowTitle}>Reasoning</span>
          <span className={classes.summary}>
            {item.text.replace(/\s+/g, ' ').trim()}
          </span>
        </span>
      );
    case 'tool-call': {
      // A built-in is the harness's own, never a proxied call's.
      const line = item.muster
        ? musterCallLine(item.muster, item.toolName, item.args)
        : (!item.via && builtinCallLine(item.toolName, item.args)) || undefined;
      if (line) {
        return (
          <span className={classes.triggerContent}>
            <CallLineLabel
              line={line}
              technical={technical}
              connectorOf={connectorOf}
            />
            <PendingMarker
              isPending={item.isPending}
              isAgentWorking={isAgentWorking}
            />
          </span>
        );
      }
      return (
        <span className={classes.triggerContent}>
          <ToolLabel
            toolName={item.toolName}
            via={item.via}
            technical={technical}
            connectorOf={connectorOf}
          />
          <PendingMarker
            isPending={item.isPending}
            isAgentWorking={isAgentWorking}
          />
          {technical && (
            <span className={classes.summary}>{summarizeArgs(item.args)}</span>
          )}
        </span>
      );
    }
    case 'agent-call':
      return (
        <span className={classes.triggerContent}>
          <span className={classes.rowTitle}>
            Delegated to {agentCallLabel(item.agentId)}
          </span>
          {item.tokens && (
            <Badge size="small">{formatTokens(item.tokens.total)} tokens</Badge>
          )}
          <PendingMarker
            isPending={item.isPending}
            isAgentWorking={isAgentWorking}
          />
        </span>
      );
    case 'approval': {
      // The proposed tool names what needs approving, which is the point of
      // the row. For a question it is always `ask_user` — noise.
      const proposedTool = item.asks === 'approval' ? item.toolName : undefined;
      // A proposed built-in names what it would act on, as its call row
      // does: which file a write would change is what is being approved.
      const proposedBuiltin =
        proposedTool && !item.muster && !item.via
          ? builtinCallLine(proposedTool, item.args)
          : undefined;
      return (
        <span className={classes.triggerContent}>
          {/* Beside a call read in words, the title keeps its width and the
              argument, which has a hover title, gives way. */}
          <span
            className={
              proposedTool && (item.muster || proposedBuiltin)
                ? classes.musterLabel
                : classes.rowTitle
            }
          >
            {item.asks === 'input'
              ? 'User input requested'
              : 'Approval requested'}
          </span>
          {/* A proposed call of muster's meta tools is named as its call is;
              the meta tool's own arguments are on `muster` where `args` keep
              the call as Allow sends it. */}
          {proposedTool && item.muster && (
            <CallLineLabel
              line={musterCallLine(
                item.muster,
                proposedTool,
                item.muster.args ?? item.args,
              )}
              technical={technical}
              connectorOf={connectorOf}
            />
          )}
          {proposedBuiltin && (
            <CallLineLabel
              line={proposedBuiltin}
              technical={technical}
              connectorOf={connectorOf}
            />
          )}
          {proposedTool && !item.muster && !proposedBuiltin && (
            <ToolLabel
              toolName={proposedTool}
              via={item.via}
              technical={technical}
              connectorOf={connectorOf}
            />
          )}
          <ApprovalVerdict item={item} />
        </span>
      );
    }
    default:
      return null;
  }
}

/**
 * How the user answered a confirmation request.
 *
 * The wording follows what was asked. ADK records both a permission request and a
 * question as the same "approved"/"rejected" decision, but "Approved" says nothing
 * about a question — the user simply replied. So a question reports
 * "Responded"/"Declined" and a permission request "Approved"/"Rejected".
 *
 * An undefined verdict is never rendered as consent: the parser deliberately
 * declines to guess when kagent used wording it doesn't recognise, and claiming
 * approval would misreport the user's own action.
 */
function ApprovalVerdict({ item }: { item: TimelineItem }) {
  if (item.kind !== 'approval') {
    return null;
  }
  const isQuestion = item.asks === 'input';
  if (item.verdict === 'approved') {
    return <Badge size="small">{isQuestion ? 'Responded' : 'Approved'}</Badge>;
  }
  if (item.verdict === 'rejected') {
    return <Badge size="small">{isQuestion ? 'Declined' : 'Rejected'}</Badge>;
  }
  return (
    <Badge size="small">
      {isQuestion ? 'Awaiting a reply' : 'Awaiting a decision'}
    </Badge>
  );
}

/**
 * One entry in the session timeline.
 *
 * Conversation messages render in full — the user's as a right-aligned bubble,
 * the agent's as prose. Everything else — reasoning, tool calls, delegations,
 * approvals — is a quiet one-line disclosure row, because the agent's working is
 * what makes this screen worth opening but a wall of tool payloads is unreadable.
 *
 * `defaultExpanded` only applies on mount.
 */
export function TimelineEntry({
  item,
  defaultExpanded = false,
  isAgentWorking = false,
  technical = false,
  caption,
  isMessageExpanded,
  onMessageExpandedChange,
  connectorOf,
  egressSettings,
}: TimelineEntryProps) {
  const classes = useStyles();

  // Narrowed on the kinds rather than through `isCollapsible`, so the compiler
  // knows `text` exists in this branch.
  if (item.kind === 'user-message') {
    return (
      <UserMessage
        text={item.text}
        caption={caption}
        expanded={isMessageExpanded}
        onExpandedChange={onMessageExpandedChange}
      />
    );
  }

  if (item.kind === 'agent-message') {
    return (
      <div data-testid="timeline-agent-message">
        <MessageBody text={item.text} />
      </div>
    );
  }

  if (item.kind === 'attachment') {
    return <AttachmentEntry item={item} />;
  }

  if (item.kind === 'workspace-notice') {
    return <WorkspaceNoticeEntry notice={item.notice} />;
  }

  if (item.kind === 'egress-refused') {
    return <EgressRefusedEntry item={item} egressSettings={egressSettings} />;
  }

  // The turn ended without answering — it failed, was rejected, or was canceled.
  // Rendered as an alert, not as prose: before this entry existed such a turn
  // showed the user's message with nothing under it, the header badge being the
  // only sign — and on a session whose model the provider refuses, every message
  // sent appeared to do nothing. The badge reads the *newest* task, so on a
  // session that went on afterwards there was no sign at all.
  if (item.kind === 'turn-failed') {
    // A turn the person stopped is not an error, so it does not wear one: an
    // `info` alert, in the words of the thing they did. Where a failure says
    // "kagent recorded no reason" when it gave none, a cancel says nothing at
    // all: kagent records no reason for one as a rule, the reason is that
    // somebody pressed Stop, and announcing its absence would read as a fault.
    //
    // The title carries it alone for a second reason. A canceled turn often has
    // the agent's half-finished reply directly above it — kagent keeps what it
    // streamed, as an artifact, and `toWireTask` merges that into the history —
    // so a line here about how far it got would contradict what the reader can
    // see. The entry says when the turn ended; the turn itself says what it
    // managed.
    // kagent marked the turn completed, but the agent produced nothing in it.
    // A failure for the person, who got no answer, so it wears the failure's
    // alert, and says what to do about it.
    if (isUnansweredTurn(item)) {
      return (
        <div data-testid="timeline-turn-unanswered">
          <Alert
            status="danger"
            icon
            title="This turn ended without an answer"
            description={
              item.reason
                ? `The model returned no output. Its stop reason: ${item.reason}. Send your message again to retry.`
                : 'The model returned no output, and kagent recorded no reason. Send your message again to retry.'
            }
          />
        </div>
      );
    }

    if (item.state === CANCELED_STATE) {
      return (
        <div data-testid="timeline-turn-canceled">
          <Alert
            status="info"
            icon
            title="This turn was canceled"
            description={
              item.reason ? (
                <span className={classes.failureReason}>{item.reason}</span>
              ) : undefined
            }
          />
        </div>
      );
    }

    // A turn the *runtime* failed — kagent could not bring the agent's process
    // back to read the message — is not the agent's failure, and the runtime's
    // words alone (`actor "ai-…" request timed out`) explained nothing to the
    // person who read them on gazelle. Said in the portal's words, with the
    // runtime's kept as the evidence; the page's notice below the conversation
    // carries the way out.
    const failure = classifyFailureText(item.reason);
    const runtimeLost = failure === 'runtime-lost';
    const modelUnavailable = failure === 'model-unavailable';
    let title = 'This turn failed';
    if (runtimeLost) {
      title = 'Could not reach the agent’s runtime';
    } else if (modelUnavailable) {
      title = 'Could not get an answer from the model';
    } else if (item.state === 'rejected') {
      title = 'This turn was rejected';
    }
    let description: ReactNode = 'kagent recorded no reason.';
    if (runtimeLost) {
      description = (
        <span className={classes.failureReason}>
          kagent could not bring the agent’s runtime back to answer this
          message. The runtime said: {item.reason}
        </span>
      );
    } else if (modelUnavailable && item.reason) {
      description = (
        <Flex direction="column" gap="2">
          <span>
            {isCredentialsRefusedText(item.reason)
              ? 'The agent could not access its model. Ask your platform team to check the model’s credentials and permissions.'
              : 'Try again, or ask your platform team for help if this continues.'}
          </span>
          <TurnFailureDetails text={item.reason} />
        </Flex>
      );
    } else if (item.reason) {
      description = (
        <span className={classes.failureReason}>{item.reason}</span>
      );
    }
    return (
      <div
        data-testid="timeline-turn-failed"
        data-runtime-lost={runtimeLost ? 'true' : undefined}
        data-model-unavailable={modelUnavailable ? 'true' : undefined}
      >
        <Alert status="danger" icon title={title} description={description} />
      </div>
    );
  }

  // No expander when there is nothing behind it. A disclosure that opens onto an
  // empty panel invites a click and answers with nothing. Everything else
  // folds its detail out in place — reasoning its prose, a call or an approval
  // its exact arguments and result.
  const isExpandable = hasExpandableDetail(item);
  if (!isExpandable) {
    const questions =
      item.kind === 'approval' ? (item.questions ?? []) : undefined;
    return (
      <div data-testid={`timeline-${item.kind}`}>
        <InertActivityRow>
          <CollapsedSummary
            item={item}
            isAgentWorking={isAgentWorking}
            technical={technical}
            connectorOf={connectorOf}
          />
        </InertActivityRow>
        {/* A question is the last thing the agent said, so it reads as prose in
            the conversation rather than as a payload to go looking for. Several
            questions can arrive in one `ask_user`; they are numbered so a reply
            can refer to them. */}
        {questions && questions.length > 0 && (
          <div className={classes.questions}>
            <MessageBody
              text={
                questions.length === 1
                  ? questions[0]
                  : questions.map((text, i) => `${i + 1}. ${text}`).join('\n\n')
              }
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid={`timeline-${item.kind}`}>
      <ActivityRow
        id={item.id}
        defaultExpanded={defaultExpanded}
        variant={item.kind === 'reasoning' ? 'plain' : 'card'}
        trigger={
          <CollapsedSummary
            item={item}
            isAgentWorking={isAgentWorking}
            technical={technical}
            connectorOf={connectorOf}
          />
        }
      >
        {item.kind === 'reasoning' ? (
          <div className={classes.reasoningBody}>
            <MessageBody text={item.text} />
          </div>
        ) : (
          <CallDetail item={item} />
        )}
      </ActivityRow>
    </div>
  );
}
