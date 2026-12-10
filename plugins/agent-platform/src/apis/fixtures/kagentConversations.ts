import {
  CONFIRMATION_TOOL_NAME,
  HITL_EXTENSION_URI,
  RUNTIME_LOST_REASON,
} from '@giantswarm/backstage-plugin-agent-platform-common';
import { FIXTURE_INSTALLATION } from '@giantswarm/backstage-plugin-gs-common';
import {
  attachmentPngV2,
  sessionRuntimeLost,
  streamKagent4a91c273,
  taskCanceledKagent4a91c273,
  tasksFailed,
  tasksHitlApprovalKagent4a91c273,
  tasksKagent4a91c273,
  tasksRuntimeLost,
} from '@giantswarm/backstage-plugin-agent-platform-common/testFixtures';
import {
  hashOf,
  MINUTE,
  type FixtureConnector,
  type FixtureSession,
  type SessionTurn,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

import { FIXTURE_USER } from './fixtureIdentity';

/**
 * kagent's conversations in fixture mode, made of the recorded kagent API v2
 * answers in agent-platform-common (`testFixtures`): a task or a stream frame
 * as the controller sends it, the proto3 JSON of A2A v1. A recording is
 * recast onto a fixture session (its ids, its agent, its times); the states no
 * v1 recording has are derived from one, with the words of the older
 * recordings of that state.
 */

/** An A2A v1 object as proto3 JSON: a task, a message, a stream frame. */
export type V1Object = Record<string, unknown>;

export type Agent = { namespace: string; name: string };

/** What a recording is recast onto. */
type Target = {
  sessionId: string;
  taskId: string;
  agent: Agent;
  /** The session's installation, whose muster the link turns point at. */
  installation?: string;
  /** When the recording's last moment falls, in ms. */
  endsAt: number;
};

/** The keys whose values are RFC 3339 times, moved with the recording. */
const TIME_KEYS = new Set([
  'timestamp',
  'kagent.dev/timeline-position',
  'kagent.dev/task-created-at',
]);

/** The ids of messages and artifacts, unique per task once recast. */
const PART_ID_KEYS = new Set(['messageId', 'artifactId']);

function walk(
  value: unknown,
  visit: (key: string, value: unknown) => unknown,
): unknown {
  if (Array.isArray(value)) {
    return value.map(item => walk(item, visit));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        walk(visit(key, item), visit),
      ]),
    );
  }
  return value;
}

function latestTime(value: unknown): number {
  let latest = Number.NEGATIVE_INFINITY;
  walk(value, (key, item) => {
    if (TIME_KEYS.has(key) && typeof item === 'string') {
      latest = Math.max(latest, Date.parse(item));
    }
    return item;
  });
  return latest;
}

/** The ADK app name kagent gives an agent's runtime. */
function appNameOf(agent: Agent): string {
  return `${agent.namespace}__NS__${agent.name.replace(/-/g, '_')}`;
}

/**
 * Whether an agent's runtime reports a cost, as the claude harness does and
 * ADK does not: about one agent in three, by its name, so the Usage tables
 * show the Reported cost column and the agents that don't report one.
 */
export function reportsCost(agent: Agent): boolean {
  return hashOf(`${agent.namespace}/${agent.name}`) % 3 === 0;
}

/**
 * A usage bag with the cost the runtime reports, from its tokens at a
 * claude-like $3 and $15 per million. `numTurns: 1` keeps it one call's, as
 * the context indicator reads it.
 */
