/*
 * Row stacking rules: non-absence records are placed longest span first (ties
 * earlier start, later end, then id), each Assignment is one whole block
 * anchored on the largest lower stack it meets, hatching follows the actual
 * daily total, absences stay out of the stack, and touching live records of
 * one Project on a shared base join into a stepped run.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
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

test("the screenshot case anchors On-call at 0, keeps Exports at 0 and joins them, and stacks Scoping and September Exports at 80%", () => {
  const blocks = stack([
    assignment("exp1", "exports", 17, 44, 60),
    assignment("exp80", "exports", 45, 96, 80),
    assignment("scop1", "scoping", 45, 70, 20),
    assignment("scop2", "scoping", 71, 96, 20),
    assignment("oncall", "platform", 108, 184, 80),
    assignment("exp20", "exports", 136, 172, 20)
  ]);

  assert.equal(blocks.length, 6, "one block per Assignment record");
  const map = byId(blocks);
  close(map.oncall.base, 0, "On-call anchors at the bottom");
  close(map.exp20.base, 0.8, "September Exports sits above On-call");
  close(map.exp80.base, 0, "the 80% Exports record sits at the bottom");
  close(map.exp1.base, 0, "the 60% Exports record sits at the bottom");
  close(map.scop1.base, 0.8, "Scoping sits above the 80% Exports record");
  close(map.scop2.base, 0.8, "Scoping stays at the same base");

  // Joins follow each Project's own date order, not the placement order: the
  // early Exports pair is separated by exp20 in placement order but still joins.
  assert.equal(map.exp1.joinRight, true);
  assert.equal(map.exp80.joinLeft, true);
  assert.equal(map.exp80.joinRight, false);
  assert.equal(map.exp20.joinLeft, false);
  assert.equal(map.exp20.joinRight, false);
  assert.equal(map.scop1.joinRight, true);
  assert.equal(map.scop2.joinLeft, true);
  assert.equal(map.scop1.joinLeft, false);
  assert.equal(map.scop2.joinRight, false);
});

test("Scenario 2: the longer record anchors and the shorter one carries the overhang above it", () => {
  const blocks = byId(stack([
    assignment("short", "alpha", 0, 20, 50),
    assignment("long", "beta", 10, 100, 50)
  ]));
  close(blocks.long.base, 0, "the 91-day record anchors at the bottom");
  close(blocks.short.base, 0.5, "the 21-day record sits above the part it overlaps");
  assert.equal(blocks.short.startIdx, 0);
  assert.equal(blocks.short.endIdx, 20, "the short record stays one whole block");
});

test("equal spans order by earlier start, then later end, then id ascending", () => {
  const blocks = stack([
    assignment("b-tie", "p", 20, 29, 10),
    assignment("a-late", "p", 5, 14, 10),
    assignment("a-tie", "p", 20, 29, 10),
    assignment("z-early", "p", 0, 9, 10)
  ]);
  assert.deepEqual(
    blocks.map(function (block) { return block.id; }),
    ["z-early", "a-late", "a-tie", "b-tie"]
  );
  const map = byId(blocks);
  close(map["z-early"].base, 0, "first of the equal spans");
  close(map["a-late"].base, 0.1, "later start lays over the earlier record it overlaps");
  close(map["a-tie"].base, 0, "the tied pair starts after the earlier spans end");
  close(map["b-tie"].base, 0.1, "an identical span and start is ordered by id");
});

test("a record stays one whole block at the largest lower stack met across its span", () => {
  const blocks = stack([
    assignment("long", "long", 5, 24, 40),
    assignment("short", "short", 0, 11, 60)
  ]);

  const shortBlocks = blocks.filter(function (block) { return block.id === "short"; });
  assert.equal(shortBlocks.length, 1, "the record must not split when the lower work starts");
  close(shortBlocks[0].base, 0.4, "its constant base reserves the tallest lower stack");
  assert.equal(shortBlocks[0].startIdx, 0);
  assert.equal(shortBlocks[0].endIdx, 11);
});

test("hatching follows the actual daily total, not the reserved empty base", () => {
  const blocks = stack([
    assignment("long", "long", 5, 24, 40),
    assignment("short", "short", 0, 11, 30)
  ], { availability: 20 });
  const short = byId(blocks).short;
  close(short.base, 0.4, "reserved base");
  assert.equal(short.hatch.length, 2, "two day runs with different hatch heights");
  assert.deepEqual(
    short.hatch.map(function (span) { return [span.start, span.end]; }),
    [[0, 4], [5, 11]]
  );
  close(short.hatch[0].height, 0.1, "no lower work yet: only 10% of the actual 30% total is over 20%");
  close(short.hatch[1].height, 0.3, "the long record is under the record: its own 30% is over");
});

test("Example A: each record anchors on the largest lower stack it meets; touching records with different bases do not join", () => {
  const blocks = byId(stack([
    assignment("c1", "core", 0, 18, 40),
    assignment("e1", "exports", 7, 20, 60),
    assignment("e2", "exports", 21, 48, 60)
  ]));
  close(blocks.e2.base, 0, "the longest record anchors at the bottom");
  close(blocks.c1.base, 0, "the Core record does not overlap the longest records");
  close(blocks.e1.base, 0.4, "e1 lifts above Core");
  assert.equal(blocks.e1.joinRight, false, "different bases do not join");
  assert.equal(blocks.e2.joinLeft, false);
});

test("Example B: the longest Exports record anchors, so the touching Exports pair shares base 0 and joins under returning Core", () => {
  const blocks = byId(stack([
    assignment("c1", "core", 0, 10, 40),
    assignment("e1", "exports", 30, 44, 60),
    assignment("e2", "exports", 45, 70, 60),
    assignment("c2", "core", 45, 60, 40)
  ]));
  close(blocks.e2.base, 0, "the longest record anchors at the bottom");
  close(blocks.e1.base, 0, "the first Exports record also sits at the bottom");
  close(blocks.c2.base, 0.6, "the returning Core record lays over Exports");
  close(blocks.c1.base, 0, "the early Core record does not overlap anything placed before it");
  assert.equal(blocks.e1.joinRight, true);
  assert.equal(blocks.e2.joinLeft, true);
});

test("Example C: equal-span lower shares anchor first, so the Exports records step upward", () => {
  const blocks = byId(stack([
    assignment("c1", "core", 0, 39, 20),
    assignment("c2", "core", 40, 65, 40),
    assignment("e1", "exports", 20, 39, 60),
    assignment("e2", "exports", 40, 65, 60)
  ]));
  close(blocks.c1.base, 0, "the longest record anchors at the bottom");
  close(blocks.c2.base, 0, "Core's second record starts after the first ends");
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
  ]));
  close(blocks.c1.base, 0, "the longest record anchors at the bottom");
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
  ], { availability: 60 });
  const map = byId(blocks);
  close(map.exports.base, 0, "the absence does not push work up");
  assert.deepEqual(map.exports.hatch, [], "the absence adds no load and triggers no hatch");
  close(map.leave.base, 0, "the absence stays at the bottom");
  assert.deepEqual(map.leave.hatch, [], "an absence is not given the over-allocation hatch");
  assert.equal(map.leave.absence, true);
  assert.equal(map.leave.joinLeft || map.leave.joinRight, false);
});

test("same-Project overlapping records keep whole bases, equal spans ordered by earlier start", () => {
  const blocks = byId(stack([
    assignment("a", "project", 0, 10, 20),
    assignment("b", "project", 5, 15, 30)
  ]));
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
  ]);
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
  ]));
  assert.equal(archivedPair.a.joinRight, false, "an archived record never joins");
  assert.equal(archivedPair.b.joinLeft, false);
});

test("a run of three touching records joins each touching pair that shares a base", () => {
  const blocks = byId(stack([
    assignment("a", "project", 0, 4, 60),
    assignment("b", "project", 5, 9, 60),
    assignment("c", "project", 10, 14, 60)
  ]));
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
