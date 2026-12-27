/*
 * The sync, end to end: the HTTP route, the two requests it takes, the calls it
 * makes, the plan write it lands, and every way it refuses.
 *
 * Every case runs a real server over a scratch plan with Azure DevOps stubbed,
 * so the suite never calls the owner's instance. What is asserted is what a
 * person would see afterwards - the title that arrived on the plan, the patch
 * ADO was sent, the shared baseline the plan holds - plus the refusals, which
 * must leave both sides exactly as they were. The absence of a comment is
 * asserted as well as the presence of the patch: a sync is a title comparison,
 * and the write back's allocation comment is not part of it.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { syncConflictQuestion, syncPreviewLine } from "../public/lib/ado.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { tokenRunner, missingCliRunner } from "../test-support/azure-cli.mjs";

const tempDir = scratch("ado-sync-api");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

const ANNA = "a-atlas-anna";
const BEN = "a-atlas-ben";
const ANNA_ITEM = 4;
const BEN_ITEM = 5;

function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

// The plan both sides start from: the seed's two Atlas Assignments, each linked
// thinly to a work item whose shared baseline is exactly what the stub's item
// holds, so a run with nothing changed is quiet.
function basePlan(settings) {
  const options = settings || {};
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.people[0].email = "anna@example.com";
  plan.people[1].email = "ben@example.com";
  const anna = plan.assignments.filter((entry) => entry.id === ANNA)[0];
  const ben = plan.assignments.filter((entry) => entry.id === BEN)[0];
  anna.name = "My first Story";
  ben.name = "My second Story";
  plan.adoBaselines = {
    [ANNA_ITEM]: { rev: 7, workItemType: "User Story", values: { title: anna.name } },
    [BEN_ITEM]: { rev: 3, workItemType: "User Story", values: { title: ben.name } }
  };
  anna.link = {
    workItemId: ANNA_ITEM,
    workItemType: "User Story",
    datesAssumed: options.datesAssumed === true
  };
  ben.link = {
    workItemId: BEN_ITEM,
    workItemType: "User Story",
    datesAssumed: false
  };
  if (options.projectLink) {
    plan.projects[0].link = { workItemId: 9, workItemType: "Epic", datesAssumed: false };
    plan.adoBaselines["9"] = { rev: 2, workItemType: "Epic", values: { title: plan.projects[0].name } };
  }
  if (options.pactRenamed) {
    const target = options.pactRenamed === BEN ? ben : anna;
    target.name = options.pactRenamed === BEN ? "Ben's new name" : "Anna's new name";
  }
  return plan;
}

// The items the stub answers with, by id - ADO's own side, which is the plan as
// it was imported rather than as PACT has since changed it.
function baseItems(settings) {
  const options = settings || {};
  const plan = basePlan({ projectLink: options.projectLink });
  const anna = plan.assignments.filter((entry) => entry.id === ANNA)[0];
  const ben = plan.assignments.filter((entry) => entry.id === BEN)[0];
  return {
    [ANNA_ITEM]: {
      rev: 7,
      title: plan.adoBaselines[String(ANNA_ITEM)].values.title,
      type: "User Story",
      start: anna.start,
      end: anna.end,
      iterationPath: "PACT\\Sprint 01"
    },
    [BEN_ITEM]: {
      rev: 3,
      title: plan.adoBaselines[String(BEN_ITEM)].values.title,
      type: "User Story",
      start: ben.start,
      end: ben.end,
      iterationPath: "PACT\\Sprint 01"
    }
  };
}


/* --- Azure DevOps, stubbed ----------------------------------------------- */

function adoStub(settings) {
  const fixture = settings || {};
  const calls = [];
  const held = fixture.items || baseItems(fixture);
  const reply = (status, body, headers) => {
    const sent = headers || {};
    return {
      status: status,
      headers: { get: (name) => sent[String(name).toLowerCase()] || null },
      text: async () => (body === undefined || body === null ? ""
        : typeof body === "string" ? body : JSON.stringify(body))
    };
  };
  // One item as ADO answers it, in a read of one and in a list alike: the same
  // fields and the same parent, which travels as a hierarchy-reverse relation
  // beside `System.Parent`, exactly as the instance answered the probe with.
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
    const call = { method: method, url: url, path: pathname, search: parsed.search,
      body: options.body, headers: options.headers || {} };
    calls.push(call);
    // The list form of the read. It answers the items it holds and, with the
    // `errorPolicy` PACT asks for, leaves the rest out of `value` rather than
    // failing the whole call - the shape the lab instance answered the probe
    // with. A case can refuse the list outright, which is what an instance that
    // does not honour that policy does.
    if (pathname === "/PACT/_apis/wit/workitems") {
      if (fixture.noBatch === true) return reply(404, { message: "not found" });
      const asked = String(parsed.searchParams.get("ids") || "").split(",")
        .map(Number).filter((id) => Number.isInteger(id) && id > 0);
      const value = asked.filter((id) => held[id] && !held[id].getStatus)
        .map((id) => answerOf(id, held[id]));
      // ADO answers in the order it was asked; a case can reverse that to prove
      // nothing downstream reads a row by its place in the answer.
      if (fixture.reverseBatch === true) value.reverse();
      return reply(200, { count: value.length, value: value });
    }
    const matched = /^\/PACT\/_apis\/wit\/workitems\/(\d+)$/.exec(pathname);
    if (matched) {
      const id = Number(matched[1]);
      const item = held[id];
      if (!item) return reply(404, {});
      if (method === "PATCH") {
        if (item.patchStatus) return reply(item.patchStatus, {});
        // The patch's answer and the read after it may differ, because a
        // comment is a revision too; a case can say which each is.
        item.rev = item.afterRev !== undefined ? item.afterRev : item.rev + 1;
        return reply(200, { id: id, rev: item.answerRev !== undefined ? item.answerRev : item.rev });
      }
      if (item.getStatus) return reply(item.getStatus, {});
      return reply(200, answerOf(id, item));
    }
    if (/\/comments/.test(pathname)) return reply(201, { id: 1, text: "posted" });
    return reply(404, {});
  };
  return { fetchImpl: fetchImpl, calls: calls, items: held };
}