function withReportedCost(bag: unknown): unknown {
  const usage = bag as {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
  const costUsd =
    ((usage.promptTokenCount ?? 0) * 3 +
      (usage.candidatesTokenCount ?? 0) * 15) /
    1_000_000;
  return { ...(bag as V1Object), costUsd, numTurns: 1 };
}

/**
 * A recording recast onto `target`: the session as its context, the task's
 * own id, the agent and the person as its runtime names them, every time
 * moved so the recording's last one is `endsAt`, and a reported cost in its
 * usage where the agent's runtime reports one ({@link reportsCost}). Message and artifact ids
 * take the task's id as a prefix, so two tasks recast from one recording keep
 * them apart.
 */
export function recast<T>(recording: T, target: Target): T {
  const shift = target.endsAt - latestTime(recording);
  const prefix = target.taskId.slice(0, 8);
  // `walk` builds every object and array afresh, so the recording stays as
  // it was.
  const reports = reportsCost(target.agent);
  return walk(recording, (key, value) => {
    if (key === 'adk_usage_metadata' && reports) {
      return withReportedCost(value);
    }
    if (typeof value !== 'string') {
      return value;
    }
    if (TIME_KEYS.has(key)) {
      return new Date(Date.parse(value) + shift).toISOString();
    }
    if (PART_ID_KEYS.has(key)) {
      return `${prefix}-${value}`;
    }
    switch (key) {
      case 'contextId':
      case 'adk_session_id':
        return target.sessionId;
      case 'taskId':
        return target.taskId;
      case 'adk_app_name':
        return appNameOf(target.agent);
      case 'adk_author':
        return target.agent.name.replace(/-/g, '_');
      case 'adk_user_id':
        return FIXTURE_USER.email;
      default:
        return value;
    }
  }) as T;
}

const firstTask = (list: unknown): V1Object =>
  (list as { tasks: V1Object[] }).tasks[0];

/** The recorded PNG attachment as an A2A v1 file part (`raw`, base64). */
export function attachmentPart(): V1Object {
  const { file } = attachmentPngV2.part as {
    file: { name: string; mimeType: string; bytes: string };
  };
  return { raw: file.bytes, mediaType: file.mimeType, filename: file.name };
}

/** The text of a legacy recording's failed status message. */
function failureTextOf(recording: unknown, index: number): string {
  const task = (recording as { data: V1Object[] }).data[index];
  const message = (task.status as { message: { parts: { text: string }[] } })
    .message;
  return message.parts[0].text;
}

/** A status message of the agent, as A2A v1. */
function agentMessage(
  target: Pick<Target, 'sessionId' | 'taskId'>,
  messageId: string,
  parts: V1Object[],
  extra: V1Object = {},
): V1Object {
  return {
    messageId,
    contextId: target.sessionId,
    taskId: target.taskId,
    role: 'ROLE_AGENT',
    parts,
    ...extra,
  };
}

/**
 * A task id of a seeded session's conversation: UUID-shaped, the same for the
 * same session and position.
 */
export function seededTaskId(sessionId: string, position: number): string {
  const digits = [0, 1, 2, 3]
    .map(n =>
      hashOf(`${sessionId}/${position}/${n}`).toString(16).padStart(8, '0'),
    )
    .join('');
  return `${digits.slice(0, 8)}-${digits.slice(8, 12)}-${digits.slice(12, 16)}-${digits.slice(16, 20)}-${digits.slice(20)}`;
}

/** A finished turn: tool calls approved by the person, an answer, and the recorded PNG on the prompt. */
function completedTask(target: Target): V1Object {
  const task = recast(firstTask(tasksKagent4a91c273), target);
  const history = task.history as V1Object[];
  const prompt = history[0];
  prompt.parts = [...(prompt.parts as V1Object[]), attachmentPart()];
  return { ...task, id: target.taskId };
}

/**
 * A turn the agent is working on: the recorded canceled turn before it was
 * canceled, with the first of {@link WORKING_TOOL_CALLS} answered. Its status
 * moves with the clock, and the rest of its calls land one by one
 * ({@link workingToolFrames}, `KagentFixtureState`).
 */
function workingTask(target: Target): V1Object {
  const task = recast(taskCanceledKagent4a91c273 as V1Object, target);
  const status = task.status as V1Object;
  return {
    ...task,
    id: target.taskId,
    status: { ...status, state: 'TASK_STATE_WORKING' },
    artifacts: [
      workingToolCall(target, 0, target.endsAt),
      workingToolCall(target, 0, target.endsAt, true),
    ],
  };
}

/**
 * What the running turn lists, one call after the other: the resource type it
 * asks for, the kind of list that comes back and the names in it.
 */
const WORKING_TOOL_CALLS: Array<{
  resourceType: string;
  kind: string;
  names: string[];
}> = [
  {
    resourceType: 'namespace',
    kind: 'Namespace',
    names: ['bramble', 'default', 'kube-system'],
  },
  {
    resourceType: 'deployment',
    kind: 'Deployment',
    names: ['bramble-api', 'bramble-worker'],
  },
  {
    resourceType: 'pod',
    kind: 'Pod',
    names: ['bramble-api-7d9f6c5b4-x2kqp', 'bramble-worker-5c8b7d9f4-m7tzl'],
  },
  { resourceType: 'service', kind: 'Service', names: ['bramble-api'] },
  { resourceType: 'ingress', kind: 'Ingress', names: ['bramble-api'] },
  {
    resourceType: 'configmap',
    kind: 'ConfigMap',
    names: ['bramble-config', 'kube-root-ca.crt'],
  },
  {
    resourceType: 'event',
    kind: 'Event',
    names: ['bramble-worker-5c8b7d9f4-m7tzl.17f3a2b4c5d6e7f8'],
  },
  { resourceType: 'node', kind: 'Node', names: ['worker-1', 'worker-2'] },
];

/** The result of a {@link WORKING_TOOL_CALLS} call, as muster wraps it. */
function workingToolOutput(index: number): string {
  const { kind, names } = WORKING_TOOL_CALLS[index];
  const list = {
    kind: `${kind}List`,
    items: names.map(name => ({ name, kind, apiVersion: 'v1' })),
    totalItems: names.length,
  };
  return JSON.stringify({
    isError: false,
    content: [{ text: JSON.stringify(list, null, 2), type: 'text' }],
  });
}

/** The recorded call through muster, and its result, as artifacts. */
function recordedToolCall(): { call: V1Object; result: V1Object } {
  const artifacts = firstTask(tasksKagent4a91c273).artifacts as V1Object[];
  const isCallTool = (artifact: V1Object, type: string) =>
    ((artifact.parts as V1Object[]) ?? []).some(
      part =>
        (part.data as { name?: string } | undefined)?.name === 'call_tool' &&
        (part.metadata as { adk_type?: string } | undefined)?.adk_type ===
          type &&
        !(part.data as { response?: { error?: string } }).response?.error,
    );
  return {
    call: artifacts.find(artifact => isCallTool(artifact, 'function_call'))!,
    result: artifacts.find(artifact =>
      isCallTool(artifact, 'function_response'),
    )!,
  };
}

/** Call `index` of {@link WORKING_TOOL_CALLS}, or its result, at `at`. */
function workingToolCall(
  target: Target,
  index: number,
  at: number,
  result = false,
): V1Object {
  const recorded = recordedToolCall();
  const artifact = recast(result ? recorded.result : recorded.call, target);
  const [part] = artifact.parts as V1Object[];
  const data = part.data as V1Object;
  const id = `${target.taskId.slice(0, 8)}-call-${index}`;
  return {
    ...artifact,
    artifactId: `${id}${result ? '-result' : ''}`,
    parts: [
      {
        ...part,
        data: result
          ? { ...data, id, response: { output: workingToolOutput(index) } }
          : {
              ...data,
              id,
              args: {
                name: 'x_mcp-kubernetes_list',
                arguments: {
                  resourceType: WORKING_TOOL_CALLS[index].resourceType,
                },
              },
            },
      },
    ],
    metadata: {
      ...(artifact.metadata as V1Object),
      'kagent.dev/timeline-position': new Date(at).toISOString(),
    },
  };
}

/** How far apart the running turn's calls and results land. */
export const WORKING_STEP_MS = 2000;

/**
 * The rest of the seeded running turn, from `startsAt`, one frame per
 * {@link WORKING_STEP_MS}: each next call, then its result. The last call
 * stays out, so the turn keeps working.
 */
export function workingToolFrames(options: {
  sessionId: string;
  taskId: string;
  agent: Agent;
  startsAt: number;
}): V1Object[] {
  const target: Target = { ...options, endsAt: options.startsAt };
  const frames: V1Object[] = [];
  const frame = (index: number, result: boolean) => {
    const at = options.startsAt + frames.length * WORKING_STEP_MS;
    frames.push({
      artifactUpdate: {
        taskId: options.taskId,
        contextId: options.sessionId,
        artifact: workingToolCall(target, index, at, result),
      },
    });
  };
  for (let index = 1; index < WORKING_TOOL_CALLS.length; index += 1) {
    frame(index, false);
    if (index < WORKING_TOOL_CALLS.length - 1) {
      frame(index, true);
    }
  }
  return frames;
}

/** A turn waiting on the person's approval of a tool call. */
function approvalTask(target: Target): V1Object {
  return {
    ...recast(firstTask(tasksHitlApprovalKagent4a91c273), target),
    id: target.taskId,
  };
}

/**
 * The recorded result of the tool call an approval lets run, as the artifact
 * that carries it, recast onto the turn; undefined for a tool the recording
 * has no result of. kagent keeps the call's earlier "requires confirmation"
 * response and adds this one.
 */
export function approvedToolResult(
  tools: readonly { name?: string }[],
  target: Omit<Target, 'endsAt'>,
): V1Object | undefined {
  const recorded = firstTask(tasksKagent4a91c273).artifacts as V1Object[];
  const result = recorded.find(artifact =>
    ((artifact.parts as V1Object[]) ?? []).some(part => {
      const data = part.data as
        { name?: string; response?: V1Object } | undefined;
      return (
        data?.response?.output !== undefined &&
        tools.some(tool => tool.name === data.name)
      );
    }),
  );
  return result
    ? recast(result, { ...target, endsAt: latestTime(result) })
    : undefined;
}

/** The questions of the ask-user turn: one with choices, one free text. */
export const FIXTURE_QUESTIONS = [
  {
    question: 'Which namespace should I look at first?',
    choices: ['kube-system', 'flux-system', 'agent-platform'],
    multiple: false,
  },
  { question: 'Is there anything I should leave alone?' },
];

/**
 * A turn waiting on the person's answers to the agent's questions: the
 * approval recording with an `ask_user` call in place of the tool call it
 * asks about, and the HITL request kagent sends for one.
 */
function askUserTask(target: Target): V1Object {
  const task = approvalTask(target);
  const [prompt] = task.history as V1Object[];
  prompt.parts = [
    {
      text: 'Some pods on the management cluster keep restarting. Find out why, and ask me where to start.',
    },
  ];
  const [call] = task.artifacts as V1Object[];
  const askId = `${target.taskId.slice(0, 8)}-ask-user`;
  const hint = FIXTURE_QUESTIONS[0].question;
  const status = task.status as V1Object & { message: V1Object };
  return {
    ...task,
    artifacts: [
      {
        ...call,
        parts: [
          {
            data: {
              id: askId,
              name: 'ask_user',
              args: { questions: FIXTURE_QUESTIONS },
            },
            metadata: { adk_is_long_running: true, adk_type: 'function_call' },
          },
        ],
      },
    ],
    status: {
      ...status,
      message: {
        ...status.message,
        parts: [{ text: hint }],
        metadata: {
          ...(status.message.metadata as V1Object),
          [HITL_EXTENSION_URI]: {
            type: 'ask_user_request',
            id: askId,
            questions: FIXTURE_QUESTIONS,
          },
        },
      },
    },
  };
}

/**
 * The fixture muster of an installation, as `musterFixtureData` lists it: the
 * link turns point at its pages, so the chat takes them for muster's own.
 */
export function fixtureMusterOrigin(installation = 'gazelle'): string {
  return `https://muster.${installation}.example.com`;
}

/**
 * A turn waiting on a link from muster (a URL elicitation): the approval
 * recording's prompt, no tool call of its own, and the HITL request kagent
 * sends for the link, with muster's message as the status text.
 */
function linkTask(
  target: Target,
  prompt: string,
  request: {
    kind: string;
    server: string;
    message: string;
    url: string;
  },
): V1Object {
  const task = approvalTask(target);
  const [first] = task.history as V1Object[];
  first.parts = [{ text: prompt }];
  const id = `${target.taskId.slice(0, 8)}-${request.kind}`;
  const status = task.status as V1Object & { message: V1Object };
  return {
    ...task,
    artifacts: [],
    status: {
      ...status,
      message: {
        ...status.message,
        // As a live installation words it: the agent's sentence, then the
        // whole link, one unbroken word that must never widen the page.
        parts: [
          {
            text: `${target.agent.name} asks you to open a link to continue.\n\n${request.url}`,
          },
        ],
        metadata: {
          ...(status.message.metadata as V1Object),
          [HITL_EXTENSION_URI]: {
            type: 'url_elicitation_request',
            id,
            server: request.server,
            message: request.message,
            url: request.url,
            elicitation_id: id,
          },
        },
      },
    },
  };
}

/**
 * A turn waiting on muster's approval page for a tool call: the chat shows
 * the request inline, with Approve and Decline (the fixture muster answers
 * `getApproval` for any approval link). On the first fixture installation
 * the session's own agent asks; on the others the link is another agent's
 * request (a sub-agent's, or one a server passed on), so the card's note on
 * another agent can be seen too.
 */
function approvalLinkTask(target: Target): V1Object {
  const id = `FIXTURE${target.sessionId
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 19)
    .toUpperCase()}`;
  const page = `${fixtureMusterOrigin(target.installation)}/approvals/${id}`;
  if (target.installation !== FIXTURE_INSTALLATION) {
    // No `fixtureAgent`: the fixture muster names an agent of its own.
    return linkTask(
      target,
      'Hand the merge to the release helper once the checks are green.',
      {
        kind: 'approval',
        server: 'github',
        message: 'Merge pull request in GitHub needs your approval.',
        url: page,
      },
    );
  }
  return linkTask(target, 'Merge the pull request once its checks are green.', {
    kind: 'approval',
    server: 'github',
    message: 'Merge pull request in GitHub needs your approval.',
    // `fixtureAgent` tells the fixture muster which agent asks: the session's
    // own, as muster names it from the session's binding (a real link has no
    // such parameter).
    url: `${page}?fixtureAgent=${encodeURIComponent(
      `${target.agent.namespace}/${target.agent.name}`,
    )}`,
  });
}

/**
 * A turn waiting on a connector sign-in: muster's sign-in start, which the
 * chat opens in a new tab and which returns to the session.
 */
function signInLinkTask(target: Target): V1Object {
  return linkTask(target, 'Which Miro boards did I change this week?', {
    kind: 'sign-in',
    server: 'miro',
    message: 'Sign in to Miro so the agent can read your boards.',
    url: `${fixtureMusterOrigin(target.installation)}/oauth/proxy/start?server=miro`,
  });
}

/**
 * The prompt of a turn as the recorded stream's first frame carries it: the
 * person's message, nothing of the agent's yet.
 */
function promptTask(target: Target): V1Object {
  const [first] = streamKagent4a91c273 as { task: V1Object }[];
  return { ...recast(first.task, target), id: target.taskId };
}

/**
 * A turn the model provider refused: no reply, the provider's words on the
 * failed status (the legacy recording's, verbatim).
 */
function failedTask(target: Target): V1Object {
  const task = promptTask(target);
  return {
    ...task,
    status: {
      state: 'TASK_STATE_FAILED',
      timestamp: new Date(target.endsAt).toISOString(),
      message: agentMessage(target, `${target.taskId.slice(0, 8)}-failure`, [
        { text: failureTextOf(tasksFailed, 0) },
      ]),
    },
  };
}

/**
 * A turn kagent marked completed although the model returned nothing: the
 * person's message and nothing else, no reply, artifact, status message or
 * usage, as the Go runtime ends a turn whose model response had no content.
 */
function unansweredTask(target: Target): V1Object {
  const task = promptTask(target);
  return {
    ...task,
    status: {
      state: 'TASK_STATE_COMPLETED',
      timestamp: new Date(target.endsAt).toISOString(),
    },
    artifacts: [],
  };
}

/** The recorded canceled turn: stopped by the person while it wrote. */
function canceledTask(target: Target): V1Object {
  return {
    ...recast(taskCanceledKagent4a91c273 as V1Object, target),
    id: target.taskId,
  };
}

/**
 * What a turn fails with once kagent lost the session's runtime: the runtime
 * did not answer within kagent's time (the legacy recording's words, for this
 * session's runtime).
 */
export function runtimeLostText(sessionId: string): string {
  return failureTextOf(tasksRuntimeLost, 1).replace(
    /"ai-[^"]+"/,
    `"ai-${sessionId}"`,
  );
}

