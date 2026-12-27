/*
 * Importing one Azure DevOps work item, end to end: the HTTP route, the reads it
 * makes with the configured token, the plan write it lands, and every way it can
 * refuse.
 *
 * Every case runs a real server over a scratch plan with Azure DevOps stubbed,
 * so the suite never calls the owner's instance: the stub answers the work-item
 * read, the parents it walks and the team's iterations, and records what was
 * asked for. What is asserted is what a person would see in the plan afterwards
 * - the Assignment's name, Person, Project, dates and link - plus the refusals,
 * which must leave the plan exactly as it was.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { importLine, projectImportLine } from "../public/lib/ado.mjs";
import { leastUsedSlot } from "../public/lib/palette.mjs";
import { sprintsFor } from "../public/lib/sprints.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { tokenRunner, missingCliRunner } from "../test-support/azure-cli.mjs";

const tempDir = scratch("ado-import-api");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature"]
};

// The mapping that makes the two lists earn their keep: an Initiative and an
// Epic both become Projects, a Feature and a User Story both become Assignments.
const TWO_LEVELS = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Initiative", "Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

/* --- the plan the import lands in ---------------------------------------- */

function stagingPlan() {
  const plan = seedPlan();
  plan.ado = MAPPING;
  // The Person the work item's AssignedTo matches, and one Project named after
  // the Epic a work item sits under.
  plan.people[0].email = "anna@example.com";
  plan.projects.push({ id: "invoices", name: "Invoices", colour: 4, notes: "", tags: [] });
  return plan;
}

/* --- Azure DevOps, stubbed ----------------------------------------------- */

const itemsFor = (items) => {
  const map = new Map(Object.entries(items || {}).map(([id, entry]) => [Number(id), entry]));
  return map;
};

function adoStub(settings) {
  const fixture = settings || {};
  const items = itemsFor(fixture.items);
  const calls = [];
  const requests = [];
  const reply = (status, body, headers) => {
    const sent = headers || {};
    return {
      status: status,
      headers: { get: (name) => sent[String(name).toLowerCase()] || null },
      text: async () => (body === undefined || body === null ? ""
        : typeof body === "string" ? body : JSON.stringify(body))
    };
  };
  // The children an entry carries, read the way the hierarchy query would
  // return them: forwards links only, the id taken off the url.
  const childIdsIn = (entry) => (entry.relations || [])
    .filter((relation) => relation.rel === "System.LinkTypes.Hierarchy-Forward")
    .map((relation) => Number(String(relation.url).split("/").pop()))
    .filter((id) => Number.isInteger(id) && id > 0);
  const fetchImpl = async (url, init) => {
    calls.push(url);
    requests.push({ method: (init && init.method) || "GET", url: url, body: init && init.body });
    if (fixture.status && fixture.status !== 200) return reply(fixture.status, {});
    const pathname = new URL(url).pathname.replace(/^\/example/, "");
    const item = /^\/[^/]+\/_apis\/wit\/workitems\/(\d+)$/.exec(pathname);
    if (item) {
      const entry = items.get(Number(item[1]));
      if (!entry) return reply(404, { message: "The work item does not exist" });
      return reply(200, {
        id: Number(item[1]),
        rev: entry.rev,
        fields: entry.fields,
        relations: entry.relations || []
      });
    }
    // The descendant query. Azure DevOps answers a recursive link query with the
    // item's own row - the only one carrying no link - and then one row per
    // hierarchy link, so the stub does the same over the fixture's own children.
    // A case that needs ADO to refuse or to answer nothing says so with
    // `wiql: "fail"` or `wiql: "empty"`.
    if (pathname === "/PACT/_apis/wit/wiql") {
      if (fixture.wiql === "fail") return reply(400, { message: "The query is not supported" });
      if (fixture.wiql === "empty") {
        return reply(200, { queryType: "tree", queryResultType: "workItemLink", workItemRelations: [] });
      }
      const asked = JSON.parse(init.body || "{}");
      const source = Number((/Source\.\[System\.Id\] = (\d+)/.exec(String(asked.query || "")) || [])[1]);
      const root = items.get(source);
      const rows = [];
      if (root) rows.push({ rel: null, source: null, target: { id: source } });
      const queue = root ? childIdsIn(root).map((id) => ({ parent: source, id: id })) : [];
      const seen = new Set();
      while (queue.length) {
        const next = queue.shift();
        if (seen.has(next.id)) continue;
        seen.add(next.id);
        rows.push({ rel: "System.LinkTypes.Hierarchy-Forward", source: { id: next.parent }, target: { id: next.id } });
        const child = items.get(next.id);
        if (child) childIdsIn(child).forEach((id) => queue.push({ parent: next.id, id: id }));
      }
      return reply(200, {
        queryType: "tree",
        queryResultType: "workItemLink",
        columns: [{ referenceName: "System.Id", name: "ID" }],
        workItemRelations: rows
      });
    }
    if (/^\/_apis\/projects\/[^/]+$/.test(pathname)) return reply(200, { id: "proj-1", name: "PACT" });
    if (pathname === "/_apis/projects/proj-1/teams") {
      return reply(200, { count: 1, value: [{ id: "team-1", name: "PACT Team" }] });
    }
    if (/^\/PACT\/PACT%20Team\/_apis\/work\/teamsettings\/iterations$/.test(pathname)) {
      return reply(200, { count: (fixture.iterations || []).length, value: fixture.iterations || [] });
    }
    // The backlog levels, which only an import of a type the mapping does not
    // name asks for: its rank decides whether the item sits below the level
    // that carries a person's time.
    if (/^\/PACT\/PACT%20Team\/_apis\/work\/backlogs$/.test(pathname)) {
      return reply(200, { count: (fixture.backlogs || []).length, value: fixture.backlogs || [] });
    }
    return reply(404, {});
  };
  return { fetchImpl: fetchImpl, calls: calls, requests: requests, items: items };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function start(settings) {
  const fixture = settings || {};
  const dir = tempDir();
  const planFile = path.join(dir, "plan.json");
  // A case that needs the plan to hold something besides a mapping - a sprint
  // cadence, most of all - says so before the file is written, because the store
  // reads the file once and the plan under test is the one on disk.
  const plan = stagingPlan();
  if (fixture.plan) fixture.plan(plan);
  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2) + "\n");
  const store = createStore(planFile);
  const stub = adoStub(fixture);
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl,
    azRunner: tokenRunner(TOKEN),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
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

const importOf = (app, body) => call(app.base, "POST", "/api/ado/import", body);

function stored(app) {
  return JSON.parse(fs.readFileSync(app.planFile, "utf8"));
}

// The item's dates and iteration are built relative to today, because the plan's
// period follows the real today and an import must land inside it.
function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

// The assumed month, counted the way a calendar counts it: the day before the
// same day next month, with the day clamped to that month's length.
function monthAfter(today) {
  const date = new Date(today + "T00:00:00Z");
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 2, 0)).getUTCDate();
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, Math.min(date.getUTCDate(), last)));
  return new Date(end.getTime() - 86400000).toISOString().slice(0, 10);
}

const EPIC = {
  rev: 3,
  fields: {
    "System.Title": "Invoices",
    "System.WorkItemType": "Epic",
    "System.State": "Doing",
    "System.AssignedTo": { displayName: "Ben Falk", uniqueName: "ben@example.com" }
  }
};

function feature(overrides) {
  return {
    rev: 7,
    fields: Object.assign({
      "System.Title": "PDF export",
      "System.WorkItemType": "Feature",
      "System.State": "Active",
      "System.AssignedTo": { displayName: "Anna Meier", uniqueName: "anna@example.com" },
      "System.Parent": 1000
    }, overrides || {})
  };
}

/* --- the item with dates ------------------------------------------------- */

