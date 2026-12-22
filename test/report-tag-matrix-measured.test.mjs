/*
 * The Tag matrix measured in a browser: the People / Projects / Assignments
 * level toggle and its stored default, the heading and subtitle that name the
 * active level, the per-level chooser sharing each level's stored choice, the
 * Project and Assignment matrices with their weights, context columns and foot
 * counts, the clear no-tags empty state, and the absence of an absences line.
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

const tempDir = scratch("report-tag-matrix-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

/*
 * January 2026 at Month zoom. People: Anna carries weighted team:Core:60 and
 * skill:Python:40, Ben carries team:Ops, Cleo carries nothing. Projects: Atlas
 * carries weighted api:Identity:60 and api:EVE:40 plus the keyless Review,
 * Borealis carries api:EVE:100, Solo carries nothing, and the absence Project
 * Annual Leave carries Absence and is never a row. Assignments: an unnamed one
 * on Atlas for Anna carries weighted task:Build:40 and task:Review:60, Second
 * job on Borealis for Ben carries task:Build:100, Third job on Solo for Cleo
 * carries nothing, and Time off on Annual Leave carries an absence tag and is
 * never a row.
 */
function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin",
        tags: ["team:Core:60", "skill:Python:40"], note: "" },
      { id: "ben", name: "Ben Okafor", availability: 100, location: "Berlin",
        tags: ["team:Ops"], note: "" },
      { id: "cleo", name: "Cleo Sato", availability: 100, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: ["api:Identity:60", "api:EVE:40", "Review"], notes: "" },
      { id: "borealis", name: "Borealis", colour: 1, tags: ["api:EVE:100"], notes: "" },
      { id: "solo", name: "Solo", colour: 2, tags: [], notes: "" },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: ["Absence"], notes: "" }
    ],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", name: "",
        start: "2026-01-01", end: "2026-01-31", share: 50,
        tags: ["task:Build:40", "task:Review:60"], note: "" },
      { id: "a2", projectId: "borealis", personId: "ben", name: "Second job",
        start: "2026-01-01", end: "2026-01-31", share: 25,
        tags: ["task:Build:100"], note: "" },
      { id: "a3", projectId: "solo", personId: "cleo", name: "Third job",
        start: "2026-01-01", end: "2026-01-31", share: 25, tags: [], note: "" },
      { id: "a4", projectId: "leave", personId: "anna", name: "Time off",
        start: "2026-01-05", end: "2026-01-09", share: 100,
        tags: ["task:Leave:100"], note: "" }
    ],
    holidays: [],
    milestones: [],
    tagColours: { keys: { people: "team" }, colours: { "team:Core": 1, "team:Ops": 2 } }
  };
}

function planWithoutAssignmentTags() {
  const plan = fixturePlan();
  plan.assignments.forEach((a) => { a.tags = []; });
  return plan;
}

