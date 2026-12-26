/*
 * The by-tag area plots' pure rules: how a key block's table rows become
 * stacked bands in the table's own order, how the bands stack, how the ceiling
 * and the axis ticks are chosen, what the ruler says and where the colour slots
 * fall back. Everything here reads public/lib/report-area.mjs directly; the
 * browser measurements live beside the app.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { reportContent } from "../public/lib/report-content.mjs";
import { chartCeiling, chartGeometry, chartX, chartY } from "../public/lib/chart.mjs";
import {
  AREA_CHART,
  AREA_NEUTRAL_FILL,
  areaAllocationReadoutText,
  areaBands,
  areaBandPath,
  areaBandIndexAt,
  areaCeiling,
  areaCostReadoutText,
  areaFill,
  areaMeasureReadout,
  areaMeasureTicks,
  areaPercentYTicks,
  areaReadoutText,
  areaStack,
  areaXTickGap,
  areaXTickIndices,
  areaYTicks
} from "../public/lib/report-area.mjs";
import { reportShareFigure, reportSharePercent } from "../public/lib/report.mjs";

/*
 * A hand-checkable plan: January 2026 has 22 weekdays; one full-time assignment
 * is 22 FTE-days. Atlas carries api:Solar, api:Lunar, skill:Backend and the
 * keyless Review; Borealis carries api:Solar and skill:Frontend; Solo carries
 * no tag at all. The api key counts all 44 FTE-days, skill the 33 of the two
 * tagged projects, and No key Review's 11 beside Solo's untagged 5.5.
 */
function fixture() {
  return {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [
      { id: "anna", name: "Anna", availability: 100, location: "Berlin", tags: [] }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 0, tags: ["api:Solar", "api:Lunar", "skill:Backend", "Review"] },
      { id: "borealis", name: "Borealis", colour: 1, tags: ["api:Solar", "skill:Frontend"] },
      { id: "solo", name: "Solo", colour: 2, tags: [] }
    ],
    assignments: [
      { id: "a1", projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 50, tags: [] },
      { id: "a2", projectId: "borealis", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 25, tags: [] },
      { id: "a3", projectId: "solo", personId: "anna", start: "2026-01-01", end: "2026-01-31", share: 25, tags: [] }
    ]
  };
}

function modelFor(plan, zoom) {
  return reportContent({
    projects: plan.projects,
    people: plan.people,
    assignments: plan.assignments
  }, plan, { zoom: zoom || "month" });
}

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " != " + b);

test("the By project frame is taller than the By tag key-card frame", () => {
  assert.equal(AREA_CHART.height, 196);
  assert.equal(AREA_CHART.projectHeight, 320);
  assert.ok(AREA_CHART.projectHeight > AREA_CHART.height);
});

/* --- bands and colour fallback ------------------------------------------- */

test("a block's bands are its table rows in order, then the residual, and untagged and residual are neutral", () => {
  const block = {
    key: "api",
    label: "api",
    rows: [
      { tag: "api:Solar", label: "Solar", slot: 3, cells: [2, 4], total: 6 },
      { tag: "api:Lunar", label: "Lunar", slot: null, cells: [1, 1], total: 2 }
    ],
    other: { tag: "", label: "Other api tags", slot: null, cells: [1, 0], total: 1 },
    total: { cells: [4, 5], total: 9 }
  };
  const bands = areaBands(block);
  assert.deepEqual(bands.map((b) => b.label), ["Solar", "Lunar", "Other api tags"]);
  // A configured slot is kept; a tag with none takes the first free slot in
  // band order, not the neutral band and not the configured one again.
  assert.equal(bands[0].slot, 3);
  assert.equal(bands[1].slot, 0);
  assert.equal(bands[1].neutral, false);
  // The residual carries no tag, so it is neutral whatever the palette holds.
  assert.equal(bands[2].neutral, true);
  assert.equal(bands[2].slot, null);
  assert.equal(areaFill(bands[0]), "var(--proj-3)");
  assert.equal(areaFill(bands[1]), "var(--proj-0)");
  assert.equal(areaFill(bands[2]), AREA_NEUTRAL_FILL);
});

