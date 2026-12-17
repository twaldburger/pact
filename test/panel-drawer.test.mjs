/*
 * The one classification of where a panel opens: record editors stay anchored
 * beside their trigger, and the settings surfaces open in the right-hand inset
 * drawer. The suite has no DOM to open a panel with, so this reads the script's
 * own builders and its one `panelIsDrawer` / `openPanel` rule; that the rule
 * draws the geometry it promises is measured in the browser by
 * panel-drawer-measured.test.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const APP = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const STYLE = readFileSync(new URL("../public/style.css", import.meta.url), "utf8");

// Every panel builder in the script, from its opening function to the next
// top-level function.
const BUILDERS = [...APP.matchAll(/\nfunction (open[A-Za-z0-9]+Panel)\(/g)].map((match) => match[1]);

function builderSource(name) {
  const start = APP.indexOf("\nfunction " + name + "(");
  assert.ok(start >= 0, "public/app.js has no " + name);
  const end = APP.indexOf("\nfunction ", start + 1);
  return APP.slice(start, end === -1 ? APP.length : end);
}

const ANCHORED = [
  "openPersonPanel",
  "openProjectPanel",
  "openAssignmentPanel",
  "openNewAssignmentPanel"
];

// The settings surfaces that open in the drawer, with the class each builder
// states so the one classifier can recognize it. The Milestones editor shares
// its list's class, so opening a row or Add milestone replaces the list in the
// same sheet; both ADO panels share panel--ado, and operations adds its wider
// panel--ado-ops.
const DRAWER = {
  openSprintsPanel: ["panel--sprints"],
  openHolidaysPanel: ["panel--holidays"],
  openTagsPanel: ["panel--tags"],
  openMilestonesPanel: ["panel--milestones"],
  openMilestonePanel: ["panel--milestones"],
  openPlanFilePanel: ["panel--planfile"],
  openAdoSettingsPanel: ["panel--ado"],
  openAdoOperationsPanel: ["panel--ado", "panel--ado-ops"],
  openHelpPanel: ["panel--help"]
};

const DRAWER_CLASSES = [
  "panel--sprints",
  "panel--holidays",
  "panel--tags",
  "panel--milestones",
  "panel--ado",
  "panel--planfile",
  "panel--help"
];

test("every panel builder is classified as an anchored editor or a drawer surface", () => {
  assert.deepEqual(
    BUILDERS.slice().sort(),
    Object.keys(DRAWER).concat(ANCHORED).sort(),
    "a panel builder is missing from the classification test"
  );
});

test("one shared list and one openPanel rule decide the drawer for every panel", () => {
  const declared = APP.match(/var DRAWER_PANEL_CLASSES = \[([\s\S]*?)\];/);
  assert.ok(declared, "DRAWER_PANEL_CLASSES is missing");
  const listed = [...declared[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(listed, DRAWER_CLASSES);

  const classifier = APP.match(/function panelIsDrawer\(node\) \{[\s\S]*?\n\}/);
  assert.ok(classifier, "panelIsDrawer is missing");
  assert.match(classifier[0], /DRAWER_PANEL_CLASSES\.some\(/);
  assert.match(classifier[0], /node\.classList\.contains\(cls\)/);

  const openPanel = APP.slice(
    APP.indexOf("function openPanel("),
    APP.indexOf("\nfunction panelShell(")
  );
  assert.ok(openPanel.includes("function openPanel("), "openPanel is missing");
  assert.match(openPanel, /var drawer = panelIsDrawer\(node\);/);
  assert.match(openPanel, /node\.classList\.toggle\("panel--drawer", drawer\);/);
  // Only an anchored editor is positioned by script; a drawer is placed by CSS.
  const positioned = openPanel.indexOf("if (!drawer) {");
  assert.ok(positioned >= 0, "openPanel does not branch on the drawer classification");
  assert.ok(openPanel.indexOf("node.style.left") > positioned,
    "the script positions a drawer at an absolute left");
  // One place writes the drawer class, and no builder sets it itself.
  assert.equal((APP.match(/classList\.toggle\("panel--drawer"/g) || []).length, 1);
  assert.equal(APP.includes('classList.add("panel--drawer")'), false);
});

test("anchored editors add no drawer class and every settings builder states its drawer class", () => {
  for (const name of ANCHORED) {
    const body = builderSource(name);
    assert.match(body, /panelShell\(/, name + " does not build a panel shell");
    assert.match(body, /openPanel\(/, name + " does not open through openPanel");
    for (const cls of DRAWER_CLASSES) {
      assert.doesNotMatch(body, new RegExp('classList\\.add\\("' + cls + '"\\)'),
        name + " carries a drawer class " + cls);
    }
  }
  for (const [name, classes] of Object.entries(DRAWER)) {
    const body = builderSource(name);
    assert.match(body, /panelShell\(/, name + " does not build a panel shell");
    assert.match(body, /openPanel\(/, name + " does not open through openPanel");
    for (const cls of classes) {
      assert.match(body, new RegExp('classList\\.add\\("' + cls + '"\\)'),
        name + " does not state its drawer class " + cls);
    }
    // No drawer builder wears the anchored edit width by accident.
    assert.doesNotMatch(body, /classList\.add\("panel--edit"\)/, name + " wears the anchored edit class");
  }
  // The drawer class the script adds has the CSS treatment it promises.
  assert.match(STYLE, /\.panel--drawer\s*\{/);
});
