/*
 * The rules behind the sync: what a linked record and its work item are compared
 * on, which side moved each field, what a person is asked when both did, and the
 * figures the preview counts.
 *
 * No network call is made here. The diff is one pure function so the panel, the
 * route and a later agent command read the same answers without a browser, and
 * what is pinned here is the part the API suite cannot check for itself: that a
 * field nobody moved is absent rather than reported as agreed, that an assumed
 * date has no standing at all - neither published nor a conflict - that the
 * iteration path and the excluded end date are decided by the plan's own rules,
 * and that the counts are the diff's own rather than a second tally beside it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  SYNC_FIELDS,
  diffLink,
  syncConflictQuestion,
  syncCounts,
  syncDateRefusal,
  syncFieldLabel,
  syncFieldsFor,
  syncPatch,
  syncPreviewLine,
  syncResultLine,
  syncValue,
  syncValueText,
  syncWriteField,
  syncWriteValue
} from "../public/lib/ado.mjs";

// What both sides last agreed, as an import records it: the title, ADO's own
// start and end, and the iteration the item sat in.
const BASELINE = {
  title: "My first Story",
  start: "2026-01-05",
  end: "2026-02-13",
  iterationPath: "PACT\\Sprint 01"
};

// What PACT holds now, and what ADO holds now, in the same fields. `iterationPath`
// is PACT's opinion rather than a stored value: the caller gives it the path its
// own dates resolve to, and only when PACT's dates moved.
function pactValues(overrides) {
  return Object.assign({
    title: "My first Story",
    start: "2026-01-05",
    end: "2026-02-13",
    iterationPath: null,
    datesAssumed: false
  }, overrides || {});
}

function adoValues(overrides) {
  return Object.assign({
    title: "My first Story",
    start: "2026-01-05",
    end: "2026-02-13",
    iterationPath: "PACT\\Sprint 01"
  }, overrides || {});
}

function fieldsOf(results) {
  return results.map((entry) => entry.field);
}

function outcome(results, field) {
  const found = results.filter((entry) => entry.field === field)[0];
  return found ? found.outcome : null;
}

/* --- a field nobody moved ------------------------------------------------- */

test("a field neither side moved is not mentioned at all", () => {
  assert.deepEqual(diffLink(BASELINE, pactValues(), adoValues()), []);
});

test("only the fields that moved are reported, in the plan's own field order", () => {
  const results = diffLink(BASELINE, pactValues({ start: "2026-01-06" }), adoValues({ title: "Renamed" }));
  assert.deepEqual(fieldsOf(results), ["title", "start"]);
  assert.deepEqual(SYNC_FIELDS, ["title", "start", "end", "iterationPath"]);
});

/* --- the three outcomes, for every compared field ------------------------- */

const MOVED = {
  title: ["Renamed in PACT", "Renamed in ADO"],
  start: ["2026-01-06", "2026-01-07"],
  end: ["2026-02-14", "2026-02-15"],
  iterationPath: ["PACT\\Sprint 02", "PACT\\Sprint 03"]
};

test("a field only ADO moved takes ADO's value", () => {
  SYNC_FIELDS.forEach((field) => {
    const results = diffLink(BASELINE, pactValues(), adoValues({ [field]: MOVED[field][1] }));
    assert.deepEqual(fieldsOf(results), [field]);
    assert.equal(outcome(results, field), "ado", field);
    assert.equal(results[0].ado, MOVED[field][1]);
    assert.equal(results[0].baseline, BASELINE[field]);
  });
});

test("a field only PACT moved is written back", () => {
  SYNC_FIELDS.forEach((field) => {
    const results = diffLink(BASELINE, pactValues({ [field]: MOVED[field][0] }), adoValues());
    assert.deepEqual(fieldsOf(results), [field]);
    assert.equal(outcome(results, field), "pact", field);
    assert.equal(results[0].pact, MOVED[field][0]);
  });
});

