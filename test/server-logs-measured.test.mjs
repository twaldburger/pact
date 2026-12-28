/*
 * The Server logs dock measured in a browser: the bottom non-modal layout,
 * the single-line hint at 1280px, the existing segmented switch and ghost
 * buttons, empty states, copy and clear, live level changes, keyboard and
 * pointer resizing, follow-tail scrolling, reopening, horizontal line scroll,
 * the modal veil over the dock, and availability on Plan and Report.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { TAIL_LIMIT } from "../lib/log.mjs";
import {
  SERVER_LOGS_HINTS,
  SERVER_LOGS_EMPTY,
  SERVER_LOGS_HEIGHT_MIN,
  SERVER_LOGS_HEIGHT_MAX,
  SERVER_LOGS_HEIGHT_DEFAULT
} from "../public/lib/logs.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("server-logs-browser");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";
const ORGANIZATION = "https://dev.azure.com/example";

function fixturePlan() {
  const plan = seedPlan();
  plan.ado = {
    organizationUrl: ORGANIZATION,
    project: "PACT",
    projectLevels: ["Epic"],
    assignmentLevels: ["Feature", "User Story"]
  };
  return plan;
}

const servers = [];
const browsers = [];
after(() => Promise.all([
  ...browsers.map((kill) => kill()),
  ...servers.map((server) => new Promise((done) => server.close(done)))
]));

async function startApp(options) {
  const settings = options || {};
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  const store = createStore(planFile);
  const fetchImpl = settings.fetchImpl || (async () => ({
    status: 404,
    headers: { get: () => null },
    text: async () => "{}"
  }));
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: fetchImpl,
    // Deterministic token, so no test path can fall through to the real
    // Azure CLI on a machine where it is missing or not signed in.
    tokenProvider: settings.tokenProvider || {
      getToken: async function () { return TOKEN; },
      invalidate: function () {}
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return "http://127.0.0.1:" + server.address().port;
}

async function trigger(base, urlPath) {
  const res = await fetch(base + urlPath);
  await res.text();
  // The server's closing line arrives on the response's close event.
  await new Promise((resolve) => setTimeout(resolve, 20));
}

async function clearLogs(base) {
  const res = await fetch(base + "/api/logs/clear", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  });
  await res.text();
  await new Promise((resolve) => setTimeout(resolve, 20));
}

// The app's boot calls GET /api/ado, whose start and closing lines land around
// the first draw. Wait for that closing line before clearing so an in-flight
// boot request cannot append lines into the cleared buffer.
async function clearBootLogs(base) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const state = await (await fetch(base + "/api/logs")).json();
    if (state.lines.some((line) => line.startsWith("└─") && line.endsWith(" " + base + "/api/ado"))) {
      await clearLogs(base);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the app boot's /api/ado closing line never reached the log");
}

async function openDock(browser) {
  await browser.evaluate("document.getElementById('options-btn').click(); true");
  await until(browser, "!document.getElementById('options-menu').hidden", "the Settings menu did not open");
  await until(browser, "!!document.getElementById('option-server-logs')", "the Server logs row is missing");
  await browser.evaluate("document.getElementById('option-server-logs').click(); true");
  await until(browser, "!document.getElementById('server-logs').hidden", "the Server logs dock did not open");
  await until(browser, "!!document.getElementById('server-logs-viewport')", "the dock viewport never drew");
}

async function closeDock(browser) {
  await browser.evaluate("document.getElementById('server-logs-close').click(); true");
  await until(browser, "document.getElementById('server-logs').hidden", "the Server logs dock did not close");
}

async function lineCount(browser) {
  return browser.evaluate("document.getElementById('server-logs-lines').textContent ? " +
    "document.getElementById('server-logs-lines').textContent.split('\\n').length : 0");
}

async function waitLines(browser, count) {
  await until(browser, "(function(){ var t = document.getElementById('server-logs-lines').textContent; " +
    "return t && t.split('\\n').length >= " + count + "; })()",
  "the dock never showed " + count + " lines");
}

async function pressKey(browser, key, code, vk) {
  await browser.send("Input.dispatchKeyEvent", {
    type: "keyDown", key: key, code: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
  });
  await browser.send("Input.dispatchKeyEvent", {
    type: "keyUp", key: key, code: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
  });
}

const DOCK_MEASURE = `(function () {
  var dock = document.getElementById('server-logs');
  var r = dock.getBoundingClientRect();
  var board = document.getElementById('board').getBoundingClientRect();
  var hint = document.getElementById('server-logs-hint');
  var viewport = document.getElementById('server-logs-viewport');
  var grip = document.getElementById('server-logs-grip');
  var pre = document.getElementById('server-logs-lines');
  var copy = document.getElementById('server-logs-copy');
  var clear = document.getElementById('server-logs-clear');
  var close = document.getElementById('server-logs-close');
  var levels = document.getElementById('server-logs-level-info').parentNode;
  var buttons = [].slice.call(levels.querySelectorAll('button'));
  var empty = dock.querySelector('.server-logs__empty');
  return {
    dock: { hidden: dock.hidden, left: r.left, right: r.right, bottom: r.bottom, top: r.top, width: r.width, height: r.height },
    boardBottom: board.bottom,
    boardHeight: board.height,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    layoutWidth: document.documentElement.clientWidth,
    bodyRight: document.body.getBoundingClientRect().right,
    title: dock.querySelector('.server-logs__title').textContent,
    hint: {
      text: hint.textContent,
      whiteSpace: getComputedStyle(hint).whiteSpace,
      scrollWidth: hint.scrollWidth,
      clientWidth: hint.clientWidth,
      height: hint.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(hint).lineHeight),
      rects: hint.getClientRects().length
    },
    footer: !!dock.querySelector('.server-logs__foot, footer'),
    levels: {
      groupClass: levels.className,
      role: levels.getAttribute('role'),
      children: buttons.map(function (b) {
        return { id: b.id, text: b.textContent, cls: b.className, pressed: b.getAttribute('aria-pressed') };
      })
    },
    copy: { cls: copy.className, disabled: copy.disabled, text: copy.textContent },
    clear: { cls: clear.className, disabled: clear.disabled, text: clear.textContent },
    close: { cls: close.className, text: close.textContent },
    viewport: {
      role: viewport.getAttribute('role'),
      tabIndex: viewport.tabIndex,
      label: viewport.getAttribute('aria-label'),
      height: viewport.getBoundingClientRect().height,
      scrollTop: viewport.scrollTop,
      scrollHeight: viewport.scrollHeight,
      clientHeight: viewport.clientHeight,
      scrollWidth: viewport.scrollWidth,
      clientWidth: viewport.clientWidth,
      overflow: getComputedStyle(viewport).overflow,
      whiteSpace: getComputedStyle(pre).whiteSpace
    },
    grip: {
      role: grip.getAttribute('role'),
      orientation: grip.getAttribute('aria-orientation'),
      min: grip.getAttribute('aria-valuemin'),
      max: grip.getAttribute('aria-valuemax'),
      now: grip.getAttribute('aria-valuenow'),
      label: grip.getAttribute('aria-label'),
      tabIndex: grip.tabIndex,
      height: grip.getBoundingClientRect().height
    },
    empty: { hidden: empty.hidden, text: empty.textContent },
    preHidden: pre.hidden,
    preText: pre.textContent,
    dockInert: dock.inert,
    dockHiddenFromAT: dock.getAttribute('aria-hidden'),
    panelHidden: document.getElementById('panel-layer').hidden,
    boardInert: document.getElementById('board').inert
  };
})()`;

test("the dock opens from Settings as a full-width bottom dock with one-line hint and existing controls", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-layout"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, base, 1280, 800, ".blk");
    // No top-bar control was added (the Settings menu row itself lives in the
    // header's popover and is not a bar control).
    assert.equal(await browser.evaluate("!!document.querySelector('.topbar__instruments > #server-logs, .topbar__identity > #server-logs')"), false);
    await clearBootLogs(base);
    await openDock(browser);
    const opened = await browser.evaluate(DOCK_MEASURE);
    assert.equal(opened.dock.hidden, false);
    assert.equal(opened.title, "Server logs");
    assert.ok(Math.abs(opened.dock.left) <= 1, "dock left is " + opened.dock.left);
    assert.ok(Math.abs(opened.dock.right - opened.bodyRight) <= 1,
      "dock right " + opened.dock.right + " does not match the page width " + opened.bodyRight);
    assert.ok(Math.abs(opened.dock.width - opened.bodyRight) <= 1, "dock width does not span the window");
    assert.ok(Math.abs(opened.dock.bottom - opened.innerHeight) <= 1, "dock is not at the window bottom");
    assert.ok(opened.dock.height > 200, "dock is too short to hold a 13rem viewport");
    assert.ok(opened.boardBottom <= opened.dock.top + 1, "the board is not above the dock");
    assert.ok(Math.abs(opened.boardHeight - (opened.innerHeight - opened.dock.height - 48)) <= 80,
      "the board did not shrink to make room for the dock");
    assert.equal(opened.boardInert, false, "the dock made the board inert");
    assert.equal(opened.panelHidden, true, "the dock is not non-modal");
    assert.equal(opened.footer, false, "the dock grew a footer hint");

    // The exact Info hint fits on one line at 1280px.
    assert.equal(opened.hint.text, SERVER_LOGS_HINTS.info);
    assert.equal(opened.hint.text,
      "PACT's ADO endpoint calls. Kept in memory until the server restarts. " +
      "Info: PACT endpoint requests and any DevOps calls; query strings omitted.");
    assert.equal(opened.hint.whiteSpace, "nowrap");
    assert.equal(opened.hint.rects, 1);
    assert.ok(opened.hint.scrollWidth <= opened.hint.clientWidth + 1,
      "the Info hint overflows one line at 1280px: " + opened.hint.scrollWidth + " vs " + opened.hint.clientWidth);
    assert.ok(opened.hint.height <= opened.hint.lineHeight * 1.6, "the hint wrapped onto two lines");

    // Existing segmented switch and ghost-button treatments.
    assert.match(opened.levels.groupClass, /\breport-mode\b/);
    assert.match(opened.levels.groupClass, /\breport-mode--3\b/);
    assert.equal(opened.levels.role, "group");
    assert.deepEqual(opened.levels.children.map((b) => b.text), ["Off", "Info", "Debug"]);
    opened.levels.children.forEach((b) => {
      assert.match(b.cls, /\breport-mode__btn\b/);
      assert.equal(b.pressed, b.text === "Info" ? "true" : "false");
    });
    opened.levels.children.forEach((b) => assert.equal(b.pressed === "true", b.text === "Info"));
    assert.match(opened.copy.cls, /\bbtn-ghost\b/);
    assert.match(opened.clear.cls, /\bbtn-ghost\b/);
    assert.match(opened.close.cls, /\bbtn-ghost\b/);
    assert.equal(opened.copy.text, "Copy");
    assert.equal(opened.clear.text, "Clear");
    assert.equal(opened.close.text, "Close");
    assert.equal(opened.copy.disabled, true, "Copy is enabled with no text");
    assert.equal(opened.clear.disabled, true, "Clear is enabled with no text");

    // Empty state at Info, viewport role and focusability, separator ARIA.
    assert.equal(opened.empty.hidden, false);
    assert.equal(opened.empty.text, SERVER_LOGS_EMPTY.info);
    assert.equal(opened.preHidden, true);
    assert.equal(opened.viewport.role, "log");
    assert.equal(opened.viewport.tabIndex, 0);
    assert.ok(opened.viewport.label);
    assert.equal(opened.grip.role, "separator");
    assert.equal(opened.grip.orientation, "horizontal");
    assert.equal(opened.grip.min, String(SERVER_LOGS_HEIGHT_MIN));
    assert.equal(opened.grip.max, String(SERVER_LOGS_HEIGHT_MAX));
    assert.equal(opened.grip.now, String(SERVER_LOGS_HEIGHT_DEFAULT));
    assert.equal(opened.grip.tabIndex, 0);
    assert.ok(Math.abs(opened.viewport.height - SERVER_LOGS_HEIGHT_DEFAULT * 16) <= 1,
      "default viewport is " + opened.viewport.height + "px rather than 13rem");

    // Off's empty state and shorter hint are distinct; Debug warns inline.
    await browser.evaluate("document.getElementById('server-logs-level-off').click(); true");
    await until(browser, "document.getElementById('server-logs-hint').textContent === " + JSON.stringify(SERVER_LOGS_HINTS.off),
      "selecting Off did not change the hint");
    const off = await browser.evaluate(DOCK_MEASURE);
    assert.equal(off.empty.text, SERVER_LOGS_EMPTY.off);
    assert.equal(off.levels.children.find((b) => b.text === "Off").pressed, "true");
    assert.ok(SERVER_LOGS_HINTS.off.length < SERVER_LOGS_HINTS.info.length, "the Off hint is not shorter");
    const serverOff = await (await fetch(base + "/api/logs")).json();
    assert.equal(serverOff.level, "off", "Off did not change the server's live level");

    await browser.evaluate("document.getElementById('server-logs-level-debug').click(); true");
    await until(browser, "document.getElementById('server-logs-hint').textContent === " + JSON.stringify(SERVER_LOGS_HINTS.debug),
      "selecting Debug did not change the hint");
    const debug = await browser.evaluate(DOCK_MEASURE);
    assert.equal(debug.empty.text, SERVER_LOGS_EMPTY.debug);
    assert.match(debug.hint.text, /personal data/i, "the Debug hint does not warn about personal data");
    assert.equal(debug.levels.children.find((b) => b.text === "Debug").pressed, "true");
    const serverDebug = await (await fetch(base + "/api/logs")).json();
    assert.equal(serverDebug.level, "debug");

    // The Settings row's detail follows the live level.
    await browser.evaluate("document.getElementById('options-btn').click(); true");
    await until(browser, "!document.getElementById('options-menu').hidden", "the Settings menu did not reopen");
    await until(browser, "document.querySelector('#option-server-logs .options__item-detail').textContent === 'Debug'",
      "the Settings detail did not state Debug");
    assert.equal(await browser.evaluate("document.getElementById('options-menu').lastElementChild.id"), "option-server-logs",
      "Server logs is not the Settings menu's final entry");
    await browser.evaluate("document.getElementById('options-btn').click(); true");
  } finally {
    await browser.kill();
  }
});

test("copy, clear, live lines, horizontal scrolling and modality all work", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-actions"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, base, 1280, 800, ".blk");
    await clearBootLogs(base);
    await openDock(browser);

    await trigger(base, "/api/ado/links?archived=1");
    await waitLines(browser, 2);
    const withLines = await browser.evaluate(DOCK_MEASURE);
    assert.equal(withLines.preHidden, false);
    assert.equal(withLines.empty.hidden, true);
    assert.equal(withLines.copy.disabled, false);
    assert.equal(withLines.clear.disabled, false);
    assert.ok(withLines.preText.includes("/api/ado/links"));
    assert.equal(withLines.preText.includes("?"), false, "Info included the query string");
    assert.equal(withLines.preText.split("\n").length, 2);

    // Copy copies the exact text the dock holds.
    const stubbed = await browser.evaluate(`(function () {
      window.__copied = null;
      try {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: function (text) { window.__copied = text; return Promise.resolve(); } }
        });
      } catch (err) {
        try {
          navigator.clipboard.writeText = function (text) { window.__copied = text; return Promise.resolve(); };
        } catch (err2) { window.__copyStubError = String(err || err2); return false; }
      }
      return !!(navigator.clipboard && navigator.clipboard.writeText);
    })()`);
    assert.equal(stubbed, true, await browser.evaluate("window.__copyStubError || 'clipboard could not be stubbed'"));
    await browser.evaluate("document.getElementById('server-logs-copy').click(); true");
    await until(browser, "window.__copied !== null", "Copy did not write the log text to the clipboard");
    assert.equal(await browser.evaluate("window.__copied"), withLines.preText,
      "Copy did not copy the dock's current text");

    // Clear empties the server buffer and shows the empty state again.
    await browser.evaluate("document.getElementById('server-logs-clear').click(); true");
    await until(browser, "document.getElementById('server-logs-lines').hidden && " +
      "!document.querySelector('.server-logs__empty').hidden", "Clear did not show the empty state");
    const cleared = await browser.evaluate(DOCK_MEASURE);
    assert.equal(cleared.copy.disabled, true);
    assert.equal(cleared.clear.disabled, true);
    assert.equal(cleared.empty.text, SERVER_LOGS_EMPTY.info);
    assert.deepEqual((await (await fetch(base + "/api/logs")).json()).lines, []);

    // Off still shows the Off empty state and records nothing new.
    await browser.evaluate("document.getElementById('server-logs-level-off').click(); true");
    await until(browser, "document.querySelector('.server-logs__empty').textContent === " + JSON.stringify(SERVER_LOGS_EMPTY.off),
      "the Off empty state did not draw");
    await trigger(base, "/api/ado/links");
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(await lineCount(browser), 0, "an Off dock showed new lines");

    // Debug shows live lines with masked credentials and a long line that
    // scrolls horizontally instead of wrapping.
    await browser.evaluate("document.getElementById('server-logs-level-debug').click(); true");
    await until(browser, "document.getElementById('server-logs-hint').textContent === " + JSON.stringify(SERVER_LOGS_HINTS.debug),
      "Debug did not draw its hint");
    const secret = "pact-query-secret-7f3a";
    const long = "x".repeat(420);
    await trigger(base, "/api/ado/links?archived=1&token=" + secret + "&note=" + long);
    await waitLines(browser, 2);
    const longState = await browser.evaluate(DOCK_MEASURE);
    assert.ok(longState.preText.includes("archived=1"), "Debug omitted the query string");
    assert.ok(longState.preText.includes("token=redacted"), "Debug did not mask the credential-shaped query");
    assert.equal(longState.preText.includes(secret), false, "Debug leaked the query secret");
    assert.equal(longState.viewport.whiteSpace, "pre", "log lines wrap instead of scrolling");
    assert.ok(longState.viewport.scrollWidth > longState.viewport.clientWidth + 50,
      "a long line did not scroll horizontally: " + longState.viewport.scrollWidth + " vs " + longState.viewport.clientWidth);
    assert.match(longState.viewport.overflow, /auto|scroll/);

    // A modal panel puts its veil over the dock while the buffer keeps recording.
    await until(browser, "document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false'",
      "the ADO operations button never became ready");
    const beforeModal = await lineCount(browser);
    await browser.evaluate("document.getElementById('ado-operations').click(); true");
    await until(browser, "!!document.querySelector('.panel--ado-ops') && !document.getElementById('panel-layer').hidden",
      "the ADO operations panel did not open");
    const modal = await browser.evaluate(`(function () {
      var layer = document.getElementById('panel-layer');
      var dock = document.getElementById('server-logs');
      var lr = layer.getBoundingClientRect();
      var dr = dock.getBoundingClientRect();
      return {
        layerZ: Number(getComputedStyle(layer).zIndex),
        dockZ: Number(getComputedStyle(dock).zIndex),
        layerCoversDock: lr.left <= dr.left && lr.right >= dr.right && lr.bottom >= dr.bottom,
        veil: getComputedStyle(layer).backgroundColor,
        dockInert: dock.inert,
        dockHidden: dock.getAttribute('aria-hidden')
      };
    })()`);
    assert.ok(modal.layerZ > modal.dockZ, "the modal veil is not above the dock");
    assert.equal(modal.layerCoversDock, true, "the modal layer does not cover the dock");
    assert.match(modal.veil, /0\.3\)/, "the modal veil lost its ink alpha");
    assert.equal(modal.dockInert, true, "the dock is not inert behind the modal");
    assert.equal(modal.dockHidden, "true");
    await trigger(base, "/api/ado/links");
    await new Promise((resolve) => setTimeout(resolve, 120));
    const duringModal = await lineCount(browser);
    assert.ok(duringModal >= beforeModal + 2, "the buffer did not record while the modal was open");
    await browser.evaluate("document.querySelector('.panel--ado-ops .panel__close').click(); true");
    await until(browser, "!document.querySelector('.panel--ado-ops') && document.getElementById('panel-layer').hidden",
      "the modal did not close");
    await waitLines(browser, duringModal);
    const afterModal = await browser.evaluate(DOCK_MEASURE);
    assert.equal(afterModal.dockInert, false, "the dock stayed inert after the modal closed");
    assert.equal(afterModal.dockHiddenFromAT, null);
    assert.ok(afterModal.preText.split("\n").length >= duringModal);
  } finally {
    await browser.kill();
  }
});

test("the dock resizes by keyboard and pointer, follows the tail, preserves scroll and reopens", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-resize"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, base, 1280, 800, ".blk");
    await clearBootLogs(base);
    await openDock(browser);

    /* --- keyboard resize and ARIA values -------------------------------- */
    await browser.evaluate("document.getElementById('server-logs-grip').focus(); true");
    const grip = await browser.evaluate(DOCK_MEASURE);
    assert.equal(await browser.evaluate("document.activeElement.id"), "server-logs-grip");
    await pressKey(browser, "ArrowUp", "ArrowUp", 38);
    await until(browser, "document.getElementById('server-logs-grip').getAttribute('aria-valuenow') === '14'",
      "ArrowUp did not grow the dock one step");
    await pressKey(browser, "Home", "Home", 36);
    await until(browser, "document.getElementById('server-logs-grip').getAttribute('aria-valuenow') === '" + SERVER_LOGS_HEIGHT_MIN + "'",
      "Home did not reach the minimum height");
    const atMin = await browser.evaluate(DOCK_MEASURE);
    assert.ok(Math.abs(atMin.viewport.height - SERVER_LOGS_HEIGHT_MIN * 16) <= 1,
      "minimum viewport height is " + atMin.viewport.height);
    await pressKey(browser, "ArrowDown", "ArrowDown", 40);
    assert.equal(await browser.evaluate("document.getElementById('server-logs-grip').getAttribute('aria-valuenow')"),
      String(SERVER_LOGS_HEIGHT_MIN), "ArrowDown stepped below the minimum");
    await pressKey(browser, "End", "End", 35);
    await until(browser, "document.getElementById('server-logs-grip').getAttribute('aria-valuenow') === '" + SERVER_LOGS_HEIGHT_MAX + "'",
      "End did not reach the maximum height");
    const atMax = await browser.evaluate(DOCK_MEASURE);
    assert.ok(Math.abs(atMax.viewport.height - SERVER_LOGS_HEIGHT_MAX * 16) <= 1,
      "maximum viewport height is " + atMax.viewport.height);
    await pressKey(browser, "ArrowUp", "ArrowUp", 38);
    assert.equal(await browser.evaluate("document.getElementById('server-logs-grip').getAttribute('aria-valuenow')"),
      String(SERVER_LOGS_HEIGHT_MAX), "ArrowUp stepped past the maximum");

    // Back to the default for the tail measurements.
    await browser.evaluate(`(function () {
      var grip = document.getElementById('server-logs-grip');
      grip.focus();
      grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
      for (var i = 0; i < 5; i += 1) {
        grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      }
      return true;
    })()`);
    await until(browser, "document.getElementById('server-logs-grip').getAttribute('aria-valuenow') === '13'",
      "could not return the dock to 13rem");

    /* --- pointer drag ---------------------------------------------------- */
    const drag = await browser.evaluate(`(function () {
      var grip = document.getElementById('server-logs-grip');
      var viewport = document.getElementById('server-logs-viewport');
      var before = viewport.getBoundingClientRect().height;
      grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientY: 500 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientY: 420 }));
      var during = viewport.getBoundingClientRect().height;
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientY: 420 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientY: 200 }));
      var after = viewport.getBoundingClientRect().height;
      return { before: before, during: during, after: after,
        now: grip.getAttribute('aria-valuenow') };
    })()`);
    assert.ok(drag.during > drag.before + 60, "drag up did not grow the viewport: " + drag.during + " vs " + drag.before);
    assert.equal(drag.after, drag.during, "the viewport kept moving after pointerup");
    assert.ok(Number(drag.now) > SERVER_LOGS_HEIGHT_DEFAULT);

    // Put the height back at 13rem by keyboard for the follow/reopen checks.
    await browser.evaluate(`(function () {
      var grip = document.getElementById('server-logs-grip');
      grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
      for (var i = 0; i < 5; i += 1) {
        grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      }
      return true;
    })()`);
    await until(browser, "document.getElementById('server-logs-grip').getAttribute('aria-valuenow') === '13'",
      "could not restore 13rem after the drag");

    /* --- follow tail, preserve scroll, reopen at bottom ------------------ */
    for (let i = 0; i < 40; i += 1) {
      await trigger(base, "/api/ado/links");
    }
    await waitLines(browser, 80);
    await until(browser, "(function () { var v = document.getElementById('server-logs-viewport'); " +
      "return v.scrollHeight - v.scrollTop - v.clientHeight <= 2; })()",
    "the dock did not follow the tail at the bottom");
    const bottom = await browser.evaluate(DOCK_MEASURE);
    assert.ok(bottom.viewport.scrollHeight > bottom.viewport.clientHeight + 50,
      "not enough lines to scroll for the follow test");

    // Scrolled up: a new line keeps the scroll position.
    const scrolledTop = await browser.evaluate(`(function () {
      var v = document.getElementById('server-logs-viewport');
      v.scrollTop = 37;
      return v.scrollTop;
    })()`);
    const beforeAppend = await lineCount(browser);
    await trigger(base, "/api/ado/links");
    await waitLines(browser, beforeAppend + 2);
    const preserved = await browser.evaluate("document.getElementById('server-logs-viewport').scrollTop");
    assert.equal(preserved, scrolledTop, "a new line moved a reader's scroll position");

    // Changing level starts at the bottom again.
    await browser.evaluate("document.getElementById('server-logs-level-debug').click(); true");
    await until(browser, "document.getElementById('server-logs-hint').textContent === " + JSON.stringify(SERVER_LOGS_HINTS.debug),
      "Debug did not apply for the scroll reset");
    await until(browser, "(function () { var v = document.getElementById('server-logs-viewport'); " +
      "return v.scrollHeight - v.scrollTop - v.clientHeight <= 2; })()",
    "changing level did not scroll to the bottom");
    assert.equal((await (await fetch(base + "/api/logs")).json()).level, "debug");

    // Close hides only the dock; the level keeps running and the buffer grows.
    await browser.evaluate("document.getElementById('server-logs-viewport').scrollTop = 0; true");
    await closeDock(browser);
    const afterClose = await browser.evaluate(DOCK_MEASURE);
    assert.equal(afterClose.dock.hidden, true);
    assert.ok(Math.abs(afterClose.boardBottom - (afterClose.innerHeight - 48)) < 80,
      "the board did not return to full height after Close");
    await trigger(base, "/api/ado/links?kept=1");
    const whileClosed = await (await fetch(base + "/api/logs")).json();
    assert.equal(whileClosed.level, "debug", "closing the dock changed the level");
    assert.ok(whileClosed.lines.length >= 4, "the buffer stopped recording after Close");

    // Reopening shows the accumulated lines at the selected level, at bottom.
    await openDock(browser);
    await until(browser, "document.getElementById('server-logs-hint').textContent === " + JSON.stringify(SERVER_LOGS_HINTS.debug),
      "reopening lost the selected Debug level");
    assert.equal(await browser.evaluate("document.getElementById('server-logs-level-debug').getAttribute('aria-pressed')"), "true");
    await until(browser, "(function(){ var t = document.getElementById('server-logs-lines').textContent; " +
      "return t && t.includes('kept=1') && t.split('\\n').length >= " + whileClosed.lines.length + "; })()",
    "reopening did not show the accumulated lines");
    await until(browser, "(function () { var v = document.getElementById('server-logs-viewport'); " +
      "return v.scrollHeight - v.scrollTop - v.clientHeight <= 2; })()",
    "reopening did not start at the bottom");

    // The dock height is session-only: a page reload starts at the default.
    await browser.evaluate(`(function () {
      var grip = document.getElementById('server-logs-grip');
      grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
      return true;
    })()`);
    await until(browser, "document.getElementById('server-logs-grip').getAttribute('aria-valuenow') === '30'",
      "could not set the height for the reload check");
    await openApp(browser, base, 1280, 800, ".blk");
    await openDock(browser);
    const reloaded = await browser.evaluate(DOCK_MEASURE);
    assert.equal(reloaded.grip.now, String(SERVER_LOGS_HEIGHT_DEFAULT),
      "the dock height survived a page reload instead of being session-only");
    assert.ok(Math.abs(reloaded.viewport.height - SERVER_LOGS_HEIGHT_DEFAULT * 16) <= 1);

    // Available on the Report page too, at the same full width and hint.
    await openApp(browser, base, 1280, 800, "#tl.is-report", "/report.html");
    await until(browser, "!!document.querySelector('.report__heading')", "the report never drew");
    await openDock(browser);
    const onReport = await browser.evaluate(DOCK_MEASURE);
    assert.equal(onReport.dock.hidden, false);
    assert.ok(Math.abs(onReport.dock.left) <= 1);
    assert.ok(Math.abs(onReport.dock.right - onReport.bodyRight) <= 1);
    assert.ok(Math.abs(onReport.dock.width - onReport.bodyRight) <= 1);
    assert.ok(Math.abs(onReport.dock.bottom - onReport.innerHeight) <= 1);
    assert.ok(onReport.hint.scrollWidth <= onReport.hint.clientWidth + 1,
      "the hint overflows one line on the Report page at 1280px");
    assert.equal(onReport.levels.children.find((b) => b.text === "Debug").pressed, "true",
      "the report page lost the server's live Debug level across the navigation");
    assert.equal(onReport.hint.text, SERVER_LOGS_HINTS.debug);
    assert.ok(TAIL_LIMIT >= 400);
  } finally {
    await browser.kill();
  }
});

