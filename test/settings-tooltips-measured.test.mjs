/*
 * The Settings menu measured in a browser: the top-bar ellipsis and its menu
 * are named Settings, every row and sub-option carries a non-empty native
 * tooltip on the Plan page, and on a report every disabled row keeps its
 * explanation with the Plan-page availability note - on a wrapper too, so a
 * disabled button still surfaces it. Live rows on a report do not gain that
 * note. Opening, disclosures, Escape and focus are unchanged by the tooltips.
 *
 * The browser comes from `test-support/browser.mjs`, which skips - saying
 * which piece is missing, never passing on nothing - where the machine has no
 * Chrome or Chromium, or a Node without a WebSocket client.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { OPTION_TIPS, REPORT_ONLY_TIP_SUFFIX, reportDisabledOptionKeys, reportTip } from "../public/lib/options.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("settings-tooltips-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

// The rows and their disclosure choices in the DOM order the menu draws them.
const MENU_IDS = [
  "option-help",
  "option-weekends", "option-holidays", "option-milestones",
  "option-availabilityLines", "option-assignments", "option-dividers",
  "option-minimap", "option-marker", "option-adoMarks",
  "option-palette", "palette-paired", "palette-set3",
  "option-blockLabel", "block-label-project", "block-label-assignment",
  "block-label-both", "block-label-none",
  "option-stackValue", "stack-value-fte", "stack-value-cost",
  "option-reset-view",
  "option-archived",
  "option-range", "option-step",
  "option-currency", "currency-USD", "currency-CHF", "currency-EUR",
  "option-sprints", "option-holidays-panel", "option-tags",
  "option-milestones-panel", "option-plan-file", "option-ado",
  "option-server-logs"
];

const MEASURE_MENU = `(function () {
  var menu = document.getElementById('options-menu');
  var rows = [].slice.call(menu.querySelectorAll('button.options__item'));
  var out = {};
  rows.forEach(function (btn) {
    var parent = btn.parentNode;
    out[btn.id] = {
      id: btn.id,
      text: btn.textContent.trim(),
      title: btn.title,
      disabled: btn.disabled,
      wrapperTitle: parent && parent.classList.contains('options__row') ? parent.title : null
    };
  });
  var start = document.getElementById('range-start');
  var end = document.getElementById('range-end');
  var step = document.getElementById('step-input');
  return {
    rows: out,
    ids: rows.map(function (btn) { return btn.id; }),
    startTitle: start ? start.title : null,
    endTitle: end ? end.title : null,
    stepTitle: step ? step.title : null
  };
})()`;

async function startApp() {
  const dir = tempDir();
  const store = createStore(path.join(dir, "plan.json"));
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return "http://127.0.0.1:" + server.address().port;
}

async function openMenu(browser) {
  await browser.evaluate("(function () { document.getElementById('options-btn').click(); return true; })()");
  await until(browser, "!document.getElementById('options-menu').hidden", "the Settings menu did not open");
}

test("Settings names the glyph and menu, and every row wears its tooltip on both pages", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, base, 1400, 900, ".blk");

    const chrome = await browser.evaluate(`(function () {
      var btn = document.getElementById('options-btn');
      var menu = document.getElementById('options-menu');
      return {
        aria: btn.getAttribute('aria-label'),
        title: btn.title,
        glyph: btn.textContent.trim(),
        menuAria: menu.getAttribute('aria-label')
      };
    })()`);
    assert.equal(chrome.aria, "Settings", "the glyph is not named Settings");
    assert.equal(chrome.title, "Settings", "the glyph's native tooltip is not Settings");
    assert.equal(chrome.glyph, "\u2026", "the glyph lost its ellipsis");
    assert.equal(chrome.menuAria, "Settings", "the menu is not named Settings");

    await openMenu(browser);
    const plan = await browser.evaluate(MEASURE_MENU);
    assert.deepEqual(plan.ids, MENU_IDS, "the Settings menu's rows changed");
    for (const id of plan.ids) {
      const row = plan.rows[id];
      assert.ok(typeof row.title === "string" && row.title.trim().length > 0,
        id + " has no tooltip on the Plan page");
      assert.equal(row.title.includes(REPORT_ONLY_TIP_SUFFIX), false,
        id + " carries the report-only note on the Plan page");
      assert.equal(row.disabled, false, id + " is disabled on the Plan page");
      assert.equal(row.wrapperTitle, null, id + " gained a wrapper on the Plan page");
    }
    // The approved copy comes from the one rule, not a second copy in the page.
    assert.equal(plan.rows["option-weekends"].title, OPTION_TIPS.weekends);
    assert.equal(plan.rows["option-holidays"].title, OPTION_TIPS.holidays);
    assert.equal(plan.rows["option-holidays-panel"].title, OPTION_TIPS["holidays-panel"]);
    assert.equal(plan.rows["option-milestones"].title, OPTION_TIPS.milestones);
    assert.equal(plan.rows["option-milestones-panel"].title, OPTION_TIPS["milestones-panel"]);
    assert.equal(plan.rows["option-palette"].title, OPTION_TIPS.palette);
    assert.equal(plan.rows["palette-paired"].title, OPTION_TIPS.paired);
    assert.equal(plan.rows["palette-set3"].title, OPTION_TIPS.set3);
    assert.equal(plan.rows["option-blockLabel"].title, OPTION_TIPS.blockLabel);
    assert.equal(plan.rows["block-label-project"].title, OPTION_TIPS.project);
    assert.equal(plan.rows["block-label-assignment"].title, OPTION_TIPS.assignment);
    assert.equal(plan.rows["block-label-both"].title, OPTION_TIPS.both);
    assert.equal(plan.rows["block-label-none"].title, OPTION_TIPS.none);
    assert.equal(plan.rows["option-stackValue"].title, OPTION_TIPS.stackValue);
    assert.equal(plan.rows["stack-value-fte"].title, OPTION_TIPS.fte);
    assert.equal(plan.rows["stack-value-cost"].title, OPTION_TIPS.cost);
    assert.equal(plan.rows["option-currency"].title, OPTION_TIPS.currency);
    assert.equal(plan.rows["currency-USD"].title, OPTION_TIPS.USD);
    assert.equal(plan.rows["currency-CHF"].title, OPTION_TIPS.CHF);
    assert.equal(plan.rows["currency-EUR"].title, OPTION_TIPS.EUR);
    assert.equal(plan.rows["option-reset-view"].title, OPTION_TIPS["reset-view"]);
    assert.equal(plan.rows["option-archived"].title, OPTION_TIPS.archived);
    assert.equal(plan.rows["option-sprints"].title, OPTION_TIPS.sprints);
    assert.equal(plan.rows["option-tags"].title, OPTION_TIPS.tags);
    assert.equal(plan.rows["option-plan-file"].title, OPTION_TIPS["plan-file"]);
    assert.equal(plan.rows["option-ado"].title, OPTION_TIPS.ado);
    assert.equal(plan.rows["option-server-logs"].title, OPTION_TIPS["server-logs"]);
    assert.equal(plan.startTitle, OPTION_TIPS["range-start"]);
    assert.equal(plan.endTitle, OPTION_TIPS["range-end"]);
    assert.equal(plan.stepTitle, OPTION_TIPS.step);

    // Disclosures still open one at a time, and Escape still closes the menu
    // and returns focus to the glyph.
    await browser.evaluate("(function () { document.getElementById('option-palette').click(); return true; })()");
    await until(browser, "document.getElementById('option-palette').getAttribute('aria-expanded') === 'true'",
      "the Colour palette disclosure did not open");
    await browser.evaluate("(function () { document.getElementById('option-blockLabel').click(); return true; })()");
    await until(browser,
      "document.getElementById('option-blockLabel').getAttribute('aria-expanded') === 'true' && " +
      "document.getElementById('option-palette').getAttribute('aria-expanded') === 'false'",
      "the Block label disclosure did not replace the Colour palette one");
    await browser.evaluate("(function () { document.getElementById('range-start').focus(); return true; })()");
    await browser.send("Input.dispatchKeyEvent", {
      type: "keyDown", key: "Escape", code: "Escape",
      windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27
    });
    await browser.send("Input.dispatchKeyEvent", {
      type: "keyUp", key: "Escape", code: "Escape",
      windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27
    });
    await until(browser, "document.getElementById('options-menu').hidden", "Escape did not close the Settings menu");
    assert.equal(await browser.evaluate("document.activeElement === document.getElementById('options-btn')"), true,
      "Escape did not return focus to the Settings glyph");

    /* --- the same menu on a report ---------------------------------------- */
    await openApp(browser, base, 1400, 900, "#tl.is-report", "/report.html");
    await until(browser, "!!document.querySelector('.report__heading')", "the report never drew");
    await openMenu(browser);
    const report = await browser.evaluate(MEASURE_MENU);
    assert.deepEqual(report.ids, MENU_IDS, "the report menu's rows changed");

    const disabledTips = {
      weekends: OPTION_TIPS.weekends,
      holidays: OPTION_TIPS.holidays,
      availabilityLines: OPTION_TIPS.availabilityLines,
      assignments: OPTION_TIPS.assignments,
      dividers: OPTION_TIPS.dividers,
      minimap: OPTION_TIPS.minimap,
      marker: OPTION_TIPS.marker,
      adoMarks: OPTION_TIPS.adoMarks,
      blockLabel: OPTION_TIPS.blockLabel,
      stackValue: OPTION_TIPS.stackValue,
      "reset-view": OPTION_TIPS["reset-view"]
    };
    const disabledIds = reportDisabledOptionKeys().map(function (key) { return "option-" + key; });
    for (const key of reportDisabledOptionKeys()) {
      const id = "option-" + key;
      const row = report.rows[id];
      const expected = reportTip(disabledTips[key], true);
      assert.ok(expected.endsWith(REPORT_ONLY_TIP_SUFFIX), key + " expectation lacks the note");
      assert.equal(row.disabled, true, id + " is no longer disabled on a report");
      assert.equal(row.title, expected, id + " does not keep its explanation and Plan-page note");
      assert.equal(row.wrapperTitle, expected, id + " wrapper does not surface its disabled tooltip");
    }
    // The Block label and Stack value disclosures' own choices are covered by
    // their report notes.
    for (const id of ["block-label-project", "block-label-assignment", "block-label-both", "block-label-none"]) {
      const row = report.rows[id];
      assert.equal(row.title, reportTip(OPTION_TIPS[id.replace("block-label-", "")], true),
        id + " lacks the Plan-page note on a report");
      assert.equal(row.disabled, false, id + " changed its report-disabled state");
    }
    for (const id of ["stack-value-fte", "stack-value-cost"]) {
      const row = report.rows[id];
      assert.equal(row.title, reportTip(OPTION_TIPS[id.replace("stack-value-", "")], true),
        id + " lacks the Plan-page note on a report");
      assert.equal(row.disabled, false, id + " changed its report-disabled state");
    }
    // Every other row is live on a report and keeps its plain tip.
    const liveIds = report.ids.filter(function (id) {
      return disabledIds.indexOf(id) === -1 && id.indexOf("block-label-") !== 0 &&
        id.indexOf("stack-value-") !== 0;
    });
    for (const id of liveIds) {
      const row = report.rows[id];
      assert.equal(row.disabled, false, id + " should stay live on a report");
      assert.equal(row.title.includes(REPORT_ONLY_TIP_SUFFIX), false,
        id + " gained the Plan-page note though it is live on a report");
      assert.equal(row.wrapperTitle, null, id + " was wrapped though it is live on a report");
    }
    // Live rows on a report include the Milestones toggle and the Colour
    // palette choices, while the plan period and step fields stay plain too.
    assert.equal(report.rows["option-milestones"].title, OPTION_TIPS.milestones);
    assert.equal(report.rows["palette-paired"].title, OPTION_TIPS.paired);
    assert.equal(report.rows["option-range"].title, OPTION_TIPS.range);
    assert.equal(report.rows["option-step"].title, OPTION_TIPS.step);
    assert.equal(report.startTitle, OPTION_TIPS["range-start"]);
    assert.equal(report.endTitle, OPTION_TIPS["range-end"]);
    assert.equal(report.stepTitle, OPTION_TIPS.step);
  } finally {
    await browser.kill();
  }
});
