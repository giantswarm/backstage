import { Button, Flex } from '@backstage/ui';
import { FileView, saveFile } from '@giantswarm/backstage-plugin-ui-react';
import { dump } from 'js-yaml';

import type { Manifest } from '../../lib/clusterManager';

/** The manifests as one multi-document YAML, in their order. */
export function manifestsYaml(manifests: Manifest[]): string {
  return manifests
    .map(manifest => dump(manifest, { noRefs: true }))
    .join('---\n');
}

/**
 * cluster-manager's rendered manifests as one multi-document YAML file
 * (`filename`), with Download beside the code block's own copy control, for
 * the person who applies it another way.
 */
export function ManifestDocument({
  manifests,
  filename,
}: {
  manifests: Manifest[];
  filename: string;
}) {
  const content = manifestsYaml(manifests);
  return (
    <Flex direction="column" gap="1">
      <FileView filename={filename} content={content} language="yaml" />
      <Flex gap="2">
        <Button
          size="small"
          variant="tertiary"
          onPress={() => saveFile(content, filename, 'text/yaml')}
        >
          Download
        </Button>
      </Flex>
    </Flex>
  );
}
