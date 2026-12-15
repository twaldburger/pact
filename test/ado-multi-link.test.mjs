/*
 * Several PACT Assignments linked to one Azure DevOps work item: the shared
 * baseline, the work-item-level title sync, and the store rules that keep a live
 * group coherent.
 *
 * Every case runs the real server over a scratch plan with Azure DevOps
 * stubbed, so the suite never calls the owner's instance. The narrow promise is
 * what is asserted: sync compares and writes the title only, one work item is
 * one group with one conditional patch, an arriving title renames every active
 * linked Assignment, a both-sides difference is one conflict keyed by
 * `workItemId.field`, and a 412 refuses the whole work item.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { syncConflictQuestion } from "../public/lib/ado.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("ado-multi-link");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

const SHARED_ITEM = 40;

function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

function thinLink(workItemId, datesAssumed) {
  return { workItemId: workItemId, workItemType: "User Story", datesAssumed: datesAssumed === true };
}

// A plan carrying the seed's People and Projects plus the linked Assignments a
// case describes. Each record's link is thin; the shared baseline is one entry
// per work item.
function planWith(settings) {
  const options = settings || {};
  const plan = seedPlan();
  plan.ado = MAPPING;
  if (options.extraProject) {
    plan.projects.push({ id: "invoices", name: "Invoices", colour: 3, notes: "", tags: [] });
  }
  plan.adoBaselines = {};
  const records = options.records || [];
  Object.keys(options.baselines || {}).forEach((id) => {
    plan.adoBaselines[id] = options.baselines[id];
  });
  records.forEach((record) => {
    plan.assignments.push({
      id: record.id,
      projectId: record.projectId || "atlas",
      personId: record.personId || "anna",
      start: record.start || day(0),
      end: record.end || day(10),
      share: record.share || 100,
      name: record.name || "Shared title",
      tags: [],
      note: "",
      ...(record.archived ? { archived: true } : {}),
      link: record.link || thinLink(record.workItemId || SHARED_ITEM, record.datesAssumed)
    });
  });
  return plan;
}

// Two active Assignments on one work item, same Project, sharing one title.
function twoOnOneItem(overrides) {
  const options = overrides || {};
  const title = options.baselineTitle || "Shared title";
  return planWith({
    extraProject: options.extraProject,
    baselines: {
      [SHARED_ITEM]: { rev: 5, workItemType: "User Story", values: { title: title } },
      ...(options.extraBaselines || {})
    },
    records: [
      { id: "a-one", personId: "anna", workItemId: SHARED_ITEM, name: options.annaName || title,
        archived: options.annaArchived === true, projectId: options.projectId },
      { id: "a-two", personId: "ben", workItemId: SHARED_ITEM, name: options.benName || title,
        archived: options.benArchived === true, projectId: options.projectId }
    ]
  });
}

/* --- Azure DevOps, stubbed ----------------------------------------------- */

