import { render, screen, within } from '@testing-library/react';
import { errorApiRef } from '@backstage/core-plugin-api';
import { MockErrorApi, TestApiProvider } from '@backstage/test-utils';
import userEvent from '@testing-library/user-event';
import {
  EXAMPLE_REFS,
  EXAMPLE_SCHEMA,
  largeSchema,
  SELF_REFERENCING_SCHEMA,
  UNRESOLVED_SCHEMA,
} from './exampleSchemas';
import { SchemaViewer, type SchemaViewerProps } from './SchemaViewer';

const FILTER = 'Filter values by name or path';

function show(props: Partial<SchemaViewerProps> = {}) {
  return render(
    <SchemaViewer
      schema={EXAMPLE_SCHEMA}
      refs={EXAMPLE_REFS}
      filename="values.schema.json"
      {...props}
    />,
    {
      wrapper: ({ children }) => (
        <TestApiProvider apis={[[errorApiRef, new MockErrorApi()]]}>
          {children}
        </TestApiProvider>
      ),
    },
  );
}

const row = (name: string) => screen.getByRole('button', { name });
const filter = () => screen.getByRole('searchbox', { name: FILTER });

describe('SchemaViewer', () => {
  it('opens and closes a level from the keyboard', async () => {
    show();
    expect(screen.queryByText('registry')).not.toBeInTheDocument();
    expect(row('image')).toHaveAttribute('aria-expanded', 'false');
    row('image').focus();
    await userEvent.keyboard('{Enter}');
    expect(row('image')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('registry')).toBeInTheDocument();
    expect(
      screen.getByText('No other values allowed in image.'),
    ).toBeInTheDocument();
    await userEvent.keyboard(' ');
    expect(screen.queryByText('registry')).not.toBeInTheDocument();
    expect(row('image')).toHaveFocus();
  });

  it('finds a nested value, shows its parents, and restores what was open', async () => {
    show();
    await userEvent.click(row('service'));
    await userEvent.type(filter(), 'cpu');
    expect(await screen.findByText('2 values match.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 values match.');
    expect(row('resources')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByText('cpu', { selector: 'mark' })).toHaveLength(2);
    expect(screen.queryByText('memory')).not.toBeInTheDocument();
    expect(screen.queryByText('service')).not.toBeInTheDocument();

    await userEvent.click(row('limits'));
    expect(screen.getAllByText('cpu', { selector: 'mark' })).toHaveLength(1);

    await userEvent.clear(filter());
    expect(row('service')).toHaveAttribute('aria-expanded', 'true');
    expect(row('resources')).toHaveAttribute('aria-expanded', 'false');
  });

  it('offers the rest of a match that has matches below it', async () => {
    show({
      schema: {
        properties: { probe: { properties: { probePath: {}, port: {} } } },
      },
    });
    await userEvent.type(filter(), 'probe');
    await screen.findByText('2 values match.');
    expect(screen.queryByText('port')).not.toBeInTheDocument();
    await userEvent.click(row('Show 1 more in probe'));
    expect(screen.getByText('port')).toBeInTheDocument();
  });

  it('keeps the matches when the rest is shown, however far down they are', async () => {
    const values = Object.fromEntries(
      Array.from({ length: 150 }, (_, i) => [`other${i}`, {}]),
    );
    show({
      schema: {
        properties: { probe: { properties: { ...values, probePath: {} } } },
      },
    });
    await userEvent.type(filter(), 'probe');
    await userEvent.click(await screen.findByText('Show 150 more in probe'));
    expect(screen.getByText('other0')).toBeInTheDocument();
    expect(screen.queryByText('other120')).not.toBeInTheDocument();
    expect(screen.getAllByText('probe', { selector: 'mark' })).toHaveLength(2);
  });

  it('marks an item found by its path', async () => {
    show();
    await userEvent.type(filter(), 'tenants[[]');
    expect(await screen.findByText('1 value matches.')).toBeInTheDocument();
    expect(
      screen.getByText('Each item', { selector: 'mark' }),
    ).toBeInTheDocument();
  });

  it('says when nothing matches', async () => {
    show();
    await userEvent.type(filter(), 'nothing-like-it');
    expect(await screen.findByText('0 values match.')).toBeInTheDocument();
    await userEvent.click(row('Clear filter'));
    expect(row('image')).toBeInTheDocument();
  });

  it('keeps what is open while the JSON is shown', async () => {
    show();
    await userEvent.click(row('image'));
    await userEvent.click(screen.getByRole('radio', { name: 'JSON' }));
    expect(screen.getByText('values.schema.json')).toBeInTheDocument();
    // Once more in the tree, which is hidden.
    expect(screen.getAllByText('schemas/resources.json')).toHaveLength(2);
    expect(
      screen.queryByRole('searchbox', { name: FILTER }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Tree' }));
    expect(row('image')).toHaveAttribute('aria-expanded', 'true');
  });

  it('ends a self-reference and names a missing reference as text', async () => {
    const { rerender } = show({ schema: SELF_REFERENCING_SCHEMA });
    expect(screen.getByText(/Same as/)).toHaveTextContent(
      'Same as the whole schema',
    );
    expect(
      screen.queryByRole('button', { name: 'extra' }),
    ).not.toBeInTheDocument();
    rerender(<SchemaViewer schema={UNRESOLVED_SCHEMA} />);
    expect(
      screen.getByText('https://schemas.example.org/resources.json'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('never renders text of the schema as HTML', () => {
    const html = '<img src=x onerror="alert(1)">';
    const { container } = show({
      schema: {
        properties: {
          [html]: {
            description: `${html} [link](javascript:alert(1))`,
            default: html,
            enum: [html, 'b'],
            pattern: html,
            type: html,
          },
          ref: { $ref: html },
        },
        patternProperties: { [html]: {} },
      },
    });
    expect(container.querySelector('img, a, script')).toBeNull();
    expect(screen.getAllByText(html, { selector: 'code' })).toHaveLength(4);
  });

  it('cuts long descriptions and long lists of allowed values', async () => {
    show({
      schema: {
        properties: {
          a: {
            description: `${'word '.repeat(100)}end`,
            enum: Array.from({ length: 24 }, (_, i) => i),
          },
        },
      },
    });
    expect(screen.queryByText(/end$/)).not.toBeInTheDocument();
    await userEvent.click(row('Show more: a'));
    expect(screen.getByText(/end$/)).toBeInTheDocument();
    expect(screen.queryByText('23')).not.toBeInTheDocument();
    await userEvent.click(row('and 14 more: a'));
    expect(screen.getByText('23')).toBeInTheDocument();
  });

  it('cuts a long default, and keeps one with nested aliases short', async () => {
    let shared: unknown = 'x';
    for (let i = 0; i < 60; i++) {
      shared = [shared, shared];
    }
    show({
      schema: { properties: { a: {}, b: {} } },
      defaultValues: { a: `${'word '.repeat(50)}end`, b: shared },
    });
    expect(screen.queryByText(/end"$/)).not.toBeInTheDocument();
    await userEvent.click(row('Show more: a, default'));
    expect(screen.getByText(/end"$/)).toBeInTheDocument();
    await userEvent.click(row('Show more: b, default'));
    expect(screen.getByText(/^\[\[/).textContent).toHaveLength(2_001);
  });

  it('shows a wide level in parts', async () => {
    show({ schema: largeSchema(180, 1) });
    const rows = () =>
      within(screen.getByRole('list', { name: 'Values' })).getAllByRole(
        'listitem',
      );
    expect(rows()).toHaveLength(100);
    await userEvent.click(row('Show 80 more rows'));
    expect(rows()).toHaveLength(180);
  });

  it.each([true, 'text', null, [1]])(
    'shows a schema that is no object as JSON: %j',
    schema => {
      show({ schema, refs: undefined });
      expect(screen.getByText(/cannot be shown as a tree/)).toBeInTheDocument();
      expect(screen.getByText('values.schema.json')).toBeInTheDocument();
    },
  );

  it('shows the JSON where reading the tree fails, until another schema comes', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const broken = {
      type: 'object',
      get properties(): object {
        throw new Error('broken');
      },
      toJSON: () => ({ type: 'object' }),
    };
    const { rerender } = show({ schema: broken });
    expect(screen.getByText(/cannot be shown as a tree/)).toBeInTheDocument();
    rerender(<SchemaViewer schema={EXAMPLE_SCHEMA} refs={EXAMPLE_REFS} />);
    expect(row('image')).toBeInTheDocument();
    error.mockRestore();
  });

  it('says at the top what holds for the whole schema', () => {
    const missing = 'https://example.org/a.json';
    const { rerender } = show({ schema: { $ref: missing }, refs: undefined });
    expect(screen.getByText(missing)).toBeInTheDocument();
    expect(
      screen.queryByText('The schema names no values.'),
    ).not.toBeInTheDocument();
    rerender(
      <SchemaViewer
        schema={{
          allOf: [{ $ref: missing }],
          properties: { a: {} },
          required: ['a', 'gone'],
          minProperties: 2,
          unevaluatedItems: false,
        }}
        defaultValues={{ other: 1 }}
      />,
    );
    expect(screen.getByText(missing)).toBeInTheDocument();
    expect(screen.getByText('gone')).toBeInTheDocument();
    expect(screen.getByText(/at least 2 values/)).toBeInTheDocument();
    expect(screen.getByText('{"other": 1}')).toBeInTheDocument();
    expect(screen.getByText('More rules apply: see JSON.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Values' })).toBeInTheDocument();
  });

  it('says when the schema names no values', () => {
    show({ schema: { type: 'object' } });
    expect(screen.getByText('The schema names no values.')).toBeInTheDocument();
  });
});
