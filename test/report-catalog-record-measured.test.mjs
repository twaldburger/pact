/*
 * The Tag catalog measured in a browser: By tag keeps its all-level counts
 * table and hides the Level switch, while By record defaults to People and
 * draws only the active level's table card with its own subtitle, chooser and
 * shared tag selection. The Level switch is remembered across Rows and reload,
 * Reset view returns it to People, toggling one level leaves the other levels'
 * selections alone, the chooser narrows whole records and keeps all their tags,
 * the clear empty states name the active level, and both switches fit a laptop
 * without moving the content or pushing the page sideways.
 *
 * The launch, the page and the waiting live in `test-support/browser.mjs`, so a
 * machine with no Chrome or Chromium skips, saying which piece is missing.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("report-catalog-record-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function fixturePlan() {
  const peopleWeighted = ["skill:Frontend:60", "skill:Backend:40"];
  const projectWeighted = ["api:Identity:60", "api:EVE:40"];
  const assignmentWeighted = ["function:Build:60", "function:Test:40"];
  return {
    range: { start: "2026-01-01", end: "2026-02-28" },
    step: 10,
    people: [
      { id: "ben", name: "Ben Okafor", availability: 100, location: "Berlin", tags: [], note: "" },
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin",
        tags: peopleWeighted.concat(["team:Core"]), note: "" },
      { id: "cleo", name: "Cleo Sato", availability: 100, location: "Berlin", archived: true,
        tags: ["team:Old:100"], note: "" }
    ],
    projects: [
      { id: "solo", name: "Solo", colour: 0, tags: [], notes: "" },
      { id: "atlas", name: "Atlas", colour: 1, tags: projectWeighted.concat(["Review"]), notes: "" },
      { id: "oldp", name: "Old Project", colour: 2, archived: true, tags: ["api:Old:100"], notes: "" },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: ["Absence"], notes: "" }
    ],
    assignments: [
      { id: "a2", projectId: "solo", personId: "ben", name: "Second job",
        start: "2026-01-01", end: "2026-02-28", share: 25, tags: [], note: "" },
      { id: "a1", projectId: "atlas", personId: "anna", name: "",
        start: "2026-01-01", end: "2026-02-28", share: 50,
        tags: assignmentWeighted.concat(["phase:Delivery"]), note: "" },
      { id: "a3", projectId: "leave", personId: "anna", name: "Time off",
        start: "2026-01-05", end: "2026-01-09", share: 100, tags: ["Absence"], note: "" },
      { id: "a4", projectId: "oldp", personId: "cleo", name: "Old work",
        start: "2026-01-01", end: "2026-02-28", share: 100, tags: ["function:Old:100"], note: "" }
    ],
    holidays: [],
    milestones: [],
    tagColours: {
      colours: {
        "api:Identity": 2, "api:EVE": 1, "skill:Frontend": 3,
        "skill:Backend": 4, "team:Core": 5, "function:Build": 6
      }
    }
  };
}

async function startApp(view) {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: view || { reportView: "tags-catalog", reportZoom: "month" }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    configFile: configFile,
    planFile: planFile
  };
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
async function waitNode(check, failure, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try { if (await check()) return; } catch (_) { /* not yet */ }
    await sleep(100);
  }
  throw new Error(failure);
}
async function click(browser, selector) {
  const ok = await browser.evaluate(`(function () {
    var el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.click();
    return true;
  })()`);
  assert.equal(ok, true, "nothing matched " + selector);
}
async function clickNav(browser, label) {
  const ok = await browser.evaluate(`(function () {
    var item = [].slice.call(document.querySelectorAll('.report-nav__item')).find(function (entry) {
      return entry.querySelector('.stack__name').textContent.trim() === ${JSON.stringify(label)};
    });
    if (!item) return false;
    item.click();
    return true;
  })()`);
  assert.equal(ok, true, "no report rail entry " + label);
}
async function clickChip(browser, row, text) {
  const ok = await browser.evaluate(`(function () {
    var chips = [].slice.call(document.querySelectorAll(${JSON.stringify(row)} + " .report-tag--choice"));
    var chip = chips.find(function (c) { return c.textContent.trim() === ${JSON.stringify(text)}; });
    if (!chip) return false;
    chip.click();
    return true;
  })()`);
  assert.equal(ok, true, "no chip " + text + " in " + row);
}

