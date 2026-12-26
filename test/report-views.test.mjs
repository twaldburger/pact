import test from "node:test";
import assert from "node:assert/strict";
import {
  REPORT_VIEWS,
  REPORT_VIEW_DEFAULT,
  REPORT_VIEW_MIGRATIONS,
  isReportViewKey,
  normalizeReportView,
  migratedReportTagMeasure,
  migratedReportProjectMeasure,
  migratedReportPersonMeasure,
  reportViewLabel,
  reportViewHeading,
  REPORT_MEASURES,
  REPORT_MEASURE_DEFAULT,
  REPORT_TAG_MEASURES,
  REPORT_TAG_MEASURE_DEFAULT,
  isReportTagMeasure,
  normalizeReportTagMeasure,
  REPORT_PROJECT_MEASURES,
  REPORT_PROJECT_MEASURE_DEFAULT,
  isReportProjectMeasure,
  normalizeReportProjectMeasure,
  REPORT_MODES,
  REPORT_MODE_DEFAULT,
  REPORT_TAG_MODES,
  REPORT_TAG_MODE_DEFAULT,
  REPORT_TAG_LEVELS,
  REPORT_TAG_LEVEL_DEFAULT,
  isReportTagLevel,
  normalizeReportTagLevel,
  isReportTagMode,
  normalizeReportTagMode,
  REPORT_PROJECT_MODES,
  REPORT_PROJECT_MODE_DEFAULT,
  isReportProjectMode,
  normalizeReportProjectMode,
  REPORT_PERSON_MEASURES,
  REPORT_PERSON_MEASURE_DEFAULT,
  isReportPersonMeasure,
  normalizeReportPersonMeasure,
  REPORT_CATALOG_LEVELS,
  REPORT_CATALOG_LEVEL_DEFAULT,
  isReportCatalogLevel,
  normalizeReportCatalogLevel,
  REPORT_MATRIX_LEVELS,
  REPORT_MATRIX_LEVEL_DEFAULT,
  isReportMatrixLevel,
  normalizeReportMatrixLevel,
  reportMatrixHeading,
  REPORT_VIEW_ALIASES
} from "../public/lib/report-views.mjs";

/* --- the six reports ---------------------------------------------------- */

test("the Report page has six reports, in the rail's order, each with a short rail label", () => {
  assert.deepEqual(REPORT_VIEWS.map((entry) => entry.label), [
    "By project",
    "By person",
    "By tag",
    "Utilisation",
    "Tag catalog",
    "Tag matrix"
  ]);
  assert.deepEqual(REPORT_VIEWS.map((entry) => entry.key), [
    "by-project",
    "by-person",
    "by-tag",
    "allocation",
    "tags-catalog",
    "tag-matrix"
  ]);
  assert.equal(REPORT_VIEWS.length, 6);
  // The Reports heading already names each entry as a report, so no rail label
  // repeats the word.
  REPORT_VIEWS.forEach((entry) => {
    assert.doesNotMatch(entry.label, /\breport\b/i, entry.label);
  });
});

