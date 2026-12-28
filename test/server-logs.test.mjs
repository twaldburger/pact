/*
 * The server-side log tail behind the Server logs dock: a bounded in-memory
 * buffer from startup, shared by every reader, with a live level, clear and a
 * same-origin stream. The privacy rules are the terminal log's own, asserted
 * against what /api/logs actually returns at Info and Debug.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { createLog, TAIL_LIMIT, BODY_LIMIT, REDACTED } from "../lib/log.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { tokenRunner } from "../test-support/azure-cli.mjs";

const tempDir = scratch("server-logs");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";
const TOKEN_PARTS = [
  TOKEN,
  TOKEN.slice(0, 16),
  TOKEN.slice(16),
  Buffer.from(":" + TOKEN, "utf8").toString("base64")
];
const ORGANIZATION = "https://dev.azure.com/example";
const QUERY_SECRET = "pact-query-secret-7f3a";
const BACKLOGS = {
  count: 4,
  value: [
    { id: "Microsoft.RequirementCategory", name: "Stories", rank: 1, workItemTypes: [{ name: "User Story" }] },
    { id: "Microsoft.FeatureCategory", name: "Features", rank: 2, workItemTypes: [{ name: "Feature" }] },
    { id: "Microsoft.EpicCategory", name: "Epics", rank: 3, workItemTypes: [{ name: "Epic" }] }
  ]
};
const TYPES = { count: 3, value: [{ name: "Epic" }, { name: "Feature" }, { name: "User Story" }] };

function adoStub() {
  const reply = (status, body) => ({
    status: status,
    headers: { get: () => "application/json" },
    text: async () => JSON.stringify(body)
  });
  const fetchImpl = async (url) => {
    const pathname = new URL(url).pathname;
    if (pathname === "/example/_apis/projects/PACT") return reply(200, { id: "proj-1", name: "PACT" });
    if (pathname === "/example/_apis/projects/proj-1/teams") {
      return reply(200, { count: 1, value: [{ id: "team-1", name: "PACT Team" }] });
    }
    if (pathname === "/example/PACT/PACT%20Team/_apis/work/backlogs") return reply(200, BACKLOGS);
    if (pathname === "/example/PACT/_apis/work/backlogs") return reply(200, BACKLOGS);
    if (pathname === "/example/PACT/_apis/wit/workitemtypes") return reply(200, TYPES);
    return reply(404, {});
  };
  return fetchImpl;
}

const servers = [];
const openRequests = [];
after(() => {
  openRequests.forEach((req) => { try { req.destroy(); } catch (_) { /* gone */ } });
  return Promise.all(servers.map((server) => new Promise((done) => server.close(done))));
});

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function settle() {
  await delay(25);
}

async function start(options) {
  const settings = options || {};
  const dir = tempDir();
  const store = createStore(path.join(dir, "plan.json"));
  const terminal = [];
  const log = createLog(Object.assign(
    { write: (line) => terminal.push(line), note: () => {} },
    settings.env !== undefined ? { env: settings.env } : { level: settings.level || "info" }
  ));
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: adoStub(),
    azRunner: tokenRunner(TOKEN),
    log: log
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, terminal: terminal };
}

async function request(base, method, urlPath, headers, body) {
  const options = { method: method, headers: headers || {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = options.headers["content-type"] || "application/json";
  if (body !== undefined) options.body = JSON.stringify(body);
  const res = await fetch(base + urlPath, options);
  const text = await res.text();
  await settle();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = null; }
  return { status: res.status, text: text, json: json };
}

async function waitUntil(check, message) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (check()) return;
    await delay(10);
  }
  throw new Error(message);
}

function openStream(base, headers) {
  return new Promise((resolve, reject) => {
    const at = new URL(base);
    const req = http.request({
      host: at.hostname,
      port: at.port,
      path: "/api/logs/stream",
      method: "GET",
      headers: headers || {}
    }, (res) => {
      const events = [];
      let buffer = "";
      let ended = false;
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        buffer += chunk;
        let atFrame;
        while ((atFrame = buffer.indexOf("\n\n")) !== -1) {
          const frame = buffer.slice(0, atFrame);
          buffer = buffer.slice(atFrame + 2);
          const dataLine = frame.split("\n").find((line) => line.startsWith("data: "));
          if (!dataLine) continue;
          try { events.push(JSON.parse(dataLine.slice(6))); } catch (_) { /* ignore */ }
        }
      });
      res.on("end", () => { ended = true; });
      res.on("error", () => { ended = true; });
      resolve({ req: req, res: res, events: events, ended: () => ended });
    });
    req.on("error", reject);
    req.end();
    openRequests.push(req);
  });
}

