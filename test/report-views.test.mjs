import test from "node:test";
import assert from "node:assert/strict";
import {
  REPORT_VIEWS,
  REPORT_VIEW_DEFAULT,
  REPORT_VIEW_MIGRATIONS,
  isReportViewKey,
  normalizeReportView,
  migratedReportTagMeasure,
  reportViewLabel,
  reportViewHeading,
  REPORT_TAG_MEASURES,
  REPORT_TAG_MEASURE_DEFAULT,
  isReportTagMeasure,
  normalizeReportTagMeasure,
  REPORT_TAG_MODES,
  REPORT_TAG_MODE_DEFAULT,
  isReportTagMode,
  normalizeReportTagMode
} from "../public/lib/report-views.mjs";

/* --- the eight views ----------------------------------------------------- */

test("a report has eight views, in the panel's order, with the names the owner chose", () => {
  assert.deepEqual(REPORT_VIEWS.map((entry) => entry.label), [
    "FTE-days by project",
    "FTE-days by person",
    "By tag",
    "Allocation by project",
    "Allocation by person",
    "Allocation against capacity",
    "Tags Catalog",
    "Tags by person"
  ]);
  assert.deepEqual(REPORT_VIEWS.map((entry) => entry.key), [
    "by-project",
    "by-person",
    "by-tag",
    "allocation-by-project",
    "allocation-by-person",
    "allocation",
    "tags-catalog",
    "tags-by-person"
  ]);
  assert.equal(REPORT_VIEWS.length, 8);
});

test("the merged By tag view replaces the separate Allocation by tag entry", () => {
  assert.equal(REPORT_VIEWS.some((entry) => entry.key === "allocation-by-tag"), false);
  assert.equal(isReportViewKey("allocation-by-tag"), false);
  const byTag = REPORT_VIEWS.find((entry) => entry.key === "by-tag");
  assert.equal(byTag.label, "By tag");
  // The old view opens the merged page in the measure it used to be.
  assert.equal(normalizeReportView("allocation-by-tag"), "by-tag");
  assert.equal(migratedReportTagMeasure("allocation-by-tag"), "allocation");
  assert.equal(migratedReportTagMeasure("by-tag"), null);
  assert.equal(REPORT_VIEW_MIGRATIONS["allocation-by-tag"].key, "by-tag");
  assert.equal(REPORT_VIEW_MIGRATIONS["allocation-by-tag"].measure, "allocation");
});

test("the views stay grouped by subject, with the merged tag view among them", () => {
  const index = (key) => REPORT_VIEWS.findIndex((entry) => entry.key === key);
  assert.deepEqual(REPORT_VIEWS.slice(0, 2).map((entry) => entry.key),
    ["by-project", "by-person"]);
  assert.equal(REPORT_VIEWS[2].key, "by-tag");
  assert.deepEqual(REPORT_VIEWS.slice(3, 5).map((entry) => entry.key),
    ["allocation-by-project", "allocation-by-person"]);
  assert.equal(REPORT_VIEWS[5].key, "allocation");
  assert.deepEqual(REPORT_VIEWS.slice(6).map((entry) => entry.key),
    ["tags-catalog", "tags-by-person"]);
  ["project", "person"].forEach((subject) => {
    assert.ok(index("by-" + subject) < index("allocation-by-" + subject), subject);
  });
  assert.ok(index("by-tag") < index("allocation-by-project"));
});

test("every name says what the view shows, and no two say the same thing", () => {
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

test("a report opens on its first view", () => {
  assert.equal(REPORT_VIEW_DEFAULT, "by-project");
  assert.equal(REPORT_VIEW_DEFAULT, REPORT_VIEWS[0].key);
  assert.equal(normalizeReportView(undefined), REPORT_VIEW_DEFAULT);
  assert.equal(normalizeReportView(null), REPORT_VIEW_DEFAULT);
});

test("a stored selection that names no view falls back on the default", () => {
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

test("every view survives a stored selection and is named by its own label", () => {
  REPORT_VIEWS.forEach((entry) => {
    assert.equal(isReportViewKey(entry.key), true);
    assert.equal(normalizeReportView(entry.key), entry.key);
    assert.equal(reportViewLabel(entry.key), entry.label);
  });
  assert.equal(reportViewLabel("nonsense"), REPORT_VIEWS[0].label);
  assert.equal(reportViewLabel(undefined), REPORT_VIEWS[0].label);
});

/* --- the By tag headings and measures ------------------------------------ */

test("the merged By tag heading names the active measure, while its rail label stays By tag", () => {
  assert.equal(reportViewLabel("by-tag"), "By tag");
  assert.equal(reportViewHeading("by-tag", "fte"), "FTE-days by tag");
  assert.equal(reportViewHeading("by-tag", "allocation"), "Allocation by tag");
  // A malformed measure falls back to FTE-days, like every setting.
  assert.equal(reportViewHeading("by-tag", "nope"), "FTE-days by tag");
  // Other views' headings are their own labels, whatever the measure.
  assert.equal(reportViewHeading("by-project", "allocation"), "FTE-days by project");
  assert.equal(reportViewHeading("allocation", "fte"), "Allocation against capacity");
});

test("the By tag view has two measures, FTE-days by default, and anything else falls back", () => {
  assert.deepEqual([...REPORT_TAG_MEASURES], ["fte", "allocation"]);
  assert.equal(REPORT_TAG_MEASURE_DEFAULT, "fte");
  assert.equal(isReportTagMeasure("fte"), true);
  assert.equal(isReportTagMeasure("allocation"), true);
  [undefined, null, "", "FTE", "Allocation", "percent", 0, 42, true, [], {}].forEach((raw) => {
    assert.equal(isReportTagMeasure(raw), false, String(raw));
    assert.equal(normalizeReportTagMeasure(raw), REPORT_TAG_MEASURE_DEFAULT, String(raw));
  });
  assert.equal(normalizeReportTagMeasure("allocation"), "allocation");
});

/* --- the by-tag display mode --------------------------------------------- */

test("the by-tag view has two modes, Table by default, and anything else falls back", () => {
  assert.deepEqual([...REPORT_TAG_MODES], ["table", "area"]);
  assert.equal(REPORT_TAG_MODE_DEFAULT, "table");
  assert.equal(isReportTagMode("table"), true);
  assert.equal(isReportTagMode("area"), true);
  [undefined, null, "", "chart", "Table", "AREA", 0, 42, true, [], {}].forEach((raw) => {
    assert.equal(isReportTagMode(raw), false, String(raw));
    assert.equal(normalizeReportTagMode(raw), REPORT_TAG_MODE_DEFAULT, String(raw));
  });
  assert.equal(normalizeReportTagMode("area"), "area");
});