function adoStub(settings) {
  const fixture = settings || {};
  const calls = [];
  const held = fixture.items || {};
  const reply = (status, body) => ({
    status: status,
    headers: { get: () => null },
    text: async () => (body === undefined || body === null ? ""
      : typeof body === "string" ? body : JSON.stringify(body))
  });
  const answerOf = (id, item) => ({
    id: id,
    rev: item.rev,
    fields: fieldsOfItem(item),
    relations: item.parent ? [{
      rel: "System.LinkTypes.Hierarchy-Reverse",
      url: "https://dev.azure.com/example/_apis/wit/workItems/" + item.parent
    }] : []
  });
  const fetchImpl = async (url, init) => {
    const options = init || {};
    const parsed = new URL(url);
    const pathname = parsed.pathname.replace(/^\/example/, "");
    const method = String(options.method || "GET");
    calls.push({ method: method, url: url, path: pathname, body: options.body, headers: options.headers || {} });
    if (pathname === "/PACT/_apis/wit/workitems") {
      const asked = String(parsed.searchParams.get("ids") || "").split(",")
        .map(Number).filter((id) => Number.isInteger(id) && id > 0);
      const value = asked.filter((id) => held[id]).map((id) => answerOf(id, held[id]));
      return reply(200, { count: value.length, value: value });
    }
    const matched = /^\/PACT\/_apis\/wit\/workitems\/(\d+)$/.exec(pathname);
    if (matched) {
      const id = Number(matched[1]);
      const item = held[id];
      if (!item) return reply(404, {});
      if (method === "PATCH") {
        if (item.patchStatus) return reply(item.patchStatus, {});
        item.rev = item.afterRev !== undefined ? item.afterRev : item.rev + 1;
        return reply(200, { id: id, rev: item.answerRev !== undefined ? item.answerRev : item.rev });
      }
      if (item.getStatus) return reply(item.getStatus, {});
      return reply(200, answerOf(id, item));
    }
    return reply(404, {});
  };
  return { fetchImpl: fetchImpl, calls: calls, items: held };
}

function fieldsOfItem(item) {
  const fields = {
    "System.Title": item.title,
    "System.WorkItemType": item.type,
    "System.Rev": item.rev
  };
  if (item.parent) fields["System.Parent"] = item.parent;
  return fields;
}

function baseItems(title) {
  return {
    [SHARED_ITEM]: { rev: 5, title: title || "Shared title", type: "User Story" }
  };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function start(settings) {
  const fixture = settings || {};
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(fixture.plan || twoOnOneItem(), null, 2) + "\n");
  const store = createStore(planFile);
  const stub = adoStub(fixture);
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const tokenFile = path.join(dir, ".config", "pact", "ado-pat");
  fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
  fs.writeFileSync(tokenFile, TOKEN + "\n");
  return {
    base: "http://127.0.0.1:" + server.address().port,
    dir: dir,
    store: store,
    stub: stub,
    planFile: planFile
  };
}

async function call(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (body !== undefined) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (_) {
    parsed = null;
  }
  assert.equal(text.includes(TOKEN), false, "a response carried the token");
  return { status: res.status, text: text, json: parsed };
}

const previewOf = (app) => call(app.base, "POST", "/api/ado/sync", {});
const applyOf = (app, resolutions) =>
  call(app.base, "POST", "/api/ado/sync", { apply: true, resolutions: resolutions || {} });
const rowSyncOf = (app, workItemIds, resolutions) =>
  call(app.base, "POST", "/api/ado/sync", {
    apply: true, workItemIds: workItemIds, resolutions: resolutions || {}
  });

const stored = (app) => JSON.parse(fs.readFileSync(app.planFile, "utf8"));
const recordIn = (app, id) => stored(app).assignments.filter((entry) => entry.id === id)[0];
const baselineIn = (app, workItemId) => (stored(app).adoBaselines || {})[String(workItemId)];
const patches = (app) => app.stub.calls.filter((entry) => entry.method === "PATCH");
const commentCalls = (app) => app.stub.calls.filter((entry) => /\/comments/.test(entry.path));

/* --- one title arrives for the whole work item --------------------------- */

test("an arriving ADO title renames every active linked Assignment and updates the baseline once", async () => {
  const app = await start({ items: baseItems("Renamed in ADO") });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  // One work item, one field: the count is per work-item field, not per record.
  assert.deepEqual(preview.json.counts, { fromAdo: 1, toAdo: 0, conflicts: 0 });
  assert.equal(preview.json.items.length, 1);
  assert.equal(preview.json.items[0].workItemId, SHARED_ITEM);
  assert.equal(preview.json.items[0].records.length, 2);
  assert.deepEqual(preview.json.items[0].fields.map((field) => field.field), ["title"]);

  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
  assert.equal(recordIn(app, "a-one").name, "Renamed in ADO");
  assert.equal(recordIn(app, "a-two").name, "Renamed in ADO");
  assert.deepEqual(baselineIn(app, SHARED_ITEM), {
    rev: 5, workItemType: "User Story", values: { title: "Renamed in ADO" }
  });
  // Nothing was written to ADO, so no patch and no comment.
  assert.deepEqual(patches(app), []);
  assert.deepEqual(commentCalls(app), []);

  // One run is one plan write and one Undo step back.
  app.store.undo();
  assert.equal(recordIn(app, "a-one").name, "Shared title");
  assert.equal(recordIn(app, "a-two").name, "Shared title");
  assert.equal(baselineIn(app, SHARED_ITEM).values.title, "Shared title");
});