test("a People key's Unattributed row is a neutral band placed last", () => {
  const plan = {
    range: { start: "2026-01-01", end: "2026-01-31" },
    people: [{ id: "anna", name: "Anna", availability: 60, location: "Berlin",
      tags: ["skill:Architect:30", "skill:Design:20"] }],
    projects: [{ id: "solar", name: "Solar", colour: 0, tags: [] }],
    assignments: [{ id: "a1", projectId: "solar", personId: "anna",
      start: "2026-01-01", end: "2026-01-31", share: 100, tags: [] }]
  };
  const model = reportContent({
    projects: plan.projects, people: plan.people, assignments: plan.assignments
  }, plan, { zoom: "month" });
  const skill = model.byTagPeopleSplit.blocks[0];
  assert.deepEqual(skill.rows.map((r) => r.label), ["Architect", "Design", "Unattributed"]);
  const bands = areaBands(skill);
  assert.deepEqual(bands.map((b) => b.label), ["Architect", "Design", "Unattributed"]);
  assert.deepEqual(bands.map((b) => b.neutral), [false, false, true]);
  assert.deepEqual(bands.map((b) => b.unattributed === true), [false, false, true]);
  assert.equal(bands[2].slot, null);
  assert.equal(areaFill(bands[2]), AREA_NEUTRAL_FILL);
  assert.match(bands[2].title, /below Availability/);
  // The stack includes the residual band: 22 planned days over the period.
  const stacked = areaStack(bands, { count: 1, left: 0, bw: 10, top: 0, plotH: 100, max: 22 });
  assert.equal(stacked.length, 3);
  assert.ok(Math.abs(stacked[2].upper[0] - 22) < 1e-9, "stack top was " + stacked[2].upper[0]);
});

test("an untagged row is a neutral band, placed where the table draws it", () => {
  const plan = fixture();
  const model = modelFor(plan);
  const noKey = model.byTagSplit.blocks.find((b) => b.key === "");
  assert.ok(noKey, "the No key block is missing");
  assert.deepEqual(noKey.rows.map((r) => r.label), ["Review", "Untagged"]);
  const bands = areaBands(noKey);
  assert.deepEqual(bands.map((b) => b.label), ["Review", "Untagged"]);
  // The selected keyless tag takes a fallback palette slot; the untagged row
  // stays neutral and still carries its own figures: Solo's 5.5 FTE-days.
  assert.equal(bands[0].neutral, false);
  assert.equal(bands[0].slot, 0);
  assert.equal(bands[1].neutral, true);
  assert.equal(areaFill(bands[1]), AREA_NEUTRAL_FILL);
  near(bands[1].total, 5.5);
});

test("uncoloured tags take distinct deterministic slots per key, and configured slots are kept", () => {
  const plan = fixture();
  const model = modelFor(plan);
  const api = model.byTagSplit.blocks.find((b) => b.key === "api");
  // No tag colours configured: every tag falls back, in the table's own order.
  const plain = areaBands(api);
  assert.equal(plain.length > 1, true);
  const slots = plain.filter((b) => !b.neutral).map((b) => b.slot);
  assert.equal(new Set(slots).size, slots.length, "two fallback bands share a slot");
  plain.forEach((b) => assert.equal(b.slot >= 0 && b.slot < 10, true));
  // A second call gives the same answers: nothing depends on draw order.
  assert.deepEqual(areaBands(api).map((b) => b.slot), plain.map((b) => b.slot));
  // A configured slot stays put and is not handed to a fallback band in the
  // same block.
  const configured = Object.assign({}, api, {
    rows: api.rows.map((row, i) => Object.assign({}, row, { slot: i === 1 ? 4 : row.slot }))
  });
  const withSlot = areaBands(configured);
  assert.equal(withSlot[1].slot, 4);
  const others = withSlot.filter((b, i) => i !== 1 && !b.neutral).map((b) => b.slot);
  assert.equal(others.includes(4), false, "a fallback band reused a configured slot");
});

/* --- stacking and scale --------------------------------------------------- */

