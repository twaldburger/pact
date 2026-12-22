/*
 * Crowded Milestone axis labels measured in a browser. The complaint is
 * visual: at Month zoom a label with no room before the next Milestone date
 * used to be withdrawn whole, leaving a bare tick and no name to read.
 *
 * The fixture is a 2027 period with close Milestones: Launch a week before a
 * shared Cutover date, a Production close with room to the end of its slot,
 * and a Final audit one day before the period ends, where even the minimum cut
 * cannot fit and the slot keeps its bare tick. Measured at the default Month
 * zoom, the crowded labels must be cut with an ellipsis, stay clear of the
 * next date, and keep the full label in the title attribute; the bare tick
 * must keep its title too. The report chart's Milestone rules are checked on
 * the same plan and must still carry the full label, unchanged.
 *
 * The browser comes from `test-support/browser.mjs`, which skips - saying which
 * piece is missing, never passing on nothing - where the machine has no Chrome
 * or Chromium, or a Node without a WebSocket client.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { LABEL_SEPARATOR } from "../public/lib/label.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("milestone-labels-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

const FULL = [
  "Launch" + LABEL_SEPARATOR + "14 Jan",
  "Cutover window" + LABEL_SEPARATOR + "21 Jan +1",
  "Production close" + LABEL_SEPARATOR + "4 Feb",
  "Final audit" + LABEL_SEPARATOR + "30 Mar"
];

function fixturePlan() {
  return {
    range: { start: "2027-01-01", end: "2027-03-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: ["team:Core"], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 1, tags: [], notes: "" }
    ],
    assignments: [],
    holidays: [],
    milestones: [
      { id: "launch", name: "Launch", date: "2027-01-14", colour: 1, tags: [], notes: "", projectIds: [] },
      { id: "cutover", name: "Cutover window", date: "2027-01-21", colour: 2, tags: [], notes: "", projectIds: [] },
      { id: "cutover-again", name: "Second cutover", date: "2027-01-21", colour: 3, tags: [], notes: "", projectIds: [] },
      { id: "close", name: "Production close", date: "2027-02-04", colour: 4, tags: [], notes: "", projectIds: [] },
      { id: "audit", name: "Final audit", date: "2027-03-30", colour: 5, tags: [], notes: "", projectIds: [] }
    ]
  };
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: {
      zoom: "month",
      reportZoom: "month",
      reportView: "allocation",
      milestones: true,
      gridSpacing: { day: 44, week: 16, sprint: 8, month: 5 }
    }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return "http://127.0.0.1:" + server.address().port;
}

const MEASURE = `(function () {
  function rectOf(el) {
    var r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }
  var band = document.querySelector('.axis__milestones');
  var cells = [].slice.call(document.querySelectorAll('.ax-milestone'));
  return {
    band: band ? rectOf(band) : null,
    cells: cells.map(function (cell) {
      var label = cell.querySelector('.ax-milestone__label');
      return {
        title: cell.getAttribute('title'),
        text: label ? label.textContent : '',
        display: label ? getComputedStyle(label).display : null,
        ticked: cell.classList.contains('is-tick'),
        rect: rectOf(cell),
        labelRect: label ? rectOf(label) : null,
        overflow: cell.scrollWidth > cell.clientWidth + 0.5
      };
    })
  };
})()`;

async function settle(browser) {
  await browser.evaluate(
    "new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { resolve(true); }); }); })"
  );
}

test("crowded 2027 milestone labels cut with an ellipsis, never overlap, and keep the full tooltip", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, base, 1400, 900, ".ax-milestone");
    await until(browser,
      "document.querySelectorAll('.ax-milestone').length === 4 && " +
      "document.querySelectorAll('.ax-milestone')[3].classList.contains('is-tick')",
      "the milestone band never fitted its labels");
    await settle(browser);
    const measured = await browser.evaluate(MEASURE);

    assert.equal(measured.cells.length, 4, "one slot per visible milestone date expected");
    assert.deepEqual(measured.cells.map((c) => c.title), FULL,
      "every slot must carry the full untruncated label as its native tooltip");

    // The two crowded labels keep text and show the ellipsis cut.
    [0, 1].forEach((i) => {
      const cell = measured.cells[i];
      assert.notEqual(cell.display, "none", "crowded slot " + i + " hid its label");
      assert.ok(cell.text.length > 0, "crowded slot " + i + " drew no text");
      assert.ok(cell.text.includes("\u2026"),
        "crowded slot " + i + " should be cut with an ellipsis, got " + JSON.stringify(cell.text));
      assert.equal(cell.text.endsWith("\u2026") || cell.text.includes("\u2026" + LABEL_SEPARATOR), true,
        "crowded slot " + i + " cut no part of the name: " + JSON.stringify(cell.text));
    });

    // The roomy label is whole, and the last one has only its bare tick.
    assert.equal(measured.cells[2].text, FULL[2]);
    assert.equal(measured.cells[2].title, FULL[2]);
    assert.equal(measured.cells[3].text, "", "the one-day slot cannot fit even the minimum cut");
    assert.equal(measured.cells[3].ticked, true);
    assert.equal(measured.cells[3].display, "none");
    assert.equal(measured.cells[3].title, FULL[3],
      "the bare tick still reveals the full milestone label on hover");

    // No visible label overlaps its next date's slot or is clipped.
    measured.cells.forEach((cell, i) => {
      if (!cell.text) return;
      assert.notEqual(cell.display, "none", "visible text was hidden in slot " + i);
      assert.equal(cell.overflow, false, "the label in slot " + i + " was clipped");
      const next = measured.cells[i + 1];
      const edge = next ? next.rect.left : measured.band.right;
      assert.ok(cell.labelRect.right <= edge + 0.01,
        "the label in slot " + i + " (" + JSON.stringify(cell.text) + ") overlaps the next milestone");
    });

    // The report chart's Milestone rules are unchanged: one rule per date,
    // with the full label in its title.
    await openApp(browser, base, 1400, 900, ".report-chart__milestone", "/report.html");
    await settle(browser);
    const chart = await browser.evaluate(`(function () {
      return [].slice.call(document.querySelectorAll('.report-chart__milestone')).map(function (line) {
        var title = line.querySelector('title');
        return {
          tag: line.tagName.toLowerCase(),
          cls: line.getAttribute('class'),
          title: title ? title.textContent : null
        };
      });
    })()`);
    assert.equal(chart.length, 4, "the chart should draw one rule per milestone date");
    assert.deepEqual(chart.map((line) => line.title), FULL,
      "the chart rules must keep the full label unchanged");
    chart.forEach((line) => {
      assert.equal(line.tag, "line");
      assert.match(line.cls, /report-chart__milestone/);
    });
  } finally {
    await browser.kill();
  }
});
