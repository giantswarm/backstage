import type { Meta, StoryObj } from '@storybook/react';
import { CopyableErrorAlert } from './CopyableErrorAlert';
import { componentDocs } from '../../storybook/docs';

const meta = {
  title: 'Components/CopyableErrorAlert',
  component: CopyableErrorAlert,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'A part of a page that could not be read while the rest was: ' +
            'what and where in the title, the reason, and Copy error.',
          whenToUse:
            '- In the panel whose read failed, with a dash for the values it ' +
            'leaves out, instead of "n/a" with the error in a tooltip.\n' +
            '- Not for a page that could not be read at all: that is the ' +
            "page's own error state.",
          migration: 'bui',
        }),
      },
    },
  },
} satisfies Meta<typeof CopyableErrorAlert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    title: 'Could not read OCIRepository cert-manager in meadow',
    message:
      'Failed to fetch resources from meadow at /apis/source.toolkit.fluxcd.io/v1/namespaces/cert-manager/ocirepositories/cert-manager/. Reason: ocirepositories "cert-manager" not found.',
  },
};

export const Short: Story = {
  args: {
    title: 'Could not read the metrics of meadow',
    message: 'Mimir answered 503',
  },
};
