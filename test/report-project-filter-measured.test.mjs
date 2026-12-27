/*
 * The By project view's shared Keys and Tags chooser measured in a browser:
 * the chooser and controls share one bar as By tag draws them, the chip rules
 * and stored selection are shared with By tag, the filtered table and stacked
 * area chart cover only the matching Projects with whole-plan denominators,
 * the two clear states draw no table or chart, and the subtitle and content
 * tops stay still across filtering and every measure/mode toggle.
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

const tempDir = scratch("report-project-filter-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

/*
 * January 2026 at 100% availability offers 22 FTE-days. Atlas is on it at 100%
 * (22 days) with api:Solar, skill:Backend and the keyless Review; Borealis at
 * 50% (11 days) with api:Lunar and skill:Backend; Solo at 25% (5.5 days) with
 * no tag. The plan total is 38.5 and its utilisation 175%.
 */
function fixturePlan() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: ["api:Solar", "skill:Backend", "Review"], notes: "" },
      { id: "borealis", name: "Borealis", colour: 1, tags: ["api:Lunar", "skill:Backend"], notes: "" },
      { id: "solo", name: "Solo", colour: 2, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a-atlas", projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [], note: "" },
      { id: "a-borealis", projectId: "borealis", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 50, tags: [], note: "" },
      { id: "a-solo", projectId: "solo", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 25, tags: [], note: "" }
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
  return {
    base: "http://127.0.0.1:" + server.address().port,
    planFile: planFile,
    configFile: configFile
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitNode(check, failure, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await check()) return;
    } catch (_) { /* not there yet */ }
    await sleep(100);
  }
  throw new Error(failure);
}

