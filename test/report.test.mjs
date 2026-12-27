import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import {
  topbarMarkup,
  mountTopbar,
  reportDisabledControlIds,
  PLAN_PATH,
  REPORT_PATH,
  VIEW_PLAN,
  VIEW_REPORT,
  isReportView,
  viewFromAttribute
} from "../public/lib/topbar.mjs";
import { reportDisabledOptionKeys } from "../public/lib/options.mjs";
import { REPORT_VIEWS } from "../public/lib/report-views.mjs";
import {
  reportBucketLabel,
  serializeFilterHandoff,
  parseFilterHandoff,
  FILTER_HANDOFF_KEY
} from "../public/lib/report.mjs";
import { normalizeView, VIEW_DEFAULTS } from "../public/lib/view.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("report");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "..", "public");

/* --- one bar, two pages --------------------------------------------------- */

test("the plan and the report mount the same bar from one source", () => {
  const plan = topbarMarkup(VIEW_PLAN);
  const report = topbarMarkup(VIEW_REPORT);
  // Every element is in the same place; the only difference is which page the
  // switch marks as current.
  assert.equal(plan.replace(/ aria-current="page"/, ""), report.replace(/ aria-current="page"/, ""));
  assert.match(plan, /class="viewswitch__btn" href="\/" data-view-link="plan" aria-current="page"/);
  assert.match(report, /class="viewswitch__btn" href="\/report.html" data-view-link="report" aria-current="page"/);
});

test("the switch opens the original top-bar controls in both views", () => {
  // One bar from one source: read the identity and instruments zones of each
  // view's markup and check the original control order is intact, with the
  // view's own link still marked current.
  [VIEW_PLAN, VIEW_REPORT].forEach((view) => {
    const markup = topbarMarkup(view);
    const identity = markup.match(/<div class="topbar__identity">([\s\S]*?)<\/div>/)[1];
    const instruments = markup.slice(markup.indexOf('<div class="topbar__instruments">'));
    assert.doesNotMatch(identity, /viewswitch/, "the switch is still in the identity zone");
    const order = [
      /class="viewswitch"/,
      /id="ado-operations"/,
      /class="filter"/,
      /id="today"/,
      /class="zoom"/,
      /class="rowheight"/,
      /class="spacing"/,
      /class="history"/,
      /id="options"/
    ].map((pattern) => {
      const at = instruments.search(pattern);
      assert.notEqual(at, -1, "the instruments are missing " + pattern);
      return at;
    });
    assert.deepEqual(order, order.slice().sort((a, b) => a - b),
      "the top-bar controls are out of their original order");
    assert.doesNotMatch(instruments, /id="new-assignment"/,
      "the New assignment top-bar button is back");
    assert.match(instruments, new RegExp(`data-view-link="${view}" aria-current="page"`));
  });
});

test("the switch gives its two links equal columns, sized by the longer label", () => {
  // The links once took their width from their own text, so Plan and Report
  // rendered at different widths. Two equal tracks on a container left to its
  // content put both at the wider label's width, and keep them equal when a
  // label grows, which a pinned px width would not.
  const style = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const nav = style.match(/\.viewswitch\s*\{([^}]*)\}/);
  assert.ok(nav, "the .viewswitch rule is missing");
  assert.match(nav[1], /display:\s*grid;/);
  assert.match(nav[1], /grid-template-columns:\s*1fr 1fr;/);
  // The bar's height and border are the switch's own, unchanged.
  assert.match(nav[1], /height:\s*var\(--control-h\);/);
  assert.match(nav[1], /border:\s*1px solid var\(--control-edge\);/);
  // No button pins a width of its own; the columns are the only width rule.
  const btn = style.match(/\.viewswitch__btn\s*\{([^}]*)\}/);
  assert.ok(btn, "the .viewswitch__btn rule is missing");
  assert.doesNotMatch(btn[1], /(^|[;{\s])(min-|max-)?width\s*:/);
});

test("the switch moves between the report's own path and the plan's", () => {
  assert.equal(PLAN_PATH, "/");
  assert.equal(REPORT_PATH, "/report.html");
  assert.equal(isReportView("report"), true);
  assert.equal(isReportView("plan"), false);
  assert.equal(viewFromAttribute("report"), VIEW_REPORT);
  assert.equal(viewFromAttribute(undefined), VIEW_PLAN);
});

test("mounting fills a host and leaves a missing host alone", () => {
  const host = { innerHTML: "" };
  assert.equal(mountTopbar(host, VIEW_REPORT), host);
  assert.match(host.innerHTML, /data-view-link="report"/);
  assert.equal(mountTopbar(null, VIEW_PLAN), null);
});

test("both pages carry the empty bar host and load the one script", () => {
  const index = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  const report = fs.readFileSync(path.join(PUBLIC, "report.html"), "utf8");
  [index, report].forEach((html) => {
    assert.match(html, /<header class="topbar" id="topbar"><\/header>/);
    assert.match(html, /<script type="module" src="app\.js">/);
    // The bar is not written into either page; it is mounted from topbar.mjs.
    assert.doesNotMatch(html, /topbar__(primary|tools|instruments)/);
  });
  assert.match(index, /<html lang="en"[^>]*data-view="plan"/);
  assert.match(report, /<html lang="en"[^>]*data-view="report"/);
});

/* --- the report's own rail ------------------------------------------------ */

// The panel the report mounts: the plan's rail, at the same width and folded by
// the same control, with the report's own list in place of Projects.
const REPORT_RAIL = [
  '<aside class="stack"',
  'id="report-views"',
  'class="rail-toggle"',
  'id="rail-toggle"'
];

// Everything that makes the plan's rail a list of Projects to drag onto the
// timeline. A report has no timeline to drop one onto, so it mounts none of it.
const PLAN_ONLY_RAIL = [
  'id="stack-list"',
  'id="add-project"'
];

test("the report mounts the same rail as the plan, headed Reports and holding reports instead of Projects", () => {
  const index = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  const report = fs.readFileSync(path.join(PUBLIC, "report.html"), "utf8");
  REPORT_RAIL.forEach((part) => {
    assert.equal(report.includes(part), true, "the report does not mount " + part);
  });
  PLAN_ONLY_RAIL.forEach((part) => {
    assert.equal(report.includes(part), false, "the report still mounts " + part);
  });
  // And the plan keeps its own list and add control.
  PLAN_ONLY_RAIL.forEach((part) => {
    assert.equal(index.includes(part), true, "the plan lost " + part);
  });
  // One panel, so its own label says which list it holds.
  assert.match(report, /<aside class="stack" id="stack" aria-label="Reports">/);
  assert.match(report, /<h1 class="stack__title">Reports<\/h1>/);
  assert.match(report, /aria-label="Collapse Reports" title="Collapse Reports"/);
  assert.match(index, /<aside class="stack" id="stack" aria-label="Projects">/);
});

test("the Reports heading stays while no rail entry repeats the word report", () => {
  const report = fs.readFileSync(path.join(PUBLIC, "report.html"), "utf8");
  assert.match(report, /<h1 class="stack__title">Reports<\/h1>/);
  REPORT_VIEWS.forEach((entry) => {
    assert.doesNotMatch(entry.label, /\breport\b/i, entry.label);
  });
});

test("the report's board is the plan's: two tracks, and one collapsed rule for both", () => {
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const planBoard = STYLE.match(/^\.board\s*\{([^}]*)\}/m);
  assert.ok(planBoard, "the board rule is missing");
  // One board rule for both pages, so the report's content sits in the same
  // second track the timeline does, at the same rail width.
  assert.match(planBoard[1], /grid-template-columns:\s*minmax\(0, var\(--rail-w\)\) minmax\(0, 1fr\);/);
  assert.equal(STYLE.match(/html\[data-view="report"\] \.board\s*\{/), null,
    "the report overrides the board again");
  // Collapsed, the panel takes no width - the same single rule for the report.
  const collapsed = STYLE.match(/\.board\.is-collapsed\s*\{([^}]*)\}/);
  assert.ok(collapsed, "the collapsed track is missing");
  assert.match(collapsed[1], /grid-template-columns:\s*minmax\(0, 0px\) minmax\(0, 1fr\);/);
});

// A Filter matching nothing is the report's own empty state, taken before any
// model is built: no view has an empty state of its own to invent, the
// catalogue included.
test("a Filter matching nothing is the report's empty state, drawn before any view", () => {
  const reportRender = reportRenderSource();
  assert.ok(reportRender.length > 0, "renderReport is missing");
  const guard = reportRender.indexOf("filterIsEmpty(view)");
  assert.ok(guard > 0, "the report no longer asks whether the Filter left anything");
  assert.ok(reportRender.indexOf("buildEmptyState()") > guard,
    "the empty state is drawn after the guard, not by it");
  assert.ok(reportRender.indexOf("reportContent(view, data") > guard,
    "a view is built before the guard can replace it");
  assert.equal((reportRender.match(/buildEmptyState\(\)/g) || []).length, 1);
});

// The report page's own draw, cut at the rail's section: what renderReport
// builds and nothing of the builders beside it.
function reportRenderSource() {
  const app = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const start = app.indexOf("function renderReport() {");
  const end = app.indexOf("/* --- the report's rail");
  return start >= 0 && end > start ? app.slice(start, end) : "";
}

test("the panel lists the six reports and marks the one showing", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const nav = APP.slice(APP.indexOf("function drawReportNav() {"),
    APP.indexOf("function selectReportView("));
  assert.ok(nav.length > 0, "drawReportNav is missing");
  // One row per view from the report's own list, so the panel and the content
  // cannot drift, and the selected row marked the way the view switch marks the
  // current page.
  assert.match(nav, /REPORT_VIEWS\.forEach/);
  assert.match(nav, /item\.setAttribute\("aria-current", "true"\)/);
  assert.match(nav, /if \(entry\.key === reportView\)/);
  // The current row wears the switch's own treatment.
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const current = STYLE.match(/\.report-nav__item\[aria-current\]\s*\{([^}]*)\}/);
  assert.ok(current, "the selected row's rule is missing");
  assert.match(current[1], /background:\s*var\(--ink\);/);
  assert.match(current[1], /color:\s*var\(--canvas\);/);
});

/* --- the rail's focus, and the two other reads of it --------------------- */

// The keyboard ring is the keyboard's, and only the keyboard's press needs the
// focus put back on the redrawn row. "Focused" is not "keyboard": a mouse press
// focuses the button it lands on, so the rail's press has to say which it was -
// the click's own detail, 0 for the keyboard and non-zero for a pointer.
test("a pointer press on a view leaves focus where it is, and the keyboard's does not", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const nav = APP.slice(APP.indexOf("function drawReportNav() {"),
    APP.indexOf("function selectReportView("));
  assert.ok(nav.length > 0, "drawReportNav is missing");
  assert.match(flatSource(nav),
    /item\.addEventListener\("click", function \(e\) \{ selectReportView\(entry\.key, e\.detail === 0\); \}\)/);
  const select = functionSource(APP, "selectReportView");
  assert.ok(select.length > 0, "selectReportView is missing");
  // The decision is the press's own kind, never "something in the list has
  // focus"; the refocus then happens for the keyboard alone, and the ring it
  // draws stays the ring the keyboard needs.
  assert.doesNotMatch(select, /document\.activeElement/);
  assert.match(select, /if \(pressedWithKeyboard\) \{/);
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const ring = STYLE.match(/(^|\n):focus-visible\s*\{([^}]*)\}/);
  assert.ok(ring, "the global focus ring rule is missing");
  assert.match(ring[2], /outline:\s*2px solid var\(--ink\);/);
  assert.match(ring[2], /outline-offset:\s*2px;/);
});

// The app's two other reads of document.activeElement were checked for the same
// conflation and are right as they are: the filter's blur guard asks whether
// focus left the filter (an outside pointer is handled by its own pointerdown,
// and a suggestion's own mousedown keeps the input focused), and the sort
// menu's arrow keys start from the focused item in a keydown handler, which no
// pointer can reach.
test("the filter's guard and the menu's arrow keys ask about focus, and mean it", () => {
  const APP = flatSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"));
  assert.match(APP, /if \(!filterEl\.contains\(document\.activeElement\)\) hideSuggestions\(\);/);
  assert.match(APP, /var i = items\.indexOf\(document\.activeElement\);/);
});

test("one view is drawn at a time, and the selection decides which", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const reportRender = reportRenderSource();
  assert.ok(reportRender.length > 0, "renderReport is missing");
  // Every pivot and chart goes into the one section the selection names, and
  // the report's head carries no title or lead above it.
  const appends = reportRender.match(/box\.appendChild\(/g) || [];
  assert.equal(appends.length, 1, "renderReport appends more than its view");
  assert.doesNotMatch(reportRender, /report__head|report__title|report__lead/);
  assert.match(reportRender, /box\.appendChild\(reportViewSection\(model\)\);/);
  assert.doesNotMatch(reportRender, /reportProjectSection|reportPersonSection|reportTagSection/);
  // The switch hands back exactly one section, chosen by the stored selection.
  const chooser = APP.slice(APP.indexOf("function reportViewSection(model) {"),
    APP.indexOf("// The bucket headings every matrix shares"));
  assert.ok(chooser.length > 0, "reportViewSection is missing");
  ["by-person", "by-tag",
    "allocation", "tags-catalog", "tag-matrix"].forEach((key) => {
    assert.match(chooser, new RegExp(`reportView === "${key}"`), key + " has no section");
  });
  assert.doesNotMatch(chooser, /allocation-by-project/);
  assert.match(chooser, /return reportProjectSection\(model\);/);
});

/* --- the line under each view, and the one under its content --------------- */

// One function's source, from its own line to the next closing brace at column
// zero, so an assertion can be made of that builder alone.
function functionSource(APP, name) {
  const start = APP.indexOf("function " + name + "(");
  const end = start < 0 ? -1 : APP.indexOf("\n}\n", start);
  return end > start ? APP.slice(start, end + 3) : "";
}

// Whitespace collapsed, so a sentence split over two source lines still matches
// as the one sentence it renders as.
function flatSource(text) {
  return text.replace(/\s+/g, " ");
}

