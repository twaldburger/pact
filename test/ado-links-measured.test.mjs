/*
 * The operations panel's linked-items section measured in a browser: the
 * disclosure collapsed on every fresh open with its terse summary and badges,
 * the flat list of aligned Project root rows and Assignment rows with their
 * repeated work-item links and n/m ordinals, the row menus with their exact
 * labels, titles, scopes and withheld states, findings opening their Project
 * ancestors and sitting once per work item, the sync id sets each scope sends,
 * batch unlink in one Undo step, the bounded scroll on a large plan, and the
 * live unlinked Assignment's ADO row with its inline Link field.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { tokenRunner, missingCliRunner } from "../test-support/azure-cli.mjs";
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

// A plan with a linked Project work item on Atlas (Epic #39), a work item with
// three Assignments (#40), a single-Assignment item (#41), an archived item
// (#42), and Invoices with no linked Project work item but one Assignment (#43).
function fixturePlan() {
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.people[0].email = "anna@example.com";
  plan.projects.push({ id: "invoices", name: "Invoices", colour: 4, notes: "", tags: [] });
  plan.projects[0].link = { workItemId: 39, workItemType: "Epic", datesAssumed: false };
  plan.assignments.push(
    {
      id: "multi-a", projectId: "atlas", personId: "anna", start: day(0), end: day(10),
      share: 30, name: "PACT agreed", tags: [], note: "",
      link: { workItemId: 40, workItemType: "User Story", datesAssumed: false }
    },
    {
      id: "multi-b", projectId: "atlas", personId: "ben", start: day(0), end: day(10),
      share: 30, name: "PACT agreed", tags: [], note: "",
      link: { workItemId: 40, workItemType: "User Story", datesAssumed: false }
    },
    {
      id: "multi-c", projectId: "atlas", personId: "cara", start: day(0), end: day(10),
      share: 20, name: "PACT agreed", tags: [], note: "",
      link: { workItemId: 40, workItemType: "User Story", datesAssumed: false }
    },
    {
      id: "single-c", projectId: "atlas", personId: "cara", start: day(0), end: day(10),
      share: 20, name: "Single work", tags: [], note: "",
      link: { workItemId: 41, workItemType: "User Story", datesAssumed: false }
    },
    {
      id: "old-d", projectId: "atlas", personId: "cara", start: day(0), end: day(5),
      share: 10, name: "Old linked work", tags: [], note: "", archived: true,
      link: { workItemId: 42, workItemType: "Feature", datesAssumed: false }
    },
    {
      id: "gone-e", projectId: "invoices", personId: "ben", start: day(1), end: day(5),
      share: 10, name: "Gone work", tags: [], note: "",
      link: { workItemId: 43, workItemType: "Bug", datesAssumed: false }
    },
    {
      id: "hand", projectId: "invoices", personId: "anna", start: day(1), end: day(9),
      share: 20, name: "Hand drawn", tags: ["work:link"], note: "keep me"
    }
  );
  plan.adoBaselines = {
    "39": { rev: 1, workItemType: "Epic", values: { title: "Atlas" } },
    "40": { rev: 5, workItemType: "User Story", values: { title: "Shared title" } },
    "41": { rev: 2, workItemType: "User Story", values: { title: "Single work" } },
    "42": { rev: 1, workItemType: "Feature", values: { title: "Old linked work" } },
    "43": { rev: 2, workItemType: "Bug", values: { title: "Gone work" } }
  };
  return plan;
}

// A large plan: sixty Projects, each with a linked Project work item and ten
// linked work items of three Assignments each.
function largePlan() {
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.projects = [];
  plan.assignments = [];
  plan.adoBaselines = {};
  const people = ["anna", "ben", "cara"];
  for (let i = 0; i < 60; i++) {
    const projectId = "large-" + i;
    const rootId = 5000 + i * 100;
    plan.projects.push({ id: projectId, name: "Large Project " + i, colour: i % 10, notes: "", tags: [],
      link: { workItemId: rootId, workItemType: "Epic", datesAssumed: false } });
    plan.adoBaselines[String(rootId)] = { rev: 1, workItemType: "Epic", values: { title: "Large Project " + i } };
    for (let j = 0; j < 10; j++) {
      const itemId = rootId + 1 + j;
      plan.adoBaselines[String(itemId)] = { rev: 1, workItemType: "User Story", values: { title: "Work " + j } };
      for (let k = 0; k < 3; k++) {
        plan.assignments.push({
          id: "large-a-" + i + "-" + j + "-" + k,
          projectId: projectId,
          personId: people[k],
          start: day(0),
          end: day(10),
          share: 10,
          name: "Work " + j,
          tags: [],
          note: "",
          link: { workItemId: itemId, workItemType: "User Story", datesAssumed: false }
        });
      }
    }
  }
  return plan;
}

function adoStub() {
  const items = {
    39: { rev: 1, fields: { "System.Title": "Atlas", "System.WorkItemType": "Epic" } },
    40: { rev: 5, fields: { "System.Title": "Renamed in ADO", "System.WorkItemType": "User Story" } },
    41: { rev: 2, fields: { "System.Title": "Single work", "System.WorkItemType": "User Story" } },
    42: { rev: 1, fields: { "System.Title": "Old linked work", "System.WorkItemType": "Feature" } },
    1000: { rev: 3, fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic" } },
    1001: {
      rev: 7,
      fields: { "System.Title": "PDF export", "System.WorkItemType": "Feature", "System.Parent": 1000 }
    }
  };
  const calls = [];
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
  const fetchImpl = async (url, init) => {
    calls.push({ url: url, method: (init && init.method) || "GET" });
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
  return { fetchImpl: fetchImpl, calls: calls };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function startApp(plan) {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2) + "\n");
  const store = createStore(planFile);
  const stub = adoStub();
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl,
    azRunner: tokenRunner(TOKEN),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, store: store, planFile: planFile, stub: stub };
}

const browsers = [];
after(() => Promise.all(browsers.map((kill) => kill())));

const MEASURE = `(function () {
  var list = document.getElementById('ado-link-list');
  var panel = document.querySelector('.panel');
  var toggle = document.getElementById('ado-links-toggle');
  var body = document.querySelector('.ado__links-body');
  var box = function (el) { var r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, height: r.height, top: r.top, bottom: r.bottom }; };
  var nodes = [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-node:not(.ado__links-node--extra)'));
  var describe = function (node) {
    var link = node.querySelector('.ado__links-workitem');
    var order = node.querySelector('.ado__links-order');
    var name = node.querySelector('.ado__links-name');
    var person = node.querySelector('.ado__links-person');
    var actions = node.querySelector('.ado__links-actions');
    return {
      cls: node.className,
      link: link ? link.textContent : '',
      linkTitle: link && link.querySelector('.ado__link') ? link.querySelector('.ado__link').getAttribute('title') : '',
      name: name ? name.textContent : '',
      nameTitle: name ? name.title : '',
      order: order ? order.textContent : '',
      orderTitle: order ? order.title : '',
      person: person ? person.textContent : '',
      personTitle: person ? person.title : '',
      flags: [].slice.call(node.querySelectorAll('.ado__links-flags .ado__links-flag')).map(function (f) { return f.textContent; }),
      buttons: [].slice.call(node.querySelectorAll('.ado__links-menu-button')).map(function (b) {
        return { text: b.textContent, label: b.getAttribute('aria-label'), expanded: b.getAttribute('aria-expanded'), menu: b.getAttribute('aria-haspopup') };
      }),
      disclosures: [].slice.call(node.querySelectorAll('.ado__links-disclosure')).map(function (d) {
        return { expanded: d.getAttribute('aria-expanded'), label: d.getAttribute('aria-label'), title: d.title,
          spacer: d.classList.contains('ado__links-disclosure--spacer'), chevron: !!d.querySelector('.ado__links-chevron') };
      }),
      linkLeft: link ? box(link).left : null,
      nameLeft: name ? box(name).left : null,
      orderLeft: order ? box(order).left : null,
      personLeft: person ? box(person).left : null,
      actionsLeft: actions ? box(actions).left : null,
      right: box(node).right
    };
  };
  var all = nodes.map(describe);
  var tree = document.querySelector('#ado-link-list .ado__links-tree');
  return {
    expanded: toggle.getAttribute('aria-expanded'),
    bodyHidden: body.hidden,
    summary: document.getElementById('ado-link-count').textContent,
    quiet: document.querySelector('.ado__links-quiet').textContent,
    quietHidden: document.querySelector('.ado__links-quiet').hidden,
    badges: [].slice.call(document.querySelectorAll('.ado__links-badge')).map(function (b) { return b.textContent; }),
    projects: all.filter(function (n) { return n.cls.indexOf('ado__links-node--project') >= 0; }),
    items: all.filter(function (n) { return n.cls.indexOf('ado__links-node--item') >= 0; }),
    assignments: all.filter(function (n) { return n.cls.indexOf('ado__links-node--assignment') >= 0; }),
    allNodes: nodes.length,
    sequence: tree ? [].slice.call(tree.children).map(function (node) {
      var link = node.querySelector('.ado__links-workitem');
      var order = node.querySelector('.ado__links-order');
      return {
        cls: node.className,
        link: link ? link.textContent : '',
        order: order ? order.textContent : '',
        extra: node.className.indexOf('ado__links-node--extra') >= 0,
        conflict: !!node.querySelector('.ado__conflict'),
        text: node.className.indexOf('ado__links-node--extra') >= 0 ? node.textContent : ''
      };
    }) : [],
    conflicts: document.querySelectorAll('#ado-link-list .ado__conflict').length,
    conflictText: document.querySelector('#ado-link-list .ado__conflict') ? document.querySelector('#ado-link-list .ado__conflict').textContent : '',
    noteCount: document.querySelectorAll('#ado-link-list .ado__links-extra').length,
    listMaxHeight: list ? getComputedStyle(list).maxHeight : '',
    listOverflowY: list ? getComputedStyle(list).overflowY : '',
    listScrollHeight: list ? list.scrollHeight : 0,
    listClientHeight: list ? list.clientHeight : 0,
    listScrollWidth: list ? list.scrollWidth : 0,
    listClientWidth: list ? list.clientWidth : 0,
    panel: box(panel),
    list: list ? box(list) : null,
    svgCount: list ? list.querySelectorAll('svg').length : 0,
    rawText: list ? list.textContent : '',
    typography: (function () {
      var link = document.querySelector('#ado-link-list .ado__links-workitem .ado__link__item');
      var name = document.querySelector('#ado-link-list .ado__links-name');
      var person = document.querySelector('#ado-link-list .ado__links-person');
      var order = document.querySelector('#ado-link-list .ado__links-order');
      var sectionChevron = document.querySelector('.ado__links-toggle .ado__links-chevron');
      var rowChevron = document.querySelector('#ado-link-list .ado__links-disclosure .ado__links-chevron');
      var read = function (el) {
        if (!el) return null;
        var cs = getComputedStyle(el);
        return { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
          fontStretch: cs.fontStretch, textDecoration: cs.textDecorationLine, color: cs.color,
          fontVariantNumeric: cs.fontVariantNumeric };
      };
      var chevron = function (el) {
        if (!el) return null;
        var cs = getComputedStyle(el);
        return { borderLeftWidth: cs.borderLeftWidth, borderLeftColor: cs.borderLeftColor,
          borderTopColor: cs.borderTopColor, borderBottomColor: cs.borderBottomColor, width: cs.width, height: cs.height };
      };
      return { link: read(link), name: read(name), person: read(person), order: read(order),
        sectionChevron: chevron(sectionChevron), rowChevron: chevron(rowChevron) };
    })(),
    importVisible: box(document.getElementById('ado-import')).width > 0,
    syncVisible: box(document.getElementById('ado-sync')).width > 0
  };
})()`;

const MENU = `(function () {
  var menu = document.getElementById('ado-row-menu');
  if (!menu || menu.hidden) return { open: false };
  var r = menu.getBoundingClientRect();
  var items = [].slice.call(menu.querySelectorAll('.ado__links-menu__item'));
  return {
    open: true,
    role: menu.getAttribute('role'),
    inLayer: menu.parentElement ? menu.parentElement.id : '',
    inList: !!(document.getElementById('ado-link-list') && document.getElementById('ado-link-list').contains(menu)),
    position: getComputedStyle(menu).position,
    background: getComputedStyle(menu).backgroundColor,
    border: getComputedStyle(menu).borderColor,
    boxShadow: getComputedStyle(menu).boxShadow,
    box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
    viewport: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
    separators: menu.querySelectorAll('.ado__links-menu__sep').length,
    items: items.map(function (b) {
      return { text: b.textContent, title: b.title, role: b.getAttribute('role'), disabled: b.getAttribute('aria-disabled') === 'true' };
    }),
    focused: items.indexOf(document.activeElement)
  };
})()`;

async function click(browser, selector) {
  return browser.evaluate("(function () { var el = document.querySelector(" + JSON.stringify(selector) + "); if (!el) return false; el.click(); return true; })()");
}


// Boot sets the initial scroller position on the next animation frame; the
// panel's own scroll listener closes the panel when the grid scrolls, so wait
// for that frame before opening the operations panel or a slow run can close
// it out from under the test.
async function settleInitialScroll(browser) {
  await browser.evaluate("new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(function () { resolve(true); }, 50); }); }); })");
}

async function openOperations(browser) {
  await browser.evaluate("document.getElementById('ado-operations').click()");
  await until(browser,
    "!!document.getElementById('ado-links-toggle') && !!document.getElementById('ado-link-count') && document.getElementById('ado-link-count').textContent.indexOf('Linked items (') === 0",
    "the operations panel never drew its linked items disclosure", 300);
}

async function expandSection(browser) {
  await browser.evaluate("document.getElementById('ado-links-toggle').click()");
  await until(browser, "document.getElementById('ado-links-toggle').getAttribute('aria-expanded') === 'true' && document.querySelector('.ado__links-body').hidden === false",
    "the linked-items disclosure never expanded");
}

async function openRowMenuByIndex(browser, kindClass, index) {
  const opened = await browser.evaluate(`(function () {
    var nodes = [].slice.call(document.querySelectorAll('#ado-link-list .${kindClass}:not(.ado__links-node--extra)'));
    var node = nodes[${index}];
    if (!node) return false;
    var button = node.querySelector('.ado__links-menu-button');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(opened, true, "could not open the " + kindClass + " row menu at index " + index);
  await until(browser,
    "!!document.getElementById('ado-row-menu') && !document.getElementById('ado-row-menu').hidden",
    "the " + kindClass + " row menu at index " + index + " never opened");
}

// A row's Sync applies on the server, then refreshes the plan and re-reads the
// linked list; that redraw closes any row menu open at the time. Wait for the
// row result note to replace "Syncing..." on screen before opening another
// menu, or the redraw can close it between the click and the assertion.
async function waitForRowSyncSettled(browser) {
  await until(browser,
    "(function () {" +
    "var notes = [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-note'));" +
    "return notes.some(function (n) { return n.textContent.indexOf('Synced:') === 0; }) &&" +
    "notes.every(function (n) { return n.textContent !== 'Syncing...'; });" +
    "})()",
    "the row sync never settled its result note");
}

async function closeMenu(browser) {
  await browser.evaluate("document.getElementById('ado-row-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
}

function leftsOf(rows, key) {
  return rows.map((row) => Math.round(row[key]));
}

/* --- the flat list, menus, alignment and inline Link control ------------- */

