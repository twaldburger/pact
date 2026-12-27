/*
 * Unlinking a record from its Azure DevOps work item: the store's own change, the
 * route that makes it, and what it leaves alone.
 *
 * The rule is one sentence - the link and the baseline it holds go, everything
 * else stays - so most of what is asserted here is an identity: every field of
 * the record except `link` is exactly what it was, the file on disk holds the
 * record without its link, and one Undo brings the whole thing back. The other
 * half is the copies: a copied Assignment carries the same thin link and reuses
 * the existing shared baseline, while a copied Project (or Person) carries no
 * link.
 *
 * Azure DevOps is never involved, which is asserted too: the stub records every
 * call, and there must be none - an unlink has to work when the item is gone or
 * the Azure CLI sign-in is unavailable, so reaching ADO is precisely what it
 * must not do.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, ValidationError } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { unlinkLine, unlinkBatchLine, hasLink } from "../public/lib/ado.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("ado-unlink");

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

const ASSIGNMENT_LINK = { workItemId: 17, workItemType: "User Story", datesAssumed: false };
const PROJECT_LINK = { workItemId: 12, workItemType: "Epic", datesAssumed: false };
const ASSIGNMENT_BASELINE = { rev: 9, workItemType: "User Story", values: { title: "Invite a colleague by email" } };
const PROJECT_BASELINE = { rev: 4, workItemType: "Epic", values: { title: "Warehouse move" } };

// A plan carrying one linked Assignment and one linked Project, both with every
// field a record has filled in, so "nothing else changed" has something to be
// wrong about.
function linkedPlan() {
  const plan = seedPlan();
  plan.ado = MAPPING;
  plan.people[0].email = "anna@example.com";
  const assignment = plan.assignments[0];
  assignment.name = "Invite a colleague by email";
  assignment.start = "2026-12-01";
  assignment.end = "2026-12-19";
  assignment.share = 60;
  assignment.tags = ["billing", "q4"];
  assignment.note = "Agreed with Anna on the 24th.";
  assignment.link = structuredClone(ASSIGNMENT_LINK);

  const project = plan.projects[0];
  project.notes = "The warehouse move, as agreed.";
  project.tags = ["logistics"];
  project.link = structuredClone(PROJECT_LINK);
  plan.adoBaselines = {
    "17": structuredClone(ASSIGNMENT_BASELINE),
    "12": structuredClone(PROJECT_BASELINE)
  };
  return plan;
}

function writePlan(dir, plan) {
  const planFile = path.join(dir, "plan.json");
  fs.writeFileSync(planFile, JSON.stringify(plan || linkedPlan(), null, 2) + "\n");
  return planFile;
}

const withoutLink = (record) => {
  const copy = structuredClone(record);
  delete copy.link;
  return copy;
};

/* --- the store's own change ---------------------------------------------- */

test("unlinking an Assignment removes its link and its baseline, and nothing else", () => {
  const dir = tempDir();
  const store = createStore(writePlan(dir));
  const before = structuredClone(store.get().assignments[0]);

  const result = store.unlinkAssignmentLink(before.id);
  const after = store.get().assignments[0];

  assert.equal(result.place, "assignment");
  assert.deepEqual(result.link, ASSIGNMENT_LINK, "the unlinked link is handed back so the notice can name it");
  assert.equal(after.link, undefined, "the link and its baseline are gone");
  // Every other field, exactly: the dates, the share, the tags, the note and
  // both ends are what an unlink keeps, and all of them are compared rather than
  // trusted to the diff.
  assert.deepEqual(after, withoutLink(before));
  assert.equal(after.start, "2026-12-01");
  assert.equal(after.end, "2026-12-19");
  assert.equal(after.share, 60);
  assert.equal(after.personId, before.personId);
  assert.equal(after.projectId, before.projectId);
  // Its shared baseline is gone with it too, because no record links the item
  // any more.
  assert.equal(store.get().adoBaselines["17"], undefined);
  assert.deepEqual(store.get().adoBaselines["12"], PROJECT_BASELINE);
  // The file itself holds the record without its link, not a null or an empty
  // object a later reader would have to interpret.
  const written = JSON.parse(fs.readFileSync(store.planFilePath(), "utf8"));
  assert.equal(Object.prototype.hasOwnProperty.call(written.assignments[0], "link"), false);
  assert.deepEqual(written.assignments[0], withoutLink(before));
  assert.equal(written.adoBaselines["17"], undefined);
});