const CATALOG_READ = `(function () {
  function rect(el) {
    var r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }
  var sub = document.querySelector('.report__sub');
  var range = document.createRange();
  range.selectNodeContents(sub);
  var tops = [];
  [].slice.call(range.getClientRects()).forEach(function (r) {
    if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) tops.push(r.top);
  });
  var section = document.querySelector('.report__section');
  var controls = document.querySelector('.report-tagcontrols');
  var heading = document.querySelector('.report__heading');
  var chooser = document.querySelector('.report-taghead');
  var table = document.querySelector('.report-table--catalog');
  var cards = [].slice.call(document.querySelectorAll('.report-recordcard'));
  function group(label) {
    var g = document.querySelector('.report-mode[aria-label="' + label + '"]');
    if (!g) return null;
    return {
      rect: rect(g),
      labels: [].slice.call(g.querySelectorAll('.report-mode__btn')).map(function (b) { return b.textContent.trim(); }),
      pressed: [].slice.call(g.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); })
    };
  }
  function chips(rowSel) {
    return [].slice.call(document.querySelectorAll(rowSel + ' .report-tag--choice')).map(function (c) {
      return { text: c.textContent.trim(), state: c.getAttribute('data-state') };
    });
  }
  return {
    heading: heading.textContent.trim(),
    sub: {
      text: sub.textContent,
      lines: tops.length,
      height: sub.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(sub).lineHeight),
      scrollHeight: sub.scrollHeight,
      clientHeight: sub.clientHeight
    },
    controls: controls ? rect(controls) : null,
    headingRect: rect(heading),
    sectionRight: section.getBoundingClientRect().right,
    chooserRect: chooser ? rect(chooser) : null,
    tableRect: table ? rect(table) : null,
    cardTop: cards.length ? rect(cards[0]).top : null,
    docScrollWidth: document.documentElement.scrollWidth,
    docClientWidth: document.documentElement.clientWidth,
    note: (document.querySelector('.report__note') || {}).textContent || "",
    rows: group("Rows"),
    level: group("Level"),
    keys: chips('.report-tags--keys'),
    tags: chips('.report-tags--tags'),
    chooserChipColours: [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice')).reduce(function (out, chip) {
      if (chip.getAttribute('aria-label')) return out;
      var swatch = chip.querySelector('.report-tag__swatch');
      if (swatch) out[chip.textContent.trim()] = getComputedStyle(swatch).backgroundColor;
      return out;
    }, {}),
    table: table ? {
      heads: [].slice.call(table.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
      rows: [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
        return [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; });
      })
    } : null,
    cards: cards.map(function (card) {
      var table = card.querySelector('.report-table');
      return {
        title: card.querySelector('.report-card__key').textContent,
        heads: [].slice.call(table.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
        rows: [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
          return [].slice.call(tr.querySelectorAll('td')).map(function (td) {
            var none = td.querySelector('.report-tag--none');
            var quiet = td.querySelector('.report-table__quiet');
            var chips = [].slice.call(td.querySelectorAll('.report-tag')).filter(function (chip) {
              return !chip.classList.contains('report-tag--none');
            }).map(function (chip) {
              var swatch = chip.querySelector('.report-tag__swatch');
              return {
                text: chip.textContent.trim(),
                title: chip.title,
                swatch: swatch ? getComputedStyle(swatch).backgroundColor : null
              };
            });
            return {
              text: td.textContent.trim(),
              none: !!none,
              quiet: quiet ? quiet.textContent.trim() : null,
              chips: chips
            };
          });
        })
      };
    })
  };
})()`;

async function readCatalog(browser) {
  return browser.evaluate(CATALOG_READ);
}

function assertSteadySubtitle(seen, where) {
  assert.ok(seen.sub.lines >= 1 && seen.sub.lines <= 2,
    where + " wraps to " + seen.sub.lines + " rows: " + seen.sub.text);
  assert.ok(seen.sub.scrollHeight <= seen.sub.clientHeight + 2, where + " overflows its reserved two rows");
  assert.ok(Math.abs(seen.sub.height - seen.sub.lineHeight * 2) <= 0.6,
    where + " does not reserve two rows: " + seen.sub.height + " vs " + seen.sub.lineHeight * 2);
}

