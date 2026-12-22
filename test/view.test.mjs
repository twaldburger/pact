import test from "node:test";
import assert from "node:assert/strict";
import { VIEW_DEFAULTS, VIEW_KEYS, normalizeView, normalizeSort, normalizeAdoStackRanks } from "../public/lib/view.mjs";
import {
  ZOOM_DEFAULT,
  ZOOM_LEVELS,
  GRID_SPACING_DEFAULTS,
  GRID_SPACING_MIN,
  GRID_SPACING_MAX,
  GRID_SPACING_STEP,
  clampGridSpacing,
  stepGridSpacing
} from "../public/lib/timeline.mjs";
import { PALETTE_DEFAULT } from "../public/lib/palette.mjs";
import { STACK_COLLAPSED_DEFAULT } from "../public/lib/stack.mjs";
import { MINIMAP_DEFAULT } from "../public/lib/minimap.mjs";
import { REPORT_VIEW_DEFAULT, REPORT_VIEWS, REPORT_TAG_MEASURE_DEFAULT, REPORT_TAG_MEASURES, REPORT_TAG_MODE_DEFAULT, REPORT_TAG_MODES, REPORT_TAG_LEVEL_DEFAULT, REPORT_TAG_LEVELS, REPORT_PROJECT_MEASURE_DEFAULT, REPORT_PROJECT_MEASURES, REPORT_PROJECT_MODE_DEFAULT, REPORT_PROJECT_MODES, REPORT_PERSON_MEASURE_DEFAULT, REPORT_PERSON_MEASURES, REPORT_CATALOG_MODE_DEFAULT, REPORT_CATALOG_MODES, REPORT_CATALOG_LEVEL_DEFAULT, REPORT_CATALOG_LEVELS, REPORT_MATRIX_LEVEL_DEFAULT, REPORT_MATRIX_LEVELS } from "../public/lib/report-views.mjs";
import { ASCENDING, DESCENDING } from "../public/lib/sort.mjs";

/* --- the defaults --------------------------------------------------------- */