test("a field both sides moved is a conflict, and it carries both values", () => {
  SYNC_FIELDS.forEach((field) => {
    const results = diffLink(
      BASELINE,
      pactValues({ [field]: MOVED[field][0] }),
      adoValues({ [field]: MOVED[field][1] })
    );
    assert.deepEqual(fieldsOf(results), [field]);
    assert.equal(outcome(results, field), "conflict", field);
    // Both values are in the data, so a panel draws them rather than choosing.
    assert.equal(results[0].pact, MOVED[field][0]);
    assert.equal(results[0].ado, MOVED[field][1]);
    assert.equal(results[0].baseline, BASELINE[field]);
  });
});

test("a conflict asks with the field and both values, and settles neither", () => {
  const conflict = diffLink(BASELINE, pactValues({ title: "PACT's name" }), adoValues({ title: "ADO's name" }))[0];
  const question = syncConflictQuestion(conflict);
  assert.match(question, /^Title:/);
  assert.ok(question.includes("PACT has PACT's name"), question);
  assert.ok(question.includes("Azure DevOps has ADO's name"), question);
  // Nothing in the data says which one wins: the outcome is `conflict` and no
  // default field exists on it.
  assert.equal(conflict.outcome, "conflict");
  assert.equal(Object.prototype.hasOwnProperty.call(conflict, "chosen"), false);
});

/* --- assumed dates have no standing --------------------------------------- */

test("an assumed date is never published, and never a conflict against ADO's", () => {
  // PACT's dates are its guess and differ from the baseline in every date field.
  const guessed = pactValues({
    start: "2026-01-20",
    end: "2026-03-01",
    iterationPath: null,
    datesAssumed: true
  });
  // ADO has real dates, so they arrive silently: no conflict, no write back.
  const arriving = diffLink(BASELINE, guessed, adoValues({ start: "2026-01-08", end: "2026-02-20" }));
  assert.deepEqual(fieldsOf(arriving), ["start", "end"]);
  arriving.forEach((entry) => {
    assert.equal(entry.outcome, "ado");
    assert.notEqual(entry.pact, entry.ado);
  });
  // The title is a decision as any title is: the assumed marker says nothing
  // about it.
  const titleOnly = diffLink(BASELINE, Object.assign({}, guessed, { title: "A decision" }), adoValues());
  assert.deepEqual(fieldsOf(titleOnly), ["title"]);
  assert.equal(titleOnly[0].outcome, "pact");
});

test("an assumed date with nothing in ADO writes nothing at all", () => {
  const guessed = pactValues({ start: "2026-01-20", end: "2026-03-01", datesAssumed: true });
  const noDates = adoValues({ start: null, end: null, iterationPath: null });
  assert.deepEqual(diffLink({ title: "My first Story", start: null, end: null, iterationPath: null }, guessed, noDates), []);
  // And the same guess against ADO's cleared dates is not a conflict either: it
  // simply has no standing.
  assert.deepEqual(diffLink(BASELINE, guessed, adoValues({ start: null, end: null })), [
    { field: "start", outcome: "ado", baseline: "2026-01-05", pact: "2026-01-20", ado: null },
    { field: "end", outcome: "ado", baseline: "2026-02-13", pact: "2026-03-01", ado: null }
  ]);
});

/* --- the fields a record is compared on ----------------------------------- */

test("a Project's link is compared on its title alone", () => {
  assert.deepEqual(syncFieldsFor("project", "Epic"), ["title"]);
  // A Project carries no dates, so its baseline's nulls are never asked to agree
  // with ADO's.
  assert.deepEqual(
    diffLink({ title: "Atlas" }, { title: "Atlas", start: null, end: null, iterationPath: null }, { title: "Atlas" },
      syncFieldsFor("project", "Epic")),
    []
  );
});

test("a type ADO gives no end field is not compared on one", () => {
  assert.deepEqual(syncFieldsFor(undefined, "Epic"), ["title", "start", "end", "iterationPath"]);
  assert.deepEqual(syncFieldsFor(undefined, "User Story"), ["title", "start", "end", "iterationPath"]);
  // A Bug carries no end date, so an end PACT holds cannot be written and is not
  // reported as a difference that could never land.
  assert.deepEqual(syncFieldsFor(undefined, "Bug"), ["title", "start", "iterationPath"]);
  const results = diffLink(BASELINE, pactValues({ end: "2026-03-01" }), adoValues({ end: null }),
    syncFieldsFor(undefined, "Bug"));
  assert.deepEqual(fieldsOf(results), []);
});

