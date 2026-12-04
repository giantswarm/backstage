import type { Meta, StoryObj } from '@storybook/react';
import { Flex } from '@backstage/ui';
import { Zap } from 'lucide-react';
import { MarkerBadge } from './MarkerBadge';
import { componentDocs } from '../../storybook/docs';

const meta = {
  title: 'Components/MarkerBadge',
  component: MarkerBadge,
  tags: ['autodocs'],
  args: { tone: 'neutral', children: 'May fail' },
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'A short marker on a tool or a workflow step (what it does, whether ' +
            'it may fail, its number) as a small bui badge with a visible box in ' +
            'every tone and both themes.',
          whenToUse:
            'Beside a name in a list, or riding the edge of a box ' +
            '(`size="compact"`). For a tool’s effect use `EffectBadge`, which ' +
            'renders this; for a tool approval’s Ask and Block, the `info` and ' +
            '`danger` tones.',
          migration: 'mixed',
          extra:
            'The badge is bui’s `Badge`; the tones and the compact size use MUI ' +
            'v4 `makeStyles`.',
        }),
      },
    },
  },
} satisfies Meta<typeof MarkerBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Every tone, the warning one with an icon. */
export const Tones: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <MarkerBadge tone="neutral">Reads</MarkerBadge>
      <MarkerBadge tone="warning" icon={<Zap aria-hidden />}>
        Changes things
      </MarkerBadge>
      <MarkerBadge tone="info">Ask</MarkerBadge>
      <MarkerBadge tone="danger">Block</MarkerBadge>
    </Flex>
  ),
};

/** The 18px marker that rides the edge of a box. */
export const Compact: Story = {
  args: { tone: 'neutral', size: 'compact', children: '2' },
};
