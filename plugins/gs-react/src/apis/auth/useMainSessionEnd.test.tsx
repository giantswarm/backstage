import type { PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { TestApiProvider } from '@backstage/frontend-test-utils';
import { gsAuthProvidersApiRef } from './authApi';
import type { MainSessionEnd, MainSessionEndReason } from './authApi';
import { useMainSessionEnd } from './useMainSessionEnd';

class FakeMainSessionEnd implements MainSessionEnd {
  private current: MainSessionEndReason | undefined;
  private readonly listeners = new Set<() => void>();

  reason() {
    return this.current;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  record(reason: MainSessionEndReason) {
    this.set(reason);
  }

  clear() {
    this.set(undefined);
  }

  private set(reason: MainSessionEndReason | undefined) {
    this.current = reason;
    this.listeners.forEach(listener => listener());
  }
}

describe('useMainSessionEnd', () => {
  it('follows the store', () => {
    const store = new FakeMainSessionEnd();
    const wrapper = ({ children }: PropsWithChildren<{}>) => (
      <TestApiProvider
        apis={[[gsAuthProvidersApiRef, { getMainSessionEnd: () => store }]]}
      >
        {children}
      </TestApiProvider>
    );
    const { result } = renderHook(() => useMainSessionEnd(), { wrapper });
    expect(result.current).toBeUndefined();

    act(() => store.record('signed-in-elsewhere'));
    expect(result.current).toBe('signed-in-elsewhere');

    act(() => store.clear());
    expect(result.current).toBeUndefined();
  });

  it('is undefined where the app has no auth providers API', () => {
    const { result } = renderHook(() => useMainSessionEnd(), {
      wrapper: ({ children }: PropsWithChildren<{}>) => (
        <TestApiProvider apis={[]}>{children}</TestApiProvider>
      ),
    });
    expect(result.current).toBeUndefined();
  });
});