async function startApp(options) {
  const opts = options || {};
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(opts.plan || fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: opts.view || { reportView: "tag-matrix", reportZoom: "month" }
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
async function waitNode(check, failure, tries = 120) {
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

async function clickLevel(browser, level, heading) {
  await click(browser, '.report-mode__btn[data-matrix-level="' + level + '"]');
  await until(browser, `(function () {
    var h = document.querySelector('.report__heading');
    var btn = document.querySelector('.report-mode__btn[data-matrix-level=' + ${JSON.stringify(level)} + ']');
    return !!h && h.textContent.trim() === ${JSON.stringify(heading)} &&
      !!btn && btn.getAttribute('aria-pressed') === 'true';
  })()`, heading + " never drew");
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

async function waitChip(browser, row, text, state) {
  await until(browser, `(function () {
    var chips = [].slice.call(document.querySelectorAll(${JSON.stringify(row)} + " .report-tag--choice"));
    var chip = chips.find(function (c) { return c.textContent.trim() === ${JSON.stringify(text)}; });
    return !!chip && chip.getAttribute('data-state') === ${JSON.stringify(state)};
  })()`, text + " never redrew " + state + " in " + row);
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

const MATRIX_READ = `(function () {
  function rect(el) {
    var r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }
  var heading = document.querySelector('.report__heading');
  var sub = document.querySelector('.report__sub');
  var section = document.querySelector('.report__section');
  var controls = document.querySelector('.report-tagcontrols');
  var chooser = document.querySelector('.report-taghead');
  var table = document.querySelector('.report-table--coverage');
  var notes = [].slice.call(document.querySelectorAll('.report__note')).map(function (n) { return n.textContent; });
  var range = document.createRange();
  range.selectNodeContents(sub);
  var tops = [];
  [].slice.call(range.getClientRects()).forEach(function (r) {
    if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) tops.push(r.top);
  });
  function cellsOf(tr) {
    return [].slice.call(tr.querySelectorAll('td')).map(function (td) {
      var quiet = td.querySelector('.report-table__quiet');
      return {
        text: td.textContent.trim(),
        title: td.title || '',
        quiet: quiet ? quiet.textContent.trim() : null,
        swatches: td.querySelectorAll('.report-name__swatch').length
      };
    });
  }
  return {
    nav: [].slice.call(document.querySelectorAll('.report-nav__item .stack__name')).map(function (n) { return n.textContent.trim(); }),
    current: document.querySelector('.report-nav__item[aria-current] .stack__name').textContent.trim(),
    heading: heading.textContent.trim(),
    sub: {
      text: sub.textContent,
      lines: tops.length,
      height: sub.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(sub).lineHeight),
      scrollHeight: sub.scrollHeight,
      clientHeight: sub.clientHeight,
      top: sub.getBoundingClientRect().top
    },
    notes: notes,
    controls: controls ? rect(controls) : null,
    headingRect: rect(heading),
    sectionRight: section.getBoundingClientRect().right,
    chooser: chooser ? rect(chooser) : null,
    contentTop: table ? table.getBoundingClientRect().top : null,
    toggles: [].slice.call(document.querySelectorAll('.report-mode__btn[data-matrix-level]')).map(function (b) {
      return { level: b.getAttribute('data-matrix-level'), text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') };
    }),
    keys: [].slice.call(document.querySelectorAll('.report-tags--keys .report-tag--choice')).map(function (c) { return c.textContent.trim(); }),
    tags: [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice')).map(function (c) {
      return { text: c.textContent.trim(), state: c.getAttribute('data-state') };
    }),
    table: table ? {
      heads: [].slice.call(table.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
      rows: [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
        return { cls: tr.className, cells: cellsOf(tr) };
      })
    } : null
  };
})()`;

const FOOT_ENTRIES = `(function () {
  var foot = document.querySelector('.report-table--coverage tbody tr.report-row--total');
  if (!foot) return [];
  return [].slice.call(foot.querySelectorAll('td')).map(function (td) {
    return [].slice.call(td.querySelectorAll('.report-table__entry')).map(function (e) {
      return { text: e.textContent.trim(), title: e.title };
    });
  });
})()`;

async function readMatrix(browser) {
  return browser.evaluate(MATRIX_READ);
}

function assertSteadySubtitle(seen, where) {
  assert.ok(seen.sub.lines >= 1 && seen.sub.lines <= 2,
    where + " wraps to " + seen.sub.lines + " rows: " + seen.sub.text);
  assert.ok(seen.sub.scrollHeight <= seen.sub.clientHeight + 2, where + " overflows its reserved two rows");
  assert.ok(Math.abs(seen.sub.height - seen.sub.lineHeight * 2) <= 0.6,
    where + " does not reserve two rows: " + seen.sub.height + " vs " + seen.sub.lineHeight * 2);
}

function assertHeaderControls(seen, where) {
  assert.ok(seen.controls, where + ": no Tag matrix controls");
  assert.ok(Math.abs(seen.controls.top - seen.headingRect.top) <= 1,
    where + ": level toggle is not top-aligned with the title");
  assert.ok(Math.abs(seen.controls.right - seen.sectionRight) <= 2,
    where + ": level toggle is not right-aligned with the content edge");
  assert.ok(seen.controls.left >= seen.headingRect.right - 1, where + ": toggle overlaps the title");
  assert.ok(seen.chooser.top >= Math.max(seen.headingRect.bottom, seen.controls.bottom) - 1,
    where + ": chooser is not below the header");
  assert.ok(Math.abs(seen.chooser.left - seen.headingRect.left) <= 1,
    where + ": chooser does not start at the content edge");
  assert.ok(Math.abs(seen.chooser.right - seen.sectionRight) <= 1,
    where + ": chooser does not reach the content edge");
}

test("the Tag matrix level toggle defaults to People, persists and renames the view", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-table--coverage", "/report.html");
    const initial = await readMatrix(browser);
    assert.deepEqual(initial.nav, [
      "By project report", "By person report", "By tag report",
      "Allocation against capacity report", "Tag catalog report", "Tag matrix report"
    ]);
    assert.equal(initial.current, "Tag matrix report");
    assert.equal(initial.heading, "Tags by person");
    assert.deepEqual(initial.toggles.map((t) => [t.text, t.pressed]), [
      ["People", "true"], ["Projects", "false"], ["Assignments", "false"]
    ]);
    assert.match(initial.sub.text, /^3 people, 3 tags; one row per person, one column per tag key the tags carry, and a dash is a person carrying no tag with that key\.$/);
    assertSteadySubtitle(initial, "People level");
    assertHeaderControls(initial, "People level");
    assert.equal(initial.notes.some((text) => text === "Absences are left out."), false,
      "the Tag matrix carries an absences line");
    assert.deepEqual(initial.table.heads, ["Person", "skill", "team"]);

    await clickLevel(browser, "projects", "Tags by project");
    const projects = await readMatrix(browser);
    assert.equal(projects.heading, "Tags by project");
    assert.match(projects.sub.text, /^3 projects, 3 tags; one row per project, one column per tag key the tags carry, and a dash is a project carrying no tag with that key\.$/);
    assert.equal(projects.notes.some((text) => text === "Absences are left out."), false);
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportMatrixLevel === "projects";
    }, "the Tag matrix level was not stored as a view setting");

    // A reload restores the stored level instead of resetting to People.
    await openApp(browser, app.base, 1400, 900, ".report-table--coverage", "/report.html");
    const reloaded = await readMatrix(browser);
    assert.equal(reloaded.heading, "Tags by project");
    assert.deepEqual(reloaded.toggles.map((t) => [t.text, t.pressed]), [
      ["People", "false"], ["Projects", "true"], ["Assignments", "false"]
    ]);
    assert.match(reloaded.sub.text, /^3 projects, 3 tags;/);

    // An unknown stored level falls back to People.
    const fallback = await startApp({ view: { reportView: "tag-matrix", reportZoom: "month", reportMatrixLevel: "teams" } });
    await openApp(browser, fallback.base, 1400, 900, ".report-table--coverage", "/report.html");
    const fellBack = await readMatrix(browser);
    assert.equal(fellBack.heading, "Tags by person");
    assert.deepEqual(fellBack.toggles.map((t) => [t.text, t.pressed]), [
      ["People", "true"], ["Projects", "false"], ["Assignments", "false"]
    ]);

    // At a narrow width the three-way switch wraps clear of the title,
    // subtitle and chooser, and the table stays below them.
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 520, height: 900, deviceScaleFactor: 1, mobile: false });
    await openApp(browser, app.base, 520, 900, ".report-table--coverage", "/report.html");
    const narrow = await browser.evaluate(`(function () {
      function rect(el) { var r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }
      function overlaps(a, b) {
        return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      }
      var controls = rect(document.querySelector('.report-tagcontrols'));
      var heading = rect(document.querySelector('.report__heading'));
      var sub = rect(document.querySelector('.report__sub'));
      var chooser = rect(document.querySelector('.report-taghead'));
      var table = rect(document.querySelector('.report-tablewrap'));
      return {
        titleOverlap: overlaps(heading, controls),
        subOverlap: overlaps(sub, controls),
        chooserOverlap: overlaps(chooser, controls),
        contentBelow: table.top >= Math.max(heading.bottom, sub.bottom, controls.bottom, chooser.bottom) - 0.5
      };
    })()`);
    assert.equal(narrow.titleOverlap, false, "the level toggle overlaps the title at a narrow width");
    assert.equal(narrow.subOverlap, false, "the level toggle overlaps the subtitle at a narrow width");
    assert.equal(narrow.chooserOverlap, false, "the level toggle overlaps the chooser at a narrow width");
    assert.equal(narrow.contentBelow, true, "the narrow content sits under the header and chooser");
  } finally {
    await browser.kill();
  }
});

