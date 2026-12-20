import test from "node:test";
import assert from "node:assert/strict";
import {
  milestoneProjects,
  milestoneSlot,
  milestoneShown,
  milestoneMarks,
  milestoneDateLabel,
  milestoneLabel,
  milestoneAxisSlots
} from "../public/lib/milestones.mjs";
import { LABEL_SEPARATOR } from "../public/lib/label.mjs";

const projects = [
  { id: "atlas", name: "Atlas" },
  { id: "borealis", name: "Borealis" },
  { id: "atlas-archived", name: "Atlas archive", archived: true }
];

test("a milestone resolves the projects it relates to, in the order it names them", () => {
  const milestone = { id: "launch", projectIds: ["borealis", "atlas"] };
  assert.deepEqual(milestoneProjects(milestone, projects).map((p) => p.name), ["Borealis", "Atlas"]);
});

test("a milestone relating to no project resolves to none", () => {
  assert.deepEqual(milestoneProjects({ id: "launch", projectIds: [] }, projects), []);
  assert.deepEqual(milestoneProjects({ id: "launch" }, projects), []);
  assert.deepEqual(milestoneProjects(null, projects), []);
  assert.deepEqual(milestoneProjects({ projectIds: ["atlas"] }, undefined), []);
});

test("an id that no longer names a project resolves to nothing, and the others still resolve", () => {
  // A deleted project's id is kept in the plan; it is not a link here.
  const stale = { id: "launch", projectIds: ["atlas", "deleted-project"] };
  assert.deepEqual(milestoneProjects(stale, projects).map((p) => p.id), ["atlas"]);
  // A milestone naming only gone projects reads as one that relates to none.
  const gone = { id: "launch", projectIds: ["deleted-project"] };
  assert.deepEqual(milestoneProjects(gone, projects), []);
});

test("a repeated id is one link, and an archived project still resolves", () => {
  // An archived project is still in the plan; whether it is drawn is the
  // visibility rule's question, not this one's.
  const milestone = { id: "launch", projectIds: ["atlas", "atlas", "atlas-archived"] };
  assert.deepEqual(milestoneProjects(milestone, projects).map((p) => p.id), ["atlas", "atlas-archived"]);
});

/* --- what the grid draws -------------------------------------------------- */

// The grid draws a Milestone only while the view leaves a Project it relates to
// in sight. `visibleProjectIds` is what the Filter left of the Projects.

test("a milestone related to projects is drawn only while one of them is visible", () => {
  const linked = { id: "launch", name: "Launch", date: "2026-12-01", colour: 1, projectIds: ["atlas"] };
  assert.equal(milestoneShown(linked, projects, ["atlas"]), true);
  assert.equal(milestoneShown(linked, projects, ["borealis"]), false);
  assert.equal(milestoneShown(linked, projects, []), false);
  // One visible link of several is enough, whatever order they are named in.
  const two = Object.assign({}, linked, { projectIds: ["atlas", "borealis"] });
  assert.equal(milestoneShown(two, projects, ["borealis"]), true);
  assert.equal(milestoneShown(two, projects, ["atlas"]), true);
  // The visible set may arrive as a Set; the rule is the same either way.
  assert.equal(milestoneShown(linked, projects, new Set(["atlas"])), true);
});

test("a milestone linked to a project the plan no longer holds counts that link as gone", () => {
  const stale = { id: "launch", name: "Launch", date: "2026-12-01", colour: 1, projectIds: ["atlas", "deleted-project"] };
  // The deleted id never makes the milestone visible...
  assert.equal(milestoneShown(stale, projects, []), false);
  assert.equal(milestoneShown(Object.assign({}, stale, { projectIds: ["deleted-project"] }), projects, []), true);
  // ...and a milestone left with no resolvable link is plan-wide.
  assert.equal(milestoneShown(Object.assign({}, stale, { projectIds: ["deleted-project"] }), projects, ["atlas"]), true);
});

test("a milestone related to no project is plan-wide and always drawn", () => {
  const wide = { id: "wide", name: "Audit", date: "2026-12-01", colour: 2 };
  assert.equal(milestoneShown(wide, projects, []), true);
  assert.equal(milestoneShown(wide, projects, ["atlas"]), true);
  assert.equal(milestoneShown(Object.assign({}, wide, { projectIds: [] }), projects, []), true);
});

