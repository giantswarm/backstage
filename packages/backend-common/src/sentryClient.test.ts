import { ConfigReader } from '@backstage/config';
import Sentry from 'winston-sentry-log';
import { getSentryTransportConfig } from './rootLogger';
import { createSecretRedacter } from './secretRedacter';

// The real Sentry client, as the transport sets it up, with the events it
// would send collected here instead.
const sent: any[] = [];
let delivered: () => void = () => {};

class CollectingTransport {
  sendEvent(event: unknown) {
    sent.push(event);
    delivered();
    return Promise.resolve({ status: 'success' });
  }
  close() {
    return Promise.resolve(true);
  }
}

const secret = 'ghp_secret-across-the-cut-0123456789';
const redacter = createSecretRedacter();
redacter.add([secret]);

const transport = new Sentry({
  config: {
    ...getSentryTransportConfig(
      new ConfigReader({
        backend: {
          errorReporter: {
            sentry: {
              dsn: 'https://key@sentry.example.com/1',
              environment: 'test',
              tracesSampleRate: 0,
            },
          },
        },
      }),
      redacter,
    )!,
    transport: CollectingTransport,
    defaultIntegrations: false,
  },
  level: 'warn',
});

async function send(info: Record<string, unknown>) {
  const arrived = new Promise<void>(resolve => {
    delivered = resolve;
  });
  transport.log(info as any, () => {});
  await arrived;
  return sent[sent.length - 1];
}

describe('the Sentry client with the transport config', () => {
  // The secret starts at character 240: Sentry's own cut at 250 would keep
  // its first ten characters.
  const message = `${'x'.repeat(240)}${secret} and more`;

  it('redacts a secret across the 250-character cut of a message', async () => {
    const event = await send({ level: 'warn', message });
    expect(event.message).toBe(
      `${'x'.repeat(240)}***${' and more'.slice(0, 7)}...`,
    );
    expect(JSON.stringify(event)).not.toContain(secret.slice(0, 10));
  });

  it('redacts a secret across the cut of an exception value', async () => {
    const event = await send({ level: 'error', message });
    expect(event.exception.values[0].value).toBe(
      `${'x'.repeat(240)}***${' and more'.slice(0, 7)}...`,
    );
    expect(JSON.stringify(event)).not.toContain(secret.slice(0, 10));
  });

  it('still cuts long messages without secrets at 250 characters', async () => {
    const event = await send({ level: 'warn', message: 'y'.repeat(300) });
    expect(event.message).toBe(`${'y'.repeat(250)}...`);
  });
});
