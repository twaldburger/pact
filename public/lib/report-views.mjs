/*
 * PACT report views: the six views a report shows one at a time, and the rule
 * for which one a stored selection names.
 *
 * The list is the report's navigation panel, in its order: the merged By
 * project view, the merged By person view, the merged By tag view, Allocation
 * against capacity, and the two tag views last - the Tags Catalog, then Tags by
 * person. Each label names the view by its subject - for the three merged
 * views, the subject both measures share - rather than by the shape of the
 * chart or table that draws it, which is what makes the panel readable on its
 * own. The report draws only the selected view, and the selection is a view
 * setting kept in the config, so returning to the report resumes where the
 * owner left off.
 *
 * A plain ES module with no imports, so the browser (public/app.js), the view
 * state (public/lib/view.mjs) and `node --test` read the same source.
 */

export const REPORT_VIEWS = Object.freeze([
  Object.freeze({ key: "by-project", label: "By project" }),
  Object.freeze({ key: "by-person", label: "By person" }),
  Object.freeze({ key: "by-tag", label: "By tag" }),
  Object.freeze({ key: "allocation", label: "Allocation against capacity" }),
  Object.freeze({ key: "tags-catalog", label: "Tags Catalog" }),
  Object.freeze({ key: "tags-by-person", label: "Tags by person" })
]);

// A report opens on its first view: the plan's By project view.
export const REPORT_VIEW_DEFAULT = REPORT_VIEWS[0].key;

// A stored selection that named a separate Allocation view before its two
// measures were merged into one page. It opens the merged page in the measure
// it used to be, never silently in the other one.
export const REPORT_VIEW_MIGRATIONS = Object.freeze({
  "allocation-by-tag": Object.freeze({ key: "by-tag", measure: "allocation" }),
  "allocation-by-project": Object.freeze({ key: "by-project", measure: "allocation" }),
  "allocation-by-person": Object.freeze({ key: "by-person", measure: "allocation" })
});

// Whether a stored value names one of the views at all. Anything else - a
// missing key, a number, a view that was renamed - is not a selection.
export function isReportViewKey(value) {
  return REPORT_VIEWS.some(function (entry) { return entry.key === value; });
}

function reportViewMigration(value) {
  return Object.prototype.hasOwnProperty.call(REPORT_VIEW_MIGRATIONS, value)
    ? REPORT_VIEW_MIGRATIONS[value]
    : null;
}

// A stored selection read as a view: an old view key migrates to the view that
// replaced it, and an unknown or malformed one is the default rather than a
// blank panel.
export function normalizeReportView(value) {
  const migration = reportViewMigration(value);
  if (migration) return migration.key;
  return isReportViewKey(value) ? value : REPORT_VIEW_DEFAULT;
}

// The measure a migrated stored selection implies for By tag, or null when it
// names none. The two merged views keep their measures apart, so a migration
// names only its own page's measure.
export function migratedReportTagMeasure(value) {
  const migration = reportViewMigration(value);
  return migration && migration.key === "by-tag" ? migration.measure : null;
}

// The same for By project: an old Allocation by project selection opens the
// merged project page in Allocation measure, while every other selection -
// `by-project` included - leaves the project measure alone.
export function migratedReportProjectMeasure(value) {
  const migration = reportViewMigration(value);
  return migration && migration.key === "by-project" ? migration.measure : null;
}

// The same for By person: an old Allocation by person selection opens the
// merged person page in Allocation measure.
export function migratedReportPersonMeasure(value) {
  const migration = reportViewMigration(value);
  return migration && migration.key === "by-person" ? migration.measure : null;
}

// The label a view's panel entry wears, from the one list, so the panel can
// never say two different things for one view.
export function reportViewLabel(value) {
  const key = normalizeReportView(value);
  const entry = REPORT_VIEWS.find(function (e) { return e.key === key; });
  return entry ? entry.label : REPORT_VIEWS[0].label;
}

// A merged view's measures: the plan's FTE-days, or a share of the capacity
// the plan offers. FTE-days stays the default.
export const REPORT_MEASURES = Object.freeze(["fte", "allocation"]);
export const REPORT_MEASURE_DEFAULT = REPORT_MEASURES[0];

export function isReportMeasure(value) {
  return REPORT_MEASURES.indexOf(value) !== -1;
}

