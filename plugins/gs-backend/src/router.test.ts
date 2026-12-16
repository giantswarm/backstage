import {
  LoggerService,
  RootConfigService,
} from '@backstage/backend-plugin-api';
import { mockServices } from '@backstage/backend-test-utils';
import { GithubCredentialsProvider } from '@backstage/integration';
import { JsonObject } from '@backstage/types';
import express from 'express';
import request from 'supertest';
import { MusterServerNotConnectedError } from '@giantswarm/backstage-plugin-gs-node';
import { createRouter } from './router';
import { createSkillPullRequest } from './agentSkills/createSkillPullRequest';

const mockReadSkillSources = jest.fn();
jest.mock('./agentSkills/skillManagerSources', () => ({
  ...jest.requireActual('./agentSkills/skillManagerSources'),
  skillSourcesReader: () => mockReadSkillSources,
}));
// The route's own validation is under test; the GitHub conversation has its
// own suite (createSkillPullRequest.test.ts).
jest.mock('./agentSkills/createSkillPullRequest', () => ({
  ...jest.requireActual('./agentSkills/createSkillPullRequest'),
  createSkillPullRequest: jest.fn(),
}));
// Likewise for discovery: which provider the route picks and what it forwards
// is under test here; each provider has its own suite.
jest.mock('./agentSkills/discoverAgentSkills', () => ({
  ...jest.requireActual('./agentSkills/discoverAgentSkills'),
  discoverAgentSkills: jest.fn(),
}));
jest.mock('./agentSkills/discoverAgentSkillsFromGit', () => ({
  ...jest.requireActual('./agentSkills/discoverAgentSkillsFromGit'),
  discoverAgentSkillsFromGit: jest.fn(),
}));
// The credential/allowlist behaviour has its own suite
// (githubRawContent.test.ts); here only what the route forwards is under test.
jest.mock('./githubRawContent', () => ({
  ...jest.requireActual('./githubRawContent'),
  fetchGitHubRawContent: jest.fn(),
}));
jest.mock('./agentSkills/readSkillContent', () => ({
  ...jest.requireActual('./agentSkills/readSkillContent'),
  readSkillContentFromGitHub: jest.fn(),
  readSkillContentFromGit: jest.fn(),
  listSkillFilesFromGitHub: jest.fn(),
  readSkillFileFromGitHub: jest.fn(),
}));
import {
  discoverAgentSkills,
  GitHubApiError,
} from './agentSkills/discoverAgentSkills';
import { fetchGitHubRawContent } from './githubRawContent';
import {
  listSkillFilesFromGitHub,
  readSkillContentFromGit,
  readSkillContentFromGitHub,
  readSkillFileFromGitHub,
} from './agentSkills/readSkillContent';
import { MAX_INLINE_FILE_BYTES } from './agentSkills/skillFiles';
import {
  discoverAgentSkillsFromGit,
  GitFetchError,
} from './agentSkills/discoverAgentSkillsFromGit';
import {
  containerRegistryServiceRef,
  MimirUnavailableError,
  mimirServiceRef,
} from '@giantswarm/backstage-plugin-gs-node';
import { ManagementClusterVersionsService } from './services/ManagementClusterVersions';
import { FleetAccessService } from './services/FleetAccess';

const containerRegistry = {} as unknown as typeof containerRegistryServiceRef.T;
const mimir = {} as unknown as typeof mimirServiceRef.T;
const githubCredentialsProvider = {} as unknown as GithubCredentialsProvider;
const managementClusterVersions = {
  read: jest.fn(async () => ({
    installations: {
      golem: {
        kubernetes: { state: 'known', version: 'v1.35.8' },
        release: { state: 'known', version: '35.1.1' },
      },
    },
    readInBrowser: ['elsewhere'],
  })),
} as unknown as ManagementClusterVersionsService;
const fleetAccess = {
  read: jest.fn(() => ({
    installations: { golem: { state: 'healthy' } },
    readInBrowser: ['elsewhere'],
  })),
} as unknown as FleetAccessService;

function makeConfig(data: JsonObject): RootConfigService {
  return mockServices.rootConfig({ data });
}

async function buildApp(config: RootConfigService, logger?: LoggerService) {
  const router = await createRouter({
    config,
    containerRegistry,
    mimir,
    githubCredentialsProvider,
    httpAuth: mockServices.httpAuth(),
    managementClusterVersions,
    fleetAccess,
    logger,
  });
  const app = express();
  app.use(router);
  return app;
}

describe('GET /config', () => {
  it('serves the signed-in config in app-config shape, without the secrets next to it', async () => {
    const config = makeConfig({
      gs: {
        authProvider: 'oidc-golem',
        adminGroups: ['admins'],
        installations: {
          golem: {
            pipeline: 'stable',
            providers: ['capa'],
            authProvider: 'oidc',
            oidcTokenProvider: 'oidc-golem',
            clusterTokenAudience: 'golem',
            backendUrl: 'https://golem.example.com',
            baseDomain: 'golem.example.com',
            region: 'eu-central-1',
            mimirEnabled: false,
            apiVersionOverrides: {
              clusters: 'v1beta1',
            },
          },
        },
        clusterTokenBroker: {
          tokenUrl: 'https://muster.golem.example.com/oauth/token',
          clientId: 'portal',
          clientSecret: 'hunter2',
        },
      },
      muster: {
        installations: [
          {
            name: 'golem',
            url: 'https://muster.golem.example.com/mcp',
            authProvider: 'mcp-muster',
          },
        ],
      },
    });

    const app = await buildApp(config);
    const response = await request(app).get('/config');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      gs: {
        adminGroups: ['admins'],
        installations: {
          golem: {
            pipeline: 'stable',
            providers: ['capa'],
            authProvider: 'oidc',
            oidcTokenProvider: 'oidc-golem',
            clusterTokenAudience: 'golem',
            backendUrl: 'https://golem.example.com',
            baseDomain: 'golem.example.com',
            region: 'eu-central-1',
            mimirEnabled: false,
            apiVersionOverrides: {
              clusters: 'v1beta1',
            },
          },
        },
        clusterTokenBroker: {
          tokenUrl: 'https://muster.golem.example.com/oauth/token',
        },
      },
      muster: {
        installations: [{ name: 'golem', authProvider: 'mcp-muster' }],
      },
    });
  });

  it('projects resolved Home routing without endpoint URLs', async () => {
    const config = makeConfig({
      gs: {
        installations: {
          home: {
            baseDomain: 'home.example.com',
            agentPlatform: {
              kagent: { enabled: false },
              muster: { enabled: false },
            },
          },
          derived: { baseDomain: 'derived.example.com' },
          invalid: { baseDomain: 'invalid.example.com' },
        },
      },
      agentPlatform: {
        kagent: {
          installations: {
            home: { apiBaseUrl: 'https://kagent-override.example.com' },
            invalid: { apiBaseUrl: 'relative' },
          },
        },
      },
      muster: {
        installations: [
          { name: 'home', url: 'https://muster-override.example.com/mcp' },
        ],
      },
    });
    const app = await buildApp(config, mockServices.logger.mock());
    const response = await request(app).get('/config').expect(200);
    expect(response.body.homeRouting).toEqual({
      home: { kagent: true, muster: true },
      derived: { kagent: false },
      invalid: { kagent: false },
    });
    expect(response.body.gs.installations.home.agentPlatform).toBeUndefined();
    expect(response.text).not.toContain('override.example.com');
  });

  it('serves an empty object when nothing of the signed-in config is set', async () => {
    const config = makeConfig({ gs: { authProvider: 'oidc-golem' } });

    const app = await buildApp(config);
    const response = await request(app).get('/config');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({});
  });
});

/**
 * The Mimir proxy and versions routes.
 *
 * A local app rather than `buildApp`, because these need a real `mimir` stub
 * or an error handler: in production `httpRouter` supplies the latter, so a
 * bare test app would surface an `InputError` as a 500 and hide the difference
 * between "the caller sent a bad request" and "the route broke".
 */
async function buildAppWithErrors(
  mimirStub: Partial<typeof mimirServiceRef.T>,
) {
  const router = await createRouter({
    config: makeConfig({}),
    containerRegistry,
    mimir: mimirStub as unknown as typeof mimirServiceRef.T,
    githubCredentialsProvider,
    httpAuth: mockServices.httpAuth(),
    managementClusterVersions,
    fleetAccess,
  });
  const app = express();
  app.use(router);
  app.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.status(err.name === 'InputError' ? 400 : 500).json({
        error: { name: err.name, message: err.message },
      });
    },
  );
  return app;
}