test("the bands stack bottom-up in table order and the top edge is the block subtotal", () => {
  const plan = fixture();
  const model = modelFor(plan);
  const block = model.byTagSplit.blocks.find((b) => b.key === "api");
  const bands = areaBands(block);
  const max = areaCeiling(block);
  const geom = chartGeometry(AREA_CHART.width, AREA_CHART.height, AREA_CHART.pad, model.buckets.length, max);
  const stacked = areaStack(bands, geom);
  assert.equal(stacked.length, bands.length);
  stacked.forEach((entry, i) => {
    if (i > 0) assert.deepEqual(entry.lower, stacked[i - 1].upper, i + " does not sit on the band below");
    entry.upper.forEach((value, bucket) => {
      near(value, entry.lower[bucket] + bands[i].cells[bucket]);
    });
  });
  // The last band's upper edge equals the block's own subtotal in every bucket.
  assert.deepEqual(stacked[stacked.length - 1].upper, block.total.cells);
  assert.deepEqual(stacked[0].lower, model.buckets.map(() => 0));
  // The top edge is drawn at the subtotal's y on the friendly ceiling.
  assert.equal(chartY(stacked[stacked.length - 1].upper[0], geom),
    chartY(block.total.cells[0], geom));
});

test("the ceiling scales to a friendly whole number above the largest bucket subtotal", () => {
  assert.equal(areaCeiling({ total: { cells: [0, 17] } }), chartCeiling(17));
  assert.equal(areaCeiling({ total: { cells: [0, 17] } }), 20);
  assert.equal(areaCeiling({ total: { cells: [148.4, 12] } }), 150);
  assert.equal(areaCeiling({ total: { cells: [0, 0] } }), 1);
  assert.equal(areaCeiling({ total: { cells: [372] } }), 400);
  // The stack is drawn against that ceiling: the largest total lands at the
  // top of the plot and zero lands on its baseline.
  const geom = chartGeometry(AREA_CHART.width, AREA_CHART.height, AREA_CHART.pad, 2, 20);
  assert.equal(chartY(20, geom), geom.top);
  assert.equal(chartY(0, geom), geom.top + geom.plotH);
});

test("a band's path is a closed ring over the bucket centres, top then bottom", () => {
  const geom = chartGeometry(AREA_CHART.width, AREA_CHART.height, AREA_CHART.pad, 3, 10);
  const path = areaBandPath([1, 2, 3], [4, 5, 6], geom);
  const parts = path.split(" ");
  assert.match(path, /^M/);
  assert.match(path, / Z$/);
  // Three x centres forward along the top edge, then the same three back along
  // the bottom edge: six points in one closed ring.
  const pairs = path.slice(1, -2).trim().split(" L").map((p) => p.trim().split(" "));
  assert.equal(pairs.length, 6);
  assert.equal(Number(pairs[0][0]), chartX(0, geom));
  assert.equal(Number(pairs[1][0]), chartX(1, geom));
  assert.equal(Number(pairs[2][0]), chartX(2, geom));
  assert.equal(Number(pairs[3][0]), chartX(2, geom));
  assert.equal(Number(pairs[4][0]), chartX(1, geom));
  assert.equal(Number(pairs[5][0]), chartX(0, geom));
  assert.equal(Number(pairs[0][1]), chartY(4, geom));
  assert.equal(Number(pairs[5][1]), chartY(1, geom));
  // One bucket keeps a visible little column rather than a zero-width line.
  const one = areaBandPath([0], [5], chartGeometry(AREA_CHART.width, AREA_CHART.height, AREA_CHART.pad, 1, 10));
  const xs = one.slice(1, -2).trim().split(" L").map((p) => Number(p.trim().split(" ")[0]));
  assert.equal(new Set(xs).size, 2);
  assert.equal(new Set(xs).size > 1, true);
  assert.equal(one.includes("L"), true);
});

/* --- pointer band, readout and ticks ------------------------------------- */

test("the pointer's band is the one under its y in the nearest bucket", () => {
  const geom = chartGeometry(AREA_CHART.width, AREA_CHART.height, AREA_CHART.pad, 2, 100);
  const bands = [
    { label: "Solar", cells: [30, 20], total: 50 },
    { label: "Lunar", cells: [20, 10], total: 30 }
  ];
  const stacked = areaStack(bands, geom);
  // Bucket 0 stacks 0-30 (Solar), 30-50 (Lunar); the top starts at 50.
  assert.equal(areaBandIndexAt(stacked, 0, chartY(10, geom), geom), 0);
  assert.equal(areaBandIndexAt(stacked, 0, chartY(40, geom), geom), 1);
  // Above the stack there is no band, though the bucket still has a total.
  assert.equal(areaBandIndexAt(stacked, 0, chartY(70, geom), geom), null);
  // Outside the plot and outside the buckets answers no band.
  assert.equal(areaBandIndexAt(stacked, 0, geom.top - 1, geom), null);
  assert.equal(areaBandIndexAt(stacked, 2, chartY(10, geom), geom), null);
});

