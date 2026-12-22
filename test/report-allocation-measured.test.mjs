/*
 * Utilisation measured in a browser: the restyled area-card
 * plot, its four headline stats beneath the chart, the shared People-tag
 * chooser and its
 * filtered capacity/allocation figures, the free/over/no-capacity readout, the
 * over-allocation signal hatch, the keyboard and pointer ruler, the clear empty
 * states, and a laptop-fit check at 1280x720 and 1366x768 with and without the
 * People-tag filter.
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

const tempDir = scratch("report-allocation-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

/*
 * January-March 2026 at Month zoom: 22, 20 and 22 weekdays. Anna offers 22, 20
 * and 22 days and works Solar at 100% plus Terra at 50%; Ben offers half time
 * (11, 10, 11) and works Solar at 100% in January and February; Cleo offers
 * 17, 20 and 22 (five days off in January) and has no work.
 *
 * January allocates 55 over 50 offered (110%, 5.0 over); February 50 over 50
 * (100%, 0.0 free); March 33 over 55 (60%, 22.0 free). The period is 138 over
 * 155 (89%, 17.0 free). Matching only skill:Python (Anna and Ben) leaves 138
 * over 96 (144%, 42.0 over), with the January and February buckets over their
 * roofs. Anna alone (team:Core) is 96 over 64, and Ben alone (team:Ops) 42 over
 * 32. People tags carry weights that the allow-list ignores.
 */
function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-03-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin",
        tags: ["team:Core:60", "skill:Python:40"], note: "" },
      { id: "ben", name: "Ben Okafor", availability: 50, location: "Berlin",
        tags: ["team:Ops", "skill:Python"], note: "" },
      { id: "cleo", name: "Cleo Sato", availability: 100, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: [], notes: "" },
      { id: "terra", name: "Terra", colour: 1, tags: [], notes: "" },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-03-31", share: 100, tags: [], note: "" },
      { id: "a2", projectId: "terra", personId: "anna", start: "2026-01-01", end: "2026-03-31", share: 50, tags: [], note: "" },
      { id: "a3", projectId: "solar", personId: "ben", start: "2026-01-01", end: "2026-02-28", share: 100, tags: [], note: "" },
      { id: "a4", projectId: "leave", personId: "cleo", start: "2026-01-08", end: "2026-01-14", share: 100, tags: [], note: "" }
    ],
    holidays: [],
    milestones: [],
    tagColours: { colours: {} }
  };
}

async function startApp(plan) {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(plan || fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: {
      reportView: "allocation",
      reportZoom: "month",
      milestones: false
    }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, planFile, configFile };
}

function chartsFitted() {
  return `(function () {
    var host = document.querySelector('.report-area__plot');
    var svg = host && host.querySelector('.report-area__chart');
    if (!host || !svg) return false;
    var w = Math.round(host.clientWidth);
    return w > 0 && Number(svg.getAttribute('width')) === w;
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

function readStats() {
  return `(function () {
    return [].slice.call(document.querySelectorAll('.report-stat')).map(function (item) {
      return {
        key: item.getAttribute('data-stat'),
        label: item.querySelector('.report-stat__label').textContent,
        value: item.querySelector('.report-stat__value').childNodes[0].textContent,
        unit: item.querySelector('.report-stat__unit') ? item.querySelector('.report-stat__unit').textContent : '',
        over: item.classList.contains('is-over')
      };
    });
  })()`;
}

async function stats(browser) {
  return browser.evaluate(readStats());
}

async function waitOffered(browser, value) {
  await until(browser, `(function () {
    var item = document.querySelector('.report-stat[data-stat="offered"]');
    if (!item) return false;
    var value = item.querySelector('.report-stat__value').childNodes[0].textContent;
    return value === ${JSON.stringify(value)};
  })()`, "the Offered capacity stat never became " + value);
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

async function allTagsOn(browser) {
  const states = await chipStates(browser);
  const on = states.tags.every((chip) => chip.text === "All" || chip.state === "on");
  if (!on) {
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var chips = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'));
      return chips.length > 0 && chips.every(function (c) { return c.getAttribute('data-state') === 'on'; });
    })()`, "the Tags chips never returned to all on");
  }
}