// A stored measure as a measure: an unknown or malformed value falls back to
// FTE-days.
export function normalizeReportMeasure(value) {
  return isReportMeasure(value) ? value : REPORT_MEASURE_DEFAULT;
}

// The By tag view's own names for the shared measure rules, kept so the tag
// view, the CLI and the config read each view's setting apart.
export const REPORT_TAG_MEASURES = REPORT_MEASURES;
export const REPORT_TAG_MEASURE_DEFAULT = REPORT_MEASURE_DEFAULT;
export function isReportTagMeasure(value) { return isReportMeasure(value); }
export function normalizeReportTagMeasure(value) { return normalizeReportMeasure(value); }

// The By project view's own measure setting, independent from By tag's.
export const REPORT_PROJECT_MEASURES = REPORT_MEASURES;
export const REPORT_PROJECT_MEASURE_DEFAULT = REPORT_MEASURE_DEFAULT;
export function isReportProjectMeasure(value) { return isReportMeasure(value); }
export function normalizeReportProjectMeasure(value) { return normalizeReportMeasure(value); }

// The By person view's own measure setting, independent from the other two.
// By person is Table-only, so it has no display mode of its own.
export const REPORT_PERSON_MEASURES = REPORT_MEASURES;
export const REPORT_PERSON_MEASURE_DEFAULT = REPORT_MEASURE_DEFAULT;
export function isReportPersonMeasure(value) { return isReportMeasure(value); }
export function normalizeReportPersonMeasure(value) { return normalizeReportMeasure(value); }

// The heading a view draws. A merged page names the active measure in its
// heading while its panel entry stays the subject both measures share; every
// other view's heading is its label.
export function reportViewHeading(value, measure) {
  const key = normalizeReportView(value);
  if (key === "by-tag") {
    return normalizeReportTagMeasure(measure) === "allocation"
      ? "Allocation by tag"
      : "FTE-days by tag";
  }
  if (key === "by-project") {
    return normalizeReportProjectMeasure(measure) === "allocation"
      ? "Allocation by project"
      : "FTE-days by project";
  }
  if (key === "by-person") {
    return normalizeReportPersonMeasure(measure) === "allocation"
      ? "Allocation by person"
      : "FTE-days by person";
  }
  const entry = REPORT_VIEWS.find(function (e) { return e.key === key; });
  return entry ? entry.label : REPORT_VIEWS[0].label;
}

// A merged view's display modes: the table the view has always drawn, or the
// stacked area chart(s). Table stays the default.
export const REPORT_MODES = Object.freeze(["table", "area"]);
export const REPORT_MODE_DEFAULT = REPORT_MODES[0];

export function isReportMode(value) {
  return REPORT_MODES.indexOf(value) !== -1;
}

// A stored mode as a mode: an unknown or malformed value falls back to Table.
export function normalizeReportMode(value) {
  return isReportMode(value) ? value : REPORT_MODE_DEFAULT;
}

export const REPORT_TAG_MODES = REPORT_MODES;
export const REPORT_TAG_MODE_DEFAULT = REPORT_MODE_DEFAULT;
export function isReportTagMode(value) { return isReportMode(value); }
export function normalizeReportTagMode(value) { return normalizeReportMode(value); }

// The By project view's own display mode, independent from By tag's.
export const REPORT_PROJECT_MODES = REPORT_MODES;
export const REPORT_PROJECT_MODE_DEFAULT = REPORT_MODE_DEFAULT;
export function isReportProjectMode(value) { return isReportMode(value); }
export function normalizeReportProjectMode(value) { return normalizeReportMode(value); }

// The Tags Catalog's own mode: the per-tag counts table, or the three tables
// of records with their assigned tags. By tag stays the default.
export const REPORT_CATALOG_MODES = Object.freeze(["tag", "record"]);
export const REPORT_CATALOG_MODE_DEFAULT = REPORT_CATALOG_MODES[0];

export function isReportCatalogMode(value) {
  return REPORT_CATALOG_MODES.indexOf(value) !== -1;
}

// A stored catalogue mode as a mode: an unknown or malformed value falls back
// to By tag.
export function normalizeReportCatalogMode(value) {
  return isReportCatalogMode(value) ? value : REPORT_CATALOG_MODE_DEFAULT;
}