test("the merged By project, By person and By tag reports replace their separate Allocation entries", () => {
  ["allocation-by-tag", "allocation-by-project", "allocation-by-person"].forEach((key) => {
    assert.equal(REPORT_VIEWS.some((entry) => entry.key === key), false, key);
    assert.equal(isReportViewKey(key), false, key);
  });
  const byTag = REPORT_VIEWS.find((entry) => entry.key === "by-tag");
  assert.equal(byTag.label, "By tag");
  const byProject = REPORT_VIEWS.find((entry) => entry.key === "by-project");
  assert.equal(byProject.label, "By project");
  const byPerson = REPORT_VIEWS.find((entry) => entry.key === "by-person");
  assert.equal(byPerson.label, "By person");
  // Each old view opens its merged page in the measure it used to be, and the
  // three migrations never cross over into another view's measure.
  assert.equal(normalizeReportView("allocation-by-tag"), "by-tag");
  assert.equal(migratedReportTagMeasure("allocation-by-tag"), "allocation");
  assert.equal(migratedReportProjectMeasure("allocation-by-tag"), null);
  assert.equal(migratedReportPersonMeasure("allocation-by-tag"), null);
  assert.equal(normalizeReportView("allocation-by-project"), "by-project");
  assert.equal(migratedReportProjectMeasure("allocation-by-project"), "allocation");
  assert.equal(migratedReportTagMeasure("allocation-by-project"), null);
  assert.equal(migratedReportPersonMeasure("allocation-by-project"), null);
  assert.equal(normalizeReportView("allocation-by-person"), "by-person");
  assert.equal(migratedReportPersonMeasure("allocation-by-person"), "allocation");
  assert.equal(migratedReportTagMeasure("allocation-by-person"), null);
  assert.equal(migratedReportProjectMeasure("allocation-by-person"), null);
  ["by-tag", "by-project", "by-person"].forEach((key) => {
    assert.equal(migratedReportTagMeasure(key), null, key);
    assert.equal(migratedReportProjectMeasure(key), null, key);
    assert.equal(migratedReportPersonMeasure(key), null, key);
  });
  assert.equal(REPORT_VIEW_MIGRATIONS["allocation-by-tag"].key, "by-tag");
  assert.equal(REPORT_VIEW_MIGRATIONS["allocation-by-tag"].measure, "allocation");
  assert.equal(REPORT_VIEW_MIGRATIONS["allocation-by-project"].key, "by-project");
  assert.equal(REPORT_VIEW_MIGRATIONS["allocation-by-project"].measure, "allocation");
  assert.equal(REPORT_VIEW_MIGRATIONS["allocation-by-person"].key, "by-person");
  assert.equal(REPORT_VIEW_MIGRATIONS["allocation-by-person"].measure, "allocation");
  // The old Tags by person view opens the Tag matrix on its People level, and
  // its old key and label are accepted where a view is chosen.
  assert.equal(normalizeReportView("tags-by-person"), "tag-matrix");
  assert.equal(reportViewLabel("tags-by-person"), "Tag matrix");
  assert.equal(REPORT_VIEW_ALIASES["tags-by-person"], "tag-matrix");
  assert.equal(REPORT_VIEW_ALIASES["tags by person"], "tag-matrix");
  // The short rail labels are the canonical ones; the earlier spellings and
  // the labels that carried a report suffix are still accepted.
  assert.equal(REPORT_VIEW_ALIASES["by project"], "by-project");
  assert.equal(REPORT_VIEW_ALIASES["by person"], "by-person");
  assert.equal(REPORT_VIEW_ALIASES["by tag"], "by-tag");
  assert.equal(REPORT_VIEW_ALIASES["allocation against capacity"], "allocation");
  assert.equal(REPORT_VIEW_ALIASES["allocation against capacity report"], "allocation");
  assert.equal(REPORT_VIEW_ALIASES["utilisation"], "allocation");
  assert.equal(REPORT_VIEW_ALIASES["utilisation report"], "allocation");
  assert.equal(normalizeReportView("allocation against capacity"), "allocation");
  assert.equal(normalizeReportView("allocation against capacity report"), "allocation");
  assert.equal(normalizeReportView("utilisation"), "allocation");
  assert.equal(reportViewLabel("utilisation"), "Utilisation");
  assert.equal(reportViewLabel("allocation against capacity"), "Utilisation");
  assert.equal(REPORT_VIEW_ALIASES["tags catalog"], "tags-catalog");
  assert.equal(REPORT_VIEW_ALIASES["tags catalog report"], "tags-catalog");
  assert.equal(REPORT_VIEW_ALIASES["tag catalog"], "tags-catalog");
  assert.equal(REPORT_VIEW_ALIASES["tag matrix"], "tag-matrix");
  assert.equal(REPORT_VIEW_ALIASES["by project report"], "by-project");
  assert.equal(REPORT_VIEW_ALIASES["by person report"], "by-person");
  assert.equal(REPORT_VIEW_ALIASES["by tag report"], "by-tag");
  assert.equal(REPORT_VIEW_ALIASES["tag catalog report"], "tags-catalog");
  assert.equal(REPORT_VIEW_ALIASES["tag matrix report"], "tag-matrix");
});