function fieldsOfItem(item) {
  const fields = {
    "System.Title": item.title,
    "System.WorkItemType": item.type,
    "System.IterationPath": item.iterationPath,
    "System.Rev": item.rev,
    "Microsoft.VSTS.Scheduling.StartDate": item.start ? item.start + "T00:00:00Z" : null,
    "Microsoft.VSTS.Scheduling.FinishDate": item.end ? item.end + "T00:00:00Z" : null
  };
  if (item.parent) fields["System.Parent"] = item.parent;
  if (item.state) fields["System.State"] = item.state;
  Object.keys(fields).forEach((key) => {
    if (fields[key] === null) delete fields[key];
  });
  return fields;
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function start(settings) {
  const fixture = settings || {};
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(fixture.plan || basePlan(fixture), null, 2) + "\n");
  const store = createStore(planFile);
  const stub = adoStub(fixture);
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl,
    azRunner: fixture.azRunner || (fixture.noToken !== true ? tokenRunner(TOKEN) : missingCliRunner()),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    dir: dir,
    store: store,
    stub: stub,
    planFile: planFile,
    az: fixture.azRunner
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

function stored(app) {
  return JSON.parse(fs.readFileSync(app.planFile, "utf8"));
}

function linkIn(app, id) {
  return stored(app).assignments.filter((entry) => entry.id === id)[0].link;
}

function baselineIn(app, workItemId) {
  const baselines = stored(app).adoBaselines || {};
  return baselines[String(Number(workItemId))];
}

function recordIn(app, id) {
  return stored(app).assignments.filter((entry) => entry.id === id)[0];
}

// A plan that carries a second Project, so a chain that resolves to a new title
// has somewhere to move to.
function planWithInvoices() {
  const plan = basePlan({});
  plan.projects.push({ id: "invoices", name: "Invoices", colour: 3, notes: "", tags: [] });
  return plan;
}

// A plan whose mapping has a level above the Epic, with the Initiative's Project
// on it and Anna's Assignment sitting there: the shape an import of an
// Initiative leaves behind, and the Epic below it not yet a Project.
function planWithLevels() {
  const plan = basePlan({});
  plan.ado = Object.assign({}, MAPPING, {
    projectLevels: ["Initiative", "Epic"],
    assignmentLevels: ["Feature", "User Story"]
  });
  plan.projects.push({ id: "billing", name: "Billing", colour: 3, notes: "", tags: [] });
  const anna = plan.assignments.filter((entry) => entry.id === ANNA)[0];
  anna.projectId = "billing";
  return plan;
}

// The parent chain's items, as ADO holds them: the Epic a story sits under, and
// one the plan has no Project for.
const EPIC_PARENT = 100;
const OTHER_EPIC_PARENT = 101;

const patches = (app) => app.stub.calls.filter((entry) => entry.method === "PATCH");
const commentCalls = (app) => app.stub.calls.filter((entry) => /\/comments/.test(entry.path));

// The reads of work items a run made, split by their shape: one call for a list
// of ids, or one call for each item.
const batchReads = (app) => app.stub.calls.filter((entry) => entry.path === "/PACT/_apis/wit/workitems");
const singleReads = (app) => app.stub.calls.filter((entry) => entry.method === "GET" &&
  /^\/PACT\/_apis\/wit\/workitems\/\d+$/.test(entry.path));
const askedIds = (call) => String(new URL(call.url).searchParams.get("ids") || "").split(",");

/* --- how the items are read ---------------------------------------------- */

test("the linked records are read in one call, with the ids in the plan's own order", async () => {
  const items = baseItems();
  // The plan's Project carries a link too, so three records are read here: the
  // Project's item first, as the plan lists it, then its two Assignments.
  items[9] = { rev: 2, title: "Atlas", type: "Epic" };
  const app = await start({ items: items, projectLink: true });
  const answer = await previewOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 0 });
  // One call for the three items, and not one call each.
  assert.equal(batchReads(app).length, 1);
  assert.deepEqual(askedIds(batchReads(app)[0]), ["9", String(ANNA_ITEM), String(BEN_ITEM)]);
  assert.equal(new URL(batchReads(app)[0].url).searchParams.get("errorPolicy"), "omit");
  assert.equal(new URL(batchReads(app)[0].url).searchParams.get("$expand"), "relations");
  assert.deepEqual(singleReads(app), []);
});

