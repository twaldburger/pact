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
 * February. Atlas is 50% and carries api:Solar, api:Lunar, skill:Backend and
 * the keyless Review; Borealis is 25% with api:Solar and skill:Frontend; Solo
 * is 25% with no tag. The api block is Solar 21 / Lunar 10.5 (31.5 total, 16.5
 * in January), skill is Backend 21 / Frontend 10.5 (31.5 total), No key is
 * Review 21 / Untagged 10.5 (31.5 total), and the plan's own total is 42.
 */
function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-02-28" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: ["api:Solar", "api:Lunar", "skill:Backend", "Review"], notes: "" },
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

async function startApp(options) {
  const opts = options || {};
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(opts.plan || fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: opts.view || { reportView: "by-tag", reportZoom: "month", reportTagMode: "table" }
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

function chartsFitted() {
  return `(function () {
    var hosts = [].slice.call(document.querySelectorAll('.report-area__plot'));
    if (hosts.length === 0) return false;
    return hosts.every(function (h) {
      var svg = h.querySelector('.report-area__chart');
      if (!svg) return false;
      var w = Math.round(h.clientWidth);
      return w > 0 && Number(svg.getAttribute('width')) === w;
    });
  })()`;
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
      var rows = [].slice.call(document.querySelectorAll('.report-taghead__row'));
      var keysRow = rows[0];
      var tagsRow = rows[rows.length - 1];
      var measure = document.querySelector('.report-mode[aria-label="Measure"]');
      var mode = document.querySelector('.report-mode[aria-label="Table or area plot"]');
      var controls = document.querySelector('.report-tagcontrols');
      var btns = [].slice.call(mode.querySelectorAll('.report-mode__btn'));
      var measureBtns = [].slice.call(measure.querySelectorAll('.report-mode__btn'));
      var cards = [].slice.call(document.querySelectorAll('.report-tagcard'));
      var total = document.querySelector('.report-tablewrap--tagtotal');
      var heading = document.querySelector('.report__heading');
      var sub = document.querySelector('.report__sub');
      var content = document.querySelector('.report-tagcards');
      function cardInfo(card) {
        return {
          key: card.querySelector('.report-card__key').textContent,
          head: card.querySelector('.report-card__head').textContent.trim(),
          sub: !!card.querySelector('.report-card__sub'),
          thead: [].slice.call(card.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
          names: [].slice.call(card.querySelectorAll('tbody tr')).map(function (tr) { return tr.querySelector('td').textContent; }),
          cells: [].slice.call(card.querySelectorAll('tbody tr')).map(function (tr) {
            return [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; });
          }),
          rowClasses: [].slice.call(card.querySelectorAll('tbody tr')).map(function (tr) { return tr.className; })
        };
      }
      return {
        bar: rect(bar),
        head: rect(head),
        keysRow: rect(keysRow),
        tagsRow: rect(tagsRow),
        measure: rect(measure),
        mode: rect(mode),
        controls: rect(controls),
        heading: rect(heading),
        sub: rect(sub),
        contentRight: content ? rect(content).right : null,
        barHasControls: bar.contains(controls),
        cardsTop: rect(cards[0]).top,
        modeRole: mode.getAttribute('role'),
        modeLabel: mode.getAttribute('aria-label'),
        measureRole: measure.getAttribute('role'),
        measureLabel: measure.getAttribute('aria-label'),
        labels: btns.map(function (b) { return b.textContent.trim(); }),
        pressed: btns.map(function (b) { return b.getAttribute('aria-pressed'); }),
        measureLabels: measureBtns.map(function (b) { return b.textContent.trim(); }),
        measurePressed: measureBtns.map(function (b) { return b.getAttribute('aria-pressed'); }),
        modeFont: getComputedStyle(btns[0]).fontSize,
        measureFont: getComputedStyle(measureBtns[0]).fontSize,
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
    assert.equal(table.measureRole, "group");
    assert.equal(table.measureLabel, "Measure");
    assert.deepEqual(table.labels, ["Table", "Area"]);
    assert.deepEqual(table.pressed, ["true", "false"]);
    assert.deepEqual(table.measureLabels, ["FTE-days", "Allocation"]);
    assert.deepEqual(table.measurePressed, ["true", "false"]);
    assert.equal(table.modeFont, table.chipFont, "the switch type is not the chip row's");
    assert.equal(table.measureFont, table.chipFont, "the measure switch type is not the chip row's");
    // Two switches side by side in one group at the top-right of the view
    // header, measure first; the chooser keeps its own full-width row below.
    assert.ok(table.measure.right <= table.mode.left - 1, "measure is not left of Table/Area");
    assert.equal(table.barHasControls, false, "the switches still sit in the chooser bar");
    assert.ok(Math.abs(table.controls.top - table.heading.top) <= 1,
      "the switches are not top-aligned with the view title");
    assert.ok(Math.abs(table.controls.right - table.contentRight) <= 2,
      "the control group is not right-aligned with the tag content");
    assert.ok(table.controls.left >= table.heading.right - 1, "the switches overlap the title");
    assert.ok(table.controls.top <= table.sub.bottom, "the switches are not in the header above the subtitle");
    assert.ok(Math.abs(table.head.left - table.bar.left) <= 1 &&
      Math.abs(table.head.right - table.bar.right) <= 1,
      "the chooser does not take the full width below the header");
    assert.ok(table.head.top >= Math.max(table.heading.bottom, table.controls.bottom) - 1,
      "the chooser is not below the header");
    assert.ok(table.controls.top <= table.cardsTop, "the switches sit below the content");

    // Table is the default: one bordered table card per key, in block order,
    // each with the repeated bucket headings and its own rows and subtotal.
    assert.equal(table.areaCards, 0);
    assert.deepEqual(table.cards.map((c) => c.key), ["api", "skill", "No key"]);
    // The card head names the key alone: no subtotal text in any card head.
    table.cards.forEach((card) => {
      assert.equal(card.sub, false, card.key + " card head still carries a subtotal");
      assert.equal(card.head, card.key, card.key + " card head is not just the key");
    });
    table.cards.forEach((card) => {
      assert.deepEqual(card.thead, ["Tag", "Jan", "Feb", "Total", "Of plan"], card.key + " header");
    });
    assert.deepEqual(table.cards[0].names, ["Solar", "Lunar", "api total"]);
    assert.deepEqual(table.cards[1].names, ["Backend", "Frontend", "skill total"]);
    assert.deepEqual(table.cards[2].names, ["Review", "Untagged", "No key total"]);
    assert.match(table.cards[0].rowClasses[2], /report-row--subtotal/);
    // Each key's subtotal row carries its own share of the plan's 42.0 FTE-days
    // in the Of plan column, populated and never blank or NaN.
    assert.deepEqual(table.cards[0].cells[2], ["api total", "16.5", "15.0", "31.5", "75%"]);
    assert.deepEqual(table.cards[1].cells[2], ["skill total", "16.5", "15.0", "31.5", "75%"]);
    assert.deepEqual(table.cards[2].cells[2], ["No key total", "16.5", "15.0", "31.5", "75%"]);
    // The plan's total stays below the cards, with Total and Of plan intact.
    assert.ok(table.total, "the closing plan Total row is missing");
    assert.deepEqual(table.total.thead, ["Tag", "Jan", "Feb", "Total", "Of plan"]);
    assert.equal(table.total.row[0], "Total");
    assert.equal(table.total.row[table.total.row.length - 1], "100%");
    assert.equal(table.total.row[table.total.row.length - 2], "42.0");

    /* --- the split cards share one column geometry ------------------------ */
    // Every table card, the closing Total card included, lines its columns up
    // at the same x at the default Month zoom and at a multi-column zoom, and
    // a Day zoom's overflow scrolls the whole stack together with the name
    // column held sticky rather than one card scrolling out of step.
    async function columns() {
      return browser.evaluate(`(function () {
        var tables = [].slice.call(document.querySelectorAll('.report-tagcards .report-table'));
        return tables.map(function (t) {
          return [].slice.call(t.querySelectorAll('thead th')).map(function (th) {
            var r = th.getBoundingClientRect();
            return { left: r.left, right: r.right, width: r.width };
          });
        });
      })()`);
    }
    function assertAligned(list, label) {
      assert.ok(list.length >= 4, label + ": expected three key cards and the Total card");
      const count = list[0].length;
      list.forEach((cols) => assert.equal(cols.length, count, label + ": column count differs"));
      for (let c = 0; c < count; c++) {
        for (let t = 1; t < list.length; t++) {
          assert.ok(Math.abs(list[t][c].left - list[0][c].left) <= 1.5,
            label + ": column " + c + " left edge differs by more than a pixel");
          assert.ok(Math.abs(list[t][c].right - list[0][c].right) <= 1.5,
            label + ": column " + c + " right edge differs by more than a pixel");
          assert.ok(list[0][c].width > 0, label + ": column " + c + " has no width");
        }
      }
    }
    assertAligned(await columns(), "Month zoom");

    await clickPage(browser, '.zoom__btn[data-zoom="week"]');
    await until(browser,
      "document.querySelectorAll('.report-tagcards .report-table')[0] && " +
      "document.querySelectorAll('.report-tagcards .report-table')[0].querySelectorAll('thead th').length > 5",
      "Week zoom never widened the tag table cards");
    assertAligned(await columns(), "Week zoom");

    await clickPage(browser, '.zoom__btn[data-zoom="day"]');
    await until(browser, `(function () {
      var stack = document.querySelector('.report-tagcards');
      var first = stack && stack.querySelector('.report-table');
      if (!first || first.querySelectorAll('thead th').length < 10) return false;
      return stack.scrollWidth > stack.clientWidth;
    })()`, "Day zoom never overflowed the tag table cards");
    const dayScroll = await browser.evaluate(`(function () {
      var stack = document.querySelector('.report-tagcards');
      stack.scrollLeft = 240;
      return { scrolled: stack.scrollLeft };
    })()`);
    assert.ok(dayScroll.scrolled > 0, "the tag card stack did not scroll horizontally");
    assertAligned(await columns(), "Day zoom scrolled");
    const sticky = await browser.evaluate(`(function () {
      var stack = document.querySelector('.report-tagcards');
      var card = stack.querySelector('.report-tagcard');
      var name = card.querySelector('tbody td.report-table__name');
      var sr = stack.getBoundingClientRect();
      var nr = name.getBoundingClientRect();
      return { offset: nr.left - sr.left };
    })()`);
    assert.ok(Math.abs(sticky.offset) <= 3, "the sticky name column scrolled away with the table");
    await browser.evaluate("document.querySelector('.report-tagcards').scrollLeft = 0");
    await clickPage(browser, '.zoom__btn[data-zoom="month"]');
    await until(browser,
      "document.querySelectorAll('.report-tagcards .report-table')[0] && " +
      "document.querySelectorAll('.report-tagcards .report-table')[0].querySelectorAll('thead th').length === 5",
      "Month zoom never restored the tag table columns");

    /* --- switching to Area and the stored setting ------------------------- */
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, "!!document.querySelector('.report-areagrid')", "Area mode never drew its grid");
    await until(browser, chartsFitted(), "the area charts never fitted their card widths");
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
        pressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        tableCards: document.querySelectorAll('.report-tagcard').length,
        cards: cards.map(function (c) {
          return {
            key: c.querySelector('.report-card__key').textContent,
            head: c.querySelector('.report-card__head').textContent.trim(),
            sub: !!c.querySelector('.report-card__sub'),
            legend: [].slice.call(c.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
            legendTotals: c.querySelectorAll('.report-area__legend-item b').length,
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
    wide.cards.forEach((card) => {
      assert.equal(card.sub, false, card.key + " area card head still carries a subtotal");
      assert.equal(card.head, card.key, card.key + " area card head is not just the key");
      assert.equal(card.chart, true, card.key + " has no chart");
      assert.equal(card.live, true, card.key + " has no live readout");
    });
    // One stacked band per band, painted in the configured slot where there is
    // one and a distinct fallback slot where there is not; Untagged is neutral.
    assert.deepEqual(wide.cards[0].fills, ["var(--proj-3)", "var(--proj-0)"]);
    assert.deepEqual(wide.cards[1].fills, ["var(--proj-0)", "var(--proj-1)"]);
    assert.deepEqual(wide.cards[2].fills, ["var(--proj-0)", "var(--rule-strong)"]);
    // The legend names each band with its swatch and tag name alone, never
    // its FTE-days figure.
    assert.deepEqual(wide.cards[0].legend, ["Solar", "Lunar"]);
    assert.deepEqual(wide.cards[1].legend, ["Backend", "Frontend"]);
    assert.deepEqual(wide.cards[2].legend, ["Review", "Untagged"]);
    wide.cards.forEach((card) => {
      assert.equal(card.legendTotals, 0, card.key + " legend still prints a band total");
    });
    // Two columns on a wide report: the first two cards share a top edge and
    // the third starts the next row.
    assert.ok(Math.abs(wide.cards[0].rect.top - wide.cards[1].rect.top) <= 1, "the first two cards are not side by side");
    assert.ok(wide.cards[1].rect.left > wide.cards[0].rect.left, "the second card is not to the right");
    assert.ok(wide.cards[2].rect.top >= wide.cards[0].rect.bottom - 1, "the third card is not on a second row");

    // The choice is remembered: a reload resumes Area mode and its charts.
    await openApp(browser, app.base, 1400, 900, ".report-areagrid", "/report.html");
    await until(browser, chartsFitted(), "the area charts never fitted their card widths after reload");
    const reloaded = await browser.evaluate(`(function () {
      return {
        pressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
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
      var mode = document.querySelector('.report-tagcontrols').getBoundingClientRect();
      var heading = document.querySelector('.report__heading').getBoundingClientRect();
      var sub = document.querySelector('.report__sub').getBoundingClientRect();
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
        titleOverlap: overlaps(heading, mode),
        subOverlap: overlaps(sub, mode),
        oneColumn: cards.every(function (c, i) { return i === 0 || c.top >= cards[i - 1].bottom - 1; }),
        cards: cards.length
      };
    })()`);
    assert.equal(narrow.overlaps, false, "the switch group overlaps the chips at a narrow width");
    assert.equal(narrow.titleOverlap, false, "the switch group overlaps the title at a narrow width");
    assert.equal(narrow.subOverlap, false, "the switch group overlaps the subtitle at a narrow width");
    assert.equal(narrow.oneColumn, true, "the narrow grid is not one column");
    assert.equal(narrow.cards, 3);
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, `document.querySelectorAll('.report-areagrid .report-area').length === 3 &&
      document.querySelectorAll('.report-areagrid .report-area')[1].getBoundingClientRect().top <
      document.querySelectorAll('.report-areagrid .report-area')[0].getBoundingClientRect().bottom`,
      "the wide grid never returned to two columns");
    await until(browser, chartsFitted(), "the area charts never refitted after the wide grid returned");

    /* --- the ruler and readout -------------------------------------------- */
    // January's bucket centre is the middle of the first of two buckets; a
    // value of 5 is inside the Solar band (0-11) on the api chart's ceiling
    // of 20, at y=127.5 of 196 in the padded CSS-pixel frame.
    const point = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-areagrid .report-area__chart');
      svg.scrollIntoView({ block: 'center' });
      var r = svg.getBoundingClientRect();
      var vb = svg.viewBox.baseVal;
      var plotW = vb.width - 42 - 10;
      var plotH = vb.height - 12 - 30;
      var x = 42 + (plotW / 2) / 2;
      var y = 12 + plotH - (5 / 20) * plotH;
      return {
        x: r.left + (x / vb.width) * r.width,
        y: r.top + (y / vb.height) * r.height
      };
    })()`);
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none" });
    await until(browser, "document.querySelector('.report-areagrid .report-area__chart').classList.contains('is-reading')",
      "hovering the chart never drew the ruler");
    const hover = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-areagrid .report-area__chart');
      return {
        words: svg.querySelector('.report-chart__readout-text').textContent,
        live: svg.closest('.report-area__body').querySelector('[role="status"]').textContent,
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
        svg.closest('.report-area__body').querySelector('[role="status"]').textContent === '';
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

    /* --- plot type stays the app's size on a wide screen ------------------ */
    // The charts draw at their card's measured pixel width, so tick and
    // readout type keep the same rendered size at 1280px and at 2400px and
    // the wide plot's ticks still clear each other.
    async function plotType() {
      return browser.evaluate(`(function () {
        var svg = document.querySelector('.report-areagrid .report-area__chart');
        var ticks = [].slice.call(svg.querySelectorAll('.report-chart__tick'));
        svg.focus();
        var readout = svg.querySelector('.report-chart__readout-text');
        var legend = document.querySelector('.report-areagrid .report-area__legend');
        var mode = document.querySelector('.report-mode[aria-label="Table or area plot"] .report-mode__btn');
        var sr = svg.getBoundingClientRect();
        var box = svg.querySelector('.report-chart__readout-box').getBoundingClientRect();
        var rects = ticks.map(function (t) {
          var r = t.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        });
        var overlaps = 0;
        for (var i = 0; i < rects.length; i++) {
          for (var j = i + 1; j < rects.length; j++) {
            var a = rects[i], b = rects[j];
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) overlaps += 1;
          }
        }
        var tick = ticks[0];
        var out = {
          width: sr.width,
          scale: sr.width / svg.viewBox.baseVal.width,
          tickFont: getComputedStyle(tick).fontSize,
          tickHeight: tick.getBoundingClientRect().height,
          readoutFont: getComputedStyle(readout).fontSize,
          readoutHeight: readout.getBoundingClientRect().height,
          legendFont: getComputedStyle(legend).fontSize,
          modeFont: getComputedStyle(mode).fontSize,
          ticks: ticks.length,
          overlaps: overlaps,
          readoutInside: box.left >= sr.left - 0.5 && box.right <= sr.right + 0.5 &&
            box.top >= sr.top - 0.5 && box.bottom <= sr.bottom + 0.5
        };
        svg.blur();
        return out;
      })()`);
    }
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, chartsFitted(), "the area charts never fitted a 1280px window");
    const normalType = await plotType();
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 2400, height: 1200, deviceScaleFactor: 1, mobile: false });
    await until(browser, `(function () {
      var h = document.querySelector('.report-area__plot');
      var svg = h && h.querySelector('.report-area__chart');
      return !!svg && Number(svg.getAttribute('width')) === Math.round(h.clientWidth) &&
        svg.getBoundingClientRect().width > ${Math.round(normalType.width)} + 100;
    })()`, "the area charts never refitted a 2400px window");
    const wideType = await plotType();
    assert.ok(Math.abs(normalType.scale - 1) <= 0.01, "the 1280px plot is scaled from its pixels");
    assert.ok(Math.abs(wideType.scale - 1) <= 0.01, "the 2400px plot is scaled from its pixels");
    assert.equal(normalType.tickFont, "10px");
    assert.equal(wideType.tickFont, "10px");
    assert.equal(normalType.readoutFont, "10px");
    assert.equal(wideType.readoutFont, "10px");
    assert.ok(Math.abs(normalType.tickHeight - wideType.tickHeight) <= 0.6,
      "tick type changed rendered height between 1280px and 2400px");
    assert.ok(Math.abs(normalType.readoutHeight - wideType.readoutHeight) <= 0.6,
      "readout type changed rendered height between 1280px and 2400px");
    assert.equal(normalType.legendFont, normalType.modeFont, "legend type is not the app's compact type");
    assert.equal(wideType.legendFont, normalType.legendFont, "legend type changed on a wide screen");
    assert.ok(normalType.ticks > 0 && wideType.ticks > 0, "the plot drew no ticks");
    assert.equal(normalType.overlaps, 0, "tick labels overlap at 1280px");
    assert.equal(wideType.overlaps, 0, "tick labels overlap at 2400px");
    assert.equal(normalType.readoutInside, true, "the readout leaves the plot at 1280px");
    assert.equal(wideType.readoutInside, true, "the readout leaves the plot at 2400px");
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, chartsFitted(), "the area charts never refitted after the wide check");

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

    /* --- chips list the selected tags only, in both modes ---------------- */
    // Deselect one tag: its band and row go and the block's subtotal shrinks
    // to the tags still selected, with no Other residual standing in for it.
    await clickChipByText(browser, ".report-tags--tags", "api:Lunar");
    await until(browser, `(function () {
      var api = [].slice.call(document.querySelectorAll('.report-area')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'api';
      });
      return !!api && api.querySelectorAll('.report-area__band').length === 1;
    })()`, "switching off a tag never removed its band");
    const folded = await browser.evaluate(`(function () {
      var cards = [].slice.call(document.querySelectorAll('.report-area'));
      var api = cards.find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'api';
      });
      return {
        keys: cards.map(function (c) { return c.querySelector('.report-card__key').textContent; }),
        legend: [].slice.call(api.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
        fills: [].slice.call(api.querySelectorAll('.report-area__band')).map(function (p) { return p.style.fill; }),
        head: api.querySelector('.report-card__head').textContent.trim(),
        residual: /Other api tags/.test(document.querySelector('.report-areagrid').textContent)
      };
    })()`);
    assert.deepEqual(folded.keys, ["api", "skill", "No key"]);
    assert.deepEqual(folded.legend, ["Solar"]);
    assert.deepEqual(folded.fills, ["var(--proj-3)"]);
    assert.equal(folded.head, "api", "the area card head should name the key alone");
    assert.equal(folded.residual, false, "the area cards still draw an Other residual band");

    await clickPage(browser, '.report-mode__btn[data-mode="table"]');
    await until(browser, "!!document.querySelector('.report-tagcards')", "switching back to Table never drew its cards");
    const shrunk = await browser.evaluate(`(function () {
      var api = [].slice.call(document.querySelectorAll('.report-tagcard')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'api';
      });
      var rows = [].slice.call(api.querySelectorAll('tbody tr'));
      var subtotal = rows[rows.length - 1];
      return {
        names: rows.map(function (tr) { return tr.querySelector('td').textContent; }),
        subtotalCells: [].slice.call(subtotal.querySelectorAll('td')).map(function (td) { return td.textContent; }),
        residual: /Other api tags/.test(document.querySelector('.report-tagcards').textContent)
      };
    })()`);
    assert.deepEqual(shrunk.names, ["Solar", "api total"]);
    assert.equal(shrunk.subtotalCells[3], "21.0", "the api subtotal did not shrink to the selected tag");
    // Its Of plan share follows the shown subtotal: 21.0 of the plan's 42.0.
    assert.equal(shrunk.subtotalCells[4], "50%", "the api subtotal's Of plan share did not follow the filter");
    assert.equal(shrunk.residual, false, "the table cards still draw an Other residual row");

    // A whole key off: pressing api turns its partly-off tags back on, and the
    // second press turns every api tag off, removing the api card entirely in
    // both modes.
    await clickChipByText(browser, ".report-tags--keys", "api");
    await until(browser, `(function () {
      var api = [].slice.call(document.querySelectorAll('.report-tagcard')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'api';
      });
      return !!api && api.querySelectorAll('tbody tr').length === 3;
    })()`, "the api key chip never restored its tags");
    await clickChipByText(browser, ".report-tags--keys", "api");
    await until(browser, `(function () {
      var cards = [].slice.call(document.querySelectorAll('.report-tagcard'));
      return cards.length === 2 && !cards.some(function (c) {
        return c.querySelector('.report-card__key').textContent === 'api';
      });
    })()`, "deselecting a whole key never removed its table card");
    const noApiTable = await browser.evaluate(`[].slice.call(document.querySelectorAll('.report-tagcard')).map(function (c) {
      return c.querySelector('.report-card__key').textContent;
    })`);
    assert.deepEqual(noApiTable, ["skill", "No key"]);
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, chartsFitted(), "the area charts never refitted after filtering a key out");
    const noApiArea = await browser.evaluate(`[].slice.call(document.querySelectorAll('.report-area')).map(function (c) {
      return c.querySelector('.report-card__key').textContent;
    })`);
    assert.deepEqual(noApiArea, ["skill", "No key"]);

    // Selecting api again brings all its tags back, and its area card with them.
    await clickChipByText(browser, ".report-tags--keys", "api");
    await until(browser, `[].slice.call(document.querySelectorAll('.report-area')).map(function (c) {
      return c.querySelector('.report-card__key').textContent;
    }).join(',') === 'api,skill,No key'`, "selecting the api key never brought its card back");

    // A keyless tag off: No key disappears even though the untagged Project has
    // days; ticking a keyless tag brings No key back with it and Untagged.
    await clickChipByText(browser, ".report-tags--tags", "Review");
    await until(browser, `(function () {
      var keys = [].slice.call(document.querySelectorAll('.report-area')).map(function (c) {
        return c.querySelector('.report-card__key').textContent;
      });
      return keys.join(',') === 'api,skill';
    })()`, "deselecting the only keyless tag never hid the No key area card");
    await clickPage(browser, '.report-mode__btn[data-mode="table"]');
    await until(browser, `(function () {
      var keys = [].slice.call(document.querySelectorAll('.report-tagcard')).map(function (c) {
        return c.querySelector('.report-card__key').textContent;
      });
      return keys.join(',') === 'api,skill';
    })()`, "deselecting the only keyless tag never hid the No key table card");
    const noKeyGone = await browser.evaluate(`(function () {
      return /No key|Untagged/.test(document.querySelector('.report-tagcards').textContent);
    })()`);
    assert.equal(noKeyGone, false, "the hidden No key block still draws a row");
    await clickChipByText(browser, ".report-tags--tags", "Review");
    await until(browser, `(function () {
      var noKey = [].slice.call(document.querySelectorAll('.report-tagcard')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'No key';
      });
      if (!noKey) return false;
      return [].slice.call(noKey.querySelectorAll('tbody tr')).map(function (tr) {
        return tr.querySelector('td').textContent;
      }).join(',') === 'Review,Untagged,No key total';
    })()`, "ticking a keyless tag never brought the No key card back with Untagged");
    const noKeyBack = await browser.evaluate(`(function () {
      var noKey = [].slice.call(document.querySelectorAll('.report-tagcard')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'No key';
      });
      var rows = [].slice.call(noKey.querySelectorAll('tbody tr'));
      var subtotal = rows[rows.length - 1];
      return [].slice.call(subtotal.querySelectorAll('td')).map(function (td) { return td.textContent; });
    })()`);
    assert.deepEqual(noKeyBack, ["No key total", "16.5", "15.0", "31.5", "75%"]);
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, chartsFitted(), "the area charts never refitted after restoring the keyless tag");
    const noKeyArea = await browser.evaluate(`(function () {
      var noKey = [].slice.call(document.querySelectorAll('.report-area')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'No key';
      });
      return [].slice.call(noKey.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); });
    })()`);
    assert.deepEqual(noKeyArea, ["Review", "Untagged"]);
    await clickPage(browser, '.report-mode__btn[data-mode="table"]');
    await until(browser, "!!document.querySelector('.report-tagcards')", "switching back to Table never drew its cards");

    /* --- the empty selection still says so in both modes ------------------ */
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
        mode: !!document.querySelector('.report-tagcontrols'),
        measure: !!document.querySelector('.report-mode[aria-label="Measure"]'),
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); })
      };
    })()`);
    assert.equal(empty.cards, 0, "table cards are still drawn with nothing selected");
    assert.equal(empty.grid, 0, "area cards are still drawn with nothing selected");
    assert.equal(empty.mode, true, "the switches disappeared with nothing selected");
    assert.equal(empty.measure, true, "the measure switch disappeared with nothing selected");
    assert.deepEqual(empty.modePressed, ["true", "false"]);
    assert.deepEqual(empty.measurePressed, ["true", "false"]);
  } finally {
    await browser.kill();
  }
});