test("the defaults are exactly what the app shipped with", () => {
  assert.deepEqual(VIEW_DEFAULTS, {
    zoom: "month",
    reportZoom: "month",
    reportView: "by-project",
    reportTagMeasure: "fte",
    reportTagMode: "table",
    reportTagLevel: "projects",
    reportProjectMeasure: "fte",
    reportProjectMode: "table",
    reportPersonMeasure: "fte",
    reportCatalogMode: "tag",
    reportCatalogLevel: "people",
    reportMatrixLevel: "people",
    rowHeight: 48,
    gridSpacing: { day: 44, week: 16, sprint: 8, month: 5 },
    weekends: false,
    holidays: false,
    milestones: false,
    availabilityLines: false,
    assignments: true,
    dividers: true,
    minimap: false,
    marker: true,
    adoMarks: true,
    palette: "paired",
    blockLabel: "both",
    stackCollapsed: false,
    stackValue: "fte",
    sort: {
      projects: { key: "name", direction: "asc" },
      people: { key: "name", direction: "asc" }
    },
    adoStackRanks: {}
  });
  // The single owners of each value, so the two cannot drift.
  assert.equal(VIEW_DEFAULTS.zoom, ZOOM_DEFAULT);
  assert.deepEqual(VIEW_DEFAULTS.gridSpacing, GRID_SPACING_DEFAULTS);
  assert.equal(VIEW_DEFAULTS.palette, PALETTE_DEFAULT);
  assert.equal(VIEW_DEFAULTS.minimap, MINIMAP_DEFAULT);
  assert.equal(VIEW_DEFAULTS.stackCollapsed, STACK_COLLAPSED_DEFAULT);
  assert.equal(VIEW_DEFAULTS.reportView, REPORT_VIEW_DEFAULT);
  // The by-tag view opens on its table and FTE-days measure.
  assert.equal(VIEW_DEFAULTS.reportTagMeasure, REPORT_TAG_MEASURE_DEFAULT);
  assert.equal(REPORT_TAG_MEASURE_DEFAULT, "fte");
  assert.deepEqual([...REPORT_TAG_MEASURES], ["fte", "allocation", "cost"]);
  assert.equal(VIEW_DEFAULTS.reportTagMode, REPORT_TAG_MODE_DEFAULT);
  assert.equal(REPORT_TAG_MODE_DEFAULT, "table");
  assert.deepEqual([...REPORT_TAG_MODES], ["table", "area"]);
  // The By tag view opens on its Projects level.
  assert.equal(VIEW_DEFAULTS.reportTagLevel, REPORT_TAG_LEVEL_DEFAULT);
  assert.equal(REPORT_TAG_LEVEL_DEFAULT, "projects");
  assert.deepEqual([...REPORT_TAG_LEVELS], ["projects", "people"]);
  // The By project view has its own measure and mode, defaulting the same way.
  assert.equal(VIEW_DEFAULTS.reportProjectMeasure, REPORT_PROJECT_MEASURE_DEFAULT);
  assert.equal(REPORT_PROJECT_MEASURE_DEFAULT, "fte");
  assert.deepEqual([...REPORT_PROJECT_MEASURES], ["fte", "allocation", "cost"]);
  assert.equal(VIEW_DEFAULTS.reportProjectMode, REPORT_PROJECT_MODE_DEFAULT);
  assert.equal(REPORT_PROJECT_MODE_DEFAULT, "table");
  assert.deepEqual([...REPORT_PROJECT_MODES], ["table", "area"]);
  // By person has its own measure, with no display mode of its own.
  assert.equal(VIEW_DEFAULTS.reportPersonMeasure, REPORT_PERSON_MEASURE_DEFAULT);
  assert.equal(REPORT_PERSON_MEASURE_DEFAULT, "fte");
  assert.deepEqual([...REPORT_PERSON_MEASURES], ["fte", "allocation", "cost"]);
  assert.equal("reportPersonMode" in VIEW_DEFAULTS, false);
  // The Tag catalog opens on By tag.
  assert.equal(VIEW_DEFAULTS.reportCatalogMode, REPORT_CATALOG_MODE_DEFAULT);
  assert.equal(REPORT_CATALOG_MODE_DEFAULT, "tag");
  assert.deepEqual([...REPORT_CATALOG_MODES], ["tag", "record"]);
  // The Tag catalog opens on its People level.
  assert.equal(VIEW_DEFAULTS.reportCatalogLevel, REPORT_CATALOG_LEVEL_DEFAULT);
  assert.equal(REPORT_CATALOG_LEVEL_DEFAULT, "people");
  assert.deepEqual([...REPORT_CATALOG_LEVELS], ["people", "projects", "assignments"]);
  // The Tag matrix opens on its People level.
  assert.equal(VIEW_DEFAULTS.reportMatrixLevel, REPORT_MATRIX_LEVEL_DEFAULT);
  assert.equal(REPORT_MATRIX_LEVEL_DEFAULT, "people");
  assert.deepEqual([...REPORT_MATRIX_LEVELS], ["people", "projects", "assignments"]);
  // A report opens on its first view.
  assert.equal(REPORT_VIEW_DEFAULT, REPORT_VIEWS[0].key);
});

test("an absent view, or any non-object, reads as every default", () => {
  [undefined, null, {}, 42, "view", [], true].forEach((raw) => {
    assert.deepEqual(normalizeView(raw), {
      zoom: "month",
      reportZoom: "month",
      reportView: "by-project",
      reportTagMeasure: "fte",
      reportTagMode: "table",
      reportTagLevel: "projects",
      reportProjectMeasure: "fte",
      reportProjectMode: "table",
      reportPersonMeasure: "fte",
      reportCatalogMode: "tag",
      reportCatalogLevel: "people",
      reportMatrixLevel: "people",
      rowHeight: 48,
      gridSpacing: { day: 44, week: 16, sprint: 8, month: 5 },
      weekends: false,
      holidays: false,
      milestones: false,
      availabilityLines: false,
      assignments: true,
      dividers: true,
      minimap: false,
      marker: true,
      adoMarks: true,
      palette: "paired",
      blockLabel: "both",
      stackCollapsed: false,
      stackValue: "fte",
      sort: {
        projects: { key: "name", direction: "asc" },
        people: { key: "name", direction: "asc" }
      },
      adoStackRanks: {}
    });
  });
});

