/*
 * The merged By person view measured in a browser: one rail entry and one
 * Table-only section under its own remembered measure, compact shared columns,
 * the People-tag chooser sharing its selection with the Tag matrix's People
 * level, the
 * allow-list filter and its filtered totals, both clear states, and a header
 * whose measure switch is top-aligned with the title and right-aligned with the
 * table content while the chooser takes its own full-width row below.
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

const tempDir = scratch("report-person-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

/*
 * January 2026 at Month zoom: 22 weekdays. Anna offers 22 days, Ben 11 (half
 * time), Cleo 22 and Dana none. Anna and Ben are each on Solar at a full
 * Allocation, so Anna's 22 days are 100% of her own offer and Ben's 22 are
 * 200%; Cleo has no work; Dana offers nothing. The plan total is 44 FTE-days
 * over 55 offered, 80% utilisation.
 *
 * People tags: Anna carries weighted team:Core:60 and skill:Python:40, Ben
 * carries team:Ops and skill:Python, Cleo carries no tag, Dana carries
 * team:Core. Colours mark team under the people key.
 */
function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: ["team:Core:60", "skill:Python:40"], note: "" },
      { id: "ben", name: "Ben Okafor", availability: 50, location: "Berlin", tags: ["team:Ops", "skill:Python"], note: "" },
      { id: "cleo", name: "Cleo Sato", availability: 100, location: "Berlin", tags: [], note: "" },
      { id: "dana", name: "Dana Weiss", availability: 100, location: "Berlin", tags: ["team:Core"], note: "" }
    ],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: [], notes: "" },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [], note: "" },
      { id: "a2", projectId: "solar", personId: "ben", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [], note: "" },
      { id: "a3", projectId: "leave", personId: "dana", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [], note: "" }
    ],
    holidays: [],
    milestones: [],
    tagColours: { keys: { people: "team" }, colours: { "team:Core": 1, "team:Ops": 2 } }
  };
}

async function startApp(view) {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: view || {
      reportView: "by-person",
      reportZoom: "month",
      reportPersonMeasure: "fte"
    }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, configFile };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitNode(check, failure, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await check()) return;
    } catch (_) { /* not there yet */ }
    await sleep(100);
  }
  throw new Error(failure);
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

async function clickChipByText(browser, row, text) {
  const clicked = await browser.evaluate(`(function () {
    var chips = [].slice.call(document.querySelectorAll(${JSON.stringify(row)} + " .report-tag--choice"));
    var chip = chips.find(function (c) { return c.textContent.trim() === ${JSON.stringify(text)}; });
    if (!chip) return false;
    chip.click();
    return true;
  })()`);
  assert.equal(clicked, true, "no chip " + text + " in " + row);
}

async function clickNav(browser, label) {
  const clicked = await browser.evaluate(`(function () {
    var item = [].slice.call(document.querySelectorAll('.report-nav__item')).find(function (entry) {
      return entry.querySelector('.stack__name').textContent.trim() === ${JSON.stringify(label)};
    });
    if (!item) return false;
    item.click();
    return true;
  })()`);
  assert.equal(clicked, true, "no report rail entry " + label);
}

async function personTable(browser) {
  return browser.evaluate(`(function () {
    var table = document.querySelector('.report-personcard .report-table');
    if (!table) return null;
    return {
      heads: [].slice.call(table.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
      titles: [].slice.call(table.querySelectorAll('thead th')).map(function (th) {
        return { text: th.textContent, title: th.title };
      }),
      rows: [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
        return {
          cells: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; }),
          over: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.classList.contains('is-over'); }),
          swatches: tr.querySelectorAll('.report-name__swatch').length
        };
      })
    };
  })()`);
}

async function waitChip(browser, row, text, state) {
  await until(browser, `(function () {
    var chips = [].slice.call(document.querySelectorAll(${JSON.stringify(row)} + " .report-tag--choice"));
    var chip = chips.find(function (c) { return c.textContent.trim() === ${JSON.stringify(text)}; });
    return !!chip && chip.getAttribute('data-state') === ${JSON.stringify(state)};
  })()`, text + " never redrew " + state + " in " + row);
}

