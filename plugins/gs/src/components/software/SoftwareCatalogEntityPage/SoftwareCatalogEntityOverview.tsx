import { parseEntityRef } from '@backstage/catalog-model';
import {
  RELATION_API_CONSUMED_BY,
  RELATION_API_PROVIDED_BY,
  RELATION_CONSUMES_API,
  RELATION_DEPENDENCY_OF,
  RELATION_DEPENDS_ON,
  RELATION_HAS_MEMBER,
  RELATION_HAS_PART,
  RELATION_MEMBER_OF,
  RELATION_OWNER_OF,
  RELATION_PARENT_OF,
  RELATION_PROVIDES_API,
} from '@backstage/catalog-model';
import { Flex, Link, Text } from '@backstage/ui';
import AccountTreeOutlinedIcon from '@material-ui/icons/AccountTreeOutlined';
import CallMadeIcon from '@material-ui/icons/CallMade';
import CallReceivedIcon from '@material-ui/icons/CallReceived';
import CategoryOutlinedIcon from '@material-ui/icons/CategoryOutlined';
import ExtensionOutlinedIcon from '@material-ui/icons/ExtensionOutlined';
import FolderOpenOutlinedIcon from '@material-ui/icons/FolderOpenOutlined';
import GroupOutlinedIcon from '@material-ui/icons/GroupOutlined';
import ListAltOutlinedIcon from '@material-ui/icons/ListAltOutlined';
import PersonOutlineIcon from '@material-ui/icons/PersonOutline';
import StorageOutlinedIcon from '@material-ui/icons/StorageOutlined';
import {
  type Fact,
  FactList,
  Mono,
  TechnicalDetailsFoldOut,
} from '@giantswarm/backstage-plugin-ui-react';
import { PlatformPanel } from '../../platform/PlatformPanel';
import { PlatformRawChips } from '../../platform/PlatformRawChips';
import { useSoftwareLinks } from '../SoftwareLinks';
import { catalogListHref } from '../SoftwareCatalogPanel/softwareCatalogList';
import { kindOf, relationRefs, relationRefsOfKind } from './catalogEntityView';
import { useCurrentCatalogEntity } from './CurrentCatalogEntity';
import { RelatedEntitiesPanel } from './RelatedEntitiesPanel';

/** A panel of the related entities of one relation, from the page's read. */
function Related({
  title,
  icon,
  refs,
  empty,
  showKind,
}: {
  title: string;
  icon: JSX.Element;
  refs: string[];
  empty: string;
  showKind?: boolean;
}) {
  const { related } = useCurrentCatalogEntity();
  return (
    <RelatedEntitiesPanel
      title={title}
      icon={icon}
      refs={refs}
      related={related}
      empty={empty}
      showKind={showKind}
    />
  );
}

/** The catalog's own kinds as a person reads them. */
const KIND_LABELS: Record<string, string> = {
  component: 'Components',
  api: 'APIs',
  system: 'Systems',
  domain: 'Domains',
  resource: 'Resources',
  template: 'Templates',
  group: 'Groups',
  user: 'Users',
  location: 'Locations',
};

/** The kinds the catalog's owners own, in the order the list offers them. */
const OWNED_KIND_ORDER = [
  'component',
  'api',
  'system',
  'domain',
  'resource',
  'template',
];

/**
 * What a group or a person owns, counted by kind from the references alone:
 * each count a link to the Catalog list, filtered by the owner and the kind.
 */
