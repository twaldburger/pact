/*
 * PACT's keyboard and assistive-technology rules, held without a browser: the
 * modal panel contract, programmatic form labels and descriptions, focus
 * restoration by stable identity, the Filter's focus ring and popover, the
 * report's uniquely named copy controls, the block selection state, the save
 * status live region, and the Focus-first clipboard and Delete keys. The
 * running-app measurements live in accessibility-measured.test.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { topbarMarkup, reportDisabledControlIds } from "../public/lib/topbar.mjs";

const APP = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const STYLE = readFileSync(new URL("../public/style.css", import.meta.url), "utf8");
const FEATURES = readFileSync(new URL("../docs/features.md", import.meta.url), "utf8");
const TOP_BAR_LEAVES = [
  "top-bar.md",
  "save-status.md",
  "panels-and-drawer.md"
].map((file) => readFileSync(new URL("../docs/features/" + file, import.meta.url), "utf8")).join("\n");

function sourceFrom(startMarker, endMarker) {
  const start = APP.indexOf(startMarker);
  assert.ok(start >= 0, startMarker + " is not in the script");
  const end = APP.indexOf(endMarker, start);
  assert.ok(end > start, endMarker + " does not follow " + startMarker);
  return APP.slice(start, end);
}

/* --- the accessible top bar ---------------------------------------------- */

test("the save status is a polite status live region", () => {
  const bar = topbarMarkup("plan");
  assert.match(bar, /<span class="topbar__save" id="save-status" role="status" aria-live="polite" aria-atomic="true">Saved<\/span>/);
  assert.match(bar, /<span class="topbar__save" id="save-status"[^>]*role="status"/);
});

test("the New assignment panel opens from the keyboard with N, not a top-bar button", () => {
  const bar = topbarMarkup("plan");
  assert.doesNotMatch(bar, /id="new-assignment"/);
  assert.equal(reportDisabledControlIds().includes("new-assignment"), false);
  const handler = sourceFrom("function onNewAssignmentKey(e) {", "\nfunction onClipboardPointerMove(ev) {");
  assert.match(handler, /if \(isReport \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey \|\| e\.shiftKey\) return;/);
  assert.match(handler, /e\.key\.toLowerCase\(\) !== "n"/);
  assert.match(handler, /openNewAssignmentPanel\(null, null, null, trigger\);/);
  assert.match(APP, /document\.addEventListener\("keydown", onNewAssignmentKey\);/);
});

