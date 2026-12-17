import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  resetSidePanelWidth,
  SIDE_PANEL_WIDTH_STORAGE_KEY,
} from './useSidePanelWidth';
import {
  SessionSidePanel,
  type SessionSidePanelProps,
} from './SessionSidePanel';

function renderPanel(props: Partial<SessionSidePanelProps> = {}) {
  const onClose = jest.fn();
  render(
    <SessionSidePanel
      isOpen
      onClose={onClose}
      docked
      label="Helper chat"
      agentName="Helper"
      description="Answers questions about this page."
      closeLabel="Close helper"
      {...props}
    >
      <p>Body</p>
    </SessionSidePanel>,
  );
  return { onClose };
}

describe('SessionSidePanel', () => {
  it('docked, is a complementary region with the description and an icon close button', async () => {
    const { onClose } = renderPanel();
    const region = screen.getByRole('complementary', { name: 'Helper chat' });
    expect(region).toHaveTextContent('Answers questions about this page.');
    expect(region).toHaveTextContent('Body');
    await userEvent.click(screen.getByRole('button', { name: 'Close helper' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('undocked, is a modal dialog with a labelled close button, closed by Escape', async () => {
    const { onClose } = renderPanel({
      docked: false,
      modalCloseLabel: 'Back to page',
    });
    const dialog = screen.getByRole('dialog', { name: 'Helper chat' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).not.toHaveTextContent('Answers questions about this page.');
    await userEvent.click(screen.getByRole('button', { name: 'Back to page' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByText('Body'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('undocked, takes focus on its first opening, so Escape works at once', () => {
    const { onClose } = renderPanel({ docked: false });
    const dialog = screen.getByRole('dialog', { name: 'Helper chat' });
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('docked, leaves focus on the page on its first opening', () => {
    renderPanel();
    expect(
      screen.getByRole('complementary', { name: 'Helper chat' }),
    ).not.toHaveFocus();
  });

  it('makes the rest of the page inert while a modal is open, and undoes it on close', () => {
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    const { rerender } = render(
      <SessionSidePanel
        isOpen
        onClose={jest.fn()}
        docked={false}
        label="Helper chat"
        agentName="Helper"
        closeLabel="Close helper"
      >
        <p>Body</p>
      </SessionSidePanel>,
    );
    expect(outside).toHaveAttribute('inert');
    rerender(
      <SessionSidePanel
        isOpen={false}
        onClose={jest.fn()}
        docked={false}
        label="Helper chat"
        agentName="Helper"
        closeLabel="Close helper"
      >
        <p>Body</p>
      </SessionSidePanel>,
    );
    expect(outside).not.toHaveAttribute('inert');
    outside.remove();
  });

  it('closed, stays mounted but hidden', () => {
    renderPanel({ isOpen: false });
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByText('Body', { selector: 'p' })).not.toBeVisible();
  });

  it('shows a chosen width clamped to what the page allows, and keeps it', () => {
    window.localStorage.setItem(SIDE_PANEL_WIDTH_STORAGE_KEY, '900');
    resetSidePanelWidth();
    renderPanel({ maxWidth: 480 });
    expect(
      screen.getByRole('complementary', { name: 'Helper chat' }),
    ).toHaveStyle({ width: '480px' });
    const edge = screen.getByRole('separator', { name: 'Resize panel' });
    expect(edge).toHaveAttribute('aria-valuenow', '480');
    expect(edge).toHaveAttribute('aria-valuemax', '480');
    expect(window.localStorage.getItem(SIDE_PANEL_WIDTH_STORAGE_KEY)).toBe(
      '900',
    );
    window.localStorage.clear();
    resetSidePanelWidth();
  });

  it('has no edge to drag as a modal', () => {
    renderPanel({ docked: false });
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('marks the page while it is a modal, so a dialog it opens shows over it', () => {
    const { unmount } = render(
      <SessionSidePanel
        isOpen
        onClose={() => {}}
        docked={false}
        label="Helper chat"
        agentName="Helper"
        closeLabel="Close helper"
      >
        <p>Body</p>
      </SessionSidePanel>,
    );
    expect(document.body).toHaveAttribute('data-session-side-panel-modal');
    unmount();
    expect(document.body).not.toHaveAttribute('data-session-side-panel-modal');
  });

  it('does not mark the page while docked', () => {
    renderPanel();
    expect(document.body).not.toHaveAttribute('data-session-side-panel-modal');
  });
});
