/*
 * The By tag report's People level with absolute Person tag weights (issue
 * #360), measured in a browser: the 60% Availability Person with weights 30 and
 * 20 draws Architect, Design and the neutral Unattributed residual last in the
 * table and area legend, the chooser offers no Unattributed chip, and switching
 * a tag off keeps the residual while the key block stays visible.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("report-by-tag-people-weights-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

/*
 * January 2026 at Month zoom: 22 weekdays. Anna offers 60% Availability and is
 * on Solar at 100% for the whole month, so she has 22 planned FTE-days over an
 * offer of 13.2. Her absolute skill weights are Architect 30 and Design 20:
 * Architect gets 30/60 = 11.0, Design 20/60 = 7.3, and the 10 points below
 * Availability put 10/60 = 3.7 in Unattributed, subtotal 22.0.
 */
function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 60, location: "Berlin",
        tags: ["skill:Architect:30", "skill:Design:20"], note: "" }
    ],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: [] }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna",
        start: "2026-01-01", end: "2026-01-31", share: 100, tags: [], note: "" }
    ],
    holidays: []
  };
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: {
      reportView: "by-tag",
      reportZoom: "month",
      reportTagLevel: "people",
      reportTagMode: "table",
      reportTagMeasure: "fte"
    }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, planFile };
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

async function clickChipByText(browser, row, text) {
  const ok = await browser.evaluate(`(function () {
    var chips = [].slice.call(document.querySelectorAll(${JSON.stringify(row)} + " .report-tag--choice"));
    var chip = chips.find(function (c) { return c.textContent.trim() === ${JSON.stringify(text)}; });
    if (!chip) return false;
    chip.click();
    return true;
  })()`);
  assert.equal(ok, true, "no chip " + text + " in " + row);
}

async function readTagCards(browser) {
  return browser.evaluate(`(function () {
    var cards = [].slice.call(document.querySelectorAll('.report-tagcard')).map(function (card) {
      var rows = [].slice.call(card.querySelectorAll('tbody tr'));
      return {
        key: card.querySelector('.report-card__key').textContent,
        rows: rows.map(function (tr) {
          var name = tr.querySelector('.report-name');
          return {
            cells: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; }),
            title: name ? name.title : "",
            swatches: tr.querySelectorAll('.report-name__swatch').length
          };
        })
      };
    });
    var total = document.querySelector('.report-tagcards__total tbody tr');
    return {
      heading: document.querySelector('.report__heading').textContent.trim(),
      cards: cards,
      total: total ? [].slice.call(total.querySelectorAll('td')).map(function (td) { return td.textContent; }) : null
    };
  })()`);
}

function chartsFitted() {
  return `(function () {
    var hosts = [].slice.call(document.querySelectorAll('.report-area__plot'));
    if (hosts.length === 0) return false;
    return hosts.every(function (h) {
      var svg = h.querySelector('.report-area__chart');
      return !!svg && Math.round(h.clientWidth) > 0 &&
        Number(svg.getAttribute('width')) === Math.round(h.clientWidth);
    });
  })()`;
}