async function hoverBucket(browser, index) {
  const point = await browser.evaluate(`(function () {
    var svg = document.querySelector('.report-allocation__chart');
    svg.scrollIntoView({ block: 'center' });
    var r = svg.getBoundingClientRect();
    var width = Number(svg.getAttribute('width'));
    var height = Number(svg.getAttribute('height'));
    var n = document.querySelectorAll('.report-stat').length ? 3 : 3;
    var plotW = width - 42 - 10;
    var plotH = height - 12 - 30;
    var x = 42 + ((${index} + 0.5) / n) * plotW;
    var y = 12 + plotH / 2;
    return {
      x: r.left + (x / width) * r.width,
      y: r.top + (y / height) * r.height
    };
  })()`);
  await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none" });
  await until(browser, "document.querySelector('.report-allocation__chart').classList.contains('is-reading')",
    "hovering the allocation chart never drew the ruler");
  return browser.evaluate(`(function () {
    var svg = document.querySelector('.report-allocation__chart');
    return {
      words: svg.querySelector('.report-chart__readout-text').textContent,
      live: document.querySelector('.report-area__body [role="status"]').textContent,
      x1: svg.querySelector('.report-chart__rule').getAttribute('x1'),
      x2: svg.querySelector('.report-chart__rule').getAttribute('x2')
    };
  })()`);
}

