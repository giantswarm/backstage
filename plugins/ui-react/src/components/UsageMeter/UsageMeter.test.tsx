import { render, screen } from '@testing-library/react';
import { UsageMeter, usageMeterText } from './UsageMeter';

const cores = (value: number) => `${Math.round(value * 1000)}m`;

describe('usageMeterText', () => {
  it('says what is used of the request, and the limit where set', () => {
    expect(usageMeterText({ used: 0.12, requested: 0.5, format: cores })).toBe(
      '120m of 500m requested (24%)',
    );
    expect(
      usageMeterText({ used: 0.12, requested: 0.5, limit: 1, format: cores }),
    ).toBe('120m of 500m requested (24%) · limit 1000m');
  });

  it('says more than the request, and that none is set', () => {
    expect(usageMeterText({ used: 0.6, requested: 0.5, format: cores })).toBe(
      '600m of 500m requested (120%)',
    );
    expect(usageMeterText({ used: 0.6, format: cores })).toBe(
      '600m, no request set',
    );
  });
});

describe('UsageMeter', () => {
  it('is a meter with its values, scaled to the limit, with a tick at the request', () => {
    const { container } = render(
      <UsageMeter
        label="CPU"
        used={0.12}
        requested={0.5}
        limit={1}
        format={cores}
      />,
    );
    const meter = screen.getByRole('meter', { name: 'CPU' });
    expect(meter).toHaveAttribute('aria-valuenow', '0.12');
    expect(meter).toHaveAttribute('aria-valuemax', '1');
    expect(meter).toHaveAttribute(
      'aria-valuetext',
      '120m of 500m requested (24%) · limit 1000m',
    );
    const [fill, tick] = Array.from(
      container.querySelectorAll<HTMLElement>('[aria-hidden] > div'),
    );
    expect(fill.style.width).toBe('12%');
    expect(tick.style.left).toBe('50%');
  });

  it('fills to the usage past the request, in the warning colour', () => {
    const { container } = render(
      <UsageMeter label="Memory" used={300} requested={200} format={String} />,
    );
    expect(screen.getByRole('meter', { name: 'Memory' })).toHaveAttribute(
      'aria-valuemax',
      '300',
    );
    const fill = container.querySelector<HTMLElement>('[aria-hidden] > div')!;
    expect(fill.style.width).toBe('100%');
    expect(fill.style.backgroundColor).toBe('var(--bui-fg-warning)');
  });

  it('draws no bar without a request or a limit, only the numbers', () => {
    const { container } = render(
      <UsageMeter label="CPU" used={0.2} format={cores} />,
    );
    expect(screen.getByText('200m, no request set')).toBeInTheDocument();
    expect(container.querySelector('[aria-hidden] > div')).toBeNull();
  });
});