/* --- failed rows: the only coloured treatment in the dock ----------------- */

function rgbOf(value) {
  const match = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  assert.ok(match, "not a computed colour: " + value);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function relativeLuminance(rgb) {
  const channels = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a, b) {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

async function postJson(base, urlPath, body) {
  const res = await fetch(base + urlPath, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  await res.text();
  await new Promise((resolve) => setTimeout(resolve, 30));
}

const ROWS_MEASURE = `(function () {
  var viewport = document.getElementById('server-logs-viewport');
  var pre = document.getElementById('server-logs-lines');
  var vr = viewport.getBoundingClientRect();
  var rootStyle = getComputedStyle(document.documentElement);
  var rows = [].slice.call(pre.querySelectorAll('.server-logs__line')).map(function (row, index) {
    var cs = getComputedStyle(row);
    var rect = row.getBoundingClientRect();
    var range = document.createRange();
    range.selectNodeContents(row);
    var textRect = range.getBoundingClientRect();
    return {
      index: index,
      text: row.textContent,
      failed: row.classList.contains('is-failed'),
      className: row.className,
      background: cs.backgroundColor,
      color: cs.color,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
      textWidth: textRect.width
    };
  });
  return {
    tokenSignal: rootStyle.getPropertyValue('--signal').trim(),
    tokenCanvas: rootStyle.getPropertyValue('--canvas').trim(),
    preText: pre.textContent,
    viewport: {
      left: vr.left,
      right: vr.right,
      top: vr.top,
      bottom: vr.bottom,
      width: vr.width,
      clientWidth: viewport.clientWidth,
      clientHeight: viewport.clientHeight,
      scrollWidth: viewport.scrollWidth,
      scrollLeft: viewport.scrollLeft
    },
    rows: rows
  };
})()`;

function assertPlainRow(row) {
  assert.equal(row.failed, false, "a plain row was marked failed: " + row.text);
  assert.equal(row.background, "rgba(0, 0, 0, 0)", "a plain row gained a background: " + row.text);
  assert.deepEqual(rgbOf(row.color), [22, 50, 58], "a plain row is not --ink: " + row.text);
}

function assertFailedRow(row, measured) {
  assert.equal(row.failed, true, "a failed row is not marked: " + row.text);
  assert.match(row.className, /\bis-failed\b/);
  assert.deepEqual(rgbOf(row.background), [158, 43, 37], "a failed row is not --signal: " + row.text);
  assert.deepEqual(rgbOf(row.color), [251, 251, 250], "a failed row is not --canvas: " + row.text);
  assert.ok(row.width >= measured.viewport.clientWidth - 1,
    "failed background is narrower than the viewport: " + row.width + " vs " + measured.viewport.clientWidth);
  assert.ok(row.width > row.textWidth + 20,
    "failed background hugs the text instead of the row: " + row.width + " vs " + row.textWidth);
  assert.ok(Math.abs(row.left - measured.viewport.left) <= 1,
    "failed row does not begin at the viewport edge: " + row.left + " vs " + measured.viewport.left);
}

test("failed rows wear the full-row alert background while every other row and Copy stay plain", { skip: SKIP }, async () => {
  const BACKLOGS = {
    count: 4,
    value: [
      { id: "Microsoft.RequirementCategory", name: "Stories", rank: 1, workItemTypes: [{ name: "User Story" }] },
      { id: "Microsoft.FeatureCategory", name: "Features", rank: 2, workItemTypes: [{ name: "Feature" }] },
      { id: "Microsoft.EpicCategory", name: "Epics", rank: 3, workItemTypes: [{ name: "Epic" }] }
    ]
  };
  const TYPES = { count: 3, value: [{ name: "Epic" }, { name: "Feature" }, { name: "User Story" }] };
  const reply = (status, body) => ({
    status: status,
    headers: { get: () => "application/json" },
    text: async () => JSON.stringify(body)
  });
  let mode = "ok";
  const fetchImpl = async (url) => {
    if (mode === "reset") {
      const err = new TypeError("fetch failed");
      err.cause = { code: "ECONNRESET" };
      throw err;
    }
    if (mode === "fail404") return reply(404, { message: "nope" });
    const pathname = new URL(url).pathname;
    if (pathname === "/example/_apis/projects/PACT") return reply(200, { id: "proj-1", name: "PACT" });
    if (pathname === "/example/_apis/projects/proj-1/teams") {
      return reply(200, { count: 1, value: [{ id: "team-1", name: "PACT Team" }] });
    }
    if (pathname === "/example/PACT/PACT%20Team/_apis/work/backlogs") return reply(200, BACKLOGS);
    if (pathname === "/example/PACT/_apis/work/backlogs") return reply(200, BACKLOGS);
    if (pathname === "/example/PACT/_apis/wit/workitemtypes") return reply(200, TYPES);
    return reply(404, {});
  };

  const base = await startApp({ fetchImpl: fetchImpl });
  const browser = await launch(path.join(tempDir(), "profile-failed"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, base, 1280, 800, ".blk");
    await clearBootLogs(base);
    await openDock(browser);

    await browser.evaluate(`(function () {
      window.__copied = null;
      try {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: function (text) { window.__copied = text; return Promise.resolve(); } }
        });
      } catch (err) { return false; }
      return !!(navigator.clipboard && navigator.clipboard.writeText);
    })()`);

    /* --- Info: successful and pending rows stay plain -------------------- */
    mode = "ok";
    await postJson(base, "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
    await waitLines(browser, 6);
    const infoSuccess = await browser.evaluate(ROWS_MEASURE);
    assert.equal(infoSuccess.tokenSignal, "#9E2B25");
    assert.equal(infoSuccess.tokenCanvas, "#FBFBFA");
    assert.equal(infoSuccess.rows.length, 6);
    assert.ok(infoSuccess.rows.some((row) => row.text.includes("┌─") && row.text.includes("...")),
      "the pending start header is missing");
    assert.ok(infoSuccess.rows.some((row) => row.text.includes("└─") && row.text.includes("200")),
      "the successful closing line is missing");
    infoSuccess.rows.forEach(assertPlainRow);
    assert.equal(contrastRatio([158, 43, 37], [251, 251, 250]).toFixed(2), "7.18");

    /* --- Info: 4xx/5xx ado call and api close are failed ----------------- */
    mode = "fail404";
    await postJson(base, "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
    await waitLines(browser, 9);
    const infoFailed = await browser.evaluate(ROWS_MEASURE);
    assert.equal(infoFailed.rows.length, 9);
    const new404 = infoFailed.rows.slice(-3);
    assertPlainRow(new404[0]);
    assert.ok(new404[0].text.includes("┌─") && new404[0].text.includes("..."), new404[0].text);
    assertFailedRow(new404[1], infoFailed);
    assert.ok(new404[1].text.includes("ado") && new404[1].text.includes("404"), new404[1].text);
    assertFailedRow(new404[2], infoFailed);
    assert.ok(new404[2].text.includes("api") && new404[2].text.includes("404"), new404[2].text);
    infoFailed.rows.slice(0, 6).forEach(assertPlainRow);

    /* --- Info: a transport error is failed, and Copy stays plain text ---- */
    mode = "reset";
    await postJson(base, "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
    await waitLines(browser, 12);
    const infoTransport = await browser.evaluate(ROWS_MEASURE);
    const newReset = infoTransport.rows.slice(-3);
    assertPlainRow(newReset[0]);
    assertFailedRow(newReset[1], infoTransport);
    assert.ok(newReset[1].text.includes("ECONNRESET"), newReset[1].text);
    assertFailedRow(newReset[2], infoTransport);
    assert.ok(newReset[2].text.includes("502"), newReset[2].text);
    // Status text and the error code stay visible; colour is not the only cue.
    assert.ok(newReset[1].text.includes("-"), newReset[1].text);

    await browser.evaluate("document.getElementById('server-logs-copy').click(); true");
    await until(browser, "window.__copied !== null", "Copy did not write the log text");
    const copiedInfo = await browser.evaluate("window.__copied");
    const serverInfo = await (await fetch(base + "/api/logs")).json();
    assert.equal(copiedInfo, infoTransport.preText, "Copy changed the dock text");
    assert.equal(copiedInfo, serverInfo.lines.join("\n"), "Copy differs from the server tail");
    assert.equal(copiedInfo.includes("\u001b"), false, "Copy carries an ANSI escape");
    assert.ok(copiedInfo.includes("ECONNRESET"), copiedInfo);

    /* --- Debug: failed call rows are failed, bodies and success stay plain */
    await browser.evaluate("document.getElementById('server-logs-level-debug').click(); true");
    await until(browser, "document.getElementById('server-logs-hint').textContent === " + JSON.stringify(SERVER_LOGS_HINTS.debug),
      "Debug did not draw its hint");
    await clearLogs(base);
    await until(browser, "document.getElementById('server-logs-lines').hidden", "Clear did not empty the dock");

    mode = "fail404";
    await postJson(base, "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
    await waitLines(browser, 4);
    const debugFailed = await browser.evaluate(ROWS_MEASURE);
    assert.equal(debugFailed.rows.length, 4, debugFailed.preText);
    const debugRows = debugFailed.rows;
    assertPlainRow(debugRows[0]);
    assert.ok(debugRows[0].text.includes("┌─") && debugRows[0].text.includes("..."));
    assertFailedRow(debugRows[1], debugFailed);
    assert.ok(debugRows[1].text.includes("ado") && debugRows[1].text.includes("404"), debugRows[1].text);
    assertPlainRow(debugRows[2]);
    assert.match(debugRows[2].text, /^│\s+response: /, "the body line is not beneath its call");
    assertFailedRow(debugRows[3], debugFailed);
    assert.ok(debugRows[3].text.includes("api") && debugRows[3].text.includes("404"), debugRows[3].text);

    mode = "ok";
    await postJson(base, "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
    await waitLines(browser, 14);
    const debugSuccess = await browser.evaluate(ROWS_MEASURE);
    const successRows = debugSuccess.rows.slice(4);
    assert.ok(successRows.some((row) => /^│\s+response: /.test(row.text)), "debug bodies are missing");
    assert.ok(successRows.some((row) => row.text.includes("ado") && row.text.includes("200")));
    successRows.forEach(assertPlainRow);

    /* --- A long failed line scrolls horizontally, and the fill stays under it */
    const long = "x".repeat(520);
    await postJson(base, "/api/ado/import?note=" + long, { id: "not-a-number" });
    await until(browser, "(function(){ var t = document.getElementById('server-logs-lines').textContent; " +
      "return t && t.includes('note=" + long + "'); })()", "the long failed line never drew");
    await until(browser, "(function () { var v = document.getElementById('server-logs-viewport'); " +
      "return v.scrollHeight - v.scrollTop - v.clientHeight <= 2; })()", "the dock did not follow the tail");
    const scrollMeasure = await browser.evaluate(`(function () {
      var viewport = document.getElementById('server-logs-viewport');
      var rows = [].slice.call(document.querySelectorAll('#server-logs-lines .server-logs__line'));
      var closed = rows.filter(function (row) {
        return row.classList.contains('is-failed') && row.textContent.includes('api') && row.textContent.includes('note=');
      })[0];
      function measure() {
        var vr = viewport.getBoundingClientRect();
        var r = closed.getBoundingClientRect();
        var y = (r.top + r.bottom) / 2;
        var leftHit = document.elementFromPoint(vr.left + 8, y);
        var rightHit = document.elementFromPoint(vr.left + viewport.clientWidth - 8, y);
        return {
          scrollLeft: viewport.scrollLeft,
          scrollWidth: viewport.scrollWidth,
          clientWidth: viewport.clientWidth,
          rowLeft: r.left,
          rowRight: r.right,
          rowWidth: r.width,
          rowTop: r.top,
          rowBottom: r.bottom,
          viewportLeft: vr.left,
          viewportRight: vr.right,
          viewportTop: vr.top,
          viewportBottom: vr.bottom,
          leftHitFailed: !!(leftHit && leftHit.closest && leftHit.closest('.server-logs__line.is-failed')),
          rightHitFailed: !!(rightHit && rightHit.closest && rightHit.closest('.server-logs__line.is-failed')),
          background: getComputedStyle(closed).backgroundColor,
          color: getComputedStyle(closed).color,
          text: closed.textContent
        };
      }
      viewport.scrollLeft = 0;
      var beforeScroll = measure();
      viewport.scrollLeft = viewport.scrollWidth - viewport.clientWidth;
      var afterScroll = measure();
      return { beforeScroll: beforeScroll, afterScroll: afterScroll };
    })()`);
    assert.ok(scrollMeasure.beforeScroll.scrollWidth > scrollMeasure.beforeScroll.clientWidth + 100,
      "the long failed line did not make the viewport scroll: " +
      scrollMeasure.beforeScroll.scrollWidth + " vs " + scrollMeasure.beforeScroll.clientWidth);
    assert.ok(scrollMeasure.beforeScroll.rowWidth >= scrollMeasure.beforeScroll.clientWidth - 1);
    assert.ok(scrollMeasure.beforeScroll.rowLeft <= scrollMeasure.beforeScroll.viewportLeft + 1);
    assert.ok(scrollMeasure.afterScroll.scrollLeft > 0, "the viewport did not scroll horizontally");
    assert.ok(scrollMeasure.afterScroll.rowLeft <= scrollMeasure.afterScroll.viewportLeft + 1,
      "the failed fill stopped at the left after scrolling");
    assert.ok(scrollMeasure.afterScroll.rowRight >= scrollMeasure.afterScroll.viewportLeft +
      scrollMeasure.afterScroll.clientWidth - 1,
    "the failed fill no longer covers the right edge after scrolling");
    assert.equal(scrollMeasure.afterScroll.leftHitFailed, true,
      "the failed background left the left of the viewport while scrolled");
    assert.equal(scrollMeasure.afterScroll.rightHitFailed, true,
      "the failed background left the right of the viewport while scrolled");
    assert.deepEqual(rgbOf(scrollMeasure.afterScroll.background), [158, 43, 37]);
    assert.deepEqual(rgbOf(scrollMeasure.afterScroll.color), [251, 251, 250]);
    assert.ok(scrollMeasure.afterScroll.text.includes("note=" + long));
    assert.match(scrollMeasure.afterScroll.text, /api POST\s+\d{3}/);

    // Copy in Debug is still the exact plain text, failed rows included.
    await browser.evaluate("window.__copied = null; document.getElementById('server-logs-copy').click(); true");
    await until(browser, "window.__copied !== null", "Debug Copy did not write the log text");
    const copiedDebug = await browser.evaluate("window.__copied");
    const debugState = await (await fetch(base + "/api/logs")).json();
    assert.equal(copiedDebug, debugState.lines.join("\n"), "Debug Copy differs from the server tail");
    assert.equal(copiedDebug.includes("\u001b"), false, "Debug Copy carries an ANSI escape");
    assert.ok(copiedDebug.includes("note=" + long));
    assert.ok(copiedDebug.includes("ECONNRESET") === false, "cleared Info lines came back");
  } finally {
    await browser.kill();
  }
});
