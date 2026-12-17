import type { Meta, StoryObj } from '@storybook/react';
import { Flex } from '@backstage/ui';
import { EntryCard } from './EntryCard';
import { componentDocs } from '../../storybook/docs';

const meta = {
  title: 'Components/EntryCard',
  component: EntryCard,
  tags: ['autodocs'],
  args: {
    href: '#model-hosting',
    title: 'Model hosting',
    description: 'Two models served on this environment.',
  },
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'A way into a page from another, as one link over the whole ' +
            'row: a heading with a chevron and a line saying what is there. ' +
            'Bordered like a table frame rather than raised.',
          whenToUse:
            'To point from one page to another with a line of what is there ' +
            '(Model hosting on Customize › Models, Blocked outgoing ' +
            'connections), or as the rows of a short list of things, each ' +
            "opening its own page (the Platform section's environments). " +
            'Neutral content, not an alert.',
          migration: 'mixed',
        }),
      },
    },
  },
} satisfies Meta<typeof EntryCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const AsAList: Story = {
  render: () => (
    <Flex direction="column" gap="3">
      <EntryCard
        href="#meadow"
        title="meadow"
        description="AWS · eu-central-1 · Kubernetes 1.33.0 · Agent Platform available"
      />
      <EntryCard
        href="#tarragon"
        title="tarragon"
        description="vSphere · Kubernetes version: Timed out · Agent Platform: couldn't check (Not reachable from this portal)"
      />
    </Flex>
  ),
  parameters: {
    docs: {
      description: {
        story:
          'Rows of a short list, as the Platform section lists environments.',
      },
    },
  },
};