async function chipStates(browser) {
  return browser.evaluate(`(function () {
    function read(row) {
      return [].slice.call(document.querySelectorAll(row + ' .report-tag--choice')).map(function (c) {
        return { text: c.textContent.trim(), state: c.getAttribute('data-state'), pressed: c.getAttribute('aria-pressed') };
      });
    }
    return { keys: read('.report-tags--keys'), tags: read('.report-tags--tags') };
  })()`);
}

async function subtitleBox(browser, contentSelector) {
  return browser.evaluate(`(function () {
    var sub = document.querySelector('.report__sub');
    var heading = document.querySelector('.report__heading');
    var content = ${contentSelector ? "document.querySelector(" + JSON.stringify(contentSelector) + ")" : "null"};
    if (!sub || !heading) return null;
    var range = document.createRange();
    range.selectNodeContents(sub);
    var tops = [];
    [].slice.call(range.getClientRects()).forEach(function (r) {
      if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) {
        tops.push(r.top);
      }
    });
    var cs = getComputedStyle(sub);
    return {
      text: sub.textContent,
      lines: tops.length,
      top: sub.getBoundingClientRect().top,
      height: sub.getBoundingClientRect().height,
      lineHeight: parseFloat(cs.lineHeight),
      scrollHeight: sub.scrollHeight,
      clientHeight: sub.clientHeight,
      contentTop: content ? content.getBoundingClientRect().top : null
    };
  })()`);
}

