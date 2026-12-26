/*
 * The wording and the standalone slide SVG for copying a report plot to the
 * clipboard as a PowerPoint-ready PNG.
 *
 * The wording is derived from the report state rather than stored: a By tag
 * card names its level, measure and key, By project uses its report heading,
 * and Utilisation uses its own name. The SVG is composed from the same pure
 * chart rules the app draws with, on a fixed light paper with the active
 * palette's project and milestone colours, so the image renders the same
 * whatever theme the app is shown in and carries no ruler, readout, hover
 * title or app chrome.
 *
 * A plain ES module with no DOM, so the browser (public/app.js) and
 * `node --test` read the same source. Every rule here is pure.
 */
import { rangeLabel } from "./label.mjs";
import { reportBucketLabel } from "./report.mjs";
import { reportViewHeading } from "./report-views.mjs";
import { PALETTES, PALETTE_DEFAULT } from "./palette.mjs";
import {
  areaBands,
  areaCeiling,
  areaMeasureTicks,
  areaStack,
  areaXTickGap,
  areaXTickIndices,
  areaYTicks
} from "./report-area.mjs";
import {
  chartAreaPath,
  chartCeiling,
  chartLinePath,
  chartMilestoneRules,
  chartOverPath,
  chartX,
  chartY
} from "./chart.mjs";
import { milestoneAxisSlots } from "./milestones.mjs";
import { normalizeCurrency } from "./cost.mjs";

// The exported slide's fixed light paper, independent of the app's own theme.
// The inks and rules are the app's light tokens so the chart notation matches
// the plot it was copied from; the project and milestone fills come from the
// active palette.
export const PLOT_PAPER = Object.freeze({
  paper: "#FFFFFF",
  ink: "#16323A",
  inkSoft: "#5C6F72",
  rule: "#DEE4E1",
  ruleStrong: "#B9C4C0",
  off: "#EDF0EE",
  signal: "#9E2B25",
  font: "Archivo, 'Helvetica Neue', Arial, sans-serif"
});

// The slide's own 16:9-friendly frame in SVG units. At the 3x export scale a
// 960-wide slide lands on a 2880-pixel PNG, in the slide-ready range. The left
// margin leaves room for the tick labels and a clear gap before the rotated
// y-axis label.
export const PLOT_EXPORT = Object.freeze({
  width: 960,
  scale: 3,
  left: 108,
  right: 904,
  yLabelX: 40,
  top: 96,
  plotHeight: 360,
  titleY: 54,
  titleSize: 26,
  periodSize: 14,
  axisLabelSize: 15,
  tickSize: 13,
  legendSize: 14,
  milestoneSize: 12,
  legendGap: 24,
  legendRow: 26
});

