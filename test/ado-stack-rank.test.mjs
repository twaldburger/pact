/*
 * The Projects sort's ADO stack rank read: the position of each linked
 * Project's work item in the Azure Boards backlog order - backlog levels
 * combined in rank-descending order - with the numeric order fields as the
 * fallback for an item outside every backlog. The server route and the two
 * refusals - no mapping, no Azure CLI - are covered too.
 *
 * Every case stubs fetch: the suite never calls the owner's instance.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { projectStackRanks, readStackRanks } from "../lib/ado.mjs";
import { AZ_CLI_MISSING_MESSAGE } from "../public/lib/ado.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { tokenRunner, missingCliRunner } from "../test-support/azure-cli.mjs";

const tempDir = scratch("ado-stack-rank");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Initiative", "Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

const PROJECT_ID = "11111111-2222-3333-4444-555555555555";
const TEAM = "PACT Team";
const PROJECT_PATH = "/example/_apis/projects/PACT";
const TEAMS_PATH = "/example/_apis/projects/" + PROJECT_ID + "/teams";
const BACKLOGS_PATH = "/example/PACT/" + encodeURIComponent(TEAM) + "/_apis/work/backlogs";
const WORK_ITEMS_PATH = "/example/PACT/_apis/wit/workitems";

const STACK_RANK = "Microsoft.VSTS.Common.StackRank";
const BACKLOG_PRIORITY = "Microsoft.VSTS.Common.BacklogPriority";
const FIELDS = STACK_RANK + "," + BACKLOG_PRIORITY;

// A stubbed ADO answering the project, its teams, the backlog levels, each
// level's work items in the order given, and the field batch. `backlogs` are
// the levels the backlogs route lists, `backlogItems` maps a level id to its
// work-item ids in board order; no backlogs means every wanted item takes the
// field fallback, whose default rank is ten times the id. `omit` leaves those
// ids out of the field batch as a gone item; `answerFor` replaces the default
// fields for an id.
function stub(options) {
  const settings = options || {};
  const calls = [];
  const omit = settings.omit || [];
  const backlogs = settings.backlogs || [];
  const backlogItems = settings.backlogItems || {};
  const answerFor = settings.answerFor || ((id) => ({ [STACK_RANK]: id * 10 }));
  const fetchImpl = async (url, init) => {
    calls.push({ url: url, init: init || {} });
    const parsed = new URL(url);
    const pathname = parsed.pathname;
    const answer = function (body) {
      return {
        status: 200,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify(body)
      };
    };
    if (pathname === PROJECT_PATH) return answer({ id: PROJECT_ID, name: "PACT" });
    if (pathname === TEAMS_PATH) return answer({ value: [{ name: TEAM }] });
    if (pathname === BACKLOGS_PATH) return answer({ value: backlogs });
    const levelMatch = pathname.match(/^\/example\/PACT\/[^/]+\/_apis\/work\/backlogs\/([^/]+)\/workItems$/);
    if (levelMatch) {
      const ids = backlogItems[decodeURIComponent(levelMatch[1])] || [];
      return answer({ workItems: ids.map((id) => ({ target: { id: id } })) });
    }
    if (pathname === WORK_ITEMS_PATH) {
      const ids = (parsed.searchParams.get("ids") || "").split(",").filter(Boolean).map(Number);
      const value = ids.filter((id) => !omit.includes(id)).map((id) => ({
        id: id,
        fields: answerFor(id)
      }));
      return answer({ count: value.length, value: value });
    }
    throw new Error("unexpected ADO call: " + url);
  };
  return { fetchImpl: fetchImpl, calls: calls };
}

function callsTo(stubbed, pathname) {
  return stubbed.calls.filter((call) => new URL(call.url).pathname === pathname);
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
  const store = createStore(planFile);
  const server = createServer(store, {
    configPath: configFile,
    home: dir,
    platform: runtime.platform,
    env: runtime.env,
    fetchImpl: stubbed.fetchImpl,
    azRunner: token ? tokenRunner(token) : missingCliRunner()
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

async function call(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) options.body = JSON.stringify(body);
  const res = await fetch(base + urlPath, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = null; }
  return { status: res.status, text: text, json: json };
}

/* --- the reader ----------------------------------------------------------- */

