/*
 * The Tags Catalog's table, measured in a browser: four narrow columns of
 * counts, sized to what they hold rather than to the report.
 *
 * The complaint this answers is visual - four columns stretched across the
 * width of the report, the figures far from the tag they count - so the
 * assertion is geometry read back from the running app, not a rule read from
 * the stylesheet: the table is meaningfully narrower than the report's own
 * container, its three count columns are equal, no axis header is clipped, and
 * the longest tag the dummy plan holds is drawn whole. The cap is measured too:
 * a pathological tag leaves the table the same width and is cut with an
 * ellipsis instead of widening it.
 *
 * The browser comes from `test-support/browser.mjs`, which skips - saying which
 * piece is missing, never passing on nothing - where the machine has no Chrome
 * or Chromium, or a Node without a WebSocket client.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("catalog-width-browser");

const servers = [];
const browsers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));
after(() => Promise.all(browsers.map((kill) => kill())));

async function startApp() {
  const dir = tempDir();
  const store = createStore(path.join(dir, "pact.json"));
  // The report view is a view setting, so the catalogue is reached the way a
  // person reaches it and the choice is written to this run's own config.
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return "http://127.0.0.1:" + server.address().port;
}

async function api(base, method, urlPath, body) {
  const res = await fetch(base + urlPath, {
    method: method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const payload = await res.json().catch(() => null);
  assert.ok(res.status < 400, method + " " + urlPath + " answered " + res.status + ": " + JSON.stringify(payload));
  return payload;
}

// The catalogue is one press away on the report's rail, and the press is what
// the rail's own control does.
async function openCatalog(browser, base, width, height) {
  await openApp(browser, base, width, height, ".report-nav__item", "/report.html");
  await browser.evaluate(
    "[].slice.call(document.querySelectorAll('.report-nav__item'))" +
    ".filter(function (b) { return b.textContent === 'Tags Catalog'; })[0].click()"
  );
  await until(browser, "!!document.querySelector('.report-table--catalog')", "the Tags Catalog never drew");
}

const MEASURE = `(function () {
  var table = document.querySelector('.report-table--catalog');
  var wrap = table.closest('.report-tablewrap');
  if (!table) return null;
  var report = document.querySelector('.report');
  var width = function (el) { return +el.getBoundingClientRect().width.toFixed(2); };
  var padding = function (el) {
    var s = getComputedStyle(el);
    return parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
  };
  // A cell's text's own width, independent of the fixed column it is given.
  var textWidth = function (cell) {
    var range = document.createRange();
    range.selectNodeContents(cell);
    return +range.getBoundingClientRect().width.toFixed(2);
  };
  var ths = [].slice.call(table.querySelectorAll('thead th'));
  var names = [].slice.call(table.querySelectorAll('tbody td.report-table__name'));
  var counts = [].slice.call(table.querySelectorAll('thead th.report-table__num'));
  var truncated = function (cell) { return cell.scrollWidth > cell.clientWidth + 0.5; };
  var longest = null;
  names.forEach(function (cell) {
    var w = textWidth(cell);
    if (!longest || w > longest.textW) longest = { tag: cell.textContent, textW: w, cellW: width(cell), pad: padding(cell) };
  });
  return {
    reportW: width(report),
    wrapW: width(wrap),
    tableW: width(table),
    borderW: parseFloat(getComputedStyle(wrap).borderLeftWidth) + parseFloat(getComputedStyle(wrap).borderRightWidth),
    countW: counts.map(width),
    headers: ths.map(function (th) { return { text: th.textContent, clipped: truncated(th) }; }),
    tags: names.map(function (cell) { return { tag: cell.textContent, truncated: truncated(cell), overflow: getComputedStyle(cell).textOverflow }; }),
    longest: longest
  };
})()`;

function measure(browser) {
  return browser.evaluate(MEASURE);
}

test("the Tags Catalog's table is sized to its columns, not to the report", { skip: SKIP }, async (t) => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  const [width, height] = [1440, 900];
  await openCatalog(browser, base, width, height);

  const at = width + "x" + height;
  await t.test("it sits narrower than the report, and its frame hugs it", async () => {
    const seen = await measure(browser);
    assert.ok(seen, "the catalogue's table was not measured");
    assert.ok(seen.tableW > 0, "the catalogue's table has no width");
    // Meaningfully less: the table is a column of counts, not a matrix, so the
    // report's own container is far wider than what the table needs.
    assert.ok(seen.tableW <= seen.reportW * 0.5,
      at + ": the table is " + seen.tableW + "px against the report's " + seen.reportW + "px");
    // The border is drawn round the table, not round an empty band beside it:
    // the frame is the table and its own two edges and no more.
    assert.ok(Math.abs(seen.wrapW - seen.tableW - seen.borderW) <= 1,
      at + ": the frame is " + seen.wrapW + "px for a " + seen.tableW + "px table with " + seen.borderW + "px of border");
  });

  await t.test("the three count columns are equal and no header clips", async () => {
    const seen = await measure(browser);
    assert.equal(seen.countW.length, 3, "the catalogue no longer has three count columns");
    assert.ok(Math.max(...seen.countW) - Math.min(...seen.countW) <= 0.5,
      at + ": the count columns are " + seen.countW.join(", ") + "px, not equal");
    // `Assignments` is the widest of the three as an uppercase axis header, so a
    // cell that clips a header is a column the labels do not fit.
    seen.headers.forEach((head) => {
      assert.equal(head.clipped, false, at + ": the " + head.text + " header is clipped");
    });
  });

  await t.test("the longest tag the dummy plan holds is drawn whole", async () => {
    const seen = await measure(browser);
    assert.ok(seen.longest, "the catalogue drew no tag rows");
    // The column is wide enough for the tag itself plus its cell's padding: the
    // width was chosen from a measurement, so the measurement has to hold.
    assert.ok(seen.longest.cellW >= seen.longest.textW + seen.longest.pad - 0.5,
      at + ": " + seen.longest.tag + " is " + seen.longest.textW + "px of text needing " +
      (seen.longest.textW + seen.longest.pad) + "px, in a " + seen.longest.cellW + "px column");
    const row = seen.tags.find((tag) => tag.tag === seen.longest.tag);
    assert.equal(row.truncated, false, at + ": the longest tag, " + seen.longest.tag + ", is truncated");
  });

  await t.test("a pathological tag is cut with an ellipsis, not given the table a new width", async () => {
    const before = await measure(browser);
    const plan = await api(base, "GET", "/api/plan");
    const project = plan.projects[0];
    const long = "capability:this-tag-is-long-enough-to-be-cut-by-the-column-cap";
    await api(base, "PATCH", "/api/projects/" + encodeURIComponent(project.id),
      { tags: (project.tags || []).concat([long]) });
    await openCatalog(browser, base, width, height);
    await until(browser, "!!document.querySelector('.report-table--catalog')", "the catalogue never redrew");
    const after = await measure(browser);
    assert.ok(after.tags.some((tag) => tag.tag === long), "the long tag drew no row");
    // The cap is the column's width: the table is exactly as wide as before.
    assert.ok(Math.abs(after.tableW - before.tableW) <= 0.5,
      at + ": the table grew from " + before.tableW + "px to " + after.tableW + "px for one tag");
    const row = after.tags.find((tag) => tag.tag === long);
    assert.equal(row.truncated, true, at + ": the pathological tag was not cut at the cap");
    assert.equal(row.overflow, "ellipsis", at + ": the cut tag has no ellipsis to show it was cut");
    after.headers.forEach((head) => {
      assert.equal(head.clipped, false, at + ": the " + head.text + " header is clipped");
    });
  });
});
