import { HttpAuthService, LoggerService } from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';
import {
  AuthenticationError,
  InputError,
  NotAllowedError,
  NotFoundError,
  ServiceUnavailableError,
} from '@backstage/errors';
import {
  asConnected,
  MusterServerGateway,
  MusterServerNotConnectedError,
  reportedErrorHandler,
  MusterUnreachableError,
} from '@giantswarm/backstage-plugin-gs-node';
import express from 'express';
import Router from 'express-promise-router';
import { BoardReadStore, MemoryBoardReadStore } from './BoardReadStore';
import { MUSTER_AUTH_HEADER } from '@giantswarm/backstage-plugin-gs-common';

/**
 * Board reads paginate the project, 100 items per sequential GraphQL call (a
 * team's Done column takes 40-55 s), so each read is stored per person --
 * every read runs with the caller's own GitHub grant -- and served
 * stale-while-revalidate: an expired read is answered immediately while one
 * background refresh per key brings it up to date. The store is shared by
 * every backend instance and kept across restarts.
 */
const ITEMS_TTL_MS = 5 * 60_000;
/** The board schema (fields/options) rarely changes. */
const SCHEMA_TTL_MS = 10 * 60_000;
/**
 * How long a stored read nobody asks for again is kept. Any stored read is
 * served, however old, while its refresh runs: a read is made anew whenever
 * it is served past its TTL, so only reads no one has asked for since grow
 * this old, and the plugin's prune task drops them.
 */
export const STORED_READ_RETENTION_MS = 30 * 24 * 60 * 60_000;

export interface RouterOptions {
  logger: LoggerService;
  config: Config;
  httpAuth: HttpAuthService;
  /** pro's board tools, through muster, as the caller; undefined when unconfigured. */
  pro?: MusterServerGateway;
  /**
   * Where each person's board reads are kept. Default: this process's memory,
   * which neither another instance nor a restart sees.
   */
  store?: BoardReadStore;
}

function singleQueryValue(value: unknown, name: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new InputError(`${name} must be provided at most once`);
  }
  return value;
}

function parsePositiveInt(raw: string, name: string): number {
  const value = parseInt(raw, 10);
  if (!Number.isInteger(value) || value <= 0) {
    throw new InputError(`${name} must be a positive integer`);
  }
  return value;
}

/** A board item as pro's `list_issues` returns it. */
export interface BoardItem {
  id: string;
  title: string;
  number?: number;
  url?: string;
  repo: string | null;
  private?: boolean | null;
  state?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  closedAt?: string;
  assignees?: string[];
  labels?: string[];
  fields: Record<string, string>;
}

/** An issue as pro's sub-issue tools return it (`compactIssue`). */
interface ProCompactIssue {
  id?: number;
  number: number;
  title: string;
  url?: string;
  state?: string;
  repository?: string;
  assignees?: string[];
}

function mapIssue(issue: ProCompactIssue) {
  return {
    id: issue.id,
    number: issue.number,
    title: issue.title,
    state: issue.state,
    htmlUrl: issue.url,
    assignees: issue.assignees ?? [],
    repo: issue.repository,
  };
}

/** The board filter names pro knows, from the frontend's lowercase keys. */
const FILTER_FIELDS: Record<string, string> = {
  team: 'Team',
  status: 'Status',
  kind: 'Kind',
  availability: 'Availability',
};

/**
 * pro answers a GitHub refusal with its message; map the ones a person can
 * act on to a 403/404 so the client shows them instead of a server fault.
 */
function mapProError(error: unknown): unknown {
  // Muster could not be reached at all: a 503 with muster's text, never one of
  // GitHub's refusals that the texts below are matched against.
  if (!(error instanceof Error) || error instanceof MusterUnreachableError) {
    return error;
  }
  const message = error.message;
  if (
    /Resource not accessible by (integration|personal access token)/i.test(
      message,
    )
  ) {
    return new NotAllowedError(
      `GitHub rejected the request: ${message}. Your GitHub account, or the GitHub App muster connects with, lacks a permission on this repository or board.`,
    );
  }
  if (/\b(401|403)\b|FORBIDDEN|forbidden/i.test(message)) {
    return new NotAllowedError(`GitHub rejected the request: ${message}`);
  }
  if (/\b404\b|NOT_FOUND|Could not resolve|not found/i.test(message)) {
    return new NotFoundError(`GitHub resource not found: ${message}`);
  }
  return error;
}

