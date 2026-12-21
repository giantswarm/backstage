import type { Meta, StoryObj } from '@storybook/react';
import { UsageMeter } from './UsageMeter';
import { componentDocs } from '../../storybook/docs';

const cores = (value: number) =>
  value < 1 ? `${Math.round(value * 1000)}m` : value.toFixed(2);

const meta = {
  title: 'Components/UsageMeter',
  component: UsageMeter,
  tags: ['autodocs'],
  decorators: [
    Story => (
      <div style={{ width: 360 }}>
        <Story />
      </div>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'What is used of a resource against what is requested and the ' +
            'limit: the numbers, and a bar to the scale of the limit with a ' +
            'tick at the request. A `meter` with its values.',
          whenToUse:
            '- CPU or memory used by pods against their requests and limits.\n' +
            '- Not to compare rows of a table: that is `DataBar`.',
          migration: 'bui',
        }),
      },
    },
  },
  args: { label: 'CPU', format: cores },
} satisfies Meta<typeof UsageMeter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithinRequest: Story = {
  args: { used: 0.12, requested: 0.5, limit: 1 },
};

/** Past the request: the warning colour, the tick inside the bar. */
export const OverRequest: Story = {
  args: { used: 0.7, requested: 0.5, limit: 1 },
};

/** At the limit: the danger colour. */
export const AtLimit: Story = {
  args: { used: 1, requested: 0.5, limit: 1 },
};

/** A request without a limit: the request is the scale. */
export const NoLimit: Story = {
  args: { used: 0.3, requested: 0.5 },
};

/** Nothing to measure against: the numbers alone. */
export const NoRequest: Story = {
  args: { used: 0.3 },
};