test("the Tag matrix chooser offers the active level's tags and shares each level's stored choice", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-table--coverage", "/report.html");
    const people = await readMatrix(browser);
    assert.deepEqual(people.keys, ["All", "skill", "team"]);
    assert.deepEqual(people.tags.map((t) => t.text), [
      "All", "skill:Python", "team:Core", "team:Ops"
    ]);

    // Turning team:Ops off at People leaves it off in the matrix and in the
    // By person view, which shares the People-tag part of the choice.
    await clickChip(browser, ".report-tags--tags", "team:Ops");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && raw.tagSplit.off && raw.tagSplit.off.indexOf("team:Ops") !== -1;
    }, "the People-level tick did not write the shared off list");
    await waitChip(browser, ".report-tags--tags", "team:Ops", "off");
    const peopleOff = await readMatrix(browser);
    assert.equal(peopleOff.tags.find((t) => t.text === "team:Ops").state, "off");
    assert.deepEqual(peopleOff.table.rows.map((r) => r.cells[0].text), ["Anna Meier", "Ben Okafor", "Cleo Sato", "3 people"]);
    assert.match(peopleOff.sub.text, /^3 people, 2 tags;/);

    await clickLevel(browser, "projects", "Tags by project");
    const projects = await readMatrix(browser);
    // Only Project tags are offered, and the People tag left off does not
    // cross into the Project level.
    assert.deepEqual(projects.keys, ["All", "api"]);
    assert.deepEqual(projects.tags.map((t) => [t.text, t.state]), [
      ["All", "on"], ["api:EVE", "on"], ["api:Identity", "on"], ["Review", "on"]
    ]);

    // Turning Review off at Projects updates the shared Project-tag choice,
    // read back by By tag.
    await clickChip(browser, ".report-tags--tags", "Review");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && raw.tagSplit.off &&
        raw.tagSplit.off.indexOf("Review") !== -1 && raw.tagSplit.off.indexOf("team:Ops") !== -1;
    }, "the Project-level tick did not write the shared off list");
    await waitChip(browser, ".report-tags--tags", "Review", "off");
    await clickNav(browser, "By tag report");
    await until(browser, "!!document.querySelector('.report-tagcards')", "By tag never drew");
    const byTag = await browser.evaluate(`(function () {
      var chips = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'));
      var chip = chips.find(function (c) { return c.textContent.trim() === 'Review'; });
      return chip ? chip.getAttribute('data-state') : null;
    })()`);
    assert.equal(byTag, "off", "By tag did not share the Project-level choice");

    await clickNav(browser, "Tag matrix report");
    await until(browser, "!!document.querySelector('.report-table--coverage')", "the Tag matrix never returned");
    await clickLevel(browser, "assignments", "Tags by assignment");
    const assignments = await readMatrix(browser);
    assert.deepEqual(assignments.keys, ["All", "task"]);
    assert.deepEqual(assignments.tags.map((t) => [t.text, t.state]), [
      ["All", "on"], ["task:Build", "on"], ["task:Review", "on"]
    ]);

    // Turning task:Review off at Assignments writes that level's part only.
    await clickChip(browser, ".report-tags--tags", "task:Review");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && raw.tagSplit.off &&
        raw.tagSplit.off.indexOf("task:Review") !== -1 &&
        raw.tagSplit.off.indexOf("Review") !== -1 &&
        raw.tagSplit.off.indexOf("team:Ops") !== -1;
    }, "the Assignment-level tick did not write the shared off list");
    await waitChip(browser, ".report-tags--tags", "task:Review", "off");

    // Back at People, its own off choice is still exactly where it was left.
    await clickLevel(browser, "people", "Tags by person");
    const back = await readMatrix(browser);
    assert.deepEqual(back.tags.map((t) => [t.text, t.state]), [
      ["All", "off"], ["skill:Python", "on"], ["team:Core", "on"], ["team:Ops", "off"]
    ]);
  } finally {
    await browser.kill();
  }
});

