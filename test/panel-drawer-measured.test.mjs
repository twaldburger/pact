/*
 * The panel treatment measured in a browser: the settings drawer's inset, its
 * content height and cap, each panel's own width, the Help body's internal
 * scroll, the raised surface and 30% veil, anchored editors still opening
 * outside the drawer, and the Azure DevOps operations panel opening centred
 * over the grid at 46rem with its linked-items disclosure collapsed. It also
 * measures the Options menu beside an open app to prove the small popovers kept
 * their canvas surface and gained no panel shadow.
 *
 * Like test/ado-links-measured.test.mjs, this launches the Chrome or Chromium
 * already on PATH against a scratch profile it removes afterwards, and skips
 * with the reason when no browser or WebSocket client is available.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { tokenRunner, missingCliRunner } from "../test-support/azure-cli.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("panel-drawer-browser");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

function fixturePlan() {
  const plan = seedPlan();
  plan.ado = {
    organizationUrl: "https://dev.azure.com/example",
    project: "PACT",
    projectLevels: ["Epic"],
    assignmentLevels: ["Feature", "User Story"]
  };
  plan.milestones = [
    {
      id: "milestone-launch",
      name: "Launch",
      date: todayISO(),
      colour: 1,
      tags: [],
      notes: "",
      projectIds: []
    }
  ];
  return plan;
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  const store = createStore(planFile);
  // ADO settings loads the instance's types on open; a stub keeps that press
  // local and instantly refused, so the drawer still opens and measures.
  const fetchImpl = async () => ({
    status: 404,
    headers: { get: () => null },
    text: async () => "{}"
  });
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: fetchImpl,
    azRunner: tokenRunner(TOKEN),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, store: store, planFile: planFile };
}

const browsers = [];
after(() => Promise.all(browsers.map((kill) => kill())));

const MEASURE = `(function () {
  var p = document.querySelector('.panel');
  if (!p) return null;
  var layer = document.getElementById('panel-layer');
  var bar = document.querySelector('.topbar');
  var pr = p.getBoundingClientRect();
  var br = bar.getBoundingClientRect();
  var cs = getComputedStyle(p);
  var foot = p.querySelector('.panel__foot');
  var fr = foot ? foot.getBoundingClientRect() : null;
  var helpBody = p.querySelector('.help__body');
  return {
    title: (p.querySelector('.panel__title') || {}).textContent || '',
    drawer: p.classList.contains('panel--drawer'),
    centred: p.classList.contains('panel--centred'),
    inlineLeft: p.style.left,
    inlineTop: p.style.top,
    width: pr.width,
    height: pr.height,
    top: pr.top,
    left: pr.left,
    right: pr.right,
    bottom: pr.bottom,
    barBottom: br.bottom,
    leftGap: pr.left,
    rightViewportGap: document.body.getBoundingClientRect().right - pr.right,
    rightGap: document.body.getBoundingClientRect().right - pr.right,
    bottomGap: window.innerHeight - pr.bottom,
    maxHeight: cs.maxHeight,
    background: cs.backgroundColor,
    borderColor: cs.borderColor,
    boxShadow: cs.boxShadow,
    overflowY: cs.overflowY,
    layerBackground: getComputedStyle(layer).backgroundColor,
    scrollHeight: p.scrollHeight,
    clientHeight: p.clientHeight,
    foot: fr ? { top: fr.top, bottom: fr.bottom } : null,
    helpBody: helpBody ? {
      scrollHeight: helpBody.scrollHeight,
      clientHeight: helpBody.clientHeight,
      overflowY: getComputedStyle(helpBody).overflowY
    } : null
  };
})()`;

async function settle(browser) {
  await browser.evaluate("new Promise(function (resolve) { setTimeout(resolve, 260); })");
}

async function measure(browser) {
  await settle(browser);
  return browser.evaluate(MEASURE);
}

async function closePanel(browser) {
  await browser.evaluate("(function () { var c = document.querySelector('.panel__close'); if (c) c.click(); return true; })()");
  await until(browser, "!document.querySelector('.panel')", "the panel never closed");
}

async function openFromMenu(browser, id) {
  await browser.evaluate("document.getElementById('options-btn').click()");
  await browser.evaluate("document.getElementById('" + id + "').click()");
}

test("settings panels open in the inset content-height drawer at their own widths", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-A"));
  browsers.push(browser.kill);
  const W = 1280, H = 800;
  const INSET = 12;
  try {
    await openApp(browser, app.base, W, H, ".blk");
    await until(browser,
      "document.getElementById('ado-operations') && document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false' && !!document.getElementById('option-plan-file')",
      "the app chrome never became ready");
    // The bar wraps at 1280, so the cap comes from its rendered height, not a
    // fixed token.
    const BAR = await browser.evaluate("document.querySelector('.topbar').getBoundingClientRect().height");
    const CAP = H - BAR - 2 * INSET;

    /* --- Plan file: the short drawer sizes to its content ------------------ */
    await openFromMenu(browser, "option-plan-file");
    await until(browser, "!!document.querySelector('.panel--planfile.panel--drawer')",
      "the Plan file drawer never opened");
    const plan = await measure(browser);
    assert.equal(plan.title, "Plan file");
    assert.equal(plan.drawer, true);
    assert.equal(plan.width, 384, "Plan file is not its 24rem width");
    assert.equal(plan.inlineLeft, "", "the script positioned the drawer inline");
    assert.equal(plan.inlineTop, "", "the script positioned the drawer inline");
    assert.ok(Math.abs(plan.top - (plan.barBottom + INSET)) <= 1,
      "the drawer is not 12px below the top bar: top " + plan.top + ", bar bottom " + plan.barBottom);
    assert.ok(Math.abs(plan.rightGap - INSET) <= 1,
      "the drawer is not 12px from the right edge: gap " + plan.rightGap);
    assert.ok(Math.abs(parseFloat(plan.maxHeight) - CAP) <= 1,
      "the drawer cap is " + plan.maxHeight + ", not " + CAP + "px");
    assert.ok(plan.height < Number(plan.maxHeight.replace("px", "")) - 40,
      "the short Plan file drawer stretched to its cap: " + plan.height + "px");
    assert.ok(plan.bottomGap > INSET + 40,
      "the short Plan file drawer left only " + plan.bottomGap + "px below it");
    assert.ok(plan.scrollHeight <= plan.clientHeight + 1,
      "the short Plan file drawer scrolls internally");
    assert.ok(plan.foot, "the Plan file drawer has no footer");
    assert.ok(Math.abs(plan.bottom - plan.foot.bottom) <= 2,
      "the footer is not at the bottom of the content-height drawer");
    // The raised surface and the 30% veil measured on the real page.
    assert.equal(plan.background, "rgb(255, 255, 255)");
    assert.equal(plan.borderColor, "rgb(185, 196, 192)");
    assert.notEqual(plan.boxShadow, "none");
    assert.match(plan.boxShadow, /16px 40px -12px/);
    assert.match(plan.boxShadow, /2px 8px/);
    assert.match(plan.layerBackground, /0\.3\)/, "the veil is not 30% ink: " + plan.layerBackground);
    await closePanel(browser);

    /* --- Help: the wide two-pane drawer caps below the bar and scrolls its prose ---- */
    await openFromMenu(browser, "option-help");
    await until(browser,
      "document.querySelector('.panel--help.panel--drawer .help__body .md-h')",
      "the Help drawer never drew its document");
    // The Feature reference is the long page that scrolls its article beside
    // the persistent tree; choose it in the tree.
    await browser.evaluate(`(function () {
      var item = [].slice.call(document.querySelectorAll('.help__tree-item'))
        .filter(function (b) { return b.textContent === 'Feature reference'; })[0];
      item.click();
      return true;
    })()`);
    await until(browser, "!!document.querySelector('.help__body #help-pact-feature-reference')",
      "the Feature reference did not load from the Help tree");
    const help = await measure(browser);
    assert.equal(help.title, "Help");
    assert.equal(help.drawer, true);
    assert.equal(help.width, 960, "Help is not its 60rem width");
    assert.ok(Math.abs(help.top - (help.barBottom + INSET)) <= 1);
    assert.ok(Math.abs(help.rightGap - INSET) <= 1);
    assert.ok(Math.abs(parseFloat(help.maxHeight) - CAP) <= 1,
      "the Help cap is " + help.maxHeight + ", not " + CAP + "px");
    assert.ok(Math.abs(help.height - CAP) <= 1.5,
      "the long Help drawer is not capped at the available space: " + help.height + "px");
    assert.ok(Math.abs(help.bottomGap - INSET) <= 1.5,
      "the capped Help drawer does not stop at the bottom inset: " + help.bottomGap + "px");
    assert.equal(help.overflowY, "hidden", "the Help sheet itself scrolls instead of its body");
    assert.ok(Math.abs(help.scrollHeight - help.clientHeight) <= 1,
      "the Help sheet scrolls outside its body");
    assert.ok(help.helpBody, "the Help body is missing");
    assert.equal(help.helpBody.overflowY, "auto");
    assert.ok(help.helpBody.scrollHeight > help.helpBody.clientHeight + 20,
      "the Help prose does not scroll internally: " + help.helpBody.scrollHeight + " vs " + help.helpBody.clientHeight);
    await closePanel(browser);

    /* --- Every settings surface opens in the drawer at its own width ------- */
    const settings = [
      { name: "Sprints", menu: "option-sprints", wait: "!!document.querySelector('.panel--sprints.panel--drawer')", width: 480 },
      { name: "Holidays", menu: "option-holidays-panel", wait: "!!document.querySelector('.panel--holidays.panel--drawer')", width: 384 },
      { name: "Tags", menu: "option-tags", wait: "!!document.querySelector('.panel--tags.panel--drawer')", width: 416 },
      { name: "Milestones", menu: "option-milestones-panel", wait: "!!document.querySelector('.panel--milestones.panel--drawer .milestone-row')", width: 416 },
      { name: "Azure DevOps", menu: "option-ado", wait: "!!document.querySelector('.panel--ado.panel--drawer') && document.querySelector('.panel--ado .panel__title').textContent === 'Azure DevOps'", width: 384 }
    ];
    for (const one of settings) {
      await openFromMenu(browser, one.menu);
      await until(browser, one.wait, "the " + one.name + " drawer never opened");
      const m = await measure(browser);
      assert.equal(m.drawer, true, one.name + " did not open in the drawer");
      assert.equal(m.width, one.width, one.name + " changed width");
      assert.ok(Math.abs(m.top - (m.barBottom + INSET)) <= 1, one.name + " top is not 12px below the bar");
      assert.ok(Math.abs(m.rightGap - INSET) <= 1, one.name + " is not 12px from the right");
      assert.ok(m.bottomGap >= INSET - 1, one.name + " runs past the bottom inset");
      assert.ok(Math.abs(parseFloat(m.maxHeight) - CAP) <= 1,
        one.name + " cap is " + m.maxHeight + ", not " + CAP + "px");
      await closePanel(browser);
    }

    // The Milestones Add/Edit form shares the list's class and replaces it in
    // the same drawer, both on a row press and on Add milestone.
    await openFromMenu(browser, "option-milestones-panel");
    await until(browser, "!!document.querySelector('.panel--milestones.panel--drawer .milestone-row')",
      "the Milestones drawer never opened");
    await browser.evaluate("document.querySelector('.panel--milestones .milestone-row').click()");
    await until(browser, "document.querySelectorAll('.panel').length === 1 && document.querySelector('.panel--milestones .panel__title').textContent === 'Milestone'",
      "a milestone row did not replace the list with the editor");
    const edit = await measure(browser);
    assert.equal(edit.title, "Milestone");
    assert.equal(edit.drawer, true, "the Milestone editor is not in the drawer");
    assert.equal(edit.width, 416, "the Milestone editor is not its 26rem width");
    await browser.evaluate(`(function () {
      var b = [].slice.call(document.querySelectorAll('.panel--milestones .panel__foot button'))
        .filter(function (x) { return x.textContent === 'Cancel'; })[0];
      b.click();
      return true;
    })()`);
    await until(browser, "document.querySelector('.panel--milestones .panel__title').textContent === 'Milestones'",
      "Cancel did not return to the Milestones list");
    await browser.evaluate(`(function () {
      var b = [].slice.call(document.querySelectorAll('.panel--milestones .panel__foot button'))
        .filter(function (x) { return x.textContent === 'Add milestone'; })[0];
      b.click();
      return true;
    })()`);
    await until(browser, "document.querySelectorAll('.panel').length === 1 && document.querySelector('.panel--milestones .panel__title').textContent === 'Add milestone'",
      "Add milestone did not open the Add form in the same drawer");
    const add = await measure(browser);
    assert.equal(add.title, "Add milestone");
    assert.equal(add.drawer, true);
    assert.equal(add.width, 416);
    await closePanel(browser);

    // ADO operations opens from the bar's own button centred over the grid at
    // 46rem, below the bar with the drawer's inset and cap, and not in the drawer.
    await browser.evaluate("document.getElementById('ado-operations').click()");
    await until(browser, "!!document.querySelector('.panel--ado-ops.panel--centred')",
      "the centred ADO operations panel never opened");
    const ops = await measure(browser);
    assert.equal(ops.title, "Azure DevOps operations");
    assert.equal(ops.drawer, false, "ADO operations opened in the settings drawer");
    assert.equal(ops.centred, true, "ADO operations is not a centred panel");
    assert.equal(ops.width, 736, "ADO operations is not its 46rem width");
    assert.equal(ops.inlineLeft, "", "the script positioned the centred panel inline");
    assert.equal(ops.inlineTop, "", "the script positioned the centred panel inline");
    assert.ok(Math.abs(ops.top - (ops.barBottom + INSET)) <= 1,
      "the centred panel is not 12px below the top bar: top " + ops.top);
    assert.ok(Math.abs(ops.leftGap - ops.rightViewportGap) <= 1,
      "the centred panel is not horizontally centred: left " + ops.leftGap + ", right " + ops.rightViewportGap);
    assert.ok(ops.leftGap >= INSET - 1, "the centred panel runs past the left inset");
    assert.ok(ops.rightViewportGap >= INSET - 1, "the centred panel runs past the right inset");
    assert.ok(Math.abs(parseFloat(ops.maxHeight) - CAP) <= 1,
      "the operations cap is " + ops.maxHeight + ", not " + CAP + "px");
    assert.ok(ops.height < Number(ops.maxHeight.replace("px", "")) - 40,
      "the short operations panel stretched to its cap: " + ops.height + "px");
    assert.ok(ops.bottomGap > INSET + 40,
      "the short operations panel left only " + ops.bottomGap + "px below it");
    assert.ok(ops.scrollHeight <= ops.clientHeight + 1,
      "the short operations panel scrolls internally");
    assert.equal(ops.background, "rgb(255, 255, 255)");
    assert.equal(ops.borderColor, "rgb(185, 196, 192)");
    assert.notEqual(ops.boxShadow, "none");
    assert.match(ops.layerBackground, /0\.3\)/, "the veil is not 30% ink: " + ops.layerBackground);
    // The linked-items disclosure starts collapsed on every fresh open.
    const disclosure = await browser.evaluate(`(function () {
      var toggle = document.getElementById('ado-links-toggle');
      var body = document.querySelector('.ado__links-body');
      return {
        expanded: toggle ? toggle.getAttribute('aria-expanded') : null,
        bodyHidden: body ? body.hidden : null,
        summary: (document.getElementById('ado-link-count') || {}).textContent || '',
        quiet: (document.querySelector('.ado__links-quiet') || {}).textContent || '',
        badges: [].slice.call(document.querySelectorAll('.ado__links-badge')).map(function (b) { return b.textContent; })
      };
    })()`);
    assert.equal(disclosure.expanded, "false", "the linked-items section opened expanded");
    assert.equal(disclosure.bodyHidden, true, "the linked-items body is visible while collapsed");
    assert.equal(disclosure.summary, "Linked items (0)");
    assert.equal(disclosure.quiet, "");
    assert.deepEqual(disclosure.badges, []);
    await browser.evaluate("document.getElementById('ado-links-toggle').click()");
    await until(browser, "document.getElementById('ado-links-toggle').getAttribute('aria-expanded') === 'true' && document.querySelector('.ado__links-body').hidden === false",
      "the linked-items disclosure never expanded");
    await closePanel(browser);

    /* --- Anchored editors stay anchored and outside the drawer ------------- */
    const anchored = [
      { name: "Project", open: "document.querySelector('.stack__item[data-project]').click()", wait: "!!document.querySelector('.panel--edit')" },
      { name: "Assignment", open: "document.querySelector('.blk[data-assignment]').click()", wait: "!!document.querySelector('.panel--edit')" },
      { name: "Person", open: "document.querySelector('.rowhead').click()", wait: "!!document.querySelector('.panel--edit')" }
    ];
    for (const one of anchored) {
      await browser.evaluate(one.open);
      await until(browser, one.wait, "the " + one.name + " panel never opened");
      const m = await measure(browser);
      assert.equal(m.drawer, false, one.name + " opened in the drawer");
      assert.notEqual(m.inlineLeft, "", one.name + " was not anchored by the script");
      assert.notEqual(m.inlineTop, "", one.name + " was not anchored by the script");
      assert.ok(typeof m.left === "number" && m.left >= 0 && m.left + m.width <= W + 1,
        one.name + " is outside the viewport: left " + m.left + ", width " + m.width);
      await closePanel(browser);
    }

    /* --- Small menus keep their canvas surface and no shadow -------------- */
    await browser.evaluate("document.getElementById('options-btn').click()");
    await until(browser, "!document.getElementById('options-menu').hidden", "the Options menu never opened");
    const menu = await browser.evaluate(`(function () {
      var m = document.getElementById('options-menu');
      var cs = getComputedStyle(m);
      return { background: cs.backgroundColor, border: cs.borderColor, boxShadow: cs.boxShadow, position: cs.position };
    })()`);
    assert.equal(menu.background, "rgb(251, 251, 250)", "the Options menu lost its canvas surface");
    assert.equal(menu.border, "rgb(185, 196, 192)");
    assert.equal(menu.boxShadow, "none", "the Options menu gained a panel shadow");
    assert.equal(menu.position, "fixed", "the Options menu stopped being a fixed popover");
  } finally {
    await browser.kill();
  }
});

