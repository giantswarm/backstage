import type { Entity } from '@backstage/catalog-model';
import { Link, Text } from '@backstage/ui';
import { useSoftwareLinks } from '../SoftwareLinks';
import { compoundRefOf, displayNameOf, refLabel } from './catalogEntityView';

/**
 * A related entity, by its reference: a link to its page in the Software
 * section, named as a person reads it (its title, else its name).
 *
 * - `entity` undefined: not read (yet, or the read failed): the reference,
 *   linked unless `unlinked`.
 * - `entity` null: the catalog holds no entity of that reference: the
 *   reference, without a link, and "not in the catalog".
 */
export function CatalogEntityRefLink({
  entityRef,
  entity,
  withKind = false,
  unlinked = false,
}: {
  entityRef: string;
  entity?: Entity | null;
  withKind?: boolean;
  unlinked?: boolean;
}) {
  const links = useSoftwareLinks();
  const label = entity
    ? displayNameOf(entity)
    : refLabel(entityRef, { withKind });
  if (entity === null) {
    return (
      <Text variant="body-medium" title={entityRef}>
        {label}{' '}
        <Text as="span" variant="body-small" color="secondary">
          (not in the catalog)
        </Text>
      </Text>
    );
  }
  if (unlinked || !links?.entity) {
    return (
      <Text variant="body-medium" title={entityRef}>
        {label}
      </Text>
    );
  }
  return (
    <Link
      href={links.entity(compoundRefOf(entityRef))}
      variant="body-medium"
      title={entityRef}
    >
      {label}
    </Link>
  );
}
