import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PALETTES, labelInkFor } from "../public/lib/palette.mjs";
import { GRID_SPACING_MIN } from "../public/lib/timeline.mjs";
import { milestoneAxisSlots } from "../public/lib/milestones.mjs";
import { topbarMarkup } from "../public/lib/topbar.mjs";

// The interface's one stylesheet and the script that feeds it the per-block
// tokens. Both are read here so a colour token that is referenced but no longer
// defined is caught by `node --test` instead of shipping as a transparent fill.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "..", "public");
const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full);
    return /\.(js|mjs)$/.test(entry.name) ? [full] : [];
  });
}

// Every `var(--x)` with no fallback: those are the references that need the
// property to exist. A reference with a fallback reads either way.
function referencedTokens(css) {
  const names = [];
  for (const m of css.matchAll(/var\(\s*(--[a-z0-9-]+)\s*(,[^)]*)?\)/g)) {
    if (!m[2]) names.push(m[1]);
  }
  return names;
}

// Custom properties style.css defines, plus the ones app.js sets on elements
// (`setProperty("--x", ...)`) - the block fill and label, the geometry and the
// palette chips all arrive that way.
function definedTokens(css, files) {
  const names = new Set();
  for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:/g)) names.add(m[1]);
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(/setProperty\(\s*["'](--[a-z0-9-]+)["']/g)) {
      names.add(m[1]);
    }
  }
  return names;
}

test("every custom property style.css reads is defined in the CSS or set by the script", () => {
  const defined = definedTokens(STYLE, filesUnder(PUBLIC));
  const missing = [...new Set(referencedTokens(STYLE))].filter((name) => !defined.has(name));
  assert.deepEqual(missing, []);
});

/* --- the Assignment hover ------------------------------------------------ */

// The hover rule, and the mix it draws, lifted from the stylesheet so the test
// tracks the real value rather than a copy of it.
const HOVER = STYLE.match(/\.blk:hover,\s*\.blk:focus-visible\s*\{([^}]*)\}/);

function hoverMix() {
  assert.ok(HOVER, "the .blk:hover, .blk:focus-visible rule is missing");
  const mix = HOVER[1].match(
    /color-mix\(\s*in srgb,\s*var\((--[a-z0-9-]+)\)\s*([0-9.]+)%\s*,\s*var\((--[a-z0-9-]+)\)\s*\)/
  );
  assert.ok(mix, "the hover background is not an opaque sRGB color-mix");
  return { ink: mix[1], percent: Number(mix[2]), base: mix[3] };
}

