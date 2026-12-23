// Tests of the layout rules, on measurements shaped like collect.mjs's.
// Run with: node --test .agents/skills/layout-check/rules.test.mjs

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  alignmentRule,
  crashMessageOf,
  crashOf,
  squeezedColumns,
  tableScrollRule,
  isWarning,
  notFoundOf,
  routeTemplateOf,
  warningCounts,
  centeringRule,
  checkLayout,
  clippedRule,
  formatFinding,
  overflowRule,
  overlapRule,
  overlapsOnPurpose,
  rowsOf,
  shiftRule,
  isShortValue,
  tableFitRule,
  truncationRule,
  touchingRule,
  TOUCH_GAP_MIN,
} from './rules.mjs';

const layout = (overrides = {}) => ({
  viewport: { w: 375, h: 812 },
  scrollWidth: 375,
  items: [],
  centering: [],
  flexRows: [],
  truncated: [],
  cells: [],
  sticking: [],
  ...overrides,
});

let nextId = 1;
const item = (kind, rect, extra = {}) => ({
  id: nextId++,
  kind,
  role: kind === 'control' ? 'button' : kind,
  name: extra.name ?? kind,
  path: 'div > x',
  layer: 0,
  placed: 0,
  ancestors: [],
  rects: [rect],
  box: rect,
  pos: rect,
  key: extra.key ?? `k${nextId}`,
  inList: false,
  ...extra,
});

const box = (x, y, w, h) => ({ x, y, w, h });

test('overflow: a page wider than its viewport', () => {
  const findings = overflowRule(layout({ scrollWidth: 420 }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /420px wide in a 375px viewport/);
});

test('overflow: content cut off where the page does not scroll sideways', () => {
  const findings = overflowRule(layout({ scrollWidth: 963, viewport: { w: 768, h: 900 }, clipsX: true }));
  assert.match(findings[0].message, /the 195px on the right are cut off/);
});

test('overflow: a control sticking out where nothing scrolls', () => {
  const findings = overflowRule(
    layout({ sticking: [{ role: 'tab', name: 'Toolchains', path: 'a', box: box(360, 0, 80, 36) }] }),
  );
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0].elements[0].name, 'Toolchains');
});

test('overflow: none within the viewport', () => {
  assert.deepEqual(overflowRule(layout({ scrollWidth: 376 })), []);
});

test('overlap: a button running over the button beside it', () => {
  // giantswarm/backstage#3498: the toolchains button over its neighbours.
  const toolchains = item('control', box(33, 154, 280, 32), { name: 'Toolchains' });
  const start = item('control', box(300, 154, 60, 32), { name: 'Start' });
  const findings = overlapRule(layout({ items: [toolchains, start] }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'overlap');
  assert.deepEqual(
    findings[0].elements.map(e => e.name),
    ['Toolchains', 'Start'],
  );
});

test('overlap: text running into an icon', () => {
  const icon = item('icon', box(26, 158, 24, 24));
  const text = item('text', box(41, 162, 264, 16));
  assert.equal(overlapRule(layout({ items: [icon, text] })).length, 1);
});

test('overlap: not between an element and what it contains', () => {
  const button = item('control', box(0, 0, 100, 32));
  const label = item('text', box(10, 8, 60, 16), { ancestors: [button.id] });
  // Not inside by the DOM, but inside by its box: an icon in a field.
  const icon = item('icon', box(80, 8, 16, 16));
  assert.deepEqual(overlapRule(layout({ items: [button, label, icon] })), []);
});

test('overlap: not across layers, nor with something placed over its neighbours', () => {
  const page = item('control', box(0, 0, 100, 32));
  const dialog = item('control', box(50, 10, 100, 32), { layer: 7 });
  const badge = item('text', box(90, -4, 16, 14), { placed: 9 });
  assert.deepEqual(overlapRule(layout({ items: [page, dialog, badge] })), []);
});

test('overlap: a touch target reaching a pixel or two over its neighbour', () => {
  const back = item('control', box(6, 6, 44, 44));
  const crumb = item('control', box(48, 20, 57, 17));
  assert.deepEqual(overlapRule(layout({ items: [back, crumb] })), []);
});

test('overlap: lines of text touching by their leading', () => {
  const heading = item('text', box(0, 0, 200, 24));
  const subtitle = item('text', box(0, 22, 200, 16));
  assert.deepEqual(overlapRule(layout({ items: [heading, subtitle] })), []);
});

test('rowsOf groups boxes that overlap vertically', () => {
  const rows = rowsOf([box(0, 0, 50, 32), box(60, 2, 50, 30), box(0, 40, 50, 32)]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].members.length, 2);
});

const control = (name, b) => ({ role: 'button', name, path: 'button', box: b });