function assertHeaderControls(seen, where) {
  assert.ok(seen.controls, where + ": no catalog controls");
  assert.ok(Math.abs(seen.controls.top - seen.headingRect.top) <= 1,
    where + ": catalog controls are not top-aligned with the title");
  assert.ok(Math.abs(seen.controls.right - seen.sectionRight) <= 2,
    where + ": catalog controls are not right-aligned with the content edge");
  assert.ok(seen.controls.left >= seen.headingRect.right - 1, where + ": catalog controls overlap the title");
  assert.ok(seen.docScrollWidth <= seen.docClientWidth + 1,
    where + ": the page gained horizontal overflow");
}

async function waitRecordLevel(browser, level, title) {
  await click(browser, '.report-mode__btn[data-catalog-level="' + level + '"]');
  await until(browser, `(function () {
    var card = document.querySelector('.report-card__key');
    var btn = document.querySelector('.report-mode__btn[data-catalog-level=' + ${JSON.stringify(level)} + ']');
    return !!card && card.textContent.trim() === ${JSON.stringify(title)} &&
      !!btn && btn.getAttribute('aria-pressed') === 'true' &&
      document.querySelectorAll('.report-recordcard').length === 1;
  })()`, level + " never drew the single " + title + " card");
}

test("the Tag catalog hides Level in By tag, defaults By record to People, and persists across Rows", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1280, 720, ".report-table--catalog", "/report.html");
    const tagMode = await readCatalog(browser);
    assert.equal(tagMode.heading, "Tag catalog");
    assert.deepEqual(tagMode.rows.labels, ["By tag", "By record"]);
    assert.deepEqual(tagMode.rows.pressed, ["true", "false"]);
    assert.equal(tagMode.level, null, "the Level switch drew in By tag");
    assert.ok(Math.abs(tagMode.controls.width - tagMode.rows.rect.width) <= 1,
      "By tag left an empty gap where the Level switch would be");
    assertHeaderControls(tagMode, "By tag");
    assert.match(tagMode.sub.text, /One row per tag in use/);
    assertSteadySubtitle(tagMode, "By tag");
    assert.equal(tagMode.note, "Absences are left out.");
    assert.deepEqual(tagMode.table.heads, ["Tag", "People", "Projects", "Assignments"]);
    assert.deepEqual(tagMode.keys.map((c) => c.text), ["All", "api", "function", "phase", "skill", "team"]);
    assert.ok(tagMode.tags.some((c) => c.text === "Review"), "By tag chooser lost Project tags");
    assert.ok(tagMode.tags.some((c) => c.text === "phase:Delivery"), "By tag chooser lost Assignment tags");
    assert.ok(tagMode.tags.some((c) => c.text === "team:Core"), "By tag chooser lost People tags");
    assert.equal(tagMode.tags.some((c) => c.text === "Absence"), false);

    await click(browser, '.report-mode__btn[data-catalog-mode="record"]');
    await until(browser, "document.querySelectorAll('.report-recordcard').length === 1", "By record never drew one card");
    const people = await readCatalog(browser);
    assert.deepEqual(people.rows.pressed, ["false", "true"]);
    assert.deepEqual(people.level.labels, ["People", "Projects", "Assignments"]);
    assert.deepEqual(people.level.pressed, ["true", "false", "false"]);
    assert.ok(people.level.rect.right <= people.rows.rect.left - 1, "Level is not left of Rows");
    assertHeaderControls(people, "By record People");
    assert.match(people.sub.text, /One table for People, one row per person listing every tag they carry/);
    assertSteadySubtitle(people, "By record People");
    assert.ok(Math.abs(people.sub.height - tagMode.sub.height) <= 0.5,
      "the subtitle height moved between catalog Rows");
    assert.ok(Math.abs(people.chooserRect.top - tagMode.chooserRect.top) <= 0.5 &&
      Math.abs(people.chooserRect.height - tagMode.chooserRect.height) <= 0.5,
      "the chooser moved or resized between catalog Rows");
    assert.deepEqual(people.cards.map((c) => c.title), ["People"]);
    assert.deepEqual(people.cards[0].heads, ["Person", "Tags"]);
    assert.deepEqual(people.cards[0].rows.map((r) => r[0].text), ["Anna Meier", "Ben Okafor"]);
    assert.equal(people.cards[0].rows[1][1].none, true);
    // People's chooser offers only People keys and tags.
    assert.deepEqual(people.keys.map((c) => c.text), ["All", "skill", "team"]);
    assert.deepEqual(people.tags.map((c) => c.text), [
      "All", "skill:Backend", "skill:Frontend", "team:Core"
    ]);
    assert.equal(people.tags.some((c) => /api|Review|phase|function/.test(c.text)), false,
      "the People chooser offered another level's tags");
    // Anna's People chips keep stored weights, identity colour and tooltip.
    const annaChips = people.cards[0].rows[0][1].chips;
    assert.deepEqual(annaChips.map((c) => c.text), [
      "skill:Backend:40", "skill:Frontend:60", "team:Core"
    ]);
    annaChips.forEach((chip) => assert.equal(chip.title, chip.text, chip.text + " has no tooltip"));
    assert.equal(annaChips[0].swatch, people.chooserChipColours["skill:Backend"]);

    // Switching level to Projects draws that level's single card and chooser.
    await waitRecordLevel(browser, "projects", "Projects");
    const projects = await readCatalog(browser);
    assert.equal(projects.cards.length, 1);
    assert.deepEqual(projects.cards[0].heads, ["Project", "Tags"]);
    assert.deepEqual(projects.cards[0].rows.map((r) => r[0].text), ["Atlas", "Solo"]);
    assert.match(projects.sub.text, /One table for Projects, one row per project listing every tag it carries/);
    assertSteadySubtitle(projects, "By record Projects");
    assert.ok(Math.abs(projects.sub.height - people.sub.height) <= 0.5,
      "the subtitle height moved between levels");
    assert.ok(Math.abs(projects.chooserRect.top - people.chooserRect.top) <= 0.5 &&
      Math.abs(projects.chooserRect.height - people.chooserRect.height) <= 0.5,
      "the chooser moved between levels");
    assert.deepEqual(projects.keys.map((c) => c.text), ["All", "api"]);
    assert.deepEqual(projects.tags.map((c) => c.text), [
      "All", "api:EVE", "api:Identity", "Review"
    ]);
    // The Projects card still holds its weighted chips and identity colour.
    const atlasChips = projects.cards[0].rows[0][1].chips;
    assert.deepEqual(atlasChips.map((c) => c.text), [
      "api:EVE:40", "api:Identity:60", "Review"
    ]);
    atlasChips.forEach((chip) => assert.equal(chip.title, chip.text));
    assert.equal(atlasChips[1].swatch, projects.chooserChipColours["api:Identity"]);

    // Assignments keeps view order and its Person and Project context.
    await waitRecordLevel(browser, "assignments", "Assignments");
    const assignments = await readCatalog(browser);
    assert.equal(assignments.cards.length, 1);
    assert.deepEqual(assignments.cards[0].heads, ["Assignment", "Person", "Project", "Tags"]);
    assert.deepEqual(assignments.cards[0].rows.map((r) => r[0].text), ["Second job", "an unnamed Assignment"]);
    assert.equal(assignments.cards[0].rows[1][0].quiet, "an unnamed Assignment");
    assert.equal(assignments.cards[0].rows[1][1].text, "Anna Meier");
    assert.equal(assignments.cards[0].rows[1][2].text, "Atlas");
    assert.match(assignments.sub.text, /One table for Assignments, one row per assignment with its Person and Project/);
    assertSteadySubtitle(assignments, "By record Assignments");
    assert.deepEqual(assignments.keys.map((c) => c.text), ["All", "function", "phase"]);
    assert.deepEqual(assignments.tags.map((c) => c.text), [
      "All", "function:Build", "function:Test", "phase:Delivery"
    ]);
    assert.equal(JSON.stringify(assignments.cards).includes("Absence"), false);

    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportCatalogMode === "record" &&
        raw.view.reportCatalogLevel === "assignments";
    }, "the catalog Rows and Level were not stored as view settings");

    // A reload resumes Assignments in By record with one card.
    await openApp(browser, app.base, 1280, 720, ".report-recordcards", "/report.html");
    const reloaded = await readCatalog(browser);
    assert.deepEqual(reloaded.cards.map((c) => c.title), ["Assignments"]);
    assert.deepEqual(reloaded.level.pressed, ["false", "false", "true"]);
    assert.deepEqual(reloaded.rows.pressed, ["false", "true"]);

    // Switching Rows to By tag hides Level again and keeps the stored level.
    await click(browser, '.report-mode__btn[data-catalog-mode="tag"]');
    await until(browser, "!!document.querySelector('.report-table--catalog')", "By tag never returned");
    const backToTag = await readCatalog(browser);
    assert.equal(backToTag.level, null, "the Level switch stayed visible in By tag");
    assert.deepEqual(backToTag.table.heads, ["Tag", "People", "Projects", "Assignments"]);
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportCatalogMode === "tag" &&
        raw.view.reportCatalogLevel === "assignments";
    }, "switching Rows did not keep the stored level");
    // Switching back to By record still draws Assignments.
    await click(browser, '.report-mode__btn[data-catalog-mode="record"]');
    await until(browser, "document.querySelectorAll('.report-recordcard').length === 1 && " +
      "document.querySelector('.report-card__key').textContent.trim() === 'Assignments'",
    "By record never resumed Assignments");

    // Reset view is the Plan page's own action and returns both catalog
    // settings to their defaults: By tag and People, with the Level switch
    // hiding in By tag.
    await openApp(browser, app.base, 1280, 720, "#options-btn", "/");
    await click(browser, "#options-btn");
    await until(browser, "!!document.getElementById('option-reset-view')", "Reset view never opened");
    await click(browser, "#option-reset-view");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportCatalogMode === "tag" &&
        raw.view.reportCatalogLevel === "people";
    }, "Reset view did not restore the catalog defaults");
    await openApp(browser, app.base, 1280, 720, ".report-nav__item", "/report.html");
    await clickNav(browser, "Tag catalog");
    await until(browser, "!!document.querySelector('.report-table--catalog')", "Tag catalog never reopened");
    assert.equal((await readCatalog(browser)).level, null);
    await click(browser, '.report-mode__btn[data-catalog-mode="record"]');
    await until(browser, "document.querySelectorAll('.report-recordcard').length === 1", "By record never redrew after reset");
    const reset = await readCatalog(browser);
    assert.deepEqual(reset.cards.map((c) => c.title), ["People"]);
    assert.deepEqual(reset.level.pressed, ["true", "false", "false"]);
  } finally {
    await browser.kill();
  }
});

