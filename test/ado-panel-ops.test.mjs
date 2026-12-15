/*
 * The operations panel's list, and the two presses that act on it.
 *
 * The panel used to explain itself in two paragraphs and offer one blunt press.
 * It now holds three things: the import, `Sync all` with the instant the whole
 * plan last synced, and a list of every linked record grouped under its Project,
 * each row carrying its own two-way `Sync`. What is checked here is that shape,
 * read out of the rules the browser is handed and out of the script: the
 * grouping and its order, the row's id as the very link the dialogs build, the
 * count line's singular, plural and conflict figure, the age line, that a row's
 * conflict is asked in that row with both values and no default, that an
 * archived record's row offers the unlink alone and a gone item's row the same,
 * that opening the panel reaches Azure DevOps not at all, that the two
 * paragraphs are gone and their content lives on the presses' titles, and that
 * the presses cannot wrap away from what they press.
 *
 * What this cannot do is draw it or measure it. That the presses really share
 * one line at a viewport is a layout fact, checked in the running app - a
 * source rule here only holds the stylesheet to the mechanism (no wrapping, an
 * ellipsis instead of a push) that makes it possible.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  UNLINK_TIP,
  linkGroups,
  linkedCountLine,
  syncAgeLine
} from "../public/lib/ado.mjs";

const APP = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const STYLE = readFileSync(new URL("../public/style.css", import.meta.url), "utf8");

// One span of the script, from its opening marker to the marker that follows.
function sourceFrom(startMarker, endMarker) {
  const start = APP.indexOf(startMarker);
  assert.ok(start >= 0, startMarker + " is not in the script");
  const end = APP.indexOf(endMarker, start);
  assert.ok(end > start, endMarker + " does not follow " + startMarker);
  return APP.slice(start, end);
}

const OPERATIONS = sourceFrom("function openAdoOperationsPanel(", "\n/* --- the bar's ADO button");
const ROW = sourceFrom("  function linkBlock(row) {", "  function rowSyncPress(row) {");
const CONFLICT = sourceFrom("  function conflictBlock(conflict) {", "  function answerConflict(");
const LINK_NODE = sourceFrom("function adoLinkAnchor(", "function adoUnlinkButton(");

/* --- the pure rules: what is linked, and where each record sits ----------- */

// A plan with one Project linked and one not, its Assignments in the plan's own
// order, one of them archived, one unlinked and one whose Project is not on the
// plan at all.
function linkedPlan() {
  return {
    projects: [
      { id: "atlas", name: "Atlas" },
      { id: "borealis", name: "Borealis" },
      { id: "quiet", name: "Quiet" }
    ],
    adoBaselines: {
      "11": { rev: 3, workItemType: "User Story", values: { title: "x" } },
      "12": { rev: 1, workItemType: "Feature", values: { title: "y" } },
      "13": { rev: 2, workItemType: "Bug", values: { title: "z" } },
      "14": { rev: 1, workItemType: "Task", values: { title: "w" } }
    },
    assignments: [
      {
        id: "a-atlas-anna",
        projectId: "atlas",
        name: "Sign in with the company SSO provider",
        link: { workItemId: 11, workItemType: "User Story", datesAssumed: false }
      },
      { id: "a-atlas-unlinked", projectId: "atlas", name: "Typed onto the grid" },
      {
        id: "a-atlas-old",
        projectId: "atlas",
        name: "Last year's work",
        archived: true,
        link: { workItemId: 12, workItemType: "Feature", datesAssumed: true }
      },
      {
        id: "a-borealis-ben",
        projectId: "borealis",
        name: "",
        link: { workItemId: 13, workItemType: "Bug", datesAssumed: false }
      },
      {
        id: "a-orphan",
        projectId: "departed",
        name: "Orphan",
        link: { workItemId: 14, workItemType: "Task", datesAssumed: false }
      }
    ]
  };
}