test("the keys the view owns are the keys it normalises", () => {
  assert.deepEqual(Object.keys(normalizeView({})).sort(), VIEW_KEYS.slice().sort());
});

test("Show archived is not a view setting, so a stored one is dropped", () => {
  // The owner's decision: archived work is the exception, shown deliberately
  // each session. A view carrying the key saves and reloads without it.
  assert.equal(VIEW_KEYS.includes("archived"), false);
  assert.equal("archived" in normalizeView({ archived: true }), false);
  assert.deepEqual(normalizeView({ archived: true }), normalizeView({}));
});

/* --- each key round-trips ------------------------------------------------- */

test("every key survives a normalise at a non-default value", () => {
  const stored = {
    zoom: "day",
    reportZoom: "week",
    reportView: "by-tag",
    reportTagMeasure: "allocation",
    reportTagMode: "area",
    reportTagLevel: "people",
    reportProjectMeasure: "allocation",
    reportProjectMode: "area",
    reportPersonMeasure: "allocation",
    reportCatalogMode: "record",
    reportCatalogLevel: "projects",
    reportMatrixLevel: "assignments",
    rowHeight: 120,
    gridSpacing: { day: 48, week: 30, sprint: 2, month: 7 },
    weekends: true,
    holidays: true,
    milestones: true,
    availabilityLines: true,
    assignments: false,
    dividers: false,
    minimap: true,
    marker: false,
    adoMarks: false,
    palette: "set3",
    blockLabel: "assignment",
    stackCollapsed: true,
    stackValue: "cost",
    sort: {
      projects: { key: "fte", direction: ASCENDING },
      people: { key: "free", direction: ASCENDING }
    },
    adoStackRanks: { atlas: 1250.5, borealis: 3 }
  };
  assert.deepEqual(normalizeView(stored), stored);
});

test("the by-tag measure round-trips, and an unknown value falls back to FTE-days", () => {
  ["fte", "allocation", "cost"].forEach((measure) => {
    assert.equal(normalizeView({ reportTagMeasure: measure }).reportTagMeasure, measure);
  });
  ["percent", "", null, 0, "ALLOCATION"].forEach((bad) => {
    assert.equal(normalizeView({ reportTagMeasure: bad }).reportTagMeasure, "fte", String(bad));
  });
});

test("a stored old allocation-by-tag view opens the By tag page in Allocation measure", () => {
  const migrated = normalizeView({ reportView: "allocation-by-tag" });
  assert.equal(migrated.reportView, "by-tag");
  assert.equal(migrated.reportTagMeasure, "allocation");
  // An explicit new measure still wins when both are stored.
  const explicit = normalizeView({ reportView: "allocation-by-tag", reportTagMeasure: "fte" });
  assert.equal(explicit.reportView, "by-tag");
  assert.equal(explicit.reportTagMeasure, "fte");
});

test("the By project measure round-trips, and an unknown value falls back to FTE-days", () => {
  ["fte", "allocation", "cost"].forEach((measure) => {
    assert.equal(normalizeView({ reportProjectMeasure: measure }).reportProjectMeasure, measure);
  });
  ["percent", "", null, 0, "ALLOCATION"].forEach((bad) => {
    assert.equal(normalizeView({ reportProjectMeasure: bad }).reportProjectMeasure, "fte", String(bad));
  });
  // The two merged views keep their measures apart.
  const apart = normalizeView({ reportProjectMeasure: "allocation", reportTagMeasure: "fte" });
  assert.equal(apart.reportProjectMeasure, "allocation");
  assert.equal(apart.reportTagMeasure, "fte");
});

test("a stored old allocation-by-project view opens By project in Allocation measure", () => {
  const migrated = normalizeView({ reportView: "allocation-by-project" });
  assert.equal(migrated.reportView, "by-project");
  assert.equal(migrated.reportProjectMeasure, "allocation");
  // The tag measure is untouched by the project migration.
  assert.equal(migrated.reportTagMeasure, "fte");
  // An explicit new measure still wins when both are stored.
  const explicit = normalizeView({ reportView: "allocation-by-project", reportProjectMeasure: "fte" });
  assert.equal(explicit.reportView, "by-project");
  assert.equal(explicit.reportProjectMeasure, "fte");
  // An existing by-project selection opens under FTE-days.
  const existing = normalizeView({ reportView: "by-project" });
  assert.equal(existing.reportView, "by-project");
  assert.equal(existing.reportProjectMeasure, "fte");
});

