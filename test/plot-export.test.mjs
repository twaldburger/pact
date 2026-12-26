/*
 * Copying a report plot: the wording derived from the current report state,
 * and the standalone light-paper SVG the slide PNG is rendered from. Everything
 * here reads public/lib/plot-export.mjs directly; the browser measurements live
 * in report-plot-copy-measured.test.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { reportContent } from "../public/lib/report-content.mjs";
import { milestoneMarks } from "../public/lib/milestones.mjs";
import { LABEL_SEPARATOR } from "../public/lib/label.mjs";
import {
  PLOT_EXPORT,
  PLOT_PAPER,
  buildPlotExportSvg,
  plotExportWording,
  plotFileName,
  plotKeyTitle,
  plotMeasureAxisLabel
} from "../public/lib/plot-export.mjs";

const RANGE_2027 = { start: "2027-01-01", end: "2027-12-31" };

function fixture() {
  return {
    range: RANGE_2027,
    milestones: [
      { id: "launch", name: "Launch", date: "2027-03-05", colour: 1, tags: [], notes: "", projectIds: [] }
    ],
    people: [
      { id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: [] }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: ["api:Solar", "api:Lunar", "skill:Backend", "Review"] },
      { id: "borealis", name: "Borealis", colour: 1, tags: ["api:Solar", "skill:Frontend"] },
      { id: "solo", name: "Solo", colour: 2, tags: [] }
    ],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", start: "2027-01-01", end: "2027-12-31", share: 50, tags: [], note: "" },
      { id: "a2", projectId: "borealis", personId: "anna", start: "2027-01-01", end: "2027-12-31", share: 25, tags: [], note: "" },
      { id: "a3", projectId: "solo", personId: "anna", start: "2027-01-01", end: "2027-12-31", share: 25, tags: [], note: "" }
    ],
    holidays: [],
    tagColours: { colours: {} }
  };
}

function modelFor(plan, zoom) {
  return reportContent({
    projects: plan.projects,
    people: plan.people,
    assignments: plan.assignments
  }, plan, { zoom: zoom || "month" });
}

function marksFor(plan) {
  return milestoneMarks(plan.milestones, plan.projects, plan.projects.map((p) => p.id),
    plan.range.start, 365);
}

/* --- wording -------------------------------------------------------------- */

test("a By tag plot title names its level, measure and key in the settled wording", () => {
  assert.equal(plotExportWording({
    report: "by-tag", level: "projects", measure: "allocation", key: "api",
    zoom: "month", range: RANGE_2027
  }).title, "Project allocation by API tags");
  assert.equal(plotExportWording({
    report: "by-tag", level: "projects", measure: "fte", key: "api",
    zoom: "month", range: RANGE_2027
  }).title, "Project FTE-days by API tags");
  assert.equal(plotExportWording({
    report: "by-tag", level: "people", measure: "allocation", key: "team",
    zoom: "month", range: RANGE_2027
  }).title, "People allocation by team tags");
  assert.equal(plotExportWording({
    report: "by-tag", level: "people", measure: "fte", key: "function",
    zoom: "month", range: RANGE_2027
  }).title, "People FTE-days by function tags");
  assert.equal(plotExportWording({
    report: "by-tag", level: "projects", measure: "cost", key: "api",
    zoom: "month", range: RANGE_2027
  }).title, "Project cost by API tags (USD)");
  assert.equal(plotExportWording({
    report: "by-tag", level: "projects", measure: "cost", key: "api",
    zoom: "month", range: RANGE_2027, currency: "CHF"
  }).title, "Project cost by API tags (CHF)");
  assert.equal(plotExportWording({
    report: "by-tag", level: "people", measure: "cost", key: "team",
    zoom: "month", range: RANGE_2027
  }).title, "People cost by team tags (USD)");
  assert.equal(plotExportWording({
    report: "by-tag", level: "projects", measure: "cost", key: "",
    zoom: "month", range: RANGE_2027, currency: "EUR"
  }).title, "Project cost by tag (EUR)");
});

test("a no-key By tag plot falls back to by tag and other keys stay as stored", () => {
  const noKey = plotExportWording({
    report: "by-tag", level: "projects", measure: "allocation", key: "",
    zoom: "month", range: RANGE_2027
  });
  assert.equal(noKey.title, "Project allocation by tag");
  const programme = plotExportWording({
    report: "by-tag", level: "projects", measure: "fte", key: "programme",
    zoom: "month", range: RANGE_2027
  });
  assert.equal(programme.title, "Project FTE-days by programme tags");
  assert.equal(plotKeyTitle("api"), "API");
  assert.equal(plotKeyTitle("API"), "API");
  assert.equal(plotKeyTitle("api2"), "api2");
  assert.equal(plotKeyTitle(""), "");
});

