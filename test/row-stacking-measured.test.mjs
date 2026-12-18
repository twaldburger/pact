/*
 * Row stacking geometry measured in a browser: the screenshot case draws one
 * .blk per Assignment record, both Exports records share base 0 and touch as a
 * stepped run with their joined corners squared, and Scoping sits above them.
 *
 * The launch, the page and the waiting live in `test-support/browser.mjs`, so a
 * machine with no Chrome or Chromium skips, saying which piece is missing.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createStore, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp } from "../test-support/browser.mjs";

const tempDir = scratch("row-stacking-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

async function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (body !== undefined) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const payload = await res.json().catch(() => null);
  assert.ok(res.status < 400, method + " " + urlPath + " answered " + res.status + ": " + JSON.stringify(payload));
  return payload;
}

async function startApp() {
  const store = createStore(path.join(tempDir(), "pact.json"));
  const server = createServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const base = "http://127.0.0.1:" + server.address().port;

  const person = await api(base, "POST", "/api/people", {
    id: "diego", name: "Diego Santos", availability: 100, tags: [], note: ""
  });
  const exportsProject = await api(base, "POST", "/api/projects", {
    name: "Usage reporting and exports", colour: 1, tags: [], notes: ""
  });
  const scopingProject = await api(base, "POST", "/api/projects", {
    name: "Scoping", colour: 3, tags: [], notes: ""
  });
  // Screenshot case: 60% then 80% Exports with two 20% Scoping records beside.
  const records = [
    { id: "e1", projectId: exportsProject.id, personId: person.id, start: day(0), end: day(27), share: 60 },
    { id: "e2", projectId: exportsProject.id, personId: person.id, start: day(28), end: day(77), share: 80 },
    { id: "s1", projectId: scopingProject.id, personId: person.id, start: day(28), end: day(53), share: 20 },
    { id: "s2", projectId: scopingProject.id, personId: person.id, start: day(54), end: day(77), share: 20 }
  ];
  for (const record of records) {
    await api(base, "POST", "/api/assignments", Object.assign({ tags: [], note: "" }, record));
  }
  return { base: base, personId: person.id };
}

function measureRow(personId) {
  return `(function () {
    var row = document.querySelector('.row[data-person="${personId}"]');
    if (!row) return null;
    return [].slice.call(row.querySelectorAll('.blk[data-assignment]')).map(function (b) {
      var r = b.getBoundingClientRect();
      var s = getComputedStyle(b);
      return {
        id: b.dataset.assignment,
        base: b.dataset.base,
        bottom: r.bottom, top: r.top, left: r.left, right: r.right,
        height: r.height,
        joinLeft: b.classList.contains('is-join-left'),
        joinRight: b.classList.contains('is-join-right'),
        leftRadius: s.borderBottomLeftRadius,
        rightRadius: s.borderBottomRightRadius
      };
    });
  })()`;
}

test("the screenshot row draws one block per record, bases 0/80%, and joined Exports corners", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1280, 800, '.blk[data-assignment="e2"]');
    const measured = await browser.evaluate(measureRow(app.personId));
    assert.ok(measured, "the Person's row was never drawn");
    assert.equal(measured.length, 4, "one .blk per Assignment record");
    const byId = {};
    measured.forEach(function (block) { byId[block.id] = block; });

    assert.equal(byId.e1.base, "0");
    assert.equal(byId.e2.base, "0");
    assert.equal(byId.s1.base, "0.8");
    assert.equal(byId.s2.base, "0.8");

    // Both Exports records share the bottom edge and touch horizontally.
    assert.ok(Math.abs(byId.e1.bottom - byId.e2.bottom) <= 1,
      "the Exports records do not share a bottom edge");
    assert.ok(Math.abs(byId.e1.right - byId.e2.left) <= 1,
      "the Exports records do not touch");
    // The stepped run squares only the joined side of each record; the outer
    // corners keep their radius.
    assert.equal(byId.e1.joinRight, true);
    assert.equal(byId.e2.joinLeft, true);
    assert.equal(byId.e1.rightRadius, "0px");
    assert.equal(byId.e2.leftRadius, "0px");
    assert.notEqual(byId.e1.leftRadius, "0px");
    assert.notEqual(byId.e2.rightRadius, "0px");

    // Scoping sits above Exports: its bottom edge meets the top of the 80%
    // Exports block, and both Scoping records share that base.
    assert.ok(Math.abs(byId.s1.bottom - byId.e2.top) <= 1,
      "Scoping is not stacked directly above the Exports block");
    assert.ok(Math.abs(byId.s1.bottom - byId.s2.bottom) <= 1,
      "the two Scoping records do not share their base");
  } finally {
    await browser.kill();
  }
});
