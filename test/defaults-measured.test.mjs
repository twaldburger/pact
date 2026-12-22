/*
 * The view defaults measured in a browser: a fresh session opens with
 * Availability lines off, Block label Both, and both the Projects and People
 * sorts on Name ascending, so the rail and rows read alphabetically rather
 * than in plan order. Changing those settings and pressing Reset view writes
 * the defaults back to the config and the page reflects them again.
 *
 * The browser comes from `test-support/browser.mjs`, which skips - saying
 * which piece is missing, never passing on nothing - where the machine has no
 * Chrome or Chromium, or a Node without a WebSocket client.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { VIEW_DEFAULTS } from "../public/lib/view.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("defaults-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-03-31" },
    step: 10,
    people: [
      { id: "zoe", name: "Zoe Brand", availability: 100, location: "Berlin", tags: [], note: "" },
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "zebra", name: "Zebra", colour: 1, tags: [], notes: "" },
      { id: "atlas", name: "Atlas", colour: 0, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a-anna", projectId: "atlas", personId: "anna",
        start: "2026-01-01", end: "2026-03-31", share: 100,
        name: "Alpha work", tags: [], note: "" },
      { id: "a-zoe", projectId: "zebra", personId: "zoe",
        start: "2026-01-01", end: "2026-03-31", share: 50,
        name: "Zeta work", tags: [], note: "" }
    ],
    holidays: [],
    milestones: []
  };
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, configFile: configFile };
}

async function clickPage(browser, selector) {
  const clicked = await browser.evaluate(`(function () {
    var el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.click();
    return true;
  })()`);
  assert.equal(clicked, true, "nothing matched " + selector);
}

async function settle(browser) {
  await browser.evaluate(
    "new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { resolve(true); }); }); })"
  );
}

async function waitConfig(check, failure, file) {
  for (let i = 0; i < 80; i++) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (check(raw)) return raw;
    } catch (_) { /* not written yet */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(failure);
}

const MEASURE = `(function () {
  var anna = document.querySelector('.blk[data-assignment="a-anna"] .blk__tag');
  return {
    ceilings: document.querySelectorAll('.ceiling').length,
    projects: [].slice.call(document.querySelectorAll('.stack__item[data-project] .stack__name'))
      .map(function (n) { return n.textContent.trim(); }),
    people: [].slice.call(document.querySelectorAll('.rowhead .rowhead__name'))
      .map(function (n) { return n.textContent.trim(); }),
    projectsSort: document.querySelector('.stack__head .sort__btn').getAttribute('aria-label'),
    peopleSort: document.querySelector('.tl__corner .sort__btn').getAttribute('aria-label'),
    blockLabel: document.querySelector('#option-blockLabel .options__item-detail').textContent,
    annaLabel: anna ? anna.textContent : null
  };
})()`;

function assertDefaults(state, where) {
  assert.equal(state.ceilings, 0, where + ": availability lines should be off");
  assert.deepEqual(state.projects, ["Atlas", "Zebra"], where + ": projects should sort by Name ascending");
  assert.deepEqual(state.people, ["Anna Meier", "Zoe Brand"], where + ": people should sort by Name ascending");
  assert.equal(state.projectsSort, "Sort projects, by Name ascending", where + ": projects sort control");
  assert.equal(state.peopleSort, "Sort people, by Name ascending", where + ": people sort control");
  assert.equal(state.blockLabel, "Both", where + ": Block label detail");
  assert.ok(state.annaLabel && state.annaLabel.startsWith("Alpha work \u00b7 Atlas"),
    where + ": block label should name Assignment and Project, got " + JSON.stringify(state.annaLabel));
}

test("a fresh session and Reset view show the app defaults", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, '.blk[data-assignment="a-anna"]');
    await settle(browser);

    const fresh = await browser.evaluate(MEASURE);
    assertDefaults(fresh, "fresh session");

    // Change every default through the page: turn Availability lines on,
    // choose Project name and pick different sort keys for both lists.
    await clickPage(browser, "#options-btn");
    await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu never opened");
    await clickPage(browser, "#option-availabilityLines");
    await until(browser, "document.querySelectorAll('.ceiling').length === 2",
      "Availability lines never turned on");
    await clickPage(browser, "#option-blockLabel");
    await until(browser, "document.getElementById('option-blockLabel').getAttribute('aria-expanded') === 'true'",
      "the Block label disclosure never opened");
    await clickPage(browser, "#block-label-project");
    await until(browser,
      "document.querySelector('#option-blockLabel .options__item-detail').textContent === 'Project name'",
      "the Block label never changed to Project name");
    await clickPage(browser, "#options-btn");
    await until(browser, "document.getElementById('options-menu').hidden", "the Options menu never closed");

    await clickPage(browser, ".stack__head .sort__btn");
    await until(browser, "document.querySelectorAll('.sort__menu:not([hidden])').length === 1",
      "the Projects sort menu never opened");
    const choseProjectSort = await browser.evaluate(`(function () {
      var menu = document.querySelector('.sort__menu:not([hidden])');
      var item = [].slice.call(menu.querySelectorAll('.sort__item')).find(function (entry) {
        return entry.textContent.trim() === "Total assigned FTE";
      });
      if (!item) return false;
      item.click();
      return true;
    })()`);
    assert.equal(choseProjectSort, true, "no Total assigned FTE sort item");
    await waitConfig((raw) => raw.view && raw.view.sort &&
      raw.view.sort.projects && raw.view.sort.projects.key === "fte",
      "the projects sort change was never stored", app.configFile);

    await clickPage(browser, ".tl__corner .sort__btn");
    await until(browser, "document.querySelectorAll('.sort__menu:not([hidden])').length === 1",
      "the People sort menu never opened");
    const chosePeopleSort = await browser.evaluate(`(function () {
      var menu = document.querySelector('.sort__menu:not([hidden])');
      var item = [].slice.call(menu.querySelectorAll('.sort__item')).find(function (entry) {
        return entry.textContent.trim() === "Location";
      });
      if (!item) return false;
      item.click();
      return true;
    })()`);
    assert.equal(chosePeopleSort, true, "no Location sort item");
    await waitConfig((raw) => raw.view && raw.view.sort &&
      raw.view.sort.people && raw.view.sort.people.key === "location",
      "the people sort change was never stored", app.configFile);

    // Reset view writes the defaults whole and the page reflects them.
    await clickPage(browser, "#options-btn");
    await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu never reopened");
    await clickPage(browser, "#option-reset-view");
    const written = await waitConfig((raw) => raw.view &&
      JSON.stringify(raw.view) === JSON.stringify(VIEW_DEFAULTS),
      "Reset view never wrote the default view", app.configFile);
    assert.deepEqual(written.view, VIEW_DEFAULTS);
    await settle(browser);

    const reset = await browser.evaluate(MEASURE);
    assertDefaults(reset, "after Reset view");
  } finally {
    await browser.kill();
  }
});