/** A turn sent after kagent lost the session's runtime. */
function runtimeLostTask(target: Target): V1Object {
  const task = promptTask(target);
  return {
    ...task,
    status: {
      state: 'TASK_STATE_FAILED',
      timestamp: new Date(target.endsAt).toISOString(),
      message: agentMessage(target, `${target.taskId.slice(0, 8)}-failure`, [
        { text: runtimeLostText(target.sessionId) },
      ]),
    },
  };
}

/**
 * The failure kagent reports on a session whose runtime it lost: the
 * recorded reason, and its message naming a snapshot and node of this
 * session's.
 */
export function runtimeLostFailure(sessionId: string): {
  reason: string;
  message: string;
} {
  const recorded = (sessionRuntimeLost as { session: { failure: V1Object } })
    .session.failure as { reason: string; message: string };
  return {
    reason: recorded.reason ?? RUNTIME_LOST_REASON,
    message: recorded.message.replace(
      /snapshot \S+ on node \S+/,
      `snapshot ${seededTaskId(sessionId, -1)} on node worker-${
        hashOf(sessionId) % 9
      }.example.internal`,
    ),
  };
}

/** The turns before the newest one, and the newest one, of each kind. */
const TURNS: Record<
  Exclude<SessionTurn, 'none'>,
  Array<(target: Target) => V1Object>
