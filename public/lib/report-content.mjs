/*
 * PACT report content: the report's own figures - the three pivots, the
 * per-person share table and the chart - derived from the plan with the app's
 * own rules.
 *
 * A plain ES module importing only the working-day rule, so the browser
 * (public/app.js) and `node --test` load exactly the same source. Every figure
 * is the figure the grid itself would print: `workdays.mjs` owns which days
 * count and how much of one (weekends, the Location's holidays and the Person's
 * absences subtracted exactly as the grid does), so a project's row total is
 * the same `share/100 * working days` its measure in `sort.mjs` sums.
 *
 * The report's shape, settled in issue #134:
 *   - Three pivots - by project, by person and by tag - each a matrix of one
 *     row per thing and one column per time bucket, plus a Total column and a
 *     Total row. Each row carries its FTE-days as a share of the report total.
 *   - The by-person table carries the person's offered FTE-days beside the
 *     work, so the percentage of what they offer is readable.
 *   - The By project view's Allocation measure is the same one-denominator
 *     reading of the project matrix: each project's FTE-days against the
 *     capacity the plan offers in that bucket, and its days over the plan
 *     period against the whole offer. Every row divides by the same figure, so
 *     the rows add up to the plan's own utilisation - the figure the allocation
 *     chart plots. Both measures keep the project's Of plan share of the plan's
 *     total FTE-days.
 *   - The By project view's rows are the delivery Projects the shared Project
 *     tag choice keeps: every offered Project tag selected means every delivery
 *     Project, untagged ones included; otherwise only Projects carrying at least
 *     one selected tag identity, each such Project whole. No selected tag, or a
 *     selection matching no Project the Filter leaves, is its own empty state.
 *     Filtered rows and totals cover only the matching Projects while Of plan
 *     and the Allocation denominator stay the whole plan's.
 *   - The By person view's Allocation measure reads that matrix as a share of
 *     what each person offers in the same stretch, so 100% is that person's own
 *     ceiling. A bucket they offer nothing in has no share at all, and reads as
 *     null.
 *   - Utilisation draws the matching People's offered capacity
 *     and allocated FTE-days per bucket under the shared People-tag choice,
 *     with the period's four headline stats, so filtering recomputes both
 *     series together and the report Filter and absence exclusions apply.
 *   - The By tag view's Allocation measure reads the same selected tag blocks
 *     over the capacity the whole plan offers in the same stretch. One
 *     denominator for every row, so a key's subtotal is that dimension's share
 *     of the plan's capacity - the figure the allocation chart plots. A bucket
 *     the plan offers nothing in has no share at all, and reads as null.
 *   - A key on a Project is a dimension of its own: for one record, every key it
 *     carries divides all of that record's FTE-days across that key's own tags -
 *     by their weights when the key is weighted, evenly when it is not - and a
 *     keyless tag belongs to a No key dimension of its own. A Project carrying
 *     no tag at all is one `Untagged` row. The by-tag views draw one block per
 *     key, each with its own subtotal, and their Total row is the plan's own
 *     days: a key's block counts those same days once per key.
 *   - The by-tag views' rows are the tags the plan's choice lists: every
 *     Project tag, unless it was switched off in the shared chips, which are
 *     stored in the plan as `tagSplit` (issues #168, #173 and #344). The By tag
 *     report's People level pivots People tags over each Person's planned
 *     FTE-days from non-absence Assignments: a Project key splits by its
 *     weights, while a People key's absolute weights are read against the
 *     Person's Availability and any points below Availability become an
 *     `Unattributed` row in that key (issue #360). It reads its own
 *     `byTagPeopleOff` part of that choice, apart from the shared People-tag
 *     selection the other People reports use (issue #407).
 *   - Two views have no time buckets, because neither is a series. The Tags
 *     Catalog draws one row per tag the view lists at any level, with how many
 *     records carry it at each; the Tag matrix draws one row per record at its
 *     chosen level - People, Projects or Assignments - and one column per tag
 *     key, with the tags a record carries and how many records carry each of
 *     them.
 *   - Absences are excluded entirely: no absence Project contributes an
 *     FTE-day to any pivot or chart, and the offer is read net of the time off.
 *   - The buckets are the report's own zoom level: a month report has months,
 *     a sprint report has sprints.
 * The pivots keep the order they are handed (the rail's own sort for projects
 * and people); the by-tag pivot is ordered by its own FTE-days, and a row's
 * own tag list is read alphabetically, so a column of tags can be scanned
 * down rather than hunted through.
 */
import { absencesFor, absenceProjectIds, workingDays } from "./workdays.mjs";
import { reportFigure } from "./report.mjs";
import { isTypedTag, tagKind, tagReading, tagValue } from "./tags.mjs";
import { normalizeCurrency, normalizeDailyRate } from "./cost.mjs";

const DAY_MS = 86400000;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* --- dates (UTC, so day arithmetic never crosses a DST edge) ------------- */

function isISODate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(Date.UTC(+value.slice(0, 4), +value.slice(5, 7) - 1, +value.slice(8, 10)));
  return d.toISOString().slice(0, 10) === value;
}

function udate(iso) {
  return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
}

function pad2(n) { return n < 10 ? "0" + n : String(n); }

function toISO(d) {
  return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
}

function addDays(d, n) {
  return new Date(d.getTime() + n * DAY_MS);
}

