import test from "node:test";
import assert from "node:assert/strict";
import { seedPlan } from "../lib/plan.mjs";
import { defaultScopes, filterPlan } from "../public/lib/filter.mjs";
import { projectMeasures, sortProjects } from "../public/lib/sort.mjs";
import { visiblePlan } from "../public/lib/visibility.mjs";
import {
  reportBuckets,
  reportContent,
  tagChoices,
  tagKeyedTags,
  tagKeyGroups,
  tagKeyState,
  tagOff,
  tagOffered,
  tagSelection,
  tagSplitRows,
  tagToggled,
  tagsCatalog,
  nextTagOff,
  TAG_CATALOG_LEVELS,
  TAG_SELECTION_BY_TAG_PEOPLE
} from "../public/lib/report-content.mjs";

/*
 * A plan whose arithmetic is easy to check by hand. January 2026 has 22
 * weekdays and no holidays configured, so one full-time Assignment over the
 * month is 22 FTE-days, and Anna's five working days off are five days the
 * report must not count.
 */
function fixture() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: [] },
      { id: "ben", name: "Ben", availability: 50, location: "Berlin", tags: [] }
    ],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: ["api:Solar", "Testing"] },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: ["Absence"] }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] },
      { id: "a2", projectId: "leave", personId: "anna", start: "2026-01-05", end: "2026-01-09", share: 100, tags: [] }
    ]
  };
}

function wholeView(plan) {
  return {
    projects: plan.projects,
    people: plan.people,
    assignments: plan.assignments
  };
}

function report(plan, view, options) {
  return reportContent(view || wholeView(plan), plan, Object.assign({ zoom: "month" }, options));
}

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " != " + b);

// Every row a by-tag view draws, block by block, in the order it draws them:
// the tags the blocks list, with the untagged row as `""`. A block's residual
// row is not a tag, so it is not here.
function drawnTags(model) {
  return model.byTagSplit.blocks.reduce(function (out, block) {
    return out.concat(block.rows.map(function (row) { return row.tag; }));
  }, []);
}

/* --- the buckets ---------------------------------------------------------- */

test("the report's zoom level drives the buckets", () => {
  const plan = { range: { start: "2026-01-01", end: "2026-12-31" } };
  assert.equal(reportBuckets(plan, "month").length, 12);
  assert.equal(reportBuckets(plan, "day").length, 365);
  assert.equal(reportBuckets(plan, "week")[0].start, "2026-01-01");
  // Sprint with no chain falls back on months rather than an empty table.
  assert.equal(reportBuckets(plan, "sprint", []).length, 12);
  assert.equal(reportBuckets(plan, "sprint", [
    { index: 1, name: "Sprint 01", start: "2025-12-29", end: "2026-01-11" },
    { index: 2, name: "Sprint 02", start: "2026-01-12", end: "2026-01-25" }
  ]).map((b) => b.label).join(","), "Sprint 01,Sprint 02");
});

test("the buckets tile the plan period exactly", () => {
  const plan = { range: { start: "2026-01-15", end: "2026-04-02" } };
  ["day", "week", "month"].forEach((zoom) => {
    const buckets = reportBuckets(plan, zoom);
    assert.ok(buckets.length > 0, zoom);
    assert.equal(buckets[0].start, plan.range.start, zoom);
    assert.equal(buckets[buckets.length - 1].end, plan.range.end, zoom);
    for (let i = 1; i < buckets.length; i++) {
      const prev = new Date(buckets[i - 1].end + "T00:00:00Z").getTime() + 86400000;
      assert.equal(new Date(buckets[i].start + "T00:00:00Z").getTime(), prev, zoom + " gap at " + i);
    }
  });
});

/* --- the pivots reconcile with the plan ----------------------------------- */

test("each pivot's totals reconcile with the plan total", () => {
  const plan = fixture();
  const f = report(plan);
  near(f.planTotal, 17);
  near(f.byProject.total.total, 17);
  near(f.byPerson.total.total, 17);
  near(f.byTag.total.total, 17);
  // Every bucket column adds to the same total the Total column carries.
  near(f.byProject.total.cells.reduce((s, v) => s + v, 0), 17);
  near(f.byTag.total.cells.reduce((s, v) => s + v, 0), 17);
  near(f.byPerson.total.cells.reduce((s, v) => s + v, 0), 17);
  // A key's block counts those same days once, so the blocks do not add up; each
  // one closes on the record's own days, and the view's Total row is the plan's.
  assert.deepEqual(f.byTagSplit.blocks.map((b) => b.label), ["api", "No key"]);
  f.byTagSplit.blocks.forEach((block) => near(block.total.total, 17));
});

test("the Of plan column sums to 100% per pivot, and once per key on the tag pivot", () => {
  const plan = fixture();
  const f = report(plan);
  near(f.byProject.rows.reduce((s, r) => s + r.share, 0), 1);
  near(f.byPerson.rows.reduce((s, r) => s + r.share, 0), 1);
  // Each key is a dimension of the plan's own days, so the tag rows' shares add
  // to one per key the view lists: api and No key for this plan.
  near(f.byTag.rows.reduce((s, r) => s + r.share, 0), 2);
  f.byTagSplit.blocks.forEach((block) => {
    near(block.rows.reduce((s, r) => s + r.share, 0), 1);
  });
});

test("each key divides a project's FTE-days across its own tags", () => {
  const plan = fixture();
  const f = report(plan);
  // Solar's two tags are of different dimensions: api:Solar is the api key's
  // only tag and Testing carries no key, so each takes all 17 days rather than
  // half of a pool.
  const solar = f.byTag.rows.find((r) => r.tag === "api:Solar");
  const testing = f.byTag.rows.find((r) => r.tag === "Testing");
  near(solar.total, 17);
  near(testing.total, 17);
  near(solar.cells[0], 17);
  near(testing.cells[0], 17);
});

/*
 * Tag weights: a trailing `:<whole number>` on a typed tag is a weight, and a
 * Project's weights are the shares of its own FTE-days. January's 22 weekdays
 * make the arithmetic checkable by hand, and the rows must still sum to the
 * project's own days and the report's totals still tie.
 */
function weightedFixture(projects) {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: [] }],
    projects: projects,
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] }
    ]
  };
}

test("a weighted key splits a project's FTE-days by its weights, and the rows still tie", () => {
  const plan = weightedFixture([
    { id: "solar", name: "Solar", colour: 0, tags: ["api:EVE:30", "api:HPLS:70"] }
  ]);
  const f = report(plan);
  near(f.planTotal, 22);
  const eve = f.byTag.rows.find((r) => r.tag === "api:EVE");
  const hpls = f.byTag.rows.find((r) => r.tag === "api:HPLS");
  near(eve.total, 22 * 0.3);
  near(hpls.total, 22 * 0.7);
  near(eve.cells[0], 6.6);
  near(hpls.cells[0], 15.4);
  // The rows sum to the project's own days, and every total still ties.
  near(f.byTag.rows.reduce((s, r) => s + r.total, 0), f.byTag.total.total);
  near(f.byTag.total.total, f.planTotal);
  near(f.byTag.rows.reduce((s, r) => s + r.share, 0), 1);
  // One row per identity, not one per stored percentage.
  assert.deepEqual(f.byTag.rows.map((r) => r.tag), ["api:HPLS", "api:EVE"]);
  // Allocation by tag is the same split, read over the plan's own capacity.
  near(f.allocationByTag.blocks.find((b) => b.key === "api").rows
    .find((r) => r.tag === "api:EVE").total, (22 * 0.3) / f.offeredTotal);
});

test("a weighted key and a keyless tag each take the project's own days", () => {
  const plan = weightedFixture([
    { id: "solar", name: "Solar", colour: 0, tags: ["api:EVE:30", "api:HPLS:70", "Testing"] }
  ]);
  const f = report(plan);
  // The api key divides all 22 days 30/70, and the keyless tag is a dimension of
  // its own, so it takes all 22 too rather than a share of one pooled split.
  near(f.byTag.rows.find((r) => r.tag === "api:EVE").total, 6.6);
  near(f.byTag.rows.find((r) => r.tag === "api:HPLS").total, 15.4);
  near(f.byTag.rows.find((r) => r.tag === "Testing").total, 22);
  // Both blocks close on the plan's own days.
  f.byTagSplit.blocks.forEach((block) => near(block.total.total, 22));
});

test("two keys each divide the record's days, so each block closes on the plan's total", () => {
  const plan = weightedFixture([
    { id: "solar", name: "Solar", colour: 0, tags: ["api:EVE:30", "api:HPLS:70", "service:Build:100"] }
  ]);
  const f = report(plan);
  // Each key is a dimension of the whole record: api's weights divide the 22
  // days between its two tags and service's single tag takes them all.
  near(f.byTag.rows.find((r) => r.tag === "api:EVE").total, 6.6);
  near(f.byTag.rows.find((r) => r.tag === "api:HPLS").total, 15.4);
  near(f.byTag.rows.find((r) => r.tag === "service:Build").total, 22);
  f.byTagSplit.blocks.forEach((block) => near(block.total.total, 22));
});

test("a plan's by-tag views name the tag, never the percentage, where a tag groups", () => {
  const plan = weightedFixture([
    { id: "solar", name: "Solar", colour: 0, tags: ["api:EVE:30", "api:HPLS:70"] }
  ]);
  // The chips and the catalogue read the identities the records carry.
  assert.deepEqual(tagChoices(plan, ["projects"]), ["api:EVE", "api:HPLS"]);
  assert.deepEqual(tagKeyGroups(plan, ["projects"]), [{ key: "api", tags: ["api:EVE", "api:HPLS"] }]);
  const f = report(plan);
  assert.deepEqual(f.byTagSplit.blocks.map((b) => b.label), ["api"]);
  assert.deepEqual(f.byTagSplit.blocks[0].rows.map((r) => r.label), ["HPLS", "EVE"]);
  assert.deepEqual(f.catalog.rows.map((r) => r.tag), ["api:EVE", "api:HPLS"]);
  assert.equal(f.catalog.rows.find((r) => r.tag === "api:EVE").projects, 1);
});

/*
 * Where the number is shown: the Tag matrix's People cells, where a Person's
 * weight explains what the rest of their availability is, and nowhere a tag
 * groups.
 */
function personWeightsFixture() {
  const plan = weightedFixture([
    { id: "solar", name: "Solar", colour: 0, tags: ["api:EVE:30", "api:HPLS:70"] }
  ]);
  plan.people = [
    { id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: ["function:Architect:30", "function:Lead:20", "squad:Atlas"] },
    { id: "ben", name: "Ben", availability: 50, location: "Berlin", tags: ["function:Architect:30", "squad:Atlas"] }
  ];
  return plan;
}

test("a Tag matrix People cell shows a weight beside the value, and the foot counts the tag alone", () => {
  const plan = personWeightsFixture();
  const f = report(plan);
  const anna = f.tagMatrix.people.rows.find((r) => r.name === "Anna");
  const ben = f.tagMatrix.people.rows.find((r) => r.name === "Ben");
  const functionColumn = f.tagMatrix.people.columns.findIndex((c) => c.key === "function");
  const squadColumn = f.tagMatrix.people.columns.findIndex((c) => c.key === "squad");
  assert.equal(anna.cells[functionColumn], "Architect (30%), Lead (20%)");
  assert.equal(ben.cells[functionColumn], "Architect (30%)");
  // An unweighted tag of another key reads as itself, with no figure.
  assert.equal(anna.cells[squadColumn], "Atlas");
  // The foot counts carriers of the tag, where no single weight could be read.
  const foot = f.tagMatrix.people.columns[functionColumn].counts.map((c) => c.value + " (" + c.people + ")");
  assert.deepEqual(foot, ["Architect (2)", "Lead (1)"]);
  // A Person's weight weights no figure: the report's split is the Project's.
  near(f.byTag.rows.reduce((s, r) => s + r.total, 0), 22);
});

/* --- what a by-tag row's figure is made of --------------------------------- */

/*
 * A January plan built to read one row's hover text: projects whose api key is
 * weighted at one weight, at two weights, and projects carrying the same tag
 * under an unweighted key, so the row is fed by weights and by even splits at
 * once. Every project is one full day on Anna, so each finds a row.
 */
function weightTitleFixture(projects) {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: [] }],
    projects: projects,
    assignments: projects.map(function (project, i) {
      return {
        id: "a-" + project.id, projectId: project.id, personId: "anna",
        start: "2026-01-" + String(i + 5).padStart(2, "0"),
        end: "2026-01-" + String(i + 5).padStart(2, "0"),
        share: 100, tags: [], note: ""
      };
    })
  };
}

function weighted(plan, tag) {
  return plan.byTag.rows.find(function (row) { return row.tag === tag; });
}

test("a by-tag row's name explains the weights behind its figure", () => {
  // One weighted Project and four even ones: the weight first, the even split
  // last, whole numbers and no percent sign, and 'project' singular once.
  const mixed = report(weightTitleFixture([
    { id: "weighted", name: "Weighted", colour: 0, tags: ["api:Lunar:80", "api:HPLS:20"] },
    { id: "even-1", name: "Even One", colour: 1, tags: ["api:Lunar"] },
    { id: "even-2", name: "Even Two", colour: 2, tags: ["api:Lunar"] },
    { id: "even-3", name: "Even Three", colour: 3, tags: ["api:Lunar"] },
    { id: "even-4", name: "Even Four", colour: 4, tags: ["api:Lunar"] }
  ]));
  assert.equal(weighted(mixed, "api:Lunar").title, "80 on 1 project, even split on 4 projects");
  // A row with one weight only, and the same weight from two Projects grouped
  // into one clause, with several weights in descending order.
  const several = report(weightTitleFixture([
    { id: "a", name: "A", colour: 0, tags: ["api:Lunar:80", "api:HPLS:20"] },
    { id: "b", name: "B", colour: 1, tags: ["api:Lunar:80", "api:HPLS:20"] },
    { id: "c", name: "C", colour: 2, tags: ["api:Lunar:50", "api:HPLS:50"] },
    { id: "even-1", name: "Even One", colour: 3, tags: ["api:Lunar"] }
  ]));
  assert.equal(weighted(several, "api:Lunar").title, "80 on 2 projects, 50 on 1 project, even split on 1 project");
  // Every feeder split evenly is no weight to explain: the row keeps no title.
  const even = report(weightTitleFixture([
    { id: "even-1", name: "Even One", colour: 1, tags: ["api:Lunar"] },
    { id: "even-2", name: "Even Two", colour: 2, tags: ["api:Lunar"] }
  ]));
  assert.equal(weighted(even, "api:Lunar").title, "");
});

test("the count in a row's title is the Projects the pivot summed into it", () => {
  const source = weightTitleFixture([
    { id: "weighted", name: "Weighted", colour: 0, tags: ["api:Lunar:80", "api:HPLS:20"] },
    { id: "even-1", name: "Even One", colour: 1, tags: ["api:Lunar"] },
    { id: "even-2", name: "Even Two", colour: 2, tags: ["api:Lunar"] }
  ]);
  // One tag switched off: the selected tags are the rows, so both measures
  // drop api:HPLS and carry no residual for it.
  source.tagSplit = { off: ["api:HPLS"] };
  const plan = report(source);
  const row = weighted(plan, "api:Lunar");
  assert.equal(row.projects, 3);
  assert.equal(row.title, "80 on 1 project, even split on 2 projects");
  // The two measures draw the same row objects, so the Allocation measure
  // carries the same explanation rather than a second reading of the plan.
  const drawn = plan.byTagSplit.blocks[0].rows.find(function (entry) { return entry.tag === "api:Lunar"; });
  assert.equal(drawn.title, row.title);
  const allocated = plan.allocationByTag.blocks[0].rows.find(function (entry) { return entry.tag === "api:Lunar"; });
  assert.equal(allocated.title, row.title);
  assert.equal(plan.byTagSplit.blocks[0].other, null);
  assert.equal(plan.allocationByTag.blocks[0].other, null);
  assert.deepEqual(plan.allocationByTag.blocks[0].rows.map((r) => r.tag), ["api:Lunar"]);
  assert.equal(weighted(plan, "api:HPLS").title, "20 on 1 project");
});

test("a project's tags print as stored while everything that keys a tag reads the identity", () => {
  const plan = report(weightTitleFixture([
    { id: "weighted", name: "Weighted", colour: 0, tags: ["api:Lunar:80", "api:HPLS:20"] }
  ]));
  const project = plan.byProject.rows[0];
  // The column prints what the record stores, in the order the identities sort.
  assert.deepEqual(project.tagLabels, ["api:HPLS:20", "api:Lunar:80"]);
  // The identities stay beside them, and they are what the pivot, the slots and
  // the by-tag rows read: no stored text becomes a key of its own.
  assert.deepEqual(project.tags, ["api:HPLS", "api:Lunar"]);
  // The pivot's rows are size-ordered, and every one of them is an identity.
  assert.deepEqual(plan.byTag.rows.map((row) => row.tag), ["api:Lunar", "api:HPLS"]);
  assert.equal(plan.byTag.rows.some((row) => row.tag.includes(":80")), false);
  assert.equal(plan.byTagSplit.blocks[0].rows.some((row) => row.tag.includes(":80")), false);
});

/* --- what a foot entry's count is worth ----------------------------------- */

/*
 * A People-only plan for the matrix's foot: one tag carried weighted by one
 * person, one carried weighted by two whose weights add up, one carried
 * weighted by two and plain by one, and one carried by plain carriers only.
 * Availability is left at 100 so the foot's figure is the weights themselves.
 */
function footWeightFixture() {
  return {
    people: [
      { id: "p-60", name: "Sixty", availability: 100, tags: ["function:Solo:60"] },
      { id: "p-40", name: "Forty", availability: 100, tags: ["function:Pair:40", "function:Mixed:40"] },
      { id: "p-20", name: "Twenty", availability: 100, tags: ["function:Pair:20", "function:Mixed:20"] },
      { id: "p-plain", name: "Plain", availability: 100, tags: ["function:Mixed", "function:Plain", "function:Single"] },
      { id: "p-plain2", name: "Plain Two", availability: 100, tags: ["function:Plain"] }
    ],
    projects: [],
    assignments: []
  };
}

function footEntry(report, key, tag) {
  const column = report.tagMatrix.people.columns.find(function (entry) { return entry.key === key; });
  return column.counts.find(function (count) { return count.tag === tag; });
}

test("a foot entry names the capacity behind its count on hover", () => {
  const plan = report(footWeightFixture());
  // One weighted carrier: the count, then its weight at the report's own
  // decimal - 60% of a full-time person is 0.6 FTE.
  assert.equal(footEntry(plan, "function", "function:Solo").title, "1 person, 0.6 FTE");
  // Two weighted carriers, their weights added up: 40 + 20 is 0.6.
  const pair = footEntry(plan, "function", "function:Pair");
  assert.equal(pair.people, 2);
  assert.equal(pair.title, "2 people, 0.6 FTE");
  // A mixed column: the weights that were given, then how many gave none - the
  // plain carrier is still one of the three the count states.
  const mixed = footEntry(plan, "function", "function:Mixed");
  assert.equal(mixed.people, 3);
  assert.equal(mixed.title, "3 people, 0.6 FTE, 1 without a weight");
  // Every carrier plain is a head-count and says so, rather than staying
  // silent beside the entries that speak.
  assert.equal(footEntry(plan, "function", "function:Plain").title, "2 people, no weights");
  // The same third form in the singular.
  assert.equal(footEntry(plan, "function", "function:Single").title, "1 person, no weights");
  // The entry still states the count it always did.
  assert.equal(footEntry(plan, "function", "function:Plain").people, 2);
  assert.equal(footEntry(plan, "function", "function:Plain").value, "Plain");
});

test("the foot's capacity is summed over the carriers its count counts", () => {
  const plan = report(footWeightFixture());
  // The figure and the count describe the same people: the filtered view is
  // the one the foot is built from, so hiding a carrier hides their weight too.
  const view = {
    people: footWeightFixture().people.filter(function (person) { return person.id !== "p-60"; }),
    projects: [],
    assignments: []
  };
  const narrowed = reportContent(view, footWeightFixture(), { zoom: "month" });
  const solo = narrowed.tagMatrix.people.columns.find(function (entry) { return entry.key === "function"; })
    .counts.find(function (count) { return count.tag === "function:Solo"; });
  // Sixty is the only carrier, and the Filter took her out of view: no row and
  // no entry, rather than a figure nobody counted.
  assert.equal(solo, undefined);
  const pair = narrowed.tagMatrix.people.columns.find(function (entry) { return entry.key === "function"; })
    .counts.find(function (count) { return count.tag === "function:Pair"; });
  assert.equal(pair.people, 2);
  assert.equal(pair.title, "2 people, 0.6 FTE");
});

/* --- absences contribute nothing ------------------------------------------ */

test("absences contribute no FTE-days to any pivot or chart", () => {
  const plan = fixture();
  const f = report(plan);
  // The absence Project is no row, and no tag on it becomes one.
  assert.equal(f.byProject.rows.some((r) => r.id === "leave"), false);
  assert.equal(f.allocationByProject.rows.some((r) => r.id === "leave"), false);
  assert.equal(f.byTag.rows.some((r) => r.tag === "Absence" || r.label === "Annual Leave"), false);
  // And no bucket in the chart counts it.
  near(f.planTotal, 17);
  near(f.chart.reduce((s, b) => s + b.alloc, 0), 17);
});

test("a person's offer is read net of their time off", () => {
  const plan = fixture();
  const f = report(plan);
  const anna = f.byPerson.rows.find((r) => r.id === "anna");
  const ben = f.byPerson.rows.find((r) => r.id === "ben");
  near(anna.offered, 17);
  near(ben.offered, 11);
  near(f.offeredTotal, 28);
  near(anna.pct, 17 / 17);
  near(f.byPerson.total.pct, 17 / 28);
});

