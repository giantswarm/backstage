import {
  Card,
  CardBody,
  Flex,
  Radio,
  RadioGroup,
  Select,
  Text,
} from '@backstage/ui';
import {
  searchableIf,
  SectionHeader,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  type ModelOwnerChoice,
  type ModelVisibility,
  visibilitiesOf,
  visibilityOf,
} from '../../lib/modelOwners';
import { OWNER_LABEL } from '../../lib/tenants';

export const VISIBILITY_LABEL = 'Visibility';

/**
 * Each visibility on its radio, in the words of the New agent form's
 * Organization and Public.
 */
function visibilityText(
  visibility: ModelVisibility,
  installation: string,
): string {
  return visibility === 'public'
    ? `Public — for the organization’s public agents, which everyone on ${installation} uses`
    : 'Organization — for the organization’s own agents, which its people use';
}

/** Why Visibility is off for an owner that is no organization. */
export const VISIBILITY_PLATFORM_REASON =
  'Only an organization’s model can be public.';

/** Why one of an organization's visibilities is off. */
function visibilityHeldReason(
  owner: ModelOwnerChoice,
  missing: ModelVisibility,
): string {
  return missing === 'public'
    ? `You may not add models for ${owner.label}’s public agents.`
    : `You may add models only for ${owner.label}’s public agents.`;
}

export type ModelOwnerFieldProps = {
  installation: string;
  owners: readonly ModelOwnerChoice[];
  /** The owner picked, one of `owners`. */
  owner: ModelOwnerChoice;
  /** The visibility chosen, as the person last chose it. */
  visibility?: ModelVisibility;
  onOwnerChange: (id: string) => void;
  onVisibilityChange: (visibility: ModelVisibility) => void;
};

/**
 * New model's Owner, the platform or one organization by its display name,
 * and its Visibility, apart from it: an organization's model serves its own
 * agents or its public ones. Visibility shows wherever some owner offers
 * Public, off with the reason for an owner that is no organization, so the
 * field does not jump as the owner changes.
 */
export function ModelOwnerField({
  installation,
  owners,
  owner,
  visibility,
  onOwnerChange,
  onVisibilityChange,
}: ModelOwnerFieldProps) {
  const offersVisibility = owners.some(choice => choice.publicNamespace);
  const offered = visibilitiesOf(owner);
  const current = visibilityOf(owner, visibility);
  let reason: string | undefined;
  if (!owner.isOrganization) {
    reason = VISIBILITY_PLATFORM_REASON;
  } else if (offered.length === 1) {
    reason = visibilityHeldReason(
      owner,
      offered[0] === 'public' ? 'organization' : 'public',
    );
  }

  return (
    <Card>
      <CardBody>
        <Flex direction="column" gap="4">
          <SectionHeader
            variant="title-x-small"
            title={OWNER_LABEL}
            description="A model serves the agents of its owner: the platform’s or one organization’s."
          />
          {owners.length > 1 ? (
            <Select
              aria-label={OWNER_LABEL}
              isRequired
              searchable={searchableIf(owners)}
              options={owners.map(choice => ({
                id: choice.id,
                label: choice.label,
              }))}
              selectedKey={owner.id}
              onSelectionChange={key => {
                if (key) {
                  onOwnerChange(String(key));
                }
              }}
            />
          ) : (
            <Text as="p">
              <strong>{owner.label}</strong>
            </Text>
          )}
          {offersVisibility && (
            <RadioGroup
              label={VISIBILITY_LABEL}
              description={reason}
              value={current ?? null}
              isDisabled={!owner.isOrganization}
              onChange={value => onVisibilityChange(value as ModelVisibility)}
            >
              {(['organization', 'public'] as const).map(choice => (
                <Radio
                  key={choice}
                  value={choice}
                  isDisabled={!offered.includes(choice)}
                >
                  {visibilityText(choice, installation)}
                </Radio>
              ))}
            </RadioGroup>
          )}
        </Flex>
      </CardBody>
    </Card>
  );
}

/**
 * An existing model's owner and visibility, read-only: a model does not
 * move to another owner or between an organization's namespaces. Add a new
 * one there instead.
 */
export function ModelOwnerSummary({
  owner,
  visibility,
}: {
  owner: string;
  /** For an organization's model only. */
  visibility?: ModelVisibility;
}) {
  return (
    <Text as="p" variant="body-small" color="secondary">
      {OWNER_LABEL}: <strong>{owner}</strong>
      {visibility &&
        (visibility === 'public'
          ? ', for its public agents'
          : ', for its own agents')}
      . A model keeps its owner and visibility; add a new one for another.
    </Text>
  );
}