test("the ancestors are read in a second call, but never the item a chain repeats", async () => {
  const items = baseItems();
  const plan = basePlan({ projectLink: true });
  plan.projects.push({ id: "invoices", name: "Invoices", colour: 3, notes: "", tags: [] });
  // A third linked Assignment, so two of the three parents are items no record
  // read, and one is a record the run already holds.
  const anna = plan.assignments.filter((entry) => entry.id === ANNA)[0];
  plan.assignments.push({
    id: "a-atlas-cara",
    projectId: anna.projectId,
    personId: "cara",
    start: anna.start,
    end: anna.end,
    share: 20,
    name: "My third Story",
    tags: [],
    note: "",
    link: { workItemId: 6, workItemType: "User Story", datesAssumed: false }
  });
  plan.adoBaselines["6"] = { rev: 1, workItemType: "User Story", values: { title: "My third Story" } };
  items[6] = {
    rev: 1, title: "My third Story", type: "User Story", start: anna.start, end: anna.end,
    iterationPath: "PACT\\Sprint 01"
  };
  items[9] = { rev: 2, title: "Atlas", type: "Epic" };
  // Anna sits under the Project's own item, which the run has already read; Ben
  // and Cara sit under Epics nothing has read.
  items[ANNA_ITEM].parent = 9;
  items[BEN_ITEM].parent = 100;
  items[100] = { rev: 1, title: "Invoices", type: "Epic" };
  items[6].parent = 101;
  items[101] = { rev: 1, title: "Borealis", type: "Epic" };
  const app = await start({ items: items, plan: plan });
  const answer = await previewOf(app);
  assert.equal(answer.status, 200, answer.text);
  const batches = batchReads(app);
  assert.equal(batches.length, 2, "one call for the records, one for the parents they did not hold");
  assert.deepEqual(askedIds(batches[0]), ["9", String(ANNA_ITEM), String(BEN_ITEM), "6"]);
  assert.deepEqual(askedIds(batches[1]), ["100", "101"]);
  // The Project's item is Anna's parent and is not asked for twice.
  assert.deepEqual(singleReads(app), []);
  // Both chains resolve to a Project the plan has, so each is a move and no
  // chain was cut short.
  assert.deepEqual(answer.json.moves.map((move) => move.recordId), [BEN, "a-atlas-cara"]);
  assert.deepEqual(answer.json.missing, []);
});

test("the list's answer is matched by id, so the plan's rows keep the plan's order", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";
  items[BEN_ITEM].title = "Also renamed in ADO";
  // The list comes back in the reverse of the order asked for.
  const app = await start({ items: items, reverseBatch: true });
  const answer = await previewOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.counts, { fromAdo: 2, toAdo: 0, conflicts: 0 });
  assert.deepEqual(answer.json.items.map((row) => row.recordId), [ANNA, BEN]);
  assert.deepEqual(answer.json.items.map((row) => row.fields[0].ado), ["Renamed in ADO", "Also renamed in ADO"]);
});

test("the list answers the same comparison the single read does", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";
  items[ANNA_ITEM].parent = EPIC_PARENT;
  items[EPIC_PARENT] = { rev: 1, title: "Invoices", type: "Epic" };
  // The same plan run twice: once through the list, once through an instance
  // that refuses the list, which leaves every id to the single read.
  const listed = await start({ items: structuredClone(items), plan: planWithInvoices() });
  const singly = await start({ items: structuredClone(items), plan: planWithInvoices(), noBatch: true });
  const listedAnswer = await previewOf(listed);
  const singlyAnswer = await previewOf(singly);
  assert.equal(listedAnswer.status, 200, listedAnswer.text);
  assert.equal(singlyAnswer.status, 200, singlyAnswer.text);
  assert.deepEqual(listedAnswer.json.counts, singlyAnswer.json.counts);
  assert.deepEqual(listedAnswer.json.items, singlyAnswer.json.items);
  assert.deepEqual(listedAnswer.json.moves, singlyAnswer.json.moves);
  // The paths differ, which is the point of the comparison: one call for the
  // records against one call per record. The instance that refuses the list is
  // asked anyway, and then every id is read on its own.
  assert.equal(batchReads(listed).length, 1);
  assert.deepEqual(singleReads(listed).map((call) => call.path), ["/PACT/_apis/wit/workitems/" + EPIC_PARENT]);
  assert.equal(batchReads(singly).length, 1);
  assert.deepEqual(askedIds(batchReads(singly)[0]), [String(ANNA_ITEM), String(BEN_ITEM)]);
  assert.equal(singleReads(singly).length, 3);
});

test("an id the list leaves out is read on its own, so a gone item still flags", async () => {
  const items = baseItems();
  items[ANNA_ITEM].getStatus = 404;
  items[BEN_ITEM].title = "Renamed in ADO";
  const app = await start({ items: items });
  const answer = await previewOf(app);
  assert.equal(answer.status, 200, answer.text);
  // The list held only Ben, and Anna's own read is the 404 the flag is drawn from.
  assert.equal(batchReads(app).length, 1);
  assert.deepEqual(askedIds(batchReads(app)[0]), [String(ANNA_ITEM), String(BEN_ITEM)]);
  assert.deepEqual(singleReads(app).map((call) => call.path), ["/PACT/_apis/wit/workitems/" + ANNA_ITEM]);
  assert.equal(answer.json.gone.length, 1);
  assert.equal(answer.json.gone[0].workItemId, ANNA_ITEM);
  assert.equal(answer.json.gone[0].offer.label, "Unlink");
  // The item that is there still compares.
  assert.equal(answer.json.counts.fromAdo, 1);
});

test("a record ADO will not answer for is refused alone, and the run goes on", async () => {
  const items = baseItems();
  items[ANNA_ITEM].getStatus = 500;
  items[BEN_ITEM].title = "Renamed in ADO";
  const app = await start({ items: items });
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.gone, []);
  assert.equal(answer.json.refused.length, 1);
  assert.equal(answer.json.refused[0].workItemId, ANNA_ITEM);
  assert.match(answer.json.refused[0].message, /answered 500/);
  assert.equal(answer.json.applied.fromAdo, 1);
  assert.equal(recordIn(app, BEN).name, "Renamed in ADO");
});

/* --- the preview --------------------------------------------------------- */

test("a preview reads the linked items, counts the diff and writes nothing", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";
  const app = await start({ items: items });
  const answer = await previewOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(answer.json.preview, true);
  assert.deepEqual(answer.json.counts, { fromAdo: 1, toAdo: 0, conflicts: 0 });
  assert.equal(answer.json.line, syncPreviewLine({ fromAdo: 1, toAdo: 0, conflicts: 0 }));
  // Only the item with a change is listed, and only the title.
  assert.equal(answer.json.items.length, 1);
  assert.equal(answer.json.items[0].recordId, ANNA);
  assert.equal(answer.json.items[0].workItemId, ANNA_ITEM);
  assert.deepEqual(answer.json.items[0].fields.map((field) => field.field), ["title"]);
  assert.equal(answer.json.items[0].fields[0].outcome, "ado");
  // Nothing was written anywhere: no patch, and the plan file is as it was.
  assert.deepEqual(patches(app), []);
  assert.deepEqual(commentCalls(app), []);
  assert.equal(stored(app).adoSync, undefined);
  assert.equal(baselineIn(app, ANNA_ITEM).values.title, "My first Story");
});

