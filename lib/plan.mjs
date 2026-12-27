/*
 * PACT plan store, validation and persistence. Node built-ins, plus the shared
 * pure range rules in public/lib/panels.mjs, so the store, the API and every
 * drag path refuse the same work with the same wording.
 *
 * One JSON file is the single source of truth, and the store can be pointed at
 * a different one at runtime. Writes are atomic: the new plan is written to a
 * temporary file beside it, flushed, then renamed over the old one, so an
 * interrupted save can never truncate the plan. Before each write the file on
 * disk is compared with what the store last read or wrote, and a write that
 * would clobber another writer's change is refused. A file the store is seeded
 * into is created on first run from a seeded plan, which is convenience data
 * for a fresh checkout.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { outsideRangeRefusal, rangeSettingRefusal, sortTags, stepSettingRefusal } from "../public/lib/panels.mjs";
import { leastUsedSlot, slotForColour } from "../public/lib/palette.mjs";
import { SPRINT_LENGTH_MAX, SPRINT_LENGTH_MIN } from "../public/lib/sprints.mjs";
import { holidayDuplicateErrors, isHolidayKind, normalizeHolidays } from "../public/lib/holidays.mjs";
import { currencyRefusal, dailyRateRefusal, normalizeCurrency } from "../public/lib/cost.mjs";
import { isTagLevel, isTypedTag, tagReading } from "../public/lib/tags.mjs";
import { adoLinkGroupRefusals, adoLinkRefusals, adoRefusals, baselineRefusals, isLegacyLink, legacyLinkBaseline, linkRefusals, normalizeAdo, normalizeBaseline, normalizeLink } from "../public/lib/ado.mjs";

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

export class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.name = "NotFoundError";
  }
}

// A refusal about the plan file itself - a missing, unreadable, unwritable or
// clobbered file - as opposed to a refusal about the plan's content. The status
// is the HTTP status the API answers with, so the client can tell the two apart.
export class PlanFileError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "PlanFileError";
    this.status = status || 400;
  }
}

const DAY_MS = 86400000;

// The version of the plan file's top-level shape. A plan written before the
// field existed is version 1 and gains the field on its next save; a plan from
// a newer PACT is refused rather than read as if it were this one.
export const SCHEMA_VERSION = 1;

function pad2(n) {
  return String(n).padStart(2, "0");
}

export function toISO(date) {
  return date.getUTCFullYear() + "-" + pad2(date.getUTCMonth() + 1) + "-" +
    pad2(date.getUTCDate());
}

export function fromISO(iso) {
  return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
}

export function isValidISODate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return toISO(fromISO(value)) === value;
}

export function todayISO(now) {
  const n = now || new Date();
  return toISO(new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())));
}

function addDays(date, n) {
  return new Date(date.getTime() + n * DAY_MS);
}

function monthEnd(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
}

function addMonths(date, n) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + n, 1));
}

// How much of today's neighbourhood the seed covers: the same recent past and
// eleven months ahead the seed has always drawn.
export const RANGE_PAST_MONTHS = 2;
export const RANGE_FUTURE_MONTHS = 11;

// The extent a plan starts with: the same recent past and eleven months ahead
// the seed has always drawn. A new empty plan still needs an explicit period,
// because the period is never inferred from the plan's content.
export function defaultRange(now) {
  const today = now || fromISO(todayISO());
  return {
    start: toISO(addMonths(today, -RANGE_PAST_MONTHS)),
    end: toISO(monthEnd(addMonths(today, RANGE_FUTURE_MONTHS)))
  };
}

// A truly empty plan: the default period and no people, projects or
// assignments. This is what New plan creates at a path the owner chooses.
export function emptyPlan(now) {
  return { schemaVersion: SCHEMA_VERSION, range: defaultRange(now), people: [], projects: [], assignments: [] };
}

/*
 * The plan a fresh checkout starts from: the three people and four projects from
 * the pass-2 fixture, with Ben over-committed at today. The dates are relative
 * to the first run so the seed still reads as a live plan whenever it is first
 * started. It is convenience data, not part of the repository.
 */
export function seedPlan() {
  const today = fromISO(todayISO());
  const d = (n) => toISO(addDays(today, n));
  return {
    schemaVersion: SCHEMA_VERSION,
    range: defaultRange(today),
    people: [
      { id: "anna", name: "Anna Meier", availability: 100, tags: ["lead", "React"], note: "leads Atlas" },
      { id: "ben", name: "Ben Falk", availability: 80, tags: ["Design", "React"], note: "contract through June" },
      { id: "cara", name: "Cara Nowak", availability: 60, tags: ["Design"], note: "part-time, Tue-Thu" }
    ],
    projects: [
      { id: "atlas", name: "Atlas", colour: 1, notes: "phase one", tags: ["Platform"] },
      { id: "borealis", name: "Borealis", colour: 3, notes: "phase two", tags: ["Platform"] },
      { id: "cara-onboarding", name: "Cara onboarding", colour: 9, notes: "", tags: ["Onboarding"] },
      { id: "warehouse-move", name: "Warehouse move", colour: 0, notes: "not started", tags: ["Operations"] }
    ],
    assignments: [
      { id: "a-atlas-anna", projectId: "atlas", personId: "anna", start: d(-4), end: d(38), share: 60, tags: ["Design", "React"], note: "shadowing Cara" },
      { id: "a-atlas-ben", projectId: "atlas", personId: "ben", start: d(-4), end: d(8), share: 60, tags: ["React"], note: "" },
      { id: "a-borealis-ben", projectId: "borealis", personId: "ben", start: d(0), end: d(36), share: 30, tags: ["Design"], note: "handover from Atlas" },
      { id: "a-borealis-cara", projectId: "borealis", personId: "cara", start: d(-2), end: d(22), share: 20, tags: [], note: "" },
      { id: "a-onboard-cara", projectId: "cara-onboarding", personId: "cara", start: d(25), end: d(57), share: 20, tags: ["Design"], note: "paired with Anna" }
    ]
  };
}

/* --- validation ---------------------------------------------------------- */

function assertPlain(input, what) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ValidationError(what + " must be a JSON object");
  }
}

function rejectUnknown(input, allowed, what) {
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw new ValidationError(what + " has an unknown field '" + key + "'");
  }
}

function requireString(value, what) {
  if (typeof value !== "string" || value.trim() === "") throw new ValidationError(what + " must be a non-empty string");
  return value;
}

function optionalString(value, what) {
  if (value === undefined) return "";
  if (typeof value !== "string") throw new ValidationError(what + " must be a string");
  return value;
}

function optionalStringArray(value, what) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new ValidationError(what + " must be an array of strings");
  }
  return value.slice();
}

function requireBoolean(value, what) {
  if (typeof value !== "boolean") throw new ValidationError(what + " must be a boolean");
  return value;
}

// A whole percentage from 1 to 100. The step is the interface's rule, not the
// server's, so any whole value in the range is accepted however far it sits
// from the plan's step - changing the step never invalidates a stored value.
function requirePercent(value, what) {
  if (!Number.isInteger(value) || value < 1 || value > 100) {
    throw new ValidationError(what + " must be a whole number from 1 to 100");
  }
  return value;
}

// A colour is a slot 0..9. A stored legacy ink name is migrated to its slot
// here, so the value a write persists is always the slot.
function requireColour(value, what) {
  const slot = slotForColour(value);
  if (slot === null) throw new ValidationError(what + " must be a slot 0..9");
  return slot;
}

function requireSlug(value, what) {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(value)) {
    throw new ValidationError(what + " must be a lowercase slug");
  }
  return value;
}

function requireDate(value, what) {
  if (!isValidISODate(value)) throw new ValidationError(what + " must be a valid YYYY-MM-DD date");
  return value;
}

function requireRef(value, list, what) {
  if (typeof value !== "string" || !list.some((item) => item.id === value)) {
    throw new ValidationError(what + " does not match a known id");
  }
  return value;
}

function normalizePerson(input) {
  assertPlain(input, "person");
  const person = {
    name: requireString(input.name, "person.name"),
    location: optionalString(input.location, "person.location"),
    availability: requirePercent(input.availability, "person.availability"),
    tags: sortTags(optionalStringArray(input.tags, "person.tags")),
    note: optionalString(input.note, "person.note")
  };
  // An optional Daily rate: a positive whole number of the plan's Currency per
  // working day. Absent or null is no rate at all, so a plan without one stays
  // valid and the stored record carries no field rather than a null.
  if (input.dailyRate !== undefined && input.dailyRate !== null) {
    const refusal = dailyRateRefusal(input.dailyRate);
    if (refusal) throw new ValidationError(refusal.replace(/^The daily rate/, "person.dailyRate"));
    person.dailyRate = input.dailyRate;
  }
  // The email is how an Azure DevOps work item's AssignedTo finds this Person,
  // and it is the only field that is ever compared with anything outside the
  // plan. Optional, and an empty one is stored as no email at all.
  const email = optionalString(input.email, "person.email").trim();
  if (email !== "") person.email = email;
  if (input.id !== undefined) person.id = requireSlug(input.id, "person.id");
  // Archiving is a state a Person already carries; an update may set it back to
  // false so an archived Person can be restored.
  if (input.archived !== undefined) person.archived = requireBoolean(input.archived, "person.archived");
  return person;
}

// Two live People may not share an email, compared without case: ADO matches an
// assignee by email, so a shared one identifies nobody. Archived People are
// not compared, as they are not matched either.
function refuseDuplicateEmail(people, selfId, email) {
  const wanted = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (wanted === "") return;
  const clash = (people || []).find((other) => other && other.id !== selfId && !other.archived &&
    typeof other.email === "string" && other.email.trim().toLowerCase() === wanted);
  if (clash) throw new ValidationError("person.email is already used by another live Person");
}

function normalizeProject(input) {
  assertPlain(input, "project");
  const project = {
    name: requireString(input.name, "project.name"),
    colour: requireColour(input.colour, "project.colour"),
    notes: optionalString(input.notes, "project.notes"),
    tags: sortTags(optionalStringArray(input.tags, "project.tags"))
  };
  if (input.id !== undefined) project.id = requireSlug(input.id, "project.id");
  if (input.absence !== undefined) project.absence = requireBoolean(input.absence, "project.absence");
  if (input.archived !== undefined) project.archived = requireBoolean(input.archived, "project.archived");
  // A Project may carry a thin link, exactly as an Assignment does: an import at
  // the project level stores it on the Project it became, with the shared
  // baseline once per work item in plan.adoBaselines. Refused before
  // normalising, never dropped by it, so a credential-shaped key arriving
  // through the API is a mistake somebody should see.
  if (input.link !== undefined) {
    const refusals = linkRefusals(input.link);
    if (refusals.length) throw new ValidationError(refusals.join("; "));
    project.link = normalizeLink(input.link);
  }
  return project;
}