test("the reports stay grouped by subject, with each merged report among them", () => {
  assert.equal(REPORT_VIEWS[0].key, "by-project");
  assert.equal(REPORT_VIEWS[1].key, "by-person");
  assert.equal(REPORT_VIEWS[2].key, "by-tag");
  assert.equal(REPORT_VIEWS[3].key, "allocation");
  assert.deepEqual(REPORT_VIEWS.slice(4).map((entry) => entry.key),
    ["tags-catalog", "tag-matrix"]);
});

test("every name says what the report shows, and no two say the same thing", () => {
  const labels = REPORT_VIEWS.map((entry) => entry.label);
  labels.forEach((label) => {
    assert.ok(label.trim().length > 0);
    assert.doesNotMatch(label, /chart|table|graph|pivot|pie|bar|line/i, label);
  });
  assert.equal(new Set(labels).size, labels.length);
  assert.equal(new Set(REPORT_VIEWS.map((entry) => entry.key)).size, REPORT_VIEWS.length);
});

test("the list and its entries are frozen, so a draw cannot reorder the panel", () => {
  assert.equal(Object.isFrozen(REPORT_VIEWS), true);
  REPORT_VIEWS.forEach((entry) => assert.equal(Object.isFrozen(entry), true));
  assert.equal(Object.isFrozen(REPORT_VIEW_MIGRATIONS), true);
  assert.equal(Object.isFrozen(REPORT_VIEW_MIGRATIONS["allocation-by-tag"]), true);
});

/* --- the selection -------------------------------------------------------- */

test("the Report page opens on its first report", () => {
  assert.equal(REPORT_VIEW_DEFAULT, "by-project");
  assert.equal(REPORT_VIEW_DEFAULT, REPORT_VIEWS[0].key);
  assert.equal(normalizeReportView(undefined), REPORT_VIEW_DEFAULT);
  assert.equal(normalizeReportView(null), REPORT_VIEW_DEFAULT);
});

test("a stored selection that names no report falls back on the default", () => {
  [undefined, null, "", "by-chart", "BY-PROJECT", 0, 42, true, [], {}, "allocation "]
    .forEach((raw) => assert.equal(normalizeReportView(raw), REPORT_VIEW_DEFAULT, String(raw)));
});

test("a stored selection naming the removed view falls back on the default", () => {
  // Issue #171 removed FTE-days by tag over time. A config written before that
  // still names it, and must open the report on its first view rather than a
  // blank panel.
  assert.equal(isReportViewKey("by-tag-over-time"), false);
  assert.equal(normalizeReportView("by-tag-over-time"), REPORT_VIEW_DEFAULT);
  assert.equal(reportViewLabel("by-tag-over-time"), REPORT_VIEWS[0].label);
});

test("every report survives a stored selection and is named by its own label", () => {
  REPORT_VIEWS.forEach((entry) => {
    assert.equal(isReportViewKey(entry.key), true);
    assert.equal(normalizeReportView(entry.key), entry.key);
    assert.equal(reportViewLabel(entry.key), entry.label);
  });
  assert.equal(reportViewLabel("nonsense"), REPORT_VIEWS[0].label);
  assert.equal(reportViewLabel(undefined), REPORT_VIEWS[0].label);
});

/* --- the By tag headings and measures ------------------------------------ */