test("absence arithmetic follows Show archived in the plan the screen receives", () => {
  const plan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: [] }],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: [] },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: [] },
      { id: "old-leave", name: "Sabbatical", colour: 5, absence: true, tags: [], archived: true }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] },
      { id: "a2", projectId: "leave", personId: "anna", start: "2026-01-05", end: "2026-01-09", share: 100, tags: [], archived: true },
      { id: "a3", projectId: "old-leave", personId: "anna", start: "2026-01-12", end: "2026-01-16", share: 100, tags: [] }
    ]
  };
  function screenReport(showArchived) {
    const view = visiblePlan(plan, showArchived);
    const scope = Object.assign({}, plan, view);
    return reportContent(view, scope, { zoom: "month" });
  }
  // January 2026 has 22 weekdays. Show archived off leaves both archived
  // absences out, so Anna offers the whole month.
  const off = screenReport(false);
  near(off.byPerson.rows.find((row) => row.id === "anna").offered, 22);
  near(off.byPerson.rows.find((row) => row.id === "anna").total, 22);
  // Show archived on brings the archived Assignment and the Assignment under
  // the archived Absence Project into the arithmetic: ten working days off.
  const on = screenReport(true);
  near(on.byPerson.rows.find((row) => row.id === "anna").offered, 12);
  near(on.byPerson.rows.find((row) => row.id === "anna").total, 12);
});

test("a part-time person reaches 100% of their own offer at their ceiling", () => {
  const plan = fixture();
  // Ben offers half of full time, so a 50% Assignment fills the offer he makes
  // and no more: the report reads that as the whole of his offer while his
  // of-plan fraction stays his part of the plan.
  plan.assignments.push({
    id: "a3", projectId: "solar", personId: "ben",
    start: "2026-01-01", end: "2026-01-31", share: 50, tags: []
  });
  const f = report(plan);
  const ben = f.byPerson.rows.find((r) => r.id === "ben");
  near(ben.offered, 11);
  near(ben.total, 11);
  near(ben.pct, 1);
  near(ben.share, 11 / 28);
});

/* --- the rail's sort is the report's order -------------------------------- */

test("the pivots keep the order they are handed", () => {
  const plan = fixture();
  const view = wholeView(plan);
  view.projects = [plan.projects[0]];
  const f = reportContent(view, plan, { zoom: "month" });
  assert.deepEqual(f.byProject.rows.map((r) => r.id), ["solar"]);
  const reversed = { projects: plan.projects.slice().reverse(), people: plan.people.slice().reverse(), assignments: plan.assignments };
  const g = reportContent(reversed, plan, { zoom: "month" });
  assert.deepEqual(g.byPerson.rows.map((r) => r.id), ["ben", "anna"]);
});

test("the pivots follow the sort the rail stores", () => {
  const plan = seedPlan();
  const stored = { key: "name", direction: "desc" };
  const ordered = sortProjects(plan.projects, stored, plan);
  const view = {
    projects: ordered,
    people: plan.people,
    assignments: plan.assignments
  };
  const f = reportContent(view, plan, { zoom: "month" });
  assert.deepEqual(f.byProject.rows.map((r) => r.id), ordered.map((p) => p.id));
  // The report has no sort control of its own, so this order is the only one
  // it can show - and it is not the plan's own order by accident.
  assert.notDeepEqual(ordered.map((p) => p.id), plan.projects.map((p) => p.id));
});

/* --- the Filter narrows the report ---------------------------------------- */

test("the report reads the view it is given, so the Filter narrows it", () => {
  const plan = fixture();
  const narrowed = {
    projects: [plan.projects[0]],
    people: [plan.people[0]],
    assignments: [plan.assignments[0]]
  };
  const f = reportContent(narrowed, plan, { zoom: "month" });
  assert.equal(f.byProject.rows.length, 1);
  assert.equal(f.byPerson.rows.length, 1);
  assert.equal(f.byTag.rows.length, 2);
  near(f.planTotal, 17);
  near(f.byProject.rows[0].share, 1);
});

/* --- the figures are the app's own ---------------------------------------- */

test("a project's row total is the measure sort.mjs already computes", () => {
  const plan = seedPlan();
  const measures = projectMeasures(plan);
  const f = report(plan, {
    projects: plan.projects,
    people: plan.people,
    assignments: plan.assignments
  });
  f.byProject.rows.forEach((row) => {
    near(row.total, measures[row.id].fteDays);
  });
});

/* --- a project with no tags still reconciles ------------------------------ */

test("an untagged project still reconciles, under its own row", () => {
  const plan = fixture();
  plan.projects.push({ id: "ops", name: "Ops", colour: 2, tags: [] });
  plan.assignments.push({ id: "a3", projectId: "ops", personId: "ben", start: "2026-01-05", end: "2026-01-09", share: 100, tags: [] });
  const f = report(plan);
  const untagged = f.byTag.rows.find((r) => r.tag === "");
  assert.ok(untagged, "an untagged row is present");
  near(untagged.total, 5);
  near(f.planTotal, 22);
  near(f.byTag.total.total, 22);
});

/* --- a row's tag list is shown alphabetically ----------------------------- */

test("a project's row shows its tags alphabetically, not in the plan's order", () => {
  const plan = fixture();
  plan.projects[0].tags = ["Zebra", "api:Solar", "Testing"];
  const stored = plan.projects[0].tags.slice();
  const f = report(plan);
  const solar = f.byProject.rows.find((r) => r.id === "solar");
  assert.deepEqual(solar.tags, ["api:Solar", "Testing", "Zebra"]);
  // Display only: the plan keeps the order the user typed.
  assert.deepEqual(plan.projects[0].tags, stored);
});

test("the sort is case-insensitive, so a capital does not jump the queue", () => {
  const plan = fixture();
  plan.projects[0].tags = ["testing", "Architect", "api:Solar", "Zebra", "beta"];
  const f = report(plan);
  assert.deepEqual(f.byProject.rows.find((r) => r.id === "solar").tags,
    ["api:Solar", "Architect", "beta", "testing", "Zebra"]);
});

test("a repeated tag still collapses, however it is ordered", () => {
  const plan = fixture();
  plan.projects[0].tags = ["Testing", "api:Solar", "Testing"];
  const f = report(plan);
  assert.deepEqual(f.byProject.rows.find((r) => r.id === "solar").tags, ["api:Solar", "Testing"]);
  assert.equal(f.byTag.rows.length, 2);
});

test("a person's row reads its tags the same way", () => {
  const plan = fixture();
  plan.people[0].tags = ["Zebra", "Architect"];
  const f = report(plan);
  assert.deepEqual(f.byPerson.rows.find((r) => r.id === "anna").tags, ["Architect", "Zebra"]);
});

test("sorting a row's tags changes no figure", () => {
  const plan = fixture();
  const reversed = fixture();
  reversed.projects[0].tags = plan.projects[0].tags.slice().reverse();
  const f = report(plan);
  const g = report(reversed);
  near(g.planTotal, f.planTotal);
  near(g.byProject.rows.find((r) => r.id === "solar").total, 17);
  assert.deepEqual(g.byProject.rows.find((r) => r.id === "solar").cells,
    f.byProject.rows.find((r) => r.id === "solar").cells);
  f.byTag.rows.forEach((row) => {
    const other = g.byTag.rows.find((r) => r.tag === row.tag);
    assert.ok(other, row.tag);
    near(other.total, row.total);
    near(other.share, row.share);
    assert.deepEqual(other.cells, row.cells);
  });
  // The key still divides the same FTE-days the same way.
  near(g.byTag.rows.find((r) => r.tag === "api:Solar").total, 17);
  near(g.byTag.rows.find((r) => r.tag === "Testing").total, 17);
  near(g.byTag.total.total, f.byTag.total.total);
});

test("the by-tag rows keep their own order: the most FTE-days first", () => {
  const plan = fixture();
  plan.projects[0].tags = ["Zebra", "api:Solar", "Testing"];
  plan.projects.push({ id: "ops", name: "Ops", colour: 2, tags: ["Zebra"] });
  plan.assignments.push({ id: "a3", projectId: "ops", personId: "ben", start: "2026-01-05", end: "2026-01-09", share: 100, tags: [] });
  const f = report(plan);
  // The api tag takes all 17 of Solar's days, since it is the api key's only
  // tag; the keyless dimension divides them between Zebra and Testing at 8.5
  // each, and Zebra carries the Ops row's 5 beside that. The figure order, not
  // the alphabetical one.
  assert.deepEqual(f.byTag.rows.map((r) => r.tag), ["api:Solar", "Zebra", "Testing"]);
});

/* --- allocation by person: one denominator, the person's own offer --------- */

/*
 * A plan across two months, so a bucket's share and the period's share can
 * differ. January 2026 has 22 working days and February 20.
 *   - Anna offers a full week: 11 of her 22 January days at 50%, and 5 of her
 *     20 February days at 100%, so her cells are 50% and 25% while her period
 *     figure is 16 over the 42 days she offers - not the 75% the two cells add
 *     to.
 *   - Ben offers half a week and is put on a full Allocation for January, so he
 *     is at 200% of his own offer in that bucket: the over-allocation the
 *     view exists to show. Nothing is allocated to him in February.
 */
function spreadFixture() {
  return {
    range: { start: "2026-01-01", end: "2026-02-28" },
    people: [
      { id: "anna", name: "Anna", availability: 100, tags: ["lead"] },
      { id: "ben", name: "Ben", availability: 50, tags: [] }
    ],
    projects: [{ id: "atlas", name: "Atlas", colour: 0, tags: [] }],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 50, tags: [] },
      { id: "a2", projectId: "atlas", personId: "anna", start: "2026-02-02", end: "2026-02-06", share: 100, tags: [] },
      { id: "a3", projectId: "atlas", personId: "ben", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] }
    ]
  };
}

function spread(plan, options) {
  return report(plan, wholeView(plan), options);
}

test("a person's cell is their FTE-days over what they offer in that bucket", () => {
  const plan = spreadFixture();
  const f = spread(plan);
  const anna = f.byPerson.rows.find((r) => r.id === "anna");
  const ben = f.byPerson.rows.find((r) => r.id === "ben");
  assert.equal(f.buckets.map((b) => b.key).join(","), "2026-01,2026-02");
  // Half a full Allocation over January, then a full one over five February
  // days: the share of what each person offers, read bucket by bucket.
  near(anna.allocCells[0], 0.5);
  near(anna.allocCells[1], 5 / 20);
  // Ben offers half a week, so a full Allocation over January is 200% of him.
  near(ben.allocCells[0], 2);
  near(ben.allocCells[1], 0);
  // Each figure is the by-person row's own FTE-days over its own offer array,
  // not a second computation: the two tables cannot disagree.
  anna.allocCells.forEach((cell, i) => near(cell, anna.cells[i] / anna.offeredCells[i]));
});

test("every cell divides by the offer in the same bucket, and no other figure", () => {
  const plan = spreadFixture();
  const f = spread(plan);
  f.byPerson.rows.forEach((row) => {
    assert.equal(row.allocCells.length, f.buckets.length);
    row.allocCells.forEach((cell, i) => {
      if (row.offeredCells[i] > 0) near(cell, row.cells[i] / row.offeredCells[i]);
      else assert.equal(cell, null, "a bucket with no offer carries no share");
    });
  });
});

test("a bucket a person offers nothing in shows no share rather than Infinity", () => {
  const plan = spreadFixture();
  // At Day zoom a Saturday offers no working day at all, so there is nothing to
  // divide by: the cell is null, which the report draws as its missing figure.
  const f = spread(plan, { zoom: "day" });
  const saturday = f.buckets.findIndex((b) => b.key === "2026-01-03");
  assert.notEqual(saturday, -1, "the fixture has a Saturday in it");
  near(f.byPerson.rows.find((r) => r.id === "anna").offeredCells[saturday], 0);
  const anna = f.byPerson.rows.find((r) => r.id === "anna");
  assert.equal(anna.allocCells[saturday], null);
  // The total row divides by the matching offer, which is also nothing on a
  // Saturday.
  assert.equal(f.byPerson.total.allocCells[saturday], null);
  // And nothing anywhere reads as Infinity or NaN.
  const all = f.byPerson.rows.flatMap((r) => r.allocCells.concat([r.allocTotal]))
    .concat(f.byPerson.total.allocCells, [f.byPerson.total.allocTotal]);
  all.forEach((cell) => assert.ok(cell === null || Number.isFinite(cell), String(cell)));
});

test("a row's Total is the period's share, not the sum of its cells", () => {
  const plan = spreadFixture();
  const f = spread(plan);
  const anna = f.byPerson.rows.find((r) => r.id === "anna");
  // 16 FTE-days over the 42 she offers across both months, not 50% + 25%.
  near(anna.allocTotal, 16 / 42);
  near(anna.allocTotal, anna.pct);
  near(anna.allocTotal, anna.total / anna.offered);
  near(anna.allocCells.reduce((s, v) => s + v, 0), 0.75);
  assert.notEqual(Math.round(anna.allocTotal * 1000), Math.round(anna.allocCells.reduce((s, v) => s + v, 0) * 1000));
});

test("the total row is everything allocated over everything offered", () => {
  const plan = spreadFixture();
  const f = spread(plan);
  const total = f.byPerson.total;
  // January: 33 FTE-days allocated over 33 offered. February: 5 over 30.
  near(total.allocCells[0], 1);
  near(total.allocCells[1], 5 / 30);
  // Over the period that is the by-person total's own figure, not a sum of the
  // two bucket shares.
  near(total.allocTotal, total.pct);
  near(total.allocTotal, f.planTotal / f.offeredTotal);
  // 38 FTE-days allocated over the 63 the two people offer: Anna's 42 and Ben's
  // 21, half a week over the two months' 42 working days.
  near(total.allocTotal, 38 / 63);
  // The rows reconcile with the row they sit under, per bucket and over all.
  f.buckets.forEach((_, i) => {
    const allocated = f.byPerson.rows.reduce((s, r) => s + r.cells[i], 0);
    const offered = f.byPerson.rows.reduce((s, r) => s + r.offeredCells[i], 0);
    near(total.allocCells[i], allocated / offered);
  });
});

test("the view keeps the rail's order and the Filter's narrowing", () => {
  const plan = spreadFixture();
  const view = wholeView(plan);
  view.people = plan.people.slice().reverse();
  const f = spread(plan);
  assert.deepEqual(f.byPerson.rows.map((r) => r.id), ["anna", "ben"]);
  const narrowed = reportContent(view, plan, { zoom: "month" });
  assert.deepEqual(narrowed.byPerson.rows.map((r) => r.id), ["ben", "anna"]);
  // The filtered view still offers what the whole plan says a person offers,
  // because the offer is the Person's own.
  near(narrowed.byPerson.rows[1].allocCells[0], 0.5);
});

/* --- allocation by project: the project matrix over the plan's capacity ---- */

/*
 * The same two months read by project instead of by tag. January offers 33
 * FTE-days and February 30, 63 over the period.
 *   - Atlas carries all of January's 22 FTE-days: two thirds of the capacity
 *     offered that month, and 22 of the plan's 63 over the period.
 *   - Borealis carries February's 20: two thirds of that month and 20 of 63.
 */
test("a project's cell is its FTE-days over the capacity the plan offers in that bucket", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: [] };
  const f = spread(plan);
  assert.equal(f.buckets.map((b) => b.key).join(","), "2026-01,2026-02");
  near(f.offeredTotal, 63);
  assert.deepEqual(f.allocationByProject.rows.map((r) => r.name), ["Atlas", "Borealis"]);
  const atlas = f.allocationByProject.rows[0];
  const borealis = f.allocationByProject.rows[1];
  near(atlas.cells[0], 22 / 33);
  near(atlas.cells[1], 0);
  near(borealis.cells[0], 0);
  near(borealis.cells[1], 20 / 30);
  // The Total column is the period's share - a project's days over everything
  // the plan offers - not the sum of the two cells.
  near(atlas.total, 22 / 63);
  near(borealis.total, 20 / 63);
  // Every figure is the by-project row's own FTE-days over the capacity the
  // people offer in the same bucket, not a second computation.
  f.allocationByProject.rows.forEach((row, i) => {
    const days = f.byProject.rows[i];
    assert.equal(row.cells.length, f.buckets.length);
    row.cells.forEach((cell, b) => near(cell, days.cells[b] / offeredIn(f, b)));
    near(row.total, days.total / f.offeredTotal);
  });
});

test("the project rows add up to the plan's own utilisation, as the chart plots it", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: [] };
  const f = spread(plan);
  const total = f.allocationByProject.total;
  // January: 22 FTE-days over the 33 offered. February: 20 over 30. Over the
  // period, 42 of 63 - the plan's overall utilisation.
  near(total.cells[0], 22 / 33);
  near(total.cells[1], 20 / 30);
  near(total.total, 42 / 63);
  near(total.total, f.planTotal / f.offeredTotal);
  f.buckets.forEach((_, b) => {
    // Percentages of one denominator add, so the rows reconcile with the row
    // they sit under rather than with 100%.
    near(f.allocationByProject.rows.reduce((s, r) => s + r.cells[b], 0), total.cells[b]);
    // And the total row is the figure the allocation chart plots.
    near(total.cells[b], f.chart[b].alloc / f.chart[b].capacity);
  });
  near(f.allocationByProject.rows.reduce((s, r) => s + r.total, 0), total.total);
  // One plan, one utilisation: the person and the tag readings of the same
  // figure, and the by-person total's own percentage, all agree.
  near(total.total, f.byPerson.total.allocTotal);
  near(total.total, f.allocationByTag.total.total);
  near(total.total, f.byPerson.total.pct);
});

test("each project's Allocation row carries the same Of plan share as its FTE-days row", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: [] };
  const f = spread(plan);
  f.allocationByProject.rows.forEach((row, i) => {
    assert.equal(row.share, f.byProject.rows[i].share);
    near(row.share, f.byProject.rows[i].total / f.planTotal);
  });
  near(f.allocationByProject.total.share, 1);
  assert.equal(f.allocationByProject.total.share, 1);
});

test("a project carrying more than the whole plan offers reads over 100%", () => {
  const plan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", availability: 100, tags: [] }],
    projects: [{ id: "atlas", name: "Atlas", colour: 0, tags: [] }],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 150, tags: [] }
    ]
  };
  const f = spread(plan);
  // 33 FTE-days over the 22 the one person offers: the project occupies half
  // again as much as the whole team together, in its cell, its Total and the
  // plan's own utilisation alike. Rare by construction, but carried all the
  // same, so the mark is the view's rule rather than a figure's accident.
  near(f.allocationByProject.rows[0].cells[0], 1.5);
  near(f.allocationByProject.rows[0].total, 1.5);
  near(f.allocationByProject.total.cells[0], 1.5);
  near(f.allocationByProject.total.total, 1.5);
  // Drawn as the whole 150% the app prints, past the 100% mark.
  assert.equal(Math.round(f.allocationByProject.rows[0].cells[0] * 100), 150);
});

test("a bucket the plan offers nothing in shows a project no share", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: [] };
  // At Day zoom a Saturday offers no working day at all, so there is nothing to
  // divide by: every project cell there is null, which the report draws as its
  // missing figure.
  const f = spread(plan, { zoom: "day" });
  const saturday = f.buckets.findIndex((b) => b.key === "2026-01-03");
  assert.notEqual(saturday, -1, "the fixture has a Saturday in it");
  near(offeredIn(f, saturday), 0);
  assert.equal(f.allocationByProject.rows[0].cells[saturday], null);
  assert.equal(f.allocationByProject.total.cells[saturday], null);
  // And nothing anywhere reads as Infinity or NaN.
  const all = f.allocationByProject.rows.flatMap((r) => r.cells.concat([r.total]))
    .concat(f.allocationByProject.total.cells, [f.allocationByProject.total.total]);
  all.forEach((cell) => assert.ok(cell === null || Number.isFinite(cell), String(cell)));
});

test("the project rows keep the rail's order and the Filter's narrowing", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: [] };
  const view = wholeView(plan);
  view.projects = plan.projects.slice().reverse();
  const f = reportContent(view, plan, { zoom: "month" });
  assert.deepEqual(f.allocationByProject.rows.map((r) => r.id), ["borealis", "atlas"]);
  // The Filter hides Borealis: Atlas's own share is unchanged, because the
  // denominator is what the people offer rather than what the rows add up to.
  view.projects = plan.projects.filter((p) => p.id !== "borealis");
  view.assignments = plan.assignments.filter((a) => a.projectId !== "borealis");
  const narrowed = reportContent(view, plan, { zoom: "month" });
  assert.deepEqual(narrowed.allocationByProject.rows.map((r) => r.id), ["atlas"]);
  near(narrowed.allocationByProject.rows[0].cells[0], 22 / 33);
  near(narrowed.allocationByProject.rows[0].cells[1], 0);
  near(narrowed.allocationByProject.total.cells[0], 22 / 33);
  near(narrowed.allocationByProject.total.cells[1], 0);
  near(narrowed.allocationByProject.rows[0].total, narrowed.planTotal / narrowed.offeredTotal);
});

/* --- the By project view's tag filter ------------------------------------- */

