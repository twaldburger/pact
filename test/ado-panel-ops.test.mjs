/*
 * The operations panel's linked-items section: a disclosure below Import and
 * `Sync all` that opens collapsed on every fresh panel open, a grouped table
 * inside its bounded scroll, and one overflow actions menu per row.
 *
 * What is checked here is the shape the browser is handed: the summary's
 * wording and terse badges, the five table columns and the nested work-item /
 * Assignment rows, the menu's items and withheld states, the auto-expand rule,
 * and that the list is still read from the plan without an Azure DevOps call.
 * Layout and interaction are measured in the running app by
 * ado-links-measured.test.mjs and panel-drawer-measured.test.mjs.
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
const DISCLOSURE = sourceFrom("  function setLinksExpanded(open) {", "  function linkFlag(text) {");
const DRAW = sourceFrom("  function drawLinks() {", "  function linkFlag(text) {");
const BADGE = sourceFrom("  function linkFlag(text) {", "  function linksTable() {");
const TABLE = sourceFrom("  function linksTable() {", "  function rowStateOf(row) {");
const ROWS = sourceFrom("  function rowStateOf(row) {", "  /* The row actions menu:");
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
  // Opening reads the list and nothing else.
  assert.match(OPERATIONS, /loadLinks\(\);\n\n  \/\/ Enter is the Import press/);
  // A refused or absent connection does not stop the list being drawn: it is
  // the menu's Sync item that carries the reason.
  assert.match(MENU, /if \(!connection\.enabled\) title = connection\.title;/);
  assert.match(MENU, /disabled: !connection\.enabled,/);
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
  assert.match(DISCLOSURE, /linksExpanded = open === true;/);
  assert.match(DISCLOSURE, /linksToggle\.setAttribute\("aria-expanded", linksExpanded \? "true" : "false"\);/);
  assert.match(DISCLOSURE, /linksBody\.hidden = !linksExpanded;/);
  // The chevron is decorative and turns with the state in CSS.
  assert.match(OPERATIONS, /var linksChevron = el\("span", "ado__links-chevron"\);/);
  assert.match(OPERATIONS, /linksChevron\.setAttribute\("aria-hidden", "true"\);/);
  assert.match(STYLE, /\.ado__links-toggle\[aria-expanded="true"\] \.ado__links-chevron \{ transform: rotate\(90deg\); \}/);
  // Opening the panel never expands the section by itself: only the toggle and
  // a run finding trouble move it.
  assert.equal((OPERATIONS.match(/setLinksExpanded\(/g) || []).length, 3,
    "setLinksExpanded is the declaration, the toggle click and expandForRunFindings only");
  assert.match(DISCLOSURE, /if \(found\) setLinksExpanded\(true\);/);
});

test("the summary names the count, the quiet Assignment note and the terse badges", () => {
  assert.match(OPERATIONS, /var linksSummary = el\("span", "ado__links-summary"\);\s*linksSummary\.id = "ado-link-count";/);
  assert.match(OPERATIONS, /var linksQuiet = el\("span", "ado__links-quiet"\);\s*linksQuiet\.hidden = true;/);
  assert.match(OPERATIONS, /var linksBadges = el\("span", "ado__links-badges"\);/);
  assert.match(DRAW, /linksSummary\.textContent = linkedHeadline\(rows\.length\);/);
  assert.match(DRAW, /linksQuiet\.textContent = linkedAssignmentNote\(rows\.length, assignmentCount\);/);
  assert.match(DRAW, /linksQuiet\.hidden = linksQuiet\.textContent === "";/);
  // The badge counts come from the rows and the session's own findings.
  assert.match(DRAW, /var conflicted = rows\.filter\(function \(row\) \{ return conflictsOn\(row\)\.length > 0; \}\)\.length;/);
  assert.match(DRAW, /var gone = rows\.filter\(function \(row\) \{/);
  assert.match(DRAW, /var archived = rows\.reduce\(function \(sum, row\) \{/);
  assert.match(DRAW, /var assignmentCount = rows\.reduce\(function \(sum, row\) \{/);
  assert.match(DRAW, /linkedBadges\(conflicted, gone, archived\)\.forEach\(function \(badge\) \{/);
  assert.match(DRAW, /linksBadges\.appendChild\(linkBadge\(badge\)\);/);
  // Badges are outside the body, so collapsing again keeps them visible.
  assert.match(OPERATIONS, /linksToggle\.appendChild\(linksBadges\);/);
  assert.match(OPERATIONS, /linksBlock\.appendChild\(linksToggle\);\s*var linksBody = el\("div", "ado__links-body"\);/);
  assert.match(BADGE, /var node = linkFlag\(badge\.text\);/);
  assert.match(BADGE, /node\.classList\.add\("ado__links-badge"\);/);
  assert.match(BADGE, /node\.classList\.add\("is-conflict"\);/);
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
  assert.match(DRAW, /linksList\.appendChild\(linksTable\(\)\);/);
});

test("a run that finds a conflict or a gone item expands the section; a quiet run does not move it", () => {
  assert.match(DISCLOSURE, /function expandForRunFindings\(workItemIds\) \{/);
  assert.match(DISCLOSURE, /rowsCoveredBy\(workItemIds\)\.some\(function \(row\) \{/);
  assert.match(DISCLOSURE, /state\.conflicts\.length > 0 \|\| state\.gone/);
  // Both kinds of run - `Sync all`'s reading and a row's own press - land here
  // through the one adoptResults step.
  assert.match(OPERATIONS, /adoptResults\(result, ids\);\s*expandForRunFindings\(ids\);/);
  // Neither drawLinks nor loadLinks sets the open state from findings; a quiet
  // panel open leaves it collapsed.
  assert.doesNotMatch(DRAW, /setLinksExpanded\(/);
  assert.doesNotMatch(OPERATIONS, /loadLinks\(\)[^;]*setLinksExpanded/);
});

/* --- the grouped table ---------------------------------------------------- */

