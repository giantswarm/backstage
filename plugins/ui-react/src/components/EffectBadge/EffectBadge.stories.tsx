import type { Meta, StoryObj } from '@storybook/react';
import { Box, Card, CardBody, Flex, Text } from '@backstage/ui';
import { EffectBadge } from './EffectBadge';

const meta = {
  title: 'Components/EffectBadge',
  component: EffectBadge,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: [
          'Whether a tool (or a workflow) reads or changes things, as a small badge.',
          '',
          '**When to use it:** wherever a tool’s or a workflow’s effect is shown — a connector’s tool list, a tool page, the workflow list, page and flow, an agent’s tool catalogue, the “What it does” filter’s options, the approval card. Take the effect from muster’s `toolEffect` (a workflow’s from `workflowEffect`); never hand-roll the words, the icon or the colours. A workflow uses the same words as a tool: muster marks it read-only only when every tool its steps can reach is, so its “Reads” holds for all of them.',
          '',
          '“Reads” has an eye and is neutral: a fill one step above the surface and a quiet edge, so it shows as a box on the agent shell’s white page. On a bui surface it knows (a `Card`, a `Box bg="neutral"`) bui steps the fill itself. “Changes things” has a bolt and is the stronger signal, in bui’s warning tone. Both set their text in `--bui-font-size-2`, on one line, with the icon at every size.',
          '',
          '`size="compact"` (18px high) is for a marker riding the edge of a box: a step on the workflow flow canvas and in its phone list.',
          '',
          'It explains itself in a title and screen-reader text (`subject="workflow"` for a workflow’s words). `hint={false}` leaves that to what is around it: a filter option, or muster’s `WorkflowEffectBadge`, which adds a tooltip.',
          '',
          'Drawn by `MarkerBadge`, which the other markers beside it (a workflow step’s number, “May fail”) use too.',
        ].join('\n'),
      },
    },
  },
  args: {
    effect: 'reads',
  },
} satisfies Meta<typeof EffectBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

function Both({ label }: { label: string }) {
  return (
    <Flex direction="column" gap="2">
      <Text variant="body-small" color="secondary">
        {label}
      </Text>
      <Flex gap="2" align="center">
        <EffectBadge effect="reads" />
        <EffectBadge effect="changes" />
        <EffectBadge effect="reads" size="compact" />
        <EffectBadge effect="changes" size="compact" />
      </Flex>
    </Flex>
  );
}

/**
 * Both effects, at the default and the compact size: on the page, in a card
 * and on a nested surface. The box and the icon show on each.
 */
export const OnPageAndInCard: Story = {
  render: () => (
    <Flex direction="column" gap="4">
      <Both label="On the page" />
      <Card>
        <CardBody>
          <Flex direction="column" gap="4">
            <Both label="In a card" />
            <Box bg="neutral" p="3">
              <Both label="On a surface in a card" />
            </Box>
          </Flex>
        </CardBody>
      </Card>
    </Flex>
  ),
};