> = {
  completed: [completedTask],
  working: [completedTask, workingTask],
  approval: [approvalTask],
  askUser: [askUserTask],
  approvalLink: [completedTask, approvalLinkTask],
  signInLink: [signInLinkTask],
  failed: [failedTask],
  canceled: [completedTask, canceledTask],
  runtimeLost: [completedTask, runtimeLostTask],
  unanswered: [completedTask, unansweredTask],
};

/**
 * The user message of a session whose message is `long`: a question and a
 * pasted log, more lines than the timeline shows before Show more.
 */
export const LONG_USER_MESSAGE = [
  'The nightly rollout of the bramble service failed again. Here is the log of the last run; what goes wrong, and what should I change?',
  '',
  ...Array.from({ length: 18 }, (_, i) => {
    const minute = String(i * 3).padStart(2, '0');
    return i % 6 === 5
      ? `02:${minute}:14 ERROR bramble-worker-${i}: readiness probe failed: connection refused on :8080`
      : `02:${minute}:07 INFO bramble-worker-${i}: pulled image, starting container (attempt ${(i % 3) + 1})`;
  }),
  '',
  'It worked last week, and nothing changed in the chart since.',
].join('\n');

/** The agent's answer to {@link LONG_USER_MESSAGE}. */
export const LONG_USER_MESSAGE_REPLY =
  'The containers start, and then the readiness probe finds nothing listening on port 8080: every sixth worker gives up with "connection refused". The image changed while the chart did not, so check which port the new image listens on and set the probe to it, or give the service more time before the first probe.';

