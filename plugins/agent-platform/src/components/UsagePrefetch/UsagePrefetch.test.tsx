import { act, render } from '@testing-library/react';
import { UsagePrefetch } from './UsagePrefetch';
import {
  USAGE_PREFETCH_DELAY_MS,
  rememberUsageWindowDays,
} from '../../lib/usagePrefetch';

/** The Cost tab reads each prefetch made, and whether they answered. */
const reads: Array<{ days?: number; comparePrevious?: boolean }> = [];
let loading = true;

jest.mock('../../hooks/useLlmUsageView', () => ({
  useLlmUsageView: (options: { days?: number; comparePrevious?: boolean }) => {
    reads.push({
      days: options.days,
      comparePrevious: options.comparePrevious,
    });
    return { state: loading ? 'loading' : 'ready', installation: 'gazelle' };
  },
}));

jest.mock('../../hooks/useUsageOrganizations', () => ({
  useUsageOrganizations: () => ({ isLoading: false }),
}));

jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  SharedInstallationScope: ({ children }: { children: unknown }) => children,
}));

beforeEach(() => {
  jest.useFakeTimers();
  reads.length = 0;
  loading = true;
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('UsagePrefetch', () => {
  it("reads the Cost tab's figures after a delay", () => {
    render(<UsagePrefetch />);
    expect(reads).toHaveLength(0);

    act(() => {
      jest.advanceTimersByTime(USAGE_PREFETCH_DELAY_MS);
    });

    expect(reads.at(-1)).toEqual({ days: 30, comparePrevious: true });
  });

  it('reads the window last chosen after the default one, then stops', () => {
    rememberUsageWindowDays(localStorage, 90);
    const { rerender } = render(<UsagePrefetch />);
    act(() => {
      jest.advanceTimersByTime(USAGE_PREFETCH_DELAY_MS);
    });
    expect(reads.at(-1)?.days).toBe(30);

    loading = false;
    rerender(<UsagePrefetch />);
    expect(reads.some(read => read.days === 90)).toBe(true);

    // Both answered: nothing stays mounted to refetch them.
    reads.length = 0;
    rerender(<UsagePrefetch />);
    expect(reads).toHaveLength(0);
  });

  it('claims nothing when the page is left before the delay', () => {
    render(<UsagePrefetch />).unmount();
    render(<UsagePrefetch />);
    act(() => {
      jest.advanceTimersByTime(USAGE_PREFETCH_DELAY_MS);
    });
    expect(reads.at(-1)?.days).toBe(30);
  });

  it('reads once per interval in a tab', () => {
    const first = render(<UsagePrefetch />);
    act(() => {
      jest.advanceTimersByTime(USAGE_PREFETCH_DELAY_MS);
    });
    first.unmount();
    reads.length = 0;

    render(<UsagePrefetch />);
    act(() => {
      jest.advanceTimersByTime(USAGE_PREFETCH_DELAY_MS);
    });
    expect(reads).toHaveLength(0);
  });
});