test("the Tag catalog's By record choice is shared per level, isolated across levels and reports", { skip: SKIP }, async () => {
  const app = await startApp({ reportView: "tags-catalog", reportZoom: "month", reportCatalogMode: "record" });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-recordcards", "/report.html");
    const initial = await readCatalog(browser);
    assert.deepEqual(initial.cards.map((c) => c.title), ["People"]);
    assert.equal(initial.cards[0].rows.length, 2, "all People tags selected does not show every Person");

    // Unticking People's team:Core writes only that People tag off, dropping
    // the untagged Person through the allow-list filter.
    await clickChip(browser, ".report-tags--tags", "team:Core");
    await until(browser, `(function () {
      var card = document.querySelector('.report-recordcard');
      var chip = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'))
        .find(function (c) { return c.textContent.trim() === 'team:Core'; });
      return !!card && !!chip && chip.getAttribute('data-state') === 'off' &&
        card.querySelectorAll('tbody tr').length === 1;
    })()`, "unticking team:Core never narrowed the People card");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && Array.isArray(raw.tagSplit.off) &&
        raw.tagSplit.off.join(",") === "team:Core";
    }, "the People tag was not stored in tagSplit.off");

    // Switching to Projects leaves that level's own selection untouched.
    await waitRecordLevel(browser, "projects", "Projects");
    const projects = await readCatalog(browser);
    assert.ok(projects.tags.slice(1).every((c) => c.state === "on"),
      "a People tag tick disturbed the Projects selection");
    assert.equal(projects.cards[0].rows.length, 2);

    // Ticking Review off in Projects keeps the People off entry standing.
    await clickChip(browser, ".report-tags--tags", "Review");
    await until(browser, `(function () {
      var card = document.querySelector('.report-recordcard');
      return !!card && card.querySelectorAll('tbody tr').length === 1 &&
        card.querySelector('tbody tr td').textContent.trim() === 'Atlas';
    })()`, "unticking Review never narrowed the Projects card");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && raw.tagSplit.off.slice().sort().join(",") === "Review,team:Core";
    }, "the Projects tick did not preserve the People off entry");

    // Projects chooser shows Review off; Assignments still starts all on.
    await waitRecordLevel(browser, "assignments", "Assignments");
    const assignments = await readCatalog(browser);
    assert.ok(assignments.tags.slice(1).every((c) => c.state === "on"),
      "another level's tick disturbed the Assignments selection");
    assert.equal(assignments.cards[0].rows.length, 2);
    await clickChip(browser, ".report-tags--tags", "phase:Delivery");
    await until(browser, `(function () {
      var card = document.querySelector('.report-recordcard');
      return !!card && card.querySelectorAll('tbody tr').length === 1 &&
        card.querySelector('tbody tr td').textContent.trim() === 'an unnamed Assignment';
    })()`, "unticking phase:Delivery never narrowed the Assignments card");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && raw.tagSplit.off.slice().sort().join(",") === "Review,phase:Delivery,team:Core";
    }, "the Assignments tick did not preserve the other levels' off entries");

    // Back at People, its own tag is still off and only Anna remains; switching
    // to By tag counts keeps all three levels' selections as they stand.
    await waitRecordLevel(browser, "people", "People");
    const peopleAgain = await readCatalog(browser);
    const teamChip = peopleAgain.tags.find((c) => c.text === "team:Core");
    assert.equal(teamChip.state, "off", "the People tag did not stay off");
    assert.equal(peopleAgain.cards[0].rows.length, 1);
    await click(browser, '.report-mode__btn[data-catalog-mode="tag"]');
    await until(browser, "!!document.querySelector('.report-table--catalog')", "By tag never drew");
    const counts = await readCatalog(browser);
    assert.equal(counts.level, null);
    assert.ok(counts.tags.some((c) => c.text === "Review" && c.state === "off"));
    assert.ok(counts.tags.some((c) => c.text === "team:Core" && c.state === "off"));
    assert.ok(counts.tags.some((c) => c.text === "phase:Delivery" && c.state === "off"));

    // The same stored People and Project choices are what other reports read.
    await clickNav(browser, "By person");
    await until(browser, "!!document.querySelector('.report-persontable')", "By person never drew");
    const byPerson = await readCatalog(browser);
    const personTeam = byPerson.tags.find((c) => c.text === "team:Core");
    assert.equal(personTeam.state, "off", "By person does not share the People-tag selection");
    await clickNav(browser, "By project");
    await until(browser, "!!document.querySelector('.report-projecttable')", "By project never drew");
    const byProject = await readCatalog(browser);
    const projectReview = byProject.tags.find((c) => c.text === "Review");
    assert.equal(projectReview.state, "off", "By project does not share the Project-tag selection");
  } finally {
    await browser.kill();
  }
});

