import type { Meta, StoryObj } from '@storybook/react';
import { ExternalUrlDescription } from './ExternalUrlDescription';
import { componentDocs } from '../../storybook/docs';

const meta = {
  title: 'Components/ExternalUrlDescription',
  component: ExternalUrlDescription,
  tags: ['autodocs'],
  args: { url: 'https://muster.example.com/oauth/proxy/start?state=abc' },
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'An address a server provided, for the person to examine before ' +
            'they open it: its host, the full address as text with its domain ' +
            'highlighted, and warnings for a punycode domain, plain http and ' +
            'a user name before the domain.',
          whenToUse:
            'Where the control that opens the address is the person’s consent ' +
            'and stands beside it. Everywhere else call ' +
            '`externalUrlConsentApiRef`’s `open()`, whose dialog shows this.',
          migration: 'bui',
        }),
      },
    },
  },
} satisfies Meta<typeof ExternalUrlDescription>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SignIn: Story = {};

export const LookalikeDomain: Story = {
  args: { url: 'https://login.github.com.аpple.com/authorize' },
};

export const PlainHttp: Story = {
  args: { url: 'http://intranet.example.com/form' },
};
