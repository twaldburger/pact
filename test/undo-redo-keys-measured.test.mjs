/*
 * Ctrl+Z and Ctrl+Y step the plan's history through the same path as the
 * Undo and Redo buttons, and stand down wherever a nearer control owns the
 * keyboard.
 *
 * The browser cases drive the real page against the real server: a plan change
 * is made through the API, Ctrl+Z and Ctrl+Y are dispatched as cancelable
 * keyboard events, and the plan is read back to see the undo and the redo. The
 * text-field, empty-history, panel, Options-menu and report cases assert that
 * the key is left unclaimed and no undo/redo request is sent.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("undo-redo-keys-browser");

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

const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

async function startApp() {
  const store = createStore(path.join(tempDir(), "pact.json"));
  const server = createServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const base = "http://127.0.0.1:" + server.address().port;
  const plan = await api(base, "GET", "/api/plan");
  const project = plan.projects[0];
  return { base: base, projectId: project.id, projectName: project.name };
}

async function projectName(base, projectId) {
  const plan = await api(base, "GET", "/api/plan");
  return plan.projects.find((p) => p.id === projectId).name;
}

async function renameProject(app, name) {
  await api(app.base, "PATCH", "/api/projects/" + encodeURIComponent(app.projectId), { name: name });
}

async function watchHistoryCalls(browser) {
  await browser.evaluate(`(function () {
    window.__pactCalls = [];
    var original = window.fetch;
    window.fetch = function (url, opts) {
      window.__pactCalls.push([(opts && opts.method) || "GET", String(url)]);
      return original.apply(this, arguments);
    };
    return true;
  })()`);
}

async function historyCalls(browser) {
  return browser.evaluate(`window.__pactCalls.filter(function (call) {
    return /\\/api\\/(undo|redo)$/.test(call[1]);
  })`);
}

// Returns true when the event was left unclaimed (native handling kept).
async function pressCtrlKey(browser, key) {
  return browser.evaluate(`(function () {
    var e = new KeyboardEvent("keydown", {
      key: ${JSON.stringify(key)}, ctrlKey: true, bubbles: true, cancelable: true
    });
    return document.dispatchEvent(e);
  })()`);
}

function planNameIs(base, projectId, name) {
  return `(function () { return fetch(${JSON.stringify(base + "/api/plan")})` +
    `.then(function (r) { return r.json(); })` +
    `.then(function (p) { var project = p.projects.find(function (one) {` +
    ` return one.id === ${JSON.stringify(projectId)}; });` +
    ` return !!project && project.name === ${JSON.stringify(name)}; }); })()`;
}

const browsers = [];
after(() => Promise.all(browsers.map((kill) => kill())));

test("the history shortcuts are bound and stand down where the controls do", () => {
  const APP = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  const DOCS = readFileSync(new URL("../docs/features.md", import.meta.url), "utf8");
  assert.match(APP, /document\.addEventListener\("keydown", onHistoryKey\);/);
  const handler = APP.match(/function onHistoryKey\(e\) \{[\s\S]*?\n\}/);
  assert.ok(handler, "the history keyboard handler is defined");
  assert.match(handler[0], /if \(e\.defaultPrevented\) return;/);
  assert.match(handler[0], /if \(!e\.ctrlKey \|\| e\.altKey \|\| e\.metaKey \|\| e\.shiftKey\) return;/);
  assert.match(handler[0], /e\.key\.toLowerCase\(\)/);
  assert.match(handler[0], /if \(isTextEditing\(\) \|\| isReport\) return;/);
  assert.match(handler[0], /if \(panel \|\| \(optionsMenu && !optionsMenu\.hidden\)\) return;/);
  assert.match(handler[0], /is-dragging/);
  assert.match(handler[0], /btn\.disabled/);
  assert.match(handler[0], /e\.preventDefault\(\);/);
  assert.match(handler[0], /undoPlan\(\)/);
  assert.match(handler[0], /redoPlan\(\)/);

  const prose = DOCS.replace(/\s+/g, " ");
  assert.match(prose, /`Ctrl\+Z` steps back and `Ctrl\+Y` steps forward through the same path as the buttons/);
  assert.doesNotMatch(prose, /There is no keyboard shortcut/);
});

test("Ctrl+Z and Ctrl+Y undo and redo a plan change in the running app", { skip: SKIP }, async (t) => {
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);

  try {
    await t.test("Ctrl+Z undoes and Ctrl+Y redoes through the buttons' history", async () => {
      const app = await startApp();
      const renamed = "Renamed for the shortcuts";
      await renameProject(app, renamed);
      await openApp(browser, app.base, 1280, 800, ".blk");
      await until(browser, "!document.getElementById('undo-btn').disabled", "Undo was not offered");

      assert.equal(await pressCtrlKey(browser, "z"), false, "Ctrl+Z was not claimed");
      await until(browser, planNameIs(app.base, app.projectId, app.projectName),
        "Ctrl+Z did not undo the plan change");
      await until(browser, "!document.getElementById('redo-btn').disabled",
        "Redo was not offered after Ctrl+Z");

      assert.equal(await pressCtrlKey(browser, "y"), false, "Ctrl+Y was not claimed");
      await until(browser, planNameIs(app.base, app.projectId, renamed),
        "Ctrl+Y did not redo the plan change");
      await until(browser, "!document.getElementById('undo-btn').disabled",
        "Undo was not restored after Ctrl+Y");
    });

    await t.test("Ctrl+Z in a focused text field leaves the plan and native handling alone", async () => {
      const app = await startApp();
      const renamed = "Renamed while typing";
      await renameProject(app, renamed);
      await openApp(browser, app.base, 1280, 800, ".blk");
      await until(browser, "!document.getElementById('undo-btn').disabled", "Undo was not offered");
      await watchHistoryCalls(browser);

      const result = await browser.evaluate(`(function () {
        var input = document.getElementById("filter-input");
        input.focus();
        var e = new KeyboardEvent("keydown", {
          key: "z", ctrlKey: true, bubbles: true, cancelable: true
        });
        return { canceled: !input.dispatchEvent(e), focused: document.activeElement === input };
      })()`);
      assert.equal(result.focused, true, "the filter input did not hold focus");
      assert.equal(result.canceled, false, "Ctrl+Z was prevented inside a text field");
      assert.deepEqual(await historyCalls(browser), [], "Ctrl+Z called the history API while typing");
      assert.equal(await projectName(app.base, app.projectId), renamed,
        "Ctrl+Z changed the plan while typing");
    });

    await t.test("an empty history makes the shortcuts stand down", async () => {
      const app = await startApp();
      await openApp(browser, app.base, 1280, 800, ".blk");
      await until(browser, "document.getElementById('undo-btn').disabled && document.getElementById('redo-btn').disabled",
        "the history buttons were not disabled on a fresh plan");
      await watchHistoryCalls(browser);

      assert.equal(await pressCtrlKey(browser, "z"), true, "Ctrl+Z was claimed with nothing to undo");
      assert.equal(await pressCtrlKey(browser, "y"), true, "Ctrl+Y was claimed with nothing to redo");
      assert.deepEqual(await historyCalls(browser), [],
        "the shortcuts called the history API with nothing to step to");
      assert.equal(await projectName(app.base, app.projectId), app.projectName,
        "the shortcuts changed an empty-history plan");
    });

    await t.test("an open Options menu keeps the shortcuts for itself", async () => {
      const app = await startApp();
      const renamed = "Renamed behind the menu";
      await renameProject(app, renamed);
      await openApp(browser, app.base, 1280, 800, ".blk");
      await until(browser, "!document.getElementById('undo-btn').disabled", "Undo was not offered");
      await browser.evaluate("document.getElementById('options-btn').click(); true");
      await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu did not open");
      await watchHistoryCalls(browser);

      assert.equal(await pressCtrlKey(browser, "z"), true, "Ctrl+Z was claimed behind the Options menu");
      assert.deepEqual(await historyCalls(browser), [],
        "the shortcuts called the history API behind the Options menu");
      assert.equal(await projectName(app.base, app.projectId), renamed,
        "Ctrl+Z changed the plan behind the Options menu");
    });

    await t.test("an open panel keeps the shortcuts for itself", async () => {
      const app = await startApp();
      const renamed = "Renamed behind the panel";
      await renameProject(app, renamed);
      await openApp(browser, app.base, 1280, 800, ".blk");
      await until(browser, "!document.getElementById('undo-btn').disabled", "Undo was not offered");
      await browser.evaluate(
        "document.querySelector('.stack__item[data-project=\"" + app.projectId + "\"]').click(); true");
      await until(browser, "!!document.querySelector('.panel')", "the Project panel did not open");
      await browser.evaluate("(function () { if (document.activeElement) document.activeElement.blur(); return true; })()");
      await watchHistoryCalls(browser);

      assert.equal(await pressCtrlKey(browser, "z"), true, "Ctrl+Z was claimed behind an open panel");
      assert.deepEqual(await historyCalls(browser), [],
        "the shortcuts called the history API behind an open panel");
      assert.equal(await projectName(app.base, app.projectId), renamed,
        "Ctrl+Z changed the plan behind an open panel");
    });

    await t.test("the report leaves the shortcuts alone", async () => {
      const app = await startApp();
      const renamed = "Renamed before the report";
      await renameProject(app, renamed);
      await openApp(browser, app.base, 1280, 800, "#tl.is-report", "/report.html");
      await watchHistoryCalls(browser);

      assert.equal(await pressCtrlKey(browser, "z"), true, "Ctrl+Z was claimed in the report");
      assert.equal(await pressCtrlKey(browser, "y"), true, "Ctrl+Y was claimed in the report");
      assert.deepEqual(await historyCalls(browser), [],
        "the shortcuts called the history API in the report");
      assert.equal(await projectName(app.base, app.projectId), renamed,
        "Ctrl+Z changed the plan from the report");
    });
  } finally {
    await browser.kill();
  }
});