/*
 * January 2026 at 100% availability offers 22 FTE-days. Atlas is on it at 100%
 * (22 days) with api:Solar, skill:Backend and the keyless Review; Borealis at
 * 50% (11 days) with api:Lunar and skill:Backend; Solo at 25% (5.5 days) with
 * no tag. The plan is at 175% utilisation, so both the api and skill key
 * subtotals are 150% and the No key block is 125%, all carrying the existing
 * over-allocation mark.
 */
function measureFixture() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: ["api:Solar", "skill:Backend", "Review"], notes: "" },
      { id: "borealis", name: "Borealis", colour: 1, tags: ["api:Lunar", "skill:Backend"], notes: "" },
      { id: "solo", name: "Solo", colour: 2, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a-atlas", projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [], note: "" },
      { id: "a-borealis", projectId: "borealis", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 50, tags: [], note: "" },
      { id: "a-solo", projectId: "solo", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 25, tags: [], note: "" }
    ],
    holidays: [],
    milestones: [],
    tagColours: { colours: {} }
  };
}

function tableStructureExpression() {
  return `(function () {
    return [].slice.call(document.querySelectorAll('.report-tagcard')).map(function (card) {
      return {
        key: card.querySelector('.report-card__key').textContent,
        rows: [].slice.call(card.querySelectorAll('tbody tr')).slice(0, -1).map(function (tr) {
          return tr.querySelector('td').textContent;
        })
      };
    });
  })()`;
}

