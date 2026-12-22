import { type ReactNode, useMemo, useState } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { dump } from 'js-yaml';
import type { CompoundEntityRef, Entity } from '@backstage/catalog-model';
import { Alert, Button, ButtonLink, Flex, Link } from '@backstage/ui';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import { useRouteRef as useLegacyRouteRef } from '@backstage/core-plugin-api';
import { entityRouteRef } from '@backstage/plugin-catalog-react';
import { AgentPromptButton } from '@giantswarm/backstage-plugin-agent-platform-react';
import { useMainSessionEnd } from '@giantswarm/backstage-plugin-gs-react';
import {
  type BreadcrumbItem,
  CopyableErrorAlert,
  EmptyStateCard,
  ManifestDialog,
  MarkerBadge,
  MoreActionsMenu,
  type MoreActionsMenuItem,
  ShellPage,
  ShellPageBadgeSkeleton,
  ShellPageFactsSkeleton,
  ShellPageTitleSkeleton,
  useSplatBasePath,
} from '@giantswarm/backstage-plugin-ui-react';
import { appDeploymentTemplateRouteRef } from '../../../routes';
import { useSoftwareLinks } from '../SoftwareLinks';
import { catalogListHref } from '../SoftwareCatalogPanel/softwareCatalogList';
import {
  catalogEntityAiPrompt,
  catalogEntityTabsOf,
  displayNameOf,
  editUrlOf,
  kindOf,
  processingErrorsOf,
  refOf,
  SOFTWARE_CATALOG_ENTITY_PAGE_TABS,
  sourceUrlOf,
  specText,
} from './catalogEntityView';
import {
  CurrentCatalogEntityProvider,
  useCurrentCatalogEntity,
} from './CurrentCatalogEntity';
import { SoftwareCatalogEntityDependencies } from './SoftwareCatalogEntityDependencies';
import {
  SoftwareCatalogEntityDeployments,
  useEntityDeploymentsCount,
} from './SoftwareCatalogEntityDeployments';
import { SoftwareCatalogEntityFacts } from './SoftwareCatalogEntityFacts';
import { SoftwareCatalogEntityOverview } from './SoftwareCatalogEntityOverview';
import { useCatalogEntityRead } from './useCatalogEntityRead';

/**
 * What the app draws on an entity's page with plugins of its own: the
 * definition of an API (api-docs' widgets) and a system's relations graph
 * (catalog-graph). Without one, the page has no such tab.
 */
export type SoftwareCatalogEntityContent = {
  /** An API's definition, as the API's type is drawn. */
  renderApiDefinition?: (entity: Entity) => ReactNode;
  /**
   * The graph of the entity's relations; a click on another entity calls
   * `onOpen` with its reference.
   */
  renderGraph?: (
    entity: Entity,
    onOpen: (ref: CompoundEntityRef) => void,
  ) => ReactNode;
  /**
   * Header actions of the app's, before the page's own: Deploy on an
   * entity whose chart can be deployed. Nothing where it returns nothing.
   */
  renderActions?: (entity: Entity) => ReactNode;
};

/** The frame of every state of the page: breadcrumbs back to the list. */
function useFrame(name: string) {
  const links = useSoftwareLinks();
  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Software', href: links?.software },
    { label: 'Catalog', href: links?.catalog },
    { label: name },
  ];
  return {
    catalogHref: links?.catalog,
    frame: { breadcrumbs, documentTitle: [name, 'Catalog', 'Software'] },
  };
}

function BackToCatalog({ href }: { href: string | undefined }) {
  return href ? <Link href={href}>Back to catalog</Link> : null;
}

/** The page while its address is all it knows, in its final geometry. */
function LoadingPage({ name }: { name: string }) {
  const { frame } = useFrame(name);
  return (
    <ShellPage
      title={<ShellPageTitleSkeleton label={`Reading ${name}…`} />}
      {...frame}
      badges={<ShellPageBadgeSkeleton />}
      tabs={[SOFTWARE_CATALOG_ENTITY_PAGE_TABS[0]]}
      aside={<ShellPageFactsSkeleton />}
    >
      <ShellPageFactsSkeleton />
    </ShellPage>
  );
}