test("the merged By person view measured in the browser", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-persontable", "/report.html");

    /* --- one rail entry, table-only, its own measure in the header -------- */
    const initial = await browser.evaluate(`(function () {
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      }
      var nav = [].slice.call(document.querySelectorAll('.report-nav__item .stack__name'))
        .map(function (n) { return n.textContent.trim(); });
      var controls = document.querySelector('.report-tagcontrols');
      var bar = document.querySelector('.report-tagbar');
      var header = document.querySelector('.report__header');
      var groups = [].slice.call(document.querySelectorAll('.report-mode'));
      var heading = document.querySelector('.report__heading');
      var sub = document.querySelector('.report__sub');
      var content = document.querySelector('.report-persontable');
      var head = document.querySelector('.report-taghead');
      var rows = document.querySelectorAll('.report-taghead__row');
      return {
        nav: nav,
        current: document.querySelector('.report-nav__item[aria-current] .stack__name').textContent.trim(),
        heading: heading.textContent,
        subText: sub.textContent,
        groupCount: groups.length,
        measureLabels: [].slice.call(groups[0].querySelectorAll('.report-mode__btn')).map(function (b) { return b.textContent.trim(); }),
        measurePressed: [].slice.call(groups[0].querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modeSwitch: !!document.querySelector('.report-mode[aria-label="Display"]'),
        areaCards: document.querySelectorAll('.report-area').length,
        controls: rect(controls),
        headingRect: rect(heading),
        subRect: rect(sub),
        contentRight: rect(content).right,
        bar: rect(bar),
        headRect: rect(head),
        headerHasControls: header.contains(controls),
        barHasControls: bar.contains(controls),
        chooserRows: rows.length,
        keys: [].slice.call(document.querySelectorAll('.report-tags--keys .report-tag--choice')).map(function (c) { return c.textContent.trim(); }),
        tags: [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice')).map(function (c) { return c.textContent.trim(); }),
        contentTop: rect(content).top
      };
    })()`);
    assert.deepEqual(initial.nav, [
      "By project", "By person", "By tag",
      "Utilisation", "Tag catalog", "Tag matrix"
    ]);
    assert.equal(initial.current, "By person");
    assert.equal(initial.heading, "FTE-days by person");
    assert.match(initial.subText, /One row per person/);
    assert.match(initial.subText, /Of offer/);
    assert.equal(initial.groupCount, 1, "By person draws a Table/Area switch or a second switch group");
    assert.equal(initial.modeSwitch, false, "By person still draws a Table/Area switch");
    assert.equal(initial.areaCards, 0);
    assert.deepEqual(initial.measureLabels, ["FTE-days", "Allocation", "Cost"]);
    assert.deepEqual(initial.measurePressed, ["true", "false", "false"]);
    // Header controls sit top-right, top-aligned with the title and right-
    // aligned with the table content; the chooser takes its own full-width row.
    assert.equal(initial.headerHasControls, true);
    assert.equal(initial.barHasControls, false, "the measure switch sits in the chooser row");
    assert.ok(Math.abs(initial.controls.top - initial.headingRect.top) <= 1,
      "the measure switch is not top-aligned with the view title");
    assert.ok(Math.abs(initial.controls.right - initial.contentRight) <= 2,
      "the measure switch is not right-aligned with the table content");
    assert.ok(initial.controls.left >= initial.headingRect.right - 1, "the switch overlaps the title");
    assert.ok(initial.controls.top <= initial.subRect.bottom, "the switch is not in the header");
    assert.ok(Math.abs(initial.headRect.left - initial.bar.left) <= 1 &&
      Math.abs(initial.headRect.right - initial.bar.right) <= 1,
      "the chooser does not take the full width below the header");
    assert.ok(initial.headRect.top >= Math.max(initial.headingRect.bottom, initial.controls.bottom) - 1,
      "the chooser is not below the header");
    assert.deepEqual(initial.keys, ["All", "skill", "team"]);
    assert.deepEqual(initial.tags, ["All", "skill:Python", "team:Core", "team:Ops"]);
    assert.equal(initial.chooserRows, 2);

    /* --- FTE-days table: compact columns, swatches, totals ---------------- */
    const fte = await personTable(browser);
    assert.deepEqual(fte.heads, ["Person", "Jan", "Total", "Of plan", "Of offer"]);
    assert.deepEqual(fte.rows.map((r) => r.cells), [
      ["Anna Meier", "22.0", "22.0", "50%", "100%"],
      ["Ben Okafor", "22.0", "22.0", "50%", "200%"],
      ["Cleo Sato", "\u00b7", "\u00b7", "0%", "0%"],
      ["Dana Weiss", "\u00b7", "\u00b7", "0%", "0%"],
      ["Total", "44.0", "44.0", "100%", "80%"]
    ]);
    // Anna, Ben and Dana wear their team colour slot; untagged Cleo has none,
    // and the Total row carries none.
    assert.deepEqual(fte.rows.map((r) => r.swatches), [1, 1, 0, 1, 0]);
    const titles = Object.fromEntries(fte.titles.map((h) => [h.text, h.title]));
    assert.match(titles.Total, /Total FTE-days over the period/);
    assert.equal(titles["Of plan"], "Share of the plan's total FTE-days.");
    assert.match(titles["Of offer"], /against the FTE-days they offer/);

    /* --- switching to Allocation keeps every column and marks over 100% --- */
    await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      var card = document.querySelector('.report-personcard .report-table');
      return !!h && h.textContent.trim() === 'Allocation by person' && !!card &&
        [].slice.call(card.querySelectorAll('thead th')).map(function (th) { return th.textContent; }).join(',') === 'Person,Jan,Total,Of plan,Of offer';
    })()`, "Allocation measure never switched the heading and columns");
    const alloc = await personTable(browser);
    assert.deepEqual(alloc.heads, ["Person", "Jan", "Total", "Of plan", "Of offer"]);
    assert.deepEqual(alloc.rows.map((r) => r.cells), [
      ["Anna Meier", "100%", "100%", "50%", "100%"],
      ["Ben Okafor", "200%", "200%", "50%", "200%"],
      ["Cleo Sato", "0%", "0%", "0%", "0%"],
      ["Dana Weiss", "-", "-", "0%", "-"],
      ["Total", "80%", "80%", "100%", "80%"]
    ]);
    // Ben's own 200% is marked in each cell that carries it; Dana's no-offer
    // cells read as the dash; Of plan is never marked over.
    assert.equal(alloc.rows[1].over[1], true);
    assert.equal(alloc.rows[1].over[2], true);
    assert.equal(alloc.rows[1].over[4], true);
    assert.equal(alloc.rows[3].cells[1], "-");
    assert.equal(alloc.rows[1].over[3], false);
    assert.equal(alloc.rows[4].over[4], false);
    const allocTitles = Object.fromEntries(alloc.titles.map((h) => [h.text, h.title]));
    assert.match(allocTitles.Total, /own offer|matching people's offer/);
    assert.match(allocTitles.Total, /over-allocation/);
    assert.equal(allocTitles["Of plan"], "Share of the plan's total FTE-days.");
    assert.match(allocTitles["Of offer"], /against the FTE-days they offer/);

    /* --- filter to skill:Python: Anna and Ben only, matching totals -------- */
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      return [].slice.call(document.querySelectorAll('.report-tag--choice')).every(function (c) {
        return c.getAttribute('data-state') === 'off';
      });
    })()`, "Tags All never cleared every chip");
    await clickChipByText(browser, ".report-tags--tags", "skill:Python");
    await until(browser, `(function () {
      var table = document.querySelector('.report-personcard .report-table');
      if (!table) return false;
      var names = [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) { return tr.querySelector('td').textContent; });
      return names.join(',') === 'Anna Meier,Ben Okafor,Total';
    })()`, "the filter never narrowed to the matching people");

    const filtered = await personTable(browser);
    // Matching offer is 33 FTE-days: 44 allocated over 33 is 133%, marked over
    // 100%, while Of plan stays the whole plan's 100%. Rows keep own-offer shares.
    assert.deepEqual(filtered.rows.map((r) => r.cells), [
      ["Anna Meier", "100%", "100%", "50%", "100%"],
      ["Ben Okafor", "200%", "200%", "50%", "200%"],
      ["Total", "133%", "133%", "100%", "133%"]
    ]);
    assert.equal(filtered.rows[2].over[1], true, "the matching 133% bucket share is not marked over");
    assert.equal(filtered.rows[2].over[2], true, "the matching 133% total is not marked over");
    assert.equal(filtered.rows[2].over[4], true, "the matching 133% Of offer is not marked over");
    assert.equal(filtered.rows[2].over[3], false, "Of plan is never marked over");
    assert.match((await subtitleBox(browser, ".report-persontable")).text, /matching person/);
    assert.match((await subtitleBox(browser, ".report-persontable")).text, /matching FTE-days over the matching people's offer/);
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportPersonMeasure === "allocation";
    }, "the By person measure was not stored as a view setting");

    /* --- the shared choice reaches the Tag matrix and back ----------------- */
    await clickNav(browser, "Tag matrix");
    await until(browser, "!!document.querySelector('.report-table--coverage')", "the Tag matrix never drew");
    const byTagStates = await chipStates(browser);
    assert.deepEqual(byTagStates, await chipStates(browser));
    assert.equal(byTagStates.tags.find((c) => c.text === "skill:Python").state, "on");
    assert.equal(byTagStates.tags.find((c) => c.text === "team:Core").state, "off");
    assert.equal(byTagStates.tags.find((c) => c.text === "team:Ops").state, "off");
    const tagColumns = await browser.evaluate(`[].slice.call(document.querySelectorAll('.report-table--coverage thead th')).map(function (th) { return th.textContent; })`);
    assert.deepEqual(tagColumns, ["Person", "skill"]);
    // A tick in the Tag matrix reaches By person's chips and rows in turn.
    await clickChipByText(browser, ".report-tags--tags", "team:Ops");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(path.join(path.dirname(app.configFile), "plan.json"), "utf8"));
      return raw.tagSplit && raw.tagSplit.off && raw.tagSplit.off.slice().sort().join(",") === "team:Core";
    }, "the Tag matrix did not update the shared off list");
    await clickNav(browser, "By person");
    await until(browser, "!!document.querySelector('.report-personcard')", "By person never returned");
    await waitChip(browser, ".report-tags--tags", "team:Ops", "on");
    const back = await personTable(browser);
    assert.deepEqual(back.rows.map((r) => r.cells[0]), ["Anna Meier", "Ben Okafor", "Total"]);

    /* --- the two clear states --------------------------------------------- */
    // The row is partly selected: one press of All turns every tag on, and the
    // next clears them all.
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      return [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice')).every(function (c) {
        return c.getAttribute('data-state') === 'on';
      });
    })()`, "Tags All never turned the whole row back on");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      return [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
        return n.textContent === 'Nothing is selected yet - tick the tags the people should match.';
      });
    })()`, "clearing every tag never drew the By person none-selected state");
    let cleared = await browser.evaluate(`(function () {
      return {
        table: document.querySelectorAll('.report-persontable').length,
        chooser: document.querySelectorAll('.report-taghead').length,
        controls: document.querySelectorAll('.report-tagcontrols').length,
        allOff: [].slice.call(document.querySelectorAll('.report-tag--choice')).every(function (c) {
          return c.getAttribute('data-state') === 'off';
        })
      };
    })()`);
    assert.equal(cleared.table, 0, "a person table drew with nothing selected");
    assert.equal(cleared.chooser, 1);
    assert.equal(cleared.controls, 1);
    assert.equal(cleared.allOff, true);
    // Tags All again turns every tag back on, untagged Cleo included.
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var table = document.querySelector('.report-personcard .report-table');
      if (!table) return false;
      var names = [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) { return tr.querySelector('td').textContent; });
      return names.join(',') === 'Anna Meier,Ben Okafor,Cleo Sato,Dana Weiss,Total';
    })()`, "turning every tag back on never restored all people including the untagged one");

    // Filter to Cleo alone, then select skill:Python alone: no Person matches.
    await browser.evaluate(`(function () {
      var input = document.getElementById('filter-input');
      input.value = 'Cleo';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await until(browser, `(function () {
      var table = document.querySelector('.report-personcard .report-table');
      if (!table) return false;
      var names = [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) { return tr.querySelector('td').textContent; });
      return names.join(',') === 'Cleo Sato,Total';
    })()`, "the Filter never narrowed By person to Cleo");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await clickChipByText(browser, ".report-tags--tags", "skill:Python");
    await until(browser, `(function () {
      return [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
        return n.textContent === 'No people match the selected tags.';
      });
    })()`, "the no-matches state never drew");
    cleared = await browser.evaluate(`(function () {
      return {
        table: document.querySelectorAll('.report-persontable').length,
        chooser: document.querySelectorAll('.report-taghead').length,
        controls: document.querySelectorAll('.report-tagcontrols').length
      };
    })()`);
    assert.equal(cleared.table, 0, "a table drew when no selected tag matched the Filtered People");
    assert.equal(cleared.chooser, 1);
    assert.equal(cleared.controls, 1);
    await clickPage(browser, "#filter-clear");
    await until(browser, `(function () {
      var table = document.querySelector('.report-personcard .report-table');
      if (!table) return false;
      var names = [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) { return tr.querySelector('td').textContent; });
      return names.join(',') === 'Anna Meier,Ben Okafor,Total';
    })()`, "clearing the Filter never restored the matching people");

    /* --- subtitle stays within its two rows across measure and filter ----- */
    await clickPage(browser, '.report-mode__btn[data-measure="fte"]');
    await until(browser, `document.querySelector('.report__heading').textContent.trim() === 'FTE-days by person'`,
      "FTE-days measure never returned");
    async function combo(measure, content) {
      await clickPage(browser, '.report-mode__btn[data-measure="' + measure + '"]');
      const heading = measure === "fte" ? "FTE-days by person" : "Allocation by person";
      await until(browser, `(function () {
        var h = document.querySelector('.report__heading');
        return !!h && h.textContent.trim() === ${JSON.stringify(heading)} && !!document.querySelector(${JSON.stringify(content)});
      })()`, heading + " never drew");
      return subtitleBox(browser, content);
    }
    for (const width of [1400, 1280]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width: width, height: 900, deviceScaleFactor: 1, mobile: false });
      await until(browser, "!!document.querySelector('.report-persontable')", "the table never laid out at " + width);
      const rowsMeasured = [];
      // Filtered state (skill:Python only): both measures.
      rowsMeasured.push(Object.assign({ label: "filtered fte" }, await combo("fte", ".report-persontable")));
      rowsMeasured.push(Object.assign({ label: "filtered allocation" }, await combo("allocation", ".report-persontable")));
      // All People: turn every tag on, both measures.
      await clickChipByText(browser, ".report-tags--tags", "All");
      await until(browser, `(function () {
        var table = document.querySelector('.report-personcard .report-table');
        if (!table) return false;
        return table.querySelectorAll('tbody tr').length === 5;
      })()`, "all people never returned");
      rowsMeasured.push(Object.assign({ label: "all fte" }, await combo("fte", ".report-persontable")));
      rowsMeasured.push(Object.assign({ label: "all allocation" }, await combo("allocation", ".report-persontable")));
      // Filter again for the next width's filtered state.
      await clickChipByText(browser, ".report-tags--tags", "All");
      await clickChipByText(browser, ".report-tags--tags", "skill:Python");
      await until(browser, `(function () {
        var table = document.querySelector('.report-personcard .report-table');
        if (!table) return false;
        return table.querySelectorAll('tbody tr').length === 3;
      })()`, "filtered people never returned");
      const base = rowsMeasured[0];
      rowsMeasured.forEach((row) => {
        const where = "By person " + row.label + " at " + width + "px";
        assert.ok(row.lines >= 1 && row.lines <= 2, where + " wraps to " + row.lines + " rows: " + row.text);
        assert.ok(row.scrollHeight <= row.clientHeight + 2, where + " overflows its reserved two rows");
        assert.ok(Math.abs(row.height - row.lineHeight * 2) <= 0.6,
          where + " does not reserve two rows: " + row.height + " vs " + row.lineHeight * 2);
        assert.ok(Math.abs(row.top - base.top) <= 0.5, where + " moved the subtitle top");
        assert.ok(Math.abs(row.contentTop - base.contentTop) <= 0.5,
          where + " moved the table top from " + base.contentTop + " to " + row.contentTop);
      });
      // Header controls still align with title and content after the toggles.
      const aligned = await browser.evaluate(`(function () {
        function rect(el) { var r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }
        var controls = rect(document.querySelector('.report-tagcontrols'));
        var heading = rect(document.querySelector('.report__heading'));
        var sub = rect(document.querySelector('.report__sub'));
        var content = rect(document.querySelector('.report-persontable'));
        function overlaps(a, b) {
          return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
        }
        return {
          top: Math.abs(controls.top - heading.top),
          right: Math.abs(controls.right - content.right),
          titleOverlap: overlaps(controls, heading),
          subOverlap: overlaps(controls, sub)
        };
      })()`);
      assert.ok(aligned.top <= 1, "controls are not top-aligned at " + width + "px");
      assert.ok(aligned.right <= 2, "controls are not right-aligned with the table at " + width + "px");
      assert.equal(aligned.titleOverlap, false, "controls overlap the title at " + width + "px");
      assert.equal(aligned.subOverlap, false, "controls overlap the subtitle at " + width + "px");
    }

    /* --- narrow layout wraps the header without overlap ------------------- */
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 520, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, "!!document.querySelector('.report-persontable')", "the narrow By person table never laid out");
    const narrow = await browser.evaluate(`(function () {
      function rect(el) { var r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }
      var controls = rect(document.querySelector('.report-tagcontrols'));
      var heading = rect(document.querySelector('.report__heading'));
      var sub = rect(document.querySelector('.report__sub'));
      var head = rect(document.querySelector('.report-taghead'));
      var content = rect(document.querySelector('.report-persontable'));
      function overlaps(a, b) {
        return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      }
      return {
        titleOverlap: overlaps(heading, controls),
        subOverlap: overlaps(sub, controls),
        chooserOverlap: overlaps(head, controls),
        contentBelow: content.top >= Math.max(head.bottom, controls.bottom, sub.bottom)
      };
    })()`);
    assert.equal(narrow.titleOverlap, false, "the switch overlaps the title at a narrow width");
    assert.equal(narrow.subOverlap, false, "the switch overlaps the subtitle at a narrow width");
    assert.equal(narrow.chooserOverlap, false, "the switch overlaps the chooser at a narrow width");
    assert.equal(narrow.contentBelow, true, "the narrow content sits under the header and chooser");
  } finally {
    await browser.kill();
  }
});

test("a stored old allocation-by-person selection opens By person under Allocation", { skip: SKIP }, async () => {
  const app = await startApp({ reportView: "allocation-by-person", reportZoom: "month" });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-personcard", "/report.html");
    const read = await browser.evaluate(`(function () {
      return {
        current: document.querySelector('.report-nav__item[aria-current] .stack__name').textContent.trim(),
        heading: document.querySelector('.report__heading').textContent.trim(),
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modeSwitch: !!document.querySelector('.report-mode[aria-label="Display"]')
      };
    })()`);
    assert.equal(read.current, "By person");
    assert.equal(read.heading, "Allocation by person");
    assert.deepEqual(read.measurePressed, ["false", "true", "false"]);
    assert.equal(read.modeSwitch, false);
  } finally {
    await browser.kill();
  }
});