function OwnershipPanel() {
  const { entity } = useCurrentCatalogEntity();
  const links = useSoftwareLinks();
  const owned = relationRefs(entity, RELATION_OWNER_OF);
  const counts = new Map<string, { label: string; count: number }>();
  for (const ref of owned) {
    const { kind } = parseEntityRef(ref);
    const key = kind.toLocaleLowerCase('en-US');
    const entry = counts.get(key) ?? {
      label: KIND_LABELS[key] ?? kind,
      count: 0,
    };
    entry.count += 1;
    counts.set(key, entry);
  }
  const rank = (key: string) => {
    const index = OWNED_KIND_ORDER.indexOf(key);
    return index === -1 ? OWNED_KIND_ORDER.length : index;
  };
  const kinds = [...counts.keys()].sort(
    (a, b) => rank(a) - rank(b) || a.localeCompare(b),
  );
  const owner = `${kindOf(entity)}:${entity.metadata.namespace ?? 'default'}/${entity.metadata.name}`;
  const facts: Fact[] = kinds.map(key => {
    const { label, count } = counts.get(key)!;
    const text = String(count);
    return {
      label,
      value: links?.catalog ? (
        <Link
          href={catalogListHref(links.catalog, {
            kind: [key],
            owner: [owner],
          })}
          aria-label={`${count} ${label} owned by ${entity.metadata.name}`}
        >
          {text}
        </Link>
      ) : (
        text
      ),
    };
  });
  return (
    <PlatformPanel
      title="Ownership"
      icon={<FolderOpenOutlinedIcon fontSize="inherit" />}
      footnote={
        owned.length > 0
          ? 'Directly owned only, not through subgroups. Each count opens the catalog filtered by it.'
          : undefined
      }
    >
      {facts.length > 0 ? (
        <FactList facts={facts} labelWidth={140} size="medium" />
      ) : (
        <Text as="p" variant="body-medium" color="secondary">
          Owns nothing in the catalog.
        </Text>
      )}
    </PlatformPanel>
  );
}

/** A Template's steps, the titles of its `spec.parameters`. */
function TemplateStepsPanel() {
  const { entity } = useCurrentCatalogEntity();
  const parameters = (entity.spec as { parameters?: unknown } | undefined)
    ?.parameters;
  const steps = [parameters ?? []]
    .flat()
    .map(step =>
      step && typeof step === 'object' && 'title' in step
        ? String((step as { title: unknown }).title)
        : undefined,
    )
    .filter((title): title is string => Boolean(title));
  return (
    <PlatformPanel
      title="Steps"
      icon={<ListAltOutlinedIcon fontSize="inherit" />}
    >
      {steps.length > 0 ? (
        <ol style={{ margin: 0, paddingInlineStart: 'var(--bui-space-5)' }}>
          {steps.map((step, index) => (
            <li key={`${index}:${step}`}>
              <Text variant="body-medium">{step}</Text>
            </li>
          ))}
        </ol>
      ) : (
        <Text as="p" variant="body-medium" color="secondary">
          It asks for nothing before it runs.
        </Text>
      )}
    </PlatformPanel>
  );
}

/** The entity as the catalog has it: its reference, labels and annotations. */
function TechnicalDetails() {
  const { entity } = useCurrentCatalogEntity();
  const facts: Fact[] = [
    {
      label: 'Reference',
      value: (
        <Mono>{`${kindOf(entity)}:${entity.metadata.namespace ?? 'default'}/${entity.metadata.name}`}</Mono>
      ),
    },
    { label: 'API version', value: <Mono>{entity.apiVersion}</Mono> },
  ];
  if (entity.metadata.uid) {
    facts.push({ label: 'UID', value: <Mono>{entity.metadata.uid}</Mono> });
  }
  const entries = (title: string, values: Record<string, string>) => (
    <Flex direction="column" gap="2">
      <Text as="p" variant="body-medium">
        {title}
      </Text>
      {Object.keys(values).length > 0 ? (
        <PlatformRawChips entries={values} aria-label={title} />
      ) : (
        <Text variant="body-medium" color="secondary">
          None
        </Text>
      )}
    </Flex>
  );
  return (
    <TechnicalDetailsFoldOut defaultExpanded={false}>
      <Flex direction="column" gap="4">
        <FactList facts={facts} labelWidth={140} size="medium" />
        {entries('Labels', entity.metadata.labels ?? {})}
        {entries('Annotations', entity.metadata.annotations ?? {})}
      </Flex>
    </TechnicalDetailsFoldOut>
  );
}

const ICON = { fontSize: 'inherit' } as const;