/** A state that leaves nothing of the entity to show. */
function NothingToShow({
  name,
  title,
  description,
}: {
  name: string;
  title: string;
  description: string;
}) {
  const { catalogHref, frame } = useFrame(name);
  return (
    <ShellPage title={name} {...frame}>
      <EmptyStateCard
        title={title}
        description={description}
        actions={<BackToCatalog href={catalogHref} />}
      />
    </ShellPage>
  );
}

/** A read that failed: a danger alert with Try again and a way back. */
function ReadFailed({
  name,
  description,
  onRetry,
}: {
  name: string;
  description: string;
  onRetry: () => void;
}) {
  const { catalogHref, frame } = useFrame(name);
  return (
    <ShellPage title={name} {...frame}>
      <Flex direction="column" gap="4" align="start">
        <Alert
          role="alert"
          status="danger"
          icon
          title={`Could not read ${name}`}
          description={description}
          customActions={
            <Button size="small" variant="secondary" onPress={onRetry}>
              Try again
            </Button>
          }
          style={{ alignSelf: 'stretch' }}
        />
        <BackToCatalog href={catalogHref} />
      </Flex>
    </ShellPage>
  );
}

/** The kind, and the lifecycle where it is not the usual `production`. */
function Badges({ entity }: { entity: Entity }) {
  const lifecycle = specText(entity, 'lifecycle');
  return (
    <Flex gap="2" align="center">
      <MarkerBadge tone="neutral">{entity.kind}</MarkerBadge>
      {lifecycle && lifecycle !== 'production' && (
        <MarkerBadge tone={lifecycle === 'deprecated' ? 'warning' : 'info'}>
          {lifecycle}
        </MarkerBadge>
      )}
    </Flex>
  );
}

/**
 * Asks an agent about the entity, as the cluster and app pages do;
 * "Troubleshoot with AI" where the catalog reports errors for it.
 */
function EntityAiButton({ entity }: { entity: Entity }) {
  const { troubleshoot, message, title } = catalogEntityAiPrompt(entity);
  return (
    <AgentPromptButton
      troubleshoot={troubleshoot}
      items={[{ message, title }]}
    />
  );
}

/**
 * A Template's Use template: the classic scaffolder's page for it, until
 * the Software section has a flow of its own.
 */
function UseTemplateButton({ entity }: { entity: Entity }) {
  const templateRoute = useRouteRef(appDeploymentTemplateRouteRef);
  if (!templateRoute) {
    return null;
  }
  const href = templateRoute({
    namespace: entity.metadata.namespace ?? 'default',
    templateName: entity.metadata.name,
  });
  return (
    <ButtonLink href={href} variant="secondary">
      Use template
    </ButtonLink>
  );
}

/**
 * The header's actions: the app's (`content.renderActions`), Use template on
 * a Template, and Inspect with AI.
 */
function Actions({
  entity,
  renderActions,
}: {
  entity: Entity;
  renderActions?: (entity: Entity) => ReactNode;
}) {
  return (
    <Flex gap="3" align="center">
      {renderActions?.(entity)}
      {kindOf(entity) === 'template' && <UseTemplateButton entity={entity} />}
      <EntityAiButton entity={entity} />
    </Flex>
  );
}

/** The classic catalog's page of the entity, while it exists. */
function useClassicEntityHref(entity: Entity): string | undefined {
  const classicEntity = useLegacyRouteRef(entityRouteRef);
  return classicEntity?.({
    kind: kindOf(entity),
    namespace: entity.metadata.namespace ?? 'default',
    name: entity.metadata.name,
  });
}

