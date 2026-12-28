/*
 * The terminal's debugging log: what each level says, what it refuses to say,
 * and how it is switched off.
 *
 * The line builder is a pure function over an event, so much of this file is
 * about fields rather than text. The rest runs a real server with Azure DevOps
 * stubbed, because the properties that matter - one press and the calls it
 * caused sharing one id, a request that touches nothing Azure DevOps-shaped
 * printing nothing, and no token anywhere - are properties of the two
 * boundaries together.
 *
 * The token here is a made-up string, and the assertion on it is not a comment
 * claiming redaction: the token's own value and its halves are
 * searched for in every line captured, at every level.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import {
  createLog,
  levelFrom,
  requestStartEvent,
  requestEvent,
  requestOrigin,
  adoEvent,
  formatEvent,
  eventFailed,
  BODY_LIMIT,
  REDACTED
} from "../lib/log.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { tokenRunner, missingCliRunner } from "../test-support/azure-cli.mjs";

const tempDir = scratch("logging");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";
const TOKEN_PARTS = [
  TOKEN,
  TOKEN.slice(0, 16),
  TOKEN.slice(16),
  Buffer.from(":" + TOKEN, "utf8").toString("base64")
];

const ORGANIZATION = "https://dev.azure.com/example";

const BACKLOGS = {
  count: 4,
  value: [
    { id: "Microsoft.RequirementCategory", name: "Stories", rank: 1, workItemTypes: [{ name: "User Story" }] },
    { id: "Microsoft.FeatureCategory", name: "Features", rank: 2, workItemTypes: [{ name: "Feature" }] },
    { id: "Microsoft.EpicCategory", name: "Epics", rank: 3, workItemTypes: [{ name: "Epic" }] }
  ]
};

const TYPES = { count: 3, value: [{ name: "Epic" }, { name: "Feature" }, { name: "User Story" }] };

// Azure DevOps, stubbed: the four reads Test connection makes, each answering
// as the instance would, and each answering in time.
function adoStub() {
  const calls = [];
  const reply = (status, body) => ({
    status: status,
    headers: { get: () => "application/json" },
    text: async () => JSON.stringify(body)
  });
  const fetchImpl = async (url) => {
    calls.push(String(url));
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
  return { fetchImpl: fetchImpl, calls: calls };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

// A server whose log is captured rather than printed, at `info` unless a test
// hands it a log of its own, with a token in place so a request can reach
// Azure DevOps.
async function start(options) {
  const settings = options || {};
  const dir = tempDir();
  const store = settings.store || createStore(path.join(dir, "plan.json"));
  const lines = [];
  const notes = [];
  const stub = adoStub();
  const log = createLog(Object.assign(
    { write: (line) => lines.push(line), note: (note) => notes.push(note) },
    settings.env !== undefined ? { env: settings.env } : { level: settings.level || "info" }
  ));
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: settings.fetchImpl || stub.fetchImpl,
    azRunner: settings.token !== false ? tokenRunner(TOKEN) : missingCliRunner(),
    log: log
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, lines: lines, notes: notes, stub: stub };
}

// The server's closing line is written on the response's `close`, which lands
// just after the client has its answer: one turn of the event loop is enough.
function settle() {
  return new Promise((done) => setTimeout(done, 10));
}

async function call(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const text = await res.text();
  await settle();
  return { status: res.status, text: text };
}

// A request that names its own `Host`, which is what something forwarding to
// PACT sends: the address the caller used, not the port PACT listens on. `fetch`
// will not let a Host be set, so this goes through node's own client.
function callNamingHost(base, host, method, urlPath, body) {
  const at = new URL(base);
  const headers = { host: host };
  let payload;
  if (String(method || "").toUpperCase() !== "GET") headers["content-type"] = "application/json";
  if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["content-type"] = "application/json";
    headers["content-length"] = Buffer.byteLength(payload);
  }
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: at.hostname,
      port: at.port,
      path: urlPath,
      method: method,
      setHost: false,
      headers: headers
    }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (part) => { text += part; });
      res.on("end", () => resolve({ status: res.statusCode, text: text }));
    });
    req.on("error", reject);
    req.end(payload);
  }).then(async (answer) => {
    await settle();
    return answer;
  });
}

// A request that arrived without a `Host` at all: a bare HTTP/1.0 one, which
// nothing in the app sends and an origin still has to be found for.
function callWithoutHost(base, method, urlPath) {
  const at = new URL(base);
  return new Promise((resolve, reject) => {
    const socket = net.connect(Number(at.port), at.hostname, () => {
      socket.write(method + " " + urlPath + " HTTP/1.0\r\n\r\n");
    });
    let text = "";
    socket.setEncoding("utf8");
    socket.on("data", (part) => { text += part; });
    socket.on("error", reject);
    socket.on("end", () => resolve(text));
  }).then(async (text) => {
    await settle();
    return text;
  });
}

// The lines of one boundary, in the order they were written.
function boundaryLines(app, boundary) {
  return app.lines.filter((line) => columns(head(line)).boundary === boundary);
}

// The columns of one line, in the order formatEvent writes them after the
// three-column tree gutter. The padding is spaces, so the columns are read by
// splitting on the runs rather than on one.
function columns(line) {
  const gutter = line.slice(0, 3);
  const parts = line.slice(3).trim().split(/\s+/);
  return {
    gutter: gutter,
    clock: parts[0],
    id: parts[1],
    boundary: parts[2],
    method: parts[3],
    status: parts[4],
    ms: parts[5],
    rest: parts.slice(6).join(" ")
  };
}

// How far into the line the address starts: the same for every line whose
// address fits, which is what makes a column scannable.
function addressStart(line) {
  return line.length - columns(line).rest.length;
}

// The line a body or a second line of text hangs beneath.
function head(line) {
  return line.split("\n")[0];
}

/* --- the level, from one variable ---------------------------------------- */

