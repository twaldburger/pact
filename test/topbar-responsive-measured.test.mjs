/*
 * The responsive top bar measured in a browser: at 1440, 1280, 1024, 800 and
 * 375 wide, and at 1280 with 200% root text, the three tiers keep every named
 * control visible with no horizontal overflow, the tools wrap right-aligned
 * below the primary controls whenever they do not share one row, the Filter
 * keeps its 16rem width until its container is narrower, and the board and
 * settings drawer offset by the bar's rendered height rather than a fixed
 * token.
 *
 * The browser comes from `test-support/browser.mjs`, which skips - saying
 * which piece is missing, never passing on nothing - where the machine has no
 * Chrome or Chromium, or a Node without a WebSocket client.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("topbar-responsive-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

async function startApp() {
  const dir = tempDir();
  const store = createStore(path.join(dir, "pact.json"));
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return "http://127.0.0.1:" + server.address().port;
}

const TARGETS = [
  { label: "1440px", width: 1440, height: 800, text: 100 },
  { label: "1280px", width: 1280, height: 800, text: 100 },
  { label: "1024px", width: 1024, height: 800, text: 100 },
  { label: "800px", width: 800, height: 800, text: 100 },
  { label: "375px", width: 375, height: 800, text: 100 },
  { label: "1280px at 200% text", width: 1280, height: 800, text: 200 }
];

async function settle(browser) {
  await browser.evaluate("new Promise(function (resolve) { setTimeout(resolve, 180); })");
}

const MEASURE = `(function () {
  var root = document.documentElement;
  var bar = document.querySelector('.topbar');
  var br = bar.getBoundingClientRect();
  var board = document.getElementById('board').getBoundingClientRect();
  var cs = getComputedStyle(bar);
  var boxes = {};
  var controls = [
    ['Settings', '#options-btn'],
    ['Plan', '.viewswitch__btn[data-view-link="plan"]'],
    ['Report', '.viewswitch__btn[data-view-link="report"]'],
    ['New assignment', '#new-assignment'],
    ['Filter', '#filter'],
    ['Filter input', '#filter-input'],
    ['ADO', '#ado-operations'],
    ['Today', '#today'],
    ['Zoom', '.zoom'],
    ['Row height', '.rowheight'],
    ['Grid spacing', '.spacing'],
    ['Undo and Redo', '.history']
  ];
  controls.forEach(function (pair) {
    var el = document.querySelector(pair[1]);
    if (!el) { boxes[pair[0]] = null; return; }
    var r = el.getBoundingClientRect();
    var s = getComputedStyle(el);
    boxes[pair[0]] = {
      left: r.left, right: r.right, top: r.top, bottom: r.bottom,
      width: r.width, height: r.height,
      display: s.display, visibility: s.visibility, opacity: s.opacity,
      rects: el.getClientRects().length
    };
  });
  function nameOf(selector) {
    var el = document.querySelector(selector);
    return el ? (el.getAttribute('aria-label') || el.textContent.trim()) : null;
  }
  var identity = document.querySelector('.topbar__identity').getBoundingClientRect();
  var primary = document.querySelector('.topbar__primary').getBoundingClientRect();
  var tools = document.querySelector('.topbar__tools').getBoundingClientRect();
  var filter = document.getElementById('filter').getBoundingClientRect();
  var input = document.getElementById('filter-input').getBoundingClientRect();
  return {
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    rootScrollWidth: root.scrollWidth,
    rootClientWidth: root.clientWidth,
    rootScrollHeight: root.scrollHeight,
    bodyScrollWidth: document.body.scrollWidth,
    rootFontSize: parseFloat(getComputedStyle(root).fontSize),
    barVar: getComputedStyle(root).getPropertyValue('--bar-h').trim(),
    bar: {
      left: br.left, right: br.right, top: br.top, bottom: br.bottom,
      width: br.width, height: br.height,
      scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth,
      paddingLeft: parseFloat(cs.paddingLeft), paddingRight: parseFloat(cs.paddingRight),
      overflowX: cs.overflowX
    },
    board: { top: board.top, bottom: board.bottom, height: board.height },
    identity: { left: identity.left, right: identity.right, top: identity.top, bottom: identity.bottom },
    primary: { left: primary.left, right: primary.right, top: primary.top, bottom: primary.bottom },
    tools: { left: tools.left, right: tools.right, top: tools.top, bottom: tools.bottom },
    filter: { left: filter.left, right: filter.right, width: filter.width, inputWidth: input.width },
    boxes: boxes,
    names: {
      settings: nameOf('#options-btn'),
      switchGroup: nameOf('.viewswitch'),
      filterInput: document.getElementById('filter-input').getAttribute('aria-label'),
      newAssignment: nameOf('#new-assignment'),
      ado: nameOf('#ado-operations'),
      today: nameOf('#today'),
      zoom: nameOf('.zoom'),
      rowHeight: nameOf('.rowheight'),
      spacing: nameOf('.spacing'),
      history: nameOf('.history')
    }
  };
})()`;

function centre(box) {
  return (box.top + box.bottom) / 2;
}

test("the top bar wraps all controls into view and offsets the board at every target", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-bar"));
  try {
    for (const target of TARGETS) {
      await openApp(browser, base, target.width, target.height, ".blk", "/");
      if (target.text !== 100) {
        await browser.evaluate("document.documentElement.style.fontSize = " +
          JSON.stringify((16 * target.text / 100) + "px") + "; true");
      }
      await settle(browser);
      const seen = await browser.evaluate(MEASURE);
      const at = target.label;
      assert.ok(seen, at + ": the top bar was not measured");

      // No horizontal overflow: neither the page nor the bar scrolls sideways.
      assert.ok(seen.rootScrollWidth <= seen.bar.width + 0.5,
        at + ": the document is " + seen.rootScrollWidth + "px wide in a " + seen.bar.width + "px bar");
      assert.ok(seen.bodyScrollWidth <= seen.bar.width + 0.5,
        at + ": the body is " + seen.bodyScrollWidth + "px wide in a " + seen.bar.width + "px bar");
      assert.ok(seen.bar.scrollWidth <= seen.bar.clientWidth + 0.5,
        at + ": the bar overflows itself (" + seen.bar.scrollWidth + "px in " + seen.bar.clientWidth + "px)");
      assert.equal(seen.bar.overflowX, "visible", at + ": the bar scrolls or clips its controls");

      // Every named control is present, visible and wholly inside the bar.
      for (const name of Object.keys(seen.boxes)) {
        const box = seen.boxes[name];
        assert.ok(box, at + ": " + name + " is missing");
        assert.ok(box.width > 0 && box.height > 0 && box.rects > 0,
          at + ": " + name + " has no drawn box");
        assert.notEqual(box.display, "none", at + ": " + name + " is display:none");
        assert.notEqual(box.visibility, "hidden", at + ": " + name + " is visibility:hidden");
        assert.notEqual(box.opacity, "0", at + ": " + name + " is transparent");
        assert.ok(box.left >= seen.bar.left - 0.5 && box.right <= seen.bar.right + 0.5,
          at + ": " + name + " is outside the bar's width (" + box.left + ".." + box.right + ")");
        assert.ok(box.top >= seen.bar.top - 0.5 && box.bottom <= seen.bar.bottom + 0.5,
          at + ": " + name + " is outside the bar's height (" + box.top + ".." + box.bottom + ")");
      }

      // The accessibility names the controls keep.
      assert.equal(seen.names.settings, "Settings", at + ": Settings lost its name");
      assert.equal(seen.names.switchGroup, "Plan or report", at + ": the view switch lost its name");
      assert.equal(seen.names.filterInput, "Filter the plan", at + ": the Filter lost its name");
      assert.equal(seen.names.newAssignment, "New assignment", at + ": New assignment lost its name");
      assert.equal(seen.names.ado, "Azure DevOps operations", at + ": ADO lost its name");
      assert.equal(seen.names.today, "Today", at + ": Today lost its name");
      assert.equal(seen.names.zoom, "Zoom - the width of one day", at + ": Zoom lost its name");
      assert.equal(seen.names.rowHeight, "Row height - the height of one person's row", at + ": Row height lost its name");
      assert.equal(seen.names.spacing, "Grid spacing - the width of one day", at + ": Grid spacing lost its name");
      assert.equal(seen.names.history, "Undo and Redo", at + ": Undo and Redo lost its name");

      // The board starts at the rendered bottom of the bar and fills the window
      // exactly, with no gap or clipped bottom row.
      assert.ok(Math.abs(parseFloat(seen.barVar) - seen.bar.height) <= 0.5,
        at + ": --bar-h is " + seen.barVar + " while the bar is " + seen.bar.height + "px tall");
      assert.ok(Math.abs(seen.board.top - seen.bar.bottom) <= 0.5,
        at + ": the board starts at " + seen.board.top + " under a bar ending at " + seen.bar.bottom);
      assert.ok(Math.abs(seen.board.bottom - seen.innerHeight) <= 1,
        at + ": the board ends at " + seen.board.bottom + " in an " + seen.innerHeight + "px window");
      assert.ok(Math.abs(seen.board.height - (seen.innerHeight - seen.bar.height)) <= 1,
        at + ": the board is " + seen.board.height + "px tall under a " + seen.bar.height + "px bar");
      assert.ok(seen.rootScrollHeight <= seen.innerHeight + 1,
        at + ": the page is " + seen.rootScrollHeight + "px tall in an " + seen.innerHeight + "px window");

      // The tiered wrap: one row at 1440 where everything fits, the tools
      // wrapped right-aligned below the primary controls everywhere else.
      const contentRight = seen.bar.right - seen.bar.paddingRight;
      assert.ok(Math.abs(seen.tools.right - contentRight) <= 0.5,
        at + ": the tools are not right-aligned against the bar's content edge");
      assert.ok(Math.abs(seen.boxes["Undo and Redo"].right - contentRight) <= 0.5,
        at + ": the last tool does not pack from the right");
      if (target.width === 1440) {
        assert.ok(seen.bar.height <= 48.5,
          at + ": the bar is " + seen.bar.height + "px tall, not one row");
        assert.ok(Math.abs(centre(seen.primary) - centre(seen.tools)) <= 1,
          at + ": the tools are not on the primary controls' row");
      } else {
        assert.ok(seen.tools.top >= seen.primary.bottom - 0.5,
          at + ": the tools did not wrap below the primary controls");
        if (target.width === 1280 && target.text === 100 || target.width === 1024) {
          assert.ok(Math.abs(centre(seen.primary) - centre(seen.identity)) <= 1,
            at + ": the identity and primary controls do not share the first row");
        }
      }

      // The Filter keeps its 16rem input whenever it fits, and only shrinks
      // when its container is narrower than it.
      const rem16 = 16 * seen.rootFontSize;
      const contentWidth = seen.bar.width - seen.bar.paddingLeft - seen.bar.paddingRight;
      if (target.width === 375) {
        assert.ok(seen.filter.width <= contentWidth + 0.5,
          at + ": the Filter is wider than its " + contentWidth + "px container");
        assert.ok(seen.filter.inputWidth < rem16,
          at + ": the Filter input kept " + seen.filter.inputWidth + "px in a narrow container");
      } else {
        assert.ok(Math.abs(seen.filter.inputWidth - rem16) <= 1,
          at + ": the Filter input is " + seen.filter.inputWidth + "px, not its " + rem16 + "px width");
      }
    }
  } finally {
    await browser.kill();
  }
});

const MEASURE_DRAWER = `(function () {
  var panel = document.querySelector('.panel');
  if (!panel) return null;
  var root = document.documentElement;
  var bar = document.querySelector('.topbar').getBoundingClientRect();
  var body = document.body.getBoundingClientRect();
  var pr = panel.getBoundingClientRect();
  var cs = getComputedStyle(panel);
  var fs = parseFloat(getComputedStyle(root).fontSize);
  return {
    innerHeight: window.innerHeight,
    bodyRight: body.right,
    rootScrollWidth: root.scrollWidth,
    barBottom: bar.bottom,
    barHeight: bar.height,
    top: pr.top,
    bottom: pr.bottom,
    left: pr.left,
    right: pr.right,
    width: pr.width,
    height: pr.height,
    maxHeight: parseFloat(cs.maxHeight),
    inset: 0.75 * fs
  };
})()`;

test("the settings drawer stays below the rendered top bar at every target", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-drawer"));
  try {
    for (const target of TARGETS) {
      await openApp(browser, base, target.width, target.height, ".blk", "/");
      if (target.text !== 100) {
        await browser.evaluate("document.documentElement.style.fontSize = " +
          JSON.stringify((16 * target.text / 100) + "px") + "; true");
      }
      await settle(browser);
      await browser.evaluate(
        "document.getElementById('options-btn').click(); document.getElementById('option-plan-file').click(); true");
      await until(browser, "!!document.querySelector('.panel--planfile.panel--drawer')",
        target.label + ": the Plan file drawer never opened");
      await settle(browser);
      const seen = await browser.evaluate(MEASURE_DRAWER);
      const at = target.label;
      assert.ok(seen, at + ": the drawer was not measured");

      assert.ok(seen.top >= seen.barBottom - 0.5,
        at + ": the drawer overlaps the bar (top " + seen.top + ", bar bottom " + seen.barBottom + ")");
      assert.ok(Math.abs((seen.top - seen.barBottom) - seen.inset) <= 1.5,
        at + ": the drawer starts " + (seen.top - seen.barBottom) + "px below the bar, not " + seen.inset + "px");
      assert.ok(Math.abs((seen.bodyRight - seen.right) - seen.inset) <= 1.5,
        at + ": the drawer is " + (seen.bodyRight - seen.right) + "px from the right edge, not " + seen.inset + "px");
      assert.ok(seen.left >= seen.inset - 1.5,
        at + ": the drawer runs past the left inset (left " + seen.left + ")");
      assert.ok(seen.right <= seen.bodyRight - seen.inset + 1.5,
        at + ": the drawer runs past the right edge (right " + seen.right + ")");
      assert.ok(seen.bottom <= seen.innerHeight - seen.inset + 1.5,
        at + ": the drawer runs past the bottom inset (bottom " + seen.bottom + ")");
      assert.ok(Math.abs(seen.maxHeight - (seen.innerHeight - seen.barHeight - 2 * seen.inset)) <= 1.5,
        at + ": the drawer cap is " + seen.maxHeight + "px, not the space below the rendered bar");
      assert.ok(seen.height <= seen.maxHeight + 1,
        at + ": the drawer is " + seen.height + "px tall over a " + seen.maxHeight + "px cap");
      assert.ok(seen.rootScrollWidth <= seen.bodyRight + 0.5,
        at + ": opening the drawer widens the page to " + seen.rootScrollWidth + "px");
      await browser.evaluate(
        "(function () { var c = document.querySelector('.panel__close'); if (c) c.click(); return true; })()");
      await until(browser, "!document.querySelector('.panel')", at + ": the drawer never closed");
    }
  } finally {
    await browser.kill();
  }
});
