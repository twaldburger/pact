/*
 * PACT holidays: the per-Location dates a plan records as time off, and the
 * cells the grid shades for a Person's own Location.
 *
 * A plain ES module with no imports, so the server's plan validator
 * (lib/plan.mjs), the browser (public/app.js) and `node --test` all read
 * exactly the same source. Every rule here is pure.
 *
 * A holiday is one date and a full-or-half mark. It travels with the plan: the
 * locations and their dates live in the plan file, validated beside the rest,
 * and are never read from a library, a network call or the Config.
 */

// The two marks a holiday may carry. A full day reads as a whole day off; a
// half day is half off, drawn so the two can be told apart.
export const HOLIDAY_KINDS = ["full", "half"];
export const HOLIDAY_KIND_DEFAULT = "full";
export const HOLIDAY_KIND_LABELS = Object.freeze({
  full: "Full day",
  half: "Half day"
});

export function isHolidayKind(value) {
  return value === "full" || value === "half";
}

/*
 * The radio-group name for one holiday date row. Each row's pair carries its
 * own name, so two rows on the same Location card cannot interfere with each
 * other's choice; the Location and date indices keep every row distinct.
 */
export function holidayKindGroupName(groupIndex, dateIndex) {
  return "holiday-kind-" + groupIndex + "-" + dateIndex;
}

// A Location is matched case-insensitively and trimmed, the same way the
// Person Location suggestions deduplicate, so "Switzerland" and "switzerland"
// name the same set of holidays.
export function locationKey(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function holidayKindName(kind) {
  return kind === "half" ? "half day" : "full day";
}

/*
 * A legacy plan may carry duplicate Location cards - the same Location spelled
 * in another case or with whitespace - or the same date twice on one Location,
 * including a full day and a half day on one date. Loading one reads it as this
 * deterministic merge: Locations match by locationKey and keep the first
 * spelling and position, and dates keep the first occurrence's position while a
 * whole day wins over a half day on a conflicting date, since a date cannot be
 * both. Malformed entries are carried through untouched so validation still
 * names them rather than this rule silently dropping them.
 */
export function normalizeHolidays(holidays) {
  if (!Array.isArray(holidays)) return holidays;
  const out = [];
  const byLocation = new Map();
  holidays.forEach(function (group) {
    if (!group || typeof group !== "object" || Array.isArray(group)) {
      out.push(group);
      return;
    }
    const location = typeof group.location === "string" ? group.location.trim() : "";
    if (location === "" || !Array.isArray(group.dates)) {
      out.push(group);
      return;
    }
    const key = locationKey(group.location);
    let target = byLocation.get(key);
    if (!target) {
      target = Object.assign({}, group, { dates: [] });
      byLocation.set(key, target);
      out.push(target);
    }
    group.dates.forEach(function (entry) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
          !isISODate(entry.date) || !isHolidayKind(entry.kind)) {
        target.dates.push(entry);
        return;
      }
      const at = target.dates.findIndex(function (kept) {
        return kept && typeof kept === "object" && !Array.isArray(kept) &&
          kept.date === entry.date && isHolidayKind(kept.kind);
      });
      if (at === -1) {
        target.dates.push(entry);
        return;
      }
      if (target.dates[at].kind === "half" && entry.kind === "full") {
        target.dates[at] = Object.assign({}, target.dates[at], { kind: "full" });
      }
    });
  });
  return out;
}

/*
 * The refusals duplicate holidays earn: a Location appearing more than once
 * (matched case-insensitively and trimmed), or a date appearing more than once
 * for the same Location, whether within one group or across two groups naming
 * it. Two Locations sharing a date is ordinary and never refused. The messages
 * name both places, and a full-versus-half clash says so.
 */
