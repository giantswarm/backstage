import { Card, CardBody, Flex, Select, Text } from '@backstage/ui';
import {
  searchableIf,
  SectionHeader,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  type OwnerChoice,
  type Visibility,
  visibilitiesOf,
  visibilityOf,
} from '@giantswarm/backstage-plugin-ui-react';
import { OWNER_LABEL } from '../../lib/tenants';
import { VisibilityField } from '@giantswarm/backstage-plugin-ui-react';

export type ModelOwnerFieldProps = {
  installation: string;
  owners: readonly OwnerChoice[];
  /** The owner picked, one of `owners`. */
  owner: OwnerChoice;
  /** The visibility chosen, as the person last chose it. */
  visibility?: Visibility;
  onOwnerChange: (id: string) => void;
  onVisibilityChange: (visibility: Visibility) => void;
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
            <VisibilityField
              subject="model"
              installation={installation}
              owner={owner}
              offered={visibilitiesOf(owner)}
              value={visibilityOf(owner, visibility)}
              onChange={onVisibilityChange}
            />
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
  visibility?: Visibility;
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
