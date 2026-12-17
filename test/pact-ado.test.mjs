/*
 * The command line over Azure DevOps: `ado workitem`, `ado import` and
 * `ado sync`.
 *
 * What is asserted here is the boundary as much as the behaviour. Every case
 * runs a real app over a scratch plan with Azure DevOps stubbed, and the tool as
 * a child process against it, so what a case can see is what a reader would: the
 * plan file on disk, the presses the app received, and the text or JSON the tool
 * printed. Nothing calls the owner's instance.
 *
 * The previews are half of it: `ado workitem` and a preview must leave the
 * plan's bytes exactly as they were and ask the app to read rather than to
 * write, and only `--apply` may write - once per import, one commit for a sync.
 * The offers are the other half: an item that would plan the same work twice, or
 * land on a Project a title clash names, or add a Person nobody has, is refused
 * until the flag that answers it is given, each flag answers its own offer only,
 * and every refusal says what to type next.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createStore, seedPlan, todayISO } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, "..");
const BIN = path.join(REPO, "bin", "pact.mjs");

const scratchDir = scratch("pact-ado");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

// The plan's own period follows the real today, so the items' dates are built
// relative to it: an import has to land inside the period to be written.
function day(offset) {
  return new Date(Date.parse(todayISO() + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

function stagingPlan() {
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.people[0].email = "anna@example.com";
  // The Projects an assignment-level import resolves to - by the nearest Epic's
  // title - and one whose name a project-level item's title already carries.
  plan.projects.push({ id: "invoices", name: "Invoices", colour: 4, notes: "", tags: [] });
  plan.projects.push({ id: "clashy", name: "Clashy", colour: 5, notes: "", tags: [] });
  return plan;
}

// The seeded items. 100 is the Epic two of them hang from, 101 is a Feature that
// resolves to the Project named after it, 102 is a User Story under 101 - the
// nesting warning, once 101 is on the plan - 105 is a project-level item whose
// title a live Project already carries, 106 is assigned to somebody the plan has
// never heard of, and 107 is already linked.
function fixtureItems() {
  const anna = { displayName: "Anna Meier", uniqueName: "anna@example.com" };
  const under = (id) => [{ rel: "System.LinkTypes.Hierarchy-Reverse", url: "https://dev.azure.com/example/PACT/_apis/wit/workItems/" + id }];
  return {
    100: { rev: 4, fields: { "System.Title": "Invoices", "System.WorkItemType": "Epic", "System.State": "New" } },
    101: {
      rev: 7,
      fields: {
        "System.Title": "Refine the invoice list",
        "System.WorkItemType": "Feature",
        "System.State": "New",
        "System.AssignedTo": anna,
        "Microsoft.VSTS.Scheduling.StartDate": day(2) + "T00:00:00Z",
        "Microsoft.VSTS.Scheduling.TargetDate": day(13) + "T00:00:00Z"
      },
      relations: under(100)
    },
    102: {
      rev: 2,
      fields: {
        "System.Title": "Second story",
        "System.WorkItemType": "User Story",
        "System.State": "New",
        "System.AssignedTo": anna,
        "System.IterationPath": "PACT\\Sprint 01"
      },
      relations: under(101)
    },
    105: { rev: 2, fields: { "System.Title": "Clashy", "System.WorkItemType": "Epic", "System.State": "New" } },
    106: {
      rev: 1,
      fields: {
        "System.Title": "Ownerless new work",
        "System.WorkItemType": "Feature",
        "System.State": "New",
        "System.AssignedTo": { displayName: "Nina New", uniqueName: "nina@example.com" },
        "Microsoft.VSTS.Scheduling.StartDate": day(1) + "T00:00:00Z",
        "Microsoft.VSTS.Scheduling.TargetDate": day(10) + "T00:00:00Z"
      },
      relations: under(100)
    },
    107: {
      rev: 3,
      fields: {
        "System.Title": "Already linked work",
        "System.WorkItemType": "Feature",
        "System.State": "New",
        "System.AssignedTo": anna,
        "Microsoft.VSTS.Scheduling.StartDate": day(4) + "T00:00:00Z",
        "Microsoft.VSTS.Scheduling.TargetDate": day(9) + "T00:00:00Z"
      },
      relations: under(100)
    }
  };
}

/* --- Azure DevOps, stubbed ----------------------------------------------- */