/**
 * The user message of a session whose message is `codeBlock`: asking for an
 * agent, which the answer drafts.
 */
export const CODE_BLOCK_USER_MESSAGE =
  'Create an agent that reviews the release notes of the bramble service before each release.';

/**
 * The agent's answer to {@link CODE_BLOCK_USER_MESSAGE}: the system prompt
 * it is about to create the agent with, as a fenced block of long lines, one
 * of them a URL with no space to break at.
 */
export const CODE_BLOCK_REPLY = [
  'Here is the system prompt I would give the new agent. Tell me what to change, or say "create it" and I will.',
  '',
  '```text',
  'You are the release notes reviewer of the bramble service. Before each release you read the draft release notes and the pull requests merged since the previous release, and you report what is missing, wrong or unclear.',
  '',
  'For each finding:',
  '  - Quote the line of the release notes it is about, or say that a pull request is not mentioned at all, with its number and title.',
  '  - Say in one sentence why it matters to someone who runs the service, and propose the corrected line.',
  '',
  'Read the conventions at https://docs.example.com/bramble/release-notes/conventions/writing-for-operators-who-upgrade-between-minor-versions before the first review.',
  'Never edit the release notes yourself; the release manager decides.',
  '```',
  '',
  'It will use the GitHub connector to read the pull requests.',
].join('\n');

/**
 * The user message of a session whose message is `musterTools`: a question
 * the agent answers by finding, describing and calling tools through muster.
 */
export const MUSTER_TOOLS_USER_MESSAGE =
  'Which records does the team keep, and what do the connectors document about their limits?';

/** The agent's answer to {@link MUSTER_TOOLS_USER_MESSAGE}. */
export const MUSTER_TOOLS_REPLY =
  'There are three records, the newest from this morning. The connector documents its limits in its config resource: 100 records per page and 10 requests a second. One call failed because I left out the tool name; the others answered.';

/**
 * The toolserver of an organization's connector, which the seeded
 * `musterTools` session calls a tool of that shares a name with one of
 * muster's, and which is not muster's.
 */
export const FIXTURE_OTHER_TOOLSERVER = 'wiki';

/**
 * One call of the seeded `musterTools` session and what it answered. Through
 * the agent's carrier, the toolserver kagent names muster by for this agent,
 * unless `toolserver` says otherwise, or the harness's own built-in, without
 * a toolserver, when `builtin` is set. `approved`: the person approved it
 * first, so an approval row and their decision come before it.
 */
type MusterToolsCall = {
  tool: string;
  toolserver?: string;
  builtin?: boolean;
  approved?: boolean;
  args: V1Object;
  output: string;
};

/**
 * The calls of the seeded `musterTools` session, one of each of muster's
 * meta tools, with the toolserver's prefix (the agent's carrier) and its
 * `arguments` wrapper as kagent writes them, between the harness's built-ins
 * a skill load first and a file read and write last; one `list_resources` of
 * another toolserver and one `call_tool` without the tool's name, which the
 * timeline shows as they came. `connector` is the installation's first serving
 * connector, `other` another, whose tool is described; their tools are named
 * as muster's fixture names them (`x_<name>_<verb>_<noun>`).
 */