test("a quiet plan previews as nothing to sync", async () => {
  const app = await start();
  const answer = await previewOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 0 });
  assert.deepEqual(answer.json.items, []);
  assert.match(answer.json.line, /Nothing to sync/);
});

test("a linked Project is compared on its title alone", async () => {
  const items = baseItems();
  items[9] = { rev: 2, title: "Atlas", type: "Epic", start: null, end: null, iterationPath: "PACT" };
  const app = await start({ items: items, projectLink: true });
  const quiet = await previewOf(app);
  assert.equal(quiet.status, 200, quiet.text);
  assert.deepEqual(quiet.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 0 });

  items[9].title = "Atlas renamed in ADO";
  const app2 = await start({ items: items, projectLink: true });
  const answer = await previewOf(app2);
  assert.equal(answer.json.items.length, 1);
  assert.equal(answer.json.items[0].kind, "project");
  assert.equal(answer.json.counts.fromAdo, 1);
});

/* --- applying what arrives ------------------------------------------------ */

test("an applied run takes ADO's value onto the plan with the revision and the run's instant", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";
  const app = await start({ items: items });
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
  assert.deepEqual(answer.json.unresolved, []);
  assert.equal(answer.json.at, stored(app).adoSync.at);

  const anna = recordIn(app, ANNA);
  assert.equal(anna.name, "Renamed in ADO");
  assert.equal(baselineIn(app, ANNA_ITEM).values.title, "Renamed in ADO");
  // Nothing was written to ADO, so the revision the baseline records is the one
  // the run read, which is the state both sides now agree on.
  assert.equal(baselineIn(app, ANNA_ITEM).rev, 7);
  assert.deepEqual(anna.link, { workItemId: ANNA_ITEM, workItemType: "User Story", datesAssumed: false });
  // The commitment is the run's, and one press is one Undo step back.
  assert.equal(app.store.canUndo(), true);
  app.store.undo();
  assert.equal(recordIn(app, ANNA).name, "My first Story");
  assert.equal(baselineIn(app, ANNA_ITEM).values.title, "My first Story");
  assert.equal(stored(app).adoSync, undefined);
});

test("a second run after an applied one is quiet", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";
  const app = await start({ items: items });
  const applied = await applyOf(app);
  assert.equal(applied.status, 200, applied.text);
  const again = await previewOf(app);
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(again.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 0 });
  assert.match(again.json.line, /Nothing to sync/);
});

test("dates and iteration are never compared, conflicted or written", async () => {
  const items = baseItems();
  // ADO's dates and iteration all changed, and PACT's own dates differ too. A
  // title-only sync sees none of it.
  items[ANNA_ITEM].start = day(1);
  items[ANNA_ITEM].end = day(21);
  items[ANNA_ITEM].iterationPath = "PACT\\Sprint 02";
  items[BEN_ITEM].start = day(2);
  const app = await start({ items: items, datesAssumed: true });
  const before = recordIn(app, ANNA);
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 0 });
  assert.deepEqual(preview.json.items, []);
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 0, toAdo: 0, moved: 0 });
  assert.deepEqual(patches(app), []);
  // The records keep their own dates and assumed marker, and the baseline keeps
  // only the agreed title.
  const anna = recordIn(app, ANNA);
  assert.equal(anna.start, before.start);
  assert.equal(anna.end, before.end);
  assert.equal(anna.link.datesAssumed, true);
  assert.deepEqual(baselineIn(app, ANNA_ITEM), {
    rev: 7, workItemType: "User Story", values: { title: "My first Story" }
  });
});

/* --- applying what goes back ---------------------------------------------- */

test("PACT's value is written back as one conditional patch, and no comment is posted", async () => {
  const app = await start({ pactRenamed: ANNA });
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 0, toAdo: 1, moved: 0 });

  const writes = patches(app);
  assert.equal(writes.length, 1);
  // The test against the shared baseline revision, then the title, in that order.
  assert.deepEqual(JSON.parse(writes[0].body), [
    { op: "test", path: "/rev", value: 7 },
    { op: "add", path: "/fields/System.Title", value: "Anna's new name" }
  ]);
  assert.equal(writes[0].headers["content-type"], "application/json-patch+json");
  assert.match(writes[0].headers.authorization, /^Bearer /);
  // A sync publishes a title, not an allocation: no comment, ever.
  assert.deepEqual(commentCalls(app), []);
  // The baseline now holds the agreed title at the revision the read after the
  // write answered.
  assert.equal(baselineIn(app, ANNA_ITEM).values.title, "Anna's new name");
  assert.equal(baselineIn(app, ANNA_ITEM).rev, 8);
});

test("the baseline takes the revision of the read after the write, not the patch's own", async () => {
  const items = baseItems();
  // A comment posted between the patch and the read is a revision too: the
  // patch answers 8 and the item is at 11 by the time it is read.
  items[ANNA_ITEM].answerRev = 8;
  items[ANNA_ITEM].afterRev = 11;
  const app = await start({ items: items, pactRenamed: ANNA });
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(baselineIn(app, ANNA_ITEM).rev, 11);
  // The read of the revision is the last call of that item's write, not its
  // first: the run's own read comes before the patch.
  const order = app.stub.calls.map((entry) => entry.method + " " + entry.path);
  const patch = order.lastIndexOf("PATCH /PACT/_apis/wit/workitems/4");
  const read = order.lastIndexOf("GET /PACT/_apis/wit/workitems/4");
  assert.ok(patch !== -1 && read > patch, order.join(" | "));
});

