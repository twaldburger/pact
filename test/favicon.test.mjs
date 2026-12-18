/*
 * PACT's favicon: the browser tab's only mark. One standalone SVG, linked from
 * both pages and served by the static route with its own content type.
 *
 * The geometry is settled (a 32x32 ink tile holding three equal-height paper
 * Assignment blocks, a right-aligned Timeline stagger), so it is held here
 * exactly: shortest bar on top, longest on bottom, all sharing the right edge.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("favicon");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "..", "public");
const FAVICON = path.join(PUBLIC, "favicon.svg");

/* --- the two pages link it ------------------------------------------------- */

test("both pages link the one favicon, and the bar markup is untouched", () => {
  const index = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  const report = fs.readFileSync(path.join(PUBLIC, "report.html"), "utf8");
  [index, report].forEach((html) => {
    assert.match(html, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/);
    assert.match(html, /<header class="topbar" id="topbar"><\/header>/);
  });
});

/* --- the mark's settled geometry ------------------------------------------ */

test("the favicon is a standalone SVG with the exact settled geometry", () => {
  const svg = fs.readFileSync(FAVICON, "utf8");
  assert.match(svg, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 32 32"/);
  assert.doesNotMatch(svg, /href=|@import|url\(|<style/, "the mark carries no external asset");
  // The ink tile: the whole 32x32 canvas, rounded, in the app's ink.
  assert.match(svg, /<rect x="0" y="0" width="32" height="32" rx="4" fill="#16323A"\/>/);
  // Three equal-height paper bars, 2-unit gaps, all ending at x=27.
  const bars = [
    '<rect x="15" y="5" width="12" height="6" rx="1.8" fill="#FBFBFA"/>',
    '<rect x="10" y="13" width="17" height="6" rx="1.8" fill="#FBFBFA"/>',
    '<rect x="5" y="21" width="22" height="6" rx="1.8" fill="#FBFBFA"/>'
  ];
  bars.forEach((bar) => assert.ok(svg.includes(bar), "missing bar " + bar));
  // Shortest on top, longest on bottom, all sharing the right edge x=27, and
  // equal 5-unit margins all round.
  const rects = [...svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g)]
    .map((m) => m.slice(1).map(Number))
    .filter(([, , , h]) => h === 6);
  assert.equal(rects.length, 3);
  rects.forEach(([x, , w]) => assert.equal(x + w, 27, "a bar does not end at x=27"));
  assert.ok(rects[0][2] < rects[1][2] && rects[1][2] < rects[2][2], "the bars are not staggered");
  assert.equal(rects[0][1], 5);
  assert.equal(rects[2][1] + 6, 27);
});

/* --- the static route serves it ------------------------------------------- */

function startServer() {
  const dir = tempDir();
  const store = createStore(path.join(dir, "default.pact.json"));
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ base: "http://127.0.0.1:" + server.address().port, server: server });
    });
  });
}

const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

test("the server serves /favicon.svg as image/svg+xml with the file body", async () => {
  const started = await startServer();
  servers.push(started.server);
  const res = await fetch(started.base + "/favicon.svg");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/svg+xml");
  assert.equal(await res.text(), fs.readFileSync(FAVICON, "utf8"));
});
