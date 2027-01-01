import type { ReactNode } from 'react';
import { Flex, Text } from '@backstage/ui';

/** A titled part of the workspace drawer. */
export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Flex direction="column" gap="1">
      <Text as="h3" variant="body-small" weight="bold" color="secondary">
        {title}
      </Text>
      {children}
    </Flex>
  );
}
