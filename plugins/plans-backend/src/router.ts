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
import {
  ContentReadStore,
  MemoryContentReadStore,
  StoredContent,
} from './ContentReadStore';
import { MUSTER_AUTH_HEADER } from '@giantswarm/backstage-plugin-gs-common';

/** `owner/repo` slug, e.g. `<owner>/<plans-repo>`. */
const REPO_SLUG_PATTERN = /^[\w.-]+\/[\w.-]+$/;

/**
 * Scanning a repo for Epic headers is one GitHub call per plan document;
 * cache the result so the plans page and the roadmap epic view don't
 * re-crawl on every render.
 */
const EPICS_TTL_MS = 5 * 60_000;

/**
 * A branch's tree describes the repository, not the caller, and the plans
 * page asks for it twice per load (the listing and the epic chips): one
 * fetch per repository and ref is shared, in-flight requests included, and
 * kept as long as the frontend keeps its copy fresh.
 */
const TREE_TTL_MS = 60_000;

/**
 * A file read at a ref is one GitHub call through muster, about 3 s, and the
 * Magazine and plan pages read the same files on every load. Each person's
 * reads are kept this long, in a store every backend instance shares: a ref
 * that moves on is seen within this window, by every instance at once.
 */
const CONTENT_TTL_MS = 60_000;

/**
 * How long a stored file read is kept: an expired read is never served, so
 * the plugin's prune task drops reads well past CONTENT_TTL_MS.
 */
export const STORED_CONTENT_RETENTION_MS = 60 * 60_000;

/**
 * How long an instance serves its own copy of a read before it asks the
 * shared store again: two instances whose reads overlapped a change agree on
 * the stored read within this window.
 */
const MEMORY_RECHECK_MS = 5_000;

/**
 * Reads shared per key within `ttlMs`, the concurrent ones included. A failed
 * read is not kept: the next request asks again. Expired entries are dropped
 * on the next miss.
 */
function ttlCache<T>(ttlMs: number) {
  const entries = new Map<string, { expires: number; value: Promise<T> }>();
  return (key: string, read: () => Promise<T>): Promise<T> => {
    const now = Date.now();
    const hit = entries.get(key);
    if (hit && hit.expires > now) {
      return hit.value;
    }
    for (const [cached, entry] of entries) {
      if (entry.expires <= now) {
        entries.delete(cached);
      }
    }
    const value = read();
    entries.set(key, { expires: now + ttlMs, value });
    value.catch(() => {
      if (entries.get(key)?.value === value) {
        entries.delete(key);
      }
    });
    return value;
  };
}

/** Roadmap epic referenced by a plan's `**Epic:** [owner/repo#N](url)` header. */
interface EpicRef {
  owner: string;
  repo: string;
  number: number;
  url: string;
}

/**
 * Parse the Epic header convention out of plan markdown: a line like
 * `**Epic:** [giantswarm/giantswarm#36625](https://github.com/...)`.
 * Accepts an `owner/repo#N` reference or a GitHub issue URL anywhere on
 * that line; the first Epic line wins.
 */
export function parseEpicRef(markdown: string): EpicRef | null {
  const line = markdown.match(/^[ \t]*\*\*Epic:?\*\*:?(.*)$/im)?.[1];
  if (!line) {
    return null;
  }
  const ref = line.match(/([\w.-]+)\/([\w.-]+)#(\d+)/);
  if (ref) {
    const [, owner, repo, number] = ref;
    return {
      owner,
      repo,
      number: parseInt(number, 10),
      url:
        line.match(/\((https?:\/\/[^)\s]+)\)/)?.[1] ??
        `https://github.com/${owner}/${repo}/issues/${number}`,
    };
  }
  const url = line.match(/github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)/);
  if (url) {
    const [, owner, repo, number] = url;
    return {
      owner,
      repo,
      number: parseInt(number, 10),
      url: `https://github.com/${owner}/${repo}/issues/${number}`,
    };
  }
  return null;
}

/**
 * A plan document eligible for Epic parsing: a direct child of a top-level
 * plan folder (one folder per plan by convention, same as the frontend's
 * grouping).
 */
const isPlanDoc = (path: string) => /^[^/]+\/[^/]+\.md$/i.test(path);

/** The added lines of a unified diff, for parsing headers out of PR patches. */
const patchAdditions = (patch: string) =>
  patch
    .split('\n')
    .filter(diffLine => diffLine.startsWith('+'))
    .map(diffLine => diffLine.slice(1))
    .join('\n');

