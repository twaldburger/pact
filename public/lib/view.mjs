/*
 * PACT view state: the whole of what the interface draws the plan with rather
 * than what the plan holds - the Zoom and the row height, the report's own
 * zoom and which of its views is showing, the weekend band, the holiday band,
 * the milestone rules, the availability lines, the assignment blocks, the Grid
 * dividers, the Minimap and the Marker's own visibility, the ADO marks, the
 * Colour palette, what a block's label names, whether the Stack rail is folded,
 * the two sort keys and the ADO stack ranks the Projects sort holds beside
 * them. It lives in
 * `data/config.json` beside the active plan file, so it survives a reload; the
 * Filter and the Marker's date do not, being a query and a cursor rather than
 * settings.
 *
 * A plain ES module with no DOM and no server, so the browser (public/app.js),
 * the server (lib/config.mjs) and `node --test` all read exactly the same
 * source. Every rule here is pure.
 *
 * `normalizeView` is the whole contract on a stored value: a missing, malformed
 * or unreadable key falls back to that key's default alone, so a single bad
 * value can never break the view or a config the app refuses to start with.
 */
import {
  ZOOM_DEFAULT,
  ZOOM_LEVELS,
  isZoom,
  ROW_HEIGHT_DEFAULT,
  clampRowHeight,
  GRID_SPACING_DEFAULTS,
  clampGridSpacing
} from "./timeline.mjs";
import { PALETTE_DEFAULT, isPalette } from "./palette.mjs";
import { BLOCK_LABEL_DEFAULT, isBlockLabel } from "./label.mjs";
import { STACK_COLLAPSED_DEFAULT, STACK_VALUE_DEFAULT, normalizeStackValue } from "./stack.mjs";
import {
  REPORT_VIEW_DEFAULT,
  REPORT_TAG_MEASURE_DEFAULT,
  REPORT_TAG_MODE_DEFAULT,
  REPORT_TAG_LEVEL_DEFAULT,
  REPORT_PROJECT_MEASURE_DEFAULT,
  REPORT_PROJECT_MODE_DEFAULT,
  REPORT_PERSON_MEASURE_DEFAULT,
  REPORT_CATALOG_MODE_DEFAULT,
  REPORT_CATALOG_LEVEL_DEFAULT,
  REPORT_MATRIX_LEVEL_DEFAULT,
  isReportTagMeasure,
  isReportTagLevel,
  isReportProjectMeasure,
  isReportPersonMeasure,
  isReportCatalogMode,
  isReportCatalogLevel,
  isReportMatrixLevel,
  migratedReportTagMeasure,
  migratedReportProjectMeasure,
  migratedReportPersonMeasure,
  normalizeReportView,
  normalizeReportTagMode,
  normalizeReportProjectMode
} from "./report-views.mjs";
import { MINIMAP_DEFAULT } from "./minimap.mjs";
import {
  ASCENDING,
  DESCENDING,
  findSortKey,
  defaultDirection,
  defaultSort
} from "./sort.mjs";

/*
 * What the app ships with: exactly the values the interface opened on while
 * every one of these was session-only. These are the defaults a missing key
 * reads as, and the values Reset view restores.
 */