// A title as a safe, readable file name: lowercase words joined by hyphens
// under PACT's own prefix.
export function plotFileName(title) {
  var slug = String(title == null ? "" : title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return "pact-" + (slug || "plot") + ".png";
}

// A tag key as the slide's title writes it: the api key as API, every other
// key exactly as stored, and no key as no word at all.
export function plotKeyTitle(key) {
  var text = key == null ? "" : String(key);
  if (!text) return "";
  return text.toLowerCase() === "api" ? "API" : text;
}

// The active measure as its y-axis label names it.
export function plotMeasureAxisLabel(measure) {
  if (measure === "allocation") return "Allocation";
  if (measure === "cost") return "Cost";
  return "FTE-days";
}

// The title, axis labels, period subtitle and file name for one plot:
//   - By tag card: `Project allocation by API tags` or `Project FTE-days by
//     API tags`, People at the People level, no key falling back to `by tag`;
//     under Cost the title carries the plan's Currency, `Project cost by API
//     tags (USD)`;
//   - By project: the report's own heading, e.g. `Allocation by project` or
//     `Cost by project (USD)`;
//   - Utilisation: its own name, with FTE-days as its vertical measure.
export function plotExportWording(input) {
  var state = input || {};
  var xLabel = reportBucketLabel(state.zoom);
  var period = state.range && state.range.start && state.range.end
    ? rangeLabel(state.range.start, state.range.end)
    : "";
  var title;
  var yLabel;
  if (state.report === "by-tag") {
    var level = state.level === "people" ? "People" : "Project";
    var measureWord = state.measure === "allocation" ? "allocation"
      : state.measure === "cost" ? "cost" : "FTE-days";
    var keyTitle = plotKeyTitle(state.key);
    title = keyTitle
      ? level + " " + measureWord + " by " + keyTitle + " tags"
      : level + " " + measureWord + " by tag";
    if (state.measure === "cost") title += " (" + normalizeCurrency(state.currency) + ")";
    yLabel = plotMeasureAxisLabel(state.measure);
  } else if (state.report === "by-project") {
    title = reportViewHeading("by-project", state.measure, null, state.currency);
    yLabel = plotMeasureAxisLabel(state.measure);
  } else {
    title = "Utilisation";
    yLabel = "FTE-days";
  }
  return { title: title, yLabel: yLabel, xLabel: xLabel, period: period, fileName: plotFileName(title) };
}

// The active palette's fill for a slot, falling back to the palette's first
// fill exactly as the app's own activeColour does.
export function plotColour(paletteName, slot) {
  var palette = PALETTES[paletteName] || PALETTES[PALETTE_DEFAULT];
  return Number.isInteger(slot) && slot >= 0 && slot < palette.length ? palette[slot] : palette[0];
}

function bandColour(paletteName, band) {
  if (!band || band.neutral || !Number.isInteger(band.slot)) return PLOT_PAPER.ruleStrong;
  return plotColour(paletteName, band.slot);
}

function escapeXml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmt(value) {
  var number = Number(value);
  if (!Number.isFinite(number)) return "0";
  return String(Math.round(number * 100) / 100);
}

function tag(name, attrs, body) {
  var out = "<" + name;
  var keys = Object.keys(attrs || {});
  for (var i = 0; i < keys.length; i++) {
    var value = attrs[keys[i]];
    if (value === undefined || value === null) continue;
    out += " " + keys[i] + "=\"" + escapeXml(value) + "\"";
  }
  if (body === undefined || body === null) return out + "/>";
  return out + ">" + body + "</" + name + ">";
}

function textEl(x, y, text, attrs) {
  var all = Object.assign({
    x: fmt(x),
    y: fmt(y),
    fill: PLOT_PAPER.ink,
    "font-size": PLOT_EXPORT.tickSize
  }, attrs || {});
  return tag("text", all, escapeXml(text));
}

function exportGeometry(count, max) {
  var plotW = PLOT_EXPORT.right - PLOT_EXPORT.left;
  return {
    left: PLOT_EXPORT.left,
    top: PLOT_EXPORT.top,
    plotW: plotW,
    plotH: PLOT_EXPORT.plotHeight,
    bw: plotW / Math.max(1, count),
    max: max,
    count: count
  };
}

function drawAxis(geom, ticks, labels) {
  var out = "";
  ticks.forEach(function (tick) {
    var y = chartY(tick.value, geom);
    out += tag("line", {
      x1: fmt(geom.left), x2: fmt(geom.left + geom.plotW),
      y1: fmt(y), y2: fmt(y),
      stroke: PLOT_PAPER.rule, "stroke-width": "1"
    });
    out += textEl(geom.left - 10, y + 4, tick.label, {
      "text-anchor": "end",
      fill: PLOT_PAPER.inkSoft
    });
  });
  var base = geom.top + geom.plotH;
  out += tag("line", {
    x1: fmt(geom.left), x2: fmt(geom.left + geom.plotW),
    y1: fmt(base), y2: fmt(base),
    stroke: PLOT_PAPER.ruleStrong, "stroke-width": "1"
  });
  areaXTickIndices(labels.length, geom.plotW, areaXTickGap(labels)).forEach(function (index) {
    out += textEl(chartX(index, geom), base + 24, labels[index], {
      "text-anchor": "middle",
      fill: PLOT_PAPER.inkSoft
    });
  });
  return out;
}

function defaultMeasureText(text) {
  return String(text).length * PLOT_EXPORT.milestoneSize * 0.56;
}

function drawMilestones(spec, geom) {
  var milestones = spec.milestones || {};
  var buckets = Array.isArray(spec.buckets) ? spec.buckets : [];
  var rules = chartMilestoneRules(milestones.marks, milestones.on === true, buckets, geom);
  if (!rules.length) return "";
  var widthOf = typeof spec.measureText === "function" ? spec.measureText : defaultMeasureText;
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
    inset: 4,
    widthOf: widthOf
  });
  var out = "";
  rules.forEach(function (rule, index) {
    out += tag("line", {
      x1: fmt(rule.x), x2: fmt(rule.x),
      y1: fmt(geom.top), y2: fmt(geom.top + geom.plotH),
      stroke: plotColour(spec.palette, rule.mark.colour),
      "stroke-width": "1.25"
    });
    var slot = slots[index];
    if (!slot || !slot.label) return;
    out += textEl(rule.x + 4, geom.top + 14, slot.label, {
      fill: PLOT_PAPER.inkSoft,
      "font-size": PLOT_EXPORT.milestoneSize
    });
  });
  return out;
}

