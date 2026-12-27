/*
 * The By tag report's Projects / People level measured in a browser: the Level
 * switch in the header with Measure and Display, the chooser offering only the
 * active level's tags, the By tag People-tag selection kept apart from the
 * shared People-tag choice, both measures and both display modes at both
 * levels, the subtitles and laptop fit across every combination, and the
 * People-level milestone rules on the area plots.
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

const tempDir = scratch("report-by-tag-levels-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

/*
 * January 2026 at Month zoom: 22 weekdays. Anna offers 22 FTE-days and is on
 * Atlas at 100% (22 days); Ben offers 11 (half time) and is on Borealis at 100%
 * (22 days, over his own offer); Cleo offers 22 and has no work. The plan total
 * is 44 FTE-days over 55 offered, 80% utilisation.
 *
 * Anna carries weighted team:Core:60/team:Ops:40, weighted
 * skill:Python:25/skill:SQL:75 and function:Engineering; Ben carries team:Core
 * and skill:Python; Cleo carries no tag.
 *
 * Projects: Atlas carries api:Solar, api:Lunar, skill:Backend and the keyless
 * Review; Borealis carries api:Solar and skill:Frontend.
 */
function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin",
        tags: ["team:Core:60", "team:Ops:40", "skill:Python:25", "skill:SQL:75", "function:Engineering"], note: "" },
      { id: "ben", name: "Ben Okafor", availability: 50, location: "Berlin",
        tags: ["team:Core", "skill:Python"], note: "" },
      { id: "cleo", name: "Cleo Sato", availability: 100, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0,
        tags: ["api:Solar", "api:Lunar", "skill:Backend", "Review"], notes: "" },
      { id: "borealis", name: "Borealis", colour: 1,
        tags: ["api:Solar", "skill:Frontend"], notes: "" }
    ],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna",
        start: "2026-01-01", end: "2026-01-31", share: 100, tags: [], note: "" },
      { id: "a2", projectId: "borealis", personId: "ben",
        start: "2026-01-01", end: "2026-01-31", share: 100, tags: [], note: "" }
    ],
    holidays: [],
    milestones: [
      { id: "launch", name: "Launch", date: "2026-01-15", colour: 1, tags: [], notes: "", projectIds: [] }
    ],
    tagColours: { colours: { "team:Core": 3, "skill:Python": 4 } }
  };
}