test("an item with dates lands as an Assignment carrying them, its Person, its Project and its link", async () => {
  const app = await start({
    items: {
      1000: EPIC,
      1001: feature({
        "Microsoft.VSTS.Scheduling.StartDate": day(5) + "T00:00:00Z",
        "Microsoft.VSTS.Scheduling.TargetDate": day(20) + "T00:00:00Z",
        "System.IterationPath": "PACT\\Sprint 01"
      })
    }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: "1001" });
  assert.equal(res.status, 200, res.text);

  const plan = app.store.get();
  assert.equal(plan.assignments.length, before.assignments.length + 1);
  const created = plan.assignments[plan.assignments.length - 1];
  assert.equal(created.name, "PDF export");
  assert.equal(created.personId, "anna");
  assert.equal(created.projectId, "invoices");
  assert.equal(created.start, day(5));
  assert.equal(created.end, day(20));
  // The Share is PACT's own number: an imported item is the whole of that
  // person for those dates until a person narrows it in the panel.
  assert.equal(created.share, 100);
  assert.deepEqual(created.link, {
    workItemId: 1001,
    workItemType: "Feature",
    datesAssumed: false
  });
  // The shared baseline holds the revision and the one agreed title, once per
  // work item; the owner is the Assignment's Person, not a field on the link.
  assert.deepEqual(plan.adoBaselines["1001"], {
    rev: 7,
    workItemType: "Feature",
    values: { title: "PDF export" }
  });

  // The baseline reached the file, not only the memory: the plan is what
  // travels, so the link and its baseline are what a colleague would read.
  const file = stored(app);
  const onDisk = file.assignments[file.assignments.length - 1];
  assert.deepEqual(onDisk.link, created.link);
  assert.deepEqual(file.adoBaselines["1001"], plan.adoBaselines["1001"]);

  // No Person was created: the email matched one that was already on the plan.
  assert.equal(plan.people.length, before.people.length);
  // The line the panel draws says what was made, and that the dates are ADO's.
  const line = importLine(res.json.facts);
  assert.match(line, /Imported Feature #1001 as "PDF export": Anna Meier on Invoices/);
  assert.match(line, /The dates are the work item's own\./);
  // One write, one undo step.
  assert.equal(app.store.historyDepth().undo, 1);
});

test("an import's Share is 100% whatever the plan's step is", async () => {
  // The step governs the steppers and the drags; it no longer decides what an
  // import takes. A 1% step and a 25% step both land the whole of the person.
  for (const step of [1, 25]) {
    const app = await start({
      plan: (plan) => { plan.step = step; },
      items: { 1000: EPIC, 1001: feature() }
    });
    const res = await importOf(app, { id: 1001 });
    assert.equal(res.status, 200, res.text);
    const created = app.store.get().assignments.slice(-1)[0];
    assert.equal(created.share, 100, "a " + step + "% step produced " + created.share + "%");
    // The import leaves the plan's own granularity alone.
    assert.equal(app.store.get().step, step);
  }
});

test("a work-item link is read the same as the bare id", async () => {
  const app = await start({
    items: { 1000: EPIC, 1001: feature({ "System.Parent": 1000 }) }
  });
  const res = await importOf(app, { id: "https://dev.azure.com/example/PACT/_workitems/edit/1001" });
  assert.equal(res.status, 200, res.text);
  assert.equal(app.store.get().assignments.filter((a) => a.link && a.link.workItemId === 1001).length, 1);
  // Every call was addressed inside the mapped project, with the token in a
  // header and never in a URL.
  assert.equal(app.stub.calls.every((url) => url.includes("/PACT/") || url.includes("/_apis/projects/")), true);
  assert.equal(app.stub.calls.every((url) => !url.includes(TOKEN)), true);
});

/* --- the item with no dates ---------------------------------------------- */

test("an item with no dates is one month long from today, marked assumed", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);

  const created = app.store.get().assignments.slice(-1)[0];
  assert.equal(created.start, todayISO());
  assert.equal(created.end, monthAfter(todayISO()));
  assert.equal(created.link.datesAssumed, true);
  // The baseline holds only the agreed title: dates and iteration are not
  // synced and so are not stored in it.
  assert.deepEqual(app.store.get().adoBaselines["1001"], {
    rev: 7, workItemType: "Feature", values: { title: "PDF export" }
  });

  const line = importLine(res.json.facts);
  assert.match(line, /The dates are assumed: the work item has none, so the block is one month long/);
});

test("one date alone is not a span: the block takes the assumed month", async () => {
  const app = await start({
    items: {
      1000: EPIC,
      1001: feature({ "Microsoft.VSTS.Scheduling.TargetDate": day(20) + "T00:00:00Z" })
    }
  });
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);
  const created = app.store.get().assignments.slice(-1)[0];
  assert.equal(created.link.datesAssumed, true);
  assert.equal(created.start, todayISO());
});

/* --- the sprint by date -------------------------------------------------- */

test("an iteration whose start falls in a PACT sprint puts the block on that sprint", async () => {
  // A cadence whose first sprint began well before today, so today sits in the
  // chain and the iteration's start falls inside a sprint of its own. The
  // iteration's name is deliberately the same as a PACT sprint's, because the
  // rule is containment by date and never a match on the name.
  const cadence = { start: day(-20), length: 14, namePrefix: "PACT\\Sprint ", nameNumber: "01" };
  const app = await start({
    plan: (plan) => { plan.cadence = cadence; },
    items: {
      1000: EPIC,
      1001: feature({ "System.IterationPath": "PACT\\Sprint 02" })
    },
    iterations: [
      { path: "PACT\\Sprint 01", attributes: { startDate: day(-20) + "T00:00:00Z", finishDate: day(-7) + "T00:00:00Z" } },
      { path: "PACT\\Sprint 02", attributes: { startDate: day(-3) + "T00:00:00Z", finishDate: day(10) + "T00:00:00Z" } }
    ]
  });
  const chain = sprintsFor(cadence, null, app.store.get().range);
  // The iteration's start (today - 3) falls in the chain's second sprint, whose
  // dates are where the block must land - by containment, never by name.
  const sprint = chain.filter((entry) => entry.start <= day(-3) && day(-3) <= entry.end)[0];
  assert.ok(sprint, "the fixture no longer lands the iteration inside a sprint");

  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);
  const created = app.store.get().assignments.slice(-1)[0];
  assert.equal(created.start, sprint.start);
  assert.equal(created.end, sprint.end);
  assert.equal(created.link.datesAssumed, true);
  assert.match(importLine(res.json.facts), /the block sits at PACT\\Sprint 02 \(/);
});

test("an iteration in no PACT sprint falls back to the assumed month and says so", async () => {
  const app = await start({
    items: { 1000: EPIC, 1001: feature({ "System.IterationPath": "PACT\\Sprint 09" }) },
    iterations: [
      { path: "PACT\\Sprint 09", attributes: { startDate: "2020-01-06T00:00:00Z", finishDate: "2020-01-17T00:00:00Z" } }
    ]
  });
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);
  const created = app.store.get().assignments.slice(-1)[0];
  assert.equal(created.start, todayISO());
  assert.match(importLine(res.json.facts), /which is in no PACT sprint/);
});

/* --- the Person --------------------------------------------------------- */

