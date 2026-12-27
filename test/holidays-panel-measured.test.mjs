/*
 * The Holidays panel measured in a browser: a legacy plan carrying a duplicate
 * Location and a duplicate date still opens as the deterministic merge, the
 * panel refuses a duplicate date (including a full-versus-half clash) and a
 * duplicate Location with clear messages without touching the plan file, and a
 * valid save stores the merged, sorted list.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("holidays-panel-browser");
const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

function legacyPlan() {
  const plan = seedPlan();
  plan.holidays = [
    { location: "Switzerland", dates: [{ date: "2026-12-24", kind: "half" }] },
    { location: " switzerland ", dates: [
      { date: "2026-12-24", kind: "full" },
      { date: "2026-12-25", kind: "full" },
      { date: "2026-12-26", kind: "full" }
    ] }
  ];
  return plan;
}

async function startApp(plan) {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({}, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, planFile: planFile };
}

async function waitFiled(planFile, check, failure) {
  for (let i = 0; i < 120; i++) {
    const filed = JSON.parse(fs.readFileSync(planFile, "utf8"));
    if (check(filed)) return filed;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(failure);
}

async function openHolidaysPanel(browser) {
  await browser.evaluate("document.getElementById('options-btn').click(); true");
  await until(browser, "!document.getElementById('options-menu').hidden", "the Settings popover never opened");
  await browser.evaluate("document.getElementById('option-holidays-panel').click(); true");
  await until(browser, "!!document.querySelector('.panel--holidays .holiday-group')",
    "the Holidays panel never opened");
}

test("the Holidays panel shows a legacy merge, refuses duplicates and saves the merged list", { skip: SKIP }, async () => {
  const app = await startApp(legacyPlan());
  const before = fs.readFileSync(app.planFile, "utf8");
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await openHolidaysPanel(browser);
    const shown = await browser.evaluate(`(function () {
      return {
        locations: [].slice.call(document.querySelectorAll('.holiday-group__location')).map(function (i) { return i.value; }),
        dates: [].slice.call(document.querySelectorAll('.holiday-row input[type="date"]')).map(function (i) { return i.value; }),
        kinds: [].slice.call(document.querySelectorAll('.holiday-row')).map(function (row) {
          var checked = row.querySelector('input[type="radio"]:checked');
          return checked ? checked.value : null;
        })
      };
    })()`);
    assert.deepEqual(shown.locations, ["Switzerland"], "a duplicate Location was not merged on load");
    assert.deepEqual(shown.dates, ["2026-12-24", "2026-12-25", "2026-12-26"]);
    assert.deepEqual(shown.kinds, ["full", "full", "full"], "a conflicting half day did not merge to the full day");

    // Adding a second date on 2026-12-25 as a half day is refused before any
    // write, naming the full-versus-half conflict.
    await browser.evaluate(`(function () {
      document.querySelector('.panel--holidays .holiday__add').click();
      var rows = [].slice.call(document.querySelectorAll('.panel--holidays .holiday-row'));
      var row = rows[rows.length - 1];
      var date = row.querySelector('input[type="date"]');
      date.value = '2026-12-25';
      date.dispatchEvent(new Event('change', { bubbles: true }));
      row.querySelector('input[type="radio"][value="half"]').click();
      document.querySelector('.panel--holidays [data-save]').click();
      return true;
    })()`);
    await until(browser, `(function () {
      var error = document.querySelector('.panel--holidays .form__error');
      return !error.hidden && error.textContent.indexOf('2026-12-25') !== -1;
    })()`, "the duplicate full-versus-half date was not refused with a clear message");
    const dateError = await browser.evaluate("document.querySelector('.panel--holidays .form__error').textContent");
    assert.match(dateError, /Each holiday date can appear only once per Location/);
    assert.match(dateError, /cannot be both a full day and a half day for Switzerland/);
    assert.equal(fs.readFileSync(app.planFile, "utf8"), before, "a refused date write touched the plan file");

    // Remove the extra row, add a duplicate Location (case and whitespace
    // included), and see the Location refusal name it without writing.
    await browser.evaluate(`(function () {
      var rows = [].slice.call(document.querySelectorAll('.panel--holidays .holiday-row'));
      var remove = rows[rows.length - 1].querySelector('.holiday__remove');
      remove.click();
      var foot = document.querySelector('.panel--holidays .panel__foot');
      foot.querySelector('.btn-ghost').click();
      var locations = [].slice.call(document.querySelectorAll('.panel--holidays .holiday-group__location'));
      var last = locations[locations.length - 1];
      last.value = ' switzerland ';
      last.dispatchEvent(new Event('input', { bubbles: true }));
      var groups = [].slice.call(document.querySelectorAll('.panel--holidays .holiday-group'));
      var date = groups[groups.length - 1].querySelector('input[type="date"]');
      date.value = '2027-01-02';
      date.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('.panel--holidays [data-save]').click();
      return true;
    })()`);
    await until(browser, `(function () {
      var error = document.querySelector('.panel--holidays .form__error');
      return !error.hidden && error.textContent.indexOf('can appear only once') !== -1;
    })()`, "the duplicate Location was not refused with a clear message");
    const locationError = await browser.evaluate("document.querySelector('.panel--holidays .form__error').textContent");
    assert.match(locationError, /Each holiday Location can appear only once: "switzerland" is already another card\./);
    assert.equal(fs.readFileSync(app.planFile, "utf8"), before, "a refused Location write touched the plan file");

    // Drop the duplicate card, add one new date and save: the write stores the
    // merged list in the file, so the legacy duplicates are gone for good.
    await browser.evaluate(`(function () {
      var groups = [].slice.call(document.querySelectorAll('.panel--holidays .holiday-group'));
      var last = groups[groups.length - 1];
      last.querySelector('.holiday__remove').click();
      document.querySelector('.panel--holidays .holiday__add').click();
      var rows = [].slice.call(document.querySelectorAll('.panel--holidays .holiday-row'));
      var date = rows[rows.length - 1].querySelector('input[type="date"]');
      date.value = '2026-12-27';
      date.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('.panel--holidays [data-save]').click();
      return true;
    })()`);
    const filed = await waitFiled(app.planFile, (plan) =>
      plan.holidays && plan.holidays.length === 1 && plan.holidays[0].dates.length === 4,
      "the valid save never landed in the plan file");
    assert.deepEqual(filed.holidays, [
      { location: "Switzerland", dates: [
        { date: "2026-12-24", kind: "full" },
        { date: "2026-12-25", kind: "full" },
        { date: "2026-12-26", kind: "full" },
        { date: "2026-12-27", kind: "full" }
      ] }
    ]);
    const groups = await browser.evaluate("document.querySelectorAll('.panel--holidays .holiday-group').length");
    assert.equal(groups, 1, "the panel did not redraw the single merged card");
  } finally {
    await browser.kill();
  }
});
