import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { VisibilityField } from './VisibilityField';
import { componentDocs } from '../../storybook/docs';

const meta = {
  title: 'Components/VisibilityField',
  component: VisibilityField,
  tags: ['autodocs'],
  args: {
    subject: 'agent',
    installation: 'meadow',
    owner: { label: 'Acme Corp', isOrganization: true },
    offered: ['organization', 'public'],
    value: 'organization',
    onChange: () => {},
  },
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    return <VisibilityField {...args} value={value} onChange={setValue} />;
  },
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'The Visibility of what an organization creates: for its own ' +
            'people, or for everyone on the environment. A visibility the ' +
            'owner does not offer is off, with the reason.',
          whenToUse:
            'In a form that creates a model, an agent or a connector for an ' +
            'owner, below the Owner field.',
          migration: 'bui',
        }),
      },
    },
  },
} satisfies Meta<typeof VisibilityField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const OrganizationOnly: Story = {
  name: 'Only one visibility offered',
  args: { offered: ['organization'] },
};

export const NoOrganization: Story = {
  name: 'An owner that is no organization',
  args: {
    owner: { label: 'Platform', isOrganization: false },
    offered: [],
    value: undefined,
  },
};

export const PublicHeld: Story = {
  name: 'Public held back, with a way to resolve it',
  args: {
    offered: ['organization'],
    publicHeldReason: 'Acme Corp has no model for its public agents yet.',
    publicNote: <a href="/new">Add a model</a>,
  },
};