// --- the bounded tail itself ----------------------------------------------

test("the rendered-line tail is bounded and keeps the newest lines", () => {
  const log = createLog({ level: "info", write: () => {} });
  for (let i = 0; i < TAIL_LIMIT; i += 1) {
    const id = log.nextId();
    log.requestStart({ id: id, method: "GET", path: "/api/ado/links" });
    log.requestClose({ id: id, method: "GET", path: "/api/ado/links", status: 200, ms: 1 });
  }
  let lines = log.tail();
  assert.equal(lines.length, TAIL_LIMIT, "the tail grew past its bound");
  assert.match(lines[lines.length - 1], /api\s+GET\s+200\s+1ms\s+\/api\/ado\/links$/);
  const firstId = lines[0].slice(4 + 12 + 1, 4 + 12 + 1 + 4);
  assert.notEqual(firstId, "0001", "the tail kept the oldest lines instead of the newest");

  // A debug body's continuation lines are lines of the rendered tail too.
  const debug = createLog({ level: "debug", write: () => {}, tailLimit: 2 });
  debug.ado({ id: "0001", method: "POST", path: ORGANIZATION + "/x", status: 200, ms: 1,
    sent: "{\"q\":1}", received: "{\"ok\":true}" });
  assert.equal(debug.tail().length, 2);
  assert.match(debug.tail()[1], /^\s+response:/);
});

test("a debug body longer than the limit is truncated in the tail as in the terminal", () => {
  const terminal = [];
  const log = createLog({ level: "debug", write: (line) => terminal.push(line) });
  const long = "x".repeat(BODY_LIMIT + 100);
  log.ado({ id: "0001", method: "POST", path: ORGANIZATION + "/x", status: 200, ms: 1, received: long });
  const tail = log.tail().join("\n");
  assert.equal(tail, terminal.join("\n"), "the tail and terminal diverged");
  assert.match(tail, /truncated: 100 of /);
  assert.equal(tail.includes(long), false);
});

// --- startup, sharing and the endpoints -----------------------------------

test("the tail records from startup, before any reader asks, and only ADO endpoint lines", async () => {
  const app = await start();
  // Nothing has touched /api/logs yet: an ordinary ADO endpoint request runs.
  const links = await request(app.base, "GET", "/api/ado/links");
  assert.equal(links.status, 200);
  await request(app.base, "GET", "/api/plan");
  await request(app.base, "GET", "/api/view");
  await request(app.base, "GET", "/api/help/features");

  const first = await request(app.base, "GET", "/api/logs");
  assert.equal(first.status, 200);
  assert.equal(first.json.level, "info");
  assert.equal(first.json.limit, TAIL_LIMIT);
  assert.equal(first.json.lines.length, 2, first.text);
  assert.match(first.json.lines[0], /┌─ .* api GET\s+\.\.\./);
  assert.match(first.json.lines[1], /└─ .* api GET\s+200/);
  assert.equal(first.json.lines.join("\n").includes("/api/plan"), false, "a non-ADO request entered the tail");

  // The same tail answers another reader, and reading it added nothing.
  const second = await request(app.base, "GET", "/api/logs");
  assert.deepEqual(second.json.lines, first.json.lines);
  assert.deepEqual(app.terminal, first.json.lines, "the terminal and the server tail differ");
});