// The owner's own sentences, decided with him in #153. Each names only what its
// view's heading and column heads cannot say.
test("each view's heading carries its own sentence, in the owner's words", () => {
  const APP = flatSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"));
  const calls = {
    byPerson: 'reportSection(reportViewHeading("by-person", measure, null, planCurrency), sub, reportPersonControls())',

    // The chart's subtitle names the roof band, the allocation line, the
    // stats and the ruler, and follows whether the People-tag choice narrows it.
    allocation: 'reportSection(reportViewLabel("allocation"), sub)',
    // The catalogue's own sentence follows its mode: By tag names what a row
    // is and what a dash means, By record names what a record row lists.
    tagsCatalog: 'reportSection(reportViewLabel("tags-catalog"), sub, reportCatalogControls())',
    // The matrix's two figures lead, so the counts sit above the table rather
    // than in a foot: the sentence then names what a dash is.
    tagMatrix: 'reportSection(reportViewHeading("tag-matrix", null, level), sub, ' +
      'reportMatrixControls())'
  };
  Object.keys(calls).forEach((view) => {
    assert.ok(APP.includes(calls[view]), view + " does not carry its own sentence");
  });
  // The Tag catalog carries a defined sentence for By tag and for each active
  // By record level.
  const catalogSub = flatSource(functionSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"), "reportCatalogSection"));
  assert.match(catalogSub, /One table for People, one row per person listing every tag they carry; the chosen /);
  assert.match(catalogSub, /People tags decide which people match, and a person carrying none reads as none\./);
  assert.match(catalogSub, /One table for Projects, one row per project listing every tag it carries; the chosen /);
  assert.match(catalogSub, /Project tags decide which projects match, and a project carrying none reads as none\./);
  assert.match(catalogSub, /One table for Assignments, one row per assignment with its Person and Project and /);
  assert.match(catalogSub, /every tag it carries; the chosen Assignment tags decide which assignments match, and /);
  assert.match(catalogSub, /one carrying none reads as none\./);
  assert.match(catalogSub, /One row per tag in use, key and all, with how many people, projects and assignments/);
  assert.match(catalogSub, /a dash is a level the tag never appears at\./);
  const personSub = flatSource(functionSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"), "reportPersonSection"));
  assert.match(personSub, /var measure = reportPersonMeasure;/);
  assert.match(personSub, /var allocation = measure === "allocation";/);
  assert.match(personSub, /var filter = model\.personFilter \|\| \{ active: false, state: "all" \};/);
  assert.match(personSub, /One row per matching person, their share of what they offer in each/);
  assert.match(personSub, /Total is the matching FTE-days over the matching people's offer, Of plan is those days/);
  assert.match(personSub, /One row per person, their share of what they offer in each/);
  assert.match(personSub, /Total is their own-offer share over the period, Of plan is their share of the plan's/);
  assert.match(personSub, /One row per matching person, their FTE-days in each/);
  assert.match(personSub, /Total is the matching rows' FTE-days, Of plan is those days over the plan's total/);
  assert.match(personSub, /One row per person, their FTE-days in each/);
  assert.match(personSub, /Of offer is their FTE-days against the FTE-days they offer over the period/);
  // Utilisation has a defined sentence for the unfiltered
  // plan and for the matching People, describing the roof band, the allocation
  // line, the stats and the ruler, with the bucket word from the zoom.
  const allocationSub = flatSource(functionSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"), "reportAllocationSection"));
  assert.match(allocationSub, /var chart = model\.allocationChart;/);
  assert.match(allocationSub, /var filter = chart\.filter;/);
  assert.match(allocationSub, /Offered capacity is the quiet roof band and allocated work the line beneath it for the people/);
  assert.match(allocationSub, /the stats below give their period totals, and the ruler reads each/);
  assert.match(allocationSub, /Offered capacity is the quiet roof band and allocated work the line beneath it; the stats below/);
  assert.match(allocationSub, /give the plan's period totals, and the ruler reads each/);
  assert.match(allocationSub, /bar\.appendChild\(reportTagSplit\(\["people"\]\)\);/);
  assert.match(allocationSub, /if \(filter\.offered === 0\) \{\s*body\.appendChild\(reportMatrixNoTags\("people"\)\);/);
  assert.match(allocationSub, /body\.appendChild\(reportPersonEmpty\(filter\.state\)\);/);
  assert.match(allocationSub, /body\.appendChild\(reportAllocationCard\(chart, model\)\);/);
  assert.match(allocationSub, /body\.appendChild\(reportAllocationStats\(chart\.stats\)\);/);
  assert.ok(allocationSub.indexOf("reportAllocationCard(chart, model)") <
    allocationSub.indexOf("reportAllocationStats(chart.stats)"),
    "the stats strip sits above the chart card");
  // The merged By project page carries a subtitle per mode and measure under its
  // dynamic heading: the compact table in Table mode, the one stacked chart in
  // Area mode, never borrowing the table's wording in Area mode.
  const projectSub = flatSource(functionSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"), "reportProjectSection"));
  assert.match(projectSub, /var subject = filter\.active \? "matching projects" : "delivery projects";/);
  assert.match(projectSub, /var rowSubject = filter\.active \? "matching project" : "project";/);
  assert.match(projectSub, /if \(reportProjectMode === "area"\) \{ sub = allocation \? "One stacked area chart of the " \+ subject \+ " in table order, each band a " \+ "project's share of the capacity the plan offers in each " \+ reportBucketWord\(\)/);
  assert.match(projectSub, /"; the stack reaches " \+ \(filter\.active \? "the matching projects' share of offered capacity" : "plan utilisation"\) \+ ", above 100% is over-allocation, a bucket with no capacity reads as no " \+ "capacity, and the ruler or hover gives exact shares\."/);
  assert.match(projectSub, /: "One stacked area chart of the " \+ subject \+ " in table order, each band a " \+ "project's FTE-days in each " \+ reportBucketWord\(\) \+ "; the stack reaches " \+ \(filter\.active \? "the matching projects' total" : "the plan total"\) \+ ", and the ruler or hover gives exact bucket and project figures\."/);
  assert.match(projectSub, /sub = allocation \? "One row per " \+ rowSubject \+ ", showing each project's share of the capacity the " \+ "plan offers in each " \+ reportBucketWord\(\)/);
  assert.match(projectSub, /"offered over the period, Of plan is its share of the plan's total FTE-days, and " \+ "above 100% is over-allocation\."/);
  assert.match(projectSub, /: "One row per " \+ rowSubject \+ ", its FTE-days in each " \+ reportBucketWord\(\) \+ "; Total is its FTE-days over the period and Of plan is its share of the plan's " \+ "total FTE-days\."/);
  const projectAreaBranch = projectSub.slice(projectSub.indexOf('if (reportProjectMode === "area")'), projectSub.indexOf("} else {"));
  assert.ok(projectAreaBranch.length > 0, "the By project Area subtitle branch is missing");
  assert.doesNotMatch(projectAreaBranch, /\brows?\b|\bcolumns?\b|Of plan|\bTotal\b/);
  // The merged By tag page carries a subtitle per mode and measure under its
  // dynamic heading: the table cards' rows, Total and Of plan in Table mode,
  // the chart cards and their bands in Area mode.
  const tagSub = flatSource(functionSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"), "reportTagSection"));
  assert.match(tagSub, /Stacked area charts per people key, one band per selected people tag/);
  assert.match(tagSub, /its share of the whole-plan offered capacity in each/);
  assert.match(tagSub, /Stacked area charts per key, one band per selected project tag/);
  assert.match(tagSub, /share of the capacity the plan offers in each/);
  assert.match(tagSub, /the stack reaches plan utilisation, above 100% is over-allocation/);
  assert.match(tagSub, /the planned FTE-days of the people carrying it in each/);
  assert.match(tagSub, /project FTE-days carrying it in each/);
  assert.match(tagSub, /One row per people tag, showing each tag's share of the whole-plan offered capacity/);
  assert.match(tagSub, /One row per project tag, showing each tag's share of the capacity the plan offers/);
  assert.match(tagSub, /One row per people tag, splitting each Person's planned FTE-days across that key's/);
  assert.match(tagSub, /One row per project tag, splitting each Project's FTE-days across that key's tags/);
  assert.match(tagSub, /above 100% is over-allocation\./);
  assert.match(tagSub, /var people = reportTagLevel === "people";/);
  assert.match(tagSub, /bar\.appendChild\(reportTagSplit\(levels, scope\)\);/);
  // The dynamic bucket word is still the zoom's own label, in the sentence's case.
  assert.match(APP, /function reportBucketWord\(\) \{ return reportBucketLabel\(reportZoom\)\.toLowerCase\(\); \}/);
});

test("the line under the content says absences are left out, on the views it is true of", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // One line, defined once, so the views that carry it cannot drift apart on it.
  assert.equal((APP.match(/"Absences are left out\."/g) || []).length, 1,
    "the absences line is defined more than once or not at all");
  // Appended where each view that leaves absences out builds its content: the
  // four figure views and the Tag catalog, whose By tag counts and By record
  // rows both exclude absence records. Below that content, never between it
  // and the heading.
  const figures = {
    reportProjectSection: "section.appendChild(table)",
    reportPersonSection: "reportTable(headers, rows",
    reportTagSection: "reportTagTableCards(model, split, headers, measure)",
    reportAllocationSection: "body.appendChild(reportAllocationStats(chart.stats))",
    reportCatalogSection: "reportTable(headers, rows, \"catalog\")"
  };
  Object.keys(figures).forEach((name) => {
    const source = functionSource(APP, name);
    assert.ok(source.length > 0, name + " is missing");
    assert.match(source, /section\.appendChild\(reportAbsencesNote\(\)\);/, name);
    assert.ok(source.lastIndexOf("reportAbsencesNote()") > source.indexOf(figures[name]),
      name + " puts the absences line above its content");
  });
  // The Tag matrix counts carriers of tags, not figures net of absences, so it
  // carries no line at any level.
  const tagMatrix = functionSource(APP, "reportTagMatrixSection");
  assert.ok(tagMatrix.length > 0, "reportTagMatrixSection is missing");
  assert.doesNotMatch(tagMatrix, /reportAbsencesNote\(/, "the Tag matrix carries the absences line");
  assert.equal((APP.match(/section\.appendChild\(reportAbsencesNote\(\)\);/g) || []).length, 5,
    "a view appends the absences line twice, or one does not append it");
  // The line wears the sub line's quiet treatment rather than the browser's
  // default paragraph, and the sub keeps its own class for its own place.
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const note = STYLE.match(/\.report__sub,\s*\.report__note\s*\{([^}]*)\}/);
  assert.ok(note, "the absences line has no style of its own");
  assert.match(note[1], /font-size: var\(--fs-data\);/);
  assert.match(note[1], /color: var\(--ink-soft\);/);
});

test("a report subtitle reserves two rows and leaves the absences note alone", () => {
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  // One row or two, the subtitle always holds the height of two rows so a
  // shorter measure or mode cannot move the content below it.
  const sub = STYLE.match(/(?:^|\n)\.report__sub\s*\{([^}]*)\}/);
  assert.ok(sub, "the subtitle has no reserved-height style of its own");
  assert.match(sub[1], /line-height: 1\.45;/);
  assert.match(sub[1], /min-height: 2\.9em;/);
  // The absences note keeps its own single row, sharing only the quiet colour
  // and size treatment.
  const shared = STYLE.match(/\.report__sub,\s*\.report__note\s*\{([^}]*)\}/);
  assert.ok(shared, "the shared note treatment is missing");
  assert.doesNotMatch(shared[1], /min-height/);
  assert.doesNotMatch(shared[1], /line-height/);
});

test("no view still carries the machinery the new lines replaced", () => {
  const APP = flatSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"));
  [
    "with the tags an even split divides them over",
    "so the tag totals reconcile with the plan",
    "so the totals reconcile with the plan",
    "against what they offer over the period",
    "'s allocation against the capacity the plan offers",
    "Each project's FTE-days in every",
    "Each person's FTE-days in every",
    // The caption's old claim: it named a week the report never counts, and a
    // year-long zoom disproves it.
    "not of a full week"
  ].forEach((old) => {
    assert.equal(APP.includes(old), false, "the old wording is still there: " + old);
  });
});

test("every table marks the column its row totals land in", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const column = APP.match(/var REPORT_TOTAL_COL = "([^"]+)";/);
  assert.ok(column, "the marked column's class is missing");
  assert.match(column[1], /\breport-table__total\b/);
  // The header over the marked column is marked too: a heading over a marked
  // column is not a plain one singled out by a stray line.
  const heads = {
    reportPersonSection: ["Total", "byPerson", "reportPersonSection"]
  };
  Object.keys(heads).forEach((name) => {
    const pivot = functionSource(APP, name);
    assert.ok(pivot.length > 0, name + " is missing");
    assert.match(pivot, new RegExp('text: "' + heads[name][0] + '",\\s*cls: REPORT_TOTAL_COL,\\s*title: '),
      name + " leaves its column's header unmarked");
    const rows = functionSource(APP, heads[name][2]);
    assert.ok(rows.length > 0, heads[name][2] + " is missing");
    assert.equal((rows.match(/reportTotalCell\(r\.total\)/g) || []).length, 1,
      name + " does not mark its rows' totals");
    assert.match(rows, new RegExp("reportTotalCell\\(model\\." + heads[name][1] + "\\.total\\.total\\)"),
      name + " does not mark the Total row's own cell");
    assert.doesNotMatch(rows, /report-row--total[^\n]*report-table__total/);
  });
  // The merged By project section marks its header and swaps the same cell rule
  // with the active measure.
  const project = functionSource(APP, "reportProjectSection");
  assert.ok(project.length > 0, "reportProjectSection is missing");
  assert.match(project, /text: "Total",\s*cls: REPORT_TOTAL_COL,\s*title: allocation \? REPORT_TOTAL_ALLOC_TITLE : cost \? REPORT_TOTAL_COST_TITLE : REPORT_TOTAL_FTE_TITLE/);
  assert.match(project, /cells\.push\(reportShareCell\(r\.total, true\)\);/);
  assert.match(project, /cells\.push\(reportCostTotalCell\(r, COST_PROJECT_PARTIAL_TITLE\)\);/);
  assert.match(project, /cells\.push\(reportTotalCell\(r\.total\)\);/);
  assert.match(project, /totalCells\.push\(reportShareCell\(source\.total\.total, true\)\);/);
  assert.match(project, /totalCells\.push\(reportCostTotalCell\(source\.total, COST_PROJECT_PARTIAL_TITLE\)\);/);
  assert.match(project, /totalCells\.push\(reportTotalCell\(source\.total\.total\)\);/);
  // The merged By tag section marks its header, and its table-card helper marks
  // the totals through one totalCell rule (the Allocation measure swaps in
  // reportShareCell for the same cells).
  const tag = functionSource(APP, "reportTagSection");
  assert.ok(tag.length > 0, "reportTagSection is missing");
  assert.match(tag, /text: "Total",\s*cls: REPORT_TOTAL_COL,\s*title:/);
  const cards = functionSource(APP, "reportTagTableCards");
  assert.ok(cards.length > 0, "reportTagTableCards is missing");
  assert.match(cards, /if \(allocation\) return reportShareCell\(row\.total, true\);/);
  assert.match(cards, /totalCell\(block\.total\)/);
  assert.match(cards, /totalCell\(planTotalModel\)/);
  assert.match(cards, /reportCostTotalCell\(row\)/);
  assert.match(cards, /reportTotalCell\(row\.total\)/);
});

test("partial Cost marks lead their figure in tables and the stack", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const costCell = functionSource(APP, "reportCostCell");
  const percentCell = functionSource(APP, "reportPercentCostCell");
  const stack = functionSource(APP, "drawStack");
  [costCell, percentCell].forEach((source, i) => {
    const name = i === 0 ? "reportCostCell" : "reportPercentCostCell";
    assert.ok(source.length > 0, name + " is missing");
    const markAt = source.indexOf("box.appendChild(mark);");
    const textAt = source.indexOf("box.appendChild(document.createTextNode(text));");
    assert.ok(markAt > -1 && textAt > markAt, name + " does not put the partial mark before the figure");
  });
  const stackMarkAt = stack.indexOf("days.appendChild(mark);");
  const stackTextAt = stack.indexOf("days.appendChild(document.createTextNode(compactCost));");
  assert.ok(stackMarkAt > -1 && stackTextAt > stackMarkAt,
    "drawStack does not put the partial mark before the figure");
  assert.match(stack, /COST_PARTIAL_MARK \+ " " \+ exactCost/);
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const mark = STYLE.match(/(?:^|\n)\.partial-mark\s*\{([^}]*)\}/);
  assert.ok(mark, "the partial mark rule is missing");
  assert.match(mark[1], /margin-right:\s*2px;/);
  assert.doesNotMatch(mark[1], /margin-left:/);
});

test("all three tables head their share column Of plan", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // The owner renamed the head so both denominators are named rather than one,
  // so no copy of either old head may survive anywhere in the app.
  ["Share of plan", "% of offer", '{ text: "Share"'].forEach((old) => {
    assert.equal(APP.includes(old), false, "the old head is still there: " + old);
  });
  const heads = {
    reportProjectSection: "byProject",
    reportPersonSection: "byPerson",
    reportTagSection: "byTag"
  };
  Object.keys(heads).forEach((name) => {
    const pivot = functionSource(APP, name);
    assert.ok(pivot.length > 0, name + " is missing");
    // The head keeps the figures' class, so the column stays right-aligned,
    // and carries the one Of plan hover definition in both measures.
    assert.equal((pivot.match(/\{ text: "Of plan", cls: "report-table__num", title: cost \? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE \}/g) || []).length, 1,
      name + " does not head its share column Of plan");
  });
  // Three tables, so three heads of plan and no fourth table that missed it.
  assert.equal((APP.match(/\{ text: "Of plan", cls: "report-table__num", title: cost \? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE \}/g) || []).length, 3);
  // Only the by-person table carries the second denominator, and it names it the
  // same way, so the pair reads as the two fractions it is.
  const person = functionSource(APP, "reportPersonSection");
  assert.equal((person.match(/\{ text: "Of offer", cls: "report-table__num"/g) || []).length, 1,
    "the by-person table does not head its second percentage Of offer");
  assert.equal((APP.match(/"Of offer"/g) || []).length, 1, "Of offer appears outside the one head");
});

test("all three tables head their total column Total", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.equal(APP.includes('{ text: "FTE-days", cls: REPORT_TOTAL_COL }'), false,
    "the by-person table still heads its total column with the unit");
  const tables = ["reportProjectSection", "reportPersonSection", "reportTagSection"];
  tables.forEach((name) => {
    const pivot = functionSource(APP, name);
    assert.ok(pivot.length > 0, name + " is missing");
    assert.equal((pivot.match(/text: "Total",\s*cls: REPORT_TOTAL_COL,\s*title:/g) || []).length, 1,
      name + " does not head its total column Total");
  });
  // Three tables, three heads: no fourth table and no drift back to the unit.
  assert.equal((APP.match(/text: "Total",\s*cls: REPORT_TOTAL_COL,\s*title:/g) || []).length, 3);
});

test("table column heads explain Total and Of plan on hover", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // The one definition of each hover text, so every measure and table shares it.
  assert.match(APP, /var REPORT_TOTAL_FTE_TITLE = "Total FTE-days over the period\.";/);
  assert.match(APP, /var REPORT_TOTAL_ALLOC_TITLE = "Share of the capacity the plan offers over the period; 100% is full capacity and above 100% is over-allocation\.";/);
  assert.match(APP, /var REPORT_TOTAL_OFFER_TITLE = "Share of what is offered over the period; a row is the person's own offer, Total is the matching people's offer, and above 100% is over-allocation\.";/);
  assert.match(APP, /var REPORT_OF_PLAN_TITLE = "Share of the plan's total FTE-days\.";/);
  assert.match(APP, /var REPORT_OF_OFFER_TITLE = "The person's FTE-days against the FTE-days they offer over the period";/);
  // By person chooses its Total hover with the active measure and carries the
  // one shared definitions of Of plan and Of offer.
  const personHead = functionSource(APP, "reportPersonSection");
  assert.match(personHead, /title: allocation \? REPORT_TOTAL_OFFER_TITLE : cost \? REPORT_TOTAL_COST_TITLE : REPORT_TOTAL_FTE_TITLE/);
  assert.match(personHead, /text: "Of plan", cls: "report-table__num", title: cost \? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE/);
  assert.match(personHead, /text: "Of offer", cls: "report-table__num", title: cost \? REPORT_OF_OFFER_COST_TITLE : REPORT_OF_OFFER_TITLE/);
  // Both merged views with a mode choose their Total hover with the active
  // measure and share the one Of plan definition.
  ["reportProjectSection", "reportTagSection"].forEach((name) => {
    const table = functionSource(APP, name);
    assert.match(table, /title: allocation \? REPORT_TOTAL_ALLOC_TITLE : cost \? REPORT_TOTAL_COST_TITLE : REPORT_TOTAL_FTE_TITLE/, name);
    assert.match(table, /text: "Of plan", cls: "report-table__num", title: cost \? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE/, name);
  });
  // The table builder puts a head's title on the th itself, where hover finds
  // it, and describes that same copy off-screen for focus and assistive tech.
  const table = functionSource(APP, "reportTable");
  assert.match(table, /th\.title = h\.title;/);
  assert.match(table, /describe\(th, h\.title\);/);
});

test("every report view passes a defined subtitle to reportSection", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // reportSection always draws the subtitle paragraph, never conditionally.
  const section = APP.slice(APP.indexOf("function reportSection(title, sub, controls) {"),
    APP.indexOf("/* The line under a figure view's content"));
  assert.ok(section.length > 0, "reportSection is missing");
  assert.doesNotMatch(section, /if \(sub\)/);
  assert.match(section, /var note = el\("p", "report__sub"\);/);
  assert.match(section, /note\.textContent = sub;/);
  // Every view builder, and both By tag measure branches, passes a sentence.
  const builders = {
    reportProjectSection: /reportSection\(reportViewHeading\("by-project", measure, null, planCurrency\), sub, reportProjectControls\(\)\);/,
    reportPersonSection: /reportSection\(reportViewHeading\("by-person", measure, null, planCurrency\), sub, reportPersonControls\(\)\);/,
    reportTagSection: /reportSection\(reportViewHeading\("by-tag", measure, null, planCurrency\), sub, reportTagControls\(\)\);/,
    reportAllocationSection: /reportSection\(reportViewLabel\("allocation"\), sub\);/,
    reportCatalogSection: /reportSection\(reportViewLabel\("tags-catalog"\), sub, reportCatalogControls\(\)\);/,
    reportTagMatrixSection: /reportSection\(reportViewHeading\("tag-matrix", null, level\), sub,\s*reportMatrixControls\(\)\);/
  };
  Object.keys(builders).forEach((name) => {
    const source = functionSource(APP, name);
    assert.ok(source.length > 0, name + " is missing");
    assert.match(source, builders[name], name + " has no defined subtitle");
  });
  // Both By project measures carry their own full sentence in both modes.
  const project = flatSource(functionSource(APP, "reportProjectSection"));
  assert.match(project, /if \(reportProjectMode === "area"\) \{ sub = allocation \? "One stacked area chart of the " \+ subject/);
  assert.match(project, /: "One stacked area chart of the " \+ subject \+ " in table order, each band a " \+ "project's FTE-days/);
  assert.match(project, /sub = allocation \? "One row per " \+ rowSubject \+ ", showing each project's share of the capacity/);
  assert.match(project, /: "One row per " \+ rowSubject \+ ", its FTE-days in each " \+ reportBucketWord\(\)/);
  // Both By tag measures carry their own full sentence in both modes, not only
  // the FTE-days Table one.
  const tag = flatSource(functionSource(APP, "reportTagSection"));
  assert.match(tag, /if \(reportTagMode === "area"\) \{ if \(allocation\) \{ sub = people \? "Stacked area charts per people key/);
  assert.match(tag, /Stacked area charts per key, one band per selected project tag/);
  assert.match(tag, /One row per people tag, splitting each Person's planned FTE-days/);
  assert.match(tag, /One row per project tag, splitting each Project's FTE-days/);
  assert.match(tag, /above 100% is over-allocation\./);
  // Six view calls plus the definition itself, no call left without a subtitle.
  assert.equal((APP.match(/var section = reportSection\(/g) || []).length, 6);
});

/* --- the by-tag head is two rows of chips (issue #175) -------------------- */

test("the by-tag head offers two flat rows of chips, keys over tags", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const head = functionSource(APP, "reportTagSplit");
  assert.ok(head.length > 0, "reportTagSplit is missing");
  // The two rows come from the one function that says what a key is and the one
  // that says what is offered, both told the levels the view reads, so a wider
  // view widens the chips there alone. The keys are drawn first and the tags
  // under them.
  assert.match(head, /var keys = tagKeyGroups\(data, levels\);/);
  assert.match(head, /var offered = tagChoices\(data, levels\);/);
  assert.ok(head.indexOf("report-tags--keys") < head.indexOf("report-tags--tags"),
    "the tag row is drawn above the key row");
  assert.equal((head.match(/report-tags--(keys|tags)/g) || []).length, 2, "the head is not two rows");
  // Keyless tags are chips in the tag row only: no key chip stands for them,
  // and no grouping heading is drawn at all.
  assert.equal(/No key|UNTYPED|"" tags/.test(head), false, "a keyless key chip is still drawn");
  assert.equal(/report-tags__(group|key|keyname|count|tag|label)"/.test(head), false,
    "a grouping heading or its count is still drawn");
  // No checkbox anywhere: the chip is the control.
  assert.equal(/checkbox|createElement\("input"\)|type = "input"/.test(head), false,
    "the choose-the-tags control is still a checkbox");
  // A key's chip ticks or clears its whole group, a tag's own chip one tag, and
  // either way the write replaces the plan's own set of tags.
  assert.match(head, /return tagToggled\(selected, group\.tags\);/);
  assert.match(head, /return tagToggled\(selected, \[tag\]\);/);
  // The choice records what is OFF, so a press writes the tags the row leaves
  // out - and only the part of that list its own levels can offer, with the
  // By tag People level keeping its own off list beside the shared one.
  assert.match(head, /var shared = \{ off: nextTagOff\(data, levels, next\) \};/);
  assert.match(head, /own\.byTagPeopleOff = nextTagOff\(data, levels, next, scope\);/);
  // The old dropdown and the ticks it became are gone, from the script and
  // from the stylesheet both.
  ["report-split__select", "Choose a key", "tagSplitSuggestions", "report-split__field",
    "report-tags__label", "Split by"].forEach((old) => {
    assert.equal(APP.includes(old), false, "the old head is still there: " + old);
  });
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  [".report-split", ".report-tags__label", ".report-tags__group", ".report-tags__key",
    ".report-tags__count", ".report-tags__tag", ".report-tags input"].forEach((old) => {
    assert.equal(STYLE.includes(old), false, "the old head's rules are still there: " + old);
  });
});

test("a key's chip state is derived from its tags, and none is stored", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const head = functionSource(APP, "reportTagSplit");
  assert.match(head, /tagKeyState\(group\.tags, selected\)/);
  // Two states and no third: a key is selected when all of its tags are, and
  // is drawn as not selected for every other reading of them.
  assert.match(head, /state\.all \? "on" : "off"/);
  // A tag chip is selected by the tag row's own set, which is the truth the
  // key's state is read from.
  assert.match(head, /selected\.indexOf\(tag\) !== -1 \? "on" : "off"/);
  // No key state is ever written: the plan stores the tag set alone.
  assert.equal(APP.includes("tagSplit: { key"), false, "a key is still written to the plan");
});

/* --- an All chip in each row (issue #348) -------------------------------- */

test("each chip row opens with an All chip over the whole of what it offers", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const head = functionSource(APP, "reportTagSplit");
  // One All at the front of each row: the Keys row's covers every keyed tag,
  // the Tags row's every tag the view offers, keyless ones included.
  assert.equal((head.match(/"All"/g) || []).length, 1, "the All chip's label is drawn more than once");
  assert.match(head, /allChip\(keysRow, tagKeyedTags\(data, levels\), "Select or clear every keyed tag"\);/);
  assert.match(head, /allChip\(tagsRow, offered, "Select or clear every tag"\);/);
  // Drawn before the row's own chips, so it is the first chip in the line: a
  // whole row is switched without scrolling past every chip.
  assert.ok(head.indexOf("allChip(keysRow") < head.indexOf("keysRow.appendChild(choice(group.key"),
    "the All chip is not the first chip of the Keys row");
  assert.ok(head.indexOf("allChip(tagsRow") < head.indexOf("tagsRow.appendChild(choice(tag, slot"),
    "the All chip is not the first chip of the Tags row");
  // The same chip as its neighbours, from the one chip function, and with no
  // colour of its own.
  assert.match(head, /function allChip\(rowEl, tags, name\) \{/);
  assert.match(head, /rowEl\.appendChild\(choice\("All", null, /);
  // No second clearing control beside it and no new state: pressing All twice is
  // the same thing once more.
  assert.equal(head.includes('"none"'), false, "a second clearing chip is drawn beside All");
});

test("the All chip is the first chip appended to each row", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const head = functionSource(APP, "reportTagSplit");
  // Read the row's draws in the order the function appends them: the All chip
  // first, then the row's own chips - for both rows the head offers.
  [["keysRow", "keysRow.appendChild(choice(group.key"], ["tagsRow", "tagsRow.appendChild(choice(tag, slot"]]
    .forEach(([rowName, firstOwn]) => {
      const all = head.indexOf("allChip(" + rowName);
      const own = head.indexOf(firstOwn);
      assert.notEqual(all, -1, rowName + " draws no All chip");
      assert.notEqual(own, -1, rowName + " draws no chip of its own");
      assert.ok(all < own, rowName + " draws its All chip after its own chips");
    });
});

test("an All chip reads the off list and writes only the off list", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const head = functionSource(APP, "reportTagSplit");
  // Pressed means nothing in the row is off, unpressed means something is - the
  // same question a key chip asks of its own tags, asked of its whole row.
  assert.match(head, /choice\("All", null, tagKeyState\(tags, selected\)\.all \? "on" : "off",/);
  // The press is the tags toggled over the row's set: wholly on, it clears the
  // set; and with anything in the set off, even one tag, it turns the whole set
  // back on. A partly cleared row clears rather than clearing the rest.
  assert.match(head, /return tagToggled\(selected, tags\);/);
  // Every chip still writes one tagSplit patch, and no chip stores its state:
  // nothing here writes key, all or none.
  assert.equal((head.match(/api\("PATCH", "\/api\/plan", patch\)/g) || []).length, 1,
    "the tag choice is not written through one patch");
  assert.match(head, /var shared = \{ off: nextTagOff\(data, levels, next\) \};/);
  assert.match(head, /own\.byTagPeopleOff = nextTagOff\(data, levels, next, scope\);/);
  assert.equal(/tagSplit: \{[^}]*\b(key|all|none)\b/.test(head), false,
    "a second field is written beside the off list");
});

test("the two rows are named inline, so the chooser gains no height", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const head = functionSource(APP, "reportTagSplit");
  // Each row is its name and its chips together, built once for both rows.
  assert.match(head, /var keysRow = row\("Keys", "report-tags--keys"\);/);
  assert.match(head, /var tagsRow = row\("Tags", "report-tags--tags"\);/);
  assert.match(head, /var label = el\("span", "report-taghead__label"\);/);
  assert.ok(head.indexOf("line.appendChild(label)") < head.indexOf("line.appendChild(chips)"),
    "the name is drawn after its chips");
  // The row is a flex line: the name cannot shrink or wrap, and the chips take
  // the rest of the line and wrap inside it. A name that could wrap would take
  // a line of its own and grow the chooser by a line.
  const line = STYLE.match(/\.report-taghead__row\s*\{([^}]*)\}/);
  assert.ok(line, "the named row has no rule of its own");
  assert.match(line[1], /display: flex;/);
  assert.match(line[1], /align-items: baseline;/);
  const label = STYLE.match(/\.report-taghead__label\s*\{([^}]*)\}/);
  assert.ok(label, "the row's name has no rule of its own");
  assert.match(label[1], /flex: none;/);
  assert.equal(/white-space/.test(label[1]), false,
    "the name is held to one line by its flex item, not by nowrap");
  const chips = STYLE.match(/\.report-taghead__row \.report-tags\s*\{([^}]*)\}/);
  assert.ok(chips, "the chips in a named row have no rule of their own");
  assert.match(chips[1], /flex: 1 1 auto;/);
  assert.match(chips[1], /min-width: 0;/);
  // The name wears the small label the report's column heads wear, so it reads
  // as a name rather than as the first chip of its row.
  assert.match(label[1], /font-size: var\(--fs-axis\);/);
  assert.match(label[1], /color: var\(--ink-soft\);/);
  assert.match(label[1], /text-transform: uppercase;/);
  assert.match(label[1], /letter-spacing: 0\.02em;/);
});

test("the two chip rows draw one chip, not two drawings", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const chip = functionSource(APP, "reportTagChip");
  assert.ok(chip.length > 0, "reportTagChip is missing");
  // The states ride on the one chip: data-state for the drawing, aria-pressed
  // for the reading, so a chip's state is a property of the element rather than
  // a second kind of chip with its own colour.
  assert.match(chip, /chip\.setAttribute\("data-state", choice\.state\);/);
  assert.match(chip, /chip\.setAttribute\("aria-pressed",/);
  // Two values, not three: a pressed chip says so and every other state says
  // not pressed, because there is no third state left to read.
  assert.match(chip, /choice\.state === "on" \? "true" : "false"/);
  assert.match(chip, /choice \? el\("button", "report-tag report-tag--choice"\) : el\("span", "report-tag"\)/);
  // The swatch is the only thing that carries a tag's colour: the chip itself
  // sets no fill, so every selected chip fills alike.
  assert.match(chip, /swatch\.style\.background = activeColour\(slot\);/);
  assert.equal(/--tag-fill|--tag-ink/.test(chip), false, "a chip still sets a fill per tag");
  assert.equal(/setProperty\(/.test(chip), false, "the chip still sets a colour of its own");
  // One drawing, one caller: the chip rows build every chip through this
  // function, and nothing else builds a `.report-tag`.
  assert.match(functionSource(APP, "reportTagSplit"), /return reportTagChip\(tag, slot, \{/);
  assert.equal((APP.match(/el\("span", "report-tag"\)/g) || []).length, 1,
    "a second chip drawing is built beside reportTagChip");
});

test("the chip takes its width from its text in the chooser", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const tag = STYLE.match(/\.report-tag\s*\{([^}]*)\}/);
  assert.ok(tag, "the chip has no rule of its own");
  // A chip that cannot shrink keeps its own width rather than being squeezed
  // to a column and wrapping its label.
  assert.match(tag[1], /flex: none;/);
  assert.match(tag[1], /white-space: nowrap;/);
  // One rule for the list of chips, which both chip rows share.
  assert.equal((STYLE.match(/^\.report-tags\s*\{/gm) || []).length, 1,
    "the list of chips is styled more than once");
  assert.match(STYLE, /\.report-taghead\s*\{/);
  assert.match(functionSource(APP, "reportTagSplit"), /el\("div", "report-taghead"\)/);
});

test("a selected chip's fill is the app's ink, whatever colour its tag has", () => {
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const on = STYLE.match(/\.report-tag--choice\[data-state="on"\]\s*\{([^}]*)\}/);
  const off = STYLE.match(/\.report-tag--choice\s*\{([^}]*)\}/);
  assert.ok(on, "a selected chip has no rule of its own");
  assert.ok(off, "the chip's resting state has no rule of its own");
  // One fill for every selected chip - the app's ink, which is what a tag with
  // no colour always filled with - so a coloured tag and a plain one are
  // selected in the same way. The paper is the label ink on that fill.
  assert.match(on[1], /background: var\(--ink\);/);
  assert.match(on[1], /border-color: var\(--ink\);/);
  assert.match(on[1], /color: var\(--canvas\);/);
  // No per-tag fill is left for a rule to read: the swatch carries the colour
  // and nothing else does.
  assert.equal(/--tag-fill|--tag-ink/.test(STYLE), false, "a per-tag fill is still styled");
});

test("a chip has two states, and no partial one is drawn or set", () => {
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.equal(/data-state="some"/.test(STYLE + APP), false, "a partial chip state is still drawn");
  assert.equal(/state\.some/.test(APP), false, "a key still reads a partial state");
  assert.equal(/"mixed"/.test(APP), false, "a chip still reports a mixed press");
  // The chip is selected or it is not: those are the only two states any rule
  // or any attribute draws on.
  const states = [...STYLE.matchAll(/\.report-tag--choice\[data-state="([a-z]+)"\]/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(states)].sort(), ["off", "on"]);
});

test("the Tags chips scroll inside a bounded three-row box while the Keys row stays fixed", () => {
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const tags = STYLE.match(/\.report-taghead__row \.report-tags--tags\s*\{([^}]*)\}/);
  assert.ok(tags, "the Tags chips have no scrollport rule of their own");
  assert.match(tags[1], /max-height: var\(--chooser-h\);/);
  assert.match(tags[1], /overflow-y: auto;/);
  assert.match(tags[1], /overflow-x: hidden;/);
  // The Keys row and the Tags scrollport sit inside a plain flow list, so the
  // Keys row is outside the scrollport and cannot scroll with the Tags chips.
  const list = STYLE.match(/\.report-taghead__list\s*\{([^}]*)\}/);
  assert.ok(list, "the chooser list has no rule of its own");
  assert.doesNotMatch(list[1], /max-height|overflow/);
  // The cap is three chip rows including the two row gaps, stated once so the
  // Tags scrollport and the table below it cannot disagree.
  const token = STYLE.match(/--chooser-h:\s*([0-9.]+)rem;/);
  assert.ok(token, "the chooser's cap is not a rem token");
  const px = Number(token[1]) * 16;
  assert.ok(px >= 48 && px <= 72, "the chooser's cap is " + px + "px, not about three lines");
});

test("an empty selection says so, in the view's own words", () => {
  const APP = flatSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"));
  assert.match(APP, /"Nothing is selected yet - tick the tags the rows should split by\."/);
  const head = functionSource(fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8"), "reportTagSection");
  assert.ok(head.length > 0, "reportTagSection is missing");
  assert.match(head, /if \(!split\) \{/);
});

test("a share past the person's own offer reads as over-allocation", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const cell = functionSource(APP, "reportShareCell");
  assert.ok(cell.length > 0, "reportShareCell is missing");
  // The mark is decided on the same whole figure the cell prints, as the grid
  // decides it for a row head's assigned figure, so a 101% cell can never be
  // left plain and a printout can never disagree with its own colour.
  assert.match(cell, /var shown = reportSharePercent\(value\);/);
  assert.match(cell, /if \(shown === null\) return \{ text: "-", cls: cls \};/);
  assert.match(cell, /shown > 100 \? cls \+ " is-over" : cls/);
  // Every Allocation bucket cell, each row's Total and the Total row's own
  // cells take it: the pressure the view exists to show is marked wherever it
  // appears.
  const table = functionSource(APP, "reportPersonSection");
  assert.ok(table.length > 0, "reportPersonSection is missing");
  assert.match(table, /r\.allocCells\.forEach\(function \(v\) \{ cells\.push\(reportShareCell\(v\)\); \}\);/);
  assert.match(table, /cells\.push\(reportShareCell\(r\.allocTotal, true\)\);/);
  assert.match(table, /model\.byPerson\.total\.allocCells\.forEach\(function \(v\) \{ totalCells\.push\(reportShareCell\(v\)\); \}\);/);
  assert.match(table, /totalCells\.push\(reportShareCell\(model\.byPerson\.total\.allocTotal, true\)\);/);
  assert.doesNotMatch(table, /reportAllocationPersonSection/);
  // The grid's own over-allocated figure and this cell read in the one signal
  // colour, so the same fact never wears two colours.
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const grid = STYLE.match(/\.rowhead__fig\.is-over\s*\{([^}]*)\}/);
  const share = STYLE.match(/\.report-table__num\.is-over\s*\{([^}]*)\}/);
  assert.ok(grid, "the grid's over-allocation rule is missing");
  assert.ok(share, "the share cell's over-allocation rule is missing");
  assert.match(grid[1], /color:\s*var\(--signal\);/);
  assert.match(share[1], /color:\s*var\(--signal\);/);
});

test("a bucket a person offers nothing in reads as the report's missing figure", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const cell = functionSource(APP, "reportShareCell");
  assert.ok(cell.length > 0, "reportShareCell is missing");
  // No offer is no share: the cell takes the dash a figure with no value takes,
  // ahead of the rounding, so it can never print Infinity or a 0% that claims
  // the person was free.
  assert.match(cell, /var shown = reportSharePercent\(value\);/);
  assert.match(cell, /if \(shown === null\) return \{ text: "-", cls: cls \};/);
  assert.ok(cell.indexOf('text: "-"') < cell.indexOf("is-over"), "the dash is decided after the rounding");
  // One missing figure in the report, not a second convention beside it: the
  // rule lives in the report's own module and the app draws with it.
  const RULES = fs.readFileSync(path.join(PUBLIC, "lib", "report.mjs"), "utf8");
  assert.match(RULES, /export function reportFigure\(value\) \{\n  if \(!isFinite\(value\)\) return "-";/);
  assert.doesNotMatch(APP, /function reportFigure\(/, "the app keeps a second figure rule");
  assert.match(APP, /reportFigure, reportSharePercent, FILTER_HANDOFF_KEY/, "the app does not import the report's figure and share rules");
});

/* --- the Tag catalog (issue #345) --------------------------------------- */

test("the Tag catalog heads its three counts and draws no bucket", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportCatalogSection");
  assert.ok(table.length > 0, "reportCatalogSection is missing");
  const heads = table.slice(table.indexOf("var headers"), table.indexOf("var rows"));
  assert.match(heads, /\{ text: "Tag", cls: "report-table__name" \}/);
  ["People", "Projects", "Assignments"].forEach((name) => {
    assert.match(heads, new RegExp('\\{ text: "' + name + '", cls: "report-table__num" \\}'), name);
  });
  assert.equal((heads.match(/\{ text: "([^"]*)"/g) || []).length, 4,
    "the catalogue heads a column the rule does not name");
  // No period: no bucket head, no zoom word and no share of delivered work.
  assert.doesNotMatch(table, /reportBucketHeaders|reportBucketWord|reportZoom/);
  assert.doesNotMatch(table, /reportPercent|Of plan|Of offer/);
  // Both modes close on the absences note: absence Projects and their
  // Assignments are left out of the counts and the record rows alike.
  assert.match(table, /section\.appendChild\(reportAbsencesNote\(\)\);/);
});

test("the Tag catalog counts with a dash where a tag never appears", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const cell = functionSource(APP, "reportCountCell");
  assert.ok(cell.length > 0, "reportCountCell is missing");
  // A whole number, and the report's dash for a level the tag never appears at:
  // never a 0, which would read as a fault rather than as a fact.
  assert.match(cell, /var count = Math\.round\(Number\(value\) \|\| 0\);/);
  assert.match(cell, /count > 0 \? String\(count\) : "-"/);
  const table = functionSource(APP, "reportCatalogSection");
  assert.equal((table.match(/reportCountCell\(/g) || []).length, 6,
    "a catalogue count is drawn by some other rule");
});

test("the Tag catalog's Total row is worded for what it counts", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportCatalogSection");
  assert.match(table, /model\.catalog\.total\.tags \+ " tags"/);
  assert.match(table, /cls: "report-row--total"/);
  // The foot is one row, and it is the only one the view marks as the total.
  assert.equal((table.match(/cls: "report-row--total"/g) || []).length, 1);
});

test("every catalogue tag cell titles its whole tag, and the foot does not", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportCatalogSection");
  // One rule draws a tag row's first cell, so no row can carry a title the
  // others do not: the cell titles its own tag, cut at the cap or not.
  assert.match(table, /reportTagCell\(r\.tag\)/);
  assert.equal((table.match(/reportTagCell\(/g) || []).length, 1,
    "a tag row's first cell is drawn by some other rule");
  const cell = functionSource(APP, "reportTagCell");
  assert.ok(cell.length > 0, "reportTagCell is missing");
  assert.match(cell, /return \{ node: box, title: tag, cls: "report-table__name" \};/);
  // The table puts a cell's title on the cell, which is where a hover finds it,
  // and describes that same copy off-screen for focus and assistive tech.
  const reportTableSource = functionSource(APP, "reportTable");
  assert.match(reportTableSource, /td\.title = cell\.title;/);
  assert.match(reportTableSource, /describe\(td, cell\.title\);/);
  // The foot states its own figure, not a tag, so it carries no title at all.
  assert.doesNotMatch(table, /text: model\.catalog\.total\.tags \+ " tags"[^}]*title/);
});

test("the Tag catalog's chips follow the active level in By record and all three in By tag", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const section = functionSource(APP, "reportCatalogSection");
  assert.match(section, /var level = reportCatalogLevel;/);
  assert.match(section, /reportTagSplit\(recordMode \? \[level\] : TAG_CATALOG_LEVELS\)/);
  // The levels are the rule's own constant rather than a list written twice.
  assert.match(APP, /import \{[^}]*TAG_CATALOG_LEVELS[^}]*\} from "\.\/lib\/report-content\.mjs";/);
});

