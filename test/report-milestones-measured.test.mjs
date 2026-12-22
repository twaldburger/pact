/*
 * Milestones on the report plots, measured in a browser: with the shared
 * Milestones switch on, Utilisation and both stacked area plots (By project
 * Area and By tag Area) each draw one quiet vertical rule per visible
 * milestone date at the chart's own x, carrying the full milestone label in
 * its title and painted over the grid and under the data ink and readout.
 * Table-only reports draw no plot and no rule, and switching Milestones off
 * removes the rules from every report plot.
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
import { ELLIPSIS, LABEL_SEPARATOR } from "../public/lib/label.mjs";
import { chartGeometry, chartMilestoneRules } from "../public/lib/chart.mjs";
import { milestoneLabel, milestoneMarks } from "../public/lib/milestones.mjs";
import { AREA_CHART } from "../public/lib/report-area.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("report-milestones-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

const MILESTONES = [
  { id: "launch", name: "Launch", date: "2026-01-05", colour: 1, tags: [], notes: "", projectIds: [] },
  { id: "cutover", name: "Cutover", date: "2026-02-05", colour: 2, tags: [], notes: "", projectIds: [] },
  { id: "review", name: "Review", date: "2026-03-05", colour: 3, tags: [], notes: "", projectIds: [] }
];

const FULL_LABELS = [
  "Launch" + LABEL_SEPARATOR + "5 Jan",
  "Cutover" + LABEL_SEPARATOR + "5 Feb",
  "Review" + LABEL_SEPARATOR + "5 Mar"
];

const CROWDED_MILESTONES = [
  { id: "kickoff", name: "Kickoff", date: "2026-01-05", colour: 1, tags: [], notes: "", projectIds: [] },
  { id: "cutover", name: "Cutover window rehearsal", date: "2026-01-10", colour: 2,
    tags: [], notes: "", projectIds: [] },
  { id: "cutover-again", name: "Second cutover", date: "2026-01-10", colour: 3,
    tags: [], notes: "", projectIds: [] },
  { id: "close", name: "Production close", date: "2026-01-18", colour: 4, tags: [], notes: "", projectIds: [] },
  { id: "audit", name: "Final audit", date: "2026-03-31", colour: 5, tags: [], notes: "", projectIds: [] }
];

const CROWDED_FULL_LABELS = [
  "Kickoff" + LABEL_SEPARATOR + "5 Jan",
  "Cutover window rehearsal" + LABEL_SEPARATOR + "10 Jan +1",
  "Production close" + LABEL_SEPARATOR + "18 Jan",
  "Final audit" + LABEL_SEPARATOR + "31 Mar"
];

function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-03-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin",
        tags: ["team:Core"], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0,
        tags: ["api:Solar", "skill:Backend"], notes: "" },
      { id: "borealis", name: "Borealis", colour: 1, tags: ["api:Solar"], notes: "" }
    ],
    assignments: [
      { id: "a-atlas", projectId: "atlas", personId: "anna",
        start: "2026-01-01", end: "2026-03-31", share: 50, tags: [], note: "" },
      { id: "a-borealis", projectId: "borealis", personId: "anna",
        start: "2026-01-01", end: "2026-03-31", share: 25, tags: [], note: "" }
    ],
    holidays: [],
    milestones: MILESTONES,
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
      reportView: "by-project",
      reportProjectMode: "area",
      reportZoom: "month",
      milestones: true
    }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, configFile: configFile };
}

function expectedRules(width, height, plan) {
  const geom = chartGeometry(width, height, AREA_CHART.pad, 3, 1);
  const source = plan || fixturePlan();
  const marks = milestoneMarks(source.milestones, source.projects, ["atlas", "borealis"],
    source.range.start, 90);
  const buckets = [
    { start: "2026-01-01", end: "2026-01-31" },
    { start: "2026-02-01", end: "2026-02-28" },
    { start: "2026-03-01", end: "2026-03-31" }
  ];
  return { geom: geom, rules: chartMilestoneRules(marks, true, buckets, geom) };
}

function chartsFitted() {
  return `(function () {
    var hosts = [].slice.call(document.querySelectorAll('.report-area__plot'));
    if (hosts.length === 0) return false;
    return hosts.every(function (host) {
      var svg = host.querySelector('svg.report-chart');
      if (!svg) return false;
      var w = Math.round(host.clientWidth);
      return w > 0 && Number(svg.getAttribute('width')) === w;
    });
  })()`;
}

const MEASURE_CHARTS = `(function () {
  return [].slice.call(document.querySelectorAll('.report-area__plot')).map(function (host) {
    var svg = host.querySelector('svg.report-chart');
    if (!svg) return { missing: true };
    var children = [].slice.call(svg.children);
    function indices(selector) {
      return children.map(function (node, i) {
        return node.matches(selector) ? i : -1;
      }).filter(function (i) { return i >= 0; });
    }
    return {
      missing: false,
      allocation: svg.classList.contains('report-allocation__chart'),
      aria: svg.getAttribute('aria-label'),
      width: Number(svg.getAttribute('width')),
      height: Number(svg.getAttribute('height')),
      hostWidth: Math.round(host.clientWidth),
      lines: [].slice.call(svg.querySelectorAll('.report-chart__milestone')).map(function (line) {
        var title = line.querySelector('title');
        return {
          tag: line.tagName.toLowerCase(),
          cls: line.getAttribute('class'),
          x1: Number(line.getAttribute('x1')),
          x2: Number(line.getAttribute('x2')),
          y1: Number(line.getAttribute('y1')),
          y2: Number(line.getAttribute('y2')),
          title: title ? title.textContent : null,
          palette: line.style.getPropertyValue('--milestone'),
          stroke: getComputedStyle(line).stroke
        };
      }),
      labels: [].slice.call(svg.querySelectorAll('.report-chart__milestone-label')).map(function (label) {
        var title = label.querySelector('title');
        var box = label.getBBox();
        var textNode = label.firstChild && label.firstChild.nodeType === 3 ? label.firstChild : null;
        return {
          tag: label.tagName.toLowerCase(),
          cls: label.getAttribute('class'),
          text: textNode ? textNode.textContent : label.textContent,
          title: title ? title.textContent : null,
          x: Number(label.getAttribute('x')),
          y: Number(label.getAttribute('y')),
          bbox: { x: box.x, y: box.y, width: box.width, height: box.height },
          fill: getComputedStyle(label).fill,
          display: getComputedStyle(label).display,
          visibility: getComputedStyle(label).visibility
        };
      }),
      milestoneIdx: indices('.report-chart__milestone'),
      labelIdx: indices('.report-chart__milestone-label'),
      gridIdx: indices('.report-chart__grid'),
      dataIdx: indices('.report-area__band, .report-chart__alloc-band'),
      readoutIdx: indices('.report-chart__readout')
    };
  });
})()`;

async function measureCharts(browser) {
  return browser.evaluate(MEASURE_CHARTS);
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

async function settle(browser) {
  await browser.evaluate(
    "new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { resolve(true); }); }); })"
  );
}

function assertRuleGeometry(chart, expected, where) {
  chart.lines.forEach((line, i) => {
    const rule = expected.rules[i];
    assert.equal(line.tag, "line", where + ": rule " + i + " is not a line");
    assert.match(line.cls, /report-chart__milestone/, where + ": rule " + i + " class");
    assert.ok(Math.abs(line.x1 - rule.x) <= 0.01 && Math.abs(line.x2 - rule.x) <= 0.01,
      where + ": rule " + i + " is at x " + line.x1 + ", expected " + rule.x);
    assert.ok(Math.abs(line.y1 - expected.geom.top) <= 0.01,
      where + ": rule " + i + " top is " + line.y1);
    assert.ok(Math.abs(line.y2 - (expected.geom.top + expected.geom.plotH)) <= 0.01,
      where + ": rule " + i + " bottom is " + line.y2);
    assert.equal(line.palette, "var(--proj-" + rule.mark.colour + ")",
      where + ": rule " + i + " does not wear the milestone's palette slot");
    assert.notEqual(line.stroke, "none", where + ": rule " + i + " has no stroke");
  });
  // The rules and their labels paint over the grid, under the data ink and
  // under the readout.
  const annotations = chart.milestoneIdx.concat(chart.labelIdx);
  assert.ok(chart.gridIdx.length > 0, where + ": no grid lines to paint above");
  assert.ok(chart.dataIdx.length > 0, where + ": no data ink to paint under");
  assert.ok(Math.max.apply(null, chart.gridIdx) < Math.min.apply(null, chart.milestoneIdx),
    where + ": rules are not over the grid");
  assert.ok(Math.max.apply(null, annotations) < Math.min.apply(null, chart.dataIdx),
    where + ": milestone marks are not under the data ink");
  assert.ok(chart.readoutIdx.length > 0 &&
    Math.max.apply(null, annotations) < Math.min.apply(null, chart.readoutIdx),
    where + ": milestone marks are not under the readout");
}

function assertMilestoneRules(chart, where) {
  assert.equal(chart.missing, false, where + ": chart missing");
  assert.ok(Math.abs(chart.width - chart.hostWidth) <= 0.5,
    where + ": chart is not at its card's measured width");
  assert.equal(chart.lines.length, FULL_LABELS.length,
    where + ": expected one rule per milestone date");
  assert.deepEqual(chart.lines.map((line) => line.title), FULL_LABELS,
    where + ": rule titles must carry the full milestone labels");

  const expected = expectedRules(chart.width, chart.height);
  assertRuleGeometry(chart, expected, where);

  // The roomy fixture's labels are drawn whole beside each rule, with the full
  // label also in the label's own hover title.
  assert.equal(chart.labels.length, FULL_LABELS.length,
    where + ": every roomy milestone should draw its visible label");
  chart.labels.forEach((label, i) => {
    const rule = expected.rules[i];
    assert.equal(label.tag, "text", where + ": label " + i + " is not a text node");
    assert.match(label.cls, /report-chart__milestone-label/, where + ": label " + i + " class");
    assert.equal(label.title, FULL_LABELS[i], where + ": label " + i + " hover title");
    assert.equal(label.text, FULL_LABELS[i], where + ": label " + i + " visible text");
    assert.notEqual(label.display, "none", where + ": label " + i + " display");
    assert.notEqual(label.visibility, "hidden", where + ": label " + i + " visibility");
    assert.ok(label.bbox.width > 0 && label.bbox.height > 0, where + ": label " + i + " has no box");
    assert.ok(label.x > rule.x && label.x <= rule.x + 6,
      where + ": label " + i + " is not beside its rule");
    assert.ok(label.y > expected.geom.top && label.y <= expected.geom.top + 16,
      where + ": label " + i + " is not beside the rule's top");
    const edge = i + 1 < expected.rules.length
      ? expected.rules[i + 1].x
      : expected.geom.left + expected.geom.plotW;
    assert.ok(label.bbox.x + label.bbox.width <= edge + 0.5,
      where + ": label " + i + " reaches into the next rule or past the plot");
    assert.notEqual(label.fill, "none", where + ": label " + i + " has no fill");
  });
}

function assertCrowdedMilestones(chart, plan, where) {
  assert.equal(chart.missing, false, where + ": chart missing");
  assert.equal(chart.lines.length, CROWDED_FULL_LABELS.length,
    where + ": expected one rule per milestone date");
  assert.deepEqual(chart.lines.map((line) => line.title), CROWDED_FULL_LABELS,
    where + ": rule titles must carry the full milestone labels");
  const expected = expectedRules(chart.width, chart.height, plan);
  assertRuleGeometry(chart, expected, where);

  // Every label present carries its full label on hover; the last date at the
  // period's right edge has no room and stays a bare rule.
  assert.ok(chart.labels.length >= 2, where + ": crowded plot should still draw labels where they fit");
  chart.labels.forEach((label) => {
    assert.equal(label.tag, "text", where + ": label is not a text node");
    assert.match(label.cls, /report-chart__milestone-label/, where + ": label class");
    assert.ok(CROWDED_FULL_LABELS.includes(label.title), where + ": label hover title is not the full label");
    assert.notEqual(label.display, "none", where + ": label display");
    assert.notEqual(label.visibility, "hidden", where + ": label visibility");
    assert.ok(label.bbox.width > 0 && label.bbox.height > 0, where + ": label has no box");
    assert.equal(label.title, chart.lines.find((line) => line.title === label.title).title,
      where + ": label and its rule disagree on the full hover label");
  });
  assert.equal(chart.labels.some((label) => label.title === CROWDED_FULL_LABELS[3]), false,
    where + ": the period-end milestone drew a label with no room");

  // The long crowded name is cut or reduced to its name alone under the grid's
  // truncation rule, and never left out when its room fits at least a cut.
  const crowdedTitle = CROWDED_FULL_LABELS[1];
  const crowded = chart.labels.find((label) => label.title === crowdedTitle);
  assert.ok(crowded, where + ": the crowded milestone drew no visible label");
  assert.notEqual(crowded.text, crowdedTitle, where + ": the crowded label was not truncated");
  assert.ok(crowded.text.includes(ELLIPSIS) || crowded.text === "Cutover window rehearsal",
    where + ": the crowded label is not a cut or the name alone: " + JSON.stringify(crowded.text));

  // No two labels overlap; each stays within its own rule's room, over the
  // grid and inside the plot's top band.
  const ordered = chart.labels.slice().sort((a, b) => a.bbox.x - b.bbox.x);
  for (let i = 0; i < ordered.length; i++) {
    const label = ordered[i];
    const ruleIndex = expected.rules.findIndex((rule) => milestoneLabel(rule.mark) === label.title);
    assert.ok(ruleIndex >= 0, where + ": label has no matching rule");
    const rule = expected.rules[ruleIndex];
    const edge = ruleIndex + 1 < expected.rules.length
      ? expected.rules[ruleIndex + 1].x
      : expected.geom.left + expected.geom.plotW;
    assert.ok(label.bbox.x >= rule.x - 0.01, where + ": label starts before its rule");
    assert.ok(label.bbox.x + label.bbox.width <= edge + 0.5,
      where + ": label overlaps the next rule or leaves the plot");
    assert.ok(label.bbox.y >= expected.geom.top - 0.5 &&
      label.bbox.y + label.bbox.height <= expected.geom.top + expected.geom.plotH + 0.5,
      where + ": label is outside the plot's vertical bounds");
    const next = ordered[i + 1];
    if (next) {
      assert.ok(label.bbox.x + label.bbox.width <= next.bbox.x + 0.5,
        where + ": two milestone labels overlap");
    }
  }
}

function assertNoMilestoneRules(charts, where) {
  assert.ok(charts.length > 0, where + ": expected at least one chart");
  charts.forEach((chart, i) => {
    assert.equal(chart.missing, false, where + ": chart " + i + " missing");
    assert.equal(chart.lines.length, 0, where + ": chart " + i + " still drew milestone rules");
  });
}

test("Milestones draw on every report plot, clear with the switch, and leave table-only reports unchanged", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-chart__milestone", "/report.html");
    await until(browser, chartsFitted(), "the By project area chart never fitted its card width");
    await settle(browser);

    /* --- By project Area ------------------------------------------------ */
    const projectCharts = await measureCharts(browser);
    assert.equal(projectCharts.length, 1, "By project Area should draw one stacked chart");
    assert.equal(projectCharts[0].allocation, false);
    assert.match(projectCharts[0].aria, /Projects.*stacked area/);
    assertMilestoneRules(projectCharts[0], "By project Area");

    /* --- By tag Area ---------------------------------------------------- */
    await clickNav(browser, "By tag");
    await until(browser, "!!document.querySelector('.report-mode__btn[data-mode=\"area\"]')",
      "By tag never drew its Display switch");
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser,
      "document.querySelectorAll('.report-area__chart').length >= 2 && " +
      "document.querySelectorAll('.report-chart__milestone').length >= 6",
      "By tag Area never drew its key charts with milestone rules");
    await until(browser, chartsFitted(), "the By tag area charts never fitted their card widths");
    await settle(browser);
    const tagCharts = await measureCharts(browser);
    assert.ok(tagCharts.length >= 2, "By tag Area should draw a chart per key card");
    tagCharts.forEach((chart, i) => {
      assert.equal(chart.allocation, false);
      assert.match(chart.aria, /stacked area/);
      assertMilestoneRules(chart, "By tag Area chart " + i);
    });

    // The By tag People level draws the same key charts with the same rules.
    await clickPage(browser, '.report-mode__btn[data-tag-level="people"]');
    await until(browser,
      "document.querySelectorAll('.report-area__chart').length === 1 && " +
      "document.querySelectorAll('.report-chart__milestone').length >= 3",
      "By tag People Area never drew its key chart with milestone rules");
    await until(browser, chartsFitted(), "the By tag People area charts never fitted their card widths");
    await settle(browser);
    const peopleCharts = await measureCharts(browser);
    assert.equal(peopleCharts.length, 1, "By tag People Area should draw its one key card");
    assertMilestoneRules(peopleCharts[0], "By tag People Area chart");
    // Back to Projects before the table-only checks below.
    await clickPage(browser, '.report-mode__btn[data-tag-level="projects"]');
    await until(browser,
      "document.querySelectorAll('.report-area__chart').length >= 2",
      "By tag Projects Area never returned");

    /* --- Utilisation ---------------------------------------------------- */
    await clickNav(browser, "Utilisation");
    await until(browser, "!!document.querySelector('.report-allocation__chart .report-chart__milestone')",
      "Utilisation never drew its milestone rules");
    await until(browser, chartsFitted(), "the Utilisation chart never fitted its card width");
    await settle(browser);
    const allocationCharts = await measureCharts(browser);
    assert.equal(allocationCharts.length, 1, "Utilisation should draw one chart");
    assert.equal(allocationCharts[0].allocation, true);
    assert.match(allocationCharts[0].aria, /Utilisation over month/);
    assertMilestoneRules(allocationCharts[0], "Utilisation");

    /* --- table-only reports carry no plot and no rules ------------------ */
    await clickNav(browser, "By tag");
    await until(browser, "!!document.querySelector('.report-mode__btn[data-mode=\"table\"]')",
      "By tag never returned with its Display switch");
    await clickPage(browser, '.report-mode__btn[data-mode="table"]');
    await until(browser,
      "document.querySelectorAll('.report-tagcards .report-table').length > 0 && " +
      "document.querySelectorAll('.report-area__plot').length === 0",
      "By tag Table did not draw its table cards alone");
    const tagTable = await browser.evaluate(`(function () {
      return {
        tables: document.querySelectorAll('.report-tagcards .report-table').length,
        charts: document.querySelectorAll('.report-area__plot').length,
        milestones: document.querySelectorAll('.report-chart__milestone').length
      };
    })()`);
    assert.ok(tagTable.tables > 0);
    assert.equal(tagTable.charts, 0);
    assert.equal(tagTable.milestones, 0);

    await clickNav(browser, "By project");
    await until(browser, "!!document.querySelector('.report-mode__btn[data-mode=\"table\"]')",
      "By project never returned with its Display switch");
    await clickPage(browser, '.report-mode__btn[data-mode="table"]');
    await until(browser,
      "!!document.querySelector('.report-projectcard .report-table') && " +
      "document.querySelectorAll('.report-area__plot').length === 0",
      "By project Table did not draw its table alone");
    const projectTable = await browser.evaluate(`(function () {
      return {
        charts: document.querySelectorAll('.report-area__plot').length,
        milestones: document.querySelectorAll('.report-chart__milestone').length
      };
    })()`);
    assert.equal(projectTable.charts, 0);
    assert.equal(projectTable.milestones, 0);

    /* --- switching Milestones off clears every report plot -------------- */
    await browser.evaluate(`(function () {
      var menu = document.getElementById('options-menu');
      if (menu.hidden) document.getElementById('options-btn').click();
      return true;
    })()`);
    await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu never opened");
    await clickPage(browser, "#option-milestones");
    await until(browser,
      "document.getElementById('option-milestones').getAttribute('aria-checked') === 'false'",
      "the Milestones switch never read off");
    await browser.evaluate(`(function () {
      if (!document.getElementById('options-menu').hidden) document.getElementById('options-btn').click();
      return true;
    })()`);
    await until(browser, "document.getElementById('options-menu').hidden", "the Options menu never closed");

    // By project Area still draws its plot, with no rules.
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, "!!document.querySelector('.report-area__chart')", "By project Area never returned");
    await until(browser, chartsFitted(), "the By project area chart never refitted");
    await settle(browser);
    assertNoMilestoneRules(await measureCharts(browser), "By project Area with Milestones off");

    // By tag Area still draws its key plots, with no rules.
    await clickNav(browser, "By tag");
    await until(browser, "!!document.querySelector('.report-mode__btn[data-mode=\"area\"]')",
      "By tag never returned with its Display switch");
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, "document.querySelectorAll('.report-area__chart').length >= 2",
      "By tag Area never returned");
    await until(browser, chartsFitted(), "the By tag area charts never refitted");
    await settle(browser);
    assertNoMilestoneRules(await measureCharts(browser), "By tag Area with Milestones off");

    // Utilisation still draws its plot, with no rules.
    await clickNav(browser, "Utilisation");
    await until(browser, "!!document.querySelector('.report-allocation__chart')",
      "Utilisation never returned");
    await until(browser, chartsFitted(), "the Utilisation chart never refitted");
    await settle(browser);
    assertNoMilestoneRules(await measureCharts(browser), "Utilisation with Milestones off");
  } finally {
    await browser.kill();
  }
});