function drawLegend(entries, startY) {
  var size = PLOT_EXPORT.legendSize;
  var x = PLOT_EXPORT.left;
  var row = 0;
  var out = "";
  entries.forEach(function (entry) {
    var label = String(entry.label == null ? "" : entry.label);
    var itemWidth = 18 + label.length * size * 0.56;
    if (x > PLOT_EXPORT.left && x + itemWidth > PLOT_EXPORT.right) {
      x = PLOT_EXPORT.left;
      row += 1;
    }
    var y = startY + row * PLOT_EXPORT.legendRow;
    out += tag("rect", {
      x: fmt(x), y: fmt(y - 10), width: "12", height: "12", rx: "2",
      fill: entry.fill,
      stroke: entry.stroke || "none",
      "stroke-width": entry.stroke ? "1" : "0"
    });
    if (entry.topLine) {
      out += tag("line", {
        x1: fmt(x), x2: fmt(x + 12), y1: fmt(y - 10), y2: fmt(y - 10),
        stroke: entry.topLine, "stroke-width": "1.5"
      });
    }
    out += textEl(x + 18, y, label, {
      fill: PLOT_PAPER.inkSoft,
      "font-size": size
    });
    x += itemWidth + PLOT_EXPORT.legendGap;
  });
  return { svg: out, rows: row + 1 };
}

function stackedParts(spec) {
  var buckets = Array.isArray(spec.buckets) ? spec.buckets : [];
  var labels = buckets.map(function (bucket) { return bucket.label; });
  var block = spec.block || { rows: [], total: { cells: [] } };
  var max = areaCeiling(block, spec.measure);
  var geom = exportGeometry(buckets.length, max);
  var ticks = areaMeasureTicks(spec.measure, max, spec.currency);
  var bands = areaBands(block, spec.measure);
  var stacked = areaStack(bands, geom);
  var body = drawAxis(geom, ticks, labels) + drawMilestones(spec, geom);
  stacked.forEach(function (entry) {
    body += tag("path", {
      d: entry.path,
      fill: bandColour(spec.palette, entry.band),
      stroke: PLOT_PAPER.paper,
      "stroke-width": "1.25",
      "stroke-linejoin": "round"
    });
  });
  var legend = bands.map(function (band) {
    return { label: band.label, fill: bandColour(spec.palette, band) };
  });
  return { geom: geom, body: body, legend: legend };
}

function utilisationParts(spec) {
  var source = spec.chart || {};
  var buckets = Array.isArray(source.buckets) ? source.buckets : [];
  var labels = buckets.map(function (bucket) { return bucket.label; });
  var peak = buckets.reduce(function (most, bucket) {
    return Math.max(most, Number(bucket.capacity) || 0, Number(bucket.alloc) || 0);
  }, 0);
  var max = chartCeiling(peak);
  var geom = exportGeometry(buckets.length, max);
  var ticks = areaYTicks(max);
  var hatchId = "pact-export-hatch";
  var defs = tag("defs", null, tag("pattern", {
    id: hatchId, width: 7, height: 7,
    patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)"
  },
    tag("rect", { width: 7, height: 7, fill: PLOT_PAPER.signal, "fill-opacity": "0.12" }) +
    tag("line", { x1: 0, y1: 0, x2: 0, y2: 7, stroke: PLOT_PAPER.signal, "stroke-width": "1.5" })));
  var body = defs;
  body += tag("path", {
    d: chartAreaPath(buckets, geom, "capacity"),
    fill: PLOT_PAPER.off
  });
  body += drawAxis(geom, ticks, labels);
  body += drawMilestones(spec, geom);
  body += tag("path", {
    d: chartAreaPath(buckets, geom, "alloc"),
    fill: PLOT_PAPER.ink,
    "fill-opacity": "0.1"
  });
  var overPath = chartOverPath(buckets, geom);
  if (overPath) {
    body += tag("path", {
      d: overPath,
      fill: "url(#" + hatchId + ")",
      stroke: PLOT_PAPER.signal,
      "stroke-width": "1",
      "stroke-linejoin": "round"
    });
  }
  body += tag("path", {
    d: chartLinePath(buckets, geom, "capacity"),
    fill: "none",
    stroke: PLOT_PAPER.inkSoft,
    "stroke-width": "1.5",
    "stroke-linejoin": "round"
  });
  body += tag("path", {
    d: chartLinePath(buckets, geom, "alloc"),
    fill: "none",
    stroke: PLOT_PAPER.ink,
    "stroke-width": "2",
    "stroke-linejoin": "round"
  });
  return {
    geom: geom,
    body: body,
    legend: [
      { label: "Allocation", fill: PLOT_PAPER.ink },
      { label: "Capacity", fill: PLOT_PAPER.off, stroke: PLOT_PAPER.ruleStrong, topLine: PLOT_PAPER.inkSoft }
    ]
  };
}