/** The panels of the Overview that list related entities, by kind. */
function KindPanels() {
  const { entity } = useCurrentCatalogEntity();
  const kind = kindOf(entity);
  switch (kind) {
    case 'component': {
      const subcomponents = relationRefsOfKind(
        entity,
        RELATION_HAS_PART,
        'component',
      );
      return (
        <>
          <Related
            title="Provided APIs"
            icon={<CallMadeIcon {...ICON} />}
            refs={relationRefs(entity, RELATION_PROVIDES_API)}
            empty="It provides no API."
          />
          <Related
            title="Consumed APIs"
            icon={<CallReceivedIcon {...ICON} />}
            refs={relationRefs(entity, RELATION_CONSUMES_API)}
            empty="It consumes no API."
          />
          {subcomponents.length > 0 && (
            <Related
              title="Subcomponents"
              icon={<ExtensionOutlinedIcon {...ICON} />}
              refs={subcomponents}
              empty=""
            />
          )}
        </>
      );
    }
    case 'api':
      return (
        <>
          <Related
            title="Providers"
            icon={<CallMadeIcon {...ICON} />}
            refs={relationRefs(entity, RELATION_API_PROVIDED_BY)}
            empty="No component provides it."
          />
          <Related
            title="Consumers"
            icon={<CallReceivedIcon {...ICON} />}
            refs={relationRefs(entity, RELATION_API_CONSUMED_BY)}
            empty="No component consumes it."
          />
        </>
      );
    case 'system':
      return (
        <>
          <Related
            title="Components"
            icon={<ExtensionOutlinedIcon {...ICON} />}
            refs={relationRefsOfKind(entity, RELATION_HAS_PART, 'component')}
            empty="It has no components."
          />
          <Related
            title="APIs"
            icon={<CallMadeIcon {...ICON} />}
            refs={relationRefsOfKind(entity, RELATION_HAS_PART, 'api')}
            empty="It has no APIs."
          />
          <Related
            title="Resources"
            icon={<StorageOutlinedIcon {...ICON} />}
            refs={relationRefsOfKind(entity, RELATION_HAS_PART, 'resource')}
            empty="It has no resources."
          />
        </>
      );
    case 'domain':
      return (
        <>
          <Related
            title="Systems"
            icon={<CategoryOutlinedIcon {...ICON} />}
            refs={relationRefsOfKind(entity, RELATION_HAS_PART, 'system')}
            empty="It has no systems."
          />
          <Related
            title="Subdomains"
            icon={<AccountTreeOutlinedIcon {...ICON} />}
            refs={relationRefsOfKind(entity, RELATION_HAS_PART, 'domain')}
            empty="It has no subdomains."
          />
        </>
      );
    case 'resource': {
      const dependsOn = relationRefs(entity, RELATION_DEPENDS_ON);
      return (
        <>
          <Related
            title="Depended on by"
            icon={<CallReceivedIcon {...ICON} />}
            refs={relationRefs(entity, RELATION_DEPENDENCY_OF)}
            empty="Nothing in the catalog depends on it."
            showKind
          />
          {dependsOn.length > 0 && (
            <Related
              title="Depends on"
              icon={<CallMadeIcon {...ICON} />}
              refs={dependsOn}
              empty=""
              showKind
            />
          )}
        </>
      );
    }
    case 'group':
      return (
        <>
          <Related
            title="Members"
            icon={<PersonOutlineIcon {...ICON} />}
            refs={relationRefsOfKind(entity, RELATION_HAS_MEMBER, 'user')}
            empty="It has no members of its own."
          />
          <Related
            title="Subgroups"
            icon={<GroupOutlinedIcon {...ICON} />}
            refs={relationRefsOfKind(entity, RELATION_PARENT_OF, 'group')}
            empty="It has no subgroups."
          />
          <OwnershipPanel />
        </>
      );
    case 'user':
      return (
        <>
          <Related
            title="Groups"
            icon={<GroupOutlinedIcon {...ICON} />}
            refs={relationRefsOfKind(entity, RELATION_MEMBER_OF, 'group')}
            empty="They are in no group."
          />
          <OwnershipPanel />
        </>
      );
    case 'template':
      return <TemplateStepsPanel />;
    default:
      return null;
  }
}

/**
 * An entity's Overview: the entities it relates to, by its kind (a
 * component's APIs, a system's parts, a group's members and what it owns,
 * a template's steps), then the entity as the catalog has it, folded.
 */
export function SoftwareCatalogEntityOverview() {
  return (
    <Flex direction="column" gap="5">
      <KindPanels />
      <TechnicalDetails />
    </Flex>
  );
}