test("the same Person may hold two linked Assignments on one item, and both rename together", async () => {
  const plan = planWith({
    baselines: { [SHARED_ITEM]: { rev: 5, workItemType: "User Story", values: { title: "Shared title" } } },
    records: [
      { id: "a-one", personId: "anna", name: "Shared title" },
      { id: "a-two", personId: "anna", name: "Shared title" }
    ]
  });
  const app = await start({ plan: plan, items: baseItems("Renamed in ADO") });
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(recordIn(app, "a-one").personId, "anna");
  assert.equal(recordIn(app, "a-two").personId, "anna");
  assert.equal(recordIn(app, "a-one").name, "Renamed in ADO");
  assert.equal(recordIn(app, "a-two").name, "Renamed in ADO");
});

/* --- PACT's title only moves when the active records agree --------------- */

test("PACT's agreed title is pushed once per work item, with the shared baseline revision as its test op", async () => {
  const app = await start({
    plan: twoOnOneItem({ annaName: "Agreed new title", benName: "Agreed new title" }),
    items: baseItems()
  });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.counts, { fromAdo: 0, toAdo: 1, conflicts: 0 });

  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 0, toAdo: 1, moved: 0 });
  const writes = patches(app);
  assert.equal(writes.length, 1, "more than one patch was sent for one work item");
  assert.deepEqual(JSON.parse(writes[0].body), [
    { op: "test", path: "/rev", value: 5 },
    { op: "add", path: "/fields/System.Title", value: "Agreed new title" }
  ]);
  assert.deepEqual(baselineIn(app, SHARED_ITEM), {
    rev: 6, workItemType: "User Story", values: { title: "Agreed new title" }
  });
  // PACT's own names already hold the pushed title; they are not rewritten.
  assert.equal(recordIn(app, "a-one").name, "Agreed new title");
  assert.equal(recordIn(app, "a-two").name, "Agreed new title");
});

test("when the active linked Assignments disagree, PACT has no title opinion and nothing moves", async () => {
  const app = await start({
    plan: twoOnOneItem({ annaName: "Anna's label", benName: "Ben's label" }),
    items: baseItems()
  });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 0 });
  assert.deepEqual(preview.json.items, []);
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 0, toAdo: 0, moved: 0 });
  assert.deepEqual(patches(app), []);
  assert.equal(baselineIn(app, SHARED_ITEM).values.title, "Shared title");
});

test("an archived linked record is excluded from the active set", async () => {
  // The archived record's name disagrees with the live one, yet the active set
  // agrees: PACT still has a title opinion. An arriving ADO title renames only
  // the active record.
  const plan = planWith({
    baselines: { [SHARED_ITEM]: { rev: 5, workItemType: "User Story", values: { title: "Shared title" } } },
    records: [
      { id: "a-one", personId: "anna", name: "Live new title" },
      { id: "a-two", personId: "ben", name: "Archived label", archived: true }
    ]
  });
  const app = await start({ plan: plan, items: baseItems() });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.counts, { fromAdo: 0, toAdo: 1, conflicts: 0 });
  const pushed = await applyOf(app);
  assert.equal(pushed.status, 200, pushed.text);
  assert.equal(baselineIn(app, SHARED_ITEM).values.title, "Live new title");
  assert.equal(recordIn(app, "a-two").name, "Archived label");

  // And ADO's title, when it arrives, sets only the active record's name.
  const arriving = await start({
    plan: planWith({
      baselines: { [SHARED_ITEM]: { rev: 5, workItemType: "User Story", values: { title: "Shared title" } } },
      records: [
        { id: "a-one", personId: "anna", name: "Shared title" },
        { id: "a-two", personId: "ben", name: "Archived label", archived: true }
      ]
    }),
    items: baseItems("Renamed in ADO")
  });
  const taken = await applyOf(arriving);
  assert.equal(taken.status, 200, taken.text);
  assert.equal(recordIn(arriving, "a-one").name, "Renamed in ADO");
  assert.equal(recordIn(arriving, "a-two").name, "Archived label");
  assert.deepEqual(taken.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
});