test("the Project and Assignment matrices measure cells, weights, context columns and feet", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-table--coverage", "/report.html");
    const people = await readMatrix(browser);
    // People rows keep their name, swatch count and foot capacity titles.
    assert.deepEqual(people.table.rows.map((r) => r.cells[0].text), [
      "Anna Meier", "Ben Okafor", "Cleo Sato", "3 people"
    ]);
    assert.deepEqual(people.table.rows.map((r) => r.cells[0].swatches), [1, 1, 0, 0]);
    assert.equal(people.table.rows[0].cells[1].text, "Python (40%)");
    assert.equal(people.table.rows[0].cells[2].text, "Core (60%)");
    const peopleSkillTitle = await browser.evaluate(`(function () {
      var foot = document.querySelector('.report-table--coverage tbody tr.report-row--total');
      var entry = foot.querySelectorAll('td')[1].querySelector('.report-table__entry');
      return entry ? entry.title : null;
    })()`);
    assert.equal(peopleSkillTitle, "1 person, 0.4 FTE");
    // People keep their capacity titles, and the `none` entry stays untitled.
    assert.deepEqual(await browser.evaluate(FOOT_ENTRIES), [
      [],
      [{ text: "Python (1)", title: "1 person, 0.4 FTE" }, { text: "none (2)", title: "" }],
      [{ text: "Core (1)", title: "1 person, 0.6 FTE" }, { text: "Ops (1)", title: "1 person, no weights" }, { text: "none (1)", title: "" }]
    ]);

    await clickLevel(browser, "projects", "Tags by project");
    const projects = await readMatrix(browser);
    assert.deepEqual(projects.table.heads, ["Project", "api", "No key"]);
    assert.deepEqual(projects.table.rows.map((r) => r.cells.map((c) => c.text)), [
      ["Atlas", "EVE (40%), Identity (60%)", "Review"],
      ["Borealis", "EVE (100%)", "-"],
      ["Solo", "-", "-"],
      ["3 projects", "EVE (2), Identity (1), none (1)", "Review (1), none (2)"]
    ]);
    assert.deepEqual(projects.table.rows.map((r) => r.cells[0].swatches), [1, 1, 1, 0]);
    assert.equal(projects.table.rows.some((r) => r.cells[0].text === "Annual Leave"), false);
    // Project foot entries title their carrier count, singular or plural, and
    // the `none` entry carries no title.
    assert.deepEqual(await browser.evaluate(FOOT_ENTRIES), [
      [],
      [
        { text: "EVE (2)", title: "2 projects" },
        { text: "Identity (1)", title: "1 project" },
        { text: "none (1)", title: "" }
      ],
      [{ text: "Review (1)", title: "1 project" }, { text: "none (2)", title: "" }]
    ]);
    assert.equal(projects.notes.some((text) => text === "Absences are left out."), false);

    await clickLevel(browser, "assignments", "Tags by assignment");
    const assignments = await readMatrix(browser);
    assert.deepEqual(assignments.table.heads, ["Assignment", "Person", "Project", "task"]);
    assert.deepEqual(assignments.table.rows.map((r) => r.cells.map((c) => c.text)), [
      ["an unnamed Assignment", "Anna Meier", "Atlas", "Build (40%), Review (60%)"],
      ["Second job", "Ben Okafor", "Borealis", "Build (100%)"],
      ["Third job", "Cleo Sato", "Solo", "-"],
      ["3 assignments", "", "", "Build (2), Review (1), none (1)"]
    ]);
    assert.equal(assignments.table.rows[0].cells[0].quiet, "an unnamed Assignment");
    assert.equal(assignments.table.rows.some((r) => r.cells[0].text === "Time off"), false);
    // No Assignment row wears a colour swatch.
    assignments.table.rows.forEach((row) => {
      row.cells.forEach((cell) => assert.equal(cell.swatches, 0));
    });
    // Assignment foot entries title their carrier count, singular or plural,
    // and the `none` entry carries no title.
    assert.deepEqual(await browser.evaluate(FOOT_ENTRIES), [
      [],
      [],
      [],
      [
        { text: "Build (2)", title: "2 assignments" },
        { text: "Review (1)", title: "1 assignment" },
        { text: "none (1)", title: "" }
      ]
    ]);
    assert.equal(assignments.notes.some((text) => text === "Absences are left out."), false);
  } finally {
    await browser.kill();
  }
});

