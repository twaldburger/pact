/*
 * PACT's Assignment selection rules, held without a browser: the shared day and
 * Person-row arithmetic a group move and a group paste use, the group copy the
 * Session clipboard holds, the bulk Delete notice, and the wiring the grid
 * reads those rules through.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clampGroupDelta, placeGroup, groupMoveReadout, groupCopyNotice, groupPasteNotice } from "../public/lib/selection.mjs";
import {
  ASSIGNMENT_GROUP,
  GRID,
  RAIL,
  PEOPLE,
  PROJECT,
  assignmentCopy,
  assignmentGroupCopy,
  clipboardKind,
  pasteIntent,
  railRowTinted,
  rowHeaderTinted
} from "../public/lib/clipboard.mjs";
import { bulkDeletionNotice } from "../public/lib/delete.mjs";

const APP = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const STYLE = readFileSync(new URL("../public/style.css", import.meta.url), "utf8");
const FEATURES = readFileSync(new URL("../docs/features.md", import.meta.url), "utf8");
const GLOSSARY = readFileSync(new URL("../docs/../GLOSSARY.md", import.meta.url), "utf8");

/* --- group move arithmetic ------------------------------------------------ */

test("a group move shifts every block by one shared delta", () => {
  const items = [
    { startIdx: 2, endIdx: 5, rowIndex: 1 },
    { startIdx: 4, endIdx: 4, rowIndex: 3 }
  ];
  assert.deepEqual(clampGroupDelta(items, 3, 1, 31, 6), { dayDelta: 3, rowDelta: 1 });
  assert.deepEqual(clampGroupDelta(items, -2, -1, 31, 6), { dayDelta: -2, rowDelta: -1 });
});

test("the whole group stops at the Plan period edge rather than moving partly", () => {
  const items = [
    { startIdx: 0, endIdx: 2, rowIndex: 0 },
    { startIdx: 5, endIdx: 9, rowIndex: 1 }
  ];
  // The latest end is day 9 of a 20-day period: the group can move at most 10.
  assert.deepEqual(clampGroupDelta(items, 40, 0, 20, 4), { dayDelta: 10, rowDelta: 0 });
  // The earliest start is day 0: the group cannot move left at all.
  assert.deepEqual(clampGroupDelta(items, -5, 0, 20, 4), { dayDelta: 0, rowDelta: 0 });
  const later = [
    { startIdx: 3, endIdx: 4, rowIndex: 0 },
    { startIdx: 7, endIdx: 8, rowIndex: 1 }
  ];
  // Far left is clamped by the earliest start, not by the grabbed block.
  assert.deepEqual(clampGroupDelta(later, -50, 0, 20, 4), { dayDelta: -3, rowDelta: 0 });
});

test("the whole group stops at the first and last visible row", () => {
  const items = [
    { startIdx: 1, endIdx: 2, rowIndex: 0 },
    { startIdx: 3, endIdx: 4, rowIndex: 2 }
  ];
  // Four rows (0..3): the group spans 0..2, so it can move down one row only.
  assert.deepEqual(clampGroupDelta(items, 0, 5, 30, 4), { dayDelta: 0, rowDelta: 1 });
  // It cannot move above the first row.
  assert.deepEqual(clampGroupDelta(items, 0, -2, 30, 4), { dayDelta: 0, rowDelta: 0 });
  // A group of one block on row 2 can still move up two rows.
  assert.deepEqual(clampGroupDelta([{ startIdx: 1, endIdx: 2, rowIndex: 2 }], 0, -9, 30, 4),
    { dayDelta: 0, rowDelta: -2 });
});

test("no selection means no group delta", () => {
  assert.deepEqual(clampGroupDelta([], 4, 2, 20, 4), { dayDelta: 0, rowDelta: 0 });
});

test("the group move readout names the count, days and rows", () => {
  assert.equal(groupMoveReadout(1, 0, 0), "1 Assignment");
  assert.equal(groupMoveReadout(3, 2, -1), "3 Assignments \u00b7 +2 days \u00b7 -1 row");
  assert.equal(groupMoveReadout(2, 0, 1), "2 Assignments \u00b7 +1 row");
});

test("the group copy and paste notices name the count", () => {
  assert.equal(groupCopyNotice(1), "Copied 1 Assignment");
  assert.equal(groupCopyNotice(3), "Copied 3 Assignments");
  assert.equal(groupCopyNotice(0), "Copied");
  assert.equal(groupPasteNotice(2), "Pasted 2 Assignments");
  assert.equal(groupPasteNotice(1), "Pasted 1 Assignment");
});

