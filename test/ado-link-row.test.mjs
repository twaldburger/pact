/*
 * The ADO row both panels draw: the work item's id as a link to it, or the
 * words `not linked`.
 *
 * What the row reads, where it points and what it explains on hover is one rule
 * in public/lib/ado.mjs, and ado-import.test.mjs holds its two states. What is
 * checked here is the drawing around it, read out of the script the browser is
 * handed: that an Assignment's panel carries the row and so does an existing
 * Project's - always, linked or not - that a new Project and a new Assignment
 * carry none, that the row itself carries no press at all and that the one
 * press a link offers, `Unlink`, is drawn in the panel's footer where a link
 * exists, and that the row's words are the rule's rather than a second copy in
 * the markup. The stylesheet is read for the one thing a picture would have to
 * say: the link wears the app's ink, not the browser's default.
 *
 * What this cannot do is draw it. Whether the row appears where the script says
 * and the link resolves is checked in the running app, which is where an outcome
 * like that has to be measured; whether a press actually unlinks anything is
 * ado-unlink.test.mjs's business.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LINK_TIP, UNLINK_TIP } from "../public/lib/ado.mjs";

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

const BUILDER = sourceFrom("function adoLinkAnchor(", "function adoUnlinkButton(");
const UNLINK = sourceFrom("function adoUnlinkButton(", "function openProjectPanel(");
const PROJECT = sourceFrom("function openProjectPanel(", "function copyProject(");
const ASSIGNMENT = sourceFrom("function openAssignmentPanel(", "function openNewAssignmentPanel(");
const NEW_ASSIGNMENT = sourceFrom("function openNewAssignmentPanel(", "\n/* --- Sprints panel");

const calls = (source) => source.match(/adoLinkRow\(/g) || [];

/* --- where the row is drawn ---------------------------------------------- */

