/*
 * The by-tag area plots' pure rules: how a key block's table rows become
 * stacked bands, how those bands stack over the report's buckets, how the
 * friendly ceiling and axis ticks are chosen, and what the ruler states.
 *
 * A key is a dimension of its own, so one chart draws one key block rather than
 * stacking every key together. Bands are the table's own rows in the table's
 * own order, so the stack's top edge is the block's subtotal and the picture
 * cannot tell a different story from the table beside it.
 *
 * A plain ES module with no DOM, so the browser (public/app.js) and
 * `node --test` read the same source. Every rule here is pure.
 */
import { SLOT_COUNT } from "./palette.mjs";
import { chartCeiling, chartX, chartY } from "./chart.mjs";
import { reportFigure, reportShareFigure } from "./report.mjs";
import { COST_PARTIAL_MARK, NO_RATE_TEXT, formatCostAmount } from "./cost.mjs";

// The chart frame in CSS pixels: the width is the fallback the browser replaces
// with the card's measured width so a viewBox unit is one CSS pixel and the
// plot's type keeps the app's size. By project draws one taller frame so a
// single stack carrying many projects stays readable; By tag's key cards keep
// their shorter frame; Utilisation takes a middle frame so its
// chooser, chart and stats strip still fit a laptop viewport without scroll.
export const AREA_CHART = Object.freeze({
  width: 520,
  height: 196,
  allocationHeight: 280,
  projectHeight: 320,
  pad: Object.freeze({ l: 42, r: 10, t: 12, b: 30 })
});

// The neutral band: an untagged row (or any other row carrying no tag) is not
// a tag, so it wears the interface's own grey rather than pretending to be a
// tag's palette slot.
export const AREA_NEUTRAL_FILL = "var(--rule-strong)";

// One block's bands in the order the table draws its rows: the selected tags
// and the untagged row where present. A row carrying no tag - `Untagged` - is
// neutral. A tag with a configured colour slot keeps it; a tag without one
// takes the first palette slot this block has not used yet, deterministically
// in band order, so an uncoloured plan still draws distinct bands.
export function areaBands(block, measure) {
  const rows = (block && Array.isArray(block.rows) ? block.rows : []).slice();
  if (block && block.other) rows.push(block.other);
  const cost = measure === "cost";
  const resolved = rows.map(function (row) {
    const neutral = !row || row.tag === "" || row.unattributed === true;
    const configured = !neutral && Number.isInteger(row.slot) && row.slot >= 0 && row.slot < SLOT_COUNT
      ? row.slot
      : null;
    return { row: row || {}, neutral: neutral, configured: configured };
  });
  const used = new Set();
  resolved.forEach(function (entry) {
    if (!entry.neutral && entry.configured !== null) used.add(entry.configured);
  });
  return resolved.map(function (entry) {
    let slot = entry.configured;
    if (!entry.neutral && slot === null) {
      slot = null;
      for (let candidate = 0; candidate < SLOT_COUNT; candidate++) {
        if (used.has(candidate)) continue;
        slot = candidate;
        break;
      }
      if (slot === null) slot = used.size % SLOT_COUNT;
      used.add(slot);
    }
    const row = entry.row;
    return {
      tag: row.tag == null ? "" : row.tag,
      label: row.label == null ? "" : row.label,
      title: row.title || "",
      cells: (Array.isArray(cost ? row.costCells : row.cells)
        ? (cost ? row.costCells : row.cells) : []).slice(),
      total: Number(cost ? row.costTotal : row.total) || 0,
      slot: entry.neutral ? null : slot,
      neutral: entry.neutral,
      unattributed: entry.row.unattributed === true,
      rated: row.costRated === true,
      unrated: row.costUnrated === true,
      partial: row.costPartial === true,
      ratedCells: Array.isArray(row.costRatedCells) ? row.costRatedCells.slice() : []
    };
  });
}

// A band's paint token, in the app's own palette tokens.
export function areaFill(band) {
  if (!band || band.neutral || !Number.isInteger(band.slot)) return AREA_NEUTRAL_FILL;
  return "var(--proj-" + band.slot + ")";
}

// The block's vertical scale: the report chart's friendly ceiling above the
// largest bucket subtotal, so both charts round a scale the same way.
export function areaCeiling(block, measure) {
  const cost = measure === "cost";
  const total = block && block.total ? block.total : {};
  const cells = Array.isArray(cost ? total.costCells : total.cells)
    ? (cost ? total.costCells : total.cells) : [];
  let max = 0;
  cells.forEach(function (value) {
    if (Number.isFinite(value) && value > max) max = value;
  });
  return chartCeiling(max);
}