/* --- comparing values ----------------------------------------------------- */

test("a value is compared by its day and its text, never by its spelling", () => {
  // A date ADO wrote as an instant is the day it lands on, read in UTC.
  assert.equal(syncValue("start", "2026-01-05T00:00:00Z"), "2026-01-05");
  assert.equal(syncValue("start", "2026-01-05"), "2026-01-05");
  assert.equal(syncValue("start", ""), null);
  assert.equal(syncValue("start", null), null);
  assert.equal(syncValue("title", "  Renamed  "), "Renamed");
  assert.equal(syncValue("iterationPath", ""), null);
  // So an instant and its day are the same answer, and no diff is reported.
  assert.deepEqual(diffLink(BASELINE, pactValues(), adoValues({ start: "2026-01-05T00:00:00Z" })), []);
});

test("a blank value reads as `not set`, and a blank path as `no iteration`", () => {
  assert.equal(syncValueText("start", null), "not set");
  assert.equal(syncValueText("title", ""), "not set");
  assert.equal(syncValueText("iterationPath", ""), "no iteration");
  assert.equal(syncValueText("iterationPath", "PACT\\Sprint 01"), "PACT\\Sprint 01");
  assert.equal(syncValueText("end", "2026-02-13T00:00:00Z"), "2026-02-13");
});

/* --- the write ------------------------------------------------------------ */

test("the patch is the conditional test op first, then one field per value", () => {
  const patch = syncPatch(7, [
    { field: "System.Title", value: "Renamed" },
    { field: "PACT\\..\\System.IterationPath", value: "PACT\\Sprint 01" }
  ]);
  assert.deepEqual(patch[0], { op: "test", path: "/rev", value: 7 });
  assert.deepEqual(patch.slice(1), [
    { op: "add", path: "/fields/System.Title", value: "Renamed" },
    { op: "add", path: "/fields/PACT\\..\\System.IterationPath", value: "PACT\\Sprint 01" }
  ]);
});

test("a date is written as ADO's instant form, so it reads back as the day it was", () => {
  assert.equal(syncWriteValue("start", "2026-01-05"), "2026-01-05T00:00:00Z");
  assert.equal(syncWriteValue("end", "2026-02-13"), "2026-02-13T00:00:00Z");
  assert.equal(syncWriteValue("title", "  Renamed  "), "Renamed");
  // A cleared date is never written: nothing in the sync sends null to ADO.
  assert.equal(syncWriteValue("start", null), "nullT00:00:00Z");
});

test("a compared field names the reference name it is written to, per type", () => {
  assert.equal(syncWriteField("title", "User Story"), "System.Title");
  assert.equal(syncWriteField("start", "User Story"), "Microsoft.VSTS.Scheduling.StartDate");
  assert.equal(syncWriteField("end", "User Story"), "Microsoft.VSTS.Scheduling.FinishDate");
  assert.equal(syncWriteField("end", "Feature"), "Microsoft.VSTS.Scheduling.TargetDate");
  assert.equal(syncWriteField("iterationPath", "User Story"), "System.IterationPath");
  // A type with no end field names none, and the caller refuses rather than
  // writing to a field that does not exist.
  assert.equal(syncWriteField("end", "Bug"), "");
});

/* --- the figures the preview counts --------------------------------------- */

function sampleDiff() {
  return [
    // Two arrive from ADO and one goes back, on one record.
    ...diffLink(
      BASELINE,
      pactValues({ title: "PACT's name", iterationPath: "PACT\\Sprint 02" }),
      adoValues({ start: "2026-01-09", end: "2026-02-19" })
    ),
    // And one conflict on another.
    ...diffLink(BASELINE, pactValues({ end: "2026-02-14" }), adoValues({ end: "2026-02-15" }))
  ];
}