test("Utilisation draws the area-card plot, stats, People filter and readout", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-allocation", "/report.html");
    await until(browser, chartsFitted(), "the allocation chart never fitted its card width");

    /* --- card language, legend, subtitle, stats and no display toggle --- */
    const initial = await browser.evaluate(`(function () {
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      }
      var card = document.querySelector('.report-allocationcard');
      var body = document.querySelector('.report-allocation');
      var svg = document.querySelector('.report-allocation__chart');
      var head = card.querySelector('.report-card__head');
      var legend = card.querySelector('.report-area__legend');
      var stats = document.querySelector('.report-stats');
      var sub = document.querySelector('.report__sub');
      var range = document.createRange();
      range.selectNodeContents(sub);
      var tops = [];
      [].slice.call(range.getClientRects()).forEach(function (r) {
        if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) tops.push(r.top);
      });
      var cs = getComputedStyle(sub);
      return {
        heading: document.querySelector('.report__heading').textContent.trim(),
        sub: sub.textContent,
        subLines: tops.length,
        subHeight: sub.getBoundingClientRect().height,
        subLineHeight: parseFloat(cs.lineHeight),
        cardClass: card.className,
        cardHead: head.textContent.trim(),
        cardHeadClass: head.className,
        svgClass: svg.getAttribute('class'),
        svgRole: svg.getAttribute('role'),
        svgTabIndex: svg.getAttribute('tabindex'),
        svgLabel: svg.getAttribute('aria-label'),
        svgWidth: Number(svg.getAttribute('width')),
        svgHeight: Number(svg.getAttribute('height')),
        svgViewBox: svg.getAttribute('viewBox'),
        hostWidth: Math.round(document.querySelector('.report-area__plot').clientWidth),
        chartHeight: rect(svg).height,
        legendItems: [].slice.call(legend.querySelectorAll('.report-area__legend-item')).map(function (item) {
          return {
            text: item.textContent.trim(),
            swatchClass: item.querySelector('i').className,
            background: getComputedStyle(item.querySelector('i')).backgroundColor,
            borderTop: getComputedStyle(item.querySelector('i')).borderTopWidth
          };
        }),
        legendInsideCard: legend.getBoundingClientRect().top >= svg.getBoundingClientRect().bottom - 0.5,
        statsCount: document.querySelectorAll('.report-stat').length,
        bodyOrder: [].slice.call(body.children).map(function (el) { return el.className; }),
        chooserRows: document.querySelectorAll('.report-taghead__row').length,
        keys: [].slice.call(document.querySelectorAll('.report-tags--keys .report-tag--choice')).map(function (c) { return c.textContent.trim(); }),
        tags: [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice')).map(function (c) { return c.textContent.trim(); }),
        modeSwitches: document.querySelectorAll('.report-mode').length,
        oldChart: document.querySelectorAll('.report-chartcard, .report-legend').length,
        overPaths: document.querySelectorAll('.report-chart__over').length,
        overFill: document.querySelector('.report-chart__over') ? document.querySelector('.report-chart__over').getAttribute('fill') : null,
        hatchLines: document.querySelectorAll('.report-chart__hatch-line').length,
        hatchStroke: document.querySelector('.report-chart__hatch-line') ?
          getComputedStyle(document.querySelector('.report-chart__hatch-line')).stroke : null,
        capStroke: getComputedStyle(svg.querySelector('.report-chart__cap')).stroke,
        allocStroke: getComputedStyle(svg.querySelector('.report-chart__alloc')).stroke,
        allocFill: getComputedStyle(svg.querySelector('.report-chart__alloc-band')).fill,
        hasAbsencesNote: [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
          return n.textContent === "Absences are left out.";
        })
      };
    })()`);
    assert.equal(initial.heading, "Utilisation");
    assert.match(initial.sub, /quiet roof band/);
    assert.match(initial.sub, /allocated work the line beneath it/);
    assert.match(initial.sub, /stats below/);
    assert.match(initial.sub, /ruler reads each month's share and headroom/);
    assert.ok(initial.subLines >= 1 && initial.subLines <= 2, "the subtitle wraps to " + initial.subLines + " rows");
    assert.ok(Math.abs(initial.subHeight - initial.subLineHeight * 2) <= 0.6,
      "the subtitle does not reserve two rows");
    assert.match(initial.cardClass, /\breport-card\b/);
    assert.match(initial.cardClass, /\breport-area\b/);
    assert.equal(initial.cardHead, "Capacity vs allocation");
    assert.match(initial.cardHeadClass, /report-card__head/);
    assert.match(initial.svgClass, /report-area__chart/);
    assert.equal(initial.svgRole, "group");
    assert.equal(initial.svgTabIndex, "0");
    assert.match(initial.svgLabel, /Utilisation over month/);
    assert.equal(initial.svgHeight, 280);
    assert.equal(initial.svgViewBox, "0 0 " + initial.hostWidth + " 280");
    assert.equal(initial.svgWidth, initial.hostWidth);
    assert.ok(Math.abs(initial.chartHeight - 280) <= 0.5, "the chart rendered " + initial.chartHeight + "px tall");
    assert.deepEqual(initial.legendItems.map((i) => i.text), ["Allocation", "Capacity"]);
    assert.match(initial.legendItems[0].swatchClass, /report-area__swatch--ink/);
    assert.match(initial.legendItems[1].swatchClass, /report-area__swatch--band/);
    assert.equal(initial.legendInsideCard, true);
    assert.equal(initial.statsCount, 4);
    assert.match(initial.bodyOrder[0], /report-allocationcard/);
    assert.match(initial.bodyOrder[1], /report-stats/);
    assert.equal(initial.chooserRows, 2);
    assert.deepEqual(initial.keys, ["All", "skill", "team"]);
    assert.deepEqual(initial.tags, ["All", "skill:Python", "team:Core", "team:Ops"]);
    assert.equal(initial.modeSwitches, 0, "the allocation report drew a Display/Measure switch");
    assert.equal(initial.oldChart, 0, "the old chart card or legend is still in the page");
    assert.equal(initial.hasAbsencesNote, true);
    // The unfiltered plan's January is over its roof, so the signal hatch is
    // drawn above the roof; the roof edge is quiet, the allocation ink clear.
    assert.equal(initial.overPaths, 1);
    assert.equal(initial.overFill, "url(#pact-allocation-hatch)");
    assert.ok(initial.hatchLines > 0);
    assert.notEqual(initial.capStroke, initial.allocStroke, "the roof and allocation lines share one stroke");
    assert.notEqual(initial.capStroke, initial.hatchStroke, "the roof wears the signal colour");
    assert.match(initial.allocFill, /color-mix|rgba|rgb/);

    const initialStats = await stats(browser);
    assert.deepEqual(initialStats.map((s) => [s.key, s.label, s.value, s.unit, s.over]), [
      ["allocated", "Allocated", "138.0", "FTE-days", false],
      ["offered", "Offered capacity", "155.0", "FTE-days", false],
      ["utilisation", "Utilisation", "89%", "", false],
      ["headroom", "Headroom", "17.0", "FTE-days", false]
    ]);

    /* --- pointer and keyboard ruler: over, exact and free wording -------- */
    const hoverJan = await hoverBucket(browser, 0);
    assert.equal(hoverJan.words, "Jan: 55.0 / 50.0 FTE-days \u00b7 110% \u00b7 5.0 FTE-days over");
    assert.equal(hoverJan.live, hoverJan.words, "the live region does not state the readout");
    assert.equal(hoverJan.x1, hoverJan.x2);
    const hoverMar = await hoverBucket(browser, 2);
    assert.equal(hoverMar.words, "Mar: 33.0 / 55.0 FTE-days \u00b7 60% \u00b7 22.0 FTE-days free");
    assert.equal(hoverMar.live, hoverMar.words);
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2, button: "none" });
    await until(browser, `(function () {
      var svg = document.querySelector('.report-allocation__chart');
      return !svg.classList.contains('is-reading') &&
        document.querySelector('.report-area__body [role="status"]').textContent === '';
    })()`, "the readout stayed after the pointer left");

    const keys = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-allocation__chart');
      var words = svg.querySelector('.report-chart__readout-text');
      svg.focus();
      var first = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      var second = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
      var end = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
      var home = words.textContent;
      svg.blur();
      return { first: first, second: second, end: end, home: home, hidden: !svg.classList.contains('is-reading') };
    })()`);
    assert.equal(keys.first, "Jan: 55.0 / 50.0 FTE-days \u00b7 110% \u00b7 5.0 FTE-days over");
    assert.equal(keys.second, "Feb: 50.0 / 50.0 FTE-days \u00b7 100% \u00b7 0.0 FTE-days free");
    assert.equal(keys.end, "Mar: 33.0 / 55.0 FTE-days \u00b7 60% \u00b7 22.0 FTE-days free");
    assert.equal(keys.home, keys.first);
    assert.equal(keys.hidden, true, "the keyboard focus left the readout showing");

    /* --- a bucket with no offered capacity says no capacity -------------- */
    await clickPage(browser, '.zoom__btn[data-zoom="day"]');
    await until(browser, `(function () {
      var svg = document.querySelector('.report-allocation__chart');
      return !!svg && svg.querySelectorAll('.report-chart__tick').length > 10;
    })()`, "the allocation chart never rebucketed to days");
    await until(browser, chartsFitted(), "the day allocation chart never fitted its card width");
    const noCapacity = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-allocation__chart');
      var words = svg.querySelector('.report-chart__readout-text');
      svg.focus();
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      var saturday = words.textContent;
      svg.blur();
      return { saturday: saturday };
    })()`);
    assert.equal(noCapacity.saturday, "3 Jan: 0.0 / 0.0 FTE-days \u00b7 no capacity");
    assert.doesNotMatch(noCapacity.saturday, /%|free|over|Infinity|NaN/);
    await clickPage(browser, '.zoom__btn[data-zoom="month"]');
    await until(browser, `(function () {
      var svg = document.querySelector('.report-allocation__chart');
      return !!svg && svg.querySelectorAll('.report-chart__tick').length === 6;
    })()`, "Month zoom never restored the three buckets");
    await until(browser, chartsFitted(), "the month allocation chart never refitted");

    /* --- the People filter narrows capacity and allocation together ------ */
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var chips = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'));
      return chips.length > 0 && chips.every(function (c) { return c.getAttribute('data-state') === 'off'; });
    })()`, "Tags All never cleared every chip");
    assert.equal((await browser.evaluate("document.querySelector('.report-allocation .report__note').textContent")),
      "Nothing is selected yet - tick the tags the people should match.");
    const cleared = await browser.evaluate(`(function () {
      return {
        stats: document.querySelectorAll('.report-stats').length,
        card: document.querySelectorAll('.report-allocationcard').length,
        chart: document.querySelectorAll('.report-allocation__chart').length,
        chooser: document.querySelectorAll('.report-taghead').length,
        absences: [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
          return n.textContent === "Absences are left out.";
        })
      };
    })()`);
    assert.equal(cleared.stats, 0);
    assert.equal(cleared.card, 0);
    assert.equal(cleared.chart, 0);
    assert.equal(cleared.chooser, 1);
    assert.equal(cleared.absences, true);

    await clickChipByText(browser, ".report-tags--tags", "skill:Python");
    await until(browser, `(function () {
      var item = document.querySelector('.report-stat[data-stat="offered"]');
      if (!item) return false;
      return item.querySelector('.report-stat__value').childNodes[0].textContent === '96.0';
    })()`, "filtering to skill:Python never recomputed the offered capacity");
    await until(browser, chartsFitted(), "the filtered allocation chart never fitted its card width");
    const filtered = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-allocation__chart');
      var sub = document.querySelector('.report__sub');
      var ticks = [].slice.call(svg.querySelectorAll('.report-chart__tick')).map(function (t) { return t.textContent; });
      var over = svg.querySelector('.report-chart__over');
      var alloc = svg.querySelector('.report-chart__alloc');
      var r = alloc.getBoundingClientRect();
      var sr = svg.getBoundingClientRect();
      return {
        sub: sub.textContent,
        ticks: ticks,
        overPath: over ? over.getAttribute('d') : null,
        overFill: over ? over.getAttribute('fill') : null,
        allocTop: r.top,
        svgTop: sr.top,
        allocBottom: r.bottom,
        svgBottom: sr.bottom,
        legend: [].slice.call(document.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
        matching: 2
      };
    })()`);
    assert.match(filtered.sub, /people matching the selected tags/);
    assert.match(filtered.sub, /the stats below give their period totals/);
    // The scale reaches the filtered allocation's 55, so the top tick is 60 and
    // the allocation line stays inside the plot rather than being clipped.
    assert.ok(filtered.ticks.includes("60"), "the top tick does not cover the allocation: " + filtered.ticks.join(","));
    assert.ok(filtered.allocTop >= filtered.svgTop - 0.5, "the allocation line is clipped above the plot");
    assert.ok(filtered.allocBottom <= filtered.svgBottom + 0.5, "the allocation line is clipped below the plot");
    assert.ok(filtered.overPath && filtered.overPath.length > 0, "the over-allocation hatch is missing");
    assert.equal(filtered.overFill, "url(#pact-allocation-hatch)");
    assert.deepEqual(filtered.legend, ["Allocation", "Capacity"]);

    const filteredStats = await stats(browser);
    assert.deepEqual(filteredStats.map((s) => [s.key, s.label, s.value, s.unit, s.over]), [
      ["allocated", "Allocated", "138.0", "FTE-days", false],
      ["offered", "Offered capacity", "96.0", "FTE-days", false],
      ["utilisation", "Utilisation", "144%", "", true],
      ["headroom", "Headroom", "42.0", "FTE-days over", true]
    ]);
    const filteredReadouts = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-allocation__chart');
      var words = svg.querySelector('.report-chart__readout-text');
      svg.focus();
      var jan = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      var feb = words.textContent;
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
      var mar = words.textContent;
      svg.blur();
      return { jan: jan, feb: feb, mar: mar };
    })()`);
    assert.equal(filteredReadouts.jan, "Jan: 55.0 / 33.0 FTE-days \u00b7 167% \u00b7 22.0 FTE-days over");
    assert.equal(filteredReadouts.feb, "Feb: 50.0 / 30.0 FTE-days \u00b7 167% \u00b7 20.0 FTE-days over");
    assert.equal(filteredReadouts.mar, "Mar: 33.0 / 33.0 FTE-days \u00b7 100% \u00b7 0.0 FTE-days free");

    /* --- the same selection is shared with By person --------------------- */
    await clickNav(browser, "By person");
    await until(browser, "!!document.querySelector('.report-personcard')", "By person never drew");
    const shared = await chipStates(browser);
    assert.equal(shared.tags.find((c) => c.text === "skill:Python").state, "on");
    assert.equal(shared.tags.find((c) => c.text === "team:Core").state, "off");
    assert.equal(shared.tags.find((c) => c.text === "team:Ops").state, "off");
    const personRows = await browser.evaluate(`[].slice.call(document.querySelectorAll('.report-personcard tbody tr')).map(function (tr) {
      return tr.querySelector('td').textContent;
    })`);
    assert.deepEqual(personRows, ["Anna Meier", "Ben Okafor", "Total"]);
    // A tick in By person reaches Utilisation in turn: clearing
    // skill:Python leaves team:Ops, which matches Ben alone (42 over 32).
    await clickChipByText(browser, ".report-tags--tags", "skill:Python");
    await clickChipByText(browser, ".report-tags--tags", "team:Ops");
    await until(browser, `(function () {
      var chips = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'));
      var states = {};
      chips.forEach(function (c) { states[c.textContent.trim()] = c.getAttribute('data-state'); });
      return states["team:Ops"] === "on" && states["skill:Python"] === "off" && states["team:Core"] === "off";
    })()`, "the By person chips never left team:Ops alone on");
    await clickNav(browser, "Utilisation");
    await until(browser, `(function () {
      var item = document.querySelector('.report-stat[data-stat="offered"]');
      if (!item) return false;
      return item.querySelector('.report-stat__value').childNodes[0].textContent === '32.0';
    })()`, "Utilisation never followed By person's shared People-tag choice");
    const benStats = await stats(browser);
    assert.deepEqual(benStats.map((s) => [s.key, s.value, s.unit, s.over]), [
      ["allocated", "42.0", "FTE-days", false],
      ["offered", "32.0", "FTE-days", false],
      ["utilisation", "131%", "", true],
      ["headroom", "10.0", "FTE-days over", true]
    ]);

    /* --- the no-matches clear state under the report Filter -------------- */
    await allTagsOn(browser);
    await waitOffered(browser, "155.0");
    await browser.evaluate(`(function () {
      var input = document.getElementById('filter-input');
      input.value = 'Cleo';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await until(browser, `(function () {
      var item = document.querySelector('.report-stat[data-stat="offered"]');
      return !!item && item.querySelector('.report-stat__value').childNodes[0].textContent === '59.0';
    })()`, "the Filter never narrowed the allocation report to Cleo");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `document.querySelector('.report-allocation .report__note') &&
      document.querySelector('.report-allocation .report__note').textContent === 'Nothing is selected yet - tick the tags the people should match.'`,
      "clearing Tags under the Filter never drew the none-selected note");
    await clickChipByText(browser, ".report-tags--tags", "skill:Python");
    await until(browser, `(function () {
      var note = document.querySelector('.report-allocation .report__note');
      return !!note && note.textContent === 'No people match the selected tags.';
    })()`, "a Filter and tag selection matching no Person never drew the no-matches note");
    const noMatches = await browser.evaluate(`(function () {
      return {
        stats: document.querySelectorAll('.report-stats').length,
        card: document.querySelectorAll('.report-allocationcard').length,
        chooser: document.querySelectorAll('.report-taghead').length
      };
    })()`);
    assert.equal(noMatches.stats, 0);
    assert.equal(noMatches.card, 0);
    assert.equal(noMatches.chooser, 1);
    await clickPage(browser, "#filter-clear");
    await until(browser, `(function () {
      var item = document.querySelector('.report-stat[data-stat="offered"]');
      return !!item && item.querySelector('.report-stat__value').childNodes[0].textContent === '96.0';
    })()`, "clearing the Filter never restored the matching People");
  } finally {
    await browser.kill();
  }
});