function adoStub(fixture) {
  const items = new Map(Object.entries(fixture.items || fixtureItems()).map(([id, entry]) => [Number(id), entry]));
  const stub = { calls: [], patches: [], items: items };
  const reply = (status, body) => ({
    status: status,
    headers: { get: () => null },
    text: async () => (body === undefined || body === null ? ""
      : typeof body === "string" ? body : JSON.stringify(body))
  });
  const childIdsIn = (entry) => (entry.relations || [])
    .filter((relation) => relation.rel === "System.LinkTypes.Hierarchy-Forward")
    .map((relation) => Number(String(relation.url).split("/").pop()))
    .filter((id) => Number.isInteger(id) && id > 0);
  stub.fetchImpl = async (url, init) => {
    const method = (init && init.method) || "GET";
    stub.calls.push({ method: method, url: url, body: init && init.body });
    const pathname = new URL(url).pathname.replace(/^\/example/, "");
    const one = /^\/[^/]+\/_apis\/wit\/workitems\/(\d+)$/.exec(pathname);
    if (one && method === "GET") {
      const entry = items.get(Number(one[1]));
      if (!entry) return reply(404, { message: "The work item does not exist" });
      return reply(200, { id: Number(one[1]), rev: entry.rev, fields: entry.fields, relations: entry.relations || [] });
    }
    if (pathname === "/PACT/_apis/wit/workitems" && method === "GET") {
      const ids = (new URL(url).searchParams.get("ids") || "").split(",").map(Number);
      const value = ids.filter((id) => items.has(id)).map((id) => ({
        id: id, rev: items.get(id).rev, fields: items.get(id).fields, relations: items.get(id).relations || []
      }));
      return reply(200, { count: value.length, value: value });
    }
    if (pathname === "/PACT/_apis/wit/wiql") {
      // The descendant query: the item's own row and then the subtree, which is
      // enough for the nesting warning to find only what it was told about.
      const asked = JSON.parse(init.body || "{}");
      const source = Number((/Source\.\[System\.Id\] = (\d+)/.exec(String(asked.query || "")) || [])[1]);
      const rows = [{ rel: null, source: null, target: { id: source } }];
      const queue = (items.get(source) ? childIdsIn(items.get(source)) : []).map((id) => ({ parent: source, id: id }));
      while (queue.length) {
        const next = queue.shift();
        rows.push({ rel: "System.LinkTypes.Hierarchy-Forward", source: { id: next.parent }, target: { id: next.id } });
        if (items.has(next.id)) childIdsIn(items.get(next.id)).forEach((id) => queue.push({ parent: next.id, id: id }));
      }
      return reply(200, { queryType: "tree", queryResultType: "workItemLink", workItemRelations: rows });
    }
    if (/^\/PACT\/_apis\/wit\/workitems\/\d+$/.test(pathname) && method === "PATCH") {
      const id = Number(pathname.split("/").pop());
      stub.patches.push({ id: id, body: init && init.body });
      return reply(200, { id: id, rev: (items.get(id) || { rev: 0 }).rev + 1, fields: {} });
    }
    if (pathname === "/_apis/projects/PACT") return reply(200, { id: "proj-1", name: "PACT" });
    if (pathname === "/_apis/projects/proj-1/teams") {
      return reply(200, { count: 1, value: [{ id: "team-1", name: "PACT Team" }] });
    }
    if (pathname === "/PACT/_apis/work/teamsettings/iterations" ||
        pathname === "/PACT/PACT%20Team/_apis/work/teamsettings/iterations") {
      return reply(200, { count: 0, value: [] });
    }
    if (pathname === "/PACT/_apis/wit/classificationnodes/iterations") {
      return reply(200, { id: 5, name: "PACT", structureType: "iteration", hasChildren: false });
    }
    return reply(404, {});
  };
  return stub;
}