async function startApp(options) {
  const opts = options || {};
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(opts.plan || fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: Object.assign({
      reportView: "by-tag",
      reportZoom: "month",
      reportTagMode: "table",
      reportTagMeasure: "fte"
    }, opts.view || {})
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    configFile: configFile,
    planFile: planFile
  };
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
async function waitNode(check, failure, tries = 120) {
  for (let i = 0; i < tries; i++) {
    try { if (await check()) return; } catch (_) { /* not yet */ }
    await sleep(100);
  }
  throw new Error(failure);
}

async function click(browser, selector) {
  const ok = await browser.evaluate(`(function () {
    var el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.click();
    return true;
  })()`);
  assert.equal(ok, true, "nothing matched " + selector);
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

async function clickChipByText(browser, row, text) {
  const ok = await browser.evaluate(`(function () {
    var chips = [].slice.call(document.querySelectorAll(${JSON.stringify(row)} + " .report-tag--choice"));
    var chip = chips.find(function (c) { return c.textContent.trim() === ${JSON.stringify(text)}; });
    if (!chip) return false;
    chip.click();
    return true;
  })()`);
  assert.equal(ok, true, "no chip " + text + " in " + row);
}

async function waitChip(browser, row, text, state) {
  await until(browser, `(function () {
    var chips = [].slice.call(document.querySelectorAll(${JSON.stringify(row)} + " .report-tag--choice"));
    var chip = chips.find(function (c) { return c.textContent.trim() === ${JSON.stringify(text)}; });
    return !!chip && chip.getAttribute('data-state') === ${JSON.stringify(state)};
  })()`, text + " never redrew " + state + " in " + row);
}

async function chipStates(browser) {
  return browser.evaluate(`(function () {
    function read(row) {
      return [].slice.call(document.querySelectorAll(row + ' .report-tag--choice')).map(function (c) {
        return { text: c.textContent.trim(), state: c.getAttribute('data-state') };
      });
    }
    return { keys: read('.report-tags--keys'), tags: read('.report-tags--tags') };
  })()`);
}

async function waitLevel(browser, level, heading) {
  await click(browser, '.report-mode__btn[data-tag-level="' + level + '"]');
  await until(browser, `(function () {
    var h = document.querySelector('.report__heading');
    var btn = document.querySelector('.report-mode__btn[data-tag-level=' + ${JSON.stringify(level)} + ']');
    return !!h && h.textContent.trim() === ${JSON.stringify(heading)} &&
      !!btn && btn.getAttribute('aria-pressed') === 'true';
  })()`, level + " level never drew " + heading);
}

async function setCombo(browser, level, measure, mode, heading, content) {
  await click(browser, '.report-mode__btn[data-tag-level="' + level + '"]');
  await click(browser, '.report-mode__btn[data-measure="' + measure + '"]');
  await click(browser, '.report-mode__btn[data-mode="' + mode + '"]');
  await until(browser, `(function () {
    var h = document.querySelector('.report__heading');
    var levelBtn = document.querySelector('.report-mode__btn[data-tag-level=' + ${JSON.stringify(level)} + ']');
    var measureBtn = document.querySelector('.report-mode__btn[data-measure=' + ${JSON.stringify(measure)} + ']');
    var modeBtn = document.querySelector('.report-mode__btn[data-mode=' + ${JSON.stringify(mode)} + ']');
    return !!h && h.textContent.trim() === ${JSON.stringify(heading)} &&
      !!levelBtn && levelBtn.getAttribute('aria-pressed') === 'true' &&
      !!measureBtn && measureBtn.getAttribute('aria-pressed') === 'true' &&
      !!modeBtn && modeBtn.getAttribute('aria-pressed') === 'true' &&
      !!document.querySelector(${JSON.stringify(content)});
  })()`, [level, measure, mode, heading].join("/") + " never drew");
}

async function readTagCards(browser) {
  return browser.evaluate(`(function () {
    var cards = [].slice.call(document.querySelectorAll('.report-tagcard')).map(function (card) {
      var rows = [].slice.call(card.querySelectorAll('tbody tr'));
      return {
        key: card.querySelector('.report-card__key').textContent,
        head: card.querySelector('.report-card__head').textContent.trim(),
        thead: [].slice.call(card.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
        rows: rows.map(function (tr) {
          return {
            cls: tr.className,
            cells: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; }),
            over: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.classList.contains('is-over'); })
          };
        })
      };
    });
    var total = document.querySelector('.report-tagcards__total tbody tr');
    return {
      heading: document.querySelector('.report__heading').textContent.trim(),
      sub: document.querySelector('.report__sub').textContent.trim(),
      cards: cards,
      total: total ? [].slice.call(total.querySelectorAll('td')).map(function (td) { return td.textContent; }) : null
    };
  })()`);
}

async function readAreaCards(browser) {
  return browser.evaluate(`(function () {
    return [].slice.call(document.querySelectorAll('.report-areagrid .report-area')).map(function (card) {
      var svg = card.querySelector('.report-area__chart');
      return {
        key: card.querySelector('.report-card__key').textContent,
        legend: [].slice.call(card.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
        fills: [].slice.call(card.querySelectorAll('.report-area__band')).map(function (p) { return p.style.fill; }),
        milestones: svg ? svg.querySelectorAll('.report-chart__milestone').length : 0,
        ticks: svg ? [].slice.call(svg.querySelectorAll('.report-chart__tick')).map(function (t) { return t.textContent; }) : [],
        live: !!card.querySelector('[role="status"]'),
        tabindex: svg ? svg.getAttribute('tabindex') : null
      };
    });
  })()`);
}

async function subtitleLayout(browser, contentSelector) {
  return browser.evaluate(`(function () {
    var sub = document.querySelector('.report__sub');
    if (!sub) return null;
    var range = document.createRange();
    range.selectNodeContents(sub);
    var tops = [];
    [].slice.call(range.getClientRects()).forEach(function (r) {
      if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) tops.push(r.top);
    });
    var cs = getComputedStyle(sub);
    var controls = document.querySelector('.report-tagcontrols').getBoundingClientRect();
    var heading = document.querySelector('.report__heading').getBoundingClientRect();
    var subRect = sub.getBoundingClientRect();
    var chooser = document.querySelector('.report-taghead').getBoundingClientRect();
    var content = document.querySelector(${JSON.stringify(contentSelector)});
    function overlaps(a, b) {
      return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    }
    return {
      text: sub.textContent,
      lines: tops.length,
      height: subRect.height,
      lineHeight: parseFloat(cs.lineHeight),
      scrollHeight: sub.scrollHeight,
      clientHeight: sub.clientHeight,
      scrollWidth: sub.scrollWidth,
      clientWidth: sub.clientWidth,
      overflowX: cs.overflowX,
      overflowY: cs.overflowY,
      whiteSpace: cs.whiteSpace,
      sectionRight: document.querySelector('.report__section').getBoundingClientRect().right,
      controls: { left: controls.left, top: controls.top, right: controls.right, bottom: controls.bottom, height: controls.height },
      heading: { left: heading.left, top: heading.top, right: heading.right, bottom: heading.bottom },
      chooser: { left: chooser.left, top: chooser.top, right: chooser.right, bottom: chooser.bottom },
      contentTop: content ? content.getBoundingClientRect().top : null,
      titleOverlap: overlaps(controls, heading),
      subOverlap: overlaps(controls, subRect),
      chooserOverlap: overlaps(controls, chooser),
      docScrollWidth: document.documentElement.scrollWidth,
      docClientWidth: document.documentElement.clientWidth
    };
  })()`);
}

function chartsFitted() {
  return `(function () {
    var hosts = [].slice.call(document.querySelectorAll('.report-area__plot'));
    if (hosts.length === 0) return false;
    return hosts.every(function (h) {
      var svg = h.querySelector('.report-area__chart');
      return !!svg && Math.round(h.clientWidth) > 0 &&
        Number(svg.getAttribute('width')) === Math.round(h.clientWidth);
    });
  })()`;
}

test("the By tag Level switch sits in the header, persists, and keeps Measure and Display", { skip: SKIP }, async () => {
  const oldApp = await startApp({ view: { reportTagMode: "table", reportTagMeasure: "fte" } });
  const app = await startApp();
  const fallback = await startApp({ view: { reportTagLevel: "teams" } });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-tagcards", "/report.html");
    const initial = await browser.evaluate(`(function () {
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      }
      var heading = document.querySelector('.report__heading');
      var sub = document.querySelector('.report__sub');
      var controls = document.querySelector('.report-tagcontrols');
      var bar = document.querySelector('.report-tagbar');
      var head = document.querySelector('.report-taghead');
      var level = document.querySelector('.report-mode[aria-label="Level"]');
      var measure = document.querySelector('.report-mode[aria-label="Measure"]');
      var mode = document.querySelector('.report-mode[aria-label="Display"]');
      var content = document.querySelector('.report-tagcards');
      return {
        current: document.querySelector('.report-nav__item[aria-current] .stack__name').textContent.trim(),
        heading: heading.textContent.trim(),
        groups: [].slice.call(document.querySelectorAll('.report-tagcontrols .report-mode')).map(function (g) {
          return { label: g.getAttribute('aria-label'), role: g.getAttribute('role') };
        }),
        levelLabels: [].slice.call(level.querySelectorAll('.report-mode__btn')).map(function (b) { return b.textContent.trim(); }),
        levelPressed: [].slice.call(level.querySelectorAll('.report-mode__btn')).map(function (b) { return b.getAttribute('aria-pressed'); }),
        order: (level.compareDocumentPosition(measure) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
          (measure.compareDocumentPosition(mode) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        levelRect: rect(level),
        measureRect: rect(measure),
        modeRect: rect(mode),
        controls: rect(controls),
        headingRect: rect(heading),
        subRect: rect(sub),
        bar: rect(bar),
        headRect: rect(head),
        contentRight: rect(content).right,
        barHasControls: bar.contains(controls)
      };
    })()`);
    assert.equal(initial.current, "By tag");
    assert.equal(initial.heading, "FTE-days by tag");
    assert.deepEqual(initial.groups, [
      { label: "Level", role: "group" },
      { label: "Measure", role: "group" },
      { label: "Display", role: "group" }
    ]);
    assert.deepEqual(initial.levelLabels, ["Projects", "People"]);
    assert.deepEqual(initial.levelPressed, ["true", "false"]);
    assert.equal(initial.order, true, "Level is not first, before Measure and Display");
    assert.ok(initial.levelRect.right <= initial.measureRect.left - 1, "Level is not left of Measure");
    assert.ok(initial.measureRect.right <= initial.modeRect.left - 1, "Measure is not left of Display");
    assert.equal(initial.barHasControls, false, "the switches sit in the chooser bar");
    assert.ok(Math.abs(initial.controls.top - initial.headingRect.top) <= 1,
      "the switches are not top-aligned with the title");
    assert.ok(Math.abs(initial.controls.right - initial.contentRight) <= 2,
      "the switches are not right-aligned with the tag content");
    assert.ok(initial.controls.left >= initial.headingRect.right - 1, "the switches overlap the title");
    assert.ok(initial.headRect.top >= Math.max(initial.headingRect.bottom, initial.controls.bottom) - 1,
      "the chooser is not below the header");
    assert.ok(Math.abs(initial.headRect.left - initial.bar.left) <= 1 &&
      Math.abs(initial.headRect.right - initial.bar.right) <= 1,
      "the chooser does not take the full width below the header");

    const projects = await chipStates(browser);
    assert.deepEqual(projects.keys.map((c) => c.text), ["All", "api", "skill"]);
    assert.deepEqual(projects.tags.map((c) => c.text), [
      "All", "api:Lunar", "api:Solar", "Review", "skill:Backend", "skill:Frontend"
    ]);

    // Switching level swaps the chooser to People tags, leaves the heading
    // naming the measure, and keeps Measure and Display.
    await click(browser, '.report-mode__btn[data-measure="allocation"]');
    await click(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, chartsFitted(), "the project area charts never drew");
    await waitLevel(browser, "people", "Allocation by tag");
    await until(browser, chartsFitted(), "the people area charts never drew");
    assert.deepEqual(await chipStates(browser), {
      keys: [
        { text: "All", state: "on" }, { text: "function", state: "on" },
        { text: "skill", state: "on" }, { text: "team", state: "on" }
      ],
      tags: [
        { text: "All", state: "on" }, { text: "function:Engineering", state: "on" },
        { text: "skill:Python", state: "on" }, { text: "skill:SQL", state: "on" },
        { text: "team:Core", state: "on" }, { text: "team:Ops", state: "on" }
      ]
    });
    const storedPeople = await browser.evaluate(`(function () {
      return {
        heading: document.querySelector('.report__heading').textContent.trim(),
        measure: document.querySelector('.report-mode__btn[data-measure="allocation"]').getAttribute('aria-pressed'),
        mode: document.querySelector('.report-mode__btn[data-mode="area"]').getAttribute('aria-pressed')
      };
    })()`);
    assert.equal(storedPeople.heading, "Allocation by tag");
    assert.equal(storedPeople.measure, "true");
    assert.equal(storedPeople.mode, "true");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view && raw.view.reportTagLevel === "people" &&
        raw.view.reportTagMeasure === "allocation" && raw.view.reportTagMode === "area";
    }, "the level, measure and display were not stored as view settings");

    // Reload resumes People at the same measure and display.
    await openApp(browser, app.base, 1400, 900, ".report-areagrid .report-area", "/report.html");
    const reloaded = await browser.evaluate(`(function () {
      return {
        heading: document.querySelector('.report__heading').textContent.trim(),
        level: [].slice.call(document.querySelectorAll('.report-mode[aria-label="Level"] .report-mode__btn'))
          .map(function (b) { return [b.textContent.trim(), b.getAttribute('aria-pressed')]; }),
        measure: document.querySelector('.report-mode__btn[data-measure="allocation"]').getAttribute('aria-pressed'),
        mode: document.querySelector('.report-mode__btn[data-mode="area"]').getAttribute('aria-pressed')
      };
    })()`);
    assert.equal(reloaded.heading, "Allocation by tag");
    assert.deepEqual(reloaded.level, [["Projects", "false"], ["People", "true"]]);
    assert.equal(reloaded.measure, "true");
    assert.equal(reloaded.mode, "true");

    // Switching back to Projects keeps everything else and stores Projects.
    await waitLevel(browser, "projects", "Allocation by tag");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.configFile, "utf8"));
      return raw.view.reportTagLevel === "projects" &&
        raw.view.reportTagMeasure === "allocation" && raw.view.reportTagMode === "area";
    }, "switching back to Projects was not stored");

    // An old stored view with no level opens on Projects; a malformed level
    // falls back to Projects too.
    await openApp(browser, oldApp.base, 1400, 900, ".report-tagcards", "/report.html");
    const old = await browser.evaluate(`[].slice.call(document.querySelectorAll('.report-mode[aria-label="Level"] .report-mode__btn')).map(function (b) {
      return [b.textContent.trim(), b.getAttribute('aria-pressed')];
    })`);
    assert.deepEqual(old, [["Projects", "true"], ["People", "false"]]);
    await openApp(browser, fallback.base, 1400, 900, ".report-tagcards", "/report.html");
    const fell = await browser.evaluate(`[].slice.call(document.querySelectorAll('.report-mode[aria-label="Level"] .report-mode__btn')).map(function (b) {
      return [b.textContent.trim(), b.getAttribute('aria-pressed')];
    })`);
    assert.deepEqual(fell, [["Projects", "true"], ["People", "false"]]);
  } finally {
    await browser.kill();
  }
});

