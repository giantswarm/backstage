import { DiscoveryApi, FetchApi } from '@backstage/core-plugin-api';
import {
  KubernetesApi,
  KubernetesAuthProvidersApi,
} from '@backstage/plugin-kubernetes-react';
import {
  sessionDetailV099 as detailV0_9_9,
  sessionsRealV099 as realV0_9_9,
  sessionsV099 as v0_9_9,
  tasksMalformed,
  tasksV099 as tasksV0_9_9,
} from '@giantswarm/backstage-plugin-agent-platform-common/testFixtures';
import {
  isConflictError,
  isResubscribeRetryable,
  isSendNotAcceptedError,
  isStreamTransportError,
  KagentApiClient,
  TURN_TOKEN_MIN_LIFETIME_LEFT,
  ANSWER_NOT_ACCEPTED_MESSAGE,
} from './KagentApiClient';
import { KAGENT_AUTH_HEADER } from './types';
import {
  PORTAL_SESSION_ENDED_MESSAGE,
  PortalSessionEndedError,
} from '@giantswarm/backstage-plugin-muster-react';

describe('KagentApiClient', () => {
  const fetchMock = jest.fn();
  const getCluster = jest.fn();
  const getCredentials = jest.fn();

  const discoveryApi: DiscoveryApi = {
    getBaseUrl: async () => 'http://backend/api/agent-platform',
  };
  const fetchApi = { fetch: fetchMock } as unknown as FetchApi;
  const kubernetesApi = { getCluster } as unknown as KubernetesApi;
  const kubernetesAuthProvidersApi = {
    getCredentials,
  } as unknown as KubernetesAuthProvidersApi;

  function buildClient() {
    return new KagentApiClient({
      discoveryApi,
      fetchApi,
      kubernetesApi,
      kubernetesAuthProvidersApi,
    });
  }

  function jsonResponse(
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
  ) {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(headers),
      json: async () => body,
    } as Response;
  }

  beforeEach(() => {
    fetchMock.mockReset();
    getCluster.mockReset();
    getCredentials.mockReset();
    getCluster.mockResolvedValue({
      authProvider: 'oidc',
      oidcTokenProvider: 'oidc-gazelle',
    });
    getCredentials.mockResolvedValue({ token: 'dex-token' });
  });

  describe('listSessionsIfComplete', () => {
    const record = (id: string) => ({
      id,
      name: id,
      agent: { namespace: 'kagent', name: 'sre-agent' },
      creator: 'dev@lab.local',
    });

    it('returns every session of a complete listing', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ sessions: [record('a'), record('b')] }),
      );

      const sessions = await buildClient().listSessionsIfComplete('gazelle');

      expect(sessions?.map(session => session.sessionId)).toEqual(['a', 'b']);
    });

    it('returns an empty list for a person without sessions', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}));

      await expect(
        buildClient().listSessionsIfComplete('gazelle'),
      ).resolves.toEqual([]);
    });

    it.each`
      read                     | body
      ${'skipped rows'}        | ${{ sessions: [record('a'), { name: 'no id' }] }}
      ${'a truncated listing'} | ${{ sessions: [record('a')], truncated: true }}
      ${'an unparseable body'} | ${'<html>'}
    `('returns nothing for $read', async ({ body }) => {
      fetchMock.mockResolvedValue(jsonResponse(body));

      await expect(
        buildClient().listSessionsIfComplete('gazelle'),
      ).resolves.toBeUndefined();
    });

    it('throws as listSessions does on an in-band error', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: true, data: null, message: 'database down' }),
      );

      await expect(
        buildClient().listSessionsIfComplete('gazelle'),
      ).rejects.toThrow('database down');
    });
  });

  describe('listSessions', () => {
    it('targets the installation and forwards the minted token', async () => {
      fetchMock.mockResolvedValue(jsonResponse(v0_9_9));

      await buildClient().listSessions('gazelle');

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/kagent/sessions?installation=gazelle',
      );
      expect(init.headers[KAGENT_AUTH_HEADER]).toBe('dex-token');
      expect(getCredentials).toHaveBeenCalledWith('oidc.oidc-gazelle');
    });

    it('carries the status, the reason and the request id of a failed read', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          {
            error: {
              name: 'UpstreamError',
              message: 'did not respond in time',
              reason: 'timeout',
            },
          },
          500,
          { 'x-request-id': 'req-5' },
        ),
      );

      await expect(buildClient().listSessions('gazelle')).rejects.toMatchObject(
        { status: 500, reason: 'timeout', requestId: 'req-5' },
      );
    });

    it('marks a token that could not be minted', async () => {
      getCredentials.mockResolvedValue({ token: undefined });

      await expect(buildClient().listSessions('gazelle')).rejects.toMatchObject(
        { reason: 'token' },
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns normalized sessions', async () => {
      fetchMock.mockResolvedValue(jsonResponse(realV0_9_9));

      const sessions = await buildClient().listSessions('gazelle');

      expect(sessions).toHaveLength(10);
      expect(sessions[0].installation).toBe('gazelle');
      expect(sessions[0].id).toBe(`gazelle/${sessions[0].sessionId}`);
    });

    it('does not filter subagent sessions — that is the provider’s job', async () => {
      fetchMock.mockResolvedValue(jsonResponse(v0_9_9));

      const sessions = await buildClient().listSessions('gazelle');

      expect(sessions).toHaveLength(3);
      expect(sessions.map(session => session.source)).toContain('agent');
    });

    it('throws on an in-band error rather than resolving empty', async () => {
      // kagent can fail on a 200. Resolving with [] would put the installation
      // on the success path and show "no sessions" with nothing but a console
      // line — so this must reach the provider's failure path instead.
      fetchMock.mockResolvedValue(
        jsonResponse({
          error: true,
          data: null,
          message: 'failed to list sessions: database connection lost',
        }),
      );

      await expect(buildClient().listSessions('gazelle')).rejects.toThrow(
        'failed to list sessions: database connection lost',
      );
    });

    it('throws when the contract moved and dropped every row', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: false, data: { unexpected: 'object' } }),
      );

      await expect(buildClient().listSessions('gazelle')).rejects.toThrow(
        /not an array/,
      );
    });

    it('still resolves when only some rows were unreadable', async () => {
      // Partial data is worth showing; the warning records what was dropped.
      fetchMock.mockResolvedValue(
        jsonResponse({
          error: false,
          data: [{ id: 'good', name: 'Kept' }, {}, null],
        }),
      );

      const sessions = await buildClient().listSessions('gazelle');

      expect(sessions).toHaveLength(1);
      expect(sessions[0].sessionId).toBe('good');
    });

    it('returns an empty list when kagent omits the data key', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: false, message: 'Successfully listed sessions' }),
      );

      await expect(buildClient().listSessions('gazelle')).resolves.toEqual([]);
    });

    it('fails without calling the backend when the token cannot be minted', async () => {
      // The per-installation degradation path: one installation the user is not
      // signed in to must not take the others down with it.
      getCredentials.mockResolvedValue({ token: undefined });

      await expect(buildClient().listSessions('golem')).rejects.toThrow(
        /log in to that installation first/,
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('error mapping', () => {
    // These names are load-bearing twice: QueryClientProvider's retry predicate
    // short-circuits on them, and the sessions provider classifies on them.
    it.each([
      // 400 = the backend has no kagent endpoint configured for the requested
      // installation. Its allowlist is not the same set as the installations the
      // frontend considers reachable, so this occurs in ordinary operation and
      // belongs on the silent "not available here" path rather than being
      // retried with backoff and surfaced as a read failure.
      [400, 'NotFoundError'],
      [401, 'UnauthorizedError'],
      [403, 'ForbiddenError'],
      [404, 'NotFoundError'],
      // A send refused because the session is still working on the previous
      // turn; the page explains it and offers to cancel that turn.
      [409, 'ConflictError'],
      [503, 'ServiceUnavailableError'],
    ])('maps status %s to %s', async (status, expectedName) => {
      fetchMock.mockResolvedValue(jsonResponse({}, status));

      await expect(buildClient().listSessions('gazelle')).rejects.toMatchObject(
        { name: expectedName },
      );
    });

    describe('a refused portal session', () => {
      // What Backstage's backend answers for a session token it cannot
      // verify, before any route of the plugin runs (a restart of a portal
      // without a database lost its signing keys).
      const portalRefusal = () =>
        jsonResponse(
          {
            error: {
              name: 'AuthenticationError',
              message: 'Failed user token verification',
            },
          },
          401,
        );

      it('says the session ended on a read, in plain words', async () => {
        fetchMock.mockResolvedValue(portalRefusal());

        const error = await buildClient()
          .listSessions('gazelle')
          .catch(e => e);

        expect(error).toBeInstanceOf(PortalSessionEndedError);
        expect(error.message).toBe(PORTAL_SESSION_ENDED_MESSAGE);
        expect(error.cause).toMatchObject({
          status: 401,
          message: 'Failed user token verification',
        });
      });

      it('says the session ended on a send', async () => {
        fetchMock.mockResolvedValue(portalRefusal());

        await expect(
          buildClient().streamMessage(
            'gazelle',
            'abc123',
            { namespace: 'kagent', name: 'sre-agent' },
            { messageId: 'msg-1', text: 'hi' },
            () => {},
          ),
        ).rejects.toBeInstanceOf(PortalSessionEndedError);
      });

      it("keeps kagent's refusal of the installation token as it came", async () => {
        fetchMock.mockResolvedValue(
          jsonResponse(
            {
              error: {
                name: 'InstallationAuthenticationError',
                message:
                  "Not authenticated against the kagent API for installation 'gazelle': token expired",
              },
            },
            401,
          ),
        );

        const error = await buildClient()
          .listSessions('gazelle')
          .catch(e => e);

        expect(error).not.toBeInstanceOf(PortalSessionEndedError);
        expect(error).toMatchObject({
          name: 'UnauthorizedError',
          message:
            "Not authenticated against the kagent API for installation 'gazelle': token expired",
        });
      });
    });

    it('surfaces the backend’s error message', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'kagent is not available' } }, 404),
      );

      await expect(buildClient().listSessions('gazelle')).rejects.toThrow(
        'kagent is not available',
      );
    });

    it('falls back to a status message when the body has none', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, 500));

      await expect(buildClient().listSessions('gazelle')).rejects.toThrow(
        'The Agent Platform request failed with status 500.',
      );
    });

    describe('kagent temporarily unavailable', () => {
      const unavailable = () =>
        jsonResponse(
          {
            error: {
              name: 'UpstreamError',
              message:
                "The kagent API for installation 'gazelle' is unavailable: upstream call failed: Connect: Connection refused (os error 111)",
              reason: 'unavailable',
            },
          },
          500,
          { 'x-request-id': 'req-9' },
        );
      const expected = {
        message:
          'The Agent Platform is temporarily unavailable. Try again in a moment.',
        status: 500,
        reason: 'unavailable',
        requestId: 'req-9',
      };

      it('says so on a read, keeping the fields the page reads', async () => {
        fetchMock.mockResolvedValue(unavailable());

        const error = await buildClient()
          .listSessions('gazelle')
          .catch((e: unknown) => e);

        expect(error).toMatchObject(expected);
        // The backend's words stay on the error, for the console and Sentry.
        expect((error as Error).cause).toEqual(
          new Error(
            "The kagent API for installation 'gazelle' is unavailable: upstream call failed: Connect: Connection refused (os error 111)",
          ),
        );
        // A failed read, not kagent being absent: it is surfaced and retried.
        expect(error).not.toMatchObject({ name: 'NotFoundError' });
        expect(error).not.toMatchObject({ name: 'ServiceUnavailableError' });
      });

      it('says so on a write', async () => {
        fetchMock.mockResolvedValue(unavailable());

        await expect(
          buildClient().renameSession('gazelle', 'abc123', 'New name'),
        ).rejects.toMatchObject(expected);
      });

      it('keeps the backend’s message for another server error', async () => {
        fetchMock.mockResolvedValue(
          jsonResponse(
            {
              error: {
                name: 'UpstreamError',
                message:
                  "The kagent API for installation 'gazelle' failed: boom",
                reason: 'server-error',
              },
            },
            500,
          ),
        );

        await expect(buildClient().listSessions('gazelle')).rejects.toThrow(
          "The kagent API for installation 'gazelle' failed: boom",
        );
      });
    });
  });

  describe('listInstallations', () => {
    it('reads each installation with its reachability, without a token', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({
          installations: [
            { name: 'gazelle', reachable: true },
            {
              name: 'golem',
              reachable: false,
              reason: 'DNS lookup failed (ENOTFOUND)',
            },
            { name: 'wombat', reachable: 'unknown' },
          ],
        }),
      );

      const installations = await buildClient().listInstallations();

      expect(installations).toEqual([
        { name: 'gazelle', reachable: true },
        {
          name: 'golem',
          reachable: false,
          reason: 'DNS lookup failed (ENOTFOUND)',
        },
        { name: 'wombat', reachable: 'unknown' },
      ]);
      // No installation means no token minting, and no popup risk.
      expect(getCredentials).not.toHaveBeenCalled();
      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://backend/api/agent-platform/kagent/installations',
      );
    });

    it("reads the previous names-only shape as reachability 'unknown'", async () => {
      // An older backend, or a proxy answering from a stale cache: the probe
      // never ran, so neither "reachable" nor "unreachable" would be honest.
      fetchMock.mockResolvedValue(
        jsonResponse({
          installations: [{ name: 'gazelle' }, { name: 'golem' }],
        }),
      );

      await expect(buildClient().listInstallations()).resolves.toEqual([
        { name: 'gazelle', reachable: 'unknown' },
        { name: 'golem', reachable: 'unknown' },
      ]);
    });

    it('tolerates a missing or malformed list', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}));
      await expect(buildClient().listInstallations()).resolves.toEqual([]);

      fetchMock.mockResolvedValue(
        jsonResponse({
          installations: [
            { name: 'gazelle', reachable: 'sometimes' },
            {},
            { name: '' },
            42,
            // A reason only means something for an unreachable installation.
            { name: 'golem', reachable: true, reason: 'stale' },
          ],
        }),
      );
      await expect(buildClient().listInstallations()).resolves.toEqual([
        { name: 'gazelle', reachable: 'unknown' },
        { name: 'golem', reachable: true },
      ]);
    });
  });

  describe('getSessionDetail', () => {
    it('targets the session and forwards the minted token', async () => {
      fetchMock.mockResolvedValue(jsonResponse(detailV0_9_9));

      await buildClient().getSessionDetail('gazelle', 'abc');

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/kagent/sessions/abc?installation=gazelle',
      );
      expect(init.headers[KAGENT_AUTH_HEADER]).toBe('dex-token');
    });

    it('escapes a session id that is not URL-safe', async () => {
      // Ids are opaque, so one must never be interpolated raw — a `/` or `?`
      // would otherwise retarget the request.
      fetchMock.mockResolvedValue(jsonResponse(detailV0_9_9));

      await buildClient().getSessionDetail('gazelle', 'a/b?c=d');

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://backend/api/agent-platform/kagent/sessions/a%2Fb%3Fc%3Dd?installation=gazelle',
      );
    });

    it('returns the session', async () => {
      fetchMock.mockResolvedValue(jsonResponse(detailV0_9_9));

      const detail = await buildClient().getSessionDetail('gazelle', 'abc');

      expect(detail?.session.installation).toBe('gazelle');
      expect(detail?.session.title).toBe('Which GitHub issues...');
    });

    it('resolves undefined when the body carried no session', async () => {
      // Same condition as a 404, and the page shows one "not found" state for
      // both — so this must not throw.
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      fetchMock.mockResolvedValue(
        jsonResponse({ error: false, data: { events: [] } }),
      );

      await expect(
        buildClient().getSessionDetail('gazelle', 'abc'),
      ).resolves.toBeUndefined();
      warnSpy.mockRestore();
    });

    it('throws on an in-band error rather than looking like a missing session', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      fetchMock.mockResolvedValue(
        jsonResponse({ error: true, message: 'boom' }),
      );

      await expect(
        buildClient().getSessionDetail('gazelle', 'abc'),
      ).rejects.toMatchObject({ name: 'UpstreamError', message: 'boom' });
      warnSpy.mockRestore();
    });
  });

  describe('listSessionTasks', () => {
    it('targets the tasks path', async () => {
      fetchMock.mockResolvedValue(jsonResponse(tasksV0_9_9));

      await buildClient().listSessionTasks('gazelle', 'abc');

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://backend/api/agent-platform/kagent/sessions/abc/tasks?installation=gazelle',
      );
    });

    it('returns tasks in wire form, in kagent’s order', async () => {
      fetchMock.mockResolvedValue(jsonResponse(tasksV0_9_9));

      const tasks = await buildClient().listSessionTasks('gazelle', 'abc');

      expect(tasks.map(task => task.id)).toEqual(['task-1', 'task-2']);
    });

    it('resolves empty for a session that was never run', async () => {
      // Go's omitempty drops a zero-length slice, so there is no `data` key. That
      // is ordinary, not a failure.
      fetchMock.mockResolvedValue(
        jsonResponse({ error: false, message: 'Successfully retrieved' }),
      );

      await expect(
        buildClient().listSessionTasks('gazelle', 'abc'),
      ).resolves.toEqual([]);
    });

    it('throws when the contract moved', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      fetchMock.mockResolvedValue(
        jsonResponse({ error: false, data: { tasks: [] } }),
      );

      await expect(
        buildClient().listSessionTasks('gazelle', 'abc'),
      ).rejects.toMatchObject({ name: 'UpstreamError' });
      warnSpy.mockRestore();
    });

    it('still resolves when only some tasks were unreadable', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      fetchMock.mockResolvedValue(jsonResponse(tasksMalformed));

      const tasks = await buildClient().listSessionTasks('golem', 'abc');

      expect(tasks).toHaveLength(2);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('skipped 3 unreadable task rows'),
      );
      warnSpy.mockRestore();
    });

    it('reports its own drift even after the sessions list burned the same kind', async () => {
      // The dedupe key includes the endpoint. Without it, one dropped row in the
      // sessions list would permanently silence a task list that later dropped
      // thirty — rendering half a conversation with nothing logged anywhere. This
      // test previously had to use a *different* installation to see its warning,
      // which was the symptom.
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      fetchMock.mockResolvedValue(
        jsonResponse({ error: false, data: [{ id: 'good' }, null] }),
      );
      await buildClient().listSessions('graveler');
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('kagent sessions response drift'),
      );

      warnSpy.mockClear();
      fetchMock.mockResolvedValue(jsonResponse(tasksMalformed));
      await buildClient().listSessionTasks('graveler', 'abc');

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('kagent session tasks response drift'),
      );
      warnSpy.mockRestore();
    });
  });

  describe('getRawSession', () => {
    const sessionBody = {
      session: {
        id: 'abc',
        name: 'Why is the pod pending?',
        agent: { namespace: 'kagent', name: 'sre-agent' },
        creator: 'dev@lab.local',
        preparedRevision: 'rev-7',
        aFieldTheNormalizerDoesNotKnow: { kept: true },
      },
    };
    const readable = {
      id: 'task-1',
      contextId: 'abc',
      status: { state: 'TASK_STATE_COMPLETED' },
      history: [
        {
          messageId: 'm-1',
          role: 'ROLE_USER',
          parts: [{ text: 'Why is the pod pending?' }],
        },
      ],
    };
    // Rows the timeline's normalizer drops: an export keeps them.
    const tasksBody = {
      tasks: [readable, null, 'not a task', { history: 42 }],
      totalSize: 1200,
    };

    function answerBoth() {
      fetchMock.mockImplementation(async (url: string) =>
        jsonResponse(url.includes('/tasks?') ? tasksBody : sessionBody),
      );
    }

    it('returns both route bodies unchanged, totalSize and every row included', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      answerBoth();

      const raw = await buildClient().getRawSession('gazelle', 'abc');

      expect(raw).toEqual({ sessionBody, tasksBody });
      // The same body through the timeline's read loses those rows, which is
      // what the raw read is for.
      const timelineTasks = await buildClient().listSessionTasks(
        'gazelle',
        'abc',
      );
      expect(timelineTasks.length).toBeLessThan(tasksBody.tasks.length);
      warnSpy.mockRestore();
    });

    it('reads the session, then its tasks, with the installation’s token', async () => {
      answerBoth();

      await buildClient().getRawSession('gazelle', 'a/b');

      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        'http://backend/api/agent-platform/kagent/sessions/a%2Fb?installation=gazelle',
        'http://backend/api/agent-platform/kagent/sessions/a%2Fb/tasks?installation=gazelle',
      ]);
      for (const [, init] of fetchMock.mock.calls) {
        expect(init.headers[KAGENT_AUTH_HEADER]).toBe('dex-token');
      }
    });

    it('does not read the tasks of a session it could not read', async () => {
      // kagent's task listing answers 403 for a session that is not the
      // caller's; the session read's 404 is what the caller gets instead.
      fetchMock.mockResolvedValue(
        jsonResponse(
          { error: { message: 'That session does not exist' } },
          404,
        ),
      );

      await expect(
        buildClient().getRawSession('gazelle', 'abc'),
      ).rejects.toMatchObject({ name: 'NotFoundError' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('fails when the tasks read fails', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse(sessionBody))
        .mockResolvedValueOnce(
          jsonResponse({ error: { message: 'kagent is down' } }, 502),
        );

      await expect(
        buildClient().getRawSession('gazelle', 'abc'),
      ).rejects.toThrow('kagent is down');
    });
  });

  describe('deleteSession', () => {
    /** kagent's actual success response: a 200 carrying its usual envelope. */
    function deleted() {
      return jsonResponse({
        error: false,
        data: {},
        message: 'Session deleted successfully',
      });
    }

    it('sends a DELETE for the session, with the minted token', async () => {
      fetchMock.mockResolvedValue(deleted());

      await buildClient().deleteSession('gazelle', 'abc123');

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/kagent/sessions/abc123?installation=gazelle',
      );
      expect(init.method).toBe('DELETE');
      expect(init.headers[KAGENT_AUTH_HEADER]).toBe('dex-token');
    });

    it('escapes a session id that is not URL-safe', async () => {
      fetchMock.mockResolvedValue(deleted());

      await buildClient().deleteSession('gazelle', 'a/b?c=d');

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://backend/api/agent-platform/kagent/sessions/a%2Fb%3Fc%3Dd?installation=gazelle',
      );
    });

    it('leaves the reads on GET', async () => {
      // The transport now takes a method. Nothing else would catch a change that
      // sent every read as a DELETE.
      fetchMock.mockImplementation(async () => jsonResponse({ error: false }));
      const client = buildClient();

      await client.listSessions('gazelle');
      await client.getIdentity('gazelle');

      for (const [, init] of fetchMock.mock.calls) {
        expect(init.method).toBeUndefined();
      }
    });

    it('succeeds on a 2xx with no body', async () => {
      // kagent answers 200 with an envelope today, but nothing here needs it. A
      // version answering 204 (or an empty body) has still done the delete, and
      // demanding JSON would report that as a failure.
      fetchMock.mockResolvedValue({
        ok: true,
        status: 204,
        json: async () => {
          throw new SyntaxError('Unexpected end of JSON input');
        },
      } as unknown as Response);

      await expect(
        buildClient().deleteSession('gazelle', 'abc123'),
      ).resolves.toBeUndefined();
    });

    it('throws on an error reported in-band on a 200', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({
          error: true,
          message: 'failed to delete session: database connection lost',
        }),
      );

      await expect(
        buildClient().deleteSession('gazelle', 'abc123'),
      ).rejects.toMatchObject({
        name: 'UpstreamError',
        message: 'failed to delete session: database connection lost',
      });
    });

    it('still throws when an in-band error says nothing', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ error: true }));

      await expect(
        buildClient().deleteSession('gazelle', 'abc123'),
      ).rejects.toMatchObject({ name: 'UpstreamError' });
    });

    it.each([
      [403, 'ForbiddenError'],
      [404, 'NotFoundError'],
      [500, 'Error'],
    ])('maps a %s to %s', async (status, expectedName) => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'nope' } }, status),
      );

      await expect(
        buildClient().deleteSession('gazelle', 'abc123'),
      ).rejects.toMatchObject({ name: expectedName, message: 'nope' });
    });
  });

  describe('renameSession', () => {
    it('PUTs the new name as JSON, with the installation and the token', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ error: false }));

      await buildClient().renameSession('gazelle', 'abc123', 'New name');

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/kagent/sessions/abc123?installation=gazelle',
      );
      expect(init.method).toBe('PUT');
      // Without this the backend's `express.json()` never parses the body, and the
      // route rejects a perfectly good name as missing.
      expect(init.headers['Content-Type']).toBe('application/json');
      expect(init.headers[KAGENT_AUTH_HEADER]).toBe('dex-token');
      expect(JSON.parse(init.body)).toEqual({ name: 'New name' });
    });

    it('sends only the name', async () => {
      // agentRef/source used to ride along for the backend's kagent v0.9.x
      // workaround. The backend now reads them from kagent itself, so a stale
      // value from here can no longer blank a column.
      fetchMock.mockResolvedValue(jsonResponse({ error: false }));

      await buildClient().renameSession('gazelle', 'abc123', 'New name');

      expect(Object.keys(JSON.parse(fetchMock.mock.calls[0][1].body))).toEqual([
        'name',
      ]);
    });

    it('does not label a rejected name as a missing kagent', async () => {
      // `throwIfNotOk` renames a 400 to `NotFoundError` for the reads, where the
      // only 400 the proxy produces means "this installation has no kagent
      // endpoint" and is meant to be silent. This route also answers 400 for a
      // name it refuses, which is nothing like that — and the plugin's retry
      // predicate and the sessions provider both branch on the name.
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'name must not be empty' } }, 400),
      );

      await expect(
        buildClient().renameSession('gazelle', 'abc123', ' '),
      ).rejects.toMatchObject({
        name: 'Error',
        message: 'name must not be empty',
      });
    });

    it('still labels a read’s 400 as a missing kagent', async () => {
      // The other half of the same guard: the reads must keep the old mapping.
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'unknown installation' } }, 400),
      );

      await expect(buildClient().listSessions('gazelle')).rejects.toMatchObject(
        { name: 'NotFoundError' },
      );
    });

    it('encodes an awkward session id into the path', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ error: false }));

      await buildClient().renameSession('gazelle', 'a/b?c=d', 'New name');

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://backend/api/agent-platform/kagent/sessions/a%2Fb%3Fc%3Dd?installation=gazelle',
      );
    });

    it('succeeds on a 2xx with no body', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 204,
        json: async () => {
          throw new SyntaxError('Unexpected end of JSON input');
        },
      } as unknown as Response);

      await expect(
        buildClient().renameSession('gazelle', 'abc123', 'New name'),
      ).resolves.toBeUndefined();
    });

    it('throws on an error reported in-band on a 200', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: true, message: 'failed to update session' }),
      );

      await expect(
        buildClient().renameSession('gazelle', 'abc123', 'New name'),
      ).rejects.toMatchObject({
        name: 'UpstreamError',
        message: 'failed to update session',
      });
    });

    it.each([
      [403, 'ForbiddenError'],
      [404, 'NotFoundError'],
      [500, 'Error'],
    ])('maps a %s to %s', async (status, expectedName) => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'nope' } }, status),
      );

      await expect(
        buildClient().renameSession('gazelle', 'abc123', 'New name'),
      ).rejects.toMatchObject({ name: expectedName, message: 'nope' });
    });
  });

  describe('sendMessage', () => {
    const AGENT = { namespace: 'kagent', name: 'issue-tracker' };
    const MESSAGE = { messageId: 'msg-1', text: 'why is the ingress failing?' };

    it('POSTs the message as JSON, with the installation and the token', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ error: false }));

      await buildClient().sendMessage('gazelle', 'abc123', AGENT, MESSAGE);

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/kagent/sessions/abc123/messages?installation=gazelle',
      );
      expect(init.method).toBe('POST');
      expect(init.headers['Content-Type']).toBe('application/json');
      expect(init.headers[KAGENT_AUTH_HEADER]).toBe('dex-token');
      expect(JSON.parse(init.body)).toEqual({
        agentNamespace: 'kagent',
        agentName: 'issue-tracker',
        messageId: 'msg-1',
        text: 'why is the ingress failing?',
      });
    });

    it('carries the images of a message, and no images key without any', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ error: false }));
      const images = [
        { mediaType: 'image/png' as const, data: 'iVBORw0K', name: 'a.png' },
      ];

      await buildClient().sendMessage('gazelle', 'abc123', AGENT, {
        ...MESSAGE,
        images,
      });

      expect(JSON.parse(fetchMock.mock.calls[0][1].body).images).toEqual(
        images,
      );
    });

    it('sends the agent’s real names rather than anything decoded', async () => {
      // kagent's stored `agent_id` rewrites every `-` to `_`, so a name containing
      // an underscore cannot be recovered from it. These come from the Agent
      // resource and must travel untouched.
      fetchMock.mockResolvedValue(jsonResponse({ error: false }));

      await buildClient().sendMessage(
        'gazelle',
        'abc123',
        { namespace: 'my_ns', name: 'my_agent-1' },
        MESSAGE,
      );

      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
        agentNamespace: 'my_ns',
        agentName: 'my_agent-1',
      });
    });

    it('does not label a rejected message as a missing kagent', async () => {
      // Same guard as the rename: this route answers 400 for a message it
      // refuses, which must not be renamed to `NotFoundError` and silenced.
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'text must not be empty' } }, 400),
      );

      await expect(
        buildClient().sendMessage('gazelle', 'abc123', AGENT, MESSAGE),
      ).rejects.toMatchObject({
        name: 'Error',
        message: 'text must not be empty',
      });
    });

    it('treats a 202 as a success', async () => {
      // The turn outlived the backend's turn timeout and is still running. There
      // is nothing for the caller to do differently: the conversation poll is
      // what reports how it ends.
      fetchMock.mockResolvedValue(jsonResponse({ status: 'pending' }, 202));

      await expect(
        buildClient().sendMessage('gazelle', 'abc123', AGENT, MESSAGE),
      ).resolves.toBeUndefined();
    });

    it('encodes an awkward session id into the path', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ error: false }));

      await buildClient().sendMessage('gazelle', 'a/b?c=d', AGENT, MESSAGE);

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://backend/api/agent-platform/kagent/sessions/a%2Fb%3Fc%3Dd/messages?installation=gazelle',
      );
    });

    it('throws on an error reported in-band on a 200', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: true, message: 'agent unreachable' }),
      );

      await expect(
        buildClient().sendMessage('gazelle', 'abc123', AGENT, MESSAGE),
      ).rejects.toMatchObject({
        name: 'UpstreamError',
        message: 'agent unreachable',
      });
    });

    it.each([
      [401, 'UnauthorizedError'],
      [403, 'ForbiddenError'],
      [404, 'NotFoundError'],
      [503, 'ServiceUnavailableError'],
    ])('maps %i to %s', async (status, expectedName) => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'nope' } }, status),
      );

      await expect(
        buildClient().sendMessage('gazelle', 'abc123', AGENT, MESSAGE),
      ).rejects.toMatchObject({ name: expectedName, message: 'nope' });
    });
  });

  describe('answerConfirmation', () => {
    it('POSTs the decision, task and positional answers to the answer route', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ jsonrpc: '2.0', result: {} }));

      await buildClient().answerConfirmation(
        'gazelle',
        'abc123',
        { namespace: 'kagent', name: 'grill-master' },
        {
          messageId: 'msg-1',
          taskId: 'task-1',
          decision: 'approve',
          answers: [['A rideable bike']],
          text: 'A rideable bike',
        },
      );

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/kagent/sessions/abc123/answer?installation=gazelle',
      );
      expect(init.method).toBe('POST');
      expect(init.headers['Content-Type']).toBe('application/json');
      expect(init.headers[KAGENT_AUTH_HEADER]).toBe('dex-token');
      expect(JSON.parse(init.body)).toEqual({
        agentNamespace: 'kagent',
        agentName: 'grill-master',
        messageId: 'msg-1',
        taskId: 'task-1',
        decision: 'approve',
        answers: [['A rideable bike']],
        text: 'A rideable bike',
      });
    });

    it('sends the status message the answer was given for', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}));

      await buildClient().answerConfirmation(
        'gazelle',
        'abc123',
        { namespace: 'kagent', name: 'a' },
        {
          messageId: 'msg-1',
          taskId: 'task-1',
          decision: 'approve',
          askedIn: 'status-msg-1',
        },
      );

      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
        askedIn: 'status-msg-1',
      });
    });

    it('omits the optional fields it was not given', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}));

      await buildClient().answerConfirmation(
        'gazelle',
        'abc123',
        { namespace: 'kagent', name: 'a' },
        { messageId: 'msg-1', taskId: 'task-1', decision: 'reject' },
      );

      expect(Object.keys(JSON.parse(fetchMock.mock.calls[0][1].body))).toEqual([
        'agentNamespace',
        'agentName',
        'messageId',
        'taskId',
        'decision',
      ]);
    });

    it('does not label a rejected answer as a missing kagent', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'taskId must not be empty' } }, 400),
      );

      await expect(
        buildClient().answerConfirmation(
          'gazelle',
          'abc123',
          { namespace: 'kagent', name: 'a' },
          { messageId: 'msg-1', taskId: '', decision: 'approve' },
        ),
      ).rejects.toMatchObject({
        name: 'Error',
        message: 'taskId must not be empty',
      });
    });

    it('treats a 202 as a success — the answer landed, the turn is running', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ status: 'pending' }, 202));

      await expect(
        buildClient().answerConfirmation(
          'gazelle',
          'abc123',
          { namespace: 'kagent', name: 'a' },
          { messageId: 'msg-1', taskId: 'task-1', decision: 'approve' },
        ),
      ).resolves.toBeUndefined();
    });

    it('fails on an in-band error reported with a 2xx', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: true, message: 'task already finished' }),
      );

      await expect(
        buildClient().answerConfirmation(
          'gazelle',
          'abc123',
          { namespace: 'kagent', name: 'a' },
          { messageId: 'msg-1', taskId: 'task-1', decision: 'approve' },
        ),
      ).rejects.toMatchObject({
        name: 'UpstreamError',
        message: 'task already finished',
      });
    });
  });

  describe('streamAnswer', () => {
    const answer = {
      messageId: 'msg-1',
      taskId: 'task-1',
      decision: 'approve' as const,
      answers: [['A rideable bike']],
      text: 'A rideable bike',
    };

    /** A streaming response whose body yields the given SSE frames. */
    function sseResponse(frames: string[], status = 200) {
      const chunks = frames.map(frame => Uint8Array.from(Buffer.from(frame)));
      return {
        ok: status >= 200 && status < 300,
        status,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
        body: {
          getReader: () => ({
            read: async () => {
              const value = chunks.shift();
              return value ? { done: false, value } : { done: true };
            },
          }),
        },
        json: async () => ({}),
      } as unknown as Response;
    }

    it('POSTs the same body as the unary answer to the streaming route, and relays the events', async () => {
      fetchMock.mockResolvedValue(
        sseResponse([
          'data: {"task":{"id":"task-1","status":{"state":"TASK_STATE_WORKING"}}}\n\n',
          'data: {"statusUpdate":{"taskId":"task-1","status":{"state":"TASK_STATE_COMPLETED"}}}\n\n',
        ]),
      );
      const events: unknown[] = [];

      await buildClient().streamAnswer(
        'gazelle',
        'abc123',
        { namespace: 'kagent', name: 'grill-master' },
        answer,
        event => events.push(event),
      );

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/kagent/sessions/abc123/answer/stream?installation=gazelle',
      );
      expect(init.method).toBe('POST');
      expect(init.headers[KAGENT_AUTH_HEADER]).toBe('dex-token');
      expect(JSON.parse(init.body)).toEqual({
        agentNamespace: 'kagent',
        agentName: 'grill-master',
        messageId: 'msg-1',
        taskId: 'task-1',
        decision: 'approve',
        answers: [['A rideable bike']],
        text: 'A rideable bike',
      });
      expect(events).toEqual([
        { task: { id: 'task-1', status: { state: 'TASK_STATE_WORKING' } } },
        {
          statusUpdate: {
            taskId: 'task-1',
            status: { state: 'TASK_STATE_COMPLETED' },
          },
        },
      ]);
    });

    it('reports a 409 as a decision, not as a transport failure to verify', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          { error: { message: 'still working on the previous message' } },
          409,
        ),
      );

      await expect(
        buildClient().streamAnswer(
          'gazelle',
          'abc123',
          { namespace: 'kagent', name: 'a' },
          answer,
          () => {},
        ),
      ).rejects.toMatchObject({
        name: 'ConflictError',
        message: 'still working on the previous message',
      });
    });

    it('says an answer kagent did not take did not reach the agent, never that it is back in a box', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          { error: { name: 'SendNotAcceptedError', retryAfterMs: 100 } },
          503,
        ),
      );

      const error = (await buildClient()
        .streamAnswer(
          'gazelle',
          'abc123',
          { namespace: 'kagent', name: 'a' },
          answer,
          () => {},
        )
        .catch((e: unknown) => e)) as Error;

      expect(error).toMatchObject({
        name: 'SendNotAcceptedError',
        retryAfterMs: 100,
      });
      expect(error.message).toBe(ANSWER_NOT_ACCEPTED_MESSAGE);
      expect(error.message).not.toContain('box');
    });

    it('reports a 5xx before the stream opens as a transport failure', async () => {
      // A gateway cut firing before the stream opens looks like this; whether
      // the answer was dispatched is unknowable here, so the caller verifies.
      fetchMock.mockResolvedValue(jsonResponse({}, 502));

      await expect(
        buildClient().streamAnswer(
          'gazelle',
          'abc123',
          { namespace: 'kagent', name: 'a' },
          answer,
          () => {},
        ),
      ).rejects.toMatchObject({ name: 'StreamTransportError' });
    });

    it('resolves a 202 with no events, as the unary answer does', async () => {
      // The backend's "still running": accepted, nothing to relay. Not a
      // stream that failed to open — a transport failure here would send the
      // caller to verify, and report the answer as failed when the check
      // cannot see it yet.
      fetchMock.mockResolvedValue(jsonResponse({ status: 'pending' }, 202));
      const events: unknown[] = [];

      await expect(
        buildClient().streamAnswer(
          'gazelle',
          'abc123',
          { namespace: 'kagent', name: 'a' },
          answer,
          event => events.push(event),
        ),
      ).resolves.toEqual({});
      expect(events).toEqual([]);
    });
  });

  describe('subscribeToTask', () => {
    const agent = { namespace: 'kagent', name: 'issue-tracker' };

    /** The backend's relay: SSE `data:` frames, one read each. */
    function sseResponse(frames: unknown[]) {
      const chunks = frames.map(frame =>
        Uint8Array.from(Buffer.from(`data: ${JSON.stringify(frame)}\n\n`)),
      );
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
        body: {
          getReader: () => ({
            read: async () => {
              const value = chunks.shift();
              return value ? { done: false, value } : { done: true };
            },
          }),
        },
      } as unknown as Response;
    }

    it('POSTs the Agent to the task’s subscribe route as the person, and relays the events', async () => {
      const snapshot = { task: { id: 'task/1', status: { state: 'WORKING' } } };
      fetchMock.mockResolvedValue(sseResponse([snapshot]));
      const events: unknown[] = [];

      await expect(
        buildClient().subscribeToTask(
          'gazelle',
          'abc123',
          agent,
          'task/1',
          event => events.push(event),
        ),
      ).resolves.toEqual({});

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/kagent/sessions/abc123/tasks/task%2F1/subscribe?installation=gazelle',
      );
      expect(init.method).toBe('POST');
      expect(init.headers[KAGENT_AUTH_HEADER]).toBe('dex-token');
      expect(JSON.parse(init.body)).toEqual({
        agentNamespace: 'kagent',
        agentName: 'issue-tracker',
      });
      expect(events).toEqual([snapshot]);
    });

    it('says how a subscription that delivered events ended', async () => {
      fetchMock.mockResolvedValue(
        sseResponse([
          { task: { id: 'task-1' } },
          { error: { code: 'Canceled', message: 'closed pool' } },
        ]),
      );

      await expect(
        buildClient().subscribeToTask(
          'gazelle',
          'abc123',
          agent,
          'task-1',
          () => {},
        ),
      ).resolves.toEqual({ error: 'closed pool' });
    });

    it('rejects a subscription the controller could not open yet as one worth retrying', async () => {
      // The backend's in-band answer for a controller mid-rollout.
      fetchMock.mockResolvedValue(
        sseResponse([
          { error: { code: 'Unavailable', message: 'no healthy upstream' } },
        ]),
      );

      const failure = await buildClient()
        .subscribeToTask('gazelle', 'abc123', agent, 'task-1', () => {})
        .catch(error => error);

      expect(failure).toMatchObject({ name: 'UpstreamError' });
      expect(isResubscribeRetryable(failure)).toBe(true);
    });

    it('rejects a decision as one no retry changes', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'That turn does not exist.' } }, 404),
      );

      const failure = await buildClient()
        .subscribeToTask('gazelle', 'abc123', agent, 'task-1', () => {})
        .catch(error => error);

      expect(isResubscribeRetryable(failure)).toBe(false);
    });

    it('rejects a 5xx before the stream opens as one worth retrying, naming the subscription', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, 502));

      const failure = await buildClient()
        .subscribeToTask('gazelle', 'abc123', agent, 'task-1', () => {})
        .catch(error => error);

      expect(isResubscribeRetryable(failure)).toBe(true);
      expect(failure.message).toBe(
        'The subscription to the running turn failed with status 502.',
      );
    });
  });

  describe('aborting a stream', () => {
    const agent = { namespace: 'kagent', name: 'a' };
    const message = { messageId: 'msg-1', text: 'hi' };

    /**
     * A streaming response that yields the given frames and then hangs — the
     * shape of a stream nothing ends — until the request's signal aborts it,
     * which rejects the pending read the way a real fetch body does.
     */
    function hangingSseResponse(frames: string[], signal: AbortSignal) {
      const chunks = frames.map(frame => Uint8Array.from(Buffer.from(frame)));
      const abortError = () =>
        Object.assign(new Error('The operation was aborted.'), {
          name: 'AbortError',
        });
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
        body: {
          getReader: () => ({
            read: () => {
              if (signal.aborted) {
                return Promise.reject(abortError());
              }
              const value = chunks.shift();
              if (value) {
                return Promise.resolve({ done: false, value });
              }
              return new Promise((_, reject) =>
                signal.addEventListener('abort', () => reject(abortError())),
              );
            },
          }),
        },
        json: async () => ({}),
      } as unknown as Response;
    }

    /** Let the client consume whatever the body has yielded so far. */
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));

    it('hands the signal to the request, and resolves a stream aborted after events', async () => {
      // The caller aborts when the poll shows the turn over while the stream
      // still hangs: events were seen, so the turn exists and the poll is its
      // record — no error, nothing to verify.
      const control = new AbortController();
      fetchMock.mockImplementation(async (_url: string, init: RequestInit) =>
        hangingSseResponse(
          [
            'data: {"task":{"id":"task-1","status":{"state":"TASK_STATE_WORKING"}}}\n\n',
          ],
          init.signal!,
        ),
      );
      const events: unknown[] = [];

      const streaming = buildClient().streamMessage(
        'gazelle',
        'abc123',
        agent,
        message,
        event => events.push(event),
        control.signal,
      );
      await settle();
      expect(events).toHaveLength(1);
      expect(fetchMock.mock.calls[0][1].signal).toBe(control.signal);

      control.abort();

      await expect(streaming).resolves.toEqual({});
    });

    it('reports an abort before any event as a transport failure to verify', async () => {
      // Nothing said the turn exists, so whether the message was dispatched is
      // for the caller to check against the history.
      const control = new AbortController();
      fetchMock.mockImplementation(async (_url: string, init: RequestInit) =>
        hangingSseResponse([], init.signal!),
      );

      const streaming = buildClient().streamMessage(
        'gazelle',
        'abc123',
        agent,
        message,
        () => {},
        control.signal,
      );
      await settle();

      control.abort();

      await expect(streaming).rejects.toMatchObject({
        name: 'StreamTransportError',
      });
    });

    it("carries the backend's reason on a 5xx before the stream opens", async () => {
      // The backend's wait for kagent's first event ran out: still a failure
      // to verify, but one the page counts when it repeats.
      fetchMock.mockResolvedValue(
        jsonResponse(
          {
            error: {
              name: 'UpstreamError',
              message:
                "The kagent API for installation 'gazelle' did not respond in time.",
              reason: 'timeout',
            },
          },
          500,
          { 'x-request-id': 'req-7' },
        ),
      );

      await expect(
        buildClient().streamMessage(
          'gazelle',
          'abc123',
          agent,
          message,
          () => {},
        ),
      ).rejects.toMatchObject({
        name: 'StreamTransportError',
        status: 500,
        reason: 'timeout',
        requestId: 'req-7',
      });
    });

    it('names a send kagent did not take yet, with its delay, apart from a busy session', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          {
            error: {
              name: 'SendNotAcceptedError',
              message:
                "The agent on installation 'gazelle' could not take the message yet",
              retryAfterMs: 100,
            },
          },
          503,
          { 'retry-after': '1' },
        ),
      );

      const error = await buildClient()
        .streamMessage('gazelle', 'abc123', agent, message, () => {})
        .catch((e: unknown) => e);

      expect(error).toMatchObject({
        name: 'SendNotAcceptedError',
        retryAfterMs: 100,
        status: 503,
      });
      expect(isSendNotAcceptedError(error)).toBe(true);
      expect(isConflictError(error)).toBe(false);
      expect(isStreamTransportError(error)).toBe(false);
    });

    it('reads the delay from Retry-After when the body has none', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { name: 'SendNotAcceptedError' } }, 503, {
          'retry-after': '2',
        }),
      );

      await expect(
        buildClient().streamMessage(
          'gazelle',
          'abc123',
          agent,
          message,
          () => {},
        ),
      ).rejects.toMatchObject({
        name: 'SendNotAcceptedError',
        retryAfterMs: 2_000,
      });
    });

    it('keeps a gateway’s 503 a transport failure to verify', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, 503));

      await expect(
        buildClient().streamMessage(
          'gazelle',
          'abc123',
          agent,
          message,
          () => {},
        ),
      ).rejects.toMatchObject({ name: 'StreamTransportError' });
    });

    it('says the Agent Platform is temporarily unavailable when kagent answered gRPC Unavailable', async () => {
      // The gateway could not reach the controller (a restart, a preempted
      // pod): the backend answers its 500 with `reason: "unavailable"`. Still
      // a failure to verify, now in words the composer can show.
      fetchMock.mockResolvedValue(
        jsonResponse(
          {
            error: {
              name: 'UpstreamError',
              message:
                "The kagent API for installation 'gazelle' is unavailable: upstream call failed: Connect: Connection refused (os error 111)",
              reason: 'unavailable',
            },
          },
          500,
          { 'x-request-id': 'req-8' },
        ),
      );

      const error = (await buildClient()
        .streamMessage('gazelle', 'abc123', agent, message, () => {})
        .catch((e: unknown) => e)) as Error;

      expect(error).toMatchObject({
        name: 'StreamTransportError',
        message:
          'The Agent Platform is temporarily unavailable. Try again in a moment.',
        status: 500,
        reason: 'unavailable',
        requestId: 'req-8',
      });
      expect(error.cause).toEqual(
        new Error(
          "The kagent API for installation 'gazelle' is unavailable: upstream call failed: Connect: Connection refused (os error 111)",
        ),
      );
    });
  });

  describe('getIdentity', () => {
    it('reads the subject and the email kagent resolved', async () => {
      // kagent 1.19 answers the token's claims: Dex's opaque subject, and the
      // email agent-manager records as an agent's creator.
      fetchMock.mockResolvedValue(
        jsonResponse({
          sub: 'CiQxYjFlYjVmMS0SBWxvY2Fs',
          email: 'dev@lab.local',
        }),
      );

      await expect(buildClient().getIdentity('gazelle')).resolves.toEqual({
        sub: 'CiQxYjFlYjVmMS0SBWxvY2Fs',
        email: 'dev@lab.local',
      });
    });

    it('reports the shared default user of unsecure mode', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ sub: 'admin@kagent.dev' }));

      await expect(buildClient().getIdentity('gazelle')).resolves.toEqual({
        sub: 'admin@kagent.dev',
      });
    });

    it('still probes when the token cannot be minted', async () => {
      // The backend reads the token as optional here, so a broker or Dex-session
      // failure must not stop the probe: this is the diagnostic that catches an
      // unsecure-mode deployment presenting a shared list as the user's own, so
      // losing it to a mint failure would be exactly backwards.
      getCredentials.mockResolvedValue({ token: undefined });
      fetchMock.mockResolvedValue(jsonResponse({ sub: 'admin@kagent.dev' }));

      await expect(buildClient().getIdentity('gazelle')).resolves.toEqual({
        sub: 'admin@kagent.dev',
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      // The request goes out without the auth header rather than not at all.
      expect(
        fetchMock.mock.calls[0][1].headers[KAGENT_AUTH_HEADER],
      ).toBeUndefined();
    });

    it('reports no subject when kagent’s claims omit one', async () => {
      // /api/me returns the token's claims verbatim, so an IdP that doesn't emit
      // `sub` lands here. Distinct from a confirmed shared user.
      fetchMock.mockResolvedValue(
        jsonResponse({ email: 'marian@example.com' }),
      );

      await expect(buildClient().getIdentity('gazelle')).resolves.toEqual({
        sub: undefined,
        email: 'marian@example.com',
      });
    });
  });

  describe('listAgentNamespaces', () => {
    it('asks the backend as the person and answers the namespaces', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ namespaces: ['kagent', 'org-a'] }),
      );

      await expect(
        buildClient().listAgentNamespaces('gazelle'),
      ).resolves.toEqual(['kagent', 'org-a']);

      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toContain(
        '/kagent/agent-namespaces?installation=gazelle',
      );
      expect(init.headers[KAGENT_AUTH_HEADER]).toBeDefined();
    });
  });

  describe('getModelCost', () => {
    it('asks for the installation and window only, with the person’s token', async () => {
      const body = {
        status: 'unavailable',
        windowDays: 7,
        reason: 'no-spend',
      };
      fetchMock.mockResolvedValue(jsonResponse(body));

      await expect(buildClient().getModelCost('gazelle', 7)).resolves.toEqual(
        body,
      );

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/usage/model-cost?days=7&installation=gazelle',
      );
      expect(init.headers[KAGENT_AUTH_HEADER]).toBeDefined();
    });
  });

  describe('getSessionUsage', () => {
    const usageBody = {
      evaluatedAt: 1_757_000_000_000,
      windowStart: 1_754_400_000_000,
      windowDays: 30,
      totals: {
        sessions: 2,
        turns: 5,
        inputTokens: 1_000,
        outputTokens: 100,
        totalTokens: 1_100,
        toolCalls: 3,
      },
      daily: [
        { day: '2026-09-04', inputTokens: 1_000, outputTokens: 100, turns: 5 },
      ],
      byAgent: [],
      topTools: [{ tool: 'x_kubernetes_get', calls: 3 }],
      topMcpServers: [{ server: 'kubernetes', calls: 3 }],
      undatedTurns: 0,
      unreadable: [],
      skipped: 0,
    };

    it('reads the summary from the installation-scoped route', async () => {
      fetchMock.mockResolvedValue(jsonResponse(usageBody));

      const usage = await buildClient().getSessionUsage('gazelle');

      expect(usage.totals.inputTokens).toBe(1_000);
      expect(usage.topTools).toEqual([{ tool: 'x_kubernetes_get', calls: 3 }]);

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://backend/api/agent-platform/kagent/session-usage?installation=gazelle',
      );
      expect(init.headers[KAGENT_AUTH_HEADER]).toBeDefined();
    });

    it('maps a 404 to NotFoundError, so the page can say kagent is absent', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, 404));

      await expect(
        buildClient().getSessionUsage('gazelle'),
      ).rejects.toMatchObject({ name: 'NotFoundError' });
    });

    it('degrades a malformed body to zeros rather than throwing', async () => {
      // The page renders this beside copy that already admits it can be
      // incomplete, so losing every number to one bad row would be worse than
      // showing an empty window.
      fetchMock.mockResolvedValue(jsonResponse({ totals: 'nope', daily: 7 }));

      const usage = await buildClient().getSessionUsage('gazelle');

      expect(usage.totals.inputTokens).toBe(0);
      expect(usage.daily).toEqual([]);
    });
  });
});