test("the By person measure round-trips, and an unknown value falls back to FTE-days", () => {
  ["fte", "allocation", "cost"].forEach((measure) => {
    assert.equal(normalizeView({ reportPersonMeasure: measure }).reportPersonMeasure, measure);
  });
  ["percent", "", null, 0, "ALLOCATION"].forEach((bad) => {
    assert.equal(normalizeView({ reportPersonMeasure: bad }).reportPersonMeasure, "fte", String(bad));
  });
  // A stored reportPersonMode is not a view key: By person is Table-only.
  const withMode = normalizeView({ reportPersonMeasure: "allocation", reportPersonMode: "area" });
  assert.equal(withMode.reportPersonMeasure, "allocation");
  assert.equal("reportPersonMode" in withMode, false);
});

test("a stored old allocation-by-person view opens By person in Allocation measure", () => {
  const migrated = normalizeView({ reportView: "allocation-by-person" });
  assert.equal(migrated.reportView, "by-person");
  assert.equal(migrated.reportPersonMeasure, "allocation");
  // The other two merged views' measures are untouched by the migration.
  assert.equal(migrated.reportProjectMeasure, "fte");
  assert.equal(migrated.reportTagMeasure, "fte");
  // An explicit new measure still wins when both are stored.
  const explicit = normalizeView({ reportView: "allocation-by-person", reportPersonMeasure: "fte" });
  assert.equal(explicit.reportView, "by-person");
  assert.equal(explicit.reportPersonMeasure, "fte");
  // An existing by-person selection opens under FTE-days.
  const existing = normalizeView({ reportView: "by-person" });
  assert.equal(existing.reportView, "by-person");
  assert.equal(existing.reportPersonMeasure, "fte");
});

test("the By project display mode round-trips, and an unknown value falls back to Table", () => {
  ["table", "area"].forEach((mode) => {
    assert.equal(normalizeView({ reportProjectMode: mode }).reportProjectMode, mode);
  });
  ["chart", "", null, 0, "AREA"].forEach((bad) => {
    assert.equal(normalizeView({ reportProjectMode: bad }).reportProjectMode, "table", String(bad));
  });
});

test("the by-tag display mode round-trips, and an unknown value falls back to Table", () => {
  ["table", "area"].forEach((mode) => {
    assert.equal(normalizeView({ reportTagMode: mode }).reportTagMode, mode);
  });
  ["chart", "", null, 0, "AREA"].forEach((bad) => {
    assert.equal(normalizeView({ reportTagMode: bad }).reportTagMode, "table", String(bad));
  });
});

test("the By tag level round-trips independently, and an unknown value falls back to Projects", () => {
  ["projects", "people"].forEach((level) => {
    assert.equal(normalizeView({ reportTagLevel: level }).reportTagLevel, level);
  });
  ["person", "", null, 0, "PEOPLE"].forEach((bad) => {
    assert.equal(normalizeView({ reportTagLevel: bad }).reportTagLevel, "projects", String(bad));
  });
  const apart = normalizeView({
    reportTagLevel: "people",
    reportTagMeasure: "allocation",
    reportTagMode: "area",
    reportMatrixLevel: "projects"
  });
  assert.equal(apart.reportTagLevel, "people");
  assert.equal(apart.reportTagMeasure, "allocation");
  assert.equal(apart.reportTagMode, "area");
  assert.equal(apart.reportMatrixLevel, "projects");
  // An old stored view with no level opens on Projects.
  assert.equal(normalizeView({ reportView: "by-tag", reportTagMode: "area" }).reportTagLevel, "projects");
});

