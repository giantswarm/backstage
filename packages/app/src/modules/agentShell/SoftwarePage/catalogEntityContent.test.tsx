import { fireEvent, render, screen } from '@testing-library/react';
import type { Entity } from '@backstage/catalog-model';
import { RelationsGraph } from './catalogEntityContent';

type GraphProps = {
  zoom?: string;
  className?: string;
  onNodeClick?: (node: { id: string }) => void;
};

let lastProps: GraphProps = {};
jest.mock('@backstage/plugin-catalog-graph', () => ({
  Direction: { LEFT_RIGHT: 'LR' },
  EntityRelationsGraph: (props: GraphProps) => {
    lastProps = props;
    return (
      <button
        type="button"
        onClick={() => props.onNodeClick?.({ id: 'component:default/orders' })}
      >
        A node
      </button>
    );
  },
}));

const SYSTEM: Entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'System',
  metadata: { name: 'checkout', namespace: 'default' },
};

describe('RelationsGraph', () => {
  it('turns zoom and pan on at the first press, not before', () => {
    render(<RelationsGraph entity={SYSTEM} onOpen={jest.fn()} />);

    // Until then the wheel scrolls the page, as on the classic tab.
    expect(lastProps.zoom).toBe('disabled');
    expect(
      screen.getByText(/Click the graph to zoom and move it/),
    ).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button', { name: 'A node' }));

    expect(lastProps.zoom).toBe('enabled');
    expect(
      screen.getByText(/Scroll to zoom, drag to move/),
    ).toBeInTheDocument();
  });

  it('sizes the graph to its box', () => {
    render(<RelationsGraph entity={SYSTEM} onOpen={jest.fn()} />);
    expect(lastProps.className).toBeTruthy();
  });

  it('opens another entity on a click, and not the system itself', () => {
    const onOpen = jest.fn();
    render(<RelationsGraph entity={SYSTEM} onOpen={onOpen} />);

    fireEvent.click(screen.getByRole('button', { name: 'A node' }));
    expect(onOpen).toHaveBeenCalledWith({
      kind: 'component',
      namespace: 'default',
      name: 'orders',
    });

    onOpen.mockClear();
    lastProps.onNodeClick?.({ id: 'system:default/checkout' });
    expect(onOpen).not.toHaveBeenCalled();
  });
});