test("the settings drawer stays inside a 375px window with a classic scrollbar gutter", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-375"));
  try {
    await openApp(browser, app.base, 375, 720, ".blk");
    await until(browser,
      "document.getElementById('ado-operations') && document.getElementById('ado-operations').getAttribute('aria-disabled') === 'false' && !!document.getElementById('option-sprints')",
      "the app chrome never became ready");
    await openFromMenu(browser, "option-sprints");
    await until(browser, "!!document.querySelector('.panel--sprints.panel--drawer')",
      "the Sprints drawer never opened at 375px");
    await settle(browser);
    const measured = await browser.evaluate(`(function () {
      var p = document.querySelector('.panel--sprints.panel--drawer');
      var probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;left:0;right:0;top:0;height:0';
      document.body.appendChild(probe);
      var layoutWidth = probe.getBoundingClientRect().width;
      probe.remove();
      var r = p.getBoundingClientRect();
      return {
        left: r.left,
        right: r.right,
        width: r.width,
        layoutWidth: layoutWidth,
        innerWidth: window.innerWidth,
        rightInset: layoutWidth - r.right,
        maxWidth: getComputedStyle(p).maxWidth
      };
    })()`);
    // 100% of the fixed containing block, not 100vw: the classic root
    // scrollbar gutter is outside that block, and 100vw would overhang the
    // drawer's left edge by the gutter's width.
    assert.equal(measured.maxWidth, "calc(100% - 24px)", "the drawer cap went back to 100vw");
    assert.ok(measured.left >= 12 - 0.5,
      "the drawer overhung the left edge at 375px: left " + measured.left +
      " (layout width " + measured.layoutWidth + ", innerWidth " + measured.innerWidth + ")");
    assert.ok(measured.rightInset >= 12 - 0.5,
      "the drawer overhung the right edge at 375px: right inset " + measured.rightInset);
    assert.ok(measured.width <= measured.layoutWidth - 24 + 0.5,
      "the drawer was wider than the layout viewport minus its insets: " + measured.width);
  } finally {
    await browser.kill();
  }
});
