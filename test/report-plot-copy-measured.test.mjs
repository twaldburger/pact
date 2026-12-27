/*
 * Copying a report plot measured in a browser: every plot card head carries the
 * quiet Copy plot control (By project Area, every By tag Area key card and the
 * Utilisation chart), table cards carry none, the icon stays hidden until its
 * header is hovered or keyboard focus enters it without moving the layout, and
 * clicking it writes a 3x light-paper PNG through the clipboard API or falls
 * back to a named download with a clear message.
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
import { PALETTES } from "../public/lib/palette.mjs";
import { reportContent } from "../public/lib/report-content.mjs";
import { milestoneMarks } from "../public/lib/milestones.mjs";
import {
  PLOT_EXPORT,
  buildPlotExportSvg,
  plotExportWording
} from "../public/lib/plot-export.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("report-plot-copy-browser");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

/*
 * A full-year 2027 plan so the slide's period reads Jan - Dec 2027: Atlas is
 * 50% with api:Solar, api:Lunar and skill:Backend; Borealis is 25% with
 * api:Solar; Solo is 25% untagged. One milestone sits inside the period.
 */
function fixturePlan() {
  return {
    range: { start: "2027-01-01", end: "2027-12-31" },
    step: 10,
    currency: "CHF",
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", dailyRate: 800,
        tags: ["team:Core"], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: ["api:Solar", "api:Lunar", "skill:Backend", "Review"], notes: "" },
      { id: "borealis", name: "Borealis", colour: 1, tags: ["api:Solar"], notes: "" },
      { id: "solo", name: "Solo", colour: 2, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a-atlas", projectId: "atlas", personId: "anna", start: "2027-01-01", end: "2027-12-31", share: 50, tags: [], note: "" },
      { id: "a-borealis", projectId: "borealis", personId: "anna", start: "2027-01-01", end: "2027-12-31", share: 25, tags: [], note: "" },
      { id: "a-solo", projectId: "solo", personId: "anna", start: "2027-01-01", end: "2027-12-31", share: 25, tags: [], note: "" }
    ],
    holidays: [],
    milestones: [
      { id: "launch", name: "Launch", date: "2027-03-05", colour: 1, tags: [], notes: "", projectIds: [] }
    ],
    tagColours: { colours: {} }
  };
}

function fixtureExportSvg() {
  const plan = fixturePlan();
  const model = reportContent({
    projects: plan.projects,
    people: plan.people,
    assignments: plan.assignments
  }, plan, { zoom: "month" });
  const block = model.allocationByTag.blocks.find((b) => b.key === "api");
  const marks = milestoneMarks(plan.milestones, plan.projects, plan.projects.map((p) => p.id),
    plan.range.start, 365);
  const wording = plotExportWording({
    report: "by-tag", level: "projects", measure: "allocation", key: block.key,
    zoom: "month", range: plan.range
  });
  return buildPlotExportSvg({
    kind: "stacked", wording, measure: "allocation", buckets: model.buckets, block,
    palette: "paired", milestones: { on: true, marks }
  });
}

