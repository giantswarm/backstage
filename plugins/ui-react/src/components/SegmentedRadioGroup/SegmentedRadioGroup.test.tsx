import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SegmentedRadioGroup } from './SegmentedRadioGroup';

type Setting = 'Allow' | 'Ask' | 'Block';

function Harness({
  initial,
  onChange = () => {},
  disabled,
}: {
  initial?: Setting;
  onChange?: (value: Setting) => void;
  disabled?: Setting;
}) {
  const [value, setValue] = useState<Setting | undefined>(initial);
  return (
    <SegmentedRadioGroup<Setting>
      aria-label="Approval for merge_pull_request"
      options={[
        { value: 'Allow', isDisabled: disabled === 'Allow' },
        { value: 'Ask' },
        { value: 'Block', label: 'Disable' },
      ]}
      value={value}
      onChange={next => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('SegmentedRadioGroup', () => {
  it('is a radio group with one radio per option, labelled', () => {
    render(<Harness initial="Ask" />);
    const group = screen.getByRole('radiogroup', {
      name: 'Approval for merge_pull_request',
    });
    expect(group).toBeInTheDocument();
    expect(
      screen.getAllByRole('radio').map(radio => radio.getAttribute('value')),
    ).toEqual(['Allow', 'Ask', 'Block']);
    expect(screen.getByRole('radio', { name: 'Disable' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Ask' })).toBeChecked();
  });

  it('chooses by click and by arrow keys', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<Harness initial="Allow" onChange={onChange} />);

    await user.click(screen.getByRole('radio', { name: 'Disable' }));
    expect(onChange).toHaveBeenLastCalledWith('Block');
    expect(screen.getByRole('radio', { name: 'Disable' })).toBeChecked();

    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('Ask');
    expect(screen.getByRole('radio', { name: 'Ask' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Ask' })).toHaveFocus();
  });

  it('starts with nothing chosen while the value is undefined', () => {
    render(<Harness />);
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).not.toBeChecked();
    }
  });

  it('does not offer a disabled option', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<Harness initial="Ask" disabled="Allow" onChange={onChange} />);

    expect(screen.getByRole('radio', { name: 'Allow' })).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Allow' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
