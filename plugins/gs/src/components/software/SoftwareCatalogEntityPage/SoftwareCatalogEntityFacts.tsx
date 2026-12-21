import type { ReactNode } from 'react';
import { makeStyles } from '@material-ui/core';
import LaunchIcon from '@material-ui/icons/Launch';
import { Flex, Text } from '@backstage/ui';
import {
  RELATION_CHILD_OF,
  RELATION_MEMBER_OF,
  RELATION_PART_OF,
} from '@backstage/catalog-model';
import {
  ExternalLink,
  type Fact,
  FactsColumn,
  Mono,
  TagList,
} from '@giantswarm/backstage-plugin-ui-react';
import { PlatformToolTile } from '../../platform/PlatformToolTile';
import { useSoftwareLinks } from '../SoftwareLinks';
import { catalogListHref } from '../SoftwareCatalogPanel/softwareCatalogList';
import { CatalogEntityRefLink } from './CatalogEntityRefLink';
import {
  displayNameOf,
  githubSlugOf,
  kindOf,
  linksOf,
  ownerRefOf,
  relationRefsOfKind,
  specText,
  typeOf,
} from './catalogEntityView';
import { useCurrentCatalogEntity } from './CurrentCatalogEntity';

const useStyles = makeStyles({
  // The links above the facts, ruled off from them, as on the app page.
  tools: {
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--bui-space-2)',
    paddingBottom: 'var(--bui-space-3)',
    marginBottom: 'var(--bui-space-1)',
    borderBottom: '1px solid var(--bui-border-1)',
  },
});

/** The entity's `metadata.links`, as tiles that open in a new tab. */
function LinkTiles() {
  const classes = useStyles();
  const { entity } = useCurrentCatalogEntity();
  const links = linksOf(entity);
  if (links.length === 0) {
    return null;
  }
  return (
    <div role="group" aria-label="Links" className={classes.tools}>
      {links.map((link, index) => (
        <PlatformToolTile
          key={`${index}:${link.url}`}
          href={link.url}
          icon={<LaunchIcon fontSize="inherit" />}
        >
          {link.title}
        </PlatformToolTile>
      ))}
    </div>
  );
}

/** A dash: a value the entity does not have. */
function None() {
  return (
    <Text variant="body-medium" color="secondary">
      —
    </Text>
  );
}

/** The related entities of one kind of relation, each a link, or a dash. */
function RefLinks({ refs }: { refs: string[] }) {
  const { related } = useCurrentCatalogEntity();
  if (refs.length === 0) {
    return <None />;
  }
  return (
    <Flex direction="column" gap="1">
      {refs.map(ref => (
        <span key={ref}>
          <CatalogEntityRefLink
            entityRef={ref}
            entity={related.byRef?.get(ref)}
            unlinked={Boolean(related.error)}
          />
        </span>
      ))}
    </Flex>
  );
}

/**
 * The column beside an entity's Overview: its links as tiles, then what it
 * is (its name where it has a title, kind, type, lifecycle), who owns it,
 * where it belongs (its system, domain, parent, groups), its namespace,
 * tags and repository; for a group or a person, the email address too.
 */
export function SoftwareCatalogEntityFacts() {
  const { entity } = useCurrentCatalogEntity();
  const catalog = useSoftwareLinks()?.catalog;
  const kind = kindOf(entity);
  const facts: Fact[] = [];
  const push = (label: string, value: ReactNode) =>
    facts.push({ label, value });

  if (displayNameOf(entity) !== entity.metadata.name) {
    push('Name', <Mono>{entity.metadata.name}</Mono>);
  }
  push('Kind', entity.kind);
  const type = typeOf(entity);
  if (type || kind === 'component' || kind === 'api' || kind === 'resource') {
    push('Type', type ?? <None />);
  }
  if (kind !== 'user' && kind !== 'group') {
    const owner = ownerRefOf(entity);
    push('Owner', owner ? <RefLinks refs={[owner]} /> : <None />);
  }
  const lifecycle = specText(entity, 'lifecycle');
  if (lifecycle) {
    push('Lifecycle', lifecycle);
  }
  if (kind === 'component' || kind === 'api' || kind === 'resource') {
    push(
      'System',
      <RefLinks
        refs={relationRefsOfKind(entity, RELATION_PART_OF, 'system')}
      />,
    );
  }
  if (kind === 'component') {
    const parents = relationRefsOfKind(entity, RELATION_PART_OF, 'component');
    if (parents.length > 0) {
      push('Subcomponent of', <RefLinks refs={parents} />);
    }
  }
  if (kind === 'system') {
    push(
      'Domain',
      <RefLinks
        refs={relationRefsOfKind(entity, RELATION_PART_OF, 'domain')}
      />,
    );
  }
  if (kind === 'domain') {
    const parents = relationRefsOfKind(entity, RELATION_PART_OF, 'domain');
    if (parents.length > 0) {
      push('Subdomain of', <RefLinks refs={parents} />);
    }
  }
  if (kind === 'group') {
    push(
      'Parent group',
      <RefLinks
        refs={relationRefsOfKind(entity, RELATION_CHILD_OF, 'group')}
      />,
    );
  }
  if (kind === 'user') {
    push(
      'Groups',
      <RefLinks
        refs={relationRefsOfKind(entity, RELATION_MEMBER_OF, 'group')}
      />,
    );
  }
  const email = (entity.spec as { profile?: { email?: unknown } } | undefined)
    ?.profile?.email;
  if (typeof email === 'string' && email) {
    push(
      'Email',
      <ExternalLink href={`mailto:${email}`} display="inline">
        {email}
      </ExternalLink>,
    );
  }
  push('Namespace', <Mono>{entity.metadata.namespace ?? 'default'}</Mono>);
  const tags = entity.metadata.tags ?? [];
  if (tags.length > 0) {
    push(
      'Tags',
      <TagList
        tags={tags}
        getHref={
          catalog ? tag => catalogListHref(catalog, { tags: [tag] }) : undefined
        }
      />,
    );
  }
  const slug = githubSlugOf(entity);
  if (slug) {
    push(
      'Repository',
      <ExternalLink href={`https://github.com/${slug}`} display="inline">
        {slug}
      </ExternalLink>,
    );
  }

  return (
    <Flex direction="column" gap="0">
      <LinkTiles />
      <FactsColumn facts={facts} />
    </Flex>
  );
}
