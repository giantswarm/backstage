import {
  a2aPartWireSchema,
  A2aPartWire,
  a2aMessageWireSchema,
  A2aMessageWire,
} from './kagentTaskSchema';
import {
  isKagentMetadataFlagSet,
  readKagentMetadata,
  readKagentMetadataString,
  readKagentSubagentUsage,
} from './kagentMetadata';
import { asRecord } from './record';
import { asNonEmptyString } from './values';

/**
 * Primitives for reading A2A message parts the way kagent writes them.
 *
 * kagent packs several distinct things into the same `DataPart` shape and
 * discriminates via the part's `metadata.type`, so classification is a handful
 * of small predicates rather than a discriminated union on the wire. Kept in one
 * place because both the timeline and the token summary need them.
 *
 * Every function here tolerates arbitrary input: this layer is reached with
 * whatever kagent sent.
 */

/** kagent's separator for an agent reference encoded as a python identifier. */
const AGENT_NAMESPACE_SEPARATOR = '__NS__';

/**
 * ADK-internal tool calls that are plumbing, not agent activity.
 *
 * kagent's own UI hides these too (`extractToolCallRequests`): a credential
 * request is an auth handshake, and `ask_user` is rendered by the approval path
 * rather than as a tool call. Showing them would be noise indistinguishable from
 * real work.
 */
/**
 * ADK's tool for asking the user a question.
 *
 * Arrives wrapped in a confirmation request like an approval does, but it asks for
 * an *answer*, not permission — so it reads quite differently, and kagent's own UI
 * branches on this name for the same reason (`buildApprovalMessage`).
 */
export const ASK_USER_TOOL_NAME = 'ask_user';

const INTERNAL_TOOL_NAMES = new Set([
  'adk_request_credential',
  ASK_USER_TOOL_NAME,
]);

/** The tool name kagent uses for a human-in-the-loop confirmation request. */
export const CONFIRMATION_TOOL_NAME = 'adk_request_confirmation';

/**
 * muster's proxy tool. Agents reach most MCP tools through it, so the tool a call
 * *appears* to make is almost always this one.
 */
export const MUSTER_PROXY_TOOL_NAME = 'call_tool';

/** What the UI shows as the origin of a proxied call — the product name. */
export const MUSTER_PROXY_LABEL = 'Muster';

/**
 * muster's meta tools: how an agent finds, describes and calls the
 * connectors' tools, and reads their resources and prompts.
 */
export const MUSTER_META_TOOLS = [
  MUSTER_PROXY_TOOL_NAME,
  'describe_tool',
  'filter_tools',
  'list_tools',
  'list_core_tools',
  'filter_resources',
  'get_resource',
  'describe_resource',
  'list_resources',
  'filter_prompts',
  'get_prompt',
  'describe_prompt',
  'list_prompts',
] as const;
export type MusterMetaTool = (typeof MUSTER_META_TOOLS)[number];

const META_TOOLS: ReadonlySet<string> = new Set(MUSTER_META_TOOLS);

/**
 * The argument a meta tool cannot do without. A call of one without it does
 * not fit the shape this module reads, and keeps its raw form.
 */
const REQUIRED_ARGUMENT: Partial<Record<MusterMetaTool, string>> = {
  call_tool: 'name',
  describe_tool: 'name',
  get_resource: 'uri',
  describe_resource: 'uri',
  get_prompt: 'name',
  describe_prompt: 'name',
};

/** A call of one of muster's meta tools, as {@link readMusterMetaCall} reads it. */
export type MusterMetaCall = {
  /** The meta tool, without the toolserver's prefix. */
  tool: MusterMetaTool;
  /** The name the agent called it by, e.g. `muster.call_tool`. */
  identifier: string;
  /** Its own arguments, out of the toolserver's `arguments` wrapper. */
  args?: Record<string, unknown>;
};

/** Which meta tool a call was, by the name the agent called it by. */
export type MusterMetaRef = Pick<MusterMetaCall, 'tool' | 'identifier'>;

/**
 * The meta tool a call's name names, with or without the toolserver's prefix
 * kagent puts before it (`<toolserver>.call_tool`).
 */
function metaToolOf(name: string | undefined): MusterMetaTool | undefined {
  if (!name) {
    return undefined;
  }
  const dot = name.lastIndexOf('.');
  const bare = dot > 0 ? name.slice(dot + 1) : name;
  return META_TOOLS.has(bare) ? (bare as MusterMetaTool) : undefined;
}

/**
 * Read a call of one of muster's meta tools, or `undefined` when the call is
 * none or its payload does not fit.
 *
 * Through a kagent toolserver the name carries the toolserver's prefix
 * (`muster.call_tool`) and the payload one more level, `{ arguments: {…} }`;
 * both are looked through. The wrapper is only taken off when it is the
 * payload's one key, so nothing beside it is dropped. A payload that is not an
 * object, or lacks the argument its tool needs (`name`, `uri`), does not fit.
 */
