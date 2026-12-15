/*
 * The ADO mark's own rules: whether a record wears it, and what its hover calls
 * the work item behind it. The view setting and the label rule the mark feeds
 * are held in view.test.mjs, options.test.mjs and label.test.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { showsAdoMark, workItemName } from "../public/lib/ado.mjs";

test("the mark is worn only by a linked record while the setting is on", () => {
  const link = { workItemId: 1234, workItemType: "User Story" };
  // Linked and on: marked.
  assert.equal(showsAdoMark(link, true), true);
  // A link whose id is a numeric string still counts, as hasLink does.
  assert.equal(showsAdoMark({ workItemId: "1234" }, true), true);
  // On, but no link at all.
  [undefined, null, {}, { workItemId: 0 }, { workItemId: -1 }, { workItemId: "x" }].forEach((raw) => {
    assert.equal(showsAdoMark(raw, true), false, JSON.stringify(raw));
  });
  // Linked, but the setting is off or missing: no mark anywhere.
  [false, undefined, null, 0, "on"].forEach((enabled) => {
    assert.equal(showsAdoMark(link, enabled), false, String(enabled));
  });
});

test("a work item is named by its link's own type and id, never a bare id", () => {
  assert.equal(workItemName({ workItemId: 1234, workItemType: "User Story" }), "User Story 1234");
  assert.equal(workItemName({ workItemId: 1234, workItemType: "  Bug  " }), "Bug 1234");
  // No type recorded still names the work item rather than showing the id alone.
  assert.equal(workItemName({ workItemId: 1234 }), "Work item 1234");
  assert.equal(workItemName({ workItemId: 1234, workItemType: "   " }), "Work item 1234");
  assert.equal(workItemName({}), "");
  assert.equal(workItemName(undefined), "");
});
