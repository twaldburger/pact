/*
 * The rules behind the sync: one work item is one group, and the only field
 * compared and written is the title.
 *
 * No network call is made here. The diff and the group title rule are pure
 * functions so the panel, the route and the tool read the same answers without a
 * browser or an instance. What is pinned here is the narrowed scope: start and
 * end dates and the iteration path are never compared, conflicted or written,
 * a field neither side moved is absent rather than reported as agreed, PACT has
 * a title opinion only when every active linked Assignment agrees, and the
 * counts are the diff's own rather than a second tally beside it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  SYNC_FIELDS,
  agreedTitle,
  diffLink,
  syncConflictQuestion,
  syncCounts,
  syncFieldLabel,
  syncFieldsFor,
  syncPatch,
  syncPreviewLine,
  syncResultLine,
  syncValue,
  syncValueText
} from "../public/lib/ado.mjs";

// What both sides last agreed: the shared baseline holds the revision and the
// one agreed title.
const BASELINE = { title: "My first Story" };

function fieldsOf(results) {
  return results.map((entry) => entry.field);
}

function outcome(results, field) {
  const found = results.filter((entry) => entry.field === field)[0];
  return found ? found.outcome : null;
}

/* --- a field nobody moved ------------------------------------------------- */

test("a field neither side moved is not mentioned at all", () => {
  assert.deepEqual(diffLink(BASELINE, { title: "My first Story" }, { title: "My first Story" }), []);
});

test("only the title is compared, for a Project and for an Assignment", () => {
  assert.deepEqual(SYNC_FIELDS, ["title"]);
  assert.deepEqual(syncFieldsFor("project", "Epic"), ["title"]);
  assert.deepEqual(syncFieldsFor(undefined, "User Story"), ["title"]);
  assert.deepEqual(syncFieldsFor(undefined, "Bug"), ["title"]);
  // Dates and iteration are never asked about, even when both sides differ.
  const results = diffLink(
    BASELINE,
    { title: "My first Story", start: "2026-03-01", end: "2026-04-01", iterationPath: "PACT\\Sprint 04" },
    { title: "My first Story", start: "2026-01-05", end: "2026-02-13", iterationPath: "PACT\\Sprint 01" }
  );
  assert.deepEqual(results, []);
});

/* --- the three outcomes --------------------------------------------------- */

test("a title only ADO moved takes ADO's value", () => {
  const results = diffLink(BASELINE, { title: "My first Story" }, { title: "Renamed in ADO" });
  assert.deepEqual(fieldsOf(results), ["title"]);
  assert.equal(outcome(results, "title"), "ado");
  assert.equal(results[0].ado, "Renamed in ADO");
  assert.equal(results[0].baseline, "My first Story");
});

test("a title only PACT moved is written back", () => {
  const results = diffLink(BASELINE, { title: "Renamed in PACT" }, { title: "My first Story" });
  assert.deepEqual(fieldsOf(results), ["title"]);
  assert.equal(outcome(results, "title"), "pact");
  assert.equal(results[0].pact, "Renamed in PACT");
});

test("a title both sides moved is a conflict, and it carries both values", () => {
  const results = diffLink(BASELINE, { title: "Renamed in PACT" }, { title: "Renamed in ADO" });
  assert.deepEqual(fieldsOf(results), ["title"]);
  assert.equal(outcome(results, "title"), "conflict");
  assert.equal(results[0].pact, "Renamed in PACT");
  assert.equal(results[0].ado, "Renamed in ADO");
  assert.equal(results[0].baseline, "My first Story");
});

test("a PACT title with no opinion neither moves nor conflicts", () => {
  // A blank name is no opinion: ADO's change arrives on its own.
  const blank = diffLink(BASELINE, { title: "" }, { title: "Renamed in ADO" });
  assert.equal(outcome(blank, "title"), "ado");
  assert.equal(blank[0].pact, null);
  // And with nothing changed in ADO, a blank name is quiet.
  assert.deepEqual(diffLink(BASELINE, { title: "" }, { title: "My first Story" }), []);
});

test("a conflict asks with the field and both values, and settles neither", () => {
  const conflict = diffLink(BASELINE, { title: "PACT's name" }, { title: "ADO's name" })[0];
  const question = syncConflictQuestion(conflict);
  assert.match(question, /^Title:/);
  assert.ok(question.includes("PACT has PACT's name"), question);
  assert.ok(question.includes("Azure DevOps has ADO's name"), question);
  // Nothing in the data says which one wins: the outcome is `conflict` and no
  // default field exists on it.
  assert.equal(conflict.outcome, "conflict");
  assert.equal(Object.prototype.hasOwnProperty.call(conflict, "chosen"), false);
});

/* --- the group's title opinion -------------------------------------------- */

test("PACT's title is the common non-empty name when every active Assignment agrees", () => {
  assert.equal(agreedTitle(["Shared title"]), "Shared title");
  assert.equal(agreedTitle(["Shared title", "  Shared title  "]), "Shared title");
  assert.equal(agreedTitle(["One", "Two"]), null);
  assert.equal(agreedTitle(["One", ""]), null);
  assert.equal(agreedTitle(["", ""]), null);
  assert.equal(agreedTitle([]), null);
});

/* --- comparing values ----------------------------------------------------- */

test("a title is compared trimmed, and a blank reads as not set", () => {
  assert.equal(syncValue("  Renamed  "), "Renamed");
  assert.equal(syncValue(""), null);
  assert.equal(syncValue(null), null);
  // So the same title with surrounding spaces is no difference.
  assert.deepEqual(diffLink(BASELINE, { title: "  My first Story  " }, { title: "My first Story" }), []);
  assert.equal(syncValueText(null), "not set");
  assert.equal(syncValueText("Renamed"), "Renamed");
});

/* --- the write ------------------------------------------------------------ */

test("the patch is the conditional test op first, then the title", () => {
  const patch = syncPatch(7, [{ field: "System.Title", value: "Renamed" }]);
  assert.deepEqual(patch, [
    { op: "test", path: "/rev", value: 7 },
    { op: "add", path: "/fields/System.Title", value: "Renamed" }
  ]);
});

/* --- the figures the preview counts --------------------------------------- */

function sampleDiff() {
  return [
    // One arrives from ADO, one goes back, and one conflicts, each on its own
    // work item.
    ...diffLink(BASELINE, { title: "My first Story" }, { title: "Renamed in ADO" }),
    ...diffLink(BASELINE, { title: "Renamed in PACT" }, { title: "My first Story" }),
    ...diffLink(BASELINE, { title: "PACT's name" }, { title: "ADO's name" })
  ];
}

test("the preview's counts are the diff's own", () => {
  const fields = sampleDiff();
  const counts = syncCounts([{ fields: fields }]);
  assert.deepEqual(counts, { fromAdo: 1, toAdo: 1, conflicts: 1 });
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
  assert.equal(syncPreviewLine(syncCounts([{ fields: sampleDiff() }])),
    "1 from ADO, 1 to ADO, 1 conflict.");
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
  assert.equal(syncResultLine({
    applied: { fromAdo: 0, toAdo: 0, moved: 1 },
    unresolved: [],
    refused: [],
    missing: [{ workItemId: 5 }],
    gone: [{ workItemId: 6 }]
  }), "Synced: 0 from ADO, 0 to ADO, 1 record moved, 1 move not made, 1 work item gone.");
});

test("a field's name is the rule's own word", () => {
  assert.equal(syncFieldLabel("title"), "Title");
});
