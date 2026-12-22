/*
 * The shared Keys/Tags chooser measured in a browser across every report view
 * that draws it: the Tags chips live in a bounded vertical scrollport of at
 * most three chip rows, the Keys row stays fixed and visible, the chooser keeps
 * a steady height and the content below it does not move when a chip is
 * toggled, and there is no horizontal overflow. The fixture carries enough tags
 * at every level that each view's Tags row wraps past three rows.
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

const tempDir = scratch("report-chooser-scroll-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function tagList(key, prefix, count) {
  return Array.from({ length: count }, function (_, i) {
    return key + ":" + prefix + String(i + 1).padStart(2, "0");
  });
}

function fixturePlan() {
  const peopleTags = tagList("team", "Group", 20).concat(tagList("skill", "PersonSkill", 20));
  const projectTags = tagList("service", "Service", 20).concat(tagList("api", "ProjectApi", 20));
  const assignmentTags = tagList("task", "Task", 60);
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin",
        tags: peopleTags.slice(0, 20), note: "" },
      { id: "ben", name: "Ben Okafor", availability: 100, location: "Berlin",
        tags: peopleTags.slice(20), note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: projectTags.slice(0, 20), notes: "" },
      { id: "borealis", name: "Borealis", colour: 1, tags: projectTags.slice(20), notes: "" }
    ],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", name: "First",
        start: "2026-01-01", end: "2026-01-31", share: 50, tags: assignmentTags.slice(0, 30), note: "" },
      { id: "a2", projectId: "borealis", personId: "ben", name: "Second",
        start: "2026-01-01", end: "2026-01-31", share: 50, tags: assignmentTags.slice(30), note: "" }
    ],
    holidays: [],
    milestones: [],
    tagColours: { colours: {} }
  };
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: { reportView: "by-project", reportZoom: "month" }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port };
}

async function clickNav(browser, label) {
  const ok = await browser.evaluate(`(function () {
    var item = [].slice.call(document.querySelectorAll('.report-nav__item')).find(function (entry) {
      return entry.querySelector('.stack__name').textContent.trim() === ${JSON.stringify(label)};
    });
    if (!item) return false;
    item.click();
    return true;
  })()`);
  assert.equal(ok, true, "no report rail entry " + label);
}

const CHOOSER = `(function (contentSelector) {
  function rect(el) {
    var r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }
  var head = document.querySelector('.report-taghead');
  if (!head) return null;
  var rows = [].slice.call(document.querySelectorAll('.report-taghead__row'));
  var keysRow = rows[0];
  var tagsRow = rows[rows.length - 1];
  var keys = document.querySelector('.report-tags--keys');
  var tags = document.querySelector('.report-tags--tags');
  var chipList = [].slice.call(tags.querySelectorAll('.report-tag'));
  var tagsRect = tags.getBoundingClientRect();
  var rowTops = [];
  chipList.forEach(function (chip) {
    var r = chip.getBoundingClientRect();
    var visible = Math.min(r.bottom, tagsRect.bottom) - Math.max(r.top, tagsRect.top);
    if (visible > 0.5 && !rowTops.some(function (t) { return Math.abs(t - r.top) < 1; })) rowTops.push(r.top);
  });
  var first = chipList[0];
  var style = getComputedStyle(tags);
  var content = document.querySelector(contentSelector);
  return {
    head: rect(head),
    keysRow: rect(keysRow),
    tagsRow: rect(tagsRow),
    keys: rect(keys),
    tags: rect(tags),
    keysScrollTop: keys.scrollTop,
    tagsScrollTop: tags.scrollTop,
    tagsScrollHeight: tags.scrollHeight,
    tagsClientHeight: tags.clientHeight,
    tagsScrollWidth: tags.scrollWidth,
    tagsClientWidth: tags.clientWidth,
    overflowY: style.overflowY,
    overflowX: style.overflowX,
    rowGap: parseFloat(style.rowGap),
    chipHeight: first ? first.getBoundingClientRect().height : 0,
    chipCount: chipList.length,
    visibleRows: rowTops.length,
    contentTop: content ? content.getBoundingClientRect().top : null,
    docScrollWidth: document.documentElement.scrollWidth,
    docClientWidth: document.documentElement.clientWidth
  };
})`;

async function measure(browser, contentSelector) {
  return browser.evaluate(CHOOSER + "(" + JSON.stringify(contentSelector) + ")");
}

async function settleChipsOn(browser) {
  await until(browser, `(function () {
    var chips = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'));
    return chips.length > 0 && chips.every(function (c) { return c.getAttribute('data-state') === 'on'; });
  })()`, "the Tags chips never returned to all on");
}

const CASES = [
  { label: "By project", nav: "By project", wait: ".report-projectcard", content: ".report-projecttable" },
  { label: "By person", nav: "By person", wait: ".report-persontable", content: ".report-persontable" },
  { label: "By tag", nav: "By tag", wait: ".report-tagcards", content: ".report-tagcards" },
  { label: "By tag People", nav: "By tag", wait: ".report-tagcards", content: ".report-tagcards",
    before: '.report-mode__btn[data-tag-level="people"]' },
  { label: "Utilisation", nav: "Utilisation",
    wait: ".report-allocationcard", content: ".report-allocation" },
  { label: "Tag catalog By tag", nav: "Tag catalog", wait: ".report-table--catalog", content: ".report-table--catalog" },
  { label: "Tag catalog By record", nav: "Tag catalog", wait: ".report-recordcards", content: ".report-recordcards",
    before: '.report-mode__btn[data-catalog-mode="record"]' },
  { label: "Tag matrix People", nav: "Tag matrix", wait: ".report-table--coverage", content: ".report-table--coverage" },
  { label: "Tag matrix Projects", nav: "Tag matrix", wait: ".report-table--coverage", content: ".report-table--coverage",
    before: '.report-mode__btn[data-matrix-level="projects"]' },
  { label: "Tag matrix Assignments", nav: "Tag matrix", wait: ".report-table--coverage", content: ".report-table--coverage",
    before: '.report-mode__btn[data-matrix-level="assignments"]' }
];

test("the Tags chooser caps at three chip rows with Keys fixed in every report view", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-taghead", "/report.html");
    for (const entry of CASES) {
      await clickNav(browser, entry.nav);
      if (entry.before) {
        const ok = await browser.evaluate(`(function () {
          var el = document.querySelector(${JSON.stringify(entry.before)});
          if (!el) return false;
          el.click();
          return true;
        })()`);
        assert.equal(ok, true, entry.label + ": no control to open it");
      }
      await until(browser, `!!document.querySelector(${JSON.stringify(entry.wait)}) && ` +
        `!!document.querySelector('.report-tags--tags')`, entry.label + " never drew its chooser");
      const seen = await measure(browser, entry.content);
      assert.ok(seen, entry.label + ": no chooser");
      const where = entry.label + " at 1400px";
      assert.equal(seen.overflowY, "auto", where + ": the Tags chips do not scroll vertically");
      assert.notEqual(seen.overflowX, "auto", where + ": the Tags chips add horizontal scroll");
      const maxRowsPx = 3 * seen.chipHeight + 2 * seen.rowGap;
      assert.ok(seen.tagsClientHeight <= maxRowsPx + 1,
        where + ": the Tags scrollport is " + seen.tagsClientHeight + "px, past three rows " + maxRowsPx);
      assert.ok(seen.visibleRows >= 1 && seen.visibleRows <= 3,
        where + ": " + seen.visibleRows + " chip rows are visible, not at most three");
      assert.ok(seen.tagsScrollHeight > seen.tagsClientHeight + 1,
        where + ": the Tags chips do not overflow their three-row scrollport (" +
        seen.tagsScrollHeight + " <= " + seen.tagsClientHeight + ")");
      assert.ok(seen.tagsScrollWidth <= seen.tagsClientWidth + 1,
        where + ": the Tags scrollport overflows horizontally (" +
        seen.tagsScrollWidth + " > " + seen.tagsClientWidth + ")");
      assert.ok(seen.docScrollWidth <= seen.docClientWidth + 1,
        where + ": the document gained horizontal overflow");
      // The Keys row is its own row outside the scrollport, and the chooser's
      // height is bounded by that row plus the three-row cap.
      assert.ok(seen.keysRow.bottom <= seen.tags.top + 0.5,
        where + ": the Keys row sits inside or overlaps the Tags scrollport");
      assert.ok(seen.head.height <= seen.keysRow.height + seen.rowGap + seen.tagsClientHeight + 1,
        where + ": the chooser height grew past its Keys row and Tags cap");
      assert.equal(seen.keysScrollTop, 0, where + ": the Keys row scrolled");

      // Scrolling the Tags chips leaves the Keys row and chooser height still.
      const beforeScrollKeysTop = seen.keysRow.top;
      const beforeScrollHead = seen.head.height;
      const scrolled = await browser.evaluate(`(function () {
        var tags = document.querySelector('.report-tags--tags');
        tags.scrollTop = 120;
        return tags.scrollTop;
      })()`);
      assert.ok(scrolled > 0, where + ": the Tags scrollport did not scroll");
      const afterScroll = await measure(browser, entry.content);
      assert.ok(Math.abs(afterScroll.keysRow.top - beforeScrollKeysTop) <= 0.5,
        where + ": the Keys row moved when the Tags chips scrolled");
      assert.ok(Math.abs(afterScroll.head.height - beforeScrollHead) <= 0.5,
        where + ": the chooser height moved when the Tags chips scrolled");
      assert.equal(afterScroll.keysScrollTop, 0, where + ": the Keys row scrolled with the Tags chips");

      // The keyboard can reach the last chip and the scrollport brings it into
      // view rather than stranding it off-screen.
      const focused = await browser.evaluate(`(function () {
        var tags = document.querySelector('.report-tags--tags');
        tags.scrollTop = 0;
        var chips = [].slice.call(tags.querySelectorAll('.report-tag--choice'));
        var last = chips[chips.length - 1];
        last.focus();
        return new Promise(function (resolve) {
          requestAnimationFrame(function () {
            var r = last.getBoundingClientRect();
            var box = tags.getBoundingClientRect();
            resolve({
              active: document.activeElement === last,
              scrollTop: tags.scrollTop,
              visible: r.top >= box.top - 1 && r.bottom <= box.bottom + 1
            });
          });
        });
      })()`);
      assert.equal(focused.active, true, where + ": the last Tags chip could not take focus");
      assert.ok(focused.scrollTop > 0, where + ": focusing the last chip did not scroll the Tags box");
      assert.equal(focused.visible, true, where + ": the focused last chip stayed outside the Tags viewport");

      // Toggling one tag keeps the chooser height and the content top still.
      await browser.evaluate("document.querySelector('.report-tags--tags').scrollTop = 0");
      const beforeToggle = await measure(browser, entry.content);
      const chip = await browser.evaluate(`(function () {
        var chips = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'));
        var chip = chips.find(function (c) { return c.textContent.trim() !== 'All'; });
        if (!chip) return null;
        var text = chip.textContent.trim();
        chip.click();
        return text;
      })()`);
      assert.ok(chip, where + ": no tag chip to toggle");
      await until(browser, `(function () {
        var chips = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'));
        return chips.some(function (c) { return c.getAttribute('data-state') === 'off'; });
      })()`, where + ": the toggled chip never redrew off");
      const afterToggle = await measure(browser, entry.content);
      assert.ok(Math.abs(afterToggle.head.height - beforeToggle.head.height) <= 0.5,
        where + ": the chooser height moved when a tag was toggled");
      assert.ok(afterToggle.contentTop != null && beforeToggle.contentTop != null &&
        Math.abs(afterToggle.contentTop - beforeToggle.contentTop) <= 0.5,
        where + ": the content moved when a tag was toggled");
      // Put every tag back on for the next view's shared choice.
      await browser.evaluate(`(function () {
        var all = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'))
          .find(function (c) { return c.textContent.trim() === 'All'; });
        if (all) all.click();
      })()`);
      await settleChipsOn(browser);
    }
  } finally {
    await browser.kill();
  }
});
