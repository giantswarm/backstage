import type { Meta, StoryObj } from '@storybook/react';
import type { CSSProperties, ReactNode } from 'react';
import {
  Button,
  ButtonIcon,
  ButtonLink,
  Card,
  CardBody,
  Cell,
  Column,
  Flex,
  Row,
  TableBody,
  TableHeader,
  TableRoot,
  Text,
} from '@backstage/ui';
import CloseIcon from '@material-ui/icons/Close';
import FileCopyOutlined from '@material-ui/icons/FileCopyOutlined';
import MoreHorizIcon from '@material-ui/icons/MoreHoriz';

/*
 * The fill agent-shell.css gives the shell's non-primary buttons, beside the
 * look bui gives them without it. The "before" column restores bui's fills
 * here, for the story only: unlayered, so it wins over the shell's layered
 * rule. Its scene has no grey surface, so it restores the page's and a
 * card's fills only.
 */
const BEFORE_CSS = `
.button-bg-before :is(.bui-Button, .bui-ButtonLink, .bui-ButtonIcon)[data-variant='secondary']:not([data-destructive='true']) {
  --bg: var(--bui-bg-neutral-1);
  --bg-hover: var(--bui-bg-neutral-1-hover);
  --bg-active: var(--bui-bg-neutral-1-pressed);
}
.button-bg-before :is(.bui-Button, .bui-ButtonLink, .bui-ButtonIcon)[data-variant='secondary'][data-on-bg='neutral-1']:not([data-destructive='true']) {
  --bg: var(--bui-bg-neutral-2);
  --bg-hover: var(--bui-bg-neutral-2-hover);
  --bg-active: var(--bui-bg-neutral-2-pressed);
}
.button-bg-before :is(.bui-Button, .bui-ButtonLink)[data-variant='tertiary'] {
  --bg: transparent;
}
.button-bg-before :is(.bui-Button, .bui-ButtonLink, .bui-ButtonIcon):is([data-disabled='true'], [data-ispending='true']) {
  --bg-hover: var(--bg);
  --bg-active: var(--bg);
}
`;

function Scene() {
  return (
    <Flex direction="column" gap="5">
      <Flex justify="between" align="center">
        <Text as="h2" variant="title-x-small" weight="bold">
          Connectors
        </Text>
        <Button variant="secondary" size="small">
          Add connector
        </Button>
      </Flex>

      <Flex direction="column" gap="2">
        <Text as="p">
          Connectors give the agent tools. Each one signs in on its own.
        </Text>
        <Flex gap="2">
          <Button variant="secondary">Edit</Button>
          <Button variant="tertiary">Cancel</Button>
        </Flex>
      </Flex>

      <Flex direction="column" gap="2">
        <TableRoot aria-label="Example connectors">
          <TableHeader>
            <Column isRowHeader>Name</Column>
            <Column>Status</Column>
          </TableHeader>
          <TableBody>
            <Row id="meadow">
              <Cell>meadow</Cell>
              <Cell>Signed in</Cell>
            </Row>
            <Row id="fennel">
              <Cell>fennel</Cell>
              <Cell>Needs sign-in</Cell>
            </Row>
          </TableBody>
        </TableRoot>
        <Flex gap="2">
          <Button variant="secondary">Show all</Button>
          <ButtonLink variant="secondary" href="#">
            Open docs
          </ButtonLink>
        </Flex>
      </Flex>

      <Card>
        <CardBody>
          <Flex direction="column" gap="3">
            <Text as="p" weight="bold">
              In a card
            </Text>
            <Text as="p">The gazelle organization has two agents.</Text>
            <Flex gap="2" align="center">
              <Button variant="secondary">Edit</Button>
              <Button variant="tertiary">Cancel</Button>
              <ButtonIcon
                variant="secondary"
                aria-label="Copy"
                icon={<FileCopyOutlined fontSize="inherit" />}
              />
            </Flex>
          </Flex>
        </CardBody>
      </Card>

      <Flex gap="2" align="center">
        <Button variant="secondary" destructive>
          Delete
        </Button>
        <Button variant="secondary" isDisabled>
          Disabled
        </Button>
        <Button variant="primary">Save</Button>
      </Flex>

      <Flex gap="2" align="center">
        <ButtonIcon
          variant="secondary"
          aria-label="Copy"
          icon={<FileCopyOutlined fontSize="inherit" />}
        />
        <ButtonIcon
          variant="tertiary"
          aria-label="More actions"
          icon={<MoreHorizIcon fontSize="inherit" />}
        />
        <ButtonIcon
          variant="tertiary"
          aria-label="Close"
          icon={<CloseIcon fontSize="inherit" />}
        />
      </Flex>
    </Flex>
  );
}

function StateColumn({
  state,
  mode,
}: {
  state: 'before' | 'after';
  mode: 'light' | 'dark';
}) {
  const style: CSSProperties = {
    padding: 'var(--bui-space-4)',
    background: 'var(--bui-bg-app)',
    color: 'var(--bui-fg-primary)',
    border: '1px solid var(--bui-border-1)',
    borderRadius: 'var(--bui-radius-3)',
  };
  return (
    <section
      aria-label={`${state === 'before' ? 'Before' : 'After'}, ${mode}`}
      data-state={state}
      // Light is the body's own mode, which carries the shell's tokens;
      // marking the column light again would bring back bui's defaults.
      data-theme-mode={mode === 'dark' ? 'dark' : undefined}
      className={state === 'before' ? 'button-bg-before' : undefined}
      style={style}
    >
      <Flex direction="column" gap="4">
        <Flex direction="column" gap="1">
          <Text as="p" weight="bold">
            {state === 'before' ? 'Before' : 'After'}
          </Text>
          <Text as="p" variant="body-small" color="secondary">
            {state === 'before'
              ? 'bui’s fills: the page’s colour for secondary, none for tertiary.'
              : 'The shell’s fill on secondary and tertiary buttons and secondary icon buttons.'}
          </Text>
        </Flex>
        <Scene />
      </Flex>
    </section>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
        gap: 'var(--bui-space-4)',
      }}
    >
      {children}
    </div>
  );
}

function Comparison() {
  return (
    <Flex direction="column" gap="6">
      <style>{BEFORE_CSS}</style>
      {(['light', 'dark'] as const).map(mode => (
        <Flex key={mode} direction="column" gap="2">
          <Text as="h2" variant="title-small" weight="bold">
            {mode === 'light'
              ? 'Light (the shell)'
              : 'Dark (what a toast shows)'}
          </Text>
          <Grid>
            <StateColumn state="before" mode={mode} />
            <StateColumn state="after" mode={mode} />
          </Grid>
        </Flex>
      ))}
    </Flex>
  );
}

const meta = {
  title: 'Agent shell/Button backgrounds',
  component: Comparison,
  parameters: {
    agentShell: true,
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'The agent shell fills every secondary and tertiary button and button link, and every secondary icon button, so a button’s box shows and lines up with the content beside it. A tertiary icon button (a close, a more-actions menu) stays unfilled. Before and after, in the shell’s light theme and in the dark one a toast shows.',
      },
    },
  },
} satisfies Meta<typeof Comparison>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BeforeAndAfter: Story = {
  name: 'Before and after',
};