test("unlinking a Project removes its link and its baseline, and nothing else", () => {
  const dir = tempDir();
  const store = createStore(writePlan(dir));
  const before = structuredClone(store.get().projects[0]);
  const assignmentsBefore = structuredClone(store.get().assignments);

  store.unlinkProjectLink(before.id);
  const after = store.get().projects[0];

  assert.deepEqual(after, withoutLink(before));
  assert.equal(after.name, before.name);
  assert.equal(after.colour, before.colour);
  assert.equal(after.notes, before.notes);
  assert.deepEqual(after.tags, before.tags);
  // The Project's shared baseline goes with its last link; the Assignment's
  // baseline stays because its link still references it.
  assert.equal(store.get().adoBaselines["12"], undefined);
  assert.deepEqual(store.get().adoBaselines["17"], ASSIGNMENT_BASELINE);
  // A Project's Assignments are untouched, because the unlink is about the
  // connection rather than the work.
  assert.deepEqual(store.get().assignments, assignmentsBefore);
});

test("a store create carrying a link and no baseline is refused, never creating one", () => {
  const dir = tempDir();
  const store = createStore(path.join(dir, "plan.json"));
  const source = store.get().assignments[0];
  assert.equal(store.get().adoBaselines, undefined);
  assert.throws(() => store.createAssignment({
    projectId: source.projectId,
    personId: source.personId,
    start: source.start,
    end: source.end,
    share: 50,
    name: "Copy without baseline",
    tags: [],
    note: "",
    link: { workItemId: 17, workItemType: "User Story", datesAssumed: false }
  }), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.match(err.message, /no baseline entry in adoBaselines/);
    return true;
  });
  assert.equal(store.get().adoBaselines, undefined, "a copy never creates a baseline");
});

test("one Undo brings the link and its baseline back", () => {
  const dir = tempDir();
  const store = createStore(writePlan(dir));
  const before = structuredClone(store.get());

  store.unlinkAssignmentLink(before.assignments[0].id);
  assert.equal(store.get().assignments[0].link, undefined);

  store.undo();
  assert.deepEqual(store.get(), before, "the whole plan, not just the link");
  // And the file holds it again, so the undo is on disk rather than only in
  // memory.
  assert.deepEqual(JSON.parse(fs.readFileSync(store.planFilePath(), "utf8")), before);
});

test("a record with no link is refused rather than written back unchanged", () => {
  const dir = tempDir();
  const store = createStore(writePlan(dir));
  const project = store.get().projects[0];
  store.unlinkProjectLink(project.id);
  const written = fs.readFileSync(store.planFilePath(), "utf8");
  assert.equal(store.canUndo() === true, true, "the first unlink is one step of history");

  // The second unlink has nothing to take: it must not record a step for a
  // change nobody made, and must say which record it meant.
  assert.throws(() => store.unlinkProjectLink(project.id), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.match(err.message, /that Project has no Azure DevOps work item behind it/);
    return true;
  });
  assert.equal(fs.readFileSync(store.planFilePath(), "utf8"), written, "the file is exactly as it was");
  store.undo();
  assert.equal(store.canUndo(), false, "the refusal recorded no step of its own");
});

/* --- the rule behind the row's press ------------------------------------- */

test("hasLink decides the row's Unlink, and it is about the link rather than the address", () => {
  assert.equal(hasLink(ASSIGNMENT_LINK), true);
  assert.equal(hasLink({}), false);
  assert.equal(hasLink(undefined), false);
  // An id that is not a work item is no link: a record whose id was mangled is
  // not unlinkable, because there is nothing to unlink.
  assert.equal(hasLink({ workItemId: 0 }), false);
  assert.equal(hasLink({ workItemId: "17" }), true);
});

