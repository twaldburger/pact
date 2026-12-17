/*
 * The operations panel's linked-items section measured in a browser: a
 * disclosure collapsed on every fresh open with the terse summary and badges,
 * a grouped table with aligned columns and a bounded 16rem scroll, one
 * positioned actions menu per row (keyboard, Esc, outside press, choices), the
 * withheld Sync on archived and gone rows, auto-expand on a run's findings, and
 * the live unlinked Assignment's ADO row with its inline Link field.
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
    "40": { rev: 5, workItemType: "User Story", values: { title: "Shared title" } },
    "41": { rev: 2, workItemType: "User Story", values: { title: "Single work" } },
    "42": { rev: 1, workItemType: "Feature", values: { title: "Old linked work" } },
    "43": { rev: 2, workItemType: "Bug", values: { title: "Gone work" } }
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

const MEASURE = `(function () {
  var list = document.getElementById('ado-link-list');
  var panel = document.querySelector('.panel');
  var toggle = document.getElementById('ado-links-toggle');
  var body = document.querySelector('.ado__links-body');
  var cols = document.querySelector('.ado__links-cols');
  var box = function (el) { var r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, height: r.height, top: r.top, bottom: r.bottom }; };
  var rows = [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-row:not(.ado__links-row--extra)'));
  var flagsOf = function (el) {
    return [].slice.call(el.querySelectorAll('.ado__links-flags .ado__links-flag')).map(function (f) { return f.textContent; });
  };
  var buttonsOf = function (el) {
    return [].slice.call(el.querySelectorAll('button')).map(function (b) {
      return { text: b.textContent, label: b.getAttribute('aria-label'), expanded: b.getAttribute('aria-expanded'), menu: b.getAttribute('aria-haspopup') };
    });
  };
  return {
    expanded: toggle.getAttribute('aria-expanded'),
    bodyHidden: body.hidden,
    summary: document.getElementById('ado-link-count').textContent,
    quiet: document.querySelector('.ado__links-quiet').textContent,
    quietHidden: document.querySelector('.ado__links-quiet').hidden,
    badges: [].slice.call(document.querySelectorAll('.ado__links-badge')).map(function (b) { return b.textContent; }),
    columns: cols ? [].slice.call(cols.children).map(function (c) { return c.textContent; }) : [],
    colsPosition: cols ? getComputedStyle(cols).position : '',
    projects: [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-project')).map(function (p) { return p.textContent; }),
    rows: rows.map(function (r) {
      return {
        item: (r.querySelector('.ado__links-item') || {}).textContent || '',
        record: (r.querySelector('.ado__links-recordcell') || {}).textContent || '',
        person: (r.querySelector('.ado__links-person') || {}).textContent || '',
        flags: flagsOf(r),
        buttons: buttonsOf(r),
        recordLeft: r.querySelector('.ado__links-recordcell') ? box(r.querySelector('.ado__links-recordcell')).left : null,
        personLeft: r.querySelector('.ado__links-person') ? box(r.querySelector('.ado__links-person')).left : null,
        flagsLeft: r.querySelector('.ado__links-flags') ? box(r.querySelector('.ado__links-flags')).left : null,
        right: box(r).right
      };
    }),
    heads: [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-row--head')).map(function (r) {
      return { item: (r.querySelector('.ado__links-item') || {}).textContent || '', record: (r.querySelector('.ado__links-recordcell') || {}).textContent || '', flags: flagsOf(r), buttons: buttonsOf(r) };
    }),
    records: [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-row--record')).map(function (r) {
      return {
        item: (r.querySelector('.ado__links-item') || {}).textContent || '',
        record: (r.querySelector('.ado__links-recordcell') || {}).textContent || '',
        person: (r.querySelector('.ado__links-person') || {}).textContent || '',
        flags: flagsOf(r),
        buttons: buttonsOf(r)
      };
    }),
    conflicts: document.querySelectorAll('#ado-link-list .ado__conflict').length,
    conflictText: document.querySelector('#ado-link-list .ado__conflict') ? document.querySelector('#ado-link-list .ado__conflict').textContent : '',
    listMaxHeight: list ? getComputedStyle(list).maxHeight : '',
    listOverflowY: list ? getComputedStyle(list).overflowY : '',
    panel: box(panel),
    list: list ? box(list) : null,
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
    items: items.map(function (b) {
      return { text: b.textContent, title: b.title, role: b.getAttribute('role'), disabled: b.getAttribute('aria-disabled') === 'true' };
    }),
    focused: items.indexOf(document.activeElement)
  };
})()`;

async function click(browser, selector) {
  return browser.evaluate("(function () { var el = document.querySelector(" + JSON.stringify(selector) + "); if (!el) return false; el.click(); return true; })()");
}

async function openOperations(browser) {
  await browser.evaluate("document.getElementById('ado-operations').click()");
  await until(browser, "!!document.getElementById('ado-links-toggle') && document.querySelectorAll('#ado-link-list .ado__links-row').length > 0",
    "the operations panel never drew its linked items");
}

test("grouped operations table, disclosure, row menus and inline Link control are measured in the browser", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await until(browser, "document.getElementById('ado-operations') && document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false'",
      "the ADO operations button never became enabled");
    await openOperations(browser);

    /* --- collapsed on every fresh open, with Import and Sync all visible --- */
    const closed = await browser.evaluate(MEASURE);
    assert.equal(closed.expanded, "false", "the linked-items section opened expanded");
    assert.equal(closed.bodyHidden, true, "the linked-items body is visible while collapsed");
    assert.equal(closed.summary, "Linked items (4)");
    assert.equal(closed.quiet, "5 Assignments");
    assert.equal(closed.quietHidden, false);
    assert.deepEqual(closed.badges, ["1 archived"]);
    assert.equal(closed.importVisible, true, "the collapsed section hid the Import row");
    assert.equal(closed.syncVisible, true, "the collapsed section hid Sync all");

    // Opening the disclosure shows the grouped table inside the bounded scroll.
    await browser.evaluate("document.getElementById('ado-links-toggle').click()");
    await until(browser, "document.getElementById('ado-links-toggle').getAttribute('aria-expanded') === 'true' && document.querySelector('.ado__links-body').hidden === false",
      "the linked-items disclosure never expanded");
    const open = await browser.evaluate(MEASURE);
    assert.equal(open.summary, "Linked items (4)");
    assert.deepEqual(open.columns, ["Work item", "Record / Assignment", "Person", "Flags", "Actions"]);
    assert.equal(open.colsPosition, "sticky", "the column header is not sticky");
    assert.deepEqual(open.projects, ["Atlas", "Invoices"]);
    assert.equal(open.listMaxHeight, "256px", "the list is not its 16rem bound");
    assert.equal(open.listOverflowY, "auto");
    assert.equal(open.rows.length, 6, "expected one head row, two Assignment rows and three single rows");
    assert.deepEqual(open.heads.map((row) => row.item), ["User Story 40"]);
    assert.equal(open.heads[0].record, "2 Assignments");
    assert.deepEqual(open.heads[0].buttons.map((b) => b.text), ["⋯"]);
    assert.equal(open.heads[0].buttons[0].menu, "menu");
    assert.equal(open.heads[0].buttons[0].label, "Actions for User Story 40");
    assert.deepEqual(open.records.map((row) => row.item), ["↳", "↳"]);
    assert.deepEqual(open.records.map((row) => row.record).sort(), ["PACT agreed", "PACT agreed"]);
    assert.deepEqual(open.records.map((row) => row.person).sort(), ["Anna Meier", "Ben Falk"]);
    open.records.forEach((row) => {
      assert.deepEqual(row.buttons.map((b) => b.text), ["⋯"]);
      assert.equal(row.buttons[0].menu, "menu");
    });
    // No old inline Sync/Unlink buttons remain in the list.
    const buttonTexts = await browser.evaluate("[].slice.call(document.querySelectorAll('#ado-link-list button')).map(function (b) { return b.textContent; })");
    assert.deepEqual(buttonTexts, ["⋯", "⋯", "⋯", "⋯", "⋯", "⋯"]);
    // Every row fits the panel and the columns align across head, record and single rows.
    open.rows.forEach((row) => {
      assert.ok(row.right <= open.panel.right + 1, "a row overflowed the panel");
    });
    assert.ok(open.list.right <= open.panel.right + 1, "the list overflowed the panel");
    const recordLefts = open.rows.map((row) => Math.round(row.recordLeft));
    assert.equal(new Set(recordLefts).size, 1, "the Record column is not aligned across rows: " + recordLefts.join(","));
    const personLefts = open.rows.filter((row) => row.person).map((row) => Math.round(row.personLeft));
    assert.equal(new Set(personLefts).size, 1, "the Person column is not aligned across rows: " + personLefts.join(","));

    /* --- one positioned menu per row, keyboard reachable, Esc/outside close --- */
    await click(browser, "#ado-link-list .ado__links-row--head .ado__links-menu-button");
    const headMenu = await browser.evaluate(MENU);
    assert.equal(headMenu.open, true, "the head row's menu never opened");
    assert.equal(headMenu.role, "menu");
    assert.equal(headMenu.inLayer, "panel-layer", "the menu is not on the modal layer");
    assert.equal(headMenu.inList, false, "the menu lives inside the scrollable list");
    assert.equal(headMenu.position, "fixed");
    assert.equal(headMenu.background, "rgb(251, 251, 250)");
    assert.equal(headMenu.border, "rgb(185, 196, 192)");
    assert.equal(headMenu.boxShadow, "none");
    assert.ok(headMenu.box.left >= 0 && headMenu.box.right <= headMenu.viewport.width + 1, "the menu is clipped horizontally");
    assert.ok(headMenu.box.top >= 0 && headMenu.box.bottom <= headMenu.viewport.height + 1, "the menu is clipped vertically");
    assert.deepEqual(headMenu.items.map((i) => i.text), ["Sync work item #40"],
      "the multi-Assignment head row must offer Sync alone");
    assert.equal(headMenu.items[0].role, "menuitem");
    assert.equal(headMenu.focused, 0, "opening the menu did not focus its first item");

    // Escape closes the menu and returns focus to the trigger.
    const escaped = await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      var trigger = document.querySelector('#ado-link-list .ado__links-row--head .ado__links-menu-button');
      return { hidden: menu.hidden, expanded: trigger.getAttribute('aria-expanded'), focused: document.activeElement === trigger, panelOpen: !!document.querySelector('.panel') };
    })()`);
    assert.equal(escaped.hidden, true);
    assert.equal(escaped.expanded, "false");
    assert.equal(escaped.focused, true, "Escape did not return focus to the trigger");
    assert.equal(escaped.panelOpen, true, "Escape closed the panel instead of only the menu");

    // An outside pointerdown closes it.
    await click(browser, "#ado-link-list .ado__links-row--head .ado__links-menu-button");
    const outside = await browser.evaluate(`(function () {
      var ev = typeof PointerEvent === 'function'
        ? new PointerEvent('pointerdown', { bubbles: true })
        : new Event('pointerdown', { bubbles: true });
      document.querySelector('.panel__title').dispatchEvent(ev);
      return { hidden: document.getElementById('ado-row-menu').hidden };
    })()`);
    assert.equal(outside.hidden, true, "an outside press did not close the menu");

    // ArrowDown on the trigger opens it and focuses its first item.
    const keyboard = await browser.evaluate(`(function () {
      var trigger = document.querySelector('#ado-link-list .ado__links-row--head .ado__links-menu-button');
      trigger.focus();
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      var menu = document.getElementById('ado-row-menu');
      return { open: !menu.hidden, focused: document.activeElement === menu.querySelector('.ado__links-menu__item'), expanded: trigger.getAttribute('aria-expanded') };
    })()`);
    assert.equal(keyboard.open, true, "ArrowDown did not open the row menu");
    assert.equal(keyboard.focused, true, "ArrowDown did not focus the menu's first item");
    assert.equal(keyboard.expanded, "true");
    await browser.evaluate("document.getElementById('ado-row-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");

    // An Assignment row's menu offers both Sync and Unlink; the Sync title says
    // the press is per work item and title-only.
    await click(browser, "#ado-link-list .ado__links-row--record .ado__links-menu-button");
    const recordMenu = await browser.evaluate(MENU);
    assert.deepEqual(recordMenu.items.map((i) => i.text), ["Sync work item #40", "Unlink this Assignment"]);
    assert.match(recordMenu.items[0].title, /title only/);
    assert.match(recordMenu.items[0].title, /per work item/);
    assert.match(recordMenu.items[0].title, /Assignment's row/);
    assert.match(recordMenu.items[1].title, /One Undo brings it back/);
    assert.equal(recordMenu.items[0].disabled, false);
    assert.equal(recordMenu.items[1].disabled, false);

    // Choosing Unlink closes the menu and removes that one record's link, leaving
    // its sibling linked as a single-record row of the same work item.
    const unlinked = await browser.evaluate(`(function () {
      var menu = document.getElementById('ado-row-menu');
      var item = [].slice.call(menu.querySelectorAll('.ado__links-menu__item'))
        .filter(function (b) { return b.textContent === 'Unlink this Assignment'; })[0];
      item.click();
      return { hidden: menu.hidden };
    })()`);
    assert.equal(unlinked.hidden, true, "choosing Unlink did not close the menu");
    await until(browser,
      "document.querySelectorAll('#ado-link-list .ado__links-row--head').length === 0 && document.querySelectorAll('#ado-link-list .ado__links-row--record').length === 0 && document.querySelectorAll('#ado-link-list .ado__links-row:not(.ado__links-row--extra)').length === 4",
      "unlinking one record did not leave its sibling as a single row");
    const remaining = app.store.get().assignments.filter((a) => a.link && a.link.workItemId === 40);
    assert.equal(remaining.length, 1);
    assert.equal(app.store.get().assignments.filter((a) => a.link && a.link.workItemId === 41).length, 1);
    const afterUnlink = await browser.evaluate(MEASURE);
    assert.equal(afterUnlink.summary, "Linked items (4)");
    assert.equal(afterUnlink.quietHidden, true, "the quiet Assignment note stayed after the counts matched");
    assert.deepEqual(afterUnlink.badges, ["1 archived"]);

    // An archived record's menu withholds Sync and keeps Unlink alone.
    const archivedIndex = await browser.evaluate(`(function () {
      var rows = [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-row:not(.ado__links-row--extra)'));
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].textContent.indexOf('Old linked work') >= 0) {
          rows[i].querySelector('.ado__links-menu-button').click();
          return i;
        }
      }
      return -1;
    })()`);
    assert.ok(archivedIndex >= 0, "the archived record's row never rendered");
    const archivedMenu = await browser.evaluate(MENU);
    assert.deepEqual(archivedMenu.items.map((i) => i.text), ["Unlink this Assignment"],
      "an archived record's menu offered Sync");
    assert.equal(archivedMenu.items[0].disabled, false);
    await browser.evaluate("document.querySelector('.panel__title').dispatchEvent(new Event('pointerdown', { bubbles: true }))");

    /* --- a run's findings expand the section and show their badges --------- */
    // Collapse first: badges stay visible on the summary.
    await browser.evaluate("document.getElementById('ado-links-toggle').click()");
    const collapsedAgain = await browser.evaluate(MEASURE);
    assert.equal(collapsedAgain.expanded, "false");
    assert.equal(collapsedAgain.bodyHidden, true);
    assert.deepEqual(collapsedAgain.badges, ["1 archived"], "collapsing hid or changed the summary badges");

    // Sync all's preview finds a conflict on work item 40 and a gone item 43:
    // the section expands itself and the summary shows all three badges.
    await browser.evaluate("document.getElementById('ado-sync').click()");
    await until(browser,
      "document.querySelectorAll('#ado-link-list .ado__conflict').length === 1 && document.getElementById('ado-links-toggle').getAttribute('aria-expanded') === 'true' && document.querySelectorAll('.ado__links-badge').length === 3",
      "the run's findings never expanded the section with their badges");
    const findings = await browser.evaluate(MEASURE);
    assert.equal(findings.expanded, "true");
    assert.equal(findings.summary, "Linked items (4)");
    assert.deepEqual(findings.badges, ["1 conflict", "1 gone", "1 archived"]);
    assert.equal(findings.conflicts, 1, "the conflict box is not drawn once");
    assert.match(findings.conflictText, /PACT has PACT agreed/);
    assert.match(findings.conflictText, /Azure DevOps has Renamed in ADO/);

    // The gone item's row is flagged Gone and its menu offers Unlink alone.
    const goneIndex = await browser.evaluate(`(function () {
      var rows = [].slice.call(document.querySelectorAll('#ado-link-list .ado__links-row:not(.ado__links-row--extra)'));
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].textContent.indexOf('Gone work') >= 0) {
          var flags = [].slice.call(rows[i].querySelectorAll('.ado__links-flag')).map(function (f) { return f.textContent; });
          rows[i].querySelector('.ado__links-menu-button').click();
          return { flags: flags };
        }
      }
      return null;
    })()`);
    assert.ok(goneIndex, "the gone item's row never rendered");
    assert.deepEqual(goneIndex.flags, ["Gone"]);
    const goneMenu = await browser.evaluate(MENU);
    assert.deepEqual(goneMenu.items.map((i) => i.text), ["Unlink this Assignment"],
      "a gone item's menu offered Sync");
    await browser.evaluate("document.getElementById('ado-row-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");

    // Collapsing after findings keeps the badges visible on the summary.
    await browser.evaluate("document.getElementById('ado-links-toggle').click()");
    assert.equal((await browser.evaluate(MEASURE)).expanded, "false");
    assert.deepEqual((await browser.evaluate(MEASURE)).badges, ["1 conflict", "1 gone", "1 archived"],
      "collapsing after findings hid the badges");

    /* --- every fresh open starts collapsed and quiet ----------------------- */
    await browser.evaluate("document.querySelector('.panel__close').click()");
    await until(browser, "!document.querySelector('.panel')", "the operations panel never closed");
    await openOperations(browser);
    const reopened = await browser.evaluate(MEASURE);
    assert.equal(reopened.expanded, "false", "reopening the panel opened the linked items expanded");
    assert.equal(reopened.bodyHidden, true);
    assert.equal(reopened.summary, "Linked items (4)");
    assert.deepEqual(reopened.badges, ["1 archived"], "session findings survived reopening the panel");
    assert.equal(reopened.importVisible, true);
    assert.equal(reopened.syncVisible, true);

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
    const closedField = await browser.evaluate(`(function () {
      return { panel: !!document.querySelector('.panel'), editorHidden: document.querySelector('.ado__linkfield').hidden,
        baseHidden: document.querySelector('.ado__linkwrapbase').hidden };
    })()`);
    assert.equal(closedField.panel, true, "Escape closed the whole panel instead of the field");
    assert.equal(closedField.editorHidden, true);
    assert.equal(closedField.baseHidden, false);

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