test("the list is a grouped table with a sticky five-column header and Project headings", () => {
  assert.match(TABLE, /var cols = el\("div", "ado__links-cols"\);/);
  assert.match(TABLE, /cols\.setAttribute\("aria-hidden", "true"\);/);
  assert.match(TABLE, /\["Work item", "Record \/ Assignment", "Person", "Flags", "Actions"\]\.forEach/);
  assert.match(TABLE, /if \(index === 4\) cell\.classList\.add\("ado__links-actions-head"\);/);
  // Project stays a heading, never a column.
  assert.match(TABLE, /var heading = el\("p", "ado__links-project"\);/);
  assert.match(TABLE, /heading\.textContent = group\.project \|\| "No Project";/);
  assert.match(TABLE, /table\.appendChild\(heading\);/);
  // CSS: one shared column template for the header and every row, sticky header.
  const table = /\.ado__links-table \{([^}]*)\}/.exec(STYLE);
  assert.ok(table, ".ado__links-table has no rule");
  assert.match(table[1], /--ado-links-cols: 6\.75rem minmax\(0, 1fr\) 6\.5rem 4\.25rem 4rem;/);
  const shared = /\.ado__links-cols,\s*\.ado__links-row \{([^}]*)\}/.exec(STYLE);
  assert.ok(shared, "the header and rows do not share a column rule");
  assert.match(shared[1], /display: grid/);
  assert.match(shared[1], /grid-template-columns: var\(--ado-links-cols\)/);
  assert.match(shared[1], /min-width: 0/);
  const cols = /\.ado__links-cols \{([^}]*)\}/.exec(STYLE);
  assert.ok(cols, ".ado__links-cols has no rule of its own");
  assert.match(cols[1], /position: sticky/);
  assert.match(cols[1], /top: 0/);
  assert.match(cols[1], /background: var\(--panel-surface\)/);
  // Comfortable row height and a Project band.
  const row = /\.ado__links-row \{\s*padding: var\(--sp-2\) 0;([^}]*)\}/.exec(STYLE);
  assert.ok(row, "the row has no comfortable height rule");
  const project = /\.ado__links-project \{([^}]*)\}/.exec(STYLE);
  assert.ok(project, ".ado__links-project has no rule");
  assert.match(project[1], /background: var\(--panel\)/);
});

