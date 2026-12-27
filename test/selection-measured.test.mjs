/*
 * Assignment multi-select measured in a browser: Shift-click and Shift-drag
 * selection, the selection pill and ring, group move with day and Person-row
 * offsets and edge/row clamping, bulk Delete with its counted toast, relative
 * Copy/Paste, Undo/Redo clearing, keyboard selection, view-change clearing and
 * the existing drag, resize, range, single copy/paste and single Delete.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("selection-measured");
const servers = [];
const browsers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));
after(() => Promise.all(browsers.map((kill) => kill())));

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The fixture is anchored to a fixed Monday so its dates and the Marker's
// reading day never land on a weekend, whatever day the suite runs. The period
// starts five days earlier, so the anchor day sits at index 5.
const ANCHOR = "2026-01-05";
const MARKER_DAY = 5;

function day(offset) {
  return new Date(Date.parse(ANCHOR + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

function rangeLabel(startOffset, endOffset) {
  const a = new Date(day(startOffset) + "T00:00:00Z");
  const b = new Date(day(endOffset) + "T00:00:00Z");
  let s = a.getUTCDate() + " " + MONTHS_SHORT[a.getUTCMonth()];
  let e = b.getUTCDate() + " " + MONTHS_SHORT[b.getUTCMonth()];
  if (a.getUTCFullYear() !== b.getUTCFullYear()) {
    s += " " + a.getUTCFullYear();
    e += " " + b.getUTCFullYear();
  }
  return s + " - " + e;
}

function planFixture() {
  const start = day(-5);
  const end = day(14);
  const on = (offset) => day(offset);
  return {
    range: { start, end },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: [], note: "" },
      { id: "ben", name: "Ben Falk", availability: 50, location: "Berlin", tags: [], note: "" },
      { id: "cara", name: "Cara Holm", availability: 100, location: "Berlin", tags: [], note: "" },
      { id: "dan", name: "Dan Roth", availability: 100, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: [], notes: "" },
      { id: "borealis", name: "Borealis", colour: 1, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", start: on(0), end: on(2), share: 50, tags: [], note: "" },
      { id: "a2", projectId: "borealis", personId: "ben", start: on(0), end: on(3), share: 50, tags: [], note: "" },
      { id: "a3", projectId: "borealis", personId: "cara", start: on(4), end: on(5), share: 50, tags: [], note: "" },
      { id: "a4", projectId: "atlas", personId: "dan", start: on(7), end: on(8), share: 50, tags: [], note: "" },
      { id: "arch", projectId: "atlas", personId: "anna", start: on(2), end: on(2), share: 30, tags: [], note: "", archived: true }
    ]
  };
}

async function startApp() {
  const dir = tempDir();
  const planPath = path.join(dir, "case.pact.json");
  const configPath = path.join(dir, "config.json");
  fs.writeFileSync(planPath, JSON.stringify(planFixture(), null, 2) + "\n");
  fs.writeFileSync(configPath, JSON.stringify({
    view: { zoom: "day", gridSpacing: { day: 24, week: 16, sprint: 8, month: 5 }, rowHeight: 56 }
  }, null, 2) + "\n");
  const store = createStore(planPath);
  const server = createServer(store, { configPath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, store };
}

async function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const payload = await res.json().catch(() => null);
  assert.ok(res.status < 400, method + " " + urlPath + " answered " + res.status + ": " + JSON.stringify(payload));
  return payload;
}

async function planAssignments(base) {
  const plan = await api(base, "GET", "/api/plan?archived=1");
  return plan.assignments;
}

function assignmentOf(list, id) {
  return list.find((a) => a.id === id);
}

async function waitFor(check, failure, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await check()) return;
    } catch (_) { /* not yet */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(failure);
}