test("the Tag catalog mode round-trips independently, and an unknown value falls back to By tag", () => {
  ["tag", "record"].forEach((mode) => {
    assert.equal(normalizeView({ reportCatalogMode: mode }).reportCatalogMode, mode);
  });
  ["counts", "", null, 0, "RECORD"].forEach((bad) => {
    assert.equal(normalizeView({ reportCatalogMode: bad }).reportCatalogMode, "tag", String(bad));
  });
  // It is independent of every other report view setting.
  const apart = normalizeView({
    reportCatalogMode: "record",
    reportTagMode: "area",
    reportProjectMode: "area",
    reportPersonMeasure: "allocation"
  });
  assert.equal(apart.reportCatalogMode, "record");
  assert.equal(apart.reportTagMode, "area");
  assert.equal(apart.reportProjectMode, "area");
  assert.equal(apart.reportPersonMeasure, "allocation");
});

test("the Tag catalog level round-trips independently, and an unknown value falls back to People", () => {
  ["people", "projects", "assignments"].forEach((level) => {
    assert.equal(normalizeView({ reportCatalogLevel: level }).reportCatalogLevel, level);
  });
  ["person", "", null, 0, "PEOPLE"].forEach((bad) => {
    assert.equal(normalizeView({ reportCatalogLevel: bad }).reportCatalogLevel, "people", String(bad));
  });
  const apart = normalizeView({
    reportCatalogLevel: "assignments",
    reportCatalogMode: "record",
    reportMatrixLevel: "projects",
    reportTagMode: "area",
    reportProjectMode: "area",
    reportPersonMeasure: "allocation"
  });
  assert.equal(apart.reportCatalogLevel, "assignments");
  assert.equal(apart.reportCatalogMode, "record");
  assert.equal(apart.reportMatrixLevel, "projects");
  assert.equal(apart.reportTagMode, "area");
  assert.equal(apart.reportProjectMode, "area");
  assert.equal(apart.reportPersonMeasure, "allocation");
  // A stored old view with no level opens on People.
  assert.equal(normalizeView({ reportCatalogMode: "record" }).reportCatalogLevel, "people");
});

test("the Tag matrix level round-trips independently, and an unknown value falls back to People", () => {
  ["people", "projects", "assignments"].forEach((level) => {
    assert.equal(normalizeView({ reportMatrixLevel: level }).reportMatrixLevel, level);
  });
  ["person", "", null, 0, "PROJECTS"].forEach((bad) => {
    assert.equal(normalizeView({ reportMatrixLevel: bad }).reportMatrixLevel, "people", String(bad));
  });
  const apart = normalizeView({
    reportMatrixLevel: "projects",
    reportCatalogMode: "record",
    reportTagMode: "area",
    reportProjectMode: "area",
    reportPersonMeasure: "allocation"
  });
  assert.equal(apart.reportMatrixLevel, "projects");
  assert.equal(apart.reportCatalogMode, "record");
  assert.equal(apart.reportTagMode, "area");
  assert.equal(apart.reportProjectMode, "area");
  assert.equal(apart.reportPersonMeasure, "allocation");
  // A stored old Tags by person selection opens the Tag matrix.
  assert.equal(normalizeView({ reportView: "tags-by-person" }).reportView, "tag-matrix");
});

test("every Block label setting round-trips, including No labels", () => {
  ["project", "assignment", "both", "none"].forEach((name) => {
    assert.equal(normalizeView({ blockLabel: name }).blockLabel, name);
  });
  // An unknown setting still falls back to the default of Both.
  assert.equal(normalizeView({ blockLabel: "no labels" }).blockLabel, "both");
});

test("the ADO stack ranks keep only finite numbers, dropping the rest alone", () => {
  assert.deepEqual(normalizeAdoStackRanks({ atlas: 100, borealis: 2.5 }), { atlas: 100, borealis: 2.5 });
  assert.deepEqual(normalizeAdoStackRanks({ atlas: "100", borealis: Number.NaN, cirrus: null, delta: Infinity, echo: 0 }),
    { echo: 0 });
  [undefined, null, [], "ranks", 42].forEach((raw) => assert.deepEqual(normalizeAdoStackRanks(raw), {}));
  assert.deepEqual(normalizeView({ adoStackRanks: { atlas: 100, borealis: "x" } }).adoStackRanks,
    { atlas: 100 });
});