test("the preview's counts are the diff's own", () => {
  const fields = sampleDiff();
  const counts = syncCounts([{ fields: fields }]);
  assert.deepEqual(counts, { fromAdo: 2, toAdo: 2, conflicts: 1 });
  // Counted, not restated: the same fields counted one at a time give the same
  // figure, and a quiet one adds nothing.
  assert.equal(counts.fromAdo, fields.filter((field) => field.outcome === "ado").length);
  assert.equal(counts.toAdo, fields.filter((field) => field.outcome === "pact").length);
  assert.equal(counts.conflicts, fields.filter((field) => field.outcome === "conflict").length);
  assert.deepEqual(syncCounts([{ fields: [] }, {}]), { fromAdo: 0, toAdo: 0, conflicts: 0 });
});

test("the preview's line names the three figures, and quiet reads as quiet", () => {
  assert.equal(syncPreviewLine({ fromAdo: 3, toAdo: 2, conflicts: 1 }), "3 from ADO, 2 to ADO, 1 conflict.");
  assert.equal(syncPreviewLine({ fromAdo: 0, toAdo: 0, conflicts: 2 }), "0 from ADO, 0 to ADO, 2 conflicts.");
  assert.equal(syncPreviewLine({ fromAdo: 0, toAdo: 0, conflicts: 0 }),
    "Nothing to sync: every linked item agrees with its baseline.");
  // What was counted is what is said: the line built from a real diff's counts.
  assert.equal(syncPreviewLine(syncCounts([{ fields: sampleDiff() }])),
    "2 from ADO, 2 to ADO, 1 conflict.");
  // A move is a row of its own, so it is counted apart from the fields - and a
  // preview whose only row is a move must not claim the plan agrees with itself.
  assert.equal(syncPreviewLine({ fromAdo: 1, toAdo: 0, conflicts: 0 }, 1), "1 from ADO, 0 to ADO, 0 conflicts, 1 move.");
  assert.equal(syncPreviewLine({ fromAdo: 0, toAdo: 0, conflicts: 0 }, 2),
    "Nothing to change in any field, but 2 Assignments can move.");
  assert.equal(syncPreviewLine({ fromAdo: 0, toAdo: 0, conflicts: 0 }, 1),
    "Nothing to change in any field, but 1 Assignment can move.");
  assert.equal(syncPreviewLine({ fromAdo: 0, toAdo: 0, conflicts: 0 }, 0),
    "Nothing to sync: every linked item agrees with its baseline.");
});

test("a finished sync counts what landed and what was left, apart", () => {
  assert.equal(syncResultLine({ applied: { fromAdo: 2, toAdo: 1 }, unresolved: [], refused: [] }),
    "Synced: 2 from ADO, 1 to ADO.");
  assert.equal(syncResultLine({
    applied: { fromAdo: 0, toAdo: 0 },
    unresolved: [{ field: "title" }],
    refused: [{ workItemId: 4 }]
  }), "Synced: 0 from ADO, 0 to ADO, 1 conflict left, 1 work item refused.");
  // A record that moved, a move the plan could not make and an item that is
  // gone are three different things, and each is counted in its own words.
  assert.equal(syncResultLine({
    applied: { fromAdo: 0, toAdo: 0, moved: 1 },
    unresolved: [],
    refused: [],
    missing: [{ workItemId: 5 }],
    gone: [{ workItemId: 6 }]
  }), "Synced: 0 from ADO, 0 to ADO, 1 record moved, 1 move not made, 1 work item gone.");
});

test("a field's name and a refused date's cause are the rule's words", () => {
  assert.equal(syncFieldLabel("title"), "Title");
  assert.equal(syncFieldLabel("iterationPath"), "Iteration path");
  assert.match(syncDateRefusal({ workItemId: 4, cause: "crossed", start: "2026-03-01", end: "2026-02-01" }),
    /work item 4.*start after its end.*nothing was applied/);
  assert.match(syncDateRefusal({ workItemId: 4, cause: "missing", field: "start" }),
    /no longer holds a start date for work item 4/);
  assert.match(syncDateRefusal({ workItemId: 4, cause: "range", detail: "the dates are outside the plan" }),
    /outside the plan's period.*nothing was applied.*outside the plan/);
});
