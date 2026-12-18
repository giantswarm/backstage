import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { Pager } from './Pager';
import { componentDocs } from '../../storybook/docs';

const meta = {
  title: 'Components/Pager',
  component: Pager,
  tags: ['autodocs'],
  args: { page: 2, total: 412, onPageChange: () => {} },
  render: function Render(args) {
    const [page, setPage] = useState(args.page);
    return <Pager {...args} page={page} onPageChange={setPage} />;
  },
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'The pages of a long list: the range shown of the total, the current page, and first, previous, next and last page buttons.',
          whenToUse:
            'Under a list of hundreds of rows a person scans page by page, e.g. the Software section’s apps. Keep the page in the address with `usePageParam` and take its rows with `pageOf`. For a list that is usually short, `ShowMore`.',
          migration: 'bui',
        }),
      },
    },
  },
} satisfies Meta<typeof Pager>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const FirstPage: Story = { args: { page: 1 } };

export const LastPage: Story = { args: { page: 9 } };

/** Fits one page: nothing is rendered. */
export const OnePage: Story = { args: { page: 1, total: 42 } };
