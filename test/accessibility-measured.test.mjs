/*
 * PACT's accessibility contract measured in a browser: the modal panel layer
 * (aria-modal, inert and aria-hidden background, Tab trapping), focus returning
 * by stable record identity after Save and to the Settings button for a
 * Settings-opened panel, the keyboard New assignment route and its editable
 * fields, the Filter's visible focus ring and Look in popover, focused-record
 * Copy/Paste/Delete without a pointer, report tag chip focus after a re-render,
 * and unique accessible names on the Copy plot controls.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("accessibility-browser");
const servers = [];
const browsers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));
after(() => Promise.all(browsers.map((kill) => kill())));

function dayShift(isoDate, delta) {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

async function startApp(plan) {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  const body = plan || seedPlan();
  fs.writeFileSync(planFile, JSON.stringify(body, null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({}, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    plan: body,
    store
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

async function newBrowser() {
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  return browser;
}

// A key event sent from the page, as a nearer control or the document sees it.
const KEY = `(function (target, key, extra) {
  var init = { key: key, bubbles: true, cancelable: true };
  Object.keys(extra || {}).forEach(function (name) { init[name] = extra[name]; });
  (target || document).dispatchEvent(new KeyboardEvent("keydown", init));
  return true;
})`;

test("an open panel is modal, traps Tab and restores focus by record identity after Save", { skip: SKIP }, async () => {
  const plan = seedPlan();
  plan.assignments[1].tags.push("Extra");
  const app = await startApp(plan);
  const browser = await newBrowser();
  const startDate = dayShift(app.plan.range.start, 5);
  const endDate = dayShift(app.plan.range.start, 10);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await browser.evaluate("document.querySelector('.blk[data-assignment=\"a-atlas-anna\"]').click()");
    await until(browser, "!!document.querySelector('.panel .panel__title')", "the Assignment panel never opened");

    const modal = await browser.evaluate(`(function () {
      var panel = document.querySelector('.panel');
      var top = document.getElementById('topbar');
      var board = document.getElementById('board');
      var block = document.querySelector('.blk[data-assignment="a-atlas-anna"]');
      return {
        role: panel.getAttribute('role'),
        modal: panel.getAttribute('aria-modal'),
        topInert: top.inert,
        topHidden: top.getAttribute('aria-hidden'),
        boardInert: board.inert,
        boardHidden: board.getAttribute('aria-hidden'),
        blockPressed: block.getAttribute('aria-pressed'),
        blockSelected: block.hasAttribute('aria-selected')
      };
    })()`);
    assert.equal(modal.role, "dialog");
    assert.equal(modal.modal, "true", "an open panel is not aria-modal");
    assert.equal(modal.topInert, true, "the top bar is not inert behind a panel");
    assert.equal(modal.topHidden, "true", "the top bar is not aria-hidden behind a panel");
    assert.equal(modal.boardInert, true, "the board is not inert behind a panel");
    assert.equal(modal.boardHidden, "true", "the board is not aria-hidden behind a panel");
    assert.equal(modal.blockPressed, "false", "an Assignment block does not state selection with aria-pressed");
    assert.equal(modal.blockSelected, false, "an Assignment block still uses aria-selected on a button");

    // The focus trap wraps at both ends of the panel layer, and includes a
    // nested menu opened inside the panel.
    const trap = await browser.evaluate(`(function () {
      function stops() {
        var nodes = document.querySelectorAll('#panel-layer a[href], #panel-layer button, #panel-layer input, #panel-layer select, #panel-layer textarea, #panel-layer [tabindex]');
        var out = [];
        for (var i = 0; i < nodes.length; i += 1) {
          var n = nodes[i];
          if (n.disabled || n.getAttribute('tabindex') === '-1' || n.type === 'hidden') continue;
          if (n.closest('[hidden]')) continue;
          var cs = getComputedStyle(n);
          if (cs.display === 'none' || cs.visibility === 'hidden' || !n.getClientRects().length) continue;
          out.push(n);
        }
        return out;
      }
      var all = stops();
      all[all.length - 1].focus();
      ${KEY}(document, "Tab");
      var afterTab = document.activeElement === all[0] && all[0].classList.contains('panel__close');
      all[0].focus();
      ${KEY}(document, "Tab", { shiftKey: true });
      var afterShift = document.activeElement === all[all.length - 1];

      // Open the tag picker inside the panel; its rows are part of the trap.
      var rows = [].slice.call(document.querySelectorAll('.form__row'));
      var tagRow = rows.filter(function (row) {
        var label = row.querySelector('span');
        return label && label.textContent === 'Tags';
      })[0];
      var input = tagRow.querySelector('input');
      input.focus();
      ${KEY}(input, "ArrowDown");
      var menu = tagRow.querySelector('.pick__menu');
      var menuOpen = menu && !menu.hidden && !!menu.querySelector('button');
      var nested = stops();
      var menuStops = nested.filter(function (node) { return menu.contains(node); });
      var last = nested[nested.length - 1];
      last.focus();
      ${KEY}(document, "Tab");
      var wrapped = document.activeElement === nested[0] && document.querySelector('#panel-layer').contains(document.activeElement);
      return { afterTab: afterTab, afterShift: afterShift, menuOpen: menuOpen, menuStops: menuStops.length, wrapped: wrapped };
    })()`);
    assert.equal(trap.afterTab, true, "Tab from the last control did not wrap to the first");
    assert.equal(trap.afterShift, true, "Shift+Tab from the first control did not wrap to the last");
    assert.equal(trap.menuOpen, true, "the tag picker's nested menu never opened");
    assert.ok(trap.menuStops > 0, "the nested menu's rows are not part of the focus trap");
    assert.equal(trap.wrapped, true, "Tab from the nested menu escaped the panel layer");

    // Edit Person, Project, Start, End and Share from the panel, then Save.
    const filled = await browser.evaluate(`(function (startValue, endValue) {
      function rowFor(label) {
        return [].slice.call(document.querySelectorAll('.form__row')).filter(function (row) {
          var span = row.querySelector('span');
          return span && span.textContent === label;
        })[0];
      }
      var person = rowFor('Person').querySelector('select');
      person.value = 'ben';
      person.dispatchEvent(new Event('change', { bubbles: true }));
      var project = rowFor('Project').querySelector('select');
      project.value = 'borealis';
      project.dispatchEvent(new Event('change', { bubbles: true }));
      var start = rowFor('Start').querySelector('input');
      start.value = startValue;
      var end = rowFor('End').querySelector('input');
      end.value = endValue;
      var share = rowFor('Share').querySelector('[role="spinbutton"]');
      share.focus();
      ${KEY}(share, "ArrowUp");
      return {
        share: share.textContent,
        labelled: ['Person', 'Project', 'Start', 'End', 'Share'].map(function (label) {
          var row = rowFor(label);
          var control = row.querySelector('select, input, [role="spinbutton"]');
          var id = control.getAttribute('aria-labelledby');
          var named = id ? document.getElementById(id) : null;
          return { label: label, hasId: !!named, text: named ? named.textContent : null };
        })
      };
    })(${JSON.stringify(startDate)}, ${JSON.stringify(endDate)})`);
    assert.equal(filled.share, "70%", "the Share stepper did not step with the arrow key");
    for (const item of filled.labelled) {
      assert.equal(item.hasId, true, item.label + " has no aria-labelledby target");
      assert.equal(item.text, item.label, item.label + " is not named by its visible label");
    }

    await browser.evaluate("document.querySelector('.panel [data-save]').click()");
    await until(browser, "!document.querySelector('.panel')", "the Assignment panel never closed on Save");
    const saved = await api(app.base, "GET", "/api/plan");
    const changed = saved.assignments.find((a) => a.id === "a-atlas-anna");
    assert.equal(changed.personId, "ben", "Save did not reassign the Person");
    assert.equal(changed.projectId, "borealis", "Save did not reassign the Project");
    assert.equal(changed.start, startDate, "Save did not reschedule the start");
    assert.equal(changed.end, endDate, "Save did not reschedule the end");
    assert.equal(changed.share, 70, "Save did not store the Share set by keyboard");
    const focused = await browser.evaluate(`(function () {
      var active = document.activeElement;
      var row = active && active.closest ? active.closest('.row') : null;
      return {
        assignment: active ? active.getAttribute('data-assignment') : null,
        person: row ? row.getAttribute('data-person') : null,
        boardInert: document.getElementById('board').inert,
        topHidden: document.getElementById('topbar').getAttribute('aria-hidden')
      };
    })()`);
    assert.equal(focused.assignment, "a-atlas-anna", "focus did not return to the Assignment's redrawn block");
    assert.equal(focused.person, "ben", "focus did not follow the record to its new Person row");
    assert.equal(focused.boardInert, false, "the board stayed inert after the panel closed");
    assert.equal(focused.topHidden, null, "the top bar stayed aria-hidden after the panel closed");

    // A Person row's panel also returns focus to the redrawn row header.
    await browser.evaluate("document.querySelector('.rowhead[data-person=\"anna\"]').click()");
    await until(browser, "!!document.querySelector('.panel .panel__title') && document.querySelector('.panel .panel__title').textContent === 'Person'", "the Person panel never opened");
    await browser.evaluate("document.querySelector('.panel [data-save]').click()");
    await until(browser, "!document.querySelector('.panel')", "the Person panel never closed on Save");
    assert.equal(await browser.evaluate("document.activeElement.getAttribute('data-person')"), "anna",
      "focus did not return to the Person's redrawn row header");

    // A panel opened from Settings returns focus to the Settings button.
    await browser.evaluate("document.getElementById('options-btn').click(); document.getElementById('option-sprints').click(); true");
    await until(browser, "!!document.querySelector('.panel--sprints')", "the Sprints drawer never opened");
    await browser.evaluate(`${KEY}(document, "Escape")`);
    await until(browser, "!document.querySelector('.panel')", "Escape did not close the Sprints drawer");
    assert.equal(await browser.evaluate("document.activeElement.id"), "options-btn",
      "a Settings-opened panel did not return focus to the Settings button");
  } finally {
    await browser.kill();
  }
});

test("pressing N opens the New assignment panel and creates an assignment through editable keyboard fields", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await newBrowser();
  const startDate = dayShift(app.plan.range.start, 12);
  const endDate = dayShift(app.plan.range.start, 14);
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await browser.evaluate(`${KEY}(document, "n")`);
    await until(browser, "!!document.querySelector('.panel .panel__title') && document.querySelector('.panel .panel__title').textContent === 'New assignment'",
      "the New assignment panel never opened from the N key");

    const labels = await browser.evaluate(`(function () {
      return [].slice.call(document.querySelectorAll('.panel .form__row')).map(function (row) {
        var span = row.querySelector('span');
        var control = row.querySelector('select, input, textarea, [role="spinbutton"]');
        var id = control ? control.getAttribute('aria-labelledby') : null;
        var named = id ? document.getElementById(id) : null;
        return { label: span ? span.textContent : null, named: named ? named.textContent : null };
      });
    })()`);
    for (const field of ["Person", "Project", "Start", "End", "Share", "Name", "Tags", "Note"]) {
      const found = labels.find((entry) => entry.label === field);
      assert.ok(found, "the New assignment panel misses " + field);
      assert.equal(found.named, field, field + " is not programmatically named by its label");
    }

    await browser.evaluate(`(function (startValue, endValue) {
      function rowFor(label) {
        return [].slice.call(document.querySelectorAll('.form__row')).filter(function (row) {
          var span = row.querySelector('span');
          return span && span.textContent === label;
        })[0];
      }
      var person = rowFor('Person').querySelector('select');
      person.value = 'anna';
      person.dispatchEvent(new Event('change', { bubbles: true }));
      var project = rowFor('Project').querySelector('select');
      project.value = 'atlas';
      project.dispatchEvent(new Event('change', { bubbles: true }));
      rowFor('Start').querySelector('input').value = startValue;
      rowFor('End').querySelector('input').value = endValue;
      var share = rowFor('Share').querySelector('[role="spinbutton"]');
      share.focus();
      ${KEY}(share, "ArrowDown");
      return true;
    })(${JSON.stringify(startDate)}, ${JSON.stringify(endDate)})`);
    await browser.evaluate("document.querySelector('.panel [data-save]').click()");
    await until(browser, "!document.querySelector('.panel')", "the New assignment panel never closed on Create");
    const saved = await api(app.base, "GET", "/api/plan");
    const created = saved.assignments.filter((a) => a.personId === "anna" && a.projectId === "atlas" &&
      a.start === startDate && a.end === endDate)[0];
    assert.ok(created, "Create didn't make the Assignment with the edited Person, Project and dates");
    assert.equal(created.share, 90, "the Share stepper's keyboard change was not created");
    await until(browser, "document.activeElement && document.activeElement.getAttribute('data-assignment') === " + JSON.stringify(created.id),
      "focus did not land on the created Assignment's block");
  } finally {
    await browser.kill();
  }
});

test("the Filter has a visible focus ring and the Look in popover closes on Escape and focus leaving", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await newBrowser();
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    // A real key press puts the browser in keyboard modality so :focus-visible
    // matches the programmatically focused text field, as it does for a person
    // tabbing into the Filter.
    await browser.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16 });
    await browser.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16 });
    const ring = await browser.evaluate(`(function () {
      var input = document.getElementById('filter-input');
      input.focus();
      var cs = getComputedStyle(input);
      return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, outlineColor: cs.outlineColor };
    })()`);
    assert.equal(ring.outlineStyle, "solid", "the Filter has no visible focus ring");
    assert.equal(ring.outlineWidth, "2px", "the Filter focus ring is not the app's two-pixel ring");

    const opened = await browser.evaluate(`(function () {
      var button = document.getElementById('filter-scope');
      button.click();
      var scope = document.getElementById('filter-scopes');
      var first = scope.querySelector('[data-scope]');
      first.focus();
      return {
        expanded: button.getAttribute('aria-expanded'),
        controls: button.getAttribute('aria-controls'),
        hidden: scope.hidden,
        role: scope.getAttribute('role'),
        label: scope.getAttribute('aria-label'),
        active: document.activeElement.getAttribute('data-scope')
      };
    })()`);
    assert.equal(opened.expanded, "true");
    assert.equal(opened.controls, "filter-scopes");
    assert.equal(opened.hidden, false);
    assert.equal(opened.role, "group");
    assert.equal(opened.label, "Look in");
    assert.equal(opened.active, "people");

    await browser.evaluate(`${KEY}(document.querySelector('#filter-scopes [data-scope]'), "Escape")`);
    const escaped = await browser.evaluate(`(function () {
      return {
        hidden: document.getElementById('filter-scopes').hidden,
        expanded: document.getElementById('filter-scope').getAttribute('aria-expanded'),
        active: document.activeElement.id
      };
    })()`);
    assert.equal(escaped.hidden, true, "Escape did not close the Look in popover");
    assert.equal(escaped.expanded, "false");
    assert.equal(escaped.active, "filter-scope", "Escape did not return focus to the Look in button");

    // Focus leaving the Filter closes the popover too.
    await browser.evaluate(`(function () {
      document.getElementById('filter-scope').click();
      document.querySelector('#filter-scopes [data-scope]').focus();
      document.getElementById('today').focus();
      return true;
    })()`);
    await until(browser, "document.getElementById('filter-scopes').hidden",
      "the Look in popover stayed open after focus left the Filter");
  } finally {
    await browser.kill();
  }
});

test("focused records drive Copy, Paste and Delete without a pointer", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await newBrowser();
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    // No pointer event has occurred, so these keys can only work from focus.
    await browser.evaluate(`(function () {
      document.querySelector('.blk[data-assignment="a-atlas-ben"]').focus();
      ${KEY}(document, "Delete");
      return true;
    })()`);
    await until(browser, "!document.querySelector('.blk[data-assignment=\"a-atlas-ben\"]')",
      "Delete on a focused block did not remove its Assignment");
    const afterDelete = await api(app.base, "GET", "/api/plan");
    assert.equal(afterDelete.assignments.some((a) => a.id === "a-atlas-ben"), false);

    const beforeCopy = afterDelete.assignments.length;
    await browser.evaluate(`(function () {
      document.querySelector('.blk[data-assignment="a-borealis-cara"]').focus();
      ${KEY}(document, "c", { ctrlKey: true });
      document.querySelector('.blk[data-assignment="a-atlas-anna"]').focus();
      ${KEY}(document, "v", { ctrlKey: true });
      return true;
    })()`);
    await until(browser, "document.querySelectorAll('.blk[data-assignment]').length === " + (beforeCopy + 1),
      "Ctrl+C then Ctrl+V on focused blocks did not paste a new Assignment");
    const afterPaste = await api(app.base, "GET", "/api/plan");
    const anna = afterPaste.assignments.find((a) => a.id === "a-atlas-anna");
    const pasted = afterPaste.assignments.filter((a) => !afterDelete.assignments.some((b) => b.id === a.id));
    assert.equal(pasted.length, 1);
    assert.equal(pasted[0].personId, "anna", "paste on a focused block did not land on its Person row");
    assert.equal(pasted[0].projectId, "borealis");
    assert.equal(pasted[0].start, anna.start, "paste on a focused block did not anchor at its start day");
  } finally {
    await browser.kill();
  }
});

test("report tag chips keep focus across the redraw and Copy plot buttons have unique names", { skip: SKIP }, async () => {
  const plan = seedPlan();
  plan.people[0].tags = ["api:Lunar:60", "api:Solar:40", "lead"];
  plan.projects[0].tags = ["skill:Design"];
  const app = await startApp(plan);
  const browser = await newBrowser();
  try {
    await openApp(browser, app.base, 1280, 800, ".report-nav__item", "/report.html");
    await browser.evaluate(`(function () {
      var item = [].slice.call(document.querySelectorAll('.report-nav__item')).filter(function (b) {
        return b.textContent.trim() === 'By tag';
      })[0];
      item.click();
      return true;
    })()`);
    await until(browser, "!!document.querySelector('.report-tags--tags .report-tag--choice')",
      "the By tag chooser never drew its tag chips");
    const chip = await browser.evaluate(`(function () {
      var chips = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'));
      var target = chips.filter(function (c) { return c.textContent.trim() !== 'All'; })[0];
      var was = target.getAttribute('aria-pressed');
      var key = target.getAttribute('data-report-tag-chip');
      target.focus();
      target.click();
      return { key: key, text: target.textContent.trim(), was: was };
    })()`);
    await until(browser, `(function () {
      var active = document.activeElement;
      return active && active.getAttribute('data-report-tag-chip') === ${JSON.stringify(chip.key)} &&
        active.textContent.trim() === ${JSON.stringify(chip.text)} &&
        active.getAttribute('aria-pressed') === ${JSON.stringify(chip.was === "true" ? "false" : "true")};
    })()`, "focus did not return to the matching report tag chip after the redraw");

    // Area Display on By tag draws several key cards; each copy control has
    // its own accessible name.
    await browser.evaluate(`(function () {
      var button = [].slice.call(document.querySelectorAll('.report-mode__btn')).filter(function (b) {
        return b.getAttribute('data-mode') === 'area';
      })[0];
      button.click();
      return true;
    })()`);
    await until(browser, "document.querySelectorAll('.report-plot-copy').length >= 2",
      "the By tag Area cards never drew their copy controls");
    const names = await browser.evaluate(`[].slice.call(document.querySelectorAll('.report-plot-copy')).map(function (b) {
      return { label: b.getAttribute('aria-label'), title: b.title };
    })`);
    assert.ok(names.length >= 2);
    const labels = names.map((entry) => entry.label);
    assert.equal(new Set(labels).size, labels.length, "two Copy plot buttons share one accessible name");
    names.forEach((entry) => {
      assert.match(entry.label, /^Copy plot: .+/);
      assert.equal(entry.title, entry.label);
    });
  } finally {
    await browser.kill();
  }
});

test("report table definitions are described off-screen and reachable by focus", { skip: SKIP }, async () => {
  const app = await startApp(seedPlan());
  const browser = await newBrowser();
  try {
    await openApp(browser, app.base, 1280, 800, ".report-table", "/report.html");
    const described = await browser.evaluate(`(function () {
      function check(node) {
        var ids = (node.getAttribute('aria-describedby') || '').split(/\\s+/).filter(Boolean);
        var texts = ids.map(function (id) {
          var target = document.getElementById(id);
          return target ? target.textContent : null;
        });
        var inTable = !!node.closest('.report-table');
        var target = ids.length ? document.getElementById(ids[0]) : null;
        return {
          tag: node.tagName,
          text: node.textContent,
          title: node.title,
          ids: ids,
          texts: texts,
          described: ids.length > 0 && texts.indexOf(node.title) !== -1,
          tabIndex: node.tabIndex,
          inTable: inTable,
          hostOutsideTable: !!target && !target.closest('.report-table')
        };
      }
      var table = document.querySelector('.report-table');
      var ths = [].slice.call(table.querySelectorAll('th[title]')).map(check);
      return {
        ths: ths,
        tableText: table.textContent,
        definitions: document.querySelectorAll('[data-report-definitions]').length
      };
    })()`);
    assert.ok(described.ths.length > 0, "no report table head carries a definition");
    for (const th of described.ths) {
      assert.equal(th.described, true, th.text + " head is not described by its definition");
      assert.equal(th.tabIndex, 0, th.text + " head is not focusable");
      assert.equal(th.hostOutsideTable, true, th.text + " definition sits inside the table");
    }
    assert.ok(described.ths.some((th) => th.text === "Total" && /Total FTE-days/.test(th.title)));
    assert.ok(described.definitions > 0, "no off-screen definitions host was drawn");
    assert.equal(described.tableText.includes("Total FTE-days over the period."), false,
      "the definition copy leaked into the table's own text");

    // Cost cells carry their own explanation: every titled cell has the same
    // words off-screen, is focusable, and can receive keyboard focus.
    await browser.evaluate(`(function () {
      var button = [].slice.call(document.querySelectorAll('.report-mode__btn')).filter(function (b) {
        return b.getAttribute('data-measure') === 'cost';
      })[0];
      button.click();
      return true;
    })()`);
    await until(browser, "document.querySelectorAll('.report-table td[title]').length > 0",
      "the Cost table drew no explained cell");
    const cells = await browser.evaluate(`(function () {
      var table = document.querySelector('.report-table');
      var tds = [].slice.call(table.querySelectorAll('td[title]')).map(function (node) {
        var id = (node.getAttribute('aria-describedby') || '').split(/\\s+/).filter(Boolean)[0];
        var target = id ? document.getElementById(id) : null;
        return {
          title: node.title,
          described: !!target && target.textContent === node.title,
          outside: !!target && !target.closest('.report-table'),
          tabIndex: node.tabIndex
        };
      });
      var first = table.querySelector('td[title]');
      first.focus();
      return { tds: tds, focused: document.activeElement === first, tableText: table.textContent };
    })()`);
    assert.ok(cells.tds.length > 0, "no Cost cell carries its explanation");
    for (const cell of cells.tds) {
      assert.equal(cell.described, true, cell.title + " cell is not described by its explanation");
      assert.equal(cell.outside, true, cell.title + " explanation sits inside the table");
      assert.equal(cell.tabIndex, 0, cell.title + " cell is not focusable");
    }
    assert.ok(cells.tds.some((cell) => cell.title === "No work in this row is rated."));
    assert.equal(cells.focused, true, "a described Cost cell could not take focus");
    assert.equal(cells.tableText.includes("No work in this row is rated."), false,
      "a Cost explanation leaked into the table's own text");
  } finally {
    await browser.kill();
  }
});

test("the Settings popover is a dialog with focus entry, row arrows, Tab-out and focus restoration", { skip: SKIP }, async () => {
  const app = await startApp(seedPlan());
  const browser = await newBrowser();
  async function press(key, code, vk) {
    await browser.send("Input.dispatchKeyEvent", {
      type: "keyDown", key: key, code: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
    });
    await browser.send("Input.dispatchKeyEvent", {
      type: "keyUp", key: key, code: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
    });
  }
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    const opened = await browser.evaluate(`(function () {
      document.getElementById('options-btn').click();
      var menu = document.getElementById('options-menu');
      var toggle = document.getElementById('option-weekends');
      var disclosure = document.getElementById('option-palette');
      var panel = document.getElementById('option-palette-panel');
      return {
        hidden: menu.hidden,
        role: menu.getAttribute('role'),
        label: menu.getAttribute('aria-label'),
        active: document.activeElement.id,
        expanded: document.getElementById('options-btn').getAttribute('aria-expanded'),
        controls: document.getElementById('options-btn').getAttribute('aria-controls'),
        haspopup: document.getElementById('options-btn').getAttribute('aria-haspopup'),
        menuRoles: menu.querySelectorAll(
          '[role="menu"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]'
        ).length,
        toggleRole: toggle.getAttribute('role'),
        toggleChecked: toggle.getAttribute('aria-checked'),
        disclosureRole: disclosure.getAttribute('role'),
        disclosureExpanded: disclosure.getAttribute('aria-expanded'),
        disclosureControls: disclosure.getAttribute('aria-controls'),
        panelHidden: panel ? panel.hidden : null,
        panelRole: panel ? panel.getAttribute('role') : null
      };
    })()`);
    assert.equal(opened.hidden, false);
    assert.equal(opened.role, "dialog", "the Settings popover is not a dialog");
    assert.equal(opened.label, "Settings");
    assert.equal(opened.active, "option-help", "opening did not focus the first row");
    assert.equal(opened.expanded, "true");
    assert.equal(opened.controls, "options-menu");
    assert.equal(opened.haspopup, "dialog", "the glyph does not announce a dialog popup");
    assert.equal(opened.menuRoles, 0, "the Settings popover still carries menu roles");
    assert.equal(opened.toggleRole, "switch", "a checkable row is not a switch");
    assert.ok(opened.toggleChecked === "true" || opened.toggleChecked === "false");
    assert.equal(opened.disclosureRole, null, "a disclosure row still has a menu item role");
    assert.equal(opened.disclosureExpanded, "false");
    assert.equal(opened.disclosureControls, "option-palette-panel");
    assert.equal(opened.panelHidden, true);
    assert.equal(opened.panelRole, "radiogroup", "a choice disclosure is not a radio group");

    // Arrow keys walk the top-level rows, wrap at the ends and reach Home/End.
    await press("ArrowDown", "ArrowDown", 40);
    await until(browser, "document.activeElement.id === 'option-weekends'",
      "ArrowDown did not move to the next Settings row");
    await press("End", "End", 35);
    await until(browser, "document.activeElement.id === 'option-server-logs'",
      "End did not reach the last Settings row");
    await press("Home", "Home", 36);
    await until(browser, "document.activeElement.id === 'option-help'",
      "Home did not return to the first Settings row");
    await press("ArrowUp", "ArrowUp", 38);
    await until(browser, "document.activeElement.id === 'option-server-logs'",
      "ArrowUp did not wrap to the last Settings row");
    await press("Home", "Home", 36);

    // Enter/Space activate a native row: toggle Weekends and see its state move.
    await press("ArrowDown", "ArrowDown", 40);
    const beforeToggle = await browser.evaluate("document.getElementById('option-weekends').getAttribute('aria-checked')");
    await press(" ", "Space", 32);
    await until(browser, "document.getElementById('option-weekends').getAttribute('aria-checked') !== " +
      JSON.stringify(beforeToggle), "Space did not toggle the focused Settings switch");
    await browser.evaluate("document.getElementById('option-palette').click(); true");
    await until(browser, "document.getElementById('option-palette').getAttribute('aria-expanded') === 'true'",
      "the Colour palette disclosure did not open");
    const radios = await browser.evaluate(`(function () {
      var panel = document.getElementById('option-palette-panel');
      return [].slice.call(panel.querySelectorAll('[role="radio"]')).map(function (b) {
        return { id: b.id, checked: b.getAttribute('aria-checked'), tabIndex: b.tabIndex };
      });
    })()`);
    assert.ok(radios.length === 2, "the Colour palette disclosure is not two radio choices");
    const checked = radios.filter((r) => r.checked === "true")[0];
    const unchecked = radios.filter((r) => r.checked !== "true")[0];
    assert.equal(checked.tabIndex, 0, "the checked radio does not own the tab stop");
    assert.equal(unchecked.tabIndex, -1, "an unchecked radio is a second tab stop");
    await browser.evaluate("document.getElementById('" + checked.id + "').focus(); true");
    await press("ArrowDown", "ArrowDown", 40);
    await until(browser, `(function () {
      var next = document.getElementById(${JSON.stringify(unchecked.id)});
      return next.getAttribute('aria-checked') === 'true' && next.tabIndex === 0 &&
        document.activeElement === next;
    })()`, "ArrowDown did not move the radio choice");
    // Escape closes the popover and restores focus to the Settings glyph.
    await press("Escape", "Escape", 27);
    await until(browser, "document.getElementById('options-menu').hidden",
      "Escape did not close the Settings popover");
    assert.equal(await browser.evaluate("document.activeElement.id"), "options-btn",
      "Escape did not restore focus to the Settings glyph");

    // Opening from the keyboard focuses the first row; Tab out of the last row
    // keeps native order, leaves the popover and closes it without stealing focus.
    await browser.evaluate("document.getElementById('options-btn').focus(); true");
    await press("ArrowDown", "ArrowDown", 40);
    await until(browser, "!document.getElementById('options-menu').hidden && document.activeElement.id === 'option-help'",
      "ArrowDown on the Settings glyph did not open the popover on its first row");
    await press("End", "End", 35);
    await until(browser, "document.activeElement.id === 'option-server-logs'",
      "End did not reach the last Settings row before Tab");
    await press("Tab", "Tab", 9);
    await until(browser, "document.getElementById('options-menu').hidden",
      "Tabbing out of the Settings popover did not close it");
    const afterTab = await browser.evaluate(`(function () {
      return {
        inside: document.getElementById('options').contains(document.activeElement),
        expanded: document.getElementById('options-btn').getAttribute('aria-expanded')
      };
    })()`);
    assert.equal(afterTab.inside, false, "focus stayed inside the Settings popover after Tab");
    assert.equal(afterTab.expanded, "false");

    // An outside press closes the popover too.
    await browser.evaluate("document.getElementById('options-btn').click(); true");
    await until(browser, "!document.getElementById('options-menu').hidden", "the Settings popover did not reopen");
    await browser.evaluate("document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); true");
    await until(browser, "document.getElementById('options-menu').hidden",
      "an outside press did not close the Settings popover");
    assert.equal(await browser.evaluate("document.getElementById('options-btn').getAttribute('aria-expanded')"),
      "false");

    // The same dialog on the report skips the disabled rows with its arrows.
    await openApp(browser, app.base, 1280, 800, "#tl.is-report", "/report.html");
    await until(browser, "!!document.querySelector('.report__heading')", "the report never drew");
    await until(browser, "!!document.getElementById('option-milestones')", "the Settings rows never mounted");
    await browser.evaluate("document.getElementById('options-btn').click(); true");
    await until(browser, "!document.getElementById('options-menu').hidden", "the report Settings popover did not open");
    assert.equal(await browser.evaluate("document.getElementById('options-menu').getAttribute('role')"), "dialog");
    assert.equal(await browser.evaluate("document.activeElement.id"), "option-help",
      "the report Settings popover did not focus its first row");
    assert.equal(await browser.evaluate("document.getElementById('option-weekends').disabled"), true);
    await press("ArrowDown", "ArrowDown", 40);
    await until(browser, "document.activeElement.id === 'option-milestones'",
      "the report's arrow navigation did not skip its disabled Settings rows");
    await press("Escape", "Escape", 27);
    await until(browser, "document.getElementById('options-menu').hidden",
      "Escape did not close the report Settings popover");
    assert.equal(await browser.evaluate("document.activeElement.id"), "options-btn",
      "the report Settings popover did not restore focus on Escape");
  } finally {
    await browser.kill();
  }
});