export const VIEW_DEFAULTS = Object.freeze({
  zoom: ZOOM_DEFAULT,
  reportZoom: ZOOM_DEFAULT,
  reportView: REPORT_VIEW_DEFAULT,
  // The by-tag view's measure: FTE-days (the default) or each tag's share of
  // the capacity the plan offers, under the same cards and area plots.
  reportTagMeasure: REPORT_TAG_MEASURE_DEFAULT,
  // The by-tag view's display mode: its table (the default) or stacked area
  // charts, one per key.
  reportTagMode: REPORT_TAG_MODE_DEFAULT,
  // The by-tag view's own level: Project tags (the default) or People tags.
  reportTagLevel: REPORT_TAG_LEVEL_DEFAULT,
  // The by-project view's own measure, stored apart from By tag's so each
  // merged view remembers what the owner last chose there.
  reportProjectMeasure: REPORT_PROJECT_MEASURE_DEFAULT,
  // The by-project view's display mode: its table (the default) or one stacked
  // project area chart.
  reportProjectMode: REPORT_PROJECT_MODE_DEFAULT,
  // The by-person view's own measure, stored apart from the other merged views'
  // so each remembers what the owner last chose there. By person is Table-only.
  reportPersonMeasure: REPORT_PERSON_MEASURE_DEFAULT,
  // The Tag catalog's mode: its per-tag counts table (the default) or its
  // active level's record table. Independent of every other saved setting.
  reportCatalogMode: REPORT_CATALOG_MODE_DEFAULT,
  // The Tag catalog's own level: People (the default), Projects or Assignments.
  // Independent of every other report setting.
  reportCatalogLevel: REPORT_CATALOG_LEVEL_DEFAULT,
  // The Tag matrix's own level: People (the default), Projects or Assignments.
  // Independent of every other report setting.
  reportMatrixLevel: REPORT_MATRIX_LEVEL_DEFAULT,
  rowHeight: ROW_HEIGHT_DEFAULT,
  gridSpacing: GRID_SPACING_DEFAULTS,
  weekends: false,
  holidays: false,
  milestones: false,
  // The dashed line each row draws at its Availability, the only mark of it in
  // the grid. Hidden by default.
  availabilityLines: false,
  // The blocks each row draws its work as. Drawn by default, which is how the
  // grid opened while assignments were not a setting: an untouched plan looks
  // exactly as it did.
  assignments: true,
  dividers: true,
  minimap: MINIMAP_DEFAULT,
  // The Marker - the line the totals are read at - is drawn by default, which
  // is how the grid opened while its visibility was not a setting.
  marker: true,
  // The small glyph a linked record wears on the Plan page. Drawn by default,
  // so a plan with no links looks exactly as it did before there was a mark.
  adoMarks: true,
  palette: PALETTE_DEFAULT,
  // What a block's label names: its Project, its Assignment's own name, both,
  // or no labels at all. Both is the default.
  blockLabel: BLOCK_LABEL_DEFAULT,
  stackCollapsed: STACK_COLLAPSED_DEFAULT,
  // What each Projects stack row shows: its whole-plan FTE-days (the default)
  // or its Cost in the plan's Currency. Remembered independently of the
  // reports' Measures, and Reset view returns it to FTE-days.
  stackValue: STACK_VALUE_DEFAULT,
  // Each list sorts by Name ascending unless someone chooses another order or
  // explicitly keeps the plan's own order.
  sort: Object.freeze({
    projects: Object.freeze(defaultSort("projects")),
    people: Object.freeze(defaultSort("people"))
  }),
  // The ADO stack rank of each linked Project's work item, read only when
  // someone picks the Projects sort key that needs them. Stored beside the
  // sort so a reload keeps the order without a call; empty until then.
  adoStackRanks: Object.freeze({})
});

