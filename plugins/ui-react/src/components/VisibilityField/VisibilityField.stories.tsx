import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';

import type { Visibility } from '../../lib/owners';
import { VisibilityField } from './VisibilityField';
import { componentDocs } from '../../storybook/docs';

const meta = {
  title: 'Components/VisibilityField',
  component: VisibilityField,
  tags: ['autodocs'],
  args: {
    subject: 'agent',
    installation: 'meadow',
    owner: { label: 'acme', isOrganization: true },
    offered: ['organization', 'public'],
    value: 'organization',
    onChange: () => {},
  },
  render: function Render(args) {
    const [value, setValue] = useState<Visibility | undefined>(args.value);
    return (
      <VisibilityField
        {...args}
        value={value}
        onChange={visibility => {
          setValue(visibility);
          args.onChange(visibility);
        }}
      />
    );
  },
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'An organization’s Visibility, apart from its Owner: whether what ' +
            'it creates serves its own people or everyone on the environment. ' +
            'Off, with the reason, for an owner that is no organization or ' +
            'cannot offer a visibility.',
          whenToUse:
            'In a form that creates a model, an agent or a connector for an ' +
            'owner, below the Owner picker.',
          migration: 'bui',
        }),
      },
    },
  },
} satisfies Meta<typeof VisibilityField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const PlatformOwner: Story = {
  args: {
    owner: { label: 'Platform', isOrganization: false },
    offered: ['organization'],
  },
};

export const PublicHeld: Story = {
  args: {
    offered: ['organization'],
    publicHeldReason: 'The organization’s public namespace is not ready yet.',
  },
};