test("the By tag People level pivots People tags, shows both measures and modes, and keeps its selection separate", { skip: SKIP }, async () => {
  const app = await startApp({ view: { milestones: true } });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-tagcards", "/report.html");

    // Projects FTE-days table: the existing project-tag pivot is unchanged.
    const projectFte = await readTagCards(browser);
    assert.deepEqual(projectFte.cards.map((c) => c.key), ["api", "skill", "No key"]);
    assert.deepEqual(projectFte.cards[0].rows.map((r) => r.cells), [
      ["Solar", "33.0", "33.0", "75%"],
      ["Lunar", "11.0", "11.0", "25%"],
      ["api total", "44.0", "44.0", "100%"]
    ]);
    assert.deepEqual(projectFte.total, ["Total", "44.0", "44.0", "100%"]);

    // People FTE-days table: weighted splits, the function/skill/team blocks,
    // each subtotal summing its rows, and Of plan over the whole plan's days.
    await waitLevel(browser, "people", "FTE-days by tag");
    const peopleFte = await readTagCards(browser);
    assert.deepEqual(peopleFte.cards.map((c) => c.key), ["function", "skill", "team"]);
    assert.deepEqual(peopleFte.cards[0].rows.map((r) => r.cells), [
      ["Engineering", "22.0", "22.0", "50%"],
      ["function total", "22.0", "22.0", "50%"]
    ]);
    assert.deepEqual(peopleFte.cards[1].rows.map((r) => r.cells), [
      ["Python", "27.5", "27.5", "63%"],
      ["SQL", "16.5", "16.5", "38%"],
      ["skill total", "44.0", "44.0", "100%"]
    ]);
    assert.deepEqual(peopleFte.cards[2].rows.map((r) => r.cells), [
      ["Core", "35.2", "35.2", "80%"],
      ["Ops", "8.8", "8.8", "20%"],
      ["team total", "44.0", "44.0", "100%"]
    ]);
    assert.deepEqual(peopleFte.total, ["Total", "44.0", "44.0", "100%"]);
    assert.match(peopleFte.sub, /One row per people tag, splitting each Person's planned FTE-days/);

    // Allocation: the same rows over the whole-plan offered capacity (55 days),
    // with subtotals reconciling to plan utilisation and Of plan unchanged.
    await click(browser, '.report-mode__btn[data-measure="allocation"]');
    await until(browser, "document.querySelector('.report__heading').textContent.trim() === 'Allocation by tag'",
      "Allocation heading never drew at People level");
    const peopleAlloc = await readTagCards(browser);
    assert.deepEqual(peopleAlloc.cards[0].rows.map((r) => r.cells), [
      ["Engineering", "40%", "40%", "50%"],
      ["function total", "40%", "40%", "50%"]
    ]);
    assert.deepEqual(peopleAlloc.cards[1].rows.map((r) => r.cells), [
      ["Python", "50%", "50%", "63%"],
      ["SQL", "30%", "30%", "38%"],
      ["skill total", "80%", "80%", "100%"]
    ]);
    assert.deepEqual(peopleAlloc.cards[2].rows.map((r) => r.cells), [
      ["Core", "64%", "64%", "80%"],
      ["Ops", "16%", "16%", "20%"],
      ["team total", "80%", "80%", "100%"]
    ]);
    assert.deepEqual(peopleAlloc.total, ["Total", "80%", "80%", "100%"]);

    // Area mode at People level under both measures: one card per key, bands
    // from the People tag colour slots, milestones ruled, live readout.
    await click(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, chartsFitted(), "the People Allocation area charts never drew");
    const allocArea = await readAreaCards(browser);
    assert.deepEqual(allocArea.map((c) => c.key), ["function", "skill", "team"]);
    assert.deepEqual(allocArea[1].legend, ["Python", "SQL"]);
    assert.deepEqual(allocArea[1].fills, ["var(--proj-4)", "var(--proj-0)"]);
    assert.deepEqual(allocArea[2].legend, ["Core", "Ops"]);
    assert.deepEqual(allocArea[2].fills, ["var(--proj-3)", "var(--proj-0)"]);
    allocArea.forEach((card) => {
      assert.equal(card.milestones, 1, card.key + " chart has no milestone rule at People level");
      assert.equal(card.live, true, card.key + " chart has no live readout");
      assert.equal(card.tabindex, "0", card.key + " chart is not focusable");
      assert.ok(card.ticks.some((t) => /%$/.test(t)), card.key + " chart has no percentage ticks");
    });
    const peopleAreaSub = await browser.evaluate("document.querySelector('.report__sub').textContent");
    assert.match(peopleAreaSub, /Stacked area charts per people key/);
    assert.match(peopleAreaSub, /whole-plan offered capacity/);

    await click(browser, '.report-mode__btn[data-measure="fte"]');
    await until(browser, chartsFitted(), "the People FTE-days area charts never drew");
    const fteArea = await readAreaCards(browser);
    assert.deepEqual(fteArea.map((c) => c.key), ["function", "skill", "team"]);
    assert.deepEqual(fteArea[1].legend, ["Python", "SQL"]);
    assert.equal(fteArea.every((card) => card.milestones === 1), true);
    assert.match(await browser.evaluate("document.querySelector('.report__sub').textContent"),
      /Stacked area charts per people key/);

    // Switch to Projects Area under FTE-days: the project-tag charts return
    // with the same rule and no People tag selection leaking in.
    await waitLevel(browser, "projects", "FTE-days by tag");
    await until(browser, chartsFitted(), "the Projects FTE-days area charts never drew");
    const projectArea = await readAreaCards(browser);
    assert.deepEqual(projectArea.map((c) => c.key), ["api", "skill", "No key"]);
    assert.deepEqual(projectArea[0].legend, ["Solar", "Lunar"]);
    assert.equal(projectArea.every((card) => card.milestones === 1), true);

    // Back to People Table for the separate People-tag selection.
    await waitLevel(browser, "people", "FTE-days by tag");
    await click(browser, '.report-mode__btn[data-mode="table"]');
    await until(browser, "!!document.querySelector('.report-tagcards')", "People Table never returned");

    // Untick team:Ops at By tag People: it writes the separate People off list
    // and leaves the shared one empty.
    await clickChipByText(browser, ".report-tags--tags", "team:Ops");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && Array.isArray(raw.tagSplit.byTagPeopleOff) &&
        raw.tagSplit.byTagPeopleOff.includes("team:Ops") &&
        !(Array.isArray(raw.tagSplit.off) && raw.tagSplit.off.includes("team:Ops"));
    }, "the By tag People tick did not write its own off list");
    await until(browser, `(function () {
      var card = [].slice.call(document.querySelectorAll('.report-tagcard')).find(function (c) {
        return c.querySelector('.report-card__key').textContent === 'team';
      });
      return !!card && [].slice.call(card.querySelectorAll('tbody tr')).map(function (tr) {
        return tr.querySelector('td').textContent;
      }).join(',') === 'Core,team total';
    })()`, "the team block did not drop team:Ops");
    await until(browser, `(function () {
      var chip = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'))
        .find(function (c) { return c.textContent.trim() === 'team:Ops'; });
      return !!chip && chip.getAttribute('data-state') === 'off';
    })()`, "team:Ops did not read off in the By tag People chooser");

    // By person, Utilisation and the Tag matrix People level all still show
    // team:Ops selected, because their shared People choice was not touched.
    for (const entry of [
      { nav: "By person", wait: ".report-persontable" },
      { nav: "Utilisation", wait: ".report-allocation" },
      { nav: "Tag matrix", wait: ".report-table--coverage" }
    ]) {
      await clickNav(browser, entry.nav);
      await until(browser, "!!document.querySelector(" + JSON.stringify(entry.wait) + ")",
        entry.nav + " never drew");
      const states = await chipStates(browser);
      const ops = states.tags.find((c) => c.text === "team:Ops");
      assert.equal(ops.state, "on", entry.nav + " saw the By tag People untick");
    }

    // Untick skill:Python in By person: it writes the shared off list and
    // leaves By tag's own People selection alone.
    await clickNav(browser, "By person");
    await until(browser, "!!document.querySelector('.report-persontable')", "By person never returned");
    await clickChipByText(browser, ".report-tags--tags", "skill:Python");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && Array.isArray(raw.tagSplit.off) &&
        raw.tagSplit.off.includes("skill:Python") &&
        Array.isArray(raw.tagSplit.byTagPeopleOff) &&
        raw.tagSplit.byTagPeopleOff.join(",") === "team:Ops";
    }, "the shared People untick disturbed the By tag People selection");
    await clickNav(browser, "By tag");
    await until(browser, "!!document.querySelector('.report-tagcards')", "By tag never returned");
    await waitChip(browser, ".report-tags--tags", "team:Ops", "off");
    await waitChip(browser, ".report-tags--tags", "skill:Python", "on");
    const byTagChips = await chipStates(browser);
    assert.equal(byTagChips.tags.find((c) => c.text === "team:Ops").state, "off");
    assert.equal(byTagChips.tags.find((c) => c.text === "skill:Python").state, "on");

    // Reload keeps the By tag People selection and the view setting.
    await openApp(browser, app.base, 1400, 900, ".report-tagcards", "/report.html");
    const reloadedChips = await chipStates(browser);
    assert.equal(reloadedChips.tags.find((c) => c.text === "team:Ops").state, "off");
    assert.equal(reloadedChips.tags.find((c) => c.text === "skill:Python").state, "on");
    const reloadedTable = await readTagCards(browser);
    assert.deepEqual(reloadedTable.cards[2].rows.map((r) => r.cells[0]),
      ["Core", "team total"]);

    // Project tags keep their own shared selection: untick Review at Projects
    // and the People off list stays as it was.
    await waitLevel(browser, "projects", "FTE-days by tag");
    await clickChipByText(browser, ".report-tags--tags", "Review");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && Array.isArray(raw.tagSplit.off) &&
        raw.tagSplit.off.includes("Review") &&
        raw.tagSplit.byTagPeopleOff.join(",") === "team:Ops";
    }, "the By tag Projects tick did not write the shared Project off list");
    await clickNav(browser, "By project");
    await until(browser, "!!document.querySelector('.report-projecttable')", "By project never drew");
    await waitChip(browser, ".report-tags--tags", "Review", "off");
    const projectChip = await browser.evaluate(`(function () {
      var chip = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice'))
        .find(function (c) { return c.textContent.trim() === 'Review'; });
      return chip ? chip.getAttribute('data-state') : null;
    })()`);
    assert.equal(projectChip, "off", "By project did not share the By tag Projects choice");
  } finally {
    await browser.kill();
  }
});