function channels(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

// CSS `color-mix(in srgb, ...)` interpolates the gamma-encoded channels.
function mix(a, b, percent) {
  const p = percent / 100;
  const out = channels(a).map((v, i) => Math.round(v * (1 - p) + channels(b)[i] * p));
  return "#" + out.map((v) => v.toString(16).padStart(2, "0")).join("");
}

function luminance(hex) {
  const parts = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("the hover mixes --block-label into --block-ink at a visible step", () => {
  const { ink, base, percent } = hoverMix();
  const defined = definedTokens(STYLE, filesUnder(PUBLIC));
  assert.ok(defined.has(ink), ink + " is not defined");
  assert.ok(defined.has(base), base + " is not defined");
  // The label ink is the per-block ink that reads on the fill, so the mix is a
  // quiet step in one direction or the other for every project colour.
  assert.equal(ink, "--block-label");
  assert.equal(base, "--block-ink");
  assert.ok(percent > 0 && percent < 50, "a hover mix of " + percent + "%");
});

test("on hover every fill changes and its label ink stays legible", () => {
  const { percent } = hoverMix();
  const fills = PALETTES.paired.concat(PALETTES.set3);
  for (const fill of fills) {
    const labelInk = labelInkFor(fill);
    const hovered = mix(fill, labelInk, percent);
    // The fill is replaced by an opaque colour, not left transparent.
    assert.match(hovered, /^#[0-9a-f]{6}$/);
    // One quiet step, but a step: the hovered fill reads as a different colour.
    assert.notEqual(hovered, fill);
    assert.ok(
      contrast(fill, hovered) >= 1.05,
      "hover on " + fill + " is too faint (" + contrast(fill, hovered).toFixed(3) + ")"
    );
    // The label ink chosen for the base fill still clears the WCAG floor for
    // large text and interface graphics once the fill is hovered.
    assert.ok(
      contrast(hovered, labelInk) >= 3,
      "label on hovered " + fill + " falls to " + contrast(hovered, labelInk).toFixed(2)
    );
  }
});

/* --- the Marker's date in the header ------------------------------------- */

// The date chip was drawn at the top of the marker element, which is the top
// of the scrolling content, so it scrolled out of view once the grid scrolled.
// It is now anchored to the sticky axis at the Marker's x; these two assertions
// pin both halves of that so neither half can drift back on its own.
const MARKER_DATE = STYLE.match(/\.marker__date\s*\{([^}]*)\}/);

test("the Marker's date is anchored to the sticky axis at the marker's x", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.ok(MARKER_DATE, "the .marker__date rule is missing");
  const left = MARKER_DATE[1].match(/left:\s*([^;]+);/);
  assert.ok(left, "the .marker__date rule has no left");
  assert.equal(
    left[1].replace(/\s+/g, " ").trim(),
    "calc((var(--i) + 0.5) * var(--day-w) + var(--sp-3))"
  );
  // The chip hangs off the axis, not the marker, and carries the Marker's index.
  assert.match(APP, /axisEl\.appendChild\(markerDate\)/);
  assert.match(APP, /markerDate\.style\.setProperty\("--i", markerIndex\)/);
  // A click in the header places the Marker - not a press, which would sweep -
  // and the chip is its own drag handle rather than a spot on the band.
  assert.match(APP, /axis\.addEventListener\("click", onAxisClick\)/);
  assert.match(APP, /function onAxisClick\(e\) \{[^}]*setMarker\(indexFromClientX\(e\.clientX\)\)/);
  assert.match(APP, /e\.target\.closest\("\.marker__date"\)/);
  assert.match(APP, /markerDate\.addEventListener\("pointerdown", onChipDown\)/);
});

/* --- the Marker's visibility --------------------------------------------- */

// The Marker's line is drawn only while its own view setting says so, and a
// hidden Marker keeps its index - and so every figure - exactly where it was.
// Pinned here because the suite has no DOM to draw one with.
test("a hidden Marker draws no line and still moves the reading", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // Drawn behind the setting; with it off nothing is appended at all, so no
  // line, no chip and no slider are left on screen to drag.
  assert.match(APP, /if \(markerVisible\) \{\s*tl\.appendChild\(drawMarker\(\)\);/);
  // Every write to the drawn element is guarded, so a move reaches updateFigures
  // without throwing over a node that is not there.
  assert.match(APP, /if \(marker\) \{\s*marker\.style\.setProperty\("--i", markerIndex\);/);
  assert.match(APP, /if \(markerDate\) \{\s*markerDate\.style\.setProperty\("--i", markerIndex\);/);
  // With no line on screen, the header band places no Marker either: nothing
  // invisible moves the date the totals are read at.
  assert.match(APP, /function onAxisClick\(e\) \{\s*if \(!markerVisible\) return;/);
});

/* --- the availability lines ---------------------------------------------- */

// Each row's availability line is drawn only while its own view setting says
// so, and hiding it hides a mark rather than a measurement: the row's height
// and its over-allocation band are drawn from the plan alone. Pinned here
// because the suite has no DOM to draw a row with.
test("a hidden availability line is not built, and no figure moves without it", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // Built behind the setting, so with it off no .ceiling element exists in the
  // row at all - not one drawn and hidden.
  assert.match(APP, /function drawRows\(\)[\s\S]*if \(availabilityLines\) \{\s*var ceiling = el\("span", "ceiling"\);/);
  // The one place the line is built: nothing else appends a .ceiling, so the
  // guard above is the whole of what the setting controls.
  assert.equal(APP.match(/el\("span", "ceiling"\)/g).length, 1);
  // The row's height is the view's own --row-h, set by the row height alone.
  assert.match(STYLE, /\.row \{[^}]*height: var\(--row-h\);/);
  assert.equal(/--row-h[^:]*:[^;]*availabilityLines/.test(APP), false);
  // The over-allocation hatch is measured from the record's constant base and
  // the stacking rule's own daily hatch spans, never from the drawn line.
  assert.match(APP, /entry\.hatch\.forEach\(function \(hs\) \{/);
  const hatch = APP.slice(APP.indexOf("var hatch = el(\"span\", \"blk__hatch\")"));
  assert.equal(hatch.slice(0, hatch.indexOf("b.appendChild(hatch)")).includes("availabilityLines"), false);
});

/* --- the assignment blocks ------------------------------------------------ */

// A row's blocks are drawn only while their own view setting says so, and
// hiding them hides drawing rather than work: every figure is read from the
// plan. The over-allocation hatch is a child of its block, so it goes with the
// blocks; the availability line is its own setting and stays independent.
// Pinned here because the suite has no DOM to draw a row with.
test("hidden assignments are not built, and no figure moves without them", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // Built behind the setting, so with it off no .blk element exists in any row
  // at all - not one drawn and hidden.
  assert.match(APP, /function drawRows\(\)[\s\S]*if \(assignmentsVisible\) \{\s*layoutPerson\(person, gridAssignments\)/);
  // The one place a block is made and the one place the loop calls it, so the
  // guard above is the whole of what the setting controls.
  assert.equal(APP.match(/function blockFor\(/g).length, 1);
  assert.equal(APP.match(/row\.appendChild\(blockFor\(entry\)\);/g).length, 1);
  // The hatch is built inside its block and appended to it: with no blocks
  // built there is no band left to mark, and no second guard to fall out of
  // step with this one.
  assert.equal(APP.match(/el\("span", "blk__hatch"\)/g).length, 1);
  const blockFor = APP.slice(APP.indexOf("function blockFor("), APP.indexOf("function drawBlockLabels("));
  assert.ok(blockFor.includes("b.appendChild(hatch)"), "the hatch must be its block's child");
  // The ceiling line is its own setting: the block guard never reaches it.
  const ceiling = APP.slice(APP.indexOf("if (availabilityLines) {"), APP.indexOf("var ceiling"));
  assert.equal(ceiling.includes("assignmentsVisible"), false);
  assert.equal(/if \(availabilityLines && assignmentsVisible\)/.test(APP), false);
  // Every figure is read from the plan, not from the drawn blocks: the People
  // column's assigned/available and the Marker's totals are the same either
  // way, so nothing in the figure pass can consult the setting.
  const figures = APP.slice(APP.indexOf("function updateFigures()"), APP.indexOf("function drawStack()"));
  assert.match(figures, /totalAt\(person, markerIndex\)/);
  assert.equal(figures.includes("assignmentsVisible"), false);
});

// No labels is a display setting for the label alone: both label nodes are
// still built but stay empty and hidden, their glyph included, while the block
// and its hover title stay - the tooltip naming the work in the full Both form.
test("No labels empties and hides both label nodes, and keeps the hover naming the work", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const blockFor = APP.slice(APP.indexOf("function blockFor("), APP.indexOf("function drawBlockLabels("));
  assert.match(blockFor, /var labelNone = blockLabelSetting === "none";/);
  assert.match(blockFor, /if \(marked && !labelNone\) tag\.appendChild\(adoMarkGlyph\(\)\);/);
  assert.match(blockFor, /tag\.appendChild\(document\.createTextNode\(labelNone \? "" : labelText\(title, a\.share\)\)\);/);
  assert.match(blockFor, /if \(marked && !labelNone\) outer\.appendChild\(adoMarkGlyph\(\)\);/);
  assert.match(blockFor, /b\.title = hoverText\(hoverLabel, a\.share,/);
  const labels = APP.slice(APP.indexOf("function drawBlockLabels("), APP.indexOf("// One pass a frame at most"));
  assert.match(labels, /r\.tag\.lastChild\.nodeValue = r\.inside \|\| \(r\.title \? labelText\(r\.title, r\.share\) : ""\);/);
  assert.match(labels, /if \(!r\.title\) \{\s*r\.outer\.lastChild\.nodeValue = "";\s*r\.outer\.style\.visibility = "hidden";\s*return;\s*\}/);
});

// The grid is where an Assignment is drawn, dragged, dropped and pasted, so
// with the blocks hidden every one of those gestures is refused with a message
// naming the setting rather than creating work in a row with nothing to show.
test("a hidden assignment grid refuses to create, and says why", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.match(APP, /function gridCreateRefusal\(person, project\) \{\s*if \(!assignmentsVisible\) return assignmentsHiddenRefusal\(\);/);
  // The draw on a row, the drop from the rail, the paste preview and the paste
  // itself all pass through it - no gesture creates work straight past it.
  ["function onBodyPointerDown(e) {", "function updatePastePreview() {", "function pasteAssignment(row, dayIdx) {"].forEach((head) => {
    const body = APP.slice(APP.indexOf(head), APP.indexOf(head) + 900);
    assert.ok(body.includes("gridCreateRefusal("), head + " must refuse before creating");
  });
  assert.equal(APP.match(/var refusal = gridCreateRefusal\(personById\[row\.personId\], project\);/g).length, 2);
});

/* --- the Grid dividers and the axis separators share the boundary --------- */

// The full-height Grid dividers sit on the true day boundary
// B = (i + n) * var(--day-w), the position the blocks and the weekend band use.
// The axis separator is an absolutely positioned 1px ink laid against the
// cell's padding edge. A right border on the cell - opaque or transparent -
// moves that edge one pixel left of B, because absolute positioning resolves
// against the padding edge rather than the border box, so the ink lands on
// B - 1 and reads a pixel off the divider. With no right border the padding
// edge is B and right: -1px hangs the ink onto B; the cell also keeps its full
// content width, so a centred day number keeps the cell's true centre.
const AX = STYLE.match(/\.ax\s*\{([^}]*)\}/);
const AX_AFTER = STYLE.match(/\.ax::after\s*\{([^}]*)\}/);

test("the axis separator ink lands on the Grid divider's boundary", () => {
  assert.ok(AX, "the .ax rule is missing");
  assert.ok(AX_AFTER, "the .ax::after rule is missing");
  // No right border on the cell or on .ax-day / .ax-week / .ax-month: any
  // such border would pull the ink a pixel left of the boundary.
  assert.equal(
    /\.ax(?![a-z])[^{}]*\{[^}]*border-right\s*:/.test(STYLE),
    false,
    "an axis cell still carries a right border"
  );
  const right = AX_AFTER[1].match(/right:\s*(-?[\d.]+)px\s*;/);
  const width = AX_AFTER[1].match(/width:\s*([\d.]+)px\s*;/);
  assert.ok(right, "the .ax::after rule has no right offset");
  assert.ok(width, "the .ax::after rule has no width");
  // The ink's left edge is B - right - width, so it sits on B when
  // -right - width is zero.
  assert.equal(-Number(right[1]) - Number(width[1]), 0);
});

/* --- the zoom day widths ------------------------------------------------- */

// The drawn width of one day per zoom, so a zoom cannot silently drift from
// the density the interface promises. Sprint is half the Week zoom's, so a
// 14-day sprint cell and a Week zoom's 7-day cell span the same width.
const ROOT_REM_PX = 16;

function dayWidthPx(zoom) {
  const rule = STYLE.match(new RegExp('\\[data-zoom="' + zoom + '"\\]\\s*\\{([^}]*)\\}'));
  assert.ok(rule, "no [data-zoom=\"" + zoom + "\"] rule");
  const value = rule[1].match(/--day-w:\s*([\d.]+)rem\s*;/);
  assert.ok(value, "[data-zoom=\"" + zoom + "\"] sets no rem --day-w");
  return Number(value[1]) * ROOT_REM_PX;
}

function sprintCellPx(days) {
  return dayWidthPx("sprint") * days;
}

test("the Sprint zoom's day is half the Week zoom's", () => {
  assert.equal(dayWidthPx("week"), 16);
  assert.equal(dayWidthPx("sprint"), 8);
});

test("a 14-day sprint cell equals a Week zoom's 7-day cell", () => {
  assert.equal(sprintCellPx(14), dayWidthPx("week") * 7);
});

/* --- the calendar bands keep their fill at every zoom -------------------- */

// The weekend band and the holiday band are the calendar's grey at Day, Week,
// Sprint and Month alike. Month is the dense level, not a retreat to a hairline:
// no zoom rule replaces their fill or gives them an edge instead.
const WEEKEND_BAND = STYLE.match(/\n\.weekend\s*\{([^}]*)\}/);
const HOLIDAY_BAND = STYLE.match(/\n\.holiday\s*\{([^}]*)\}/);
const HOLIDAY_HALF = STYLE.match(/\n\.holiday\.is-half\s*\{([^}]*)\}/);

test("the weekend band keeps its grey fill at every zoom", () => {
  assert.ok(WEEKEND_BAND, "the .weekend rule is missing");
  assert.equal(declaration(WEEKEND_BAND[1], "background").trim(), "var(--off)");
  assert.equal(/border-left/.test(WEEKEND_BAND[1]), false, ".weekend carries an edge");
  assert.equal(/\[data-zoom="[a-z]+"\][^{]*\.weekend\b/.test(STYLE), false,
    "a zoom override replaces the weekend band's fill");
});

test("the holiday band keeps its grey and striped fills at every zoom", () => {
  assert.ok(HOLIDAY_BAND, "the .holiday rule is missing");
  assert.ok(HOLIDAY_HALF, "the .holiday.is-half rule is missing");
  assert.equal(declaration(HOLIDAY_BAND[1], "background").trim(), "var(--off)");
  assert.equal(/border-left/.test(HOLIDAY_BAND[1]), false, ".holiday carries an edge");
  assert.match(HOLIDAY_HALF[1], /repeating-linear-gradient\(/);
  assert.equal(/border-left/.test(HOLIDAY_HALF[1]), false, ".holiday.is-half carries an edge");
  assert.equal(/\[data-zoom="[a-z]+"\][^{]*\.holiday\b/.test(STYLE), false,
    "a zoom override replaces the holiday band's fill");
});

/* --- the Filter control's fixed footprint -------------------------------- */

// The Look in button's summary text changes length with the scope, so its
// width is one constant and its text ellipsises rather than resizing the
// control. The whole rule is read from the stylesheet so the assertion tracks
// the real declaration.
const SCOPE = STYLE.match(/\.filter__scope\s*\{([^}]*)\}/);

test("the Look in button reserves one width and ellipsises a long summary", () => {
  assert.ok(SCOPE, "the .filter__scope rule is missing");
  const width = SCOPE[1].match(/width:\s*([^;]+);/);
  assert.ok(width, "the .filter__scope rule has no width");
  assert.equal(width[1].trim(), "var(--scope-w)");
  // A fixed width only holds if the button cannot grow or shrink as a flex
  // item, and ellipsis only reaches text that overflows a block container.
  assert.match(SCOPE[1], /flex:\s*0 0 auto/);
  assert.match(SCOPE[1], /display:\s*block/);
  assert.match(SCOPE[1], /overflow:\s*hidden/);
  assert.match(SCOPE[1], /text-overflow:\s*ellipsis/);
  assert.match(SCOPE[1], /white-space:\s*nowrap/);
  // The width is a token, so the scope selection has no way to change it.
  assert.match(STYLE, /--scope-w:\s*[^;]+;/);
});

// The Filter input has to hold the longest term a person types - `person tag:
// function: Business Analyst` (38 characters) - whole, without scrolling under
// the caret. Measured in 13px Archivo medium (the bar's --fs-data and --fw-ui),
// that sample is 225.13px of text; the input's 16rem box leaves 240px of
// editable text after its 8px side padding, about 15px of slack. A bar too
// narrow for its controls wraps them into extra rows instead of scrolling,
// hiding or widening the page.
const INPUT = STYLE.match(/\.filter__input\s*\{([^}]*)\}/);
const TOPBAR = STYLE.match(/\n\.topbar\s*\{([^}]*)\}/);
const SAMPLE_W = 225.13;

function remToPx(value) {
  const found = /^([0-9.]+)rem$/.exec(value);
  assert.ok(found, value + " is not a rem length");
  return Number(found[1]) * 16;
}

test("the Filter input holds a long typed term and the bar wraps instead of scrolling", () => {
  assert.ok(INPUT, "the .filter__input rule is missing");
  const box = remToPx(declaration(INPUT[1], "width"));
  assert.equal(declaration(INPUT[1], "padding"), "0 var(--sp-3)");
  const pad = 2 * remToPx(STYLE.match(/--sp-3:\s*([^;]+);/)[1]);
  const textArea = box - pad;
  assert.ok(textArea >= SAMPLE_W + 10,
    "the input offers " + textArea + "px of text for a " + SAMPLE_W + "px sample");
  assert.ok(textArea <= SAMPLE_W + 60,
    "the input was widened past the sample to " + textArea + "px of text for " + SAMPLE_W + "px");
  assert.ok(TOPBAR, "the .topbar rule is missing");
  assert.equal(declaration(TOPBAR[1], "flex-wrap"), "wrap",
    "the top bar does not wrap its controls into extra rows");
  assert.equal(declaration(TOPBAR[1], "overflow"), "visible",
    "the top bar clips or scrolls its controls instead of showing them all");
});

/* --- the Panels' bound to the viewport ----------------------------------- */

// A panel is fixed and used to grow with its body, so the Sprints panel's
// derived chain ran past the bottom of the window and its footer - where
// "Save cadence" and "Clear cadence" live - could not be reached at all. The
// bound lives on the shared .panel rule so it covers every panel, and the
// footer sticks to the panel's bottom while the body scrolls under it.
const PANEL = STYLE.match(/\.panel\s*\{([^}]*)\}/);
const PANEL_FOOT = STYLE.match(/\.panel__foot\s*\{([^}]*)\}/);

