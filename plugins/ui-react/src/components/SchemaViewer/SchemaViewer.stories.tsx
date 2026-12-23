import type { Meta, StoryObj } from '@storybook/react';
import { componentDocs } from '../../storybook/docs';
import {
  EXAMPLE_DEFAULTS,
  EXAMPLE_REFS,
  EXAMPLE_SCHEMA,
  largeSchema,
  SELF_REFERENCING_SCHEMA,
  UNRESOLVED_SCHEMA,
} from './exampleSchemas';
import { SchemaViewer } from './SchemaViewer';

const LARGE_SCHEMA = largeSchema();
const WIDE_LEVEL = largeSchema(180, 2);

const meta = {
  title: 'Components/SchemaViewer',
  component: SchemaViewer,
  tags: ['autodocs'],
  args: {
    schema: EXAMPLE_SCHEMA,
    refs: EXAMPLE_REFS,
    filename: 'values.schema.json',
    path: '1.2.0',
  },
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'What values a JSON Schema takes, as a tree that opens a level at a time, with a filter and the raw JSON behind a switch.',
          whenToUse:
            'To let a person find out what a schema accepts, such as a chart’s `values.schema.json`. It fetches nothing: the page reads the schema and shows its own loading, failed and missing states around it. Give it a `key` of what the schema belongs to, so that another one starts afresh.',
          migration: 'bui',
        }),
      },
    },
  },
} satisfies Meta<typeof SchemaViewer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The values that really apply, before the schema's own defaults. */
export const WithDefaultValues: Story = {
  args: { defaultValues: EXAMPLE_DEFAULTS },
};

export const SelfReferencing: Story = {
  args: { schema: SELF_REFERENCING_SCHEMA, refs: undefined },
};

/** References to something the schema's files do not contain. */
export const UnresolvedReferences: Story = {
  args: { schema: UNRESOLVED_SCHEMA, refs: undefined },
};

/** About 2,000 rows. */
export const Large: Story = {
  args: { schema: LARGE_SCHEMA, refs: undefined },
};

/** More rows on one level than are shown at once. */
export const WideLevel: Story = {
  args: { schema: WIDE_LEVEL, refs: undefined },
};

export const NoValues: Story = {
  args: { schema: { type: 'object' }, refs: undefined },
};

/** Not a schema a tree can show: the JSON alone. */
export const Unreadable: Story = {
  args: { schema: true, refs: undefined },
};

export const Narrow: Story = {
  decorators: [
    StoryComponent => (
      <div style={{ maxWidth: 343 }}>
        <StoryComponent />
      </div>
    ),
  ],
};