describe('GET /mimir/query_range', () => {
  it('passes the whole window through to the service', async () => {
    const queryRange = jest
      .fn()
      .mockResolvedValue({ status: 'success', data: { result: [] } });
    const app = await buildAppWithErrors({ queryRange });

    const response = await request(app)
      .get('/mimir/query_range')
      .query({
        query: 'sum(increase(cost[1d]))',
        installationName: 'golem',
        start: '1754870400',
        end: '1757462400',
        step: '1d',
      })
      .set('X-Mimir-Token', 'tok');

    expect(response.status).toBe(200);
    expect(queryRange).toHaveBeenCalledWith({
      query: 'sum(increase(cost[1d]))',
      installationName: 'golem',
      start: '1754870400',
      end: '1757462400',
      step: '1d',
      oidcToken: 'tok',
    });
  });

  it('answers 400 without the token header', async () => {
    const queryRange = jest.fn();
    const app = await buildAppWithErrors({ queryRange });

    const response = await request(app).get('/mimir/query_range').query({
      query: 'up',
      installationName: 'golem',
      start: '1',
      end: '2',
      step: '1d',
    });

    // 400, not 500: a missing header is the caller's fault, and
    // `MiddlewareFactory.error()` forwards anything >= 500 to Sentry.
    expect(response.status).toBe(400);
    expect(queryRange).not.toHaveBeenCalled();
  });

  it.each(['start', 'end', 'step'])(
    'answers 400 when %s is missing',
    async missing => {
      const queryRange = jest.fn();
      const app = await buildAppWithErrors({ queryRange });

      const params: Record<string, string> = {
        query: 'up',
        installationName: 'golem',
        start: '1',
        end: '2',
        step: '1d',
      };
      delete params[missing];

      const response = await request(app)
        .get('/mimir/query_range')
        .query(params)
        .set('X-Mimir-Token', 'tok');

      expect(response.status).toBe(400);
      expect(queryRange).not.toHaveBeenCalled();
    },
  );

  it('surfaces the service error for an opted-out installation', async () => {
    const queryRange = jest.fn().mockRejectedValue(
      Object.assign(new Error('Mimir is not enabled'), {
        name: 'NotFoundError',
      }),
    );
    const app = await buildAppWithErrors({ queryRange });

    const response = await request(app)
      .get('/mimir/query_range')
      .query({
        query: 'up',
        installationName: 'golem',
        start: '1',
        end: '2',
        step: '1d',
      })
      .set('X-Mimir-Token', 'tok');

    expect(response.body.error.name).toBe('NotFoundError');
  });
});

describe('a Mimir that could not answer', () => {
  const failure = () =>
    new MimirUnavailableError(
      'Mimir could not answer the query for installation "golem" (HTTP 500)',
      {
        reason: 'older_data_unavailable',
        mimirError: 'failed to get store-gateway replication set',
      },
    );

  it.each([
    ['/mimir/query', { query: 'up', installationName: 'golem' }],
    [
      '/mimir/query_range',
      {
        query: 'up',
        installationName: 'golem',
        start: '1',
        end: '2',
        step: '1d',
      },
    ],
  ])(
    '%s answers the 503 itself, with the reason, so the error middleware does not report it again',
    async (path, params) => {
      const app = await buildAppWithErrors({
        query: jest.fn().mockRejectedValue(failure()),
        queryRange: jest.fn().mockRejectedValue(failure()),
      });

      const response = await request(app)
        .get(path)
        .query(params)
        .set('X-Mimir-Token', 'tok');

      // The test app's own error handler stands in for the middleware and
      // would answer 500: a 503 here was answered by the router.
      expect(response.status).toBe(503);
      expect(response.body.error).toEqual({
        name: 'ServiceUnavailableError',
        message:
          'Mimir could not answer the query for installation "golem" (HTTP 500)',
        reason: 'older_data_unavailable',
      });
      // Mimir's own text stays in the warning, out of the browser.
      expect(JSON.stringify(response.body)).not.toContain('store-gateway');
      expect(response.body.response).toEqual({ statusCode: 503 });
    },
  );
});

describe('GET /installations/versions', () => {
  it('serves the management cluster versions read with the forwarded main session', async () => {
    const app = await buildApp(makeConfig({}));

    const response = await request(app)
      .get('/installations/versions')
      .set('gs-subject-token', 'subject');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.installations.golem.release).toEqual({
      state: 'known',
      version: '35.1.1',
    });
    expect(response.body.readInBrowser).toEqual(['elsewhere']);
    expect(managementClusterVersions.read).toHaveBeenCalledWith(
      expect.objectContaining({ principal: expect.anything() }),
      'subject',
    );
  });

  it('refuses a request without the main session', async () => {
    const app = await buildAppWithErrors({});

    const response = await request(app).get('/installations/versions');

    expect(response.status).toBe(400);
  });
});

describe('GET /installations/access', () => {
  it('serves the fleet access checked with the forwarded main session', async () => {
    const app = await buildApp(makeConfig({}));

    const response = await request(app)
      .get('/installations/access')
      .set('gs-subject-token', 'subject');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      installations: { golem: { state: 'healthy' } },
      readInBrowser: ['elsewhere'],
    });
    expect(fleetAccess.read).toHaveBeenCalledWith(
      expect.objectContaining({ principal: expect.anything() }),
      'subject',
    );
  });

  it('refuses a request without the main session', async () => {
    const app = await buildAppWithErrors({});

    const response = await request(app).get('/installations/access');

    expect(response.status).toBe(400);
  });
});

describe('GET /github/raw-content', () => {
  const fetchGitHubRawContentMock = fetchGitHubRawContent as jest.Mock;

  beforeEach(() => {
    fetchGitHubRawContentMock.mockReset();
    fetchGitHubRawContentMock.mockResolvedValue({
      ok: true,
      headers: { get: () => 'text/plain' },
      text: async () => 'file content',
    });
  });

  it('rejects URLs outside raw.githubusercontent.com', async () => {
    const app = await buildAppWithErrors({});

    const response = await request(app)
      .get('/github/raw-content')
      .query({ url: 'https://example.com/giantswarm/repo/main/file' });

    expect(response.status).toBe(400);
    expect(fetchGitHubRawContentMock).not.toHaveBeenCalled();
  });

  it('fetches with the default owner allowlist when none is configured', async () => {
    const app = await buildApp(makeConfig({}));

    const url =
      'https://raw.githubusercontent.com/giantswarm/repo/main/values.yaml';
    const response = await request(app).get('/github/raw-content').query({
      url,
    });

    expect(response.status).toBe(200);
    expect(response.text).toBe('file content');
    expect(fetchGitHubRawContentMock).toHaveBeenCalledWith(
      url,
      githubCredentialsProvider,
      ['giantswarm'],
    );
  });

  it('forwards the configured owner allowlist', async () => {
    const app = await buildApp(
      makeConfig({
        gs: {
          githubRawContent: {
            allowedOwners: ['giantswarm', 'acme-corp'],
          },
        },
      }),
    );

    const url = 'https://raw.githubusercontent.com/acme-corp/repo/main/file';
    await request(app).get('/github/raw-content').query({ url });

    expect(fetchGitHubRawContentMock).toHaveBeenCalledWith(
      url,
      githubCredentialsProvider,
      ['giantswarm', 'acme-corp'],
    );
  });

  it('passes upstream failures through as the upstream status', async () => {
    fetchGitHubRawContentMock.mockResolvedValue({
      ok: false,
      status: 404,
    });
    const app = await buildApp(makeConfig({}));

    const response = await request(app).get('/github/raw-content').query({
      url: 'https://raw.githubusercontent.com/giantswarm/repo/main/nope',
    });

    expect(response.status).toBe(404);
    expect(response.body.error.message).toMatch(/HTTP 404/);
  });
});