test("each merged heading names the active Measure, while its rail label stays its subject", () => {
  assert.equal(reportViewLabel("by-tag"), "By tag");
  assert.equal(reportViewHeading("by-tag", "fte"), "FTE-days by tag");
  assert.equal(reportViewHeading("by-tag", "allocation"), "Allocation by tag");
  assert.equal(reportViewLabel("by-project"), "By project");
  assert.equal(reportViewHeading("by-project", "fte"), "FTE-days by project");
  assert.equal(reportViewHeading("by-project", "allocation"), "Allocation by project");
  // A malformed measure falls back to FTE-days, like every setting.
  assert.equal(reportViewHeading("by-tag", "nope"), "FTE-days by tag");
  assert.equal(reportViewHeading("by-project", "nope"), "FTE-days by project");
  assert.equal(reportViewLabel("by-person"), "By person");
  assert.equal(reportViewHeading("by-person", "fte"), "FTE-days by person");
  assert.equal(reportViewHeading("by-person", "allocation"), "Allocation by person");
  assert.equal(reportViewHeading("by-person", "nope"), "FTE-days by person");
  // The Tag matrix heading names its active level; People is the default and
  // an unknown level falls back to it.
  assert.equal(reportViewLabel("tag-matrix"), "Tag matrix");
  assert.equal(reportViewHeading("tag-matrix", null, "people"), "Tags by person");
  assert.equal(reportViewHeading("tag-matrix", null, "projects"), "Tags by project");
  assert.equal(reportViewHeading("tag-matrix", null, "assignments"), "Tags by assignment");
  assert.equal(reportViewHeading("tag-matrix", null, "nope"), "Tags by person");
  assert.equal(reportViewHeading("tag-matrix", "projects"), "Tags by project");
  assert.equal(reportMatrixHeading("projects"), "Tags by project");
  // Other reports' headings are their own labels, whatever the Measure.
  assert.equal(reportViewHeading("allocation", "fte"), "Utilisation");
  assert.equal(reportViewHeading("tags-catalog", "allocation"), "Tag catalog");
});

test("the Tag matrix has three levels, People by default, and anything else falls back", () => {
  assert.deepEqual([...REPORT_MATRIX_LEVELS], ["people", "projects", "assignments"]);
  assert.equal(REPORT_MATRIX_LEVEL_DEFAULT, "people");
  ["people", "projects", "assignments"].forEach((level) => {
    assert.equal(isReportMatrixLevel(level), true);
    assert.equal(normalizeReportMatrixLevel(level), level);
  });
  [undefined, null, "", "People", "PROJECTS", "person", 0, 42, true, [], {}].forEach((raw) => {
    assert.equal(isReportMatrixLevel(raw), false, String(raw));
    assert.equal(normalizeReportMatrixLevel(raw), REPORT_MATRIX_LEVEL_DEFAULT, String(raw));
  });
});

test("the Tag catalog has three record levels, People by default, and anything else falls back", () => {
  assert.deepEqual([...REPORT_CATALOG_LEVELS], ["people", "projects", "assignments"]);
  assert.equal(REPORT_CATALOG_LEVEL_DEFAULT, "people");
  ["people", "projects", "assignments"].forEach((level) => {
    assert.equal(isReportCatalogLevel(level), true);
    assert.equal(normalizeReportCatalogLevel(level), level);
  });
  [undefined, null, "", "People", "PROJECTS", "person", 0, 42, true, [], {}].forEach((raw) => {
    assert.equal(isReportCatalogLevel(raw), false, String(raw));
    assert.equal(normalizeReportCatalogLevel(raw), REPORT_CATALOG_LEVEL_DEFAULT, String(raw));
  });
});

test("the By tag view has three measures, FTE-days by default, and anything else falls back", () => {
  assert.deepEqual([...REPORT_TAG_MEASURES], ["fte", "allocation", "cost"]);
  assert.equal(REPORT_TAG_MEASURE_DEFAULT, "fte");
  assert.equal(isReportTagMeasure("fte"), true);
  assert.equal(isReportTagMeasure("allocation"), true);
  assert.equal(isReportTagMeasure("cost"), true);
  [undefined, null, "", "FTE", "Allocation", "percent", 0, 42, true, [], {}].forEach((raw) => {
    assert.equal(isReportTagMeasure(raw), false, String(raw));
    assert.equal(normalizeReportTagMeasure(raw), REPORT_TAG_MEASURE_DEFAULT, String(raw));
  });
  assert.equal(normalizeReportTagMeasure("allocation"), "allocation");
  // The shared measure rule is the same for By project, whose own setting is
  // kept apart in the view state.
  assert.deepEqual(REPORT_MEASURES, REPORT_TAG_MEASURES);
  assert.equal(REPORT_MEASURE_DEFAULT, "fte");
  assert.deepEqual(REPORT_PROJECT_MEASURES, REPORT_TAG_MEASURES);
  assert.equal(REPORT_PROJECT_MEASURE_DEFAULT, "fte");
  assert.equal(isReportProjectMeasure("allocation"), true);
  assert.equal(isReportProjectMeasure("cost"), true);
  assert.equal(normalizeReportProjectMeasure("nope"), "fte");
  // By person report has its own Measure and no Display setting of its own.
  assert.deepEqual(REPORT_PERSON_MEASURES, REPORT_TAG_MEASURES);
  assert.equal(REPORT_PERSON_MEASURE_DEFAULT, "fte");
  assert.equal(isReportPersonMeasure("allocation"), true);
  assert.equal(isReportPersonMeasure("cost"), true);
  assert.equal(normalizeReportPersonMeasure("allocation"), "allocation");
  assert.equal(normalizeReportPersonMeasure("nope"), "fte");
});

