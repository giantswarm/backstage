import {
  type CompoundEntityRef,
  type Entity,
  parseEntityRef,
  RELATION_OWNED_BY,
  stringifyEntityRef,
} from '@backstage/catalog-model';

/**
 * An entity page's routed tabs, in strip order; Overview is the page's own
 * address. The app's telemetry reads the tabs' paths from here. A tab is
 * only on the pages `catalogEntityTabsOf` gives it to.
 */
export const SOFTWARE_CATALOG_ENTITY_PAGE_TABS = [
  { id: 'overview', path: '', title: 'Overview' },
  { id: 'dependencies', path: 'dependencies', title: 'Dependencies' },
  { id: 'definition', path: 'definition', title: 'Definition' },
  { id: 'graph', path: 'graph', title: 'Graph' },
] as const;

export type CatalogEntityTab =
  (typeof SOFTWARE_CATALOG_ENTITY_PAGE_TABS)[number];

/** What the app supplies the page with, which decides two of its tabs. */
export type CatalogEntityTabOptions = {
  /** The app can draw an API's definition. */
  definition: boolean;
  /** The app can draw a relations graph. */
  graph: boolean;
};

/** The kind of an entity, lowercase, as addresses and filters write it. */
export function kindOf(entity: { kind: string }): string {
  return entity.kind.toLocaleLowerCase('en-US');
}

/**
 * The tabs an entity's page has: Overview always; Dependencies for a
 * Component, but for the `customer` and `template` types (as the classic
 * page); Definition for an API; Graph for a System.
 */
export function catalogEntityTabsOf(
  entity: Entity,
  options: CatalogEntityTabOptions,
): CatalogEntityTab[] {
  const kind = kindOf(entity);
  const type = typeOf(entity);
  return SOFTWARE_CATALOG_ENTITY_PAGE_TABS.filter(tab => {
    switch (tab.id) {
      case 'dependencies':
        return (
          kind === 'component' && type !== 'customer' && type !== 'template'
        );
      case 'definition':
        return options.definition && kind === 'api';
      case 'graph':
        return options.graph && kind === 'system';
      default:
        return true;
    }
  });
}