test("the merged By tag measure toggle measured in the browser", { skip: SKIP }, async () => {
  const app = await startApp({ plan: measureFixture() });
  const oldApp = await startApp({
    plan: measureFixture(),
    view: { reportView: "allocation-by-tag", reportZoom: "month", reportTagMode: "table" }
  });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-tagcontrols", "/report.html");

    /* --- one rail entry, default measure and mode, heading and switches --- */
    const initial = await browser.evaluate(`(function () {
      var nav = [].slice.call(document.querySelectorAll('.report-nav__item .stack__name'))
        .map(function (n) { return n.textContent.trim(); });
      var current = document.querySelector('.report-nav__item[aria-current] .stack__name');
      var measure = document.querySelector('.report-mode[aria-label="Measure"]');
      var mode = document.querySelector('.report-mode[aria-label="Table or area plot"]');
      var controls = document.querySelector('.report-tagcontrols').getBoundingClientRect();
      var mRect = measure.getBoundingClientRect();
      var pRect = mode.getBoundingClientRect();
      var headingRect = document.querySelector('.report__heading').getBoundingClientRect();
      var content = document.querySelector('.report-tagcards');
      var bar = document.querySelector('.report-tagbar');
      return {
        nav: nav,
        current: current ? current.textContent.trim() : null,
        heading: document.querySelector('.report__heading').textContent,
        measureLabels: [].slice.call(measure.querySelectorAll('.report-mode__btn')).map(function (b) { return b.textContent.trim(); }),
        measurePressed: [].slice.call(measure.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(mode.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modeOrder: (measure.compareDocumentPosition(mode) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        measureRect: { left: mRect.left, right: mRect.right, bottom: mRect.bottom },
        modeRect: { left: pRect.left, right: pRect.right, bottom: pRect.bottom },
        controlsTop: controls.top,
        headingTop: headingRect.top,
        controlsRight: controls.right,
        contentRight: content ? content.getBoundingClientRect().right : null,
        barHasControls: bar.contains(document.querySelector('.report-tagcontrols')),
        headers: [].slice.call(document.querySelectorAll('.report-tagcard thead th')).map(function (th) { return th.textContent; }),
        titles: [].slice.call(document.querySelectorAll('.report-tagcard thead th')).map(function (th) {
          return { text: th.textContent, title: th.title };
        })
      };
    })()`);
    assert.equal(initial.nav.length, 6);
    assert.equal(initial.nav.filter((label) => label === "By tag").length, 1,
      "the rail should show one By tag entry");
    assert.equal(initial.nav.includes("FTE-days by tag"), false);
    assert.equal(initial.nav.includes("Allocation by tag"), false);
    assert.equal(initial.current, "By tag");
    assert.equal(initial.heading, "FTE-days by tag");
    assert.deepEqual(initial.measureLabels, ["FTE-days", "Allocation"]);
    assert.deepEqual(initial.measurePressed, ["true", "false"]);
    assert.deepEqual(initial.modePressed, ["true", "false"], "Table is not the default mode");
    assert.equal(initial.modeOrder, true, "Measure is not first in the control group");
    assert.ok(initial.measureRect.right <= initial.modeRect.left - 1,
      "the two switches are not side by side");
    assert.equal(initial.barHasControls, false, "the switches still sit in the chooser bar");
    assert.ok(Math.abs(initial.controlsTop - initial.headingTop) <= 1,
      "the switches are not top-aligned with the view title");
    assert.ok(Math.abs(initial.controlsRight - initial.contentRight) <= 2,
      "the control group is not right-aligned with the tag content");
    assert.deepEqual(initial.headers.slice(0, 4), ["Tag", "Jan", "Total", "Of plan"]);
    initial.titles.forEach((head) => {
      if (head.text === "Total") assert.equal(head.title, "Total FTE-days over the period.");
      if (head.text === "Of plan") assert.equal(head.title, "Share of the plan's total FTE-days.");
    });

    // The header and row cell columns at this zoom, so the same check can be
    // made after the measure switch: no column edge may move.
    async function columnGeometry() {
      return browser.evaluate(`(function () {
        var tables = [].slice.call(document.querySelectorAll('.report-tagcards .report-table'));
        function rect(el) {
          var r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width };
        }
        return tables.map(function (t) {
          return {
            heads: [].slice.call(t.querySelectorAll('thead th')).map(rect),
            rows: [].slice.call(t.querySelectorAll('tbody tr')).map(function (tr) {
              return [].slice.call(tr.querySelectorAll('td')).map(rect);
            })
          };
        });
      })()`);
    }
    const fteGeometry = await columnGeometry();
    assert.ok(fteGeometry.length >= 4, "expected three key cards and the Total card");

    /* --- switching to Allocation keeps Table and remounts headers/cells --- */
    await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, `(function () {
      var card = document.querySelector('.report-tagcard');
      if (!card || document.querySelector('.report__heading').textContent !== 'Allocation by tag') return false;
      return [].slice.call(card.querySelectorAll('thead th')).map(function (th) { return th.textContent; }).join(',') === 'Tag,Jan,Total,Of plan';
    })()`, "Allocation measure never switched the heading and table headers");
    const allocation = await browser.evaluate(`(function () {
      function cardInfo(card) {
        var rows = [].slice.call(card.querySelectorAll('tbody tr'));
        return {
          key: card.querySelector('.report-card__key').textContent,
          head: card.querySelector('.report-card__head').textContent.trim(),
          thead: [].slice.call(card.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
          titles: [].slice.call(card.querySelectorAll('thead th')).map(function (th) {
            return { text: th.textContent, title: th.title };
          }),
          rows: rows.map(function (tr) {
            return {
              cells: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; }),
              over: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.classList.contains('is-over'); })
            };
          })
        };
      }
      var cards = [].slice.call(document.querySelectorAll('.report-tagcard')).map(cardInfo);
      var total = document.querySelector('.report-tagcards__total');
      var totalRow = total ? total.querySelector('tbody tr') : null;
      return {
        heading: document.querySelector('.report__heading').textContent,
        sub: document.querySelector('.report__sub').textContent,
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        cards: cards,
        total: totalRow ? {
          cells: [].slice.call(totalRow.querySelectorAll('td')).map(function (td) { return td.textContent; }),
          over: [].slice.call(totalRow.querySelectorAll('td')).map(function (td) { return td.classList.contains('is-over'); }),
          thead: [].slice.call(total.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
          titles: [].slice.call(total.querySelectorAll('thead th')).map(function (th) {
            return { text: th.textContent, title: th.title };
          })
        } : null,
        tableText: document.querySelector('.report-tagcards').textContent
      };
    })()`);
    assert.equal(allocation.heading, "Allocation by tag");
    assert.match(allocation.sub, /share of the capacity/);
    assert.match(allocation.sub, /over-allocation/);
    assert.deepEqual(allocation.measurePressed, ["false", "true"]);
    assert.deepEqual(allocation.modePressed, ["true", "false"], "switching measure disturbed the mode");
    assert.deepEqual(allocation.cards.map((c) => c.key), ["api", "skill", "No key"]);
    allocation.cards.forEach((card) => {
      assert.equal(card.head, card.key, "a card head is not just the key");
      assert.deepEqual(card.thead, ["Tag", "Jan", "Total", "Of plan"]);
      card.titles.forEach((head) => {
        if (head.text === "Total") {
          assert.equal(head.title, "Share of the capacity the plan offers over the period; 100% is full capacity and above 100% is over-allocation.");
        }
        if (head.text === "Of plan") assert.equal(head.title, "Share of the plan's total FTE-days.");
      });
      card.rows.forEach((row) => {
        row.cells.slice(1).forEach((text) => {
          assert.match(text, /^(-|\d+%)$/, card.key + " has a non-percentage figure: " + text);
        });
      });
    });
    // Of plan is the row's share of the plan's 38.5 FTE-days in both measures.
    assert.deepEqual(allocation.cards[0].rows[0].cells, ["Solar", "100%", "100%", "57%"]);
    assert.deepEqual(allocation.cards[0].rows[1].cells, ["Lunar", "50%", "50%", "29%"]);
    assert.deepEqual(allocation.cards[0].rows[2].cells, ["api total", "150%", "150%", "86%"]);
    assert.equal(allocation.cards[0].rows[2].over[1], true, "150% is not marked over-allocated");
    assert.equal(allocation.cards[0].rows[2].over[2], true, "150% is not marked over-allocated in Total");
    assert.deepEqual(allocation.cards[1].rows[0].cells, ["Backend", "150%", "150%", "86%"]);
    assert.deepEqual(allocation.cards[2].rows[0].cells, ["Review", "100%", "100%", "57%"]);
    assert.deepEqual(allocation.cards[2].rows[1].cells, ["Untagged", "25%", "25%", "14%"]);
    assert.deepEqual(allocation.cards[2].rows[2].cells, ["No key total", "125%", "125%", "71%"]);
    assert.ok(allocation.total, "the plan closing Total row is missing");
    assert.deepEqual(allocation.total.thead, ["Tag", "Jan", "Total", "Of plan"]);
    assert.deepEqual(allocation.total.cells, ["Total", "175%", "175%", "100%"]);
    allocation.total.titles.forEach((head) => {
      if (head.text === "Total") {
        assert.equal(head.title, "Share of the capacity the plan offers over the period; 100% is full capacity and above 100% is over-allocation.");
      }
      if (head.text === "Of plan") assert.equal(head.title, "Share of the plan's total FTE-days.");
    });
    assert.equal(allocation.total.over[1], true, "the plan utilisation is not marked over-allocated");

    // Same zoom, same tables: switching measure moved no header or cell edge.
    const allocGeometry = await columnGeometry();
    assert.equal(allocGeometry.length, fteGeometry.length, "the measure switch changed the card count");
    allocGeometry.forEach((table, t) => {
      assert.equal(table.heads.length, fteGeometry[t].heads.length,
        "card " + t + " changed its header column count");
      table.heads.forEach((cell, c) => {
        assert.ok(Math.abs(cell.left - fteGeometry[t].heads[c].left) <= 1.5,
          "card " + t + " header column " + c + " left edge moved on the measure switch");
        assert.ok(Math.abs(cell.right - fteGeometry[t].heads[c].right) <= 1.5,
          "card " + t + " header column " + c + " right edge moved on the measure switch");
      });
      assert.equal(table.rows.length, fteGeometry[t].rows.length,
        "card " + t + " changed its row count");
      table.rows.forEach((row, r) => {
        assert.equal(row.length, fteGeometry[t].rows[r].length,
          "card " + t + " row " + r + " changed its cell count");
        row.forEach((cell, c) => {
          assert.ok(Math.abs(cell.left - fteGeometry[t].rows[r][c].left) <= 1.5,
            "card " + t + " row " + r + " cell " + c + " left edge moved on the measure switch");
          assert.ok(Math.abs(cell.right - fteGeometry[t].rows[r][c].right) <= 1.5,
            "card " + t + " row " + r + " cell " + c + " right edge moved on the measure switch");
        });
      });
    });

    /* --- allocation cards align columns and obey the selected-only chips -- */
    const allocCols = await browser.evaluate(`(function () {
      var tables = [].slice.call(document.querySelectorAll('.report-tagcards .report-table'));
      return tables.map(function (t) {
        return [].slice.call(t.querySelectorAll('thead th')).map(function (th) {
          var r = th.getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width };
        });
      });
    })()`);
    assert.ok(allocCols.length >= 4, "expected three key cards and the Total card");
    for (let c = 0; c < allocCols[0].length; c++) {
      for (let t = 1; t < allocCols.length; t++) {
        assert.ok(Math.abs(allocCols[t][c].left - allocCols[0][c].left) <= 1.5,
          "Allocation column " + c + " left edge differs");
        assert.ok(Math.abs(allocCols[t][c].right - allocCols[0][c].right) <= 1.5,
          "Allocation column " + c + " right edge differs");
      }
    }
    await clickChipByText(browser, ".report-tags--keys", "api");
    await until(browser, `[].slice.call(document.querySelectorAll('.report-tagcard')).map(function (c) {
      return c.querySelector('.report-card__key').textContent;
    }).join(',') === 'skill,No key'`, "deselecting a key never removed its Allocation card");
    await clickChipByText(browser, ".report-tags--keys", "api");
    await until(browser, `[].slice.call(document.querySelectorAll('.report-tagcard')).map(function (c) {
      return c.querySelector('.report-card__key').textContent;
    }).join(',') === 'api,skill,No key'`, "reselecting a key never restored its Allocation card");
    await clickChipByText(browser, ".report-tags--tags", "Review");
    await until(browser, `[].slice.call(document.querySelectorAll('.report-tagcard')).map(function (c) {
      return c.querySelector('.report-card__key').textContent;
    }).join(',') === 'api,skill'`, "deselecting the keyless tag never hid the No key Allocation card");
    await clickChipByText(browser, ".report-tags--tags", "Review");
    await until(browser, `(function () {
      var card = [].slice.call(document.querySelectorAll('.report-tagcard')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'No key';
      });
      return !!card && [].slice.call(card.querySelectorAll('tbody tr')).map(function (tr) {
        return tr.querySelector('td').textContent;
      }).join(',') === 'Review,Untagged,No key total';
    })()`, "reselecting the keyless tag never brought Untagged back in Allocation");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var notes = [].slice.call(document.querySelectorAll('.report__note'));
      return notes.some(function (n) { return n.textContent.indexOf('Nothing is selected yet') === 0; }) &&
        document.querySelectorAll('.report-tagcard').length === 0;
    })()`, "clearing every tag never drew the empty-selection line in Allocation");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, "document.querySelectorAll('.report-tagcard').length === 3",
      "restoring every tag never restored the Allocation cards");

    /* --- filters narrow both measures to the same keys and rows ----------- */
    const sharedStructure = async () => {
      await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
      await until(browser, "document.querySelector('.report__heading').textContent === 'Allocation by tag'",
        "allocation heading did not return");
      const next = await browser.evaluate(tableStructureExpression());
      await clickPage(browser, '.report-mode__btn[data-measure="fte"]');
      await until(browser, "document.querySelector('.report__heading').textContent === 'FTE-days by tag'",
        "FTE-days heading did not return");
      const days = await browser.evaluate(tableStructureExpression());
      return { allocation: next, days: days };
    };
    // Clicking the already-pressed Allocation button is a no-op, so switch to
    // FTE first on the shared helper's path.
    const unfiltered = await sharedStructure();
    assert.deepEqual(unfiltered.allocation, unfiltered.days);
    assert.deepEqual(unfiltered.allocation.map((b) => b.key), ["api", "skill", "No key"]);
    await browser.evaluate(`(function () {
      var input = document.getElementById('filter-input');
      input.value = 'Borealis';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await until(browser, `(function () {
      var keys = [].slice.call(document.querySelectorAll('.report-tagcard')).map(function (c) {
        return c.querySelector('.report-card__key').textContent;
      });
      return keys.join(',') === 'api,skill';
    })()`, "the Filter never narrowed the By tag table");
    const filtered = await sharedStructure();
    assert.deepEqual(filtered.allocation, filtered.days,
      "the Filter leaves different rows under the two measures");
    assert.deepEqual(filtered.allocation, [
      { key: "api", rows: ["Lunar"] },
      { key: "skill", rows: ["Backend"] }
    ]);
    await browser.evaluate(`(function () {
      var input = document.getElementById('filter-input');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await until(browser, "document.querySelectorAll('.report-tagcard').length === 3",
      "clearing the Filter never restored the By tag cards");

    /* --- Allocation area charts: percentage ticks, readout and no capacity - */
    await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, "document.querySelector('.report__heading').textContent === 'Allocation by tag'",
      "Allocation heading did not return before Area");
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, "!!document.querySelector('.report-areagrid')", "Allocation Area never drew its grid");
    await until(browser, chartsFitted(), "the Allocation area charts never fitted their card widths");
    const area = await browser.evaluate(`(function () {
      function info(card) {
        var svg = card.querySelector('.report-area__chart');
        var ticks = [].slice.call(svg.querySelectorAll('.report-chart__tick')).map(function (t) { return t.textContent; });
        return {
          key: card.querySelector('.report-card__key').textContent,
          head: card.querySelector('.report-card__head').textContent.trim(),
          legend: [].slice.call(card.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
          pctTicks: ticks.filter(function (t) { return /%$/.test(t); }),
          hasNaN: /NaN/.test(svg.textContent) || /NaN/.test([].slice.call(svg.querySelectorAll('path')).map(function (p) { return p.getAttribute('d'); }).join(' '))
        };
      }
      return {
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        cards: [].slice.call(document.querySelectorAll('.report-area')).map(info)
      };
    })()`);
    assert.deepEqual(area.measurePressed, ["false", "true"]);
    assert.deepEqual(area.modePressed, ["false", "true"]);
    assert.deepEqual(area.cards.map((c) => c.key), ["api", "skill", "No key"]);
    area.cards.forEach((card) => {
      assert.equal(card.head, card.key);
      assert.ok(card.pctTicks.length >= 2, card.key + " has no percentage y ticks");
      assert.equal(card.pctTicks[0], "0%");
      assert.equal(card.hasNaN, false, card.key + " chart printed NaN");
      assert.equal(card.legend.some((label) => /[%0-9]/.test(label)), false,
        card.key + " legend still prints figures");
    });
    assert.equal(area.cards[0].pctTicks.at(-1), "150%", "the api chart clipped a share above 100%");
    assert.equal(area.cards[1].pctTicks.at(-1), "150%", "the skill chart clipped a share above 100%");
    assert.equal(area.cards[2].pctTicks.at(-1), "125%", "the No key chart clipped a share above 100%");
    assert.deepEqual(area.cards[0].legend, ["Solar", "Lunar"]);
    assert.deepEqual(area.cards[1].legend, ["Backend"]);
    assert.deepEqual(area.cards[2].legend, ["Review", "Untagged"]);

    // Hover the skill chart's January band: the readout states the key's share
    // total and the hovered band's share with its percentage.
    const point = await browser.evaluate(`(function () {
      var card = [].slice.call(document.querySelectorAll('.report-area')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'skill';
      });
      var svg = card.querySelector('.report-area__chart');
      svg.scrollIntoView({ block: 'center' });
      var r = svg.getBoundingClientRect();
      var vb = svg.viewBox.baseVal;
      var plotW = vb.width - 42 - 10;
      var plotH = vb.height - 12 - 30;
      var x = 42 + plotW / 2;
      var y = 12 + plotH - (0.75 / 1.5) * plotH;
      return {
        x: r.left + (x / vb.width) * r.width,
        y: r.top + (y / vb.height) * r.height
      };
    })()`);
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none" });
    await until(browser, `(function () {
      var card = [].slice.call(document.querySelectorAll('.report-area')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'skill';
      });
      return card.querySelector('.report-area__chart').classList.contains('is-reading');
    })()`, "hovering the Allocation chart never drew the ruler");
    const hover = await browser.evaluate(`(function () {
      var card = [].slice.call(document.querySelectorAll('.report-area')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'skill';
      });
      var svg = card.querySelector('.report-area__chart');
      return {
        words: svg.querySelector('.report-chart__readout-text').textContent,
        live: card.querySelector('[role="status"]').textContent
      };
    })()`);
    assert.equal(hover.words, "Jan: 150% \u00b7 Backend 150%");
    assert.equal(hover.live, hover.words);
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2, button: "none" });

    // At Day zoom a Saturday offers no capacity: the chart geometry is zero
    // height and the readout says no capacity, never 0% or NaN.
    await clickPage(browser, '.zoom__btn[data-zoom="day"]');
    await until(browser, `(function () {
      var svg = document.querySelector('.report-area__chart');
      return !!svg && svg.querySelectorAll('.report-chart__tick').length > 0 &&
        /%/.test([].slice.call(svg.querySelectorAll('.report-chart__tick')).map(function (t) { return t.textContent; }).join(','));
    })()`, "Day zoom never rebucketed the Allocation charts");
    const keys = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-area__chart');
      var words = svg.querySelector('.report-chart__readout-text');
      svg.focus();
      var first = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      var second = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      var saturday = words.textContent;
      svg.blur();
      return { first: first, second: second, saturday: saturday };
    })()`);
    assert.match(keys.first, /^1 Jan: /);
    assert.match(keys.second, /^2 Jan: /);
    assert.equal(keys.saturday, "3 Jan: no capacity");
    assert.doesNotMatch(keys.saturday, /NaN|0%/);
    const dayNaNs = await browser.evaluate(`(function () {
      var svgs = [].slice.call(document.querySelectorAll('.report-area__chart'));
      return svgs.some(function (svg) {
        return /NaN/.test(svg.textContent) ||
          /NaN/.test([].slice.call(svg.querySelectorAll('path')).map(function (p) { return p.getAttribute('d'); }).join(' '));
      });
    })()`);
    assert.equal(dayNaNs, false, "a no-capacity bucket produced NaN geometry");

    /* --- both settings persist through the config and restore on reload ---- */
    await clickPage(browser, '.zoom__btn[data-zoom="month"]');
    await until(browser, chartsFitted(), "Month zoom never restored the Allocation charts");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportView === "by-tag" &&
        raw.view.reportTagMeasure === "allocation" && raw.view.reportTagMode === "area";
    }, "the measure and display mode were never stored as view settings");
    await openApp(browser, app.base, 1400, 900, ".report-areagrid", "/report.html");
    await until(browser, chartsFitted(), "the Allocation area charts never fitted after reload");
    const reloaded = await browser.evaluate(`(function () {
      return {
        heading: document.querySelector('.report__heading').textContent,
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        ticks: [].slice.call(document.querySelector('.report-area__chart').querySelectorAll('.report-chart__tick'))
          .map(function (t) { return t.textContent; }).filter(function (t) { return /%$/.test(t); })
      };
    })()`);
    assert.equal(reloaded.heading, "Allocation by tag");
    assert.deepEqual(reloaded.measurePressed, ["false", "true"]);
    assert.deepEqual(reloaded.modePressed, ["false", "true"]);
    assert.ok(reloaded.ticks.includes("150%"), "the restored chart lost its percentage scale");

    /* --- both Area subtitles fill two rows and keep the cards still -------- */
    // The two Area subtitles wrap to the same two rows at the standard report
    // width, so switching measure leaves the first chart card at the same top.
    async function areaSubtitleLayout() {
      return browser.evaluate(`(function () {
        var sub = document.querySelector('.report__sub');
        var range = document.createRange();
        range.selectNodeContents(sub);
        var tops = [];
        [].slice.call(range.getClientRects()).forEach(function (r) {
          if (!tops.some(function (t) { return Math.abs(t - r.top) < 2; })) tops.push(r.top);
        });
        var card = document.querySelector('.report-areagrid .report-area');
        return {
          lines: tops.length,
          height: sub.getBoundingClientRect().height,
          cardTop: card ? card.getBoundingClientRect().top : null
        };
      })()`);
    }
    const allocationAreaLayout = await areaSubtitleLayout();
    assert.equal(allocationAreaLayout.lines, 2, "the Allocation Area subtitle did not fill two rows");
    await clickPage(browser, '.report-mode__btn[data-measure="fte"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      return !!h && h.textContent === 'FTE-days by tag' && !!document.querySelector('.report-areagrid .report-area');
    })()`, "Area mode never switched to FTE-days");
    await until(browser, chartsFitted(), "the FTE-days area charts never fitted after switching measure");
    const fteAreaLayout = await areaSubtitleLayout();
    assert.equal(fteAreaLayout.lines, 2, "the FTE-days Area subtitle did not fill two rows");
    assert.equal(fteAreaLayout.lines, allocationAreaLayout.lines,
      "the two Area subtitles render a different number of rows");
    assert.ok(Math.abs(fteAreaLayout.height - allocationAreaLayout.height) <= 0.5,
      "the two Area subtitles render a different height");
    assert.equal(fteAreaLayout.cardTop, allocationAreaLayout.cardTop,
      "switching measure moved the first chart card's top");

    /* --- an old allocation-by-tag stored view opens Allocation ------------ */
    await openApp(browser, oldApp.base, 1400, 900, ".report-tagcontrols", "/report.html");
    const migrated = await browser.evaluate(`(function () {
      var current = document.querySelector('.report-nav__item[aria-current] .stack__name');
      return {
        current: current ? current.textContent.trim() : null,
        heading: document.querySelector('.report__heading').textContent,
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        headers: (function () {
          var card = document.querySelector('.report-tagcard');
          return card ? [].slice.call(card.querySelectorAll('thead th')).map(function (th) { return th.textContent; }) : [];
        })()
      };
    })()`);
    assert.equal(migrated.current, "By tag");
    assert.equal(migrated.heading, "Allocation by tag");
    assert.deepEqual(migrated.measurePressed, ["false", "true"]);
    assert.deepEqual(migrated.modePressed, ["true", "false"]);
    assert.deepEqual(migrated.headers, ["Tag", "Jan", "Total", "Of plan"]);
  } finally {
    await browser.kill();
  }
});


/*
 * Every report view draws its own one-line subtitle under its heading,
 * including both measures of the merged By tag page. The rails and headings
 * come from the app's own list, so no view can quietly ship without one.
 */
test("every report view draws a non-empty, defined subtitle, in both measures", { skip: SKIP }, async () => {
  const app = await startApp({ plan: fixturePlan() });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-nav__item", "/report.html");
    const views = [
      ["By project", "FTE-days by project"],
      ["By person", "FTE-days by person"],
      ["By tag", "FTE-days by tag"],
      ["Allocation against capacity", "Allocation against capacity"],
      ["Tags Catalog", "Tags Catalog"],
      ["Tags by person", "Tags by person"]
    ];
    const subtitles = {};
    for (const [label, heading] of views) {
      await browser.evaluate(`(function () {
        var item = [].slice.call(document.querySelectorAll('.report-nav__item')).find(function (entry) {
          return entry.querySelector('.stack__name').textContent.trim() === ${JSON.stringify(label)};
        });
        if (!item) return false;
        item.click();
        return true;
      })()`);
      await until(browser, `(function () {
        var h = document.querySelector('.report__heading');
        var sub = document.querySelector('.report__sub');
        return !!h && h.textContent.trim() === ${JSON.stringify(heading)} &&
          !!sub && sub.textContent.trim().length > 0;
      })()`, label + " never drew its subtitle");
      const read = await browser.evaluate(`(function () {
        return {
          heading: document.querySelector('.report__heading').textContent.trim(),
          sub: document.querySelector('.report__sub').textContent.trim(),
          count: document.querySelectorAll('.report__sub').length
        };
      })()`);
      assert.equal(read.heading, heading, label + " heading");
      assert.equal(read.count, 1, label + " drew more than one subtitle");
      assert.ok(read.sub.length > 0, label + " subtitle is empty");
      assert.doesNotMatch(read.sub, /\n|undefined|null/, label + " subtitle is not a defined one-liner");
      subtitles[heading] = read.sub;
    }
    assert.equal(new Set(Object.values(subtitles)).size, views.length,
      "two report views share one subtitle wording");
    assert.match(subtitles["FTE-days by project"], /bucket|month/i);
    assert.match(subtitles["FTE-days by person"], /Of offer/);
    assert.match(subtitles["FTE-days by tag"], /selected tags/);
    assert.match(subtitles["FTE-days by tag"], /Of plan/);

    // The merged page's other measure has its own subtitle, not the FTE-days one.
    await browser.evaluate(`(function () {
      var item = [].slice.call(document.querySelectorAll('.report-nav__item')).find(function (entry) {
        return entry.querySelector('.stack__name').textContent.trim() === 'By tag';
      });
      item.click();
      return true;
    })()`);
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      return !!h && h.textContent.trim() === 'FTE-days by tag' &&
        !!document.querySelector('.report-mode__btn[data-measure="allocation"]');
    })()`, "By tag never reopened on FTE-days");
    await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      return !!h && h.textContent.trim() === 'Allocation by tag';
    })()`, "Allocation measure never drew its heading");
    const allocationSub = await browser.evaluate("document.querySelector('.report__sub').textContent.trim()");
    assert.ok(allocationSub.length > 0, "Allocation by tag subtitle is empty");
    assert.notEqual(allocationSub, subtitles["FTE-days by tag"]);
    assert.match(allocationSub, /share of the capacity/);
    assert.match(allocationSub, /over-allocation/);
    assert.match(allocationSub, /Of plan/);

    // Area mode redraws the subtitle for the chart cards and their bands under
    // both measures, never borrowing the table's rows or Of plan wording.
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, `(function () {
      var sub = document.querySelector('.report__sub');
      return !!sub && /chart/.test(sub.textContent);
    })()`, "Area mode never drew the Allocation chart subtitle");
    const allocationAreaSub = await browser.evaluate("document.querySelector('.report__sub').textContent.trim()");
    assert.match(allocationAreaSub, /stacked area chart/i);
    assert.match(allocationAreaSub, /band/);
    assert.match(allocationAreaSub, /over-allocation/);
    assert.match(allocationAreaSub, /no capacity/);
    assert.doesNotMatch(allocationAreaSub, /\brows?\b|\bcolumns?\b|Of plan|\bTotal\b/);
    assert.notEqual(allocationAreaSub, allocationSub);

    await clickPage(browser, '.report-mode__btn[data-measure="fte"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      var sub = document.querySelector('.report__sub');
      return !!h && h.textContent.trim() === 'FTE-days by tag' &&
        !!sub && /chart/.test(sub.textContent);
    })()`, "Area mode never drew the FTE-days chart subtitle");
    const fteAreaSub = await browser.evaluate("document.querySelector('.report__sub').textContent.trim()");
    assert.match(fteAreaSub, /stacked area chart/i);
    assert.match(fteAreaSub, /band/);
    assert.match(fteAreaSub, /ruler or hover/);
    assert.doesNotMatch(fteAreaSub, /\brows?\b|\bcolumns?\b|Of plan|\bTotal\b/);
    assert.notEqual(fteAreaSub, subtitles["FTE-days by tag"]);
    assert.equal(new Set([subtitles["FTE-days by tag"], allocationSub, allocationAreaSub, fteAreaSub]).size, 4,
      "the By tag view's four mode/measure subtitles are not all distinct");

    // Table mode keeps the row, Total and Of plan wording.
    await clickPage(browser, '.report-mode__btn[data-mode="table"]');
    await until(browser, `(function () {
      var sub = document.querySelector('.report__sub');
      return !!sub && /rows/.test(sub.textContent);
    })()`, "Table mode never restored the table subtitle");
    const fteTableSub = await browser.evaluate("document.querySelector('.report__sub').textContent.trim()");
    assert.equal(fteTableSub, subtitles["FTE-days by tag"]);
    assert.match(fteTableSub, /Of plan/);
  } finally {
    await browser.kill();
  }
});

