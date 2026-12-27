/*
 * The connection's two doors: the settings under Settings and the operations in
 * the top bar.
 *
 * One panel held both kinds of thing - the URL, the mapping rows and the
 * authentication note beside an import - and sync, which is an operation with a
 * diff rather than a setting, would have made that worse. So each door opens
 * exactly one kind, and what is checked here is that the split is real in the
 * script the browser is handed: the settings panel holds configuration and no
 * import control at all, the operations panel holds the import and nothing
 * about URLs, authentication or mapping levels, and the bar's button is the
 * operations' door and never the settings'.
 *
 * The button's own state is a rule in public/lib/ado.mjs, and ado.test.mjs holds
 * it in its three states. What is checked here is the wiring around it: that it
 * is withheld with `aria-disabled` and never with `disabled`, that the words for
 * why come from that one rule rather than a second copy in the markup, that a
 * press while it is withheld explains itself and calls nothing, and that it is
 * opened with the same /api/ado state the settings panel reads rather than a
 * second fetch. What this cannot do is press the button: that is checked against
 * the running app.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ADO_CONNECT_FIRST, ADO_AUTH_NOTE } from "../public/lib/ado.mjs";

const APP = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const TOPBAR = readFileSync(new URL("../public/lib/topbar.mjs", import.meta.url), "utf8");
const FEATURES = readFileSync(new URL("../docs/features.md", import.meta.url), "utf8");

// One span of the script, from its opening marker to the marker that follows.
function sourceFrom(startMarker, endMarker) {
  const start = APP.indexOf(startMarker);
  assert.ok(start >= 0, startMarker + " is not in the script");
  const end = APP.indexOf(endMarker, start);
  assert.ok(end > start, endMarker + " does not follow " + startMarker);
  return APP.slice(start, end);
}

const SETTINGS = sourceFrom("function openAdoSettingsPanel(", "\n/* --- the Azure DevOps operations panel");
const OPERATIONS = sourceFrom("function openAdoOperationsPanel(", "\n/* --- the bar's ADO button");
const BAR = sourceFrom("/* --- the bar's ADO button", "\nfunction levelPicker(");
const OPTIONS_ROW = sourceFrom("function buildAdoItem(", "\nfunction updateAdoItem(");

// Every element id a panel gives one of its own controls, in source order.
function idsOf(source) {
  return [...source.matchAll(/\.id = "(ado-[a-z-]+)";/g)].map((match) => match[1]);
}

/* --- the settings panel -------------------------------------------------- */

test("the settings hold configuration, and every control of it", () => {
  // The URL, the mapping's two lists, the read-only authentication note, and
  // the lines that report the extra certificates and the last test connection.
  assert.deepEqual(idsOf(SETTINGS), [
    "ado-url",
    "ado-project-levels",
    "ado-assignment-levels",
    "ado-auth-note",
    "ado-certificates-line",
    "ado-connection-line",
    "ado-test",
    "ado-save"
  ]);
  // The footer belongs to configuration, and the import is not in it.
  assert.match(SETTINGS, /button\("btn-ghost", "Test connection", runTest\)/);
  assert.match(SETTINGS, /saveButton\("Save mapping", saveMapping\)/);
  assert.match(SETTINGS, /var foot = el\("div", "panel__foot"\);/);
  // No token field, action, state line or route survives in the settings.
  assert.doesNotMatch(SETTINGS, /ado-token|tokenInput|saveToken|clearToken|ado\/token/i);
});

test("no import control survives in the settings panel", () => {
  assert.doesNotMatch(SETTINGS, /ado-import/);
  assert.doesNotMatch(SETTINGS, /\/api\/ado\/import/);
  assert.doesNotMatch(SETTINGS, /runImport|acceptOffer|readWorkItemId|importLine/);
  assert.doesNotMatch(SETTINGS, /"Import"|Import one work item/);
  // Nor does the panel offer a way into the operations: the two doors are
  // separate ones, each opened from the bar or the menu.
  assert.doesNotMatch(SETTINGS, /openAdoOperationsPanel/);
});

test("opening the settings panel runs no automatic Test connection", () => {
  // The panel reads /api/ado (mapping only) on open and waits for the explicit
  // Test connection press; no token check or auto-run survives.
  assert.doesNotMatch(SETTINGS, /runTest\(\);/);
  assert.doesNotMatch(SETTINGS, /token\.present/);
  assert.doesNotMatch(SETTINGS, /Test connection.*openPanel|openPanel[\s\S]*runTest\(\)/);
});