/* --- group paste placement ------------------------------------------------ */

test("a group paste keeps relative dates and rows anchored at the pointer", () => {
  const items = [
    { dayOffset: 0, rowOffset: 0, days: 3 },
    { dayOffset: 2, rowOffset: 2, days: 2 },
    { dayOffset: 1, rowOffset: 0, days: 1 }
  ];
  const placed = placeGroup(items, 6, 1, 30, 5);
  assert.deepEqual(placed.map((p) => [p.startIdx, p.rowIndex]), [[6, 1], [8, 3], [7, 1]]);
});

test("a group paste shifts as a whole to stay inside the period and rows", () => {
  const items = [
    { dayOffset: 0, rowOffset: 0, days: 3 },
    { dayOffset: 4, rowOffset: 2, days: 2 }
  ];
  // At day 28 of a 30-day period the latest end would be 33: the whole group
  // shifts left to end on 29, keeping the relative offsets.
  const late = placeGroup(items, 28, 0, 30, 5);
  assert.deepEqual(late.map((p) => p.startIdx), [24, 28]);
  // At row 4 of five rows the group shifts up so the two rows fit.
  const low = placeGroup(items, 0, 4, 30, 5);
  assert.deepEqual(low.map((p) => p.rowIndex), [2, 4]);
});

test("a group too wide or too tall for the grid places nothing", () => {
  assert.equal(placeGroup([{ dayOffset: 0, rowOffset: 0, days: 5 }], 0, 0, 4, 4), null);
  assert.equal(placeGroup([{ dayOffset: 0, rowOffset: 0, days: 1 }, { dayOffset: 0, rowOffset: 2, days: 1 }], 0, 0, 4, 2), null);
  assert.equal(placeGroup([], 0, 0, 4, 4), null);
});

/* --- the Session clipboard holds a group ---------------------------------- */

test("a held Assignment group carries relative offsets and the thin link", () => {
  const tags = ["design"];
  const held = assignmentGroupCopy([
    {
      projectId: "p1", share: 60, name: "PDF export", tags, note: "n", days: 3,
      dayOffset: 0, rowOffset: 0,
      link: { workItemId: 1234, workItemType: "User Story", datesAssumed: true }
    },
    {
      projectId: "p2", share: 40, days: 2, dayOffset: 4, rowOffset: 2
    }
  ]);
  tags.push("later");
  assert.equal(held.kind, ASSIGNMENT_GROUP);
  assert.equal(clipboardKind(held), ASSIGNMENT_GROUP);
  assert.deepEqual(held.items[0], {
    projectId: "p1", share: 60, name: "PDF export", tags: ["design"], note: "n", days: 3,
    link: { workItemId: 1234, workItemType: "User Story" }, dayOffset: 0, rowOffset: 0
  });
  assert.deepEqual(held.items[1], {
    projectId: "p2", share: 40, name: "", tags: [], note: "", days: 2,
    link: null, dayOffset: 4, rowOffset: 2
  });
});

test("a held group pastes on the grid only, and its kind cannot paste as another", () => {
  const held = assignmentGroupCopy([{ projectId: "p1", share: 100, days: 2 }]);
  assert.equal(pasteIntent(held, GRID), ASSIGNMENT_GROUP);
  assert.equal(pasteIntent(held, RAIL), null);
  assert.equal(pasteIntent(held, PEOPLE), null);
  assert.equal(pasteIntent(held, null), null);
  assert.equal(pasteIntent(assignmentCopy({ projectId: "p1", days: 2 }), GRID), "assignment");
  assert.equal(pasteIntent(assignmentGroupCopy([{ projectId: "p1", days: 2 }]), RAIL), null);
  assert.equal(clipboardKind({ kind: "assignment-group" }), ASSIGNMENT_GROUP);
});

test("the rail and row-header tints stay off a held group", () => {
  const held = assignmentGroupCopy([{ projectId: "p1", share: 100, days: 2 }]);
  assert.equal(railRowTinted(held), false);
  assert.equal(rowHeaderTinted(held), false);
  assert.equal(railRowTinted(assignmentCopy({ projectId: "p1" })), false);
});

/* --- the bulk Delete notice ----------------------------------------------- */

test("a bulk Delete names the count the store answered with", () => {
  assert.equal(bulkDeletionNotice(1), "Deleted 1 Assignment");
  assert.equal(bulkDeletionNotice(3), "Deleted 3 Assignments");
  assert.equal(bulkDeletionNotice(0), "Deleted");
  assert.equal(bulkDeletionNotice(undefined), "Deleted");
});

