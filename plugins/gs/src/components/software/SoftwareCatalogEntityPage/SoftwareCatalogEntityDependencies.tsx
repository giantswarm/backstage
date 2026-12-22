import {
  RELATION_DEPENDENCY_OF,
  RELATION_DEPENDS_ON,
} from '@backstage/catalog-model';
import { Flex, Text } from '@backstage/ui';
import CallMadeIcon from '@material-ui/icons/CallMade';
import CallReceivedIcon from '@material-ui/icons/CallReceived';
import StorageOutlinedIcon from '@material-ui/icons/StorageOutlined';
import { ExternalLink } from '@giantswarm/backstage-plugin-ui-react';
import {
  displayNameOf,
  githubSlugOf,
  relationRefs,
  relationRefsOfKind,
} from './catalogEntityView';
import { useCurrentCatalogEntity } from './CurrentCatalogEntity';
import { RelatedEntitiesPanel } from './RelatedEntitiesPanel';

const ICON = { fontSize: 'inherit' } as const;

/**
 * A component's Dependencies tab: the components and resources it depends
 * on, and what depends on it, as far as the catalog knows; the classic
 * tab's pointer to GitHub's dependency graph for the rest.
 */
export function SoftwareCatalogEntityDependencies() {
  const { entity, related } = useCurrentCatalogEntity();
  const name = displayNameOf(entity);
  const slug = githubSlugOf(entity);
  const dependsOn = relationRefs(entity, RELATION_DEPENDS_ON);
  // What it depends on that is neither a component nor a resource (a
  // YAML file may name any kind) goes with the components.
  const resources = relationRefsOfKind(entity, RELATION_DEPENDS_ON, 'resource');
  const others = dependsOn.filter(ref => !resources.includes(ref));
  return (
    <Flex direction="column" gap="5">
      {/* A div: the link's new-tab hint is a div, which a p cannot hold. */}
      <Text as="div" variant="body-medium" color="secondary">
        Only the dependencies registered in the catalog.{' '}
        {slug ? (
          <>
            The{' '}
            <ExternalLink
              href={`https://github.com/${slug}/network/dependencies`}
              display="inline"
            >
              GitHub dependency graph
            </ExternalLink>{' '}
            has the rest.
          </>
        ) : (
          'The dependency graph of its repository has the rest.'
        )}
      </Text>
      <RelatedEntitiesPanel
        title={`Components ${name} depends on`}
        icon={<CallMadeIcon {...ICON} />}
        refs={others}
        related={related}
        empty="It depends on no component in the catalog."
        showKind={others.some(ref => !ref.startsWith('component:'))}
      />
      <RelatedEntitiesPanel
        title={`Resources ${name} depends on`}
        icon={<StorageOutlinedIcon {...ICON} />}
        refs={resources}
        related={related}
        empty="It depends on no resource in the catalog."
      />
      <RelatedEntitiesPanel
        title={`What depends on ${name}`}
        icon={<CallReceivedIcon {...ICON} />}
        refs={relationRefs(entity, RELATION_DEPENDENCY_OF)}
        related={related}
        empty="Nothing in the catalog depends on it."
        showKind
      />
    </Flex>
  );
}