test("the By project view filters rows by the shared Project-tag choice", () => {
  const plan = splitFixture();
  // Every offered Project tag selected is no filter at all: all three delivery
  // Projects show, the untagged Ops included, under both measures.
  const all = report(plan);
  assert.deepEqual(all.projectFilter, { active: false, state: "all", offered: 4, selected: 4, matching: 3 });
  assert.deepEqual(all.byProject.rows.map((r) => r.id), ["solar", "terra", "ops"]);
  assert.deepEqual(all.allocationByProject.rows.map((r) => r.id), ["solar", "terra", "ops"]);
  // One selected tag keeps only Projects carrying it; untagged Ops drops out.
  plan.tagSplit = { off: ["api:Terra", "QA", "Testing"] };
  const one = report(plan);
  assert.deepEqual(one.projectFilter, { active: true, state: "filtered", offered: 4, selected: 1, matching: 1 });
  assert.deepEqual(one.byProject.rows.map((r) => r.id), ["solar"]);
  assert.deepEqual(one.allocationByProject.rows.map((r) => r.id), ["solar"]);
  // The unfiltered rows and total stay whole for the command line, which reads
  // every delivery Project whatever the By project tag choice is.
  assert.deepEqual(one.byProject.allRows.map((r) => r.id), ["solar", "terra", "ops"]);
  assert.deepEqual(one.allocationByProject.allRows.map((r) => r.id), ["solar", "terra", "ops"]);
  near(one.allocationByProject.allTotal.total, one.planTotal / one.offeredTotal);
  // A keyed tag and a keyless tag both match by identity: Solar carries
  // api:Solar, Terra carries QA, so both stay and Ops does not.
  plan.tagSplit = { off: ["api:Terra", "Testing"] };
  const two = report(plan);
  assert.deepEqual(two.projectFilter, { active: true, state: "filtered", offered: 4, selected: 2, matching: 2 });
  assert.deepEqual(two.byProject.rows.map((r) => r.id), ["solar", "terra"]);
  assert.deepEqual(two.allocationByProject.rows.map((r) => r.id), ["solar", "terra"]);
});

test("a matching Project stays whole and tag weights never narrow the match", () => {
  const plan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: [] }],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: ["api:EVE:30", "api:HPLS:70"] },
      { id: "terra", name: "Terra", colour: 1, tags: ["api:EVE:10", "QA"] }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] },
      { id: "a2", projectId: "terra", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 50, tags: [] }
    ]
  };
  // Both Projects carry api:EVE, under different weights: both match, each
  // stays its whole self with every day it has.
  plan.tagSplit = { off: ["api:HPLS", "QA"] };
  const both = report(plan);
  assert.deepEqual(both.byProject.rows.map((r) => [r.id, r.total]), [["solar", 22], ["terra", 11]]);
  // Only api:HPLS is selected: Terra's api:EVE is off and it does not match,
  // while Solar keeps all 22 days under api:HPLS rather than 70% of them.
  plan.tagSplit = { off: ["api:EVE", "QA"] };
  const hpls = report(plan);
  assert.deepEqual(hpls.byProject.rows.map((r) => [r.id, r.total]), [["solar", 22]]);
});

test("filtered By project totals keep the whole-plan denominators", () => {
  const plan = splitFixture();
  // api:Solar and QA selected: Solar's 17 days and Terra's 2.5 match; Ops is
  // untagged and drops out. The plan's own 24.5 days stay the Of plan
  // denominator, and the plan's 28 offered FTE-days stay the Allocation one.
  plan.tagSplit = { off: ["api:Terra", "Testing"] };
  const f = report(plan);
  near(f.planTotal, 24.5);
  near(f.offeredTotal, 28);
  assert.deepEqual(f.byProject.rows.map((r) => r.id), ["solar", "terra"]);
  near(f.byProject.total.total, 19.5);
  near(f.byProject.total.cells[0], 19.5);
  near(f.byProject.total.share, 19.5 / 24.5);
  f.byProject.rows.forEach((row) => near(row.share, row.total / f.planTotal));
  near(f.allocationByProject.total.cells[0], 19.5 / 28);
  near(f.allocationByProject.total.total, 19.5 / 28);
  near(f.allocationByProject.total.share, 19.5 / 24.5);
  // The matching rows add to the matching share, not to plan utilisation.
  near(f.allocationByProject.rows.reduce((s, r) => s + r.cells[0], 0), f.allocationByProject.total.cells[0]);
  near(f.allocationByProject.rows.reduce((s, r) => s + r.total, 0), f.allocationByProject.total.total);
  // By tag's plan Total row and denominators are untouched: its blocks list
  // the selected tags alone, each still a share of the whole plan's days.
  near(f.byTag.total.total, f.planTotal);
  near(f.byTagSplit.total.total, f.planTotal);
  near(f.allocationByTag.total.total, f.planTotal / f.offeredTotal);
  f.byTagSplit.blocks.forEach((block) => {
    near(block.total.share, f.planTotal > 0 ? block.total.total / f.planTotal : 0);
  });
});

test("the By project view clears when nothing is ticked or nothing matches", () => {
  const plan = splitFixture();
  // Nothing ticked: no rows and no fake Total, under both measures.
  plan.tagSplit = { off: ["api:Solar", "api:Terra", "QA", "Testing"] };
  const none = report(plan);
  assert.deepEqual(none.projectFilter, { active: true, state: "none-selected", offered: 4, selected: 0, matching: 0 });
  assert.deepEqual(none.byProject.rows, []);
  assert.deepEqual(none.allocationByProject.rows, []);
  assert.equal(none.byProject.total.total, 0);
  assert.equal(none.byProject.total.share, 0);
  assert.equal(none.allocationByProject.total.total, 0);
  assert.equal(none.allocationByProject.total.share, 0);
  // A selected tag whose only Project the report Filter removed is no
  // matches, not a table of nothing.
  plan.tagSplit = { off: ["api:Solar", "Testing", "QA"] };
  const view = wholeView(plan);
  view.projects = plan.projects.filter((p) => p.id !== "terra");
  view.assignments = plan.assignments.filter((a) => a.projectId !== "terra");
  const gone = reportContent(view, plan, { zoom: "month" });
  assert.deepEqual(gone.projectFilter, { active: true, state: "no-matches", offered: 4, selected: 1, matching: 0 });
  assert.deepEqual(gone.byProject.rows, []);
  assert.deepEqual(gone.allocationByProject.rows, []);
});

test("a plan with no Project tags draws every delivery Project untagged", () => {
  const plan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: [] }],
    projects: [{ id: "atlas", name: "Atlas", colour: 0, tags: [] }],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] }
    ]
  };
  const f = report(plan);
  assert.deepEqual(f.projectFilter, { active: false, state: "all", offered: 0, selected: 0, matching: 1 });
  assert.deepEqual(f.byProject.rows.map((r) => r.id), ["atlas"]);
  near(f.byProject.total.total, 22);
  near(f.byProject.total.share, 1);
});

test("the filter still keeps no-capacity buckets and the whole-plan row shares", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: ["QA"] };
  // api:Atlas selected: Atlas matches and Borealis does not. Day zoom keeps a
  // Saturday as a no-capacity dash on both the row and the Total row.
  const f = spread(plan, { zoom: "day" });
  assert.deepEqual(f.byProject.rows.map((r) => r.id), ["atlas"]);
  const saturday = f.buckets.findIndex((b) => b.key === "2026-01-03");
  assert.notEqual(saturday, -1, "the fixture has a Saturday in it");
  assert.equal(f.allocationByProject.rows[0].cells[saturday], null);
  assert.equal(f.allocationByProject.total.cells[saturday], null);
  near(f.byProject.rows[0].share, 22 / f.planTotal);
  near(f.byProject.total.share, 22 / f.planTotal);
  near(f.allocationByProject.total.total, 22 / f.offeredTotal);
  f.allocationByProject.total.cells.concat([f.allocationByProject.total.total]).forEach((cell) => {
    assert.ok(cell === null || Number.isFinite(cell), String(cell));
  });
});

/* --- the tags the by-tag view splits by (issues #168 and #173) ------------ */

/*
 * A plan carrying a taxonomy beside incidental labels: two `api:` values, two
 * untyped tags and one untagged project. The absence Project's own tag sits
 * outside every figure, so it is no row and is not offered either. January 2026
 * has 22 weekdays and Anna's five days off are not working days, so Solar's
 * full-time month is 17 FTE-days, all under api to api:Solar and all under
 * No key to Testing, Terra is Ben's half over five weekdays (2.5 to api:Terra
 * under api and 2.5 to QA under No key), and Ops is an untagged full week (5).
 * The plan's total is 24.5, and a key's block counts those same days once.
 */
function splitFixture() {
  const plan = fixture();
  plan.projects.push(
    { id: "terra", name: "Terra", colour: 1, tags: ["api:Terra", "QA"] },
    { id: "ops", name: "Ops", colour: 2, tags: [] }
  );
  plan.assignments.push(
    { id: "a3", projectId: "terra", personId: "ben", start: "2026-01-05", end: "2026-01-09", share: 50, tags: [] },
    { id: "a4", projectId: "ops", personId: "anna", start: "2026-01-12", end: "2026-01-16", share: 100, tags: [] }
  );
  return plan;
}

test("every tag is listed until the owner leaves one out", () => {
  const plan = splitFixture();
  // No stored choice means nothing is off, so the by-tag views list every
  // Project tag the report can draw a row for - a tag added after the plan was
  // last written included, because the choice records what is off rather than
  // what is on.
  assert.deepEqual(tagSelection(plan), ["api:Solar", "Testing", "api:Terra", "QA"]);
  plan.tagColours = { keys: { projects: "api" }, colours: { "api:Solar": 2 } };
  // One block per key, a block's tags in its own size order: the api block
  // first, the keyless tags under `No key` last with the untagged Project.
  assert.deepEqual(drawnTags(report(plan)), ["api:Solar", "api:Terra", "Testing", "QA", ""]);
  // An empty off list is nothing off, so it hides no row; an empty object is the
  // shape this replaced, which selected nothing and so leaves everything off.
  plan.tagSplit = { off: [] };
  assert.deepEqual(tagSelection(plan), ["api:Solar", "Testing", "api:Terra", "QA"]);
  plan.tagSplit = {};
  assert.deepEqual(tagSelection(plan), []);
  // A tag the plan gains after the choice was written is listed without being
  // ticked again, which is what storing what is off buys.
  delete plan.tagSplit;
  plan.projects[2].tags.push("api:Now");
  assert.equal(tagSelection(plan).includes("api:Now"), true);
  // Leaving one out is the whole of what the stored choice records.
  plan.tagSplit = { off: ["Testing"] };
  assert.deepEqual(tagSelection(plan), ["api:Solar", "api:Terra", "QA", "api:Now"]);
  // And leaving every one out lists nothing: that is what the press means, not
  // a command to fall back to every tag.
  plan.tagSplit = { off: ["api:Solar", "Testing", "api:Terra", "QA", "api:Now"] };
  assert.deepEqual(tagSelection(plan), []);
  assert.equal(report(plan).byTagSplit, null);
});

test("the keys offered are the first row of chips, the keyless tags left to the second", () => {
  const plan = splitFixture();
  const keys = tagKeyGroups(plan);
  assert.deepEqual(keys.map((k) => k.key), ["api"]);
  assert.deepEqual(keys[0].tags, ["api:Solar", "api:Terra"]);
  // A tag belonging to no key is never a key of its own, and the keys' own row
  // carries none of them: Testing and QA are chips in the tag row alone.
  assert.equal(keys.some((k) => k.key === "" || k.key === "No key"), false);
  // The tag row is every tag the view can draw a row for, alphabetical and case
  // insensitive, keyless ones included; the absence Project's own tag is not
  // offered, since no absence contributes a day.
  assert.deepEqual(tagChoices(plan), ["api:Solar", "api:Terra", "QA", "Testing"]);
  // Two keys list alphabetically, case insensitively, each key's tags
  // alphabetical; and a plan whose tags all carry a key offers no other row.
  const both = fixture();
  both.projects = both.projects.filter((p) => !p.absence);
  both.projects[0].tags = ["Web:Site", "api:Terra", "api:Solar"];
  assert.deepEqual(tagKeyGroups(both).map((k) => k.key), ["api", "Web"]);
  assert.deepEqual(tagKeyGroups(both)[1].tags, ["Web:Site"]);
  assert.deepEqual(tagChoices(both), ["api:Solar", "api:Terra", "Web:Site"]);
});

test("a key's chip is derived from its tags: all of them, or not selected", () => {
  const plan = splitFixture();
  const api = tagKeyGroups(plan)[0].tags;
  // Two states and no third: a key holding some of its tags is not selected,
  // so there is no third reading for a chip to draw.
  assert.deepEqual(tagKeyState(api, []), { count: 0, total: 2, all: false });
  assert.deepEqual(tagKeyState(api, ["api:Solar"]), { count: 1, total: 2, all: false });
  // All of them: a selected key. A tag ticked outside the key changes neither.
  assert.deepEqual(tagKeyState(api, ["api:Solar", "api:Terra"]), { count: 2, total: 2, all: true });
  assert.deepEqual(tagKeyState(api, ["api:Solar", "QA"]), { count: 1, total: 2, all: false });
  assert.deepEqual(tagKeyState(api, ["QA", "Testing"]), { count: 0, total: 2, all: false });
  // A key with no tags at all is never selected, so an empty key can never read
  // as a complete one.
  assert.equal(tagKeyState([], []).all, false);
});

test("a press on a partly selected key selects all of it, and on a selected one clears it", () => {
  const plan = splitFixture();
  const api = tagKeyGroups(plan)[0].tags;
  // From nothing: the key's chip ticks its whole set in one step and leaves
  // every tag outside it alone.
  assert.deepEqual(tagToggled([], api), ["api:Solar", "api:Terra"]);
  // From a partly selected key: the press selects every tag of the set - the
  // state the key's own chip is offering - and keeps a tag ticked in the tag row.
  assert.deepEqual(tagToggled(["api:Solar", "QA"], api), ["api:Solar", "QA", "api:Terra"]);
  // From a fully selected key: the press clears every one of its tags and
  // leaves the tag row's own selection standing.
  assert.deepEqual(tagToggled(["api:Solar", "api:Terra", "QA"], api), ["QA"]);
  // A tag's own chip is the same rule over a list of one, so its press never
  // disturbs the rest of the selection.
  assert.deepEqual(tagToggled([], ["QA"]), ["QA"]);
  assert.deepEqual(tagToggled(["api:Solar", "QA"], ["QA"]), ["api:Solar"]);
  assert.deepEqual(tagToggled(["QA"], ["Testing"]), ["QA", "Testing"]);
  // A key's derived state after its own press: full from part, empty from full.
  assert.equal(tagKeyState(api, tagToggled(["api:Solar"], api)).all, true);
  assert.equal(tagKeyState(api, tagToggled(api, api)).count, 0);
});

test("each row's All covers what that row can express, and nothing else", () => {
  const plan = catalogFixture();
  // The Keys row's All is every tag of every key the view offers, gathered from
  // the one function that says what a key is. A tag carrying no key is not a
  // key, so the Keys row neither claims it nor clears it.
  assert.deepEqual(tagKeyedTags(plan, TAG_CATALOG_LEVELS),
    ["function:DevOps", "function:QA", "service:EVE", "skill:Python", "skill:python", "squad:1", "squad:2"]);
  assert.equal(tagKeyedTags(plan, TAG_CATALOG_LEVELS).includes("DevOps"), false);
  // The Tags row's All is every tag the view offers, keyless ones included.
  assert.deepEqual(tagChoices(plan, TAG_CATALOG_LEVELS),
    ["DevOps", "function:DevOps", "function:QA", "service:EVE", "skill:Python", "skill:python", "squad:1", "squad:2"]);
  // A by-tag view offers Project tags alone, so both its Alls are that much
  // narrower: the same rows, told a narrower set of levels.
  assert.deepEqual(tagKeyedTags(plan, ["projects"]), ["service:EVE"]);
  assert.deepEqual(tagChoices(plan, ["projects"]), ["service:EVE"]);
  // An empty offering has nothing for an All to cover, which is why neither row
  // is drawn without chips.
  assert.deepEqual(tagKeyedTags({ people: [], projects: [] }, TAG_CATALOG_LEVELS), []);
});

test("a press on a row's All clears the row, and a second press restores it", () => {
  const plan = catalogFixture();
  const levels = TAG_CATALOG_LEVELS;
  const offered = tagChoices(plan, levels);
  // Pressed with nothing off: every tag the row offers is written off, so the
  // plan stores exactly that set and no second field beside it.
  const off = nextTagOff(plan, levels, tagToggled(tagSelection(plan, levels), offered));
  assert.deepEqual(off.slice().sort(), offered.slice().sort());
  const cleared = Object.assign({}, plan, { tagSplit: { off: off } });
  // Every tag view lists nothing rather than falling back to every tag.
  assert.deepEqual(report(cleared).catalog.rows, []);
  assert.equal(report(cleared).byTagSplit, null);
  // Pressed again with everything off: the whole offering is chosen back, and a
  // choice with nothing off is no stored choice at all.
  const back = nextTagOff(cleared, levels, tagToggled(tagSelection(cleared, levels), offered));
  assert.deepEqual(back, []);
  const restored = Object.assign({}, cleared, { tagSplit: { off: back } });
  assert.equal(drawnTags(report(restored)).length, 1);
  assert.equal(report(restored).catalog.rows.length, offered.length);
});

test("the Keys row's All leaves a tag carrying no key exactly as it is", () => {
  const plan = catalogFixture();
  const levels = TAG_CATALOG_LEVELS;
  const keyed = tagKeyedTags(plan, levels);
  const off = nextTagOff(plan, levels, tagToggled(tagSelection(plan, levels), keyed));
  assert.deepEqual(off.slice().sort(), keyed.slice().sort());
  const keyedOff = Object.assign({}, plan, { tagSplit: { off: off } });
  // The keyless tag is still listed, and only it: every keyed row is out.
  assert.deepEqual(report(keyedOff).catalog.rows.map((r) => r.tag), ["DevOps"]);
  // A partly cleared row reads unpressed - the pressed state is one question
  // asked of the off list - and pressing it turns the whole row back on.
  const partly = Object.assign({}, plan, { tagSplit: { off: ["skill:Python"] } });
  assert.equal(tagKeyState(keyed, tagSelection(partly, levels)).all, false);
  assert.deepEqual(nextTagOff(partly, levels, tagToggled(tagSelection(partly, levels), keyed)), []);
});

test("each row's All writes only the levels its own view offers", () => {
  const plan = catalogFixture();
  const offered = tagChoices(plan, TAG_CATALOG_LEVELS);
  const catalogOff = nextTagOff(plan, TAG_CATALOG_LEVELS, []);
  assert.deepEqual(catalogOff.slice().sort(), offered.slice().sort());
  const allOff = Object.assign({}, plan, { tagSplit: { off: catalogOff } });
  // The by-tag view's All pressed from nothing off turns its own Project tags
  // back on and leaves the catalogue's people and Assignment tags off.
  const byTag = nextTagOff(allOff, ["projects"], tagToggled(tagSelection(allOff, ["projects"]), tagChoices(allOff, ["projects"])));
  assert.deepEqual(byTag.slice().sort(),
    ["DevOps", "function:DevOps", "function:QA", "skill:Python", "skill:python", "squad:1", "squad:2"]);
  // And the other way: the catalogue's All never writes a tag its own levels do
  // not offer, so from a by-tag view's stash of off tags it clears them all.
  const projectsOff = Object.assign({}, plan, { tagSplit: { off: ["service:EVE"] } });
  assert.deepEqual(
    nextTagOff(projectsOff, TAG_CATALOG_LEVELS, tagToggled(tagSelection(projectsOff, TAG_CATALOG_LEVELS), offered)), []);
});

test("the selected tags are the rows, and a block carries no residual", () => {
  const plan = splitFixture();
  plan.tagSplit = { tags: ["api:Solar", "QA"] };
  const f = report(plan);
  const split = f.byTagSplit;
  // One block per key with a selected tag: only the ticked rows, no residual,
  // and each block's subtotal is the sum of those rows alone.
  assert.deepEqual(split.blocks.map((b) => b.label), ["api", "No key"]);
  assert.deepEqual(split.blocks[0].rows.map((r) => r.tag), ["api:Solar"]);
  near(split.blocks[0].rows[0].total, 17);
  assert.equal(split.blocks[0].other, null);
  near(split.blocks[0].total.total, 17);
  // The No key block holds the keyless tag ticked and the untagged Project,
  // with no hidden-tag days in its subtotal.
  assert.deepEqual(split.blocks[1].rows.map((r) => r.tag), ["QA", ""]);
  near(split.blocks[1].rows[0].total, 2.5);
  near(split.blocks[1].rows[1].total, 5);
  assert.equal(split.blocks[1].other, null);
  near(split.blocks[1].total.total, 7.5);
  // The label each row wears is the tag's value alone under its key heading,
  // while a No key row keeps its whole keyless tag and the untagged label.
  assert.deepEqual(split.blocks[0].rows.map((r) => r.label), ["Solar"]);
  assert.deepEqual(split.blocks[1].rows.map((r) => r.label), ["QA", "Untagged"]);
  // The Allocation measure draws the same selected rows and blocks, with no
  // residual for the tags left out.
  assert.deepEqual(f.allocationByTag.blocks.map((b) => b.label), ["api", "No key"]);
  assert.deepEqual(f.allocationByTag.blocks[0].rows.map((r) => r.tag), ["api:Solar"]);
  assert.deepEqual(f.allocationByTag.blocks[1].rows.map((r) => r.tag), ["QA", ""]);
  f.allocationByTag.blocks.forEach((block) => assert.equal(block.other, null));
  near(f.allocationByTag.blocks[0].total.total, 17 / f.offeredTotal);
  near(f.allocationByTag.blocks[1].total.total, 7.5 / f.offeredTotal);
});

