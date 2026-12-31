import { render, screen } from '@testing-library/react';
import { CostFigure, UNKNOWN_COST_REASON } from './CostFigure';

describe('CostFigure', () => {
  it('says why a cost is unknown', () => {
    render(<CostFigure usd={undefined} />);
    expect(screen.getByText('N/A')).toHaveAttribute(
      'title',
      UNKNOWN_COST_REASON,
    );
  });

  it('shows zero spend as a cost, not as unknown', () => {
    render(<CostFigure usd={0} />);
    expect(screen.getByText('$0.00')).toBeInTheDocument();
    expect(screen.queryByTitle(UNKNOWN_COST_REASON)).not.toBeInTheDocument();
  });
});