export async function createRouter(
  options: RouterOptions,
): Promise<express.Router> {
  const { logger, config, httpAuth, pro } = options;
  const store = options.store ?? new MemoryBoardReadStore();

  // The plugin ships in every portal image, but the roadmap board is
  // internal: only portals that set `roadmap.board` serve it. Same opt-in
  // mechanism as plans-backend (no config -> 503).
  const boardKey = config.getOptionalString('roadmap.board');
  const enabled = boardKey !== undefined && pro !== undefined;
  if (boardKey === undefined) {
    logger.info(
      'No roadmap board configured (set roadmap.board); roadmap endpoints will return 503.',
    );
  }
  if (!pro) {
    logger.info(
      'No muster pro server configured (set roadmap.muster); roadmap endpoints will return 503.',
    );
  }
  const board = boardKey ?? '';
  const defaultTeams = config.getOptionalStringArray('roadmap.teams') ?? [];

  const gateway = (): MusterServerGateway => {
    if (!pro) {
      throw new ServiceUnavailableError(
        'The roadmap plugin is not configured on this portal. Set roadmap.muster.',
      );
    }
    return pro;
  };

  /**
   * The caller's muster token: the frontend forwards the user's Dex ID
   * token, the same one the muster plugin sends. muster maps it to the
   * person's GitHub grant; there is no GitHub credential anywhere here.
   */
  const musterToken = (req: express.Request): string => {
    const header = req.headers[MUSTER_AUTH_HEADER];
    const token = Array.isArray(header) ? header[0] : header;
    if (!token) {
      throw new AuthenticationError(
        `Roadmap requests need the caller's muster token in the ${MUSTER_AUTH_HEADER} header.`,
      );
    }
    return token;
  };

  /** A pro session for one request: every tool runs as the caller. */
  const proFor = (req: express.Request) => {
    const gh = gateway();
    const token = musterToken(req);
    const call = <T>(tool: string, args: Record<string, unknown>) =>
      asConnected(gh, gh.server, token, async () => {
        try {
          return (await gh.call(tool, args, token)) as T;
        } catch (error) {
          throw mapProError(error);
        }
      });
    return { call, user: String(req.res?.locals.userRef ?? 'anonymous') };
  };

  type ProSession = ReturnType<typeof proFor>;

  /**
   * The store answering is no reason to fail a board read or write that pro
   * answered: a failing store means reads come from pro, as on a cold start.
   */
  const orWithoutStore = async <T>(
    what: string,
    operation: () => Promise<T>,
    fallback: T,
  ): Promise<T> => {
    try {
      return await operation();
    } catch (error) {
      logger.warn(`Roadmap board read store failed to ${what}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      return fallback;
    }
  };

  // Reads are stored per person, since every read carries their own grant
  // and sees their own view of GitHub; refreshes are joined per instance.
  const inflight = new Map<string, Promise<unknown>>();
  const cached = async <T>(
    user: string,
    kind: string,
    key: string,
    ttlMs: number,
    load: () => Promise<T>,
  ): Promise<T> => {
    const stored = await orWithoutStore(
      'look up a read',
      () => store.get<T>(user, kind, key),
      undefined,
    );
    const age = stored ? Date.now() - stored.readAt : Infinity;
    if (stored && age < ttlMs) {
      return stored.data;
    }
    const id = JSON.stringify([user, kind, key]);
    let refresh = inflight.get(id) as Promise<T> | undefined;
    if (!refresh) {
      refresh = (async () => {
        try {
          const readAt = Date.now();
          const data = await load();
          await orWithoutStore(
            'keep a read',
            () => store.set(user, kind, key, { data, readAt }),
            undefined,
          );
          return data;
        } finally {
          inflight.delete(id);
        }
      })();
      inflight.set(id, refresh);
    }
    if (stored) {
      refresh.catch(() => {});
      return stored.data;
    }
    return refresh;
  };

  const itemsListArgs = (
    filters: Record<string, string>,
    query: Partial<
      Record<
        'assignee' | 'state' | 'updated' | 'keyword' | 'repository',
        string
      >
    > = {},
  ): Record<string, unknown> => {
    // `limit: 0` reads every matching item: pro cuts a list at 50 otherwise,
    // and a column, its count and the overview count every item in scope.
    const args: Record<string, unknown> = { board, filters, limit: 0 };
    for (const key of [
      'assignee',
      'state',
      'updated',
      'keyword',
      'repository',
    ] as const) {
      if (query[key]) {
        args[key] = query[key];
      }
    }
    return args;
  };

  const listItemsCached = async (
    session: ProSession,
    args: Record<string, unknown>,
  ): Promise<BoardItem[]> => {
    const result = await cached(
      session.user,
      'items',
      JSON.stringify(args),
      ITEMS_TTL_MS,
      async () => {
        const started = Date.now();
        const loaded = await session.call<{
          issues?: BoardItem[];
          totalCount?: number;
          hidden?: number;
          truncated?: boolean;
        }>('list_issues', args);
        logger.info('Read the roadmap board', {
          durationMs: Date.now() - started,
          items: loaded.issues?.length ?? 0,
          totalCount: loaded.totalCount,
          hidden: loaded.hidden ?? 0,
          filters: JSON.stringify(args.filters),
        });
        if (loaded.truncated) {
          throw new Error(
            'pro cut the roadmap board read short although every item was asked for (limit 0); its list_issues no longer reads a whole column.',
          );
        }
        return loaded;
      },
    );
    return result.issues ?? [];
  };

  /**
   * Apply a field write to the person's stored lists in place, so the next
   * read reflects it without a rescan; drop their stored item detail.
   */
  const patchStoredItem = (
    user: string,
    itemId: string,
    name: string,
    value: string,
  ) =>
    orWithoutStore(
      'apply a field write',
      async () => {
        const reads = await store.list<{ issues?: BoardItem[] }>(user, 'items');
        for (const { key, read } of reads) {
          const items = (read.data.issues ?? []).filter(i => i.id === itemId);
          for (const item of items) {
            item.fields = { ...item.fields, [name]: value };
          }
          if (items.length > 0) {
            await store.set(user, 'items', key, read);
          }
        }
        await store.delete(user, 'item', itemId);
      },
      undefined,
    );

  const dropStoredSubIssues = (user: string) =>
    orWithoutStore(
      'drop sub-issue reads',
      () => store.delete(user, 'sub-issues'),
      undefined,
    );

  const router = Router();
  router.use(express.json());

  router.use(async (req, res, next) => {
    const credentials = await httpAuth.credentials(req, { allow: ['user'] });
    res.locals.userRef = credentials.principal.userEntityRef;
    if (!enabled) {
      throw new ServiceUnavailableError(
        'The roadmap plugin is not configured on this portal. Set roadmap.board and roadmap.muster.',
      );
    }
    next();
  });

  /**
   * Whether the caller's muster session can reach the board, and the sign-in
   * URL when it cannot yet. Lets the frontend offer "Connect GitHub" before
   * the first failing request, and poll after the popup.
   */
  router.get('/connection', async (req, res) => {
    const login = await gateway().login(musterToken(req));
    if (login.status === 'connected') {
      res.json({ connected: true });
      return;
    }
    res.json({
      connected: false,
      authUrl: login.authUrl,
      message: login.message,
    });
  });

  router.get('/schema', async (req, res) => {
    const session = proFor(req);
    const fields = await cached(
      session.user,
      'schema',
      '',
      SCHEMA_TTL_MS,
      async () =>
        (
          await session.call<{
            fields?: Array<{
              name: string;
              type: string;
              options?: string[];
              iterations?: string[];
            }>;
          }>('get_board_schema', { board })
        ).fields ?? [],
    );
    res.json({ board: boardKey, defaultTeams, fields });
  });

  router.get('/items', async (req, res) => {
    const filters: Record<string, string> = {};
    for (const [param, fieldName] of Object.entries(FILTER_FIELDS)) {
      const value = singleQueryValue(req.query[param], param);
      if (value) {
        filters[fieldName] = value;
      }
    }

    const keywordTerms: string[] = [];
    const quarter = singleQueryValue(req.query.quarter, 'quarter');
    if (quarter) {
      keywordTerms.push(`quarter:"${quarter.replace(/"/g, '')}"`);
    }
    const keyword = singleQueryValue(req.query.keyword, 'keyword');
    if (keyword) {
      keywordTerms.push(keyword);
    }

    const args = itemsListArgs(filters, {
      assignee: singleQueryValue(req.query.assignee, 'assignee'),
      state: singleQueryValue(req.query.state, 'state'),
      updated: singleQueryValue(req.query.updated, 'updated'),
      repository: singleQueryValue(req.query.repository, 'repository'),
      keyword: keywordTerms.length > 0 ? keywordTerms.join(' ') : undefined,
    });
    // `empty=status`: the items without a value in that field, the board's
    // column for items without a status.
    const empty = singleQueryValue(req.query.empty, 'empty');
    if (empty) {
      if (!Object.hasOwn(FILTER_FIELDS, empty)) {
        throw new InputError(
          `empty must be one of ${Object.keys(FILTER_FIELDS).join(', ')}`,
        );
      }
      args.emptyFields = [FILTER_FIELDS[empty]];
    }

    const items = await listItemsCached(proFor(req), args);
    res.json({ items });
  });

  router.get('/overview', async (req, res) => {
    const filters: Record<string, string> = {};
    const team = singleQueryValue(req.query.team, 'team');
    if (team) {
      filters.Team = team;
    }
    const items = await listItemsCached(proFor(req), itemsListArgs(filters));

    const byStatus: Record<string, number> = {};
    const byRepo: Record<string, number> = {};
    for (const item of items) {
      const status = item.fields.Status ?? 'No status';
      byStatus[status] = (byStatus[status] ?? 0) + 1;
      const repo = item.repo ?? 'unknown';
      byRepo[repo] = (byRepo[repo] ?? 0) + 1;
    }
    res.json({ total: items.length, byStatus, byRepo });
  });

  /**
   * The board item of an issue, for cross-links (a plan's epic): one targeted
   * lookup in pro, not a board scan.
   */
  router.get('/items/by-issue/:owner/:repo/:number', async (req, res) => {
    const number = parsePositiveInt(req.params.number, 'number');
    const { owner, repo } = req.params;
    const session = proFor(req);
    const item = await cached(
      session.user,
      'by-issue',
      `${owner}/${repo}#${number}`,
      ITEMS_TTL_MS,
      async () =>
        (
          await session.call<{ item?: BoardItem | null }>('get_item_by_issue', {
            board,
            owner,
            repo,
            issue_number: number,
          })
        ).item ?? null,
    );
    if (!item) {
      throw new NotFoundError(
        `No board item found for issue ${owner}/${repo}#${number}`,
      );
    }
    res.json({ item });
  });

  router.get('/items/:id', async (req, res) => {
    const session = proFor(req);
    const item = await cached(
      session.user,
      'item',
      req.params.id,
      ITEMS_TTL_MS,
      () =>
        session.call<unknown>('get_issue_details', { itemId: req.params.id }),
    );
    res.json({ item });
  });

  router.get('/issues/:owner/:repo/:number/sub-issues', async (req, res) => {
    const target = {
      owner: req.params.owner,
      repo: req.params.repo,
      issue_number: parsePositiveInt(req.params.number, 'number'),
    };
    const session = proFor(req);
    const [subIssues, parent] = await cached(
      session.user,
      'sub-issues',
      `${target.owner}/${target.repo}#${target.issue_number}`,
      ITEMS_TTL_MS,
      () =>
        Promise.all([
          session
            .call<{ sub_issues?: ProCompactIssue[] }>('list_sub_issues', {
              ...target,
              per_page: 100,
            })
            .then(result => result.sub_issues ?? []),
          session
            .call<{ parent?: ProCompactIssue | null }>(
              'get_parent_issue',
              target,
            )
            .then(result => result.parent ?? null),
        ]),
    );
    res.json({
      subIssues: subIssues.map(mapIssue),
      parent: parent ? mapIssue(parent) : null,
    });
  });

  router.patch('/items/:id/field', async (req, res) => {
    const session = proFor(req);
    const { name, value } = req.body ?? {};
    if (typeof name !== 'string' || name.trim() === '') {
      throw new InputError('name must be a non-empty string');
    }
    if (typeof value !== 'string' || value.trim() === '') {
      throw new InputError('value must be a non-empty string');
    }

    // pro resolves the option / iteration / date itself and refuses unknown
    // values with the available ones -- surfaced to the client as a 400.
    let result: { success?: boolean; field?: string; value?: string };
    try {
      result = await session.call('update_issue_field', {
        board,
        itemId: req.params.id,
        fieldName: name,
        value,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        /not found|Available|Invalid date|unsupported type/i.test(
          error.message,
        ) &&
        !(error instanceof MusterServerNotConnectedError)
      ) {
        throw new InputError(error.message);
      }
      throw error;
    }
    await patchStoredItem(
      session.user,
      req.params.id,
      result.field ?? name,
      result.value ?? value,
    );
    logger.info(
      `Updated field '${result.field ?? name}' on item ${req.params.id}`,
    );
    res.json({ status: 'ok' });
  });

  router.post('/issues/:owner/:repo/:number/sub-issues', async (req, res) => {
    const session = proFor(req);
    const target = {
      owner: req.params.owner,
      repo: req.params.repo,
      issue_number: parsePositiveInt(req.params.number, 'number'),
    };
    const child = req.body?.child;
    if (typeof child !== 'string' || child.trim() === '') {
      throw new InputError(
        'child must be an issue URL or owner/repo#N reference',
      );
    }

    const result = await session.call<{ parent?: ProCompactIssue }>(
      'add_sub_issue',
      { ...target, subIssueUrl: child },
    );
    await dropStoredSubIssues(session.user);
    logger.info(
      `Linked ${child} as sub-issue of ${target.owner}/${target.repo}#${target.issue_number}`,
    );
    res
      .status(201)
      .json({ parent: result.parent ? mapIssue(result.parent) : null });
  });

  router.delete(
    '/issues/:owner/:repo/:number/sub-issues/:subIssueId',
    async (req, res) => {
      const session = proFor(req);
      const target = {
        owner: req.params.owner,
        repo: req.params.repo,
        issue_number: parsePositiveInt(req.params.number, 'number'),
        subIssueId: parsePositiveInt(req.params.subIssueId, 'subIssueId'),
      };
      await session.call('remove_sub_issue', target);
      await dropStoredSubIssues(session.user);
      logger.info(
        `Unlinked sub-issue ${target.subIssueId} from ${target.owner}/${target.repo}#${target.issue_number}`,
      );
      res.status(204).end();
    },
  );

  // A missing grant is a 401 that carries the sign-in URL, so the client can
  // offer the connect step instead of showing a failure.
  router.use(
    (
      error: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (error instanceof MusterServerNotConnectedError) {
        res.status(401).json({
          error: {
            name: error.name,
            message: error.message,
            server: error.server,
            authUrl: error.authUrl,
          },
        });
        return;
      }
      next(error);
    },
  );

  // Last, so that the handlers above see the error first.
  router.use(reportedErrorHandler());

  return router;
}
