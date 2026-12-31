import { InputError } from '@backstage/errors';
import {
  type MusterCallOptions,
  type MusterMcpClient,
  MusterToolError,
  SharedCallCache,
} from '@giantswarm/backstage-plugin-gs-node';

/**
 * The tools a muster serves its workflow run history with: muster 6's
 * `core_workflow_run_*`, or the `core_workflow_execution_*` they replaced.
 * No muster has both.
 */
type RunTools = 'runs' | 'executions';

/** Matches the list tool of either kind, and nothing else muster has. */
const LIST_TOOLS_PATTERN = 'core_workflow_*_list';
const RUN_LIST_TOOL = 'core_workflow_run_list';
const EXECUTION_LIST_TOOL = 'core_workflow_execution_list';

/** muster's own page size, and the most it lists at once. */
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 1000;

/**
 * How many of a workflow's newest runs its statistics read. `runs` come
 * without a total, so there the page is as large as muster allows: up to that
 * many runs, the sample is all of them and its size is the total.
 */
const STATS_SAMPLE: Record<RunTools, number> = {
  runs: MAX_LIMIT,
  executions: 200,
};

/** The statuses `/executions` filters by; muster 6 calls `inprogress` running. */
export const EXECUTION_STATUSES = [
  'inprogress',
  'completed',
  'failed',
] as const;
export type ExecutionStatusFilter = (typeof EXECUTION_STATUSES)[number];

export interface ListExecutionsRequest {
  workflowName?: string;
  status?: ExecutionStatusFilter;
  limit?: number;
  offset?: number;
}

/** What the statistics read of an execution; the rest passes through. */
export interface ExecutionSummary {
  status?: string;
  duration_ms?: number;
  started_at?: string;
  dry_run?: boolean;
}

export interface ExecutionPage {
  executions?: ExecutionSummary[] | null;
  /** Null when muster has more than the page and does not say how many. */
  total?: number | null;
}

/** The muster a call goes to, and as whom. */
export interface MusterTarget {
  installation: string;
  client: MusterMcpClient;
  callOptions: MusterCallOptions;
}

/** The fields of a muster 6 run, or of its step, that the portal renames. */
interface RunTimes {
  status?: string;
  created_at?: string;
  started_at?: string;
  ended_at?: string;
}

function statusOf(status: string | undefined): string | undefined {
  return status === 'running' ? 'inprogress' : status;
}

/**
 * A muster 6 step as an execution's. A step that did not run (skipped) has
 * no times.
 */
function executionStepOf({ status, ended_at, ...step }: RunTimes) {
  return {
    ...step,
    status: statusOf(status),
    ...(ended_at !== undefined && { completed_at: ended_at }),
  };
}

/**
 * A muster 6 run under the names of an execution, which are the portal's.
 * What only a run has (`dry_run`, `subject`, `parent_run_id`, `waiting`, …)
 * keeps its name. A queued run has not started: its creation stands in, so
 * every execution has the time the pages sort and date it by.
 */
function executionOf({
  run_id,
  status,
  created_at,
  started_at,
  ended_at,
  steps,
  ...run
}: RunTimes & { run_id?: string; steps?: RunTimes[] | null }) {
  return {
    ...run,
    execution_id: run_id,
    status: statusOf(status),
    started_at: started_at ?? created_at,
    ...(ended_at !== undefined && { completed_at: ended_at }),
    ...(steps && { steps: steps.map(executionStepOf) }),
  };
}

/**
 * A page of muster 6's runs as a page of executions. muster 6 pages by cursor
 * and counts nothing, so an offset is read from the start and cut off, and
 * the total is known only when the page reaches the last run.
 */
async function listRuns(
  { client, callOptions }: MusterTarget,
  { workflowName, status, limit, offset = 0 }: ListExecutionsRequest,
) {
  const pageSize = limit ?? DEFAULT_LIMIT;
  if (offset > 0 && offset + pageSize > MAX_LIMIT) {
    throw new InputError(
      `offset and limit must add up to at most ${MAX_LIMIT} on this muster`,
    );
  }
  const answer = (await client.callTool(
    RUN_LIST_TOOL,
    {
      ...(workflowName && { workflow_name: workflowName }),
      ...(status && { status: status === 'inprogress' ? 'running' : status }),
      limit: offset + pageSize,
    },
    callOptions,
  )) as { runs?: RunTimes[] | null; next_cursor?: string } | null;
  const runs = answer?.runs ?? [];
  const hasMore = Boolean(answer?.next_cursor);
  return {
    executions: runs.slice(offset).map(executionOf),
    total: hasMore ? null : runs.length,
    limit: pageSize,
    offset,
    has_more: hasMore,
  };
}