test("changing the level is live for both terminal and tail, and Clear empties only the tail buffer", async () => {
  const app = await start({ env: { PACT_LOG: "off" } });
  const initial = await request(app.base, "GET", "/api/logs");
  assert.deepEqual(initial.json, { level: "off", lines: [], failed: [], limit: TAIL_LIMIT });
  assert.deepEqual(app.terminal, []);

  const on = await request(app.base, "POST", "/api/logs/level", {}, { level: "debug" });
  assert.equal(on.status, 200);
  assert.equal(on.json.level, "debug");
  assert.equal((await request(app.base, "GET", "/api/logs")).json.level, "debug");

  await request(app.base, "GET", "/api/ado/links?archived=1&token=" + QUERY_SECRET);
  const debugState = await request(app.base, "GET", "/api/logs");
  assert.equal(debugState.json.lines.length, 2, debugState.text);
  assert.equal(debugState.json.lines[0].includes("archived=1"), true, "live Debug did not include the query");
  assert.equal(debugState.json.lines[0].includes("token=" + REDACTED), true);
  assert.equal(debugState.json.lines[0].includes(QUERY_SECRET), false);
  assert.deepEqual(app.terminal, debugState.json.lines, "the terminal did not follow the live level");

  const off = await request(app.base, "POST", "/api/logs/level", {}, { level: "off" });
  assert.equal(off.json.level, "off");
  const before = app.terminal.length;
  await request(app.base, "GET", "/api/ado/links");
  assert.equal(app.terminal.length, before, "off still printed to the terminal");
  assert.equal((await request(app.base, "GET", "/api/logs")).json.lines.length, 2, "off still appended to the tail");

  const bad = await request(app.base, "POST", "/api/logs/level", {}, { level: "verbose" });
  assert.equal(bad.status, 400);
  assert.equal((await request(app.base, "GET", "/api/logs")).json.level, "off", "a refused level changed the live level");

  await request(app.base, "POST", "/api/logs/level", {}, { level: "info" });
  await request(app.base, "GET", "/api/ado");
  assert.equal((await request(app.base, "GET", "/api/logs")).json.lines.length, 4);
  const cleared = await request(app.base, "POST", "/api/logs/clear", {}, {});
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.json.lines, []);
  assert.equal(cleared.json.level, "info", "Clear changed the level");
  assert.deepEqual((await request(app.base, "GET", "/api/logs")).json.lines, []);

  // Clear only emptied the buffer: the terminal keeps its history and new
  // requests record again at the selected level.
  assert.equal(app.terminal.length, 4);
  await request(app.base, "GET", "/api/ado/links");
  assert.equal((await request(app.base, "GET", "/api/logs")).json.lines.length, 2);
  assert.equal(app.terminal.length, 6);
});

test("the live stream starts with a snapshot and pushes appends, level changes and clears", async () => {
  const app = await start();
  const stream = await openStream(app.base);
  try {
    await waitUntil(() => stream.events.length > 0, "the stream never sent its snapshot");
    assert.equal(stream.events[0].type, "snapshot");
    assert.equal(stream.events[0].level, "info");
    assert.deepEqual(stream.events[0].lines, []);

    await request(app.base, "GET", "/api/ado/links");
    await waitUntil(() => stream.events.filter((event) => event.type === "append")
      .reduce((total, event) => total + event.lines.length, 0) >= 2,
    "the stream never pushed new lines");
    const appended = stream.events.filter((event) => event.type === "append")
      .reduce((all, event) => all.concat(event.lines), []);
    assert.equal(appended.length, 2);

    await request(app.base, "POST", "/api/logs/level", {}, { level: "debug" });
    await waitUntil(() => stream.events.some((event) => event.type === "level"), "the stream never pushed a level change");
    assert.equal(stream.events.find((event) => event.type === "level").level, "debug");

    await request(app.base, "POST", "/api/logs/clear", {}, {});
    await waitUntil(() => stream.events.some((event) => event.type === "clear"), "the stream never pushed a clear");
    assert.deepEqual(stream.events.find((event) => event.type === "clear").lines, []);
  } finally {
    stream.req.destroy();
  }
});

test("the state and stream carry failed flags beside the rendered lines at Info and Debug", async () => {
  for (const level of ["info", "debug"]) {
    const app = await start({ level: level });
    const stream = await openStream(app.base);
    try {
      await waitUntil(() => stream.events.length > 0, "the stream never sent its snapshot");
      assert.deepEqual(stream.events[0].failed, []);

      const res = await request(app.base, "POST", "/api/ado/import", {}, { id: "not-a-number" });
      assert.equal(res.status, 409);
      await waitUntil(() => stream.events.filter((event) => event.type === "append")
        .reduce((total, event) => total + event.lines.length, 0) >= 2,
      "the stream never pushed the failed lines");

      const state = await request(app.base, "GET", "/api/logs");
      assert.equal(state.json.failed.length, state.json.lines.length, state.text);
      assert.deepEqual(state.json.failed, [false, true]);
      assert.match(state.json.lines[0], /┌─ .*api POST\s+\.\.\./);
      assert.match(state.json.lines[1], /└─ .*api POST\s+409/);

      const appended = stream.events.filter((event) => event.type === "append")
        .reduce((all, event) => all.concat(event.failed), []);
      assert.deepEqual(appended, [false, true]);

      await request(app.base, "POST", "/api/logs/clear", {}, {});
      const cleared = await request(app.base, "GET", "/api/logs");
      assert.deepEqual(cleared.json.failed, [], "Clear left failure flags behind");
    } finally {
      stream.req.destroy();
    }
  }
});

// --- privacy and redaction at every level ---------------------------------