test("a mark is one per date, the first milestone naming it and the rest counted", () => {
  const plan = [
    { id: "launch", name: "Launch", date: "2026-12-01", colour: 2 },
    { id: "cutover", name: "Cutover", date: "2026-12-01", colour: 5 },
    { id: "dry-run", name: "Dry run", date: "2026-12-01", colour: 9 },
    { id: "audit", name: "Audit", date: "2026-11-20", colour: 7 }
  ];
  const marks = milestoneMarks(plan, projects, [], "2026-11-01", 40);
  // Date order, whatever order the plan holds them in.
  assert.deepEqual(marks.map((mark) => mark.date), ["2026-11-20", "2026-12-01"]);
  assert.deepEqual(marks.map((mark) => mark.i), [19, 30]);
  const shared = marks[1];
  assert.equal(shared.name, "Launch");
  assert.equal(shared.colour, 2);
  assert.equal(shared.count, 3);
  assert.equal(milestoneLabel(shared), "Launch" + LABEL_SEPARATOR + "1 Dec +2");
});

test("only the visible milestones inside the drawn period are marked", () => {
  const plan = [
    { id: "early", name: "Early", date: "2026-10-31", colour: 1 },
    { id: "first", name: "First", date: "2026-11-01", colour: 1 },
    { id: "linked", name: "Linked", date: "2026-11-05", colour: 1, projectIds: ["borealis"] },
    { id: "hidden", name: "Hidden", date: "2026-11-06", colour: 1, projectIds: ["atlas"] },
    { id: "last", name: "Last", date: "2026-11-10", colour: 1 },
    { id: "late", name: "Late", date: "2026-11-11", colour: 1 }
  ];
  const marks = milestoneMarks(plan, projects, ["borealis"], "2026-11-01", 10);
  // The day before the period, the day after it, and the milestone whose only
  // project the view left out are all absent; the period's own ends are in.
  assert.deepEqual(marks.map((mark) => mark.name), ["First", "Linked", "Last"]);
  assert.deepEqual(marks.map((mark) => mark.i), [0, 4, 9]);
});

test("a plan with no milestones, or no period, marks nothing", () => {
  assert.deepEqual(milestoneMarks(undefined, projects, [], "2026-11-01", 30), []);
  assert.deepEqual(milestoneMarks([], projects, [], "2026-11-01", 30), []);
  assert.deepEqual(milestoneMarks([{ id: "x", name: "X", date: "2026-11-02", colour: 1 }], projects, [], "", 30), []);
  // A malformed date is skipped rather than read as the day of the epoch.
  assert.deepEqual(milestoneMarks([{ id: "x", name: "X", date: "2 Nov", colour: 1 }], projects, [], "2026-11-01", 30), []);
});

/* --- the colour ---------------------------------------------------------- */

test("a mark's colour is the milestone's palette slot, read through the model", () => {
  assert.equal(milestoneSlot({ colour: 3 }), 3);
  assert.equal(milestoneSlot({ colour: 0 }), 0);
  // A legacy ink name migrates to its slot, as a Project's own colour does.
  assert.equal(milestoneSlot({ colour: "plum" }), 5);
  // Anything malformed reads as the palette's first slot rather than drawing
  // nothing, which is what a Project with no valid colour does.
  assert.equal(milestoneSlot({ colour: 42 }), 0);
  assert.equal(milestoneSlot({ colour: "neon" }), 0);
  assert.equal(milestoneSlot({}), 0);
  assert.equal(milestoneSlot(null), 0);
});

/* --- the axis label ------------------------------------------------------ */

test("a date is named by its day and month, the month band carrying the year", () => {
  assert.equal(milestoneDateLabel("2026-11-19"), "19 Nov");
  assert.equal(milestoneDateLabel("2027-01-01"), "1 Jan");
  assert.equal(milestoneDateLabel("2026-13-01"), "");
  assert.equal(milestoneDateLabel(undefined), "");
});

