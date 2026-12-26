/*
 * PACT reports: the six reports the Report page shows one at a time, and the
 * rule for which one a stored selection names.
 *
 * The list is the report's rail, in its order: By project, By person, By tag,
 * Utilisation, and the two tag reports last - Tag catalog, then Tag matrix. Each
 * label names the report by its subject - for the three merged
 * reports, the subject both measures share - rather than by the shape of the
 * chart or table that draws it, which is what makes the rail readable under its
 * Reports heading. The Report page draws only the selected report, and the
 * selection is a report setting kept in the config, so returning to the Report
 * page resumes where the owner left off.
 *
 * A plain ES module importing only the Currency rule, so the browser
 * (public/app.js), the view state (public/lib/view.mjs) and `node --test` read
 * the same source.
 */
import { normalizeCurrency } from "./cost.mjs";

export const REPORT_VIEWS = Object.freeze([
  Object.freeze({ key: "by-project", label: "By project" }),
  Object.freeze({ key: "by-person", label: "By person" }),
  Object.freeze({ key: "by-tag", label: "By tag" }),
  Object.freeze({ key: "allocation", label: "Utilisation" }),
  Object.freeze({ key: "tags-catalog", label: "Tag catalog" }),
  Object.freeze({ key: "tag-matrix", label: "Tag matrix" })
]);

// The Report page opens on its first report: By project.
export const REPORT_VIEW_DEFAULT = REPORT_VIEWS[0].key;

// A stored selection that named a view before it was merged or renamed. It
// opens the report that replaced it - in the measure it used to be where one
// applies, never silently in the other one.
export const REPORT_VIEW_MIGRATIONS = Object.freeze({
  "allocation-by-tag": Object.freeze({ key: "by-tag", measure: "allocation" }),
  "allocation-by-project": Object.freeze({ key: "by-project", measure: "allocation" }),
  "allocation-by-person": Object.freeze({ key: "by-person", measure: "allocation" }),
  // The matrix was once named for its People level alone. A stored selection
  // naming the old view opens the matrix on its default People level.
  "tags-by-person": Object.freeze({ key: "tag-matrix" })
});

// The spellings a reader may still type for a report that was renamed or that
// was once listed on the rail with a `report` suffix. They are accepted where
// a report is chosen, and read as the report that replaced them.
export const REPORT_VIEW_ALIASES = Object.freeze({
  "tags-by-person": "tag-matrix",
  "tags by person": "tag-matrix",
  "by project": "by-project",
  "by person": "by-person",
  "by tag": "by-tag",
  "allocation against capacity": "allocation",
  "allocation against capacity report": "allocation",
  "utilisation": "allocation",
  "utilisation report": "allocation",
  "tags catalog": "tags-catalog",
  "tags catalog report": "tags-catalog",
  "tag catalog": "tags-catalog",
  "tag matrix": "tag-matrix",
  "by project report": "by-project",
  "by person report": "by-person",
  "by tag report": "by-tag",
  "tag catalog report": "tags-catalog",
  "tag matrix report": "tag-matrix"
});

// Whether a stored value names one of the reports at all. Anything else - a
// missing key, a number, a view that was renamed - is not a selection.
export function isReportViewKey(value) {
  return REPORT_VIEWS.some(function (entry) { return entry.key === value; });
}

function reportViewMigration(value) {
  return Object.prototype.hasOwnProperty.call(REPORT_VIEW_MIGRATIONS, value)
    ? REPORT_VIEW_MIGRATIONS[value]
    : null;
}

function reportViewAlias(value) {
  return Object.prototype.hasOwnProperty.call(REPORT_VIEW_ALIASES, value)
    ? REPORT_VIEW_ALIASES[value]
    : null;
}

// A stored selection read as a report: an old view key migrates to the report
// that replaced it, an earlier name aliases to the report that wears it now,
// and an unknown or malformed one is the default rather than a blank panel.
export function normalizeReportView(value) {
  const migration = reportViewMigration(value);
  if (migration) return migration.key;
  const alias = reportViewAlias(value);
  if (alias) return alias;
  return isReportViewKey(value) ? value : REPORT_VIEW_DEFAULT;
}

// The measure a migrated stored selection implies for By tag, or null when it
// names none. The two merged reports keep their measures apart, so a migration
// names only its own report's measure.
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

// The name a report wears in the rail, from the one list, so the rail and the
// content can never say two different things for one report.
export function reportViewLabel(value) {
  const key = normalizeReportView(value);
  const entry = REPORT_VIEWS.find(function (e) { return e.key === key; });
  return entry ? entry.label : REPORT_VIEWS[0].label;
}

// A merged report's Measure: the plan's FTE-days, a share of the capacity
// the plan offers, or the rated Cost of that work. FTE-days stays the default.
export const REPORT_MEASURES = Object.freeze(["fte", "allocation", "cost"]);
export const REPORT_MEASURE_DEFAULT = REPORT_MEASURES[0];

export function isReportMeasure(value) {
  return REPORT_MEASURES.indexOf(value) !== -1;
}

// A stored measure as a measure: an unknown or malformed value falls back to
// FTE-days.
export function normalizeReportMeasure(value) {
  return isReportMeasure(value) ? value : REPORT_MEASURE_DEFAULT;
}

// The By tag report's own names for the shared measure rules, kept so the tag
// report, the CLI and the config read each report's setting apart.
export const REPORT_TAG_MEASURES = REPORT_MEASURES;
export const REPORT_TAG_MEASURE_DEFAULT = REPORT_MEASURE_DEFAULT;
export function isReportTagMeasure(value) { return isReportMeasure(value); }
export function normalizeReportTagMeasure(value) { return normalizeReportMeasure(value); }