function declaration(rule, name) {
  // Comments inside the rule carry prose with colons and semicolons of their
  // own, so strip them before reading a declaration.
  const found = rule.replace(/\/\*[\s\S]*?\*\//g, "").match(new RegExp(name + ":\\s*([^;]+);"));
  assert.ok(found, name + " is missing from the rule");
  return found[1].replace(/\s+/g, " ").trim();
}

test("a panel is bounded to the viewport and scrolls its own content", () => {
  assert.ok(PANEL, "the .panel rule is missing");
  const maxHeight = declaration(PANEL[1], "max-height");
  assert.match(
    maxHeight,
    /^calc\(\s*100(?:dvh|vh)\s*-/,
    "the bound must be the viewport less the anchor margin, not " + maxHeight
  );
  // A viewport bound only holds the panel in place if its own content can
  // scroll rather than pushing the box taller.
  assert.equal(declaration(PANEL[1], "overflow-y"), "auto");
});

test("a panel's footer sticks to its bottom so its actions stay reachable", () => {
  assert.ok(PANEL_FOOT, "the .panel__foot rule is missing");
  assert.equal(declaration(PANEL_FOOT[1], "position"), "sticky");
  assert.equal(declaration(PANEL_FOOT[1], "bottom"), "0");
  // The footer paints its own bottom padding because the panel carries none,
  // so the scrolling body cannot show in a band below the actions.
  assert.equal(declaration(PANEL_FOOT[1], "padding-bottom"), "var(--sp-5)");
  assert.equal(declaration(PANEL[1], "padding"), "var(--sp-5) var(--sp-5) 0");
  // A panel stays capped to the window, so a narrow enough one leaves its
  // footer too little room for the presses it carries. The wrap is what keeps
  // the first press from being clipped out of the panel's left edge; that the
  // presses share one row at the edit dialogs' own width is measured in the
  // browser by panel-footer-measured.test.mjs, and the group and its one
  // alignment are pinned in panel-footer.test.mjs.
  assert.equal(declaration(PANEL_FOOT[1], "flex-wrap"), "wrap");
});

/* --- the raised panel surface, veil and settings drawer ------------------ */

// Every panel - an anchored record editor and a settings drawer alike - is a
// white raised surface over a dark veil, while the small popovers stay on the
// canvas they always had. The drawer's rules carry the approved geometry: one
// 12px inset from below the bar and from the right, content height capped at
// the space above the bottom inset, and the widths each panel already had.
const PANEL_LAYER = STYLE.match(/\.panel-layer\s*\{([^}]*)\}/);
const DRAWER = STYLE.match(/\.panel--drawer\s*\{([^}]*)\}/);

test("panels are a raised surface over a 30% ink veil, and small menus keep their canvas", () => {
  assert.ok(PANEL, "the .panel rule is missing");
  assert.ok(PANEL_LAYER, "the .panel-layer rule is missing");
  assert.ok(PANEL_FOOT, "the .panel__foot rule is missing");
  assert.match(STYLE, /--panel-surface:\s*#FFFFFF;/, "--panel-surface is not #FFFFFF");
  assert.equal(declaration(PANEL[1], "background"), "var(--panel-surface)");
  assert.equal(declaration(PANEL[1], "border"), "1px solid var(--rule-strong)");
  assert.equal(declaration(PANEL[1], "box-shadow"), "var(--panel-shadow)");
  assert.equal(declaration(PANEL_FOOT[1], "background"), "var(--panel-surface)");
  assert.equal(declaration(PANEL_LAYER[1], "background"), "var(--veil)");
  const veil = STYLE.match(/--veil:\s*([^;]+);/);
  assert.ok(veil, "--veil is not defined");
  assert.equal(veil[1].replace(/\s+/g, " ").trim(),
    "color-mix(in srgb, var(--ink) 30%, transparent)");
  const shadow = STYLE.match(/--panel-shadow:\s*([^;]+);/);
  assert.ok(shadow, "--panel-shadow is not defined");
  assert.equal(shadow[1].replace(/\s+/g, " ").trim(),
    "0 16px 40px -12px color-mix(in srgb, var(--ink) 30%, transparent), " +
    "0 2px 8px color-mix(in srgb, var(--ink) 12%, transparent)");
  // Small menus are not panels: the same canvas surface, rule-strong border and
  // no panel shadow or veil.
  for (const selector of [".options__menu", ".sort__menu", ".ado__links-menu", ".filter__scopes", ".filter__suggest", ".milestone-picker__popup"]) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rule = STYLE.match(new RegExp(escaped + "\\s*\\{([^}]*)\\}"));
    assert.ok(rule, selector + " is missing");
    assert.equal(declaration(rule[1], "background"), "var(--canvas)", selector + " lost its canvas surface");
    assert.equal(declaration(rule[1], "border"), "1px solid var(--rule-strong)", selector + " changed its border");
    assert.doesNotMatch(rule[1], /box-shadow/, selector + " gained a panel shadow");
  }
});

test("the settings drawer is an inset content-height sheet capped below the bar", () => {
  assert.ok(DRAWER, "the .panel--drawer rule is missing");
  assert.equal(declaration(DRAWER[1], "position"), "fixed");
  assert.equal(declaration(DRAWER[1], "height"), "auto");
  assert.equal(declaration(DRAWER[1], "top"), "calc(var(--bar-h) + var(--drawer-inset))");
  assert.equal(declaration(DRAWER[1], "right"), "var(--drawer-inset)");
  assert.equal(declaration(DRAWER[1], "bottom"), "auto");
  assert.equal(declaration(DRAWER[1], "left"), "auto");
  assert.equal(declaration(DRAWER[1], "max-width"), "calc(100vw - 2 * var(--drawer-inset))");
  assert.equal(declaration(DRAWER[1], "max-height"),
    "calc(100vh - var(--bar-h) - 2 * var(--drawer-inset))");
  assert.equal(declaration(DRAWER[1], "animation"), "drawer-in var(--dur) var(--ease)");
  assert.match(STYLE, /--drawer-inset:\s*var\(--sp-4\);/, "the drawer inset is not one token of --sp-4");
  assert.match(STYLE, /@keyframes drawer-in\s*\{[\s\S]*?translateX\(var\(--sp-4\)\)/);
  // Reduced motion is the stylesheet's existing rule for panel-in: durations go
  // to zero, which covers the drawer's entrance animation too.
  assert.match(STYLE, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration:\s*0\.001ms\s*!important/);
});

test("each panel keeps its own width", () => {
  const widths = {
    ".panel--holidays": "24rem",
    ".panel--sprints": "30rem",
    ".panel--tags": "26rem",
    ".panel--milestones": "26rem",
    ".panel--ado": "24rem",
    ".panel--ado-ops": "46rem",
    ".panel--planfile": "24rem",
    ".panel--help": "34rem"
  };
  for (const [selector, width] of Object.entries(widths)) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rule = STYLE.match(new RegExp(escaped + "\\s*\\{([^}]*)\\}"));
    assert.ok(rule, selector + " is missing");
    assert.equal(declaration(rule[1], "width"), width, selector + " changed its width");
  }
});

/* --- the absence bar's hatch ---------------------------------------------- */

// An absence is drawn hatched all over, distinctly from the over-allocation
// band's top strip, so the two treatments cannot be confused on the grid.
const ABSENCE_HATCH = STYLE.match(/\.blk\.is-absence::before\s*\{([^}]*)\}/);
const OVER_HATCH = STYLE.match(/\.blk__hatch\s*\{([^}]*)\}/);

test("an absence block is hatched all over, not with the over-allocation band", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.ok(ABSENCE_HATCH, "the .blk.is-absence::before rule is missing");
  assert.ok(OVER_HATCH, "the .blk__hatch rule is missing");
  // The absence hatch covers the whole block and follows a repeating gradient.
  assert.match(ABSENCE_HATCH[1], /inset:\s*0/);
  assert.match(ABSENCE_HATCH[1], /repeating-linear-gradient/);
  assert.doesNotMatch(ABSENCE_HATCH[1], /height:\s*var\(--hatch-px\)/);
  // The over-allocation band is only the top strip, in --signal.
  assert.match(OVER_HATCH[1], /height:\s*var\(--hatch-px\)/);
  assert.match(OVER_HATCH[1], /var\(--signal\)/);
  // The class comes from the Project's own absence mark, and the block's label
  // is still read from the fill, so the hatch and the label agree.
  const STACK = fs.readFileSync(path.join(PUBLIC, "lib", "row-stack.mjs"), "utf8");
  assert.match(STACK, /record\.project\.absence/);
  assert.match(APP, /is-absence/);
});

/* --- the hollow untagged block ------------------------------------------- */

// The hollow treatment: once a block key is chosen, a block with no colour
// from it draws as an unfilled cell. The border is a 1px inset shadow on the
// block itself, so it is drawn inside the box and the block's width (the
// zoom's day width) and height (the row height) are untouched - an ordinary
// border would add to both. The shadow's ink is the mid --ink-soft, darker
// than the pale --rule of the grid dividers, so the two cannot be mistaken.
const HOLLOW = STYLE.match(/\.blk\.is-hollow\s*\{([^}]*)\}/);
const HOLLOW_HOVER = STYLE.match(/\.blk\.is-hollow:hover,\s*\.blk\.is-hollow:focus-visible\s*\{([^}]*)\}/);

test("a hollow block is unfilled and bordered inside its own box", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.ok(HOLLOW, "the .blk.is-hollow rule is missing");
  const rule = HOLLOW[1].replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(declaration(HOLLOW[1], "background"), "transparent");
  // The only edge is an inset shadow: drawn inside the box, and named as such.
  const shadow = declaration(HOLLOW[1], "box-shadow");
  assert.match(shadow, /inset/);
  assert.match(shadow, /0 0 0 1px/);
  // Nothing here adds to the block's size: no border, width or height.
  assert.doesNotMatch(rule, /(^|[;\s])border\s*:/);
  assert.doesNotMatch(rule, /(^|[;\s])border-width\s*:/);
  assert.doesNotMatch(rule, /(^|[;\s])width\s*:/);
  assert.doesNotMatch(rule, /(^|[;\s])height\s*:/);
  // The edge reads apart from the grid's own dividers.
  assert.doesNotMatch(shadow, /var\(--rule\)/);
  assert.doesNotMatch(shadow, /var\(--rule-strong\)/);
  assert.match(shadow, /var\(--ink-soft\)/);
  assert.match(STYLE, /--ink-soft:\s*#[0-9a-fA-F]{6};/);
  // The hover, which fills a coloured block, cannot fill a hollow one; it
  // lifts with a faint tint that leaves the border standing.
  assert.ok(HOLLOW_HOVER, "the hollow hover rule is missing");
  assert.match(declaration(HOLLOW_HOVER[1], "background"), /transparent/);
  // The state comes from the shared rule and the label takes the ink it hands
  // back: the deep ink for a hollow block and for an absence alike.
  assert.match(APP, /blockDraw\(/);
  assert.match(APP, /draw\.hollow \? " is-hollow" : ""/);
  assert.match(APP, /--block-label", draw\.ink/);
});

// An absence keeps its hatch, and the grey fill it draws carries the deep ink:
// the shared rule never calls an absence hollow, so the two treatments no
// longer compose on one block. Pinned in tags.test.mjs.
test("an absence keeps its hatch on the calendar grey, never hollow", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.ok(ABSENCE_HATCH, "the .blk.is-absence::before rule is missing");
  assert.match(ABSENCE_HATCH[1], /var\(--block-label\)/);
  // The rule that overrides the fill and the ink is the shared one, called
  // with the absence flag, and the block still wears its absence class.
  assert.match(APP, /blockDraw\([\s\S]*?absence, tagKeyMap/);
  assert.match(APP, /\(absence \? " is-absence" : ""\)/);
});

/* --- the absence and holiday check marks --------------------------------- */

// The Absence checkbox and the holiday radios were on the browser's own blue
// accent and the dark-red signal respectively. Both now read the same quiet
// ink as the bar's controls, and the checkbox sits at the left of its row's
// control column rather than stretching across it like a text field.
const ABSENCE_CHECK = STYLE.match(/\.form input\[type="checkbox"\]\s*\{([^}]*)\}/);
const HOLIDAY_RADIO = STYLE.match(
  /\.holiday-group \.holiday-row__kind input\[type="radio"\]\s*\{([^}]*)\}/
);

