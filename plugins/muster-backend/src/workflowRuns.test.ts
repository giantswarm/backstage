import { MiddlewareFactory } from '@backstage/backend-defaults/rootHttpRouter';
import { mockServices } from '@backstage/backend-test-utils';
import express from 'express';
import request from 'supertest';
import {
  MusterMcpClient,
  MusterToolError,
  ReachabilityCache,
} from '@giantswarm/backstage-plugin-gs-node';
import { createRouter } from './router';
import { WorkflowRuns } from './workflowRuns';

type Args = Record<string, unknown>;
type Tools = Record<string, (args: Args) => unknown>;

/**
 * A muster that has exactly `tools`: `filter_tools` lists them by its glob,
 * and a call of any other is refused in muster's words for a workflow tool
 * it does not have. `tools` can be swapped, as an upgrade does.
 */
function fakeMuster(initial: Tools) {
  const muster = {
    tools: initial,
    callTool: jest.fn(async (name: string, args: Args): Promise<unknown> => {
      const tool = muster.tools[name];
      if (!tool) {
        throw new MusterToolError(
          `Tool execution failed: workflow ${name.replace(
            'core_workflow_',
            '',
          )} not found`,
        );
      }
      return tool(args);
    }),
    filterTools: jest.fn(
      async ({
        pattern,
      }: {
        pattern: string;
      }): Promise<{
        tools: { name: string }[];
      }> => {
        const glob = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
        return {
          tools: Object.keys(muster.tools)
            .filter(name => glob.test(name))
            .map(name => ({ name })),
        };
      },
    ),
  };
  return muster;
}

const EXECUTION = {
  execution_id: 'e-1',
  workflow_name: 'wf-a',
  status: 'inprogress',
  started_at: '2026-06-01T10:00:00Z',
  duration_ms: 0,
  step_count: 2,
};

/** muster 5: executions, with a total and an offset. */
const muster5 = (overrides: Tools = {}) =>
  fakeMuster({
    core_workflow_list: () => ({ workflows: [] }),
    core_workflow_execution_list: () => ({
      executions: [EXECUTION],
      total: 7,
      limit: 1,
      offset: 0,
      has_more: true,
    }),
    core_workflow_execution_get: ({ execution_id }) => ({
      ...EXECUTION,
      execution_id,
      steps: [],
    }),
    ...overrides,
  });

const RUN = {
  run_id: 'r-1',
  namespace: 'muster',
  workflow_name: 'wf-a',
  status: 'completed',
  subject: 'https://example.com/issues/1',
  parent_run_id: 'r-0',
  created_at: '2026-06-01T09:59:59Z',
  started_at: '2026-06-01T10:00:00Z',
  ended_at: '2026-06-01T10:00:05Z',
  duration_ms: 5000,
};

/** muster 6: runs, paged by cursor and without a total. */
const muster6 = (overrides: Tools = {}) =>
  fakeMuster({
    core_workflow_list: () => ({ workflows: [] }),
    core_workflow_run_list: () => ({ runs: [RUN] }),
    core_workflow_run_get: ({ run_id }) => ({ ...RUN, run_id }),
    core_workflow_run_signal: () => ({}),
    ...overrides,
  });

/** An app whose one installation is `muster`. */
async function appOn(muster: ReturnType<typeof fakeMuster>) {
  const logger = mockServices.logger.mock();
  const config = mockServices.rootConfig({ data: {} });
  const app = express();
  app.use(
    await createRouter({
      logger,
      config,
      httpAuth: mockServices.httpAuth(),
      client: muster as unknown as MusterMcpClient,
      reachability: new ReachabilityCache({
        probe: async () => ({ reachable: true, checkedAt: 0 }),
      }),
    }),
  );
  app.use(MiddlewareFactory.create({ logger, config }).error());
  return app;
}

const callsOf = (muster: ReturnType<typeof fakeMuster>, tool: string) =>
  muster.callTool.mock.calls.filter(([name]) => name === tool);