function dayDiff(a, b) {
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

function shortDate(iso) {
  return Number(iso.slice(8, 10)) + " " + MONTHS_SHORT[Number(iso.slice(5, 7)) - 1];
}

/* --- the report's time buckets ------------------------------------------- */

/*
 * The report's buckets for its own zoom level, in order, each with the ISO
 * bounds the figures are clipped to. The bounds never leave the plan period, so
 * the buckets tile the period exactly and the pivots reconcile with it.
 *
 *   - Day: one bucket per calendar day.
 *   - Week: a run of up to seven days from the period's own start, so the
 *     first week is short or long only at that edge - the same edges the grid
 *     rules on.
 *   - Month: one bucket per calendar month, the first and last clipped.
 *   - Sprint: one bucket per derived sprint; with no cadence there is no
 *     sprint to draw, so the report falls back on months rather than an empty
 *     table.
 */
export function reportBuckets(plan, zoom, sprints) {
  const range = plan && plan.range;
  if (!range || !isISODate(range.start) || !isISODate(range.end) || range.end < range.start) return [];
  const startISO = range.start;
  const endISO = range.end;

  if (zoom === "day") {
    const out = [];
    const start = udate(startISO);
    const n = dayDiff(start, udate(endISO));
    for (let i = 0; i <= n; i++) {
      const iso = toISO(addDays(start, i));
      out.push({ key: iso, label: shortDate(iso), start: iso, end: iso });
    }
    return out;
  }

  if (zoom === "week") {
    const out = [];
    const start = udate(startISO);
    const end = udate(endISO);
    const days = dayDiff(start, end);
    for (let i = 0; i <= days;) {
      const span = Math.min(((7 - ((start.getUTCDay() + i) % 7)) % 7) + 1, days - i + 1);
      const from = toISO(addDays(start, i));
      const to = toISO(addDays(start, i + span - 1));
      out.push({ key: from, label: shortDate(from), start: from, end: to });
      i += span;
    }
    return out;
  }

  if (zoom === "sprint" && Array.isArray(sprints) && sprints.length > 0) {
    return sprints.map(function (sp, i) {
      const from = sp.start < startISO ? startISO : sp.start;
      const to = sp.end > endISO ? endISO : sp.end;
      return {
        key: String(sp.index == null ? i : sp.index),
        label: sp.name || "Sprint " + (i + 1),
        start: from,
        end: to
      };
    });
  }

  const out = [];
  const start = udate(startISO);
  const end = udate(endISO);
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  const lastMonth = end.getUTCFullYear() * 12 + end.getUTCMonth();
  while (y * 12 + m <= lastMonth) {
    const first = toISO(new Date(Date.UTC(y, m, 1)));
    const lastDay = new Date(Date.UTC(y, m + 1, 0));
    let last = toISO(lastDay);
    if (first > endISO || last < startISO) {
      m += 1;
      if (m > 11) { m = 0; y += 1; }
      continue;
    }
    if (last > endISO) last = endISO;
    const from = first < startISO ? startISO : first;
    out.push({ key: y + "-" + pad2(m + 1), label: MONTHS_SHORT[m], start: from, end: last });
    m += 1;
    if (m > 11) { m = 0; y += 1; }
  }
  return out;
}

/* --- the figures --------------------------------------------------------- */

// The overlap of an Assignment's own span with a bucket, or null when the two
// do not meet. ISO dates compare exactly as strings.
function clip(startISO, endISO, bucket) {
  const s = startISO > bucket.start ? startISO : bucket.start;
  const e = endISO < bucket.end ? endISO : bucket.end;
  return s <= e ? [s, e] : null;
}

function addCell(cells, i, value) {
  cells[i] += value;
}

function zeros(n) {
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = 0;
  return out;
}

function sum(list) {
  return list.reduce(function (s, v) { return s + v; }, 0);
}

// The tags a record carries as they read, deduplicated by identity and kept in
// their order, so a repeated tag cannot halve the split twice. `api:EVE:30` is
// the tag `api:EVE` carrying 30, which is what every row, chip and count here
// names; a project with no tag is still its own row, so the tag pivot
// reconciles with the plan.
function recordTagReadings(record) {
  const seen = new Set();
  const out = [];
  (record && Array.isArray(record.tags) ? record.tags : []).forEach(function (tag) {
    const reading = tagReading(tag);
    if (reading.identity === "" || seen.has(reading.identity)) return;
    seen.add(reading.identity);
    out.push(reading);
  });
  return out;
}

function recordTags(record) {
  return recordTagReadings(record).map(function (reading) { return reading.identity; });
}

/*
 * How one key divides one Project's FTE-days over that key's own tags: a
 * weighted tag weighs its number and a tag carrying none weighs one, so each
 * tag's share is its weight over the sum of them. An unweighted key is
 * therefore the even split it has always been, and a weighted key's weights
 * are the shares of the Project's own days - 30 and 70 read as 30% and 70% of
 * the Project. A key the plan lets through half weighted splits by the weights
 * against those unit tags, which is the only reading that keeps the block
 * adding up.
 */
function tagShares(readings) {
  const weights = readings.map(function (reading) {
    return reading.weight === null ? 1 : reading.weight;
  });
  const total = weights.reduce(function (s, weight) { return s + weight; }, 0);
  return weights.map(function (weight) { return total > 0 ? weight / total : 0; });
}

/*
 * How one weighted People key divides one Person's planned FTE-days: a
 * Person's weights are absolute points of their Availability (issue #360), so
 * each tag's share is `weight / availability` and the points below Availability
 * are an `Unattributed` residual share. An unweighted key keeps the even split
 * with no residual, as does a Person offering nothing, where there is no scale
 * to divide by. A malformed key whose weights exceed Availability divides by
 * the total instead, keeping the block adding up rather than overflowing it.
 */
function personKeyShares(readings, availability) {
  const weighted = readings.every(function (reading) { return reading.weight !== null; });
  const avail = Number(availability) || 0;
  if (!weighted) {
    return { shares: tagShares(readings), residual: 0, residualPoints: 0 };
  }
  if (avail <= 0) {
    const even = readings.length > 0 ? 1 / readings.length : 0;
    return {
      shares: readings.map(function () { return even; }),
      residual: 0,
      residualPoints: 0
    };
  }
  const weights = readings.map(function (reading) { return reading.weight; });
  const total = weights.reduce(function (s, weight) { return s + weight; }, 0);
  const scale = Math.max(avail, total);
  const residualPoints = avail > total ? avail - total : 0;
  return {
    shares: weights.map(function (weight) { return scale > 0 ? weight / scale : 0; }),
    residual: scale > 0 ? Math.max(0, scale - total) / scale : 0,
    residualPoints: residualPoints
  };
}

// The order a row's tag list is shown in: alphabetical and case-insensitive,
// so `api:Solar` sits among the `a`s whatever its capitalisation or the order
// the project stores its tags in. Two tags differing only in case keep a
// stable order between themselves. A copy, so the plan's own order is not
// touched, and display only, so no figure depends on it.
function compareTagText(a, b) {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
}

function sortedTags(tags) {
  return tags.slice().sort(compareTagText);
}

// The same order for readings, taken by the identity each groups under, so a
// record's identities and their stored texts can be read side by side.
function sortedReadings(readings) {
  return readings.slice().sort(function (a, b) {
    return compareTagText(a.identity, b.identity);
  });
}

// A number of Projects as a sentence reads it: singular when it is one.
function projectCount(n) {
  return n + (n === 1 ? " project" : " projects");
}

// The same for Assignments, whose plural is made by adding an s.
function assignmentCount(n) {
  return n + (n === 1 ? " assignment" : " assignments");
}

// The same for People, whose plural is not made by adding an s.
function peopleCount(n) {
  return n + (n === 1 ? " person" : " people");
}

/*
 * How the Projects behind a by-tag row split it, as the row's own hover text:
 * the weights they gave it, largest first, each with the number of Projects
 * that gave it, then the Projects whose key carries no weights and so split it
 * evenly - `80 on 1 project, even split on 4 projects`. Two Projects giving the
 * same weight are one clause. A row every Project split evenly has no weight to
 * explain, so it keeps no title; the Untagged row is no tag of a key at all.
 */
function weightTitle(row, countWord) {
  if (row.feederWeights.size === 0) return "";
  const count = countWord || projectCount;
  const clauses = [];
  Array.from(row.feederWeights.keys()).sort(function (a, b) { return b - a; })
    .forEach(function (weight) {
      clauses.push(weight + " on " + count(row.feederWeights.get(weight)));
    });
  if (row.feederEven > 0) clauses.push("even split on " + count(row.feederEven));
  return clauses.join(", ");
}

// The hover text for a People key's Unattributed row: how many weight points
// sat below Availability on how many People. Empty when the row carries no
// records, the same rule a tag row's weight title follows.
function unattributedTitle(row) {
  if (!row || row.people === 0 || !row.feederWeights || row.feederWeights.size === 0) return "";
  const clauses = [];
  Array.from(row.feederWeights.keys()).sort(function (a, b) { return b - a; })
    .forEach(function (points) {
      clauses.push(points + " on " + peopleCount(row.feederWeights.get(points)));
    });
  return "Weight points below Availability: " + clauses.join(", ");
}

/* --- the tags a tag view offers, and the choice that narrows them -------- */

/*
 * The three levels a typed tag can sit at, in the order the catalogue reads
 * them. A tag view is told which levels to read: the catalogue offers all
 * three, while the FTE-days and Allocation by-tag views offer Project tags
 * alone, because a people or assignment tag carries no FTE-days and a row with
 * nothing under it is not a view of anything.
 */
export const TAG_CATALOG_LEVELS = Object.freeze(["projects", "people", "assignments"]);

// The records one level's tags are read from, as the plan stores them.
function levelRecords(plan, level) {
  if (level === "people") return (plan && plan.people) || [];
  if (level === "assignments") return (plan && plan.assignments) || [];
  if (level === "projects") return (plan && plan.projects) || [];
  return [];
}

/*
 * Every tag the plan's records at the given levels carry, deduplicated, in the
 * order the plan reads them: what a tag view offering those levels can draw a
 * row for. An absence is not a tagging - an absence Project carries time off
 * rather than delivery, and the Assignments under it are that time off - so
 * neither contributes a tag, exactly as no absence contributes a figure.
 */
export function tagOffered(plan, levels) {
  const wanted = Array.isArray(levels) && levels.length > 0 ? levels : ["projects"];
  const absenceIds = absenceProjectIds(plan);
  const seen = new Set();
  const out = [];
  wanted.forEach(function (level) {
    levelRecords(plan, level).forEach(function (record) {
      if (!record) return;
      if (level === "projects" && record.absence === true) return;
      if (level === "assignments" && absenceIds.has(record.projectId)) return;
      recordTags(record).forEach(function (tag) {
        if (seen.has(tag)) return;
        seen.add(tag);
        out.push(tag);
      });
    });
  });
  return out;
}

/*
 * What the selection the tag split replaced stood for: every Project tag under
 * its `key`, if any, then the tags added beside it. Read, never written back.
 */
function legacyTagSelection(plan) {
  const split = plan && plan.tagSplit;
  if (!split || typeof split !== "object" || Array.isArray(split)) return [];
  const added = Array.isArray(split.tags) ? split.tags.filter(function (tag) {
    return typeof tag === "string" && tag.trim() !== "";
  }) : [];
  const key = typeof split.key === "string" ? split.key.trim() : "";
  const wanted = key === "" ? added : tagOffered(plan, ["projects"]).filter(function (tag) {
    return isTypedTag(tag) && tagKind(tag) === key;
  }).concat(added);
  const seen = new Set();
  const out = [];
  wanted.forEach(function (tag) {
    if (seen.has(tag)) return;
    seen.add(tag);
    out.push(tag);
  });
  return out;
}

/*
 * The tags the plan's stored choice leaves switched off: the tags a tag view
 * does not list. Everything else is listed, a tag added tomorrow included, so
 * a plan with no stored choice has nothing off and every view lists its whole
 * offering.
 *
 * One choice, two shapes. The current shape records what is off. The shape it
 * replaced selected tags, so it reads as the tags it did not select - and it
 * was written when Project tags were the only tags a report offered, so Project
 * tags are the offering it converts over. A malformed split is nothing off
 * rather than a broken draw, and the server's validator never lets a saved one
 * be malformed anyway.
 */
export const TAG_SELECTION_SHARED = "shared";
// The By tag report's People-level choice is its own: it must not change the
// shared People-tag selection that By person, Utilisation and the Tag matrix's
// People level read and write.
export const TAG_SELECTION_BY_TAG_PEOPLE = "byTagPeople";

function cleanOffList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  list.forEach(function (tag) {
    if (typeof tag !== "string" || tag === "" || seen.has(tag)) return;
    seen.add(tag);
    out.push(tag);
  });
  return out;
}

export function tagOff(plan, scope) {
  const split = plan && plan.tagSplit;
  if (!split || typeof split !== "object" || Array.isArray(split)) return [];
  if (scope === TAG_SELECTION_BY_TAG_PEOPLE) return cleanOffList(split.byTagPeopleOff);
  if (Array.isArray(split.off)) return cleanOffList(split.off);
  // A plan holding only the By tag People-level off list has made no shared
  // choice at all: it is not the legacy key-and-tags shape, so nothing is off.
  if (split.byTagPeopleOff !== undefined && split.key === undefined && split.tags === undefined) return [];
  const selected = new Set(legacyTagSelection(plan));
  return tagOffered(plan, ["projects"]).filter(function (tag) { return !selected.has(tag); });
}

/*
 * The tags one view lists: what it offers, less the ones the plan's choice
 * switched off. Each view subtracts the off list from its own offering, so a
 * tag switched off at a level this view does not read is no business of it.
 */
export function tagSelection(plan, levels, scope) {
  const off = new Set(tagOff(plan, scope));
  return tagOffered(plan, levels).filter(function (tag) { return !off.has(tag); });
}

/*
 * The off list after a tick in a view offering `levels`: the part of the stored
 * list this view does not offer is kept as it was, and the part it does offer
 * becomes the tags the tick left out. One stored choice serves every tag view,
 * so a tick in the catalogue leaves the by-tag views' own choice standing.
 */
export function nextTagOff(plan, levels, selected, scope) {
  const chosen = new Set(Array.isArray(selected) ? selected : []);
  const offered = tagOffered(plan, levels);
  const here = new Set(offered);
  const kept = tagOff(plan, scope).filter(function (tag) { return !here.has(tag); });
  return kept.concat(offered.filter(function (tag) { return !chosen.has(tag); }));
}

/*
 * The keys a tag view offers as its first row of chips: one entry per key its
 * tags carry, alphabetical by key, each key's tags alphabetical too, case
 * insensitive, so a row of chips is scanned rather than hunted through. A tag
 * carrying no key is no entry here - it is a chip in the second row alone,
 * never a key of its own. This is the one function that says what a key is, so
 * a view reading more levels widens its chips here alone.
 */