async function startApp() {
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(fixturePlan(), null, 2) + "\n");
  fs.writeFileSync(configFile, JSON.stringify({
    view: {
      reportView: "by-tag",
      reportZoom: "month",
      reportTagMode: "area",
      reportTagMeasure: "allocation",
      milestones: true,
      palette: "paired"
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

function chartsFitted() {
  return `(function () {
    var hosts = [].slice.call(document.querySelectorAll('.report-area__plot'));
    if (hosts.length === 0) return false;
    return hosts.every(function (host) {
      var svg = host.querySelector('svg.report-chart');
      if (!svg) return false;
      var w = Math.round(host.clientWidth);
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

async function installClipboardCapture(browser) {
  const installed = await browser.evaluate(`(function () {
    window.__plotBlob = null;
    window.__downloads = [];
    window.ClipboardItem = function (items) { this.items = items; };
    try {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          write: function (items) {
            window.__plotBlob = items[0].items["image/png"];
            return Promise.resolve();
          }
        }
      });
    } catch (error) {
      Object.defineProperty(Object.getPrototypeOf(navigator), "clipboard", {
        configurable: true,
        get: function () {
          return {
            write: function (items) {
              window.__plotBlob = items[0].items["image/png"];
              return Promise.resolve();
            }
          };
        }
      });
    }
    return true;
  })()`);
  assert.equal(installed, true);
}

test("plot card copy controls stay hidden until hovered or focused, and only plot cards carry one", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-areagrid .report-area .report-plot-copy", "/report.html");
    await until(browser, chartsFitted(), "the By tag area charts never fitted their cards");

    const initial = await browser.evaluate(`(function () {
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      }
      var cards = [].slice.call(document.querySelectorAll('.report-areagrid .report-area'));
      var buttons = [].slice.call(document.querySelectorAll('.report-areagrid .report-plot-copy'));
      return {
        cards: cards.length,
        buttons: buttons.length,
        perCard: cards.map(function (card) {
          var head = card.querySelector('.report-card__head');
          var key = card.querySelector('.report-card__key');
          var button = head.querySelector('.report-plot-copy');
          return {
            key: key.textContent,
            headContains: !!button && head.contains(button),
            label: button ? button.getAttribute('aria-label') : null,
            title: button ? button.title : null,
            svg: !!(button && button.querySelector('svg')),
            opacity: button ? getComputedStyle(button).opacity : null,
            pointerEvents: button ? getComputedStyle(button).pointerEvents : null,
            color: button ? getComputedStyle(button).color : null,
            keyColor: key ? getComputedStyle(key).color : null,
            backgroundColor: button ? getComputedStyle(button).backgroundColor : null,
            borderTopWidth: button ? getComputedStyle(button).borderTopWidth : null,
            borderTopStyle: button ? getComputedStyle(button).borderTopStyle : null,
            keyRect: rect(key),
            headRect: rect(head),
            buttonRect: button ? rect(button) : null
          };
        })
      };
    })()`);
    assert.equal(initial.cards, 3);
    assert.equal(initial.buttons, 3, "one copy control per By tag Area key card");
    initial.perCard.forEach((card) => {
      assert.equal(card.headContains, true, card.key + " copy button is not in the card head");
      assert.equal(card.label, "Copy plot: " + card.key, card.key + " accessible name");
      assert.equal(card.title, "Copy plot: " + card.key, card.key + " native tooltip");
      assert.equal(card.svg, true, card.key + " copy icon is missing");
      assert.equal(card.opacity, "0", card.key + " copy icon is visible before hover or focus");
      assert.equal(card.pointerEvents, "none", card.key + " hidden copy icon catches the pointer");
      assert.equal(card.color, card.keyColor, card.key + " copy icon colour does not match the plot title");
      assert.equal(card.backgroundColor, "rgba(0, 0, 0, 0)", card.key + " copy icon has a filled background");
      assert.equal(card.borderTopWidth, "0px", card.key + " copy icon has a border");
      assert.equal(card.borderTopStyle, "none", card.key + " copy icon has a border style");
      assert.ok(card.buttonRect.right <= card.headRect.right + 0.5, card.key + " copy icon is not at the head's right");
      assert.ok(card.buttonRect.left >= card.keyRect.right - 0.5, card.key + " copy icon overlaps the key");
    });

    const first = initial.perCard[0];
    const headCenter = {
      x: (first.headRect.left + first.headRect.right) / 2,
      y: (first.headRect.top + first.headRect.bottom) / 2
    };
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: headCenter.x, y: headCenter.y, button: "none" });
    await until(browser, `getComputedStyle(document.querySelector('.report-areagrid .report-card__head .report-plot-copy')).opacity === '1'`,
      "hovering the plot header never revealed the copy icon");
    const hovered = await browser.evaluate(`(function () {
      var card = document.querySelector('.report-areagrid .report-area');
      var button = card.querySelector('.report-plot-copy');
      var key = card.querySelector('.report-card__key');
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }
      return {
        opacity: getComputedStyle(button).opacity,
        pointerEvents: getComputedStyle(button).pointerEvents,
        color: getComputedStyle(button).color,
        keyColor: getComputedStyle(key).color,
        backgroundColor: getComputedStyle(button).backgroundColor,
        borderTopWidth: getComputedStyle(button).borderTopWidth,
        keyRect: rect(key),
        headRect: rect(card.querySelector('.report-card__head'))
      };
    })()`);
    assert.equal(hovered.opacity, "1");
    assert.equal(hovered.pointerEvents, "auto");
    assert.equal(hovered.color, hovered.keyColor, "the hovered copy icon does not match the plot title colour");
    assert.equal(hovered.backgroundColor, "rgba(0, 0, 0, 0)", "the hovered copy icon gained a filled background");
    assert.equal(hovered.borderTopWidth, "0px", "the hovered copy icon gained a border");
    assert.deepEqual(hovered.keyRect, {
      left: first.keyRect.left, right: first.keyRect.right,
      top: first.keyRect.top, bottom: first.keyRect.bottom
    }, "revealing the icon moved the key");
    assert.deepEqual(hovered.headRect, {
      left: first.headRect.left, right: first.headRect.right,
      top: first.headRect.top, bottom: first.headRect.bottom
    }, "revealing the icon moved the card head");

    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2, button: "none" });
    await until(browser, `getComputedStyle(document.querySelector('.report-areagrid .report-card__head .report-plot-copy')).opacity === '0'`,
      "leaving the plot header never hid the copy icon again");

    await browser.evaluate(`(function () {
      document.querySelector('.report-areagrid .report-plot-copy').focus();
      return true;
    })()`);
    await until(browser, `getComputedStyle(document.querySelector('.report-areagrid .report-card__head .report-plot-copy')).opacity === '1'`,
      "focusing the copy icon never revealed it");
    const focused = await browser.evaluate(`(function () {
      var button = document.querySelector('.report-areagrid .report-plot-copy');
      var head = button.closest('.report-card__head');
      return {
        active: document.activeElement === button,
        tabIndex: button.tabIndex,
        disabled: button.disabled,
        focusWithin: head.matches(':focus-within'),
        opacity: getComputedStyle(button).opacity,
        pointerEvents: getComputedStyle(button).pointerEvents
      };
    })()`);
    assert.equal(focused.active, true, "the copy icon is not keyboard focusable");
    assert.equal(focused.tabIndex, 0);
    assert.equal(focused.disabled, false);
    assert.equal(focused.focusWithin, true);
    assert.equal(focused.opacity, "1");
    assert.equal(focused.pointerEvents, "auto");
    await browser.evaluate(`(function () { document.querySelector('.report-areagrid .report-plot-copy').blur(); return true; })()`);
    await until(browser, `getComputedStyle(document.querySelector('.report-areagrid .report-card__head .report-plot-copy')).opacity === '0'`,
      "blurring the copy icon never hid it again");

    /* --- By project Area and Utilisation carry the Same control ---------- */
    await clickNav(browser, "By project");
    await until(browser, "!!document.querySelector('.report-projectcard') || !!document.querySelector('.report-area')",
      "By project never drew");
    await until(browser, `!document.querySelector('.report-projectcard') || !!document.querySelector('.report-mode[aria-label="Display"]')`,
      "By project Display control is missing");
    if (!(await browser.evaluate("!!document.querySelector('.report-projectcard')"))) {
      // The stored By tag display stays Area; By project may open on Table.
    }
    await clickPage(browser, '.report-mode[aria-label="Display"] .report-mode__btn[data-mode="area"]');
    await until(browser, "!!document.querySelector('.report-projecttable') === false && !!document.querySelector('.report-card__head .report-plot-copy')",
      "By project Area never drew its copy control");
    const projectCopy = await browser.evaluate(`(function () {
      var card = document.querySelector('.report-area');
      var button = card.querySelector('.report-plot-copy');
      return {
        cards: document.querySelectorAll('.report-area').length,
        buttons: document.querySelectorAll('.report-area .report-plot-copy').length,
        label: button ? button.getAttribute('aria-label') : null,
        title: button ? button.title : null,
        opacity: button ? getComputedStyle(button).opacity : null
      };
    })()`);
    assert.equal(projectCopy.cards, 1);
    assert.equal(projectCopy.buttons, 1, "the By project Area card has no copy control");
    assert.equal(projectCopy.label, "Copy plot: Projects");
    assert.equal(projectCopy.title, "Copy plot: Projects");
    assert.equal(projectCopy.opacity, "0");

    await clickNav(browser, "Utilisation");
    await until(browser, "!!document.querySelector('.report-allocationcard .report-plot-copy')",
      "Utilisation never drew its copy control");
    const utilisationCopy = await browser.evaluate(`(function () {
      var card = document.querySelector('.report-allocationcard');
      var button = card.querySelector('.report-plot-copy');
      return {
        cards: document.querySelectorAll('.report-allocationcard').length,
        buttons: document.querySelectorAll('.report-allocationcard .report-plot-copy').length,
        label: button ? button.getAttribute('aria-label') : null,
        title: button ? button.title : null,
        opacity: button ? getComputedStyle(button).opacity : null
      };
    })()`);
    assert.equal(utilisationCopy.cards, 1);
    assert.equal(utilisationCopy.buttons, 1, "the Utilisation card has no copy control");
    assert.equal(utilisationCopy.label, "Copy plot: Capacity vs allocation");
    assert.equal(utilisationCopy.title, "Copy plot: Capacity vs allocation");
    assert.equal(utilisationCopy.opacity, "0");

    /* --- Table reports never carry a copy control ------------------------- */
    await clickNav(browser, "By tag");
    await clickPage(browser, '.report-mode[aria-label="Display"] .report-mode__btn[data-mode="table"]');
    await until(browser, "!!document.querySelector('.report-tagcards')", "By tag Table never drew");
    const tableCopy = await browser.evaluate(`(function () {
      return {
        tableCards: document.querySelectorAll('.report-tagcards .report-card').length,
        copyButtons: document.querySelectorAll('.report-tagcards .report-plot-copy').length
      };
    })()`);
    assert.ok(tableCopy.tableCards > 0);
    assert.equal(tableCopy.copyButtons, 0, "a By tag table card carries a copy control");

    await clickNav(browser, "By person");
    await until(browser, "!!document.querySelector('.report-personcard')", "By person never drew");
    assert.equal(await browser.evaluate("document.querySelectorAll('.report-personcard .report-plot-copy').length"), 0);

    await clickNav(browser, "Tag catalog");
    await until(browser, `(function () {
      var heading = document.querySelector('.report__heading');
      return !!heading && heading.textContent.trim() === 'Tag catalog';
    })()`, "Tag catalog never drew");
    assert.equal(await browser.evaluate("document.querySelectorAll('.report-plot-copy').length"), 0);

    await clickNav(browser, "Tag matrix");
    await until(browser, `(function () {
      var heading = document.querySelector('.report__heading');
      return !!heading && heading.textContent.trim() === 'Tags by person';
    })()`, "Tag matrix never drew");
    assert.equal(await browser.evaluate("document.querySelectorAll('.report-plot-copy').length"), 0);
  } finally {
    await browser.kill();
  }
});

test("clicking Copy plot writes a 3x light-paper PNG to the clipboard and falls back to a download", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-areagrid .report-area .report-plot-copy", "/report.html");
    await until(browser, chartsFitted(), "the By tag area charts never fitted their cards");
    const configBefore = fs.readFileSync(app.configFile, "utf8");

    const exported = fixtureExportSvg();
    const geometry = await browser.evaluate(`(function () {
      var wrapper = document.createElement("div");
      wrapper.style.position = "fixed";
      wrapper.style.left = "-10000px";
      wrapper.style.top = "0";
      wrapper.innerHTML = ${JSON.stringify(exported.svg)};
      document.body.appendChild(wrapper);
      var svg = wrapper.querySelector("svg");
      var texts = [].slice.call(svg.querySelectorAll("text"));
      var yLabel = texts.find(function (el) {
        return (el.getAttribute("transform") || "").indexOf("rotate(-90") === 0;
      });
      var ticks = texts.filter(function (el) {
        return el.getAttribute("text-anchor") === "end" &&
          Number(el.getAttribute("y")) > ${PLOT_EXPORT.top};
      });
      var origin = wrapper.getBoundingClientRect().left;
      var labelRight = yLabel.getBoundingClientRect().right - origin;
      var tickLeft = Math.min.apply(null, ticks.map(function (el) {
        return el.getBoundingClientRect().left - origin;
      }));
      var measured = {
        label: yLabel.textContent,
        tickCount: ticks.length,
        labelRight: labelRight,
        tickLeft: tickLeft,
        gap: tickLeft - labelRight,
        axisGap: ${PLOT_EXPORT.left} - labelRight,
        width: Number(svg.getAttribute("width")),
        height: Number(svg.getAttribute("height"))
      };
      wrapper.remove();
      return measured;
    })()`);
    assert.equal(geometry.label, "Allocation");
    assert.ok(geometry.tickCount >= 3, "the exported slide drew no y tick labels");
    assert.equal(geometry.width, 960);
    assert.equal(geometry.height, 606);
    assert.ok(geometry.gap >= 16,
      "the y-axis label is too close to the y tick labels: " + JSON.stringify(geometry));
    assert.ok(geometry.axisGap >= 32,
      "the y-axis label is too close to the plot axis: " + JSON.stringify(geometry));

    await installClipboardCapture(browser);
    await clickPage(browser, '.report-areagrid .report-area .report-plot-copy');
    await until(browser, "document.getElementById('pact-toast') && document.getElementById('pact-toast').textContent === 'Copied plot to clipboard'",
      "a successful copy never confirmed with the toast");
    assert.equal(await browser.evaluate("document.getElementById('pact-toast').classList.contains('is-on')"), true);
    await until(browser, "!!window.__plotBlob", "the clipboard write never received a PNG blob");

    const png = await browser.evaluate(`(function () {
      return window.__plotBlob.arrayBuffer().then(function (buffer) {
        var blob = new Blob([buffer], { type: "image/png" });
        return createImageBitmap(blob).then(function (bitmap) {
          var canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          var context = canvas.getContext("2d");
          context.drawImage(bitmap, 0, 0);
          var corner = [].slice.call(context.getImageData(5, 5, 1, 1).data);
          var pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
          var paper = 0, dark = 0, coloured = 0, total = 0;
          var palette = ${JSON.stringify(PALETTES.paired)};
          function near(data, i, hex) {
            var r = parseInt(hex.slice(1, 3), 16);
            var g = parseInt(hex.slice(3, 5), 16);
            var b = parseInt(hex.slice(5, 7), 16);
            return Math.abs(data[i] - r) <= 6 && Math.abs(data[i + 1] - g) <= 6 && Math.abs(data[i + 2] - b) <= 6;
          }
          for (var i = 0; i < pixels.length; i += 4) {
            total++;
            var r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
            if (r > 245 && g > 245 && b > 245) paper++;
            if (r < 80 && g < 100 && b < 110) dark++;
            var matched = false;
            for (var p = 0; p < palette.length && !matched; p++) matched = near(pixels, i, palette[p]);
            if (matched) coloured++;
          }
          return {
            width: bitmap.width,
            height: bitmap.height,
            corner: corner,
            paperShare: paper / total,
            darkShare: dark / total,
            colouredShare: coloured / total,
            type: window.__plotBlob.type
          };
        });
      });
    })()`);
    assert.equal(png.type, "image/png");
    assert.equal(png.width, PLOT_EXPORT.width * PLOT_EXPORT.scale);
    assert.equal(png.width, 2880);
    assert.equal(png.height, 1818);
    assert.ok(png.corner[0] >= 250 && png.corner[1] >= 250 && png.corner[2] >= 250,
      "the PNG paper background is not light: " + JSON.stringify(png.corner));
    assert.ok(png.paperShare > 0.5, "the PNG is not mostly light paper: " + png.paperShare);
    assert.ok(png.darkShare > 0.0005, "the PNG has no dark ink: " + png.darkShare);
    assert.ok(png.colouredShare > 0.001, "the PNG carries no project palette fills: " + png.colouredShare);

    const afterCopy = await browser.evaluate(`(function () {
      return {
        view: document.querySelector('.report-nav__item[aria-current] .stack__name').textContent.trim(),
        cards: document.querySelectorAll('.report-areagrid .report-area').length,
        panels: document.querySelectorAll('.panel').length
      };
    })()`);
    assert.equal(afterCopy.view, "By tag");
    assert.equal(afterCopy.cards, 3);
    assert.equal(afterCopy.panels, 0, "copying a plot opened a panel");
    assert.equal(fs.readFileSync(app.configFile, "utf8"), configBefore,
      "copying a plot changed the saved view settings");

    /* --- A refused clipboard falls back to a named PNG download ---------- */
    await browser.evaluate(`(function () {
      window.__downloads = [];
      var nativeClick = HTMLAnchorElement.prototype.click;
      if (!window.__nativeAnchorClick) window.__nativeAnchorClick = nativeClick;
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) {
          window.__downloads.push({ download: this.download, href: this.href });
          return;
        }
        return window.__nativeAnchorClick.call(this);
      };
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { write: function () { return Promise.reject(new Error("denied")); } }
      });
      return true;
    })()`);
    const secondCard = await browser.evaluate(`(function () {
      var card = [].slice.call(document.querySelectorAll('.report-areagrid .report-area'))
        .find(function (c) { return c.querySelector('.report-card__key').textContent === 'skill'; });
      if (!card) return false;
      card.querySelector('.report-plot-copy').click();
      return true;
    })()`);
    assert.equal(secondCard, true, "the skill card is missing");
    await until(browser, `/downloaded pact-project-allocation-by-skill-tags\\.png instead\\./.test(document.getElementById('pact-toast').textContent)`,
      "a refused clipboard never explained the download fallback");
    const downloads = await browser.evaluate("window.__downloads.slice()");
    assert.deepEqual(downloads.map((d) => d.download), ["pact-project-allocation-by-skill-tags.png"]);
    assert.match(downloads[0].href, /^blob:/);

    /* --- An absent clipboard API falls back for the no-key card too ------ */
    await browser.evaluate(`(function () {
      window.__downloads = [];
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
      return true;
    })()`);
    const noKeyCard = await browser.evaluate(`(function () {
      var card = [].slice.call(document.querySelectorAll('.report-areagrid .report-area'))
        .find(function (c) { return c.querySelector('.report-card__key').textContent === 'No key'; });
      if (!card) return false;
      card.querySelector('.report-plot-copy').click();
      return true;
    })()`);
    assert.equal(noKeyCard, true, "the No key card is missing");
    await until(browser, `/Clipboard images are not available here - downloaded pact-project-allocation-by-tag\\.png instead\\./.test(document.getElementById('pact-toast').textContent)`,
      "an unavailable clipboard never explained the download fallback");
    const noKeyDownloads = await browser.evaluate("window.__downloads.slice()");
    assert.deepEqual(noKeyDownloads.map((d) => d.download), ["pact-project-allocation-by-tag.png"]);

    /* --- By project and Utilisation copy their own plots too ------------- */
    await installClipboardCapture(browser);
    await clickNav(browser, "By project");
    await clickPage(browser, '.report-mode[aria-label="Display"] .report-mode__btn[data-mode="area"]');
    await until(browser, "!!document.querySelector('.report-area .report-plot-copy')", "By project Area never drew its copy control");
    await clickPage(browser, '.report-area .report-plot-copy');
    await until(browser, "!!window.__plotBlob", "By project copy never wrote a PNG to the clipboard");
    const projectWidth = await browser.evaluate(`(function () {
      return window.__plotBlob.arrayBuffer().then(function (buffer) {
        return createImageBitmap(new Blob([buffer], { type: "image/png" })).then(function (bitmap) { return bitmap.width; });
      });
    })()`);
    assert.equal(projectWidth, PLOT_EXPORT.width * PLOT_EXPORT.scale);

    await browser.evaluate(`(function () { window.__plotBlob = null; return true; })()`);
    await clickNav(browser, "Utilisation");
    await until(browser, "!!document.querySelector('.report-allocationcard .report-plot-copy')", "Utilisation never drew its copy control");
    await clickPage(browser, '.report-allocationcard .report-plot-copy');
    await until(browser, "!!window.__plotBlob", "Utilisation copy never wrote a PNG to the clipboard");
    const utilisationWidth = await browser.evaluate(`(function () {
      return window.__plotBlob.arrayBuffer().then(function (buffer) {
        return createImageBitmap(new Blob([buffer], { type: "image/png" })).then(function (bitmap) { return bitmap.width; });
      });
    })()`);
    assert.equal(utilisationWidth, PLOT_EXPORT.width * PLOT_EXPORT.scale);
  } finally {
    await browser.kill();
  }
});

test("copied Cost plots carry the currency in the title and grouped numeric ticks", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  try {
    await openApp(browser, app.base, 1400, 900, ".report-areagrid .report-area .report-plot-copy",
      "/report.html");
    await until(browser, chartsFitted(), "the By tag area charts never fitted their cards");
    await clickPage(browser, '.report-mode__btn[data-measure="cost"]');
    await until(browser, "document.querySelector('.report__heading').textContent.trim() === 'Cost by tag (CHF)'",
      "By tag Cost never drew");
    await until(browser, chartsFitted(), "the By tag Cost charts never fitted their cards");
    await installClipboardCapture(browser);
    await browser.evaluate(`(function () {
      window.__svgText = null;
      if (!window.__NativeBlob) window.__NativeBlob = window.Blob;
      window.Blob = function (parts, opts) {
        if (opts && typeof opts.type === "string" && opts.type.indexOf("image/svg+xml") === 0) {
          window.__svgText = String(parts[0]);
        }
        return new window.__NativeBlob(parts, opts);
      };
      window.Blob.prototype = window.__NativeBlob.prototype;
      return true;
    })()`);
    const copied = await browser.evaluate(`(function () {
      var card = [].slice.call(document.querySelectorAll('.report-areagrid .report-area'))
        .find(function (c) { return c.querySelector('.report-card__key').textContent === 'api'; });
      if (!card) return false;
      card.querySelector('.report-plot-copy').click();
      return true;
    })()`);
    assert.equal(copied, true, "the api Cost plot card is missing");
    await until(browser, "!!window.__svgText", "the Cost plot copy never built its SVG");
    const tagSvg = await browser.evaluate("window.__svgText");
    assert.ok(tagSvg.includes(">Project cost by API tags (CHF)<"),
      "the By tag Cost plot title is missing the currency");
    assert.ok(tagSvg.includes(">Cost<"), "the By tag Cost plot y-axis label is missing");
    assert.ok(tagSvg.includes("’"), "the By tag Cost plot ticks are not grouped whole numbers");
    assert.equal(/>CHF /.test(tagSvg), false, "the By tag Cost plot ticks repeat the currency code");

    await browser.evaluate("window.__svgText = null;");
    await clickNav(browser, "By project");
    await clickPage(browser, '.report-mode__btn[data-measure="cost"]');
    await clickPage(browser, '.report-mode[aria-label="Display"] .report-mode__btn[data-mode="area"]');
    await until(browser, "document.querySelector('.report__heading').textContent.trim() === 'Cost by project (CHF)' && !!document.querySelector('.report-area .report-plot-copy')",
      "By project Cost Area never drew");
    await until(browser, chartsFitted(), "the By project Cost chart never fitted its card");
    await clickPage(browser, '.report-area .report-plot-copy');
    await until(browser, "!!window.__svgText", "the By project Cost plot copy never built its SVG");
    const projectSvg = await browser.evaluate("window.__svgText");
    assert.ok(projectSvg.includes(">Cost by project (CHF)<"),
      "the By project Cost plot title is missing the currency");
    assert.ok(projectSvg.includes(">Cost<"), "the By project Cost plot y-axis label is missing");
    assert.ok(projectSvg.includes("’"), "the By project Cost plot ticks are not grouped whole numbers");
    assert.equal(/>CHF /.test(projectSvg), false,
      "the By project Cost plot ticks repeat the currency code");
  } finally {
    await browser.kill();
  }
});

test("plot card heads match table card heads and do not grow on reveal", { skip: SKIP }, async () => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  const measurePlot = (selector) => browser.evaluate(`(function () {
    var cards = [].slice.call(document.querySelectorAll(${JSON.stringify(selector)}));
    return cards.map(function (card) {
      var head = card.querySelector('.report-card__head');
      var key = card.querySelector('.report-card__key');
      var button = head.querySelector('.report-plot-copy');
      function rect(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      }
      return {
        key: key.textContent,
        headRect: rect(head),
        keyRect: rect(key),
        buttonRect: rect(button),
        paddingRight: parseFloat(getComputedStyle(head).paddingRight)
      };
    });
  })()`);
  const measureTableHeads = (selector) => browser.evaluate(`(function () {
    return [].slice.call(document.querySelectorAll(${JSON.stringify(selector)})).map(function (head) {
      return head.getBoundingClientRect().height;
    });
  })()`);
  const assertNoGrowth = async (where, card) => {
    const center = {
      x: (card.headRect.left + card.headRect.right) / 2,
      y: (card.headRect.top + card.headRect.bottom) / 2
    };
    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: center.x, y: center.y, button: "none" });
    await until(browser, "getComputedStyle(document.querySelector('.report-card__head:hover .report-plot-copy')).opacity === '1'",
      where + ": hovering the plot head never revealed the copy control");
    const hovered = await measurePlot(".report-area, .report-allocationcard");
    const hoveredCard = hovered.find((entry) => Math.abs(entry.headRect.top - card.headRect.top) < 1 &&
      Math.abs(entry.headRect.left - card.headRect.left) < 1);
    assert.ok(hoveredCard, where + ": the hovered plot card disappeared");
    assert.deepEqual(hoveredCard.headRect, card.headRect, where + ": hovering grew or moved the plot card head");
    assert.deepEqual(hoveredCard.keyRect, card.keyRect, where + ": hovering moved the key");

    await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2, button: "none" });
    await browser.evaluate(`(function () {
      document.querySelector('.report-card__head .report-plot-copy').focus();
      return true;
    })()`);
    await until(browser, "getComputedStyle(document.querySelector('.report-card__head .report-plot-copy')).opacity === '1'",
      where + ": focusing the copy control never revealed it");
    const focused = await measurePlot(".report-area, .report-allocationcard");
    const focusedCard = focused.find((entry) => Math.abs(entry.headRect.top - card.headRect.top) < 1 &&
      Math.abs(entry.headRect.left - card.headRect.left) < 1);
    assert.ok(focusedCard, where + ": the focused plot card disappeared");
    assert.deepEqual(focusedCard.headRect, card.headRect, where + ": focusing grew or moved the plot card head");
    await browser.evaluate(`(function () { document.querySelector('.report-card__head .report-plot-copy').blur(); return true; })()`);
  };
  const assertMatchesTableHead = (where, measured, tableHeight) => {
    for (const card of measured) {
      assert.ok(Math.abs(card.headRect.height - tableHeight) <= 0.5,
        where + " " + card.key + ": plot head height " + card.headRect.height + " != table head " + tableHeight);
      assert.ok(card.paddingRight >= card.buttonRect.width + 8,
        where + " " + card.key + ": plot head reserves " + card.paddingRight + "px, less than the copy control needs");
      assert.ok(card.buttonRect.right <= card.headRect.right + 0.5, where + " " + card.key + ": copy control overhangs the head");
      assert.ok(card.buttonRect.left >= card.keyRect.right - 0.5, where + " " + card.key + ": copy control overlaps the key");
    }
  };
  try {
    for (const [width, height] of [[1400, 900], [1280, 720], [1366, 768]]) {
      const where = width + "x" + height;
      await openApp(browser, app.base, width, height, ".report-nav__item", "/report.html");
      await clickNav(browser, "By tag");
      await until(browser, "!!document.querySelector('.report-mode[aria-label=\"Display\"]')", where + ": By tag Display control is missing");

      await clickPage(browser, '.report-mode[aria-label="Display"] .report-mode__btn[data-mode="table"]');
      await until(browser, "!!document.querySelector('.report-tagcards .report-card__head')", where + ": By tag Table never drew");
      const tagTableHeads = await measureTableHeads(".report-tagcards .report-card__head");
      assert.ok(tagTableHeads.length > 0, where + ": By tag Table has no card heads");
      assert.ok(tagTableHeads.every((value) => Math.abs(value - tagTableHeads[0]) < 0.01),
        where + ": By tag table card heads differ in height");
      const tableHeight = tagTableHeads[0];

      await clickPage(browser, '.report-mode[aria-label="Display"] .report-mode__btn[data-mode="area"]');
      await until(browser, "!!document.querySelector('.report-areagrid .report-area .report-plot-copy')", where + ": By tag Area never drew");
      await until(browser, chartsFitted(), where + ": By tag area charts never fitted");
      const tagPlot = await measurePlot(".report-areagrid .report-area");
      assert.equal(tagPlot.length, 3, where + ": By tag Area cards");
      assertMatchesTableHead(where + " By tag", tagPlot, tableHeight);
      await assertNoGrowth(where + " By tag", tagPlot[0]);

      await clickNav(browser, "By project");
      await until(browser, "!!document.querySelector('.report-mode[aria-label=\"Display\"]')", where + ": By project Display control is missing");
      await clickPage(browser, '.report-mode[aria-label="Display"] .report-mode__btn[data-mode="area"]');
      await until(browser, "!!document.querySelector('.report-area .report-plot-copy')", where + ": By project Area never drew");
      await until(browser, chartsFitted(), where + ": By project area chart never fitted");
      const projectPlot = await measurePlot(".report-area");
      assert.ok(projectPlot.length > 0, where + ": By project Area has no card");
      assertMatchesTableHead(where + " By project", projectPlot, tableHeight);
      await assertNoGrowth(where + " By project", projectPlot[0]);

      await clickNav(browser, "Utilisation");
      await until(browser, "!!document.querySelector('.report-allocationcard .report-plot-copy')", where + ": Utilisation never drew");
      await until(browser, chartsFitted(), where + ": Utilisation chart never fitted");
      const utilisationPlot = await measurePlot(".report-allocationcard");
      assert.ok(utilisationPlot.length > 0, where + ": Utilisation has no card");
      assertMatchesTableHead(where + " Utilisation", utilisationPlot, tableHeight);
      await assertNoGrowth(where + " Utilisation", utilisationPlot[0]);
    }
  } finally {
    await browser.kill();
  }
});
