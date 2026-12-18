/*
 * The by-tag report POC measured in a browser: the Table / Area switch sits at
 * the top right of the chips, Table is the default and draws one bordered table
 * card per key, Area draws one stacked area chart card per key with a legend
 * and a working ruler, the chips and zoom still narrow and rebucket, the empty
 * selection still says so, the choice is stored, and narrow windows drop the
 * grid to one column without the switch landing on the chips.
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

const tempDir = scratch("report-area-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

/*
 * January-February 2026 at Month zoom: 22 weekdays in January and 20 in
 * February. Atlas is 50% and carries api:Solar, api:Lunar and skill:Backend;
 * Borealis is 25% with api:Solar and skill:Frontend; Solo is 25% with no tag.
 * The api block is Solar 21 / Lunar 10.5 (31.5 total, 16.5 in January), skill
 * is Backend 21 / Frontend 10.5 (31.5 total), No key is Untagged 10.5, and the
 * plan's own total is 42.
 */
function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-02-28" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: ["api:Solar", "api:Lunar", "skill:Backend"], notes: "" },
      { id: "borealis", name: "Borealis", colour: 1, tags: ["api:Solar", "skill:Frontend"], notes: "" },
      { id: "solo", name: "Solo", colour: 2, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a-atlas", projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-02-28", share: 50, tags: [], note: "" },
      { id: "a-borealis", projectId: "borealis", personId: "anna", start: "2026-01-01", end: "2026-02-28", share: 25, tags: [], note: "" },
      { id: "a-solo", projectId: "solo", personId: "anna", start: "2026-01-01", end: "2026-02-28", share: 25, tags: [], note: "" }
    ],
    holidays: [],
    milestones: [],
    // One configured slot so the configured and fallback colours can both be
    // measured; the rest of the tags fall back in band order.
    tagColours: { colours: { "api:Solar": 3 } }
  };
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: { reportView: "by-tag", reportZoom: "month", reportTagMode: "table" }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    configFile: configFile
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitNode(check, failure, tries = 80) {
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

test("the by-tag Table / Area POC measured in the browser", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-mode", "/report.html");

    /* --- the switch and the default table cards --------------------------- */
    const table = await browser.evaluate(`(function () {
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      }
      var bar = document.querySelector('.report-tagbar');
      var head = document.querySelector('.report-taghead');
      var keysRow = document.querySelector('.report-taghead__row');
      var mode = document.querySelector('.report-mode');
      var btns = [].slice.call(document.querySelectorAll('.report-mode__btn'));
      var cards = [].slice.call(document.querySelectorAll('.report-tagcard'));
      var total = document.querySelector('.report-tablewrap--tagtotal');
      function cardInfo(card) {
        return {
          key: card.querySelector('.report-card__key').textContent,
          sub: card.querySelector('.report-card__sub').textContent,
          thead: [].slice.call(card.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
          names: [].slice.call(card.querySelectorAll('tbody tr')).map(function (tr) { return tr.querySelector('td').textContent; }),
          rowClasses: [].slice.call(card.querySelectorAll('tbody tr')).map(function (tr) { return tr.className; })
        };
      }
      return {
        bar: rect(bar),
        head: rect(head),
        keysRow: rect(keysRow),
        mode: rect(mode),
        cardsTop: rect(cards[0]).top,
        modeRole: mode.getAttribute('role'),
        modeLabel: mode.getAttribute('aria-label'),
        labels: btns.map(function (b) { return b.textContent.trim(); }),
        pressed: btns.map(function (b) { return b.getAttribute('aria-pressed'); }),
        modeFont: getComputedStyle(btns[0]).fontSize,
        chipFont: getComputedStyle(document.querySelector('.report-tag')).fontSize,
        cards: cards.map(cardInfo),
        total: total ? {
          thead: [].slice.call(total.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
          row: [].slice.call(total.querySelectorAll('tbody tr td')).map(function (td) { return td.textContent; })
        } : null,
        areaCards: document.querySelectorAll('.report-area').length
      };
    })()`);

    assert.equal(table.modeRole, "group");
    assert.ok(table.modeLabel, "the switch has no accessible name");
    assert.deepEqual(table.labels, ["Table", "Area"]);
    assert.deepEqual(table.pressed, ["true", "false"]);
    assert.equal(table.modeFont, table.chipFont, "the switch type is not the chip row's");
    // Top right of the chooser, aligned with the Keys row, above the content.
    assert.ok(Math.abs(table.mode.right - table.bar.right) <= 1,
      "the switch is not at the top right of the bar");
    assert.ok(table.mode.left >= table.head.right - 1, "the switch overlaps the chooser");
    assert.ok(Math.abs(table.mode.top - table.keysRow.top) <= 4,
      "the switch is not aligned with the top Keys row");
    assert.ok(table.mode.bottom <= table.cardsTop, "the switch sits below the content");

    // Table is the default: one bordered table card per key, in block order,
    // each with the repeated bucket headings and its own rows and subtotal.
    assert.equal(table.areaCards, 0);
    assert.deepEqual(table.cards.map((c) => c.key), ["api", "skill", "No key"]);
    assert.equal(table.cards[0].sub, "api total 31.5 FTE-days");
    assert.equal(table.cards[1].sub, "skill total 31.5 FTE-days");
    assert.equal(table.cards[2].sub, "No key total 10.5 FTE-days");
    table.cards.forEach((card) => {
      assert.deepEqual(card.thead, ["Tag", "Jan", "Feb", "Total", "Of plan"], card.key + " header");
    });
    assert.deepEqual(table.cards[0].names, ["Solar", "Lunar", "api total"]);
    assert.deepEqual(table.cards[1].names, ["Backend", "Frontend", "skill total"]);
    assert.deepEqual(table.cards[2].names, ["Untagged", "No key total"]);
    assert.match(table.cards[0].rowClasses[2], /report-row--subtotal/);
    // The plan's total stays below the cards, with Total and Of plan intact.
    assert.ok(table.total, "the closing plan Total row is missing");
    assert.deepEqual(table.total.thead, ["Tag", "Jan", "Feb", "Total", "Of plan"]);
    assert.equal(table.total.row[0], "Total");
    assert.equal(table.total.row[table.total.row.length - 1], "100%");
    assert.equal(table.total.row[table.total.row.length - 2], "42.0");

    /* --- switching to Area and the stored setting ------------------------- */
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, "!!document.querySelector('.report-areagrid')", "Area mode never drew its grid");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportTagMode === "area";
    }, "the by-tag display mode was never stored as a view setting");

    const wide = await browser.evaluate(`(function () {
      var cards = [].slice.call(document.querySelectorAll('.report-area'));
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }
      return {
        pressed: [].slice.call(document.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        tableCards: document.querySelectorAll('.report-tagcard').length,
        cards: cards.map(function (c) {
          return {
            key: c.querySelector('.report-card__key').textContent,
            sub: c.querySelector('.report-card__sub').textContent,
            legend: [].slice.call(c.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
            fills: [].slice.call(c.querySelectorAll('.report-area__band')).map(function (p) { return p.style.fill; }),
            chart: !!c.querySelector('svg.report-area__chart'),
            live: !!c.querySelector('[role="status"]'),
            rect: rect(c)
          };
        })
      };
    })()`);
    assert.deepEqual(wide.pressed, ["false", "true"]);
    assert.equal(wide.tableCards, 0);
    assert.deepEqual(wide.cards.map((c) => c.key), ["api", "skill", "No key"]);
    assert.equal(wide.cards[0].sub, "api total 31.5 FTE-days");
    wide.cards.forEach((card) => {
      assert.equal(card.chart, true, card.key + " has no chart");
      assert.equal(card.live, true, card.key + " has no live readout");
    });
    // One stacked band per band, painted in the configured slot where there is
    // one and a distinct fallback slot where there is not; Untagged is neutral.
    assert.deepEqual(wide.cards[0].fills, ["var(--proj-3)", "var(--proj-0)"]);
    assert.deepEqual(wide.cards[1].fills, ["var(--proj-0)", "var(--proj-1)"]);
    assert.deepEqual(wide.cards[2].fills, ["var(--rule-strong)"]);
    assert.deepEqual(wide.cards[0].legend, ["Solar 21.0", "Lunar 10.5"]);
    assert.deepEqual(wide.cards[1].legend, ["Backend 21.0", "Frontend 10.5"]);
    assert.deepEqual(wide.cards[2].legend, ["Untagged 10.5"]);
    // Two columns on a wide report: the first two cards share a top edge and
    // the third starts the next row.
    assert.ok(Math.abs(wide.cards[0].rect.top - wide.cards[1].rect.top) <= 1, "the first two cards are not side by side");
    assert.ok(wide.cards[1].rect.left > wide.cards[0].rect.left, "the second card is not to the right");
    assert.ok(wide.cards[2].rect.top >= wide.cards[0].rect.bottom - 1, "the third card is not on a second row");

    // The choice is remembered: a reload resumes Area mode and its charts.
    await openApp(browser, app.base, 1400, 900, ".report-areagrid", "/report.html");
    const reloaded = await browser.evaluate(`(function () {
      return {
        pressed: [].slice.call(document.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        charts: document.querySelectorAll('.report-area__chart').length
      };
    })()`);
    assert.deepEqual(reloaded.pressed, ["false", "true"]);
    assert.equal(reloaded.charts, 3);

    /* --- narrow layout ----------------------------------------------------- */
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 520, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, `(function () {
      var cards = document.querySelectorAll('.report-areagrid .report-area');
      if (cards.length < 2) return false;
      return cards[1].getBoundingClientRect().top >= cards[0].getBoundingClientRect().bottom - 1;
    })()`, "the narrow grid never dropped to one column");
    const narrow = await browser.evaluate(`(function () {
      var head = document.querySelector('.report-taghead').getBoundingClientRect();
      var mode = document.querySelector('.report-mode').getBoundingClientRect();
      var cards = [].slice.call(document.querySelectorAll('.report-areagrid .report-area')).map(function (c) {
        var r = c.getBoundingClientRect();
        return { left: r.left, top: r.top, bottom: r.bottom };
      });
      function overlaps(a, b) {
        return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      }
      return {
        overlaps: overlaps(head, mode),
        oneColumn: cards.every(function (c, i) { return i === 0 || c.top >= cards[i - 1].bottom - 1; }),
        cards: cards.length
      };
    })()`);
    assert.equal(narrow.overlaps, false, "the switch overlaps the chips at a narrow width");
    assert.equal(narrow.oneColumn, true, "the narrow grid is not one column");
    assert.equal(narrow.cards, 3);
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, `document.querySelectorAll('.report-areagrid .report-area').length === 3 &&
      document.querySelectorAll('.report-areagrid .report-area')[1].getBoundingClientRect().top <
      document.querySelectorAll('.report-areagrid .report-area')[0].getBoundingClientRect().bottom`,
      "the wide grid never returned to two columns");

    /* --- the ruler and readout -------------------------------------------- */
    // January's bucket centre is x=159 of 520; a value of 5 is y=127.5 of 196
    // on the api chart's ceiling of 20, inside the Solar band (0-11).
    const point = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-areagrid .report-area__chart');
      svg.scrollIntoView({ block: 'center' });
      var r = svg.getBoundingClientRect();
      var vb = svg.viewBox.baseVal;
      return {
        x: r.left + (159 / vb.width) * r.width,
        y: r.top + (127.5 / vb.height) * r.height
      };
    })()`);
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none" });
    await until(browser, "document.querySelector('.report-areagrid .report-area__chart').classList.contains('is-reading')",
      "hovering the chart never drew the ruler");
    const hover = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-areagrid .report-area__chart');
      return {
        words: svg.querySelector('.report-chart__readout-text').textContent,
        live: svg.parentNode.querySelector('[role="status"]').textContent,
        x1: svg.querySelector('.report-chart__rule').getAttribute('x1'),
        x2: svg.querySelector('.report-chart__rule').getAttribute('x2')
      };
    })()`);
    assert.equal(hover.words, "Jan: 16.5 FTE-days \u00b7 Solar 11.0");
    assert.equal(hover.live, hover.words, "the live region does not state the readout");
    assert.equal(hover.x1, hover.x2);

    // Leaving the plot puts the ruler and its words away, with nothing stale.
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2, button: "none" });
    await until(browser, `(function () {
      var svg = document.querySelector('.report-areagrid .report-area__chart');
      return !svg.classList.contains('is-reading') &&
        svg.parentNode.querySelector('[role="status"]').textContent === '';
    })()`, "the readout stayed after the pointer left");

    // The keyboard walks the buckets and states each bucket's total.
    const keys = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-areagrid .report-area__chart');
      var words = svg.querySelector('.report-chart__readout-text');
      svg.focus();
      var first = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      var second = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
      var home = words.textContent;
      svg.blur();
      return { first: first, second: second, home: home, hidden: !svg.classList.contains('is-reading') };
    })()`);
    assert.equal(keys.first, "Jan: 16.5 FTE-days");
    assert.equal(keys.second, "Feb: 15.0 FTE-days");
    assert.equal(keys.home, keys.first);
    assert.equal(keys.hidden, true, "the keyboard focus left the readout showing");

    /* --- zoom still rebuckets --------------------------------------------- */
    const before = await browser.evaluate(
      "document.querySelector('.report-areagrid .report-area__band').getAttribute('d').split(' L').length");
    await clickPage(browser, '.zoom__btn[data-zoom="week"]');
    await until(browser,
      "document.querySelector('.report-areagrid .report-area__band') && " +
      "document.querySelector('.report-areagrid .report-area__band').getAttribute('d').split(' L').length > " + before,
      "changing to Week zoom never rebucketed the area charts");
    await clickPage(browser, '.zoom__btn[data-zoom="month"]');
    await until(browser,
      "document.querySelector('.report-areagrid .report-area__band') && " +
      "document.querySelector('.report-areagrid .report-area__band').getAttribute('d').split(' L').length === " + before,
      "changing back to Month zoom never restored the buckets");

    /* --- chips still fold a tag into the residual band and table row ----- */
    await clickChipByText(browser, ".report-tags--tags", "api:Lunar");
    await until(browser, `(function () {
      var cards = [].slice.call(document.querySelectorAll('.report-area'));
      return cards.some(function (c) {
        return c.querySelector('.report-card__key').textContent === 'api' &&
          /Other api tags/.test(c.textContent);
      });
    })()`, "switching off a tag never drew the residual band");
    const folded = await browser.evaluate(`(function () {
      var api = [].slice.call(document.querySelectorAll('.report-area')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'api';
      });
      return {
        legend: [].slice.call(api.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
        fills: [].slice.call(api.querySelectorAll('.report-area__band')).map(function (p) { return p.style.fill; }),
        sub: api.querySelector('.report-card__sub').textContent
      };
    })()`);
    assert.deepEqual(folded.legend, ["Solar 21.0", "Other api tags 10.5"]);
    assert.deepEqual(folded.fills, ["var(--proj-3)", "var(--rule-strong)"]);
    assert.equal(folded.sub, "api total 31.5 FTE-days", "the key subtotal changed with its bands");

    await clickPage(browser, '.report-mode__btn[data-mode="table"]');
    await until(browser, "!!document.querySelector('.report-tagcards')", "switching back to Table never drew its cards");
    const residualRow = await browser.evaluate(`(function () {
      var api = [].slice.call(document.querySelectorAll('.report-tagcard')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'api';
      });
      var rows = [].slice.call(api.querySelectorAll('tbody tr'));
      var row = rows.find(function (tr) { return /Other api tags/.test(tr.textContent); });
      return row ? {
        names: rows.map(function (tr) { return tr.querySelector('td').textContent; }),
        title: row.querySelector('.report-name').title
      } : null;
    })()`);
    assert.ok(residualRow, "the table card draws no residual row for the folded tag");
    assert.deepEqual(residualRow.names, ["Solar", "Other api tags", "api total"]);
    assert.match(residualRow.title, /^Switched off: Lunar 10\.5/);

    /* --- the empty selection still says so in both modes ------------------ */
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var api = [].slice.call(document.querySelectorAll('.report-tagcard')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'api';
      });
      return !!api && !/Other api tags/.test(api.textContent);
    })()`, "the Tags All chip never restored the folded tag");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var notes = [].slice.call(document.querySelectorAll('.report__note'));
      return notes.some(function (n) {
        return n.textContent.indexOf('Nothing is selected yet') === 0;
      });
    })()`, "clearing every tag never drew the empty-selection line");
    const empty = await browser.evaluate(`(function () {
      return {
        cards: document.querySelectorAll('.report-tagcard').length,
        grid: document.querySelectorAll('.report-areagrid').length,
        mode: !!document.querySelector('.report-mode'),
        pressed: [].slice.call(document.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); })
      };
    })()`);
    assert.equal(empty.cards, 0, "table cards are still drawn with nothing selected");
    assert.equal(empty.grid, 0, "area cards are still drawn with nothing selected");
    assert.equal(empty.mode, true, "the switch disappeared with nothing selected");
    assert.deepEqual(empty.pressed, ["true", "false"]);
  } finally {
    await browser.kill();
  }
});