test("the absence and holiday marks read the app's ink, not the signal", () => {
  assert.ok(ABSENCE_CHECK, 'the .form input[type="checkbox"] rule is missing');
  assert.ok(HOLIDAY_RADIO, "the holiday radio rule is missing");
  assert.equal(declaration(ABSENCE_CHECK[1], "accent-color"), "var(--ink)");
  assert.equal(declaration(HOLIDAY_RADIO[1], "accent-color"), "var(--ink)");
  // A stretched grid item centres the native mark in the row; the checkbox
  // keeps its own size and starts at the control column's left edge.
  assert.equal(declaration(ABSENCE_CHECK[1], "width"), "auto");
  assert.equal(declaration(ABSENCE_CHECK[1], "justify-self"), "start");
});

/* --- the report's two totals --------------------------------------------- */

// The Total row is marked with the title weight and a stronger rule above it.
// The Total column carries the weight alone: the owner reads a leading rule as
// a hard edge he does not want, so the rule is gone and the weight is the mark.
// Lifted from the stylesheet so the test tracks the rules rather than a copy of
// them.
const TOTAL_ROW = STYLE.match(/\.report-row--total td\s*\{([^}]*)\}/);
const TOTAL_COLUMN = STYLE.match(/\.report-table \.report-table__total\s*\{([^}]*)\}/);

test("the Total column keeps the Total row's weight and draws no rule of its own", () => {
  assert.ok(TOTAL_ROW, "the .report-row--total rule is missing");
  assert.ok(TOTAL_COLUMN, "the .report-table__total rule is missing");
  // The same weight, from the same token as the row.
  assert.equal(declaration(TOTAL_ROW[1], "font-weight"), "var(--fw-title)");
  assert.equal(declaration(TOTAL_COLUMN[1], "font-weight"), declaration(TOTAL_ROW[1], "font-weight"));
  // The row keeps its own stronger rule above it; the column takes no rule at
  // all, vertical or otherwise, so nothing draws a divider before its cells.
  assert.equal(declaration(TOTAL_ROW[1], "border-top"), "var(--base) solid var(--rule-strong)");
  assert.doesNotMatch(TOTAL_COLUMN[1], /border(-(top|right|bottom|left))?\s*:/,
    "the Total column still draws a rule");
  // The weight is the column's whole mark.
  const marks = TOTAL_COLUMN[1].replace(/\/\*[\s\S]*?\*\//g, "")
    .split(";").map((d) => d.trim()).filter(Boolean);
  assert.deepEqual(marks, ["font-weight: var(--fw-title)"]);
});

// A collapsed border between two cells is resolved in favour of the topmost
// cell's, so the pale rule under the row above outbid the Total row's own strong
// top rule of the same width and the stronger ink never reached the screen. The
// row above yields that edge and the Total row's rule is the one drawn.
const YIELDING_ROW = STYLE.match(
  /\.report-table tbody tr:has\(\+ \.report-row--total\) td\s*\{([^}]*)\}/
);

test("the row above the Total row yields its rule so the strong one paints", () => {
  assert.ok(YIELDING_ROW, "the rule above the Total row is not yielded");
  assert.equal(declaration(YIELDING_ROW[1], "border-bottom"), "none");
  // The edge still exists: it is the Total row's own stronger rule.
  assert.equal(declaration(TOTAL_ROW[1], "border-top"), "var(--base) solid var(--rule-strong)");
});

// The table's own cell rule sets text-align: left, and a bare
// `.report-table__num` cannot outrank `.report-table td`: the figures stayed
// left-aligned and ragged while the cells stretched. Naming the table in the
// selector is what holds their right edge.
const NUM_CELL = STYLE.match(/\.report-table \.report-table__num\s*\{([^}]*)\}/);

test("the figures hold their right edge against the table's left alignment", () => {
  assert.ok(NUM_CELL, "the numeric cell rule no longer names .report-table");
  assert.equal(declaration(NUM_CELL[1], "text-align"), "right");
  // The left alignment it must outrank is still the table's default.
  const CELLS = STYLE.match(/\.report-table th,\n\.report-table td \{([^}]*)\}/);
  assert.ok(CELLS, "the shared cell rule is missing");
  assert.equal(declaration(CELLS[1], "text-align"), "left");
});

/* --- the by-tag chips' one fill, in both palette schemes ------------------ */

// Every selected chip fills with the app's ink, so the label has one fill to
// read against and the swatch is the only thing carrying a tag's colour. Three
// of the paired colours sit under 3:1 against that ink, the darkest barely off
// it, so the dot wears a hairline of the paper instead of losing its colour.
// The values are lifted from the stylesheet so the test tracks the rules.
const CHIP_ON = STYLE.match(/\.report-tag--choice\[data-state="on"\]\s*\{([^}]*)\}/);
const CHIP_OFF = STYLE.match(/\.report-tag--choice\s*\{([^}]*)\}/);
const CHIP_SWATCH = STYLE.match(/\.report-tag--choice\[data-state="on"\] \.report-tag__swatch\s*\{([^}]*)\}/);

function tokenHex(name) {
  const value = STYLE.match(new RegExp(name + ":\\s*(#[0-9A-Fa-f]{6});"));
  assert.ok(value, name + " is not a hex token");
  return value[1];
}

test("a selected chip's label reads on the one fill, in both palette schemes", () => {
  assert.ok(CHIP_ON, "the selected chip has no rule");
  assert.ok(CHIP_OFF, "the resting chip has no rule");
  const ink = tokenHex("--ink");
  const paper = tokenHex("--canvas");
  // One fill for every chip, so the label reads at the same ratio whatever
  // colour the tag has, and holds well past the floor the blocks hold.
  const paints = CHIP_ON[1].replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(paints, /background: var\(--ink\);/);
  assert.match(paints, /border-color: var\(--ink\);/);
  assert.match(paints, /(?:^|[;\s])color: var\(--canvas\);/);
  assert.ok(contrast(ink, paper) >= 4.5,
    "a label on the chip's fill reads at " + contrast(ink, paper).toFixed(2));
  // Nothing sets a fill per tag any more, and no third state is styled: the
  // selection is the same mark on every chip.
  assert.equal(/--tag-fill|--tag-ink|--mix-half/.test(STYLE), false,
    "a per-tag fill or its half mix is still styled");
});

test("a selected chip's swatch keeps its colour, ringed where it would vanish", () => {
  assert.ok(CHIP_SWATCH, "the selected chip's swatch has no rule");
  const ink = tokenHex("--ink");
  const paints = CHIP_SWATCH[1].replace(/\/\*[\s\S]*?\*\//g, "");
  // The dot keeps naming the tag's colour: the rule neither repaints it nor
  // tints it, and only adds the hairline that separates it from the fill.
  assert.equal(/background|opacity|filter/.test(paints), false,
    "a selected chip still repaints or dims its swatch");
  assert.equal(declaration(paints, "box-shadow"), "0 0 0 var(--base) var(--canvas)");
  // Why it is there, measured: the paired scheme carries colours that no longer
  // separate from the ink, the Set3 scheme carries none.
  const vanishing = (hexes) => hexes.filter((hex) => contrast(hex, ink) < 3);
  assert.deepEqual(vanishing(PALETTES.paired), ["#1f78b4", "#e31a1c", "#6a3d9a"]);
  assert.deepEqual(vanishing(PALETTES.set3), []);
  // Every dot is ringed in the paper, so every one of them reads by shape even
  // where its colour is the fill's own darkness.
  assert.ok(contrast(tokenHex("--canvas"), ink) >= 4.5,
    "the ring reads at " + contrast(tokenHex("--canvas"), ink).toFixed(2));
});

/* --- the capacity band and the chart's ruler ------------------------------ */

// The chart's marks, the ruler's sweep and the readout's paper, lifted from the
// stylesheet so the tests track what the browser is handed.
const CHART_BAND = STYLE.match(/\.report-chart__band\s*\{([^}]*)\}/);
const CHART_CAP = STYLE.match(/(^|\n)\.report-chart__cap\s*\{([^}]*)\}/);
const CHART_ALLOC = STYLE.match(/(^|\n)\.report-chart__alloc\s*\{([^}]*)\}/);
const CHART_RULE = STYLE.match(/\.report-chart__rule\s*\{([^}]*)\}/);
const CHART_BOX = STYLE.match(/\.report-chart__readout-box\s*\{([^}]*)\}/);
const CHART_WORDS = STYLE.match(/\.report-chart__readout-text\s*\{([^}]*)\}/);
const CHART_ALLOC_BAND = STYLE.match(/(^|\n)\.report-chart__alloc-band\s*\{([^}]*)\}/);
const CHART_OVER = STYLE.match(/(^|\n)\.report-chart__over\s*\{([^}]*)\}/);
const CHART_HATCH_FILL = STYLE.match(/(^|\n)\.report-chart__hatch-fill\s*\{([^}]*)\}/);
const CHART_HATCH_LINE = STYLE.match(/(^|\n)\.report-chart__hatch-line\s*\{([^}]*)\}/);
const CHART_HIDDEN = STYLE.match(/\.report-chart__rule,\s*\.report-chart__readout\s*\{([^}]*)\}/);
const CHART_SHOWN = STYLE.match(
  /\.report-chart\.is-reading \.report-chart__rule,\s*\.report-chart\.is-reading \.report-chart__readout\s*\{([^}]*)\}/
);
const CHART_FOCUS = STYLE.match(/\.report-chart:focus-visible\s*\{([^}]*)\}/);
const CHART_LIVE = STYLE.match(/\.report-chart__live\s*\{([^}]*)\}/);
const LEGEND_INK = STYLE.match(/\.report-area__swatch--ink\s*\{([^}]*)\}/);
const LEGEND_BAND = STYLE.match(/\.report-area__swatch--band\s*\{([^}]*)\}/);