test("an Assignment's panel carries the ADO row, linked or not", () => {
  assert.equal(calls(ASSIGNMENT).length, 1, "the Assignment panel draws the row once");
  // A live unlinked Assignment's `not linked` gets the inline Link control; a
  // linked or archived one is the read-only row, and Unlink stays in the footer.
  assert.match(ASSIGNMENT,
    /form\.appendChild\(adoLinkRow\(a\.raw\.link, "assignment-ado-link", \{[\s\S]*?linkable: !archived && !hasLink\(a\.raw\.link\),/);
  assert.match(ASSIGNMENT, /assignmentId: a\.id,/);
  assert.match(ASSIGNMENT, /shared: sharedAssignmentCount\(a\.raw\.link, a\.id\),/);
  assert.doesNotMatch(ASSIGNMENT, /adoLinkRow\([^)]*\[/);
  // Not behind a link: an Assignment typed onto the grid says `not linked`,
  // which is what makes the row worth reading on every one of them.
  assert.doesNotMatch(ASSIGNMENT, /if \(a\.raw\.link\)/);
});

/* --- the unlink --------------------------------------------------------- */

test("Unlink is offered wherever a link exists, and draws nothing without one", () => {
  // The condition is the link itself rather than the row's address: a plan
  // whose mapping was removed still holds every link it had, and an unlink is a
  // plan write rather than a call.
  assert.match(UNLINK, /if \(!hasLink\(link\)\) return null;/);
  assert.match(UNLINK, /var press = button\("btn-ghost ado__unlink", "Unlink", function \(\) \{\s*unlinkRecord\(place, recordId\);/);
  // It is one press with no dialog behind it: the action is reversible in one
  // Undo and destroys no plan data, and the title says what it keeps.
  assert.doesNotMatch(UNLINK, /confirm\(/);
  assert.match(UNLINK, /press\.setAttribute\("title", UNLINK_TIP\);/);
  // The sentence itself is the rule's, because two places draw the press now -
  // the record's footer and a row of the operations panel's list - and a second
  // copy is what would drift.
  assert.match(UNLINK_TIP, /^Unlink this record from its Azure DevOps work item: the link and its baseline go,/);
  assert.match(UNLINK_TIP, /One Undo brings it back\.$/);
  // The two calls that draw it are both keyed on the link, so an unlinked
  // record's footer holds no such press. Both dialogs draw it in that footer.
  assert.match(ASSIGNMENT, /var unlink = adoUnlinkButton\("assignment", a\.id, a\.raw\.link\);/);
  assert.match(PROJECT, /var unlink = adoUnlinkButton\("project", project\.id, project\.link\);/);
});

test("the unlink names its record and closes the panel it acted from", () => {
  assert.match(UNLINK, /return api\("POST", "\/api\/ado\/unlink", \{ place: place, id: recordId \}\)/);
  // The panel's copy of the record still carries the link, exactly as it does
  // after a write back, so it closes rather than offering a second press from a
  // record nobody holds. The line is the server's own, so the side that did the
  // unlinking names what it unlinked.
  assert.match(UNLINK, /closePanel\(false\);\s*showToast\(result\.line\);/);
  assert.doesNotMatch(APP, /Unlinked "|Unlinked this/);
});

test("Unlink sits in the footer, carries the record's name and the one sentence saying what it keeps", () => {
  // In line with the family it joins: the visible word is short and an
  // accessible name says which record it unlinks, as Copy, Archive and Delete
  // do.
  assert.match(UNLINK, /press\.setAttribute\("aria-label", "Unlink " \+ place\);/);
  // It explains itself on hover, where this app explains things: the link and
  // its baseline go and every other field stays, which is what makes a
  // confirmation dialog unnecessary. The words are the rule's own constant, not a
  // copy kept here.
  assert.match(UNLINK, /press\.setAttribute\("title", UNLINK_TIP\);/);
  assert.match(UNLINK_TIP, /baseline go, everything else stays as it is\. One Undo brings it back\./);
});

test("the Project's ADO row stays read-only, and no `Write back` exists in either dialog", () => {
  // The Project panel calls the row with no linkable option, so it stays the
  // one line of text and carries no press.
  assert.match(PROJECT, /adoLinkRow\(project\.link, "project-ado-link"\)/);
  assert.doesNotMatch(PROJECT, /ado__linklink|Link\.\.\.|ado__linkfield/);
  // Writing every linked record back is the sync's work now, so the per-item
  // press is gone from both dialogs rather than dimmed or withdrawn - it must
  // not come back quietly through a second copy of the words in the markup.
  for (const [name, source] of Object.entries({ Project: PROJECT, Assignment: ASSIGNMENT })) {
    assert.doesNotMatch(source, /Write back/i, name + " still offers a Write back press");
    assert.doesNotMatch(source, /adoWriteBackButton|ado-write-back|ado__writeback/, name + " still wires one");
  }
  assert.doesNotMatch(APP, /adoWriteBackButton|ado__writeback/);
});

test("a live unlinked Assignment's ADO row draws Link... and its one inline item field", () => {
  assert.match(BUILDER, /if \(opts\.linkable\) \{/);
  assert.match(BUILDER, /button\("btn-ghost ado__linklink", "Link\.\.\.", function \(\) \{ openField\(\); \}\)/);
  assert.match(BUILDER, /open\.id = "assignment-ado-link-open";/);
  assert.match(BUILDER, /open\.setAttribute\("title", LINK_TIP\);/);
  // The same field shape and paste rule as the operations panel's import field.
  assert.match(BUILDER, /field\.id = "assignment-ado-link-input";/);
  assert.match(BUILDER, /field\.spellcheck = false;/);
  assert.match(BUILDER, /field\.setAttribute\("placeholder", "12345 or a work item URL"\);/);
  assert.match(BUILDER, /field\.setAttribute\("title", LINK_TIP\);/);
  assert.match(BUILDER, /var reading = readWorkItemId\(field\.value\);/);
  assert.match(BUILDER, /button\("btn-primary", "Link", function \(\) \{ submitLink\(\); \}\)/);
  assert.match(BUILDER, /api\("POST", "\/api\/ado\/link", \{ assignmentId: opts\.assignmentId, id: reading\.id \}\)/);
  // Enter submits, Escape closes without closing the panel.
  assert.match(BUILDER, /if \(event\.key === "Enter"\) \{[\s\S]*?submitLink\(\);/);
  assert.match(BUILDER, /else if \(event\.key === "Escape"\) \{[\s\S]*?closeField\(\);/);
  // The hover wording says only the title syncs; dates and iteration never do.
  assert.match(LINK_TIP, /keeps its name, dates, share, tags, note and Person/);
  assert.match(LINK_TIP, /title only/);
  assert.match(LINK_TIP, /dates and iteration are never compared or written/);
  assert.match(LINK_TIP, /12345/);
});

test("an existing Project's panel carries it too, and a new Project's does not", () => {
  assert.equal(calls(PROJECT).length, 1, "the Project panel draws the row once");
  // A Project read and saved in the panel is the one that may have a link; a
  // new Project has nothing to link yet. The row is the link alone, and the
  // Press that acts on it is in the footer.
  assert.match(PROJECT, /if \(editing\) \{\s*form\.appendChild\(adoLinkRow\(project\.link, "project-ado-link"\)\);\s*\}/);
});

test("a new Assignment carries no ADO row: nothing imported it", () => {
  assert.equal(calls(NEW_ASSIGNMENT).length, 0);
});

test("both panels name the row the same way, and the rule supplies its words", () => {
  assert.equal((BUILDER.match(/formRow\("ADO"/g) || []).length, 1);
  // The type, the id, `not linked` and the facts the row explains are the
  // rule's: the script draws what it is handed rather than keeping a second copy
  // that could drift from the one the tests hold.
  assert.doesNotMatch(APP, /"not linked"/);
  assert.doesNotMatch(APP, /its dates are assumed/);
  assert.match(BUILDER, /var row = linkRow\(link, adoState && adoState\.mapping, sharedCount\);/);
  assert.match(BUILDER, /if \(row\.type\) node\.appendChild\(document\.createTextNode\(row\.type \+ " "\)\);/);
  assert.match(BUILDER, /anchor\.textContent = row\.text;/);
  assert.match(BUILDER, /node\.setAttribute\("title", row\.title\);/);  // The row's own element is the span, so an unlinked record's words have it too.
  assert.match(BUILDER, /var node = el\("span", "ado__link"\);/);
});

/* --- the link itself ------------------------------------------------------ */

test("the id opens the work item in a new tab, while the type stays plain text", () => {
  // Only the id is an anchor, so the word before it never looks like the thing
  // to press.
  assert.match(BUILDER, /var anchor = el\("a", "ado__link__item"\);/);
  assert.match(BUILDER, /anchor\.href = row\.href;/);
  assert.match(BUILDER, /anchor\.target = "_blank";/);
  assert.match(BUILDER, /anchor\.rel = "noopener noreferrer";/);
  // The row is a span in both states, so `not linked` is not a link to nothing
  // and takes no tab stop.
  assert.match(BUILDER, /if \(!row\.linked\) \{/);
  assert.match(BUILDER, /node\.classList\.add\("ado__link--none"\);/);
});

/* --- how it is drawn ----------------------------------------------------- */

test("the id wears the app's ink rather than the browser's default", () => {
  const item = /\.ado__link__item \{([^}]*)\}/.exec(STYLE);
  assert.ok(item, "the link has no style of its own");
  assert.match(item[1], /color: var\(--ink\)/);
  assert.match(item[1], /text-decoration: underline/);
  // The words for a record with no link are quiet, not a warning: an absent
  // work item is a fact about the record rather than an error in it, and there
  // is nothing underlined because there is nowhere to go.
  const none = /\.ado__link--none \{([^}]*)\}/.exec(STYLE);
  assert.ok(none, "`not linked` has no style of its own");
  assert.match(none[1], /color: var\(--ink-soft\)/);
  assert.doesNotMatch(none[1], /text-decoration: underline/);
});

test("the row has no press group of its own, and `Unlink` never shrinks", () => {
  // The group went with the presses it held, so a reader of the row finds one
  // line of text and no controls tucked to its right.
  assert.doesNotMatch(STYLE, /\.ado__row\b/);
  assert.doesNotMatch(STYLE, /ado__writeback/);
  const unlink = /\.ado__unlink \{([^}]*)\}/.exec(STYLE);
  assert.ok(unlink, "`Unlink` has no style of its own");
  assert.match(unlink[1], /flex: none/);
  // It is never withdrawn, because it exists only while a link does: a dimmed
  // `Unlink` would be a press that says the record is linked and cannot be
  // unlinked, which is no state the app has.
  assert.doesNotMatch(STYLE, /\.ado__unlink\[[^\]]*\]/);
});
