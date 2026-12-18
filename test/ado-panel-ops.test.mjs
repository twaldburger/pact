/*
 * The operations panel's linked-items section: a disclosure below Import and
 * `Sync all` that opens collapsed on every fresh panel open, and inside its
 * bounded scroll a tree of aligned rows - one expandable Project root row, its
 * linked work items beneath it, and a multi-Assignment work item's Assignment
 * rows one step deeper. Every row carries one overflow actions menu whose items
 * act on that row alone or on the row and everything underneath it.
 *
 * What is checked here is the shape the browser is handed: the summary's
 * wording and terse badges, the tree's rows, default collapse, findings
 * expanding ancestors, the menu's exact labels, scopes, titles and withheld
 * states, the sync id sets, the batch unlink, and that the list is still read
 * from the plan without an Azure DevOps call. Layout, alignment and interaction
 * are measured in the running app by ado-links-measured.test.mjs and
 * panel-drawer-measured.test.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  UNLINK_TIP,
  linkGroups,
  linkedAssignmentNote,
  linkedBadges,
  linkedHeadline,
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
const STATE = sourceFrom('  var linkState = { at: "", groups: [] };', "  function drawLinks() {");
const DRAW = sourceFrom("  function drawLinks() {", "  function rowStateOf(row) {");
const TREE = sourceFrom("  function rowStateOf(row) {", "  /* The row actions menu:");
const MENU = sourceFrom("  /* The row actions menu:", "  // One unlink from the list");
const UNLINK = sourceFrom("  // One unlink from the list", "  function drawSyncButton() {");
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

test("the summary reads the work item count, the Assignment note and the terse badges", () => {
  assert.equal(linkedHeadline(7), "Linked items (7)");
  assert.equal(linkedHeadline(1), "Linked items (1)");
  assert.equal(linkedHeadline(0), "Linked items (0)");
  // The Assignment count is named only when several share or follow the items.
  assert.equal(linkedAssignmentNote(7, 8), "8 Assignments");
  assert.equal(linkedAssignmentNote(1, 2), "2 Assignments");
  assert.equal(linkedAssignmentNote(4, 4), "");
  assert.equal(linkedAssignmentNote(4, 3), "");
  assert.equal(linkedAssignmentNote(0, 0), "");
  // Terse badges, absent when there is nothing of that kind; a conflict reads
  // singular or plural and the others stay invariant.
  assert.deepEqual(linkedBadges(0, 0, 0), []);
  assert.deepEqual(linkedBadges(1, 0, 0), [{ key: "conflict", text: "1 conflict" }]);
  assert.deepEqual(linkedBadges(2, 0, 0), [{ key: "conflict", text: "2 conflicts" }]);
  assert.deepEqual(linkedBadges(1, 1, 1), [
    { key: "conflict", text: "1 conflict" },
    { key: "gone", text: "1 gone" },
    { key: "archived", text: "1 archived" }
  ]);
  assert.deepEqual(linkedBadges(0, 2, 3), [
    { key: "gone", text: "2 gone" },
    { key: "archived", text: "3 archived" }
  ]);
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
  assert.match(DRAW, /lastSyncLine\.textContent = syncAgeLine\(linkState\.at, Date\.now\(\)\);/);
  assert.doesNotMatch(OPERATIONS, /lastSyncLine[^\n]*result\.(at|line)/);
  // It sits on the press's own line, so it can never be read as a claim about the
  // rows below it.
  assert.match(OPERATIONS, /syncRow\.appendChild\(lastSyncLine\);/);
});

test("the list is drawn from the plan, so opening the panel reaches ADO not at all", () => {
  // The one request the list makes is the local one; the two presses are the
  // only things here that call Azure DevOps, and both are behind a press.
  assert.match(OPERATIONS, /api\("GET", "\/api\/ado\/links"\)/);
  assert.equal((OPERATIONS.match(/api\("POST", "\/api\/ado\/sync"/g) || []).length, 1,
    "the sync is posted from one place only");
  assert.equal((OPERATIONS.match(/api\("POST", "\/api\/ado\/import"/g) || []).length, 1);
  // Opening reads the list and nothing else; expanding a Project or a row
  // redraws from that same local state and makes no call.
  assert.match(OPERATIONS, /loadLinks\(\);\n\n  \/\/ Enter is the Import press/);
  assert.doesNotMatch(TREE, /api\(/);
  assert.doesNotMatch(STATE, /api\("POST"/);
  // A refused or absent connection does not stop the list being drawn: it is
  // the menu's Sync item that carries the reason.
  assert.match(MENU, /var connection = currentAdoOperationState\(\);/);
  assert.match(MENU, /var connectTitle = connection\.title;/);
  assert.match(OPERATIONS, /syncButton\.setAttribute\("aria-disabled", state\.enabled \? "false" : "true"\);/);
});

/* --- the disclosure ------------------------------------------------------- */