test("a work item's rank is its place in the Boards backlog order even with both order fields null", async () => {
  const stubbed = stub({
    backlogs: [
      { id: "Epics", name: "Epics", rank: 4, workItemTypes: [{ name: "Epic" }] },
      { id: "Features", name: "Features", rank: 3, workItemTypes: [{ name: "Feature" }] },
      { id: "Stories", name: "User Stories", rank: 2, workItemTypes: [{ name: "User Story" }] },
      { id: "Tasks", name: "Tasks", rank: 1, workItemTypes: [{ name: "Task" }] }
    ],
    backlogItems: { Epics: [9, 26, 40], Features: [5, 6], Stories: [7] },
    answerFor: () => ({})
  });
  const logged = [];
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [5, 6, 7, 9, 26, 40],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl,
    log: { ado: (entry) => logged.push(entry) },
    requestId: "req-1"
  });

  // Epics first, then Features, then Stories, with every item counted - the
  // seed items 9 and 26 along with the linked ones - from 1 upwards.
  assert.deepEqual([...ranks.entries()], [[5, 4], [6, 5], [7, 6], [9, 1], [26, 2], [40, 3]]);
  // An item in a backlog needs no field read at all.
  assert.equal(callsTo(stubbed, WORK_ITEMS_PATH).length, 0);
  // Every call went through the same logger every ADO call does.
  assert.equal(logged.length, stubbed.calls.length);
  logged.forEach((entry) => assert.equal(entry.id, "req-1"));
  // The token travels in the Bearer header, never in the URL.
  stubbed.calls.forEach((made) => {
    assert.equal(made.init.headers.authorization, "Bearer " + TOKEN);
    assert.equal(made.url.includes(TOKEN), false);
  });
});

test("backlog levels are combined in rank-descending order whatever order the API lists them", async () => {
  const stubbed = stub({
    backlogs: [
      { id: "Stories", name: "User Stories", rank: 1 },
      { id: "Epics", name: "Epics", rank: 3 },
      { id: "Features", name: "Features", rank: 2 }
    ],
    backlogItems: { Epics: [1, 2], Features: [3], Stories: [4, 5] },
    answerFor: () => ({})
  });
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [4, 2, 5, 1],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl
  });

  assert.deepEqual([...ranks.entries()], [[4, 4], [2, 2], [5, 5], [1, 1]]);
  const levelCalls = stubbed.calls
    .map((made) => new URL(made.url).pathname)
    .filter((pathname) => pathname.startsWith(BACKLOGS_PATH + "/"))
    .map((pathname) => pathname.slice((BACKLOGS_PATH + "/").length).split("/")[0]);
  assert.deepEqual(levelCalls, ["Epics", "Features", "Stories"]);
});

test("an item absent from every backlog falls back to its numeric field", async () => {
  const stubbed = stub({
    backlogs: [{ id: "Epics", name: "Epics", rank: 3 }],
    backlogItems: { Epics: [9, 5, 26] },
    answerFor: (id) => {
      if (id === 6) return { [BACKLOG_PRIORITY]: 60 };
      if (id === 7) return { [STACK_RANK]: "70", [BACKLOG_PRIORITY]: Number.NaN };
      if (id === 8) return { [STACK_RANK]: Number.POSITIVE_INFINITY };
      return {};
    }
  });
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [5, 6, 7, 8],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl
  });

  // 5 is second in the Epics backlog behind the unlinked seed item 9; 6 takes
  // its BacklogPriority; 7's string and 8's non-finite value are not ranks.
  assert.deepEqual([...ranks.entries()], [[5, 2], [6, 60]]);
  const fieldCalls = callsTo(stubbed, WORK_ITEMS_PATH);
  assert.equal(fieldCalls.length, 1);
  // Only the items the backlog order did not hold are asked for.
  assert.equal(new URL(fieldCalls[0].url).searchParams.get("ids"), "6,7,8");
});