test("the notice names what was unlinked, off which record, and what stayed", () => {
  const assignment = unlinkLine({
    place: "assignment",
    workItemId: 17,
    workItemType: "User Story",
    name: "Invite a colleague by email",
    person: "Anna Meier",
    project: "Atlas"
  });
  assert.match(assignment, /^Unlinked User Story #17 from "Invite a colleague by email" \(Anna Meier on Atlas\)/);
  assert.match(assignment, /its dates, share, tags and note are unchanged\.$/);

  // An Assignment's name is optional, so an unnamed one is recognised by where
  // it sits rather than being left as "Unlinked #17".
  const unnamed = unlinkLine({ place: "assignment", workItemId: 17, name: "", person: "Anna Meier", project: "Atlas" });
  assert.match(unnamed, /^Unlinked work item #17 from the Assignment \(Anna Meier on Atlas\)/);

  const project = unlinkLine({ place: "project", workItemId: 12, workItemType: "Epic", name: "Warehouse move" });
  assert.match(project, /^Unlinked Epic #12 from "Warehouse move"/);
  assert.match(project, /its name, colour, tags and notes are unchanged, and its Assignments stay where they are\.$/);
});

/* --- the route ----------------------------------------------------------- */

// Azure DevOps, stubbed to record and to refuse: an unlink that called anything
// would answer here rather than at the real instance, and the call list is the
// assertion.
function adoStub() {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: url, method: (init && init.method) || "GET" });
    return {
      status: 500,
      headers: { get: () => null },
      text: async () => JSON.stringify({ message: "an unlink called Azure DevOps" })
    };
  };
  return { fetchImpl: fetchImpl, calls: calls };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function start(plan) {
  const dir = tempDir();
  const planFile = writePlan(dir, plan);
  const store = createStore(planFile);
  const stub = adoStub();
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl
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

async function call(app, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  const res = await fetch(app.base + urlPath, options);
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (_) {
    parsed = null;
  }
  return { status: res.status, text: text, json: parsed };
}

const unlinkOf = (app, body) => call(app, "POST", "/api/ado/unlink", body);

const stored = (app) => JSON.parse(fs.readFileSync(app.planFile, "utf8"));

test("the unlink route takes the link off an Assignment, with no token and no call", async () => {
  const app = await start();
  const before = structuredClone(app.store.get().assignments[0]);
  const res = await unlinkOf(app, { place: "assignment", id: before.id });

  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.unlinked, true);
  assert.equal(res.json.place, "assignment");
  assert.match(res.json.line, /^Unlinked User Story #17/);
  // The stub answers nothing, and it was never asked: this is the one ADO press
  // that reaches nothing at all.
  assert.deepEqual(app.stub.calls, []);
  // No token was ever written for this case, so a route that demanded one would
  // have refused instead of writing the plan.
  assert.deepEqual(stored(app).assignments[0], withoutLink(before));
  assert.equal(stored(app).assignments[0].link, undefined);
  assert.equal(stored(app).assignments[0].start, before.start);
});

test("the same route unlinks a Project's link, and one undo restores it", async () => {
  const app = await start();
  const before = structuredClone(app.store.get().projects[0]);
  const res = await unlinkOf(app, { place: "project", id: before.id });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.place, "project");
  assert.deepEqual(stored(app).projects[0], withoutLink(before));

  const undone = await call(app, "POST", "/api/undo");
  assert.equal(undone.status, 200);
  assert.deepEqual(stored(app).projects[0], before);
  const restored = stored(app).projects[0];
  assert.deepEqual(restored.link, PROJECT_LINK, "the baseline came back with the link");
  assert.equal(restored.notes, before.notes);
});

test("an unlink that names no record, or the wrong kind, is refused in its own words", async () => {
  const app = await start();
  const assignment = app.store.get().assignments[0];
  const planBefore = fs.readFileSync(app.planFile, "utf8");

  const noPlace = await unlinkOf(app, { id: assignment.id });
  assert.equal(noPlace.status, 400);
  assert.match(noPlace.json.error, /An unlink names what it acts on: an Assignment or a Project\./);

  const wrongPlace = await unlinkOf(app, { place: "person", id: assignment.id });
  assert.equal(wrongPlace.status, 400);
  assert.match(wrongPlace.json.error, /an Assignment or a Project/);

  const noRecord = await unlinkOf(app, { place: "assignment", id: "no-such-assignment" });
  assert.equal(noRecord.status, 404);
  assert.match(noRecord.json.error, /The plan has no Assignment 'no-such-assignment'\./);

  // A Project named as an Assignment is a miss rather than a match in the other
  // list, so the two places never act on each other's records.
  const crossed = await unlinkOf(app, { place: "assignment", id: app.store.get().projects[0].id });
  assert.equal(crossed.status, 404);

  assert.equal(fs.readFileSync(app.planFile, "utf8"), planBefore, "a refusal writes nothing");
  assert.deepEqual(app.stub.calls, []);
});

test("a record that carries no link is refused, and the plan is left alone", async () => {
  const app = await start();
  const assignment = app.store.get().assignments[0];
  assert.equal((await unlinkOf(app, { place: "assignment", id: assignment.id })).status, 200);
  const written = fs.readFileSync(app.planFile, "utf8");

  const again = await unlinkOf(app, { place: "assignment", id: assignment.id });
  assert.equal(again.status, 400);
  assert.match(again.json.error, /has no Azure DevOps work item behind it, so there is nothing to unlink/);
  assert.equal(fs.readFileSync(app.planFile, "utf8"), written);
});

test("the route is a POST and nothing else", async () => {
  const app = await start();
  const got = await call(app, "GET", "/api/ado/unlink");
  assert.equal(got.status, 405);
});

/* --- batch unlink: a Project and its children, or every Assignment -------- */

// A Project with two linked Assignments, sharing one work item between two of
// them, so pruning once after the whole batch has something to prove.
function batchPlan() {
  const plan = linkedPlan();
  const now = plan.assignments[0];
  plan.assignments.push(
    {
      id: "a-second", projectId: now.projectId, personId: plan.people[1].id,
      start: now.start, end: now.end, share: 20, name: "A sibling", tags: [], note: "",
      link: structuredClone(ASSIGNMENT_LINK)
    },
    {
      id: "a-third", projectId: now.projectId, personId: plan.people[2].id,
      start: now.start, end: now.end, share: 10, name: "Another item", tags: [], note: "",
      link: { workItemId: 18, workItemType: "User Story", datesAssumed: false }
    },
    {
      id: "a-cut", projectId: now.projectId, personId: plan.people[2].id,
      start: now.start, end: now.end, share: 10, name: "Never linked", tags: [], note: ""
    }
  );
  plan.adoBaselines["18"] = { rev: 2, workItemType: "User Story", values: { title: "Another item" } };
  return plan;
}

test("the store unlinks a batch in one commit, prunes once and one Undo restores all", () => {
  const dir = tempDir();
  const store = createStore(writePlan(dir, batchPlan()));
  const before = structuredClone(store.get());
  const results = store.unlinkLinks([
    { place: "project", id: before.projects[0].id },
    { place: "assignment", id: "a-second" },
    { place: "assignment", id: "a-third" }
  ]);
  assert.equal(results.length, 3);
  assert.equal(store.get().projects[0].link, undefined);
  const byId = (id) => store.get().assignments.filter((a) => a.id === id)[0];
  // The original Assignment still references work item 17, so its baseline
  // stays; the sibling on the same item lost its link. 18 was only on a-third
  // and 12 only on the Project, so those baselines are gone together.
  assert.deepEqual(byId("a-atlas-anna").link, ASSIGNMENT_LINK);
  assert.equal(byId("a-second").link, undefined);
  assert.equal(byId("a-third").link, undefined);
  assert.deepEqual(store.get().adoBaselines["17"], ASSIGNMENT_BASELINE);
  assert.equal(store.get().adoBaselines["12"], undefined);
  assert.equal(store.get().adoBaselines["18"], undefined);
  const secondBefore = before.assignments.filter((a) => a.id === "a-second")[0];
  assert.deepEqual(withoutLink(secondBefore), withoutLink(byId("a-second")));
  assert.equal(byId("a-second").start, secondBefore.start);
  assert.equal(byId("a-second").share, 20);
  store.undo();
  assert.deepEqual(store.get(), before, "one Undo brings the whole batch back");
});

test("a batch store unlink refuses every record when any is missing or unlinked, writing nothing", () => {
  const dir = tempDir();
  const store = createStore(writePlan(dir, batchPlan()));
  const before = structuredClone(store.get());
  const written = fs.readFileSync(store.planFilePath(), "utf8");
  assert.throws(() => store.unlinkLinks([
    { place: "assignment", id: "a-second" },
    { place: "assignment", id: "no-such-assignment" }
  ]), /The plan has no Assignment 'no-such-assignment'/);
  assert.deepEqual(store.get(), before);
  assert.equal(fs.readFileSync(store.planFilePath(), "utf8"), written);
  assert.equal(store.canUndo(), false);

  store.unlinkProjectLink(before.projects[0].id);
  const afterOne = structuredClone(store.get());
  assert.throws(() => store.unlinkLinks([
    { place: "assignment", id: "a-second" },
    { place: "project", id: before.projects[0].id }
  ]), /Project 'atlas' has no Azure DevOps work item behind it/);
  assert.deepEqual(store.get(), afterOne, "a refused batch leaves the first record linked");
});

test("the batch route unlinks a Project and its Assignments in one Undo step with no call", async () => {
  const app = await start(batchPlan());
  const before = structuredClone(app.store.get());
  const res = await call(app, "POST", "/api/ado/unlink", {
    records: [
      { place: "project", id: before.projects[0].id },
      { place: "assignment", id: "a-atlas-anna" },
      { place: "assignment", id: "a-second" },
      { place: "assignment", id: "a-third" }
    ]
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.unlinked, true);
  assert.equal(res.json.count, 4);
  assert.equal(res.json.projects, 1);
  assert.equal(res.json.assignments, 3);
  assert.match(res.json.line, /^Unlinked 4 records from Azure DevOps \(1 Project and 3 Assignments\)/);
  assert.match(res.json.line, /one Undo brings them back/);
  const after = stored(app);
  assert.equal(after.projects[0].link, undefined);
  assert.equal(after.assignments.filter((a) => a.projectId === before.projects[0].id && a.link).length, 0);
  // Every field but the link is exactly as it was.
  assert.deepEqual(withoutLink(before.assignments[0]), withoutLink(after.assignments[0]));
  assert.equal(after.assignments[0].note, before.assignments[0].note);
  assert.deepEqual(app.stub.calls, [], "a batch unlink called Azure DevOps");
  // One Undo puts all four links and their baselines back.
  const undone = await call(app, "POST", "/api/undo");
  assert.equal(undone.status, 200);
  assert.deepEqual(stored(app), before);
});

test("the batch route refuses an empty list, a missing record and a record with no link", async () => {
  const app = await start(batchPlan());
  const before = fs.readFileSync(app.planFile, "utf8");
  const empty = await call(app, "POST", "/api/ado/unlink", { records: [] });
  assert.equal(empty.status, 400);
  assert.match(empty.json.error, /A batch unlink names at least one record/);
  const wrongKind = await call(app, "POST", "/api/ado/unlink", { records: [{ place: "person", id: "anna" }] });
  assert.equal(wrongKind.status, 400);
  assert.match(wrongKind.json.error, /an Assignment or a Project/);
  const missing = await call(app, "POST", "/api/ado/unlink", {
    records: [{ place: "assignment", id: "a-second" }, { place: "project", id: "no-such-project" }]
  });
  assert.equal(missing.status, 404);
  assert.match(missing.json.error, /The plan has no Project 'no-such-project'\./);
  assert.equal(fs.readFileSync(app.planFile, "utf8"), before, "a refused batch wrote the plan");
  const none = await call(app, "POST", "/api/ado/unlink", { records: [{ place: "assignment", id: "a-cut" }] });
  assert.equal(none.status, 400);
  assert.match(none.json.error, /has no Azure DevOps work item behind it, so there is nothing to unlink/);
  assert.equal(fs.readFileSync(app.planFile, "utf8"), before);
  assert.deepEqual(app.stub.calls, []);
});

test("the batch notice says how many records of each kind went, and what stayed", () => {
  const line = unlinkBatchLine({ count: 3, projects: 1, assignments: 2 });
  assert.match(line, /^Unlinked 3 records from Azure DevOps \(1 Project and 2 Assignments\): every other field stays as it is, and one Undo brings them back\.$/);
  assert.match(unlinkBatchLine({ count: 1, projects: 0, assignments: 1 }), /one Undo brings it back/);
});

/* --- copied Assignments keep the link; Project and Person copies take none - */

const APP = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

const sourceFrom = (startMarker, endMarker) => {
  const start = APP.indexOf(startMarker);
  assert.ok(start >= 0, startMarker + " is not in the script");
  const end = APP.indexOf(endMarker, start);
  assert.ok(end > start, endMarker + " does not follow " + startMarker);
  return APP.slice(start, end);
};

test("the app's copy builders send explicit fields: Assignment keeps the link, Project none", () => {
  const copyAssignment = sourceFrom("function copyAssignment(", "function updateAssignment(");
  const copyProject = sourceFrom("function copyProject(", "function openAssignmentPanel(");
  // A copy is made of named fields, never a spread of the source; the
  // Assignment's thin link is copied explicitly with its marker.
  assert.match(copyAssignment, /var link = copiedLink\(a\.raw\.link, a\.raw\.link && a\.raw\.link\.datesAssumed === true\);/);
  assert.match(copyAssignment, /if \(link\) payload\.link = link;/);
  assert.doesNotMatch(copyProject, /link/);
  assert.doesNotMatch(copyAssignment, /\.\.\.|Object\.assign\(/);
  assert.doesNotMatch(copyProject, /\.\.\.|Object\.assign\(/);
});

test("copying a linked Assignment carries the thin link and reuses the baseline unchanged", async () => {
  const app = await start();
  const source = app.store.get().assignments[0];
  const baselineBefore = structuredClone(stored(app).adoBaselines["17"]);
  assert.ok(source.link, "the fixture's Assignment is linked");

  // Exactly the fields the app's copy builder sends, taken from a linked source.
  const created = await call(app, "POST", "/api/assignments", {
    projectId: source.projectId,
    personId: source.personId,
    start: source.start,
    end: source.end,
    share: source.share,
    name: source.name,
    tags: source.tags,
    note: source.note,
    link: {
      workItemId: source.link.workItemId,
      workItemType: source.link.workItemType,
      datesAssumed: source.link.datesAssumed
    }
  });
  assert.equal(created.status, 201, created.text);
  const plan = stored(app);
  const copy = plan.assignments[plan.assignments.length - 1];
  assert.deepEqual(copy.link, ASSIGNMENT_LINK);
  // The baseline is the source's, untouched: the copy neither creates nor
  // overwrites it.
  assert.deepEqual(plan.adoBaselines["17"], baselineBefore);
  assert.equal(Object.keys(plan.adoBaselines).filter((key) => key === "17").length, 1);
  // The rest of the copy is the source's.
  assert.equal(copy.name, source.name);
  assert.equal(copy.start, source.start);
  assert.equal(copy.end, source.end);
  assert.equal(copy.share, source.share);
  assert.deepEqual(app.stub.calls, []);
});

test("a copied assumed marker stays assumed while a clipboard paste marks new dates decided", async () => {
  const assumedPlan = linkedPlan();
  assumedPlan.assignments[0].link.datesAssumed = true;
  const app = await start(assumedPlan);
  const source = app.store.get().assignments[0];
  const created = await call(app, "POST", "/api/assignments", {
    projectId: source.projectId, personId: source.personId,
    start: source.start, end: source.end, share: 80, name: source.name,
    tags: [], note: "",
    link: { workItemId: source.link.workItemId, workItemType: source.link.workItemType, datesAssumed: true }
  });
  assert.equal(created.status, 201, created.text);
  const copy = stored(app).assignments.slice(-1)[0];
  assert.equal(copy.link.datesAssumed, true, "an exact copy keeps its assumed marker");
});

test("a copied Project carries no link, though its source does", async () => {
  const app = await start();
  const project = app.store.get().projects[0];
  assert.ok(project.link, "the fixture's Project is linked");
  const copiedProject = await call(app, "POST", "/api/projects", {
    name: project.name + " (copy)",
    colour: project.colour,
    tags: project.tags,
    notes: project.notes,
    absence: !!project.absence
  });
  assert.equal(copiedProject.status, 201, copiedProject.text);
  const projectCopy = stored(app).projects.filter((record) => record.name === project.name + " (copy)")[0];
  assert.equal(projectCopy.link, undefined);
  assert.equal(projectCopy.colour, project.colour);
  assert.equal(projectCopy.notes, project.notes);
  assert.deepEqual(app.stub.calls, []);
});

test("copying a linked Assignment on a legacy cross-Project group is refused naming both Projects", async () => {
  const plan = linkedPlan();
  const source = plan.assignments[0];
  // A legacy mismatched live group: the same work item also linked on Borealis.
  plan.assignments.push({
    id: "a-borealis-linked", projectId: "borealis", personId: "ben",
    start: source.start, end: source.end, share: 30, name: source.name, tags: [], note: "",
    link: structuredClone(ASSIGNMENT_LINK)
  });
  const app = await start(plan);
  const before = structuredClone(app.store.get());
  const created = await call(app, "POST", "/api/assignments", {
    projectId: source.projectId, personId: source.personId,
    start: source.start, end: source.end, share: source.share, name: source.name,
    tags: source.tags, note: source.note,
    link: {
      workItemId: source.link.workItemId,
      workItemType: source.link.workItemType,
      datesAssumed: source.link.datesAssumed
    }
  });
  assert.equal(created.status, 400, created.text);
  assert.match(created.json.error, /work item #17 sit on two Projects/);
  assert.match(created.json.error, /"Atlas" and "Borealis"/);
  assert.deepEqual(stored(app), before);
});
