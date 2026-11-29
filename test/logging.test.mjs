/*
 * The terminal's debugging log: what it says, what it refuses to say, and how
 * it is switched off.
 *
 * The line builder is a pure function over an event, so most of this file is
 * about fields rather than text. The rest runs a real server with Azure DevOps
 * stubbed, because the property that matters - one inbound request and the calls
 * it caused sharing one id, with no token anywhere - is a property of the two
 * boundaries together.
 *
 * The token here is a made-up string, and the assertion on it is not a comment
 * claiming redaction: the token's own value, its base64 and its halves are
 * searched for in every line captured.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { createLog, isQuiet, requestEvent, adoEvent, formatEvent } from "../lib/log.mjs";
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

// A server whose log is captured rather than printed, with a token in place so
// a request can reach Azure DevOps.
async function start(options) {
  const settings = options || {};
  const dir = tempDir();
  const store = settings.store || createStore(path.join(dir, "plan.json"));
  const lines = [];
  const stub = adoStub();
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: settings.fetchImpl || stub.fetchImpl,
    log: settings.log || createLog({ write: (line) => lines.push(line), quiet: false })
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  if (settings.token !== false) {
    const file = path.join(dir, ".config", "pact", "ado-pat");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, TOKEN + "\n");
  }
  return { base: "http://127.0.0.1:" + server.address().port, lines: lines, stub: stub };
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

/* --- the line, built from an event --------------------------------------- */

test("a request event is the request's own fields, and its line renders them", () => {
  const at = new Date(2024, 0, 2, 3, 4, 5, 6);
  const event = requestEvent({ at: at, id: "0001", method: "patch", path: "/api/plan", status: 200, ms: 12.6 });

  assert.deepEqual(event, {
    at: at,
    id: "0001",
    boundary: "api",
    method: "PATCH",
    path: "/api/plan",
    status: "200",
    ms: 12.6,
    error: ""
  });

  const line = formatEvent(event);
  // The whole shape of a line, in one place: a change of shape is meant to fail
  // here rather than drift quietly.
  assert.equal(line, "03:04:05.006 0001 api PATCH  200    13ms /api/plan");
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
  const short = formatEvent(requestEvent({ at: at, id: "0001", method: "GET", path: "/api/plan", status: 200, ms: 3 }));
  const long = formatEvent(requestEvent({
    at: at,
    id: "0002",
    method: "DELETE",
    path: "/api/people/a-record-with-a-long-id",
    status: 404,
    ms: 1234.4
  }));
  // The address is the only field of unbounded length, and it comes last, so
  // the status and duration columns sit at the same place on both lines.
  assert.equal(columns(short).status, "200");
  assert.equal(columns(long).status, "404");
  assert.equal(columns(short).ms, "3ms");
  assert.equal(columns(long).ms, "1234ms");
  assert.equal(addressStart(short), addressStart(long));
});

/* --- the query string: never logged ------------------------------------- */

test("an address with a query logs only its path", () => {
  const url = ORGANIZATION + "/PACT/_apis/wit/classificationnodes/iterations?$depth=5&api-version=7.1";
  const event = adoEvent({ id: "0001", method: "GET", path: url, status: 200, ms: 4 });
  assert.equal(event.path, ORGANIZATION + "/PACT/_apis/wit/classificationnodes/iterations");
  assert.equal(formatEvent(event).includes("?"), false, formatEvent(event));
});

test("a credential-shaped parameter reaches no line, by name or by value", () => {
  const url = ORGANIZATION + "/PACT/_apis/wit/workitems/4?sig=abc123&api-version=7.1&token=" + TOKEN;
  const line = formatEvent(adoEvent({ id: "0001", method: "GET", path: url, status: 200, ms: 4 }));
  ["sig", "token", "abc123", TOKEN, "api-version"].forEach((part) => {
    assert.equal(line.includes(part), false, part + " is on the line: " + line);
  });
});

test("an address with no query is logged unchanged", () => {
  const url = ORGANIZATION + "/PACT/_apis/wit/workitems/27";
  const event = adoEvent({ id: "0001", method: "GET", path: url, status: 200, ms: 4 });
  assert.equal(event.path, url);
  assert.equal(formatEvent(event).endsWith(url), true, formatEvent(event));
});

/* --- the two boundaries, in one captured run ----------------------------- */

test("one request that calls Azure DevOps writes both lines under one id", async () => {
  const app = await start();
  const res = await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  assert.equal(res.status, 200);

  const inbound = app.lines.filter((line) => columns(line).boundary === "api");
  const outbound = app.lines.filter((line) => columns(line).boundary === "ado");
  assert.equal(inbound.length, 1);
  assert.equal(outbound.length, 4, app.lines.join("\n"));

  const id = columns(inbound[0]).id;
  assert.match(id, /^[0-9a-z]{4}$/);
  outbound.forEach((line) => assert.equal(columns(line).id, id, "this call names another request: " + line));

  assert.equal(columns(inbound[0]).method, "POST");
  assert.equal(columns(inbound[0]).status, "200");
  assert.equal(columns(inbound[0]).rest, "/api/ado/test");
  outbound.forEach((line) => {
    assert.equal(columns(line).method, "GET");
    assert.equal(columns(line).status, "200");
    assert.match(columns(line).rest, /^https:\/\/dev\.azure\.com\/example\//);
    // The address is the path: no query string travels to a line.
    assert.equal(columns(line).rest.includes("?"), false, line);
  });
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
    res = await call(app.base, "GET", "/api/plan");
  } finally {
    console.error = originalError;
  }
  assert.equal(res.status, 500);
  const inbound = app.lines.filter((line) => columns(line).boundary === "api");
  assert.equal(inbound.length, 1, app.lines.join("\n"));
  assert.equal(columns(inbound[0]).status, "500");
  assert.equal(columns(inbound[0]).rest, "/api/plan");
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

  const outbound = app.lines.filter((line) => columns(line).boundary === "ado");
  assert.equal(outbound.length, 1, app.lines.join("\n"));
  assert.equal(columns(outbound[0]).status, "-");
  assert.equal(outbound[0].endsWith(" ECONNRESET"), true, outbound[0]);
  assert.equal(columns(outbound[0]).rest.includes("_apis/projects/PACT"), true, outbound[0]);
});

/* --- the token, which this slice is judged on --------------------------- */

test("no line holds the token, in any form", async () => {
  const app = await start();
  await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  await call(app.base, "GET", "/api/ado");
  const all = app.lines.join("\n");
  assert.equal(app.lines.length > 0, true, "nothing was logged at all");
  TOKEN_PARTS.forEach((part) => {
    assert.equal(all.includes(part), false, "a log line holds the token: " + all);
  });
});

/* --- switching it off ---------------------------------------------------- */

test("PACT_LOG=off silences both kinds of line, and silence is not the default", async () => {
  assert.equal(isQuiet({}), false);
  assert.equal(isQuiet({ PACT_LOG: "on" }), false);
  assert.equal(isQuiet({ PACT_LOG: " OFF " }), true);

  const lines = [];
  const app = await start({ log: createLog({ write: (line) => lines.push(line), env: { PACT_LOG: "off" } }) });
  const res = await call(app.base, "POST", "/api/ado/test", { organizationUrl: ORGANIZATION, project: "PACT" });
  assert.equal(res.status, 200);
  assert.deepEqual(lines, []);
  assert.deepEqual(app.lines, [], "the server's own log was the quiet one");
});