test("the Tag catalog's By record chooser filters whole records and names the active level in empty states", { skip: SKIP }, async () => {
  const app = await startApp({ reportView: "tags-catalog", reportZoom: "month", reportCatalogMode: "record" });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-recordcards", "/report.html");
    const initial = await readCatalog(browser);
    const chooserHeight = initial.chooserRect.height;

    // Clearing every People tag is the none-selected state named for People.
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'Nothing is selected yet - tick the tags the people should match.';
    })`, "clearing every People tag never drew the People none-selected state");
    const cleared = await readCatalog(browser);
    assert.equal(cleared.cards.length, 0, "record cards drew with nothing selected");
    assert.equal(cleared.table, null);
    assert.ok(cleared.chooserRect, "the chooser disappeared with nothing selected");
    assert.ok(Math.abs(cleared.chooserRect.height - chooserHeight) <= 0.5, "the chooser height moved on clearing");

    // One selected People tag keeps only People carrying it, and the matching
    // Person still lists every tag they carry.
    await clickChip(browser, ".report-tags--tags", "team:Core");
    await until(browser, `(function () {
      var card = document.querySelector('.report-recordcard');
      if (!card) return false;
      var names = [].slice.call(card.querySelectorAll('tbody tr td:first-child')).map(function (td) { return td.textContent; });
      return names.join(',') === 'Anna Meier';
    })()`, "selecting team:Core never narrowed the People card");
    const oneTag = await readCatalog(browser);
    assert.deepEqual(oneTag.cards[0].rows[0][1].chips.map((c) => c.text), [
      "skill:Backend:40", "skill:Frontend:60", "team:Core"
    ], "a matching Person dropped their other tags");

    // The same clear states name Projects and Assignments when those levels
    // are active.
    await waitRecordLevel(browser, "projects", "Projects");
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'Nothing is selected yet - tick the tags the projects should match.';
    })`, "clearing every Project tag never drew the Projects none-selected state");
    // Turning Projects back on leaves its own choice all on again.
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var card = document.querySelector('.report-recordcard');
      return !!card && card.querySelectorAll('tbody tr').length === 2;
    })()`, "turning every Project tag back on never restored the Projects card");
    await waitRecordLevel(browser, "assignments", "Assignments");
    // The People click left the Assignment chooser all on; clear it for its own state.
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'Nothing is selected yet - tick the tags the assignments should match.';
    })`, "clearing every Assignment tag never drew the Assignments none-selected state");
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var card = document.querySelector('.report-recordcard');
      return !!card && card.querySelectorAll('tbody tr').length === 2;
    })()`, "turning every Assignment tag back on never restored the Assignments card");

    // Back to People, all tags on, then the Filter narrows whole records and a
    // selected tag with no remaining carrier is the named no-matches state.
    await waitRecordLevel(browser, "people", "People");
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, "document.querySelector('.report-recordcard').querySelectorAll('tbody tr').length === 2",
      "turning every People tag back on never restored the untagged Person");
    await browser.evaluate(`(function () {
      var input = document.getElementById('filter-input');
      input.value = 'Ben';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await until(browser, `(function () {
      var card = document.querySelector('.report-recordcard');
      if (!card) return false;
      var names = [].slice.call(card.querySelectorAll('tbody tr td:first-child')).map(function (td) { return td.textContent.trim(); });
      return names.join(',') === 'Ben Okafor';
    })()`, "the Filter never narrowed the People card to Ben");
    const filtered = await readCatalog(browser);
    assert.ok(Math.abs(filtered.chooserRect.height - chooserHeight) <= 0.5,
      "the chooser height moved under the Filter");
    // Under Ben's Filter, selecting team:Core matches nobody left.
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, "[].slice.call(document.querySelectorAll('.report__note')).some(function (n) { " +
      "return n.textContent === 'Nothing is selected yet - tick the tags the people should match.'; })",
    "clearing every tag under the Filter never drew none-selected");
    await clickChip(browser, ".report-tags--tags", "team:Core");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'No people match the selected tags.';
    })`, "the People no-matches state never drew");
    const noMatches = await readCatalog(browser);
    assert.equal(noMatches.cards.length, 0);
    assert.ok(noMatches.chooserRect);
    assert.ok(noMatches.controls);

    // Clearing the Filter and turning all tags back on restores the People card.
    await click(browser, "#filter-clear");
    await until(browser, `(function () {
      var card = document.querySelector('.report-recordcard');
      return !!card && card.querySelectorAll('tbody tr').length === 1 &&
        card.querySelector('tbody tr td').textContent.trim() === 'Anna Meier';
    })()`, "clearing the Filter never restored the matching Person");
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, "document.querySelector('.report-recordcard').querySelectorAll('tbody tr').length === 2",
      "all tags on never restored every Person");

    // Show archived draws archived People in the single People card, still no
    // absence records; the archived Person keeps stored weighted tags.
    await click(browser, "#options-btn");
    await until(browser, "!!document.getElementById('option-archived')", "Show archived never opened");
    await click(browser, "#option-archived");
    await until(browser, `(function () {
      var card = document.querySelector('.report-recordcard');
      return !!card && card.textContent.indexOf('Cleo Sato') !== -1;
    })()`, "Show archived never drew the archived Person");
    const shown = await readCatalog(browser);
    assert.deepEqual(shown.cards.map((c) => c.title), ["People"]);
    assert.deepEqual(shown.cards[0].rows.map((r) => r[0].text), ["Anna Meier", "Ben Okafor", "Cleo Sato"]);
    const cleoChips = shown.cards[0].rows[2][1].chips;
    assert.deepEqual(cleoChips.map((c) => c.text), ["team:Old:100"]);
    assert.equal(cleoChips[0].title, "team:Old:100");
    assert.equal(JSON.stringify(shown.cards).includes("Absence"), false);
    // Opening Projects under Show archived draws only its own card including
    // the archived Project, with the absence Project still absent.
    await waitRecordLevel(browser, "projects", "Projects");
    const shownProjects = await readCatalog(browser);
    assert.deepEqual(shownProjects.cards.map((c) => c.title), ["Projects"]);
    assert.deepEqual(shownProjects.cards[0].rows.map((r) => r[0].text), ["Atlas", "Old Project", "Solo"]);
    assert.equal(shownProjects.cards[0].rows.some((r) => r[0].text === "Annual Leave"), false);
  } finally {
    await browser.kill();
  }
});

test("the Tag catalog's Rows and Level switches fit a laptop and keep content still", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    for (const [width, height] of [[1280, 720], [1366, 768]]) {
      const at = width + "x" + height;
      await openApp(browser, app.base, width, height, ".report-table--catalog", "/report.html");
      const tagMode = await readCatalog(browser);
      assertHeaderControls(tagMode, at + " By tag");
      assert.equal(tagMode.level, null, at + ": Level switch drew in By tag");
      assertSteadySubtitle(tagMode, at + " By tag");
      assert.ok(tagMode.controls.left >= tagMode.headingRect.right - 1,
        at + ": By tag controls overlap the title");

      await click(browser, '.report-mode__btn[data-catalog-mode="record"]');
      await until(browser, "document.querySelectorAll('.report-recordcard').length === 1", at + ": By record never drew one card");
      const people = await readCatalog(browser);
      assertHeaderControls(people, at + " By record People");
      assert.ok(people.level && people.rows, at + ": a catalog switch is missing in By record");
      assert.ok(people.level.rect.right <= people.rows.rect.left - 1,
        at + ": Level and Rows switches overlap");
      assert.ok(people.controls.left >= people.headingRect.right - 1,
        at + ": the two switches overlap the title");
      assert.ok(people.controls.right <= people.sectionRight + 2,
        at + ": the two switches run past the content edge");
      assertSteadySubtitle(people, at + " By record People");
      assert.ok(Math.abs(people.sub.height - tagMode.sub.height) <= 0.5,
        at + ": subtitle height moved between Rows");
      assert.ok(Math.abs(people.chooserRect.top - tagMode.chooserRect.top) <= 0.5 &&
        Math.abs(people.chooserRect.height - tagMode.chooserRect.height) <= 0.5,
        at + ": the chooser moved between Rows");
      const contentTop = people.cardTop;

      for (const [level, title] of [["projects", "Projects"], ["assignments", "Assignments"], ["people", "People"]]) {
        await waitRecordLevel(browser, level, title);
        const seen = await readCatalog(browser);
        const where = at + " By record " + title;
        assertHeaderControls(seen, where);
        assert.ok(seen.level.rect.right <= seen.rows.rect.left - 1, where + ": Level and Rows overlap");
        assert.ok(seen.controls.left >= seen.headingRect.right - 1, where + ": switches overlap the title");
        assertSteadySubtitle(seen, where);
        assert.ok(Math.abs(seen.sub.height - people.sub.height) <= 0.5,
          where + ": subtitle height moved between levels");
        assert.ok(Math.abs(seen.chooserRect.top - people.chooserRect.top) <= 0.5 &&
          Math.abs(seen.chooserRect.height - people.chooserRect.height) <= 0.5,
          where + ": chooser moved between levels");
        assert.ok(Math.abs(seen.cardTop - contentTop) <= 0.5,
          where + ": content moved between levels");
        assert.equal(seen.cards.length, 1, where + ": more than one card drew");
      }

      // Returning to By tag keeps the same content top and hides Level again.
      await click(browser, '.report-mode__btn[data-catalog-mode="tag"]');
      await until(browser, "!!document.querySelector('.report-table--catalog')", at + ": By tag never returned");
      const back = await readCatalog(browser);
      assert.equal(back.level, null, at + ": Level switch returned in By tag");
      assertHeaderControls(back, at + " By tag return");
      assert.ok(Math.abs(back.chooserRect.top - people.chooserRect.top) <= 0.5,
        at + ": the chooser moved switching back to By tag");
      assert.ok(back.tableRect && Math.abs(back.tableRect.top - tagMode.tableRect.top) <= 0.5,
        at + ": the tag table moved after a Rows round trip");
    }
  } finally {
    await browser.kill();
  }
});