// A Milestone is one dated point in the plan: a name, that single date, a
// palette slot, its own tags and notes, and the ids of the Projects it relates
// to. A related id is stored as written and never resolved here - a Project
// deleted from under a Milestone leaves a stale id behind, and a plan that
// refused to open over one would be worse than a link that resolves to nothing
// (public/lib/milestones.mjs owns what the interface makes of it).
function normalizeMilestone(input) {
  assertPlain(input, "milestone");
  const milestone = {};
  if (input.id !== undefined) milestone.id = requireSlug(input.id, "milestone.id");
  milestone.name = requireString(input.name, "milestone.name");
  milestone.date = requireDate(input.date, "milestone.date");
  milestone.colour = requireColour(input.colour, "milestone.colour");
  milestone.tags = sortTags(optionalStringArray(input.tags, "milestone.tags"));
  milestone.notes = optionalString(input.notes, "milestone.notes");
  milestone.projectIds = optionalStringArray(input.projectIds, "milestone.projectIds");
  return milestone;
}

// A record as a preview reports it: everything the store would hold, and no id,
// because the id is minted at the write. A preview that named one would name a
// record that never comes to exist, so a caller could hold it and find nothing.
function withoutId(record) {
  if (!record) return record;
  const copy = Object.assign({}, record);
  delete copy.id;
  return copy;
}

function normalizeAssignment(input, plan) {
  assertPlain(input, "assignment");
  const start = requireDate(input.start, "assignment.start");
  const end = requireDate(input.end, "assignment.end");
  if (start > end) throw new ValidationError("assignment.start must not be after assignment.end");
  const assignment = {
    projectId: requireRef(input.projectId, plan.projects, "assignment.projectId"),
    personId: requireRef(input.personId, plan.people, "assignment.personId"),
    start: start,
    end: end,
    share: requirePercent(input.share, "assignment.share"),
    // The Assignment's own name: free text beside the dates and the share, so
    // two Assignments of one Project can say which work is which. Optional,
    // and never a second Project - it carries no colour, no tags and no share.
    name: optionalString(input.name, "assignment.name"),
    tags: sortTags(optionalStringArray(input.tags, "assignment.tags")),
    note: optionalString(input.note, "assignment.note")
  };
  // The thin link is the membership that ties an imported Assignment to its
  // work item; the shared baseline a later sync compares against sits once per
  // work item in plan.adoBaselines. Optional everywhere: an Assignment typed
  // onto the grid carries none, and a plan without one is a plan without links.
  // Its credential-shaped keys are refused by validatePlan as they are inside
  // the mapping - a plan is a file people share.
  if (input.link !== undefined) {
    // Refused before normalising, never dropped by it: a credential-shaped key
    // arriving through the API is a mistake somebody should see, not a field
    // quietly left out of the plan.
    const refusals = linkRefusals(input.link);
    if (refusals.length) throw new ValidationError(refusals.join("; "));
    assignment.link = normalizeLink(input.link);
  }
  // Shape and reference errors are named before the period refusal, so a
  // malformed Assignment and an out-of-period one each keep their own message.
  const refusal = outsideRangeRefusal(start, end, plan.range);
  if (refusal) throw new ValidationError(refusal);
  if (input.id !== undefined) assignment.id = requireSlug(input.id, "assignment.id");
  // Archiving is a state an Assignment already carries; an update may set it
  // back to false so an archived Assignment can be restored.
  if (input.archived !== undefined) assignment.archived = requireBoolean(input.archived, "assignment.archived");
  return assignment;
}

// An instant as the sync records it: a UTC ISO 8601 timestamp with seconds and
// an optional fraction, which is exactly what `new Date().toISOString()` gives.
function isInstantText(value) {
  if (typeof value !== "string") return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

// One tag's text between quotes, and a run of them as a sentence reads it:
// `'api:EVE'`, `'api:EVE' and 'api:HPLS'`, `'a', 'b' and 'c'`.
function quotedTag(tag) {
  return "'" + tag + "'";
}

function quotedTags(tags) {
  const quoted = tags.map(quotedTag);
  if (quoted.length <= 1) return quoted.join("");
  return quoted.slice(0, -1).join(", ") + " and " + quoted[quoted.length - 1];
}

/*
 * The weight rule on one record, per key: a key's tags are all weighted or none
 * of them is, and a weighted key's weights - whole numbers, because nothing
 * else is read as a weight - total a figure the record's own kind demands. On a
 * Project that is exactly 100, so the weights are the shares of its own
 * FTE-days; on a Person it is at most their Availability and more than zero,
 * because a Person's percentages are absolute like their Availability. Returns
 * the first refusal, naming the record, the tags and the key, or null when the
 * record's weights hold.
 *
 * The percentage step is deliberately not consulted: it governs what the editor
 * offers, and lowering or raising it later never invalidates a stored weight -
 * the stance the plan already takes for every stepped value. An Assignment's or
 * a Milestone's tags are read the same way, and neither weights anything, so
 * neither is held to this rule.
 */
function weightRefusal(what, record) {
  const tags = Array.isArray(record.tags) ? record.tags.filter((tag) => typeof tag === "string") : [];
  const keys = new Map();
  tags.forEach((tag) => {
    const reading = tagReading(tag);
    if (reading.kind === "") return;
    if (!keys.has(reading.kind)) keys.set(reading.kind, []);
    keys.get(reading.kind).push(reading);
  });
  for (const [kind, list] of keys) {
    const weighted = list.filter((reading) => reading.weight !== null);
    if (weighted.length === 0) continue;
    if (weighted.length < list.length) {
      const bare = list.find((reading) => reading.weight === null);
      return "The " + what + " '" + record.name + "' has " + quotedTag(weighted[0].tag) +
        " weighted and " + quotedTag(bare.tag) + " not, under the key " + quotedTag(kind) +
        ": every tag of a key is weighted or none is.";
    }
    const total = weighted.reduce((sum, reading) => sum + reading.weight, 0);
    const names = quotedTags(weighted.map((reading) => reading.tag));
    if (what === "Project" && total !== 100) {
      return "The Project '" + record.name + "' weights " + names + " under the key " +
        quotedTag(kind) + " to " + total + ", not 100: a weighted key totals exactly 100.";
    }
    if (total === 0) {
      return "The " + what + " '" + record.name + "' weights " + names + " under the key " +
        quotedTag(kind) + " to 0: a weighted key totals more than zero.";
    }
    const availability = record.availability;
    if (what === "Person" && Number.isInteger(availability) && total > availability) {
      return "The Person '" + record.name + "' weights " + names + " under the key " +
        quotedTag(kind) + " to " + total + ", above their availability of " + availability +
        ": a weighted key totals at most a Person's availability.";
    }
  }
  return null;
}

function checkList(list, what, errors, check) {
  if (!Array.isArray(list)) {
    errors.push(what + " must be an array");
    return;
  }
  const ids = new Set();
  list.forEach((item, i) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(what + "[" + i + "] must be an object");
      return;
    }
    if (typeof item.id !== "string" || item.id === "") {
      errors.push(what + "[" + i + "].id must be a non-empty string");
    } else if (ids.has(item.id)) {
      errors.push(what + " has a duplicate id '" + item.id + "'");
    } else {
      ids.add(item.id);
    }
    const problem = check(item);
    if (problem) errors.push(problem);
  });
}

