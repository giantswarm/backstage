// `@material-ui/core` exports that have a `@backstage/ui` (bui) equivalent. MUI
// v4 is legacy here: new and edited UI code imports from bui. The swap table
// and the closed list of cases where a legacy import is still correct live in
// `docs/ui.md` and the `ui` Claude Code skill.
//
// Note: `no-restricted-imports` keeps only one entry per module name, so this
// has to be a single `paths` entry with every name and one shared message —
// hence the swap table lives in the docs rather than in per-name messages.
const muiWithBuiEquivalent = [
  'Accordion',
  'AccordionDetails',
  'AccordionSummary',
  'Avatar',
  'Badge',
  'Box',
  'Button',
  'ButtonGroup',
  'Card',
  'CardActions',
  'CardContent',
  'CardHeader',
  'Checkbox',
  'Chip',
  'CircularProgress',
  'Container',
  'Dialog',
  'DialogActions',
  'DialogContent',
  'DialogContentText',
  'DialogTitle',
  'ExpansionPanel',
  'ExpansionPanelDetails',
  'ExpansionPanelSummary',
  'FormControl',
  'FormControlLabel',
  'FormGroup',
  'FormHelperText',
  'FormLabel',
  'Grid',
  'IconButton',
  'Input',
  'InputBase',
  'InputLabel',
  'LinearProgress',
  'Link',
  'List',
  'ListItem',
  'ListItemIcon',
  'ListItemSecondaryAction',
  'ListItemText',
  'Menu',
  'MenuItem',
  'Paper',
  'Popover',
  'Radio',
  'RadioGroup',
  'Select',
  'Slider',
  'Snackbar',
  'Switch',
  'Tab',
  'Table',
  'TableBody',
  'TableCell',
  'TableHead',
  'TableRow',
  'Tabs',
  'TextField',
  'Tooltip',
  'Typography',
];

const preferBuiMessage =
  'MUI v4 is legacy — use the bui (@backstage/ui) equivalent. Swap table, and ' +
  'the cases where a legacy import is still correct: docs/ui.md, ' +
  '"What to reach for instead of MUI".';

const trackedMutationMessage =
  'Use useTrackedMutation from @giantswarm/backstage-plugin-analytics-react: ' +
  'it reports the write as a portal action, or takes `event: null` with an ' +
  '`untrackedReason`. docs/telemetry.md, "For developers".';

const shellPathMessage =
  'Do not write an Agent Platform shell path by hand: link through a route ' +
  'ref, an external route ref the app binds, or a helper built on one ' +
  '(useCustomizePaths, useSkillPaths, useServerPageLinks…). ' +
  'See the urls skill (.claude/skills/urls/SKILL.md).';

// A string, or the first part of a template, that starts with one of the
// shell's URL roots (`/sessions`, `/usage`, `/profile`, `/customize`, and the
// old `/agent-platform`, written only in the redirect mapping), followed by a
// path, a query, a fragment or nothing. A later template part follows an
// expression, such as a route ref's base, so it is not a path written by
// hand. `\x2F` is a `/`: esquery ends a regular expression at the first `/`,
// even an escaped one.
const shellPathPattern =
  '/^\\x2F(agent-platform|customize|sessions|usage|profile)(\\x2F|\\?|#|$)/';

const fixtureImportMessage =
  'Fixture code stays out of production builds: load it with a dynamic ' +
  "import() behind process.env.NODE_ENV !== 'production', never with a " +
  'static import. docs/fixtures.md.';

const tooltipClassNameMessage =
  "bui's Tooltip drops a className: it applies to no element. Style an " +
  'element inside the tooltip, or pass `style`.';

