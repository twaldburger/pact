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
 * claiming redaction: the token's own value, its base64 and its halves are
 * searched for in every line captured, at every level.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import {
  createLog,
  levelFrom,
  requestEvent,
  adoEvent,
  formatEvent,
  BODY_LIMIT,
  REDACTED
} from "../lib/log.mjs";
import { scratch } from "../test-support/scratch.mjs";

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
    log: log
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  if (settings.token !== false) {
    const file = path.join(dir, ".config", "pact", "ado-pat");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, TOKEN + "\n");
  }
  return { base: "http://127.0.0.1:" + server.address().port, lines: lines, notes: notes, stub: stub };
}

async function call(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (body !== undefined) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const text = await res.text();
  // The server's line is written on the response's `close`, which lands just
  // after the client has its answer: one turn of the event loop is enough.
  await new Promise((done) => setTimeout(done, 10));
  return { status: res.status, text: text };
}

// The columns of one line, in the order formatEvent writes them. The padding is
// spaces, so the columns are read by splitting on the runs rather than on one.
function columns(line) {
  const parts = line.trim().split(/\s+/);
  return {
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
  log.request({ method: "GET", path: "/api/ado", status: 200, ms: 1 });
  log.request({ method: "GET", path: "/api/ado/links", status: 200, ms: 1 });
  assert.equal(notes.length, 1, "the note is written once, not per line");
  assert.equal(log.level, "info");
  assert.equal(lines.length, 2, "a typo must not leave somebody without logs");
  assert.equal(lines[0].includes("?"), false);
});

/* --- the line, built from an event --------------------------------------- */

test("a request event is the request's own fields, and its line renders them", () => {
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  const event = requestEvent({ at: at, id: "0001", method: "patch", path: "/api/ado/test", status: 200, ms: 12.6 });

  assert.deepEqual(event, {
    at: at,
    id: "0001",
    boundary: "api",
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
  assert.equal(line, "03:04:05.006 0001 api PATCH  200    13ms /api/ado/test");
});

test("a call with no answer says so rather than claiming a status", () => {
  const event = adoEvent({ at: new Date(2024, 0, 2, 3, 4, 5, 6), id: "0002", method: "get", path: ORGANIZATION + "/x", ms: 0 });
  assert.equal(event.status, "-");
  assert.equal(event.boundary, "ado");
  const line = columns(formatEvent(event));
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
});

/* --- the query string: only at debug, and masked there ------------------- */

test("at info an address logs only its path", () => {
  const url = ORGANIZATION + "/PACT/_apis/wit/classificationnodes/iterations?$depth=5&api-version=7.1";
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  const info = formatEvent(adoEvent({ at: at, id: "0001", method: "GET", path: url, status: 200, ms: 4 }));
  assert.equal(info, "03:04:05.006 0001 ado GET    200     4ms " +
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
  const line = formatEvent(adoEvent({ id: "0001", method: "GET", path: ORGANIZATION + "/x", status: 200, ms: 4, received: long }), "debug");
  assert.equal(line.includes("truncated"), true, line.slice(-200));
  assert.equal(line.includes(long), false, "the whole body was printed");
  // The marker sits within a readable distance of the cut, not at line end.
  assert.match(line, new RegExp("truncated: 500 of " + long.length + " characters not shown"));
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
  assert.equal(inbound.length, 1, app.lines.join("\n"));
  assert.equal(outbound.length, 4, app.lines.join("\n"));

  const id = columns(inbound[0]).id;
  assert.match(id, /^[0-9a-z]{4}$/);
  outbound.forEach((line) => assert.equal(columns(head(line)).id, id, "this call names another request: " + line));

  assert.equal(columns(inbound[0]).method, "POST");
  assert.equal(columns(inbound[0]).status, "200");
  assert.equal(columns(inbound[0]).rest, "/api/ado/test");
  outbound.forEach((line) => {
    assert.equal(columns(head(line)).method, "GET");
    assert.equal(columns(head(line)).status, "200");
    assert.match(columns(head(line)).rest, /^https:\/\/dev\.azure\.com\/example\//);
    // The address is the path at info: no query string travels to a line.
    assert.equal(columns(head(line)).rest.includes("?"), false, line);
  });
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
  assert.equal(inbound.length, 1, app.lines.join("\n"));
  assert.equal(columns(inbound[0]).status, "500");
  assert.equal(columns(inbound[0]).rest, "/api/ado");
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
  assert.equal(columns(outbound[0]).status, "-");
  assert.equal(outbound[0].endsWith(" ECONNRESET"), true, outbound[0]);
  assert.equal(columns(outbound[0]).rest.includes("_apis/projects/PACT"), true, outbound[0]);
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
  // And every call's answer is printed beneath it.
  outbound.forEach((line) => assert.equal(line.includes("\n"), true, line));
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
  assert.equal(inbound.length, 1, app.lines.join("\n"));
  assert.equal(inbound[0].includes("not-a-number"), false, inbound[0]);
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
    ["authorization", "Authorization", "Basic "].forEach((header) => {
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
