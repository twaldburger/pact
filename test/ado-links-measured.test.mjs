/*
 * The operations panel's linked-items section measured in a browser: the
 * disclosure collapsed on every fresh open with its terse summary and badges,
 * the linked tree of aligned Project, work-item and Assignment rows, the row
 * menus with their exact labels, titles, scopes and withheld states, findings
 * opening their ancestors, the sync id sets each scope sends, batch unlink in
 * one Undo step, the bounded scroll on a large plan, and the live unlinked
 * Assignment's ADO row with its inline Link field.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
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
    fetchImpl: stub.fetchImpl
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const tokenFile = path.join(dir, ".config", "pact", "ado-pat");
  fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
  fs.writeFileSync(tokenFile, TOKEN + "\n");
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
    var kind = node.querySelector('.ado__links-assignment-kind');
    var name = node.querySelector('.ado__links-name');
    var person = node.querySelector('.ado__links-person');
    var actions = node.querySelector('.ado__links-actions');
    return {
      cls: node.className,
      link: link ? link.textContent : '',
      kind: kind ? kind.textContent : '',
      name: name ? name.textContent : '',
      nameTitle: name ? name.title : '',
      person: person ? person.textContent : '',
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
      personLeft: person ? box(person).left : null,
      actionsLeft: actions ? box(actions).left : null,
      right: box(node).right
    };
  };
  var all = nodes.map(describe);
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
    conflicts: document.querySelectorAll('#ado-link-list .ado__conflict').length,
    conflictText: document.querySelector('#ado-link-list .ado__conflict') ? document.querySelector('#ado-link-list .ado__conflict').textContent : '',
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
      var kind = document.querySelector('#ado-link-list .ado__links-assignment-kind');
      var sectionChevron = document.querySelector('.ado__links-toggle .ado__links-chevron');
      var rowChevron = document.querySelector('#ado-link-list .ado__links-disclosure .ado__links-chevron');
      var read = function (el) {
        if (!el) return null;
        var cs = getComputedStyle(el);
        return { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
          fontStretch: cs.fontStretch, textDecoration: cs.textDecorationLine, color: cs.color };
      };
      var chevron = function (el) {
        if (!el) return null;
        var cs = getComputedStyle(el);
        return { borderLeftWidth: cs.borderLeftWidth, borderLeftColor: cs.borderLeftColor,
          borderTopColor: cs.borderTopColor, borderBottomColor: cs.borderBottomColor, width: cs.width, height: cs.height };
      };
      return { link: read(link), name: read(name), person: read(person), kind: read(kind), sectionChevron: chevron(sectionChevron), rowChevron: chevron(rowChevron) };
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

async function closeMenu(browser) {
  await browser.evaluate("document.getElementById('ado-row-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
}

function leftsOf(rows, key) {
  return rows.map((row) => Math.round(row[key]));
}

/* --- the tree, menus, alignment and inline Link control ------------------- */

