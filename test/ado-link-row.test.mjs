/*
 * The ADO row both panels draw: the work item's id as a link to it, or the
 * words `not linked`.
 *
 * What the row reads, where it points and what it explains on hover is one rule
 * in public/lib/ado.mjs, and ado-import.test.mjs holds its two states. What is
 * checked here is the drawing around it, read out of the script the browser is
 * handed: that an Assignment's panel carries the row and so does an existing
 * Project's - always, linked or not - that a new Project and a new Assignment
 * carry none, that the anchor is given the new-tab attributes and no other
 * window's opener, that the row's presses - the write back and the detach - sit
 * in one group and are drawn only where they act, and that the row's words are
 * the rule's rather than a second copy in the markup. The stylesheet is read for
 * the one thing a picture would have to say: the link wears the app's ink, not
 * the browser's default.
 *
 * What this cannot do is draw it. Whether the row appears where the script says
 * and the link resolves is checked in the running app, which is where an outcome
 * like that has to be measured; whether a press actually detaches anything is
 * ado-detach.test.mjs's business.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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

const BUILDER = sourceFrom("function adoLinkRow(", "function adoDetachButton(");
const DETACH = sourceFrom("function adoDetachButton(", "function openProjectPanel(");
const PROJECT = sourceFrom("function openProjectPanel(", "function copyProject(");
const ASSIGNMENT = sourceFrom("function openAssignmentPanel(", "function openNewAssignmentPanel(");
const NEW_ASSIGNMENT = sourceFrom("function openNewAssignmentPanel(", "\n/* --- Sprints panel");

const calls = (source) => source.match(/adoLinkRow\(/g) || [];

/* --- where the row is drawn ---------------------------------------------- */

test("an Assignment's panel carries the ADO row, linked or not", () => {
  assert.equal(calls(ASSIGNMENT).length, 1, "the Assignment panel draws the row once");
  // The row is drawn with the presses that act on the work item beside it: the
  // write back where there is one - an archived Assignment is history and offers
  // none - and the detach wherever a link exists, whatever the record's state.
  assert.match(ASSIGNMENT,
    /adoLinkRow\(a\.raw\.link, "assignment-ado-link", \[\s*archived \? null : adoWriteBackButton\(a\),\s*adoDetachButton\("assignment", a\.id, a\.raw\.link\)\s*\]\)/);
  // Not behind a link: an Assignment typed onto the grid says `not linked`,
  // which is what makes the row worth reading on every one of them.
  assert.doesNotMatch(ASSIGNMENT, /if \(a\.raw\.link\)/);
});

/* --- the detach --------------------------------------------------------- */