/* --- one conflict per work item and field -------------------------------- */

test("a both-sides title difference is one conflict keyed by work item and field", async () => {
  const app = await start({
    plan: twoOnOneItem({ annaName: "PACT agreed", benName: "PACT agreed" }),
    items: baseItems("Renamed in ADO")
  });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 1 });
  const conflict = preview.json.items[0].fields[0];
  assert.equal(conflict.outcome, "conflict");
  assert.equal(conflict.field, "title");
  assert.equal(conflict.pact, "PACT agreed");
  assert.equal(conflict.ado, "Renamed in ADO");
  assert.match(syncConflictQuestion(conflict), /Title: PACT has PACT agreed, Azure DevOps has Renamed in ADO\./);

  // Unanswered: nothing is applied, no patch, no history, baseline untouched.
  const unanswered = await applyOf(app);
  assert.equal(unanswered.status, 200, unanswered.text);
  assert.equal(unanswered.json.unresolved.length, 1);
  assert.equal(unanswered.json.unresolved[0].workItemId, SHARED_ITEM);
  assert.equal(unanswered.json.unresolved[0].field, "title");
  assert.deepEqual(unanswered.json.applied, { fromAdo: 0, toAdo: 0, moved: 0 });
  assert.deepEqual(patches(app), []);
  assert.equal(baselineIn(app, SHARED_ITEM).values.title, "Shared title");
  assert.equal(recordIn(app, "a-one").name, "PACT agreed");
});

test("a conflict answered ADO's way renames every active record; answered PACT's way writes one patch", async () => {
  const items = baseItems("Renamed in ADO");
  const takers = await start({
    plan: twoOnOneItem({ annaName: "PACT agreed", benName: "PACT agreed" }),
    items: structuredClone(items)
  });
  const taken = await applyOf(takers, { [SHARED_ITEM + ".title"]: "ado" });
  assert.equal(taken.status, 200, taken.text);
  assert.equal(recordIn(takers, "a-one").name, "Renamed in ADO");
  assert.equal(recordIn(takers, "a-two").name, "Renamed in ADO");
  assert.equal(baselineIn(takers, SHARED_ITEM).values.title, "Renamed in ADO");
  assert.deepEqual(patches(takers), []);

  const writers = await start({
    plan: twoOnOneItem({ annaName: "PACT agreed", benName: "PACT agreed" }),
    items: structuredClone(items)
  });
  const written = await applyOf(writers, { [SHARED_ITEM + ".title"]: "pact" });
  assert.equal(written.status, 200, written.text);
  assert.equal(patches(writers).length, 1);
  assert.deepEqual(JSON.parse(patches(writers)[0].body), [
    { op: "test", path: "/rev", value: 5 },
    { op: "add", path: "/fields/System.Title", value: "PACT agreed" }
  ]);
  assert.equal(baselineIn(writers, SHARED_ITEM).values.title, "PACT agreed");
  assert.equal(baselineIn(writers, SHARED_ITEM).rev, 6);
});

/* --- a 412 refuses the whole work item ----------------------------------- */

