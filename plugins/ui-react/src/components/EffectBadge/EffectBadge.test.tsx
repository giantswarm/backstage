import { render, screen } from '@testing-library/react';
import { EffectBadge } from './EffectBadge';

describe('EffectBadge', () => {
  it('says a reading tool reads', () => {
    render(<EffectBadge effect="reads" />);
    expect(screen.getByText('Reads')).toBeInTheDocument();
  });

  it('says a writing tool changes things, set apart from reads', () => {
    render(
      <>
        <EffectBadge effect="reads" />
        <EffectBadge effect="changes" />
      </>,
    );
    const reads = screen.getByText('Reads').closest('.bui-Badge');
    const changes = screen.getByText('Changes things').closest('.bui-Badge');
    expect(reads).not.toBeNull();
    expect(changes).not.toBeNull();
    expect(changes?.className).not.toBe(reads?.className);
  });

  it('draws the compact size where asked', () => {
    render(
      <>
        <EffectBadge effect="reads" />
        <EffectBadge effect="changes" />
        <EffectBadge effect="changes" size="compact" />
      </>,
    );
    const [small, compact] = screen
      .getAllByText('Changes things')
      .map(badge => badge.classList);
    expect([...small].some(c => /compact/.test(c))).toBe(false);
    expect([...compact].some(c => /compact/.test(c))).toBe(true);
  });

  it('explains the effect as a property of the tool, in text', () => {
    render(<EffectBadge effect="changes" />);
    expect(
      screen.getByText(/can change things, or its server does not say/),
    ).toBeInTheDocument();
    expect(
      screen.getByTitle(/This tool can change things/),
    ).toBeInTheDocument();
  });

  it('draws the same icon at every size: an eye for reads, a bolt for changes', () => {
    render(
      <>
        <EffectBadge effect="reads" />
        <EffectBadge effect="reads" size="compact" />
        <EffectBadge effect="changes" />
        <EffectBadge effect="changes" size="compact" />
      </>,
    );
    for (const badge of screen.getAllByText('Reads')) {
      expect(badge.querySelector('svg.lucide-eye')).toHaveAttribute(
        'aria-hidden',
        'true',
      );
    }
    for (const badge of screen.getAllByText('Changes things')) {
      expect(badge.querySelector('svg.lucide-zap')).toHaveAttribute(
        'aria-hidden',
        'true',
      );
    }
  });

  it('speaks of a workflow where it marks one', () => {
    render(<EffectBadge effect="reads" subject="workflow" />);
    expect(
      screen.getByTitle('This workflow only reads: every step does.'),
    ).toBeInTheDocument();
  });

  it('leaves its explanation to what is around it without a hint', () => {
    render(<EffectBadge effect="changes" hint={false} />);
    const badge = screen.getByText('Changes things');
    expect(badge).toHaveTextContent(/^Changes things$/);
    expect(badge.closest('[title]')).toBeNull();
    expect(badge.querySelector('svg.lucide-zap')).not.toBeNull();
  });
});