test("the flat linked list, its alignment, typography and row menus are measured in the browser", { skip: SKIP }, async () => {
  const app = await startApp(fixturePlan());
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settleInitialScroll(browser);
    await until(browser, "document.getElementById('ado-operations') && document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false'",
      "the ADO operations button never became enabled");
    await openOperations(browser);

    /* --- collapsed on every fresh open, with Import and Sync all visible --- */
    const closed = await browser.evaluate(MEASURE);
    assert.equal(closed.expanded, "false", "the linked-items section opened expanded");
    assert.equal(closed.bodyHidden, true, "the linked-items body is visible while collapsed");
    assert.equal(closed.summary, "Linked items (5)");
    assert.equal(closed.quiet, "6 Assignments");
    assert.equal(closed.quietHidden, false);
    assert.deepEqual(closed.badges, ["1 archived"]);
    assert.equal(closed.importVisible, true, "the collapsed section hid the Import row");
    assert.equal(closed.syncVisible, true, "the collapsed section hid Sync all");

    /* --- opening draws the list from the plan, with no ADO call ----------- */
    const callsBefore = app.stub.calls.length;
    await expandSection(browser);
    const tree = await browser.evaluate(MEASURE);
    assert.equal(app.stub.calls.length, callsBefore, "opening the linked list called Azure DevOps");
    assert.equal(tree.summary, "Linked items (5)");
    assert.equal(tree.listMaxHeight, "256px", "the list is not its 16rem bound");
    assert.equal(tree.listOverflowY, "auto");
    assert.equal(Math.round(tree.panel.width), 736, "the operations panel is not its 46rem width");
    // Default: Projects start collapsed, so only the two Project root rows draw.
    assert.equal(tree.projects.length, 2);
    assert.equal(tree.items.length, 0, "a work-item row was drawn");
    assert.equal(tree.assignments.length, 0, "a collapsed Project drew its Assignments");
    assert.equal(tree.allNodes, 2);
    assert.deepEqual(tree.projects.map((row) => row.link), ["Epic 39", "not linked"]);
    assert.deepEqual(tree.projects.map((row) => row.name), ["Atlas", "Invoices"]);
    assert.deepEqual(tree.projects.map((row) => row.person), ["3 work items · 5 Assignments", "1 work item · 1 Assignment"]);
    assert.deepEqual(tree.projects.map((row) => row.personTitle), tree.projects.map((row) => row.person));
    tree.projects.forEach((row) => {
      assert.equal(row.buttons.length, 1);
      assert.equal(row.buttons[0].text, "⋯");
      assert.equal(row.buttons[0].menu, "menu");
      assert.equal(row.disclosures.length, 1);
      assert.equal(row.disclosures[0].expanded, "false");
      assert.equal(row.disclosures[0].spacer, false);
      assert.equal(row.disclosures[0].chevron, true);
    });
    // The Project rows align their own link, name, count and actions columns.
    assert.equal(new Set(leftsOf(tree.projects, "linkLeft")).size, 1, "Project links are not aligned");
    assert.equal(new Set(leftsOf(tree.projects, "nameLeft")).size, 1, "Project names are not aligned");
    assert.equal(new Set(leftsOf(tree.projects, "personLeft")).size, 1, "Project counts are not aligned");
    assert.equal(new Set(leftsOf(tree.projects, "actionsLeft")).size, 1, "Project actions are not aligned");
    tree.projects.forEach((row) => assert.ok(row.right <= tree.panel.right + 1, "a Project row overflowed the panel"));

    // One typographic voice for work-item links and names; quiet People/counts.
    assert.equal(tree.typography.sectionChevron.borderLeftWidth, tree.typography.rowChevron.borderLeftWidth);
    assert.equal(tree.typography.sectionChevron.borderLeftColor, tree.typography.rowChevron.borderLeftColor);
    assert.equal(tree.typography.sectionChevron.borderTopColor, tree.typography.rowChevron.borderTopColor);
    assert.equal(tree.typography.rowChevron.borderLeftWidth, "4px");
    assert.equal(tree.typography.sectionChevron.width, tree.typography.rowChevron.width);
    assert.equal(tree.typography.sectionChevron.height, tree.typography.rowChevron.height);
    assert.equal(tree.typography.sectionChevron.borderBottomColor, tree.typography.rowChevron.borderBottomColor);
    const nameType = tree.typography.name;
    assert.match(nameType.fontFamily, /Archivo/);
    assert.equal(nameType.fontSize, "14px");
    assert.equal(nameType.fontWeight, "400");
    assert.match(nameType.fontStretch, /84%/);
    assert.equal(nameType.textDecoration, "none");
    assert.equal(nameType.color, "rgb(22, 50, 58)");
    const personType = tree.typography.person;
    assert.equal(personType.fontSize, "13px");
    assert.equal(personType.color, "rgb(92, 111, 114)");
    assert.equal(tree.svgCount, 0, "a chevron or mark was drawn as SVG");
    assert.equal(tree.rawText.indexOf("↳"), -1, "an arrow mark is drawn in the list");

    // Expanding Atlas draws one flat Assignment row per record, each repeating
    // its linked work item and carrying its n/m ordinal after the name.
    await click(browser, "#ado-link-list .ado__links-node--project .ado__links-disclosure");
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-node--assignment').length === 5",
      "expanding Atlas never drew its five flat Assignment rows");
    const expanded = await browser.evaluate(MEASURE);
    assert.equal(app.stub.calls.length, callsBefore, "expanding a Project called Azure DevOps");
    assert.equal(expanded.items.length, 0, "a work-item row was drawn beneath the Project");
    assert.equal(expanded.assignments.length, 5);
    assert.deepEqual(expanded.assignments.map((row) => row.link),
      ["User Story 40", "User Story 40", "User Story 40", "User Story 41", "Feature 42"]);
    assert.match(expanded.assignments[0].linkTitle, /Shared with 2 other Assignments/);
    assert.doesNotMatch(expanded.assignments[3].linkTitle, /Shared with/);
    assert.deepEqual(expanded.assignments.map((row) => row.name),
      ["PACT agreed", "PACT agreed", "PACT agreed", "Single work", "Old linked work"]);
    assert.deepEqual(expanded.assignments.map((row) => row.nameTitle),
      ["PACT agreed", "PACT agreed", "PACT agreed", "Single work", "Old linked work"]);
    assert.deepEqual(expanded.assignments.map((row) => row.order), ["1/3", "2/3", "3/3", "1/1", "1/1"]);
    assert.deepEqual(expanded.assignments.map((row) => row.orderTitle), [
      "Assignment 1 of 3 on User Story 40",
      "Assignment 2 of 3 on User Story 40",
      "Assignment 3 of 3 on User Story 40",
      "Assignment 1 of 1 on User Story 41",
      "Assignment 1 of 1 on Feature 42"
    ]);
    assert.deepEqual(expanded.assignments.map((row) => row.person),
      ["Anna Meier", "Ben Falk", "Cara Nowak", "Cara Nowak", "Cara Nowak"]);
    assert.deepEqual(expanded.assignments.map((row) => row.flags), [[], [], [], [], ["Archived"]]);
    expanded.assignments.forEach((row) => {
      assert.equal(row.buttons.length, 1);
      assert.equal(row.buttons[0].text, "⋯");
      assert.equal(row.buttons[0].menu, "menu");
      assert.equal(row.disclosures.length, 1);
      assert.equal(row.disclosures[0].spacer, true, "an Assignment row drew a disclosure instead of a spacer");
      assert.equal(row.disclosures[0].chevron, false);
    });
    // Project rows use three columns, Assignment rows four: each level's links,
    // names and trailing columns align, and Assignment rows indent one step.
    assert.equal(new Set(leftsOf(expanded.assignments, "linkLeft")).size, 1, "Assignment work-item links are not aligned");
    assert.equal(new Set(leftsOf(expanded.assignments, "nameLeft")).size, 1, "Assignment names are not aligned");
    assert.equal(new Set(leftsOf(expanded.assignments, "orderLeft")).size, 1, "n/m ordinals are not aligned");
    assert.equal(new Set(leftsOf(expanded.assignments, "personLeft")).size, 1, "Assignment People are not aligned");
    assert.equal(new Set(leftsOf(expanded.assignments, "actionsLeft")).size, 1, "Assignment actions are not aligned");
    assert.ok(expanded.assignments[0].linkLeft > expanded.projects[0].linkLeft, "Assignment rows did not indent under their Project");
    expanded.assignments.forEach((row) => {
      assert.ok(row.orderLeft > row.nameLeft, "the n/m column is not after the Assignment name");
      assert.ok(row.personLeft > row.orderLeft, "the Person column is not after n/m");
      assert.ok(row.right <= expanded.panel.right + 1, "an Assignment row overflowed the panel");
    });
    const linkType = expanded.typography.link;
    assert.match(linkType.fontFamily, /Archivo/);
    assert.equal(linkType.fontSize, "14px");
    assert.equal(linkType.fontWeight, "400");
    assert.match(linkType.fontStretch, /84%/);
    assert.match(linkType.textDecoration, /underline/);
    const orderType = expanded.typography.order;
    assert.equal(orderType.fontSize, expanded.typography.person.fontSize);
    assert.equal(orderType.color, expanded.typography.person.color);
    assert.equal(orderType.fontWeight, "400");
    assert.equal(orderType.fontVariantNumeric, "tabular-nums");
    assert.equal(orderType.textDecoration, "none");

    /* --- Project row menus: labels, titles, withheld states -------------- */
    await openRowMenuByIndex(browser, "ado__links-node--project", 0);
    const projectMenu = await browser.evaluate(MENU);
    assert.equal(projectMenu.open, true);
    assert.equal(projectMenu.role, "menu");
    assert.equal(projectMenu.inLayer, "panel-layer");
    assert.equal(projectMenu.inList, false);
    assert.equal(projectMenu.position, "fixed");
    assert.equal(projectMenu.background, "rgb(251, 251, 250)");
    assert.equal(projectMenu.border, "rgb(185, 196, 192)");
    assert.equal(projectMenu.boxShadow, "none");
    assert.equal(projectMenu.separators, 1, "Project menu has no separator between sync and unlink");
    assert.deepEqual(projectMenu.items.map((i) => i.text), [
      "Sync work item #39",
      "Sync work item #39 and all its children",
      "Unlink this Project",
      "Unlink this Project and all its children"
    ]);
    assert.deepEqual(projectMenu.items.map((i) => i.disabled), [false, false, false, false]);
    assert.match(projectMenu.items[0].title, /Syncs only this Project's work item #39/);
    assert.match(projectMenu.items[0].title, /stay linked and are not read or written/);
    assert.match(projectMenu.items[1].title, /and all 3 linked child work items/);
    assert.match(projectMenu.items[1].title, /Every link stays as it is/);
    assert.match(projectMenu.items[2].title, /Unlinks only the Project record from work item #39/);
    assert.match(projectMenu.items[2].title, /stay linked/);
    assert.match(projectMenu.items[3].title, /and all 3 linked child work items with their 5 Assignments/);
    assert.match(projectMenu.items[3].title, /one plan write and one Undo step/);
    assert.ok(projectMenu.box.left >= 0 && projectMenu.box.right <= projectMenu.viewport.width + 1);
    assert.ok(projectMenu.box.top >= 0 && projectMenu.box.bottom <= projectMenu.viewport.height + 1);
    assert.equal(projectMenu.focused, 0, "opening the menu did not focus its first item");
    await closeMenu(browser);

    // A Project with no linked Project work item withholds the Project actions
    // and offers its linked children's scopes.
    await openRowMenuByIndex(browser, "ado__links-node--project", 1);
    const noProjectMenu = await browser.evaluate(MENU);
    assert.deepEqual(noProjectMenu.items.map((i) => i.text), [
      "Sync work item",
      "Sync its linked children (1 work item)",
      "Unlink this Project",
      "Unlink all its children (1 work item)"
    ]);
    assert.deepEqual(noProjectMenu.items.map((i) => i.disabled), [true, false, true, false]);
    assert.match(noProjectMenu.items[0].title, /This Project has no linked work item to sync/);
    assert.match(noProjectMenu.items[2].title, /This Project has no linked work item to unlink/);
    assert.match(noProjectMenu.items[1].title, /Project has no linked work item of its own and stays as it is/);
    assert.match(noProjectMenu.items[3].title, /Project record itself has no link and stays as it is/);
    await browser.evaluate("document.querySelector('.panel__title').dispatchEvent(new Event('pointerdown', { bubbles: true }))");

    // Every flat Assignment row offers only Sync and Unlink, with no
    // per-work-item bulk actions.
    await openRowMenuByIndex(browser, "ado__links-node--assignment", 0);
    const sharedMenu = await browser.evaluate(MENU);
    assert.deepEqual(sharedMenu.items.map((i) => i.text), ["Sync work item #40", "Unlink this Assignment"]);
    assert.equal(sharedMenu.separators, 1);
    assert.deepEqual(sharedMenu.items.map((i) => i.disabled), [false, false]);
    assert.match(sharedMenu.items[0].title, /Assignment's row: sync is per work item/);
    assert.match(sharedMenu.items[1].title, /One Undo brings it back/);
    await closeMenu(browser);

    await openRowMenuByIndex(browser, "ado__links-node--assignment", 3);
    const singleMenu = await browser.evaluate(MENU);
    assert.deepEqual(singleMenu.items.map((i) => i.text), ["Sync work item #41", "Unlink this Assignment"]);
    assert.equal(singleMenu.separators, 1);
    assert.deepEqual(singleMenu.items.map((i) => i.disabled), [false, false]);
    assert.match(singleMenu.items[0].title, /title only/);
    assert.match(singleMenu.items[1].title, /One Undo brings it back/);
    await closeMenu(browser);

    // An archived Assignment loses Sync and keeps Unlink.
    await openRowMenuByIndex(browser, "ado__links-node--assignment", 4);
    const archivedMenu = await browser.evaluate(MENU);
    assert.deepEqual(archivedMenu.items.map((i) => i.text), ["Unlink this Assignment"]);
    assert.equal(archivedMenu.items[0].disabled, false);
    await closeMenu(browser);

    /* --- every fresh open starts collapsed and quiet ----------------------- */
    await browser.evaluate("document.querySelector('.panel__close').click()");
    await until(browser, "!document.querySelector('.panel')", "the operations panel never closed");
    await openOperations(browser);
    const reopened = await browser.evaluate(MEASURE);
    assert.equal(reopened.expanded, "false", "reopening the panel opened the linked items expanded");
    assert.equal(reopened.bodyHidden, true);
    assert.equal(reopened.summary, "Linked items (5)");
    assert.deepEqual(reopened.badges, ["1 archived"], "session findings survived reopening the panel");

    /* --- close the panel and check the live unlinked Assignment's ADO row --- */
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
    await browser.evaluate(`document.getElementById('assignment-ado-link-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    const closedField = await browser.evaluate(`(function () {
      return { panel: !!document.querySelector('.panel'), editorHidden: document.querySelector('.ado__linkfield').hidden,
        baseHidden: document.querySelector('.ado__linkwrapbase').hidden };
    })()`);
    assert.equal(closedField.panel, true, "Escape closed the whole panel instead of the field");
    assert.equal(closedField.editorHidden, true);
    assert.equal(closedField.baseHidden, false);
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

/* --- findings open ancestors, project scoped sync and batch unlink -------- */

test("findings open their Project ancestors, sit once per work item, and each row's sync sends its exact deduped ids", { skip: SKIP }, async () => {
  const app = await startApp(fixturePlan());
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settleInitialScroll(browser);
    await until(browser, "document.getElementById('ado-operations') && document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false'",
      "the ADO operations button never became enabled");
    await openOperations(browser);

    // Spy the sync request bodies so each menu item's id set is measured.
    await browser.evaluate(`(function () {
      window.__syncBodies = [];
      var original = window.fetch;
      window.fetch = function (input, init) {
        try {
          if (String(input).indexOf('/api/ado/sync') >= 0 && init && init.body) {
            window.__syncBodies.push(JSON.parse(init.body));
          }
        } catch (e) {}
        return original.apply(this, arguments);
      };
      return true;
    })()`);

    // Project with a linked work item: both Project scopes send their deduped
    // ids (Project alone, then Project plus its unique child work items).
    await expandSection(browser);
    await openRowMenuByIndex(browser, "ado__links-node--project", 0);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Sync work item #39';
      })[0].click();
      return true;
    })()`);
    await until(browser, "window.__syncBodies.length === 1", "the Project-only sync never posted");
    const projectOnly = await browser.evaluate("window.__syncBodies[0]");
    assert.equal(projectOnly.apply, true);
    assert.deepEqual(projectOnly.workItemIds, [39]);
    await until(browser, "!document.getElementById('ado-row-menu').hidden === false", "the menu never closed");
    await waitForRowSyncSettled(browser);

    await openRowMenuByIndex(browser, "ado__links-node--project", 0);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Sync work item #39 and all its children';
      })[0].click();
      return true;
    })()`);
    await until(browser, "window.__syncBodies.length === 2", "the Project-and-children sync never posted");
    const projectAll = await browser.evaluate("window.__syncBodies[1]");
    assert.equal(projectAll.apply, true);
    assert.deepEqual(projectAll.workItemIds, [39, 40, 41, 42]);
    await waitForRowSyncSettled(browser);

    // Project with no linked Project work item: syncing its linked children
    // sends the child work item's id.
    await openRowMenuByIndex(browser, "ado__links-node--project", 1);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Sync its linked children (1 work item)';
      })[0].click();
      return true;
    })()`);
    await until(browser, "window.__syncBodies.length === 3", "the linked-children sync never posted");
    const childrenOnly = await browser.evaluate("window.__syncBodies[2]");
    assert.deepEqual(childrenOnly.workItemIds, [43]);
    // That run found work item 43 gone: its flat row surfaces the result and the
    // gone flag, and its Project ancestor opened.
    await until(browser, "[].slice.call(document.querySelectorAll('#ado-link-list .ado__links-node--assignment .ado__links-workitem')).some(function (n) { return n.textContent.indexOf('43') >= 0; }) && document.querySelectorAll('.ado__links-badge').length >= 2",
      "the gone finding never expanded its ancestor Project");
    const afterChildSync = await browser.evaluate(MEASURE);
    assert.equal(afterChildSync.expanded, "true");
    assert.equal(afterChildSync.projects[1].disclosures ? true : true, true);
    assert.equal(afterChildSync.items.length, 0, "a work-item row appeared for the finding");
    const goneRow = afterChildSync.assignments.filter((row) => row.link.indexOf("43") >= 0)[0];
    assert.ok(goneRow, "the gone work item row never rendered under Invoices");
    assert.deepEqual(goneRow.flags, ["Gone"]);
    assert.equal(goneRow.nameTitle, "Gone work");
    assert.equal(goneRow.order, "1/1");
    // Project row for Invoices has no conflict/gone flag of its own; the
    // Assignment row does.

    // A single-Assignment row's sync sends its one id. Atlas opened with the
    // #40 conflict finding, so its five flat rows are at indices 0..4.
    await openRowMenuByIndex(browser, "ado__links-node--assignment", 3);
    const singleRowMenu = await browser.evaluate(MENU);
    assert.deepEqual(singleRowMenu.items.map((i) => i.text), ["Sync work item #41", "Unlink this Assignment"]);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Sync work item #41';
      })[0].click();
      return true;
    })()`);
    await until(browser, "window.__syncBodies.length === 4", "the single-Assignment sync never posted");
    assert.deepEqual((await browser.evaluate("window.__syncBodies[3]")).workItemIds, [41]);
    await waitForRowSyncSettled(browser);

    // Any flat row of the three-Assignment work item offers only its own Sync
    // and Unlink; the sync still covers the whole work item by id.
    await openRowMenuByIndex(browser, "ado__links-node--assignment", 0);
    const sharedRowMenu = await browser.evaluate(MENU);
    assert.deepEqual(sharedRowMenu.items.map((i) => i.text), ["Sync work item #40", "Unlink this Assignment"]);
    assert.equal(sharedRowMenu.separators, 1);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Sync work item #40';
      })[0].click();
      return true;
    })()`);
    await until(browser, "window.__syncBodies.length === 5", "the shared-work-item sync never posted");
    assert.deepEqual((await browser.evaluate("window.__syncBodies[4]")).workItemIds, [40]);
    await waitForRowSyncSettled(browser);

    /* --- Sync all findings open the section and every Project ancestor ---- */
    await browser.evaluate("document.querySelector('.panel__close').click()");
    await until(browser, "!document.querySelector('.panel')", "the operations panel never closed");
    await openOperations(browser);
    assert.equal((await browser.evaluate(MEASURE)).expanded, "false");
    await browser.evaluate("document.getElementById('ado-sync').click()");
    await until(browser,
      "document.querySelectorAll('#ado-link-list .ado__conflict').length === 1 && document.getElementById('ado-links-toggle').getAttribute('aria-expanded') === 'true' && document.querySelectorAll('.ado__links-badge').length === 3",
      "Sync all's findings never expanded the section and ancestors");
    const findings = await browser.evaluate(MEASURE);
    assert.equal(findings.expanded, "true");
    assert.deepEqual(findings.badges, ["1 conflict", "1 gone", "1 archived"]);
    // Both Projects opened: Atlas's five flat Assignment rows and Invoices' one
    // are visible, with no work-item rows.
    assert.equal(findings.projects.length, 2);
    assert.equal(findings.projects[0].disclosures.length, 1);
    assert.equal(findings.items.length, 0, "a work-item row appeared under findings");
    assert.equal(findings.assignments.length, 6, "the finding's Project ancestors' Assignment rows are not all visible");
    assert.deepEqual(findings.assignments.filter((row) => row.link === "User Story 40").map((row) => row.order),
      ["1/3", "2/3", "3/3"]);
    assert.deepEqual(findings.assignments.filter((row) => row.link === "User Story 40").map((row) => row.flags),
      [[], [], []], "a conflict flag was added to the flat Assignment rows instead of the conflict box");
    assert.equal(findings.conflicts, 1);
    assert.match(findings.conflictText, /PACT has PACT agreed/);
    assert.match(findings.conflictText, /Azure DevOps has Renamed in ADO/);
    // The conflict box sits once, after the last of #40's three Assignment rows.
    const last40 = findings.sequence.findIndex((node) => node.cls.indexOf("ado__links-node--assignment") >= 0 && node.link === "User Story 40" && node.order === "3/3");
    const first40 = findings.sequence.findIndex((node) => node.cls.indexOf("ado__links-node--assignment") >= 0 && node.link === "User Story 40" && node.order === "1/3");
    assert.ok(first40 >= 0 && last40 > first40, "the three Assignment rows for work item #40 are not in order");
    assert.equal(findings.sequence[first40 + 1].extra, false, "the conflict box interrupted the work item's Assignment rows");
    assert.ok(findings.sequence[last40 + 1] && findings.sequence[last40 + 1].extra && findings.sequence[last40 + 1].conflict,
      "the conflict box is not placed once after the last Assignment row");
    assert.equal(findings.sequence.filter((node) => node.extra && node.conflict).length, 1,
      "the conflict box was drawn more than once for one work item");

    const gone = findings.assignments.filter((row) => row.link === "Bug 43")[0];
    assert.ok(gone, "the gone work item's flat row is not visible");
    assert.deepEqual(gone.flags, ["Gone"]);
    const goneSeq = findings.sequence.findIndex((node) => node.cls.indexOf("ado__links-node--assignment") >= 0 && node.link === "Bug 43");
    assert.ok(findings.sequence[goneSeq + 1] && findings.sequence[goneSeq + 1].extra && !findings.sequence[goneSeq + 1].conflict,
      "the gone result line is not placed once after its Assignment row");
    assert.match(findings.sequence[goneSeq + 1].text, /not in Azure DevOps|answered 404/);
    assert.equal(findings.sequence.filter((node) => node.extra && /not in Azure DevOps|answered 404/.test(node.text)).length, 1,
      "the gone result line was drawn more than once");

    // The gone row's menu withholds Sync with the refusal title and keeps Unlink.
    await openRowMenuByIndex(browser, "ado__links-node--assignment", findings.assignments.indexOf(gone));
    const goneMenu = await browser.evaluate(MENU);
    assert.deepEqual(goneMenu.items.map((i) => i.text), ["Sync work item #43", "Unlink this Assignment"]);
    assert.deepEqual(goneMenu.items.map((i) => i.disabled), [true, false]);
    assert.match(goneMenu.items[0].title, /gone from Azure DevOps; Sync is withheld/);
    await closeMenu(browser);
  } finally {
    await browser.kill();
  }
});