test("capacity is a quiet roof band, allocation a line over a soft area, and over-allocation a signal hatch", () => {
  assert.ok(CHART_BAND, "the capacity band has no rule");
  assert.ok(CHART_CAP, "the capacity edge has no rule");
  assert.ok(CHART_ALLOC, "the allocation line has no rule");
  assert.ok(CHART_ALLOC_BAND, "the allocation's soft area has no rule");
  assert.ok(CHART_OVER, "the over-allocation mark has no rule");
  assert.ok(CHART_HATCH_FILL && CHART_HATCH_LINE, "the over-allocation hatch has no rule");
  // No dashed stroke remains and neither series carries dot markers: the chart
  // speaks in the area-chart language rather than the old line chart's.
  assert.equal(/stroke-dasharray/.test(STYLE), false, "a dashed stroke remains");
  [CHART_BAND[1], CHART_CAP[2], CHART_ALLOC[2], CHART_ALLOC_BAND[2]].forEach((rule) => {
    assert.doesNotMatch(rule, /dash/, "a chart mark is still dashed");
  });
  assert.equal(/report-chart__dot-(cap|alloc)/.test(STYLE), false, "a chart series still has dot markers");
  // The capacity is the quiet roof: a neutral band under a soft solid edge.
  assert.equal(declaration(CHART_BAND[1], "fill"), "var(--off)");
  assert.equal(declaration(CHART_CAP[2], "fill"), "none");
  assert.equal(declaration(CHART_CAP[2], "stroke"), "var(--ink-soft)");
  assert.equal(declaration(CHART_CAP[2], "stroke-linejoin"), "round");
  // The allocation is a clear line at the heavier weight over a soft ink area.
  assert.equal(declaration(CHART_ALLOC[2], "stroke"), "var(--ink)");
  assert.match(CHART_ALLOC_BAND[2], /^\s*fill:\s*color-mix\(in srgb, var\(--ink\) 10%, transparent\);\s*$/);
  const capWidth = Number(declaration(CHART_CAP[2], "stroke-width"));
  const allocWidth = Number(declaration(CHART_ALLOC[2], "stroke-width"));
  assert.ok(capWidth > 0 && capWidth < allocWidth,
    "the capacity edge is " + capWidth + " and the allocation line " + allocWidth);
  // Anything past the roof wears the signal treatment: a hatch of signal lines
  // over a soft signal wash.
  assert.equal(declaration(CHART_OVER[2], "stroke"), "var(--signal)");
  assert.equal(declaration(CHART_HATCH_FILL[2], "fill"), "var(--signal)");
  assert.equal(declaration(CHART_HATCH_LINE[2], "stroke"), "var(--signal)");
});

test("the band's one fixed neutral is the same under both palette schemes", () => {
  // Palette independence is structural: the band reads only --off, and --off
  // lives on :root while the two palette blocks change nothing but --proj-*.
  assert.doesNotMatch(CHART_BAND[1], /--proj-/);
  assert.doesNotMatch(CHART_CAP[2], /--proj-/);
  const blocks = [...STYLE.matchAll(/\[data-palette="([a-z0-9]+)"\]\s*\{([^}]*)\}/g)];
  assert.deepEqual(blocks.map((m) => m[1]).sort(), Object.keys(PALETTES).sort(),
    "the stylesheet no longer styles both palette schemes");
  for (const block of blocks) {
    assert.doesNotMatch(block[2], /--off\s*:/, block[1] + " redefines the band's fill");
    assert.match(block[2], /--proj-0:/, block[1] + " no longer sets the project fills");
  }
});

test("the band is quiet on the paper and costs the ink nothing", () => {
  const ink = tokenHex("--ink");
  const canvas = tokenHex("--canvas");
  const off = tokenHex("--off");
  const signal = tokenHex("--signal");
  assert.equal(declaration(CHART_BAND[1], "fill"), "var(--off)");
  // The allocation's ink - the line and its soft area - reads at the same
  // strength on the band as on the paper: nothing is lost to the fill.
  assert.ok(contrast(ink, off) >= 4.5,
    "the allocation's ink reads at " + contrast(ink, off).toFixed(2) + " on the band");
  assert.ok(contrast(ink, off) >= contrast(ink, canvas) * 0.9,
    "the band costs the ink more than a tenth of its contrast");
  // And the band is a step off the paper rather than a second figure: it reads
  // as background, so the eye lands on the line.
  const step = contrast(off, canvas);
  assert.ok(step >= 1.05 && step <= 1.25, "the band's step is " + step.toFixed(3));
  // Its own quiet edge is legible over that fill, and the signal the
  // over-allocation hatch uses reads over it too.
  assert.ok(contrast(tokenHex("--ink-soft"), off) >= 3,
    "the capacity's edge reads at " + contrast(tokenHex("--ink-soft"), off).toFixed(2) + " on its band");
  assert.ok(contrast(signal, off) >= 3,
    "the over-allocation hatch reads at " + contrast(signal, off).toFixed(2) + " on its band");
});

test("the ruler and its readout are put away until the chart is read", () => {
  assert.ok(CHART_HIDDEN, "the ruler has no resting rule");
  assert.ok(CHART_SHOWN, "the ruler has no reading rule");
  assert.equal(declaration(CHART_HIDDEN[1], "display"), "none");
  assert.equal(declaration(CHART_SHOWN[1], "display"), "block");
  // The words read over a paper box, so the bucket being read is never lost
  // under the lines it crosses; the ruler itself reads over the band.
  assert.ok(CHART_BOX, "the readout has no paper");
  assert.ok(CHART_WORDS, "the readout has no type");
  assert.ok(CHART_RULE, "the ruler has no rule");
  assert.equal(declaration(CHART_BOX[1], "fill"), "var(--canvas)");
  assert.equal(declaration(CHART_WORDS[1], "fill"), "var(--ink)");
  assert.equal(declaration(CHART_RULE[1], "stroke"), "var(--ink-soft)");
  assert.ok(contrast(tokenHex("--ink-soft"), tokenHex("--off")) >= 3,
    "the ruler reads at " + contrast(tokenHex("--ink-soft"), tokenHex("--off")).toFixed(2) + " on the band");
});

test("the chart's focus is drawn, and its readout is announced off screen", () => {
  assert.ok(CHART_FOCUS, "the chart has no focus rule");
  assert.equal(declaration(CHART_FOCUS[1], "outline"), "2px solid var(--ink)");
  assert.equal(declaration(CHART_FOCUS[1], "outline-offset"), "2px");
  // The live region takes no room and draws nothing, but stays in the
  // accessibility tree: announced, never seen.
  assert.ok(CHART_LIVE, "the readout has no live region rule");
  assert.equal(declaration(CHART_LIVE[1], "position"), "absolute");
  assert.equal(declaration(CHART_LIVE[1], "overflow"), "hidden");
  assert.equal(declaration(CHART_LIVE[1], "clip-path"), "inset(50%)");
});

test("the legend's allocation and capacity swatches draw the line and the quiet band, not a dash", () => {
  assert.ok(LEGEND_INK, "the allocation swatch has no rule");
  assert.ok(LEGEND_BAND, "the capacity swatch has no rule");
  assert.equal(declaration(LEGEND_INK[1], "background"), "var(--ink)");
  assert.equal(declaration(LEGEND_BAND[1], "background"), "var(--off)");
  assert.equal(declaration(LEGEND_BAND[1], "border-top"), "1.5px solid var(--ink-soft)");
  assert.doesNotMatch(LEGEND_BAND[1], /dash/);
});

/* --- the milestone rules and the grid's other overlays --------------------- */

// The milestone rules are drawn the way the weekend band and the Grid dividers
// are: a sibling layer inside the grid, at the same stacking level, each rule
// an absolutely positioned line on the date's own day boundary. These
// assertions pin that, and the axis band the dates are named in, so the rules
// cannot drift onto a layer or a geometry of their own.
const MILESTONE_RULES = STYLE.match(/\.milestone-rules\s*\{([^}]*)\}/);
const MILESTONE_RULE = STYLE.match(/\.milestone-rule\s*\{([^}]*)\}/);
const MILESTONE_TICK = STYLE.match(/\.ax-milestone::before\s*\{([^}]*)\}/);
const MILESTONE_BAND = STYLE.match(/\.axis__milestones\s*\{([^}]*)\}/);
const GRID_RULES = STYLE.match(/\.rules\s*\{([^}]*)\}/);
const DIVIDER_RULE = STYLE.match(/\.rule\s*\{([^}]*)\}/);

test("the milestone rules sit on the rows at the Grid dividers' own level", () => {
  assert.ok(MILESTONE_RULES, "the .milestone-rules rule is missing");
  assert.ok(GRID_RULES, "the .rules rule is missing");
  ["grid-column", "grid-row", "position", "z-index"].forEach((name) => {
    assert.equal(
      declaration(MILESTONE_RULES[1], name),
      declaration(GRID_RULES[1], name),
      "the milestone layer's " + name + " must match the Grid dividers'"
    );
  });
  assert.equal(declaration(MILESTONE_RULES[1], "pointer-events"), "none");
});

test("a milestone rule is a two-pixel line on the date's own day boundary, in its colour", () => {
  assert.ok(MILESTONE_RULE, "the .milestone-rule rule is missing");
  assert.ok(DIVIDER_RULE, "the .rule rule is missing");
  // The same column a Grid divider sits on: the day's own left edge.
  assert.equal(declaration(MILESTONE_RULE[1], "left"), declaration(DIVIDER_RULE[1], "left"));
  // Wide enough to read over an assignment it crosses, and fully opaque: a
  // block never shows through the rule.
  assert.equal(declaration(MILESTONE_RULE[1], "width"), "2px");
  const opacity = MILESTONE_RULE[1].match(/opacity:\s*([^;]+);/);
  assert.ok(!opacity || opacity[1].trim() === "1", "the rule is drawn at less than full opacity");
  assert.equal(declaration(MILESTONE_RULE[1], "background"), "var(--milestone)");
});

test("the rules paint over the blocks, and the marker paints over the rules", () => {
  const app = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const dividers = app.indexOf("if (rules) tl.appendChild(rules);");
  const rows = app.indexOf("tl.appendChild(rows.body);");
  const over = app.indexOf("if (milestoneOverlay) tl.appendChild(milestoneOverlay);");
  const marker = app.indexOf("tl.appendChild(drawMarker());");
  assert.ok(dividers >= 0 && rows >= 0 && over >= 0 && marker >= 0, "the draw order is not in the source");
  // A divider stays behind the blocks; the milestone rules follow the rows.
  assert.ok(dividers < rows, "the Grid dividers are drawn over the blocks");
  assert.ok(rows < over, "the milestone rules are still drawn under the blocks");
  assert.ok(over < marker, "the milestone rules are drawn after the marker");
  // The marker keeps its own higher layer, so the rule cannot cover it.
  const markerLayer = STYLE.match(/\n\.marker-layer\s*\{([^}]*)\}/);
  assert.ok(markerLayer, "the .marker-layer rule is missing");
  assert.ok(
    Number(declaration(markerLayer[1], "z-index")) > Number(declaration(MILESTONE_RULES[1], "z-index")),
    "the marker is not painted above the milestone rules"
  );
});