test("the list groups by Project, in the plan's own order, and only where a link sits", () => {
  const plan = linkedPlan();
  plan.projects[0].link = { workItemId: 9, workItemType: "Epic", datesAssumed: false };
  plan.adoBaselines["9"] = { rev: 2, workItemType: "Epic", values: { title: "Atlas" } };
  const groups = linkGroups(plan);
  // The Projects as the plan lists them, and only those that hold a link: the
  // quiet one has nothing to show and gets no heading.
  assert.deepEqual(groups.map((group) => group.project), ["Atlas", "Borealis"]);
  // Inside a group the Project's own record comes first, then its Assignments in
  // the plan's order - the unlinked one is not a row at all.
  assert.deepEqual(groups[0].rows.map((row) => row.recordId), ["atlas", "a-atlas-anna", "a-atlas-old"]);
  assert.deepEqual(groups[0].rows.map((row) => row.kind), ["project", "assignment", "assignment"]);
  // An archived record is still listed, because a link on it still needs a way
  // off it, and it says so.
  assert.deepEqual(groups[0].rows.map((row) => row.archived), [false, false, true]);
  // An Assignment whose Project is not on the plan has no group to sit in.
  assert.deepEqual(groups[1].rows.map((row) => row.recordId), ["a-borealis-ben"]);
});

test("the list groups by work item inside each Project, one row for several linked Assignments", () => {
  const plan = {
    projects: [{ id: "atlas", name: "Atlas" }],
    people: [{ id: "anna", name: "Anna Meier" }, { id: "ben", name: "Ben Falk" }],
    adoBaselines: {
      "11": { rev: 3, workItemType: "User Story", values: { title: "Shared" } },
      "12": { rev: 1, workItemType: "Feature", values: { title: "Single" } }
    },
    assignments: [
      { id: "a-one", projectId: "atlas", personId: "anna", name: "Shared",
        link: { workItemId: 11, workItemType: "User Story", datesAssumed: false } },
      { id: "a-two", projectId: "atlas", personId: "ben", name: "Shared",
        link: { workItemId: 11, workItemType: "User Story", datesAssumed: false } },
      { id: "a-old", projectId: "atlas", personId: "anna", name: "Single", archived: true,
        link: { workItemId: 12, workItemType: "Feature", datesAssumed: true } }
    ]
  };
  const groups = linkGroups(plan);
  assert.deepEqual(groups[0].rows.map((row) => row.workItemId), [11, 12]);
  const shared = groups[0].rows[0];
  assert.equal(shared.kind, "");
  assert.equal(shared.recordId, "");
  assert.equal(shared.records.length, 2);
  assert.deepEqual(shared.records.map((record) => record.recordId), ["a-one", "a-two"]);
  assert.deepEqual(shared.records.map((record) => record.person), ["Anna Meier", "Ben Falk"]);
  // A single-record work item keeps the record's own fields mirrored on the row.
  const single = groups[0].rows[1];
  assert.equal(single.kind, "assignment");
  assert.equal(single.recordId, "a-old");
  assert.equal(single.records.length, 1);
  assert.equal(single.archived, true);
});

test("a row carries the item's identity and never its baseline", () => {
  const rows = linkGroups(linkedPlan())[0].rows;
  // The name is the record's own, empty when it has none: the panel says "an
  // unnamed Assignment" rather than storing a word in the rule.
  assert.equal(rows[0].recordId, "a-atlas-anna");
  assert.equal(rows[0].name, "Sign in with the company SSO provider");
  assert.equal(rows[1].name, "Last year's work");
  // What the row's link holds: the item, the revision and the type the hover
  // title reads - and not the agreed values, which are the sync's business.
  assert.deepEqual(Object.keys(rows[0].link).sort(), ["datesAssumed", "rev", "workItemId", "workItemType"]);
  assert.equal(rows[0].link.workItemId, 11);
  assert.equal(rows[0].link.rev, 3);
  assert.equal(rows[1].link.datesAssumed, true);
});

