/*
 * The Tag catalog's By tag / By record mode measured in a browser: the
 * header toggle and its stored default, the unchanged counts table, the three
 * record table cards with selected chips, stored weights, identity colours and
 * untagged rows, the shared chooser as an allow-list over whole records, the
 * clear empty states, the Filter and Show archived, and a steady subtitle and
 * chooser across the toggle.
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
  const weighted = ["api:Identity:60", "api:EVE:40", "skill:Frontend:60", "skill:Backend:40"];
  return {
    range: { start: "2026-01-01", end: "2026-02-28" },
    step: 10,
    people: [
      { id: "ben", name: "Ben Okafor", availability: 100, location: "Berlin", tags: [], note: "" },
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin",
        tags: weighted.concat(["team:Core"]), note: "" },
      { id: "cleo", name: "Cleo Sato", availability: 100, location: "Berlin", archived: true,
        tags: ["api:Old:100"], note: "" }
    ],
    projects: [
      { id: "solo", name: "Solo", colour: 0, tags: [], notes: "" },
      { id: "atlas", name: "Atlas", colour: 1, tags: weighted.concat(["Review"]), notes: "" },
      { id: "oldp", name: "Old Project", colour: 2, archived: true, tags: ["api:Old:100"], notes: "" },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: ["Absence"], notes: "" }
    ],
    assignments: [
      { id: "a2", projectId: "solo", personId: "ben", name: "Second job",
        start: "2026-01-01", end: "2026-02-28", share: 25, tags: [], note: "" },
      { id: "a1", projectId: "atlas", personId: "anna", name: "",
        start: "2026-01-01", end: "2026-02-28", share: 50, tags: weighted, note: "" },
      { id: "a3", projectId: "leave", personId: "anna", name: "Time off",
        start: "2026-01-05", end: "2026-01-09", share: 100, tags: ["Absence"], note: "" },
      { id: "a4", projectId: "oldp", personId: "cleo", name: "Old work",
        start: "2026-01-01", end: "2026-02-28", share: 100, tags: ["api:Old:100"], note: "" }
    ],
    holidays: [],
    milestones: [],
    tagColours: {
      colours: {
        "api:Identity": 2, "api:EVE": 1, "skill:Frontend": 3,
        "skill:Backend": 4, "team:Core": 5, "api:Old": 6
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
  return { base: "http://127.0.0.1:" + server.address().port, configFile };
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
    note: (document.querySelector('.report__note') || {}).textContent || "",
    toggles: [].slice.call(document.querySelectorAll('.report-mode__btn[data-catalog-mode]')).map(function (b) {
      return { mode: b.getAttribute('data-catalog-mode'), text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') };
    }),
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
    }),
    chooserChipColours: [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice')).reduce(function (out, chip) {
      if (chip.classList.contains('report-tag--choice') && chip.getAttribute('aria-label')) return out;
      var swatch = chip.querySelector('.report-tag__swatch');
      if (swatch) out[chip.textContent.trim()] = getComputedStyle(swatch).backgroundColor;
      return out;
    }, {})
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
    where + ": catalog toggle is not top-aligned with the title");
  assert.ok(Math.abs(seen.controls.right - seen.sectionRight) <= 2,
    where + ": catalog toggle is not right-aligned with the content edge");
  assert.ok(seen.controls.left >= seen.headingRect.right - 1, where + ": toggle overlaps the title");
}

test("the Tag catalog toggle defaults to By tag, persists, and keeps counts unchanged", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-table--catalog", "/report.html");
    const tagMode = await readCatalog(browser);
    assert.equal(tagMode.heading, "Tag catalog report");
    assert.deepEqual(tagMode.toggles.map((t) => [t.text, t.pressed]), [
      ["By tag", "true"], ["By record", "false"]
    ]);
    assert.equal(tagMode.controls !== null, true);
    assertHeaderControls(tagMode, "By tag");
    // The catalog's own row sits below the header; no separate chooser bar
    // control group is used.
    assert.ok(tagMode.chooserRect.top >= Math.max(tagMode.headingRect.bottom, tagMode.controls.bottom) - 1);
    assert.match(tagMode.sub.text, /One row per tag in use/);
    assertSteadySubtitle(tagMode, "By tag");
    assert.equal(tagMode.note, "Absences are left out.");
    assert.deepEqual(tagMode.table.heads, ["Tag", "People", "Projects", "Assignments"]);
    assert.equal(tagMode.table.rows.some((row) => row[0] === "Absence"), false);
    const beforeCounts = tagMode.table.rows;

    await click(browser, '.report-mode__btn[data-catalog-mode="record"]');
    await until(browser, "document.querySelectorAll('.report-recordcard').length === 3", "By record never drew three cards");
    const recordMode = await readCatalog(browser);
    assert.deepEqual(recordMode.toggles.map((t) => [t.text, t.pressed]), [
      ["By tag", "false"], ["By record", "true"]
    ]);
    assertHeaderControls(recordMode, "By record");
    assert.match(recordMode.sub.text, /One table per level and one row per record/);
    assertSteadySubtitle(recordMode, "By record");
    assert.ok(Math.abs(recordMode.sub.height - tagMode.sub.height) <= 0.5,
      "the subtitle height moved between catalog modes");
    assert.ok(Math.abs(recordMode.chooserRect.top - tagMode.chooserRect.top) <= 0.5 &&
      Math.abs(recordMode.chooserRect.height - tagMode.chooserRect.height) <= 0.5,
      "the chooser moved or resized between catalog modes");
    assert.deepEqual(recordMode.cards.map((c) => c.title), ["People", "Projects", "Assignments"]);
    assert.deepEqual(recordMode.cards.map((c) => c.heads), [
      ["Person", "Tags"],
      ["Project", "Tags"],
      ["Assignment", "Person", "Project", "Tags"]
    ]);
    // People and Projects alphabetical by name, Assignments in view order.
    assert.deepEqual(recordMode.cards[0].rows.map((r) => r[0].text), ["Anna Meier", "Ben Okafor"]);
    assert.deepEqual(recordMode.cards[1].rows.map((r) => r[0].text), ["Atlas", "Solo"]);
    assert.deepEqual(recordMode.cards[2].rows.map((r) => r[0].text), ["Second job", "an unnamed Assignment"]);
    // Stored tag text, weights included, with the full text as tooltip and the
    // identity's colour on the swatch.
    const annaChips = recordMode.cards[0].rows[0][1].chips;
    assert.deepEqual(annaChips.map((c) => c.text), [
      "api:EVE:40", "api:Identity:60", "skill:Backend:40", "skill:Frontend:60", "team:Core"
    ]);
    annaChips.forEach((chip) => assert.equal(chip.title, chip.text, chip.text + " has no full-text tooltip"));
    assert.equal(annaChips[1].swatch, recordMode.chooserChipColours["api:Identity"],
      "the weighted api:Identity chip does not use its identity's colour");
    // An untagged record stays a row with the quiet none cell.
    const benTags = recordMode.cards[0].rows[1][1];
    assert.equal(benTags.none, true);
    assert.equal(benTags.text, "none");
    // The unnamed Assignment falls back to a quiet name and carries its Person
    // and Project context; untagged Assignment reads none.
    const unnamed = recordMode.cards[2].rows[1];
    assert.equal(unnamed[1].text, "Anna Meier");
    assert.equal(unnamed[2].text, "Atlas");
    assert.equal(unnamed[0].quiet, "an unnamed Assignment");
    assert.equal(recordMode.cards[2].rows[0][3].none, true);
    // Absence records and their absence tag are never rows.
    assert.equal(recordMode.cards[1].rows.some((r) => r[0].text === "Annual Leave"), false);
    assert.equal(recordMode.cards[2].rows.some((r) => r[0].text === "Time off"), false);
    assert.equal(JSON.stringify(recordMode.cards).includes("Absence"), false);

    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportCatalogMode === "record";
    }, "the catalog mode was not stored as a view setting");

    // By tag is unchanged after a round trip through By record.
    await click(browser, '.report-mode__btn[data-catalog-mode="tag"]');
    await until(browser, "!!document.querySelector('.report-table--catalog')", "By tag never returned");
    const backToTag = await readCatalog(browser);
    assert.deepEqual(backToTag.table.heads, ["Tag", "People", "Projects", "Assignments"]);
    assert.deepEqual(backToTag.table.rows, beforeCounts);
    assert.match(backToTag.sub.text, /One row per tag in use/);

    // A reload restores By record from the stored view setting.
    await click(browser, '.report-mode__btn[data-catalog-mode="record"]');
    await until(browser, "document.querySelectorAll('.report-recordcard').length === 3", "By record never redrew");
    await openApp(browser, app.base, 1400, 900, ".report-recordcards", "/report.html");
    const reloaded = await readCatalog(browser);
    assert.deepEqual(reloaded.toggles.map((t) => [t.text, t.pressed]), [
      ["By tag", "false"], ["By record", "true"]
    ]);
    assert.equal(reloaded.cards.length, 3);
  } finally {
    await browser.kill();
  }
});

test("the Tag catalog's By record chooser filters whole records and still lists every tag", { skip: SKIP }, async () => {
  const app = await startApp({ reportView: "tags-catalog", reportZoom: "month", reportCatalogMode: "record" });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-recordcards", "/report.html");
    const initial = await readCatalog(browser);
    assert.equal(initial.cards[0].rows.length, 2, "all tags selected does not show every Person");
    assert.equal(initial.cards[1].rows.length, 2, "all tags selected does not show every Project");
    assert.equal(initial.cards[2].rows.length, 2, "all tags selected does not show every Assignment");
    assert.equal(initial.cards[0].rows[1][1].none, true, "the untagged Person is missing from all-selected");
    const chooserHeight = initial.chooserRect.height;

    // Clearing every tag is the none-selected state, with no cards.
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'Nothing is selected yet - tick the tags the records should match.';
    })`, "clearing every tag never drew the none-selected state");
    const cleared = await browser.evaluate(`(function () {
      return {
        cards: document.querySelectorAll('.report-recordcard').length,
        table: document.querySelectorAll('.report-table--catalog').length,
        chooser: document.querySelectorAll('.report-taghead').length,
        height: document.querySelector('.report-taghead').getBoundingClientRect().height
      };
    })()`);
    assert.equal(cleared.cards, 0, "record cards drew with nothing selected");
    assert.equal(cleared.table, 0);
    assert.equal(cleared.chooser, 1, "the chooser disappeared with nothing selected");
    assert.ok(Math.abs(cleared.height - chooserHeight) <= 0.5, "the chooser height moved on clearing every tag");

    // One selected tag keeps only records carrying it; the matching record
    // still lists every tag it carries.
    await clickChip(browser, ".report-tags--tags", "api:Identity");
    await until(browser, `(function () {
      var people = [].slice.call(document.querySelectorAll('.report-recordcard'))[0];
      if (!people) return false;
      var names = [].slice.call(people.querySelectorAll('tbody tr td:first-child')).map(function (td) { return td.textContent; });
      return names.join(',') === 'Anna Meier';
    })()`, "selecting api:Identity never narrowed to the matching records");
    const oneTag = await readCatalog(browser);
    assert.deepEqual(oneTag.cards.map((c) => c.rows.map((r) => r[0].text)), [
      ["Anna Meier"], ["Atlas"], ["an unnamed Assignment"]
    ]);
    assert.deepEqual(oneTag.cards[0].rows[0][1].chips.map((c) => c.text), [
      "api:EVE:40", "api:Identity:60", "skill:Backend:40", "skill:Frontend:60", "team:Core"
    ], "a matching record dropped its other tags");

    // Tags All from a partly selected row turns every offered tag back on,
    // untagged records included again.
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var people = document.querySelector('.report-recordcard');
      return !!people && people.querySelectorAll('tbody tr').length === 2;
    })()`, "turning every tag back on never restored the untagged records");
    assert.equal((await readCatalog(browser)).cards[0].rows[1][1].none, true);

    // The Filter narrows the records exactly as it narrows every report view.
    await browser.evaluate(`(function () {
      var input = document.getElementById('filter-input');
      input.value = 'Ben';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await until(browser, `(function () {
      var cards = [].slice.call(document.querySelectorAll('.report-recordcard'));
      if (cards.length !== 3) return false;
      var names = cards.map(function (card) {
        return [].slice.call(card.querySelectorAll('tbody tr td:first-child')).map(function (td) { return td.textContent.trim(); }).join(',');
      });
      return names.join('|') === 'Ben Okafor|Solo|Second job';
    })()`, "the Filter never narrowed the record cards to Ben");
    const filtered = await readCatalog(browser);
    assert.deepEqual(filtered.cards.map((c) => c.rows.map((r) => r[0].text)), [
      ["Ben Okafor"], ["Solo"], ["Second job"]
    ]);
    assert.ok(Math.abs(filtered.chooserRect.height - chooserHeight) <= 0.5,
      "the chooser height moved under the Filter");

    // Under the Filter, a selected tag no remaining record carries is the
    // no-matches clear state.
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'Nothing is selected yet - tick the tags the records should match.';
    })`, "clearing every tag under the Filter never drew none-selected");
    await clickChip(browser, ".report-tags--tags", "api:Identity");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'No records match the selected tags.';
    })`, "the no-matches state never drew");
    const noMatches = await browser.evaluate(`(function () {
      return {
        cards: document.querySelectorAll('.report-recordcard').length,
        chooser: document.querySelectorAll('.report-taghead').length,
        controls: document.querySelectorAll('.report-tagcontrols').length
      };
    })()`);
    assert.equal(noMatches.cards, 0, "record cards drew when no record matched");
    assert.equal(noMatches.chooser, 1);
    assert.equal(noMatches.controls, 1);

    // Clearing the Filter brings back the records the one selected tag matches.
    await click(browser, "#filter-clear");
    await until(browser, `(function () {
      var people = document.querySelector('.report-recordcard');
      return !!people && people.querySelectorAll('tbody tr').length === 1;
    })()`, "clearing the Filter never restored the matching records");
    await clickChip(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var people = document.querySelector('.report-recordcard');
      return !!people && people.querySelectorAll('tbody tr').length === 2;
    })()`, "all tags on never restored every record");

    // Show archived draws the archived records in all three tables; the
    // absence Project and its Assignment still never appear.
    await click(browser, "#options-btn");
    await until(browser, "!!document.getElementById('option-archived')", "Show archived never opened");
    await click(browser, "#option-archived");
    await until(browser, `(function () {
      var people = document.querySelector('.report-recordcard');
      return !!people && people.textContent.indexOf('Cleo Sato') !== -1;
    })()`, "Show archived never drew the archived Person");
    const shown = await readCatalog(browser);
    assert.deepEqual(shown.cards[0].rows.map((r) => r[0].text), ["Anna Meier", "Ben Okafor", "Cleo Sato"]);
    assert.deepEqual(shown.cards[1].rows.map((r) => r[0].text), ["Atlas", "Old Project", "Solo"]);
    assert.deepEqual(shown.cards[2].rows.map((r) => r[0].text), ["Second job", "an unnamed Assignment", "Old work"]);
    assert.equal(JSON.stringify(shown.cards).includes("Absence"), false);
    assert.equal(shown.cards[1].rows.some((r) => r[0].text === "Annual Leave"), false);
    assert.equal(shown.cards[2].rows.some((r) => r[0].text === "Time off"), false);
    // Cleo's stored weighted tag prints as stored, with its identity colour.
    const cleoChips = shown.cards[0].rows[2][1].chips;
    assert.deepEqual(cleoChips.map((c) => c.text), ["api:Old:100"]);
    assert.equal(cleoChips[0].title, "api:Old:100");
    assert.equal(cleoChips[0].swatch, shown.chooserChipColours["api:Old"]);

    // Turning Show archived back off hides them again.
    await click(browser, "#options-btn");
    await until(browser, "!!document.getElementById('option-archived')", "Show archived never reopened");
    await click(browser, "#option-archived");
    await until(browser, `(function () {
      var people = document.querySelector('.report-recordcard');
      return !!people && people.textContent.indexOf('Cleo Sato') === -1 &&
        people.querySelectorAll('tbody tr').length === 2;
    })()`, "turning Show archived off never hid the archived Person again");
  } finally {
    await browser.kill();
  }
});