test("a 412 refuses the whole work item, leaving all its records and baseline untouched while others apply", async () => {
  const items = {
    [SHARED_ITEM]: { rev: 5, title: "Shared title", type: "User Story", patchStatus: 412 },
    41: { rev: 2, title: "Other old title", type: "User Story" }
  };
  const plan = planWith({
    baselines: {
      [SHARED_ITEM]: { rev: 5, workItemType: "User Story", values: { title: "Shared title" } },
      41: { rev: 2, workItemType: "User Story", values: { title: "Other old title" } }
    },
    records: [
      { id: "a-one", personId: "anna", name: "PACT agreed", workItemId: SHARED_ITEM },
      { id: "a-two", personId: "ben", name: "PACT agreed", workItemId: SHARED_ITEM },
      { id: "a-three", personId: "anna", name: "Other old title", workItemId: 41 }
    ]
  });
  const app = await start({ plan: plan, items: items });
  items[41].title = "Other renamed in ADO";
  // Rebuild the stub's item after the mutation by using the same object.
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(answer.json.refused.length, 1);
  assert.equal(answer.json.refused[0].workItemId, SHARED_ITEM);
  assert.match(answer.json.refused[0].message, /412/);
  assert.match(answer.json.refused[0].message, /baseline is exactly as PACT found it/);
  // The refused item's records and baseline are exactly as they were.
  assert.equal(recordIn(app, "a-one").name, "PACT agreed");
  assert.equal(recordIn(app, "a-two").name, "PACT agreed");
  assert.deepEqual(baselineIn(app, SHARED_ITEM), {
    rev: 5, workItemType: "User Story", values: { title: "Shared title" }
  });
  // The other item applied in the same single plan write.
  assert.equal(recordIn(app, "a-three").name, "Other renamed in ADO");
  assert.equal(baselineIn(app, 41).values.title, "Other renamed in ADO");
  assert.deepEqual(answer.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
  assert.equal(app.store.canUndo(), true);
  app.store.undo();
  assert.equal(recordIn(app, "a-three").name, "Other old title");
});

/* --- gone and re-parent reach the whole work item ------------------------ */

test("a gone work item is one row for the group, leaving every record and the baseline untouched", async () => {
  const app = await start({
    items: { [SHARED_ITEM]: { rev: 5, title: "Shared title", type: "User Story", getStatus: 404 } }
  });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.json.gone.length, 1);
  assert.equal(preview.json.gone[0].workItemId, SHARED_ITEM);
  assert.equal(preview.json.gone[0].records.length, 2);
  assert.match(preview.json.gone[0].message, /answered 404/);
  assert.deepEqual(preview.json.refused, []);
  const before = structuredClone(baselineIn(app, SHARED_ITEM));
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 0, toAdo: 0, moved: 0 });
  assert.deepEqual(baselineIn(app, SHARED_ITEM), before);
  assert.equal(recordIn(app, "a-one").name, "Shared title");
  assert.equal(recordIn(app, "a-two").name, "Shared title");
});

test("one move per work item moves every active linked Assignment, and leaves an archived one put", async () => {
  const items = {
    [SHARED_ITEM]: { rev: 5, title: "Shared title", type: "User Story", parent: 100 },
    100: { rev: 1, title: "Invoices", type: "Epic" }
  };
  const plan = planWith({
    extraProject: true,
    baselines: { [SHARED_ITEM]: { rev: 5, workItemType: "User Story", values: { title: "Shared title" } } },
    records: [
      { id: "a-one", personId: "anna", name: "Shared title" },
      { id: "a-two", personId: "ben", name: "Shared title" },
      { id: "a-three", personId: "anna", name: "Archived one", archived: true }
    ]
  });
  const app = await start({ plan: plan, items: items });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.json.moves.length, 1);
  assert.equal(preview.json.moves[0].workItemId, SHARED_ITEM);
  assert.equal(preview.json.moves[0].projectId, "invoices");
  assert.equal(preview.json.moves[0].from, "Atlas");
  assert.equal(preview.json.moves[0].to, "Invoices");
  assert.equal(recordIn(app, "a-one").projectId, "atlas");

  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(answer.json.applied.moved, 1);
  assert.equal(recordIn(app, "a-one").projectId, "invoices");
  assert.equal(recordIn(app, "a-two").projectId, "invoices");
  // An archived linked record is not moved: it is history rather than plan.
  assert.equal(recordIn(app, "a-three").projectId, "atlas");
});