describe('KagentApiClient — streamMessage on a lost runtime', () => {
  const fetchMock = jest.fn();
  const discoveryApi: DiscoveryApi = {
    getBaseUrl: async () => 'http://backend/api/agent-platform',
  };
  const kubernetesApi = {
    getCluster: async () => ({
      authProvider: 'oidc',
      oidcTokenProvider: 'oidc-gazelle',
    }),
  } as unknown as KubernetesApi;
  const kubernetesAuthProvidersApi = {
    getCredentials: async () => ({ token: 'dex-token' }),
  } as unknown as KubernetesAuthProvidersApi;
  const client = () =>
    new KagentApiClient({
      discoveryApi,
      fetchApi: { fetch: fetchMock } as unknown as FetchApi,
      kubernetesApi,
      kubernetesAuthProvidersApi,
    });

  const AGENT = { namespace: 'kagent', name: 'grill-master' };
  const MESSAGE = { messageId: 'msg-1', text: 'Six of them are vegetarian.' };
  const ATENET =
    'actor "ai-01a09e86-0da0-764b-87b1-ac52875d1e74" request timed out';

  /**
   * The backend's relay of one turn: SSE `data:` frames, delivered in one
   * read. ASCII only, so the bytes need no encoder — jsdom has none.
   */
  function sseResponse(frames: unknown[]): Response {
    const text = frames.map(f => `data: ${JSON.stringify(f)}\n\n`).join('');
    const bytes = Uint8Array.from(text, c => c.charCodeAt(0));
    let delivered = false;
    return {
      ok: true,
      status: 200,
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type'
            ? 'text/event-stream; charset=utf-8'
            : null,
      },
      body: {
        getReader: () => ({
          read: async () => {
            if (delivered) {
              return { done: true, value: undefined };
            }
            delivered = true;
            return { done: false, value: bytes };
          },
        }),
      },
    } as unknown as Response;
  }

  const submitted = {
    task: {
      id: 't-1',
      contextId: 'ctx-1',
      status: { state: 'TASK_STATE_SUBMITTED' },
    },
  };
  /** The failed status the gateway records with the runtime's words before it ends the stream. */
  const runtimeFailed = {
    statusUpdate: {
      taskId: 't-1',
      contextId: 'ctx-1',
      status: {
        state: 'TASK_STATE_FAILED',
        message: {
          messageId: 'm-failure',
          role: 'ROLE_AGENT',
          parts: [{ text: ATENET }],
        },
      },
    },
  };

  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("surfaces the runtime's words when kagent refuses before any event — the interim shape", async () => {
    fetchMock.mockResolvedValue(
      sseResponse([{ error: { code: 'Internal', message: ATENET } }]),
    );

    await expect(
      client().streamMessage('gazelle', 'abc123', AGENT, MESSAGE, jest.fn()),
    ).rejects.toMatchObject({
      name: 'UpstreamError',
      message: expect.stringContaining(ATENET),
    });
  });

  it("surfaces kagent's `runtime lost: <cause>` the same way", async () => {
    // The shape kagent moves to once it names the cause itself.
    fetchMock.mockResolvedValue(
      sseResponse([
        {
          error: {
            code: 'Internal',
            message:
              'runtime lost: local snapshot on node ip-10-0-159-226 is gone',
          },
        },
      ]),
    );

    await expect(
      client().streamMessage('gazelle', 'abc123', AGENT, MESSAGE, jest.fn()),
    ).rejects.toMatchObject({
      name: 'UpstreamError',
      message: expect.stringContaining(
        'runtime lost: local snapshot on node ip-10-0-159-226 is gone',
      ),
    });
  });

  it('hands the recorded failure through and resolves when the turn exists — the poll is its record', async () => {
    // What gazelle actually produced: the submitted task, the failed status
    // carrying the runtime's words, then the error. The turn was recorded, so
    // the caller reconciles through the poll; the failed status it received
    // is what the page renders meanwhile.
    const onEvent = jest.fn();
    fetchMock.mockResolvedValue(
      sseResponse([
        submitted,
        runtimeFailed,
        { error: { code: 'Internal', message: ATENET } },
      ]),
    );

    // How it ended goes back too: a lost runtime's words are what keep the
    // caller from resubscribing to a turn that failed with them.
    await expect(
      client().streamMessage('gazelle', 'abc123', AGENT, MESSAGE, onEvent),
    ).resolves.toEqual({ error: ATENET });
    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(onEvent).toHaveBeenLastCalledWith(runtimeFailed);
  });
});

