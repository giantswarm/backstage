import { act, renderHook } from '@testing-library/react';
import {
  HEADING_DOWN_PX,
  NEAR_END_PX,
  TURN_BACK_PX,
  useHeadingDown,
} from './useHeadingDown';

const VIEW = 800;
const PAGE = 10000;

// jsdom has no scrollingElement; the hook falls back to <html> as well.
const root = () =>
  (document.scrollingElement ?? document.documentElement) as HTMLElement;

function scrollTo(top: number) {
  root().scrollTop = top;
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
}

/** Scrolls from `from` to `to` in steps, as a swipe does. */
function swipe(from: number, to: number, step = 100) {
  const sign = Math.sign(to - from);
  for (
    let top = from + sign * step;
    sign * (to - top) >= 0;
    top += sign * step
  ) {
    scrollTo(top);
  }
}

describe('useHeadingDown', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: VIEW,
    });
    Object.defineProperty(root(), 'scrollHeight', {
      configurable: true,
      value: PAGE,
    });
    root().scrollTop = 1000;
  });

  it('starts after a steady scroll down, far from the end', () => {
    const { result } = renderHook(() => useHeadingDown(true));

    swipe(1000, 1000 + HEADING_DOWN_PX - 100);
    expect(result.current).toBe(false);

    swipe(1000 + HEADING_DOWN_PX - 100, 1000 + HEADING_DOWN_PX);
    expect(result.current).toBe(true);
  });

  it('ends when the reader turns back up', () => {
    const { result } = renderHook(() => useHeadingDown(true));
    swipe(1000, 1000 + HEADING_DOWN_PX);
    expect(result.current).toBe(true);

    scrollTo(1000 + HEADING_DOWN_PX - TURN_BACK_PX - 1);

    expect(result.current).toBe(false);
  });

  it('shrugs off a wobble back up on the way down', () => {
    const { result } = renderHook(() => useHeadingDown(true));
    swipe(1000, 1300);
    scrollTo(1300 - TURN_BACK_PX + 4);
    swipe(1300 - TURN_BACK_PX + 4, 1000 + HEADING_DOWN_PX + TURN_BACK_PX, 4);

    expect(result.current).toBe(true);
  });

  it('ends near the end, where there is nothing left to jump to', () => {
    const { result } = renderHook(() => useHeadingDown(true));
    const end = PAGE - VIEW;
    root().scrollTop = end - 2000;
    swipe(end - 2000, end - NEAR_END_PX - 100);
    expect(result.current).toBe(true);

    swipe(end - NEAR_END_PX - 100, end);

    expect(result.current).toBe(false);
  });

  it('stays off while disabled', () => {
    const { result } = renderHook(() => useHeadingDown(false));

    swipe(1000, 1000 + HEADING_DOWN_PX * 2);

    expect(result.current).toBe(false);
  });
});
