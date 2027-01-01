/*
 * The in-app Help, measured in a browser: Option A's wide two-pane drawer,
 * the persistent grouped document tree and its active state, the page
 * standard's scope line, Short read card and collapsed Good to know
 * disclosure, global search across every page that opens the right page and
 * section, the 1280x800 and 1024x768 layout, and Escape closing Help with focus
 * back on the Settings button.
 *
 * The documents, the tree manifest, the ranking and the renderer are
 * `public/lib/help.mjs` and `public/lib/markdown.mjs` and are checked by
 * `test/help.test.mjs`; what is measured here is the running panel over the
 * board.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("help-measured");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

async function startApp() {
  const dir = tempDir();
  const store = createStore(path.join(dir, "pact.json"));
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return "http://127.0.0.1:" + server.address().port;
}

const LAYOUT = `(function () {
  var panel = document.querySelector('.panel--help');
  var layer = document.getElementById('panel-layer');
  if (!panel) return null;
  var pr = panel.getBoundingClientRect();
  var bar = document.querySelector('.topbar').getBoundingClientRect();
  var tree = panel.querySelector('.help__tree');
  var body = panel.querySelector('.help__body');
  var head = panel.querySelector('.help__head');
  var search = panel.querySelector('.help__search');
  var close = panel.querySelector('.panel__close');
  var tr = tree.getBoundingClientRect();
  var br = body.getBoundingClientRect();
  var hr = head.getBoundingClientRect();
  var sr = search.getBoundingClientRect();
  var cr = close.getBoundingClientRect();
  return {
    width: pr.width,
    height: pr.height,
    top: pr.top,
    right: pr.right,
    bottom: pr.bottom,
    left: pr.left,
    barBottom: bar.bottom,
    viewportW: window.innerWidth,
    viewportH: window.innerHeight,
    panelOverflowX: panel.scrollWidth - panel.clientWidth,
    bodyOverflowX: body.scrollWidth - body.clientWidth,
    treeOverflowX: tree.scrollWidth - tree.clientWidth,
    bodyOverflowY: getComputedStyle(body).overflowY,
    treeOverflowY: getComputedStyle(tree).overflowY,
    panelOverflowY: getComputedStyle(panel).overflowY,
    treeRight: tr.right,
    bodyLeft: br.left,
    headBottom: hr.bottom,
    searchVisible: sr.top >= pr.top && sr.bottom <= pr.bottom && sr.left >= pr.left && sr.right <= pr.right,
    closeVisible: cr.top >= pr.top && cr.bottom <= pr.bottom && cr.left >= pr.left && cr.right <= pr.right,
    layerBackground: getComputedStyle(layer).backgroundColor
  };
})()`;

test("Help opens Option A, navigates the tree, searches every page and stays usable at 1280 and 1024", { skip: SKIP }, async () => {
  const base = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, base, 1280, 800, ".blk[data-assignment]");

    // Help is the Settings menu's first entry; pressing it closes the menu and
    // opens the panel over the board.
    await browser.evaluate("document.getElementById('options-btn').click(); true");
    await until(browser, "!document.getElementById('options-menu').hidden", "the Settings menu did not open");
    assert.equal(await browser.evaluate("document.querySelector('#options-menu').firstElementChild.id"),
      "option-help", "Help is not the Settings menu's first entry");
    await browser.evaluate("document.getElementById('option-help').click(); true");
    await until(browser, "!!document.querySelector('.panel--help') && document.getElementById('options-menu').hidden",
      "Help did not open over the board from the Settings menu");
    await until(browser, "!!document.querySelector('.help__body #help-top-bar')",
      "Help never loaded its default Top bar page");

    const opened = await browser.evaluate(`(function () {
      var panel = document.querySelector('.panel--help');
      var search = panel.querySelector('.help__search');
      return {
        searchFocused: document.activeElement === search,
        placeholder: search.getAttribute('placeholder'),
        searchLabel: search.getAttribute('aria-label'),
        current: [].slice.call(panel.querySelectorAll('.help__tree-item[aria-current="page"]'))
          .map(function (b) { return b.textContent; }),
        groups: [].slice.call(panel.querySelectorAll('.help__tree-group-btn'))
          .map(function (b) { return { title: b.textContent, expanded: b.getAttribute('aria-expanded') }; }),
        treeLabel: panel.querySelector('.help__tree').getAttribute('aria-label'),
        title: panel.querySelector('.panel__title').textContent,
        drawer: panel.classList.contains('panel--drawer'),
        scope: (panel.querySelector('.help__body .md-scope') || {}).textContent || '',
        shortRead: !!panel.querySelector('.help__body .md-shortread'),
        shortKicker: (panel.querySelector('.help__body .md-shortread__kicker') || {}).textContent || '',
        detailsOpen: panel.querySelector('.help__body details.md-details').open
      };
    })()`);
    assert.equal(opened.searchFocused, true, "opening Help did not focus its search field");
    assert.equal(opened.placeholder, "Search all help\u2026");
    assert.equal(opened.searchLabel, "Search all help");
    assert.deepEqual(opened.current, ["Top bar"], "Help did not open on the Top bar leaf");
    assert.equal(opened.title, "Help");
    assert.equal(opened.drawer, true, "Help did not open in the settings drawer");
    assert.equal(opened.treeLabel, "Help pages");
    assert.equal(opened.treeLabel, "Help pages");
    assert.equal(opened.groups.length, 2, "the tree did not draw the two populated groups");
    assert.equal(opened.groups.every((g) => g.expanded === "true"), true, "a tree group did not start expanded");
    assert.match(opened.scope, /Covers the shared bar on the Plan and Report pages/);
    assert.equal(opened.shortRead, true, "the Short read card did not draw");
    assert.equal(opened.shortKicker, "Short read");
    assert.equal(opened.detailsOpen, false, "Good to know started expanded");

    // A group heading collapses and opens its pages, with aria-expanded.
    const groupToggled = await browser.evaluate(`(function () {
      var toggle = [].slice.call(document.querySelectorAll('.help__tree-group-btn'))
        .filter(function (b) { return b.textContent.indexOf('Reference') !== -1; })[0];
      var list = document.getElementById(toggle.getAttribute('aria-controls'));
      toggle.click();
      var collapsed = { expanded: toggle.getAttribute('aria-expanded'), hidden: list.hidden };
      toggle.click();
      return { collapsed: collapsed, reopened: { expanded: toggle.getAttribute('aria-expanded'), hidden: list.hidden } };
    })()`);
    assert.deepEqual(groupToggled, {
      collapsed: { expanded: "false", hidden: true },
      reopened: { expanded: "true", hidden: false }
    });

    // Good to know expands and collapses like a disclosure.
    const disclosure = await browser.evaluate(`(function () {
      var details = document.querySelector('.help__body details.md-details');
      var summary = details.querySelector('summary');
      summary.click();
      var open = { open: details.open, height: details.getBoundingClientRect().height };
      summary.click();
      var closed = { open: details.open, height: details.getBoundingClientRect().height };
      return { open: open, closed: closed, text: details.textContent };
    })()`);
    assert.equal(disclosure.open.open, true, "Good to know did not expand");
    assert.ok(disclosure.open.height > disclosure.closed.height, "expanded Good to know did not reveal its body");
    assert.equal(disclosure.closed.open, false, "Good to know did not collapse again");
    assert.match(disclosure.text, /16rem/, "Good to know does not carry its exact measurement text");

    // Choosing another page in the tree moves the article and the active mark.
    await browser.evaluate(`(function () {
      var item = [].slice.call(document.querySelectorAll('.help__tree-item'))
        .filter(function (b) { return b.textContent === 'Save status'; })[0];
      item.click();
      return true;
    })()`);
    await until(browser, "!!document.querySelector('.help__body #help-save-status')",
      "the Save status page did not load from the tree");
    const navigated = await browser.evaluate(`(function () {
      return {
        current: [].slice.call(document.querySelectorAll('.help__tree-item[aria-current="page"]'))
          .map(function (b) { return b.textContent; }),
        scope: document.querySelector('.help__body .md-scope').textContent,
        shortRead: document.querySelector('.help__body .md-shortread p').textContent
      };
    })()`);
    assert.deepEqual(navigated.current, ["Save status"]);
    assert.match(navigated.scope, /Covers the save status beside the PACT wordmark/);
    assert.match(navigated.shortRead, /Save status tells you whether your changes/);

    // Search is global: from Save status, "ruler" finds the Feature reference
    // and the Glossary, naming the page on each result.
    await browser.evaluate(`(function () {
      var search = document.querySelector('.help__search');
      search.value = 'ruler';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await until(browser,
      "!document.querySelector('.help__results').hidden && document.querySelectorAll('.help__result').length > 0",
      "typing a query did not list results");
    const listed = await browser.evaluate(`(function () {
      var rows = [].slice.call(document.querySelectorAll('.help__result'));
      return {
        bodyHidden: document.querySelector('.help__body').hidden,
        treeVisible: !document.querySelector('.help__tree').hidden &&
          document.querySelector('.help__tree').getBoundingClientRect().width > 0,
        count: document.querySelector('.help__count').textContent,
        titles: rows.map(function (r) { return r.querySelector('.help__result-title').textContent; }),
        docs: rows.map(function (r) { return r.querySelector('.help__result-doc').textContent; })
      };
    })()`);
    assert.equal(listed.bodyHidden, true, "the search list left the document text showing");
    assert.equal(listed.treeVisible, true, "search hid the document tree");
    assert.equal(listed.titles[0], "The chart and its ruler", "the heading match did not rank first");
    assert.equal(listed.docs.includes("Feature reference"), true, "the search did not reach the Feature reference");
    assert.equal(listed.docs.includes("Glossary"), true, "the search did not reach the Glossary from another page");
    assert.equal(listed.count, listed.titles.length + " sections");

    // Enter opens the first result on its own page at its section.
    await browser.evaluate(`(function () {
      var search = document.querySelector('.help__search');
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return true;
    })()`);
    await until(browser,
      "!document.querySelector('.help__body').hidden && document.querySelector('.help__results').hidden",
      "activating the first result did not open its section");
    const jumped = await browser.evaluate(`(function () {
      var body = document.querySelector('.help__body');
      var head = body.querySelector('#help-the-chart-and-its-ruler');
      var search = document.querySelector('.help__search');
      return {
        head: !!head,
        top: head ? head.getBoundingClientRect().top - body.getBoundingClientRect().top : null,
        scrollTop: body.scrollTop,
        searchValue: search.value,
        searchFocused: document.activeElement === search,
        current: [].slice.call(document.querySelectorAll('.help__tree-item[aria-current="page"]'))
          .map(function (b) { return b.textContent; })
      };
    })()`);
    assert.equal(jumped.head, true, "the first result's section never drew");
    assert.ok(jumped.scrollTop > 0, "activating a result did not scroll the article");
    assert.ok(Math.abs(jumped.top) <= 2,
      "the section did not land at the top of the article, offset " + jumped.top + "px");
    assert.equal(jumped.searchValue, "", "opening a result left the spent query in the box");
    assert.equal(jumped.searchFocused, true, "opening a result moved focus out of the search field");
    assert.deepEqual(jumped.current, ["Feature reference"], "the tree mark did not move to the opened page");

    // A link inside the reference opens the glossary at its term.
    const linkFound = await browser.evaluate(`(function () {
      var link = document.querySelector(
        '.help__body .md-link[data-help-doc="glossary"][data-help-anchor="timeline"]');
      if (!link) return false;
      link.click();
      return true;
    })()`);
    assert.equal(linkFound, true, "the feature reference has no link to the glossary's Timeline term");
    await until(browser,
      "!!document.querySelector('.help__body #help-timeline') && " +
      "[].some.call(document.querySelectorAll('.help__tree-item'), function (b) {" +
      " return b.textContent === 'Glossary' && b.getAttribute('aria-current') === 'page'; })",
      "a cross-document link did not open the glossary at its anchor");

    // A search from the glossary finds the hidden Good to know text on another
    // page, and opening it expands the collapsed section so the anchor shows.
    await browser.evaluate(`(function () {
      var search = document.querySelector('.help__search');
      search.value = 'never fights the centring';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await until(browser,
      "document.querySelector('.help__result') && " +
      "document.querySelector('.help__result .help__result-doc').textContent === 'Panels and drawer'",
      "the global search did not find the hidden Good to know text on Panels and drawer");
    await browser.evaluate(`(function () {
      var search = document.querySelector('.help__search');
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return true;
    })()`);
    await until(browser,
      "!!document.querySelector('.help__body #help-the-azure-devops-operations-panel') && " +
      "document.querySelector('.help__body details.md-details').open === true",
      "opening a Good to know search result did not expand the disclosure");
    const hiddenOpened = await browser.evaluate(`(function () {
      var body = document.querySelector('.help__body');
      var target = body.querySelector('#help-the-azure-devops-operations-panel');
      return {
        top: target.getBoundingClientRect().top - body.getBoundingClientRect().top,
        height: body.clientHeight,
        scrollTop: body.scrollTop,
        current: [].slice.call(document.querySelectorAll('.help__tree-item[aria-current="page"]'))
          .map(function (b) { return b.textContent; })
      };
    })()`);
    assert.ok(hiddenOpened.scrollTop > 0, "the article did not scroll to the Good to know result");
    assert.ok(hiddenOpened.top >= -2 && hiddenOpened.top < hiddenOpened.height - 20,
      "the Good to know result did not land in view, offset " + hiddenOpened.top + "px");
    assert.deepEqual(hiddenOpened.current, ["Panels and drawer"]);

    // The layout at 1280x800: the 60rem drawer sits inside the viewport below
    // the bar, with the tree and article side by side, no horizontal overflow
    // and the search and close control reachable.
    const wide = await browser.evaluate(LAYOUT);
    assert.ok(Math.abs(wide.width - 960) <= 1, "Help is not 60rem wide at 1280: " + wide.width);
    assert.ok(Math.abs(wide.top - (wide.barBottom + 12)) <= 1,
      "Help does not start 12px below the bar: " + wide.top + " vs " + wide.barBottom);
    assert.ok(Math.abs(wide.bottom - (wide.viewportH - 12)) <= 1.5,
      "Help does not stop 12px above the bottom: " + wide.bottom);
    assert.ok(wide.left >= 12 && wide.right <= wide.viewportW - 12 + 1,
      "Help overflows the viewport horizontally: " + wide.left + ".." + wide.right);
    assert.ok(wide.panelOverflowX <= 1 && wide.bodyOverflowX <= 1 && wide.treeOverflowX <= 1,
      "Help overflows horizontally inside its panes");
    assert.ok(Math.abs(wide.treeRight - wide.bodyLeft) <= 1, "the tree and article are not side by side");
    assert.equal(wide.bodyOverflowY, "auto");
    assert.equal(wide.treeOverflowY, "auto");
    assert.equal(wide.panelOverflowY, "hidden");
    assert.equal(wide.searchVisible, true, "the search field is clipped");
    assert.equal(wide.closeVisible, true, "the close control is clipped");
    assert.match(wide.layerBackground, /0\.3\)/, "the Help drawer lost its veil");

    // The same surface at 1024x768: the drawer still fits without overflow or
    // clipping, below the bar it actually drew.
    await browser.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
    await until(browser, "window.innerWidth === 1024 && Math.abs(document.querySelector('.panel--help').getBoundingClientRect().width - 960) <= 1",
      "the Help drawer did not resize at 1024x768");
    await browser.evaluate("new Promise(function (resolve) { setTimeout(resolve, 260); })");
    const narrow = await browser.evaluate(LAYOUT);
    assert.ok(narrow.width <= 1024 - 2 * 12 + 1, "Help overflows 1024px: " + narrow.width);
    assert.ok(Math.abs(narrow.width - 960) <= 1, "Help did not keep its 60rem width at 1024: " + narrow.width);
    assert.ok(narrow.left >= 12 && narrow.right <= 1024 - 12 + 1,
      "Help is clipped horizontally at 1024: " + narrow.left + ".." + narrow.right);
    assert.ok(narrow.top >= narrow.barBottom + 12 - 1,
      "Help overlaps the wrapped bar at 1024: " + narrow.top + " vs " + narrow.barBottom);
    assert.ok(narrow.bottom <= 768 - 12 + 1, "Help runs past the bottom inset at 1024: " + narrow.bottom);
    assert.ok(narrow.panelOverflowX <= 1 && narrow.bodyOverflowX <= 1 && narrow.treeOverflowX <= 1,
      "Help overflows horizontally at 1024");
    assert.ok(Math.abs(narrow.treeRight - narrow.bodyLeft) <= 1, "the panes did not stay side by side at 1024");
    assert.equal(narrow.searchVisible, true, "the search field is clipped at 1024");
    assert.equal(narrow.closeVisible, true, "the close control is clipped at 1024");

    // Escape closes Help and returns focus to the Settings button that owned
    // the menu row.
    await browser.evaluate(`(function () {
      var search = document.querySelector('.help__search');
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return true;
    })()`);
    await until(browser, "!document.querySelector('.panel') && document.getElementById('panel-layer').hidden",
      "Escape did not close Help");
    const closed = await browser.evaluate(`(function () {
      var active = document.activeElement;
      return {
        active: active === document.body ? 'body' : (active && (active.id || active.tagName)) || '',
        optionsHidden: document.getElementById('options-menu').hidden
      };
    })()`);
    assert.equal(closed.optionsHidden, true);
    assert.equal(closed.active, "options-btn", "focus did not return to the Settings button after closing Help");
  } finally {
    await browser.kill();
  }
});