export function holidayDuplicateErrors(holidays) {
  const errors = [];
  if (!Array.isArray(holidays)) return errors;
  const locations = new Map();
  const dates = new Map();
  holidays.forEach(function (group, g) {
    if (!group || typeof group !== "object" || Array.isArray(group)) return;
    const whole = "holidays[" + g + "]";
    const location = typeof group.location === "string" ? group.location.trim() : "";
    if (location === "") return;
    const key = locationKey(location);
    const first = locations.get(key);
    if (first) {
      errors.push(whole + ".location \"" + location + "\" duplicates the Location \"" +
        first.location + "\" at holidays[" + first.index +
        "] (Locations are matched case-insensitively and trimmed)");
    } else {
      locations.set(key, { index: g, location: location });
    }
    if (!Array.isArray(group.dates)) return;
    let seen = dates.get(key);
    if (!seen) {
      seen = new Map();
      dates.set(key, seen);
    }
    group.dates.forEach(function (entry, d) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return;
      if (!isISODate(entry.date) || !isHolidayKind(entry.kind)) return;
      const where = whole + ".dates[" + d + "]";
      const prior = seen.get(entry.date);
      if (!prior) {
        seen.set(entry.date, { where: where, kind: entry.kind });
        return;
      }
      const wording = prior.kind === entry.kind
        ? "already a " + holidayKindName(prior.kind) + " at " + prior.where
        : "a " + holidayKindName(entry.kind) + " conflicts with the " +
          holidayKindName(prior.kind) + " at " + prior.where;
      errors.push(where + ".date duplicates the holiday " + entry.date +
        " for \"" + location + "\": " + wording);
    });
  });
  return errors;
}

function isISODate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(Date.UTC(+value.slice(0, 4), +value.slice(5, 7) - 1, +value.slice(8, 10)));
  return d.toISOString().slice(0, 10) === value;
}

function udate(iso) {
  return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
}

function dayOffset(fromISO, toISO) {
  return Math.round((udate(toISO).getTime() - udate(fromISO).getTime()) / 86400000);
}

/*
 * The Location names a plan's holidays configure, deduplicated
 * case-insensitively with the first spelling winning. This is what the Person
 * Location field offers beside the Locations already in use on other People.
 */
export function holidayLocations(holidays) {
  const seen = new Map();
  (holidays || []).forEach(function (group) {
    if (!group || typeof group !== "object") return;
    const text = typeof group.location === "string" ? group.location.trim() : "";
    if (!text) return;
    const key = locationKey(text);
    if (!seen.has(key)) seen.set(key, text);
  });
  return Array.from(seen.values());
}

/*
 * The days off configured for one Location, each `{ date, kind }`, in date
 * order and with a malformed entry skipped rather than drawn as a full day. A
 * Location with no configured holidays returns nothing, so its row is shaded
 * nowhere.
 */
export function holidaysFor(holidays, location) {
  const key = locationKey(location);
  if (!key) return [];
  const dates = [];
  (holidays || []).forEach(function (group) {
    if (!group || typeof group !== "object" || locationKey(group.location) !== key) return;
    (Array.isArray(group.dates) ? group.dates : []).forEach(function (entry) {
      if (!entry || typeof entry !== "object" || !isISODate(entry.date)) return;
      dates.push({ date: entry.date, kind: isHolidayKind(entry.kind) ? entry.kind : HOLIDAY_KIND_DEFAULT });
    });
  });
  dates.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return dates;
}

/*
 * The holiday cells a Person's row shades, as `{ i, n, kind }` in day-grid
 * positions from the drawn period's start. Days outside the drawn period are
 * dropped, and adjacent days off of the same kind merge into one cell so a run
 * of holidays draws as one band rather than a stack of slivers.
 */
export function holidayCellsFor(holidays, location, rangeStartISO, dayCount) {
  if (!isISODate(rangeStartISO)) return [];
  const total = Number.isFinite(Number(dayCount)) ? Math.max(0, Math.round(Number(dayCount))) : 0;
  const cells = [];
  holidaysFor(holidays, location).forEach(function (day) {
    const i = dayOffset(rangeStartISO, day.date);
    if (i < 0 || i >= total) return;
    const last = cells[cells.length - 1];
    if (last && last.kind === day.kind && last.i + last.n === i) {
      last.n += 1;
      return;
    }
    cells.push({ i: i, n: 1, kind: day.kind });
  });
  return cells;
}
