/*
 * The Projects sort's ADO stack rank read: one batch call for the linked
 * Projects' work items, chunked at the endpoint's limit, with the field list
 * and `errorPolicy=omit` the endpoint needs. The server route and the two
 * refusals - no mapping, no token - are covered too.
 *
 * Every case stubs fetch: the suite never calls the owner's instance.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { projectStackRanks, readStackRanks, tokenState, writeToken } from "../lib/ado.mjs";
import { noTokenMessage } from "../public/lib/ado.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("ado-stack-rank");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Initiative", "Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

const STACK_RANK = "Microsoft.VSTS.Common.StackRank";
const BACKLOG_PRIORITY = "Microsoft.VSTS.Common.BacklogPriority";
const FIELDS = STACK_RANK + "," + BACKLOG_PRIORITY;

// A stubbed ADO that answers every requested id with a rank of ten times the
// id, and records what was asked. `omit` leaves those ids out as a gone item;
// `answerFor` replaces the default fields for an id.
function stub(options) {
  const settings = options || {};
  const calls = [];
  const omit = settings.omit || [];
  const answerFor = settings.answerFor || ((id) => ({ [STACK_RANK]: id * 10 }));
  const fetchImpl = async (url, init) => {
    calls.push({ url: url, init: init || {} });
    const ids = (new URL(url).searchParams.get("ids") || "").split(",").filter(Boolean).map(Number);
    const value = ids.filter((id) => !omit.includes(id)).map((id) => ({
      id: id,
      fields: answerFor(id)
    }));
    return {
      status: 200,
      headers: { get: () => "application/json" },
      text: async () => JSON.stringify({ count: value.length, value: value })
    };
  };
  return { fetchImpl: fetchImpl, calls: calls };
}

function projectLink(workItemId) {
  return {
    workItemId: workItemId,
    rev: 1,
    workItemType: "Epic",
    datesAssumed: false,
    values: { title: "x", project: "x", start: null, end: null, iterationPath: null }
  };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function serverFor(plan, stubbed, token) {
  const dir = tempDir();
  const planFile = path.join(dir, "case.pact.json");
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2) + "\n");
  const runtime = { platform: "linux", env: {} };
  if (token) writeToken(configFile, dir, token, runtime);
  const store = createStore(planFile);
  const server = createServer(store, {
    configPath: configFile,
    home: dir,
    platform: runtime.platform,
    env: runtime.env,
    fetchImpl: stubbed.fetchImpl
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    dir: dir,
    configFile: configFile,
    store: store
  };
}

async function call(base, method, urlPath) {
  const res = await fetch(base + urlPath, { method: method });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = null; }
  return { status: res.status, text: text, json: json };
}

/* --- the reader ----------------------------------------------------------- */

test("the reader asks for both backlog order fields, with errorPolicy=omit and one batch call", async () => {
  const stubbed = stub({ omit: [7] });
  const logged = [];
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [5, 6, 7, 5],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl,
    log: { ado: (entry) => logged.push(entry) },
    requestId: "req-1"
  });

  assert.equal(stubbed.calls.length, 1);
  const url = new URL(stubbed.calls[0].url);
  assert.equal(url.pathname, "/example/PACT/_apis/wit/workitems");
  assert.equal(url.searchParams.get("ids"), "5,6,7");
  assert.equal(url.searchParams.get("fields"), FIELDS);
  assert.equal(url.searchParams.get("errorPolicy"), "omit");
  assert.equal(url.searchParams.get("api-version"), "7.1");
  // The token travels in the Basic header, never in the URL.
  assert.equal(stubbed.calls[0].init.headers.authorization,
    "Basic " + Buffer.from(":" + TOKEN, "utf8").toString("base64"));
  assert.equal(stubbed.calls[0].url.includes(TOKEN), false);

  // 7 was omitted by ADO (a gone item): simply absent, not a refusal.
  assert.deepEqual([...ranks.entries()], [[5, 50], [6, 60]]);
  // The call went through the same logger every ADO call does.
  assert.equal(logged.length, 1);
  assert.equal(logged[0].id, "req-1");
  assert.match(logged[0].path, /fields=Microsoft\.VSTS\.Common\.StackRank%2CMicrosoft\.VSTS\.Common\.BacklogPriority/);
});

test("the reader chunks ids larger than the endpoint's 200-id limit", async () => {
  const stubbed = stub();
  const ids = Array.from({ length: 201 }, (_, i) => i + 1);
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: ids,
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl
  });
  assert.equal(stubbed.calls.length, 2);
  const first = new URL(stubbed.calls[0].url).searchParams.get("ids").split(",");
  const second = new URL(stubbed.calls[1].url).searchParams.get("ids").split(",");
  assert.equal(first.length, 200);
  assert.equal(second.length, 1);
  assert.equal(second[0], "201");
  assert.equal(ranks.size, 201);
  assert.equal(ranks.get(201), 2010);
});