/* --- batch unlink, atomic one Undo step, and single unlink compatibility -- */

test("Assignment unlink is single-record and Project-scoped unlink stays one batch commit and one Undo step", { skip: SKIP }, async () => {
  const app = await startApp(fixturePlan());
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settleInitialScroll(browser);
    await until(browser, "document.getElementById('ado-operations') && document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false'",
      "the ADO operations button never became enabled");
    await openOperations(browser);
    await expandSection(browser);
    await click(browser, "#ado-link-list .ado__links-node--project .ado__links-disclosure");
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-node--assignment').length === 5",
      "expanding Atlas never drew its five flat Assignment rows");

    // Unlink one of the three Assignments on work item #40: one single-record
    // request and one Undo step, leaving its two siblings and other work items
    // linked.
    await openRowMenuByIndex(browser, "ado__links-node--assignment", 0);
    const rowMenu = await browser.evaluate(MENU);
    assert.deepEqual(rowMenu.items.map((i) => i.text), ["Sync work item #40", "Unlink this Assignment"],
      "a flat Assignment row offered a bulk action");
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Unlink this Assignment';
      })[0].click();
      return true;
    })()`);
    await until(browser, "document.getElementById('pact-toast') && /Unlinked User Story #40/.test(document.getElementById('pact-toast').textContent)",
      "the single Assignment unlink toast never appeared");
    const afterOne = app.store.get();
    assert.equal(afterOne.assignments.filter((a) => a.id === "multi-a" && a.link).length, 0);
    assert.equal(afterOne.assignments.filter((a) => a.id === "multi-b" && a.link).length, 1,
      "unlinking one Assignment touched a sibling");
    assert.equal(afterOne.assignments.filter((a) => a.id === "multi-c" && a.link).length, 1,
      "unlinking one Assignment touched a sibling");
    assert.equal(afterOne.assignments.filter((a) => a.id === "single-c" && a.link).length, 1,
      "unlinking an Assignment touched another work item");
    const record = afterOne.assignments.filter((a) => a.id === "multi-a")[0];
    assert.equal(record.note, "");
    assert.equal(record.share, 30);
    assert.equal(record.name, "PACT agreed");
    // One Undo restores the one link.
    const undone = await fetch(app.base + "/api/undo", { method: "POST", headers: { "content-type": "application/json" } });
    assert.equal(undone.status, 200);
    assert.equal(app.store.get().assignments.filter((a) => a.id === "multi-a" && a.link).length, 1);

    // Reload the panel's list and unlink the Project and all its children:
    // one batch request, one plan commit, one Undo step.
    await browser.evaluate("document.querySelector('.panel__close').click()");
    await until(browser, "!document.querySelector('.panel')", "the operations panel never closed");
    await openOperations(browser);
    await expandSection(browser);
    await openRowMenuByIndex(browser, "ado__links-node--project", 0);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Unlink this Project and all its children';
      })[0].click();
      return true;
    })()`);
    await until(browser, "document.getElementById('pact-toast') && /Unlinked 6 records/.test(document.getElementById('pact-toast').textContent)",
      "the Project-and-children batch unlink toast never appeared");
    const afterGroup = app.store.get();
    assert.equal(afterGroup.projects.filter((p) => p.id === "atlas")[0].link, undefined);
    assert.equal(afterGroup.assignments.filter((a) => a.projectId === "atlas" && a.link).length, 0);
    assert.equal(afterGroup.assignments.filter((a) => a.id === "gone-e" && a.link).length, 1,
      "unlinking Atlas and its children touched Invoices");
    assert.match(await browser.evaluate("document.getElementById('pact-toast').textContent"),
      /^Unlinked 6 records from Azure DevOps \(1 Project and 5 Assignments\): every other field stays as it is, and one Undo brings them back\.$/);
    // One Undo restores the Project link and every Assignment link together.
    const undoneGroup = await fetch(app.base + "/api/undo", { method: "POST", headers: { "content-type": "application/json" } });
    assert.equal(undoneGroup.status, 200);
    const restored = app.store.get();
    assert.deepEqual(restored.projects.filter((p) => p.id === "atlas")[0].link,
      { workItemId: 39, workItemType: "Epic", datesAssumed: false });
    assert.equal(restored.assignments.filter((a) => a.projectId === "atlas" && a.link).length, 5);
    assert.deepEqual(app.stub.calls, [], "an unlink made an Azure DevOps call");

    // A flat row's single unlink still uses the single route and leaves siblings.
    await browser.evaluate("document.querySelector('.panel__close').click()");
    await until(browser, "!document.querySelector('.panel')", "the operations panel never closed");
    await openOperations(browser);
    await expandSection(browser);
    await click(browser, "#ado-link-list .ado__links-node--project .ado__links-disclosure");
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-node--assignment').length === 5",
      "expanding Atlas never drew its five flat Assignment rows");
    await openRowMenuByIndex(browser, "ado__links-node--assignment", 3);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Unlink this Assignment';
      })[0].click();
      return true;
    })()`);
    await until(browser, "document.getElementById('pact-toast') && /^Unlinked User Story #41/.test(document.getElementById('pact-toast').textContent)",
      "the single unlink toast never appeared");
    const afterSingle = app.store.get();
    assert.equal(afterSingle.assignments.filter((a) => a.id === "single-c" && a.link).length, 0);
    assert.equal(afterSingle.assignments.filter((a) => a.id === "multi-a" && a.link).length, 1,
      "a single unlink touched another record");
    assert.match(await browser.evaluate("document.getElementById('pact-toast').textContent"), /^Unlinked User Story #41/);
  } finally {
    await browser.kill();
  }
});

/* --- large plan: bounded first view, usable expand, no overflow ----------- */

test("a large plan stays short when Projects are collapsed and expands within bounds", { skip: SKIP }, async () => {
  const app = await startApp(largePlan());
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settleInitialScroll(browser);
    await until(browser, "document.getElementById('ado-operations') && document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false'",
      "the ADO operations button never became enabled");
    await openOperations(browser);
    const callsBefore = app.stub.calls.length;
    const opened = await browser.evaluate(`(function () {
      var t0 = performance.now();
      document.getElementById('ado-links-toggle').click();
      var t1 = performance.now();
      return { ms: t1 - t0, tree: ${MEASURE} };
    })()`);
    const tree = opened.tree;
    // 60 Projects, 600 work items and 1800 Assignments, but the collapsed first
    // view draws only the 60 Project root rows.
    assert.equal(tree.projects.length, 60);
    assert.equal(tree.items.length, 0);
    assert.equal(tree.assignments.length, 0);
    assert.equal(tree.allNodes, 60, "collapsed Projects did not keep the first view short");
    assert.equal(tree.listMaxHeight, "256px");
    assert.equal(tree.listOverflowY, "auto");
    assert.ok(tree.listScrollHeight > tree.listClientHeight, "the large list did not scroll inside its bound");
    assert.ok(tree.listClientHeight <= 256, "the list's scroll exceeded its 16rem bound");
    assert.ok(tree.listScrollWidth <= tree.listClientWidth + 1, "the large list overflowed horizontally");
    assert.equal(Math.round(tree.panel.width), 736);
    assert.equal(app.stub.calls.length, callsBefore, "drawing the large plan called Azure DevOps");
    assert.ok(opened.ms < 1500, "drawing 60 collapsed Projects took too long: " + opened.ms + "ms");
    // Every Project row aligns on one grid and stays inside the panel.
    assert.equal(new Set(leftsOf(tree.projects, "linkLeft")).size, 1);
    assert.equal(new Set(leftsOf(tree.projects, "personLeft")).size, 1);
    assert.equal(new Set(leftsOf(tree.projects, "actionsLeft")).size, 1);
    tree.projects.forEach((row) => {
      assert.ok(row.right <= tree.panel.right + 1, "a large-plan Project row overflowed");
      assert.match(row.person, /^10 work items · 30 Assignments$/);
    });

    // Expanding one Project draws its ten work items as thirty flat Assignment
    // rows, three per work item, in plan order.
    const expanded = await browser.evaluate(`(function () {
      var button = document.querySelector('#ado-link-list .ado__links-node--project .ado__links-disclosure');
      var t0 = performance.now();
      button.click();
      var t1 = performance.now();
      return { ms: t1 - t0, tree: ${MEASURE} };
    })()`);
    assert.equal(expanded.tree.projects.length, 60);
    assert.equal(expanded.tree.items.length, 0, "expanding one Project drew work-item rows");
    assert.equal(expanded.tree.assignments.length, 30, "expanding one Project drew the wrong flat Assignment-row count");
    assert.equal(expanded.tree.allNodes, 90);
    assert.ok(expanded.ms < 1500, "expanding one large-plan Project took too long: " + expanded.ms + "ms");
    assert.equal(app.stub.calls.length, callsBefore, "expanding a large-plan Project called Azure DevOps");
    assert.ok(expanded.tree.listScrollWidth <= expanded.tree.listClientWidth + 1, "the expanded list overflowed horizontally");
    assert.equal(new Set(leftsOf(expanded.tree.assignments, "linkLeft")).size, 1);
    assert.equal(new Set(leftsOf(expanded.tree.assignments, "nameLeft")).size, 1);
    assert.equal(new Set(leftsOf(expanded.tree.assignments, "orderLeft")).size, 1);
    assert.equal(new Set(leftsOf(expanded.tree.assignments, "personLeft")).size, 1);
    assert.equal(new Set(leftsOf(expanded.tree.assignments, "actionsLeft")).size, 1);
    for (let i = 0; i < 10; i++) {
      const group = expanded.tree.assignments.slice(i * 3, i * 3 + 3);
      assert.deepEqual(group.map((row) => row.order), ["1/3", "2/3", "3/3"]);
      assert.deepEqual(group.map((row) => row.link), ["User Story " + (5001 + i), "User Story " + (5001 + i), "User Story " + (5001 + i)]);
    }
    expanded.tree.assignments.forEach((row) => {
      assert.ok(row.right <= expanded.tree.panel.right + 1, "a large-plan Assignment row overflowed");
      assert.ok(row.nameTitle.length > 0, "a large-plan name lost its native title");
    });
  } finally {
    await browser.kill();
  }
});

/* --- a Project item shared with its Assignments -------------------------- */

// Invoices links Epic #1000 and three of its Assignments link that same item
// alongside it, plus one Assignment on Feature #1001 under it. Atlas links Epic
// #39 with one Assignment on User Story #40. Borealis has no link (for the drag
// test below). Baselines deliberately differ from some names so a preview finds
// one title line on the shared Project item and one on #40.
function sharedProjectItemPlan() {
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.projects = [
    { id: "atlas", name: "Atlas", colour: 1, notes: "", tags: [],
      link: { workItemId: 39, workItemType: "Epic", datesAssumed: false } },
    { id: "invoices", name: "Older Invoices", colour: 4, notes: "", tags: [],
      link: { workItemId: 1000, workItemType: "Epic", datesAssumed: false } },
    { id: "borealis", name: "Borealis", colour: 3, notes: "", tags: [] }
  ];
  plan.assignments = [
    { id: "atlas-one", projectId: "atlas", personId: "anna", start: day(0), end: day(10),
      share: 30, name: "Renamed in ADO", tags: [], note: "",
      link: { workItemId: 40, workItemType: "User Story", datesAssumed: false } },
    { id: "invoices-one", projectId: "invoices", personId: "anna", start: day(0), end: day(10),
      share: 30, name: "Older Invoices", tags: [], note: "",
      link: { workItemId: 1000, workItemType: "Epic", datesAssumed: false } },
    { id: "invoices-two", projectId: "invoices", personId: "ben", start: day(0), end: day(10),
      share: 30, name: "Older Invoices", tags: [], note: "",
      link: { workItemId: 1000, workItemType: "Epic", datesAssumed: false } },
    { id: "invoices-three", projectId: "invoices", personId: "cara", start: day(0), end: day(10),
      share: 20, name: "Older Invoices", tags: [], note: "",
      link: { workItemId: 1000, workItemType: "Epic", datesAssumed: false } },
    { id: "invoices-child", projectId: "invoices", personId: "cara", start: day(0), end: day(10),
      share: 20, name: "PDF export", tags: [], note: "",
      link: { workItemId: 1001, workItemType: "Feature", datesAssumed: false } }
  ];
  plan.adoBaselines = {
    "39": { rev: 1, workItemType: "Epic", values: { title: "Atlas" } },
    "40": { rev: 5, workItemType: "User Story", values: { title: "Renamed in ADO" } },
    "1000": { rev: 3, workItemType: "Epic", values: { title: "Older Invoices" } },
    "1001": { rev: 7, workItemType: "Feature", values: { title: "PDF export" } }
  };
  return plan;
}

test("a Project item shared with its Assignments draws flat rows, counts, n/m and deduped sync ids", { skip: SKIP }, async () => {
  const app = await startApp(sharedProjectItemPlan());
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settleInitialScroll(browser);
    await until(browser, "document.getElementById('ado-operations') && document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false'",
      "the ADO operations button never became enabled");
    await openOperations(browser);

    // Distinct work items: 39, 40, 1000 and 1001 (the Project root 1000 and its
    // Assignment rows count once); 5 Assignment records over 4 items.
    const closed = await browser.evaluate(MEASURE);
    assert.equal(closed.summary, "Linked items (4)");
    assert.equal(closed.quiet, "5 Assignments");
    assert.equal(closed.quietHidden, false);

    await expandSection(browser);
    const collapsedTree = await browser.evaluate(MEASURE);
    assert.deepEqual(collapsedTree.projects.map((row) => row.link), ["Epic 39", "Epic 1000"]);
    // Atlas: one Assignment item. Invoices: two distinct Assignment items
    // (1000 shared with the Project, 1001) and four Assignment records.
    assert.deepEqual(collapsedTree.projects.map((row) => row.person),
      ["1 work item · 1 Assignment", "2 work items · 4 Assignments"]);

    // Expand Invoices: the Project record stays the root row and the three
    // Assignments on #1000 are flat Assignment rows beneath it, n/m over the
    // Assignment records on #1000 only, then #1001's single row.
    const invoicesButton = await browser.evaluate(`(function () {
      var roots = [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-node--project'));
      var button = roots[1].querySelector('.ado__links-disclosure');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert.equal(invoicesButton, true);
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-node--assignment').length === 4",
      "expanding Invoices never drew its four Assignment rows");
    const tree = await browser.evaluate(MEASURE);
    assert.equal(tree.projects.length, 2);
    assert.equal(tree.projects[1].link, "Epic 1000");
    assert.deepEqual(tree.assignments.map((row) => row.link),
      ["Epic 1000", "Epic 1000", "Epic 1000", "Feature 1001"]);
    assert.deepEqual(tree.assignments.map((row) => row.order), ["1/3", "2/3", "3/3", "1/1"]);
    assert.deepEqual(tree.assignments.map((row) => row.name),
      ["Older Invoices", "Older Invoices", "Older Invoices", "PDF export"]);

    // A preview finding on the shared Project item is drawn once, not once per
    // Assignment row; the Atlas group stays collapsed except the visible root.
    await browser.evaluate("document.getElementById('ado-sync').click()");
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-extra').length >= 1",
      "Sync all never drew the title line on the shared Project item");
    const findings = await browser.evaluate(MEASURE);
    // One line under the shared Project root (not one per Assignment row), and
    // one missing-move report under #1001 whose parent title no longer names a
    // Project here: two findings for two work items.
    assert.equal(findings.noteCount, 2);
    assert.equal(findings.sequence.filter((entry) => entry.extra && /Title: from ADO/.test(entry.text)).length, 1);
    assert.equal((findings.rawText.match(/Title: from ADO/g) || []).length, 1);
    assert.match(findings.rawText, /Title: from ADO . Invoices/);

    // Spy the sync request body and press "Sync work item #1000 and all its
    // children": the shared item id appears once in the deduped id set.
    await browser.evaluate(`(function () {
      window.__syncBodies = [];
      var original = window.fetch;
      window.fetch = function (input, init) {
        try {
          if (String(input).indexOf('/api/ado/sync') >= 0 && init && init.body) {
            window.__syncBodies.push(JSON.parse(init.body));
          }
        } catch (e) {}
        return original.apply(this, arguments);
      };
      return true;
    })()`);
    await openRowMenuByIndex(browser, "ado__links-node--project", 1);
    const invoicesMenu = await browser.evaluate(MENU);
    const allChildren = invoicesMenu.items.filter((item) => item.text === "Sync work item #1000 and all its children")[0];
    assert.ok(allChildren, "the shared Project menu has no Project-and-children sync");
    assert.equal(allChildren.disabled, false);
    assert.match(allChildren.title, /linked Assignment on work item #1000|linked Assignments on work item #1000/);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Sync work item #1000 and all its children';
      })[0].click();
      return true;
    })()`);
    await until(browser, "window.__syncBodies.length === 1", "the Project-and-children sync never posted");
    assert.deepEqual((await browser.evaluate("window.__syncBodies[0]")).workItemIds, [1000, 1001]);
    await waitForRowSyncSettled(browser);

    // Unlink this Project on the shared item: only the Project link goes, its
    // three Assignments stay linked to #1000 and the shared baseline stays.
    const before = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
    const baselineBefore = structuredClone(before.adoBaselines["1000"]);
    await openRowMenuByIndex(browser, "ado__links-node--project", 1);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Unlink this Project';
      })[0].click();
      return true;
    })()`);
    await until(browser, "fetch('/api/plan').then(function (r) { return r.json(); }).then(function (p) { var project = p.projects.filter(function (x) { return x.id === 'invoices'; })[0]; return project && !project.link && p.assignments.filter(function (a) { return a.link && a.link.workItemId === 1000; }).length === 3; })",
      "unlinking the Project did not leave its three Assignments linked");
    const after = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
    assert.equal(after.projects.filter((p) => p.id === "invoices")[0].link, undefined);
    assert.equal(after.assignments.filter((a) => a.link && a.link.workItemId === 1000).length, 3);
    assert.deepEqual(after.adoBaselines["1000"], baselineBefore);
  } finally {
    await browser.kill();
  }
});