// One bucket's band boundary ring, closed along the bottom edge: the top edge
// left to right through the bucket centres, then the bottom edge back right to
// left. A single-bucket chart gives the ring a little width so its one column
// is visible rather than collapsing to a line.
export function areaBandPath(lower, upper, geom) {
  const count = geom && geom.count > 0 ? geom.count : 0;
  if (count === 0) return "";
  if (count === 1) {
    const x0 = geom.left + geom.bw / 4;
    const x1 = geom.left + (geom.bw * 3) / 4;
    const top = chartY(upper[0], geom);
    const bottom = chartY(lower[0], geom);
    return "M" + x0 + " " + top + " L" + x1 + " " + top +
      " L" + x1 + " " + bottom + " L" + x0 + " " + bottom + " Z";
  }
  const points = [];
  for (let i = 0; i < count; i++) points.push([chartX(i, geom), chartY(upper[i], geom)]);
  for (let i = count - 1; i >= 0; i--) points.push([chartX(i, geom), chartY(lower[i], geom)]);
  return points.map(function (point, i) {
    return (i === 0 ? "M" : "L") + point[0] + " " + point[1];
  }).join(" ") + " Z";
}

// The stacked geometry: each band's lower and upper values per bucket, bottom
// to top in band order, and its closed path. The last band's upper edge is the
// sum of every band in the block.
export function areaStack(bands, geom) {
  const count = geom && geom.count > 0 ? geom.count : 0;
  const cumulative = new Array(count).fill(0);
  return (Array.isArray(bands) ? bands : []).map(function (band) {
    const lower = cumulative.slice();
    const upper = new Array(count);
    for (let i = 0; i < count; i++) {
      const value = Array.isArray(band.cells) && Number.isFinite(band.cells[i]) ? band.cells[i] : 0;
      upper[i] = cumulative[i] + value;
    }
    const path = areaBandPath(lower, upper, geom);
    for (let i = 0; i < count; i++) cumulative[i] = upper[i];
    return { band: band, lower: lower, upper: upper, path: path };
  });
}

// The band under a pointer at bucket `index` and vertical position `y`, in the
// SVG's own units, or null above the stack and outside the plot. The topmost
// matching band wins on a shared boundary, so a zero-height band stays
// readable rather than swallowing the one beneath it.
export function areaBandIndexAt(stacked, index, y, geom) {
  if (!Array.isArray(stacked) || stacked.length === 0) return null;
  if (!(geom && geom.count > 0) || !(index >= 0) || index >= geom.count) return null;
  if (!(geom.plotH > 0) || y < geom.top || y > geom.top + geom.plotH) return null;
  const value = ((geom.top + geom.plotH - y) / geom.plotH) * geom.max;
  for (let i = stacked.length - 1; i >= 0; i--) {
    if (value >= stacked[i].lower[index] && value <= stacked[i].upper[index]) return i;
  }
  return null;
}

// What the ruler states: the bucket's label and the key's total FTE-days in
// it, and - when a band is under the pointer - that band's label and its own
// FTE-days, so an exact reading never needs an estimate from the picture.
export function areaReadoutText(bucketLabel, total, band) {
  const head = String(bucketLabel) + ": " + reportFigure(total) + " FTE-days";
  if (!band) return head;
  return head + " \u00b7 " + band.label + " " + reportFigure(band.value);
}

// What the Allocation measure's ruler states: the bucket's label and the key's
// share of the capacity offered in it, then the hovered band's own share with
// its percentage. A bucket the plan offers nothing in has no share to state,
// so it says `no capacity` rather than printing 0% or NaN; a band with no
// share there reads as the report's dash.
export function areaAllocationReadoutText(bucketLabel, total, band) {
  const totalShown = typeof total === "number" && isFinite(total);
  const head = String(bucketLabel) + ": " + (totalShown ? reportShareFigure(total) : "no capacity");
  if (!band) return head;
  const bandShown = typeof band.value === "number" && isFinite(band.value);
  return head + " \u00b7 " + band.label + " " + (bandShown ? reportShareFigure(band.value) : "-");
}

// The readout for the Cost measure's ruler: the bucket's total as a grouped
// whole number (the Cost report heading states the Currency), `No rate` when no
// work there is rated, and the hovered band's own cost; a partial band or total
// carries the quiet leading marker before its figure.
export function areaCostReadoutText(bucketLabel, total, band, options) {
  const opts = options || {};
  const rated = opts.totalRated !== false;
  const head = String(bucketLabel) + ": " + (rated
    ? (opts.partial === true ? COST_PARTIAL_MARK : "") + formatCostAmount(total)
    : NO_RATE_TEXT);
  if (!band) return head;
  const bandRated = band.rated !== false;
  if (!bandRated) return head + " \u00b7 " + band.label + " -";
  return head + " \u00b7 " + band.label + " " +
    (band.partial === true ? COST_PARTIAL_MARK : "") + formatCostAmount(band.value);
}