export function tagKeyGroups(plan, levels) {
  const byKind = new Map();
  tagOffered(plan, levels).forEach(function (tag) {
    if (!isTypedTag(tag)) return;
    const kind = tagKind(tag);
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind).push(tag);
  });
  return Array.from(byKind.keys()).sort(compareTagText).map(function (kind) {
    return { key: kind, tags: sortedTags(byKind.get(kind)) };
  });
}

/*
 * Every tag a tag view offers, as its second row of chips: all the tags at the
 * levels it reads, keyless ones included, alphabetical and case insensitive.
 * This row is the truth - a key's chip is read off it rather than the other way
 * round - so the two rows cannot disagree.
 */
export function tagChoices(plan, levels) {
  return sortedTags(tagOffered(plan, levels));
}

/*
 * Every tag the Keys row's `All` chip covers: the tags of every key the view
 * offers, gathered from the one function that says what a key is. A tag
 * carrying no key is no tag of this set - it is not a key, so the Keys row
 * neither claims it nor leaves it out - which is what makes that row's All
 * narrower than the Tags row's, the one difference between the two rows.
 */
export function tagKeyedTags(plan, levels) {
  const out = [];
  tagKeyGroups(plan, levels).forEach(function (group) {
    group.tags.forEach(function (tag) { out.push(tag); });
  });
  return out;
}

/*
 * A key's tags read against the selection: how many of them are ticked, and
 * whether that is all of them. A key's chip has no state of its own, so these
 * two readings are its two states and nothing else: it is selected exactly when
 * all of its tags are, and a key holding some of them reads as not selected.
 */
export function tagKeyState(tags, selected) {
  const ticks = new Set(Array.isArray(selected) ? selected : []);
  const list = Array.isArray(tags) ? tags : [];
  const count = list.filter(function (tag) { return ticks.has(tag); }).length;
  return {
    count: count,
    total: list.length,
    all: list.length > 0 && count === list.length
  };
}

/*
 * The selection after one tick: every tag in `tags` selected, or - when they
 * already all are, which is what a key's own tick means - every one of them
 * cleared. Tags outside the list are left alone, so ticking a key never
 * disturbs a tag ticked under another, and a single tag's own tick is the same
 * rule applied to a list of one.
 */
export function tagToggled(selected, tags) {
  const current = Array.isArray(selected) ? selected : [];
  const on = new Set(current);
  if (tags.every(function (tag) { return on.has(tag); })) {
    const off = new Set(tags);
    return current.filter(function (tag) { return !off.has(tag); });
  }
  const out = current.slice();
  tags.forEach(function (tag) {
    if (on.has(tag)) return;
    on.add(tag);
    out.push(tag);
  });
  return out;
}

/*
 * The by-tag view's rows for a set of selected tags, shaped from the complete
 * tag list the pivot already computed, as one block per key. A key is a
 * dimension of its own - every tag of it divides the whole record - so its tags
 * are read together and the block carries a subtotal: the days of the Projects
 * carrying a tag of that key, which is the plan's own total whenever every
 * Project does.
 *
 * The blocks are ordered by key, case-insensitively, with `No key` last: the
 * keyless tags under it, then the records carrying no tag at all as a single
 * `Untagged` row, because a record with no tag takes part in no key's dimension
 * and would otherwise be nowhere in the view. Within a block the selected tags
 * keep the pivot's size order. A row inside a keyed block prints its tag's
 * value alone, since the block heading already names its key; a row of the
 * `No key` block keeps its whole keyless tag (and the untagged row its own
 * label). The row's `tag` stays the identity every other part of the app
 * speaks, and only what is printed changes.
 *
 * Only the selected tags are drawn: a block appears when at least one of its
 * own tags is selected - the `No key` block only when a keyless tag is selected,
 * `Untagged` riding along when present - and it carries those selected rows,
 * with no residual row for tags left out. A People key's `Unattributed` row is
 * not a tag: it rides along last while any of the key's tags is selected, and a
 * key with none of its tags selected draws no block at all. Both measures of
 * the by-tag view read the same blocks in the same order.
 *
 * Null when nothing is selected: there is no split to draw, and the view says
 * so.
 */