test("the count line reads singular, plural, and only mentions a conflict a run found", () => {
  assert.equal(linkedCountLine(7, 0), "7 linked items");
  assert.equal(linkedCountLine(1, 0), "1 linked item");
  assert.equal(linkedCountLine(0, 0), "0 linked items");
  assert.equal(linkedCountLine(7, 1), "7 linked items, 1 with a conflict");
  assert.equal(linkedCountLine(3, 2), "3 linked items, 2 with a conflict");
  assert.equal(linkedCountLine(1, 1), "1 linked item, 1 with a conflict");
  // When several Assignments share or follow the work items, the Assignment
  // count is named too - and omitted when one Assignment per item already is it.
  assert.equal(linkedCountLine(4, 0, 4), "4 linked items");
  assert.equal(linkedCountLine(4, 1, 6), "4 linked items (6 Assignments), 1 with a conflict");
  assert.equal(linkedCountLine(1, 0, 2), "1 linked item (2 Assignments)");
  assert.equal(linkedCountLine(1, 1, 2), "1 linked item (2 Assignments), 1 with a conflict");
});

test("the age line is the instant read as an age, and says so when there is none", () => {
  const now = Date.parse("2026-11-29T12:00:00.000Z");
  const ago = (ms) => new Date(now - ms).toISOString();
  assert.equal(syncAgeLine("", now), "Last full sync: never");
  assert.equal(syncAgeLine(undefined, now), "Last full sync: never");
  assert.equal(syncAgeLine("not an instant", now), "Last full sync: never");
  assert.equal(syncAgeLine(ago(20000), now), "Last full sync: just now");
  assert.equal(syncAgeLine(ago(60000), now), "Last full sync: 1 minute ago");
  assert.equal(syncAgeLine(ago(12 * 60000), now), "Last full sync: 12 minutes ago");
  assert.equal(syncAgeLine(ago(3600000), now), "Last full sync: 1 hour ago");
  assert.equal(syncAgeLine(ago(5 * 3600000), now), "Last full sync: 5 hours ago");
  assert.equal(syncAgeLine(ago(25 * 3600000), now), "Last full sync: 1 day ago");
  assert.equal(syncAgeLine(ago(3 * 86400000), now), "Last full sync: 3 days ago");
});

/* --- the three sections --------------------------------------------------- */

test("`Sync all` is the press, with the instant it moves beside it", () => {
  assert.match(OPERATIONS, /button\("btn-ghost", "Sync all", function \(\) \{ runSync\(\{\}\); \}\)/);
  assert.match(OPERATIONS, /formRow\("Sync all", syncRow, ADO_SYNC_TIP\)/);
  // The instant is the plan's, read as an age by the rule, and only a whole-plan
  // run writes it: a row's sync never touches this line.
  assert.match(OPERATIONS, /lastSyncLine\.textContent = syncAgeLine\(linkState\.at, Date\.now\(\)\);/);
  assert.doesNotMatch(OPERATIONS, /lastSyncLine[^\n]*result\.(at|line)/);
  // It sits on the press's own line, so it can never be read as a claim about the
  // rows below it.
  assert.match(OPERATIONS, /syncRow\.appendChild\(lastSyncLine\);/);
});