// The readout for either measure, so the app's chart draws one line through
// the rules and cannot print a share in the FTE-days wording or the reverse.
export function areaMeasureReadout(measure, bucketLabel, total, band, options) {
  if (measure === "allocation") return areaAllocationReadoutText(bucketLabel, total, band);
  if (measure === "cost") return areaCostReadoutText(bucketLabel, total, band, options);
  return areaReadoutText(bucketLabel, total, band);
}

// The vertical tick values and their whole-number labels: bottom, middle and
// top of the friendly ceiling, with a duplicate dropped when a small ceiling
// rounds the middle onto one of its ends.
export function areaYTicks(max) {
  const top = Number.isFinite(max) && max > 0 ? max : 1;
  const topLabel = String(Math.round(top));
  const out = [{ value: 0, label: "0" }];
  // The middle is dropped when rounding makes it repeat an end; the top stays
  // its own true value rather than being replaced by the middle's label.
  const midLabel = String(Math.round(top / 2));
  if (midLabel !== "0" && midLabel !== topLabel) {
    out.push({ value: top / 2, label: midLabel });
  }
  out.push({ value: top, label: topLabel });
  return out;
}

// The same three ticks with percentage labels, for the Allocation measure's
// charts: the friendly ceiling is applied to the share maximum, so a plan over
// 100% keeps its top tick above the stack rather than clipping it.
export function areaPercentYTicks(max) {
  const top = Number.isFinite(max) && max > 0 ? max : 1;
  const label = function (value) { return Math.round(value * 100) + "%"; };
  const topLabel = label(top);
  const out = [{ value: 0, label: label(0) }];
  const midLabel = label(top / 2);
  if (midLabel !== label(0) && midLabel !== topLabel) {
    out.push({ value: top / 2, label: midLabel });
  }
  out.push({ value: top, label: topLabel });
  return out;
}

// The same three ticks with grouped whole-number labels, for the Cost
// measure's charts: the friendly ceiling is applied to the cost maximum, so a
// plan past a round amount keeps its top tick above the stack rather than
// clipping it. The Currency lives in the report heading and the copied plot's
// title, never repeated on every tick.
export function areaCostYTicks(max) {
  const top = Number.isFinite(max) && max > 0 ? max : 1;
  const label = function (value) { return formatCostAmount(value); };
  const topLabel = label(top);
  const out = [{ value: 0, label: label(0) }];
  const midLabel = label(top / 2);
  if (midLabel !== label(0) && midLabel !== topLabel) {
    out.push({ value: top / 2, label: midLabel });
  }
  out.push({ value: top, label: topLabel });
  return out;
}

// The y ticks for the active measure, so the chart never has to repeat the
// percentage or currency rule or choose a scale format of its own.
export function areaMeasureTicks(measure, max) {
  if (measure === "allocation") return areaPercentYTicks(max);
  if (measure === "cost") return areaCostYTicks(max);
  return areaYTicks(max);
}

// The bucket labels' own minimum x gap in CSS pixels: room for the longest
// label at the plot's 10px tick type plus a little air, so neighbouring ticks
// never touch whatever the bucket naming and the card width.
export function areaXTickGap(labels) {
  let longest = 0;
  (Array.isArray(labels) ? labels : []).forEach(function (label) {
    longest = Math.max(longest, String(label).length);
  });
  return Math.max(36, Math.round(longest * 6 + 14));
}

// The bucket indices whose x labels are drawn: sparse enough to keep `minGap`
// CSS pixels between neighbours, always starting at the first bucket and
// ending at the last when that last one still clears the gap.
export function areaXTickIndices(count, plotW, minGap) {
  if (!(count > 0) || !(plotW > 0)) return [];
  const gap = minGap > 0 ? minGap : 30;
  const maxTicks = Math.max(1, Math.floor(plotW / gap));
  const step = Math.max(1, Math.ceil(count / maxTicks));
  const out = [];
  for (let i = 0; i < count; i += step) out.push(i);
  const last = count - 1;
  if (out[out.length - 1] !== last) {
    const spacing = plotW / count;
    if ((last - out[out.length - 1]) * spacing >= gap) out.push(last);
  }
  return out;
}