test("the label names the date once, and counts the rest only when others share it", () => {
  const one = { date: "2026-11-19", name: "Launch", count: 1 };
  assert.equal(milestoneLabel(one), "Launch" + LABEL_SEPARATOR + "19 Nov");
  assert.equal(milestoneLabel(Object.assign({}, one, { count: 2 })), "Launch" + LABEL_SEPARATOR + "19 Nov +1");
  assert.equal(milestoneLabel(Object.assign({}, one, { count: 3 })), "Launch" + LABEL_SEPARATOR + "19 Nov +2");
});

/* --- the axis's fit ------------------------------------------------------ */

// The room a slot has is geometry: it starts at its own date's column and ends
// where the next date's starts, so two labels can never overlap however long
// they are. A label wider than that room is cut with an ellipsis to the longest
// prefix that fits, keeping at least LABEL_MIN_CHARS of the name, and a slot
// with no room even for that cut falls back to the bare tick.

const MARKS = [
  { date: "2026-11-01", i: 0, name: "Launch", colour: 0, count: 1 },
  { date: "2026-11-08", i: 7, name: "Cutover window", colour: 0, count: 1 },
  { date: "2026-11-20", i: 19, name: "Close", colour: 0, count: 1 }
];

// Six pixels a character: a label is measured, never guessed, so the test hands
// the rule its own measuring.
const widthOf = (text) => text.length * 6;

function assertNoOverlap(slots, dayWidth, dayCount, inset = 0) {
  slots.forEach((slot, k) => {
    if (!slot.label) return;
    const end = slots[k + 1] ? slots[k + 1].mark.i : dayCount;
    const right = slot.mark.i * dayWidth + inset + widthOf(slot.label);
    assert.ok(right <= end * dayWidth,
      "the label at " + slot.mark.date + " reaches into the next date's slot");
  });
}