test("a block's subtotal closes on its selected rows alone", () => {
  const plan = splitFixture();
  plan.tagSplit = { tags: ["api:Solar", "api:Terra", "QA"] };
  const f = report(plan);
  const split = f.byTagSplit;
  near(f.planTotal, 24.5);
  // The No key block is the keyless tag ticked plus the untagged Project; the
  // left-out keyless Testing takes none of its subtotal.
  near(split.blocks[1].total.total, 7.5);
  near(split.blocks[0].total.total, 19.5);
  split.blocks.forEach((block) => {
    const shown = block.rows.reduce((s, r) => s + r.total, 0);
    near(shown, block.total.total);
  });
  // The Allocation measure closes the same selected rows on the same capacity
  // denominator, with no residual row for the tags left out.
  near(f.allocationByTag.blocks[1].total.total, 7.5 / f.offeredTotal);
  near(f.allocationByTag.blocks[0].total.total, 19.5 / f.offeredTotal);
  // With every tag ticked there is no residual row at all, and the untagged
  // Project is still a row of the No key block.
  plan.tagSplit = { tags: ["api:Solar", "api:Terra", "QA", "Testing"] };
  const whole = report(plan).byTagSplit;
  whole.blocks.forEach((block) => assert.equal(block.other, null));
  assert.deepEqual(drawnTags(report(plan)), ["api:Solar", "api:Terra", "Testing", "QA", ""]);
  // Take the untagged Project away and the No key block is the keyless tags
  // alone.
  plan.projects = plan.projects.filter((p) => p.id !== "ops");
  plan.assignments = plan.assignments.filter((a) => a.projectId !== "ops");
  const without = report(plan).byTagSplit;
  assert.equal(drawnTags(report(plan)).includes(""), false);
  without.blocks.forEach((block) => near(block.total.total, 19.5));
});

test("the FTE-days split lists selected tags only: a key with none selected draws no card", () => {
  const plan = splitFixture();
  // Leave out api:Terra: the api card keeps api:Solar alone and its subtotal
  // shrinks to Solar's 17 days, with no residual row carrying Terra's 2.5.
  plan.tagSplit = { off: ["api:Terra"] };
  const api = report(plan).byTagSplit.blocks.find((b) => b.key === "api");
  assert.deepEqual(api.rows.map((r) => r.tag), ["api:Solar"]);
  near(api.total.total, 17);
  assert.equal(api.other, null);
  // Leave out every api tag: the api card disappears entirely, while No key
  // keeps its selected keyless tags and the untagged Project.
  plan.tagSplit = { off: ["api:Solar", "api:Terra"] };
  const noApi = report(plan).byTagSplit;
  assert.deepEqual(noApi.blocks.map((b) => b.key), [""]);
  assert.deepEqual(noApi.blocks[0].rows.map((r) => r.tag), ["Testing", "QA", ""]);
  near(noApi.blocks[0].total.total, 24.5);
  // Leave out every keyless tag: No key disappears even though the untagged
  // Project still has 5 days; no block and no residual stand in for it.
  plan.tagSplit = { off: ["Testing", "QA"] };
  const keyedOnly = report(plan).byTagSplit;
  assert.deepEqual(keyedOnly.blocks.map((b) => b.key), ["api"]);
  // Tick one keyless tag back: No key returns with the selected keyless tag
  // beside the untagged Project, its subtotal the sum of those shown rows.
  plan.tagSplit = { off: ["Testing"] };
  const withKeyless = report(plan).byTagSplit;
  const noKey = withKeyless.blocks.find((b) => b.key === "");
  assert.deepEqual(noKey.rows.map((r) => r.tag), ["QA", ""]);
  near(noKey.total.total, 7.5);
  assert.equal(noKey.other, null);
  // With nothing ticked at all there is still no split to draw.
  plan.tagSplit = { off: ["api:Solar", "api:Terra", "Testing", "QA"] };
  assert.equal(report(plan).byTagSplit, null);
});

test("both measures drop the tags left out and every key with none selected", () => {
  const plan = splitFixture();
  // A Project carrying a tag and no work is a tag with no days: left out with
  // the rest, it draws no row and no residual.
  plan.projects.push({ id: "idle", name: "Idle", colour: 2, tags: ["api:Terra"] });
  plan.tagSplit = { off: ["api:Terra", "Testing", "QA"] };
  const model = report(plan);
  // Both measures list only the one selected tag, api:Solar, and drop every
  // key without a selected tag.
  const split = model.byTagSplit;
  assert.deepEqual(split.blocks.map((b) => b.key), ["api"]);
  assert.deepEqual(split.blocks[0].rows.map((r) => r.tag), ["api:Solar"]);
  assert.equal(split.blocks[0].other, null);
  near(split.blocks[0].total.total, 17);
  const allocation = model.allocationByTag;
  assert.deepEqual(allocation.blocks.map((b) => b.key), ["api"]);
  assert.deepEqual(allocation.blocks[0].rows.map((r) => r.tag), ["api:Solar"]);
  assert.equal(allocation.blocks[0].other, null);
  near(allocation.blocks[0].total.total, 17 / model.offeredTotal);
});

test("a tag with no days left out draws no row, and no residual stands in for it", () => {
  const plan = splitFixture();
  plan.tagSplit = { off: [] };
  const split = report(plan).byTagSplit;
  split.blocks.forEach((block) => assert.equal(block.other, null));
  // A tag the plan weights to zero is left out of the selected-only split
  // altogether: no row, no residual, no title.
  const zero = weightedFixture([
    { id: "solar", name: "Solar", colour: 0, tags: ["api:EVE:0", "api:HPLS:100"] }
  ]);
  zero.tagSplit = { off: ["api:EVE"] };
  const drawn = report(zero).byTagSplit;
  assert.equal(drawn.blocks[0].other, null);
  assert.deepEqual(drawn.blocks[0].rows.map((r) => r.tag), ["api:HPLS"]);
});

test("the selection's rows and residual reconcile bucket by bucket", () => {
  const plan = splitFixture();
  plan.tagSplit = { tags: ["api:Solar", "QA"] };
  const f = reportContent(wholeView(plan), plan, { zoom: "week" });
  assert.ok(f.buckets.length > 4);
  // Each block's rows and residual add up to that block's own subtotal, bucket
  // by bucket, and the view's Total row is the plan's own days.
  f.byTagSplit.blocks.forEach((block) => {
    const drawn = block.rows.concat(block.other ? [block.other] : []);
    f.buckets.forEach((_, i) => {
      near(drawn.reduce((s, r) => s + r.cells[i], 0), block.total.cells[i]);
    });
    near(drawn.reduce((s, r) => s + r.total, 0), block.total.total);
  });
  f.buckets.forEach((_, i) => near(f.byTagSplit.total.cells[i], f.byTag.total.cells[i]));
  near(f.byTagSplit.total.total, f.planTotal);
  // Row for row, the same tags and the same figures the complete pivot carries.
  f.byTagSplit.blocks.forEach((block) => {
    block.rows.forEach((row) => {
      const whole = f.byTag.rows.find((r) => r.tag === row.tag);
      near(row.total, whole.total);
    });
  });
});

test("a plan carrying the shape this replaced opens with the same tags listed", () => {
  const plan = splitFixture();
  const now = splitFixture();
  now.tagSplit = { off: ["Testing"] };
  // The obsolete shape: a key plus the tags added beside it. Read as the tags it
  // did not select - every Project tag it left out is off - so an old plan opens
  // with the rows it selected before rather than losing them or failing to load.
  plan.tagSplit = { key: "api", tags: ["QA"] };
  assert.deepEqual(tagSelection(plan), ["api:Solar", "api:Terra", "QA"]);
  assert.deepEqual(tagOff(plan), ["Testing"]);
  const f = report(plan);
  const migrated = report(now);
  assert.deepEqual(drawnTags(f), drawnTags(migrated));
  f.byTagSplit.blocks.forEach((block, i) => {
    near(block.total.total, migrated.byTagSplit.blocks[i].total.total);
    near(block.other ? block.other.total : 0,
      migrated.byTagSplit.blocks[i].other ? migrated.byTagSplit.blocks[i].other.total : 0);
  });
  // An old shape naming every Project tag leaves nothing off.
  plan.tagSplit = { tags: ["api:Solar", "Testing", "api:Terra", "QA"] };
  assert.deepEqual(tagOff(plan), []);
  // A key alone stands for its whole set.
  plan.tagSplit = { key: "api" };
  assert.deepEqual(tagSelection(plan), ["api:Solar", "api:Terra"]);
  // A key no project carries stands for the tags added beside it alone, so an
  // old selection never draws a row the plan cannot feed.
  plan.tagSplit = { key: "gone" };
  assert.deepEqual(tagSelection(plan), []);
  assert.equal(report(plan).byTagSplit, null);
  // A malformed one is nothing off, not a plan that will not draw.
  plan.tagSplit = "api";
  assert.deepEqual(tagOff(plan), []);
});

test("a tag the view carries no row for adds nothing to draw", () => {
  const plan = splitFixture();
  // The report's own complete tag list is the one thing a row can come from, so
  // a selection naming a tag no Project under this view carries draws no row
  // and still reconciles: the residual covers it with the rest.
  const rows = report(plan).byTag.rows;
  const split = tagSplitRows(rows, ["api:Solar", "Nowhere"]);
  assert.deepEqual(split.blocks.find((b) => b.key === "api").rows.map((r) => r.tag), ["api:Solar"]);
  assert.equal(split.blocks.some((b) => b.rows.some((r) => r.tag === "Nowhere")), false);
  assert.equal(tagSplitRows(rows, []), null);
});

test("the blocks are one per key, alphabetical with No key last, and each closes on its own days", () => {
  const plan = splitFixture();
  plan.projects.find((p) => p.id === "terra").tags = ["api:Terra", "QA", "beta:Two"];
  const f = report(plan);
  const split = f.byTagSplit;
  assert.deepEqual(split.blocks.map((b) => b.key), ["api", "beta", ""]);
  assert.deepEqual(split.blocks.map((b) => b.label), ["api", "beta", "No key"]);
  // Every block counts its Projects' own days: api divides Solar's and Terra's,
  // beta is Terra's alone, and No key holds Testing, QA and the untagged Ops.
  near(split.blocks[0].total.total, 19.5);
  near(split.blocks[1].total.total, 2.5);
  near(split.blocks[2].total.total, 24.5);
  // The row labels are the tags as they group, never a figure.
  assert.deepEqual(split.blocks[0].rows.map((r) => r.tag), ["api:Solar", "api:Terra"]);
  // And a Project carrying no tag sits in the No key block, after its tags: it
  // takes part in no key's dimension, so no key's block may claim its days.
  assert.deepEqual(split.blocks[2].rows.map((r) => r.tag), ["Testing", "QA", ""]);
  assert.equal(split.blocks[0].rows.some((r) => r.tag === ""), false);
});

test("a keyed block's rows print the value alone, while No key keeps the whole tag", () => {
  const plan = splitFixture();
  const split = report(plan).byTagSplit;
  const api = split.blocks.find((b) => b.key === "api");
  const keyless = split.blocks.find((b) => b.key === "");
  // The heading already names the key, so the row prints its value alone;
  // the tag stays the identity the chips, colours and Filter speak.
  assert.deepEqual(api.rows.map((r) => r.label), ["Solar", "Terra"]);
  assert.deepEqual(api.rows.map((r) => r.tag), ["api:Solar", "api:Terra"]);
  // Keyless tags have no key to take off, and the untagged row keeps its label.
  assert.deepEqual(keyless.rows.map((r) => r.label), ["Testing", "QA", "Untagged"]);
  assert.deepEqual(keyless.rows.map((r) => r.tag), ["Testing", "QA", ""]);
  // Both measures drop the unselected tag's row and carry no residual for it.
  plan.tagSplit = { off: ["api:Terra"] };
  const model = report(plan);
  const folded = model.byTagSplit.blocks.find((b) => b.key === "api");
  assert.equal(folded.other, null);
  assert.deepEqual(folded.rows.map((r) => r.tag), ["api:Solar"]);
  const allocated = model.allocationByTag.blocks.find((b) => b.key === "api");
  assert.equal(allocated.other, null);
  assert.deepEqual(allocated.rows.map((r) => r.tag), ["api:Solar"]);
  assert.deepEqual(allocated.rows.map((r) => r.label), ["Solar"]);
});

/* --- allocation by tag: the same rows over the plan's whole capacity ------ */

/*
 * Two months, so a bucket's share and the period's share can differ. January
 * 2026 has 22 working days and February 20, and Anna offers a full week while
 * Ben offers half of one: the plan offers 33 FTE-days in January and 30 in
 * February, 63 over the period - the denominator every tag row divides by.
 *   - Atlas carries api:Atlas and QA, and Anna is on it at a full Allocation for
 *     January: 22 FTE-days, all of them to api:Atlas under the api key and all of
 *     them to QA under the No key keyless dimension.
 *   - Borealis carries QA alone, and Ben is on it at a full Allocation for
 *     February's 20 working days: 20 FTE-days, all of them to QA.
 * The plan's total is 42, api:Atlas is the one ticked tag, and QA is the No key
 * block's residual.
 */
function tagCapacityFixture() {
  return {
    range: { start: "2026-01-01", end: "2026-02-28" },
    people: [
      { id: "anna", name: "Anna", availability: 100, tags: [] },
      { id: "ben", name: "Ben", availability: 50, tags: [] }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: ["api:Atlas", "QA"] },
      { id: "borealis", name: "Borealis", colour: 1, tags: ["QA"] }
    ],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] },
      { id: "a2", projectId: "borealis", personId: "ben", start: "2026-02-02", end: "2026-02-27", share: 100, tags: [] }
    ],
    tagSplit: { tags: ["api:Atlas"] }
  };
}

// The capacity the plan offers in one bucket, read from the people's own offers
// rather than from the view being tested.
function offeredIn(f, i) {
  return f.byPerson.rows.reduce((s, r) => s + r.offeredCells[i], 0);
}

test("a tag's cell is its FTE-days over the capacity the plan offers in that bucket", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: [] };
  const f = report(plan);
  assert.equal(f.buckets.map((b) => b.key).join(","), "2026-01,2026-02");
  near(f.offeredTotal, 63);
  assert.deepEqual(f.allocationByTag.blocks.map((b) => b.label), ["api", "No key"]);
  const atlas = f.allocationByTag.blocks[0].rows[0];
  assert.equal(atlas.tag, "api:Atlas");
  // All 22 of Atlas's January days, the api key's only tag, and nothing in
  // February.
  near(atlas.cells[0], 22 / 33);
  near(atlas.cells[1], 0);
  // The Total column is the period's share - 22 over the 63 the plan offers - not
  // the sum of the two cells.
  near(atlas.total, 22 / 63);
  // The No key dimension's selected keyless tag carries its own 22 January days
  // and all 20 of February's; no residual stands in for the unselected tags.
  const noKey = f.allocationByTag.blocks[1];
  assert.equal(noKey.other, null);
  assert.deepEqual(noKey.rows.map((r) => r.tag), ["QA"]);
  const qa = noKey.rows[0];
  near(qa.cells[0], 22 / 33);
  near(qa.cells[1], 20 / 30);
  near(qa.total, 42 / 63);
  // Every figure is the FTE-days measure's own row over the capacity in the same
  // bucket, not a second computation: the two measures of a tag cannot disagree.
  const days = f.byTagSplit.blocks[0].rows.find((r) => r.tag === "api:Atlas");
  atlas.cells.forEach((cell, i) => near(cell, days.cells[i] / offeredIn(f, i)));
  near(atlas.total, days.total / f.offeredTotal);
});

test("each key's block adds up to its own share of the plan's utilisation", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: [] };
  const f = report(plan);
  const split = f.allocationByTag;
  // January: 22 FTE-days of 33 offered. February: 20 of 30. Over the period: 42
  // of 63 - the plan's own utilisation, the figure the allocation chart plots.
  near(split.total.cells[0], 22 / 33);
  near(split.total.cells[1], 20 / 30);
  near(split.total.total, 42 / 63);
  near(split.total.total, f.planTotal / f.offeredTotal);
  near(split.total.total, f.byPerson.total.allocTotal);
  f.buckets.forEach((_, i) => near(split.total.cells[i], f.chart[i].alloc / f.chart[i].capacity));
  // A key's subtotal is that dimension's share, so its selected rows add up to
  // it bucket by bucket rather than to 100%.
  split.blocks.forEach((block) => {
    const drawn = block.rows;
    f.buckets.forEach((_, i) => {
      near(drawn.reduce((s, r) => s + r.cells[i], 0), block.total.cells[i]);
    });
    near(drawn.reduce((s, r) => s + r.total, 0), block.total.total);
    const days = f.byTagSplit.blocks.find((b) => b.key === block.key);
    near(block.total.total, days.total.total / f.offeredTotal);
  });
  assert.deepEqual(f.byTagSplit.blocks.map((b) => b.label), ["api", "No key"]);
  // The api block is Atlas's own days; the No key block is the selected
  // keyless tag's days, both read over the same capacity.
  near(split.blocks[0].total.total, 22 / f.offeredTotal);
  near(split.blocks[1].total.total, 42 / f.offeredTotal);
});

test("a tag carrying more than the whole team reads over 100%", () => {
  const plan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", availability: 100, tags: [] }],
    projects: [{ id: "atlas", name: "Atlas", colour: 0, tags: ["QA"] }],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 150, tags: [] }
    ],
    tagSplit: { tags: ["QA"] }
  };
  const f = report(plan);
  // 33 FTE-days over the 22 the one person offers: the tag occupies half again
  // as much as the whole team together, in its cell, its subtotal and the plan's
  // own utilisation alike. QA carries no key, so it is the No key block's row.
  const qa = f.allocationByTag.blocks[0].rows[0];
  assert.equal(f.allocationByTag.blocks[0].key, "");
  near(qa.cells[0], 1.5);
  near(qa.total, 1.5);
  near(f.allocationByTag.blocks[0].total.cells[0], 1.5);
  near(f.allocationByTag.total.cells[0], 1.5);
  near(f.allocationByTag.total.total, 1.5);
  // Drawn as the whole 150% the app prints, past the 100% mark.
  assert.equal(Math.round(qa.cells[0] * 100), 150);
});

test("a bucket the plan offers nothing in shows no share rather than Infinity", () => {
  const plan = tagCapacityFixture();
  // At Day zoom a Saturday offers no working day at all, so there is nothing to
  // divide by: every tag cell there is null, which the report draws as its
  // missing figure.
  plan.tagSplit = { off: [] };
  const f = report(plan, wholeView(plan), { zoom: "day" });
  const saturday = f.buckets.findIndex((b) => b.key === "2026-01-03");
  assert.notEqual(saturday, -1, "the fixture has a Saturday in it");
  near(offeredIn(f, saturday), 0);
  assert.equal(f.allocationByTag.blocks[0].rows[0].cells[saturday], null);
  assert.equal(f.allocationByTag.blocks[1].rows[0].cells[saturday], null);
  assert.equal(f.allocationByTag.blocks[1].total.cells[saturday], null);
  assert.equal(f.allocationByTag.total.cells[saturday], null);
  // And nothing anywhere reads as Infinity or NaN.
  const all = f.allocationByTag.blocks.reduce(function (out, block) {
    block.rows.forEach((r) => out.push(r.cells.concat([r.total])));
    out.push(block.total.cells.concat([block.total.total]));
    return out;
  }, []).concat([f.allocationByTag.total.cells, [f.allocationByTag.total.total]])
    .reduce((s, v) => s.concat(v), []);
  all.forEach((cell) => assert.ok(cell === null || Number.isFinite(cell), String(cell)));
});

test("one stored choice draws both measures' rows, and nothing listed draws neither", () => {
  const plan = tagCapacityFixture();
  const f = report(plan);
  // With only api:Atlas selected, both measures list its block alone and draw
  // no residual for the unselected keyless QA tag.
  assert.deepEqual(f.byTagSplit.blocks.map((b) => b.label), ["api"]);
  assert.deepEqual(f.allocationByTag.blocks.map((b) => b.label), ["api"]);
  assert.deepEqual(
    f.allocationByTag.blocks[0].rows.map((r) => r.tag),
    f.byTagSplit.blocks[0].rows.map((r) => r.tag));
  assert.equal(f.allocationByTag.blocks[0].other, null);
  assert.equal(f.byTagSplit.blocks[0].other, null);
  // Selecting the keyless tag too adds the same No key block to both.
  plan.tagSplit = { off: [] };
  const whole = report(plan);
  assert.deepEqual(whole.byTagSplit.blocks.map((b) => b.label), ["api", "No key"]);
  assert.deepEqual(whole.allocationByTag.blocks.map((b) => b.label), ["api", "No key"]);
  // The same plan with every Project tag left out: no split, and no shares to
  // read off it.
  plan.tagSplit = { off: ["api:Atlas", "QA"] };
  assert.equal(report(plan).allocationByTag, null);
  assert.equal(report(plan).byTagSplit, null);
});

test("the allocation-by-tag rows respect the Filter and still reconcile", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: [] };
  const view = wholeView(plan);
  // The Filter hides Borealis and its February work: Atlas's tag is the same
  // figure against the same capacity, since the offer is the Person's own.
  view.projects = plan.projects.filter((p) => p.id !== "borealis");
  view.assignments = plan.assignments.filter((a) => a.projectId !== "borealis");
  const narrowed = reportContent(view, plan, { zoom: "month" });
  near(narrowed.allocationByTag.blocks[0].rows[0].cells[0], 22 / 33);
  near(narrowed.allocationByTag.blocks[0].rows[0].cells[1], 0);
  // Atlas's keyless QA is the No key block's selected row, and each block adds
  // up to its own selected rows in every bucket.
  assert.deepEqual(narrowed.allocationByTag.blocks[1].rows.map((r) => r.tag), ["QA"]);
  assert.equal(narrowed.allocationByTag.blocks[1].other, null);
  near(narrowed.allocationByTag.blocks[1].rows[0].cells[0], 22 / 33);
  near(narrowed.allocationByTag.blocks[0].total.cells[0], 22 / 33);
  near(narrowed.allocationByTag.blocks[1].total.cells[1], 0);
  near(narrowed.allocationByTag.total.cells[0], 22 / 33);
  near(narrowed.allocationByTag.total.cells[1], 0);
  near(narrowed.planTotal / narrowed.offeredTotal, narrowed.allocationByTag.total.total);
});