/* The view's measured layout: every box a laptop viewport has to hold. */
const LAYOUT = `(function () {
  function box(el) {
    var r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
  }
  var scroller = document.getElementById('scroller');
  var sub = document.querySelector('.report__sub');
  var range = document.createRange();
  range.selectNodeContents(sub);
  var tops = [];
  [].slice.call(range.getClientRects()).forEach(function (r) {
    if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) tops.push(r.top);
  });
  var cs = getComputedStyle(sub);
  var stats = document.querySelector('.report-stats');
  var card = document.querySelector('.report-allocationcard');
  var plot = document.querySelector('.report-area__plot');
  var svg = document.querySelector('.report-allocation__chart');
  var legend = document.querySelector('.report-area__legend');
  var note = [].slice.call(document.querySelectorAll('.report__note')).find(function (n) {
    return n.textContent === 'Absences are left out.';
  });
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
    sub: {
      text: sub.textContent, lines: tops.length, height: box(sub).height,
      lineHeight: parseFloat(cs.lineHeight), scrollHeight: sub.scrollHeight,
      clientHeight: sub.clientHeight, top: box(sub).top, bottom: box(sub).bottom
    },
    stats: stats ? { box: box(stats), count: stats.querySelectorAll('.report-stat').length } : null,
    card: card ? box(card) : null,
    svg: svg ? box(svg) : null,
    legend: legend ? box(legend) : null,
    noteBottom: note ? box(note).bottom : null,
    noteTop: note ? box(note).top : null,
    hostWidth: Math.round(plot ? plot.clientWidth : 0),
    svgWidthAttr: svg ? Number(svg.getAttribute('width')) : null,
    svgHeightAttr: svg ? Number(svg.getAttribute('height')) : null,
    viewBox: svg ? svg.getAttribute('viewBox') : null
  };
})()`;