test("Detach is offered wherever a link exists, and draws nothing without one", () => {
  // The condition is the link itself rather than the row's address: a plan
  // whose mapping was removed still holds every link it had, and a detach is a
  // plan write rather than a call.
  assert.match(DETACH, /if \(!hasLink\(link\)\) return null;/);
  assert.match(DETACH, /var press = button\("btn-ghost ado__detach", "Detach", function \(\) \{\s*detachRecord\(place, recordId\);/);
  // It is one press with no dialog behind it: the action is reversible in one
  // Undo and destroys no plan data, and the title says what it keeps.
  assert.doesNotMatch(DETACH, /confirm\(/);
  assert.match(DETACH, /press\.setAttribute\("title", "Detach this record from its Azure DevOps work item: the link and its " \+/);
  // The two calls that draw it are both keyed on the link, so an unlinked
  // record's row is the words alone.
  assert.match(ASSIGNMENT, /adoDetachButton\("assignment", a\.id, a\.raw\.link\)/);
  assert.match(PROJECT, /adoDetachButton\("project", project\.id, project\.link\)/);
});

test("the detach names its record and closes the panel it acted from", () => {
  assert.match(DETACH, /return api\("POST", "\/api\/ado\/detach", \{ place: place, id: recordId \}\)/);
  // The panel's copy of the record still carries the link, exactly as it does
  // after a write back, so it closes rather than offering a second press from a
  // record nobody holds. The line is the server's own, so the side that did the
  // detaching names what it detached.
  assert.match(DETACH, /closePanel\(false\);\s*showToast\(result\.line\);/);
  assert.doesNotMatch(APP, /Detached "|Detached this/);
});

test("the write back's press is drawn only while a link exists, and an archived Assignment offers none", () => {
  const press = sourceFrom("function adoWriteBackButton(", "function writeBackAssignment(");
  // No link, no press: the row already reads `not linked`, so a press that cannot
  // act would only repeat it. A detach therefore makes `Write back` disappear
  // rather than dim, and the detach's own press goes by the same rule.
  assert.match(press, /if \(!hasLink\(a\.raw\.link\)\) return null;/);
  assert.match(APP, /function adoDetachButton\(place, recordId, link\) \{\s*if \(!hasLink\(link\)\) return null;/);
  // Its state is the rule's, not a second copy in the markup: the words, the
  // reason and whether it may be pressed all come from writeBackState.
  assert.match(press, /var state = writeBackState\(a\.raw\.link\);/);
  assert.match(press, /press\.setAttribute\("title", state\.title\);/);
  // Withdrawn with aria-disabled and `.is-disabled`, exactly as the bar's ADO
  // button is: still focusable, still a button, still carrying its reason.
  assert.match(press, /press\.setAttribute\("aria-disabled", state\.enabled \? "false" : "true"\);/);
  assert.match(press, /press\.classList\.toggle\("is-disabled", !state\.enabled\);/);
  assert.doesNotMatch(press, /press\.disabled =/);
  // A press while withdrawn explains itself and calls nothing.
  assert.match(press, /if \(!state\.enabled\) \{\s*showToast\(state\.title\);/);
  // The press is drawn by the row rather than beside it, so the action travels
  // with the thing it acts on, and it wraps as one group so a row too narrow
  // for both presses does not split them around the work item's id.
  assert.match(BUILDER, /cell = el\("span", "ado__row"\);/);
  assert.match(BUILDER, /var group = el\("span", "ado__row__actions"\);/);
  assert.match(BUILDER, /group\.appendChild\(action\);/);
});

test("an existing Project's panel carries it too, and a new Project's does not", () => {
  assert.equal(calls(PROJECT).length, 1, "the Project panel draws the row once");
  // A Project read and saved in the panel is the one that may have a link; a
  // new Project has nothing to link yet. A Project's link has no write back of
  // its own, so `Detach` is the only press its row carries.
  assert.match(PROJECT, /if \(editing\) \{\s*form\.appendChild\(adoLinkRow\(project\.link, "project-ado-link", \[\s*adoDetachButton\("project", project\.id, project\.link\)\s*\]\)\);\s*\}/);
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
  assert.match(BUILDER, /var row = linkRow\(link, adoState && adoState\.mapping\);/);
  assert.match(BUILDER, /if \(row\.type\) node\.appendChild\(document\.createTextNode\(row\.type \+ " "\)\);/);
  assert.match(BUILDER, /anchor\.textContent = row\.text;/);
  assert.match(BUILDER, /node\.setAttribute\("title", row\.title\);/);
  // The row's own element is the span, so an unlinked record's words have it too.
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
  assert.match(BUILDER, /if \(row\.linked\) \{/);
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

test("the row's two presses sit in one group on its right, and neither shrinks", () => {
  const actions = /\.ado__row__actions \{([^}]*)\}/.exec(STYLE);
  assert.ok(actions, "the row's presses have no group of their own");
  assert.match(actions[1], /display: flex/);
  assert.match(actions[1], /flex: none/);
  const detach = /\.ado__detach \{([^}]*)\}/.exec(STYLE);
  assert.ok(detach, "`Detach` has no style of its own");
  assert.match(detach[1], /flex: none/);
  // It is never withdrawn, because it exists only while a link does: a dimmed
  // `Detach` would be a press that says the record is linked and cannot be
  // detached, which is no state the app has.
  assert.doesNotMatch(STYLE, /\.ado__detach\[[^\]]*\]/);
});