test("the Allocation measure carries each row's plan share beside its capacity share", () => {
  const plan = tagCapacityFixture();
  plan.tagSplit = { off: [] };
  const f = report(plan);
  // Every row and subtotal carries the same share of the plan's total FTE-days
  // that the FTE-days measure prints in its Of plan column.
  f.allocationByTag.blocks.forEach((block) => {
    const days = f.byTagSplit.blocks.find((b) => b.key === block.key);
    near(block.total.share, days.total.share);
    near(block.total.share, days.total.total / f.planTotal);
    block.rows.forEach((row, i) => {
      const day = days.rows[i];
      assert.equal(row.tag, day.tag);
      near(row.share, day.share);
      near(row.share, day.total / f.planTotal);
    });
  });
  near(f.allocationByTag.total.share, 1);
  // The selected tags alone set a subtotal's plan share, in both measures.
  plan.tagSplit = { off: ["QA"] };
  const narrowed = report(plan);
  const api = narrowed.allocationByTag.blocks.find((b) => b.key === "api");
  near(api.total.share, 22 / narrowed.planTotal);
  near(api.rows[0].share, 22 / narrowed.planTotal);
  near(api.total.share, narrowed.byTagSplit.blocks.find((b) => b.key === "api").total.share);
});

/* --- the levels a tag view reads, and the one shared choice --------------- */

test("a tag view reads the levels it is told to, and offers only those tags", () => {
  const plan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "anna", name: "Anna", tags: ["skill:Python", "squad:1", "function:QA"] },
      { id: "ben", name: "Ben", tags: ["skill:Python", "squad:2"] }
    ],
    projects: [{ id: "solar", name: "Solar", tags: ["service:EVE"] }],
    assignments: [{ id: "a1", personId: "anna", projectId: "solar", tags: ["api:Atlas"] }]
  };
  // The catalogue's own offering is all three levels, keys and tags alike, in
  // the plan's own order: Projects first, then People, then Assignments.
  assert.deepEqual(tagOffered(plan, TAG_CATALOG_LEVELS),
    ["service:EVE", "skill:Python", "squad:1", "function:QA", "squad:2", "api:Atlas"]);
  assert.deepEqual(tagKeyGroups(plan, TAG_CATALOG_LEVELS).map((g) => g.key),
    ["api", "function", "service", "skill", "squad"]);
  // The by-tag views keep offering Project tags alone, because a people or
  // assignment tag carries no FTE-days and so has no row to become.
  assert.deepEqual(tagOffered(plan), ["service:EVE"]);
  assert.deepEqual(tagKeyGroups(plan).map((g) => g.key), ["service"]);
  assert.deepEqual(tagChoices(plan), ["service:EVE"]);
});

test("one stored choice, and each view writes only the part it offers", () => {
  const plan = {
    people: [{ id: "anna", tags: ["skill:Python"] }],
    projects: [{ id: "solar", tags: ["service:EVE"] }],
    assignments: []
  };
  // The catalogue lists everything, so leaving the people tag out stores it.
  const catalogOff = nextTagOff(plan, TAG_CATALOG_LEVELS, ["service:EVE"]);
  assert.deepEqual(catalogOff, ["skill:Python"]);
  // The by-tag views offer the Project tags alone. Their tick keeps the
  // catalogue's own untick and replaces only the part they can offer.
  const plan2 = Object.assign({}, plan, { tagSplit: { off: catalogOff } });
  assert.deepEqual(nextTagOff(plan2, ["projects"], []), ["skill:Python", "service:EVE"]);
  assert.deepEqual(nextTagOff(plan2, ["projects"], ["service:EVE"]), ["skill:Python"]);
  // An untick at a level a view does not read leaves that view identical.
  const before = report(plan2);
  const after = Object.assign({}, plan2, { tagSplit: { off: ["skill:Python"] } });
  assert.deepEqual(drawnTags(report(after)), drawnTags(before));
});

test("the chips narrow the rows, while a listed tag's counts stay true", () => {
  const plan = catalogFixture();
  plan.tagSplit = { off: ["squad:2"] };
  const f = report(plan);
  assert.deepEqual(f.catalog.rows.map((r) => r.tag), [
    "DevOps", "function:DevOps", "function:QA", "service:EVE", "skill:Python", "skill:python",
    "squad:1"
  ]);
  // Leaving out squad:2 removes its row and changes no other row's figures.
  const squadOne = f.catalog.rows.find((r) => r.tag === "squad:1");
  assert.equal(squadOne.people, 3);
});

/* --- the Tag catalog ----------------------------------------------------- */

/*
 * A plan tagged to the owner's own scheme: `skill:`, `function:` and `squad:`
 * on People, `service:` on Projects, plus one unkeyed tag and a case variant.
 *   - Anna: skill:Python, function:DevOps, squad:1
 *   - Ben: skill:Python, function:QA, squad:1
 *   - Cleo: skill:python, function:QA, squad:1, squad:2, "DevOps"
 *   - Solar: service:EVE, QA-adjacent none
 *   - Terra: service:EVE
 * Assignments: Anna carries squad:1 on one, Ben carries squad:2 on one.
 */
function catalogFixture() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "anna", name: "Anna", availability: 100, tags: ["skill:Python", "function:DevOps", "squad:1"] },
      { id: "ben", name: "Ben", availability: 100, tags: ["skill:Python", "function:QA", "squad:1"] },
      { id: "cleo", name: "Cleo", availability: 100, tags: ["skill:python", "function:QA", "squad:1", "squad:2", "DevOps"] }
    ],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: ["service:EVE"] },
      { id: "terra", name: "Terra", colour: 1, tags: ["service:EVE"] },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: ["Absence"] }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: ["squad:1"] },
      { id: "a2", projectId: "terra", personId: "ben", start: "2026-01-01", end: "2026-01-31", share: 100, tags: ["squad:2"] },
      { id: "a3", projectId: "leave", personId: "cleo", start: "2026-01-05", end: "2026-01-09", share: 100, tags: ["Absence"] }
    ]
  };
}

test("the catalogue counts each exact tag at each level, and dashes the absent ones", () => {
  const plan = catalogFixture();
  const f = report(plan);
  assert.deepEqual(f.catalog.rows, [
    { tag: "DevOps", key: "", people: 1, projects: 0, assignments: 0 },
    { tag: "function:DevOps", key: "function", people: 1, projects: 0, assignments: 0 },
    { tag: "function:QA", key: "function", people: 2, projects: 0, assignments: 0 },
    { tag: "service:EVE", key: "service", people: 0, projects: 2, assignments: 0 },
    { tag: "skill:Python", key: "skill", people: 2, projects: 0, assignments: 0 },
    { tag: "skill:python", key: "skill", people: 1, projects: 0, assignments: 0 },
    { tag: "squad:1", key: "squad", people: 3, projects: 0, assignments: 1 },
    { tag: "squad:2", key: "squad", people: 1, projects: 0, assignments: 1 }
  ]);
  // The absence Project's tags are no row of their own, and the tags its
  // Assignments carry are not counted: no absence contributes a record.
  assert.equal(f.catalog.rows.some((r) => r.tag === "Absence"), false);
});

test("the catalogue is one flat alphabetical list, so a keyless tag falls by its letter", () => {
  const plan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", tags: ["Zebra", "api:Solar", "beta:Two", "middle"] }],
    projects: [],
    assignments: []
  };
  assert.deepEqual(report(plan).catalog.rows.map((r) => r.tag),
    ["api:Solar", "beta:Two", "middle", "Zebra"]);
});

test("the catalogue's Total row counts rows and tagged records, and matches the rows", () => {
  const plan = catalogFixture();
  const f = report(plan);
  const total = f.catalog.total;
  assert.equal(total.tags, f.catalog.rows.length);
  ["people", "projects", "assignments"].forEach((level) => {
    const summed = f.catalog.rows.reduce((s, r) => s + r[level], 0);
    assert.equal(total[level], summed, level);
  });
  assert.deepEqual(total, { tags: 8, people: 11, projects: 2, assignments: 2 });
});

test("a tag carried by an archived record follows Show archived, through the same rule", () => {
  const plan = catalogFixture();
  // Cleo carries skill:python and squad:2 alone, so both tags live or die with
  // her record. The catalogue is handed the plan the app is handed and applies
  // no rule of its own.
  plan.people[2].archived = true;
  const catalogOf = (visible) => reportContent(visible, visible, { zoom: "month" }).catalog;
  const row = (catalog, tag) => catalog.rows.find((r) => r.tag === tag);
  const shown = catalogOf(visiblePlan(plan, true));
  const hidden = catalogOf(visiblePlan(plan, false));
  assert.equal(row(shown, "skill:python").people, 1);
  assert.equal(row(hidden, "skill:python"), undefined);
  // squad:2 stays listed while hidden, because a live Assignment still carries
  // it: the record count moves, the row does not disappear.
  assert.equal(row(shown, "squad:2").people, 1);
  assert.deepEqual(row(hidden, "squad:2"),
    { tag: "squad:2", key: "squad", people: 0, projects: 0, assignments: 1 });
  assert.equal(row(hidden, "squad:1").people, 2);
  assert.equal(row(shown, "squad:1").people, 3);
});

/*
 * The catalogue's rows come from the plan while its counts come off the view,
 * so the Filter once moved the numbers and left every row behind. It is held to
 * the by-tag views' rule instead: a tag no record in the view carries is no row.
 */

function filteredCatalog(plan, query) {
  const view = filterPlan(plan, query, defaultScopes());
  return { view: view, catalog: reportContent(view, plan, { zoom: "month" }).catalog };
}

const tagOf = (catalog, tag) => catalog.rows.find((r) => r.tag === tag);

test("a Filter matching one person lists only the tags that person's records carry", () => {
  const plan = catalogFixture();
  const { view, catalog } = filteredCatalog(plan, "anna");
  assert.deepEqual(view.people.map((p) => p.id), ["anna"]);
  // Anna's own three tags, Solar's because one of her Assignments sits on it,
  // and that Assignment's own squad:1.
  assert.deepEqual(catalog.rows.map((r) => r.tag),
    ["function:DevOps", "service:EVE", "skill:Python", "squad:1"]);
  // Everything the plan still offers and this view does not list is carried by
  // the records the Filter removed alone.
  const listed = new Set(catalog.rows.map((r) => r.tag));
  assert.deepEqual(tagSelection(plan, TAG_CATALOG_LEVELS).filter((tag) => !listed.has(tag)),
    ["function:QA", "skill:python", "squad:2", "DevOps"]);
});

test("the two tag views list the same tags under the same Filter", () => {
  const catalogFixturePlan = catalogFixture();
  ["anna", "terra", ""].forEach((query) => {
    const view = filterPlan(catalogFixturePlan, query, defaultScopes());
    const f = reportContent(view, catalogFixturePlan, { zoom: "month" });
    // A Project tag the view carries is a row in both views; a tag no record in
    // the view carries is in neither. The by-tag views offer Project tags, so
    // that is the level the two can be read against one another.
    const sorted = (tags) => tags.slice().sort();
    // The untagged row is no tag of the catalogue, so the tags the blocks list
    // are what the two views can be read against one another.
    assert.deepEqual(sorted(drawnTags(f).filter((tag) => tag !== "")),
      sorted(f.catalog.rows.filter((r) => r.projects > 0).map((r) => r.tag)), query);
  });
});

test("a tag carried only by a project the Filter removed has no row, though its chip stays", () => {
  const plan = catalogFixture();
  plan.projects.push({ id: "warehouse", name: "Warehouse", colour: 2, tags: ["service:Luna"] });
  assert.deepEqual(tagOf(report(plan).catalog, "service:Luna"),
    { tag: "service:Luna", key: "service", people: 0, projects: 1, assignments: 0 });
  // Anna's Filter carries Solar alone, and Warehouse is the one Project carrying
  // service:Luna, so the tag is out of view and draws no row.
  assert.equal(tagOf(filteredCatalog(plan, "anna").catalog, "service:Luna"), undefined);
  // The plan still offers it, so its chip is still there to be ticked.
  assert.ok(tagSelection(plan, TAG_CATALOG_LEVELS).includes("service:Luna"));
});

test("a tag carried at one level alone still has its row, with the levels it misses dashed", () => {
  const plan = catalogFixture();
  // Anna's own tag, and nobody else's: one record carries it and the catalogue
  // has two dashes to draw beside it - not a reason to drop the row.
  assert.deepEqual(tagOf(filteredCatalog(plan, "anna").catalog, "function:DevOps"),
    { tag: "function:DevOps", key: "function", people: 1, projects: 0, assignments: 0 });
  // The same rule one level down: Ben's Assignment on Terra carries squad:2
  // alone once Cleo, the only Person carrying it, is filtered out.
  assert.deepEqual(tagOf(filteredCatalog(plan, "terra").catalog, "squad:2"),
    { tag: "squad:2", key: "squad", people: 0, projects: 0, assignments: 1 });
});

test("the catalogue's Total row counts the rows the Filter left", () => {
  const plan = catalogFixture();
  const total = filteredCatalog(plan, "anna").catalog.total;
  const rows = filteredCatalog(plan, "anna").catalog.rows;
  assert.equal(total.tags, rows.length);
  ["people", "projects", "assignments"].forEach((level) => {
    assert.equal(total[level], rows.reduce((s, r) => s + r[level], 0), level);
  });
  assert.deepEqual(total, { tags: 4, people: 3, projects: 1, assignments: 1 });
});

test("with no Filter the catalogue still lists every tag the plan offers", () => {
  const plan = catalogFixture();
  const rows = report(plan).catalog.rows;
  const sorted = (tags) => tags.slice().sort();
  assert.deepEqual(sorted(rows.map((r) => r.tag)), sorted(tagSelection(plan, TAG_CATALOG_LEVELS)));
  // Including the tags only the records nobody edited yet carry.
  assert.ok(rows.some((r) => r.tag === "DevOps"));
});

test("the catalogue draws no bucket columns and no period changes its figures", () => {
  const plan = catalogFixture();
  const month = reportContent(wholeView(plan), plan, { zoom: "month" });
  const day = reportContent(wholeView(plan), plan, { zoom: "day" });
  const week = reportContent(wholeView(plan), plan, { zoom: "week" });
  assert.deepEqual(day.catalog, month.catalog);
  assert.deepEqual(week.catalog, month.catalog);
  // A row is counts, and nothing shaped like a time series: no cells, no share,
  // no total of FTE-days.
  month.catalog.rows.forEach((row) => {
    assert.deepEqual(Object.keys(row).sort(), ["assignments", "key", "people", "projects", "tag"]);
  });
});

/* --- the Tag catalog's By record mode ------------------------------------ */

function recordFixture() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "beta", name: "beta", availability: 100, tags: [] },
      { id: "alpha", name: "Alpha", availability: 100, tags: ["skill:Frontend:60", "api:Identity:60"] },
      { id: "old", name: "Old Person", availability: 100, archived: true, tags: ["api:Old"] }
    ],
    projects: [
      { id: "p-beta", name: "beta", colour: 0, tags: [] },
      { id: "p-alpha", name: "Alpha", colour: 1, tags: ["api:Identity:60"] },
      { id: "p-leave", name: "Leave", colour: 4, absence: true, tags: ["Absence"] },
      { id: "p-old", name: "Old Project", colour: 2, archived: true, tags: ["api:Old"] }
    ],
    assignments: [
      { id: "a-second", projectId: "p-beta", personId: "beta", name: "Second", start: "2026-01-01", end: "2026-01-31", share: 100, tags: ["skill:Frontend:60"] },
      { id: "a-first", projectId: "p-alpha", personId: "alpha", name: "", start: "2026-01-01", end: "2026-01-31", share: 100, tags: ["api:Identity:60"] },
      { id: "a-leave", projectId: "p-leave", personId: "beta", name: "Leave work", start: "2026-01-05", end: "2026-01-09", share: 100, tags: ["Absence"] },
      { id: "a-old", projectId: "p-old", personId: "old", name: "Old work", start: "2026-01-01", end: "2026-01-31", share: 100, tags: ["api:Old"] }
    ]
  };
}

function recordCatalog(plan, view, options) {
  return reportContent(view || visiblePlan(plan, false), plan, Object.assign({ zoom: "month" }, options)).catalog;
}

test("the catalogue's By record lists the view's records with stored tags and weights", () => {
  const plan = recordFixture();
  const catalog = recordCatalog(plan);
  // People and Projects are alphabetical by name, case-insensitively; the
  // untagged record stays a row with no tags.
  assert.deepEqual(catalog.records.people.map((r) => r.name), ["Alpha", "beta"]);
  assert.deepEqual(catalog.records.people[0].tags, ["api:Identity", "skill:Frontend"]);
  assert.deepEqual(catalog.records.people[0].tagLabels, ["api:Identity:60", "skill:Frontend:60"]);
  assert.deepEqual(catalog.records.people[1].tags, []);
  assert.deepEqual(catalog.records.people[1].tagLabels, []);
  assert.deepEqual(catalog.records.projects.map((r) => r.name), ["Alpha", "beta"]);
  assert.deepEqual(catalog.records.projects[0].tagLabels, ["api:Identity:60"]);
  assert.deepEqual(catalog.records.projects[1].tags, []);
  // Assignments keep the view's order and carry their Person and Project for
  // context, with an unnamed Assignment kept empty for the view to word.
  assert.deepEqual(catalog.records.assignments.map((r) => r.name), ["Second", ""]);
  assert.deepEqual(catalog.records.assignments.map((r) => r.person), ["beta", "Alpha"]);
  assert.deepEqual(catalog.records.assignments.map((r) => r.project), ["beta", "Alpha"]);
  assert.deepEqual(catalog.records.assignments[0].tagLabels, ["skill:Frontend:60"]);
  assert.deepEqual(catalog.records.filter, { active: false, state: "all", offered: 3, selected: 3 });
  // The absence Project and its Assignment are never records, with no tag of
  // their own slipping into the counts either.
  assert.equal(catalog.records.projects.some((r) => r.name === "Leave"), false);
  assert.equal(catalog.records.assignments.some((r) => r.name === "Leave work"), false);
});

test("the catalogue's By record allow-list keeps whole records and all their tags", () => {
  const plan = recordFixture();
  plan.tagSplit = { off: ["skill:Frontend", "api:Old"] };
  const catalog = recordCatalog(plan);
  assert.equal(catalog.records.filter.active, true);
  assert.equal(catalog.records.filter.state, "filtered");
  assert.deepEqual(catalog.records.people.map((r) => r.name), ["Alpha"]);
  assert.deepEqual(catalog.records.projects.map((r) => r.name), ["Alpha"]);
  assert.deepEqual(catalog.records.assignments.map((r) => r.name), [""]);
  // The matching record still lists every tag it carries, not only the one
  // that matched.
  assert.deepEqual(catalog.records.people[0].tagLabels, ["api:Identity:60", "skill:Frontend:60"]);
  // With every offered tag selected the filter is inactive, untagged records
  // included.
  plan.tagSplit = { off: [] };
  const allOn = recordCatalog(plan);
  assert.equal(allOn.records.filter.state, "all");
  assert.deepEqual(allOn.records.people.map((r) => r.name), ["Alpha", "beta"]);
  assert.deepEqual(allOn.records.projects.map((r) => r.name), ["Alpha", "beta"]);
  assert.equal(allOn.records.assignments.length, 2);
});

test("the catalogue's By record says nothing selected and no matches clearly", () => {
  const plan = recordFixture();
  plan.tagSplit = { off: ["api:Identity", "api:Old", "skill:Frontend"] };
  const cleared = recordCatalog(plan);
  assert.equal(cleared.records.filter.state, "none-selected");
  assert.deepEqual(cleared.records.people, []);
  assert.deepEqual(cleared.records.projects, []);
  assert.deepEqual(cleared.records.assignments, []);
  // A selection whose tags no record the Filter leaves carries has no matches.
  plan.tagSplit = { off: ["skill:Frontend", "api:Old"] };
  const view = visiblePlan(plan, false);
  const filtered = recordCatalog(plan, {
    people: view.people.filter((p) => p.id === "beta"),
    projects: view.projects.filter((p) => p.id === "p-beta"),
    assignments: view.assignments.filter((a) => a.personId === "beta")
  });
  assert.equal(filtered.records.filter.state, "no-matches");
  assert.deepEqual(filtered.records.people, []);
  assert.deepEqual(filtered.records.projects, []);
  assert.deepEqual(filtered.records.assignments, []);
});

test("the catalogue's By record follows the Filter and Show archived, never absences", () => {
  const plan = recordFixture();
  // Show archived off leaves archived records out of all three tables.
  const hidden = recordCatalog(plan, visiblePlan(plan, false));
  assert.equal(hidden.records.people.some((r) => r.name === "Old Person"), false);
  assert.equal(hidden.records.projects.some((r) => r.name === "Old Project"), false);
  assert.equal(hidden.records.assignments.some((r) => r.name === "Old work"), false);
  // Show archived on brings them back, still without the absence records.
  const shown = recordCatalog(plan, visiblePlan(plan, true));
  assert.equal(shown.records.people.some((r) => r.name === "Old Person"), true);
  assert.equal(shown.records.projects.some((r) => r.name === "Old Project"), true);
  assert.equal(shown.records.assignments.some((r) => r.name === "Old work"), true);
  assert.equal(shown.records.projects.some((r) => r.name === "Leave"), false);
  assert.equal(shown.records.assignments.some((r) => r.name === "Leave work"), false);
  // The Filter narrows the records exactly as it narrows the view.
  const view = filterPlan(plan, "Alpha", defaultScopes());
  const filtered = recordCatalog(plan, view);
  assert.deepEqual(filtered.records.people.map((r) => r.name), ["Alpha"]);
  assert.deepEqual(filtered.records.projects.map((r) => r.name), ["Alpha"]);
  assert.deepEqual(filtered.records.assignments.map((r) => r.name), [""]);
});

