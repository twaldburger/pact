/*
 * An Assignment linked to its own Project's project-level work item: the store
 * rule that allows a Project and one or more of its Assignments to share one
 * work item, the drag that creates an Assignment already linked with the
 * Project's name copied, the store/API contract that keeps baseline handling
 * server-side, sync across the mixed group, and unlink scopes that remove only
 * the chosen links.
 *
 * Every API case runs the real server over a scratch plan with Azure DevOps
 * stubbed, so the suite never calls the owner's instance.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { linkGroups } from "../public/lib/ado.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { tokenRunner } from "../test-support/azure-cli.mjs";

const tempDir = scratch("ado-project-assignment");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

const PROJECT_ITEM = 39;
const PROJECT_BASELINE = { rev: 4, workItemType: "Epic", values: { title: "Atlas" } };

function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

// Atlas carries Epic #39, with two Assignments linked to that same project-level
// item alongside the Project's own link.
function sharedPlan(settings) {
  const options = settings || {};
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.projects[0].name = "Atlas";
  plan.projects[0].link = { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false };
  plan.adoBaselines = { [String(PROJECT_ITEM)]: structuredClone(options.baseline || PROJECT_BASELINE) };
  plan.assignments.push(
    {
      id: "atlas-one", projectId: "atlas", personId: "anna", start: day(0), end: day(10),
      share: 40, name: options.firstName === undefined ? "Atlas" : options.firstName, tags: [], note: "",
      link: { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false }
    },
    {
      id: "atlas-two", projectId: "atlas", personId: "ben", start: day(0), end: day(10),
      share: 30, name: options.secondName === undefined ? "Atlas" : options.secondName, tags: [], note: "",
      link: { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false }
    }
  );
  return plan;
}

function adoStub(settings) {
  const fixture = settings || {};
  const held = fixture.items || {
    [PROJECT_ITEM]: { rev: 4, title: "Atlas", type: "Epic" }
  };
  const calls = [];
  const reply = (status, body) => ({
    status: status,
    headers: { get: () => null },
    text: async () => (body === undefined || body === null ? ""
      : typeof body === "string" ? body : JSON.stringify(body))
  });
  const answerOf = (id, item) => ({
    id: id,
    rev: item.rev,
    fields: { "System.Title": item.title, "System.WorkItemType": item.type, "System.Rev": item.rev },
    relations: []
  });
  const fetchImpl = async (url, init) => {
    const options = init || {};
    const parsed = new URL(url);
    const pathname = parsed.pathname.replace(/^\/example/, "");
    const method = String(options.method || "GET");
    calls.push({ method: method, url: url, path: pathname, body: options.body });
    if (pathname === "/PACT/_apis/wit/workitems") {
      const asked = String(parsed.searchParams.get("ids") || "").split(",")
        .map(Number).filter((id) => Number.isInteger(id) && id > 0);
      const value = asked.filter((id) => held[id]).map((id) => answerOf(id, held[id]));
      return reply(200, { count: value.length, value: value });
    }
    const matched = /^\/PACT\/_apis\/wit\/workitems\/(\d+)$/.exec(pathname);
    if (!matched) return reply(404, {});
    const id = Number(matched[1]);
    const item = held[id];
    if (!item) return reply(404, {});
    if (method === "PATCH") {
      if (item.patchStatus) return reply(item.patchStatus, {});
      item.rev += 1;
      return reply(200, { id: id, rev: item.rev });
    }
    return reply(200, answerOf(id, item));
  };
  return { fetchImpl: fetchImpl, calls: calls, items: held };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function start(settings) {
  const fixture = settings || {};
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(fixture.plan || sharedPlan(), null, 2) + "\n");
  const store = createStore(planFile);
  const stub = adoStub(fixture);
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl,
    azRunner: tokenRunner(TOKEN)
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    store: store,
    stub: stub,
    planFile: planFile
  };
}

async function call(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const text = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (_) { parsed = null; }
  assert.equal(text.includes(TOKEN), false, "a response carried the token");
  return { status: res.status, text: text, json: parsed };
}

const stored = (app) => JSON.parse(fs.readFileSync(app.planFile, "utf8"));
const projectIn = (app, id) => stored(app).projects.filter((p) => p.id === id)[0];
const assignmentIn = (app, id) => stored(app).assignments.filter((a) => a.id === id)[0];
const baselineIn = (app, id) => (stored(app).adoBaselines || {})[String(id)];

/* --- store: the drag contract copies name, link and baseline ------------- */