test("crowded report milestone labels truncate, never overlap, and keep full hover labels", { skip: SKIP }, async () => {
  const plan = fixturePlan();
  plan.milestones = CROWDED_MILESTONES;
  const app = await startApp(plan);
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-chart__milestone-label", "/report.html");
    await until(browser, chartsFitted(), "the By project area chart never fitted its card width");
    await settle(browser);
    const projectCharts = await measureCharts(browser);
    assert.equal(projectCharts.length, 1);
    assertCrowdedMilestones(projectCharts[0], plan, "By project Area crowded");

    await clickNav(browser, "By tag");
    await until(browser, "!!document.querySelector('.report-mode__btn[data-mode=\"area\"]')",
      "By tag never drew its Display switch");
    await clickPage(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser,
      "document.querySelectorAll('.report-area__chart').length >= 2 && " +
      "document.querySelectorAll('.report-chart__milestone-label').length >= 4",
      "By tag Area never drew its crowded milestone labels");
    await until(browser, chartsFitted(), "the By tag area charts never fitted their card widths");
    await settle(browser);
    const tagCharts = await measureCharts(browser);
    assert.ok(tagCharts.length >= 2);
    tagCharts.forEach((chart, i) => assertCrowdedMilestones(chart, plan, "By tag Area crowded chart " + i));

    await clickNav(browser, "Utilisation");
    await until(browser, "!!document.querySelector('.report-allocation__chart .report-chart__milestone-label')",
      "Utilisation never drew its crowded milestone labels");
    await until(browser, chartsFitted(), "the Utilisation chart never fitted its card width");
    await settle(browser);
    const allocationCharts = await measureCharts(browser);
    assert.equal(allocationCharts.length, 1);
    assert.equal(allocationCharts[0].allocation, true);
    assertCrowdedMilestones(allocationCharts[0], plan, "Utilisation crowded");
  } finally {
    await browser.kill();
  }
});
