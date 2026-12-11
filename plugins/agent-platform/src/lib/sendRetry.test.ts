import { sendNotAcceptedError } from '../apis';
import {
  SEND_RETRY_BUDGET_MS,
  sendRetryDelay,
  sendUntilAccepted,
} from './sendRetry';

describe('sendRetryDelay', () => {
  it('backs off from one second, doubling to eight', () => {
    expect([0, 1, 2, 3, 4].map(retry => sendRetryDelay(retry, 100, 0))).toEqual(
      [1_000, 2_000, 4_000, 8_000, 8_000],
    );
  });

  it('waits as long as kagent asks when that is longer, up to ten seconds', () => {
    expect(sendRetryDelay(0, 3_000, 0)).toBe(3_000);
    expect(sendRetryDelay(0, 60_000, 0)).toBe(10_000);
  });

  it('stops once the pause would end after the budget', () => {
    expect(sendRetryDelay(4, undefined, SEND_RETRY_BUDGET_MS - 8_000)).toBe(
      8_000,
    );
    expect(
      sendRetryDelay(4, undefined, SEND_RETRY_BUDGET_MS - 7_999),
    ).toBeUndefined();
  });
});

describe('sendUntilAccepted', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('answers the first send that kagent takes', async () => {
    const send = jest
      .fn()
      .mockRejectedValueOnce(sendNotAcceptedError(100))
      .mockResolvedValueOnce('taken');
    const onRetrying = jest.fn();

    const sending = sendUntilAccepted(send, { onRetrying });
    await jest.advanceTimersByTimeAsync(1_000);

    await expect(sending).resolves.toBe('taken');
    expect(send).toHaveBeenCalledTimes(2);
    expect(onRetrying).toHaveBeenCalledTimes(1);
  });

  it('rejects any other failure at once', async () => {
    const busy = Object.assign(new Error('still working'), {
      name: 'ConflictError',
    });
    const send = jest.fn().mockRejectedValue(busy);

    await expect(sendUntilAccepted(send)).rejects.toBe(busy);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('stops waiting when the send is aborted', async () => {
    const refusal = sendNotAcceptedError(100);
    const send = jest.fn().mockRejectedValue(refusal);
    const control = new AbortController();

    const sending = sendUntilAccepted(send, { signal: control.signal });
    await jest.advanceTimersByTimeAsync(0);
    control.abort();

    await expect(sending).rejects.toBe(refusal);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