describe('GET /agent-skills', () => {
  const COMMIT = 'cb1fb768ba1d1b1e62c6e0b32c39a6b4bd3b58a1';
  const listing = {
    skills: [
      {
        name: 'notes',
        description: 'How to take notes.',
        tags: [],
        repoUrl: 'https://github.com/giantswarm/other-skills',
        path: 'notes',
        ref: 'main',
        commit: COMMIT,
        contentReadable: true,
      },
    ],
    ref: 'main',
    commit: COMMIT,
    truncated: false,
  };
  const discovered = {
    ...listing,
    contents: new Map([['notes', '---\nname: notes\n---\nWrite it down.']]),
  };
  /** What the route answers: the listing, when it was read, not the files. */
  const answered = {
    ...listing,
    // github.com takes pull requests, the lab's git server does not.
    proposable: expect.any(Boolean),
    path: '',
    readAt: expect.any(String),
    stale: false,
  };

  /** An app with a GitHub and a lab-local git skill source configured. */
  async function buildDiscoveryApp() {
    const router = await createRouter({
      config: makeConfig({
        agentPlatform: {
          skills: {
            repositories: [
              'https://github.com/giantswarm/skills',
              'http://gitserver.agent-platform.svc.cluster.local/skills.git',
            ],
          },
        },
      }),
      containerRegistry,
      mimir,
      githubCredentialsProvider,
      httpAuth: mockServices.httpAuth(),
      managementClusterVersions,
      fleetAccess,
    });
    const app = express();
    app.use(router);
    app.use(
      (
        err: Error,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(err.name === 'InputError' ? 400 : 500).json({
          error: { name: err.name, message: err.message },
        });
      },
    );
    return app;
  }

  beforeEach(() => {
    jest.mocked(discoverAgentSkills).mockReset().mockResolvedValue(discovered);
    jest
      .mocked(discoverAgentSkillsFromGit)
      .mockReset()
      .mockResolvedValue(discovered);
  });

  it('sends a configured github.com repository through the GitHub API provider', async () => {
    const app = await buildDiscoveryApp();

    const response = await request(app)
      .get('/agent-skills')
      .query({ repoUrl: 'https://github.com/giantswarm/skills' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(answered);
    expect(discoverAgentSkills).toHaveBeenCalledWith(
      expect.objectContaining({
        repoUrl: 'https://github.com/giantswarm/skills',
      }),
    );
    expect(discoverAgentSkillsFromGit).not.toHaveBeenCalled();
  });

  it('refuses a github.com repository that is not configured (no reads with the portal token)', async () => {
    const app = await buildDiscoveryApp();

    const response = await request(app)
      .get('/agent-skills')
      .query({ repoUrl: 'https://github.com/giantswarm/private-things' });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe(
      'https://github.com/giantswarm/private-things is not one of the configured skill repositories',
    );
    expect(discoverAgentSkills).not.toHaveBeenCalled();
  });

  it('reads the configured URL, not the caller’s spelling of it', async () => {
    const app = await buildDiscoveryApp();

    const response = await request(app)
      .get('/agent-skills')
      .query({ repoUrl: 'https://github.com/GiantSwarm/Skills.git/' });

    expect(response.status).toBe(200);
    expect(discoverAgentSkills).toHaveBeenCalledWith(
      expect.objectContaining({
        repoUrl: 'https://github.com/giantswarm/skills',
      }),
    );
  });

  it.each([
    'https://github.com/%2e%2e/rate_limit?',
    'https://github.com/../rate_limit',
  ])('refuses %p before anything is read', async repoUrl => {
    const app = await buildDiscoveryApp();

    const response = await request(app)
      .get('/agent-skills')
      .query({ repoUrl, ref: 'main' });

    expect(response.status).toBe(400);
    expect(discoverAgentSkills).not.toHaveBeenCalled();
  });

  it('sends a configured non-GitHub repository through the git provider', async () => {
    const app = await buildDiscoveryApp();

    const response = await request(app).get('/agent-skills').query({
      repoUrl: 'http://gitserver.agent-platform.svc.cluster.local/skills.git',
      ref: 'main',
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(answered);
    expect(discoverAgentSkillsFromGit).toHaveBeenCalledWith({
      repoUrl: 'http://gitserver.agent-platform.svc.cluster.local/skills.git',
      ref: 'main',
      signal: expect.any(AbortSignal),
    });
    expect(discoverAgentSkills).not.toHaveBeenCalled();
  });

  it('accepts the configured non-GitHub repository written another way', async () => {
    const app = await buildDiscoveryApp();

    const response = await request(app).get('/agent-skills').query({
      repoUrl: 'http://gitserver.agent-platform.svc.cluster.local/skills/',
    });

    expect(response.status).toBe(200);
    expect(discoverAgentSkillsFromGit).toHaveBeenCalled();
  });

  it('refuses a non-GitHub repository that is not configured (no ad-hoc clones)', async () => {
    const app = await buildDiscoveryApp();

    const response = await request(app)
      .get('/agent-skills')
      .query({ repoUrl: 'http://169.254.169.254/latest/meta-data' });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain(
      'not one of the configured skill repositories',
    );
    expect(discoverAgentSkillsFromGit).not.toHaveBeenCalled();
  });

  it('refuses a non-http(s) URL', async () => {
    const app = await buildDiscoveryApp();

    const response = await request(app)
      .get('/agent-skills')
      .query({ repoUrl: 'ftp://example.com/skills' });

    expect(response.status).toBe(400);
    expect(discoverAgentSkills).not.toHaveBeenCalled();
    expect(discoverAgentSkillsFromGit).not.toHaveBeenCalled();
  });

  it('answers a repeated listing from memory, not from GitHub', async () => {
    const app = await buildDiscoveryApp();
    const query = { repoUrl: 'https://github.com/giantswarm/skills' };

    await request(app).get('/agent-skills').query(query);
    const again = await request(app).get('/agent-skills').query(query);

    expect(again.status).toBe(200);
    expect(again.body).toEqual(answered);
    expect(discoverAgentSkills).toHaveBeenCalledTimes(1);
  });

  it('serves the last listing, marked stale, when GitHub refuses with a rate limit', async () => {
    const start = Date.UTC(2026, 9, 10, 12, 0);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    try {
      const app = await buildDiscoveryApp();
      const query = { repoUrl: 'https://github.com/giantswarm/skills' };
      await request(app).get('/agent-skills').query(query);

      clock.mockReturnValue(start + 60 * 60 * 1000);
      jest
        .mocked(discoverAgentSkills)
        .mockRejectedValue(
          new GitHubApiError(403, 'rate limit used up', { retryAt: undefined }),
        );
      const response = await request(app).get('/agent-skills').query(query);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        ...listing,
        proposable: true,
        path: '',
        readAt: new Date(start).toISOString(),
        stale: true,
      });
      // The revalidation was handed what it can reuse.
      expect(jest.mocked(discoverAgentSkills).mock.calls[1][0]).toEqual(
        expect.objectContaining({
          previous: expect.objectContaining({ commit: COMMIT }),
        }),
      );
    } finally {
      clock.mockRestore();
    }
  });

  it.each([
    ['github.com', 'https://github.com/giantswarm/skills'],
    [
      'generic git',
      'http://gitserver.agent-platform.svc.cluster.local/skills.git',
    ],
  ])(
    'reads an empty ref as the default branch, sharing its listing (%s)',
    async (_, repoUrl) => {
      const app = await buildDiscoveryApp();

      const empty = await request(app)
        .get('/agent-skills')
        .query({ repoUrl, ref: '' });
      const absent = await request(app).get('/agent-skills').query({ repoUrl });

      expect(empty.status).toBe(200);
      expect(absent.body).toEqual(empty.body);
      const provider = repoUrl.startsWith('https://github.com/')
        ? discoverAgentSkills
        : discoverAgentSkillsFromGit;
      // One upstream read for both, and '' never reaches the provider.
      expect(provider).toHaveBeenCalledTimes(1);
      expect(jest.mocked(provider).mock.calls[0][0].ref).toBeUndefined();
    },
  );

  it("forwards the git provider's refusal with its upstream status", async () => {
    jest
      .mocked(discoverAgentSkillsFromGit)
      .mockRejectedValue(
        new GitFetchError(502, 'Could not fetch the repository over git'),
      );
    const app = await buildDiscoveryApp();

    const response = await request(app).get('/agent-skills').query({
      repoUrl: 'http://gitserver.agent-platform.svc.cluster.local/skills.git',
    });

    expect(response.status).toBe(502);
    expect(response.body.error.message).toBe(
      'Failed to discover skills: Could not fetch the repository over git',
    );
  });
});

describe('GET /agent-skills/content', () => {
  const COMMIT = 'cb1fb768ba1d1b1e62c6e0b32c39a6b4bd3b58a1';
  const GIT_REPO =
    'http://gitserver.agent-platform.svc.cluster.local/skills.git';
  const content = {
    repoUrl: 'https://github.com/giantswarm/skills',
    path: 'notes',
    commit: COMMIT,
    name: 'notes',
    description: 'How to take notes.',
    tags: [],
    instructions: 'Write things down.',
  };

  async function buildContentApp() {
    const router = await createRouter({
      config: makeConfig({
        agentPlatform: {
          skills: {
            repositories: ['https://github.com/giantswarm/skills', GIT_REPO],
          },
        },
      }),
      containerRegistry,
      mimir,
      githubCredentialsProvider,
      httpAuth: mockServices.httpAuth(),
      managementClusterVersions,
      fleetAccess,
    });
    const app = express();
    app.use(router);
    app.use(
      (
        err: Error,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(err.name === 'InputError' ? 400 : 500).json({
          error: { name: err.name, message: err.message },
        });
      },
    );
    return app;
  }

  const notesFiles = {
    files: [
      { path: 'SKILL.md', size: 60, sha: 's1' },
      { path: 'references/x.md', size: 4, sha: 's2' },
    ],
    truncated: false,
    total: 2,
  };
  /** A generic-git read of GIT_REPO at COMMIT with one root skill. */
  const gitSnapshot = {
    skills: [
      {
        name: 'skills',
        description: 'Root skill.',
        tags: [],
        repoUrl: GIT_REPO,
        path: '',
        ref: 'main',
        commit: COMMIT,
        contentReadable: true,
        fileCount: 2,
      },
    ],
    ref: 'main',
    commit: COMMIT,
    truncated: false,
    contents: new Map([
      ['', '---\nname: skills\ndescription: Root skill.\n---\nDo it.'],
    ]),
    files: new Map([['', notesFiles]]),
    fileContents: new Map([['references/x.md', Buffer.from('text')]]),
  };

  beforeEach(() => {
    jest
      .mocked(readSkillContentFromGitHub)
      .mockReset()
      .mockResolvedValue(content);
    jest.mocked(readSkillContentFromGit).mockReset().mockResolvedValue(content);
    jest
      .mocked(listSkillFilesFromGitHub)
      .mockReset()
      .mockResolvedValue(new Map([['notes', notesFiles]]));
    jest
      .mocked(discoverAgentSkillsFromGit)
      .mockReset()
      .mockResolvedValue(gitSnapshot);
  });

  it('reads a configured github.com skill through the GitHub provider', async () => {
    const app = await buildContentApp();

    const response = await request(app).get('/agent-skills/content').query({
      repoUrl: 'https://github.com/GiantSwarm/skills.git',
      path: 'notes',
      commit: COMMIT,
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...content,
      files: notesFiles.files,
      filesTruncated: false,
    });
    // The configured URL is read, whatever the caller's spelling of it.
    expect(readSkillContentFromGitHub).toHaveBeenCalledWith({
      repoUrl: 'https://github.com/giantswarm/skills',
      path: 'notes',
      commit: COMMIT,
      githubCredentialsProvider,
      signal: expect.any(AbortSignal),
    });
    // The files of a commit no listing covers: one tree read, remembered.
    expect(listSkillFilesFromGitHub).toHaveBeenCalledWith({
      repoUrl: 'https://github.com/giantswarm/skills',
      commit: COMMIT,
      githubCredentialsProvider,
      signal: expect.any(AbortSignal),
    });
    await request(app).get('/agent-skills/content').query({
      repoUrl: 'https://github.com/giantswarm/skills',
      path: 'notes',
      commit: COMMIT,
    });
    expect(listSkillFilesFromGitHub).toHaveBeenCalledTimes(1);
    expect(discoverAgentSkillsFromGit).not.toHaveBeenCalled();
  });

  it('still answers the content when the file list cannot be read', async () => {
    jest
      .mocked(listSkillFilesFromGitHub)
      .mockRejectedValue(new GitHubApiError(429, 'rate limit'));
    const app = await buildContentApp();

    const response = await request(app).get('/agent-skills/content').query({
      repoUrl: 'https://github.com/giantswarm/skills',
      path: 'notes',
      commit: COMMIT,
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(content);
  });

  it('reads a configured non-GitHub skill with its files from one clone at the commit, root path by default', async () => {
    const app = await buildContentApp();

    const response = await request(app)
      .get('/agent-skills/content')
      .query({ repoUrl: GIT_REPO, commit: COMMIT, ref: 'main' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      repoUrl: GIT_REPO,
      path: '',
      commit: COMMIT,
      name: 'skills',
      description: 'Root skill.',
      tags: [],
      instructions: 'Do it.',
      files: notesFiles.files,
      filesTruncated: false,
    });
    expect(discoverAgentSkillsFromGit).toHaveBeenCalledWith({
      repoUrl: GIT_REPO,
      ref: 'main',
      commit: COMMIT,
      signal: expect.any(AbortSignal),
    });
    expect(readSkillContentFromGit).not.toHaveBeenCalled();

    // Remembered: neither the content nor a file clones again.
    await request(app)
      .get('/agent-skills/content')
      .query({ repoUrl: GIT_REPO, commit: COMMIT, ref: 'main' });
    const file = await request(app)
      .get('/agent-skills/content/file')
      .query({ repoUrl: GIT_REPO, commit: COMMIT, file: 'references/x.md' });
    expect(file.body.content).toBe('text');
    expect(discoverAgentSkillsFromGit).toHaveBeenCalledTimes(1);
  });

  it('opens a listed skill whose directory has a space or a non-ASCII letter', async () => {
    jest.mocked(discoverAgentSkillsFromGit).mockResolvedValue({
      ...gitSnapshot,
      contents: new Map([
        ['ops/Incident Review', '---\nname: Incident review\n---\nAct.'],
        ['skills/über', '---\nname: über\n---\nMehr.'],
      ]),
      files: new Map([
        ['ops/Incident Review', notesFiles],
        ['skills/über', notesFiles],
      ]),
      fileContents: new Map([
        ['ops/Incident Review/references/x.md', Buffer.from('text')],
      ]),
    });
    const app = await buildContentApp();

    for (const path of ['ops/Incident Review', 'skills/über']) {
      const response = await request(app)
        .get('/agent-skills/content')
        .query({ repoUrl: GIT_REPO, path, commit: COMMIT, ref: 'main' });
      expect(response.status).toBe(200);
      expect(response.body.path).toBe(path);
    }
    const file = await request(app).get('/agent-skills/content/file').query({
      repoUrl: GIT_REPO,
      path: 'ops/Incident Review',
      commit: COMMIT,
      file: 'references/x.md',
    });
    expect(file.status).toBe(200);
    expect(file.body.content).toBe('text');
  });

  it.each(['a/../b', 'a\\b', '/abs'])(
    'still refuses %p as a skill directory',
    async path => {
      const app = await buildContentApp();

      const response = await request(app)
        .get('/agent-skills/content')
        .query({ repoUrl: GIT_REPO, path, commit: COMMIT });

      expect(response.status).toBe(400);
      expect(discoverAgentSkillsFromGit).not.toHaveBeenCalled();
    },
  );

  it('reads an empty ref as the default branch, as no ref', async () => {
    const app = await buildContentApp();

    const response = await request(app)
      .get('/agent-skills/content')
      .query({ repoUrl: GIT_REPO, commit: COMMIT, ref: '' });

    expect(response.status).toBe(200);
    expect(
      jest.mocked(discoverAgentSkillsFromGit).mock.calls[0][0].ref,
    ).toBeUndefined();
  });

  it('answers 404 for a generic-git directory without a SKILL.md at the commit', async () => {
    const app = await buildContentApp();

    const response = await request(app)
      .get('/agent-skills/content')
      .query({ repoUrl: GIT_REPO, path: 'nothing-here', commit: COMMIT });

    expect(response.status).toBe(404);
    expect(response.body.error.message).toContain(
      'nothing-here/SKILL.md was not found',
    );
  });

  it.each([
    [
      'an unconfigured github.com repository',
      { repoUrl: 'https://github.com/evil/repo', commit: COMMIT },
    ],
    [
      'an unconfigured git host',
      { repoUrl: 'http://169.254.169.254/latest', commit: COMMIT },
    ],
    [
      'a path leaving the repository',
      {
        repoUrl: 'https://github.com/giantswarm/skills',
        path: '../etc',
        commit: COMMIT,
      },
    ],
    [
      'a ref instead of a commit',
      { repoUrl: 'https://github.com/giantswarm/skills', commit: 'main' },
    ],
  ])('refuses %s', async (_, query) => {
    const app = await buildContentApp();

    const response = await request(app)
      .get('/agent-skills/content')
      .query(query);

    expect(response.status).toBe(400);
    expect(readSkillContentFromGitHub).not.toHaveBeenCalled();
    expect(readSkillContentFromGit).not.toHaveBeenCalled();
  });

  it('answers a SKILL.md the listing already read from memory, without reading it again', async () => {
    jest
      .mocked(discoverAgentSkills)
      .mockReset()
      .mockResolvedValue({
        skills: [
          {
            name: 'notes',
            description: 'How to take notes.',
            tags: [],
            repoUrl: 'https://github.com/giantswarm/skills',
            path: 'notes',
            ref: 'main',
            commit: COMMIT,
            contentReadable: true,
          },
        ],
        ref: 'main',
        commit: COMMIT,
        truncated: false,
        contents: new Map([
          [
            'notes',
            '---\nname: notes\ndescription: How to take notes.\n---\n\nWrite things down.\n',
          ],
        ]),
        files: new Map([['notes', { ...notesFiles, truncated: true }]]),
      });
    const app = await buildContentApp();
    await request(app)
      .get('/agent-skills')
      .query({ repoUrl: 'https://github.com/giantswarm/skills' });

    const response = await request(app).get('/agent-skills/content').query({
      repoUrl: 'https://github.com/GiantSwarm/skills.git',
      path: 'notes',
      commit: COMMIT,
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...content,
      files: notesFiles.files,
      filesTruncated: true,
    });
    expect(readSkillContentFromGitHub).not.toHaveBeenCalled();
    expect(listSkillFilesFromGitHub).not.toHaveBeenCalled();
  });

  it('answers a path missing from a known commit with 404, without reading upstream', async () => {
    const app = await buildContentApp();
    // One read of the commit (content plus one tree read) remembers its skills.
    await request(app).get('/agent-skills/content').query({
      repoUrl: 'https://github.com/giantswarm/skills',
      path: 'notes',
      commit: COMMIT,
    });
    await request(app)
      .get('/agent-skills/content')
      .query({ repoUrl: GIT_REPO, commit: COMMIT });
    jest.mocked(readSkillContentFromGitHub).mockClear();
    jest.mocked(listSkillFilesFromGitHub).mockClear();
    jest.mocked(discoverAgentSkillsFromGit).mockClear();

    for (const repoUrl of ['https://github.com/giantswarm/skills', GIT_REPO]) {
      for (const path of ['nope', 'nope', 'other']) {
        const response = await request(app)
          .get('/agent-skills/content')
          .query({ repoUrl, path, commit: COMMIT });
        expect(response.status).toBe(404);
        expect(response.body.error.message).toContain(
          `${path}/SKILL.md was not found`,
        );
      }
    }

    expect(readSkillContentFromGitHub).not.toHaveBeenCalled();
    expect(listSkillFilesFromGitHub).not.toHaveBeenCalled();
    expect(discoverAgentSkillsFromGit).not.toHaveBeenCalled();
  });

  it('still reads a path missing from a capped GitHub tree upstream', async () => {
    jest
      .mocked(listSkillFilesFromGitHub)
      .mockResolvedValue(
        new Map([['notes', { ...notesFiles, truncated: true }]]),
      );
    const app = await buildContentApp();
    await request(app).get('/agent-skills/content').query({
      repoUrl: 'https://github.com/giantswarm/skills',
      path: 'notes',
      commit: COMMIT,
    });
    jest.mocked(readSkillContentFromGitHub).mockClear();

    const response = await request(app).get('/agent-skills/content').query({
      repoUrl: 'https://github.com/giantswarm/skills',
      path: 'beyond-the-cap',
      commit: COMMIT,
    });

    expect(response.status).toBe(200);
    expect(readSkillContentFromGitHub).toHaveBeenCalledTimes(1);
  });

  it("forwards a provider's refusal with its upstream status", async () => {
    jest
      .mocked(discoverAgentSkillsFromGit)
      .mockRejectedValue(
        new GitFetchError(409, 'main has moved on; reload the skill.'),
      );
    const app = await buildContentApp();

    const response = await request(app)
      .get('/agent-skills/content')
      .query({ repoUrl: GIT_REPO, commit: COMMIT });

    expect(response.status).toBe(409);
    expect(response.body.error.message).toBe(
      'Failed to read the skill: main has moved on; reload the skill.',
    );
  });
});

describe('GET /agent-skills/content/file', () => {
  const COMMIT = 'cb1fb768ba1d1b1e62c6e0b32c39a6b4bd3b58a1';
  const REPO = 'https://github.com/giantswarm/skills';
  const GIT_REPO =
    'http://gitserver.agent-platform.svc.cluster.local/skills.git';
  const opsFiles = {
    files: [
      { path: 'SKILL.md', size: 40, sha: 's1' },
      { path: 'assets/logo.png', size: 900, sha: 's2' },
      { path: 'data/huge.csv', size: MAX_INLINE_FILE_BYTES + 1, sha: 's3' },
      { path: 'data/packed.dat', size: 3, sha: 's4' },
      { path: 'references/runbook.md', size: 10, sha: 's5' },
    ],
    truncated: false,
    total: 5,
  };
  const triageFiles = {
    files: [{ path: 'SKILL.md', size: 20, sha: 't1' }],
    truncated: false,
    total: 1,
  };
  const skill = (repoUrl: string, path: string) => ({
    name: path,
    description: '',
    tags: [],
    repoUrl,
    path,
    ref: 'main',
    commit: COMMIT,
    contentReadable: true,
  });
  const listing = (repoUrl: string) => ({
    skills: [skill(repoUrl, 'ops'), skill(repoUrl, 'ops/triage')],
    ref: 'main',
    commit: COMMIT,
    truncated: false,
    contents: new Map([
      ['ops', '---\nname: ops\n---\n'],
      ['ops/triage', '---\nname: triage\n---\n'],
    ]),
    files: new Map([
      ['ops', opsFiles],
      ['ops/triage', triageFiles],
    ]),
  });

  async function buildFileApp() {
    const router = await createRouter({
      config: makeConfig({
        agentPlatform: { skills: { repositories: [REPO, GIT_REPO] } },
      }),
      containerRegistry,
      mimir,
      githubCredentialsProvider,
      httpAuth: mockServices.httpAuth(),
      managementClusterVersions,
      fleetAccess,
    });
    const app = express();
    app.use(router);
    app.use(
      (
        err: Error,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(err.name === 'InputError' ? 400 : 500).json({
          error: { name: err.name, message: err.message },
        });
      },
    );
    return app;
  }

  /** An app whose discovery cache holds the GitHub listing at COMMIT. */
  async function listedApp() {
    const app = await buildFileApp();
    await request(app).get('/agent-skills').query({ repoUrl: REPO });
    return app;
  }

  const fileQuery = (file: string, extra: Record<string, string> = {}) => ({
    repoUrl: REPO,
    path: 'ops',
    commit: COMMIT,
    file,
    ...extra,
  });

  beforeEach(() => {
    jest
      .mocked(discoverAgentSkills)
      .mockReset()
      .mockResolvedValue(listing(REPO));
    jest
      .mocked(discoverAgentSkillsFromGit)
      .mockReset()
      .mockResolvedValue(listing(GIT_REPO));
    jest
      .mocked(readSkillFileFromGitHub)
      .mockReset()
      .mockResolvedValue(Buffer.from('# Runbook\n'));
    jest
      .mocked(listSkillFilesFromGitHub)
      .mockReset()
      .mockResolvedValue(
        new Map([
          ['ops', opsFiles],
          ['ops/triage', triageFiles],
        ]),
      );
  });

  it('answers a listed text file inline, immutably cached, and reads it upstream once', async () => {
    const app = await listedApp();

    const response = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('references/runbook.md'));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      path: 'references/runbook.md',
      size: 10,
      sha: 's5',
      binary: false,
      truncated: false,
      content: '# Runbook\n',
    });
    expect(response.headers['cache-control']).toBe(
      'private, max-age=86400, immutable',
    );
    expect(readSkillFileFromGitHub).toHaveBeenCalledWith({
      repoUrl: REPO,
      filePath: 'ops/references/runbook.md',
      commit: COMMIT,
      githubCredentialsProvider,
      signal: expect.any(AbortSignal),
    });

    const again = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('references/runbook.md'));
    expect(again.body.content).toBe('# Runbook\n');
    expect(readSkillFileFromGitHub).toHaveBeenCalledTimes(1);
    expect(listSkillFilesFromGitHub).not.toHaveBeenCalled();
  });

  it.each([
    ['a file the skill does not have', 'references/missing.md'],
    // A nested skill's file is that skill's, not its parent's.
    ['a file of a nested skill', 'triage/SKILL.md'],
  ])('answers 404 for %s, without reading anything', async (_, file) => {
    const app = await listedApp();

    const response = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery(file));

    expect(response.status).toBe(404);
    expect(response.body.error.message).toContain(
      `${file} is not a file of the skill at ops`,
    );
    expect(readSkillFileFromGitHub).not.toHaveBeenCalled();
  });

  it.each([
    ['a parent segment', '../README.md'],
    ['a parent segment further in', 'references/../../other/SKILL.md'],
    ['an absolute path', '/etc/passwd'],
    ['a current-directory segment', './SKILL.md'],
    ['an empty segment', 'references//runbook.md'],
    ['a backslash', '..\\secrets'],
    ['an empty file', ''],
  ])('refuses %s as invalid input', async (_, file) => {
    const app = await listedApp();

    const response = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery(file));

    expect(response.status).toBe(400);
    expect(readSkillFileFromGitHub).not.toHaveBeenCalled();
  });

  it.each([
    ['an unconfigured repository', { repoUrl: 'https://github.com/evil/repo' }],
    ['a skill path leaving the repository', { path: '../etc' }],
    ['a ref instead of a commit', { commit: 'main' }],
  ])('refuses %s, like /content', async (_, extra) => {
    const app = await listedApp();

    const response = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('SKILL.md', extra));

    expect(response.status).toBe(400);
    expect(readSkillFileFromGitHub).not.toHaveBeenCalled();
  });

  it('answers a binary-named file and an oversize one from the listing, without reading them', async () => {
    const app = await listedApp();

    const image = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('assets/logo.png'));
    const huge = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('data/huge.csv'));

    expect(image.status).toBe(200);
    expect(image.body).toEqual({
      path: 'assets/logo.png',
      size: 900,
      sha: 's2',
      binary: true,
      truncated: false,
    });
    expect(huge.status).toBe(200);
    expect(huge.body).toEqual({
      path: 'data/huge.csv',
      size: MAX_INLINE_FILE_BYTES + 1,
      sha: 's3',
      binary: false,
      truncated: true,
    });
    expect(huge.headers['cache-control']).toContain('immutable');
    expect(readSkillFileFromGitHub).not.toHaveBeenCalled();
  });

  it('answers a file whose bytes look binary without content', async () => {
    jest
      .mocked(readSkillFileFromGitHub)
      .mockResolvedValue(Buffer.from([0x50, 0x00, 0x01]));
    const app = await listedApp();

    const response = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('data/packed.dat'));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      path: 'data/packed.dat',
      size: 3,
      sha: 's4',
      binary: true,
      truncated: false,
    });
  });

  it('lists the files of a commit no listing covers with one tree read', async () => {
    const app = await buildFileApp();

    const response = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('references/runbook.md'));

    expect(response.status).toBe(200);
    expect(listSkillFilesFromGitHub).toHaveBeenCalledWith({
      repoUrl: REPO,
      commit: COMMIT,
      githubCredentialsProvider,
      signal: expect.any(AbortSignal),
    });
    // Remembered for the next file.
    await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('SKILL.md'));
    expect(listSkillFilesFromGitHub).toHaveBeenCalledTimes(1);
  });

  it('answers 404 for a directory that is no skill at the commit', async () => {
    const app = await listedApp();

    const response = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('SKILL.md', { path: 'docs' }));

    expect(response.status).toBe(404);
    expect(response.body.error.message).toContain('There is no skill at docs');
  });

  it('answers a missing skill at a known commit from memory, however often it is asked for', async () => {
    const listed = await listedApp();
    const pinned = await buildFileApp();
    // A commit no listing covers: one tree read remembers its file lists.
    await request(pinned)
      .get('/agent-skills/content/file')
      .query(fileQuery('SKILL.md'));
    jest.mocked(listSkillFilesFromGitHub).mockClear();
    jest.mocked(readSkillFileFromGitHub).mockClear();

    for (const app of [listed, pinned]) {
      for (const path of ['nope', 'nope', 'other']) {
        const response = await request(app)
          .get('/agent-skills/content/file')
          .query(fileQuery('SKILL.md', { path }));
        expect(response.status).toBe(404);
      }
    }

    expect(listSkillFilesFromGitHub).not.toHaveBeenCalled();
    expect(readSkillFileFromGitHub).not.toHaveBeenCalled();
  });

  it('answers a missing skill at a known generic-git commit without another clone', async () => {
    const app = await buildFileApp();
    await request(app).get('/agent-skills').query({ repoUrl: GIT_REPO });

    for (const path of ['nope', 'nope', 'other']) {
      const response = await request(app)
        .get('/agent-skills/content/file')
        .query({ ...fileQuery('SKILL.md', { path }), repoUrl: GIT_REPO });
      expect(response.status).toBe(404);
    }

    expect(discoverAgentSkillsFromGit).toHaveBeenCalledTimes(1);
  });

  it("forwards GitHub's refusal with its upstream status", async () => {
    jest
      .mocked(readSkillFileFromGitHub)
      .mockRejectedValue(new GitHubApiError(429, 'rate limit used up'));
    const app = await listedApp();

    const response = await request(app)
      .get('/agent-skills/content/file')
      .query(fileQuery('references/runbook.md'));

    expect(response.status).toBe(429);
    expect(response.body.error.message).toBe(
      'Failed to read the skill file: rate limit used up',
    );
    expect(response.headers['cache-control']).toBeUndefined();
  });

  describe('generic git', () => {
    const gitQuery = (file: string) => ({
      repoUrl: GIT_REPO,
      path: 'ops',
      commit: COMMIT,
      ref: 'main',
      file,
    });

    it('answers from what the listing’s checkout scan kept, without another clone', async () => {
      jest.mocked(discoverAgentSkillsFromGit).mockResolvedValue({
        ...listing(GIT_REPO),
        fileContents: new Map([
          ['ops/references/runbook.md', Buffer.from('from the scan')],
        ]),
      });
      const app = await buildFileApp();
      await request(app).get('/agent-skills').query({ repoUrl: GIT_REPO });

      const response = await request(app)
        .get('/agent-skills/content/file')
        .query(gitQuery('references/runbook.md'));

      expect(response.status).toBe(200);
      expect(response.body.content).toBe('from the scan');
      expect(discoverAgentSkillsFromGit).toHaveBeenCalledTimes(1);
    });

    it('shares one clone between the content and any file read at one commit', async () => {
      let finish!: () => void;
      jest.mocked(discoverAgentSkillsFromGit).mockImplementation(async () => {
        await new Promise<void>(resolve => {
          finish = resolve;
        });
        return {
          ...listing(GIT_REPO),
          fileContents: new Map([
            ['ops/references/runbook.md', Buffer.from('cloned')],
            ['ops/data/packed.dat', Buffer.from('abc')],
          ]),
        };
      });
      const app = await buildFileApp();

      const reads = Promise.all([
        request(app).get('/agent-skills/content').query({
          repoUrl: GIT_REPO,
          path: 'ops',
          commit: COMMIT,
          ref: 'main',
        }),
        request(app)
          .get('/agent-skills/content/file')
          .query(gitQuery('references/runbook.md')),
        request(app)
          .get('/agent-skills/content/file')
          .query(gitQuery('data/packed.dat')),
      ]);
      for (let i = 0; i < 50 && !finish; i++) {
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      // Let every request reach the guard before the clone settles.
      await new Promise(resolve => setTimeout(resolve, 20));
      finish();
      const [content, runbook, packed] = await reads;

      expect(content.status).toBe(200);
      expect(runbook.body.content).toBe('cloned');
      expect(packed.body.content).toBe('abc');
      expect(discoverAgentSkillsFromGit).toHaveBeenCalledTimes(1);
    });

    it('reads once more, for its file, when the shared clone kept no bytes of it', async () => {
      // The shared clone ran for runbook.md and spent its budget elsewhere.
      jest
        .mocked(discoverAgentSkillsFromGit)
        .mockImplementation(async ({ mustRead }) => ({
          ...listing(GIT_REPO),
          fileContents: new Map([
            [mustRead ?? '', Buffer.from(`kept ${mustRead}`)],
          ]),
        }));
      const app = await buildFileApp();

      const [runbook, packed] = await Promise.all([
        request(app)
          .get('/agent-skills/content/file')
          .query(gitQuery('references/runbook.md')),
        request(app)
          .get('/agent-skills/content/file')
          .query(gitQuery('data/packed.dat')),
      ]);

      expect(runbook.body.content).toBe('kept ops/references/runbook.md');
      expect(packed.body.content).toBe('kept ops/data/packed.dat');
      expect(
        jest
          .mocked(discoverAgentSkillsFromGit)
          .mock.calls.map(([options]) => options.mustRead)
          .sort(),
      ).toEqual(['ops/data/packed.dat', 'ops/references/runbook.md']);
    });

    it('clones once at the commit on a miss, keeping the asked-for file, and answers from memory after', async () => {
      jest.mocked(discoverAgentSkillsFromGit).mockResolvedValue({
        ...listing(GIT_REPO),
        fileContents: new Map([
          ['ops/references/runbook.md', Buffer.from('cloned')],
          ['ops/data/packed.dat', Buffer.from('abc')],
        ]),
      });
      const app = await buildFileApp();

      const first = await request(app)
        .get('/agent-skills/content/file')
        .query(gitQuery('references/runbook.md'));
      const second = await request(app)
        .get('/agent-skills/content/file')
        .query(gitQuery('data/packed.dat'));

      expect(first.body.content).toBe('cloned');
      expect(second.body.content).toBe('abc');
      expect(discoverAgentSkillsFromGit).toHaveBeenCalledTimes(1);
      expect(discoverAgentSkillsFromGit).toHaveBeenCalledWith({
        repoUrl: GIT_REPO,
        ref: 'main',
        commit: COMMIT,
        mustRead: 'ops/references/runbook.md',
        signal: expect.any(AbortSignal),
      });
      expect(readSkillFileFromGitHub).not.toHaveBeenCalled();
    });

    it('forwards a branch that moved on as 409', async () => {
      jest
        .mocked(discoverAgentSkillsFromGit)
        .mockRejectedValue(
          new GitFetchError(409, 'main has moved on; reload the skill.'),
        );
      const app = await buildFileApp();

      const response = await request(app)
        .get('/agent-skills/content/file')
        .query(gitQuery('SKILL.md'));

      expect(response.status).toBe(409);
      expect(response.body.error.message).toBe(
        'Failed to read the skill file: main has moved on; reload the skill.',
      );
    });

    it('answers a commit that moved on again from memory, without another clone', async () => {
      jest
        .mocked(discoverAgentSkillsFromGit)
        .mockRejectedValue(
          new GitFetchError(409, 'main has moved on; reload the skill.'),
        );
      const app = await buildFileApp();

      await request(app)
        .get('/agent-skills/content/file')
        .query(gitQuery('SKILL.md'));
      const again = await request(app)
        .get('/agent-skills/content/file')
        .query(gitQuery('SKILL.md'));
      const viaContent = await request(app)
        .get('/agent-skills/content')
        .query({ repoUrl: GIT_REPO, path: 'ops', commit: COMMIT, ref: 'main' });

      expect(again.status).toBe(409);
      expect(viaContent.status).toBe(409);
      // `/content` shares the clone key (no file in it): the 409 remembered
      // for the file viewer answers it too.
      expect(discoverAgentSkillsFromGit).toHaveBeenCalledTimes(1);
    });

    it('runs at most two clones at once, however many commits are asked for', async () => {
      let running = 0;
      let peak = 0;
      jest.mocked(discoverAgentSkillsFromGit).mockImplementation(async () => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise(resolve => setTimeout(resolve, 20));
        running -= 1;
        throw new GitFetchError(409, 'moved on');
      });
      const app = await buildFileApp();

      const responses = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          request(app)
            .get('/agent-skills/content/file')
            .query({
              ...gitQuery('SKILL.md'),
              commit: String(i).repeat(40),
            }),
        ),
      );

      expect(responses.map(r => r.status)).toEqual(Array(6).fill(409));
      expect(discoverAgentSkillsFromGit).toHaveBeenCalledTimes(6);
      expect(peak).toBe(2);
    });
  });

  it('answers a commit GitHub does not have from memory, without another tree read', async () => {
    jest
      .mocked(listSkillFilesFromGitHub)
      .mockRejectedValue(new GitHubApiError(404, 'Not Found'));
    const app = await buildFileApp();
    const query = fileQuery('SKILL.md', { commit: 'f'.repeat(40) });

    const first = await request(app)
      .get('/agent-skills/content/file')
      .query(query);
    const second = await request(app)
      .get('/agent-skills/content/file')
      .query(query);

    expect(first.status).toBe(404);
    expect(second.status).toBe(404);
    expect(listSkillFilesFromGitHub).toHaveBeenCalledTimes(1);
  });
});

