/*
 * The report's one chart: the rules it is drawn by, kept here rather than in
 * the browser so `node --test` reads the same source the chart draws with.
 *
 * Two series per bucket. The capacity offered is a quiet roof band whose solid
 * top edge is the roof; what is allocated is a clear line over a soft area
 * beneath it. The soft area is painted under the roof line, and whatever is
 * allocated past the roof is a separate signal hatch above it, unclipped on a
 * scale that reaches the largest value either series takes.
 *
 * The ruler is the chart's answer to the pointer and to the keyboard. It snaps
 * to the nearest bucket's centre and states that bucket's own figures, so a
 * reading never depends on an estimate from the picture. A pointer's position
 * arrives here in the SVG's own viewBox units: `chartInPlot` says whether it is
 * over the plot at all and `chartNearestIndex` where the rule belongs.
 *
 * Every rule here is pure.
 */

// A whole-number ceiling a chart can divide cleanly: the smallest of the
// friendly steps above the largest value.
export function chartCeiling(value) {
  if (!isFinite(value) || value <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const steps = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const scaled = value / magnitude;
  for (let i = 0; i < steps.length; i++) {
    if (scaled <= steps[i]) return steps[i] * magnitude;
  }
  return 10 * magnitude;
}

// The plot's own geometry: where it starts, how wide one bucket is, how tall it
// is and the value its top stands for. `bw` divides the plot over the buckets,
// so a bucket's centre is half a bucket in from its own left edge.
export function chartGeometry(width, height, pad, count, max) {
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  return {
    left: pad.l,
    top: pad.t,
    plotW: plotW,
    plotH: plotH,
    bw: plotW / Math.max(1, count),
    max: max,
    count: count
  };
}

// A bucket index as the x of its centre, and a value as its y on the plot.
export function chartX(index, geom) {
  return geom.left + index * geom.bw + geom.bw / 2;
}

export function chartY(value, geom) {
  return geom.top + geom.plotH - (value / geom.max) * geom.plotH;
}

// Whether a point, in the SVG's viewBox units, is over the plot - inside its
// edges and under its top. The axis labels, the ticks and the margin are not
// the plot.
export function chartInPlot(x, y, geom) {
  return x >= geom.left && x <= geom.left + geom.plotW &&
    y >= geom.top && y <= geom.top + geom.plotH;
}

// The bucket whose centre is nearest an x: the ruler snaps to a data point
// rather than standing between two. A pointer past either end lands on the end
// bucket rather than nowhere. An empty chart has no bucket to snap to, and
// answers -1.
export function chartNearestIndex(x, geom) {
  if (!(geom.count > 0) || !(geom.bw > 0)) return -1;
  const index = Math.round((x - geom.left - geom.bw / 2) / geom.bw);
  return Math.min(Math.max(index, 0), geom.count - 1);
}

// The x positions a series is drawn through: one per bucket centre, or a
// narrow column either side of the centre for a single-bucket chart so its one
// point still has a visible width rather than collapsing to a line.
function bucketXs(count, geom) {
  if (count === 1) {
    return [geom.left + geom.bw / 4, geom.left + (geom.bw * 3) / 4];
  }
  const xs = [];
  for (let i = 0; i < count; i++) xs.push(chartX(i, geom));
  return xs;
}

// One series as a polyline through the bucket centres: the allocation line, and
// the capacity's own top edge.
export function chartLinePath(buckets, geom, key) {
  if (!buckets.length) return "";
  if (buckets.length === 1) {
    const xs = bucketXs(1, geom);
    const y = chartY(buckets[0][key], geom);
    return "M" + xs[0] + " " + y + " L" + xs[1] + " " + y;
  }
  return buckets.map(function (bucket, i) {
    return (i === 0 ? "M" : "L") + chartX(i, geom) + " " + chartY(bucket[key], geom);
  }).join(" ");
}

// One series as the area between its line and the baseline, closed along the
// bottom edge: the capacity roof band, or the allocation's soft area beneath
// its line.
export function chartAreaPath(buckets, geom, key) {
  if (!buckets.length) return "";
  const base = geom.top + geom.plotH;
  const xs = bucketXs(buckets.length, geom);
  const points = [];
  if (buckets.length === 1) {
    const y = chartY(buckets[0][key], geom);
    points.push([xs[0], y], [xs[1], y], [xs[1], base], [xs[0], base]);
  } else {
    buckets.forEach(function (bucket, i) {
      points.push([xs[i], chartY(bucket[key], geom)]);
    });
    points.push([xs[xs.length - 1], base], [xs[0], base]);
  }
  return points.map(function (point, i) {
    return (i === 0 ? "M" : "L") + point[0] + " " + point[1];
  }).join(" ") + " Z";
}

// The portion of allocation that stands above the capacity roof: the area
// between the roof and the allocation line where allocation is over, and
// nothing where it is not. Every non-over bucket collapses onto the roof, so
// the mark only ever rises above capacity and never fills the free space
// beneath it. A bucket with no offerings has its roof on the baseline, so an
// allocation there still reads as over it.
export function chartOverPath(buckets, geom) {
  if (!buckets.length) return "";
  const over = buckets.map(function (bucket) {
    return bucket.alloc > bucket.capacity + 1e-9;
  });
  if (!over.some(Boolean)) return "";
  const xs = bucketXs(buckets.length, geom);
  if (buckets.length === 1) {
    const bucket = buckets[0];
    const top = chartY(bucket.alloc, geom);
    const bottom = chartY(bucket.capacity, geom);
    return "M" + xs[0] + " " + top + " L" + xs[1] + " " + top +
      " L" + xs[1] + " " + bottom + " L" + xs[0] + " " + bottom + " Z";
  }
  const points = [];
  buckets.forEach(function (bucket, i) {
    points.push([xs[i], chartY(over[i] ? bucket.alloc : bucket.capacity, geom)]);
  });
  for (let i = buckets.length - 1; i >= 0; i--) {
    points.push([xs[i], chartY(buckets[i].capacity, geom)]);
  }
  return points.map(function (point, i) {
    return (i === 0 ? "M" : "L") + point[0] + " " + point[1];
  }).join(" ") + " Z";
}

// A figure as the chart writes one: one decimal, whole numbers included, so a
// capacity of zero reads `0.0` rather than a missing figure.
export function chartFigure(value) {
  return typeof value === "number" && isFinite(value)
    ? (Math.round(value * 10) / 10).toFixed(1)
    : "-";
}

// One bucket's reading, as the ruler states it: the bucket's own label as the
// axis writes it, allocated over capacity in FTE-days, the utilisation share,
// and the free capacity or the over-allocation named in FTE-days. A bucket the
// plan offers no capacity in has no share to divide and no headroom to claim,
// and says `no capacity` instead of a percentage, an infinity or a free figure.
export function chartReadout(bucket) {
  const figures = bucket.label + ": " + chartFigure(bucket.alloc) + " / " +
    chartFigure(bucket.capacity) + " FTE-days";
  if (!(bucket.capacity > 0)) return figures + " \u00b7 no capacity";
  const share = Math.round((bucket.alloc / bucket.capacity) * 100);
  const headroom = bucket.capacity - bucket.alloc;
  const side = headroom < -1e-9
    ? chartFigure(-headroom) + " FTE-days over"
    : chartFigure(Math.max(headroom, 0)) + " FTE-days free";
  return figures + " \u00b7 " + share + "% \u00b7 " + side;
}

// The paper under the readout's words: the ink `getBBox` measures plus a small
// padding, so a long bucket label is never clipped and the paper never ends
// short of the text. The padding is even either side, which puts the paper's
// own left edge on the group's origin.
export function chartReadoutBox(ink) {
  return { x: ink.x - 6, y: ink.y - 4, width: ink.width + 12, height: ink.height + 8 };
}

// Where the readout's group sits: the plot's bottom-left corner, inset by the
// same small margin it already took, and lifted by the paper's own height so
// the paper stands above the baseline rather than into the axis labels under
// it. The height is measured, not guessed, so the placement follows the words.
export function chartReadoutAt(geom, box) {
  return {
    x: geom.left + 4,
    y: geom.top + geom.plotH - 4 - (box.y + box.height)
  };
}

// A date as UTC midnight, or null when it is not a full ISO date. The chart's
// dates are the plan's own, so they are read the way the rest of the app reads
// them rather than through a parser that would take a local time zone.
function isoMidnight(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const t = Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  return Number.isFinite(t) ? t : null;
}

const DAY_MS = 86400000;

// Where a date stands on the plot, as the x of a rule through it, or null for a
// date the plot does not hold.
//
// The buckets tile the plan period and every bucket takes the same width
// whatever its length, so a date is placed inside its own bucket by how far
// through that bucket it falls: the bucket's first day is its own left edge and
// its last is one day short of the next. Day zoom therefore rules the day's own
// boundary, as the grid does, and a month's rule stands where its date falls in
// the month. A date no bucket holds is off the plot, and answers null, so a
// milestone outside the chart's period draws nothing rather than a rule pinned
// to an edge.
function chartDateX(iso, buckets, geom) {
  const list = Array.isArray(buckets) ? buckets : [];
  const at = isoMidnight(iso);
  if (at === null || !geom || !(geom.bw > 0)) return null;
  for (let i = 0; i < list.length; i++) {
    const start = isoMidnight(list[i] && list[i].start);
    const end = isoMidnight(list[i] && list[i].end);
    if (start === null || end === null || end < start) continue;
    if (at < start || at > end) continue;
    const days = Math.round((end - start) / DAY_MS) + 1;
    const into = Math.round((at - start) / DAY_MS);
    return geom.left + (i + into / days) * geom.bw;
  }
  return null;
}

// The milestone rules a chart draws: one per mark, at the x of that mark's own
// date, or none at all while the Milestones switch is off. `marks` are the
// milestones' own visible dates (public/lib/milestones.mjs), so which dates are
// shown - and one rule per date, however many milestones share it - is that
// module's rule rather than a second copy here. A mark the plot does not hold is
// dropped, since a date outside the period is off the axis rather than an error.
export function chartMilestoneRules(marks, on, buckets, geom) {
  if (!on) return [];
  const out = [];
  (Array.isArray(marks) ? marks : []).forEach(function (mark) {
    if (!mark) return;
    const x = chartDateX(mark.date, buckets, geom);
    if (x === null) return;
    out.push({ mark: mark, x: x });
  });
  return out;
}

// Where a key press moves the ruler, or null for a key the chart does not use.
// The arrows walk one bucket at a time and stop at the ends; Home and End jump
// there. A chart nobody has read yet starts at its first bucket, whichever
// arrow opens it.
export function chartKeyIndex(key, current, count) {
  if (!(count > 0)) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key !== "ArrowRight" && key !== "ArrowLeft") return null;
  if (current === null || current === undefined) return 0;
  if (key === "ArrowRight") return Math.min(current + 1, count - 1);
  return Math.max(current - 1, 0);
}