/* --- the app, and the tool against it ------------------------------------ */

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

// A real app over a real plan in this case's own temporary directory, with the
// ADO side stubbed. The log is a recorder, so a case asserts the presses the
// tool made as fields rather than by reading a terminal.
async function start(settings) {
  const fixture = settings || {};
  const dir = scratchDir();
  const planFile = path.join(dir, "case.pact.json");
  const plan = stagingPlan();
  if (fixture.plan) fixture.plan(plan);
  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2) + "\n");
  const store = createStore(planFile);
  const stub = adoStub(fixture);
  const requests = [];
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl,
    log: {
      nextId: () => "0001",
      requestStart: () => {},
      requestClose: (entry) => requests.push(entry),
      ado: (entry) => stub.calls.push(entry)
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const tokenFile = path.join(dir, ".config", "pact", "ado-pat");
  fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
  if (fixture.token !== false) fs.writeFileSync(tokenFile, TOKEN + "\n");
  return {
    base: "http://127.0.0.1:" + server.address().port,
    planFile: planFile,
    stub: stub,
    file: () => JSON.parse(fs.readFileSync(planFile, "utf8")),
    bytes: () => fs.readFileSync(planFile),
    // The presses the tool made, as the app logged them: the address the server
    // logged carries the origin it was served on, so a press is read by the path
    // of that address rather than by its whole text.
    presses: () => requests.map((entry) => ({
      method: entry.method,
      path: new URL(String(entry.path || ""), "http://localhost").pathname
    })).filter((entry) => entry.path.startsWith("/api/ado"))
  };
}

// The tool as a child process, never synchronously: the case's app is a server
// in this process, and a blocked event loop could not answer it.
function cli(app, args) {
  const env = Object.assign({}, process.env, {
    PACT_URL: app.base,
    PACT_DATA: app.planFile
  });
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN].concat(args), { cwd: REPO, env: env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => {
      // A token must never reach an answer, whatever the case is about.
      assert.equal((stdout + stderr).includes(TOKEN), false, "an answer carried the token");
      resolve({ status: status, stdout: stdout, stderr: stderr });
    });
  });
}

// The plan's Assignment renamed through the app's own route, so a comparison has
// one field PACT moved and ADO did not.
async function renameAssignment(app, id, fields) {
  const answer = await fetch(app.base + "/api/assignments/" + encodeURIComponent(id), {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(fields)
  });
  assert.equal(answer.status, 200, await answer.text());
}

function importedBy(app, workItemId) {
  return app.file().assignments.filter((assignment) =>
    assignment.link && assignment.link.workItemId === workItemId);
}

/* --- ado workitem -------------------------------------------------------- */