export function tagSplitRows(rows, selected) {
  const want = new Set(Array.isArray(selected) ? selected : []);
  if (want.size === 0) return null;
  const all = Array.isArray(rows) ? rows : [];
  const groups = new Map();
  all.forEach(function (row) {
    const key = row.unattributed === true
      ? (typeof row.key === "string" ? row.key : "")
      : isTypedTag(row.tag) ? tagKind(row.tag) : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  const keys = Array.from(groups.keys()).sort(function (a, b) {
    if (a === "") return b === "" ? 0 : 1;
    if (b === "") return -1;
    return compareTagText(a, b);
  });

  const blocks = [];
  keys.forEach(function (key) {
    const list = groups.get(key);
    // The untagged row carries no tag to list or switch off, so it is shown
    // beside a selected keyless tag, and last in the No key block. A People
    // key's Unattributed residual is likewise no tag and no chooser chip: it
    // rides along last while any selected tag keeps the block visible.
    const untagged = list.filter(function (row) { return row.unattributed !== true && row.tag === ""; });
    const unattributed = list.filter(function (row) { return row.unattributed === true; });
    const tags = list.filter(function (row) { return row.unattributed !== true && row.tag !== ""; });
    // A copy under a keyed block so the printed label can be the value alone
    // without touching the pivots' own rows or the identity in `tag`. The
    // Unattributed row keeps its own label.
    const labelled = function (row) {
      if (key === "" || row.unattributed === true) return row;
      return Object.assign({}, row, { label: tagWord(row.tag) });
    };
    // `all` arrives in descending size order, so filtering keeps the rows in it.
    const shown = tags.filter(function (row) { return want.has(row.tag); }).map(labelled);
    if (shown.length === 0) return;
    const extra = key === "" ? untagged : unattributed;
    const rowsHere = shown.concat(extra.map(labelled));
    const bucketCount = rowsHere[0].cells.length;
    const cells = zeros(bucketCount);
    const costCells = zeros(bucketCount);
    const costRatedCells = new Array(bucketCount).fill(false);
    let costRated = false;
    let costUnrated = false;
    rowsHere.forEach(function (row) {
      row.cells.forEach(function (value, i) { cells[i] += value; });
      if (Array.isArray(row.costCells)) {
        row.costCells.forEach(function (value, i) { costCells[i] += value; });
      }
      if (Array.isArray(row.costRatedCells)) {
        row.costRatedCells.forEach(function (flag, i) { if (flag) costRatedCells[i] = true; });
      }
      if (row.costRated === true) costRated = true;
      if (row.costUnrated === true) costUnrated = true;
    });
    blocks.push({
      key: key,
      label: key === "" ? "No key" : key,
      rows: rowsHere,
      other: null,
      total: {
        cells: cells,
        total: sum(cells),
        costCells: costCells,
        costTotal: sum(costCells),
        costRatedCells: costRatedCells,
        costRated: costRated,
        costUnrated: costUnrated,
        costPartial: costRated && costUnrated
      }
    });
  });
  return { blocks: blocks };
}

/* --- the Tag catalog ----------------------------------------------------- */

// Whether a record carries a tag, read by identity, so a weight never hides
// the tag it belongs to and a case variant stays a different tag.
function carriesTag(record, tag) {
  return recordTags(record).indexOf(tag) !== -1;
}

function countCarrying(records, tag) {
  return records.filter(function (record) { return carriesTag(record, tag); }).length;
}

// One catalogue record: its own tags as the stored text and the identities the
// chips colour by, kept in the same alphabetical order the by-tag rows read.
function catalogRecord(record, extra) {
  const ordered = sortedReadings(recordTagReadings(record));
  return Object.assign({
    tags: ordered.map(function (reading) { return reading.identity; }),
    tagLabels: ordered.map(function (reading) { return reading.tag; })
  }, extra);
}

function byRecordName(a, b) {
  return compareTagText(a.name == null ? "" : String(a.name), b.name == null ? "" : String(b.name));
}

// The three levels the catalogue's By record mode can draw. The active level
// is the report's own setting, so the records and filter state follow that
// level's shared tag choice; every other level keeps its own choice untouched.
const CATALOG_RECORD_LEVELS = Object.freeze(["people", "projects", "assignments"]);

function catalogRecordLevel(value) {
  return CATALOG_RECORD_LEVELS.indexOf(value) !== -1 ? value : "people";
}

// One level's catalogue records as the shared tag choice leaves them: the
// offered tags at that level, less the ones switched off, as an allow-list over
// whole records. Every offered tag selected leaves the filter inactive,
// untagged records included; otherwise a record stays when it carries at least
// one selected tag identity, weights ignored. Nothing ticked, or a selection
// matching no record, is a clear empty state.
function levelCatalogRecords(records, plan, level) {
  const offered = tagChoices(plan, [level]);
  const selected = tagSelection(plan, [level]);
  const active = offered.length > 0 && selected.length < offered.length;
  const filter = {
    active: active,
    state: !active ? "all" : selected.length === 0 ? "none-selected" : "filtered",
    offered: offered.length,
    selected: selected.length
  };
  let keep = function () { return true; };
  if (filter.state === "none-selected") {
    keep = function () { return false; };
  } else if (filter.state === "filtered") {
    const wanted = new Set(selected);
    keep = function (record) {
      return record.tags.some(function (tag) { return wanted.has(tag); });
    };
  }
  const shown = records.filter(keep);
  if (filter.state === "filtered" && shown.length === 0) filter.state = "no-matches";
  return { rows: shown, filter: filter };
}

// The records the catalogue's By record mode draws, read from the same view
// the counts are read from: archived and absences already gone, and each
// level's shared tag choice as an allow-list over that level's whole records.
// The active level decides the filter state reported to the view.
function catalogRecords(view, plan, people, projects, assignments, level) {
  const activeLevel = catalogRecordLevel(level);
  const peopleRecords = people.map(function (person) {
    return catalogRecord(person, { id: person.id, name: personName(person) });
  }).sort(byRecordName);
  const projectRecords = projects.map(function (project) {
    return catalogRecord(project, {
      id: project.id,
      name: project.name == null ? "" : String(project.name),
      colour: project.colour
    });
  }).sort(byRecordName);

  const personNames = new Map();
  ((plan && plan.people) || []).forEach(function (person) {
    if (person) personNames.set(person.id, personName(person));
  });
  people.forEach(function (person) { personNames.set(person.id, personName(person)); });
  const projectNames = new Map();
  ((plan && plan.projects) || []).forEach(function (project) {
    if (project) projectNames.set(project.id, project.name == null ? "" : String(project.name));
  });
  projects.forEach(function (project) {
    projectNames.set(project.id, project.name == null ? "" : String(project.name));
  });
  const assignmentRecords = assignments.map(function (assignment) {
    return catalogRecord(assignment, {
      id: assignment.id,
      name: assignment.name == null ? "" : String(assignment.name),
      person: personNames.get(assignment.personId) || "",
      project: projectNames.get(assignment.projectId) || ""
    });
  });

  const peopleShown = levelCatalogRecords(peopleRecords, plan, "people");
  const projectsShown = levelCatalogRecords(projectRecords, plan, "projects");
  const assignmentsShown = levelCatalogRecords(assignmentRecords, plan, "assignments");
  const filters = {
    people: peopleShown.filter,
    projects: projectsShown.filter,
    assignments: assignmentsShown.filter
  };
  return {
    level: activeLevel,
    people: peopleShown.rows,
    projects: projectsShown.rows,
    assignments: assignmentsShown.rows,
    filter: filters[activeLevel]
  };
}

/*
 * The Tag catalog: one row per tag the view lists, with how many records carry
 * that exact tag at each of the three levels. The chips decide which tags may be
 * listed, from the plan as they do in every tag view; the Filter narrows that
 * list exactly as it narrows the by-tag views, so a tag no record in the view
 * carries draws no row. The counts are read off that same view, so an archived
 * record and the Filter both count exactly as they count everywhere else in the
 * report.
 *
 * The rows are one flat list ordered by the whole tag text, case-insensitively,
 * the way the chips read, with no key blocks: a tag carrying no key falls where
 * its own letter puts it, and every first cell keeps the whole tag because that
 * is how the tag is stored. Nothing here reads the report's buckets: a count is
 * not a time series.
 *
 * The catalogue also carries the same view's records for By record mode: People
 * and Projects alphabetical by name, Assignments in view order, every assigned
 * tag kept as stored text with its identity, and each level's shared tag choice
 * applied as an allow-list over that level's whole records. The active level
 * comes from the report setting, defaulting to People, while the counts rows
 * always list all three levels.
 */
export function tagsCatalog(view, plan, options) {
  const opts = typeof options === "string" ? { catalogLevel: options } : (options || {});
  const catalogLevel = catalogRecordLevel(opts.catalogLevel);
  const absenceIds = absenceProjectIds(plan);
  const people = (view && view.people) || [];
  const projects = ((view && view.projects) || []).filter(function (p) {
    return p && p.absence !== true && !absenceIds.has(p.id);
  });
  const assignments = ((view && view.assignments) || []).filter(function (a) {
    return a && !absenceIds.has(a.projectId);
  });
  const rows = tagSelection(plan, TAG_CATALOG_LEVELS).map(function (tag) {
    return {
      tag: tag,
      key: isTypedTag(tag) ? tagKind(tag) : "",
      people: countCarrying(people, tag),
      projects: countCarrying(projects, tag),
      assignments: countCarrying(assignments, tag)
    };
  }).filter(function (row) {
    // A tag the view carries nowhere is carried by no record in it: no row, the
    // way the by-tag views leave one out. Dashes are a level the tag misses,
    // not an absent tag, so the row stands on whatever level does carry it.
    return row.people + row.projects + row.assignments > 0;
  }).sort(function (a, b) {
    return compareTagText(a.tag, b.tag);
  });
  // The foot counts rows and the tags each level carries, so it never reads as
  // a quantity added across keys: a record carrying three tags counts once
  // under each.
  const total = { tags: rows.length, people: 0, projects: 0, assignments: 0 };
  rows.forEach(function (row) {
    total.people += row.people;
    total.projects += row.projects;
    total.assignments += row.assignments;
  });
  const records = catalogRecords(view, plan, people, projects, assignments, catalogLevel);
  return { rows: rows, total: total, records: records };
}

/* --- the Tag matrix ------------------------------------------------------- */

// The three record levels the Tag matrix can draw: People, Projects, or
// Assignments in view order with their Person and Project for context.
export const TAG_MATRIX_LEVELS = Object.freeze(["people", "projects", "assignments"]);

/*
 * A tag as a matrix cell shows it: the value under the column's key, and the
 * whole tag in the `No key` column, where there is no key to take off - so
 * `skill:Python` under `skill` is `Python`, while `DevOps` and `api:` are
 * themselves among the keyless tags.
 */
function tagWord(tag) {
  return isTypedTag(tag) ? tagValue(tag) : tag;
}

/*
 * A tag as a matrix cell shows it: the value under the column's key and, when
 * the tag carries one, its weight in brackets as a percentage - `EVE (30%)` -
 * so the figure reads as a note beside the value rather than as part of it.
 * The number belongs in the cell because that is where it explains what the
 * record does with the rest of the dimension; the foot below counts carriers of
 * the tag, where no single weight could be stated.
 */
function readingWord(reading) {
  const word = tagWord(reading.identity);
  return reading.weight === null ? word : word + " (" + reading.weight + "%)";
}

// The name a Person is ordered and read by, whether or not the plan stores one.
function personName(person) {
  const name = person && person.name;
  return name == null ? "" : String(name);
}

function matrixRecordName(record) {
  const name = record && record.name;
  return name == null ? "" : String(name);
}

function tagUnderColumn(tag, column) {
  return column.key === "" ? !isTypedTag(tag) : isTypedTag(tag) && tagKind(tag) === column.key;
}

// The matrix's columns: one per key the level's selected tags carry, sorted
// case-insensitively by key, plus one `No key` column last whenever any keyless
// tag is selected. A key whose every tag is unticked is no column at all.
function matrixColumns(plan, level) {
  const selected = new Set(tagSelection(plan, [level]));
  const columns = tagKeyGroups(plan, [level]).map(function (group) {
    return {
      key: group.key,
      label: group.key,
      tags: group.tags.filter(function (tag) { return selected.has(tag); })
    };
  }).filter(function (column) { return column.tags.length > 0; });
  const keyless = tagChoices(plan, [level]).filter(function (tag) {
    return !isTypedTag(tag) && selected.has(tag);
  });
  if (keyless.length > 0) columns.push({ key: "", label: "No key", tags: keyless });
  return columns;
}

// One level's matrix: one row per record, one column per key and each column's
// foot counting the carriers of its tags. Every foot entry titles its carrier
// count: People add the capacity their weights sum to, while a Project's or an
// Assignment's weight is a share of the record, not availability.
function buildMatrix(level, records, plan, extra) {
  const selected = new Set(tagSelection(plan, [level]));
  const columns = matrixColumns(plan, level);

  function selectedReadings(record) {
    return recordTagReadings(record).filter(function (reading) {
      return selected.has(reading.identity);
    }).sort(function (a, b) { return compareTagText(a.identity, b.identity); });
  }

  function readingsOf(record) {
    return recordTagReadings(record);
  }

  const rows = records.map(function (record) {
    const readings = selectedReadings(record);
    return Object.assign({
      id: record.id,
      name: matrixRecordName(record),
      // The listed tags the record carries, which is what a Person row's own
      // colour mark reads.
      tags: sortedTags(readings.map(function (reading) { return reading.identity; })),
      cells: columns.map(function (column) {
        return readings.filter(function (reading) { return tagUnderColumn(reading.identity, column); })
          .map(readingWord).join(", ");
      })
    }, extra ? extra(record) : {});
  });

  function readingOf(record, tag) {
    return readingsOf(record).filter(function (reading) {
      return reading.identity === tag;
    })[0] || null;
  }

  let tagsShown = 0;
  columns.forEach(function (column) {
    column.counts = column.tags.map(function (tag) {
      const carriers = records.filter(function (record) { return carriesTag(record, tag); });
      const count = { tag: tag, value: tagWord(tag), people: carriers.length };
      if (level === "people") {
        // The capacity the carriers add up to: a weight is an absolute
        // percentage of a full-time person, so 60 is 0.6 FTE. A carrier with
        // no weight adds nothing but is still counted, so the title and the
        // count describe the same people.
        let fte = 0;
        let weighted = 0;
        carriers.forEach(function (person) {
          const reading = readingOf(person, tag);
          if (reading === null || reading.weight === null) return;
          fte += reading.weight / 100;
          weighted += 1;
        });
        const withoutWeight = carriers.length - weighted;
        count.fte = fte;
        count.withoutWeight = withoutWeight;
        count.title = weighted === 0
          ? peopleCount(carriers.length) + ", no weights"
          : peopleCount(carriers.length) + ", " + reportFigure(fte) + " FTE" +
            (withoutWeight > 0 ? ", " + withoutWeight + " without a weight" : "");
      } else {
        count.title = level === "projects" ? projectCount(carriers.length)
          : assignmentCount(carriers.length);
      }
      return count;
    }).filter(function (count) { return count.people > 0; });
    // Read off the selected tags a record carries rather than the counted ones:
    // a tag nobody shown carries is carried by nobody at all, so it can move no
    // one into `none`.
    column.none = records.filter(function (record) {
      const identities = selectedReadings(record).map(function (reading) { return reading.identity; });
      return !column.tags.some(function (tag) { return identities.indexOf(tag) !== -1; });
    }).length;
    tagsShown += column.counts.length;
  });

  const offered = tagChoices(plan, [level]);
  return {
    level: level,
    columns: columns,
    rows: rows,
    count: rows.length,
    tags: tagsShown,
    offered: offered.length
  };
}

/*
 * The Tag matrix: a matrix of who carries what, at the level its saved setting
 * names.
 *
 * People level: rows are the view's People in alphabetical order with their
 * tag colour slot; columns are the keys the selected People tags carry. Project
 * level: rows are delivery Projects (absence Projects are never rows), also
 * alphabetical, with their colour swatch; columns are the keys the selected
 * Project tags carry. Assignment level: rows are the view's Assignments in view
 * order (absence Assignments excluded), carrying their Person and Project for
 * context and no colour swatch; columns are the keys the selected Assignment
 * tags carry.
 *
 * All three levels share the same cell and foot rules. A cell holds the
 * record's values for that key with any weight in brackets, comma-separated,
 * and is empty - a dash - when the record carries none; keyless tags show their
 * whole text under `No key`, which is last. A listed tag nobody shown carries
 * is absent from the foot rather than listed at zero, and `none (n)` is drawn
 * last only when a shown record carries no listed tag under that key. Nothing
 * here reads the report's buckets or zoom: a count of carriers is not a time
 * series.
 */
export function tagMatrix(view, plan) {
  const absenceIds = absenceProjectIds(plan);
  const people = ((view && view.people) || []).filter(function (person) { return !!person; });
  const projects = ((view && view.projects) || []).filter(function (project) {
    return project && project.absence !== true && !absenceIds.has(project.id);
  });
  const assignments = ((view && view.assignments) || []).filter(function (assignment) {
    return assignment && !absenceIds.has(assignment.projectId);
  });

  // The context names an Assignment row carries, read from the view and the
  // plan it was filtered from, exactly as the Tag catalog's record rows read
  // them.
  const personNames = new Map();
  ((plan && plan.people) || []).forEach(function (person) {
    if (person) personNames.set(person.id, personName(person));
  });
  people.forEach(function (person) { personNames.set(person.id, personName(person)); });
  const projectNames = new Map();
  ((plan && plan.projects) || []).forEach(function (project) {
    if (project) projectNames.set(project.id, matrixRecordName(project));
  });
  projects.forEach(function (project) { projectNames.set(project.id, matrixRecordName(project)); });

  return {
    people: buildMatrix("people", people.slice().sort(byRecordName), plan, null),
    projects: buildMatrix("projects", projects.slice().sort(byRecordName), plan, function (project) {
      return { colour: project.colour };
    }),
    assignments: buildMatrix("assignments", assignments, plan, function (assignment) {
      return {
        person: personNames.get(assignment.personId) || "",
        project: projectNames.get(assignment.projectId) || ""
      };
    })
  };
}

/*
 * The By project view's tag choice: the shared Project-tag selection narrows the
 * delivery Projects, as an allow-list of tag identities. Every offered tag
 * selected is no filter at all, untagged Projects included; otherwise a Project
 * matches when it carries at least one selected tag, whatever the weights, and
 * a matching Project stays whole. A selection with nothing ticked, or one that
 * matches no Project left by the Filter, is a clear state of its own.
 */
function projectTagSelection(plan, projectRows) {
  const offered = tagChoices(plan, ["projects"]);
  const selected = tagSelection(plan, ["projects"]);
  const active = offered.length > 0 && selected.length < offered.length;
  if (!active) {
    return { active: false, state: "all", offered: offered.length, selected: selected.length, rows: projectRows };
  }
  if (selected.length === 0) {
    return { active: true, state: "none-selected", offered: offered.length, selected: 0, rows: [] };
  }
  const wanted = new Set(selected);
  const rows = projectRows.filter(function (row) {
    return row.tags.some(function (tag) { return wanted.has(tag); });
  });
  return {
    active: true,
    state: rows.length > 0 ? "filtered" : "no-matches",
    offered: offered.length,
    selected: selected.length,
    rows: rows
  };
}

/*
 * The By person view's tag choice: the shared People-tag selection narrows the
 * People, as an allow-list of tag identities. Every offered tag selected is no
 * filter at all, untagged People included; otherwise a Person matches when they
 * carry at least one selected tag, whatever the weights, and a matching Person
 * stays whole. Nothing ticked, or nothing matching after the Filter, is a clear
 * state of its own.
 */
function personTagSelection(plan, personRows) {
  const offered = tagChoices(plan, ["people"]);
  const selected = tagSelection(plan, ["people"]);
  const active = offered.length > 0 && selected.length < offered.length;
  if (!active) {
    return { active: false, state: "all", offered: offered.length, selected: selected.length, rows: personRows };
  }
  if (selected.length === 0) {
    return { active: true, state: "none-selected", offered: offered.length, selected: 0, rows: [] };
  }
  const wanted = new Set(selected);
  const rows = personRows.filter(function (row) {
    return row.tagIdentities.some(function (tag) { return wanted.has(tag); });
  });
  return {
    active: true,
    state: rows.length > 0 ? "filtered" : "no-matches",
    offered: offered.length,
    selected: selected.length,
    rows: rows
  };
}

/*
 * The whole report: the buckets, the three pivots and the chart, from a
 * filtered view and the plan it was filtered from.
 *
 * `view` is `{ projects, people, assignments }`, each already in display order
 * (the rail's sort for the first two) and already filtered, so the report's
 * rows and the grid's rows are the same list. `plan` is the whole plan, read
 * for the holidays, the absences and the tag colours. `options` carries the
 * report's zoom, the derived sprint chain, and the resolved tag colour map.
 *
 * The report writes nothing to the plan, with one exception: the by-tag view's
 * own split is the owner's choice and is stored in the plan like the holidays
 * and the tag colours, so it travels with the plan (issue #168). This module
 * only reads that choice and shapes the view; the write is the store's.
 */
export function reportContent(view, plan, options) {
  const opts = options || {};
  const buckets = reportBuckets(plan, opts.zoom, opts.sprints);
  const bucketCount = buckets.length;
  const tagSlots = opts.tagSlots || {};
  const absenceIds = absenceProjectIds(plan);
  const currency = normalizeCurrency(plan && plan.currency);

  const people = (view && view.people) || [];
  // An absence Project is never a row: it carries time off, not delivery, and
  // the report measures delivery alone.
  const projects = ((view && view.projects) || []).filter(function (p) {
    return p && !absenceIds.has(p.id);
  });
  const assignments = (view && view.assignments) || [];

  const peopleById = {};
  people.forEach(function (p) { peopleById[p.id] = p; });
  const projectById = {};
  projects.forEach(function (p) { projectById[p.id] = p; });

  // One Person's absences, read once: the whole plan defines them, so a
  // filtered view does not change what a working day is.
  const absenceCache = new Map();
  function absencesOf(personId) {
    if (!absenceCache.has(personId)) absenceCache.set(personId, absencesFor(plan, personId));
    return absenceCache.get(personId);
  }

  // An absence Project contributes nothing to any pivot or chart: its
  // Assignments are the time off, not delivery.
  const work = assignments.filter(function (a) {
    return a && !absenceIds.has(a.projectId);
  });

  const projectCells = {};
  const personCells = {};
  const projectCost = {};
  function cellsFor(store, id) {
    if (!store[id]) store[id] = zeros(bucketCount);
    return store[id];
  }
  function projectCostFor(id) {
    if (!projectCost[id]) {
      projectCost[id] = {
        cells: zeros(bucketCount),
        ratedCells: new Array(bucketCount).fill(false),
        rated: false,
        unrated: false
      };
    }
    return projectCost[id];
  }
  people.forEach(function (p) { cellsFor(personCells, p.id); });
  projects.forEach(function (p) { cellsFor(projectCells, p.id); });

  work.forEach(function (a) {
    const person = peopleById[a.personId];
    if (!person) return;
    const project = projectById[a.projectId];
    if (!project) return;
    const pc = cellsFor(projectCells, a.projectId);
    const hc = cellsFor(personCells, a.personId);
    const off = absencesOf(a.personId);
    const share = (Number(a.share) || 0) / 100;
    const rate = normalizeDailyRate(person.dailyRate);
    const cost = projectCostFor(a.projectId);
    buckets.forEach(function (b, i) {
      const c = clip(a.start, a.end, b);
      if (!c) return;
      const value = share * workingDays(c[0], c[1], person.location, plan.holidays, off);
      addCell(pc, i, value);
      addCell(hc, i, value);
      if (value > 0) {
        if (rate !== null) {
          cost.cells[i] += value * rate;
          cost.ratedCells[i] = true;
          cost.rated = true;
        } else {
          cost.unrated = true;
        }
      }
    });
  });

  // A Person's offer over one bucket: their Availability over the working days
  // they are actually there for - absences taken out, because the report
  // measures delivery. The buckets tile the period, so the per-person offers
  // sum to the offer over the whole period.
  function offerCells(person) {
    const off = absencesOf(person.id);
    return buckets.map(function (b) {
      return (Number(person.availability) || 0) / 100 *
        workingDays(b.start, b.end, person.location, plan.holidays, off);
    });
  }

  // Each Project's tags as they read, kept for the pivot below: the rows name
  // the identities and the split reads the weights beside them.
  const projectReadings = new Map();
  const projectRows = projects.map(function (p) {
    const cells = projectCells[p.id] || zeros(bucketCount);
    const readings = recordTagReadings(p);
    projectReadings.set(p.id, readings);
    const ordered = sortedReadings(readings);
    const cost = projectCost[p.id] || projectCostFor(p.id);
    const costTotal = sum(cost.cells);
    return {
      id: p.id,
      name: p.name,
      colour: p.colour,
      // The identity each tag groups under, and beside it the text the record
      // stores - `api:Lunar:80` - for the one column that prints a project's own
      // tags. Nothing keys a tag by the stored text.
      tags: ordered.map(function (reading) { return reading.identity; }),
      tagLabels: ordered.map(function (reading) { return reading.tag; }),
      cells: cells,
      total: sum(cells),
      costCells: cost.cells,
      costTotal: costTotal,
      costRatedCells: cost.ratedCells,
      costRated: cost.rated,
      costUnrated: cost.unrated,
      costPartial: cost.rated && cost.unrated
    };
  });

  const personReadings = new Map();
  const personRows = people.map(function (p) {
    const cells = personCells[p.id] || zeros(bucketCount);
    const offeredCells = offerCells(p);
    const offered = sum(offeredCells);
    const readings = recordTagReadings(p);
    personReadings.set(p.id, readings);
    const rate = normalizeDailyRate(p.dailyRate);
    const costCells = rate === null ? zeros(bucketCount) : cells.map(function (value) { return value * rate; });
    return {
      id: p.id,
      name: p.name,
      tags: sortedTags(Array.isArray(p.tags) ? p.tags : []),
      // The identity each tag groups under, with any weight taken off, read
      // for the shared People-tag allow-list.
      tagIdentities: readings.map(function (reading) { return reading.identity; }),
      cells: cells,
      total: sum(cells),
      offeredCells: offeredCells,
      offered: offered,
      dailyRate: rate,
      costCells: costCells,
      costTotal: sum(costCells),
      costRatedCells: rate === null
        ? new Array(bucketCount).fill(false)
        : cells.map(function (value) { return value > 0; }),
      costRated: rate !== null,
      costUnrated: rate === null && sum(cells) > 0,
      costPartial: false,
      costOffered: rate === null ? 0 : offered * rate
    };
  });

  // --- the tag pivot: each key divides the project's own FTE-days -------------
  //
  // A key is a dimension of its own: for one record, every key it carries
  // spreads all of that record's FTE-days over that key's own tags - by their
  // weights when the key is weighted, evenly when it is not - and a keyless tag
  // belongs to a No key dimension of its own. An unweighted project with
  // `api:EVE` and `skill:Java` therefore puts all of its days under api to EVE
  // and all of them under skill to Java rather than half under each, and a
  // project carrying no tag at all is one `Untagged` row.
  const tagRows = new Map();
  function tagRow(key, label) {
    if (!tagRows.has(key)) {
      tagRows.set(key, {
        tag: key,
        label: label,
        slot: Object.prototype.hasOwnProperty.call(tagSlots, key) ? tagSlots[key] : null,
        cells: zeros(bucketCount),
        costCells: zeros(bucketCount),
        costRatedCells: new Array(bucketCount).fill(false),
        costRated: false,
        costUnrated: false,
        projects: 0,
        // What fed the row: each weight and how many projects gave it, and how
        // many projects split it evenly because their key carries no weights.
        // The row's hover text is read from these and they do not outlive it.
        feederWeights: new Map(),
        feederEven: 0
      });
    }
    return tagRows.get(key);
  }
  projectRows.forEach(function (row) {
    const readings = projectReadings.get(row.id) || [];
    if (readings.length === 0) {
      const target = tagRow("", "Untagged");
      target.projects += 1;
      for (let b = 0; b < bucketCount; b++) {
        target.cells[b] += row.cells[b];
        target.costCells[b] += row.costCells[b];
        if (row.costRatedCells[b]) target.costRatedCells[b] = true;
      }
      if (row.costRated) target.costRated = true;
      if (row.costUnrated) target.costUnrated = true;
      return;
    }
    const byKey = new Map();
    readings.forEach(function (reading) {
      const key = isTypedTag(reading.identity) ? tagKind(reading.identity) : "";
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(reading);
    });
    byKey.forEach(function (list) {
      const shares = tagShares(list);
      list.forEach(function (reading, i) {
        const target = tagRow(reading.identity, reading.identity);
        target.projects += 1;
        if (reading.weight === null) target.feederEven += 1;
        else target.feederWeights.set(reading.weight, (target.feederWeights.get(reading.weight) || 0) + 1);
        for (let b = 0; b < bucketCount; b++) {
          target.cells[b] += row.cells[b] * shares[i];
          target.costCells[b] += row.costCells[b] * shares[i];
          if (row.costRatedCells[b] && shares[i] > 0) target.costRatedCells[b] = true;
        }
        if (row.costRated && shares[i] > 0) target.costRated = true;
        if (row.costUnrated && shares[i] > 0) target.costUnrated = true;
      });
    });
  });
  const tagList = Array.from(tagRows.values()).map(function (r) {
    r.total = sum(r.cells);
    r.costTotal = sum(r.costCells);
    r.costPartial = r.costRated && r.costUnrated;
    r.title = weightTitle(r);
    delete r.feederWeights;
    delete r.feederEven;
    return r;
  }).sort(function (a, b) {
    if (a.total !== b.total) return b.total - a.total;
    return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
  });

  // --- the people tag pivot: each key divides the person's own FTE-days ----
  //
  // The People-level By tag pivot is the same rule read over People, except
  // that a Person's weights are absolute points of their Availability (issue
  // #360): each key divides the Person's planned FTE-days from non-absence
  // Assignments across that Person's tags by `weight / availability`, and any
  // points below Availability surface as a per-key `Unattributed` row so the
  // key reconciles with the Person's days. An unweighted key stays the even
  // split with no residual, and a weighted key totalling Availability has none
  // either. A Person carrying no tag at all is one `Untagged` row, and a
  // keyless tag belongs to the No key dimension. The rows are ordered by
  // FTE-days like the project pivot's, so both levels read the same.
  const peopleTagRows = new Map();
  function peopleTagRow(tag, label) {
    if (!peopleTagRows.has(tag)) {
      peopleTagRows.set(tag, {
        tag: tag,
        label: label,
        slot: Object.prototype.hasOwnProperty.call(tagSlots, tag) ? tagSlots[tag] : null,
        cells: zeros(bucketCount),
        costCells: zeros(bucketCount),
        costRatedCells: new Array(bucketCount).fill(false),
        costRated: false,
        costUnrated: false,
        people: 0,
        feederWeights: new Map(),
        feederEven: 0
      });
    }
    return peopleTagRows.get(tag);
  }
  const peopleUnattributedRows = new Map();
  function peopleUnattributedRow(key) {
    if (!peopleUnattributedRows.has(key)) {
      peopleUnattributedRows.set(key, {
        tag: "",
        key: key,
        label: "Unattributed",
        unattributed: true,
        slot: null,
        cells: zeros(bucketCount),
        costCells: zeros(bucketCount),
        costRatedCells: new Array(bucketCount).fill(false),
        costRated: false,
        costUnrated: false,
        people: 0,
        feederWeights: new Map(),
        feederEven: 0
      });
    }
    return peopleUnattributedRows.get(key);
  }
  personRows.forEach(function (row) {
    const readings = personReadings.get(row.id) || [];
    if (readings.length === 0) {
      const target = peopleTagRow("", "Untagged");
      target.people += 1;
      for (let b = 0; b < bucketCount; b++) {
        target.cells[b] += row.cells[b];
        target.costCells[b] += row.costCells[b];
        if (row.costRatedCells[b]) target.costRatedCells[b] = true;
      }
      if (row.costRated) target.costRated = true;
      if (row.costUnrated) target.costUnrated = true;
      return;
    }
    const person = peopleById[row.id];
    const availability = Number(person && person.availability) || 0;
    const byKey = new Map();
    readings.forEach(function (reading) {
      const key = isTypedTag(reading.identity) ? tagKind(reading.identity) : "";
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(reading);
    });
    byKey.forEach(function (list, key) {
      const split = personKeyShares(list, availability);
      list.forEach(function (reading, i) {
        const target = peopleTagRow(reading.identity, reading.identity);
        target.people += 1;
        if (reading.weight === null) target.feederEven += 1;
        else target.feederWeights.set(reading.weight, (target.feederWeights.get(reading.weight) || 0) + 1);
        for (let b = 0; b < bucketCount; b++) {
          target.cells[b] += row.cells[b] * split.shares[i];
          target.costCells[b] += row.costCells[b] * split.shares[i];
          if (row.costRatedCells[b] && split.shares[i] > 0) target.costRatedCells[b] = true;
        }
        if (row.costRated && split.shares[i] > 0) target.costRated = true;
        if (row.costUnrated && split.shares[i] > 0) target.costUnrated = true;
      });
      if (split.residual > 0) {
        const residual = peopleUnattributedRow(key);
        residual.people += 1;
        residual.feederWeights.set(split.residualPoints,
          (residual.feederWeights.get(split.residualPoints) || 0) + 1);
        for (let b = 0; b < bucketCount; b++) {
          residual.cells[b] += row.cells[b] * split.residual;
          residual.costCells[b] += row.costCells[b] * split.residual;
          if (row.costRatedCells[b]) residual.costRatedCells[b] = true;
        }
        if (row.costRated) residual.costRated = true;
        if (row.costUnrated) residual.costUnrated = true;
      }
    });
  });
  const peopleTagList = Array.from(peopleTagRows.values())
    .concat(Array.from(peopleUnattributedRows.values()))
    .map(function (r) {
      r.total = sum(r.cells);
      r.costTotal = sum(r.costCells);
      r.costPartial = r.costRated && r.costUnrated;
      r.title = r.unattributed === true ? unattributedTitle(r) : weightTitle(r, peopleCount);
      delete r.feederWeights;
      delete r.feederEven;
      return r;
    }).sort(function (a, b) {
      if (a.total !== b.total) return b.total - a.total;
      return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
    });

  // --- totals ---------------------------------------------------------------
  const projectBuckets = buckets.map(function (_, i) {
    return projectRows.reduce(function (s, r) { return s + r.cells[i]; }, 0);
  });
  const personBuckets = buckets.map(function (_, i) {
    return personRows.reduce(function (s, r) { return s + r.cells[i]; }, 0);
  });
  const capacityBuckets = buckets.map(function (_, i) {
    return personRows.reduce(function (s, r) { return s + r.offeredCells[i]; }, 0);
  });
  const planTotal = sum(projectBuckets);
  const offeredTotal = sum(capacityBuckets);
  const planCostBuckets = buckets.map(function (_, i) {
    return projectRows.reduce(function (s, r) { return s + r.costCells[i]; }, 0);
  });
  const planCostRatedCells = buckets.map(function (_, i) {
    return projectRows.some(function (r) { return r.costRatedCells[i] === true; });
  });
  const planCostTotal = sum(planCostBuckets);
  const planCostRated = projectRows.some(function (r) { return r.costRated; });
  const planCostUnrated = projectRows.some(function (r) { return r.costUnrated; });
  const planCostPartial = planCostRated && planCostUnrated;
  const planCostOffered = personRows.reduce(function (s, r) { return s + r.costOffered; }, 0);

  function withShare(rows, total) {
    return rows.map(function (r) {
      r.share = total > 0 ? r.total / total : 0;
      return r;
    });
  }
  function withCostShare(rows, total) {
    return rows.map(function (r) {
      r.costShare = r.costRated === true && total > 0 ? r.costTotal / total : null;
      return r;
    });
  }
  function costSummary(rows) {
    const cells = buckets.map(function (_, i) {
      return rows.reduce(function (s, r) {
        return s + (Array.isArray(r.costCells) ? r.costCells[i] : 0);
      }, 0);
    });
    const ratedCells = buckets.map(function (_, i) {
      return rows.some(function (r) {
        return Array.isArray(r.costRatedCells) && r.costRatedCells[i] === true;
      });
    });
    const rated = rows.some(function (r) { return r.costRated === true; });
    const unrated = rows.some(function (r) { return r.costUnrated === true; });
    return {
      cells: cells,
      total: sum(cells),
      ratedCells: ratedCells,
      rated: rated,
      unrated: unrated,
      partial: rated && unrated,
      offered: rows.reduce(function (s, r) { return s + (r.costOffered || 0); }, 0)
    };
  }
  const planCostSummary = {
    cells: planCostBuckets,
    total: planCostTotal,
    ratedCells: planCostRatedCells,
    rated: planCostRated,
    unrated: planCostUnrated,
    partial: planCostPartial,
    offered: planCostOffered
  };
  withShare(projectRows, planTotal);
  withShare(personRows, planTotal);
  withShare(tagList, planTotal);
  withShare(peopleTagList, planTotal);
  withCostShare(projectRows, planCostTotal);
  withCostShare(personRows, planCostTotal);
  withCostShare(tagList, planCostTotal);
  withCostShare(peopleTagList, planCostTotal);

  // --- the by-tag views' own selection ---------------------------------------
  //
  // What the views list is their own offering - Project tags - less the tags
  // the plan's stored choice switched off, so a tag nobody switched off is
  // listed and one switched off where no by-tag view offers it changes nothing
  // here. The views' total row is the plan's own days, the figure the project
  // pivot's total carries: a key's block counts those same days once per key,
  // so the blocks do not add up to it - the Total row is the one figure they are
  // each a dimension of. Both measures list the selected tags alone, so they
  // draw the same blocks, rows and key order.
  const selection = tagSelection(plan);
  const tagSplit = tagSplitRows(tagList, selection);
  if (tagSplit) {
    tagSplit.total = {
      cells: projectBuckets,
      total: planTotal,
      costCells: planCostBuckets,
      costTotal: planCostTotal,
      costRatedCells: planCostRatedCells,
      costRated: planCostRated,
      costUnrated: planCostUnrated,
      costPartial: planCostPartial,
      costShare: planCostRated && planCostTotal > 0 ? 1 : null
    };
    // Each block's subtotal also carries its share of the plan's own days, the
    // value both measures print in the Of plan column.
    tagSplit.blocks.forEach(function (block) {
      block.total.share = planTotal > 0 ? block.total.total / planTotal : 0;
      block.total.costShare = block.total.costRated === true && planCostTotal > 0
        ? block.total.costTotal / planCostTotal
        : null;
    });
  }
  const peopleSelection = tagSelection(plan, ["people"], TAG_SELECTION_BY_TAG_PEOPLE);
  const peopleTagSplit = tagSplitRows(peopleTagList, peopleSelection);
  if (peopleTagSplit) {
    peopleTagSplit.total = {
      cells: personBuckets,
      total: planTotal,
      costCells: planCostBuckets,
      costTotal: planCostTotal,
      costRatedCells: planCostRatedCells,
      costRated: planCostRated,
      costUnrated: planCostUnrated,
      costPartial: planCostPartial,
      costShare: planCostRated && planCostTotal > 0 ? 1 : null
    };
    peopleTagSplit.blocks.forEach(function (block) {
      block.total.share = planTotal > 0 ? block.total.total / planTotal : 0;
      block.total.costShare = block.total.costRated === true && planCostTotal > 0
        ? block.total.costTotal / planCostTotal
        : null;
    });
  }
  personRows.forEach(function (r) {
    r.pct = r.offered > 0 ? r.total / r.offered : 0;
    r.costOffer = r.costRated === true && r.costOffered > 0 ? r.costTotal / r.costOffered : null;
    r.costOfferPartial = false;
  });

  // A figure as a share of the capacity the whole plan offers in the same
  // bucket: the one denominator every allocation-by-tag row divides by, so the
  // selected rows add up to that key's share rather than to 100%. A bucket the
  // plan offers nothing in has no share to state, and is null rather than an
  // Infinity or a 0% that would claim nothing was offered.
  function shareOfCapacity(value, i) {
    return capacityBuckets[i] > 0 ? value / capacityBuckets[i] : null;
  }

  // --- the By project view's own tag choice -----------------------------------
  //
  // The shared Project-tag choice is an allow-list over the delivery Projects,
  // and its rows and totals are the ones both measures draw. The whole-plan
  // figures above stay the denominators: a row's Of plan is always its share of
  // the whole plan's days, and Allocation always divides by the capacity the
  // whole plan offers, so the filtered rows add to the matching share rather
  // than to 100%.
  const projectFilter = projectTagSelection(plan, projectRows);
  const shownRows = projectFilter.rows;
  const shownBuckets = buckets.map(function (_, i) {
    return shownRows.reduce(function (s, r) { return s + r.cells[i]; }, 0);
  });
  const shownTotal = sum(shownBuckets);
  const shownCost = costSummary(shownRows);

  // --- allocation by project: each project over the plan's whole capacity ----
  //
  // Each project's own FTE-days read as a share of what the whole plan offers in
  // the same bucket, and of everything it offers over the period in the Total
  // column. One denominator for every row, as the tag view has it, so the rows
  // add up to the plan's own utilisation rather than to 100%. The over-100%
  // mark is carried even though a single project only reaches it by occupying
  // more than the whole team together. A bucket the plan offers nothing in has
  // no share to state, and is null. Under an active tag selection the rows and the
  // Total row are the matching Projects alone, on those same whole-plan
  // denominators.
  // One Project as a share of the capacity the plan offers: the row shape both
  // the By project tag filter's rows and the unfiltered allRows carry.
  function allocationProjectRow(r) {
    return {
      id: r.id,
      name: r.name,
      colour: r.colour,
      cells: r.cells.map(shareOfCapacity),
      total: offeredTotal > 0 ? r.total / offeredTotal : null,
      // The row's share of the plan's own FTE-days, the same figure both
      // project measures print in Of plan.
      share: r.share
    };
  }
  const allocationByProject = {
    rows: shownRows.map(allocationProjectRow),
    // The plan's own unfiltered allocation rows, kept beside the filtered ones
    // for the command line, as byPerson.allRows is.
    allRows: projectRows.map(allocationProjectRow),
    // The plan's overall utilisation: the project pivot's own total over the
    // capacity the plan offers, which is what the rows add up to and the figure
    // the allocation chart plots. Under a filter this is the matching
    // Projects' share of that capacity.
    total: {
      cells: shownBuckets.map(shareOfCapacity),
      total: offeredTotal > 0 ? shownTotal / offeredTotal : null,
      share: planTotal > 0 ? shownTotal / planTotal : 0
    },
    // The same reading over every delivery Project, independent of the By
    // project tag choice: what the command line's total states.
    allTotal: {
      cells: projectBuckets.map(shareOfCapacity),
      total: offeredTotal > 0 ? planTotal / offeredTotal : null,
      share: planTotal > 0 ? 1 : 0
    }
  };

  // --- the By person view's own tag choice and both measures ----------------
  //
  // The shared People-tag choice is an allow-list over whole People: the rows
  // and totals below cover the matching People in view order, while each row's
  // Of plan stays its share of the whole plan's FTE-days. Under Allocation each
  // row still divides by that person's own offer, so 100% is their own ceiling;
  // a bucket they offer nothing in has no share to state and is null. A row's
  // Allocation total is the period figure, not the sum of the cells. The Total
  // row's Allocation cells and its Allocation/Of offer figure read the matching
  // rows over the matching People's own offer, per bucket and over the period.
  const personFilter = personTagSelection(plan, personRows);
  const shownPersonRows = personFilter.rows;
  const shownPersonBuckets = buckets.map(function (_, i) {
    return shownPersonRows.reduce(function (s, r) { return s + r.cells[i]; }, 0);
  });
  const shownPersonTotal = sum(shownPersonBuckets);
  const shownPersonOfferedCells = buckets.map(function (_, i) {
    return shownPersonRows.reduce(function (s, r) { return s + r.offeredCells[i]; }, 0);
  });
  const shownPersonOffered = sum(shownPersonOfferedCells);
  const shownPersonShare = planTotal > 0 ? shownPersonTotal / planTotal : 0;
  const shownPersonAllocCells = shownPersonBuckets.map(function (value, i) {
    return shownPersonOfferedCells[i] > 0 ? value / shownPersonOfferedCells[i] : null;
  });
  const shownPersonAllocTotal = shownPersonOffered > 0
    ? shownPersonTotal / shownPersonOffered
    : null;
  const shownPersonCost = costSummary(shownPersonRows);
  const shownPersonCostOffer = shownPersonCost.offered > 0
    ? shownPersonCost.total / shownPersonCost.offered
    : null;
  const planCostOffer = planCostOffered > 0 ? planCostTotal / planCostOffered : null;
  function withAllocation(r) {
    return Object.assign({}, r, {
      allocCells: r.cells.map(function (value, i) {
        return r.offeredCells[i] > 0 ? value / r.offeredCells[i] : null;
      }),
      allocTotal: r.offered > 0 ? r.pct : null
    });
  }
  const allocationPersonRows = shownPersonRows.map(withAllocation);
  const byPersonTotal = {
    cells: shownPersonBuckets,
    total: shownPersonTotal,
    share: shownPersonShare,
    offeredCells: shownPersonOfferedCells,
    offered: shownPersonOffered,
    pct: shownPersonOffered > 0 ? shownPersonTotal / shownPersonOffered : 0,
    allocCells: shownPersonAllocCells,
    allocTotal: shownPersonAllocTotal,
    costCells: shownPersonCost.cells,
    costTotal: shownPersonCost.total,
    costRatedCells: shownPersonCost.ratedCells,
    costRated: shownPersonCost.rated,
    costUnrated: shownPersonCost.unrated,
    costPartial: shownPersonCost.partial,
    costOffer: shownPersonCostOffer,
    costOfferPartial: shownPersonCost.rated && shownPersonCost.unrated,
    costShare: shownPersonCost.rated && planCostTotal > 0
      ? shownPersonCost.total / planCostTotal
      : null
  };

  // --- allocation by tag: the same blocks, over the plan's whole capacity ----
  //
  // Every row and key subtotal the by-tag split draws, read as a share of what
  // the whole plan offers in the same bucket, and of everything it offers over
  // the period in the Total column. One denominator throughout, so a key's
  // subtotal is that dimension's share of the plan's capacity and the view
  // reads as the plan's own utilisation once per key rather than as 100%. Null
  // while nothing is ticked: there is no split to read.
  function capacityRow(r) {
    const row = {
      tag: r.tag,
      label: r.label,
      slot: r.slot,
      title: r.title || "",
      cells: r.cells.map(shareOfCapacity),
      total: offeredTotal > 0 ? r.total / offeredTotal : null,
      // The same row's share of the plan's own FTE-days that the FTE-days
      // measure prints in its Of plan column.
      share: planTotal > 0 ? r.total / planTotal : 0,
      unattributed: r.unattributed === true
    };
    if (r.unattributed === true) row.key = r.key || "";
    return row;
  }
  const allocationByTag = tagSplit ? {
    blocks: tagSplit.blocks.map(function (block) {
      return {
        key: block.key,
        label: block.label,
        rows: block.rows.map(capacityRow),
        other: null,
        total: capacityRow({
          tag: "", label: block.label, slot: null,
          cells: block.total.cells, total: block.total.total
        })
      };
    }),
    // The plan's overall utilisation, per bucket and over the period: the plan's
    // own days over the capacity it offers, which is the figure the allocation
    // chart plots and the one every key's subtotal is a dimension of.
    total: {
      cells: projectBuckets.map(shareOfCapacity),
      total: offeredTotal > 0 ? planTotal / offeredTotal : null,
      share: 1
    }
  } : null;
  const allocationByTagPeople = peopleTagSplit ? {
    blocks: peopleTagSplit.blocks.map(function (block) {
      return {
        key: block.key,
        label: block.label,
        rows: block.rows.map(capacityRow),
        other: null,
        total: capacityRow({
          tag: "", label: block.label, slot: null,
          cells: block.total.cells, total: block.total.total
        })
      };
    }),
    total: {
      cells: personBuckets.map(shareOfCapacity),
      total: offeredTotal > 0 ? planTotal / offeredTotal : null,
      share: 1
    }
  } : null;

  const chart = buckets.map(function (b, i) {
    return {
      key: b.key,
      label: b.label,
      alloc: projectBuckets[i],
      capacity: capacityBuckets[i]
    };
  });

  // --- Utilisation, over the matching People ------------------------------
  //
  // The shared People-tag choice is an allow-list over whole People, so both
  // sides of this report follow it: the offered capacity in each bucket is the
  // matching People's offers, and what is allocated is their assigned work.
  // The report Filter already narrowed the view, and absences are out of both
  // sides through the same working-day rule every other figure uses. A bucket
  // with no offered capacity has no share, and the period's utilisation is
  // null rather than an infinity; headroom stays offered less allocated, and
  // when it is negative it is the over-allocation its own magnitude states.
  const capacityView = buckets.map(function (b, i) {
    const allocated = shownPersonBuckets[i];
    const capacity = shownPersonOfferedCells[i];
    const over = allocated > capacity + 1e-9;
    return {
      key: b.key,
      label: b.label,
      alloc: allocated,
      capacity: capacity,
      share: capacity > 0 ? allocated / capacity : null,
      headroom: capacity - allocated,
      over: over
    };
  });
  const allocationChart = {
    buckets: capacityView,
    stats: {
      allocated: shownPersonTotal,
      offered: shownPersonOffered,
      utilisation: shownPersonOffered > 0 ? shownPersonTotal / shownPersonOffered : null,
      headroom: shownPersonOffered - shownPersonTotal,
      over: shownPersonTotal > shownPersonOffered + 1e-9
    },
    filter: {
      active: personFilter.active,
      state: personFilter.state,
      offered: personFilter.offered,
      selected: personFilter.selected,
      matching: shownPersonRows.length
    }
  };

  return {
    buckets: buckets,
    planTotal: planTotal,
    offeredTotal: offeredTotal,
    currency: currency,
    cost: {
      cells: planCostBuckets,
      total: planCostTotal,
      ratedCells: planCostRatedCells,
      rated: planCostRated,
      unrated: planCostUnrated,
      partial: planCostPartial,
      offered: planCostOffered,
      share: planCostRated && planCostTotal > 0 ? 1 : null
    },
    byProject: {
      rows: shownRows,
      // Every delivery Project, unfiltered by the By project tag choice: the
      // rows the command line reads, as byPerson.allRows is for People.
      allRows: projectRows,
      total: {
        cells: shownBuckets,
        total: shownTotal,
        share: planTotal > 0 ? shownTotal / planTotal : 0,
        costCells: shownCost.cells,
        costTotal: shownCost.total,
        costRatedCells: shownCost.ratedCells,
        costRated: shownCost.rated,
        costUnrated: shownCost.unrated,
        costPartial: shownCost.partial,
        costShare: shownCost.rated && planCostTotal > 0
          ? shownCost.total / planCostTotal
          : null
      }
    },
    // The By project tag choice's state: whether the shared choice narrows the
    // rows, whether the view has rows to draw, and how the subtitle words it.
    projectFilter: {
      active: projectFilter.active,
      state: projectFilter.state,
      offered: projectFilter.offered,
      selected: projectFilter.selected,
      matching: shownRows.length
    },
    byPerson: {
      rows: allocationPersonRows,
      // The plan's own all-People reading, kept beside the filtered rows for
      // queries that still answer for every Person in the view.
      allRows: personRows.map(withAllocation),
      allTotal: {
        cells: personBuckets,
        total: planTotal,
        share: planTotal > 0 ? 1 : 0,
        offeredCells: capacityBuckets,
        offered: offeredTotal,
        pct: offeredTotal > 0 ? planTotal / offeredTotal : 0,
        allocCells: buckets.map(function (_, i) {
          return capacityBuckets[i] > 0 ? personBuckets[i] / capacityBuckets[i] : null;
        }),
        allocTotal: offeredTotal > 0 ? planTotal / offeredTotal : null,
        costCells: planCostSummary.cells,
        costTotal: planCostSummary.total,
        costRatedCells: planCostSummary.ratedCells,
        costRated: planCostSummary.rated,
        costUnrated: planCostSummary.unrated,
        costPartial: planCostSummary.partial,
        costOffer: planCostOffer,
        costOfferPartial: planCostSummary.partial,
        costShare: planCostSummary.rated && planCostTotal > 0 ? 1 : null
      },
      total: byPersonTotal
    },
    // The By person tag choice's state: whether the shared choice narrows the
    // rows, whether the view has rows to draw, and how the subtitle words it.
    personFilter: {
      active: personFilter.active,
      state: personFilter.state,
      offered: personFilter.offered,
      selected: personFilter.selected,
      matching: shownPersonRows.length
    },
    // Each project as a share of the capacity the plan offers, the same reading
    // its tag counterpart carries.
    allocationByProject: allocationByProject,
    byTag: {
      rows: tagList,
      total: {
        cells: projectBuckets,
        total: planTotal,
        costCells: planCostSummary.cells,
        costTotal: planCostSummary.total,
        costRatedCells: planCostSummary.ratedCells,
        costRated: planCostSummary.rated,
        costUnrated: planCostSummary.unrated,
        costPartial: planCostSummary.partial,
        costShare: planCostSummary.rated && planCostTotal > 0 ? 1 : null
      }
    },
    // The By tag report's People-level pivot, shaped like the project pivot.
    byTagPeople: {
      rows: peopleTagList,
      total: {
        cells: personBuckets,
        total: planTotal,
        costCells: planCostSummary.cells,
        costTotal: planCostSummary.total,
        costRatedCells: planCostSummary.ratedCells,
        costRated: planCostSummary.rated,
        costUnrated: planCostSummary.unrated,
        costPartial: planCostSummary.partial,
        costShare: planCostSummary.rated && planCostTotal > 0 ? 1 : null
      }
    },
    // The by-tag view's rows as the plan's choice leaves them, or null while
    // nothing is listed. The complete pivot above is what they are shaped from.
    byTagSplit: tagSplit,
    // The same for the By tag report's own People-tag choice: independent of
    // the shared People-tag selection the other People reports read.
    byTagPeopleSplit: peopleTagSplit,
    // The Tag catalog: every tag the view lists, and how many records carry it
    // at each level. No buckets and no period: a count is not a time series.
    catalog: tagsCatalog(view, plan, opts),
    // The Tag matrix at each of its three levels: one row per record, one
    // column per tag key, and each column's footer counts. The other count
    // with no period.
    tagMatrix: tagMatrix(view, plan),
    // The same rows as shares of the plan's own capacity, or null while nothing
    // is ticked. One selection, two readings.
    allocationByTag: allocationByTag,
    // The By tag report's People-level rows as shares of the same whole-plan
    // capacity, or null while nothing is ticked.
    allocationByTagPeople: allocationByTagPeople,
    // Utilisation, per bucket: the report's one chart.
    chart: chart,
    // Utilisation as the report draws it: the matching
    // People's allocation and offer per bucket, the period's headline stats,
    // and the People-tag filter state.
    allocationChart: allocationChart
  };
}