/** The ⋮ menu: the entity's YAML, its reference, its source, the classic page. */
function EntityMenu({
  entity,
  onViewYaml,
}: {
  entity: Entity;
  onViewYaml: () => void;
}) {
  const classicHref = useClassicEntityHref(entity);
  const source = sourceUrlOf(entity);
  const edit = editUrlOf(entity);
  const items: MoreActionsMenuItem[] = [
    { id: 'yaml', label: 'View entity YAML', onAction: onViewYaml },
    {
      id: 'copy-ref',
      label: 'Copy entity reference',
      onAction: () => void window.navigator.clipboard?.writeText(refOf(entity)),
    },
  ];
  if (source) {
    items.push({
      id: 'source',
      label: 'View source',
      href: source,
      newTab: true,
    });
  }
  if (edit) {
    items.push({ id: 'edit', label: 'Edit', href: edit, newTab: true });
  }
  if (classicHref) {
    items.push({
      id: 'classic',
      label: 'Open in classic catalog',
      href: classicHref,
      separatorBefore: true,
    });
  }
  return <MoreActionsMenu items={items} />;
}

/** The errors the catalog reports for the entity, one alert. */
function ProcessingErrors({ entity }: { entity: Entity }) {
  const errors = processingErrorsOf(entity);
  if (errors.length === 0) {
    return null;
  }
  return (
    <CopyableErrorAlert
      status="danger"
      title={
        errors.length === 1
          ? 'The catalog reports an error for this entity'
          : `The catalog reports ${errors.length} errors for this entity`
      }
      message={errors.join('\n')}
    />
  );
}

/** A tab whose content the app draws. */
function AppContent({ children }: { children: ReactNode }) {
  return <div style={{ minWidth: 0 }}>{children}</div>;
}

/** The page of an entity that has been read. */
function EntityPage({ content }: { content: SoftwareCatalogEntityContent }) {
  const { entity } = useCurrentCatalogEntity();
  const links = useSoftwareLinks();
  const navigate = useNavigate();
  const name = displayNameOf(entity);
  const { frame } = useFrame(name);
  const basePath = useSplatBasePath();
  const { pathname, search } = useLocation();
  const [isYamlOpen, setYamlOpen] = useState(false);
  const yaml = useMemo(
    () => dump(entity, { lineWidth: -1, noRefs: true }),
    [entity],
  );
  const deploymentsCount = useEntityDeploymentsCount(entity);
  const tabs = catalogEntityTabsOf(entity, {
    definition: Boolean(content.renderApiDefinition),
    graph: Boolean(content.renderGraph),
  }).map(tab =>
    tab.id === 'deployments' ? { ...tab, count: deploymentsCount } : tab,
  );
  const has = (id: string) => tabs.some(tab => tab.id === id);
  // The facts column belongs to Overview; a later tab takes the width.
  const isOverview =
    pathname.replace(/\/+$/, '') === basePath.replace(/\/+$/, '');
  const openEntity = (ref: CompoundEntityRef) => {
    if (links?.entity) {
      navigate(links.entity(ref));
    }
  };

  return (
    <ShellPage
      title={name}
      {...frame}
      badges={<Badges entity={entity} />}
      description={entity.metadata.description?.trim() || undefined}
      actions={
        <Actions entity={entity} renderActions={content.renderActions} />
      }
      menu={<EntityMenu entity={entity} onViewYaml={() => setYamlOpen(true)} />}
      tabs={tabs}
      tabsBasePath={basePath}
      aside={isOverview ? <SoftwareCatalogEntityFacts /> : undefined}
    >
      <Flex direction="column" gap="5">
        <ProcessingErrors entity={entity} />
        <Routes>
          <Route index element={<SoftwareCatalogEntityOverview />} />
          {has('deployments') && (
            <Route
              path="deployments"
              element={<SoftwareCatalogEntityDeployments />}
            />
          )}
          {has('dependencies') && (
            <Route
              path="dependencies"
              element={<SoftwareCatalogEntityDependencies />}
            />
          )}
          {has('definition') && content.renderApiDefinition && (
            <Route
              path="definition"
              element={
                <AppContent>{content.renderApiDefinition(entity)}</AppContent>
              }
            />
          )}
          {has('graph') && content.renderGraph && (
            <Route
              path="graph"
              element={
                <AppContent>
                  {content.renderGraph(entity, openEntity)}
                </AppContent>
              }
            />
          )}
          {/* A tab the entity does not have lands on Overview. */}
          <Route
            path="*"
            element={<Navigate to={`${basePath}${search}`} replace />}
          />
        </Routes>
      </Flex>
      <ManifestDialog
        isOpen={isYamlOpen}
        onOpenChange={setYamlOpen}
        title="Entity YAML"
        manifest={yaml}
        description={
          <>
            <strong>{refOf(entity)}</strong> as the software catalog serves it,
            with the relations it computed.
          </>
        }
      />
    </ShellPage>
  );
}

