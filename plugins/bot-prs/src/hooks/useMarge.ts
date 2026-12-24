import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import {
  ALL_INSTALLATIONS,
  applyInstallationScope,
  useInstallationScope,
  useInstallations,
} from '@giantswarm/backstage-plugin-gs-react';

import {
  useMusterServerAvailability,
  type MusterServerAvailability,
} from '@giantswarm/backstage-plugin-muster-react';
import { MargeClient, type MargeMarkArgs } from '../apis/MargeClient';
import {
  CLASSIFY_ACTIONS,
  MARGE_SERVER,
  MargeAnswerLostError,
  MargeNotConnectedError,
  MargeRateLimitError,
  rateLimitOf,
  rateLimitResetOf,
  type MargeMarkResult,
  type MargeResult,
  type MargeTeamQueues,
} from '../lib/marge';
import {
  musterMargeListQueryKey,
  musterMargeListScopeKey,
} from '../lib/queryKeys';
import { useMusterPluginApi } from './useMusterPluginApi';

/**
 * marge's tools on one installation, as the signed-in person -- `undefined`
 * without the muster plugin or without an installation.
 */
export function useMargeClient(
  installation: string | undefined,
): MargeClient | undefined {
  const musterApi = useMusterPluginApi();
  return useMemo(
    () =>
      musterApi && installation
        ? new MargeClient(musterApi, installation)
        : undefined,
    [musterApi, installation],
  );
}

export type ConnectMargeGitHubState = {
  isPending: boolean;
  error: Error | null;
  connect: () => void;
};

/**
 * The person's authorization of marge's GitHub App, asked for on their click.
 * The queue is read again once they gave it.
 */
export function useConnectMargeGitHub(
  installation: string,
  onConnected?: () => void,
): ConnectMargeGitHubState {
  const client = useMargeClient(installation);
  const queryClient = useQueryClient();
  const mutation = useTrackedMutation({
    event: null,
    untrackedReason: 'Internal bot PR tooling, not a customer portal action.',
    mutationFn: async () => {
      if (!client) {
        throw new Error('marge is not reachable on this installation');
      }
      await client.connectGitHub();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: musterMargeListScopeKey(installation),
      });
      onConnected?.();
    },
  });
  return {
    isPending: mutation.isPending,
    error: (mutation.error as Error | null) ?? null,
    connect: () => mutation.mutate(undefined),
  };
}

/** The installations whose muster registers marge. */
export function useMargeAvailability(
  installations: string[],
): MusterServerAvailability {
  return useMusterServerAvailability(MARGE_SERVER, installations);
}

/**
 * The name this installation's muster registers marge under, for the sign-in
 * and the auth status, which name a server and not a tool. muster declares
 * marge with a `toolPrefix`, so the CR name (`mcp-marge`) and the
 * exposed name (`marge`) differ, and a call under the exposed one is refused.
 * The exposed name stands until the server list answers, so an installation
 * whose muster registers marge under its own name still signs in.
 */
export function useMargeServerName(installation: string | undefined): string {
  const installations = useMemo(
    () => (installation ? [installation] : []),
    [installation],
  );
  const availability = useMargeAvailability(installations);
  return (
    (installation && availability.registeredNameOf(installation)) ||
    MARGE_SERVER
  );
}

export type MargeInstallationView = {
  /** The one installation the page calls marge on, or undefined while resolving. */
  installation: string | undefined;
  /** The in-scope installations whose muster lists marge, home first. */
  candidates: string[];
  /**
   * True when the scope is "all installations" and the page picked one on
   * the person's behalf, so it can say which muster it went through.
   */
  isResolvedFromAll: boolean;
  isLoading: boolean;
  /** The muster plugin is not installed: marge is reachable nowhere. */
  isUnavailable: boolean;
  /**
   * The in-scope installations whose muster lists marge but has no per-user
   * sign-in in this portal, where muster-backend refuses marge's tools.
   */
  withoutPerUserSignIn: string[];
  /** Why the portal's muster installations could not be read. */
  installationsError: Error | undefined;
};