test("dragging a linked Project creates an Assignment with the Project's name, link and shared baseline", () => {
  const dir = tempDir();
  const plan = sharedPlan({ firstName: "Other", secondName: "Else" });
  const filePath = path.join(dir, "plan.json");
  fs.writeFileSync(filePath, JSON.stringify(plan, null, 2) + "\n");
  const store = createStore(filePath);
  const baselineBefore = structuredClone(store.get().adoBaselines[String(PROJECT_ITEM)]);
  const created = store.createAssignment({
    projectId: "atlas",
    personId: "cara",
    start: day(1),
    end: day(5),
    share: 100,
    tags: [],
    note: "dragged",
    inheritProjectLink: true
  });
  assert.equal(created.name, "Atlas");
  assert.equal(created.start, day(1));
  assert.equal(created.end, day(5));
  assert.equal(created.share, 100);
  assert.deepEqual(created.tags, []);
  assert.equal(created.note, "dragged");
  assert.deepEqual(created.link, { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(store.get().adoBaselines[String(PROJECT_ITEM)], baselineBefore);
  // One write and one Undo step back.
  assert.equal(store.historyDepth().undo, 1);
  store.undo();
  assert.equal(store.get().assignments.some((a) => a.id === created.id), false);
});

test("a plain create on a linked Project stays unlinked, and inherit is refused fail-closed", () => {
  const dir = tempDir();
  const plan = sharedPlan();
  const filePath = path.join(dir, "plan.json");
  fs.writeFileSync(filePath, JSON.stringify(plan, null, 2) + "\n");
  const store = createStore(filePath);
  const plain = store.createAssignment({
    projectId: "atlas", personId: "cara", start: day(1), end: day(5),
    share: 100, name: "New assignment panel", tags: [], note: ""
  });
  assert.equal(plain.link, undefined);
  assert.equal(plain.name, "New assignment panel");
  // Another Project on the plan has no link: inherit refuses rather than
  // inventing one.
  const unlinked = () => store.createAssignment({
    projectId: "borealis", personId: "cara", start: day(1), end: day(5),
    share: 100, tags: [], note: "", inheritProjectLink: true
  });
  assert.throws(unlinked, /an unlinked Project inherits no link/);
  // The flag is boolean and cannot carry its own link, baseline or name.
  assert.throws(() => store.createAssignment({
    projectId: "atlas", personId: "cara", start: day(1), end: day(5),
    share: 100, tags: [], note: "", inheritProjectLink: "yes"
  }), /must be true or false/);
  assert.throws(() => store.createAssignment({
    projectId: "atlas", personId: "cara", start: day(1), end: day(5),
    share: 100, tags: [], note: "", inheritProjectLink: true,
    link: { workItemId: 39, workItemType: "Epic", datesAssumed: false }
  }), /cannot be combined with assignment\.link or assignment\.baseline/);
  assert.throws(() => store.createAssignment({
    projectId: "atlas", personId: "cara", start: day(1), end: day(5),
    share: 100, tags: [], note: "", inheritProjectLink: true, name: "Own name"
  }), /Project's name is copied/);
  assert.throws(() => store.createAssignment({
    projectId: "atlas", personId: "cara", start: day(1), end: day(5),
    share: 100, tags: [], note: "", inheritProjectLink: true, baseline: PROJECT_BASELINE
  }), /cannot be combined/);
});

/* --- API: /api/assignments drag inherit ---------------------------------- */

test("POST /api/assignments inherits a linked Project's link and name, and leaves an unlinked one unlinked", async () => {
  const app = await start();
  const linked = await call(app.base, "POST", "/api/assignments", {
    projectId: "atlas", personId: "cara", start: day(1), end: day(5),
    share: 100, tags: [], note: "", inheritProjectLink: true
  });
  assert.equal(linked.status, 201, linked.text);
  assert.equal(linked.json.name, "Atlas");
  assert.deepEqual(linked.json.link, { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(baselineIn(app, PROJECT_ITEM), PROJECT_BASELINE);
  // An unlinked Project's drag creates an unlinked Assignment with an empty name.
  const unlinked = await call(app.base, "POST", "/api/assignments", {
    projectId: "borealis", personId: "cara", start: day(6), end: day(9),
    share: 100, tags: [], note: ""
  });
  assert.equal(unlinked.status, 201, unlinked.text);
  assert.equal(unlinked.json.name, "");
  assert.equal(unlinked.json.link, undefined);
  // Inherit on an unlinked Project is refused and writes nothing.
  const before = app.store.get();
  const refused = await call(app.base, "POST", "/api/assignments", {
    projectId: "borealis", personId: "cara", start: day(6), end: day(9),
    share: 100, tags: [], note: "", inheritProjectLink: true
  });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /unlinked Project inherits no link/);
  assert.deepEqual(app.store.get(), before);
});

/* --- flat linked-items list shape ---------------------------------------- */

test("linkGroups keeps the Project root row and puts a shared-item Assignment on a flat row beneath it", () => {
  const plan = sharedPlan();
  const groups = linkGroups(plan);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].rows.map((row) => row.kind), ["project", ""]);
  const root = groups[0].rows[0];
  assert.equal(root.recordId, "atlas");
  assert.deepEqual(root.records.map((r) => r.recordId), ["atlas"]);
  assert.equal(root.workItemId, PROJECT_ITEM);
  // The two Assignments share one Assignment row on the same work item id,
  // separate from the Project root row: n/m counts Assignment records only.
  const shared = groups[0].rows[1];
  assert.equal(shared.workItemId, PROJECT_ITEM);
  assert.equal(shared.records.length, 2);
  assert.deepEqual(shared.records.map((r) => r.recordId), ["atlas-one", "atlas-two"]);
  assert.deepEqual(shared.records.map((r) => r.person), ["Anna Meier", "Ben Falk"]);
  // The endpoint carries the same flat shape.
  return start().then(async (app) => {
    const res = await call(app.base, "GET", "/api/ado/links");
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.groups[0].rows.length, 2);
    assert.equal(res.json.groups[0].rows[0].kind, "project");
    assert.equal(res.json.groups[0].rows[1].records.length, 2);
  });
});

/* --- sync across a Project + its Assignments on one item ----------------- */

test("a mixed Project and Assignment group agrees, takes an arriving title onto every record, and conflicts once", async () => {
  const app = await start();
  // All three names agree with the baseline and ADO: nothing to do.
  const quiet = await call(app.base, "POST", "/api/ado/sync", {});
  assert.equal(quiet.status, 200, quiet.text);
  assert.deepEqual(quiet.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 0 });
  assert.deepEqual(quiet.json.items, []);

  // ADO moved the title: one value for the work item, renaming the Project and
  // both Assignments in one plan write.
  app.stub.items[PROJECT_ITEM].title = "Atlas from ADO";
  const arriving = await call(app.base, "POST", "/api/ado/sync", { apply: true, resolutions: {} });
  assert.equal(arriving.status, 200, arriving.text);
  assert.deepEqual(arriving.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
  assert.equal(projectIn(app, "atlas").name, "Atlas from ADO");
  assert.equal(assignmentIn(app, "atlas-one").name, "Atlas from ADO");
  assert.equal(assignmentIn(app, "atlas-two").name, "Atlas from ADO");
  assert.equal(baselineIn(app, PROJECT_ITEM).values.title, "Atlas from ADO");
  assert.equal(baselineIn(app, PROJECT_ITEM).rev, 4);

  // Both sides moved: one conflict keyed by work item and field, not per record.
  app.stub.items[PROJECT_ITEM].title = "Atlas from ADO again";
  const stage = await start({
    plan: sharedPlan({ baseline: { rev: 4, workItemType: "Epic", values: { title: "Atlas" } } }),
    items: { [PROJECT_ITEM]: { rev: 4, title: "Atlas from ADO again", type: "Epic" } }
  });
  const renameEach = async (name) => {
    for (const kind of ["projects", "assignments"]) {
      const list = stage.store.get()[kind].filter((r) => r.projectId === "atlas" || r.id === "atlas");
      for (const record of list) {
        if (kind === "projects") await call(stage.base, "PATCH", "/api/projects/" + record.id, { name: name });
        else await call(stage.base, "PATCH", "/api/assignments/" + record.id, { name: name });
      }
    }
  };
  await renameEach("Atlas from PACT");
  const preview = await call(stage.base, "POST", "/api/ado/sync", {});
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 1 });
  assert.equal(preview.json.items.length, 1);
  assert.equal(preview.json.items[0].workItemId, PROJECT_ITEM);
  assert.equal(preview.json.items[0].records.length, 3);
  assert.equal(preview.json.items[0].fields[0].outcome, "conflict");
  // Unanswered: nothing is applied.
  const unanswered = await call(stage.base, "POST", "/api/ado/sync", { apply: true, resolutions: {} });
  assert.equal(unanswered.json.unresolved.length, 1);
  assert.equal(projectIn(stage, "atlas").name, "Atlas from PACT");
  assert.equal(baselineIn(stage, PROJECT_ITEM).values.title, "Atlas");
  // Taking ADO's renames all three active records and updates the baseline.
  const takeAdo = await call(stage.base, "POST", "/api/ado/sync", {
    apply: true, resolutions: { [PROJECT_ITEM + ".title"]: "ado" }
  });
  assert.equal(takeAdo.status, 200, takeAdo.text);
  assert.deepEqual(takeAdo.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
  assert.equal(projectIn(stage, "atlas").name, "Atlas from ADO again");
  assert.equal(assignmentIn(stage, "atlas-one").name, "Atlas from ADO again");
  assert.equal(assignmentIn(stage, "atlas-two").name, "Atlas from ADO again");
  assert.equal(baselineIn(stage, PROJECT_ITEM).values.title, "Atlas from ADO again");
});