test("PACT_LOG reads off, info and debug, and an unknown value logs at info", () => {
  assert.deepEqual(levelFrom({}), { level: "info", notice: "" });
  assert.deepEqual(levelFrom({ PACT_LOG: "  " }), { level: "info", notice: "" });
  assert.deepEqual(levelFrom({ PACT_LOG: " OFF " }), { level: "off", notice: "" });
  assert.deepEqual(levelFrom({ PACT_LOG: "info" }), { level: "info", notice: "" });
  assert.deepEqual(levelFrom({ PACT_LOG: "Debug" }), { level: "debug", notice: "" });

  const typo = levelFrom({ PACT_LOG: "verbose" });
  assert.equal(typo.level, "info");
  assert.match(typo.notice, /verbose/);
  assert.match(typo.notice, /off, info and debug/);
});

test("an unknown level says so once, and still logs at info", () => {
  const lines = [];
  const notes = [];
  const log = createLog({
    env: { PACT_LOG: "verbose" },
    write: (line) => lines.push(line),
    note: (note) => notes.push(note)
  });
  log.requestStart({ id: "0001", method: "GET", path: "/api/ado" });
  log.requestClose({ id: "0001", method: "GET", path: "/api/ado", status: 200, ms: 1 });
  log.requestStart({ id: "0002", method: "GET", path: "/api/ado/links" });
  log.requestClose({ id: "0002", method: "GET", path: "/api/ado/links", status: 200, ms: 1 });
  assert.equal(notes.length, 1, "the note is written once, not per line");
  assert.equal(log.level, "info");
  assert.equal(lines.length, 4, "a typo must not leave somebody without logs");
  assert.equal(lines[0].includes("?"), false);
  assert.equal(lines[0].slice(0, 3), "┌─ ", "a start header opens the group with an opening gutter");
  assert.equal(lines[1].slice(0, 3), "└─ ", "a closing line has the closing gutter");
});

/* --- the line, built from an event --------------------------------------- */

test("a request event is the request's own fields, and its line renders them", () => {
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  const event = requestEvent({ at: at, id: "0001", method: "patch", path: "/api/ado/test", status: 200, ms: 12.6 });

  assert.deepEqual(event, {
    at: at,
    id: "0001",
    boundary: "api",
    phase: "close",
    method: "PATCH",
    path: "/api/ado/test",
    status: "200",
    ms: 12.6,
    error: "",
    sent: "",
    received: ""
  });

  const line = formatEvent(event);
  // The whole shape of a line, in one place: a change of shape is meant to fail
  // here rather than drift quietly.
  assert.equal(line, "└─ 03:04:05.006 0001 api PATCH  200    13ms /api/ado/test");
});

test("a request start header carries pending status and duration placeholders", () => {
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  const event = requestStartEvent({ at: at, id: "0001", method: "patch", path: "/api/ado/test" });

  assert.deepEqual(event, {
    at: at,
    id: "0001",
    boundary: "api",
    phase: "start",
    method: "PATCH",
    path: "/api/ado/test",
    status: "",
    ms: 0,
    error: "",
    sent: "",
    received: ""
  });

  const line = formatEvent(event);
  assert.equal(line, "┌─ 03:04:05.006 0001 api PATCH  ...     ... /api/ado/test");
  assert.equal(columns(line).status, "...");
  assert.equal(columns(line).ms, "...");
});

test("a call with no answer says so rather than claiming a status", () => {
  const event = adoEvent({ at: new Date(2024, 0, 2, 3, 4, 5, 6), id: "0002", method: "get", path: ORGANIZATION + "/x", ms: 0 });
  assert.equal(event.status, "-");
  assert.equal(event.boundary, "ado");
  assert.equal(event.phase, "", "an ADO call outside any request has no tree phase");
  const line = columns(formatEvent(event));
  assert.equal(line.gutter, "   ", "an ADO call outside any request keeps a blank gutter");
  assert.equal(line.status, "-");
  assert.equal(line.ms, "0ms");
});