test("the catalogue's By record filter follows the active level's own selection", () => {
  const plan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "anna", name: "Anna", availability: 100, tags: ["team:Core"] },
      { id: "ben", name: "Ben", availability: 100, tags: ["team:Ops"] }
    ],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: ["service:EVE"] },
      { id: "terra", name: "Terra", colour: 1, tags: [] }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", name: "Build", start: "2026-01-01", end: "2026-01-31", share: 100, tags: ["skill:Backend"] },
      { id: "a2", projectId: "terra", personId: "ben", name: "Plan", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] }
    ]
  };
  const recordsOf = (catalogLevel) => reportContent(
    { people: plan.people, projects: plan.projects, assignments: plan.assignments },
    plan,
    { zoom: "month", catalogLevel }
  ).catalog.records;

  // Default People and every level's own selection: all tags on leaves every
  // level unfiltered, untagged records included.
  const all = recordsOf(undefined);
  assert.equal(all.level, "people");
  assert.deepEqual(all.filter, { active: false, state: "all", offered: 2, selected: 2 });
  assert.deepEqual(all.people.map((r) => r.name), ["Anna", "Ben"]);
  assert.deepEqual(all.projects.map((r) => r.name), ["Solar", "Terra"]);
  assert.deepEqual(all.assignments.map((r) => r.name), ["Build", "Plan"]);

  // Switching a People tag off narrows People to the Person carrying the
  // remaining tag, while Project and Assignment records keep their own choices.
  plan.tagSplit = { off: ["team:Core"] };
  const people = recordsOf("people");
  assert.deepEqual(people.filter, { active: true, state: "filtered", offered: 2, selected: 1 });
  assert.deepEqual(people.people.map((r) => r.name), ["Ben"]);
  assert.deepEqual(people.projects.map((r) => r.name), ["Solar", "Terra"]);
  assert.deepEqual(people.assignments.map((r) => r.name), ["Build", "Plan"]);
  // The Project and Assignment levels read their own selection as unfiltered.
  const projects = recordsOf("projects");
  assert.deepEqual(projects.filter, { active: false, state: "all", offered: 1, selected: 1 });
  assert.deepEqual(projects.projects.map((r) => r.name), ["Solar", "Terra"]);
  const assignments = recordsOf("assignments");
  assert.deepEqual(assignments.filter, { active: false, state: "all", offered: 1, selected: 1 });
  assert.deepEqual(assignments.assignments.map((r) => r.name), ["Build", "Plan"]);

  // A Project tag off filters only the Project level and keeps the People off
  // entry standing, so People still shows Ben alone.
  const nextOff = nextTagOff(plan, ["projects"], []);
  assert.deepEqual(nextOff, ["team:Core", "service:EVE"]);
  plan.tagSplit = { off: nextOff };
  const projectsOff = recordsOf("projects");
  assert.equal(projectsOff.filter.state, "none-selected");
  assert.deepEqual(projectsOff.projects, []);
  assert.deepEqual(projectsOff.people.map((r) => r.name), ["Ben"]);
  assert.deepEqual(projectsOff.assignments.map((r) => r.name), ["Build", "Plan"]);

  // An Assignment tag off filters only the Assignment level.
  plan.tagSplit = { off: ["skill:Backend"] };
  const assignmentsOff = recordsOf("assignments");
  assert.equal(assignmentsOff.filter.state, "none-selected");
  assert.deepEqual(assignmentsOff.assignments, []);
  assert.deepEqual(assignmentsOff.people.map((r) => r.name), ["Anna", "Ben"]);
  assert.deepEqual(assignmentsOff.projects.map((r) => r.name), ["Solar", "Terra"]);
});

test("the catalogue's counts keep all three levels whatever the active record level is", () => {
  const plan = catalogFixture();
  const rowsOf = (catalogLevel) => reportContent(wholeView(plan), plan, { zoom: "month", catalogLevel }).catalog.rows;
  assert.deepEqual(rowsOf("projects"), rowsOf(undefined));
  assert.deepEqual(rowsOf("assignments"), rowsOf("people"));
  assert.ok(rowsOf("projects").some((r) => r.people > 0));
  assert.ok(rowsOf("projects").some((r) => r.projects > 0));
});

/* --- the Tag matrix's People level ---------------------------------------- */

/*
 * The matrix reads the People of the view and their own tags. The catalogue's
 * own plan is the fixture, with a fourth Person carrying nothing at all: Anna,
 * Ben and Cleo carry `skill:`, `function:` and `squad:` values, Cleo one
 * keyless tag, and Dana no tag - the widest gap the view exists to show. The
 * Assignments carry tags too, which are no column here: a Person does not carry
 * their Assignment's tags.
 */
function coveragePlan() {
  const plan = catalogFixture();
  plan.people.push({ id: "dana", name: "Dana", availability: 100, tags: [] });
  return plan;
}

const coverageOf = (plan) => report(plan).tagMatrix.people;
const columnOf = (matrix, key) => matrix.columns.find((c) => c.key === key);
const coverageRow = (matrix, id) => matrix.rows.find((r) => r.id === id);

test("the matrix's columns are the keys in use, alphabetical, with No key last", () => {
  const matrix = coverageOf(coveragePlan());
  assert.deepEqual(matrix.columns.map((c) => c.label), ["function", "skill", "squad", "No key"]);
  assert.deepEqual(matrix.columns.map((c) => c.key), ["function", "skill", "squad", ""]);
  // Alphabetical whatever order the People store their tags in: nothing is
  // declared, so the columns are read off what is in use.
  const shuffled = coveragePlan();
  shuffled.people[0].tags = ["squad:1", "DevOps", "skill:Python", "function:DevOps"];
  assert.deepEqual(coverageOf(shuffled).columns.map((c) => c.label),
    ["function", "skill", "squad", "No key"]);
  // A Person's Assignment tags are no key of this matrix's: `service:` is a
  // Project tag and `squad:` on an Assignment is not the Person's own.
  shuffled.assignments[0].tags = ["service:Luna"];
  assert.equal(columnOf(coverageOf(shuffled), "service"), undefined);
});

test("the No key column is there for a keyless tag and gone when nobody carries one", () => {
  const plan = coveragePlan();
  const withKeyless = coverageOf(plan);
  assert.deepEqual(columnOf(withKeyless, "").tags, ["DevOps"]);
  // Cleo is the only Person carrying one; strip it and the column goes with it.
  plan.people[2].tags = plan.people[2].tags.filter((tag) => tag !== "DevOps");
  const without = coverageOf(plan);
  assert.deepEqual(without.columns.map((c) => c.label), ["function", "skill", "squad"]);
  assert.equal(coverageRow(without, "cleo").cells.length, 3);
});

test("a cell holds the person's values for one key, and is empty where it carries none", () => {
  const matrix = coverageOf(coveragePlan());
  // The value under the key rather than the whole tag, and several values in
  // one cell when the Person carries them.
  assert.deepEqual(coverageRow(matrix, "cleo").cells, ["QA", "python", "1, 2", "DevOps"]);
  assert.deepEqual(coverageRow(matrix, "anna").cells, ["DevOps", "Python", "1", ""]);
  // A Person carrying no tag at all is still a row, and every cell of it is the
  // empty one the view draws as a dash.
  assert.deepEqual(coverageRow(matrix, "dana").cells, ["", "", "", ""]);
});

test("the matrix's rows are the view's people, alphabetical by name", () => {
  const plan = coveragePlan();
  plan.people.push({ id: "zoe", name: "Zoe", availability: 100, tags: ["squad:2"] });
  const matrix = coverageOf(plan);
  assert.deepEqual(matrix.rows.map((r) => r.name), ["Anna", "Ben", "Cleo", "Dana", "Zoe"]);
  assert.equal(matrix.count, 5);
  // The row carries the Person's own listed tags, which is what the name cell's
  // own colour mark reads.
  assert.deepEqual(coverageRow(matrix, "cleo").tags,
    ["DevOps", "function:QA", "skill:python", "squad:1", "squad:2"]);
});

test("each column's foot lists the tags a shown person carries, with the people carrying none last", () => {
  const matrix = coverageOf(coveragePlan());
  const pairs = (key) => columnOf(matrix, key).counts.map((c) => [c.value, c.people]);
  assert.deepEqual(pairs("squad"), [["1", 3], ["2", 1]]);
  assert.equal(columnOf(matrix, "squad").none, 1);
  // A case variant is its own count, as it is its own row in the catalogue.
  assert.deepEqual(pairs("skill"), [["Python", 2], ["python", 1]]);
  assert.equal(columnOf(matrix, "skill").none, 1);
  // The keyless column counts the same way and dashes nobody.
  assert.deepEqual(pairs(""), [["DevOps", 1]]);
  assert.equal(columnOf(matrix, "").none, 3);
  // Every listed tag has a carrier in the unfiltered view, so every one of them
  // is in its key's foot, and every count is a count of somebody.
  matrix.columns.forEach((column) => {
    assert.deepEqual(column.counts.map((c) => c.tag), column.tags, column.label);
    column.counts.forEach((count) => assert.ok(count.people > 0, count.tag));
  });
  // A Person carries a value of the key or carries nothing under it, so a
  // column's counts and its "none" add up to the rows - unless somebody carries
  // two values under the one key, as Cleo does under `squad`, and counts in
  // each.
  assert.equal(columnOf(matrix, "function").counts.reduce((s, c) => s + c.people, 0) +
    columnOf(matrix, "function").none, matrix.count);
  assert.equal(columnOf(matrix, "squad").counts.reduce((s, c) => s + c.people, 0) +
    columnOf(matrix, "squad").none, matrix.count + 1);
});

test("the heading's tag count is the number of tags the feet list", () => {
  // The two figures are read off one list, so they agree on the whole plan and
  // on any Filter of it, whatever the columns have lost.
  const plan = coveragePlan();
  const tagged = (matrix) => matrix.columns.reduce((s, c) => s + c.counts.length, 0);
  const cases = [coverageOf(plan),
    reportContent(filterPlan(plan, "cleo", defaultScopes()), plan, { zoom: "month" }).tagMatrix.people,
    reportContent(filterPlan(plan, "ben", defaultScopes()), plan, { zoom: "month" }).tagMatrix.people,
    reportContent(filterPlan(plan, "nobody", defaultScopes()), plan, { zoom: "month" }).tagMatrix.people];
  cases.forEach((matrix) => assert.equal(matrix.tags, tagged(matrix)));
});

test("the matrix counts the people it draws and the tags it shows", () => {
  const matrix = coverageOf(coveragePlan());
  assert.equal(matrix.count, 4);
  // The eight tags listed, less the Project-only one nobody's Person carries:
  // two `function:` values, two `skill:`, two `squad:` and one keyless.
  assert.equal(matrix.tags, 7);
});

test("an unticked tag leaves the cells and the counts, and an unticked key its column", () => {
  const plan = coveragePlan();
  const off = (tags) => Object.assign({}, plan, { tagSplit: { off: tags } });
  // One value of `squad` left out: the cells, the counts and the People
  // carrying it all lose it, and the column stays.
  const one = coverageOf(off(["squad:2"]));
  assert.deepEqual(columnOf(one, "squad").tags, ["squad:1"]);
  assert.deepEqual(columnOf(one, "squad").counts.map((c) => [c.value, c.people]), [["1", 3]]);
  assert.deepEqual(coverageRow(one, "cleo").cells, ["QA", "python", "1", "DevOps"]);
  assert.equal(columnOf(one, "squad").none, 1);
  // Every tag of a key left out: the column and its foot are gone together.
  const whole = coverageOf(off(["squad:1", "squad:2"]));
  assert.equal(columnOf(whole, "squad"), undefined);
  assert.deepEqual(whole.columns.map((c) => c.label), ["function", "skill", "No key"]);
  assert.deepEqual(coverageRow(whole, "anna").cells, ["DevOps", "Python", ""]);
  // The heading's own figure follows: two squad values are shown no longer.
  assert.equal(one.tags, 6);
  assert.equal(whole.tags, 5);
});

test("nothing listed leaves no column at all, and the People are still the rows", () => {
  const plan = coveragePlan();
  const allOff = Object.assign({}, plan, { tagSplit: { off: tagChoices(plan, ["people"]) } });
  const matrix = coverageOf(allOff);
  assert.deepEqual(matrix.columns, []);
  assert.equal(matrix.tags, 0);
  // The view hides its tags, not its subjects: the rows are still there for the
  // view to say nothing is selected above.
  assert.equal(matrix.count, 4);
});

test("the Filter narrows the Person rows, and a key's foot to the tags they carry", () => {
  const plan = coveragePlan();
  const view = filterPlan(plan, "cleo", defaultScopes());
  const matrix = reportContent(view, plan, { zoom: "month" }).tagMatrix.people;
  assert.deepEqual(matrix.rows.map((r) => r.id), ["cleo"]);
  assert.equal(matrix.count, 1);
  // The columns are what the plan's People carry, so a row the Filter removed
  // takes no column with it: removing a Person is no reason to stop asking.
  assert.deepEqual(matrix.columns.map((c) => c.label), ["function", "skill", "squad", "No key"]);
  // The counts follow the rows, and a tag the one person left does not carry is
  // no entry of the foot rather than a zero in it: `skill:Python` is nowhere in
  // Cleo's row, so it is nowhere in `skill`'s foot.
  assert.deepEqual(columnOf(matrix, "skill").counts.map((c) => [c.value, c.people]),
    [["python", 1]]);
  assert.deepEqual(columnOf(matrix, "squad").counts.map((c) => [c.value, c.people]),
    [["1", 1], ["2", 1]]);
  // She carries something under every key, so no foot ends in `none`.
  matrix.columns.forEach((column) => assert.equal(column.none, 0, column.label));
  assert.deepEqual(coverageRow(matrix, "cleo").cells, ["QA", "python", "1, 2", "DevOps"]);
  // A tag the view carries nowhere is in no cell, so the heading counts what is
  // shown: Cleo's own five, which is exactly what the four feet list.
  assert.equal(matrix.tags, 5);
});

test("a key a shown person carries nothing under still ends in none", () => {
  const plan = coveragePlan();
  // Ben carries no keyless tag, so the `No key` column has nothing to count but
  // the person carrying none of its tags - and keeps its foot for that alone.
  const view = filterPlan(plan, "ben", defaultScopes());
  const matrix = reportContent(view, plan, { zoom: "month" }).tagMatrix.people;
  assert.deepEqual(matrix.rows.map((r) => r.id), ["ben"]);
  assert.deepEqual(columnOf(matrix, "").counts, []);
  assert.equal(columnOf(matrix, "").none, 1);
  // A key he does carry under has its own tag and no `none` at all.
  assert.deepEqual(columnOf(matrix, "skill").counts.map((c) => [c.value, c.people]),
    [["Python", 1]]);
  assert.equal(columnOf(matrix, "skill").none, 0);
  // The heading counts the tags the feet list, and the empty column lists none.
  assert.equal(matrix.tags, 3);
});

test("a Person archived follows Show archived, through the same rule", () => {
  const plan = coveragePlan();
  // Cleo carries the keyless tag and one squad value alone, so both go with her
  // record; Ben's `function:QA` stays offered and carried.
  plan.people[2].archived = true;
  const matrixOf = (visible) => reportContent(visible, visible, { zoom: "month" }).tagMatrix.people;
  const shown = matrixOf(visiblePlan(plan, true));
  const hidden = matrixOf(visiblePlan(plan, false));
  assert.equal(shown.count, 4);
  assert.equal(hidden.count, 3);
  assert.equal(hidden.rows.some((r) => r.id === "cleo"), false);
  // A key only her tags carried is no column, and the `No key` column goes with
  // the one keyless tag the visible plan no longer carries.
  assert.deepEqual(hidden.columns.map((c) => c.label), ["function", "skill", "squad"]);
  assert.deepEqual(columnOf(hidden, "function").counts.map((c) => [c.value, c.people]),
    [["DevOps", 1], ["QA", 1]]);
  assert.deepEqual(columnOf(hidden, "squad").counts.map((c) => [c.value, c.people]), [["1", 2]]);
  // Shown is the whole plan: the same columns the unfiltered matrix has.
  assert.deepEqual(shown.columns.map((c) => c.label), ["function", "skill", "squad", "No key"]);
});

test("no zoom and no period changes the matrix at any level", () => {
  const plan = matrixFixture();
  const month = reportContent(wholeView(plan), plan, { zoom: "month" });
  const day = reportContent(wholeView(plan), plan, { zoom: "day" });
  const week = reportContent(wholeView(plan), plan, { zoom: "week" });
  assert.deepEqual(day.tagMatrix, month.tagMatrix);
  assert.deepEqual(week.tagMatrix, month.tagMatrix);
  // Nothing in it is shaped like a time series: no cells, no share, no total.
  month.tagMatrix.people.rows.forEach((row) => {
    assert.deepEqual(Object.keys(row).sort(), ["cells", "id", "name", "tags"]);
  });
  month.tagMatrix.projects.rows.forEach((row) => {
    assert.deepEqual(Object.keys(row).sort(), ["cells", "colour", "id", "name", "tags"]);
  });
  month.tagMatrix.assignments.rows.forEach((row) => {
    assert.deepEqual(Object.keys(row).sort(), ["cells", "id", "name", "person", "project", "tags"]);
  });
});

/* --- the Tag matrix's Projects and Assignments levels --------------------- */

function matrixFixture() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "anna", name: "Anna", availability: 100, tags: [] },
      { id: "ben", name: "Ben", availability: 100, tags: [] }
    ],
    projects: [
      { id: "zeta", name: "Zeta", colour: 2, tags: ["billing:Retainer:40", "billing:Build:60", "Review"] },
      { id: "alpha", name: "Alpha", colour: 0, tags: ["billing:Retainer:100"] },
      { id: "solo", name: "Solo", colour: 1, tags: [] },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: ["Absence"] }
    ],
    assignments: [
      { id: "a2", projectId: "zeta", personId: "ben", name: "Second",
        start: "2026-01-01", end: "2026-01-31", share: 50, tags: ["task:Review:60", "task:Build:40"] },
      { id: "a1", projectId: "alpha", personId: "anna", name: "",
        start: "2026-01-01", end: "2026-01-31", share: 50, tags: ["task:Build:100"] },
      { id: "a3", projectId: "solo", personId: "anna", name: "Third",
        start: "2026-01-01", end: "2026-01-31", share: 50, tags: [] },
      { id: "a-leave", projectId: "leave", personId: "anna", name: "Leave work",
        start: "2026-01-05", end: "2026-01-09", share: 100, tags: ["task:Rest:100"] }
    ]
  };
}

test("the Projects level rows are delivery Projects, alphabetical, with weighted cells and carrier-count foot titles", () => {
  const plan = matrixFixture();
  const matrix = report(plan).tagMatrix.projects;
  // Absence Projects are never rows, and the remaining rows sort by name.
  assert.deepEqual(matrix.rows.map((r) => r.name), ["Alpha", "Solo", "Zeta"]);
  assert.deepEqual(matrix.rows.map((r) => r.colour), [0, 1, 2]);
  assert.equal(matrix.count, 3);
  // Columns are the Project tag keys in alphabetical order with No key last.
  assert.deepEqual(matrix.columns.map((c) => c.label), ["billing", "No key"]);
  assert.deepEqual(matrix.columns.map((c) => c.tags), [
    ["billing:Build", "billing:Retainer"],
    ["Review"]
  ]);
  // Cells read values with weights in brackets, and a Project with no tag
  // under a key reads as the report's empty cell.
  assert.deepEqual(matrix.rows.map((r) => r.cells), [
    ["Retainer (100%)", ""],
    ["", ""],
    ["Build (60%), Retainer (40%)", "Review"]
  ]);
  assert.equal(matrix.tags, 3);
  assert.equal(matrix.offered, 3);
  // The foot counts Project carriers and ends in none only when shown Projects
  // carry nothing under the key; each foot entry titles its carrier count,
  // singular for one and plural otherwise.
  const billing = columnOf(matrix, "billing");
  assert.deepEqual(billing.counts.map((c) => [c.value, c.people, c.title]), [
    ["Build", 1, "1 project"],
    ["Retainer", 2, "2 projects"]
  ]);
  assert.equal(billing.none, 1);
  assert.deepEqual(columnOf(matrix, "").counts.map((c) => [c.value, c.people, c.title]), [["Review", 1, "1 project"]]);
  assert.equal(columnOf(matrix, "").none, 2);
});