/*
 * One self-contained standalone slide SVG: a fixed light paper, the title and
 * period subtitle, the y-axis label beside the plot, the plot itself, the
 * x-axis label and the legend. `spec` carries the wording (plotExportWording),
 * the active palette, the model's buckets and either a stacked `block` with
 * `measure` or a Utilisation `chart`, the milestone marks and switch, and an
 * optional `fontDataUri` to inline the app's font. An optional `measureText`
 * fits milestone labels in the export's own font.
 */
export function buildPlotExportSvg(spec) {
  var input = spec || {};
  var wording = input.wording || plotExportWording({
    report: "by-tag", measure: input.measure, zoom: "month", range: null
  });
  var width = PLOT_EXPORT.width;
  var parts = input.kind === "utilisation" ? utilisationParts(input) : stackedParts(input);
  var base = PLOT_EXPORT.top + PLOT_EXPORT.plotHeight;
  var xLabelY = base + 58;
  var legendStartY = base + 96;
  var legend = drawLegend(parts.legend, legendStartY);
  var height = legendStartY + Math.max(1, legend.rows) * PLOT_EXPORT.legendRow + 28;
  var fontStyle = input.fontDataUri
    ? "@font-face{font-family:\"Archivo\";src:url(\"" + input.fontDataUri +
      "\") format(\"woff2-variations\");font-weight:100 900;font-stretch:62% 125%;font-style:normal;}"
    : "";
  var style = "<style>" + fontStyle + "text{font-family:" + PLOT_PAPER.font + ";}</style>";
  var midY = PLOT_EXPORT.top + PLOT_EXPORT.plotHeight / 2;
  var title = wording.title == null ? "" : wording.title;
  var svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"" + width + "\" height=\"" +
    fmt(height) + "\" viewBox=\"0 0 " + width + " " + fmt(height) + "\" role=\"img\">" +
    style +
    tag("rect", { x: 0, y: 0, width: width, height: fmt(height), fill: PLOT_PAPER.paper }) +
    textEl(PLOT_EXPORT.left, PLOT_EXPORT.titleY, title, {
      fill: PLOT_PAPER.ink,
      "font-size": PLOT_EXPORT.titleSize,
      "font-weight": "700"
    }) +
    textEl(PLOT_EXPORT.right, PLOT_EXPORT.titleY, wording.period || "", {
      "text-anchor": "end",
      fill: PLOT_PAPER.inkSoft,
      "font-size": PLOT_EXPORT.periodSize
    }) +
    textEl(PLOT_EXPORT.yLabelX, midY, wording.yLabel || "", {
      "text-anchor": "middle",
      transform: "rotate(-90 " + PLOT_EXPORT.yLabelX + " " + fmt(midY) + ")",
      fill: PLOT_PAPER.inkSoft,
      "font-size": PLOT_EXPORT.axisLabelSize,
      "font-weight": "600"
    }) +
    parts.body +
    textEl(PLOT_EXPORT.left + (PLOT_EXPORT.right - PLOT_EXPORT.left) / 2, xLabelY, wording.xLabel || "", {
      "text-anchor": "middle",
      fill: PLOT_PAPER.inkSoft,
      "font-size": PLOT_EXPORT.axisLabelSize,
      "font-weight": "600"
    }) +
    legend.svg +
    "</svg>";
  return {
    svg: svg,
    width: width,
    height: height,
    wording: wording,
    fileName: wording.fileName || plotFileName(title)
  };
}