/** A string field of the entity's spec, where it is one and not blank. */
export function specText(entity: Entity, field: string): string | undefined {
  const value = (entity.spec as Record<string, unknown> | undefined)?.[field];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** `spec.type`. */
export function typeOf(entity: Entity): string | undefined {
  return specText(entity, 'type');
}

/** The name a person reads: the title, else the name. */
export function displayNameOf(entity: Entity): string {
  const profile = (entity.spec as { profile?: { displayName?: unknown } })
    ?.profile;
  if (
    entity.kind.toLocaleLowerCase('en-US') === 'user' &&
    typeof profile?.displayName === 'string' &&
    profile.displayName.trim()
  ) {
    return profile.displayName;
  }
  return entity.metadata.title?.trim() || entity.metadata.name;
}

/** Its reference, `kind:namespace/name`, the kind in lowercase. */
export function refOf(entity: Entity): string {
  return stringifyEntityRef(entity);
}

/** The references of one type of the entity's relations, in their order. */
export function relationRefs(entity: Entity, type: string): string[] {
  return [
    ...new Set(
      (entity.relations ?? [])
        .filter(relation => relation.type === type)
        .map(relation => relation.targetRef),
    ),
  ];
}

/** The references of the relations of the given types, the kind among them. */
export function relationRefsOfKind(
  entity: Entity,
  type: string,
  kind: string,
): string[] {
  return relationRefs(entity, type).filter(
    ref => parseEntityRef(ref).kind.toLocaleLowerCase('en-US') === kind,
  );
}

/** Its owner's reference, as the catalog resolved it. */
export function ownerRefOf(entity: Entity): string | undefined {
  return relationRefs(entity, RELATION_OWNED_BY)[0];
}

/** A reference's parts. */
export function compoundRefOf(ref: string): CompoundEntityRef {
  return parseEntityRef(ref);
}

/**
 * A reference as a person reads it where no entity was read for it: the
 * name, with its namespace where it is not `default`, and its kind where
 * the list mixes kinds.
 */
export function refLabel(
  ref: string,
  { withKind = false }: { withKind?: boolean } = {},
): string {
  const { kind, namespace, name } = parseEntityRef(ref);
  const qualified = namespace === 'default' ? name : `${namespace}/${name}`;
  return withKind ? `${kind}:${qualified}` : qualified;
}

/** A link of the entity's `metadata.links`. */
export type CatalogEntityLink = { url: string; title: string; icon?: string };

/** `metadata.links` that have a URL. */
export function linksOf(entity: Entity): CatalogEntityLink[] {
  return (entity.metadata.links ?? [])
    .filter(link => typeof link.url === 'string' && link.url)
    .map(link => ({
      url: link.url,
      title: link.title?.trim() || link.url,
      icon: link.icon,
    }));
}

/** The source location annotation's URL (`url:` prefix dropped). */
export function sourceUrlOf(entity: Entity): string | undefined {
  const annotations = entity.metadata.annotations ?? {};
  const location =
    annotations['backstage.io/source-location'] ??
    annotations['backstage.io/managed-by-location'];
  if (!location?.startsWith('url:')) {
    return undefined;
  }
  return location.slice('url:'.length);
}

/** The edit URL annotation. */
export function editUrlOf(entity: Entity): string | undefined {
  return entity.metadata.annotations?.['backstage.io/edit-url'] || undefined;
}

/** The GitHub repository the entity names (`github.com/project-slug`). */
export function githubSlugOf(entity: Entity): string | undefined {
  return entity.metadata.annotations?.['github.com/project-slug'] || undefined;
}

/** The errors the catalog reports for the entity (`status.items`). */
export function processingErrorsOf(entity: Entity): string[] {
  const items =
    (entity as { status?: { items?: unknown[] } }).status?.items ?? [];
  return items.flatMap(item => {
    const { level, message, error } = (item ?? {}) as {
      level?: string;
      message?: string;
      error?: { message?: string };
    };
    if (level !== 'error') {
      return [];
    }
    const text = message || error?.message;
    return text ? [text] : [];
  });
}

/** The entity's kind as a person reads it: its own spelling ("API"). */
export function kindLabelOf(entity: Entity): string {
  return entity.kind;
}

/** "a" or "an", for the kind's label. */
function articleOf(word: string): string {
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}

/**
 * The first message of a session about the entity: what it is, who owns
 * it, where it belongs and where it comes from, and an ask. Troubleshoot
 * where the catalog reports errors for it, with the errors.
 */
export function catalogEntityAiPrompt(entity: Entity): {
  troubleshoot: boolean;
  message: string;
  title: string;
} {
  const kind = kindLabelOf(entity);
  const ref = refOf(entity);
  const facts: string[] = [];
  const type = typeOf(entity);
  if (type) {
    facts.push(`Its type is '${type}'.`);
  }
  const owner = ownerRefOf(entity);
  if (owner) {
    facts.push(`It is owned by '${owner}'.`);
  }
  const lifecycle = specText(entity, 'lifecycle');
  if (lifecycle) {
    facts.push(`Its lifecycle is '${lifecycle}'.`);
  }
  const system = specText(entity, 'system');
  if (system) {
    facts.push(`It is part of system '${system}'.`);
  }
  const source = sourceUrlOf(entity);
  if (source) {
    facts.push(`Its source is at ${source}.`);
  }
  const errors = processingErrorsOf(entity);
  const troubleshoot = errors.length > 0;
  let about = `There is ${articleOf(kind)} ${kind} '${ref}' in the software catalog.`;
  if (facts.length > 0) {
    about += ` ${facts.join(' ')}`;
  }
  if (troubleshoot) {
    about += `\n\nThe catalog reports ${errors.length === 1 ? 'an error' : 'errors'} for it:\n${errors.map(error => `- ${error}`).join('\n')}`;
  }
  const ask = troubleshoot
    ? 'Please help me troubleshoot it.'
    : 'Please give me an overview of what it is, who owns it and how it relates to the rest of the catalog, so that I can ask further questions about it.';
  return {
    troubleshoot,
    message: `${about}\n\n${ask}`,
    title: `${kind} ${entity.metadata.name}`,
  };
}
