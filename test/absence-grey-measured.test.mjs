/*
 * An absence draws the calendar grey, measured in a browser.
 *
 * Two visual rules are answered here, in the running app rather than in the
 * stylesheet: an absence's block draws the same --off grey as the weekend band
 * and a full-day holiday fill, with the deep ink on it and never hollow,
 * whatever its Project's colour and the chosen colour keys say, and its chip
 * in the Projects stack draws that grey too while a Project that is not an
 * absence keeps its palette slot; and the Project
 * dialog disables and greys the colour picker while Absence is ticked, shows
 * the grey in place of a pressed slot, and gives the stored slot back when the
 * box is unticked - saving with Absence ticked leaves that slot stored.
 *
 * The launch, the page and the waiting live in `test-support/browser.mjs`, so a
 * machine with no Chrome or Chromium skips, saying which piece is missing.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";
import { DEEP_INK } from "../public/lib/palette.mjs";

const tempDir = scratch("absence-grey-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

async function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const payload = await res.json().catch(() => null);
  assert.ok(res.status < 400, method + " " + urlPath + " answered " + res.status + ": " + JSON.stringify(payload));
  return payload;
}

function rgb(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(", ");
}

// One absence Project in the plan's first Person's row, tagged so a chosen
// colour key would paint it two different palette slots if the absence flag
// did not win, with the assignment and the key mapping written through the API.
async function startApp() {
  const store = createStore(path.join(tempDir(), "pact.json"));
  const server = createServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const base = "http://127.0.0.1:" + server.address().port;

  const plan = await api(base, "GET", "/api/plan");
  const person = plan.people[0];
  const project = await api(base, "POST", "/api/projects", {
    name: "Annual Leave",
    colour: 5,
    absence: true,
    tags: ["leave:Annual"],
    notes: ""
  });
  const assignment = await api(base, "POST", "/api/assignments", {
    projectId: project.id,
    personId: person.id,
    start: plan.range.start,
    end: plan.range.start,
    share: 100,
    tags: ["work:Leave"]
  });
  await api(base, "PATCH", "/api/plan", {
    tagColours: {
      keys: { projects: "leave", assignments: "work" },
      colours: { "leave:Annual": 7, "work:Leave": 2 }
    }
  });
  const plain = plan.projects.find((p) => p.absence !== true);
  return {
    base: base,
    projectId: project.id,
    assignmentId: assignment.id,
    plainId: plain.id,
    plainColour: plain.colour
  };
}

function measureBlock(assignmentId) {
  return `(function () {
    var root = getComputedStyle(document.documentElement);
    var blk = document.querySelector('.blk[data-assignment="${assignmentId}"]');
    if (!blk) return null;
    return {
      off: root.getPropertyValue('--off').trim(),
      bg: getComputedStyle(blk).backgroundColor,
      fill: blk.style.getPropertyValue('--block-ink'),
      label: blk.style.getPropertyValue('--block-label'),
      hollow: blk.classList.contains('is-hollow'),
      hatch: getComputedStyle(blk, '::before').backgroundImage,
      tagInk: getComputedStyle(blk.querySelector('.blk__tag')).color
    };
  })()`;
}

// The Projects stack rail's chips: the fill each one draws and the --chip it
// sets, for the absence Project and for a Project that is not one.
function measureRailChips(app) {
  return `(function () {
    var root = getComputedStyle(document.documentElement);
    function chip(id) {
      var el = document.querySelector('.stack__item[data-project="' + id + '"] .stack__chip');
      if (!el) return null;
      return {
        inline: el.style.getPropertyValue('--chip'),
        bg: getComputedStyle(el).backgroundColor
      };
    }
    return {
      off: root.getPropertyValue('--off').trim(),
      plainFill: root.getPropertyValue('--proj-${app.plainColour}').trim(),
      absence: chip('${app.projectId}'),
      plain: chip('${app.plainId}')
    };
  })()`;
}

// The Project dialog's colour row: the ten palette buttons and the grey chip,
// read by what the browser actually offers and draws.
function measurePicker() {
  return `(function () {
    var swatches = [].slice.call(document.querySelectorAll('.panel .swatches button.swatch'));
    var grey = document.querySelector('.panel .swatch--absence');
    var box = document.querySelector('.panel input[type=checkbox]');
    if (!swatches.length || !grey || !box) return null;
    return {
      absent: box.checked,
      total: swatches.length,
      disabled: swatches.filter(function (b) { return b.disabled; }).length,
      pressed: swatches.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; })
        .map(function (b) { return b.dataset.slot; }),
      greyHidden: grey.hidden,
      greyTag: grey.tagName,
      greyBg: getComputedStyle(grey).backgroundColor,
      wrapClass: grey.parentNode.className
    };
  })()`;
}

test("an absence block draws the calendar grey and the dialog disables the picker", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");

    // Rule 1: the grey fill, the deep ink, the hatch, and never hollow - even
    // with colour keys chosen that map this assignment's tags to two slots.
    const block = await browser.evaluate(measureBlock(app.assignmentId));
    assert.ok(block, "the absence block was never drawn");
    assert.equal(block.bg, "rgb(" + rgb(block.off) + ")",
      "the absence block's fill is " + block.bg + ", not the calendar grey " + block.off);
    assert.equal(block.fill, "var(--off)", "the absence block's --block-ink is not the calendar grey");
    assert.equal(block.label, DEEP_INK, "the absence block's label ink is not the deep ink");
    assert.equal(block.tagInk, "rgb(" + rgb(DEEP_INK) + ")", "the absence's label does not draw the deep ink");
    assert.equal(block.hollow, false, "an absence block drew hollow");
    assert.match(block.hatch, /repeating-linear-gradient/, "the absence block lost its hatch");

    // Rule 1b: the Projects stack rail draws the same grey for the absence
    // Project's chip, while a Project that is not an absence keeps its slot.
    const chips = await browser.evaluate(measureRailChips(app));
    assert.ok(chips.absence, "the absence Project drew no rail chip");
    assert.equal(chips.absence.inline, "var(--off)",
      "the absence Project's rail chip --chip is " + chips.absence.inline);
    assert.equal(chips.absence.bg, "rgb(" + rgb(chips.off) + ")",
      "the absence Project's rail chip draws " + chips.absence.bg + ", not the calendar grey " + chips.off);
    assert.ok(chips.plain, "the non-absence Project drew no rail chip");
    assert.equal(chips.plain.inline, "var(--proj-" + app.plainColour + ")",
      "the non-absence Project's rail chip --chip is " + chips.plain.inline);
    assert.equal(chips.plain.bg, "rgb(" + rgb(chips.plainFill) + ")",
      "the non-absence Project's rail chip draws " + chips.plain.bg + ", not its palette slot " + chips.plainFill);

    // Rule 2: opening the absence Project shows the picker disabled and greyed,
    // with the grey chip in place of a pressed slot.
    await browser.evaluate("document.querySelector('.stack__item[data-project=\"" + app.projectId + "\"]').click()");
    await until(browser, "!!document.querySelector('.panel .swatches')", "the Project panel never opened");
    const opened = await browser.evaluate(measurePicker());
    assert.ok(opened, "the Project panel drew no colour picker");
    assert.equal(opened.absent, true, "the Absence box did not open ticked");
    assert.equal(opened.total, 10, "the picker drew " + opened.total + " palette swatches, not ten");
    assert.equal(opened.disabled, 10, "the picker's swatches stayed live while Absence is ticked");
    assert.deepEqual(opened.pressed, [], "a palette swatch still showed as the choice of an absence");
    assert.equal(opened.greyHidden, false, "the absence grey chip is hidden on an absence");
    assert.equal(opened.greyTag, "SPAN", "the absence grey chip is a control rather than a mark");
    assert.equal(opened.greyBg, "rgb(" + rgb(block.off) + ")",
      "the grey chip draws " + opened.greyBg + ", not the absence grey");
    assert.match(opened.wrapClass, /is-disabled/, "the picker does not read as disabled");

    // Ticking Absence off gives the picker and its stored slot back.
    await browser.evaluate("document.querySelector('.panel input[type=checkbox]').click()");
    const off = await browser.evaluate(measurePicker());
    assert.equal(off.absent, false);
    assert.equal(off.disabled, 0, "the swatches stayed disabled with Absence unticked");
    assert.deepEqual(off.pressed, ["5"], "unticking Absence did not restore the stored swatch");
    assert.equal(off.greyHidden, true, "the absence grey chip stayed shown with Absence unticked");

    // Ticking it on again disables the picker and refuses a swatch press.
    await browser.evaluate("document.querySelector('.panel input[type=checkbox]').click()");
    const on = await browser.evaluate(measurePicker());
    assert.equal(on.disabled, 10);
    assert.deepEqual(on.pressed, []);
    assert.equal(on.greyHidden, false);
    await browser.evaluate("document.querySelector('.panel .swatches button.swatch[data-slot=\"7\"]').click()");
    const blocked = await browser.evaluate(measurePicker());
    assert.deepEqual(blocked.pressed, [], "a disabled swatch still took the choice of an absence");

    // Saving an absence keeps the stored slot: the colour row shows the grey,
    // and the record still carries colour 5.
    await browser.evaluate(
      "[].slice.call(document.querySelectorAll('.panel__foot button'))" +
      ".filter(function (b) { return b.textContent.trim() === 'Save'; })[0].click()"
    );
    await until(browser, "!document.querySelector('.panel')", "the Project panel never closed on Save");
    const after = await api(app.base, "GET", "/api/plan");
    const saved = after.projects.find((p) => p.id === app.projectId);
    assert.equal(saved.absence, true, "saving dropped the absence flag");
    assert.equal(saved.colour, 5, "saving an absence overwrote its stored colour slot");
  } finally {
    await browser.kill();
  }
});