export function readMusterMetaCall(
  call: FunctionCall,
): MusterMetaCall | undefined {
  const tool = metaToolOf(call.name);
  if (!tool || !call.name) {
    return undefined;
  }
  let args: Record<string, unknown> | undefined;
  if (call.args !== undefined && call.args !== null) {
    args = asRecord(call.args);
    if (!args) {
      return undefined;
    }
    const keys = Object.keys(args);
    const inner = asRecord(args.arguments);
    if (keys.length === 1 && keys[0] === 'arguments' && inner) {
      args = inner;
    }
  }
  const required = REQUIRED_ARGUMENT[tool];
  if (required && !asNonEmptyString(args?.[required])) {
    return undefined;
  }
  return { tool, identifier: call.name, ...(args && { args }) };
}

/**
 * Look through muster's meta tools to what the agent did.
 *
 * Agents call most MCP tools via muster's `call_tool`, so without this every
 * row reads `call_tool` and the real tool is buried in the arguments, which
 * makes a run of calls impossible to scan (giantswarm/klaus-gateway#163 for
 * the Slack surface). A `call_tool` comes back as the tool it called, with
 * that tool's own arguments and `via: 'Muster'`; any other meta tool keeps
 * its name and comes back with its own arguments out of the toolserver's
 * wrapper. Either carries `muster`, the meta call as read.
 *
 * `call_tool` only unwraps when the payload is *nothing but* the wrapper: a
 * non-empty `name`, and no key other than `name` and `arguments`. Keying only
 * on `name` would mean that if muster renamed or nested the inner arguments,
 * the row would show the real tool name while `args` silently became
 * `undefined`. A call that does not fit is returned untouched, so it shows
 * the raw call rather than losing it.
 */
export function unwrapProxiedCall(call: FunctionCall): FunctionCall & {
  /** Set when the call reached its tool through a proxy. */
  via?: string;
  /** Set when the call is one of muster's meta tools. */
  muster?: MusterMetaRef;
} {
  const muster = readMusterMetaCall(call);
  if (!muster) {
    return call;
  }
  if (muster.tool !== MUSTER_PROXY_TOOL_NAME) {
    return {
      id: call.id,
      name: call.name,
      args: muster.args,
      muster: { tool: muster.tool, identifier: muster.identifier },
    };
  }
  const carriesOnlyWrapperKeys = Object.keys(muster.args ?? {}).every(
    key => key === 'name' || key === 'arguments',
  );
  if (!carriesOnlyWrapperKeys) {
    return call;
  }
  return {
    id: call.id,
    name: muster.args?.name as string,
    args: muster.args?.arguments,
    via: MUSTER_PROXY_LABEL,
    muster: { tool: muster.tool, identifier: muster.identifier },
  };
}

/**
 * The call a confirmation request proposes, as the person would approve it.
 *
 * kagent wraps it as `args.originalFunctionCall` on the `adk_request_confirmation`
 * call (`buildApprovalMessage` in kagent's UI reads the same field). It is looked
 * through muster's `call_tool` as an executed call is, so a reader names the tool
 * that would run and shows that tool's own arguments. `hint` is the runtime's
 * instruction to an API client (`args.toolConfirmation.hint`), when it gave one.
 */
export function readProposedCall(
  confirmationArgs: unknown,
):
  | (FunctionCall & { via?: string; muster?: MusterMetaRef; hint?: string })
  | undefined {
  const args = asRecord(confirmationArgs);
  const original = asRecord(args?.originalFunctionCall);
  if (!original) {
    return undefined;
  }
  const effective = unwrapProxiedCall({
    name: asNonEmptyString(original.name),
    args: original.args,
  });
  const hint = asNonEmptyString(asRecord(args?.toolConfirmation)?.hint);
  return {
    ...(effective.name !== undefined && { name: effective.name }),
    ...(effective.args !== undefined && { args: effective.args }),
    ...(effective.via !== undefined && { via: effective.via }),
    ...(effective.muster !== undefined && { muster: effective.muster }),
    ...(hint !== undefined && { hint }),
  };
}

export type FunctionCall = {
  /** Correlates a call with its response; absent on malformed payloads. */
  id?: string;
  name?: string;
  args?: unknown;
};

export type FunctionResponse = {
  id?: string;
  name?: string;
  response?: unknown;
};

export type TokenUsage = {
  total: number;
  prompt: number;
  completion: number;
  /**
   * The cost in USD the runtime itself reported (`costUsd`), absent when no
   * summed bag carried one. The claude Harness reports it per turn; ADK
   * reports none, so an absent figure is "not reported", never zero.
   */
  costUsd?: number;
};