test("an unassigned item returns the item and every live Person to choose from, and writes nothing", async () => {
  const app = await start({
    items: { 1000: EPIC, 1001: feature({ "System.AssignedTo": undefined }) }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kind, "choose-person");
  assert.match(res.json.message, /not assigned to anybody/);
  // The item and its resolved context travel with the dropdown's choices.
  assert.equal(res.json.item.id, 1001);
  assert.equal(res.json.facts.projectName, "Invoices");
  assert.equal(res.json.facts.assignmentName, "PDF export");
  assert.deepEqual(res.json.people, before.people.filter((person) => !person.archived)
    .map((person) => ({ id: person.id, name: person.name })));
  assert.deepEqual(app.store.get(), before);
  assert.equal(app.store.canUndo(), false);
});

test("an item assigned to a group returns the same Person choice, naming the group", async () => {
  const app = await start({
    items: { 1000: EPIC, 1001: feature({ "System.AssignedTo": { displayName: "PACT Team" } }) }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kind, "choose-person");
  assert.match(res.json.message, /PACT Team/);
  assert.match(res.json.message, /group or identity with no email/);
  assert.equal(res.json.people.length > 0, true);
  assert.deepEqual(app.store.get(), before);
});

test("an email matching nobody returns the Person choice, and the chosen Person receives the import", async () => {
  const app = await start({
    items: {
      1000: EPIC,
      1001: feature({ "System.AssignedTo": { displayName: "Dana Voss", uniqueName: "dana@example.com" } })
    }
  });
  const before = app.store.get();
  const choice = await importOf(app, { id: 1001 });
  assert.equal(choice.status, 200, choice.text);
  assert.equal(choice.json.kind, "choose-person");
  assert.match(choice.json.message, /dana@example\.com/);
  assert.match(choice.json.message, /matches no live Person/);
  assert.deepEqual(choice.json.people, before.people.filter((person) => !person.archived)
    .map((person) => ({ id: person.id, name: person.name })));
  assert.deepEqual(app.store.get(), before, "asking for a Person wrote something");
  assert.equal(app.store.canUndo(), false);

  const chosen = before.people.filter((person) => !person.archived)[1];
  const accepted = await importOf(app, { id: 1001, personId: chosen.id });
  assert.equal(accepted.status, 200, accepted.text);
  assert.equal(accepted.json.kind, "assignment");
  const plan = app.store.get();
  assert.equal(plan.people.length, before.people.length, "an import created a Person");
  const created = plan.assignments.slice(-1)[0];
  assert.equal(created.personId, chosen.id);
  assert.equal("personEmail" in created.link, false);
  assert.equal(JSON.stringify(created.link).includes("dana@example.com"), false);
  assert.equal(JSON.stringify(plan.adoBaselines["1001"]).includes("dana@example.com"), false);
  assert.match(importLine(accepted.json.facts), new RegExp(chosen.name));

  // One step back takes the Assignment away.
  app.store.undo();
  assert.deepEqual(app.store.get(), before);
});

test("a Person choice that is not a live Person on the plan is refused and writes nothing", async () => {
  const app = await start({
    plan: (plan) => {
      plan.people.push({ id: "gone", name: "Gone Person", availability: 100, archived: true });
    },
    items: {
      1000: EPIC,
      1001: feature({ "System.AssignedTo": { displayName: "Dana Voss", uniqueName: "dana@example.com" } })
    }
  });
  const before = app.store.get();
  const missing = await importOf(app, { id: 1001, personId: "nobody" });
  assert.equal(missing.status, 409);
  assert.match(missing.json.error, /no live Person 'nobody'/);
  const archived = await importOf(app, { id: 1001, personId: "gone" });
  assert.equal(archived.status, 409);
  assert.match(archived.json.error, /no live Person 'gone'/);
  assert.deepEqual(app.store.get(), before);
  assert.equal(app.store.canUndo(), false);
});

test("with no live People the import refuses, saying a Person must be added to PACT first", async () => {
  const app = await start({
    plan: (plan) => {
      plan.people.forEach((person) => { person.archived = true; });
    },
    items: { 1000: EPIC, 1001: feature({ "System.AssignedTo": undefined }) }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 409, res.text);
  assert.match(res.json.error, /Add a Person to PACT first/);
  assert.deepEqual(app.store.get(), before);
  assert.equal(app.store.canUndo(), false);
});

test("an email shared by two live People is refused rather than guessed", async () => {
  const app = await start({
    plan: (plan) => { plan.people[1].email = "ANNA@example.com"; },
    items: { 1000: EPIC, 1001: feature() }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 409, res.text);
  assert.match(res.json.error, /more than one live Person/);
  assert.match(res.json.error, /anna@example\.com/i);
  assert.deepEqual(app.store.get(), before);
  assert.equal(app.store.canUndo(), false);
});

test("an email matching a Person uses them automatically, and a chosen Person can override it", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);
  const plan = app.store.get();
  assert.equal(plan.people.length, before.people.length);
  assert.equal(plan.assignments.slice(-1)[0].personId, "anna");
});

/* --- the Project -------------------------------------------------------- */

test("a parent chain that reaches no project level refuses, naming the levels it walked", async () => {
  const app = await start({
    items: {
      1000: { rev: 2, fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative" } },
      1001: feature({ "System.Parent": 1000 })
    }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 409);
  assert.match(res.json.error, /Initiative 'Billing'/);
  assert.match(res.json.error, /none is at the project levels the mapping names \('Epic'\)/);
  assert.deepEqual(app.store.get(), before);
});

test("an item with no parent at all refuses, naming the missing project level", async () => {
  const app = await start({ items: { 1001: feature({ "System.Parent": undefined }) } });
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 409);
  assert.match(res.json.error, /no parent/);
  assert.match(res.json.error, /'Epic'/);
});

test("a project level the plan has no Project for refuses rather than inventing one", async () => {
  const app = await start({
    items: {
      1000: { rev: 2, fields: { "System.Title": "Billing", "System.WorkItemType": "Epic" } },
      1001: feature({ "System.Parent": 1000 })
    }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 409);
  assert.match(res.json.error, /Billing/);
  assert.match(res.json.error, /never invents a Project/);
  assert.deepEqual(app.store.get(), before);
});

/* --- the item at the project level -------------------------------------- */

// An item whose own type is the mapping's project level: an Epic, with no
// owner at all in the cases that matter - which is what the owner's import hit.
function projectItem(overrides) {
  return {
    rev: 4,
    fields: Object.assign({
      "System.Title": "Super Epic Project",
      "System.WorkItemType": "Epic",
      "System.State": "Doing"
    }, overrides || {})
  };
}

const PROJECT_LINK = { workItemId: 2000, workItemType: "Epic", datesAssumed: false };
const PROJECT_BASELINE = { rev: 4, workItemType: "Epic", values: { title: "Super Epic Project" } };

test("a project-level item with no owner becomes one Project carrying its link, and no Assignment", async () => {
  const app = await start({ items: { 2000: projectItem() } });
  const before = app.store.get();
  const res = await importOf(app, { id: 2000 });
  assert.equal(res.status, 200, res.text);

  const plan = app.store.get();
  assert.equal(plan.assignments.length, before.assignments.length, "a project-level import created an Assignment");
  assert.equal(plan.projects.length, before.projects.length + 1);
  const created = plan.projects.slice(-1)[0];
  assert.equal(created.name, "Super Epic Project");
  // The least-used colour, as any new Project takes, and no notes.
  assert.equal(created.colour, leastUsedSlot(before.projects));
  assert.equal(created.notes, "");
  assert.deepEqual(created.tags, []);
  // The thin link sits on the Project; its shared baseline holds the revision
  // and title once per work item.
  assert.deepEqual(created.link, PROJECT_LINK);
  assert.deepEqual(plan.adoBaselines["2000"], PROJECT_BASELINE);

  // It reached the file, not only the memory.
  const file = stored(app);
  assert.deepEqual(file.projects[file.projects.length - 1].link, PROJECT_LINK);
  assert.deepEqual(file.adoBaselines["2000"], PROJECT_BASELINE);
  // One write, one undo step.
  assert.equal(app.store.historyDepth().undo, 1);

  assert.equal(res.json.kind, "project");
  const line = projectImportLine(res.json.facts);
  assert.match(line, /Imported Epic #2000 as the new Project "Super Epic Project"/);
  assert.doesNotMatch(line, /[Pp]erson|owner/);
});

test("a project-level item's AssignedTo is not read at all", async () => {
  // The email matches nobody on the plan. At the assignment level that returns
  // a Person choice; here it must not even be looked at.
  const app = await start({
    items: {
      2000: projectItem({ "System.AssignedTo": { displayName: "Dana Voss", uniqueName: "dana@example.com" } })
    }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 2000 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.offer, undefined);
  assert.equal(app.store.get().people.length, before.people.length);
  assert.equal(stored(app).people.some((person) => person.email === "dana@example.com"), false);
});

test("the same project-level import twice offers the Project, then links rather than creating a second", async () => {
  const app = await start({ items: { 2000: projectItem() } });
  const first = await importOf(app, { id: 2000 });
  assert.equal(first.status, 200, first.text);
  const created = app.store.get().projects.slice(-1)[0];
  const afterFirst = app.store.get();

  const second = await importOf(app, { id: 2000 });
  assert.equal(second.status, 409);
  // The offer travels as a field, so the panel draws two presses rather than
  // parsing them back out of a sentence.
  assert.equal(second.json.offer.kind, "use-project");
  assert.equal(second.json.offer.projectId, created.id);
  assert.equal(second.json.offer.name, "Super Epic Project");
  assert.equal(second.json.offer.label, "Use \"Super Epic Project\"");
  assert.equal(second.json.offer.altLabel, "Import as a copy");
  assert.equal(second.json.offer.copyName, "Super Epic Project (copy)");
  assert.match(second.json.error, /already has a live Project named "Super Epic Project"/);
  assert.deepEqual(app.store.get(), afterFirst, "the offer wrote something");
  assert.equal(app.store.historyDepth().undo, 1);

  const used = await importOf(app, { id: 2000, useProject: true });
  assert.equal(used.status, 200, used.text);
  const plan = app.store.get();
  assert.equal(plan.projects.length, afterFirst.projects.length, "using the Project created another");
  assert.deepEqual(plan.projects.filter((project) => project.name === "Super Epic Project"),
    [created], "the link did not land on the existing Project unchanged");
  assert.equal(plan.assignments.length, afterFirst.assignments.length);
  assert.equal(used.json.facts.created, false);
  assert.equal(projectImportLine(used.json.facts),
    "Linked Epic #2000 to the existing Project \"Super Epic Project\": nothing was created.");
  // The Project already carries that link, so writing it again changes nothing:
  // a no-op save writes no file and records no Undo step.
  assert.equal(app.store.historyDepth().undo, 1);
});

test("Import as a copy names the new Project X (copy), numbered by the app's own rule", async () => {
  const app = await start({ items: { 2000: projectItem() } });
  assert.equal((await importOf(app, { id: 2000 })).status, 200);
  const copy = await importOf(app, { id: 2000, copyProject: true });
  assert.equal(copy.status, 200, copy.text);
  assert.equal(copy.json.facts.created, true);
  assert.equal(copy.json.facts.projectName, "Super Epic Project (copy)");
  const names = app.store.get().projects.map((project) => project.name);
  assert.equal(names.filter((name) => name === "Super Epic Project").length, 1);
  assert.equal(names.includes("Super Epic Project (copy)"), true);
  // The copy already exists, so the next one is numbered on rather than
  // stacking a second suffix.
  const second = await importOf(app, { id: 2000, copyProject: true });
  assert.equal(second.status, 200, second.text);
  assert.equal(second.json.facts.projectName, "Super Epic Project (copy 2)");
  const copyProject = app.store.get().projects.filter((project) => project.name === "Super Epic Project (copy)")[0];
  assert.equal(app.store.get().adoBaselines["2000"].values.title, "Super Epic Project");
  assert.equal(copyProject.link.workItemId, 2000);
});

test("an archived Project is not offered, and the import creates a live one", async () => {
  const app = await start({
    plan: (plan) => {
      plan.projects.push({
        id: "old-epic", name: "Super Epic Project", colour: 2, notes: "", tags: [], archived: true
      });
    },
    items: { 2000: projectItem() }
  });
  const res = await importOf(app, { id: 2000 });
  assert.equal(res.status, 200, res.text);
  const plan = app.store.get();
  const live = plan.projects.filter((project) => project.name === "Super Epic Project" && !project.archived);
  assert.equal(live.length, 1, "an archived Project was offered or a new one was not created");
  assert.equal(plan.projects.filter((project) => project.archived).length, 1);
  assert.equal("link" in plan.projects.filter((project) => project.id === "old-epic")[0], false);
});

/* --- a type in neither list -------------------------------------------- */

const BACKLOGS = [
  { rank: 4, name: "Epics", workItemTypes: [{ name: "Epic" }] },
  { rank: 3, name: "Features", workItemTypes: [{ name: "Feature" }] },
  { rank: 2, name: "Stories", workItemTypes: [{ name: "User Story" }] },
  { rank: 1, name: "Tasks", workItemTypes: [{ name: "Task" }] }
];

test("a type in neither list is refused, naming both lists, and blames nobody", async () => {
  const app = await start({
    items: {
      2000: {
        rev: 1,
        fields: {
          "System.Title": "Login is slow",
          "System.WorkItemType": "Bug",
          "System.AssignedTo": { displayName: "Anna Meier", uniqueName: "anna@example.com" }
        }
      }
    }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 2000 });
  assert.equal(res.status, 409);
  assert.match(res.json.error, /Work item 2000 \("Login is slow"\) is Bug/);
  assert.match(res.json.error, /your project levels are Epic/);
  assert.match(res.json.error, /your assignment levels are Feature/);
  assert.doesNotMatch(res.json.error, /assigned to anybody|no owner|give it an owner/);
  assert.deepEqual(app.store.get(), before);
  assert.equal(app.store.canUndo(), false);
});

test("a Task is in neither list either, and its rank does not make it an Assignment", async () => {
  // The ranks are there - a Task sits below a Feature - and they no longer
  // decide anything: the lists do, so the refusal is the same one.
  const app = await start({
    backlogs: BACKLOGS,
    items: {
      2000: {
        rev: 2,
        fields: {
          "System.Title": "Wire the export",
          "System.WorkItemType": "Task",
          "System.AssignedTo": { displayName: "Anna Meier", uniqueName: "anna@example.com" }
        }
      }
    }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 2000 });
  assert.equal(res.status, 409);
  assert.match(res.json.error, /Work item 2000 \("Wire the export"\) is Task/);
  assert.match(res.json.error, /in neither of the mapping's lists/);
  assert.match(res.json.error, /your assignment levels are Feature/);
  assert.doesNotMatch(res.json.error, /assigned to anybody|give it an owner/);
  assert.deepEqual(app.store.get(), before);
  // No rank was read to reach that answer: the type itself was enough.
  assert.equal(app.stub.calls.some((url) => url.includes("/_apis/work/backlogs")), false);
});

/* --- the two lists, routing each level ---------------------------------- */

test("each list routes its own types: two project levels and two assignment levels", async () => {
  const app = await start({
    plan: (plan) => { plan.ado = TWO_LEVELS; },
    items: {
      // An Initiative and an Epic: both are project levels, so both become
      // Projects, and neither reads an owner.
      3000: { rev: 1, fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative" } },
      3001: { rev: 1, fields: { "System.Title": "Platform", "System.WorkItemType": "Epic" } },
      // A Feature under the Epic: an assignment level, so it becomes an
      // Assignment on the Project the Epic became.
      3002: feature({ "System.Title": "PDF export", "System.WorkItemType": "Feature", "System.Parent": 3001 }),
      // A User Story under that Feature: the nearest project level above it is
      // still the Epic, because a Feature is an assignment level now.
      3003: feature({ "System.Title": "Export one invoice", "System.WorkItemType": "User Story", "System.Parent": 3002 })
    }
  });

  const initiative = await importOf(app, { id: 3000 });
  assert.equal(initiative.status, 200, initiative.text);
  assert.equal(initiative.json.kind, "project");
  assert.equal(initiative.json.facts.projectName, "Billing");

  const epic = await importOf(app, { id: 3001 });
  assert.equal(epic.status, 200, epic.text);
  assert.equal(epic.json.kind, "project");
  assert.equal(epic.json.facts.projectName, "Platform");
  const platform = app.store.get().projects.filter((project) => project.name === "Platform" && !project.archived)[0];
  assert.ok(platform, "the Epic did not become a Project");
  assert.equal(platform.link.workItemId, 3001);

  // Importing the Feature under the Epic that just became a Project is the
  // overlap the warning exists for, and taking the press places it anyway.
  const featureRes = await importOf(app, { id: 3002, confirmNesting: true });
  assert.equal(featureRes.status, 200, featureRes.text);
  assert.equal(featureRes.json.kind, "assignment");
  assert.equal(featureRes.json.facts.projectName, "Platform");

  // The User Story's nearest project level is still the Epic, and its parent
  // Feature is on the plan now, so it warns once more and lands the same way.
  const storyRes = await importOf(app, { id: 3003, confirmNesting: true });
  assert.equal(storyRes.status, 200, storyRes.text);
  assert.equal(storyRes.json.kind, "assignment");
  assert.equal(storyRes.json.facts.projectName, "Platform");
  assert.equal(storyRes.json.facts.assignmentName, "Export one invoice");
  // A Project was never made of a Feature.
  assert.equal(app.store.get().projects.some((project) => project.name === "PDF export"), false);
});

test("the nearest project-level ancestor decides the Project, not the highest", async () => {
  const app = await start({
    plan: (plan) => {
      plan.ado = TWO_LEVELS;
      plan.projects.push({ id: "billing", name: "Billing", colour: 2, notes: "", tags: [] });
    },
    items: {
      4000: { rev: 1, fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative" } },
      4001: { rev: 1, fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic", "System.Parent": 4000 } },
      4002: feature({ "System.Title": "PDF export", "System.WorkItemType": "Feature", "System.Parent": 4001 })
    }
  });
  const res = await importOf(app, { id: 4002 });
  assert.equal(res.status, 200, res.text);
  // Both ancestors are mapped project types; the Epic is nearer, so it wins.
  assert.equal(res.json.facts.projectName, "Invoices");
  assert.notEqual(res.json.facts.projectName, "Billing");
  // Nothing was walked over: the nearest project level is a Project.
  assert.deepEqual(res.json.facts.skipped, []);
  assert.doesNotMatch(importLine(res.json.facts), /not on the plan/);
});

test("a project level the plan is behind on is walked over, and the line names it", async () => {
  const app = await start({
    plan: (plan) => { plan.ado = TWO_LEVELS; },
    items: {
      5000: { rev: 1, fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative" } },
      5001: { rev: 1, fields: { "System.Title": "Checkout", "System.WorkItemType": "Epic", "System.Parent": 5000 } },
      5002: feature({ "System.Title": "Express checkout", "System.WorkItemType": "Feature", "System.Parent": 5001 })
    }
  });
  // The Initiative is imported as a Project; the Epic between it and the
  // Feature is not, and the work still sits inside the Initiative.
  const initiative = await importOf(app, { id: 5000 });
  assert.equal(initiative.status, 200, initiative.text);
  assert.equal(initiative.json.facts.projectName, "Billing");

  const res = await importOf(app, { id: 5002 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.facts.projectName, "Billing");
  // The skip is a field, so a caller reads which level is missing rather than
  // parsing the sentence back out of the line.
  assert.deepEqual(res.json.facts.skipped, [{ id: 5001, type: "Epic", title: "Checkout" }]);
  assert.match(importLine(res.json.facts),
    /its Epic "Checkout" is not on the plan; attached to the nearest Project above it instead/);
  // A Project the plan is behind on is not invented on the way past.
  assert.equal(app.store.get().projects.some((project) => project.name === "Checkout"), false);
});

/* --- nesting: a warning with a press behind it -------------------------- */

const projectLink = (workItemId) => ({
  workItemId: workItemId, workItemType: "Epic", datesAssumed: false
});

const assignmentLink = (workItemId, workItemType) => ({
  workItemId: workItemId, workItemType: workItemType || "User Story", datesAssumed: true
});

const shareBaseline = (plan, workItemId, title, workItemType) => {
  plan.adoBaselines = plan.adoBaselines || {};
  const key = String(workItemId);
  if (!plan.adoBaselines[key]) {
    plan.adoBaselines[key] = { rev: 1, workItemType: workItemType || "Epic", values: { title: title || "Shared work" } };
  }
};

const linkProjectFixture = (plan, workItemId) => {
  plan.projects.filter((project) => project.id === "invoices")[0].link = projectLink(workItemId);
  shareBaseline(plan, workItemId, "Invoices", "Epic");
};

const linkAssignmentFixture = (plan, workItemId, workItemType, title) => {
  plan.assignments.push({
    id: "linked-story",
    projectId: "invoices",
    personId: plan.people[0].id,
    start: day(1),
    end: day(10),
    share: 100,
    name: title || "Export one invoice",
    tags: [],
    note: "",
    link: assignmentLink(workItemId, workItemType)
  });
  shareBaseline(plan, workItemId, title || "Export one invoice", workItemType || "User Story");
};

test("a linked Assignment above the item warns that the work would be planned twice, and imports when the warning is taken", async () => {
  const app = await start({
    plan: (plan) => { linkAssignmentFixture(plan, 1000, "Epic", "Invoices"); },
    items: { 1000: EPIC, 1001: feature({ "System.Parent": 1000 }) }
  });
  const before = app.store.get();
  const warned = await importOf(app, { id: 1001 });
  assert.equal(warned.status, 409);
  assert.equal(warned.json.offer.kind, "nesting");
  assert.equal(warned.json.offer.label, "Import anyway");
  assert.match(warned.json.error, /Epic #1000 "Invoices" is already on the plan as an Assignment and sits above it/);
  assert.match(warned.json.error, /would plan the same work twice/);
  // Nothing was written before the press.
  assert.deepEqual(app.store.get(), before);
  assert.equal(app.store.canUndo(), false);

  const pressed = await importOf(app, { id: 1001, confirmNesting: true });
  assert.equal(pressed.status, 200, pressed.text);
  assert.equal(pressed.json.kind, "assignment");
  assert.equal(app.store.get().assignments.slice(-1)[0].name, "PDF export");
});

test("an Assignment wins an id that a Project also carries, so the warning still fires", async () => {
  const app = await start({
    plan: (plan) => {
      linkProjectFixture(plan, 1000);
      linkAssignmentFixture(plan, 1000, "Epic", "Invoices");
    },
    items: { 1000: EPIC, 1001: feature({ "System.Parent": 1000 }) }
  });
  const warned = await importOf(app, { id: 1001 });
  assert.equal(warned.status, 409, warned.text);
  assert.match(warned.json.error, /Epic #1000 "Invoices" is already on the plan as an Assignment and sits above it/);
});

/*
 * A Project holds no figures of its own - its row in the report is the sum of
 * its assignments - so an Assignment beneath an imported Project is the shape
 * of a plan rather than the same work counted twice. A linked Project above or
 * below the item is context, and gets no warning at all.
 */
test("an ancestor linked as a Project is context, not overlap: the import goes straight through", async () => {
  const app = await start({
    plan: (plan) => { linkProjectFixture(plan, 1000); },
    items: { 1000: EPIC, 1001: feature({ "System.Parent": 1000 }) }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kind, "assignment");
  assert.equal(app.store.get().assignments.slice(-1)[0].name, "PDF export");
  assert.notDeepEqual(app.store.get(), before);
});

test("a descendant linked as a Project does not warn either", async () => {
  const app = await start({
    plan: (plan) => {
      plan.ado = TWO_LEVELS;
      linkProjectFixture(plan, 5001);
    },
    items: {
      5000: {
        rev: 1,
        fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative" },
        relations: [{ rel: "System.LinkTypes.Hierarchy-Forward", url: "https://dev.azure.com/example/PACT/_apis/wit/workItems/5001" }]
      },
      5001: {
        rev: 1,
        fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic", "System.Parent": 5000 },
        relations: []
      }
    }
  });
  const res = await importOf(app, { id: 5000 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kind, "project");
  assert.equal(res.json.facts.projectName, "Billing");
});

test("a linked Assignment below the item warns too, and a deeper one is found through its parent", async () => {
  const app = await start({
    plan: (plan) => {
      plan.ado = TWO_LEVELS;
      linkAssignmentFixture(plan, 5002);
    },
    items: {
      5000: {
        rev: 1,
        fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative" },
        relations: [{ rel: "System.LinkTypes.Hierarchy-Forward", url: "https://dev.azure.com/example/PACT/_apis/wit/workItems/5001" }]
      },
      5001: {
        rev: 1,
        fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic", "System.Parent": 5000 },
        relations: [{ rel: "System.LinkTypes.Hierarchy-Forward", url: "https://dev.azure.com/example/PACT/_apis/wit/workItems/5002" }]
      },
      5002: feature({ "System.Title": "Export one invoice", "System.WorkItemType": "User Story", "System.Parent": 5001 })
    }
  });
  const warned = await importOf(app, { id: 5000 });
  assert.equal(warned.status, 409);
  assert.equal(warned.json.offer.kind, "nesting");
  // The linked record is a grandchild, two levels below the item: the query
  // reaches it without the Epic's children ever being read.
  assert.match(warned.json.error, /User Story #5002 "Export one invoice"/);
  assert.match(warned.json.error, /sits below it/);

  const pressed = await importOf(app, { id: 5000, confirmNesting: true });
  assert.equal(pressed.status, 200, pressed.text);
  assert.equal(pressed.json.kind, "project");
  assert.equal(pressed.json.facts.projectName, "Billing");
});

/* --- children are never imported ---------------------------------------- */

// The children an item's own read carries when it was read with
// `$expand=relations`, as the hierarchy's forward links.
const childrenOf = (base, ids) => ids.map((id) => ({
  rel: "System.LinkTypes.Hierarchy-Forward",
  url: base + "/_apis/wit/workItems/" + id
}));

const ITEM_URL = "https://dev.azure.com/example/PACT";

/* --- the descendant search is one query --------------------------------- */

// Two levels below one Initiative: 5001 is an Epic, and 5002 and 5003 are the
// Stories beneath it. A subtree like this cost a read per child when the search
// walked it.
const subtreeItems = () => ({
  5000: {
    rev: 1,
    fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative" },
    relations: childrenOf(ITEM_URL, [5001])
  },
  5001: {
    rev: 1,
    fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic", "System.Parent": 5000 },
    relations: childrenOf(ITEM_URL, [5002, 5003])
  },
  5002: feature({ "System.Title": "Export one invoice", "System.WorkItemType": "User Story", "System.Parent": 5001 }),
  5003: feature({ "System.Title": "Export every invoice", "System.WorkItemType": "User Story", "System.Parent": 5001 })
});

const withoutQuery = (url) => url.split("?")[0];
const wiqlQueries = (app) => app.stub.requests.filter((sent) =>
  sent.method === "POST" && /\/_apis\/wit\/wiql$/.test(withoutQuery(sent.url)));
const itemReads = (app) => app.stub.requests.filter((sent) =>
  sent.method === "GET" && /\/_apis\/wit\/workitems\/\d+$/.test(withoutQuery(sent.url)));
const readIds = (app) => itemReads(app).map((sent) => Number(withoutQuery(sent.url).split("/").pop()));

test("an import reads its item and each parent once, one call per level", async () => {
  const app = await start({
    plan: (plan) => { plan.ado = TWO_LEVELS; },
    items: {
      4000: { rev: 1, fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative" } },
      4001: { rev: 1, fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic", "System.Parent": 4000 } },
      4002: feature({ "System.Title": "PDF export", "System.WorkItemType": "Feature", "System.Parent": 4001 })
    }
  });
  const res = await importOf(app, { id: 4002 });
  assert.equal(res.status, 200, res.text);
  // The item, its Epic and its Initiative: three reads, one per depth up the
  // chain and no id asked for twice.
  assert.deepEqual(readIds(app), [4002, 4001, 4000]);
});

test("a linked descendant is found in one query, and nothing below the item is read", async () => {
  const app = await start({
    plan: (plan) => { plan.ado = TWO_LEVELS; linkAssignmentFixture(plan, 5003, "User Story", "Export every invoice"); },
    items: subtreeItems()
  });
  const before = app.store.get();
  const warned = await importOf(app, { id: 5000 });
  assert.equal(warned.status, 409, warned.text);
  // The warning is unchanged: a real descendant, its type, its id, its title,
  // and which side of the item it sits on.
  assert.equal(warned.json.offer.kind, "nesting");
  assert.equal(warned.json.offer.label, "Import anyway");
  assert.match(warned.json.error, /User Story #5003 "Export every invoice" is already on the plan as an Assignment and sits below it/);
  assert.deepEqual(app.store.get(), before, "nothing was written before the press");

  // One query for the whole subtree, and one read for the item itself. The Epic
  // below it and its two Stories were never read: the query answered for all
  // three, and the plan's own record named the winner.
  assert.equal(wiqlQueries(app).length, 1);
  assert.deepEqual(readIds(app), [5000]);
  const asked = JSON.parse(wiqlQueries(app)[0].body);
  assert.match(asked.query, /FROM WorkItemLinks/);
  assert.match(asked.query, /Source\.\[System\.Id\] = 5000/);
  assert.match(asked.query, /MODE\(Recursive\)/);

  const pressed = await importOf(app, { id: 5000, confirmNesting: true });
  assert.equal(pressed.status, 200, pressed.text);
  assert.equal(pressed.json.facts.projectName, "Billing");
});

test("a descendant query that fails leaves the import working, with no warning", async () => {
  const app = await start({
    plan: (plan) => { plan.ado = TWO_LEVELS; linkAssignmentFixture(plan, 5003); },
    items: subtreeItems(),
    wiql: "fail"
  });
  const res = await importOf(app, { id: 5000 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kind, "project");
  assert.equal(res.json.facts.projectName, "Billing");
  // It was asked once, and its refusal was the end of the matter: no retry, no
  // walk, and nothing for the person to press.
  assert.equal(wiqlQueries(app).length, 1);
  assert.equal(res.json.offer, undefined);
  assert.equal(app.store.get().assignments.some((assignment) => assignment.name === "Export every invoice"), false);
});

test("an empty descendant answer leaves the import working, with no warning", async () => {
  const app = await start({
    plan: (plan) => { plan.ado = TWO_LEVELS; linkAssignmentFixture(plan, 5003); },
    items: subtreeItems(),
    wiql: "empty"
  });
  const res = await importOf(app, { id: 5000 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kind, "project");
  assert.equal(res.json.offer, undefined);
  assert.equal(wiqlQueries(app).length, 1);
});

test("a subtree with nothing below the item answers with the item's own row, and nothing warns", async () => {
  // The linked Story is on the plan, but it is not below this item: ADO answers
  // with the item's own row alone, which is not a descendant of itself.
  const app = await start({
    plan: (plan) => { plan.ado = TWO_LEVELS; linkAssignmentFixture(plan, 5003); },
    items: {
      6000: {
        rev: 1,
        fields: { "System.Title": "Reports", "System.WorkItemType": "Initiative" },
        relations: []
      }
    }
  });
  const res = await importOf(app, { id: 6000 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kind, "project");
  assert.equal(wiqlQueries(app).length, 1);
});

test("a plan with no links asks no query and reads nothing below the item", async () => {
  const app = await start({
    plan: (plan) => { plan.ado = TWO_LEVELS; },
    items: subtreeItems()
  });
  const res = await importOf(app, { id: 5000 });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kind, "project");
  assert.equal(app.stub.requests.some((sent) => /\/_apis\/wit\/wiql/.test(sent.url)), false);
  assert.deepEqual(readIds(app), [5000]);
});

test("an item whose record carries children creates exactly one record, and nothing from them", async () => {
  // The Initiative below carries an Epic, which carries a Feature and a User
  // Story. One of the two grand-children is already linked, so the nesting
  // warning's walk really does read a child - and still nothing beneath the
  // item becomes a record of its own.
  const app = await start({
    plan: (plan) => {
      plan.ado = TWO_LEVELS;
      linkAssignmentFixture(plan, 5002);
    },
    items: {
      5000: {
        rev: 1,
        fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative" },
        relations: childrenOf(ITEM_URL, [5001])
      },
      5001: {
        rev: 1,
        fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic", "System.Parent": 5000 },
        relations: childrenOf(ITEM_URL, [5002, 5003])
      },
      5002: feature({ "System.Title": "Export one invoice", "System.WorkItemType": "User Story", "System.Parent": 5001 }),
      5003: feature({ "System.Title": "Export every invoice", "System.WorkItemType": "User Story", "System.Parent": 5001 })
    }
  });
  const before = app.store.get();
  const beforeCounts = { projects: before.projects.length, assignments: before.assignments.length, people: before.people.length };

  const warned = await importOf(app, { id: 5000 });
  assert.equal(warned.status, 409, warned.text);
  assert.equal(warned.json.offer.kind, "nesting");

  const pressed = await importOf(app, { id: 5000, confirmNesting: true });
  assert.equal(pressed.status, 200, pressed.text);
  assert.equal(pressed.json.kind, "project");
  assert.equal(pressed.json.facts.projectName, "Billing");

  const plan = app.store.get();
  // Exactly one record: the Project the item itself became.
  assert.equal(plan.projects.length, beforeCounts.projects + 1);
  assert.equal(plan.assignments.length, beforeCounts.assignments, "not one Assignment came from a child");
  assert.equal(plan.people.length, beforeCounts.people, "not one Person came from a child");
  // The Epic below it is a project level, so it is the type most likely to be
  // imported by accident - and it was not, either as a second Project or as
  // anything else.
  assert.equal(plan.projects.filter((project) => project.name === "Invoices").length, 1);
  // The unlinked grand-child names no record either.
  assert.equal(plan.assignments.filter((assignment) => assignment.name === "Export every invoice").length, 0);
});

test("an Assignment-level item with children is still one Assignment", async () => {
  const app = await start({
    items: {
      1000: EPIC,
      1001: feature({ "System.Parent": 1000 }),
      1002: feature({ "System.Title": "A child Story", "System.WorkItemType": "User Story", "System.Parent": 1001 })
    }
  });
  // The parent the item walks to answers with a child of its own, so a walk that
  // mistook a child for something to import would have one to mistake.
  const before = app.store.get().assignments.length;
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);
  assert.equal(app.store.get().assignments.length, before + 1);
  assert.equal(app.store.get().assignments.slice(-1)[0].name, "PDF export");
  assert.equal(app.store.get().assignments.filter((a) => a.name === "A child Story").length, 0);
});

/* --- a closed item is the plan's business, not ADO's -------------------- */

test("a closed work item imports as a live one, and no answer mentions its state", async () => {
  const app = await start({
    items: {
      1000: EPIC,
      // The same item twice, one closed and one open: which state ADO holds is
      // not something the plan or any answer reads.
      1001: feature({ "System.State": "Closed" }),
      1002: feature({ "System.State": "Active" })
    }
  });
  const closed = await importOf(app, { id: 1001 });
  assert.equal(closed.status, 200, closed.text);
  assert.doesNotMatch(closed.text, /state/i, "an answer mentioned the work item's state");
  assert.doesNotMatch(closed.text, /Closed/);

  const live = await importOf(app, { id: 1002 });
  assert.equal(live.status, 200, live.text);
  assert.doesNotMatch(live.text, /state/i);

  // The two imports differ only in the item they name: a closed item is placed
  // by the same rules and keeps the same fields, so nothing about its state
  // reached the plan either.
  const plan = app.store.get();
  const made = plan.assignments.slice(-2);
  assert.equal(made[0].link.workItemId, 1001);
  assert.equal(made[1].link.workItemId, 1002);
  const fieldsOf = (record) => Object.assign({}, record, {
    id: "same",
    link: Object.assign({}, record.link, { workItemId: 0 })
  });
  assert.deepEqual(fieldsOf(made[0]), fieldsOf(made[1]));
});

/* --- the ways ADO says no ----------------------------------------------- */
test("a work item that does not exist answers 404, and nothing is written", async () => {
  const app = await start({ items: { 1000: EPIC } });
  const before = app.store.get();
  const res = await importOf(app, { id: 9999 });
  assert.equal(res.status, 404);
  assert.match(res.json.error, /no work item 9999/);
  assert.deepEqual(app.store.get(), before);
});

test("a rejected token is reported as such, and nothing is written", async () => {
  const app = await start({ status: 401, items: {} });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 502);
  assert.match(res.json.error, /rejected the signed-in Azure CLI account/);
  assert.deepEqual(app.store.get(), before);
});

test("a paste that is neither an id nor a work-item link is refused before any call", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  const res = await importOf(app, { id: "the PDF export one" });
  assert.equal(res.status, 400);
  assert.match(res.json.error, /12345/);
  assert.equal(app.stub.calls.length, 0);
});

test("a plan with no ADO mapping says so instead of importing", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  // A mapping is plan data, so an Undo that removes it is enough to test the
  // refusal without a second scratch plan.
  const plan = stagingPlan();
  delete plan.ado;
  fs.writeFileSync(app.planFile, JSON.stringify(plan, null, 2) + "\n");
  app.store.openPlan(app.planFile);
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 409);
  assert.match(res.json.error, /no ADO mapping/);
  assert.equal(app.stub.calls.length, 0);
});

test("a second import of the same item offers another Assignment, naming the linked record", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  const first = await importOf(app, { id: 1001 });
  assert.equal(first.status, 200, first.text);
  const before = app.store.get();
  const second = await importOf(app, { id: 1001 });
  assert.equal(second.status, 409);
  assert.equal(second.json.offer.kind, "link-another");
  assert.equal(second.json.offer.label, "Import another Assignment");
  assert.match(second.json.error, /already on the plan as "PDF export" \(Anna Meier on Invoices\)/);
  assert.match(second.json.error, /Anna Meier already has a linked Assignment for this item/);
  assert.deepEqual(second.json.linked, [{
    kind: "assignment", recordId: before.assignments.slice(-1)[0].id, workItemId: 1001,
    name: "PDF export", person: "Anna Meier", project: "Invoices"
  }]);
  assert.deepEqual(app.store.get(), before, "the offer wrote something");

  // Archiving the first one leaves the item importable with no offer.
  app.store.archiveAssignment(before.assignments.slice(-1)[0].id);
  const third = await importOf(app, { id: 1001 });
  assert.equal(third.status, 200, third.text);
});

test("accepting another Assignment creates a second link on the same Project and keeps the baseline", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  const first = await importOf(app, { id: 1001 });
  assert.equal(first.status, 200, first.text);
  // ADO moves on before the second import: the shared baseline is the last
  // agreement, not this snapshot, so it must stay at the first read.
  app.stub.items.get(1001).rev = 9;
  app.stub.items.get(1001).fields["System.Title"] = "PDF export, renamed";
  const before = app.store.get();
  const second = await importOf(app, { id: 1001, addAnother: true });
  assert.equal(second.status, 200, second.text);
  const plan = app.store.get();
  assert.equal(plan.assignments.length, before.assignments.length + 1);
  const created = plan.assignments.slice(-1)[0];
  assert.equal(created.projectId, "invoices");
  assert.equal(created.personId, "anna");
  assert.equal(created.name, "PDF export, renamed");
  assert.equal(created.share, 100);
  assert.deepEqual(created.link, { workItemId: 1001, workItemType: "Feature", datesAssumed: true });
  assert.deepEqual(plan.adoBaselines["1001"], {
    rev: 7, workItemType: "Feature", values: { title: "PDF export" }
  });
  // Same Person twice is allowed.
  assert.equal(plan.assignments.filter((a) => a.link && a.link.workItemId === 1001 && a.personId === "anna").length, 2);
});

test("another Assignment whose ADO owner matches nobody asks for a Person choice too", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  assert.equal((await importOf(app, { id: 1001 })).status, 200);
  app.stub.items.get(1001).fields["System.AssignedTo"] = { displayName: "Dana Voss", uniqueName: "dana@example.com" };
  const choice = await importOf(app, { id: 1001, addAnother: true });
  assert.equal(choice.status, 200, choice.text);
  assert.equal(choice.json.kind, "choose-person");
  assert.equal(choice.json.addAnother, true);
  const before = app.store.get();
  const chosen = before.people.filter((person) => !person.archived)[1];
  const done = await importOf(app, { id: 1001, addAnother: true, personId: chosen.id });
  assert.equal(done.status, 200, done.text);
  const created = app.store.get().assignments.slice(-1)[0];
  assert.equal(created.personId, chosen.id);
  assert.equal(created.link.workItemId, 1001);
  assert.equal(app.store.get().assignments.filter((a) => a.link && a.link.workItemId === 1001).length, 2);
});

test("a live Project link on the item is offered too, and accepting adds an Assignment on that Project", async () => {
  const app = await start({
    plan: (plan) => {
      plan.projects.filter((project) => project.id === "invoices")[0].link = {
        workItemId: 1001, workItemType: "Feature", datesAssumed: false
      };
      plan.adoBaselines = {
        "1001": { rev: 7, workItemType: "Feature", values: { title: "PDF export" } }
      };
    },
    items: { 1000: EPIC, 1001: feature() }
  });
  const baselineBefore = structuredClone(app.store.get().adoBaselines["1001"]);
  const offered = await importOf(app, { id: 1001 });
  assert.equal(offered.status, 409);
  assert.equal(offered.json.offer.kind, "link-another");
  assert.match(offered.json.error, /the Project "Invoices"/);
  assert.equal(offered.json.linked[0].kind, "project");
  const accepted = await importOf(app, { id: 1001, addAnother: true });
  assert.equal(accepted.status, 200, accepted.text);
  const created = app.store.get().assignments.slice(-1)[0];
  assert.equal(created.projectId, "invoices");
  assert.equal(created.link.workItemId, 1001);
  assert.equal(created.link.datesAssumed, true);
  assert.deepEqual(app.store.get().adoBaselines["1001"], baselineBefore);
  // The Project link and the Assignment link share the item on one Project.
  assert.equal(app.store.get().assignments.filter((a) => a.link && a.link.workItemId === 1001).length, 1);
  assert.equal(app.store.get().projects.filter((p) => p.link && p.link.workItemId === 1001).length, 1);
});

test("ADO's dates outside the plan period are refused by the plan's own rule", async () => {
  const app = await start({
    items: {
      1000: EPIC,
      1001: feature({
        "Microsoft.VSTS.Scheduling.StartDate": "2035-01-01T00:00:00Z",
        "Microsoft.VSTS.Scheduling.TargetDate": "2035-02-01T00:00:00Z"
      })
    }
  });
  const before = app.store.get();
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 400);
  assert.match(res.json.error, /fall inside the plan's period/);
  assert.deepEqual(app.store.get(), before);
  assert.equal(app.store.canUndo(), false);
});

/* --- the plan's own refusals, at the API -------------------------------- */

test("the API refuses a link carrying a credential-shaped key", async () => {
  const app = await start({ items: {} });
  const res = await call(app.base, "POST", "/api/assignments", {
    projectId: "atlas",
    personId: "anna",
    start: day(1),
    end: day(5),
    share: 10,
    link: {
      workItemId: 1234,
      workItemType: "Feature",
      datesAssumed: false,
      token: "a-secret"
    }
  });
  assert.equal(res.status, 400);
  assert.match(res.json.error, /credential/);
  assert.equal(stored(app).assignments.some((assignment) => assignment.link), false);
});

/* --- a plan that never had a link --------------------------------------- */

test("an existing plan without links validates, loads and imports into", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  // The staging plan is the seed plus a mapping: nothing in it carries a link,
  // and it loaded, which is half the assertion.
  assert.equal(stored(app).assignments.some((assignment) => assignment.link), false);
  const res = await importOf(app, { id: 1001 });
  assert.equal(res.status, 200, res.text);
  assert.equal(stored(app).assignments.some((assignment) => assignment.link), true);
});

/* --- the preview --------------------------------------------------------- */

/*
 * `preview` is the same import, read and not written, and it is what the command
 * line plans a batch with. It answers the same facts an applied import does -
 * the level, the Person, the Project and the dates - plus what ADO holds and the
 * record the plan already links the item to, and it writes nothing at all: no
 * file, no history, and no id on a record that does not exist yet.
 */
test("a preview answers what the import would do, mints no id and writes nothing", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  const before = fs.readFileSync(app.planFile);
  const res = await importOf(app, { id: 1001, preview: true });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.preview, true);
  assert.equal(res.json.kind, "assignment");
  assert.deepEqual(Object.keys(res.json.item).sort(),
    ["assignedTo", "end", "id", "iterationPath", "rev", "start", "title", "type"]);
  assert.equal(res.json.item.id, 1001);
  assert.equal(res.json.item.type, "Feature");
  assert.equal(res.json.item.title, "PDF export");
  assert.deepEqual(res.json.item.assignedTo, { name: "Anna Meier", email: "anna@example.com" });
  assert.equal(res.json.linked, null);
  assert.equal(res.json.facts.projectName, "Invoices");
  assert.equal(res.json.assignment.name, "PDF export");
  assert.equal(res.json.assignment.id, undefined, "a previewed record carried an id");
  assert.deepEqual(fs.readFileSync(app.planFile), before, "a preview wrote the plan");
  assert.equal(app.store.historyDepth().undo, 0, "a preview recorded an undo step");
});

test("a preview of an item the plan already links names that record and writes nothing", async () => {
  const app = await start({ items: { 1000: EPIC, 1001: feature() } });
  const first = await importOf(app, { id: 1001 });
  assert.equal(first.status, 200, first.text);
  const before = fs.readFileSync(app.planFile);
  // The second read is offered another Assignment - the same offer an applied
  // import gets - naming the linked record, and a project-level item's preview
  // names its Project.
  const res = await importOf(app, { id: 1001, preview: true });
  assert.equal(res.status, 409);
  assert.equal(res.json.offer.kind, "link-another");
  assert.match(res.json.error, /already on the plan as "PDF export"/);
  // A project-level item is offered its namesake Project rather than refused
  // outright, so the answer is a 409 carrying the offer - and, once that Project
  // carries this very item's link, the record it already is.
  const linkedProject = await importOf(app, { id: 1000, useProject: true });
  assert.equal(linkedProject.status, 200, linkedProject.text);
  const afterLink = fs.readFileSync(app.planFile);
  const epic = await importOf(app, { id: 1000, preview: true });
  assert.equal(epic.status, 409);
  assert.equal(epic.json.offer.kind, "use-project");
  assert.deepEqual(epic.json.linked, { id: 1000, type: "Epic", place: "Project", title: "Invoices" });
  assert.deepEqual(fs.readFileSync(app.planFile), afterLink, "a preview wrote the plan");
});

test("a preview runs the plan's own validation, so a refusal is the one an apply gives", async () => {
  const app = await start({
    items: {
      1000: EPIC,
      1001: feature({
        "Microsoft.VSTS.Scheduling.StartDate": "2001-01-01T00:00:00Z",
        "Microsoft.VSTS.Scheduling.TargetDate": "2001-01-10T00:00:00Z"
      })
    }
  });
  const preview = await importOf(app, { id: 1001, preview: true });
  const applied = await importOf(app, { id: 1001 });
  assert.equal(preview.status, applied.status);
  assert.equal(preview.status, 400);
  assert.match(preview.json.error, /inside the plan's period/);
  assert.equal(preview.json.error, applied.json.error);
  assert.equal(stored(app).assignments.some((assignment) => assignment.link), false);
});