export function musterToolsCalls(
  connector: Pick<FixtureConnector, 'name' | 'displayName'>,
  other: Pick<FixtureConnector, 'name'> = connector,
): MusterToolsCall[] {
  const list = `x_${connector.name}_list_records`;
  const described = `x_${other.name}_get_records`;
  const prompt = `x_${connector.name}_summarize`;
  const readme = `${connector.name}://docs/readme`;
  const limits = `${connector.name}://config/limits`;
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const content = (text: string) =>
    JSON.stringify({ isError: false, content: [{ type: 'text', text }] });
  return [
    {
      tool: 'load_skill',
      builtin: true,
      args: { name: 'records-lookup' },
      output: '# Records lookup\n\nFind the tool through muster, then call it.',
    },
    {
      tool: 'list_core_tools',
      args: { arguments: {} },
      output: json({ tools: ['core_mcpserver_list', 'core_auth_login'] }),
    },
    {
      tool: 'filter_tools',
      args: { arguments: { pattern: `x_${connector.name}_*` } },
      output: json({ filtered_count: 1, tools: [{ name: list }] }),
    },
    {
      tool: 'filter_tools',
      args: { arguments: { query: 'records the team keeps' } },
      output: json({ filtered_count: 1, tools: [{ name: list }] }),
    },
    {
      tool: 'describe_tool',
      args: { arguments: { name: described } },
      output: json({
        name: described,
        description: 'Get the records.',
        inputSchema: {
          type: 'object',
          properties: { name: { type: 'string' } },
        },
      }),
    },
    {
      tool: 'call_tool',
      args: { arguments: { name: list, arguments: { limit: 20 } } },
      output: content(
        json({ items: ['standup-notes', 'release-plan', 'on-call-rota'] }),
      ),
    },
    {
      tool: 'list_tools',
      args: { arguments: {} },
      output: json({ total: 1, tools: [{ name: list }] }),
    },
    {
      tool: 'filter_resources',
      args: { arguments: { pattern: '*limits*', server: connector.name } },
      output: json({ resources: [{ uri: limits }] }),
    },
    {
      tool: 'list_resources',
      args: { arguments: {} },
      output: json({ resources: [{ uri: readme }, { uri: limits }] }),
    },
    {
      tool: 'describe_resource',
      args: { arguments: { uri: limits } },
      output: json({ uri: limits, mimeType: 'text/markdown' }),
    },
    {
      tool: 'get_resource',
      args: { arguments: { uri: limits } },
      output: `# Limits of ${connector.displayName}\n\n100 records per page, 10 requests a second.`,
    },
    {
      tool: 'filter_prompts',
      args: { arguments: { pattern: '*summarize*' } },
      output: json({ prompts: [{ name: prompt }] }),
    },
    {
      tool: 'list_prompts',
      args: { arguments: {} },
      output: json({ prompts: [{ name: prompt }] }),
    },
    {
      tool: 'describe_prompt',
      args: { arguments: { name: prompt } },
      output: json({ name: prompt, arguments: [] }),
    },
    {
      tool: 'get_prompt',
      args: { arguments: { name: prompt } },
      output: json({
        messages: [{ role: 'user', content: 'Summarize today.' }],
      }),
    },
    {
      tool: 'read_file',
      builtin: true,
      args: { file_path: 'notes/records.md' },
      output: '# Records\n\nNone listed yet.',
    },
    {
      tool: 'write_file',
      builtin: true,
      approved: true,
      args: {
        file_path: 'notes/records.md',
        content:
          '---\ntitle: Records\n---\n\n- standup-notes\n- release-plan\n- on-call-rota\n',
      },
      output: 'Wrote 3 lines to notes/records.md',
    },
    {
      // Another server's tool of the same name as muster's: its own row.
      tool: 'list_resources',
      toolserver: FIXTURE_OTHER_TOOLSERVER,
      args: { arguments: {} },
      output: json({ resources: [] }),
    },
    {
      // Not the shape muster's call_tool takes: no tool name.
      tool: 'call_tool',
      args: { arguments: { arguments: { limit: 5 } } },
      output: content('tool name is required'),
    },
  ];
}

/**
 * The installation's connectors of muster's own namespace that serve this
 * session, for the `musterTools` session's calls; made-up ones when it has
 * none, so the calls still read (without a connector to name).
 */
function servingConnectors(
  connectors: readonly FixtureConnector[],
  installation: string,
): [FixtureConnector, FixtureConnector] | [] {
  const serving = connectors.filter(
    connector =>
      connector.installation === installation &&
      !connector.namespace &&
      (connector.state === 'Connected' || connector.state === 'Running'),
  );
  return serving.length > 0 ? [serving[0], serving[1] ?? serving[0]] : [];
}

/** How far apart the `musterTools` session's calls are. */
const MUSTER_TOOLS_STEP_MS = 300;

/**
 * The artifacts of {@link musterToolsCalls}: each call and its result, from
 * the recorded call through muster, a step apart between the prompt and the
 * answer.
 */
