import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { topbarMarkup } from "../public/lib/topbar.mjs";

// The Grid spacing control's markup and styling, read from the files rather
// than a browser: where the pair sits in the bar, that it is drawn with
// horizontal arrows while the row height keeps vertical ones, and that its
// buttons take the same disabled treatment the row height's do. The rendered
// width and the clamp itself are checked by the geometry and API tests.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "..", "public");
const HTML = topbarMarkup("plan");
const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");

const PRIMARY = HTML.match(/<div class="topbar__primary">([\s\S]*?)<\/div>\s*<div class="topbar__tools">/);
const TOOLS = HTML.match(/<div class="topbar__tools">([\s\S]*)/);
const SPACING_GROUP = HTML.match(/<div class="spacing"[^>]*>([\s\S]*?)<\/div>/);
const ROWHEIGHT_GROUP = HTML.match(/<div class="rowheight"[^>]*>([\s\S]*?)<\/div>/);

function assertOrder(group, patterns, what) {
  assert.ok(group, what + " group is missing");
  const order = patterns.map((re) => {
    const at = group.search(re);
    assert.notEqual(at, -1, what + " group is missing " + re);
    return at;
  });
  const sorted = order.slice().sort((a, b) => a - b);
  assert.deepEqual(order, sorted, what + " controls are out of order");
}

test("the bar reads the primary controls and then the tools", () => {
  assertOrder(PRIMARY[1], [
    /class="viewswitch"/,
    /id="new-assignment"/,
    /class="filter"/,
    /id="options"/
  ], "primary");
  assertOrder(TOOLS[1], [
    /id="ado-operations"/,
    /id="today"/,
    /class="zoom"/,
    /class="rowheight"/,
    /class="spacing"/,
    /class="history"/
  ], "tools");
  assert.ok(HTML.indexOf('class="topbar__primary"') < HTML.indexOf('class="topbar__tools"'),
    "the tools group is not after the primary group");
});

test("Today sits between the ADO button and the zoom group", () => {
  assert.ok(TOOLS, "the tools group is missing");
  const tools = TOOLS[1];
  const adoAt = tools.search(/id="ado-operations"/);
  const todayAt = tools.search(/id="today"/);
  const zoomAt = tools.search(/class="zoom"/);
  assert.ok(adoAt < todayAt && todayAt < zoomAt,
    "Today is not between the ADO button and the zoom group");
});

test("the Grid spacing pair is a group of two labelled buttons", () => {
  assert.ok(SPACING_GROUP, "the .spacing group is missing");
  assert.match(SPACING_GROUP[0], /aria-label="Grid spacing - the width of one day"/);
  assert.match(SPACING_GROUP[1], /id="spacing-decrease"[^>]*aria-label="Narrower days"[^>]*title="Narrower days"/);
  assert.match(SPACING_GROUP[1], /id="spacing-increase"[^>]*aria-label="Wider days"[^>]*title="Wider days"/);
});

// The two pairs have to read as different axes: the row height's marks run
// vertically, the Grid spacing's horizontally. Each group's paths are read for
// the axis their drawing commands use - V/v against H/h - so a mark drawn the
// other way would fail.
function arrowPaths(group) {
  assert.ok(group, "the group is missing");
  const paths = [...group[1].matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(paths.length >= 4, "the pair draws too few arrow paths");
  return paths;
}

test("the Grid spacing pair is drawn with horizontal arrows", () => {
  const paths = arrowPaths(SPACING_GROUP);
  assert.ok(paths.some((d) => /[Hh]/.test(d)), "no spacing path runs horizontally");
  paths.forEach((d) => {
    assert.doesNotMatch(d, /[Vv]/, "a spacing path runs vertically: " + d);
  });
});

test("the row-height pair keeps its vertical arrows", () => {
  const paths = arrowPaths(ROWHEIGHT_GROUP);
  assert.ok(paths.some((d) => /[Vv]/.test(d)), "no row-height path runs vertically");
  paths.forEach((d) => {
    assert.doesNotMatch(d, /[Hh]/, "a row-height path runs horizontally: " + d);
  });
});

test("a disabled spacing button takes the bar's shared disabled treatment", () => {
  const rule = STYLE.match(/\.topbar button:disabled[^{}]*\{([^}]*)\}/);
  assert.ok(rule, "the bar's one disabled rule is missing");
  assert.match(rule[1], /color:\s*color-mix\(in srgb, var\(--ink\) calc\(var\(--op-disabled\) \* 100%\), transparent\)/);
  assert.match(rule[1], /border-color:\s*color-mix\(in srgb, var\(--control-edge\) calc\(var\(--op-disabled\) \* 100%\), transparent\)/);
  assert.match(rule[1], /cursor:\s*default/);
  // The pair's buttons are buttons in the bar, so that rule is theirs; the pair
  // carries no disabled rule of its own.
  assert.doesNotMatch(STYLE, /(^|\n)\s*\.spacing__btn:disabled/);
});

test("the spacing hover does not fire on a disabled button", () => {
  assert.match(STYLE, /\.spacing__btn:hover:not\(:disabled\)/);
});


test("the bar's ellipsis is named Settings while keeping the options ids", () => {
  const html = topbarMarkup("plan");
  assert.match(html, /id="options-btn"[^>]*aria-haspopup="dialog"/);
  assert.match(html, /id="options-btn"[^>]*aria-label="Settings" title="Settings"/);
  assert.match(html, /id="options-menu"[^>]*role="dialog" aria-label="Settings" tabindex="-1"/);
  assert.match(html, /<span class="options__glyph" aria-hidden="true">&hellip;<\/span>/);
});