test("the readout states the bucket, the key's total, and the band under the pointer", () => {
  assert.equal(areaReadoutText("Mar", 123.44, null), "Mar: 123.4 FTE-days");
  assert.equal(areaReadoutText("Mar", 123.44, { label: "Solar", value: 40 }),
    "Mar: 123.4 FTE-days \u00b7 Solar 40.0");
  assert.equal(areaReadoutText("Jan", 0, { label: "Lunar", value: 0 }),
    "Jan: \u00b7 FTE-days \u00b7 Lunar \u00b7");
  // The keyboard's reading has no band and states the total alone.
  assert.doesNotMatch(areaReadoutText("Mar", 10, null), / \u00b7 /);
});

test("the y ticks are sparse, distinct and reach the ceiling", () => {
  assert.deepEqual(areaYTicks(20), [
    { value: 0, label: "0" },
    { value: 10, label: "10" },
    { value: 20, label: "20" }
  ]);
  // A small ceiling must not repeat a rounded label.
  assert.deepEqual(areaYTicks(1), [
    { value: 0, label: "0" },
    { value: 1, label: "1" }
  ]);
  assert.deepEqual(areaYTicks(25).map((t) => t.label), ["0", "13", "25"]);
  assert.equal(new Set(areaYTicks(25).map((t) => t.label)).size, 3);
});

test("the x tick gap follows the longest label at the plot's 10px type", () => {
  assert.equal(areaXTickGap(["Jan", "Feb"]), 36);
  assert.equal(areaXTickGap(["1 Jan", "12 Feb"]), 50);
  assert.equal(areaXTickGap(["Sprint 12", "Sprint 13"]), 68);
  assert.equal(areaXTickGap([]), 36);
});

test("the x ticks keep their gap in the plot's own units and never overlap", () => {
  const plotW = 468;
  const gap = 30;
  [1, 2, 12, 31, 365].forEach((count) => {
    const indices = areaXTickIndices(count, plotW, gap);
    assert.ok(indices.length > 0, "no tick for " + count);
    assert.equal(indices[0], 0);
    assert.equal(indices.every((i) => i >= 0 && i < count), true);
    const spacing = plotW / count;
    for (let k = 1; k < indices.length; k++) {
      assert.ok((indices[k] - indices[k - 1]) * spacing >= gap - 1e-9,
        count + ": ticks " + indices[k - 1] + " and " + indices[k] + " collide");
    }
    assert.equal(new Set(indices).size, indices.length);
  });
  assert.equal(areaXTickIndices(12, plotW, gap).length, 12);
  assert.equal(areaXTickIndices(0, plotW, gap).length, 0);
});

/* --- the Allocation measure's shares ------------------------------------- */

test("both By tag measures carry the same plan share for rows and subtotals", () => {
  const model = modelFor(fixture());
  const daysBlocks = model.byTagSplit.blocks;
  const allocationBlocks = model.allocationByTag.blocks;
  assert.equal(allocationBlocks.length, daysBlocks.length);
  daysBlocks.forEach((block, i) => {
    const allocation = allocationBlocks[i];
    assert.equal(allocation.key, block.key);
    near(allocation.total.share, block.total.share);
    near(allocation.total.share, block.total.total / model.planTotal);
    block.rows.forEach((row, j) => {
      near(allocation.rows[j].share, row.share);
      near(allocation.rows[j].share, row.total / model.planTotal);
    });
  });
  near(model.allocationByTag.total.share, 1);
});

test("allocation shares format as whole percentages, with a dash where there is no capacity", () => {
  assert.equal(reportSharePercent(0.754), 75);
  assert.equal(reportSharePercent(1.5), 150);
  assert.equal(reportSharePercent(null), null);
  assert.equal(reportSharePercent(undefined), null);
  assert.equal(reportSharePercent(Number.NaN), null);
  assert.equal(reportShareFigure(0.754), "75%");
  assert.equal(reportShareFigure(1.5), "150%");
  assert.equal(reportShareFigure(null), "-");
  assert.equal(reportShareFigure(Number.POSITIVE_INFINITY), "-");
});

