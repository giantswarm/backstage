import { act, render, screen } from '@testing-library/react';
import { resetSidePanelSlot, useSidePanelSlot } from './useSidePanelSlot';

function Probe({
  name,
  open,
  raise,
}: {
  name: string;
  open: boolean;
  raise?: number;
}) {
  const shown = useSidePanelSlot(open, raise);
  return <div data-testid={name}>{shown ? 'shown' : 'hidden'}</div>;
}

function Pair({ a, b, raiseA }: { a: boolean; b: boolean; raiseA?: number }) {
  return (
    <>
      <Probe name="a" open={a} raise={raiseA} />
      <Probe name="b" open={b} />
    </>
  );
}

describe('useSidePanelSlot', () => {
  beforeEach(() => resetSidePanelSlot());

  it('shows only the panel opened last, and the other again once it closes', () => {
    const { rerender } = render(<Pair a b={false} />);
    expect(screen.getByTestId('a')).toHaveTextContent('shown');

    rerender(<Pair a b />);
    expect(screen.getByTestId('a')).toHaveTextContent('hidden');
    expect(screen.getByTestId('b')).toHaveTextContent('shown');

    rerender(<Pair a b={false} />);
    expect(screen.getByTestId('a')).toHaveTextContent('shown');
    expect(screen.getByTestId('b')).toHaveTextContent('hidden');
  });

  it('takes the slot back when raised again', () => {
    const { rerender } = render(<Pair a b={false} raiseA={1} />);
    rerender(<Pair a b raiseA={1} />);
    expect(screen.getByTestId('a')).toHaveTextContent('hidden');

    act(() => rerender(<Pair a b raiseA={2} />));
    expect(screen.getByTestId('a')).toHaveTextContent('shown');
    expect(screen.getByTestId('b')).toHaveTextContent('hidden');
  });

  it('gives the slot up on unmount', () => {
    const { rerender } = render(<Pair a b />);
    rerender(<Probe name="a" open />);
    expect(screen.getByTestId('a')).toHaveTextContent('shown');
  });
});