test("By tag People level clear states use the established wording", { skip: SKIP }, async () => {
  const noPeopleTags = fixturePlan();
  noPeopleTags.people.forEach((p) => { p.tags = []; });
  const untaggedApp = await startApp({ plan: noPeopleTags, view: { reportTagLevel: "people" } });
  const app = await startApp({ view: { reportTagLevel: "people" } });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, untaggedApp.base, 1400, 900, ".report-taghead", "/report.html");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'No people tags in this report.';
    })`, "the no-People-tags state never drew");
    const noTags = await browser.evaluate(`(function () {
      return {
        cards: document.querySelectorAll('.report-tagcard').length,
        tags: [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice')).map(function (c) { return c.textContent.trim(); })
      };
    })()`);
    assert.equal(noTags.cards, 0, "cards drew when no People tags exist");
    assert.deepEqual(noTags.tags, []);

    await openApp(browser, app.base, 1400, 900, ".report-tagcards", "/report.html");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent.indexOf('Nothing is selected yet') === 0;
    })`, "the nothing-selected note never drew at People level");
    const cleared = await readTagCards(browser);
    assert.equal(cleared.cards.length, 0);
    assert.equal(cleared.total, null);

    // Turn every tag back on, then Filter to Cleo and select only team:Ops:
    // no Person in the view carries it, so the no-matches note draws.
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, "document.querySelectorAll('.report-tagcard').length === 3",
      "turning all People tags back on never restored the cards");
    await browser.evaluate(`(function () {
      var input = document.getElementById('filter-input');
      input.value = 'Cleo';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'No people match the selected tags.';
    })`, "the filtered no-matches state never drew");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var notes = [].slice.call(document.querySelectorAll('.report__note'));
      return notes.some(function (n) { return n.textContent.indexOf('Nothing is selected yet') === 0; });
    })()`, "clearing tags on the filtered view never drew nothing-selected");
    await clickChipByText(browser, ".report-tags--tags", "team:Ops");
    await until(browser, `[].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
      return n.textContent === 'No people match the selected tags.';
    })`, "the People-level no-matches note never drew");
    const noMatch = await readTagCards(browser);
    assert.equal(noMatch.cards.length, 0);
    assert.equal(noMatch.total, null);
  } finally {
    await browser.kill();
  }
});

test("By tag subtitles stay within two rows and the header fits laptops at both levels", { skip: SKIP }, async () => {
  const app = await startApp({ view: { milestones: true } });
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    for (const [width, height] of [[1280, 720], [1366, 768]]) {
      await openApp(browser, app.base, width, height, ".report-taghead", "/report.html");
      for (const level of ["projects", "people"]) {
        for (const filtered of [false, true]) {
          await click(browser, '.report-mode__btn[data-mode="table"]');
          await click(browser, '.report-mode__btn[data-measure="fte"]');
          await browser.evaluate(`(function () {
            var input = document.getElementById('filter-input');
            input.value = ${filtered ? "'Anna'" : "''"};
            input.dispatchEvent(new Event('input', { bubbles: true }));
            return true;
          })()`);
          const fteTotal = filtered ? "22.0" : "44.0";
          await until(browser, `(function () {
            var total = document.querySelector('.report-tagcards__total tbody tr td:nth-child(2)');
            return !!total && total.textContent.trim() === ${JSON.stringify(fteTotal)} &&
              !!document.querySelector('.report-tagcard');
          })()`, level + (filtered ? " filtered" : " unfiltered") + " view never drew at " + width);
          for (const measure of ["fte", "allocation"]) {
            for (const mode of ["table", "area"]) {
              const heading = (measure === "fte" ? "FTE-days by tag" : "Allocation by tag");
              const content = mode === "table" ? ".report-tagcards" : ".report-areagrid .report-area";
              await setCombo(browser, level, measure, mode, heading, content);
              if (mode === "area") await until(browser, chartsFitted(), "charts never fitted");
              const seen = await subtitleLayout(browser, content);
              const where = width + "x" + height + " " + level + " " + measure + "/" + mode +
                (filtered ? " filtered" : "");
              assert.ok(seen, where + ": no subtitle");
              assert.ok(seen.lines >= 1 && seen.lines <= 2,
                where + " wraps to " + seen.lines + " rows: " + seen.text);
              assert.notEqual(seen.overflowX, "hidden", where + " hides horizontal overflow");
              assert.notEqual(seen.overflowY, "hidden", where + " hides vertical overflow");
              assert.notEqual(seen.whiteSpace, "nowrap", where + " forbids wrapping");
              assert.ok(seen.scrollWidth <= seen.clientWidth + 1,
                where + " subtitle overflows horizontally");
              assert.ok(seen.scrollHeight <= seen.clientHeight + 2,
                where + " subtitle overflows its reserved two rows");
              assert.ok(Math.abs(seen.height - seen.lineHeight * 2) <= 0.6,
                where + " does not reserve two rows: " + seen.height + " vs " + seen.lineHeight * 2);
              // Header controls stay top-right, clear of title, subtitle and
              // chooser, and the page never gains sideways scroll.
              assert.ok(Math.abs(seen.controls.top - seen.heading.top) <= 1,
                where + ": switches are not top-aligned with the title");
              assert.ok(Math.abs(seen.controls.right - seen.sectionRight) <= 2,
                where + ": switches are not right-aligned with the content");
              assert.ok(seen.controls.left >= seen.heading.right - 1, where + ": switches overlap the title");
              assert.equal(seen.titleOverlap, false, where + ": controls overlap title");
              assert.equal(seen.subOverlap, false, where + ": controls overlap subtitle");
              assert.equal(seen.chooserOverlap, false, where + ": controls overlap chooser");
              assert.ok(seen.chooser.top >= Math.max(seen.heading.bottom, seen.controls.bottom) - 1,
                where + ": chooser is not below the header");
              assert.ok(seen.contentTop >= seen.chooser.bottom - 1 &&
                seen.contentTop >= seen.controls.bottom - 1,
                where + ": content is not below the header and chooser");
              assert.ok(seen.docScrollWidth <= seen.docClientWidth + 1,
                where + ": the page gained horizontal overflow (" +
                seen.docScrollWidth + " > " + seen.docClientWidth + ")");
            }
          }
        }
      }
    }
  } finally {
    await browser.kill();
  }
});
