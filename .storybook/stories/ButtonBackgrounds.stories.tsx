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
 * Candidates for the fill of the agent shell's non-primary buttons. Each is
 * the primary button's hue (#002645, 207°) at a much higher lightness in the
 * light theme, and at a low lightness in the dark one (which the shell
 * reaches inside a toast), with a hover and a pressed step.
 */
type Candidate = {
  id: string;
  name: string;
  description: string;
  light?: { rest: string; hover: string; pressed: string };
  dark?: { rest: string; hover: string; pressed: string };
};

const CANDIDATES: Candidate[] = [
  {
    id: 'baseline',
    name: 'Today',
    description:
      'bui as the shell sets it: secondary fills with the page colour on the page, #f0f4f6 in a card; tertiary has no fill.',
  },
  {
    id: 'a',
    name: 'A · 96.5%',
    description: 'A whisper of blue grey, a little cooler than #f0f4f6.',
    light: { rest: '#f3f6fa', hover: '#e8eff5', pressed: '#dde8f0' },
    dark: { rest: '#384957', hover: '#405364', pressed: '#485e70' },
  },
  {
    id: 'b',
    name: 'B · 94%',
    description: 'Light blue grey; the edge shows on white without a border.',
    light: { rest: '#eaf0f6', hover: '#dfe9f1', pressed: '#d5e2ec' },
    dark: { rest: '#3e5160', hover: '#465b6d', pressed: '#4e6679' },
  },
  {
    id: 'c',
    name: 'C · 91.5%',
    description: 'Clearly a filled control, still quieter than the input edge.',
    light: { rest: '#e2eaf1', hover: '#d7e3ec', pressed: '#cddbe7' },
    dark: { rest: '#44596a', hover: '#4c6376', pressed: '#546d83' },
  },
  {
    id: 'd',
    name: 'D · 89%',
    description: 'The strongest: reads as a button from across the page.',
    light: { rest: '#dae4ec', hover: '#d0dce7', pressed: '#c6d5e2' },
    dark: { rest: '#4a6073', hover: '#526b80', pressed: '#5a758c' },
  },
];

/*
 * The rule the shell would carry in agent-shell.css, scoped here to one
 * candidate's column. Secondary (and, with the control, tertiary) buttons,
 * icon buttons and button links take the fill on the page and in a card; a
 * destructive one keeps bui's danger colours, a disabled one keeps its fill
 * without the hover, and a button on a grey surface keeps bui's step.
 */
function candidateCss(tertiary: boolean): string {
  const variants = tertiary
    ? "[data-variant='secondary'], [data-variant='tertiary']"
    : "[data-variant='secondary']";
  const target = `.button-bg-candidate :is(.bui-Button, .bui-ButtonIcon, .bui-ButtonLink):is(${variants}):not([data-destructive='true'], [data-on-bg='neutral-2'], [data-on-bg='neutral-3'])`;
  return `
@layer components {
  ${target} {
    --bg: var(--candidate-button-bg);
    --bg-hover: var(--candidate-button-bg-hover);
    --bg-active: var(--candidate-button-bg-pressed);
  }
  ${target}:is([data-disabled='true'], [data-ispending='true']) {
    --bg-hover: var(--bg);
    --bg-active: var(--bg);
  }
}`;
}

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

function CandidateColumn({
  candidate,
  mode,
}: {
  candidate: Candidate;
  mode: 'light' | 'dark';
}) {
  const colours = mode === 'light' ? candidate.light : candidate.dark;
  const style = {
    padding: 'var(--bui-space-4)',
    background: 'var(--bui-bg-app)',
    color: 'var(--bui-fg-primary)',
    border: '1px solid var(--bui-border-1)',
    borderRadius: 'var(--bui-radius-3)',
    ...(colours && {
      '--candidate-button-bg': colours.rest,
      '--candidate-button-bg-hover': colours.hover,
      '--candidate-button-bg-pressed': colours.pressed,
    }),
  } as CSSProperties;
  return (
    <section
      aria-label={`${candidate.name}, ${mode}`}
      data-candidate={candidate.id}
      // Light is the body's own mode, which carries the shell's tokens; marking
      // the column light again would bring back bui's defaults.
      data-theme-mode={mode === 'dark' ? 'dark' : undefined}
      className={colours ? 'button-bg-candidate' : undefined}
      style={style}
    >
      <Flex direction="column" gap="4">
        <Flex direction="column" gap="1">
          <Text as="p" weight="bold">
            {candidate.name}
          </Text>
          <Text as="p" variant="body-small" color="secondary">
            {colours
              ? `${colours.rest} · hover ${colours.hover} · pressed ${colours.pressed}`
              : candidate.description}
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

type Args = { tertiaryFilled: boolean };

function Comparison({ tertiaryFilled }: Args) {
  return (
    <Flex direction="column" gap="6">
      <style>{candidateCss(tertiaryFilled)}</style>
      <Flex direction="column" gap="2">
        <Text as="h2" variant="title-small" weight="bold">
          Light (the shell)
        </Text>
        <Grid>
          {CANDIDATES.map(candidate => (
            <CandidateColumn
              key={candidate.id}
              candidate={candidate}
              mode="light"
            />
          ))}
        </Grid>
      </Flex>
      <Flex direction="column" gap="2">
        <Text as="h2" variant="title-small" weight="bold">
          Dark (what a toast shows)
        </Text>
        <Grid>
          {CANDIDATES.map(candidate => (
            <CandidateColumn
              key={candidate.id}
              candidate={candidate}
              mode="dark"
            />
          ))}
        </Grid>
      </Flex>
    </Flex>
  );
}

const meta = {
  title: 'Agent shell/Button backgrounds',
  component: Comparison,
  args: { tertiaryFilled: true },
  argTypes: {
    tertiaryFilled: {
      name: 'Fill tertiary buttons too',
      control: 'boolean',
    },
  },
  parameters: {
    agentShell: true,
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Candidate fills for the non-primary buttons of the agent shell, side by side with today’s look, in the shell’s light theme and in the dark one a toast shows.',
      },
    },
  },
} satisfies Meta<typeof Comparison>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Candidates: Story = {};
