import { ConfigReader } from '@backstage/config';
import { getLogFormat, getSentryTransportConfig } from './rootLogger';
import { createSecretRedacter } from './secretRedacter';
import { isIgnored, sendToSentry, sentryRedacter } from './sentryTestUtils';

const sentry = {
  dsn: 'https://key@sentry.example.com/1',
  environment: 'test',
  tracesSampleRate: 0,
};

function transportConfig(data: object) {
  return getSentryTransportConfig(
    new ConfigReader(data as any),
    createSecretRedacter(),
  );
}

describe('getSentryTransportConfig', () => {
  it('is undefined without backend Sentry config', () => {
    expect(transportConfig({ app: { releaseVersion: '2.81.5' } })).toBe(
      undefined,
    );
  });

  it('passes the configured release version as the release', () => {
    expect(
      transportConfig({
        app: { releaseVersion: '2.81.5' },
        backend: {
          errorReporter: { sentry: { ...sentry, releaseVersion: '2.81.4' } },
        },
      }),
    ).toMatchObject({ release: '2.81.4', autoSessionTracking: false });
  });

  it('falls back to the app release version', () => {
    expect(
      transportConfig({
        app: { releaseVersion: '2.81.5' },
        backend: { errorReporter: { sentry } },
      }),
    ).toMatchObject({ release: '2.81.5' });
  });

  it('sends no release when no version is configured', () => {
    expect(
      transportConfig({ backend: { errorReporter: { sentry } } })?.release,
    ).toBe(undefined);
  });
});

describe('the Sentry filters', () => {
  it('ignores the startup 503 the errorHandler logs', () => {
    expect(
      isIgnored(
        'Request failed with status 503 Service has not started up yet',
      ),
    ).toBe(true);
  });

  it.each(['created', 'replaced'])(
    'ignores the empty TechDocs index the search engine says was not %s',
    verb => {
      expect(
        isIgnored(
          `Index for techdocs was not ${verb}: indexer received 0 documents`,
        ),
      ).toBe(true);
    },
  );

  it.each([
    'Index for techdocs was not replaced: an error was encountered',
    'Index for software-catalog was not replaced: indexer received 0 documents',
  ])('still reports %s', message => {
    expect(isIgnored(message)).toBe(false);
  });

  it.each(['ECONNREFUSED', 'ETIMEDOUT'])(
    'ignores the proxy library duplicate of a Kubernetes proxy error (%s)',
    code => {
      expect(
        isIgnored(
          `[HPM] Error occurred while proxying request portal.example.com//version to undefined [${code}] (https://nodejs.org/api/errors.html#errors_common_system_errors)`,
        ),
      ).toBe(true);
    },
  );

  it('still reports a failed request of a proxy backend endpoint', () => {
    expect(
      isIgnored(
        '[HPM] Error occurred while proxying request portal.example.com/api/proxy/grafana/api/health to https://grafana.example.com/ [ECONNREFUSED] (https://nodejs.org/api/errors.html#errors_common_system_errors)',
      ),
    ).toBe(false);
  });

  it('still reports the Kubernetes proxy error itself', () => {
    expect(
      isIgnored(
        "Kubernetes proxy error Cluster 'mc-one' request error; caused by Error: connect ECONNREFUSED 10.0.1.2:443",
      ),
    ).toBe(false);
  });

  it('drops an events poll failure caused by the backend starting up', () => {
    expect(
      sendToSentry({
        message:
          'Poll failed for subscription "signals.*", retrying in 1000ms Request failed with 503 Service Unavailable',
        extra: {
          cause: {
            name: 'ServiceUnavailableError',
            message: 'Service has not started up yet',
          },
        },
      }),
    ).toBe(null);
  });

  it('sets the cluster in extra data as a tag', () => {
    expect(
      sendToSentry({
        message: 'Something failed',
        extra: { cluster: 'mc-one' },
      }),
    ).toMatchObject({ tags: { cluster: 'mc-one' } });
  });

  it('still normalizes every other event', () => {
    expect(
      sendToSentry({
        message: 'Processing of component:default/x failed',
      }),
    ).toMatchObject({ message: 'Processing of an entity failed' });
  });
});

describe('getLogFormat', () => {
  it('writes JSON lines with a timestamp in production', () => {
    const info = getLogFormat('production').transform({
      level: 'info',
      message: '"GET /api/catalog HTTP/1.1" 200 12 "-" "-"',
      [Symbol.for('level')]: 'info',
    } as any) as any;

    const line = JSON.parse(info[Symbol.for('message')]);
    expect(line).toMatchObject({ level: 'info' });
    expect(new Date(line.timestamp).toISOString()).toBe(line.timestamp);
  });
});

describe('config secrets in Sentry events', () => {
  const secret = 'ghp_example-secret-1234';

  beforeAll(() => {
    sentryRedacter.add([secret]);
  });

  it('redacts a secret in the message of a warning', () => {
    expect(
      sendToSentry({ message: `Upstream refused token ${secret}` }),
    ).toMatchObject({ message: 'Upstream refused token ***' });
  });

  it('redacts a secret in the exception of an error', () => {
    const event = sendToSentry({
      exception: { values: [{ value: `Request with ${secret} failed` }] },
    });
    expect(event?.exception?.values?.[0]?.value).toBe(
      'Request with *** failed',
    );
  });

  it('redacts a secret in the stack, the extras and a nested cause', () => {
    const event = sendToSentry({
      message: 'Something failed',
      extra: {
        stack: `Error: auth ${secret}\n    at fn (file.js:1:1)`,
        token: secret,
        cause: {
          name: 'Error',
          message: 'outer',
          cause: { name: 'Error', message: `inner ${secret}` },
        },
      },
    });

    expect(JSON.stringify(event)).not.toContain(secret);
    expect(event?.extra).toMatchObject({
      stack: 'Error: auth ***\n    at fn (file.js:1:1)',
      token: '***',
      cause: { message: 'outer', cause: { message: 'inner ***' } },
    });
  });

  it('redacts breadcrumbs, contexts, tags and request data', () => {
    const event = sendToSentry({
      message: 'Something failed',
      tags: { header: secret },
      breadcrumbs: [{ message: `GET /?token=${secret}` }],
      contexts: { upstream: { body: secret } },
      request: { url: `https://example.com/?token=${secret}` },
    } as any);

    expect(JSON.stringify(event)).not.toContain(secret);
  });

  it('redacts the original message kept when normalizing', () => {
    const event = sendToSentry({
      message: `Processing of component:default/x failed: ${secret}`,
    });
    expect(event?.message).toBe('Processing of an entity failed: ***');
    expect(event?.extra?.original_message).toBe(
      'Processing of component:default/x failed: ***',
    );
  });

  it('redacts a secret that a config change adds later', () => {
    const later = 'added-later-secret-5678';
    expect(sendToSentry({ message: `uses ${later}` })).toMatchObject({
      message: `uses ${later}`,
    });

    sentryRedacter.add([later]);
    expect(sendToSentry({ message: `uses ${later}` })).toMatchObject({
      message: 'uses ***',
    });
  });

  it('leaves text without secrets untouched', () => {
    const event = {
      message: 'Something failed',
      extra: { cluster: 'mc-one', count: 3 },
    };
    expect(sendToSentry(event)).toEqual({
      ...event,
      tags: { cluster: 'mc-one' },
    });
  });
});