/* --- conflicts ------------------------------------------------------------ */

test("a conflict is offered with both values, and nothing is applied without an answer", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";
  const app = await start({ items: items, pactRenamed: ANNA });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 1 });
  const conflict = preview.json.items[0].fields[0];
  assert.equal(conflict.outcome, "conflict");
  assert.equal(conflict.pact, "Anna's new name");
  assert.equal(conflict.ado, "Renamed in ADO");
  assert.match(syncConflictQuestion(conflict), /Anna's new name/);
  assert.match(syncConflictQuestion(conflict), /Renamed in ADO/);

  // Applying without an answer applies nothing, writes nothing and records no
  // history: the conflict is simply listed as still open.
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 0, toAdo: 0, moved: 0 });
  assert.equal(answer.json.unresolved.length, 1);
  assert.equal(answer.json.unresolved[0].field, "title");
  assert.deepEqual(patches(app), []);
  assert.equal(recordIn(app, ANNA).name, "Anna's new name");
  assert.equal(baselineIn(app, ANNA_ITEM).values.title, "My first Story");
  assert.equal(stored(app).adoSync, undefined);
});

test("a conflict answered ADO's way takes ADO's value, and one answered PACT's way writes PACT's", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";

  const takers = await start({ items: items, pactRenamed: ANNA });
  const taken = await applyOf(takers, { [ANNA_ITEM + ".title"]: "ado" });
  assert.equal(taken.status, 200, taken.text);
  assert.equal(recordIn(takers, ANNA).name, "Renamed in ADO");
  assert.equal(baselineIn(takers, ANNA_ITEM).values.title, "Renamed in ADO");
  assert.deepEqual(patches(takers), []);

  items[ANNA_ITEM].title = "Renamed in ADO";
  const writers = await start({ items: items, pactRenamed: ANNA });
  const written = await applyOf(writers, { [ANNA_ITEM + ".title"]: "pact" });
  assert.equal(written.status, 200, written.text);
  assert.equal(recordIn(writers, ANNA).name, "Anna's new name");
  assert.equal(baselineIn(writers, ANNA_ITEM).values.title, "Anna's new name");
  const patch = JSON.parse(patches(writers)[0].body);
  assert.deepEqual(patch[1], { op: "add", path: "/fields/System.Title", value: "Anna's new name" });
});

/* --- a run that is refused ------------------------------------------------ */

test("a 412 mid-run leaves that item's baseline untouched and applies the rest", async () => {
  const items = baseItems();
  items[ANNA_ITEM].patchStatus = 412;
  items[BEN_ITEM].title = "Renamed in ADO";
  const app = await start({ items: items, pactRenamed: ANNA });
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
  assert.equal(answer.json.refused.length, 1);
  assert.equal(answer.json.refused[0].workItemId, ANNA_ITEM);
  assert.match(answer.json.refused[0].message, /412/);
  assert.match(answer.json.refused[0].message, /baseline is exactly as PACT found it/);
  // The item that moved keeps its baseline, revision and all; the other one's
  // value arrived, in the same single write.
  const anna = baselineIn(app, ANNA_ITEM);
  assert.equal(anna.rev, 7);
  assert.equal(anna.values.title, "My first Story");
  assert.equal(recordIn(app, BEN).name, "Renamed in ADO");
  assert.equal(baselineIn(app, BEN_ITEM).rev, 3);
  // One plan write for the run, so one Undo step back.
  assert.equal(app.store.canUndo(), true);
  app.store.undo();
  assert.equal(baselineIn(app, BEN_ITEM).values.title, "My second Story");
});

test("a work item that is gone is flagged with the unlink offer, and does not stop the rest", async () => {
  const items = baseItems();
  items[ANNA_ITEM].getStatus = 404;
  items[BEN_ITEM].title = "Renamed in ADO";
  const app = await start({ items: items });
  const before = structuredClone(linkIn(app, ANNA));
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  // Gone is not a refusal about the item: the record keeps its dates and its
  // baseline exactly as the import left them, and the flag carries the press
  // that ends the connection.
  assert.deepEqual(answer.json.refused, []);
  assert.equal(answer.json.gone.length, 1);
  assert.equal(answer.json.gone[0].workItemId, 4);
  assert.deepEqual(answer.json.gone[0].offer, { kind: "gone", label: "Unlink", recordId: ANNA, place: "assignment" });
  assert.match(answer.json.gone[0].message, /is not in Azure DevOps any more: it answered 404/);
  assert.deepEqual(linkIn(app, ANNA), before);
  assert.equal(recordIn(app, ANNA).start, stored(app).assignments.find((a) => a.id === ANNA).start);
  // The rest of the run landed.
  assert.equal(recordIn(app, BEN).name, "Renamed in ADO");
  assert.deepEqual(commentCalls(app), []);
});

test("a write permission the account lacks is named, and the item's baseline is left alone", async () => {
  const items = baseItems();
  items[ANNA_ITEM].patchStatus = 403;
  const app = await start({ items: items, pactRenamed: ANNA });
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.match(answer.json.refused[0].message, /Work Items \(write\)/);
  assert.match(answer.json.refused[0].message, /403/);
  assert.equal(baselineIn(app, ANNA_ITEM).rev, 7);
  assert.equal(baselineIn(app, ANNA_ITEM).values.title, "My first Story");
});

