import { Writable } from 'node:stream';
import {
  coreServices,
  createServiceFactory,
} from '@backstage/backend-plugin-api';
import {
  mockServices,
  ServiceFactoryTester,
} from '@backstage/backend-test-utils';
import Sentry from 'winston-sentry-log';
import { rootLogger } from './rootLogger';

// The secrets are the values under `secrets`; the real enumerator reads the
// config schemas of every package, which is slow and not what is tested here.
jest.mock('@backstage/backend-defaults/rootConfig', () => ({
  createConfigSecretEnumerator: async () => (config: any) =>
    new Set(Object.values(config.getOptionalConfig('secrets')?.get() ?? {})),
}));

// No Sentry client: the test reads the options the transport gets.
jest.mock('winston-sentry-log', () =>
  jest.fn().mockImplementation(
    () =>
      new (jest.requireActual('node:stream').Writable)({
        objectMode: true,
        write: (_chunk: unknown, _encoding: unknown, callback: () => void) =>
          callback(),
      }) as Writable,
  ),
);

const sentry = {
  dsn: 'https://key@sentry.example.com/1',
  environment: 'test',
  tracesSampleRate: 0,
};

describe('rootLogger', () => {
  it('redacts the config secrets in Sentry events, also after a config change', async () => {
    const config = mockServices.rootConfig({
      data: {
        backend: { errorReporter: { sentry } },
        secrets: { first: 'first-secret-value' },
      },
    });
    await ServiceFactoryTester.from(rootLogger, {
      dependencies: [
        createServiceFactory({
          service: coreServices.rootConfig,
          deps: {},
          factory: () => config,
        }),
      ],
    }).getSubject();

    const { beforeSend } = jest.mocked(Sentry).mock.calls[0][0].config as any;
    const message = 'with first-secret-value and second-secret-value';
    expect(beforeSend({ message }).message).toBe(
      'with *** and second-secret-value',
    );

    config.update({
      data: {
        backend: { errorReporter: { sentry } },
        secrets: { second: 'second-secret-value' },
      },
    });
    expect(beforeSend({ message }).message).toBe('with *** and ***');
  });
});