test("the Tag catalog's Rows and Level switches sit in the header and persist", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  assert.match(APP, /var reportCatalogMode = REPORT_CATALOG_MODE_DEFAULT;/);
  assert.match(APP, /var reportCatalogLevel = REPORT_CATALOG_LEVEL_DEFAULT;/);
  assert.match(APP, /reportCatalogMode: reportCatalogMode,/);
  assert.match(APP, /reportCatalogLevel: reportCatalogLevel,/);
  assert.match(APP, /reportCatalogMode = v\.reportCatalogMode;/);
  assert.match(APP, /reportCatalogLevel = v\.reportCatalogLevel;/);
  const switcher = functionSource(APP, "reportCatalogModeSwitch");
  assert.ok(switcher.length > 0, "reportCatalogModeSwitch is missing");
  assert.match(switcher, /"Rows", "data-catalog-mode",\s*\[\["tag", "By tag"\], \["record", "By record"\]\],\s*reportCatalogMode, selectReportCatalogMode/);
  const select = functionSource(APP, "selectReportCatalogMode");
  assert.ok(select.length > 0, "selectReportCatalogMode is missing");
  assert.match(select, /var next = normalizeReportCatalogMode\(mode\);/);
  assert.match(select, /if \(next === reportCatalogMode\) return;/);
  assert.match(select, /render\(\);/);
  assert.match(select, /if \(pressedWithKeyboard\) \{/);
  assert.match(select, /\.report-mode__btn\[data-catalog-mode="/);
  assert.match(select, /persistView\(\);/);
  const levelSwitch = functionSource(APP, "reportCatalogLevelSwitch");
  assert.ok(levelSwitch.length > 0, "reportCatalogLevelSwitch is missing");
  assert.match(levelSwitch, /"Level", "data-catalog-level",\s*\[\["people", "People"\], \["projects", "Projects"\], \["assignments", "Assignments"\]\],\s*reportCatalogLevel, selectReportCatalogLevel/);
  const selectLevel = functionSource(APP, "selectReportCatalogLevel");
  assert.ok(selectLevel.length > 0, "selectReportCatalogLevel is missing");
  assert.match(selectLevel, /var next = normalizeReportCatalogLevel\(level\);/);
  assert.match(selectLevel, /if \(next === reportCatalogLevel\) return;/);
  assert.match(selectLevel, /render\(\);/);
  assert.match(selectLevel, /if \(pressedWithKeyboard\) \{/);
  assert.match(selectLevel, /\.report-mode__btn\[data-catalog-level="/);
  assert.match(selectLevel, /persistView\(\);/);
  // The switches share the header control group, beside the title on the
  // content edge, while the chooser keeps its own full-width row below it.
  // Level appears only for By record, with no placeholder in By tag.
  const controls = functionSource(APP, "reportCatalogControls");
  assert.match(controls, /var recordMode = reportCatalogMode === "record";/);
  assert.match(controls, /return reportSwitchGroup\(recordMode \? reportCatalogLevelSwitch\(\) : null, reportCatalogModeSwitch\(\)\);/);
  const section = functionSource(APP, "reportCatalogSection");
  assert.match(section, /reportSection\(reportViewLabel\("tags-catalog"\), sub, reportCatalogControls\(\)\)/);
  assert.match(STYLE, /\.report__header \.report__controls\s*\{[^}]*grid-column:\s*2;[^}]*grid-row:\s*1;[^}]*justify-self:\s*end;/);
  // The shared header and switch styles are the merged views' own, not a
  // parallel catalog-only control.
  assert.doesNotMatch(STYLE, /\.report-catalog-mode/);
});

test("the Tag catalog's By record mode draws only the active level's record table card", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const section = functionSource(APP, "reportCatalogSection");
  assert.match(section, /var recordMode = reportCatalogMode === "record";/);
  assert.match(section, /if \(recordMode\) \{/);
  assert.match(section, /section\.appendChild\(reportCatalogRecords\(model\)\);/);
  // By tag keeps the unchanged counts table and its modifier.
  assert.match(section, /section\.appendChild\(reportTable\(headers, rows, "catalog", null, "Tag catalog table"\)\);/);
  const records = functionSource(APP, "reportCatalogRecords");
  assert.ok(records.length > 0, "reportCatalogRecords is missing");
  assert.match(records, /var level = reportCatalogLevel;/);
  // One card branch per level, drawing only the active one.
  assert.match(records, /if \(level === "projects"\) \{/);
  assert.match(records, /if \(level === "assignments"\) \{/);
  assert.match(records, /stack\.appendChild\(reportRecordCard\("People",/);
  assert.match(records, /stack\.appendChild\(reportRecordCard\("Projects",/);
  assert.match(records, /stack\.appendChild\(reportRecordCard\("Assignments",/);
  assert.equal((records.match(/stack\.appendChild\(reportRecordCard/g) || []).length, 3,
    "a record card is drawn outside its level branch");
  // The exact column heads and column plan for each level.
  assert.match(records, /\{ text: "Person", cls: "report-table__name" \}, \{ text: "Tags", cls: "report-table__tags" \}/);
  assert.match(records, /\{ text: "Project", cls: "report-table__name" \}, \{ text: "Tags", cls: "report-table__tags" \}/);
  assert.match(records, /\{ text: "Assignment", cls: "report-table__name" \},\s*\{ text: "Person", cls: "report-table__context" \},\s*\{ text: "Project", cls: "report-table__context" \},\s*\{ text: "Tags", cls: "report-table__tags" \}/);
  assert.match(records, /\["report-col--name", "report-col--tags"\]/);
  assert.match(records, /\["report-col--name", "report-col--context", "report-col--context", "report-col--tags"\]/);
  // Cards reuse the By tag key-card head and the shared fixed column plan.
  const card = functionSource(APP, "reportRecordCard");
  assert.match(card, /el\("div", "report-card report-recordcard"\)/);
  assert.match(card, /card\.appendChild\(reportTagCardHead\(\{ label: title \}\)\);/);
  assert.match(card, /card\.appendChild\(reportTable\(headers, rows, null, cols\)\);/);
  // An unnamed Assignment keeps a quiet fallback name; untagged records keep
  // a row and the Tags cell reads none.
  assert.match(records, /reportQuietText\("an unnamed Assignment"\)/);
  assert.match(functionSource(APP, "reportRecordTagsCell"),
    /return \{ node: reportTagList\(record\.tags, record\.tagLabels\), cls: "report-table__tags" \};/);
  // Empty record states are clear: a global line for nothing selected or no
  // matches, naming the active level, and a per-card line when the level has
  // no records in the view.
  const empty = functionSource(APP, "reportCatalogEmpty");
  assert.match(empty, /var noun = level === "projects" \? "projects" : level === "assignments" \? "assignments" : "people";/);
  assert.match(empty, /"Nothing is selected yet - tick the tags the " \+ noun \+ " should match\."/);
  assert.match(empty, /"No " \+ noun \+ " match the selected tags\."/);
  assert.match(records, /if \(filter\.state === "none-selected" \|\| filter\.state === "no-matches"\) \{/);
  assert.match(records, /return reportCatalogEmpty\(filter\.state, level\);/);
  assert.match(records, /emptyRow\("people", 2\)/);
  assert.match(records, /emptyRow\("projects", 2\)/);
  assert.match(records, /emptyRow\("assignments", 4\)/);
});

test("a By record Tags cell prints stored tag text with its identity colour and tooltip", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const helper = functionSource(APP, "reportTagList");
  assert.ok(helper.length > 0, "reportTagList is missing");
  // Empty tags read as the quiet none chip, in the report chip's own shape.
  assert.match(helper, /el\("span", "report-tag report-tag--none"\)/);
  assert.match(helper, /none\.textContent = "none";/);
  // Stored text is the label, the identity chooses the colour slot, and the
  // whole stored text is the chip's tooltip.
  assert.match(helper, /var slot = Object\.prototype\.hasOwnProperty\.call\(tagSlotMap, tag\) \? tagSlotMap\[tag\] : null;/);
  assert.match(helper, /var text = labels && labels\[i\] \? labels\[i\] : tag;/);
  assert.match(helper, /var chip = reportTagChip\(text, slot\);/);
  assert.match(helper, /chip\.title = text;/);
  assert.match(STYLE, /\.report-tag--none\s*\{[^}]*color:\s*var\(--ink-soft\);/);
  // The record cards use the shared chips and column plan, and wrap their
  // chips inside the Tags column rather than clipping them.
  assert.match(STYLE, /\.report-recordcard \.report-table--cols th\.report-table__tags,\s*\.report-recordcard \.report-table--cols td\.report-table__tags \{[^}]*overflow:\s*visible;[^}]*white-space:\s*normal;/);
  assert.match(STYLE, /\.report-recordcard \.report-table--cols td\.report-table__tags \.report-tags \{[^}]*display:\s*flex;/);
  assert.match(STYLE, /\.report-col--tags \{[^}]*width:\s*clamp\(/);
  assert.match(STYLE, /\.report-col--context \{[^}]*width:\s*clamp\(/);
});

/* --- Tag matrix (issues #355, #398) --------------------------------------- */

// The matrix is the catalogue's table and heading with a key where the
// catalogue has a tag: one rule draws every level, so there is no second kind
// of table to keep in step with the first.
test("the Tag matrix heads the active level's record column and one column per key, and draws no bucket", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportTagMatrixSection");
  assert.ok(table.length > 0, "reportTagMatrixSection is missing");
  // The record column names the active level, the Assignment level adds its
  // Person and Project context columns, and the key columns come from the rule:
  // the keys are read off the plan and never written into the view.
  assert.match(table, /text: level === "people" \? "Person" : level === "projects" \? "Project" : "Assignment"/);
  assert.match(table, /\{ text: "Person", cls: "report-table__context" \}/);
  assert.match(table, /\{ text: "Project", cls: "report-table__context" \}/);
  assert.match(table, /matrix\.columns\.map\(function \(column\) \{ return \{ text: column\.label \}; \}\)/);
  assert.doesNotMatch(table, /"(function|service|skill|squad|billing|task|No key)"/, "a key is named in the view");
  // No period: no bucket head, no zoom word and no share of delivered work.
  assert.doesNotMatch(table, /reportBucketHeaders|reportBucketWord|reportZoom/);
  assert.doesNotMatch(table, /reportPercent|Of plan|Of offer/);
});

test("a cell with nothing under its key reads as the report's dash", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const cell = functionSource(APP, "reportMatrixCell");
  assert.ok(cell.length > 0, "reportMatrixCell is missing");
  // One empty cell, one dash - the report's own missing figure rather than a
  // blank that could be mistaken for a value nobody wrote.
  assert.match(cell, /box\.textContent = text === "" \? "-" : text;/);
  // And the cell is plain text, not the TAGS column's chip: the values are
  // read, not coloured.
  assert.doesNotMatch(cell, /reportTagChip|report-tag|swatch/);
});

test("the Tag matrix says nothing is selected with the shared note and names a level with no tags", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportTagMatrixSection");
  // A level offering no tags at all draws its own clear line, before the
  // nothing-selected check; tags that exist but none selected keep the shared
  // note, and selected tags producing no columns use that applicable state.
  assert.match(table, /if \(matrix\.offered === 0\) \{/);
  assert.match(table, /section\.appendChild\(reportMatrixNoTags\(level\)\);/);
  assert.match(table, /else if \(matrix\.columns\.length === 0\) \{/);
  assert.match(table, /section\.appendChild\(reportNothingSelected\(\)\);/);
  assert.equal((table.match(/reportNothingSelected\(\)/g) || []).length, 1);
  const noTags = functionSource(APP, "reportMatrixNoTags");
  assert.ok(noTags.length > 0, "reportMatrixNoTags is missing");
  assert.match(noTags, /"No " \+ \(level === "people" \? "people" :/);
  assert.match(noTags, /level === "projects" \? "project" : "assignment"\) \+ " tags in this report\."/);
  // The data rule exposes whether the level offers any tags at all.
  const content = fs.readFileSync(path.join(PUBLIC, "lib", "report-content.mjs"), "utf8");
  assert.match(content, /offered: offered\.length/);
});

test("the matrix's chips read only the active level, and share its choice", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // The level is the same one the rule reads, and the chip is the chooser every
  // tag view already draws: this view stores no choice of its own.
  assert.match(functionSource(APP, "reportTagMatrixSection"), /reportTagSplit\(\[level\]\)/);
  const content = fs.readFileSync(path.join(PUBLIC, "lib", "report-content.mjs"), "utf8");
  const matrix = content.slice(content.indexOf("export function tagMatrix("));
  assert.match(content, /tagSelection\(plan, \[level\]\)/);
  assert.match(matrix.slice(0, matrix.indexOf("\n}\n")), /buildMatrix\("people"/);
  assert.match(matrix.slice(0, matrix.indexOf("\n}\n")), /buildMatrix\("projects"/);
  assert.match(matrix.slice(0, matrix.indexOf("\n}\n")), /buildMatrix\("assignments"/);
});

test("the matrix's foot is one row, and it lists the records carrying none last", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportTagMatrixSection");
  // The catalogue's foot read across the columns: the first cell is the count
  // the numbers below belong to, worded as the catalogue words its own, and the
  // row is the view's only total. Assignment rows keep blank context cells so
  // the key feet stay under their key columns.
  assert.match(table, /var foot = \[\{ text: matrix\.count \+ " " \+ level, cls: "report-table__name" \}\];/);
  assert.match(table, /if \(level === "assignments"\) \{\s*foot\.push\(\{ text: "", cls: "report-table__context" \}\);/);
  // The tags come from the rule's own list, which holds no tag nobody shown
  // carries, and `none` is the last entry - drawn only when it counts somebody.
  assert.match(table, /var entries = column\.counts\.map\(function \(count\) \{/);
  assert.match(table, /return \{ text: count\.value \+ " \(" \+ count\.people \+ "\)", title: count\.title \};/);
  // The rule titles every level's count: Project and Assignment entries state
  // the carrier count.
  const content = fs.readFileSync(path.join(PUBLIC, "lib", "report-content.mjs"), "utf8");
  assert.match(content, /count\.title = level === "projects" \? projectCount\(carriers\.length\)/);
  assert.match(content, /: assignmentCount\(carriers\.length\);/);
  // The `none` entry names no tag, so it is pushed without a title: only the
  // counted entries get an object with one.
  assert.match(table, /if \(column\.none > 0\) entries\.push\(\{ text: "none \(" \+ column\.none \+ "\)" \}\);/);
  assert.match(functionSource(APP, "reportMatrixEntries"), /if \(entry\.title\) item\.title = entry\.title;/);
  assert.match(table, /foot\.push\(reportMatrixEntries\(entries\)\);/);
  assert.equal((table.match(/cls: "report-row--total"/g) || []).length, 1);
  // Never the FTE tables' Total head: this row sums nothing.
  assert.doesNotMatch(table, /REPORT_TOTAL_COL/);
  // Projects mark their swatch, Assignments keep Person and Project context,
  // and an unnamed Assignment reads as quiet text.
  assert.match(table, /reportNameCell\(row\.name, row\.colour\)/);
  assert.match(table, /reportQuietText\("an unnamed Assignment"\)/);
  assert.match(table, /row\.cells\.forEach\(function \(text\) \{ cells\.push\(reportMatrixCell\(text\)\); \}\);/);
});

test("the matrix is the catalogue's table, wearing a modifier of its own", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportTagMatrixSection");
  // One table builder, told that this view's cells wrap; no table is written
  // by hand here.
  assert.match(table, /section\.appendChild\(reportTable\(headers, rows, "coverage", null, "Tag matrix table"\)\);/);
  assert.doesNotMatch(table, /createElement\("table"\)|el\("table"/);
  // Its heading is the report's own section naming the active level, its
  // controls sit in the shared header group, and its cells are the report's own
  // cells, so the two views cannot drift apart on either.
  assert.match(table, /var section = reportSection\(reportViewHeading\("tag-matrix", null, level\), sub,/);
  assert.match(table, /reportNameCell\(row\.name/);
  // The frame hugs the columns and the values wrap inside them, as the
  // catalogue's frame hugs its four; an unnamed Assignment is quiet here too.
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  const box = STYLE.match(/\.report-table--coverage \.report-table__values\s*\{([^}]*)\}/);
  assert.ok(box, "the matrix cell's rule is missing");
  assert.match(box[1], /white-space:\s*normal;/);
  assert.match(box[1], /max-width:\s*12rem;/);
  assert.match(STYLE, /\.report-tablewrap--coverage\s*\{[^}]*width:\s*fit-content;/);
  assert.match(STYLE, /\.report-table--coverage \.report-table__quiet\s*\{[^}]*color:\s*var\(--ink-soft\);/);
});

test("the Tag matrix's People / Projects / Assignments switch sits in the header and persists", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  assert.match(APP, /var reportMatrixLevel = REPORT_MATRIX_LEVEL_DEFAULT;/);
  assert.match(APP, /reportMatrixLevel: reportMatrixLevel,/);
  assert.match(APP, /reportMatrixLevel = v\.reportMatrixLevel;/);
  const switcher = functionSource(APP, "reportMatrixLevelSwitch");
  assert.ok(switcher.length > 0, "reportMatrixLevelSwitch is missing");
  assert.match(switcher, /"Level", "data-matrix-level",\s*\[\["people", "People"\], \["projects", "Projects"\], \["assignments", "Assignments"\]\],\s*reportMatrixLevel, selectReportMatrixLevel/);
  const select = functionSource(APP, "selectReportMatrixLevel");
  assert.ok(select.length > 0, "selectReportMatrixLevel is missing");
  assert.match(select, /var next = normalizeReportMatrixLevel\(level\);/);
  assert.match(select, /if \(next === reportMatrixLevel\) return;/);
  assert.match(select, /render\(\);/);
  assert.match(select, /if \(pressedWithKeyboard\) \{/);
  assert.match(select, /\.report-mode__btn\[data-matrix-level="/);
  assert.match(select, /persistView\(\);/);
  // The switch is the shared header control group, beside the title on the
  // content edge, while the chooser keeps its own full-width row below it.
  assert.match(functionSource(APP, "reportMatrixControls"),
    /return reportSwitchGroup\(reportMatrixLevelSwitch\(\)\);/);
  assert.match(STYLE, /\.report-mode--3\s*\{[^}]*grid-template-columns:\s*1fr 1fr 1fr;/);
  // The switch builder marks any non-two-entry group so the three-way toggle
  // gets three equal tracks in the same segmented shape and height.
  assert.match(functionSource(APP, "reportModeSwitch"), /if \(entries\.length !== 2\) group\.classList\.add\("report-mode--" \+ entries\.length\);/);
});

/* --- the merged By project view (issues #169, #398) ----------------------- */

test("both By project measures head the same compact columns, with Of plan in both and no Tags", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportProjectSection");
  assert.ok(table.length > 0, "reportProjectSection is missing");
  const heads = table.slice(table.indexOf("var headers"), table.indexOf("var rows"));
  // Project, the buckets, Total and Of plan - one header rule for both measures,
  // with no Tags column, so switching measure moves no column edge.
  assert.match(heads, /\{ text: "Project", cls: "report-table__name" \}/);
  assert.match(heads, /\.concat\(reportBucketHeaders\(model\)\)/);
  assert.match(heads, /text: "Total",\s*cls: REPORT_TOTAL_COL,\s*title: allocation \? REPORT_TOTAL_ALLOC_TITLE : cost \? REPORT_TOTAL_COST_TITLE : REPORT_TOTAL_FTE_TITLE/);
  assert.match(heads, /\{ text: "Of plan", cls: "report-table__num", title: cost \? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE \}/);
  assert.doesNotMatch(heads, /"Tags"|report-table__tags/);
  assert.doesNotMatch(table, /if \(!allocation\)/);
  assert.doesNotMatch(APP, /function reportAllocationProjectSection/, "the separate allocation project section is still there");
  // Three tables head Of plan: By project, FTE-days by person and By tag.
  assert.equal((APP.match(/\{ text: "Of plan", cls: "report-table__num", title: cost \? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE \}/g) || []).length, 3);
});

test("a project's Allocation cells wear the share cell, colour mark and Of plan", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportProjectSection");
  assert.ok(table.length > 0, "reportProjectSection is missing");
  // The same share cell every other allocation view draws, in every bucket,
  // the Total column and the plan Total row, with Of plan always a plan share.
  assert.match(table, /var allocation = measure === "allocation";/);
  assert.match(table, /r\.cells\.forEach\(function \(v\) \{ cells\.push\(reportShareCell\(v\)\); \}\);/);
  assert.match(table, /cells\.push\(reportNumCell\(v\)\);/);
  assert.match(table, /cells\.push\(reportShareCell\(r\.total, true\)\);/);
  assert.match(table, /totalCells\.push\(reportShareCell\(source\.total\.total, true\)\);/);
  assert.match(table, /text: reportPercent\(r\.share\), cls: "report-table__num"/);
  // The Total row's Of plan is its share of the whole plan's days: 100% only
  // while every Project is shown.
  assert.match(table, /text: reportPercent\(source\.total\.share\), cls: "report-table__num"/);
  // A project keeps its own palette-colour swatch.
  assert.match(table, /reportNameCell\(r\.name, r\.colour\)/);
  // It draws the one shared Keys/Tags chooser, never a second chooser or the
  // By tag empty note.
  assert.equal((table.match(/reportTagSplit\(/g) || []).length, 1, "the project view draws no single shared chooser");
  assert.match(table, /bar\.appendChild\(reportTagSplit\(\["projects"\]\)\);/);
  assert.doesNotMatch(table, /reportNothingSelected|reportTagChooser/);
});

test("By project Area mode reuses the shared area card for one stacked project chart", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const project = functionSource(APP, "reportProjectSection");
  assert.ok(project.length > 0, "reportProjectSection is missing");
  // One block across the delivery projects in table row order, carrying each
  // project's palette colour slot and the plan's total as the stack's top edge.
  assert.match(project, /rows: source\.rows\.map\(function \(r\) \{/);
  assert.match(project, /tag: r\.id,\s*label: r\.name,\s*slot: r\.colour,\s*cells: cost \? r\.costCells : r\.cells,/);
  assert.match(project, /cells: cost \? source\.total\.costCells : source\.total\.cells,/);
  // It appends the shared area card directly with the By project frame: no grid
  // of small multiples and no second chart builder or layout switch.
  assert.match(project, /section\.appendChild\(reportAreaCard\(block, model, measure, AREA_CHART\.projectHeight, \{ report: "by-project" \}\)\);/);
  assert.doesNotMatch(project, /reportAreaGrid|reportProjectArea|layout/i);
});

/* --- the merged By tag view's Allocation measure -------------------------- */

test("both By tag measures head the same columns, with Of plan in both", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const section = functionSource(APP, "reportTagSection");
  assert.ok(section.length > 0, "reportTagSection is missing");
  const heads = section.slice(section.indexOf("var headers"), section.indexOf("var split"));
  // One header rule for both measures: Tag, the buckets, Total and Of plan,
  // so switching measure moves no column. Total's hover names that measure's
  // denominator; Of plan carries the same definition in both.
  assert.match(heads, /\{ text: "Tag", cls: "report-table__name" \}/);
  assert.match(heads, /\.concat\(reportBucketHeaders\(model\)\)/);
  assert.match(heads, /text: "Total",\s*cls: REPORT_TOTAL_COL,\s*title: allocation \? REPORT_TOTAL_ALLOC_TITLE : cost \? REPORT_TOTAL_COST_TITLE : REPORT_TOTAL_FTE_TITLE/);
  assert.match(heads, /\{ text: "Of plan", cls: "report-table__num", title: cost \? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE \}/);
  assert.doesNotMatch(heads, /if \(!allocation\)/);
  assert.doesNotMatch(heads, /reportPercent/);
  // Three tables still head Of plan, and the merged tag page adds no fourth copy.
  assert.equal((APP.match(/\{ text: "Of plan", cls: "report-table__num", title: cost \? REPORT_OF_PLAN_COST_TITLE : REPORT_OF_PLAN_TITLE \}/g) || []).length, 3);
});

test("the Allocation measure's cells wear the over-allocation mark and missing-figure dash", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const cards = functionSource(APP, "reportTagTableCards");
  assert.ok(cards.length > 0, "reportTagTableCards is missing");
  // The same reportShareCell every other allocation table draws: its buckets
  // and Total column cells, the key subtotal and the plan Total row all take
  // it when the Allocation measure is active.
  assert.match(cards, /if \(allocation\) return reportShareCell\(row\.cells\[i\]\);/);
  assert.match(cards, /if \(allocation\) return reportShareCell\(row\.total, true\);/);
  assert.match(cards, /var planTotalModel = allocation/);
  assert.match(cards, /peopleSplit \? model\.allocationByTagPeople\.total : model\.allocationByTag\.total/);
  assert.match(cards, /peopleSplit \? model\.byTagPeople\.total : model\.byTag\.total/);
  // And a tag is marked as the TAGS column and the FTE-days measure mark it:
  // the one name cell, whose colour slot is the tag's own where it has one.
  assert.match(cards, /var cells = \[reportTagNameCell\(r\)\];/);
  const name = functionSource(APP, "reportTagNameCell");
  assert.ok(name.length > 0, "reportTagNameCell is missing");
  assert.match(name, /reportNameCell\(r\.label, r\.slot\)/);
});

test("the By tag page draws one block per key, a subtotal closing each, under both measures", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const section = functionSource(APP, "reportTagSection");
  assert.ok(section.length > 0, "reportTagSection is missing");
  // One section serves both measures and both levels, choosing the split and
  // formatting from the switches; the heading still names the active measure.
  assert.match(section, /var measure = reportTagMeasure;/);
  assert.match(section, /var allocation = measure === "allocation";/);
  assert.match(section, /var people = reportTagLevel === "people";/);
  assert.match(section, /if \(allocation\) split = people \? model\.allocationByTagPeople : model\.allocationByTag;/);
  assert.match(section, /else split = people \? model\.byTagPeopleSplit : model\.byTagSplit;/);
  assert.match(section, /reportSection\(reportViewHeading\("by-tag", measure, null, planCurrency\),/);
  assert.match(section, /section\.appendChild\(reportTagTableCards\(model, split, headers, measure\)\);/);
  assert.match(section, /section\.appendChild\(reportAreaGrid\(model, split, measure, reportTagLevel\)\);/);
  assert.doesNotMatch(APP, /function reportAllocationTagSection/, "the separate allocation tag section is still there");
  const cards = functionSource(APP, "reportTagTableCards");
  assert.ok(cards.length > 0, "reportTagTableCards is missing");
  assert.match(cards, /split\.blocks\.forEach\(function \(block\) \{/, "reportTagTableCards draws no blocks");
  assert.match(cards, /card\.appendChild\(reportTagCardHead\(block\)\)/, "reportTagTableCards heads no key card");
  assert.match(cards, /cls: "report-row--subtotal"/, "reportTagTableCards closes no block");
  assert.match(cards, /text: block\.label \+ " total"/, "reportTagTableCards names no subtotal");
  // Both measures keep the Of plan column: each row and subtotal carries its
  // plan share from the model, and the closing Total row is the plan's 100%.
  assert.match(cards, /cells\.push\(shareCell\(r\)\);/,
    "reportTagTableCards leaves a row's Of plan cell empty");
  assert.match(cards, /subtotal\.push\(shareCell\(block\.total\)\);/,
    "reportTagTableCards leaves its subtotal's Of plan cell empty");
  assert.match(cards, /totalCells\.push\(\{ text: "100%", cls: "report-table__num" \}\);/,
    "reportTagTableCards leaves the plan Total row's Of plan cell empty");
  assert.match(cards, /cls: "report-row--total"/, "reportTagTableCards draws no Total row");
  assert.doesNotMatch(cards, /split\.rows\.map/, "reportTagTableCards still draws one flat list");
  // And the stylesheet marks the rows: the key as a heading, the subtotal
  // weighted and held off the rows above by a pale rule; the cards share one
  // bordered frame.
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  assert.match(STYLE, /\.report-row--group td \{[^}]*text-transform: uppercase;/);
  assert.match(STYLE, /\.report-row--subtotal td \{[^}]*border-top: var\(--base\) solid var\(--rule\);/);
  assert.match(STYLE, /\.report-tagcards,\s*\.report-projecttable,\s*\.report-persontable,\s*\.report-recordcards\s*\{/);
  assert.match(STYLE, /\.report-card\s*\{[^}]*border: var\(--base\) solid var\(--rule\);/);
});

test("a residual row's label carries the tags it folds away as its own title", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // The label element itself carries the title, so hovering the row name
  // explains it, and no title is set without one to explain.
  const name = functionSource(APP, "reportTagNameCell");
  assert.ok(name.length > 0, "reportTagNameCell is missing");
  assert.match(name, /if \(r\.title\) label\.title = r\.title;/);
  // Both measures draw their rows through that one name cell, in the table
  // cards and the area cards from the same blocks.
  const table = functionSource(APP, "reportTagTableCards");
  assert.ok(table.length > 0, "reportTagTableCards is missing");
  assert.match(table, /var cells = \[reportTagNameCell\(r\)\];/, "reportTagTableCards draws its own name cell");
  assert.doesNotMatch(table, /reportNameCell\(/, "reportTagTableCards keeps a second name cell");
});

test("one stored selection serves both measures, and one line says it is empty", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const tagSection = functionSource(APP, "reportTagSection");
  assert.ok(tagSection.length > 0, "reportTagSection is missing");
  // One chooser, writing the plan's own `tagSplit`, offers the active level's
  // tags and is drawn in the bar beside the switches.
  assert.match(tagSection, /bar\.appendChild\(reportTagSplit\(levels, scope\)\);/);
  // And the same sentence where nothing is ticked, from one definition.
  assert.match(tagSection, /reportNothingSelected\(\)/);
  assert.equal((tagSection.match(/reportNothingSelected\(\)/g) || []).length, 1);
  assert.equal((APP.match(/Nothing is selected yet - tick the tags the rows should split by\./g) || []).length, 1,
    "the empty selection's line has a second copy");
});

test("the By project table drops the Tags column and the by-person table has none", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const person = functionSource(APP, "reportPersonSection");
  const project = functionSource(APP, "reportProjectSection");
  assert.ok(person.length > 0 && project.length > 0, "a table is missing");
  // Both merged project measures keep compact rows: no Tags head, no chip list
  // and no Total-row placeholder remain in the view.
  assert.equal((project.match(/report-table__tags/g) || []).length, 0,
    "the by-project table still carries a tags column");
  assert.doesNotMatch(project, /reportTagList|"Tags"/);
  // The by-person table ends at Of offer: the owner asked for the column back
  // out (#166), so no head, no row cell and no Total-row placeholder remain.
  assert.equal((person.match(/report-table__tags/g) || []).length, 0,
    "the by-person table still carries the tags column");
  assert.doesNotMatch(person, /reportTagList/);
  assert.doesNotMatch(person, /"Tags"/);
  // The Tags-cell helper belongs to the Tag catalog's By record cards alone.
  assert.match(APP, /function reportTagList\(tags, labels\)/);
  assert.match(functionSource(APP, "reportRecordTagsCell"), /reportTagList\(record\.tags, record\.tagLabels\)/);
});

test("each person table marks a person with the colour the grid marks them with", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const person = functionSource(APP, "reportPersonSection");
  // The grid's own row head resolves a Person's slot from the people key; the
  // table passes that same resolution, so the two marks cannot disagree.
  assert.match(APP, /var markSlot = personSlot\(person\.tags, tagKeyMap, tagSlotMap\);/);
  assert.match(person, /reportNameCell\(r\.name, personSlot\(r\.tags, tagKeyMap, tagSlotMap\)\)/);
  // No slot in place of the resolved one: a Person with no colour under the
  // people key keeps no swatch rather than wearing a wrong one.
  assert.doesNotMatch(person, /reportNameCell\(r\.name, null\)/);
  // The Tag matrix resolves the slot the same way, so the two tables that name
  // a Person cannot disagree.
  assert.match(functionSource(APP, "reportTagMatrixSection"),
    /reportNameCell\(row\.name, personSlot\(row\.tags, tagKeyMap, tagSlotMap\)\)/);
  // The By record People card resolves the same way, through the same helper.
  assert.match(functionSource(APP, "reportCatalogRecords"),
    /reportNameCell\(r\.name, personSlot\(r\.tags, tagKeyMap, tagSlotMap\)\)/);
  assert.equal((APP.match(/personSlot\(/g) || []).length, 4,
    "a caller resolves a person's colour some other way");
});

test("the project, person and tag tables order their columns the same way", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // Name, the buckets, Total, Of plan, then the extras each view adds.
  const COMMON = [
    'cls: "report-table__name" }',
    "reportBucketHeaders(model)",
    'text: "Total"',
    '{ text: "Of plan"'
  ];
  const EXTRAS = {
    reportProjectSection: [],
    reportPersonSection: ['{ text: "Of offer"'],
    reportTagSection: []
  };
  Object.keys(EXTRAS).forEach((name) => {
    const pivot = functionSource(APP, name);
    assert.ok(pivot.length > 0, name + " is missing");
    const marks = COMMON.concat(EXTRAS[name]).map((needle) => {
      const at = pivot.indexOf(needle);
      assert.notEqual(at, -1, name + " has no " + needle + " column");
      return at;
    });
    assert.deepEqual(marks.slice().sort((a, b) => a - b), marks,
      name + " orders its columns against the rule");
  });
  // The compact By project table ends at Of plan - no Tags column follows it -
  // and the by-person table ends at Of offer.
  const person = functionSource(APP, "reportPersonSection");
  const personHeads = person.slice(person.indexOf("var headers"), person.indexOf("var rows"));
  const named = (personHeads.match(/text: "([^"]+)"/g) || []);
  assert.equal(named.length, 4, "the by-person table heads a column the rule does not name");
  assert.match(named[3], /Of offer/, "a column follows Of offer in the by-person table");
  const project = functionSource(APP, "reportProjectSection");
  assert.doesNotMatch(project, /"Tags"|report-table__tags/,
    "the by-project table still heads a column after Of plan");
});

test("the report's outline closes up: the rail's h1, then the view's h2", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const section = APP.slice(APP.indexOf("function reportSection(title, sub, controls) {"),
    APP.indexOf("/* --- the chart,"));
  assert.ok(section.length > 0, "reportSection is missing");
  // The only heading the content draws is the section's own, one level under
  // the rail's h1: no h3 hangs beneath a title that is no longer there.
  assert.match(section, /el\("h2", "report__heading"\)/);
  assert.doesNotMatch(APP, /el\("h3"/);
  // The merged views' header is a grid, not a second title block.
  assert.match(section, /el\("div", "report__header"\)/);
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  ["report__head", "report__title", "report__lead"].forEach((name) => {
    assert.doesNotMatch(STYLE, new RegExp("\\." + name + "\\b"), name + " rule is still styled");
  });
});

test("the panel's fold is the grid's one collapsed setting", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // One stored key, one setter and one board class for both pages: a report
  // adds no second collapse state that could disagree with the grid's.
  assert.equal((APP.match(/var stackCollapsed = /g) || []).length, 1);
  assert.equal((APP.match(/stackCollapsed = collapsed === true;/g) || []).length, 1);
  assert.equal((APP.match(/boardEl\.classList\.toggle\("is-collapsed", collapsed\)/g) || []).length, 1);
  // Both pages run the one init, which syncs and binds the one toggle.
  assert.equal((APP.match(/initStackToggle\(\)/g) || []).length, 2);
  // The sync reads the panel's own label, so the fold control says what it folds
  // on both pages while folding the same state.
  assert.match(APP, /stackToggleLabel\(collapsed, panel\)/);
  assert.match(APP, /var panel = stackPanel \? stackPanel\.getAttribute\("aria-label"\) : null;/);
});

test("the report's rail holds no sort control, and the plan keeps its own", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // The rail's sort control is the grid's: it orders the Projects list and the
  // People column, and a report's pivots read the sort the plan stored. With a
  // rail back on the report, the control must not follow it there.
  const sortInit = APP.slice(APP.indexOf("function initSortControls() {"),
    APP.indexOf("/* --- view state"));
  assert.ok(sortInit.length > 0, "initSortControls is missing");
  assert.match(sortInit, /if \(isReport\) return;/);
  assert.match(sortInit, /stackHead\.appendChild\(buildSortControl\("projects"\)\);/);
});

test("the report draws no Projects list, and the plan keeps it", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const reportRender = reportRenderSource();
  // No Project list to draw, and no hint about dropping a Project on a row - a
  // report has no rows to drop onto.
  assert.doesNotMatch(reportRender, /drawStack\(|stackHint/);
  // The shared draw is still wired for the plan, which is what owns them.
  assert.match(APP, /\n  drawStack\(\);\n/);
});

/* --- what a report withdraws ---------------------------------------------- */

test("a report withdraws exactly the grid's own controls", () => {
  assert.deepEqual(reportDisabledControlIds(), [
    "today",
    "row-decrease",
    "row-increase",
    "spacing-decrease",
    "spacing-increase",
    "undo-btn",
    "redo-btn"
  ]);
});

test("a report draws no Minimap, while the plan keeps its own", () => {
  const index = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  const report = fs.readFileSync(path.join(PUBLIC, "report.html"), "utf8");
  assert.match(index, /class="minimap" id="minimap"/);
  assert.doesNotMatch(report, /class="minimap"|id="minimap"|minimap__|Timeline overview/);
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.match(functionSource(APP, "syncMinimap"), /minimapShown\(minimapEnabled, isReport\)/);
  assert.match(functionSource(APP, "renderMinimap"), /isReport/);
  assert.match(functionSource(APP, "updateMinimapWindow"), /isReport/);
});

test("a report withdraws the grid-only Settings entries and no plan-facing one", () => {
  assert.deepEqual(reportDisabledOptionKeys(), [
    "weekends",
    "holidays",
    "availabilityLines",
    "assignments",
    "dividers",
    "minimap",
    "marker",
    "adoMarks",
    "blockLabel",
    "stackValue",
    "reset-view"
  ]);
  // Block label names what a block says, and a report page draws no blocks at
  // all, so it has nothing to act on there.
  // The plan-facing entries - the period, the step, the palette, Sprints, the
  // Holidays panel, the Plan file panel - Help and Show archived, which acts on
  // the rail, all stay live in a report.
  ["help", "archived", "palette", "range", "step", "currency", "sprints", "plan-file"].forEach((key) => {
    assert.equal(reportDisabledOptionKeys().includes(key), false, key + " must stay live");
  });
  // Milestones acts on a report too: its chart draws the rules, so the row
  // stays live there and the one switch governs the chart and the grid alike.
  assert.equal(reportDisabledOptionKeys().includes("milestones"), false,
    "a report can no longer switch the milestones it draws");
});

/* --- the milestones, on the report plots and nowhere else ----------------- */

test("only the report time-series plots show a milestone", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  function functionSource(name) {
    const start = APP.indexOf("function " + name + "(");
    const end = start < 0 ? -1 : APP.indexOf("\n}\n", start);
    return end > start ? APP.slice(start, end + 3) : "";
  }
  // Utilisation and the two stacked area plots (By project and By tag) call
  // the shared milestone rule; the table-only report builders never do.
  assert.match(functionSource("buildAllocationChart"),
    /reportChartMilestones\(svg, model\.buckets, geom\);/);
  assert.match(functionSource("buildAreaChart"),
    /reportChartMilestones\(svg, model\.buckets, geom\);/);
  ["reportPersonSection", "reportCatalogSection", "reportTagMatrixSection"].forEach((name) => {
    const source = functionSource(name);
    assert.ok(source.length > 0, name + " is missing");
    assert.doesNotMatch(source, /milestone/i, name + " mentions a milestone");
  });
  // And no milestone reaches the figures either: the report's own content is
  // built from the plan's work, never from its annotations.
  const content = fs.readFileSync(path.join(PUBLIC, "lib", "report-content.mjs"), "utf8");
  assert.doesNotMatch(content, /milestone/i, "the report's figures count a milestone");
});

test("the chart and the grid read one stored Milestones switch", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  // One setting, restored on load and stored back, for both pages: the report
  // page adopts the same key the grid does rather than keeping a second one.
  assert.equal((APP.match(/var milestoneRules = /g) || []).length, 1);
  assert.match(APP, /milestoneRules = v\.milestones;/);
  assert.match(APP, /milestones: milestoneRules,/);
  // And one answer to "are they drawn": the chart draws from the grid's own
  // marks and asks that answer, so neither surface can be showing while the
  // other is not.
  const drawn = APP.slice(APP.indexOf("function milestonesDrawn()"));
  const body = drawn.slice(0, drawn.indexOf("\n}\n"));
  assert.match(body, /return milestoneRules && milestoneMarkList\.length > 0;/);
  const chart = APP.slice(APP.indexOf("function reportChartMilestones("),
    APP.indexOf("function reportAllocationLegend("));
  assert.match(chart, /milestoneMarkList, milestonesDrawn\(\)/);
});

/* --- the report's own zoom is independent of the grid's ------------------- */

test("a report remembers its own zoom level, apart from the grid's", () => {
  assert.equal(normalizeView({}).reportZoom, "month");
  // Moving the grid to Day leaves the report at its own level.
  assert.equal(normalizeView({ zoom: "day" }).reportZoom, "month");
  // And the other way round: the stored report level does not move the grid.
  assert.deepEqual(normalizeView({ reportZoom: "day" }), Object.assign({}, VIEW_DEFAULTS, {
    reportZoom: "day"
  }));
  assert.equal(normalizeView({ zoom: "day", reportZoom: "week" }).zoom, "day");
  assert.equal(normalizeView({ zoom: "day", reportZoom: "week" }).reportZoom, "week");
  // A malformed level falls back on its own, keeping the other.
  assert.equal(normalizeView({ zoom: "day", reportZoom: "year" }).reportZoom, "month");
  assert.equal(normalizeView({ zoom: "day", reportZoom: "year" }).zoom, "day");
});

test("the four zoom levels name the report's buckets literally", () => {
  assert.equal(reportBucketLabel("day"), "Day");
  assert.equal(reportBucketLabel("week"), "Week");
  assert.equal(reportBucketLabel("sprint"), "Sprint");
  assert.equal(reportBucketLabel("month"), "Month");
  assert.equal(reportBucketLabel("nonsense"), "Month");
});

/* --- the Filter reaches the report ---------------------------------------- */

test("a carried Filter round-trips its text and Look in scope", () => {
  const carried = serializeFilterHandoff("project tag: Platform", {
    people: false, projects: true, assignments: true
  });
  assert.deepEqual(parseFilterHandoff(carried), {
    query: "project tag: Platform",
    scopes: { people: false, projects: true, assignments: true }
  });
  // The key is this module's own; the browser uses it verbatim.
  assert.equal(typeof FILTER_HANDOFF_KEY, "string");
  assert.ok(FILTER_HANDOFF_KEY.length);
});

test("a missing or malformed carried Filter reads as none, not an error", () => {
  [undefined, null, "", "not json", "[]", '{"scopes":{}}', '{"query":1}', '{"query":"x"}']
    .forEach((raw) => assert.equal(parseFilterHandoff(raw), null));
});

/* --- the pages load at their own paths ------------------------------------ */

function startServer() {
  const dir = tempDir();
  const store = createStore(path.join(dir, "default.pact.json"));
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ base: "http://127.0.0.1:" + server.address().port, server: server });
    });
  });
}

const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

async function page(base, urlPath) {
  const res = await fetch(base + urlPath);
  return { status: res.status, type: res.headers.get("content-type"), body: await res.text() };
}

test("both the plan and the report load over HTTP at their own paths", async () => {
  const started = await startServer();
  servers.push(started.server);
  const plan = await page(started.base, "/");
  assert.equal(plan.status, 200);
  assert.match(plan.type, /text\/html/);
  assert.match(plan.body, /data-view="plan"/);
  const report = await page(started.base, "/report.html");
  assert.equal(report.status, 200);
  assert.match(report.type, /text\/html/);
  assert.match(report.body, /data-view="report"/);
  assert.match(report.body, /id="topbar"/);
});

/* --- the API keeps the two zoom levels apart ------------------------------ */

function post(base, urlPath, body) {
  return fetch(base + urlPath, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  }).then((res) => res.json());
}

test("the stored view keeps the grid's zoom and the report's apart", async () => {
  const started = await startServer();
  servers.push(started.server);
  const day = await post(started.base, "/api/view", { zoom: "day" });
  assert.equal(day.zoom, "day");
  assert.equal(day.reportZoom, "month");
  const week = await post(started.base, "/api/view", { reportZoom: "week" });
  assert.equal(week.zoom, "day");
  assert.equal(week.reportZoom, "week");
});

/* --- the selected view and the fold are remembered ------------------------ */

test("a report remembers which view it was on, beside the grid's fold", async () => {
  const started = await startServer();
  servers.push(started.server);
  // The selection is stored like any other view setting.
  const chosen = await post(started.base, "/api/view", { reportView: "by-tag", reportTagMeasure: "allocation" });
  assert.equal(chosen.reportView, "by-tag");
  assert.equal(chosen.reportTagMeasure, "allocation");
  // One collapsed key for both pages: collapsing the report's panel is the same
  // setting the grid's rail reads.
  const folded = await post(started.base, "/api/view", { stackCollapsed: true });
  assert.equal(folded.reportView, "by-tag");
  assert.equal(folded.reportTagMeasure, "allocation");
  assert.equal(folded.stackCollapsed, true);
  // The old separate Allocation by tag view migrates to the merged page in
  // Allocation measure rather than falling back to FTE-days.
  const migrated = await post(started.base, "/api/view", { reportView: "allocation-by-tag" });
  assert.equal(migrated.reportView, "by-tag");
  assert.equal(migrated.reportTagMeasure, "allocation");
  // A view that no longer exists opens the report on its default - the view
  // removed in #171 included - and leaves the rest of the view alone.
  for (const gone of ["by-chart", "by-tag-over-time"]) {
    const stale = await post(started.base, "/api/view", { reportView: gone });
    assert.equal(stale.reportView, "by-project", gone);
    assert.equal(stale.stackCollapsed, true, gone);
  }
});

/* --- the by-tag Table / Area switch --------------------------------------- */

test("both merged views carry the lean switches, pressed from their stored settings", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  // Each merged view owns its own measure and mode, both defaulting to FTE-days
  // + Table, and both the reader and the writer carry them.
  assert.match(APP, /var reportTagMode = REPORT_TAG_MODE_DEFAULT;/);
  assert.match(APP, /var reportTagMeasure = REPORT_TAG_MEASURE_DEFAULT;/);
  assert.match(APP, /var reportTagLevel = REPORT_TAG_LEVEL_DEFAULT;/);
  assert.match(APP, /var reportProjectMode = REPORT_PROJECT_MODE_DEFAULT;/);
  assert.match(APP, /var reportProjectMeasure = REPORT_PROJECT_MEASURE_DEFAULT;/);
  assert.match(APP, /var reportPersonMeasure = REPORT_PERSON_MEASURE_DEFAULT;/);
  ["reportTagMode", "reportTagMeasure", "reportTagLevel", "reportProjectMode", "reportProjectMeasure", "reportPersonMeasure"].forEach((key) => {
    assert.match(APP, new RegExp(key + ": " + key + ","), key + " is not written");
    assert.match(APP, new RegExp(key + " = v\\." + key + ";"), key + " is not adopted");
  });
  // The chooser takes its own full-width row below the view header; the two
  // switches share one group at the top-right of that header, top-aligned with
  // the view title, and wrap on narrow widths.
  const bar = STYLE.match(/(?:^|\n)\.report-tagbar\s*\{([^}]*)\}/);
  assert.ok(bar, "the chooser row has no rule");
  assert.match(bar[1], /display:\s*flex;/);
  assert.match(bar[1], /align-items:\s*flex-start;/);
  assert.match(STYLE, /\.report-tagbar \.report-taghead\s*\{[^}]*flex:\s*1 1 100%;/);
  // One chooser-row rule serves all three merged views; no parallel project-only
  // bar is left.
  assert.doesNotMatch(STYLE, /\.report-projectbar/, "the obsolete project-only bar rule is still there");
  const header = STYLE.match(/\.report__header\s*\{([^}]*)\}/);
  assert.ok(header, "the view header has no rule");
  assert.match(header[1], /display:\s*grid;/);
  assert.match(header[1], /grid-template-columns:\s*minmax\(0, 1fr\) auto;/);
  assert.match(header[1], /align-items:\s*start;/);
  assert.match(STYLE, /\.report__header \.report__controls\s*\{[^}]*grid-column:\s*2;[^}]*grid-row:\s*1;[^}]*justify-self:\s*end;/);
  assert.match(STYLE, /\.report__header \.report__sub\s*\{[^}]*grid-column:\s*1 \/ -1;[^}]*grid-row:\s*2;/);
  const controls = STYLE.match(/\.report-tagcontrols\s*\{([^}]*)\}/);
  assert.ok(controls, "the switch group has no rule");
  assert.match(controls[1], /display:\s*flex;/);
  assert.match(controls[1], /flex-wrap:\s*wrap;/);
  assert.match(controls[1], /align-items:\s*flex-start;/);
  assert.match(controls[1], /justify-content:\s*flex-end;/);
  const mode = STYLE.match(/\.report-mode\s*\{([^}]*)\}/);
  assert.ok(mode, "the mode switch has no rule");
  assert.match(mode[1], /display:\s*inline-grid;/);
  assert.match(mode[1], /grid-template-columns:\s*1fr 1fr;/);
  assert.match(mode[1], /border:\s*var\(--base\) solid var\(--control-edge\);/);
  const btn = STYLE.match(/\.report-mode__btn\s*\{([^}]*)\}/);
  assert.ok(btn, "the mode button has no rule");
  assert.match(btn[1], /font-size:\s*var\(--fs-axis\);/);
  assert.match(btn[1], /font-weight:\s*var\(--fw-ui\);/);
  const pressed = STYLE.match(/\.report-mode__btn\[aria-pressed="true"\]\s*\{([^}]*)\}/);
  assert.ok(pressed, "the pressed mode button has no rule");
  assert.match(pressed[1], /background:\s*var\(--ink\);/);
  assert.match(pressed[1], /color:\s*var\(--canvas\);/);
  // One segmented-switch builder serves both views: a group of native buttons
  // carrying its pressed state, so mouse and keyboard operate the same controls.
  const builder = functionSource(APP, "reportModeSwitch");
  assert.ok(builder.length > 0, "reportModeSwitch is missing");
  assert.match(builder, /group\.setAttribute\("role", "group"\);/);
  assert.match(builder, /group\.setAttribute\("aria-label", label\);/);
  assert.match(builder, /group\.setAttribute\("title", label\);/);
  assert.match(builder, /btn\.type = "button";/);
  assert.match(builder, /btn\.setAttribute\(attr, entry\[0\]\);/);
  assert.match(builder, /btn\.setAttribute\("aria-pressed", active === entry\[0\] \? "true" : "false"\);/);
  assert.match(flatSource(builder),
    /btn\.addEventListener\("click", function \(e\) \{ onSelect\(entry\[0\], e\.detail === 0\); \}\);/);
  const tagMeasureSwitch = functionSource(APP, "reportTagMeasureSwitch");
  assert.ok(tagMeasureSwitch.length > 0, "reportTagMeasureSwitch is missing");
  assert.match(tagMeasureSwitch, /"Measure", "data-measure",\s*\[\["fte", "FTE-days"\], \["allocation", "Allocation"\], \["cost", "Cost"\]\],\s*reportTagMeasure, selectReportTagMeasure/);
  const tagModeSwitch = functionSource(APP, "reportTagModeSwitch");
  assert.ok(tagModeSwitch.length > 0, "reportTagModeSwitch is missing");
  assert.match(tagModeSwitch, /"Display", "data-mode",\s*\[\["table", "Table"\], \["area", "Area"\]\],\s*reportTagMode, selectReportTagMode/);
  const tagLevelSwitch = functionSource(APP, "reportTagLevelSwitch");
  assert.ok(tagLevelSwitch.length > 0, "reportTagLevelSwitch is missing");
  assert.match(tagLevelSwitch, /"Level", "data-tag-level",\s*\[\["projects", "Projects"\], \["people", "People"\]\],\s*reportTagLevel, selectReportTagLevel/);
  const projectMeasureSwitch = functionSource(APP, "reportProjectMeasureSwitch");
  assert.ok(projectMeasureSwitch.length > 0, "reportProjectMeasureSwitch is missing");
  assert.match(projectMeasureSwitch, /"Measure", "data-measure",\s*\[\["fte", "FTE-days"\], \["allocation", "Allocation"\], \["cost", "Cost"\]\],\s*reportProjectMeasure, selectReportProjectMeasure/);
  const projectModeSwitch = functionSource(APP, "reportProjectModeSwitch");
  assert.ok(projectModeSwitch.length > 0, "reportProjectModeSwitch is missing");
  assert.match(projectModeSwitch, /"Display", "data-mode",\s*\[\["table", "Table"\], \["area", "Area"\]\],\s*reportProjectMode, selectReportProjectMode/);
  ["Tag", "Project"].forEach((kind) => {
    const selectMode = functionSource(APP, "selectReport" + kind + "Mode");
    assert.ok(selectMode.length > 0, "selectReport" + kind + "Mode is missing");
    assert.match(selectMode, new RegExp("var next = normalizeReport" + kind + "Mode\\(mode\\);"));
    assert.match(selectMode, new RegExp("if \\(next === report" + kind + "Mode\\) return;"));
    assert.match(selectMode, /render\(\);/);
    assert.match(selectMode, /if \(pressedWithKeyboard\) \{/);
    assert.match(selectMode, /persistView\(\);/);
    const selectMeasure = functionSource(APP, "selectReport" + kind + "Measure");
    assert.ok(selectMeasure.length > 0, "selectReport" + kind + "Measure is missing");
    assert.match(selectMeasure, new RegExp("var next = normalizeReport" + kind + "Measure\\(measure\\);"));
    assert.match(selectMeasure, new RegExp("if \\(next === report" + kind + "Measure\\) return;"));
    assert.match(selectMeasure, /render\(\);/);
    assert.match(selectMeasure, /if \(pressedWithKeyboard\) \{/);
    assert.match(selectMeasure, /persistView\(\);/);
  });
  // The group is Measure first, then Table/Area; each merged view puts it in its
  // header while the chooser keeps its own full-width row below.
  const group = functionSource(APP, "reportSwitchGroup");
  assert.ok(group.length > 0, "reportSwitchGroup is missing");
  assert.match(group, /\[\]\.slice\.call\(arguments\)\.forEach/);
  assert.match(group, /if \(switcher\) controls\.appendChild\(switcher\);/);
  assert.match(functionSource(APP, "reportTagControls"),
    /return reportSwitchGroup\(reportTagLevelSwitch\(\), reportTagMeasureSwitch\(\), reportTagModeSwitch\(\)\);/);
  assert.match(functionSource(APP, "reportProjectControls"),
    /return reportSwitchGroup\(reportProjectMeasureSwitch\(\), reportProjectModeSwitch\(\)\);/);
  assert.match(functionSource(APP, "reportPersonControls"),
    /return reportSwitchGroup\(reportPersonMeasureSwitch\(\)\);/);
  const tagSection = functionSource(APP, "reportTagSection");
  assert.match(tagSection, /reportSection\(reportViewHeading\("by-tag", measure, null, planCurrency\), sub, reportTagControls\(\)\)/);
  assert.match(tagSection, /var bar = el\("div", "report-tagbar"\);/);
  assert.match(tagSection, /bar\.appendChild\(reportTagSplit\(levels, scope\)\);/);
  assert.doesNotMatch(tagSection, /bar\.appendChild\(reportTagControls/);
  assert.match(tagSection, /section\.appendChild\(bar\);/);
  const projectSection = functionSource(APP, "reportProjectSection");
  assert.match(projectSection, /reportSection\(reportViewHeading\("by-project", measure, null, planCurrency\), sub, reportProjectControls\(\)\)/);
  assert.match(projectSection, /var bar = el\("div", "report-tagbar"\);/);
  assert.match(projectSection, /bar\.appendChild\(reportTagSplit\(\["projects"\]\)\);/);
  assert.doesNotMatch(projectSection, /bar\.appendChild\(reportProjectControls/);
  assert.match(projectSection, /section\.appendChild\(bar\);/);
  assert.equal((APP.match(/reportTagControls\(\)/g) || []).length, 2,
    "the By tag control group is built or drawn more than once");
  assert.equal((APP.match(/reportProjectControls\(\)/g) || []).length, 2,
    "the By project control group is built or drawn more than once");
  assert.equal((APP.match(/reportPersonControls\(\)/g) || []).length, 2,
    "the By person control group is built or drawn more than once");
});

test("the four report controls carry Measure, Display, Level and Rows labels", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const expectations = [
    ["reportTagMeasureSwitch", "Measure"],
    ["reportProjectMeasureSwitch", "Measure"],
    ["reportPersonMeasureSwitch", "Measure"],
    ["reportTagModeSwitch", "Display"],
    ["reportTagLevelSwitch", "Level"],
    ["reportProjectModeSwitch", "Display"],
    ["reportCatalogModeSwitch", "Rows"],
    ["reportCatalogLevelSwitch", "Level"],
    ["reportMatrixLevelSwitch", "Level"]
  ];
  for (const [name, label] of expectations) {
    const source = functionSource(APP, name);
    assert.ok(source.length > 0, name + " is missing");
    assert.match(source, new RegExp('"' + label + '", "data-'), name + " is not named " + label);
  }
});

test("Area mode draws one stacked chart card per key with a legend and a ruler", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");
  // The section chooses the grid in Area and the table cards otherwise; the
  // empty selection still short-circuits in both modes.
  const section = functionSource(APP, "reportTagSection");
  assert.match(section, /if \(!split\) \{/);
  assert.match(section, /else if \(reportTagMode === "area"\) \{/);
  assert.match(section, /section\.appendChild\(reportAreaGrid\(model, split, measure, reportTagLevel\)\);/);
  assert.match(section, /section\.appendChild\(reportTagTableCards\(model, split, headers, measure\)\);/);
  // One card per key, in the table's own block order, with the same head the
  // table cards wear.
  const grid = functionSource(APP, "reportAreaGrid");
  assert.match(grid, /split\.blocks\.forEach\(function \(block\) \{[\s\S]*grid\.appendChild\(reportAreaCard\(block, model, measure, null, \{ report: "by-tag", level: level \}\)\);/);
  const card = functionSource(APP, "reportAreaCard");
  assert.match(card, /card\.appendChild\(reportTagCardHead\(block, copySpec\)\);/);
  assert.match(card, /report: plotContext\.report/);
  assert.match(card, /var bands = areaBands\(block, measure\);/);
  assert.match(card, /body\.appendChild\(buildAreaChart\(block, bands, model, live, measure, height\)\);/);
  assert.match(card, /live\.setAttribute\("role", "status"\);/);
  assert.match(card, /live\.setAttribute\("aria-live", "polite"\);/);
  assert.match(card, /swatch\.style\.background = areaFill\(band\);/);
  // A legend item is its swatch and tag name alone: no FTE-days figure.
  assert.match(card, /item\.appendChild\(document\.createTextNode\(band\.label\)\);/);
  assert.doesNotMatch(card, /reportFigure\(band\.total\)|el\("b"\)/,
    "reportAreaCard still prints a band total in its legend");
  // The shared card head names the key alone: the table's own Total column
  // and subtotal row carry the figures, and the card head carries none.
  const head = functionSource(APP, "reportTagCardHead");
  assert.match(head, /key\.textContent = block\.label;/);
  assert.doesNotMatch(head, /reportFigure|FTE-days/);
  assert.match(functionSource(APP, "reportTagTableCards"), /card\.appendChild\(reportTagCardHead\(block\)\);/);
  // Every tag table card shares one column plan through a colgroup and fixed
  // layout, so their columns line up across the stack.
  assert.match(functionSource(APP, "reportTable"), /table\.classList\.add\("report-table--cols"\);/);
  assert.match(functionSource(APP, "reportTable"), /group\.appendChild\(el\("col", cls\)\);/);
  assert.match(functionSource(APP, "reportTagTableCards"), /return h\.cls === "report-table__name" \? "report-col--name" : "report-col--num";/);
  assert.match(functionSource(APP, "reportTagTableCards"), /reportTable\(headers, rows, null, cols\)/);
  assert.match(functionSource(APP, "reportTagTableCards"), /reportTable\(headers, \[\{ cells: totalCells, cls: "report-row--total" \}\], "tagtotal", cols\)/);
  assert.match(STYLE, /\.report-table--cols \{[^}]*table-layout:\s*fixed;/);
  // The stack is the size container that plan measures its shrinking column
  // widths and cell padding against, so the columns give way before scrolling.
  assert.match(STYLE, /\.report-tagcards,\s*\.report-projecttable,\s*\.report-persontable,\s*\.report-recordcards \{[^}]*container-type:\s*inline-size;/);
  assert.match(STYLE, /\.report-table--cols th,\s*\.report-table--cols td \{[^}]*padding:[^;]*clamp\(/);
  assert.match(STYLE, /\.report-col--name \{[^}]*width:\s*clamp\(/);
  assert.match(STYLE, /\.report-col--num \{[^}]*width:\s*clamp\(/);
  // The chart stacks the bands bottom-up against the friendly ceiling, paints
  // each in its palette slot, and carries the report chart's focusable ruler.
  const chart = functionSource(APP, "buildAreaChart");
  assert.match(chart, /var max = areaCeiling\(block, measure\);/);
  assert.match(chart, /var ticks = areaMeasureTicks\(measure, max\);/);
  assert.match(chart, /var stacked = areaStack\(bands, geom\);/);
  // The chart is drawn at its card's measured CSS width with a matching
  // viewBox, so plot type keeps the app's pixel size on a wide screen.
  assert.match(chart, /var width = Math\.round\(host\.clientWidth\);/);
  assert.match(chart, /viewBox: "0 0 " \+ width \+ " " \+ chartHeight,/);
  assert.match(functionSource(APP, "reportAreaAxis"), /areaXTickIndices\(labels\.length, geom\.plotW, areaXTickGap\(labels\)\)/);
  assert.match(chart, /path\.style\.fill = areaFill\(entry\.band\);/);
  assert.match(chart, /tabindex: "0"/);
  assert.match(chart, /role: "group"/);
  assert.match(chart, /areaBandIndexAt\(stacked, i, y, geom\)/);
  assert.match(chart, /areaMeasureReadout\(measure, buckets\[i\]\.label, totalValue, readoutBand,/);
  assert.match(chart, /svg\.addEventListener\("pointerleave", hide\);/);
  assert.match(chart, /svg\.addEventListener\("blur", hide\);/);
  assert.match(chart, /var i = chartKeyIndex\(ev\.key, index, buckets\.length\);/);
  // The cards form a responsive two-column grid that drops to one column.
  const areaGrid = STYLE.match(/\.report-areagrid\s*\{([^}]*)\}/);
  assert.ok(areaGrid, "the area grid has no rule");
  assert.match(areaGrid[1], /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(STYLE, /@media \(max-width: 56rem\) \{\s*\.report-areagrid \{ grid-template-columns: 1fr; \}/);
});

test("the by-tag display mode is stored as a view setting, unknown falling back to Table", async () => {
  const started = await startServer();
  servers.push(started.server);
  const stored = await post(started.base, "/api/view", { reportTagMode: "area" });
  assert.equal(stored.reportTagMode, "area");
  const table = await post(started.base, "/api/view", { reportTagMode: "table" });
  assert.equal(table.reportTagMode, "table");
  const unknown = await post(started.base, "/api/view", { reportTagMode: "chart" });
  assert.equal(unknown.reportTagMode, "table");
});

test("report table definitions and cell explanations are exposed off-screen as well as on hover", () => {
  const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const table = functionSource(APP, "reportTable");
  // A head's definition and a cell's explanation each get a native title (the
  // pointer copy, unchanged) and an aria-describedby pointing at a sr-only copy
  // held outside the table, so the table's own text is untouched.
  assert.match(table, /if \(h\.title\) \{\s*th\.title = h\.title;\s*describe\(th, h\.title\);/);
  assert.match(table, /if \(cell\.title\) \{\s*td\.title = cell\.title;\s*describe\(td, cell\.title\);/);
  assert.match(table, /if \(cell\.description\) describe\(td, cell\.description\);/);
  assert.match(table, /cell\.definitions\.forEach\(function \(def\) \{ describe\(def\.node, def\.text\); \}\);/);
  assert.match(table, /pendingDefinitions\.push\(\{ id: id, text: text \}\);/);
  assert.match(table, /node\.setAttribute\("aria-describedby", existing \? existing \+ " " \+ id : id\);/);
  assert.match(table, /node\.setAttribute\("tabindex", "0"\);/);
  assert.match(table, /var host = el\("div", "sr-only"\);/);
  assert.match(table, /host\.setAttribute\("data-report-definitions", ""\);/);
  assert.match(table, /wrap\.appendChild\(host\);/);
  assert.match(table, /th\.setAttribute\("scope", "col"\);/);
  // The by-tag row name's weight explanation, the matrix foot entry's carrier
  // count and the area legend's band explanation hand their node and text to
  // the same rule rather than keeping a hover-only title.
  assert.match(functionSource(APP, "reportTagNameCell"), /return \{ node: label, cls: "report-table__name", description: r\.title \|\| "" \};/);
  const entries = functionSource(APP, "reportMatrixEntries");
  assert.match(entries, /if \(entry\.title\) item\.title = entry\.title;/);
  assert.match(entries, /definitions\.push\(\{ node: item, text: entry\.title \}\);/);
  assert.match(entries, /return \{ node: box, definitions: definitions \};/);
  assert.match(functionSource(APP, "reportAreaCard"), /addReportDefinition\(legendDefinitions, item, band\.title\);/);
  assert.match(functionSource(APP, "addReportDefinition"), /node\.setAttribute\("aria-describedby", existing \? existing \+ " " \+ id : id\);/);
});