/** Parse one part, or `undefined` when it is not an object at all. */
export function parsePart(part: unknown): A2aPartWire | undefined {
  const parsed = a2aPartWireSchema.safeParse(part);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The three things a history entry can turn out to be.
 *
 * `'other'` and `'unparseable'` are kept apart on purpose. A history entry whose
 * `kind` is `artifact-update` or a status update is a perfectly healthy part of a
 * session that we simply have no renderer for — counting it as data loss would
 * make the UI warn "N messages could not be read" about a sound session. Only a
 * schema failure is actual loss.
 */
export type ParsedHistoryEntry =
  | { kind: 'message'; message: A2aMessageWire }
  | { kind: 'other' }
  | { kind: 'unparseable' };

/** Classify one history entry. */
export function parseHistoryEntry(item: unknown): ParsedHistoryEntry {
  const parsed = a2aMessageWireSchema.safeParse(item);
  if (!parsed.success) {
    return { kind: 'unparseable' };
  }
  // `kind` distinguishes messages from other history entries. Absent `kind` is
  // treated as a message: older payloads omit it, and a history entry with parts
  // and a role is a message whatever it calls itself.
  if (parsed.data.kind && parsed.data.kind !== 'message') {
    return { kind: 'other' };
  }
  return { kind: 'message', message: parsed.data };
}

/**
 * Text carried by a part, or undefined when it has none.
 *
 * Does not check `kind`: a part with text is a text part regardless of what it
 * labels itself, which is one less thing a rename can break.
 */
export function readPartText(part: A2aPartWire): string | undefined {
  return part.text;
}

/**
 * Whether a text part is the model's *reasoning* rather than its answer.
 *
 * Set by kagent's ADK bridge before 1.1, as `{adk,kagent}_thought` on the part.
 * From 1.1 a thinking block arrives as a plain text part with no marker, so this
 * is only ever true in history stored by an older controller.
 */
export function isThoughtPart(part: A2aPartWire): boolean {
  return isKagentMetadataFlagSet(part.metadata, 'thought');
}

/** Whether a data part is a tool call request. */
export function isFunctionCallPart(part: A2aPartWire): boolean {
  return readKagentMetadataString(part.metadata, 'type') === 'function_call';
}

/** Whether a data part is a tool call result. */
export function isFunctionResponsePart(part: A2aPartWire): boolean {
  return (
    readKagentMetadataString(part.metadata, 'type') === 'function_response'
  );
}

// There is deliberately no `isLongRunningPart` helper. kagent marks a
// confirmation call with `{adk,kagent}_is_long_running: true` and its own UI
// checks it, but the timeline discriminates approvals on the tool *name* alone:
// a missing flag, or one arriving as the string `"true"`, would otherwise
// downgrade an approval into a raw tool call exposing ADK's internal wrapper.

/** Read `{id, name, args}` out of a `function_call` data part. */
export function readFunctionCall(part: A2aPartWire): FunctionCall {
  const data = asRecord(part.data);
  return {
    id: asNonEmptyString(data?.id),
    name: asNonEmptyString(data?.name),
    args: data?.args,
  };
}

/** Read `{id, name, response}` out of a `function_response` data part. */
export function readFunctionResponse(part: A2aPartWire): FunctionResponse {
  const data = asRecord(part.data);
  return {
    id: asNonEmptyString(data?.id),
    name: asNonEmptyString(data?.name),
    response: data?.response,
  };
}

/**
 * Whether a tool name refers to another agent rather than a plain tool.
 *
 * kagent encodes an agent reference as a python identifier (`ns/name` →
 * `ns__NS__name`), so the separator is the tell — the same check kagent's UI
 * makes (`isAgentToolName`).
 */
export function isAgentToolName(name: string | undefined): boolean {
  return typeof name === 'string' && name.includes(AGENT_NAMESPACE_SEPARATOR);
}

/** Whether a tool call is ADK plumbing we deliberately hide. */
export function isInternalToolName(name: string | undefined): boolean {
  return typeof name === 'string' && INTERNAL_TOOL_NAMES.has(name);
}

/**
 * Token usage from a metadata bag, under any of kagent's spellings.
 *
 * The field names are Gemini's (`promptTokenCount` / `candidatesTokenCount`),
 * which is what ADK passes through. A partial bag yields zeros for the missing
 * counts rather than being discarded — a breakdown with no total, or a total with
 * no breakdown, is still worth showing.
 *
 * **`totalTokenCount` is derived when kagent doesn't report one.** Confirmed on a
 * real session on an internal installation (pre-1.1), whose every message carried
 * a usage bag of exactly `{promptTokenCount, candidatesTokenCount}` — no
 * `totalTokenCount` at all. Summing the reported totals therefore gave "Total 0"
 * next to 1.4M input, which reads as broken. kagent's own UI has the same hole
 * (`total: usage.totalTokenCount ?? 0`).
 *
 * The reported total still wins when present: it can legitimately exceed
 * prompt + completion, because a model that bills thinking tokens separately
 * counts them in the total but in neither part.
 */
export function readTokenUsage(metadata: unknown): TokenUsage | undefined {
  return readUsageReport(metadata)?.usage;
}

/** What a usage bag says about the model's context, for the context indicator. */
export type ContextReading = {
  /**
   * The tokens the bag counts: its reported total, else prompt + completion.
   * The completion is in it because it is in the context from then on — the
   * next call re-sends it — and because a call's prompt and output together
   * must fit the model's window.
   */
  tokens: number;
  /**
   * Whether `tokens` is one model call's. ADK writes one bag per model call
   * (one per LLM response event), with no call count: per call. The claude
   * Harness writes one bag per turn — the Claude Agent SDK's cumulative
   * result, marked by `numTurns` and `costUsd` — which is one call's only when
   * `numTurns` is exactly 1. A Harness bag whose count is missing or malformed
   * is not trusted as one call: a sum over calls must not pass for a context.
   */
  perCall: boolean;
};

/** A usage bag read once: its totals, and what it says about the context. */
export type UsageReport = {
  usage: TokenUsage;
  context: ContextReading;
};

/**
 * A message's usage bag, parsed once for both the session totals
 * ({@link readTokenUsage}) and the context indicator ({@link ContextReading}).
 */
export function readUsageReport(metadata: unknown): UsageReport | undefined {
  const bag = readKagentMetadata(metadata, 'usage_metadata', carriesTokenUsage);
  const usage = tokenUsageOf(bag);
  if (!bag || !usage) {
    return undefined;
  }
  const isTurnTotal = 'numTurns' in bag || 'costUsd' in bag;
  return {
    usage,
    context: {
      tokens: usage.total,
      perCall: !isTurnTotal || bag.numTurns === 1,
    },
  };
}

/**
 * A delegated agent's own usage, which rides inside the tool *response* rather
 * than in message metadata.
 *
 * A subagent runs in its own session, so its messages are not in this session's
 * tasks — the parent only ever sees the response. Counting this is therefore not
 * double counting; it is the only place the child's cost appears here.
 */
export function readNestedTokenUsage(
  response: unknown,
): TokenUsage | undefined {
  return tokenUsageOf(readKagentSubagentUsage(response, carriesTokenUsage));
}

/**
 * Whether a usage bag counts any tokens. A spelling that counts none, `{}`
 * included, does not hide an older spelling that does.
 */
function carriesTokenUsage(value: unknown): value is Record<string, unknown> {
  return tokenUsageOf(value) !== undefined;
}

function tokenUsageOf(value: unknown): TokenUsage | undefined {
  const usage = asRecord(value);
  if (!usage) {
    return undefined;
  }
  const reportedTotal = asNumber(usage.totalTokenCount);
  const prompt = asNumber(usage.promptTokenCount);
  const completion = asNumber(usage.candidatesTokenCount);
  if (reportedTotal === 0 && prompt === 0 && completion === 0) {
    return undefined;
  }
  const costUsd = asFiniteNonNegative(usage.costUsd);
  return {
    total: reportedTotal > 0 ? reportedTotal : prompt + completion,
    prompt,
    completion,
    ...(costUsd !== undefined && { costUsd }),
  };
}

export function addTokenUsage(
  left: TokenUsage,
  right: TokenUsage | undefined,
): TokenUsage {
  if (!right) {
    return left;
  }
  const costUsd =
    left.costUsd === undefined && right.costUsd === undefined
      ? undefined
      : (left.costUsd ?? 0) + (right.costUsd ?? 0);
  return {
    total: left.total + right.total,
    prompt: left.prompt + right.prompt,
    completion: left.completion + right.completion,
    ...(costUsd !== undefined && { costUsd }),
  };
}

function asFiniteNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * A message's plain text: its non-reasoning text parts, in order, as one string.
 *
 * For messages that are not conversation — a `status.message` saying why a turn
 * failed — where the timeline's run-splitting is beside the point and a single
 * string is what gets shown. Undefined when nothing renderable is there, so a
 * caller can tell "no reason given" from an empty one.
 */
export function readMessageText(message: A2aMessageWire): string | undefined {
  const parts = Array.isArray(message.parts) ? message.parts : [];
  const chunks: string[] = [];
  for (const rawPart of parts) {
    const part = parsePart(rawPart);
    if (!part || isThoughtPart(part)) {
      continue;
    }
    const text = readPartText(part);
    if (text !== undefined) {
      chunks.push(text);
    }
  }
  const text = chunks.join('\n').trim();
  return text ? text : undefined;
}