test("the People level splits absolute weights and draws Unattributed last in table, area and legend", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-tagcards", "/report.html");

    // FTE-days table: Architect, Design, then Unattributed last before the
    // subtotal; the residual row has no swatch and explains itself on hover.
    const fte = await readTagCards(browser);
    assert.equal(fte.heading, "FTE-days by tag");
    assert.deepEqual(fte.cards.map((c) => c.key), ["skill"]);
    assert.deepEqual(fte.cards[0].rows.map((r) => r.cells), [
      ["Architect", "11.0", "11.0", "50%"],
      ["Design", "7.3", "7.3", "33%"],
      ["Unattributed", "3.7", "3.7", "17%"],
      ["skill total", "22.0", "22.0", "100%"]
    ]);
    const residual = fte.cards[0].rows[2];
    assert.match(residual.title, /Weight points below Availability: 10 on 1 person/);
    assert.equal(residual.swatches, 0);
    assert.deepEqual(fte.total, ["Total", "22.0", "22.0", "100%"]);

    // The chooser offers tags only; Unattributed is not a tag chip.
    const chips = await browser.evaluate(`[].slice.call(
      document.querySelectorAll('.report-tags--tags .report-tag--choice')
    ).map(function (c) { return c.textContent.trim(); })`);
    assert.equal(chips.includes("Unattributed"), false);
    assert.deepEqual(chips.filter((c) => c !== "All").sort(), ["skill:Architect", "skill:Design"]);

    // Allocation: the same rows over the whole-plan offer of 13.2 FTE-days,
    // with Unattributed included in the key subtotal and the plan total.
    await click(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, "document.querySelector('.report__heading').textContent.trim() === 'Allocation by tag'",
      "Allocation heading never drew");
    const alloc = await readTagCards(browser);
    assert.deepEqual(alloc.cards[0].rows.map((r) => r.cells), [
      ["Architect", "83%", "83%", "50%"],
      ["Design", "56%", "56%", "33%"],
      ["Unattributed", "28%", "28%", "17%"],
      ["skill total", "167%", "167%", "100%"]
    ]);
    assert.deepEqual(alloc.total, ["Total", "167%", "167%", "100%"]);

    // Area mode under Allocation: three bands in table order, Unattributed
    // last, neutral fill, and its legend item carries the explanatory title.
    await click(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, chartsFitted(), "the People Allocation area chart never drew");
    const area = await browser.evaluate(`(function () {
      var card = document.querySelector('.report-areagrid .report-area');
      return {
        key: card.querySelector('.report-card__key').textContent,
        legend: [].slice.call(card.querySelectorAll('.report-area__legend-item')).map(function (i) {
          return { label: i.textContent.trim(), title: i.title };
        }),
        fills: [].slice.call(card.querySelectorAll('.report-area__band')).map(function (p) {
          return p.style.fill;
        })
      };
    })()`);
    assert.equal(area.key, "skill");
    assert.deepEqual(area.legend.map((i) => i.label), ["Architect", "Design", "Unattributed"]);
    assert.match(area.legend[2].title, /Weight points below Availability/);
    assert.equal(area.fills.length, 3);
    assert.equal(area.fills[2], "var(--rule-strong)");
    assert.notEqual(area.fills[0], area.fills[1]);
    assert.notEqual(area.fills[0], area.fills[2]);

    // Back to Table and FTE-days, then hide Design: its row goes, but the
    // Unattributed residual stays last and the key block keeps drawing.
    await click(browser, '.report-mode__btn[data-mode="table"]');
    await click(browser, '.report-mode__btn[data-measure="fte"]');
    await until(browser, "!!document.querySelector('.report-tagcards')", "People Table never returned");
    await clickChipByText(browser, ".report-tags--tags", "skill:Design");
    await until(browser, `(function () {
      var card = document.querySelector('.report-tagcard');
      if (!card) return false;
      return [].slice.call(card.querySelectorAll('tbody tr')).map(function (tr) {
        return tr.querySelector('td').textContent;
      }).join(',') === 'Architect,Unattributed,skill total';
    })()`, "the skill block did not drop Design while keeping Unattributed");
    const hidden = await readTagCards(browser);
    assert.deepEqual(hidden.cards[0].rows.map((r) => r.cells), [
      ["Architect", "11.0", "11.0", "50%"],
      ["Unattributed", "3.7", "3.7", "17%"],
      ["skill total", "14.7", "14.7", "67%"]
    ]);

    // With every tag of the key off the block disappears as before.
    await clickChipByText(browser, ".report-tags--tags", "skill:Architect");
    await until(browser, "document.querySelectorAll('.report-tagcard').length === 0",
      "the skill block never disappeared when all its tags went off");
    const empty = await browser.evaluate(`[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent.indexOf('Nothing is selected yet') === 0;
    })`);
    assert.equal(empty, true, "the nothing-selected note never drew");
  } finally {
    await browser.kill();
  }
});
