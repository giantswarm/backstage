import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { Flex, Text } from '@backstage/ui';
import { SegmentedRadioGroup } from './SegmentedRadioGroup';
import { componentDocs } from '../../storybook/docs';

type Setting = 'Allow' | 'Ask' | 'Block';

const SETTINGS = [
  { value: 'Allow' as const },
  { value: 'Ask' as const },
  { value: 'Block' as const, label: 'Disable' },
];

const meta = {
  title: 'Components/SegmentedRadioGroup',
  component: SegmentedRadioGroup,
  tags: ['autodocs'],
  args: {
    'aria-label': 'Approval for merge_pull_request',
    options: SETTINGS,
    value: 'Ask',
    onChange: () => {},
  },
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'A row of radio options in one shared frame: a choice of a few plain labels, e.g. a tool’s `Allow · Ask · Disable`. An option keeps its width, weight and color when chosen; its radio dot shows the choice. Arrow keys move the choice.',
          whenToUse:
            'For a short single choice that sits in a row of a list or next to a label, where a vertical `RadioGroup` takes too much room. Not for actions: use a `Button`. For options that each need a sentence, use `SelectableCard`.',
          migration: 'mixed',
        }),
      },
    },
  },
} satisfies Meta<typeof SegmentedRadioGroup<Setting>>;

export default meta;
type Story = StoryObj<typeof meta>;

function Interactive({ separators }: { separators?: boolean }) {
  const [value, setValue] = useState<Setting | undefined>('Ask');
  const [rule, setRule] = useState<Setting | undefined>(undefined);
  return (
    <Flex direction="column" gap="4">
      <Flex align="center" gap="3">
        <Text>merge_pull_request</Text>
        <SegmentedRadioGroup<Setting>
          aria-label="Approval for merge_pull_request"
          options={SETTINGS}
          value={value}
          onChange={setValue}
          separators={separators}
        />
      </Flex>
      <Flex align="center" gap="3">
        <Text>Nothing chosen yet, Allow disabled</Text>
        <SegmentedRadioGroup<Setting>
          aria-label="Rule for new tools"
          options={[
            { value: 'Allow', isDisabled: true },
            { value: 'Ask' },
            { value: 'Block', label: 'Disable' },
          ]}
          value={rule}
          onChange={setRule}
          separators={separators}
        />
      </Flex>
    </Flex>
  );
}

/** Without a line between the options: the default. */
export const Default: Story = {
  render: () => <Interactive />,
};

/** With a vertical line between the options (`separators`). */
export const WithSeparators: Story = {
  render: () => <Interactive separators />,
};