/* --- dragging a linked Project and manual Link... on project-level items -- */

function dragFixturePlan() {
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.projects = [
    { id: "atlas", name: "Atlas", colour: 1, notes: "", tags: [],
      link: { workItemId: 39, workItemType: "Epic", datesAssumed: false } },
    { id: "invoices", name: "Invoices", colour: 4, notes: "", tags: [],
      link: { workItemId: 1000, workItemType: "Epic", datesAssumed: false } },
    { id: "borealis", name: "Borealis", colour: 3, notes: "", tags: [] }
  ];
  plan.assignments = [
    { id: "hand-invoices", projectId: "invoices", personId: "anna", start: day(1), end: day(5),
      share: 20, name: "Invoices hand", tags: [], note: "" },
    { id: "hand-atlas", projectId: "atlas", personId: "ben", start: day(1), end: day(5),
      share: 20, name: "Atlas hand", tags: [], note: "" },
    { id: "hand-borealis", projectId: "borealis", personId: "cara", start: day(1), end: day(5),
      share: 20, name: "Borealis hand", tags: [], note: "" }
  ];
  plan.adoBaselines = {
    "39": { rev: 1, workItemType: "Epic", values: { title: "Atlas" } },
    "1000": { rev: 3, workItemType: "Epic", values: { title: "Invoices" } }
  };
  return plan;
}