test("axis labels and period follow the measure, the report zoom and the plan period", () => {
  const projects = plotExportWording({
    report: "by-tag", level: "projects", measure: "allocation", key: "api",
    zoom: "month", range: RANGE_2027
  });
  assert.equal(projects.yLabel, "Allocation");
  assert.equal(projects.xLabel, "Month");
  assert.equal(projects.period, "Jan - Dec 2027");
  assert.equal(projects.fileName, "pact-project-allocation-by-api-tags.png");
  assert.equal(plotExportWording({
    report: "by-tag", level: "projects", measure: "fte", key: "api", zoom: "week", range: RANGE_2027
  }).xLabel, "Week");
  assert.equal(plotExportWording({
    report: "by-tag", level: "projects", measure: "fte", key: "api", zoom: "day", range: RANGE_2027
  }).xLabel, "Day");
  assert.equal(plotExportWording({
    report: "by-tag", level: "projects", measure: "fte", key: "api", zoom: "sprint", range: RANGE_2027
  }).xLabel, "Sprint");
  assert.equal(plotMeasureAxisLabel("allocation"), "Allocation");
  assert.equal(plotMeasureAxisLabel("fte"), "FTE-days");
  assert.equal(plotMeasureAxisLabel("cost"), "Cost");
  const cost = plotExportWording({
    report: "by-tag", level: "projects", measure: "cost", key: "api",
    zoom: "month", range: RANGE_2027
  });
  assert.equal(cost.yLabel, "Cost");
  assert.equal(cost.fileName, "pact-project-cost-by-api-tags-usd.png");
  assert.equal(plotExportWording({
    report: "by-tag", level: "projects", measure: "fte", key: "api",
    zoom: "month", range: { start: "2027-02-01", end: "2027-02-28" }
  }).period, "Feb 2027");
});

test("By project uses its report heading and measure, and Utilisation uses its own name", () => {
  const projectAlloc = plotExportWording({
    report: "by-project", measure: "allocation", zoom: "month", range: RANGE_2027
  });
  assert.deepEqual({
    title: projectAlloc.title, yLabel: projectAlloc.yLabel, xLabel: projectAlloc.xLabel,
    period: projectAlloc.period, fileName: projectAlloc.fileName
  }, {
    title: "Allocation by project",
    yLabel: "Allocation",
    xLabel: "Month",
    period: "Jan - Dec 2027",
    fileName: "pact-allocation-by-project.png"
  });
  const projectFte = plotExportWording({
    report: "by-project", measure: "fte", zoom: "month", range: RANGE_2027
  });
  assert.equal(projectFte.title, "FTE-days by project");
  assert.equal(projectFte.yLabel, "FTE-days");
  const projectCost = plotExportWording({
    report: "by-project", measure: "cost", zoom: "month", range: RANGE_2027
  });
  assert.equal(projectCost.title, "Cost by project (USD)");
  assert.equal(projectCost.yLabel, "Cost");
  assert.equal(plotExportWording({
    report: "by-project", measure: "cost", zoom: "month", range: RANGE_2027, currency: "EUR"
  }).title, "Cost by project (EUR)");

  const utilisation = plotExportWording({
    report: "allocation", zoom: "month", range: RANGE_2027
  });
  assert.deepEqual({
    title: utilisation.title, yLabel: utilisation.yLabel, xLabel: utilisation.xLabel,
    period: utilisation.period, fileName: utilisation.fileName
  }, {
    title: "Utilisation",
    yLabel: "FTE-days",
    xLabel: "Month",
    period: "Jan - Dec 2027",
    fileName: "pact-utilisation.png"
  });
  assert.equal(plotFileName("Project FTE-days by API tags"), "pact-project-fte-days-by-api-tags.png");
});

/* --- exported SVG composition --------------------------------------------- */