/**
 * The single installation whose muster the page reaches marge through.
 *
 * One muster at a time, as the Usage tab does: the queue is GitHub's, not an
 * installation's, so two musters would answer the same question twice. A
 * pinned scope wins if its muster lists marge, then the home installation,
 * then the first candidate. A pinned scope whose muster has no marge resolves
 * to nothing rather than to another installation: the pin is the person's
 * choice, and the page says why it is empty.
 */
export function useMargeInstallation(): MargeInstallationView {
  const { installations, isLoading: isLoadingInstallations } =
    useInstallations();
  const { scope, home, isSingleInstallation } = useInstallationScope();

  const names = useMemo(
    () => installations.map(installation => installation.name),
    [installations],
  );
  const inScope = useMemo(
    () => applyInstallationScope(names, scope),
    [names, scope],
  );
  const availability = useMargeAvailability(inScope);
  const candidates = availability.available;

  const pinned = scope === ALL_INSTALLATIONS ? undefined : scope;
  const preferred = pinned !== undefined ? [pinned] : [home, candidates[0]];
  const listed = preferred.find(
    (name): name is string => name !== undefined && candidates.includes(name),
  );

  // A server list that could not be read, or a muster the portal reports it
  // cannot reach, says nothing about marge, so it is not an answer to act on:
  // the page calls marge on that installation and reports what muster says
  // (for an unreachable one, at once: "not reachable from this portal"). Only
  // a muster that answered without marge, or that runs without a per-user
  // sign-in, leaves the page with no installation.
  const fallbacks = availability.unreachable.filter(
    name => !availability.sharedIdentity.includes(name),
  );
  const fallback = [pinned, home, fallbacks[0]].find(
    (name): name is string => name !== undefined && fallbacks.includes(name),
  );
  const installation = listed ?? fallback;

  return {
    installation,
    candidates,
    isResolvedFromAll:
      listed !== undefined &&
      pinned === undefined &&
      !isSingleInstallation &&
      candidates.length > 1,
    isLoading: isLoadingInstallations || availability.isLoading,
    isUnavailable: availability.isUnavailable,
    withoutPerUserSignIn: availability.sharedIdentity,
    installationsError: availability.installationsError,
  };
}

/** One team's queue as the page holds it: the result, and how it was read. */
export type TeamQueue = {
  team: string;
  result: MargeResult | undefined;
  /** Epoch ms of the read the result came from. */
  readAt: number | undefined;
  isLoading: boolean;
  error: Error | null;
};

export type BotPrsState = {
  /** One entry per team in scope, in the order given. */
  queues: TeamQueue[];
  /** True while any team's stored read is in flight. */
  isLoading: boolean;
  /** True while the classification the person asked for is in flight. */
  isClassifying: boolean;
  /** The teams whose classification has not answered yet. */
  classifying: string[];
  /** Where each team's classification stands, as marge last reported it. */
  classifyProgress: Record<string, string>;
  /**
   * Why the classification failed, when it did: marge's refusal, or a
   * `MargeAnswerLostError` when its answer never arrived and the labels hold
   * whatever it wrote.
   */
  classifyError: Error | null;
  /** The first not-connected refusal, when one team's read met one. */
  notConnected: MargeNotConnectedError | undefined;
  /** The stored reads again: cheap, and what a write leaves behind. */
  reload: () => void;
  /**
   * Classify the given PRs now and write the class to each label, one
   * `x_marge_sweep` per team with `classify` as the only step. An explicit
   * action, never automatic. Without a map, every PR of every team in scope.
   */
  classify: (prsByTeam?: Record<string, string[]>) => void;
};

type QueueData = {
  queues: MargeTeamQueues;
  readAt: number;
};