test("allocation area bands stack shares and treat a no-capacity null as zero height", () => {
  const block = {
    key: "api",
    label: "api",
    rows: [
      { tag: "api:Solar", label: "Solar", slot: 0, cells: [0.5, null, 0.75], total: 0.5 },
      { tag: "api:Lunar", label: "Lunar", slot: null, cells: [0.25, null, 0.5], total: 0.25 }
    ],
    other: null,
    total: { cells: [0.75, null, 1.25], total: 0.75 }
  };
  const bands = areaBands(block);
  assert.deepEqual(bands.map((b) => b.cells), [[0.5, null, 0.75], [0.25, null, 0.5]]);
  // The friendly ceiling applies to the share maximum, above 100% when needed.
  assert.equal(areaCeiling(block), chartCeiling(1.25));
  assert.equal(areaCeiling(block), 1.25);
  assert.equal(areaCeiling({ total: { cells: [0.75, null] } }), 0.8);
  const geom = chartGeometry(AREA_CHART.width, AREA_CHART.height, AREA_CHART.pad, 3, areaCeiling(block));
  const stacked = areaStack(bands, geom);
  // The null bucket is zero height for every band, never NaN, and the top edge
  // still equals the block's own share subtotal where capacity exists.
  assert.deepEqual(stacked.map((entry) => entry.upper), [[0.5, 0, 0.75], [0.75, 0, 1.25]]);
  stacked.forEach((entry) => entry.upper.forEach((v) => assert.ok(Number.isFinite(v))));
  assert.deepEqual(stacked[stacked.length - 1].upper, [0.75, 0, 1.25]);
});

test("allocation readout states the bucket share and hovered band percentage, and guards no capacity", () => {
  assert.equal(areaAllocationReadoutText("Jan", 0.75, null), "Jan: 75%");
  assert.equal(areaAllocationReadoutText("Jan", 0.75, { label: "Solar", value: 0.5 }),
    "Jan: 75% \u00b7 Solar 50%");
  assert.equal(areaAllocationReadoutText("Jan", 1.25, { label: "QA", value: 1.25 }),
    "Jan: 125% \u00b7 QA 125%");
  // A bucket the plan offers no capacity in says so instead of 0% or NaN.
  assert.equal(areaAllocationReadoutText("Sat", null, null), "Sat: no capacity");
  assert.equal(areaAllocationReadoutText("Sat", null, { label: "Solar", value: null }),
    "Sat: no capacity \u00b7 Solar -");
  assert.equal(areaAllocationReadoutText("Sat", Number.NaN, { label: "Solar", value: Number.NaN }),
    "Sat: no capacity \u00b7 Solar -");
  assert.doesNotMatch(areaAllocationReadoutText("Sat", null, { label: "Solar", value: null }), /NaN|0%/);
  // The measure selector uses the right wording for each measure and leaves
  // the FTE-days readout exactly as built.
  assert.equal(areaMeasureReadout("fte", "Jan", 16.5, { label: "Solar", value: 11 }),
    "Jan: 16.5 FTE-days \u00b7 Solar 11.0");
  assert.equal(areaMeasureReadout("allocation", "Jan", 0.75, { label: "Solar", value: 0.5 }),
    "Jan: 75% \u00b7 Solar 50%");
});

test("Cost ticks and readout print grouped whole numbers without a currency code", () => {
  assert.deepEqual(areaMeasureTicks("cost", 10000).map((t) => t.label),
    ["0", "5\u2019000", "10\u2019000"]);
  assert.deepEqual(areaMeasureTicks("cost", 12500).map((t) => t.label),
    ["0", "6\u2019250", "12\u2019500"]);
  assert.equal(areaCostReadoutText("Jan", 8400, null, { currency: "CHF", totalRated: true }),
    "Jan: 8\u2019400");
  assert.equal(areaCostReadoutText("Jan", 8400, { label: "Solar", value: 5040 },
    { currency: "USD", totalRated: true }), "Jan: 8\u2019400 \u00b7 Solar 5\u2019040");
  assert.equal(areaCostReadoutText("Jan", 0, null, { totalRated: false }), "Jan: No rate");
  assert.equal(areaCostReadoutText("Jan", 8400, { label: "Solar", value: 0, rated: false },
    { totalRated: true }), "Jan: 8\u2019400 \u00b7 Solar -");
  const partialReadout = areaCostReadoutText("Jan", 8400, { label: "Solar", value: 5040, partial: true },
    { totalRated: true, partial: true });
  assert.equal(partialReadout, "Jan: *8\u2019400 \u00b7 Solar *5\u2019040");
  assert.doesNotMatch(partialReadout, /\d\s*\*/);
});

