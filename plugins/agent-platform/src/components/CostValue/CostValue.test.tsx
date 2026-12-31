import { render, screen } from '@testing-library/react';
import { CostValue, UNPRICED_REASON } from './CostValue';

describe('CostValue', () => {
  it('says why a cost is unknown', () => {
    render(<CostValue usd={undefined} />);
    expect(screen.getByText('N/A')).toHaveAttribute('title', UNPRICED_REASON);
  });

  it('shows zero spend as a cost, not as unknown', () => {
    render(<CostValue usd={0} />);
    expect(screen.getByText('$0.00')).toBeInTheDocument();
    expect(screen.queryByTitle(UNPRICED_REASON)).not.toBeInTheDocument();
  });
});