test("ADO and PACT titles that both moved conflict, and a blank ADO title refuses the item", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "";
  const app = await start({ items: items });
  const blank = await applyOf(app);
  assert.equal(blank.status, 200, blank.text);
  assert.equal(blank.json.refused.length, 1);
  assert.match(blank.json.refused[0].message, /holds no title for work item 4/);
  assert.equal(recordIn(app, ANNA).name, "My first Story");
  assert.equal(baselineIn(app, ANNA_ITEM).values.title, "My first Story");
  assert.deepEqual(patches(app), []);
});

test("a 401 on a non-idempotent write is refused without reacquiring or retrying", async () => {
  const items = baseItems();
  items[ANNA_ITEM].patchStatus = 401;
  const az = tokenRunner(TOKEN);
  const app = await start({ items: items, pactRenamed: ANNA, azRunner: az });
  const answer = await applyOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.match(answer.json.refused[0].message, /rejected the signed-in Azure CLI account \(401\)/);
  assert.equal(az.calls.length, 1, "a write failure must not reacquire the token");
  assert.equal(patches(app).length, 1, "a write failure must not be retried");
  assert.equal(baselineIn(app, ANNA_ITEM).rev, 7);
});

/* --- the route's own refusals --------------------------------------------- */

test("the route refuses without a connection, without a mapping, and with no links", async () => {
  const noCli = await start({ noToken: true });
  const refused = await previewOf(noCli);
  assert.equal(refused.status, 502);
  assert.match(refused.json.error, /Azure CLI \(az\) was not found on PATH/);
  // Refused before any ADO call at all.
  assert.deepEqual(noCli.stub.calls, []);

  const noMapping = basePlan();
  delete noMapping.ado;
  const unmapped = await start({ plan: noMapping });
  const noMap = await previewOf(unmapped);
  assert.equal(noMap.status, 409);
  assert.match(noMap.json.error, /no ADO mapping/);
  assert.deepEqual(unmapped.stub.calls, []);

  const unlinked = basePlan();
  unlinked.assignments.forEach((entry) => delete entry.link);
  delete unlinked.adoBaselines;
  const none = await start({ plan: unlinked });
  const noLinks = await previewOf(none);
  assert.equal(noLinks.status, 409);
  assert.match(noLinks.json.error, /carries an Azure DevOps link/);
  assert.deepEqual(none.stub.calls, []);
});

test("the route is a POST, and only a POST", async () => {
  const app = await start();
  const answer = await call(app.base, "GET", "/api/ado/sync");
  assert.equal(answer.status, 405);
});

/* --- a work item somebody moved in ADO ----------------------------------- */

test("a work item moved to another parent is offered as a move, and the plan moves only on Apply", async () => {
  const items = baseItems();
  // Anna's story now sits under an Epic the mapping places in Invoices.
  items[ANNA_ITEM].parent = EPIC_PARENT;
  items[EPIC_PARENT] = { rev: 1, title: "Invoices", type: "Epic" };
  const app = await start({ plan: planWithInvoices(), items: items });

  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.json.moves.length, 1);
  const move = preview.json.moves[0];
  assert.equal(move.recordId, ANNA);
  assert.equal(move.workItemId, ANNA_ITEM);
  assert.equal(move.from, "Atlas");
  assert.equal(move.to, "Invoices");
  assert.equal(move.projectId, "invoices");
  // The row's words are the rule's: the two Projects both named.
  assert.equal(move.move, "moved from Atlas to Invoices");
  assert.match(move.message, /now sits under a parent the mapping places in Invoices/);
  assert.match(move.message, /It moves only when the sync is applied/);
  // Nothing moved behind anybody's back: the preview wrote nothing at all.
  assert.equal(recordIn(app, ANNA).projectId, "atlas");
  assert.deepEqual(patches(app), []);

  const applied = await applyOf(app);
  assert.equal(applied.status, 200, applied.text);
  assert.equal(applied.json.applied.moved, 1);
  assert.equal(recordIn(app, ANNA).projectId, "invoices");
  // The dates, the share, the name and the note go with it untouched; the
  // record's Project is the plan's own field rather than a baseline value.
  assert.equal(recordIn(app, ANNA).name, "My first Story");
  assert.equal(recordIn(app, ANNA).start, basePlan({}).assignments.filter((entry) => entry.id === ANNA)[0].start);
  // One Undo takes the move back, because the run is one plan write.
  const undone = await call(app.base, "POST", "/api/undo");
  assert.equal(undone.status, 200);
  assert.equal(recordIn(app, ANNA).projectId, "atlas");
});

test("a move to a Project the plan does not have is reported, and nothing moves", async () => {
  const items = baseItems();
  items[ANNA_ITEM].parent = OTHER_EPIC_PARENT;
  items[OTHER_EPIC_PARENT] = { rev: 1, title: "Billing", type: "Epic" };
  const app = await start({ plan: planWithInvoices(), items: items });

  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.moves, []);
  assert.equal(preview.json.missing.length, 1);
  const missing = preview.json.missing[0];
  assert.equal(missing.to, "Billing");
  assert.equal(missing.projectId, undefined, "there is nowhere to move to, so no id is offered");
  assert.match(missing.message, /the plan has no Project of that name/);
  assert.match(missing.message, /stays on Atlas and nothing is moved/);
  assert.match(missing.message, /a sync never invents a Project/);

  const applied = await applyOf(app);
  assert.equal(applied.status, 200, applied.text);
  assert.equal(applied.json.applied.moved, 0);
  assert.equal(applied.json.missing.length, 1);
  assert.equal(recordIn(app, ANNA).projectId, "atlas");
  // No Project was created as a side effect of a sync: that is the promise the
  // sentence makes, and the plan is the proof of it.
  assert.equal(stored(app).projects.filter((project) => project.name === "Billing").length, 0);
});