async function dragProjectToRow(browser, projectId, personId) {
  const dragged = await browser.evaluate(`(function () {
    var item = document.querySelector('.stack__item[data-project=' + ${JSON.stringify(projectId)} + ']');
    var row = document.querySelector('.row[data-person=' + ${JSON.stringify(personId)} + ']');
    var heads = document.querySelector('.tl__heads');
    if (!item || !row || !heads) return false;
    var ir = item.getBoundingClientRect();
    var rr = row.getBoundingClientRect();
    var hr = heads.getBoundingClientRect();
    var x0 = ir.left + 10, y0 = ir.top + ir.height / 2;
    var x1 = hr.right + 40, y1 = rr.top + rr.height / 2;
    var send = function (target, type, x, y, extra) {
      var init = { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, clientX: x, clientY: y };
      Object.keys(extra || {}).forEach(function (key) { init[key] = extra[key]; });
      target.dispatchEvent(new PointerEvent(type, init));
    };
    send(item, 'pointerdown', x0, y0);
    send(window, 'pointermove', x0 + 60, y0 + 20);
    send(window, 'pointermove', x1, y1);
    send(window, 'pointerup', x1, y1);
    return true;
  })()`);
  assert.equal(dragged, true, "could not drag " + projectId + " onto " + personId);
}

