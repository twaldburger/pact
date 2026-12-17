/*
 * The one classification of where a panel opens: record editors stay anchored
 * beside their trigger, the settings surfaces open in the right-hand inset
 * drawer, and the Azure DevOps operations panel - opened from the bar's ADO
 * button rather than Options - opens centred over the grid below the bar. The
 * suite has no DOM to open a panel with, so this reads the script's own
 * builders and its one `panelPlacement` / `openPanel` rule; that the rule draws
 * the geometry it promises is measured in the browser by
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
// panel--ado-ops which classifies it as centred instead.
const DRAWER = {
  openSprintsPanel: ["panel--sprints"],
  openHolidaysPanel: ["panel--holidays"],
  openTagsPanel: ["panel--tags"],
  openMilestonesPanel: ["panel--milestones"],
  openMilestonePanel: ["panel--milestones"],
  openPlanFilePanel: ["panel--planfile"],
  openAdoSettingsPanel: ["panel--ado"],
  openHelpPanel: ["panel--help"]
};

const CENTRED = {
  openAdoOperationsPanel: ["panel--ado", "panel--ado-ops"]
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

const CENTRED_CLASSES = ["panel--ado-ops"];

// The table the classifier reads, in order: operations comes before its base
// panel--ado because the operations panel carries both classes.
const PLACEMENTS = [
  ["panel--ado-ops", "centre"],
  ["panel--sprints", "drawer"],
  ["panel--holidays", "drawer"],
  ["panel--tags", "drawer"],
  ["panel--milestones", "drawer"],
  ["panel--ado", "drawer"],
  ["panel--planfile", "drawer"],
  ["panel--help", "drawer"]
];

test("every panel builder is classified as an anchored editor, a drawer surface or centred", () => {
  assert.deepEqual(
    BUILDERS.slice().sort(),
    Object.keys(DRAWER).concat(Object.keys(CENTRED)).concat(ANCHORED).sort(),
    "a panel builder is missing from the classification test"
  );
});

test("one shared table and one openPanel rule decide every panel's placement", () => {
  const declared = APP.match(/var PANEL_PLACEMENTS = \[([\s\S]*?)\];/);
  assert.ok(declared, "PANEL_PLACEMENTS is missing");
  const listed = [...declared[1].matchAll(/\{ cls: "([^"]+)", place: "([^"]+)" \}/g)]
    .map((match) => [match[1], match[2]]);
  assert.deepEqual(listed, PLACEMENTS);

  const classifier = APP.match(/function panelPlacement\(node\) \{[\s\S]*?\n\}/);
  assert.ok(classifier, "panelPlacement is missing");
  assert.match(classifier[0], /PANEL_PLACEMENTS\.length/);
  assert.match(classifier[0], /node\.classList\.contains\(PANEL_PLACEMENTS\[i\]\.cls\)/);
  assert.match(classifier[0], /return PANEL_PLACEMENTS\[i\]\.place;/);
  assert.match(classifier[0], /return "anchored";/);

  const openPanel = APP.slice(
    APP.indexOf("function openPanel("),
    APP.indexOf("\nfunction panelShell(")
  );
  assert.ok(openPanel.includes("function openPanel("), "openPanel is missing");
  assert.match(openPanel, /var placement = panelPlacement\(node\);/);
  assert.match(openPanel, /node\.classList\.toggle\("panel--drawer", placement === "drawer"\);/);
  assert.match(openPanel, /node\.classList\.toggle\("panel--centred", placement === "centre"\);/);
  // Only an anchored editor is positioned by script; drawer and centred panels
  // are placed by their CSS classes.
  const positioned = openPanel.indexOf('if (placement === "anchored") {');
  assert.ok(positioned >= 0, "openPanel does not branch on the placement classification");
  assert.ok(openPanel.indexOf("node.style.left") > positioned,
    "the script positions a drawer or centred panel at an absolute left");
  // One place writes each placement class, and no builder sets it itself.
  assert.equal((APP.match(/classList\.toggle\("panel--drawer"/g) || []).length, 1);
  assert.equal((APP.match(/classList\.toggle\("panel--centred"/g) || []).length, 1);
  assert.equal(APP.includes('classList.add("panel--drawer")'), false);
  assert.equal(APP.includes('classList.add("panel--centred")'), false);
  // ADO operations is the only centred surface; its class comes before the
  // base panel--ado it shares, which is checked by the table's declared order.
  assert.deepEqual(listed.filter((entry) => entry[1] === "centre").map((entry) => entry[0]), CENTRED_CLASSES);
});

test("anchored editors add no placement class and every builder states its own surface", () => {
  for (const name of ANCHORED) {
    const body = builderSource(name);
    assert.match(body, /panelShell\(/, name + " does not build a panel shell");
    assert.match(body, /openPanel\(/, name + " does not open through openPanel");
    for (const cls of DRAWER_CLASSES.concat(CENTRED_CLASSES)) {
      assert.doesNotMatch(body, new RegExp('classList\\.add\\("' + cls + '"\\)'),
        name + " carries a placement class " + cls);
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
    // No drawer builder wears the anchored edit width or the centred class.
    assert.doesNotMatch(body, /classList\.add\("panel--edit"\)/, name + " wears the anchored edit class");
    assert.doesNotMatch(body, /classList\.add\("panel--centred"\)/, name + " wears the centred class");
  }
  for (const [name, classes] of Object.entries(CENTRED)) {
    const body = builderSource(name);
    assert.match(body, /panelShell\(/, name + " does not build a panel shell");
    assert.match(body, /openPanel\(/, name + " does not open through openPanel");
    for (const cls of classes) {
      assert.match(body, new RegExp('classList\\.add\\("' + cls + '"\\)'),
        name + " does not state its surface class " + cls);
    }
    assert.doesNotMatch(body, /classList\.add\("panel--drawer"\)/, name + " wears the drawer class");
  }
  // The placement classes the script adds have the CSS treatment they promise.
  assert.match(STYLE, /\.panel--drawer\s*\{/);
  assert.match(STYLE, /\.panel--centred\s*\{/);
});

test("the centred panel centres with margins, not a transform that fights the entrance animation", () => {
  const centred = /\.panel--centred\s*\{([^}]*)\}/.exec(STYLE);
  assert.ok(centred, "the .panel--centred rule is missing");
  assert.match(centred[1], /position: fixed/);
  assert.match(centred[1], /top: calc\(var\(--bar-h\) \+ var\(--drawer-inset\)\)/);
  assert.match(centred[1], /height: auto/);
  assert.match(centred[1], /left: 0/);
  assert.match(centred[1], /right: 0/);
  assert.match(centred[1], /margin-left: auto/);
  assert.match(centred[1], /margin-right: auto/);
  assert.match(centred[1], /max-width: calc\(100vw - 2 \* var\(--drawer-inset\)\)/);
  assert.match(centred[1], /max-height: calc\(100vh - var\(--bar-h\) - 2 \* var\(--drawer-inset\)\)/);
  // A translated left would be overridden by panel-in's transform and snap
  // after the animation; the centring rule uses neither a transform nor left: 50%.
  assert.doesNotMatch(centred[1], /transform/);
  assert.doesNotMatch(centred[1], /left: 50%/);
});