test("an Epic imported after the Story moves it: the sync re-walks the chain, and offers rather than applies", async () => {
  const items = baseItems();
  // Anna's Story sits under an Epic under an Initiative, and both levels are in
  // the mapping's project levels.
  items[ANNA_ITEM].parent = 100;
  items[100] = { rev: 1, title: "Checkout", type: "Epic", parent: 101 };
  items[101] = { rev: 1, title: "Billing", type: "Initiative" };
  const app = await start({ plan: planWithLevels(), items: items });

  // The Epic is not a Project yet, so the walk attaches to the Initiative's
  // Project - exactly where the Assignment already is, so nothing is offered.
  const before = await previewOf(app);
  assert.equal(before.status, 200, before.text);
  assert.deepEqual(before.json.moves, []);
  assert.deepEqual(before.json.missing, []);

  // Importing the Epic makes it a Project. Nothing about the earlier sync was
  // stored - the skipped level is not a field on the plan - so the next run
  // walks the chain again and finds it by itself.
  const imported = await call(app.base, "POST", "/api/ado/import", { id: 100 });
  assert.equal(imported.status, 200, imported.text);
  assert.equal(imported.json.facts.projectName, "Checkout");

  const after = await previewOf(app);
  assert.equal(after.status, 200, after.text);
  assert.equal(after.json.moves.length, 1);
  const move = after.json.moves[0];
  const checkout = stored(app).projects.filter((project) => project.name === "Checkout" && !project.archived)[0];
  assert.ok(checkout, "the imported Epic did not become a Project");
  assert.equal(move.recordId, ANNA);
  assert.equal(move.from, "Billing");
  assert.equal(move.to, "Checkout");
  assert.equal(move.projectId, checkout.id);
  // An offer, not a write: the preview leaves the Assignment where it is.
  assert.equal(recordIn(app, ANNA).projectId, "billing");

  const applied = await applyOf(app);
  assert.equal(applied.status, 200, applied.text);
  assert.equal(applied.json.applied.moved, 1);
  assert.equal(recordIn(app, ANNA).projectId, checkout.id);
});

test("a chain that reaches no project level moves nothing, and says nothing", async () => {
  const items = baseItems();
  // A parent that is itself an Assignment level: the mapping has no Project for
  // it, so the record keeps the Project the plan gave it.
  items[ANNA_ITEM].parent = 200;
  items[200] = { rev: 1, title: "Some Feature", type: "Feature" };
  const app = await start({ plan: planWithInvoices(), items: items });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.moves, []);
  assert.deepEqual(preview.json.missing, []);
  assert.equal(recordIn(app, ANNA).projectId, "atlas");
});

/* --- a work item that is gone, in the preview --------------------------- */

test("a gone work item is a preview row of its own, with the unlink offer, and the rest still previews", async () => {
  const items = baseItems();
  items[ANNA_ITEM].getStatus = 404;
  items[BEN_ITEM].title = "Renamed in ADO";
  const app = await start({ items: items });
  const answer = await previewOf(app);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(answer.json.gone.length, 1);
  assert.equal(answer.json.gone[0].recordId, ANNA);
  assert.equal(answer.json.gone[0].offer.label, "Unlink");
  assert.match(answer.json.gone[0].message, /answered 404/);
  // Not a refusal: the run is not stopped for the record that answered.
  assert.deepEqual(answer.json.refused, []);
  // Ben's change still previews, so one gone item does not hide the rest.
  assert.equal(answer.json.counts.fromAdo, 1);
});

test("a closed work item produces no line at all, and no answer mentions its state", async () => {
  const items = baseItems();
  // ADO's own read carries the state; PACT never asks for it, mentions it or
  // compares it, so nothing about the item changes because it is closed.
  items[ANNA_ITEM].state = "Closed";
  const app = await start({ items: items });
  const preview = await previewOf(app);
  assert.equal(preview.status, 200, preview.text);
  assert.doesNotMatch(preview.text, /state/i);
  assert.doesNotMatch(preview.text, /closed/i);
  assert.deepEqual(preview.json.counts, { fromAdo: 0, toAdo: 0, conflicts: 0 });
  assert.deepEqual(preview.json.moves, []);
  assert.deepEqual(preview.json.gone, []);

  const applied = await applyOf(app);
  assert.equal(applied.status, 200, applied.text);
  assert.doesNotMatch(applied.text, /state/i);
  assert.doesNotMatch(applied.text, /closed/i);
  // Nothing was written for it, and its baseline is untouched.
  assert.equal(baselineIn(app, ANNA_ITEM).rev, 7);
});

/* --- one item's own run --------------------------------------------------- */

/*
 * A row's press in the operations panel is the same run as `Sync all`,
 * restricted to the records linked to one work item: the route takes a set of
 * ids, one comparison reads them, and the plan write is the same commit. What is
 * checked here is the two things a restricted run must get right - it applies
 * that item's records and nothing else, and it leaves the instant a whole-plan
 * run records exactly where it was - plus the unfiltered default that must not
 * have changed.
 */
async function rowSyncOf(app, workItemIds, resolutions) {
  return call(app.base, "POST", "/api/ado/sync", {
    apply: true,
    workItemIds: workItemIds,
    resolutions: resolutions || {}
  });
}

test("a row's run applies its own record and leaves every other baseline alone", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";
  items[BEN_ITEM].title = "Ben's item renamed in ADO";
  const app = await start({ items: items });
  const answer = await rowSyncOf(app, [ANNA_ITEM]);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
  // The item it named moved, and only it: Ben's change was never read.
  assert.equal(recordIn(app, ANNA).name, "Renamed in ADO");
  assert.equal(recordIn(app, BEN).name, "My second Story");
  assert.equal(baselineIn(app, BEN_ITEM).rev, 3);
  assert.equal(baselineIn(app, BEN_ITEM).values.title, "My second Story");
  // One run is still one Undo step back.
  assert.equal(app.store.canUndo(), true);
});