/* --- the operations panel ------------------------------------------------ */

test("the settings hold two lists, and the tag row is gone entirely", () => {
  assert.equal((SETTINGS.match(/levelPicker\(/g) || []).length, 2, "the panel does not draw exactly two lists");
  assert.match(SETTINGS, /form\.appendChild\(formRow\("Project", projectLevels\.node, ADO_ROW_TIPS\.project\)\);/);
  assert.match(SETTINGS, /form\.appendChild\(formRow\("Assignment", assignmentLevels\.node, ADO_ROW_TIPS\.assignment\)\);/);
  // No tag slot in the settings: no control, no id, no explanation.
  assert.doesNotMatch(SETTINGS, /tagLevel|tag-level|ADO_ROW_TIPS\.tag/);
  assert.doesNotMatch(SETTINGS, /formRow\("Tag"/);
});

test("the mapping is chosen from two dropdowns, and the checkbox stack is gone", () => {
  // The control is the alias's own: one closed field per list, opening the tick
  // list the tag field opens, rather than ten native boxes down the panel.
  assert.match(SETTINGS, /var projectLevels = levelPicker\("Project work-item types"\);/);
  assert.match(SETTINGS, /var assignmentLevels = levelPicker\("Assignment work-item types"\);/);
  assert.doesNotMatch(APP, /levelTicks/);
  assert.doesNotMatch(APP, /ado__level/);
  assert.doesNotMatch(SETTINGS, /checkbox/);
  // Nor a label wrapping a box: the row's own label is the only label, and the
  // field is the row's one control, so the two cannot sit side by side.
  assert.doesNotMatch(APP, /el\("label", "ado__level"\)/);
});

test("the operations hold the import, the whole-plan sync and the record list", () => {
  assert.deepEqual(idsOf(OPERATIONS), [
    "ado-import-id",
    "ado-import",
    "ado-import-line",
    "ado-import-offer",
    "ado-import-offer-alt",
    "ado-import-person",
    "ado-import-person-go",
    "ado-sync",
    "ado-sync-apply",
    "ado-last-sync",
    "ado-sync-line",
    "ado-links-toggle",
    "ado-link-count",
    "ado-link-list",
    "ado-row-menu"
  ]);
  // The press, the one work item per press, and the flags the offers and the
  // Person choice send - never a create-Person request.
  assert.match(OPERATIONS, /button\("btn-ghost", "Import", function \(\) \{ runImport\(\); \}\)/);
  assert.match(OPERATIONS, /api\("POST", "\/api\/ado\/import", \{/);
  assert.match(OPERATIONS, /id: reading\.id,/);
  assert.match(OPERATIONS, /addAnother: importFlags\.addAnother === true/);
  assert.match(OPERATIONS, /personId: importFlags\.personId/);
  assert.match(OPERATIONS, /useProject: importFlags\.useProject === true/);
  assert.match(OPERATIONS, /copyProject: importFlags\.copyProject === true/);
  assert.doesNotMatch(OPERATIONS, /createPerson|create-person/);
  // The offer's own presses: one for the choice it names, one for the copy it
  // offers beside it.
  assert.match(OPERATIONS, /if \(asCopy\) return runImport\(\{ copyProject: true \}\);/);
  assert.match(OPERATIONS, /if \(offer\.kind === "link-another"\) return runImport\(\{ addAnother: true \}\);/);
  assert.match(OPERATIONS, /if \(offer\.kind === "use-project"\) return runImport\(\{ useProject: true \}\);/);
  assert.match(OPERATIONS, /offerAltButton\.textContent = offer && offer\.altLabel \? offer\.altLabel : "";/);
  // The Person chooser: a dropdown of every live Person and a press that sends
  // the chosen id, with a refusal when nothing is chosen.
  assert.match(OPERATIONS, /if \(result && result\.kind === "choose-person"\) \{/);
  assert.match(OPERATIONS, /personSelect\.id = "ado-import-person";/);
  assert.match(OPERATIONS, /personChoice\.people\.forEach\(function \(person\) \{/);
  assert.match(OPERATIONS, /runImport\(\{ personId: id \}\);/);
  assert.match(OPERATIONS, /Choose a Person to import onto\./);
  // Its own line, drawn from the shared rules' words, and the level decides
  // which of the two lines it is.
  assert.match(OPERATIONS, /result\.kind === "project" \? projectImportLine\(result\.facts\) : importLine\(result\.facts\)/);
});

test("nothing about the address, the authentication note or the mapping levels is in the operations", () => {
  assert.doesNotMatch(OPERATIONS, /ado-url|ado-auth-note|ado-project-level|ado-assignment-level|ado-tag-level/);
  assert.doesNotMatch(OPERATIONS, /ado-connection-line|ado-test|ado-save/);
  assert.doesNotMatch(OPERATIONS, /addressFromUrl|authenticationNoteLine|connectionLine|adoRefusals|fillTypeSelect|adoUrlFor/);
  assert.doesNotMatch(OPERATIONS, /"Test connection"|"Save mapping"|"URL"|"Token"/);
});

test("each panel keeps the status lines that are its own", () => {
  // The authentication note and the last test connection are configuration
  // feedback and stay with the settings; the import's line reports one
  // operation.
  assert.match(SETTINGS, /drawLine\(authNoteLine, authenticationNoteLine\(\)\)/);
  assert.ok(SETTINGS.includes("authenticationNoteLine"), "the settings panel does not draw the authentication note");
  assert.match(SETTINGS, /connectionLine\(\{/);
  assert.match(OPERATIONS, /var importStateLine = el\("p", "ado__line ado__importstate"\);/);
  // One tone for a good import and none for a refusal that carries an offer;
  // every other refusal is the panel's error line, never this one's words.
  assert.match(OPERATIONS, /className: "ado__line ado__importstate is-ok"/);
  assert.doesNotMatch(OPERATIONS, /ado__importstate is-failed/);
});

test("the settings panel shows the loaded certificates as a quiet display line only", () => {
  // Drawn from the state the server sends, right after the authentication
  // note, and hidden by drawLine when there is none. It is display only: no
  // field, no press and no effect on any call.
  assert.match(SETTINGS, /var extraCertificates = state\.extraCertificates \|\| "";/);
  assert.match(SETTINGS, /certificateStateLine\.id = "ado-certificates-line";/);
  assert.match(SETTINGS, /drawLine\(certificateStateLine, extraCertificatesLine\(extraCertificates\)\)/);
  const authAt = SETTINGS.indexOf('authNoteLine.id = "ado-auth-note";');
  const certAt = SETTINGS.indexOf('certificateStateLine.id = "ado-certificates-line";');
  const connectionAt = SETTINGS.indexOf('connectionStateLine.id = "ado-connection-line";');
  assert.ok(authAt >= 0 && authAt < certAt && certAt < connectionAt,
    "the certificate line sits between the authentication note and the connection line");
  assert.doesNotMatch(SETTINGS, /formRow\("(Extra )?[Cc]ertificate/);
  assert.doesNotMatch(SETTINGS, /NODE_EXTRA_CA_CERTS/);
  assert.match(SETTINGS, /authenticationNoteLine\(\)/);
});

/* --- the button in the bar ---------------------------------------------- */

test("the button keeps its original place before Today and the zoom group", () => {
  const instrumentsAt = TOPBAR.indexOf('<div class="topbar__instruments">');
  assert.ok(instrumentsAt >= 0, "the bar has no instruments group");
  const instruments = TOPBAR.slice(instrumentsAt);
  const button = instruments.indexOf('id="ado-operations"');
  const today = instruments.indexOf('id="today"');
  const zoom = instruments.indexOf('class="zoom"');
  assert.ok(button >= 0 && today >= 0 && zoom >= 0, "the instruments group is missing ADO, Today or Zoom");
  assert.ok(button < today && today < zoom,
    "the ADO button belongs before Today and the zoom group in the original order");
  // A word, because the surface has no glyph of its own, and the full name for
  // a reader who cannot see the abbreviation's shape. The word sits in a span
  // of its own because it is the one all-caps label in the bar, and the caps
  // are what --optical-caps corrects; the test for that is in style.test.mjs.
  assert.match(TOPBAR, /id="ado-operations"\s+aria-disabled="true" aria-label="Azure DevOps operations"><span class="ghost__caps">ADO<\/span><\/button>/);
});

test("the bar mounts the button withheld, and carries no copy of the words", () => {
  // Withheld until the plan's own state is read: a button that invites a press
  // which cannot work is what the split is meant to avoid.
  assert.match(TOPBAR, /id="ado-operations"\s+aria-disabled="true"/);
  // The reason is a rule, worded once, in public/lib/ado.mjs. The markup states
  // none of it, so the sentence cannot drift from the rule that decides it.
  assert.doesNotMatch(TOPBAR, /Connect PACT to Azure DevOps first/);
  assert.doesNotMatch(TOPBAR, /no token is|no mapping/);
});

test("the button is withheld with aria-disabled, never with disabled", () => {
  assert.match(BAR, /adoOperationsButton\.setAttribute\("aria-disabled", state\.enabled \? "false" : "true"\)/);
  // A natively disabled button takes no focus and its tooltip is unreliable, so
  // neither is used: the press and the focus both stay.
  assert.doesNotMatch(BAR, /adoOperationsButton\.disabled/);
  assert.doesNotMatch(TOPBAR, /id="ado-operations"[^>]*\sdisabled/);
  // It is drawn as unavailable the way the Today control is when its action is
  // withdrawn: one class the stylesheet already holds.
  assert.match(BAR, /adoOperationsButton\.classList\.toggle\("is-disabled", !state\.enabled\)/);
});

test("the title carries the reason, in the state's own words", () => {
  assert.match(BAR, /adoOperationsButton\.title = state\.title;/);
  assert.match(BAR, /return adoOperationState\(state\.mapping\);/);
});

test("a press while withdrawn explains itself and does nothing else", () => {
  const handler = BAR.slice(
    BAR.indexOf('adoOperationsButton.addEventListener("click"'),
    BAR.indexOf("function currentAdoOperationState(")
  );
  assert.ok(handler.length > 0, "the button has no press handler");
  // The explanation is the app's toast, which carries role="alert", so a press
  // from the keyboard is announced as well as one from the mouse.
  assert.match(handler, /if \(!state\.enabled\) \{\s*showToast\(state\.title\);\s*return;\s*\}/);
  // Nothing is sent and no panel is opened on that branch: the slice from the
  // guard to its return holds no call at all.
  const guard = handler.slice(handler.indexOf("if (!state.enabled)"), handler.indexOf("return;") + "return;".length);
  assert.doesNotMatch(guard, /api\(|refresh|openAdoOperationsPanel|openPanel/);
  // Only an enabled button opens the operations, and it is always these.
  assert.match(handler, /openAdoOperationsPanel\(adoOperationsButton\);/);
});

test("the button's state follows the plan, on the one fetch the panel uses", () => {
  const load = sourceFrom("function loadAdoState(", "\n// The active file is the server's to know");
  assert.equal((load.match(/api\("GET", "\/api\/ado"\)/g) || []).length, 1, "one fetch serves the menu, the panel and the button");
  assert.match(load, /updateAdoItem\(\);\s*updateAdoOperationsButton\(\);/);
  // A saved mapping answers with the whole state, so the button moves with it
  // rather than waiting for a reload.
  assert.match(SETTINGS, /adoState = next;\s*updateAdoItem\(\);\s*updateAdoOperationsButton\(\);/);
});

/* --- the two doors, and the menu's row ---------------------------------- */

test("the Settings row opens the settings, and only the settings", () => {
  assert.match(OPTIONS_ROW, /openAdoSettingsPanel\(btn\);/);
  assert.doesNotMatch(OPTIONS_ROW, /openAdoOperationsPanel/);
  // The row is the settings' door: it is the only opener of that panel.
  assert.equal((APP.match(/openAdoSettingsPanel\(/g) || []).length, 2,
    "the settings panel is opened from the menu row and from its own definition only");
});

test("the two lines of prose that name the doors name them right", () => {
  assert.match(FEATURES, /## The Azure DevOps settings/);
  assert.match(FEATURES, /## Importing a work item/);
  // The operations section says where the button is and what withholds it.
  const start = FEATURES.indexOf("## Importing a work item");
  const end = FEATURES.indexOf("\n## ", start + 1);
  const section = FEATURES.slice(start, end === -1 ? FEATURES.length : end);
  assert.match(section, /Where the controls are/);
  assert.match(section, /`ADO` button in the top bar/);
  assert.match(section, /sits between the\s+`Plan`\/`Report` switch and the Filter, before `Today` and the zoom group/);
  assert.match(section, /`aria-disabled` rather\s+than `disabled`/);
  // The withheld button's reason, as the rule words it rather than as it was
  // once retyped here: the prose quotes one ellipsis character, not three full
  // stops, and a copy of the sentence could not have known that.
  assert.ok(section.includes(ADO_CONNECT_FIRST), "the section does not quote the withheld button's reason verbatim");
  assert.match(section, /a mapping in the plan/);
  assert.doesNotMatch(section, /and\*\* a token/);
});

test("a run's findings land on the work-item row they are about", () => {
  // A move, a Project the plan does not have, a refusal and an item that
  // answered 404 are all laid on the work item's own row rather than collected
  // into a second list: the row is what a person points at, so it is where a
  // run's answer about that work item is read.
  assert.match(OPERATIONS, /function adoptResults\(payload, workItemIds\) \{/);
  assert.match(OPERATIONS, /var state = stateOf\(move\.workItemId\);/);
  assert.match(OPERATIONS, /state\.lines\.push\(\{ text: move\.move, tone: "" \}\);/);
  assert.match(OPERATIONS, /stateOf\(entry\.workItemId\)\.lines\.push\(\{ text: entry\.message, tone: "is-failed" \}\);/);
  assert.match(OPERATIONS, /state\.gone = entry;/);
  // A move's row is the rule's own words - `moved from X to Y`, its Projects both
  // named - and the sentence saying it happens only when the run is applied.
  assert.match(OPERATIONS, /state\.lines\.push\(\{ text: move\.message, tone: "" \}\);/);
  // A Project the plan does not have is a failed-toned line and no press: there
  // is nothing to press, because a sync never creates the Project.
  assert.match(OPERATIONS, /function adoptResults\(payload, workItemIds\) \{[\s\S]*\(payload\.missing \|\| \[\]\)/);
});

test("a gone item's row stays, flagged, with Sync withheld and Unlink kept", () => {
  // A work item that answered 404 is not touched and is not dropped from the
  // tree: its row is marked, carries the run's own sentence, withholds Sync
  // with the gone refusal title and keeps the Unlink that ends a link without
  // touching the record.
  assert.match(OPERATIONS, /if \(state && state\.gone\) flags\.push\("Gone"\);/);
  assert.match(OPERATIONS, /function goneSyncTitle\(\) \{\s*return "This work item is gone from Azure DevOps; Sync is withheld\.";/);
  assert.match(OPERATIONS, /if \(gone\) \{ refuseSync\(goneSyncTitle\(\), ids\); return; \}/);
  assert.match(OPERATIONS, /disabled: !connection\.enabled \|\| gone,/);
  assert.match(OPERATIONS, /label: "Unlink this " \+ \(record\.kind === "project" \? "Project" : "Assignment"\)/);
  // It posts the plan write that unlinks, and nothing else: no confirmation
  // dialog, and no call to Azure DevOps. Single unlinks keep the one-record
  // route and group unlinks send the batch `records` array.
  assert.match(OPERATIONS, /function unlinkOne\(place, id\) \{\s*return api\("POST", "\/api\/ado\/unlink", \{ place: place, id: id \}\)/);
  assert.match(OPERATIONS, /function unlinkBatch\(records\) \{\s*return api\("POST", "\/api\/ado\/unlink", \{ records: records \}\)/);
  assert.doesNotMatch(OPERATIONS, /confirm\(/);
  // Then the plan as the store holds it and the list read again, because the
  // record is no longer linked and its row must come from the server's answer
  // rather than from a redraw the panel did itself.
  assert.match(OPERATIONS, /return refresh\(\{ keepPanel: true \}\)\.then\(loadLinks\);/);
});

test("a move counts as something to apply, and a run that moved a record reads as good", () => {
  // Apply appears when a move is the only thing on offer: the press applies it
  // like any field, in the same plan write.
  assert.match(OPERATIONS, /syncAnswered\(payload\) \+ moves\.length > 0;/);
  assert.match(OPERATIONS, /var moves = \(payload && payload\.moves\) \|\| \[\];/);
  assert.match(OPERATIONS, /return \(Number\(applied\.fromAdo\) \|\| 0\) \+ \(Number\(applied\.toAdo\) \|\| 0\) \+/);
});
