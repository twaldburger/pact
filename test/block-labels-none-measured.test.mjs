/*
 * No labels, measured in a browser: a fresh session opens on the default
 * Block label `Both`, and choosing `No labels` through the Options menu must
 * leave every Assignment block without a visible label - no inside text and no
 * paper label above it, for tall, short, absence, archived, linked and
 * unmarked blocks alike - while the blocks themselves, their fills,
 * over-allocation and absence hatching, the archived badge and the native
 * hover title all stay. Switching to `Project name` brings Project-only labels
 * back.
 *
 * The browser comes from `test-support/browser.mjs`, which skips - saying
 * which piece is missing, never passing on nothing - where the machine has no
 * Chrome or Chromium, or a Node without a WebSocket client.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("block-labels-none-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

function nonePlan() {
  const plan = seedPlan();
  plan.people = [
    { id: "ana", name: "Ana Meier", availability: 100, tags: [], note: "" },
    { id: "ben", name: "Ben Falk", availability: 100, tags: [], note: "" }
  ];
  plan.projects = [
    { id: "atlas", name: "Atlas", colour: 1, notes: "", tags: [] },
    { id: "leave", name: "Annual Leave", colour: 2, absence: true, notes: "", tags: [] },
    { id: "other", name: "Other Work", colour: 3, notes: "", tags: [] }
  ];
  plan.assignments = [
    // Tall enough for an inside label and wide enough for the Project name.
    { id: "tall-inside", projectId: "atlas", personId: "ana", start: day(0), end: day(30),
      share: 60, name: "PDF export", tags: [], note: "Ships with Lumen" },
    // Short and narrow: names itself on the paper above when labels are on.
    { id: "thin-paper", projectId: "other", personId: "ana", start: day(40), end: day(42),
      share: 20, name: "Thin paper", tags: [], note: "" },
    // Two 60% blocks on one day over-allocate at 120%, drawing hatch spans.
    { id: "over-one", projectId: "atlas", personId: "ben", start: day(0), end: day(10),
      share: 60, name: "Over one", tags: [], note: "" },
    { id: "over-two", projectId: "other", personId: "ben", start: day(0), end: day(10),
      share: 60, name: "Over two", tags: [], note: "" },
    // An absence, an archived block and a linked block alongside unmarked ones.
    { id: "absence-one", projectId: "leave", personId: "ben", start: day(15), end: day(17),
      share: 100, name: "", tags: [], note: "" },
    { id: "archived-one", projectId: "atlas", personId: "ben", start: day(21), end: day(23),
      share: 20, name: "Archived work", archived: true, tags: [], note: "" },
    { id: "linked-one", projectId: "atlas", personId: "ben", start: day(25), end: day(35),
      share: 20, name: "Linked work", tags: [], note: "",
      link: { workItemId: 1234, workItemType: "User Story", datesAssumed: false } }
  ];
  plan.adoBaselines = {
    "1234": { rev: 1, workItemType: "User Story", values: { title: "Linked work" } }
  };
  return plan;
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(nonePlan(), null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return "http://127.0.0.1:" + server.address().port;
}

const MEASURE = `(function () {
  function labelState(el) {
    if (!el) return { exists: false, visible: false, text: null, glyph: false, visibility: "" };
    return {
      exists: true,
      visible: getComputedStyle(el).visibility !== 'hidden' && el.textContent.trim() !== '',
      text: el.textContent,
      glyph: !!el.querySelector('.ado-mark'),
      visibility: getComputedStyle(el).visibility
    };
  }
  return [].slice.call(document.querySelectorAll('.blk[data-assignment]')).map(function (block) {
    var r = block.getBoundingClientRect();
    return {
      id: block.dataset.assignment,
      rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
      fill: getComputedStyle(block).backgroundColor,
      tag: labelState(block.querySelector('.blk__tag')),
      outer: labelState(block.querySelector('.blk__outer')),
      hatchSpans: block.querySelectorAll('.blk__hatch').length,
      absence: block.classList.contains('is-absence'),
      absenceHatch: block.classList.contains('is-absence')
        ? getComputedStyle(block, '::before').backgroundImage
        : '',
      archived: block.classList.contains('is-archived'),
      badge: (block.querySelector('.blk__archived') || {}).textContent || '',
      title: block.title
    };
  });
})()`;

async function settle(browser) {
  await browser.evaluate(
    "new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { resolve(true); }); }); })"
  );
}

async function openOptions(browser) {
  await browser.evaluate(`(function () {
    var menu = document.getElementById('options-menu');
    if (menu.hidden) document.getElementById('options-btn').click();
    return true;
  })()`);
  await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu never opened");
}

async function chooseBlockLabel(browser, key) {
  await openOptions(browser);
  await browser.evaluate(`(function () {
    var row = document.getElementById('option-blockLabel');
    if (row.getAttribute('aria-expanded') !== 'true') row.click();
    document.getElementById('block-label-${key}').click();
    return true;
  })()`);
  await settle(browser);
}

function byId(blocks) {
  const out = {};
  blocks.forEach((block) => { out[block.id] = block; });
  return out;
}

test("No labels draws no block labels and keeps blocks, hatching and hover", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, base, 1280, 800, '.blk[data-assignment="tall-inside"]');
    // Show archived so the archived block is on the grid too.
    await openOptions(browser);
    await browser.evaluate("document.getElementById('option-archived').click()");
    await until(browser, "!!document.querySelector('.blk.is-archived[data-assignment=\"archived-one\"]')",
      "the archived block was never drawn");
    await settle(browser);

    const labelled = await browser.evaluate(MEASURE);
    const before = byId(labelled);
    assert.equal(labelled.length, 7, "one block per Assignment should draw");
    assert.equal(before["tall-inside"].tag.visible, true,
      "the tall block should draw its inside Both label by default");
    assert.ok(before["tall-inside"].tag.text.includes("PDF export") &&
      before["tall-inside"].tag.text.includes("Atlas"),
      "the tall block's inside label should name its Assignment and Project");
    assert.equal(before["thin-paper"].outer.visible, true, "the thin block should draw its paper label");
    assert.ok(before["thin-paper"].outer.text.includes("Thin paper") &&
      before["thin-paper"].outer.text.includes("Other Work"),
      "the thin block's paper label should name its Assignment and Project");
    assert.equal(before["tall-inside"].title, "PDF export \u00b7 Atlas \u00b7 60%\nShips with Lumen",
      "the default Both hover should name Assignment and Project");
    assert.ok(before["tall-inside"].tag.text.startsWith("PDF export \u00b7 Atlas"),
      "the tall block's inside label should lead with the Assignment and then its Project");

    // Switch to No labels through the Options menu.
    await chooseBlockLabel(browser, "none");
    await until(browser, "document.querySelector('#option-blockLabel .options__item-detail').textContent === 'No labels'",
      "the Block label row never read No labels");
    await settle(browser);

    const unlabelled = await browser.evaluate(MEASURE);
    const after = byId(unlabelled);
    assert.equal(unlabelled.length, labelled.length, "every block should still draw under No labels");
    unlabelled.forEach((block) => {
      assert.equal(block.tag.visible, false, block.id + " still showed an inside label");
      assert.equal(block.outer.visible, false, block.id + " still showed a paper label");
      assert.equal(block.tag.text, "", block.id + " left text in its .blk__tag: " + JSON.stringify(block.tag.text));
      assert.equal(block.outer.text, "", block.id + " left text in its .blk__outer: " + JSON.stringify(block.outer.text));
      assert.equal(block.tag.glyph, false, block.id + " left a glyph in its .blk__tag");
      assert.equal(block.outer.glyph, false, block.id + " left a glyph in its .blk__outer");
      assert.equal(block.tag.visibility, "hidden", block.id + " did not hide its .blk__tag");
      assert.equal(block.outer.visibility, "hidden", block.id + " did not hide its .blk__outer");
    });

    // Blocks, their fills, geometry, hatching and archived badge are unchanged.
    let hatchTotal = 0;
    labelled.forEach((oldBlock) => {
      const now = after[oldBlock.id];
      ["left", "top", "right", "bottom", "width", "height"].forEach((side) => {
        assert.ok(Math.abs(now.rect[side] - oldBlock.rect[side]) <= 0.01,
          oldBlock.id + " moved its " + side + " from " + oldBlock.rect[side] + " to " + now.rect[side]);
      });
      assert.equal(now.fill, oldBlock.fill, oldBlock.id + " changed fill");
      assert.equal(now.hatchSpans, oldBlock.hatchSpans, oldBlock.id + " changed its over-allocation hatch spans");
      assert.equal(now.absence, oldBlock.absence, oldBlock.id + " changed its absence class");
      assert.equal(now.absenceHatch, oldBlock.absenceHatch, oldBlock.id + " changed its absence hatch");
      assert.equal(now.archived, oldBlock.archived, oldBlock.id + " changed its archived state");
      assert.equal(now.badge, oldBlock.badge, oldBlock.id + " changed its archived badge");
      hatchTotal += now.hatchSpans;
    });
    assert.ok(hatchTotal > 0, "the over-allocation hatch spans should still draw");
    assert.match(after["absence-one"].absenceHatch, /repeating-linear-gradient/,
      "the absence hatch should still draw");
    assert.equal(after["archived-one"].archived, true, "the archived block should still draw");
    assert.equal(after["archived-one"].badge, "Archived", "the archived badge should still read Archived");

    // The hover tooltip still names the work in the full Both form, plus work
    // item and note, with no leading separator.
    assert.equal(after["tall-inside"].title, "PDF export \u00b7 Atlas \u00b7 60%\nShips with Lumen",
      "No labels hover should name Assignment and Project in full");
    assert.equal(after["linked-one"].title, "Linked work \u00b7 Atlas \u00b7 20%\nUser Story 1234",
      "No labels hover should keep the work item line");
    assert.ok(!after["tall-inside"].title.startsWith("\u00b7"),
      "the hover title should not start with a separator");
    assert.ok(after["tall-inside"].title.includes("60%"), "the hover title should keep the share");

    // Switching to Project name restores the Project-only labels.
    await chooseBlockLabel(browser, "project");
    await until(browser, "document.querySelector('#option-blockLabel .options__item-detail').textContent === 'Project name'",
      "the Block label row never changed to Project name");
    await settle(browser);

    const restored = byId(await browser.evaluate(MEASURE));
    assert.equal(restored["tall-inside"].tag.visible, true,
      "Project name should draw the tall block's inside label");
    assert.ok(restored["tall-inside"].tag.text.includes("Atlas"),
      "the restored inside label should name Atlas");
    assert.equal(restored["thin-paper"].outer.visible, true,
      "Project name should restore the thin block's paper label");
    assert.ok(restored["thin-paper"].outer.text.includes("Other Work"),
      "the restored paper label should name Other Work");
    assert.equal(restored["tall-inside"].title, "Atlas \u00b7 60%\nShips with Lumen",
      "Project name hover should return to its own form");
  } finally {
    await browser.kill();
  }
});