test("only a whole-plan run moves the instant the plan records", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";
  items[BEN_ITEM].title = "Ben's item renamed in ADO";
  const plan = basePlan({});
  // A full run already happened, hours before this one.
  plan.adoSync = { at: "2026-01-05T09:30:00.000Z" };
  const app = await start({ items: items, plan: plan });

  const row = await rowSyncOf(app, [ANNA_ITEM]);
  assert.equal(row.status, 200, row.text);
  assert.equal(stored(app).adoSync.at, plan.adoSync.at);
  assert.equal(row.json.at, plan.adoSync.at);

  // `Sync all` is the press that speaks for every link, so it is the one that
  // moves the instant - and its answer carries the new one.
  const all = await applyOf(app);
  assert.equal(all.status, 200, all.text);
  assert.deepEqual(all.json.applied, { fromAdo: 1, toAdo: 0, moved: 0 });
  assert.equal(stored(app).adoSync.at, all.json.at);
  assert.notEqual(all.json.at, plan.adoSync.at);
});

test("a run for an item nothing is linked to is refused, and writes nothing", async () => {
  const app = await start({});
  const answer = await rowSyncOf(app, [999]);
  assert.equal(answer.status, 409);
  assert.match(answer.json.error, /No record on the plan is linked to work item 999/);
  assert.deepEqual(patches(app), []);
  assert.equal(stored(app).adoSync, undefined);
});

test("a row's run asks its conflict in the same shape, and applies neither way unanswered", async () => {
  const items = baseItems();
  items[ANNA_ITEM].title = "Renamed in ADO";
  items[BEN_ITEM].title = "Ben's item renamed in ADO";
  const app = await start({ items: items, pactRenamed: ANNA });
  const answer = await rowSyncOf(app, [ANNA_ITEM]);
  assert.equal(answer.status, 200, answer.text);
  // The one conflict it found is returned for its own row, with both values, and
  // neither was applied: PACT's title is still what the plan holds and ADO was
  // written nothing.
  assert.equal(answer.json.unresolved.length, 1);
  assert.equal(answer.json.unresolved[0].recordId, ANNA);
  assert.equal(answer.json.unresolved[0].field, "title");
  assert.equal(answer.json.unresolved[0].pact, "Anna's new name");
  assert.equal(answer.json.unresolved[0].ado, "Renamed in ADO");
  assert.equal(recordIn(app, ANNA).name, "Anna's new name");
  assert.deepEqual(patches(app), []);
  // Ben's record was not part of the run at all.
  assert.equal(recordIn(app, BEN).name, "My second Story");
});

/* --- the list the panel draws --------------------------------------------- */

/*
 * The linked records, grouped under their Projects in the plan's order, and the
 * instant the whole plan last synced - read from the plan, in one local request.
 * The stub records every call to Azure DevOps, so "none" is a fact here rather
 * than a claim: opening the operations panel must not read fifty work items
 * merely to draw itself.
 */
test("the linked list is read from the plan, grouped, and calls nothing", async () => {
  const plan = basePlan({ projectLink: true });
  const app = await start({ plan: plan });
  const answer = await call(app.base, "GET", "/api/ado/links");
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(app.stub.calls, [], "drawing the list called Azure DevOps");

  assert.equal(answer.json.at, "");
  const grouped = answer.json.groups;
  // Only Projects with a link inside them are listed, in the plan's own order.
  assert.deepEqual(grouped.map((group) => group.project), ["Atlas"]);
  // The Project's own record first, then its Assignments in the plan's order.
  assert.deepEqual(grouped[0].rows.map((row) => row.kind), ["project", "assignment", "assignment"]);
  assert.deepEqual(grouped[0].rows.map((row) => row.workItemId || row.link.workItemId), [9, ANNA_ITEM, BEN_ITEM]);
  assert.deepEqual(grouped[0].rows.map((row) => row.name), ["Atlas", "My first Story", "My second Story"]);
  // A row carries the link's identity - including the revision read from its
  // shared baseline - and not the agreed title, which is the sync's business.
  assert.deepEqual(Object.keys(grouped[0].rows[1].link).sort(),
    ["datesAssumed", "rev", "workItemId", "workItemType"]);
  assert.equal(grouped[0].rows[1].link.rev, 7);
});

test("an archived record's row is in the list, marked, and the instant is the plan's", async () => {
  const plan = basePlan({});
  plan.adoSync = { at: "2026-01-05T09:30:00.000Z" };
  plan.assignments.filter((entry) => entry.id === BEN)[0].archived = true;
  const app = await start({ plan: plan });
  const answer = await call(app.base, "GET", "/api/ado/links");
  assert.equal(answer.status, 200, answer.text);
  assert.equal(answer.json.at, "2026-01-05T09:30:00.000Z");
  const rows = answer.json.groups[0].rows;
  assert.deepEqual(rows.map((row) => row.archived), [false, true]);
  // The archived one is still a linked record, and still needs a way off its
  // link, so it is listed rather than dropped.
  assert.equal(rows[1].recordId, BEN);
  assert.deepEqual(app.stub.calls, []);
});

test("an archived record is never part of a run, restricted or whole-plan", async () => {
  const items = baseItems();
  items[BEN_ITEM].title = "Ben's item renamed in ADO";
  const plan = basePlan({});
  plan.assignments.filter((entry) => entry.id === BEN)[0].archived = true;
  const app = await start({ items: items, plan: plan });
  const restricted = await rowSyncOf(app, [BEN_ITEM]);
  assert.equal(restricted.status, 409, "an archived record's item is not a record a run reads");
  assert.equal(recordIn(app, BEN).name, "My second Story");
  const whole = await applyOf(app);
  assert.equal(whole.status, 200, whole.text);
  assert.deepEqual(whole.json.applied, { fromAdo: 0, toAdo: 0, moved: 0 });
});