test("a stored view naming the removed report view opens on the default", () => {
  // A config written before issue #171 removed FTE-days by tag over time still
  // names it: the report opens on its first view rather than a blank panel, and
  // the other keys keep the values the owner left.
  const folded = normalizeView({
    reportView: "by-tag-over-time",
    reportZoom: "week",
    stackCollapsed: true
  });
  assert.equal(folded.reportView, REPORT_VIEW_DEFAULT);
  assert.equal(folded.reportZoom, "week");
  assert.equal(folded.stackCollapsed, true);
});

test("the two sort lists carry their own key and direction", () => {
  const projects = normalizeSort("projects", { key: "end", direction: ASCENDING });
  assert.deepEqual(projects, { key: "end", direction: ASCENDING });
  const people = normalizeSort("people", { key: "name", direction: DESCENDING });
  assert.deepEqual(people, { key: "name", direction: DESCENDING });
  // An explicit null is the plan-order choice, not a malformed one.
  assert.equal(normalizeSort("people", null), null);
  // A missing or malformed sort falls back to Name ascending.
  assert.deepEqual(normalizeSort("people", undefined), { key: "name", direction: ASCENDING });
  assert.deepEqual(normalizeSort("projects", "name"), { key: "name", direction: ASCENDING });
  assert.deepEqual(normalizeSort("projects", { key: "weight" }), { key: "name", direction: ASCENDING });
});

/* --- one bad key falls back alone ----------------------------------------- */

test("a malformed value falls back for that key and leaves the rest", () => {
  const stored = {
    zoom: "year",
    reportView: "by-chart-type",
    rowHeight: "tall",
    gridSpacing: { day: "wide", week: 30, sprint: null, month: 7 },
    weekends: "yes",
    holidays: "yes",
    milestones: "yes",
    availabilityLines: "yes",
    assignments: "no",
    dividers: 1,
    minimap: "on",
    marker: "yes",
    adoMarks: "yes",
    palette: "neon",
    blockLabel: "title",
    stackCollapsed: "true",
    sort: { projects: { key: "nonsense" }, people: null }
  };
  assert.deepEqual(normalizeView(stored), {
    zoom: "month",
    reportZoom: "month",
    reportView: "by-project",
    reportTagMeasure: "fte",
    reportTagMode: "table",
    reportTagLevel: "projects",
    reportProjectMeasure: "fte",
    reportProjectMode: "table",
    reportPersonMeasure: "fte",
    reportCatalogMode: "tag",
    reportCatalogLevel: "people",
    reportMatrixLevel: "people",
    rowHeight: 48,
    gridSpacing: { day: 44, week: 30, sprint: 8, month: 7 },
    weekends: false,
    holidays: false,
    milestones: false,
    availabilityLines: false,
    assignments: true,
    dividers: true,
    minimap: false,
    marker: true,
    adoMarks: true,
    palette: "paired",
    blockLabel: "both",
    stackCollapsed: false,
    stackValue: "fte",
    sort: {
      projects: { key: "name", direction: "asc" },
      people: null
    },
    adoStackRanks: {}
  });
});

test("a valid key beside a malformed one is kept", () => {
  const view = normalizeView({ zoom: "week", palette: "nope", weekends: true, dividers: "no" });
  assert.equal(view.zoom, "week");
  assert.equal(view.weekends, true);
  assert.equal(view.palette, "paired");
  assert.equal(view.dividers, true);
});

test("a malformed direction reads as the key's own direction, not a lost sort", () => {
  // `free` sorts descending on its first press, `name` ascending.
  assert.deepEqual(normalizeSort("people", { key: "free", direction: "sideways" }),
    { key: "free", direction: DESCENDING });
  assert.deepEqual(normalizeSort("projects", { key: "name", direction: "" }),
    { key: "name", direction: ASCENDING });
  // An unknown key falls back to the default of Name ascending, whatever
  // direction it carries.
  assert.deepEqual(normalizeSort("projects", { key: "weight", direction: ASCENDING }),
    { key: "name", direction: ASCENDING });
});