test("a whole label is preferred, and a crowded one is cut with an ellipsis instead of hidden", () => {
  const roomy = milestoneAxisSlots(MARKS, { dayWidth: 12, dayCount: 30, widthOf });
  assert.deepEqual(roomy.map((slot) => slot.label), [
    "Launch" + LABEL_SEPARATOR + "1 Nov",
    "Cutover window" + LABEL_SEPARATOR + "8 Nov",
    "Close" + LABEL_SEPARATOR + "20 Nov"
  ]);
  assert.deepEqual(roomy.map((slot) => slot.labelled), [true, true, true]);
  roomy.forEach((slot) => assert.equal(slot.fullLabel, slot.label));

  // Month-like five-pixel days leave 35, 60 and 55 pixels beside the dates.
  const tight = milestoneAxisSlots(MARKS, { dayWidth: 5, dayCount: 30, widthOf });
  assert.deepEqual(tight.map((slot) => slot.room), [35, 60, 55]);
  assert.deepEqual(tight.map((slot) => slot.label), ["Laun\u2026", "Cutover w\u2026", "Close"]);
  assert.deepEqual(tight.map((slot) => slot.labelled), [true, true, true]);
  // The tooltip still carries the untruncated name and date.
  assert.equal(tight[0].fullLabel, "Launch" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(tight[1].fullLabel, "Cutover window" + LABEL_SEPARATOR + "8 Nov");
  assertNoOverlap(tight, 5, 30);
});

test("a cut keeps the date while it can, choosing the longest prefix that fits with the ellipsis", () => {
  const mark = { date: "2026-11-19", i: 1, name: "Cutover window", colour: 0, count: 1 };
  // 120 pixels of room: "Cutover wi" plus the ellipsis and the date is 120
  // pixels; one more character would be 126 and reach the next date.
  const slot = milestoneAxisSlots([mark], { dayWidth: 30, dayCount: 5, widthOf })[0];
  assert.equal(slot.room, 120);
  assert.equal(slot.label, "Cutover wi\u2026" + LABEL_SEPARATOR + "19 Nov");
  assert.equal(widthOf(slot.label), 120);
  assert.equal(slot.fullLabel, "Cutover window" + LABEL_SEPARATOR + "19 Nov");
  assert.equal(slot.labelled, true);
  assertNoOverlap([slot], 30, 5);
});

test("the date plus the shortest cut is preferred to the whole name alone", () => {
  const mark = { date: "2026-11-01", i: 0, name: "Cutover window", colour: 0, count: 1 };
  // At 84 pixels the whole name alone would fit, and the cut with the date fits
  // at the same width: the date stays.
  const withDate = milestoneAxisSlots([mark], { dayWidth: 84, dayCount: 1, widthOf })[0];
  assert.equal(withDate.label, "Cutov\u2026" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(widthOf(withDate.label), 84);
  // At 60 the date plus even the minimum cut cannot fit, so the cut name alone
  // is drawn to its longest fit.
  const alone = milestoneAxisSlots([mark], { dayWidth: 60, dayCount: 1, widthOf })[0];
  assert.equal(alone.label, "Cutover w\u2026");
  // A whole name alone is preferred to cutting it when the date cannot fit.
  const whole = milestoneAxisSlots([{ date: "2026-11-01", i: 0, name: "Launch", colour: 0, count: 1 }],
    { dayWidth: 40, dayCount: 1, widthOf })[0];
  assert.equal(whole.label, "Launch");
});

test("a cut keeps at least LABEL_MIN_CHARS of the name and below that leaves the bare tick", () => {
  const mark = { date: "2026-11-01", i: 0, name: "Cutover window", colour: 0, count: 1 };
  // 18 pixels could fit two characters and an ellipsis, but three must survive.
  const tooShort = milestoneAxisSlots([mark], { dayWidth: 18, dayCount: 1, widthOf })[0];
  assert.equal(tooShort.label, "");
  assert.equal(tooShort.labelled, false);
  assert.equal(tooShort.fullLabel, "Cutover window" + LABEL_SEPARATOR + "1 Nov");
  // 24 pixels is exactly three characters and the ellipsis.
  const minimum = milestoneAxisSlots([mark], { dayWidth: 24, dayCount: 1, widthOf })[0];
  assert.equal(minimum.label, "Cut\u2026");
  assert.equal(minimum.labelled, true);
});

test("the count is part of what has to fit, and stays in the cut label", () => {
  const one = { date: "2026-11-01", i: 0, name: "Launch", colour: 0, count: 1 };
  // Ninety pixels of room: the name and date alone fit it, the count does not.
  const bare = milestoneAxisSlots([one], { dayWidth: 30, dayCount: 3, widthOf });
  const shared = milestoneAxisSlots([Object.assign({}, one, { count: 4 })],
    { dayWidth: 30, dayCount: 3, widthOf });
  assert.equal(bare[0].label, "Launch" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(shared[0].label, "Lau\u2026" + LABEL_SEPARATOR + "1 Nov +3");
  assert.equal(shared[0].fullLabel, "Launch" + LABEL_SEPARATOR + "1 Nov +3");
  assert.equal(bare[0].labelled, true);
  assert.equal(shared[0].labelled, true);
  assert.equal(widthOf(shared[0].label), 90);
  assertNoOverlap(shared, 30, 3);
});

test("the last mark may run to the end of the drawn period and no further", () => {
  const marks = [
    { date: "2026-11-01", i: 0, name: "Cutover", colour: 0, count: 1 },
    { date: "2026-11-05", i: 4, name: "Cutover", colour: 0, count: 1 }
  ];
  const slots = milestoneAxisSlots(marks, { dayWidth: 30, dayCount: 5, widthOf });
  assert.deepEqual(slots.map((slot) => slot.room), [120, 30]);
  assert.equal(slots[0].label, "Cutover" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(slots[1].label, "Cuto\u2026");
  // The last label ends exactly on the period's right edge, not past it.
  assert.equal(4 * 30 + widthOf(slots[1].label), 5 * 30);
  assertNoOverlap(slots, 30, 5);
});

test("a slot with no measuring, or no room, is a bare tick rather than an error", () => {
  const marks = [{ date: "2026-11-01", i: 0, name: "Cutover window", colour: 0, count: 1 }];
  assert.equal(milestoneAxisSlots(marks, {}).every((slot) => slot.label === "" && !slot.labelled), true);
  assert.equal(milestoneAxisSlots(marks, {}).at(0).fullLabel,
    "Cutover window" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(milestoneAxisSlots(marks, { dayWidth: 0, dayCount: 5, widthOf })
    .every((slot) => slot.label === "" && !slot.labelled), true);
  assert.equal(milestoneAxisSlots(marks, { dayWidth: 40, dayCount: NaN, widthOf })
    .every((slot) => slot.label === "" && !slot.labelled), true);
  assert.equal(milestoneAxisSlots(marks, { dayWidth: 40, dayCount: 0, widthOf })[0].label, "");
  // No marks at all is no slots, and a non-list is no marks.
  assert.deepEqual(milestoneAxisSlots([], { dayWidth: 40, dayCount: 5, widthOf }), []);
  assert.deepEqual(milestoneAxisSlots(null, { dayWidth: 40, dayCount: 5, widthOf }), []);
});

test("a widening day, or a shorter name, changes how much of the label fits", () => {
  const mark = { date: "2026-11-01", i: 0, name: "Launch", colour: 0, count: 1 };
  // Four days of room, and the name's own drawing decides the rest.
  const at = (dayWidth, name) => milestoneAxisSlots([Object.assign({}, mark, { name })],
    { dayWidth, dayCount: 4, widthOf })[0];
  assert.equal(at(5, "Launch").label, "");
  assert.equal(at(16, "Launch").label, "Launch");
  assert.equal(at(16, "L").label, "L" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(at(40, "Launch").label, "Launch" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(at(40, "Launch and the cutover weekend").label,
    "Launch and the cu\u2026" + LABEL_SEPARATOR + "1 Nov");
});

test("no label reaches into the next date's slot at an exact room boundary", () => {
  const marks = [
    { date: "2026-11-01", i: 0, name: "Launch", colour: 0, count: 1 },
    { date: "2026-11-03", i: 2, name: "Cutover", colour: 0, count: 1 }
  ];
  // Forty-two pixels a day over two days is exactly the first whole label's 84
  // pixels; the second slot's 84 pixels fit its own cut exactly.
  const exact = milestoneAxisSlots(marks, { dayWidth: 42, dayCount: 4, widthOf });
  assert.deepEqual(exact.map((slot) => slot.label), [
    "Launch" + LABEL_SEPARATOR + "1 Nov",
    "Cutov\u2026" + LABEL_SEPARATOR + "3 Nov"
  ]);
  assert.deepEqual(exact.map((slot) => widthOf(slot.label)), [84, 84]);
  assertNoOverlap(exact, 42, 4);
  // A pixel tighter cuts the first label and draws a shorter second one.
  const tighter = milestoneAxisSlots(marks, { dayWidth: 41.5, dayCount: 4, widthOf });
  assert.deepEqual(tighter.map((slot) => slot.label), [
    "Laun\u2026" + LABEL_SEPARATOR + "1 Nov",
    "Cuto\u2026" + LABEL_SEPARATOR + "3 Nov"
  ]);
  tighter.forEach((slot) => assert.ok(widthOf(slot.label) <= slot.room));
  assertNoOverlap(tighter, 41.5, 4);
});

test("the inset the label starts at is taken off the room it has", () => {
  // One date with ninety pixels beside it and a label of eighty-four: it fits
  // while the label starts close to its own column, then gets cut as the inset
  // eats the room, and finally falls back to its tick.
  const marks = [{ date: "2026-11-01", i: 0, name: "Launch", colour: 0, count: 1 }];
  const at = (inset) => milestoneAxisSlots(marks, { dayWidth: 30, dayCount: 3, inset, widthOf })[0];
  assert.equal(at(0).room, 90);
  assert.equal(at(0).label, "Launch" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(at(4).room, 86);
  assert.equal(at(4).label, "Launch" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(at(10).room, 80);
  assert.equal(at(10).label, "Laun\u2026" + LABEL_SEPARATOR + "1 Nov");
  assert.equal(at(70).room, 20);
  assert.equal(at(70).label, "");
  assert.equal(at(70).labelled, false);
  // No inset at all reads as none, and a malformed one never widens the room.
  assert.equal(at(undefined).room, 90);
  assert.equal(at("wide").room, 90);
  assert.equal(at(-40).room, 90);
});
