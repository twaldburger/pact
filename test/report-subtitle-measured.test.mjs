/*
 * The report subtitle measured in a browser: every view's subtitle is one or
 * two rows at the standard report widths, every subtitle reserves the height of
 * two rows whether its text fills one or two, and switching measure or
 * Table / Area in a merged view never moves the table or chart below it.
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

const tempDir = scratch("report-subtitle-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

/*
 * The same January-February 2026 plan the By tag measured test uses: one
 * person at 100% over three projects, with api, skill and keyless tags, so
 * every report view draws its content and its subtitle.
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
    tagColours: { colours: { "api:Solar": 3 } }
  };
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: {
      reportView: "by-project",
      reportZoom: "month",
      reportProjectMode: "table",
      reportProjectMeasure: "fte",
      reportTagMode: "table",
      reportTagMeasure: "fte"
    }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port };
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
  await until(browser, `(function () {
    var current = document.querySelector('.report-nav__item[aria-current] .stack__name');
    var sub = document.querySelector('.report__sub');
    return !!current && current.textContent.trim() === ${JSON.stringify(label)} &&
      !!sub && sub.textContent.trim().length > 0;
  })()`, label + " never drew its view and subtitle");
}

async function clickControl(browser, attr, value) {
  const clicked = await browser.evaluate(`(function () {
    var el = document.querySelector('.report-mode__btn[' + ${JSON.stringify(attr)} + '="' + ${JSON.stringify(value)} + '"]');
    if (!el) return false;
    el.click();
    return true;
  })()`);
  assert.equal(clicked, true, "no report control " + attr + "=" + value);
}

async function waitCombo(browser, heading, measureName, mode, contentSelector) {
  const measureSelector = '.report-mode__btn[data-measure="' + measureName + '"]';
  const modeSelector = mode ? '.report-mode__btn[data-mode="' + mode + '"]' : null;
  await until(browser, `(function () {
    var h = document.querySelector('.report__heading');
    var sub = document.querySelector('.report__sub');
    var measure = document.querySelector(${JSON.stringify(measureSelector)});
    var modeBtn = ${modeSelector ? "document.querySelector(" + JSON.stringify(modeSelector) + ")" : "true"};
    return !!h && h.textContent.trim() === ${JSON.stringify(heading)} &&
      !!sub && sub.textContent.trim().length > 0 &&
      !!measure && measure.getAttribute('aria-pressed') === 'true' &&
      ${modeSelector ? "!!modeBtn && modeBtn.getAttribute('aria-pressed') === 'true' &&" : ""}
      !!document.querySelector(${JSON.stringify(contentSelector)});
  })()`, heading + " " + measureName + "/" + mode + " never drew");
}

// The subtitle's text rows, rendered height and first content top, plus the
// computed rules that would hide or truncate it if the text no longer fitted.
async function subtitleLayout(browser, contentSelector) {
  return browser.evaluate(`(function () {
    var sub = document.querySelector('.report__sub');
    if (!sub) return null;
    var range = document.createRange();
    range.selectNodeContents(sub);
    var tops = [];
    [].slice.call(range.getClientRects()).forEach(function (r) {
      if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) {
        tops.push(r.top);
      }
    });
    var cs = getComputedStyle(sub);
    var content = ${contentSelector ? "document.querySelector(" + JSON.stringify(contentSelector) + ")" : "null"};
    return {
      heading: document.querySelector('.report__heading').textContent.trim(),
      text: sub.textContent,
      lines: tops.length,
      height: sub.getBoundingClientRect().height,
      lineHeight: parseFloat(cs.lineHeight),
      scrollHeight: sub.scrollHeight,
      clientHeight: sub.clientHeight,
      scrollWidth: sub.scrollWidth,
      clientWidth: sub.clientWidth,
      overflowX: cs.overflowX,
      overflowY: cs.overflowY,
      whiteSpace: cs.whiteSpace,
      contentTop: content ? content.getBoundingClientRect().top : null
    };
  })()`);
}

async function noteLayout(browser) {
  return browser.evaluate(`(function () {
    var note = document.querySelector('.report__note');
    if (!note) return null;
    var cs = getComputedStyle(note);
    var range = document.createRange();
    range.selectNodeContents(note);
    var tops = [];
    [].slice.call(range.getClientRects()).forEach(function (r) {
      if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) {
        tops.push(r.top);
      }
    });
    return {
      lines: tops.length,
      height: note.getBoundingClientRect().height,
      lineHeight: parseFloat(cs.lineHeight)
    };
  })()`);
}

const SINGLE_VIEWS = [
  ["Utilisation", "Utilisation", ".report-allocation"],
  ["Tag catalog", "Tag catalog", ".report-tablewrap"],
  ["Tag matrix", "Tags by person", ".report__note"]
];

const MERGED_VIEWS = [
  { label: "By project", slug: "by project", modes: ["table", "area"],
    content: { table: ".report-projecttable", area: ".report-area" } },
  { label: "By person", slug: "by person", modes: ["table"],
    content: { table: ".report-persontable" } },
  { label: "By tag", slug: "by tag", modes: ["table", "area"],
    content: { table: ".report-tagcards", area: ".report-areagrid .report-area" } }
];

test("report subtitles reserve two rows and keep content still across toggles", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    for (const width of [1280, 1400]) {
      await openApp(browser, app.base, width, 900, ".report__sub", "/report.html");
      const measured = [];

      for (const [nav, heading, content] of SINGLE_VIEWS) {
        await clickNav(browser, nav);
        await until(browser, `(function () {
          var h = document.querySelector('.report__heading');
          return !!h && h.textContent.trim() === ${JSON.stringify(heading)} &&
            !!document.querySelector(${JSON.stringify(content)});
        })()`, nav + " never drew its content");
        measured.push(Object.assign({ view: heading, combo: "-" }, await subtitleLayout(browser, content)));
      }

      for (const view of MERGED_VIEWS) {
        await clickNav(browser, view.label);
        for (const measureName of ["fte", "allocation", "cost"]) {
          for (const mode of view.modes) {
            await clickControl(browser, "data-measure", measureName);
            if (view.modes.length > 1) await clickControl(browser, "data-mode", mode);
            const heading = (measureName === "fte" ? "FTE-days " : measureName === "allocation" ? "Allocation " : "Cost ") +
              view.slug + (measureName === "cost" ? " (USD)" : "");
            const content = view.content[mode];
            await waitCombo(browser, heading, measureName, view.modes.length > 1 ? mode : null, content);
            measured.push(Object.assign({
              view: view.label,
              combo: measureName + "/" + mode
            }, await subtitleLayout(browser, content)));
          }
        }
      }

      for (const row of measured) {
        const where = row.view + " " + row.combo + " at " + width + "px";
        assert.ok(row.lines >= 1 && row.lines <= 2,
          where + " wraps to " + row.lines + " rows: " + row.text);
        assert.notEqual(row.overflowX, "hidden", where + " hides horizontal overflow");
        assert.notEqual(row.overflowX, "clip", where + " clips horizontal overflow");
        assert.notEqual(row.overflowY, "hidden", where + " hides vertical overflow");
        assert.notEqual(row.overflowY, "clip", where + " clips vertical overflow");
        assert.notEqual(row.whiteSpace, "nowrap", where + " forbids wrapping");
        assert.ok(row.scrollWidth <= row.clientWidth + 1,
          where + " overflows horizontally: " + row.scrollWidth + " > " + row.clientWidth);
        assert.ok(row.scrollHeight <= row.clientHeight + 2,
          where + " overflows vertically: " + row.scrollHeight + " > " + row.clientHeight);
        assert.ok(Math.abs(row.height - row.lineHeight * 2) <= 0.6,
          where + " does not reserve two rows: height " + row.height + " vs two lines " + row.lineHeight * 2);
      }

      const heights = measured.map((row) => row.height);
      assert.ok(Math.max(...heights) - Math.min(...heights) <= 0.5,
        "subtitles at " + width + "px render different heights: " + heights.join(", "));
      const oneRow = measured.filter((row) => row.lines === 1);
      const twoRow = measured.filter((row) => row.lines === 2);
      assert.ok(oneRow.length > 0, "no single-row subtitle measured at " + width + "px");
      assert.ok(twoRow.length > 0, "no two-row subtitle measured at " + width + "px");
      oneRow.forEach((row) => {
        assert.ok(Math.abs(row.height - twoRow[0].height) <= 0.5,
          row.view + " " + row.combo + " at " + width + "px did not occupy the reserved two-row slot");
      });

      for (const view of MERGED_VIEWS) {
        const combos = measured.filter((row) => row.view === view.label);
        assert.equal(combos.length, 3 * view.modes.length,
          view.label + " did not measure every measure/mode toggle");
        const firstTop = combos[0].contentTop;
        assert.ok(firstTop != null, view.label + " drew no content to measure");
        combos.forEach((row) => {
          assert.ok(Math.abs(row.contentTop - firstTop) <= 0.5,
            view.label + " " + row.combo + " at " + width + "px moved the first content top from " +
            firstTop + " to " + row.contentTop);
        });
      }

      await clickNav(browser, "By tag");
      await until(browser, "!!document.querySelector('.report__note')", "the absences note never drew");
      const note = await noteLayout(browser);
      assert.ok(note, "the absences note is missing");
      assert.equal(note.lines, 1, "the absences note wrapped");
      assert.ok(Math.abs(note.height - note.lineHeight) <= 1,
        "the absences note took the subtitle's reserved two-row height: " + note.height + " vs " + note.lineHeight);
    }
  } finally {
    await browser.kill();
  }
});
