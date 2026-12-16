import { Cell, Flex, Text } from '@backstage/ui';

export function OwnerCell({
  label,
  namespace,
  showNamespace = false,
  namespaceOnly = false,
}: {
  label: string;
  namespace?: string;
  showNamespace?: boolean;
  namespaceOnly?: boolean;
}) {
  return (
    <Cell>
      <Flex direction="column" gap="0.5" style={{ minWidth: 0 }}>
        <Text
          as="p"
          variant="body-medium"
          color={namespaceOnly ? 'secondary' : 'primary'}
          style={{ overflowWrap: 'anywhere' }}
          title={
            namespaceOnly
              ? `Namespace ${label}, no organization`
              : [label, namespace && `Namespace ${namespace}`]
                  .filter(Boolean)
                  .join('\n')
          }
        >
          {label}
        </Text>
        {showNamespace && namespace && !namespaceOnly && (
          <Text
            as="p"
            variant="body-medium"
            color="secondary"
            truncate
            title={namespace}
          >
            {namespace}
          </Text>
        )}
      </Flex>
    </Cell>
  );
}