test("the Projects level follows the Filter, the tag choice and absence exclusions", () => {
  const plan = matrixFixture();
  // The Filter narrows the rows and the counts; columns stay what Project tags
  // the plan carries.
  const filtered = reportContent(filterPlan(plan, "Alpha", defaultScopes()), plan, { zoom: "month" }).tagMatrix.projects;
  assert.deepEqual(filtered.rows.map((r) => r.name), ["Alpha"]);
  assert.equal(filtered.count, 1);
  assert.deepEqual(filtered.columns.map((c) => c.label), ["billing", "No key"]);
  assert.deepEqual(columnOf(filtered, "billing").counts.map((c) => [c.value, c.people]), [["Retainer", 1]]);
  assert.equal(columnOf(filtered, "billing").none, 0);
  // An unticked tag leaves the cells and counts, and an unticked key its column.
  const off = (tags) => Object.assign({}, plan, { tagSplit: { off: tags } });
  const one = report(off(["billing:Build", "Review"])).tagMatrix.projects;
  assert.deepEqual(one.columns.map((c) => c.label), ["billing"]);
  assert.deepEqual(one.rows.map((r) => r.cells), [["Retainer (100%)"], [""], ["Retainer (40%)"]]);
  const allOff = report(off(["billing:Build", "billing:Retainer", "Review"])).tagMatrix.projects;
  assert.deepEqual(allOff.columns, []);
  assert.equal(allOff.tags, 0);
  assert.equal(allOff.count, 3);
  // Show archived passes through the view, and absence records never appear.
  plan.projects[2].archived = true;
  const hidden = reportContent(visiblePlan(plan, false), plan, { zoom: "month" }).tagMatrix.projects;
  assert.equal(hidden.rows.some((r) => r.name === "Solo"), false);
  assert.equal(hidden.rows.some((r) => r.name === "Annual Leave"), false);
});

test("the Assignments level rows keep view order with Person and Project context and keyed cells", () => {
  const plan = matrixFixture();
  const matrix = report(plan).tagMatrix.assignments;
  // View order, absence Assignments excluded, unnamed kept empty for the view.
  assert.deepEqual(matrix.rows.map((r) => r.id), ["a2", "a1", "a3"]);
  assert.deepEqual(matrix.rows.map((r) => r.name), ["Second", "", "Third"]);
  assert.deepEqual(matrix.rows.map((r) => [r.person, r.project]), [
    ["Ben", "Zeta"],
    ["Anna", "Alpha"],
    ["Anna", "Solo"]
  ]);
  assert.equal(matrix.count, 3);
  assert.equal(matrix.rows.some((r) => r.id === "a-leave"), false);
  // Assignment tags alone; the absence Assignment's tag is not offered.
  assert.deepEqual(matrix.columns.map((c) => c.label), ["task"]);
  assert.deepEqual(matrix.columns.map((c) => c.tags), [["task:Build", "task:Review"]]);
  assert.deepEqual(matrix.rows.map((r) => r.cells), [
    ["Build (40%), Review (60%)"],
    ["Build (100%)"],
    [""]
  ]);
  assert.equal(matrix.offered, 2);
  assert.equal(matrix.tags, 2);
  const task = columnOf(matrix, "task");
  assert.deepEqual(task.counts.map((c) => [c.value, c.people, c.title]), [
    ["Build", 2, "2 assignments"],
    ["Review", 1, "1 assignment"]
  ]);
  assert.equal(task.none, 1);
  // The Filter narrows Assignment rows the same way.
  const filtered = reportContent(filterPlan(plan, "Second", defaultScopes()), plan, { zoom: "month" }).tagMatrix.assignments;
  assert.deepEqual(filtered.rows.map((r) => r.id), ["a2"]);
  assert.equal(filtered.count, 1);
});

test("every matrix foot entry titles its carrier count, and none is left untitled", () => {
  const plan = matrixFixture();
  const matrix = report(plan).tagMatrix;
  // One carrier reads singular and two read plural at both levels.
  assert.deepEqual(columnOf(matrix.projects, "billing").counts.map((c) => [c.people, c.title]), [
    [1, "1 project"],
    [2, "2 projects"]
  ]);
  assert.deepEqual(columnOf(matrix.assignments, "task").counts.map((c) => [c.people, c.title]), [
    [2, "2 assignments"],
    [1, "1 assignment"]
  ]);
  // People keep their capacity wording, weights and all.
  assert.equal(footEntry(report(footWeightFixture()), "function", "function:Pair").title, "2 people, 0.6 FTE");
  assert.equal(footEntry(report(footWeightFixture()), "function", "function:Plain").title, "2 people, no weights");
  // `none` is a count with no tag behind it, so it stays a bare number the
  // view renders without a title.
  assert.equal(columnOf(matrix.projects, "billing").none, 1);
  assert.equal(columnOf(matrix.assignments, "task").none, 1);
});

test("a level with no tags offered reports none instead of dash rows", () => {
  const plan = matrixFixture();
  delete plan.assignments;
  const empty = report(plan).tagMatrix.assignments;
  assert.equal(empty.offered, 0);
  assert.deepEqual(empty.columns, []);
  assert.equal(empty.count, 0);
  // Tags carried only by an absence Assignment are not offered either.
  plan.assignments = [
    { id: "a-leave", projectId: "leave", personId: "anna", name: "Leave work",
      start: "2026-01-05", end: "2026-01-09", share: 100, tags: ["task:Rest:100"] }
  ];
  const absenceOnly = report(plan).tagMatrix.assignments;
  assert.equal(absenceOnly.offered, 0);
  assert.equal(absenceOnly.rows.length, 0);
});

/* --- the By person view's shared People-tag filter ------------------------ */

/*
 * January 2026: Anna offers 22 days, Ben 11 (half time) and Cleo 22, while
 * Dana offers none. Anna carries weighted `team:Core:60` and `skill:Python:40`,
 * Ben carries `team:Ops` and `skill:Python`, Cleo carries no tag at all and
 * Dana carries `team:Core`. Anna and Ben are both on Solar at a full
 * Allocation, so the plan's 44 FTE-days are Anna's 22 and Ben's 22.
 */
function personTagFixture() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "anna", name: "Anna", availability: 100, tags: ["team:Core:60", "skill:Python:40"] },
      { id: "ben", name: "Ben", availability: 50, tags: ["team:Ops", "skill:Python"] },
      { id: "cleo", name: "Cleo", availability: 100, tags: [] },
      { id: "dana", name: "Dana", availability: 0, tags: ["team:Core"] }
    ],
    projects: [{ id: "solar", name: "Solar", colour: 0, tags: [] }],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] },
      { id: "a2", projectId: "solar", personId: "ben", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] }
    ]
  };
}

test("the By person view's shared People-tag choice filters whole People and totals", () => {
  const plan = personTagFixture();
  const all = report(plan);
  assert.deepEqual(all.personFilter, { active: false, state: "all", offered: 3, selected: 3, matching: 4 });
  assert.deepEqual(all.byPerson.rows.map((r) => r.id), ["anna", "ben", "cleo", "dana"]);
  near(all.byPerson.total.total, 44);
  near(all.byPerson.total.offered, 55);
  near(all.byPerson.total.share, 1);
  near(all.byPerson.total.pct, 44 / 55);
  near(all.byPerson.total.allocTotal, 44 / 55);
  near(all.byPerson.total.allocCells[0], 44 / 55);
  // Each person's Allocation row keeps that person's own-offer denominator, and
  // a person offering nothing carries a null share rather than Infinity.
  const anna = all.byPerson.rows.find((r) => r.id === "anna");
  const ben = all.byPerson.rows.find((r) => r.id === "ben");
  const cleo = all.byPerson.rows.find((r) => r.id === "cleo");
  const dana = all.byPerson.rows.find((r) => r.id === "dana");
  near(anna.allocTotal, 1);
  near(ben.allocTotal, 2);
  near(cleo.allocTotal, 0);
  assert.equal(dana.allocTotal, null);
  assert.equal(dana.allocCells[0], null);

  // skill:Python selected alone matches Anna (its weight ignored) and Ben;
  // untagged Cleo and Dana's team:Core drop out. Of plan stays the whole
  // plan's share while Allocation and Of offer read over the matching offer.
  plan.tagSplit = { off: ["team:Core", "team:Ops"] };
  const filtered = report(plan);
  assert.deepEqual(filtered.personFilter, { active: true, state: "filtered", offered: 3, selected: 1, matching: 2 });
  assert.deepEqual(filtered.byPerson.rows.map((r) => r.id), ["anna", "ben"]);
  near(filtered.byPerson.total.total, 44);
  near(filtered.byPerson.total.offered, 33);
  near(filtered.byPerson.total.share, 1);
  near(filtered.byPerson.total.allocTotal, 44 / 33);
  near(filtered.byPerson.total.allocCells[0], 44 / 33);
  near(filtered.byPerson.total.pct, 44 / 33);
  near(filtered.byPerson.rows[0].share, 0.5);
  near(filtered.byPerson.rows[1].share, 0.5);
  // The rows keep their own-offer percentages even under the filter.
  near(filtered.byPerson.rows[0].allocTotal, 1);
  near(filtered.byPerson.rows[1].allocTotal, 2);
  // The Allocation view carries the same filtered totals.
  near(filtered.byPerson.total.allocTotal, 44 / 33);
  near(filtered.byPerson.total.allocCells[0], 44 / 33);
  near(filtered.byPerson.rows[0].allocTotal, 1);
  near(filtered.byPerson.rows[1].allocTotal, 2);

  // team:Core alone matches Anna and Dana, keeping each whole; Dana offers
  // nothing, so her Allocation cells and Of offer are dashes.
  plan.tagSplit = { off: ["skill:Python", "team:Ops"] };
  const core = report(plan);
  assert.deepEqual(core.byPerson.rows.map((r) => r.id), ["anna", "dana"]);
  near(core.byPerson.total.offered, 22);
  near(core.byPerson.total.allocTotal, 1);
  assert.equal(core.byPerson.rows[1].allocCells[0], null);
  assert.equal(core.byPerson.rows[1].allocTotal, null);

  // The view keeps the order it was handed, before and after filtering.
  const reversed = wholeView(plan);
  reversed.people = plan.people.slice().reverse();
  plan.tagSplit = { off: ["team:Core", "team:Ops"] };
  const ordered = reportContent(reversed, plan, { zoom: "month" });
  assert.deepEqual(ordered.byPerson.rows.map((r) => r.id), ["ben", "anna"]);
});

test("the By person view clears when nothing is ticked or nothing matches", () => {
  const plan = personTagFixture();
  plan.tagSplit = { off: ["team:Core", "team:Ops", "skill:Python"] };
  const none = report(plan);
  assert.deepEqual(none.personFilter, { active: true, state: "none-selected", offered: 3, selected: 0, matching: 0 });
  assert.deepEqual(none.byPerson.rows, []);
  assert.equal(none.byPerson.total.total, 0);
  assert.equal(none.byPerson.total.offered, 0);
  assert.equal(none.byPerson.total.allocTotal, null);
  assert.equal(none.byPerson.total.allocCells[0], null);

  plan.tagSplit = { off: ["team:Core", "team:Ops"] };
  const view = wholeView(plan);
  view.people = plan.people.filter((p) => p.id === "cleo");
  view.assignments = plan.assignments.filter((a) => a.personId === "cleo");
  const gone = reportContent(view, plan, { zoom: "month" });
  assert.deepEqual(gone.personFilter, { active: true, state: "no-matches", offered: 3, selected: 1, matching: 0 });
  assert.deepEqual(gone.byPerson.rows, []);
});

test("a plan with no People tags keeps every Person including untagged ones", () => {
  const plan = personTagFixture();
  plan.people.forEach((p) => { p.tags = []; });
  const f = report(plan);
  assert.deepEqual(f.personFilter, { active: false, state: "all", offered: 0, selected: 0, matching: 4 });
  assert.deepEqual(f.byPerson.rows.map((r) => r.id), ["anna", "ben", "cleo", "dana"]);
});

/* --- Utilisation: matching People, headline stats and over --------------- */

/*
 * January 2026 at Month zoom: 22 weekdays. Anna offers 22 days and is on Solar
 * at 100% (22 days); Ben offers 11 (half time) and is on Solar at 100% (22
 * days, so he is over his own offer); Cleo offers 22 less five days of absence
 * (17) and has no work. The whole plan offers 50 FTE-days, allocates 44 and has
 * 6 free, for 88% utilisation.
 *
 * People tags: Anna team:Core:60 and skill:Python:40, Ben team:Ops and
 * skill:Python, Cleo untagged. The weights are ignored by the People-tag
 * allow-list.
 */
function capacityFilterFixture() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: ["team:Core:60", "skill:Python:40"] },
      { id: "ben", name: "Ben", availability: 50, location: "Berlin", tags: ["team:Ops", "skill:Python"] },
      { id: "cleo", name: "Cleo", availability: 100, location: "Berlin", tags: [] }
    ],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: [] },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: [] }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] },
      { id: "a2", projectId: "solar", personId: "ben", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] },
      { id: "a3", projectId: "leave", personId: "cleo", start: "2026-01-08", end: "2026-01-14", share: 100, tags: [] }
    ]
  };
}

test("Utilisation follows the People tags for allocation, capacity and stats", () => {
  const plan = capacityFilterFixture();
  const f = report(plan);
  // Every offered People tag selected shows every Person, untagged Cleo
  // included, and no filter is active.
  assert.deepEqual(tagChoices(plan, ["people"]), ["skill:Python", "team:Core", "team:Ops"]);
  assert.equal(f.allocationChart.filter.offered, 3);
  assert.equal(f.allocationChart.filter.active, false);
  assert.equal(f.allocationChart.filter.state, "all");
  assert.equal(f.allocationChart.filter.matching, 3);
  assert.equal(f.allocationChart.buckets.length, 1);
  const all = f.allocationChart.buckets[0];
  near(all.alloc, 44);
  near(all.capacity, 50);
  near(all.share, 44 / 50);
  near(all.headroom, 6);
  assert.equal(all.over, false);
  const stats = f.allocationChart.stats;
  near(stats.allocated, 44);
  near(stats.offered, 50);
  near(stats.utilisation, 44 / 50);
  near(stats.headroom, 6);
  assert.equal(stats.over, false);
  // Absences are out of both sides: Cleo's five working days off make her
  // offer 17, not 22, and her absence assignment contributes nothing.
  const cleo = f.byPerson.rows.find((r) => r.id === "cleo");
  near(cleo.offered, 17);
  near(cleo.total, 0);
  // The plan-wide chart the command line reads is unchanged by the report's
  // People-tag choice.
  near(f.chart[0].capacity, 50);
  near(f.chart[0].alloc, 44);

  // Only skill:Python selected matches Anna and Ben: their 33 offered days and
  // their 44 allocated days are over capacity, and the stats say so.
  plan.tagSplit = { off: ["team:Core", "team:Ops"] };
  const python = report(plan);
  assert.deepEqual(python.allocationChart.filter, {
    active: true, state: "filtered", offered: 3, selected: 1, matching: 2
  });
  const bucket = python.allocationChart.buckets[0];
  near(bucket.alloc, 44);
  near(bucket.capacity, 33);
  near(bucket.share, 44 / 33);
  near(bucket.headroom, -11);
  assert.equal(bucket.over, true);
  near(python.allocationChart.stats.allocated, 44);
  near(python.allocationChart.stats.offered, 33);
  near(python.allocationChart.stats.utilisation, 44 / 33);
  near(python.allocationChart.stats.headroom, -11);
  assert.equal(python.allocationChart.stats.over, true);
  // The same stored choice narrows By person to the same People.
  assert.deepEqual(python.byPerson.rows.map((r) => r.name), ["Anna", "Ben"]);
  near(python.byPerson.total.offered, 33);
  near(python.byPerson.total.total, 44);

  // A weighted tag identity still matches the whole Person with the weights
  // ignored: team:Core alone matches Anna on her 22 offered and 22 allocated.
  plan.tagSplit = { off: ["skill:Python", "team:Ops"] };
  const core = report(plan);
  assert.equal(core.allocationChart.filter.state, "filtered");
  assert.equal(core.allocationChart.filter.matching, 1);
  near(core.allocationChart.buckets[0].alloc, 22);
  near(core.allocationChart.buckets[0].capacity, 22);
  near(core.allocationChart.buckets[0].share, 1);
  near(core.allocationChart.buckets[0].headroom, 0);
  assert.equal(core.allocationChart.buckets[0].over, false);
});

test("Utilisation clears when nothing is ticked, nothing matches, or no People tags exist", () => {
  const plan = capacityFilterFixture();
  // Nothing ticked: offered tags stay offered, selected is empty, no Person is
  // matched and nothing is divided.
  plan.tagSplit = { off: ["skill:Python", "team:Core", "team:Ops"] };
  const none = report(plan);
  assert.equal(none.allocationChart.filter.offered, 3);
  assert.equal(none.allocationChart.filter.state, "none-selected");
  assert.equal(none.allocationChart.filter.active, true);
  assert.equal(none.allocationChart.filter.selected, 0);
  assert.equal(none.allocationChart.filter.matching, 0);
  near(none.allocationChart.buckets[0].alloc, 0);
  near(none.allocationChart.buckets[0].capacity, 0);
  assert.equal(none.allocationChart.buckets[0].share, null);
  assert.equal(none.allocationChart.stats.utilisation, null);
  near(none.allocationChart.stats.headroom, 0);
  assert.equal(none.allocationChart.buckets[0].over, false);

  // skill:Python selected, but the Filter leaves only untagged Cleo: no match.
  plan.tagSplit = { off: ["team:Core", "team:Ops"] };
  const view = wholeView(plan);
  view.people = plan.people.filter((p) => p.id === "cleo");
  const gone = report(plan, view);
  assert.equal(gone.allocationChart.filter.state, "no-matches");
  assert.equal(gone.allocationChart.filter.matching, 0);
  assert.equal(gone.allocationChart.stats.utilisation, null);
  assert.deepEqual(gone.allocationChart.buckets.map((b) => [b.alloc, b.capacity, b.share, b.over]), [[0, 0, null, false]]);

  // A plan whose People carry no tags still has all People in the model; the
  // view reads the offered count of zero and draws its no-tags empty state.
  const untagged = capacityFilterFixture();
  untagged.people = untagged.people.map((p) => Object.assign({}, p, { tags: [] }));
  const bare = report(untagged);
  assert.equal(bare.allocationChart.filter.offered, 0);
  assert.equal(bare.allocationChart.filter.active, false);
  assert.equal(bare.allocationChart.filter.state, "all");
  assert.equal(bare.allocationChart.filter.matching, 3);
  near(bare.allocationChart.stats.offered, 50);
  near(bare.allocationChart.stats.allocated, 44);
});

test("Utilisation respects the report Filter and absence exclusions", () => {
  const plan = capacityFilterFixture();
  // A filtered view without Ben: Anna's offer is 22 and her allocation 22, so
  // the matching reading is full capacity with no over-allocation.
  const view = wholeView(plan);
  view.people = plan.people.filter((p) => p.id !== "ben");
  const filtered = report(plan, view);
  near(filtered.allocationChart.stats.allocated, 22);
  near(filtered.allocationChart.stats.offered, 39);
  near(filtered.allocationChart.stats.utilisation, 22 / 39);
  near(filtered.allocationChart.stats.headroom, 17);
  assert.equal(filtered.allocationChart.buckets[0].over, false);

  // A filtered view with no assignments/projects left reads zero allocated over
  // the same offer, never NaN or an infinity.
  const noWork = wholeView(plan);
  noWork.assignments = [];
  const idle = report(plan, noWork);
  near(idle.allocationChart.stats.allocated, 0);
  near(idle.allocationChart.stats.offered, 50);
  near(idle.allocationChart.stats.utilisation, 0);
  near(idle.allocationChart.stats.headroom, 50);
  assert.equal(idle.allocationChart.buckets[0].over, false);

  // A plan with nobody offering anything has no utilisation to divide and no
  // Infinity or NaN in the bucket or the stats.
  const nobody = capacityFilterFixture();
  nobody.people = nobody.people.map((p) => Object.assign({}, p, { availability: 0 }));
  nobody.assignments = [];
  const empty = report(nobody);
  assert.equal(empty.allocationChart.stats.offered, 0);
  assert.equal(empty.allocationChart.stats.utilisation, null);
  assert.equal(empty.allocationChart.buckets[0].capacity, 0);
  assert.equal(empty.allocationChart.buckets[0].share, null);
  assert.equal(empty.allocationChart.buckets[0].over, false);
  near(empty.allocationChart.stats.headroom, 0);
});

/* --- the By tag People level's own pivot and its own selection ------------ */

/*
 * January 2026 at Month zoom: 22 weekdays. Anna works full-time on Solar (22
 * FTE-days) and carries weighted team:Core:60/team:Ops:40, weighted
 * skill:Python:25/skill:SQL:75 and function:Engineering. Ben works full-time on
 * Solar too (22 days, over his half-time offer of 11) and carries team:Core and
 * skill:Python. Cleo carries no tag and has no work; Dana carries team:Core and
 * her whole month is an absence on the Annual Leave Project, which contributes
 * no work and leaves her offer at zero. The plan total is 44 FTE-days over 55
 * offered, 80% utilisation.
 */
function peopleLevelFixture() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "anna", name: "Anna", availability: 100,
        tags: ["team:Core:60", "team:Ops:40", "skill:Python:25", "skill:SQL:75", "function:Engineering"] },
      { id: "ben", name: "Ben", availability: 50, tags: ["team:Core", "skill:Python"] },
      { id: "cleo", name: "Cleo", availability: 100, tags: [] },
      { id: "dana", name: "Dana", availability: 100, tags: ["team:Core"] }
    ],
    projects: [
      { id: "solar", name: "Solar", colour: 0, tags: [] },
      { id: "leave", name: "Annual Leave", colour: 4, absence: true, tags: [] }
    ],
    assignments: [
      { id: "a1", projectId: "solar", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] },
      { id: "a2", projectId: "solar", personId: "ben", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] },
      { id: "a3", projectId: "leave", personId: "dana", start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] }
    ]
  };
}

