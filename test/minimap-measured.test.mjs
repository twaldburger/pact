/*
 * The Minimap measured in a browser: the plan draws it on load when the view
 * setting is on, updates its highlighted window as the grid scrolls, and keeps
 * the setting round-tripping through the Options toggle and a reload. A report
 * page has no Minimap node at any width while the setting stays on, its Options
 * row is disabled, and returning to the plan brings the strip back.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("minimap-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(configFile, JSON.stringify({
    view: { zoom: "month", minimap: true }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    configFile: configFile
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check, failure, tries = 80) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await check()) return;
    } catch (_) { /* not there yet */ }
    await sleep(100);
  }
  throw new Error(failure);
}

async function waitView(base, predicate, failure) {
  await waitFor(async () => {
    const res = await fetch(base + "/api/view");
    if (!res.ok) return false;
    return predicate(await res.json());
  }, failure);
}

function minimapState() {
  return `(function () {
    var m = document.getElementById('minimap');
    if (!m) return { exists: false };
    var r = m.getBoundingClientRect();
    var win = m.querySelector('.minimap__window');
    var fill = m.querySelector('.minimap__fill');
    return {
      exists: true,
      hidden: m.hidden,
      display: getComputedStyle(m).display,
      width: r.width,
      height: r.height,
      fill: fill ? fill.getAttribute('d') : '',
      windowLeft: win ? win.style.left : '',
      windowWidth: win ? win.style.width : ''
    };
  })()`;
}

test("the Minimap stays on the plan and is absent from every report width", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, "#minimap:not([hidden])");
    await until(browser, "parseFloat(document.querySelector('.minimap__window').style.width) > 0",
      "the Minimap window was not drawn");

    const wide = await browser.evaluate(minimapState());
    assert.equal(wide.exists, true, "the plan has no Minimap node");
    assert.equal(wide.hidden, false, "the Minimap stayed hidden with the setting on");
    assert.notEqual(wide.display, "none", "the Minimap had no display");
    assert.ok(wide.width > 0 && wide.height > 0, "the Minimap took no space on the plan");
    assert.ok(wide.fill.length > 0, "the Minimap drew no density path");

    const scrolled = await browser.evaluate(`(async function () {
      var s = document.getElementById('scroller');
      var win = document.querySelector('.minimap__window');
      var before = win.style.left;
      s.scrollLeft = s.scrollLeft > 100 ? 0 : 400;
      await new Promise(function (r) { setTimeout(r, 120); });
      return { before: before, after: win.style.left, scrollLeft: s.scrollLeft };
    })()`);
    assert.notEqual(scrolled.after, scrolled.before, "the Minimap window did not follow the grid scroll");

    await openApp(browser, app.base, 800, 700, "#minimap:not([hidden])");
    const narrow = await browser.evaluate(minimapState());
    assert.equal(narrow.hidden, false, "the plan dropped the Minimap at a narrow width");
    assert.ok(narrow.width > 0 && narrow.height > 0, "the plan's Minimap lost its size at a narrow width");

    for (const [width, height] of [[1400, 900], [640, 720]]) {
      await openApp(browser, app.base, width, height, "#tl.is-report", "/report.html");
      await until(browser, "!!document.querySelector('.report__heading')", "the report never drew");
      await until(browser, "!!document.getElementById('option-minimap')", "the Options row never mounted");
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");

      const report = await browser.evaluate(`(function () {
        var row = document.getElementById('option-minimap');
        return {
          nodes: document.querySelectorAll(
            '#minimap, .minimap, .minimap__svg, .minimap__window, [aria-label="Timeline overview"]'
          ).length,
          rowDisabled: row ? row.disabled : null,
          rowChecked: row ? row.getAttribute('aria-checked') : null
        };
      })()`);
      assert.equal(report.nodes, 0, "a report carried a Minimap node at " + width + "px");
      assert.equal(report.rowDisabled, true, "the report left the Minimap row enabled at " + width + "px");
      assert.equal(report.rowChecked, "true", "the stored Minimap setting was not shown on the report");

      await browser.evaluate("document.getElementById('option-minimap').click(); true");
      await waitView(app.base, (v) => v.minimap === true,
        "opening or pressing on a report changed the stored Minimap setting");
    }

    await openApp(browser, app.base, 1400, 900, "#minimap:not([hidden])");
    const back = await browser.evaluate(minimapState());
    assert.equal(back.hidden, false, "the Minimap did not return on the plan after a report");
    assert.ok(back.fill.length > 0, "the returned Minimap drew no density path");

    await browser.evaluate("document.getElementById('options-btn').click(); true");
    await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
    await browser.evaluate("document.getElementById('option-minimap').click(); true");
    await until(browser, "document.getElementById('minimap').hidden", "the Minimap did not hide when toggled off");
    await waitView(app.base, (v) => v.minimap === false, "toggling the Minimap off did not store false");

    await openApp(browser, app.base, 1400, 900, ".blk");
    const off = await browser.evaluate(minimapState());
    assert.equal(off.exists, true, "the plan lost its Minimap node when off");
    assert.equal(off.hidden, true, "the Minimap came back off-hidden after reload");
    assert.equal(off.display, "none", "the hidden Minimap still took space");

    await browser.evaluate("document.getElementById('options-btn').click(); true");
    await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
    await browser.evaluate("document.getElementById('option-minimap').click(); true");
    await until(browser, "!document.getElementById('minimap').hidden", "the Minimap did not show when toggled on");
    await waitView(app.base, (v) => v.minimap === true, "toggling the Minimap on did not store true");

    await openApp(browser, app.base, 1400, 900, "#minimap:not([hidden])");
    const again = await browser.evaluate(minimapState());
    assert.equal(again.hidden, false, "the stored Minimap setting did not round-trip through reload");
    assert.ok(again.fill.length > 0, "the reloaded Minimap drew no density path");
  } finally {
    await browser.kill();
  }
});

