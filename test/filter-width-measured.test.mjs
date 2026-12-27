/*
 * The top-bar Filter's width, measured in a browser: a typed term of the shape
 * `person tag: function: Business Analyst` (38 characters) is the longest a
 * person types, and it must sit whole inside the editable text area rather
 * than scroll under the caret. At the bar's 13px Archivo medium it measures
 * about 225px, so the input's box is 16rem (256px) - 240px of text after the
 * 8px side padding - with a small margin to spare.
 *
 * The bar keeps its own width: the wider control must not wrap the bar's one
 * row or push the page sideways at 1280x720 and 1366x768. A bar too narrow to
 * hold its instruments scrolls inside itself, which is the top bar's own
 * overflow-x rule, not the page's.
 *
 * The browser comes from `test-support/browser.mjs`, which skips - saying which
 * piece is missing, never passing on nothing - where the machine has no Chrome
 * or Chromium, or a Node without a WebSocket client.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp } from "../test-support/browser.mjs";

const tempDir = scratch("filter-width-browser");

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

// The longest typed term the field has to hold whole.
const SAMPLE = "person tag: function: Business Analyst";
// What is left of the box for text after the 8px side padding, which the
// sample must fit inside with slack for a slightly longer term.
const SLACK = 8;

const MEASURE = `(function (sample) {
  var input = document.getElementById('filter-input');
  var clear = document.getElementById('filter-clear');
  var scope = document.getElementById('filter-scope');
  var filter = document.getElementById('filter');
  var bar = document.querySelector('.topbar');
  var instruments = document.querySelector('.topbar__instruments');
  if (!input || !clear || !scope || !filter || !bar || !instruments) return null;
  var rect = function (el) { return el.getBoundingClientRect(); };
  var s = getComputedStyle(input);
  var canvas = document.createElement('canvas');
  var ctx = canvas.getContext('2d');
  ctx.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily;
  var textW = ctx.measureText(sample).width;
  var box = rect(input);
  var contentW = box.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)
    - parseFloat(s.borderLeftWidth) - parseFloat(s.borderRightWidth);
  input.value = sample;
  var typed = { scrollWidth: input.scrollWidth, clientWidth: input.clientWidth };
  // The clear and Look in controls sit in the same control as the input; read
  // their rects with the sample typed so nothing moved when the text was long.
  var fr = rect(filter);
  var cr = rect(clear);
  var sr = rect(scope);
  input.value = '';
  var controls = [].slice.call(instruments.children).map(function (el) {
    var r = rect(el);
    return { name: el.className, top: +r.top.toFixed(2), bottom: +r.bottom.toFixed(2),
      left: +r.left.toFixed(2), right: +r.right.toFixed(2) };
  });
  var doc = document.documentElement;
  return {
    textW: textW,
    contentW: contentW,
    boxW: box.width,
    padding: parseFloat(s.paddingLeft) + parseFloat(s.paddingRight),
    typed: typed,
    filter: { left: fr.left, right: fr.right, top: fr.top, bottom: fr.bottom },
    clear: { left: cr.left, right: cr.right, top: cr.top, bottom: cr.bottom },
    scope: { left: sr.left, right: sr.right, top: sr.top, bottom: sr.bottom,
      text: scope.textContent,
      clipped: scope.scrollWidth > scope.clientWidth + 0.5 },
    bar: { height: rect(bar).height, scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth,
      overflowX: getComputedStyle(bar).overflowX },
    controls: controls,
    page: {
      innerWidth: window.innerWidth,
      docScrollWidth: doc.scrollWidth,
      docClientWidth: doc.clientWidth,
      bodyScrollWidth: document.body.scrollWidth
    }
  };
})(${JSON.stringify(SAMPLE)})`;

for (const [width, height] of [[1280, 720], [1366, 768]]) {
  const at = width + "x" + height;

  test("the Filter holds the long typed term at " + at, { skip: SKIP }, async () => {
    const base = await startApp();
    const browser = await launch(path.join(tempDir(), "profile"));
    try {
      await openApp(browser, base, width, height, ".filter__input", "/");

      const seen = await browser.evaluate(MEASURE);
      assert.ok(seen, at + ": the Filter was not measured");

      // The sample fits the editable text area, with a small margin over it, and
      // the input itself does not scroll to show it.
      assert.ok(seen.textW > 200, at + ": the sample measured " + seen.textW + "px of text");
      assert.ok(seen.contentW >= seen.textW + SLACK,
        at + ": the sample needs " + seen.textW.toFixed(2) + "px and the field offers " +
        seen.contentW.toFixed(2) + "px, not " + SLACK + "px more");
      assert.ok(seen.typed.scrollWidth <= seen.typed.clientWidth + 0.5,
        at + ": typing the sample scrolls the input (" + seen.typed.scrollWidth + "px of content in " +
        seen.typed.clientWidth + "px)");
      // It is not over-widened past what the term needs: no more than a term's
      // worth (~60px) of slack beyond the sample.
      assert.ok(seen.contentW - seen.textW <= 60,
        at + ": the field offers " + (seen.contentW - seen.textW).toFixed(2) + "px of slack for a " +
        seen.textW.toFixed(2) + "px sample");

      // The clear and Look in controls stay inside the same control, aligned to
      // its height, and the Look in summary is not cut.
      for (const [name, part] of [["clear", seen.clear], ["scope", seen.scope]]) {
        assert.ok(part.top >= seen.filter.top - 0.5 && part.bottom <= seen.filter.bottom + 0.5,
          at + ": the " + name + " control is outside the Filter's height");
        assert.ok(part.left >= seen.filter.left - 0.5 && part.right <= seen.filter.right + 0.5,
          at + ": the " + name + " control is outside the Filter's width");
      }
      assert.equal(seen.scope.text, "in 3 areas", at + ": the scope no longer reads its default summary");
      assert.equal(seen.scope.clipped, false, at + ": the scope summary is cut inside the wider Filter");

      // One row: every instrument shares the bar's vertical centre and the bar
      // keeps its own height rather than growing to wrap a second line.
      assert.ok(Math.abs(seen.bar.height - 48) <= 0.5, at + ": the bar is " + seen.bar.height + "px tall, not 48px");
      const centres = seen.controls.map((c) => (c.top + c.bottom) / 2);
      const spread = Math.max(...centres) - Math.min(...centres);
      assert.ok(spread <= 0.5, at + ": the bar's controls do not share one row (centres spread " + spread + "px)");

      // The page itself does not scroll sideways: a bar wider than the window
      // stays inside the bar's own overflow-x scroller.
      assert.ok(seen.page.docScrollWidth <= seen.page.innerWidth,
        at + ": the document is " + seen.page.docScrollWidth + "px wide in a " + seen.page.innerWidth + "px window");
      assert.ok(seen.page.bodyScrollWidth <= seen.page.innerWidth,
        at + ": the body is " + seen.page.bodyScrollWidth + "px wide in a " + seen.page.innerWidth + "px window");
      assert.equal(seen.bar.overflowX, "auto", at + ": the bar has no scroller of its own for an over-wide row");
    } finally {
      await browser.kill();
    }
  });
}
