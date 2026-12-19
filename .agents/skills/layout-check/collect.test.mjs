// Tests of the measurement, on small static pages in Playwright's Chromium:
// what a cell counts as used, text squeezed to no width, tables wider than
// their box, boxes with a surface of their own. Run with: node --test .agents/skills/layout-check/collect.test.mjs
//
// They need the repository's dependencies and Chromium
// (`yarn playwright install chromium`), and skip where those are missing,
// unless LAYOUT_CHECK_BROWSER=required: then a missing browser fails them.
// The skill-tests workflow's browser job runs them so.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { collectLayout } from './collect.mjs';
import { overlapRule, squeezedColumns, tableFitRule, tableScrollRule, touchingRule } from './rules.mjs';

const root = path.resolve(import.meta.dirname, '../../..');

let browser;
let missing;
try {
  const { chromium } = createRequire(path.join(root, 'package.json'))('@playwright/test');
  browser = await chromium.launch();
} catch (error) {
  missing = `no Playwright Chromium: ${String(error.message).split('\n')[0]}`;
  if (process.env.LAYOUT_CHECK_BROWSER === 'required') {
    throw new Error(`LAYOUT_CHECK_BROWSER=required, but ${missing}`);
  }
}
const options = { skip: missing };

after(async () => browser?.close());

/**
 * A table of fixed column widths: `columns` is `[header, width, cell html]`,
 * the cell repeated in `rows` rows.
 */
const tablePage = (columns, rows = 3) => `<!doctype html>
<style>
  body { margin: 0; font: 14px/20px sans-serif; }
  table { table-layout: fixed; border-collapse: collapse; width: ${columns.reduce((w, c) => w + c[1], 0)}px; }
  th, td { padding: 0 8px; text-align: left; }
  .cut { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
</style>
<table>
  <colgroup>${columns.map(c => `<col style="width: ${c[1]}px">`).join('')}</colgroup>
  <thead><tr>${columns.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead>
  <tbody>${Array.from({ length: rows }, () => `<tr>${columns.map(c => `<td>${c[2]}</td>`).join('')}</tr>`).join('')}</tbody>
</table>`;

async function measure(html, width = 1024) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  await page.setContent(html);
  const layout = await page.evaluate(collectLayout, {});
  await page.close();
  return layout;
}

const squeezedName = ['Name', 60, '<span class="cut">Keeps the rowan catalogue in step with thyme</span>'];
const spareOf = (layout, column) =>
  Math.min(...layout.space.filter(s => s.column === column).map(s => s.inner - s.used));

test('a squeezed column beside a column of empty room is reported', options, async () => {
  const layout = await measure(tablePage([squeezedName, ['Notes', 200, 'Ok']]));
  assert.ok(spareOf(layout, 'Notes') > 100);
  assert.match(tableFitRule(layout)[0].message, /^column "Name" is squeezed until its text cannot be read/);
});

test('row actions shown on hover only take their room', options, async () => {
  const layout = await measure(
    tablePage([squeezedName, ['Actions', 200, '<button style="opacity: 0; width: 180px">Edit</button>']]),
  );
  assert.ok(spareOf(layout, 'Actions') < 24, `spare ${spareOf(layout, 'Actions')}`);
  assert.equal(squeezedColumns(layout).size, 0);
});

test('a progress bar takes its room', options, async () => {
  const bar =
    '<div role="progressbar" aria-valuenow="40" style="width: 180px; height: 4px; background: #ddd"><div style="width: 40%; height: 4px; background: #36c"></div></div>';
  const layout = await measure(tablePage([squeezedName, ['Progress', 200, bar]]));
  assert.ok(spareOf(layout, 'Progress') < 24, `spare ${spareOf(layout, 'Progress')}`);
  assert.equal(squeezedColumns(layout).size, 0);
});

test('a status dot counts as the cell\'s content', options, async () => {
  const status =
    '<div style="display: flex; justify-content: space-between"><span data-tone="ok" style="width: 8px; height: 8px; border-radius: 4px"></span><span>Ready</span></div>';
  const layout = await measure(tablePage([squeezedName, ['Status', 200, status]]));
  assert.ok(spareOf(layout, 'Status') < 24, `spare ${spareOf(layout, 'Status')}`);
  assert.equal(squeezedColumns(layout).size, 0);
});