test('alignment: a control between two rows of the filters beside it', () => {
  // giantswarm/backstage#3513: the filters wrap onto two rows and the
  // centred Sort picker sits halfway between them.
  const filters = {
    role: 'group',
    name: 'Filters',
    path: 'div',
    box: box(0, 0, 300, 72),
    controls: [
      control('Owner', box(0, 0, 140, 32)),
      control('Model', box(150, 0, 140, 32)),
      control('Status', box(0, 40, 140, 32)),
    ],
  };
  const sort = {
    role: 'div',
    name: 'Sort',
    path: 'div',
    box: box(320, 20, 147, 32),
    controls: [control('Sort agents', box(320, 20, 147, 32))],
  };
  const findings = alignmentRule(layout({ flexRows: [{ children: [filters, sort] }] }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /between two rows/);
  assert.equal(findings[0].elements[0].name, 'Sort agents');
});

test('alignment: top-aligned beside the first row is fine', () => {
  const filters = {
    role: 'group',
    name: 'Filters',
    path: 'div',
    box: box(0, 0, 300, 72),
    controls: [control('Owner', box(0, 0, 140, 32)), control('Status', box(0, 40, 140, 32))],
  };
  const sort = {
    role: 'div',
    name: 'Sort',
    path: 'div',
    box: box(320, 0, 147, 32),
    controls: [control('Sort agents', box(320, 0, 147, 32))],
  };
  assert.deepEqual(alignmentRule(layout({ flexRows: [{ children: [filters, sort] }] })), []);
});

test('alignment: a control aligned with none of its neighbour', () => {
  const a = { role: 'div', name: 'a', path: 'div', box: box(0, 0, 100, 32), controls: [control('A', box(0, 0, 100, 32))] };
  const b = { role: 'div', name: 'b', path: 'div', box: box(110, 5, 100, 36), controls: [control('B', box(110, 5, 100, 36))] };
  const findings = alignmentRule(layout({ flexRows: [{ children: [a, b] }] }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /off the row beside it/);
});

test('alignment: reported whatever the order of the two groups', () => {
  // One group's two like-sized buttons form one row (0..38); the other's
  // button lines up with that row's top, but the second button does not
  // line up with it.
  const a = {
    role: 'div',
    name: 'a',
    path: 'div',
    box: box(0, 0, 210, 38),
    controls: [control('a', box(0, 0, 100, 32)), control('b', box(110, 6, 100, 32))],
  };
  const b = { role: 'div', name: 'b', path: 'div', box: box(220, 0, 100, 32), controls: [control('c', box(220, 0, 100, 32))] };
  const forward = alignmentRule(layout({ flexRows: [{ children: [a, b] }] }));
  const backward = alignmentRule(layout({ flexRows: [{ children: [b, a] }] }));
  assert.equal(forward.length, backward.length);
  assert.ok(forward.length >= 1);
});

test('alignment: two single controls off each other are reported once', () => {
  const a = { role: 'div', name: 'a', path: 'div', box: box(0, 0, 100, 32), controls: [control('A', box(0, 0, 100, 32))] };
  const b = { role: 'div', name: 'b', path: 'div', box: box(110, 5, 100, 36), controls: [control('B', box(110, 5, 100, 36))] };
  assert.equal(alignmentRule(layout({ flexRows: [{ children: [a, b] }] })).length, 1);
});

test('alignment: a group spans down to the lowest bottom of its rows', () => {
  // Rows of 12..60 and 59..59.5 (they overlap by less than the tolerance,
  // so they are two): by the last row's bottom the group spans 0..59.5, by
  // the lowest bottom 0..60. A 72px group is a row of controls (60 + 12).
  const filters = {
    role: 'group',
    name: 'Filters',
    path: 'div',
    box: box(0, 0, 300, 72),
    controls: [
      control('Top', box(0, 0, 140, 10)),
      control('Tall', box(0, 12, 140, 48)),
      control('Thin', box(150, 59, 20, 0.5)),
    ],
  };
  const sort = { role: 'div', name: 'Sort', path: 'div', box: box(320, 17, 100, 48), controls: [control('Sort', box(320, 17, 100, 48))] };
  const findings = alignmentRule(layout({ flexRows: [{ children: [filters, sort] }] }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /5px off the row beside it/);
});

test('alignment: centred, top- or bottom-aligned controls of different heights are fine', () => {
  const a = { role: 'div', name: 'a', path: 'div', box: box(0, 0, 100, 32), controls: [control('A', box(0, 0, 100, 32))] };
  for (const y of [4, 0, 8]) {
    const b = { role: 'div', name: 'b', path: 'div', box: box(110, y, 100, 24), controls: [control('B', box(110, y, 100, 24))] };
    assert.deepEqual(alignmentRule(layout({ flexRows: [{ children: [a, b] }] })), [], `y=${y}`);
  }
});

test('alignment: a button beside a block of text and small links is not a row', () => {
  const header = {
    role: 'div',
    name: 'header',
    path: 'div',
    box: box(0, 8, 360, 48),
    controls: [control('title', box(0, 8, 120, 20)), control('owner', box(0, 35, 80, 17))],
  };
  const pin = { role: 'button', name: 'Pin', path: 'button', box: box(370, 16, 32, 32), controls: [control('Pin', box(370, 16, 32, 32))] };
  assert.deepEqual(alignmentRule(layout({ flexRows: [{ children: [header, pin] }] })), []);
});

test('alignment: a card whose button follows its text is not a row of controls', () => {
  const card = (x, y) => ({
    role: 'div',
    name: 'card',
    path: 'div',
    box: box(x, 0, 200, 160),
    controls: [control('Open', box(x + 10, y, 80, 32))],
  });
  assert.deepEqual(alignmentRule(layout({ flexRows: [{ children: [card(0, 100), card(210, 110)] }] })), []);
});

const truncated = (text, shown, needed, extra = {}) => ({
  role: 'span',
  name: text,
  path: 'span',
  box: box(0, 0, shown, 16),
  text,
  shown,
  needed,
  axis: 'x',
  ellipsis: true,
  fullText: false,
  fontSize: 14,
  ...extra,
});

test('truncation: text squeezed to a letter or two', () => {
  // giantswarm/giantswarm#39204: the agent's name shows 16 of 84px.
  const findings = truncationRule(layout({ truncated: [truncated('Review Agent', 16, 84)] }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /squeezed to 16 of the 84px/);
});

test('truncation: a text ending in an ellipsis, its full value on hover, is a design', () => {
  assert.deepEqual(
    truncationRule(
      layout({
        truncated: [
          truncated('OpenAI · gpt-4.1-mini · a long description', 167, 676, { fullText: true }),
        ],
      }),
    ),
    [],
  );
});

test('truncation: a text ending in an ellipsis with no title or tooltip is a warning', () => {
  const findings = truncationRule(
    layout({ truncated: [truncated('OpenAI · gpt-4.1-mini · a long description', 167, 676)] }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /no title or tooltip/);
  assert.equal(findings[0].severity, 'warning');
});

test('truncation: squeezed to a letter or two, even with a tooltip', () => {
  const findings = truncationRule(
    layout({ truncated: [truncated('Review Agent', 16, 84, { fullText: true })] }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /squeezed/);
  assert.equal(findings[0].severity, undefined);
});

test('truncation: a second line cut off by a box of fixed height', () => {
  const findings = truncationRule(
    layout({
      truncated: [truncated('Two lines of text', 20, 40, { axis: 'y', ellipsis: false })],
    }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /without an ellipsis \(20 of 40px high shown\)/);
});

test('truncation: lines clamped with an ellipsis and a title', () => {
  assert.deepEqual(
    truncationRule(
      layout({
        truncated: [truncated('Three lines', 40, 60, { axis: 'y', ellipsis: true, fullText: true })],
      }),
    ),
    [],
  );
});

test('truncation: text cut off without an ellipsis', () => {
  const findings = truncationRule(
    layout({ truncated: [truncated('Recently added', 90, 120, { ellipsis: false })] }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /without an ellipsis/);
});

test('truncation: a control cut off by an ancestor that hides its overflow', () => {
  const tab = item('control', box(0, 0, 64, 44), {
    box: box(-17, 0, 81, 44),
    clippedBy: { role: 'div', name: 'tabs', path: 'div.strip' },
  });
  const findings = clippedRule(layout({ items: [tab] }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /cut off by div\.strip/);
});

const centred = (content, extra = {}) => ({
  role: 'button',
  name: 'Sign in',
  path: 'button',
  box: box(0, 0, 96, 32),
  content,
  flow: { x: content.x, w: content.w },
  padding: { top: 0, right: 12, bottom: 0, left: 12 },
  centeredX: true,
  ...extra,
});

test('centering: text sitting high in its button', () => {
  // giantswarm/backstage#3518: the buttons were level with their labels,
  // their text sat too high inside them.
  const findings = centeringRule(layout({ centering: [centred(box(24, 4, 48, 16))] }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /4px above its centre/);
});

test('centering: content off-centre across in a control that centres it', () => {
  const findings = centeringRule(layout({ centering: [centred(box(16, 8, 48, 16))] }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /left of its centre/);
});

test('centering: centred content, and start-aligned content in a start-aligned control', () => {
  assert.deepEqual(centeringRule(layout({ centering: [centred(box(24, 8, 48, 16))] })), []);
  assert.deepEqual(
    centeringRule(layout({ centering: [centred(box(12, 8, 48, 16), { centeredX: false })] })),
    [],
  );
});

test('centering: asymmetric padding moves the centre with it', () => {
  // An icon-start button: 8px on the left, 16 on the right.
  const c = centred(box(8, 8, 64, 16), { padding: { top: 0, right: 16, bottom: 0, left: 8 }, box: box(0, 0, 96, 32) });
  // Inner box 8..80, its centre 44; the content's centre 40.
  assert.equal(centeringRule(layout({ centering: [c] })).length, 1);
  const ok = centred(box(12, 8, 64, 16), { padding: { top: 0, right: 16, bottom: 0, left: 8 }, box: box(0, 0, 96, 32) });
  assert.deepEqual(centeringRule(layout({ centering: [ok] })), []);
});

test('shift: a control that changes size and moves between states', () => {
  // giantswarm/backstage#3513: a longer Sort value widened the trigger.
  const before = layout({ items: [item('control', box(1109, 219, 123, 32), { key: 'sort', name: 'Sort agents' })] });
  const after = layout({ items: [item('control', box(1085, 219, 147, 32), { key: 'sort', name: 'Sort agents' })] });
  const findings = shiftRule(before, after);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /moves by -24,0px and changes size from 123×32 to 147×32px/);
});

test('shift: moving down as the content above grows, rows of lists and overlays are fine', () => {
  const before = layout({
    items: [
      item('control', box(16, 400, 150, 32), { key: 'more' }),
      item('control', box(16, 500, 300, 40), { key: 'row', inList: true }),
      item('control', box(16, 100, 80, 32), { key: 'menu', layer: 3 }),
    ],
  });
  const after = layout({
    items: [
      item('control', box(16, 490, 150, 32), { key: 'more' }),
      item('control', box(40, 300, 280, 40), { key: 'row', inList: true }),
      item('control', box(60, 100, 120, 32), { key: 'menu', layer: 3 }),
    ],
  });
  assert.deepEqual(shiftRule(before, after), []);
});

test('checkLayout runs the chosen rules only', () => {
  const l = layout({ scrollWidth: 500, truncated: [truncated('x', 10, 80)] });
  assert.equal(checkLayout(l).length, 2);
  assert.deepEqual(
    checkLayout(l, ['overflow']).map(f => f.rule),
    ['overflow'],
  );
});

test('formatFinding names the page, width, scenario, state, elements and boxes', () => {
  const text = formatFinding({
    page: '/customize/agents',
    width: 768,
    scenario: 'base',
    state: 'Sort: Last used',
    rule: 'alignment',
    message: 'sits between two rows',
    elements: [
      { role: 'button', name: 'Sort agents', path: 'div > button', box: box(378, 20, 147, 32) },
      { role: 'group', name: 'Filters', path: 'div', box: box(77, 0, 293, 72) },
    ],
  });
  assert.match(text, /^alignment: \/customize\/agents @ 768px, scenario base, state "Sort: Last used"/);
  assert.match(text, /button "Sort agents" sits between two rows/);
  assert.match(text, /x=378 y=20 147×32/);
  assert.match(text, /group "Filters" \(div\) at x=77 y=0 293×72/);
});

test('warnings are told apart and counted by scenario', () => {
  const warning = { rule: 'truncation', severity: 'warning', scenario: 'many' };
  const finding = { rule: 'overlap', scenario: 'base' };
  assert.equal(isWarning(warning), true);
  assert.equal(isWarning(finding), false);
  assert.deepEqual(
    warningCounts([warning, { ...warning, scenario: 'base' }, warning]),
    [
      ['many', 2],
      ['base', 1],
    ],
  );
});

test('formatFinding marks a warning', () => {
  const text = formatFinding({
    page: '/customize/connectors',
    width: 1280,
    scenario: 'base',
    state: 'initial',
    rule: 'truncation',
    severity: 'warning',
    message: 'ends in an ellipsis with no title or tooltip holding the rest',
    elements: [{ role: 'span', name: 'Keeps the rowan catalogue', path: 'td > span', box: { x: 332, y: 388, w: 228, h: 17 } }],
  });
  assert.match(text, /^truncation \(warning\): \/customize\/connectors @ 1280px/);
});

test('routeTemplateOf refuses route templates and passes concrete paths', () => {
  assert.match(
    routeTemplateOf('/sessions/:installation/:sessionId'),
    /route template \(:installation\)/,
  );
  assert.match(routeTemplateOf('/*'), /route template \(\*\)/);
  assert.equal(routeTemplateOf('/customize/agents'), null);
  assert.equal(routeTemplateOf('/sessions/meadow/abc-123?tab=files'), null);
});

test('notFoundOf names the portal 404 page and a page\'s own not-found heading', () => {
  assert.equal(
    notFoundOf({
      errorPage: 'ERROR 404: PAGE NOT FOUND Looks like someone dropped the mic!',
      headings: ['Looks like someone dropped the mic!'],
    }),
    'the portal\'s "page not found" page',
  );
  assert.equal(
    notFoundOf({ errorPage: null, headings: ['Session', 'Session not found'] }),
    'the heading "Session not found"',
  );
  assert.equal(
    notFoundOf({ errorPage: null, headings: ['Customize', 'Last used by you'] }),
    null,
  );
  // Text about something else that was not found is no not-found page.
  assert.equal(
    notFoundOf({
      errorPage: null,
      headings: ['Why the connector you searched for was not found in this list'],
    }),
    null,
  );
});

const cell = (text, extra = {}) => ({
  role: 'gridcell',
  name: text,
  path: 'td.bui-TableCell > div > p',
  box: box(0, 0, 120, 40),
  table: 1,
  row: extra.row ?? 10,
  col: 2,
  column: 'Capacity',
  header: false,
  kind: 'leaf',
  text,
  status: false,
  lines: 1,
  cut: false,
  axis: 'x',
  needed: 100,
  shown: 100,
  fontSize: 14,
  ellipsis: false,
  fullText: false,
  ...extra,
});
const header = (text, extra = {}) =>
  cell(text, { role: 'columnheader', header: true, column: undefined, row: 1, ...extra });

test('isShortValue: dates, times, durations, ages, numbers, sizes, versions and their combinations', () => {
  for (const v of [
    '144 vCPUs · 1152 GiB',
    'Nov 12, 2026, 14:03',
    'Nov 12, 2026, 2:03 PM',
    '12 Nov',
    'Monday 14:03',
    '2026-11-12',
    '2026-11-12T14:03:05Z',
    '3 hours ago',
    'about 2 months ago',
    '1h 23m',
    '12',
    '42%',
    '$1,234.56',
    '$19.04/month',
    '21.6 GiB free',
    '16 GiB · 4 GPU',
    '3 runs · 4 minutes ago',
    '1.29.4',
    'v1.2.3-gs.1',
    '0.4.1, 0.3.0',
  ]) {
    assert.equal(isShortValue(v), true, v);
  }
});

test('isShortValue: names, labels, descriptions, IDs, URLs and paths are free text', () => {
  for (const v of [
    // Labels are short by where they sit (a badge), not by their words.
    'Not Ready',
    'In Progress',
    'Running',
    // A single-word name.
    'gazelle',
    'Bramble Clover',
    'Sage Basil 2',
    // A UUID starting with a digit, a name starting with one.
    '3f2a9c1e-58cc-4372-a567-0e02b2c3d479',
    '1password-connect',
    'https://api.example.io',
    '/var/lib/data',
    'gpu-pool-a',
    'Used by 3 agents',
    'downloading · 42 % · 6.7 GiB / 16.0 GiB',
    'Waits for the nightly build and reports what failed',
    '',
  ]) {
    assert.equal(isShortValue(v), false, v);
  }
});

test('table-fit: a short value cut off with an ellipsis, even with its value on hover', () => {
  // giantswarm/backstage#3564: the capacity of a cluster, every column on.
  const findings = tableFitRule(
    layout({
      cells: [cell('144 vCPUs · 1152 GiB', { cut: true, ellipsis: true, fullText: true, needed: 132, shown: 96 })],
    }),
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'table-fit');
  assert.equal(findings[0].severity, undefined);
  assert.match(findings[0].message, /short value "144 vCPUs · 1152 GiB" in column "Capacity" is cut off with an ellipsis \(96 of 132px shown\)/);
});

test('table-fit: column headers cut off, with an ellipsis or without', () => {
  // giantswarm/backstage#3564: "Provider" and "Service priority".
  const findings = tableFitRule(
    layout({
      cells: [
        header('Provider', { col: 3, cut: true, ellipsis: true, fullText: true, needed: 58, shown: 41 }),
        header('Service priority', { col: 4, cut: true, needed: 110, shown: 70 }),
        header('Name', { col: 0 }),
      ],
    }),
  );
  assert.deepEqual(
    findings.map(f => f.message),
    [
      'column header "Provider" is cut off with an ellipsis (41 of 58px shown): a header always fits its column',
      'column header "Service priority" is cut off (70 of 110px shown): a header always fits its column',
    ],
  );
});

test('table-fit: a column header wrapping onto a second line', () => {
  const findings = tableFitRule(layout({ cells: [header('Service priority', { lines: 2 })] }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /column header "Service priority" wraps onto 2 lines/);
});

test('table-fit: a date wrapping onto a second line', () => {
  // giantswarm/backstage#3564: the Created column.
  const findings = tableFitRule(
    layout({ cells: [cell('Nov 12, 2026, 14:03', { column: 'Created', lines: 2 })] }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /short value "Nov 12, 2026, 14:03" in column "Created" wraps onto 2 lines/);
});

test('table-fit: a value of several flex items wrapping as a whole', () => {
  // "144 vCPUs", "·" and "1152 GiB" as three spans of a wrapping flex row:
  // each is one line, the row is two.
  const findings = tableFitRule(
    layout({
      cells: [
        cell('144 vCPUs'),
        cell('·'),
        cell('1152 GiB'),
        cell('144 vCPUs · 1152 GiB', { kind: 'unit', lines: 2 }),
      ],
    }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /"144 vCPUs · 1152 GiB" in column "Capacity" wraps onto 2 lines/);
});

test('table-fit: a status label is a short value whatever its words', () => {
  const findings = tableFitRule(
    layout({
      cells: [
        cell('Not Ready', { status: true, column: 'Status', lines: 2 }),
        cell('In Progress', { status: true, column: 'State', col: 3, cut: true, ellipsis: true, fullText: true }),
      ],
    }),
  );
  assert.equal(findings.length, 2);
});

test('table-fit: a date or a version in a link or a row header is still a short value', () => {
  const findings = tableFitRule(
    layout({ cells: [cell('v1.29.4', { role: 'rowheader', path: 'td > a', cut: true, ellipsis: true, fullText: true })] }),
  );
  assert.equal(findings.length, 1);
});

test('table-fit: one finding per column, counting rows, not pieces of text', () => {
  const findings = tableFitRule(
    layout({
      cells: [
        cell('Nov 12, 2026, 14:03', { column: 'Created', lines: 2, row: 11 }),
        // The same row's description wraps too: still one row.
        cell('3 hours ago', { column: 'Created', lines: 2, row: 11 }),
        cell('Nov 13, 2026, 09:12', { column: 'Created', lines: 2, row: 12 }),
        cell('Nov 14, 2026, 18:40', { column: 'Created', lines: 2, row: 13 }),
        cell('Nov 14, 2026, 18:40', { column: 'Created', lines: 2, table: 2 }),
      ],
    }),
  );
  assert.equal(findings.length, 2);
  assert.match(findings[0].message, /, and in 2 more rows:/);
  assert.doesNotMatch(findings[1].message, /more row/);
});

test('table-fit: long free text may wrap, and end in an ellipsis with its value on hover', () => {
  assert.deepEqual(
    tableFitRule(
      layout({
        cells: [
          cell('A very long agent name in the long-names scenario', { cut: true, ellipsis: true, fullText: true }),
          cell('Waits for the nightly build and reports what failed', { lines: 3 }),
          cell('gazelle', { cut: true, ellipsis: true, fullText: true }),
          cell('https://api.example.io/some/long/path', { cut: true, ellipsis: true, fullText: true }),
          cell('144 vCPUs · 1152 GiB'),
        ],
      }),
    ),
    [],
  );
});

test('table-fit: free text held to the truncation rule', () => {
  const findings = tableFitRule(
    layout({
      cells: [
        cell('Bramble Clover', { col: 0, cut: true, ellipsis: true, needed: 120, shown: 80 }),
        cell('Review Agent', { col: 1, cut: true, ellipsis: true, fullText: true, needed: 84, shown: 16 }),
        cell('Recently added', { col: 3, cut: true, needed: 120, shown: 90 }),
      ],
    }),
  );
  assert.deepEqual(
    findings.map(f => [f.severity, f.message]),
    [
      ['warning', '"Bramble Clover" in column "Capacity" ends in an ellipsis with no title or tooltip holding the rest (80 of 120px shown)'],
      [undefined, '"Review Agent" in column "Capacity" is squeezed to 16 of 84px shown'],
      [undefined, '"Recently added" in column "Capacity" is cut off without an ellipsis (90 of 120px shown)'],
    ],
  );
});

test('checkLayout: runs table-fit', () => {
  const findings = checkLayout(layout({ cells: [cell('12 GiB', { lines: 2 })] }));
  assert.deepEqual(findings.map(f => f.rule), ['table-fit']);
});

// The columns of the Connectors table, pre-#3579, at 1024px beside the open
// rail: the name squeezed while Tags and Status keep their width.
const space = (col, column, inner, used, extra = {}) => ({
  table: 1,
  row: extra.row ?? 10,
  col,
  header: false,
  column,
  inner,
  used,
  ...extra,
});
const connectorsAt1024 = (rows = [10, 11, 12]) => ({
  cells: rows.map(row =>
    cell('Keeps the rowan catalogue in step with thyme.', {
      row,
      col: 0,
      column: 'Connector',
      role: 'rowheader',
      cut: true,
      ellipsis: true,
      fullText: true,
      needed: 268,
      shown: 54,
    }),
  ),
  space: [
    space(0, 'Connector', 58, 58, { header: true, row: 1 }),
    space(1, 'Tags', 160, 40, { header: true, row: 1 }),
    space(4, 'Status', 136, 60, { header: true, row: 1 }),
    space(5, 'Actions', 72, 70, { header: true, row: 1 }),
    ...rows.flatMap(row => [
      space(0, 'Connector', 58, 58, { row }),
      space(1, 'Tags', 160, 95, { row }),
      space(4, 'Status', 136, 101, { row }),
      space(5, 'Actions', 72, 64, { row }),
    ]),
  ],
});

test('table-fit: a column squeezed until it cannot be read, beside columns with room to spare', () => {
  const findings = tableFitRule(layout(connectorsAt1024()));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, undefined);
  assert.equal(
    findings[0].message,
    'column "Connector" is squeezed until its text cannot be read ("Keeps the rowan catalogue in step with thyme." shows 54 of 268px, and in 2 more rows) while columns "Tags" (65px), "Status" (35px) keep room to spare',
  );
});

test('table-fit: a column squeezed to nothing is reported once, as squeezed beside room to spare', () => {
  const data = connectorsAt1024();
  data.cells = data.cells.map(c => ({ ...c, ellipsis: true, shown: 0 }));
  const findings = tableFitRule(layout(data));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /squeezed until its text cannot be read \("Keeps the rowan catalogue in step with thyme\." shows 0 of 268px/);
});

test('table-fit: no squeezed column where the other columns have no room to spare', () => {
  const data = connectorsAt1024();
  data.space = data.space.map(s => (s.col === 0 ? s : { ...s, used: s.inner - 10 }));
  assert.deepEqual(tableFitRule(layout(data)), []);
});

test('table-fit: no squeezed column where a cut text still reads, or in a few rows only', () => {
  // A long description shows 120 of 400px: more than six em, readable.
  const readable = connectorsAt1024();
  readable.cells = readable.cells.map(c => ({ ...c, shown: 120, needed: 400 }));
  assert.deepEqual(tableFitRule(layout(readable)), []);
  // Half of the rows squeezed is the column's typical content; one long
  // name of four rows is not.
  const data = connectorsAt1024([10]);
  data.space.push(space(0, 'Connector', 58, 58, { row: 11 }));
  assert.equal(squeezedColumns(layout(data)).size, 1);
  data.space.push(...[12, 13].map(row => space(0, 'Connector', 58, 58, { row })));
  assert.equal(squeezedColumns(layout(data)).size, 0);
});

const scrolling = (extra = {}) => ({
  role: 'grid',
  name: 'Connectors',
  path: 'div.bui-TableScrollContainer > table.bui-Table',
  box: box(250, 200, 746, 600),
  columns: ['Connector', 'Tags', 'Status'],
  container: { role: 'div', name: '', path: 'div > div.bui-TableScrollContainer', box: box(250, 200, 448, 600) },
  width: 746,
  client: 448,
  overLeft: 0,
  overRight: 298,
  cut: false,
  allowed: false,
  ...extra,
});

test('table-scroll: a table scrolling sideways inside its card', () => {
  const findings = tableScrollRule(layout({ viewport: { w: 768, h: 900 }, scrollWidth: 768, tableScrolls: [scrolling()] }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'table-scroll');
  assert.equal(
    findings[0].message,
    '(columns "Connector", "Tags", "Status") scrolls sideways: 746px of table in a 448px box, 298px out of view',
  );
  assert.equal(findings[0].elements[0].name, 'Connectors');
  assert.match(
    formatFinding({ ...findings[0], page: '/customize/connectors', width: 768, scenario: 'base', state: 'initial' }),
    /^table-scroll: \/customize\/connectors @ 768px, scenario base, state "initial"\n {2}grid "Connectors" \(columns/,
  );
});

test('table-scroll: a table cut off sideways by a box that hides its overflow', () => {
  const findings = tableScrollRule(
    layout({ viewport: { w: 1024, h: 900 }, scrollWidth: 1024, tableScrolls: [scrolling({ cut: true, columns: [] })] }),
  );
  assert.equal(findings[0].message, 'is 746px wide in a 448px box that cuts off the 298px on the right');
  const left = tableScrollRule(
    layout({
      viewport: { w: 1024, h: 900 },
      scrollWidth: 1024,
      tableScrolls: [scrolling({ cut: true, columns: [], overLeft: 100, overRight: 198 })],
    }),
  );
  assert.equal(left[0].message, 'is 746px wide in a 448px box that cuts off the 100px on the left and the 198px on the right');
});

test('table-scroll: not where the page scrolls sideways (overflow), nor a table that scrolls by design', () => {
  assert.deepEqual(
    tableScrollRule(layout({ viewport: { w: 768, h: 900 }, scrollWidth: 900, tableScrolls: [scrolling()] })),
    [],
  );
  assert.deepEqual(
    tableScrollRule(layout({ viewport: { w: 768, h: 900 }, scrollWidth: 768, tableScrolls: [scrolling({ allowed: true })] })),
    [],
  );
  // A pixel or two is rounding.
  assert.deepEqual(
    tableScrollRule(layout({ viewport: { w: 768, h: 900 }, scrollWidth: 768, tableScrolls: [scrolling({ width: 450 })] })),
    [],
  );
});

test('checkLayout: runs table-scroll', () => {
  const findings = checkLayout(layout({ viewport: { w: 768, h: 900 }, scrollWidth: 768, tableScrolls: [scrolling()] }));
  assert.deepEqual(findings.map(f => f.rule), ['table-scroll']);
});

test('crashOf names the error panel of a page that threw', () => {
  assert.equal(
    crashOf({
      alerts: [
        'Error: Error in app\nError\n\nError\n\nMessage\n\nDuplicate key "server:wiki" found in collection.\n\nStack Trace\n\nError: Duplicate key',
      ],
    }),
    'the error panel "Error in app": Duplicate key "server:wiki" found in collection.',
  );
  assert.equal(
    crashOf({ alerts: ["Error: Error in extension 'page:customize/connectors'\nMessage\nboom"] }),
    "the error panel \"Error in extension 'page:customize/connectors'\": boom",
  );
  // A page's own alerts are no crash.
  assert.equal(crashOf({ alerts: ['Could not load the connectors: Error in the request'] }), null);
  assert.equal(crashOf({ alerts: [] }), null);
});

test('table-fit: a squeezed column is one finding, not one more per kind of its cells', () => {
  // Its cells end in an ellipsis with nothing on hover: without the column
  // finding they would be a no-hover warning each.
  const data = connectorsAt1024();
  data.cells = data.cells.map(c => ({ ...c, fullText: false }));
  data.cells.push(header('Connector', { col: 0, cut: true, ellipsis: true, needed: 113, shown: 58 }));
  const findings = tableFitRule(layout(data));
  assert.deepEqual(
    findings.map(f => f.message.split(' (')[0]),
    ['column "Connector" is squeezed until its text cannot be read', 'column header "Connector" is cut off with an ellipsis'],
  );
});

test('table-fit: text squeezed to no width counts for the squeezed column only', () => {
  const vanished = [10, 11, 12].map(row => ({
    role: 'link',
    name: 'Aster Hazel',
    path: 'td > div > a',
    box: box(272, 371, 0, 20),
    table: 1,
    row,
    col: 0,
    column: 'Connector',
    header: false,
    text: 'Aster Hazel',
    needed: 80,
    shown: 0,
    fontSize: 14,
  }));
  const data = { ...connectorsAt1024(), cells: [], vanished };
  const findings = tableFitRule(layout(data));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /^column "Connector" is squeezed until its text cannot be read \("Aster Hazel" shows 0 of 80px, and in 2 more rows\)/);
  // Without room to spare beside it, nothing: no truncation or squeezed
  // finding of its own.
  data.space = data.space.map(s => (s.col === 0 ? s : { ...s, used: s.inner }));
  assert.deepEqual(tableFitRule(layout(data)), []);
});

test('crashMessageOf: uncaught errors, error boundaries and extensions that threw', () => {
  assert.equal(
    crashMessageOf({ type: 'pageerror', text: 'TypeError: x is undefined\n    at f (app.js:1)' }),
    'an uncaught error: TypeError: x is undefined',
  );
  assert.equal(
    crashMessageOf({ type: 'console', text: "ForwardedError: Error in extension 'page:usage'; caused by Error: boom" }),
    "the extension 'page:usage' threw",
  );
  assert.equal(
    crashMessageOf({ type: 'console', text: 'The above error occurred in the <ConnectorsTable> component:\n\n    at ConnectorsTable' }),
    '<ConnectorsTable> threw, caught by an error boundary',
  );
  assert.equal(crashMessageOf({ type: 'pageerror', text: 'ResizeObserver loop completed with undelivered notifications.' }), null);
  assert.equal(crashMessageOf({ type: 'console', text: 'Failed to load resource: the server responded with a status of 503' }), null);
});

const surface = (name, b, extra = {}) => ({
  id: nextId++,
  role: extra.role ?? 'div',
  name,
  path: 'div > div.bui-Alert',
  box: b,
  kind: 'background',
  layer: 0,
  placed: 0,
  ancestors: [],
  ...extra,
});

test('touching: two alerts stacked with no gap', () => {
  const findings = touchingRule(
    layout({
      surfaces: [
        surface('Could not check whether you can delete this model', box(272, 210, 960, 63)),
        surface('Agents cannot use this model', box(272, 273, 960, 63)),
      ],
    }),
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'touching');
  assert.equal(
    findings[0].message,
    'sits 0px above div "Agents cannot use this model": boxes with a surface of their own need at least 8px between them',
  );
  assert.equal(findings[0].elements[0].name, 'Could not check whether you can delete this model');
});

test('touching: an alert on a field is reported, two fields are not', () => {
  const alert = surface('Partly connected', box(272, 210, 960, 63));
  const search = surface('Search tools', box(272, 273, 360, 40), { field: true });
  const filter = surface('What it does', box(640, 273, 200, 40), { field: true });
  const findings = touchingRule(layout({ surfaces: [alert, search, filter] }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /^sits 0px above div "Search tools", the closer of 2 boxes in the row below it:/);
  assert.deepEqual(touchingRule(layout({ surfaces: [search, filter] })), []);
});

const tiles = y => [
  surface('Spend', box(272, y, 309, 96), { role: 'article' }),
  surface('Tokens', box(597, y, 309, 96), { role: 'article' }),
  surface('Model calls', box(923, y, 309, 96), { role: 'article' }),
];

test('touching: an alert on a row of cards is one finding', () => {
  const findings = touchingRule(
    layout({ surfaces: [...tiles(273), surface('Could not check', box(272, 210, 960, 63))] }),
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].elements[0].name, 'Could not check');
  assert.match(
    findings[0].message,
    /^sits 0px above article "Spend", the closest of 3 boxes in the row below it:/,
  );
});

test('touching: a row of cards above one alert is one finding too', () => {
  const findings = touchingRule(
    layout({ surfaces: [...tiles(0), surface('Could not check', box(272, 96, 960, 63))] }),
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].elements[0].name, 'Could not check');
  assert.match(
    findings[0].message,
    /^sits 0px below article "Spend", the closest of 3 boxes in the row above it:/,
  );
});

test('touching: names the box the gap belongs to, and counts the rest', () => {
  const findings = touchingRule(
    layout({
      surfaces: [
        surface('Spend', box(272, 0, 309, 90), { role: 'article' }),
        surface('Model calls', box(597, 0, 309, 94), { role: 'article' }),
        surface('Alert', box(272, 96, 960, 63)),
      ],
    }),
  );
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0].elements.map(e => e.name), ['Alert', 'Model calls']);
  assert.match(findings[0].message, /^sits 2px below article "Model calls", the closer of 2 boxes in the row above it:/);
});

test('touching: cards side by side closer than the least gap', () => {
  const findings = touchingRule(
    layout({ surfaces: [surface('Tokens', box(330, 0, 300, 96)), surface('Spend', box(0, 0, 326, 96))] }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /^sits 4px beside div "Tokens":/);
  assert.equal(findings[0].elements[0].name, 'Spend');
});

test('touching: a stack of cards beside a tall box is a column, not a row', () => {
  const findings = touchingRule(
    layout({
      surfaces: [
        surface('Details', box(0, 0, 300, 400)),
        surface('Card 1', box(304, 0, 300, 100)),
        surface('Card 2', box(304, 116, 300, 100)),
      ],
    }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /^sits 4px beside div "Card 1", the closer of 2 boxes in the column beside it:/);
});

test('touching: boxes that overlap are reported as overlapping', () => {
  const findings = touchingRule(
    layout({
      surfaces: [
        // Pulled 4px into the card below by a negative margin.
        surface('Alert', box(0, 0, 600, 64)),
        surface('Card', box(0, 60, 600, 100)),
      ],
    }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /^overlaps div "Card" by 600×4px:/);
});

test('touching: borders that meet by a pixel or two touch, they do not overlap', () => {
  const findings = touchingRule(
    layout({ surfaces: [surface('A', box(0, 0, 600, 64)), surface('B', box(0, 63, 600, 64))] }),
  );
  assert.match(findings[0].message, /^sits 0px above div "B":/);
});

test('touching: not with a proper gap, at a corner, or far apart', () => {
  const surfaces = [
    surface('Alert', box(0, 0, 900, 60)),
    surface('Alert 16px below', box(0, 76, 900, 60)),
    // The least gap, a fraction of a pixel short where boxes sit at fractions.
    surface(`Card ${TOUCH_GAP_MIN}px beside`, box(900 + TOUCH_GAP_MIN - 0.2, 0, 200, 60)),
    // Meeting the first alert at its bottom left corner only.
    surface('Corner', box(-100, 60, 100, 10)),
  ];
  assert.deepEqual(touchingRule(layout({ surfaces })), []);
});

test('touching: not between boxes nested in each other, of other layers or placed over the page', () => {
  const card = surface('Card', box(0, 0, 400, 200));
  const surfaces = [
    card,
    // A callout inside the card, flush with its top.
    surface('Callout', box(0, 0, 400, 60), { ancestors: [card.id] }),
    surface('Menu', box(0, 200, 400, 120), { layer: 7 }),
    surface('Badge', box(0, 200, 60, 30), { placed: 9 }),
  ];
  assert.deepEqual(touchingRule(layout({ surfaces })), []);
});

test('touching: where boxes inside two touching boxes touch too, the outer pair alone', () => {
  const a = surface('Card A', box(0, 0, 400, 100));
  const b = surface('Card B', box(0, 100, 400, 100));
  const findings = touchingRule(
    layout({
      surfaces: [
        a,
        b,
        surface('A footer', box(0, 60, 400, 40), { ancestors: [a.id] }),
        surface('B header', box(0, 100, 400, 40), { ancestors: [b.id] }),
      ],
    }),
  );
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0].elements.map(e => e.name), ['Card A', 'Card B']);
});

test('checkLayout: runs touching', () => {
  const findings = checkLayout(
    layout({ surfaces: [surface('A', box(0, 0, 300, 60)), surface('B', box(0, 62, 300, 60))] }),
    ['touching'],
  );
  assert.equal(findings.length, 1);
});

test('overlap: not elements in different children of a stack that overlaps them on purpose', () => {
  const stack = index => ({ stack: { id: 90, index } });
  // Two connector avatars of an agent card, the second pulled 6px over the first.
  const first = item('icon', box(89, 829, 24, 24), stack(0));
  const second = item('icon', box(107, 829, 24, 24), stack(1));
  assert.deepEqual(overlapRule(layout({ items: [first, second] })), []);
});

test('overlap: still reported outside such a stack, or within one child of it', () => {
  const far = [
    item('control', box(0, 0, 80, 32), { stack: { id: 91, index: 0 } }),
    item('control', box(70, 0, 80, 32), { stack: { id: 92, index: 1 } }),
  ];
  assert.equal(overlapRule(layout({ items: far })).length, 1);
  const same = [
    item('control', box(0, 0, 80, 32), { stack: { id: 91, index: 0 } }),
    item('control', box(70, 0, 80, 32), { stack: { id: 91, index: 0 } }),
  ];
  assert.equal(overlapRule(layout({ items: same })).length, 1);
  assert.equal(overlapsOnPurpose({}, {}), false);
});

test('touching: not boxes in different children of a stack that overlaps them on purpose', () => {
  const surfaces = [
    surface('Card 1', box(0, 0, 300, 100), { stack: { id: 92, index: 0 } }),
    // A deck of cards, each pulled 12px under the one before.
    surface('Card 2', box(0, 88, 300, 100), { stack: { id: 92, index: 1 } }),
  ];
  assert.deepEqual(touchingRule(layout({ surfaces })), []);
});