/*
 * A twelve-month plan at Month zoom is the case that used to overflow: the
 * shared column plan's old fixed 11rem name and 4.5rem numeric columns summed
 * to more than a laptop report width, so the cards scrolled before the window
 * was narrow. The columns and cell padding must give way first, keeping every
 * card and both measures on one plan and every heading and figure uncut, and
 * only then let the shared scrollport take over.
 */
function yearPlan() {
  const plan = fixturePlan();
  plan.range = { start: "2026-01-01", end: "2026-12-31" };
  plan.assignments = plan.assignments.map((a) => Object.assign({}, a, { end: "2026-12-31" }));
  return plan;
}

test("By tag table columns shrink before the card stack scrolls", { skip: SKIP }, async () => {
  const app = await startApp({ plan: yearPlan() });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1920, 900, ".report-tagcards .report-table", "/report.html");
    await until(browser,
      "document.querySelectorAll('.report-tagcards .report-table')[0].querySelectorAll('thead th').length === 15",
      "the twelve-month Month table never drew its columns");

    async function snapshot() {
      return browser.evaluate(`(function () {
        var stack = document.querySelector('.report-tagcards');
        var tables = [].slice.call(document.querySelectorAll('.report-tagcards .report-table'));
        function rect(el) {
          var r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width };
        }
        var clipped = [];
        tables.forEach(function (t, ti) {
          [].slice.call(t.querySelectorAll('thead th, tbody td')).forEach(function (cell) {
            if (cell.classList.contains('report-table__name')) return;
            if (cell.scrollWidth > cell.clientWidth + 1) {
              clipped.push({ card: ti, text: cell.textContent, scroll: cell.scrollWidth, client: cell.clientWidth });
            }
          });
        });
        return {
          stack: { clientWidth: stack.clientWidth, scrollWidth: stack.scrollWidth, scrollLeft: stack.scrollLeft },
          pad: parseFloat(getComputedStyle(tables[0].querySelector('tbody td')).paddingLeft),
          tables: tables.map(function (t) {
            return {
              heads: [].slice.call(t.querySelectorAll('thead th')).map(rect),
              rows: [].slice.call(t.querySelectorAll('tbody tr')).map(function (tr) {
                return [].slice.call(tr.querySelectorAll('td')).map(rect);
              })
            };
          }),
          clipped: clipped
        };
      })()`);
    }

    function assertAligned(snap, label) {
      assert.ok(snap.tables.length >= 4, label + ": expected three key cards and the Total card");
      const count = snap.tables[0].heads.length;
      snap.tables.forEach((table, t) => {
        assert.equal(table.heads.length, count, label + ": card " + t + " has a different column count");
        assert.ok(table.rows.length > 0, label + ": card " + t + " drew no rows");
      });
      for (let c = 0; c < count; c++) {
        for (let t = 1; t < snap.tables.length; t++) {
          assert.ok(Math.abs(snap.tables[t].heads[c].left - snap.tables[0].heads[c].left) <= 1.5,
            label + ": column " + c + " left edge differs across cards");
          assert.ok(Math.abs(snap.tables[t].heads[c].right - snap.tables[0].heads[c].right) <= 1.5,
            label + ": column " + c + " right edge differs across cards");
          assert.ok(snap.tables[0].heads[c].width > 0, label + ": column " + c + " has no width");
        }
      }
      snap.tables.forEach((table, t) => {
        table.rows.forEach((row, r) => {
          assert.equal(row.length, snap.tables[0].rows[0].length,
            label + ": card " + t + " row " + r + " has a different cell count");
          row.forEach((cell, c) => {
            assert.ok(Math.abs(cell.left - snap.tables[0].rows[0][c].left) <= 1.5,
              label + ": card " + t + " row " + r + " cell " + c + " left edge differs");
            assert.ok(Math.abs(cell.right - snap.tables[0].rows[0][c].right) <= 1.5,
              label + ": card " + t + " row " + r + " cell " + c + " right edge differs");
          });
        });
      });
    }

    function assertSameGeometry(a, b, label) {
      assert.equal(a.tables.length, b.tables.length, label + ": the measure switch changed the card count");
      a.tables.forEach((table, t) => {
        assert.equal(table.heads.length, b.tables[t].heads.length, label + ": header column count changed");
        table.heads.forEach((cell, c) => {
          assert.ok(Math.abs(cell.left - b.tables[t].heads[c].left) <= 1.5, label + ": header column " + c + " left edge moved");
          assert.ok(Math.abs(cell.right - b.tables[t].heads[c].right) <= 1.5, label + ": header column " + c + " right edge moved");
        });
        assert.equal(table.rows.length, b.tables[t].rows.length, label + ": row count changed");
        table.rows.forEach((row, r) => {
          row.forEach((cell, c) => {
            assert.ok(Math.abs(cell.left - b.tables[t].rows[r][c].left) <= 1.5,
              label + ": card " + t + " row " + r + " cell " + c + " left edge moved");
            assert.ok(Math.abs(cell.right - b.tables[t].rows[r][c].right) <= 1.5,
              label + ": card " + t + " row " + r + " cell " + c + " right edge moved");
          });
        });
      });
    }

    /* --- wide: columns capped and filling, nothing overflowed --------------- */
    const wide = await snapshot();
    assert.deepEqual(wide.clipped, [], "a heading or figure is clipped at the wide width");
    assertAligned(wide, "wide");
    assert.ok(wide.stack.scrollWidth <= wide.stack.clientWidth + 1,
      "the Month table overflows at the wide width");
    for (let c = 1; c < wide.tables[0].heads.length; c++) {
      assert.ok(Math.abs(wide.tables[0].heads[c].width - wide.tables[0].heads[1].width) <= 1,
        "the numeric columns are not one shared width at the wide width");
    }

    /* --- medium: shrinks before scrolling, where the old fixed plan overflowed */
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, `(function () {
      var stack = document.querySelector('.report-tagcards');
      return !!stack && stack.clientWidth > 900 && stack.clientWidth < 1000;
    })()`, "the report never settled at the medium width");
    const medium = await snapshot();
    const rem = await browser.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)");
    const oldFixedWidth = 11 * rem + (medium.tables[0].heads.length - 1) * 4.5 * rem;
    assert.ok(medium.stack.clientWidth < oldFixedWidth,
      "the medium width is not one where the old fixed column plan overflowed");
    assert.ok(medium.stack.scrollWidth <= medium.stack.clientWidth + 1,
      "the Month table still overflows at the medium width, where the reduced columns should fit");
    assert.deepEqual(medium.clipped, [], "a heading or figure is clipped at the medium width");
    assertAligned(medium, "medium");
    assert.ok(medium.tables[0].heads[0].width < wide.tables[0].heads[0].width - 1,
      "the name column is not narrower at the medium width");
    assert.ok(medium.tables[0].heads[1].width < wide.tables[0].heads[1].width * 0.85,
      "the numeric columns are not visibly narrower at the medium width");
    assert.ok(medium.pad < wide.pad, "the cell padding did not shrink at the medium width");

    // Both measures stay on the same plan at the medium width: aligned across
    // cards and unmoved by the measure switch.
    await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      return !!h && h.textContent.trim() === 'Allocation by tag';
    })()`, "Allocation never drew at the medium width");
    const mediumAlloc = await snapshot();
    assert.deepEqual(mediumAlloc.clipped, [], "an Allocation heading or figure is clipped at the medium width");
    assertAligned(mediumAlloc, "medium Allocation");
    assertSameGeometry(medium, mediumAlloc, "medium measure switch");
    await clickPage(browser, '.report-mode__btn[data-measure="fte"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      return !!h && h.textContent.trim() === 'FTE-days by tag';
    })()`, "FTE-days never came back at the medium width");

    /* --- narrow: the shared scrollport takes over, cards scroll together ---- */
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 640, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, `(function () {
      var stack = document.querySelector('.report-tagcards');
      return !!stack && stack.clientWidth < 400 && stack.scrollWidth > stack.clientWidth;
    })()`, "the tag card stack never activated its horizontal scrollport at the narrow width");
    const narrow = await snapshot();
    assert.ok(narrow.stack.scrollWidth > narrow.stack.clientWidth + 1,
      "the narrow width did not need the shared horizontal scrollport");
    assert.deepEqual(narrow.clipped, [], "a heading or figure is clipped at the narrow width");
    assertAligned(narrow, "narrow");
    const scrolled = await browser.evaluate(`(function () {
      var stack = document.querySelector('.report-tagcards');
      stack.scrollLeft = 200;
      return stack.scrollLeft;
    })()`);
    assert.ok(scrolled > 0, "the tag card stack did not scroll horizontally at the narrow width");
    const narrowScrolled = await snapshot();
    assertAligned(narrowScrolled, "narrow scrolled");
    narrow.tables.forEach((table, t) => {
      const shift = table.heads[1].left - narrowScrolled.tables[t].heads[1].left;
      assert.ok(Math.abs(shift - scrolled) <= 2,
        "card " + t + " did not scroll by the same amount as the stack");
    });
    const sticky = await browser.evaluate(`(function () {
      var stack = document.querySelector('.report-tagcards');
      var card = stack.querySelector('.report-tagcard');
      var name = card.querySelector('tbody td.report-table__name');
      return name.getBoundingClientRect().left - stack.getBoundingClientRect().left;
    })()`);
    assert.ok(Math.abs(sticky) <= 3, "the sticky name column scrolled away with the table at the narrow width");
    await browser.evaluate("document.querySelector('.report-tagcards').scrollLeft = 0");

    // And Allocation keeps the same plan at the narrow width, uncut.
    await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      return !!h && h.textContent.trim() === 'Allocation by tag';
    })()`, "Allocation never drew at the narrow width");
    const narrowAlloc = await snapshot();
    assert.deepEqual(narrowAlloc.clipped, [], "an Allocation heading or figure is clipped at the narrow width");
    assertAligned(narrowAlloc, "narrow Allocation");
    assertSameGeometry(narrow, narrowAlloc, "narrow measure switch");
  } finally {
    await browser.kill();
  }
});

/*
 * The merged By project view measured in the browser: one rail entry, its own
 * measure and mode remembered apart from By tag's, the same compact table
 * columns in both measures, one stacked project area chart, the ruler and its
 * readouts, a no-capacity day, and the old allocation-by-project migration.
 */
test("the merged By project view measured in the browser", { skip: SKIP }, async () => {
  const app = await startApp({
    plan: measureFixture(),
    view: { reportView: "by-project", reportZoom: "month", reportProjectMeasure: "fte", reportProjectMode: "table" }
  });
  const oldApp = await startApp({
    plan: measureFixture(),
    view: { reportView: "allocation-by-project", reportZoom: "month", reportProjectMode: "table" }
  });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-projectcard", "/report.html");

    function projectTableExpression() {
      return `(function () {
        var table = document.querySelector('.report-projectcard .report-table');
        if (!table) return null;
        var rows = [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
          return {
            cells: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; }),
            over: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.classList.contains('is-over'); }),
            swatches: tr.querySelectorAll('.report-name__swatch').length
          };
        });
        return {
          heads: [].slice.call(table.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
          titles: [].slice.call(table.querySelectorAll('thead th')).map(function (th) {
            return { text: th.textContent, title: th.title };
          }),
          rows: rows
        };
      })()`;
    }

    async function projectGeometry() {
      return browser.evaluate(`(function () {
        var table = document.querySelector('.report-projectcard .report-table');
        function rect(el) {
          var r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width };
        }
        return {
          heads: [].slice.call(table.querySelectorAll('thead th')).map(rect),
          rows: [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
            return [].slice.call(tr.querySelectorAll('td')).map(rect);
          })
        };
      })()`);
    }

    const initial = await browser.evaluate(`(function () {
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      }
      var nav = [].slice.call(document.querySelectorAll('.report-nav__item .stack__name'))
        .map(function (n) { return n.textContent.trim(); });
      var current = document.querySelector('.report-nav__item[aria-current] .stack__name');
      var measure = document.querySelector('.report-mode[aria-label="Measure"]');
      var mode = document.querySelector('.report-mode[aria-label="Table or area plot"]');
      var controls = document.querySelector('.report-tagcontrols');
      var bar = document.querySelector('.report-tagbar');
      var card = document.querySelector('.report-projectcard');
      var table = card.querySelector('.report-table');
      return {
        nav: nav,
        current: current ? current.textContent.trim() : null,
        heading: document.querySelector('.report__heading').textContent,
        sub: document.querySelector('.report__sub').textContent,
        measureLabels: [].slice.call(measure.querySelectorAll('.report-mode__btn')).map(function (b) { return b.textContent.trim(); }),
        measurePressed: [].slice.call(measure.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(mode.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modeOrder: (measure.compareDocumentPosition(mode) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        measureRect: rect(measure),
        modeRect: rect(mode),
        controlsRight: rect(controls).right,
        barRight: rect(bar).right,
        barHasControls: bar.contains(controls),
        controlsTop: rect(controls).top,
        headingRect: rect(document.querySelector('.report__heading')),
        controlsBottom: rect(controls).bottom,
        tableRight: rect(table).right,
        tableTop: rect(table).top,
        cardCount: document.querySelectorAll('.report-projectcard').length,
        cardClass: card.className,
        cols: card.querySelectorAll('colgroup col').length,
        areaCards: document.querySelectorAll('.report-area').length
      };
    })()`);
    assert.equal(initial.nav.length, 6);
    assert.equal(initial.nav.filter((label) => label === "By project").length, 1);
    assert.equal(initial.nav.includes("FTE-days by project"), false);
    assert.equal(initial.nav.includes("Allocation by project"), false);
    assert.equal(initial.current, "By project");
    assert.equal(initial.heading, "FTE-days by project");
    assert.match(initial.sub, /One row per project/);
    assert.match(initial.sub, /Of plan/);
    assert.deepEqual(initial.measureLabels, ["FTE-days", "Allocation"]);
    assert.deepEqual(initial.measurePressed, ["true", "false"]);
    assert.deepEqual(initial.modePressed, ["true", "false"]);
    assert.equal(initial.modeOrder, true, "Measure is not first in the control group");
    assert.ok(initial.measureRect.right <= initial.modeRect.left - 1, "the two switches are not side by side");
    assert.equal(initial.barHasControls, false, "the switches still sit in the chooser bar");
    assert.ok(Math.abs(initial.controlsTop - initial.headingRect.top) <= 1,
      "the switches are not top-aligned with the view title");
    assert.ok(Math.abs(initial.controlsRight - initial.tableRight) <= 2,
      "the control group is not right-aligned with the project table");
    assert.ok(initial.controlsBottom <= initial.tableTop, "the switches sit below the project table");
    assert.equal(initial.cardCount, 1, "the project table should be one compact card");
    assert.match(initial.cardClass, /report-card/);
    assert.match(initial.cardClass, /report-projectcard/);
    assert.equal(initial.cols, 4, "the two-month project table should share a four-column plan");
    assert.equal(initial.areaCards, 0);

    const fteTable = await browser.evaluate(projectTableExpression());
    assert.deepEqual(fteTable.heads, ["Project", "Jan", "Total", "Of plan"]);
    assert.equal(fteTable.heads.includes("Tags"), false, "the project table still heads a Tags column");
    fteTable.titles.forEach((head) => {
      if (head.text === "Total") assert.equal(head.title, "Total FTE-days over the period.");
      if (head.text === "Of plan") assert.equal(head.title, "Share of the plan's total FTE-days.");
    });
    assert.deepEqual(fteTable.rows.map((r) => r.cells), [
      ["Atlas", "22.0", "22.0", "57%"],
      ["Borealis", "11.0", "11.0", "29%"],
      ["Solo", "5.5", "5.5", "14%"],
      ["Total", "38.5", "38.5", "100%"]
    ]);
    assert.deepEqual(fteTable.rows.map((r) => r.swatches), [1, 1, 1, 0],
      "project rows should keep their colour swatch");
    fteTable.rows.forEach((row) => assert.equal(row.over.some(Boolean), false));
    const fteGeometry = await projectGeometry();

    /* --- switching to Allocation keeps Table and the same column edges --- */
    await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      var table = document.querySelector('.report-projectcard .report-table');
      if (!h || h.textContent.trim() !== 'Allocation by project' || !table) return false;
      var cells = [].slice.call(table.querySelectorAll('tbody tr td'));
      return cells.length > 0 && cells[1].textContent === '100%';
    })()`, "Allocation measure never switched the project heading and table cells");
    const allocation = await browser.evaluate(`(function () {
      var table = document.querySelector('.report-projectcard .report-table');
      return {
        heading: document.querySelector('.report__heading').textContent,
        sub: document.querySelector('.report__sub').textContent,
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        titles: [].slice.call(table.querySelectorAll('thead th')).map(function (th) {
          return { text: th.textContent, title: th.title };
        })
      };
    })()`);
    assert.equal(allocation.heading, "Allocation by project");
    assert.match(allocation.sub, /share of the capacity/);
    assert.match(allocation.sub, /Of plan/);
    assert.match(allocation.sub, /over-allocation/);
    assert.deepEqual(allocation.measurePressed, ["false", "true"]);
    assert.deepEqual(allocation.modePressed, ["true", "false"], "switching measure disturbed the mode");
    allocation.titles.forEach((head) => {
      if (head.text === "Total") {
        assert.equal(head.title, "Share of the capacity the plan offers over the period; 100% is full capacity and above 100% is over-allocation.");
      }
      if (head.text === "Of plan") assert.equal(head.title, "Share of the plan's total FTE-days.");
    });
    const allocTable = await browser.evaluate(projectTableExpression());
    assert.deepEqual(allocTable.heads, ["Project", "Jan", "Total", "Of plan"]);
    assert.deepEqual(allocTable.rows.map((r) => r.cells), [
      ["Atlas", "100%", "100%", "57%"],
      ["Borealis", "50%", "50%", "29%"],
      ["Solo", "25%", "25%", "14%"],
      ["Total", "175%", "175%", "100%"]
    ]);
    assert.equal(allocTable.rows[0].over.every(Boolean), false, "100% is not over-allocation");
    assert.equal(allocTable.rows[1].over[1], false);
    assert.equal(allocTable.rows[3].over[1], true, "175% bucket utilisation is not marked over-allocated");
    assert.equal(allocTable.rows[3].over[2], true, "175% period utilisation is not marked over-allocated");
    assert.equal(allocTable.rows[3].over[3], false, "Of plan is never an over-allocation share");
    const allocGeometry = await projectGeometry();
    assert.equal(allocGeometry.heads.length, fteGeometry.heads.length);
    allocGeometry.heads.forEach((cell, c) => {
      assert.ok(Math.abs(cell.left - fteGeometry.heads[c].left) <= 1.5, "header column " + c + " left edge moved");
      assert.ok(Math.abs(cell.right - fteGeometry.heads[c].right) <= 1.5, "header column " + c + " right edge moved");
    });
    allocGeometry.rows.forEach((row, r) => row.forEach((cell, c) => {
      assert.ok(Math.abs(cell.left - fteGeometry.rows[r][c].left) <= 1.5, "row " + r + " cell " + c + " left edge moved");
      assert.ok(Math.abs(cell.right - fteGeometry.rows[r][c].right) <= 1.5, "row " + r + " cell " + c + " right edge moved");
    }));
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportView === "by-project" &&
        raw.view.reportProjectMeasure === "allocation" && raw.view.reportProjectMode === "table" &&
        raw.view.reportTagMeasure === "fte" && raw.view.reportTagMode === "table";
    }, "the project measure was not stored independently of By tag's");

    /* --- one stacked project area chart under either measure -------------- */
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, "!!document.querySelector('.report-area')", "Area mode never drew the project chart");
    await until(browser, chartsFitted(), "the project area chart never fitted its card width");
    const area = await browser.evaluate(`(function () {
      var card = document.querySelector('.report-area');
      var svg = card.querySelector('.report-area__chart');
      return {
        heading: document.querySelector('.report__heading').textContent,
        sub: document.querySelector('.report__sub').textContent,
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        cards: document.querySelectorAll('.report-area').length,
        grids: document.querySelectorAll('.report-areagrid').length,
        tableCards: document.querySelectorAll('.report-projectcard').length,
        head: card.querySelector('.report-card__head').textContent.trim(),
        legend: [].slice.call(card.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
        legendSwatches: card.querySelectorAll('.report-area__legend-item i').length,
        fills: [].slice.call(card.querySelectorAll('.report-area__band')).map(function (p) { return p.style.fill; }),
        ticks: [].slice.call(svg.querySelectorAll('.report-chart__tick')).map(function (t) { return t.textContent; }),
        live: !!card.querySelector('[role="status"]'),
        tabindex: svg.getAttribute('tabindex')
      };
    })()`);
    assert.equal(area.heading, "Allocation by project");
    assert.match(area.sub, /One stacked area chart/);
    assert.match(area.sub, /delivery projects/);
    assert.match(area.sub, /no capacity/);
    assert.doesNotMatch(area.sub, /\brows?\b|\bcolumns?\b|Of plan|\bTotal\b/);
    assert.deepEqual(area.measurePressed, ["false", "true"]);
    assert.deepEqual(area.modePressed, ["false", "true"]);
    assert.equal(area.cards, 1, "Area mode should draw one stacked project chart card");
    assert.equal(area.grids, 0, "the project area mode should not draw a small-multiple grid");
    assert.equal(area.tableCards, 0);
    assert.equal(area.head, "Projects");
    assert.deepEqual(area.legend, ["Atlas", "Borealis", "Solo"]);
    assert.equal(area.legendSwatches, 3, "each project legend item should have its own swatch");
    assert.deepEqual(area.fills, ["var(--proj-0)", "var(--proj-1)", "var(--proj-2)"]);
    assert.equal(area.live, true);
    assert.equal(area.tabindex, "0");
    const pctTicks = area.ticks.filter((t) => /%$/.test(t));
    assert.ok(pctTicks.length >= 2, "the Allocation chart has no percentage y ticks");
    assert.equal(pctTicks[0], "0%");
    assert.equal(pctTicks.at(-1), "200%", "the project Allocation chart did not leave room above 100%");

    // Hovering the Atlas band states the plan utilisation and that project's
    // own share, and the keyboard focus reads the bucket total alone.
    const point = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-area__chart');
      svg.scrollIntoView({ block: 'center' });
      var r = svg.getBoundingClientRect();
      var vb = svg.viewBox.baseVal;
      var plotW = vb.width - 42 - 10;
      var plotH = vb.height - 12 - 30;
      var x = 42 + plotW / 2;
      var y = 12 + plotH - (0.5 / 2) * plotH;
      return {
        x: r.left + (x / vb.width) * r.width,
        y: r.top + (y / vb.height) * r.height
      };
    })()`);
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none" });
    await until(browser, "document.querySelector('.report-area__chart').classList.contains('is-reading')",
      "hovering the project chart never drew the ruler");
    const hover = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-area__chart');
      return {
        words: svg.querySelector('.report-chart__readout-text').textContent,
        live: document.querySelector('.report-area__body [role="status"]').textContent
      };
    })()`);
    assert.equal(hover.words, "Jan: 175% \u00b7 Atlas 100%");
    assert.equal(hover.live, hover.words);
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2, button: "none" });
    const keys = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-area__chart');
      var words = svg.querySelector('.report-chart__readout-text');
      svg.focus();
      var first = words.textContent;
      svg.blur();
      return first;
    })()`);
    assert.equal(keys, "Jan: 175%");

    /* --- switching measure preserves Area and keeps the percentage scale -- */
    await clickPage(browser, '.report-mode__btn[data-measure="fte"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      var card = document.querySelector('.report-area');
      return !!h && h.textContent.trim() === 'FTE-days by project' && !!card &&
        [].slice.call(card.querySelectorAll('.report-chart__tick')).every(function (t) { return !/%$/.test(t.textContent); });
    })()`, "Area mode never switched back to FTE-days");
    await until(browser, chartsFitted(), "the FTE-days project chart never fitted its card width");
    const fteArea = await browser.evaluate(`(function () {
      var card = document.querySelector('.report-area');
      var svg = card.querySelector('.report-area__chart');
      return {
        sub: document.querySelector('.report__sub').textContent,
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        cards: document.querySelectorAll('.report-area').length,
        legend: [].slice.call(card.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
        ticks: [].slice.call(svg.querySelectorAll('.report-chart__tick')).map(function (t) { return t.textContent; })
      };
    })()`);
    assert.match(fteArea.sub, /One stacked area chart/);
    assert.match(fteArea.sub, /FTE-days/);
    assert.doesNotMatch(fteArea.sub, /\brows?\b|\bcolumns?\b|Of plan|\bTotal\b/);
    assert.deepEqual(fteArea.modePressed, ["false", "true"], "switching measure disturbed Area mode");
    assert.equal(fteArea.cards, 1);
    assert.deepEqual(fteArea.legend, ["Atlas", "Borealis", "Solo"]);
    assert.ok(fteArea.ticks.includes("40"), "the FTE-days project chart should scale above the 38.5 plan total");

    /* --- no-capacity days read no capacity and never 0% or NaN ------------ */
    await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      return !!h && h.textContent.trim() === 'Allocation by project' && !!document.querySelector('.report-area__chart');
    })()`, "Allocation Area never returned");
    await clickPage(browser, '.zoom__btn[data-zoom="day"]');
    await until(browser, `(function () {
      var svg = document.querySelector('.report-area__chart');
      return !!svg && svg.querySelectorAll('.report-chart__tick').length > 0 &&
        /%/.test([].slice.call(svg.querySelectorAll('.report-chart__tick')).map(function (t) { return t.textContent; }).join(','));
    })()`, "Day zoom never rebucketed the project Allocation chart");
    const day = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-area__chart');
      var words = svg.querySelector('.report-chart__readout-text');
      svg.focus();
      var first = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      var second = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      var saturday = words.textContent;
      var nans = /NaN/.test(svg.textContent) ||
        /NaN/.test([].slice.call(svg.querySelectorAll('path')).map(function (p) { return p.getAttribute('d'); }).join(' '));
      svg.blur();
      return { first: first, second: second, saturday: saturday, nans: nans };
    })()`);
    assert.match(day.first, /^1 Jan: /);
    assert.match(day.second, /^2 Jan: /);
    assert.equal(day.saturday, "3 Jan: no capacity");
    assert.doesNotMatch(day.saturday, /NaN|0%/);
    assert.equal(day.nans, false, "a no-capacity bucket produced NaN geometry");
    await clickPage(browser, '.zoom__btn[data-zoom="month"]');
    await until(browser, chartsFitted(), "Month zoom never restored the project chart");
    await until(browser, `(function () {
      var svg = document.querySelector('.report-area__chart');
      return !!svg && svg.querySelectorAll('.report-chart__tick').length > 0;
    })()`, "Month zoom never restored the project chart ticks");

    /* --- both project settings persist and restore on reload -------------- */
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportView === "by-project" &&
        raw.view.reportProjectMeasure === "allocation" && raw.view.reportProjectMode === "area" &&
        raw.view.reportTagMeasure === "fte" && raw.view.reportTagMode === "table";
    }, "the project measure and mode were not stored as view settings");
    await openApp(browser, app.base, 1400, 900, ".report-area", "/report.html");
    await until(browser, chartsFitted(), "the restored project area chart never fitted");
    const reloaded = await browser.evaluate(`(function () {
      return {
        current: document.querySelector('.report-nav__item[aria-current] .stack__name').textContent.trim(),
        heading: document.querySelector('.report__heading').textContent,
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        cards: document.querySelectorAll('.report-area').length
      };
    })()`);
    assert.equal(reloaded.current, "By project");
    assert.equal(reloaded.heading, "Allocation by project");
    assert.deepEqual(reloaded.measurePressed, ["false", "true"]);
    assert.deepEqual(reloaded.modePressed, ["false", "true"]);
    assert.equal(reloaded.cards, 1);

    /* --- old allocation-by-project opens the merged page in Allocation ---- */
    await openApp(browser, oldApp.base, 1400, 900, ".report-projectcard", "/report.html");
    const migrated = await browser.evaluate(`(function () {
      var current = document.querySelector('.report-nav__item[aria-current] .stack__name');
      return {
        current: current ? current.textContent.trim() : null,
        heading: document.querySelector('.report__heading').textContent,
        measurePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Measure"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        modePressed: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Table or area plot"] .report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        heads: [].slice.call(document.querySelectorAll('.report-projectcard thead th')).map(function (th) { return th.textContent; })
      };
    })()`);
    assert.equal(migrated.current, "By project");
    assert.equal(migrated.heading, "Allocation by project");
    assert.deepEqual(migrated.measurePressed, ["false", "true"]);
    assert.deepEqual(migrated.modePressed, ["true", "false"]);
    assert.deepEqual(migrated.heads, ["Project", "Jan", "Total", "Of plan"]);
  } finally {
    await browser.kill();
  }
});