/** "component", "API": how a not-found title names the kind. */
function kindWord(kind: string): string {
  return kind === 'api' ? 'API' : kind;
}

/**
 * An entity's page in the Software section's catalog: its read, in the
 * states the page can be in, then the entity with its routed tabs.
 */
export function SoftwareCatalogEntityPage({
  entityRef,
  content = {},
}: {
  entityRef: CompoundEntityRef;
  content?: SoftwareCatalogEntityContent;
}) {
  const read = useCatalogEntityRead(entityRef);
  const sessionEnd = useMainSessionEnd();
  const { name, namespace, kind } = entityRef;

  if (read.state === 'read') {
    return (
      <CurrentCatalogEntityProvider entity={read.entity}>
        <EntityPage content={content} />
      </CurrentCatalogEntityProvider>
    );
  }
  if (read.state === 'not-found') {
    return (
      <NothingToShow
        name={name}
        title={`No ${kindWord(kind)} ${name} in namespace ${namespace}`}
        description="It may have been removed from the catalog or renamed, or the link names another kind or namespace."
      />
    );
  }
  if (read.state === 'failed') {
    if (sessionEnd) {
      return (
        <NothingToShow
          name={name}
          title={`Could not read ${name}`}
          description="Your session in this browser ended. Sign in again to see it."
        />
      );
    }
    return (
      <ReadFailed
        name={name}
        description={`The software catalog did not answer the request for ${kindWord(kind)} ${namespace}/${name}: ${read.error.message}`}
        onRetry={read.retry}
      />
    );
  }
  return <LoadingPage name={name} />;
}

/** To the Catalog list, for an address that names no entity. */
function ToCatalog({ kind }: { kind?: string }) {
  const catalog = useSoftwareLinks()?.catalog;
  if (!catalog) {
    return null;
  }
  return (
    <Navigate
      to={kind ? catalogListHref(catalog, { kind: [kind] }) : catalog}
      replace
    />
  );
}

/** `<namespace>/<name>[/<tab>]` under the kind. */
function EntityAddressRoute({
  kind,
  content,
}: {
  kind: string;
  content: SoftwareCatalogEntityContent;
}) {
  const { namespace, name } = useParams();
  if (!namespace || !name) {
    return <ToCatalog kind={kind} />;
  }
  return (
    <SoftwareCatalogEntityPage
      // Another entity's address starts the page's state afresh.
      key={`${kind}:${namespace}/${name}`}
      entityRef={{ kind, namespace, name }}
      content={content}
    />
  );
}

/**
 * The page at its address, mounted by the app's Software page under
 * `catalog/:kind/*`: `<kind>/<namespace>/<name>[/<tab>]`, the kind in
 * lowercase (another spelling redirects to it). An address too short opens
 * the list, of that kind.
 */
export function SoftwareCatalogEntityRoute(
  content: SoftwareCatalogEntityContent,
) {
  const { kind = '' } = useParams();
  const { pathname, search } = useLocation();
  const lower = kind.toLocaleLowerCase('en-US');
  if (lower !== kind) {
    const at = pathname.lastIndexOf(`/${kind}/`);
    const to =
      at >= 0
        ? `${pathname.slice(0, at)}/${lower}/${pathname.slice(at + kind.length + 2)}`
        : undefined;
    return to ? <Navigate to={`${to}${search}`} replace /> : <ToCatalog />;
  }
  return (
    <Routes>
      <Route
        path=":namespace/:name/*"
        element={<EntityAddressRoute kind={kind} content={content} />}
      />
      <Route path="*" element={<ToCatalog kind={kind} />} />
    </Routes>
  );
}