function musterToolsArtifacts(
  target: Pick<Target, 'sessionId' | 'taskId' | 'agent' | 'endsAt'>,
  connectors: readonly FixtureConnector[],
  installation: string,
): V1Object[] {
  const [connector, other] = servingConnectors(connectors, installation);
  const calls = musterToolsCalls(
    connector ?? { name: 'records', displayName: 'Records' },
    other,
  );
  const recorded = recordedToolCall();
  return calls.flatMap((call, index) => {
    const id = `${target.taskId.slice(0, 8)}-muster-${index}`;
    // Between the recorded prompt, 7s before the turn ends, and its answer.
    const at = target.endsAt - 6000 + index * MUSTER_TOOLS_STEP_MS;
    const name = call.builtin
      ? call.tool
      : `${call.toolserver ?? target.agent.name}.${call.tool}`;
    const position = (ms: number) => ({
      'kagent.dev/timeline-position': new Date(ms).toISOString(),
    });
    const confirmation: V1Object[] = [];
    if (call.approved) {
      const artifact = recast(recorded.call, { ...target, endsAt: at });
      const [part] = artifact.parts as V1Object[];
      confirmation.push({
        ...artifact,
        artifactId: `${id}-confirmation`,
        parts: [
          {
            ...part,
            data: {
              id: `${id}-confirmation`,
              name: CONFIRMATION_TOOL_NAME,
              args: { originalFunctionCall: { id, name, args: call.args } },
            },
          },
        ],
        metadata: {
          ...(artifact.metadata as V1Object),
          ...position(at - MUSTER_TOOLS_STEP_MS / 2),
        },
      });
    }
    return [
      ...confirmation,
      ...[false, true].map(result => {
        const artifact = recast(result ? recorded.result : recorded.call, {
          ...target,
          endsAt: at,
        });
        const [part] = artifact.parts as V1Object[];
        return {
          ...artifact,
          artifactId: `${id}${result ? '-result' : ''}`,
          parts: [
            {
              ...part,
              data: result
                ? { id, name, response: { output: call.output } }
                : { id, name, args: call.args },
            },
          ],
          metadata: {
            ...(artifact.metadata as V1Object),
            'kagent.dev/timeline-position': new Date(
              at + (result ? MUSTER_TOOLS_STEP_MS / 2 : 0),
            ).toISOString(),
          },
        };
      }),
    ];
  });
}

/**
 * The person's decisions on the `musterTools` session's approved calls, as
 * the user messages kagent records them, between each approval and its call.
 */
function musterToolsDecisions(
  target: Pick<Target, 'taskId' | 'endsAt'>,
  prompt: V1Object,
): V1Object[] {
  return musterToolsCalls({ name: 'records', displayName: 'Records' }).flatMap(
    (call, index) =>
      call.approved
        ? [
            {
              ...prompt,
              messageId: `${target.taskId.slice(0, 8)}-muster-${index}-decision`,
              parts: [{ data: { decision_type: 'approve' } }],
              metadata: {
                ...(prompt.metadata as V1Object),
                'kagent.dev/timeline-position': new Date(
                  target.endsAt -
                    6000 +
                    index * MUSTER_TOOLS_STEP_MS -
                    MUSTER_TOOLS_STEP_MS / 4,
                ).toISOString(),
              },
            },
          ]
        : [],
  );
}

/** The texts of a session's newest turn, for its `message`. */
const MESSAGE_TEXTS: Record<
  NonNullable<FixtureSession['message']>,
  { prompt: string; answer: string }
> = {
  long: { prompt: LONG_USER_MESSAGE, answer: LONG_USER_MESSAGE_REPLY },
  codeBlock: { prompt: CODE_BLOCK_USER_MESSAGE, answer: CODE_BLOCK_REPLY },
  musterTools: {
    prompt: MUSTER_TOOLS_USER_MESSAGE,
    answer: MUSTER_TOOLS_REPLY,
  },
};

/**
 * A completed turn on a session's `message`: the person's message alone (no
 * attachment) and the agent's answer to it, with the recorded answer's usage
 * and times; no tool calls but, for `musterTools`, the calls through muster
 * before the answer.
 */
function withMessage(
  task: V1Object,
  session: FixtureSession,
  target: Target,
  connectors: readonly FixtureConnector[],
): V1Object {
  if (!session.message) {
    return task;
  }
  const texts = MESSAGE_TEXTS[session.message];
  const [prompt] = task.history as V1Object[];
  const artifacts = task.artifacts as V1Object[];
  const answer = artifacts[artifacts.length - 1];
  return {
    ...task,
    history: [
      { ...prompt, parts: [{ text: texts.prompt }] },
      ...(session.message === 'musterTools'
        ? musterToolsDecisions(target, prompt)
        : []),
    ],
    artifacts: [
      ...(session.message === 'musterTools'
        ? musterToolsArtifacts(target, connectors, session.installation)
        : []),
      { ...answer, parts: [{ text: texts.answer }] },
    ],
  };
}

/**
 * A newest turn on a session's `usage`: for `turnTotal`, every usage bag a
 * total over several calls, as the claude Harness reports it (`numTurns` 3,
 * with a cost), so the turn measures no call's context.
 */
function withUsage(task: V1Object, session: FixtureSession): V1Object {
  if (session.usage !== 'turnTotal') {
    return task;
  }
  return walk(task, (key, value) =>
    key === 'adk_usage_metadata'
      ? { ...(withReportedCost(value) as V1Object), numTurns: 3 }
      : value,
  ) as V1Object;
}

/** How long before the next turn a seeded turn ended. */
const TURN_GAP_MS = 20 * MINUTE;