test("a mixed group pushes PACT's title once and a 412 refuses the whole item", async () => {
  const pacted = await start({
    plan: sharedPlan({ firstName: "Atlas next", secondName: "Atlas next", baseline: PROJECT_BASELINE }),
    items: { [PROJECT_ITEM]: { rev: 4, title: "Atlas", type: "Epic" } }
  });
  // The Project and both Assignments must agree for PACT to have a title opinion.
  await call(pacted.base, "PATCH", "/api/projects/atlas", { name: "Atlas next" });
  const push = await call(pacted.base, "POST", "/api/ado/sync", { apply: true, resolutions: {} });
  assert.equal(push.status, 200, push.text);
  assert.deepEqual(push.json.applied, { fromAdo: 0, toAdo: 1, moved: 0 });
  const patches = pacted.stub.calls.filter((c) => c.method === "PATCH");
  assert.equal(patches.length, 1, "one conditional patch for the whole work item");
  const body = JSON.parse(patches[0].body);
  assert.deepEqual(body, [
    { op: "test", path: "/rev", value: 4 },
    { op: "add", path: "/fields/System.Title", value: "Atlas next" }
  ]);
  assert.equal(baselineIn(pacted, PROJECT_ITEM).values.title, "Atlas next");

  // A 412 leaves the Project, both Assignments and the baseline untouched.
  const conflict = await start({
    plan: sharedPlan({ firstName: "Atlas next", secondName: "Atlas next", baseline: PROJECT_BASELINE }),
    items: { [PROJECT_ITEM]: { rev: 4, title: "Atlas", type: "Epic", patchStatus: 412 } }
  });
  await call(conflict.base, "PATCH", "/api/projects/atlas", { name: "Atlas next" });
  const before = structuredClone(conflict.store.get());
  const refused = await call(conflict.base, "POST", "/api/ado/sync", { apply: true, resolutions: {} });
  assert.equal(refused.status, 200, refused.text);
  assert.equal(refused.json.refused.length, 1);
  assert.match(refused.json.refused[0].message, /answered 412/);
  assert.equal(projectIn(conflict, "atlas").name, "Atlas next");
  assert.equal(assignmentIn(conflict, "atlas-one").name, "Atlas next");
  assert.equal(assignmentIn(conflict, "atlas-two").name, "Atlas next");
  assert.deepEqual(baselineIn(conflict, PROJECT_ITEM), before.adoBaselines[String(PROJECT_ITEM)]);
});