export function validatePlan(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return ["plan must be an object"];
  const errors = [];

  // The plan file's top-level schema version. Absent is a legacy version 1
  // plan and is accepted; a malformed value or a version newer than this build
  // supports is refused before anything can be read as the wrong shape or
  // written back over it.
  if (plan.schemaVersion !== undefined) {
    if (!Number.isInteger(plan.schemaVersion) || plan.schemaVersion < 1) {
      errors.push("schemaVersion must be a whole number of at least 1");
    } else if (plan.schemaVersion > SCHEMA_VERSION) {
      errors.push("schemaVersion " + plan.schemaVersion + " is newer than this PACT supports (" +
        SCHEMA_VERSION + "): upgrade PACT to open this plan");
    }
  }

  const range = plan.range;
  const rangeRefusal = rangeSettingRefusal(range && range.start, range && range.end);
  if (rangeRefusal) errors.push(rangeRefusal);

  // The step sits beside the period. Absent is the default of 10; a stored one
  // must be a whole number from 1 to 100.
  if (plan.step !== undefined) {
    const stepRefusal = stepSettingRefusal(plan.step);
    if (stepRefusal) errors.push(stepRefusal);
  }

  // The plan's Currency sits beside the step: USD, CHF or EUR, defaulting to
  // USD when absent. An unknown or malformed value is refused rather than
  // converted, so a plan never carries a currency no report can print.
  if (plan.currency !== undefined) {
    const refusal = currencyRefusal(plan.currency);
    if (refusal) errors.push(refusal);
  }

  // Sprints are plan data beside the period: the cadence that names and spaces
  // the chain, and the per-sprint adjustments keyed by ordinal. Both are
  // optional, so a plan without them loads and behaves exactly as before.
  if (plan.cadence !== undefined) {
    const cadence = plan.cadence;
    if (!cadence || typeof cadence !== "object" || Array.isArray(cadence)) {
      errors.push("cadence must be an object");
    } else {
      if (!isValidISODate(cadence.start)) {
        errors.push("cadence.start must be a valid YYYY-MM-DD date");
      }
      if (!Number.isInteger(cadence.length) || cadence.length < SPRINT_LENGTH_MIN || cadence.length > SPRINT_LENGTH_MAX) {
        errors.push("cadence.length must be a whole number from " + SPRINT_LENGTH_MIN + " to " + SPRINT_LENGTH_MAX);
      }
      if (typeof cadence.namePrefix !== "string") {
        errors.push("cadence.namePrefix must be a string");
      }
      // The first number may be stored as a whole number or as the digits that
      // set the padding width, leading zeros included.
      const number = cadence.nameNumber;
      const whole = Number.isInteger(number) && number >= 0;
      const digits = typeof number === "string" && /^\d+$/.test(number);
      if (!whole && !digits) {
        errors.push("cadence.nameNumber must be a whole number");
      }
    }
  }

  if (plan.sprints !== undefined) {
    if (!Array.isArray(plan.sprints)) {
      errors.push("sprints must be an array");
    } else {
      plan.sprints.forEach((item, i) => {
        const what = "sprints[" + i + "]";
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          errors.push(what + " must be an object");
          return;
        }
        if (!Number.isInteger(item.index) || item.index < 1) {
          errors.push(what + ".index must be a whole number of at least 1");
        }
        if (item.length !== undefined &&
            (!Number.isInteger(item.length) || item.length < SPRINT_LENGTH_MIN || item.length > SPRINT_LENGTH_MAX)) {
          errors.push(what + ".length must be a whole number from " + SPRINT_LENGTH_MIN + " to " + SPRINT_LENGTH_MAX);
        }
        if (item.name !== undefined && typeof item.name !== "string") {
          errors.push(what + ".name must be a string");
        }
      });
    }
  }

  // Holidays are plan data beside the period: a Location and its dates, each
  // marked full or half. Optional, so a plan without them loads and behaves
  // exactly as before.
  if (plan.holidays !== undefined) {
    if (!Array.isArray(plan.holidays)) {
      errors.push("holidays must be an array");
    } else {
      plan.holidays.forEach((group, g) => {
        const what = "holidays[" + g + "]";
        if (!group || typeof group !== "object" || Array.isArray(group)) {
          errors.push(what + " must be an object");
          return;
        }
        if (typeof group.location !== "string" || group.location.trim() === "") {
          errors.push(what + ".location must be a non-empty string");
        }
        if (!Array.isArray(group.dates)) {
          errors.push(what + ".dates must be an array");
          return;
        }
        group.dates.forEach((entry, d) => {
          const dateWhat = what + ".dates[" + d + "]";
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
            errors.push(dateWhat + " must be an object");
            return;
          }
          if (!isValidISODate(entry.date)) {
            errors.push(dateWhat + ".date must be a valid YYYY-MM-DD date");
          }
          if (!isHolidayKind(entry.kind)) {
            errors.push(dateWhat + ".kind must be \"full\" or \"half\"");
          }
        });
      });
      holidayDuplicateErrors(plan.holidays).forEach((message) => errors.push(message));
    }
  }

  // Typed tags' colours are plan data beside the period: the colour-by-key
  // choice for each of the three levels and a palette slot per typed tag.
  // Optional, so a plan without them loads and behaves exactly as before.
  if (plan.tagColours !== undefined) {
    const colours = plan.tagColours;
    if (!colours || typeof colours !== "object" || Array.isArray(colours)) {
      errors.push("tagColours must be an object");
    } else {
      if (colours.keys !== undefined) {
        if (!colours.keys || typeof colours.keys !== "object" || Array.isArray(colours.keys)) {
          errors.push("tagColours.keys must be an object");
        } else {
          Object.keys(colours.keys).forEach((level) => {
            if (!isTagLevel(level)) {
              errors.push("tagColours.keys has an unknown level '" + level + "'");
            } else if (typeof colours.keys[level] !== "string" || colours.keys[level].trim() === "") {
              errors.push("tagColours.keys." + level + " must be a non-empty string");
            }
          });
        }
      }
      if (colours.colours !== undefined) {
        if (!colours.colours || typeof colours.colours !== "object" || Array.isArray(colours.colours)) {
          errors.push("tagColours.colours must be an object");
        } else {
          Object.keys(colours.colours).forEach((tag) => {
            if (!isTypedTag(tag)) {
              errors.push("tagColours.colours has a key that is not a typed tag: '" + tag + "'");
            } else if (!Number.isInteger(colours.colours[tag]) || slotForColour(colours.colours[tag]) === null) {
              errors.push("tagColours.colours['" + tag + "'] must be a slot 0..9");
            }
          });
        }
      }
    }
  }

  // The report's tag choice is plan data beside the period: the tags a tag view
  // does not list, so every tag the plan carries is listed unless it is named
  // here - a tag added tomorrow included. Optional, so a plan without one loads
  // and behaves exactly as before, with nothing off. A plan still carrying the
  // shape this replaced - a key plus the tags added beside it - keeps loading
  // and is read as the equivalent off list (`tagOff` in report-content.mjs): a
  // display setting must never stop a plan from opening, so the obsolete `key`
  // is checked only where it is still written.
  if (plan.tagSplit !== undefined) {
    const split = plan.tagSplit;
    if (!split || typeof split !== "object" || Array.isArray(split)) {
      errors.push("tagSplit must be an object");
    } else {
      if (split.key !== undefined) {
        if (typeof split.key !== "string" || split.key.trim() === "") {
          errors.push("tagSplit.key must be a non-empty string");
        } else if (split.key.indexOf(":") !== -1) {
          errors.push("tagSplit.key must be a tag kind, without a colon");
        }
      }
      if (split.tags !== undefined) {
        if (!Array.isArray(split.tags) || split.tags.some((tag) => typeof tag !== "string" || tag === "")) {
          errors.push("tagSplit.tags must be an array of non-empty strings");
        }
      }
      if (split.off !== undefined) {
        if (!Array.isArray(split.off) || split.off.some((tag) => typeof tag !== "string" || tag === "")) {
          errors.push("tagSplit.off must be an array of non-empty strings");
        }
      }
      if (split.byTagPeopleOff !== undefined) {
        if (!Array.isArray(split.byTagPeopleOff) ||
            split.byTagPeopleOff.some((tag) => typeof tag !== "string" || tag === "")) {
          errors.push("tagSplit.byTagPeopleOff must be an array of non-empty strings");
        }
      }
    }
  }

  // The Azure DevOps connection's mapping is plan data beside the period: an
  // address pair and the two lists of work-item type names a Project and an
  // Assignment are drawn from. It is optional, so a plan without one loads and
  // behaves exactly as before, and a credential-shaped key inside it is refused -
  // a plan is a file people share. The lists' ranks are checked against the
  // instance by the server before a mapping is written; only the instance knows
  // them.
  if (plan.ado !== undefined) {
    adoRefusals(plan.ado).forEach((message) => errors.push(message));
  }

  // When a sync last applied something sits beside the mapping: one instant,
  // no history. It is what a later "changed since the last sync" query would
  // bound itself by, and it is optional, so a plan nobody has synced loads and
  // behaves exactly as before.
  if (plan.adoSync !== undefined) {
    const sync = plan.adoSync;
    if (!sync || typeof sync !== "object" || Array.isArray(sync)) {
      errors.push("adoSync must be an object");
    } else if (!isInstantText(sync.at)) {
      errors.push("adoSync.at must be an ISO 8601 instant, such as 2026-01-05T09:30:00.000Z");
    }
  }

  // The shared baselines and the links that point at them are checked together:
  // each baseline's shape, every thin link's baseline present, and no orphan
  // baseline left behind. A legacy link carries its own baseline for migration
  // and so needs no entry here.
  adoLinkRefusals(plan).forEach((message) => errors.push(message));

  checkList(plan.people, "people", errors, (person) => {
    // A link is what an import writes, and an import writes one on the Assignment
    // or the Project it created - never on the Person whose time the work takes.
    if (person.link !== undefined) {
      return "people.link is not allowed: a link lives on an Assignment or a Project";
    }
    if (typeof person.name !== "string" || person.name.trim() === "") return "people.name must be a non-empty string";
    if (!Number.isInteger(person.availability) || person.availability < 1 || person.availability > 100) {
      return "people.availability must be a whole number from 1 to 100";
    }
    if (person.tags !== undefined && (!Array.isArray(person.tags) || person.tags.some((t) => typeof t !== "string"))) {
      return "people.tags must be an array of strings";
    }
    const weights = weightRefusal("Person", person);
    if (weights) return weights;
    if (person.location !== undefined && typeof person.location !== "string") return "people.location must be a string";
    if (person.dailyRate !== undefined && person.dailyRate !== null &&
        (!Number.isInteger(person.dailyRate) || person.dailyRate < 1 || person.dailyRate > 9999)) {
      return "people.dailyRate must be a whole number from 1 to 9999";
    }
    if (person.email !== undefined && typeof person.email !== "string") return "people.email must be a string";
    if (person.note !== undefined && typeof person.note !== "string") return "people.note must be a string";
    if (person.archived !== undefined && typeof person.archived !== "boolean") return "people.archived must be a boolean";
    return null;
  });

  checkList(plan.projects, "projects", errors, (project) => {
    if (typeof project.name !== "string" || project.name.trim() === "") return "projects.name must be a non-empty string";
    if (slotForColour(project.colour) === null) return "projects.colour must be a slot 0..9";
    if (project.notes !== undefined && typeof project.notes !== "string") return "projects.notes must be a string";
    if (project.absence !== undefined && typeof project.absence !== "boolean") return "projects.absence must be a boolean";
    if (project.tags !== undefined && (!Array.isArray(project.tags) || project.tags.some((t) => typeof t !== "string"))) {
      return "projects.tags must be an array of strings";
    }
    const weights = weightRefusal("Project", project);
    if (weights) return weights;
    if (project.archived !== undefined && typeof project.archived !== "boolean") return "projects.archived must be a boolean";
    // The same thin-link rule checks a Project's link and an Assignment's.
    if (project.link !== undefined) {
      const refusals = linkRefusals(project.link);
      if (refusals.length) return refusals[0];
    }
    return null;
  });

  const personIds = new Set(Array.isArray(plan.people) ? plan.people.map((p) => p && p.id) : []);
  const projectIds = new Set(Array.isArray(plan.projects) ? plan.projects.map((p) => p && p.id) : []);
  checkList(plan.assignments, "assignments", errors, (assignment) => {
    if (!projectIds.has(assignment.projectId)) return "assignments.projectId must match a project";
    if (!personIds.has(assignment.personId)) return "assignments.personId must match a person";
    if (!isValidISODate(assignment.start) || !isValidISODate(assignment.end)) {
      return "assignments.start and assignments.end must be valid YYYY-MM-DD dates";
    }
    if (assignment.start > assignment.end) return "assignments.start must not be after assignments.end";
    if (!Number.isInteger(assignment.share) || assignment.share < 1 || assignment.share > 100) {
      return "assignments.share must be a whole number from 1 to 100";
    }
    if (assignment.tags !== undefined && (!Array.isArray(assignment.tags) || assignment.tags.some((t) => typeof t !== "string"))) {
      return "assignments.tags must be an array of strings";
    }
    if (assignment.note !== undefined && typeof assignment.note !== "string") return "assignments.note must be a string";
    if (assignment.name !== undefined && typeof assignment.name !== "string") return "assignments.name must be a string";
    // The link's own shape and its refusal of a credential-shaped key, checked
    // where an Assignment is: the links and baselines travel with the plan, so
    // a plan that cannot be shared safely is not a plan PACT will load.
    if (assignment.link !== undefined) {
      const refusals = linkRefusals(assignment.link);
      if (refusals.length) return refusals[0];
    }
    if (assignment.archived !== undefined && typeof assignment.archived !== "boolean") return "assignments.archived must be a boolean";
    return null;
  });

  // Milestones are plan data beside the period: one dated point each, with a
  // colour, tags, notes and the Projects it relates to. Optional, so a plan
  // without them loads and behaves exactly as before. A related Project id is
  // checked for shape only, never resolved: a Project deleted from under a
  // Milestone leaves a stale id behind, and a plan that refused to open over
  // one would be a worse outcome than a link that resolves to nothing.
  if (plan.milestones !== undefined) {
    checkList(plan.milestones, "milestones", errors, (milestone) => {
      if (typeof milestone.name !== "string" || milestone.name.trim() === "") {
        return "milestones.name must be a non-empty string";
      }
      if (!isValidISODate(milestone.date)) return "milestones.date must be a valid YYYY-MM-DD date";
      if (slotForColour(milestone.colour) === null) return "milestones.colour must be a slot 0..9";
      if (milestone.tags !== undefined &&
          (!Array.isArray(milestone.tags) || milestone.tags.some((t) => typeof t !== "string"))) {
        return "milestones.tags must be an array of strings";
      }
      if (milestone.notes !== undefined && typeof milestone.notes !== "string") {
        return "milestones.notes must be a string";
      }
      if (milestone.projectIds !== undefined &&
          (!Array.isArray(milestone.projectIds) || milestone.projectIds.some((id) => typeof id !== "string"))) {
        return "milestones.projectIds must be an array of strings";
      }
      // A Milestone is an annotation over the rows, not a record an import
      // writes, so it carries no link either.
      if (milestone.link !== undefined) {
        return "milestones.link is not allowed: a link lives on an Assignment or a Project";
      }
      return null;
    });
  }

  return errors;
}