test('a tag cut in its badge, whole on hover, is free text; a cut status is not', options, async () => {
  const badge = (text, attrs = '') =>
    `<span class="Badge" title="${text}" style="display: inline-flex; max-width: 100%"><span class="cut" ${attrs}>${text}</span></span>`;
  const long = 'observability-observability-observability-observability-observa';
  const tags = await measure(tablePage([['Name', 200, 'Ok'], ['Tags', 120, badge(long, 'data-free-text')]]));
  assert.deepEqual(tableFitRule(tags), []);
  const status = await measure(tablePage([['Name', 200, 'Ok'], ['Status', 60, badge('2 months ago')]]));
  assert.match(tableFitRule(status)[0].message, /short value "2 months ago"/);
});

test('a neighbour truncated by an inner box keeps the room it leaves', options, async () => {
  const description =
    '<span class="cut" style="max-width: 200px">A description far longer than the two hundred pixels it is shown in</span>';
  const layout = await measure(tablePage([squeezedName, ['Description', 400, description]]));
  assert.ok(spareOf(layout, 'Description') > 150, `spare ${spareOf(layout, 'Description')}`);
  assert.equal(squeezedColumns(layout).size, 1);
});

test('text squeezed to no width counts for a squeezed column, hidden text does not', options, async () => {
  // A flex item given no width by its row, as a column squeezed to nothing.
  const zero = (attributes = '') =>
    `<div style="display: flex"><span class="cut" style="flex: 0 1 0; min-width: 0" ${attributes}>Aster Hazel</span></div>`;
  const squeezed = await measure(tablePage([['N', 40, zero()], ['Notes', 300, 'Ok']]));
  assert.equal(squeezed.cells.filter(c => c.text === 'Aster Hazel').length, 0);
  assert.equal(squeezed.vanished.length, 3);
  const findings = tableFitRule(squeezed);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /^column "N" is squeezed until its text cannot be read \("Aster Hazel" shows 0 of/);
  for (const hidden of [
    zero('aria-hidden="true"'),
    zero('data-layout-check="ignore"'),
    '<span class="cut" style="max-width: 0">Aster Hazel</span>',
    '<span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)">Aster Hazel</span>',
  ]) {
    const layout = await measure(tablePage([['N', 40, hidden], ['Notes', 300, 'Ok']]));
    assert.equal(layout.vanished.length, 0, hidden);
    assert.deepEqual(tableFitRule(layout), [], hidden);
  }
});

test('a table wider than its scroll box: its own width, not the box\'s content', options, async () => {
  const html = `<!doctype html><style>body { margin: 0; font: 14px sans-serif }</style>
<div style="width: 400px; overflow-x: auto; padding-right: 50px">
  <table style="width: 600px"><thead><tr><th>Name</th><th>Size</th></tr></thead>
  <tbody><tr><td>a</td><td>1 GiB</td></tr></tbody></table>
</div>`;
  const layout = await measure(html);
  assert.equal(layout.tableScrolls.length, 1);
  assert.equal(layout.tableScrolls[0].width, 600);
  assert.equal(
    tableScrollRule(layout)[0].message,
    '(columns "Name", "Size") scrolls sideways: 600px of table in a 450px box, 150px out of view',
  );
});

/** A page of boxes in a 600px column, `gap` px apart. */
const boxesPage = (html, gap = 0) => `<!doctype html>
<style>
  body { margin: 0; font: 14px/20px sans-serif; background: #fff; }
  .stack { display: flex; flex-direction: column; gap: ${gap}px; width: 600px; padding: 16px; }
  .row { display: flex; gap: ${gap}px; }
  .alert { padding: 12px; background: #fff4e5; }
  .card { flex: 1; padding: 12px; height: 72px; border: 1px solid #ddd; border-radius: 8px; }
  .field { display: flex; height: 32px; border: 1px solid #aaa; }
  .field input { border: 0; flex: 1; }
</style>
<div class="stack">${html}</div>`;

const alerts =
  '<div class="alert" role="alert">Could not check whether you can delete this model</div><div class="alert" role="alert">Agents cannot use this model</div>';
const alertOverCards =
  '<div class="alert" role="alert">Could not check</div><div class="row"><article class="card">Spend</article><article class="card">Tokens</article><article class="card">Model calls</article></div>';