test("percentage y ticks label a friendly share ceiling and keep values over 100% unclipped", () => {
  assert.deepEqual(areaPercentYTicks(0.8), [
    { value: 0, label: "0%" },
    { value: 0.4, label: "40%" },
    { value: 0.8, label: "80%" }
  ]);
  assert.deepEqual(areaPercentYTicks(1), [
    { value: 0, label: "0%" },
    { value: 0.5, label: "50%" },
    { value: 1, label: "100%" }
  ]);
  assert.deepEqual(areaPercentYTicks(1.25), [
    { value: 0, label: "0%" },
    { value: 0.625, label: "63%" },
    { value: 1.25, label: "125%" }
  ]);
  assert.deepEqual(areaPercentYTicks(0), [
    { value: 0, label: "0%" },
    { value: 0.5, label: "50%" },
    { value: 1, label: "100%" }
  ]);
  assert.equal(areaPercentYTicks(1.25).at(-1).value, 1.25);
  // The FTE-days ticks are untouched by the percentage rule.
  assert.deepEqual(areaMeasureTicks("fte", 20).map((t) => t.label), ["0", "10", "20"]);
  assert.deepEqual(areaMeasureTicks("allocation", 0.8).map((t) => t.label), ["0%", "40%", "80%"]);
});

/* --- the By project stacked chart's bands -------------------------------- */

test("the project chart stacks project rows in table order with their palette colours", () => {
  const plan = fixture();
  const model = modelFor(plan);
  // The single project block is the table's rows in the same order, carrying
  // each project's own colour slot and the plan total as the stack's top edge.
  const block = {
    label: "Projects",
    rows: model.byProject.rows.map((r) => ({
      tag: r.id, label: r.name, slot: r.colour, cells: r.cells, total: r.total
    })),
    total: { cells: model.byProject.total.cells, total: model.byProject.total.total }
  };
  const bands = areaBands(block);
  assert.deepEqual(bands.map((b) => b.label), ["Atlas", "Borealis", "Solo"]);
  assert.deepEqual(bands.map((b) => b.slot), [0, 1, 2]);
  assert.deepEqual(bands.map((b) => b.neutral), [false, false, false]);
  assert.equal(areaFill(bands[0]), "var(--proj-0)");
  const geom = chartGeometry(AREA_CHART.width, AREA_CHART.projectHeight, AREA_CHART.pad, model.buckets.length, areaCeiling(block));
  const stacked = areaStack(bands, geom);
  // The top edge is the plan total, so the stack reaches it exactly.
  assert.deepEqual(stacked[stacked.length - 1].upper, block.total.cells);
  near(stacked[stacked.length - 1].upper[0], model.planTotal);
  // Under Allocation the same bands are the projects' shares of plan capacity:
  // the stack reaches plan utilisation and a no-capacity bucket is zero height.
  const allocationBlock = {
    label: "Projects",
    rows: model.allocationByProject.rows.map((r) => ({
      tag: r.id, label: r.name, slot: r.colour, cells: r.cells, total: r.total
    })),
    total: { cells: model.allocationByProject.total.cells, total: model.allocationByProject.total.total }
  };
  assert.equal(areaCeiling(allocationBlock), chartCeiling(22 / 22));
  const allocationBands = areaBands(allocationBlock);
  const allocationGeom = chartGeometry(AREA_CHART.width, AREA_CHART.projectHeight, AREA_CHART.pad, model.buckets.length, areaCeiling(allocationBlock));
  const allocationStacked = areaStack(allocationBands, allocationGeom);
  near(allocationStacked[allocationStacked.length - 1].upper[0], 1);
});
