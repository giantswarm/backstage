import { useMemo, useState } from 'react';
import { makeStyles } from '@material-ui/core/styles';
import {
  type ApiEntity,
  type CompoundEntityRef,
  type Entity,
  getCompoundEntityRef,
  parseEntityRef,
  stringifyEntityRef,
} from '@backstage/catalog-model';
import { useApi } from '@backstage/core-plugin-api';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import { Flex, Text } from '@backstage/ui';
import { apiDocsConfigRef } from '@backstage/plugin-api-docs';
import {
  Direction,
  EntityRelationsGraph,
} from '@backstage/plugin-catalog-graph';
import type { SoftwareCatalogEntityContent } from '@giantswarm/backstage-plugin-gs';
import {
  DEPLOY_ENTITY_PARAM,
  DeployAppButton,
} from '@giantswarm/backstage-plugin-cluster-manager';
import {
  CodeBlock,
  SegmentedRadioGroup,
} from '@giantswarm/backstage-plugin-ui-react';

import { softwareDeployAppRouteRef } from '../routes';

type DefinitionView = 'rendered' | 'raw';

/**
 * An API's definition: as api-docs draws its type (the app's widgets, the
 * CRD one among them), or as written. A type without a widget shows as
 * written only.
 */
function ApiDefinition({ entity }: { entity: Entity }) {
  const config = useApi(apiDocsConfigRef);
  const api = entity as ApiEntity;
  const widget = config.getApiDefinitionWidget(api);
  const definition =
    typeof api.spec?.definition === 'string' ? api.spec.definition : '';
  const [view, setView] = useState<DefinitionView>('rendered');
  if (!definition.trim()) {
    return (
      <Text as="p" variant="body-medium" color="secondary">
        It has no definition in the catalog.
      </Text>
    );
  }
  const raw = (
    <CodeBlock
      text={definition}
      language={widget?.rawLanguage ?? api.spec.type}
      copyEnabled
      aria-label="Definition as written"
    />
  );
  if (!widget) {
    return (
      <Flex direction="column" gap="3">
        <Text as="p" variant="body-medium" color="secondary">
          The portal draws no {api.spec.type} definition: it shows as written.
        </Text>
        {raw}
      </Flex>
    );
  }
  return (
    <Flex direction="column" gap="3">
      <SegmentedRadioGroup<DefinitionView>
        aria-label="Show the definition"
        options={[
          { value: 'rendered', label: widget.title },
          { value: 'raw', label: 'As written' },
        ]}
        value={view}
        onChange={setView}
      />
      {view === 'rendered' ? widget.component(definition) : raw}
    </Flex>
  );
}

/** The graph's height, as the box it is drawn in. */
const GRAPH_HEIGHT = 640;

const useGraphStyles = makeStyles({
  box: {
    border: '1px solid var(--bui-border-1)',
    borderRadius: 'var(--bui-radius-4)',
    overflow: 'hidden',
  },
  // catalog-graph's own class for the graph: its height, so the drawing
  // fits the box (the classic Graph tab gives its card a height the same
  // way).
  graph: {
    height: GRAPH_HEIGHT,
  },
});

/**
 * A system's relations as catalog-graph draws them, as the classic Graph
 * tab does; a click on another entity opens its page in the Software
 * section.
 *
 * Zoom and pan as on the classic tab: the wheel zooms and a drag pans
 * once the graph was pressed, so the wheel scrolls the page until then.
 * Upstream's `enable-on-click` waits for a click on the drawing's
 * background; here a press anywhere in the box turns them on (the graph
 * is redrawn with `zoom="enabled"`), and a line above the graph says so.
 */
export function RelationsGraph({
  entity,
  onOpen,
}: {
  entity: Entity;
  onOpen: (ref: CompoundEntityRef) => void;
}) {
  const classes = useGraphStyles();
  const [zoomOn, setZoomOn] = useState(false);
  // One object per entity: a new one each render would read the graph's
  // relations again.
  const root = useMemo(() => getCompoundEntityRef(entity), [entity]);
  return (
    <Flex direction="column" gap="2">
      <Text variant="body-small" color="secondary">
        {zoomOn
          ? 'Scroll to zoom, drag to move. Click an entity to open its page.'
          : 'Click the graph to zoom and move it. Click an entity to open its page.'}
      </Text>
      <div
        className={classes.box}
        data-zoom={zoomOn ? 'enabled' : 'enable-on-press'}
        onPointerDownCapture={() => setZoomOn(true)}
      >
        <EntityRelationsGraph
          className={classes.graph}
          rootEntityNames={root}
          maxDepth={1}
          unidirectional
          mergeRelations
          direction={Direction.LEFT_RIGHT}
          zoom={zoomOn ? 'enabled' : 'disabled'}
          onNodeClick={node => {
            const ref = parseEntityRef(node.id);
            if (
              ref.kind.toLocaleLowerCase('en-US') !==
                root.kind.toLocaleLowerCase('en-US') ||
              ref.namespace !== root.namespace ||
              ref.name !== root.name
            ) {
              onOpen(ref);
            }
          }}
        />
      </div>
    </Flex>
  );
}

/**
 * Deploy on an entity whose chart can be deployed, opening the Deploy flow
 * of the Software section (cluster-manager's), which names the entity.
 */
function DeployAction({ entity }: { entity: Entity }) {
  const deployLink = useRouteRef(softwareDeployAppRouteRef);
  if (!deployLink) {
    return null;
  }
  const href = `${deployLink()}?${DEPLOY_ENTITY_PARAM}=${encodeURIComponent(
    stringifyEntityRef(entity),
  )}`;
  return <DeployAppButton entity={entity} href={href} />;
}

/**
 * What the app draws on a catalog entity's page in the Software section,
 * with the api-docs, catalog-graph and cluster-manager plugins it installs:
 * the gs plugin does not import them.
 */
export const softwareCatalogEntityContent: SoftwareCatalogEntityContent = {
  renderApiDefinition: entity => <ApiDefinition entity={entity} />,
  renderGraph: (entity, onOpen) => (
    <RelationsGraph entity={entity} onOpen={onOpen} />
  ),
  renderActions: entity => <DeployAction entity={entity} />,
};