test("the milestone date field is sized like a holiday row's", () => {
  const dateField = STYLE.match(/\.panel--milestones \.form input\[type="date"\]\s*\{([^}]*)\}/);
  const holidayRow = STYLE.match(/\n\.holiday-row\s*\{([^}]*)\}/);
  const holidayInput = STYLE.match(/\.holiday-group input,\s*\.holiday-group select\s*\{([^}]*)\}/);
  assert.ok(dateField, "the milestone date field's rule is missing");
  assert.ok(holidayRow, "the .holiday-row rule is missing");
  assert.ok(holidayInput, "the holiday field's rule is missing");
  // The holiday row gives its date the first grid column; the milestone's own
  // field takes that same width rather than stretching the form's column.
  assert.equal(declaration(holidayRow[1], "grid-template-columns").split(" ")[0], "8.5rem");
  assert.equal(declaration(dateField[1], "width"), "8.5rem");
  // The padding is the holiday field's, so the two controls stand the same
  // height and put the native date in the same place.
  assert.equal(declaration(dateField[1], "padding"), declaration(holidayInput[1], "padding"));
  assert.equal(declaration(dateField[1], "min-width"), declaration(holidayInput[1], "min-width"));
});

test("the chart's milestone rule is a hairline in the milestone's own colour", () => {
  const rule = STYLE.match(/\n\.report-chart__milestone\s*\{([^}]*)\}/);
  assert.ok(rule, "the .report-chart__milestone rule is missing");
  // The palette slot arrives as the same token the grid's rules and axis band
  // wear, so a milestone is one colour on both surfaces.
  assert.equal(declaration(rule[1], "stroke"), "var(--milestone)");
  // A hairline, like the grid's own rule and the chart's grid: an annotation
  // beside the figures rather than one of them, and never dashed.
  assert.equal(Number(declaration(rule[1], "stroke-width")), 1);
  assert.doesNotMatch(rule[1], /dash/);
});

test("the milestone tick is the row rule's own two pixels, on the same edge", () => {
  assert.ok(MILESTONE_TICK, "the .ax-milestone::before rule is missing");
  // A slot is positioned at its own date, as a rule is, and carries the tick on
  // that same edge, where the rule through the rows sits.
  assert.equal(declaration(MILESTONE_TICK[1], "left"), "0");
  assert.equal(declaration(MILESTONE_TICK[1], "background"), "var(--milestone)");
  // One stroke from the band into the rows: the tick is as wide as the rule, so
  // the line cannot step narrow where the header meets the rows.
  assert.equal(
    declaration(MILESTONE_TICK[1], "width"),
    declaration(MILESTONE_RULE[1], "width"),
    "the band tick and the row rule must be drawn at one width"
  );
  assert.equal(declaration(MILESTONE_TICK[1], "width"), "2px");
  // And on the rule's own column: the slot's left edge is the date's day
  // boundary, which is where the rule is laid, so tick and rule share an x.
  const slot = STYLE.match(/\.ax-milestone\s*\{([^}]*)\}/);
  assert.ok(slot, "the .ax-milestone rule is missing");
  assert.equal(declaration(slot[1], "left"), declaration(MILESTONE_RULE[1], "left"));
});

// A length in the stylesheet, as pixels: the root's own 16px rem, so a token
// written in rem and a hairline written in px can be compared as numbers.
function px(text) {
  const value = String(text || "").trim();
  const pxMatch = value.match(/^(-?[\d.]+)px$/);
  if (pxMatch) return Number(pxMatch[1]);
  const remMatch = value.match(/^(-?[\d.]+)rem$/);
  if (remMatch) return Number(remMatch[1]) * ROOT_REM_PX;
  const token = value.match(/^var\((--[a-z0-9-]+)\)$/);
  if (token) {
    const declared = STYLE.match(new RegExp(token[1] + ":\\s*(-?[\\d.]+(?:px|rem))\\s*;"));
    assert.ok(declared, "the " + token[1] + " token is not declared as a length");
    return px(declared[1]);
  }
  const computed = value.match(/^calc\(\s*(-?[\d.]+)px\s*([+-])?\s*(-?[\d.]+)px\s*\)$/);
  if (computed) {
    return computed[2] === "-" ? Number(computed[1]) - Number(computed[3]) : Number(computed[1]);
  }
  assert.fail("not a length: " + value);
}

test("the name beside a tick still starts clear of it, at every Grid spacing", () => {
  const slot = STYLE.match(/\.ax-milestone\s*\{([^}]*)\}/);
  assert.ok(slot, "the .ax-milestone rule is missing");
  const tick = px(declaration(MILESTONE_TICK[1], "width"));
  // The label starts at the slot's own padding, which is the room the tick takes
  // off it; app.js hands that same inset to the fit rule.
  const inset = px(declaration(slot[1], "padding-left"));
  assert.ok(inset > tick, "the tick runs into the name beside it: " + tick + "px tick in " + inset + "px of inset");
  // And the tick stays inside the narrowest day the Grid spacing allows, so it
  // never spills into the next date's slot.
  assert.ok(tick <= GRID_SPACING_MIN, "the tick is wider than the narrowest day: " + tick + "px");
});

test("a crowded Month zoom cuts the name rather than overlapping the next date", () => {
  const slot = STYLE.match(/\.ax-milestone\s*\{([^}]*)\}/);
  assert.ok(slot, "the .ax-milestone rule is missing");
  const inset = px(declaration(slot[1], "padding-left"));
  const marks = [
    { date: "2026-11-01", i: 0, name: "Launch", colour: 0, count: 1 },
    { date: "2026-11-08", i: 7, name: "Cutover", colour: 0, count: 1 }
  ];
  // Six pixels a character, as the milestones tests measure; the widths the
  // interface draws are the stylesheet's own, so this follows a spacing change.
  const widthOf = (text) => text.length * 6;
  const slotsAt = (zoom) => milestoneAxisSlots(marks,
    { dayWidth: dayWidthPx(zoom), dayCount: 30, inset, widthOf });
  // Month's five-pixel days leave the first date a week's 31 pixels beside the
  // tick: too narrow for the date, so the name alone is cut to fit. The last
  // date has the rest of the period and is named in full.
  const month = slotsAt("month");
  assert.deepEqual(month.map((s) => s.labelled), [true, true]);
  assert.deepEqual(month.map((s) => s.room), [31, 111]);
  assert.equal(month[0].label, "Laun\u2026");
  assert.equal(month[1].label, "Cutover" + " \u00b7 " + "8 Nov");
  // Day's forty-four do fit them, and every drawn name ends inside its own slot:
  // its inset plus its text is never past the next date's left edge.
  const dayWidth = px((STYLE.match(/:root\s*\{[^}]*--day-w:\s*([^;]+);/) || [])[1]);
  assert.equal(dayWidth, 44);
  const day = milestoneAxisSlots(marks, { dayWidth, dayCount: 30, inset, widthOf });
  assert.deepEqual(day.map((s) => s.labelled), [true, true]);
  [month, day].forEach((slots, n) => {
    const width = n === 0 ? dayWidthPx("month") : dayWidth;
    slots.forEach((s, k) => {
      const end = slots[k + 1] ? slots[k + 1].mark.i : 30;
      const right = s.mark.i * width + inset + widthOf(s.label);
      assert.ok(right <= end * width,
        "the name at " + s.mark.date + " reaches into the next date's slot");
    });
  });
});

test("a milestone slot is laid at its date rather than packed beside the last one", () => {
  const slot = STYLE.match(/\.ax-milestone\s*\{([^}]*)\}/);
  assert.ok(slot, "the .ax-milestone rule is missing");
  assert.equal(declaration(slot[1], "position"), "absolute");
  assert.equal(declaration(slot[1], "left"), "calc(var(--i) * var(--day-w))");
  // The band keeps the axis' own width, so its rule runs the whole way whether
  // it holds one date or none.
  assert.equal(declaration(MILESTONE_BAND[1], "width"), "calc(var(--days) * var(--day-w))");
});

test("a date with no room even for a cut keeps its tick and hides only its empty label", () => {
  assert.match(STYLE, /\.ax-milestone\.is-tick\s+\.ax-milestone__label:empty\s*\{[^}]*display:\s*none/);
});

test("the milestone band grows the axis rather than overhanging the rows", () => {
  assert.ok(MILESTONE_BAND, "the .axis__milestones rule is missing");
  assert.equal(declaration(MILESTONE_BAND[1], "height"), "var(--band-day-h)");
  // One extra band's height at every zoom, so the rows start below it.
  assert.match(STYLE, /--axis-h:\s*calc\(var\(--band-month-h\) \+ var\(--band-day-h\) \+ var\(--axis-extra\)\)/);
  assert.match(STYLE, /\[data-zoom="month"\][^{]*\{[^}]*--axis-h:\s*calc\(var\(--band-month-h\) \+ var\(--axis-extra\)\)/);
  assert.match(STYLE, /\.is-milestones\s*\{[^}]*--axis-extra:\s*var\(--band-day-h\)/);
});

/* --- the ADO panel's two status lines ------------------------------------ */

// A good state had no colour of its own: --signal was the only status colour,
// so a successful Test connection was drawn in the same red as a failure. --ok
// is a second status colour, a token of its own rather than a mix of a project
// colour, because the palette follows a Project and a status must not.
test("--ok is a palette token beside --signal, not a colour invented at a use", () => {
  assert.match(STYLE, /--signal:\s*#[0-9A-Fa-f]{6};\s*\n(?:\s*\/\*[\s\S]*?\*\/\s*\n)?\s*--ok:\s*#[0-9A-Fa-f]{6};/,
    "--ok does not sit beside --signal in the palette block");
  // A literal hex, so swapping the palette cannot move a status colour.
  tokenHex("--ok");
});

test("--ok reads on --canvas at body-text contrast", () => {
  const ok = tokenHex("--ok");
  const canvas = tokenHex("--canvas");
  const ratio = contrast(ok, canvas);
  assert.ok(ratio >= 4.5, "--ok on --canvas reads at " + ratio.toFixed(2) + ", below 4.5");
});

test("the panel's status lines take their colours from --ok and --signal", () => {
  const lines = STYLE.match(/\.ado__line\.is-ok\s*\{([^}]*)\}[^}]*\.ado__line\.is-failed\s*\{([^}]*)\}/);
  assert.ok(lines, "the ADO status lines have no tone rules");
  assert.equal(declaration(lines[1], "color"), "var(--ok)");
  assert.equal(declaration(lines[2], "color"), "var(--signal)");
  // Nothing hard-codes a colour of either kind on the line itself.
  assert.doesNotMatch(lines[1], /#[0-9A-Fa-f]{3,6}/);
  assert.doesNotMatch(lines[2], /#[0-9A-Fa-f]{3,6}/);
});

