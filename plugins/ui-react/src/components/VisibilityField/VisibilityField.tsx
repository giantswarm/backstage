import { useId, type ReactNode } from 'react';
import { Flex, Radio, RadioGroup } from '@backstage/ui';

import type { Visibility } from '../../lib/owners';

export const VISIBILITY_LABEL = 'Visibility';

/** What the field is for: a new model, agent or connector. */
export type VisibilitySubject = 'model' | 'agent' | 'connector';

/** Each visibility on its radio, and where a summary names it. */
export function visibilityText(
  subject: VisibilitySubject,
  visibility: Visibility,
  installation: string,
): string {
  if (subject === 'model') {
    return visibility === 'public'
      ? `Public — for the organization’s public agents, which everyone on ${installation} uses`
      : 'Organization — for the organization’s own agents, which its people use';
  }
  if (subject === 'connector') {
    return visibility === 'public'
      ? `Public — one of the organization’s public connectors, which everyone on ${installation} uses`
      : 'Organization — one of the organization’s own connectors, which its people use';
  }
  return visibility === 'public'
    ? `Public — one of the organization’s public agents, which everyone on ${installation} uses`
    : 'Organization — one of the organization’s own agents, which its people use';
}

/** Why Visibility is off for an owner that is no organization. */
export function visibilityPlatformReason(subject: VisibilitySubject): string {
  return `Only an organization’s ${subject} can be public.`;
}

/** Why one of an organization's visibilities is off. */
export function visibilityHeldReason(
  subject: VisibilitySubject,
  owner: string,
  missing: Visibility,
): string {
  if (subject === 'model') {
    return missing === 'public'
      ? `You may not add models for ${owner}’s public agents.`
      : `You may add models only for ${owner}’s public agents.`;
  }
  if (subject === 'connector') {
    return missing === 'public'
      ? `You may not add public connectors for ${owner}.`
      : `You may add only public connectors for ${owner}.`;
  }
  return missing === 'public'
    ? `You may not create public agents for ${owner}.`
    : `You may create only public agents for ${owner}.`;
}

export type VisibilityFieldProps = {
  subject: VisibilitySubject;
  installation: string;
  /** The owner picked. */
  owner: { label: string; isOrganization: boolean };
  /** The visibilities the owner offers to pick. */
  offered: readonly Visibility[];
  /** The visibility picked, one of `offered`. */
  value: Visibility | undefined;
  onChange: (visibility: Visibility) => void;
  /**
   * Why Public is off where the owner has a public namespace that cannot be
   * picked yet, in place of the reason the field gives itself.
   */
  publicHeldReason?: string;
  /** Under the radios, read with Public: a way to what holds it back. */
  publicNote?: ReactNode;
};

/**
 * An organization's Visibility, apart from its Owner: what it creates serves
 * its own people or everyone on the environment. Off with the reason for an
 * owner that is no organization, so the field does not jump as the owner
 * changes; a visibility the owner does not offer is off with its reason.
 * Shared by New model, New agent and Add connector, which ask the same
 * question.
 */
export function VisibilityField({
  subject,
  installation,
  owner,
  offered,
  value,
  onChange,
  publicHeldReason,
  publicNote,
}: VisibilityFieldProps) {
  const noteId = useId();
  let reason: string | undefined;
  if (!owner.isOrganization) {
    reason = visibilityPlatformReason(subject);
  } else if (publicHeldReason && !offered.includes('public')) {
    reason = publicHeldReason;
  } else if (offered.length === 1) {
    reason = visibilityHeldReason(
      subject,
      owner.label,
      offered[0] === 'public' ? 'organization' : 'public',
    );
  }
  const note = owner.isOrganization && publicNote ? publicNote : null;

  return (
    <Flex direction="column" gap="1">
      <RadioGroup
        label={VISIBILITY_LABEL}
        description={reason}
        value={value ?? null}
        isDisabled={!owner.isOrganization}
        onChange={picked => onChange(picked as Visibility)}
      >
        {(['organization', 'public'] as const).map(choice => (
          <Radio
            key={choice}
            value={choice}
            isDisabled={!offered.includes(choice)}
            aria-describedby={choice === 'public' && note ? noteId : undefined}
          >
            {visibilityText(subject, choice, installation)}
          </Radio>
        ))}
      </RadioGroup>
      {note && <div id={noteId}>{note}</div>}
    </Flex>
  );
}
