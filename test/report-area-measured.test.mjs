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
      var mode = document.querySelector('.report-mode');
      var btns = [].slice.call(document.querySelectorAll('.report-mode__btn'));
      var cards = [].slice.call(document.querySelectorAll('.report-tagcard'));
      var total = document.querySelector('.report-tablewrap--tagtotal');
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
    // Right of the chooser, its bottom aligned with the last (Tags) chip row,
    // above the content.
    assert.ok(Math.abs(table.mode.right - table.bar.right) <= 1,
      "the switch is not at the right of the bar");
    assert.ok(table.mode.left >= table.head.right - 1, "the switch overlaps the chooser");
    assert.ok(Math.abs(table.mode.bottom - table.tagsRow.bottom) <= 2,
      "the switch bottom is not aligned with the Tags row");
    assert.ok(table.mode.bottom <= table.cardsTop, "the switch sits below the content");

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
        pressed: [].slice.call(document.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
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
        var mode = document.querySelector('.report-mode__btn');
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