/* --- the bar's one disabled rendering ------------------------------------ */

// Every leaf rule of the stylesheet, split into its selector and its
// declarations. Comments are stripped first, so a brace or a semicolon in prose
// cannot end a rule early, and a block that holds further blocks (an @media
// query) yields its children rather than itself.
function cssRules(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  const open = [];
  let body = "";
  for (const ch of text) {
    if (ch === "{") {
      open.push(body.trim());
      body = "";
    } else if (ch === "}") {
      const selector = open.pop();
      if (body.includes(":")) rules.push({ selector, body });
      body = "";
    } else {
      body += ch;
    }
  }
  return rules;
}

function selectorsOf(rule) {
  return rule.selector.split(",").map((part) => part.trim());
}

// A declaration, or null where the rule does not make it - the counterpart of
// `declaration` above, which insists the rule does.
function declared(body, name) {
  const found = body.match(new RegExp("(?:^|[;{])\\s*" + name + ":\\s*([^;]+);"));
  return found ? found[1].replace(/\s+/g, " ").trim() : null;
}

// The colour a control has at rest: the last `color` declared by a rule naming
// exactly that class. A rule carrying a state or a child in its selector is not
// the control's rest state and is skipped.
function restColour(className) {
  let colour = null;
  for (const rule of cssRules(STYLE)) {
    if (!selectorsOf(rule).includes(className)) continue;
    const value = declared(rule.body, "color");
    if (value) colour = value;
  }
  return colour;
}

// The bar's controls that can be disabled: the ones the top bar mounts, and
// every one of them a button.
const BAR_CONTROLS = [".ghost", ".history__btn", ".zoom__btn", ".rowheight__btn", ".spacing__btn"];

// The one rule that draws a control in the bar that cannot act.
function barDisabledRule() {
  const found = cssRules(STYLE).filter(
    (rule) => selectorsOf(rule).includes(".topbar button:disabled")
  );
  assert.equal(found.length, 1,
    "the bar's disabled rendering is not written once: " + found.length + " rules cover .topbar button:disabled");
  return found[0];
}

// ADO looked fainter than Undo because the two shared --op-disabled but not its
// base: the ghost started from --ink-soft and the history buttons from the
// bar's ink, so 45% of a soft grey read as almost nothing beside 45% of ink.
// The fix is one base and one opacity for both, stated once for the state, so a
// control added to the bar cannot arrive with a third rendering.
test("the bar's disabled rendering is one rule for the state, not one per control", () => {
  const rule = barDisabledRule();
  assert.match(rule.selector, /\.topbar[ :]/);
  // It names the state, never a control.
  for (const control of BAR_CONTROLS) {
    assert.ok(!rule.selector.includes(control), control + " is named by the disabled rule");
  }
  for (const mark of [":disabled", '[aria-disabled="true"]', ".is-disabled"]) {
    assert.ok(rule.selector.includes(mark), "the disabled rule does not cover " + mark);
  }
  // And no control has copied it back: nothing draws a disabled bar control of
  // its own.
  for (const control of BAR_CONTROLS) {
    const own = cssRules(STYLE).filter((candidate) =>
      selectorsOf(candidate).some((s) =>
        s.startsWith(control) && /:disabled|\.is-disabled|\[aria-disabled/.test(s)) &&
      declared(candidate.body, "opacity")
    );
    assert.deepEqual(own.map((candidate) => selectorsOf(candidate)),
      [], control + " still draws a disabled state of its own");
  }
});

test("a disabled ghost and a disabled history button resolve to one colour at one opacity", () => {
  const rule = barDisabledRule();
  // They start apart, which is the whole of the bug: the ghost is a soft grey,
  // the history buttons inherit the bar's ink.
  assert.equal(restColour(".ghost"), "var(--ink-soft)");
  assert.equal(restColour(".history__btn"), "inherit");
  // The bar sets no colour of its own, so `inherit` there is the page's ink.
  const bar = cssRules(STYLE).filter((candidate) => selectorsOf(candidate).includes(".topbar"));
  assert.ok(bar.length, "the .topbar rule is missing");
  assert.equal(declared(bar[0].body, "color"), null, "the bar sets a colour, so `inherit` is not the page's ink");
  assert.equal(restColour("body"), "var(--ink)");
  // One state, one base, one fade - and it reaches both, because every one of
  // them is a button in the bar.
  const disabledColor = "color-mix(in srgb, var(--ink) calc(var(--op-disabled) * 100%), transparent)";
  const disabledEdge = "color-mix(in srgb, var(--control-edge) calc(var(--op-disabled) * 100%), transparent)";
  assert.equal(declared(rule.body, "color"), disabledColor);
  assert.equal(declared(rule.body, "border-color"), disabledEdge);
  assert.equal(declared(rule.body, "opacity"), null);
  assert.equal(declared(rule.body, "cursor"), "default");
  for (const selector of selectorsOf(rule)) {
    assert.ok(selector.includes("button"), selector + " does not reach a button");
  }
  // The value the owner reported: the ink seen through the fade is a stronger
  // mark on the paper than the soft grey it replaces.
  const alpha = Number(STYLE.match(/--op-disabled:\s*([0-9.]+)\s*;/)[1]) * 100;
  const canvas = tokenHex("--canvas");
  const wasSoft = contrast(mix(canvas, tokenHex("--ink-soft"), alpha), canvas);
  const nowInk = contrast(mix(canvas, tokenHex("--ink"), alpha), canvas);
  assert.ok(nowInk > wasSoft,
    "the disabled ink reads at " + nowInk.toFixed(2) + ", no stronger than the soft grey's " + wasSoft.toFixed(2));
});

test("a disabled control in the bar takes no hover tint, whichever mark carries the state", () => {
  const hover = cssRules(STYLE).find((candidate) =>
    selectorsOf(candidate).some((s) => s.startsWith(".history__btn:hover")));
  assert.ok(hover, "the bar's hover rule is missing");
  assert.equal(declared(hover.body, "background"),
    "color-mix(in srgb, var(--ink) var(--mix-hover), transparent)");
  for (const control of BAR_CONTROLS) {
    const selector = selectorsOf(hover).find((s) => s.startsWith(control + ":hover"));
    assert.ok(selector, control + " is not covered by the bar's one hover rule");
    for (const guard of [":not(:disabled)", ':not([aria-disabled="true"])', ":not(.is-disabled)"]) {
      assert.ok(selector.includes(guard), control + "'s hover does not stand down for " + guard);
    }
  }
  // Nothing re-tints a control that cannot act: no bar control carries a hover
  // rule of its own for a disabled state, once the guards above are read off.
  for (const control of BAR_CONTROLS) {
    const own = cssRules(STYLE).filter((candidate) =>
      selectorsOf(candidate).some((s) =>
        s.startsWith(control) && s.includes(":hover") &&
        /:disabled|\.is-disabled|\[aria-disabled/.test(s.replace(/:not\([^)]*\)/g, "")))
    );
    assert.deepEqual(own.map((candidate) => selectorsOf(candidate)), [],
      control + " has a hover rule of its own for the disabled state");
  }
});

// The border, decided: each grouped segment owns its part of the frame, so a
// disabled segment fades its own border with its ink even while its neighbour
// can still act; the group itself draws no frame.
test("each grouped control segment owns its frame so a disabled segment fades its own border", () => {
  const groups = [".zoom__btn", ".rowheight__btn", ".spacing__btn", ".history__btn"];
  const rules = cssRules(STYLE);
  const segment = rules.find((rule) =>
    groups.every((group) => selectorsOf(rule).includes(group)) &&
    declared(rule.body, "border") === "1px solid var(--control-edge)"
  );
  assert.ok(segment, "grouped control segments do not own the control-edge frame");
  for (const wrapper of [".zoom", ".rowheight", ".spacing", ".history"]) {
    const framed = rules.find((rule) =>
      selectorsOf(rule).includes(wrapper) && declared(rule.body, "border"));
    assert.equal(framed, undefined, wrapper + " still draws its own border");
  }
  const divider = rules.find((rule) =>
    declared(rule.body, "border-left-color") === "var(--control-edge)" &&
    selectorsOf(rule).some((selector) =>
      selector.includes(".history__btn") && selector.endsWith("+ .history__btn:disabled"))
  );
  assert.ok(divider, "an active neighbour does not keep the shared divider at full strength");
});

test("a disabled ghost keeps its frame, drawn through the same fade", () => {
  const rule = barDisabledRule();
  assert.match(rule.body, /border-color:\s*color-mix\(in srgb, var\(--control-edge\) calc\(var\(--op-disabled\) \* 100%\), transparent\)/);
  const ghost = cssRules(STYLE).find((candidate) =>
    selectorsOf(candidate).includes(".ghost") && declared(candidate.body, "border"));
  assert.ok(ghost, "the ghost has no border to fade");
  assert.equal(declared(ghost.body, "border"), "1px solid var(--control-edge)");
});

test("interactive form and button edges clear 3:1 on canvas and panel while dividers stay quiet", () => {
  const edge = tokenHex("--control-edge");
  const canvas = tokenHex("--canvas");
  const panel = tokenHex("--panel");
  const rule = tokenHex("--rule");
  const ruleStrong = tokenHex("--rule-strong");
  assert.ok(contrast(edge, canvas) >= 3,
    "--control-edge on --canvas reads at " + contrast(edge, canvas).toFixed(2));
  assert.ok(contrast(edge, panel) >= 3,
    "--control-edge on --panel reads at " + contrast(edge, panel).toFixed(2));
  // The dividers are still quiet, not quietly raised with the control edges.
  assert.ok(contrast(rule, canvas) < 1.5, "--rule is no longer a quiet divider");
  assert.ok(contrast(ruleStrong, panel) < 2.5, "--rule-strong is no longer a quiet divider");

  // The form fields, buttons and segmented controls are drawn with the edge,
  // not the quiet rule or rule-strong they used to share with dividers.
  const interactive = [
    ["form fields", /\.form input,\s*\.form select,\s*\.form textarea\s*\{([^}]*)\}/],
    ["grouped control buttons", /\.zoom__btn,\s*\.rowheight__btn,\s*\.spacing__btn,\s*\.history__btn\s*\{([^}]*)\}/],
    ["dialog buttons", /\.btn-ghost\s*\{([^}]*)\}/],
    ["stepper buttons", /\.stepper__btn\s*\{([^}]*)\}/],
    ["swatches", /\.swatch::after\s*\{([^}]*)\}/],
    ["filter field", /\.filter\s*\{([^}]*)\}/],
    ["report mode switch", /\.report-mode\s*\{([^}]*)\}/],
    ["admin form fields", /\.planfile__input\s*\{([^}]*)\}/]
  ];
  interactive.forEach(([name, pattern]) => {
    const ruleMatch = STYLE.match(pattern);
    assert.ok(ruleMatch, name + " rule is missing");
    assert.match(ruleMatch[1], /border(?:-color)?:\s*[^;]*var\(--control-edge\)/,
      name + " does not use --control-edge");
  });
});

