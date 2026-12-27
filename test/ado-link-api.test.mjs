/*
 * Linking an existing unlinked Assignment to an Azure DevOps work item: the
 * HTTP route, the item and parent-chain reads it makes, and every way it can
 * refuse. The record keeps its own name, dates, share, tags, note and Person;
 * the link is thin and the shared baseline is created only when the work item
 * has none yet.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { tokenRunner, missingCliRunner } from "../test-support/azure-cli.mjs";

const tempDir = scratch("ado-link-api");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

function stagingPlan(settings) {
  const options = settings || {};
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.people[0].email = "anna@example.com";
  plan.projects.push({ id: "invoices", name: "Invoices", colour: 4, notes: "", tags: [] });
  plan.assignments.push({
    id: "hand-drawn",
    projectId: "invoices",
    personId: "anna",
    start: day(2),
    end: day(12),
    share: 60,
    name: "Hand-drawn block",
    tags: ["work:link"],
    note: "kept on linking"
  });
  if (options.plan) options.plan(plan);
  return plan;
}

function adoStub(settings) {
  const fixture = settings || {};
  const items = new Map(Object.entries(fixture.items || {
    1000: {
      rev: 3,
      fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic" }
    },
    1001: {
      rev: 7,
      fields: {
        "System.Title": "PDF export",
        "System.WorkItemType": "Feature",
        "System.Parent": 1000
      }
    }
  }).map(([id, entry]) => [Number(id), entry]));
  const calls = [];
  const reply = (status, body) => ({
    status: status,
    headers: { get: () => null },
    text: async () => (body === undefined || body === null ? ""
      : typeof body === "string" ? body : JSON.stringify(body))
  });
  const fetchImpl = async (url, init) => {
    calls.push({ method: (init && init.method) || "GET", url: url });
    if (fixture.status && fixture.status !== 200) return reply(fixture.status, {});
    const pathname = new URL(url).pathname.replace(/^\/example/, "");
    const matched = /^\/PACT\/_apis\/wit\/workitems\/(\d+)$/.exec(pathname);
    if (!matched) return reply(404, {});
    const id = Number(matched[1]);
    const entry = items.get(id);
    if (!entry) return reply(404, { message: "The work item does not exist" });
    return reply(200, {
      id: id,
      rev: entry.rev,
      fields: entry.fields,
      relations: entry.fields["System.Parent"] ? [{
        rel: "System.LinkTypes.Hierarchy-Reverse",
        url: "https://dev.azure.com/example/PACT/_apis/wit/workItems/" + entry.fields["System.Parent"]
      }] : []
    });
  };
  return { fetchImpl: fetchImpl, calls: calls };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function start(settings) {
  const fixture = settings || {};
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(stagingPlan(fixture), null, 2) + "\n");
  const store = createStore(planFile);
  const stub = adoStub(fixture);
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl,
    azRunner: fixture.token !== false ? tokenRunner(TOKEN) : missingCliRunner(),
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

const linkOf = (app, body) => call(app.base, "POST", "/api/ado/link", body);
const stored = (app) => JSON.parse(fs.readFileSync(app.planFile, "utf8"));
const assignmentIn = (app, id) => stored(app).assignments.filter((a) => a.id === id)[0];

test("linking an unlinked Assignment keeps its fields and writes a thin link and baseline", async () => {
  const app = await start();
  const before = app.store.get();
  const original = before.assignments.filter((a) => a.id === "hand-drawn")[0];
  const res = await linkOf(app, { assignmentId: "hand-drawn", id: 1001 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.linked, true);
  assert.match(res.json.line, /^Linked Feature #1001 to "Hand-drawn block" \(Anna Meier on Invoices\)/);
  assert.match(res.json.line, /name, dates, share, tags, note and Person are unchanged/);
  assert.match(res.json.line, /dates are now decided rather than assumed/);

  const saved = assignmentIn(app, "hand-drawn");
  assert.equal(saved.name, original.name);
  assert.equal(saved.start, original.start);
  assert.equal(saved.end, original.end);
  assert.equal(saved.share, original.share);
  assert.deepEqual(saved.tags, original.tags);
  assert.equal(saved.note, original.note);
  assert.equal(saved.personId, original.personId);
  assert.equal(saved.projectId, original.projectId);
  assert.deepEqual(saved.link, { workItemId: 1001, workItemType: "Feature", datesAssumed: false });
  assert.deepEqual(stored(app).adoBaselines["1001"], {
    rev: 7, workItemType: "Feature", values: { title: "PDF export" }
  });
  // One plan write, one Undo step back, and the item and its parent were read.
  assert.equal(app.store.historyDepth().undo, 1);
  assert.equal(app.stub.calls.length, 2);
  app.store.undo();
  assert.equal(assignmentIn(app, "hand-drawn").link, undefined);
  assert.equal(stored(app).adoBaselines, undefined);
});

test("linking to an item that already has a shared baseline attaches to it unchanged", async () => {
  const app = await start({
    plan: (plan) => {
      plan.assignments.push({
        id: "already-linked", projectId: "invoices", personId: "anna",
        start: day(2), end: day(12), share: 40, name: "Old agreed name", tags: [], note: "",
        link: { workItemId: 1001, workItemType: "Feature", datesAssumed: false }
      });
      plan.adoBaselines = {
        "1001": { rev: 3, workItemType: "Feature", values: { title: "Old agreed name" } }
      };
    }
  });
  const baselineBefore = structuredClone(stored(app).adoBaselines["1001"]);
  const res = await linkOf(app, { assignmentId: "hand-drawn", id: 1001 });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(stored(app).adoBaselines["1001"], baselineBefore);
  const saved = assignmentIn(app, "hand-drawn");
  assert.equal(saved.name, "Hand-drawn block");
  assert.deepEqual(saved.link, { workItemId: 1001, workItemType: "Feature", datesAssumed: false });
  assert.equal(stored(app).assignments.filter((a) => a.link && a.link.workItemId === 1001).length, 2);
});

test("linking keeps the record's fields when its dates were hand drawn and clears the assumed flag", async () => {
  const app = await start({
    plan: (plan) => {
      const record = plan.assignments.filter((a) => a.id === "hand-drawn")[0];
      record.start = day(4);
      record.end = day(9);
    }
  });
  const res = await linkOf(app, { assignmentId: "hand-drawn", id: 1001 });
  assert.equal(res.status, 200, res.text);
  const saved = assignmentIn(app, "hand-drawn");
  assert.equal(saved.start, day(4));
  assert.equal(saved.end, day(9));
  assert.equal(saved.link.datesAssumed, false);
});

test("the link route refuses an archived or already-linked Assignment and writes nothing", async () => {
  const app = await start({
    plan: (plan) => {
      plan.assignments.push({
        id: "archived-block", projectId: "invoices", personId: "anna",
        start: day(2), end: day(12), share: 20, name: "Put away", tags: [], note: "", archived: true
      });
      plan.assignments.push({
        id: "linked-block", projectId: "invoices", personId: "anna",
        start: day(2), end: day(12), share: 20, name: "Linked", tags: [], note: "",
        link: { workItemId: 1001, workItemType: "Feature", datesAssumed: false }
      });
      plan.adoBaselines = {
        "1001": { rev: 7, workItemType: "Feature", values: { title: "PDF export" } }
      };
    }
  });
  const before = app.store.get();
  const archived = await linkOf(app, { assignmentId: "archived-block", id: 1001 });
  assert.equal(archived.status, 409);
  assert.match(archived.json.error, /archived/);
  const already = await linkOf(app, { assignmentId: "linked-block", id: 1001 });
  assert.equal(already.status, 409);
  assert.match(already.json.error, /already linked to work item 1001/);
  assert.deepEqual(app.store.get(), before);
  assert.equal(app.stub.calls.length, 0);
});

test("the link route refuses a project-level work item not linked by the Assignment's own Project and a Project mismatch naming both", async () => {
  const app = await start({
    plan: (plan) => {
      plan.assignments.push({
        id: "atlas-block", projectId: "atlas", personId: "anna",
        start: day(2), end: day(12), share: 20, name: "Atlas work", tags: [], note: ""
      });
    }
  });
  const before = app.store.get();
  // The Invoices Project links no work item, so its project-level item cannot
  // be linked to one of its Assignments yet.
  const projectLevel = await linkOf(app, { assignmentId: "hand-drawn", id: 1000 });
  assert.equal(projectLevel.status, 409);
  assert.match(projectLevel.json.error, /Epic, a project-level type/);
  assert.match(projectLevel.json.error, /can only be linked to an Assignment on the Project that already links it/);
  assert.match(projectLevel.json.error, /the Project "Invoices" has no linked work item/);
  const mismatch = await linkOf(app, { assignmentId: "atlas-block", id: 1001 });
  assert.equal(mismatch.status, 409);
  assert.match(mismatch.json.error, /sits under the Project "Invoices"/);
  assert.match(mismatch.json.error, /this Assignment is on "Atlas"/);
  assert.deepEqual(app.store.get(), before);
  assert.equal(app.store.historyDepth().undo, 0);
});

test("the link route allows an Assignment its own Project's project-level item, keeping its name and shared baseline", async () => {
  const PROJECT_BASELINE = { rev: 3, workItemType: "Epic", values: { title: "Invoices" } };
  const app = await start({
    plan: (plan) => {
      plan.projects.filter((project) => project.id === "invoices")[0].link = {
        workItemId: 1000, workItemType: "Epic", datesAssumed: false
      };
      plan.adoBaselines = { "1000": PROJECT_BASELINE };
      plan.assignments.push({
        id: "second-block", projectId: "invoices", personId: "ben",
        start: day(2), end: day(12), share: 20, name: "Another name", tags: [], note: ""
      });
    }
  });
  const baselineBefore = structuredClone(stored(app).adoBaselines["1000"]);
  const first = await linkOf(app, { assignmentId: "hand-drawn", id: 1000 });
  assert.equal(first.status, 200, first.text);
  assert.match(first.json.line, /^Linked Epic #1000 to "Hand-drawn block"/);
  const saved = assignmentIn(app, "hand-drawn");
  assert.equal(saved.name, "Hand-drawn block");
  assert.equal(saved.start, day(2));
  assert.equal(saved.end, day(12));
  assert.equal(saved.share, 60);
  assert.deepEqual(saved.tags, ["work:link"]);
  assert.equal(saved.note, "kept on linking");
  assert.deepEqual(saved.link, { workItemId: 1000, workItemType: "Epic", datesAssumed: false });
  assert.deepEqual(stored(app).adoBaselines["1000"], baselineBefore);
  // Multiple Assignments on that Project may link the same project-level item
  // alongside the Project's own link.
  const second = await linkOf(app, { assignmentId: "second-block", id: 1000 });
  assert.equal(second.status, 200, second.text);
  assert.equal(assignmentIn(app, "second-block").name, "Another name");
  assert.equal(stored(app).assignments.filter((a) => a.link && a.link.workItemId === 1000).length, 2);
  assert.equal(stored(app).projects.filter((p) => p.link && p.link.workItemId === 1000).length, 1);
  assert.deepEqual(stored(app).adoBaselines["1000"], baselineBefore);
});

test("the link route refuses another project-level item than the Project's own linked one", async () => {
  const app = await start({
    plan: (plan) => {
      plan.projects.filter((project) => project.id === "invoices")[0].link = {
        workItemId: 1000, workItemType: "Epic", datesAssumed: false
      };
      plan.adoBaselines = { "1000": { rev: 3, workItemType: "Epic", values: { title: "Invoices" } } };
    },
    items: {
      1000: { rev: 3, fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic" } },
      1010: { rev: 2, fields: { "System.Title": "Other epic", "System.WorkItemType": "Epic" } }
    }
  });
  const before = app.store.get();
  const res = await linkOf(app, { assignmentId: "hand-drawn", id: 1010 });
  assert.equal(res.status, 409);
  assert.match(res.json.error, /Other epic/);
  assert.match(res.json.error, /Epic, a project-level type/);
  assert.match(res.json.error, /the Project "Invoices" is linked to work item 1000 instead/);
  assert.deepEqual(app.store.get(), before);
});

test("the link route requires a mapping, and a missing Azure CLI refuses before any ADO call", async () => {
  const noMapping = await start({
    plan: (plan) => { delete plan.ado; }
  });
  const mappingRes = await linkOf(noMapping, { assignmentId: "hand-drawn", id: 1001 });
  assert.equal(mappingRes.status, 409);
  assert.match(mappingRes.json.error, /no ADO mapping/);
  assert.equal(noMapping.stub.calls.length, 0);

  const noCli = await start({ token: false });
  const cliRes = await linkOf(noCli, { assignmentId: "hand-drawn", id: 1001 });
  assert.equal(cliRes.status, 502);
  assert.match(cliRes.json.error, /Azure CLI \(az\) was not found on PATH/);
  assert.equal(noCli.stub.calls.length, 0);
});

test("the link route refuses an unknown or invalid item and an unknown Assignment", async () => {
  const app = await start();
  const missingAssignment = await linkOf(app, { assignmentId: "nope", id: 1001 });
  assert.equal(missingAssignment.status, 404);
  assert.match(missingAssignment.json.error, /no Assignment 'nope'/);
  const badPaste = await linkOf(app, { assignmentId: "hand-drawn", id: "the PDF one" });
  assert.equal(badPaste.status, 400);
  assert.match(badPaste.json.error, /12345/);
  const missingItem = await linkOf(app, { assignmentId: "hand-drawn", id: 9999 });
  assert.equal(missingItem.status, 404);
  const get = await call(app.base, "GET", "/api/ado/link");
  assert.equal(get.status, 405);
});