test("the columns line up whatever the method and the length of the address", () => {
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  const short = formatEvent(requestEvent({ at: at, id: "0001", method: "GET", path: "/api/ado", status: 200, ms: 3 }));
  const long = formatEvent(requestEvent({
    at: at,
    id: "0002",
    method: "DELETE",
    path: "/api/ado/links?workItemIds=1234567&apply=1",
    status: 404,
    ms: 1234.4
  }), "debug");
  // The address is the only field of unbounded length, and it comes last, so
  // the status and duration columns sit at the same place on both lines.
  assert.equal(columns(short).status, "200");
  assert.equal(columns(head(long)).status, "404");
  assert.equal(columns(short).ms, "3ms");
  assert.equal(columns(head(long)).ms, "1234ms");
  assert.equal(addressStart(short), addressStart(head(long)));
  assert.equal(addressStart(short), 44, "three gutter columns plus the 41-column address offset");

  // The origin is part of the address, and the address is last: naming where a
  // request went moves no column, on an answered line or on one whose status is
  // a `-` because nothing came back.
  const served = formatEvent(requestEvent({
    at: at,
    id: "0003",
    method: "POST",
    path: "http://localhost:4173/api/ado/sync",
    status: 200,
    ms: 620
  }));
  const noAnswer = formatEvent(adoEvent({ at: at, id: "0004", method: "GET", path: ORGANIZATION + "/x", ms: 1502 }));
  assert.equal(columns(served).rest, "http://localhost:4173/api/ado/sync");
  assert.equal(addressStart(served), addressStart(short));
  assert.equal(columns(noAnswer).status, "-");
  assert.equal(addressStart(noAnswer), addressStart(short));
});

test("the tree gutter marks start, child, closing and body lines, and columns stay aligned", () => {
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  const start = formatEvent(requestStartEvent({ at: at, id: "0001", method: "GET", path: "/api/ado/import" }));
  const child = formatEvent(adoEvent({
    at: at, id: "0001", method: "GET", path: ORGANIZATION + "/x", status: 200, ms: 4, phase: "child"
  }));
  const close = formatEvent(requestEvent({ at: at, id: "0001", method: "GET", path: "/api/ado/import", status: 200, ms: 10 }));
  const solo = formatEvent(adoEvent({ at: at, id: "0002", method: "GET", path: ORGANIZATION + "/solo", status: 200, ms: 2 }));

  assert.equal(start.slice(0, 3), "┌─ ", "a start header opens the group with an opening gutter");
  assert.equal(child.slice(0, 3), "├─ ", "a child has the branch gutter");
  assert.equal(close.slice(0, 3), "└─ ", "a closing line has the closing gutter");
  assert.equal(solo.slice(0, 3), "   ", "an ADO call outside any request keeps a blank gutter");
  [start, child, close, solo].forEach((line) => assert.equal(addressStart(line), 44, line));
  [start, child, close].forEach((line) => {
    assert.equal(columns(line).clock, "03:04:05.006");
    assert.equal(columns(line).id, "0001");
  });
});

test("a solo ADO call keeps its current line shape with a blank gutter, bodies included", () => {
  const lines = [];
  const log = createLog({ level: "debug", write: (line) => lines.push(line) });
  log.ado({ id: "0007", method: "GET", path: ORGANIZATION + "/solo", status: 200, ms: 2, received: '{"ok":true}' });
  const parts = lines[0].split("\n");
  assert.equal(parts[0].slice(0, 3), "   ");
  assert.equal(parts[1], " ".repeat(44) + 'response: {"ok":true}');
});

test("a debug body under a request's ADO child continues the gutter and aligns to the address", () => {
  const lines = [];
  const log = createLog({ level: "debug", write: (line) => lines.push(line) });
  log.requestStart({ id: "0008", method: "POST", path: "/api/ado/import" });
  log.ado({
    id: "0008", method: "GET", path: ORGANIZATION + "/x", status: 200, ms: 4,
    sent: '{"q":1}', received: '{"ok":true}'
  });
  log.requestClose({ id: "0008", method: "POST", path: "/api/ado/import", status: 200, ms: 10 });

  assert.equal(lines.length, 3, lines.join("\n"));
  assert.equal(lines[0].slice(0, 3), "┌─ ");
  const parts = lines[1].split("\n");
  assert.equal(parts.length, 3, lines[1]);
  assert.equal(parts[0].slice(0, 3), "├─ ");
  assert.equal(addressStart(parts[0]), 44);
  assert.equal(parts[1], "│  " + " ".repeat(41) + 'request: {"q":1}');
  assert.equal(parts[2], "│  " + " ".repeat(41) + 'response: {"ok":true}');
  assert.equal(lines[2].slice(0, 3), "└─ ");
});

/* --- failed calls, as structured metadata beside the lines ---------------- */