/* --- the bar's one box height, and the one label it lifts ----------------- */

// Every control in the bar sits on one line, and the boxes have to agree before
// any of the ink can. Measured in the running app at 1280x800, device scale 1,
// with the plan's seeded data:
//
//   control                box top..bottom   height   centre
//   ADO (ghost)             9.5 .. 37.5        28      23.5
//   Today (ghost)           9.5 .. 37.5        28      23.5
//   the four groups         9.5 .. 37.5        28      23.5
//   their buttons          10.5 .. 36.5        26      23.5   (the group minus its frame)
//   undo, redo and the steppers' ink        16.5 .. 30.5   14   23.5
//
// So the boxes agree - the history group is the bar's own height, not `100%` of
// a parent with none - and the ink of every glyph already sits on 23.5. The
// suite has no browser and no DOM, so it cannot measure ink: what it pins here
// is the declaration those boxes come from, one --control-h for every group in
// the bar, and the one rule that corrects the caps that sit above it.
const BAR_BOXES = [".zoom", ".rowheight", ".spacing", ".history", ".ghost", ".viewswitch", ".filter"];
const BAR_LEAVES = [".zoom__btn", ".rowheight__btn", ".spacing__btn", ".history__btn"];

// Every height the stylesheet declares for one selector, wherever it declares
// it - so one place per control, and the value the browser resolves.
function heightsOf(selector) {
  return cssRules(STYLE)
    .filter((rule) => selectorsOf(rule).includes(selector))
    .map((rule) => declared(rule.body, "height"))
    .filter(Boolean);
}

test("every control in the bar takes the one --control-h, in one place", () => {
  for (const control of BAR_BOXES) {
    assert.deepEqual(heightsOf(control), ["var(--control-h)"],
      control + " does not resolve to the bar's one height, from the one rule that sets it");
  }
  // The history group is in that rule, so the pair's buttons take 100% of a box
  // that has a height rather than of one that has its content's.
  const shared = cssRules(STYLE).find((rule) =>
    selectorsOf(rule).includes(".history") && declared(rule.body, "height") === "var(--control-h)");
  assert.ok(shared, "the history group is not covered by the bar's height rule");
  for (const group of [".zoom", ".rowheight", ".spacing", ".ghost"]) {
    assert.ok(selectorsOf(shared).includes(group), group + " is left out of the bar's height rule");
  }
});

test("a button inside a group takes the group's box, so both centre on one line", () => {
  for (const leaf of BAR_LEAVES) {
    assert.deepEqual(heightsOf(leaf), ["100%"],
      leaf + " sets a height of its own instead of taking the group's content box");
  }
});

test("the one optical correction in the bar is one token, on the all-caps label", () => {
  const caps = cssRules(STYLE).filter((rule) => selectorsOf(rule).includes(".ghost__caps"));
  assert.equal(caps.length, 1, "the caps label is not given one rule of its own");
  // A span is inline until it is given a box, and a box is what a transform moves.
  assert.equal(declared(caps[0].body, "display"), "block");
  assert.equal(declared(caps[0].body, "transform"), "translateY(var(--optical-caps))",
    "the caps label is not moved by the bar's optical token");

  const token = STYLE.match(/--optical-caps:\s*([^;]+);/);
  assert.ok(token, "--optical-caps is not defined");
  const value = token[1].trim();
  assert.match(value, /^[0-9.]+rem$/, "--optical-caps is not a rem length, so text zoom would not move it with the label");
  // Positive, because an all-caps word in a centred line box sits high: the
  // token moves it down onto the line the glyphs beside it are on.
  assert.ok(Number.parseFloat(value) > 0, "--optical-caps lifts the caps label, which is the way it is already wrong");

  // One reference, in that one rule: the correction is a token the bar owns, not
  // a pixel each control tunes for itself.
  const users = cssRules(STYLE).filter((rule) => rule.body.includes("var(--optical-caps)"));
  assert.deepEqual(users.map((rule) => selectorsOf(rule)), [[".ghost__caps"]]);

  // And it is worn by the ADO label alone.
  const html = topbarMarkup("plan");
  assert.match(html, /id="ado-operations"[^>]*><span class="ghost__caps">ADO<\/span><\/button>/,
    "the ADO button's word is not in the span the correction moves");
  assert.equal((html.match(/ghost__caps/g) ?? []).length, 1,
    "more than one control in the bar wears the caps correction");
});

/* --- the linked-items list's one typographic voice, columns and chevron --- */

test("the flat linked-items rows keep three Project and four Assignment columns, one 14px regular voice and the section's chevron", () => {
  // Project rows use three columns and Assignment rows four, so the count has
  // its own room and the Person column can stay narrow.
  const nodeRule = cssRules(STYLE).find((rule) => selectorsOf(rule).includes(".ado__links-node"));
  assert.ok(nodeRule, "the row grid has no rule");
  assert.equal(declared(nodeRule.body, "grid-template-columns"), null, "both levels still share one outer column template");
  const projectRule = cssRules(STYLE).find((rule) => selectorsOf(rule).includes(".ado__links-node--project"));
  assert.ok(projectRule, "the Project row grid has no rule");
  assert.equal(declared(projectRule.body, "grid-template-columns"), "minmax(0, 1fr) 11.5rem 2.25rem");
  const assignmentRule = cssRules(STYLE).find((rule) => selectorsOf(rule).includes(".ado__links-node--assignment"));
  assert.ok(assignmentRule, "the Assignment row grid has no rule");
  assert.equal(declared(assignmentRule.body, "grid-template-columns"), "minmax(0, 1fr) 2.75rem 7.5rem 2.25rem");
  assert.equal(STYLE.includes(".ado__links-assignment-kind"), false, "the old Assignment kind label is still styled");
  assert.equal(STYLE.includes(".ado__links-main--assignment"), false, "the nested Assignment indent is still styled");
  const voice = cssRules(STYLE).find((rule) =>
    selectorsOf(rule).includes(".ado__links-name") &&
    selectorsOf(rule).includes(".ado__links-workitem .ado__link__item"));
  assert.ok(voice, "the linked tree has no shared typographic rule");
  assert.equal(declared(voice.body, "font-family"), "var(--font)");
  assert.equal(declared(voice.body, "font-size"), "var(--fs-body)");
  assert.equal(declared(voice.body, "font-stretch"), "var(--wd-data)");
  assert.equal(declared(voice.body, "font-weight"), "400");
  // People and counts stay quiet in their own aligned column.
  const person = cssRules(STYLE).find((rule) => selectorsOf(rule).includes(".ado__links-person"));
  assert.ok(person, ".ado__links-person has no rule");
  assert.equal(declared(person.body, "color"), "var(--ink-soft)");
  assert.equal(declared(person.body, "font-size"), "var(--fs-data)");
  // The row disclosure turns the same triangle as the section disclosure, with
  // no hover box behind it.
  const chevron = cssRules(STYLE).find((rule) => selectorsOf(rule).includes(".ado__links-chevron"));
  assert.ok(chevron, ".ado__links-chevron has no rule");
  assert.equal(declared(chevron.body, "border-left"), "4px solid var(--ink-soft)");
  assert.equal(declared(chevron.body, "border-top"), "4px solid transparent");
  assert.equal(declared(chevron.body, "border-bottom"), "4px solid transparent");
  const openToggle = cssRules(STYLE).find((rule) => selectorsOf(rule).includes('.ado__links-toggle[aria-expanded="true"] .ado__links-chevron'));
  const openRow = cssRules(STYLE).find((rule) => selectorsOf(rule).includes('.ado__links-disclosure[aria-expanded="true"] .ado__links-chevron'));
  assert.ok(openToggle && openRow, "a disclosure chevron does not turn when opened");
  assert.equal(declared(openToggle.body, "transform"), "rotate(90deg)");
  assert.equal(declared(openRow.body, "transform"), declared(openToggle.body, "transform"));
  const rowButton = cssRules(STYLE).find((rule) => selectorsOf(rule).includes(".ado__links-disclosure"));
  assert.equal(declared(rowButton.body, "background"), "transparent");
  // The quiet n/m ordinal shares the Person column's data size and soft ink,
  // with tabular numerals of its own.
  const quiet = cssRules(STYLE).find((rule) =>
    selectorsOf(rule).includes(".ado__links-person") && selectorsOf(rule).includes(".ado__links-order"));
  assert.ok(quiet, "the n/m column has no quiet voice");
  assert.equal(declared(quiet.body, "color"), "var(--ink-soft)");
  assert.equal(declared(quiet.body, "font-size"), "var(--fs-data)");
  const orderRule = cssRules(STYLE).find((rule) =>
    selectorsOf(rule).length === 1 && selectorsOf(rule)[0] === ".ado__links-order");
  assert.ok(orderRule, "the n/m column has no rule of its own");
  assert.equal(declared(orderRule.body, "font-variant-numeric"), "tabular-nums");
});

test("the plot copy control is a borderless icon in the plot key's colour with a keyboard focus ring", () => {
  const copyRules = cssRules(STYLE).filter((rule) => selectorsOf(rule).includes(".report-plot-copy") &&
    !selectorsOf(rule).some((selector) => selector.includes(":") || selector.includes(" ")));
  assert.equal(copyRules.length, 1, "the plot copy control does not have one base rule");
  const copy = copyRules[0];
  assert.equal(declared(copy.body, "border"), "0", "the plot copy icon still draws a border");
  assert.equal(declared(copy.body, "background"), "transparent", "the plot copy icon is not backgroundless");
  assert.equal(declared(copy.body, "width"), "26px");
  assert.equal(declared(copy.body, "height"), "26px");
  const key = cssRules(STYLE).find((rule) => selectorsOf(rule).includes(".report-card__key"));
  assert.ok(key, "the plot card key has no rule");
  assert.equal(declared(copy.body, "color"), declared(key.body, "color"),
    "the plot copy icon and plot card key do not share a colour");
  for (const hover of cssRules(STYLE).filter((rule) => selectorsOf(rule).includes(".report-plot-copy:hover"))) {
    for (const property of ["border", "border-color", "background", "color"]) {
      assert.equal(declared(hover.body, property), null,
        "the hovered plot copy icon paints " + property);
    }
  }
  const focus = cssRules(STYLE).find((rule) =>
    selectorsOf(rule).includes(".report-plot-copy:focus-visible") && declared(rule.body, "outline"));
  assert.ok(focus, "the plot copy icon lost its keyboard focus ring");
  assert.equal(declared(focus.body, "outline"), "2px solid var(--ink)");
  assert.equal(declared(focus.body, "outline-offset"), "2px");
});
