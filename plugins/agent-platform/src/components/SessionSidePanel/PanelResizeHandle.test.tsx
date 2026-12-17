import { act, fireEvent, render, screen } from '@testing-library/react';
import { PanelResizeHandle } from './PanelResizeHandle';
import {
  clampSidePanelWidth,
  resetSidePanelWidth,
  SIDE_PANEL_WIDTH_STORAGE_KEY,
  sidePanelMaxWidth,
  useSidePanelWidth,
} from './useSidePanelWidth';

function setWindowWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  });
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
}

function Width() {
  const { width } = useSidePanelWidth();
  return <output aria-label="width">{width}</output>;
}

function renderHandle() {
  render(
    <>
      <PanelResizeHandle controls="panel" />
      <Width />
    </>,
  );
  return screen.getByRole('separator', { name: 'Resize panel' });
}

const shown = () => Number(screen.getByLabelText('width').textContent);

describe('side panel width', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetSidePanelWidth();
    setWindowWidth(1600);
  });

  it('keeps between 320px and half the window, at most 960px', () => {
    expect(sidePanelMaxWidth(1280)).toBe(640);
    expect(sidePanelMaxWidth(2560)).toBe(960);
    expect(sidePanelMaxWidth(500)).toBe(320);
    expect(clampSidePanelWidth(100, 1600)).toBe(320);
    expect(clampSidePanelWidth(900, 1600)).toBe(800);
    expect(clampSidePanelWidth(500.4, 1600)).toBe(500);
  });

  it('is a separator with its bounds, and moves in steps with the arrow keys', () => {
    const edge = renderHandle();
    expect(edge).toHaveAttribute('aria-orientation', 'vertical');
    expect(edge).toHaveAttribute('aria-controls', 'panel');
    expect(edge).toHaveAttribute('aria-valuenow', '420');
    expect(edge).toHaveAttribute('aria-valuemin', '320');
    expect(edge).toHaveAttribute('aria-valuemax', '800');

    // The edge is the panel's left one: Left widens it.
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(shown()).toBe(436);
    fireEvent.keyDown(edge, { key: 'ArrowRight', shiftKey: true });
    expect(shown()).toBe(372);
    fireEvent.keyDown(edge, { key: 'End' });
    expect(shown()).toBe(800);
    fireEvent.keyDown(edge, { key: 'Home' });
    expect(shown()).toBe(320);
  });

  it('returns to 420px on a double click', () => {
    const edge = renderHandle();
    fireEvent.keyDown(edge, { key: 'End' });
    fireEvent.doubleClick(edge);
    expect(shown()).toBe(420);
    expect(
      window.localStorage.getItem(SIDE_PANEL_WIDTH_STORAGE_KEY),
    ).toBeNull();
  });

  it('remembers the width per browser', () => {
    const edge = renderHandle();
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(window.localStorage.getItem(SIDE_PANEL_WIDTH_STORAGE_KEY)).toBe(
      '436',
    );

    resetSidePanelWidth();
    render(<Width />);
    expect(screen.getAllByLabelText('width')[1]).toHaveTextContent('436');
  });

  it('clamps a remembered width the window cannot hold, and again as the window changes', () => {
    window.localStorage.setItem(SIDE_PANEL_WIDTH_STORAGE_KEY, '900');
    renderHandle();
    expect(shown()).toBe(800);

    setWindowWidth(1300);
    expect(shown()).toBe(650);
    // The chosen width returns once the window holds it.
    setWindowWidth(2000);
    expect(shown()).toBe(900);
  });

  it('falls back to 420px when storage is blocked or holds nonsense', () => {
    window.localStorage.setItem(SIDE_PANEL_WIDTH_STORAGE_KEY, 'wide');
    renderHandle();
    expect(shown()).toBe(420);

    const getItem = jest
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    const setItem = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    resetSidePanelWidth();
    render(<Width />);
    expect(screen.getAllByLabelText('width')[1]).toHaveTextContent('420');
    fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowLeft' });
    expect(screen.getAllByLabelText('width')[1]).toHaveTextContent('436');
    getItem.mockRestore();
    setItem.mockRestore();
  });

<<<<<<< HEAD
  it("keeps a wider chosen width when a resize ends at the page's own cap", () => {
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0);
      return 1;
    });
    // Chosen 900; the window holds 800; the page (the wizard frame) caps it
    // at 700, so 700 is shown.
    window.localStorage.setItem(SIDE_PANEL_WIDTH_STORAGE_KEY, '900');
    render(
      <>
        <PanelResizeHandle controls="panel" width={700} maxWidth={700} />
        <Width />
      </>,
    );
    const edge = screen.getByRole('separator', { name: 'Resize panel' });
    const stored = () =>
      window.localStorage.getItem(SIDE_PANEL_WIDTH_STORAGE_KEY);

    fireEvent.keyDown(edge, { key: 'End' });
    expect(stored()).toBe('900');
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(stored()).toBe('900');
    fireEvent.pointerDown(edge, { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 700, pointerId: 1 });
    fireEvent.pointerUp(edge, { pointerId: 1 });
    expect(stored()).toBe('900');
    // Elsewhere, the session panel still opens at the chosen width as the
    // window holds it.
    expect(shown()).toBe(800);

    // A width within the page's range is a choice, and is remembered.
    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(stored()).toBe('684');
    jest.mocked(window.requestAnimationFrame).mockRestore();
  });

=======
>>>>>>> origin/main
  it('previews a drag and remembers it on release', () => {
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0);
      return 1;
    });
    const edge = renderHandle();
    fireEvent.pointerDown(edge, { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 900, pointerId: 1 });
    expect(shown()).toBe(520);
    expect(
      window.localStorage.getItem(SIDE_PANEL_WIDTH_STORAGE_KEY),
    ).toBeNull();
    fireEvent.pointerUp(edge, { pointerId: 1 });
    expect(window.localStorage.getItem(SIDE_PANEL_WIDTH_STORAGE_KEY)).toBe(
      '520',
    );
    jest.mocked(window.requestAnimationFrame).mockRestore();
  });
});