test("eventFailed reads a failure from event fields, never a pending or successful call", () => {
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  assert.equal(eventFailed(requestStartEvent({ at: at, id: "0001", method: "GET", path: "/api/ado/links" })), false);
  assert.equal(eventFailed(requestEvent({ at: at, id: "0001", method: "GET", path: "/api/ado/links", status: 200, ms: 1 })), false);
  assert.equal(eventFailed(requestEvent({ at: at, id: "0001", method: "GET", path: "/api/ado/links", status: 204, ms: 1 })), false);
  assert.equal(eventFailed(requestEvent({ at: at, id: "0001", method: "GET", path: "/api/ado/links", status: 404, ms: 1 })), true);
  assert.equal(eventFailed(requestEvent({ at: at, id: "0001", method: "GET", path: "/api/ado/links", status: 502, ms: 1 })), true);
  assert.equal(eventFailed(requestEvent({ at: at, id: "0001", method: "GET", path: "/api/ado/links", status: "-", ms: 1 })), true);

  assert.equal(eventFailed(adoEvent({ at: at, id: "0001", method: "GET", path: ORGANIZATION + "/x", status: 200, ms: 1 })), false);
  assert.equal(eventFailed(adoEvent({ at: at, id: "0001", method: "GET", path: ORGANIZATION + "/x", status: 404, ms: 1 })), true);
  assert.equal(eventFailed(adoEvent({ at: at, id: "0001", method: "GET", path: ORGANIZATION + "/x", status: 503, ms: 1 })), true);
  assert.equal(eventFailed(adoEvent({
    at: at, id: "0001", method: "GET", path: ORGANIZATION + "/x", status: "-", ms: 1, error: "ECONNRESET"
  })), true);
  assert.equal(eventFailed(adoEvent({ at: at, id: "0001", method: "GET", path: ORGANIZATION + "/x", status: "-", ms: 1 })), true);
});

test("the log carries failure flags beside its lines, at Info and Debug, with Debug bodies plain", () => {
  const log = createLog({ level: "debug", write: () => {} });
  log.requestStart({ id: "0001", method: "GET", path: "/api/ado/test" });
  log.ado({ id: "0001", method: "GET", path: ORGANIZATION + "/x", status: 404, ms: 4, received: '{"error":"no"}' });
  log.ado({ id: "0001", method: "GET", path: ORGANIZATION + "/y", status: 200, ms: 2, received: '{"ok":true}' });
  log.requestClose({ id: "0001", method: "GET", path: "/api/ado/test", status: 404, ms: 9 });

  const lines = log.tail();
  const failed = log.tailFailed();
  assert.equal(lines.length, failed.length, "flags and lines drifted apart");
  assert.deepEqual(failed, [false, true, false, false, false, true]);
  assert.equal(lines[0].slice(0, 3), "┌─ ", "the start header stays plain");
  assert.match(lines[1], /404/);
  assert.match(lines[2], /response: \{"error":"no"\}/);
  assert.equal(failed[2], false, "a debug body line was marked failed");
  assert.match(lines[4], /response: \{"ok":true\}/);
  assert.equal(failed[4], false, "a successful call was marked failed");
  assert.match(lines[5], /api GET\s+404/);

  const limited = createLog({ level: "debug", write: () => {}, tailLimit: 2 });
  limited.ado({ id: "0001", method: "GET", path: ORGANIZATION + "/x", status: 500, ms: 1, received: '{"bad":true}' });
  assert.deepEqual(limited.tailFailed(), [true, false], "a bounded tail kept the call flag with its head line");
  limited.ado({ id: "0002", method: "GET", path: ORGANIZATION + "/y", status: 200, ms: 1, received: '{"ok":true}' });
  assert.deepEqual(limited.tailFailed(), [false, false], "a bounded tail kept a successful call plain");
});

/* --- the address's origin: where an api line went ------------------------ */

test("the origin is the address a request was served on, not a constant", () => {
  const request = (host, socket) => ({ headers: host ? { host: host } : {}, socket: socket });
  const local = { localAddress: "127.0.0.1", localPort: 51234, encrypted: false };
  // The address the caller used, whatever it is: the line says where the call
  // went rather than where the reader assumes the server is.
  assert.equal(requestOrigin(request("localhost:4173", local)), "http://localhost:4173");
  assert.equal(requestOrigin(request("192.168.1.5:9000", local)), "http://192.168.1.5:9000");
  // No Host at all: the address the connection landed on.
  assert.equal(requestOrigin(request(undefined, local)), "http://127.0.0.1:51234");
  assert.equal(requestOrigin(request("", local)), "http://127.0.0.1:51234");
  // The scheme is the socket's own, and an IPv6 address is bracketed the way a
  // URL spells one.
  assert.equal(requestOrigin(request("", { localAddress: "::1", localPort: 4173, encrypted: true })), "https://[::1]:4173");
  // Nothing to say is no origin: an address with no origin is still a path.
  assert.equal(requestOrigin(request("", {})), "");
});

