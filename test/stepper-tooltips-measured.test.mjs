/*
 * The row-height and Grid spacing steppers, measured in the running app:
 * every day-width press moves one whole pixel, every row-height press keeps
 * its eight-pixel step, and each arrow's native tooltip states the current
 * value and the value the next press would set - or the bound once the button
 * is disabled. The same tooltip is checked after a zoom switch, a keyboard
 * press and Reset view.
 *
 * The browser comes from `test-support/browser.mjs`, which skips - saying
 * which piece is missing, never passing on nothing - where the machine has no
 * Chrome or Chromium, or a Node without a WebSocket client.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("stepper-tooltips-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function fixturePlan() {
  const plan = seedPlan();
  plan.cadence = { start: plan.range.start, length: 14, namePrefix: "Sprint ", nameNumber: 1 };
  return plan;
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return "http://127.0.0.1:" + server.address().port;
}

const READ = `(function () {
  var root = document.documentElement;
  function btn(id) {
    var el = document.getElementById(id);
    return {
      title: el.title,
      disabled: el.disabled,
      focused: document.activeElement === el,
      tag: el.tagName
    };
  }
  return {
    zoom: root.getAttribute("data-zoom"),
    rowHeight: root.style.getPropertyValue("--row-h").trim(),
    dayWidth: root.style.getPropertyValue("--day-w").trim(),
    rowDown: btn("row-decrease"),
    rowUp: btn("row-increase"),
    spacingDown: btn("spacing-decrease"),
    spacingUp: btn("spacing-increase")
  };
})()`;

function click(browser, id) {
  return browser.evaluate(
    "(function () { document.getElementById(" + JSON.stringify(id) + ").click(); return true; })()"
  );
}

function clickZoom(browser, zoom) {
  return browser.evaluate(
    "(function () { document.querySelector('.zoom__btn[data-zoom=" + JSON.stringify(zoom) + "]').click(); return true; })()"
  );
}

async function pressEnter(browser) {
  const key = {
    key: "Enter",
    code: "Enter",
    text: "\r",
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13
  };
  await browser.send("Input.dispatchKeyEvent", Object.assign({ type: "keyDown" }, key));
  await browser.send("Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, key));
}

function assertRow(state, where, height, downTitle, upTitle, downDisabled, upDisabled) {
  assert.equal(state.rowHeight, height + "px", where + ": row height");
  assert.equal(state.rowDown.title, downTitle, where + ": shorter rows tooltip");
  assert.equal(state.rowUp.title, upTitle, where + ": taller rows tooltip");
  assert.equal(state.rowDown.disabled, downDisabled, where + ": shorter rows disabled");
  assert.equal(state.rowUp.disabled, upDisabled, where + ": taller rows disabled");
}

function assertSpacing(state, where, width, downTitle, upTitle, downDisabled, upDisabled) {
  assert.equal(state.dayWidth, width + "px", where + ": day width");
  assert.equal(state.spacingDown.title, downTitle, where + ": narrower days tooltip");
  assert.equal(state.spacingUp.title, upTitle, where + ": wider days tooltip");
  assert.equal(state.spacingDown.disabled, downDisabled, where + ": narrower days disabled");
  assert.equal(state.spacingUp.disabled, upDisabled, where + ": wider days disabled");
}

test("the steppers step by 1px for days and 8px for rows, and their tooltips follow every change", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, base, 1280, 800, ".blk");

    // Initial load: the stored defaults and the four exact native tooltips.
    let state = await browser.evaluate(READ);
    assert.equal(state.zoom, "month", "the app opens at Month zoom");
    for (const key of ["rowDown", "rowUp", "spacingDown", "spacingUp"]) {
      assert.equal(state[key].tag, "BUTTON", key + " is not a native button");
    }
    assertRow(state, "initial load", 48,
      "Shorter rows: 48px to 40px", "Taller rows: 48px to 56px", false, false);
    assertSpacing(state, "initial load", 5,
      "Narrower days: 5px to 4px", "Wider days: 5px to 6px", false, false);

    // A keyboard activation keeps focus on the button and updates both tooltips.
    await browser.evaluate("(function () { document.getElementById('row-increase').focus(); return true; })()");
    await pressEnter(browser);
    await until(browser,
      "document.documentElement.style.getPropertyValue('--row-h').trim() === '56px'",
      "Enter on Taller rows did not change the row height");
    state = await browser.evaluate(READ);
    assert.equal(state.rowUp.focused, true, "keyboard focus left the taller rows button");
    assertRow(state, "after keyboard taller rows", 56,
      "Shorter rows: 56px to 48px", "Taller rows: 56px to 64px", false, false);

    // A press back down restores the 48px row height and both tooltips.
    await click(browser, "row-decrease");
    state = await browser.evaluate(READ);
    assertRow(state, "after shorter rows", 48,
      "Shorter rows: 48px to 40px", "Taller rows: 48px to 56px", false, false);

    // Every zoom opens on its own default, and each press moves one pixel.
    await clickZoom(browser, "day");
    state = await browser.evaluate(READ);
    assert.equal(state.zoom, "day", "Day zoom did not take");
    assertSpacing(state, "day zoom", 44,
      "Narrower days: 44px to 43px", "Wider days: 44px to 45px", false, false);
    await click(browser, "spacing-increase");
    state = await browser.evaluate(READ);
    assertSpacing(state, "day one pixel wider", 45,
      "Narrower days: 45px to 44px", "Wider days: 45px to 46px", false, false);

    await clickZoom(browser, "week");
    state = await browser.evaluate(READ);
    assert.equal(state.zoom, "week", "Week zoom did not take");
    assertSpacing(state, "week zoom", 16,
      "Narrower days: 16px to 15px", "Wider days: 16px to 17px", false, false);
    await click(browser, "spacing-increase");
    state = await browser.evaluate(READ);
    assertSpacing(state, "week one pixel wider", 17,
      "Narrower days: 17px to 16px", "Wider days: 17px to 18px", false, false);

    await clickZoom(browser, "sprint");
    state = await browser.evaluate(READ);
    assert.equal(state.zoom, "sprint", "Sprint zoom did not take");
    assertSpacing(state, "sprint zoom", 8,
      "Narrower days: 8px to 7px", "Wider days: 8px to 9px", false, false);
    await click(browser, "spacing-decrease");
    state = await browser.evaluate(READ);
    assertSpacing(state, "sprint one pixel narrower", 7,
      "Narrower days: 7px to 6px", "Wider days: 7px to 8px", false, false);

    await clickZoom(browser, "month");
    state = await browser.evaluate(READ);
    assert.equal(state.zoom, "month", "Month zoom did not take");
    assertSpacing(state, "month zoom", 5,
      "Narrower days: 5px to 4px", "Wider days: 5px to 6px", false, false);

    // Returning to a zoom restores the width last set for it.
    await clickZoom(browser, "day");
    state = await browser.evaluate(READ);
    assertSpacing(state, "day remembers its width", 45,
      "Narrower days: 45px to 44px", "Wider days: 45px to 46px", false, false);

    // Row height still steps by 8px and stops at both ends.
    await browser.evaluate(
      "(function () { for (var i = 0; i < 11; i++) document.getElementById('row-decrease').click(); return true; })()"
    );
    state = await browser.evaluate(READ);
    assertRow(state, "rows at minimum", 32,
      "Shorter rows: 32px (minimum)", "Taller rows: 32px to 40px", true, false);
    await browser.evaluate(
      "(function () { for (var i = 0; i < 11; i++) document.getElementById('row-increase').click(); return true; })()"
    );
    state = await browser.evaluate(READ);
    assertRow(state, "rows at maximum", 120,
      "Shorter rows: 120px to 112px", "Taller rows: 120px (maximum)", false, true);

    // Day width stops at 48 and 2, naming the bound on the disabled arrow.
    await browser.evaluate(
      "(function () { for (var i = 0; i < 3; i++) document.getElementById('spacing-increase').click(); return true; })()"
    );
    state = await browser.evaluate(READ);
    assertSpacing(state, "days at maximum", 48,
      "Narrower days: 48px to 47px", "Wider days: 48px (maximum)", false, true);
    await clickZoom(browser, "month");
    state = await browser.evaluate(READ);
    assertSpacing(state, "month unchanged", 5,
      "Narrower days: 5px to 4px", "Wider days: 5px to 6px", false, false);
    await browser.evaluate(
      "(function () { for (var i = 0; i < 3; i++) document.getElementById('spacing-decrease').click(); return true; })()"
    );
    state = await browser.evaluate(READ);
    assertSpacing(state, "days at minimum", 2,
      "Narrower days: 2px (minimum)", "Wider days: 2px to 3px", true, false);

    // Reset view restores every default and both pairs' tooltips.
    await click(browser, "options-btn");
    await click(browser, "option-reset-view");
    state = await browser.evaluate(READ);
    assert.equal(state.zoom, "month", "Reset view did not return to Month zoom");
    assertRow(state, "after Reset view", 48,
      "Shorter rows: 48px to 40px", "Taller rows: 48px to 56px", false, false);
    assertSpacing(state, "after Reset view", 5,
      "Narrower days: 5px to 4px", "Wider days: 5px to 6px", false, false);
    await clickZoom(browser, "day");
    state = await browser.evaluate(READ);
    assertSpacing(state, "day spacing after Reset view", 44,
      "Narrower days: 44px to 43px", "Wider days: 44px to 45px", false, false);
  } finally {
    await browser.kill();
  }
});