describe('POST /agent-skills/pull-request', () => {
  const opened = {
    pullRequestUrl: 'https://github.com/giantswarm/skills/pull/7',
    number: 7,
    branch: 'add-skill/notes',
    base: 'main',
    path: 'notes/SKILL.md',
  };

  /** An app with the skill repositories configured and the error handler on. */
  async function buildSkillsApp({ withLogger = false } = {}) {
    const router = await createRouter({
      config: makeConfig({
        agentPlatform: {
          skills: {
            repositories: ['https://github.com/giantswarm/skills'],
          },
        },
      }),
      containerRegistry,
      mimir,
      githubCredentialsProvider,
      httpAuth: mockServices.httpAuth(),
      managementClusterVersions,
      fleetAccess,
      ...(withLogger ? { logger: mockServices.logger.mock() } : {}),
    });
    const app = express();
    app.use(router);
    app.use(
      (
        err: Error,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        const status: Record<string, number> = {
          AuthenticationError: 401,
          InputError: 400,
          NotAllowedError: 403,
        };
        res.status(status[err.name] ?? 500).json({
          error: { name: err.name, message: err.message },
        });
      },
    );
    return app;
  }

  const body = {
    repoUrl: 'https://github.com/giantswarm/skills',
    skillName: 'notes',
    description: 'How to take notes.',
    instructions: 'Write things down.',
  };

  beforeEach(() => {
    jest.mocked(createSkillPullRequest).mockReset();
    jest.mocked(createSkillPullRequest).mockResolvedValue(opened);
  });

  it('opens the pull request with the person’s own GitHub token', async () => {
    const app = await buildSkillsApp();

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send(body);

    expect(response.status).toBe(200);
    expect(response.body).toEqual(opened);
    expect(createSkillPullRequest).toHaveBeenCalledWith({
      ...body,
      token: 'gh-token',
    });
  });

  describe('with the installation’s skill-manager', () => {
    const withInstallation = { ...body, installation: 'graveler' };

    beforeEach(() => {
      mockReadSkillSources.mockReset().mockResolvedValue([
        { url: 'https://github.com/acme/team-skills' },
        {
          url: 'https://github.com/giantswarm/agent-platform',
          path: 'skills',
          readOnly: true,
        },
      ]);
    });

    it('opens it in a writable source the person’s skill-manager lists', async () => {
      const app = await buildSkillsApp({ withLogger: true });

      const response = await request(app)
        .post('/agent-skills/pull-request')
        .set('gs-github-token', 'gh-token')
        .set('backstage-muster-authorization', 'muster-token')
        .send({
          ...withInstallation,
          repoUrl: 'https://github.com/acme/team-skills',
        });

      expect(response.status).toBe(200);
      expect(mockReadSkillSources).toHaveBeenCalledWith(
        'graveler',
        'muster-token',
      );
      expect(createSkillPullRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          repoUrl: 'https://github.com/acme/team-skills',
        }),
      );
      expect(
        jest.mocked(createSkillPullRequest).mock.calls[0][0],
      ).not.toHaveProperty('base');
    });

    it('opens it against the branch the source reads', async () => {
      mockReadSkillSources.mockResolvedValue([
        { url: 'https://github.com/acme/team-skills', ref: 'skills' },
      ]);
      const app = await buildSkillsApp({ withLogger: true });

      const response = await request(app)
        .post('/agent-skills/pull-request')
        .set('gs-github-token', 'gh-token')
        .set('backstage-muster-authorization', 'muster-token')
        .send({
          ...withInstallation,
          repoUrl: 'https://github.com/acme/team-skills',
        });

      expect(response.status).toBe(200);
      expect(createSkillPullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ base: 'skills' }),
      );
    });

    it('ignores the portal’s configured list', async () => {
      const app = await buildSkillsApp({ withLogger: true });

      const response = await request(app)
        .post('/agent-skills/pull-request')
        .set('gs-github-token', 'gh-token')
        .set('backstage-muster-authorization', 'muster-token')
        .send(withInstallation);

      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(
        "not one of the installation's skill sources",
      );
      expect(createSkillPullRequest).not.toHaveBeenCalled();
    });

    it('refuses a read-only source', async () => {
      const app = await buildSkillsApp({ withLogger: true });

      const response = await request(app)
        .post('/agent-skills/pull-request')
        .set('gs-github-token', 'gh-token')
        .set('backstage-muster-authorization', 'muster-token')
        .send({
          ...withInstallation,
          repoUrl: 'https://github.com/giantswarm/agent-platform',
          kind: 'update',
          path: 'skills/x',
          baseCommit: 'a'.repeat(40),
        });

      expect(response.status).toBe(403);
      expect(createSkillPullRequest).not.toHaveBeenCalled();
    });

    it('needs the person’s muster token', async () => {
      const app = await buildSkillsApp({ withLogger: true });

      const response = await request(app)
        .post('/agent-skills/pull-request')
        .set('gs-github-token', 'gh-token')
        .send(withInstallation);

      expect(response.status).toBe(401);
      expect(mockReadSkillSources).not.toHaveBeenCalled();
    });

    it('says how to connect skill-manager when the person is not connected', async () => {
      mockReadSkillSources.mockRejectedValue(
        new MusterServerNotConnectedError(
          "Connect 'skill-manager' in muster to use this page.",
          'skill-manager',
          'https://muster.example/auth',
        ),
      );
      const app = await buildSkillsApp({ withLogger: true });

      const response = await request(app)
        .post('/agent-skills/pull-request')
        .set('gs-github-token', 'gh-token')
        .set('backstage-muster-authorization', 'muster-token')
        .send(withInstallation);

      expect(response.status).toBe(401);
      expect(response.body.error).toMatchObject({
        name: 'MusterServerNotConnectedError',
        server: 'skill-manager',
        authUrl: 'https://muster.example/auth',
      });
      expect(createSkillPullRequest).not.toHaveBeenCalled();
    });
  });

  it('refuses with 401 and says why when the GitHub grant token is missing', async () => {
    const app = await buildSkillsApp();

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .send(body);

    expect(response.status).toBe(401);
    expect(response.body.error.message).toContain('gs-github-token');
    expect(response.body.error.message).toContain('Connect GitHub');
    expect(createSkillPullRequest).not.toHaveBeenCalled();
  });

  it('refuses a repository that is not a configured skill source', async () => {
    const app = await buildSkillsApp();

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({ ...body, repoUrl: 'https://github.com/evil/repo' });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain(
      'not one of the configured skill repositories',
    );
    expect(createSkillPullRequest).not.toHaveBeenCalled();
  });

  it('accepts the configured repository written another way', async () => {
    const app = await buildSkillsApp();

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({ ...body, repoUrl: 'https://github.com/GiantSwarm/Skills.git' });

    expect(response.status).toBe(200);
  });

  it('passes the tags through, without repeats', async () => {
    const app = await buildSkillsApp();

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({ ...body, tags: ['triage', 'k8s', 'triage'] });

    expect(response.status).toBe(200);
    expect(createSkillPullRequest).toHaveBeenCalledWith({
      ...body,
      tags: ['triage', 'k8s'],
      token: 'gh-token',
    });
  });

  it('leaves the 50-tag limit to the write, which knows the stored tags', async () => {
    const app = await buildSkillsApp();
    const many = Array.from({ length: 55 }, (_, index) => `tag-${index}`);

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({ ...body, tags: many });

    expect(response.status).toBe(200);
    expect(createSkillPullRequest).toHaveBeenCalledWith({
      ...body,
      tags: many,
      token: 'gh-token',
    });
  });

  it.each([['Triage'], ['on call'], ['x'.repeat(64)], ['-a']])(
    'refuses with 400 the tag %s',
    async tag => {
      const app = await buildSkillsApp();

      const response = await request(app)
        .post('/agent-skills/pull-request')
        .set('gs-github-token', 'gh-token')
        .send({ ...body, tags: ['ok', tag] });

      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain('Each tag must be');
      expect(createSkillPullRequest).not.toHaveBeenCalled();
    },
  );

  it('passes an update through with the skill directory and base commit', async () => {
    const app = await buildSkillsApp();
    const update = {
      ...body,
      kind: 'update',
      path: 'plugins/notes',
      baseCommit: 'c'.repeat(40),
    };

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send(update);

    expect(response.status).toBe(200);
    expect(createSkillPullRequest).toHaveBeenCalledWith({
      ...update,
      token: 'gh-token',
    });
  });

  it.each([
    ['without the skill directory', { kind: 'update' }],
    ['with a path leaving the repository', { kind: 'update', path: '../x' }],
    ['with an unknown kind', { kind: 'delete', path: 'notes' }],
    [
      'without the commit the edit started from',
      { kind: 'update', path: 'notes' },
    ],
    [
      'with a name of more than one line',
      {
        kind: 'update',
        path: 'notes',
        baseCommit: 'c'.repeat(40),
        skillName: 'Notes\nmore',
      },
    ],
  ])('refuses an update %s', async (_, extra) => {
    const app = await buildSkillsApp();

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({ ...body, ...extra });

    expect(response.status).toBe(400);
    expect(createSkillPullRequest).not.toHaveBeenCalled();
  });

  it.each(['../escape', 'Ticket Triage'])(
    'refuses a new skill named %p, which is not a slug',
    async skillName => {
      const app = await buildSkillsApp();

      const response = await request(app)
        .post('/agent-skills/pull-request')
        .set('gs-github-token', 'gh-token')
        .send({ ...body, skillName });

      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain('lowercase slug');
      expect(createSkillPullRequest).not.toHaveBeenCalled();
    },
  );

  it('passes an update of a skill whose existing name is not a slug through', async () => {
    const app = await buildSkillsApp();
    const update = {
      ...body,
      skillName: 'Ticket Triage (v2)',
      kind: 'update',
      path: 'support/Ticket_Triage',
      baseCommit: 'c'.repeat(40),
    };

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send(update);

    // Whether it is the skill's name is checked against the file there.
    expect(response.status).toBe(200);
    expect(createSkillPullRequest).toHaveBeenCalledWith({
      ...update,
      token: 'gh-token',
    });
  });

  it('accepts instructions at the 100,000-character cap, beyond the default 100 KB body', async () => {
    const app = await buildSkillsApp();
    // Two bytes each in UTF-8: a ~200 KB body.
    const instructions = 'ü'.repeat(100_000);
    expect(
      Buffer.byteLength(JSON.stringify({ ...body, instructions })),
    ).toBeGreaterThan(200_000);

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({ ...body, instructions });

    expect(response.status).toBe(200);
    expect(createSkillPullRequest).toHaveBeenCalledWith(
      expect.objectContaining({ instructions }),
    );
  });

  it('refuses instructions over the cap as invalid input, not as a too-large body', async () => {
    const app = await buildSkillsApp();

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({ ...body, instructions: 'x'.repeat(100_001) });

    expect(response.status).toBe(400);
    expect(createSkillPullRequest).not.toHaveBeenCalled();
  });

  it("forwards GitHub's refusal with its upstream status", async () => {
    jest
      .mocked(createSkillPullRequest)
      .mockRejectedValue(
        new GitHubApiError(
          409,
          'A skill named notes already exists in giantswarm/skills.',
        ),
      );
    const app = await buildSkillsApp();

    const response = await request(app)
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send(body);

    expect(response.status).toBe(409);
    expect(response.body.error.message).toBe(
      'Failed to open the pull request: A skill named notes already exists in giantswarm/skills.',
    );
  });
});