test("the stacked export is a standalone light-paper slide with title, axes, bands, legend and period", () => {
  const plan = fixture();
  const model = modelFor(plan);
  const block = model.allocationByTag.blocks.find((b) => b.key === "api");
  assert.ok(block, "the fixture's api block is missing");
  const wording = plotExportWording({
    report: "by-tag", level: "projects", measure: "allocation", key: block.key,
    zoom: "month", range: plan.range
  });
  const out = buildPlotExportSvg({
    kind: "stacked",
    wording: wording,
    measure: "allocation",
    buckets: model.buckets,
    block: block,
    palette: "paired",
    milestones: { on: false, marks: marksFor(plan) }
  });
  assert.match(out.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(out.svg, new RegExp("fill=\"" + PLOT_PAPER.paper + "\""));
  assert.match(out.svg, new RegExp("fill=\"" + PLOT_PAPER.ink + "\""));
  assert.ok(out.svg.includes(">Project allocation by API tags<"), "the title is missing");
  assert.ok(out.svg.includes(">Allocation<"), "the y-axis label is missing");
  assert.ok(out.svg.includes(">Month<"), "the x-axis label is missing");
  assert.ok(out.svg.includes(">Jan - Dec 2027<"), "the period subtitle is missing");
  // Legend names the block's bands, and the bands keep their configured and
  // fallback palette colours.
  assert.ok(out.svg.includes(">Solar<"), "the Solar legend item is missing");
  assert.ok(out.svg.includes(">Lunar<"), "the Lunar legend item is missing");
  assert.ok(out.svg.includes("#a6cee3") || out.svg.includes("#1f78b4"),
    "the band palette fills are missing");
  // Ticks and grid are drawn.
  assert.ok(out.svg.includes(">80%<"), "the percentage ticks are missing");
  assert.ok(out.svg.includes(PLOT_PAPER.rule), "the grid rules are missing");
  // No app chrome, ruler, readout, tooltip, focus ring or button is exported.
  assert.doesNotMatch(out.svg, /report-chart__readout|report-chart__rule|is-reading/);
  assert.doesNotMatch(out.svg, /tabindex|role="button"|Copy plot|<button|<foreignObject|pact-toast/);
  assert.equal(out.width, PLOT_EXPORT.width);
  assert.equal(out.width * PLOT_EXPORT.scale, 2880);
  assert.ok(out.height > 0);
});

test("the 3x export pins its slide dimensions and keeps clear space beside the y-axis label", () => {
  const plan = fixture();
  const model = modelFor(plan);
  const block = model.allocationByTag.blocks.find((b) => b.key === "api");
  const wording = plotExportWording({
    report: "by-tag", level: "projects", measure: "allocation", key: block.key,
    zoom: "month", range: plan.range
  });
  const out = buildPlotExportSvg({
    kind: "stacked", wording, measure: "allocation", buckets: model.buckets, block,
    palette: "paired", milestones: { on: false, marks: marksFor(plan) }
  });
  assert.equal(PLOT_EXPORT.scale, 3);
  assert.equal(PLOT_EXPORT.width, 960);
  assert.equal(out.width, 960);
  assert.equal(out.width * PLOT_EXPORT.scale, 2880);
  assert.equal(out.height, 606);
  assert.equal(out.height * PLOT_EXPORT.scale, 1818);
  assert.match(out.svg, /width="960" height="606"/);

  const texts = [];
  for (const match of out.svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)) {
    const attrs = {};
    for (const attr of match[1].matchAll(/([a-z-]+)="([^"]*)"/g)) attrs[attr[1]] = attr[2];
    texts.push({ attrs, text: match[2] });
  }
  const yLabel = texts.find((entry) => (entry.attrs.transform || "").startsWith("rotate(-90 "));
  assert.ok(yLabel, "the rotated y-axis label is missing");
  assert.equal(yLabel.text, "Allocation");
  assert.equal(Number(yLabel.attrs.x), PLOT_EXPORT.yLabelX);
  // A rotated label's horizontal extent is half its font size either side of
  // its centre; the widest percentage tick is 100% at the tick type's size.
  const yLabelRight = PLOT_EXPORT.yLabelX + PLOT_EXPORT.axisLabelSize / 2;
  const tickLabels = texts.filter((entry) =>
    entry.attrs["text-anchor"] === "end" &&
    Number(entry.attrs.x) === PLOT_EXPORT.left - 10 &&
    Number(entry.attrs.y) >= PLOT_EXPORT.top &&
    Number(entry.attrs.y) <= PLOT_EXPORT.top + PLOT_EXPORT.plotHeight + 10);
  assert.ok(tickLabels.length >= 3, "the y tick labels are missing");
  const tickLeft = (PLOT_EXPORT.left - 10) - "100%".length * PLOT_EXPORT.tickSize * 0.56;
  assert.ok(tickLeft - yLabelRight >= 16,
    "the y-axis label has only " + (tickLeft - yLabelRight) + "px before the tick labels");
  assert.ok(yLabelRight < PLOT_EXPORT.left - 16, "the y-axis label is too close to the plot axis");

  const title = texts.find((entry) => entry.text === wording.title);
  const period = texts.find((entry) => entry.text === wording.period);
  const xLabel = texts.find((entry) => entry.text === wording.xLabel);
  assert.equal(Number(title.attrs.x), PLOT_EXPORT.left);
  assert.equal(Number(period.attrs.x), PLOT_EXPORT.right);
  assert.equal(period.attrs["text-anchor"], "end");
  assert.equal(Number(xLabel.attrs.x), (PLOT_EXPORT.left + PLOT_EXPORT.right) / 2);
  assert.equal(xLabel.attrs["text-anchor"], "middle");
});