// Deliver a real Ctrl+<key> through the DevTools input pipeline, as a person's
// keyboard does, rather than a synthetic KeyboardEvent dispatched by script.
async function pressControl(browser, key) {
  const code = "Key" + key.toUpperCase();
  const vk = key.toUpperCase().charCodeAt(0);
  const base = {
    modifiers: 2, key: key, code: code,
    windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
  };
  await browser.send("Input.dispatchKeyEvent", Object.assign({ type: "keyDown" }, base));
  await browser.send("Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, base));
}

const HELPERS = `(function () {
  var test = window.__pactTest = window.__pactTest || {};
  test.send = function (target, type, x, y, extra) {
    var init = {
      bubbles: true, cancelable: true, pointerType: "mouse", button: 0, pointerId: 7,
      clientX: x, clientY: y, shiftKey: false
    };
    Object.keys(extra || {}).forEach(function (key) { init[key] = extra[key]; });
    target.dispatchEvent(new PointerEvent(type, init));
  };
  test.dayWidth = function () {
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--day-w"));
  };
  test.block = function (id) {
    return document.querySelector('.blk[data-assignment="' + id + '"]');
  };
  test.pointOf = function (id) {
    var el = test.block(id);
    if (!el) return null;
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  test.rowRect = function (personId) {
    var row = document.querySelector('.row[data-person="' + personId + '"]');
    return row ? row.getBoundingClientRect() : null;
  };
  test.gridX = function (dayIndex) {
    var head = document.querySelector('.tl__heads').getBoundingClientRect();
    return head.right + dayIndex * test.dayWidth();
  };
  test.gridPoint = function (personId, dayIndex) {
    var r = test.rowRect(personId);
    return { x: test.gridX(dayIndex) + test.dayWidth() / 2, y: r.top + r.height / 2 };
  };
  test.shiftClick = function (id) {
    var p = test.pointOf(id);
    var el = test.block(id);
    test.send(el, "pointerdown", p.x, p.y, { shiftKey: true });
    test.send(window, "pointerup", p.x, p.y, { shiftKey: true });
    return true;
  };
  test.dragBlock = function (id, opts) {
    var p = test.pointOf(id);
    var el = test.block(id);
    var o = opts || {};
    var dx = (o.days || 0) * test.dayWidth();
    var dy = 0;
    if (o.targetPerson) {
      var rr = test.rowRect(o.targetPerson);
      dy = (rr.top + rr.height / 2) - p.y;
    } else if (o.rowDelta || o.overflowTop || o.overflowBottom) {
      var row = el.closest(".row");
      var rows = [].slice.call(document.querySelectorAll(".tl__body .row"));
      var source = rows.indexOf(row);
      var target = Math.max(0, Math.min(rows.length - 1, source + o.rowDelta));
      if (o.overflowTop) dy = rows[0].getBoundingClientRect().top - 40 - p.y;
      else if (o.overflowBottom) dy = rows[rows.length - 1].getBoundingClientRect().bottom + 40 - p.y;
      else {
        var tr = rows[target].getBoundingClientRect();
        dy = (tr.top + tr.height / 2) - p.y;
      }
    }
    var x1 = p.x + dx, y1 = p.y + dy;
    test.send(el, "pointerdown", p.x, p.y);
    test.send(window, "pointermove", p.x + Math.sign(dx || 1) * 6, p.y + Math.sign(dy || 1) * 6);
    test.send(window, "pointermove", x1, y1);
    test.send(window, "pointerup", x1, y1);
    return { x1: x1, y1: y1 };
  };
  test.boxSelect = function (fromPerson, toPerson, fromDay, toDay) {
    var row = document.querySelector('.row[data-person="' + fromPerson + '"]');
    var x0 = test.gridX(fromDay), y0 = test.rowRect(fromPerson).top + 4;
    var x1 = test.gridX(toDay), y1 = test.rowRect(toPerson).bottom - 4;
    test.send(row, "pointerdown", x0, y0, { shiftKey: true });
    test.send(window, "pointermove", x0 + (x1 - x0) * 0.5, y0 + (y1 - y0) * 0.5, { shiftKey: true });
    var box = document.querySelector(".box-select");
    var boxRect = box ? box.getBoundingClientRect() : null;
    test.send(window, "pointermove", x1, y1, { shiftKey: true });
    box = document.querySelector(".box-select");
    boxRect = box ? box.getBoundingClientRect() : boxRect;
    test.send(window, "pointerup", x1, y1, { shiftKey: true });
    return boxRect ? { width: boxRect.width, height: boxRect.height } : null;
  };
  test.key = function (key, extra, target) {
    var init = { key: key, bubbles: true, cancelable: true };
    Object.keys(extra || {}).forEach(function (name) { init[name] = extra[name]; });
    var node = target || document;
    node.dispatchEvent(new KeyboardEvent("keydown", init));
    return true;
  };
  test.pointerAt = function (personId, dayIndex) {
    var p = test.gridPoint(personId, dayIndex);
    test.send(window, "pointermove", p.x, p.y);
    return p;
  };
  test.pointerAtBlock = function (id) {
    var p = test.pointOf(id);
    test.send(window, "pointermove", p.x, p.y);
    return p;
  };
  test.pointerAtBlockWithStart = function (personId, startIndex) {
    var row = document.querySelector('.row[data-person="' + personId + '"]');
    if (!row) return null;
    var blocks = [].slice.call(row.querySelectorAll(".blk[data-assignment]"));
    var hit = blocks.filter(function (b) {
      return b.style.getPropertyValue("--i") === String(startIndex);
    })[0];
    if (!hit) return null;
    var r = hit.getBoundingClientRect();
    var p = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    test.send(window, "pointermove", p.x, p.y);
    return p;
  };
  test.selectionState = function () {
    var selected = [].slice.call(document.querySelectorAll(".blk.is-multi-selected"))
      .map(function (b) { return b.getAttribute("data-assignment"); }).sort();
    var pill = document.getElementById("selection-pill");
    return {
      selected: selected,
      pillHidden: pill ? pill.hidden : null,
      count: pill && pill.querySelector(".selection-pill__count")
        ? pill.querySelector(".selection-pill__count").textContent : ""
    };
  };
  test.previews = function () {
    return [].slice.call(document.querySelectorAll(".tl__body .row > .preview")).map(function (node) {
      var row = node.closest(".row");
      var r = node.getBoundingClientRect();
      var rowRect = row.getBoundingClientRect();
      var label = node.querySelector(".preview__label");
      var dayW = test.dayWidth();
      return {
        person: row.getAttribute("data-person"),
        i: Number(node.style.getPropertyValue("--i")),
        n: Number(node.style.getPropertyValue("--n")),
        bottom: parseFloat(node.style.getPropertyValue("--blk-bottom")),
        height: parseFloat(node.style.getPropertyValue("--blk-height")),
        ink: node.style.getPropertyValue("--block-ink"),
        label: label ? label.textContent : "",
        left: Math.round(r.left - rowRect.left),
        width: Math.round(r.width),
        dayWidth: dayW,
        pointerEvents: getComputedStyle(node).pointerEvents,
        hasAssignment: node.hasAttribute("data-assignment"),
        classes: node.className
      };
    });
  };
  test.dropRows = function () {
    return [].slice.call(document.querySelectorAll(".tl__body .row.is-drop"))
      .map(function (row) { return row.getAttribute("data-person"); }).sort();
  };
  return true;
})()`;

async function installHelpers(browser) {
  await browser.evaluate(HELPERS);
  await pinMarker(browser);
}

// Put the Marker on the fixture's fixed weekday, and keep the whole fixture in
// view so a click on a day coordinate lands on the drawn grid.
async function pinMarker(browser) {
  const at = await browser.evaluate(`(function () {
    var root = document.documentElement;
    // The Marker's left edge animates; snap it so a fast run cannot hit the
    // moving line instead of the block under the pointer.
    root.classList.add("is-dragging");
    var x = window.__pactTest.gridX(${MARKER_DAY}) + window.__pactTest.dayWidth() / 2;
    var axis = document.querySelector('.tl__axis');
    var r = axis.getBoundingClientRect();
    axis.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: r.top + r.height / 2 }));
    var scroller = document.getElementById('scroller');
    if (scroller) scroller.scrollLeft = 0;
    var value = document.querySelector('.marker').getAttribute('aria-valuenow');
    // Resetting the scroller schedules a scroll event; the app closes an open
    // panel on a grid scroll, so let that event land before a panel opens.
    return new Promise(function (resolve) {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          setTimeout(function () {
            root.classList.remove("is-dragging");
            resolve(value);
          }, 50);
        });
      });
    });
  })()`);
  assert.equal(at, String(MARKER_DAY), "the Marker did not land on the fixture's weekday");
}

async function selection(browser) {
  return browser.evaluate("window.__pactTest.selectionState()");
}

async function previewState(browser) {
  return browser.evaluate("({ previews: window.__pactTest.previews(), dropRows: window.__pactTest.dropRows() })");
}

function previewsByPerson(previews) {
  const out = {};
  previews.forEach((preview) => { out[preview.person] = preview; });
  return out;
}

test("Assignment multi-select on the grid, measured in a browser", { skip: SKIP }, async (t) => {
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  try {
    await t.test("Shift-click toggles, the pill counts, and selected blocks share the thin single-selection outline", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);

      // Toggle Show archived on so the archived block is drawn for the ring
      // comparison and the later bulk Delete case.
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
      await browser.evaluate("document.getElementById('option-archived').click(); true");
      await until(browser, "!!document.querySelector('.blk.is-archived[data-assignment=\"arch\"]')",
        "the archived Assignment never drew");
      await browser.evaluate("document.getElementById('options-btn').click(); true");

      const styles = await browser.evaluate(`(function () {
        function measure(id) {
          var el = document.querySelector('.blk[data-assignment="' + id + '"]');
          var s = getComputedStyle(el);
          return {
            outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth, outlineColor: s.outlineColor,
            boxShadow: s.boxShadow, zIndex: s.zIndex,
            archived: el.classList.contains("is-archived")
          };
        }
        return { plain: measure("a1"), archived: measure("arch"), hoverRule: true };
      })()`);
      assert.equal(styles.plain.outlineStyle, "none");
      assert.equal(styles.archived.outlineStyle, "dashed");
      assert.equal(styles.archived.archived, true);

      assert.equal(await browser.evaluate("window.__pactTest.shiftClick('a1')"), true);
      let state = await selection(browser);
      assert.deepEqual(state.selected, ["a1"]);
      assert.equal(state.pillHidden, false);
      assert.equal(state.count, "1 selected");
      const selectedStyle = await browser.evaluate(`(function () {
        var s = getComputedStyle(document.querySelector('.blk[data-assignment="a1"]'));
        return { outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth,
          outlineOffset: s.outlineOffset, boxShadow: s.boxShadow, zIndex: s.zIndex };
      })()`);
      assert.equal(selectedStyle.outlineStyle, "solid");
      assert.equal(selectedStyle.outlineWidth, "1px");
      assert.equal(selectedStyle.outlineOffset, "2px");
      assert.equal(selectedStyle.boxShadow, "none");
      assert.equal(selectedStyle.zIndex, styles.plain.zIndex);

      await browser.evaluate("window.__pactTest.shiftClick('a2')");
      state = await selection(browser);
      assert.deepEqual(state.selected, ["a1", "a2"]);
      assert.equal(state.count, "2 selected");

      await browser.evaluate("window.__pactTest.shiftClick('a1')");
      state = await selection(browser);
      assert.deepEqual(state.selected, ["a2"]);
      assert.equal(state.count, "1 selected");

      await browser.evaluate("window.__pactTest.key('Escape')");
      state = await selection(browser);
      assert.deepEqual(state.selected, []);
      assert.equal(state.pillHidden, true);

      // An archived block in the selection keeps the archived dashed outline
      // exactly as a single selected archived block does, with no halo.
      await browser.evaluate("window.__pactTest.shiftClick('arch')");
      state = await selection(browser);
      assert.deepEqual(state.selected, ["arch"]);
      const archivedStyle = await browser.evaluate(`(function () {
        var s = getComputedStyle(document.querySelector('.blk[data-assignment="arch"]'));
        return { outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth,
          outlineOffset: s.outlineOffset, boxShadow: s.boxShadow };
      })()`);
      assert.equal(archivedStyle.outlineStyle, "dashed");
      assert.equal(archivedStyle.outlineWidth, "1px");
      assert.equal(archivedStyle.outlineOffset, "2px");
      assert.equal(archivedStyle.boxShadow, "none");
      await browser.evaluate("window.__pactTest.key('Escape')");
    });

    await t.test("Shift-drag draws a selection box and selects every block it touches", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);

      const box = await browser.evaluate("window.__pactTest.boxSelect('anna', 'ben', 5, 9)");
      assert.ok(box && box.width > 0 && box.height > 0, "the selection box was not drawn while dragging");
      assert.equal(await browser.evaluate("!!document.querySelector('.box-select')"), false,
        "the selection box stayed after release");
      let state = await selection(browser);
      assert.deepEqual(state.selected, ["a1", "a2"]);
      assert.equal(state.count, "2 selected");
      assert.equal(await browser.evaluate("!!document.querySelector('.panel')"), false,
        "Shift-drag opened a panel");
      assert.equal(await browser.evaluate("!!document.querySelector('.range-band')"), false,
        "Shift-drag drew a date range");

      // The pill's Clear affordance clears the selection.
      await browser.evaluate("document.querySelector('.selection-pill__clear').click()");
      state = await selection(browser);
      assert.deepEqual(state.selected, []);
      assert.equal(state.pillHidden, true);
    });

    await t.test("dragging a selected block moves the whole group, updates over-allocation, and Undo restores it in one step", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      await browser.evaluate("window.__pactTest.shiftClick('a1'); window.__pactTest.shiftClick('a3')");
      let state = await selection(browser);
      assert.deepEqual(state.selected, ["a1", "a3"]);
      const before = await planAssignments(app.base);
      assert.equal(assignmentOf(before, "a1").personId, "anna");
      assert.equal(assignmentOf(before, "a3").personId, "cara");
      assert.equal(await browser.evaluate("document.querySelector('[data-fig=\"ben\"]').textContent"), "50/50%");

      // Left one day and down one Person row: a1 lands on Ben beside Ben's a2
      // (over his 50% Availability), a3 lands on Dan.
      await browser.evaluate("window.__pactTest.dragBlock('a1', { days: -1, targetPerson: 'ben' })");
      await waitFor(async () => {
        const list = await planAssignments(app.base);
        return assignmentOf(list, "a1").personId === "ben";
      }, "the group move never reached the plan");

      const moved = await planAssignments(app.base);
      assert.equal(assignmentOf(moved, "a1").start, day(-1));
      assert.equal(assignmentOf(moved, "a1").end, day(1));
      assert.equal(assignmentOf(moved, "a1").personId, "ben");
      assert.equal(assignmentOf(moved, "a3").start, day(3));
      assert.equal(assignmentOf(moved, "a3").end, day(4));
      assert.equal(assignmentOf(moved, "a3").personId, "dan");
      assert.equal(assignmentOf(moved, "a2").personId, "ben", "the unselected block moved");
      assert.equal(app.store.historyDepth().undo, 1, "the group move was not one history step");

      await until(browser, "document.querySelector('.row[data-person=\"ben\"] .blk[data-assignment=\"a1\"]') && document.querySelector('.row[data-person=\"dan\"] .blk[data-assignment=\"a3\"]')",
        "the moved blocks never redrew in their new rows");
      state = await selection(browser);
      assert.deepEqual(state.selected, ["a1", "a3"], "the selection did not stay after the move");
      assert.equal(state.count, "2 selected");
      assert.equal(await browser.evaluate("document.querySelector('[data-fig=\"ben\"]').textContent"), "100/50%",
        "Ben's row figure did not update after the group move");
      assert.equal(await browser.evaluate("document.querySelector('[data-fig=\"ben\"]').classList.contains('is-over')"), true);
      assert.ok(await browser.evaluate("document.querySelectorAll('.blk__hatch').length") > 0,
        "the over-allocation hatch did not appear after the group move");

      // Undo clears the selection, restores both blocks and the row figure.
      await browser.evaluate("document.getElementById('undo-btn').click()");
      await waitFor(async () => {
        const list = await planAssignments(app.base);
        return assignmentOf(list, "a1").personId === "anna";
      }, "Undo did not restore the group move");
      const undone = await planAssignments(app.base);
      assert.equal(assignmentOf(undone, "a1").start, day(0));
      assert.equal(assignmentOf(undone, "a3").personId, "cara");
      await until(browser, "document.getElementById('selection-pill').hidden", "Undo did not clear the selection");
      await until(browser, "document.querySelector('[data-fig=\"ben\"]').textContent === '50/50%'",
        "Ben's row figure did not return to its value after Undo");

      // Redo puts the whole group back in one step too, with the selection
      // still cleared.
      await browser.evaluate("document.getElementById('redo-btn').click()");
      await waitFor(async () => {
        const list = await planAssignments(app.base);
        return assignmentOf(list, "a1").personId === "ben";
      }, "Redo did not reapply the group move");
      assert.equal((await selection(browser)).pillHidden, true);
    });

    await t.test("the group stops at the period edge and the first and last rows", async () => {
      // Period edge: select a1 (days 0..2) and a3 (days 4..5) and drag far right.
      let app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      await browser.evaluate("window.__pactTest.shiftClick('a1'); window.__pactTest.shiftClick('a3')");
      await browser.evaluate("window.__pactTest.dragBlock('a1', { days: 50 })");
      await waitFor(async () => {
        const list = await planAssignments(app.base);
        return assignmentOf(list, "a3").end === day(14);
      }, "the group move at the period edge never landed");
      let list = await planAssignments(app.base);
      // Latest end was day 5, period ends day 14: shared delta +9.
      assert.equal(assignmentOf(list, "a1").start, day(9));
      assert.equal(assignmentOf(list, "a1").end, day(11));
      assert.equal(assignmentOf(list, "a3").start, day(13));
      assert.equal(assignmentOf(list, "a3").end, day(14));
      assert.equal(app.store.historyDepth().undo, 1);

      // First row: a1 (row 0) and a2 (row 1), drag grabbed a2 to the top row.
      app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      await browser.evaluate("window.__pactTest.shiftClick('a1'); window.__pactTest.shiftClick('a2')");
      const beforeTop = await planAssignments(app.base);
      await browser.evaluate("window.__pactTest.dragBlock('a2', { overflowTop: true })");
      await new Promise((resolve) => setTimeout(resolve, 250));
      const afterTop = await planAssignments(app.base);
      assert.deepEqual(afterTop, beforeTop, "the group moved partly above the first row");
      assert.equal(app.store.historyDepth().undo, 0);

      // Last row: a1 (row 0) and a2 (row 1) dragged far below the last row:
      // four rows cap the shared delta at +2, landing on rows 2 and 3.
      await browser.evaluate("window.__pactTest.dragBlock('a1', { overflowBottom: true })");
      await waitFor(async () => {
        const now = await planAssignments(app.base);
        return assignmentOf(now, "a1").personId === "cara";
      }, "the group move at the last row never landed");
      const atBottom = await planAssignments(app.base);
      assert.equal(assignmentOf(atBottom, "a1").personId, "cara");
      assert.equal(assignmentOf(atBottom, "a2").personId, "dan");
      assert.equal(app.store.historyDepth().undo, 1);
    });

    await t.test("bulk Delete removes selected live and archived Assignments, names the count, and Undo restores all", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
      await browser.evaluate("document.getElementById('option-archived').click(); true");
      await until(browser, "!!document.querySelector('.blk.is-archived[data-assignment=\"arch\"]')",
        "the archived Assignment never drew");
      await browser.evaluate("document.getElementById('options-btn').click(); true");

      await browser.evaluate("window.__pactTest.shiftClick('a4'); window.__pactTest.shiftClick('arch')");
      let state = await selection(browser);
      assert.deepEqual(state.selected, ["a4", "arch"]);
      await browser.evaluate("window.__pactTest.pointerAt('dan', 15)");
      await browser.evaluate("window.__pactTest.key('Delete')");
      await waitFor(async () => {
        const list = await planAssignments(app.base);
        return !assignmentOf(list, "a4") && !assignmentOf(list, "arch");
      }, "bulk Delete did not remove both selected Assignments");
      const gone = await planAssignments(app.base);
      assert.ok(assignmentOf(gone, "a1"), "bulk Delete removed an unselected Assignment");
      await until(browser, "document.getElementById('pact-toast') && document.getElementById('pact-toast').textContent === 'Deleted 2 Assignments'",
        "the bulk Delete toast did not name the count");
      state = await selection(browser);
      assert.deepEqual(state.selected, [], "bulk Delete did not clear the selection");
      assert.equal(state.pillHidden, true);
      assert.equal(app.store.historyDepth().undo, 1);

      await browser.evaluate("window.__pactTest.key('z', { ctrlKey: true })");
      await waitFor(async () => {
        const list = await planAssignments(app.base);
        return !!assignmentOf(list, "a4") && !!assignmentOf(list, "arch");
      }, "Undo did not restore the bulk Delete");
      const restored = await planAssignments(app.base);
      assert.equal(assignmentOf(restored, "arch").archived, true);
    });

    await t.test("real Ctrl+C and Ctrl+V paste the selected group with feedback, relative dates and rows, and Undo restores them", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      // a1 is Anna day 0..2 (relative day 0, row 0); a2 is Ben day 0..3
      // (relative day 0, row 1). Copy the group and paste anchored at Cara
      // row and day +7: the new blocks land on Cara and Dan.
      await browser.evaluate("window.__pactTest.shiftClick('a1'); window.__pactTest.shiftClick('a2')");
      await browser.evaluate("window.__pactTest.pointerAt('anna', 6)");
      await pressControl(browser, "c");
      assert.deepEqual((await selection(browser)).selected, ["a1", "a2"], "Copy did not keep the selection");
      await until(browser, "document.getElementById('pact-toast') && document.getElementById('pact-toast').textContent === 'Copied 2 Assignments'",
        "the group copy did not confirm what it held");
      const pointer = await browser.evaluate("window.__pactTest.pointerAt('cara', 12)");
      assert.ok(pointer);
      await pressControl(browser, "v");
      await waitFor(async () => (await planAssignments(app.base)).length === 7,
        "the group paste did not create two Assignments");
      const after = await planAssignments(app.base);
      const pasted = after.filter((a) => !["a1", "a2", "a3", "a4", "arch"].includes(a.id));
      assert.equal(pasted.length, 2);
      const byPerson = {};
      pasted.forEach((a) => { byPerson[a.personId] = a; });
      assert.ok(byPerson.cara && byPerson.dan, "the pasted group was not placed on the anchored rows");
      assert.equal(byPerson.cara.projectId, "atlas");
      assert.equal(byPerson.cara.start, day(7));
      assert.equal(byPerson.cara.end, day(9));
      assert.equal(byPerson.dan.projectId, "borealis");
      assert.equal(byPerson.dan.start, day(7));
      assert.equal(byPerson.dan.end, day(10));
      assert.equal(app.store.historyDepth().undo, 1);
      await until(browser, "document.getElementById('pact-toast') && document.getElementById('pact-toast').textContent === 'Pasted 2 Assignments'",
        "the group paste did not confirm the new blocks");
      await until(browser, "document.getElementById('selection-pill') && !document.getElementById('selection-pill').hidden",
        "the pasted group was not selected");
      const state = await selection(browser);
      assert.deepEqual(state.selected, pasted.map((a) => a.id).sort(),
        "the new pasted blocks were not the selection");
      assert.equal(state.count, "2 selected");

      // Undo removes the whole pasted group in one step and leaves the source
      // assignments untouched, clearing the selection as it goes.
      await browser.evaluate("document.getElementById('undo-btn').click()");
      await waitFor(async () => (await planAssignments(app.base)).length === 5,
        "Undo did not remove the pasted group");
      const restored = await planAssignments(app.base);
      assert.equal(assignmentOf(restored, "a1").start, day(0));
      assert.equal(assignmentOf(restored, "a2").personId, "ben");
      assert.equal(restored.some((a) => pasted.some((p) => p.id === a.id)), false,
        "an undone pasted Assignment is still on the plan");
      await until(browser, "document.getElementById('selection-pill').hidden",
        "Undo did not clear the pasted selection");
      assert.equal(app.store.historyDepth().undo, 0);
    });

    await t.test("a held group ghosts every copy onto its target row and day, follows the pointer, and clears on Escape or leaving the grid", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      await browser.evaluate("window.__pactTest.shiftClick('a1'); window.__pactTest.shiftClick('a2')");
      await browser.evaluate("window.__pactTest.pointerAt('anna', 6)");
      await pressControl(browser, "c");
      await until(browser, "document.getElementById('pact-toast') && document.getElementById('pact-toast').textContent === 'Copied 2 Assignments'",
        "the group copy did not confirm what it held");

      // Anchor at Cara day index 7: a1 (Atlas, 3 days, 50%) lands on Cara
      // days 7..9, and a2 (Borealis, 4 days, 50%) lands on Dan days 7..10.
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      let state = await previewState(browser);
      assert.equal(state.previews.length, 2, "a held group did not ghost every copied Assignment");
      assert.deepEqual(state.dropRows, ["cara", "dan"], "the group did not tint every destination row");
      const first = previewsByPerson(state.previews);
      assert.deepEqual(Object.keys(first).sort(), ["cara", "dan"]);
      assert.equal(first.cara.i, 7, "the Atlas copy did not land on the pointer's day");
      assert.equal(first.cara.n, 3, "the Atlas copy did not show its own length");
      assert.equal(first.cara.ink, "var(--proj-0)", "the Atlas copy did not carry its Project colour");
      assert.equal(first.cara.label, rangeLabel(2, 4), "the Atlas copy did not name its landing dates");
      assert.equal(first.dan.i, 7, "the Borealis copy did not land on the pointer's day");
      assert.equal(first.dan.n, 4, "the Borealis copy did not show its own length");
      assert.equal(first.dan.ink, "var(--proj-1)", "the Borealis copy did not carry its Project colour");
      assert.equal(first.dan.label, rangeLabel(2, 5), "the Borealis copy did not name its landing dates");
      state.previews.forEach((preview) => {
        assert.equal(preview.classes, "preview");
        assert.equal(preview.hasAssignment, false, "a paste ghost was built as a real Assignment block");
        assert.equal(preview.pointerEvents, "none", "a paste ghost took pointer hit-testing");
        assert.ok(Math.abs(preview.left - preview.i * preview.dayWidth) <= 1,
          "the ghost did not sit on its target day: " + JSON.stringify(preview));
        assert.ok(Math.abs(preview.width - preview.n * preview.dayWidth) <= 1,
          "the ghost did not span its length: " + JSON.stringify(preview));
        assert.ok(preview.height >= 24 && preview.height <= 27,
          "the ghost height did not follow the 50% share: " + preview.height);
      });

      // Moving the pointer moves every ghost and its row tint: anchored on Ben
      // day index 1, Atlas lands on Ben days 1..3 and Borealis on Cara 1..4.
      await browser.evaluate("window.__pactTest.pointerAt('ben', 1)");
      state = await previewState(browser);
      assert.equal(state.previews.length, 2);
      assert.deepEqual(state.dropRows, ["ben", "cara"], "moving the pointer did not move the row tints");
      const moved = previewsByPerson(state.previews);
      assert.deepEqual(Object.keys(moved).sort(), ["ben", "cara"]);
      assert.equal(moved.ben.i, 1);
      assert.equal(moved.ben.n, 3);
      assert.equal(moved.ben.ink, "var(--proj-0)");
      assert.equal(moved.ben.label, rangeLabel(-4, -2));
      assert.equal(moved.cara.i, 1);
      assert.equal(moved.cara.n, 4);
      assert.equal(moved.cara.ink, "var(--proj-1)");
      assert.equal(moved.cara.label, rangeLabel(-4, -1));

      // Leaving the grid, and then the page, clears every ghost and tint.
      await browser.evaluate("window.__pactTest.send(window, 'pointermove', 5, 5)");
      state = await previewState(browser);
      assert.equal(state.previews.length, 0, "moving off the grid left group ghosts");
      assert.deepEqual(state.dropRows, [], "moving off the grid left a row tint");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      assert.equal((await previewState(browser)).previews.length, 2);
      await browser.evaluate("document.documentElement.dispatchEvent(new PointerEvent('pointerleave')); true");
      state = await previewState(browser);
      assert.equal(state.previews.length, 0, "the pointer leaving the page left group ghosts");
      assert.deepEqual(state.dropRows, [], "the pointer leaving the page left a row tint");

      // Escape clears the selection first, then the held group with its ghosts
      // and tints.
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      assert.equal((await previewState(browser)).previews.length, 2);
      await browser.evaluate("window.__pactTest.key('Escape')");
      assert.equal((await previewState(browser)).previews.length, 2,
        "the first Escape dropped the held group before the selection");
      await browser.evaluate("window.__pactTest.key('Escape')");
      state = await previewState(browser);
      assert.equal(state.previews.length, 0, "Escape left group ghosts behind");
      assert.deepEqual(state.dropRows, [], "Escape left a row tint behind");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      assert.equal((await previewState(browser)).previews.length, 0,
        "the cleared group came back on the next pointer move");
    });

    await t.test("group paste ghosts clear for a refused or out-of-bounds target and after the paste", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      await browser.evaluate("window.__pactTest.shiftClick('a1'); window.__pactTest.shiftClick('a2')");
      await browser.evaluate("window.__pactTest.pointerAt('anna', 6)");
      await pressControl(browser, "c");
      await until(browser, "document.getElementById('pact-toast') && document.getElementById('pact-toast').textContent === 'Copied 2 Assignments'",
        "the group copy did not confirm what it held");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      assert.equal((await previewState(browser)).previews.length, 2);

      // A two-row group has nowhere to fit when the Filter leaves one row.
      await browser.evaluate(`(function () {
        var input = document.getElementById("filter-input");
        input.value = "person: Cara";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()`);
      await until(browser, "document.querySelectorAll('.tl__body .row').length === 1",
        "the Filter did not narrow the grid to one Person row");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      let state = await previewState(browser);
      assert.equal(state.previews.length, 0, "a group too tall for the visible rows still drew ghosts");
      assert.deepEqual(state.dropRows, [], "a group too tall for the visible rows still tinted a row");

      await browser.evaluate("document.getElementById('filter-clear').click()");
      await browser.evaluate("document.getElementById('filter-input').blur(); true");
      await until(browser, "!!document.querySelector('.row[data-person=\"dan\"]')",
        "clearing the Filter did not restore the rows");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      assert.equal((await previewState(browser)).previews.length, 2,
        "clearing the Filter did not restore the group ghosts");

      // With Assignments hidden the grid refuses every create, so the group
      // ghosts and tints stand down and return when the blocks do.
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
      await browser.evaluate("document.getElementById('option-assignments').click(); true");
      await until(browser, "!document.querySelector('.blk[data-assignment=\"a1\"]')",
        "hiding Assignments did not remove the blocks");
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      state = await previewState(browser);
      assert.equal(state.previews.length, 0, "a refused target row still drew group ghosts");
      assert.deepEqual(state.dropRows, [], "a refused target row still tinted a row");

      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
      await browser.evaluate("document.getElementById('option-assignments').click(); true");
      await until(browser, "!!document.querySelector('.blk[data-assignment=\"a1\"]')",
        "turning Assignments back on did not redraw the blocks");
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      assert.equal((await previewState(browser)).previews.length, 2,
        "the ghosts did not return when the blocks did");

      await pressControl(browser, "v");
      await waitFor(async () => (await planAssignments(app.base)).length === 7,
        "the group paste did not create two Assignments");
      await until(browser, "document.querySelectorAll('.preview').length === 0",
        "the group paste left a ghost behind");
      state = await previewState(browser);
      assert.equal(state.previews.length, 0);
      assert.deepEqual(state.dropRows, [], "the group paste left a row tint behind");
    });

    await t.test("single Assignment paste ghosts and Project and Person clipboard previews still work", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);

      await browser.evaluate("window.__pactTest.pointerAtBlock('a1')");
      await pressControl(browser, "c");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      let state = await previewState(browser);
      assert.equal(state.previews.length, 1, "a held Assignment did not draw its single ghost");
      assert.deepEqual(state.dropRows, ["cara"]);
      assert.equal(state.previews[0].person, "cara");
      assert.equal(state.previews[0].i, 7);
      assert.equal(state.previews[0].n, 3);
      assert.equal(state.previews[0].ink, "var(--proj-0)");
      assert.equal(state.previews[0].label, rangeLabel(2, 4));
      assert.equal(state.previews[0].pointerEvents, "none");

      await browser.evaluate("window.__pactTest.pointerAt('dan', 1)");
      state = await previewState(browser);
      assert.equal(state.previews.length, 1, "the single ghost did not follow the pointer");
      assert.equal(state.previews[0].person, "dan");
      assert.equal(state.previews[0].i, 1);
      assert.equal(state.previews[0].label, rangeLabel(-4, -2));
      assert.deepEqual(state.dropRows, ["dan"]);
      await browser.evaluate("window.__pactTest.send(window, 'pointermove', 5, 5)");
      state = await previewState(browser);
      assert.equal(state.previews.length, 0, "moving off the grid left the single ghost");
      assert.deepEqual(state.dropRows, []);
      await browser.evaluate("window.__pactTest.pointerAt('dan', 1)");
      assert.equal((await previewState(browser)).previews.length, 1);
      await browser.evaluate("window.__pactTest.key('Escape')");
      state = await previewState(browser);
      assert.equal(state.previews.length, 0, "Escape left the single ghost behind");
      assert.deepEqual(state.dropRows, []);

      // A held Project tints only its rail row and draws no Assignment ghost,
      // even when the pointer moves over the grid afterwards.
      const rail = await browser.evaluate(`(function () {
        var item = document.querySelector('.stack__item[data-project="atlas"]');
        if (!item) return null;
        var r = item.getBoundingClientRect();
        var x = r.left + r.width / 2, y = r.top + r.height / 2;
        window.__pactTest.send(window, 'pointermove', x, y);
        return { x: x, y: y };
      })()`);
      assert.ok(rail, "the Project rail row was not found");
      await pressControl(browser, "c");
      await until(browser, "document.getElementById('pact-toast') && document.getElementById('pact-toast').textContent === 'Copied Atlas'",
        "the Project copy did not confirm what it held");
      assert.equal((await previewState(browser)).previews.length, 0,
        "a held Project drew an Assignment ghost");
      assert.equal(await browser.evaluate("document.querySelector('.stack__item[data-project=\"atlas\"]').classList.contains('is-drop')"), true,
        "a held Project did not tint its rail row");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      state = await previewState(browser);
      assert.equal(state.previews.length, 0, "a held Project drew a ghost over the grid");
      assert.deepEqual(state.dropRows, [], "a held Project tinted a grid row");
      assert.equal(await browser.evaluate("document.querySelector('.stack__item[data-project=\"atlas\"]').classList.contains('is-drop')"), false,
        "a held Project kept its rail tint over the grid");

      // A held Person tints only their row header and draws no ghost either.
      await browser.evaluate(`(function () {
        var head = document.querySelector('.rowhead[data-person="anna"]');
        var r = head.getBoundingClientRect();
        window.__pactTest.send(window, 'pointermove', r.left + r.width / 2, r.top + r.height / 2);
        return true;
      })()`);
      await pressControl(browser, "c");
      await until(browser, "document.getElementById('pact-toast') && document.getElementById('pact-toast').textContent === 'Copied \"Anna Meier\"'",
        "the Person copy did not confirm what it held");
      assert.equal((await previewState(browser)).previews.length, 0,
        "a held Person drew an Assignment ghost");
      assert.equal(await browser.evaluate("document.querySelector('.rowhead[data-person=\"anna\"]').classList.contains('is-drop')"), true,
        "a held Person did not tint their row header");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 7)");
      state = await previewState(browser);
      assert.equal(state.previews.length, 0, "a held Person drew a ghost over the grid");
      assert.deepEqual(state.dropRows, [], "a held Person tinted a grid row");
    });

    await t.test("the keyboard toggles the focused block, Enter opens its panel, and Escape clears", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      await browser.evaluate(`(function () {
        window.__pactTest.block("a1").focus();
        window.__pactTest.key(" ", { shiftKey: true }, window.__pactTest.block("a1"));
        window.__pactTest.block("a2").focus();
        window.__pactTest.key("Enter", { shiftKey: true }, window.__pactTest.block("a2"));
        return true;
      })()`);
      let state = await selection(browser);
      assert.deepEqual(state.selected, ["a1", "a2"]);
      assert.equal(state.count, "2 selected");

      await browser.evaluate(`(function () {
        window.__pactTest.block("a3").focus();
        window.__pactTest.key("Enter", {}, window.__pactTest.block("a3"));
        return true;
      })()`);
      await until(browser, "!!document.querySelector('.panel')", "Enter on a focused block did not open its panel");
      assert.deepEqual((await selection(browser)).selected, ["a1", "a2"],
        "opening a panel dropped the selection");
      await browser.evaluate("window.__pactTest.key('Escape')");
      await until(browser, "!document.querySelector('.panel')", "Escape did not close the Assignment panel");
      assert.deepEqual((await selection(browser)).selected, ["a1", "a2"],
        "the first Escape closed the panel but also dropped the selection");
      await browser.evaluate("window.__pactTest.key('Escape')");
      state = await selection(browser);
      assert.deepEqual(state.selected, []);
      assert.equal(state.pillHidden, true);
    });

    await t.test("Filter, Show archived, Zoom, Grid spacing, the Assignments toggle and the Report switch clear the selection", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);

      await browser.evaluate("window.__pactTest.shiftClick('a1')");
      assert.deepEqual((await selection(browser)).selected, ["a1"]);
      await browser.evaluate(`(function () {
        var input = document.getElementById("filter-input");
        input.value = "Atlas";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()`);
      await until(browser, "document.getElementById('selection-pill').hidden", "the Filter did not clear the selection");
      await browser.evaluate("document.getElementById('filter-clear').click()");
      await until(browser, "!!document.querySelector('.blk[data-assignment=\"a2\"]')",
        "clearing the Filter did not redraw the full grid");

      await browser.evaluate("window.__pactTest.shiftClick('a1')");
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
      await browser.evaluate("document.getElementById('option-archived').click(); true");
      await until(browser, "document.getElementById('selection-pill').hidden",
        "Show archived did not clear the selection");
      await browser.evaluate("document.getElementById('option-archived').click(); true");
      await until(browser, "!document.querySelector('.blk.is-archived[data-assignment=\"arch\"]')",
        "Show archived off did not hide the archived block");
      await browser.evaluate("document.getElementById('options-btn').click(); true");

      await browser.evaluate("window.__pactTest.shiftClick('a1')");
      await browser.evaluate("document.querySelector('.zoom__btn[data-zoom=\"week\"]').click(); true");
      await until(browser, "document.getElementById('selection-pill').hidden", "Zoom did not clear the selection");
      await browser.evaluate("document.querySelector('.zoom__btn[data-zoom=\"day\"]').click(); true");
      await until(browser, "parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--day-w')) === 24",
        "returning to Day zoom did not restore the spacing");

      await browser.evaluate("window.__pactTest.shiftClick('a1')");
      await browser.evaluate("document.getElementById('spacing-increase').click(); true");
      await until(browser, "document.getElementById('selection-pill').hidden",
        "Grid spacing did not clear the selection");
      await browser.evaluate("document.getElementById('spacing-decrease').click(); true");

      await browser.evaluate("window.__pactTest.shiftClick('a1')");
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
      await browser.evaluate("document.getElementById('option-assignments').click(); true");
      await until(browser, "document.getElementById('selection-pill').hidden",
        "the Assignments toggle did not clear the selection");
      await browser.evaluate("document.getElementById('option-assignments').click(); true");
      await until(browser, "!!document.querySelector('.blk[data-assignment=\"a1\"]')",
        "turning Assignments back on did not redraw the blocks");
      await browser.evaluate("document.getElementById('options-btn').click(); true");

      await browser.evaluate("window.__pactTest.shiftClick('a1')");
      await openApp(browser, app.base, 1280, 800, "#tl.is-report", "/report.html");
      assert.equal(await browser.evaluate("!!document.getElementById('selection-pill')"), false,
        "the report page carried a selection pill");
    });

    await t.test("an archived Assignment in the selection refuses a group move and is skipped by Copy", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
      await browser.evaluate("document.getElementById('option-archived').click(); true");
      await until(browser, "!!document.querySelector('.blk.is-archived[data-assignment=\"arch\"]')",
        "the archived Assignment never drew");
      await browser.evaluate("document.getElementById('options-btn').click(); true");

      await browser.evaluate("window.__pactTest.shiftClick('a1'); window.__pactTest.shiftClick('arch')");
      const before = await planAssignments(app.base);
      await browser.evaluate("window.__pactTest.dragBlock('a1', { days: 2 })");
      await until(browser, "document.getElementById('pact-toast') && /archived Assignment is in the selection/.test(document.getElementById('pact-toast').textContent)",
        "the group move with an archived block was not refused with a message");
      assert.deepEqual(await planAssignments(app.base), before,
        "an archived block in the selection let the group move partly");
      assert.equal(app.store.historyDepth().undo, 0);

      // Copy skips the archived source and holds only the live block.
      await browser.evaluate("window.__pactTest.pointerAt('anna', 9)");
      await browser.evaluate("window.__pactTest.key('c', { ctrlKey: true })");
      await browser.evaluate("window.__pactTest.pointerAt('cara', 15)");
      await browser.evaluate("window.__pactTest.key('v', { ctrlKey: true })");
      await waitFor(async () => (await planAssignments(app.base)).length === before.length + 1,
        "the group copy did not paste the one live selected block");
      const pasted = (await planAssignments(app.base)).filter((a) => !before.some((b) => b.id === a.id));
      assert.equal(pasted.length, 1);
      assert.equal(pasted[0].personId, "cara");
      assert.equal(pasted[0].projectId, "atlas");
      assert.equal(pasted[0].start, day(10));
      assert.equal(pasted[0].archived, undefined);
    });

    await t.test("existing plain drag, edge resize, empty-row range, single copy/paste and single Delete still work", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="a1"]');
      await installHelpers(browser);
      await browser.evaluate(`(function () {
        window.__pactErrors = [];
        window.__pactPanelLog = [];
        window.addEventListener("error", function (e) { window.__pactErrors.push(String(e.message)); });
        new MutationObserver(function () {
          window.__pactPanelLog.push({
            panel: !!document.querySelector(".panel"),
            at: Date.now(),
            scrollLeft: document.getElementById("scroller").scrollLeft
          });
        }).observe(document.getElementById("panel-layer"), { childList: true });
        return true;
      })()`);

      // Selection cleared by an ordinary drag on an unselected block.
      await browser.evaluate("window.__pactTest.shiftClick('a1')");
      assert.deepEqual((await selection(browser)).selected, ["a1"]);
      await browser.evaluate("window.__pactTest.dragBlock('a4', { days: 1 })");
      await waitFor(async () => {
        const list = await planAssignments(app.base);
        return assignmentOf(list, "a4").start === day(8);
      }, "the plain drag on an unselected block did not move it");
      await until(browser, "window.__pactTest.block('a4').style.getPropertyValue('--i') === '13'",
        "the plain drag did not redraw a4 at its new day");
      assert.deepEqual((await selection(browser)).selected, [], "the ordinary drag did not clear the old selection");
      assert.equal((await planAssignments(app.base)).find((a) => a.id === "a1").start, day(0));

      // Edge resize still resizes only one block.
      await browser.evaluate(`(function () {
        var block = window.__pactTest.block("a1");
        var edge = block.querySelector(".blk__edge--end");
        var r = edge.getBoundingClientRect();
        var x = r.left + r.width / 2, y = r.top + r.height / 2;
        window.__pactTest.send(edge, "pointerdown", x, y);
        window.__pactTest.send(window, "pointermove", x + 24, y);
        window.__pactTest.send(window, "pointermove", x + 48, y);
        window.__pactTest.send(window, "pointerup", x + 48, y);
        return true;
      })()`);
      await waitFor(async () => {
        const list = await planAssignments(app.base);
        return assignmentOf(list, "a1").end === day(4);
      }, "the edge drag did not resize the Assignment");
      await until(browser, "window.__pactTest.block('a1').style.getPropertyValue('--n') === '5'",
        "the edge drag did not redraw a1 with its new length");
      assert.equal((await planAssignments(app.base)).find((a) => a.id === "a3").end, day(5));

      // Empty-row drag still draws a range and opens the New assignment panel.
      await browser.evaluate(`(function () {
        var row = document.querySelector('.row[data-person="dan"]');
        var x0 = window.__pactTest.gridX(14) + 4;
        var x1 = window.__pactTest.gridX(16) + 4;
        var y = row.getBoundingClientRect().top + 8;
        window.__pactTest.send(row, "pointerdown", x0, y);
        window.__pactTest.send(window, "pointermove", x1, y);
        window.__pactTest.send(window, "pointerup", x1, y);
        return true;
      })()`);
      try {
        await until(browser, "!!document.querySelector('.panel')", "the empty-row drag did not open the New assignment panel");
      } catch (err) {
        const diag = await browser.evaluate(`(function () {
          return {
            errors: window.__pactErrors,
            log: window.__pactPanelLog,
            scrollLeft: document.getElementById("scroller").scrollLeft,
            active: document.activeElement && (document.activeElement.id || document.activeElement.tagName),
            toast: (document.getElementById("pact-toast") || {}).textContent || "",
            panelLayerHidden: document.getElementById("panel-layer").hidden,
            rows: document.querySelectorAll(".tl__body .row").length
          };
        })()`);
        throw new Error(err.message + " " + JSON.stringify(diag));
      }
      await browser.evaluate("window.__pactTest.key('Escape')");
      await until(browser, "!document.querySelector('.panel')", "Escape did not close the New assignment panel");

      // Single copy/paste with no selection still copies one block to the pointer.
      const beforeSingle = (await planAssignments(app.base)).length;
      await browser.evaluate("window.__pactTest.pointerAtBlock('a4')");
      await browser.evaluate("window.__pactTest.key('c', { ctrlKey: true })");
      await browser.evaluate("window.__pactTest.pointerAt('dan', 16)");
      await browser.evaluate("window.__pactTest.key('v', { ctrlKey: true })");
      await waitFor(async () => (await planAssignments(app.base)).length === beforeSingle + 1,
        "the single-block paste did not create one Assignment");
      await until(browser, "document.querySelectorAll('.blk[data-assignment]').length === 5",
        "the single-block paste did not draw the new block");
      assert.equal((await selection(browser)).pillHidden, true,
        "the single-block paste selected the new block");

      // Single Delete with no selection removes only the block under the pointer.
      await browser.evaluate("window.__pactTest.pointerAtBlockWithStart('dan', 16)");
      await browser.evaluate("window.__pactTest.key('Delete')");
      await waitFor(async () => (await planAssignments(app.base)).length === beforeSingle,
        "the single Delete did not remove the block under the pointer");
      assert.ok(assignmentOf(await planAssignments(app.base), "a1"));
    });
  } finally {
    await browser.kill();
  }
});