/* --- the grid wiring and the written rules -------------------------------- */

test("Shift-click and Shift-drag draw the selection without changing plain drags", () => {
  assert.match(APP, /tl\.addEventListener\("pointerdown", onGridShiftPointerDown, true\);/);
  const shift = APP.match(/function onGridShiftPointerDown\(e\) \{[\s\S]*?\n\}/);
  assert.ok(shift, "the Shift pointerdown handler is defined");
  assert.match(shift[0], /if \(!e\.shiftKey\) return;/);
  assert.match(shift[0], /closest\("\.row"\)/);
  assert.match(shift[0], /el\("div", "box-select"\)/);
  assert.match(shift[0], /setSelection\(hits\)/);
  assert.match(shift[0], /toggleSelectedId\(block\.getAttribute\("data-assignment"\)\)/);
  // The plain block drag is still the one that moves a lone block; only a
  // selected block starts the group drag.
  assert.match(APP, /if \(selectedIds\.has\(a\.id\)\) \{ beginGroupDrag\(a, b, e\); return; \}/);
  assert.match(APP, /if \(selectedIds\.size > 0\) clearSelection\(\);\n\s+beginBodyDrag\(a, b, e\);/);
  // The edge drag and empty-row range draw stay in place.
  assert.match(APP, /function beginEdgeDrag\(/);
  assert.match(APP, /function beginRangeDraw\(/);
});

test("the keyboard and Escape rules are wired to the block and the chart", () => {
  assert.match(APP, /if \(e\.shiftKey\) \{ toggleSelectedId\(a\.id\); return; \}/);
  assert.match(APP, /document\.addEventListener\("keydown", onSelectionEscape\);/);
  const escape = APP.match(/function onSelectionEscape\(e\) \{[\s\S]*?\n\}/);
  assert.ok(escape, "the selection Escape handler is defined");
  assert.match(escape[0], /if \(root\.classList\.contains\("is-dragging"\)\) return;/);
  assert.match(escape[0], /clearSelection\(\);/);
  assert.match(escape[0], /e\.preventDefault\(\);/);
});

test("a group move writes through the one batch endpoint and keeps selection", () => {
  const drag = APP.match(/function beginGroupDrag\(a, block, e\) \{[\s\S]*?\n\}/);
  assert.ok(drag, "beginGroupDrag is defined");
  assert.match(drag[0], /clampGroupDelta\(entries, rawDay, rawRow, DAYS, gridPeople\.length\)/);
  assert.match(drag[0], /api\("POST", "\/api\/assignments\/batch", \{ updates: updates \}\)/);
  assert.match(drag[0], /archivedInSelection/);
  // A group move onto an archived Person is refused on the target row whatever
  // the row delta is, including a horizontal move on that same archived row.
  assert.match(drag[0], /if \(targetPerson\.archived\) \{/);
  assert.doesNotMatch(drag[0], /targetPerson\.archived && rowDelta !== 0/);
  assert.match(APP, /function destroySelection\(\) \{[\s\S]*?api\("POST", "\/api\/assignments\/batch", \{ destroy: ids \}\)/);
  assert.match(APP, /function pasteSelectionGroup\(row, dayIdx\) \{[\s\S]*?placeGroup\(copy\.items, dayIdx, rowIndex, DAYS, gridPeople\.length\)/);
  assert.match(APP, /api\("POST", "\/api\/assignments\/batch", \{ create: payloads \}\)/);
});

test("a held group previews every copy through the same placement rule the paste uses", () => {
  const preview = APP.match(/function updateGroupPastePreview\(row, dayIdx\) \{[\s\S]*?\n\}/);
  assert.ok(preview, "updateGroupPastePreview is defined");
  assert.match(preview[0], /placeGroup\(items, dayIdx, rowIndex, DAYS, gridPeople\.length\)/);
  assert.match(preview[0], /placePreview\(preview, targetPlacement\.rowEl, targetPlacement\.range, targetPlacement\.project,/);
  assert.match(preview[0], /targetPlacement\.item\.share \/ 100/);
  assert.match(preview[0], /stackBaseFor\(targetPlacement\.rowEl, targetPlacement\.range, targetPlacement\.project,/);
  assert.match(preview[0], /if \(!project \|\| !person \|\| !rowEl \|\| gridCreateRefusal\(person, project\)\)/);
  assert.match(preview[0], /clearGroupPastePreview\(\)/);
  assert.match(preview[0], /targetPlacement\.rowEl\.classList\.add\("is-drop"\)/);
  const clear = APP.match(/function clearGroupPastePreview\(\) \{[\s\S]*?\n\}/);
  assert.ok(clear, "clearGroupPastePreview is defined");
  assert.match(clear[0], /classList\.remove\("is-drop"\)/);
  assert.match(clear[0], /preview\.node\.remove\(\)/);
  assert.match(APP, /document\.documentElement\.addEventListener\("pointerleave", onClipboardPointerLeave\);/);
});

test("view changes, Undo and Redo clear the selection", () => {
  const undo = APP.match(/function undoPlan\(\) \{[\s\S]*?\n\}/);
  const redo = APP.match(/function redoPlan\(\) \{[\s\S]*?\n\}/);
  assert.match(undo[0], /clearSelection\(\);/);
  assert.match(redo[0], /clearSelection\(\);/);
  assert.match(APP, /function setShowArchived\(on\) \{\n\s+clearSelection\(\);/);
  assert.match(APP, /function setAssignmentsVisible\(on\) \{\n\s+clearSelection\(\);/);
  assert.match(APP, /filterInput\.addEventListener\("input", function \(\) \{\n\s+filterQuery = filterInput\.value;\n\s+clearSelection\(\);/);
  assert.match(APP, /function clearFilter\(\) \{\n\s+clearSelection\(\);/);
  assert.match(APP, /function setScope\(key, on\) \{\n\s+clearSelection\(\);/);
  assert.match(APP, /Hold the Marker where it sits on screen while the scale changes\.\n\s+clearSelection\(\);/);
  assert.match(APP, /var next = stepGridSpacing\(gridSpacing\[zoom\], delta\);\n\s+if \(next === null\) return;\n\s+clearSelection\(\);/);
});

test("the selection visuals share the single outline and stay distinct from hover, focus and archived", () => {
  const selected = STYLE.match(/\.blk\.is-selected,\s*\.blk\.is-multi-selected\s*\{([^}]*)\}/);
  assert.ok(selected, "the shared selected block rule is missing");
  assert.match(selected[1], /outline:\s*1px solid var\(--ink\)/);
  assert.match(selected[1], /outline-offset:\s*2px/);
  assert.equal(selected[1].includes("box-shadow"), false, "the selection must not add a halo");
  assert.equal(selected[1].includes("z-index"), false, "the selection must not elevate blocks");
  assert.equal(STYLE.includes(".blk.is-archived.is-multi-selected"), false,
    "archived selections must keep the archived dashed outline like single selection");
  const hover = STYLE.match(/\.blk:hover,\s*\.blk:focus-visible\s*\{([^}]*)\}/);
  assert.ok(hover, "the hover/focus rule is missing");
  assert.equal(hover[1].includes("outline"), false, "hover/focus must not draw the selection ring");
  const archived = STYLE.match(/\.blk\.is-archived\s*\{([^}]*)\}/);
  assert.ok(archived, "the archived block rule is missing");
  assert.match(archived[1], /outline:\s*1px dashed/);
  assert.ok(STYLE.indexOf(".blk.is-archived {") > STYLE.indexOf(".blk.is-selected,"),
    "the archived rule must follow the selection outline so both selection kinds draw it dashed");
  assert.match(STYLE, /\.box-select\s*\{[\s\S]*pointer-events:\s*none;/);
  assert.match(STYLE, /\.selection-pill\s*\{[\s\S]*position:\s*absolute;/);
  assert.match(STYLE, /\.selection-pill\[hidden\]\s*\{\s*display:\s*none;/);
});

test("the documents describe selection, its keys and its clearing", () => {
  const prose = FEATURES.replace(/\s+/g, " ");
  assert.match(prose, /## Selecting Assignments/);
  assert.match(prose, /Shift-click toggles an Assignment in or out of the selection/);
  assert.match(prose, /thin solid one-pixel ink outline/);
  assert.match(prose, /whole group stops at the edge/);
  assert.match(prose, /Deleted 3 Assignments/);
  assert.match(prose, /Copied 3 Assignments/);
  assert.match(prose, /Pasted 3 Assignments/);
  assert.match(prose, /archived Assignments are skipped/);
  assert.match(prose, /`Shift\+Space` or `Shift\+Enter`/);
  assert.match(prose, /Clears the Assignment selection/);
  assert.match(GLOSSARY, /\*\*Assignment selection\*\*:/);
});
