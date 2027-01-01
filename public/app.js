/* PACT - the plan drawn from the server's JSON file, and the report on its own
 * page, both from this one script. Plain JavaScript as an ES module, no
 * framework, no build step. The page's <html data-view> says which view is
 * showing; the bar is mounted from ./lib/topbar.mjs, and the report draws its
 * own content where the grid would go. The plan lives in the active plan file
 * behind /api; the active file is chosen in the Plan file panel and remembered
 * in data/config.json. Every change the screen makes is sent to /api as it
 * happens, and the screen is redrawn from what the server returns. The panel
 * rules that are not about the DOM live in ./lib/panels.mjs, so `node --test`
 * can pin them. */
import {
  DEFAULT_STEP,
  STEP_MAX,
  clampAvailability,
  stepAvailability,
  suggestPersonTags,
  suggestProjectTags,
  suggestPersonLocations,
  suggestAssignmentTags,
  suggestMilestoneTags,
  withoutTag,
  archivedPersonRefusal,
  assignmentsHiddenRefusal,
  dropRefusal,
  outsideRangeRefusal,
  rangeSettingRefusal,
  clampShare,
  stepShare,
  shareFromDrag,
  normalizeStep,
  stepSettingRefusal
} from "./lib/panels.mjs";
import { offeredTags, tickToggled, commitLabel, committedTags, renamedTags, enterTags, choiceText, choiceRows, applyLabel } from "./lib/tag-picker.mjs";
import { planQuery } from "./lib/visibility.mjs";
import { OPTION_TIPS, optionsItems, optionDividerKeys, reportDisabledOptionKeys, dividerUnit, rangeControl, stepControl, paletteItems, paletteControl, blockLabelControl, blockLabelItems, currencyItems, currencyControl, stackValueItems, stackValueControl, sprintsItem, holidaysItem, tagsItem, milestonesItem, helpItem, adoItem, serverLogsItem, reportTip } from "./lib/options.mjs";
import {
  SERVER_LOGS_TITLE,
  SERVER_LOGS_LEVELS,
  SERVER_LOGS_HEIGHT_MIN,
  SERVER_LOGS_HEIGHT_MAX,
  SERVER_LOGS_HEIGHT_DEFAULT,
  SERVER_LOGS_HEIGHT_STEP,
  normalizeServerLogLevel,
  serverLogsHint,
  serverLogsEmpty,
  clampLogsHeight
} from "./lib/logs.mjs";
import { mountTopbar, viewFromAttribute, VIEW_PLAN, VIEW_REPORT, isReportView, reportDisabledControlIds } from "./lib/topbar.mjs";
import { reportBucketLabel, reportFigure, reportSharePercent, FILTER_HANDOFF_KEY, serializeFilterHandoff, parseFilterHandoff } from "./lib/report.mjs";
import { reportContent, tagKeyGroups, tagKeyState, tagKeyedTags, tagChoices, tagSelection, tagToggled, nextTagOff, TAG_CATALOG_LEVELS, TAG_SELECTION_BY_TAG_PEOPLE } from "./lib/report-content.mjs";
import {
  COST_NO_RATE_STACK_TITLE,
  COST_PARTIAL_MARK,
  COST_PARTIAL_TITLE,
  COST_PROJECT_PARTIAL_TITLE,
  NO_RATE_TEXT,
  dailyRateRefusal,
  formatCompactCost,
  formatCost,
  formatCostAmount,
  isCurrency,
  normalizeCurrency,
  normalizeDailyRate,
  stackCostTitle
} from "./lib/cost.mjs";
import {
  REPORT_VIEWS,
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
  normalizeReportView,
  normalizeReportTagMeasure,
  normalizeReportTagMode,
  normalizeReportTagLevel,
  normalizeReportProjectMeasure,
  normalizeReportProjectMode,
  normalizeReportPersonMeasure,
  normalizeReportCatalogMode,
  normalizeReportCatalogLevel,
  normalizeReportMatrixLevel,
  reportViewHeading,
  reportViewLabel
} from "./lib/report-views.mjs";
import {
  AREA_CHART,
  areaBandIndexAt,
  areaBands,
  areaCeiling,
  areaFill,
  areaMeasureReadout,
  areaMeasureTicks,
  areaStack,
  areaXTickGap,
  areaXTickIndices,
  areaYTicks
} from "./lib/report-area.mjs";
import {
  chartCeiling,
  chartGeometry,
  chartX,
  chartY,
  chartInPlot,
  chartNearestIndex,
  chartLinePath,
  chartAreaPath,
  chartOverPath,
  chartFigure,
  chartReadout,
  chartReadoutBox,
  chartReadoutAt,
  chartKeyIndex,
  chartMilestoneRules
} from "./lib/chart.mjs";
import { planFileItem, planFileView, withPlanSuffix } from "./lib/plan-file.mjs";
import {
  ADO_ROW_TIPS,
  ADO_WORK_ITEM_SHAPES,
  LINK_TIP,
  UNLINK_TIP,
  addressFromUrl,
  adoOperationState,
  authenticationNoteLine,
  adoRefusals,
  adoUrlFor,
  connectionLine,
  extraCertificatesLine,
  hasLink,
  importLine,
  linkedAssignmentNote,
  linkedBadges,
  linkedHeadline,
  linkRow,
  listWords,
  projectImportLine,
  readWorkItemId,
  showsAdoMark,
  syncAgeLine,
  syncConflictQuestion,
  syncFieldLabel,
  syncValueText,
  workItemName
} from "./lib/ado.mjs";
import {
  HELP_DOCUMENTS,
  HELP_DOCUMENT_DEFAULT,
  HELP_RESULT_LIMIT,
  HELP_TREE,
  helpDocument,
  helpAnchors,
  searchHelp,
  renderHelpDocument
} from "./lib/help.mjs";
import {
  PALETTES,
  PALETTE_DEFAULT,
  SLOT_COUNT,
  isPalette,
  leastUsedSlot
} from "./lib/palette.mjs";
import {
  TAG_LEVELS,
  TAG_LEVEL_LABELS,
  isTypedTag,
  tagKind,
  tagKeys,
  tagColourSlots,
  personSlot,
  blockDraw,
  ABSENCE_FILL,
  planTypedTags,
  tagKindGroups,
  assignTagSlots,
  chooseTagSlot,
  cleanTagColours
} from "./lib/tags.mjs";
import {
  defaultScopes,
  filterPlan,
  filterIsEmpty,
  filterSuggestions,
  searchEverywhereSuggestion,
  personAssignedShare,
  scopeSummary,
  scopeLabel,
  searchedAreas,
  parseFilterTerm,
  fieldLabel,
  unknownFieldHint,
  SUGGESTION_LIMIT
} from "./lib/filter.mjs";
import { blockTitle, hoverTitle, blockLabel, hoverText, isBlockLabel, labelText, rangeLabel, OUTER_LABEL_BAND, paperLabelRect, rectCollides } from "./lib/label.mjs";
import { copyName } from "./lib/copy.mjs";
import { buildPlotExportSvg, plotExportWording, PLOT_EXPORT, PLOT_PAPER } from "./lib/plot-export.mjs";
import { deletionNotice, bulkDeletionNotice } from "./lib/delete.mjs";
import { clampGroupDelta, placeGroup, groupMoveReadout, groupCopyNotice, groupPasteNotice } from "./lib/selection.mjs";
import {
  RAIL,
  GRID,
  PEOPLE,
  PROJECT,
  PERSON,
  ASSIGNMENT,
  ASSIGNMENT_GROUP,
  projectCopy,
  personCopy,
  assignmentCopy,
  assignmentGroupCopy,
  clipboardKind,
  pickUpIntent,
  pasteIntent,
  railRowTinted,
  rowHeaderTinted
} from "./lib/clipboard.mjs";
import {
  STACK_COLLAPSED_DEFAULT,
  STACK_VALUE_DEFAULT,
  isStackValue,
  stackToggleLabel,
  stackToggleExpanded,
  stackMatchCount,
  fteDaysFigure,
  fteDaysLabel
} from "./lib/stack.mjs";
import {
  MINIMAP_DEFAULT,
  minimapShown,
  minimapDensity,
  visibleDayWindow,
  centerScrollLeft,
  dragScrollLeft,
  trackDayAt,
  minimapKeyScroll
} from "./lib/minimap.mjs";
import {
  DROP_DAYS,
  dayRange,
  dropRange,
  moveRange,
  rowAtY,
  ROW_HEIGHT_MIN,
  ROW_HEIGHT_MAX,
  ROW_HEIGHT_DEFAULT,
  ZOOM_DEFAULT,
  isZoom,
  stepRowHeight,
  rowGeometry,
  isRowHeaderTight,
  GRID_SPACING_MIN,
  GRID_SPACING_MAX,
  GRID_SPACING_DEFAULTS,
  stepGridSpacing,
  stepTooltip
} from "./lib/timeline.mjs";
import {
  ASCENDING,
  DESCENDING,
  sortKeys,
  findSortKey,
  selectSortKey,
  toggleSortDirection,
  directionLabel,
  sortProjects,
  sortPeople,
  projectMeasures,
  markerReordersPeople,
  MARKER_RELEASE
} from "./lib/sort.mjs";
import { VIEW_DEFAULTS, normalizeView, normalizeAdoStackRanks } from "./lib/view.mjs";
import { saveStatusWord, isSaveStatusWrite, NOT_SAVED } from "./lib/save-status.mjs";
import { stackRow } from "./lib/row-stack.mjs";
import {
  cadenceFrom,
  sprintsFor,
  SPRINT_LENGTH_DEFAULT,
  SPRINT_LENGTH_MIN,
  SPRINT_LENGTH_MAX,
  NAME_PREFIX_DEFAULT,
  NAME_NUMBER_DEFAULT
} from "./lib/sprints.mjs";
import { sprintDaysFigure } from "./lib/sprint-days.mjs";
import { milestoneMarks, milestoneAxisSlots, milestoneLabel, milestoneProjects } from "./lib/milestones.mjs";
import {
  milestoneProjectChoices,
  filterProjectChoices,
  projectPickerSummary
} from "./lib/milestone-projects.mjs";
import {
  HOLIDAY_KINDS,
  HOLIDAY_KIND_DEFAULT,
  HOLIDAY_KIND_LABELS,
  holidayKindGroupName,
  holidayLocations,
  holidayCellsFor,
  isHolidayKind,
  locationKey
} from "./lib/holidays.mjs";

var root = document.documentElement;
// Which view this page is: the grid, or the report on its own page. Read from
// the page's own attribute, so one script serves both and the two cannot drift.
var isReport = isReportView(root.getAttribute("data-view"));
// The bar is mounted before anything below reads it by id, so one source
// (public/lib/topbar.mjs) fills both pages with exactly the same bar.
mountTopbar(document.getElementById("topbar"), isReport ? VIEW_REPORT : VIEW_PLAN);
// The top bar grows taller as its controls wrap at narrow widths or large text,
// so its measured height drives the board and the panels that hang below it
// through --bar-h rather than the nominal token. The top bar's own minimum is a
// separate token, so writing the measured height back cannot pin it open.
var topbarEl = document.getElementById("topbar");
function syncBarHeight() {
  if (!topbarEl) return;
  root.style.setProperty("--bar-h", topbarEl.getBoundingClientRect().height + "px");
}
syncBarHeight();
if (typeof ResizeObserver === "function") {
  new ResizeObserver(syncBarHeight).observe(topbarEl);
}
window.addEventListener("resize", syncBarHeight);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncBarHeight);
var tl = document.getElementById("tl");
var scroller = document.getElementById("scroller");
var stackList = document.getElementById("stack-list");
// The report's rail: the same panel, holding a list of the report's reports
// rather than Projects. Absent on the plan, which has the list above instead.
var reportViewsList = document.getElementById("report-views");
var stackPanel = document.getElementById("stack");
var panelLayer = document.getElementById("panel-layer");
var contextEl = document.getElementById("context");
var saveStatusEl = document.getElementById("save-status");
var undoBtn = document.getElementById("undo-btn");
var redoBtn = document.getElementById("redo-btn");
var boardEl = document.getElementById("board");
var stackToggle = document.getElementById("rail-toggle");
var minimapEl = document.getElementById("minimap");
var stackChevron = document.querySelector(".rail-toggle__path");
var stackCount = document.getElementById("rail-toggle-count");

if (!tl || !scroller) throw new Error("PACT: the timeline is missing");

var MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];
var MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug",
  "Sep", "Oct", "Nov", "Dec"];
var DAY_MS = 86400000;
// The active Colour palette: one of the saved settings kept in the config and
// restored on load, Set3 until one is chosen. It is never written to the
// plan. A Project's colour is a slot into whichever palette is active.
var activePalette = PALETTE_DEFAULT;
// What a block's label names: the Project, the Assignment's own name, or both.
// One of the saved settings kept in the config and restored on load, like the
// palette; never written to the plan. It defaults to the Project's name alone,
// which is what every block said before an Assignment could have one.
var blockLabelSetting = VIEW_DEFAULTS.blockLabel;
// The plan's percentage step for the session, resolved from the loaded plan:
// the stored value, or the default of 10 when the plan carries none. The
// steppers, the panels and the vertical drag all move by it.
var planStep = DEFAULT_STEP;
// The plan's Currency, resolved from the loaded plan: USD when it carries none.
// Amounts are shown in it; changing it relabels and converts nothing.
var planCurrency = "USD";

var data = null;
var rangeStart = null;
var rangeEnd = null;
var DAYS = 1;
var startDow = 0;
var projectById = {};
var personById = {};
// The typed tags' colour-by-key choices and value colours, resolved from the
// loaded plan. Empty without a stored mapping, so nothing is coloured by a kind
// until one is chosen.
var tagKeyMap = {};
var tagSlotMap = {};
var assignments = [];
var markerIndex = 0;
var marker = null;
var markerDate = null;
// Whether the Marker is drawn, as restored from the config. Its index is kept
// either way: the Marker sets the date the per-person totals are read at, so
// hiding it hides the line, never the reading. Hiding it also takes the date
// chip out of the axis, so no invisible handle is left to catch a pointer.
var markerVisible = VIEW_DEFAULTS.marker;
// Whether linked records wear the ADO mark: a view change in the shape of the
// Marker's visibility, on by default so a plan with no links looks as it did.
var adoMarks = VIEW_DEFAULTS.adoMarks;
// The sticky axis band the date chip is anchored to, so it stays in the
// header while the rows scroll under it.
var axisEl = null;
// The sprint chain, derived from the plan's cadence, adjustments and period in
// indexData: never stored, so it can never go stale. Empty without a cadence.
var sprintCadence = null;
var sprintList = [];
// The zoom buttons, kept so a cadence change can enable or disable the Sprint
// button and step the view away from a zoom it can no longer show.
var zoomButtons = [];
// The report's own zoom level, kept in the view like the grid's and restored
// on load. Separate, so moving the grid to Day never turns the report into
// 365 columns; the four levels are the report's time buckets.
var reportZoom = ZOOM_DEFAULT;
// Which of the report's six reports is showing, as the left panel's selection.
// One of the saved settings kept in the config and restored on load; the report
// draws this view alone. Never written to the plan.
var reportView = REPORT_VIEW_DEFAULT;
var reportTagMode = REPORT_TAG_MODE_DEFAULT;
// The By tag view's measure, chosen independently of its Table / Area mode.
var reportTagMeasure = REPORT_TAG_MEASURE_DEFAULT;
// The By tag view's own level: Project tags (the default) or People tags.
var reportTagLevel = REPORT_TAG_LEVEL_DEFAULT;
// The By project view's own measure and mode, kept apart from By tag's so each
// merged view remembers what the owner last chose there.
var reportProjectMode = REPORT_PROJECT_MODE_DEFAULT;
var reportProjectMeasure = REPORT_PROJECT_MEASURE_DEFAULT;
// The By person report's own Measure, kept apart from the other merged reports'
// so each remembers what the owner last chose there. By person is Table-only.
var reportPersonMeasure = REPORT_PERSON_MEASURE_DEFAULT;
// The Tag catalog's own mode and level: its per-tag counts table or its active
// level's record table, and which level that is. Kept apart from every other
// report setting.
var reportCatalogMode = REPORT_CATALOG_MODE_DEFAULT;
var reportCatalogLevel = REPORT_CATALOG_LEVEL_DEFAULT;
// The Tag matrix's own level: People, Projects or Assignments. Independent of
// every other report setting.
var reportMatrixLevel = REPORT_MATRIX_LEVEL_DEFAULT;
// The row height and the geometry derived from it. One of the saved settings
// kept in the config and restored on load; never written to the plan.
var rowHeight = ROW_HEIGHT_DEFAULT;
// The Grid spacing: the drawn width of one day, one value per zoom, so a zoom
// returns to its own width when it is re-entered. One of the saved settings kept
// in the config and restored on load; never written to the plan.
var gridSpacing = Object.assign({}, GRID_SPACING_DEFAULTS);
var ftePx = 0;
var stepPx = 0;
var BASE_PX = 1;
var lastDragAt = 0;
var showArchived = false;
// The Minimap: an overview strip of the Timeline's whole period, off by
// default. One of the saved settings kept in the config and restored on load;
// never written to the plan.
var minimapEnabled = MINIMAP_DEFAULT;
// The two grid-display choices: the weekend band and the full-height dividers.
// Kept in the config and restored on load, like Zoom and Row height - never
// written to the plan. Weekends start off and dividers on, so a first run
// opens on the quieter grid with its day boundaries ruled.
var highlightWeekends = false;
// The holiday band, off by default: when on, each Person's row shades the days
// off their own Location has configured. Kept in the config and restored on
// load, like the weekend band - never written to the plan.
var highlightHolidays = false;
// Whether the milestones are drawn: off by default, and a view change in the
// shape of the weekend band - kept in the config and restored on load, never
// written to the plan. When on, each visible date carries a rule down the rows
// and its milestone's name and date in the axis.
var milestoneRules = false;
// The dates those rules sit on, one mark per date, read from the plan's
// milestones once per draw by indexData and read by the rules, the axis band
// and the axis's own fit pass alike.
var milestoneMarkList = [];
// Whether each row draws its availability line: the dashed rule at the height
// the Person's Availability reaches, on by default so an untouched plan looks
// exactly as it did. A saved setting kept in the config and restored on load,
// like the bands above - never written to the plan. Hiding it hides a mark of
// a measurement, never the measurement: the row height, the over-allocation
// band and every figure are drawn from the plan alone.
var availabilityLines = VIEW_DEFAULTS.availabilityLines;
// Whether each row draws its Assignment blocks, on by default so an untouched
// plan looks exactly as it did. A saved setting kept in the config and restored
// on load, like the line above - never written to the plan. With it off no
// block is built at all rather than drawn and hidden, so the work is still
// there in every figure and only its drawing is gone.
var assignmentsVisible = VIEW_DEFAULTS.assignments;
var gridDividers = true;
// The Stack rail's folded state: one of the saved settings kept in the config
// and restored on load, like Zoom and Row height; never written to the plan.
var stackCollapsed = STACK_COLLAPSED_DEFAULT;
// What each Projects stack row shows: its whole-plan FTE-days (the default) or
// its Cost in the plan's Currency. A saved setting remembered apart from the
// report Measures, and Reset view returns it to FTE-days.
var stackValue = STACK_VALUE_DEFAULT;
// The sort: kept in the config and restored on load, like Zoom and Row height.
// null is the explicit plan-order choice; { key, direction } is a chosen key.
// Both lists start on Name ascending, matching VIEW_DEFAULTS.
var sortState = {
  projects: Object.assign({}, VIEW_DEFAULTS.sort.projects),
  people: Object.assign({}, VIEW_DEFAULTS.sort.people)
};
// The ADO stack rank of each linked Project's work item, keyed by Project id
// and kept in the view beside the sort. Filled only when the ADO stack rank
// sort is picked; a reload sorts from the stored ranks without a call.
var adoStackRanks = Object.assign({}, VIEW_DEFAULTS.adoStackRanks);
// The Filter: session-only text and scope, never written to the plan. The
// whole plan stays in `assignments` for the row-header figures; `grid*` hold
// what the filter leaves to draw.
var filterQuery = "";
var filterScopes = defaultScopes();
var gridPeople = [];
var gridProjects = [];
var gridAssignments = [];

// The Session clipboard: what Ctrl+C holds, and what Ctrl+V makes of it. One
// slot serves all three kinds - a Project picked up from a rail row, an
// Assignment picked up from a block and a Person picked up from a row header -
// so it carries what it holds beside the thing itself, and a held copy can never
// be pasted as another kind. Held in memory only: the system clipboard is never
// read or written, so copying text elsewhere keeps working and the held copy
// dies with a page reload.
var clipboard = null;
// Where the pointer last was, so a keypress can act on the day and row under
// it without a click.
var clipboardPointer = null;
// What the pointer drives while the clipboard holds something: the tinted rail
// row for a held Project, the tinted row header for a held Person, the tinted
// target row and the ghost of the copy for a held Assignment, and one ghost per
// copied Assignment on every target row for a held group.
var pastePreview = null;
var pasteDropRow = null;
var groupPastePreviews = [];
var groupPasteDropRows = [];
// The row the pointer tints: one slot, because the clipboard holds one kind at
// a time and only one of them can be tinting a row.
var clipboardTint = null;
// The Assignment selection: the ids of the visible blocks picked out on the
// grid. The ids are kept beside the drawn blocks so a redraw re-marks the same
// Assignment, and pruned to what the grid actually draws on every render.
var selectedIds = new Set();
var assignmentById = {};
var selectionPill = null;
var selectionCount = null;

/* --- dates (UTC, so day arithmetic never crosses a DST edge) ------------- */

function udate(iso) {
  var p = iso.split("-");
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
}
function pad2(n) { return n < 10 ? "0" + n : String(n); }
function iso(d) {
  return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
}
function addDays(d, n) { return new Date(d.getTime() + n * DAY_MS); }
function dayDiff(a, b) { return Math.round((b.getTime() - a.getTime()) / DAY_MS); }
function dow(d) { return d.getUTCDay(); }
function fmtDay(d) { return d.getUTCDate() + " " + MONTHS_SHORT[d.getUTCMonth()]; }
function fmtDayLong(d) {
  return d.getUTCDate() + " " + MONTHS_SHORT[d.getUTCMonth()] + " " + d.getUTCFullYear();
}
function fmtRange(a, b) {
  var s = fmtDay(a), e = fmtDay(b);
  if (a.getUTCFullYear() !== b.getUTCFullYear()) {
    s += " " + a.getUTCFullYear();
    e += " " + b.getUTCFullYear();
  }
  return s + " - " + e;
}
function clamp(n, lo, hi) { return n < lo ? lo : n > hi ? hi : n; }
function r4(n) { return Math.round(n * 10000) / 10000; }

/* --- project colour ------------------------------------------------------ */

// The hex fill for a slot in the active palette. A malformed slot falls back to
// the palette's first fill rather than drawing nothing.
function activeColour(slot) {
  var palette = PALETTES[activePalette] || PALETTES[PALETTE_DEFAULT];
  return Number.isInteger(slot) && slot >= 0 && slot < SLOT_COUNT ? palette[slot] : palette[0];
}

/* --- data index ---------------------------------------------------------- */

function indexData() {
  planStep = normalizeStep(data.step);
  planCurrency = normalizeCurrency(data.currency);
  rangeStart = udate(data.range.start);
  rangeEnd = udate(data.range.end);
  DAYS = dayDiff(rangeStart, rangeEnd) + 1;
  startDow = dow(rangeStart);

  // The sprint chain is derived here, from the cadence and adjustments the
  // plan holds and the period it draws, so nothing about it is stored.
  sprintCadence = cadenceFrom(data);
  sprintList = sprintCadence ? sprintsFor(sprintCadence, data.sprints, data.range) : [];

  projectById = {};
  data.projects.forEach(function (p) { projectById[p.id] = p; });
  personById = {};
  data.people.forEach(function (p) { personById[p.id] = p; });

  // The typed tags' colours, resolved from the plan so a draw reads two plain
  // maps rather than the stored shape.
  tagKeyMap = tagKeys(data.tagColours);
  tagSlotMap = tagColourSlots(data.tagColours);

  assignments = data.assignments.map(function (a) {
    var s = udate(a.start), e = udate(a.end);
    return {
      raw: a,
      id: a.id,
      project: projectById[a.projectId],
      person: personById[a.personId],
      start: s,
      end: e,
      startIdx: dayDiff(rangeStart, s),
      endIdx: dayDiff(rangeStart, e),
      share: a.share
    };
  }).filter(function (a) { return a.project && a.person; })
    // Work that falls outside the set period is not an error on load: it is
    // drawn only as far as the axis reaches, and work wholly outside it is not
    // drawn at all. Its real dates stay on the record.
    .filter(function (a) { return a.startIdx <= DAYS - 1 && a.endIdx >= 0; })
    .map(function (a) {
      a.startIdx = clamp(a.startIdx, 0, DAYS - 1);
      a.endIdx = clamp(a.endIdx, 0, DAYS - 1);
      return a;
    });

  // What the Filter leaves to draw. The mapped assignments keep their project
  // and person objects, so the filtered view is a subset of `assignments`
  // rather than a second mapping.
  var view = filterPlan(data, filterQuery, filterScopes);
  var markerISO = iso(addDays(rangeStart, clamp(markerIndex, 0, DAYS - 1)));
  // Ordering is display order only: the filtered view is put in the session's
  // sort order, never written back to the plan. An explicit no-sort keeps each
  // list in the plan's own order.
  gridPeople = sortPeople(view.people, sortState.people, data, markerISO);
  gridProjects = sortProjects(view.projects, sortState.projects, data, adoStackRanks);
  var shown = {};
  view.assignments.forEach(function (a) { shown[a.id] = true; });
  gridAssignments = assignments.filter(function (a) { return shown[a.id]; });
  assignmentById = {};
  assignments.forEach(function (a) { assignmentById[a.id] = a; });

  // The milestones the view leaves shown, one mark per date, read through the
  // model. A milestone term narrows this list, and the visibility rule still
  // decides what is drawn: one related to a project the Filter left out is not
  // marked, so the rules follow the visible projects rather than the whole
  // plan. The Milestones toggle is the last word - it is not read here,
  // because milestonesDrawn gates the drawing.
  milestoneMarkList = milestoneMarks(
    view.milestones,
    data.projects,
    gridProjects.map(function (project) { return project.id; }),
    data.range.start,
    DAYS
  );
}

/* --- tiny DOM helpers ---------------------------------------------------- */

function el(tag, cls) {
  var n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
}
function set(n, i, span) {
  n.style.setProperty("--i", i);
  n.style.setProperty("--n", span);
  return n;
}

// Pixel offset from the bottom of a row for a share of a full FTE. Rounding
// here keeps every drawn edge - the ceiling, a block, the hatch - on a whole
// pixel, so a fractional row height cannot blur a hairline. All shares are
// whole 10% steps, so stacked blocks share the same edge to the pixel.
function yPx(share) {
  return Math.round(BASE_PX + share * ftePx);
}

// How much larger than the interface's own 16px the root font is. The row
// height is in real pixels, so the row-header threshold has to be read in the
// same unit before the two can be compared.
function textScale() {
  var size = parseFloat(window.getComputedStyle(root).fontSize);
  return Number.isFinite(size) && size > 0 ? size / 16 : 1;
}

// Apply the current row height to the whole grid: the row-header column and
// the timeline together, and nothing else. Nothing here is persisted.
function applyRowHeight() {
  var g = rowGeometry(rowHeight);
  rowHeight = g.row;
  ftePx = g.fte;
  stepPx = g.step;
  root.style.setProperty("--row-h", rowHeight + "px");
  var down = document.getElementById("row-decrease");
  var up = document.getElementById("row-increase");
  if (down) {
    down.disabled = rowHeight <= ROW_HEIGHT_MIN;
    down.title = stepTooltip("Shorter rows", rowHeight, stepRowHeight(rowHeight, -1),
      down.disabled ? "minimum" : "");
  }
  if (up) {
    up.disabled = rowHeight >= ROW_HEIGHT_MAX;
    up.title = stepTooltip("Taller rows", rowHeight, stepRowHeight(rowHeight, 1),
      up.disabled ? "maximum" : "");
  }
  root.classList.toggle("is-tight-rows", isRowHeaderTight(rowHeight, textScale()));
  // A report withdraws the pair regardless of where the row height sits, and
  // this runs again on every resize, so the sweep is repeated here.
  syncReportControls();
}

// Apply the active zoom's Grid spacing to the grid: one inline --day-w, which
// overrides the stylesheet's own per-zoom defaults, and the pair's disabled
// ends. Switching zoom applies that zoom's stored width rather than resetting
// it; nothing here is persisted.
function applyGridSpacing() {
  var zoom = root.getAttribute("data-zoom");
  if (!isZoom(zoom)) zoom = ZOOM_DEFAULT;
  var value = gridSpacing[zoom];
  root.style.setProperty("--day-w", value + "px");
  var down = document.getElementById("spacing-decrease");
  var up = document.getElementById("spacing-increase");
  if (down) {
    down.disabled = value <= GRID_SPACING_MIN;
    down.title = stepTooltip("Narrower days", value, stepGridSpacing(value, -1),
      down.disabled ? "minimum" : "");
  }
  if (up) {
    up.disabled = value >= GRID_SPACING_MAX;
    up.title = stepTooltip("Wider days", value, stepGridSpacing(value, 1),
      up.disabled ? "maximum" : "");
  }
  // A wider or narrower day changes the room between two milestone dates, so
  // the band's labels are re-decided. Before the first draw there is no band
  // to decide, and the pass does nothing.
  fitMilestoneAxis();
  syncReportControls();
}

/* --- the shape of the calendar ------------------------------------------ */

function weekends() {
  var cells = [];
  var firstSat = (6 - startDow + 7) % 7;
  for (var i = firstSat; i < DAYS; i += 7) {
    cells.push({ i: i, n: Math.min(2, DAYS - i) });
  }
  return cells;
}

function months() {
  var cells = [];
  for (var i = 0; i < DAYS; i++) {
    var d = addDays(rangeStart, i);
    var key = d.getUTCFullYear() * 12 + d.getUTCMonth();
    var last = cells[cells.length - 1];
    if (last && last.key === key) { last.n = i - last.i + 1; continue; }
    cells.push({ key: key, i: i, n: 1, date: d });
  }
  return cells;
}

function weeks() {
  var cells = [];
  for (var i = 0; i < DAYS;) {
    var w = (startDow + i) % 7;
    var span = ((7 - w) % 7) + 1;
    if (i + span > DAYS) span = DAYS - i;
    cells.push({ i: i, n: span, first: addDays(rangeStart, i).getUTCDate(), last: addDays(rangeStart, i + span - 1).getUTCDate() });
    i += span;
  }
  return cells;
}

// The Sprint zoom's cells: one per derived sprint in day-grid positions, plus
// a blank filler for the days before the cadence's start, which carry no
// sprint. The axis band and the Grid dividers both read this, so a rule is
// always drawn on the same edges as the sprint band it sits under.
function sprintCells() {
  var cells = [];
  if (!sprintList.length) return cells;
  var first = sprintList[0];
  if (first.startIndex > 0) {
    cells.push({ i: 0, n: Math.min(first.startIndex, DAYS), blank: true });
  }
  sprintList.forEach(function (sp) {
    var i = clamp(sp.startIndex, 0, DAYS - 1);
    var last = clamp(sp.endIndex, 0, DAYS - 1);
    cells.push({ i: i, n: Math.max(1, last - i + 1), name: sp.name });
  });
  return cells;
}

// The boundaries the Grid dividers are drawn on: the same cells the axis
// divides on at the active zoom. A rule sits at the right edge of each cell -
// the day-grid position of the axis separator that closes it - so the set of
// rules is exactly the set of axis separators at that zoom, and the leftmost
// edge, already the row-header column's own border, is drawn once.
function dividerCells() {
  var unit = dividerUnit(root.getAttribute("data-zoom"));
  if (unit === "sprint") return sprintCells();
  if (unit === "week") return weeks();
  if (unit === "month") return months();
  var days = [];
  for (var i = 0; i < DAYS; i++) days.push({ i: i, n: 1 });
  return days;
}

// The dividers overlay for the active zoom: one 1px rule at each boundary the
// axis divides on. It is built fresh for every draw and for every zoom change.
function buildRules() {
  var rules = el("div", "rules");
  dividerCells().forEach(function (c) {
    rules.appendChild(set(el("span", "rule"), c.i + c.n, 1));
  });
  return rules;
}

// A zoom change redraws the calendar's scale, not the rows, so the dividers
// are rebuilt in place: waiting for the next draw would leave last zoom's
// boundaries drawn down the rows.
function updateDividerRules() {
  var existing = tl.querySelector(".rules");
  if (existing) existing.remove();
  if (!gridDividers) return;
  var body = tl.querySelector(".tl__body");
  if (body) tl.insertBefore(buildRules(), body);
}

/* --- drawing: milestones ------------------------------------------------- */

// Whether the milestones are drawn at all: switched on, and something to name.
// The grid's rules, the axis band and the band's own height follow this one
// answer - and so does the report's chart, which rules the same marks - so a
// switched-on plan with nothing in the period draws no empty band.
function milestonesDrawn() {
  return milestoneRules && milestoneMarkList.length > 0;
}

// The milestone overlay: one full-height rule down the rows at each visible
// date, in the milestone's own palette colour. It is a sibling of the weekend
// band, the Grid dividers and the rows at the same stacking level, drawn last
// of them: a rule paints above the shading, the dividers and the blocks it
// crosses, while the Marker keeps its own higher layer.
function buildMilestoneRules() {
  var layer = el("div", "milestone-rules");
  milestoneMarkList.forEach(function (mark) {
    var rule = set(el("span", "milestone-rule"), mark.i, 1);
    rule.style.setProperty("--milestone", "var(--proj-" + mark.colour + ")");
    layer.appendChild(rule);
  });
  return layer;
}

// The axis band's slots: one per visible date, carrying the milestone's name
// and its date. Each slot is laid at its own date's column, the way a rule and
// the weekend band are, and its label runs on from there, so the fit is decided
// afterwards from the room the zoom leaves to the next date (fitMilestoneAxis)
// rather than from the number of slots. The slot carries the full label as its
// native tooltip, so a cut name or a bare tick still names the date in full on
// hover.
function buildMilestoneBand() {
  var band = el("div", "axis__band axis__milestones");
  milestoneMarkList.forEach(function (mark) {
    var cell = el("div", "ax-milestone");
    cell.style.setProperty("--milestone", "var(--proj-" + mark.colour + ")");
    var full = milestoneLabel(mark);
    cell.title = full;
    var label = el("span", "ax-milestone__label");
    label.textContent = full;
    cell.appendChild(label);
    band.appendChild(set(cell, mark.i, 1));
  });
  return band;
}

// A label with more room than its whole text is drawn whole; a tighter slot
// cuts the name with an ellipsis to the longest prefix that still fits, and a
// slot with no room even for the minimum cut keeps the bare tick. milestones.mjs
// owns that rule; this is the measuring around it, in the band's own font and
// its own inset, so a wider day, a longer name or a tighter inset moves the
// decision. Re-run wherever a label's room changes - a draw, the zoom, the
// spacing, the reader's text size, the bundled font arriving.
function fitMilestoneAxis() {
  var cells = tl.querySelectorAll(".ax-milestone");
  if (!cells.length) return;
  var label = cells[0].querySelector(".ax-milestone__label");
  if (!label) return;
  var style = window.getComputedStyle(label);
  var cellStyle = window.getComputedStyle(cells[0]);
  var measure = labelMeasurer(style.fontWeight + " " + style.fontSize + " " + style.fontFamily);
  var zoom = root.getAttribute("data-zoom");
  var slots = milestoneAxisSlots(milestoneMarkList, {
    dayWidth: gridSpacing[isZoom(zoom) ? zoom : ZOOM_DEFAULT],
    dayCount: DAYS,
    inset: parseFloat(cellStyle.paddingLeft) || 0,
    widthOf: measure
  });
  slots.forEach(function (slot, index) {
    var cell = cells[index];
    if (!cell) return;
    var text = cell.querySelector(".ax-milestone__label");
    if (text) text.textContent = slot.label;
    cell.classList.toggle("is-tick", slot.label === "");
  });
}

/* --- drawing: axis ------------------------------------------------------- */

function drawAxis() {
  var axis = el("div", "tl__axis");
  axis.setAttribute("aria-hidden", "true");
  // A click in the sticky header places the Marker on the day under the
  // pointer. Nothing follows while the button is held: the Marker's own
  // press-to-drag is the only surface that sweeps along the dates.
  axis.addEventListener("click", onAxisClick);
  axisEl = axis;

  var monthBand = el("div", "axis__band axis__months");
  months().forEach(function (m) {
    var c = el("div", "ax ax-month");
    var label = el("span", "ax-month__label");
    var text = MONTHS[m.date.getUTCMonth()];
    if (m.date.getUTCMonth() === 0 || m.i === 0) text += " " + m.date.getUTCFullYear();
    label.textContent = text;
    c.appendChild(label);
    monthBand.appendChild(set(c, m.i, m.n));
  });

  var dayBand = el("div", "axis__band axis__days");
  for (var i = 0; i < DAYS; i++) {
    var day = el("div", "ax ax-day");
    day.textContent = addDays(rangeStart, i).getUTCDate();
    dayBand.appendChild(set(day, i, 1));
  }

  var weekBand = el("div", "axis__band axis__weeks");
  weeks().forEach(function (wk) {
    var c = el("div", "ax ax-week");
    c.textContent = wk.first === wk.last ? String(wk.first) : wk.first + "-" + wk.last;
    weekBand.appendChild(set(c, wk.i, wk.n));
  });

  // The Sprint zoom's secondary band: one cell per derived sprint, starting at
  // the sprint's first day and left-aligned with its name. Days before the
  // cadence's start have no sprint, so a blank filler holds that stretch and
  // nothing is derived backwards. The band is drawn with the others and the
  // zoom's own CSS shows exactly one secondary band.
  var sprintBand = el("div", "axis__band axis__sprints");
  sprintCells().forEach(function (c) {
    var cell = el("div", c.blank ? "ax ax-sprint ax-sprint--blank" : "ax ax-sprint");
    if (!c.blank) {
      var label = el("span", "ax-sprint__label");
      label.textContent = c.name;
      cell.appendChild(label);
    }
    sprintBand.appendChild(set(cell, c.i, c.n));
  });

  axis.appendChild(monthBand);
  axis.appendChild(dayBand);
  axis.appendChild(weekBand);
  axis.appendChild(sprintBand);
  // The milestone band is drawn with the others and shown only while the rules
  // are switched on, so switching them on never rebuilds the axis by hand.
  if (milestonesDrawn()) axis.appendChild(buildMilestoneBand());
  return axis;
}

/* --- drawing: rows ------------------------------------------------------- */

// The row's stacking rules live in ./lib/row-stack.mjs so `node --test` reads
// the same source the grid draws with. This is the thin adapter from the
// Person's mapped Assignments.
function layoutPerson(person, list) {
  var mine = (list || assignments).filter(function (a) { return a.person === person; });
  return stackRow(mine, {
    availability: person.availability
  });
}

// The base a previewed Assignment would land on in a row: the same stacking
// rule applied to the row's drawn work plus a stand-in for the record being
// dragged, dropped or pasted. An excluded id is the record being moved off
// this row first, so the ghost shows where the change will put it.
function stackBaseFor(rowEl, range, project, sharePercent, excludeId) {
  var person = rowEl ? personById[rowEl.getAttribute("data-person")] : null;
  if (!person || !project) return 0;
  var list = gridAssignments.filter(function (a) {
    return a.person === person && a.id !== excludeId;
  });
  var candidate = {
    id: "__preview__",
    project: project,
    person: person,
    startIdx: range.start,
    endIdx: range.end,
    share: Number(sharePercent) || 0,
    raw: {}
  };
  var blocks = stackRow(list.concat([candidate]), {
    availability: person.availability
  });
  for (var i = 0; i < blocks.length; i++) {
    if (blocks[i].a === candidate) return blocks[i].base;
  }
  return 0;
}

function drawRows() {
  var heads = el("div", "tl__heads");
  var body = el("div", "tl__body");

  gridPeople.forEach(function (person) {
    var wrap = el("div", "rowhead-wrap" + (person.archived ? " is-archived" : ""));
    wrap.setAttribute("data-person", person.id);

    var head = el("button", "rowhead");
    head.type = "button";
    head.setAttribute("data-person", person.id);
    var name = el("span", "rowhead__name");
    name.textContent = person.name;
    head.appendChild(name);
    // A Person's key colour as a mark beside their name, from their own tag
    // under the people key; a Person with no such tag keeps the row as it was,
    // since People have no palette colour of their own.
    var markSlot = personSlot(person.tags, tagKeyMap, tagSlotMap);
    if (markSlot !== null) {
      var mark = el("span", "rowhead__mark");
      mark.style.setProperty("--mark", "var(--proj-" + markSlot + ")");
      mark.setAttribute("aria-hidden", "true");
      name.appendChild(mark);
    }
    if (!person.archived) {
      var fig = el("span", "rowhead__fig");
      fig.setAttribute("data-fig", person.id);
      head.appendChild(fig);
    }
    if (person.archived) {
      // An archived row carries no figure, so its own accessible name says the
      // state that the compact badge also marks at the tight row heights.
      head.setAttribute("aria-label", person.name + ", archived");
    }
    head.addEventListener("click", function () {
      openPersonPanel(person, head);
    });
    wrap.appendChild(head);

    if (person.archived) {
      var badge = el("span", "rowhead__badge");
      badge.textContent = "Archived";
      wrap.appendChild(badge);
      var actions = el("div", "rowhead__actions");
      var restore = el("button", "rowhead__restore");
      restore.type = "button";
      restore.textContent = "Restore";
      restore.setAttribute("aria-label", "Restore " + person.name);
      restore.addEventListener("click", function () { restorePerson(person); });
      actions.appendChild(restore);
      var remove = el("button", "rowhead__delete");
      remove.type = "button";
      remove.textContent = "Delete";
      remove.setAttribute("aria-label", "Delete " + person.name);
      remove.addEventListener("click", function () { destroyPerson(person.id); });
      actions.appendChild(remove);
      wrap.appendChild(actions);
    }

    heads.appendChild(wrap);

    var row = el("div", "row" + (person.archived ? " is-archived" : ""));
    row.setAttribute("data-person", person.id);
    // With the setting off the line is not built at all, rather than drawn and
    // hidden: nothing invisible is left in the row to style or measure.
    if (availabilityLines) {
      var ceiling = el("span", "ceiling");
      ceiling.style.setProperty("--ceiling-px", yPx(person.availability / 100) + "px");
      row.appendChild(ceiling);
    }

    // The holiday band is per row: it shades only the days off the Person's own
    // Location has configured, so a row whose Location has none is untouched.
    if (highlightHolidays) {
      holidayCellsFor(data.holidays, person.location, data.range.start, DAYS).forEach(function (cell) {
        row.appendChild(set(el("span", "holiday" + (cell.kind === "half" ? " is-half" : "")), cell.i, cell.n));
      });
    }

    // With the setting off no block is built at all, rather than drawn and
    // hidden: the row holds no invisible element, and the over-allocation
    // hatch - a child of its block - goes with it, since with nothing drawn
    // above the ceiling there is nothing for it to mark. The ceiling line is
    // its own setting and is untouched by this one.
    if (assignmentsVisible) {
      layoutPerson(person, gridAssignments).forEach(function (entry) {
        row.appendChild(blockFor(entry));
      });
    }

    body.appendChild(row);
  });

  // Empty row space is where a new Assignment is drawn; blocks and their edges
  // handle their own pointerdown first.
  body.addEventListener("pointerdown", onBodyPointerDown);

  return { heads: heads, body: body };
}

/*
 * The small link glyph a linked record wears on the Plan page. It is drawn in
 * currentColor so inside a block it takes the block label's ink and in the rail
 * the row's ink, and about the label's own font height (1em, with the gap
 * beside it .25em - ADO_MARK_EM is the room both take). Decorative: the words
 * that name the work item ride on the block's hover and aria-label, and on the
 * rail row's title.
 */
var ADO_MARK_EM = 1.25;

function adoMarkGlyph() {
  var svg = svgNode("svg", {
    class: "ado-mark",
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.5",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    focusable: "false"
  });
  svg.appendChild(svgNode("path", {
    d: "M6.5 9.5a2.5 2.5 0 0 0 3.5 0l2-2a2.5 2.5 0 0 0-3.5-3.5l-1 1"
  }));
  svg.appendChild(svgNode("path", {
    d: "M9.5 6.5a2.5 2.5 0 0 0-3.5 0l-2 2a2.5 2.5 0 0 0 3.5 3.5l1-1"
  }));
  return svg;
}

function blockFor(entry) {
  var a = entry.a;
  var archived = entry.archived;
  var absence = entry.absence;
  var link = a.raw && a.raw.link;
  var marked = showsAdoMark(link, adoMarks);
  var workItem = marked ? workItemName(link) : "";
  // Once a key that colours blocks is chosen, a block no chosen key colours
  // draws hollow instead of falling back to its Project's palette colour. With
  // no such key chosen it keeps that colour, so an untouched plan is unchanged.
  // An absence draws the calendar grey in the deep ink whatever its tags and
  // its Project's colour say, and is never hollow.
  var draw = blockDraw(a.raw && a.raw.tags, a.project && a.project.tags,
    a.project && a.project.colour, absence, tagKeyMap, tagSlotMap, activePalette);
  // What the label names, by the Block label setting: the Project, the
  // Assignment's own name, both, or nothing. A nameless Assignment falls back to
  // its Project's name, so no block is left with a percentage alone. Under
  // `none` the label nodes are still built, empty and hidden, while the hover
  // tooltip keeps naming the work in the full `both` form.
  var title = blockTitle(blockLabelSetting, a.project.name, a.raw && a.raw.name);
  var hoverLabel = hoverTitle(blockLabelSetting, a.project.name, a.raw && a.raw.name);
  var labelNone = blockLabelSetting === "none";
  var b = el("div", "blk" + (archived ? " is-archived" : "") + (absence ? " is-absence" : "") +
    (entry.joinLeft ? " is-join-left" : "") + (entry.joinRight ? " is-join-right" : "") +
    (draw.hollow ? " is-hollow" : "") + (selectedIds.has(a.id) ? " is-multi-selected" : ""));
  b.setAttribute("role", "button");
  b.setAttribute("tabindex", "0");
  b.setAttribute("data-assignment", a.id);
  b.setAttribute("aria-pressed", selectedIds.has(a.id) ? "true" : "false");
  // The full label on hover, whatever the grid can show: a block too narrow or
  // too short for its own label still names what its label names and its share
  // under the pointer, with the Assignment's note on a second line when it has
  // one. Native chrome, so there is no tooltip to position or draw.
  b.title = hoverText(hoverLabel, a.share, a.raw && a.raw.note, workItem);
  b.setAttribute("aria-label", hoverLabel + " on " + a.person.name + ", " +
    a.share + "% from " + fmtRange(a.start, a.end) +
    (absence ? ", absence" : "") +
    (archived ? ", archived" : "") +
    (workItem ? ", linked to " + workItem : "") +
    ". Enter for details.");
  b.style.setProperty("--block-ink", draw.fill);
  // The label ink is chosen per fill, so a pastel takes the deep ink and a dark
  // member takes white. It is a property of the drawn fill, not of the slot. A
  // hollow block has no fill, so its label sits on the canvas and takes the
  // deep ink the pastel fills already use.
  b.style.setProperty("--block-label", draw.ink);
  set(b, a.startIdx, a.endIdx - a.startIdx + 1);
  b.style.setProperty("--blk-bottom", yPx(entry.base) + "px");
  b.style.setProperty("--blk-height", (yPx(entry.base + entry.h) - yPx(entry.base)) + "px");
  b.dataset.base = String(entry.base);
  // A record's hatch may change height across its days while the record stays
  // one block, so each equal-height day run is its own hatch span inside it.
  // The span runs from the block's top down to the ceiling; its bottom border
  // shares the ceiling's pixel so the two lines agree.
  entry.hatch.forEach(function (hs) {
    if (!(hs.height > 0)) return;
    var hatch = el("span", "blk__hatch");
    hatch.style.setProperty("--hatch-i", hs.start - a.startIdx);
    hatch.style.setProperty("--hatch-n", hs.end - hs.start + 1);
    hatch.style.setProperty("--hatch-px",
      Math.max(0, yPx(entry.base + entry.h) - yPx(entry.base + entry.h - hs.height)) + "px");
    b.appendChild(hatch);
  });
  var tag = el("span", "blk__tag");
  tag.dataset.title = title;
  tag.dataset.share = String(a.share);
  if (marked && !labelNone) tag.appendChild(adoMarkGlyph());
  tag.appendChild(document.createTextNode(labelNone ? "" : labelText(title, a.share)));
  b.appendChild(tag);
  // A block too short to hold its own label carries the name on the paper just
  // above it instead, unless that would overlap another block or title. The
  // text and its visibility are set by drawBlockLabels, which is the only place
  // that knows the room a block actually has and what else is drawn around it.
  // The text node is kept last so that pass can update it without touching the
  // glyph.
  var outer = el("span", "blk__outer");
  if (marked && !labelNone) outer.appendChild(adoMarkGlyph());
  outer.appendChild(document.createTextNode(""));
  b.appendChild(outer);
  if (archived) {
    // The same marked treatment the archived lists use, so an archived
    // Assignment reads as history rather than as live work.
    var badge = el("span", "blk__archived");
    badge.textContent = "Archived";
    b.appendChild(badge);
  }

  b.addEventListener("click", function (e) {
    if (Date.now() - lastDragAt < 300) return;
    if (e && e.shiftKey) return;
    select(b);
    openAssignmentPanel(a, b);
  });
  b.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (e.shiftKey) { toggleSelectedId(a.id); return; }
      select(b);
      openAssignmentPanel(a, b);
    }
  });

  // An archived Assignment is history: it is drawn, but its edges carry no
  // change - restoring it comes first.
  if (archived) return b;

  // Dragging the body carries the whole Assignment along time and across
  // rows. When the block is part of a selection the drag carries the whole
  // selected group instead; an unselected block clears the old selection and
  // moves alone as before. The edges stop the event before it reaches here, so
  // their own drags are untouched.
  b.addEventListener("pointerdown", function (e) {
    if (e.shiftKey) return;
    if (selectedIds.has(a.id)) { beginGroupDrag(a, b, e); return; }
    if (selectedIds.size > 0) clearSelection();
    beginBodyDrag(a, b, e);
  });

  [{ edge: "start", cls: "blk__edge--start" }, { edge: "end", cls: "blk__edge--end" }]
    .forEach(function (handle) {
      var node = el("span", "blk__edge " + handle.cls);
      node.setAttribute("aria-hidden", "true");
      node.addEventListener("pointerdown", function (e) {
        beginEdgeDrag(a, handle.edge, b, e);
      });
      b.appendChild(node);
    });

  return b;
}

/* --- drawing: block labels ----------------------------------------------- */

// Whether a block draws its title is decided from the room it actually has -
// its measured box against the label's measured width - never from the zoom
// or from how many days it spans. The rule lives in ./lib/label.mjs; this is
// the thin DOM reading around it: measure, decide, write.

var labelCanvas = null;

// A measure of the label's own font, from a canvas, so a pass is arithmetic
// rather than a reflow per candidate width.
function labelMeasurer(font) {
  if (!labelCanvas) labelCanvas = document.createElement("canvas");
  var ctx = labelCanvas.getContext("2d");
  ctx.font = font;
  return function (text) { return ctx.measureText(text).width; };
}

// The label's font, the inset that keeps it off the block's edges and the
// height one line of it needs - all read from a drawn tag, so the decision is
// made in the same pixels the label is drawn in. Every tag is styled alike, so
// one of them describes them all.
function readLabelMetrics(tag, block) {
  var style = window.getComputedStyle(tag);
  var box = block.getBoundingClientRect();
  var line = tag.getBoundingClientRect();
  return {
    font: style.fontWeight + " " + style.fontSize + " " + style.fontFamily,
    inset: Math.max(0, line.left - box.left),
    bottom: Math.max(0, box.bottom - line.bottom),
    textHeight: parseFloat(style.fontSize) || 0
  };
}

// The paper label is anchored at the block's left edge and runs right, so the
// only edge the sticky Person column can swallow is that left one. A label
// that would start behind the column is not drawn at all: the sliver that
// shows is a nonsense tail of a name the reader cannot see in full. The grid's
// visible left edge is the column's right edge while the timeline is scrolled,
// and the grid's own edge when it is not.
function outerLabelClipped(r, gridLeft) {
  return r.box.left < gridLeft;
}

function drawBlockLabels() {
  var blocks = tl.querySelectorAll(".blk");
  if (!blocks.length) return;
  var metrics = readLabelMetrics(blocks[0].querySelector(".blk__tag"), blocks[0]);
  var measure = labelMeasurer(metrics.font);
  var heads = tl.querySelector(".tl__heads");
  var gridLeft = heads ? heads.getBoundingClientRect().right : 0;

  // Read every block's box before writing any label, so the whole pass turns
  // on one layout rather than one per block. Every box is read in viewport
  // coordinates so occupancy is shared across the whole grid, not one row.
  var room = [];
  for (var i = 0; i < blocks.length; i++) {
    var tag = blocks[i].querySelector(".blk__tag");
    if (!tag) continue;
    var outer = blocks[i].querySelector(".blk__outer");
    var title = tag.dataset.title || "";
    var markWidth = tag.querySelector(".ado-mark") ? metrics.textHeight * ADO_MARK_EM : 0;
    var box = blocks[i].getBoundingClientRect();
    room.push({
      tag: tag,
      outer: outer,
      title: title,
      share: tag.dataset.share,
      markWidth: markWidth,
      width: blocks[i].clientWidth - 2 * metrics.inset,
      height: blocks[i].clientHeight - metrics.bottom,
      box: box,
      // The height one line of paper label takes above this block: the band
      // the stylesheet reserves, or the element's own height when the glyph a
      // linked block wears makes it taller. An empty label has no line box, so
      // its own height can read zero on the first pass.
      outerBand: outer ? Math.max(OUTER_LABEL_BAND, outer.getBoundingClientRect().height) : OUTER_LABEL_BAND
    });
  }

  // The inside labels first: every block with room for its own title keeps it
  // with priority, as it always has.
  room.forEach(function (r) {
    r.inside = blockLabel({
      width: r.width,
      height: r.height,
      textHeight: metrics.textHeight,
      title: r.title,
      share: r.share,
      markWidth: r.markWidth,
      measure: measure
    });
    // A block with no room keeps its whole label in the DOM, hidden, so the
    // next pass can still measure the tag when the block grows again. An
    // unlabelled block's tag stays empty, with no stray separator behind it.
    r.tag.lastChild.nodeValue = r.inside || (r.title ? labelText(r.title, r.share) : "");
    r.tag.style.visibility = r.inside ? "" : "hidden";
  });

  // Occupancy for the paper labels: every block's box and every visible inside
  // label in the whole grid, read once after the inside labels are written so
  // the rectangles are the ones actually drawn. Paper labels accepted below
  // join the list in DOM order, so the first readable paper label stays and a
  // later one that would touch anything already drawn is withheld.
  var occupied = [];
  room.forEach(function (r) {
    occupied.push(r.box);
    if (r.inside) occupied.push(r.tag.getBoundingClientRect());
  });

  room.forEach(function (r) {
    // Only a block with no room of its own can name itself on the paper above.
    if (r.inside) {
      r.outer.lastChild.nodeValue = "";
      r.outer.style.visibility = "hidden";
      return;
    }
    // An unlabelled block has no title to put on the paper, so its outer node
    // stays hidden and empty rather than naming a share alone.
    if (!r.title) {
      r.outer.lastChild.nodeValue = "";
      r.outer.style.visibility = "hidden";
      return;
    }
    // The paper label carries the whole `Name · NN%` while the band above the
    // block has room for it, and the bare name while only that has. The widths
    // and the strings are the inside label's own, so the two agree; the cut the
    // inside label falls back to is not offered on the paper, where a fragment
    // would read as a different name. `minChars` at the title's own length is
    // what turns that fallback off. A label that would overlap any block's box
    // or another visible title in any row is withheld; the block's hover title
    // still names it.
    var full = labelText(r.title, r.share);
    var fullWidth = measure(full) + r.markWidth;
    var bareWidth = measure(r.title) + r.markWidth;
    var clipped = outerLabelClipped(r, gridLeft);
    var outerWidth = 0;
    if (!clipped && !rectCollides(paperLabelRect(r.box, fullWidth, r.outerBand), occupied)) {
      outerWidth = fullWidth;
    } else if (!clipped && !rectCollides(paperLabelRect(r.box, bareWidth, r.outerBand), occupied)) {
      outerWidth = bareWidth;
    }
    var text = blockLabel({
      width: outerWidth,
      height: OUTER_LABEL_BAND,
      textHeight: OUTER_LABEL_BAND,
      minChars: r.title.length,
      title: r.title,
      share: r.share,
      markWidth: r.markWidth,
      measure: measure
    });
    if (text) {
      occupied.push(paperLabelRect(r.box, outerWidth, r.outerBand));
      r.outer.lastChild.nodeValue = text;
      r.outer.style.visibility = "";
      return;
    }
    // A withheld paper label keeps its text in the DOM, hidden, so the next
    // pass can decide again without rebuilding it.
    r.outer.lastChild.nodeValue = labelText(r.title, r.share);
    r.outer.style.visibility = "hidden";
  });
}

// One pass a frame at most: a resize or a scale change arrives as a burst.
var labelsQueued = false;
function queueBlockLabels() {
  if (labelsQueued) return;
  labelsQueued = true;
  window.requestAnimationFrame(function () {
    labelsQueued = false;
    drawBlockLabels();
  });
}

/* --- drawing: marker ----------------------------------------------------- */

function drawMarker() {
  var layer = el("div", "marker-layer");
  marker = el("div", "marker");
  marker.setAttribute("role", "slider");
  marker.setAttribute("tabindex", "0");
  marker.setAttribute("aria-label", "Marker - the date the totals are read at");
  marker.setAttribute("aria-valuemin", "0");
  marker.setAttribute("aria-valuemax", String(DAYS - 1));
  marker.appendChild(el("span", "marker__hit"));
  marker.appendChild(el("span", "marker__grip"));
  // The chip belongs to the sticky header, not the scrolling marker, so it
  // stays in view; setMarker moves it to the Marker's x. It keeps the marker's
  // own press-to-drag behaviour, which is the only handle the header shows.
  markerDate = el("span", "marker__date");
  markerDate.addEventListener("pointerdown", onChipDown);
  if (axisEl) axisEl.appendChild(markerDate);

  marker.addEventListener("pointerdown", onMarkerDown);
  marker.addEventListener("pointermove", onMarkerMove);
  marker.addEventListener("pointerup", onMarkerUp);
  marker.addEventListener("pointercancel", onMarkerUp);
  marker.addEventListener("keydown", onMarkerKey);
  layer.appendChild(marker);
  return layer;
}

function indexFromClientX(x) {
  var tlRect = tl.getBoundingClientRect();
  var headW = headWidth();
  var dayW = dayWidth();
  return clamp(Math.floor((x - (tlRect.left + headW)) / dayW), 0, DAYS - 1);
}

// The drawn width of one day, read from the grid so it follows the zoom.
function dayWidth() {
  var tlRect = tl.getBoundingClientRect();
  var heads = tl.querySelector(".tl__heads");
  var headW = heads ? heads.getBoundingClientRect().width : 0;
  return (tlRect.width - headW) / DAYS;
}

function headWidth() {
  var heads = tl.querySelector(".tl__heads");
  return heads ? heads.getBoundingClientRect().width : 0;
}

var draggingMarker = false;

function onMarkerDown(e) {
  if (e.button !== 0 && e.pointerType === "mouse") return;
  draggingMarker = true;
  root.classList.add("is-dragging");
  try { marker.setPointerCapture(e.pointerId); } catch (err) { /* synthetic input */ }
  e.preventDefault();
  marker.focus();
}
// A click on the header band places the Marker on the day under the pointer.
// A click on the date chip is the chip's own: it is the header's drag handle,
// so it keeps the band underneath from placing the Marker under the chip's
// width rather than on the day the chip names.
// A hidden Marker is not placed this way either: with no line on screen, the
// click would move the date the totals are read at with nothing to show it.
function onAxisClick(e) {
  if (!markerVisible) return;
  if (e.target.closest(".marker__date")) return;
  setMarker(indexFromClientX(e.clientX));
}
// The chip is the header's own handle: it drags the Marker it names and keeps
// the press off the band underneath, which would move the Marker to the chip's
// centre rather than to the day it shows.
function onChipDown(e) {
  e.stopPropagation();
  onMarkerDown(e);
}
function onMarkerMove(e) {
  if (!draggingMarker) return;
  setMarker(indexFromClientX(e.clientX));
}
function onMarkerUp(e) {
  if (!draggingMarker) return;
  draggingMarker = false;
  root.classList.remove("is-dragging");
  try { if (marker.hasPointerCapture(e.pointerId)) marker.releasePointerCapture(e.pointerId); } catch (err) { /* ignored */ }
  // The Marker has been let go, so a load or free-capacity order is refreshed
  // now - not during the drag, which would move the rows under the pointer.
  if (markerReordersPeople(MARKER_RELEASE, sortState.people && sortState.people.key)) {
    reorderPeopleRows();
  }
}
function onMarkerKey(e) {
  var step = 0;
  if (e.key === "ArrowLeft") step = -1;
  else if (e.key === "ArrowRight") step = 1;
  else if (e.key === "Home") { setMarker(0); e.preventDefault(); return; }
  else if (e.key === "End") { setMarker(DAYS - 1); e.preventDefault(); return; }
  else return;
  setMarker(markerIndex + step);
  e.preventDefault();
}

function setMarker(i) {
  markerIndex = clamp(Math.round(i), 0, DAYS - 1);
  var date = addDays(rangeStart, markerIndex);
  // A hidden Marker has nothing drawn to move; its index has moved all the
  // same, so the figures below still read the day it stands on.
  if (marker) {
    marker.style.setProperty("--i", markerIndex);
    marker.setAttribute("aria-valuenow", String(markerIndex));
    marker.setAttribute("aria-valuetext", fmtDayLong(date));
  }
  if (markerDate) {
    markerDate.style.setProperty("--i", markerIndex);
    markerDate.textContent = fmtDay(date);
  }
  updateFigures();
  // A load or free-capacity order reads the Marker, but a drag must not
  // recompute it: the rows
  // stay put under the pointer and are refreshed on release (onMarkerUp). A
  // keyboard move is not a drag, so it refreshes here.
  if (!draggingMarker &&
      markerReordersPeople(MARKER_RELEASE, sortState.people && sortState.people.key)) {
    reorderPeopleRows();
  }
}

// Re-sort the People rows in place for the Marker's current date, moving the
// drawn nodes rather than rebuilding the grid, so a release does not flicker
// or lose the page's position. Only a load or free-capacity order ever reaches
// this.
function reorderPeopleRows() {
  if (!sortState.people) return;
  var ordered = sortPeople(gridPeople, sortState.people, data,
    iso(addDays(rangeStart, clamp(markerIndex, 0, DAYS - 1))));
  var same = ordered.length === gridPeople.length &&
    ordered.every(function (person, i) { return person.id === gridPeople[i].id; });
  if (same) return;
  gridPeople = ordered;
  var heads = tl.querySelector(".tl__heads");
  var body = tl.querySelector(".tl__body");
  if (!heads || !body) return;
  ordered.forEach(function (person) {
    var head = heads.querySelector('[data-person="' + person.id + '"]');
    var row = body.querySelector('[data-person="' + person.id + '"]');
    if (head) heads.appendChild(head);
    if (row) body.appendChild(row);
  });
  drawBlockLabels();
}

function totalAt(person, dayIdx) {
  // The figure is the Person's own load, read from the whole plan: a filter
  // must not narrow the number that answers "can this person take more?"
  return personAssignedShare(data, person.id, iso(addDays(rangeStart, dayIdx)));
}

function updateFigures() {
  data.people.forEach(function (person) {
    var fig = tl.querySelector('[data-fig="' + person.id + '"]');
    if (!fig) return;
    var total = totalAt(person, markerIndex);
    var assigned = Math.round(total * 100);
    var over = assigned > person.availability;
    fig.textContent = assigned + "/" + person.availability + "%";
    fig.classList.toggle("is-over", over);
    var head = fig.closest(".rowhead");
    if (head) {
      // One over-allocation decision colours the figure and marks the header.
      head.classList.toggle("is-over", over);
      head.setAttribute("aria-label", person.name + ", " + assigned + "% of " +
        person.availability + "% at the Marker");
    }
  });
}

/* --- drawing: stack rail ------------------------------------------------- */

function drawStack() {
  var measures = projectMeasures(data);
  gridProjects.forEach(function (project) {
    var row = el("li", "stack__row" + (project.archived ? " is-archived" : ""));

    var item = el("button", "stack__item");
    item.type = "button";
    item.setAttribute("data-project", project.id);
    var chip = el("span", "stack__chip");
    // An absence draws the calendar grey here as it does in the grid, whatever
    // its stored palette slot says.
    chip.style.setProperty("--chip",
      project.absence === true ? ABSENCE_FILL : "var(--proj-" + project.colour + ")");
    var name = el("span", "stack__name");
    name.textContent = project.name;
    item.appendChild(chip);
    if (showsAdoMark(project.link, adoMarks)) {
      item.appendChild(adoMarkGlyph());
      item.setAttribute("title", workItemName(project.link));
    }
    item.appendChild(name);
    // The figure is the Project's whole-plan value, never the filtered view:
    // the rail describes the plan, not the current filter. It is FTE-days or
    // Cost according to the remembered Stack value setting.
    var measure = measures[project.id] || {};
    var days = el("span", "stack__fte");
    if (stackValue === "cost") {
      days.classList.add("stack__cost");
      if (!measure.costRated) {
        days.classList.add("cost-no-rate");
        days.textContent = NO_RATE_TEXT;
        days.title = COST_NO_RATE_STACK_TITLE;
        days.setAttribute("aria-label", NO_RATE_TEXT + " - " + COST_NO_RATE_STACK_TITLE);
      } else {
        var compactCost = formatCompactCost(measure.cost);
        var exactCost = formatCost(measure.cost, planCurrency);
        if (measure.costUnrated) {
          days.classList.add("cost-partial");
          var mark = el("span", "partial-mark");
          mark.textContent = COST_PARTIAL_MARK;
          mark.setAttribute("aria-hidden", "true");
          days.appendChild(mark);
          days.appendChild(document.createTextNode(compactCost));
          days.title = stackCostTitle(measure.cost, planCurrency, true);
          days.setAttribute("aria-label", COST_PARTIAL_MARK + " " + exactCost + ". " +
            COST_PROJECT_PARTIAL_TITLE);
        } else {
          days.textContent = compactCost;
          days.title = stackCostTitle(measure.cost, planCurrency, false);
          days.setAttribute("aria-label", exactCost);
        }
      }
    } else {
      var fte = measure.fteDays || 0;
      days.textContent = fteDaysFigure(fte);
      days.setAttribute("title", fteDaysLabel(fte));
      days.setAttribute("aria-label", fteDaysLabel(fte));
    }
    item.appendChild(days);
    if (project.archived) {
      var dayLabel = days.getAttribute("aria-label") || days.textContent;
      item.setAttribute("aria-label", project.name + ", archived" +
        (dayLabel ? ", " + dayLabel : ""));
    }
    item.addEventListener("click", function () {
      if (Date.now() - lastDragAt < 300) return;
      openProjectPanel(project, item);
    });
    item.addEventListener("pointerdown", function (e) {
      beginStackDrag(e, project);
    });
    row.appendChild(item);

    if (project.archived) {
      var actions = el("div", "stack__actions");
      var badge = el("span", "stack__badge");
      badge.textContent = "Archived";
      var restore = el("button", "stack__restore");
      restore.type = "button";
      restore.textContent = "Restore";
      restore.setAttribute("aria-label", "Restore " + project.name);
      restore.addEventListener("click", function () { restoreProject(project); });
      actions.appendChild(badge);
      actions.appendChild(restore);
      var remove = el("button", "stack__delete");
      remove.type = "button";
      remove.textContent = "Delete";
      remove.setAttribute("aria-label", "Delete " + project.name);
      remove.addEventListener("click", function () { destroyProject(project.id); });
      actions.appendChild(remove);
      row.appendChild(actions);
    }

    stackList.appendChild(row);
  });
}

/* --- interaction: drag a project from the Stack onto a row --------------- */

/*
 * Whether the grid may make a new Assignment at all, and the message when it
 * may not: an archived Person or Project is refused by name, and while the
 * assignment blocks are hidden every grid gesture is refused - a drag, a drop
 * or a paste would otherwise create work that lands in a row with nothing
 * drawn to show it. Returns the message, or null when the gesture may go on.
 */
function gridCreateRefusal(person, project) {
  if (!assignmentsVisible) return assignmentsHiddenRefusal();
  return dropRefusal(person, project);
}

// A ghost of the extent a drag would create or move: a block outline in the
// row it would land on, with a small label carrying its dates. `--i`/`--n`
// place it, `--blk-bottom`/`--blk-height` size it and `--block-ink` gives it
// the project colour, or the calendar grey for an absence.
function makeExtentPreview() {
  var node = el("div", "preview");
  var label = el("span", "preview__label");
  node.appendChild(label);
  return { node: node, label: label };
}

function placePreview(preview, row, range, project, height, offset) {
  preview.node.style.setProperty("--i", range.start);
  preview.node.style.setProperty("--n", range.end - range.start + 1);
  preview.node.style.setProperty("--blk-bottom", yPx(offset) + "px");
  preview.node.style.setProperty("--blk-height", (yPx(offset + height) - yPx(offset)) + "px");
  // The ghost of an absence draws the same grey its block does, so dragging or
  // pasting one never promises a palette colour it will not keep.
  preview.node.style.setProperty("--block-ink",
    project && project.absence === true ? ABSENCE_FILL : "var(--proj-" + (project && project.colour) + ")");
  preview.label.textContent = fmtRange(addDays(rangeStart, range.start), addDays(rangeStart, range.end));
  if (preview.node.parentNode !== row) row.appendChild(preview.node);
}

function beginStackDrag(e, project) {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  var startX = e.clientX, startY = e.clientY;
  var dragging = false;
  var ghost = null;
  var dropRow = null;
  var preview = null;

  function clearRow() {
    if (dropRow) dropRow.classList.remove("is-drop");
    dropRow = null;
  }
  function clearPreview() {
    if (preview) { preview.node.remove(); preview = null; }
  }

  // The row under the pointer is highlighted as the person signal; the ghost
  // only appears where a drop could actually create something.
  function showPreview(row, dayIndex) {
    var person = personById[row.personId];
    if (project.archived || (person && person.archived)) { clearPreview(); return; }
    if (!preview) preview = makeExtentPreview();
    var range = dropRange(dayIndex, DAYS, DROP_DAYS);
    placePreview(preview, row.el, range, project, 1,
      stackBaseFor(row.el, range, project, 100));
  }

  function onMove(ev) {
    if (!dragging) {
      if (Math.abs(ev.clientX - startX) < 5 && Math.abs(ev.clientY - startY) < 5) return;
      dragging = true;
      ghost = el("div", "drag-ghost");
      var chip = el("span", "drag-ghost__chip");
      chip.style.setProperty("--chip",
        project.absence === true ? ABSENCE_FILL : "var(--proj-" + project.colour + ")");
      var label = el("span", "drag-ghost__name");
      label.textContent = project.name;
      ghost.appendChild(chip);
      ghost.appendChild(label);
      document.body.appendChild(ghost);
      root.classList.add("is-dragging");
    }
    ghost.style.left = ev.clientX + "px";
    ghost.style.top = ev.clientY + "px";
    var row = rowInfoAt(ev.clientX, ev.clientY);
    if (row) {
      if (row.el !== dropRow) { clearRow(); dropRow = row.el; dropRow.classList.add("is-drop"); }
      showPreview(row, indexFromClientX(ev.clientX));
    } else {
      clearRow();
      clearPreview();
    }
  }

  function onUp(ev) {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    if (ghost) ghost.remove();
    root.classList.remove("is-dragging");
    clearRow();
    clearPreview();
    if (!dragging) return;
    lastDragAt = Date.now();
    var row = rowInfoAt(ev.clientX, ev.clientY);
    if (!row) return;
    // An archived Person or Project cannot take new work, and the grid makes
    // nothing at all while the blocks are hidden: the drop is refused with a
    // message rather than reviving it, drawing something invisible, or doing
    // nothing.
    var refusal = gridCreateRefusal(personById[row.personId], project);
    if (refusal) {
      showError(new Error(refusal));
      render();
      return;
    }
    createAssignment(project, row.personId, indexFromClientX(ev.clientX));
  }

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

// Which row the pointer is over: the Person is decided by the pointer's height
// through the shared rule, then the pointer must be inside that row's grid or
// its header. The row-header column belongs to its Person's row.
function rowInfoAt(x, y) {
  var body = tl.querySelector(".tl__body");
  if (!body) return null;
  var rows = [];
  var rowEls = body.querySelectorAll(".row");
  for (var i = 0; i < rowEls.length; i++) {
    var r = rowEls[i].getBoundingClientRect();
    rows.push({
      id: rowEls[i].getAttribute("data-person"), el: rowEls[i],
      top: r.top, bottom: r.bottom, left: r.left, right: r.right
    });
  }
  var id = rowAtY(rows, y);
  if (!id) return null;
  var hit = null;
  rows.forEach(function (row) { if (row.id === id) hit = row; });
  if (!hit) return null;

  var inside = x >= hit.left && x <= hit.right;
  if (!inside) {
    var headEls = tl.querySelectorAll(".rowhead");
    for (var j = 0; j < headEls.length; j++) {
      if (headEls[j].getAttribute("data-person") !== id) continue;
      var hr = headEls[j].getBoundingClientRect();
      if (y >= hr.top && y <= hr.bottom && x >= hr.left && x <= hr.right) { inside = true; break; }
    }
  }
  if (!inside) return null;
  return { el: hit.el, personId: id };
}

/* --- interaction: copy and paste from the rail and the grid --------------- */

// Whether the keyboard is in a text field, where the browser's own copy and
// paste must be left alone. A button - an Assignment block or a row header -
// is not text, so the keys still work when focus is on one.
function isTextEditing() {
  var node = document.activeElement;
  if (!node) return false;
  var tag = node.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return !!node.isContentEditable;
}

// The rail's row under the pointer: its button, and the Project that row names.
// An archived Project has a row too, so copying one is offered as it is from its
// panel - copying creates rather than restores, so nothing is refused here.
function railRowAt(x, y) {
  var node = document.elementFromPoint(x, y);
  var item = node && node.closest ? node.closest(".stack__item[data-project]") : null;
  if (!item) return null;
  var id = item.getAttribute("data-project");
  var project = null;
  data.projects.forEach(function (p) { if (p.id === id) project = p; });
  return project ? { item: item, project: project } : null;
}

// The row header under the pointer: its button, and the Person it names. An
// archived Person has a header too, so copying one with the keyboard is offered
// as it is from their panel - copying creates rather than restores, so nothing
// is refused here.
function personRowAt(x, y) {
  var node = document.elementFromPoint(x, y);
  var head = node && node.closest ? node.closest(".rowhead[data-person]") : null;
  if (!head) return null;
  var person = personById[head.getAttribute("data-person")];
  return person ? { head: head, person: person } : null;
}

// Which surface the pointer is over, as the clipboard reads it: the Projects
// rail, the People column of row headers, the grid of Person rows, or none of
// them. The rail and the People column count whole, not only their rows, because
// a Project and a Person both need no target position. A report has no grid rows
// and lists reports rather than Projects, so it is none of them.
function clipboardSurfaceAt(x, y) {
  if (isReport) return null;
  var node = document.elementFromPoint(x, y);
  if (!node) return null;
  if (stackPanel && stackPanel.contains(node)) return RAIL;
  if (node.closest && node.closest(".tl__heads")) return PEOPLE;
  if (rowInfoAt(x, y)) return GRID;
  return null;
}

// The record the pointer is over, from the lookup Ctrl+C and Delete share: the
// Project of the rail row it is on, or the Person of the row header. Anything
// else in either surface answers nothing, so neither key can reach a record the
// pointer is merely near - a stretch of the column below a header is no record.
function pickupAt(x, y) {
  var intent = pickUpIntent(clipboardSurfaceAt(x, y));
  if (intent === PROJECT) {
    var rail = railRowAt(x, y);
    return rail ? { kind: PROJECT, record: rail.project } : null;
  }
  if (intent === PERSON) {
    var head = personRowAt(x, y);
    return head ? { kind: PERSON, record: head.person } : null;
  }
  return null;
}

// The thin link a copy carries: the work item and its type, with the
// dates-assumed marker either kept by an exact copy or cleared for a paste at
// new dates. A source with no link copies no link.
function copiedLink(link, datesAssumed) {
  var id = Number(link && link.workItemId);
  if (!(id > 0)) return null;
  var copy = { workItemId: id, datesAssumed: datesAssumed === true };
  var type = link.workItemType === undefined || link.workItemType === null
    ? "" : String(link.workItemType).trim();
  if (type !== "") copy.workItemType = type;
  return copy;
}

// Remember the Assignment the pointer is over: its Project, Share, name, tags,
// note, length in whole days and thin link. An archived Assignment is history
// and cannot be copied, so it is left alone.
function copyAssignmentAt(x, y) {
  var node = document.elementFromPoint(x, y);
  var block = node && node.closest ? node.closest("[data-assignment]") : null;
  if (!block) return false;
  var id = block.getAttribute("data-assignment");
  var a = null;
  assignments.forEach(function (item) { if (item.id === id) a = item; });
  if (!a || (a.raw && a.raw.archived)) return false;
  clipboard = assignmentCopy({
    projectId: a.project.id,
    share: a.share,
    name: (a.raw && a.raw.name) || "",
    tags: a.raw && a.raw.tags ? a.raw.tags : [],
    note: (a.raw && a.raw.note) || "",
    days: a.endIdx - a.startIdx + 1,
    link: a.raw && a.raw.link ? a.raw.link : null
  });
  return true;
}

// Remember the selected group: each live Assignment's Project, Share, name,
// tags, note, length and thin link, with the day and Person-row offset from
// the group's earliest day and topmost row. An archived Assignment is history
// and is skipped, as Ctrl+C over its block copies nothing.
function copySelectionGroup() {
  if (selectedIds.size === 0) return false;
  var rowIndexByPerson = {};
  gridPeople.forEach(function (person, i) { rowIndexByPerson[person.id] = i; });
  var picked = [];
  var minStart = Infinity;
  var minRow = Infinity;
  selectedIds.forEach(function (id) {
    var a = assignmentById[id];
    if (!a || (a.raw && a.raw.archived)) return;
    var rowIndex = rowIndexByPerson[a.person.id];
    if (rowIndex === undefined) return;
    picked.push({ a: a, rowIndex: rowIndex });
    if (a.startIdx < minStart) minStart = a.startIdx;
    if (rowIndex < minRow) minRow = rowIndex;
  });
  if (!picked.length) return false;
  picked.sort(function (left, right) {
    if (left.rowIndex !== right.rowIndex) return left.rowIndex - right.rowIndex;
    if (left.a.startIdx !== right.a.startIdx) return left.a.startIdx - right.a.startIdx;
    return String(left.a.id) < String(right.a.id) ? -1 : String(left.a.id) > String(right.a.id) ? 1 : 0;
  });
  clipboard = assignmentGroupCopy(picked.map(function (entry) {
    var a = entry.a;
    return {
      projectId: a.project.id,
      share: a.share,
      name: (a.raw && a.raw.name) || "",
      tags: a.raw && a.raw.tags ? a.raw.tags : [],
      note: (a.raw && a.raw.note) || "",
      days: a.endIdx - a.startIdx + 1,
      link: a.raw && a.raw.link ? a.raw.link : null,
      dayOffset: a.startIdx - minStart,
      rowOffset: entry.rowIndex - minRow
    };
  }));
  return true;
}

function clearSinglePastePreview() {
  if (pasteDropRow) { pasteDropRow.classList.remove("is-drop"); pasteDropRow = null; }
  if (pastePreview) { pastePreview.node.remove(); pastePreview = null; }
}

function tintPasteDropRow(rowEl) {
  if (rowEl === pasteDropRow) return;
  if (pasteDropRow) pasteDropRow.classList.remove("is-drop");
  pasteDropRow = rowEl;
  pasteDropRow.classList.add("is-drop");
}

function clearGroupPastePreview() {
  groupPasteDropRows.forEach(function (rowEl) { rowEl.classList.remove("is-drop"); });
  groupPasteDropRows = [];
  groupPastePreviews.forEach(function (preview) { preview.node.remove(); });
  groupPastePreviews = [];
}

function clearPastePreview() {
  clearSinglePastePreview();
  clearGroupPastePreview();
}

// The drawn row for a Person, or null when the grid is not drawing one.
function personRowElement(personId) {
  var rows = tl.querySelectorAll(".tl__body .row");
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].getAttribute("data-person") === personId) return rows[i];
  }
  return null;
}

// A held group draws a ghost for every copied Assignment at the row and day
// the paste would use, placing the whole group through the paste's own rule.
// Every target is checked before anything is drawn, so a missing Project, a
// refused target row or a group too large for the visible rows clears every
// ghost and tint rather than promising a paste that would fail.
function updateGroupPastePreview(row, dayIdx) {
  var items = clipboard && clipboard.items;
  var rowIndex = -1;
  for (var i = 0; i < gridPeople.length; i++) {
    if (gridPeople[i].id === row.personId) { rowIndex = i; break; }
  }
  var placements = rowIndex < 0 ? null : placeGroup(items, dayIdx, rowIndex, DAYS, gridPeople.length);
  if (!placements) { clearGroupPastePreview(); return; }
  var targets = [];
  for (var p = 0; p < placements.length; p++) {
    var placed = placements[p];
    var item = placed.item;
    var target = gridPeople[placed.rowIndex];
    var person = target ? personById[target.id] : null;
    var project = projectById[item.projectId];
    var rowEl = person ? personRowElement(person.id) : null;
    if (!project || !person || !rowEl || gridCreateRefusal(person, project)) {
      clearGroupPastePreview();
      return;
    }
    var range = dropRange(placed.startIdx, DAYS, item.days);
    targets.push({ rowEl: rowEl, project: project, item: item, range: range });
  }
  // Reuse the ghost nodes by index, so a pointer move only re-places them.
  targets.forEach(function (targetPlacement, t) {
    var preview = groupPastePreviews[t];
    if (!preview) {
      preview = makeExtentPreview();
      groupPastePreviews.push(preview);
    }
    placePreview(preview, targetPlacement.rowEl, targetPlacement.range, targetPlacement.project,
      targetPlacement.item.share / 100,
      stackBaseFor(targetPlacement.rowEl, targetPlacement.range, targetPlacement.project,
        targetPlacement.item.share));
  });
  while (groupPastePreviews.length > targets.length) {
    groupPastePreviews.pop().node.remove();
  }
  groupPasteDropRows.forEach(function (rowEl) { rowEl.classList.remove("is-drop"); });
  groupPasteDropRows = [];
  targets.forEach(function (targetPlacement) {
    if (groupPasteDropRows.indexOf(targetPlacement.rowEl) === -1) {
      targetPlacement.rowEl.classList.add("is-drop");
      groupPasteDropRows.push(targetPlacement.rowEl);
    }
  });
}

function clearClipboardTint() {
  if (clipboardTint) { clipboardTint.classList.remove("is-drop"); clipboardTint = null; }
}

// Tint the row the pointer is over while the clipboard holds a kind that pastes
// at no position: the rail row for a held Project, the row header for a held
// Person, both with the drag's own is-drop tint. False when nothing is held
// there, so the caller can fall through to the ghost a held Assignment draws.
function tintRowUnderPointer() {
  if (!clipboardPointer) return false;
  var surface = clipboardSurfaceAt(clipboardPointer.x, clipboardPointer.y);
  var item = null;
  if (railRowTinted(clipboard) && surface === RAIL) {
    var rail = railRowAt(clipboardPointer.x, clipboardPointer.y);
    item = rail && rail.item;
  } else if (rowHeaderTinted(clipboard) && surface === PEOPLE) {
    var head = personRowAt(clipboardPointer.x, clipboardPointer.y);
    item = head && head.head;
  }
  if (!item) return false;
  clipboardTint = item;
  clipboardTint.classList.add("is-drop");
  return true;
}

// While the clipboard holds something, the pointer shows what a paste would do
// with it. A held Project and a held Person have no position to ghost, so the
// row under the pointer carries the tint instead. A held Assignment tints its
// target row and follows the pointer with a ghost of the copy, at the day the
// paste would land on; a held group draws a ghost for every copied Assignment
// on its target row. Either stands down over a refused target and anywhere off
// the grid, where a paste would do nothing; a held Project or Person over the
// grid also draws nothing, since neither pastes there.
function updatePastePreview() {
  clearClipboardTint();
  if (tintRowUnderPointer()) { clearPastePreview(); return; }
  if (!clipboard || !clipboardPointer) { clearPastePreview(); return; }
  if (clipboardSurfaceAt(clipboardPointer.x, clipboardPointer.y) !== GRID) { clearPastePreview(); return; }
  var row = rowInfoAt(clipboardPointer.x, clipboardPointer.y);
  if (!row) { clearPastePreview(); return; }
  if (clipboardKind(clipboard) === ASSIGNMENT_GROUP) {
    clearSinglePastePreview();
    updateGroupPastePreview(row, indexFromClientX(clipboardPointer.x));
    return;
  }
  clearGroupPastePreview();
  if (clipboardKind(clipboard) !== ASSIGNMENT) { clearSinglePastePreview(); return; }
  tintPasteDropRow(row.el);
  var project = projectById[clipboard.projectId];
  if (!project || gridCreateRefusal(personById[row.personId], project)) {
    if (pastePreview) { pastePreview.node.remove(); pastePreview = null; }
    return;
  }
  if (!pastePreview) pastePreview = makeExtentPreview();
  var pasteRange = dropRange(indexFromClientX(clipboardPointer.x), DAYS, clipboard.days);
  placePreview(pastePreview, row.el, pasteRange, project, clipboard.share / 100,
    stackBaseFor(row.el, pasteRange, project, clipboard.share));
}

// A paste is an ordinary new Assignment: the same create path, carrying the
// copied Project, Share, name, tags and note, starting on the pointer's day
// with the copy's own length in the pointer's row.
function pasteAssignment(row, dayIdx) {
  var copy = clipboard;
  var project = projectById[copy.projectId];
  if (!project) return;
  var refusal = gridCreateRefusal(personById[row.personId], project);
  if (refusal) {
    showError(new Error(refusal));
    render();
    return;
  }
  var range = dropRange(dayIdx, DAYS, copy.days);
  // A paste uses the copy up: with the copied Assignment gone, a later pointer
  // move draws neither the ghost nor the row tint, and another paste needs a
  // fresh Ctrl+C. A refusal above returns first, so the copy stays retryable.
  clipboard = null;
  clearPastePreview();
  var payload = {
    projectId: copy.projectId,
    personId: row.personId,
    start: iso(addDays(rangeStart, range.start)),
    end: iso(addDays(rangeStart, range.end)),
    share: copy.share,
    name: copy.name,
    tags: copy.tags.slice(),
    note: copy.note
  };
  var link = copiedLink(copy.link, false);
  if (link) payload.link = link;
  postAssignment(payload);
}

// A group paste places the held copy at the Person row and day under the
// pointer, keeping every Assignment's relative day and row offset. Every target
// must pass the grid's create rules before anything is written, so a refusal
// pastes nothing and keeps the copy retryable; the whole group is one write
// and one Undo step, and the new blocks become the selection.
function pasteSelectionGroup(row, dayIdx) {
  var copy = clipboard;
  if (clipboardKind(copy) !== ASSIGNMENT_GROUP || !copy.items || !copy.items.length) return;
  var rowIndex = -1;
  for (var i = 0; i < gridPeople.length; i++) {
    if (gridPeople[i].id === row.personId) { rowIndex = i; break; }
  }
  if (rowIndex < 0) return;
  var placements = placeGroup(copy.items, dayIdx, rowIndex, DAYS, gridPeople.length);
  if (!placements) {
    showError(new Error("The copied Assignments do not fit inside the plan's period and visible rows."));
    render();
    return;
  }
  var payloads = [];
  var refusal = null;
  placements.forEach(function (placed) {
    if (refusal) return;
    var item = placed.item;
    var person = personById[gridPeople[placed.rowIndex].id];
    var project = projectById[item.projectId];
    if (!project) {
      refusal = "The copied Assignment's Project is no longer on the plan.";
      return;
    }
    var gridRefusal = gridCreateRefusal(person, project);
    if (gridRefusal) { refusal = gridRefusal; return; }
    var payload = {
      projectId: item.projectId,
      personId: person.id,
      start: iso(addDays(rangeStart, placed.startIdx)),
      end: iso(addDays(rangeStart, placed.startIdx + item.days - 1)),
      share: item.share,
      name: item.name,
      tags: item.tags.slice(),
      note: item.note
    };
    var link = copiedLink(item.link, false);
    if (link) payload.link = link;
    payloads.push(payload);
  });
  if (refusal) {
    showError(new Error(refusal));
    render();
    return;
  }
  clipboard = null;
  clearPastePreview();
  api("POST", "/api/assignments/batch", { create: payloads }).then(function (result) {
    var created = (result && result.created) || [];
    return refresh().then(function () {
      selectedIds = new Set(created.map(function (a) { return a.id; }));
      applySelectionVisuals();
      if (created.length) {
        focusAssignment(created[0].id);
        showToast(groupPasteNotice(created.length));
      }
    });
  }).catch(function (err) {
    showError(err);
    render();
  });
}

// A Project paste makes the copy at once, through the same function the Project
// panel's Copy button calls - one creation path, one name rule, one Undo step -
// with no target position to name. Like an Assignment paste it uses the copy up.
function pasteProject() {
  var source = projectById[clipboard.projectId];
  if (!source) return;
  clipboard = null;
  updatePastePreview();
  copyProject(source);
}

// A Person paste makes the copy at once, through the same function the Person
// panel's Copy button calls - one creation path, one name rule, one Undo step -
// with no target position to name, because a name sorts itself into the column.
// Like the other two it uses the copy up.
function pastePerson() {
  var source = personById[clipboard.personId];
  if (!source) return;
  clipboard = null;
  updatePastePreview();
  copyPerson(source);
}

// The keyboard's way to create an Assignment: N on the Plan page opens the
// New assignment panel, standing down while typing, in a panel or menu, during
// a drag, and on the Report page.
function onNewAssignmentKey(e) {
  if (isReport || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  if (!e.key || e.key.toLowerCase() !== "n") return;
  if (e.defaultPrevented || isTextEditing()) return;
  if (panel || (optionsMenu && !optionsMenu.hidden)) return;
  if (root.classList.contains("is-dragging")) return;
  e.preventDefault();
  var active = document.activeElement;
  var trigger = active && active !== document.body && active.matches &&
    active.matches("button, a[href], input, select, textarea, [tabindex]") ? active : null;
  openNewAssignmentPanel(null, null, null, trigger);
}

function onClipboardPointerMove(ev) {
  clipboardPointer = { x: ev.clientX, y: ev.clientY };
  if (clipboard) updatePastePreview();
}

// The pointer leaving the page is off every surface: no tint and no ghost may
// stay behind after it has gone.
function onClipboardPointerLeave() {
  clipboardPointer = null;
  clearClipboardTint();
  clearPastePreview();
}

// The record the keyboard is focused on, if any: an Assignment block, a Person
// row header or a Projects rail row. Copy, paste and Delete resolve this before
// the pointer, so they work without a mouse; the pointer is only the fallback
// when no record has focus.
function focusedRecord() {
  var node = document.activeElement;
  if (!node || node === document.body || isReport) return null;
  var block = node.closest ? node.closest("[data-assignment]") : null;
  if (block) {
    return { surface: GRID, kind: ASSIGNMENT, id: block.getAttribute("data-assignment"), node: block };
  }
  var head = node.closest ? node.closest(".rowhead[data-person]") : null;
  if (head) {
    return { surface: PEOPLE, kind: PERSON, id: head.getAttribute("data-person"), node: head };
  }
  var item = node.closest ? node.closest(".stack__item[data-project]") : null;
  if (item) {
    return { surface: RAIL, kind: PROJECT, id: item.getAttribute("data-project"), node: item };
  }
  return null;
}

function focusedPoint(focus) {
  var r = focus.node.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function onClipboardKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  var key = e.key ? e.key.toLowerCase() : "";
  if (key !== "c" && key !== "v") return;
  if (isTextEditing()) return;
  var focus = focusedRecord();

  if (key === "c") {
    if (focus && focus.surface === GRID && selectedIds.size > 0) {
      e.preventDefault();
      if (copySelectionGroup()) {
        updatePastePreview();
        showToast(groupCopyNotice(clipboard && clipboard.items ? clipboard.items.length : 0));
      }
      return;
    }
    if (!focus && !isReport && selectedIds.size > 0) {
      e.preventDefault();
      if (copySelectionGroup()) {
        updatePastePreview();
        showToast(groupCopyNotice(clipboard && clipboard.items ? clipboard.items.length : 0));
      }
      return;
    }
    // Only the rail's rows pick a Project up and only a row header picks a
    // Person up. A block in the grid carries nothing: it names a Project the
    // reader is hovering, and copying that Project from there would copy
    // something nobody pointed at.
    var x, y;
    if (focus) {
      var point = focusedPoint(focus);
      x = point.x;
      y = point.y;
    } else if (clipboardPointer) {
      x = clipboardPointer.x;
      y = clipboardPointer.y;
    } else {
      return;
    }
    if (focus && focus.kind === ASSIGNMENT) {
      if (copyAssignmentAt(x, y)) {
        e.preventDefault();
        updatePastePreview();
      }
      return;
    }
    var pick = pickupAt(x, y);
    if (!pick) {
      if (copyAssignmentAt(x, y)) {
        e.preventDefault();
        updatePastePreview();
      }
      return;
    }
    e.preventDefault();
    if (pick.kind === PROJECT) {
      clipboard = projectCopy(pick.record.id);
      showToast("Copied " + pick.record.name);
    } else {
      clipboard = personCopy(pick.record.id);
      showToast("Copied \"" + pick.record.name + "\"");
    }
    updatePastePreview();
    return;
  }

  if (focus) {
    var focusIntent = pasteIntent(clipboard, focus.surface);
    if (focusIntent === PROJECT) {
      e.preventDefault();
      pasteProject();
      return;
    }
    if (focusIntent === PERSON) {
      e.preventDefault();
      pastePerson();
      return;
    }
    if (focus.kind === ASSIGNMENT) {
      var held = assignmentById[focus.id];
      var spot = focusedPoint(focus);
      var targetRow = rowInfoAt(spot.x, spot.y);
      var gridIntent = pasteIntent(clipboard, GRID);
      if (!held || !targetRow) return;
      if (gridIntent !== ASSIGNMENT && gridIntent !== ASSIGNMENT_GROUP) return;
      e.preventDefault();
      clearPastePreview();
      if (gridIntent === ASSIGNMENT_GROUP) pasteSelectionGroup(targetRow, held.startIdx);
      else pasteAssignment(targetRow, held.startIdx);
    }
    return;
  }

  if (!clipboardPointer) return;
  var x = clipboardPointer.x, y = clipboardPointer.y;
  var intent = pasteIntent(clipboard, clipboardSurfaceAt(x, y));
  if (!intent) return;
  if (intent === PROJECT) {
    e.preventDefault();
    pasteProject();
    return;
  }
  if (intent === PERSON) {
    e.preventDefault();
    pastePerson();
    return;
  }
  var row = rowInfoAt(x, y);
  if (!row) return;
  e.preventDefault();
  clearPastePreview();
  if (intent === ASSIGNMENT_GROUP) pasteSelectionGroup(row, indexFromClientX(x));
  else pasteAssignment(row, indexFromClientX(x));
}

// The Delete key deletes the record target, with no dialog: the focused block,
// row header or rail row first, else the Assignment selection, else the record
// under the pointer - the same lookup Ctrl+C picks up. Destroying a Person or a
// Project takes every Assignment of theirs in the same write, so the notice
// names the cascade the store itself counted, and Undo steps the whole removal
// back. A text field keeps the key for itself, so editing is untouched.
function onDeleteKey(e) {
  if (e.key !== "Delete" || isTextEditing()) return;
  var focus = focusedRecord();
  var x, y, surface;
  if (focus) {
    var point = focusedPoint(focus);
    x = point.x;
    y = point.y;
    surface = focus.surface;
  } else if (!isReport && selectedIds.size > 0) {
    e.preventDefault();
    closePanel(false);
    destroySelection();
    return;
  } else {
    if (!clipboardPointer) return;
    x = clipboardPointer.x;
    y = clipboardPointer.y;
    surface = clipboardSurfaceAt(x, y);
  }
  if (selectedIds.size > 0 && surface === GRID) {
    e.preventDefault();
    closePanel(false);
    destroySelection();
    return;
  }
  if (focus && focus.kind === ASSIGNMENT) {
    e.preventDefault();
    closePanel(false);
    destroyAssignment(focus.id);
    return;
  }
  var node = document.elementFromPoint(x, y);
  var block = node && node.closest ? node.closest("[data-assignment]") : null;
  if (block) {
    e.preventDefault();
    closePanel(false);
    destroyAssignment(block.getAttribute("data-assignment"));
    return;
  }
  var pick = pickupAt(x, y);
  if (!pick) return;
  e.preventDefault();
  closePanel(false);
  var name = pick.record.name;
  var destroy = pick.kind === PERSON ? destroyPerson : destroyProject;
  destroy(pick.record.id).then(function (result) {
    // A failed write is reported in place of this, and the store's answer is
    // the only count spoken: nothing is worked out on this side.
    if (!result) return;
    showToast(deletionNotice(pick.kind, name, result.assignments));
  });
  return;
}

/* --- interaction: drag an assignment's edges ----------------------------- */

function beginEdgeDrag(a, edge, block, e) {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  e.stopPropagation();
  if (selectedIds.size > 0) clearSelection();
  select(block);

  var startX = e.clientX, startY = e.clientY;
  var mode = null;
  var origStart = a.startIdx, origEnd = a.endIdx, origShare = a.share;
  var curStart = origStart, curEnd = origEnd, curShare = origShare;
  var readout = null;

  function onMove(ev) {
    var dx = ev.clientX - startX, dy = ev.clientY - startY;
    if (!mode) {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      mode = Math.abs(dx) >= Math.abs(dy) ? "date" : "share";
      root.classList.add("is-dragging");
      readout = el("span", "readout");
      document.body.appendChild(readout);
    }
    if (mode === "date") {
      var idx = indexFromClientX(ev.clientX);
      if (edge === "start") curStart = clamp(idx, 0, origEnd);
      else curEnd = clamp(idx, origStart, DAYS - 1);
      set(block, curStart, curEnd - curStart + 1);
      readout.textContent = fmtRange(addDays(rangeStart, curStart), addDays(rangeStart, curEnd));
    } else {
      // stepPx is the pixel height of a 10% step, so one plan step is that
      // much times step/10; a step of 10 reproduces the original arithmetic.
      var steps = Math.round(-dy / (stepPx * planStep / 10));
      curShare = shareFromDrag(origShare, steps, planStep);
      var base = Number(block.dataset.base) || 0;
      block.style.setProperty("--blk-height",
        (yPx(base + curShare / 100) - yPx(base)) + "px");
      readout.textContent = curShare + "%";
    }
    readout.style.left = (ev.clientX + 14) + "px";
    readout.style.top = (ev.clientY + 14) + "px";
  }

  function onUp() {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    root.classList.remove("is-dragging");
    if (readout) readout.remove();
    if (!mode) return;
    lastDragAt = Date.now();
    var patch = {};
    if (mode === "date") {
      if (edge === "start" && curStart !== origStart) patch.start = iso(addDays(rangeStart, curStart));
      if (edge === "end" && curEnd !== origEnd) patch.end = iso(addDays(rangeStart, curEnd));
    } else if (curShare !== origShare) {
      patch.share = curShare;
    }
    if (Object.keys(patch).length) updateAssignment(a.id, patch);
    else render();
  }

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

/* --- interaction: drag a selected group of assignments ------------------- */

// Which visible Person row a pointer at x/y names, clamped to the first or last
// row when the pointer is past them vertically, or -1 when it is outside the
// grid's horizontal extent. Used by the group drag so the whole group stops at
// the first and last row rather than moving partly.
function rowTargetIndexAt(x, y) {
  var body = tl.querySelector(".tl__body");
  if (!body) return -1;
  var rowEls = body.querySelectorAll(".row");
  if (!rowEls.length) return -1;
  var tlRect = tl.getBoundingClientRect();
  if (x < tlRect.left || x > tlRect.right) return -1;
  var first = rowEls[0].getBoundingClientRect();
  var last = rowEls[rowEls.length - 1].getBoundingClientRect();
  if (y < first.top) return 0;
  if (y > last.bottom) return rowEls.length - 1;
  for (var i = 0; i < rowEls.length; i++) {
    var r = rowEls[i].getBoundingClientRect();
    if (y >= r.top && y <= r.bottom) return i;
  }
  return -1;
}

function beginGroupDrag(a, block, e) {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  var entries = [];
  var archivedInSelection = false;
  var rowIndexByPerson = {};
  gridPeople.forEach(function (person, i) { rowIndexByPerson[person.id] = i; });
  selectedIds.forEach(function (id) {
    var item = assignmentById[id];
    if (!item) return;
    if (item.raw && item.raw.archived) archivedInSelection = true;
    var rowIndex = rowIndexByPerson[item.person.id];
    if (rowIndex === undefined) return;
    entries.push({
      a: item,
      rowIndex: rowIndex,
      startIdx: item.startIdx,
      endIdx: item.endIdx
    });
  });
  if (archivedInSelection) {
    e.preventDefault();
    lastDragAt = Date.now();
    showError(new Error("An archived Assignment is in the selection and cannot be moved. Clear it from the selection to move the rest."));
    return;
  }
  if (!entries.length) return;
  var grabbedRowIndex = rowIndexByPerson[a.person.id];
  if (grabbedRowIndex === undefined) return;
  var blockNodes = {};
  var nodes = tl.querySelectorAll(".blk[data-assignment]");
  for (var i = 0; i < nodes.length; i++) {
    blockNodes[nodes[i].getAttribute("data-assignment")] = nodes[i];
  }
  var startX = e.clientX, startY = e.clientY;
  var fromIndex = indexFromClientX(startX);
  var started = false;
  var dayDelta = 0;
  var rowDelta = 0;
  var readout = null;

  function resetNodes() {
    entries.forEach(function (entry) {
      var node = blockNodes[entry.a.id];
      if (!node) return;
      node.style.removeProperty("transform");
      node.classList.remove("is-multi-moving");
    });
  }
  function endDrag() {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    document.removeEventListener("keydown", onKey);
    root.classList.remove("is-dragging");
    resetNodes();
    if (readout) { readout.remove(); readout = null; }
  }
  function onMove(ev) {
    var dx = ev.clientX - startX, dy = ev.clientY - startY;
    if (!started) {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      started = true;
      root.classList.add("is-dragging");
      select(block);
      entries.forEach(function (entry) {
        var node = blockNodes[entry.a.id];
        if (node) node.classList.add("is-multi-moving");
      });
      readout = el("span", "readout");
      document.body.appendChild(readout);
    }
    var rawDay = indexFromClientX(ev.clientX) - fromIndex;
    var targetIndex = rowTargetIndexAt(ev.clientX, ev.clientY);
    var rawRow = targetIndex < 0 ? 0 : targetIndex - grabbedRowIndex;
    var clamped = clampGroupDelta(entries, rawDay, rawRow, DAYS, gridPeople.length);
    dayDelta = clamped.dayDelta;
    rowDelta = clamped.rowDelta;
    var dxp = dayDelta * dayWidth();
    var dyp = rowDelta * rowHeight;
    entries.forEach(function (entry) {
      var node = blockNodes[entry.a.id];
      if (node) node.style.transform = "translate(" + dxp + "px," + dyp + "px)";
    });
    readout.textContent = groupMoveReadout(entries.length, dayDelta, rowDelta);
    readout.style.left = (ev.clientX + 14) + "px";
    readout.style.top = (ev.clientY + 14) + "px";
  }
  function onUp() {
    var moved = started;
    endDrag();
    if (!moved) return;
    lastDragAt = Date.now();
    if (dayDelta === 0 && rowDelta === 0) return;
    var updates = [];
    var refusal = null;
    entries.forEach(function (entry) {
      var targetPerson = gridPeople[entry.rowIndex + rowDelta];
      if (!targetPerson) { refusal = "The selection would leave the visible rows."; return; }
      if (targetPerson.archived) {
        refusal = archivedPersonRefusal(targetPerson.name);
        return;
      }
      var patch = {};
      if (dayDelta !== 0) {
        patch.start = iso(addDays(rangeStart, entry.startIdx + dayDelta));
        patch.end = iso(addDays(rangeStart, entry.endIdx + dayDelta));
      }
      if (rowDelta !== 0) patch.personId = targetPerson.id;
      updates.push({ id: entry.a.id, patch: patch });
    });
    if (refusal) {
      showError(new Error(refusal));
      render();
      return;
    }
    api("POST", "/api/assignments/batch", { updates: updates }).then(refresh).catch(function (err) {
      showError(err);
      render();
    });
  }
  function onKey(ev) {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    endDrag();
  }
  function onCancel() {
    endDrag();
  }
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  document.addEventListener("keydown", onKey);
}

/* --- interaction: Shift-drag selection box and Shift-click toggle -------- */

function onGridShiftPointerDown(e) {
  if (!e.shiftKey) return;
  if (e.pointerType === "mouse" && e.button !== 0) return;
  var target = e.target;
  if (!target || !target.closest) return;
  var row = target.closest(".row");
  if (!row) return;
  e.preventDefault();
  e.stopPropagation();
  var block = target.closest("[data-assignment]");
  var startX = e.clientX, startY = e.clientY;
  var pointerId = e.pointerId;
  var moved = false;
  var boxEl = null;
  var rect = null;

  function pointRect(ev) {
    var body = tl.querySelector(".tl__body");
    if (!body) return null;
    var b = body.getBoundingClientRect();
    var sx = Math.min(Math.max(startX, b.left), b.right);
    var sy = Math.min(Math.max(startY, b.top), b.bottom);
    var x = Math.min(Math.max(ev.clientX, b.left), b.right);
    var y = Math.min(Math.max(ev.clientY, b.top), b.bottom);
    return {
      left: Math.min(sx, x), right: Math.max(sx, x),
      top: Math.min(sy, y), bottom: Math.max(sy, y),
      bodyLeft: b.left, bodyTop: b.top
    };
  }
  function cleanup() {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    document.removeEventListener("keydown", onKey);
    root.classList.remove("is-dragging");
    if (boxEl) { boxEl.remove(); boxEl = null; }
  }
  function onMove(ev) {
    if (ev.pointerId !== pointerId) return;
    if (!moved) {
      if (Math.abs(ev.clientX - startX) < 3 && Math.abs(ev.clientY - startY) < 3) return;
      moved = true;
      root.classList.add("is-dragging");
      var body = tl.querySelector(".tl__body");
      if (!body) return;
      boxEl = el("div", "box-select");
      body.appendChild(boxEl);
    }
    rect = pointRect(ev);
    if (!rect || !boxEl) return;
    boxEl.style.left = (rect.left - rect.bodyLeft) + "px";
    boxEl.style.top = (rect.top - rect.bodyTop) + "px";
    boxEl.style.width = (rect.right - rect.left) + "px";
    boxEl.style.height = (rect.bottom - rect.top) + "px";
  }
  function onUp(ev) {
    if (ev.pointerId !== pointerId) return;
    cleanup();
    if (moved && rect) {
      lastDragAt = Date.now();
      var hits = [];
      var blocks = tl.querySelectorAll(".blk[data-assignment]");
      for (var i = 0; i < blocks.length; i++) {
        var br = blocks[i].getBoundingClientRect();
        if (br.right >= rect.left && br.left <= rect.right &&
            br.bottom >= rect.top && br.top <= rect.bottom) {
          hits.push(blocks[i].getAttribute("data-assignment"));
        }
      }
      setSelection(hits);
      return;
    }
    if (block) toggleSelectedId(block.getAttribute("data-assignment"));
  }
  function onKey(ev) {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    cleanup();
  }
  function onCancel() { cleanup(); }
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  document.addEventListener("keydown", onKey);
}

/* --- interaction: drag an assignment's body (move and reassign) ---------- */

function beginBodyDrag(a, block, e) {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  if (a.raw && a.raw.archived) return;
  var startX = e.clientX, startY = e.clientY;
  var fromIndex = indexFromClientX(startX);
  var origStart = a.startIdx, origEnd = a.endIdx, origPersonId = a.person.id;
  var started = false;
  var preview = null;
  var dropRow = null;
  var range = { start: origStart, end: origEnd };

  function clearRow() {
    if (dropRow) dropRow.classList.remove("is-drop");
    dropRow = null;
  }
  function endDrag() {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    document.removeEventListener("keydown", onKey);
    root.classList.remove("is-dragging");
    block.classList.remove("is-moving");
    clearRow();
    if (preview) { preview.node.remove(); preview = null; }
  }

  function onMove(ev) {
    var dx = ev.clientX - startX, dy = ev.clientY - startY;
    if (!started) {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      started = true;
      root.classList.add("is-dragging");
      block.classList.add("is-moving");
      select(block);
      preview = makeExtentPreview();
    }
    range = moveRange(origStart, origEnd, indexFromClientX(ev.clientX) - fromIndex, DAYS);
    var row = rowInfoAt(ev.clientX, ev.clientY);
    if (!row) { clearRow(); if (preview) preview.node.remove(); return; }
    if (row.el !== dropRow) { clearRow(); dropRow = row.el; dropRow.classList.add("is-drop"); }
    var person = personById[row.personId];
    if (person && person.archived) { if (preview) preview.node.remove(); return; }
    placePreview(preview, row.el, range, a.project, r4(a.share / 100),
      stackBaseFor(row.el, range, a.project, a.share, a.id));
  }

  function onUp(ev) {
    endDrag();
    if (!started) return;
    lastDragAt = Date.now();
    var row = rowInfoAt(ev.clientX, ev.clientY);
    if (!row) { render(); return; }
    var person = personById[row.personId];
    if (person && person.archived) {
      showError(new Error(archivedPersonRefusal(person.name)));
      render();
      return;
    }
    var patch = {};
    if (row.personId !== origPersonId) patch.personId = row.personId;
    if (range.start !== origStart) patch.start = iso(addDays(rangeStart, range.start));
    if (range.end !== origEnd) patch.end = iso(addDays(rangeStart, range.end));
    if (Object.keys(patch).length) updateAssignment(a.id, patch);
    else render();
  }

  function onKey(ev) {
    if (ev.key !== "Escape") return;
    endDrag();
    render();
  }

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  document.addEventListener("keydown", onKey);
}

/* --- interaction: draw a range in a Person's row -------------------------- */

function onBodyPointerDown(e) {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  // A block starts its own drag; only empty row space draws a new range.
  if (e.target.closest && e.target.closest(".blk")) return;
  var row = e.target.closest ? e.target.closest(".row") : null;
  if (!row) return;
  if (selectedIds.size > 0) clearSelection();
  var person = personById[row.getAttribute("data-person")];
  if (!person) return;
  // Dragging on a row is how an Assignment is made, so while the blocks are
  // hidden the draw is refused with a message that names the setting rather
  // than opening a panel over a row with nothing on it.
  var refusal = gridCreateRefusal(person, null);
  if (refusal) {
    showError(new Error(refusal));
    return;
  }
  beginRangeDraw(person, row, e);
}

function beginRangeDraw(person, row, e) {
  var startX = e.clientX, startY = e.clientY;
  var fromIndex = indexFromClientX(startX);
  var started = false;
  var range = { start: fromIndex, end: fromIndex };
  var band = el("div", "range-band");
  var label = el("span", "range-band__label");
  band.appendChild(label);

  function show(ev) {
    range = dayRange(fromIndex, indexFromClientX(ev.clientX), DAYS);
    band.style.setProperty("--i", range.start);
    band.style.setProperty("--n", range.end - range.start + 1);
    label.textContent = fmtRange(addDays(rangeStart, range.start), addDays(rangeStart, range.end));
  }

  function endDrag() {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    document.removeEventListener("keydown", onKey);
    root.classList.remove("is-dragging");
    band.remove();
  }

  function onMove(ev) {
    if (!started) {
      if (Math.abs(ev.clientX - startX) < 3 && Math.abs(ev.clientY - startY) < 3) return;
      started = true;
      root.classList.add("is-dragging");
      row.appendChild(band);
    }
    show(ev);
  }

  function onUp(ev) {
    endDrag();
    if (!started) return;
    lastDragAt = Date.now();
    openNewAssignmentPanel(person, range, { left: ev.clientX, top: ev.clientY, right: ev.clientX, bottom: ev.clientY }, row);
  }

  function onCancel() { endDrag(); }

  function onKey(ev) {
    if (ev.key !== "Escape") return;
    endDrag();
  }

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  document.addEventListener("keydown", onKey);
}

/* --- API ----------------------------------------------------------------- */

function api(method, url, body) {
  var options = { method: method, headers: {} };
  // Every write declares JSON, even a bodyless one, because the server refuses
  // an API write that does not.
  if (method !== "GET" || body !== undefined) {
    options.headers["content-type"] = "application/json";
  }
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  // The status reports plan writes in flight, not saved-setting stores or
  // read-only ADO presses and previews.
  var write = isSaveStatusWrite(method, url, body);
  if (write) beginWrite();
  return fetch(url, options).catch(function () {
    throw new Error("PACT could not reach its server - is it still running?");
  }).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (payload) {
      if (!res.ok) {
        var refused = new Error(payload && payload.error ? payload.error : "the server refused the change");
        // The whole refusal travels, not only its sentence: an ADO import that
        // cannot match an assignee answers with the offer the panel draws, and
        // reading that out of the wording would be guessing.
        refused.payload = payload || {};
        throw refused;
      }
      return payload;
    });
  }).then(function (payload) {
    if (write) endWrite(false);
    return payload;
  }, function (err) {
    if (write) endWrite(true);
    throw err;
  });
}

var writesInFlight = 0;
var lastWriteFailed = false;

function beginWrite() {
  writesInFlight += 1;
  syncSaveStatus();
}

// The most recent write's fate replaces the last one's: a success clears a
// failure, and a failure keeps Not saved on screen until a write lands.
function endWrite(failed) {
  writesInFlight -= 1;
  lastWriteFailed = failed;
  syncSaveStatus();
}

function syncSaveStatus() {
  if (!saveStatusEl) return;
  var word = saveStatusWord(writesInFlight, lastWriteFailed);
  saveStatusEl.textContent = word;
  saveStatusEl.classList.toggle("is-failed", word === NOT_SAVED);
}

// The two history controls mirror what the server says is available: an empty
// stack greys its button out, exactly as the row-height stepper does at its
// ends. A page reload keeps the history, because the server keeps running.
function syncHistoryControls() {
  // A report makes no plan writes, so its history controls are always
  // disabled; on the grid they mirror what the server says is available.
  if (undoBtn) undoBtn.disabled = isReport || !(data && data.canUndo);
  if (redoBtn) redoBtn.disabled = isReport || !(data && data.canRedo);
}

function planUrl() {
  return planQuery(showArchived);
}

function refresh(opts) {
  return api("GET", planUrl()).then(function (plan) {
    var previousStart = rangeStart;
    data = plan;
    render(opts);
    if (plan.notice) showToast(plan.notice);
    // When the range has gained days to the left, hold the owner's view in
    // place rather than letting the restored scroll slip a whole month back.
    if (previousStart) {
      var shift = dayDiff(udate(plan.range.start), previousStart);
      if (shift > 0) scroller.scrollLeft += shift * dayWidth();
    }
  });
}

// One POST for a new Assignment - a Stack drop, a paste or a copy - then the
// usual refresh and focus, so the paths behave identically. The created
// Assignment is handed back, or null when the write failed and was reported, so
// a caller that has something to say about the new one can hold its tongue.
function postAssignment(payload) {
  var created = null;
  return api("POST", "/api/assignments", payload).then(function (assignment) {
    created = assignment;
    return refresh();
  }).then(function () {
    if (created) focusAssignment(created.id);
    return created;
  }).catch(function (err) {
    showError(err);
    render();
    return null;
  });
}

function createAssignment(project, personId, dayIdx) {
  // The extent the preview drew is the extent that lands, because both come
  // from the same rule in ./lib/timeline.mjs. Dragging a linked Project makes
  // the Assignment already linked to that Project's own work item, with the
  // Project's name copied; the store reads the link and shared baseline from
  // the Project rather than trusting a link sent here.
  var range = dropRange(dayIdx, DAYS, DROP_DAYS);
  var payload = {
    projectId: project.id,
    personId: personId,
    start: iso(addDays(rangeStart, range.start)),
    end: iso(addDays(rangeStart, range.end)),
    share: 100,
    tags: [],
    note: ""
  };
  if (hasLink(project.link)) payload.inheritProjectLink = true;
  postAssignment(payload);
}

/*
 * Duplicate an Assignment where it already is: the copy lands on the same
 * Person over the same start and end dates and carries the same Share, name,
 * tags, note and thin link, made through the one create path a drop and a paste
 * use, so the grid's refusals stand and the write is one Undo step back. The
 * tags are copied into their own list, so the copy can never share one with its
 * source; the link attaches to the existing shared baseline and keeps the
 * source's dates-assumed marker. The source is untouched, and the copy draws as
 * a second band above it, because the row stacks a person's Assignments by
 * cumulative share.
 *
 * One function, taking the Assignment, so the panel's button drives the same
 * road a later shortcut would.
 */
function copyAssignment(a) {
  var project = projectById[a.project.id];
  var person = personById[a.person.id];
  if (!project || !person) return;
  var refusal = gridCreateRefusal(person, project);
  if (refusal) {
    // The grid's own message, and nothing is created: a copy is the same
    // gesture as a drop or a paste and is refused for the same reasons.
    showError(new Error(refusal));
    return;
  }
  var payload = {
    projectId: project.id,
    personId: person.id,
    start: a.raw.start,
    end: a.raw.end,
    share: a.share,
    name: a.raw.name || "",
    tags: (a.raw.tags || []).slice(),
    note: a.raw.note || ""
  };
  var link = copiedLink(a.raw.link, a.raw.link && a.raw.link.datesAssumed === true);
  if (link) payload.link = link;
  return postAssignment(payload).then(function (created) {
    if (!created) return;
    showToast("Copied the Assignment of \"" + project.name + "\" on \"" + person.name + "\"");
  });
}

function updateAssignment(id, patch) {
  api("PATCH", "/api/assignments/" + encodeURIComponent(id), patch).then(refresh).catch(function (err) {
    showError(err);
    render();
  });
}

function archiveAssignment(id) {
  api("DELETE", "/api/assignments/" + encodeURIComponent(id)).then(refresh).catch(function (err) {
    showError(err);
    render();
  });
}

function archivePerson(id) {
  api("DELETE", "/api/people/" + encodeURIComponent(id)).then(refresh).catch(showError);
}

// Refresh from what the server wrote, then hand the store's own answer on: the
// caller needs the count to say what went with the record.
function afterDestroy(result) {
  return refresh().then(function () { return result; });
}

function destroyPerson(id) {
  return api("DELETE", "/api/people/" + encodeURIComponent(id) + "/destroy")
    .then(afterDestroy).catch(showError);
}

function destroyProject(id) {
  return api("DELETE", "/api/projects/" + encodeURIComponent(id) + "/destroy")
    .then(afterDestroy).catch(showError);
}

function destroyAssignment(id) {
  api("DELETE", "/api/assignments/" + encodeURIComponent(id) + "/destroy").then(refresh).catch(function (err) {
    showError(err);
    render();
  });
}

// Board-wide Delete with a selection: every selected Assignment (archived ones
// included) goes in one write and one Undo step, and the toast names the count
// the store answered with. The selection clears at once.
function destroySelection() {
  var ids = [];
  selectedIds.forEach(function (id) { ids.push(id); });
  if (!ids.length) return;
  clearSelection();
  api("POST", "/api/assignments/batch", { destroy: ids }).then(function (result) {
    return refresh().then(function () {
      showToast(bulkDeletionNotice(result && result.destroyed));
    });
  }).catch(function (err) {
    showError(err);
    render();
  });
}

function restorePerson(person) {
  api("PATCH", "/api/people/" + encodeURIComponent(person.id), { archived: false }).then(refresh).catch(showError);
}

function archiveProject(id) {
  api("DELETE", "/api/projects/" + encodeURIComponent(id)).then(refresh).catch(showError);
}

function restoreProject(project) {
  api("PATCH", "/api/projects/" + encodeURIComponent(project.id), { archived: false }).then(refresh).catch(showError);
}

function restoreAssignment(id) {
  api("PATCH", "/api/assignments/" + encodeURIComponent(id), { archived: false }).then(refresh).catch(showError);
}

// One step through the server's in-memory history. The server writes the
// restored plan and the screen refreshes from it, as it does after any change.
function undoPlan() {
  clearSelection();
  api("POST", "/api/undo").then(refresh).then(loadAdoState).catch(showError);
}

function redoPlan() {
  clearSelection();
  api("POST", "/api/redo").then(refresh).then(loadAdoState).catch(showError);
}

// Ctrl+Z and Ctrl+Y step the same history the buttons do. They stand down where
// the buttons do - a report, nothing to step to - and wherever a nearer control
// owns the keyboard: a text field keeps native undo, and an open panel, the
// Settings menu or a drag in flight keeps its own keys.
function onHistoryKey(e) {
  if (e.defaultPrevented) return;
  if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  var key = e.key ? e.key.toLowerCase() : "";
  if (key !== "z" && key !== "y") return;
  if (isTextEditing() || isReport) return;
  if (panel || (optionsMenu && !optionsMenu.hidden)) return;
  if (root.classList.contains("is-dragging")) return;
  var btn = key === "z" ? undoBtn : redoBtn;
  if (!btn || btn.disabled) return;
  e.preventDefault();
  if (key === "z") undoPlan(); else redoPlan();
}

function focusAssignment(id) {
  var block = tl.querySelector('[data-assignment="' + id + '"]');
  if (block) block.focus();
}

var toastTimer = null;
// The app's one toast: a refusal after a failed save, or a word about what a
// click just did. It sits where it is and is taken away after a few seconds.
function showToast(message) {
  var toast = document.getElementById("pact-toast");
  if (!toast) {
    toast = el("div", "toast");
    toast.id = "pact-toast";
    toast.setAttribute("role", "alert");
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toast.classList.remove("is-on"); }, 6000);
}

function showError(err) {
  showToast(err && err.message ? err.message : "Could not save the change.");
}

/* --- Assignment selection ------------------------------------------------- */

// Keep the selection to the blocks the grid actually draws: with Assignments
// hidden nothing can be selected, and an id no longer in the filtered view is
// dropped rather than acted on later.
function pruneSelection() {
  if (!assignmentsVisible) { selectedIds.clear(); return; }
  var shown = {};
  gridAssignments.forEach(function (a) { shown[a.id] = true; });
  var keep = [];
  selectedIds.forEach(function (id) { if (shown[id]) keep.push(id); });
  selectedIds = new Set(keep);
}

function updateSelectionSurface() {
  if (!selectionPill) return;
  var count = selectedIds.size;
  selectionPill.hidden = count === 0;
  if (selectionCount) selectionCount.textContent = count + " selected";
}

function applySelectionVisuals() {
  var nodes = tl.querySelectorAll(".blk[data-assignment]");
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i];
    var on = selectedIds.has(node.getAttribute("data-assignment"));
    node.classList.toggle("is-multi-selected", on);
    node.setAttribute("aria-pressed", on ? "true" : "false");
  }
  updateSelectionSurface();
}

function clearSelection() {
  if (selectedIds.size === 0) { updateSelectionSurface(); return; }
  selectedIds = new Set();
  applySelectionVisuals();
}

function setSelection(ids) {
  selectedIds = new Set(ids || []);
  applySelectionVisuals();
}

function toggleSelectedId(id) {
  if (!assignmentById[id]) return;
  if (selectedIds.has(id)) selectedIds.delete(id);
  else selectedIds.add(id);
  applySelectionVisuals();
}

function initSelectionSurface() {
  if (isReport || !boardEl) return;
  selectionPill = el("div", "selection-pill");
  selectionPill.id = "selection-pill";
  selectionPill.hidden = true;
  selectionPill.setAttribute("role", "status");
  selectionPill.setAttribute("aria-live", "polite");
  selectionCount = el("span", "selection-pill__count");
  var clear = el("button", "selection-pill__clear");
  clear.type = "button";
  clear.textContent = "Clear";
  clear.setAttribute("aria-label", "Clear selection");
  clear.addEventListener("click", function () { clearSelection(); });
  selectionPill.appendChild(selectionCount);
  selectionPill.appendChild(clear);
  boardEl.appendChild(selectionPill);
  updateSelectionSurface();
}

function onSelectionEscape(e) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  if (panel || (optionsMenu && !optionsMenu.hidden)) return;
  if (root.classList.contains("is-dragging")) return;
  if (selectedIds.size === 0) return;
  clearSelection();
  e.preventDefault();
}

/* --- panels -------------------------------------------------------------- */

var panel = null;
var panelTrigger = null;
var panelReturn = null;
var panelInert = [];
var selectedBlock = null;

function select(block) {
  if (selectedBlock) selectedBlock.classList.remove("is-selected");
  selectedBlock = block;
  if (block) block.classList.add("is-selected");
}

// Whether a node is actually shown and focusable: used by focus restoration and
// by the panel focus trap, so both agree on what can take focus.
function isFocusableVisible(node) {
  if (!node || !node.isConnected || node.disabled) return false;
  if (node.closest && node.closest("[hidden]")) return false;
  var cs = window.getComputedStyle(node);
  if (cs.display === "none" || cs.visibility === "hidden") return false;
  return node.getClientRects().length > 0;
}

// The stable identity of the control a panel returns focus to: a record's own
// id when the trigger is a block, row header or rail row, otherwise the
// control's id. A Settings menu item closes with the menu, so the identity it
// leaves is the Settings button that opened the menu.
function panelReturnIdentity(trigger) {
  if (!trigger || trigger.nodeType !== 1) return null;
  if (optionsMenu && optionsMenu.contains(trigger)) return { id: "options-btn" };
  var focusable = trigger.matches &&
    trigger.matches("button, a[href], input, select, textarea, [tabindex]");
  if (!focusable) return null;
  if (trigger.hasAttribute("data-assignment")) {
    return { assignment: trigger.getAttribute("data-assignment") };
  }
  if (trigger.hasAttribute("data-person")) {
    return { person: trigger.getAttribute("data-person") };
  }
  if (trigger.hasAttribute("data-project")) {
    return { project: trigger.getAttribute("data-project") };
  }
  if (trigger.id) return { id: trigger.id };
  return null;
}

function panelReturnElement(identity) {
  if (!identity) return null;
  if (identity.assignment) {
    return tl.querySelector('[data-assignment="' + identity.assignment + '"]');
  }
  if (identity.person) {
    return tl.querySelector('.rowhead[data-person="' + identity.person + '"]');
  }
  if (identity.project) {
    var rows = document.querySelectorAll(".stack__item[data-project]");
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute("data-project") === identity.project) return rows[i];
    }
    return null;
  }
  if (identity.id) return document.getElementById(identity.id);
  return null;
}

function restorePanelFocus(identity) {
  var target = panelReturnElement(identity);
  if (target && isFocusableVisible(target)) { target.focus(); return true; }
  return false;
}

// While a panel is open the page behind it is inert and hidden from assistive
// technology, so only the dialog can be reached by keyboard or screen reader.
function setPanelBackgroundInert(on) {
  if (on) {
    panelInert = [];
    Array.prototype.forEach.call(document.body.children, function (child) {
      if (child === panelLayer) return;
      if (child.tagName === "SCRIPT" || child.tagName === "NOSCRIPT") return;
      panelInert.push({
        node: child,
        inert: !!child.inert,
        ariaHidden: child.getAttribute("aria-hidden")
      });
      child.inert = true;
      child.setAttribute("aria-hidden", "true");
    });
    return;
  }
  panelInert.forEach(function (entry) {
    entry.node.inert = entry.inert;
    if (entry.ariaHidden === null) entry.node.removeAttribute("aria-hidden");
    else entry.node.setAttribute("aria-hidden", entry.ariaHidden);
  });
  panelInert = [];
}

// Every focus stop inside the open dialog, nested menus and popovers included:
// the whole panel layer is the trap's scope, not only the panel element, because
// the operations panel's row menu is a sibling of the panel inside the layer.
function panelFocusStops() {
  var nodes = panelLayer.querySelectorAll(
    'a[href], button, input, select, textarea, summary, [tabindex]');
  var stops = [];
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i];
    if (node.getAttribute("tabindex") === "-1") continue;
    if (node.type === "hidden") continue;
    if (!isFocusableVisible(node)) continue;
    stops.push(node);
  }
  return stops;
}

function onPanelTabKey(e) {
  if (!panel || e.key !== "Tab" || e.defaultPrevented) return;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  var stops = panelFocusStops();
  if (!stops.length) { e.preventDefault(); return; }
  var first = stops[0], last = stops[stops.length - 1];
  var active = document.activeElement;
  if (!active || !panelLayer.contains(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
    return;
  }
  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

function closePanel(restoreFocus) {
  if (!panel) return;
  var returnTo = panelReturn;
  var trigger = panelTrigger;
  panelLayer.hidden = true;
  panelLayer.innerHTML = "";
  adoRowMenuCloser = null;
  panel = null;
  select(null);
  setPanelBackgroundInert(false);
  panelReturn = null;
  panelTrigger = null;
  if (!restoreFocus) return;
  if (!restorePanelFocus(returnTo) && trigger && isFocusableVisible(trigger)) {
    trigger.focus();
  }
}

/*
 * Where a panel opens. Record editors stay anchored beside the trigger that
 * opened them; the settings surfaces open in the right-hand inset drawer; and
 * the Azure DevOps operations panel - opened from the bar's ADO button, not
 * from Settings - is centred over the grid below the bar. The builders state
 * their surface through a class, and this one table decides the placement;
 * operations comes before its base `panel--ado`, because the operations panel
 * carries both and must not be classified as the settings drawer. The
 * Milestones editor shares its list's class, so it replaces the list in the
 * same sheet.
 */
var PANEL_PLACEMENTS = [
  { cls: "panel--ado-ops", place: "centre" },
  { cls: "panel--sprints", place: "drawer" },
  { cls: "panel--holidays", place: "drawer" },
  { cls: "panel--tags", place: "drawer" },
  { cls: "panel--milestones", place: "drawer" },
  { cls: "panel--ado", place: "drawer" },
  { cls: "panel--planfile", place: "drawer" },
  { cls: "panel--help", place: "drawer" }
];

function panelPlacement(node) {
  for (var i = 0; i < PANEL_PLACEMENTS.length; i++) {
    if (node.classList.contains(PANEL_PLACEMENTS[i].cls)) return PANEL_PLACEMENTS[i].place;
  }
  return "anchored";
}

// `rect` anchors an anchored editor where a gesture happened (a released rubber
// band, say) while `trigger` is what focus returns to when the panel closes.
// Drawer and centred panels ignore both for placement, their classes place
// them, and focus still returns to `trigger`.
function openPanel(node, trigger, rect) {
  closePanel(false);
  panelTrigger = trigger || null;
  panelReturn = panelReturnIdentity(trigger);
  panelLayer.hidden = false;
  panelLayer.appendChild(node);
  panel = node;
  node.setAttribute("aria-modal", "true");
  var placement = panelPlacement(node);
  node.classList.toggle("panel--drawer", placement === "drawer");
  node.classList.toggle("panel--centred", placement === "centre");
  setPanelBackgroundInert(true);
  var close = node.querySelector(".panel__close");
  if (close) close.focus();

  if (placement === "anchored") {
    var r = rect || (trigger ? trigger.getBoundingClientRect() : { right: 8, top: 8 });
    var pw = node.offsetWidth, ph = node.offsetHeight;
    var left = r.right + 8;
    var top = r.top;
    if (left + pw > window.innerWidth - 8) left = Math.max(8, r.left - pw - 8);
    if (top + ph > window.innerHeight - 8) top = Math.max(8, window.innerHeight - ph - 8);
    node.style.left = left + "px";
    node.style.top = top + "px";
  }
}

var panelShellSeq = 0;

function panelShell(title, sub) {
  var node = el("div", "panel");
  node.setAttribute("role", "dialog");
  node.setAttribute("aria-label", title);
  var close = el("button", "panel__close");
  close.type = "button";
  close.setAttribute("data-close", "");
  close.setAttribute("aria-label", "Close");
  close.textContent = "\u00d7";
  close.addEventListener("click", function () { closePanel(true); });
  node.appendChild(close);
  var h = el("h2", "panel__title");
  h.textContent = title;
  node.appendChild(h);
  if (sub) {
    var s = el("p", "panel__sub");
    s.id = "panel-sub-" + (++panelShellSeq);
    s.textContent = sub;
    node.appendChild(s);
    node.setAttribute("aria-describedby", s.id);
  }
  return node;
}

function field(term, valueNode) {
  var row = el("div", "field");
  var dt = el("dt");
  dt.textContent = term;
  var dd = el("dd");
  if (typeof valueNode === "string") dd.textContent = valueNode;
  else dd.appendChild(valueNode);
  row.appendChild(dt);
  row.appendChild(dd);
  return row;
}

// A form row: the label that names the control and the control itself, laid out
// by the stylesheet's label column. The label is programmatic - aria-labelledby
// on the control - and a row whose label explains itself adds that explanation
// as aria-describedby, while keeping the native title for hover.
var formRowSeq = 0;

function fieldTargets(control) {
  if (!control || control.nodeType !== 1) return [];
  var tag = control.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return [control];
  var role = control.getAttribute("role");
  if (role === "spinbutton" || role === "combobox") return [control];
  var found = control.querySelector(
    "input:not([type='hidden']):not([type='checkbox']):not([type='radio']), " +
    "select, textarea, [role='spinbutton'], [role='combobox']");
  return found ? [found] : [];
}

function formRow(label, control, tip) {
  var row = el("div", "form__row");
  var seq = ++formRowSeq;
  var labelId = "form-label-" + seq;
  var span = el("span");
  span.id = labelId;
  span.textContent = label;
  if (tip) span.setAttribute("title", tip);
  row.appendChild(span);
  row.appendChild(control);
  var descId = null;
  if (tip) {
    var desc = el("span", "sr-only");
    desc.id = "form-desc-" + seq;
    desc.textContent = tip;
    row.appendChild(desc);
    descId = desc.id;
  }
  var targets = fieldTargets(control);
  if (targets.length) {
    targets.forEach(function (target) {
      target.setAttribute("aria-labelledby", labelId);
      if (descId) {
        var existing = target.getAttribute("aria-describedby");
        target.setAttribute("aria-describedby", existing ? existing + " " + descId : descId);
      }
    });
  } else if (control && control.nodeType === 1 && control.querySelector &&
      control.querySelector("button, a, input, select, textarea, [tabindex]")) {
    if (!control.getAttribute("role")) control.setAttribute("role", "group");
    control.setAttribute("aria-labelledby", labelId);
    if (descId) control.setAttribute("aria-describedby", descId);
  }
  return row;
}

function input(value) {
  var i = document.createElement("input");
  i.type = "text";
  i.value = value || "";
  return i;
}

// A calendar-date field, used by the Sprints panel.
function dateField(value, label) {
  var i = document.createElement("input");
  i.type = "date";
  i.value = value || "";
  i.setAttribute("placeholder", "YYYY-MM-DD");
  if (label) i.setAttribute("aria-label", label);
  return i;
}

// A whole-number field bounded to the sprint length range.
function numberField(value, label) {
  var i = document.createElement("input");
  i.type = "number";
  i.min = String(SPRINT_LENGTH_MIN);
  i.max = String(SPRINT_LENGTH_MAX);
  i.step = "1";
  i.value = String(value);
  if (label) i.setAttribute("aria-label", label);
  return i;
}

function textarea(value) {
  var t = document.createElement("textarea");
  t.value = value || "";
  return t;
}

// A checkbox, used by the Project panel's Absence mark. The row's own label
// names it; the aria-label carries the same word to the control.
function checkbox(value, label) {
  var box = document.createElement("input");
  box.type = "checkbox";
  box.checked = !!value;
  if (label) box.setAttribute("aria-label", label);
  return { node: box, value: function () { return box.checked; } };
}

function button(cls, label, handler) {
  var b = el("button", cls);
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", handler);
  return b;
}

// A footer action whose visible word is short so a footer's group fits one row.
// The full wording travels in the accessible name and the tooltip, because the
// word alone loses which record the button acts on once the dialog's title is
// out of earshot.
function namedButton(cls, label, full, handler) {
  var b = button(cls, label, handler);
  b.setAttribute("aria-label", full);
  b.setAttribute("title", full);
  return b;
}

// The message a panel shows when a save is refused. It sits in the panel, so
// the panel keeps working and the value being saved is not lost.
function errorLine(node) {
  var p = el("p", "form__error");
  p.setAttribute("role", "alert");
  p.hidden = true;
  node.appendChild(p);
  return {
    set: function (message) { p.textContent = message; p.hidden = false; },
    clear: function () { p.textContent = ""; p.hidden = true; }
  };
}

function saveButton(label, onClick) {
  var b = button("btn-primary", label, onClick);
  b.setAttribute("data-save", "");
  return b;
}

// Send one panel's change. A refused save keeps the panel open with the
// message in it; a save that lands redraws the plan and closes the panel.
function submitPanel(node, error, request, done) {
  error.clear();
  var control = node.querySelector("[data-save]");
  if (control) control.disabled = true;
  // The refresh redraws the grid and closes the panel before this promise
  // settles, so the stable identity is kept here and focus is put back on the
  // redrawn record or control once the write has landed.
  var returnTo = panelReturn;
  return request().then(function (result) {
    return refresh().then(function () {
      if (panel === node) closePanel(true);
      else restorePanelFocus(returnTo);
      if (done) done(result);
    });
  }).catch(function (err) {
    if (control) control.disabled = false;
    error.set(err && err.message ? err.message : "Could not save the change.");
  });
}

// A whole-10% value with minus and plus buttons and the arrow keys: one control
// serves a Person's Availability and an Assignment's Share, so the two read and
// behave alike, down to the disabled button at either end of the range.
function stepperControl(opts) {
  var wrap = el("span", "stepper");
  // Opening a panel keeps the stored value exactly as it is - a value stored
  // under an earlier Step is not snapped merely by being read. Only a press or
  // arrow key steps and snaps it.
  var raw = Number(opts.value);
  var current = Number.isFinite(raw) ? raw : opts.clamp(opts.value);

  var down = el("button", "stepper__btn");
  down.type = "button";
  down.textContent = "\u2212";
  down.setAttribute("aria-label", "One step less");

  var out = el("span", "stepper__value");
  out.setAttribute("role", "spinbutton");
  out.setAttribute("tabindex", "0");
  out.setAttribute("aria-label", opts.label);
  out.setAttribute("aria-valuemin", String(opts.min));
  out.setAttribute("aria-valuemax", String(opts.max));

  var up = el("button", "stepper__btn");
  up.type = "button";
  up.textContent = "+";
  up.setAttribute("aria-label", "One step more");

  function show() {
    out.textContent = current + "%";
    out.setAttribute("aria-valuenow", String(current));
    down.disabled = current <= opts.min;
    up.disabled = current >= opts.max;
  }
  function move(delta) { current = opts.step(current, delta); show(); }

  down.addEventListener("click", function () { move(-1); });
  up.addEventListener("click", function () { move(1); });
  out.addEventListener("keydown", function (e) {
    if (e.key === "ArrowUp" || e.key === "ArrowRight") { move(1); e.preventDefault(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") { move(-1); e.preventDefault(); }
    else if (e.key === "Home") { current = opts.min; show(); e.preventDefault(); }
    else if (e.key === "End") { current = opts.max; show(); e.preventDefault(); }
  });

  show();
  wrap.appendChild(down);
  wrap.appendChild(out);
  wrap.appendChild(up);
  return { node: wrap, value: function () { return current; } };
}

// A Person's Availability, stepped by the plan's own step. The floor is one
// step, so a 10% step floors at 10% exactly as before.
function availabilityControl(value) {
  return stepperControl({
    value: value,
    label: "Availability, in steps of " + planStep + " per cent",
    min: planStep,
    max: STEP_MAX,
    clamp: function (v) { return clampAvailability(v, planStep); },
    step: function (v, delta) { return stepAvailability(v, delta, planStep); }
  });
}

// An Assignment's Share, in the same step as Availability and set by the same
// control, so stepping and an edge drag can never disagree.
function shareControl(value) {
  return stepperControl({
    value: value,
    label: "Allocation, in steps of " + planStep + " per cent",
    min: planStep,
    max: STEP_MAX,
    clamp: function (v) { return clampShare(v, planStep); },
    step: function (v, delta) { return stepShare(v, delta, planStep); }
  });
}

var tickMenuSeq = 0;

/*
 * The app's one tick list: a field on the row, a list that opens under it, rows
 * that tick, Space to tick a row, Enter to take the ticks and close, Escape to
 * close and leave them as they were. Two controls are this interaction over
 * different vocabularies - a tag field, which offers the plan's own tags, and a
 * mapping list, which offers the work-item types an ADO instance ranks - so the
 * list, its rows and every key are built once here and each control supplies
 * its own field.
 *
 * `typed` is the one difference between them: a tag field takes a new tag in
 * its input, so what it holds may be something the vocabulary does not name,
 * while a mapping list is closed to the vocabulary it was given - the types
 * belong to the instance and a reader cannot invent one. A typed field also
 * commits as it always did, a comma or leaving the field making a tag of the
 * text, while an untyped one commits only on Enter or its own commit row,
 * because a mis-click on a list of ten has to cost nothing.
 *
 * The caller supplies the field as `{ node, control, paint }`: `node` is put in
 * the wrap, `control` takes the keys and the focus, and `paint` redraws it from
 * what the control now holds. Everything else is this function's:
 *
 *   suggest()   the vocabulary the open list offers
 *   carried()   values not offered back, for a field that adds what it holds
 *   seeded()    the values ticked when the list opens; none for a field that
 *               adds, the whole choice for one that replaces it
 *   commitText(n)  the commit row's words for n ticks, where no words is no row
 *   empty()     the words a list with nothing to offer says, if any
 *   apply(values)   what the field holds after a commit
 */
function tickPicker(spec) {
  var typed = !!spec.typed;
  // The ticks belong to the open list rather than to the query, so a narrowing
  // keeps them and one commit takes them all.
  var ticks = [];
  var shown = [];      // the values the list shows, in row order
  var rowIndex = -1;   // the highlighted row, -1 for none
  var watching = false;
  var control = spec.field.control;

  var wrap = el("div", typed ? "tags" : "choose");
  var menu = el("div", "filter__suggest pick__menu");
  menu.id = "pick-menu-" + (++tickMenuSeq);
  menu.hidden = true;
  var list = el("div", "pick__list");
  list.id = menu.id + "-list";
  list.setAttribute("role", "listbox");
  menu.appendChild(list);
  // While a row is ticked the list ends with the one row a pointer commits
  // through, so ticking several is not a keyboard-only road.
  var commitRow = el("button", "filter__hit pick__commit");
  commitRow.type = "button";
  commitRow.hidden = true;
  menu.appendChild(commitRow);

  control.setAttribute("role", "combobox");
  control.setAttribute("aria-expanded", "false");
  control.setAttribute("aria-controls", list.id);
  control.setAttribute("aria-label", spec.label);
  if (typed) {
    control.placeholder = spec.placeholder;
    control.setAttribute("aria-autocomplete", "list");
  } else {
    // A field with nothing to type: the button is the field, and the list is
    // the only thing it has to offer.
    control.type = "button";
    control.setAttribute("aria-haspopup", "listbox");
  }

  // The list is fixed, so a panel that scrolls under it has to carry it along.
  function place() {
    // The field is a chip row's width, not the Filter's, so the list hangs
    // from the field's left edge rather than being centred on it.
    if (!menu.hidden) placePopover(menu, control, "left");
  }

  function watch(on) {
    if (on === watching) return;
    watching = on;
    if (on) document.addEventListener("scroll", place, true);
    else document.removeEventListener("scroll", place, true);
  }

  function highlight() {
    var rows = list.querySelectorAll("button");
    for (var i = 0; i < rows.length; i++) {
      rows[i].classList.toggle("is-sel", i === rowIndex);
    }
    var active = rows[rowIndex];
    if (active) {
      control.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView({ block: "nearest" });
    } else {
      control.removeAttribute("aria-activedescendant");
    }
  }

  function close() {
    ticks = [];
    shown = [];
    rowIndex = -1;
    menu.hidden = true;
    list.innerHTML = "";
    commitRow.hidden = true;
    control.setAttribute("aria-expanded", "false");
    control.removeAttribute("aria-activedescendant");
    watch(false);
  }

  // The commit row's words are its visibility: a field that can commit nothing
  // has no row to do it through, and one that can choose none says so.
  function updateCommitRow() {
    commitRow.textContent = spec.commitText(ticks.length);
    commitRow.hidden = commitRow.textContent === "";
  }

  function draw() {
    // The ticks are the open list's, so they are seeded where the list opens -
    // from the field's own choice - and kept while it stays open.
    if (menu.hidden) ticks = (spec.seeded ? spec.seeded() : []).slice();
    shown = offeredTags(spec.suggest(), spec.carried ? spec.carried() : [],
      typed ? control.value : "");
    list.innerHTML = "";
    shown.forEach(function (value, i) {
      var ticked = ticks.indexOf(value) !== -1;
      var row = el("button", "filter__hit");
      row.type = "button";
      row.id = menu.id + "-row-" + i;
      row.setAttribute("role", "option");
      // The row's announced state is its tick, not the highlight: the
      // highlight is where the keyboard is, the tick is what will be taken.
      row.setAttribute("aria-selected", ticked ? "true" : "false");
      if (ticked) row.classList.add("is-ticked");
      var mark = el("span", "pick__tick");
      mark.textContent = "\u2713";
      mark.setAttribute("aria-hidden", "true");
      var val = el("span", "filter__val");
      val.textContent = value;
      row.appendChild(mark);
      row.appendChild(val);
      // Keep the field focused so the click lands and the list stays put.
      row.addEventListener("mousedown", function (e) { e.preventDefault(); });
      row.addEventListener("click", function () { tickRow(value); });
      list.appendChild(row);
    });
    var note = shown.length === 0 && spec.empty ? spec.empty() : "";
    if (note) {
      var waiting = el("p", "choose__empty");
      waiting.textContent = note;
      list.appendChild(waiting);
    }
    var open = shown.length > 0 || ticks.length > 0 || note !== "";
    menu.hidden = !open;
    control.setAttribute("aria-expanded", open ? "true" : "false");
    if (!open) {
      rowIndex = -1;
      control.removeAttribute("aria-activedescendant");
      watch(false);
      return;
    }
    // The highlight lands on the first row of every redraw - an opened list and
    // a narrowing alike - so one Space ticks the obvious choice, and it stays
    // inside the rows on show: a narrowing that leaves nothing leaves no
    // highlight rather than a stale one.
    rowIndex = shown.length ? 0 : -1;
    updateCommitRow();
    watch(true);
    place();
    highlight();
  }

  function tickRow(value) {
    ticks = tickToggled(ticks, value);
    var ticked = ticks.indexOf(value) !== -1;
    var rows = list.querySelectorAll("button");
    for (var i = 0; i < rows.length; i++) {
      if (shown[i] !== value) continue;
      rows[i].classList.toggle("is-ticked", ticked);
      rows[i].setAttribute("aria-selected", ticked ? "true" : "false");
    }
    updateCommitRow();
  }

  // Taking the ticks a key or a row chose, in one step: the field's own half
  // decides what holding them means - a tag field adds them, a mapping list
  // becomes them - and the list closes on the same step whatever it decided.
  function commit(values) {
    spec.apply((values || []).slice());
    if (typed) control.value = "";
    spec.field.paint();
    close();
  }

  function commitTicks() { commit(ticks); }

  // The typed text is committed as it always was, so free text is never lost to
  // the list: a comma, or leaving the field, makes a new tag of it.
  function commitTyped() {
    if (String(control.value).trim() === "") { control.value = ""; close(); return; }
    commit([control.value]);
  }

  commitRow.addEventListener("mousedown", function (e) { e.preventDefault(); });
  commitRow.addEventListener("click", commitTicks);

  if (typed) control.addEventListener("input", draw);
  // A field with nothing to type opens on the press that lands on it, and a
  // second press closes it and takes nothing - as Escape does.
  else control.addEventListener("click", function () {
    if (menu.hidden) draw();
    else close();
  });

  control.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (menu.hidden) {
        // The list opens where the field was left, with its first row in reach.
        draw();
      } else if (shown.length) {
        rowIndex = e.key === "ArrowDown"
          ? Math.min(rowIndex + 1, shown.length - 1)
          : Math.max(rowIndex - 1, 0);
        highlight();
      }
      return;
    }
    if (e.key === " ") {
      // A space ticks the highlighted row. In a typed field with nothing
      // highlighted it is a space in the tag being typed, so multi-word free
      // text still reads; an untyped field opens instead, as a list does.
      if (menu.hidden && !typed) {
        e.preventDefault();
        draw();
        return;
      }
      if (!menu.hidden && rowIndex >= 0 && shown[rowIndex]) {
        e.preventDefault();
        tickRow(shown[rowIndex]);
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (!typed) {
        // A list that replaces its choice takes the ticks whole; from closed it
        // opens first, so Enter reaches the rows before it commits anything.
        if (menu.hidden) { draw(); return; }
        commitTicks();
        return;
      }
      var add = enterTags(control.value, ticks, shown, rowIndex);
      if (add.length) commit(add);
      else { control.value = ""; close(); }
      return;
    }
    if (e.key === "," && typed) { e.preventDefault(); commitTyped(); return; }
    if (e.key === "Escape") {
      // The list closes and takes nothing: only then does Escape reach the
      // panel.
      if (!menu.hidden) {
        e.preventDefault();
        e.stopPropagation();
        if (typed) control.value = "";
        close();
      }
      return;
    }
    if (e.key === "Tab") { close(); return; }
    if (e.key === "Backspace" && typed && control.value === "" && spec.emptyBackspace) {
      spec.emptyBackspace();
    }
  });
  // A click on a row or on the commit row keeps the focus, so a blur is a click
  // away: a typed field commits its text as it always did, and an untyped one
  // closes and takes nothing.
  control.addEventListener("blur", function () {
    if (typed) commitTyped();
    else close();
  });

  wrap.appendChild(spec.field.node);
  wrap.appendChild(menu);
  spec.field.paint();

  return {
    node: wrap,
    focus: function () { control.focus(); }
  };
}

// The tag field: chips, an input that takes a new tag, and the tick list it
// opens. The list is `tickPicker`'s, shared with the ADO mapping's two lists;
// this is the tag field's own half - the chips, the typed text, and adding to
// them rather than replacing them. It narrows as you type with its first row
// already highlighted, the arrow keys move the highlight, Space ticks a row and
// Enter takes the highlighted row or, while rows are ticked, adds every ticked
// tag at once - so one narrowing serves several picks, and the plan's
// vocabulary can be taken more than a tag at a time.
// `onChange`, when given, is called with the new list after a chip is added or
// removed, so a list that saves itself needs no Save button of its own.
function tagEditor(initial, suggest, onChange) {
  var tags = (initial || []).slice();

  var chips = el("span", "chips");
  var input = document.createElement("input");
  input.type = "text";
  input.className = "tags__input";

  // The input sits in the chip row once and never moves again, so rebuilding
  // the chips around it cannot drop its focus.
  chips.appendChild(input);

  // The chip being renamed, and the one input that rename is typed in. Both are
  // null while no chip is open, and like the add input the edit input stays
  // where it is while a redraw runs, so the caret it carries is never dropped.
  var editing = null;
  var editInput = null;

  function buttonFor(tag) {
    var found = null;
    Array.prototype.slice.call(chips.querySelectorAll(".chip__text")).forEach(function (button) {
      if (found === null && button.dataset.tag === tag) found = button;
    });
    return found;
  }

  // Clicking a chip's text renames that tag in place: the text becomes an input
  // holding the whole stored tag, selected so typing replaces it and a click
  // puts the caret where it landed. Enter commits and Escape or a blur cancels;
  // the × beside it still removes, and the picker still adds.
  function beginEdit(tag, chip, textButton) {
    if (editing !== null) return;
    var mine = document.createElement("input");
    mine.type = "text";
    mine.className = "chip__edit";
    mine.value = tag;
    mine.size = Math.max(4, tag.length);
    mine.setAttribute("aria-label", "Edit tag " + tag);
    editing = tag;
    editInput = mine;

    // The commit runs exactly the rules typing runs - the text as stored and
    // trimmed, added to the list the old tag was removed from - so a variant
    // differing only by case is the same tag and the list stays sorted. Empty
    // text cancels rather than removing: the × is the control that removes.
    function finish(commit, refocus) {
      if (editInput !== mine) return;
      var next = String(mine.value).trim();
      editing = null;
      editInput = null;
      if (commit && next !== "") {
        tags = renamedTags(tags, tag, next);
        if (onChange) onChange(tags.slice());
      }
      render();
      if (commit) input.focus();
      else if (refocus) {
        var again = buttonFor(tag);
        if (again) again.focus();
        else input.focus();
      }
    }

    mine.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        finish(true, false);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false, true);
      }
    });
    // A blur is a cancel, and leaves the focus where the pointer put it.
    mine.addEventListener("blur", function () { finish(false, false); });

    chip.replaceChild(mine, textButton);
    mine.focus();
    mine.select();
  }

  function render() {
    // The chips are rebuilt around the input, which never leaves the DOM:
    // re-appending a focused element drops its focus, so a run of tags can be
    // typed without the mouse, and removing a chip keeps the caret in place.
    // The chip being renamed is left exactly where it is for the same reason.
    Array.prototype.slice.call(chips.querySelectorAll(".chip")).forEach(function (chip) {
      if (editInput !== null && chip.contains(editInput)) return;
      chip.remove();
    });
    tags.forEach(function (tag) {
      if (editing === tag && editInput !== null) return;
      var chip = el("span", "chip");
      // A chip reads the tag as it is stored, weight and all: this is the field
      // that holds `api:Lunar:50`, so that is what it shows. The report's Tags
      // by person cells are where a weight is read as a percentage.
      var text = el("button", "chip__text");
      text.type = "button";
      text.textContent = tag;
      text.dataset.tag = tag;
      text.setAttribute("aria-label", "Edit tag " + tag);
      text.addEventListener("click", function () { beginEdit(tag, chip, text); });
      var remove = el("button", "chip__remove");
      remove.type = "button";
      remove.textContent = "\u00d7";
      remove.setAttribute("aria-label", "Remove tag " + tag);
      remove.addEventListener("click", function () {
        tags = withoutTag(tags, tag);
        render();
        input.focus();
        if (onChange) onChange(tags.slice());
      });
      chip.appendChild(text);
      chip.appendChild(remove);
      chips.insertBefore(chip, input);
    });
  }

  var picker = tickPicker({
    typed: true,
    label: "Add a tag",
    placeholder: "Add a tag",
    field: { node: chips, control: input, paint: render },
    suggest: suggest,
    // A tag added as a chip during this edit is not offered back, and the
    // chips are the field's own list of what it holds.
    carried: function () { return tags; },
    // Tags are added, never chosen in place: the list opens with nothing
    // ticked and a commit adds what it holds.
    seeded: function () { return []; },
    // Nothing ticked is nothing to add, so there is no row to add it through.
    commitText: function (count) { return count === 0 ? "" : commitLabel(count); },
    apply: function (values) {
      tags = committedTags(tags, "", values);
      if (onChange) onChange(tags.slice());
    },
    // Backspace in an empty input drops the last chip, as it always has.
    emptyBackspace: function () {
      if (tags.length === 0) return;
      tags = tags.slice(0, -1);
      render();
    }
  });

  return {
    node: picker.node,
    tags: function () { return tags.slice(); },
    // Re-read the suggestions, for when the Project a tag list is drawn from
    // changes underneath it.
    refresh: render,
    focus: function () { input.focus(); }
  };
}

var suggestListSeq = 0;

// A plain text input with a datalist of suggestions, for a single-valued free
// text field. One value reads and behaves like Name, unlike the tag editor.
function suggestedInput(value, suggest) {
  var i = input(value);
  var listId = "suggest-" + (++suggestListSeq);
  i.setAttribute("list", listId);
  var datalist = document.createElement("datalist");
  datalist.id = listId;
  suggest().forEach(function (text) {
    var option = document.createElement("option");
    option.value = text;
    datalist.appendChild(option);
  });
  var wrap = el("div", "suggest");
  wrap.appendChild(i);
  wrap.appendChild(datalist);
  return { node: wrap, input: i };
}

// The palette picker: the ten slots, exactly one pressed. One control serves
// the Project and Milestone forms, so both offer the same colours and the same
// way of choosing one.
//
// An absence carries no palette colour: its block draws the calendar grey by
// the flag alone. While Absence is ticked the picker therefore shows no slot
// pressed and offers no choice - every swatch is disabled and greyed, and a
// grey chip stands where the chosen colour is read. `value()` still returns the
// slot the picker holds, so saving an absence keeps the stored colour and
// unticking Absence brings that swatch back as the choice.
function colourPicker(initial) {
  var slot = Number.isInteger(initial) ? initial : 0;
  var wrap = el("span", "swatches");
  var buttons = [];
  var grey = el("span", "swatch swatch--absence");
  grey.style.setProperty("--pick", ABSENCE_FILL);
  grey.setAttribute("aria-hidden", "true");
  grey.hidden = true;
  wrap.appendChild(grey);
  function showSlot(absenceOn) {
    buttons.forEach(function (b) {
      b.setAttribute("aria-pressed", !absenceOn && Number(b.dataset.slot) === slot ? "true" : "false");
    });
  }
  for (var i = 0; i < SLOT_COUNT; i++) {
    var sw = el("button", "swatch");
    sw.type = "button";
    sw.style.setProperty("--pick", "var(--proj-" + i + ")");
    sw.setAttribute("aria-label", "Colour " + (i + 1));
    sw.setAttribute("aria-pressed", i === slot ? "true" : "false");
    sw.dataset.slot = String(i);
    sw.addEventListener("click", function () {
      if (wrap.classList.contains("is-disabled")) return;
      slot = Number(this.dataset.slot);
      showSlot(false);
    });
    wrap.appendChild(sw);
    buttons.push(sw);
  }
  function setAbsence(on) {
    var off = on === true;
    wrap.classList.toggle("is-disabled", off);
    grey.hidden = !off;
    buttons.forEach(function (b) { b.disabled = off; });
    showSlot(off);
  }
  return {
    node: wrap,
    value: function () { return slot; },
    setAbsence: setAbsence
  };
}

function openPersonPanel(person, trigger) {
  var editing = !!person;
  // A Person's email's explanation, on hover: it is one field with one job, and
  // saying so on screen would be a sentence in every Person's way.
  var PERSON_EMAIL_TIP = "The email an Azure DevOps work item is assigned to, which is what an import " +
    "matches this Person by. Optional: a Person without one is never matched to imported work.";
  var node = panelShell(editing ? "Person" : "Add person",
    editing ? null : "Availability is set in steps of " + planStep + "%.");
  // This dialog's footer holds Copy, Archive, Delete and Save, and the same
  // panel draws a Person's record beside a Project's and an Assignment's, so it
  // takes the edit dialogs' width: the one that keeps a linked record's fifth
  // press, Unlink, on the same row as Save.
  node.classList.add("panel--edit");
  var form = el("form", "form");

  var nameInput = input(editing ? person.name : "");
  form.appendChild(formRow("Name", nameInput));

  // A Person's email is how an Azure DevOps work item finds this row: the
  // import matches AssignedTo's uniqueName against it, and nothing else. It is
  // typed here by hand, like Location, and is not sent anywhere by itself.
  var emailInput = input(editing ? person.email : "");
  emailInput.id = "person-email";
  emailInput.type = "email";
  emailInput.spellcheck = false;
  form.appendChild(formRow("Email", emailInput, PERSON_EMAIL_TIP));

  // A Person's Location is one free-text place, suggested from the Locations
  // already used on other People and the Locations the holidays configure.
  var location = suggestedInput(editing ? person.location : "", function () {
    return suggestPersonLocations(data.people, editing ? person.id : null, holidayLocations(data.holidays));
  });
  form.appendChild(formRow("Location", location.node));

  // A Person's optional Daily rate: a positive whole number of the plan's
  // Currency per working day, or blank for no rate at all. It sits between
  // Location and Availability, with the currency code beside the compact field.
  var rateWrap = el("span", "rate-field");
  var rateInput = document.createElement("input");
  rateInput.type = "number";
  rateInput.id = "person-daily-rate";
  rateInput.min = "1";
  rateInput.max = "9999";
  rateInput.step = "1";
  rateInput.inputMode = "numeric";
  rateInput.setAttribute("maxlength", "4");
  rateInput.setAttribute("aria-label", "Daily rate in " + planCurrency);
  rateInput.setAttribute("placeholder", "-");
  var currentRate = editing ? normalizeDailyRate(person.dailyRate) : null;
  rateInput.value = currentRate === null ? "" : String(currentRate);
  rateInput.title = "Positive whole number up to 4 digits per day in " + planCurrency +
    ". Leave empty for no rate; an unrated Person carries no cost.";
  var rateSuffix = el("span", "rate-field__suffix");
  rateSuffix.textContent = planCurrency;
  rateSuffix.setAttribute("aria-hidden", "true");
  rateWrap.appendChild(rateInput);
  rateWrap.appendChild(rateSuffix);
  form.appendChild(formRow("Daily rate", rateWrap,
    "Positive whole number up to 4 digits per day. Leave empty for No rate; an unrated Person carries no cost."));

  var availability = availabilityControl(editing ? person.availability : STEP_MAX);
  form.appendChild(formRow("Availability", availability.node));

  // Person tags are offered from other People; Assignment tags are a separate
  // vocabulary and are never suggested here.
  var tags = tagEditor(editing ? person.tags : [], function () {
    return suggestPersonTags(data.people, editing ? person.id : null);
  });
  form.appendChild(formRow("Tags", tags.node));

  var noteInput = input(editing ? person.note : "");
  form.appendChild(formRow("Note", noteInput));

  node.appendChild(form);
  var error = errorLine(node);

  var foot = el("div", "panel__foot");
  // The ordinary actions move as one group: at this dialog's width they and
  // Save share one row, and a window too narrow for that wraps the whole group
  // clear of Save rather than splitting it around it.
  var actions = el("div", "panel__actions");
  if (editing) {
    // Copying destroys nothing, so it carries the ordinary style, not the two
    // danger buttons' - and it is offered on an archived Person too, where
    // copying one as a new Person is still a create rather than a restore.
    actions.appendChild(namedButton("btn-ghost", "Copy", "Copy person", function () {
      closePanel(false);
      copyPerson(person);
    }));
  }
  if (editing && !person.archived) {
    var archive = namedButton("btn-danger", "Archive", "Archive person", function () {
      closePanel(false);
      archivePerson(person.id);
    });
    actions.appendChild(archive);
    var remove = namedButton("btn-danger", "Delete", "Delete person", function () {
      closePanel(false);
      destroyPerson(person.id);
    });
    actions.appendChild(remove);
  }
  // A new Person has nothing to copy, archive or delete, so no empty group is
  // left in the footer: its one button is the whole of it.
  if (actions.childElementCount) foot.appendChild(actions);
  var spacer = el("span", "panel__spacer");
  foot.appendChild(spacer);
  var save = saveButton(editing ? "Save" : "Add person", function () {
    var name = nameInput.value.trim();
    if (!name) { error.set("A person needs a name."); nameInput.focus(); return; }
    var rawRate = rateInput.value.trim();
    var dailyRate = null;
    if (rawRate !== "") {
      if (!/^\d+$/.test(rawRate)) {
        error.set(dailyRateRefusal(NaN));
        rateInput.focus();
        return;
      }
      dailyRate = Number(rawRate);
      var refusal = dailyRateRefusal(dailyRate);
      if (refusal) { error.set(refusal); rateInput.focus(); return; }
    }
    var body = {
      name: name,
      email: emailInput.value.trim(),
      location: location.input.value,
      dailyRate: dailyRate,
      availability: availability.value(),
      tags: tags.tags(),
      note: noteInput.value
    };
    submitPanel(node, error, function () {
      return editing
        ? api("PATCH", "/api/people/" + encodeURIComponent(person.id), body)
        : api("POST", "/api/people", body);
    });
  });
  foot.appendChild(save);
  node.appendChild(foot);

  form.addEventListener("submit", function (e) { e.preventDefault(); save.click(); });

  openPanel(node, trigger);
  if (!editing) nameInput.focus();
}

/*
 * Copy a Person at once, with no form in between: the new Person carries the
 * source's Location, Availability, Person tags and note, takes the name the rule
 * offers so it is never one a live Person already holds, and starts with no
 * Assignments of their own - their work is their own, so a copy is an empty row.
 * The write is the ordinary create, so it is one Undo step back like any other.
 *
 * One function, taking the Person, so a keyboard shortcut can drive the same
 * road the button does.
 */
function copyPerson(person) {
  var live = data.people.filter(function (p) { return !p.archived; })
    .map(function (p) { return p.name; });
  var name = copyName(person.name, live);
  // The email is not copied: it is what an ADO work item matches a Person by,
  // and two People carrying one email would make every import of that person's
  // work ambiguous. A copy is somebody else, and gets their own. The Daily rate
  // is part of the Person's own terms, so a copy carries it.
  var body = {
    name: name,
    location: person.location,
    availability: person.availability,
    tags: person.tags,
    note: person.note
  };
  var rate = normalizeDailyRate(person.dailyRate);
  if (rate !== null) body.dailyRate = rate;
  return api("POST", "/api/people", body).then(refresh).then(function () {
    showToast("Copied \"" + person.name + "\" as \"" + name + "\"");
  }).catch(showError);
}

/*
 * The work item's id as a link to the item's own page, opening in a new tab.
 * It is built here and nowhere else, so the dialogs' ADO row and the operations
 * panel's list cannot disagree about a URL: the address is the mapping's, never
 * the link's, and a plan with no mapping gets no anchor at all rather than an
 * invented address.
 */
function adoLinkAnchor(link, sharedCount) {
  var row = linkRow(link, adoState && adoState.mapping, sharedCount);
  var anchor = el("a", "ado__link__item");
  anchor.href = row.href;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  anchor.textContent = row.text;
  return anchor;
}

/*
 * The work item's type and its id, the id a link - the one shape both the
 * dialogs' ADO row and the operations panel's list draw. The type is plain text
 * and the id is the link, so the word that says which kind of thing this is
 * never looks like the thing to press; a record with nothing behind it reads
 * `not linked` in the quiet ink, because that is information rather than an
 * error.
 */
function adoItemNode(link, sharedCount) {
  var row = linkRow(link, adoState && adoState.mapping, sharedCount);
  var node = el("span", "ado__link");
  node.setAttribute("title", row.title);
  if (!row.linked) {
    node.textContent = row.text;
    node.classList.add("ado__link--none");
    return node;
  }
  if (row.type) node.appendChild(document.createTextNode(row.type + " "));
  node.appendChild(adoLinkAnchor(link, sharedCount));
  return node;
}

/*
 * The ADO row a Project's and an Assignment's panel both draw, from the one rule
 * in public/lib/ado.mjs: the work item's type and its id, with the id a link to
 * the item's own page opening in a new tab so reading the plan is not
 * interrupted - or the words `not linked` when there is nothing behind the
 * record. The rule also holds the hover title, which carries what the row used
 * to spell out - the type, the revision both sides last agreed and the assumed
 * marker - beside the sentence saying the row is read-only. A record with no
 * link and a plan with no mapping both read `not linked`: no address is ever
 * invented for one.
 *
 * The row is that line of text and nothing else: it is what the row is for,
 * reading which work item a record is, and it carries no press of its own. The
 * one press that acts on a link - `Unlink` - is a plan change on the record and
 * sits in the record's footer with the record's other presses.
 */
function adoLinkRow(link, id, options) {
  var opts = options || {};
  var node = adoItemNode(link, opts.shared);
  var control = node;
  var tip = node.getAttribute("title");
  if (opts.linkable) {
    // A live, unlinked Assignment: `not linked` gets one `Link...` press that
    // opens the same work-item field the operations panel's import uses, plus
    // its `Link` press. Enter submits and Escape closes the field.
    control = el("div", "ado__linkwrap");
    control.id = id;
    var base = el("span", "ado__linkwrapbase");
    base.appendChild(node);
    var open = button("btn-ghost ado__linklink", "Link...", function () { openField(); });
    open.id = "assignment-ado-link-open";
    open.setAttribute("aria-label", "Link Assignment to a work item");
    open.setAttribute("title", LINK_TIP);
    base.appendChild(open);
    var editor = el("div", "ado__import-row ado__linkfield");
    editor.hidden = true;
    var field = document.createElement("input");
    field.type = "text";
    field.id = "assignment-ado-link-input";
    field.spellcheck = false;
    field.setAttribute("aria-label", "Work item id or link");
    field.setAttribute("placeholder", "12345 or a work item URL");
    field.setAttribute("title", LINK_TIP);
    var submit = button("btn-primary", "Link", function () { submitLink(); });
    submit.id = "assignment-ado-link-submit";
    submit.setAttribute("title", LINK_TIP);
    editor.appendChild(field);
    editor.appendChild(submit);
    control.appendChild(base);
    control.appendChild(editor);
    tip = node.getAttribute("title") || LINK_TIP;

    function openField() {
      base.hidden = true;
      editor.hidden = false;
      if (opts.onClear) opts.onClear();
      field.focus();
    }

    function closeField() {
      editor.hidden = true;
      base.hidden = false;
      field.value = "";
      open.focus();
    }

    function submitLink() {
      var reading = readWorkItemId(field.value);
      if (reading.refusal) {
        if (opts.onError) opts.onError(reading.refusal);
        field.focus();
        return;
      }
      if (opts.onClear) opts.onClear();
      submit.disabled = true;
      api("POST", "/api/ado/link", { assignmentId: opts.assignmentId, id: reading.id })
        .then(function (result) {
          closePanel(false);
          showToast(result.line);
          return refresh();
        })
        .catch(function (err) {
          submit.disabled = false;
          if (opts.onError) opts.onError(err && err.message ? err.message : "Could not link that work item.");
          field.focus();
        });
    }

    field.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        submitLink();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeField();
      }
    });
  } else {
    node.id = id;
  }
  return formRow("ADO", control, tip);
}

/*
 * The record's `Unlink`: offered wherever a link exists - on an Assignment's
 * panel and a Project's alike, archived records included - and drawn for
 * nothing when the record carries no work item.
 *
 * It sits in the record's footer, in line with `Copy`, `Archive`, `Delete` and
 * `Save`, because it is a plan change on the record rather than an Azure DevOps
 * operation, and left of the two that destroy something because it destroys
 * nothing. It is the one press of that family that reaches Azure DevOps not at
 * all: the link and its baseline come off the plan and the item is left exactly
 * as it is, so there is no confirmation dialog to raise. The house has dropped
 * them because a dialog on a reversible change teaches people to press through
 * dialogs, and this change is reversible in one Undo - which the press's own
 * title says.
 *
 * It is not `row.linked` that decides, it is the link itself: a plan whose
 * mapping was removed still holds every link it had, and unlinking is a plan
 * write rather than a call, so a link with no address to build is exactly the
 * kind that most needs removing.
 */
function adoUnlinkButton(place, recordId, link) {
  if (!hasLink(link)) return null;
  var press = button("btn-ghost ado__unlink", "Unlink", function () {
    unlinkRecord(place, recordId);
  });
  press.id = place + "-ado-unlink";
  press.setAttribute("aria-label", "Unlink " + place);
  press.setAttribute("title", UNLINK_TIP);
  return press;
}

// One unlink, then the plan as the store now holds it. The panel closes because
// its copy of the record still carries the link, and a second press from a
// record nobody holds would act on history.
// The notice is the server's own sentence, so what was unlinked is named by the
// side that did it.
function unlinkRecord(place, recordId) {
  return api("POST", "/api/ado/unlink", { place: place, id: recordId }).then(function (result) {
    closePanel(false);
    showToast(result.line);
    return refresh();
  }).catch(function (err) {
    showError(err);
    return refresh();
  });
}

// How many other live linked Assignments share one work item, for the record
// panel's `Shared with ...` hover phrase.
function sharedAssignmentCount(link, assignmentId) {
  if (!hasLink(link)) return 0;
  var id = Number(link.workItemId);
  return (data.assignments || []).filter(function (other) {
    return other && other.id !== assignmentId && !other.archived && other.link &&
      Number(other.link.workItemId) === id;
  }).length;
}

function openProjectPanel(project, trigger) {
  var editing = !!project;
  var node = panelShell(editing ? "Project" : "Add project",
    editing ? null : "A project exists on its own, before any person.");
  // Five presses in this dialog's footer, Unlink among them, so the panel takes
  // the edit dialogs' wider width and the footer holds them on one row.
  node.classList.add("panel--edit");
  var form = el("form", "form");

  var nameInput = input(editing ? project.name : "");
  form.appendChild(formRow("Name", nameInput));

  var colour = colourPicker(editing ? project.colour : leastUsedSlot(data.projects));
  form.appendChild(formRow("Colour", colour.node));

  // Project tags are offered from other Projects only; Person tags and
  // Assignment tags are separate vocabularies and are never suggested here.
  var tags = tagEditor(editing ? project.tags : [], function () {
    return suggestProjectTags(data.projects, editing ? project.id : null);
  });
  form.appendChild(formRow("Tags", tags.node));

  var notes = textarea(editing ? project.notes : "");
  form.appendChild(formRow("Notes", notes));

  // An absence is a Project whose Assignments take time off the Person rather
  // than adding work: the mark changes how the figures and the bar are read,
  // never how the Project is stored.
  var absence = checkbox(editing ? !!project.absence : false, "Absence");
  form.appendChild(formRow("Absence", absence.node));
  // The Absence mark owns the block's colour: while it is ticked the colour
  // picker is disabled and shows the grey an absence draws, and unticking it
  // gives the picker and its stored slot back.
  absence.node.addEventListener("change", function () { colour.setAbsence(absence.value()); });
  colour.setAbsence(absence.value());

  // A Project can carry a link, so its panel says whether one exists - and
  // always, because reading that a Project has no work item behind it is
  // information. The row is read-only: what a link offers is `Unlink`, and that
  // is a plan change on the record, so it sits in the footer with the rest. A
  // new Project has nothing to link yet, so it has no row.
  if (editing) {
    form.appendChild(adoLinkRow(project.link, "project-ado-link"));
  }

  node.appendChild(form);
  var error = errorLine(node);

  var foot = el("div", "panel__foot");
  // The ordinary actions move as one group: at this dialog's width they and
  // Save share one row, and a window too narrow for that wraps the whole group
  // clear of Save rather than splitting it around it.
  var actions = el("div", "panel__actions");
  if (editing) {
    // Copying destroys nothing, so it carries the ordinary style, not the two
    // danger buttons' - and it is offered on an archived Project too, where
    // copying one as a new Project is the most useful case of all.
    actions.appendChild(namedButton("btn-ghost", "Copy", "Copy project", function () {
      closePanel(false);
      copyProject(project);
    }));
    // Unlinking destroys nothing either, so it follows Copy and stays left of
    // the two presses that do. It is drawn only while the record holds a link.
    var unlink = adoUnlinkButton("project", project.id, project.link);
    if (unlink) actions.appendChild(unlink);
  }
  if (editing && !project.archived) {
    var archive = namedButton("btn-danger", "Archive", "Archive project", function () {
      closePanel(false);
      archiveProject(project.id);
    });
    actions.appendChild(archive);
    var remove = namedButton("btn-danger", "Delete", "Delete project", function () {
      closePanel(false);
      destroyProject(project.id);
    });
    actions.appendChild(remove);
  }
  // A new Project has nothing to copy, archive or delete, so no empty group is
  // left in the footer: its one button is the whole of it.
  if (actions.childElementCount) foot.appendChild(actions);
  foot.appendChild(el("span", "panel__spacer"));
  var save = saveButton(editing ? "Save" : "Add project", function () {
    var name = nameInput.value.trim();
    if (!name) { error.set("A project needs a name."); nameInput.focus(); return; }
    var body = { name: name, colour: colour.value(), notes: notes.value, tags: tags.tags(), absence: absence.value() };
    submitPanel(node, error, function () {
      return editing
        ? api("PATCH", "/api/projects/" + encodeURIComponent(project.id), body)
        : api("POST", "/api/projects", body);
    });
  });
  foot.appendChild(save);
  node.appendChild(foot);

  form.addEventListener("submit", function (e) { e.preventDefault(); save.click(); });

  openPanel(node, trigger);
  if (!editing) nameInput.focus();
}

/*
 * Copy a Project at once, with no form in between: the new Project carries the
 * source's colour, tags, notes and absence mark, takes the name the rule offers
 * so it is never one a live Project already holds, and starts with no
 * Assignments of its own. The absence flag is carried rather than inherited
 * from the copy's name, because a copy of an absence is an absence. Milestone
 * relations are not copied either: they record what happened to one Project.
 * The write is the ordinary create, so it is one Undo step back like any other.
 *
 * One function, taking the Project, so a keyboard shortcut can drive the same
 * road the button does.
 */
function copyProject(project) {
  var live = data.projects.filter(function (p) { return !p.archived; })
    .map(function (p) { return p.name; });
  var name = copyName(project.name, live);
  return api("POST", "/api/projects", {
    name: name,
    colour: project.colour,
    tags: project.tags,
    notes: project.notes,
    absence: !!project.absence
  }).then(refresh).then(function () {
    showToast("Copied \"" + project.name + "\" as \"" + name + "\"");
  }).catch(showError);
}

function openAssignmentPanel(a, trigger) {
  var archived = !!(a.raw && a.raw.archived);
  var node = panelShell(a.project.name + " \u00b7 " + a.person.name,
    fmtRange(a.start, a.end));
  // Five presses in this dialog's footer, Unlink among them, so the panel takes
  // the edit dialogs' wider width and the footer holds them on one row.
  node.classList.add("panel--edit");

  var form = el("form", "form");
  // The Assignment's own name, free text and optional: it says which work the
  // block is, where its Project says only which Project. It is never a second
  // Project - no colour, no tags of its own, no share.
  var nameInput = input(a.raw.name);
  form.appendChild(formRow("Name", nameInput));

  // The Person and Project the block belongs to, and the dates it covers, are
  // editable here as well as by dragging: the panel is the keyboard's route to
  // moving, rescheduling and reassigning an Assignment. The current record's
  // Person and Project are offered even when archived so an existing block is
  // never silently moved off them.
  var personSelect = document.createElement("select");
  data.people.forEach(function (person) {
    if (person.archived && person.id !== a.person.id) return;
    var option = document.createElement("option");
    option.value = person.id;
    option.textContent = person.name + (person.archived ? " (archived)" : "");
    personSelect.appendChild(option);
  });
  personSelect.value = a.person.id;
  form.appendChild(formRow("Person", personSelect));

  var projectSelect = document.createElement("select");
  data.projects.forEach(function (project) {
    if (project.archived && project.id !== a.project.id) return;
    var option = document.createElement("option");
    option.value = project.id;
    option.textContent = project.name + (project.archived ? " (archived)" : "");
    projectSelect.appendChild(option);
  });
  projectSelect.value = a.project.id;
  form.appendChild(formRow("Project", projectSelect));

  var startInput = dateField(a.raw.start, "Start");
  form.appendChild(formRow("Start", startInput));
  var endInput = dateField(a.raw.end, "End");
  form.appendChild(formRow("End", endInput));

  // The Share stepper and a vertical edge drag reach the same number; it opens
  // on the Assignment's current share, so the two cannot disagree.
  var share = shareControl(a.share);
  form.appendChild(formRow("Share", share.node));
  // Assignment tags are offered from that Project's other Assignments only,
  // following the Project chosen above.
  var tags = tagEditor(a.raw.tags, function () {
    return suggestAssignmentTags(data.assignments, projectSelect.value, a.id);
  });
  form.appendChild(formRow("Tags", tags.node));
  projectSelect.addEventListener("change", function () { tags.refresh(); });
  var noteInput = input(a.raw.note);
  form.appendChild(formRow("Note", noteInput));
  // The ADO row is on every Assignment's panel: a linked one reads the work
  // item's id as a link to it, and an unlinked one reads `not linked`, because
  // which of the two a block is belongs to reading the block. The id's link is
  // read-only - the link is ADO's, established by the import and changed there
  // rather than retyped here - and the row carries no press: `Unlink`, the one
  // action that acts on a link, is a plan change on the record and sits in the
  // footer beside the record's other presses, an archived Assignment included,
  // since unlinking is reversible and destroys no plan data.
  form.appendChild(adoLinkRow(a.raw.link, "assignment-ado-link", {
    linkable: !archived && !hasLink(a.raw.link),
    assignmentId: a.id,
    shared: sharedAssignmentCount(a.raw.link, a.id),
    onError: function (message) { error.set(message); },
    onClear: function () { error.clear(); }
  }));
  node.appendChild(form);
  var error = errorLine(node);

  var foot = el("div", "panel__foot");
  if (archived) {
    var badge = el("span", "panel__badge");
    badge.textContent = "Archived";
    foot.appendChild(badge);
    // An archived Assignment is history and offers no copy, but a link it still
    // holds can still be shed: unlinking destroys nothing and is one Undo back,
    // so it sits left of the two presses that do end something.
    var unlink = adoUnlinkButton("assignment", a.id, a.raw.link);
    if (unlink) foot.appendChild(unlink);
    var restore = button("btn-primary", "Restore", function () {
      closePanel(false);
      restoreAssignment(a.id);
    });
    restore.setAttribute("aria-label", "Restore " + a.project.name + " on " + a.person.name);
    foot.appendChild(restore);
    var restoreRemove = button("btn-danger", "Delete", function () {
      closePanel(false);
      destroyAssignment(a.id);
    });
    restoreRemove.setAttribute("aria-label", "Delete " + a.project.name + " on " + a.person.name);
    foot.appendChild(restoreRemove);
  } else {
    // Copying destroys nothing, so it carries the ordinary style, not the two
    // danger buttons' - and it sits before them for the same reason. An archived
    // Assignment is history and offers no copy, as Ctrl+C over its block does
    // not: there is nothing to duplicate while it is out of the plan.
    var actions = el("div", "panel__actions");
    actions.appendChild(namedButton("btn-ghost", "Copy", "Copy assignment", function () {
      closePanel(false);
      copyAssignment(a);
    }));
    // Unlinking destroys nothing either, so it follows Copy and stays left of
    // Archive and Delete. It is drawn only while the record holds a link.
    var unlink = adoUnlinkButton("assignment", a.id, a.raw.link);
    if (unlink) actions.appendChild(unlink);
    var archive = namedButton("btn-danger", "Archive", "Archive assignment", function () {
      closePanel(false);
      archiveAssignment(a.id);
    });
    actions.appendChild(archive);
    actions.appendChild(namedButton("btn-danger", "Delete", "Delete assignment", function () {
      closePanel(false);
      destroyAssignment(a.id);
    }));
    foot.appendChild(actions);
  }
  foot.appendChild(el("span", "panel__spacer"));
  var save = saveButton("Save", function () {
    var startValue = startInput.value;
    var endValue = endInput.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startValue) || !/^\d{4}-\d{2}-\d{2}$/.test(endValue)) {
      error.set("An assignment needs a start date and an end date.");
      (startValue ? endInput : startInput).focus();
      return;
    }
    if (startValue > endValue) {
      error.set("The start date must not be after the end date.");
      startInput.focus();
      return;
    }
    var refusal = outsideRangeRefusal(startValue, endValue, data.range);
    if (refusal) { error.set(refusal); startInput.focus(); return; }
    if (!personSelect.value) {
      error.set("Choose a person for this assignment.");
      personSelect.focus();
      return;
    }
    if (!projectSelect.value) {
      error.set("Choose a project for this assignment.");
      projectSelect.focus();
      return;
    }
    submitPanel(node, error, function () {
      return api("PATCH", "/api/assignments/" + encodeURIComponent(a.id), {
        projectId: projectSelect.value,
        personId: personSelect.value,
        start: startValue,
        end: endValue,
        name: nameInput.value,
        share: share.value(),
        tags: tags.tags(),
        note: noteInput.value
      });
    });
  });
  foot.appendChild(save);
  node.appendChild(foot);

  form.addEventListener("submit", function (e) { e.preventDefault(); save.click(); });

  openPanel(node, trigger);
}

// The panel a drawn range opens: the read-back of what was drawn, then the
// choices that make it an Assignment. The dates are read only - the range is
// set by drawing, never typed - the Share stepper opens on 100%, and the Project
// is required, because an Assignment cannot exist without one.
function openNewAssignmentPanel(person, range, rect, trigger) {
  var start = range ? addDays(rangeStart, range.start) : null;
  var end = range ? addDays(rangeStart, range.end) : null;
  if (!start || !end) {
    var today = data.today ? udate(data.today) : rangeStart;
    if (dayDiff(rangeStart, today) < 0 || dayDiff(rangeEnd, today) < 0) today = rangeStart;
    start = today;
    end = addDays(start, DROP_DAYS - 1);
    if (end > rangeEnd) end = rangeEnd;
  }
  var node = panelShell("New assignment", person ? person.name : "Choose the Person, Project, dates and Share.");

  var form = el("form", "form");
  var nameInput = input("");
  form.appendChild(formRow("Name", nameInput));

  // The person the work belongs to: a drawn range starts on that row's Person,
  // while the keyboard N route asks for one.
  var personSelect = document.createElement("select");
  var choosePerson = document.createElement("option");
  choosePerson.value = "";
  choosePerson.textContent = "Choose a person";
  personSelect.appendChild(choosePerson);
  data.people.filter(function (p) { return !p.archived; }).forEach(function (p) {
    var option = document.createElement("option");
    option.value = p.id;
    option.textContent = p.name;
    personSelect.appendChild(option);
  });
  if (person) personSelect.value = person.id;
  form.appendChild(formRow("Person", personSelect));

  var projectSelect = document.createElement("select");
  var choose = document.createElement("option");
  choose.value = "";
  choose.textContent = "Choose a project";
  projectSelect.appendChild(choose);
  // Only the live projects: creating one stays a Stack action.
  data.projects.filter(function (p) { return !p.archived; }).forEach(function (project) {
    var option = document.createElement("option");
    option.value = project.id;
    option.textContent = project.name;
    projectSelect.appendChild(option);
  });
  form.appendChild(formRow("Project", projectSelect));

  // The dates are editable: a drawn range prefills them, and typing another
  // start or end reschedules the new Assignment without a drag.
  var startInput = dateField(iso(start), "Start");
  form.appendChild(formRow("Start", startInput));
  var endInput = dateField(iso(end), "End");
  form.appendChild(formRow("End", endInput));

  // Creating an Assignment starts at the whole range; the stepper walks to every
  // other share, exactly as an edge drag would set it.
  var share = shareControl(100);
  form.appendChild(formRow("Share", share.node));

  // Assignment tags are offered from the chosen Project's other Assignments,
  // so the list follows the Project choice.
  var tags = tagEditor([], function () {
    return suggestAssignmentTags(data.assignments, projectSelect.value, null);
  });
  form.appendChild(formRow("Tags", tags.node));
  var noteInput = input("");
  form.appendChild(formRow("Note", noteInput));
  node.appendChild(form);
  var error = errorLine(node);

  projectSelect.addEventListener("change", function () { tags.refresh(); });

  var foot = el("div", "panel__foot");
  foot.appendChild(button("btn-ghost", "Cancel", function () { closePanel(true); }));
  foot.appendChild(el("span", "panel__spacer"));
  var create = saveButton("Create", function () {
    var personId = personSelect.value;
    if (!personId) {
      error.set("Choose a person for this assignment.");
      personSelect.focus();
      return;
    }
    var projectId = projectSelect.value;
    if (!projectId) {
      error.set("Choose a project for this assignment.");
      projectSelect.focus();
      return;
    }
    var startValue = startInput.value;
    var endValue = endInput.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startValue) || !/^\d{4}-\d{2}-\d{2}$/.test(endValue)) {
      error.set("An assignment needs a start date and an end date.");
      (startValue ? endInput : startInput).focus();
      return;
    }
    if (startValue > endValue) {
      error.set("The start date must not be after the end date.");
      startInput.focus();
      return;
    }
    var refusal = outsideRangeRefusal(startValue, endValue, data.range);
    if (refusal) { error.set(refusal); startInput.focus(); return; }
    submitPanel(node, error, function () {
      return api("POST", "/api/assignments", {
        projectId: projectId,
        personId: personId,
        start: startValue,
        end: endValue,
        share: share.value(),
        name: nameInput.value,
        tags: tags.tags(),
        note: noteInput.value
      });
    }, function (created) {
      if (created && created.id) focusAssignment(created.id);
    });
  });
  foot.appendChild(create);
  node.appendChild(foot);

  form.addEventListener("submit", function (e) { e.preventDefault(); create.click(); });

  openPanel(node, trigger, rect);
  if (personSelect.value) projectSelect.focus();
  else personSelect.focus();
}

/* --- Sprints panel ------------------------------------------------------- */

// The cadence and its adjustment list, in the right-hand settings drawer.
// Every write goes through PATCH /api/plan, like the period and the step: no
// new route and no new collection. The list is derived from what the server
// returns, so editing an end date re-flows every later sprint at once without
// the panel closing.
function openSprintsPanel(trigger) {
  var cadence = cadenceFrom(data);
  var node = panelShell("Sprints",
    "The chain is derived from the cadence and the plan period; nothing about it is stored.");
  // The derived list is four columns wide - name, start, end, and the row's
  // days figure - so this panel takes a little more room than the others
  // rather than squeezing the name.
  node.classList.add("panel--sprints");
  var periodStart = data.range ? data.range.start : "";

  var form = el("form", "form");
  var startInput = dateField(cadence ? cadence.start : periodStart, "First sprint starts");
  var lengthInput = numberField(cadence ? cadence.length : SPRINT_LENGTH_DEFAULT, "Sprint length in days");
  var prefixInput = input(cadence ? cadence.namePrefix : NAME_PREFIX_DEFAULT);
  prefixInput.setAttribute("aria-label", "Name prefix");
  var numberInput = input(cadence ? String(cadence.nameNumber) : String(NAME_NUMBER_DEFAULT));
  numberInput.setAttribute("aria-label", "First number");
  form.appendChild(formRow("First sprint starts", startInput));
  form.appendChild(formRow("Length, days", lengthInput));
  form.appendChild(formRow("Name prefix", prefixInput));
  form.appendChild(formRow("First number", numberInput));
  node.appendChild(form);

  var error = errorLine(node);

  var listWrap = el("div", "sprint-list");
  node.appendChild(listWrap);

  var notice = el("p", "panel__sub sprint-list__notice");
  notice.hidden = true;
  node.appendChild(notice);

  // Every write sends the whole cadence with the current adjustments, so the
  // store sets the pair in one atomic commit and one undo step.
  function currentAdjustments() {
    return (data.sprints || []).map(function (a) { return Object.assign({}, a); });
  }

  function withAdjustment(adjustments, index, patch) {
    var found = null;
    adjustments.forEach(function (a) { if (a.index === index) found = a; });
    if (!found) {
      found = { index: index };
      adjustments.push(found);
    }
    Object.keys(patch).forEach(function (k) { found[k] = patch[k]; });
    return adjustments;
  }

  function save(payload, after) {
    error.clear();
    return api("PATCH", "/api/plan", payload).then(function () {
      return refresh({ keepPanel: true });
    }).then(function () {
      updateSprintsItem();
      if (after) after();
    }).catch(function (err) {
      error.set(err && err.message ? err.message : "Could not save the sprints.");
    });
  }

  function renderList() {
    listWrap.innerHTML = "";
    var c = cadenceFrom(data);
    if (!c) {
      notice.hidden = true;
      clearBtn.hidden = true;
      saveCadence.textContent = "Define sprints";
      return;
    }
    saveCadence.textContent = "Save cadence";
    var list = sprintsFor(c, data.sprints || [], data.range);
    var before = list.length > 0 && list[0].startIndex > 0;
    notice.textContent = before
      ? "The period starts before the first sprint, " + c.start + "; those days carry no sprint."
      : "";
    notice.hidden = !before;

    var heading = el("p", "sprint-list__heading");
    heading.textContent = list.length + (list.length === 1 ? " sprint" : " sprints");
    listWrap.appendChild(heading);

    list.forEach(function (sp) {
      var row = el("div", "sprint-row");

      var name = input(sp.name);
      name.setAttribute("aria-label", "Sprint " + sp.index + " name");
      name.addEventListener("change", function () {
        if (name.value.trim() === "") { name.value = sp.name; return; }
        save({ cadence: c, sprints: withAdjustment(currentAdjustments(), sp.index, { name: name.value }) });
      });
      row.appendChild(name);

      // The start is derived and never edited: plain text in its own column, so
      // a long date can never wrap inside the row.
      var from = el("span", "sprint-row__from");
      from.textContent = sp.start;
      row.appendChild(from);

      var end = dateField(sp.end, "Sprint " + sp.index + " end");
      end.addEventListener("change", function () {
        var days = end.value ? dayDiff(udate(sp.start), udate(end.value)) + 1 : 0;
        if (days < SPRINT_LENGTH_MIN) {
          error.set("A sprint must end on or after it starts.");
          end.value = sp.end;
          return;
        }
        if (days > SPRINT_LENGTH_MAX) {
          error.set("A sprint can be at most " + SPRINT_LENGTH_MAX + " days.");
          end.value = sp.end;
          return;
        }
        save({ cadence: c, sprints: withAdjustment(currentAdjustments(), sp.index, { length: days }) }, renderList);
      });
      row.appendChild(end);

      // The row's figures beside the editable length: the calendar length the
      // end date states, then the working days the shared rule leaves over the
      // sprint's own dates. A per-sprint length adjustment moves both because
      // the count reads this row's start and end, not the cadence's default.
      var days = el("span", "sprint-row__days");
      days.textContent = sprintDaysFigure(sp, data.holidays);
      row.appendChild(days);
      listWrap.appendChild(row);
    });
    clearBtn.hidden = false;
  }

  var foot = el("div", "panel__foot");
  var clearBtn = button("btn-danger", "Clear cadence", function () {
    save({ cadence: null, sprints: [] }, function () {
      startInput.value = periodStart;
      lengthInput.value = String(SPRINT_LENGTH_DEFAULT);
      prefixInput.value = NAME_PREFIX_DEFAULT;
      numberInput.value = String(NAME_NUMBER_DEFAULT);
      renderList();
    });
  });
  clearBtn.hidden = !cadence;
  foot.appendChild(clearBtn);
  foot.appendChild(el("span", "panel__spacer"));

  var saveCadence = saveButton(cadence ? "Save cadence" : "Define sprints", function () {
    var start = startInput.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      error.set("The first sprint needs a valid start date.");
      return;
    }
    var length = Number(lengthInput.value);
    if (!Number.isInteger(length) || length < SPRINT_LENGTH_MIN || length > SPRINT_LENGTH_MAX) {
      error.set("The sprint length must be a whole number from " + SPRINT_LENGTH_MIN + " to " + SPRINT_LENGTH_MAX + ".");
      return;
    }
    var number = numberInput.value.trim();
    if (!/^\d+$/.test(number)) {
      error.set("The first number must be a whole number.");
      return;
    }
    var next = { start: start, length: length, namePrefix: prefixInput.value, nameNumber: number };
    save({ cadence: next, sprints: currentAdjustments() }, renderList);
  });
  foot.appendChild(saveCadence);
  node.appendChild(foot);

  form.addEventListener("submit", function (e) { e.preventDefault(); saveCadence.click(); });

  renderList();
  openPanel(node, trigger);
}

/* --- Holidays panel ------------------------------------------------------ */

// The Locations and their dates off, in the settings drawer beside the Sprints
// panel. Every write is one PATCH /api/plan with the whole list, so the store
// sets it in one atomic commit and one undo step, and the holidays travel with
// the plan. The panel stays open across the save so a run of dates can be
// entered in one sitting.
function openHolidaysPanel(trigger) {
  var node = panelShell("Holidays",
    "Each holiday is one date and a full or half day off, per Location. They travel with the plan.");
  node.classList.add("panel--holidays");

  var working = (data.holidays || []).map(function (group) {
    return {
      location: typeof group.location === "string" ? group.location : "",
      dates: (Array.isArray(group.dates) ? group.dates : []).map(function (entry) {
        return {
          date: typeof entry.date === "string" ? entry.date : "",
          kind: isHolidayKind(entry.kind) ? entry.kind : "full"
        };
      })
    };
  });

  var error = errorLine(node);
  var listWrap = el("div", "holiday-list");
  node.appendChild(listWrap);

  // The Locations already in use on People are offered while a holiday Location
  // is typed, so the two vocabularies stay in step.
  var listId = "holiday-locations";
  var datalist = document.createElement("datalist");
  datalist.id = listId;
  suggestPersonLocations(data.people, null, holidayLocations(data.holidays)).forEach(function (text) {
    var option = document.createElement("option");
    option.value = text;
    datalist.appendChild(option);
  });
  node.appendChild(datalist);

  function renderList() {
    listWrap.innerHTML = "";
    if (!working.length) {
      var empty = el("p", "holiday-list__empty");
      empty.textContent = "No holidays configured yet.";
      listWrap.appendChild(empty);
      return;
    }
    working.forEach(function (group, gi) {
      var card = el("div", "holiday-group");

      var head = el("div", "holiday-group__head");
      var location = input(group.location);
      location.className = "holiday-group__location";
      location.placeholder = "Location";
      location.setAttribute("list", listId);
      location.setAttribute("aria-label", "Holiday location");
      location.addEventListener("input", function () { group.location = location.value; });
      head.appendChild(location);
      head.appendChild(button("holiday__remove", "Remove location", function () {
        working.splice(gi, 1);
        renderList();
      }));
      card.appendChild(head);

      var dates = el("div", "holiday-dates");
      group.dates.forEach(function (entry, di) {
        var row = el("div", "holiday-row");
        var date = dateField(entry.date, "Holiday date");
        date.addEventListener("change", function () { entry.date = date.value; });
        row.appendChild(date);

        var kind = el("div", "holiday-row__kind");
        kind.setAttribute("role", "radiogroup");
        kind.setAttribute("aria-label", "Full or half day");
        var kindName = holidayKindGroupName(gi, di);
        var kindValue = isHolidayKind(entry.kind) ? entry.kind : HOLIDAY_KIND_DEFAULT;
        HOLIDAY_KINDS.forEach(function (name) {
          var option = el("label", "holiday-row__kind-option");
          var radio = document.createElement("input");
          radio.type = "radio";
          radio.name = kindName;
          radio.value = name;
          radio.checked = name === kindValue;
          radio.addEventListener("change", function () { entry.kind = name; });
          option.appendChild(radio);
          option.appendChild(document.createTextNode(HOLIDAY_KIND_LABELS[name]));
          kind.appendChild(option);
        });
        row.appendChild(kind);

        var removeDate = button("holiday__remove", "\u00d7", function () {
          group.dates.splice(di, 1);
          renderList();
        });
        var dateName = entry.date || "date " + (di + 1);
        removeDate.setAttribute("aria-label", "Remove holiday date " + dateName +
          (group.location ? " for " + group.location : ""));
        removeDate.setAttribute("title", "Remove holiday date");
        row.appendChild(removeDate);
        dates.appendChild(row);
      });
      card.appendChild(dates);
      card.appendChild(button("btn-ghost holiday__add", "Add date", function () {
        group.dates.push({ date: "", kind: "full" });
        renderList();
      }));
      listWrap.appendChild(card);
    });
  }

  // The typed list as it should be stored: Locations trimmed, empty dates and
  // empty groups dropped, and each group's dates put in date order. Returns the
  // message to refuse with, or null when the list may be saved.
  function normalize() {
    var out = [];
    var seenLocations = {};
    for (var i = 0; i < working.length; i += 1) {
      var group = working[i];
      var location = group.location.trim();
      if (location === "") return "Each holiday Location needs a name.";
      var key = locationKey(location);
      if (Object.prototype.hasOwnProperty.call(seenLocations, key)) {
        return "Each holiday Location can appear only once: \"" + location + "\" is already another card.";
      }
      seenLocations[key] = location;
      var seenDates = {};
      var dates = [];
      for (var d = 0; d < group.dates.length; d += 1) {
        var entry = group.dates[d];
        if (entry.date === "") return "Each holiday needs a date.";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return "Each holiday date must be a real date.";
        var kind = isHolidayKind(entry.kind) ? entry.kind : "full";
        if (Object.prototype.hasOwnProperty.call(seenDates, entry.date)) {
          return seenDates[entry.date] !== kind
            ? "Each holiday date can appear only once per Location: " + entry.date +
              " cannot be both a full day and a half day for " + location + "."
            : "Each holiday date can appear only once per Location: " + entry.date +
              " appears twice for " + location + ".";
        }
        seenDates[entry.date] = kind;
        dates.push({ date: entry.date, kind: kind });
      }
      dates.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      if (dates.length) out.push({ location: location, dates: dates });
    }
    return out;
  }

  var foot = el("div", "panel__foot");
  foot.appendChild(button("btn-ghost", "Add location", function () {
    working.push({ location: "", dates: [{ date: "", kind: "full" }] });
    renderList();
  }));
  foot.appendChild(el("span", "panel__spacer"));
  var save = saveButton("Save holidays", function () {
    var normalized = normalize();
    if (typeof normalized === "string") { error.set(normalized); return; }
    error.clear();
    save.disabled = true;
    api("PATCH", "/api/plan", { holidays: normalized.length ? normalized : null })
      .then(function () { return refresh({ keepPanel: true }); })
      .then(function () {
        updateHolidaysItem();
        working = (data.holidays || []).map(function (group) {
          return {
            location: group.location,
            dates: group.dates.map(function (entry) { return { date: entry.date, kind: entry.kind }; })
          };
        });
        renderList();
      })
      .catch(function (err) {
        error.set(err && err.message ? err.message : "Could not save the holidays.");
      })
      .then(function () { save.disabled = false; });
  });
  foot.appendChild(save);
  node.appendChild(foot);

  renderList();
  openPanel(node, trigger);
}

/* --- Tags panel ---------------------------------------------------------- */

// The colour-by-key choices and the value colours, in the settings drawer beside
// the Sprints and Holidays panels. Every write is one PATCH /api/plan with the
// whole mapping, so the store sets it in one atomic commit and one undo step,
// and it travels with the plan. The panel stays open across the save so a run
// of values can be coloured in one sitting.
function openTagsPanel(trigger) {
  var node = panelShell("Tags",
    "Pick a key per level to colour by, and a palette slot for each typed value. The mapping travels with the plan.");
  node.classList.add("panel--tags");

  // The mapping as it is being edited, cloned from the plan so a cancelled
  // panel leaves it alone.
  var working = {
    keys: Object.assign({}, tagKeys(data.tagColours)),
    colours: Object.assign({}, tagColourSlots(data.tagColours))
  };

  var error = errorLine(node);

  // Every typed tag the plan carries, plus any the stored mapping still
  // colours, so a value whose tag was removed can still be cleared.
  function allTypedTags() {
    var tags = planTypedTags(data);
    Object.keys(working.colours).forEach(function (tag) {
      if (tags.indexOf(tag) === -1 && isTypedTag(tag)) tags.push(tag);
    });
    return tags;
  }

  function kindsInUse() {
    var kinds = {};
    allTypedTags().forEach(function (tag) { kinds[tagKind(tag)] = true; });
    TAG_LEVELS.forEach(function (level) {
      if (working.keys[level]) kinds[working.keys[level]] = true;
    });
    return Object.keys(kinds).filter(function (kind) { return kind !== ""; })
      .sort(function (a, b) {
        var x = a.toLowerCase(), y = b.toLowerCase();
        return x < y ? -1 : x > y ? 1 : a < b ? -1 : 1;
      });
  }

  var keyRows = el("div", "tag-keys");
  node.appendChild(keyRows);

  var listWrap = el("div", "tag-list");
  node.appendChild(listWrap);

  function renderKeys() {
    keyRows.innerHTML = "";
    var kinds = kindsInUse();
    TAG_LEVELS.forEach(function (level) {
      var select = document.createElement("select");
      select.setAttribute("aria-label", "Colour " + TAG_LEVEL_LABELS[level] + " by key");
      var none = document.createElement("option");
      none.value = "";
      none.textContent = "No key";
      select.appendChild(none);
      kinds.forEach(function (kind) {
        var option = document.createElement("option");
        option.value = kind;
        option.textContent = kind;
        select.appendChild(option);
      });
      select.value = working.keys[level] || "";
      select.addEventListener("change", function () {
        if (select.value === "") delete working.keys[level];
        else working.keys[level] = select.value;
        // Choosing a key is the deliberate moment PACT colours by: every value
        // under a chosen key takes a slot, and one set by hand keeps its own.
        working.colours = assignTagSlots(working.keys, allTypedTags(), working.colours);
        renderList();
      });
      keyRows.appendChild(formRow(TAG_LEVEL_LABELS[level], select));
    });
  }

  function renderList() {
    listWrap.innerHTML = "";
    var groups = tagKindGroups(allTypedTags());
    if (!groups.length) {
      var empty = el("p", "tag-list__empty");
      empty.textContent = "No typed tags yet. A tag like api:Stellar reads as the kind api and the value Stellar.";
      listWrap.appendChild(empty);
      return;
    }
    groups.forEach(function (group) {
      var card = el("div", "tag-group");
      var heading = el("p", "tag-group__kind");
      heading.textContent = group.kind;
      card.appendChild(heading);
      group.values.forEach(function (entry) {
        var row = el("div", "tag-row");
        var name = el("span", "tag-row__value");
        name.textContent = entry.value;
        row.appendChild(name);

        var swatches = el("span", "swatches");
        var buttons = [];
        for (var i = 0; i < SLOT_COUNT; i += 1) {
          var sw = el("button", "swatch");
          sw.type = "button";
          sw.style.setProperty("--pick", "var(--proj-" + i + ")");
          sw.setAttribute("aria-label", entry.value + " colour " + (i + 1));
          sw.setAttribute("aria-pressed", working.colours[entry.tag] === i ? "true" : "false");
          sw.dataset.slot = String(i);
          sw.dataset.tag = entry.tag;
          sw.addEventListener("click", function () {
            var tag = this.dataset.tag;
            // The chosen slot is the clear control too: pressing it again
            // clears the value, pressing any other chooses that one.
            working.colours = chooseTagSlot(working.colours, tag, Number(this.dataset.slot));
            buttons.forEach(function (b) {
              b.setAttribute("aria-pressed", b.dataset.tag === tag &&
                working.colours[tag] === Number(b.dataset.slot) ? "true" : "false");
            });
          });
          swatches.appendChild(sw);
          buttons.push(sw);
        }
        row.appendChild(swatches);
        card.appendChild(row);
      });
      listWrap.appendChild(card);
    });
  }

  var foot = el("div", "panel__foot");
  foot.appendChild(el("span", "panel__spacer"));
  var save = saveButton("Save tags", function () {
    var cleaned = cleanTagColours(working);
    error.clear();
    save.disabled = true;
    api("PATCH", "/api/plan", { tagColours: cleaned })
      .then(function () { return refresh({ keepPanel: true }); })
      .then(function () {
        updateTagsItem();
        working = {
          keys: Object.assign({}, tagKeys(data.tagColours)),
          colours: Object.assign({}, tagColourSlots(data.tagColours))
        };
        renderKeys();
        renderList();
      })
      .catch(function (err) {
        error.set(err && err.message ? err.message : "Could not save the tags.");
      })
      .then(function () { save.disabled = false; });
  });
  foot.appendChild(save);
  node.appendChild(foot);

  renderKeys();
  // A value that appeared since the key was chosen takes its slot when the
  // panel next shows it. With no key chosen this assigns nothing, so opening
  // an untouched plan writes nothing.
  working.colours = assignTagSlots(working.keys, allTypedTags(), working.colours);
  renderList();
  openPanel(node, trigger);
}

/* --- Milestones panel ---------------------------------------------------- */

// The Milestones panel: the plan's dated points, listed in the settings drawer
// beside the Sprints, Holidays and Tags panels. A row opens the editor; Add
// opens an empty one. Every write goes through /api/milestones, the route the
// other collections already have, so creating, editing and deleting one is each
// an atomic save and its own undo step.
function openMilestonesPanel(trigger) {
  var node = panelShell("Milestones",
    "A milestone is one dated point in the plan - a delivery, a deployment, a deadline. They travel with the plan.");
  node.classList.add("panel--milestones");

  var listWrap = el("div", "milestone-list");
  node.appendChild(listWrap);

  var milestones = data.milestones || [];
  if (!milestones.length) {
    var empty = el("p", "milestone-list__empty");
    empty.textContent = "No milestones yet.";
    listWrap.appendChild(empty);
  }

  milestones.forEach(function (milestone) {
    var row = el("button", "milestone-row");
    row.type = "button";
    row.setAttribute("data-milestone", milestone.id);

    var swatch = el("span", "milestone-row__swatch");
    swatch.style.setProperty("--pick", "var(--proj-" + milestone.colour + ")");
    row.appendChild(swatch);

    var name = el("span", "milestone-row__name");
    name.textContent = milestone.name;
    row.appendChild(name);

    var date = el("span", "milestone-row__date");
    date.textContent = milestone.date;
    row.appendChild(date);

    // The Projects it relates to, by name. None that resolve reads as the
    // plan-wide milestone it is, whether it named none or named ones since
    // deleted (public/lib/milestones.mjs owns that rule).
    var links = milestoneProjects(milestone, data.projects);
    var related = el("span", "milestone-row__links");
    related.textContent = links.length
      ? links.map(function (project) { return project.name; }).join(", ")
      : "All projects";
    row.appendChild(related);

    if (Array.isArray(milestone.tags) && milestone.tags.length) {
      var tags = el("span", "milestone-row__tags");
      tags.textContent = milestone.tags.join(", ");
      row.appendChild(tags);
    }

    row.addEventListener("click", function () { openMilestonePanel(milestone, trigger); });
    listWrap.appendChild(row);
  });

  var foot = el("div", "panel__foot");
  foot.appendChild(el("span", "panel__spacer"));
  foot.appendChild(saveButton("Add milestone", function () { openMilestonePanel(null, trigger); }));
  node.appendChild(foot);

  openPanel(node, trigger);
}

/* The Related projects control: one summary row that opens a bounded,
 * scrollable list of checkboxes with its own search field, rather than a
 * checkbox per Project in the form - a plan with twenty-five Projects ran the
 * dialog past its footer. What is offered, how the row reads and how the
 * search narrows it are public/lib/milestone-projects.mjs' rules; this builds
 * the control, holds the choice and keeps the keyboard path whole.
 *
 * The popup is placed against its trigger like the bar's own popovers, so the
 * panel's scroll cannot clip it, and it closes when focus leaves it so Tab
 * never walks away from a list left floating.
 */
function milestoneProjectPicker(choices, chosen) {
  var wrap = el("div", "milestone-picker");

  var btn = el("button", "milestone-picker__btn");
  btn.type = "button";
  btn.setAttribute("aria-haspopup", "true");
  btn.setAttribute("aria-expanded", "false");
  var summary = el("span", "milestone-picker__summary");
  btn.appendChild(summary);
  // The Settings menu's own disclosure marker, so the row reads as the same
  // kind of control as the ones in that menu.
  var chevron = el("span", "options__chevron");
  chevron.setAttribute("aria-hidden", "true");
  btn.appendChild(chevron);

  var popup = el("div", "milestone-picker__popup");
  popup.setAttribute("role", "group");
  popup.setAttribute("aria-label", "Related projects");
  popup.hidden = true;

  var search = document.createElement("input");
  search.type = "search";
  search.className = "milestone-picker__search";
  search.setAttribute("placeholder", "Search projects");
  search.setAttribute("aria-label", "Search projects");
  popup.appendChild(search);

  var list = el("div", "milestone-picker__list");
  popup.appendChild(list);

  var noMatch = el("p", "milestone-picker__none");
  noMatch.textContent = choices.length ? "No project matches that search." : "No projects yet.";
  noMatch.hidden = true;
  popup.appendChild(noMatch);

  wrap.appendChild(btn);
  wrap.appendChild(popup);

  var items = choices.map(function (choice) {
    var item = el("label", "milestone-picker__item");
    var box = document.createElement("input");
    box.type = "checkbox";
    box.className = "milestone-picker__box";
    box.checked = !!chosen[choice.id];
    box.setAttribute("data-project", choice.id);
    box.addEventListener("change", function () {
      if (box.checked) chosen[choice.id] = true;
      else delete chosen[choice.id];
      renderSummary();
    });
    item.appendChild(box);
    item.appendChild(document.createTextNode(choice.label));
    list.appendChild(item);
    return { choice: choice, item: item, box: box };
  });

  function renderSummary() {
    var text = projectPickerSummary(choices, Object.keys(chosen));
    summary.textContent = text;
    btn.setAttribute("aria-label", "Related projects: " + text);
  }

  // The checkboxes the search left visible, in list order: the arrows walk
  // these and nothing that is hidden.
  function visibleBoxes() {
    return items.filter(function (entry) { return !entry.item.hidden; })
      .map(function (entry) { return entry.box; });
  }

  function applySearch() {
    var shown = filterProjectChoices(choices, search.value);
    var kept = {};
    shown.forEach(function (choice) { kept[choice.id] = true; });
    items.forEach(function (entry) { entry.item.hidden = !kept[entry.choice.id]; });
    noMatch.hidden = shown.length > 0;
  }

  function openPicker() {
    search.value = "";
    applySearch();
    popup.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    placePopover(popup, btn, "left");
    search.focus();
  }

  function closePicker(focusButton) {
    popup.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (focusButton) btn.focus();
  }

  btn.addEventListener("click", function () {
    if (popup.hidden) openPicker();
    else closePicker(true);
  });
  btn.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") { openPicker(); e.preventDefault(); }
  });

  popup.addEventListener("input", applySearch);

  popup.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      // The list is the closer level: the document's own Escape closes the
      // panel, so this stops here, closes the list and hands focus back with
      // the choice as it was.
      e.preventDefault();
      e.stopPropagation();
      closePicker(true);
      return;
    }
    if (e.key === "Enter" && e.target === search) {
      // Enter belongs to the form, which would save on it. In the search field
      // it moves into the list instead.
      var first = visibleBoxes()[0];
      e.preventDefault();
      if (first) first.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    var stops = [search].concat(visibleBoxes());
    var at = stops.indexOf(document.activeElement);
    if (at === -1) at = 0;
    var next = e.key === "ArrowDown" ? at + 1 : at - 1;
    if (next < 0 || next >= stops.length) return;
    e.preventDefault();
    stops[next].focus();
  });

  // Focus leaving the control - Tab, or a press on anything else in the form -
  // puts the list away rather than leaving it floating over the panel.
  wrap.addEventListener("focusout", function (e) {
    if (popup.hidden) return;
    if (e.relatedTarget && wrap.contains(e.relatedTarget)) return;
    closePicker(false);
  });

  renderSummary();
  return {
    node: wrap,
    close: function () { closePicker(false); }
  };
}

// One Milestone's editor, on top of the list. It returns to the list after a
// save or a delete, so a run of milestones can be written in one sitting.
function openMilestonePanel(milestone, trigger) {
  var editing = !!milestone;
  var node = panelShell(editing ? "Milestone" : "Add milestone",
    "One date, a colour, its own tags and the projects it relates to.");
  node.classList.add("panel--milestones");
  var form = el("form", "form");

  var nameInput = input(editing ? milestone.name : "");
  form.appendChild(formRow("Name", nameInput));

  var date = dateField(editing ? milestone.date : (data.today || ""), "Milestone date");
  form.appendChild(formRow("Date", date));

  var colour = colourPicker(editing ? milestone.colour : leastUsedSlot(data.milestones || []));
  form.appendChild(formRow("Colour", colour.node));

  // Related projects: none, one or many, so the control's own list holds each
  // Project as a checkbox behind a summary row and a search field. The
  // Milestone's stored ids are the starting state, and one the plan no longer
  // offers - an archived Project while Show archived is off, or one deleted
  // since - is listed by its id rather than dropped, so an unrelated edit never
  // silently unlinks a Milestone and a stale link can still be unticked
  // (public/lib/milestone-projects.mjs owns what is offered and the summary).
  var chosen = {};
  ((editing && milestone.projectIds) || []).forEach(function (id) { chosen[id] = true; });
  var picker = milestoneProjectPicker(milestoneProjectChoices(data, Object.keys(chosen)), chosen);
  form.appendChild(formRow("Related projects", picker.node));
  // The popup is fixed beside its trigger, so the panel scrolling under it
  // would leave it pointing at the wrong place: it closes instead.
  node.addEventListener("scroll", picker.close);

  // Milestone tags are their own vocabulary: offered from the other Milestones
  // only, never from People, Projects or Assignments.
  var tags = tagEditor(editing ? milestone.tags : [], function () {
    return suggestMilestoneTags(data.milestones, editing ? milestone.id : null);
  });
  form.appendChild(formRow("Tags", tags.node));

  var notes = textarea(editing ? milestone.notes : "");
  form.appendChild(formRow("Notes", notes));

  node.appendChild(form);
  var error = errorLine(node);

  var foot = el("div", "panel__foot");
  var actions = el("div", "panel__actions");
  if (editing) {
    actions.appendChild(button("btn-danger", "Delete milestone", function () {
      error.clear();
      api("DELETE", "/api/milestones/" + encodeURIComponent(milestone.id) + "/destroy")
        .then(refresh)
        .then(function () {
          updateMilestonesItem();
          openMilestonesPanel(trigger);
        })
        .catch(showError);
    }));
  }
  actions.appendChild(button("btn-ghost", "Cancel", function () { openMilestonesPanel(trigger); }));
  foot.appendChild(actions);
  foot.appendChild(el("span", "panel__spacer"));
  var save = saveButton(editing ? "Save milestone" : "Add milestone", function () {
    var name = nameInput.value.trim();
    if (!name) { error.set("A milestone needs a name."); nameInput.focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) {
      error.set("A milestone needs a valid date.");
      date.focus();
      return;
    }
    var body = {
      name: name,
      date: date.value,
      colour: colour.value(),
      // The stored order first, so an edit keeps the links as they were; a
      // newly ticked Project joins at the end.
      projectIds: Object.keys(chosen),
      tags: tags.tags(),
      notes: notes.value
    };
    submitPanel(node, error, function () {
      return editing
        ? api("PATCH", "/api/milestones/" + encodeURIComponent(milestone.id), body)
        : api("POST", "/api/milestones", body);
    }, function () {
      updateMilestonesItem();
      openMilestonesPanel(trigger);
    });
  });
  foot.appendChild(save);
  node.appendChild(foot);

  form.addEventListener("submit", function (e) { e.preventDefault(); save.click(); });

  openPanel(node, trigger);
  nameInput.focus();
}

/* --- zoom ---------------------------------------------------------------- */

// Bring today into the middle of the day area, leaving the sticky row-header
// column clear, and put the Marker back on today so the row headers read as of
// now again. Both effects happen in one press. When the set period excludes
// today there is nowhere honest to scroll, so the control is inert until the
// period includes today again.
function todayInRange() {
  if (!data || !rangeStart || !rangeEnd) return false;
  var today = data.today ? udate(data.today) : rangeStart;
  return today >= rangeStart && today <= rangeEnd;
}

function updateTodayControl() {
  var todayBtn = document.getElementById("today");
  if (!todayBtn) return;
  // In a report the Today slot has nothing to act on, and it is where a Report
  // reset will go once the report's own state is worth resetting. It is
  // disabled - visibly unavailable and not focusable - and keeps its position.
  if (isReport) {
    todayBtn.disabled = true;
    todayBtn.setAttribute("aria-disabled", "true");
    todayBtn.classList.add("is-disabled");
    todayBtn.title = "Today applies to the grid";
    return;
  }
  var available = todayInRange();
  // Kept focusable and labelled; only its action is withdrawn, so a reader
  // still reaches it and hears that it is unavailable.
  todayBtn.disabled = false;
  todayBtn.setAttribute("aria-disabled", available ? "false" : "true");
  todayBtn.classList.toggle("is-disabled", !available);
  todayBtn.title = available ? "" : "Today is outside the plan's period";
}

// Put a day in the middle of the grid's visible day area, leaving the sticky
// Person column clear. The one rule goToToday and a press on the Minimap
// share, held in lib/minimap.mjs.
function scrollToDayCenter(index) {
  var left = centerScrollLeft(index, dayWidth(), scroller.clientWidth, headWidth());
  scroller.scrollLeft = clamp(left, 0, maxScrollLeft());
}

function maxScrollLeft() {
  return Math.max(0, scroller.scrollWidth - scroller.clientWidth);
}

function goToToday() {
  if (!data || !todayInRange()) return;
  var today = data.today ? udate(data.today) : rangeStart;
  var index = clamp(dayDiff(rangeStart, today), 0, DAYS - 1);
  setMarker(index);
  scrollToDayCenter(index);
}

function applyZoom(zoom) {
  if (!isZoom(zoom)) zoom = ZOOM_DEFAULT;
  // The Sprint zoom is shown but disabled until a cadence exists; if the
  // cadence is cleared while the view is on Sprint, step back to Week rather
  // than leaving a zoom the plan can no longer name.
  if (zoom === "sprint" && !sprintCadence) zoom = "week";
  // The report has no grid to redraw: its level is still the same zoom
  // control, but it sets the report's own remembered level and touches
  // nothing about the grid's geometry.
  if (isReport) {
    reportZoom = zoom;
    syncZoomButtons(zoom);
    return;
  }
  // Hold the Marker where it sits on screen while the scale changes.
  clearSelection();
  var sRect = scroller.getBoundingClientRect();
  var before = marker ? marker.getBoundingClientRect().left - sRect.left : 0;
  root.setAttribute("data-zoom", zoom);
  applyGridSpacing();
  updateDividerRules();
  syncZoomButtons(zoom);
  var after = marker ? marker.getBoundingClientRect().left - sRect.left : 0;
  scroller.scrollLeft += after - before;
  queueBlockLabels();
  updateMinimapWindow();
}

// Which of the four buttons reads as pressed, in either view.
function syncZoomButtons(zoom) {
  zoomButtons.forEach(function (b) {
    b.setAttribute("aria-pressed", b.getAttribute("data-zoom") === zoom ? "true" : "false");
  });
}

// The Sprint button never appears and disappears: it is always in the group and
// disabled until a cadence exists, with a title saying where to define one.
function syncZoomControls() {
  var sprintBtn = document.querySelector('.zoom__btn[data-zoom="sprint"]');
  if (!sprintBtn) return;
  var available = !!sprintCadence;
  sprintBtn.disabled = !available;
  sprintBtn.setAttribute("aria-disabled", available ? "false" : "true");
  sprintBtn.title = available ? "" : "Define sprints in Settings";
  // The active level is the grid's on the plan and the report's own on the
  // report, so clearing the cadence steps the right one back to Week.
  var active = isReport ? reportZoom : root.getAttribute("data-zoom");
  if (!available && active === "sprint") {
    applyZoom("week");
    persistView();
  }
}

function initZoom() {
  zoomButtons = Array.prototype.slice.call(document.querySelectorAll(".zoom__btn"));
  zoomButtons.forEach(function (b) {
    b.addEventListener("click", function () {
      if (b.disabled) return;
      applyZoom(b.getAttribute("data-zoom"));
      persistView();
      // The grid redraws itself from the zoom geometry, but a report names its
      // own bucket in its content, so it redraws to show the new level.
      if (isReport) render();
    });
  });
  var initial = isReport ? reportZoom : root.getAttribute("data-zoom");
  applyZoom(isZoom(initial) ? initial : ZOOM_DEFAULT);
}

/* --- row height ---------------------------------------------------------- */

// The top-bar pair that changes the drawn height of every row, drawn with
// vertical arrows. Each press moves it by one 8px step across 32..120; it is
// applied to the grid and stored in the view.
function initRowHeight() {
  var down = document.getElementById("row-decrease");
  var up = document.getElementById("row-increase");
  if (down) {
    down.addEventListener("click", function () {
      rowHeight = stepRowHeight(rowHeight, -1);
      applyRowHeight();
      render();
      persistView();
    });
  }
  if (up) {
    up.addEventListener("click", function () {
      rowHeight = stepRowHeight(rowHeight, 1);
      applyRowHeight();
      render();
      persistView();
    });
  }
  applyRowHeight();
}

/* --- grid spacing -------------------------------------------------------- */

// The top-bar pair that changes the drawn width of one day for the active zoom.
// Each press moves that zoom's own width by 1px across 2..48; the change is
// applied to the grid and stored in the view, so it survives a reload and a
// trip through another zoom.
function bumpGridSpacing(delta) {
  var zoom = root.getAttribute("data-zoom");
  if (!isZoom(zoom)) zoom = ZOOM_DEFAULT;
  var next = stepGridSpacing(gridSpacing[zoom], delta);
  if (next === null) return;
  clearSelection();
  gridSpacing[zoom] = next;
  applyGridSpacing();
  // A wider or narrower day changes how much room a block label has, so the
  // labels and the Minimap's window are remeasured. Nothing about a row's own
  // height changes, so the rows are not redrawn.
  queueBlockLabels();
  updateMinimapWindow();
  persistView();
}

function initGridSpacing() {
  var down = document.getElementById("spacing-decrease");
  var up = document.getElementById("spacing-increase");
  if (down) {
    down.addEventListener("click", function () { bumpGridSpacing(-1); });
  }
  if (up) {
    up.addEventListener("click", function () { bumpGridSpacing(1); });
  }
  applyGridSpacing();
}

/* --- Stack rail collapse ------------------------------------------------- */

// The Stack rail's folded state is a saved setting for the session only. This
// applies it: the board gains the collapsed track, the toggle announces the
// action and state it now has, the chevron turns to point the way the rail
// will move, and the match count appears only while folded and filtered. It
// writes nothing anywhere.
function syncStackToggle() {
  if (!boardEl || !stackToggle) return;
  var collapsed = stackCollapsed;
  boardEl.classList.toggle("is-collapsed", collapsed);
  // The toggle names the panel it folds, read from the panel's own label, so
  // the grid says Projects and a report says its reports.
  var panel = stackPanel ? stackPanel.getAttribute("aria-label") : null;
  stackToggle.setAttribute("aria-expanded", stackToggleExpanded(collapsed) ? "true" : "false");
  stackToggle.setAttribute("aria-label", stackToggleLabel(collapsed, panel));
  stackToggle.setAttribute("title", stackToggleLabel(collapsed, panel));
  if (stackChevron) {
    stackChevron.setAttribute("d", collapsed ? "M6 3l5 5-5 5" : "M10 3 5 8l5 5");
  }
  if (stackCount) {
    var count = stackMatchCount(collapsed, filterQuery, gridProjects.length);
    stackCount.hidden = count === null;
    stackCount.textContent = count === null ? "" : String(count);
  }
}

function setStackCollapsed(collapsed) {
  stackCollapsed = collapsed === true;
  syncStackToggle();
  // The timeline's width changes with the rail, so the block labels have new
  // room to measure. Nothing else on the grid moves.
  queueBlockLabels();
  persistView();
}

// A real button, toggled by a click - which Enter and Space also fire - and by
// no global shortcut.
function initStackToggle() {
  if (!stackToggle) return;
  stackToggle.addEventListener("click", function () {
    setStackCollapsed(!stackCollapsed);
  });
  syncStackToggle();
}

/* --- the Minimap --------------------------------------------------------- */

// The overview strip is a saved setting for the session only. It is drawn over
// the grid's bottom-right corner and is its own surface: a press on it - to
// drag the highlighted window or to move the view - never reaches the grid
// underneath, and the grid's own presses never reach it.
var minimapDrag = null;

// The area under the density curve: one point per day at that day's density,
// scaled so a fully allocated day reaches the top. A day past full is over the
// top and is clipped there, then marked by the over-allocation layer.
function minimapAreaPath(series, width, height) {
  var n = series.dayCount;
  if (!n) return "";
  var d = "M 0 " + height;
  for (var i = 0; i < n; i++) {
    var x = ((i + 0.5) / n) * width;
    var y = height - Math.min(series.slices[i].density, 1) * height;
    d += " L " + r4(x) + " " + r4(y);
  }
  return d + " L " + width + " " + height + " Z";
}

// The over-allocation runs: one full-height band per run of consecutive days
// whose used capacity is past their available capacity, so the crunch reads at
// the top of the scale and in the signal colour, distinct from merely busy.
function minimapOverPath(series, width, height) {
  var n = series.dayCount;
  if (!n) return "";
  var d = "";
  var i = 0;
  while (i < n) {
    if (!series.slices[i].over) { i++; continue; }
    var j = i;
    while (j + 1 < n && series.slices[j + 1].over) j++;
    var x0 = r4((i / n) * width);
    var x1 = r4(((j + 1) / n) * width);
    d += "M " + x0 + " " + height + " L " + x0 + " 0 L " + x1 + " 0 L " + x1 + " " + height + " Z ";
    i = j + 1;
  }
  return d.trim();
}

// Redraw the whole strip from the plan, the active Filter and the archive
// state: the same reading the grid draws from, so the two agree. The window is
// put back on top of the new area.
function renderMinimap() {
  if (!minimapEl || !data || isReport) return;
  var series = minimapDensity(data, filterQuery, filterScopes, showArchived);
  var fill = minimapEl.querySelector(".minimap__fill");
  var over = minimapEl.querySelector(".minimap__over");
  if (fill) fill.setAttribute("d", minimapAreaPath(series, 1000, 100));
  if (over) over.setAttribute("d", minimapOverPath(series, 1000, 100));
  // The highlight marks a stretch of a drawn axis. With the filter's empty
  // state there is no axis, so there is no window to draw.
  minimapEl.classList.toggle("is-empty", tl.classList.contains("is-empty"));
  updateMinimapWindow();
}

// The visible window follows a sideways scroll: its left edge and width are
// the same day arithmetic, read as a fraction of the plan's period.
function updateMinimapWindow() {
  if (isReport || !minimapEl || minimapEl.hidden || !data || !rangeStart || !DAYS) return;
  var node = minimapEl.querySelector(".minimap__window");
  if (!node) return;
  minimapEl.setAttribute("aria-valuemin", "0");
  minimapEl.setAttribute("aria-valuemax", String(Math.max(0, DAYS - 1)));
  if (tl.classList.contains("is-empty")) {
    minimapEl.setAttribute("aria-valuenow", "0");
    minimapEl.setAttribute("aria-valuetext", "Empty");
    node.style.left = "0%";
    node.style.width = "0%";
    return;
  }
  var win = visibleDayWindow(scroller.scrollLeft, scroller.clientWidth,
    headWidth(), dayWidth(), DAYS);
  node.style.left = (win.start / DAYS) * 100 + "%";
  node.style.width = (win.width / DAYS) * 100 + "%";
  var first = clamp(Math.floor(win.start), 0, DAYS - 1);
  var last = clamp(Math.ceil(win.start + win.width) - 1, first, DAYS - 1);
  minimapEl.setAttribute("aria-valuenow", String(first));
  minimapEl.setAttribute("aria-valuetext",
    "Showing " + fmtDay(addDays(rangeStart, first)) + " to " + fmtDay(addDays(rangeStart, last)));
}

// The strip is shown exactly while its toggle is on. Showing it draws it from
// the current reading; hiding it leaves the grid untouched.
function syncMinimap() {
  if (!minimapEl) return;
  var shown = minimapShown(minimapEnabled, isReport);
  minimapEl.hidden = !shown;
  if (!shown) return;
  renderMinimap();
}

function minimapTrackDay(clientX) {
  var rect = minimapEl.getBoundingClientRect();
  return trackDayAt(clientX, rect.left, rect.width, DAYS);
}

function centerMinimapAt(clientX) {
  var left = centerScrollLeft(minimapTrackDay(clientX), dayWidth(),
    scroller.clientWidth, headWidth());
  scroller.scrollLeft = clamp(left, 0, maxScrollLeft());
}

// A press on the highlighted window drags it: the pointer's travel across the
// strip's width is read as days across the whole range and turned into scroll
// by the same day width the grid draws with. A press anywhere else on the track
// moves the view to the day under the pointer, and dragging the track scrubs.
function onMinimapPointerDown(e) {
  if (e.button !== 0 && e.pointerType === "mouse") return;
  e.preventDefault();
  e.stopPropagation();
  var windowEl = minimapEl.querySelector(".minimap__window");
  if (windowEl && e.target !== minimapEl && windowEl.contains(e.target)) {
    minimapDrag = { mode: "window", startX: e.clientX, startScroll: scroller.scrollLeft };
  } else {
    minimapDrag = { mode: "track" };
    centerMinimapAt(e.clientX);
  }
  try { minimapEl.setPointerCapture(e.pointerId); } catch (err) { /* synthetic input */ }
}

function onMinimapPointerMove(e) {
  if (!minimapDrag) return;
  if (minimapDrag.mode === "track") { centerMinimapAt(e.clientX); return; }
  var rect = minimapEl.getBoundingClientRect();
  var left = dragScrollLeft(minimapDrag.startScroll, e.clientX - minimapDrag.startX,
    rect.width, DAYS, dayWidth());
  scroller.scrollLeft = clamp(left, 0, maxScrollLeft());
}

function onMinimapPointerUp(e) {
  minimapDrag = null;
  try {
    if (minimapEl.hasPointerCapture(e.pointerId)) minimapEl.releasePointerCapture(e.pointerId);
  } catch (err) { /* ignored */ }
}

// The focused strip is a keyboard scrollbar too: Left and Right move a day,
// Home and End jump to the ends, and Enter, Space and the Page keys move a
// screenful, all through the same scroll arithmetic the pointer uses.
function onMinimapKeyDown(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  var key = e.key === "Spacebar" ? " " : e.key;
  var next = minimapKeyScroll(key, scroller.scrollLeft, dayWidth(),
    scroller.clientWidth, headWidth(), maxScrollLeft());
  if (next === null) return;
  e.preventDefault();
  scroller.scrollLeft = next;
  updateMinimapWindow();
}

function initMinimap() {
  if (!minimapEl) return;
  minimapEl.addEventListener("pointerdown", onMinimapPointerDown);
  minimapEl.addEventListener("pointermove", onMinimapPointerMove);
  minimapEl.addEventListener("pointerup", onMinimapPointerUp);
  minimapEl.addEventListener("pointercancel", onMinimapPointerUp);
  minimapEl.addEventListener("keydown", onMinimapKeyDown);
  syncMinimap();
}

/* --- render -------------------------------------------------------------- */

// The empty result: it names what was typed, says what was searched and
// offers a way out. A typed term names its field; a term whose prefix named no
// field was searched as text, so it is named back with the hint that the
// prefix may have meant a field. The filter is still on, so the field stays as
// it is.
function buildEmptyState() {
  var term = parseFilterTerm(filterQuery);
  var box = el("div", "filter-empty");
  var line = el("div", "filter-empty__line");
  line.appendChild(document.createTextNode("Nothing matches "));
  var typed = el("b");
  var hint = el("p", "filter-empty__hint");
  if (term.kind === "field") {
    typed.textContent = term.value;
    line.appendChild(typed);
    line.appendChild(document.createTextNode(" in " + fieldLabel(term.fields) + "."));
    hint.textContent = "A typed term searches only the field it names; Look in is not used.";
  } else if (term.unknownPrefix) {
    typed.textContent = filterQuery.trim();
    line.appendChild(typed);
    line.appendChild(document.createTextNode(" in " + searchedAreas(filterScopes) + "."));
    hint.textContent = unknownFieldHint(term.unknownPrefix);
  } else {
    typed.textContent = filterQuery.trim();
    line.appendChild(typed);
    line.appendChild(document.createTextNode(" in " + searchedAreas(filterScopes) + "."));
    hint.textContent = "Check the spelling, or switch off a lookup area you do not need.";
  }
  box.appendChild(line);
  box.appendChild(hint);
  box.appendChild(button("btn-ghost", "Clear the filter", function () { clearFilter(); }));
  return box;
}

/* --- the report's own content ------------------------------------------- */

// A report figure, one decimal, with a middot for a value too small to read -
// the convention the mockup's tables drew.
function reportPercent(fraction) {
  return Math.round((Number(fraction) || 0) * 100) + "%";
}

// A named thing's cell: the palette swatch its colour slot names, then the
// name. No slot means no swatch rather than a wrong one.
function reportNameCell(name, slot) {
  var span = el("span", "report-name");
  if (Number.isInteger(slot) && slot >= 0 && slot < SLOT_COUNT) {
    var swatch = el("span", "report-name__swatch");
    swatch.style.background = activeColour(slot);
    span.appendChild(swatch);
  }
  span.appendChild(document.createTextNode(name));
  return span;
}

// One tag, drawn as a chip in a tag view's chooser. Its own colour slot is the
// colour-by-key feature's, and a tag without one is left plain - the swatch is
// what names a tag's colour. The by-tag view's two rows draw this one chip:
// given a choice it is a toggle instead of a plain mark, and
// its state rides on the element as a whole - `data-state` for the drawing,
// `aria-pressed` for everything else - so selected and not selected are read
// off the chip rather than off its colour. A selected chip's fill is the same
// ink whatever colour the tag has; the swatch keeps carrying the colour.
function reportTagChip(tag, slot, choice) {
  var coloured = Number.isInteger(slot) && slot >= 0 && slot < SLOT_COUNT;
  var chip = choice ? el("button", "report-tag report-tag--choice") : el("span", "report-tag");
  if (choice) {
    chip.type = "button";
    chip.setAttribute("data-state", choice.state);
    chip.setAttribute("aria-pressed", choice.state === "on" ? "true" : "false");
    if (choice.name) chip.setAttribute("aria-label", choice.name);
    if (choice.focusKey) chip.setAttribute("data-report-tag-chip", choice.focusKey);
    chip.addEventListener("click", choice.onClick);
  }
  if (coloured) {
    var swatch = el("span", "report-tag__swatch");
    swatch.style.background = activeColour(slot);
    chip.appendChild(swatch);
  }
  chip.appendChild(document.createTextNode(tag));
  return chip;
}

// A record's assigned tags as a By record table's Tags cell draws them: the
// text the record stores - `api:Lunar:80` - with the colour slot of the identity
// it groups under, and the whole stored text as the chip's tooltip. A record
// carrying none reads as the quiet `none` chip.
function reportTagList(tags, labels) {
  if (!tags || tags.length === 0) {
    var none = el("span", "report-tag report-tag--none");
    none.textContent = "none";
    return none;
  }
  var wrap = el("span", "report-tags");
  tags.forEach(function (tag, i) {
    var slot = Object.prototype.hasOwnProperty.call(tagSlotMap, tag) ? tagSlotMap[tag] : null;
    var text = labels && labels[i] ? labels[i] : tag;
    var chip = reportTagChip(text, slot);
    chip.title = text;
    wrap.appendChild(chip);
  });
  return wrap;
}

function reportNumCell(value) {
  return { text: reportFigure(value), cls: "report-table__num" };
}

// A whole-number count, as the Tag catalog prints one, or the dash a level a
// tag never appears at reads as. Never a 0 there: a 0 under People for a
// project-only tag would read as a fault rather than as the fact it is.
function reportCountCell(value) {
  var count = Math.round(Number(value) || 0);
  return { text: count > 0 ? String(count) : "-", cls: "report-table__num" };
}

// The column carrying each row's total is marked the way the Total row is: the
// same weight, with no rule of its own. The header and the cells take the one
// class, which is the class the stylesheet marks.
var REPORT_TOTAL_COL = "report-table__num report-table__total";

// The table column heads explain themselves on hover. Both By tag measures
// share the Of plan wording; the Total column changes meaning with the measure.
var REPORT_TOTAL_FTE_TITLE = "Total FTE-days over the period.";
var REPORT_TOTAL_ALLOC_TITLE = "Share of the capacity the plan offers over the period; 100% is full capacity and above 100% is over-allocation.";
var REPORT_TOTAL_COST_TITLE = "Total Cost of rated work over the period.";
var REPORT_TOTAL_OFFER_TITLE = "Share of what is offered over the period; a row is the person's own offer, Total is the matching people's offer, and above 100% is over-allocation.";
var REPORT_OF_PLAN_TITLE = "Share of the plan's total FTE-days.";
var REPORT_OF_PLAN_COST_TITLE = "Share of the plan's total rated Cost.";
var REPORT_OF_OFFER_TITLE = "The person's FTE-days against the FTE-days they offer over the period";
var REPORT_OF_OFFER_COST_TITLE = "Assigned Cost against offered capacity valued at each Person's Daily rate.";

function reportTotalCell(value) {
  return { text: reportFigure(value), cls: REPORT_TOTAL_COL };
}

// One cost figure as a table cell: a whole grouped number without the ISO
// code (the Cost report heading states the Currency once), `No rate` where the
// row has no rated work, and the quiet partial mark in the signal colour when
// only part of the row is rated.
function reportCostCell(value, options) {
  var opts = options || {};
  var cls = opts.total ? REPORT_TOTAL_COL : "report-table__num";
  if (opts.noRate) {
    return { text: NO_RATE_TEXT, cls: cls + " cost-no-rate", title: opts.title || "" };
  }
  if (opts.rated === false) return { text: "-", cls: cls };
  var text = formatCostAmount(value);
  if (opts.partial) {
    var box = el("span", "cost-figure");
    var mark = el("span", "partial-mark");
    mark.textContent = COST_PARTIAL_MARK;
    mark.setAttribute("aria-hidden", "true");
    box.appendChild(mark);
    box.appendChild(document.createTextNode(text));
    return {
      node: box,
      cls: cls + " cost-partial",
      title: opts.title || COST_PARTIAL_TITLE
    };
  }
  return { text: text, cls: cls, title: opts.title || "" };
}

function reportCostTotalCell(row, title) {
  if (!row || row.costRated !== true) {
    return reportCostCell(0, { total: true, noRate: true, title: "No work in this row is rated." });
  }
  return reportCostCell(row.costTotal, {
    total: true,
    partial: row.costPartial === true,
    title: row.costPartial === true ? (title || COST_PARTIAL_TITLE) : (title || REPORT_TOTAL_COST_TITLE)
  });
}

// A share cell that can carry the quiet partial mark beside a percentage, as
// the By person Cost total's Of offer does when some matching work is unrated.
function reportPercentCostCell(fraction, partial, title) {
  var cls = "report-table__num";
  if (fraction === null || fraction === undefined) return { text: "-", cls: cls };
  var text = reportPercent(fraction);
  if (!partial) return { text: text, cls: cls };
  var box = el("span", "cost-figure");
  var mark = el("span", "partial-mark");
  mark.textContent = COST_PARTIAL_MARK;
  mark.setAttribute("aria-hidden", "true");
  box.appendChild(mark);
  box.appendChild(document.createTextNode(text));
  return { node: box, cls: cls + " cost-partial", title: title || COST_PARTIAL_TITLE };
}

// One share of an offer, as a cell: the whole percentage the app prints for a
// percentage everywhere else. Whether it is over-allocation is read off that
// same whole figure, exactly as the grid reads a row head's assigned figure
// against the person's availability, so the number and the colour can never
// disagree. A bucket the person offers nothing in has no share to state: it
// reads as the dash a figure with no value reads as, never as Infinity or a
// 0% that would claim they filled nothing.
function reportShareCell(value, totalColumn) {
  var cls = totalColumn ? REPORT_TOTAL_COL : "report-table__num";
  var shown = reportSharePercent(value);
  if (shown === null) return { text: "-", cls: cls };
  return { text: shown + "%", cls: shown > 100 ? cls + " is-over" : cls };
}

// A horizontal scrollport is reached by keyboard as well as by wheel or touch,
// so it carries a tab stop, a labelled region role and the stylesheet's focus
// ring. Only the element that actually scrolls is marked.
function reportScrollport(node, label) {
  node.setAttribute("tabindex", "0");
  node.setAttribute("role", "region");
  node.setAttribute("aria-label", label);
  return node;
}

// A report definition or explanation is exposed to assistive technology and to
// keyboard focus as well as to the native hover tooltip: the element points at
// an off-screen copy of the same words, and where it is not natively focusable
// it takes a tab stop so focus reaches the explanation. The copy sits outside
// the table, so the table's own text and layout stay exactly as drawn.
var reportDefinitionSeq = 0;
function addReportDefinition(host, node, text) {
  var id = "report-def-" + (++reportDefinitionSeq);
  var desc = el("span", "");
  desc.id = id;
  desc.textContent = text;
  host.appendChild(desc);
  var existing = node.getAttribute("aria-describedby");
  node.setAttribute("aria-describedby", existing ? existing + " " + id : id);
  var tag = node.tagName;
  if (!node.hasAttribute("tabindex") && tag !== "BUTTON" && tag !== "A" && tag !== "INPUT" &&
      tag !== "SELECT" && tag !== "TEXTAREA") {
    node.setAttribute("tabindex", "0");
  }
}

// One table. The first column is sticky so a wide matrix keeps its names, and
// every numeric column is right-aligned to its own figures. A view whose table
// is narrower than the report names a modifier: the frame wears it too, so the
// border hugs the columns it holds rather than stretching past them.
function reportTable(headers, rows, modifier, cols, scrollLabel) {
  var wrap = el("div", "report-tablewrap" + (modifier ? " report-tablewrap--" + modifier : ""));
  if (scrollLabel) reportScrollport(wrap, scrollLabel);
  var table = el("table", "report-table" + (modifier ? " report-table--" + modifier : ""));
  var pendingDefinitions = [];
  function describe(node, text) {
    if (!text) return;
    var id = "report-def-" + (++reportDefinitionSeq);
    pendingDefinitions.push({ id: id, text: text });
    var existing = node.getAttribute("aria-describedby");
    node.setAttribute("aria-describedby", existing ? existing + " " + id : id);
    var tag = node.tagName;
    if (!node.hasAttribute("tabindex") && tag !== "BUTTON" && tag !== "A" && tag !== "INPUT" &&
        tag !== "SELECT" && tag !== "TEXTAREA") {
      node.setAttribute("tabindex", "0");
    }
  }
  // A shared column plan: the colgroup and fixed layout pin each column to one
  // width the tables beside it share, so their edges line up figure for figure.
  if (Array.isArray(cols) && cols.length) {
    table.classList.add("report-table--cols");
    var group = el("colgroup");
    cols.forEach(function (cls) { group.appendChild(el("col", cls)); });
    table.appendChild(group);
  }
  var thead = el("thead");
  var hrow = el("tr");
  headers.forEach(function (h) {
    var th = el("th", h.cls || "");
    th.setAttribute("scope", "col");
    th.textContent = h.text;
    if (h.title) {
      th.title = h.title;
      describe(th, h.title);
    }
    hrow.appendChild(th);
  });
  thead.appendChild(hrow);
  table.appendChild(thead);
  var tbody = el("tbody");
  rows.forEach(function (row) {
    var tr = el("tr", row.cls || "");
    row.cells.forEach(function (cell) {
      var td = el("td", cell.cls || "");
      if (cell.colSpan) td.colSpan = cell.colSpan;
      if (cell.node) td.appendChild(cell.node);
      else td.textContent = cell.text == null ? "" : cell.text;
      if (cell.title) {
        td.title = cell.title;
        describe(td, cell.title);
      }
      if (cell.description) describe(td, cell.description);
      if (Array.isArray(cell.definitions)) {
        cell.definitions.forEach(function (def) { describe(def.node, def.text); });
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  if (pendingDefinitions.length) {
    var host = el("div", "sr-only");
    host.setAttribute("data-report-definitions", "");
    pendingDefinitions.forEach(function (entry) {
      var desc = el("span", "");
      desc.id = entry.id;
      desc.textContent = entry.text;
      host.appendChild(desc);
    });
    wrap.appendChild(host);
  }
  return wrap;
}

function reportSection(title, sub, controls) {
  var sec = el("section", "report__section");
  var heading = el("h2", "report__heading");
  heading.textContent = title;
  var note = el("p", "report__sub");
  note.textContent = sub;
  // A merged view passes its measure/mode switches: they sit at the top-right
  // of the view header, top-aligned with the title and right-aligned with the
  // content below, while the title and subtitle stay left and never overlap
  // them. Every other view keeps the plain heading-then-subtitle layout.
  if (controls) {
    var header = el("div", "report__header");
    header.appendChild(heading);
    header.appendChild(controls);
    header.appendChild(note);
    sec.appendChild(header);
  } else {
    sec.appendChild(heading);
    sec.appendChild(note);
  }
  return sec;
}

/* The line under a figure view's content: the fact about the figures that
 * neither the heading nor the column heads say. Only the views whose figures
 * are net of absences carry it; the two count-only views carry no line, and
 * which views carry it is pinned by a test rather than by copy-paste. Only one
 * view shows at a time, so it is on screen once. */
function reportAbsencesNote() {
  var note = el("p", "report__note");
  note.textContent = "Absences are left out.";
  return note;
}

/* --- the chart, hand-drawn SVG in the app's own tokens ------------------ */

function svgNode(tag, attrs, text) {
  var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.keys(attrs || {}).forEach(function (key) {
    if (attrs[key] != null) node.setAttribute(key, attrs[key]);
  });
  if (text != null) node.textContent = text;
  return node;
}

// A whole-number ceiling a chart can divide cleanly is the module's own rule
// (public/lib/chart.mjs), beside the geometry, the paths and the ruler.

// How far beside the rule its label starts, and how far below the plot's top
// its baseline sits: the same small inset and hairline weight the grid's axis
// band and the chart's own ticks use.
var REPORT_MILESTONE_LABEL_INSET = 4;
var REPORT_MILESTONE_LABEL_DROP = 12;

// The chart label's own font measure, read once per pass from the body's font
// stack at the stylesheet's 10px label size, so the fit is decided in the same
// pixels the SVG text is drawn in.
function reportChartMilestoneMeasure() {
  var style = window.getComputedStyle(document.body);
  return labelMeasurer("10px " + style.fontFamily);
}

// The milestones on a report plot: one quiet vertical rule at each date the
// view leaves a milestone on, in that milestone's own palette colour, with its
// name beside the rule's top. The marks are the grid's own (milestoneMarkList,
// one per visible date and none off the plan period), and the one Milestones
// switch decides whether the grid or any report plot draws them, so neither
// surface can disagree about which milestones are shown. A date the plot does
// not hold draws nothing.
//
// A milestone is an annotation, so its rule takes the band's place in the paint
// order: over the grid and the capacity's quiet fill, under the data ink and
// under the ruler and the readout's paper. The paper is opaque, so a reading in
// the plot's corner stays legible over a rule beneath it and the rule is simply
// interrupted there rather than fighting the figure it annotates. Its label is
// fitted through the grid's own truncation rule - one label per rule, never
// crossing the next rule's x or the plot's right edge, cut with an ellipsis
// where needed and left off for a bare rule when no cut fits - and keeps the
// full label in both the rule's and the label's hover title.
function reportChartMilestones(svg, buckets, geom) {
  var rules = chartMilestoneRules(milestoneMarkList, milestonesDrawn(), buckets, geom);
  if (!rules.length) return;
  // The grid's slot rule measures room from one mark's position to the next
  // mark's (or the axis end); for the plot those positions are the rules' own
  // x coordinates, so dayWidth 1 turns the same rule into pixel room.
  var slots = milestoneAxisSlots(rules.map(function (rule) {
    return {
      date: rule.mark.date,
      i: rule.x,
      colour: rule.mark.colour,
      name: rule.mark.name,
      count: rule.mark.count
    };
  }), {
    dayWidth: 1,
    dayCount: geom.left + geom.plotW,
    inset: REPORT_MILESTONE_LABEL_INSET,
    widthOf: reportChartMilestoneMeasure()
  });
  rules.forEach(function (rule, index) {
    var line = svgNode("line", {
      x1: rule.x, x2: rule.x, y1: geom.top, y2: geom.top + geom.plotH,
      class: "report-chart__milestone"
    });
    line.style.setProperty("--milestone", "var(--proj-" + rule.mark.colour + ")");
    // Named on hover and to a screen reader in the axis band's own words: the
    // milestone's name, its date, and how many others share the date.
    var full = milestoneLabel(rule.mark);
    line.appendChild(svgNode("title", null, full));
    svg.appendChild(line);
    var slot = slots[index];
    if (!slot || !slot.label) return;
    var label = svgNode("text", {
      x: rule.x + REPORT_MILESTONE_LABEL_INSET,
      y: geom.top + REPORT_MILESTONE_LABEL_DROP,
      class: "report-chart__milestone-label"
    }, slot.label);
    label.appendChild(svgNode("title", null, full));
    svg.appendChild(label);
  });
}

// The allocation chart's legend: the allocation line's ink and the capacity
// roof's quiet band, each named beside its swatch.
function reportAllocationLegend() {
  var legend = el("div", "report-area__legend");
  [
    { label: "Allocation", cls: "report-area__swatch report-area__swatch--ink" },
    { label: "Capacity", cls: "report-area__swatch report-area__swatch--band" }
  ].forEach(function (entry) {
    var item = el("span", "report-area__legend-item");
    item.appendChild(el("i", entry.cls));
    item.appendChild(document.createTextNode(entry.label));
    legend.appendChild(item);
  });
  return legend;
}

// The report's four headline figures for Utilisation: the
// matching People's allocated and offered FTE-days, their utilisation as the
// whole percentage everywhere else prints, and the headroom between them. A
// period with no offered capacity has no utilisation to divide and reads as the
// dash; a negative headroom is the over-allocation its magnitude states, in the
// signal treatment the report's over-allocation marks wear.
function reportAllocationStats(stats) {
  var strip = el("div", "report-stats");
  var over = stats.headroom < -1e-9;
  function add(key, label, value, unit, isOver) {
    var item = el("div", "report-stat" + (isOver ? " is-over" : ""));
    item.setAttribute("data-stat", key);
    var name = el("span", "report-stat__label");
    name.textContent = label;
    var figure = el("span", "report-stat__value");
    figure.appendChild(document.createTextNode(value));
    if (unit) {
      var unitNode = el("span", "report-stat__unit");
      unitNode.textContent = unit;
      figure.appendChild(unitNode);
    }
    item.appendChild(name);
    item.appendChild(figure);
    strip.appendChild(item);
  }
  add("allocated", "Allocated", chartFigure(stats.allocated), "FTE-days", false);
  add("offered", "Offered capacity", chartFigure(stats.offered), "FTE-days", false);
  var utilisation = reportSharePercent(stats.utilisation);
  add("utilisation", "Utilisation", utilisation === null ? "-" : utilisation + "%", "",
    utilisation !== null && utilisation > 100);
  add("headroom", "Headroom", chartFigure(over ? -stats.headroom : Math.max(stats.headroom, 0)),
    over ? "FTE-days over" : "FTE-days", over);
  return strip;
}

// The allocation chart itself: one SVG drawn at the card's measured width in
// CSS pixels, in the report's area-chart language. The capacity offered is a
// quiet roof band under a solid edge, the allocation a clear line over a soft
// area beneath it, and any allocation above the roof a signal hatch so
// over-allocation is visible without clipping its values on the friendly scale.
//
// Reading it is the ruler's job, over the pointer or the keyboard: it snaps to
// the nearest bucket's centre and a readout fixed in the plot's bottom-left
// corner states that bucket's label, its allocated and capacity FTE-days, the
// share between them and the free or over amount. Both are put away when the
// pointer leaves the plot or the chart loses focus, and the readout's words are
// announced through the caller's live region.
function buildAllocationChart(chart, model, live) {
  var buckets = chart.buckets;
  var labels = buckets.map(function (b) { return b.label; });
  var peak = buckets.reduce(function (m, b) {
    return Math.max(m, b.capacity, b.alloc);
  }, 0);
  var max = chartCeiling(peak);
  var ticks = areaYTicks(max);
  var chartHeight = AREA_CHART.allocationHeight;
  var drawn = 0;

  function draw(width) {
    var geom = chartGeometry(width, chartHeight, AREA_CHART.pad, buckets.length, max);
    var svg = svgNode("svg", {
      viewBox: "0 0 " + width + " " + chartHeight,
      width: width,
      height: chartHeight,
      class: "report-chart report-area__chart report-allocation__chart",
      role: "group",
      tabindex: "0",
      "aria-label": "Utilisation over " + reportBucketLabel(reportZoom).toLowerCase()
    });
    // The over-allocation hatch: signal lines over a soft signal wash, defined
    // once per drawn chart and referenced by the over-capacity shape.
    var hatchId = "pact-allocation-hatch";
    var defs = svgNode("defs");
    var pattern = svgNode("pattern", {
      id: hatchId, width: 6, height: 6,
      patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)"
    });
    pattern.appendChild(svgNode("rect", { width: 6, height: 6, class: "report-chart__hatch-fill" }));
    pattern.appendChild(svgNode("line", { x1: 0, y1: 0, x2: 0, y2: 6, class: "report-chart__hatch-line" }));
    defs.appendChild(pattern);
    svg.appendChild(defs);

    svg.appendChild(svgNode("path", {
      d: chartAreaPath(buckets, geom, "capacity"), class: "report-chart__band"
    }));
    reportAreaAxis(svg, geom, ticks, labels, chartHeight);
    reportChartMilestones(svg, model.buckets, geom);
    svg.appendChild(svgNode("path", {
      d: chartAreaPath(buckets, geom, "alloc"), class: "report-chart__alloc-band"
    }));
    var overPath = chartOverPath(buckets, geom);
    if (overPath) {
      svg.appendChild(svgNode("path", {
        d: overPath, class: "report-chart__over", fill: "url(#" + hatchId + ")"
      }));
    }
    svg.appendChild(svgNode("path", {
      d: chartLinePath(buckets, geom, "capacity"), class: "report-chart__cap"
    }));
    svg.appendChild(svgNode("path", {
      d: chartLinePath(buckets, geom, "alloc"), class: "report-chart__alloc"
    }));

    // The ruler and its readout: drawn once, shown by a class on the chart
    // while someone is reading. The readout is a group of its own, kept down in
    // the plot's left corner by the baseline - fixed there, so it never covers
    // the roof it describes and never flickers between two positions. Its place
    // is set on each showing, from the words' own measured box.
    var rule = svgNode("line", {
      class: "report-chart__rule", y1: geom.top, y2: geom.top + geom.plotH
    });
    var readout = svgNode("g", { class: "report-chart__readout" });
    var box = svgNode("rect", { class: "report-chart__readout-box" });
    var words = svgNode("text", { class: "report-chart__readout-text", x: 6, y: 13 });
    readout.appendChild(box);
    readout.appendChild(words);
    svg.appendChild(rule);
    svg.appendChild(readout);

    var index = null;
    function show(i) {
      if (i < 0 || i >= buckets.length) return hide();
      index = i;
      var x = chartX(i, geom);
      rule.setAttribute("x1", x);
      rule.setAttribute("x2", x);
      words.textContent = chartReadout(buckets[i]);
      // Shown before it is measured: an undisplayed group measures as nothing.
      svg.classList.add("is-reading");
      var paper = chartReadoutBox(words.getBBox());
      var at = chartReadoutAt(geom, paper);
      box.setAttribute("x", paper.x);
      box.setAttribute("y", paper.y);
      box.setAttribute("width", paper.width);
      box.setAttribute("height", paper.height);
      readout.setAttribute("transform", "translate(" + at.x + " " + at.y + ")");
      if (live) live.textContent = words.textContent;
    }
    function hide() {
      index = null;
      svg.classList.remove("is-reading");
      if (live) live.textContent = "";
    }

    svg.addEventListener("pointermove", function (ev) {
      var frame = svg.getBoundingClientRect();
      if (!frame.width || !frame.height) return;
      var x = (ev.clientX - frame.left) * (width / frame.width);
      var y = (ev.clientY - frame.top) * (chartHeight / frame.height);
      if (!chartInPlot(x, y, geom)) return hide();
      show(chartNearestIndex(x, geom));
    });
    svg.addEventListener("pointerleave", hide);
    svg.addEventListener("blur", hide);
    svg.addEventListener("focus", function () { if (index === null && buckets.length) show(0); });
    svg.addEventListener("keydown", function (ev) {
      var i = chartKeyIndex(ev.key, index, buckets.length);
      if (i === null) return;
      ev.preventDefault();
      show(i);
    });
    host.replaceChildren(svg);
    drawn = width;
  }

  var host = el("div", "report-area__plot");
  function fit(force) {
    var width = Math.round(host.clientWidth);
    if (width > 0 && (force === true || width !== drawn)) draw(width);
  }

  draw(AREA_CHART.width);
  if (reportChartResize) {
    reportChartFits.set(host, fit);
    reportChartResize.observe(host);
  } else {
    window.requestAnimationFrame(fit);
  }
  return host;
}

// One Utilisation card: the same bordered area card head,
// measured-width plot, live region and swatch-and-name legend the report's
// other charts wear.
function reportAllocationCard(chart, model) {
  var card = el("article", "report-card report-area report-allocationcard");
  card.appendChild(reportTagCardHead({ label: "Capacity vs allocation" }, function () {
    return {
      kind: "utilisation",
      wording: plotExportWording({
        report: "allocation",
        zoom: reportZoom,
        range: data ? data.range : null
      }),
      buckets: model.buckets,
      chart: chart,
      palette: activePalette,
      milestones: { on: milestonesDrawn(), marks: milestoneMarkList }
    };
  }));
  var body = el("div", "report-area__body");
  var live = el("p", "report-chart__live");
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  body.appendChild(buildAllocationChart(chart, model, live));
  body.appendChild(live);
  body.appendChild(reportAllocationLegend());
  card.appendChild(body);
  return card;
}

/* --- the report page ----------------------------------------------------- */

/* The report's own content: one of its six reports at a time, from the plan the
 * Filter and the rail's sort leave. The figures come from
 * public/lib/report-content.mjs, which reads the app's own working-day rule, so
 * the report and the grid agree by construction. The one thing the report
 * writes is the tags a tag view does not list - the shared chips' choice and
 * the By tag report's own People-level choice, stored in the plan like the
 * holidays. The rail is drawn beside it and lists
 * those six reports - the plan's own panel, folded by the same control and
 * remembering the same collapsed state. */
function renderReport() {
  tl.classList.add("is-report");
  // The panel is drawn whatever the Filter leaves, so an empty result never
  // strands the owner in a view with no way to another.
  drawReportNav();

  // The grid maps its assignments to Dates and clamped indices; the report's
  // rule reads the raw ISO records, so it is handed the plan's own shape.
  var view = {
    projects: gridProjects,
    people: gridPeople,
    assignments: gridAssignments.map(function (a) { return a.raw; })
  };

  // The Filter reaches the report too: an empty result is the grid's own empty
  // state rather than an empty table.
  if (filterQuery.trim() !== "" && filterIsEmpty(view)) {
    tl.classList.add("is-empty");
    tl.appendChild(buildEmptyState());
    return;
  }
  tl.classList.remove("is-empty");

  var model = reportContent(view, data, {
    zoom: reportZoom,
    sprints: sprintList,
    tagSlots: tagSlotMap,
    catalogLevel: reportCatalogLevel
  });

  var box = el("div", "report");

  // One view in the main area: the panel's selection decides, and nothing is
  // drawn beside it.
  box.appendChild(reportViewSection(model));

  tl.appendChild(box);
}

/* --- the report's rail ---------------------------------------------------- */

// The report's navigation panel: one row per view, in the list's own order, the
// row of the view showing marked current the way the Plan/Report switch marks a
// page - the app's one treatment for "this is the one showing". The panel is
// the plan's own; this only fills its list.
function drawReportNav() {
  if (!reportViewsList) return;
  reportViewsList.innerHTML = "";
  REPORT_VIEWS.forEach(function (entry) {
    var row = el("li", "stack__row");
    var item = el("button", "stack__item report-nav__item");
    item.type = "button";
    if (entry.key === reportView) item.setAttribute("aria-current", "true");
    var name = el("span", "stack__name");
    name.textContent = entry.label;
    item.appendChild(name);
    // A click's detail is 0 when the keyboard made the press and non-zero when
    // a pointer did, which is what decides whether focus is put back below.
    item.addEventListener("click", function (e) {
      selectReportView(entry.key, e.detail === 0);
    });
    row.appendChild(item);
    reportViewsList.appendChild(row);
  });
}

// A press on a row draws that view alone and remembers the choice as a view
// setting, like the Zoom, so a reload and a return from the plan resume here.
// Only a keyboard press has focus put back: the redraw takes the pressed row
// with it, so the keyboard would otherwise be dropped, but a pointer press is
// no instruction to move the focus a mouse user left on the row they pressed -
// and the refocused row would wear the keyboard's ring over the view it marks.
function selectReportView(key, pressedWithKeyboard) {
  var next = normalizeReportView(key);
  if (next === reportView) return;
  reportView = next;
  render();
  // The list is redrawn with the selection in its new place, so the pressed row
  // is gone: the keyboard is put back on the row that is now current.
  if (pressedWithKeyboard) {
    var current = reportViewsList.querySelector("[aria-current]");
    if (current) current.focus();
  }
  // A new view opens at its own top rather than at the old one's scroll.
  scroller.scrollTop = 0;
  persistView();
}

// A merged report's two lean report controls: Measure first
// (FTE-days or Allocation), then Table or Area. Both wear the Plan/Report
// switch's shape at the chip row's compact type and wrap together on narrow
// widths. Each is a group of native buttons carrying its pressed state, so
// mouse and keyboard operate the same controls.
function reportModeSwitch(label, attr, entries, active, onSelect) {
  var group = el("div", "report-mode");
  if (entries.length !== 2) group.classList.add("report-mode--" + entries.length);
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  group.setAttribute("title", label);
  entries.forEach(function (entry) {
    var btn = el("button", "report-mode__btn");
    btn.type = "button";
    btn.setAttribute(attr, entry[0]);
    btn.setAttribute("aria-pressed", active === entry[0] ? "true" : "false");
    btn.textContent = entry[1];
    btn.addEventListener("click", function (e) { onSelect(entry[0], e.detail === 0); });
    group.appendChild(btn);
  });
  return group;
}

function reportTagMeasureSwitch() {
  return reportModeSwitch("Measure", "data-measure",
    [["fte", "FTE-days"], ["allocation", "Allocation"], ["cost", "Cost"]],
    reportTagMeasure, selectReportTagMeasure);
}

function reportTagModeSwitch() {
  return reportModeSwitch("Display", "data-mode",
    [["table", "Table"], ["area", "Area"]],
    reportTagMode, selectReportTagMode);
}

// The one control group each merged view puts at the top-right of its header,
// measure first and mode second. By person is Table-only, so it passes its
// measure switch alone.
function reportSwitchGroup() {
  var controls = el("div", "report-tagcontrols");
  [].slice.call(arguments).forEach(function (switcher) {
    if (switcher) controls.appendChild(switcher);
  });
  return controls;
}

function reportTagLevelSwitch() {
  var group = reportModeSwitch("Level", "data-tag-level",
    [["projects", "Projects"], ["people", "People"]],
    reportTagLevel, selectReportTagLevel);
  group.classList.add("report-mode--level");
  return group;
}

function reportTagControls() {
  return reportSwitchGroup(reportTagLevelSwitch(), reportTagMeasureSwitch(), reportTagModeSwitch());
}

function reportProjectMeasureSwitch() {
  return reportModeSwitch("Measure", "data-measure",
    [["fte", "FTE-days"], ["allocation", "Allocation"], ["cost", "Cost"]],
    reportProjectMeasure, selectReportProjectMeasure);
}

function reportProjectModeSwitch() {
  return reportModeSwitch("Display", "data-mode",
    [["table", "Table"], ["area", "Area"]],
    reportProjectMode, selectReportProjectMode);
}

function reportProjectControls() {
  return reportSwitchGroup(reportProjectMeasureSwitch(), reportProjectModeSwitch());
}

function reportPersonMeasureSwitch() {
  return reportModeSwitch("Measure", "data-measure",
    [["fte", "FTE-days"], ["allocation", "Allocation"], ["cost", "Cost"]],
    reportPersonMeasure, selectReportPersonMeasure);
}

function reportPersonControls() {
  return reportSwitchGroup(reportPersonMeasureSwitch());
}

function reportCatalogModeSwitch() {
  return reportModeSwitch("Rows", "data-catalog-mode",
    [["tag", "By tag"], ["record", "By record"]],
    reportCatalogMode, selectReportCatalogMode);
}

function reportCatalogLevelSwitch() {
  return reportModeSwitch("Level", "data-catalog-level",
    [["people", "People"], ["projects", "Projects"], ["assignments", "Assignments"]],
    reportCatalogLevel, selectReportCatalogLevel);
}

function reportCatalogControls() {
  // Level only applies to the By record table, so By tag omits it entirely
  // rather than leaving an empty gap beside the Rows switch.
  var recordMode = reportCatalogMode === "record";
  return reportSwitchGroup(recordMode ? reportCatalogLevelSwitch() : null, reportCatalogModeSwitch());
}

function reportMatrixLevelSwitch() {
  return reportModeSwitch("Level", "data-matrix-level",
    [["people", "People"], ["projects", "Projects"], ["assignments", "Assignments"]],
    reportMatrixLevel, selectReportMatrixLevel);
}

function reportMatrixControls() {
  return reportSwitchGroup(reportMatrixLevelSwitch());
}

// A press remembers the choice as the report's own report setting, so a reload or
// a return from the plan resumes it. Only a keyboard press has focus put back:
// the redraw replaces the button that was pressed.
function selectReportTagMeasure(measure, pressedWithKeyboard) {
  var next = normalizeReportTagMeasure(measure);
  if (next === reportTagMeasure) return;
  reportTagMeasure = next;
  render();
  if (pressedWithKeyboard) {
    var current = tl.querySelector('.report-mode__btn[data-measure="' + next + '"]');
    if (current) current.focus();
  }
  persistView();
}

function selectReportTagMode(mode, pressedWithKeyboard) {
  var next = normalizeReportTagMode(mode);
  if (next === reportTagMode) return;
  reportTagMode = next;
  render();
  if (pressedWithKeyboard) {
    var current = tl.querySelector('.report-mode__btn[data-mode="' + next + '"]');
    if (current) current.focus();
  }
  persistView();
}

function selectReportTagLevel(level, pressedWithKeyboard) {
  var next = normalizeReportTagLevel(level);
  if (next === reportTagLevel) return;
  reportTagLevel = next;
  render();
  if (pressedWithKeyboard) {
    var current = tl.querySelector('.report-mode__btn[data-tag-level="' + next + '"]');
    if (current) current.focus();
  }
  persistView();
}

function selectReportProjectMeasure(measure, pressedWithKeyboard) {
  var next = normalizeReportProjectMeasure(measure);
  if (next === reportProjectMeasure) return;
  reportProjectMeasure = next;
  render();
  if (pressedWithKeyboard) {
    var current = tl.querySelector('.report-mode__btn[data-measure="' + next + '"]');
    if (current) current.focus();
  }
  persistView();
}

function selectReportProjectMode(mode, pressedWithKeyboard) {
  var next = normalizeReportProjectMode(mode);
  if (next === reportProjectMode) return;
  reportProjectMode = next;
  render();
  if (pressedWithKeyboard) {
    var current = tl.querySelector('.report-mode__btn[data-mode="' + next + '"]');
    if (current) current.focus();
  }
  persistView();
}

function selectReportPersonMeasure(measure, pressedWithKeyboard) {
  var next = normalizeReportPersonMeasure(measure);
  if (next === reportPersonMeasure) return;
  reportPersonMeasure = next;
  render();
  if (pressedWithKeyboard) {
    var current = tl.querySelector('.report-mode__btn[data-measure="' + next + '"]');
    if (current) current.focus();
  }
  persistView();
}

function selectReportCatalogMode(mode, pressedWithKeyboard) {
  var next = normalizeReportCatalogMode(mode);
  if (next === reportCatalogMode) return;
  reportCatalogMode = next;
  render();
  if (pressedWithKeyboard) {
    var current = tl.querySelector('.report-mode__btn[data-catalog-mode="' + next + '"]');
    if (current) current.focus();
  }
  persistView();
}

function selectReportCatalogLevel(level, pressedWithKeyboard) {
  var next = normalizeReportCatalogLevel(level);
  if (next === reportCatalogLevel) return;
  reportCatalogLevel = next;
  render();
  if (pressedWithKeyboard) {
    var current = tl.querySelector('.report-mode__btn[data-catalog-level="' + next + '"]');
    if (current) current.focus();
  }
  persistView();
}

function selectReportMatrixLevel(level, pressedWithKeyboard) {
  var next = normalizeReportMatrixLevel(level);
  if (next === reportMatrixLevel) return;
  reportMatrixLevel = next;
  render();
  if (pressedWithKeyboard) {
    var current = tl.querySelector('.report-mode__btn[data-matrix-level="' + next + '"]');
    if (current) current.focus();
  }
  persistView();
}

// The bucket the report draws, as the sentences below name it.
function reportBucketWord() {
  return reportBucketLabel(reportZoom).toLowerCase();
}

/* --- the six reports ---------------------------------------------------- */

// The view the selection names. Each builder draws one section under the panel
// entry's own label, so the panel and the content can never say different
// things.
function reportViewSection(model) {
  if (reportView === "by-person") return reportPersonSection(model);
  if (reportView === "by-tag") return reportTagSection(model);
  if (reportView === "allocation") return reportAllocationSection(model);
  if (reportView === "tags-catalog") return reportCatalogSection(model);
  if (reportView === "tag-matrix") return reportTagMatrixSection(model);
  return reportProjectSection(model);
}

// The bucket headings every matrix shares: one column per bucket, its dates in
// the tooltip.
function reportBucketHeaders(model) {
  return model.buckets.map(function (b) {
    return {
      text: b.label,
      cls: "report-table__num",
      title: b.start === b.end ? b.start : b.start + " to " + b.end
    };
  });
}

// The merged By project view: one table or one stacked area chart across the
// delivery projects, under either measure. FTE-days reads each project's own
// days; Allocation reads each project's share of the capacity the plan offers
// in the same bucket and over the period, with Of plan the plan's own FTE-day
// share in both. The measure and mode switches sit at the top-right of the view
// header; the shared Keys and Tags chooser takes its own full-width row below
// the header. The shared Project-tag choice narrows the rows to matching
// Projects, and nothing ticked or nothing matching draws a clear empty state
// instead of a table or chart.
function reportProjectSection(model) {
  var measure = reportProjectMeasure;
  var allocation = measure === "allocation";
  var cost = measure === "cost";
  var source = allocation ? model.allocationByProject : model.byProject;
  var filter = model.projectFilter || { active: false, state: "all" };
  var subject = filter.active ? "matching projects" : "delivery projects";
  var rowSubject = filter.active ? "matching project" : "project";
  var sub;
  if (reportProjectMode === "area") {
    sub = allocation
      ? "One stacked area chart of the " + subject + " in table order, each band a " +
        "project's share of the capacity the plan offers in each " + reportBucketWord() +
        "; the stack reaches " +
        (filter.active ? "the matching projects' share of offered capacity" : "plan utilisation") +
        ", above 100% is over-allocation, a bucket with no capacity reads as no " +
        "capacity, and the ruler or hover gives exact shares."
      : cost
        ? "One stacked area chart of the " + subject + " in table order, each band a " +
          "project's Cost in each " + reportBucketWord() + "; unrated work is left out " +
          "and reads as No rate, and the ruler or hover gives exact figures."
        : "One stacked area chart of the " + subject + " in table order, each band a " +
          "project's FTE-days in each " + reportBucketWord() + "; the stack reaches " +
          (filter.active ? "the matching projects' total" : "the plan total") +
          ", and the ruler or hover gives exact bucket and project figures.";
  } else {
    sub = allocation
      ? "One row per " + rowSubject + ", showing each project's share of the capacity the " +
        "plan offers in each " + reportBucketWord() + "; Total is its share of the capacity " +
        "offered over the period, Of plan is its share of the plan's total FTE-days, and " +
        "above 100% is over-allocation."
      : cost
        ? "One row per " + rowSubject + ", its Cost in each " + reportBucketWord() +
          "; Total is its rated Cost over the period and Of plan is its share of the plan's " +
          "total Cost; unrated work reads No rate."
        : "One row per " + rowSubject + ", its FTE-days in each " + reportBucketWord() +
          "; Total is its FTE-days over the period and Of plan is its share of the plan's " +
          "total FTE-days.";
  }
  var section = reportSection(reportViewHeading("by-project", measure, null, planCurrency), sub, reportProjectControls());
  var bar = el("div", "report-tagbar");
  bar.appendChild(reportTagSplit(["projects"]));
  section.appendChild(bar);

  if (filter.state === "none-selected" || filter.state === "no-matches") {
    section.appendChild(reportProjectEmpty(filter.state));
  } else if (reportProjectMode === "area") {
    var block = {
      label: "Projects",
      rows: source.rows.map(function (r) {
        return {
          tag: r.id,
          label: r.name,
          slot: r.colour,
          cells: cost ? r.costCells : r.cells,
          total: cost ? r.costTotal : r.total,
          costCells: r.costCells,
          costTotal: r.costTotal,
          costRatedCells: r.costRatedCells,
          costRated: r.costRated,
          costUnrated: r.costUnrated,
          costPartial: r.costPartial
        };
      }),
      total: {
        cells: cost ? source.total.costCells : source.total.cells,
        total: cost ? source.total.costTotal : source.total.total,
        costCells: source.total.costCells,
        costTotal: source.total.costTotal,
        costRatedCells: source.total.costRatedCells,
        costRated: source.total.costRated,
        costUnrated: source.total.costUnrated,
        costPartial: source.total.costPartial
      }
    };
    section.appendChild(reportAreaCard(block, model, measure, AREA_CHART.projectHeight, { report: "by-project" }));
  } else {
    var headers = [{ text: "Project", cls: "report-table__name" }]
      .concat(reportBucketHeaders(model))
      .concat([
        {
          text: "Total",
          cls: REPORT_TOTAL_COL,
          title: allocation ? REPORT_TOTAL_ALLOC_TITLE : cost ? REPORT_TOTAL_COST_TITLE : REPORT_TOTAL_FTE_TITLE
        },
        { text: "Of plan", cls: "report-table__num", title: cost ? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE }
      ]);
    var rows = source.rows.map(function (r) {
      var cells = [{ node: reportNameCell(r.name, r.colour), cls: "report-table__name" }];
      if (allocation) {
        r.cells.forEach(function (v) { cells.push(reportShareCell(v)); });
        cells.push(reportShareCell(r.total, true));
        cells.push({ text: reportPercent(r.share), cls: "report-table__num" });
      } else if (cost) {
        r.costCells.forEach(function (v, i) {
          cells.push(reportCostCell(v, {
            rated: r.costRated === true && Array.isArray(r.costRatedCells) && r.costRatedCells[i] === true
          }));
        });
        cells.push(reportCostTotalCell(r, COST_PROJECT_PARTIAL_TITLE));
        cells.push({
          text: r.costRated === true && r.costShare !== null && r.costShare !== undefined
            ? reportPercent(r.costShare) : "-",
          cls: "report-table__num"
        });
      } else {
        r.cells.forEach(function (v) { cells.push(reportNumCell(v)); });
        cells.push(reportTotalCell(r.total));
        cells.push({ text: reportPercent(r.share), cls: "report-table__num" });
      }
      return { cells: cells };
    });
    var totalCells = [{ text: "Total", cls: "report-table__name" }];
    if (allocation) {
      source.total.cells.forEach(function (v) { totalCells.push(reportShareCell(v)); });
      totalCells.push(reportShareCell(source.total.total, true));
      totalCells.push({ text: reportPercent(source.total.share), cls: "report-table__num" });
    } else if (cost) {
      source.total.costCells.forEach(function (v, i) {
        totalCells.push(reportCostCell(v, {
          rated: source.total.costRated === true && Array.isArray(source.total.costRatedCells) && source.total.costRatedCells[i] === true
        }));
      });
      totalCells.push(reportCostTotalCell(source.total, COST_PROJECT_PARTIAL_TITLE));
      totalCells.push({
        text: source.total.costRated === true && source.total.costShare !== null && source.total.costShare !== undefined
          ? reportPercent(source.total.costShare) : "-",
        cls: "report-table__num"
      });
    } else {
      source.total.cells.forEach(function (v) { totalCells.push(reportNumCell(v)); });
      totalCells.push(reportTotalCell(source.total.total));
      totalCells.push({ text: reportPercent(source.total.share), cls: "report-table__num" });
    }
    rows.push({ cells: totalCells, cls: "report-row--total" });
    var cols = headers.map(function (h) {
      return h.cls === "report-table__name" ? "report-col--name" : "report-col--num";
    });
    var table = reportScrollport(el("div", "report-projecttable"), "By project table");
    var card = el("div", "report-card report-projectcard");
    card.appendChild(reportTable(headers, rows, null, cols));
    table.appendChild(card);
    section.appendChild(table);
  }
  section.appendChild(reportAbsencesNote());
  return section;
}

// The merged By person view: one Table-only page for the plan's People, under
// its own FTE-days or Allocation measure. Both measures head the same compact
// columns - Person, the buckets, Total, Of plan and Of offer - and every row
// keeps the Person's colour-slot swatch. Under FTE-days each row's buckets and
// Total are its FTE-days and Of offer is those days over what it offers; under
// Allocation each row's buckets and Total are its own-offer share, marked over
// 100% and dashed where it offers nothing, Of plan is the whole-plan FTE-day
// share in both, and Of offer repeats the own-offer share. The measure switch
// sits at the top-right of the view header; the shared Keys and Tags chooser
// takes its own full-width row below it, told to read People tags and sharing
// its choice with the Tag matrix's People level. With every offered People tag
// selected all
// People show, untagged ones included; otherwise only matching People show,
// and nothing ticked or nothing matching draws a clear empty state.
function reportPersonSection(model) {
  var measure = reportPersonMeasure;
  var allocation = measure === "allocation";
  var cost = measure === "cost";
  var filter = model.personFilter || { active: false, state: "all" };
  var sub;
  if (allocation) {
    sub = filter.active
      ? "One row per matching person, their share of what they offer in each " + reportBucketWord() +
        "; Total is the matching FTE-days over the matching people's offer, Of plan is those days " +
        "over the plan's total FTE-days, and Of offer repeats the matching own-offer share; " +
        "above 100% is over-allocation."
      : "One row per person, their share of what they offer in each " + reportBucketWord() +
        "; Total is their own-offer share over the period, Of plan is their share of the plan's " +
        "total FTE-days, and Of offer repeats their own-offer share; above 100% is over-allocation.";
  } else if (cost) {
    sub = filter.active
      ? "One row per matching person, their rated Cost in each " + reportBucketWord() +
        "; Total is the matching rows' Cost, Of plan is those costs over the plan's total Cost, " +
        "and Of offer is their Cost against capacity valued at their rate; unrated work reads No rate."
      : "One row per person, their rated Cost in each " + reportBucketWord() +
        "; Total is their Cost over the period, Of plan is their share of the plan's total Cost, " +
        "and Of offer is their Cost against capacity valued at their rate; an unrated Person reads No rate.";
  } else {
    sub = filter.active
      ? "One row per matching person, their FTE-days in each " + reportBucketWord() +
        "; Total is the matching rows' FTE-days, Of plan is those days over the plan's total " +
        "FTE-days, and Of offer is matching FTE-days over the matching people's offered FTE-days."
      : "One row per person, their FTE-days in each " + reportBucketWord() +
        "; Total is their FTE-days over the period, Of plan is their share of the plan's total " +
        "FTE-days, and Of offer is their FTE-days against the FTE-days they offer over the period.";
  }
  var section = reportSection(reportViewHeading("by-person", measure, null, planCurrency), sub, reportPersonControls());
  var bar = el("div", "report-tagbar");
  bar.appendChild(reportTagSplit(["people"]));
  section.appendChild(bar);

  if (filter.state === "none-selected" || filter.state === "no-matches") {
    section.appendChild(reportPersonEmpty(filter.state));
  } else {
    var headers = [{ text: "Person", cls: "report-table__name" }]
      .concat(reportBucketHeaders(model))
      .concat([
        {
          text: "Total",
          cls: REPORT_TOTAL_COL,
          title: allocation ? REPORT_TOTAL_OFFER_TITLE : cost ? REPORT_TOTAL_COST_TITLE : REPORT_TOTAL_FTE_TITLE
        },
        { text: "Of plan", cls: "report-table__num", title: cost ? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE },
        { text: "Of offer", cls: "report-table__num", title: cost ? REPORT_OF_OFFER_COST_TITLE : REPORT_OF_OFFER_TITLE }
      ]);
    var rows = model.byPerson.rows.map(function (r) {
      // The mark is the grid's own: the Person's slot under the people key, and
      // no slot for a Person carrying no such tag, exactly as the row head draws
      // it. People have no palette colour of their own.
      var cells = [{ node: reportNameCell(r.name, personSlot(r.tags, tagKeyMap, tagSlotMap)), cls: "report-table__name" }];
      if (allocation) {
        r.allocCells.forEach(function (v) { cells.push(reportShareCell(v)); });
        cells.push(reportShareCell(r.allocTotal, true));
        cells.push({ text: reportPercent(r.share), cls: "report-table__num" });
        cells.push(reportShareCell(r.allocTotal));
      } else if (cost) {
        r.costCells.forEach(function (v, i) {
          cells.push(reportCostCell(v, {
            rated: r.costRated === true && Array.isArray(r.costRatedCells) && r.costRatedCells[i] === true
          }));
        });
        cells.push(reportCostTotalCell(r));
        cells.push({
          text: r.costRated === true && r.costShare !== null && r.costShare !== undefined
            ? reportPercent(r.costShare) : "-",
          cls: "report-table__num"
        });
        cells.push({
          text: r.costRated === true && r.costOffer !== null && r.costOffer !== undefined
            ? reportPercent(r.costOffer) : "-",
          cls: "report-table__num"
        });
      } else {
        r.cells.forEach(function (v) { cells.push(reportNumCell(v)); });
        cells.push(reportTotalCell(r.total));
        cells.push({ text: reportPercent(r.share), cls: "report-table__num" });
        cells.push({ text: reportPercent(r.pct), cls: "report-table__num" });
      }
      return { cells: cells };
    });
    var totalCells = [{ text: "Total", cls: "report-table__name" }];
    if (allocation) {
      model.byPerson.total.allocCells.forEach(function (v) { totalCells.push(reportShareCell(v)); });
      totalCells.push(reportShareCell(model.byPerson.total.allocTotal, true));
      totalCells.push({ text: reportPercent(model.byPerson.total.share), cls: "report-table__num" });
      totalCells.push(reportShareCell(model.byPerson.total.allocTotal));
    } else if (cost) {
      model.byPerson.total.costCells.forEach(function (v, i) {
        totalCells.push(reportCostCell(v, {
          rated: model.byPerson.total.costRated === true &&
            Array.isArray(model.byPerson.total.costRatedCells) && model.byPerson.total.costRatedCells[i] === true
        }));
      });
      totalCells.push(reportCostTotalCell(model.byPerson.total));
      totalCells.push({
        text: model.byPerson.total.costRated === true && model.byPerson.total.costShare !== null &&
          model.byPerson.total.costShare !== undefined
          ? reportPercent(model.byPerson.total.costShare) : "-",
        cls: "report-table__num"
      });
      totalCells.push(reportPercentCostCell(model.byPerson.total.costOffer,
        model.byPerson.total.costOfferPartial === true, COST_PARTIAL_TITLE));
    } else {
      model.byPerson.total.cells.forEach(function (v) { totalCells.push(reportNumCell(v)); });
      totalCells.push(reportTotalCell(model.byPerson.total.total));
      totalCells.push({ text: reportPercent(model.byPerson.total.share), cls: "report-table__num" });
      totalCells.push({ text: reportPercent(model.byPerson.total.pct), cls: "report-table__num" });
    }
    rows.push({ cells: totalCells, cls: "report-row--total" });
    var cols = headers.map(function (h) {
      return h.cls === "report-table__name" ? "report-col--name" : "report-col--num";
    });
    var table = reportScrollport(el("div", "report-persontable"), "By person table");
    var card = el("div", "report-card report-personcard");
    card.appendChild(reportTable(headers, rows, null, cols));
    table.appendChild(card);
    section.appendChild(table);
  }
  section.appendChild(reportAbsencesNote());
  return section;
}

// The By person view's clear states: nothing ticked, or a selection matching
// no Person the Filter leaves. Neither draws a table, so the line says which
// state the view is in rather than inventing rows.
function reportPersonEmpty(state) {
  var note = el("p", "report__note");
  note.textContent = state === "none-selected"
    ? "Nothing is selected yet - tick the tags the people should match."
    : "No people match the selected tags.";
  return note;
}

/* A tag view's head: which tags its rows are, as two named rows of chips. The
 * first row is every key the tags it reads carry, the second every tag it can
 * draw a row for, keyless ones included. Both are multi-select and both start
 * ticked. A tag's own chip is the truth; a key's chip is derived from its tags -
 * selected when all of them are, not selected otherwise - so the two rows
 * cannot disagree. A press on a key lists its whole set and a press on a listed
 * one leaves all of it out, which is the one rule the tag chips already follow
 * over a list of one. Each row ends with an `All` chip over the whole of what
 * that row can express, so the lot is cleared in one press: the Keys row's All
 * is every tag of every key - a tag carrying no key is not a key, so that row
 * leaves it exactly as it is - and the Tags row's All is every tag the view
 * offers, keyless ones included. Every press is the same write, and the plan
 * stores what is OFF rather than what is on: everything else is listed, a tag
 * added tomorrow included. One stored choice serves every tag view, each
 * reading and writing the part of it the levels it is told to read can offer -
 * so a tick in the catalogue leaves the by-tag views' own choice standing.
 * The By tag report's People level passes its own scope so its People-tag
 * choice stays apart from the shared People-tag part the other reports use.
 * Unticking every chip leaves nothing listed there, which is what that press
 * means. */
function reportTagSplit(levels, scope) {
  var offered = tagChoices(data, levels);
  var selected = tagSelection(data, levels, scope);
  var head = el("div", "report-taghead");

  // The two rows share one list; the Tags row's own chip box is the bounded
  // scrollport, so a plan with many tags scrolls there while the Keys row
  // stays fixed and the table below does not move.
  var list = el("div", "report-taghead__list");
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", "The tags the rows are");
  head.appendChild(list);

  // Created last so a refusal reads under the chips it belongs to, the way a
  // panel's refusal reads under its form.
  var error = errorLine(head);

  var splitKey = (scope || "shared") + "|" + levels.join(",");
  function chipKey(rowName, tag) { return splitKey + "|" + rowName + "|" + tag; }

  function save(next, focusKey) {
    // The next tick is read against what this one leaves, not against the plan
    // the screen was drawn from, so two ticks landing inside one save cannot
    // drop the first one's tag.
    selected = next;
    error.clear();
    // Only this view's part of the stored choice is replaced; the tags another
    // tag view offers keep whatever it set them to. The By tag report's People
    // level keeps its own off list beside the shared one the other People
    // reports read.
    var current = data && data.tagSplit && typeof data.tagSplit === "object" && !Array.isArray(data.tagSplit)
      ? data.tagSplit
      : {};
    var patch;
    if (scope === TAG_SELECTION_BY_TAG_PEOPLE) {
      var own = Object.assign({}, current);
      own.byTagPeopleOff = nextTagOff(data, levels, next, scope);
      patch = { tagSplit: own };
    } else {
      var shared = { off: nextTagOff(data, levels, next) };
      if (Array.isArray(current.byTagPeopleOff)) shared.byTagPeopleOff = current.byTagPeopleOff;
      patch = { tagSplit: shared };
    }
    api("PATCH", "/api/plan", patch)
      .then(function () { return refresh({ keepPanel: true }); })
      .then(function () {
        // The chip that was pressed is redrawn by the refresh, so focus is put
        // back on its replacement by stable identity rather than lost.
        if (!focusKey) return;
        var chips = tl.querySelectorAll("[data-report-tag-chip]");
        for (var i = 0; i < chips.length; i++) {
          if (chips[i].getAttribute("data-report-tag-chip") === focusKey) {
            chips[i].focus();
            break;
          }
        }
      })
      .catch(function (err) {
        error.set(err && err.message ? err.message : "Could not save the tags.");
      });
  }

  // Both rows are the chooser's chip, given a state and a press. A key
  // carries no colour of its own - the colours belong to its tags - so it shows
  // no swatch at all.
  function choice(tag, slot, on, name, onPress, rowName) {
    var key = chipKey(rowName, tag);
    return reportTagChip(tag, slot, {
      state: on,
      name: name,
      focusKey: key,
      onClick: function () { save(onPress(), key); }
    });
  }

  // A row's whole offering in one press, at the front of its row and in the same
  // shape as the chips beside it: a whole row can be switched without scrolling
  // past every chip first. It is the tags toggled over a set, like every chip
  // here: wholly on, the press clears the set; and with anything in the set off
  // - one tag or all of them - it turns the whole set back on. So a partly
  // ticked row reads unpressed, and its All clears that row rather than leaving
  // it half off. The state is read off the stored off list, never stored twice.
  function allChip(rowEl, tags, name) {
    var rowName = rowEl.classList.contains("report-tags--" + "keys") ? "keys" : "tags";
    rowEl.appendChild(choice("All", null, tagKeyState(tags, selected).all ? "on" : "off",
      name, function () { return tagToggled(selected, tags); }, rowName));
  }

  // A row is its name and its chips on one line, so naming the rows costs the
  // chooser no height: the name cannot wrap onto a line of its own, and the
  // chips wrap inside the box it leaves.
  function row(name, cls) {
    var line = el("div", "report-taghead__row");
    var label = el("span", "report-taghead__label");
    label.textContent = name;
    line.appendChild(label);
    var chips = el("div", "report-tags " + cls);
    line.appendChild(chips);
    list.appendChild(line);
    return chips;
  }

  var keys = tagKeyGroups(data, levels);
  if (keys.length > 0) {
    var keysRow = row("Keys", "report-tags--keys");
    // Every keyed tag, and only those: a tag carrying no key is left as it is.
    allChip(keysRow, tagKeyedTags(data, levels), "Select or clear every keyed tag");
    keys.forEach(function (group) {
      var state = tagKeyState(group.tags, selected);
      keysRow.appendChild(choice(group.key, null, state.all ? "on" : "off",
        "Select or clear all " + group.key + " tags",
        function () { return tagToggled(selected, group.tags); }, "keys"));
    });
  }

  if (offered.length > 0) {
    var tagsRow = row("Tags", "report-tags--tags");
    // Every tag the view offers, keyless ones included.
    allChip(tagsRow, offered, "Select or clear every tag");
    offered.forEach(function (tag) {
      var slot = Object.prototype.hasOwnProperty.call(tagSlotMap, tag) ? tagSlotMap[tag] : null;
      tagsRow.appendChild(choice(tag, slot, selected.indexOf(tag) !== -1 ? "on" : "off",
        null, function () { return tagToggled(selected, [tag]); }, "tags"));
    });
  }

  return head;
}

// A by-tag row's name cell: the label, and - when the row has a weight
// explanation - that explanation as the label's own title, so hovering the row
// name says what the figure beside it is made of. No title is set without one
// to explain.
function reportTagNameCell(r) {
  var label = reportNameCell(r.label, r.slot);
  if (r.title) label.title = r.title;
  return { node: label, cls: "report-table__name", description: r.title || "" };
}

// A key card's head, shared by the table and area cards: it names the key
// alone, since the table's own Total column and subtotal row carry the figures.
// Only a plot card passes a copy action, so table and record heads stay bare.
function reportTagCardHead(block, copySpec) {
  var head = el("div", "report-card__head");
  var key = el("span", "report-card__key");
  key.textContent = block.label;
  head.appendChild(key);
  if (typeof copySpec === "function") {
    head.classList.add("report-card__head--copy");
    head.appendChild(reportPlotCopyButton(copySpec, block.label));
  }
  return head;
}

// The quiet copy control at a plot card head's top-right: hidden until the
// head area is hovered or keyboard focus enters it, but always a focusable
// native button. Its accessible name and tooltip include the card's own title,
// so every plot's button has a unique name.
function reportPlotCopyButton(buildSpec, plotName) {
  var btn = el("button", "report-plot-copy");
  btn.type = "button";
  var name = "Copy plot: " + (plotName || "plot");
  btn.title = name;
  btn.setAttribute("aria-label", name);
  var icon = svgNode("svg", {
    viewBox: "0 0 16 16", fill: "none", stroke: "currentColor",
    "stroke-width": "1.4", "stroke-linecap": "round", "stroke-linejoin": "round",
    "aria-hidden": "true"
  });
  icon.appendChild(svgNode("rect", { x: 5, y: 5, width: 8, height: 8, rx: 1 }));
  icon.appendChild(svgNode("path", { d: "M3 11V3h8" }));
  btn.appendChild(icon);
  btn.addEventListener("click", function (ev) {
    ev.preventDefault();
    ev.stopPropagation();
    copyReportPlot(buildSpec());
  });
  return btn;
}

// The app's font, inlined into the standalone export SVG once per session so
// the serialized image carries its own type rather than relying on the page.
var plotExportFontUri = null;
function plotExportFontDataUri() {
  if (plotExportFontUri === null) {
    plotExportFontUri = fetch("fonts/archivo-variable.woff2")
      .then(function (response) {
        if (!response.ok) throw new Error("font unavailable");
        return response.arrayBuffer();
      })
      .then(function (buffer) {
        var bytes = new Uint8Array(buffer);
        var binary = "";
        var chunk = 0x8000;
        for (var i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return "data:font/woff2;base64," + window.btoa(binary);
      })
      .catch(function () {
        plotExportFontUri = null;
        return "";
      });
  }
  return plotExportFontUri;
}

function plotExportMeasureText(text) {
  var canvas = document.createElement("canvas");
  var context = canvas.getContext("2d");
  if (!context) return String(text).length * PLOT_EXPORT.milestoneSize * 0.56;
  context.font = PLOT_EXPORT.milestoneSize + "px " + PLOT_PAPER.font;
  return context.measureText(text).width;
}

// The exported SVG to a 3x canvas and PNG blob, on the fixed light paper.
function renderPlotPng(svg, width, height) {
  return new Promise(function (resolve, reject) {
    var svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    var url = URL.createObjectURL(svgBlob);
    var image = new Image();
    image.onload = function () {
      try {
        var canvas = document.createElement("canvas");
        canvas.width = Math.round(width * PLOT_EXPORT.scale);
        canvas.height = Math.round(height * PLOT_EXPORT.scale);
        var context = canvas.getContext("2d");
        if (!context) throw new Error("no 2d canvas");
        context.fillStyle = PLOT_PAPER.paper;
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (png) {
          URL.revokeObjectURL(url);
          if (png) resolve(png);
          else reject(new Error("Could not encode the plot image."));
        }, "image/png");
      } catch (error) {
        URL.revokeObjectURL(url);
        reject(error);
      }
    };
    image.onerror = function () {
      URL.revokeObjectURL(url);
      reject(new Error("Could not draw the plot image."));
    };
    image.src = url;
  });
}

function downloadPlotBlob(blob, fileName) {
  var url = URL.createObjectURL(blob);
  var link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(function () { URL.revokeObjectURL(url); }, 0);
}

function deliverPlotPng(blob, fileName) {
  var clipboard = typeof navigator !== "undefined" ? navigator.clipboard : null;
  var canWrite = clipboard && typeof clipboard.write === "function" &&
    typeof window.ClipboardItem === "function";
  if (!canWrite) {
    downloadPlotBlob(blob, fileName);
    showToast("Clipboard images are not available here - downloaded " + fileName + " instead.");
    return Promise.resolve();
  }
  return Promise.resolve().then(function () {
    return clipboard.write([new window.ClipboardItem({ "image/png": blob })]);
  }).then(function () {
    showToast("Copied plot to clipboard");
  }, function () {
    downloadPlotBlob(blob, fileName);
    showToast("Could not copy to the clipboard - downloaded " + fileName + " instead.");
  });
}

// One click on a plot card's copy control: build the slide from the current
// state, render it to a PNG, write it to the clipboard and fall back to a
// download when the browser offers no image clipboard.
function copyReportPlot(spec) {
  Promise.resolve().then(function () {
    return plotExportFontDataUri();
  }).then(function (fontDataUri) {
    var built = buildPlotExportSvg(Object.assign({}, spec, {
      fontDataUri: fontDataUri,
      measureText: plotExportMeasureText
    }));
    return renderPlotPng(built.svg, built.width, built.height).then(function (blob) {
      return deliverPlotPng(blob, built.fileName);
    });
  }).catch(function () {
    showToast("Could not copy the plot image.");
  });
}

// One key block's table card: the card head names the key, the table repeats
// the bucket headings so it stands alone, and the rows are the block's own -
// its selected tags and its subtotal. Every card shares one column plan, so the
// bucket, Total and Of plan columns line up across the stack and switching
// measures moves no column edge. Both measures carry Of plan, the row's share
// of the plan's own FTE-days; the Allocation measure's bucket and Total cells
// are percentage shares instead of FTE-days.
function reportTagTableCards(model, split, headers, measure) {
  var allocation = measure === "allocation";
  var cost = measure === "cost";
  var stack = reportScrollport(el("div", "report-tagcards"), "By tag tables");
  var cols = headers.map(function (h) {
    return h.cls === "report-table__name" ? "report-col--name" : "report-col--num";
  });
  function valueCell(row, i) {
    if (allocation) return reportShareCell(row.cells[i]);
    if (cost) {
      return reportCostCell(row.costCells[i], {
        rated: row.costRated === true && Array.isArray(row.costRatedCells) && row.costRatedCells[i] === true
      });
    }
    return reportNumCell(row.cells[i]);
  }
  function totalCell(row) {
    if (allocation) return reportShareCell(row.total, true);
    if (cost) return reportCostTotalCell(row);
    return reportTotalCell(row.total);
  }
  function shareCell(row) {
    if (allocation) return { text: reportPercent(row.share), cls: "report-table__num" };
    if (cost) {
      return {
        text: row.costRated === true && row.costShare !== null && row.costShare !== undefined
          ? reportPercent(row.costShare) : "-",
        cls: "report-table__num"
      };
    }
    return { text: reportPercent(row.share), cls: "report-table__num" };
  }
  function cellsFor(r) {
    var cells = [reportTagNameCell(r)];
    r.cells.forEach(function (v, i) { cells.push(valueCell(r, i)); });
    cells.push(totalCell(r));
    cells.push(shareCell(r));
    return cells;
  }
  split.blocks.forEach(function (block) {
    var card = el("div", "report-card report-tagcard");
    card.appendChild(reportTagCardHead(block));
    var rows = [];
    block.rows.forEach(function (r) { rows.push({ cells: cellsFor(r) }); });
    var subtotal = [{ text: block.label + " total", cls: "report-table__name" }];
    block.total.cells.forEach(function (v, i) { subtotal.push(valueCell(block.total, i)); });
    subtotal.push(totalCell(block.total));
    // The subtotal's share of the plan's own total, from the shown rows alone.
    subtotal.push(shareCell(block.total));
    rows.push({ cells: subtotal, cls: "report-row--subtotal" });
    card.appendChild(reportTable(headers, rows, null, cols));
    stack.appendChild(card);
  });
  // The plan's own Total stays below the key cards as its quiet closing row:
  // the blocks are dimensions that do not add up, so this is the one figure
  // they are each a dimension of. It wears the same column plan as the cards.
  var totalCells = [{ text: "Total", cls: "report-table__name" }];
  var peopleSplit = split === model.allocationByTagPeople || split === model.byTagPeopleSplit;
  var planTotalModel = allocation
    ? (peopleSplit ? model.allocationByTagPeople.total : model.allocationByTag.total)
    : cost
      ? (peopleSplit ? model.byTagPeople.total : model.byTag.total)
      : (peopleSplit ? model.byTagPeople.total : model.byTag.total);
  planTotalModel.cells.forEach(function (v, i) {
    if (cost) {
      totalCells.push(reportCostCell(planTotalModel.costCells[i], {
        rated: planTotalModel.costRated === true && Array.isArray(planTotalModel.costRatedCells) &&
          planTotalModel.costRatedCells[i] === true
      }));
    } else {
      totalCells.push(valueCell(planTotalModel, i));
    }
  });
  totalCells.push(totalCell(planTotalModel));
  totalCells.push({ text: "100%", cls: "report-table__num" });
  var totalCard = el("div", "report-card report-tagcards__total");
  totalCard.appendChild(reportTable(headers, [{ cells: totalCells, cls: "report-row--total" }], "tagtotal", cols));
  stack.appendChild(totalCard);
  return stack;
}

// One area chart's grid, y ticks and sparse x labels, in the report chart's
// own marks. Every measure here is a CSS pixel - the SVG is drawn at its
// card's measured width, not scaled from a fixed viewBox - so the type keeps
// the app's size and the tick gap keeps its room whatever the window is.
function reportAreaAxis(svg, geom, ticks, labels, height) {
  ticks.forEach(function (tick) {
    var y = chartY(tick.value, geom);
    svg.appendChild(svgNode("line", {
      x1: geom.left, x2: geom.left + geom.plotW, y1: y, y2: y, class: "report-chart__grid"
    }));
    svg.appendChild(svgNode("text", {
      x: geom.left - 6, y: y + 3, "text-anchor": "end", class: "report-chart__tick"
    }, tick.label));
  });
  svg.appendChild(svgNode("line", {
    x1: geom.left, x2: geom.left + geom.plotW,
    y1: geom.top + geom.plotH, y2: geom.top + geom.plotH, class: "report-chart__axis"
  }));
  areaXTickIndices(labels.length, geom.plotW, areaXTickGap(labels)).forEach(function (i) {
    svg.appendChild(svgNode("text", {
      x: chartX(i, geom), y: height - 10, "text-anchor": "middle", class: "report-chart__tick"
    }, labels[i]));
  });
}

// The report charts' one resize observer: each chart fits itself to its card's
// measured pixel width, and the report's next redraw replaces them all.
var reportChartFits = new Map();
var reportChartResize = typeof ResizeObserver === "function" ? new ResizeObserver(function (entries) {
  entries.forEach(function (entry) {
    var fit = reportChartFits.get(entry.target);
    if (fit) fit();
  });
}) : null;

function resetReportCharts() {
  if (reportChartResize) reportChartResize.disconnect();
  reportChartFits.clear();
}

// Refit every mounted report chart, forcing a redraw when the reason is a
// change in the measured text (the bundled font arriving) rather than a card
// width change.
function fitReportCharts(force) {
  reportChartFits.forEach(function (fit) { fit(force === true); });
}

// One key block's stacked area chart: absolute stacked FTE-days or allocation
// shares per bucket, bottom-up in the table's own row order, with the report
// chart's ruler. The readout states the bucket's subtotal and, while the
// pointer is over a band, that band's own figure; the keyboard walks buckets
// and states the total. The Allocation measure formats both as percentages,
// treats a no-capacity bucket's null share as zero height, and says `no
// capacity` rather than 0% or NaN when reading it.
//
// The SVG is drawn at its host's measured width in CSS pixels with the viewBox
// matching those pixels, so every plot font stays the app's CSS size instead of
// growing with a wide card and the ruler's geometry is in the same units. The
// optional height lets By project draw its single chart in the taller frame
// while By tag's key cards keep the default one.
function buildAreaChart(block, bands, model, live, measure, height) {
  var allocation = measure === "allocation";
  var cost = measure === "cost";
  var host = el("div", "report-area__plot");
  var buckets = model.buckets;
  var labels = buckets.map(function (b) { return b.label; });
  var max = areaCeiling(block, measure);
  var ticks = areaMeasureTicks(measure, max);
  var chartHeight = height || AREA_CHART.height;
  var pad = cost ? Object.assign({}, AREA_CHART.pad, { l: 78 }) : AREA_CHART.pad;
  var drawn = 0;

  function draw(width) {
    var geom = chartGeometry(width, chartHeight, pad, buckets.length, max);
    var svg = svgNode("svg", {
      viewBox: "0 0 " + width + " " + chartHeight,
      width: width,
      height: chartHeight,
      class: "report-chart report-area__chart",
      role: "group",
      tabindex: "0",
      "aria-label": block.label + (allocation ? " allocation by " : cost ? " cost by " : " FTE-days by ") +
        reportBucketWord() + ", stacked area"
    });
    var stacked = areaStack(bands, geom);
    reportAreaAxis(svg, geom, ticks, labels, chartHeight);
    reportChartMilestones(svg, model.buckets, geom);
    stacked.forEach(function (entry) {
      var path = svgNode("path", { d: entry.path, class: "report-area__band" });
      path.style.fill = areaFill(entry.band);
      svg.appendChild(path);
    });

    var rule = svgNode("line", {
      class: "report-chart__rule", y1: geom.top, y2: geom.top + geom.plotH
    });
    var readout = svgNode("g", { class: "report-chart__readout" });
    var box = svgNode("rect", { class: "report-chart__readout-box" });
    var words = svgNode("text", { class: "report-chart__readout-text", x: 6, y: 13 });
    readout.appendChild(box);
    readout.appendChild(words);
    svg.appendChild(rule);
    svg.appendChild(readout);

    var index = null;
    function show(i, bandAt) {
      if (i < 0 || i >= buckets.length) return hide();
      index = i;
      var x = chartX(i, geom);
      rule.setAttribute("x1", x);
      rule.setAttribute("x2", x);
      var readoutBand = null;
      if (bandAt != null && bands[bandAt]) {
        readoutBand = {
          label: bands[bandAt].label,
          value: bands[bandAt].cells[i],
          rated: Array.isArray(bands[bandAt].ratedCells) && bands[bandAt].ratedCells.length > 0
            ? bands[bandAt].ratedCells[i] === true
            : bands[bandAt].rated !== false,
          partial: bands[bandAt].partial === true
        };
      }
      var totalValue = cost ? block.total.costCells[i] : block.total.cells[i];
      words.textContent = areaMeasureReadout(measure, buckets[i].label, totalValue, readoutBand,
        cost ? {
          currency: planCurrency,
          totalRated: block.total.costRated === true &&
            Array.isArray(block.total.costRatedCells) && block.total.costRatedCells[i] === true,
          partial: block.total.costPartial === true
        } : undefined);
      svg.classList.add("is-reading");
      var paper = chartReadoutBox(words.getBBox());
      var at = chartReadoutAt(geom, paper);
      box.setAttribute("x", paper.x);
      box.setAttribute("y", paper.y);
      box.setAttribute("width", paper.width);
      box.setAttribute("height", paper.height);
      readout.setAttribute("transform", "translate(" + at.x + " " + at.y + ")");
      if (live) live.textContent = words.textContent;
    }
    function hide() {
      index = null;
      svg.classList.remove("is-reading");
      if (live) live.textContent = "";
    }

    svg.addEventListener("pointermove", function (ev) {
      var frame = svg.getBoundingClientRect();
      if (!frame.width || !frame.height) return;
      var x = (ev.clientX - frame.left) * (width / frame.width);
      var y = (ev.clientY - frame.top) * (chartHeight / frame.height);
      if (!chartInPlot(x, y, geom)) return hide();
      var i = chartNearestIndex(x, geom);
      show(i, areaBandIndexAt(stacked, i, y, geom));
    });
    svg.addEventListener("pointerleave", hide);
    svg.addEventListener("blur", hide);
    svg.addEventListener("focus", function () { if (index === null && buckets.length) show(0, null); });
    svg.addEventListener("keydown", function (ev) {
      var i = chartKeyIndex(ev.key, index, buckets.length);
      if (i === null) return;
      ev.preventDefault();
      show(i, null);
    });
    host.replaceChildren(svg);
    drawn = width;
  }

  function fit(force) {
    var width = Math.round(host.clientWidth);
    if (width > 0 && (force === true || width !== drawn)) draw(width);
  }

  draw(AREA_CHART.width);
  if (reportChartResize) {
    reportChartFits.set(host, fit);
    reportChartResize.observe(host);
  } else {
    window.requestAnimationFrame(fit);
  }
  return host;
}

// One key block's area card: the same head the table card wears, the chart,
// and a compact legend naming each band with its swatch alone.
function reportAreaCard(block, model, measure, height, plotContext) {
  var card = el("article", "report-card report-area");
  var copySpec = plotContext ? function () {
    return {
      kind: "stacked",
      wording: plotExportWording({
        report: plotContext.report,
        measure: measure,
        level: plotContext.level,
        key: block.key,
        zoom: reportZoom,
        range: data ? data.range : null,
        currency: planCurrency
      }),
      measure: measure,
      currency: planCurrency,
      buckets: model.buckets,
      block: block,
      palette: activePalette,
      milestones: { on: milestonesDrawn(), marks: milestoneMarkList }
    };
  } : null;
  card.appendChild(reportTagCardHead(block, copySpec));
  var body = el("div", "report-area__body");
  var bands = areaBands(block, measure);
  var live = el("p", "report-chart__live");
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  body.appendChild(buildAreaChart(block, bands, model, live, measure, height));
  body.appendChild(live);
  var legend = el("div", "report-area__legend");
  var legendDefinitions = null;
  bands.forEach(function (band) {
    var item = el("span", "report-area__legend-item");
    if (band.title) {
      item.title = band.title;
      if (!legendDefinitions) {
        legendDefinitions = el("div", "sr-only");
        legendDefinitions.setAttribute("data-report-definitions", "");
        legend.appendChild(legendDefinitions);
      }
      addReportDefinition(legendDefinitions, item, band.title);
    }
    var swatch = el("i", "report-area__swatch");
    swatch.style.background = areaFill(band);
    item.appendChild(swatch);
    item.appendChild(document.createTextNode(band.label));
    legend.appendChild(item);
  });
  body.appendChild(legend);
  card.appendChild(body);
  return card;
}

// The area mode's responsive card grid, one card per key in the table's order.
function reportAreaGrid(model, split, measure, level) {
  var grid = el("div", "report-areagrid");
  split.blocks.forEach(function (block) {
    grid.appendChild(reportAreaCard(block, model, measure, null, { report: "by-tag", level: level }));
  });
  return grid;
}

// The merged By tag view: one block per key, a subtotal closing each, and the
// plan's own Total under them all, under either measure. The measure switch
// chooses FTE-days or Allocation and the heading names that measure; both
// measures draw the same selected tag rows in the same key order. The Table /
// Area switch and the measure switch share one right-aligned group above the
// content, aligned with the chooser's Tags row; Table stays the default.
function reportTagSection(model) {
  var measure = reportTagMeasure;
  var allocation = measure === "allocation";
  var cost = measure === "cost";
  var people = reportTagLevel === "people";
  var levels = people ? ["people"] : ["projects"];
  var scope = people ? TAG_SELECTION_BY_TAG_PEOPLE : undefined;
  var headers = [{ text: "Tag", cls: "report-table__name" }]
    .concat(reportBucketHeaders(model))
    .concat([
      {
        text: "Total",
        cls: REPORT_TOTAL_COL,
        title: allocation ? REPORT_TOTAL_ALLOC_TITLE : cost ? REPORT_TOTAL_COST_TITLE : REPORT_TOTAL_FTE_TITLE
      },
      { text: "Of plan", cls: "report-table__num", title: cost ? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE }
    ]);
  var split;
  if (allocation) split = people ? model.allocationByTagPeople : model.allocationByTag;
  else split = people ? model.byTagPeopleSplit : model.byTagSplit;
  // The subtitle describes what the active level and mode draw: the table
  // cards' rows and columns in Table mode, the per-key chart cards and their
  // bands in Area mode, wording people tags and project tags apart.
  var sub;
  if (reportTagMode === "area") {
    if (allocation) {
      sub = people
        ? "Stacked area charts per people key, one band per selected people tag plus any " +
          "Unattributed band, each band " +
          "its share of the whole-plan offered capacity in each " + reportBucketWord() +
          "; the stack reaches plan utilisation, above 100% is over-allocation, a " +
          "no-capacity bucket reads as no capacity, and the ruler or hover gives exact shares."
        : "Stacked area charts per key, one band per selected project tag, each band its " +
          "share of the capacity the plan offers in each " + reportBucketWord() + "; the " +
          "stack reaches plan utilisation, above 100% is over-allocation, a no-capacity " +
          "bucket reads as no capacity, and the ruler or hover gives exact shares.";
    } else if (cost) {
      sub = people
        ? "Stacked area charts per people key, one band per selected people tag plus any " +
          "Unattributed band, each band its Cost in each " + reportBucketWord() +
          ", stacked bottom-up in the table's own order; unrated work reads No rate."
        : "Stacked area charts per key, one band per selected project tag, each band its " +
          "Cost in each " + reportBucketWord() + ", stacked bottom-up in the table's own " +
          "order; unrated work reads No rate.";
    } else {
      sub = people
        ? "Stacked area charts per people key, one band per selected people tag plus any " +
          "Unattributed band, each band " +
          "the planned FTE-days of the people carrying it in each " + reportBucketWord() +
          ", stacked bottom-up in the table's own order; the stack reaches the plan total " +
          "and the ruler or hover gives exact bucket and tag figures."
        : "Stacked area charts per key, one band per selected project tag, each band the " +
          "project FTE-days carrying it in each " + reportBucketWord() + ", stacked " +
          "bottom-up in the table's own order; the stack reaches the plan total and the " +
          "ruler or hover gives exact bucket and tag figures.";
    }
  } else if (allocation) {
    sub = people
      ? "One row per people tag, showing each tag's share of the whole-plan offered capacity " +
        "in each " + reportBucketWord() + "; any weight points below Availability draw as an " +
        "Unattributed row; Total is its share over the period, Of plan is " +
        "its share of the plan's total FTE-days, and above 100% is over-allocation."
      : "One row per project tag, showing each tag's share of the capacity the plan offers " +
        "in each " + reportBucketWord() + "; Total is its share over the period, Of plan is " +
        "its share of the plan's total FTE-days, and above 100% is over-allocation.";
  } else if (cost) {
    sub = people
      ? "One row per people tag, splitting each Person's rated Cost across that key's tags by " +
        "weight, with any points below Availability in an Unattributed row; Total is its Cost " +
        "and Of plan its share of the plan's total Cost; unrated work reads No rate."
      : "One row per project tag, splitting each Project's rated Cost across that key's tags; " +
        "Total is the tag's Cost over the period and Of plan is its share of the plan's total " +
        "Cost; unrated work reads No rate.";
  } else {
    sub = people
      ? "One row per people tag, splitting each Person's planned FTE-days across that key's " +
        "tags by weight over their Availability, with any points below Availability in an " +
        "Unattributed row; Total is the tag's FTE-days over the period and Of plan is its " +
        "share of the plan's total FTE-days."
      : "One row per project tag, splitting each Project's FTE-days across that key's tags; " +
        "Total is the tag's FTE-days over the period and Of plan is its share of the plan's " +
        "total FTE-days.";
  }
  var section = reportSection(reportViewHeading("by-tag", measure, null, planCurrency), sub, reportTagControls());
  var bar = el("div", "report-tagbar");
  bar.appendChild(reportTagSplit(levels, scope));
  section.appendChild(bar);

  var offered = tagChoices(data, levels);
  if (people && offered.length === 0) {
    section.appendChild(reportMatrixNoTags("people"));
  } else if (!split) {
    // Nothing is ticked: the view says so rather than guessing at a taxonomy.
    section.appendChild(reportNothingSelected());
  } else if (people && split.blocks.length === 0) {
    section.appendChild(reportTagNoMatches());
  } else if (reportTagMode === "area") {
    section.appendChild(reportAreaGrid(model, split, measure, reportTagLevel));
  } else {
    section.appendChild(reportTagTableCards(model, split, headers, measure));
  }
  section.appendChild(reportAbsencesNote());
  return section;
}

// The By tag People level's clear state when a selected tag matches no Person
// the Filter leaves: no rows to split, so the line says which state it is in.
function reportTagNoMatches() {
  var note = el("p", "report__note");
  note.textContent = "No people match the selected tags.";
  return note;
}

// The one line both tag views carry where nothing is ticked: they say so rather
// than guessing at a taxonomy. One choice stored in the plan, one sentence.
function reportNothingSelected() {
  var note = el("p", "report__note");
  note.textContent = "Nothing is selected yet - tick the tags the rows should split by.";
  return note;
}

// The By project view's clear states: nothing ticked, or a selection that
// matches no Project the Filter leaves. Neither draws a table or a chart, so
// the line says which state the view is in rather than inventing rows.
function reportProjectEmpty(state) {
  var note = el("p", "report__note");
  note.textContent = state === "none-selected"
    ? "Nothing is selected yet - tick the tags the projects should match."
    : "No projects match the selected tags.";
  return note;
}

// Utilisation: the chart card and, beneath it, the four headline figures, per
// bucket, over the People the shared People-tag choice matches. The chart keeps
// the report's measured-width area-chart language, with capacity as the quiet
// roof band and allocation as the clear line and soft area beneath it. The
// shared Keys and Tags chooser takes its own full-width row below the header,
// sharing its selection with By person and the Tag matrix's People level; a
// view with no People tags, nothing ticked or no matching person draws its own
// clear line instead of figures.
function reportAllocationSection(model) {
  var chart = model.allocationChart;
  var filter = chart.filter;
  var sub = filter.state === "filtered"
    ? "Offered capacity is the quiet roof band and allocated work the line beneath it for the people " +
      "matching the selected tags; the stats below give their period totals, and the ruler reads each " +
      reportBucketWord() + "'s share and headroom."
    : "Offered capacity is the quiet roof band and allocated work the line beneath it; the stats below " +
      "give the plan's period totals, and the ruler reads each " + reportBucketWord() +
      "'s share and headroom.";
  var section = reportSection(reportViewLabel("allocation"), sub);
  var bar = el("div", "report-tagbar");
  bar.appendChild(reportTagSplit(["people"]));
  section.appendChild(bar);
  var body = el("div", "report-allocation");
  if (filter.offered === 0) {
    body.appendChild(reportMatrixNoTags("people"));
  } else if (filter.state === "none-selected" || filter.state === "no-matches") {
    body.appendChild(reportPersonEmpty(filter.state));
  } else {
    body.appendChild(reportAllocationCard(chart, model));
    body.appendChild(reportAllocationStats(chart.stats));
  }
  section.appendChild(body);
  section.appendChild(reportAbsencesNote());
  return section;
}

// One tag in the catalogue's first cell, in the box that is cut when the tag is
// longer than the column's cap. The cell itself cannot hold the cap - an
// auto-laid-out table ignores a max-width on its cells - so the box does, and
// the cell is then as wide as the tag up to it. The whole tag rides along as
// the cell's title whether or not it is cut: a title that appears only past the
// cap is one more thing to keep in step with what is drawn.
function reportTagCell(tag) {
  var box = el("span", "report-table__tag");
  box.textContent = tag;
  return { node: box, title: tag, cls: "report-table__name" };
}

// One cell of the Tag matrix: a record's values under one key, or the report's
// dash when it carries none, in the box that wraps them onto the lines the
// column can hold rather than running wide. The foot's own cells wrap the same
// way, because a key's whole tag list is longer than a value.
function reportMatrixCell(text) {
  var box = el("span", "report-table__values");
  box.textContent = text === "" ? "-" : text;
  return { node: box };
}

// A matrix foot cell, built from its entries: one inline element each, so an
// entry can explain the count it states on hover while the commas between them
// stay the plain text they always were. The box is the matrix's own cell, so the
// foot draws exactly as the cells above it do.
function reportMatrixEntries(entries) {
  var box = el("span", "report-table__values");
  var definitions = [];
  entries.forEach(function (entry, i) {
    if (i > 0) box.appendChild(document.createTextNode(", "));
    var item = el("span", "report-table__entry");
    item.textContent = entry.text;
    if (entry.title) item.title = entry.title;
    if (entry.title) definitions.push({ node: item, text: entry.title });
    box.appendChild(item);
  });
  if (entries.length === 0) box.textContent = "-";
  return { node: box, definitions: definitions };
}

// The Tag catalog's clear states in By record mode: nothing ticked, or a
// selection matching no record the view leaves at the active level. Neither
// draws a record table, so the line says which state the view is in and names
// the active level rather than inventing rows.
function reportCatalogEmpty(state, level) {
  var noun = level === "projects" ? "projects" : level === "assignments" ? "assignments" : "people";
  var note = el("p", "report__note");
  note.textContent = state === "none-selected"
    ? "Nothing is selected yet - tick the tags the " + noun + " should match."
    : "No " + noun + " match the selected tags.";
  return note;
}

// A quiet line in an empty By record card, or the name an unnamed Assignment
// falls back to: soft ink rather than a missing name that looks like a fault.
function reportQuietText(text) {
  var span = el("span", "report-table__quiet");
  span.textContent = text;
  return span;
}

// One By record table card: the card head names the level alone like a By tag
// key card, and the table shares the report's fixed column plan so the three
// record cards draw in the same table language as the counts and tag cards.
function reportRecordCard(title, headers, cols, rows) {
  var card = el("div", "report-card report-recordcard");
  card.appendChild(reportTagCardHead({ label: title }));
  card.appendChild(reportTable(headers, rows, null, cols));
  return card;
}

// One record's Tags cell: all its assigned tags as chips, stored text and
// weights included, or the quiet none.
function reportRecordTagsCell(record) {
  return { node: reportTagList(record.tags, record.tagLabels), cls: "report-table__tags" };
}

// The active level's By record table card - People, Projects or Assignments -
// from the records the view leaves. People and Projects are alphabetical by
// name; Assignments keep the view's order and carry their Person and Project
// beside their own name. The active level's tag choice narrows its whole
// records, and each matching record still lists every assigned tag.
function reportCatalogRecords(model) {
  var level = reportCatalogLevel;
  var records = model.catalog.records;
  var filter = records.filter || { active: false, state: "all" };
  if (filter.state === "none-selected" || filter.state === "no-matches") {
    return reportCatalogEmpty(filter.state, level);
  }

  function emptyRow(noun, span) {
    var text = filter.active ? "No matching " + noun + "." : "No " + noun + " in this report.";
    return { cells: [{ text: text, cls: "report-table__empty", colSpan: span }] };
  }

  var stack = reportScrollport(el("div", "report-recordcards"), "Tag catalog records");
  if (level === "projects") {
    var projectRows = records.projects.map(function (r) {
      return { cells: [
        { node: reportNameCell(r.name, r.colour), cls: "report-table__name" },
        reportRecordTagsCell(r)
      ] };
    });
    if (projectRows.length === 0) projectRows.push(emptyRow("projects", 2));
    stack.appendChild(reportRecordCard("Projects",
      [{ text: "Project", cls: "report-table__name" }, { text: "Tags", cls: "report-table__tags" }],
      ["report-col--name", "report-col--tags"], projectRows));
    return stack;
  }
  if (level === "assignments") {
    var assignmentRows = records.assignments.map(function (r) {
      var nameCell = r.name === ""
        ? { node: reportQuietText("an unnamed Assignment"), cls: "report-table__name" }
        : { text: r.name, cls: "report-table__name" };
      return { cells: [
        nameCell,
        { text: r.person, cls: "report-table__context" },
        { text: r.project, cls: "report-table__context" },
        reportRecordTagsCell(r)
      ] };
    });
    if (assignmentRows.length === 0) assignmentRows.push(emptyRow("assignments", 4));
    stack.appendChild(reportRecordCard("Assignments",
      [
        { text: "Assignment", cls: "report-table__name" },
        { text: "Person", cls: "report-table__context" },
        { text: "Project", cls: "report-table__context" },
        { text: "Tags", cls: "report-table__tags" }
      ],
      ["report-col--name", "report-col--context", "report-col--context", "report-col--tags"],
      assignmentRows));
    return stack;
  }
  var peopleRows = records.people.map(function (r) {
    return { cells: [
      { node: reportNameCell(r.name, personSlot(r.tags, tagKeyMap, tagSlotMap)), cls: "report-table__name" },
      reportRecordTagsCell(r)
    ] };
  });
  if (peopleRows.length === 0) peopleRows.push(emptyRow("people", 2));
  stack.appendChild(reportRecordCard("People",
    [{ text: "Person", cls: "report-table__name" }, { text: "Tags", cls: "report-table__tags" }],
    ["report-col--name", "report-col--tags"], peopleRows));
  return stack;
}

// Tag catalog: one row per tag in use at any of the three levels, with how many
// live records carry it at each, so a tag's level profile is one line rather
// than three views, under the By tag mode. The By record mode draws the same
// view's records instead: one table card for the active level alone, one row
// per record, every assigned tag as a chip, and the active level's chooser as
// an allow-list over whole records. The chips are the same chooser the by-tag
// views draw, told to read all three levels in By tag and only the active
// level's tags in By record; in By tag they narrow which rows are listed, never
// a listed tag's counts, and the Filter narrows that list further as it does in
// every view. The By tag rows are one flat alphabetical list by the whole tag
// text, with no key blocks. Nothing here is a time series, and the heading says
// what a dash is. It draws no bucket columns and reads no zoom, because a count
// has no period.
function reportCatalogSection(model) {
  var recordMode = reportCatalogMode === "record";
  var level = reportCatalogLevel;
  var sub;
  if (!recordMode) {
    sub = "One row per tag in use, key and all, with how many people, projects and assignments " +
      "carry it; a dash is a level the tag never appears at.";
  } else if (level === "projects") {
    sub = "One table for Projects, one row per project listing every tag it carries; the chosen " +
      "Project tags decide which projects match, and a project carrying none reads as none.";
  } else if (level === "assignments") {
    sub = "One table for Assignments, one row per assignment with its Person and Project and " +
      "every tag it carries; the chosen Assignment tags decide which assignments match, and " +
      "one carrying none reads as none.";
  } else {
    sub = "One table for People, one row per person listing every tag they carry; the chosen " +
      "People tags decide which people match, and a person carrying none reads as none.";
  }
  var section = reportSection(reportViewLabel("tags-catalog"), sub, reportCatalogControls());
  // By record offers only the active level's tags and writes that level's part
  // of the shared choice; By tag still offers all three levels for the counts.
  section.appendChild(reportTagSplit(recordMode ? [level] : TAG_CATALOG_LEVELS));
  if (recordMode) {
    section.appendChild(reportCatalogRecords(model));
  } else {
    var headers = [
      { text: "Tag", cls: "report-table__name" },
      { text: "People", cls: "report-table__num" },
      { text: "Projects", cls: "report-table__num" },
      { text: "Assignments", cls: "report-table__num" }
    ];
    var rows = model.catalog.rows.map(function (r) {
      return { cells: [
        reportTagCell(r.tag),
        reportCountCell(r.people),
        reportCountCell(r.projects),
        reportCountCell(r.assignments)
      ] };
    });
    // The foot counts rows and tagged records, worded for what it counts: adding
    // `squad:1` to `skill:Python` is not a number, so the first cell says how many
    // tags the numbers belong to. It states its own thing, so it carries no
    // title: there is no tag behind it to reveal.
    rows.push({ cls: "report-row--total", cells: [
      { text: model.catalog.total.tags + " tags", cls: "report-table__name" },
      reportCountCell(model.catalog.total.people),
      reportCountCell(model.catalog.total.projects),
      reportCountCell(model.catalog.total.assignments)
    ] });
    section.appendChild(reportTable(headers, rows, "catalog", null, "Tag catalog table"));
  }
  section.appendChild(reportAbsencesNote());
  return section;
}

// The Tag matrix: a matrix of who or what carries what at its active level -
// People, Projects or Assignments - with one row per record, one column per tag
// key the level's selected tags carry, the keyless tags under a final `No key`
// column, and each column's own foot counting the carriers of its tags. People
// rows are alphabetical with their tag slot swatch; delivery Project rows are
// alphabetical with their colour swatch; Assignment rows keep the view's order
// and carry their Person and Project as context columns with no swatch. A cell
// holds the record's values for that key, comma-separated, with any weight in
// brackets beside its value, and a dash where the record carries no tag with
// that key. The chips are the shared chooser, told the active level alone: a
// tag left out is in no cell and in no count, and a key whose every tag is left
// out takes its column and its foot with it. A level whose view offers no tags
// at all draws a clear line instead of rows of dashes; tags that exist but are
// all unticked keep the shared nothing-selected note. Nothing here is a time
// series: the Filter narrows the rows and the chips narrow the tags, and the
// report's zoom changes no figure. It carries no absences line: its numbers are
// counts of carriers, not figures net of absences.
function reportTagMatrixSection(model) {
  var level = reportMatrixLevel;
  var matrix = model.tagMatrix[level];
  var singular = level === "people" ? "person" : level === "projects" ? "project" : "assignment";
  var sub;
  if (level === "assignments") {
    sub = matrix.count + " assignments, " + matrix.tags + " tags; one row per assignment " +
      "with its person and project, one column per tag key the tags carry, and a dash is " +
      "an assignment carrying no tag with that key.";
  } else {
    sub = matrix.count + " " + level + ", " + matrix.tags + " tags; one row per " + singular +
      ", one column per tag key the tags carry, and a dash is a " + singular +
      " carrying no tag with that key.";
  }
  var section = reportSection(reportViewHeading("tag-matrix", null, level), sub,
    reportMatrixControls());
  // Only the active level's offering is written: the other levels' choices and
  // the catalogue's wider choice keep whatever they were set to.
  section.appendChild(reportTagSplit([level]));

  if (matrix.offered === 0) {
    section.appendChild(reportMatrixNoTags(level));
  } else if (matrix.columns.length === 0) {
    section.appendChild(reportNothingSelected());
  } else {
    // One column per key, in the order the keys were given, and the report's
    // own dash wherever a record carries nothing under one. Assignments put
    // their Person and Project beside their own name as context columns.
    var headers = [{
      text: level === "people" ? "Person" : level === "projects" ? "Project" : "Assignment",
      cls: "report-table__name"
    }];
    if (level === "assignments") {
      headers.push({ text: "Person", cls: "report-table__context" });
      headers.push({ text: "Project", cls: "report-table__context" });
    }
    headers = headers.concat(matrix.columns.map(function (column) { return { text: column.label }; }));
    var rows = matrix.rows.map(function (row) {
      var cells;
      if (level === "people") {
        // Marked with the Person's own colour slot, as the by-person tables mark
        // them, so the report names a person the same way in both.
        cells = [{ node: reportNameCell(row.name, personSlot(row.tags, tagKeyMap, tagSlotMap)),
          cls: "report-table__name" }];
      } else if (level === "projects") {
        cells = [{ node: reportNameCell(row.name, row.colour), cls: "report-table__name" }];
      } else {
        cells = [
          row.name === ""
            ? { node: reportQuietText("an unnamed Assignment"), cls: "report-table__name" }
            : { text: row.name, cls: "report-table__name" },
          { text: row.person, cls: "report-table__context" },
          { text: row.project, cls: "report-table__context" }
        ];
      }
      row.cells.forEach(function (text) { cells.push(reportMatrixCell(text)); });
      return { cells: cells };
    });

    // The foot: the records the counts below belong to, then each key's tags a
    // shown record carries with their carrier counts, the records carrying none
    // last - the catalogue's own foot read across the columns instead of down
    // them, its first cell a count worded the catalogue's way rather than a
    // label. Assignments leave their two context cells blank so the key feet
    // line up under their columns.
    var foot = [{ text: matrix.count + " " + level, cls: "report-table__name" }];
    if (level === "assignments") {
      foot.push({ text: "", cls: "report-table__context" });
      foot.push({ text: "", cls: "report-table__context" });
    }
    matrix.columns.forEach(function (column) {
      var entries = column.counts.map(function (count) {
        return { text: count.value + " (" + count.people + ")", title: count.title };
      });
      if (column.none > 0) entries.push({ text: "none (" + column.none + ")" });
      foot.push(reportMatrixEntries(entries));
    });
    rows.push({ cls: "report-row--total", cells: foot });

    section.appendChild(reportTable(headers, rows, "coverage", null, "Tag matrix table"));
  }
  return section;
}

// A Tag matrix level whose view offers no tags at all says so plainly rather
// than drawing rows of dashes.
function reportMatrixNoTags(level) {
  var note = el("p", "report__note");
  note.textContent = "No " + (level === "people" ? "people" :
    level === "projects" ? "project" : "assignment") + " tags in this report.";
  return note;
}

function render(opts) {
  if (!data) return;
  var scrollLeft = scroller.scrollLeft;
  // A panel stays open across a redraw only when it asked to: the Sprints
  // panel rebuilds its own list and must not be closed by the refresh that
  // follows each edit.
  if (!(opts && opts.keepPanel)) closePanel(false);
  tl.innerHTML = "";
  resetReportCharts();
  // The plan's rail holds Projects and is emptied before its list is redrawn.
  // A report's rail holds reports rather than Projects, so it has nothing here.
  if (stackList) stackList.innerHTML = "";
  indexData();
  pruneSelection();
  updateSelectionSurface();
  contextEl.textContent = rangeLabel(data.range.start, data.range.end);
  syncSaveStatus();
  syncHistoryControls();
  syncZoomControls();
  updateTodayControl();

  // The report shares everything above - the period line, the save status, the
  // disabled grid controls, the zoom - and then draws its own content instead
  // of the grid.
  if (isReport) { renderReport(); return; }

  if (filterQuery.trim() !== "" && filterIsEmpty({
    people: gridPeople,
    projects: gridProjects,
    assignments: gridAssignments
  })) {
    tl.classList.add("is-empty");
    // An empty grid draws no axis, so it takes no milestone band either.
    root.classList.remove("is-milestones");
    tl.appendChild(buildEmptyState());
    drawStack();
    marker = null;
    scroller.scrollLeft = 0;
    syncStackToggle();
    syncMinimap();
    return;
  }
  tl.classList.remove("is-empty");
  tl.style.setProperty("--days", DAYS);
  // The milestone band is part of the axis, so the axis's own height has to
  // know whether it is there before the rows are laid out under it.
  root.classList.toggle("is-milestones", milestonesDrawn());

  var overlay = null;
  if (highlightWeekends) {
    overlay = el("div", "weekends");
    weekends().forEach(function (w) {
      overlay.appendChild(set(el("span", "weekend"), w.i, w.n));
    });
  }

  var rules = gridDividers ? buildRules() : null;
  var milestoneOverlay = milestonesDrawn() ? buildMilestoneRules() : null;

  var corner = el("div", "tl__corner");
  var cornerLabel = el("span", "tl__corner-label");
  cornerLabel.textContent = "People";
  corner.appendChild(cornerLabel);
  // The add action sits in the column header it belongs to. Its visible label
  // is the plus, so the accessible name carries the meaning.
  var addPerson = el("button", "add");
  addPerson.type = "button";
  addPerson.id = "add-person";
  addPerson.setAttribute("aria-label", "Add person");
  addPerson.setAttribute("title", "Add person");
  addPerson.textContent = "+";
  addPerson.addEventListener("click", function (e) {
    openPersonPanel(null, e.currentTarget);
  });
  corner.appendChild(addPerson);
  // The People column's sort control sits beside its title, beside the add
  // control, and is re-attached here because the corner is rebuilt each draw.
  if (peopleSortButton) corner.appendChild(peopleSortButton);

  var rows = drawRows();

  if (overlay) tl.appendChild(overlay);
  // After the weekend band and before the rows, at the same stacking level:
  // that is what puts a divider above the shading and behind the blocks.
  if (rules) tl.appendChild(rules);
  tl.appendChild(corner);
  tl.appendChild(drawAxis());
  tl.appendChild(rows.heads);
  tl.appendChild(rows.body);
  // The milestone rules follow the rows, so a rule paints over the block it
  // crosses. They also follow the dividers at the same stacking level, so a
  // date's own rule still paints over a grid divider it happens to share.
  if (milestoneOverlay) tl.appendChild(milestoneOverlay);
  if (markerVisible) {
    tl.appendChild(drawMarker());
  } else {
    // No line and no chip, so nothing on screen to drag or to press. The index
    // stays where it is, which is what keeps the figures reading today.
    marker = null;
    markerDate = null;
  }

  drawStack();

  markerIndex = clamp(markerIndex, 0, DAYS - 1);
  setMarker(markerIndex);

  scroller.scrollLeft = scrollLeft;
  drawBlockLabels();
  fitMilestoneAxis();
  syncStackToggle();
  syncMinimap();
  // A held copy outlives the redraw, so the tint and the ghost are put back
  // over the freshly drawn rows.
  updatePastePreview();
  applySelectionVisuals();
}

/* --- wiring -------------------------------------------------------------- */

function bindChrome() {
  // The add control is the rail's own, so the report has none to bind.
  var addBtn = document.getElementById("add-project");
  if (addBtn) {
    addBtn.addEventListener("click", function (e) {
      openProjectPanel(null, e.currentTarget);
    });
  }
  // The Today control returns the owner to now: it brings today back into the
  // middle of the view and puts the Marker back on today. When the set period
  // excludes today it is inert, and updateTodayControl announces that.
  var todayBtn = document.getElementById("today");
  if (todayBtn) {
    todayBtn.addEventListener("click", function () { goToToday(); });
  }
  // Undo and Redo step the server's history. Ctrl+Z and Ctrl+Y run the same
  // path through onHistoryKey; the buttons stay as they are.
  if (undoBtn) undoBtn.addEventListener("click", undoPlan);
  if (redoBtn) redoBtn.addEventListener("click", redoPlan);
  panelLayer.addEventListener("pointerdown", function (e) {
    if (e.target === panelLayer) closePanel(true);
  });
  // A press outside an open operations-panel row menu closes it; the panel that
  // built the menu owns the closer.
  document.addEventListener("pointerdown", function (e) {
    if (adoRowMenuCloser) adoRowMenuCloser(e);
  });
  // A selection's Escape stands down to a panel, the Settings menu or a drag in
  // flight, and clears the selection before the clipboard handler sees the key.
  // Registered before the panel's own Escape so an open panel still claims the
  // first press.
  document.addEventListener("keydown", onSelectionEscape);
  // Escape clears the Session clipboard for all three kinds, so a copy picked up
  // by mistake is abandoned the same way whatever it holds - and with it the
  // row's tint and the paste's ghost. It stands down when something nearer
  // claims the key, which is why it is registered before the panel's own: a
  // panel, the Settings menu, a list inside a panel, and a drag already in flight
  // all keep the Escape they have, and only a second press reaches the clipboard.
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (panel || (optionsMenu && !optionsMenu.hidden)) return;
    if (root.classList.contains("is-dragging")) return;
    if (!clipboardKind(clipboard)) return;
    clipboard = null;
    updatePastePreview();
    e.preventDefault();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && panel) closePanel(true);
  });
  // Tab and Shift+Tab stay inside an open panel, nested menus and popovers
  // included, rather than moving into the inert page behind it.
  document.addEventListener("keydown", onPanelTabKey);
  // Copy and paste what the pointer is over: a Project from a rail row, a
  // Person from a row header, an Assignment from a block. They stand down inside
  // text fields, so the browser's own keys are untouched there.
  document.addEventListener("keydown", onClipboardKey);
  // Delete removes the Assignment under the pointer, beside them.
  document.addEventListener("keydown", onDeleteKey);
  // Ctrl+Z and Ctrl+Y step the plan's history, beside the Undo and Redo buttons.
  document.addEventListener("keydown", onHistoryKey);
  // N opens the New assignment panel from the keyboard without adding a
  // control to the top bar; drags remain the pointer shortcuts.
  document.addEventListener("keydown", onNewAssignmentKey);
  // Shift-drag on the grid draws the selection box; Shift-click toggles one
  // block. The capture phase keeps every plain drag, resize and range draw
  // untouched.
  tl.addEventListener("pointerdown", onGridShiftPointerDown, true);
  window.addEventListener("pointermove", onClipboardPointerMove);
  document.documentElement.addEventListener("pointerleave", onClipboardPointerLeave);
  // A sideways scroll moves the grid's visible left edge, and with it which
  // paper labels the sticky column would cover, so the labels are re-decided
  // as the timeline scrolls.
  // A panel is modal over an inert grid, so a grid scroll never moves a panel
  // under the pointer; only the labels and the Minimap window follow it.
  scroller.addEventListener("scroll", function () {
    queueBlockLabels();
    updateMinimapWindow();
  });

  // Everything a label's room is decided from: the window, a scale change
  // (whose block widths animate, so the pass runs again when they settle)
  // and the bundled font, which may arrive after the first paint. None of
  // them reloads the page.
  window.addEventListener("resize", repositionPopovers);
  window.addEventListener("resize", function () {
    // The reader's text size can change here, which moves the row height at
    // which the row header's two lines stop fitting, and the axis label's own
    // width with it.
    applyRowHeight();
    queueBlockLabels();
    fitMilestoneAxis();
    updateMinimapWindow();
  });
  tl.addEventListener("transitionend", function (e) {
    if (e.propertyName === "width") queueBlockLabels();
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { drawBlockLabels(); fitMilestoneAxis(); fitReportCharts(true); });
  }
}

/* --- filter control ------------------------------------------------------ */

var filterEl = null;
var filterInput = null;
var filterClear = null;
var filterScopeBtn = null;
var filterScopesEl = null;
var filterSuggestEl = null;
var suggestionList = [];
var suggestionIndex = -1;

function scopeSwitches() {
  return filterScopesEl.querySelectorAll("[data-scope]");
}

// The rest of the control follows the session's filter: the scope summary, the
// clear affordance and each switch's announced state.
function updateFilterChrome() {
  if (!filterEl) return;
  var term = parseFilterTerm(filterInput.value);
  // A typed term aims at one field, so the plain-term scope is still
  // described but visibly set aside while one is in the field.
  var overridden = term.kind === "field";
  // The button names the count; the full selection, and the note that a typed
  // term sets the scope aside, ride on the accessible label.
  filterScopeBtn.textContent = scopeLabel(filterScopes);
  filterScopeBtn.setAttribute("aria-label", overridden
    ? "Look in - " + scopeSummary(filterScopes) + ", ignored because a typed term names its own field"
    : "Look in - " + scopeSummary(filterScopes));
  filterScopeBtn.classList.toggle("is-overridden", overridden);
  filterClear.hidden = filterInput.value === "";
  scopeSwitches().forEach(function (btn) {
    var on = !!filterScopes[btn.getAttribute("data-scope")];
    btn.setAttribute("aria-checked", on ? "true" : "false");
  });
}

function hideSuggestions() {
  suggestionList = [];
  suggestionIndex = -1;
  filterSuggestEl.hidden = true;
  filterSuggestEl.innerHTML = "";
  filterInput.setAttribute("aria-expanded", "false");
  filterInput.removeAttribute("aria-activedescendant");
}

function highlightSuggestion() {
  var rows = filterSuggestEl.querySelectorAll(".filter__hit");
  for (var i = 0; i < rows.length; i++) {
    rows[i].classList.toggle("is-sel", i === suggestionIndex);
    rows[i].setAttribute("aria-selected", i === suggestionIndex ? "true" : "false");
  }
  var active = rows[suggestionIndex];
  if (active) {
    filterInput.setAttribute("aria-activedescendant", active.id);
    active.scrollIntoView({ block: "nearest" });
  } else {
    filterInput.removeAttribute("aria-activedescendant");
  }
}

function updateSuggestions() {
  if (!filterEl) return;
  var q = filterInput.value.trim();
  if (q === "") { hideSuggestions(); return; }
  // An untyped query leads with the broad search it would run, so the row that
  // names it comes first and the vocabulary it found follows.
  var found = filterSuggestions(data, q, filterScopes);
  var everywhere = searchEverywhereSuggestion(data, q, filterScopes);
  suggestionList = (everywhere ? [everywhere].concat(found) : found).slice(0, SUGGESTION_LIMIT);
  if (suggestionList.length === 0) { hideSuggestions(); return; }
  suggestionIndex = 0;
  filterSuggestEl.innerHTML = "";
  suggestionList.forEach(function (item, i) {
    var row = el("button", "filter__hit");
    row.type = "button";
    row.id = "filter-hit-" + i;
    row.setAttribute("role", "option");
    var src = el("span", "filter__src");
    src.textContent = item.source;
    var val = el("span", "filter__val");
    val.textContent = item.value;
    var n = el("span", "filter__n");
    n.textContent = item.matchLabel;
    row.appendChild(src);
    row.appendChild(val);
    row.appendChild(n);
    // Keep the input focused so the click lands and the dropdown stays put.
    row.addEventListener("mousedown", function (e) { e.preventDefault(); });
    row.addEventListener("click", function () { applySuggestion(item); });
    filterSuggestEl.appendChild(row);
  });
  filterSuggestEl.hidden = false;
  placePopover(filterSuggestEl, filterInput, "center");
  filterInput.setAttribute("aria-expanded", "true");
  highlightSuggestion();
}

function applySuggestion(item) {
  clearSelection();
  // A prefix is only a start: keep the caret in the field and offer the
  // field's own vocabulary. A value completes the term.
  filterInput.value = item.insert || item.value;
  filterQuery = filterInput.value;
  updateFilterChrome();
  if (item.kind === "prefix") {
    render();
    filterInput.focus();
    updateSuggestions();
    return;
  }
  hideSuggestions();
  render();
}

function clearFilter() {
  clearSelection();
  filterInput.value = "";
  filterQuery = "";
  hideSuggestions();
  updateFilterChrome();
  render();
  filterInput.focus();
}

function setScope(key, on) {
  clearSelection();
  filterScopes[key] = on;
  updateFilterChrome();
  updateSuggestions();
  render();
}

function openScopes(open) {
  if (open && optionsMenu && !optionsMenu.hidden) openOptions(false);
  if (open) closeSortMenus();
  filterScopesEl.hidden = !open;
  filterScopeBtn.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) {
    hideSuggestions();
    placePopover(filterScopesEl, filterScopeBtn, "right");
  }
}

function initFilter() {
  filterEl = document.getElementById("filter");
  filterInput = document.getElementById("filter-input");
  filterClear = document.getElementById("filter-clear");
  filterScopeBtn = document.getElementById("filter-scope");
  filterScopesEl = document.getElementById("filter-scopes");
  filterSuggestEl = document.getElementById("filter-suggest");
  if (!filterEl || !filterInput) return;

  // The carried-in Filter, if any, is already in filterQuery; show it.
  filterInput.value = filterQuery;
  filterInput.addEventListener("input", function () {
    filterQuery = filterInput.value;
    clearSelection();
    updateFilterChrome();
    updateSuggestions();
    render();
  });
  filterInput.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown" && suggestionList.length) {
      suggestionIndex = Math.min(suggestionIndex + 1, suggestionList.length - 1);
      highlightSuggestion();
      e.preventDefault();
    } else if (e.key === "ArrowUp" && suggestionList.length) {
      suggestionIndex = Math.max(suggestionIndex - 1, 0);
      highlightSuggestion();
      e.preventDefault();
    } else if (e.key === "Enter" && suggestionIndex >= 0 && suggestionList[suggestionIndex]) {
      applySuggestion(suggestionList[suggestionIndex]);
      e.preventDefault();
    } else if (e.key === "Escape") {
      if (!filterSuggestEl.hidden) hideSuggestions();
      else if (!filterScopesEl.hidden) openScopes(false);
      else clearFilter();
      e.preventDefault();
    } else if (e.key === "Tab") {
      hideSuggestions();
    }
  });
  filterInput.addEventListener("blur", function () {
    window.setTimeout(function () {
      if (!filterEl.contains(document.activeElement)) hideSuggestions();
    }, 0);
  });

  filterClear.addEventListener("click", function () { clearFilter(); });
  filterScopeBtn.addEventListener("click", function () {
    openScopes(filterScopesEl.hidden);
  });
  filterScopeBtn.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || filterScopesEl.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    openScopes(false);
    filterScopeBtn.focus();
  });
  filterScopesEl.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || filterScopesEl.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    openScopes(false);
    filterScopeBtn.focus();
  });
  // Focus leaving the Look in popover and its trigger closes it, so Tab never
  // walks away from a list left floating over the page.
  filterEl.addEventListener("focusout", function () {
    window.setTimeout(function () {
      if (filterScopesEl.hidden) return;
      if (filterEl.contains(document.activeElement)) return;
      openScopes(false);
    }, 0);
  });
  scopeSwitches().forEach(function (btn) {
    btn.addEventListener("click", function () {
      var key = btn.getAttribute("data-scope");
      setScope(key, !filterScopes[key]);
    });
  });

  document.addEventListener("pointerdown", function (e) {
    if (filterEl.contains(e.target)) return;
    if (!filterScopesEl.hidden) openScopes(false);
    hideSuggestions();
  });

  updateFilterChrome();
}

/* --- sort controls ------------------------------------------------------- */

// The sort control in each column's own header: a quiet icon button in the
// same style and hit area as the add control, opening a small menu of that
// list's keys and an ascending/descending toggle. It is a real button with an
// accessible name and state, and the menu is keyboard-operable. The two lists
// sort independently and the state is session-only.

var peopleSortButton = null;
var sortControls = {};
var SORT_LABELS = { projects: "projects", people: "people" };
var ADO_STACK_RANK_KEY = "adoStackRank";

var SORT_ICON =
  '<svg class="sort__glyph" viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
  'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M5 12.5v-9M5 3.5 2.5 6M5 3.5 7.5 6"/>' +
  '<path d="M11 3.5v9M11 12.5 8.5 10M11 12.5 13.5 10"/></svg>';

function sortMenuItems(menu) {
  return Array.prototype.slice.call(menu.querySelectorAll(".sort__item:not([disabled])"));
}

function closeSortMenus() {
  Object.keys(sortControls).forEach(function (kind) {
    var c = sortControls[kind];
    if (!c) return;
    c.menu.hidden = true;
    c.button.setAttribute("aria-expanded", "false");
  });
}

function placeSortMenu(kind) {
  var c = sortControls[kind];
  if (!c || c.menu.hidden) return;
  placePopover(c.menu, c.button, "left");
}

function openSortMenu(kind, open, focusFirst) {
  var c = sortControls[kind];
  if (!c) return;
  if (open) {
    closeSortMenus();
    if (optionsMenu && !optionsMenu.hidden) openOptions(false);
    if (filterScopesEl && !filterScopesEl.hidden) openScopes(false);
    updateSortControl(kind);
  }
  c.menu.hidden = !open;
  c.button.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) {
    placeSortMenu(kind);
    if (focusFirst) {
      var first = sortMenuItems(c.menu)[0];
      if (first) first.focus();
    }
  }
}

// The menu's own state: which key is in force, and the direction toggle. The
// trigger's accessible name carries the same thing, so the control states what
// it is doing rather than only that it exists.
function updateSortControl(kind) {
  var c = sortControls[kind];
  if (!c) return;
  var state = sortState[kind];
  var label = SORT_LABELS[kind];
  var name = "Sort " + label;
  if (state && findSortKey(kind, state.key)) {
    name += ", by " + findSortKey(kind, state.key).label + " " +
      directionLabel(state.direction).toLowerCase();
  }
  c.button.setAttribute("aria-label", name);
  c.button.setAttribute("title", name);
  sortKeys(kind).forEach(function (def) {
    c.keyButtons[def.key].setAttribute("aria-checked",
      state && state.key === def.key ? "true" : "false");
  });
  var descending = !!state && state.direction === DESCENDING;
  c.dirBtn.setAttribute("aria-checked", descending ? "true" : "false");
  c.dirBtn.disabled = !state;
  c.dirBtn.setAttribute("aria-disabled", state ? "false" : "true");
  c.dirLabel.textContent = directionLabel(state ? state.direction : ASCENDING);
}

function applySort(kind, state) {
  sortState[kind] = state;
  updateSortControl(kind);
  closeSortMenus();
  render();
  persistView();
  var c = sortControls[kind];
  if (c) c.button.focus();
}

// Picking ADO stack rank reads the ranks before the key becomes the order: this
// press is the only place the app asks ADO for them, and a refused fetch leaves
// both the sort and the order exactly as they were. Picking the key again while
// it is in force is the refresh; the direction toggle reuses these ranks.
function selectAdoStackRankSort() {
  api("POST", "/api/ado/stack-ranks", {}).then(function (reply) {
    adoStackRanks = normalizeAdoStackRanks(reply && reply.ranks);
    applySort("projects", selectSortKey("projects", sortState.projects, ADO_STACK_RANK_KEY));
  }).catch(showError);
}

function buildSortControl(kind) {
  var label = SORT_LABELS[kind];
  var button = el("button", "add sort__btn");
  button.type = "button";
  button.setAttribute("aria-haspopup", "true");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", "Sort " + label);
  button.setAttribute("title", "Sort " + label);
  button.innerHTML = SORT_ICON;
  button.addEventListener("click", function () {
    openSortMenu(kind, sortControls[kind].menu.hidden, false);
  });
  button.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") { openSortMenu(kind, true, true); e.preventDefault(); }
  });

  var menu = el("div", "sort__menu");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Sort " + label);
  menu.hidden = true;

  var keyButtons = {};
  sortKeys(kind).forEach(function (def) {
    var item = el("button", "sort__item");
    item.type = "button";
    item.setAttribute("role", "menuitemradio");
    item.setAttribute("aria-checked", "false");
    var tick = el("span", "sort__tick");
    tick.setAttribute("aria-hidden", "true");
    item.appendChild(tick);
    item.appendChild(document.createTextNode(def.label));
    item.addEventListener("click", function () {
      if (kind === "projects" && def.key === ADO_STACK_RANK_KEY) {
        selectAdoStackRankSort();
        return;
      }
      applySort(kind, selectSortKey(kind, sortState[kind], def.key));
    });
    keyButtons[def.key] = item;
    menu.appendChild(item);
  });

  var sep = el("div", "sort__sep");
  sep.setAttribute("role", "separator");
  menu.appendChild(sep);

  var dirBtn = el("button", "sort__item sort__item--direction");
  dirBtn.type = "button";
  dirBtn.setAttribute("role", "menuitemcheckbox");
  dirBtn.setAttribute("aria-checked", "false");
  var dirGlyph = el("span", "sort__dir");
  dirGlyph.setAttribute("aria-hidden", "true");
  dirGlyph.textContent = "\u2195";
  var dirLabel = el("span", "sort__dir-label");
  dirBtn.appendChild(dirGlyph);
  dirBtn.appendChild(dirLabel);
  dirBtn.addEventListener("click", function () {
    if (!sortState[kind]) return;
    applySort(kind, toggleSortDirection(sortState[kind]));
  });
  menu.appendChild(dirBtn);

  // The menu is fixed to the viewport and placed against its trigger, so the
  // Stack rail's own scroller can never clip it. It lives on the body rather
  // than in the rebuilt corner, so a redraw does not lose it.
  document.body.appendChild(menu);
  sortControls[kind] = {
    button: button, menu: menu, keyButtons: keyButtons, dirBtn: dirBtn, dirLabel: dirLabel
  };

  menu.addEventListener("keydown", function (e) {
    var items = sortMenuItems(menu);
    if (!items.length) return;
    var i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { items[(i + 1) % items.length].focus(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { items[(i - 1 + items.length) % items.length].focus(); e.preventDefault(); }
    else if (e.key === "Home") { items[0].focus(); e.preventDefault(); }
    else if (e.key === "End") { items[items.length - 1].focus(); e.preventDefault(); }
    else if (e.key === "Escape") { closeSortMenus(); button.focus(); e.preventDefault(); }
  });

  updateSortControl(kind);
  return button;
}

function initSortControls() {
  // The sort is the grid's: it orders the Rail's Projects and the People
  // column. A report's rail lists reports, and its pivots read the sort the plan
  // stored, so a report mounts no sort control at all.
  if (isReport) return;
  var stackHead = document.querySelector(".stack__head");
  if (stackHead) stackHead.appendChild(buildSortControl("projects"));
  peopleSortButton = buildSortControl("people");
  var corner = tl.querySelector(".tl__corner");
  if (corner) corner.appendChild(peopleSortButton);
  document.addEventListener("pointerdown", function (e) {
    var inside = Object.keys(sortControls).some(function (kind) {
      var c = sortControls[kind];
      return c && (c.menu.contains(e.target) || c.button.contains(e.target));
    });
    if (!inside) closeSortMenus();
  });
}

/* --- view state ---------------------------------------------------------- */

// The saved settings in the shape public/lib/view.mjs owns, read from the
// interface's own state, which every setter keeps in step.
function currentView() {
  return {
    zoom: root.getAttribute("data-zoom"),
    reportZoom: reportZoom,
    reportView: reportView,
    reportTagMeasure: reportTagMeasure,
    reportTagMode: reportTagMode,
    reportTagLevel: reportTagLevel,
    reportProjectMeasure: reportProjectMeasure,
    reportProjectMode: reportProjectMode,
    reportPersonMeasure: reportPersonMeasure,
    reportCatalogMode: reportCatalogMode,
    reportCatalogLevel: reportCatalogLevel,
    reportMatrixLevel: reportMatrixLevel,
    rowHeight: rowHeight,
    gridSpacing: {
      day: gridSpacing.day,
      week: gridSpacing.week,
      sprint: gridSpacing.sprint,
      month: gridSpacing.month
    },
    weekends: highlightWeekends,
    holidays: highlightHolidays,
    milestones: milestoneRules,
    availabilityLines: availabilityLines,
    assignments: assignmentsVisible,
    dividers: gridDividers,
    minimap: minimapEnabled,
    marker: markerVisible,
    adoMarks: adoMarks,
    palette: activePalette,
    blockLabel: blockLabelSetting,
    stackCollapsed: stackCollapsed,
    stackValue: stackValue,
    sort: { projects: sortState.projects, people: sortState.people },
    adoStackRanks: Object.assign({}, adoStackRanks)
  };
}

// Put a stored view into the interface's own state, normalising it first so a
// malformed key falls back on its own. Only the state the next draw reads is
// set here; the caller redraws. The Filter is deliberately not part of the
// view, and neither is the Marker's date - only whether it is drawn.
function adoptView(view) {
  var v = normalizeView(view);
  activePalette = v.palette;
  root.setAttribute("data-palette", v.palette);
  root.setAttribute("data-zoom", v.zoom);
  // The run's own zoom level, kept beside the grid's. A report page draws it
  // as its buckets; the grid page only stores it back unchanged.
  reportZoom = v.reportZoom;
  // The report's selected view, kept beside its zoom; the grid page only
  // stores it back unchanged.
  reportView = v.reportView;
  reportTagMeasure = v.reportTagMeasure;
  reportTagMode = v.reportTagMode;
  reportTagLevel = v.reportTagLevel;
  reportProjectMeasure = v.reportProjectMeasure;
  reportProjectMode = v.reportProjectMode;
  reportPersonMeasure = v.reportPersonMeasure;
  reportCatalogMode = v.reportCatalogMode;
  reportCatalogLevel = v.reportCatalogLevel;
  reportMatrixLevel = v.reportMatrixLevel;
  rowHeight = v.rowHeight;
  gridSpacing = Object.assign({}, v.gridSpacing);
  highlightWeekends = v.weekends;
  highlightHolidays = v.holidays;
  milestoneRules = v.milestones;
  availabilityLines = v.availabilityLines;
  assignmentsVisible = v.assignments;
  gridDividers = v.dividers;
  minimapEnabled = v.minimap;
  markerVisible = v.marker;
  adoMarks = v.adoMarks;
  blockLabelSetting = v.blockLabel;
  stackCollapsed = v.stackCollapsed;
  stackValue = v.stackValue;
  sortState = { projects: v.sort.projects, people: v.sort.people };
  adoStackRanks = Object.assign({}, v.adoStackRanks);
  // Apply the stored width now, before the caller's first draw, so a spacing
  // other than the stylesheet's default is what the first paint shows.
  applyGridSpacing();
  return v;
}

// Store the whole view whenever the owner changes a setting, so the config
// always holds one consistent snapshot. Writes are serialised in the order the
// changes were made: the view is sent whole, so two writes that overlap on the
// wire could otherwise land out of order and leave the config holding an
// earlier state - which a press-and-press-again stepper makes likely. A failed
// write is reported and the change simply does not survive a reload.
var viewWrite = Promise.resolve();
function persistView() {
  var view = currentView();
  viewWrite = viewWrite.then(function () {
    return api("POST", "/api/view", view).catch(showError);
  });
}

// Reset view: every saved setting back to the default the app ships with, in
// one action. The plan path and the Filter are deliberately left alone, and so
// is the Marker's date - only its visibility is a saved setting - which is why
// the owner named it Reset view rather than Reset config.
function resetView() {
  clearSelection();
  adoptView(VIEW_DEFAULTS);
  applyZoom(root.getAttribute("data-zoom"));
  applyRowHeight();
  updateOptionsMenu();
  updatePaletteMenu();
  updateBlockLabelMenu();
  updateStackValueMenu();
  updateSortControl("projects");
  updateSortControl("people");
  render();
  persistView();
  openOptions(false);
  if (optionsBtn) optionsBtn.focus();
}

/* --- options menu -------------------------------------------------------- */

var optionsEl = null;
var optionsBtn = null;
var optionsMenu = null;
var optionButtons = {};
var paletteButtons = {};
var blockLabelButtons = {};
var currencyButtons = {};
var stackValueButtons = {};
var disclosureRows = {};
var openDisclosureKey = null;
var rangeStartInput = null;
var rangeEndInput = null;
var rangeError = null;
var stepInput = null;
var stepError = null;
var sprintsOptionDetail = null;
var holidaysOptionDetail = null;
var tagsOptionDetail = null;
var milestonesOptionDetail = null;
var planFileState = null;
var planFileOptionDetail = null;
var adoState = null;
var adoOptionDetail = null;
var serverLogsOptionDetail = null;
// The Server logs dock: its selected level and buffer live on the server, while
// its viewport height and whether it is open are this page's session only.
var serverLogsLevel = "info";
var serverLogsLines = [];
var serverLogsFailed = [];
var serverLogsRenderedKey = null;
var serverLogsLimit = 500;
var serverLogsDock = null;
var serverLogsGrip = null;
var serverLogsViewport = null;
var serverLogsPre = null;
var serverLogsEmptyEl = null;
var serverLogsHintEl = null;
var serverLogsCopyBtn = null;
var serverLogsClearBtn = null;
var serverLogsLevelButtons = {};
var serverLogsHeightRem = SERVER_LOGS_HEIGHT_DEFAULT;
var serverLogsStream = null;
var serverLogsReturn = null;

// The rows a divider sits above, set from options.mjs' grouping rule as the
// menu is built; every row builder asks it through optionRowClass, so no row
// is set off merely because it is an action.
var optionGroupDividers = [];

function optionRowClass(key) {
  return optionGroupDividers.indexOf(key) === -1 ? "options__item" : "options__item options__item--group";
}

// The Settings popover's top-level rows, in DOM order and without the choices
// inside a disclosure panel: the rows the popover's own arrow keys walk.
function optionTopRows() {
  if (!optionsMenu) return [];
  return Array.prototype.slice.call(optionsMenu.querySelectorAll("button.options__item")).filter(function (btn) {
    return !btn.closest(".options__disclosure");
  });
}

function optionTopRowOf(node) {
  var btn = node && node.closest ? node.closest("button.options__item") : null;
  if (!btn || btn.closest(".options__disclosure")) return null;
  return btn;
}

// Opening the popover puts keyboard focus on its first enabled row, so a press
// on the glyph or ArrowDown lands somewhere useful rather than on a hidden
// container.
function focusFirstOptionRow() {
  var rows = optionTopRows().filter(function (btn) { return !btn.disabled; });
  if (rows.length) rows[0].focus();
  else if (optionsMenu) optionsMenu.focus();
}

// A single-choice disclosure is a real radio group: one tab stop, arrow keys
// move and choose, Home and End reach its ends. The tick and aria-checked carry
// the state, and the checked item owns the group's one tab stop.
function attachRadioGroupKeys(wrap, buttons, keys) {
  wrap.addEventListener("keydown", function (e) {
    var delta = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1
      : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!delta && e.key !== "Home" && e.key !== "End") return;
    var enabled = keys.map(function (key) { return buttons[key]; }).filter(function (btn) {
      return btn && !btn.disabled;
    });
    if (!enabled.length) return;
    var i = enabled.indexOf(document.activeElement);
    if (i === -1) return;
    var next = e.key === "Home" ? 0 : e.key === "End" ? enabled.length - 1
      : (i + delta + enabled.length) % enabled.length;
    e.preventDefault();
    enabled[next].focus();
    if (enabled[next].getAttribute("aria-checked") !== "true") enabled[next].click();
  });
}

function setChoiceChecked(btn, checked) {
  btn.setAttribute("aria-checked", checked ? "true" : "false");
  btn.tabIndex = checked ? 0 : -1;
}

// A row's tooltip, with the report-only note when the row is one a report
// disables; the copy itself lives once in options.mjs.
function optionRowTip(key, tip) {
  return reportTip(tip, isReport && reportDisabledOptionKeys().indexOf(key) !== -1);
}

// Every popover in the bar is fixed to the viewport and placed against its
// trigger, so it floats over the board and never adds to the page's own width.
function placePopover(node, trigger, align) {
  var r = trigger.getBoundingClientRect();
  var vw = document.documentElement.clientWidth;
  var vh = document.documentElement.clientHeight;
  var w = node.offsetWidth;
  var h = node.offsetHeight;
  var left = align === "center" ? r.left + r.width / 2 - w / 2
    : align === "left" ? r.left : r.right - w;
  left = Math.min(Math.max(8, left), Math.max(8, vw - w - 8));
  var top = r.bottom + 8;
  if (top + h > vh - 8) top = Math.max(8, r.top - h - 8);
  node.style.left = left + "px";
  node.style.top = top + "px";
}

function repositionPopovers() {
  if (optionsMenu && !optionsMenu.hidden) placePopover(optionsMenu, optionsBtn, "right");
  if (filterScopesEl && !filterScopesEl.hidden) placePopover(filterScopesEl, filterScopeBtn, "right");
  if (filterSuggestEl && !filterSuggestEl.hidden) placePopover(filterSuggestEl, filterInput, "center");
  Object.keys(sortControls).forEach(function (kind) { placeSortMenu(kind); });
}

// What each item does. The list and its checks come from optionsItems; adding
// a future infrequent control is one entry there and one handler here.
var OPTION_ACTIONS = {
  archived: function () { setShowArchived(!showArchived); },
  weekends: function () { setHighlightWeekends(!highlightWeekends); },
  holidays: function () { setHighlightHolidays(!highlightHolidays); },
  milestones: function () { setMilestoneRules(!milestoneRules); },
  availabilityLines: function () { setAvailabilityLines(!availabilityLines); },
  assignments: function () { setAssignmentsVisible(!assignmentsVisible); },
  dividers: function () { setGridDividers(!gridDividers); },
  minimap: function () { setMinimapEnabled(!minimapEnabled); },
  marker: function () { setMarkerVisible(!markerVisible); },
  adoMarks: function () { setAdoMarks(!adoMarks); }
};

function setShowArchived(on) {
  clearSelection();
  showArchived = on;
  updateOptionsMenu();
  refresh().catch(showError);
}

// Turning the weekend band or the dividers on or off is a view change, not a
// plan change: it updates the menu, redraws, and stores the new view. The plan
// file is untouched.
function setHighlightWeekends(on) {
  highlightWeekends = on;
  updateOptionsMenu();
  render();
  persistView();
}

// The holiday band is a view change in the same shape: it updates the menu,
// redraws, and stores the new view. The plan file is untouched.
function setHighlightHolidays(on) {
  highlightHolidays = on;
  updateOptionsMenu();
  render();
  persistView();
}

// The milestone rules are a view change in the same shape: they update the
// menu, redraw, and store the new view. The plan file is untouched.
function setMilestoneRules(on) {
  milestoneRules = on;
  updateOptionsMenu();
  render();
  persistView();
}

// The availability lines are a view change in the same shape: they update the
// menu, redraw the rows, and store the new view. The plan file is untouched and
// no figure moves - a hidden line is a hidden mark, not a hidden measurement.
function setAvailabilityLines(on) {
  availabilityLines = on === true;
  updateOptionsMenu();
  render();
  persistView();
}

// The assignment blocks are a view change in the same shape: they update the
// menu, redraw the rows, and store the new view. The plan file is untouched and
// no figure moves - hidden blocks are hidden drawing, not hidden work, so the
// People column's figures and the Marker's totals are the same either way.
function setAssignmentsVisible(on) {
  clearSelection();
  assignmentsVisible = on === true;
  updateOptionsMenu();
  render();
  persistView();
}

function setGridDividers(on) {
  gridDividers = on;
  updateOptionsMenu();
  render();
  persistView();
}

// The Minimap toggle is a view change, not a plan change: it shows or hides
// the strip, redraws it from the current Filter, and stores the new view. The
// plan file is untouched.
function setMinimapEnabled(on) {
  minimapEnabled = on === true;
  updateOptionsMenu();
  syncMinimap();
  persistView();
}

// The Marker's visibility is a view change in the same shape: it draws or
// removes the line and its date chip, and stores the new view. The Marker's
// date is not a saved setting, so the figures go on reading the day it sits on
// whether or not the line is drawn.
function setMarkerVisible(on) {
  markerVisible = on === true;
  updateOptionsMenu();
  render();
  persistView();
}

// Whether linked records wear the ADO mark is a view change in the same shape:
// it redraws the blocks and the rail, and stores the new view. The plan file is
// untouched, and with it off no mark is drawn anywhere.
function setAdoMarks(on) {
  adoMarks = on === true;
  updateOptionsMenu();
  render();
  persistView();
}

function updateOptionsMenu() {
  optionsItems(showArchived, highlightWeekends, gridDividers, minimapEnabled, highlightHolidays, milestoneRules, markerVisible, availabilityLines, assignmentsVisible, adoMarks).forEach(function (item) {
    var btn = optionButtons[item.key];
    if (btn) btn.setAttribute("aria-checked", item.checked ? "true" : "false");
  });
}

// The Colour palette is a single choice between two schemes. Both items are
// checkable; exactly one is checked, and the tick and aria-checked state it.
function updatePaletteMenu() {
  setDisclosureDetail("palette", paletteControl(activePalette).detail);
  paletteItems(activePalette).forEach(function (item) {
    var btn = paletteButtons[item.key];
    if (btn) setChoiceChecked(btn, item.checked);
  });
}

// The Block label is a single choice between four settings. All four items
// are checkable; exactly one is checked, and the tick and aria-checked state
// it. The closed row states the setting in force beside its label.
function updateBlockLabelMenu() {
  setDisclosureDetail("blockLabel", blockLabelControl(blockLabelSetting).detail);
  blockLabelItems(blockLabelSetting).forEach(function (item) {
    var btn = blockLabelButtons[item.key];
    if (btn) setChoiceChecked(btn, item.checked);
  });
}

// The plan's Currency is a single choice between three codes. All three items
// are checkable; exactly one is checked, and the tick and aria-checked state it.
function updateCurrencyMenu() {
  setDisclosureDetail("currency", currencyControl(planCurrency).detail);
  currencyItems(planCurrency).forEach(function (item) {
    var btn = currencyButtons[item.key];
    if (btn) setChoiceChecked(btn, item.checked);
  });
}

// The Stack value is a single choice between FTE-days and Cost. Both items are
// checkable; exactly one is checked, and the detail states it in force.
function updateStackValueMenu() {
  setDisclosureDetail("stackValue", stackValueControl(stackValue).detail);
  stackValueItems(stackValue).forEach(function (item) {
    var btn = stackValueButtons[item.key];
    if (btn) setChoiceChecked(btn, item.checked);
  });
}

// Switching Currency is a plan change, not a view change: it relabels every
// rate and cost in the plan's own currency and converts nothing.
function setCurrency(code) {
  if (!isCurrency(code) || code === planCurrency) return;
  api("PATCH", "/api/plan", { currency: code }).then(function () {
    return refresh();
  }).then(function () {
    updateCurrencyMenu();
  }).catch(showError);
}

// Switching Stack value is a view change, not a plan change: it redraws each
// Projects stack row and stores the new view. The plan file is untouched.
function setStackValue(value) {
  if (!isStackValue(value) || value === stackValue) return;
  stackValue = value;
  updateStackValueMenu();
  render();
  persistView();
}

// Switching what a block's label names is a view change, not a plan change: the
// blocks are rebuilt with the new label and the view is stored. The plan file is
// untouched. The menu's items and the agent tool both take an explicit setting.
function setBlockLabel(setting) {
  if (!isBlockLabel(setting) || setting === blockLabelSetting) return;
  blockLabelSetting = setting;
  updateBlockLabelMenu();
  render();
  persistView();
}

// Switching palette is a view change, not a plan change: it sets the root's
// data-palette (which swaps the --proj-* fills), redraws and stores the new
// view. The plan file is untouched.
function setPalette(name) {
  if (!isPalette(name) || name === activePalette) return;
  activePalette = name;
  root.setAttribute("data-palette", name);
  updatePaletteMenu();
  render();
  persistView();
}

// The palette is one of the stored saved settings, adopted before the first
// draw; this only puts it on the root for the CSS to read.
function initPalette() {
  root.setAttribute("data-palette", activePalette);
}

function buildOptionsMenu() {
  optionsMenu.innerHTML = "";
  var items = optionsItems(showArchived, highlightWeekends, gridDividers, minimapEnabled, highlightHolidays, milestoneRules, markerVisible, availabilityLines, assignmentsVisible, adoMarks);
  optionGroupDividers = optionDividerKeys(items);
  // Help opens the menu, in the first group of its own; then the view group.
  optionsMenu.appendChild(buildHelpItem());
  // Show archived is drawn after the view group rather than in this pass: it
  // is a group of its own, because it decides which records are included
  // rather than how they are drawn. optionGroups states that shape.
  items.forEach(function (item) {
    if (item.key === "archived") return;
    optionsMenu.appendChild(buildOptionToggle(item));
  });
  buildDisclosureRow(paletteControl(activePalette), buildPaletteControl());
  buildDisclosureRow(blockLabelControl(blockLabelSetting), buildBlockLabelControl());
  buildDisclosureRow(stackValueControl(stackValue), buildStackValueControl());
  optionsMenu.appendChild(buildResetViewItem());
  var archivedItem = items.filter(function (item) { return item.key === "archived"; })[0];
  optionsMenu.appendChild(buildOptionToggle(archivedItem));
  buildDisclosureRow(rangeControl(data && data.range), buildRangeControl());
  buildDisclosureRow(stepControl(data && data.step), buildStepControl());
  buildDisclosureRow(currencyControl(planCurrency), buildCurrencyControl());
  optionsMenu.appendChild(buildSprintsItem());
  optionsMenu.appendChild(buildHolidaysItem());
  optionsMenu.appendChild(buildTagsItem());
  optionsMenu.appendChild(buildMilestonesItem());
  optionsMenu.appendChild(buildPlanFileItem());
  optionsMenu.appendChild(buildAdoItem());
  optionsMenu.appendChild(buildServerLogsItem());
}

// One checkable row: a tick, a label and what it does. updateOptionsMenu reads
// the same items back to keep each row's aria-checked state in step.
function buildOptionToggle(item) {
  var btn = el("button", optionRowClass(item.key));
  btn.type = "button";
  btn.id = "option-" + item.key;
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", item.checked ? "true" : "false");
  btn.title = optionRowTip(item.key, item.tip);
  var tick = el("span", "options__tick");
  tick.setAttribute("aria-hidden", "true");
  btn.appendChild(tick);
  btn.appendChild(document.createTextNode(item.label));
  btn.addEventListener("click", function () {
    var action = OPTION_ACTIONS[item.key];
    if (action) action();
  });
  optionButtons[item.key] = btn;
  return btn;
}

/* A disclosure row: a label and the value it currently holds, opening its own
 * control in place rather than in a popup. One row is open at a time, and the
 * value line stays visible on the open row so it keeps its meaning. */
function buildDisclosureRow(item, panel) {
  var btn = el("button", optionRowClass(item.key) + " options__item--disclosure");
  btn.type = "button";
  btn.id = "option-" + item.key;
  btn.setAttribute("aria-expanded", "false");
  btn.title = optionRowTip(item.key, item.tip);
  btn.appendChild(document.createTextNode(item.label));
  var detail = el("span", "options__item-detail");
  detail.textContent = item.detail;
  btn.appendChild(detail);
  var chevron = el("span", "options__chevron");
  chevron.setAttribute("aria-hidden", "true");
  btn.appendChild(chevron);
  panel.id = "option-" + item.key + "-panel";
  btn.setAttribute("aria-controls", panel.id);
  btn.addEventListener("click", function () { toggleDisclosure(item.key); });
  panel.hidden = true;
  disclosureRows[item.key] = { btn: btn, detail: detail, panel: panel };
  optionsMenu.appendChild(btn);
  optionsMenu.appendChild(panel);
}

// One disclosure at a time: opening another closes the first, so the menu
// never grows long.
function toggleDisclosure(key) {
  var wasOpen = openDisclosureKey === key;
  closeDisclosure();
  var row = disclosureRows[key];
  if (wasOpen || !row) return;
  openDisclosureKey = key;
  row.btn.setAttribute("aria-expanded", "true");
  row.panel.hidden = false;
}

function closeDisclosure() {
  var row = disclosureRows[openDisclosureKey];
  if (row) {
    row.btn.setAttribute("aria-expanded", "false");
    row.panel.hidden = true;
  }
  openDisclosureKey = null;
}

function setDisclosureDetail(key, text) {
  var row = disclosureRows[key];
  if (row) row.detail.textContent = text;
}

/* The Reset view entry: an action, not a toggle. It returns every view
 * setting to its default in one press and leaves the plan path, the Filter and
 * the Marker's date alone. */
function buildResetViewItem() {
  var btn = el("button", optionRowClass("reset-view") + " options__item--action");
  btn.type = "button";
  btn.id = "option-reset-view";
  btn.title = optionRowTip("reset-view", OPTION_TIPS["reset-view"]);
  btn.appendChild(document.createTextNode("Reset view"));
  btn.addEventListener("click", function () { resetView(); });
  return btn;
}

/* The Help entry: an action, not a toggle, and the menu's first row. It opens
 * the help panel over the board, as the four panel entries below it do. */
function buildHelpItem() {
  var item = helpItem();
  var btn = el("button", optionRowClass(item.key) + " options__item--action");
  btn.type = "button";
  btn.id = "option-help";
  btn.title = reportTip(item.tip, false);
  btn.appendChild(document.createTextNode(item.label));
  btn.addEventListener("click", function () {
    openOptions(false);
    openHelpPanel(btn);
  });
  return btn;
}

/* The Sprints entry: an action, not a toggle. It opens the Sprints panel and
 * its detail counts the sprints that panel lists. */
function buildSprintsItem() {
  var item = sprintsItem(sprintCadence, data.sprints, data.range);
  var btn = el("button", optionRowClass(item.key) + " options__item--action");
  btn.type = "button";
  btn.id = "option-sprints";
  btn.title = reportTip(item.tip, false);
  btn.appendChild(document.createTextNode(item.label));
  sprintsOptionDetail = el("span", "options__item-detail");
  sprintsOptionDetail.textContent = item.detail;
  btn.appendChild(sprintsOptionDetail);
  btn.addEventListener("click", function () {
    openOptions(false);
    openSprintsPanel(btn);
  });
  return btn;
}

function updateSprintsItem() {
  if (!sprintsOptionDetail) return;
  sprintsOptionDetail.textContent = sprintsItem(sprintCadence, data.sprints, data.range).detail;
}

/* The Holidays entry: an action, not a toggle. It opens the Holidays panel and
 * its detail counts the dates already configured. */
function buildHolidaysItem() {
  var item = holidaysItem(data && data.holidays);
  var btn = el("button", optionRowClass(item.key) + " options__item--action");
  btn.type = "button";
  btn.id = "option-holidays-panel";
  btn.title = reportTip(item.tip, false);
  btn.appendChild(document.createTextNode(item.label));
  holidaysOptionDetail = el("span", "options__item-detail");
  holidaysOptionDetail.textContent = item.detail;
  btn.appendChild(holidaysOptionDetail);
  btn.addEventListener("click", function () {
    openOptions(false);
    openHolidaysPanel(btn);
  });
  return btn;
}

function updateHolidaysItem() {
  if (!holidaysOptionDetail) return;
  holidaysOptionDetail.textContent = holidaysItem(data && data.holidays).detail;
}

/* The Tags entry: an action, not a toggle. It opens the Tags panel, where the
 * colour-by-key choices and the value colours are set, and its detail states
 * what the panel holds. */
function buildTagsItem() {
  var item = tagsItem(data && data.tagColours);
  var btn = el("button", optionRowClass(item.key) + " options__item--action");
  btn.type = "button";
  btn.id = "option-tags";
  btn.title = reportTip(item.tip, false);
  btn.appendChild(document.createTextNode(item.label));
  tagsOptionDetail = el("span", "options__item-detail");
  tagsOptionDetail.textContent = item.detail;
  btn.appendChild(tagsOptionDetail);
  btn.addEventListener("click", function () {
    openOptions(false);
    openTagsPanel(btn);
  });
  return btn;
}

function updateTagsItem() {
  if (!tagsOptionDetail) return;
  tagsOptionDetail.textContent = tagsItem(data && data.tagColours).detail;
}

/* The Milestones entry: an action, not a toggle. It opens the Milestones panel,
 * where the plan's dated points are listed and edited, and its detail counts
 * them so a plan carrying milestones is not silent about them. */
function buildMilestonesItem() {
  var item = milestonesItem(data && data.milestones);
  var btn = el("button", optionRowClass("milestones") + " options__item--action");
  btn.type = "button";
  btn.id = "option-milestones-panel";
  btn.title = reportTip(item.tip, false);
  btn.appendChild(document.createTextNode(item.label));
  milestonesOptionDetail = el("span", "options__item-detail");
  milestonesOptionDetail.textContent = item.detail;
  btn.appendChild(milestonesOptionDetail);
  btn.addEventListener("click", function () {
    openOptions(false);
    openMilestonesPanel(btn);
  });
  return btn;
}

function updateMilestonesItem() {
  if (!milestonesOptionDetail) return;
  milestonesOptionDetail.textContent = milestonesItem(data && data.milestones).detail;
}

/* The Plan file entry: an action, not a toggle. It opens the Plan file panel
 * and its detail names the active file, or says PACT_DATA fixes it. */
function buildPlanFileItem() {
  var item = planFileItem(planFileState);
  var btn = el("button", optionRowClass(item.key) + " options__item--action");
  btn.type = "button";
  btn.id = "option-plan-file";
  btn.title = reportTip(item.tip, false);
  btn.appendChild(document.createTextNode(item.label));
  planFileOptionDetail = el("span", "options__item-detail");
  planFileOptionDetail.textContent = item.detail;
  btn.appendChild(planFileOptionDetail);
  btn.addEventListener("click", function () {
    openOptions(false);
    openPlanFilePanel(btn);
  });
  return btn;
}

function updatePlanFileItem() {
  if (!planFileOptionDetail) return;
  planFileOptionDetail.textContent = planFileItem(planFileState).detail;
}

/* The ADO entry: an action, not a toggle. It opens the Azure DevOps panel, and
 * its detail says whether a mapping is configured and which ADO project it
 * names. It is always in the menu, because the connection is set up from its
 * panel rather than from a control that only appears once one exists. */
function buildAdoItem() {
  var item = adoItem(adoState && adoState.mapping);
  var btn = el("button", optionRowClass(item.key) + " options__item--action");
  btn.type = "button";
  btn.id = "option-ado";
  btn.title = reportTip(item.tip, false);
  btn.appendChild(document.createTextNode(item.label));
  adoOptionDetail = el("span", "options__item-detail");
  adoOptionDetail.textContent = item.detail;
  btn.appendChild(adoOptionDetail);
  btn.addEventListener("click", function () {
    openOptions(false);
    openAdoSettingsPanel(btn);
  });
  return btn;
}

function updateAdoItem() {
  if (!adoOptionDetail) return;
  adoOptionDetail.textContent = adoItem(adoState && adoState.mapping).detail;
}

/* The Server logs entry: an action, not a toggle. It opens the bottom dock,
 * and its detail states the live logging level the server is running at. */
function buildServerLogsItem() {
  var item = serverLogsItem(serverLogsLevel);
  var btn = el("button", optionRowClass(item.key) + " options__item--action");
  btn.type = "button";
  btn.id = "option-server-logs";
  btn.title = reportTip(item.tip, false);
  btn.appendChild(document.createTextNode(item.label));
  serverLogsOptionDetail = el("span", "options__item-detail");
  serverLogsOptionDetail.textContent = item.detail;
  btn.appendChild(serverLogsOptionDetail);
  btn.addEventListener("click", function () {
    openOptions(false);
    openServerLogsDock(btn);
  });
  return btn;
}

function updateServerLogsItem() {
  if (!serverLogsOptionDetail) return;
  serverLogsOptionDetail.textContent = serverLogsItem(serverLogsLevel).detail;
}

// The connection's state is the server's to know: the menu, the settings panel
// and the bar's operations button read it back rather than keeping a copy that
// another tab or an Undo could stale. One fetch serves all three, so the button
// follows the plan - a mapping arriving with a plan file, an Undo restoring one,
// a mapping saved or a plan file switched - without a second route or a reload.
function loadAdoState() {
  return api("GET", "/api/ado").then(function (state) {
    adoState = state;
    updateAdoItem();
    updateAdoOperationsButton();
    return state;
  }).catch(function () {
    return adoState;
  });
}

// The active file is the server's to know: the menu and the panel read it back
// rather than keeping a copy that a restart or another window could stale.
function loadPlanFileState() {
  return api("GET", "/api/plan-file").then(function (state) {
    planFileState = state;
    updatePlanFileItem();
    return state;
  }).catch(function () {
    return planFileState;
  });
}

/* --- the Server logs dock ------------------------------------------------ */

// The level in force is the server's to know: the Settings row and the dock
// read it back rather than keeping a copy another tab could stale.
function loadServerLogsState() {
  return api("GET", "/api/logs").then(function (state) {
    if (state && state.level !== undefined) {
      serverLogsLevel = normalizeServerLogLevel(state.level);
      updateServerLogsItem();
      paintServerLogs();
    }
    return state;
  }).catch(function () {
    return null;
  });
}

function rootFontPx() {
  var size = parseFloat(window.getComputedStyle(root).fontSize);
  return Number.isFinite(size) && size > 0 ? size : 16;
}

function syncServerLogsDockHeight() {
  var height = serverLogsDock && !serverLogsDock.hidden ? serverLogsDock.offsetHeight : 0;
  root.style.setProperty("--dock-h", height + "px");
}

function paintServerLogs() {
  if (!serverLogsDock) return;
  if (serverLogsHintEl) serverLogsHintEl.textContent = serverLogsHint(serverLogsLevel);
  SERVER_LOGS_LEVELS.forEach(function (entry) {
    var button = serverLogsLevelButtons[entry.key];
    if (button) button.setAttribute("aria-pressed", entry.key === serverLogsLevel ? "true" : "false");
  });
  if (serverLogsPre) {
    // One row per rendered line, with the newline kept as a text node between
    // them so textContent and Copy stay the exact plain text; the flex rows
    // ignore that whitespace, and only a failed call row carries the alert fill.
    var renderedKey = serverLogsLines.map(function (line, index) {
      return (serverLogsFailed[index] ? "1" : "0") + line;
    }).join("\n");
    if (renderedKey !== serverLogsRenderedKey) {
      serverLogsRenderedKey = renderedKey;
      serverLogsPre.textContent = "";
      serverLogsLines.forEach(function (line, index) {
        if (index > 0) serverLogsPre.appendChild(document.createTextNode("\n"));
        var row = el("span", "server-logs__line" + (serverLogsFailed[index] ? " is-failed" : ""));
        row.textContent = line;
        serverLogsPre.appendChild(row);
      });
    }
    serverLogsPre.hidden = serverLogsLines.length === 0;
  }
  if (serverLogsEmptyEl) {
    serverLogsEmptyEl.hidden = serverLogsLines.length !== 0;
    serverLogsEmptyEl.textContent = serverLogsLines.length === 0 ? serverLogsEmpty(serverLogsLevel) : "";
  }
  if (serverLogsCopyBtn) serverLogsCopyBtn.disabled = serverLogsLines.length === 0;
  if (serverLogsClearBtn) serverLogsClearBtn.disabled = serverLogsLines.length === 0;
}

function normalizeServerLogsFailed(lines, failed) {
  var flags = Array.isArray(failed) ? failed : [];
  return lines.map(function (_, index) { return flags[index] === true; });
}

function scrollServerLogsToBottom() {
  if (!serverLogsViewport) return;
  serverLogsViewport.scrollTop = serverLogsViewport.scrollHeight;
}

function serverLogsAtBottom() {
  if (!serverLogsViewport) return true;
  return serverLogsViewport.scrollHeight - serverLogsViewport.scrollTop -
    serverLogsViewport.clientHeight <= 2;
}

function showServerLogsSnapshot(level, lines, limit, bottom, failed) {
  serverLogsLevel = normalizeServerLogLevel(level);
  if (Number.isInteger(limit) && limit > 0) serverLogsLimit = limit;
  var all = Array.isArray(lines) ? lines : [];
  var allFailed = normalizeServerLogsFailed(all, failed);
  var keep = Math.min(all.length, serverLogsLimit);
  serverLogsLines = keep ? all.slice(all.length - keep) : [];
  serverLogsFailed = keep ? allFailed.slice(allFailed.length - keep) : [];
  updateServerLogsItem();
  paintServerLogs();
  if (bottom) scrollServerLogsToBottom();
}

function applyServerLogsLevel(level, bottom) {
  var next = normalizeServerLogLevel(level);
  var changed = next !== serverLogsLevel;
  serverLogsLevel = next;
  updateServerLogsItem();
  paintServerLogs();
  if (bottom || changed) scrollServerLogsToBottom();
}

function appendServerLogs(lines, failed) {
  if (!Array.isArray(lines) || !lines.length) return;
  var hidden = !serverLogsDock || serverLogsDock.hidden;
  var atBottom = hidden || !serverLogsViewport || serverLogsAtBottom();
  var previousTop = serverLogsViewport ? serverLogsViewport.scrollTop : 0;
  var merged = serverLogsLines.concat(lines);
  var mergedFailed = serverLogsFailed.concat(normalizeServerLogsFailed(lines, failed));
  var removed = Math.max(0, merged.length - serverLogsLimit);
  serverLogsLines = removed ? merged.slice(removed) : merged;
  serverLogsFailed = removed ? mergedFailed.slice(removed) : mergedFailed;
  paintServerLogs();
  if (hidden || !serverLogsViewport) return;
  if (atBottom) {
    scrollServerLogsToBottom();
  } else if (removed) {
    var lineHeight = parseFloat(window.getComputedStyle(serverLogsPre).lineHeight) || 16;
    serverLogsViewport.scrollTop = previousTop + removed * lineHeight;
  } else {
    serverLogsViewport.scrollTop = previousTop;
  }
}

function handleServerLogsEvent(event) {
  if (!event || typeof event !== "object") return;
  if (event.type === "snapshot") {
    showServerLogsSnapshot(event.level, event.lines, event.limit, true, event.failed);
    return;
  }
  var level = event.level !== undefined ? normalizeServerLogLevel(event.level) : serverLogsLevel;
  if (event.type === "clear") {
    serverLogsLevel = level;
    serverLogsLines = [];
    serverLogsFailed = [];
    updateServerLogsItem();
    paintServerLogs();
    if (serverLogsViewport) serverLogsViewport.scrollTop = 0;
    return;
  }
  if (event.type === "level") {
    applyServerLogsLevel(level, true);
    return;
  }
  if (event.type === "append") {
    if (level !== serverLogsLevel) {
      serverLogsLevel = level;
      updateServerLogsItem();
    }
    appendServerLogs(event.lines, event.failed);
  }
}

function closeServerLogsStream() {
  if (!serverLogsStream) return;
  serverLogsStream.close();
  serverLogsStream = null;
}

function startServerLogsStream() {
  closeServerLogsStream();
  if (typeof EventSource !== "function") return;
  serverLogsStream = new EventSource("/api/logs/stream");
  serverLogsStream.onmessage = function (event) {
    var data;
    try { data = JSON.parse(event.data); } catch (_) { return; }
    handleServerLogsEvent(data);
  };
}

function setServerLogsHeight(rem) {
  serverLogsHeightRem = clampLogsHeight(rem);
  root.style.setProperty("--log-h", serverLogsHeightRem + "rem");
  if (serverLogsGrip) {
    serverLogsGrip.setAttribute("aria-valuenow", String(Math.round(serverLogsHeightRem * 100) / 100));
  }
  syncServerLogsDockHeight();
}

function setServerLogsLevel(level) {
  var wanted = normalizeServerLogLevel(level);
  if (!serverLogsDock || serverLogsDock.hidden) return;
  if (wanted === serverLogsLevel) {
    scrollServerLogsToBottom();
    return;
  }
  api("POST", "/api/logs/level", { level: wanted }).then(function (result) {
    applyServerLogsLevel(result && result.level !== undefined ? result.level : wanted, true);
  }).catch(function (err) {
    showToast(err && err.message ? err.message : "Could not change the server log level.");
  });
}

function serverLogsCopy() {
  var text = serverLogsLines.join("\n");
  if (!text) return;
  var clipboard = typeof navigator !== "undefined" ? navigator.clipboard : null;
  if (clipboard && typeof clipboard.writeText === "function") {
    Promise.resolve().then(function () {
      return clipboard.writeText(text);
    }).catch(function () {
      showToast("Could not copy the server logs.");
    });
    return;
  }
  showToast("Could not copy the server logs.");
}

function serverLogsClear() {
  if (!serverLogsLines.length) return;
  api("POST", "/api/logs/clear", {}).then(function (state) {
    if (state) showServerLogsSnapshot(state.level, state.lines, state.limit, true, state.failed);
  }).catch(function (err) {
    showToast(err && err.message ? err.message : "Could not clear the server logs.");
  });
}

function closeServerLogsDock() {
  if (!serverLogsDock) return;
  closeServerLogsStream();
  serverLogsDock.hidden = true;
  root.style.setProperty("--dock-h", "0px");
  var identity = panelReturnIdentity(serverLogsReturn);
  var target = (identity && panelReturnElement(identity)) || document.getElementById("options-btn");
  serverLogsReturn = null;
  if (target && isFocusableVisible(target)) target.focus();
}

function openServerLogsDock(trigger) {
  ensureServerLogsDock();
  serverLogsReturn = trigger || null;
  serverLogsDock.hidden = false;
  setServerLogsHeight(serverLogsHeightRem);
  paintServerLogs();
  scrollServerLogsToBottom();
  serverLogsViewport.focus();
  api("GET", "/api/logs").then(function (state) {
    if (!serverLogsDock || serverLogsDock.hidden) return;
    if (state) showServerLogsSnapshot(state.level, state.lines, state.limit, true, state.failed);
  }).catch(function () {
    /* the live stream still supplies a snapshot when it connects */
  }).then(function () {
    if (serverLogsDock && !serverLogsDock.hidden) startServerLogsStream();
  });
}

function ensureServerLogsDock() {
  if (serverLogsDock) return;
  var dock = el("section", "server-logs");
  dock.id = "server-logs";
  dock.setAttribute("aria-label", SERVER_LOGS_TITLE);
  dock.hidden = true;

  var grip = el("div", "server-logs__grip");
  grip.id = "server-logs-grip";
  grip.setAttribute("role", "separator");
  grip.setAttribute("aria-orientation", "horizontal");
  grip.setAttribute("aria-label", "Resize Server logs");
  grip.setAttribute("aria-controls", "server-logs-viewport");
  grip.setAttribute("aria-valuemin", String(SERVER_LOGS_HEIGHT_MIN));
  grip.setAttribute("aria-valuemax", String(SERVER_LOGS_HEIGHT_MAX));
  grip.setAttribute("aria-valuenow", String(serverLogsHeightRem));
  grip.setAttribute("title", "Drag to resize Server logs");
  grip.tabIndex = 0;
  grip.addEventListener("pointerdown", function (ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    ev.preventDefault();
    var startY = ev.clientY;
    var startHeight = serverLogsViewport.getBoundingClientRect().height;
    var unit = rootFontPx();
    function onMove(move) {
      setServerLogsHeight((startHeight + (startY - move.clientY)) / unit);
    }
    function onEnd() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  });
  grip.addEventListener("keydown", function (ev) {
    var next = null;
    if (ev.key === "ArrowUp" || ev.key === "ArrowRight") next = serverLogsHeightRem + SERVER_LOGS_HEIGHT_STEP;
    else if (ev.key === "ArrowDown" || ev.key === "ArrowLeft") next = serverLogsHeightRem - SERVER_LOGS_HEIGHT_STEP;
    else if (ev.key === "Home") next = SERVER_LOGS_HEIGHT_MIN;
    else if (ev.key === "End") next = SERVER_LOGS_HEIGHT_MAX;
    if (next === null) return;
    ev.preventDefault();
    setServerLogsHeight(next);
  });

  var head = el("div", "server-logs__head");
  var title = el("h2", "server-logs__title");
  title.textContent = SERVER_LOGS_TITLE;
  head.appendChild(title);

  var controls = el("div", "server-logs__controls");
  var levels = el("div", "report-mode report-mode--3 server-logs__levels");
  levels.setAttribute("role", "group");
  levels.setAttribute("aria-label", "Server log level");
  SERVER_LOGS_LEVELS.forEach(function (entry) {
    var btn = el("button", "report-mode__btn");
    btn.type = "button";
    btn.id = "server-logs-level-" + entry.key;
    btn.textContent = entry.label;
    btn.setAttribute("aria-pressed", entry.key === serverLogsLevel ? "true" : "false");
    btn.addEventListener("click", function () { setServerLogsLevel(entry.key); });
    serverLogsLevelButtons[entry.key] = btn;
    levels.appendChild(btn);
  });
  controls.appendChild(levels);

  var copy = button("btn-ghost", "Copy", serverLogsCopy);
  copy.id = "server-logs-copy";
  copy.disabled = true;
  controls.appendChild(copy);
  var clear = button("btn-ghost", "Clear", serverLogsClear);
  clear.id = "server-logs-clear";
  clear.disabled = true;
  controls.appendChild(clear);
  var close = button("btn-ghost", "Close", closeServerLogsDock);
  close.id = "server-logs-close";
  controls.appendChild(close);
  head.appendChild(controls);

  var hint = el("p", "server-logs__hint");
  hint.id = "server-logs-hint";
  hint.textContent = serverLogsHint(serverLogsLevel);

  var viewport = el("div", "server-logs__viewport");
  viewport.id = "server-logs-viewport";
  viewport.setAttribute("role", "log");
  viewport.setAttribute("aria-label", "Server log lines");
  viewport.tabIndex = 0;
  var pre = el("pre", "server-logs__lines");
  pre.id = "server-logs-lines";
  var empty = el("p", "server-logs__empty");
  empty.hidden = true;
  viewport.appendChild(pre);
  viewport.appendChild(empty);

  dock.appendChild(grip);
  dock.appendChild(head);
  dock.appendChild(hint);
  dock.appendChild(viewport);
  document.body.appendChild(dock);

  serverLogsDock = dock;
  serverLogsGrip = grip;
  serverLogsViewport = viewport;
  serverLogsPre = pre;
  serverLogsEmptyEl = empty;
  serverLogsHintEl = hint;
  serverLogsCopyBtn = copy;
  serverLogsClearBtn = clear;
  paintServerLogs();
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(syncServerLogsDockHeight).observe(serverLogsDock);
  }
  window.addEventListener("resize", syncServerLogsDockHeight);
}

function initServerLogs() {
  loadServerLogsState();
}

/* The Plan file panel: the active file's resolved path, a field to type
 * another, Open, and New plan. Opening an existing file reloads it and reports
 * the exact resolved path; a refusal names the plain reason and leaves the
 * running plan alone. PACT_DATA is stated rather than looking broken. */
function openPlanFilePanel(trigger) {
  loadPlanFileState().then(function (loaded) {
    var view = planFileView(loaded);
    var node = panelShell("Plan file",
      "The one file PACT reads and writes. Every change is saved to it.");
    node.classList.add("panel--planfile");

    var form = el("form", "form");
    var current = el("code", "planfile__path");
    current.textContent = view.path;
    form.appendChild(formRow("Current", current));

    var pathInput = document.createElement("input");
    pathInput.type = "text";
    pathInput.className = "planfile__input";
    pathInput.id = "planfile-path";
    pathInput.value = view.path;
    pathInput.spellcheck = false;
    pathInput.setAttribute("aria-label", "Plan file path");
    form.appendChild(formRow("Path", pathInput));
    node.appendChild(form);

    var status = el("p", "planfile__status");
    status.setAttribute("role", "status");
    status.hidden = true;
    node.appendChild(status);

    var hint = el("p", "panel__sub planfile__hint");
    node.appendChild(hint);

    var error = errorLine(node);

    // The offer to create, shown only after a missing-file refusal so a plan is
    // never created silently.
    var offerBtn = button("btn-ghost", "Create it there", function () {
      offerBtn.hidden = true;
      doNew();
    });
    offerBtn.hidden = true;
    node.appendChild(offerBtn);

    var foot = el("div", "panel__foot");
    var openBtn = button("btn-primary", "Open", doOpen);
    var newBtn = button("btn-ghost", "New plan", doNew);
    foot.appendChild(openBtn);
    foot.appendChild(newBtn);
    foot.appendChild(el("span", "panel__spacer"));
    foot.appendChild(button("btn-ghost", "Close", function () { closePanel(true); }));
    node.appendChild(foot);

    function setStatus(message) {
      status.textContent = message || "";
      status.hidden = !message;
    }

    // A new plan is offered under .pact.json; an existing file opens as typed.
    function updateHint() {
      var raw = pathInput.value.trim();
      var suggested = raw ? withPlanSuffix(raw) : "";
      hint.textContent = raw && suggested !== raw
        ? "New plan is created empty at " + suggested + "."
        : "New plan is created empty - no people, no projects.";
    }

    function showPath(resolved) {
      current.textContent = resolved;
      pathInput.value = resolved;
      updateHint();
    }

    function succeeded(result) {
      error.clear();
      offerBtn.hidden = true;
      clearSelection();
      showPath(result.path);
      setStatus("Opened " + result.path);
      planFileState = result;
      updatePlanFileItem();
      return refresh({ keepPanel: true }).then(function () {
        // The mapping travels with the plan, so a switched file may have one
        // where the previous plan did not.
        return loadAdoState();
      });
    }

    function failed(err, missing) {
      setStatus("");
      offerBtn.hidden = !missing;
      error.set(err && err.message ? err.message : "Could not use that plan file.");
    }

    function doOpen() {
      error.clear();
      if (pathInput.value.trim() === "") { error.set("Enter the path to a plan file."); return; }
      openBtn.disabled = true;
      api("POST", "/api/plan-file/open", { path: pathInput.value.trim() })
        .then(succeeded)
        .catch(function (err) {
          var message = err && err.message ? err.message : "";
          failed(err, /^no plan file at /.test(message));
        })
        .then(function () { openBtn.disabled = false; });
    }

    function doNew() {
      error.clear();
      var raw = pathInput.value.trim();
      if (raw === "") { error.set("Enter a path for the new plan."); return; }
      newBtn.disabled = true;
      api("POST", "/api/plan-file/new", { path: withPlanSuffix(raw) })
        .then(succeeded)
        .catch(function (err) { failed(err, false); })
        .then(function () { newBtn.disabled = false; });
    }

    pathInput.addEventListener("input", updateHint);
    form.addEventListener("submit", function (e) { e.preventDefault(); doOpen(); });
    updateHint();
    if (view.notice) setStatus(view.notice);

    if (view.locked) {
      pathInput.disabled = true;
      openBtn.disabled = true;
      newBtn.disabled = true;
      setStatus(view.lockMessage);
    }

    openPanel(node, trigger);
    if (!view.locked) pathInput.focus();
  });
}

// One of a panel's status lines drawn from the shared rules' own words, class
// and title: a line that is null leaves the paragraph hidden rather than empty,
// so the panel shows no blank line where nothing has been said yet.
function drawLine(node, line) {
  node.hidden = !line;
  node.className = line ? line.className : "";
  node.textContent = line ? line.text : "";
  if (line && line.title) node.title = line.title;
  else node.removeAttribute("title");
}

/* --- the Azure DevOps settings panel ------------------------------------- */

/*
 * The settings door: the connection PACT uses for Azure DevOps, and nothing
 * that uses it. The organisation address and the project are written into the
 * plan, and the two lists of types are chosen from the types the instance
 * itself reports. Authentication is Azure CLI's own sign-in; the panel states
 * that read-only and never handles a credential.
 *
 * One URL is the panel's whole address: the pair it yields is the plan's to
 * store and is never echoed back as two fields, so a mis-pasted URL is caught
 * at Test connection, which reports the project it read. Each of the two rows
 * is named after the PACT thing its types produce and explains itself on hover.
 *
 * Importing is not here. An operation is not a setting, and the two are read in
 * different moods: configuration is visited rarely and carefully, an import in
 * short bursts. So this panel holds the settings and its status lines, the
 * operations live behind the bar's own ADO button, and neither grows a foot in
 * the other's room.
 *
 * Opening this panel reads the plan's mapping only; it does not call Azure
 * DevOps or run Azure CLI. Every call to ADO is caused by an explicit press:
 * Test connection or Save mapping here, and the operations behind the ADO
 * button. There is no status light, no timer and no polling - closing the panel
 * is the end of it, even when ADO is unreachable.
 */
function openAdoSettingsPanel(trigger) {
  loadAdoState().then(function (state) {
    var mapping = state.mapping || {};
    var extraCertificates = state.extraCertificates || "";
    var instance = null;

    var node = panelShell("Azure DevOps",
      "Paste the organisation's URL and PACT reads the project out of it. The plan carries the " +
      "mapping, and PACT signs in to Azure DevOps through Azure CLI.");
    node.classList.add("panel--ado");

    var form = el("form", "form");

    // One URL field, because a URL is what a person has to hand. The pair it
    // yields is read at Test connection and at Save mapping and stored; it is
    // never shown as two fields, so there is no second spelling to disagree.
    var urlInput = input(adoUrlFor(mapping));
    urlInput.id = "ado-url";
    urlInput.spellcheck = false;
    urlInput.setAttribute("aria-label", "Azure DevOps URL");
    urlInput.setAttribute("placeholder", "https://dev.azure.com/<organisation>/<project>");
    form.appendChild(formRow("URL", urlInput));

    // The two lists, each named for the PACT thing its types produce and
    // explained on hover rather than on screen. Each is a closed field naming
    // its choice that opens the tick list over the types the instance ranks,
    // so a plan that draws Projects from Epics and Initiatives says both with
    // two ticks. Nothing is chosen before Test connection has answered, and a
    // stored list is what the two fields open holding.
    var projectLevels = levelPicker("Project work-item types");
    projectLevels.node.id = "ado-project-levels";
    projectLevels.fill([], mapping.projectLevels || []);
    form.appendChild(formRow("Project", projectLevels.node, ADO_ROW_TIPS.project));
    var assignmentLevels = levelPicker("Assignment work-item types");
    assignmentLevels.node.id = "ado-assignment-levels";
    assignmentLevels.fill([], mapping.assignmentLevels || []);
    form.appendChild(formRow("Assignment", assignmentLevels.node, ADO_ROW_TIPS.assignment));

    node.appendChild(form);

    // The authentication note is read-only and neutral: PACT signs in through
    // Azure CLI, and the panel never handles a credential.
    var authNoteLine = el("p", "");
    authNoteLine.id = "ado-auth-note";
    node.appendChild(authNoteLine);

    // Under the note, the extra certificates the server was started with. It is
    // shown only when there are any and has no tone of its own.
    var certificateStateLine = el("p", "");
    certificateStateLine.id = "ado-certificates-line";
    node.appendChild(certificateStateLine);

    // Directly under it, the connection's own line: nothing at all until a test
    // has run, the outcome in the same style once one has. The words and the
    // tone class are the shared rules'.
    var connectionStateLine = el("p", "");
    connectionStateLine.id = "ado-connection-line";
    connectionStateLine.hidden = true;
    node.appendChild(connectionStateLine);

    drawLine(authNoteLine, authenticationNoteLine());
    drawLine(certificateStateLine, extraCertificatesLine(extraCertificates));

    var status = el("p", "ado__line ado__status");
    status.setAttribute("role", "status");
    status.hidden = true;
    node.appendChild(status);

    var error = errorLine(node);

    var foot = el("div", "panel__foot");
    var testButton = button("btn-ghost", "Test connection", runTest);
    testButton.id = "ado-test";
    foot.appendChild(testButton);
    foot.appendChild(el("span", "panel__spacer"));
    var saveButtonEl = saveButton("Save mapping", saveMapping);
    saveButtonEl.id = "ado-save";
    saveButtonEl.disabled = true;
    foot.appendChild(saveButtonEl);
    node.appendChild(foot);

    function setStatus(message) {
      status.textContent = message || "";
      status.hidden = !message;
    }

    function errorText(err, fallback) {
      return err && err.message ? err.message : fallback;
    }

    // The server's answer after a saved mapping carries the whole connection
    // state, so the menu's detail, the certificate line and the bar's button
    // move together.
    function applyState(next) {
      if (!next) return;
      adoState = next;
      updateAdoItem();
      updateAdoOperationsButton();
      extraCertificates = next.extraCertificates || "";
      drawLine(certificateStateLine, extraCertificatesLine(extraCertificates));
    }

    function currentOr(ticks, fallback) {
      var chosen = ticks.chosen();
      return chosen.length ? chosen : (fallback || []);
    }

    // The address pair a press needs, read out of the one URL field. A refusal
    // is the parser's own sentence, so the panel cannot word a second set of
    // accepted shapes that drifts from the ones the reading accepts.
    function address() {
      return addressFromUrl(urlInput.value);
    }

    // What the instance reported fills both rows, each keeping what is chosen
    // and falling back to the plan's stored list. The rank rule decides whether
    // the pair may be saved; the panel does not pre-choose a guess.
    function applyInstance(result) {
      instance = result;
      var ranked = (result.types || []).map(function (type) { return type.name; });
      projectLevels.fill(ranked, currentOr(projectLevels, mapping.projectLevels));
      assignmentLevels.fill(ranked, currentOr(assignmentLevels, mapping.assignmentLevels));
      saveButtonEl.disabled = false;
    }

    function runTest() {
      var reading = address();
      if (reading.refusal) {
        error.set(reading.refusal);
        return;
      }
      error.clear();
      setStatus("Testing...");
      testButton.disabled = true;
      api("POST", "/api/ado/test", {
        organizationUrl: reading.organizationUrl,
        project: reading.project
      }).then(function (result) {
        applyInstance(result);
        drawLine(connectionStateLine, connectionLine({
          ok: true,
          project: result.project.name,
          team: result.team,
          types: result.types,
          status: result.status
        }));
        // The connection's line is the whole report of a test; the press line
        // has nothing left to add.
        setStatus("");
      }).catch(function (err) {
        instance = null;
        saveButtonEl.disabled = true;
        setStatus("");
        drawLine(connectionStateLine, connectionLine({
          ok: false,
          message: errorText(err, "Could not reach Azure DevOps.")
        }));
      }).then(function () { testButton.disabled = false; });
    }

    function saveMapping() {
      var reading = address();
      if (reading.refusal) {
        error.set(reading.refusal);
        return;
      }
      var payload = {
        organizationUrl: reading.organizationUrl,
        project: reading.project,
        projectLevels: projectLevels.chosen(),
        assignmentLevels: assignmentLevels.chosen()
      };
      var refusals = adoRefusals(payload);
      if (refusals.length) {
        error.set(refusals.join(" "));
        return;
      }
      error.clear();
      saveButtonEl.disabled = true;
      api("POST", "/api/ado/mapping", payload).then(function (saved) {
        return refresh({ keepPanel: true }).then(function () {
          applyState(saved);
          var stored = saved.mapping || payload;
          setStatus("Mapping saved: projects from " + listWords(stored.projectLevels) +
            ", assignments from " + listWords(stored.assignmentLevels) + ".");
        });
      }).catch(function (err) {
        error.set(errorText(err, "Could not save the mapping."));
      }).then(function () { saveButtonEl.disabled = !instance; });
    }

    form.addEventListener("submit", function (e) { e.preventDefault(); saveMapping(); });

    openPanel(node, trigger);
    urlInput.focus();
  });
}

/* --- the Azure DevOps operations panel ----------------------------------- */

/*
 * The operations door: what the connection is for, as against how it is set up.
 * It holds three things and no prose: an import, which reads one pasted work
 * item into the plan; a whole-plan sync, and the list of every linked record,
 * each of its rows carrying its own presses. It is a surface of its own because
 * an operation answers with a record or a diff and never with a setting, and the
 * two are read in different moods.
 *
 * Nothing about the URL, the authentication note or the mapping's levels is drawn here: a
 * press that needs one of them says so in this panel's own line, and changing
 * them is the settings, under Settings. The bar's button says the same while it
 * is withheld, so the first visit here meets the way in rather than a blank
 * panel.
 *
 * The two paragraphs that used to explain the import and the sync are gone: a
 * panel is read in short bursts, and prose above a press is read on the first
 * visit and skipped on the tenth. What they said is on the presses' own titles,
 * which is where this app has always explained a control - the import's title
 * says one work item at a time and that no child is imported, and `Sync all`'s
 * says what is compared, against what, and that nothing is written until Apply.
 *
 * The import did not change when it moved. One field and one press, one work
 * item per press, and an assignee PACT cannot match refused with an offer
 * naming the Person it would add rather than created silently; only that
 * offer's press sends its own answer. An owner matching no live Person returns
 * the item with every live Person for a dropdown, and the chosen Person is sent
 * back for the server to check; no import creates a Person. A project-level item
 * asks for no owner at all, and a name clash offers to use the Project already
 * on the plan or to import a copy - two presses, each of which sends its own
 * flag. Every call to ADO is caused by a press.
 *
 * The list is read from the plan - no ADO call when the panel opens and no read
 * of fifty work items - so a plan whose connection is missing or refused still
 * draws it, and only the presses are withheld. A conflict is not stored in the
 * plan either: it is what a run in this session found, it is asked in its own
 * row, and it is marked there until the panel closes.
 */
function openAdoOperationsPanel(trigger) {
  var node = panelShell("Azure DevOps operations",
    "Import one work item by its id or the link to it, or sync every linked item's title. " +
    "The connection these use is set up in the Azure DevOps settings, under Settings.");
  node.classList.add("panel--ado");
  // The operations panel is the one centred surface (panelPlacement reads
  // panel--ado-ops before the base panel--ado it shares with the settings), and
  // its 46rem width is what leaves the linked list's names room beside its
  // aligned work-item, count and actions columns.
  node.classList.add("panel--ado-ops");

  var form = el("form", "form");
  var importBlock = el("div", "ado__import ado__import--sole");
  var importInput = document.createElement("input");
  importInput.type = "text";
  importInput.id = "ado-import-id";
  importInput.spellcheck = false;
  importInput.setAttribute("aria-label", "Work item id or link");
  importInput.setAttribute("placeholder", "12345 or a work item URL");
  var importRow = el("div", "ado__import-row");
  importRow.appendChild(importInput);
  var importButton = button("btn-ghost", "Import", function () { runImport(); });
  importButton.id = "ado-import";
  importRow.appendChild(importButton);
  importBlock.appendChild(formRow("Import", importRow, ADO_IMPORT_TIP));
  // The import's own line: what that press created, or what it refused. The
  // settings' note and connection line are configuration feedback and stay
  // with the settings; this one is the operation's answer and nothing else.
  var importStateLine = el("p", "ado__line ado__importstate");
  importStateLine.id = "ado-import-line";
  importStateLine.hidden = true;
  importBlock.appendChild(importStateLine);
  // The offer, drawn only by a refusal that came with one: one press for the
  // offer's own choice (another Assignment, a nesting, or using the Project
  // already on the plan), and - when the offer carries a second way out - the
  // copy press beside it.
  var offer = null;
  var offerButton = button("btn-primary", "", function () { acceptOffer(); });
  offerButton.id = "ado-import-offer";
  offerButton.hidden = true;
  var offerAltButton = button("btn-ghost", "", function () { acceptOffer(true); });
  offerAltButton.id = "ado-import-offer-alt";
  offerAltButton.hidden = true;
  importBlock.appendChild(offerButton);
  importBlock.appendChild(offerAltButton);
  // The assignee chooser, drawn only when an assignment-level import's ADO
  // owner matches no live Person, or the item is unassigned or assigned to a
  // group: a dropdown of every live Person and one press that finishes the
  // import on the chosen one.
  var personRow = el("div", "ado__import-row ado__person-row");
  personRow.hidden = true;
  var personSelect = document.createElement("select");
  personSelect.id = "ado-import-person";
  personSelect.setAttribute("aria-label", "Person");
  personRow.appendChild(personSelect);
  var personButton = button("btn-primary", "Import on chosen Person", function () { submitPersonChoice(); });
  personButton.id = "ado-import-person-go";
  personRow.appendChild(personButton);
  importBlock.appendChild(personRow);
  form.appendChild(importBlock);

  // The whole-plan sync: the other direction, and the one that reads the plan's
  // links rather than a pasted id. One press reads every linked item and
  // compares each field with the baseline, showing how many arrive, how many go
  // back and how many need a person; the press that applies it is the second
  // one, and it is one plan change, so one Undo step back. A conflict is a field
  // both sides moved: it is drawn with both values and two presses, asked in the
  // row of the record it is on, and never answered for anybody.
  var syncBlock = el("div", "ado__sync");
  var syncRow = el("div", "ado__import-row");
  var syncButton = button("btn-ghost", "Sync all", function () { runSync({}); });
  syncButton.id = "ado-sync";
  syncRow.appendChild(syncButton);
  var syncApplyButton = button("btn-primary", "Apply", function () { runSync({ apply: true }); });
  syncApplyButton.id = "ado-sync-apply";
  syncApplyButton.hidden = true;
  syncRow.appendChild(syncApplyButton);
  // When the whole plan last synced, on the press's own line rather than under
  // it: it says what that press did last time, so it belongs beside it. Only
  // `Sync all` moves this - a row's own sync reads one item and rewrites its
  // baseline, so an instant above the list would be a claim about rows nobody
  // compared. It is the plan's `adoSync.at`, so it reads as an age.
  var lastSyncLine = el("p", "ado__when");
  lastSyncLine.id = "ado-last-sync";
  syncRow.appendChild(lastSyncLine);
  syncBlock.appendChild(formRow("Sync all", syncRow, ADO_SYNC_TIP));
  var syncStateLine = el("p", "ado__line ado__syncstate");
  syncStateLine.id = "ado-sync-line";
  syncStateLine.hidden = true;
  syncBlock.appendChild(syncStateLine);
  form.appendChild(syncBlock);

  // The linked-items disclosure, below Import and Sync all: collapsed on every
  // fresh open, with a summary that counts the work items and names the
  // Assignment count and the state badges without being opened. Its body holds
  // one bounded scroll with the linked list, so a plan with fifty links never
  // pushes Import or `Sync all` off the panel.
  var linksBlock = el("div", "ado__links");
  var linksExpanded = false;
  var linksToggle = el("button", "ado__links-toggle");
  linksToggle.type = "button";
  linksToggle.id = "ado-links-toggle";
  linksToggle.setAttribute("aria-controls", "ado-link-list");
  linksToggle.setAttribute("aria-expanded", "false");
  linksToggle.title = "Show the linked items";
  var linksChevron = el("span", "ado__links-chevron");
  linksChevron.setAttribute("aria-hidden", "true");
  linksToggle.appendChild(linksChevron);
  var linksSummary = el("span", "ado__links-summary");
  linksSummary.id = "ado-link-count";
  linksToggle.appendChild(linksSummary);
  var linksQuiet = el("span", "ado__links-quiet");
  linksQuiet.hidden = true;
  linksToggle.appendChild(linksQuiet);
  var linksBadges = el("span", "ado__links-badges");
  linksToggle.appendChild(linksBadges);
  linksBlock.appendChild(linksToggle);
  var linksBody = el("div", "ado__links-body");
  linksBody.hidden = true;
  var linksList = el("div", "ado__links-list");
  linksList.id = "ado-link-list";
  linksBody.appendChild(linksList);
  linksBlock.appendChild(linksBody);
  form.appendChild(linksBlock);
  linksToggle.addEventListener("click", function () { setLinksExpanded(!linksExpanded); });
  linksList.addEventListener("scroll", function () { closeRowMenu(false); });
  node.appendChild(form);

  var error = errorLine(node);

  var foot = el("div", "panel__foot");
  foot.appendChild(el("span", "panel__spacer"));
  foot.appendChild(button("btn-ghost", "Close", function () { closePanel(true); }));
  node.appendChild(foot);

  function clearOffer() {
    offer = null;
    offerButton.hidden = true;
    offerButton.textContent = "";
    offerAltButton.hidden = true;
    offerAltButton.textContent = "";
  }

  function showOffer(next) {
    offer = next || null;
    offerButton.textContent = offer ? offer.label : "";
    offerButton.hidden = !offer;
    offerAltButton.textContent = offer && offer.altLabel ? offer.altLabel : "";
    offerAltButton.hidden = !(offer && offer.altLabel);
  }

  var personChoice = null;
  var importFlags = {};

  function clearPersonChoice() {
    personChoice = null;
    personRow.hidden = true;
    personSelect.textContent = "";
    personButton.disabled = false;
  }

  function showPersonChoice(result) {
    personChoice = {
      people: (result && Array.isArray(result.people)) ? result.people : []
    };
    personSelect.textContent = "";
    var choose = document.createElement("option");
    choose.value = "";
    choose.textContent = "Choose a Person";
    personSelect.appendChild(choose);
    personChoice.people.forEach(function (person) {
      var option = document.createElement("option");
      option.value = person.id;
      option.textContent = person.name;
      personSelect.appendChild(option);
    });
    if (result && result.addAnother === true) importFlags.addAnother = true;
    personRow.hidden = false;
    personButton.disabled = false;
    personSelect.focus();
  }

  function submitPersonChoice() {
    if (!personChoice) return;
    var id = personSelect.value;
    if (id === "") {
      error.set("Choose a Person to import onto.");
      personSelect.focus();
      return;
    }
    error.clear();
    runImport({ personId: id });
  }

  // One import press. The id or link is read here first, so a paste that is
  // neither is refused before a round trip. A refusal that carries an offer
  // says why nothing was imported and turns the offer into the presses below
  // it; every other refusal is this panel's error line. The flags already
  // answered for this item are kept alongside any new press, so an offer that
  // follows an answered one still carries both; choosing a Person sends that
  // choice to the server, which checks the Person is live.
  function runImport(presses) {
    var choice = presses || {};
    var fresh = Object.keys(choice).length === 0;
    if (fresh) {
      importFlags = {};
      clearPersonChoice();
    } else {
      importFlags = Object.assign({}, importFlags, choice);
    }
    var reading = readWorkItemId(importInput.value);
    if (reading.refusal) {
      error.set(reading.refusal);
      importInput.focus();
      return;
    }
    error.clear();
    clearOffer();
    if (choice.personId === undefined) clearPersonChoice();
    drawLine(importStateLine, null);
    importButton.disabled = true;
    offerButton.disabled = true;
    offerAltButton.disabled = true;
    personButton.disabled = true;
    api("POST", "/api/ado/import", {
      id: reading.id,
      addAnother: importFlags.addAnother === true,
      personId: importFlags.personId,
      useProject: importFlags.useProject === true,
      copyProject: importFlags.copyProject === true,
      confirmNesting: importFlags.confirmNesting === true
    })
      .then(function (result) {
        if (result && result.kind === "choose-person") {
          showPersonChoice(result);
          drawLine(importStateLine, {
            className: "ado__line ado__importstate",
            text: result.message,
            title: ""
          });
          return null;
        }
        return refresh({ keepPanel: true }).then(function () {
          drawLine(importStateLine, {
            className: "ado__line ado__importstate is-ok",
            text: result.kind === "project" ? projectImportLine(result.facts) : importLine(result.facts),
            title: ""
          });
          importInput.value = "";
          importFlags = {};
          clearPersonChoice();
        });
      })
      .catch(function (err) {
        var payload = err && err.payload ? err.payload : {};
        if (payload.offer) {
          showOffer(payload.offer);
          drawLine(importStateLine, {
            className: "ado__line ado__importstate",
            text: err.message,
            title: ""
          });
        } else {
          error.set(err && err.message ? err.message : "Could not import that work item.");
        }
      })
      .then(function () {
        importButton.disabled = false;
        offerButton.disabled = false;
        offerAltButton.disabled = false;
        personButton.disabled = false;
      });
  }

  // The offer's primary press: import another Assignment on an item already
  // linked, use the Project already on the plan, or accept a nesting the import
  // warned about. Its second press exists only where the offer carries one, and
  // is always the copy.
  function acceptOffer(asCopy) {
    if (!offer) return;
    if (asCopy) return runImport({ copyProject: true });
    if (offer.kind === "link-another") return runImport({ addAnother: true });
    if (offer.kind === "use-project") return runImport({ useProject: true });
    if (offer.kind === "nesting") return runImport({ confirmNesting: true });
  }

  /* The run behind both presses. `Sync all` reads first and applies on the
     second press, so nothing is written until Apply; a row's press applies the
     very same comparison restricted to that one work item, because the press on
     a row is what the per-item write back used to be, two-way. Either way the
     plan changes once, which is what makes a run one Undo step back, and a
     conflict left unanswered is simply not applied.

     The answers a person gives live here until the press that uses them: the
     server compares afresh on every apply request, so an answer is applied only
     where its conflict is still there. */

  var syncPayload = null;
  var syncAnswers = {};
  var syncBusy = false;
  // The list as the server read it, and what a run in this session found out
  // about each of its rows: the fields it would move, the conflicts it could not
  // decide, a move or a refusal it met, and an item it found gone. Nothing here
  // is written to the plan: a conflict is a run's answer, not a stored fact.
  var linkState = { at: "", groups: [] };
  var rowState = {};
  var projectOpen = {};

  // One conflict, asked in the row of the record it is on: the title with PACT's
  // value and ADO's value, and the two presses that are the only answers. There
  // is deliberately no default, so a title both sides moved is never decided for
  // anybody; the row has already named the record, so the box does not name it
  // again.
  function conflictBlock(conflict) {
    var key = syncAnswerKey(conflict);
    var chosen = syncAnswers[key] || "";
    var box = el("div", "ado__conflict");
    var question = el("p", "ado__conflict-question");
    question.textContent = syncConflictQuestion(conflict);
    box.appendChild(question);
    var presses = el("div", "ado__conflict-presses");
    [["pact", "Take PACT's"], ["ado", "Take ADO's"]].forEach(function (pair) {
      var press = button("btn-ghost ado__conflict-press", pair[1], function () {
        answerConflict(conflict, pair[0]);
      });
      press.setAttribute("aria-pressed", chosen === pair[0] ? "true" : "false");
      if (chosen === pair[0]) press.classList.add("is-chosen");
      presses.appendChild(press);
    });
    box.appendChild(presses);
    if (chosen !== "") {
      var answer = el("p", "ado__conflict-answer");
      answer.textContent = chosen === "pact"
        ? "PACT's value will be written to Azure DevOps."
        : "The value from Azure DevOps will be taken.";
      box.appendChild(answer);
    }
    return box;
  }

  // One answer, and the rows are redrawn so the press that was made reads as
  // made, and so the panel's Apply appears when what is answered is now something
  // it would apply. Pressing the same answer again takes it back: an answer is
  // the person's, and nothing here settles one on their behalf.
  function answerConflict(conflict, choice) {
    var key = syncAnswerKey(conflict);
    if (syncAnswers[key] === choice) delete syncAnswers[key];
    else syncAnswers[key] = choice;
    drawLinks();
  }

  /* The list of every linked work item. It is read from /api/ado/links, which
     reads the plan and calls nothing, so a refused connection still gets its
     list and only the presses are withheld. A work item keeps its conflict
     marks and its own run's sentence until the panel closes. */

  function linkedRows() {
    var rows = [];
    (linkState.groups || []).forEach(function (group) {
      (group.rows || []).forEach(function (row) { rows.push(row); });
    });
    return rows;
  }

  function itemKey(workItemId) {
    return String(Number(workItemId));
  }

  function stateOf(workItemId) {
    var key = itemKey(workItemId);
    if (!rowState[key]) rowState[key] = { lines: [], conflicts: [], gone: null, note: "" };
    return rowState[key];
  }

  function conflictsOn(row) {
    var state = rowState[itemKey(row.workItemId)];
    return state ? state.conflicts : [];
  }

  // The rows a run covered: every work item it named, or all of them when it
  // named none.
  function rowsCoveredBy(workItemIds) {
    return linkedRows().filter(function (row) {
      return !workItemIds || workItemIds.indexOf(Number(row.workItemId)) >= 0;
    });
  }

  // One run's answer, laid on the work items it read: the fields it would move,
  // the conflicts it could not decide, the moves and refusals it met, and an
  // item it found gone. A row the run did not read keeps what an earlier run
  // found, because a run restricted to one item says nothing about the others.
  function adoptResults(payload, workItemIds) {
    rowsCoveredBy(workItemIds).forEach(function (row) {
      delete rowState[itemKey(row.workItemId)];
    });
    (payload.items || []).forEach(function (item) {
      var state = stateOf(item.workItemId);
      (item.fields || []).forEach(function (field) {
        // A conflict is asked in the row below, as a box rather than a line.
        if (field.outcome === "conflict") return;
        state.lines.push({ text: syncValueLine(field), tone: "" });
      });
    });
    (payload.moves || []).forEach(function (move) {
      var state = stateOf(move.workItemId);
      state.lines.push({ text: move.move, tone: "" });
      state.lines.push({ text: move.message, tone: "" });
    });
    (payload.missing || []).forEach(function (entry) {
      stateOf(entry.workItemId).lines.push({ text: entry.message, tone: "is-failed" });
    });
    (payload.refused || []).forEach(function (entry) {
      stateOf(entry.workItemId).lines.push({ text: entry.message, tone: "is-failed" });
    });
    syncConflictsOf(payload).forEach(function (conflict) {
      stateOf(conflict.workItemId).conflicts.push(conflict);
    });
    (payload.gone || []).forEach(function (entry) {
      var state = stateOf(entry.workItemId);
      state.gone = entry;
      if (entry.message) state.lines.push({ text: entry.message, tone: "is-failed" });
    });
  }

  /* The flat list of linked records, read from /api/ado/links. The route reads
     the plan and calls nothing, so a refused connection still gets its list and
     only the presses are withheld. A Project starts collapsed; a run's findings
     open the section and the Project the finding landed under. Each work item's
     conflict marks and result sentence stay until the panel closes. */

  function projectKey(group) {
    return String(group.projectId || group.project || "");
  }

  function projectIsOpen(group) {
    return !!projectOpen[projectKey(group)];
  }

  function rowHasProjectRecord(row) {
    return (row.records || []).some(function (record) { return record.kind === "project"; });
  }

  function projectRootOf(group) {
    var rows = group.rows || [];
    for (var i = 0; i < rows.length; i++) {
      if (rowHasProjectRecord(rows[i])) return rows[i];
    }
    return null;
  }

  function childRowsOf(group) {
    var root = projectRootOf(group);
    return (group.rows || []).filter(function (row) { return row !== root; });
  }

  function projectRecordOf(row) {
    var records = (row && row.records) || [];
    for (var i = 0; i < records.length; i++) {
      if (records[i].kind === "project") return records[i];
    }
    return null;
  }

  function dedupeIds(ids) {
    var seen = {};
    var out = [];
    (ids || []).forEach(function (value) {
      var id = Number(value);
      if (!Number.isFinite(id) || id <= 0 || seen[id]) return;
      seen[id] = true;
      out.push(id);
    });
    return out;
  }

  function uniqueWorkItemIds(rows) {
    var ids = [];
    (rows || []).forEach(function (row) {
      (row.records || []).forEach(function (record) {
        ids.push(Number(record.link && record.link.workItemId));
      });
    });
    return dedupeIds(ids);
  }

  function recordTarget(record) {
    return { place: record.kind === "project" ? "project" : "assignment", id: record.recordId };
  }

  function recordTargets(rows) {
    var out = [];
    var seen = {};
    (rows || []).forEach(function (row) {
      (row.records || []).forEach(function (record) {
        var target = recordTarget(record);
        var key = target.place + ":" + target.id;
        if (seen[key]) return;
        seen[key] = true;
        out.push(target);
      });
    });
    return out;
  }

  function assignmentCount(rows) {
    return (rows || []).reduce(function (sum, row) {
      return sum + (row.records || []).filter(function (record) { return record.kind === "assignment"; }).length;
    }, 0);
  }

  // The list, read from the plan: no ADO call, so it is drawn for a plan whose
  // connection is refused, missing, or simply not signed in.
  function loadLinks() {
    return api("GET", "/api/ado/links").then(function (result) {
      linkState = result || { at: "", groups: [] };
      drawLinks();
      return null;
    }).catch(function () {
      drawLinks();
      return null;
    });
  }

  function setLinksExpanded(open) {
    linksExpanded = open === true;
    drawLinksDisclosure();
  }

  function drawLinksDisclosure() {
    linksToggle.setAttribute("aria-expanded", linksExpanded ? "true" : "false");
    linksToggle.title = linksExpanded ? "Hide the linked items" : "Show the linked items";
    linksBody.hidden = !linksExpanded;
  }

  // A run that finds a conflict or a work item gone from Azure DevOps opens the
  // linked-items section and every ancestor of the finding, so the row the
  // answer belongs to is on screen. A quiet run leaves the disclosure and every
  // row's expansion where the person left them.
  function expandForRunFindings(workItemIds) {
    var foundRows = rowsCoveredBy(workItemIds).filter(function (row) {
      var state = rowState[itemKey(row.workItemId)];
      return !!(state && ((state.conflicts && state.conflicts.length > 0) || state.gone));
    });
    if (foundRows.length === 0) return;
    setLinksExpanded(true);
    (linkState.groups || []).forEach(function (group) {
      var rows = group.rows || [];
      var inGroup = rows.some(function (row) { return foundRows.indexOf(row) >= 0; });
      if (!inGroup) return;
      projectOpen[projectKey(group)] = true;
    });
  }

  function linkedItemCount(rows) {
    return dedupeIds((rows || []).map(function (row) { return row.workItemId; })).length;
  }

  function drawLinks() {
    var rows = linkedRows();
    var items = linkedItemCount(rows);
    // Findings and badges are per work item: a Project root row and an
    // Assignment row that share a work item are one item, not two.
    var conflicted = dedupeIds(rows.filter(function (row) {
      return conflictsOn(row).length > 0;
    }).map(function (row) { return row.workItemId; })).length;
    var gone = dedupeIds(rows.filter(function (row) {
      var state = rowState[itemKey(row.workItemId)];
      return !!(state && state.gone);
    }).map(function (row) { return row.workItemId; })).length;
    var archived = rows.reduce(function (sum, row) {
      return sum + (row.records || []).filter(function (record) { return record.archived; }).length;
    }, 0);
    var assignmentCountAll = rows.reduce(function (sum, row) {
      return sum + (row.records || []).filter(function (record) { return record.kind === "assignment"; }).length;
    }, 0);
    linksSummary.textContent = linkedHeadline(items);
    linksQuiet.textContent = linkedAssignmentNote(items, assignmentCountAll);
    linksQuiet.hidden = linksQuiet.textContent === "";
    linksBadges.textContent = "";
    linkedBadges(conflicted, gone, archived).forEach(function (badge) {
      linksBadges.appendChild(linkBadge(badge));
    });
    lastSyncLine.textContent = syncAgeLine(linkState.at, Date.now());
    closeRowMenu(false);
    linksList.textContent = "";
    if (rows.length === 0) {
      var empty = el("p", "ado__links-empty");
      empty.textContent = "No record carries a link yet: an import is what records one.";
      linksList.appendChild(empty);
    } else {
      linksList.appendChild(linksTree());
    }
    drawLinksDisclosure();
    syncApplyButton.hidden = !syncPending(syncPayload);
  }

  function linkFlag(text) {
    var flag = el("span", "ado__links-flag");
    flag.textContent = text;
    return flag;
  }

  function linkBadge(badge) {
    var node = linkFlag(badge.text);
    node.classList.add("ado__links-badge");
    if (badge.key === "conflict") {
      node.classList.add("is-conflict");
      node.title = "A run in this session found a title both sides moved. Open the list and answer in the row.";
    } else if (badge.key === "gone") {
      node.title = "A run in this session found work items Azure DevOps answered 404 for. Open the list to unlink their records.";
    } else {
      node.title = "Archived records are listed so a stale link can still be unlinked.";
    }
    return node;
  }

  function rowStateOf(row) {
    return row ? rowState[itemKey(row.workItemId)] : null;
  }

  function rowDisclosure(expanded, title, onToggle) {
    var press = el("button", "ado__links-disclosure");
    press.type = "button";
    press.setAttribute("aria-expanded", expanded ? "true" : "false");
    press.setAttribute("aria-label", title);
    press.title = title;
    var triangle = el("span", "ado__links-chevron");
    triangle.setAttribute("aria-hidden", "true");
    press.appendChild(triangle);
    press.addEventListener("click", function (event) {
      if (event) event.stopPropagation();
      onToggle();
    });
    return press;
  }

  function rowDisclosureSpacer() {
    var spacer = el("span", "ado__links-disclosure ado__links-disclosure--spacer");
    spacer.setAttribute("aria-hidden", "true");
    return spacer;
  }

  function linkPersonCell(person) {
    var cell = el("span", "ado__links-person");
    if (person) {
      cell.textContent = person;
      cell.title = person;
    }
    return cell;
  }

  function linkFlagGroup(flags) {
    var cell = el("span", "ado__links-flags");
    flags.forEach(function (text) { cell.appendChild(linkFlag(text)); });
    return cell;
  }

  function headFlags(row, state) {
    var flags = [];
    if (state && state.conflicts && state.conflicts.length > 0) flags.push("Conflict");
    if (state && state.gone) flags.push("Gone");
    var records = row.records || [];
    var archived = records.length > 0 && (records.length === 1
      ? records[0].archived
      : records.every(function (record) { return record.archived; }));
    if (archived) flags.push("Archived");
    return flags;
  }

  function recordFlags(record, state) {
    var flags = [];
    if (state && state.gone) flags.push("Gone");
    if (record.archived) flags.push("Archived");
    return flags;
  }

  function rowMenuButton(kind, group, row, record, label) {
    var press = el("button", "ado__links-menu-button");
    press.type = "button";
    press.setAttribute("aria-haspopup", "menu");
    press.setAttribute("aria-expanded", "false");
    press.setAttribute("aria-controls", "ado-row-menu");
    press.setAttribute("aria-label", "Actions for " + label);
    press.title = "Actions for " + label;
    press.textContent = "\u22ef";
    var context = { kind: kind, group: group, row: row, record: record };
    press.addEventListener("click", function () { openRowMenu(press, context); });
    press.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        openRowMenu(press, context);
      } else if (event.key === "Escape" && rowMenu && !rowMenu.hidden && rowMenuTrigger === press) {
        event.preventDefault();
        event.stopPropagation();
        closeRowMenu(true);
      }
    });
    return press;
  }

  function nameNode(text, title) {
    var name = el("span", "ado__links-name");
    name.textContent = text;
    name.title = title || text;
    if (text === "an unnamed Assignment") name.classList.add("is-unnamed");
    return name;
  }

  function assignmentNameText(record) {
    return record && record.name ? record.name : "an unnamed Assignment";
  }

  function assignmentNameTitle(record) {
    return record && record.name
      ? record.name
      : "This Assignment has no name; its Person and Project identify it.";
  }

  function projectCountText(childRows, group) {
    var workItems = dedupeIds((childRows || []).map(function (row) { return row.workItemId; })).length;
    var assignments = assignmentCount(group.rows || []);
    return workItems + (workItems === 1 ? " work item" : " work items") +
      " \u00b7 " + assignments + (assignments === 1 ? " Assignment" : " Assignments");
  }

  function projectNode(group) {
    var root = projectRootOf(group);
    var childRows = childRowsOf(group);
    var open = projectIsOpen(group);
    var state = root ? rowStateOf(root) : null;
    var flags = root ? headFlags(root, state) : [];
    var main = el("span", "ado__links-main");
    var title = (open ? "Collapse " : "Expand ") + (group.project || "No Project") + "'s linked work items";
    main.appendChild(rowDisclosure(open, title, function () {
      projectOpen[projectKey(group)] = !projectIsOpen(group);
      closeRowMenu(false);
      drawLinks();
    }));
    var linkCell = el("span", "ado__links-workitem");
    linkCell.appendChild(root ? adoItemNode(root.link, (root.records || []).length - 1) : adoItemNode(null));
    main.appendChild(linkCell);
    var label = el("span", "ado__links-label");
    label.appendChild(nameNode(group.project || "No Project", group.project || "No Project"));
    if (flags.length) label.appendChild(linkFlagGroup(flags));
    main.appendChild(label);
    var node = el("div", "ado__links-node ado__links-node--project");
    node.appendChild(main);
    var countText = projectCountText(childRows, group);
    var count = el("span", "ado__links-person ado__links-count");
    count.textContent = countText;
    count.title = countText;
    node.appendChild(count);
    var actions = el("span", "ado__links-actions");
    actions.appendChild(rowMenuButton("project", group, root, null, group.project || "No Project"));
    node.appendChild(actions);
    return node;
  }

  function assignmentRow(group, row, record, index, total) {
    var state = rowStateOf(row);
    var flags = recordFlags(record, state);
    var main = el("span", "ado__links-main ado__links-main--child");
    main.appendChild(rowDisclosureSpacer());
    var linkCell = el("span", "ado__links-workitem");
    linkCell.appendChild(adoItemNode(row.link, (row.records || []).length - 1));
    main.appendChild(linkCell);
    var label = el("span", "ado__links-label");
    label.appendChild(nameNode(assignmentNameText(record), assignmentNameTitle(record)));
    if (flags.length) label.appendChild(linkFlagGroup(flags));
    main.appendChild(label);
    var node = el("div", "ado__links-node ado__links-node--assignment" + (record.archived ? " is-archived" : ""));
    node.appendChild(main);
    var order = el("span", "ado__links-order");
    order.textContent = (index + 1) + "/" + total;
    order.title = "Assignment " + (index + 1) + " of " + total + " on " + workItemName(row.link);
    node.appendChild(order);
    node.appendChild(linkPersonCell(record.person));
    var actions = el("span", "ado__links-actions");
    actions.appendChild(rowMenuButton("record", group, row, record, workItemName(row.link)));
    node.appendChild(actions);
    return node;
  }

  // What a run found, or a row's own run answered with, sits beneath the work
  // item's row: lines, then conflict boxes, then the row's result note.
  function appendFindings(parent, row, state) {
    var parts = [];
    ((state && state.lines) || []).forEach(function (line) {
      var drawn = el("p", "ado__sync-field" + (line.tone ? " " + line.tone : ""));
      drawn.textContent = line.text;
      parts.push(drawn);
    });
    ((state && state.conflicts) || []).forEach(function (conflict) {
      parts.push(conflictBlock(conflict));
    });
    if (state && state.note) {
      var note = el("p", "ado__links-note");
      note.textContent = state.note;
      parts.push(note);
    }
    if (!parts.length) return;
    var extra = el("div", "ado__links-node ado__links-node--extra");
    var wrap = el("div", "ado__links-extra");
    parts.forEach(function (part) { wrap.appendChild(part); });
    extra.appendChild(wrap);
    parent.appendChild(extra);
  }

  function linksTree() {
    var tree = el("div", "ado__links-tree");
    var findingsDrawn = {};
    function drawFindings(row) {
      if (!row) return;
      var key = itemKey(row.workItemId);
      if (findingsDrawn[key]) return;
      findingsDrawn[key] = true;
      appendFindings(tree, row, rowStateOf(row));
    }
    (linkState.groups || []).forEach(function (group) {
      var root = projectRootOf(group);
      tree.appendChild(projectNode(group));
      if (root) drawFindings(root);
      if (!projectIsOpen(group)) return;
      childRowsOf(group).forEach(function (row) {
        var records = row.records || [];
        records.forEach(function (record, index) {
          tree.appendChild(assignmentRow(group, row, record, index, records.length));
        });
        drawFindings(row);
      });
    });
    return tree;
  }

  /* The row actions menu: one fixed popover on the modal layer, built once per
     panel open and placed against the button that opened it, so the bounded
     list's own scroll cannot clip it. It closes on Esc, an outside press and
     the choice of an item; keys walk its items. Every item's title names the
     exact scope it touches - the row alone or the row and its children. */
  var rowMenu = null;
  var rowMenuTrigger = null;

  function ensureRowMenu() {
    if (rowMenu) return rowMenu;
    rowMenu = el("div", "ado__links-menu");
    rowMenu.id = "ado-row-menu";
    rowMenu.setAttribute("role", "menu");
    rowMenu.hidden = true;
    rowMenu.addEventListener("keydown", function (event) {
      var items = [].slice.call(rowMenu.querySelectorAll(".ado__links-menu__item"));
      if (!items.length) return;
      var index = items.indexOf(document.activeElement);
      if (event.key === "ArrowDown") {
        items[(index + 1) % items.length].focus();
        event.preventDefault();
      } else if (event.key === "ArrowUp") {
        items[(index - 1 + items.length) % items.length].focus();
        event.preventDefault();
      } else if (event.key === "Home") {
        items[0].focus();
        event.preventDefault();
      } else if (event.key === "End") {
        items[items.length - 1].focus();
        event.preventDefault();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRowMenu(true);
      }
    });
    panelLayer.appendChild(rowMenu);
    return rowMenu;
  }

  function goneSyncTitle() {
    return "This work item is gone from Azure DevOps; Sync is withheld.";
  }

  function refuseSync(message, workItemIds) {
    if (workItemIds && workItemIds.length) {
      rowsCoveredBy(workItemIds).forEach(function (row) {
        stateOf(row.workItemId).note = message;
      });
      drawLinks();
    }
    showToast(message);
  }

  function projectMenuSpec(group) {
    var connection = currentAdoOperationState();
    var connectTitle = connection.title;
    var root = projectRootOf(group);
    var childRows = childRowsOf(group);
    var childCount = childRows.length;
    var childIds = uniqueWorkItemIds(childRows);
    var childAssignments = assignmentCount(childRows);
    var childTargets = recordTargets(childRows);
    var items = [];

    if (root) {
      var rootId = Number(root.workItemId);
      var rootRecord = projectRecordOf(root);
      var rootState = rowStateOf(root);
      var rootGone = !!(rootState && rootState.gone);
      var rootArchived = !!(rootRecord && rootRecord.archived);
      // An Assignment linked to the Project's own work item is a child row too,
      // but it is not another child work item: its work item is the Project's.
      var otherChildRows = childRows.filter(function (row) {
        return Number(row.workItemId) !== rootId;
      });
      var sharedChildRows = childRows.filter(function (row) {
        return Number(row.workItemId) === rootId;
      });
      var otherChildCount = otherChildRows.length;
      var otherChildAssignments = assignmentCount(otherChildRows);
      var sharedAssignments = assignmentCount(sharedChildRows);
      var sharedNote = sharedAssignments > 0
        ? " Its " + sharedAssignments + " linked Assignment" + (sharedAssignments === 1 ? "" : "s") +
          " on work item #" + rootId + " are read and written with the Project."
        : "";
      var projectOnlyIds = [rootId];
      // The Project's own work item is already in childIds when an Assignment
      // shares it, so this set is deduped: one read and write per work item.
      var projectAllIds = dedupeIds([rootId].concat(childIds));
      if (!rootArchived) {
        var onlyTitle = !connection.enabled
          ? connectTitle
          : (rootGone
            ? goneSyncTitle()
            : ADO_ROW_SYNC_TIP + " Syncs only this Project's work item #" + rootId + "; its " +
              otherChildCount + " child work item" + (otherChildCount === 1 ? "" : "s") + " and their " +
              otherChildAssignments + " Assignment" + (otherChildAssignments === 1 ? "" : "s") +
              " stay linked and are not read or written." + sharedNote);
        items.push({
          label: "Sync work item #" + rootId,
          title: onlyTitle,
          disabled: !connection.enabled || rootGone,
          run: function () {
            if (!connection.enabled) { runSync({ apply: true, workItemIds: projectOnlyIds }); return; }
            if (rootGone) { refuseSync(goneSyncTitle(), projectOnlyIds); return; }
            runSync({ apply: true, workItemIds: projectOnlyIds });
          }
        });
        var childrenTitle;
        if (!connection.enabled) childrenTitle = connectTitle;
        else if (rootGone) childrenTitle = goneSyncTitle();
        else if (otherChildCount === 0) {
          childrenTitle = "This Project has no linked child work items underneath it, so there is nothing to sync with work item #" + rootId + ".";
        } else {
          childrenTitle = "Syncs this Project's work item #" + rootId + " and all " + otherChildCount +
            " linked child work item" + (otherChildCount === 1 ? "" : "s") + " underneath it (" + otherChildAssignments +
            " Assignment" + (otherChildAssignments === 1 ? "" : "s") +
            " among them)." + sharedNote +
            " Every link stays as it is and nothing else on the plan moves; a conflict is asked in its row before anything is written.";
        }
        items.push({
          label: "Sync work item #" + rootId + " and all its children",
          title: childrenTitle,
          disabled: !connection.enabled || rootGone || otherChildCount === 0,
          run: function () {
            if (!connection.enabled) { runSync({ apply: true, workItemIds: projectAllIds }); return; }
            if (rootGone) { refuseSync(goneSyncTitle(), projectAllIds); return; }
            if (otherChildCount === 0) { refuseSync(childrenTitle); return; }
            runSync({ apply: true, workItemIds: projectAllIds });
          }
        });
      }
      if (items.length) items.push({ separator: true });
      if (rootRecord) {
        items.push({
          label: "Unlink this Project",
          title: "Unlinks only the Project record from work item #" + rootId + ": its " + otherChildCount +
            " child work item" + (otherChildCount === 1 ? "" : "s") + " and their " + otherChildAssignments +
            " Assignment" + (otherChildAssignments === 1 ? "" : "s") +
            " stay linked" + (sharedAssignments > 0
              ? ", and its " + sharedAssignments + " linked Assignment" + (sharedAssignments === 1 ? "" : "s") +
                " on work item #" + rootId + " stay linked too"
              : "") +
            ". The Project's name, colour, tags and notes are unchanged, and one Undo brings the link back.",
          disabled: false,
          run: function () { unlinkOne("project", rootRecord.recordId); }
        });
      }
      var allDisabled = childCount === 0 || childTargets.length === 0;
      var allTitle = allDisabled
        ? "This Project has no linked child work items or Assignments underneath it, so there is nothing more to unlink with work item #" + rootId + "."
        : "Unlinks the Project record from work item #" + rootId + " and all " + childCount +
          " linked child work item" + (childCount === 1 ? "" : "s") + " with their " + childAssignments +
          " Assignment" + (childAssignments === 1 ? "" : "s") +
          (sharedAssignments > 0
            ? ", including the " + sharedAssignments + " Assignment" + (sharedAssignments === 1 ? "" : "s") +
              " on work item #" + rootId
            : "") +
          " in one plan write and one Undo step. Everything else on the plan stays, and each record's dates, share, tags, note and name are unchanged.";
      var projectAndChildrenTargets = (rootRecord ? [recordTarget(rootRecord)] : []).concat(childTargets);
      items.push({
        label: "Unlink this Project and all its children",
        title: allTitle,
        disabled: allDisabled,
        run: function () {
          if (allDisabled) { showToast(allTitle); return; }
          unlinkBatch(projectAndChildrenTargets);
        }
      });
      return items;
    }

    var childWorkItemCount = childIds.length;
    var noProjectSyncTitle = "This Project has no linked work item to sync. Link or import one for the Project first; its " +
      childWorkItemCount + " linked child work item" + (childWorkItemCount === 1 ? "" : "s") + " stay as they are.";
    items.push({
      label: "Sync work item",
      title: noProjectSyncTitle,
      disabled: true,
      run: function () { refuseSync(noProjectSyncTitle); }
    });
    var childrenSyncTitle = !connection.enabled
      ? connectTitle
      : "Syncs all " + childWorkItemCount + " linked child work item" + (childWorkItemCount === 1 ? "" : "s") +
        " under this Project (" + childAssignments + " Assignment" + (childAssignments === 1 ? "" : "s") +
        " among them). The Project has no linked work item of its own and stays as it is; every link stays as it is and nothing else on the plan moves; a conflict is asked in its row before anything is written.";
    items.push({
      label: "Sync its linked children (" + childWorkItemCount + " work item" + (childWorkItemCount === 1 ? "" : "s") + ")",
      title: childrenSyncTitle,
      disabled: !connection.enabled,
      run: function () { runSync({ apply: true, workItemIds: childIds }); }
    });
    items.push({ separator: true });
    var noProjectUnlinkTitle = "This Project has no linked work item to unlink. Its linked children stay as they are.";
    items.push({
      label: "Unlink this Project",
      title: noProjectUnlinkTitle,
      disabled: true,
      run: function () { showToast(noProjectUnlinkTitle); }
    });
    var childrenUnlinkTitle = "Unlinks all " + childAssignments + " Assignment" + (childAssignments === 1 ? "" : "s") +
      " linked under this Project, covering " + childWorkItemCount + " work item" + (childWorkItemCount === 1 ? "" : "s") +
      ", in one plan write and one Undo step. The Project record itself has no link and stays as it is; each record's dates, share, tags, note and name are unchanged.";
    items.push({
      label: "Unlink all its children (" + childWorkItemCount + " work item" + (childWorkItemCount === 1 ? "" : "s") + ")",
      title: childrenUnlinkTitle,
      disabled: childTargets.length === 0,
      run: function () {
        if (childTargets.length === 0) { showToast(childrenUnlinkTitle); return; }
        unlinkBatch(childTargets);
      }
    });
    return items;
  }

  function recordMenuSpec(group, row, record) {
    var connection = currentAdoOperationState();
    var connectTitle = connection.title;
    var state = rowStateOf(row);
    var gone = !!(state && state.gone);
    var archived = !!record.archived;
    var ids = uniqueWorkItemIds([row]);
    if (ids.length === 0) ids = [Number(row.workItemId)];
    var items = [];
    if (!archived) {
      var syncTitle = !connection.enabled
        ? connectTitle
        : (gone
          ? goneSyncTitle()
          : ADO_ROW_SYNC_TIP + " This is an Assignment's row: sync is per work item and compares the title only, so it syncs " +
            workItemName(row.link) + " as a whole.");
      items.push({
        label: "Sync work item #" + row.workItemId,
        title: syncTitle,
        disabled: !connection.enabled || gone,
        run: function () {
          if (!connection.enabled) { runSync({ apply: true, workItemIds: ids }); return; }
          if (gone) { refuseSync(goneSyncTitle(), ids); return; }
          runSync({ apply: true, workItemIds: ids });
        }
      });
    }
    var target = recordTarget(record);
    var unlinkTitle = archived
      ? UNLINK_TIP + " The record is archived; Unlink is the only action offered on it."
      : UNLINK_TIP;
    if (items.length) items.push({ separator: true });
    items.push({
      label: "Unlink this " + (record.kind === "project" ? "Project" : "Assignment"),
      title: unlinkTitle,
      disabled: false,
      run: function () { unlinkOne(target.place, target.id); }
    });
    return items;
  }

  function rowMenuSpec(context) {
    if (context.kind === "project") return projectMenuSpec(context.group);
    return recordMenuSpec(context.group, context.row, context.record);
  }

  function menuItemButton(item) {
    var press = el("button", "ado__links-menu__item");
    press.type = "button";
    press.setAttribute("role", "menuitem");
    press.textContent = item.label;
    press.setAttribute("title", item.title);
    if (item.disabled) {
      press.setAttribute("aria-disabled", "true");
      press.classList.add("is-disabled");
    }
    press.addEventListener("click", function () {
      closeRowMenu(false);
      item.run();
    });
    return press;
  }

  function openRowMenu(trigger, context) {
    if (rowMenu && !rowMenu.hidden && rowMenuTrigger === trigger) {
      closeRowMenu(false);
      return;
    }
    closeRowMenu(false);
    var menu = ensureRowMenu();
    var spec = rowMenuSpec(context);
    menu.textContent = "";
    if (!spec.length) return;
    spec.forEach(function (item) {
      if (item.separator) {
        var separator = el("div", "ado__links-menu__sep");
        separator.setAttribute("role", "separator");
        menu.appendChild(separator);
        return;
      }
      menu.appendChild(menuItemButton(item));
    });
    rowMenuTrigger = trigger;
    trigger.setAttribute("aria-expanded", "true");
    menu.hidden = false;
    placePopover(menu, trigger, "right");
    var first = menu.querySelector(".ado__links-menu__item");
    if (first) first.focus();
  }

  function closeRowMenu(focusTrigger) {
    var trigger = rowMenuTrigger;
    rowMenuTrigger = null;
    if (rowMenu && !rowMenu.hidden) rowMenu.hidden = true;
    if (!trigger) return;
    trigger.setAttribute("aria-expanded", "false");
    if (focusTrigger && document.contains(trigger)) trigger.focus();
  }

  // One unlink from the list, then the plan as the store now holds it and the
  // tree read again: the record is no longer linked, so its row comes off the
  // server's next answer rather than off a redraw the panel did itself.
  function unlinkOne(place, id) {
    return api("POST", "/api/ado/unlink", { place: place, id: id })
      .then(function (result) {
        showToast(result.line);
        return refresh({ keepPanel: true }).then(loadLinks);
      })
      .catch(function (err) {
        showToast(err && err.message ? err.message : "Could not unlink that record.");
      });
  }

  // A whole row's links or a Project and its children: one batch request, one
  // plan commit and one Undo step back, then the plan and tree read again.
  function unlinkBatch(records) {
    return api("POST", "/api/ado/unlink", { records: records })
      .then(function (result) {
        showToast(result.line);
        return refresh({ keepPanel: true }).then(loadLinks);
      })
      .catch(function (err) {
        showToast(err && err.message ? err.message : "Could not unlink those records.");
      });
  }

  function drawSyncButton() {
    var state = currentAdoOperationState();
    syncButton.setAttribute("aria-disabled", state.enabled ? "false" : "true");
    syncButton.classList.toggle("is-disabled", !state.enabled);
    syncButton.title = state.enabled ? ADO_SYNC_TIP : state.title;
  }

  // The conflicts a payload carries, in one shape: a preview keeps them in its
  // items' fields, an applied run returns the ones still unanswered.
  function syncConflictsOf(payload) {
    var conflicts = [];
    ((payload && payload.items) || []).forEach(function (item) {
      (item.fields || []).forEach(function (field) {
        if (field.outcome !== "conflict") return;
        conflicts.push({
          recordId: item.recordId,
          kind: item.kind,
          label: item.label,
          workItemId: item.workItemId,
          field: field.field,
          pact: field.pact,
          ado: field.ado
        });
      });
    });
    ((payload && payload.unresolved) || []).forEach(function (conflict) {
      conflicts.push(conflict);
    });
    return conflicts;
  }

  function syncAnswerKey(conflict) {
    return conflict.workItemId + "." + conflict.field;
  }

  function syncAnswered(payload) {
    return syncConflictsOf(payload).filter(function (conflict) {
      var answer = syncAnswers[syncAnswerKey(conflict)];
      return answer === "ado" || answer === "pact";
    }).length;
  }

  // Whether the Apply press would do anything: the fields the preview would
  // apply straight away, the conflicts a person has answered, and the moves the
  // plan can make. A move is applied by the same press as the fields, so a run
  // that has only a move to offer still has something to apply.
  function syncPending(payload) {
    var counts = (payload && payload.counts) || {};
    var moves = (payload && payload.moves) || [];
    return (Number(counts.fromAdo) || 0) + (Number(counts.toAdo) || 0) +
      syncAnswered(payload) + moves.length > 0;
  }

  function syncValueLine(field) {
    var value = field.outcome === "ado" ? field.ado : field.pact;
    return syncFieldLabel(field.field) + ": " + (field.outcome === "ado" ? "from ADO" : "to ADO") +
      " \u2014 " + syncValueText(value);
  }

  function runSync(options) {
    if (syncBusy) return;
    var choice = options || {};
    var apply = choice.apply === true;
    // A row's press names the one item it is about; `Sync all` names none, which
    // is what makes the unfiltered run the default rather than a special case.
    var ids = Array.isArray(choice.workItemIds) && choice.workItemIds.length > 0
      ? choice.workItemIds.slice()
      : null;
    var state = currentAdoOperationState();
    if (!state.enabled) {
      drawLine(syncStateLine, {
        className: "ado__line ado__syncstate is-failed",
        text: state.title,
        title: state.title
      });
      showToast(state.title);
      return;
    }
    error.clear();
    syncBusy = true;
    if (!apply && !ids) {
      // A fresh reading of the whole plan: what the last one found is spent, so
      // its marks come off before the answer arrives rather than after it.
      syncPayload = null;
      drawLinks();
    }
    if (ids) {
      // A row's press answers in its own row rather than in the panel's line: one
      // item's sentence above the list would read as a claim about all of them.
      drawLine(syncStateLine, null);
      rowsCoveredBy(ids).forEach(function (row) {
        stateOf(row.workItemId).note = "Syncing...";
      });
      drawLinks();
    } else {
      drawLine(syncStateLine, {
        className: "ado__line ado__syncstate",
        text: apply ? "Applying..." : "Reading the linked items...",
        title: ""
      });
    }
    var body = apply ? { apply: true, resolutions: syncAnswers } : {};
    if (ids) body.workItemIds = ids;
    api("POST", "/api/ado/sync", body)
      .then(function (result) {
        adoptResults(result, ids);
        expandForRunFindings(ids);
        // The answers were given to a comparison that has now been applied, so
        // the ones it covered are spent: what is still a conflict is drawn
        // unanswered.
        if (apply) spendAnswers(ids);
        if (ids) {
          // A row's own run answers in its own row: the panel's line belongs to
          // the whole-plan press, and one item's sentence above the list would
          // read as a claim about all of them.
          rowsCoveredBy(ids).forEach(function (row) {
            stateOf(row.workItemId).note = result.line;
          });
        } else {
          syncPayload = result;
          drawLine(syncStateLine, {
            className: "ado__line ado__syncstate" + (appliedSomething(result) ? " is-ok" : ""),
            text: result.line,
            title: ""
          });
        }
        if (appliedSomething(result)) {
          // The plan's records and their baselines have moved, so the list is
          // read again rather than redrawn from a copy that is now history - and
          // with it the instant a full run records.
          return Promise.resolve(refresh({ keepPanel: true })).then(loadLinks);
        }
        drawLinks();
        return null;
      })
      .catch(function (err) {
        var message = syncErrorMessage(err, apply ? "Could not apply the sync." : "Could not read the linked items.");
        if (ids) {
          // The row that was pressed carries the refusal, because it is the row
          // whose item the answer is about.
          rowsCoveredBy(ids).forEach(function (row) { stateOf(row.workItemId).note = message; });
          drawLinks();
          return;
        }
        drawLine(syncStateLine, {
          className: "ado__line ado__syncstate is-failed",
          text: message,
          title: ""
        });
      })
      .then(function () { syncBusy = false; });
  }

  function appliedSomething(result) {
    var applied = (result && result.applied) || {};
    return (Number(applied.fromAdo) || 0) + (Number(applied.toAdo) || 0) +
      (Number(applied.moved) || 0) > 0;
  }

  // An answer belongs to the comparison it was given to. A whole-plan run has
  // compared everything, so every answer is spent; a row's run compared the
  // records linked to the items it named, and only their answers go.
  function spendAnswers(workItemIds) {
    var covered = {};
    rowsCoveredBy(workItemIds).forEach(function (row) {
      covered[itemKey(row.workItemId)] = true;
    });
    Object.keys(syncAnswers).forEach(function (key) {
      if (covered[key.split(".")[0]]) delete syncAnswers[key];
    });
  }

  function syncErrorMessage(err, fallback) {
    return err && err.message ? err.message : fallback;
  }

  drawSyncButton();
  // The list is read once, when the panel opens, and it is a plan read: nothing
  // here reaches Azure DevOps, and the panel is usable - the list, the count line
  // and the `Last full sync` line all drawn - on a plan whose connection is
  // withheld or refused.
  loadLinks();

  // Enter is the Import press, and the form's submit is the same press: this
  // panel has no setting to save, so a stray Enter can write nothing else.
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    runImport();
  });

  openPanel(node, trigger);
  node.addEventListener("scroll", function () { closeRowMenu(false); });
  adoRowMenuCloser = function (event) {
    if (!rowMenu || rowMenu.hidden) return;
    if (rowMenu.contains(event.target)) return;
    if (rowMenuTrigger && rowMenuTrigger.contains(event.target)) return;
    closeRowMenu(false);
  };
  importInput.focus();
}

/* --- the bar's ADO button ------------------------------------------------ */

/*
 * The button that opens the operations, and the one thing about it that has to
 * be right: it says why it is withheld, to a mouse and to a keyboard alike. A
 * natively `disabled` button takes no focus and its tooltip is unreliable, so
 * it is withheld with `aria-disabled` instead - focusable, still announced as a
 * button, and still receiving the press - and the press answers with the reason
 * in the app's toast, which carries `role="alert"` for the keyboard. The title
 * carries the same sentence for the mouse.
 *
 * Its state is the plan's, so it is drawn from the same /api/ado state the
 * settings panel reads, and never from a second fetch: a mapping saved in the
 * settings, an Undo that brings one back, or another plan file all pass through
 * the one update below.
 */
var adoOperationsButton = null;

// The operations panel's row-actions menu lives on the modal layer while the
// panel is open; the panel installs this closer, and the shared pointerdown
// listener in bindChrome calls it so one outside press closes the menu without
// adding a listener per panel open.
var adoRowMenuCloser = null;

function initAdoOperationsButton() {
  adoOperationsButton = document.getElementById("ado-operations");
  if (!adoOperationsButton) return;
  adoOperationsButton.addEventListener("click", function () {
    var state = currentAdoOperationState();
    if (!state.enabled) {
      showToast(state.title);
      return;
    }
    openAdoOperationsPanel(adoOperationsButton);
  });
  updateAdoOperationsButton();
}

function currentAdoOperationState() {
  var state = adoState || {};
  return adoOperationState(state.mapping);
}

function updateAdoOperationsButton() {
  if (!adoOperationsButton) return;
  var state = currentAdoOperationState();
  // The same two marks the Today control wears when its action is withdrawn:
  // still a button, still focusable, and still carrying the words that say why.
  adoOperationsButton.setAttribute("aria-disabled", state.enabled ? "false" : "true");
  adoOperationsButton.classList.toggle("is-disabled", !state.enabled);
  adoOperationsButton.title = state.title;
}
/*
 * A mapping list: the work-item types the instance ranks, as one closed field
 * that opens the app's tick list. It is the tag field's own interaction over
 * the instance's vocabulary, with the one difference that nothing can be typed
 * into it - the types belong to the instance, not to the reader - so the field
 * is a button naming the choice rather than a place to write.
 *
 * Two lists of types, not a picker per role, because a plan that draws Projects
 * from Epics and Initiatives has to say both - and the rank rule, not the
 * control, is what decides whether the two lists may sit where they are.
 * `chosen` is what a save sends, `fill` says which types the instance reports
 * and which are chosen, and a name the plan stores that the instance did not
 * report stays listed rather than being dropped behind the person's back.
 */
function levelPicker(label) {
  var levels = [];
  var vocabulary = [];

  var button = el("button", "choose__value");
  button.type = "button";
  var field = {
    node: button,
    control: button,
    paint: function () { button.textContent = choiceText(levels); }
  };

  var picker = tickPicker({
    typed: false,
    label: label,
    field: field,
    // The rows are the instance's types, and then whatever the plan stores
    // that it no longer reports: the rule is `choiceRows`', so the panel
    // cannot word a second one.
    suggest: function () { return choiceRows(vocabulary, levels); },
    // The list opens with the choice already ticked, because this control
    // takes the ticks as the whole choice rather than as additions to it.
    seeded: function () { return levels; },
    commitText: applyLabel,
    // Nothing is ticked and there is no instance yet: the list says what it is
    // waiting for rather than opening empty.
    empty: function () { return LEVELS_WAITING; },
    apply: function (values) {
      levels = values.slice();
    }
  });

  return {
    node: picker.node,
    chosen: function () { return levels.slice(); },
    fill: function (names, selected) {
      vocabulary = (names || []).slice();
      levels = (selected || []).slice();
      field.paint();
    }
  };
}

// What a list with no types in it reads as: the panel has not asked the
// instance yet, and says so rather than opening an empty list.
var LEVELS_WAITING = "Test the connection to list the instance's types.";

// The import row's explanation, on hover: the shapes a paste may take, what the
// press then reads, and the one limit a person has to know before pasting a
// parent - what the panel used to spell out below the field.
var ADO_IMPORT_TIP = ADO_WORK_ITEM_SHAPES +
  " PACT reads the item's title, its owner, the parents that decide the Project, and its dates." +
  " One work item at a time; its children are not imported.";

// The `Sync all` row's explanation, on hover: that only the title is compared,
// against what, that a list of every title that did not change is not what a
// diff is, and that the preview writes nothing - what the panel used to spell
// out below the press.
var ADO_SYNC_TIP = "Reads every linked work item and compares its title with the shared baseline an " +
  "import recorded - dates and iteration are never compared or written. A title only one side moved is " +
  "taken from that side; a title both sides moved is a conflict, and you choose. Nothing is written " +
  "until Apply.";

// A row's own press, on hover: the same comparison and the same writes as `Sync
// all`, restricted to that one work item, applied in the press - which is the
// per-item write back this press replaced, two-way - and the one thing it
// deliberately does not touch.
var ADO_ROW_SYNC_TIP = "Syncs this one work item both ways through the comparison Sync all runs, " +
  "comparing its title only: a title only one side moved is taken from that side, and a title both " +
  "sides moved is asked in this row. Nothing else on the plan moves, and Last full sync stays where " +
  "it is.";

/* --- the help panel ------------------------------------------------------ */

/*
 * The help: the documents in HELP_DOCUMENTS, read in place from the server's
 * allowlisted route every time the panel opens, so it can never show a copy
 * that has moved on and nothing of them outlives the panel. It opens in the
 * right-hand settings drawer over the board, so the grid does not move and
 * nothing about the plan is touched. Escape closes it and focus goes back to
 * the row that opened it, as every other panel's does.
 *
 * Option A reading surface: a wider two-pane drawer. The header keeps the
 * title, close control and search still; below it the persistent document tree
 * from HELP_TREE sits on the left and the article on the right, scrolling on
 * its own. The tree is a navigation region of real buttons, groups expand and
 * collapse, and the page showing carries aria-current="page".
 *
 * A search covers every help page, not only the one showing. The rule that
 * ranks a title match above a body match and the limit are public/lib/help.mjs';
 * this draws its results. A link between the documents moves within the panel,
 * and a link anywhere else is plain text. The Good to know disclosure stays
 * collapsed until opened; search still indexes its text, and opening a result
 * inside it expands the section so the landed line is visible.
 */
function openHelpPanel(trigger) {
  var node = panelShell("Help");
  node.classList.add("panel--help");

  var title = node.querySelector(".panel__title");
  var close = node.querySelector(".panel__close");
  var head = el("header", "help__head");
  head.appendChild(title);
  head.appendChild(close);

  var search = document.createElement("input");
  search.type = "search";
  search.className = "help__search";
  search.autocomplete = "off";
  search.setAttribute("aria-label", "Search all help");
  search.setAttribute("placeholder", "Search all help\u2026");
  head.appendChild(search);
  node.appendChild(head);

  var tree = el("nav", "help__tree");
  tree.setAttribute("aria-label", "Help pages");
  var treeButtons = {};
  var treeGroups = {};
  HELP_TREE.forEach(function (group) {
    if (!group.pages || !group.pages.length) return;
    var section = el("div", "help__tree-group");
    var listId = "help-tree-" + group.key;
    var toggle = el("button", "help__tree-group-btn");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-controls", listId);
    var arrow = el("span", "help__tree-arrow");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "\u203a";
    toggle.appendChild(arrow);
    toggle.appendChild(document.createTextNode(group.title));
    var list = el("ul", "help__tree-list");
    list.id = listId;
    group.pages.forEach(function (key) {
      var entry = helpDocument(key);
      if (!entry) return;
      var item = el("li");
      var button = el("button", "help__tree-item");
      button.type = "button";
      button.textContent = entry.label;
      button.setAttribute("data-help-doc", entry.key);
      button.addEventListener("click", function () {
        showDocument(entry.key, null);
      });
      treeButtons[entry.key] = button;
      treeGroups[entry.key] = { toggle: toggle, list: list };
      item.appendChild(button);
      list.appendChild(item);
    });
    toggle.addEventListener("click", function () {
      var expanded = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", expanded ? "false" : "true");
      list.hidden = expanded;
    });
    section.appendChild(toggle);
    section.appendChild(list);
    tree.appendChild(section);
  });

  var count = el("p", "help__count");
  count.setAttribute("role", "status");
  count.hidden = true;
  var results = el("div", "help__results");
  results.hidden = true;
  var body = el("div", "help__body");
  var pane = el("div", "help__pane");
  pane.appendChild(count);
  pane.appendChild(results);
  pane.appendChild(body);
  var split = el("div", "help__split");
  split.appendChild(tree);
  split.appendChild(pane);
  node.appendChild(split);

  openPanel(node, trigger);
  search.focus();

  var documents = [];
  var anchors = {};
  // The panel's own ids carry this, so a glossary term named `Filter` or
  // `Minimap` cannot claim the grid's element id.
  var idPrefix = "help-";

  // The document the panel is showing, and the one whose text is drawn in the
  // body. They differ while a search lists results, because the text is left
  // as it was rather than redrawn under a list nobody is reading.
  var openKey = HELP_DOCUMENT_DEFAULT;
  var renderedKey = null;

  function markOpen() {
    HELP_DOCUMENTS.forEach(function (entry) {
      var button = treeButtons[entry.key];
      if (!button) return;
      if (entry.key === openKey) {
        button.setAttribute("aria-current", "page");
        var group = treeGroups[entry.key];
        if (group && group.list.hidden) {
          group.list.hidden = false;
          group.toggle.setAttribute("aria-expanded", "true");
        }
      } else {
        button.removeAttribute("aria-current");
      }
    });
  }

  markOpen();

  // The article scrolls inside the right pane, under a header and tree that
  // stay put. Opening a section inside the collapsed Good to know disclosure
  // expands it first, so a search result lands on visible text.
  function scrollToAnchor(anchorId) {
    if (!anchorId) { body.scrollTop = 0; return; }
    var target = body.querySelector('[id="' + idPrefix + anchorId + '"]');
    if (!target) return;
    var details = target.closest("details");
    if (details) details.open = true;
    body.scrollTop += target.getBoundingClientRect().top - body.getBoundingClientRect().top;
  }

  // The open document's own text in the article, scrolled to one of its sections.
  function renderBody(anchorId) {
    var doc = documents.find(function (entry) { return entry.key === openKey; });
    if (!doc) return;
    var known = helpDocument(doc.key);
    if (!known) return;
    renderedKey = doc.key;
    body.innerHTML = renderHelpDocument(known, doc.markdown, anchors, idPrefix);
    scrollToAnchor(anchorId);
  }

  // One page in the panel, scrolled to a section of it. This is what a tree
  // page, a result and a link between the documents all do: the search that
  // led to either is spent, so the box is emptied.
  function showDocument(key, anchorId) {
    if (!documents.length || !helpDocument(key)) return;
    openKey = key;
    markOpen();
    search.value = "";
    results.textContent = "";
    results.hidden = true;
    count.hidden = true;
    body.hidden = false;
    renderBody(anchorId);
  }

  function resultButton(hit) {
    var row = el("button", "help__result");
    row.type = "button";
    var title = el("span", "help__result-title");
    title.textContent = hit.title;
    row.appendChild(title);
    if (hit.matched === "body") {
      var line = el("span", "help__result-line");
      line.textContent = hit.line;
      row.appendChild(line);
    }
    var where = el("span", "help__result-doc");
    where.textContent = hit.docLabel;
    row.appendChild(where);
    row.addEventListener("click", function () {
      showDocument(hit.doc, hit.anchor);
      search.focus();
    });
    return row;
  }

  // An empty field is the reading, a filled one is a search across every help
  // page: the panel shows one or the other in the right pane, so a result list
  // never pushes the tree away and search stays reachable.
  function updateSearch() {
    var query = search.value.trim();
    if (!query) {
      results.textContent = "";
      results.hidden = true;
      count.hidden = true;
      body.hidden = false;
      // A page chosen while results were showing left another page's text in
      // the body: draw this one's own.
      if (renderedKey !== openKey) renderBody(null);
      return;
    }
    body.hidden = true;
    results.textContent = "";
    results.hidden = false;
    count.hidden = false;
    var hits = searchHelp(documents, query);
    var shown = hits.slice(0, HELP_RESULT_LIMIT);
    count.textContent = hits.length > shown.length
      ? "Showing the first " + shown.length + " of " + hits.length + " sections"
      : hits.length === 1 ? "1 section" : hits.length + " sections";
    if (!hits.length) {
      var none = el("p", "help__empty");
      none.textContent = "Nothing in the help matches that.";
      results.appendChild(none);
      return;
    }
    shown.forEach(function (hit) { results.appendChild(resultButton(hit)); });
  }

  search.addEventListener("input", updateSearch);
  search.addEventListener("keydown", function (e) {
    if (results.hidden) return;
    var first = results.querySelector(".help__result");
    if (!first) return;
    if (e.key === "Enter") { e.preventDefault(); first.click(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); first.focus(); }
  });

  // A link between the documents moves within the panel. Anything else was
  // drawn as plain text by the renderer, so it cannot arrive here.
  body.addEventListener("click", function (e) {
    var link = e.target.closest("a[data-help-doc]");
    if (!link) return;
    e.preventDefault();
    showDocument(link.getAttribute("data-help-doc"), link.getAttribute("data-help-anchor"));
    search.focus();
  });

  Promise.all(HELP_DOCUMENTS.map(function (entry) {
    return api("GET", "/api/help/" + entry.key);
  })).then(function (loaded) {
    // A panel closed before its documents arrived has nothing to fill.
    if (!node.isConnected) return;
    documents = loaded;
    loaded.forEach(function (doc) { anchors[doc.key] = helpAnchors(doc.markdown); });
    showDocument(HELP_DOCUMENT_DEFAULT);
  }).catch(function (err) {
    var message = el("p", "help__error");
    message.setAttribute("role", "alert");
    message.textContent = "The help could not be read: " +
      (err && err.message ? err.message : "the server did not answer");
    body.appendChild(message);
  });
}

/* The Colour palette disclosure: the two schemes, each a checkable item with
 * the menu's own tick. Choosing one recolours every chip and block at once. */
function buildPaletteControl() {
  var wrap = el("div", "options__disclosure");
  wrap.setAttribute("role", "radiogroup");
  wrap.setAttribute("aria-label", "Colour palette");
  var keys = [];
  paletteItems(activePalette).forEach(function (item) {
    var btn = el("button", "options__item");
    btn.type = "button";
    btn.id = "palette-" + item.key;
    btn.setAttribute("role", "radio");
    setChoiceChecked(btn, item.checked);
    btn.title = reportTip(item.tip, false);
    var tick = el("span", "options__tick");
    tick.setAttribute("aria-hidden", "true");
    btn.appendChild(tick);
    btn.appendChild(document.createTextNode(item.label));
    btn.addEventListener("click", function () { setPalette(item.key); });
    paletteButtons[item.key] = btn;
    keys.push(item.key);
    wrap.appendChild(btn);
  });
  attachRadioGroupKeys(wrap, paletteButtons, keys);
  return wrap;
}

/* The Block label disclosure: the four settings, each a checkable item with
 * the menu's own tick, directly after the Colour palette so the two choices
 * about how a block is drawn stand together and neither is mistaken for an
 * overlay toggle. Choosing one relabels every block at once. */
function buildBlockLabelControl() {
  var wrap = el("div", "options__disclosure");
  wrap.setAttribute("role", "radiogroup");
  wrap.setAttribute("aria-label", "Block label");
  var keys = [];
  blockLabelItems(blockLabelSetting).forEach(function (item) {
    var btn = el("button", "options__item");
    btn.type = "button";
    btn.id = "block-label-" + item.key;
    btn.setAttribute("role", "radio");
    setChoiceChecked(btn, item.checked);
    btn.title = reportTip(item.tip, isReport);
    var tick = el("span", "options__tick");
    tick.setAttribute("aria-hidden", "true");
    btn.appendChild(tick);
    btn.appendChild(document.createTextNode(item.label));
    btn.addEventListener("click", function () { setBlockLabel(item.key); });
    blockLabelButtons[item.key] = btn;
    keys.push(item.key);
    wrap.appendChild(btn);
  });
  attachRadioGroupKeys(wrap, blockLabelButtons, keys);
  return wrap;
}

/* The Stack value disclosure: FTE-days or Cost, each a checkable item with the
 * menu's own tick, directly after Block label in the saved-settings group.
 * Choosing one redraws the Projects stack and stores the setting. */
function buildStackValueControl() {
  var wrap = el("div", "options__disclosure");
  wrap.setAttribute("role", "radiogroup");
  wrap.setAttribute("aria-label", "Stack value");
  var keys = [];
  stackValueItems(stackValue).forEach(function (item) {
    var btn = el("button", "options__item");
    btn.type = "button";
    btn.id = "stack-value-" + item.key;
    btn.setAttribute("role", "radio");
    setChoiceChecked(btn, item.checked);
    btn.title = reportTip(item.tip, isReport);
    var tick = el("span", "options__tick");
    tick.setAttribute("aria-hidden", "true");
    btn.appendChild(tick);
    btn.appendChild(document.createTextNode(item.label));
    btn.addEventListener("click", function () { setStackValue(item.key); });
    stackValueButtons[item.key] = btn;
    keys.push(item.key);
    wrap.appendChild(btn);
  });
  attachRadioGroupKeys(wrap, stackValueButtons, keys);
  return wrap;
}

/* The Currency disclosure: USD, CHF and EUR, each a checkable item with the
 * menu's own tick, in the plan settings group. Choosing one relabels amounts in
 * the plan's Currency; it converts nothing. */
function buildCurrencyControl() {
  var wrap = el("div", "options__disclosure");
  wrap.setAttribute("role", "radiogroup");
  wrap.setAttribute("aria-label", "Currency");
  var keys = [];
  currencyItems(planCurrency).forEach(function (item) {
    var btn = el("button", "options__item");
    btn.type = "button";
    btn.id = "currency-" + item.key;
    btn.setAttribute("role", "radio");
    setChoiceChecked(btn, item.checked);
    btn.title = item.tip;
    var tick = el("span", "options__tick");
    tick.setAttribute("aria-hidden", "true");
    btn.appendChild(tick);
    btn.appendChild(document.createTextNode(item.label));
    btn.addEventListener("click", function () { setCurrency(item.key); });
    currencyButtons[item.key] = btn;
    keys.push(item.key);
    wrap.appendChild(btn);
  });
  attachRadioGroupKeys(wrap, currencyButtons, keys);
  return wrap;
}

/* The plan period disclosure: one explicit start date and one explicit end
 * date, set together. The fields follow the menu's own item language, and a
 * refused pair is named in the control rather than closing it. */
function buildRangeControl() {
  var item = rangeControl(data && data.range);
  var wrap = el("div", "options__disclosure");
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", "Plan period");

  function field(label, id, tip) {
    var row = el("label", "options__field");
    row.setAttribute("for", id);
    row.title = tip;
    var span = el("span", "options__field-label");
    span.textContent = label;
    var input = document.createElement("input");
    input.type = "date";
    input.className = "options__date";
    input.id = id;
    input.title = tip;
    input.setAttribute("placeholder", "YYYY-MM-DD");
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); applyRange(); }
    });
    row.appendChild(span);
    row.appendChild(input);
    return row;
  }

  var startRow = field("Start", "range-start", item.startTip);
  var endRow = field("End", "range-end", item.endTip);
  rangeStartInput = startRow.querySelector("input");
  rangeEndInput = endRow.querySelector("input");
  wrap.appendChild(startRow);
  wrap.appendChild(endRow);

  rangeError = el("p", "options__error");
  rangeError.setAttribute("role", "alert");
  rangeError.hidden = true;
  wrap.appendChild(rangeError);

  var apply = el("button", "options__apply");
  apply.type = "button";
  apply.textContent = "Apply";
  apply.setAttribute("data-range-apply", "");
  apply.addEventListener("click", applyRange);
  wrap.appendChild(apply);

  return wrap;
}

function setRangeError(message) {
  if (!rangeError) return;
  rangeError.textContent = message;
  rangeError.hidden = !message;
}

function updateRangeControl() {
  if (!data) return;
  var item = rangeControl(data.range);
  setDisclosureDetail("range", item.detail);
  if (!rangeStartInput) return;
  rangeStartInput.value = item.start;
  rangeEndInput.value = item.end;
  setRangeError("");
}

function applyRange() {
  if (!rangeStartInput) return;
  var start = rangeStartInput.value;
  var end = rangeEndInput.value;
  var refusal = rangeSettingRefusal(start, end);
  if (refusal) { setRangeError(refusal); return; }
  var apply = optionsMenu.querySelector("[data-range-apply]");
  if (apply) apply.disabled = true;
  api("PATCH", "/api/plan", { start: start, end: end }).then(function () {
    return refresh();
  }).then(function () {
    setRangeError("");
    openOptions(false);
  }).catch(function (err) {
    setRangeError(err && err.message ? err.message : "Could not save the period.");
  }).then(function () {
    if (apply) apply.disabled = false;
  });
}

/* The percentage step disclosure, beside the period row: one whole-number
 * field from 1 to 100 and its own Apply, so a half-typed value never re-steps
 * the plan. Applying it updates the steppers, the panels and the drag, because
 * every one of them reads the plan's step. */
function buildStepControl() {
  var item = stepControl(null);
  var wrap = el("div", "options__disclosure");
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", item.label);

  var row = el("label", "options__field");
  row.setAttribute("for", "step-input");
  row.title = item.tip;
  var span = el("span", "options__field-label");
  span.textContent = "Step";
  var input = document.createElement("input");
  input.type = "number";
  input.className = "options__number";
  input.id = "step-input";
  input.title = item.tip;
  input.min = String(item.min);
  input.max = String(item.max);
  input.step = "1";
  input.setAttribute("aria-label", "Percentage step, from 1 to 100");
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); applyStep(); }
  });
  row.appendChild(span);
  row.appendChild(input);
  stepInput = input;
  wrap.appendChild(row);

  stepError = el("p", "options__error");
  stepError.setAttribute("role", "alert");
  stepError.hidden = true;
  wrap.appendChild(stepError);

  var apply = el("button", "options__apply");
  apply.type = "button";
  apply.textContent = "Apply";
  apply.setAttribute("data-step-apply", "");
  apply.addEventListener("click", applyStep);
  wrap.appendChild(apply);

  return wrap;
}

function setStepError(message) {
  if (!stepError) return;
  stepError.textContent = message;
  stepError.hidden = !message;
}

function updateStepControl() {
  if (!data) return;
  var item = stepControl(data.step);
  setDisclosureDetail("step", item.detail);
  if (!stepInput) return;
  stepInput.value = String(item.value);
  setStepError("");
}

function applyStep() {
  if (!stepInput) return;
  var value = Number(stepInput.value);
  var refusal = stepSettingRefusal(value);
  if (refusal) { setStepError(refusal); return; }
  var apply = optionsMenu.querySelector("[data-step-apply]");
  if (apply) apply.disabled = true;
  api("PATCH", "/api/plan", { step: value }).then(function () {
    return refresh();
  }).then(function () {
    setStepError("");
    openOptions(false);
  }).catch(function (err) {
    setStepError(err && err.message ? err.message : "Could not save the step.");
  }).then(function () {
    if (apply) apply.disabled = false;
  });
}

// One popover at a time: opening the menu closes the filter's scope popover
// (and the suggestions), and opening the scope popover closes the menu.
function openOptions(open) {
  if (open) {
    hideSuggestions();
    closeSortMenus();
    if (filterScopesEl && !filterScopesEl.hidden) openScopes(false);
    updateOptionsMenu();
    updateBlockLabelMenu();
    updateCurrencyMenu();
    updateStackValueMenu();
    updateRangeControl();
    updateStepControl();
    updateSprintsItem();
    updateHolidaysItem();
    updateTagsItem();
    updateMilestonesItem();
    loadPlanFileState();
    loadServerLogsState();
  } else {
    closeDisclosure();
  }
  var hadFocus = optionsMenu.contains(document.activeElement);
  optionsMenu.hidden = !open;
  optionsBtn.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) {
    placePopover(optionsMenu, optionsBtn, "right");
    focusFirstOptionRow();
  } else if (hadFocus) {
    optionsBtn.focus();
  }
}

function initOptions() {
  optionsEl = document.getElementById("options");
  optionsBtn = document.getElementById("options-btn");
  optionsMenu = document.getElementById("options-menu");
  if (!optionsEl || !optionsBtn || !optionsMenu) return;
  buildOptionsMenu();
  // In a report the grid-only entries cannot act, so they are disabled rather
  // than moved or hidden; the plan-facing entries stay live. Which rows those
  // are is public/lib/options.mjs' rule, not a second list here.
  if (isReport) {
    reportDisabledOptionKeys().forEach(function (key) {
      // The toggle rows are held by key; Reset view is its own button. The two
      // panel actions that share a toggle's key are held under their own ids,
      // so this resolves to the toggle, which is the row this rule names.
      var btn = optionButtons[key] || document.getElementById("option-" + key);
      if (!btn) return;
      btn.disabled = true;
      // A disabled native button may swallow its own hover, so the same tip
      // sits on a wrapper that can still surface it.
      if (btn.title && !(btn.parentNode && btn.parentNode.classList && btn.parentNode.classList.contains("options__row"))) {
        var wrap = el("span", "options__row");
        wrap.title = btn.title;
        btn.parentNode.insertBefore(wrap, btn);
        wrap.appendChild(btn);
      }
    });
  }
  optionsBtn.addEventListener("click", function () { openOptions(optionsMenu.hidden); });
  optionsBtn.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") { openOptions(true); e.preventDefault(); }
  });
  // The popover is a plain dialog, so its rows are ordinary buttons: Up and
  // Down walk the top-level rows (never a field, a disclosure's own controls or
  // a radio group, which handle their own arrows), while Tab keeps the native
  // order through every control the open popover shows.
  optionsMenu.addEventListener("keydown", function (e) {
    var row = optionTopRowOf(document.activeElement);
    if (!row) return;
    var rows = optionTopRows().filter(function (btn) { return !btn.disabled; });
    var i = rows.indexOf(row);
    if (i === -1) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      var next = (i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
      rows[next].focus();
      e.preventDefault();
    } else if (e.key === "Home") {
      rows[0].focus();
      e.preventDefault();
    } else if (e.key === "End") {
      rows[rows.length - 1].focus();
      e.preventDefault();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !optionsMenu.hidden) {
      openOptions(false);
      optionsBtn.focus();
      e.preventDefault();
    }
  });
  document.addEventListener("pointerdown", function (e) {
    if (optionsMenu.hidden) return;
    if (optionsEl.contains(e.target)) return;
    openOptions(false);
  });
  // Tabbing out of the popover closes it, so the floating layer never stays
  // open behind focus that has moved on to the page.
  optionsEl.addEventListener("focusout", function () {
    window.setTimeout(function () {
      if (optionsMenu.hidden) return;
      if (optionsEl.contains(document.activeElement)) return;
      openOptions(false);
    }, 0);
  });
}

/* --- the view switch, the report's controls and the carried Filter ------ */

// The controls a report withdraws keep their place but not their action. The
// two stepper pairs set their tooltips from their values in their own apply
// functions, so here they only need disabling; Today and Undo/Redo are updated
// on every draw beside their own rules.
function syncReportControls() {
  if (!isReport) return;
  reportDisabledControlIds().forEach(function (id) {
    var btn = document.getElementById(id);
    if (btn) btn.disabled = true;
  });
}

// The Filter stays session-only, but it must reach the report across the
// switch's navigation. On a switch the current text and Look in scope are left
// in the browser's session storage, and the page that loads consumes and
// removes them - so a plain reload still drops the Filter exactly as it does
// today, while moving between the two views carries it. The shape of that
// record is public/lib/report.mjs' rule.
function carryFilter() {
  try {
    sessionStorage.setItem(FILTER_HANDOFF_KEY,
      serializeFilterHandoff(filterQuery, filterScopes));
  } catch (err) { /* a browser refusing session storage just does not carry */ }
}

function takeFilterHandoff() {
  try {
    var raw = sessionStorage.getItem(FILTER_HANDOFF_KEY);
    if (raw === null) return null;
    sessionStorage.removeItem(FILTER_HANDOFF_KEY);
    return parseFilterHandoff(raw);
  } catch (err) {
    return null;
  }
}

function initViewSwitch() {
  var links = Array.prototype.slice.call(document.querySelectorAll("[data-view-link]"));
  links.forEach(function (link) {
    link.addEventListener("click", function (e) {
      // A modified click opens a new tab or window; the Filter is that tab's
      // own session, so nothing is carried.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      carryFilter();
    });
  });
}

function boot() {
  // The stored view first, so the first draw opens on it; a failure to read it
  // is not fatal - the defaults are simply used.
  api("GET", "/api/view").catch(function () { return null; }).then(function (view) {
    adoptView(view);
    return api("GET", planUrl());
  }).then(function (plan) {
    data = plan;
    indexData();
    // The Filter the previous view sent over, applied before the first draw so
    // the report reflects it the moment it opens.
    var carried = takeFilterHandoff();
    if (carried) {
      filterQuery = carried.query;
      filterScopes = carried.scopes;
    }
    var today = data.today ? udate(data.today) : rangeStart;
    markerIndex = clamp(dayDiff(rangeStart, today), 0, DAYS - 1);
    initRowHeight();
    initGridSpacing();
    initStackToggle();
    initMinimap();
    initSortControls();
    initPalette();
    initSelectionSurface();
    render();
    if (plan.notice) showToast(plan.notice);
    initZoom();
    bindChrome();
    initFilter();
    initOptions();
    initServerLogs();
    initAdoOperationsButton();
    initViewSwitch();
    syncReportControls();
    loadPlanFileState();
    loadAdoState();
    window.requestAnimationFrame(function () {
      var tlRect = tl.getBoundingClientRect();
      var heads = tl.querySelector(".tl__heads");
      var headW = heads ? heads.getBoundingClientRect().width : 0;
      var dayW = (tlRect.width - headW) / DAYS;
      scroller.scrollLeft = Math.max(0, markerIndex * dayW - scroller.clientWidth * 0.3);
    });
  }).catch(function (err) {
    document.body.innerHTML = "";
    var p = el("p", "noscript");
    p.textContent = "PACT could not load its plan: " + err.message +
      " - start the server with node server.mjs.";
    document.body.appendChild(p);
  });
}

boot();