/*
 * A twelve-month By project table is fifteen compact columns - Project, the
 * twelve months, Total and Of plan - and must shrink with the report before it
 * scrolls, keeping the same column edges in both measures, just as By tag's
 * shared column plan does.
 */
test("By project table columns shrink before the table scrolls", { skip: SKIP }, async () => {
  const app = await startApp({
    plan: yearPlan(),
    view: { reportView: "by-project", reportZoom: "month", reportProjectMeasure: "fte", reportProjectMode: "table" }
  });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1920, 900, ".report-projectcard .report-table", "/report.html");
    await until(browser,
      "document.querySelectorAll('.report-projectcard thead th').length === 15",
      "the twelve-month By project table never drew its columns");

    async function snapshot() {
      return browser.evaluate(`(function () {
        var stack = document.querySelector('.report-projecttable');
        var table = stack.querySelector('.report-table');
        function rect(el) {
          var r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width };
        }
        var clipped = [];
        [].slice.call(table.querySelectorAll('thead th, tbody td')).forEach(function (cell) {
          if (cell.classList.contains('report-table__name')) return;
          if (cell.scrollWidth > cell.clientWidth + 1) {
            clipped.push({ text: cell.textContent, scroll: cell.scrollWidth, client: cell.clientWidth });
          }
        });
        return {
          stack: { clientWidth: stack.clientWidth, scrollWidth: stack.scrollWidth, scrollLeft: stack.scrollLeft },
          pad: parseFloat(getComputedStyle(table.querySelector('tbody td')).paddingLeft),
          heads: [].slice.call(table.querySelectorAll('thead th')).map(rect),
          rows: [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
            return [].slice.call(tr.querySelectorAll('td')).map(rect);
          }),
          clipped: clipped
        };
      })()`);
    }

    function assertSameGeometry(a, b, label) {
      assert.equal(a.heads.length, b.heads.length, label + ": header column count changed");
      a.heads.forEach((cell, c) => {
        assert.ok(Math.abs(cell.left - b.heads[c].left) <= 1.5, label + ": header column " + c + " left edge moved");
        assert.ok(Math.abs(cell.right - b.heads[c].right) <= 1.5, label + ": header column " + c + " right edge moved");
      });
      assert.equal(a.rows.length, b.rows.length, label + ": row count changed");
      a.rows.forEach((row, r) => row.forEach((cell, c) => {
        assert.ok(Math.abs(cell.left - b.rows[r][c].left) <= 1.5,
          label + ": row " + r + " cell " + c + " left edge moved");
        assert.ok(Math.abs(cell.right - b.rows[r][c].right) <= 1.5,
          label + ": row " + r + " cell " + c + " right edge moved");
      }));
    }

    const wide = await snapshot();
    assert.deepEqual(wide.clipped, [], "a heading or figure is clipped at the wide width");
    assert.ok(wide.stack.scrollWidth <= wide.stack.clientWidth + 1,
      "the twelve-month project table overflows at the wide width");
    for (let c = 1; c < wide.heads.length; c++) {
      assert.ok(Math.abs(wide.heads[c].width - wide.heads[1].width) <= 1,
        "the numeric columns are not one shared width at the wide width");
    }

    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, `(function () {
      var stack = document.querySelector('.report-projecttable');
      return !!stack && stack.clientWidth > 900 && stack.clientWidth < 1000;
    })()`, "the project report never settled at the medium width");
    const medium = await snapshot();
    assert.ok(medium.stack.scrollWidth <= medium.stack.clientWidth + 1,
      "the twelve-month project table still overflows at the medium width");
    assert.deepEqual(medium.clipped, [], "a heading or figure is clipped at the medium width");
    assert.ok(medium.heads[0].width < wide.heads[0].width - 1,
      "the project column is not narrower at the medium width");
    assert.ok(medium.heads[1].width < wide.heads[1].width * 0.85,
      "the numeric columns are not visibly narrower at the medium width");
    assert.ok(medium.pad < wide.pad, "the project cell padding did not shrink at the medium width");

    await clickPage(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      return !!h && h.textContent.trim() === 'Allocation by project';
    })()`, "Allocation never drew at the medium width");
    const mediumAlloc = await snapshot();
    assert.deepEqual(mediumAlloc.clipped, [], "an Allocation heading or figure is clipped at the medium width");
    assertSameGeometry(medium, mediumAlloc, "medium project measure switch");
    await clickPage(browser, '.report-mode__btn[data-measure="fte"]');
    await until(browser, `(function () {
      var h = document.querySelector('.report__heading');
      return !!h && h.textContent.trim() === 'FTE-days by project';
    })()`, "FTE-days never came back at the medium width");

    await browser.send("Emulation.setDeviceMetricsOverride", { width: 640, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, `(function () {
      var stack = document.querySelector('.report-projecttable');
      return !!stack && stack.clientWidth < 400 && stack.scrollWidth > stack.clientWidth;
    })()`, "the project table never activated its horizontal scrollport at the narrow width");
    const narrow = await snapshot();
    assert.deepEqual(narrow.clipped, [], "a heading or figure is clipped at the narrow width");
    const scrolled = await browser.evaluate(`(function () {
      var stack = document.querySelector('.report-projecttable');
      stack.scrollLeft = 200;
      return stack.scrollLeft;
    })()`);
    assert.ok(scrolled > 0, "the project table did not scroll horizontally at the narrow width");
    const narrowScrolled = await snapshot();
    const shift = narrow.heads[1].left - narrowScrolled.heads[1].left;
    assert.ok(Math.abs(shift - scrolled) <= 2, "the project table did not scroll by its own offset");
    const sticky = await browser.evaluate(`(function () {
      var stack = document.querySelector('.report-projecttable');
      var name = stack.querySelector('tbody td.report-table__name');
      return name.getBoundingClientRect().left - stack.getBoundingClientRect().left;
    })()`);
    assert.ok(Math.abs(sticky) <= 3, "the sticky project name column scrolled away at the narrow width");
  } finally {
    await browser.kill();
  }
});

/*
 * The By project area chart's taller frame: one stacked chart carrying many
 * Projects gets 320 CSS pixels to stay readable, while By tag's key-card area
 * charts keep their 196-pixel frame. The taller chart, its legend, ticks and
 * readout stay inside the card, and the By project Area report fits without
 * vertical or horizontal scrolling at the two standard laptop viewports under
 * both measures and with the shared Keys and Tags filter active.
 */
function laptopPlan() {
  const plan = measureFixture();
  ["Cedar", "Dune", "Elm", "Fir", "Gorse", "Heath"].forEach(function (name, i) {
    const id = name.toLowerCase();
    plan.projects.push({
      id: id, name: name, colour: i + 3,
      tags: i % 2 === 0 ? ["skill:Backend"] : ["api:Solar"], notes: ""
    });
    plan.assignments.push({
      id: "a-" + id, projectId: id, personId: "anna",
      start: "2026-01-01", end: "2026-01-31", share: 10 + i, tags: [], note: ""
    });
  });
  return plan;
}

test("the By project area chart is taller and still fits a laptop viewport", { skip: SKIP }, async () => {
  const app = await startApp({
    plan: laptopPlan(),
    view: {
      reportView: "by-project",
      reportZoom: "month",
      reportProjectMeasure: "fte",
      reportProjectMode: "area",
      reportTagMeasure: "fte",
      reportTagMode: "area"
    }
  });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    async function clickNav(label) {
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

    async function setProjectMeasure(measure) {
      await clickPage(browser, '.report-mode__btn[data-measure="' + measure + '"]');
      const heading = measure === "fte" ? "FTE-days by project" : "Allocation by project";
      await until(browser, `(function () {
        var h = document.querySelector('.report__heading');
        return !!h && h.textContent.trim() === ${JSON.stringify(heading)} &&
          !!document.querySelector('.report-area__chart');
      })()`, heading + " never drew in Area mode");
      await until(browser, chartsFitted(), heading + " chart never fitted its card width");
    }

    async function setProjectFilter(active) {
      const state = await browser.evaluate(`(function () {
        var chip = [].slice.call(document.querySelectorAll('.report-tags--keys .report-tag--choice')).find(function (c) {
          return c.textContent.trim() === 'api';
        });
        return chip ? chip.getAttribute('data-state') : null;
      })()`);
      assert.ok(state === "on" || state === "off", "the API key chip is missing");
      if ((state === "off") !== active) {
        await clickChipByText(browser, ".report-tags--keys", "api");
      }
      await until(browser, `(function () {
        var sub = document.querySelector('.report__sub');
        return !!sub && ${active ? "/matching projects/.test(sub.textContent)" : "/delivery projects/.test(sub.textContent)"};
      })()`, (active ? "the matching-projects" : "the delivery-projects") + " subtitle never drew");
      await until(browser, chartsFitted(), "the project chart never refitted after filtering");
    }

    for (const [width, height] of [[1280, 720], [1366, 768]]) {
      await openApp(browser, app.base, width, height, ".report-area", "/report.html");
      await until(browser, chartsFitted(), "the project chart never fitted at " + width + "x" + height);

      for (const measure of ["fte", "allocation"]) {
        await setProjectMeasure(measure);
        for (const filtered of [false, true]) {
          await setProjectFilter(filtered);
          const where = width + "x" + height + " " + measure + (filtered ? " filtered" : "");
          const measured = await browser.evaluate(`(function () {
            var scroller = document.getElementById('scroller');
            var card = document.querySelector('.report-area');
            var plot = card.querySelector('.report-area__plot');
            var svg = card.querySelector('.report-area__chart');
            var legend = card.querySelector('.report-area__legend');
            var note = document.querySelector('.report__note');
            var live = card.querySelector('.report-area__body [role="status"]');
            function box(el) {
              var r = el.getBoundingClientRect();
              return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
            }
            return {
              innerWidth: window.innerWidth,
              innerHeight: window.innerHeight,
              docScrollHeight: document.documentElement.scrollHeight,
              docScrollWidth: document.documentElement.scrollWidth,
              scroller: {
                scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight,
                scrollWidth: scroller.scrollWidth, clientWidth: scroller.clientWidth,
                bottom: scroller.getBoundingClientRect().bottom
              },
              card: box(card),
              svg: box(svg),
              legend: box(legend),
              legendItems: [].slice.call(legend.querySelectorAll('.report-area__legend-item')).map(function (i) {
                return i.textContent.trim();
              }),
              noteBottom: note ? note.getBoundingClientRect().bottom : null,
              hostWidth: Math.round(plot.clientWidth),
              svgWidthAttr: Number(svg.getAttribute('width')),
              svgHeightAttr: Number(svg.getAttribute('height')),
              viewBox: svg.getAttribute('viewBox'),
              ticks: [].slice.call(svg.querySelectorAll('.report-chart__tick')).map(function (t) {
                return { text: t.textContent, rect: box(t) };
              }),
              bands: [].slice.call(svg.querySelectorAll('.report-area__band')).map(function (p) {
                return box(p);
              }),
              live: !!live
            };
          })()`);

          assert.ok(measured.docScrollHeight <= measured.innerHeight,
            where + ": the page scrolls vertically (" + measured.docScrollHeight + " > " + measured.innerHeight + ")");
          assert.ok(measured.docScrollWidth <= measured.innerWidth,
            where + ": the page overflows horizontally (" + measured.docScrollWidth + " > " + measured.innerWidth + ")");
          assert.ok(measured.scroller.scrollHeight <= measured.scroller.clientHeight + 1,
            where + ": the report scroller scrolls vertically (" + measured.scroller.scrollHeight + " > " + measured.scroller.clientHeight + ")");
          assert.ok(measured.scroller.scrollWidth <= measured.scroller.clientWidth + 1,
            where + ": the report scroller overflows horizontally");
          assert.ok(measured.card.bottom <= measured.scroller.bottom + 0.5,
            where + ": the chart card falls below the viewport");
          if (measured.noteBottom !== null) {
            assert.ok(measured.noteBottom <= measured.scroller.bottom + 0.5,
              where + ": the absences note falls below the viewport");
          }

          assert.equal(measured.svgHeightAttr, 320, where + ": By project chart height attribute");
          assert.equal(measured.viewBox, "0 0 " + measured.hostWidth + " 320",
            where + ": By project viewBox does not match the measured CSS-pixel frame");
          assert.equal(measured.svgWidthAttr, measured.hostWidth,
            where + ": By project chart is not drawn at the measured card width");
          assert.ok(Math.abs(measured.svg.height - 320) <= 0.5,
            where + ": By project chart rendered " + measured.svg.height + "px tall");
          assert.ok(measured.svg.width > 0, where + ": By project chart has no width");

          assert.ok(measured.legendItems.length > 0, where + ": the legend names no bands");
          assert.equal(measured.legendItems.includes("Solo"), !filtered,
            where + ": the legend does not follow the active filter");
          assert.equal(measured.live, true, where + ": the live region is missing");

          function inside(outer, inner, label) {
            assert.ok(inner.left >= outer.left - 0.5,
              label + ": left edge " + inner.left + " is left of " + outer.left);
            assert.ok(inner.right <= outer.right + 0.5,
              label + ": right edge " + inner.right + " exceeds " + outer.right);
            assert.ok(inner.top >= outer.top - 0.5,
              label + ": top edge " + inner.top + " is above " + outer.top);
            assert.ok(inner.bottom <= outer.bottom + 0.5,
              label + ": bottom edge " + inner.bottom + " exceeds " + outer.bottom);
          }
          inside(measured.card, measured.svg, where + " chart");
          inside(measured.card, measured.legend, where + " legend");
          assert.ok(measured.legend.top >= measured.svg.bottom - 0.5,
            where + ": the legend overlaps the chart");
          measured.ticks.forEach(function (tick) {
            inside(measured.svg, tick.rect, where + " tick " + tick.text);
          });
          measured.bands.forEach(function (band, i) {
            inside(measured.svg, band, where + " band " + i);
          });

          await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, button: "none" });
          await browser.evaluate(`(function () {
            document.querySelector('.report-area__chart').focus();
            return true;
          })()`);
          await until(browser, "document.querySelector('.report-area__chart').classList.contains('is-reading')",
            where + ": focusing the chart never drew the readout");
          const reading = await browser.evaluate(`(function () {
            var card = document.querySelector('.report-area');
            var svg = card.querySelector('.report-area__chart');
            var box = svg.querySelector('.report-chart__readout-box');
            var text = svg.querySelector('.report-chart__readout-text');
            function rect(el) {
              var r = el.getBoundingClientRect();
              return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
            }
            return {
              svg: rect(svg),
              box: rect(box),
              text: rect(text),
              words: text.textContent,
              live: card.querySelector('.report-area__body [role="status"]').textContent
            };
          })()`);
          assert.ok(reading.words.length > 0, where + ": the readout is empty");
          assert.equal(reading.live, reading.words, where + ": the live region does not state the readout");
          inside(reading.svg, reading.box, where + " readout box");
          inside(reading.box, reading.text, where + " readout text");
          await browser.evaluate(`(function () {
            document.querySelector('.report-area__chart').blur();
            return true;
          })()`);
          await until(browser, `(function () {
            var card = document.querySelector('.report-area');
            return !card.querySelector('.report-area__chart').classList.contains('is-reading') &&
              card.querySelector('.report-area__body [role="status"]').textContent === '';
          })()`, where + ": the readout stayed after blur");
        }
      }
    }

    /* --- By tag's key-card area charts keep the shorter frame ------------- */
    await openApp(browser, app.base, 1280, 720, ".report-area", "/report.html");
    await until(browser, chartsFitted(), "the By project chart never returned before checking By tag");
    await setProjectFilter(false);
    await clickNav("By tag");
    for (const measure of ["fte", "allocation"]) {
      await clickPage(browser, '.report-mode__btn[data-measure="' + measure + '"]');
      const heading = measure === "fte" ? "FTE-days by tag" : "Allocation by tag";
      await until(browser, `(function () {
        var h = document.querySelector('.report__heading');
        return !!h && h.textContent.trim() === ${JSON.stringify(heading)} &&
          document.querySelectorAll('.report-areagrid .report-area__chart').length > 0;
      })()`, heading + " never drew its area cards");
      await until(browser, chartsFitted(), heading + " area charts never fitted their cards");
      const tagCharts = await browser.evaluate(`(function () {
        return [].slice.call(document.querySelectorAll('.report-areagrid .report-area__chart')).map(function (svg) {
          var r = svg.getBoundingClientRect();
          return {
            heightAttr: Number(svg.getAttribute('height')),
            viewBoxHeight: svg.viewBox.baseVal.height,
            renderedHeight: r.height
          };
        });
      })()`);
      assert.ok(tagCharts.length > 0, heading + " drew no area charts");
      tagCharts.forEach(function (chart, i) {
        assert.equal(chart.heightAttr, 196, heading + " card " + i + " height attribute changed");
        assert.equal(chart.viewBoxHeight, 196, heading + " card " + i + " viewBox height changed");
        assert.ok(Math.abs(chart.renderedHeight - 196) <= 0.5,
          heading + " card " + i + " rendered " + chart.renderedHeight + "px tall");
      });
    }
  } finally {
    await browser.kill();
  }
});