test("ado workitem reads what ADO holds and what an import would do, and writes nothing", async () => {
  const app = await start();
  const before = app.bytes();
  const result = await cli(app, ["ado", "workitem", "101"]);
  assert.equal(result.status, 0, result.stderr);
  // What ADO holds: the type, the title, the owner and the item's own dates.
  assert.match(result.stdout, /Feature #101/);
  assert.match(result.stdout, /Refine the invoice list/);
  assert.match(result.stdout, /Anna Meier <anna@example\.com>/);
  // What an import would do: the level, the Project and the date rule.
  assert.match(result.stdout, /would create the Assignment "Refine the invoice list"/);
  assert.match(result.stdout, /on Invoices/);
  assert.match(result.stdout, /The dates are the work item's own/);
  assert.match(result.stdout, /Nothing written/);
  // Read, never written: the file is byte for byte what it was, and the one
  // press the tool made was the import route with `preview` set.
  assert.deepEqual(app.bytes(), before, "ado workitem wrote the plan");
  assert.deepEqual(app.presses().map((entry) => entry.method + " " + entry.path),
    ["POST /api/ado/import"]);
});

// A parent link as ADO answers one: the url is where the parent's id is read.
const parentLink = (id) => [{
  rel: "System.LinkTypes.Hierarchy-Reverse",
  url: "https://dev.azure.com/example/PACT/_apis/wit/workItems/" + id
}];

test("ado workitem names the project level it walked over, as a field and in its line", async () => {
  const app = await start({
    plan: (plan) => {
      plan.ado = Object.assign({}, MAPPING, {
        projectLevels: ["Initiative", "Epic"],
        assignmentLevels: ["Feature", "User Story"]
      });
      // The Initiative's Project is on the plan; the Epic between it and the
      // Feature is not.
      plan.projects.push({ id: "billing", name: "Billing", colour: 6, notes: "", tags: [] });
    },
    items: {
      201: { rev: 2, fields: { "System.Title": "Billing", "System.WorkItemType": "Initiative", "System.State": "New" } },
      202: {
        rev: 3,
        fields: { "System.Title": "Checkout", "System.WorkItemType": "Epic", "System.State": "New" },
        relations: parentLink(201)
      },
      203: {
        rev: 5,
        fields: {
          "System.Title": "Express checkout",
          "System.WorkItemType": "Feature",
          "System.State": "New",
          "System.AssignedTo": { displayName: "Anna Meier", uniqueName: "anna@example.com" }
        },
        relations: parentLink(202)
      }
    }
  });
  const before = app.bytes();

  const text = await cli(app, ["ado", "workitem", "203"]);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /on Billing/);
  assert.match(text.stdout,
    /its Epic "Checkout" is not on the plan; attached to the nearest Project above it instead/);
  assert.match(text.stdout, /Nothing written/);
  assert.deepEqual(app.bytes(), before, "ado workitem wrote the plan");

  // The same answer as a field, so a caller planning a batch reads which level
  // the plan is behind on rather than parsing the sentence out of the line.
  const read = JSON.parse((await cli(app, ["ado", "workitem", "203", "--json"])).stdout);
  assert.deepEqual(read.items[0].facts.skipped, [{ id: 202, type: "Epic", title: "Checkout" }]);
  assert.equal(read.items[0].facts.projectName, "Billing");
});

test("ado workitem says an id is already on the plan, and writes nothing", async () => {  const app = await start({
    plan: (plan) => {
      plan.assignments.push({
        id: "a-already", projectId: "invoices", personId: "anna", start: day(4), end: day(9),
        share: 100, name: "Already linked work", tags: [], note: "",
        link: { workItemId: 107, workItemType: "Feature", datesAssumed: false }
      });
      plan.adoBaselines = {
        "107": { rev: 3, workItemType: "Feature", values: { title: "Already linked work" } }
      };
    }
  });
  const before = app.bytes();
  const result = await cli(app, ["ado", "workitem", "107"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /already on the plan as "Already linked work"/);
  assert.match(result.stdout, /Nothing written/);
  assert.deepEqual(app.bytes(), before, "ado workitem wrote the plan");
});

test("an item ADO will not answer for is a refusal, and the plan is untouched", async () => {
  const app = await start();
  const before = app.bytes();
  const result = await cli(app, ["ado", "workitem", "999"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /refused: /);
  assert.deepEqual(app.bytes(), before);
});

/* --- ado import ---------------------------------------------------------- */

test("ado import previews every id and writes only once --apply is given", async () => {
  const app = await start();
  const before = app.bytes();
  // --anyway answers no offer either item raises yet: 102's Feature is not on
  // the plan until something is written, so a flag with nothing to answer is
  // simply unused rather than an error.
  const preview = await cli(app, ["ado", "import", "101", "102", "--anyway"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /101  would create the Assignment "Refine the invoice list"/);
  assert.match(preview.stdout, /102  would create the Assignment "Second story"/);
  assert.match(preview.stdout, /2 work items: 2 would be imported\./);
  assert.match(preview.stdout, /Nothing was written: re-run with --apply to import them\./);
  assert.deepEqual(app.bytes(), before, "a preview wrote the plan");
  assert.deepEqual(app.presses().map((entry) => entry.method + " " + entry.path),
    ["POST /api/ado/import", "POST /api/ado/import"]);

  const applied = await cli(app, ["ado", "import", "101", "--apply"]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /101  Imported Feature #101 as "Refine the invoice list": Anna Meier on Invoices/);
  assert.match(applied.stdout, /1 work item: 1 imported\./);
  assert.match(applied.stdout, /one Undo step back/);
  const created = importedBy(app, 101);
  assert.equal(created.length, 1, "the import did not create exactly one Assignment");
  assert.equal(created[0].name, "Refine the invoice list");
  assert.equal(created[0].projectId, "invoices");
  assert.equal(created[0].share, 100);
  assert.equal(app.file().adoBaselines["101"].values.title, "Refine the invoice list");
  assert.deepEqual(created[0].link, { workItemId: 101, workItemType: "Feature", datesAssumed: false });
});

test("a batch keeps going after an offer, and each line says what happened to its own id", async () => {
  const app = await start({
    plan: (plan) => {
      plan.assignments.push({
        id: "a-already", projectId: "invoices", personId: "anna", start: day(4), end: day(9),
        share: 100, name: "Already linked work", tags: [], note: "",
        link: { workItemId: 107, workItemType: "Feature", datesAssumed: false }
      });
      plan.adoBaselines = {
        "107": { rev: 3, workItemType: "Feature", values: { title: "Already linked work" } }
      };
    }
  });
  // 101 imports, 107 waits on the another-Assignment offer, and 106 is still
  // attempted after it and waits on a Person choice rather than being dropped.
  const result = await cli(app, ["ado", "import", "101", "107", "106", "--apply"]);
  assert.equal(result.status, 1, "a run that did not do everything must not exit zero");
  assert.match(result.stdout, /101  Imported Feature #101/);
  assert.match(result.stdout, /107  waiting on an offer: Work item 107 \("Already linked work"\) is already on the plan as "Already linked work"/);
  assert.match(result.stdout, /ado import 107 --another --apply/);
  assert.match(result.stdout, /106  waiting on an offer: /);
  assert.match(result.stdout, /Choose one of: Anna Meier, Ben Falk, Cara Nowak/);
  assert.match(result.stdout, /3 work items: 1 imported, 2 waiting on an offer\./);
  assert.equal(importedBy(app, 101).length, 1, "the first id was not created");
  assert.equal(importedBy(app, 106).length, 0, "an item waiting on an offer was written");
});

test("--another imports another Assignment on the same work item and keeps the baseline", async () => {
  const app = await start();
  assert.equal((await cli(app, ["ado", "import", "101", "--apply"])).status, 0);
  const waiting = await cli(app, ["ado", "import", "101", "--apply"]);
  assert.equal(waiting.status, 1);
  assert.equal(waiting.stdout.includes("--another"), true);
  const another = await cli(app, ["ado", "import", "101", "--another", "--apply"]);
  assert.equal(another.status, 0, another.stderr);
  assert.match(another.stdout, /101  Imported Feature #101/);
  const linked = importedBy(app, 101);
  assert.equal(linked.length, 2);
  assert.deepEqual(app.file().adoBaselines["101"], {
    rev: 7, workItemType: "Feature", values: { title: "Refine the invoice list" }
  });
});

test("the nesting warning needs --anyway, and without it the offer is printed and nothing written", async () => {
  const app = await start();
  // 101 is imported first, so 102 - a User Story under that Feature - would plan
  // the same work twice.
  const first = await cli(app, ["ado", "import", "101", "--apply"]);
  assert.equal(first.status, 0, first.stderr);
  const before = app.bytes();

  const refused = await cli(app, ["ado", "import", "102", "--apply"]);
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /102  waiting on an offer: Feature #101 "Refine the invoice list" is already on the plan/);
  assert.match(refused.stdout, /ado import 102 --anyway --apply/);
  assert.deepEqual(app.bytes(), before, "an unaccepted offer wrote the plan");

  const created = await cli(app, ["ado", "import", "102", "--anyway", "--apply"]);
  assert.equal(created.status, 0, created.stderr);
  assert.match(created.stdout, /102  Imported User Story #102 as "Second story"/);
  assert.equal(importedBy(app, 102).length, 1);
});

test("a project-level title clash is answered by --use-existing, which links and creates nothing", async () => {
  const app = await start();
  const refused = await cli(app, ["ado", "import", "105", "--apply"]);
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /105  waiting on an offer: The plan already has a live Project named "Clashy"/);
  assert.match(refused.stdout, /ado import 105 --use-existing --apply, or ado import 105 --as-copy --apply/);

  const projectsBefore = app.file().projects.length;
  const linked = await cli(app, ["ado", "import", "105", "--use-existing", "--apply"]);
  assert.equal(linked.status, 0, linked.stderr);
  assert.match(linked.stdout, /105  Linked Epic #105 to the existing Project "Clashy"/);
  assert.match(linked.stdout, /nothing was created/);
  const after = app.file();
  assert.equal(after.projects.length, projectsBefore, "use-existing created a Project");
  assert.equal(after.projects.filter((project) => project.id === "clashy")[0].link.workItemId, 105);

  // The item is on the plan now, as a Project, and the read says so rather than
  // reporting a fresh import of a title that happens to clash.
  const read = await cli(app, ["ado", "workitem", "105"]);
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /On the plan {2}Project "Clashy", which already carries this work item's link/);
  assert.match(read.stdout, /Nothing written/);
});

test("--as-copy creates the second Project under the app's own copy name", async () => {
  const app = await start();
  const result = await cli(app, ["ado", "import", "105", "--as-copy", "--apply"]);
  assert.equal(result.status, 0, result.stderr);
  const copies = app.file().projects.filter((project) => project.name === "Clashy (copy)");
  assert.equal(copies.length, 1, "the copy was not named by the app's own rule");
  assert.equal(copies[0].link.workItemId, 105);
  assert.equal(app.file().projects.filter((project) => project.id === "clashy")[0].link, undefined,
    "the existing Project was linked as well");
});

test("a flag that answers a different offer is an error, and writes nothing", async () => {
  const app = await start();
  const before = app.bytes();
  const result = await cli(app, ["ado", "import", "105", "--anyway", "--apply"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /105  refused: --anyway answers no offer work item 105 raised/);
  assert.match(result.stdout, /--use-existing or --as-copy/);
  assert.deepEqual(app.bytes(), before, "a wrong flag wrote the plan");
  // And both presses for one offer is refused before anything is asked.
  const both = await cli(app, ["ado", "import", "105", "--use-existing", "--as-copy", "--apply"]);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--use-existing and --as-copy answer one offer with different outcomes/);
});

test("an unmatched assignee waits on a Person choice, and --person imports onto that Person", async () => {
  const app = await start();
  const waited = await cli(app, ["ado", "import", "106", "--apply"]);
  assert.equal(waited.status, 1);
  assert.match(waited.stdout, /106  waiting on an offer: /);
  assert.match(waited.stdout, /matches no live Person/);
  assert.match(waited.stdout, /Choose one of: Anna Meier, Ben Falk, Cara Nowak/);
  assert.match(waited.stdout, /ado import 106 --person "<Person>" --apply/);
  assert.equal(app.file().people.length, seedPlan().people.length, "an import created a Person");

  const chosen = await cli(app, ["ado", "import", "106", "--person", "Ben Falk", "--apply"]);
  assert.equal(chosen.status, 0, chosen.stderr);
  assert.match(chosen.stdout, /106  Imported Feature #106 as "Ownerless new work": Ben Falk on Invoices/);
  assert.equal(app.file().people.length, seedPlan().people.length);
  assert.equal(app.file().assignments.filter((assignment) => assignment.personId === "ben" &&
    assignment.link && assignment.link.workItemId === 106).length, 1);

  const unknown = await cli(app, ["ado", "import", "106", "--person", "Nobody Here", "--apply"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /no live Person named "Nobody Here"/);
});

test("an import refused for want of a token names the cause and writes nothing", async () => {
  const app = await start({ token: false });
  const result = await cli(app, ["ado", "import", "101", "--apply"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /refused: /);
  assert.match(result.stdout, /[Tt]oken/);
  assert.equal(app.file().assignments.length, seedPlan().assignments.length);
});

test("a server that is not running is the cause, not an ADO error", async () => {
  const app = await start();
  const port = Number(new URL(app.base).port);
  const env = Object.assign({}, process.env, {
    PACT_URL: "http://127.0.0.1:" + (port + 1),
    PACT_DATA: app.planFile
  });
  const result = await new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, "ado", "sync"], { cwd: REPO, env: env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => resolve({ status: status, stdout: stdout, stderr: stderr }));
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no PACT server at http:\/\/127\.0\.0\.1:/);
  assert.match(result.stderr, /node server\.mjs/);
  assert.doesNotMatch(result.stderr, /Azure DevOps answered/);
});

/* --- ado sync ------------------------------------------------------------ */

test("ado sync previews the diff and writes nothing, and --apply writes it once", async () => {
  const app = await start();
  await cli(app, ["ado", "import", "101", "--apply"]);
  await renameAssignment(app, importedBy(app, 101)[0].id, { name: "Refine the invoice list, renamed in PACT" });
  const before = app.bytes();

  const preview = await cli(app, ["ado", "sync"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /0 from ADO, 1 to ADO, 0 conflicts\./);
  assert.match(preview.stdout, /Title: to ADO - Refine the invoice list, renamed in PACT/);
  assert.match(preview.stdout, /Nothing written/);
  assert.deepEqual(app.bytes(), before, "a sync preview wrote the plan");
  assert.equal(app.stub.patches.length, 0, "a sync preview wrote to ADO");

  const applied = await cli(app, ["ado", "sync", "--apply"]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /Synced: 0 from ADO, 1 to ADO\./);
  assert.equal(app.stub.patches.length, 1, "the sync did not write exactly one field");
  const changes = JSON.parse(app.stub.patches[0].body);
  assert.equal(changes.filter((change) => change.path === "/fields/System.Title").length, 1);
  assert.equal(changes.filter((change) => change.path === "/fields/System.Title")[0].value,
    "Refine the invoice list, renamed in PACT");
});

test("a title conflict prints both values, writes nothing, and leaves the baseline alone", async () => {
  const app = await start();
  await cli(app, ["ado", "import", "101", "--apply"]);
  const record = importedBy(app, 101)[0];
  // Both sides moved the one field sync compares: PACT renamed its Assignment
  // and ADO renamed the work item. A date moved in PACT is not a sync field.
  await renameAssignment(app, record.id, { name: "Renamed in PACT", end: day(20) });
  app.stub.items.get(101).fields["System.Title"] = "Renamed in ADO";

  const preview = await cli(app, ["ado", "sync"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /0 from ADO, 0 to ADO, 1 conflict\./);
  assert.match(preview.stdout, /Title: PACT has Renamed in PACT, Azure DevOps has Renamed in ADO\./);
  assert.doesNotMatch(preview.stdout, /End date/);

  const applied = await cli(app, ["ado", "sync", "--apply"]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /1 conflict/);
  assert.match(applied.stdout, /Title: PACT has Renamed in PACT, Azure DevOps has Renamed in ADO\./);
  assert.match(applied.stdout, /Left as it is/);
  // The conflict is exactly where it was: nothing chose a side for it, no patch
  // went to ADO, and the baseline keeps the last agreed title.
  const after = app.file().assignments.filter((assignment) => assignment.id === record.id)[0];
  assert.equal(after.name, "Renamed in PACT");
  assert.equal(app.file().adoBaselines["101"].values.title, "Refine the invoice list");
  assert.equal(app.stub.patches.length, 0);
});

test("ado sync answers with the app's own reply, nested unchanged under --json", async () => {
  const app = await start();
  await cli(app, ["ado", "import", "101", "--apply"]);
  const result = await cli(app, ["ado", "sync", "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.command, "ado");
  assert.equal(data.action, "sync");
  assert.equal(data.applied, false);
  assert.equal(data.planFile, app.planFile);
  assert.equal(typeof data.open, "string");
  assert.equal(data.sync.preview, true);
  assert.deepEqual(Object.keys(data.sync.counts).sort(), ["conflicts", "fromAdo", "toAdo"]);
  assert.deepEqual(data.sync.items, []);
  assert.deepEqual(data.sync.moves, []);
  assert.deepEqual(data.sync.missing, []);
  assert.deepEqual(data.sync.gone, []);
  assert.deepEqual(data.sync.refused, []);
});

/* --- --json shapes, and the flags' own refusals -------------------------- */

test("ado workitem and ado import answer with one stable shape", async () => {
  const app = await start();
  const read = JSON.parse((await cli(app, ["ado", "workitem", "101", "--json"])).stdout);
  assert.deepEqual(Object.keys(read).sort(),
    ["action", "command", "items", "open", "planFile", "planSource"]);
  assert.equal(read.action, "workitem");
  const entry = read.items[0];
  assert.equal(entry.id, 101);
  assert.equal(entry.outcome, "would-create");
  assert.equal(entry.kind, "assignment");
  assert.equal(entry.linked, null);
  assert.deepEqual(Object.keys(entry.item).sort(),
    ["assignedTo", "end", "id", "iterationPath", "rev", "start", "title", "type"]);
  assert.deepEqual(Object.keys(entry.item.assignedTo).sort(), ["email", "name"]);
  assert.equal(entry.item.type, "Feature");
  assert.equal(entry.record.name, "Refine the invoice list");
  assert.equal(entry.record.id, undefined, "a preview named an id the write would mint");
  assert.equal("person" in entry, false, "an import reply carries no created-Person field");

  const preview = JSON.parse((await cli(app, ["ado", "import", "101", "105", "--json"])).stdout);
  assert.deepEqual(Object.keys(preview).sort(),
    ["action", "applied", "command", "imported", "items", "open", "planFile", "planSource"]);
  assert.equal(preview.applied, false);
  assert.equal(preview.imported, 0);
  assert.deepEqual(preview.items.map((item) => item.id), [101, 105]);
  // 105 is a project-level item whose title a live Project carries: the offer is
  // a field on the entry, never something a caller has to parse out of a string.
  const waiting = preview.items[1];
  assert.equal(waiting.outcome, "waiting");
  assert.equal(waiting.offer.kind, "use-project");
  assert.equal(waiting.offer.copyName, "Clashy (copy)");
  assert.equal(typeof waiting.message, "string");

  const applied = JSON.parse((await cli(app, ["ado", "import", "101", "--apply", "--json"])).stdout);
  assert.equal(applied.applied, true);
  assert.equal(applied.imported, 1);
  assert.equal(applied.items[0].outcome, "created");
  assert.equal(typeof applied.items[0].record.id, "string", "a written import carried no id");
  assert.equal(applied.items[0].record.id.length > 0, true);
});

test("ado workitem and ado import refuse a subject or a flag they cannot use", async () => {
  const app = await start();
  const none = await cli(app, ["ado", "workitem"]);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /ado workitem needs one work item id/);
  const notAnId = await cli(app, ["ado", "workitem", "not-an-item"]);
  assert.equal(notAnId.status, 2);
  const action = await cli(app, ["ado", "frobnicate"]);
  assert.equal(action.status, 2);
  assert.match(action.stderr, /unknown ado action "frobnicate"/);
  const applyOnRead = await cli(app, ["ado", "workitem", "101", "--apply"]);
  assert.equal(applyOnRead.status, 2);
  assert.match(applyOnRead.stderr, /ado workitem writes nothing, so it takes no --apply/);
  const twoIds = await cli(app, ["ado", "workitem", "101", "102"]);
  assert.equal(twoIds.status, 2);
  assert.match(twoIds.stderr, /ado import <id>\.\.\. takes a list/);
});

test("an ado flag on a command that has no offer is refused", async () => {
  const app = await start();
  const before = app.bytes();
  const result = await cli(app, ["person", "add", "Clara Nowak", "--anyway"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--anyway answers an offer an import raises; only ado import takes it/);
  assert.deepEqual(app.bytes(), before, "a refused flag wrote the plan");
});