test("a row height is snapped and clamped, never left off the scale", () => {
  assert.equal(normalizeView({ rowHeight: 50 }).rowHeight, 48);
  assert.equal(normalizeView({ rowHeight: 52 }).rowHeight, 56);
  assert.equal(normalizeView({ rowHeight: 4 }).rowHeight, 32);
  assert.equal(normalizeView({ rowHeight: 400 }).rowHeight, 120);
  assert.equal(normalizeView({ rowHeight: Number.NaN }).rowHeight, 48);
});

test("each zoom keeps its own spacing, a missing or malformed one falling back alone", () => {
  assert.deepEqual(normalizeView({}).gridSpacing, { day: 44, week: 16, sprint: 8, month: 5 });
  // A missing spacing object, and one that only names a single zoom.
  assert.deepEqual(normalizeView({ gridSpacing: null }).gridSpacing,
    { day: 44, week: 16, sprint: 8, month: 5 });
  assert.deepEqual(normalizeView({ gridSpacing: { day: 30 } }).gridSpacing,
    { day: 30, week: 16, sprint: 8, month: 5 });
  // One bad width falls back for its zoom alone; the rest are kept.
  assert.deepEqual(normalizeView({ gridSpacing: { day: 30, week: "wide", sprint: 2, month: 48 } }).gridSpacing,
    { day: 30, week: 16, sprint: 2, month: 48 });
});

test("a spacing is clamped to 2..48 and stepped by one pixel across zooms", () => {
  assert.equal(GRID_SPACING_STEP, 1);
  assert.equal(clampGridSpacing(-10), GRID_SPACING_MIN);
  assert.equal(clampGridSpacing(0), GRID_SPACING_MIN);
  assert.equal(clampGridSpacing(1000), GRID_SPACING_MAX);
  assert.equal(clampGridSpacing(30), 30);
  assert.equal(clampGridSpacing(Number.NaN), null);
  // Every whole pixel is a step, including either side of Month's default.
  assert.equal(stepGridSpacing(5, 1), 6);
  assert.equal(stepGridSpacing(5, -1), 4);
  assert.equal(stepGridSpacing(3, -1), GRID_SPACING_MIN);
  assert.equal(stepGridSpacing(47, 1), GRID_SPACING_MAX);
  assert.equal(stepGridSpacing(2, -1), GRID_SPACING_MIN);
  assert.equal(stepGridSpacing(48, 1), GRID_SPACING_MAX);
  assert.equal(stepGridSpacing("wide", 1), null);
  // Each zoom's default is one pixel from its neighbours.
  for (const zoom of ZOOM_LEVELS) {
    const value = GRID_SPACING_DEFAULTS[zoom];
    assert.ok(value > GRID_SPACING_MIN && value < GRID_SPACING_MAX, zoom);
    assert.equal(stepGridSpacing(value, 1), value + 1, zoom + " wider");
    assert.equal(stepGridSpacing(value, -1), value - 1, zoom + " narrower");
  }
});

test("the milestone rules start off, are restored on load, and Reset view returns them to off", () => {
  // Off on a first run and in any config that never stored it.
  assert.equal(VIEW_DEFAULTS.milestones, false);
  assert.equal(normalizeView({}).milestones, false);
  // Switched on, the stored view brings them back.
  assert.equal(normalizeView({ milestones: true }).milestones, true);
  // Reset view writes the defaults whole, so the toggle comes back off.
  assert.equal(VIEW_DEFAULTS.milestones, false);
  // Only a boolean is a stored value; anything else is the default.
  [1, "yes", null, [], {}].forEach((raw) => {
    assert.equal(normalizeView({ milestones: raw }).milestones, false);
  });
});

test("both sort lists default to Name ascending, with an explicit plan-order choice kept", () => {
  assert.deepEqual(VIEW_DEFAULTS.sort, {
    projects: { key: "name", direction: ASCENDING },
    people: { key: "name", direction: ASCENDING }
  });
  assert.deepEqual(normalizeView({}).sort, VIEW_DEFAULTS.sort);
  // Missing or malformed sort values fall back to Name ascending.
  [undefined, null, "name", [], 42, { projects: { key: "nonsense" }, people: "name" }].forEach((sort) => {
    assert.deepEqual(normalizeView({ sort: sort }).sort, {
      projects: { key: "name", direction: ASCENDING },
      people: { key: "name", direction: ASCENDING }
    }, JSON.stringify(sort));
  });
  // A well-formed sort object with an explicit null keeps the plan's own order.
  const none = normalizeView({ sort: { projects: null, people: null } });
  assert.equal(none.sort.projects, null);
  assert.equal(none.sort.people, null);
  // Reset view carries both defaults.
  assert.deepEqual(normalizeView(VIEW_DEFAULTS).sort, VIEW_DEFAULTS.sort);
});