/**
 * A seeded session's conversation as the kagent API v2 lists its tasks,
 * oldest first: its newest turn ends at the session's `updatedAt` in the state
 * of `session.turn`, earlier ones before it. `connectors` are the data set's,
 * whose tools a `musterTools` session calls.
 */
export function conversationOf(
  session: FixtureSession,
  connectors: readonly FixtureConnector[] = [],
): V1Object[] {
  if (session.turn === 'none') {
    return [];
  }
  const builders = TURNS[session.turn];
  const endsAt = Date.parse(session.updatedAt);
  const targets: Target[] = builders.map((_, position) => ({
    sessionId: session.id,
    taskId: seededTaskId(session.id, position),
    agent: session.agent,
    installation: session.installation,
    endsAt: endsAt - (builders.length - 1 - position) * TURN_GAP_MS,
  }));
  const tasks = builders.map((build, position) => build(targets[position]));
  const newest = tasks.length - 1;
  return tasks.map((task, position) =>
    position === newest
      ? withUsage(
          withMessage(task, session, targets[position], connectors),
          session,
        )
      : task,
  );
}

/** What a replayed turn says, so nobody takes it for an agent's answer. */
export const FIXTURE_REPLY =
  'Fixture mode replays this reply from a recorded kagent stream: no agent read the message.';

/** The reply in the pieces the stream writes it in. */
function replyChunks(text: string): string[] {
  const words = text.split(/(?<= )/);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += 3) {
    chunks.push(words.slice(i, i + 3).join(''));
  }
  return chunks;
}

/** How far apart a replayed turn's frames are. */
export const FRAME_MS = 300;

/**
 * The frames of a new turn, replayed from the recorded stream: the task with
 * the person's message, the agent working, its reply written in pieces and
 * then whole, and the turn completed (or failed with `failure`, before any
 * reply). `startsAt` is when the first frame is sent; each next one follows
 * {@link FRAME_MS} later.
 */
export function streamedTurn(options: {
  sessionId: string;
  taskId: string;
  agent: Agent;
  message: { messageId: string; parts: V1Object[] };
  startsAt: number;
  reply?: string;
  failure?: string;
  /** An artifact the turn adds before its reply: the result of a tool call it ran. */
  toolResult?: V1Object;
}): V1Object[] {
  const recorded = streamKagent4a91c273 as V1Object[];
  const [snapshot, working, firstPiece, nextPiece, whole, completed] = recorded;
  const pieces = replyChunks(options.reply ?? FIXTURE_REPLY);
  const extra = options.toolResult ? 1 : 0;
  const count = options.failure ? 3 : pieces.length + 4 + extra;
  const target = {
    sessionId: options.sessionId,
    taskId: options.taskId,
    agent: options.agent,
    endsAt: options.startsAt + (count - 1) * FRAME_MS,
  };
  const at = (index: number) =>
    new Date(options.startsAt + index * FRAME_MS).toISOString();

  const task = recast(snapshot.task as V1Object, target);
  const [prompt] = task.history as V1Object[];
  const first: V1Object = {
    task: {
      ...task,
      id: options.taskId,
      history: [
        {
          ...prompt,
          messageId: options.message.messageId,
          parts: options.message.parts,
          metadata: { 'kagent.dev/timeline-position': at(0) },
        },
      ],
      metadata: {
        ...(task.metadata as V1Object),
        'kagent.dev/task-created-at': at(0),
      },
    },
  };
  const statusFrame = (
    frame: V1Object,
    index: number,
    status: V1Object,
  ): V1Object => {
    const update = recast(frame.statusUpdate as V1Object, target);
    return {
      statusUpdate: { ...update, status: { ...status, timestamp: at(index) } },
    };
  };
  const workingFrame = statusFrame(working, 1, { state: 'TASK_STATE_WORKING' });

  if (options.failure) {
    return [
      first,
      workingFrame,
      statusFrame(completed, 2, {
        state: 'TASK_STATE_FAILED',
        message: agentMessage(target, `${options.taskId.slice(0, 8)}-failure`, [
          { text: options.failure },
        ]),
      }),
    ];
  }

  const artifactFrame = (
    frame: V1Object,
    index: number,
    text: string,
  ): V1Object => {
    const update = recast(frame.artifactUpdate as V1Object, target);
    const artifact = update.artifact as V1Object;
    return {
      artifactUpdate: {
        ...update,
        artifact: {
          ...artifact,
          parts: [{ text }],
          metadata: {
            ...(artifact.metadata as V1Object),
            'kagent.dev/timeline-position': at(index),
          },
        },
      },
    };
  };
  const toolFrames: V1Object[] = options.toolResult
    ? [
        {
          artifactUpdate: {
            taskId: options.taskId,
            contextId: options.sessionId,
            artifact: {
              ...options.toolResult,
              metadata: {
                ...(options.toolResult.metadata as V1Object),
                'kagent.dev/timeline-position': at(2),
              },
            },
          },
        },
      ]
    : [];
  const replyAt = 2 + extra;
  return [
    first,
    workingFrame,
    ...toolFrames,
    ...pieces.map((piece, i) =>
      artifactFrame(i === 0 ? firstPiece : nextPiece, i + replyAt, piece),
    ),
    artifactFrame(whole, pieces.length + replyAt, pieces.join('')),
    statusFrame(completed, pieces.length + replyAt + 1, {
      state: 'TASK_STATE_COMPLETED',
    }),
  ];
}
