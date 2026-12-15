/*
 * The linked-Assignment controls, measured in a browser: the operations list
 * grouped by work item (a single record as one row, several as a work-item row
 * with indented per-record lines), a conflict drawn once for the work item, and
 * a per-record Unlink; and the live unlinked Assignment's ADO row opening its
 * one inline item field, closing on Escape and linking on Link.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, todayISO } from "../lib/plan.mjs";
import { seedPlan } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("ado-links-browser");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

function fixturePlan() {
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.projects.push({ id: "invoices", name: "Invoices", colour: 4, notes: "", tags: [] });
  plan.people[0].email = "anna@example.com";
  plan.assignments.push(
    {
      id: "multi-a", projectId: "atlas", personId: "anna", start: day(0), end: day(10),
      share: 40, name: "PACT agreed", tags: [], note: "",
      link: { workItemId: 40, workItemType: "User Story", datesAssumed: false }
    },
    {
      id: "multi-b", projectId: "atlas", personId: "ben", start: day(0), end: day(10),
      share: 40, name: "PACT agreed", tags: [], note: "",
      link: { workItemId: 40, workItemType: "User Story", datesAssumed: false }
    },
    {
      id: "single-c", projectId: "atlas", personId: "cara", start: day(0), end: day(10),
      share: 20, name: "Single work", tags: [], note: "",
      link: { workItemId: 41, workItemType: "User Story", datesAssumed: false }
    },
    {
      id: "hand", projectId: "invoices", personId: "anna", start: day(1), end: day(9),
      share: 20, name: "Hand drawn", tags: ["work:link"], note: "keep me"
    }
  );
  plan.adoBaselines = {
    "40": { rev: 5, workItemType: "User Story", values: { title: "Shared title" } },
    "41": { rev: 2, workItemType: "User Story", values: { title: "Single work" } }
  };
  return plan;
}

function adoStub() {
  const items = {
    40: { rev: 5, fields: { "System.Title": "Renamed in ADO", "System.WorkItemType": "User Story" } },
    41: { rev: 2, fields: { "System.Title": "Single work", "System.WorkItemType": "User Story" } },
    1000: { rev: 3, fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic" } },
    1001: {
      rev: 7,
      fields: { "System.Title": "PDF export", "System.WorkItemType": "Feature", "System.Parent": 1000 }
    }
  };
  const reply = (status, body) => ({
    status: status,
    headers: { get: () => null },
    text: async () => (body === undefined || body === null ? ""
      : typeof body === "string" ? body : JSON.stringify(body))
  });
  const answerOf = (id) => ({
    id: id,
    rev: items[id].rev,
    fields: items[id].fields,
    relations: []
  });
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    const pathname = parsed.pathname.replace(/^\/example/, "");
    if (pathname === "/PACT/_apis/wit/workitems") {
      const ids = String(parsed.searchParams.get("ids") || "").split(",").map(Number);
      const value = ids.filter((id) => items[id]).map(answerOf);
      return reply(200, { count: value.length, value: value });
    }
    const one = /^\/PACT\/_apis\/wit\/workitems\/(\d+)$/.exec(pathname);
    if (one) {
      const id = Number(one[1]);
      if (!items[id]) return reply(404, {});
      return reply(200, answerOf(id));
    }
    return reply(404, {});
  };
  return { fetchImpl: fetchImpl };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  const store = createStore(planFile);
  const stub = adoStub();
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const tokenFile = path.join(dir, ".config", "pact", "ado-pat");
  fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
  fs.writeFileSync(tokenFile, TOKEN + "\n");
  return { base: "http://127.0.0.1:" + server.address().port, store: store, planFile: planFile };
}

const browsers = [];
after(() => Promise.all(browsers.map((kill) => kill())));

const MEASURE_LIST = `(function () {
  var list = document.getElementById('ado-link-list');
  var panel = document.querySelector('.panel');
  var box = function (el) { var r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, height: r.height, top: r.top }; };
  var groups = [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-group'));
  var singles = [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-row:not(.ado__links-group)'));
  return {
    count: document.getElementById('ado-link-count').textContent,
    groups: groups.length,
    singles: singles.length,
    records: groups.length ? [].slice.call(groups[0].querySelectorAll('.ado__links-record')).map(function (line) {
      return {
        text: line.textContent,
        person: (line.querySelector('.ado__links-person') || {}).textContent || '',
        unlinks: line.querySelectorAll('.ado__unlink').length,
        box: box(line)
      };
    }) : [],
    groupHead: groups.length ? box(groups[0].querySelector('.ado__links-head')) : null,
    groupHeadButtons: groups.length ? [].slice.call(groups[0].querySelectorAll('.ado__links-head button')).map(function (b) { return b.textContent; }) : [],
    singleHeadButtons: singles.length ? [].slice.call(singles[0].querySelectorAll('.ado__links-head button')).map(function (b) { return b.textContent; }) : [],
    conflicts: document.querySelectorAll('#ado-link-list .ado__conflict').length,
    groupConflicts: groups.length ? groups[0].querySelectorAll('.ado__conflict').length : 0,
    singleConflicts: singles.length ? singles[0].querySelectorAll('.ado__conflict').length : 0,
    conflictText: document.querySelector('#ado-link-list .ado__conflict') ? document.querySelector('#ado-link-list .ado__conflict').textContent : '',
    panel: box(panel),
    list: box(list),
    recordsWrapLeft: groups.length && groups[0].querySelector('.ado__links-records') ? box(groups[0].querySelector('.ado__links-records')).left : null
  };
})()`;

test("grouped operations list and inline Link control are drawn and measured in the browser", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await until(browser, "document.getElementById('ado-operations') && document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false'",
      "the ADO operations button never became enabled");
    await browser.evaluate("document.getElementById('ado-operations').click()");
    await until(browser, "!!document.querySelector('#ado-link-list .ado__links-row')", "the linked list never drew");

    // One grouped work item with two Assignments, one single record, count line.
    const before = await browser.evaluate(MEASURE_LIST);
    assert.equal(before.count, "2 linked items (3 Assignments)");
    assert.equal(before.groups, 1);
    assert.equal(before.singles, 1);
    assert.equal(before.records.length, 2);
    assert.deepEqual(before.records.map((line) => line.person).sort(), ["Anna Meier", "Ben Falk"]);
    assert.deepEqual(before.records.map((line) => line.unlinks), [1, 1]);
    assert.deepEqual(before.groupHeadButtons, ["Sync"]);
    assert.deepEqual(before.singleHeadButtons, ["Sync", "Unlink"]);
    // The record lines are indented under the work-item head and fit the panel.
    assert.ok(before.recordsWrapLeft > before.groupHead.left,
      "the record lines are not indented under the work-item row");
    before.records.forEach((line) => {
      assert.ok(line.box.left >= before.recordsWrapLeft - 1, "a record line starts left of its indent");
      assert.ok(line.box.right <= before.panel.right + 1, "a record line overflowed the panel");
    });
    assert.ok(before.list.right <= before.panel.right + 1, "the list overflowed the panel");

    // One conflict for the work item, drawn once under the grouped row.
    await browser.evaluate("document.getElementById('ado-sync').click()");
    await until(browser, "!!document.querySelector('#ado-link-list .ado__conflict')", "the sync preview never drew a conflict");
    const conflicted = await browser.evaluate(MEASURE_LIST);
    assert.equal(conflicted.conflicts, 1);
    assert.equal(conflicted.groupConflicts, 1);
    assert.equal(conflicted.singleConflicts, 0);
    assert.match(conflicted.conflictText, /PACT has PACT agreed/);
    assert.match(conflicted.conflictText, /Azure DevOps has Renamed in ADO/);
    assert.match(conflicted.count, /2 linked items \(3 Assignments\), 1 with a conflict/);

    // Per-record Unlink removes one record's link and leaves its sibling linked.
    await browser.evaluate("document.querySelector('.ado__links-group .ado__links-record .ado__unlink').click()");
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-group').length === 0 && document.querySelectorAll('#ado-link-list .ado__links-row').length === 2",
      "unlinking one record did not leave its sibling as a single row");
    const remaining = app.store.get().assignments.filter((a) => a.link && a.link.workItemId === 40);
    assert.equal(remaining.length, 1);
    assert.equal(app.store.get().assignments.filter((a) => a.link && a.link.workItemId === 41).length, 1);

    // Close the operations panel and open the live unlinked Assignment's panel.
    await browser.evaluate("document.querySelector('.panel__close').click()");
    await until(browser, "!document.querySelector('.panel')", "the operations panel never closed");
    await browser.evaluate("document.querySelector('.blk[data-assignment=\"hand\"]').click()");
    await until(browser, "!!document.getElementById('assignment-ado-link')", "the Assignment panel's ADO row never opened");
    const row = await browser.evaluate(`(function () {
      var row = document.getElementById('assignment-ado-link');
      var open = document.getElementById('assignment-ado-link-open');
      return { text: row.textContent, open: !!open, title: open ? open.getAttribute('title') : '' };
    })()`);
    assert.match(row.text, /not linked/);
    assert.equal(row.open, true);
    assert.match(row.title, /title only/);
    assert.match(row.title, /dates and iteration are never compared or written/);

    // Link... opens one field; Escape closes it without closing the panel.
    await browser.evaluate("document.getElementById('assignment-ado-link-open').click()");
    const openField = await browser.evaluate(`(function () {
      var field = document.getElementById('assignment-ado-link-input');
      var submit = document.getElementById('assignment-ado-link-submit');
      var r = field.getBoundingClientRect();
      return { hidden: field.closest('.ado__linkfield').hidden, width: r.width, placeholder: field.getAttribute('placeholder'),
        title: field.getAttribute('title'), submit: submit.textContent, submitTitle: submit.getAttribute('title') };
    })()`);
    assert.equal(openField.hidden, false);
    assert.ok(openField.width > 40, "the inline item field is not drawable");
    assert.equal(openField.placeholder, "12345 or a work item URL");
    assert.match(openField.title, /title only/);
    assert.equal(openField.submit, "Link");
    assert.match(openField.submitTitle, /title only/);

    await browser.evaluate(`(function () {
      var field = document.getElementById('assignment-ado-link-input');
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return true;
    })()`);
    const closed = await browser.evaluate(`(function () {
      return { panel: !!document.querySelector('.panel'), editorHidden: document.querySelector('.ado__linkfield').hidden,
        baseHidden: document.querySelector('.ado__linkwrapbase').hidden };
    })()`);
    assert.equal(closed.panel, true, "Escape closed the whole panel instead of the field");
    assert.equal(closed.editorHidden, true);
    assert.equal(closed.baseHidden, false);

    // Open it again, enter an id and Link: the route links and the row shows it.
    await browser.evaluate("document.getElementById('assignment-ado-link-open').click()");
    await browser.evaluate(`(function () {
      document.getElementById('assignment-ado-link-input').value = '1001';
      document.getElementById('assignment-ado-link-submit').click();
      return true;
    })()`);
    await until(browser, "!document.querySelector('.panel')", "the panel never closed after Link");
    await until(browser, "fetch('/api/plan').then(function (r) { return r.json(); }).then(function (p) { return p.assignments.some(function (a) { return a.id === 'hand' && a.link && a.link.workItemId === 1001; }); })",
      "the inline Link never landed on the plan");
    await browser.evaluate("document.querySelector('.blk[data-assignment=\"hand\"]').click()");
    await until(browser, "!!document.getElementById('assignment-ado-link')", "the linked Assignment panel never reopened");
    const linkedRow = await browser.evaluate(`(function () {
      var row = document.getElementById('assignment-ado-link');
      return { text: row.textContent, open: !!document.getElementById('assignment-ado-link-open'), title: row.getAttribute('title') || row.querySelector('.ado__link').getAttribute('title') };
    })()`);
    assert.match(linkedRow.text, /Feature/);
    assert.match(linkedRow.text, /1001/);
    assert.equal(linkedRow.open, false, "Link... is still offered on a linked Assignment");
    assert.match(linkedRow.title, /title only/);
    const saved = app.store.get().assignments.filter((a) => a.id === "hand")[0];
    assert.equal(saved.name, "Hand drawn");
    assert.equal(saved.share, 20);
    assert.deepEqual(saved.tags, ["work:link"]);
    assert.equal(saved.note, "keep me");
    assert.deepEqual(saved.link, { workItemId: 1001, workItemType: "Feature", datesAssumed: false });
  } finally {
    await browser.kill();
  }
});
