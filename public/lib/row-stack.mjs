/*
 * PACT row stacking: how one Person's Assignments sit above one another on
 * their row.
 *
 * A row groups its work by Project. Projects are ordered by the earliest
 * start of their non-absence Assignments on the row - ties by the Project's
 * order in the plan, then by id - and every Assignment of one Project keeps
 * that Project's rank. Within one Project the records are ordered by start,
 * end and id as they always were, and each record is one whole block with one
 * constant bottom offset (`base`): the largest sum of lower-ranked shares
 * active on any day of its span. Lower-ranked work is every non-absence
 * Assignment in an earlier-ranked Project plus every earlier-ordered record of
 * the same Project.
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
 * adjacent in dates, and anchored on the same base.
 *
 * Every rule here is pure, and the browser (public/app.js) and `node --test`
 * load the same source.
 */

const EPS = 1e-9;
const NO_INDEX = Number.MAX_SAFE_INTEGER;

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

function orderIndex(projectOrder) {
  const map = new Map();
  (projectOrder || []).forEach(function (entry, i) {
    const id = typeof entry === "string" ? entry : entry && entry.id;
    if (id !== undefined && !map.has(id)) map.set(id, i);
  });
  return map;
}

/*
 * The Projects with non-absence work on this row, in stacking order: earliest
 * Assignment start first, ties by the plan's Project order and then by id.
 */
export function projectRowOrder(records, projectOrder) {
  const earliest = new Map();
  (records || []).forEach(function (record) {
    if (isAbsenceAssignment(record)) return;
    const pid = projectIdOf(record);
    const start = record.startIdx;
    if (!earliest.has(pid) || start < earliest.get(pid)) earliest.set(pid, start);
  });
  const planIndex = orderIndex(projectOrder);
  return Array.from(earliest.keys()).sort(function (a, b) {
    const starts = earliest.get(a) - earliest.get(b);
    if (starts !== 0) return starts;
    const ia = planIndex.has(a) ? planIndex.get(a) : NO_INDEX;
    const ib = planIndex.has(b) ? planIndex.get(b) : NO_INDEX;
    if (ia !== ib) return ia - ib;
    return compareText(String(a), String(b));
  });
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
 * whole percent (defaulting to 100) and `options.projectOrder` lists the
 * plan's Projects in their stored order for tie-breaking.
 *
 * Returns one block per Assignment, in Project rank order and within a Project
 * in start/end/id order, with absences left at offset zero at the end.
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

  const projects = projectRowOrder(list, opts.projectOrder);
  // Shares from all Projects already ranked lower on the row.
  const earlierProjectsDay = new Array(maxEnd + 1).fill(0);
  const blocks = [];

  projects.forEach(function (pid) {
    const mine = list.filter(function (record) {
      return !isAbsenceAssignment(record) && projectIdOf(record) === pid;
    }).sort(compareInProject);

    // Shares from earlier-ordered records of this same Project.
    const sameProjectDay = new Array(maxEnd + 1).fill(0);
    const entries = [];

    mine.forEach(function (record) {
      const h = Number(record.share) / 100;
      let base = 0;
      const hatch = [];
      let span = null;
      for (let d = record.startIdx; d <= record.endIdx; d++) {
        const lower = (earlierProjectsDay[d] || 0) + (sameProjectDay[d] || 0);
        if (lower > base) base = lower;
        const total = (totalByDay[d] || 0) + 0;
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
      entries.push(makeBlock(record, { base: base, h: h, hatch: hatch }));

      for (let d = record.startIdx; d <= record.endIdx; d++) {
        sameProjectDay[d] = (sameProjectDay[d] || 0) + h;
      }
    });

    for (let i = 0; i + 1 < entries.length; i++) {
      if (seamlessJoin(entries[i], entries[i + 1])) {
        entries[i].joinRight = true;
        entries[i + 1].joinLeft = true;
      }
    }
    entries.forEach(function (entry) { blocks.push(entry); });

    mine.forEach(function (record) {
      const share = Number(record.share) / 100;
      for (let d = record.startIdx; d <= record.endIdx; d++) {
        earlierProjectsDay[d] = (earlierProjectsDay[d] || 0) + share;
      }
    });
  });

  list.filter(isAbsenceAssignment).sort(compareInProject).forEach(function (record) {
    blocks.push(makeBlock(record, { base: 0, h: Number(record.share) / 100, hatch: [] }));
  });

  return blocks;
}