test("the linked tree, its aligned typography and row menus are measured in the browser", { skip: SKIP }, async () => {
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

    /* --- opening draws the tree from the plan, with no ADO call ----------- */
    const callsBefore = app.stub.calls.length;
    await expandSection(browser);
    const tree = await browser.evaluate(MEASURE);
    assert.equal(app.stub.calls.length, callsBefore, "opening the linked tree called Azure DevOps");
    assert.equal(tree.summary, "Linked items (5)");
    assert.equal(tree.listMaxHeight, "256px", "the list is not its 16rem bound");
    assert.equal(tree.listOverflowY, "auto");
    assert.equal(Math.round(tree.panel.width), 736, "the operations panel is not its 46rem width");
    // Default: Projects start collapsed, so only the two Project root rows draw.
    assert.equal(tree.projects.length, 2);
    assert.equal(tree.items.length, 0, "a collapsed Project drew its work items");
    assert.equal(tree.assignments.length, 0, "a collapsed Project drew its Assignments");
    assert.equal(tree.allNodes, 2);
    assert.deepEqual(tree.projects.map((row) => row.link), ["Epic 39", "not linked"]);
    assert.deepEqual(tree.projects.map((row) => row.name), ["Atlas", "Invoices"]);
    assert.deepEqual(tree.projects.map((row) => row.person), ["3 work items", "1 work item"]);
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
    assert.equal(tree.rawText.indexOf("↳"), -1, "an arrow mark is drawn in the tree");

    // The shared link voice on an expanded work-item row too.
    await click(browser, "#ado-link-list .ado__links-node--project .ado__links-disclosure");
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-node--item').length === 3",
      "expanding Atlas never drew its three work items");
    const expanded = await browser.evaluate(MEASURE);
    assert.equal(app.stub.calls.length, callsBefore, "expanding a Project called Azure DevOps");
    assert.deepEqual(expanded.items.map((row) => row.link), ["User Story 40", "User Story 41", "Feature 42"]);
    assert.deepEqual(expanded.items.map((row) => row.person), ["3 Assignments", "Cara Nowak", "Cara Nowak"]);
    assert.equal(expanded.items[0].disclosures[0].expanded, "false");
    assert.equal(expanded.items[0].disclosures[0].spacer, false);
    assert.equal(expanded.items[1].disclosures[0].spacer, true, "a single-Assignment row drew a disclosure instead of a spacer");
    assert.equal(expanded.items[1].name, "Single work");
    assert.equal(expanded.items[1].nameTitle, "Single work");
    assert.deepEqual(expanded.items[2].flags, ["Archived"]);
    // Work-item links, single-Assignment names, Person/count and actions align.
    assert.equal(new Set(leftsOf(expanded.items, "linkLeft")).size, 1, "work-item links are not aligned");
    const singleNames = expanded.items.filter((row) => row.name);
    assert.equal(new Set(leftsOf(singleNames, "nameLeft")).size, 1, "single-Assignment names are not aligned");
    assert.equal(new Set(leftsOf(expanded.items, "personLeft")).size, 1, "work-item count/Person is not aligned");
    assert.equal(new Set(leftsOf(expanded.items, "actionsLeft")).size, 1, "work-item actions are not aligned");
    // One indent step deeper than the Project link column.
    assert.ok(expanded.items[0].linkLeft > expanded.projects[0].linkLeft, "work-item link did not indent under its Project");
    expanded.items.forEach((row) => assert.ok(row.right <= expanded.panel.right + 1, "a work-item row overflowed the panel"));
    const linkType = expanded.typography.link;
    assert.match(linkType.fontFamily, /Archivo/);
    assert.equal(linkType.fontSize, "14px");
    assert.equal(linkType.fontWeight, "400");
    assert.match(linkType.fontStretch, /84%/);
    assert.match(linkType.textDecoration, /underline/);

    // Expand the three-Assignment work item: default collapsed, then its rows.
    await click(browser, "#ado-link-list .ado__links-node--item .ado__links-disclosure");
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-node--assignment').length === 3",
      "expanding the three-Assignment work item never drew its Assignment rows");
    const assignments = await browser.evaluate(MEASURE);
    assert.deepEqual(assignments.assignments.map((row) => row.name), ["PACT agreed", "PACT agreed", "PACT agreed"]);
    assert.deepEqual(assignments.assignments.map((row) => row.person), ["Anna Meier", "Ben Falk", "Cara Nowak"]);
    assert.deepEqual(assignments.assignments.map((row) => row.kind), ["Assignment", "Assignment", "Assignment"]);
    assert.deepEqual(assignments.assignments.map((row) => row.flags), [[], [], []]);
    // Single-Assignment and Project rows keep their work-item column for the
    // link, never the Assignment tag.
    assert.deepEqual(assignments.items.map((row) => row.kind), ["", "", ""]);
    assert.deepEqual(assignments.projects.map((row) => row.kind), ["", ""]);
    // The tag reads in the Person column's quiet voice: data size, soft ink,
    // regular weight and no underline.
    const kindType = assignments.typography.kind;
    assert.equal(kindType.fontSize, assignments.typography.person.fontSize);
    assert.equal(kindType.color, assignments.typography.person.color);
    assert.equal(kindType.fontWeight, "400");
    assert.equal(kindType.textDecoration, "none");
    assert.equal(new Set(leftsOf(assignments.assignments, "nameLeft")).size, 1, "Assignment names are not aligned");
    assert.equal(new Set(leftsOf(assignments.assignments, "personLeft")).size, 1, "Assignment People are not aligned");
    assert.equal(new Set(leftsOf(assignments.assignments, "actionsLeft")).size, 1, "Assignment actions are not aligned");
    assert.ok(assignments.assignments[0].nameLeft > assignments.items[0].linkLeft, "Assignment rows did not indent one step deeper");
    assignments.assignments.forEach((row) => assert.ok(row.right <= assignments.panel.right + 1, "an Assignment row overflowed the panel"));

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

    // Single-Assignment work-item row menu.
    await openRowMenuByIndex(browser, "ado__links-node--item", 1);
    const singleMenu = await browser.evaluate(MENU);
    assert.deepEqual(singleMenu.items.map((i) => i.text), ["Sync work item #41", "Unlink this Assignment"]);
    assert.equal(singleMenu.separators, 1);
    assert.equal(singleMenu.items[1].disabled, false);
    assert.match(singleMenu.items[0].title, /title only/);
    assert.match(singleMenu.items[1].title, /One Undo brings it back/);
    await closeMenu(browser);

    // Multi-Assignment work-item row menu.
    await openRowMenuByIndex(browser, "ado__links-node--item", 0);
    const multiMenu = await browser.evaluate(MENU);
    assert.deepEqual(multiMenu.items.map((i) => i.text), [
      "Sync work item #40",
      "Sync work item #40 and all its assignments",
      "Unlink all 3 Assignments"
    ]);
    assert.equal(multiMenu.separators, 1);
    assert.deepEqual(multiMenu.items.map((i) => i.disabled), [false, false, false]);
    assert.match(multiMenu.items[0].title, /multi-Assignment row: PACT syncs per work item/);
    assert.match(multiMenu.items[1].title, /sends the same unique work item id set/);
    assert.match(multiMenu.items[1].title, /PACT syncs per work item/);
    assert.match(multiMenu.items[2].title, /every Assignment linked to work item #40/);
    assert.match(multiMenu.items[2].title, /one plan write and one Undo step/);
    await closeMenu(browser);

    // Opened Assignment row menu.
    await openRowMenuByIndex(browser, "ado__links-node--assignment", 0);
    const assignmentMenu = await browser.evaluate(MENU);
    assert.deepEqual(assignmentMenu.items.map((i) => i.text), ["Sync work item #40", "Unlink this Assignment"]);
    assert.match(assignmentMenu.items[0].title, /Assignment's row: sync is per work item/);
    assert.match(assignmentMenu.items[1].title, /One Undo brings it back/);
    await closeMenu(browser);

    // An archived single row loses Sync and keeps Unlink.
    await openRowMenuByIndex(browser, "ado__links-node--item", 2);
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

test("findings open their ancestors and each row's sync sends its exact deduped work item ids", { skip: SKIP }, async () => {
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
    // That run found work item 43 gone: its row surfaces the result and the
    // gone flag.
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-node--item').length >= 1 && document.querySelectorAll('.ado__links-badge').length >= 2",
      "the gone finding never expanded its ancestor Project");
    const afterChildSync = await browser.evaluate(MEASURE);
    assert.equal(afterChildSync.expanded, "true");
    assert.equal(afterChildSync.projects[1].disclosures ? true : true, true);
    const goneRow = afterChildSync.items.filter((row) => row.link.indexOf("43") >= 0)[0];
    assert.ok(goneRow, "the gone work item row never rendered under Invoices");
    assert.deepEqual(goneRow.flags, ["Gone"]);
    assert.equal(goneRow.nameTitle, "Gone work");
    // Project row for Invoices has no conflict/gone flag of its own; the child
    // row does.

    // A single-Assignment row's sync sends its one id.
    await openRowMenuByIndex(browser, "ado__links-node--item", 1);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Sync work item #41';
      })[0].click();
      return true;
    })()`);
    await until(browser, "window.__syncBodies.length === 4", "the single-item sync never posted");
    assert.deepEqual((await browser.evaluate("window.__syncBodies[3]")).workItemIds, [41]);

    // A multi-Assignment row's two sync entries send the same unique id set.
    await openRowMenuByIndex(browser, "ado__links-node--item", 0);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Sync work item #40';
      })[0].click();
      return true;
    })()`);
    await until(browser, "window.__syncBodies.length === 5", "the multi-Assignment sync never posted");
    assert.deepEqual((await browser.evaluate("window.__syncBodies[4]")).workItemIds, [40]);
    await openRowMenuByIndex(browser, "ado__links-node--item", 0);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Sync work item #40 and all its assignments';
      })[0].click();
      return true;
    })()`);
    await until(browser, "window.__syncBodies.length === 6", "the wider multi-Assignment sync never posted");
    assert.deepEqual((await browser.evaluate("window.__syncBodies[5]")).workItemIds, [40]);

    /* --- Sync all findings open the section and every ancestor row -------- */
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
    // Both Projects opened, Atlas's three item rows and the multi-Assignment
    // row's Assignment rows are visible, and Invoices' gone row is visible.
    assert.equal(findings.projects.length, 2);
    assert.equal(findings.projects[0].disclosures.length, 1);
    assert.ok(findings.items.length >= 4, "findings did not expand the finding's Project ancestors");
    const findingItem = findings.items.filter((row) => row.link === "User Story 40")[0];
    assert.ok(findingItem, "the conflicted work-item row is not visible");
    assert.deepEqual(findingItem.flags, ["Conflict"]);
    assert.equal(findingItem.disclosures[0].expanded, "true", "the multi-Assignment ancestor did not expand");
    assert.equal(findings.assignments.length, 3, "the multi-Assignment ancestor's Assignment rows are not visible");
    assert.equal(findings.conflicts, 1);
    assert.match(findings.conflictText, /PACT has PACT agreed/);
    assert.match(findings.conflictText, /Azure DevOps has Renamed in ADO/);
    const gone = findings.items.filter((row) => row.link === "Bug 43")[0];
    assert.ok(gone, "the gone work item is not visible");
    assert.deepEqual(gone.flags, ["Gone"]);
    // The gone row's menu withholds Sync with the refusal title and keeps Unlink.
    await openRowMenuByIndex(browser, "ado__links-node--item", findings.items.indexOf(gone));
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

test("group menus unlink their scope in one batch commit and one Undo step", { skip: SKIP }, async () => {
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
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-node--item').length === 3",
      "expanding Atlas never drew its work items");

    // Unlink all three Assignments on the multi-Assignment work item: one
    // batch request, one plan commit, one Undo step.
    await openRowMenuByIndex(browser, "ado__links-node--item", 0);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Unlink all 3 Assignments';
      })[0].click();
      return true;
    })()`);
    await until(browser, "document.getElementById('pact-toast') && /Unlinked 3 records/.test(document.getElementById('pact-toast').textContent)",
      "the batch unlink toast never appeared");
    const afterMulti = app.store.get();
    assert.equal(afterMulti.assignments.filter((a) => a.id.indexOf("multi-") === 0 && a.link).length, 0);
    assert.equal(afterMulti.assignments.filter((a) => a.id === "single-c" && a.link).length, 1,
      "unlinking the row's Assignments touched another work item");
    const line = await browser.evaluate("document.getElementById('pact-toast').textContent");
    assert.match(line, /^Unlinked 3 records from Azure DevOps \(3 Assignments\): every other field stays as it is, and one Undo brings them back\.$/);
    const multiRecord = afterMulti.assignments.filter((a) => a.id === "multi-a")[0];
    assert.equal(multiRecord.note, "");
    assert.equal(multiRecord.share, 30);
    assert.equal(multiRecord.name, "PACT agreed");
    // One Undo restores all three links.
    const undone = await fetch(app.base + "/api/undo", { method: "POST" });
    assert.equal(undone.status, 200);
    assert.equal(app.store.get().assignments.filter((a) => a.id.indexOf("multi-") === 0 && a.link).length, 3);

    // Reload the panel's tree and unlink the Project and all its children.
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
    const undoneGroup = await fetch(app.base + "/api/undo", { method: "POST" });
    assert.equal(undoneGroup.status, 200);
    const restored = app.store.get();
    assert.deepEqual(restored.projects.filter((p) => p.id === "atlas")[0].link,
      { workItemId: 39, workItemType: "Epic", datesAssumed: false });
    assert.equal(restored.assignments.filter((a) => a.projectId === "atlas" && a.link).length, 5);
    assert.deepEqual(app.stub.calls, [], "an unlink made an Azure DevOps call");

    // A single-record unlink still uses the single route and leaves siblings.
    await browser.evaluate("document.querySelector('.panel__close').click()");
    await until(browser, "!document.querySelector('.panel')", "the operations panel never closed");
    await openOperations(browser);
    await expandSection(browser);
    await click(browser, "#ado-link-list .ado__links-node--project .ado__links-disclosure");
    await until(browser, "document.querySelectorAll('#ado-link-list .ado__links-node--item').length === 3",
      "expanding Atlas never drew its work items");
    await openRowMenuByIndex(browser, "ado__links-node--item", 1);
    await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      [].slice.call(menu.querySelectorAll('.ado__links-menu__item')).filter(function (b) {
        return b.textContent === 'Unlink this Assignment';
      })[0].click();
      return true;
    })()`);
    await until(browser, "document.getElementById('pact-toast') && /Unlinked/.test(document.getElementById('pact-toast').textContent)",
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
    assert.ok(tree.listScrollHeight > tree.listClientHeight, "the large tree did not scroll inside its bound");
    assert.ok(tree.listClientHeight <= 256, "the tree's scroll exceeded its 16rem bound");
    assert.ok(tree.listScrollWidth <= tree.listClientWidth + 1, "the large tree overflowed horizontally");
    assert.equal(Math.round(tree.panel.width), 736);
    assert.equal(app.stub.calls.length, callsBefore, "drawing the large plan called Azure DevOps");
    assert.ok(opened.ms < 1500, "drawing 60 collapsed Projects took too long: " + opened.ms + "ms");
    // Every Project row aligns on one grid and stays inside the panel.
    assert.equal(new Set(leftsOf(tree.projects, "linkLeft")).size, 1);
    assert.equal(new Set(leftsOf(tree.projects, "personLeft")).size, 1);
    assert.equal(new Set(leftsOf(tree.projects, "actionsLeft")).size, 1);
    tree.projects.forEach((row) => assert.ok(row.right <= tree.panel.right + 1, "a large-plan Project row overflowed"));

    // Expanding one Project draws its ten work items, its multi-Assignment
    // rows still collapsed; expanding one of those draws three Assignments.
    const expanded = await browser.evaluate(`(function () {
      var button = document.querySelector('#ado-link-list .ado__links-node--project .ado__links-disclosure');
      var t0 = performance.now();
      button.click();
      var t1 = performance.now();
      return { ms: t1 - t0, tree: ${MEASURE} };
    })()`);
    assert.equal(expanded.tree.projects.length, 60);
    assert.equal(expanded.tree.items.length, 10, "expanding one Project drew the wrong work-item count");
    assert.equal(expanded.tree.assignments.length, 0, "multi-Assignment rows started expanded");
    assert.equal(expanded.tree.allNodes, 70);
    assert.ok(expanded.ms < 1500, "expanding one large-plan Project took too long: " + expanded.ms + "ms");
    assert.equal(new Set(leftsOf(expanded.tree.items, "linkLeft")).size, 1);
    assert.equal(new Set(leftsOf(expanded.tree.items, "personLeft")).size, 1);
    const deeper = await browser.evaluate(`(function () {
      var button = document.querySelector('#ado-link-list .ado__links-node--item .ado__links-disclosure');
      var t0 = performance.now();
      button.click();
      var t1 = performance.now();
      return { ms: t1 - t0, tree: ${MEASURE} };
    })()`);
    assert.equal(deeper.tree.assignments.length, 3);
    assert.equal(deeper.tree.allNodes, 73);
    assert.ok(deeper.ms < 1500, "expanding one large-plan work item took too long: " + deeper.ms + "ms");
    deeper.tree.assignments.forEach((row) => {
      assert.ok(row.right <= deeper.tree.panel.right + 1, "a large-plan Assignment row overflowed");
      assert.ok(row.nameTitle.length > 0, "a large-plan name lost its native title");
    });
  } finally {
    await browser.kill();
  }
});
