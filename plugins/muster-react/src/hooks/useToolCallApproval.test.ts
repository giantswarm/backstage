import { act, renderHook, waitFor } from '@testing-library/react';
import type { ApprovalView } from '@giantswarm/backstage-plugin-gs-common';

import { useToolCallApproval } from './useToolCallApproval';

const getApproval = jest.fn(async (url: string) => ({
  view: { id: url } as unknown as ApprovalView,
}));

jest.mock('./useMusterPluginApi', () => ({
  useMusterPluginApi: () => ({ getApproval }),
}));

const page = (id: string) => ({
  url: `https://muster.meadow.example.com/approvals/${id}`,
  message: `Approve ${id}`,
});

describe('useToolCallApproval', () => {
  it('shows requests that arrive together one after the other, cancelling none', async () => {
    const { result } = renderHook(() => useToolCallApproval('meadow'));

    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    act(() => {
      const approvalPage = result.current.startApproval();
      first = approvalPage(page('A'));
      second = approvalPage(page('B'));
    });
    await waitFor(() =>
      expect(result.current.pending?.url).toBe(page('A').url),
    );

    act(() => result.current.settle('accept'));
    await expect(first).resolves.toBe('accept');
    await waitFor(() =>
      expect(result.current.pending?.url).toBe(page('B').url),
    );

    act(() => result.current.settle('decline'));
    await expect(second).resolves.toBe('decline');
    expect(result.current.pending).toBeUndefined();
  });

  it('answers cancel to every request waiting when the page goes', async () => {
    getApproval.mockClear();
    const { result, unmount } = renderHook(() => useToolCallApproval('meadow'));
    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    act(() => {
      const approvalPage = result.current.startApproval();
      first = approvalPage(page('A'));
      second = approvalPage(page('B'));
    });
    await waitFor(() => expect(result.current.pending).toBeDefined());
    // Both requests have been read and wait in the queue.
    await waitFor(() => expect(getApproval).toHaveBeenCalledTimes(2));
    await act(async () => {});

    unmount();
    await expect(first).resolves.toBe('cancel');
    await expect(second).resolves.toBe('cancel');
  });
});

describe('useToolCallApproval cancelAll', () => {
  it('answers cancel to the request on screen and every one waiting', async () => {
    const { result } = renderHook(() => useToolCallApproval('meadow'));
    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    act(() => {
      const approvalPage = result.current.startApproval();
      first = approvalPage(page('A'));
      second = approvalPage(page('B'));
    });
    await waitFor(() => expect(result.current.pending).toBeDefined());
    await act(async () => {});

    act(() => result.current.cancelAll());
    await expect(first).resolves.toBe('cancel');
    await expect(second).resolves.toBe('cancel');
    expect(result.current.pending).toBeUndefined();

    // A request after it is the only one on screen.
    act(() => {
      void result.current.startApproval()(page('C'));
    });
    await waitFor(() =>
      expect(result.current.pending?.url).toBe(page('C').url),
    );
  });

  it('cancels a request that muster makes after the action was cancelled', async () => {
    getApproval.mockClear();
    const { result } = renderHook(() => useToolCallApproval('meadow'));
    // Left before muster asked: the call has not reached its approval page.
    const approvalPage = result.current.startApproval();
    act(() => result.current.cancelAll());

    await expect(approvalPage(page('A'))).resolves.toBe('cancel');
    expect(getApproval).not.toHaveBeenCalled();
    expect(result.current.pending).toBeUndefined();
  });

  it('cancels a request that is being read when the action is cancelled', async () => {
    let answer!: () => void;
    getApproval.mockImplementationOnce(async url => {
      await new Promise<void>(resolve => {
        answer = resolve;
      });
      return { view: { id: url } as unknown as ApprovalView };
    });
    const { result } = renderHook(() => useToolCallApproval('meadow'));
    const asked = result.current.startApproval()(page('A'));
    act(() => result.current.cancelAll());
    await act(async () => answer());

    await expect(asked).resolves.toBe('cancel');
    expect(result.current.pending).toBeUndefined();
  });
});