module.exports = {
  root: true,
  plugins: ['giantswarm'],
  overrides: [
    {
      // An error, unlike the MUI rule below: a write in a plugin is a tracked
      // portal action or a deliberate opt-out, never forgotten.
      files: ['plugins/*/src/**/*.ts?(x)'],
      excludedFiles: ['plugins/analytics-react/**'],
      rules: {
        'giantswarm/no-restricted-imports': [
          'error',
          {
            paths: [
              {
                name: '@tanstack/react-query',
                importNames: ['useMutation'],
                message: trackedMutationMessage,
              },
            ],
          },
        ],
      },
    },
    {
      // Shell paths resolve through route refs, so the cut-over that moves
      // them changes route definitions only. A route definition itself, and
      // the shell's own list of its roots, carry a disable comment with the
      // reason. A bare `'/'` (the shell's home) can't be told apart from
      // other uses, so it is not checked.
      files: [
        'plugins/*/src/**/*.ts?(x)',
        'packages/app/src/modules/**/*.ts?(x)',
      ],
      excludedFiles: [
        // Backend routes (muster-backend's `/usage`), and the API clients
        // that call them, are API paths, not shell links.
        'plugins/*-backend/**',
        'plugins/*-backend-module-*/**',
        'plugins/*-node/**',
        'plugins/*/src/apis/**',
        '**/*.test.ts?(x)',
        '**/*.stories.tsx',
        '**/setupTests.ts',
        '**/__fixtures__/**',
        '**/fixtures/**',
        '**/testUtils/**',
        '**/__testUtils__/**',
        '**/testing/**',
        '**/*Fixtures.ts',
      ],
      rules: {
        'giantswarm/no-restricted-syntax': [
          'error',
          {
            selector: `Literal[value=${shellPathPattern}]`,
            message: shellPathMessage,
          },
          {
            selector: `TemplateLiteral > TemplateElement:first-child[value.raw=${shellPathPattern}]`,
            message: shellPathMessage,
          },
        ],
      },
    },
    {
      // A static import puts a fixture module in the production bundle
      // (docs/fixtures.md). The core rule checks import and export
      // declarations only, so the factories' dynamic `import()` passes. Tests,
      // stories and the fixture modules themselves may import fixtures.
      files: ['plugins/*/src/**/*.ts?(x)', 'packages/app/src/**/*.ts?(x)'],
      excludedFiles: [
        '**/*.test.ts?(x)',
        '**/*.stories.tsx',
        '**/setupTests.ts',
        '**/testUtils/**',
        '**/__testUtils__/**',
        '**/__fixtures__/**',
        '**/fixtures/**',
        '**/*FixtureApi.ts',
        '**/*Fixtures.ts',
      ],
      rules: {
        'giantswarm/no-fixture-imports': [
          'error',
          {
            patterns: [
              {
                group: [
                  '**/*FixtureApi',
                  '**/*Fixtures',
                  '**/fixtures',
                  '**/fixtures/**',
                  '**/__fixtures__/**',
                ],
                message: fixtureImportMessage,
              },
            ],
          },
        ],
      },
    },
    {
      // bui's `Tooltip` declares `className` but attaches it to no element
      // (`useDefinition`'s default target, `root`, is not one of its class
      // keys), so a class on it type-checks and does nothing. An error: the
      // tree has none, and a copy only spreads the dead class.
      files: ['**/*.tsx'],
      rules: {
        'giantswarm/no-restricted-bui-syntax': [
          'error',
          {
            selector:
              "JSXOpeningElement[name.name='Tooltip'] > JSXAttribute[name.name='className']",
            message: tooltipClassNameMessage,
          },
        ],
      },
    },
    {
      files: ['**/*.ts?(x)'],
      rules: {
        // A different rule id from the `no-restricted-imports` that
        // the @backstage/cli-module-eslint factory configures per package, so this adds
        // to it rather than replacing it. Warn, not error: the MUI imports
        // already in the tree are migration debt, and `yarn lint` only covers
        // the packages you changed.
        '@typescript-eslint/no-restricted-imports': [
          'warn',
          {
            paths: [
              {
                name: '@material-ui/core',
                importNames: muiWithBuiEquivalent,
                message: preferBuiMessage,
              },
            ],
          },
        ],
      },
    },
  ],
};
