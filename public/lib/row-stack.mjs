/*
 * PACT row stacking: how one Person's Assignments sit above one another on
 * their row.
 *
 * Records are placed longest span first: span length descending, ties by
 * earlier start, later end, then id ascending. Project identity and plan order
 * do not decide placement. Each non-absence Assignment is one whole block with
 * one constant bottom offset (`base`): the largest sum of already-placed
 * shares active on any day of its span. Because packing wins over Project
 * alignment, records of one Project may sit at different levels when avoiding
 * an overhang puts them there.
 *
 * Absences take no stacked space and add no load, so they are left out of the
 * ordering and the arithmetic; their block stays at offset zero. Archived
 * Assignments stay in the stack, because they are drawn and must not make the
 * live work around them jump.
 *
 * Over-allocation hatching keeps reading the actual daily stack rather than
 * the reserved space a constant base leaves empty. Each record carries its
 * hatch as one or more day-range spans with their own heights, so the renderer
 * can compose them inside the record's one block without splitting it.
 *
 * The seamless-join predicate decides when two touching records of one Project
 * may square their inner corners: both live (neither absence nor archived),
 * adjacent in dates, and anchored on the same base. Joins are found among each
 * Project's own records sorted by start, end and id, because placement order no
 * longer groups them by Project.
 *
 * Every rule here is pure, and the browser (public/app.js) and `node --test`
 * load the same source.
 */

const EPS = 1e-9;

function r4(n) {
  return Math.round(n * 10000) / 10000;
}

export function isAbsenceAssignment(record) {
  return !!(record && record.project && record.project.absence);
}

export function isArchivedAssignment(record) {
  return !!(record && ((record.raw && record.raw.archived) || record.archived));
}

function projectIdOf(record) {
  if (!record) return "";
  if (record.project && record.project.id !== undefined) return record.project.id;
  if (record.projectId !== undefined) return record.projectId;
  return "";
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// The order a record takes within its own Project: start, then end, then id.
function compareInProject(a, b) {
  if (a.startIdx !== b.startIdx) return a.startIdx - b.startIdx;
  if (a.endIdx !== b.endIdx) return a.endIdx - b.endIdx;
  return compareText(String(a.id), String(b.id));
}

// Placement order: longest span first, then earlier start, later end, then id.
function compareSpanOrder(a, b) {
  const spanA = a.endIdx - a.startIdx + 1;
  const spanB = b.endIdx - b.startIdx + 1;
  if (spanA !== spanB) return spanB - spanA;
  if (a.startIdx !== b.startIdx) return a.startIdx - b.startIdx;
  if (a.endIdx !== b.endIdx) return b.endIdx - a.endIdx;
  return compareText(String(a.id), String(b.id));
}

/*
 * Two records join seamlessly only when they are both live work of the same
 * Project, touch by date (left end day + 1 = right start day), and sit on the
 * same constant base. An absence and an archived record never join.
 */
export function seamlessJoin(left, right) {
  if (!left || !right) return false;
  if (left.absence || right.absence) return false;
  if (left.archived || right.archived) return false;
  if (left.projectId !== right.projectId) return false;
  if (r4(left.base) !== r4(right.base)) return false;
  return left.endIdx + 1 === right.startIdx;
}

function makeBlock(record, extra) {
  return Object.assign({
    a: record,
    id: record.id,
    projectId: projectIdOf(record),
    startIdx: record.startIdx,
    endIdx: record.endIdx,
    share: record.share,
    h: record.share / 100,
    absence: isAbsenceAssignment(record),
    archived: isArchivedAssignment(record),
    base: 0,
    hatch: [],
    joinLeft: false,
    joinRight: false
  }, extra || {});
}

/*
 * Stack one Person's row. `records` are the Assignment wrappers already on
 * this Person's row; `options.availability` is the Person's Availability in
 * whole percent (defaulting to 100).
 *
 * Returns one block per Assignment, in placement order (longest span first)
 * with absences left at offset zero at the end.
 */
export function stackRow(records, options) {
  const list = (records || []).slice();
  const opts = options || {};
  const availability = (opts.availability === undefined ? 100 : Number(opts.availability)) / 100;

  let maxEnd = 0;
  list.forEach(function (record) {
    if (record.endIdx > maxEnd) maxEnd = record.endIdx;
  });
  // A day's actual load from every non-absence Assignment, archived included.
  const totalByDay = new Array(maxEnd + 1).fill(0);
  list.forEach(function (record) {
    if (isAbsenceAssignment(record)) return;
    const share = Number(record.share) / 100;
    for (let d = Math.max(0, record.startIdx); d <= record.endIdx; d++) {
      totalByDay[d] += share;
    }
  });

  const placed = list.filter(function (record) {
    return !isAbsenceAssignment(record);
  }).sort(compareSpanOrder);
  // Shares from every record already placed below this one.
  const placedDay = new Array(maxEnd + 1).fill(0);
  const blocks = [];

  placed.forEach(function (record) {
    const h = Number(record.share) / 100;
    let base = 0;
    const hatch = [];
    let span = null;
    for (let d = record.startIdx; d <= record.endIdx; d++) {
      const lower = placedDay[d] || 0;
      if (lower > base) base = lower;
      const total = totalByDay[d] || 0;
      // The actual daily stack decides the hatch height, never the empty
      // space a record reserves when its constant base meets a taller stack
      // on another day of its span.
      const height = total > availability + EPS
        ? Math.max(0, Math.min(lower + h, total) - Math.max(lower, availability))
        : 0;
      if (height > EPS) {
        if (span && r4(span.height) === r4(height) && span.end + 1 === d) {
          span.end = d;
        } else {
          span = { start: d, end: d, height: height };
          hatch.push(span);
        }
      } else {
        span = null;
      }
    }
    blocks.push(makeBlock(record, { base: base, h: h, hatch: hatch }));

    for (let d = record.startIdx; d <= record.endIdx; d++) {
      placedDay[d] = (placedDay[d] || 0) + h;
    }
  });

  // Joins follow each Project's own date order, not the placement order.
  const byProject = new Map();
  blocks.forEach(function (block) {
    if (!byProject.has(block.projectId)) byProject.set(block.projectId, []);
    byProject.get(block.projectId).push(block);
  });
  byProject.forEach(function (entries) {
    entries.sort(compareInProject);
    for (let i = 0; i + 1 < entries.length; i++) {
      if (seamlessJoin(entries[i], entries[i + 1])) {
        entries[i].joinRight = true;
        entries[i + 1].joinLeft = true;
      }
    }
  });

  list.filter(isAbsenceAssignment).sort(compareInProject).forEach(function (record) {
    blocks.push(makeBlock(record, { base: 0, h: Number(record.share) / 100, hatch: [] }));
  });

  return blocks;
}