test("the field fallback asks for both order fields, with errorPolicy=omit, and chunks at 200 ids", async () => {
  const stubbed = stub({ omit: [7] });
  const ranks = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: [5, 6, 7, 5],
    token: TOKEN,
    fetchImpl: stubbed.fetchImpl
  });

  const fieldCalls = callsTo(stubbed, WORK_ITEMS_PATH);
  assert.equal(fieldCalls.length, 1);
  const url = new URL(fieldCalls[0].url);
  assert.equal(url.searchParams.get("ids"), "5,6,7");
  assert.equal(url.searchParams.get("fields"), FIELDS);
  assert.equal(url.searchParams.get("errorPolicy"), "omit");
  assert.equal(url.searchParams.get("api-version"), "7.1");
  // 7 was omitted by ADO (a gone item): simply absent, not a refusal.
  assert.deepEqual([...ranks.entries()], [[5, 50], [6, 60]]);

  const many = stub();
  const ids = Array.from({ length: 201 }, (_, i) => i + 1);
  const all = await readStackRanks({
    organizationUrl: MAPPING.organizationUrl,
    project: MAPPING.project,
    workItemIds: ids,
    token: TOKEN,
    fetchImpl: many.fetchImpl
  });
  const chunked = callsTo(many, WORK_ITEMS_PATH);
  assert.equal(chunked.length, 2);
  const first = new URL(chunked[0].url).searchParams.get("ids").split(",");
  const second = new URL(chunked[1].url).searchParams.get("ids").split(",");
  assert.equal(first.length, 200);
  assert.equal(second.length, 1);
  assert.equal(second[0], "201");
  assert.equal(all.size, 201);
  assert.equal(all.get(201), 2010);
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

test("the fallback takes BacklogPriority when StackRank is absent (a Scrum-family process)", async () => {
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

test("a missing Azure CLI is refused in PACT's own sentence and makes no call", async () => {
  const stubbed = stub();
  await assert.rejects(
    projectStackRanks({
      store: { get: () => ({ projects: [], ado: MAPPING }) },
      runtime: { platform: "linux", env: {} },
      azRunner: missingCliRunner(),
      fetchImpl: stubbed.fetchImpl
    }),
    (err) => err.status === 502 && err.message === AZ_CLI_MISSING_MESSAGE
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
    backlogs: [
      { id: "Epics", name: "Epics", rank: 3 },
      { id: "Features", name: "Features", rank: 2 }
    ],
    backlogItems: { Epics: [9, 5, 26], Features: [7] },
    answerFor: (id) => (id === 6 ? { [STACK_RANK]: 42 } : { [STACK_RANK]: 99 })
  });
  const started = await serverFor(plan, stubbed, TOKEN);

  const result = await call(started.base, "POST", "/api/ado/stack-ranks", {});
  assert.equal(result.status, 200, result.text);
  // Atlas's item 5 is second in the Epics backlog behind the unlinked seed
  // item 9 and Cara onboarding's item 7 is fourth in the combined order;
  // Borealis's item 6 was omitted (gone) from the fallback batch and the
  // archived Warehouse move was never asked for.
  assert.deepEqual(result.json, { ranks: { atlas: 2, "cara-onboarding": 4 } });
  const fieldCalls = callsTo(stubbed, WORK_ITEMS_PATH);
  assert.equal(fieldCalls.length, 1);
  assert.equal(new URL(fieldCalls[0].url).searchParams.get("ids"), "6");
  assert.equal(new URL(fieldCalls[0].url).searchParams.get("fields"), FIELDS);
});

test("the route is a POST and refuses another verb", async () => {
  const plan = seedPlan();
  plan.ado = MAPPING;
  const stubbed = stub();
  const started = await serverFor(plan, stubbed, TOKEN);
  const result = await call(started.base, "GET", "/api/ado/stack-ranks");
  assert.equal(result.status, 405);
  assert.equal(stubbed.calls.length, 0);
});