function chartsFitted() {
  return `(function () {
    var hosts = [].slice.call(document.querySelectorAll('.report-area__plot'));
    if (hosts.length === 0) return false;
    return hosts.every(function (h) {
      var svg = h.querySelector('.report-area__chart');
      if (!svg) return false;
      var w = Math.round(h.clientWidth);
      return w > 0 && Number(svg.getAttribute('width')) === w;
    });
  })()`;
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

async function clickChipByText(browser, row, text) {
  const clicked = await browser.evaluate(`(function () {
    var chips = [].slice.call(document.querySelectorAll(${JSON.stringify(row)} + " .report-tag--choice"));
    var chip = chips.find(function (c) { return c.textContent.trim() === ${JSON.stringify(text)}; });
    if (!chip) return false;
    chip.click();
    return true;
  })()`);
  assert.equal(clicked, true, "no chip " + text + " in " + row);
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

async function hoverReadout(browser, value) {
  const point = await browser.evaluate(`(function () {
    var svg = document.querySelector('.report-area__chart');
    svg.scrollIntoView({ block: 'center' });
    var r = svg.getBoundingClientRect();
    var vb = svg.viewBox.baseVal;
    var top = 12;
    var plotH = vb.height - 12 - 30;
    var max = 0;
    [].slice.call(svg.querySelectorAll('.report-chart__tick')).forEach(function (t) {
      var text = t.textContent.trim();
      var n = parseFloat(text);
      if (!isNaN(n)) max = Math.max(max, /%$/.test(text) ? n / 100 : n);
    });
    var x = 42 + (vb.width - 42 - 10) / 2;
    var y = top + plotH - (${value} / max) * plotH;
    return {
      x: r.left + (x / vb.width) * r.width,
      y: r.top + (y / vb.height) * r.height
    };
  })()`);
  await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none" });
  await until(browser, "document.querySelector('.report-area__chart').classList.contains('is-reading')",
    "hovering the filtered project chart never drew the ruler");
  return browser.evaluate(`(function () {
    return {
      words: document.querySelector('.report-area__chart .report-chart__readout-text').textContent,
      live: document.querySelector('.report-area__body [role="status"]').textContent
    };
  })()`);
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
        return { text: c.textContent.trim(), state: c.getAttribute('data-state'), pressed: c.getAttribute('aria-pressed') };
      });
    }
    return { keys: read('.report-tags--keys'), tags: read('.report-tags--tags') };
  })()`);
}

async function projectTable(browser) {
  return browser.evaluate(`(function () {
    var table = document.querySelector('.report-projectcard .report-table');
    if (!table) return null;
    return {
      heads: [].slice.call(table.querySelectorAll('thead th')).map(function (th) { return th.textContent; }),
      rows: [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
        return {
          cells: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; }),
          over: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.classList.contains('is-over'); })
        };
      })
    };
  })()`);
}

// The subtitle's rendered rows, its reserved height, and the top of the first
// content below the chooser bar, so filtering and switching measure or mode can
// be checked for movement.
async function layout(browser, contentSelector) {
  return browser.evaluate(`(function () {
    var sub = document.querySelector('.report__sub');
    var heading = document.querySelector('.report__heading');
    var content = document.querySelector(${JSON.stringify(contentSelector)});
    if (!sub || !heading) return null;
    var range = document.createRange();
    range.selectNodeContents(sub);
    var tops = [];
    [].slice.call(range.getClientRects()).forEach(function (r) {
      if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) {
        tops.push(r.top);
      }
    });
    var cs = getComputedStyle(sub);
    return {
      heading: heading.textContent.trim(),
      headingTop: heading.getBoundingClientRect().top,
      text: sub.textContent,
      lines: tops.length,
      top: sub.getBoundingClientRect().top,
      height: sub.getBoundingClientRect().height,
      lineHeight: parseFloat(cs.lineHeight),
      scrollHeight: sub.scrollHeight,
      clientHeight: sub.clientHeight,
      contentTop: content ? content.getBoundingClientRect().top : null
    };
  })()`);
}

async function waitTableRows(browser, names) {
  await until(browser, `(function () {
    var table = document.querySelector('.report-projectcard .report-table');
    if (!table) return false;
    var names = [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
      return tr.querySelector('td').textContent;
    });
    return names.join(',') === ${JSON.stringify(names.join(","))};
  })()`, "the project table never showed rows " + names.join(","));
}

test("the By project chooser matches By tag and shares its stored selection", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-projectcard", "/report.html");

    const initial = await browser.evaluate(`(function () {
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      }
      var bar = document.querySelector('.report-tagbar');
      var head = document.querySelector('.report-taghead');
      var rows = [].slice.call(document.querySelectorAll('.report-taghead__row'));
      var controls = document.querySelector('.report-tagcontrols');
      var groups = [].slice.call(document.querySelectorAll('.report-mode'));
      var heading = document.querySelector('.report__heading');
      var sub = document.querySelector('.report__sub');
      var content = document.querySelector('.report-projecttable');
      return {
        rows: rows.map(function (r) { return r.querySelector('.report-taghead__label').textContent.trim(); }),
        keys: [].slice.call(document.querySelectorAll('.report-tags--keys .report-tag--choice')).map(function (c) {
          return c.textContent.trim();
        }),
        tags: [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice')).map(function (c) {
          return c.textContent.trim();
        }),
        chipFont: getComputedStyle(document.querySelector('.report-tag')).fontSize,
        modeFont: getComputedStyle(document.querySelector('.report-mode__btn')).fontSize,
        measureLabels: [].slice.call(groups[0].querySelectorAll('.report-mode__btn')).map(function (b) { return b.textContent.trim(); }),
        modeLabels: [].slice.call(groups[1].querySelectorAll('.report-mode__btn')).map(function (b) { return b.textContent.trim(); }),
        groupCount: groups.length,
        bar: rect(bar),
        head: rect(head),
        tagsRow: rect(rows[rows.length - 1]),
        measure: rect(groups[0]),
        mode: rect(groups[1]),
        controls: rect(controls),
        heading: rect(heading),
        sub: rect(sub),
        barHasControls: bar.contains(controls),
        contentTop: content ? rect(content).top : null,
        contentRight: content ? rect(content).right : null
      };
    })()`);
    assert.deepEqual(initial.rows, ["Keys", "Tags"]);
    assert.deepEqual(initial.keys, ["All", "api", "skill"]);
    assert.deepEqual(initial.tags, ["All", "api:Lunar", "api:Solar", "Review", "skill:Backend"]);
    assert.deepEqual(initial.measureLabels, ["FTE-days", "Allocation", "Cost"]);
    assert.deepEqual(initial.modeLabels, ["Table", "Area"]);
    assert.equal(initial.groupCount, 2, "By project draws a third switch beside measure and Table/Area");
    assert.equal(initial.chipFont, initial.modeFont, "the switches are not the chip row's type");
    assert.ok(initial.measure.right <= initial.mode.left - 1, "measure is not left of Table/Area");
    // The switches sit top-right in the view header, top-aligned with the view
    // title and right-aligned with the table content below; the chooser keeps
    // its own full-width row beneath the header.
    assert.equal(initial.barHasControls, false, "the switches still sit in the chooser bar");
    assert.ok(Math.abs(initial.controls.top - initial.heading.top) <= 1,
      "the switches are not top-aligned with the view title");
    assert.ok(Math.abs(initial.controls.right - initial.contentRight) <= 2,
      "the control group is not right-aligned with the table content");
    assert.ok(initial.head.right <= initial.controls.right + 1);
    assert.ok(initial.controls.left >= initial.heading.right - 1, "the switches overlap the title");
    assert.ok(initial.controls.top <= initial.sub.bottom, "the switches are not in the header above the subtitle");
    assert.ok(Math.abs(initial.head.left - initial.bar.left) <= 1 &&
      Math.abs(initial.head.right - initial.bar.right) <= 1,
      "the chooser does not take the full width below the header");
    assert.ok(initial.head.top >= Math.max(initial.heading.bottom, initial.controls.bottom) - 1,
      "the chooser is not below the header");
    assert.ok(initial.contentTop >= initial.head.bottom, "the content sits above the chooser");

    const initialStates = await chipStates(browser);
    initialStates.keys.concat(initialStates.tags).forEach((chip) => {
      assert.equal(chip.state, "on", chip.text + " did not start selected");
      assert.equal(chip.pressed, "true", chip.text + " did not announce selected");
    });

    // One tag's chip toggles its own tags alone: api:Solar off keeps every
    // other tag on, leaves the api key partly off, and narrows the rows to the
    // Projects carrying a selected tag, dropping untagged Solo.
    await clickChipByText(browser, ".report-tags--tags", "api:Solar");
    await waitTableRows(browser, ["Atlas", "Borealis", "Total"]);
    const oneOff = await chipStates(browser);
    const tagState = (states, text) => states.tags.find((chip) => chip.text === text).state;
    const keyState = (states, text) => states.keys.find((chip) => chip.text === text).state;
    assert.equal(tagState(oneOff, "api:Solar"), "off");
    ["api:Lunar", "Review", "skill:Backend"].forEach((tag) => assert.equal(tagState(oneOff, tag), "on", tag));
    assert.equal(keyState(oneOff, "api"), "off", "a partly selected key read as selected");
    assert.equal(keyState(oneOff, "skill"), "on");
    assert.equal(keyState(oneOff, "All"), "off");
    assert.equal(tagState(oneOff, "All"), "off");
    const oneOffTable = await projectTable(browser);
    assert.deepEqual(oneOffTable.heads, ["Project", "Jan", "Total", "Of plan"]);
    assert.deepEqual(oneOffTable.rows.map((r) => r.cells), [
      ["Atlas", "22.0", "22.0", "57%"],
      ["Borealis", "11.0", "11.0", "29%"],
      ["Total", "33.0", "33.0", "86%"]
    ]);
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && raw.tagSplit.off && raw.tagSplit.off.join(",") === "api:Solar";
    }, "the project chooser did not store the shared off list");

    // The same chip states in By tag: one stored choice, read the same way.
    await clickNav(browser, "By tag");
    await until(browser, "!!document.querySelector('.report-tagcards')", "By tag never drew");
    const byTagStates = await chipStates(browser);
    assert.deepEqual(byTagStates, oneOff, "By tag and By project do not show the same selection");
    // And a tick in By tag changes By project's chips and rows in turn.
    await clickChipByText(browser, ".report-tags--tags", "Review");
    await waitNode(async () => {
      const raw = JSON.parse(fs.readFileSync(app.planFile, "utf8"));
      return raw.tagSplit && raw.tagSplit.off && raw.tagSplit.off.slice().sort().join(",") === "Review,api:Solar";
    }, "By tag did not update the shared off list");
    await clickNav(browser, "By project");
    await until(browser, "!!document.querySelector('.report-projectcard')", "By project never returned");
    await waitChip(browser, ".report-tags--tags", "Review", "off");
    const afterByTag = await chipStates(browser);
    assert.equal(tagState(afterByTag, "Review"), "off");
    assert.equal(tagState(afterByTag, "skill:Backend"), "on");
    assert.equal(keyState(afterByTag, "api"), "off");
    assert.equal(keyState(afterByTag, "skill"), "on");
    await waitTableRows(browser, ["Atlas", "Borealis", "Total"]);

    // A key's chip ticks or clears all of its own tags and nothing else: from
    // a partly selected api, one press turns both api tags back on and leaves
    // keyless Review off.
    await clickChipByText(browser, ".report-tags--keys", "api");
    await until(browser, `(function () {
      var chip = [].slice.call(document.querySelectorAll('.report-tags--tags .report-tag--choice')).find(function (c) {
        return c.textContent.trim() === 'api:Solar';
      });
      return !!chip && chip.getAttribute('data-state') === 'on';
    })()`, "the api key chip never turned both api tags back on");
    const apiOn = await chipStates(browser);
    assert.equal(tagState(apiOn, "api:Lunar"), "on");
    assert.equal(tagState(apiOn, "api:Solar"), "on");
    assert.equal(tagState(apiOn, "Review"), "off");
    assert.equal(keyState(apiOn, "api"), "on");
    assert.equal(keyState(apiOn, "All"), "on");
    // Ticking Review back leaves every offered tag selected, so the filter is
    // inactive and the untagged Project is shown again.
    await clickChipByText(browser, ".report-tags--tags", "Review");
    await waitTableRows(browser, ["Atlas", "Borealis", "Solo", "Total"]);
    const allOn = await chipStates(browser);
    allOn.keys.concat(allOn.tags).forEach((chip) => assert.equal(chip.state, "on", chip.text));

    // The Keys row's All clears every keyed tag and leaves the keyless tag
    // exactly as it is, so Review alone keeps matching Atlas alone.
    await clickChipByText(browser, ".report-tags--keys", "All");
    await waitTableRows(browser, ["Atlas", "Total"]);
    const keysCleared = await chipStates(browser);
    assert.equal(tagState(keysCleared, "Review"), "on", "the Keys row's All cleared a keyless tag");
    ["api:Lunar", "api:Solar", "skill:Backend"].forEach((tag) => {
      assert.equal(tagState(keysCleared, tag), "off", tag + " stayed on");
    });
    assert.equal(keyState(keysCleared, "All"), "off");
    assert.equal(tagState(keysCleared, "All"), "off");
    const reviewOnly = await projectTable(browser);
    assert.deepEqual(reviewOnly.rows.map((r) => r.cells), [
      ["Atlas", "22.0", "22.0", "57%"],
      ["Total", "22.0", "22.0", "57%"]
    ]);
    // Pressing it again turns every keyed tag back on and leaves Review on.
    await clickChipByText(browser, ".report-tags--keys", "All");
    await waitTableRows(browser, ["Atlas", "Borealis", "Solo", "Total"]);

    // The Tags row's All clears every tag including keyless ones, which is the
    // none-selected clear state; no table or area draws fake rows and the
    // chooser and controls stay on screen.
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      var notes = [].slice.call(document.querySelectorAll('.report__note'));
      return notes.some(function (n) {
        return n.textContent === 'Nothing is selected yet - tick the tags the projects should match.';
      });
    })()`, "clearing every tag never drew the By project none-selected state");
    const emptyTable = await browser.evaluate(`(function () {
      var states = [].slice.call(document.querySelectorAll('.report-tag--choice')).map(function (c) {
        return c.getAttribute('data-state');
      });
      return {
        table: document.querySelectorAll('.report-projecttable').length,
        area: document.querySelectorAll('.report-area').length,
        chooser: document.querySelectorAll('.report-taghead').length,
        controls: document.querySelectorAll('.report-tagcontrols').length,
        allOff: states.every(function (s) { return s === 'off'; })
      };
    })()`);
    assert.equal(emptyTable.table, 0, "a project table still drew with nothing selected");
    assert.equal(emptyTable.area, 0, "a project area chart still drew with nothing selected");
    assert.equal(emptyTable.chooser, 1, "the chooser disappeared with nothing selected");
    assert.equal(emptyTable.controls, 1, "the controls disappeared with nothing selected");
    assert.equal(emptyTable.allOff, true, "a chip still read selected with nothing ticked");
    await clickControl(browser, "data-mode", "area");
    await until(browser, `(function () {
      var area = [].slice.call(document.querySelectorAll('.report-mode__btn[data-mode]')).find(function (b) {
        return b.getAttribute('aria-pressed') === 'true';
      });
      return !!area && area.getAttribute('data-mode') === 'area' && document.querySelectorAll('.report-area').length === 0 &&
        document.querySelectorAll('.report-projecttable').length === 0;
    })()`, "Area mode drew a chart in the none-selected state");
    // Back in Table mode, pressing Tags All from nothing ticked turns the
    // whole offering back on.
    await clickControl(browser, "data-mode", "table");
    await until(browser, "document.querySelectorAll('.report-projecttable').length === 0",
      "Table mode drew a table in the none-selected state");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await waitTableRows(browser, ["Atlas", "Borealis", "Solo", "Total"]);

    // At a narrow width the chooser and controls wrap inside the same bar
    // without overlapping, as By tag's do, and the content stays below both.
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 520, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, `(function () {
      var head = document.querySelector('.report-taghead');
      var controls = document.querySelector('.report-tagcontrols');
      return !!head && !!controls && head.getBoundingClientRect().width > 0 &&
        controls.getBoundingClientRect().width > 0;
    })()`, "the narrow chooser bar never laid out");
    const narrowBar = await browser.evaluate(`(function () {
      function rect(el) { var r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }
      var bar = document.querySelector('.report-tagbar');
      var head = document.querySelector('.report-taghead');
      var controls = document.querySelector('.report-tagcontrols');
      var heading = document.querySelector('.report__heading');
      var sub = document.querySelector('.report__sub');
      var content = document.querySelector('.report-projecttable');
      function overlaps(a, b) {
        return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      }
      return {
        titleOverlap: overlaps(rect(heading), rect(controls)),
        subOverlap: overlaps(rect(sub), rect(controls)),
        chooserOverlap: overlaps(rect(head), rect(controls)),
        headInside: rect(head).right <= rect(bar).right + 1 && rect(head).left >= rect(bar).left - 1,
        controlsInside: rect(controls).left >= rect(heading).left - 1 &&
          rect(controls).right <= document.querySelector('.report__section').getBoundingClientRect().right + 1,
        contentBelow: rect(content).top >= Math.max(rect(head).bottom, rect(controls).bottom, rect(sub).bottom)
      };
    })()`);
    assert.equal(narrowBar.titleOverlap, false, "the switches overlap the title at a narrow width");
    assert.equal(narrowBar.subOverlap, false, "the switches overlap the subtitle at a narrow width");
    assert.equal(narrowBar.chooserOverlap, false, "the switches overlap the chooser at a narrow width");
    assert.equal(narrowBar.headInside, true);
    assert.equal(narrowBar.controlsInside, true);
    assert.equal(narrowBar.contentBelow, true, "the narrow content sits under the header and chooser");
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  } finally {
    await browser.kill();
  }
});