describe('skill repositories with ref, path and readOnly', () => {
  const COMMIT = 'cb1fb768ba1d1b1e62c6e0b32c39a6b4bd3b58a1';
  const PLATFORM = 'https://github.com/giantswarm/agent-platform';
  const TEAM = 'https://github.com/giantswarm/team-skills';
  const PINNED = 'https://github.com/giantswarm/pinned-skills';
  const skill = {
    name: 'agent-platform-overview',
    description: 'The platform.',
    repoUrl: PLATFORM,
    path: 'skills/agent-platform-overview',
    ref: 'v1.2.3',
    commit: COMMIT,
    contentReadable: true,
    tags: [],
  };

  async function buildSourcesApp() {
    const router = await createRouter({
      config: makeConfig({
        agentPlatform: {
          skills: {
            repositories: [
              { url: PLATFORM, ref: 'v1.2.3', path: 'skills', readOnly: true },
              { url: TEAM, path: './skills/', ref: 'develop' },
              // A second entry for a listed URL is left out.
              { url: `${PLATFORM}.git/` },
              { url: PINNED, ref: COMMIT },
            ],
          },
        },
      }),
      containerRegistry,
      mimir,
      githubCredentialsProvider,
      httpAuth: mockServices.httpAuth(),
      managementClusterVersions,
      fleetAccess,
    });
    const app = express();
    app.use(router);
    app.use(
      (
        err: Error,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(err.name === 'InputError' ? 400 : 500).json({
          error: { name: err.name, message: err.message },
        });
      },
    );
    return app;
  }

  beforeEach(() => {
    jest
      .mocked(discoverAgentSkills)
      .mockReset()
      .mockResolvedValue({
        skills: [skill],
        ref: 'v1.2.3',
        commit: COMMIT,
        truncated: false,
        contents: new Map(),
      });
    jest.mocked(readSkillContentFromGitHub).mockReset();
    jest
      .mocked(createSkillPullRequest)
      .mockReset()
      .mockResolvedValue({
        pullRequestUrl: `${TEAM}/pull/1`,
        number: 1,
        branch: 'add-skill/notes',
        base: 'main',
        path: 'skills/notes/SKILL.md',
      });
  });

  it('reads the configured ref below the configured path and marks a read-only source', async () => {
    const response = await request(await buildSourcesApp())
      .get('/agent-skills')
      .query({ repoUrl: PLATFORM });

    expect(response.status).toBe(200);
    expect(discoverAgentSkills).toHaveBeenCalledWith(
      expect.objectContaining({
        repoUrl: PLATFORM,
        ref: 'v1.2.3',
        scanPath: 'skills',
      }),
    );
    expect(response.body.readOnly).toBe(true);
    expect(response.body.commit).toBe(COMMIT);
    expect(response.body.skills).toEqual([{ ...skill, readOnly: true }]);
  });

  it('says which source takes pull requests, and where it scans', async () => {
    const app = await buildSourcesApp();
    const platform = await request(app)
      .get('/agent-skills')
      .query({ repoUrl: PLATFORM });
    const team = await request(app)
      .get('/agent-skills')
      .query({ repoUrl: TEAM });
    jest.mocked(discoverAgentSkills).mockResolvedValueOnce({
      skills: [],
      ref: 'v2',
      refKind: 'tag',
      commit: COMMIT,
      truncated: false,
      contents: new Map(),
    });
    const tagged = await request(app)
      .get('/agent-skills')
      .query({ repoUrl: TEAM, ref: 'v2' });

    expect([platform.body.proposable, platform.body.path]).toEqual([
      false,
      'skills',
    ]);
    expect([team.body.proposable, team.body.path]).toEqual([true, 'skills']);
    expect(tagged.body.proposable).toBe(false);
  });

  it('refuses a skill outside the configured path', async () => {
    const response = await request(await buildSourcesApp())
      .get('/agent-skills/content')
      .query({ repoUrl: PLATFORM, path: 'internal/demo', commit: COMMIT });

    expect(response.status).toBe(404);
    expect(response.body.error.message).toContain('is not below skills');
    expect(readSkillContentFromGitHub).not.toHaveBeenCalled();
  });

  it('refuses a pull request into a read-only source', async () => {
    const response = await request(await buildSourcesApp())
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({
        repoUrl: PLATFORM,
        skillName: 'notes',
        description: 'How to take notes.',
        instructions: 'Write things down.',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe(
      `${PLATFORM} is a read-only skill repository`,
    );
    expect(createSkillPullRequest).not.toHaveBeenCalled();
  });

  it('adds a new skill below the configured path', async () => {
    const response = await request(await buildSourcesApp())
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({
        repoUrl: TEAM,
        skillName: 'notes',
        description: 'How to take notes.',
        instructions: 'Write things down.',
      });

    expect(response.status).toBe(200);
    expect(createSkillPullRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        repoUrl: TEAM,
        parentDir: 'skills',
        base: 'develop',
      }),
    );
  });

  it('refuses a pull request into a source pinned to a commit', async () => {
    const response = await request(await buildSourcesApp())
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({
        repoUrl: PINNED,
        skillName: 'notes',
        description: 'How to take notes.',
        instructions: 'Write things down.',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain('not a branch');
    expect(createSkillPullRequest).not.toHaveBeenCalled();
  });

  it('matches the pull-request repository like discovery does', async () => {
    const response = await request(await buildSourcesApp())
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({
        repoUrl: `${PLATFORM.toUpperCase().replace('HTTPS://GITHUB.COM', 'https://github.com')}.git`,
        skillName: 'notes',
        description: 'How to take notes.',
        instructions: 'Write things down.',
      });

    // The first entry for the URL wins: read-only.
    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain('read-only');
  });

  it('refuses an update of a skill outside the configured path', async () => {
    const response = await request(await buildSourcesApp())
      .post('/agent-skills/pull-request')
      .set('gs-github-token', 'gh-token')
      .send({
        repoUrl: TEAM,
        skillName: 'notes',
        description: 'How to take notes.',
        instructions: 'Write things down.',
        kind: 'update',
        path: 'notes',
        baseCommit: COMMIT,
      });

    expect(response.status).toBe(400);
    expect(createSkillPullRequest).not.toHaveBeenCalled();
  });
});