/* --- unlink scopes ------------------------------------------------------- */

test("unlinking the Project leaves its Assignments linked and the shared baseline kept", async () => {
  const app = await start();
  // Unrelated Project linked too, then unlink the Project on the shared item.
  const res = await call(app.base, "POST", "/api/ado/unlink", { place: "project", id: "atlas" });
  assert.equal(res.status, 200, res.text);
  assert.match(res.json.line, /its Assignments stay where they are/);
  assert.match(res.json.line, /2 other Assignments stay linked/);
  assert.equal(projectIn(app, "atlas").link, undefined);
  assert.deepEqual(assignmentIn(app, "atlas-one").link,
    { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(assignmentIn(app, "atlas-two").link,
    { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(baselineIn(app, PROJECT_ITEM), PROJECT_BASELINE);
  // Undo brings the Project link back in one step.
  app.store.undo();
  assert.deepEqual(projectIn(app, "atlas").link,
    { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
});

test("unlinking an Assignment leaves the Project link, and batch unlink covers the shared item in one commit", async () => {
  const app = await start();
  const one = await call(app.base, "POST", "/api/ado/unlink", { place: "assignment", id: "atlas-one" });
  assert.equal(one.status, 200, one.text);
  assert.match(one.json.line, /1 other Assignment and 1 Project stay linked to Epic #39/);
  assert.equal(assignmentIn(app, "atlas-one").link, undefined);
  assert.deepEqual(projectIn(app, "atlas").link,
    { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(assignmentIn(app, "atlas-two").link,
    { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(baselineIn(app, PROJECT_ITEM), PROJECT_BASELINE);

  // Unlink the remaining Assignment batch by itself: the Project link keeps the
  // baseline.
  const rest = await call(app.base, "POST", "/api/ado/unlink", {
    records: [{ place: "assignment", id: "atlas-two" }]
  });
  assert.equal(rest.status, 200, rest.text);
  assert.equal(rest.json.count, 1);
  assert.deepEqual(projectIn(app, "atlas").link,
    { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(baselineIn(app, PROJECT_ITEM), PROJECT_BASELINE);

  // Project and all its children - including a shared-item Assignment - in one
  // plan write and one Undo step; the baseline goes with the last link.
  const batchApp = await start();
  const depth = batchApp.store.historyDepth().undo;
  const batch = await call(batchApp.base, "POST", "/api/ado/unlink", {
    records: [
      { place: "project", id: "atlas" },
      { place: "assignment", id: "atlas-one" },
      { place: "assignment", id: "atlas-two" }
    ]
  });
  assert.equal(batch.status, 200, batch.text);
  assert.equal(batch.json.count, 3);
  assert.equal(batch.json.projects, 1);
  assert.equal(batch.json.assignments, 2);
  assert.equal(batchApp.store.historyDepth().undo, depth + 1);
  assert.equal(projectIn(batchApp, "atlas").link, undefined);
  assert.equal(assignmentIn(batchApp, "atlas-one").link, undefined);
  assert.equal(assignmentIn(batchApp, "atlas-two").link, undefined);
  assert.equal(baselineIn(batchApp, PROJECT_ITEM), undefined);
  batchApp.store.undo();
  assert.deepEqual(projectIn(batchApp, "atlas").link,
    { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(assignmentIn(batchApp, "atlas-one").link,
    { workItemId: PROJECT_ITEM, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(baselineIn(batchApp, PROJECT_ITEM), PROJECT_BASELINE);
});