test("filtered By project tables and area chart keep matching totals and still tops", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-projectcard", "/report.html");

    async function combo(measure, mode, contentSelector) {
      await clickControl(browser, "data-measure", measure);
      await clickControl(browser, "data-mode", mode);
      const heading = (measure === "fte" ? "FTE-days " : "Allocation ") + "by project";
      await until(browser, `(function () {
        var h = document.querySelector('.report__heading');
        return !!h && h.textContent.trim() === ${JSON.stringify(heading)} &&
          !!document.querySelector(${JSON.stringify(contentSelector)});
      })()`, heading + " " + mode + " never drew");
      if (mode === "area") await until(browser, chartsFitted(), "the project area chart never fitted its card width");
      const measured = await layout(browser, contentSelector);
      return { measure, mode, selector: contentSelector, layout: measured };
    }

    /* --- all ticked: every delivery project, untagged Solo included -------- */
    const initialTable = await projectTable(browser);
    assert.deepEqual(initialTable.rows.map((r) => r.cells), [
      ["Atlas", "22.0", "22.0", "57%"],
      ["Borealis", "11.0", "11.0", "29%"],
      ["Solo", "5.5", "5.5", "14%"],
      ["Total", "38.5", "38.5", "100%"]
    ]);

    const measured = [];
    measured.push(await combo("fte", "table", ".report-projecttable"));
    measured.push(await combo("fte", "area", ".report-area"));
    measured.push(await combo("allocation", "table", ".report-projecttable"));
    measured.push(await combo("allocation", "area", ".report-area"));
    const initialFteArea = await browser.evaluate(`(function () {
      var card = document.querySelector('.report-area');
      var svg = card.querySelector('.report-area__chart');
      svg.focus();
      var words = svg.querySelector('.report-chart__readout-text').textContent;
      svg.blur();
      return {
        legend: [].slice.call(card.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
        readout: words
      };
    })()`);
    assert.deepEqual(initialFteArea.legend, ["Atlas", "Borealis", "Solo"]);

    /* --- filter to skill:Backend and Review: Solo drops out ---------------- */
    await combo("fte", "table", ".report-projecttable");
    await clickChipByText(browser, ".report-tags--keys", "api");
    await waitTableRows(browser, ["Atlas", "Borealis", "Total"]);
    // Clear the filter back to every tag selected first? The click above is
    // from all-on to api-off, which leaves skill:Backend and Review on. Untagged
    // Solo is no longer shown and the rows cover the two matching Projects.
    const filteredFte = await projectTable(browser);
    assert.deepEqual(filteredFte.rows.map((r) => r.cells), [
      ["Atlas", "22.0", "22.0", "57%"],
      ["Borealis", "11.0", "11.0", "29%"],
      ["Total", "33.0", "33.0", "86%"]
    ]);
    let sub = (await layout(browser, ".report-projecttable")).text;
    assert.match(sub, /One row per matching project/);
    assert.match(sub, /of the plan's total FTE-days/);

    const filtered = [];
    filtered.push(await combo("fte", "table", ".report-projecttable"));
    filtered.push(await combo("fte", "area", ".report-area"));
    filtered.push(await combo("allocation", "table", ".report-projecttable"));
    filtered.push(await combo("allocation", "area", ".report-area"));

    // Table under Allocation: rows keep whole-plan shares of offered capacity,
    // so the Total row is the matching 150%, marked over 100%, with Of plan the
    // matching 86% of the whole plan's days.
    await combo("allocation", "table", ".report-projecttable");
    const allocTable = await browser.evaluate(`(function () {
      var table = document.querySelector('.report-projectcard .report-table');
      return [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
        return {
          cells: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; }),
          over: [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.classList.contains('is-over'); })
        };
      });
    })()`);
    assert.deepEqual(allocTable.map((r) => r.cells), [
      ["Atlas", "100%", "100%", "57%"],
      ["Borealis", "50%", "50%", "29%"],
      ["Total", "150%", "150%", "86%"]
    ]);
    assert.equal(allocTable[2].over[1], true, "the matching 150% bucket share is not marked over-allocated");
    assert.equal(allocTable[2].over[2], true, "the matching 150% total share is not marked over-allocated");
    assert.equal(allocTable[2].over[3], false, "Of plan is never marked over-allocated");
    sub = (await layout(browser, ".report-projecttable")).text;
    assert.match(sub, /One row per matching project/);
    assert.match(sub, /over-allocation/);

    // Area mode under both measures stacks the matching bands in table order,
    // and its ruler states the matching total or matching share, naming only
    // matching Projects.
    await combo("allocation", "area", ".report-area");
    const allocHover = await hoverReadout(browser, 0.1);
    const allocArea = await browser.evaluate(`(function () {
      var card = document.querySelector('.report-area');
      return {
        sub: document.querySelector('.report__sub').textContent,
        head: card.querySelector('.report-card__head').textContent.trim(),
        legend: [].slice.call(card.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
        bands: card.querySelectorAll('.report-area__band').length,
        fills: [].slice.call(card.querySelectorAll('.report-area__band')).map(function (p) { return p.style.fill; }),
        text: card.textContent
      };
    })()`);
    assert.deepEqual(allocArea.legend, ["Atlas", "Borealis"], "the Allocation area legend names a non-matching Project");
    assert.equal(allocArea.bands, 2);
    assert.deepEqual(allocArea.fills, ["var(--proj-0)", "var(--proj-1)"]);
    assert.equal(allocArea.head, "Projects");
    assert.match(allocHover.words, /^Jan: 150% · Atlas 100%$/);
    assert.equal(allocHover.live, allocHover.words);
    assert.equal(/Solo|Borealis/.test(allocHover.words), false, "the filtered Allocation ruler named a non-hovered Project");
    assert.equal(/Solo/.test(allocArea.text), false, "the filtered Allocation chart still names Solo");
    assert.match(allocArea.sub, /matching projects/);
    assert.match(allocArea.sub, /the matching projects' share of offered capacity/);
    assert.match(allocArea.sub, /no capacity/);
    assert.doesNotMatch(allocArea.sub, /\brows?\b|\bcolumns?\b|Of plan|\bTotal\b/);

    await combo("fte", "area", ".report-area");
    const fteHover = await hoverReadout(browser, 5);
    const fteArea = await browser.evaluate(`(function () {
      var card = document.querySelector('.report-area');
      return {
        sub: document.querySelector('.report__sub').textContent,
        legend: [].slice.call(card.querySelectorAll('.report-area__legend-item')).map(function (i) { return i.textContent.trim(); }),
        bands: card.querySelectorAll('.report-area__band').length,
        text: card.textContent
      };
    })()`);
    assert.deepEqual(fteArea.legend, ["Atlas", "Borealis"]);
    assert.equal(fteArea.bands, 2);
    assert.equal(fteHover.words, "Jan: 33.0 FTE-days · Atlas 22.0");
    assert.equal(fteHover.live, fteHover.words);
    assert.equal(/Solo|Borealis/.test(fteHover.words), false, "the filtered FTE-days ruler named a non-hovered Project");
    assert.equal(/Solo/.test(fteArea.text), false, "the filtered FTE-days chart still names Solo");
    assert.match(fteArea.sub, /matching projects/);
    assert.match(fteArea.sub, /the matching projects' total/);
    assert.doesNotMatch(fteArea.sub, /\brows?\b|\bcolumns?\b|Of plan|\bTotal\b/);

    // Every filtered and unfiltered combo at 1400px reserves the two-row
    // subtitle and keeps the same subtitle and content tops: filtering and
    // switching measure or mode never moves the table or plot.
    const all = measured.concat(filtered);
    all.forEach((row) => {
      const where = (row.measure + "/" + row.mode + " " + row.selector);
      assert.ok(row.layout.lines >= 1 && row.layout.lines <= 2, where + " wraps to " + row.layout.lines + " rows: " + row.layout.text);
      assert.ok(Math.abs(row.layout.height - row.layout.lineHeight * 2) <= 0.6,
        where + " does not reserve two rows: " + row.layout.height);
      assert.ok(row.layout.scrollHeight <= row.layout.clientHeight + 2, where + " overflows vertically");
    });
    const base = all[0].layout;
    all.forEach((row) => {
      assert.ok(Math.abs(row.layout.headingTop - base.headingTop) <= 0.5,
        row.measure + "/" + row.mode + " moved the heading top");
      assert.ok(Math.abs(row.layout.top - base.top) <= 0.5,
        row.measure + "/" + row.mode + " moved the subtitle top");
      assert.ok(Math.abs(row.layout.height - base.height) <= 0.5,
        row.measure + "/" + row.mode + " changed the subtitle height");
      assert.ok(Math.abs(row.layout.contentTop - base.contentTop) <= 0.5,
        row.measure + "/" + row.mode + " moved the first content top from " + base.contentTop + " to " + row.layout.contentTop);
    });

    // At 1280px the longer filtered subtitles still fit the reserved two rows
    // and every combo keeps the same tops.
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, chartsFitted(), "the filtered chart never refitted at 1280px");
    const narrowFiltered = [];
    narrowFiltered.push(await combo("fte", "table", ".report-projecttable"));
    narrowFiltered.push(await combo("fte", "area", ".report-area"));
    narrowFiltered.push(await combo("allocation", "table", ".report-projecttable"));
    narrowFiltered.push(await combo("allocation", "area", ".report-area"));
    narrowFiltered.forEach((row) => {
      const where = "1280px " + row.measure + "/" + row.mode;
      assert.ok(row.layout.lines >= 1 && row.layout.lines <= 2, where + " wraps to " + row.layout.lines + " rows: " + row.layout.text);
      assert.ok(row.layout.scrollHeight <= row.layout.clientHeight + 2, where + " overflows vertically");
      assert.ok(Math.abs(row.layout.height - row.layout.lineHeight * 2) <= 0.6, where + " does not reserve two rows");
    });
    const narrowBase = narrowFiltered[0].layout;
    narrowFiltered.forEach((row) => {
      assert.ok(Math.abs(row.layout.top - narrowBase.top) <= 0.5, row.measure + "/" + row.mode + " moved the 1280px subtitle top");
      assert.ok(Math.abs(row.layout.contentTop - narrowBase.contentTop) <= 0.5,
        row.measure + "/" + row.mode + " moved the 1280px content top");
    });
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(browser, chartsFitted(), "the filtered chart never refitted at 1400px");

    /* --- the two clear states --------------------------------------------- */
    // All ticked from the current filter, then Tags All clears everything: the
    // none-selected state draws no table or area in either mode.
    await combo("fte", "table", ".report-projecttable");
    const statesNow = await chipStates(browser);
    const tagsAll = statesNow.tags.find((c) => c.text === "All").state;
    if (tagsAll === "off") await clickChipByText(browser, ".report-tags--tags", "All");
    await waitTableRows(browser, ["Atlas", "Borealis", "Solo", "Total"]);
    await clickChipByText(browser, ".report-tags--tags", "All");
    await until(browser, `(function () {
      return [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
        return n.textContent === 'Nothing is selected yet - tick the tags the projects should match.';
      });
    })()`, "the none-selected state never drew");
    let cleared = await browser.evaluate(`(function () {
      return {
        table: document.querySelectorAll('.report-projecttable').length,
        area: document.querySelectorAll('.report-area').length,
        chooser: document.querySelectorAll('.report-taghead').length,
        controls: document.querySelectorAll('.report-tagcontrols').length
      };
    })()`);
    assert.equal(cleared.table, 0);
    assert.equal(cleared.area, 0);
    assert.equal(cleared.chooser, 1);
    assert.equal(cleared.controls, 1);
    await clickControl(browser, "data-mode", "area");
    await until(browser, `(function () {
      return document.querySelectorAll('.report-area').length === 0 &&
        document.querySelectorAll('.report-projecttable').length === 0 &&
        [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
          return n.textContent === 'Nothing is selected yet - tick the tags the projects should match.';
        });
    })()`, "Area mode drew content in the none-selected state");

    // Pressing Tags All from nothing restores every tag, then a Filter that
    // hides the only Project carrying the one tag ticked is the no-matches
    // clear state, in both modes.
    await clickControl(browser, "data-mode", "table");
    await clickChipByText(browser, ".report-tags--tags", "All");
    await waitTableRows(browser, ["Atlas", "Borealis", "Solo", "Total"]);
    await browser.evaluate(`(function () {
      var input = document.getElementById('filter-input');
      input.value = 'Atlas';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitTableRows(browser, ["Atlas", "Total"]);
    await clickChipByText(browser, ".report-tags--tags", "All");
    await clickChipByText(browser, ".report-tags--tags", "api:Lunar");
    await until(browser, `(function () {
      return [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
        return n.textContent === 'No projects match the selected tags.';
      });
    })()`, "the no-matches state never drew");
    const noMatchesText = await browser.evaluate(`(function () {
      var note = [].slice.call(document.querySelectorAll('.report__note')).find(function (n) {
        return n.textContent === 'No projects match the selected tags.';
      });
      return note ? note.textContent : null;
    })()`);
    assert.equal(noMatchesText, "No projects match the selected tags.");
    cleared = await browser.evaluate(`(function () {
      return {
        table: document.querySelectorAll('.report-projecttable').length,
        area: document.querySelectorAll('.report-area').length,
        chooser: document.querySelectorAll('.report-taghead').length,
        controls: document.querySelectorAll('.report-tagcontrols').length
      };
    })()`);
    assert.equal(cleared.table, 0, "a table drew when no selected tag matched the Filtered Projects");
    assert.equal(cleared.area, 0);
    assert.equal(cleared.chooser, 1);
    assert.equal(cleared.controls, 1);
    await clickControl(browser, "data-mode", "area");
    await until(browser, `document.querySelectorAll('.report-area').length === 0 &&
      [].slice.call(document.querySelectorAll('.report__note')).some(function (n) {
        return n.textContent === 'No projects match the selected tags.';
      })`, "Area mode drew a chart in the no-matches state");
    await clickControl(browser, "data-mode", "table");
    // Clearing the Filter brings Borealis, the one Project carrying api:Lunar,
    // back as the single matching row.
    await clickPage(browser, "#filter-clear");
    await waitTableRows(browser, ["Borealis", "Total"]);
    const restored = await browser.evaluate(`(function () {
      var table = document.querySelector('.report-projectcard .report-table');
      return [].slice.call(table.querySelectorAll('tbody tr')).map(function (tr) {
        return [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent; });
      });
    })()`);
    assert.deepEqual(restored, [
      ["Borealis", "11.0", "11.0", "29%"],
      ["Total", "11.0", "11.0", "29%"]
    ]);
  } finally {
    await browser.kill();
  }
});
