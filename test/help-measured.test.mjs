/*
 * The in-app Help, measured in a browser: opened from the first entry of the
 * Settings menu, its search results and the ranking the panel draws, a result
 * opening its section at the top of the text, a link between the documents
 * reaching the glossary at its term, a typed query surviving the document
 * switch and being answered again by the document now showing, and Escape
 * closing the panel with focus back on the page.
 *
 * The documents and the ranking are `public/lib/help.mjs` and `test/help.test.mjs`;
 * what is measured here is the running panel over the board, not the rules it
 * is built from.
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

test("Help opens from Settings, searches, follows links and returns focus on Escape", { skip: SKIP }, async () => {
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
    await until(browser, "!!document.querySelector('.help__body #help-pact-feature-reference')",
      "the feature reference never loaded into Help");

    const opened = await browser.evaluate(`(function () {
      var panel = document.querySelector('.panel--help');
      var search = panel.querySelector('.help__search');
      return {
        searchFocused: document.activeElement === search,
        current: [].slice.call(panel.querySelectorAll('.help__switch-btn'))
          .filter(function (b) { return b.getAttribute('aria-current') === 'true'; })
          .map(function (b) { return b.textContent; }),
        title: panel.querySelector('.panel__title').textContent,
        drawer: panel.classList.contains('panel--drawer')
      };
    })()`);
    assert.equal(opened.searchFocused, true, "opening Help did not focus its search field");
    assert.deepEqual(opened.current, ["Feature reference"], "Help did not open on Feature reference");
    assert.equal(opened.title, "Help");
    assert.equal(opened.drawer, true, "Help did not open in the settings drawer");

    // A query answers from the open document: the heading match ranks first,
    // the count states how many sections matched, and the text steps aside.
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
        count: document.querySelector('.help__count').textContent,
        titles: rows.map(function (r) { return r.querySelector('.help__result-title').textContent; }),
        docs: rows.map(function (r) { return r.querySelector('.help__result-doc').textContent; })
      };
    })()`);
    assert.equal(listed.bodyHidden, true, "the search list left the document text showing");
    assert.equal(listed.titles[0], "The chart and its ruler", "the heading match did not rank first");
    assert.ok(listed.titles.length >= 2, "the query found too few sections to prove the ranking");
    assert.equal(listed.count, listed.titles.length + " sections");
    assert.equal(listed.docs.every((doc) => doc === "Feature reference"), true,
      "a result came from another document while one document is open");

    // Enter opens the first result: the box empties, the text returns and the
    // section lands at the top of the Help body.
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
        searchFocused: document.activeElement === search
      };
    })()`);
    assert.equal(jumped.head, true, "the first result's section never drew");
    assert.ok(jumped.scrollTop > 0, "activating a result did not scroll the document");
    assert.ok(Math.abs(jumped.top) <= 2,
      "the section did not land at the top of Help, offset " + jumped.top + "px");
    assert.equal(jumped.searchValue, "", "opening a result left the spent query in the box");
    assert.equal(jumped.searchFocused, true, "opening a result moved focus out of the search field");

    // A link inside the reference opens the glossary at the term it names, and
    // the switch marks the document now showing.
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
      "[].some.call(document.querySelectorAll('.help__switch-btn'), function (b) {" +
      " return b.textContent === 'Glossary' && b.getAttribute('aria-current') === 'true'; })",
      "a cross-document link did not open the glossary at its anchor");
    const linked = await browser.evaluate(`(function () {
      var body = document.querySelector('.help__body');
      var head = body.querySelector('#help-timeline');
      return {
        top: head.getBoundingClientRect().top - body.getBoundingClientRect().top,
        scrollTop: body.scrollTop
      };
    })()`);
    assert.ok(linked.scrollTop > 0, "the glossary did not scroll to the linked term");
    assert.ok(Math.abs(linked.top) <= 2,
      "the linked term did not land at the top of Help, offset " + linked.top + "px");

    // A query typed in one document survives the switch and is answered by the
    // document switched to, with focus still in the search field.
    await browser.evaluate(`(function () {
      var search = document.querySelector('.help__search');
      search.value = 'ruler';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await until(browser, "document.querySelectorAll('.help__result').length > 0",
      "the glossary search listed nothing");
    const glossaryHit = await browser.evaluate(`(function () {
      var first = document.querySelector('.help__result');
      return {
        title: first.querySelector('.help__result-title').textContent,
        doc: first.querySelector('.help__result-doc').textContent
      };
    })()`);
    assert.deepEqual(glossaryHit, { title: "Ruler", doc: "Glossary" },
      "the glossary search did not answer with its own term");
    await browser.evaluate(`(function () {
      [].slice.call(document.querySelectorAll('.help__switch-btn'))
        .filter(function (b) { return b.textContent === 'Feature reference'; })[0].click();
      return true;
    })()`);
    await until(browser,
      "document.querySelector('.help__result') && " +
      "document.querySelector('.help__result .help__result-doc').textContent === 'Feature reference'",
      "the query was not run again against the document switched to");
    const switched = await browser.evaluate(`(function () {
      var search = document.querySelector('.help__search');
      var first = document.querySelector('.help__result');
      return {
        query: search.value,
        title: first.querySelector('.help__result-title').textContent,
        searchFocused: document.activeElement === search,
        bodyHidden: document.querySelector('.help__body').hidden,
        current: [].slice.call(document.querySelectorAll('.help__switch-btn'))
          .filter(function (b) { return b.getAttribute('aria-current') === 'true'; })
          .map(function (b) { return b.textContent; })
      };
    })()`);
    assert.equal(switched.query, "ruler", "switching documents cleared the typed query");
    assert.equal(switched.title, "The chart and its ruler",
      "the switched document did not answer the query itself");
    assert.equal(switched.searchFocused, true, "switching documents moved focus out of the search field");
    assert.equal(switched.bodyHidden, true);
    assert.deepEqual(switched.current, ["Feature reference"]);

    // The split top-bar page is its own document in the switch: it renders in
    // the panel and answers a search from its own sections.
    await browser.evaluate(`(function () {
      [].slice.call(document.querySelectorAll('.help__switch-btn'))
        .filter(function (b) { return b.textContent === 'Top bar and panels'; })[0].click();
      var search = document.querySelector('.help__search');
      search.value = 'settings drawer';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await until(browser,
      "document.querySelector('.help__result') && " +
      "document.querySelector('.help__result .help__result-title').textContent === 'Panels and the settings drawer' && " +
      "document.querySelector('.help__result .help__result-doc').textContent === 'Top bar and panels'",
      "the top bar and panels page did not answer a search from its own sections");
    await browser.evaluate(`(function () {
      var search = document.querySelector('.help__search');
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await until(browser,
      "!document.querySelector('.help__body').hidden && " +
      "!!document.querySelector('.help__body #help-top-bar-save-status-and-panels') && " +
      "[].some.call(document.querySelectorAll('.help__switch-btn'), function (b) {" +
      " return b.textContent === 'Top bar and panels' && b.getAttribute('aria-current') === 'true'; })",
      "the top bar and panels document did not render in the Help panel");

    // Escape closes Help. The menu that opened it was already hidden, so focus
    // goes back to the Settings button that owns the menu rather than to a
    // hidden menu row.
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