test("an api line names the origin the server is listening on, whatever PORT it got", async () => {
  const app = await start();
  assert.notEqual(new URL(app.base).port, "4173", "the default port would not test this");
  const res = await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  assert.equal(res.status, 200);

  const inbound = boundaryLines(app, "api");
  assert.equal(inbound.length, 2, app.lines.join("\n"));
  assert.equal(columns(inbound[0]).gutter, "┌─ ");
  assert.equal(columns(inbound[0]).status, "...");
  assert.equal(columns(inbound[1]).gutter, "└─ ");
  assert.equal(columns(inbound[1]).status, "200");
  inbound.forEach((line) => assert.equal(columns(line).rest, app.base + "/api/ado/test"));
});

test("a request that arrived naming port 4173 logs that origin, not the port PACT listens on", async () => {
  const app = await start();
  // Something in front of PACT forwards the caller's own address. Both lines
  // have to name the one the press used, or they report a port nobody asked for.
  const res = await callNamingHost(app.base, "localhost:4173", "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  assert.equal(res.status, 200);

  const inbound = boundaryLines(app, "api");
  assert.equal(inbound.length, 2, app.lines.join("\n"));
  inbound.forEach((line) => assert.equal(columns(line).rest, "http://localhost:4173/api/ado/test"));
});

test("a request that arrived without a Host is still logged with an origin", async () => {
  const app = await start();
  await callWithoutHost(app.base, "GET", "/api/ado");

  const inbound = boundaryLines(app, "api");
  assert.equal(inbound.length, 2, app.lines.join("\n"));
  // The address this connection landed on: 127.0.0.1 and the port it is on, so
  // a reader still sees where the call went rather than a bare path.
  inbound.forEach((line) => assert.equal(columns(line).rest, app.base + "/api/ado"));
});

test("the query rule holds at both levels, with the origin on the address", async () => {
  const info = await start();
  await call(info.base, "GET", "/api/ado/links?archived=1");
  const infoLines = boundaryLines(info, "api");
  assert.equal(infoLines.length, 2, info.lines.join("\n"));
  infoLines.forEach((line) => {
    const rest = columns(line).rest;
    assert.equal(rest, info.base + "/api/ado/links");
    assert.equal(rest.includes("?"), false, rest);
  });

  const debug = await start({ level: "debug" });
  await call(debug.base, "GET", "/api/ado/links?archived=1");
  const debugLines = boundaryLines(debug, "api");
  assert.equal(debugLines.length, 2, debug.lines.join("\n"));
  debugLines.forEach((line) => {
    assert.equal(columns(line).rest, debug.base + "/api/ado/links?archived=1");
  });
});

test("a start header follows the same query and credential rules as every line", () => {
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  const url = "http://localhost:4173/api/ado/links?archived=1&token=" + TOKEN;
  const start = requestStartEvent({ at: at, id: "0001", method: "GET", path: url });

  const info = formatEvent(start);
  assert.equal(columns(info).rest, "http://localhost:4173/api/ado/links");
  assert.equal(info.includes("?"), false, info);

  const debug = formatEvent(start, "debug");
  assert.equal(debug.includes("archived=1"), true, debug);
  assert.equal(debug.includes("token=" + REDACTED), true, debug);
  assert.equal(debug.includes(TOKEN), false, debug);
});

/* --- the query string: only at debug, and masked there ------------------- */

test("at info an address logs only its path", () => {
  const url = ORGANIZATION + "/PACT/_apis/wit/classificationnodes/iterations?$depth=5&api-version=7.1";
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  const info = formatEvent(adoEvent({ at: at, id: "0001", method: "GET", path: url, status: 200, ms: 4 }));
  assert.equal(info, "   03:04:05.006 0001 ado GET    200     4ms " +
    ORGANIZATION + "/PACT/_apis/wit/classificationnodes/iterations");
  assert.equal(info.includes("?"), false, info);
});

test("at debug the address keeps its query, and a credential-named parameter is masked", () => {
  const url = ORGANIZATION + "/PACT/_apis/wit/workitems/4?sig=abc123&api-version=7.1&token=" + TOKEN;
  const line = formatEvent(adoEvent({ id: "0001", method: "GET", path: url, status: 200, ms: 4 }), "debug");
  // The query survives, because it is what a body is read beside.
  assert.equal(line.includes("api-version=7.1"), true, line);
  assert.equal(line.includes("$depth"), false, "no parameter was invented: " + line);
  // The credential-shaped ones are named, never valued.
  assert.equal(line.includes("sig=" + REDACTED), true, line);
  assert.equal(line.includes("token=" + REDACTED), true, line);
  ["abc123", TOKEN, "sig=abc123", "token=" + TOKEN].forEach((part) => {
    assert.equal(line.includes(part), false, part + " is on the line: " + line);
  });
});

test("at info a credential-named parameter reaches no line at all", () => {
  const url = ORGANIZATION + "/PACT/_apis/wit/workitems/4?sig=abc123&api-version=7.1&token=" + TOKEN;
  const line = formatEvent(adoEvent({ id: "0001", method: "GET", path: url, status: 200, ms: 4 }));
  // Nothing is printed from the query, so there is no masking rule to trust:
  // the ordinary parameters are absent beside the credential-shaped ones.
  ["sig", "token", "abc123", TOKEN, "api-version", REDACTED].forEach((part) => {
    assert.equal(line.includes(part), false, part + " is on the line: " + line);
  });
});

test("an address with no query is logged unchanged", () => {
  const url = ORGANIZATION + "/PACT/_apis/wit/workitems/27";
  const event = adoEvent({ id: "0001", method: "GET", path: url, status: 200, ms: 4 });
  ["info", "debug"].forEach((level) => {
    assert.equal(formatEvent(event, level).endsWith(url), true, formatEvent(event, level));
  });
});

/* --- the bodies: debug only, indented, truncated ------------------------- */

test("at debug a call's request and response bodies print beneath it, indented", () => {
  const line = formatEvent(adoEvent({
    id: "0001",
    method: "POST",
    path: ORGANIZATION + "/PACT/_apis/wit/wiql?api-version=7.1",
    status: 200,
    ms: 4,
    sent: '{"query":"SELECT [System.Id] FROM WorkItems"}',
    received: '{"queryType":"flat"}'
  }), "debug");
  const lines = line.split("\n");
  assert.equal(lines.length, 3, line);
  assert.match(lines[0], /0001 ado POST/);
  // Under the address column, so a run stays scannable.
  assert.equal(lines[1], " ".repeat(addressStart(lines[0])) + 'request: {"query":"SELECT [System.Id] FROM WorkItems"}');
  assert.equal(lines[2], " ".repeat(addressStart(lines[0])) + 'response: {"queryType":"flat"}');
});

test("at info neither a request body nor a response body is printed", () => {
  const line = formatEvent(adoEvent({
    id: "0001",
    method: "POST",
    path: ORGANIZATION + "/PACT/_apis/wit/wiql?api-version=7.1",
    status: 200,
    ms: 4,
    sent: '{"query":"SELECT [System.Id] FROM WorkItems"}',
    received: '{"queryType":"flat"}'
  }));
  assert.equal(line.split("\n").length, 1, line);
  assert.equal(line.includes("{" ), false, line);
});

test("a long body is cut to a readable length with an explicit marker", () => {
  const long = "x".repeat(BODY_LIMIT + 500);
  const line = formatEvent(adoEvent({
    id: "0001", method: "GET", path: ORGANIZATION + "/x", status: 200, ms: 4, phase: "child", received: long
  }), "debug");
  assert.equal(line.includes("truncated"), true, line.slice(-200));
  assert.equal(line.includes(long), false, "the whole body was printed");
  // The marker sits within a readable distance of the cut, not at line end.
  assert.match(line, new RegExp("truncated: 500 of " + long.length + " characters not shown"));
  // The child's body continues the tree gutter and stays aligned to the address.
  assert.equal(line.split("\n")[1].startsWith("│  " + " ".repeat(41)), true, line.split("\n")[1]);
  // An empty body adds no line at all.
  const quietBody = formatEvent(adoEvent({ id: "0001", method: "GET", path: ORGANIZATION + "/x", status: 200, ms: 4 }), "debug");
  assert.equal(quietBody.split("\n").length, 1, quietBody);
});

/* --- the two boundaries, in one captured run ----------------------------- */

test("one request that calls Azure DevOps writes both lines under one id", async () => {
  const app = await start();
  const res = await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  assert.equal(res.status, 200);

  const inbound = app.lines.filter((line) => columns(head(line)).boundary === "api");
  const outbound = app.lines.filter((line) => columns(head(line)).boundary === "ado");
  assert.equal(inbound.length, 2, app.lines.join("\n"));
  assert.equal(outbound.length, 4, app.lines.join("\n"));

  const id = columns(inbound[0]).id;
  assert.match(id, /^[0-9a-z]{4}$/);
  assert.equal(columns(inbound[1]).id, id);
  outbound.forEach((line) => assert.equal(columns(head(line)).id, id, "this call names another request: " + line));

  // The start header opens the group, children print live beneath it, and the
  // closing line arrives last.
  assert.equal(app.lines[0], inbound[0], "the start header is not first");
  assert.equal(app.lines[app.lines.length - 1], inbound[1], "the closing line is not last");
  outbound.forEach((line) => {
    const at = app.lines.indexOf(line);
    assert.ok(at > 0 && at < app.lines.length - 1, "an ADO line printed outside its request group");
  });
  assert.equal(columns(inbound[0]).gutter, "┌─ ");
  assert.equal(columns(inbound[0]).method, "POST");
  assert.equal(columns(inbound[0]).status, "...");
  assert.equal(columns(inbound[0]).ms, "...");
  assert.equal(columns(inbound[1]).gutter, "└─ ");
  assert.equal(columns(inbound[1]).method, "POST");
  assert.equal(columns(inbound[1]).status, "200");
  assert.match(columns(inbound[1]).ms, /^[0-9]+ms$/);
  // The press's lines say where they went; the calls it caused keep their own
  // whole address, organisation and project included.
  assert.equal(columns(inbound[0]).rest, app.base + "/api/ado/test");
  assert.equal(columns(inbound[1]).rest, app.base + "/api/ado/test");
  outbound.forEach((line) => {
    assert.equal(columns(head(line)).gutter, "├─ ");
    assert.equal(columns(head(line)).method, "GET");
    assert.equal(columns(head(line)).status, "200");
    assert.match(columns(head(line)).rest, /^https:\/\/dev\.azure\.com\/example\//);
    // The address is the path at info: no query string travels to a line.
    assert.equal(columns(head(line)).rest.includes("?"), false, line);
  });
});

test("a request that makes no ADO calls still shows its start and closing lines", async () => {
  const app = await start();
  const res = await call(app.base, "GET", "/api/ado/links");
  assert.equal(res.status, 200);

  const inbound = boundaryLines(app, "api");
  const outbound = boundaryLines(app, "ado");
  assert.equal(inbound.length, 2, app.lines.join("\n"));
  assert.equal(outbound.length, 0, "a zero-child request made an ADO call");
  assert.equal(columns(inbound[0]).gutter, "┌─ ");
  assert.equal(columns(inbound[0]).status, "...");
  assert.equal(columns(inbound[0]).ms, "...");
  assert.equal(columns(inbound[0]).rest, app.base + "/api/ado/links");
  assert.equal(columns(inbound[1]).gutter, "└─ ");
  assert.equal(columns(inbound[1]).status, "200");
  assert.match(columns(inbound[1]).ms, /^[0-9]+ms$/);
  assert.equal(columns(inbound[1]).rest, app.base + "/api/ado/links");
  assert.equal(columns(inbound[1]).id, columns(inbound[0]).id);
});

test("at info a request that touches nothing Azure DevOps prints nothing at all", async () => {
  const app = await start();
  const res = await call(app.base, "GET", "/api/plan");
  assert.equal(res.status, 200);
  await call(app.base, "GET", "/api/view");
  await call(app.base, "GET", "/api/plan-file");
  await call(app.base, "GET", "/api/help");
  assert.deepEqual(app.lines, [], "a request the browser already shows was logged");
});

test("a request that throws is still logged, with the status it sent", async () => {
  const store = {
    get: function () { throw new Error("the plan store broke"); }
  };
  const app = await start({ store: store });
  const originalError = console.error;
  console.error = () => {};
  let res;
  try {
    res = await call(app.base, "GET", "/api/ado");
  } finally {
    console.error = originalError;
  }
  assert.equal(res.status, 500);
  const inbound = app.lines.filter((line) => columns(head(line)).boundary === "api");
  assert.equal(inbound.length, 2, app.lines.join("\n"));
  assert.equal(columns(inbound[0]).status, "...");
  assert.equal(columns(inbound[1]).status, "500");
  assert.equal(columns(inbound[1]).gutter, "└─ ");
  assert.equal(columns(inbound[1]).rest, app.base + "/api/ado");
});

test("a call with no answer logs its transport error code", async () => {
  const refused = async () => {
    const err = new TypeError("fetch failed");
    err.cause = { code: "ECONNRESET" };
    throw err;
  };
  const app = await start({ fetchImpl: refused });
  const res = await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  assert.equal(res.status, 502);

  const outbound = app.lines.filter((line) => columns(head(line)).boundary === "ado");
  assert.equal(outbound.length, 1, app.lines.join("\n"));
  assert.equal(columns(outbound[0]).gutter, "├─ ");
  assert.equal(columns(outbound[0]).status, "-");
  assert.equal(outbound[0].endsWith(" ECONNRESET"), true, outbound[0]);
  assert.equal(columns(outbound[0]).rest.includes("_apis/projects/PACT"), true, outbound[0]);
  const inbound = boundaryLines(app, "api");
  assert.equal(inbound.length, 2, app.lines.join("\n"));
  assert.equal(columns(inbound[1]).status, "502");
});

/* --- debug, end to end --------------------------------------------------- */

test("at debug the press and its calls carry addresses, bodies and one id", async () => {
  const app = await start({ level: "debug" });
  const res = await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  assert.equal(res.status, 200);

  const outbound = app.lines.filter((line) => columns(head(line)).boundary === "ado");
  assert.equal(outbound.length, 4, app.lines.join("\n"));
  // The query is back: api-version is on every call's address.
  outbound.forEach((line) => assert.equal(head(line).includes("api-version=7.1"), true, line));
  // And every call's answer is printed beneath it, continuing the child gutter
  // and aligned to the address column at 44 (3 gutter + 41).
  outbound.forEach((line) => {
    assert.equal(line.includes("\n"), true, line);
    const parts = line.split("\n");
    assert.equal(parts[0].slice(0, 3), "├─ ", line);
    assert.equal(addressStart(parts[0]), 44, line);
    parts.slice(1).forEach((part) => {
      assert.equal(part.slice(0, 3), "│  ", part);
      assert.equal(part.startsWith("│  " + " ".repeat(41)), true, part);
    });
  });
  assert.equal(app.lines.join("\n").includes('response: {"id":"proj-1","name":"PACT"}'), true, app.lines.join("\n"));
});

test("a response body logged at debug is still parsed by the caller", async () => {
  // The stub refuses to answer `text()` twice, which is the trap this guards:
  // a log that reads the response body itself would consume the stream the
  // parser still needs.
  let reads = 0;
  const fetchImpl = async (url) => {
    const pathname = new URL(url).pathname;
    const body = pathname === "/example/_apis/projects/PACT" ? { id: "proj-1", name: "PACT" }
      : pathname === "/example/_apis/projects/proj-1/teams" ? { count: 1, value: [{ id: "team-1", name: "PACT Team" }] }
        : pathname === "/example/PACT/PACT%20Team/_apis/work/backlogs" ? BACKLOGS
          : TYPES;
    // Each answer may be read once and once only: a second read of the same
    // one is the trap, and it fails rather than answering empty.
    let used = false;
    return {
      status: 200,
      headers: { get: () => "application/json" },
      text: async () => {
        if (used) throw new Error("the body was read twice");
        used = true;
        reads += 1;
        return JSON.stringify(body);
      }
    };
  };
  const app = await start({ fetchImpl: fetchImpl, level: "debug" });
  const res = await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  assert.equal(res.status, 200, res.text);
  assert.equal(reads, 4, "every answer was read exactly once");
  assert.equal(res.text.includes("PACT"), true);
  assert.equal(app.lines.join("\n").includes('response: {"id":"proj-1","name":"PACT"}'), true, app.lines.join("\n"));
});

test("at debug an inbound request's own body is not printed", async () => {
  const app = await start({ level: "debug" });
  const res = await call(app.base, "POST", "/api/ado/import", { id: "not-a-number" });
  assert.equal(res.status, 409);
  const inbound = app.lines.filter((line) => columns(head(line)).boundary === "api");
  assert.equal(inbound.length, 2, app.lines.join("\n"));
  inbound.forEach((line) => {
    assert.equal(line.includes("not-a-number"), false, line);
    assert.equal(columns(line).gutter === "┌─ " || columns(line).gutter === "└─ ", true);
  });
});

test("the log is compact and carries no ANSI escapes", async () => {
  for (const level of ["info", "debug"]) {
    const app = await start({ level: level });
    await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
    await call(app.base, "GET", "/api/ado/links");
    const all = app.lines.join("\n");
    assert.equal(all.includes("\u001b"), false, "an ANSI escape reached the " + level + " log");
    app.lines.forEach((line) => {
      assert.notEqual(line, "", "a blank line separates groups");
      assert.notEqual(line.trim(), "", "a whitespace-only line separates groups");
      line.split("\n").forEach((part) => assert.notEqual(part, "", "a blank line inside a group"));
      line.split("\n").forEach((part) => {
        assert.match(part.slice(0, 3), /^(   |┌─ |├─ |└─ |│  )$/, part);
      });
    });
  }
});

/* --- the token, which this slice is judged on --------------------------- */

test("no line holds the token, in any form, at any level", async () => {
  const levels = ["info", "debug"];
  for (const level of levels) {
    const app = await start({ level: level });
    await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
    await call(app.base, "GET", "/api/ado");
    const all = app.lines.join("\n");
    assert.equal(app.lines.length > 0, true, "nothing was logged at " + level);
    TOKEN_PARTS.forEach((part) => {
      assert.equal(all.includes(part), false, "a " + level + " log line holds the token: " + all);
    });
    // No header is printed, at any level: that is what keeps the token out,
    // and it is the rule rather than a consequence of this token's value.
    ["authorization", "Authorization", "Bearer ", "Basic "].forEach((header) => {
      assert.equal(all.includes(header), false, "a header reached a " + level + " line: " + all);
    });
  }
});

/* --- switching it off ---------------------------------------------------- */

test("PACT_LOG=off silences both kinds of line, and silence is not the default", async () => {
  assert.equal(levelFrom({}).level, "info");
  assert.equal(levelFrom({ PACT_LOG: " OFF " }).level, "off");

  const app = await start({ env: { PACT_LOG: "off" } });
  const res = await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  assert.equal(res.status, 200);
  assert.deepEqual(app.lines, []);
  assert.deepEqual(app.notes, []);
});
