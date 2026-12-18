/*
 * PACT report views: the eight views a report shows one at a time, and the rule
 * for which one a stored selection names.
 *
 * The list is the report's navigation panel, in its order: the two FTE-days
 * views by subject, then the merged By tag view whose heading names the active
 * measure, then the two Allocation views by subject, Allocation against
 * capacity, and the two tag views last - the Tags Catalog, then Tags by person.
 * Each label names the view by its subject - or, for By tag, the subject both
 * measures share - rather than by the shape of the chart or table that draws
 * it, which is what makes the panel readable on its own. The report draws only
 * the selected view, and the selection is a view setting kept in the config, so
 * returning to the report resumes where the owner left off.
 *
 * A plain ES module with no imports, so the browser (public/app.js), the view
 * state (public/lib/view.mjs) and `node --test` read the same source.
 */

export const REPORT_VIEWS = Object.freeze([
  Object.freeze({ key: "by-project", label: "FTE-days by project" }),
  Object.freeze({ key: "by-person", label: "FTE-days by person" }),
  Object.freeze({ key: "by-tag", label: "By tag" }),
  Object.freeze({ key: "allocation-by-project", label: "Allocation by project" }),
  Object.freeze({ key: "allocation-by-person", label: "Allocation by person" }),
  Object.freeze({ key: "allocation", label: "Allocation against capacity" }),
  Object.freeze({ key: "tags-catalog", label: "Tags Catalog" }),
  Object.freeze({ key: "tags-by-person", label: "Tags by person" })
]);

// A report opens on its first view: the plan's FTE-days by project.
export const REPORT_VIEW_DEFAULT = REPORT_VIEWS[0].key;

// A stored selection that named the separate Allocation by tag view before the
// two tag measures were merged into one page. It opens the merged page in the
// measure it used to be, never silently in the other one.
export const REPORT_VIEW_MIGRATIONS = Object.freeze({
  "allocation-by-tag": Object.freeze({ key: "by-tag", measure: "allocation" })
});

// Whether a stored value names one of the views at all. Anything else - a
// missing key, a number, a view that was renamed - is not a selection.
export function isReportViewKey(value) {
  return REPORT_VIEWS.some(function (entry) { return entry.key === value; });
}

// A stored selection read as a view: an old view key migrates to the view that
// replaced it, and an unknown or malformed one is the default rather than a
// blank panel.
export function normalizeReportView(value) {
  if (Object.prototype.hasOwnProperty.call(REPORT_VIEW_MIGRATIONS, value)) {
    return REPORT_VIEW_MIGRATIONS[value].key;
  }
  return isReportViewKey(value) ? value : REPORT_VIEW_DEFAULT;
}

// The measure a migrated stored selection implies, or null when it names none.
export function migratedReportTagMeasure(value) {
  return Object.prototype.hasOwnProperty.call(REPORT_VIEW_MIGRATIONS, value)
    ? REPORT_VIEW_MIGRATIONS[value].measure
    : null;
}

// The label a view's panel entry wears, from the one list, so the panel can
// never say two different things for one view.
export function reportViewLabel(value) {
  const key = normalizeReportView(value);
  const entry = REPORT_VIEWS.find(function (e) { return e.key === key; });
  return entry ? entry.label : REPORT_VIEWS[0].label;
}

// The by-tag view's measures: the plan's FTE-days, or each tag's share of the
// capacity the plan offers. FTE-days stays the default.
export const REPORT_TAG_MEASURES = Object.freeze(["fte", "allocation"]);
export const REPORT_TAG_MEASURE_DEFAULT = REPORT_TAG_MEASURES[0];

export function isReportTagMeasure(value) {
  return REPORT_TAG_MEASURES.indexOf(value) !== -1;
}

// A stored measure as a measure: an unknown or malformed value falls back to
// FTE-days.
export function normalizeReportTagMeasure(value) {
  return isReportTagMeasure(value) ? value : REPORT_TAG_MEASURE_DEFAULT;
}

// The heading a view draws. The merged By tag page names the active measure in
// its heading while its panel entry stays the one `By tag`; every other view's
// heading is its label.
export function reportViewHeading(value, measure) {
  const key = normalizeReportView(value);
  if (key === "by-tag") {
    return normalizeReportTagMeasure(measure) === "allocation"
      ? "Allocation by tag"
      : "FTE-days by tag";
  }
  const entry = REPORT_VIEWS.find(function (e) { return e.key === key; });
  return entry ? entry.label : REPORT_VIEWS[0].label;
}

// The by-tag view's display modes: the table the view has always drawn, or the
// stacked area charts. Table stays the default while the area plots are a POC.
export const REPORT_TAG_MODES = Object.freeze(["table", "area"]);
export const REPORT_TAG_MODE_DEFAULT = REPORT_TAG_MODES[0];

export function isReportTagMode(value) {
  return REPORT_TAG_MODES.indexOf(value) !== -1;
}

// A stored mode as a mode: an unknown or malformed value falls back to Table.
export function normalizeReportTagMode(value) {
  return isReportTagMode(value) ? value : REPORT_TAG_MODE_DEFAULT;
}
