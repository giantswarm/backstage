import type { ReactNode } from 'react';
import { Card, Flex, Text } from '@backstage/ui';
import ChevronRightIcon from '@material-ui/icons/ChevronRight';

/** A full-width row, bordered like a table's frame rather than a raised card. */
const ENTRY_STYLE = {
  border: '1px solid var(--bui-border-1)',
  padding: 'var(--bui-space-3) var(--bui-space-4)',
} as const;

/** The row's height: a 16px heading and a line of 14px text, padded. */
export const ENTRY_CARD_HEIGHT = 72;

/**
 * A way into a page from the top of another, as one link over the whole
 * row: a heading with a chevron and a line saying what is there. Neutral
 * content, not an alert. Customize › Models' Model hosting, Network
 * policies' Blocked outgoing connections and the Platform section's
 * environments.
 */
export function EntryCard({
  href,
  title,
  description,
}: {
  href: string;
  title: string;
  description: ReactNode;
}) {
  return (
    <Card href={href} label={title} style={ENTRY_STYLE}>
      <Flex direction="column" gap="1">
        <Flex align="center" gap="0.5">
          <Text as="h2" variant="body-large" weight="bold">
            {title}
          </Text>
          <ChevronRightIcon aria-hidden fontSize="small" />
        </Flex>
        <Text variant="body-medium" color="secondary">
          {description}
        </Text>
      </Flex>
    </Card>
  );
}