describe('the workflow run history', () => {
  describe('on muster 5', () => {
    it('passes the execution list and its filters through', async () => {
      const muster = muster5();

      const response = await request(await appOn(muster)).get(
        '/executions?workflow_name=wf-a&status=inprogress&limit=1&offset=0',
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        executions: [EXECUTION],
        total: 7,
        limit: 1,
        offset: 0,
        has_more: true,
      });
      expect(muster.callTool.mock.calls).toEqual([
        [
          'core_workflow_execution_list',
          {
            workflow_name: 'wf-a',
            status: 'inprogress',
            limit: 1,
            offset: 0,
          },
          {},
        ],
      ]);
    });

    it('omits unset filters', async () => {
      const muster = muster5();

      await request(await appOn(muster)).get('/executions');

      expect(muster.callTool).toHaveBeenCalledWith(
        'core_workflow_execution_list',
        {},
        {},
      );
    });

    it('passes an execution through, with its steps', async () => {
      const muster = muster5();

      const response = await request(await appOn(muster)).get(
        '/executions/abc',
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        ...EXECUTION,
        execution_id: 'abc',
        steps: [],
      });
      expect(muster.callTool).toHaveBeenCalledWith(
        'core_workflow_execution_get',
        { execution_id: 'abc', include_steps: true },
        {},
      );
    });

    it('computes statistics over the newest 200, with muster’s total', async () => {
      const muster = muster5({
        core_workflow_execution_list: () => ({
          executions: [
            {
              status: 'completed',
              duration_ms: 100,
              started_at: '2026-06-01T10:00:00Z',
            },
            {
              status: 'failed',
              duration_ms: 300,
              started_at: '2026-06-01T11:00:00Z',
            },
            {
              status: 'completed',
              duration_ms: 200,
              started_at: '2026-06-02T09:00:00Z',
            },
            { status: 'inprogress', started_at: '2026-06-02T09:30:00Z' },
          ],
          total: 4,
        }),
      });

      const response = await request(await appOn(muster)).get(
        '/workflows/wf-a/stats',
      );

      expect(response.status).toBe(200);
      expect(muster.callTool).toHaveBeenCalledWith(
        'core_workflow_execution_list',
        { workflow_name: 'wf-a', limit: 200, offset: 0 },
        {},
      );
      expect(response.body).toEqual({
        workflow_name: 'wf-a',
        runs: 4,
        sampled: 4,
        completed: 2,
        failed: 1,
        cancelled: 0,
        inprogress: 1,
        dry_runs: 0,
        success_rate: 2 / 3,
        avg_duration_ms: 200,
        max_duration_ms: 300,
        per_day: [
          { date: '2026-06-01', completed: 1, failed: 1 },
          { date: '2026-06-02', completed: 1, failed: 0 },
        ],
      });
    });
  });

  describe('on muster 6', () => {
    it('answers its runs as executions', async () => {
      const muster = muster6();

      const response = await request(await appOn(muster)).get(
        '/executions?workflow_name=wf-a&status=inprogress&limit=10',
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        executions: [
          {
            execution_id: 'r-1',
            namespace: 'muster',
            workflow_name: 'wf-a',
            status: 'completed',
            subject: 'https://example.com/issues/1',
            parent_run_id: 'r-0',
            started_at: '2026-06-01T10:00:00Z',
            completed_at: '2026-06-01T10:00:05Z',
            duration_ms: 5000,
          },
        ],
        total: 1,
        limit: 10,
        offset: 0,
        has_more: false,
      });
      expect(muster.callTool.mock.calls).toEqual([
        [
          'core_workflow_run_list',
          { workflow_name: 'wf-a', status: 'running', limit: 10 },
          {},
        ],
      ]);
    });

    it.each([
      ['queued', 'queued'],
      ['running', 'inprogress'],
      ['waiting', 'waiting'],
      ['completed', 'completed'],
      ['failed', 'failed'],
      ['cancelled', 'cancelled'],
    ])('answers a %s run as %s', async (status, expected) => {
      const muster = muster6({
        core_workflow_run_list: () => ({ runs: [{ ...RUN, status }] }),
      });

      const response = await request(await appOn(muster)).get('/executions');

      expect(response.body.executions[0].status).toBe(expected);
    });

    it('dates a queued run by its creation', async () => {
      const { started_at, ended_at, ...queued } = RUN;
      const muster = muster6({
        core_workflow_run_list: () => ({
          runs: [{ ...queued, status: 'queued', duration_ms: 0 }],
        }),
      });

      const response = await request(await appOn(muster)).get('/executions');

      expect(response.body.executions[0]).toMatchObject({
        status: 'queued',
        started_at: '2026-06-01T09:59:59Z',
      });
      expect(response.body.executions[0]).not.toHaveProperty('completed_at');
    });

    it('says the total is unknown when there are more runs than the page', async () => {
      const muster = muster6({
        core_workflow_run_list: () => ({ runs: [RUN], next_cursor: 'c' }),
      });

      const response = await request(await appOn(muster)).get(
        '/executions?limit=1',
      );

      expect(response.body).toMatchObject({ total: null, has_more: true });
    });

    it('reads an offset from the start, as muster pages by cursor', async () => {
      const muster = muster6({
        core_workflow_run_list: () => ({
          runs: ['r-3', 'r-2', 'r-1'].map(run_id => ({ ...RUN, run_id })),
        }),
      });

      const response = await request(await appOn(muster)).get(
        '/executions?limit=2&offset=2',
      );

      expect(muster.callTool).toHaveBeenCalledWith(
        'core_workflow_run_list',
        { limit: 4 },
        {},
      );
      expect(response.body).toMatchObject({
        executions: [{ execution_id: 'r-1' }],
        total: 3,
        limit: 2,
        offset: 2,
      });
    });

    it('refuses an offset past what muster lists at once', async () => {
      const muster = muster6();

      const response = await request(await appOn(muster)).get(
        '/executions?limit=10&offset=1000',
      );

      expect(response.status).toBe(400);
      expect(muster.callTool).not.toHaveBeenCalled();
    });

    it('answers a dry run with its held step, what it waits for and a skipped step', async () => {
      const waiting = { step: 'ci', for: 'the checks to pass' };
      const held = { idempotency_key: 'r-1/pr/1', answered: true };
      const muster = muster6({
        core_workflow_run_get: ({ run_id }) => ({
          ...RUN,
          run_id,
          status: 'waiting',
          dry_run: true,
          held_writes: 1,
          waiting,
          steps: [
            {
              seq: 1,
              step_id: 'pr',
              tool: 'x_github_pr_open',
              status: 'held',
              attempt: 1,
              started_at: '2026-06-01T10:00:00Z',
              ended_at: '2026-06-01T10:00:01Z',
              duration_ms: 1000,
              held,
            },
            {
              seq: 2,
              step_id: 'note',
              status: 'skipped',
              attempt: 1,
              duration_ms: 0,
            },
          ],
        }),
      });

      const response = await request(await appOn(muster)).get(
        '/executions/abc',
      );

      expect(response.status).toBe(200);
      expect(muster.callTool).toHaveBeenCalledWith(
        'core_workflow_run_get',
        { run_id: 'abc', include_steps: true },
        {},
      );
      expect(response.body).toMatchObject({
        execution_id: 'abc',
        status: 'waiting',
        dry_run: true,
        held_writes: 1,
        waiting,
        steps: [
          {
            seq: 1,
            step_id: 'pr',
            tool: 'x_github_pr_open',
            status: 'held',
            attempt: 1,
            started_at: '2026-06-01T10:00:00Z',
            completed_at: '2026-06-01T10:00:01Z',
            duration_ms: 1000,
            held,
          },
          { step_id: 'note', status: 'skipped' },
        ],
      });
    });

    it('computes statistics over up to 1,000 runs, cancelled and open ones apart', async () => {
      const at = '2026-06-01T10:00:00Z';
      const muster = muster6({
        core_workflow_run_list: () => ({
          runs: [
            { status: 'queued', created_at: at },
            { status: 'running', started_at: at },
            { status: 'waiting', started_at: at },
            { status: 'cancelled', started_at: at, duration_ms: 9000 },
            { status: 'failed', started_at: at, duration_ms: 300 },
            {
              status: 'completed',
              started_at: at,
              duration_ms: 100,
              dry_run: true,
            },
          ],
        }),
      });

      const response = await request(await appOn(muster)).get(
        '/workflows/wf-a/stats',
      );

      expect(muster.callTool).toHaveBeenCalledWith(
        'core_workflow_run_list',
        { workflow_name: 'wf-a', limit: 1000 },
        {},
      );
      expect(response.body).toEqual({
        workflow_name: 'wf-a',
        runs: 6,
        sampled: 6,
        completed: 1,
        failed: 1,
        cancelled: 1,
        inprogress: 3,
        dry_runs: 1,
        success_rate: 0.5,
        avg_duration_ms: 200,
        max_duration_ms: 300,
        per_day: [{ date: '2026-06-01', completed: 1, failed: 1 }],
      });
    });

    it('leaves the number of runs open past the sample', async () => {
      const muster = muster6({
        core_workflow_run_list: () => ({ runs: [RUN], next_cursor: 'c' }),
      });

      const response = await request(await appOn(muster)).get(
        '/workflows/wf-a/stats?limit=1',
      );

      expect(response.body).toMatchObject({ runs: null, sampled: 1 });
    });
  });

  describe('choosing the tools', () => {
    it('asks a muster once', async () => {
      const muster = muster6();
      const app = await appOn(muster);

      await Promise.all([
        request(app).get('/executions'),
        request(app).get('/executions'),
      ]);
      await request(app).get('/executions/abc');
      await request(app).get('/workflows/wf-a/stats');

      expect(muster.filterTools.mock.calls.length).toBeLessThanOrEqual(2);
      const asked = muster.filterTools.mock.calls.length;
      await request(app).get('/executions');
      expect(muster.filterTools).toHaveBeenCalledTimes(asked);
    });

    it.each([
      ['an upgrade to muster 6', muster5, muster6, 'r-1'],
      ['a rollback to muster 5', muster6, muster5, 'e-1'],
    ])('follows %s without a restart', async (_, before, after, id) => {
      const muster = before();
      const app = await appOn(muster);
      await request(app).get('/executions');

      muster.tools = after().tools;
      const response = await request(app).get('/executions');

      expect(response.status).toBe(200);
      expect(response.body.executions[0].execution_id).toBe(id);
      expect(muster.filterTools).toHaveBeenCalledTimes(2);
    });

    it('answers muster’s own refusal once, when it still has the tool', async () => {
      const muster = muster6({
        core_workflow_run_get: () => {
          throw new MusterToolError(
            'Failed to get workflow run: workflow run gone not found',
          );
        },
      });
      const app = await appOn(muster);
      await request(app).get('/executions');

      const response = await request(app).get('/executions/gone');

      expect(response.status).toBe(500);
      expect(response.body.error.message).toBe(
        'Failed to get workflow run: workflow run gone not found',
      );
      expect(callsOf(muster, 'core_workflow_run_get')).toHaveLength(1);
    });

    it('reads installations on both majors side by side', async () => {
      const runs = new WorkflowRuns();
      const targetOf = (
        installation: string,
        muster: ReturnType<typeof fakeMuster>,
      ) => ({
        installation,
        client: muster as unknown as MusterMcpClient,
        callOptions: {},
      });
      const old = targetOf('old', muster5());
      const current = targetOf('current', muster6());

      for (let read = 0; read < 2; read++) {
        await expect(runs.list(old, {})).resolves.toMatchObject({
          executions: [{ execution_id: 'e-1' }],
        });
        await expect(runs.list(current, {})).resolves.toMatchObject({
          executions: [{ execution_id: 'r-1' }],
        });
      }
    });

    it('does not remember a muster that lists neither', async () => {
      const muster = fakeMuster({});
      const app = await appOn(muster);

      const refused = await request(app).get('/executions');
      expect(refused.status).toBe(500);

      muster.tools = muster5().tools;
      const response = await request(app).get('/executions');
      expect(response.status).toBe(200);
      expect(response.body.executions[0].execution_id).toBe('e-1');
    });
  });
});
