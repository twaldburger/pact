/*
 * Row stacking rules: Projects are grouped and ordered by earliest start,
 * each Assignment is one whole block anchored on the largest lower stack it
 * meets, hatching follows the actual daily total, absences stay out of the
 * stack, and touching live records of one Project on a shared base join into a
 * stepped run.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  projectRowOrder,
  seamlessJoin,
  stackRow
} from "../public/lib/row-stack.mjs";

function project(id, absence) {
  return { id: id, name: id, absence: absence === true };
}

function assignment(id, projectId, startIdx, endIdx, share, options) {
  const opts = options || {};
  const raw = { archived: opts.archived === true };
  return {
    id: id,
    project: project(projectId, opts.absence),
    person: { id: "person", name: "Person", availability: opts.availability || 100 },
    startIdx: startIdx,
    endIdx: endIdx,
    share: share,
    raw: raw
  };
}

function close(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 1e-9,
    (message || "value") + ": " + actual + " is not " + expected);
}

function byId(blocks) {
  const found = {};
  blocks.forEach(function (block) { found[block.id] = block; });
  return found;
}

function stack(records, options) {
  return stackRow(records, Object.assign({ availability: 100 }, options || {}));
}

test("the screenshot case keeps both Exports records at base 0 and joins them; Scoping sits above", () => {
  const blocks = stack([
    assignment("e1", "exports", 14, 41, 60),
    assignment("e2", "exports", 42, 91, 80),
    assignment("s1", "scoping", 42, 67, 20),
    assignment("s2", "scoping", 68, 91, 20)
  ], { projectOrder: ["scoping", "exports"] });

  assert.equal(blocks.length, 4, "one block per Assignment record");
  const map = byId(blocks);
  close(map.e1.base, 0, "e1 base");
  close(map.e2.base, 0, "e2 base");
  close(map.s1.base, 0.8, "s1 base");
  close(map.s2.base, 0.8, "s2 base");

  assert.equal(map.e1.joinRight, true);
  assert.equal(map.e2.joinLeft, true);
  assert.equal(map.s1.joinRight, true);
  assert.equal(map.s2.joinLeft, true);
  assert.equal(map.e1.joinLeft, false);
  assert.equal(map.e2.joinRight, false);
});

test("Projects order by earliest non-absence start, ties by plan order then id", () => {
  assert.deepEqual(
    projectRowOrder([
      assignment("a", "alpha", 5, 10, 20),
      assignment("b", "beta", 1, 4, 20)
    ], ["alpha", "beta"]),
    ["beta", "alpha"]
  );

  // Same earliest start: the plan's Project order decides, not the ids.
  const tied = [
    assignment("c", "charlie", 0, 5, 20),
    assignment("d", "delta", 0, 5, 30)
  ];
  assert.deepEqual(projectRowOrder(tied, ["delta", "charlie"]), ["delta", "charlie"]);
  // With no plan order at all, ids break the tie.
  assert.deepEqual(projectRowOrder(tied, []), ["charlie", "delta"]);

  const blocks = stack(tied, { projectOrder: ["delta", "charlie"] });
  const map = byId(blocks);
  close(map.d.base, 0, "the plan-order lower Project starts at the bottom");
  close(map.c.base, 0.3, "the higher Project stacks above it");
});

test("a record stays one whole block at the largest lower stack met across its span", () => {
  const blocks = stack([
    assignment("core", "core", 0, 5, 40),
    assignment("exports", "exports", 0, 10, 60)
  ], { projectOrder: ["core", "exports"] });

  const exportsBlocks = blocks.filter(function (block) { return block.id === "exports"; });
  assert.equal(exportsBlocks.length, 1, "the record must not split when the lower work ends");
  close(exportsBlocks[0].base, 0.4, "its constant base reserves the tallest lower stack");
  assert.equal(exportsBlocks[0].startIdx, 0);
  assert.equal(exportsBlocks[0].endIdx, 10);
});

test("hatching follows the actual daily total, not the reserved empty base", () => {
  const blocks = stack([
    assignment("core", "core", 0, 5, 40),
    assignment("exports", "exports", 0, 10, 30)
  ], { availability: 20, projectOrder: ["core", "exports"] });
  const exports = byId(blocks).exports;
  close(exports.base, 0.4, "reserved base");
  assert.equal(exports.hatch.length, 2, "two day runs with different hatch heights");
  assert.deepEqual(
    exports.hatch.map(function (span) { return [span.start, span.end]; }),
    [[0, 5], [6, 10]]
  );
  close(exports.hatch[0].height, 0.3, "Core still under the record: the record's own 30% is over");
  close(exports.hatch[1].height, 0.1, "Core gone: only 10% of the actual 30% total is over 20%");
});

test("Example A: per-record anchoring splits touching records when lower work ends inside the run", () => {
  const blocks = byId(stack([
    assignment("c1", "core", 0, 18, 40),
    assignment("e1", "exports", 7, 20, 60),
    assignment("e2", "exports", 21, 48, 60)
  ], { projectOrder: ["core", "exports"] }));
  close(blocks.e1.base, 0.4, "e1 lifts above Core");
  close(blocks.e2.base, 0, "e2 drops to the bottom after Core ends");
  assert.equal(blocks.e1.joinRight, false, "different bases do not join");
  assert.equal(blocks.e2.joinLeft, false);
});

test("Example B: lower work resuming inside the run gives each record its own level", () => {
  const blocks = byId(stack([
    assignment("c1", "core", 0, 10, 40),
    assignment("e1", "exports", 30, 44, 60),
    assignment("e2", "exports", 45, 70, 60),
    assignment("c2", "core", 45, 60, 40)
  ], { projectOrder: ["core", "exports"] }));
  close(blocks.e1.base, 0, "the first Exports record sits at the bottom");
  close(blocks.e2.base, 0.4, "the second lifts above the returning Core");
  assert.equal(blocks.e1.joinRight, false);
  assert.equal(blocks.e2.joinLeft, false);
});

test("Example C: a lower share increasing inside the run steps the records upward", () => {
  const blocks = byId(stack([
    assignment("c1", "core", 0, 39, 20),
    assignment("c2", "core", 40, 65, 40),
    assignment("e1", "exports", 20, 39, 60),
    assignment("e2", "exports", 40, 65, 60)
  ], { projectOrder: ["core", "exports"] }));
  close(blocks.e1.base, 0.2, "first record follows the 20% lower share");
  close(blocks.e2.base, 0.4, "second record follows the 40% lower share");
  assert.equal(blocks.e1.joinRight, false);
  assert.equal(blocks.e2.joinLeft, false);
});

test("Example D: constant lower work gives one shared base and a seamless stepped run", () => {
  const blocks = byId(stack([
    assignment("c1", "core", 0, 50, 40),
    assignment("e1", "exports", 10, 29, 60),
    assignment("e2", "exports", 30, 50, 60)
  ], { projectOrder: ["core", "exports"] }));
  close(blocks.e1.base, 0.4, "e1 base");
  close(blocks.e2.base, 0.4, "e2 base");
  assert.equal(blocks.e1.joinRight, true);
  assert.equal(blocks.e2.joinLeft, true);
  assert.equal(blocks.e1.joinLeft, false);
  assert.equal(blocks.e2.joinRight, false);
});

test("an absence takes no stacked space, adds no load, is never hatched and never joins", () => {
  const blocks = stack([
    assignment("leave", "leave", 0, 20, 100, { absence: true }),
    assignment("exports", "exports", 5, 15, 60)
  ], { availability: 60, projectOrder: ["leave", "exports"] });
  const map = byId(blocks);
  close(map.exports.base, 0, "the absence does not push work up");
  assert.deepEqual(map.exports.hatch, [], "the absence adds no load and triggers no hatch");
  close(map.leave.base, 0, "the absence stays at the bottom");
  assert.deepEqual(map.leave.hatch, [], "an absence is not given the over-allocation hatch");
  assert.equal(map.leave.absence, true);
  assert.equal(map.leave.joinLeft || map.leave.joinRight, false);
});

test("same-Project overlapping records stack in start, end, id order and keep whole bases", () => {
  const blocks = byId(stack([
    assignment("a", "project", 0, 10, 20),
    assignment("b", "project", 5, 15, 30)
  ], { projectOrder: ["project"] }));
  close(blocks.a.base, 0, "the earlier record is at the bottom");
  close(blocks.b.base, 0.2, "the later record reserves the overlap even after day 10");
  assert.equal(blocks.b.startIdx, 5);
  assert.equal(blocks.b.endIdx, 15);
});

test("archived Assignments stay in the stack and contribute, but never join", () => {
  const blocks = stack([
    assignment("old", "core", 0, 10, 40, { archived: true }),
    assignment("e1", "exports", 0, 9, 60),
    assignment("e2", "exports", 10, 20, 60)
  ], { projectOrder: ["core", "exports"] });
  const map = byId(blocks);
  close(map.e1.base, 0.4, "archived lower work still reserves its stack");
  close(map.e2.base, 0.4, "e2 also reserves the archived lower work where they overlap");
  // e1 ends day 9 and e2 starts day 10, with matching bases, so the live pair
  // joins; the archived record is in a different Project and never joins.
  assert.equal(map.e1.joinRight, true);
  assert.equal(map.e2.joinLeft, true);
  assert.equal(map.old.joinLeft || map.old.joinRight, false);

  const archivedPair = byId(stack([
    assignment("a", "project", 0, 4, 60, { archived: true }),
    assignment("b", "project", 5, 9, 60)
  ], { projectOrder: ["project"] }));
  assert.equal(archivedPair.a.joinRight, false, "an archived record never joins");
  assert.equal(archivedPair.b.joinLeft, false);
});

test("a run of three touching records joins each touching pair that shares a base", () => {
  const blocks = byId(stack([
    assignment("a", "project", 0, 4, 60),
    assignment("b", "project", 5, 9, 60),
    assignment("c", "project", 10, 14, 60)
  ], { projectOrder: ["project"] }));
  assert.equal(blocks.a.joinLeft, false);
  assert.equal(blocks.a.joinRight, true);
  assert.equal(blocks.b.joinLeft, true);
  assert.equal(blocks.b.joinRight, true);
  assert.equal(blocks.c.joinLeft, true);
  assert.equal(blocks.c.joinRight, false);
});

test("seamlessJoin requires live adjacent work of one Project on one base", () => {
  const base = {
    projectId: "p", startIdx: 0, endIdx: 4, base: 0.4,
    absence: false, archived: false
  };
  const left = Object.assign({}, base);
  const right = Object.assign({}, base, { startIdx: 5, endIdx: 9 });
  assert.equal(seamlessJoin(left, right), true);
  assert.equal(seamlessJoin(left, Object.assign({}, right, { startIdx: 6 })), false, "a gap");
  assert.equal(seamlessJoin(left, Object.assign({}, right, { projectId: "q" })), false, "another Project");
  assert.equal(seamlessJoin(left, Object.assign({}, right, { base: 0.2 })), false, "another base");
  assert.equal(seamlessJoin(Object.assign({}, left, { archived: true }), right), false, "archived left");
  assert.equal(seamlessJoin(left, Object.assign({}, right, { archived: true })), false, "archived right");
  assert.equal(seamlessJoin(Object.assign({}, left, { absence: true }), right), false, "absence left");
  assert.equal(seamlessJoin(left, Object.assign({}, right, { absence: true })), false, "absence right");
});