test('touching: alerts stacked with no gap, an alert on a row of cards, a row of cards on an alert', options, async () => {
  const stacked = touchingRule(await measure(boxesPage(alerts)));
  assert.equal(stacked.length, 1);
  assert.match(stacked[0].message, /^sits 0px above alert "Agents cannot use this model":/);
  const cards = touchingRule(await measure(boxesPage(alertOverCards)));
  // The cards sit side by side with no gap too: one finding for each pair.
  assert.equal(cards.filter(f => f.elements[0].name === 'Could not check').length, 1);
  assert.match(
    cards.find(f => f.elements[0].name === 'Could not check').message,
    /^sits 0px above article "Spend", the closest of 3 boxes in the row below it:/,
  );
  const below = touchingRule(
    await measure(
      boxesPage(
        '<div class="row"><article class="card">Spend</article><article class="card">Tokens</article><article class="card">Model calls</article></div><div class="alert" role="alert">Could not check</div>',
      ),
    ),
  );
  assert.equal(below.filter(f => f.elements[0].name === 'Could not check').length, 1);
  assert.match(
    below.find(f => f.elements[0].name === 'Could not check').message,
    /^sits 0px below article "Spend", the closest of 3 boxes in the row above it:/,
  );
});

test('touching: alerts touching in an open accordion panel are reported', options, async () => {
  // bui's AccordionPanel is react-aria's DisclosurePanel: a role=group.
  const layout = await measure(
    boxesPage(`<div role="group" class="react-aria-DisclosurePanel bui-AccordionPanel">${alerts}</div>`),
  );
  assert.equal(touchingRule(layout).length, 1);
});

test('touching: a colour with no alpha paints nothing, whatever its notation', options, async () => {
  const swatch = (name, background) =>
    `<div style="height: 40px; background: ${background}">${name}</div>`;
  const layout = await measure(
    boxesPage(
      [
        swatch('transparent', 'transparent'),
        swatch('rgba', 'rgba(10, 20, 0, 0)'),
        swatch('oklch', 'oklch(0.5 0.1 200 / 0)'),
        swatch('oklch percent', 'oklch(0.97 0.01 90 / 0%)'),
        swatch('color', 'color(srgb 1 0 0 / 0)'),
        swatch('color-mix', 'color-mix(in srgb, transparent, transparent)'),
        swatch('rgb', 'rgb(10, 20, 0)'),
        swatch('oklch half', 'oklch(0.97 0.02 80 / 50%)'),
      ].join(''),
      16,
    ),
  );
  assert.deepEqual(layout.surfaces.map(s => s.name), ['rgb', 'oklch half']);
});

test('touching: a background image, a skeleton or a shadow of no paint is no surface', options, async () => {
  const layout = await measure(
    boxesPage(`
<div style="height: 60px; background-image: linear-gradient(90deg, #eee, #ddd)">Cover</div>
<div class="bui-Skeleton" style="height: 60px; background: #eee"></div>
<div style="height: 60px; box-shadow: 0 0 0 0 rgba(0, 0, 0, 0.2)">No shadow</div>
<div style="height: 60px; box-shadow: 0 2px 4px oklch(0 0 0 / 0)">Shadow of no colour</div>
<div style="height: 60px; box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2)">Shadow</div>`),
  );
  assert.deepEqual(layout.surfaces.map(s => s.name), ['Shadow']);
});

test('touching: none 16px apart', options, async () => {
  assert.deepEqual(touchingRule(await measure(boxesPage(alerts + alertOverCards, 16))), []);
});

test('touching: a box painted like what is behind it has no surface', options, async () => {
  const layout = await measure(
    boxesPage('<div style="background: #fff; height: 60px">Plain</div><div class="alert">Alert</div>'),
  );
  assert.deepEqual(layout.surfaces.map(s => s.name), ['Alert']);
});

