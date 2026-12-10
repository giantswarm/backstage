import { act, renderHook } from '@testing-library/react';
import { SHELL_READING_BACK_ATTRIBUTE } from '@giantswarm/backstage-plugin-ui-react';
import {
  READING_BACK_ENTER_PX,
  READING_BACK_LEAVE_PX,
  useReadingBack,
} from './useReadingBack';

const VIEW = 800;
const PAGE = 5000;

/** Puts the page's end `below` px under the visible part and scrolls. */
function scrollTo(below: number) {
  // jsdom has no scrollingElement; the hook falls back to <html> as well.
  const root = (document.scrollingElement ??
    document.documentElement) as HTMLElement;
  Object.defineProperty(root, 'scrollHeight', {
    configurable: true,
    value: PAGE,
  });
  root.scrollTop = PAGE - VIEW - below;
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
}

describe('useReadingBack', () => {
  let frames: FrameRequestCallback[] = [];

  beforeEach(() => {
    frames = [];
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: VIEW,
    });
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      frames.push(callback);
      return frames.length;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    document.documentElement.removeAttribute(SHELL_READING_BACK_ATTRIBUTE);
  });

  const flush = () =>
    act(() => {
      frames.splice(0).forEach(callback => callback(0));
    });

  it('starts once the reader scrolls well above the end, and marks the page', () => {
    const { result } = renderHook(() => useReadingBack(true));
    expect(result.current).toBe(false);

    scrollTo(READING_BACK_ENTER_PX - 1);
    flush();
    expect(result.current).toBe(false);

    scrollTo(READING_BACK_ENTER_PX + 1);
    flush();
    expect(result.current).toBe(true);
    expect(
      document.documentElement.hasAttribute(SHELL_READING_BACK_ATTRIBUTE),
    ).toBe(true);
  });

  it('ends only close to the end again, so the bar cannot flap', () => {
    const { result } = renderHook(() => useReadingBack(true));
    scrollTo(READING_BACK_ENTER_PX + 100);
    flush();

    scrollTo(READING_BACK_LEAVE_PX + 1);
    flush();
    expect(result.current).toBe(true);

    scrollTo(READING_BACK_LEAVE_PX - 1);
    flush();
    expect(result.current).toBe(false);
    expect(
      document.documentElement.hasAttribute(SHELL_READING_BACK_ATTRIBUTE),
    ).toBe(false);
  });

  it('does nothing while disabled, and lets go when disabled', () => {
    const { result, rerender } = renderHook(
      ({ enabled }) => useReadingBack(enabled),
      { initialProps: { enabled: true } },
    );
    scrollTo(READING_BACK_ENTER_PX + 100);
    flush();
    expect(result.current).toBe(true);

    rerender({ enabled: false });
    expect(result.current).toBe(false);

    scrollTo(READING_BACK_ENTER_PX + 200);
    flush();
    expect(result.current).toBe(false);
  });

  it.each(['resize', 'scrollend', 'touchend'])(
    'ends at the end on a %s with no scroll event after it',
    type => {
      const { result } = renderHook(() => useReadingBack(true));
      scrollTo(READING_BACK_ENTER_PX + 100);
      flush();
      expect(result.current).toBe(true);

      // The page reaches its end without a scroll event (a toolbar folding
      // in at the end of a swipe), then the browser says something else.
      const root = (document.scrollingElement ??
        document.documentElement) as HTMLElement;
      root.scrollTop = PAGE - VIEW;
      act(() => {
        window.dispatchEvent(new Event(type));
      });
      flush();

      expect(result.current).toBe(false);
    },
  );

  it('measures once on switching on, without waiting for a scroll', () => {
    scrollTo(READING_BACK_ENTER_PX + 100);
    const { result, rerender } = renderHook(
      ({ enabled }) => useReadingBack(enabled),
      { initialProps: { enabled: false } },
    );
    flush();
    expect(result.current).toBe(false);

    rerender({ enabled: true });
    flush();

    expect(result.current).toBe(true);
  });

  it('takes the mark off the page when it unmounts', () => {
    const { unmount } = renderHook(() => useReadingBack(true));
    scrollTo(READING_BACK_ENTER_PX + 100);
    flush();

    unmount();

    expect(
      document.documentElement.hasAttribute(SHELL_READING_BACK_ATTRIBUTE),
    ).toBe(false);
  });
});