test("the Tag matrix subtitles hold their reserved height and content top across levels and Filter", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    for (const width of [1400, 1280]) {
      await openApp(browser, app.base, width, 900, ".report-table--coverage", "/report.html");
      const measured = [];
      const levels = [
        { level: "people", heading: "Tags by person", sub: /^3 people, 3 tags; one row per person,/,
          filteredSub: /^1 people, 2 tags; one row per person,/ },
        { level: "projects", heading: "Tags by project", sub: /^3 projects, 3 tags; one row per project,/,
          filteredSub: /^1 projects, 3 tags; one row per project,/ },
        { level: "assignments", heading: "Tags by assignment", sub: /^3 assignments, 2 tags; one row per assignment with its person and project,/,
          filteredSub: /^1 assignments, 2 tags; one row per assignment with its person and project,/ }
      ];
      for (const entry of levels) {
        await clickLevel(browser, entry.level, entry.heading);
        const seen = await readMatrix(browser);
        assert.match(seen.sub.text, entry.sub, width + "px " + entry.heading);
        assertSteadySubtitle(seen, width + "px " + entry.heading);
        assertHeaderControls(seen, width + "px " + entry.heading);
        measured.push(Object.assign({ label: width + "px " + entry.heading, filtered: false }, seen));
      }
      // Filter to Anna only: counts update without moving the subtitle or table.
      await browser.evaluate(`(function () {
        var input = document.getElementById('filter-input');
        input.value = 'Anna';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      for (const entry of levels) {
        await clickLevel(browser, entry.level, entry.heading);
        await until(browser, `(function () {
          var sub = document.querySelector('.report__sub');
          return !!sub && ${entry.filteredSub}.test(sub.textContent);
        })()`, width + "px " + entry.heading + " filtered subtitle never drew");
        const seen = await readMatrix(browser);
        assert.match(seen.sub.text, entry.filteredSub, width + "px filtered " + entry.heading);
        assertSteadySubtitle(seen, width + "px filtered " + entry.heading);
        assertHeaderControls(seen, width + "px filtered " + entry.heading);
        measured.push(Object.assign({ label: width + "px filtered " + entry.heading, filtered: true }, seen));
      }
      const baseSub = measured[0].sub;
      const baseTop = measured[0].contentTop;
      measured.forEach((row) => {
        assert.ok(Math.abs(row.sub.top - baseSub.top) <= 0.5,
          row.label + " moved the subtitle top from " + baseSub.top + " to " + row.sub.top);
        assert.ok(Math.abs(row.sub.height - baseSub.height) <= 0.5,
          row.label + " changed the subtitle height from " + baseSub.height + " to " + row.sub.height);
        assert.ok(Math.abs(row.contentTop - baseTop) <= 0.5,
          row.label + " moved the table top from " + baseTop + " to " + row.contentTop);
      });
    }
  } finally {
    await browser.kill();
  }
});

test("a level with no tags shows its clear line, and unticking every tag keeps the shared note", { skip: SKIP }, async () => {
  const emptyApp = await startApp({
    plan: planWithoutAssignmentTags(),
    view: { reportView: "tag-matrix", reportZoom: "month", reportMatrixLevel: "assignments" }
  });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, emptyApp.base, 1400, 900, ".report__section", "/report.html");
    await until(browser, `(function () {
      return [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
        return n.textContent === 'No assignment tags in this report.';
      });
    })()`, "the no Assignment tags state never drew");
    const empty = await readMatrix(browser);
    assert.equal(empty.heading, "Tags by assignment");
    assert.equal(empty.table, null, "the no-tag level still drew a table of dashes");
    assert.match(empty.sub.text, /^3 assignments, 0 tags;/);
    assert.equal(empty.notes.some((text) => text === "Absences are left out."), false);
    assert.equal(empty.notes.includes("No assignment tags in this report."), true);

    // Tags that exist but none selected keep the shared nothing-selected note.
    const taggedApp = await startApp();
    await openApp(browser, taggedApp.base, 1400, 900, ".report-table--coverage", "/report.html");
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      return [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
        return n.textContent === 'Nothing is selected yet - tick the tags the rows should split by.';
      });
    })()`, "the nothing-selected state never drew");
    const cleared = await readMatrix(browser);
    assert.equal(cleared.table, null, "a matrix table drew with nothing selected");
    assert.match(cleared.sub.text, /^3 people, 0 tags;/);
    assert.equal(cleared.notes.includes("Nothing is selected yet - tick the tags the rows should split by."), true);
  } finally {
    await browser.kill();
  }
});
