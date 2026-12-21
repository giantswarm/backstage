import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Visibility } from '../../lib/owners';
import { VisibilityField, type VisibilitySubject } from './VisibilityField';

function renderField({
  subject = 'agent',
  isOrganization = true,
  offered = ['organization', 'public'],
  value = 'organization',
  publicHeldReason,
  onChange = jest.fn(),
}: {
  subject?: VisibilitySubject;
  isOrganization?: boolean;
  offered?: Visibility[];
  value?: Visibility;
  publicHeldReason?: string;
  onChange?: (visibility: Visibility) => void;
} = {}) {
  render(
    <VisibilityField
      subject={subject}
      installation="meadow"
      owner={{ label: 'Acme Corp', isOrganization }}
      offered={isOrganization ? offered : []}
      value={isOrganization ? value : undefined}
      onChange={onChange}
      publicHeldReason={publicHeldReason}
      publicNote={publicHeldReason ? <a href="/new">Add one</a> : undefined}
    />,
  );
}

const group = () => screen.getByRole('radiogroup', { name: 'Visibility' });
const radio = (name: RegExp) => screen.getByRole('radio', { name });

describe('VisibilityField', () => {
  it('offers Organization and Public in the words of the subject, Organization picked', async () => {
    const onChange = jest.fn();
    renderField({ onChange });

    expect(
      screen
        .getAllByRole('radio')
        .map(option => option.closest('label')?.textContent),
    ).toEqual([
      'Organization — one of the organization’s own agents, which its people use',
      'Public — one of the organization’s public agents, which everyone on meadow uses',
    ]);
    expect(radio(/^Organization/)).toBeChecked();
    await userEvent.click(radio(/^Public/));
    expect(onChange).toHaveBeenCalledWith('public');
  });

  it.each([
    ['agent', 'Only an organization’s agent can be public.'],
    ['model', 'Only an organization’s model can be public.'],
  ] as const)(
    'is off for the platform, with the reason, on New %s',
    (subject, reason) => {
      renderField({ subject, isOrganization: false });

      expect(radio(/^Organization/)).toBeDisabled();
      expect(radio(/^Public/)).toBeDisabled();
      expect(radio(/^Public/)).not.toBeChecked();
      expect(group()).toHaveAccessibleDescription(reason);
    },
  );

  it.each([
    [
      ['organization'],
      'organization',
      /^Public/,
      'You may not create public agents for Acme Corp.',
    ],
    [
      ['public'],
      'public',
      /^Organization/,
      'You may create only public agents for Acme Corp.',
    ],
  ] as const)(
    'turns off what the organization does not offer (%s), with the reason',
    (offered, value, off, reason) => {
      renderField({ offered: [...offered], value });

      expect(radio(off)).toBeDisabled();
      expect(group()).toHaveAccessibleDescription(reason);
    },
  );

  it('says why Public is held back, and ties the way on to it', () => {
    renderField({
      offered: ['organization'],
      publicHeldReason:
        'Acme Corp has no public model yet: public agents run on one.',
    });

    expect(radio(/^Public/)).toBeDisabled();
    expect(group()).toHaveAccessibleDescription(
      'Acme Corp has no public model yet: public agents run on one.',
    );
    expect(radio(/^Public/)).toHaveAccessibleDescription(
      'Add one Acme Corp has no public model yet: public agents run on one.',
    );
  });

  it('keeps the model wording on New model', () => {
    renderField({ subject: 'model', offered: ['organization'] });

    expect(
      screen
        .getAllByRole('radio')
        .map(option => option.closest('label')?.textContent),
    ).toEqual([
      'Organization — for the organization’s own agents, which its people use',
      'Public — for the organization’s public agents, which everyone on meadow uses',
    ]);
    expect(group()).toHaveAccessibleDescription(
      'You may not add models for Acme Corp’s public agents.',
    );
  });
});