/* --- one row's run ------------------------------------------------------- */

test("a row's sync restricted to one work item applies both its records and leaves another item alone", async () => {
  const items = {
    [SHARED_ITEM]: { rev: 5, title: "Renamed in ADO", type: "User Story" },
    41: { rev: 2, title: "Other renamed in ADO", type: "User Story" }
  };
  const plan = planWith({
    baselines: {
      [SHARED_ITEM]: { rev: 5, workItemType: "User Story", values: { title: "Shared title" } },
      41: { rev: 2, workItemType: "User Story", values: { title: "Other old title" } }
    },
    records: [
      { id: "a-one", personId: "anna", name: "Shared title", workItemId: SHARED_ITEM },
      { id: "a-two", personId: "ben", name: "Shared title", workItemId: SHARED_ITEM },
      { id: "a-three", personId: "anna", name: "Other old title", workItemId: 41 }
    ]
  });
  const app = await start({ plan: plan, items: items });
  const answer = await rowSyncOf(app, [SHARED_ITEM]);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
  assert.equal(recordIn(app, "a-one").name, "Renamed in ADO");
  assert.equal(recordIn(app, "a-two").name, "Renamed in ADO");
  // The other work item was not part of the run at all.
  assert.equal(recordIn(app, "a-three").name, "Other old title");
});

/* --- a legacy mismatched live group -------------------------------------- */

test("a legacy mismatched live group loads, and its sync is refused naming both Projects with the baseline untouched", async () => {
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.adoBaselines = {};
  // Two live linked Assignments on one item, on two Projects: the state the old
  // archive/import bug could leave. Written in the legacy link shape so the load
  // migrates it.
  plan.assignments[0].link = {
    workItemId: 50, rev: 2, workItemType: "User Story", datesAssumed: false,
    values: { title: "Shared title", personEmail: "anna@example.com", project: "Atlas", start: plan.assignments[0].start, end: plan.assignments[0].end, iterationPath: null }
  };
  plan.assignments[1].link = {
    workItemId: 50, rev: 2, workItemType: "User Story", datesAssumed: false,
    values: { title: "Shared title", personEmail: "ben@example.com", project: "Borealis", start: plan.assignments[1].start, end: plan.assignments[1].end, iterationPath: null }
  };
  plan.assignments[0].projectId = "atlas";
  plan.assignments[1].projectId = "borealis";
  plan.assignments[0].name = "Shared title";
  plan.assignments[1].name = "Shared title";
  const app = await start({ plan: plan, items: { 50: { rev: 2, title: "Renamed in ADO", type: "User Story" } } });

  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 0 });
  assert.equal(preview.json.refused.length, 1);
  assert.match(preview.json.refused[0].message, /work item #50 sit on two Projects/);
  assert.match(preview.json.refused[0].message, /"Atlas" and "Borealis"/);
  assert.deepEqual(app.stub.calls, [], "a mismatched group was read or written");

  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 0, toAdo: 0, moved: 0 });
  assert.equal(answer.json.refused.length, 1);
  assert.deepEqual(baselineIn(app, 50), {
    rev: 2, workItemType: "User Story", values: { title: "Shared title" }
  });
  assert.equal(recordIn(app, plan.assignments[0].id).name, "Shared title");
  assert.equal(recordIn(app, plan.assignments[1].id).name, "Shared title");
});