test('touching: not table rows and cells, joined groups of controls, or fields side by side', options, async () => {
  const html = `
<table style="border-collapse: collapse; width: 100%">
  <thead><tr><th>Name</th><th>Size</th></tr></thead>
  <tbody>
    <tr style="background: #f4f4f4"><td style="border: 1px solid #ddd; height: 40px">rowan</td><td style="border: 1px solid #ddd">1 GiB</td></tr>
    <tr style="background: #eaeaea"><td style="border: 1px solid #ddd; height: 40px">thyme</td><td style="border: 1px solid #ddd">2 GiB</td></tr>
  </tbody>
</table>
<div role="group" aria-label="View" class="row">
  <label class="card" style="box-sizing: border-box; height: 32px; padding: 4px"><input type="radio" name="view"> List</label>
  <label class="card" style="box-sizing: border-box; height: 32px; padding: 4px"><input type="radio" name="view"> Grid</label>
</div>
<div class="ButtonGroup row">
  <div class="card" style="box-sizing: border-box; height: 32px; padding: 4px">Day</div><div class="card" style="box-sizing: border-box; height: 32px; padding: 4px">Week</div>
</div>
<div class="row">
  <div class="field" style="flex: 1"><input aria-label="Search"></div>
  <button style="height: 34px; width: 80px; border: 1px solid #aaa; background: #eee">Search</button>
</div>
<div class="row" style="gap: 4px">
  <div class="field" style="flex: 1"><input aria-label="Name"></div>
  <div class="field" style="flex: 1"><input aria-label="Namespace"></div>
</div>`;
  const layout = await measure(boxesPage(html));
  // Only the fields' own boxes, marked as such: two of them are no pair.
  assert.deepEqual(
    layout.surfaces.map(s => s.field),
    [true, true, true],
  );
  assert.deepEqual(touchingRule(layout), []);
});

test('touching: an alert on a search field, siblings in one stack, is reported', options, async () => {
  const html =
    '<div class="alert" role="alert">Partly connected</div><div class="field" style="width: 360px"><input aria-label="Search tools"></div>';
  const touching = touchingRule(await measure(boxesPage(html)));
  assert.equal(touching.length, 1);
  assert.match(touching[0].message, /^sits 0px above div "":/);
  assert.equal(touching[0].elements[0].name, 'Partly connected');
  assert.deepEqual(touchingRule(await measure(boxesPage(html, 8))), []);
});

test('overlap and touching: an avatar stack overlaps on purpose', options, async () => {
  const avatar = (label, color, first) =>
    `<span style="display: flex${first ? '' : '; margin-left: -6px'}"><span role="img" aria-label="${label}" style="display: block; width: 24px; height: 24px; border-radius: 12px; background: ${color}; border: 2px solid #fff"></span></span>`;
  for (const count of [2, 3]) {
    const avatars = [['Read-only tools', '#555'], ['Moss Tansy wiki', '#a73'], ['Rowan docs', '#37a']]
      .slice(0, count)
      .map(([label, color], i) => avatar(label, color, i === 0))
      .join('');
    const pulled = await measure(`<!doctype html><body style="margin: 0; padding: 16px">
<span role="group" aria-label="Connectors" style="display: flex">${avatars}</span>`);
    assert.equal(pulled.items.filter(i => i.kind === 'icon').length, count);
    assert.deepEqual(overlapRule(pulled), [], `${count} avatars`);
  }
  const byClass = await measure(`<!doctype html><body style="margin: 0; padding: 16px">
<div class="MuiAvatarGroup-root" style="display: flex"><div style="width: 60px; height: 60px; border: 2px solid #ddd; background: #eee"></div><div style="width: 60px; height: 60px; border: 2px solid #ddd; background: #eee; transform: translateX(-12px)"></div></div>`);
  assert.equal(byClass.surfaces.length, 2);
  assert.deepEqual(touchingRule(byClass), []);
});

test('touching: a one-off alert pulled into its neighbouring card is reported', options, async () => {
  const alert = '<div class="alert" role="alert" style="margin-bottom: -4px">Could not check</div>';
  const card = '<article class="card">Spend</article>';
  // The alert pulled down into the card, and the card pulled up under the alert.
  for (const html of [alert + card, '<div class="alert" role="alert">Could not check</div><article class="card" style="margin-top: -4px">Spend</article>']) {
    const findings = touchingRule(await measure(boxesPage(html)));
    assert.equal(findings.length, 1, html);
    assert.match(findings[0].message, /^overlaps article "Spend" by \d+×4px:/, html);
  }
});

test('overlap: two controls overlapping with no negative margin are still reported', options, async () => {
  const layout = await measure(`<!doctype html><body style="margin: 0">
<div style="display: flex; width: 120px"><button style="flex: none; width: 80px">Save draft</button><button style="flex: none; width: 80px; position: relative; left: -40px">Publish</button></div>`);
  assert.ok(overlapRule(layout).some(f => /Save draft/.test(f.elements[0].name) && /Publish/.test(f.elements[1].name)));
});

before(() => {
  if (missing) process.stderr.write(`collect.test.mjs: skipped, ${missing}\n`);
});