// The By tag report's own Level: whether its rows pivot Project tags or People
// tags. Projects stays the default.
export const REPORT_TAG_LEVELS = Object.freeze(["projects", "people"]);
export const REPORT_TAG_LEVEL_DEFAULT = REPORT_TAG_LEVELS[0];

export function isReportTagLevel(value) {
  return REPORT_TAG_LEVELS.indexOf(value) !== -1;
}

// A stored By tag level as a level: an unknown or malformed value falls back to
// Projects, so an old stored view stays on the project-tag pivot.
export function normalizeReportTagLevel(value) {
  return isReportTagLevel(value) ? value : REPORT_TAG_LEVEL_DEFAULT;
}

// The By project report's own Measure setting, independent from By tag's.
export const REPORT_PROJECT_MEASURES = REPORT_MEASURES;
export const REPORT_PROJECT_MEASURE_DEFAULT = REPORT_MEASURE_DEFAULT;
export function isReportProjectMeasure(value) { return isReportMeasure(value); }
export function normalizeReportProjectMeasure(value) { return normalizeReportMeasure(value); }

// The By person report's own Measure setting, independent from the other two.
// By person is Table-only, so it has no Display setting of its own.
export const REPORT_PERSON_MEASURES = REPORT_MEASURES;
export const REPORT_PERSON_MEASURE_DEFAULT = REPORT_MEASURE_DEFAULT;
export function isReportPersonMeasure(value) { return isReportMeasure(value); }
export function normalizeReportPersonMeasure(value) { return normalizeReportMeasure(value); }

// The Tag matrix report's three Levels: which records its rows are and whose
// tags its columns list. People stays the default.
export const REPORT_MATRIX_LEVELS = Object.freeze(["people", "projects", "assignments"]);
export const REPORT_MATRIX_LEVEL_DEFAULT = REPORT_MATRIX_LEVELS[0];

export function isReportMatrixLevel(value) {
  return REPORT_MATRIX_LEVELS.indexOf(value) !== -1;
}

// A stored matrix level as a level: an unknown or malformed value falls back
// to People.
export function normalizeReportMatrixLevel(value) {
  return isReportMatrixLevel(value) ? value : REPORT_MATRIX_LEVEL_DEFAULT;
}

// The heading the Tag matrix draws for each level.
export const REPORT_MATRIX_HEADINGS = Object.freeze({
  people: "Tags by person",
  projects: "Tags by project",
  assignments: "Tags by assignment"
});

export function reportMatrixHeading(value) {
  return REPORT_MATRIX_HEADINGS[normalizeReportMatrixLevel(value)];
}

// The heading a report draws. A merged report names the active Measure in its
// heading while its rail entry stays the subject both measures share; under
// Cost the heading also states the plan's Currency once, since the cost figures
// in cells and ticks carry no code of their own. The Tag matrix names its
// active Level; every other report's heading is its label.
function costHeading(base, currency) {
  return base + " (" + normalizeCurrency(currency) + ")";
}

export function reportViewHeading(value, measure, matrixLevel, currency) {
  const key = normalizeReportView(value);
  if (key === "tag-matrix") {
    // The second argument is the measure on every other view; accept a level
    // spelled there too so a caller need not pass an unused null.
    const level = matrixLevel === undefined && isReportMatrixLevel(measure) ? measure : matrixLevel;
    return reportMatrixHeading(level);
  }
  if (key === "by-tag") {
    const tagMeasure = normalizeReportTagMeasure(measure);
    return tagMeasure === "allocation"
      ? "Allocation by tag"
      : tagMeasure === "cost"
        ? costHeading("Cost by tag", currency)
        : "FTE-days by tag";
  }
  if (key === "by-project") {
    const projectMeasure = normalizeReportProjectMeasure(measure);
    return projectMeasure === "allocation"
      ? "Allocation by project"
      : projectMeasure === "cost"
        ? costHeading("Cost by project", currency)
        : "FTE-days by project";
  }
  if (key === "by-person") {
    const personMeasure = normalizeReportPersonMeasure(measure);
    return personMeasure === "allocation"
      ? "Allocation by person"
      : personMeasure === "cost"
        ? costHeading("Cost by person", currency)
        : "FTE-days by person";
  }
  const entry = REPORT_VIEWS.find(function (e) { return e.key === key; });
  return entry ? entry.label : REPORT_VIEWS[0].label;
}

// A merged report's Display settings: the table the report has always drawn,
// or the stacked area chart(s). Table stays the default.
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

// The By project report's own Display setting, independent from By tag's.
export const REPORT_PROJECT_MODES = REPORT_MODES;
export const REPORT_PROJECT_MODE_DEFAULT = REPORT_MODE_DEFAULT;
export function isReportProjectMode(value) { return isReportMode(value); }
export function normalizeReportProjectMode(value) { return normalizeReportMode(value); }

// The Tag catalog report's own Rows setting: the per-tag counts table, or the
// active level's record table with its assigned tags. By tag stays the default.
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

// The Tag catalog report's own Level: which records its By record table draws
// and whose tags its chooser offers. People stays the default, matching the
// Tag matrix, and it is kept independent of every other report setting.
export const REPORT_CATALOG_LEVELS = Object.freeze(["people", "projects", "assignments"]);
export const REPORT_CATALOG_LEVEL_DEFAULT = REPORT_CATALOG_LEVELS[0];

export function isReportCatalogLevel(value) {
  return REPORT_CATALOG_LEVELS.indexOf(value) !== -1;
}

// A stored catalogue level as a level: an unknown or malformed value falls back
// to People, so an old stored view stays on People.
export function normalizeReportCatalogLevel(value) {
  return isReportCatalogLevel(value) ? value : REPORT_CATALOG_LEVEL_DEFAULT;
}