// Rewrite every Project's legacy ink name to its slot in one pass, so a plan
// written before colour became a slot is persisted in the new shape. Returns
// whether anything changed. Only called on a plan that already validated, so
// it can never write a broken file.
function migrateColours(plan) {
  let changed = false;
  if (!plan || !Array.isArray(plan.projects)) return false;
  plan.projects.forEach((project) => {
    if (!project || typeof project !== "object") return;
    const slot = slotForColour(project.colour);
    if (slot !== null && project.colour !== slot) {
      project.colour = slot;
      changed = true;
    }
  });
  return changed;
}

/*
 * Move every legacy link's shared baseline into `plan.adoBaselines` and leave a
 * thin link behind: work item id, type name and the assumed marker on it; the
 * revision and title once per work item in the baseline; the owner, dates,
 * iteration and Project copy dropped. A legacy duplicate for one work item takes
 * the highest revision as the baseline source - never a merge - and its records
 * keep their own assumed markers. A plan with no links is left exactly as it is.
 */
function migrateAdoLinks(plan) {
  if (!plan || typeof plan !== "object") return false;
  const records = [];
  (Array.isArray(plan.projects) ? plan.projects : []).forEach((project) => {
    if (project && project.link) records.push(project);
  });
  (Array.isArray(plan.assignments) ? plan.assignments : []).forEach((assignment) => {
    if (assignment && assignment.link) records.push(assignment);
  });
  if (records.length === 0) return false;
  let changed = false;
  const candidates = new Map();
  records.forEach((record) => {
    const link = record.link;
    if (!isLegacyLink(link)) return;
    const id = Number(link.workItemId);
    if (!(id > 0)) return;
    const candidate = legacyLinkBaseline(link);
    const current = candidates.get(id);
    if (!current || candidate.rev > current.rev) candidates.set(id, candidate);
  });
  if (candidates.size > 0) {
    if (!plan.adoBaselines || typeof plan.adoBaselines !== "object" || Array.isArray(plan.adoBaselines)) {
      plan.adoBaselines = {};
    }
    candidates.forEach((baseline, id) => {
      const key = String(id);
      const existing = plan.adoBaselines[key];
      if (!existing || (Number.isInteger(existing.rev) && existing.rev < baseline.rev)) {
        plan.adoBaselines[key] = normalizeBaseline(baseline);
        changed = true;
      }
    });
  }
  records.forEach((record) => {
    if (!isLegacyLink(record.link)) return;
    record.link = normalizeLink(record.link);
    changed = true;
  });
  return changed;
}

// A tag-colour mapping with no key chosen and no value coloured is no mapping
// at all: the plan key is dropped, the way an empty holidays list is. Only a
// well-formed empty object counts, so a malformed one is stored and then
// refused by validatePlan rather than silently ignored.
function isEmptyTagColours(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const emptyPart = (part) => part === undefined ||
    (!!part && typeof part === "object" && !Array.isArray(part) && Object.keys(part).length === 0);
  return emptyPart(value.keys) && emptyPart(value.colours);
}

// A choice holding no switched-off tag is no choice at all: the plan key is
// dropped, the way an empty holidays list is. Only a well-formed empty object
// counts, so a malformed one is stored and then refused by validatePlan rather
// than silently ignored. The shape this replaced selects tags rather than
// listing them off, so it is emptied only when it names neither a key nor a tag.
function isEmptyTagSplit(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const key = typeof value.key === "string" ? value.key.trim() : "";
  const tags = value.tags === undefined ? [] : value.tags;
  const off = value.off === undefined ? [] : value.off;
  const peopleOff = value.byTagPeopleOff === undefined ? [] : value.byTagPeopleOff;
  if (!Array.isArray(tags) || !Array.isArray(off) || !Array.isArray(peopleOff)) return false;
  return key === "" && tags.length === 0 && off.length === 0 && peopleOff.length === 0;
}

/* --- atomic write -------------------------------------------------------- */

// A plan path must be an absolute string with no control characters: a NUL or
// newline in a path is a malformed request, not something to hand to the OS.
function assertSafePlanPath(filePath) {
  if (typeof filePath !== "string" || filePath.trim() === "" || !path.isAbsolute(filePath) ||
      /[\u0000-\u001f\u007f]/.test(filePath)) {
    throw new PlanFileError("the plan path is not valid", 400);
  }
}

// Follow a symlink chain to the path a write should actually replace, so the
// symlink itself survives. realpath resolves every existing component; a
// dangling link is followed by hand so a write can still land on its target.
function canonicalPlanPath(filePath) {
  const absolute = path.resolve(filePath);
  try {
    return fs.realpathSync(absolute);
  } catch (_) { /* missing or dangling: resolved below */ }
  let current = absolute;
  for (let depth = 0; depth < 40; depth++) {
    let stats;
    try {
      stats = fs.lstatSync(current);
    } catch (_) {
      break;
    }
    if (!stats.isSymbolicLink()) break;
    let link;
    try {
      link = fs.readlinkSync(current);
    } catch (_) {
      break;
    }
    current = path.resolve(path.dirname(current), link);
  }
  try {
    return path.join(fs.realpathSync(path.dirname(current)), path.basename(current));
  } catch (_) {
    return current;
  }
}

// Create the missing directories on the way to a plan file with private modes.
// Directories that already exist are left exactly as they are.
function ensurePrivateDir(dir) {
  const missing = [];
  let current = dir;
  while (true) {
    let stats = null;
    try {
      stats = fs.statSync(current);
    } catch (_) { /* missing, walked below */ }
    if (stats) {
      if (!stats.isDirectory()) {
        const err = new Error("not a directory");
        err.code = "ENOTDIR";
        throw err;
      }
      break;
    }
    missing.push(current);
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  for (let i = missing.length - 1; i >= 0; i--) {
    try {
      fs.mkdirSync(missing[i], { mode: 0o700 });
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
    try { fs.chmodSync(missing[i], 0o700); } catch (_) { /* best effort */ }
  }
}

export function atomicWrite(filePath, text) {
  const target = canonicalPlanPath(filePath);
  const dir = path.dirname(target);
  ensurePrivateDir(dir);
  let existing = null;
  try {
    existing = fs.lstatSync(target);
  } catch (_) { /* a new file */ }
  if (existing && !existing.isFile()) {
    const err = new Error(existing.isDirectory() ? "target is a directory" : "target is not a regular file");
    err.code = existing.isDirectory() ? "EISDIR" : "EINVAL";
    throw err;
  }
  if (existing) {
    assertModeWritable(existing);
    try {
      fs.accessSync(target, fs.constants.W_OK);
    } catch (_) {
      const err = new Error("target is not writable");
      err.code = "EACCES";
      throw err;
    }
  }
  let dirStats = null;
  try {
    dirStats = fs.statSync(dir);
  } catch (_) { /* just created above */ }
  if (dirStats) {
    assertModeWritable(dirStats);
    try {
      fs.accessSync(dir, fs.constants.W_OK);
    } catch (_) {
      const err = new Error("directory is not writable");
      err.code = "EACCES";
      throw err;
    }
  }
  const temp = path.join(
    dir,
    "." + path.basename(target) + ".tmp-" + process.pid + "-" + crypto.randomBytes(6).toString("hex")
  );
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL |
    (fs.constants.O_NOFOLLOW || 0);
  let fd;
  try {
    fd = fs.openSync(temp, flags, 0o600);
    // The mode is set explicitly because open's mode is masked by the umask.
    fs.fchmodSync(fd, 0o600);
    if (existing) {
      // Ownership first: a chown can clear setuid and setgid bits, so the mode
      // is restored afterwards. A process that may not chown keeps its own.
      try { fs.fchownSync(fd, existing.uid, existing.gid); } catch (_) { /* best effort */ }
      fs.fchmodSync(fd, existing.mode & 0o7777);
    }
    fs.writeFileSync(fd, text, "utf8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temp, target);
  } catch (err) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (_) { /* already closed */ }
    }
    try { fs.unlinkSync(temp); } catch (_) { /* nothing to remove */ }
    throw err;
  }
}

function writeErrorStatus(err) {
  return err && (err.code === "EACCES" || err.code === "EPERM" || err.code === "EROFS") ? 403 : 500;
}

// A write bit in the mode is checked beside accessSync so a read-only plan is
// refused even for a process, such as root, that the OS would otherwise allow.
function assertModeWritable(stats) {
  if ((stats.mode & 0o222) === 0) {
    const err = new Error("not writable");
    err.code = "EACCES";
    throw err;
  }
}

function assertWritablePlanFile(filePath) {
  let stats;
  try {
    stats = fs.statSync(filePath);
  } catch (_) {
    return;
  }
  if (!stats.isFile()) throw new PlanFileError("the plan file could not be read", 400);
  try {
    assertModeWritable(stats);
    const dirStats = fs.statSync(path.dirname(filePath));
    assertModeWritable(dirStats);
    fs.accessSync(filePath, fs.constants.W_OK);
    fs.accessSync(path.dirname(filePath), fs.constants.W_OK);
  } catch (_) {
    throw new PlanFileError("the plan file is not writable", 403);
  }
}

/* --- store --------------------------------------------------------------- */

function serialize(plan) {
  return JSON.stringify(plan, null, 2) + "\n";
}

// What the store last saw in the file: a content hash, so a change of any kind
// is caught even when the size and the timestamp happen to match. A missing or
// unreadable file reads as null, which never matches a recorded hash.
function fingerprint(filePath) {
  try {
    return crypto.createHash("sha1").update(fs.readFileSync(filePath)).digest("hex");
  } catch (_) {
    return null;
  }
}

function readPlanFile(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    const status = err && (err.code === "EACCES" || err.code === "EPERM") ? 403 : 400;
    throw new PlanFileError("the plan file could not be read", status);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    // Never pass the parser's own sentence on: Node quotes the offending input,
    // which would put a snippet of the plan file in an error answer.
    throw new PlanFileError("the plan file is not valid JSON", 400);
  }
  return parsed;
}