test("the By tag report has two levels, Projects by default, and anything else falls back", () => {
  assert.deepEqual([...REPORT_TAG_LEVELS], ["projects", "people"]);
  assert.equal(REPORT_TAG_LEVEL_DEFAULT, "projects");
  assert.equal(isReportTagLevel("projects"), true);
  assert.equal(isReportTagLevel("people"), true);
  [undefined, null, "", "Projects", "PEOPLE", "person", "teams", 0, 42, true, [], {}].forEach((raw) => {
    assert.equal(isReportTagLevel(raw), false, String(raw));
    assert.equal(normalizeReportTagLevel(raw), REPORT_TAG_LEVEL_DEFAULT, String(raw));
  });
  assert.equal(normalizeReportTagLevel("people"), "people");
  // The level never renames the heading: the measure still names it.
  assert.equal(reportViewHeading("by-tag", "fte"), "FTE-days by tag");
  assert.equal(reportViewHeading("by-tag", "allocation"), "Allocation by tag");
  assert.equal(reportViewHeading("by-tag", "cost"), "Cost by tag (USD)");
  // Under Cost the heading states the plan's Currency once; explicit currencies
  // replace the default and the other measures never take a suffix.
  assert.equal(reportViewHeading("by-tag", "cost", null, "CHF"), "Cost by tag (CHF)");
  assert.equal(reportViewHeading("by-project", "cost", null, "EUR"), "Cost by project (EUR)");
  assert.equal(reportViewHeading("by-person", "cost", null, "CHF"), "Cost by person (CHF)");
  assert.equal(reportViewHeading("by-project", "cost"), "Cost by project (USD)");
  assert.equal(reportViewHeading("by-person", "cost"), "Cost by person (USD)");
  assert.equal(reportViewHeading("by-tag", "fte", null, "CHF"), "FTE-days by tag");
  assert.equal(reportViewHeading("by-tag", "allocation", null, "EUR"), "Allocation by tag");
  assert.equal(reportViewHeading("by-project", "allocation", null, "CHF"), "Allocation by project");
});

/* --- the merged reports' Display settings -------------------------------- */

test("the By tag report has two Display settings, Table by default, and anything else falls back", () => {
  assert.deepEqual([...REPORT_TAG_MODES], ["table", "area"]);
  assert.equal(REPORT_TAG_MODE_DEFAULT, "table");
  assert.equal(isReportTagMode("table"), true);
  assert.equal(isReportTagMode("area"), true);
  [undefined, null, "", "chart", "Table", "AREA", 0, 42, true, [], {}].forEach((raw) => {
    assert.equal(isReportTagMode(raw), false, String(raw));
    assert.equal(normalizeReportTagMode(raw), REPORT_TAG_MODE_DEFAULT, String(raw));
  });
  assert.equal(normalizeReportTagMode("area"), "area");
  // The same modes serve By project, whose own setting is kept apart.
  assert.deepEqual(REPORT_MODES, REPORT_TAG_MODES);
  assert.equal(REPORT_MODE_DEFAULT, "table");
  assert.deepEqual(REPORT_PROJECT_MODES, REPORT_TAG_MODES);
  assert.equal(REPORT_PROJECT_MODE_DEFAULT, "table");
  assert.equal(isReportProjectMode("area"), true);
  assert.equal(normalizeReportProjectMode("chart"), "table");
});