test("the export carries one palette's project colours and the light paper whatever theme is active", () => {
  const plan = fixture();
  const model = modelFor(plan);
  const block = model.byTagSplit.blocks.find((b) => b.key === "api");
  const wording = plotExportWording({
    report: "by-tag", level: "projects", measure: "fte", key: block.key,
    zoom: "month", range: plan.range
  });
  const paired = buildPlotExportSvg({
    kind: "stacked", wording, measure: "fte", buckets: model.buckets, block,
    palette: "paired", milestones: { on: false, marks: [] }
  });
  const set3 = buildPlotExportSvg({
    kind: "stacked", wording, measure: "fte", buckets: model.buckets, block,
    palette: "set3", milestones: { on: false, marks: [] }
  });
  assert.notEqual(paired.svg, set3.svg);
  assert.ok(paired.svg.includes("#a6cee3") && paired.svg.includes("#1f78b4"));
  assert.ok(set3.svg.includes("#8dd3c7") && set3.svg.includes("#ffffb3"));
  assert.ok(set3.svg.includes(PLOT_PAPER.paper));
  assert.ok(set3.svg.includes(PLOT_PAPER.ink));
  // The fixed light paper does not vary with any app theme token.
  assert.match(set3.svg, new RegExp("fill=\"" + PLOT_PAPER.paper + "\""));
});

test("milestones are drawn as rules and labels only while the Milestones switch is on", () => {
  const plan = fixture();
  const model = modelFor(plan);
  const block = model.byTagSplit.blocks.find((b) => b.key === "api");
  const wording = plotExportWording({
    report: "by-tag", level: "projects", measure: "fte", key: block.key,
    zoom: "month", range: plan.range
  });
  const on = buildPlotExportSvg({
    kind: "stacked", wording, measure: "fte", buckets: model.buckets, block,
    palette: "paired", milestones: { on: true, marks: marksFor(plan) }
  });
  const off = buildPlotExportSvg({
    kind: "stacked", wording, measure: "fte", buckets: model.buckets, block,
    palette: "paired", milestones: { on: false, marks: marksFor(plan) }
  });
  const label = "Launch" + LABEL_SEPARATOR + "5 Mar";
  assert.ok(on.svg.includes(">" + label + "<"), "the milestone label is missing from the export");
  // The milestone's own palette slot colours its rule.
  assert.match(on.svg, new RegExp("stroke=\"#1f78b4\"[^>]*stroke-width=\"1.25\""));
  assert.equal(off.svg.includes(">" + label + "<"), false, "milestones drew with the switch off");
  assert.equal(off.svg.includes("stroke=\"#1f78b4\""), false, "a milestone rule drew with the switch off");
});

test("the Utilisation export carries capacity and allocation notation, legend, and a glyph-free slide frame", () => {
  const plan = fixture();
  const model = modelFor(plan);
  const wording = plotExportWording({ report: "allocation", zoom: "month", range: plan.range });
  const out = buildPlotExportSvg({
    kind: "utilisation",
    wording: wording,
    buckets: model.buckets,
    chart: model.allocationChart,
    palette: "paired",
    milestones: { on: true, marks: marksFor(plan) }
  });
  assert.ok(out.svg.includes(">Utilisation<"));
  assert.ok(out.svg.includes(">FTE-days<"));
  assert.ok(out.svg.includes(">Allocation<") && out.svg.includes(">Capacity<"));
  assert.ok(out.svg.includes(PLOT_PAPER.off), "the capacity roof band fill is missing");
  assert.ok(out.svg.includes("pattern id=\"pact-export-hatch\""), "the over-allocation hatch is missing");
  assert.ok(out.svg.includes(">Launch" + LABEL_SEPARATOR + "5 Mar<"), "the milestone label is missing");
  assert.equal(out.svg.includes(">Capacity vs allocation<"), false,
    "the card head chrome leaked into the exported slide");
  assert.doesNotMatch(out.svg, /report-chart__readout|report-chart__rule|is-reading|tabindex|Copy plot/);
});

test("an inlined font is carried inside the standalone SVG when supplied", () => {
  const plan = fixture();
  const model = modelFor(plan);
  const block = model.byTagSplit.blocks.find((b) => b.key === "api");
  const wording = plotExportWording({
    report: "by-tag", level: "projects", measure: "fte", key: block.key,
    zoom: "month", range: plan.range
  });
  const out = buildPlotExportSvg({
    kind: "stacked", wording, measure: "fte", buckets: model.buckets, block,
    palette: "paired", milestones: { on: false, marks: [] },
    fontDataUri: "data:font/woff2;base64,AAAA"
  });
  assert.ok(out.svg.includes("<style>"));
  assert.ok(out.svg.includes("@font-face"));
  assert.ok(out.svg.includes("data:font/woff2;base64,AAAA"));
  assert.ok(out.svg.includes("Archivo"));
});
