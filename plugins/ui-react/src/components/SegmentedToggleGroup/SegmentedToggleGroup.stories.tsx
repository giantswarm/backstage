import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { Flex, Text } from '@backstage/ui';
import { SegmentedToggleGroup } from './SegmentedToggleGroup';
import { componentDocs } from '../../storybook/docs';

type Preset = 'recommended' | 'allow-all' | 'ask-all';

const PRESETS = [
  { value: 'recommended' as const, label: 'Recommended' },
  { value: 'allow-all' as const, label: 'Allow all' },
  { value: 'ask-all' as const, label: 'Ask all' },
];

const meta = {
  title: 'Components/SegmentedToggleGroup',
  component: SegmentedToggleGroup,
  tags: ['autodocs'],
  args: {
    'aria-label': 'Start from',
    options: PRESETS,
    value: 'recommended',
    onChange: () => {},
  },
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'The look of `SegmentedRadioGroup` with toggle-button semantics (`aria-pressed`): an option is chosen only by a click, Enter or Space, never by moving the focus with the arrow keys.',
          whenToUse:
            'Where choosing does more than record the choice, e.g. a preset that fills every setting in a list, so that reading the options with the keyboard changes nothing. For a plain choice, use `SegmentedRadioGroup`.',
          migration: 'mixed',
        }),
      },
    },
  },
} satisfies Meta<typeof SegmentedToggleGroup<Preset>>;

export default meta;
type Story = StoryObj<typeof meta>;

function Interactive({ separators }: { separators?: boolean }) {
  const [value, setValue] = useState<Preset | undefined>(undefined);
  return (
    <Flex align="center" gap="3">
      <Text weight="bold">Start from</Text>
      <SegmentedToggleGroup<Preset>
        aria-label="Start from"
        options={PRESETS}
        value={value}
        onChange={setValue}
        separators={separators}
      />
    </Flex>
  );
}

/** Nothing chosen until a press; without a line between the options. */
export const Default: Story = {
  render: () => <Interactive />,
};

/** With a vertical line between the options (`separators`). */
export const WithSeparators: Story = {
  render: () => <Interactive separators />,
};