// The keys the view owns, in one place so a writer knows what it may store.
export const VIEW_KEYS = Object.freeze([
  "zoom",
  "reportZoom",
  "reportView",
  "reportTagMeasure",
  "reportTagMode",
  "reportTagLevel",
  "reportProjectMeasure",
  "reportProjectMode",
  "reportPersonMeasure",
  "reportCatalogMode",
  "reportCatalogLevel",
  "reportMatrixLevel",
  "rowHeight",
  "gridSpacing",
  "weekends",
  "holidays",
  "milestones",
  "availabilityLines",
  "assignments",
  "dividers",
  "minimap",
  "marker",
  "adoMarks",
  "palette",
  "blockLabel",
  "stackCollapsed",
  "stackValue",
  "sort",
  "adoStackRanks"
]);

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function booleanOr(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

/*
 * One list's sort as stored: `null` for an explicit plan-order choice, or a
 * chosen key with a direction. A missing or malformed value falls back to the
 * default of Name ascending; an unknown direction reads as that key's sensible
 * one, so a half-written value still sorts.
 */
export function normalizeSort(kind, value) {
  if (value === null) return null;
  if (!isPlainObject(value)) return defaultSort(kind);
  const def = findSortKey(kind, value.key);
  if (!def) return defaultSort(kind);
  const direction = value.direction === ASCENDING || value.direction === DESCENDING
    ? value.direction
    : defaultDirection(kind, def.key);
  return { key: def.key, direction: direction };
}

// The ADO stack ranks as stored: only finite numbers are kept, keyed by Project
// id. Anything else is dropped on its own, so a malformed rank cannot break the
// view or displace a Project that has one.
export function normalizeAdoStackRanks(raw) {
  if (!isPlainObject(raw)) return {};
  const out = {};
  Object.keys(raw).forEach(function (id) {
    const value = raw[id];
    if (id !== "" && typeof value === "number" && Number.isFinite(value)) out[id] = value;
  });
  return out;
}

// One zoom's spacing as stored: a whole number of pixels inside the range, or
// that zoom's own default when the stored value is missing or malformed. Each
// of the four falls back alone, so one bad width never loses the other three.
function normalizeGridSpacing(raw) {
  const source = isPlainObject(raw) ? raw : {};
  const spacing = {};
  ZOOM_LEVELS.forEach((zoom) => {
    const value = source[zoom];
    spacing[zoom] = typeof value === "number" && Number.isFinite(value)
      ? clampGridSpacing(value)
      : GRID_SPACING_DEFAULTS[zoom];
  });
  return spacing;
}

// One list's sort from a stored view: a missing or malformed sort object falls
// back to the default, while an explicit null on a well-formed sort object is
// the plan-order choice.
function storedSort(source, kind) {
  if (!isPlainObject(source.sort)) return defaultSort(kind);
  return normalizeSort(kind, source.sort[kind]);
}

/*
 * A stored view read into the full shape, every key present. Anything that is
 * not a plain object reads as all defaults, and each key falls back on its own:
 * the others are kept.
 */
export function normalizeView(raw) {
  const source = isPlainObject(raw) ? raw : {};
  // A stored old view key migrates to its merged page in the measure it used to
  // be; an explicit stored measure still wins when there is one. The two merged
  // pages migrate their own measures apart.
  const migratedTag = migratedReportTagMeasure(source.reportView);
  const migratedProject = migratedReportProjectMeasure(source.reportView);
  const migratedPerson = migratedReportPersonMeasure(source.reportView);
  return {
    zoom: isZoom(source.zoom) ? source.zoom : VIEW_DEFAULTS.zoom,
    // The report's own level, so the grid moving to Day never turns the report
    // into 365 columns. A separate key, falling back on its own like the rest.
    reportZoom: isZoom(source.reportZoom) ? source.reportZoom : VIEW_DEFAULTS.reportZoom,
    // Which of the report's six reports is showing. Its own key, falling back
    // on its own to the first view, so a renamed view opens a report rather
    // than a blank panel.
    reportView: normalizeReportView(source.reportView),
    reportTagMeasure: isReportTagMeasure(source.reportTagMeasure)
      ? source.reportTagMeasure
      : (migratedTag || REPORT_TAG_MEASURE_DEFAULT),
    reportTagMode: normalizeReportTagMode(source.reportTagMode),
    reportTagLevel: isReportTagLevel(source.reportTagLevel)
      ? source.reportTagLevel
      : REPORT_TAG_LEVEL_DEFAULT,
    reportProjectMeasure: isReportProjectMeasure(source.reportProjectMeasure)
      ? source.reportProjectMeasure
      : (migratedProject || REPORT_PROJECT_MEASURE_DEFAULT),
    reportProjectMode: normalizeReportProjectMode(source.reportProjectMode),
    reportPersonMeasure: isReportPersonMeasure(source.reportPersonMeasure)
      ? source.reportPersonMeasure
      : (migratedPerson || REPORT_PERSON_MEASURE_DEFAULT),
    reportCatalogMode: isReportCatalogMode(source.reportCatalogMode)
      ? source.reportCatalogMode
      : REPORT_CATALOG_MODE_DEFAULT,
    reportCatalogLevel: isReportCatalogLevel(source.reportCatalogLevel)
      ? source.reportCatalogLevel
      : REPORT_CATALOG_LEVEL_DEFAULT,
    reportMatrixLevel: isReportMatrixLevel(source.reportMatrixLevel)
      ? source.reportMatrixLevel
      : REPORT_MATRIX_LEVEL_DEFAULT,
    rowHeight: typeof source.rowHeight === "number" && Number.isFinite(source.rowHeight)
      ? clampRowHeight(source.rowHeight)
      : VIEW_DEFAULTS.rowHeight,
    gridSpacing: normalizeGridSpacing(source.gridSpacing),
    weekends: booleanOr(source.weekends, VIEW_DEFAULTS.weekends),
    holidays: booleanOr(source.holidays, VIEW_DEFAULTS.holidays),
    milestones: booleanOr(source.milestones, VIEW_DEFAULTS.milestones),
    availabilityLines: booleanOr(source.availabilityLines, VIEW_DEFAULTS.availabilityLines),
    assignments: booleanOr(source.assignments, VIEW_DEFAULTS.assignments),
    dividers: booleanOr(source.dividers, VIEW_DEFAULTS.dividers),
    minimap: booleanOr(source.minimap, VIEW_DEFAULTS.minimap),
    marker: booleanOr(source.marker, VIEW_DEFAULTS.marker),
    adoMarks: booleanOr(source.adoMarks, VIEW_DEFAULTS.adoMarks),
    palette: isPalette(source.palette) ? source.palette : VIEW_DEFAULTS.palette,
    blockLabel: isBlockLabel(source.blockLabel) ? source.blockLabel : VIEW_DEFAULTS.blockLabel,
    stackCollapsed: booleanOr(source.stackCollapsed, VIEW_DEFAULTS.stackCollapsed),
    stackValue: normalizeStackValue(source.stackValue),
    sort: {
      projects: storedSort(source, "projects"),
      people: storedSort(source, "people")
    },
    adoStackRanks: normalizeAdoStackRanks(source.adoStackRanks)
  };
}