/**
 * The queues of the teams in scope through one installation's marge, in one
 * `x_marge_list` call: the engine merges the teams' repository lists and
 * reads them once, so a scope of every team costs one listing and not one
 * per team.
 *
 * The table is the stored read, `x_marge_list` without `refresh`, which
 * reports what the last sweep decided. Classifying is a separate mutation
 * behind its own button, so nothing the page does on mount, on focus or on a
 * timer classifies a PR. It is a write: `x_marge_sweep` with `classify` as
 * its only step leaves the class in each PR's `marge/<class>` label, so the
 * next stored read, a teammate's page and the CLI all report what it decided.
 */
export function useBotPrs(
  installation: string | undefined,
  teams: string[],
): BotPrsState {
  const client = useMargeClient(installation);
  const queryClient = useQueryClient();
  const enabled = Boolean(client) && teams.length > 0;
  const teamsKey = teams.join(',');
  const queryKey = musterMargeListQueryKey(installation ?? '', teams);

  const query = useQuery({
    queryKey,
    enabled,
    queryFn: async (): Promise<QueueData> => ({
      queues: await client!.listTeams(teams, false),
      readAt: Date.now(),
    }),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  // One sweep per team, not one call with every team: a marge that does not
  // take a team list would read this as the query scope and classify every
  // bot PR the person can see. A read can be refused after the fact; a
  // write cannot.
  const [classifying, setClassifying] = useState<string[]>([]);
  const [classifyProgress, setClassifyProgress] = useState<
    Record<string, string>
  >({});
  const classifyRun = useTrackedMutation({
    event: null,
    untrackedReason: 'Internal bot PR tooling, not a customer portal action.',
    mutationFn: async (prsByTeam?: Record<string, string[]>) => {
      const named = prsByTeam ? Object.keys(prsByTeam) : teams;
      setClassifying(named);
      setClassifyProgress({});
      const answers = await Promise.allSettled(
        named.map(team =>
          client!
            .sweep(
              {
                team,
                prs: prsByTeam?.[team],
                actions: CLASSIFY_ACTIONS,
                dry_run: false,
              },
              {
                urlElicitation: named.length === 1,
                onProgress: message =>
                  setClassifyProgress(current => ({
                    ...current,
                    [team]: message,
                  })),
              },
            )
            .finally(() =>
              setClassifying(current =>
                current.filter(pending => pending !== team),
              ),
            ),
        ),
      );
      const failed = answers
        .filter(
          (answer): answer is PromiseRejectedResult =>
            answer.status === 'rejected',
        )
        .map(answer => answer.reason);
      // A refusal is the one a person acts on; a lost answer only means the
      // table has to show what was written.
      const reason =
        failed.find(error => !(error instanceof MargeAnswerLostError)) ??
        failed[0];
      if (reason) {
        throw reason;
      }
      // A run that stopped at the rate limit answers, and what it left
      // undecided keeps its old label: the page says why the table moved
      // less than asked.
      const resetAt = rateLimitResetOf(
        [],
        answers.map(answer =>
          answer.status === 'fulfilled' ? answer.value : undefined,
        ),
      );
      if (resetAt) {
        throw new MargeRateLimitError(
          `GitHub rate limit reached for this token; it resets at ${resetAt.toISOString()}`,
          resetAt,
        );
      }
    },
    onSettled: () => {
      setClassifying([]);
      setClassifyProgress({});
      // Whatever the run wrote is in the labels now, so the stored read is
      // the answer -- including for a team whose own call failed or whose
      // answer was lost on the way back.
      queryClient.invalidateQueries({
        queryKey: musterMargeListScopeKey(installation ?? ''),
      });
    },
  });

  const reload = useCallback(() => {
    classifyRun.reset();
    queryClient.invalidateQueries({
      queryKey: musterMargeListScopeKey(installation ?? ''),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient, installation, teamsKey]);

  // A call that failed says nothing about one team: the whole read failed,
  // so every team carries that error and the page reports it once. A team's
  // own error is marge's answer about that team alone.
  const failure = (query.error as Error | null) ?? null;
  const answers = new Map(
    (query.data?.queues.teams ?? []).map(entry => [entry.team, entry]),
  );
  const queues: TeamQueue[] = teams.map(team => {
    const answer = answers.get(team);
    return {
      team,
      result: answer?.result,
      readAt: query.data?.readAt,
      isLoading: enabled && isAwaitingData(query),
      error:
        failure ??
        (answer?.error
          ? (rateLimitOf(answer.error) ?? new Error(answer.error))
          : null),
    };
  });
  const classifyError = (classifyRun.error as Error | null) ?? null;
  const notConnected = [classifyError, failure].find(
    (error): error is MargeNotConnectedError =>
      error instanceof MargeNotConnectedError,
  );

  return {
    queues,
    isLoading: enabled && isAwaitingData(query),
    isClassifying: classifyRun.isPending,
    classifying,
    classifyProgress,
    classifyError:
      classifyError instanceof MargeNotConnectedError ? null : classifyError,
    notConnected,
    reload,
    classify: (prsByTeam?: Record<string, string[]>) => {
      if (enabled && !classifyRun.isPending) {
        classifyRun.mutate(prsByTeam);
      }
    },
  };
}

/** One team's answer inside a run that covered several teams. */
export type TeamSweepRun = {
  team: string;
  result: MargeResult | undefined;
  error: Error | null;
};

export type MargeTeamSweepsState = {
  /**
   * One entry per team the last run covered, in the order given. While a
   * retry is in flight, the answers it is about to replace stay here.
   */
  runs: TeamSweepRun[];
  /** Whether `runs` came from a dry run. */
  isDryRun: boolean;
  isPending: boolean;
  /** Where each team of the run in flight stands, as marge last reported it. */
  progress: Record<string, string>;
  /** The first not-connected refusal, when one team's call met one. */
  notConnected: MargeNotConnectedError | undefined;
  /**
   * When GitHub serves the person's token again, when a call of the last
   * run was refused for rate or a run stopped at the limit.
   */
  rateLimitReset: Date | undefined;
  /** The PRs the last run's teams stopped before deciding. */
  notReached: number;
  run: (args: TeamSweepArgs) => Promise<TeamSweepRun[]>;
  /**
   * The last run again, for the given teams only: every other team keeps the
   * answer it has. For a preview whose answer was lost on the way back.
   */
  retry: (teams: string[]) => Promise<TeamSweepRun[]>;
  reset: () => void;
};

/** What one several-team run asks for. */
export type TeamSweepArgs = {
  /** The teams to sweep, each under its own policy. */
  teams: string[];
  /**
   * The PRs to act on, per team. A team named here with no PR is not
   * called; a team absent from it is swept whole.
   */
  prsByTeam?: Record<string, string[]>;
  actions: string;
  dryRun: boolean;
};

const NO_RUNS: TeamSweepRun[] = [];

/** One call of the hook: the run, and the answers a retry leaves standing. */
type TeamSweepCall = {
  args: TeamSweepArgs;
  kept: TeamSweepRun[];
};

/**
 * One `x_marge_sweep` per team, as one action of the page.
 *
 * A team file decides what its PRs may become, so a run over several teams
 * is several calls, one per team, each narrowed with `prs` when the caller
 * named PRs. One team's refusal, or its lost answer, is that team's own
 * outcome and leaves the others alone, so the dialog reports per team. A run
 * that wrote invalidates every team it touched, a team whose answer was lost
 * included: its mark step moved the labels the stored read shows, and a lost
 * answer says nothing about how far it got.
 */
export function useMargeTeamSweeps(
  installation: string | undefined,
): MargeTeamSweepsState {
  const client = useMargeClient(installation);
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<Record<string, string>>({});

  const mutation = useTrackedMutation({
    event: null,
    untrackedReason: 'Internal bot PR tooling, not a customer portal action.',
    mutationFn: async ({
      args,
      kept,
    }: TeamSweepCall): Promise<TeamSweepRun[]> => {
      if (!client) {
        throw new Error('marge is not reachable on this installation');
      }
      const narrowed = args.prsByTeam;
      const teams = args.teams.filter(
        team => !narrowed || (narrowed[team]?.length ?? 0) > 0,
      );
      setProgress({});
      const answers = await Promise.allSettled(
        teams.map(team =>
          client.sweep(
            {
              team,
              prs: narrowed?.[team],
              actions: args.actions,
              dry_run: args.dryRun,
            },
            {
              urlElicitation: teams.length === 1,
              onProgress: message =>
                setProgress(current => ({ ...current, [team]: message })),
            },
          ),
        ),
      );
      const fresh = teams.map((team, index) => {
        const answer = answers[index];
        return {
          team,
          result: answer.status === 'fulfilled' ? answer.value : undefined,
          error:
            answer.status === 'rejected'
              ? ((answer.reason as Error | undefined) ??
                new Error('the sweep failed'))
              : null,
        };
      });
      const freshOf = new Map(fresh.map(run => [run.team, run]));
      return [
        ...kept.map(run => freshOf.get(run.team) ?? run),
        ...fresh.filter(run => !kept.some(old => old.team === run.team)),
      ];
    },
    onSettled: () => setProgress({}),
    onSuccess: (_runs, { args }) => {
      if (args.dryRun) {
        return;
      }
      queryClient.invalidateQueries({
        queryKey: musterMargeListScopeKey(installation ?? ''),
      });
    },
  });

  const { mutateAsync } = mutation;
  const last = mutation.variables;
  const runs = mutation.data ?? last?.kept ?? NO_RUNS;
  const notConnected = [
    mutation.error as Error | null,
    ...runs.map(run => run.error),
  ].find(
    (error): error is MargeNotConnectedError =>
      error instanceof MargeNotConnectedError,
  );

  const rateLimitReset = rateLimitResetOf(
    [mutation.error as Error | null, ...runs.map(run => run.error)],
    runs.map(run => run.result),
  );
  const notReached = runs.reduce(
    (sum, run) => sum + (run.result?.summary.not_reached ?? 0),
    0,
  );

  const run = useCallback(
    (args: TeamSweepArgs) => mutateAsync({ args, kept: [] }),
    [mutateAsync],
  );
  const retry = (teams: string[]) =>
    last && !mutation.isPending
      ? mutateAsync({
          args: {
            ...last.args,
            teams: last.args.teams.filter(team => teams.includes(team)),
          },
          kept: runs,
        })
      : Promise.resolve(runs);

  return {
    runs,
    isDryRun: last?.args.dryRun ?? true,
    isPending: mutation.isPending,
    progress,
    notConnected,
    rateLimitReset,
    notReached,
    run,
    retry,
    reset: mutation.reset,
  };
}

export type MargeMarkState = {
  result: MargeMarkResult | undefined;
  isPending: boolean;
  error: Error | null;
  run: (args: MargeMarkArgs) => Promise<MargeMarkResult>;
  reset: () => void;
};

/** `x_marge_mark` on one PR, as the person. */
export function useMargeMark(installation: string | undefined): MargeMarkState {
  const client = useMargeClient(installation);
  const queryClient = useQueryClient();

  const mutation = useTrackedMutation({
    event: null,
    untrackedReason: 'Internal bot PR tooling, not a customer portal action.',
    mutationFn: async (args: MargeMarkArgs) => {
      if (!client) {
        throw new Error('marge is not reachable on this installation');
      }
      return client.mark(args);
    },
    onSuccess: (_result, args) => {
      if (!args.dry_run) {
        queryClient.invalidateQueries({
          queryKey: musterMargeListScopeKey(installation ?? ''),
        });
      }
    },
  });

  return {
    result: mutation.data,
    isPending: mutation.isPending,
    error: (mutation.error as Error | null) ?? null,
    run: mutation.mutateAsync,
    reset: mutation.reset,
  };
}