test("the People-level tag pivot splits each Person's days by key weights and sets aside untagged People", () => {
  const plan = peopleLevelFixture();
  const f = report(plan);
  near(f.planTotal, 44);
  near(f.offeredTotal, 55);
  // One row per People tag identity in use, ordered by split FTE-days; Anna's
  // weighted team and skill splits and Ben's unweighted tags share their keys.
  assert.deepEqual(f.byTagPeople.rows.map((r) => r.tag),
    ["team:Core", "skill:Python", "function:Engineering", "skill:SQL", "team:Ops", ""]);
  const row = (tag) => f.byTagPeople.rows.find((r) => r.tag === tag);
  near(row("team:Core").total, 13.2 + 22);
  near(row("team:Ops").total, 8.8);
  near(row("skill:Python").total, 5.5 + 22);
  near(row("skill:SQL").total, 16.5);
  near(row("function:Engineering").total, 22);
  near(row("").total, 0);
  // Weight title wording names People, not Projects.
  assert.equal(row("team:Core").title, "60 on 1 person, even split on 2 people");
  assert.equal(row("skill:Python").title, "25 on 1 person, even split on 1 person");
  assert.equal(row("function:Engineering").title, "");
  // Every row's Of plan is its share of the whole plan's FTE-days.
  near(row("team:Core").share, 35.2 / 44);
  near(row("function:Engineering").share, 0.5);

  // Key blocks are alphabetical (function, skill, team), each closing on its
  // shown rows, with No key absent because no keyless tag is selected.
  const split = f.byTagPeopleSplit;
  assert.deepEqual(split.blocks.map((b) => b.key), ["function", "skill", "team"]);
  assert.deepEqual(split.blocks.map((b) => b.rows.map((r) => r.label)), [
    ["Engineering"],
    ["Python", "SQL"],
    ["Core", "Ops"]
  ]);
  near(split.blocks[0].total.total, 22);
  near(split.blocks[1].total.total, 44);
  near(split.blocks[2].total.total, 44);
  split.blocks.forEach((block) => {
    near(block.total.total, block.rows.reduce((s, r) => s + r.total, 0));
  });
  near(split.total.total, f.planTotal);

  // Allocation reads the same split rows over the whole plan's offered capacity;
  // key subtotals sum their rows and the plan Total reconciles with utilisation.
  const alloc = f.allocationByTagPeople;
  assert.deepEqual(alloc.blocks.map((b) => b.key), ["function", "skill", "team"]);
  near(alloc.blocks[0].total.total, 22 / 55);
  near(alloc.blocks[1].total.total, 44 / 55);
  near(alloc.blocks[2].total.total, 44 / 55);
  near(alloc.total.total, f.planTotal / f.offeredTotal);
  near(alloc.total.total, 44 / 55);
  alloc.blocks.forEach((block) => {
    near(block.total.total, block.rows.reduce((s, r) => s + r.total, 0));
    block.rows.forEach((r) => near(r.share, r.total * f.offeredTotal / f.planTotal));
  });
  // Allocation row shares equal the FTE-days measure's Of plan shares.
  const teamCore = alloc.blocks.find((b) => b.key === "team").rows.find((r) => r.tag === "team:Core");
  near(teamCore.share, 35.2 / 44);
});

test("the By tag People-level selection is independent of the shared People choice", () => {
  const plan = peopleLevelFixture();
  // Default: every People tag selected.
  assert.deepEqual(tagSelection(plan, ["people"], TAG_SELECTION_BY_TAG_PEOPLE),
    ["team:Core", "team:Ops", "skill:Python", "skill:SQL", "function:Engineering"]);

  // Leaving a People tag off for By tag writes its own off list, while the
  // shared People-tag choice the other People reports read stays empty.
  plan.tagSplit = { byTagPeopleOff: ["skill:SQL", "team:Ops"] };
  assert.deepEqual(tagSelection(plan, ["people"], TAG_SELECTION_BY_TAG_PEOPLE),
    ["team:Core", "skill:Python", "function:Engineering"]);
  assert.deepEqual(tagSelection(plan, ["people"]),
    ["team:Core", "team:Ops", "skill:Python", "skill:SQL", "function:Engineering"]);
  // A plan carrying only that off list has made no shared choice at all, so
  // neither the shared People tags nor the shared Project tags are left out.
  plan.projects[0].tags = ["api:Solar"];
  assert.deepEqual(tagSelection(plan, ["projects"]), ["api:Solar"]);
  const own = report(plan);
  assert.deepEqual(own.byTagPeopleSplit.blocks.map((b) => b.key), ["function", "skill", "team"]);
  assert.deepEqual(own.byTagPeopleSplit.blocks[1].rows.map((r) => r.tag), ["skill:Python"]);
  assert.deepEqual(own.byTagPeopleSplit.blocks[2].rows.map((r) => r.tag), ["team:Core"]);

  // A shared People-tag off list leaves the By tag People level untouched,
  // and each scope's tick keeps the other scope's tags as they were.
  plan.tagSplit = { off: ["team:Core"], byTagPeopleOff: ["skill:SQL"] };
  assert.deepEqual(tagSelection(plan, ["people"], TAG_SELECTION_BY_TAG_PEOPLE),
    ["team:Core", "team:Ops", "skill:Python", "function:Engineering"]);
  assert.deepEqual(tagSelection(plan, ["people"]),
    ["team:Ops", "skill:Python", "skill:SQL", "function:Engineering"]);
  assert.deepEqual(
    nextTagOff(plan, ["people"], ["team:Ops", "skill:Python", "function:Engineering"], TAG_SELECTION_BY_TAG_PEOPLE),
    ["team:Core", "skill:SQL"]);
  // The shared write leaves byTagPeopleOff alone.
  assert.deepEqual(nextTagOff(plan, ["people"], ["team:Ops", "skill:Python", "skill:SQL", "function:Engineering"]),
    ["team:Core"]);

  // Nothing selected means no split at all, in both measures.
  plan.tagSplit = { byTagPeopleOff: tagChoices(plan, ["people"]) };
  const none = report(plan);
  assert.equal(none.byTagPeopleSplit, null);
  assert.equal(none.allocationByTagPeople, null);
});

test("the People-level pivot follows the Filter and leaves absence records out", () => {
  const plan = peopleLevelFixture();
  // Dana's absence Project assignment contributes no work, and her offer is net
  // of the absence, so team:Core is Anna's 13.2 plus Ben's 22 only.
  const f = report(plan);
  const team = f.byTagPeopleSplit.blocks.find((b) => b.key === "team");
  near(team.rows.find((r) => r.tag === "team:Core").total, 35.2);

  // A filtered view without Ben narrows the pivot to Anna, Cleo and Dana, with
  // the plan total and offered capacity following the remaining People.
  const view = wholeView(plan);
  view.people = plan.people.filter((p) => p.id !== "ben");
  view.assignments = plan.assignments.filter((a) => a.personId !== "ben");
  const filtered = report(plan, view);
  near(filtered.planTotal, 22);
  near(filtered.offeredTotal, 44);
  const filteredTeam = filtered.byTagPeopleSplit.blocks.find((b) => b.key === "team");
  near(filteredTeam.rows.find((r) => r.tag === "team:Core").total, 13.2);
  near(filteredTeam.total.total, 22);
  near(filtered.allocationByTagPeople.blocks.find((b) => b.key === "team").total.total, 22 / 44);
  near(filtered.allocationByTagPeople.total.total, 22 / 44);

  // A view whose only Person is untagged and has no work draws no tagged block.
  const cleo = wholeView(plan);
  cleo.people = plan.people.filter((p) => p.id === "cleo");
  cleo.assignments = [];
  const none = report(plan, cleo);
  assert.deepEqual(none.byTagPeopleSplit.blocks, []);
});

test("the People-level No key block follows the existing keyless and Untagged rules", () => {
  const plan = peopleLevelFixture();
  // Give Cleo work and a keyless tag, leaving Dana untagged; Cleo's keyless
  // tag draws the No key block, with the untagged row riding along beside it.
  plan.people.find((p) => p.id === "cleo").tags = ["Mentor"];
  plan.people.find((p) => p.id === "dana").tags = [];
  plan.assignments.push({ id: "a4", projectId: "solar", personId: "cleo",
    start: "2026-01-01", end: "2026-01-31", share: 50, tags: [] });
  const f = report(plan);
  const noKey = f.byTagPeopleSplit.blocks.find((b) => b.key === "");
  assert.ok(noKey, "the keyless tag drew no No key block");
  assert.deepEqual(noKey.rows.map((r) => r.tag), ["Mentor", ""]);
  assert.deepEqual(noKey.rows.map((r) => r.label), ["Mentor", "Untagged"]);
  near(noKey.rows[0].total, 11);
  near(noKey.rows[1].total, 0);
  near(noKey.total.total, 11);
  // Leaving the keyless tag off hides the No key block even though an untagged
  // Person is still in the view.
  plan.tagSplit = { byTagPeopleOff: ["Mentor"] };
  const gone = report(plan);
  assert.equal(gone.byTagPeopleSplit.blocks.some((b) => b.key === ""), false);
});

/* --- absolute People tag weights and their Unattributed residual (issue #360) */

/*
 * January 2026 plus the first eight working days of February: 30 working days
 * in two month buckets. Anna offers 60% Availability, so her 100% Assignment is
 * 30 planned FTE-days over an offer of 18. Her skill weights are absolute points
 * of her Availability: Architect 30 and Design 20 leave 10 points below
 * Availability, so the split is 15 / 10 / 5 with the 5 in Unattributed.
 */
function peopleWeightFixture(tags) {
  return {
    range: { start: "2026-01-01", end: "2026-02-11" },
    people: [{
      id: "anna", name: "Anna", availability: 60, location: "Berlin",
      tags: tags || ["skill:Architect:30", "skill:Design:20"]
    }],
    projects: [{ id: "solar", name: "Solar", colour: 0, tags: [] }],
    assignments: [{
      id: "a1", projectId: "solar", personId: "anna",
      start: "2026-01-01", end: "2026-02-11", share: 100, tags: []
    }]
  };
}

test("a People key's absolute weights split days against Availability and set aside Unattributed", () => {
  const plan = peopleWeightFixture();
  const f = report(plan);
  assert.deepEqual(f.buckets.map((b) => b.label), ["Jan", "Feb"]);
  near(f.planTotal, 30);
  near(f.offeredTotal, 18);

  const row = (tag) => f.byTagPeople.rows.find((r) => r.tag === tag);
  const unattributed = f.byTagPeople.rows.find((r) => r.label === "Unattributed");
  // Architect 30/60 = 1/2 and Design 20/60 = 1/3 of Anna's 30 days; the
  // remaining 10/60 = 1/6 is Unattributed, and the subtotal reconciles to 30.
  near(row("skill:Architect").total, 15);
  near(row("skill:Design").total, 10);
  assert.ok(unattributed, "the weighted key drew no Unattributed row");
  near(unattributed.total, 5);
  near(row("skill:Architect").cells[0], 11);
  near(row("skill:Architect").cells[1], 4);
  near(row("skill:Design").cells[0], 22 / 3);
  near(row("skill:Design").cells[1], 8 / 3);
  near(unattributed.cells[0], 22 / 6);
  near(unattributed.cells[1], 8 / 6);
  // The residual is not a tag, carries no colour slot, and explains itself.
  assert.equal(unattributed.unattributed, true);
  assert.equal(unattributed.key, "skill");
  assert.equal(unattributed.tag, "");
  assert.equal(unattributed.slot, null);
  assert.equal(unattributed.people, 1);
  assert.equal(unattributed.title, "Weight points below Availability: 10 on 1 person");
  assert.match(unattributed.title, /below Availability/);
  near(unattributed.share, 5 / 30);
  // The chooser offers tags only; Unattributed is not one of them.
  assert.deepEqual(tagChoices(plan, ["people"]), ["skill:Architect", "skill:Design"]);

  // The key block lists Unattributed last and its subtotal includes it, in
  // both buckets and over the period, reconciling with the plan total.
  const split = f.byTagPeopleSplit;
  assert.equal(split.blocks.length, 1);
  const block = split.blocks[0];
  assert.equal(block.key, "skill");
  assert.deepEqual(block.rows.map((r) => r.label), ["Architect", "Design", "Unattributed"]);
  assert.deepEqual(block.rows.map((r) => r.tag), ["skill:Architect", "skill:Design", ""]);
  assert.deepEqual(block.rows.map((r) => r.unattributed === true), [false, false, true]);
  near(block.rows.reduce((s, r) => s + r.total, 0), 30);
  near(block.total.cells[0], 22);
  near(block.total.cells[1], 8);
  near(block.total.total, 30);
  near(block.total.share, 1);
  near(split.total.total, f.planTotal);

  // Allocation uses the same rows over the whole-plan offered capacity, with
  // monthly bucket shares, period totals and Of plan shares reconciled.
  const alloc = f.allocationByTagPeople;
  const allocBlock = alloc.blocks[0];
  assert.deepEqual(allocBlock.rows.map((r) => r.label), ["Architect", "Design", "Unattributed"]);
  const allocUnattributed = allocBlock.rows[2];
  assert.equal(allocUnattributed.unattributed, true);
  assert.equal(allocUnattributed.key, "skill");
  assert.equal(allocUnattributed.title, unattributed.title);
  near(allocBlock.rows[0].cells[0], 11 / 13.2);
  near(allocBlock.rows[0].cells[1], 4 / 4.8);
  near(allocBlock.rows[1].cells[0], (22 / 3) / 13.2);
  near(allocBlock.rows[1].cells[1], (8 / 3) / 4.8);
  near(allocUnattributed.cells[0], (22 / 6) / 13.2);
  near(allocUnattributed.cells[1], (8 / 6) / 4.8);
  near(allocUnattributed.total, 5 / 18);
  near(allocBlock.rows[0].total, 15 / 18);
  near(allocBlock.rows[1].total, 10 / 18);
  near(allocBlock.total.cells[0], 22 / 13.2);
  near(allocBlock.total.cells[1], 8 / 4.8);
  near(allocBlock.total.total, 30 / 18);
  near(allocBlock.total.share, 1);
  near(alloc.total.total, f.planTotal / f.offeredTotal);
  near(allocBlock.rows.reduce((s, r) => s + r.total, 0), allocBlock.total.total);
  near(allocBlock.rows.reduce((s, r) => s + r.share, 0), 1);
});

test("weighted keys totalling Availability and unweighted keys draw no Unattributed row", () => {
  // Weights 30 + 30 total Anna's 60 Availability: no residual row.
  const full = report(peopleWeightFixture(["skill:Architect:30", "skill:Design:30"]));
  assert.deepEqual(full.byTagPeopleSplit.blocks[0].rows.map((r) => r.label),
    ["Architect", "Design"]);
  near(full.byTagPeopleSplit.blocks[0].rows[0].total, 15);
  near(full.byTagPeopleSplit.blocks[0].rows[1].total, 15);
  near(full.byTagPeopleSplit.blocks[0].total.total, 30);
  assert.equal(full.byTagPeople.rows.some((r) => r.unattributed === true), false);

  // Unweighted tags keep the even split across the key, with no residual.
  const even = report(peopleWeightFixture(["skill:Architect", "skill:Design"]));
  assert.deepEqual(even.byTagPeopleSplit.blocks[0].rows.map((r) => r.label),
    ["Architect", "Design"]);
  near(even.byTagPeopleSplit.blocks[0].rows[0].total, 15);
  near(even.byTagPeopleSplit.blocks[0].rows[1].total, 15);
  near(even.byTagPeopleSplit.blocks[0].total.total, 30);
  assert.equal(even.byTagPeople.rows.some((r) => r.unattributed === true), false);

  // A Project's weighted key still totals 100 and splits by its shares, with
  // no Unattributed row at the Projects level.
  const projectPlan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: [] }],
    projects: [{ id: "solar", name: "Solar", colour: 0, tags: ["api:Solar:70", "api:Lunar:30"] }],
    assignments: [{ id: "a1", projectId: "solar", personId: "anna",
      start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] }]
  };
  const projects = report(projectPlan);
  near(projects.byTag.rows.find((r) => r.tag === "api:Solar").total, 15.4);
  near(projects.byTag.rows.find((r) => r.tag === "api:Lunar").total, 6.6);
  assert.equal(projects.byTagSplit.blocks[0].rows.some((r) => r.unattributed === true), false);
  assert.deepEqual(projects.byTagSplit.blocks[0].rows.map((r) => r.label), ["Solar", "Lunar"]);
});

test("the People tag chooser hides tags while keeping the Unattributed residual", () => {
  const plan = peopleWeightFixture();
  plan.tagSplit = { byTagPeopleOff: ["skill:Design"] };
  const f = report(plan);
  // Design is hidden, but the 5 Unattributed days its 20 points left below
  // Availability remain the key's own residual.
  const block = f.byTagPeopleSplit.blocks.find((b) => b.key === "skill");
  assert.deepEqual(block.rows.map((r) => r.label), ["Architect", "Unattributed"]);
  near(block.rows[0].total, 15);
  near(block.rows[1].total, 5);
  near(block.total.total, 20);
  assert.deepEqual(f.byTagPeople.rows.map((r) => r.label),
    ["skill:Architect", "skill:Design", "Unattributed"]);
  assert.equal(f.allocationByTagPeople.blocks[0].rows.some((r) => r.unattributed === true), true);
  assert.equal(f.allocationByTagPeople.blocks[0].rows.some((r) => r.label === "Design"), false);

  // With every tag of the key off, the block disappears as before, even while
  // another key keeps the view drawing.
  plan.people[0].tags = ["skill:Architect:30", "skill:Design:20", "team:Core"];
  plan.tagSplit = { byTagPeopleOff: ["skill:Architect", "skill:Design"] };
  const gone = report(plan);
  assert.deepEqual(gone.byTagPeopleSplit.blocks.map((b) => b.key), ["team"]);
  assert.deepEqual(gone.allocationByTagPeople.blocks.map((b) => b.key), ["team"]);
});

test("a Person offering nothing falls back safely rather than dividing by zero", () => {
  const plan = peopleWeightFixture(["skill:A:30", "skill:B:20"]);
  plan.people[0].availability = 0;
  const f = report(plan);
  const block = f.byTagPeopleSplit.blocks[0];
  // Equal shares keep the person's 30 planned days whole, with no residual.
  assert.deepEqual(block.rows.map((r) => r.label), ["A", "B"]);
  near(block.rows[0].total, 15);
  near(block.rows[1].total, 15);
  near(block.total.total, 30);
  const values = f.byTagPeople.rows.flatMap((r) => r.cells.concat([r.total, r.share]))
    .concat(f.allocationByTagPeople.blocks[0].rows.flatMap((r) => r.cells.concat([r.total, r.share])))
    .concat(f.allocationByTagPeople.blocks[0].total.cells);
  values.forEach((value) => {
    assert.ok(value === null || Number.isFinite(value), "found " + value);
  });
});

test("other reports ignore Person tag weights while the Tag matrix still shows them", () => {
  const weightedPlan = peopleWeightFixture();
  const plainPlan = peopleWeightFixture(["skill:Architect", "skill:Design"]);
  const weighted = report(weightedPlan);
  const plain = report(plainPlan);

  // By person, Utilisation and the project-level reports read the same figures.
  assert.deepEqual(weighted.byPerson.rows.map((r) => ({
    id: r.id, cells: r.cells, total: r.total, offered: r.offered, allocTotal: r.allocTotal, pct: r.pct
  })), plain.byPerson.rows.map((r) => ({
    id: r.id, cells: r.cells, total: r.total, offered: r.offered, allocTotal: r.allocTotal, pct: r.pct
  })));
  assert.deepEqual(weighted.byPerson.total, plain.byPerson.total);
  assert.deepEqual(weighted.allocationChart, plain.allocationChart);
  assert.deepEqual(weighted.byProject, plain.byProject);
  assert.deepEqual(weighted.byTag, plain.byTag);
  assert.deepEqual(weighted.catalog.rows, plain.catalog.rows);
  // People-tag matching reads the same identities, weights or not.
  assert.deepEqual(tagSelection(weightedPlan, ["people"]), tagSelection(plainPlan, ["people"]));
  weightedPlan.tagSplit = { off: ["skill:Design"] };
  plainPlan.tagSplit = { off: ["skill:Design"] };
  assert.deepEqual(weighted.byPerson.rows.length, 1);
  assert.deepEqual(report(weightedPlan).byPerson.rows.map((r) => r.id),
    report(plainPlan).byPerson.rows.map((r) => r.id));

  // The Tag matrix keeps its counts and matching weight-agnostic, while its
  // cells still show each weight beside the value.
  const wMatrix = weighted.tagMatrix.people;
  const pMatrix = plain.tagMatrix.people;
  assert.deepEqual(wMatrix.rows.map((r) => r.tags), pMatrix.rows.map((r) => r.tags));
  assert.deepEqual(wMatrix.columns.map((c) => c.key), pMatrix.columns.map((c) => c.key));
  wMatrix.columns.forEach((column, i) => {
    assert.deepEqual(column.counts.map((c) => ({ value: c.value, people: c.people })),
      pMatrix.columns[i].counts.map((c) => ({ value: c.value, people: c.people })));
  });
  assert.equal(wMatrix.rows[0].cells[0], "Architect (30%), Design (20%)");
  assert.equal(pMatrix.rows[0].cells[0], "Architect, Design");

  // Only the By tag report's People level weights the figures, and its rows
  // differ from the unweighted even split.
  near(weighted.byTagPeopleSplit.blocks[0].total.total, 30);
  assert.deepEqual(plain.byTagPeopleSplit.blocks[0].rows.map((r) => r.label),
    ["Architect", "Design"]);
  assert.deepEqual(weighted.byTagPeopleSplit.blocks[0].rows.map((r) => r.label),
    ["Architect", "Design", "Unattributed"]);
});