test("the tail omits query strings at Info and masks credentials at Debug, with no token or headers", async () => {
  for (const level of ["info", "debug"]) {
    const app = await start({ level: level });
    const tested = await request(app.base, "POST", "/api/ado/test",
      {}, { organizationUrl: ORGANIZATION, project: "PACT" });
    assert.equal(tested.status, 200, tested.text);
    await request(app.base, "GET", "/api/ado/links?archived=1&token=" + QUERY_SECRET);
    const state = await request(app.base, "GET", "/api/logs");
    const text = state.json.lines.join("\n");
    assert.equal(state.json.lines.length > 0, true, "nothing was buffered at " + level);
    TOKEN_PARTS.forEach((part) => {
      assert.equal(text.includes(part), false, "the " + level + " tail holds the access token");
    });
    ["authorization", "Authorization", "Bearer ", "Basic "].forEach((header) => {
      assert.equal(text.includes(header), false, "a header reached the " + level + " tail");
    });
    assert.equal(text.includes(QUERY_SECRET), false, "a credential-shaped query value reached the " + level + " tail");
    if (level === "info") {
      assert.equal(text.includes("?"), false, "a query string reached the Info tail");
      assert.equal(text.includes("request:"), false, "a body reached the Info tail");
      assert.equal(text.includes("response:"), false, "a body reached the Info tail");
    } else {
      assert.equal(text.includes("archived=1"), true, "Debug did not include the query string");
      assert.equal(text.includes("token=" + REDACTED), true, "Debug did not mask the credential-shaped query value");
      assert.equal(text.includes("api-version=7.1"), true, "Debug did not include the ADO call's query");
      assert.equal(text.includes("response:"), true, "Debug did not include a response body");
    }
  }
});

test("the tail carries no inbound API request or response body at Debug", async () => {
  const app = await start({ level: "debug" });
  const body = { id: "not-a-number-and-private" };
  const res = await request(app.base, "POST", "/api/ado/import", {}, body);
  assert.equal(res.status, 409);
  const state = await request(app.base, "GET", "/api/logs");
  const text = state.json.lines.join("\n");
  assert.equal(text.includes("not-a-number-and-private"), false);
  assert.equal(state.json.lines.length, 2, state.text);
});

// --- the API boundary ------------------------------------------------------

test("the log routes obey the loopback and same-origin JSON API boundary", async () => {
  const app = await start();
  await request(app.base, "GET", "/api/ado/links");
  const before = await request(app.base, "GET", "/api/logs");

  // Cross-origin reads and writes are refused, and change nothing.
  const evilRead = await request(app.base, "GET", "/api/logs", { origin: "http://evil.example" });
  assert.equal(evilRead.status, 403);
  const evilStream = await request(app.base, "GET", "/api/logs/stream", { origin: "http://evil.example" });
  assert.equal(evilStream.status, 403);
  const evilLevel = await request(app.base, "POST", "/api/logs/level",
    { origin: "http://evil.example" }, { level: "off" });
  assert.equal(evilLevel.status, 403);
  const evilClear = await request(app.base, "POST", "/api/logs/clear",
    { origin: "http://evil.example", "sec-fetch-site": "cross-site" }, {});
  assert.equal(evilClear.status, 403);
  const after = await request(app.base, "GET", "/api/logs");
  assert.equal(after.json.level, before.json.level, "a refused write changed the level");
  assert.deepEqual(after.json.lines, before.json.lines, "a refused write cleared the buffer");

  // A write needs the existing JSON content type.
  const plain = await fetch(app.base + "/api/logs/level", {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: JSON.stringify({ level: "debug" })
  });
  assert.equal(plain.status, 415);
  const missing = await fetch(app.base + "/api/logs/clear", { method: "POST" });
  assert.equal(missing.status, 415);

  // Wrong host is refused too, loopback host is accepted.
  const wrongHost = await new Promise((resolve, reject) => {
    const at = new URL(app.base);
    const req = http.request({ host: at.hostname, port: at.port, path: "/api/logs", method: "GET", setHost: false,
      headers: { host: "evil.example" } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal(wrongHost, 403);

  // Wrong methods are refused without changing anything.
  assert.equal((await request(app.base, "POST", "/api/logs", {}, {})).status, 405);
  assert.equal((await request(app.base, "GET", "/api/logs/level")).status, 405);
  assert.equal((await request(app.base, "GET", "/api/logs/clear")).status, 405);
  assert.equal((await request(app.base, "POST", "/api/logs/stream", {}, {})).status, 405);
  assert.equal((await request(app.base, "GET", "/api/logs/nope")).status, 404);

  // Existing routes keep their contract beside the new ones.
  const plan = await request(app.base, "GET", "/api/plan");
  assert.equal(plan.status, 200);
  assert.equal(Array.isArray(plan.json.people), true);
  assert.equal((await request(app.base, "GET", "/api/ado/links")).json.groups !== undefined, true);
});
