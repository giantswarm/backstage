import { useState } from 'react';
import {
  type ApiEntity,
  type CompoundEntityRef,
  type Entity,
  getCompoundEntityRef,
  parseEntityRef,
} from '@backstage/catalog-model';
import { useApi } from '@backstage/core-plugin-api';
import { Flex, Text } from '@backstage/ui';
import { apiDocsConfigRef } from '@backstage/plugin-api-docs';
import {
  Direction,
  EntityRelationsGraph,
} from '@backstage/plugin-catalog-graph';
import type { SoftwareCatalogEntityContent } from '@giantswarm/backstage-plugin-gs';
import {
  CodeBlock,
  SegmentedRadioGroup,
} from '@giantswarm/backstage-plugin-ui-react';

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

/**
 * A system's relations as catalog-graph draws them, as the classic Graph
 * tab does; a click on another entity opens its page in the Software
 * section.
 */
function RelationsGraph({
  entity,
  onOpen,
}: {
  entity: Entity;
  onOpen: (ref: CompoundEntityRef) => void;
}) {
  const root = getCompoundEntityRef(entity);
  return (
    <div
      style={{
        height: 640,
        border: '1px solid var(--bui-border-1)',
        borderRadius: 'var(--bui-radius-4)',
        overflow: 'hidden',
      }}
    >
      <EntityRelationsGraph
        rootEntityNames={root}
        maxDepth={1}
        unidirectional
        mergeRelations
        direction={Direction.LEFT_RIGHT}
        zoom="enable-on-click"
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
  );
}

/**
 * What the app draws on a catalog entity's page in the Software section,
 * with the api-docs and catalog-graph plugins it installs: the gs plugin
 * does not import them.
 */
export const softwareCatalogEntityContent: SoftwareCatalogEntityContent = {
  renderApiDefinition: entity => <ApiDefinition entity={entity} />,
  renderGraph: (entity, onOpen) => (
    <RelationsGraph entity={entity} onOpen={onOpen} />
  ),
};