test("Utilisation fits a laptop viewport with and without the People-tag filter", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    for (const [width, height] of [[1280, 720], [1366, 768]]) {
      await openApp(browser, app.base, width, height, ".report-allocationcard", "/report.html");
      await until(browser, chartsFitted(), "the allocation chart never fitted at " + width + "x" + height);
      const unfiltered = await browser.evaluate(LAYOUT);
      await clickChipByText(browser, ".report-tags--tags", "All");
      await clickChipByText(browser, ".report-tags--tags", "skill:Python");
      await waitOffered(browser, "96.0");
      await until(browser, chartsFitted(), "the filtered allocation chart never fitted at " + width + "x" + height);
      const filtered = await browser.evaluate(LAYOUT);
      for (const [state, measured] of [["unfiltered", unfiltered], ["filtered", filtered]]) {
        const where = width + "x" + height + " " + state;
        assert.ok(measured.docScrollHeight <= measured.innerHeight,
          where + ": the page scrolls vertically (" + measured.docScrollHeight + " > " + measured.innerHeight + ")");
        assert.ok(measured.docScrollWidth <= measured.innerWidth,
          where + ": the page overflows horizontally (" + measured.docScrollWidth + " > " + measured.innerWidth + ")");
        assert.ok(measured.scroller.scrollHeight <= measured.scroller.clientHeight + 1,
          where + ": the report scroller scrolls vertically (" + measured.scroller.scrollHeight + " > " +
          measured.scroller.clientHeight + ")");
        assert.ok(measured.scroller.scrollWidth <= measured.scroller.clientWidth + 1,
          where + ": the report scroller overflows horizontally");
        assert.ok(measured.stats && measured.stats.count === 4, where + ": the four-stat strip is missing");
        assert.ok(measured.card, where + ": the chart card is missing");
        assert.ok(measured.card.bottom <= measured.scroller.bottom + 0.5,
          where + ": the chart card falls below the viewport (" + measured.card.bottom + " > " +
          measured.scroller.bottom + ")");
        assert.ok(measured.noteBottom !== null && measured.noteBottom <= measured.scroller.bottom + 0.5,
          where + ": the absences note falls below the viewport");
        assert.ok(measured.stats.box.top >= measured.card.bottom - 0.5,
          where + ": the stats sit above or overlap the chart card");
        assert.ok(measured.noteTop !== null && measured.stats.box.bottom <= measured.noteTop + 0.5,
          where + ": the stats fall at or below the absences note");
        assert.ok(measured.legend.top >= measured.svg.bottom - 0.5,
          where + ": the legend overlaps the chart");
        assert.ok(measured.legend.bottom <= measured.card.bottom + 0.5,
          where + ": the legend falls outside the card");
        assert.ok(measured.svg.left >= measured.card.left - 0.5 &&
          measured.svg.right <= measured.card.right + 0.5,
          where + ": the chart falls outside the card");
        assert.equal(measured.svgHeightAttr, 280, where + ": the allocation chart height changed");
        assert.equal(measured.svgWidthAttr, measured.hostWidth,
          where + ": the chart is not drawn at its measured card width");
        assert.equal(measured.viewBox, "0 0 " + measured.hostWidth + " 280",
          where + ": the viewBox does not match the measured CSS-pixel frame");
        assert.ok(measured.svg.height >= 279.5 && measured.svg.height <= 280.5,
          where + ": the chart rendered " + measured.svg.height + "px tall");
        assert.ok(measured.sub.lines >= 1 && measured.sub.lines <= 2,
          where + ": the subtitle wraps to " + measured.sub.lines + " rows");
        assert.ok(Math.abs(measured.sub.height - measured.sub.lineHeight * 2) <= 0.6,
          where + ": the subtitle does not reserve two rows");
        assert.ok(measured.sub.scrollHeight <= measured.sub.clientHeight + 2,
          where + ": the subtitle overflows its reserved rows");
      }
      const where = width + "x" + height;
      assert.ok(Math.abs(filtered.sub.height - unfiltered.sub.height) <= 0.5,
        where + ": filtering changed the subtitle height");
      assert.ok(Math.abs(filtered.sub.top - unfiltered.sub.top) <= 0.5,
        where + ": filtering moved the subtitle");
      assert.ok(Math.abs(filtered.stats.box.height - unfiltered.stats.box.height) <= 0.5,
        where + ": the over headroom wrapped and changed the stats strip height");
      assert.ok(Math.abs(filtered.card.top - unfiltered.card.top) <= 0.5,
        where + ": filtering moved the chart card from " + unfiltered.card.top + " to " + filtered.card.top);
      // With nothing ticked the stats and chart are gone, and the shorter
      // empty state still fits the viewport without scroll.
      await clickChipByText(browser, ".report-tags--tags", "All");
      await waitOffered(browser, "155.0");
      await clickChipByText(browser, ".report-tags--tags", "All");
      await until(browser, `(function () {
        var note = document.querySelector('.report-allocation .report__note');
        return !!note && note.textContent === 'Nothing is selected yet - tick the tags the people should match.';
      })()`, where + ": clearing every tag never drew the none-selected state");
      const cleared = await browser.evaluate(LAYOUT);
      assert.equal(cleared.stats, null, where + ": a stat strip drew with nothing selected");
      assert.equal(cleared.card, null, where + ": a chart card drew with nothing selected");
      assert.ok(cleared.docScrollHeight <= cleared.innerHeight,
        where + ": the empty state scrolls vertically (" + cleared.docScrollHeight + " > " + cleared.innerHeight + ")");
      assert.ok(cleared.scroller.scrollHeight <= cleared.scroller.clientHeight + 1,
        where + ": the report scroller scrolls in the empty state");
      assert.ok(cleared.docScrollWidth <= cleared.innerWidth,
        where + ": the empty state overflows horizontally");
      // Reset the plan's shared tag choice for the next viewport.
      await allTagsOn(browser);
      await waitOffered(browser, "155.0");
    }

    /* --- the stat strip folds to two pairs without horizontal overflow --- */
    await browser.send("Emulation.setDeviceMetricsOverride",
      { width: 640, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, chartsFitted(), "the allocation chart never fitted the narrow report");
    const narrow = await browser.evaluate(`(function () {
      var item = document.querySelector('.report-stat');
      var rest = [].slice.call(document.querySelectorAll('.report-stat'));
      var tops = [];
      rest.forEach(function (el) {
        var top = el.getBoundingClientRect().top;
        if (!tops.some(function (t) { return Math.abs(t - top) < 1; })) tops.push(top);
      });
      return {
        rows: tops.length,
        cols: Math.round(document.querySelector('.report-stats').getBoundingClientRect().width /
          (item.getBoundingClientRect().width || 1)),
        docScrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      };
    })()`);
    assert.ok(narrow.rows >= 2, "the stat strip did not fold on a narrow report");
    assert.ok(narrow.docScrollWidth <= narrow.innerWidth + 1, "the narrow report gained horizontal overflow");
  } finally {
    await browser.kill();
  }
});

test("a report with no offered People tags says so instead of drawing an empty chart", { skip: SKIP }, async () => {
  const plan = fixturePlan();
  plan.people = plan.people.map((person) => Object.assign({}, person, { tags: [] }));
  const app = await startApp(plan);
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-allocation", "/report.html");
    const seen = await browser.evaluate(`(function () {
      var note = document.querySelector('.report-allocation .report__note');
      return {
        note: note ? note.textContent : null,
        stats: document.querySelectorAll('.report-stats').length,
        card: document.querySelectorAll('.report-allocationcard').length,
        chart: document.querySelectorAll('.report-allocation__chart').length,
        chooser: document.querySelectorAll('.report-taghead').length,
        sub: document.querySelector('.report__sub').textContent,
        absences: [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
          return n.textContent === "Absences are left out.";
        })
      };
    })()`);
    assert.equal(seen.note, "No people tags in this report.");
    assert.equal(seen.stats, 0);
    assert.equal(seen.card, 0);
    assert.equal(seen.chart, 0);
    assert.equal(seen.chooser, 1);
    assert.match(seen.sub, /quiet roof band/);
    assert.equal(seen.absences, true);
  } finally {
    await browser.kill();
  }
});