test("the linked-items section is a disclosure, collapsed on every fresh open", () => {
  assert.match(OPERATIONS, /var linksExpanded = false;/);
  assert.match(OPERATIONS, /var linksToggle = el\("button", "ado__links-toggle"\);/);
  assert.match(OPERATIONS, /linksToggle\.id = "ado-links-toggle";/);
  assert.match(OPERATIONS, /linksToggle\.setAttribute\("aria-controls", "ado-link-list"\);/);
  assert.match(OPERATIONS, /linksToggle\.setAttribute\("aria-expanded", "false"\);/);
  assert.match(OPERATIONS, /var linksBody = el\("div", "ado__links-body"\);\s*linksBody\.hidden = true;/);
  assert.match(OPERATIONS, /linksToggle\.addEventListener\("click", function \(\) \{ setLinksExpanded\(!linksExpanded\); \}\);/);
  // The toggle updates the state and the body without redrawing the rows.
  assert.match(STATE, /linksExpanded = open === true;/);
  assert.match(STATE, /linksToggle\.setAttribute\("aria-expanded", linksExpanded \? "true" : "false"\);/);
  assert.match(STATE, /linksBody\.hidden = !linksExpanded;/);
  // The chevron is decorative and turns with the state in CSS.
  assert.match(OPERATIONS, /var linksChevron = el\("span", "ado__links-chevron"\);/);
  assert.match(OPERATIONS, /linksChevron\.setAttribute\("aria-hidden", "true"\);/);
  assert.match(STYLE, /\.ado__links-toggle\[aria-expanded="true"\] \.ado__links-chevron \{ transform: rotate\(90deg\); \}/);
  // Opening the panel never expands the section by itself: only the toggle and
  // a run finding trouble move it.
  assert.equal((OPERATIONS.match(/setLinksExpanded\(/g) || []).length, 3,
    "setLinksExpanded is the declaration, the toggle click and expandForRunFindings only");
  assert.match(STATE, /if \(foundRows\.length === 0\) return;\s*setLinksExpanded\(true\);/);
});

test("the summary names the count, the quiet Assignment note and the terse badges", () => {
  assert.match(OPERATIONS, /var linksSummary = el\("span", "ado__links-summary"\);\s*linksSummary\.id = "ado-link-count";/);
  assert.match(OPERATIONS, /var linksQuiet = el\("span", "ado__links-quiet"\);\s*linksQuiet\.hidden = true;/);
  assert.match(OPERATIONS, /var linksBadges = el\("span", "ado__links-badges"\);/);
  assert.match(DRAW, /linksSummary\.textContent = linkedHeadline\(rows\.length\);/);
  assert.match(DRAW, /linksQuiet\.textContent = linkedAssignmentNote\(rows\.length, assignmentCountAll\);/);
  assert.match(DRAW, /linksQuiet\.hidden = linksQuiet\.textContent === "";/);
  // The badge counts come from the rows and the session's own findings.
  assert.match(DRAW, /var conflicted = rows\.filter\(function \(row\) \{ return conflictsOn\(row\)\.length > 0; \}\)\.length;/);
  assert.match(DRAW, /var gone = rows\.filter\(function \(row\) \{/);
  assert.match(DRAW, /var archived = rows\.reduce\(function \(sum, row\) \{/);
  assert.match(DRAW, /var assignmentCountAll = rows\.reduce\(function \(sum, row\) \{/);
  assert.match(DRAW, /linkedBadges\(conflicted, gone, archived\)\.forEach\(function \(badge\) \{/);
  assert.match(DRAW, /linksBadges\.appendChild\(linkBadge\(badge\)\);/);
  // Badges are outside the body, so collapsing again keeps them visible.
  assert.match(OPERATIONS, /linksToggle\.appendChild\(linksBadges\);/);
  assert.match(OPERATIONS, /linksBlock\.appendChild\(linksToggle\);\s*var linksBody = el\("div", "ado__links-body"\);/);
  assert.match(DRAW, /node\.classList\.add\("ado__links-badge"\);/);
  assert.match(DRAW, /node\.classList\.add\("is-conflict"\);/);
  // The badges are right-aligned, terse and bordered; a conflict is marked in ink.
  const badges = /\.ado__links-badges \{([^}]*)\}/.exec(STYLE);
  assert.ok(badges, ".ado__links-badges has no rule");
  assert.match(badges[1], /margin-left: auto/);
  const badgeRule = /\.ado__links-badge \{([^}]*)\}/.exec(STYLE);
  assert.ok(badgeRule, ".ado__links-badge has no rule");
  assert.match(badgeRule[1], /border: 1px solid var\(--rule\)/);
  const conflictBadge = /\.ado__links-badge\.is-conflict \{([^}]*)\}/.exec(STYLE);
  assert.ok(conflictBadge, ".ado__links-badge.is-conflict has no rule");
  assert.match(conflictBadge[1], /color: var\(--ink\)/);
});

test("the empty state keeps its sentence inside the disclosure", () => {
  assert.match(DRAW, /if \(rows\.length === 0\) \{/);
  assert.match(DRAW, /var empty = el\("p", "ado__links-empty"\);/);
  assert.match(DRAW, /empty\.textContent = "No record carries a link yet: an import is what records one\.";/);
  assert.match(DRAW, /linksList\.appendChild\(empty\);/);
  assert.match(DRAW, /linksList\.appendChild\(linksTree\(\)\);/);
});

test("a run that finds a conflict or a gone item expands the section and the finding's ancestors", () => {
  assert.match(STATE, /function expandForRunFindings\(workItemIds\) \{/);
  assert.match(STATE, /var foundRows = rowsCoveredBy\(workItemIds\)\.filter\(function \(row\) \{/);
  assert.match(STATE, /\(\(state\.conflicts && state\.conflicts\.length > 0\) \|\| state\.gone\)/);
  // The section opens, every finding's Project opens, and a multi-Assignment
  // work item opens so the finding's Assignment rows are visible too.
  assert.match(STATE, /setLinksExpanded\(true\);\s*\(linkState\.groups \|\| \[\]\)\.forEach\(function \(group\) \{/);
  assert.match(STATE, /projectOpen\[projectKey\(group\)\] = true;/);
  assert.match(STATE, /if \(\(row\.records \|\| \[\]\)\.length > 1\) itemOpen\[rowKey\(group, row\)\] = true;/);
  // Both kinds of run - `Sync all`'s reading and a row's press - land here
  // through the one adoptResults step.
  assert.match(OPERATIONS, /adoptResults\(result, ids\);\s*expandForRunFindings\(ids\);/);
  // Neither drawLinks nor loadLinks sets the open state from findings; a quiet
  // panel open leaves the section and every Project collapsed.
  assert.doesNotMatch(DRAW, /setLinksExpanded\(/);
  assert.doesNotMatch(OPERATIONS, /loadLinks\(\)[^;]*setLinksExpanded/);
});

/* --- the tree ------------------------------------------------------------- */

test("the old grouped table, its header, Project headings and arrows are gone", () => {
  for (const stale of ["ado__links-table", "ado__links-cols", "ado__links-project",
    "ado__links-recordcell", "ado__links-kind", "ado__links-cont", "ado__links-muted",
    "linksTable", "linkItemRow", "linkGroupHead", "linkRecordRow", "linkContinuationCell"]) {
    assert.equal(APP.includes(stale), false, "stale tree code " + stale + " is still in the script");
    assert.equal(STYLE.includes("." + stale), false, "stale tree CSS ." + stale + " is still in the stylesheet");
  }
  assert.doesNotMatch(TREE, /\\u21b3|↳/);
  assert.doesNotMatch(TREE, /"Project"/);
  assert.doesNotMatch(TREE, /Work item.*Record \/ Assignment.*Person.*Flags.*Actions/);
});

test("the tree is one expandable Project root row per group, with no PROJECT label", () => {
  assert.match(STATE, /function projectKey\(group\) \{/);
  assert.match(STATE, /function projectRootOf\(group\) \{/);
  assert.match(STATE, /function childRowsOf\(group\) \{/);
  assert.match(TREE, /function projectNode\(group\) \{[\s\S]*var root = projectRootOf\(group\);[\s\S]*var childRows = childRowsOf\(group\);[\s\S]*var open = projectIsOpen\(group\);/);
  // Disclosure button with aria-expanded and the shared triangle, and the
  // Project's linked work item or the quiet `not linked` root.
  assert.match(TREE, /function rowDisclosure\(expanded, title, onToggle\) \{[\s\S]*press\.setAttribute\("aria-expanded", expanded \? "true" : "false"\);[\s\S]*var triangle = el\("span", "ado__links-chevron"\);/);
  assert.match(TREE, /linkCell\.appendChild\(root \? adoItemNode\(root\.link, \(root\.records \|\| \[\]\)\.length - 1\) : adoItemNode\(null\)\);/);
  // The Project name, quiet child count and row menu.
  assert.match(TREE, /label\.appendChild\(nameNode\(group\.project \|\| "No Project", group\.project \|\| "No Project"\)\);/);
  assert.match(TREE, /count\.textContent = childRows\.length \+ \(childRows\.length === 1 \? " work item" : " work items"\);/);
  assert.match(TREE, /actions\.appendChild\(rowMenuButton\("project", group, root, null, group\.project \|\| "No Project"\)\);/);
  // The Project row's own menu and its flags stay on the row.
  assert.match(TREE, /var flags = root \? headFlags\(root, state\) : \[\];/);
  assert.match(TREE, /if \(flags\.length\) label\.appendChild\(linkFlagGroup\(flags\)\);/);
});

test("expanding a Project shows each work item beneath it; one Assignment stays inline and several collapse", () => {
  assert.match(TREE, /function itemNode\(group, row\) \{[\s\S]*var records = row\.records \|\| \[\];\s*var multiple = records\.length > 1;[\s\S]*var open = itemIsOpen\(group, row\);/);
  // Multi-Assignment rows get a disclosure and `N Assignments` in the count column;
  // single-Assignment rows get a spacer and keep the Assignment name inline with
  // the Person in the person column.
  assert.match(TREE, /if \(multiple\) \{\s*var title = \(open \? "Hide " : "Show "\) \+ "the " \+ records\.length \+ " Assignments on " \+ workItemName\(row\.link\);[\s\S]*main\.appendChild\(rowDisclosure\(open, title/);
  assert.match(TREE, /} else \{\s*main\.appendChild\(rowDisclosureSpacer\(\)\);\s*\}/);
  assert.match(TREE, /if \(!multiple && records\[0\]\) \{\s*label\.appendChild\(nameNode\(assignmentNameText\(records\[0\]\), assignmentNameTitle\(records\[0\]\)\)\);/);
  assert.match(TREE, /if \(multiple\) \{\s*var count = el\("span", "ado__links-person ado__links-count"\);\s*count\.textContent = records\.length \+ " Assignments";\s*node\.appendChild\(count\);\s*\} else \{\s*node\.appendChild\(linkPersonCell\(records\[0\] \? records\[0\]\.person : ""\)\);/);
  // The work-item link lives in its own aligned column and is the shared link
  // rule, never a second copy of the URL.
  assert.match(TREE, /var linkCell = el\("span", "ado__links-workitem"\);\s*linkCell\.appendChild\(adoItemNode\(row\.link, records\.length - 1\)\);/);
  assert.match(LINK_NODE, /function adoItemNode\(link, sharedCount\) \{/);
  assert.doesNotMatch(OPERATIONS, /\.href =|_workitems/);
  // Default: a multi-Assignment row starts collapsed.
  assert.match(STATE, /function itemIsOpen\(group, row\) \{\s*return !!itemOpen\[rowKey\(group, row\)\];\s*\}/);
  assert.match(OPERATIONS, /var itemOpen = \{\};/);
});

test("an expanded multi-Assignment work item shows each Assignment one indent deeper with its Person and menu", () => {
  assert.match(TREE, /function assignmentNode\(group, row, record\) \{[\s\S]*var main = el\("span", "ado__links-main ado__links-main--assignment"\);[\s\S]*main\.appendChild\(el\("span", "ado__links-empty"\)\);\s*var kind = el\("span", "ado__links-assignment-kind"\);\s*kind\.textContent = "Assignment";\s*main\.appendChild\(kind\);/);
  // Only the expanded Assignment rows carry the quiet Assignment label; the
  // Project and work-item rows keep the work-item column for their link.
  assert.equal(TREE.match(/ado__links-assignment-kind/g).length, 1, "the Assignment label is drawn on another row");
  assert.match(TREE, /function projectNode\(group\) \{[\s\S]*var linkCell = el\("span", "ado__links-workitem"\);[\s\S]*linkCell\.appendChild\(root \? adoItemNode/);
  assert.match(TREE, /function itemNode\(group, row\) \{[\s\S]*var linkCell = el\("span", "ado__links-workitem"\);[\s\S]*linkCell\.appendChild\(adoItemNode\(row\.link, records\.length - 1\)\);/);
  assert.match(TREE, /label\.appendChild\(nameNode\(assignmentNameText\(record\), assignmentNameTitle\(record\)\)\);/);
  assert.match(TREE, /node\.appendChild\(linkPersonCell\(record\.person\)\);/);
  assert.match(TREE, /actions\.appendChild\(rowMenuButton\("record", group, row, record, workItemName\(row\.link\)\)\);/);
  // Opened Assignment rows are children of the multi-Assignment row only.
  assert.match(TREE, /if \(\(row\.records \|\| \[\]\)\.length > 1 && itemIsOpen\(group, row\)\) \{\s*\(row\.records \|\| \[\]\)\.forEach\(function \(record\) \{\s*tree\.appendChild\(assignmentNode\(group, row, record\)\);/);
  // Unnamed Assignments stay quiet with an explanatory title.
  assert.match(TREE, /function assignmentNameText\(record\) \{\s*return record && record\.name \? record\.name : "an unnamed Assignment";\s*\}/);
  assert.match(TREE, /if \(text === "an unnamed Assignment"\) name\.classList\.add\("is-unnamed"\);/);
});

test("default expansion is collapsed for Projects and multi-Assignment rows; findings open the ancestors", () => {
  assert.match(OPERATIONS, /var projectOpen = \{\};\s*var itemOpen = \{\};/);
  assert.match(STATE, /function projectIsOpen\(group\) \{\s*return !!projectOpen\[projectKey\(group\)\];\s*\}/);
  assert.match(STATE, /function itemIsOpen\(group, row\) \{\s*return !!itemOpen\[rowKey\(group, row\)\];\s*\}/);
  assert.match(TREE, /function linksTree\(\) \{[\s\S]*tree\.appendChild\(projectNode\(group\)\);[\s\S]*if \(!projectIsOpen\(group\)\) return;[\s\S]*childRowsOf\(group\)\.forEach\(function \(row\) \{/);
  // Findings are drawn beneath the row they belong to, including the Project
  // root, before any children rows below.
  assert.match(TREE, /if \(root\) appendFindings\(tree, root, rowStateOf\(root\)\);/);
  assert.match(TREE, /tree\.appendChild\(itemNode\(group, row\)\);\s*appendFindings\(tree, row, rowStateOf\(row\)\);/);
  // Opening a row closes any open menu and redraws from local state.
  assert.match(TREE, /projectOpen\[projectKey\(group\)\] = !projectIsOpen\(group\);\s*closeRowMenu\(false\);\s*drawLinks\(\);/);
  assert.match(TREE, /itemOpen\[rowKey\(group, row\)\] = !itemIsOpen\(group, row\);\s*closeRowMenu\(false\);\s*drawLinks\(\);/);
});

test("flags stay inline beside the item or name, with no Flags column", () => {
  assert.match(TREE, /function headFlags\(row, state\) \{[\s\S]*if \(state && state\.conflicts && state\.conflicts\.length > 0\) flags\.push\("Conflict"\);\s*if \(state && state\.gone\) flags\.push\("Gone"\);[\s\S]*if \(archived\) flags\.push\("Archived"\);/);
  assert.match(TREE, /function recordFlags\(record, state\) \{[\s\S]*if \(state && state\.gone\) flags\.push\("Gone"\);\s*if \(record\.archived\) flags\.push\("Archived"\);/);
  assert.match(TREE, /function linkFlagGroup\(flags\) \{[\s\S]*cell\.appendChild\(linkFlag\(text\)\);/);
  assert.doesNotMatch(TREE, /linkFlagsCell|ado__links-flags.*ado__links-actions/);
  assert.match(TREE, /var node = el\("div", "ado__links-node ado__links-node--assignment" \+ \(record\.archived \? " is-archived" : ""\)\);/);
  // The Archived/unnamed names stay quiet in CSS.
  assert.match(STYLE, /\.ado__links-name\.is-unnamed \{ color: var\(--ink-soft\); \}/);
  assert.match(STYLE, /\.ado__links-node\.is-archived \.ado__links-name \{ color: var\(--ink-soft\); \}/);
});

test("a conflict is asked beneath its work item row, with both values and no default", () => {
  assert.match(TREE, /function appendFindings\(parent, row, state\) \{[\s\S]*\(\(state && state\.lines\) \|\| \[\]\)\.forEach[\s\S]*\(\(state && state\.conflicts\) \|\| \[\]\)\.forEach\(function \(conflict\) \{\s*parts\.push\(conflictBlock\(conflict\)\);/);
  assert.match(TREE, /var extra = el\("div", "ado__links-node ado__links-node--extra"\);[\s\S]*parent\.appendChild\(extra\);/);
  assert.match(TREE, /if \(state && state\.note\) \{[\s\S]*var note = el\("p", "ado__links-note"\);/);
  assert.match(CONFLICT, /question\.textContent = syncConflictQuestion\(conflict\);/);
  assert.match(CONFLICT, /\[\["pact", "Take PACT's"\], \["ado", "Take ADO's"\]\]\.forEach/);
  assert.match(CONFLICT, /var chosen = syncAnswers\[key\] \|\| "";/);
  assert.doesNotMatch(CONFLICT, /syncAnswers\[key\] = "pact"|syncAnswers\[key\] = "ado"/);
  assert.match(OPERATIONS, /var body = apply \? \{ apply: true, resolutions: syncAnswers \} : \{\};/);
});

/* --- layout, alignment and typography ------------------------------------- */

test("rows align in one grid per level, with fixed link, count and actions columns", () => {
  const node = /\.ado__links-node \{([^}]*)\}/.exec(STYLE);
  assert.ok(node, ".ado__links-node has no rule");
  assert.match(node[1], /display: grid/);
  assert.match(node[1], /grid-template-columns: minmax\(0, 1fr\) 8rem 2\.25rem/);
  assert.match(node[1], /min-width: 0/);
  const main = /\.ado__links-main \{([^}]*)\}/.exec(STYLE);
  assert.ok(main, ".ado__links-main has no rule");
  assert.match(main[1], /display: grid/);
  assert.match(main[1], /grid-template-columns: 1\.4rem 7\.25rem minmax\(0, 1fr\)/);
  assert.match(main[1], /min-width: 0/);
  assert.match(main[1], /overflow: hidden/);
  // One indent step per level, applied to the main grid so each level's columns
  // line up across every row of that level.
  assert.match(STYLE, /\.ado__links-main--child \{ padding-left: 0\.9rem; \}/);
  assert.match(STYLE, /\.ado__links-main--assignment \{ padding-left: 1\.8rem; \}/);
  // The panel stays 46rem centred and the list its 16rem bounded scroll.
  assert.match(/\.panel--ado-ops \{([^}]*)\}/.exec(STYLE)[1], /width: 46rem/);
  assert.match(/\.ado__links-list \{([^}]*)\}/.exec(STYLE)[1], /max-height: 16rem/);
  assert.match(/\.ado__links-list \{([^}]*)\}/.exec(STYLE)[1], /overflow-y: auto/);
});

test("work-item links and Project/Assignment names share one 14px regular voice, with quiet people and counts", () => {
  const voice = /\.ado__links-workitem,\s*\.ado__links-workitem \.ado__link,\s*\.ado__links-workitem \.ado__link__item,\s*\.ado__links-name \{([^}]*)\}/.exec(STYLE);
  assert.ok(voice, "the tree's typographic voice has no rule");
  assert.match(voice[1], /font-family: var\(--font\)/);
  assert.match(voice[1], /font-weight: 400/);
  assert.match(voice[1], /font-stretch: var\(--wd-data\)/);
  assert.match(voice[1], /font-size: var\(--fs-body\)/);
  // The name itself is regular weight and truncates with an ellipsis; only the
  // work-item link is underlined.
  const name = /\.ado__links-name \{([^}]*)\}/.exec(STYLE);
  assert.ok(name, ".ado__links-name has no rule");
  assert.match(name[1], /font-weight: 400/);
  assert.match(name[1], /min-width: 0/);
  assert.match(name[1], /text-overflow: ellipsis/);
  assert.match(name[1], /white-space: nowrap/);
  assert.doesNotMatch(STYLE, /\.ado__links-name[^{]*\{[^}]*text-decoration/);
  const workitem = /\.ado__links-workitem \{([^}]*)\}/.exec(STYLE);
  assert.ok(workitem, ".ado__links-workitem has no rule");
  assert.match(workitem[1], /overflow: hidden/);
  assert.match(workitem[1], /text-overflow: ellipsis/);
  assert.match(workitem[1], /white-space: nowrap/);
  // The expanded Assignment rows' quiet `Assignment` label uses the Person
  // column's voice: data size, soft ink, regular weight and no underline.
  const kind = /\.ado__links-assignment-kind \{([^}]*)\}/.exec(STYLE);
  assert.ok(kind, ".ado__links-assignment-kind has no rule");
  assert.match(kind[1], /color: var\(--ink-soft\)/);
  assert.match(kind[1], /font-size: var\(--fs-data\)/);
  assert.match(kind[1], /font-weight: 400/);
  assert.doesNotMatch(kind[1], /text-decoration/);
  // Person and counts stay quiet: smaller data size, soft ink.
  const person = /\.ado__links-person \{([^}]*)\}/.exec(STYLE);
  assert.ok(person, ".ado__links-person has no rule");
  assert.match(person[1], /overflow: hidden/);
  assert.match(person[1], /text-overflow: ellipsis/);
  assert.match(person[1], /white-space: nowrap/);
  assert.match(person[1], /color: var\(--ink-soft\)/);
  assert.match(person[1], /font-size: var\(--fs-data\)/);
  // Full names and People carry native titles.
  assert.match(TREE, /name\.textContent = text;\s*name\.title = title \|\| text;/);
  assert.match(TREE, /cell\.textContent = person;\s*cell\.title = person;/);
});

test("every row disclosure uses the section's triangle with no hover box, SVG or arrow", () => {
  assert.match(STYLE, /\.ado__links-chevron \{[\s\S]*border-left: 4px solid var\(--ink-soft\);\s*border-top: 4px solid transparent;\s*border-bottom: 4px solid transparent;/);
  assert.match(STYLE, /\.ado__links-toggle:hover \.ado__links-chevron \{ border-left-color: var\(--ink\); \}/);
  assert.match(STYLE, /\.ado__links-disclosure:hover \.ado__links-chevron \{ border-left-color: var\(--ink\); \}/);
  assert.match(STYLE, /\.ado__links-disclosure\[aria-expanded="true"\] \.ado__links-chevron \{ transform: rotate\(90deg\); \}/);
  const button = /\.ado__links-disclosure \{([^}]*)\}/.exec(STYLE);
  assert.ok(button, ".ado__links-disclosure has no rule");
  assert.match(button[1], /width: 1\.4rem/);
  assert.match(button[1], /height: 1\.35rem/);
  assert.match(button[1], /padding: 0/);
  assert.match(button[1], /border: 0/);
  assert.match(STYLE, /\.ado__links-disclosure:hover \{ background: transparent; \}/);
  assert.doesNotMatch(STYLE, /\.ado__links-disclosure:hover \{[^}]*background: color-mix/);
  assert.doesNotMatch(TREE, /<svg|createElementNS|innerHTML/);
  assert.doesNotMatch(TREE, /ado__links-chevron[^;]*background:/);
  assert.doesNotMatch(TREE, /\\u21b3|↳/);
});

/* --- the overflow menu ---------------------------------------------------- */

test("every row's actions are one accessible overflow button opening a positioned menu", () => {
  assert.match(TREE, /var press = el\("button", "ado__links-menu-button"\);/);
  assert.match(TREE, /press\.setAttribute\("aria-haspopup", "menu"\);/);
  assert.match(TREE, /press\.setAttribute\("aria-expanded", "false"\);/);
  assert.match(TREE, /press\.setAttribute\("aria-controls", "ado-row-menu"\);/);
  assert.match(TREE, /press\.setAttribute\("aria-label", "Actions for " \+ label\);/);
  assert.match(TREE, /press\.textContent = "\\u22ef";/);
  // Every Project, work-item and Assignment row carries its menu.
  assert.match(TREE, /rowMenuButton\("project", group, root, null/);
  assert.match(TREE, /rowMenuButton\("item", group, row, null/);
  assert.match(TREE, /rowMenuButton\("record", group, row, record/);
  // The menu is one fixed popover on the modal layer, placed against its
  // trigger, so the bounded tree's own scroll cannot clip it.
  assert.match(MENU, /rowMenu = el\("div", "ado__links-menu"\);/);
  assert.match(MENU, /rowMenu\.id = "ado-row-menu";/);
  assert.match(MENU, /rowMenu\.setAttribute\("role", "menu"\);/);
  assert.match(MENU, /panelLayer\.appendChild\(rowMenu\);/);
  assert.match(MENU, /menu\.hidden = false;\s*placePopover\(menu, trigger, "right"\);/);
  const menu = /\.ado__links-menu \{([^}]*)\}/.exec(STYLE);
  assert.ok(menu, ".ado__links-menu has no rule");
  assert.match(menu[1], /position: fixed/);
  assert.match(menu[1], /min-width: 18rem/);
  assert.match(menu[1], /max-width: 24rem/);
  assert.match(menu[1], /background: var\(--canvas\)/);
  assert.match(menu[1], /border: 1px solid var\(--rule-strong\)/);
  assert.doesNotMatch(menu[1], /box-shadow/, "the row menu gained a panel shadow");
  const sep = /\.ado__links-menu__sep \{([^}]*)\}/.exec(STYLE);
  assert.ok(sep, "the menu separator has no rule");
  assert.match(sep[1], /height: 1px/);
  assert.match(sep[1], /background: var\(--rule\)/);
  assert.match(MENU, /if \(item\.separator\) \{\s*var separator = el\("div", "ado__links-menu__sep"\);\s*separator\.setAttribute\("role", "separator"\);/);
  const button = /\.ado__links-menu-button \{([^}]*)\}/.exec(STYLE);
  assert.ok(button, ".ado__links-menu-button has no rule");
  assert.match(button[1], /width: var\(--add-size\)/);
  assert.match(button[1], /height: var\(--add-size\)/);
  assert.match(button[1], /flex: none/);
});

test("Project menus name the Project-only and Project-and-children scopes with exact labels", () => {
  // Linked Project: four actions with a separator between sync and unlink.
  assert.match(MENU, /label: "Sync work item #" \+ rootId,/);
  assert.match(MENU, /label: "Sync work item #" \+ rootId \+ " and all its children",/);
  assert.match(MENU, /label: "Unlink this Project",/);
  assert.match(MENU, /label: "Unlink this Project and all its children",/);
  // No linked Project work item: Sync work item and Unlink this Project are
  // withheld with titles saying there is no linked Project work item, while its
  // linked children can be synced or unlinked.
  assert.match(MENU, /label: "Sync work item",\s*title: noProjectSyncTitle,\s*disabled: true,/);
  assert.match(MENU, /noProjectSyncTitle = "This Project has no linked work item to sync\. Link or import one for the Project first;/);
  assert.match(MENU, /label: "Sync its linked children \(" \+ childWorkItemCount \+ " work item" \+ \(childWorkItemCount === 1 \? "" : "s"\) \+ "\)",/);
  assert.match(MENU, /label: "Unlink this Project",\s*title: noProjectUnlinkTitle,\s*disabled: true,/);
  assert.match(MENU, /noProjectUnlinkTitle = "This Project has no linked work item to unlink\./);
  assert.match(MENU, /label: "Unlink all its children \(" \+ childWorkItemCount \+ " work item" \+ \(childWorkItemCount === 1 \? "" : "s"\) \+ "\)",/);
  // Withholding a Project+children action with nothing underneath explains why.
  assert.match(MENU, /childrenTitle = "This Project has no linked child work items underneath it, so there is nothing to sync with work item #" \+ rootId \+ "\.";/);
  assert.match(MENU, /allTitle = allDisabled\s*\? "This Project has no linked child work items or Assignments underneath it, so there is nothing more to unlink with work item #" \+ rootId \+ "\."/);
  assert.match(MENU, /disabled: !connection\.enabled \|\| rootGone \|\| childCount === 0,/);
  assert.match(MENU, /disabled: allDisabled,/);
  // Titles say exactly what stays.
  assert.match(MENU, /Syncs only this Project's work item #" \+ rootId \+ "; its "/);
  assert.match(MENU, /stay linked and are not read or written\./);
  assert.match(MENU, /Unlinks only the Project record from work item #" \+ rootId \+ ": its "/);
  assert.match(MENU, /stay linked\. The Project's name, colour, tags and notes are unchanged, and one Undo brings the link back\./);
  assert.match(MENU, /Everything else on the plan stays, and each record's dates, share, tags, note and name are unchanged\./);
  assert.match(MENU, /The Project record itself has no link and stays as it is; each record's dates, share, tags, note and name are unchanged\./);
});

test("work-item and Assignment menus name their single, wider and all-Assignments scopes", () => {
  // Single-Assignment row: Sync work item #N then Unlink this Assignment.
  assert.match(MENU, /label: "Unlink this " \+ \(record\.kind === "project" \? "Project" : "Assignment"\),/);
  assert.match(MENU, /: UNLINK_TIP;/);
  // Multi-Assignment row: Sync work item #N, the wider sync entry, then Unlink
  // all N Assignments, with separator.
  assert.match(MENU, /label: "Sync work item #" \+ row\.workItemId \+ " and all its assignments",/);
  assert.match(MENU, /label: "Unlink all " \+ records\.length \+ " Assignments",/);
  assert.match(MENU, /Unlinks every Assignment linked to work item #" \+ row\.workItemId \+ " \(" \+ records\.length \+/);
  assert.match(MENU, /at once in one plan write and one Undo step\./);
  // The wider action is built from the unique work item ids across the row's
  // Assignment records, and the titles state that PACT syncs per work item.
  assert.match(MENU, /var ids = uniqueWorkItemIds\(\[row\]\);/);
  assert.match(MENU, /This is a multi-Assignment row: PACT syncs per work item and compares the title only, so it syncs /);
  assert.match(MENU, /PACT syncs per work item and compares the title only, so it sends the same unique work item id set as the press above/);
  // An Assignment row's menu carries Sync work item #N then Unlink this
  // Assignment, with the per-work-item title.
  assert.match(MENU, /function recordMenuSpec\(group, row, record\) \{/);
  assert.match(MENU, /This is an Assignment's row: sync is per work item and compares the title only/);
  assert.match(APP, /var ADO_ROW_SYNC_TIP = /);
});

test("Project, item and child sync presses send the deduped work item id sets", () => {
  assert.match(STATE, /function dedupeIds\(ids\) \{/);
  assert.match(STATE, /function uniqueWorkItemIds\(rows\) \{/);
  assert.match(MENU, /var childIds = uniqueWorkItemIds\(childRows\);/);
  assert.match(MENU, /var projectOnlyIds = \[rootId\];/);
  assert.match(MENU, /var projectAllIds = dedupeIds\(\[rootId\]\.concat\(childIds\)\);/);
  assert.match(MENU, /runSync\(\{ apply: true, workItemIds: projectOnlyIds \}\);/);
  assert.match(MENU, /runSync\(\{ apply: true, workItemIds: projectAllIds \}\);/);
  assert.match(MENU, /runSync\(\{ apply: true, workItemIds: childIds \}\);/);
  // Every item/record press uses the same one-item/wider entry point.
  assert.match(MENU, /runSync\(\{ apply: true, workItemIds: ids \}\);/);
  // A run's notes land on every covered row, so a Project-scope run surfaces
  // its result on the Project and every child it read.
  assert.match(APP, /rowsCoveredBy\(ids\)\.forEach\(function \(row\) \{\s*stateOf\(row\.workItemId\)\.note = result\.line;/);
});

test("withheld rules hold: missing connection and gone withhold Sync, archived loses it, multi allows one active", () => {
  // Missing connection withholds Sync with the existing connection title and
  // leaves Unlink live; gone withholds Sync with the gone refusal title.
  assert.match(MENU, /var connection = currentAdoOperationState\(\);/);
  assert.match(MENU, /var connectTitle = connection\.title;/);
  assert.match(MENU, /function goneSyncTitle\(\) \{\s*return "This work item is gone from Azure DevOps; Sync is withheld\.";\s*\}/);
  assert.match(MENU, /disabled: !connection\.enabled \|\| gone,/);
  assert.match(OPERATIONS, /if \(!state\.enabled\) \{\s*drawLine\(syncStateLine, \{[\s\S]*text: state\.title,[\s\S]*showToast\(state\.title\);/);
  // A withheld press on gone/no-children states its refusal instead of calling ADO.
  assert.match(MENU, /function refuseSync\(message, workItemIds\) \{/);
  assert.match(MENU, /if \(rootGone\) \{ refuseSync\(goneSyncTitle\(\), projectOnlyIds\); return; \}/);
  // Archived records lose Sync and keep Unlink on Project, single item and
  // Assignment rows.
  assert.match(MENU, /var rootArchived = !!\(rootRecord && rootRecord\.archived\);/);
  assert.match(MENU, /if \(!rootArchived\) \{/);
  assert.match(MENU, /var archived = !!record\.archived;[\s\S]*if \(!archived\) \{/);
  assert.match(TREE, /var archivedSingle = !multiple && records\[0\] && records\[0\]\.archived;/);
  // Multi-Assignment rows allow Sync while at least one record is active and
  // the item is not gone; with all archived no Sync entry is offered.
  assert.match(MENU, /var active = records\.some\(function \(record\) \{ return !record\.archived; \}\);/);
  assert.match(MENU, /if \(active\) \{/);
  // Unlink is never conditioned on the connection or on archived/gone.
  assert.match(MENU, /title: unlinkTitle,\s*disabled: false,/);
  assert.match(OPERATIONS, /if \(item\.disabled\) \{\s*press\.setAttribute\("aria-disabled", "true"\);\s*press\.classList\.add\("is-disabled"\);/);
  const disabled = /\.ado__links-menu__item\[aria-disabled="true"\],\s*\.ado__links-menu__item\.is-disabled \{([^}]*)\}/.exec(STYLE);
  assert.ok(disabled, "the withheld menu press has no dimmed rule");
  assert.match(disabled[1], /color: var\(--ink\)/);
  assert.match(disabled[1], /opacity: var\(--op-disabled\)/);
  assert.match(disabled[1], /cursor: default/);
  assert.match(STYLE, /\.ado__links-menu__item:hover:not\(\[aria-disabled="true"\]\):not\(\.is-disabled\)/);
});

test("the menu closes on Esc, an outside press, a choice and a scroll, and is keyboard reachable", () => {
  assert.match(MENU, /var first = menu\.querySelector\("\.ado__links-menu__item"\);\s*if \(first\) first\.focus\(\);/);
  assert.match(TREE, /if \(event\.key === "ArrowDown"\) \{\s*event\.preventDefault\(\);\s*openRowMenu\(press, context\);/);
  assert.match(MENU, /event\.key === "ArrowDown"\) \{\s*items\[\(index \+ 1\) % items\.length\]\.focus\(\);/);
  assert.match(MENU, /event\.key === "ArrowUp"\) \{\s*items\[\(index - 1 \+ items\.length\) % items\.length\]\.focus\(\);/);
  assert.match(MENU, /event\.key === "Home"\) \{\s*items\[0\]\.focus\(\);/);
  assert.match(MENU, /event\.key === "End"\) \{\s*items\[items\.length - 1\]\.focus\(\);/);
  assert.match(MENU, /event\.key === "Escape"\) \{\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);\s*closeRowMenu\(true\);/);
  assert.match(TREE, /event\.key === "Escape" && rowMenu && !rowMenu\.hidden && rowMenuTrigger === press/);
  assert.match(MENU, /press\.addEventListener\("click", function \(\) \{\s*closeRowMenu\(false\);\s*item\.run\(\);/);
  // Outside pointerdown and scrolling close it through the one shared closer.
  assert.match(OPERATIONS, /adoRowMenuCloser = function \(event\) \{[\s\S]*closeRowMenu\(false\);\s*\};/);
  assert.match(OPERATIONS, /if \(rowMenu\.contains\(event\.target\)\) return;/);
  assert.match(OPERATIONS, /if \(rowMenuTrigger && rowMenuTrigger\.contains\(event\.target\)\) return;/);
  assert.match(APP, /document\.addEventListener\("pointerdown", function \(e\) \{\s*if \(adoRowMenuCloser\) adoRowMenuCloser\(e\);\s*\}\);/);
  assert.match(OPERATIONS, /linksList\.addEventListener\("scroll", function \(\) \{ closeRowMenu\(false\); \}\);/);
  assert.match(OPERATIONS, /node\.addEventListener\("scroll", function \(\) \{ closeRowMenu\(false\); \}\);/);
  assert.match(DRAW, /closeRowMenu\(false\);\s*linksList\.textContent = "";/);
  assert.match(MENU, /trigger\.setAttribute\("aria-expanded", "true"\);/);
  assert.match(MENU, /closeRowMenu\([^)]*\)[\s\S]*?trigger\.setAttribute\("aria-expanded", "false"\);/);
  assert.match(APP, /adoRowMenuCloser = null;\s*panel = null;/);
});

test("single unlinks keep the one-record route and group unlinks use the batch route in one step", () => {
  assert.match(UNLINK, /function unlinkOne\(place, id\) \{\s*return api\("POST", "\/api\/ado\/unlink", \{ place: place, id: id \}\)/);
  assert.match(UNLINK, /function unlinkBatch\(records\) \{\s*return api\("POST", "\/api\/ado\/unlink", \{ records: records \}\)/);
  assert.match(UNLINK, /showToast\(result\.line\);\s*return refresh\(\{ keepPanel: true \}\)\.then\(loadLinks\);/);
  assert.doesNotMatch(OPERATIONS, /confirm\(/);
  // Project+children, Project-without-link children, and all Assignments on a
  // work item all go through the batch helper.
  assert.match(MENU, /unlinkBatch\(projectAndChildrenTargets\);/);
  assert.match(MENU, /unlinkBatch\(childTargets\);/);
  assert.match(MENU, /unlinkBatch\(targets\);/);
  // Single Project and single Assignment use the unchanged single route.
  assert.match(MENU, /run: function \(\) \{ unlinkOne\("project", rootRecord\.recordId\); \}/);
  assert.match(MENU, /run: function \(\) \{ unlinkOne\(target\.place, target\.id\); \}/);
  // Every menu item carries its precise native title.
  assert.match(MENU, /press\.setAttribute\("title", item\.title\);/);
  assert.match(MENU, /press\.setAttribute\("role", "menuitem"\);/);
});

/* --- the prose that left -------------------------------------------------- */

test("the two paragraphs are gone, and the presses carry what they said", () => {
  assert.doesNotMatch(OPERATIONS, /panel__sub/);
  assert.doesNotMatch(OPERATIONS, /One work item at a time/);
  assert.doesNotMatch(OPERATIONS, /Nothing is written until Apply/);
  assert.match(OPERATIONS, /formRow\("Import", importRow, ADO_IMPORT_TIP\)/);
  assert.match(APP, /One work item at a time; its children are not imported\./);
  assert.match(APP, /compares its title with the shared baseline an/);
  assert.match(APP, /dates and iteration are never compared or written\. A title only one side moved is/);
  assert.match(APP, /sides moved is a conflict, and you choose\. Nothing is written/);
  assert.match(APP, /var ADO_IMPORT_TIP = ADO_WORK_ITEM_SHAPES \+/);
  assert.match(APP, /var ADO_SYNC_TIP = /);
  assert.match(APP, /var ADO_ROW_SYNC_TIP = /);
});

test("the panel's own subtitle stays: it says what the panel is and where the connection lives", () => {
  assert.match(OPERATIONS,
    /"Import one work item by its id or the link to it, or sync every linked item's title\. " \+\s*"The connection these use is set up in the Azure DevOps settings, under Options\."/);
});

/* --- the one line rule ---------------------------------------------------- */

test("nothing in the panel wraps a press away from what it presses", () => {
  const panel = /\.panel--ado-ops \{([^}]*)\}/.exec(STYLE);
  assert.ok(panel, "the operations panel has no width of its own");
  assert.match(panel[1], /width: 46rem/);
  const row = /\.ado__import-row \{([^}]*)\}/.exec(STYLE);
  assert.ok(row, "the import row has no rule");
  assert.match(row[1], /flex-wrap: nowrap/);
  const node = /\.ado__links-node \{([^}]*)\}/.exec(STYLE);
  assert.ok(node, "the tree node has no rule");
  assert.match(node[1], /min-width: 0/);
  assert.match(node[1], /align-items: baseline/);
  const name = /\.ado__links-name \{([^}]*)\}/.exec(STYLE);
  assert.ok(name, "the name has no rule");
  assert.match(name[1], /min-width: 0/);
  assert.match(name[1], /text-overflow: ellipsis/);
  assert.match(name[1], /white-space: nowrap/);
  const person = /\.ado__links-person \{([^}]*)\}/.exec(STYLE);
  assert.ok(person, "the Person cell has no rule");
  assert.match(person[1], /text-overflow: ellipsis/);
  assert.match(person[1], /white-space: nowrap/);
  const actions = /\.ado__links-actions \{([^}]*)\}/.exec(STYLE);
  assert.ok(actions, "the actions cell has no rule");
  assert.match(actions[1], /justify-content: flex-end/);
  const when = /\.ado__when \{([^}]*)\}/.exec(STYLE);
  assert.ok(when, "the last-sync line has no rule");
  assert.match(when[1], /white-space: nowrap/);
});

test("the list scrolls inside its own section at its bounded height", () => {
  const list = /\.ado__links-list \{([^}]*)\}/.exec(STYLE);
  assert.ok(list, "the list has no rule");
  assert.match(list[1], /max-height: 16rem/);
  assert.match(list[1], /overflow-y: auto/);
});

/* --- the old inline rows left -------------------------------------------- */

test("the old inline row buttons and their styles are gone, not dormant", () => {
  assert.doesNotMatch(OPERATIONS, /rowSyncPress|rowUnlinkPress|linkPresses|groupPresses/);
  assert.doesNotMatch(OPERATIONS, /function recordLine\(|function linkBlock\(/);
  assert.doesNotMatch(OPERATIONS, /ado__links-presses/);
  for (const stale of [".ado__links-presses", ".ado__links-records", ".ado__links-arrow",
    ".ado__links-count-head", ".ado__links-head", ".ado__sync-subhead",
    ".ado__links-table", ".ado__links-cols", ".ado__links-row", ".ado__links-project",
    ".ado__links-item", ".ado__links-cont", ".ado__links-kind", ".ado__links-recordcell"]) {
    assert.equal(STYLE.includes(stale + " "), false, "stale CSS " + stale + " is still in the stylesheet");
    assert.equal(STYLE.includes(stale + ","), false, "stale CSS " + stale + " is still in the stylesheet");
    assert.equal(STYLE.includes(stale + "{"), false, "stale CSS " + stale + " is still in the stylesheet");
  }
});