function loadExisting(filePath) {
  let parsed = readPlanFile(filePath);
  // A legacy plan may carry a Location twice or a date twice, including a full
  // day and a half day on one date. Load it as the deterministic merge so it
  // still opens safely; the next save that changes the plan stores the merged
  // list. Malformed entries are carried through so validation still names them.
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.holidays !== undefined) {
    parsed.holidays = normalizeHolidays(parsed.holidays);
  }
  const errors = validatePlan(parsed);
  if (errors.length) throw new PlanFileError("the plan file is not a valid plan: " + errors.join("; "), 400);
  // A plan written before schemaVersion existed is version 1. The field is
  // added in memory only, so the file keeps what it had until the plan is next
  // saved; a migration below may itself be that save.
  if (parsed.schemaVersion === undefined) {
    parsed = Object.assign({ schemaVersion: SCHEMA_VERSION }, parsed);
  }
  const coloursChanged = migrateColours(parsed);
  const linksChanged = migrateAdoLinks(parsed);
  if (coloursChanged || linksChanged) {
    try {
      atomicWrite(filePath, serialize(parsed));
    } catch (err) {
      throw new PlanFileError("the plan file could not be written", writeErrorStatus(err));
    }
  }
  // A mapping written by the build before the two lists is read as the shape
  // the rules hold now: a singular slot becomes the one-item list it means, and
  // a tag level - a key this build no longer uses - is left out of the block, so
  // the next write of the plan stores it without one. Nothing is written here:
  // the file keeps what it had until the plan is next saved.
  if (parsed.ado !== undefined && parsed.ado !== null) parsed.ado = normalizeAdo(parsed.ado);
  return parsed;
}

function seedInto(filePath) {
  const seed = seedPlan();
  try {
    atomicWrite(filePath, serialize(seed));
  } catch (err) {
    throw new PlanFileError("the plan file could not be written", writeErrorStatus(err));
  }
  return seed;
}

// How many steps of history the running server keeps. The history is whole-plan
// snapshots held in memory only: it survives a page reload because the process
// keeps running, and it dies with a restart. Nothing new is written to disk.
export const HISTORY_LIMIT = 100;

// The notice a page load carries when PACT adopted a plan file someone else
// changed: the in-memory history described the old file, so it is cleared.
export const EXTERNAL_RELOAD_NOTICE =
  "The plan file changed on disk since PACT last read it; PACT reloaded it and cleared Undo and Redo.";

// The baseline an import or a link write contributes: the one given beside the
// link, or the one a legacy-shaped link still carries, so an old-style write
// keeps working and becomes the new shape in one step.
function baselineEntryFor(linkInput, baseline) {
  if (baseline !== undefined) return baseline;
  if (isLegacyLink(linkInput)) return legacyLinkBaseline(linkInput);
  return undefined;
}

// Store one work item's shared baseline when the plan does not already hold one.
// An existing baseline is the last agreement both sides recorded and is never
// overwritten by a later import or link write.
function putBaseline(next, workItemId, baseline) {
  const entry = baseline === undefined ? undefined : baseline;
  if (entry === undefined) return;
  const id = Number(workItemId);
  if (!(id > 0)) return;
  const refusals = baselineRefusals(entry);
  if (refusals.length) throw new ValidationError(refusals.join("; "));
  if (!next.adoBaselines || typeof next.adoBaselines !== "object" || Array.isArray(next.adoBaselines)) {
    next.adoBaselines = {};
  }
  const key = String(id);
  if (Object.prototype.hasOwnProperty.call(next.adoBaselines, key)) return;
  next.adoBaselines[key] = normalizeBaseline(entry);
}

// Remove any baseline whose work item no longer has a link on any record -
// archived records count as references, since their link is still a link - and
// drop the empty collection so a plan with no links keeps no adoBaselines key.
function pruneAdoBaselines(next) {
  if (!next.adoBaselines || typeof next.adoBaselines !== "object" || Array.isArray(next.adoBaselines)) return;
  const used = new Set();
  const collect = (list) => {
    (Array.isArray(list) ? list : []).forEach((record) => {
      if (record && record.link) {
        const id = Number(record.link.workItemId);
        if (Number.isInteger(id) && id > 0) used.add(String(id));
      }
    });
  };
  collect(next.projects);
  collect(next.assignments);
  Object.keys(next.adoBaselines).forEach((key) => {
    if (!used.has(key)) delete next.adoBaselines[key];
  });
  if (Object.keys(next.adoBaselines).length === 0) delete next.adoBaselines;
}

// Refuse to create or change a mismatch between live links on one work item:
// Assignments on one item must share one Project, and an Assignment may share a
// Project's own linked item only on that same Project.
function assertLiveLinkGroups(next) {
  const refusals = adoLinkGroupRefusals(next);
  if (refusals.length) throw new ValidationError(refusals.join("; "));
}

// The Assignment a drag on a linked Project creates: its name is copied from the
// Project, its thin link is the Project's own work item marked as a person's
// decided dates, and the shared baseline the Project link already holds is
// reused rather than rewritten. Refused fail-closed for an unlinked Project or a
// payload that tries to bring its own link, baseline or name alongside it.
function inheritedProjectAssignmentInput(next, input) {
  if (input.link !== undefined || input.baseline !== undefined) {
    throw new ValidationError("assignment.inheritProjectLink cannot be combined with assignment.link or " +
      "assignment.baseline: the Project's link is what the Assignment inherits");
  }
  if (input.name !== undefined && String(input.name).trim() !== "") {
    throw new ValidationError("assignment.name cannot be given with assignment.inheritProjectLink: the " +
      "Project's name is copied");
  }
  const project = (Array.isArray(next.projects) ? next.projects : []).find((candidate) => {
    return candidate && candidate.id === input.projectId;
  });
  if (!project) {
    throw new ValidationError("assignment.inheritProjectLink requires a Project on the plan");
  }
  if (!project.link) {
    throw new ValidationError("assignment.inheritProjectLink requires the Project \"" + project.name +
      "\" to carry an Azure DevOps link first: an unlinked Project inherits no link.");
  }
  const link = { workItemId: Number(project.link.workItemId), datesAssumed: false };
  const type = typeof project.link.workItemType === "string" ? project.link.workItemType.trim() : "";
  if (type !== "") link.workItemType = type;
  return Object.assign({}, input, { name: project.name, link: link });
}

