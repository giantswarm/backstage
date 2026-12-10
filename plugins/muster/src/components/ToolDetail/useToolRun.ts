import { useCallback, useRef, useState } from 'react';
import { useApi } from '@backstage/frontend-plugin-api';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import { musterApiRef } from '@giantswarm/backstage-plugin-muster-react';
import { connectorToolEvent } from '../../lib/connectorToolEvents';
import { WORKFLOW_TOOL_PREFIX } from '../../lib/workflowReferences';

/** A call's outcome as the Result section shows it. */
export type CallResult = { result: unknown; durationMs: number };

/** One tool's runs: start one, and what the last one returned. */
export type ToolRun = {
  /** Calls the tool with the arguments. */
  run: (args: Record<string, unknown>) => void;
  /** Calls it again with the last run's arguments. */
  rerun: () => void;
  /**
   * Stops the pending run, one waiting on the person's sign-in included,
   * and forgets it: no error is shown, and the last result stays.
   */
  cancel: () => void;
  isPending: boolean;
  /** Why the last run failed; null after one that returned. */
  error: Error | null;
  /**
   * The last run that returned, kept while a re-run is pending: the result
   * is most of the page, and dropping it would collapse the page under the
   * reader until the call returns. Cleared by a failed run, which would
   * otherwise read as its result.
   */
  lastResult?: CallResult;
};

/**
 * Runs one tool through muster's `call_tool` proxy, and reports each run
 * that returned: every way of running a tool goes through here, the tool
 * page's form and a workflow's Run it tab. The state lives
 * with the caller, so a page that keeps it above its tabs keeps a run in
 * flight, and its result, across a tab switch.
 *
 * The UI executes whatever tools muster exposes; the trust boundary is the
 * downstream MCP server's deployment (e.g. mcp-kubernetes is deployed
 * read-only), not the portal.
 */
export function useToolRun(
  name: string,
  installation: string | undefined,
  {
    onRan,
  }: {
    /**
     * Called once each run ends, returned or failed: a workflow records a
     * failed run too, so its run records are worth re-reading either way.
     */
    onRan?: () => void;
  } = {},
): ToolRun {
  const musterApi = useApi(musterApiRef);
  const [lastResult, setLastResult] = useState<CallResult | undefined>();
  const [lastArgs, setLastArgs] = useState<Record<string, unknown>>({});
  const pendingRun = useRef<AbortController | undefined>(undefined);

  const mutation = useTrackedMutation({
    // A connector tool reports what it did to the connector, as the
    // connector's page does. muster runs a workflow as its `workflow_<name>`
    // tool, so a run of one is reported as a workflow's however it was
    // started; any other tool's as a tool's. None carries the tool's name or
    // its arguments: both are the installation's own, the arguments free text.
    event: (_data, args) =>
      connectorToolEvent(name, args) ??
      (name.startsWith(WORKFLOW_TOOL_PREFIX)
        ? { name: 'Muster.workflowRan', attributes: {} }
        : { name: 'Muster.toolRan', attributes: {} }),
    mutationFn: async (args: Record<string, unknown>) => {
      const abort = new AbortController();
      pendingRun.current = abort;
      const startedAt = performance.now();
      const result = await musterApi.callTool(name, args, installation, {
        signal: abort.signal,
        urlElicitation: true,
      });
      return { result, durationMs: Math.round(performance.now() - startedAt) };
    },
    onSuccess: setLastResult,
    onError: () => {
      if (!pendingRun.current?.signal.aborted) {
        setLastResult(undefined);
      }
    },
    onSettled: () => onRan?.(),
  });

  const { mutate, reset } = mutation;
  const cancel = useCallback(() => {
    pendingRun.current?.abort();
    reset();
  }, [reset]);
  const run = useCallback(
    (args: Record<string, unknown>) => {
      setLastArgs(args);
      mutate(args);
    },
    [mutate],
  );

  return {
    run,
    rerun: () => run(lastArgs),
    cancel,
    isPending: mutation.isPending,
    error: mutation.error,
    lastResult,
  };
}
