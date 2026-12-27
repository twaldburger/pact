/*
 * The assignments batch write: one commit for a group move, a bulk Delete or a
 * group paste. Every case asserts the file on disk, the store's history depth
 * and that a partial or invalid request leaves the plan and its history
 * untouched.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("assignments-batch");
const apps = [];
after(() => Promise.all(apps.map((entry) => new Promise((done) => entry.close(done)))));

function fixture() {
  return {
    range: { start: "2027-01-01", end: "2027-01-31" },
    step: 10,
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, location: "Berlin", tags: [], note: "" },
      { id: "ben", name: "Ben Falk", availability: 50, location: "Berlin", tags: [], note: "" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: [], notes: "" },
      { id: "borealis", name: "Borealis", colour: 1, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", start: "2027-01-04", end: "2027-01-06", share: 50, tags: [], note: "" },
      { id: "a2", projectId: "borealis", personId: "ben", start: "2027-01-05", end: "2027-01-07", share: 50, tags: [], note: "" },
      { id: "a3", projectId: "borealis", personId: "anna", start: "2027-01-10", end: "2027-01-12", share: 30, tags: [], note: "", archived: true },
      {
        id: "a4", projectId: "atlas", personId: "anna", start: "2027-01-15", end: "2027-01-16", share: 100,
        tags: [], note: "", link: { workItemId: 77, workItemType: "User Story", datesAssumed: true }
      }
    ],
    adoBaselines: {
      "77": { rev: 1, workItemType: "User Story", values: { title: "Linked work" } }
    }
  };
}

function app(plan) {
  const dir = tempDir();
  const planPath = path.join(dir, "case.pact.json");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2) + "\n");
  const store = createStore(planPath);
  const server = createServer(store);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const base = "http://127.0.0.1:" + server.address().port;
      apps.push(server);
      resolve({
        base: base,
        planPath: planPath,
        store: store,
        close: (done) => server.close(done),
        file: () => JSON.parse(fs.readFileSync(planPath, "utf8")),
        bytes: () => fs.readFileSync(planPath)
      });
    });
  });
}

async function call(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  const response = await fetch(base + urlPath, options);
  return { status: response.status, body: await response.json() };
}

function byId(plan, id) {
  return plan.assignments.find((entry) => entry.id === id);
}

test("a group move updates every Assignment in one commit and one Undo step", async () => {
  const started = await app(fixture());
  const result = await call(started.base, "POST", "/api/assignments/batch", {
    updates: [
      { id: "a1", patch: { start: "2027-01-05", end: "2027-01-07", personId: "ben" } },
      { id: "a4", patch: { start: "2027-01-16", end: "2027-01-17" } }
    ]
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.updated, 2);
  assert.equal(result.body.destroyed, 0);
  assert.deepEqual(result.body.created, []);

  const moved = started.file();
  assert.equal(byId(moved, "a1").start, "2027-01-05");
  assert.equal(byId(moved, "a1").end, "2027-01-07");
  assert.equal(byId(moved, "a1").personId, "ben");
  assert.equal(byId(moved, "a4").start, "2027-01-16");
  assert.equal(byId(moved, "a4").end, "2027-01-17");
  // A moved linked date is decided, exactly as a single drag makes it.
  assert.equal(byId(moved, "a4").link.datesAssumed, false);
  assert.equal(byId(moved, "a2").start, "2027-01-05");
  assert.equal(started.store.historyDepth().undo, 1, "the group move is one history step");

  await call(started.base, "POST", "/api/undo");
  const undone = started.file();
  assert.equal(byId(undone, "a1").start, "2027-01-04");
  assert.equal(byId(undone, "a1").personId, "anna");
  assert.equal(byId(undone, "a4").link.datesAssumed, true);
  assert.equal(started.store.historyDepth().undo, 0);
  assert.equal(started.store.historyDepth().redo, 1);

  await call(started.base, "POST", "/api/redo");
  const redone = started.file();
  assert.equal(byId(redone, "a1").personId, "ben");
  assert.equal(byId(redone, "a4").start, "2027-01-16");
});

test("a bulk Delete removes live and archived Assignments in one commit and one Undo step", async () => {
  const started = await app(fixture());
  const result = await call(started.base, "POST", "/api/assignments/batch", {
    destroy: ["a1", "a3"]
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.destroyed, 2);
  assert.equal(started.file().assignments.some((a) => a.id === "a1" || a.id === "a3"), false);
  assert.ok(byId(started.file(), "a2"));
  assert.equal(started.store.historyDepth().undo, 1);

  await call(started.base, "POST", "/api/undo");
  const restored = started.file();
  assert.equal(byId(restored, "a1").start, "2027-01-04");
  assert.equal(byId(restored, "a3").archived, true);
  assert.equal(restored.assignments.length, 4);
});

test("a group paste creates every Assignment in one commit and one Undo step", async () => {
  const started = await app(fixture());
  const before = started.file().assignments.length;
  const result = await call(started.base, "POST", "/api/assignments/batch", {
    create: [
      {
        projectId: "atlas", personId: "ben", start: "2027-01-20", end: "2027-01-22",
        share: 50, name: "Pasted one", tags: ["design"], note: "n"
      },
      {
        projectId: "atlas", personId: "anna", start: "2027-01-21", end: "2027-01-21",
        share: 25, name: "Pasted two", tags: [], note: "",
        link: { workItemId: 77, workItemType: "User Story", datesAssumed: false }
      }
    ]
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.created.length, 2);
  assert.equal(result.body.updated, 0);
  assert.equal(result.body.destroyed, 0);
  assert.notEqual(result.body.created[0].id, result.body.created[1].id);

  const created = started.file();
  assert.equal(created.assignments.length, before + 2);
  const one = byId(created, result.body.created[0].id);
  const two = byId(created, result.body.created[1].id);
  assert.equal(one.start, "2027-01-20");
  assert.equal(one.end, "2027-01-22");
  assert.equal(one.personId, "ben");
  assert.equal(two.start, "2027-01-21");
  assert.equal(two.link.workItemId, 77);
  assert.equal(two.link.datesAssumed, false);
  assert.ok(created.adoBaselines && created.adoBaselines["77"]);
  assert.equal(started.store.historyDepth().undo, 1);

  await call(started.base, "POST", "/api/undo");
  assert.equal(started.file().assignments.length, before);
  assert.equal(byId(started.file(), result.body.created[0].id), undefined);
});

test("an invalid or missing entry refuses the whole batch and writes nothing", async () => {
  const started = await app(fixture());
  const before = started.bytes();
  const depth = started.store.historyDepth();

  const badMove = await call(started.base, "POST", "/api/assignments/batch", {
    updates: [
      { id: "a1", patch: { start: "2027-01-05", end: "2027-01-07" } },
      { id: "a2", patch: { start: "2026-12-31" } }
    ]
  });
  assert.equal(badMove.status, 400, JSON.stringify(badMove.body));
  assert.deepEqual(started.bytes(), before, "the valid update was written beside the refusal");
  assert.deepEqual(started.store.historyDepth(), depth);

  const badDestroy = await call(started.base, "POST", "/api/assignments/batch", {
    destroy: ["a1", "no-such-assignment"]
  });
  assert.equal(badDestroy.status, 404, JSON.stringify(badDestroy.body));
  assert.deepEqual(started.bytes(), before, "the first delete ran before the missing id refused");

  const duplicate = await call(started.base, "POST", "/api/assignments/batch", {
    destroy: ["a1", "a1"]
  });
  assert.equal(duplicate.status, 400, JSON.stringify(duplicate.body));
  assert.deepEqual(started.bytes(), before);

  const badCreate = await call(started.base, "POST", "/api/assignments/batch", {
    create: [
      { projectId: "atlas", personId: "ben", start: "2027-01-20", end: "2027-01-21", share: 50, tags: [], note: "" },
      { projectId: "nope", personId: "ben", start: "2027-01-20", end: "2027-01-21", share: 50, tags: [], note: "" }
    ]
  });
  assert.equal(badCreate.status, 400, JSON.stringify(badCreate.body));
  assert.deepEqual(started.bytes(), before, "the first create ran before the invalid one refused");

  const unknownField = await call(started.base, "POST", "/api/assignments/batch", {
    updates: [{ id: "a1", patch: { share: 20 } }], extra: true
  });
  assert.equal(unknownField.status, 400, JSON.stringify(unknownField.body));
  assert.deepEqual(started.bytes(), before);

  const empty = await call(started.base, "POST", "/api/assignments/batch", {});
  assert.equal(empty.status, 400, JSON.stringify(empty.body));
  assert.deepEqual(started.bytes(), before);
  assert.deepEqual(started.store.historyDepth(), depth);

  const wrongMethod = await call(started.base, "GET", "/api/assignments/batch");
  assert.equal(wrongMethod.status, 405, JSON.stringify(wrongMethod.body));
});

test("a live link group conflict refuses the whole batch", async () => {
  const started = await app(fixture());
  const before = started.bytes();
  const result = await call(started.base, "POST", "/api/assignments/batch", {
    create: [
      { projectId: "atlas", personId: "ben", start: "2027-01-20", end: "2027-01-21", share: 50, tags: [], note: "" },
      {
        projectId: "borealis", personId: "ben", start: "2027-01-20", end: "2027-01-21", share: 50,
        tags: [], note: "", link: { workItemId: 77, workItemType: "User Story", datesAssumed: false }
      }
    ]
  });
  assert.equal(result.status, 400, JSON.stringify(result.body));
  assert.deepEqual(started.bytes(), before, "a refused link group left a created Assignment behind");
  assert.deepEqual(started.store.historyDepth(), { undo: 0, redo: 0 });
});

test("the batch write keeps the changed-underneath guard", async () => {
  const started = await app(fixture());
  const changed = started.file();
  changed.people[0].name = "Changed elsewhere";
  await new Promise((resolve) => setTimeout(resolve, 5));
  fs.writeFileSync(started.planPath, JSON.stringify(changed, null, 2) + "\n");
  const before = started.bytes();
  const result = await call(started.base, "POST", "/api/assignments/batch", {
    destroy: ["a1"]
  });
  assert.equal(result.status, 409, JSON.stringify(result.body));
  assert.deepEqual(started.bytes(), before);
  assert.deepEqual(started.store.historyDepth(), { undo: 0, redo: 0 });
});
