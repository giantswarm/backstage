import type {
  MusterApi,
  MusterCallOptions,
} from '@giantswarm/backstage-plugin-muster-react';

import {
  classifyMargeError,
  isTeamQueues,
  MARGE_TOOLS,
  margeToolName,
  type MargeMarkResult,
  type MargeResult,
  type MargeTeamQueues,
  type MargeTool,
} from '../lib/marge';

export type MargeSweepArgs = {
  team: string;
  /** Narrow the run to these PRs (`OWNER/REPO#NUMBER` or URLs). */
  prs?: string[];
  /** Comma-separated sweep steps; every step when omitted. */
  actions?: string;
  dry_run?: boolean;
};

export type MargeMarkArgs = {
  pr_url: string;
  outcome: 'failed' | 'blocked';
  reason?: string;
  tool: string;
  dry_run?: boolean;
};

/**
 * marge's tools on one installation, called as the signed-in person.
 *
 * The seam is the muster plugin's own client, exactly as for agent-manager:
 * `musterApi.callTool()` sends the person's token for the installation's
 * muster and muster runs the tool with the person's own GitHub grant for
 * marge, so a merge, a comment or a marker names the person, not the sweep
 * App. No marge URL, no REST client: the portal knows marge only as
 * `x_marge_<tool>` in muster.
 */
export class MargeClient {
  constructor(
    private readonly musterApi: MusterApi,
    readonly installation: string,
  ) {}

  private async call<T>(
    tool: MargeTool,
    args: Record<string, unknown>,
    options?: MusterCallOptions,
  ): Promise<T> {
    let result: unknown;
    try {
      result = await this.musterApi.callTool(
        margeToolName(tool),
        args,
        this.installation,
        ...(options ? [options] : []),
      );
    } catch (error) {
      throw classifyMargeError(error);
    }
    return this.parse<T>(tool, result);
  }

  private parse<T>(tool: MargeTool, result: unknown): T {
    if (typeof result === 'string') {
      try {
        return JSON.parse(result) as T;
      } catch {
        throw new Error(`marge's ${tool} answered text, not JSON: ${result}`);
      }
    }
    return result as T;
  }

  /**
   * Asks the person to authorize marge's GitHub App, for a click of theirs:
   * marge answers any call without that authorization with a URL elicitation,
   * which the portal's consent dialog puts to them. The call reads the bot PRs
   * of one repository, the smallest read marge has.
   */
  async connectGitHub(): Promise<void> {
    await this.call<MargeResult>(
      MARGE_TOOLS.list,
      { repos: ['giantswarm/marge'], refresh: false },
      { urlElicitation: true },
    );
  }

  /**
   * The team's open bot PRs. Without `refresh` this is the stored read: one
   * search, the classification the last sweep left in each PR's label. With
   * it the engine classifies every PR again, a check read per PR.
   */
  list(team: string, refresh: boolean): Promise<MargeResult> {
    return this.call<MargeResult>(MARGE_TOOLS.list, { team, refresh });
  }

  /**
   * The queues of several teams in one call. The teams share one discovery
   * in the engine, so this is one listing of the repositories they own
   * between them rather than one listing per team.
   *
   * A marge that does not take `teams` ignores it and answers the query
   * scope, which is every bot PR the person can see. That answer carries no
   * team, so it is refused here rather than rendered as the teams asked for.
   */
  async listTeams(teams: string[], refresh: boolean): Promise<MargeTeamQueues> {
    const answer = await this.call<unknown>(MARGE_TOOLS.list, {
      teams,
      refresh,
    });
    if (!isTeamQueues(answer)) {
      throw new Error(
        'this installation runs a marge that reads one team a call; update it to read every team at once',
      );
    }
    return answer;
  }

  /**
   * The sweep, whole team or narrowed; `dry_run` is the preview. marge
   * reports its progress while it works (`34 of 79 PRs done`), and the call
   * lasts as long as it keeps reporting, however long the team's queue.
   * `urlElicitation` is for the only call of a click: calls that run together
   * would each put marge's page to the person.
   */
  async sweep(
    args: MargeSweepArgs,
    options: {
      onProgress?: (message: string) => void;
      urlElicitation?: boolean;
    } = {},
  ): Promise<MargeResult> {
    let result: unknown;
    try {
      result = await this.musterApi.callToolWithProgress(
        margeToolName(MARGE_TOOLS.sweep),
        { ...args },
        {
          installation: this.installation,
          ...(options.urlElicitation ? { urlElicitation: true } : {}),
          onProgress: ({ message }) => {
            if (message) {
              options.onProgress?.(message);
            }
          },
        },
      );
    } catch (error) {
      throw classifyMargeError(error);
    }
    return this.parse<MargeResult>(MARGE_TOOLS.sweep, result);
  }

  /** An ai-rescue marker on one PR, as the person. */
  mark(args: MargeMarkArgs): Promise<MargeMarkResult> {
    return this.call<MargeMarkResult>(
      MARGE_TOOLS.mark,
      { ...args },
      { urlElicitation: true },
    );
  }
}
