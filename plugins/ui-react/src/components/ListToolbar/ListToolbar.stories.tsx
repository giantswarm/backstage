import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { ListToolbar } from './ListToolbar';
import { componentDocs } from '../../storybook/docs';

const columns = [
  { id: 'name', label: 'Name', isFixed: true },
  { id: 'kind', label: 'Kind' },
  { id: 'type', label: 'Type' },
  { id: 'owner', label: 'Owner' },
  { id: 'tags', label: 'Tags' },
];

const dimensions = [
  {
    id: 'kind',
    label: 'Kind',
    options: [
      { id: 'component', label: 'Component', count: 117 },
      { id: 'api', label: 'API', count: 33 },
    ],
    selected: ['component'],
  },
  {
    id: 'owner',
    label: 'Owner',
    options: [
      { id: 'group:default/team-alder', label: 'team-alder', count: 24 },
      { id: 'group:default/team-birch', label: 'team-birch', count: 24 },
    ],
    selected: [],
  },
];

const meta = {
  title: 'Components/ListToolbar',
  component: ListToolbar,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: componentDocs({
          summary:
            'What sits above a data-heavy list: the search on a row of its own, then the filter bar’s dropdowns with the column picker at its end. Draws nothing it has nothing for.',
          whenToUse:
            'For a full-width list of the shell (`ShellPage width="full"`), such as the Software section’s Apps and Catalog lists, instead of laying out `SearchField`, `CatalogFilterBar` and `ColumnPicker` by hand.',
          migration: 'bui',
        }),
      },
    },
  },
  render: function Render() {
    const [search, setSearch] = useState('');
    const [selection, setSelection] = useState<Record<string, string[]>>({
      kind: ['component'],
    });
    const [visible, setVisible] = useState(['kind', 'type', 'owner']);
    return (
      <ListToolbar
        search={{
          label: 'Search the catalog',
          value: search,
          onChange: setSearch,
        }}
        filters={{
          dimensions: dimensions.map(d => ({
            ...d,
            selected: selection[d.id] ?? [],
          })),
          onSelect: (id, values) =>
            setSelection(current => ({ ...current, [id]: values })),
          onClear: () => setSelection({}),
        }}
        columns={{ options: columns, visible, onChange: setVisible }}
      />
    );
  },
} satisfies Meta<typeof ListToolbar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
