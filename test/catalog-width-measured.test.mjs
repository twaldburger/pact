/*
 * The Tag catalog's table, measured in a browser: four narrow columns of
 * counts, sized to what they hold rather than to the report, with the tag
 * column as wide as the longest tag it lists and no wider than its cap.
 *
 * The complaint these answer is visual - four columns stretched across the
 * width of the report, the figures far from the tag they count, and a tag
 * longer than the column cut with nothing to reveal the rest - so the assertion
 * is geometry read back from the running app, not a rule read from the
 * stylesheet: the table is meaningfully narrower than the report's own
 * container, its three count columns are equal and unmoved by any tag, no axis
 * header is clipped, and a tag widens the column only as far as it needs, up to
 * the cap. The owner's own `function:Business Analyst` is the tag measured for
 * that growth - a realistic name carrying a space, which must be drawn whole on
 * one line - and the tags past it are what show the cap engaging: the cut, the
 * ellipsis and the title holding the whole string. It is measured at both
 * 1440x900 and 600x800, where the viewport is narrower than the table's own
 * columns.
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
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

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
    ".filter(function (b) { return b.textContent === 'Tag catalog'; })[0].click()"
  );
  await until(browser, "!!document.querySelector('.report-table--catalog')", "the Tag catalog never drew");
}

const MEASURE = `(function () {
  var table = document.querySelector('.report-table--catalog');
  if (!table) return null;
  var wrap = table.closest('.report-tablewrap');
  var report = document.querySelector('.report');
  var width = function (el) { return +el.getBoundingClientRect().width.toFixed(2); };
  var padding = function (el) {
    var s = getComputedStyle(el);
    return parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
  };
  var ths = [].slice.call(table.querySelectorAll('thead th'));
  var counts = [].slice.call(table.querySelectorAll('thead th.report-table__num'));
  var truncated = function (el) { return el.scrollWidth > el.clientWidth + 0.5; };
  var rows = [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
    var cell = tr.querySelector('td.report-table__name');
    // The box the tag sits in is what is cut; the cell is the column.
    var box = cell.querySelector('.report-table__tag') || cell;
    // One rect per line box the text was laid out in - and two for a line that
    // is cut, the whole of it and the part that shows - so the lines are told
    // apart by where they sit, and a tag wrapped onto a second line is caught
    // while a tag cut on one is not.
    var range = document.createRange();
    range.selectNodeContents(box);
    var tops = {};
    [].slice.call(range.getClientRects()).forEach(function (rect) { tops[rect.top] = 1; });
    var lines = Object.keys(tops).length;
    return {
      tag: box.textContent,
      total: tr.classList.contains('report-row--total'),
      title: cell.getAttribute('title'),
      cellW: width(cell),
      textW: +range.getBoundingClientRect().width.toFixed(2),
      lines: lines,
      pad: padding(cell),
      truncated: truncated(box),
      overflow: getComputedStyle(box).textOverflow
    };
  });
  var longest = null;
  rows.forEach(function (row) {
    if (row.total) return;
    if (!longest || row.textW > longest.textW) longest = row;
  });
  return {
    reportW: width(report),
    wrapW: width(wrap),
    tableW: width(table),
    borderW: parseFloat(getComputedStyle(wrap).borderLeftWidth) + parseFloat(getComputedStyle(wrap).borderRightWidth),
    scrolls: ['auto', 'scroll'].indexOf(getComputedStyle(wrap).overflowX) !== -1,
    tagColW: width(ths[0]),
    countW: counts.map(width),
    headers: ths.map(function (th) { return { text: th.textContent, clipped: truncated(th) }; }),
    rows: rows,
    longest: longest
  };
})()`;

function measure(browser) {
  return browser.evaluate(MEASURE);
}

// The table the catalogue would draw with the plan as it stands, after a
// reload: the width is the layout's own reading, so it is taken again rather
// than predicted.
async function measureAgain(browser, base, width, height) {
  await openCatalog(browser, base, width, height);
  await until(browser, "!!document.querySelector('.report-table--catalog')", "the catalogue never redrew");
  return measure(browser);
}

// The owner's own scheme's long tag, and the one the growth is measured on: a
// realistic name carrying a space, at 25 characters.
const OWNER = "function:Business Analyst";
// Tags long enough to reach and pass the cap. At the view's 13px type the cap's
// 240px of text holds about 44 characters of this shape - `assignments:Business
// Analyst Discovery Phase` (44) measures 238.6px and fits, 45 characters
// measure 243.6px and are cut - so the first tag here is 48 characters of a
// realistic name rather than a 40-character one that would not reach the cap.
const CAPPED = "assignments:Business Analyst Discovery Phase Two";
const LONGER = "assignments:Business Analyst Discovery Phase Two - Follow Up";

const CAP = 256;   // 16rem: the widest the tag column may be, padding included
const FLOOR = 120; // 7.5rem: the narrowest it may be, and what short tags get

function equalCounts(seen) {
  return Math.max(...seen.countW) - Math.min(...seen.countW) <= 0.5;
}

function tagRow(seen, tag) {
  return seen.rows.find((row) => row.tag === tag);
}

// A frame that hugs a table it can hold whole, and one that stays inside the
// report and scrolls a table it cannot, rather than clipping either.
function assertFrame(seen, at) {
  if (seen.tableW + seen.borderW <= seen.reportW) {
    assert.ok(Math.abs(seen.wrapW - seen.tableW - seen.borderW) <= 1,
      at + ": the frame is " + seen.wrapW + "px for a " + seen.tableW + "px table with " + seen.borderW + "px of border");
    return;
  }
  assert.ok(seen.wrapW <= seen.reportW + 0.5,
    at + ": the frame is " + seen.wrapW + "px inside a " + seen.reportW + "px report");
  assert.ok(seen.tableW > seen.wrapW + 0.5,
    at + ": the table is " + seen.tableW + "px in a " + seen.wrapW + "px frame, and was not clipped");
  assert.equal(seen.scrolls, true, at + ": a table wider than its frame has nothing to scroll it with");
}

for (const [width, height] of [[1440, 900], [600, 800]]) {
  const at = width + "x" + height;

  test("the Tag catalog's table is sized to its columns at " + at, { skip: SKIP }, async () => {
    const base = await startApp();
    const browser = await launch(path.join(tempDir(), "profile"));
    try {
      await openCatalog(browser, base, width, height);

      const short = await measure(browser);
      assert.ok(short, at + ": the catalogue's table was not measured");
      assert.ok(short.tableW > 0, at + ": the catalogue's table has no width");

      // The three count columns are equal, hold their width through every plan
      // below, and clip no axis header. `Assignments` is the widest as an
      // uppercase axis header, so a clipped one is a column the labels do not fit.
      assert.equal(short.countW.length, 3, at + ": the catalogue no longer has three count columns");
      assert.ok(equalCounts(short), at + ": the count columns are " + short.countW.join(", ") + "px, not equal");
      short.headers.forEach((head) => {
        assert.equal(head.clipped, false, at + ": the " + head.text + " header is clipped");
      });

      // A table of short tags is the compact one it has always been: three 5.5rem
      // counts beside a 7.5rem tag column, 24rem in all.
      assert.ok(Math.abs(short.tableW - 384) <= 0.5, at + ": a table of short tags is " + short.tableW + "px, not 384px");
      assert.ok(Math.abs(short.tagColW - FLOOR) <= 0.5, at + ": the tag column is " + short.tagColW + "px, not " + FLOOR + "px");
      // The table is a column of counts, not a matrix: the report's own container
      // is far wider than what the table needs.
      if (width === 1440) {
        assert.ok(short.tableW <= short.reportW * 0.5,
          at + ": the table is " + short.tableW + "px against the report's " + short.reportW + "px");
      }
      assertFrame(short, at);

      // The longest tag the dummy plan holds is drawn whole inside that floor.
      assert.ok(short.longest, at + ": the catalogue drew no tag rows");
      assert.ok(short.longest.cellW >= short.longest.textW + short.longest.pad - 0.5,
        at + ": " + short.longest.tag + " is " + short.longest.textW + "px of text needing " +
        (short.longest.textW + short.longest.pad) + "px, in a " + short.longest.cellW + "px column");
      assert.equal(short.longest.truncated, false, at + ": the longest tag, " + short.longest.tag + ", is truncated");
      // Every tag cell states its whole tag to hover, drawn whole or not; the
      // foot states its own thing and so carries none.
      assert.equal(short.rows.filter((row) => !row.total).length, short.rows.length - 1,
        at + ": the foot is the only total row");
      short.rows.forEach((row) => {
        if (row.total) assert.equal(row.title, null, at + ": the Total cell carries a title");
        else assert.equal(row.title, row.tag, at + ": the cell for " + row.tag + " titles " + JSON.stringify(row.title));
      });

      // The owner's tag, 25 characters with a space in it: the column takes the
      // width that tag needs, the space does not wrap the cell, and the counts
      // beside it do not move.
      const plan = await api(base, "GET", "/api/plan");
      const project = plan.projects[0];
      let tags = (project.tags || []).concat([OWNER]);
      await api(base, "PATCH", "/api/projects/" + encodeURIComponent(project.id), { tags: tags });
      const grown = await measureAgain(browser, base, width, height);
      const ownerRow = tagRow(grown, OWNER);
      assert.ok(ownerRow, at + ": " + OWNER + " drew no row");
      assert.ok(grown.tagColW > short.tagColW + 0.5,
        at + ": the tag column stayed " + grown.tagColW + "px for " + OWNER);
      assert.ok(ownerRow.cellW >= ownerRow.textW + ownerRow.pad - 0.5,
        at + ": " + OWNER + " is " + ownerRow.textW + "px of text needing " +
        (ownerRow.textW + ownerRow.pad) + "px, in a " + ownerRow.cellW + "px column");
      assert.equal(ownerRow.truncated, false, at + ": " + OWNER + " was cut before the cap");
      assert.equal(ownerRow.lines, 1, at + ": " + OWNER + " was wrapped onto " + ownerRow.lines + " lines");
      assert.equal(ownerRow.title, OWNER, at + ": " + OWNER + "'s cell does not title the whole tag");
      // And it leaves headroom: the column is still short of the cap, by the
      // width of another realistic tag.
      assert.ok(grown.tagColW < CAP - 0.5,
        at + ": " + OWNER + " took the tag column to " + grown.tagColW + "px, at or over the " + CAP + "px cap");
      assert.ok(equalCounts(grown), at + ": the count columns are " + grown.countW.join(", ") + "px, not equal");
      assert.deepEqual(grown.countW, short.countW, at + ": a longer tag moved the count columns");
      assertFrame(grown, at);

      // A tag past the cap: the column stops at 16rem and the tag is cut with an
      // ellipsis, so the whole of it has to be somewhere - on the cell's title.
      tags = tags.concat([CAPPED]);
      await api(base, "PATCH", "/api/projects/" + encodeURIComponent(project.id), { tags: tags });
      const capped = await measureAgain(browser, base, width, height);
      const cappedRow = tagRow(capped, CAPPED);
      assert.ok(cappedRow, at + ": the capped tag drew no row");
      assert.ok(Math.abs(capped.tagColW - CAP) <= 0.5,
        at + ": a tag past the cap left the tag column at " + capped.tagColW + "px, not " + CAP + "px");
      assert.ok(Math.abs(capped.tableW - (short.tableW - FLOOR + CAP)) <= 0.5,
        at + ": the capped table is " + capped.tableW + "px, not the counts plus " + CAP + "px");
      assert.equal(cappedRow.truncated, true, at + ": the capped tag was not cut at the cap");
      assert.equal(cappedRow.overflow, "ellipsis", at + ": the cut tag has no ellipsis to show it was cut");
      assert.equal(cappedRow.lines, 1, at + ": the cut tag was wrapped onto " + cappedRow.lines + " lines");
      assert.equal(cappedRow.title, CAPPED, at + ": the cut tag's cell does not title the whole tag");
      assert.deepEqual(capped.countW, short.countW, at + ": a cut tag moved the count columns");
      assertFrame(capped, at);

      // And a longer tag still: the table does not grow again, and the title is
      // the whole of the longer name rather than the part the cap can hold.
      tags = tags.concat([LONGER]);
      await api(base, "PATCH", "/api/projects/" + encodeURIComponent(project.id), { tags: tags });
      const past = await measureAgain(browser, base, width, height);
      const pastRow = tagRow(past, LONGER);
      assert.ok(pastRow, at + ": the longer tag drew no row");
      assert.ok(Math.abs(past.tableW - capped.tableW) <= 0.5,
        at + ": the table grew from " + capped.tableW + "px to " + past.tableW + "px past the cap");
      assert.equal(pastRow.truncated, true, at + ": the longer tag was not cut at the cap");
      assert.equal(pastRow.title, LONGER, at + ": the longer tag's cell does not title the whole tag");
      assert.deepEqual(past.countW, short.countW, at + ": a longer tag moved the count columns");
      assertFrame(past, at);
    } finally {
      await browser.kill();
    }
  });
}
