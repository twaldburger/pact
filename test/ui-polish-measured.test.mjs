/*
 * The 0.1.0 UI polish fixes measured in a browser:
 *   - an untouched Availability or Share Value survives a panel Save, and only
 *     a stepper edit snaps it;
 *   - a long panel title wraps clear of the close control;
 *   - an archived row keeps its state in its accessible name and visible badge
 *     at the 32px and 40px tight row heights;
 *   - colour swatches and chip-remove hit areas are at least 24x24 without
 *     growing the swatch's drawn square or the chip's height;
 *   - the rail shrinks at 375px so the People column is not clipped;
 *   - every palette slot's block label clears 4.5:1 at its rendered size;
 *   - every report table scrollport is a labelled keyboard region.
 *
 * The launch, the page and the waiting live in `test-support/browser.mjs`, so a
 * machine with no Chrome or Chromium skips, saying which piece is missing.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";
import { PALETTES, labelInkFor } from "../public/lib/palette.mjs";

const tempDir = scratch("ui-polish-browser");
const servers = [];
const browsers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));
after(() => Promise.all(browsers.map((kill) => kill())));

async function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) options.body = JSON.stringify(body);
  const res = await fetch(base + urlPath, options);
  const payload = await res.json().catch(() => null);
  assert.ok(res.status < 400, method + " " + urlPath + " answered " + res.status + ": " + JSON.stringify(payload));
  return payload;
}

async function startApp(plan, view, extraConfig) {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2) + "\n");
  if (view || extraConfig) {
    fs.writeFileSync(configFile, JSON.stringify(Object.assign({ view: view || {} }, extraConfig || {}), null, 2) + "\n");
  }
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

function settle(ms) {
  return new Promise((done) => setTimeout(done, ms || 150));
}

async function startBrowser() {
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);
  return browser;
}

function polishedPlan() {
  const plan = seedPlan();
  plan.step = 25;
  plan.people[0].availability = 33;
  plan.people[0].archived = true;
  plan.people[1].availability = 77;
  plan.assignments[1].share = 33;
  plan.projects[0].name =
    "A very long Project name with a Supercalifragilisticexpialidociousword that must wrap clear of the close";
  plan.projects[0].tags = ["alpha"];
  return plan;
}

function rgbParts(value) {
  const found = String(value).match(/rgba?\(([^)]+)\)/);
  assert.ok(found, "expected a computed rgb colour, got " + value);
  return found[1].split(",").slice(0, 3).map((n) => Number(n.trim()));
}

function luminance(rgb) {
  const parts = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function hexRgb(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

test("a panel Save keeps an untouched stepped value, and only stepping snaps it", { skip: SKIP }, async () => {
  const plan = polishedPlan();
  const app = await startApp(plan);
  const browser = await startBrowser();
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settle();
    const live = plan.people[1];
    const assignment = plan.assignments[1];

    // Person Availability: 77% under a 25% step is displayed as-is and saved as-is.
    await browser.evaluate("document.querySelector('.rowhead[data-person=\"" + live.id + "\"]').click()");
    await until(browser, "!!document.querySelector('.panel .stepper__value')", "the Person panel never opened");
    let value = await browser.evaluate("document.querySelector('.panel .stepper__value').textContent");
    assert.equal(value, "77%", "the untouched Availability was snapped on opening");
    await browser.evaluate("document.querySelector('.panel [data-save]').click()");
    await until(browser, "!document.querySelector('.panel')", "the Person panel never saved");
    let stored = await api(app.base, "GET", "/api/plan?archived=1");
    assert.equal(stored.people.find((p) => p.id === live.id).availability, 77,
      "saving the Person panel without touching Availability changed it");

    // One press steps and snaps it: 77 -> 100 under a 25% step.
    await browser.evaluate("document.querySelector('.rowhead[data-person=\"" + live.id + "\"]').click()");
    await until(browser, "!!document.querySelector('.panel .stepper__value')", "the Person panel never reopened");
    await browser.evaluate("document.querySelector('.panel .stepper__btn[aria-label=\"One step more\"]').click()");
    value = await browser.evaluate("document.querySelector('.panel .stepper__value').textContent");
    assert.equal(value, "100%", "a Press on the stepper did not snap to the step");
    await browser.evaluate("document.querySelector('.panel [data-save]').click()");
    await until(browser, "!document.querySelector('.panel')", "the stepped Person never saved");
    stored = await api(app.base, "GET", "/api/plan?archived=1");
    assert.equal(stored.people.find((p) => p.id === live.id).availability, 100);

    // Assignment Share: 33% survives Save untouched, then snaps to 50% on a press.
    await browser.evaluate("document.querySelector('.blk[data-assignment=\"" + assignment.id + "\"]').click()");
    await until(browser, "!!document.querySelector('.panel .stepper__value')", "the Assignment panel never opened");
    value = await browser.evaluate("document.querySelector('.panel .stepper__value').textContent");
    assert.equal(value, "33%", "the untouched Share was snapped on opening");
    await browser.evaluate("document.querySelector('.panel [data-save]').click()");
    await until(browser, "!document.querySelector('.panel')", "the Assignment panel never saved");
    stored = await api(app.base, "GET", "/api/plan?archived=1");
    assert.equal(stored.assignments.find((a) => a.id === assignment.id).share, 33,
      "saving the Assignment panel without touching Share changed it");

    await browser.evaluate("document.querySelector('.blk[data-assignment=\"" + assignment.id + "\"]').click()");
    await until(browser, "!!document.querySelector('.panel .stepper__value')", "the Assignment panel never reopened");
    await browser.evaluate("document.querySelector('.panel .stepper__btn[aria-label=\"One step more\"]').click()");
    value = await browser.evaluate("document.querySelector('.panel .stepper__value').textContent");
    assert.equal(value, "50%", "a press on the Share stepper did not snap to the step");
    await browser.evaluate("document.querySelector('.panel [data-save]').click()");
    await until(browser, "!document.querySelector('.panel')", "the stepped Assignment never saved");
    stored = await api(app.base, "GET", "/api/plan?archived=1");
    assert.equal(stored.assignments.find((a) => a.id === assignment.id).share, 50);
  } finally {
    await browser.kill();
  }
});

test("a long panel title wraps clear of the close control", { skip: SKIP }, async () => {
  const plan = polishedPlan();
  const app = await startApp(plan);
  const browser = await startBrowser();
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settle();
    const assignment = plan.assignments[1];
    await browser.evaluate("document.querySelector('.blk[data-assignment=\"" + assignment.id + "\"]').click()");
    await until(browser, "!!document.querySelector('.panel--edit .panel__title')", "the Assignment panel never opened");
    const measured = await browser.evaluate(`(function () {
      var panel = document.querySelector('.panel--edit');
      var title = panel.querySelector('.panel__title');
      var close = panel.querySelector('.panel__close');
      var pr = panel.getBoundingClientRect(), tr = title.getBoundingClientRect(), cr = close.getBoundingClientRect();
      function overlaps(a, b) {
        return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      }
      return {
        overlaps: overlaps(tr, cr),
        titleHeight: tr.height,
        titleRight: tr.right,
        closeLeft: cr.left,
        panelInside: tr.left >= pr.left - 0.5 && tr.right <= pr.right + 0.5 &&
          cr.right <= pr.right + 0.5
      };
    })()`);
    assert.equal(measured.overlaps, false, "the long panel title overlaps the close control");
    assert.ok(measured.titleHeight > 40, "the long title did not wrap onto more than one line");
    assert.equal(measured.panelInside, true, "the title or close control left the panel");
  } finally {
    await browser.kill();
  }
});

test("an archived row keeps its state in its name and visible badge at 32px and 40px", { skip: SKIP }, async () => {
  const plan = polishedPlan();
  const archived = plan.people[0];
  const app = await startApp(plan);
  const browser = await startBrowser();
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settle();
    await browser.evaluate("document.getElementById('option-archived').click()");
    await until(browser, "!!document.querySelector('.rowhead-wrap.is-archived')", "the archived row never drew");
    const measure = `(function () {
      var wrap = document.querySelector('.rowhead-wrap.is-archived');
      var head = wrap.querySelector('.rowhead');
      var badge = wrap.querySelector('.rowhead__badge');
      var actions = wrap.querySelector('.rowhead__actions');
      function rect(el) { var r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; }
      var wr = rect(wrap), br = rect(badge), ar = rect(actions);
      function overlaps(a, b) {
        return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      }
      return {
        tight: document.documentElement.classList.contains('is-tight-rows'),
        aria: head.getAttribute('aria-label'),
        display: getComputedStyle(badge).display,
        text: badge.textContent,
        badge: br,
        badgeInside: br.left >= wr.left - 0.5 && br.right <= wr.right + 0.5 &&
          br.top >= wr.top - 0.5 && br.bottom <= wr.bottom + 0.5,
        badgeOverActions: overlaps(br, ar),
        actions: ar,
        actionsInside: ar.top >= wr.top - 0.5 && ar.bottom <= wr.bottom + 0.5
      };
    })()`;

    await browser.evaluate("document.getElementById('row-decrease').click()");
    await until(browser, "document.documentElement.style.getPropertyValue('--row-h').trim() === '40px'",
      "the row height never reached 40px");
    const at40 = await browser.evaluate(measure);
    assert.equal(at40.tight, true, "40px is not a tight row");
    assert.match(at40.aria, /archived/i, "the 40px row's accessible name lost its archived state");
    assert.notEqual(at40.display, "none", "the 40px row hid its archived badge");
    assert.equal(at40.text, "Archived");
    assert.ok(at40.badge.width > 0 && at40.badge.height > 0, "the 40px archived badge has no visible box");
    assert.equal(at40.badgeInside, true, "the 40px badge fell outside its row");
    assert.equal(at40.badgeOverActions, false, "the 40px badge overlaps the Restore and Delete controls");
    assert.equal(at40.actionsInside, true, "the 40px archived controls fell outside their row");

    await browser.evaluate("document.getElementById('row-decrease').click()");
    await until(browser, "document.documentElement.style.getPropertyValue('--row-h').trim() === '32px'",
      "the row height never reached 32px");
    const at32 = await browser.evaluate(measure);
    assert.equal(at32.tight, true, "32px is not a tight row");
    assert.match(at32.aria, /archived/i, "the 32px row's accessible name lost its archived state");
    assert.notEqual(at32.display, "none", "the 32px row hid its archived badge");
    assert.ok(at32.badge.width > 0 && at32.badge.height > 0, "the 32px archived badge has no visible box");
    assert.equal(at32.badgeInside, true, "the 32px badge fell outside its row");
    assert.equal(at32.badgeOverActions, false, "the 32px badge overlaps the Restore and Delete controls");
    assert.equal(at32.actionsInside, true, "the 32px archived controls fell outside their row");
  } finally {
    await browser.kill();
  }
});

test("swatches and chip remove controls have 24px hit areas without growing the visual density", { skip: SKIP }, async () => {
  const plan = polishedPlan();
  const app = await startApp(plan);
  const browser = await startBrowser();
  try {
    await openApp(browser, app.base, 1280, 800, ".blk");
    await settle();
    const project = plan.projects[0];
    await browser.evaluate("document.querySelector('.stack__item[data-project=\"" + project.id + "\"]').click()");
    await until(browser, "!!document.querySelector('.panel .swatches')", "the Project panel never opened");
    await browser.evaluate(`(function () {
      var inp = document.querySelector('.panel .tags__input');
      inp.focus(); inp.value = 'newtag';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return true;
    })()`);
    await until(browser, "!!document.querySelector('.panel .chip__remove')", "the tag chip never drew");
    const measured = await browser.evaluate(`(function () {
      var swatches = [].slice.call(document.querySelectorAll('.panel .swatches button.swatch'));
      var chip = document.querySelector('.panel .chip');
      var remove = document.querySelector('.panel .chip__remove');
      function rect(el) { var r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; }
      var style = getComputedStyle(swatches[0]);
      var boxes = swatches.map(rect);
      var sw = boxes[0];
      var pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      return {
        swatch: sw,
        visualWidth: sw.width - pad,
        visualHeight: sw.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
        padded: sw.width === 24 && sw.height === 24 && style.backgroundClip === 'content-box',
        allSwatches: boxes.every(function (b) { return b.width >= 24 && b.height >= 24; }),
        noOverlap: boxes.every(function (b, i) { return i === 0 || b.left >= boxes[i - 1].right - 0.5; }),
        chip: rect(chip),
        remove: rect(remove)
      };
    })()`);
    assert.equal(measured.padded, true, "the swatch is not a 24px box with a clipped 16px fill");
    assert.ok(Math.abs(measured.visualWidth - 16) <= 0.5 && Math.abs(measured.visualHeight - 16) <= 0.5,
      "the drawn swatch square is " + measured.visualWidth + "x" + measured.visualHeight + ", not 16x16");
    assert.equal(measured.allSwatches, true, "a palette swatch is smaller than 24x24");
    assert.equal(measured.noOverlap, true, "palette swatch hit areas overlap");
    assert.ok(measured.remove.width >= 24 && measured.remove.height >= 24,
      "the chip remove hit area is " + measured.remove.width + "x" + measured.remove.height);
    assert.ok(measured.chip.height <= 24,
      "the chip grew to " + measured.chip.height + "px to fit the 24px remove hit area");
  } finally {
    await browser.kill();
  }
});

test("the rail shrinks at 375px so the People column is not clipped", { skip: SKIP }, async () => {
  const plan = polishedPlan();
  const app = await startApp(plan);
  const browser = await startBrowser();
  try {
    await openApp(browser, app.base, 375, 800, ".blk");
    await settle();
    const measured = await browser.evaluate(`(function () {
      var board = document.querySelector('.board');
      var stack = document.getElementById('stack');
      var scroller = document.getElementById('scroller');
      var corner = document.querySelector('.tl__corner');
      function rect(el) { var r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; }
      var sr = rect(scroller), cr = rect(corner), str = rect(stack);
      return {
        collapsed: board.classList.contains('is-collapsed'),
        stackWidth: str.width,
        scroller: sr,
        corner: cr,
        cornerInside: cr.left >= sr.left - 0.5 && cr.right <= sr.right + 0.5,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth
      };
    })()`);
    assert.equal(measured.collapsed, false, "the rail was not left open for this measurement");
    assert.ok(measured.stackWidth > 0, "the open rail collapsed to nothing instead of shrinking");
    assert.equal(measured.cornerInside, true,
      "the People column (" + measured.corner.width + "px) is clipped by the " + measured.scroller.width + "px timeline column");
    assert.ok(measured.pageOverflow <= 1, "the page overflows horizontally by " + measured.pageOverflow + "px");
  } finally {
    await browser.kill();
  }
});

test("every palette slot's block label clears 4.5:1 at its rendered size", { skip: SKIP }, async () => {
  const plan = seedPlan();
  plan.people = [];
  plan.projects = [];
  plan.assignments = [];
  for (let i = 0; i < 10; i++) {
    plan.people.push({ id: "p" + i, name: "Person " + i, availability: 100, tags: [], note: "" });
    plan.projects.push({ id: "pr" + i, name: "Slot " + i, colour: i, tags: [], notes: "" });
    plan.assignments.push({
      id: "a" + i, projectId: "pr" + i, personId: "p" + i,
      start: plan.range.start, end: plan.range.end, share: 100, tags: [], note: ""
    });
  }
  const app = await startApp(plan);
  const browser = await startBrowser();
  const read = `(function () {
    return [].slice.call(document.querySelectorAll('.blk[data-assignment]')).map(function (blk) {
      var tag = blk.querySelector('.blk__tag');
      var style = getComputedStyle(tag);
      return {
        id: blk.dataset.assignment,
        fill: getComputedStyle(blk).backgroundColor,
        ink: style.color,
        size: style.fontSize,
        weight: style.fontWeight,
        visible: style.visibility !== 'hidden' && tag.textContent.trim() !== ''
      };
    });
  })()`;
  try {
    await openApp(browser, app.base, 1280, 1000, ".blk");
    await settle();
    const set3 = await browser.evaluate(read);
    assert.equal(set3.length, 10, "the fixture did not draw ten palette slots");
    set3.forEach((row, i) => {
      assert.equal(row.visible, true, "Set3 slot " + i + " has no drawn label");
      assert.equal(row.size, "11px");
      assert.equal(row.weight, "500");
      const ratio = contrast(rgbParts(row.fill), rgbParts(row.ink));
      assert.ok(ratio >= 4.5, "Set3 slot " + i + " label contrast is " + ratio.toFixed(2));
    });

    await browser.evaluate("document.getElementById('options-btn').click()");
    await browser.evaluate("document.getElementById('option-palette').click()");
    await browser.evaluate("document.getElementById('palette-paired').click()");
    await until(browser, "document.documentElement.getAttribute('data-palette') === 'paired'",
      "the Paired palette never applied");
    const paired = await browser.evaluate(read);
    paired.forEach((row, i) => {
      assert.equal(row.visible, true, "Paired slot " + i + " has no drawn label");
      const ratio = contrast(rgbParts(row.fill), rgbParts(row.ink));
      assert.ok(ratio >= 4.5, "Paired slot " + i + " label contrast is " + ratio.toFixed(2));
    });

    // The pure rule agrees with what the browser drew for every slot.
    ["paired", "set3"].forEach((name) => {
      PALETTES[name].forEach((hex, slot) => {
        const ink = labelInkFor(hex);
        const ratio = contrast(hexRgb(hex), hexRgb(ink));
        assert.ok(ratio >= 4.5, name + " slot " + slot + " pure rule contrast is " + ratio.toFixed(2));
      });
    });
  } finally {
    await browser.kill();
  }
});

test("every report table scrollport is a labelled keyboard region", { skip: SKIP }, async () => {
  const plan = seedPlan();
  const app = await startApp(plan, { reportView: "by-project", reportZoom: "month" });
  const browser = await startBrowser();
  const SCOLLPORT = `(function (selector) {
    var el = document.querySelector(selector);
    if (!el) return null;
    el.focus();
    var style = getComputedStyle(el);
    return {
      tag: el.tagName,
      tabindex: el.getAttribute('tabindex'),
      role: el.getAttribute('role'),
      label: el.getAttribute('aria-label'),
      focused: document.activeElement === el,
      outlineStyle: style.outlineStyle,
      outlineWidth: parseFloat(style.outlineWidth),
      overflowX: style.overflowX
    };
  })`;
  const check = async (selector, when) => {
    await until(browser, "!!document.querySelector(" + JSON.stringify(selector) + ")",
      when + ": no scrollport " + selector);
    const tab = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 };
    await browser.send("Input.dispatchKeyEvent", Object.assign({ type: "keyDown" }, tab));
    await browser.send("Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, tab));
    const found = await browser.evaluate("(" + SCOLLPORT + ")(" + JSON.stringify(selector) + ")");
    assert.ok(found, when + ": " + selector + " missing");
    assert.equal(found.tag, "DIV");
    assert.equal(found.tabindex, "0", when + ": " + selector + " is not tabbable");
    assert.equal(found.role, "region", when + ": " + selector + " has no region role");
    assert.ok(found.label && found.label.trim(), when + ": " + selector + " has no accessible label");
    assert.equal(found.focused, true, when + ": " + selector + " did not take focus");
    assert.ok(found.outlineWidth >= 2 && found.outlineStyle !== "none",
      when + ": " + selector + " draws no focus ring");
  };
  const nav = async (label, selector) => {
    await browser.evaluate(`(function () {
      var item = [].slice.call(document.querySelectorAll('.report-nav__item')).find(function (entry) {
        return entry.querySelector('.stack__name').textContent.trim() === ${JSON.stringify(label)};
      });
      if (!item) return false;
      item.click();
      return true;
    })()`);
    await check(selector, label);
  };
  try {
    await openApp(browser, app.base, 900, 800, ".report", "/report.html");
    await settle();
    await check(".report-projecttable", "By project");

    await nav("By person", ".report-persontable");
    await nav("By tag", ".report-tagcards");
    await nav("Tag catalog", ".report-tablewrap--catalog");
    await browser.evaluate(`(function () {
      var btn = [].slice.call(document.querySelectorAll('.report-mode__btn')).find(function (b) {
        return b.textContent.trim() === 'By record';
      });
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    await check(".report-recordcards", "Tag catalog By record");
    await nav("Tag matrix", ".report-tablewrap--coverage");
  } finally {
    await browser.kill();
  }
});
