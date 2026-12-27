/*
 * A page load refreshes a plan file somebody else changed, and an ordinary
 * reload keeps the running server's Undo history.
 *
 * The browser cases drive the real page against the real server: an external
 * edit is written straight to the plan file, then the page loads and draws the
 * changed record with a clear notice; a server-side change followed by a plain
 * reload still offers Undo, and pressing it restores the plan.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("reload-browser");
const servers = [];
const browsers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));
after(() => Promise.all(browsers.map((kill) => kill())));

function planFixture() {
  return {
    schemaVersion: 1,
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: [], note: "" }],
    projects: [{ id: "atlas", name: "Atlas", colour: 0, tags: [], notes: "" }],
    assignments: [{
      id: "a1", projectId: "atlas", personId: "anna",
      start: "2026-01-05", end: "2026-01-09", share: 100, tags: [], note: ""
    }]
  };
}

async function startApp() {
  const dir = tempDir();
  const planPath = path.join(dir, "reload.pact.json");
  fs.writeFileSync(planPath, JSON.stringify(planFixture(), null, 2) + "\n");
  const store = createStore(planPath);
  const server = createServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    planPath: planPath,
    store: store
  };
}

async function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) options.body = JSON.stringify(body);
  const res = await fetch(base + urlPath, options);
  const payload = await res.json().catch(() => null);
  assert.ok(res.status < 400, method + " " + urlPath + " answered " + res.status + ": " + JSON.stringify(payload));
  return payload;
}

test("external edit, reload and unchanged reload behave as the page promises", { skip: SKIP }, async (t) => {
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);

  await t.test("a changed file is adopted on load, drawn, noticed and clears Undo", async () => {
    const app = await startApp();
    await api(app.base, "PATCH", "/api/projects/atlas", { name: "Before reload" });
    await openApp(browser, app.base, 1280, 800, ".blk");
    await until(browser, "!document.getElementById('undo-btn').disabled",
      "Undo was not offered before the external edit");

    const edited = JSON.parse(fs.readFileSync(app.planPath, "utf8"));
    edited.projects[0].name = "From disk";
    fs.writeFileSync(app.planPath, JSON.stringify(edited, null, 2) + "\n");

    await openApp(browser, app.base, 1280, 800, ".blk");
    await until(browser, "document.body.textContent.includes('From disk')",
      "the page did not draw the externally changed Project name");
    await until(browser, "!document.getElementById('undo-btn').disabled === false",
      "Undo was still offered after the external reload");
    await until(browser,
      "/changed on disk/.test((document.getElementById('pact-toast') || {}).textContent || '')",
      "the reload carried no notice that the plan file changed");
  });

  await t.test("an unchanged reload keeps the server's history and Undo works", async () => {
    const app = await startApp();
    await api(app.base, "PATCH", "/api/projects/atlas", { name: "Server changed" });
    await openApp(browser, app.base, 1280, 800, ".blk");
    await until(browser, "!document.getElementById('undo-btn').disabled",
      "Undo was not offered after the server-side change");

    await openApp(browser, app.base, 1280, 800, ".blk");
    await until(browser, "document.body.textContent.includes('Server changed')",
      "the reloaded page lost the server's change");
    await until(browser, "!document.getElementById('undo-btn').disabled",
      "an unchanged reload cleared the Undo history");

    await browser.evaluate("document.getElementById('undo-btn').click()");
    await until(browser, `(function () {
      return fetch(${JSON.stringify(app.base + "/api/plan")})
        .then(function (r) { return r.json(); })
        .then(function (plan) { return plan.projects[0].name === "Atlas"; });
    })()`, "Undo after the reload did not restore the Project name");
  });
});