test("the focused Minimap scrolls the grid by keyboard and keeps pointer scrolling", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-keyboard"));
  try {
    await openApp(browser, app.base, 1400, 900, "#minimap:not([hidden])");
    await until(browser, "parseFloat(document.querySelector('.minimap__window').style.width) > 0",
      "the Minimap window was not drawn");
    const strip = await browser.evaluate(`(function () {
      var m = document.getElementById('minimap');
      m.focus();
      var s = document.getElementById('scroller');
      return {
        role: m.getAttribute('role'),
        label: m.getAttribute('aria-label'),
        controls: m.getAttribute('aria-controls'),
        orientation: m.getAttribute('aria-orientation'),
        tabIndex: m.tabIndex,
        active: document.activeElement === m,
        valueMin: m.getAttribute('aria-valuemin'),
        valueMax: Number(m.getAttribute('aria-valuemax')),
        valueNow: Number(m.getAttribute('aria-valuenow')),
        valueText: m.getAttribute('aria-valuetext'),
        maxScroll: Math.max(0, s.scrollWidth - s.clientWidth),
        scrollLeft: s.scrollLeft
      };
    })()`);
    assert.equal(strip.role, "scrollbar", "the Minimap is not a scrollbar");
    assert.equal(strip.label, "Timeline overview", "the Minimap lost its accessible name");
    assert.equal(strip.controls, "scroller");
    assert.equal(strip.orientation, "horizontal");
    assert.equal(strip.tabIndex, 0, "the Minimap is not focusable");
    assert.equal(strip.active, true, "the Minimap could not take focus");
    assert.equal(strip.valueMin, "0");
    assert.ok(strip.valueMax > 1, "the Minimap states no value range");
    assert.match(strip.valueText, /^Showing /, "the Minimap states no visible date range");
    assert.ok(strip.maxScroll > 0, "the test viewport has no horizontal range to scroll");

    async function press(key, code, vk) {
      await browser.send("Input.dispatchKeyEvent", {
        type: "keyDown", key: key, code: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
      });
      await browser.send("Input.dispatchKeyEvent", {
        type: "keyUp", key: key, code: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
      });
    }
    function scrollLeft() {
      return browser.evaluate("document.getElementById('scroller').scrollLeft");
    }

    await press("Home", "Home", 36);
    await until(browser, "document.getElementById('scroller').scrollLeft === 0",
      "Home did not scroll the grid to the start");
    await press("ArrowRight", "ArrowRight", 39);
    await until(browser, "document.getElementById('scroller').scrollLeft > 0",
      "ArrowRight did not scroll the grid a day on");
    const afterRight = await scrollLeft();
    await press("ArrowLeft", "ArrowLeft", 37);
    await until(browser, "document.getElementById('scroller').scrollLeft === 0",
      "ArrowLeft did not return the grid a day back");
    await press("End", "End", 35);
    await until(browser, "Math.abs(document.getElementById('scroller').scrollLeft - " + strip.maxScroll + ") <= 1",
      "End did not scroll the grid to the period's end");
    await press("Home", "Home", 36);
    await press("Enter", "Enter", 13);
    await until(browser, "document.getElementById('scroller').scrollLeft > " + afterRight,
      "Enter did not move the view a screenful on");
    await press("Home", "Home", 36);
    await press(" ", "Space", 32);
    await until(browser, "document.getElementById('scroller').scrollLeft > 0",
      "Space did not move the view a screenful on");
    const state = await browser.evaluate(`(function () {
      var m = document.getElementById('minimap');
      return {
        active: document.activeElement === m,
        valueNow: Number(m.getAttribute('aria-valuenow')),
        valueText: m.getAttribute('aria-valuetext')
      };
    })()`);
    assert.equal(state.active, true, "keyboard scrolling dropped focus from the Minimap");
    assert.ok(state.valueNow > 0, "the Minimap's value did not follow the keyboard scroll");
    assert.match(state.valueText, /^Showing /);

    // A pointer press on the track still moves the view to the day under it.
    await browser.evaluate("document.getElementById('scroller').scrollLeft = 0; true");
    await until(browser, "document.querySelector('.minimap__window').style.left === '0%'",
      "the Minimap window did not follow the grid back to the start");
    const rect = await browser.evaluate(`(function () {
      var r = document.getElementById('minimap').getBoundingClientRect();
      var win = document.querySelector('.minimap__window').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, windowRight: win.right };
    })()`);
    // Press the track clear of the highlighted window, so this is a track press
    // rather than dragging the window.
    const clickX = Math.round(Math.min(rect.left + rect.width - 4,
      Math.max(rect.windowRight + 4, rect.left + rect.width * 0.9)));
    const clickY = Math.round(rect.top + rect.height / 2);
    await browser.send("Input.dispatchMouseEvent", {
      type: "mousePressed", x: clickX, y: clickY, button: "left", buttons: 1, clickCount: 1
    });
    await browser.send("Input.dispatchMouseEvent", {
      type: "mouseReleased", x: clickX, y: clickY, button: "left", buttons: 0, clickCount: 1
    });
    await until(browser, "document.getElementById('scroller').scrollLeft > 0",
      "a pointer press on the Minimap track stopped scrolling the grid");
  } finally {
    await browser.kill();
  }
});