test("every row carries the same two-way sync, restricted to its own item", () => {
  // One implementation with a filter: the row's press posts the route's own
  // apply with the one work item named, never a second diff.
  assert.match(OPERATIONS,
    /runSync\(\{ apply: true, workItemIds: \[Number\(row\.workItemId\)\] \}\);/);
  assert.match(OPERATIONS, /if \(ids\) body\.workItemIds = ids;/);
  // Nothing that is not the whole plan may move the plan's instant.
  assert.match(OPERATIONS, /if \(!apply && !ids\) \{/);
});

test("the list is drawn from the plan, so opening the panel reaches ADO not at all", () => {
  // The one request the list makes is the local one; the two presses are the
  // only things here that call Azure DevOps, and both are behind a press.
  assert.match(OPERATIONS, /api\("GET", "\/api\/ado\/links"\)/);
  assert.equal((OPERATIONS.match(/api\("POST", "\/api\/ado\/sync"/g) || []).length, 1,
    "the sync is posted from one place only");
  assert.equal((OPERATIONS.match(/api\("POST", "\/api\/ado\/import"/g) || []).length, 1);
  // Opening reads the list and nothing else.
  assert.match(OPERATIONS, /loadLinks\(\);\n\n  \/\/ Enter is the Import press/);
  // A refused or absent connection does not stop the list being drawn: it is the
  // presses that carry the reason.
  assert.match(OPERATIONS, /press\.setAttribute\("aria-disabled", state\.enabled \? "false" : "true"\);/);
  assert.match(OPERATIONS, /press\.title = state\.enabled \? ADO_ROW_SYNC_TIP : state\.title;/);
});

test("the count line above the list is the rule's sentence, drawn from the rows", () => {
  assert.match(OPERATIONS, /linksCountLine\.textContent = linkedCountLine\(rows\.length, conflicted, assignmentCount\);/);
  assert.match(OPERATIONS, /var conflicted = rows\.filter\(function \(row\) \{ return conflictsOn\(row\)\.length > 0; \}\)\.length;/);
  assert.match(OPERATIONS, /row\.records \|\| \[\]\)\.filter\(function \(record\) \{ return record\.kind === "assignment"; \}\)\.length/);
  // The groups are the server's answer, in the order it read them, headed by the
  // Project's own name.
  assert.match(OPERATIONS, /\(linkState\.groups \|\| \[\]\)\.forEach\(function \(group\) \{/);
  assert.match(OPERATIONS, /head\.textContent = group\.project \|\| "No Project";/);
  assert.match(OPERATIONS, /\(group\.rows \|\| \[\]\)\.forEach\(function \(row\) \{ linksList\.appendChild\(linkBlock\(row\)\); \}\);/);
});

test("a row's id is the dialogs' own link, built by the one shared rule", () => {
  // The type and the id are the rule's, and the anchor is the dialogs' builder:
  // two places cannot disagree about a URL because there is one of it.
  assert.match(OPERATIONS, /head\.appendChild\(adoItemNode\(row\.link\)\);/);
  assert.doesNotMatch(OPERATIONS, /\.href =/);
  assert.doesNotMatch(OPERATIONS, /_workitems/);
  assert.match(LINK_NODE, /var row = linkRow\(link, adoState && adoState\.mapping, sharedCount\);/);
  assert.match(LINK_NODE, /function adoItemNode\(link, sharedCount\) \{/);
  assert.match(LINK_NODE, /node\.appendChild\(adoLinkAnchor\(link, sharedCount\)\);/);
  // The record's name is on the right of the arrow, and an unnamed Assignment
  // says so rather than reading as a blank.
  assert.match(OPERATIONS, /arrow\.textContent = "\\u2192";/);
  assert.match(OPERATIONS, /name\.textContent = row\.name \|\| "an unnamed Assignment";/);
});

/* --- the presses' behaviour ---------------------------------------------- */

test("a conflict is asked in its own row, with both values and no default", () => {
  // The box is drawn where the record is, not collected into a shared list.
  assert.match(OPERATIONS,
    /\(\(state && state\.conflicts\) \|\| \[\]\)\.forEach\(function \(conflict\) \{\s*block\.appendChild\(conflictBlock\(conflict\)\);/);
  assert.match(CONFLICT, /question\.textContent = syncConflictQuestion\(conflict\);/);
  // Both answers are presses, and neither is chosen until a person chooses:
  // there is no default and nothing is answered for anybody.
  assert.match(CONFLICT, /\[\["pact", "Take PACT's"\], \["ado", "Take ADO's"\]\]\.forEach/);
  assert.match(CONFLICT, /var chosen = syncAnswers\[key\] \|\| "";/);
  assert.doesNotMatch(CONFLICT, /syncAnswers\[key\] = "pact"|syncAnswers\[key\] = "ado"/);
  // A row run asks afresh: the answers travel with it, and only where the
  // conflict is still there do they apply.
  assert.match(OPERATIONS, /var body = apply \? \{ apply: true, resolutions: syncAnswers \} : \{\};/);
});

test("an archived record offers `Unlink` alone, and a gone item is flagged with it", () => {
  assert.match(ROW, /if \(row\.archived\) head\.appendChild\(linkFlag\("Archived"\)\);/);
  assert.match(ROW, /if \(state && state\.gone\) head\.appendChild\(linkFlag\("Gone"\)\);/);
  // Neither carries the row's sync: an archived record's work is history, and a
  // gone item could only answer 404 again.
  assert.match(ROW,
    /if \(!record\.archived && !\(state && state\.gone\)\) presses\.appendChild\(rowSyncPress\(row\)\);/);
  assert.match(ROW,
    /var active = \(row\.records \|\| \[\]\)\.some\(function \(record\) \{ return !record\.archived; \}\);/);
  assert.match(ROW,
    /if \(active && !\(state && state\.gone\)\) presses\.appendChild\(rowSyncPress\(row\)\);/);
  // The word and the title are the dialogs' own, so one action has one name.
  assert.match(OPERATIONS, /var press = button\("btn-ghost ado__unlink", "Unlink", function \(\) \{ unlinkRow\(record\); \}\);/);
  assert.match(OPERATIONS, /press\.setAttribute\("title", UNLINK_TIP\);/);
  assert.match(UNLINK_TIP, /^Unlink this record from its Azure DevOps work item/);
  // The unlink is a plan write that calls nothing, and the row comes off the
  // server's next answer rather than a redraw.
  assert.match(OPERATIONS, /return api\("POST", "\/api\/ado\/unlink", \{ place: row\.kind, id: row\.recordId \}\)/);
  assert.match(OPERATIONS, /return refresh\(\{ keepPanel: true \}\)\.then\(loadLinks\);/);
});

test("a work item with several linked Assignments draws one row with shared findings and per-record Unlink", () => {
  // One work-item row, one shared set of lines/conflicts, one Sync, and an
  // indented record line per Assignment carrying its own flags and Unlink.
  assert.match(OPERATIONS, /var records = row\.records \|\| \[\];/);
  assert.match(OPERATIONS, /var single = records\.length <= 1;/);
  assert.match(OPERATIONS, /head\.appendChild\(adoItemNode\(row\.link\)\);/);
  assert.match(OPERATIONS, /count\.textContent = records\.length \+ " Assignments";/);
  assert.match(OPERATIONS, /lines\.appendChild\(recordLine\(record, state\)\);/);
  assert.match(OPERATIONS, /function recordLine\(record, state\) \{/);
  assert.match(OPERATIONS, /record\.person/);
  assert.match(OPERATIONS, /line\.appendChild\(rowUnlinkPress\(record\)\);/);
  // Shared findings are keyed by work item, so one diff/conflict box is drawn
  // once for the whole item rather than once per record.
  assert.match(OPERATIONS, /function stateOf\(workItemId\) \{/);
  assert.match(OPERATIONS, /var state = stateOf\(item\.workItemId\);/);
  assert.match(OPERATIONS, /var state = rowState\[itemKey\(row\.workItemId\)\];/);
  assert.match(OPERATIONS, /stateOf\(conflict\.workItemId\)\.conflicts\.push\(conflict\);/);
  // A conflict answer is keyed by the work item and field, as before.
  assert.match(OPERATIONS, /return conflict\.workItemId \+ "\." \+ conflict\.field;/);
});

/* --- the prose that left -------------------------------------------------- */

test("the two paragraphs are gone, and the presses carry what they said", () => {
  // No explanation stays on screen: the panel is three sections and the words
  // that matter are on the controls.
  assert.doesNotMatch(OPERATIONS, /panel__sub/);
  assert.doesNotMatch(OPERATIONS, /One work item at a time/);
  assert.doesNotMatch(OPERATIONS, /Nothing is written until Apply/);
  // The import's title says one item per press and that no child comes with it.
  assert.match(OPERATIONS, /formRow\("Import", importRow, ADO_IMPORT_TIP\)/);
  assert.match(APP, /One work item at a time; its children are not imported\./);
  // `Sync all`'s title says what is compared, against what, and when anything is
  // written - the existing wording, extended by what the paragraph carried.
  assert.match(APP, /compares its title with the shared baseline an/);
  assert.match(APP, /dates and iteration are never compared or written\. A title only one side moved is/);
  assert.match(APP, /sides moved is a conflict, and you choose\. Nothing is written/);
  // The rules those titles come from are the panel's own, not a second copy.
  assert.match(APP, /var ADO_IMPORT_TIP = ADO_WORK_ITEM_SHAPES \+/);
  assert.match(APP, /var ADO_SYNC_TIP = /);
  assert.match(APP, /var ADO_ROW_SYNC_TIP = /);
});

test("the panel's own subtitle stays: it says what the panel is and where the connection lives", () => {
  assert.match(OPERATIONS,
    /"Import one work item by its id or the link to it, or sync every linked item's title\. " \+\s*"The connection these use is set up in the Azure DevOps settings, under Options\."/);
});

/* --- the one line rule ---------------------------------------------------- */

/*
 * The owner's rule: no press may wrap away from what it presses, at a normal
 * viewport. The numbers are measured in the running app; what can be held here
 * is the mechanism - nothing wraps, the name truncates, the presses never shrink
 * - and the panel's own width, which is as far as one line needs and no further.
 */
test("nothing in the panel wraps a press away from what it presses", () => {
  const panel = /\.panel--ado-ops \{([^}]*)\}/.exec(STYLE);
  assert.ok(panel, "the operations panel has no width of its own");
  assert.match(panel[1], /width: 34rem/);

  const row = /\.ado__import-row \{([^}]*)\}/.exec(STYLE);
  assert.ok(row, "the import row has no rule");
  assert.match(row[1], /flex-wrap: nowrap/);

  const head = /\.ado__links-head \{([^}]*)\}/.exec(STYLE);
  assert.ok(head, "a row's first line has no rule");
  assert.match(head[1], /flex-wrap: nowrap/);
  assert.match(head[1], /min-width: 0/);

  // The name is the one part that gives way, and it says so with an ellipsis.
  const name = /\.ado__links-name \{([^}]*)\}/.exec(STYLE);
  assert.ok(name, "the record's name has no rule");
  assert.match(name[1], /min-width: 0/);
  assert.match(name[1], /text-overflow: ellipsis/);
  assert.match(name[1], /white-space: nowrap/);

  // The presses are one group: they neither wrap among themselves nor shrink.
  const presses = /\.ado__links-presses \{([^}]*)\}/.exec(STYLE);
  assert.ok(presses, "a row's presses have no rule");
  assert.match(presses[1], /white-space: nowrap/);
  assert.match(presses[1], /flex: none/);

  // And the last-sync line stays on its press's line rather than dropping below.
  const when = /\.ado__when \{([^}]*)\}/.exec(STYLE);
  assert.ok(when, "the last-sync line has no rule");
  assert.match(when[1], /white-space: nowrap/);
});

test("the list scrolls inside its own section rather than growing the panel", () => {
  const list = /\.ado__links-list \{([^}]*)\}/.exec(STYLE);
  assert.ok(list, "the list has no rule");
  assert.match(list[1], /max-height:/);
  assert.match(list[1], /overflow-y: auto/);
});
