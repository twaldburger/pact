/*
 * PACT's Assignment selection: the arithmetic a group of selected blocks is
 * moved or pasted by. The rules are pure so `node --test` reads the same source
 * the grid draws with.
 *
 * A group move shifts every selected Assignment by one whole-day offset and one
 * whole Person-row offset, keeping relative dates and rows. If any block would
 * leave the Plan period or the visible rows, the whole group stops at the edge
 * rather than moving partly.
 *
 * A group paste places a held copy with its relative day and row offsets kept:
 * the copy's top-left is anchored at the pointer's day and row, and the whole
 * group shifts only as far as it must to stay inside the period and rows.
 */

function round(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

export function clampGroupDelta(items, dayDelta, rowDelta, dayCount, rowCount) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return { dayDelta: 0, rowDelta: 0 };
  let minStart = Infinity;
  let maxEnd = -Infinity;
  let minRow = Infinity;
  let maxRow = -Infinity;
  list.forEach(function (item) {
    const start = round(item.startIdx);
    const end = round(item.endIdx);
    const row = round(item.rowIndex);
    if (start < minStart) minStart = start;
    if (end > maxEnd) maxEnd = end;
    if (row < minRow) minRow = row;
    if (row > maxRow) maxRow = row;
  });
  const days = round(dayCount);
  const rows = round(rowCount);
  let day = round(dayDelta);
  let row = round(rowDelta);
  if (days > 0) {
    const low = -minStart;
    const high = (days - 1) - maxEnd;
    day = low > high ? 0 : Math.max(low, Math.min(high, day));
  }
  if (rows > 0) {
    const low = -minRow;
    const high = (rows - 1) - maxRow;
    row = low > high ? 0 : Math.max(low, Math.min(high, row));
  }
  return {
    dayDelta: day === 0 ? 0 : day,
    rowDelta: row === 0 ? 0 : row
  };
}

/*
 * Where a held group lands when pasted at `anchorDay`/`anchorRow`: each item
 * keeps its own day and row offset, and the whole group is shifted only enough
 * to stay inside the period and the visible rows. Returns null when the group
 * is wider or taller than the grid, so nothing is pasted partly.
 */
export function placeGroup(items, anchorDay, anchorRow, dayCount, rowCount) {
  const list = Array.isArray(items) ? items : [];
  const days = round(dayCount);
  const rows = round(rowCount);
  if (list.length === 0 || days <= 0 || rows <= 0) return null;
  let minDay = Infinity;
  let maxDay = -Infinity;
  let minRow = Infinity;
  let maxRow = -Infinity;
  list.forEach(function (item) {
    const offset = round(item.dayOffset);
    const span = Math.max(1, round(item.days));
    const rowOffset = round(item.rowOffset);
    if (offset < minDay) minDay = offset;
    if (offset + span - 1 > maxDay) maxDay = offset + span - 1;
    if (rowOffset < minRow) minRow = rowOffset;
    if (rowOffset > maxRow) maxRow = rowOffset;
  });
  if (maxDay - minDay + 1 > days) return null;
  if (maxRow - minRow + 1 > rows) return null;
  const dayLow = -minDay;
  const dayHigh = (days - 1) - maxDay;
  const wantedDay = round(anchorDay) - minDay;
  const dayBase = dayLow > dayHigh ? 0 : Math.max(dayLow, Math.min(dayHigh, wantedDay));
  const rowLow = -minRow;
  const rowHigh = (rows - 1) - maxRow;
  const wantedRow = round(anchorRow) - minRow;
  const rowBase = rowLow > rowHigh ? 0 : Math.max(rowLow, Math.min(rowHigh, wantedRow));
  return list.map(function (item) {
    const start = dayBase + round(item.dayOffset);
    const row = rowBase + round(item.rowOffset);
    return {
      item: item,
      startIdx: start === 0 ? 0 : start,
      rowIndex: row === 0 ? 0 : row
    };
  });
}

function plural(n, word) {
  return n + " " + word + (Math.abs(n) === 1 ? "" : "s");
}

/* The confirmation a group copy or paste speaks in its toast. */
export function groupCopyNotice(count) {
  const n = Math.max(0, round(count));
  return n === 0 ? "Copied" : "Copied " + plural(n, "Assignment");
}

export function groupPasteNotice(count) {
  const n = Math.max(0, round(count));
  return n === 0 ? "Pasted" : "Pasted " + plural(n, "Assignment");
}

/* The readout a group drag carries beside the pointer. */
export function groupMoveReadout(count, dayDelta, rowDelta) {
  const parts = [plural(count, "Assignment")];
  if (dayDelta !== 0) {
    parts.push((dayDelta > 0 ? "+" : "") + plural(dayDelta, "day"));
  }
  if (rowDelta !== 0) {
    parts.push((rowDelta > 0 ? "+" : "") + plural(rowDelta, "row"));
  }
  return parts.join(" \u00b7 ");
}