test("the availability lines start hidden, are restored on load, and Reset view returns them to hidden", () => {
  // Hidden on a first run and in any config that never stored it.
  assert.equal(VIEW_DEFAULTS.availabilityLines, false);
  assert.equal(normalizeView({}).availabilityLines, false);
  // Switched on, the stored view brings them back drawn.
  assert.equal(normalizeView({ availabilityLines: true }).availabilityLines, true);
  // Reset view writes the defaults whole, so the toggle comes back off.
  assert.equal(normalizeView(VIEW_DEFAULTS).availabilityLines, false);
  // Only a boolean is a stored value; anything else is the default.
  [1, 0, "yes", null, [], {}].forEach((raw) => {
    assert.equal(normalizeView({ availabilityLines: raw }).availabilityLines, false);
  });
});

test("the assignment blocks start drawn, are restored on load, and Reset view returns them to drawn", () => {
  // Drawn on a first run and in any config that never stored it: that is how
  // every row opened while the blocks were not a setting.
  assert.equal(VIEW_DEFAULTS.assignments, true);
  assert.equal(normalizeView({}).assignments, true);
  // Switched off, the stored view brings them back hidden.
  assert.equal(normalizeView({ assignments: false }).assignments, false);
  // Reset view writes the defaults whole, so the toggle comes back on.
  assert.equal(normalizeView(VIEW_DEFAULTS).assignments, true);
  // Only a boolean is a stored value; anything else is the default.
  [1, 0, "yes", null, [], {}].forEach((raw) => {
    assert.equal(normalizeView({ assignments: raw }).assignments, true);
  });
});

test("the Marker starts drawn, is restored on load, and Reset view returns it to drawn", () => {
  // Shown on a first run and in any config that never stored it: that is how
  // the grid opened while its visibility was not a setting.
  assert.equal(VIEW_DEFAULTS.marker, true);
  assert.equal(normalizeView({}).marker, true);
  // Switched off, the stored view brings it back hidden.
  assert.equal(normalizeView({ marker: false }).marker, false);
  // Reset view writes the defaults whole, so the toggle comes back on.
  assert.equal(normalizeView(VIEW_DEFAULTS).marker, true);
  // Only a boolean is a stored value; anything else is the default.
  [1, 0, "yes", null, [], {}].forEach((raw) => {
    assert.equal(normalizeView({ marker: raw }).marker, true);
  });
});

test("the ADO marks start drawn, are restored on load, and Reset view returns them to drawn", () => {
  // On by default, so a plan with no links looks exactly as it did.
  assert.equal(VIEW_DEFAULTS.adoMarks, true);
  assert.equal(normalizeView({}).adoMarks, true);
  // Switched off, the stored view brings them back hidden.
  assert.equal(normalizeView({ adoMarks: false }).adoMarks, false);
  // Reset view writes the defaults whole, so the setting comes back on.
  assert.equal(normalizeView(VIEW_DEFAULTS).adoMarks, true);
  assert.equal(VIEW_KEYS.includes("adoMarks"), true);
  // Only a boolean is a stored value; anything else is the default.
  [1, 0, "yes", null, [], {}].forEach((raw) => {
    assert.equal(normalizeView({ adoMarks: raw }).adoMarks, true);
  });
});

test("normalise returns a fresh object every time", () => {
  const a = normalizeView({});
  const b = normalizeView({});
  a.sort.projects = { key: "name", direction: DESCENDING };
  a.gridSpacing.day = 2;
  assert.deepEqual(b.sort.projects, { key: "name", direction: ASCENDING });
  assert.deepEqual(normalizeView({}).sort.people, { key: "name", direction: ASCENDING });
  assert.equal(b.gridSpacing.day, 44);
});