test("a work item with no stack rank field is absent from the result", async () => {
  const stubbed = stub({ answerFor: (id) => (id === 5 ? { [STACK_RANK]: 10 } : {}) });
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [5, 6],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl
  });
  assert.deepEqual([...ranks.entries()], [[5, 10]]);
});

test("the reader takes BacklogPriority when StackRank is absent (a Scrum-family process)", async () => {
  const stubbed = stub({ answerFor: (id) => ({ [BACKLOG_PRIORITY]: id * 10 }) });
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [5, 6],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl
  });
  assert.deepEqual([...ranks.entries()], [[5, 50], [6, 60]]);
});

test("the numeric StackRank wins when both fields are present", async () => {
  const stubbed = stub({
    answerFor: (id) => ({ [STACK_RANK]: id, [BACKLOG_PRIORITY]: id * 100 })
  });
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [5, 6],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl
  });
  assert.deepEqual([...ranks.entries()], [[5, 5], [6, 6]]);
});

test("a string or non-finite value is not a rank and falls back to the other field", async () => {
  const stubbed = stub({
    answerFor: (id) => {
      if (id === 5) return { [STACK_RANK]: "12", [BACKLOG_PRIORITY]: 50 };
      if (id === 6) return { [STACK_RANK]: Number.NaN, [BACKLOG_PRIORITY]: 60 };
      if (id === 7) return { [BACKLOG_PRIORITY]: "70" };
      return { [STACK_RANK]: Number.POSITIVE_INFINITY, [BACKLOG_PRIORITY]: Number.NaN };
    }
  });
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [5, 6, 7, 8],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl
  });
  assert.deepEqual([...ranks.entries()], [[5, 50], [6, 60]]);
});

test("a work item with neither order field is absent from the result", async () => {
  const stubbed = stub({ answerFor: () => ({}) });
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [5, 6],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl
  });
  assert.deepEqual([...ranks.entries()], []);
});

/* --- the route-level read and its refusals -------------------------------- */

test("a plan with no ADO mapping is refused in PACT's own sentence", async () => {
  const stubbed = stub();
  await assert.rejects(
    projectStackRanks({
      store: { get: () => ({ projects: [], ado: null }) },
      configPath: "/nowhere/config.json",
      home: "/nowhere",
      runtime: { platform: "linux", env: {} },
      fetchImpl: stubbed.fetchImpl
    }),
    (err) => err.status === 409 && /no ADO mapping, so there are no stack ranks to read/.test(err.message)
  );
  assert.equal(stubbed.calls.length, 0);
});

test("a missing token is refused in PACT's own sentence and makes no call", async () => {
  const stubbed = stub();
  const dir = tempDir();
  const configFile = path.join(dir, "config.json");
  const runtime = { platform: "linux", env: {} };
  const expected = noTokenMessage(tokenState(configFile, dir, runtime));
  await assert.rejects(
    projectStackRanks({
      store: { get: () => ({ projects: [], ado: MAPPING }) },
      configPath: configFile,
      home: dir,
      runtime: runtime,
      fetchImpl: stubbed.fetchImpl
    }),
    (err) => err.status === 409 && err.message === expected
  );
  assert.equal(stubbed.calls.length, 0);
});

test("the route returns the ranks keyed by Project id, reading only live linked Projects", async () => {
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.projects[0].link = projectLink(5);
  plan.projects[1].link = projectLink(6);
  plan.projects[2].link = projectLink(7);
  plan.projects[3].link = projectLink(8);
  plan.projects[3].archived = true;
  const stubbed = stub({
    omit: [6],
    answerFor: (id) => (id === 5 ? { [STACK_RANK]: 42 } : id === 7 ? { [STACK_RANK]: 7 } : { [STACK_RANK]: 99 })
  });
  const started = await serverFor(plan, stubbed, TOKEN);

  const result = await call(started.base, "GET", "/api/ado/stack-ranks");
  assert.equal(result.status, 200, result.text);
  // Borealis's item 6 was omitted (gone) and the archived Warehouse move was
  // never asked for; only the live linked Projects with a rank come back.
  assert.deepEqual(result.json, { ranks: { atlas: 42, "cara-onboarding": 7 } });
  assert.equal(stubbed.calls.length, 1);
  const url = new URL(stubbed.calls[0].url);
  assert.equal(url.searchParams.get("ids"), "5,6,7");
  assert.equal(url.searchParams.get("fields"), FIELDS);
});

test("the route is a GET and refuses another verb", async () => {
  const plan = seedPlan();
  plan.ado = MAPPING;
  const stubbed = stub();
  const started = await serverFor(plan, stubbed, TOKEN);
  const result = await call(started.base, "POST", "/api/ado/stack-ranks");
  assert.equal(result.status, 405);
  assert.equal(stubbed.calls.length, 0);
});