test("the Filter Look in popover has accurate disclosure attributes and a Focus ring", () => {
  const bar = topbarMarkup("plan");
  const button = bar.match(/<button[^>]*id="filter-scope"[^>]*>/);
  assert.ok(button, "the Look in button is missing");
  assert.match(button[0], /aria-expanded="false"/);
  assert.match(button[0], /aria-controls="filter-scopes"/);
  assert.doesNotMatch(button[0], /aria-haspopup="true"/, "the Look in disclosure still claims a menu popup");
  assert.match(bar, /<div class="filter__scopes" id="filter-scopes" role="group" aria-label="Look in" hidden>/);
  // The field keeps the visible ring on the whole Filter control.
  assert.match(STYLE, /\.filter__input:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--ink\)/);
  // Escape on the button or inside the popover closes it and returns focus to
  // the button; focus leaving the Filter closes it too.
  const initFilter = sourceFrom("function initFilter() {", "\n/* --- sort controls");
  assert.match(initFilter, /filterScopeBtn\.addEventListener\("keydown", function \(e\) \{\s*if \(e\.key !== "Escape" \|\| filterScopesEl\.hidden\) return;/);
  assert.match(initFilter, /filterScopesEl\.addEventListener\("keydown", function \(e\) \{\s*if \(e\.key !== "Escape" \|\| filterScopesEl\.hidden\) return;/);
  assert.match(initFilter, /filterScopesEl\.addEventListener/);
  assert.match(initFilter, /filterEl\.addEventListener\("focusout", function \(\) \{/);
  assert.match(initFilter, /if \(filterEl\.contains\(document\.activeElement\)\) return;\s*openScopes\(false\);/);
});

/* --- the modal panel contract -------------------------------------------- */

test("every panel is a modal dialog with the page behind it inert and hidden", () => {
  const openPanel = sourceFrom("function openPanel(", "\nvar panelShellSeq");
  assert.match(openPanel, /node\.setAttribute\("aria-modal", "true"\);/);
  assert.match(openPanel, /setPanelBackgroundInert\(true\);/);
  const inert = sourceFrom("function setPanelBackgroundInert(on) {", "\n// Every focus stop");
  assert.match(inert, /child\.inert = true;/);
  assert.match(inert, /child\.setAttribute\("aria-hidden", "true"\);/);
  assert.match(inert, /entry\.node\.inert = entry\.inert;/);
  assert.match(inert, /entry\.node\.removeAttribute\("aria-hidden"\);/);
  const closePanel = sourceFrom("function closePanel(restoreFocus) {", "\n/*\n * Where a panel opens");
  assert.match(closePanel, /setPanelBackgroundInert\(false\);/);
  // The shell is a dialog and its subtitle is the dialog's description.
  const shell = sourceFrom("function panelShell(", "\nfunction field(");
  assert.match(shell, /node\.setAttribute\("role", "dialog"\);/);
  assert.match(shell, /node\.setAttribute\("aria-describedby", s\.id\);/);
});

test("Tab and Shift+Tab are trapped inside the panel layer, nested menus included", () => {
  const trap = sourceFrom("function panelFocusStops() {", "\nfunction closePanel(restoreFocus) {");
  assert.match(trap, /var nodes = panelLayer\.querySelectorAll\(/);
  assert.match(trap, /function onPanelTabKey\(e\) \{[\s\S]*if \(!panel \|\| e\.key !== "Tab" \|\| e\.defaultPrevented\) return;/);
  assert.match(trap, /if \(!active \|\| !panelLayer\.contains\(active\)\) \{\s*e\.preventDefault\(\);\s*\(e\.shiftKey \? last : first\)\.focus\(\);/);
  assert.match(trap, /if \(e\.shiftKey && active === first\) \{\s*e\.preventDefault\(\);\s*last\.focus\(\);/);
  assert.match(trap, /else if \(!e\.shiftKey && active === last\) \{\s*e\.preventDefault\(\);\s*first\.focus\(\);/);
  assert.match(APP, /document\.addEventListener\("keydown", onPanelTabKey\);/);
  // Escape still closes the panel.
  assert.match(APP, /if \(e\.key === "Escape" && panel\) closePanel\(true\);/);
});

/* --- programmatic labels and descriptions -------------------------------- */

test("form rows label their controls programmatically and describe their explanations", () => {
  const row = sourceFrom("function formRow(label, control, tip) {", "\nfunction input(");
  assert.match(row, /var labelId = "form-label-" \+ seq;/);
  assert.match(row, /span\.id = labelId;/);
  assert.match(row, /var desc = el\("span", "sr-only"\);/);
  assert.match(row, /target\.setAttribute\("aria-labelledby", labelId\);/);
  assert.match(row, /target\.setAttribute\("aria-describedby", existing \? existing \+ " " \+ descId : descId\);/);
  assert.match(STYLE, /\.sr-only\s*\{/);
  // Composite pickers are groups named by the same label.
  assert.match(row, /if \(!control\.getAttribute\("role"\)\) control\.setAttribute\("role", "group"\);/);
  assert.match(row, /control\.setAttribute\("aria-labelledby", labelId\);/);
});

test("every record-editor field is drawn through formRow, and holiday date removal is named", () => {
  const assignment = sourceFrom("function openAssignmentPanel(", "\n// The panel a drawn range opens");
  for (const label of ["Name", "Person", "Project", "Start", "End", "Share", "Tags", "Note"]) {
    assert.match(assignment, new RegExp('formRow\\("' + label + '"'), "Assignment panel misses " + label);
  }
  const creation = sourceFrom("function openNewAssignmentPanel(", "\n/* --- Sprints panel");
  for (const label of ["Name", "Person", "Project", "Start", "End", "Share", "Tags", "Note"]) {
    assert.match(creation, new RegExp('formRow\\("' + label + '"'), "New assignment panel misses " + label);
  }
  // The dates are editable inputs, not read-only text.
  assert.match(assignment, /var startInput = dateField\(a\.raw\.start, "Start"\);/);
  assert.match(assignment, /api\("PATCH", "\/api\/assignments\/" \+ encodeURIComponent\(a\.id\), \{[\s\S]*projectId: projectSelect\.value,[\s\S]*personId: personSelect\.value,[\s\S]*start: startValue,[\s\S]*end: endValue,/);
  assert.match(creation, /api\("POST", "\/api\/assignments", \{[\s\S]*projectId: projectId,[\s\S]*personId: personId,[\s\S]*start: startValue,[\s\S]*end: endValue,/);
  // A holiday date's remove control no longer reads as a bare multiplication sign.
  assert.match(APP, /removeDate\.setAttribute\("aria-label", "Remove holiday date " \+ dateName/);
  assert.match(APP, /removeDate\.setAttribute\("title", "Remove holiday date"\);/);
});

/* --- focus restoration --------------------------------------------------- */

test("focus returns by stable identity after Save and from Settings-opened panels", () => {
  const identity = sourceFrom("function panelReturnIdentity(trigger) {", "\nfunction panelReturnElement(identity) {");
  assert.match(identity, /if \(optionsMenu && optionsMenu\.contains\(trigger\)\) return \{ id: "options-btn" \};/);
  assert.match(identity, /\{ assignment: trigger\.getAttribute\("data-assignment"\) \}/);
  assert.match(identity, /\{ person: trigger\.getAttribute\("data-person"\) \}/);
  assert.match(identity, /\{ project: trigger\.getAttribute\("data-project"\) \}/);
  assert.match(identity, /if \(trigger\.id\) return \{ id: trigger\.id \};/);
  const element = sourceFrom("function panelReturnElement(identity) {", "\nfunction restorePanelFocus(identity) {");
  assert.match(element, /tl\.querySelector\('\[data-assignment="' \+ identity\.assignment \+ '"\]'\)/);
  assert.match(element, /tl\.querySelector\('\.rowhead\[data-person="' \+ identity\.person \+ '"\]'\)/);
  assert.match(element, /document\.getElementById\(identity\.id\)/);
  const submit = sourceFrom("function submitPanel(node, error, request, done) {", "\n// A whole-10% value");
  assert.match(submit, /var returnTo = panelReturn;/);
  assert.match(submit, /if \(panel === node\) closePanel\(true\);\s*else restorePanelFocus\(returnTo\);/);
  // The Add person control is redrawn each render, so it keeps a stable id.
  assert.match(APP, /addPerson\.id = "add-person";/);
});

/* --- the report's own accessible state ----------------------------------- */

test("report tag chips carry a stable identity and take focus back after the redraw", () => {
  const split = sourceFrom("function reportTagSplit(", "\n// A by-tag row's name cell");
  assert.match(split, /function chipKey\(rowName, tag\) \{ return splitKey \+ "\|" \+ rowName \+ "\|" \+ tag; \}/);
  assert.match(split, /var key = chipKey\(rowName, tag\);/);
  assert.match(split, /focusKey: key,/);
  assert.match(split, /if \(!focusKey\) return;\s*var chips = tl\.querySelectorAll\("\[data-report-tag-chip\]"\);/);
  assert.match(split, /if \(chips\[i\]\.getAttribute\("data-report-tag-chip"\) === focusKey\) \{\s*chips\[i\]\.focus\(\);/);
  const chip = sourceFrom("function reportTagChip(", "\n// A record's assigned tags");
  assert.match(chip, /if \(choice\.focusKey\) chip\.setAttribute\("data-report-tag-chip", choice\.focusKey\);/);
});

test("each Copy plot button has a unique accessible name carrying its card's title", () => {
  const head = sourceFrom("function reportTagCardHead(", "\n// The quiet copy control");
  assert.match(head, /reportPlotCopyButton\(copySpec, block\.label\)/);
  const button = sourceFrom("function reportPlotCopyButton(", "\n// The app's font");
  assert.match(button, /var name = "Copy plot: " \+ \(plotName \|\| "plot"\);/);
  assert.match(button, /btn\.title = name;/);
  assert.match(button, /btn\.setAttribute\("aria-label", name\);/);
});

test("an Assignment block states its selection with aria-pressed, never aria-selected on a button", () => {
  assert.doesNotMatch(APP, /setAttribute\("aria-selected", selectedIds\.has/);
  assert.match(APP, /b\.setAttribute\("aria-pressed", selectedIds\.has\(a\.id\) \? "true" : "false"\);/);
  assert.match(APP, /node\.setAttribute\("aria-pressed", on \? "true" : "false"\);/);
  // The listbox options keep aria-selected, which is valid there.
  assert.match(APP, /row\.setAttribute\("aria-selected", ticked \? "true" : "false"\);/);
});

/* --- focus-first clipboard and Delete ------------------------------------ */

test("Copy, Paste and Delete resolve the focused record before the pointer", () => {
  const focus = sourceFrom("function focusedRecord() {", "\nfunction focusedPoint(focus) {");
  assert.match(focus, /node\.closest\("\[data-assignment\]"\)/);
  assert.match(focus, /node\.closest\("\.rowhead\[data-person\]"\)/);
  assert.match(focus, /node\.closest\("\.stack__item\[data-project\]"\)/);
  for (const name of ["onClipboardKey", "onDeleteKey"]) {
    const handler = sourceFrom("function " + name + "(e) {", "\nfunction ");
    assert.match(handler, /var focus = focusedRecord\(\);/);
    assert.match(handler, /if \(!clipboardPointer\) return;/);
  }
  const keys = sourceFrom("function onClipboardKey(e) {", "\n// The Delete key deletes");
  assert.match(keys, /if \(focus && focus\.kind === ASSIGNMENT\) \{\s*if \(copyAssignmentAt\(x, y\)\) \{/);
  assert.match(keys, /if \(focus\.kind === ASSIGNMENT\) \{\s*var held = assignmentById\[focus\.id\];/);
  assert.match(keys, /pasteAssignment\(targetRow, held\.startIdx\)/);
  assert.match(keys, /pasteSelectionGroup\(targetRow, held\.startIdx\)/);
});

test("the Settings popover is a dialog with native rows, not a menu of form controls", () => {
  const bar = topbarMarkup("plan");
  assert.match(bar, /id="options-btn"[^>]*aria-haspopup="dialog"/);
  assert.match(bar, /id="options-btn"[^>]*aria-controls="options-menu"/);
  assert.match(bar, /id="options-menu"[^>]*role="dialog" aria-label="Settings" tabindex="-1" hidden/);
  // The toggle rows are switches, the disclosure rows are native buttons with
  // aria-expanded and aria-controls, and the action rows carry no menu role.
  const toggle = sourceFrom("function buildOptionToggle(", "\n/* A disclosure row");
  assert.match(toggle, /btn\.setAttribute\("role", "switch"\);/);
  assert.match(toggle, /btn\.setAttribute\("aria-checked", item\.checked \? "true" : "false"\);/);
  const disclosure = sourceFrom("function buildDisclosureRow(", "\n// One disclosure at a time");
  assert.match(disclosure, /btn\.setAttribute\("aria-expanded", "false"\);/);
  assert.match(disclosure, /panel\.id = "option-" \+ item\.key \+ "-panel";/);
  assert.match(disclosure, /btn\.setAttribute\("aria-controls", panel\.id\);/);
  assert.doesNotMatch(disclosure, /setAttribute\("role", "menuitem/);
  const actions = sourceFrom("function buildResetViewItem()", "\n/* The Help entry");
  assert.doesNotMatch(actions, /setAttribute\("role", "menuitem/);
  // Single-choice disclosures are radio groups with one tab stop and arrow keys.
  for (const name of ["buildPaletteControl", "buildBlockLabelControl", "buildStackValueControl", "buildCurrencyControl"]) {
    const choice = sourceFrom("function " + name + "(", "\n}\n");
    assert.match(choice, /wrap\.setAttribute\("role", "radiogroup"\);/);
    assert.match(choice, /btn\.setAttribute\("role", "radio"\);/);
    assert.match(choice, /attachRadioGroupKeys\(wrap, /);
  }
  assert.match(sourceFrom("function attachRadioGroupKeys(", "\nfunction setChoiceChecked"), /e\.key === "ArrowDown" \|\| e\.key === "ArrowRight" \? 1/);
  assert.match(APP, /btn\.tabIndex = checked \? 0 : -1;/);
  // Opening focuses the first enabled row, and arrow keys walk the top-level
  // rows; Tab keeps native order and leaving closes the popover; Escape closes
  // and restores focus, as an outside press closes without stealing it.
  assert.match(sourceFrom("function openOptions(open) {", "\nfunction initOptions"), /focusFirstOptionRow\(\);/);
  assert.match(APP, /function optionTopRows\(\) \{[\s\S]*?optionsMenu\.querySelectorAll\("button\.options__item"\)[\s\S]*?!btn\.closest\("\.options__disclosure"\);/);
  const init = sourceFrom("function initOptions() {", "\n/* --- the view switch");
  assert.match(init, /optionsMenu\.addEventListener\("keydown", function \(e\) \{\s*var row = optionTopRowOf\(document\.activeElement\);/);
  assert.match(init, /e\.key === "ArrowDown" \|\| e\.key === "ArrowUp"/);
  assert.match(init, /optionsEl\.addEventListener\("focusout", function \(\) \{/);
  assert.match(init, /if \(optionsEl\.contains\(document\.activeElement\)\) return;\s*openOptions\(false\);/);
  assert.match(init, /if \(e\.key === "Escape" && !optionsMenu\.hidden\) \{\s*openOptions\(false\);/);
  assert.match(init, /if \(optionsEl\.contains\(e\.target\)\) return;\s*openOptions\(false\);/);
  assert.match(sourceFrom("function openOptions(open) {", "\nfunction initOptions"), /else if \(hadFocus\) \{\s*optionsBtn\.focus\(\);/);
});

test("the feature reference documents the modal panels and the keyboard route", () => {
  const prose = (FEATURES + "\n" + TOP_BAR_LEAVES).replace(/\s+/g, " ");
  assert.match(prose, /dialog carries `aria-modal="true"` while the page behind it is inert and hidden from assistive technology/);
  assert.match(prose, /`Tab` and `Shift\+Tab` stay inside the open panel, nested menus and popovers included/);
  assert.match(prose, /Pressing `N` on the Plan page opens a New assignment panel/);
  assert.match(prose, /panel's editable Person, Project, Start and End fields make the same moves, reschedules and reassignments without a drag/);
  assert.match(prose, /Each date's `x` remove control is named for that holiday date and Location/);
  assert.match(prose, /The Filter draws a visible focus ring/);
  assert.match(prose, /a polite live region, so a screen reader announces each change of state/);
  assert.match(prose, /Copy plot: <card name>/);
  assert.match(prose, /focus returns to the matching chip by stable identity/);
});
