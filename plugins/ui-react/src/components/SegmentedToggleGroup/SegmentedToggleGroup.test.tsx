import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SegmentedToggleGroup } from './SegmentedToggleGroup';

type Preset = 'recommended' | 'allow-all' | 'ask-all';

function Harness({ onChange }: { onChange: (value: Preset) => void }) {
  const [value, setValue] = useState<Preset | undefined>(undefined);
  return (
    <SegmentedToggleGroup<Preset>
      aria-label="Start from"
      options={[
        { value: 'recommended', label: 'Recommended' },
        { value: 'allow-all', label: 'Allow all' },
        { value: 'ask-all', label: 'Ask all' },
      ]}
      value={value}
      onChange={next => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('SegmentedToggleGroup', () => {
  it('is a group of toggle buttons, none pressed while nothing is chosen', () => {
    render(<Harness onChange={jest.fn()} />);
    expect(
      screen.getByRole('group', { name: 'Start from' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('radio')).toBeNull();
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAttribute('aria-pressed', 'false');
    }
  });

  it('chooses on a click, Enter or Space, never on moving the focus', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<Harness onChange={onChange} />);

    await user.tab();
    expect(screen.getByRole('button', { name: 'Recommended' })).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowLeft}{ArrowDown}');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Allow all' })).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('allow-all');
    expect(screen.getByRole('button', { name: 'Allow all' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.tab();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith('ask-all');

    await user.click(screen.getByRole('button', { name: 'Recommended' }));
    expect(onChange).toHaveBeenLastCalledWith('recommended');
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('does not call back for the option already chosen', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Ask all' }));
    await user.click(screen.getByRole('button', { name: 'Ask all' }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
