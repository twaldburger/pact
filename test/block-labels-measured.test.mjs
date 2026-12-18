/*
 * Block title collisions measured in a browser. The complaint is visual: two
 * touching thin records of one Project each put their paper label over the
 * other, and a paper label above a block at the top of a row spills into the
 * row above and covers its block or title.
 *
 * The fixture is the screenshot's own shape plus a clean control:
 *
 *   - Ana Above has one thin 20% block at the bottom of her row.
 *   - Diego Santos has a tall Exports run (80%, inside labels), two touching
 *     thin Scoping records above it whose long name is wider than either
 *     block, two touching thin Cross records at the very top of his row (their
 *     paper labels fall in Ana's row over her block), and a thin Solo record
 *     with free room above it.
 *
 * Measured at the default Month zoom, where the Scoping paper labels collide,
 * then at Week zoom, where the blocks widen enough for the second Scoping
 * label to fit, then back to Month, where the collision hides it again.
 *
 * The browser comes from `test-support/browser.mjs`, which skips - saying which
 * piece is missing, never passing on nothing - where the machine has no Chrome
 * or Chromium, or a Node without a WebSocket client.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("block-labels-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

const SCOPING = "Scoping note \u00b7 Second epic renamed in Azure DevOps";
const CROSS = "Cross row label that spills into the row above";

function fixturePlan() {
  const plan = seedPlan();
  plan.people = [
    { id: "ana", name: "Ana Above", availability: 100, tags: [], note: "" },
    { id: "diego", name: "Diego Santos", availability: 100, tags: [], note: "" }
  ];
  plan.projects = [
    { id: "above", name: "Above", colour: 1, notes: "", tags: [] },
    { id: "exports", name: "Usage reporting and exports", colour: 2, notes: "", tags: [] },
    { id: "cross", name: CROSS, colour: 3, notes: "", tags: [] },
    { id: "scoping", name: SCOPING, colour: 4, notes: "", tags: [] },
    { id: "solo", name: "Solo", colour: 5, notes: "", tags: [] }
  ];
  const record = (id, projectId, personId, start, end, share) => ({
    id: id, projectId: projectId, personId: personId,
    start: day(start), end: day(end), share: share, tags: [], note: ""
  });
  plan.assignments = [
    // Ana's thin block at the bottom of her row: its own paper label has room.
    record("ana-thin", "above", "ana", 0, 20, 20),
    // Diego's tall Exports run, whose inside labels fit.
    record("exports-1", "exports", "diego", 0, 30, 80),
    record("exports-2", "exports", "diego", 31, 90, 80),
    // Two touching thin records at the very top of Diego's row; their paper
    // labels land in Ana's row, over Ana's thin block.
    record("cross-1", "cross", "diego", 0, 10, 20),
    record("cross-2", "cross", "diego", 11, 20, 20),
    // Two touching thin records of one Project above Exports: the screenshot's
    // Scoping pair, with a name wider than either block at Month zoom.
    record("scoping-1", "scoping", "diego", 40, 63, 20),
    record("scoping-2", "scoping", "diego", 64, 87, 20),
    // A thin record with free room for its paper label.
    record("solo-thin", "solo", "diego", 120, 150, 20)
  ];
  return plan;
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return "http://127.0.0.1:" + server.address().port;
}

// Every block box and every title the app is actually showing: a visible
// inside tag or a visible paper label with text in it, all in viewport
// coordinates so the whole grid is one space.
const MEASURE = `(function () {
  function rectOf(el) {
    var r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }
  var blocks = [].slice.call(document.querySelectorAll('.blk[data-assignment]'));
  function titleOf(block, el, kind) {
    if (!el) return null;
    if (getComputedStyle(el).visibility === 'hidden') return null;
    if (!el.textContent.trim()) return null;
    var r = rectOf(el);
    if (!(r.right - r.left > 0) || !(r.bottom - r.top > 0)) return null;
    return {
      id: block.dataset.assignment,
      kind: kind,
      text: el.textContent,
      rect: r
    };
  }
  var titles = [];
  blocks.forEach(function (block) {
    var tag = titleOf(block, block.querySelector('.blk__tag'), 'inside');
    if (tag) titles.push(tag);
    var outer = titleOf(block, block.querySelector('.blk__outer'), 'paper');
    if (outer) titles.push(outer);
  });
  return {
    blocks: blocks.map(function (block) {
      return { id: block.dataset.assignment, rect: rectOf(block), title: block.title };
    }),
    titles: titles,
    outers: blocks.reduce(function (acc, block) {
      var el = block.querySelector('.blk__outer');
      acc[block.dataset.assignment] = {
        visible: !!el && getComputedStyle(el).visibility !== 'hidden' && el.textContent.trim() !== '',
        text: el ? el.textContent : ''
      };
      return acc;
    }, {})
  };
})()`;

function overlaps(a, b) {
  return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.01 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.01;
}

function assertNoCollisions(measured, when) {
  // No two visible block titles overlap anywhere in the grid.
  for (let i = 0; i < measured.titles.length; i++) {
    for (let j = i + 1; j < measured.titles.length; j++) {
      const a = measured.titles[i];
      const b = measured.titles[j];
      assert.equal(overlaps(a.rect, b.rect), false,
        when + ": " + a.kind + " title of " + a.id + " (" + JSON.stringify(a.text) + ") overlaps " +
        b.kind + " title of " + b.id + " (" + JSON.stringify(b.text) + ")");
    }
  }
  // No visible paper label overlaps any block's box.
  measured.titles.filter((t) => t.kind === "paper").forEach((title) => {
    measured.blocks.forEach((block) => {
      assert.equal(overlaps(title.rect, block.rect), false,
        when + ": paper label of " + title.id + " overlaps the block box of " + block.id);
    });
  });
}

async function settle(browser) {
  await browser.evaluate(
    "new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { resolve(true); }); }); })"
  );
}

test("no two visible block titles overlap, and paper labels keep clear of blocks", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, base, 1280, 800, '.blk[data-assignment="scoping-2"]');
    await until(browser, "document.querySelector('.blk[data-assignment=\"scoping-1\"] .blk__outer').style.visibility !== 'hidden'",
      "the first Scoping paper label was never drawn");
    await settle(browser);

    const month = await browser.evaluate(MEASURE);
    assertNoCollisions(month, "Month zoom");

    const outer = month.outers;
    // The first Scoping record keeps its paper label; the touching second one
    // collides with it and is withheld.
    assert.equal(outer["scoping-1"].visible, true, "the first Scoping paper label should draw");
    assert.equal(outer["scoping-2"].visible, false, "the colliding Scoping paper label should be withheld");
    // Both top-of-row Cross paper labels spill into Ana's row over her block
    // and are withheld.
    assert.equal(outer["cross-1"].visible, false, "a paper label over the row above's block should be withheld");
    assert.equal(outer["cross-2"].visible, false, "the touching Cross paper label should be withheld");
    // A thin block with free room still names itself on the paper above, and
    // so does Ana's own thin block.
    assert.equal(outer["solo-thin"].visible, true, "a paper label with free room should draw");
    assert.equal(outer["ana-thin"].visible, true, "Ana's paper label should draw");
    // Tall blocks keep their inside labels and draw no paper label.
    assert.equal(outer["exports-2"].visible, false, "a tall block should keep its inside label only");

    // A hidden paper label still names its Assignment on hover.
    const byId = {};
    month.blocks.forEach((b) => { byId[b.id] = b; });
    assert.ok(byId["scoping-2"].title.includes(SCOPING) && byId["scoping-2"].title.includes("20%"),
      "the hidden Scoping label's hover should still name the assignment: " + byId["scoping-2"].title);
    assert.ok(byId["cross-1"].title.includes(CROSS) && byId["cross-1"].title.includes("20%"),
      "the hidden Cross label's hover should still name the assignment: " + byId["cross-1"].title);

    // Widen the days: the Scoping blocks grow past the width of the first
    // label, so the second one now has room and returns.
    await browser.evaluate("document.querySelector('.zoom__btn[data-zoom=\"week\"]').click()");
    await until(browser, "document.querySelector('.blk[data-assignment=\"scoping-2\"] .blk__outer').style.visibility !== 'hidden'",
      "the second Scoping paper label never came back at Week zoom");
    await settle(browser);
    const week = await browser.evaluate(MEASURE);
    assertNoCollisions(week, "Week zoom");
    assert.equal(week.outers["scoping-2"].visible, true, "room returned, so the second Scoping label should draw");
    assert.equal(week.outers["cross-1"].visible, false, "the Cross label should still be withheld in Ana's row");

    // Back to Month: the collision returns and the label is withheld again.
    await browser.evaluate("document.querySelector('.zoom__btn[data-zoom=\"month\"]').click()");
    await until(browser, "document.querySelector('.blk[data-assignment=\"scoping-2\"] .blk__outer').style.visibility === 'hidden'",
      "the second Scoping paper label was not withheld again at Month zoom");
    await settle(browser);
    const back = await browser.evaluate(MEASURE);
    assertNoCollisions(back, "Month zoom after redraw");
    assert.equal(back.outers["scoping-1"].visible, true, "the first Scoping label should stay");
    assert.equal(back.outers["scoping-2"].visible, false, "the second Scoping label should be withheld again");
  } finally {
    await browser.kill();
  }
});