test("a single linked record is one row; several Assignments are a head row and indented record rows", () => {
  assert.match(ROWS, /var single = records\.length <= 1;/);
  assert.match(ROWS, /table\.appendChild\(linkItemRow\(row, record, state\)\);/);
  assert.match(ROWS, /table\.appendChild\(linkGroupHead\(row, records, state\)\);/);
  assert.match(ROWS, /records\.forEach\(function \(record\) \{\s*table\.appendChild\(linkRecordRow\(row, record, state\)\);/);
  assert.match(ROWS, /count\.textContent = records\.length \+ " Assignments";/);
  // The work-item row carries type/id, the count and the work-item flags.
  assert.match(ROWS, /function linkGroupHead\(row, records, state\) \{[\s\S]*line\.appendChild\(linkItemCell\(row\)\);\s*line\.appendChild\(linkGroupCountCell\(records\)\);/);
  // A record row carries the continuation mark in the Work item cell, then its
  // name, Person, flags and actions.
  assert.match(ROWS, /mark\.textContent = "\\u21b3";/);
  assert.match(ROWS, /function linkRecordRow\(row, record, state\) \{[\s\S]*line\.appendChild\(linkContinuationCell\(\)\);\s*line\.appendChild\(linkRecordCell\(record\)\);\s*line\.appendChild\(linkPersonCell\(record\.person\)\);/);
  assert.match(STYLE, /\.ado__links-cont \{[^}]*color: var\(--ink-soft\)/);
});

test("the work-item cell is the dialogs' shared link, built by the one rule", () => {
  assert.match(ROWS, /function linkItemCell\(row\) \{[\s\S]*cell\.appendChild\(adoItemNode\(row\.link\)\);/);
  assert.doesNotMatch(OPERATIONS, /\.href =/);
  assert.doesNotMatch(OPERATIONS, /_workitems/);
  assert.match(LINK_NODE, /var row = linkRow\(link, adoState && adoState\.mapping, sharedCount\);/);
  assert.match(LINK_NODE, /function adoItemNode\(link, sharedCount\) \{/);
  assert.match(LINK_NODE, /node\.appendChild\(adoLinkAnchor\(link, sharedCount\)\);/);
});

test("long and unnamed names and Person names truncate with ellipsis and full titles", () => {
  assert.match(ROWS, /var name = el\("span", "ado__links-name"\);/);
  assert.match(ROWS, /var text = record\.name \|\| "an unnamed Assignment";/);
  assert.match(ROWS, /name\.textContent = text;/);
  assert.match(ROWS, /name\.title = text;/);
  assert.match(ROWS, /if \(!record\.name\) name\.classList\.add\("is-unnamed"\);/);
  assert.match(ROWS, /cell\.textContent = person;\s*cell\.title = person;/);
  // The name and Person cells are the ones that give way; the unnamed text is
  // quiet, and an archived record's name keeps the quiet ink.
  const name = /\.ado__links-name \{([^}]*)\}/.exec(STYLE);
  assert.ok(name, ".ado__links-name has no rule");
  assert.match(name[1], /min-width: 0/);
  assert.match(name[1], /text-overflow: ellipsis/);
  assert.match(name[1], /white-space: nowrap/);
  const unnamed = /\.ado__links-name\.is-unnamed \{([^}]*)\}/.exec(STYLE);
  assert.ok(unnamed, ".ado__links-name.is-unnamed has no rule");
  assert.match(unnamed[1], /color: var\(--ink-soft\)/);
  assert.match(STYLE, /\.ado__links-row\.is-archived \.ado__links-name \{ color: var\(--ink-soft\); \}/);
  const person = /\.ado__links-person \{([^}]*)\}/.exec(STYLE);
  assert.ok(person, ".ado__links-person has no rule");
  assert.match(person[1], /text-overflow: ellipsis/);
  assert.match(person[1], /white-space: nowrap/);
  // A Project link's record names its kind quietly before the Project's name.
  assert.match(ROWS, /if \(record\.kind === "project"\) \{\s*var kind = el\("span", "ado__links-kind"\);\s*kind\.textContent = "Project";/);
});

test("a conflict is asked in its work item's row, with both values and no default", () => {
  // Findings are drawn once beneath the work item's rows and span the table.
  assert.match(ROWS, /function appendLinkFindings\(table, row, state\) \{[\s\S]*\(\(state && state\.conflicts\) \|\| \[\]\)\.forEach\(function \(conflict\) \{\s*parts\.push\(conflictBlock\(conflict\)\);/);
  assert.match(ROWS, /var extra = el\("div", "ado__links-row ado__links-row--extra"\);[\s\S]*table\.appendChild\(extra\);/);
  assert.match(ROWS, /function appendWorkItem\(table, row\) \{[\s\S]*appendLinkFindings\(table, row, state\);/);
  assert.match(CONFLICT, /question\.textContent = syncConflictQuestion\(conflict\);/);
  assert.match(CONFLICT, /\[\["pact", "Take PACT's"\], \["ado", "Take ADO's"\]\]\.forEach/);
  assert.match(CONFLICT, /var chosen = syncAnswers\[key\] \|\| "";/);
  assert.doesNotMatch(CONFLICT, /syncAnswers\[key\] = "pact"|syncAnswers\[key\] = "ado"/);
  assert.match(OPERATIONS, /var body = apply \? \{ apply: true, resolutions: syncAnswers \} : \{\};/);
  // Row result lines and notes still sit on the work item's own row.
  assert.match(ROWS, /\(\(state && state\.lines\) \|\| \[\]\)\.forEach/);
  assert.match(ROWS, /if \(state && state\.note\) \{/);
  assert.match(ROWS, /var note = el\("p", "ado__links-note"\);/);
});

test("gone and archived flags keep their place and meaning", () => {
  assert.match(ROWS, /function headFlags\(row, state\) \{/);
  assert.match(ROWS, /if \(archived\) flags\.push\("Archived"\);/);
  assert.match(ROWS, /if \(state && state\.gone\) flags\.push\("Gone"\);/);
  assert.match(ROWS, /function recordFlags\(record, state\) \{/);
  assert.match(ROWS, /if \(record\.archived\) flags\.push\("Archived"\);/);
  assert.match(ROWS, /function linkFlagsCell\(flags\) \{[\s\S]*cell\.appendChild\(linkFlag\(text\)\);/);
  // A record whose work is history keeps its quiet name.
  assert.match(ROWS, /if \(record\.archived\) line\.classList\.add\("is-archived"\);/);
});

/* --- the overflow menu ---------------------------------------------------- */

test("every row's actions are one accessible overflow button opening a positioned menu", () => {
  assert.match(ROWS, /var press = el\("button", "ado__links-menu-button"\);/);
  assert.match(ROWS, /press\.setAttribute\("aria-haspopup", "menu"\);/);
  assert.match(ROWS, /press\.setAttribute\("aria-expanded", "false"\);/);
  assert.match(ROWS, /press\.setAttribute\("aria-controls", "ado-row-menu"\);/);
  assert.match(ROWS, /press\.setAttribute\("aria-label", "Actions for " \+ workItemName\(row\.link\)\);/);
  assert.match(ROWS, /press\.textContent = "\\u22ef";/);
  // A row with no action at all has no button rather than an empty menu.
  assert.match(ROWS, /if \(!actions\.sync && !actions\.unlink\) return cell;/);
  // The menu is one fixed popover on the modal layer, placed against its
  // trigger, so the bounded list's scroll cannot clip it.
  assert.match(MENU, /rowMenu = el\("div", "ado__links-menu"\);/);
  assert.match(MENU, /rowMenu\.id = "ado-row-menu";/);
  assert.match(MENU, /rowMenu\.setAttribute\("role", "menu"\);/);
  assert.match(MENU, /panelLayer\.appendChild\(rowMenu\);/);
  assert.match(MENU, /menu\.hidden = false;\s*placePopover\(menu, trigger, "right"\);/);
  const menu = /\.ado__links-menu \{([^}]*)\}/.exec(STYLE);
  assert.ok(menu, ".ado__links-menu has no rule");
  assert.match(menu[1], /position: fixed/);
  assert.match(menu[1], /background: var\(--canvas\)/);
  assert.match(menu[1], /border: 1px solid var\(--rule-strong\)/);
  assert.doesNotMatch(menu[1], /box-shadow/, "the row menu gained a panel shadow");
  // The button matches the app's other quiet icon controls.
  const button = /\.ado__links-menu-button \{([^}]*)\}/.exec(STYLE);
  assert.ok(button, ".ado__links-menu-button has no rule");
  assert.match(button[1], /width: var\(--add-size\)/);
  assert.match(button[1], /height: var\(--add-size\)/);
  assert.match(button[1], /flex: none/);
});

test("the menu names Sync per work item and Unlink per record", () => {
  // A row run is the same apply restricted to that one work item.
  assert.match(MENU, /runSync\(\{ apply: true, workItemIds: \[Number\(row\.workItemId\)\] \}\);/);
  assert.match(MENU, /label: "Sync work item #" \+ row\.workItemId,/);
  assert.match(MENU, /label: "Unlink this " \+ \(record\.kind === "project" \? "Project" : "Assignment"\),/);
  assert.match(MENU, /press\.setAttribute\("role", "menuitem"\);/);
  assert.match(MENU, /press\.textContent = item\.label;/);
  assert.match(MENU, /press\.setAttribute\("title", item\.title\);/);
  assert.match(MENU, /title: UNLINK_TIP,/);
  // On an Assignment's row the title says sync is per work item and title-only.
  assert.match(MENU, /kind === "record"[\s\S]*This is an Assignment's row: sync is per work item and compares the title only/);
  assert.match(APP, /var ADO_ROW_SYNC_TIP = /);
});

test("a single-record row's menu has Sync and Unlink, a multi-assignment head has Sync only", () => {
  assert.match(ROWS, /function menuActionsFor\(row, record, kind\) \{/);
  assert.match(ROWS, /if \(kind === "head"\) sync = active && !gone;\s*else sync = !!\(record && !record\.archived && !gone\);/);
  assert.match(ROWS, /var unlink = !!\(kind !== "head" && record && hasLink\(record\.link\)\);/);
  // The head row asks the menu for kind "head", which never offers Unlink; each
  // record row asks for kind "record".
  assert.match(ROWS, /line\.appendChild\(linkActionsCell\(row, record, "single"\)\);/);
  assert.match(ROWS, /line\.appendChild\(linkActionsCell\(row, null, "head"\)\);/);
  assert.match(ROWS, /function linkRecordRow\(row, record, state\) \{[\s\S]*line\.appendChild\(linkActionsCell\(row, record, "record"\)\);/);
});

test("archived and gone records drop Sync and keep Unlink", () => {
  // An archived record's Sync is off (record.archived); a gone work item's Sync is
  // off everywhere; the head row still offers Sync while an active record
  // remains and the item is not gone.
  assert.match(ROWS, /var gone = !!\(state && state\.gone\);/);
  assert.match(ROWS, /var active = \(row\.records \|\| \[\]\)\.some\(function \(item\) \{ return !item\.archived; \}\);/);
  assert.match(ROWS, /if \(kind === "head"\) sync = active && !gone;/);
  assert.match(ROWS, /else sync = !!\(record && !record\.archived && !gone\);/);
  // Unlink is never conditioned on the connection or on archived/gone.
  assert.match(ROWS, /var unlink = !!\(kind !== "head" && record && hasLink\(record\.link\)\);/);
  assert.match(MENU, /disabled: false,/);
  // The plan write is the same unlink, then the plan and the list read again.
  assert.match(UNLINK, /return api\("POST", "\/api\/ado\/unlink", \{ place: row\.kind, id: row\.recordId \}\)/);
  assert.match(UNLINK, /return refresh\(\{ keepPanel: true \}\)\.then\(loadLinks\);/);
  assert.doesNotMatch(OPERATIONS, /confirm\(/);
});

test("a missing connection withholds Sync in the menu with the existing reason and leaves Unlink live", () => {
  assert.match(MENU, /var connection = currentAdoOperationState\(\);/);
  assert.match(MENU, /var title = ADO_ROW_SYNC_TIP;/);
  assert.match(MENU, /if \(!connection\.enabled\) title = connection\.title;/);
  assert.match(MENU, /disabled: !connection\.enabled,/);
  // A withheld item stays focusable and keeps its press, so a press reaches
  // runSync's refusal line and toast; it wears aria-disabled and the dimmed look.
  assert.match(MENU, /if \(item\.disabled\) \{\s*press\.setAttribute\("aria-disabled", "true"\);\s*press\.classList\.add\("is-disabled"\);/);
  const disabled = /\.ado__links-menu__item\[aria-disabled="true"\],\s*\.ado__links-menu__item\.is-disabled \{([^}]*)\}/.exec(STYLE);
  assert.ok(disabled, "the withheld menu press has no dimmed rule");
  assert.match(disabled[1], /color: var\(--ink\)/);
  assert.match(disabled[1], /opacity: var\(--op-disabled\)/);
  assert.match(disabled[1], /cursor: default/);
  assert.match(STYLE, /\.ado__links-menu__item:hover:not\(\[aria-disabled="true"\]\):not\(\.is-disabled\)/);
});

test("the menu closes on Esc, an outside press, a choice and a scroll, and is keyboard reachable", () => {
  // Opening focuses the first item; the trigger's ArrowDown opens it too.
  assert.match(MENU, /var first = menu\.querySelector\("\.ado__links-menu__item"\);\s*if \(first\) first\.focus\(\);/);
  assert.match(ROWS, /if \(event\.key === "ArrowDown"\) \{\s*event\.preventDefault\(\);\s*openRowMenu\(press, row, record, kind\);/);
  // The menu walks its items and closes on Esc, returning focus to the trigger.
  assert.match(MENU, /event\.key === "ArrowDown"\) \{\s*items\[\(index \+ 1\) % items\.length\]\.focus\(\);/);
  assert.match(MENU, /event\.key === "ArrowUp"\) \{\s*items\[\(index - 1 \+ items\.length\) % items\.length\]\.focus\(\);/);
  assert.match(MENU, /event\.key === "Home"\) \{\s*items\[0\]\.focus\(\);/);
  assert.match(MENU, /event\.key === "End"\) \{\s*items\[items\.length - 1\]\.focus\(\);/);
  assert.match(MENU, /event\.key === "Escape"\) \{\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);\s*closeRowMenu\(true\);/);
  // A trigger's own Esc closes the open menu without closing the panel.
  assert.match(ROWS, /event\.key === "Escape" && rowMenu && !rowMenu\.hidden && rowMenuTrigger === press/);
  // Choosing an item closes the menu before it runs.
  assert.match(MENU, /press\.addEventListener\("click", function \(\) \{\s*closeRowMenu\(false\);\s*item\.run\(\);/);
  // Outside pointerdown and scrolling close it through the one shared closer.
  assert.match(OPERATIONS, /adoRowMenuCloser = function \(event\) \{[\s\S]*closeRowMenu\(false\);\s*\};/);
  assert.match(OPERATIONS, /if \(rowMenu\.contains\(event\.target\)\) return;/);
  assert.match(OPERATIONS, /if \(rowMenuTrigger && rowMenuTrigger\.contains\(event\.target\)\) return;/);
  assert.match(APP, /document\.addEventListener\("pointerdown", function \(e\) \{\s*if \(adoRowMenuCloser\) adoRowMenuCloser\(e\);\s*\}\);/);
  assert.match(OPERATIONS, /linksList\.addEventListener\("scroll", function \(\) \{ closeRowMenu\(false\); \}\);/);
  assert.match(OPERATIONS, /node\.addEventListener\("scroll", function \(\) \{ closeRowMenu\(false\); \}\);/);
  // A redraw closes any open menu before the rows it was attached to go.
  assert.match(DRAW, /closeRowMenu\(false\);\s*linksList\.textContent = "";/);
  // The trigger states its expansion and the closed panel releases the closer.
  assert.match(MENU, /trigger\.setAttribute\("aria-expanded", "true"\);/);
  assert.match(MENU, /closeRowMenu\([^)]*\)[\s\S]*?trigger\.setAttribute\("aria-expanded", "false"\);/);
  assert.match(APP, /adoRowMenuCloser = null;\s*panel = null;/);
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
 * is the mechanism - the table columns stay on one line, the name and Person
 * truncate, the actions button never shrinks - and the panel's own width.
 */
test("nothing in the panel wraps a press away from what it presses", () => {
  const panel = /\.panel--ado-ops \{([^}]*)\}/.exec(STYLE);
  assert.ok(panel, "the operations panel has no width of its own");
  assert.match(panel[1], /width: 46rem/);

  const row = /\.ado__import-row \{([^}]*)\}/.exec(STYLE);
  assert.ok(row, "the import row has no rule");
  assert.match(row[1], /flex-wrap: nowrap/);

  // The five columns are one grid template on the header and every row; the
  // record name and Person are what truncate, and the actions button keeps its
  // square hit area.
  const shared = /\.ado__links-cols,\s*\.ado__links-row \{([^}]*)\}/.exec(STYLE);
  assert.ok(shared, "the table's header and rows have no shared rule");
  assert.match(shared[1], /min-width: 0/);
  assert.match(shared[1], /align-items: baseline/);

  const name = /\.ado__links-name \{([^}]*)\}/.exec(STYLE);
  assert.ok(name, "the record's name has no rule");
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

  // And the last-sync line stays on its press's line rather than dropping below.
  const when = /\.ado__when \{([^}]*)\}/.exec(STYLE);
  assert.ok(when, "the last-sync line has no rule");
  assert.match(when[1], /white-space: nowrap/);
});

test("the list scrolls inside its own section at its bounded height with a sticky header", () => {
  const list = /\.ado__links-list \{([^}]*)\}/.exec(STYLE);
  assert.ok(list, "the list has no rule");
  assert.match(list[1], /max-height: 16rem/);
  assert.match(list[1], /overflow-y: auto/);
  const cols = /\.ado__links-cols \{([^}]*)\}/.exec(STYLE);
  assert.ok(cols, "the sticky column header has no rule");
  assert.match(cols[1], /position: sticky/);
  assert.match(cols[1], /top: 0/);
});

/* --- the old inline rows left -------------------------------------------- */

test("the old inline row buttons and their styles are gone, not dormant", () => {
  assert.doesNotMatch(OPERATIONS, /rowSyncPress|rowUnlinkPress|linkPresses|groupPresses/);
  assert.doesNotMatch(OPERATIONS, /function recordLine\(|function linkBlock\(/);
  assert.doesNotMatch(OPERATIONS, /ado__links-presses/);
  for (const stale of [".ado__links-presses", ".ado__links-records", ".ado__links-arrow",
    ".ado__links-count", ".ado__links-head", ".ado__sync-subhead"]) {
    assert.equal(STYLE.includes(stale + " "), false, "stale CSS " + stale + " is still in the stylesheet");
  }
  assert.doesNotMatch(STYLE, /\.ado__links-record \{/);
  assert.doesNotMatch(STYLE, /\.ado__links-record\.is-archived/);
});
