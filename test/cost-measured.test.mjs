/*
 * Daily rates, Currency, Cost reports and the Projects stack value measured in
 * a browser: the Person panel's field and its currency suffix, the Currency and
 * Stack value disclosures, and the Cost measure's formatted figures, partial
 * markers and touches in the three merged reports.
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
import { COST_PARTIAL_TITLE, COST_PROJECT_PARTIAL_TITLE } from "../public/lib/cost.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("cost-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function fixturePlan() {
  return {
    range: { start: "2027-01-01", end: "2027-01-31" },
    step: 10,
    currency: "CHF",
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", dailyRate: 800,
        tags: ["skill:X:40"], note: "" },
      { id: "ben", name: "Ben Falk", availability: 100, location: "Berlin",
        tags: [], note: "" },
      { id: "cleo", name: "Cleo Sato", availability: 100, location: "Berlin", dailyRate: 500,
        tags: [], note: "" }
    ],
    projects: [
      { id: "p1", name: "Portal", colour: 0, tags: ["api:A:60", "api:B:40"], notes: "" },
      { id: "p2", name: "Unrated work", colour: 1, tags: [], notes: "" },
      { id: "p3", name: "Reports", colour: 2, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a1", projectId: "p1", personId: "anna", start: "2027-01-01", end: "2027-01-31", share: 50, tags: [], note: "" },
      { id: "a2", projectId: "p1", personId: "ben", start: "2027-01-01", end: "2027-01-31", share: 50, tags: [], note: "" },
      { id: "a3", projectId: "p2", personId: "ben", start: "2027-01-01", end: "2027-01-31", share: 100, tags: [], note: "" },
      { id: "a4", projectId: "p3", personId: "cleo", start: "2027-01-01", end: "2027-01-31", share: 100, tags: [], note: "" }
    ],
    holidays: [],
    milestones: [],
    tagColours: { keys: { projects: "api" } }
  };
}

async function startApp(view) {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: view || { reportView: "by-project", reportZoom: "month", reportProjectMeasure: "cost", reportProjectMode: "table" }
  }, null, 2) + "\n");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    configFile,
    readConfig() { return JSON.parse(fs.readFileSync(configFile, "utf8")); }
  };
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

test("daily rate field sits between Location and Availability, validates, clears and copies", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-1"));
  try {
    await openApp(browser, app.base, 1280, 800, ".rowhead");
    await click(browser, ".rowhead");
    await until(browser, "!!document.querySelector('.panel input#person-daily-rate')",
      "the Daily rate field never drew");
    const panel = await browser.evaluate(`(function () {
      var rows = [].slice.call(document.querySelectorAll('.panel .form__row'));
      var labels = rows.map(function (row) { return row.querySelector('span') ? row.querySelector('span').textContent.trim() : ''; });
      var input = document.getElementById('person-daily-rate');
      var wrap = input.closest('.rate-field');
      return {
        labels: labels,
        value: input.value,
        min: input.min,
        max: input.max,
        suffix: wrap ? wrap.querySelector('.rate-field__suffix').textContent.trim() : '',
        width: input.getBoundingClientRect().width
      };
    })()`);
    const loc = panel.labels.indexOf("Location");
    const rate = panel.labels.indexOf("Daily rate");
    const avail = panel.labels.indexOf("Availability");
    assert.ok(loc !== -1 && rate === loc + 1 && avail === rate + 1,
      "Daily rate is not between Location and Availability: " + panel.labels.join(", "));
    assert.equal(panel.value, "800");
    assert.equal(panel.suffix, "CHF");
    assert.ok(panel.width <= 92, "the rate field is not compact: " + panel.width + "px");
    assert.equal(panel.min, "1");
    assert.equal(panel.max, "9999");

    // 0, a decimal and too large are refused in the panel and save nothing.
    for (const bad of ["0", "-5", "1.5", "10000"]) {
      const refused = await browser.evaluate(`(function () {
        var input = document.getElementById('person-daily-rate');
        input.value = ${JSON.stringify(bad)};
        document.querySelector('.panel [data-save]').click();
        var error = document.querySelector('.panel .form__error');
        return error && !error.hidden ? error.textContent : '';
      })()`);
      assert.match(refused, /whole number from 1 to 9999/, bad + " was not refused");
    }
    // Blank clears the rate and saves.
    await browser.evaluate(`(function () {
      document.getElementById('person-daily-rate').value = '';
      document.querySelector('.panel [data-save]').click();
      return true;
    })()`);
    await until(browser, "!document.querySelector('.panel')", "the Person panel did not close");
    await until(browser, "(function () { return fetch('/api/plan').then(function (r) { return r.json(); }).then(function (p) { return !p.people.find(function (x) { return x.id === 'anna'; }).dailyRate; }); })()",
      "the blank rate was not saved as no rate");
    // A rated Person copies its rate through the panel's own Copy control.
    await browser.evaluate(`(function () {
      var head = [].slice.call(document.querySelectorAll('.rowhead')).find(function (h) {
        return h.textContent.indexOf('Cleo Sato') !== -1;
      });
      head.click();
      return true;
    })()`);
    await until(browser, "!!document.querySelector('.panel input#person-daily-rate')",
      "Cleo's panel never opened");
    assert.equal(await browser.evaluate("document.getElementById('person-daily-rate').value"), "500");
    await click(browser, '.panel [aria-label="Copy person"]');
    await until(browser, `(function () {
      return fetch('/api/plan').then(function (r) { return r.json(); }).then(function (p) {
        return p.people.some(function (x) { return x.name === 'Cleo Sato (copy)' && x.dailyRate === 500; });
      });
    })()`, "the Person copy did not carry the Daily rate");
  } finally {
    await browser.kill();
  }
});

test("Currency and Stack value disclosures, Cost reports and laptop fit measured", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile-2"));
  try {
    await openApp(browser, app.base, 1280, 800, ".stack__item[data-project]");
    const stackBefore = await browser.evaluate("[].slice.call(document.querySelectorAll('.stack__item[data-project] .stack__fte')).map(function (n) { return n.textContent.trim(); })");
    assert.ok(stackBefore[0].endsWith(" d"), "the Stack opened on something other than FTE-days");

    await click(browser, "#options-btn");
    await until(browser, "!document.getElementById('options-menu').hidden", "Settings never opened");
    await click(browser, "#option-palette");
    await click(browser, "#option-stackValue");
    await until(browser, "document.getElementById('option-stackValue').getAttribute('aria-expanded') === 'true'",
      "Stack value disclosure never opened");
    const stackChoices = await browser.evaluate("[].slice.call([].slice.call(document.querySelectorAll('#option-stackValue + .options__disclosure .options__item'))).map(function (b) { return b.textContent.trim() + ':' + b.getAttribute('aria-checked'); })");
    assert.deepEqual(stackChoices, ["FTE-days:true", "Cost:false"]);
    await click(browser, "#stack-value-cost");
    await until(browser, "[].slice.call(document.querySelectorAll('.stack__item[data-project] .stack__fte')).some(function (n) { return n.title.indexOf('CHF 8\u2019400') === 0; })",
      "the Stack did not switch to Cost");
    const stackProbe = await browser.evaluate(`(function () {
      var probe = document.createElement('span');
      probe.style.color = 'var(--signal)';
      document.body.appendChild(probe);
      var colour = getComputedStyle(probe).color;
      probe.remove();
      var rows = [].slice.call(document.querySelectorAll('.stack__item[data-project]'));
      return { signal: colour, rows: rows.map(function (row) {
        var val = row.querySelector('.stack__fte');
        var style = getComputedStyle(val);
        var itemRect = row.getBoundingClientRect();
        var valRect = val.getBoundingClientRect();
        return { name: row.querySelector('.stack__name').textContent.trim(),
          text: val.textContent.trim(), cls: val.className, title: val.title, colour: style.color,
          aria: val.getAttribute('aria-label'),
          markFirst: !!(val.firstElementChild &&
            val.firstElementChild.classList.contains('partial-mark') &&
            val.firstElementChild === val.firstChild),
          itemLeft: itemRect.left, itemRight: itemRect.right,
          valLeft: valRect.left, valRight: valRect.right };
      }) };
    })()`);
    const stackCost = stackProbe.rows;
    const byName = {};
    stackCost.forEach((row) => { byName[row.name] = row; });
    // Portal is partly rated: 10.5 days * 800 = CHF 8'400, shown compact and
    // symbol-free with the quiet marker and the exact ISO amount plus
    // explanation on hover.
    assert.equal(byName.Portal.text, "*8k");
    assert.equal(byName.Portal.markFirst, true, "the partial stack Cost mark does not lead its figure");
    assert.match(byName.Portal.cls, /cost-partial/);
    assert.equal(byName.Portal.colour, stackProbe.signal, "a partial Cost is not in the signal colour");
    assert.equal(byName.Portal.title, "CHF 8’400. " + COST_PROJECT_PARTIAL_TITLE);
    assert.equal(byName.Portal.aria, "* CHF 8’400. " + COST_PROJECT_PARTIAL_TITLE);
    // Unrated work has no rated person at all.
    assert.equal(byName["Unrated work"].text, "No rate");
    assert.match(byName["Unrated work"].cls, /cost-no-rate/);
    assert.equal(byName["Unrated work"].title, "No Person on this Project has a daily rate yet.");
    assert.equal(byName.Reports.text, "11k");
    assert.equal(byName.Reports.title, "CHF 10’500");
    stackCost.filter((row) => row.text !== "No rate").forEach((row) => {
      assert.equal(/[\u20ac$]|CHF|USD|EUR/.test(row.text), false,
        "a visible stack Cost carries a currency symbol or code: " + row.text);
    });
    stackCost.forEach((row) => {
      assert.ok(row.valLeft >= row.itemLeft, row.name + " stack value overflows the row's left edge");
      assert.ok(row.valRight <= row.itemRight + 0.5, row.name + " stack value overflows the row's right edge");
    });
    assert.ok(Math.abs(byName.Portal.valRight - byName.Reports.valRight) <= 0.5,
      "a partial stack Cost's digits do not align with a non-partial row: " +
      byName.Portal.valRight + " vs " + byName.Reports.valRight);
    // Persisted in the config and returned by Reset view to FTE-days.
    await until(browser, "(function () { try { return true; } catch (_) { return false; } })()", "noop");
    for (let i = 0; i < 50; i++) {
      if (app.readConfig().view && app.readConfig().view.stackValue === "cost") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(app.readConfig().view.stackValue, "cost");

    // Currency: a plan setting, showing CHF ticked; changing to EUR relabels
    // without converting the stored rate.
    await click(browser, "#option-currency");
    await until(browser, "document.getElementById('option-currency').getAttribute('aria-expanded') === 'true'",
      "Currency disclosure never opened");
    const currencyChoices = await browser.evaluate("[].slice.call([].slice.call(document.querySelectorAll('#option-currency + .options__disclosure .options__item'))).map(function (b) { return b.textContent.trim() + ':' + b.getAttribute('aria-checked'); })");
    assert.deepEqual(currencyChoices, ["USD:false", "CHF:true", "EUR:false"]);
    await click(browser, "#currency-EUR");
    await until(browser, "[].slice.call(document.querySelectorAll('.stack__item[data-project] .stack__fte')).some(function (n) { return n.title.indexOf('EUR 8\u2019400') === 0; })",
      "Currency change did not relabel the stack");
    assert.equal(await browser.evaluate("[].slice.call(document.querySelectorAll('.stack__item[data-project] .stack__fte')).find(function (n) { return n.title.indexOf('EUR 8\u2019400') === 0; }).textContent.trim()"), "*8k");
    const euroTitle = await browser.evaluate("[].slice.call(document.querySelectorAll('.stack__item[data-project] .stack__fte')).find(function (n) { return n.title.indexOf('EUR 8\u2019400') === 0; }).title");
    assert.match(euroTitle, /EUR 8’400/);
    assert.match(euroTitle, /no daily rate/);
    assert.equal((await (await fetch(app.base + "/api/plan")).json()).currency, "EUR");
    const rates = (await (await fetch(app.base + "/api/plan")).json()).people.map((p) => p.dailyRate);
    assert.ok(rates.includes(800), "changing Currency converted a rate");
    // Reset view returns Stack value but leaves the plan's Currency alone.
    await click(browser, "#option-reset-view");
    await until(browser, "document.querySelector('.stack__item[data-project] .stack__fte').textContent.endsWith(' d')",
      "Reset view did not return the Stack to FTE-days");
    assert.equal((await (await fetch(app.base + "/api/plan")).json()).currency, "EUR");
    assert.equal(app.readConfig().view.stackValue, "fte");

    // Cost reports: By project, By person, By tag - currency once in the
    // heading, grouped whole numbers in cells and ticks, partial and No rate.
    await openApp(browser, app.base, 1280, 800, ".report__heading", "/report.html");
    await click(browser, '.report-mode__btn[data-measure="cost"]');
    await until(browser, "document.querySelector('.report__heading').textContent.trim() === 'Cost by project (EUR)' && !!document.querySelector('.report-projectcard')",
      "the Cost by project table never drew");
    const project = await browser.evaluate(`(function () {
      var heading = document.querySelector('.report__heading');
      var h = heading.textContent.trim();
      var range = document.createRange();
      range.selectNodeContents(heading);
      var tops = [];
      [].slice.call(range.getClientRects()).forEach(function (r) {
        if (r.width > 0 && r.height > 0 && !tops.some(function (t) { return Math.abs(t - r.top) < 2; })) tops.push(r.top);
      });
      var rows = [].slice.call(document.querySelectorAll('.report-projectcard tbody tr')).map(function (tr) {
        var cells = [].slice.call(tr.querySelectorAll('td'));
        var total = cells[cells.length - 2];
        var walker = document.createTreeWalker(total, NodeFilter.SHOW_TEXT);
        var node = null;
        var last = null;
        while ((node = walker.nextNode())) {
          if (node.nodeValue.trim() !== '') last = node;
        }
        var numberRange = document.createRange();
        numberRange.selectNodeContents(last || total);
        var numberRect = numberRange.getBoundingClientRect();
        var box = total.querySelector('.cost-figure');
        var mark = box ? box.querySelector('.partial-mark') : null;
        return {
          name: cells[0].textContent.trim(),
          cells: cells.map(function (td) { return td.textContent.trim(); }),
          total: total.textContent.trim(),
          cls: total.className,
          title: total.title,
          colour: getComputedStyle(total).color,
          textRight: numberRect.right,
          markFirst: !!(box && mark && box.firstChild === mark)
        };
      });
      var probe = document.createElement('span');
      probe.style.color = 'var(--signal)';
      document.body.appendChild(probe);
      var signal = getComputedStyle(probe).color;
      probe.remove();
      var over = document.documentElement.scrollWidth <= window.innerWidth;
      return {
        heading: h,
        headingLines: tops.length,
        tableText: document.querySelector('.report-projectcard').textContent,
        rows: rows,
        over: over,
        signal: signal
      };
    })()`);
    assert.equal(project.heading, "Cost by project (EUR)");
    assert.equal(project.headingLines, 1, "the Cost heading wrapped onto more than one line");
    assert.equal(project.over, true, "the report overflows a 1280px laptop viewport");
    assert.equal(/EUR|USD|CHF/.test(project.tableText), false, "a Cost table cell repeats the currency code");
    const prows = {};
    project.rows.forEach((row) => { prows[row.name] = row; });
    assert.equal(prows.Portal.total, "*8’400");
    assert.equal(prows.Portal.markFirst, true, "the partial table Cost mark does not lead its figure");
    assert.match(prows.Portal.cls, /cost-partial/);
    assert.equal(prows.Portal.colour, project.signal, "a partial Cost table cell is not in the signal colour");
    assert.equal(prows.Portal.title, COST_PROJECT_PARTIAL_TITLE);
    assert.equal(prows["Unrated work"].total, "No rate");
    assert.match(prows["Unrated work"].cls, /cost-no-rate/);
    assert.equal(prows.Reports.total, "10’500");
    assert.equal(prows.Reports.markFirst, false, "a non-partial Cost cell carries a partial mark");
    assert.ok(Math.abs(prows.Portal.textRight - prows.Reports.textRight) <= 0.5,
      "a partial Cost cell's digits do not align with a non-partial row: " +
      prows.Portal.textRight + " vs " + prows.Reports.textRight);

    // Changing Currency while the Cost report is open updates its heading too.
    await click(browser, "#options-btn");
    await until(browser, "!document.getElementById('options-menu').hidden", "Settings never opened on the report");
    await click(browser, "#option-currency");
    await until(browser, "document.getElementById('option-currency').getAttribute('aria-expanded') === 'true'",
      "Currency disclosure never opened on the report");
    await click(browser, "#currency-USD");
    await until(browser, "document.querySelector('.report__heading').textContent.trim() === 'Cost by project (USD)' && !!document.querySelector('.report-projectcard')",
      "changing Currency did not update the Cost heading");
    const switched = await browser.evaluate(`(function () {
      return {
        heading: document.querySelector('.report__heading').textContent.trim(),
        tableText: document.querySelector('.report-projectcard').textContent
      };
    })()`);
    assert.equal(switched.heading, "Cost by project (USD)");
    assert.equal(/EUR|USD|CHF/.test(switched.tableText), false,
      "switching Currency repeated the code inside the Cost cells");

    // Area mode under Cost carries grouped numeric ticks without a currency code.
    await click(browser, '.report-mode__btn[data-mode="area"]');
    await until(browser, "!!document.querySelector('.report-chart__tick')", "the Cost area chart never drew");
    const ticks = await browser.evaluate("[].slice.call(document.querySelectorAll('.report-chart__tick')).map(function (n) { return n.textContent; })");
    assert.equal(ticks.some((t) => /EUR|USD|CHF/.test(t)), false, "a Cost tick repeats the currency code: " + ticks.join(", "));
    assert.ok(ticks.some((t) => t.indexOf("’") !== -1), "no grouped numeric Cost tick: " + ticks.join(", "));
    await until(browser, "(function () { var h = document.querySelector('.report-area__plot'); var s = h && h.querySelector('.report-area__chart'); return !!s && h.clientWidth > 0 && Number(s.getAttribute('width')) === Math.round(h.clientWidth); })()",
      "the Cost area chart never fitted its card width");
    const costReadout = await browser.evaluate(`(function () {
      var svg = document.querySelector('.report-area__chart');
      svg.dispatchEvent(new Event('focus'));
      var words = svg.querySelector('.report-chart__readout-text').textContent;
      svg.blur();
      return words;
    })()`);
    assert.equal(costReadout, "Jan: *18’900");

    // By person: Cost with Of offer and an unrated Person reading No rate.
    await browser.evaluate(`(function () {
      [].slice.call(document.querySelectorAll(".report-nav__item")).find(function (b) {
        return b.textContent.trim() === "By person";
      }).click();
      return true;
    })()`);
    await click(browser, '.report-mode__btn[data-measure="cost"]');
    await until(browser, "document.querySelector('.report__heading').textContent.trim() === 'Cost by person (USD)'",
      "By person Cost never drew");
    const person = await browser.evaluate(`(function () {
      return {
        heading: document.querySelector('.report__heading').textContent.trim(),
        text: document.querySelector('.report-personcard').textContent,
        rows: [].slice.call(document.querySelectorAll('.report-personcard tbody tr')).map(function (tr) {
          var cells = [].slice.call(tr.querySelectorAll('td'));
          return cells.map(function (td) { return td.textContent.trim(); });
        })
      };
    })()`);
    assert.equal(person.heading, "Cost by person (USD)");
    assert.equal(/EUR|USD|CHF/.test(person.text), false, "a By person Cost cell repeats the currency code");
    assert.equal(person.rows[0][2], "8’400");
    assert.equal(person.rows[0][4], "50%");
    assert.equal(person.rows[1][2], "No rate");
    assert.equal(person.rows[1][4], "-");
    const personOffer = await browser.evaluate(`(function () {
      var tr = document.querySelector('.report-personcard .report-row--total');
      if (!tr) return null;
      var td = tr.querySelector('td:last-child');
      var box = td.querySelector('.cost-figure');
      var mark = box ? box.querySelector('.partial-mark') : null;
      return {
        text: td.textContent.trim(),
        cls: td.className,
        title: td.title,
        markFirst: !!(box && mark && box.firstChild === mark)
      };
    })()`);
    assert.ok(personOffer, "the By person Cost total row never drew");
    assert.match(personOffer.text, /^\*\d+%$/);
    assert.match(personOffer.cls, /cost-partial/);
    assert.equal(personOffer.markFirst, true, "the partial Of offer mark does not lead its percentage");
    assert.equal(personOffer.title, COST_PARTIAL_TITLE);
    assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true,
      "Cost by person overflows a 1280px laptop viewport");

    // By tag: Cost with weighted split and the People level's Unattributed.
    await browser.evaluate(`(function () {
      [].slice.call(document.querySelectorAll(".report-nav__item")).find(function (b) {
        return b.textContent.trim() === "By tag";
      }).click();
      return true;
    })()`);
    await click(browser, '.report-mode__btn[data-measure="cost"]');
    await until(browser, "document.querySelector('.report__heading').textContent.trim() === 'Cost by tag (USD)'",
      "By tag Cost never drew");
    await until(browser, "document.querySelectorAll('.report-tagcards .report-tagcard').length > 0",
      "By tag Cost cards never drew");
    const tagText = await browser.evaluate("document.querySelector('.report-tagcards').textContent");
    assert.equal(/EUR|USD|CHF/.test(tagText), false, "a By tag Cost cell repeats the currency code");
    assert.match(tagText, /5’040/);
    assert.match(tagText, /3’360/);
    const tagPartial = await browser.evaluate(`(function () {
      var cell = document.querySelector('.report-tagcards .cost-partial');
      if (!cell) return null;
      var box = cell.querySelector('.cost-figure');
      var mark = box ? box.querySelector('.partial-mark') : null;
      return {
        text: cell.textContent.trim(),
        title: cell.title,
        markFirst: !!(box && mark && box.firstChild === mark)
      };
    })()`);
    assert.ok(tagPartial, "the By tag Cost table drew no partial marker");
    assert.match(tagPartial.text, /^\*[\d’]+$/);
    assert.equal(tagPartial.markFirst, true, "the By tag partial Cost mark does not lead its figure");
    assert.equal(tagPartial.title, COST_PARTIAL_TITLE);
    // Switch the Tag level to People: skill:X takes 40% and Unattributed carries the rest.
    await click(browser, '.report-mode__btn[data-tag-level="people"]');
    await until(browser, "document.querySelector('.report-tagcards').textContent.indexOf('Unattributed') !== -1",
      "the Unattributed row never drew under Cost");
    const peopleTagText = await browser.evaluate("document.querySelector('.report-tagcards').textContent");
    assert.equal(/EUR|USD|CHF/.test(peopleTagText), false, "a People-level Cost cell repeats the currency code");
    assert.match(peopleTagText, /3’360/);
    assert.match(peopleTagText, /5’040/);
    assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true,
      "Cost by tag overflows a 1280px laptop viewport");
  } finally {
    await browser.kill();
  }
});