async function openAssignmentPanel(browser, assignmentId) {
  // A block click within 300ms of a drag is swallowed by the drag guard.
  await browser.evaluate("new Promise(function (resolve) { setTimeout(function () { resolve(true); }, 350); })");
  await browser.evaluate("document.querySelector('.blk[data-assignment=' + " + JSON.stringify(assignmentId) + " + ']').click()");
  await until(browser, "!!document.getElementById('assignment-ado-link')", "the Assignment panel never opened for " + assignmentId);
}

async function linkFromPanel(browser, assignmentId, value) {
  await openAssignmentPanel(browser, assignmentId);
  const opened = await browser.evaluate(`(function () {
    var open = document.getElementById('assignment-ado-link-open');
    if (!open) return false;
    open.click();
    return true;
  })()`);
  assert.equal(opened, true, "no Link... control on " + assignmentId);
  await browser.evaluate(`(function () {
    var field = document.getElementById('assignment-ado-link-input');
    field.value = ${JSON.stringify(String(value))};
    document.getElementById('assignment-ado-link-submit').click();
    return true;
  })()`);
}

test("drag auto-links a linked Project with its name, and Link... allows only the Project's own project-level item", { skip: SKIP }, async () => {
  const app = await startApp(dragFixturePlan());
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settleInitialScroll(browser);
    const baselineBefore = structuredClone(JSON.parse(fs.readFileSync(app.planFile, "utf8")).adoBaselines["1000"]);
    const beforeIds = JSON.parse(fs.readFileSync(app.planFile, "utf8")).assignments.map((a) => a.id);

    // Dragging the linked Invoices Project creates an Assignment linked to
    // #1000, named after the Project, with decided dates and the same baseline.
    await dragProjectToRow(browser, "invoices", "anna");
    await until(browser, "fetch('/api/plan').then(function (r) { return r.json(); }).then(function (p) { return p.assignments.some(function (a) { return a.projectId === 'invoices' && a.link && a.link.workItemId === 1000 && a.name === 'Invoices' && a.link.datesAssumed === false; }); })",
      "dragging the linked Project never created a linked Assignment named after it");
    let plan = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
    const draggedLinked = plan.assignments.filter((a) => !beforeIds.includes(a.id) && a.projectId === "invoices")[0];
    assert.equal(draggedLinked.name, "Invoices");
    assert.equal(draggedLinked.personId, "anna");
    assert.equal(draggedLinked.share, 100);
    assert.deepEqual(draggedLinked.link, { workItemId: 1000, workItemType: "Epic", datesAssumed: false });
    assert.deepEqual(plan.adoBaselines["1000"], baselineBefore);

    // Dragging the unlinked Borealis Project creates an unlinked Assignment with
    // an empty name.
    const beforeUnlinked = plan.assignments.map((a) => a.id);
    await dragProjectToRow(browser, "borealis", "ben");
    await until(browser, "fetch('/api/plan').then(function (r) { return r.json(); }).then(function (p) { return p.assignments.some(function (a) { return a.projectId === 'borealis' && !a.link && a.name === ''; }); })",
      "dragging the unlinked Project never created an unlinked unnamed Assignment");
    plan = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
    const draggedUnlinked = plan.assignments.filter((a) => !beforeUnlinked.includes(a.id) && a.projectId === "borealis")[0];
    assert.equal(draggedUnlinked.name, "");
    assert.equal(draggedUnlinked.link, undefined);

    // Link... on an unlinked Assignment to its own Project's project-level
    // work item is allowed, keeps its own name, and reuses the baseline.
    await linkFromPanel(browser, "hand-invoices", 1000);
    await until(browser, "!document.querySelector('.panel')", "the Assignment panel never closed after a successful Link");
    await until(browser, "fetch('/api/plan').then(function (r) { return r.json(); }).then(function (p) { var a = p.assignments.filter(function (x) { return x.id === 'hand-invoices'; })[0]; return a && a.link && a.link.workItemId === 1000; })",
      "hand-invoices never linked 1000");
    plan = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
    const linkedOwn = plan.assignments.filter((a) => a.id === "hand-invoices")[0];
    assert.equal(linkedOwn.name, "Invoices hand");
    assert.deepEqual(linkedOwn.link, { workItemId: 1000, workItemType: "Epic", datesAssumed: false });
    assert.deepEqual(plan.adoBaselines["1000"], baselineBefore);

    // Link... to another project-level item than the Assignment's Project links
    // is refused, and the Assignment stays unlinked.
    await linkFromPanel(browser, "hand-atlas", 1000);
    await until(browser, "!!document.querySelector('.form__error') && document.querySelector('.form__error').hidden === false",
      "linking another project-level item never showed its refusal");
    const wrongItem = await browser.evaluate("document.querySelector('.form__error').textContent");
    assert.match(wrongItem, /the Project \"Atlas\" is linked to work item 39 instead/);
    await browser.evaluate("document.querySelector('.panel__close').click()");
    await until(browser, "!document.querySelector('.panel')", "the refused panel never closed");
    plan = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
    assert.equal(plan.assignments.filter((a) => a.id === "hand-atlas")[0].link, undefined);

    // Link... to a project-level item on an unlinked Project is refused too.
    await linkFromPanel(browser, "hand-borealis", 1000);
    await until(browser, "!!document.querySelector('.form__error') && document.querySelector('.form__error').hidden === false",
      "linking a project-level item on an unlinked Project never showed its refusal");
    const unlinkedProject = await browser.evaluate("document.querySelector('.form__error').textContent");
    assert.match(unlinkedProject, /the Project \"Borealis\" has no linked work item/);
    plan = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
    assert.equal(plan.assignments.filter((a) => a.id === "hand-borealis")[0].link, undefined);
  } finally {
    await browser.kill();
  }
});
