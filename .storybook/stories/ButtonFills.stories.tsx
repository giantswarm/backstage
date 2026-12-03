import type { Meta, StoryObj } from '@storybook/react';
import type { CSSProperties } from 'react';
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
 * The fill agent-shell.css gives the shell's non-primary buttons, in
 * surroundings that show whether a button's box lines up with the content
 * beside it.
 */

const copyIcon = <FileCopyOutlined fontSize="inherit" />;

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
        <Flex gap="2" align="center">
          <Button variant="secondary">Edit</Button>
          <Button variant="tertiary">Cancel</Button>
          <ButtonIcon variant="secondary" aria-label="Copy" icon={copyIcon} />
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
          <Button variant="tertiary">Show all</Button>
          <ButtonLink variant="secondary" href="#">
            Open docs
          </ButtonLink>
        </Flex>
      </Flex>

      <Card>
        <CardBody>
          <Flex direction="column" gap="3">
            <Flex justify="between" align="center">
              <Text as="p" weight="bold">
                In a card
              </Text>
              {/* As bui's Dialog draws its close: a tertiary Button holding
                  an icon, which stays unfilled. */}
              <Button
                variant="tertiary"
                size="small"
                name="close"
                slot="close"
                aria-label="Close"
              >
                <CloseIcon fontSize="inherit" />
              </Button>
            </Flex>
            <Text as="p">The gazelle organization has two agents.</Text>
            <Flex gap="2" align="center">
              <Button variant="secondary">Edit</Button>
              <Button variant="tertiary">Cancel</Button>
              <ButtonIcon
                variant="secondary"
                aria-label="Copy"
                icon={copyIcon}
              />
            </Flex>
          </Flex>
        </CardBody>
      </Card>

      <Flex gap="2" align="center">
        <Button variant="secondary" destructive>
          Delete
        </Button>
        <Button variant="tertiary" destructive>
          Remove
        </Button>
        <Button variant="secondary" isDisabled>
          Disabled
        </Button>
        <Button variant="primary">Save</Button>
      </Flex>

      <Flex gap="2" align="center">
        <Text as="p" variant="body-small" color="secondary">
          Tertiary icon buttons stay unfilled:
        </Text>
        <ButtonIcon
          variant="tertiary"
          aria-label="More actions"
          icon={<MoreHorizIcon fontSize="inherit" />}
        />
        <ButtonIcon
          variant="tertiary"
          aria-label="Dismiss"
          icon={<CloseIcon fontSize="inherit" />}
        />
      </Flex>

      {/* A solid surface, like the user's message bubble: its button takes
          the surface's foreground and stays unfilled. */}
      <div
        className="agent-platform-solid-surface"
        style={{
          alignSelf: 'flex-end',
          padding: 'var(--bui-space-3)',
          borderRadius: 'var(--bui-radius-3)',
          background: 'var(--bui-bg-solid)',
          color: 'var(--bui-fg-solid)',
        }}
      >
        <Flex direction="column" align="center" gap="1">
          <Text as="p" style={{ color: 'inherit' }}>
            A long message, cut after ten lines.
          </Text>
          <Button variant="tertiary" size="small" style={{ color: 'inherit' }}>
            Show more
          </Button>
        </Flex>
      </div>
    </Flex>
  );
}

function Panel({ mode }: { mode: 'light' | 'dark' }) {
  const style: CSSProperties = {
    padding: 'var(--bui-space-4)',
    background: 'var(--bui-bg-app)',
    color: 'var(--bui-fg-primary)',
    border: '1px solid var(--bui-border-1)',
    borderRadius: 'var(--bui-radius-3)',
  };
  return (
    <section
      aria-label={mode === 'light' ? 'Light' : 'Dark'}
      // Light is the body's own mode, which carries the shell's tokens;
      // marking the panel light again would bring back bui's defaults.
      data-theme-mode={mode === 'dark' ? 'dark' : undefined}
      style={style}
    >
      <Flex direction="column" gap="4">
        <Text as="h2" variant="title-small" weight="bold">
          {mode === 'light' ? 'Light (the shell)' : 'Dark (what a toast shows)'}
        </Text>
        <Scene />
      </Flex>
    </section>
  );
}

function ButtonFills() {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
        gap: 'var(--bui-space-4)',
      }}
    >
      <Panel mode="light" />
      <Panel mode="dark" />
    </div>
  );
}

const meta = {
  title: 'Agent shell/Button fills',
  component: ButtonFills,
  parameters: {
    agentShell: true,
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'The agent shell fills every secondary and tertiary button and button link, and every secondary icon button, so a button’s box shows and lines up with the content beside it. Tertiary icon buttons, a dialog’s close and a button on a solid surface stay unfilled; a destructive button keeps its red. In the shell’s light theme and in the dark one a toast shows.',
      },
    },
  },
} satisfies Meta<typeof ButtonFills>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