describe('KagentApiClient — the token a turn goes out with', () => {
  const MINUTE = 60_000;
  const T0 = new Date('2026-10-19T06:30:00Z').getTime();
  const AGENT = { namespace: 'kagent', name: 'repo-manager' };
  const MESSAGE = { messageId: 'msg-1', text: 'watch the release' };
  const ANSWER = {
    messageId: 'msg-2',
    taskId: 'task-1',
    decision: 'approve' as const,
  };

  /** A 30-minute Dex ID token issued at `issuedAt`. */
  function idToken(name: string, issuedAt: number): string {
    const b64url = (value: object) =>
      btoa(JSON.stringify(value))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    const iat = Math.floor(issuedAt / 1000);
    return `${b64url({ alg: 'RS256' })}.${b64url({
      name,
      iat,
      exp: iat + 30 * 60,
    })}.signature`;
  }

  function minutesLeft(token: string): number {
    const exp = JSON.parse(atob(token.split('.')[1])).exp as number;
    return (exp * 1000 - Date.now()) / MINUTE;
  }

  const fetchMock = jest.fn();
  // The session's token, as Backstage caches it: issued at T0, kept until its
  // last 3 minutes.
  const cachedToken = idToken('cached', T0);
  // The portal's auth providers: a request with `minLifetimeLeft` gets a
  // token refreshed first when the cached one has less of its lifetime left.
  const getCredentials = jest.fn(
    async (_provider: string, options?: { minLifetimeLeft?: number }) => {
      const left = (T0 + 30 * MINUTE - Date.now()) / (30 * MINUTE);
      return options?.minLifetimeLeft && left < options.minLifetimeLeft
        ? { token: idToken('refreshed', Date.now()) }
        : { token: cachedToken };
    },
  );

  function buildClient(
    authProviders: Pick<KubernetesAuthProvidersApi, 'getCredentials'> = {
      getCredentials,
    },
  ) {
    return new KagentApiClient({
      discoveryApi: {
        getBaseUrl: async () => 'http://backend/api/agent-platform',
      },
      fetchApi: { fetch: fetchMock } as unknown as FetchApi,
      kubernetesApi: {
        getCluster: async () => ({
          authProvider: 'oidc',
          oidcTokenProvider: 'oidc-gazelle',
        }),
      } as unknown as KubernetesApi,
      kubernetesAuthProvidersApi:
        authProviders as unknown as KubernetesAuthProvidersApi,
    });
  }

  function sentToken(): string {
    const [, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
    return init.headers[KAGENT_AUTH_HEADER];
  }

  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    fetchMock.mockReset();
    getCredentials.mockClear();
    // 202: accepted and still running, for the unary and streaming routes
    // alike, so no stream has to be faked.
    fetchMock.mockResolvedValue({
      ok: true,
      status: 202,
      headers: new Headers(),
      json: async () => ({}),
    } as Response);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    // 24 of the cached token's 30 minutes left: Backstage would keep it for
    // another 21.
    jest.setSystemTime(T0 + 6 * MINUTE);
  });

  afterEach(() => {
    jest.useRealTimers();
    warnSpy.mockRestore();
  });

  it.each([
    [
      'sendMessage',
      (client: KagentApiClient) =>
        client.sendMessage('gazelle', 's1', AGENT, MESSAGE),
    ],
    [
      'streamMessage',
      (client: KagentApiClient) =>
        client.streamMessage('gazelle', 's1', AGENT, MESSAGE, () => {}),
    ],
    [
      'streamAnswer',
      (client: KagentApiClient) =>
        client.streamAnswer('gazelle', 's1', AGENT, ANSWER, () => {}),
    ],
    [
      'answerConfirmation',
      (client: KagentApiClient) =>
        client.answerConfirmation('gazelle', 's1', AGENT, ANSWER),
    ],
  ])(
    '%s asks for a token with 25 of its 30 minutes left, and sends one',
    async (_name, send) => {
      await send(buildClient());

      expect(getCredentials).toHaveBeenCalledWith('oidc.oidc-gazelle', {
        minLifetimeLeft: TURN_TOKEN_MIN_LIFETIME_LEFT,
      });
      expect(sentToken()).not.toBe(cachedToken);
      expect(minutesLeft(sentToken())).toBeGreaterThanOrEqual(25);
      expect(warnSpy).not.toHaveBeenCalled();
    },
  );

  it("keeps reads on the session's cached token", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ data: [] }),
    } as Response);

    await buildClient().listSessions('gazelle');

    expect(getCredentials).toHaveBeenCalledWith('oidc.oidc-gazelle');
    expect(sentToken()).toBe(cachedToken);
  });

  it('still sends a turn whose token could not be refreshed, and says so', async () => {
    // Auth providers that ignore the minimum (Backstage's own), or a refresh
    // that failed: the cached token is all there is.
    jest.setSystemTime(T0 + 20 * MINUTE);
    await buildClient({
      getCredentials: async () => ({ token: cachedToken }),
    }).sendMessage('gazelle', 's1', AGENT, MESSAGE);

    expect(sentToken()).toBe(cachedToken);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        "kagent turn on installation 'gazelle' sent with a token that has 33% of its lifetime left",
      ),
    );
  });
});