export interface RouterOptions {
  logger: LoggerService;
  config: Config;
  httpAuth: HttpAuthService;
  /** GitHub as the caller, through muster; undefined when unconfigured. */
  github?: MusterServerGateway;
  /**
   * Where each person's file reads are kept. Default: this process's memory,
   * which neither another instance nor a restart sees.
   */
  contentStore?: ContentReadStore;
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

/**
 * A comment as the GitHub MCP server returns it. Issue comments come in
 * GitHub's REST shape (`id`, `user.login`); review-thread comments come from
 * GraphQL with `author` as a login string and no numeric id, which is then
 * read off the `#discussion_r<id>` anchor of `html_url`.
 */
interface GithubComment {
  id?: number;
  user?: { login?: string } | null;
  author?: string | { login?: string } | null;
  body?: string;
  created_at?: string;
  html_url?: string;
  path?: string;
  line?: number | null;
  original_line?: number | null;
  side?: string;
  in_reply_to_id?: number;
}

interface ReviewThread {
  id?: string;
  comments?: GithubComment[];
}

interface ReviewThreadsPage {
  review_threads?: ReviewThread[];
  pageInfo?: { hasNextPage?: boolean; endCursor?: string };
}

const REVIEW_COMMENT_ANCHOR = /#discussion_r(\d+)$/;

function commentId(comment: GithubComment): number | undefined {
  if (typeof comment.id === 'number') {
    return comment.id;
  }
  const anchor = comment.html_url?.match(REVIEW_COMMENT_ANCHOR)?.[1];
  return anchor ? parseInt(anchor, 10) : undefined;
}

function commentAuthor(comment: GithubComment): string | undefined {
  if (comment.user?.login) {
    return comment.user.login;
  }
  if (typeof comment.author === 'string') {
    return comment.author;
  }
  return comment.author?.login ?? undefined;
}

function mapComment(comment: GithubComment) {
  return {
    id: commentId(comment),
    author: commentAuthor(comment),
    body: comment.body ?? '',
    createdAt: comment.created_at,
    htmlUrl: comment.html_url,
  };
}

function mapReviewComment(comment: GithubComment, inReplyTo?: number) {
  return {
    ...mapComment(comment),
    path: comment.path,
    // `line` is null when the diff moved on; fall back to the original line.
    line: comment.line ?? comment.original_line ?? undefined,
    side: comment.side ?? 'RIGHT',
    inReplyTo: comment.in_reply_to_id ?? inReplyTo,
  };
}

/** Flatten review threads into the comment list the frontend renders. */
function flattenReviewThreads(threads: ReviewThread[]) {
  const comments: ReturnType<typeof mapReviewComment>[] = [];
  for (const thread of threads) {
    const [root, ...replies] = thread.comments ?? [];
    if (!root) {
      continue;
    }
    const rootId = commentId(root);
    comments.push(mapReviewComment(root));
    for (const reply of replies) {
      comments.push(mapReviewComment(reply, rootId));
    }
  }
  return comments;
}

/** `git ref` for the GitHub MCP tools; HEAD means the default branch. */
function gitRef(ref: string): string | undefined {
  if (ref === 'HEAD') {
    return undefined;
  }
  if (ref.startsWith('refs/')) {
    return ref;
  }
  // A branch name (PR head) or a tag; branches are what the plans page uses.
  return `refs/heads/${ref}`;
}

interface MagazineConfig {
  repository: string;
  ref: string;
  knowledgeRef: string;
}

/** `plans.magazine`, validated, with its ref defaults; undefined when unset. */
function readMagazineConfig(config: Config): MagazineConfig | undefined {
  const section = config.getOptionalConfig('plans.magazine');
  if (!section) {
    return undefined;
  }
  const repository = section.getString('repository');
  if (!REPO_SLUG_PATTERN.test(repository)) {
    throw new Error(
      `Invalid plans.magazine.repository '${repository}'; expected an owner/repo slug`,
    );
  }
  return {
    repository,
    ref: section.getOptionalString('ref') ?? 'data',
    knowledgeRef: section.getOptionalString('knowledgeRef') ?? 'main',
  };
}

function splitRepo(repo: string): { owner: string; repo: string } {
  const [owner, name] = repo.split('/');
  return { owner, repo: name };
}

export async function createRouter(
  options: RouterOptions,
): Promise<express.Router> {
  const { logger, config, httpAuth, github } = options;
  const contentStore = options.contentStore ?? new MemoryContentReadStore();

  const repositories = (
    config.getOptionalStringArray('plans.repositories') ?? []
  ).map(repo => {
    if (!REPO_SLUG_PATTERN.test(repo)) {
      throw new Error(
        `Invalid plans.repositories entry '${repo}'; expected an owner/repo slug`,
      );
    }
    return repo;
  });

  const magazine = readMagazineConfig(config);

  if (repositories.length === 0) {
    logger.info(
      'No plan repositories configured (set plans.repositories); plans endpoints will return 503.',
    );
  }
  if (!github) {
    logger.info(
      'No muster GitHub server configured (set plans.muster); plans endpoints will return 503.',
    );
  }

  /**
   * Resolve the target repository for a request from `?repo=`. Defaults to
   * the only repository when exactly one is configured. Only configured
   * repositories are accepted -- this keeps the proxy scoped to plan repos
   * instead of being a general GitHub relay.
   */
  const resolveRepo = (req: express.Request): string => {
    const requested = singleQueryValue(req.query.repo, 'repo');
    if (magazine && requested === magazine.repository) {
      throw new InputError(
        `The magazine repository '${requested}' is only readable through /tree and /content.`,
      );
    }
    if (repositories.length === 0) {
      throw new ServiceUnavailableError(
        'No plan repository is configured. Set plans.repositories.',
      );
    }
    if (!requested) {
      if (repositories.length > 1) {
        throw new InputError(
          `repo query parameter is required; configured repositories: ${repositories.join(', ')}`,
        );
      }
      return repositories[0];
    }
    if (!repositories.includes(requested)) {
      throw new InputError(
        `Unknown repository '${requested}'; configured repositories: ${repositories.join(', ')}`,
      );
    }
    return requested;
  };

  /**
   * Repository and ref of a read (`/tree`, `/content`): a plan repository at
   * any ref, or the magazine repository at one of its two configured refs
   * (default: the data ref). The magazine stays a read-only source of two
   * branches, never a general relay to its repository.
   */
  const resolveRead = (req: express.Request): { repo: string; ref: string } => {
    const requested = singleQueryValue(req.query.repo, 'repo');
    const ref = singleQueryValue(req.query.ref, 'ref');
    if (magazine && requested === magazine.repository) {
      const allowed = [magazine.ref, magazine.knowledgeRef];
      if (ref !== undefined && !allowed.includes(ref)) {
        throw new InputError(
          `Unknown ref '${ref}' for the magazine repository; allowed: ${allowed.join(', ')}`,
        );
      }
      return { repo: requested, ref: ref ?? magazine.ref };
    }
    // HEAD resolves to the repository's default branch on the GitHub side.
    return { repo: resolveRepo(req), ref: ref ?? 'HEAD' };
  };

  const gateway = (): MusterServerGateway => {
    if (!github) {
      throw new ServiceUnavailableError(
        'GitHub access through muster is not configured. Set plans.muster.',
      );
    }
    return github;
  };

  /**
   * The caller's muster token: the frontend forwards the user's Dex ID token,
   * the same one the muster plugin sends. muster maps it to the person's
   * GitHub grant; there is no GitHub credential anywhere in the portal.
   */
  const musterToken = (req: express.Request): string => {
    const header = req.headers[MUSTER_AUTH_HEADER];
    const token = Array.isArray(header) ? header[0] : header;
    if (!token) {
      throw new AuthenticationError(
        `Plans requests need the caller's muster token in the ${MUSTER_AUTH_HEADER} header.`,
      );
    }
    return token;
  };

  /** A GitHub session for one request: every call runs as the caller. */
  const githubFor = (req: express.Request) => {
    const gh = gateway();
    const token = musterToken(req);
    const call = <T>(tool: string, args: Record<string, unknown>) =>
      asConnected(gh, gh.server, token, () =>
        gh.call(tool, args, token),
      ) as Promise<T>;
    const callContent = (tool: string, args: Record<string, unknown>) =>
      asConnected(gh, gh.server, token, () =>
        gh.callContent(tool, args, token),
      );
    return { call, callContent, token };
  };

  type GithubSession = ReturnType<typeof githubFor>;

  const listOpenPulls = (gh: GithubSession, repo: string) =>
    gh.call<
      Array<{
        number: number;
        title: string;
        user?: { login?: string } | null;
        draft?: boolean;
        head?: { ref?: string; sha?: string } | null;
        updated_at?: string;
        body?: string | null;
      }>
    >('list_pull_requests', {
      ...splitRepo(repo),
      state: 'open',
      perPage: 100,
    });

  const listPullFiles = (gh: GithubSession, repo: string, pullNumber: number) =>
    gh.call<
      Array<{
        filename: string;
        status: string;
        additions?: number;
        deletions?: number;
        patch?: string;
        previous_filename?: string;
      }>
    >('pull_request_read', {
      method: 'get_files',
      ...splitRepo(repo),
      pullNumber,
      perPage: 100,
    });

  const listReviewThreads = async (
    gh: GithubSession,
    repo: string,
    pullNumber: number,
  ): Promise<ReviewThread[]> => {
    const threads: ReviewThread[] = [];
    let after: string | undefined;
    // A plan review rarely has more than a few dozen threads; the cap only
    // guards against a runaway cursor.
    for (let page = 0; page < 10; page++) {
      const result = await gh.call<ReviewThreadsPage>('pull_request_read', {
        method: 'get_review_comments',
        ...splitRepo(repo),
        pullNumber,
        perPage: 100,
        ...(after && { after }),
      });
      threads.push(...(result.review_threads ?? []));
      if (!result.pageInfo?.hasNextPage || !result.pageInfo.endCursor) {
        break;
      }
      after = result.pageInfo.endCursor;
    }
    return threads;
  };

  /** Fetch a file's UTF-8 content: the resource block of get_file_contents. */
  const getFileContent = async (
    gh: GithubSession,
    repo: string,
    path: string,
    ref: string,
  ): Promise<string> => {
    const content = await gh.callContent('get_file_contents', {
      ...splitRepo(repo),
      path,
      ...(gitRef(ref) && { ref: gitRef(ref) }),
    });
    const resource = content.find(item => item.type === 'resource')?.resource;
    if (resource?.text !== undefined) {
      return resource.text;
    }
    // A directory answers with a listing in the text block; a file always
    // carries its content as a resource.
    const text = content.find(item => item.type === 'text')?.text ?? '';
    if (text.trim().startsWith('[')) {
      throw new InputError(`'${path}' is not a file`);
    }
    throw new Error(`No content returned for ${path}@${ref}`);
  };

  interface TreeEntry {
    path: string;
    type: 'blob' | 'tree';
    size?: number;
  }

  interface RepositoryTree {
    truncated: boolean;
    tree: TreeEntry[];
  }

  /**
   * The recursive tree of a ref in one call: get_repository_tree, from the
   * GitHub MCP server's `git` toolset. GitHub truncates the answer beyond
   * 100,000 entries and says so. Submodule entries (type commit) are left out.
   */
  const fetchTree = async (
    gh: GithubSession,
    repo: string,
    ref: string,
  ): Promise<RepositoryTree> => {
    const result = await gh.call<{
      truncated?: boolean;
      tree?: Array<{ path?: string; type?: string; size?: number }>;
    }>('get_repository_tree', {
      ...splitRepo(repo),
      ...(gitRef(ref) && { tree_sha: gitRef(ref) }),
      recursive: true,
    });
    const tree: TreeEntry[] = [];
    for (const entry of result?.tree ?? []) {
      if (!entry.path) {
        continue;
      }
      if (entry.type === 'tree') {
        tree.push({ path: entry.path, type: 'tree' });
      } else if (entry.type === 'blob') {
        tree.push({ path: entry.path, type: 'blob', size: entry.size });
      }
    }
    return { truncated: Boolean(result?.truncated), tree };
  };

  const treeCache = ttlCache<RepositoryTree>(TREE_TTL_MS);

  /**
   * The tree of a ref, fetched once per repository and ref within
   * TREE_TTL_MS and shared by every caller in that window.
   */
  const getTree = (
    gh: GithubSession,
    repo: string,
    ref: string,
  ): Promise<RepositoryTree> =>
    treeCache(`${repo}@${ref}`, () => fetchTree(gh, repo, ref));

  /**
   * The store answering is no reason to fail a read GitHub answered: a
   * failing store means reads come from GitHub, as on a cold start.
   */
  const orWithoutStore = async <T>(
    what: string,
    operation: () => Promise<T>,
    fallback: T,
  ): Promise<T> => {
    try {
      return await operation();
    } catch (error) {
      logger.warn(`Plans content read store failed to ${what}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      return fallback;
    }
  };

  /**
   * A person's read from the shared store while it is fresh, else from
   * GitHub, then published for every instance. Answers the read that stands
   * in the store: when another instance published a newer read meanwhile,
   * that one, so an older read finishing last is neither stored nor served.
   */
  const readSharedContent = async (
    user: string,
    key: string,
    read: () => Promise<string>,
  ): Promise<StoredContent> => {
    const stored = await orWithoutStore(
      'look up a read',
      () => contentStore.get(user, key),
      undefined,
    );
    if (stored && Date.now() - stored.readAt < CONTENT_TTL_MS) {
      return stored;
    }
    const readAt = Date.now();
    const content = await read();
    return orWithoutStore(
      'keep a read',
      () => contentStore.publish(user, key, { content, readAt }),
      { content, readAt },
    );
  };

  /**
   * The first layer, this instance's copy of each read, in-flight ones
   * included. A copy is served for MEMORY_RECHECK_MS at most, and never past
   * the expiry of the shared read it came from: every instance asks the
   * shared store again, so the read published there, a changed file read
   * anew by any instance included, replaces every instance's copy.
   */
  const contentMemory = new Map<
    string,
    { expires: number; value: Promise<string> }
  >();

  /**
   * A file at a ref, read from GitHub once per person, repository, ref and
   * path within CONTENT_TTL_MS, whichever instance serves the person. Kept
   * per person, since each read runs with the person's own GitHub grant: no
   * one is served a file their grant could not read.
   */
  const getCachedFileContent = async (
    req: express.Request,
    repo: string,
    path: string,
    ref: string,
  ): Promise<string> => {
    const { principal } = await httpAuth.credentials(req, { allow: ['user'] });
    const user = principal.userEntityRef;
    const key = JSON.stringify([repo, ref, path]);
    const id = JSON.stringify([user, key]);
    const now = Date.now();
    const hit = contentMemory.get(id);
    if (hit && hit.expires > now) {
      return hit.value;
    }
    for (const [cached, entry] of contentMemory) {
      if (entry.expires <= now) {
        contentMemory.delete(cached);
      }
    }
    const gh = githubFor(req);
    const read = readSharedContent(user, key, () =>
      getFileContent(gh, repo, path, ref),
    );
    const entry = {
      expires: now + MEMORY_RECHECK_MS,
      value: read.then(({ content }) => content),
    };
    contentMemory.set(id, entry);
    read.then(
      ({ readAt }) => {
        entry.expires = Math.min(
          Date.now() + MEMORY_RECHECK_MS,
          readAt + CONTENT_TTL_MS,
        );
      },
      () => {
        if (contentMemory.get(id) === entry) {
          contentMemory.delete(id);
        }
      },
    );
    return entry.value;
  };

  const parsePullNumber = (raw: string): number => {
    const pullNumber = parseInt(raw, 10);
    if (!Number.isInteger(pullNumber) || pullNumber <= 0) {
      throw new InputError('number must be a positive integer');
    }
    return pullNumber;
  };

  const requireBody = (req: express.Request): string => {
    const body = req.body?.body;
    if (typeof body !== 'string' || body.trim() === '') {
      throw new InputError('body must be a non-empty string');
    }
    return body;
  };

  const router = Router();
  router.use(express.json());

  // All routes serve private-repo content; require a Backstage user.
  router.use(async (req, _res, next) => {
    await httpAuth.credentials(req, { allow: ['user'] });
    next();
  });

  router.get('/repos', (_, res) => {
    res.json({ repositories });
  });

  /**
   * Where the Magazine page reads from: the repository and its data and
   * knowledge refs, or `configured: false`. Served to signed-in users only,
   * so the repository name stays out of the frontend config.
   */
  router.get('/magazine', (_, res) => {
    res.json(
      magazine ? { configured: true, ...magazine } : { configured: false },
    );
  });

  /**
   * Whether the caller's muster session can reach GitHub, and the sign-in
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

  router.get('/pulls', async (req, res) => {
    const repo = resolveRepo(req);
    const pulls = await listOpenPulls(githubFor(req), repo);

    res.json({
      pulls: pulls.map(pull => ({
        number: pull.number,
        title: pull.title,
        author: pull.user?.login,
        draft: Boolean(pull.draft),
        branch: pull.head?.ref,
        updatedAt: pull.updated_at,
        body: pull.body ?? '',
      })),
    });
  });

  router.get('/pulls/:number/files', async (req, res) => {
    const repo = resolveRepo(req);
    const pullNumber = parsePullNumber(req.params.number);
    const files = await listPullFiles(githubFor(req), repo, pullNumber);

    res.json({
      files: files.map(file => ({
        filename: file.filename,
        status: file.status,
        additions: file.additions ?? 0,
        deletions: file.deletions ?? 0,
        patch: file.patch,
        previousFilename: file.previous_filename,
      })),
    });
  });

  // General PR discussion (GitHub issue comments).
  router.get('/pulls/:number/comments', async (req, res) => {
    const repo = resolveRepo(req);
    const pullNumber = parsePullNumber(req.params.number);
    const comments = await githubFor(req).call<GithubComment[]>(
      'pull_request_read',
      {
        method: 'get_comments',
        ...splitRepo(repo),
        pullNumber,
        perPage: 100,
      },
    );

    res.json({ comments: (comments ?? []).map(mapComment) });
  });

  // Written as the caller, so GitHub shows them as the comment's author.
  router.post('/pulls/:number/comments', async (req, res) => {
    const repo = resolveRepo(req);
    const pullNumber = parsePullNumber(req.params.number);
    const body = requireBody(req);
    const created = await githubFor(req).call<GithubComment | string>(
      'add_issue_comment',
      { ...splitRepo(repo), issue_number: pullNumber, body },
    );

    const comment =
      created && typeof created === 'object' && 'body' in created
        ? mapComment(created)
        : { id: undefined, author: undefined, body, createdAt: undefined };
    res.status(201).json({ comment });
  });

  // Inline review comments on changed lines (GitHub pull review comments).
  router.get('/pulls/:number/review-comments', async (req, res) => {
    const repo = resolveRepo(req);
    const pullNumber = parsePullNumber(req.params.number);
    const threads = await listReviewThreads(githubFor(req), repo, pullNumber);

    res.json({ comments: flattenReviewThreads(threads) });
  });

  router.post('/pulls/:number/review-comments', async (req, res) => {
    const repo = resolveRepo(req);
    const pullNumber = parsePullNumber(req.params.number);
    const gh = githubFor(req);
    const body = requireBody(req);
    const target = splitRepo(repo);

    const { path, line, inReplyTo } = req.body ?? {};

    if (inReplyTo !== undefined) {
      if (!Number.isInteger(inReplyTo) || inReplyTo <= 0) {
        throw new InputError('inReplyTo must be a positive integer');
      }
      await gh.call('add_reply_to_pull_request_comment', {
        ...target,
        pullNumber,
        commentId: inReplyTo,
        body,
      });
    } else {
      if (typeof path !== 'string' || path === '') {
        throw new InputError('path must be a non-empty string');
      }
      if (!Number.isInteger(line) || line <= 0) {
        throw new InputError('line must be a positive integer');
      }
      // GitHub's MCP server only writes inline comments through a review:
      // open a pending one, add the comment, submit it as a plain comment.
      // A pending review left over from an interrupted attempt is reused.
      try {
        await gh.call('pull_request_review_write', {
          method: 'create',
          ...target,
          pullNumber,
        });
      } catch (error) {
        if (!/pending review/i.test(String(error))) {
          throw error;
        }
      }
      await gh.call('add_comment_to_pending_review', {
        ...target,
        pullNumber,
        path,
        line,
        side: 'RIGHT',
        subjectType: 'LINE',
        body,
      });
      await gh.call('pull_request_review_write', {
        method: 'submit_pending',
        ...target,
        pullNumber,
        event: 'COMMENT',
      });
    }

    // The write tools return no comment object; read the thread back so the
    // caller gets the created comment with its id.
    const comments = flattenReviewThreads(
      await listReviewThreads(gh, repo, pullNumber),
    );
    const created = [...comments]
      .reverse()
      .find(
        comment =>
          comment.body === body &&
          (inReplyTo !== undefined
            ? comment.inReplyTo === inReplyTo
            : comment.path === path && comment.line === line),
      ) ?? {
      id: undefined,
      author: undefined,
      body,
      createdAt: undefined,
      htmlUrl: undefined,
      path,
      line,
      side: 'RIGHT',
      inReplyTo,
    };

    res.status(201).json({ comment: created });
  });

  router.get('/tree', async (req, res) => {
    const { repo, ref } = resolveRead(req);
    res.json(await getTree(githubFor(req), repo, ref));
  });

  router.get('/content', async (req, res) => {
    const { repo, ref } = resolveRead(req);
    const path = singleQueryValue(req.query.path, 'path');
    if (!path) {
      throw new InputError('path query parameter is required');
    }
    res.json({
      path,
      ref,
      content: await getCachedFileContent(req, repo, path, ref),
    });
  });

  const epicsCache = new Map<string, { expires: number; data: unknown }>();

  /**
   * The epic each plan references, for cross-linking plans with the roadmap
   * board: merged plans scanned on the default branch, proposed plans parsed
   * from their PR diffs. The crawl runs as the requesting caller; the result
   * is cached per repository since it describes the repository, not the
   * caller.
   */
  router.get('/epics', async (req, res) => {
    const repo = resolveRepo(req);
    const hit = epicsCache.get(repo);
    if (hit && hit.expires > Date.now()) {
      res.json(hit.data);
      return;
    }
    const gh = githubFor(req);

    // Merged plans: scan each plan folder's direct-child markdown files
    // (PRD.md first) until one carries an Epic header.
    const { tree } = await getTree(gh, repo, 'HEAD');
    const byFolder = new Map<string, string[]>();
    for (const entry of tree) {
      if (entry.type !== 'blob' || !isPlanDoc(entry.path)) {
        continue;
      }
      const folder = entry.path.slice(0, entry.path.indexOf('/'));
      byFolder.set(folder, [...(byFolder.get(folder) ?? []), entry.path]);
    }
    const docRank = (path: string) =>
      path.toLowerCase().endsWith('/prd.md') ? 0 : 1;
    const merged = (
      await Promise.all(
        [...byFolder.entries()].map(async ([folder, files]) => {
          const candidates = [...files].sort(
            (a, b) => docRank(a) - docRank(b) || a.localeCompare(b),
          );
          for (const path of candidates) {
            const epic = parseEpicRef(
              await getFileContent(gh, repo, path, 'HEAD').catch(() => ''),
            );
            if (epic) {
              return { folder, path, epic };
            }
          }
          return null;
        }),
      )
    ).filter(entry => entry !== null);

    // Proposed plans: the Epic header of a new plan document shows up in
    // the added lines of the PR diff.
    const openPulls = await listOpenPulls(gh, repo);
    const pulls = (
      await Promise.all(
        openPulls.map(async pull => {
          const files = await listPullFiles(gh, repo, pull.number);
          for (const file of files) {
            if (!file.filename || !isPlanDoc(file.filename) || !file.patch) {
              continue;
            }
            const epic = parseEpicRef(patchAdditions(file.patch));
            if (epic) {
              return { number: pull.number, title: pull.title, epic };
            }
          }
          return null;
        }),
      )
    ).filter(entry => entry !== null);

    const data = { merged, pulls };
    epicsCache.set(repo, { expires: Date.now() + EPICS_TTL_MS, data });
    res.json(data);
  });

  // A missing GitHub grant is a 401 that carries the sign-in URL; GitHub's
  // own refusals (no access to the repository, a permission the person's
  // grant lacks) are 403s and a refused pace is a 429, so none of them pages
  // us as a server fault.
  router.use(
    (
      error: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      // Muster could not be reached at all: a 503 with muster's text, never
      // one of GitHub's refusals that the texts below are matched against.
      if (error instanceof MusterUnreachableError) {
        next(error);
        return;
      }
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
      // GitHub refused the pace, not the person: the hosted MCP server answers
      // a burst with 429 at the transport, the REST API's rate limit reads
      // "rate limit exceeded" (a 403 there). Neither is a permission.
      if (
        error instanceof Error &&
        /\b429\b|too many requests|rate limit/i.test(error.message)
      ) {
        res.status(429).json({
          error: { name: 'TooManyRequestsError', message: error.message },
        });
        return;
      }
      if (
        error instanceof Error &&
        /\b403\b|forbidden|resource not accessible/i.test(error.message)
      ) {
        next(new NotAllowedError(error.message));
        return;
      }
      if (error instanceof Error && /\b404\b|not found/i.test(error.message)) {
        next(new NotFoundError(error.message));
        return;
      }
      next(error);
    },
  );

  // Last, so that the handlers above see the error first.
  router.use(reportedErrorHandler());

  return router;
}