function listExecutions(
  { client, callOptions }: MusterTarget,
  { workflowName, status, limit, offset }: ListExecutionsRequest,
) {
  return client.callTool(
    EXECUTION_LIST_TOOL,
    {
      ...(workflowName && { workflow_name: workflowName }),
      ...(status && { status }),
      ...(limit !== undefined && { limit }),
      ...(offset !== undefined && { offset }),
    },
    callOptions,
  );
}

/**
 * The workflow run history of every muster the portal talks to, in one shape
 * whichever tools a muster has: that of muster 5's executions, with what
 * muster 6 adds to a run beside it.
 *
 * Which tools those are is asked of each muster, never configured, and
 * remembered per installation. A muster that was upgraded or rolled back
 * since refuses the tool it no longer has, so a refused call asks again and
 * is repeated only when the answer changed.
 */
export class WorkflowRuns {
  private readonly offered = new Map<string, RunTools>();
  /** Shares one question among a page's parallel reads by the same person. */
  private readonly asking = new SharedCallCache<RunTools>();

  /** A page of executions, newest first. */
  list(target: MusterTarget, request: ListExecutionsRequest): Promise<unknown> {
    return this.read(target, tools =>
      tools === 'runs'
        ? listRuns(target, request)
        : listExecutions(target, request),
    );
  }

  /** The newest executions of one workflow, for its statistics. */
  sample(
    target: MusterTarget,
    workflowName: string,
    limit?: number,
  ): Promise<ExecutionPage | null> {
    return this.read<ExecutionPage | null>(target, tools => {
      const request = {
        workflowName,
        limit: limit ?? STATS_SAMPLE[tools],
        offset: 0,
      };
      return tools === 'runs'
        ? listRuns(target, request)
        : (listExecutions(target, request) as Promise<ExecutionPage | null>);
    });
  }

  /** One execution with its steps. */
  get(target: MusterTarget, id: string): Promise<unknown> {
    const { client, callOptions } = target;
    return this.read(target, async tools => {
      if (tools === 'executions') {
        return client.callTool(
          'core_workflow_execution_get',
          { execution_id: id, include_steps: true },
          callOptions,
        );
      }
      const run = await client.callTool(
        'core_workflow_run_get',
        { run_id: id, include_steps: true },
        callOptions,
      );
      return executionOf(run as Parameters<typeof executionOf>[0]);
    });
  }

  private async read<T>(
    target: MusterTarget,
    call: (tools: RunTools) => Promise<T>,
  ): Promise<T> {
    const remembered = this.offered.get(target.installation);
    if (!remembered) {
      return call(await this.ask(target));
    }
    try {
      return await call(remembered);
    } catch (error) {
      if (!(error instanceof MusterToolError)) {
        throw error;
      }
      const offered = await this.ask(target).catch(() => remembered);
      if (offered === remembered) {
        throw error;
      }
      return call(offered);
    }
  }

  /**
   * Asks a muster which of the two it offers. One that lists neither is not
   * remembered, and is called the way the current major is, so that its own
   * refusal reaches the page.
   */
  private ask({
    installation,
    client,
    callOptions,
  }: MusterTarget): Promise<RunTools> {
    return this.asking.read(
      JSON.stringify([installation, callOptions.authToken]),
      async () => {
        const listed = (await client.filterTools(
          { pattern: LIST_TOOLS_PATTERN, include_schema: false },
          callOptions,
        )) as { tools?: Array<{ name?: string }> | null } | null;
        const names = new Set(listed?.tools?.map(tool => tool.name));
        if (names.has(EXECUTION_LIST_TOOL)) {
          this.offered.set(installation, 'executions');
          return 'executions';
        }
        if (names.has(RUN_LIST_TOOL)) {
          this.offered.set(installation, 'runs');
        }
        return 'runs';
      },
      () => 0,
    );
  }
}