// `options.seed` is true unless turned off. The server turns it off for any
// path chosen by config or PACT_DATA, because only the built-in default file is
// convenience data to fill on a fresh checkout; a missing chosen file is a
// refusal, not a reason to create a new plan behind the owner's back.
export function createStore(filePath, options) {
  assertSafePlanPath(filePath);
  const allowSeed = !options || options.seed !== false;
  const initial = canonicalPlanPath(filePath);
  let plan;
  if (fs.existsSync(initial)) {
    assertWritablePlanFile(initial);
    plan = loadExisting(initial);
  } else if (allowSeed) {
    plan = seedInto(initial);
  } else {
    throw new PlanFileError("no plan file at that path", 404);
  }
  let current = initial;
  let lastRead = fingerprint(current);
  const undoStack = [];
  const redoStack = [];

  // A write is refused when the file on disk no longer matches what PACT last
  // read or wrote. Another writer's change then becomes a visible choice rather
  // than a silent clobber, and the running plan keeps working from memory.
  function guardUnchanged() {
    if (fingerprint(current) !== lastRead) {
      throw new PlanFileError(
        "the plan file changed on disk since PACT last read it; nothing was written",
        409
      );
    }
  }

  // Adopt a freshly loaded file as the active plan. Switching files clears the
  // in-memory history, which described a different plan.
  function adopt(target, loaded) {
    plan = loaded;
    current = target;
    lastRead = fingerprint(target);
    undoStack.length = 0;
    redoStack.length = 0;
  }

  // Mutate a clone and validate it, and write nothing: a preview's own answer is
  // the record as the store would normalise it, or the validation's refusal if
  // it would give one. It runs the same mutator and the same validation as the
  // commit that follows it, so a preview cannot disagree with the write it is
  // previewing and cannot leave anything behind - no file, no undo step.
  function rehearse(mutator) {
    const next = structuredClone(plan);
    const result = mutator(next);
    const errors = validatePlan(next);
    if (errors.length) throw new ValidationError(errors.join("; "));
    return result === undefined ? undefined : structuredClone(result);
  }

  // Mutate a clone, validate it, write it, and only then adopt it in memory, so
  // a refused or failed save leaves both the file and the running plan as they
  // were. The previous plan is recorded as one undo step only once the write
  // has landed, so a failed save records nothing.
  function commit(mutator) {
    const before = serialize(plan);
    const next = structuredClone(plan);
    const result = mutator(next);
    const errors = validatePlan(next);
    if (errors.length) throw new ValidationError(errors.join("; "));
    const after = serialize(next);
    // A save that changes nothing writes nothing and records no Undo step: it
    // would otherwise churn the file under other readers for no reason.
    if (after === before) return result === undefined ? undefined : structuredClone(result);
    guardUnchanged();
    try {
      atomicWrite(current, after);
    } catch (err) {
      throw new PlanFileError("the plan file could not be written", writeErrorStatus(err));
    }
    lastRead = fingerprint(current);
    undoStack.push(plan);
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    redoStack.length = 0;
    plan = next;
    return result === undefined ? undefined : structuredClone(result);
  }

  // Step the history by one: take the snapshot the source stack holds, validate
  // it, write it atomically and only then move it to the other stack and adopt
  // it. A refusal or a failed write leaves the file, the plan and both stacks
  // exactly as they were.
  function step(fromStack, toStack, emptyMessage) {
    if (fromStack.length === 0) throw new ValidationError(emptyMessage);
    const target = fromStack[fromStack.length - 1];
    const errors = validatePlan(target);
    if (errors.length) throw new ValidationError(errors.join("; "));
    guardUnchanged();
    try {
      atomicWrite(current, serialize(target));
    } catch (err) {
      throw new PlanFileError("the plan file could not be written", writeErrorStatus(err));
    }
    lastRead = fingerprint(current);
    fromStack.pop();
    toStack.push(plan);
    plan = target;
  }

  function uniqueId(prefix, list) {
    const taken = new Set(list.map((item) => item.id));
    let id;
    do {
      id = prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
    } while (taken.has(id));
    return id;
  }

  function findPerson(next, id) {
    const person = next.people.find((p) => p.id === id);
    if (!person) throw new NotFoundError("no person with id '" + id + "'");
    return person;
  }

  function findProject(next, id) {
    const project = next.projects.find((p) => p.id === id);
    if (!project) throw new NotFoundError("no project with id '" + id + "'");
    return project;
  }

  function findAssignment(next, id) {
    const assignment = next.assignments.find((a) => a.id === id);
    if (!assignment) throw new NotFoundError("no assignment with id '" + id + "'");
    return assignment;
  }

  // One Assignment update on the working clone. Both the single PATCH and the
  // batch write call it, so the dates-assumed rule, validation and baseline
  // handling cannot drift between the two paths.
  function updateAssignmentIn(next, id, patch) {
    assertPlain(patch, "assignment");
    rejectUnknown(patch, ["projectId", "personId", "start", "end", "share", "name", "tags", "note", "link", "archived", "baseline"], "assignment");
    const assignment = findAssignment(next, id);
    const merged = normalizeAssignment(Object.assign({}, assignment, patch), next);
    // The link's `datesAssumed` says the dates are PACT's guess rather than
    // a person's decision, and a person setting either end is what makes
    // them decided. The marker clears only when the dates actually move: a
    // save that sends the same dates back unchanged leaves the guess a
    // guess, and a write back publishes nothing assumed.
    if (merged.link && merged.link.datesAssumed &&
        (merged.start !== assignment.start || merged.end !== assignment.end)) {
      merged.link = Object.assign({}, merged.link, { datesAssumed: false });
    }
    Object.assign(assignment, merged, { id: assignment.id });
    putBaseline(next, assignment.link && assignment.link.workItemId, baselineEntryFor(patch.link, patch.baseline));
    return assignment;
  }

  // One Assignment create on the working clone, shared by the single POST, the
  // import batch and a group paste.
  function createAssignmentIn(next, input) {
    rejectUnknown(input, ["id", "projectId", "personId", "start", "end", "share", "name", "tags", "note", "link", "baseline", "inheritProjectLink"], "assignment");
    if (input.inheritProjectLink !== undefined && typeof input.inheritProjectLink !== "boolean") {
      throw new ValidationError("assignment.inheritProjectLink must be true or false");
    }
    const named = input.inheritProjectLink === true
      ? inheritedProjectAssignmentInput(next, input)
      : input;
    const assignment = normalizeAssignment(named, next);
    if (!assignment.id) assignment.id = uniqueId("assignment", next.assignments);
    if (next.assignments.some((a) => a.id === assignment.id)) throw new ValidationError("assignment.id already exists");
    next.assignments.push(assignment);
    putBaseline(next, assignment.link && assignment.link.workItemId, baselineEntryFor(input.link, input.baseline));
    return assignment;
  }

  function findMilestone(next, id) {
    const milestone = (next.milestones || []).find((m) => m.id === id);
    if (!milestone) throw new NotFoundError("no milestone with id '" + id + "'");
    return milestone;
  }

  // Take a record's link off it, or refuse: an unlink with nothing to unlink is
  // a press that missed, and writing the record back unchanged would record an
  // Undo step for a change nobody made.
  function unlinkOf(record, what) {
    const link = record.link;
    if (!link) throw new ValidationError(what + " has no Azure DevOps work item behind it, so there is nothing to unlink");
    delete record.link;
    return link;
  }

  // The three import writes, each as the one mutator its commit and its preview
  // share, so a preview is the write it previews: the same normalisation, the
  // same refusals, and nothing written.
  function importProjectOf(input) {
    assertPlain(input, "import");
    rejectUnknown(input, ["project", "link", "baseline"], "import");
    return (next) => {
      const named = input.project.colour === undefined
        ? Object.assign({}, input.project, { colour: leastUsedSlot(next.projects) })
        : input.project;
      const project = normalizeProject(Object.assign({}, named, { link: input.link }));
      if (!project.id) project.id = uniqueId("project", next.projects);
      if (next.projects.some((p) => p.id === project.id)) {
        throw new ValidationError("project.id already exists");
      }
      next.projects.push(project);
      putBaseline(next, project.link && project.link.workItemId, baselineEntryFor(input.link, input.baseline));
      assertLiveLinkGroups(next);
      return project;
    };
  }

  function linkProjectOf(input) {
    assertPlain(input, "import");
    rejectUnknown(input, ["projectId", "link", "baseline"], "import");
    return (next) => {
      const project = findProject(next, input.projectId);
      const refusals = linkRefusals(input.link);
      if (refusals.length) throw new ValidationError(refusals.join("; "));
      project.link = normalizeLink(input.link);
      putBaseline(next, project.link.workItemId, baselineEntryFor(input.link, input.baseline));
      assertLiveLinkGroups(next);
      return project;
    };
  }

  function importAssignmentOf(input) {
    assertPlain(input, "import");
    rejectUnknown(input, ["assignment", "baseline"], "import");
    return (next) => {
      const assignment = normalizeAssignment(input.assignment, next);
      if (!assignment.id) assignment.id = uniqueId("assignment", next.assignments);
      if (next.assignments.some((a) => a.id === assignment.id)) {
        throw new ValidationError("assignment.id already exists");
      }
      next.assignments.push(assignment);
      putBaseline(next, assignment.link && assignment.link.workItemId,
        baselineEntryFor(input.assignment.link, input.baseline));
      assertLiveLinkGroups(next);
      return { assignment: assignment };
    };
  }

  return {
    // The resolved absolute path of the active plan file.
    planFilePath: function () {
      return current;
    },

    // Switch the active plan to an existing file. Refused plainly when nothing
    // is there, when it cannot be read, or when it is not writable; the running
    // plan stays loaded. A read-only file is refused here rather than at the
    // first write, because a plan PACT cannot save has no business being open.
    openPlan: function (target) {
      assertSafePlanPath(target);
      const resolved = canonicalPlanPath(target);
      if (!fs.existsSync(resolved)) throw new PlanFileError("no plan file at that path", 404);
      assertWritablePlanFile(resolved);
      adopt(resolved, loadExisting(resolved));
      return { path: resolved };
    },

    // Create a truly empty plan at a path that does not exist yet, then make it
    // active. It never creates over an existing file.
    newPlan: function (target) {
      assertSafePlanPath(target);
      const resolved = canonicalPlanPath(target);
      if (fs.existsSync(resolved)) {
        throw new PlanFileError("a file already exists at that path - open it instead", 409);
      }
      const empty = emptyPlan();
      try {
        atomicWrite(resolved, serialize(empty));
      } catch (err) {
        throw new PlanFileError("the plan file could not be written", writeErrorStatus(err));
      }
      adopt(resolved, empty);
      return { path: resolved };
    },

    get: function () {
      return structuredClone(plan);
    },

    // On a page load, adopt a plan file someone else changed: re-read and
    // validate the disk, replace the running plan, and clear the history that
    // described the old file. An unchanged file leaves the history exactly as
    // it was; an unreadable or invalid one throws without adopting anything, so
    // the next write is still refused rather than clobbering it.
    reloadIfChanged: function () {
      if (fingerprint(current) === lastRead) return { changed: false, notice: "" };
      const loaded = loadExisting(current);
      adopt(current, loaded);
      return { changed: true, notice: EXTERNAL_RELOAD_NOTICE };
    },

    canUndo: function () {
      return undoStack.length > 0;
    },

    canRedo: function () {
      return redoStack.length > 0;
    },

    historyDepth: function () {
      return { undo: undoStack.length, redo: redoStack.length };
    },

    // One action back, whatever the action was: a drag, a panel save, a create,
    // an archive, a delete, a restore or a period change each costs one step.
    undo: function () {
      return step(undoStack, redoStack, "there is nothing to undo");
    },

    redo: function () {
      return step(redoStack, undoStack, "there is nothing to redo");
    },

    // The one write that may change the extent: the owner sets both ends
    // together. Nothing grows or recomputes the range on its own, so a stored
    // file keeps exactly the period it was saved with.
    // The plan's step, beside the period: one write that changes only it, so a
    // setting change never re-snaps or rewrites any stored Availability or
    // Share.
    setStep: function (input) {
      assertPlain(input, "plan settings");
      rejectUnknown(input, ["step"], "plan settings");
      return commit((next) => {
        next.step = requirePercent(input.step, "plan.step");
        return { step: next.step };
      });
    },

    // The plan's Currency: plan data beside the step, changed on its own, with
    // no conversion of any stored rate.
    setCurrency: function (input) {
      assertPlain(input, "currency settings");
      rejectUnknown(input, ["currency"], "currency settings");
      const refusal = currencyRefusal(input.currency);
      if (refusal) throw new ValidationError(refusal);
      return commit((next) => {
        next.currency = normalizeCurrency(input.currency);
        return { currency: next.currency };
      });
    },

    setRange: function (input) {
      assertPlain(input, "range");
      rejectUnknown(input, ["start", "end"], "range");
      return commit((next) => {
        const refusal = rangeSettingRefusal(input.start, input.end);
        if (refusal) throw new ValidationError(refusal);
        next.range = { start: input.start, end: input.end };
        return { start: input.start, end: input.end };
      });
    },

    // Sprints are plan data beside the period: one write that sets the cadence
    // and the per-sprint adjustments together, or clears them when the cadence
    // is null. It is one undo step and one atomic save, like any other change.
    setSprints: function (input) {
      assertPlain(input, "sprints");
      rejectUnknown(input, ["cadence", "sprints"], "sprints");
      return commit((next) => {
        if (Object.prototype.hasOwnProperty.call(input, "cadence")) {
          if (input.cadence === null) delete next.cadence;
          else next.cadence = structuredClone(input.cadence);
        }
        if (Object.prototype.hasOwnProperty.call(input, "sprints")) {
          if (input.sprints === null) delete next.sprints;
          else next.sprints = structuredClone(input.sprints);
        }
        return { cadence: next.cadence, sprints: next.sprints };
      });
    },

    // Holidays are plan data beside the period: one write that sets the whole
    // list of Locations with their dates, or clears it when the list is null.
    // It is one undo step and one atomic save, like any other change.
    setHolidays: function (input) {
      assertPlain(input, "holidays");
      rejectUnknown(input, ["holidays"], "holidays");
      return commit((next) => {
        if (input.holidays === null) delete next.holidays;
        else next.holidays = structuredClone(input.holidays);
        return { holidays: next.holidays };
      });
    },

    // Typed tags' colours are plan data beside the period: one write that sets
    // the colour-by-key choices and the value colours together, or clears them
    // when the mapping is null. It is one undo step and one atomic save.
    setTagColours: function (input) {
      assertPlain(input, "tag colours");
      rejectUnknown(input, ["tagColours"], "tag colours");
      return commit((next) => {
        if (input.tagColours === null) {
          delete next.tagColours;
        } else {
          next.tagColours = structuredClone(input.tagColours);
          if (isEmptyTagColours(next.tagColours)) delete next.tagColours;
        }
        return { tagColours: next.tagColours };
      });
    },

    // The report's tag choice is plan data beside the period, and the first
    // thing the report itself writes: one write that replaces the tags a tag
    // view does not list, or clears the choice when that list is null or empty.
    // It is one undo step and one atomic save, like any other change.
    setTagSplit: function (input) {
      assertPlain(input, "tag split");
      rejectUnknown(input, ["tagSplit"], "tag split");
      return commit((next) => {
        if (input.tagSplit === null) {
          delete next.tagSplit;
        } else {
          next.tagSplit = structuredClone(input.tagSplit);
          if (isEmptyTagSplit(next.tagSplit)) delete next.tagSplit;
        }
        return { tagSplit: next.tagSplit };
      });
    },

    /*
     * The one write a sync is. A run compares every linked work item with its
     * shared baseline and then applies what it agreed in one commit: the title
     * that arrived from ADO onto the group's records, any move's Project, and
     * every shared baseline rewritten to its title at the revision the item is
     * at. Done as one commit, the validation, the atomic write and the
     * changed-underneath guard cover the whole run, the run is one Undo step
     * back, and an item whose write ADO refused is simply absent from the list -
     * its records and baseline stay exactly as PACT found them.
     *
     * Each update names one record and the fields that changed; each baseline
     * entry names one work item and carries its whole shared baseline, because
     * a baseline is one record of an agreement rather than a patch of it.
     *
     * `at` is the instant the whole plan last synced, and it is optional: only a
     * run that compared every link records it, because it is a claim about every
     * link. A run restricted to one item omits it, and the plan's instant then
     * stays exactly where the last full run left it.
     */
    applyAdoSync: function (input) {
      assertPlain(input, "sync");
      rejectUnknown(input, ["updates", "baselines", "at"], "sync");
      if (input.at !== undefined && !isInstantText(input.at)) {
        throw new ValidationError("sync.at must be an ISO 8601 instant, such as 2026-01-05T09:30:00.000Z");
      }
      return commit((next) => {
        (Array.isArray(input.updates) ? input.updates : []).forEach((update) => {
          assertPlain(update, "sync update");
          rejectUnknown(update, ["record", "id", "fields", "link"], "sync update");
          if (update.record === "project") {
            const project = findProject(next, update.id);
            const merged = normalizeProject(Object.assign({}, project, update.fields || {},
              update.link === undefined ? {} : { link: update.link }));
            Object.assign(project, merged, { id: project.id });
            return;
          }
          if (update.record !== "assignment") {
            throw new ValidationError("sync update.record must be \"assignment\" or \"project\"");
          }
          const assignment = findAssignment(next, update.id);
          const merged = normalizeAssignment(
            Object.assign({}, assignment, update.fields || {},
              update.link === undefined ? {} : { link: update.link }),
            next
          );
          Object.assign(assignment, merged, { id: assignment.id });
        });
        (Array.isArray(input.baselines) ? input.baselines : []).forEach((entry) => {
          assertPlain(entry, "sync baseline");
          rejectUnknown(entry, ["workItemId", "baseline"], "sync baseline");
          const id = Number(entry.workItemId);
          if (!Number.isInteger(id) || id <= 0) {
            throw new ValidationError("sync baseline.workItemId must be a work item id");
          }
          const refusals = baselineRefusals(entry.baseline);
          if (refusals.length) throw new ValidationError(refusals.join("; "));
          if (!next.adoBaselines || typeof next.adoBaselines !== "object" || Array.isArray(next.adoBaselines)) {
            next.adoBaselines = {};
          }
          next.adoBaselines[String(id)] = normalizeBaseline(entry.baseline);
        });
        if (input.at !== undefined) next.adoSync = { at: input.at };
        assertLiveLinkGroups(next);
        pruneAdoBaselines(next);
        return {
          at: (next.adoSync && next.adoSync.at) || "",
          records: (input.updates || []).length,
          baselines: (input.baselines || []).length
        };
      });
    },

    // The Azure DevOps mapping is plan data beside the period: one write that
    // sets the address pair and the three type slots, or clears the mapping
    // when it is null. It is one undo step and one atomic save, like any other
    // change. The credential-shaped keys are refused by validatePlan, so a
    // shared plan cannot carry a secret.
    setAdo: function (input) {
      assertPlain(input, "ado");
      rejectUnknown(input, ["ado"], "ado");
      return commit((next) => {
        if (input.ado === null) {
          delete next.ado;
        } else {
          const refusals = adoRefusals(input.ado);
          if (refusals.length) throw new ValidationError(refusals.join("; "));
          next.ado = normalizeAdo(input.ado);
        }
        return { ado: next.ado };
      });
    },

    createPerson: function (input) {
      rejectUnknown(input, ["id", "name", "location", "availability", "dailyRate", "tags", "note", "email"], "person");
      return commit((next) => {
        const person = normalizePerson(input);
        if (!person.id) person.id = uniqueId("person", next.people);
        if (next.people.some((p) => p.id === person.id)) throw new ValidationError("person.id already exists");
        if (!person.archived) refuseDuplicateEmail(next.people, person.id, person.email);
        next.people.push(person);
        return person;
      });
    },

    updatePerson: function (id, patch) {
      rejectUnknown(patch, ["name", "location", "availability", "dailyRate", "tags", "note", "email", "archived"], "person");
      return commit((next) => {
        const person = findPerson(next, id);
        const wasArchived = person.archived === true;
        const previousEmail = typeof person.email === "string" ? person.email.trim().toLowerCase() : "";
        const merged = normalizePerson(Object.assign({}, person, patch));
        delete person.dailyRate;
        delete person.email;
        Object.assign(person, merged, { id: person.id });
        // A live Person's email is what ADO matching uses and it must identify
        // one Person. A legacy plan may already hold duplicates, so an edit that
        // leaves the email alone is allowed; setting or restoring a duplicate
        // is refused.
        const nextEmail = typeof person.email === "string" ? person.email.trim().toLowerCase() : "";
        if (!person.archived && (nextEmail !== previousEmail || wasArchived)) {
          refuseDuplicateEmail(next.people, person.id, person.email);
        }
        return person;
      });
    },

    archivePerson: function (id) {
      return commit((next) => {
        const person = findPerson(next, id);
        person.archived = true;
        return { archived: id };
      });
    },

    // Destroying a Person removes them and every Assignment that referenced
    // them - archived ones included - in one write. The count is returned so
    // the confirmation and the result name the same number.
    destroyPerson: function (id) {
      return commit((next) => {
        findPerson(next, id);
        const removed = next.assignments.filter((a) => a.personId === id);
        next.assignments = next.assignments.filter((a) => a.personId !== id);
        next.people = next.people.filter((p) => p.id !== id);
        pruneAdoBaselines(next);
        return { deleted: id, assignments: removed.length };
      });
    },

    createProject: function (input) {
      rejectUnknown(input, ["id", "name", "colour", "notes", "tags", "absence", "link", "baseline"], "project");
      return commit((next) => {
        // A new Project with no colour named takes the least-used slot among
        // the plan's Projects, so neighbours are least likely to share a fill.
        const named = input.colour === undefined
          ? Object.assign({}, input, { colour: leastUsedSlot(next.projects) })
          : input;
        const project = normalizeProject(named);
        if (!project.id) project.id = uniqueId("project", next.projects);
        if (next.projects.some((p) => p.id === project.id)) throw new ValidationError("project.id already exists");
        next.projects.push(project);
        putBaseline(next, project.link && project.link.workItemId, baselineEntryFor(input.link, input.baseline));
        assertLiveLinkGroups(next);
        return project;
      });
    },

    updateProject: function (id, patch) {
      rejectUnknown(patch, ["name", "colour", "notes", "tags", "absence", "archived", "link", "baseline"], "project");
      return commit((next) => {
        const project = findProject(next, id);
        const merged = normalizeProject(Object.assign({}, project, patch));
        Object.assign(project, merged, { id: project.id });
        putBaseline(next, project.link && project.link.workItemId, baselineEntryFor(patch.link, patch.baseline));
        assertLiveLinkGroups(next);
        pruneAdoBaselines(next);
        return project;
      });
    },

    archiveProject: function (id) {
      return commit((next) => {
        const project = findProject(next, id);
        project.archived = true;
        return { archived: id };
      });
    },

    destroyProject: function (id) {
      return commit((next) => {
        findProject(next, id);
        const removed = next.assignments.filter((a) => a.projectId === id);
        next.assignments = next.assignments.filter((a) => a.projectId !== id);
        next.projects = next.projects.filter((p) => p.id !== id);
        pruneAdoBaselines(next);
        return { deleted: id, assignments: removed.length };
      });
    },

    /*
     * The two writes a project-level import is: a Project created with its link,
     * or the link stored on a Project the plan already had. Each is one commit,
     * so the validation, the atomic write and the changed-underneath guard cover
     * the Project and its link together, the whole import is one Undo step back,
     * and a refusal writes nothing at all - a Project without its link cannot
     * exist. The colour is the least-used slot, as any new Project takes it
     * when nobody names one.
     */
    importProject: function (input) {
      return commit(importProjectOf(input));
    },

    // The same import, read and validated and not written: what the Project it
    // would create holds, without the id the write would mint for it.
    previewImportProject: function (input) {
      return withoutId(rehearse(importProjectOf(input)));
    },

    linkProject: function (input) {
      return commit(linkProjectOf(input));
    },

    previewLinkProject: function (input) {
      return withoutId(rehearse(linkProjectOf(input)));
    },

    /*
     * Unlinking: the link and the baseline it holds go, and nothing else does -
     * the dates, the share, the tags, the note and both ends stay exactly as
     * they were, so an unlink undoes a connection rather than a plan. Deleting
     * the one field is the whole of the change, which is why it is one commit
     * and one Undo step back, and why a record with no link is refused rather
     * than written again unchanged.
     */
    unlinkAssignmentLink: function (id) {
      return commit((next) => {
        const result = { place: "assignment", link: unlinkOf(findAssignment(next, id), "that Assignment") };
        pruneAdoBaselines(next);
        return result;
      });
    },

    unlinkProjectLink: function (id) {
      return commit((next) => {
        const result = { place: "project", link: unlinkOf(findProject(next, id), "that Project") };
        pruneAdoBaselines(next);
        return result;
      });
    },

    /*
     * A batch unlink: every named Project and Assignment loses its link in one
     * commit, so the whole group is one Undo step back and every shared
     * baseline is pruned once after all the links are gone. Every record is
     * checked before anything is removed, so a missing or unlinked record
     * refuses the whole request and writes nothing.
     */
    unlinkLinks: function (records) {
      return commit((next) => {
        if (!Array.isArray(records) || records.length === 0) {
          throw new ValidationError("A batch unlink names at least one record: an Assignment or a Project.");
        }
        const named = [];
        const seen = new Set();
        records.forEach((entry) => {
          const raw = entry || {};
          const place = raw.place === "project"
            ? "project"
            : raw.place === "assignment" ? "assignment" : "";
          if (place === "") {
            throw new ValidationError("An unlink names what it acts on: an Assignment or a Project.");
          }
          const id = String(raw.id === undefined || raw.id === null ? "" : raw.id).trim();
          const key = place + ":" + id;
          if (seen.has(key)) return;
          seen.add(key);
          const what = place === "project" ? "Project" : "Assignment";
          const list = place === "project" ? next.projects : next.assignments;
          const record = (list || []).filter((candidate) => candidate && candidate.id === id)[0];
          if (!record) throw new ValidationError("The plan has no " + what + " '" + id + "'.");
          named.push({ place, id, record, what });
        });
        named.forEach((entry) => {
          if (!entry.record.link) {
            throw new ValidationError(entry.what + " '" + entry.id +
              "' has no Azure DevOps work item behind it, so there is nothing to unlink");
          }
        });
        const results = named.map((entry) => ({
          place: entry.place,
          id: entry.id,
          link: unlinkOf(entry.record, "that " + entry.what)
        }));
        pruneAdoBaselines(next);
        return results;
      });
    },

    createAssignment: function (input) {
      return commit((next) => {
        const assignment = createAssignmentIn(next, input);
        assertLiveLinkGroups(next);
        return assignment;
      });
    },

    updateAssignment: function (id, patch) {
      return commit((next) => {
        const assignment = updateAssignmentIn(next, id, patch);
        assertLiveLinkGroups(next);
        pruneAdoBaselines(next);
        return assignment;
      });
    },

    archiveAssignment: function (id) {
      return commit((next) => {
        const assignment = findAssignment(next, id);
        assignment.archived = true;
        return { archived: id };
      });
    },

    // Destroying an Assignment removes only itself; the Person and Project it
    // named are untouched.
    destroyAssignment: function (id) {
      return commit((next) => {
        findAssignment(next, id);
        next.assignments = next.assignments.filter((a) => a.id !== id);
        pruneAdoBaselines(next);
        return { deleted: id, assignments: 1 };
      });
    },

    /*
     * The one write a group move, bulk Delete or group paste is: every update,
     * destroy and create in the request lands in one commit, so the validation,
     * the atomic write and the changed-underneath guard cover the whole group
     * and the group is one Undo step back. Any invalid entry refuses the whole
     * request and writes nothing at all, so a group can never move or vanish
     * partly. The reply carries the created Assignments (each with the id the
     * write minted) and the counts the store actually applied.
     */
    applyAssignments: function (input) {
      assertPlain(input, "assignments batch");
      rejectUnknown(input, ["updates", "create", "destroy"], "assignments batch");
      const updates = input.updates === undefined ? [] : input.updates;
      const creates = input.create === undefined ? [] : input.create;
      const destroys = input.destroy === undefined ? [] : input.destroy;
      if (!Array.isArray(updates) || !Array.isArray(creates) || !Array.isArray(destroys)) {
        throw new ValidationError("assignments batch updates, create and destroy must be arrays");
      }
      if (updates.length + creates.length + destroys.length === 0) {
        throw new ValidationError("assignments batch names at least one change: an update, a create or a destroy");
      }
      return commit((next) => {
        let updated = 0;
        updates.forEach((entry) => {
          assertPlain(entry, "assignments batch update");
          rejectUnknown(entry, ["id", "patch"], "assignments batch update");
          if (typeof entry.id !== "string" || entry.id === "") {
            throw new ValidationError("assignments batch update.id must be a non-empty string");
          }
          updateAssignmentIn(next, entry.id, entry.patch);
          updated += 1;
        });
        const destroyedIds = [];
        destroys.forEach((id) => {
          if (typeof id !== "string" || id === "") {
            throw new ValidationError("assignments batch destroy must name an Assignment id");
          }
          findAssignment(next, id);
          if (destroyedIds.indexOf(id) !== -1) {
            throw new ValidationError("assignments batch destroy names '" + id + "' twice");
          }
          destroyedIds.push(id);
        });
        if (destroyedIds.length > 0) {
          next.assignments = next.assignments.filter((a) => destroyedIds.indexOf(a.id) === -1);
        }
        const created = [];
        creates.forEach((payload) => {
          assertPlain(payload, "assignment");
          created.push(createAssignmentIn(next, payload));
        });
        assertLiveLinkGroups(next);
        pruneAdoBaselines(next);
        return { updated: updated, destroyed: destroyedIds.length, created: created };
      });
    },

    /*
     * The one write an import is: the Assignment, its thin link and its shared
     * baseline land in one commit, so the whole import is one Undo step back and
     * a refusal writes nothing at all - a half-import cannot exist. The import
     * places work on a Person already on the plan; it never creates one.
     */
    importAssignment: function (input) {
      return commit(importAssignmentOf(input));
    },

    // The same import, read and validated and not written: the Assignment it
    // would place, without the id the write would mint for it.
    previewImportAssignment: function (input) {
      return { assignment: withoutId(rehearse(importAssignmentOf(input)).assignment) };
    },

    // A Milestone is one dated point in the plan. Creating, editing and
    // deleting one is each one undo step and one atomic save, like every other
    // write. The collection is absent until it is used, and deleting the last
    // Milestone drops it again, so a plan that never had milestones keeps none.
    // An unknown related Project id is stored as given rather than refused, so
    // a delete never invalidates a Milestone.
    createMilestone: function (input) {
      rejectUnknown(input, ["id", "name", "date", "colour", "tags", "notes", "projectIds"], "milestone");
      return commit((next) => {
        next.milestones = next.milestones || [];
        // A new Milestone with no colour named takes the least-used slot among
        // the plan's Milestones, as a new Project does among the Projects.
        const named = input.colour === undefined
          ? Object.assign({}, input, { colour: leastUsedSlot(next.milestones) })
          : input;
        const milestone = normalizeMilestone(named);
        if (!milestone.id) milestone.id = uniqueId("milestone", next.milestones);
        if (next.milestones.some((m) => m.id === milestone.id)) {
          throw new ValidationError("milestone.id already exists");
        }
        next.milestones.push(milestone);
        return milestone;
      });
    },

    updateMilestone: function (id, patch) {
      rejectUnknown(patch, ["name", "date", "colour", "tags", "notes", "projectIds"], "milestone");
      return commit((next) => {
        const milestone = findMilestone(next, id);
        const merged = normalizeMilestone(Object.assign({}, milestone, patch));
        Object.assign(milestone, merged, { id: milestone.id });
        return milestone;
      });
    },

    destroyMilestone: function (id) {
      return commit((next) => {
        findMilestone(next, id);
        next.milestones = next.milestones.filter((m) => m.id !== id);
        if (next.milestones.length === 0) delete next.milestones;
        return { deleted: id };
      });
    }
  };
}
