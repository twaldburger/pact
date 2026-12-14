/*
 * PACT Filter: the rule that hides what does not match, the rule that aims a
 * typed term at one field, and the suggestions that teach the plan's own
 * vocabulary.
 *
 * A plain ES module importing only the working-day rule, so the browser
 * (public/app.js) and `node --test` load exactly the same source. The filter
 * is session-only: it is never sent to the server and never written to the
 * plan.
 *
 * Hiding is decided per thing - a Person, a Project or an Assignment matches
 * the typed text anywhere in its own fields - and then propagated, because a
 * match carries what belongs to it: a matching Project brings all of its
 * Assignments, a matching Person all of their work, and a matching Assignment
 * its Person's row and its Project. Milestones are the fourth thing a term can
 * reach, by name, tag and note, and a term about them narrows the Milestones
 * alone: they are annotations over the rows, and the visibility rule still
 * decides which of them are drawn. The whole plan is never changed; the
 * caller keeps it for the row-header figures, which describe the Person rather
 * than the query.
 *
 * A query is either plain text - searched through the "Look in" scope as
 * before - or a single `field: value` term, which names one field and ignores
 * the scope. Text before a colon that names no field is plain text, so the
 * plan's own typed vocabulary can be typed as typed. There is one owner for
 * that rule: parseFilterTerm, below, is what both the filter and the
 * suggestions read.
 */
import { absenceProjectIds, absencesFor, isWorkingDay } from "./workdays.mjs";
import { tagIdentity, tagReading } from "./tags.mjs";

export const FILTER_SCOPES = ["people", "projects", "assignments"];

// How many suggestions the dropdown is willing to draw at once.
export const SUGGESTION_LIMIT = 8;

export function defaultScopes() {
  return { people: true, projects: true, assignments: true };
}

export function scopeCount(scopes) {
  const s = scopes || {};
  return FILTER_SCOPES.filter(function (key) { return !!s[key]; }).length;
}

// The control's full statement of what is being looked in, for its accessible
// label: "all 3", "2 of 3" or "none". It never implies that a switched-off
// area cannot appear, because propagation may still carry it.
export function scopeSummary(scopes) {
  const n = scopeCount(scopes);
  if (n === FILTER_SCOPES.length) return "all " + FILTER_SCOPES.length;
  if (n === 0) return "none";
  return n + " of " + FILTER_SCOPES.length;
}

// The control's short, visible statement of the areas being looked in: "in 3
// areas", "in 1 area" or "in no areas". The fuller selection, and the note
// that a typed term sets the scope aside, stay on the accessible label.
export function scopeLabel(scopes) {
  const n = scopeCount(scopes);
  if (n === 0) return "in no areas";
  if (n === 1) return "in 1 area";
  return "in " + n + " areas";
}

// The areas named in the empty state, in the order they are switched on.
export function searchedAreas(scopes) {
  const names = FILTER_SCOPES.filter(function (key) { return (scopes || {})[key]; });
  if (names.length === 0) return "no areas";
  if (names.length === 1) return names[0];
  if (names.length === 2) return names[0] + " or " + names[1];
  return names.slice(0, -1).join(", ") + " or " + names[names.length - 1];
}

/*
 * The fields a typed term can name, and the words that name them. A prefix is
 * matched case-insensitively and trimmed, and both the singular and the plural
 * work. The bare `tag:`/`tags:` means all three tag kinds, `note:`/`notes:` both
 * person and assignment notes, and `name:`/`names:` every name of the three row
 * kinds, an Assignment's own included; everything else points at exactly one
 * field. An Assignment's own name is reached by `assignment name:` and by a
 * plain term, like any other field of its own. The milestone fields are named
 * only by their own prefixes: a Milestone's tags are a fourth, separate
 * vocabulary, so a bare `tag:` never reaches them.
 */
export const FILTER_FIELDS = [
  "person.name",
  "person.location",
  "person.tags",
  "person.note",
  "project.name",
  "project.notes",
  "project.tags",
  "assignment.name",
  "assignment.tags",
  "assignment.note",
  "milestone.name",
  "milestone.tags",
  "milestone.notes"
];

// What each field is called where the interface has to name it.
export const FIELD_LABELS = {
  "person.name": "person names",
  "person.location": "person locations",
  "person.tags": "person tags",
  "person.note": "person notes",
  "project.name": "project names",
  "project.notes": "project notes",
  "project.tags": "project tags",
  "assignment.name": "assignment names",
  "assignment.tags": "assignment tags",
  "assignment.note": "assignment notes",
  "milestone.name": "milestone names",
  "milestone.tags": "milestone tags",
  "milestone.notes": "milestone notes"
};

// The canonical fields and the safe short aliases. Each maps to the list of
// fields it searches, so a multi-field alias reads like any other term.
const PREFIX_FIELDS = {
  "person name": ["person.name"],
  "person names": ["person.name"],
  "person": ["person.name"],
  "people": ["person.name"],
  "person location": ["person.location"],
  "person locations": ["person.location"],
  "location": ["person.location"],
  "locations": ["person.location"],
  "person tag": ["person.tags"],
  "person tags": ["person.tags"],
  "tag": ["person.tags", "project.tags", "assignment.tags"],
  "tags": ["person.tags", "project.tags", "assignment.tags"],
  "person note": ["person.note"],
  "person notes": ["person.note"],
  "note": ["person.note", "assignment.note"],
  "notes": ["person.note", "assignment.note"],
  "project name": ["project.name"],
  "project names": ["project.name"],
  "project": ["project.name"],
  "projects": ["project.name"],
  "project note": ["project.notes"],
  "project notes": ["project.notes"],
  "project tag": ["project.tags"],
  "project tags": ["project.tags"],
  "assignment name": ["assignment.name"],
  "assignment names": ["assignment.name"],
  "assignment tag": ["assignment.tags"],
  "assignment tags": ["assignment.tags"],
  "assignment note": ["assignment.note"],
  "assignment notes": ["assignment.note"],
  "milestone name": ["milestone.name"],
  "milestone names": ["milestone.name"],
  "milestone": ["milestone.name"],
  "milestones": ["milestone.name"],
  "milestone tag": ["milestone.tags"],
  "milestone tags": ["milestone.tags"],
  "milestone note": ["milestone.notes"],
  "milestone notes": ["milestone.notes"],
  "name": ["person.name", "project.name", "assignment.name"],
  "names": ["person.name", "project.name", "assignment.name"]
};

// The prefixes the dropdown teaches, one row each, with the field it points
// at and the words for it. This is a readable subset of PREFIX_FIELDS.
const TEACHING_PREFIXES = [
  { name: "person name", label: "person names", fields: ["person.name"] },
  { name: "people", label: "people by name", fields: ["person.name"] },
  { name: "person location", label: "person locations", fields: ["person.location"] },
  { name: "person tag", label: "person tags", fields: ["person.tags"] },
  { name: "person note", label: "person notes", fields: ["person.note"] },
  { name: "project", label: "projects by name", fields: ["project.name"] },
  { name: "project note", label: "project notes", fields: ["project.notes"] },
  { name: "project tag", label: "project tags", fields: ["project.tags"] },
  { name: "assignment name", label: "assignment names", fields: ["assignment.name"] },
  { name: "assignment tag", label: "assignment tags", fields: ["assignment.tags"] },
  { name: "assignment note", label: "assignment notes", fields: ["assignment.note"] },
  { name: "milestone", label: "milestones by name", fields: ["milestone.name"] },
  { name: "milestone tag", label: "milestone tags", fields: ["milestone.tags"] },
  { name: "milestone note", label: "milestone notes", fields: ["milestone.notes"] },
  { name: "name", label: "people, projects and assignments by name", fields: ["person.name", "project.name", "assignment.name"] },
  { name: "tag", label: "person, project and assignment tags", fields: ["person.tags", "project.tags", "assignment.tags"] },
  { name: "note", label: "person and assignment notes", fields: ["person.note", "assignment.note"] }
];

// The term a plain suggestion inserts: the single-field prefix that aims the
// typed term at the field the suggestion came from, so choosing the row
// applies exactly what its count describes. Multi-field aliases are left out;
// a plain candidate always belongs to one field.
const FIELD_PREFIXES = {};
TEACHING_PREFIXES.forEach(function (item) {
  if (item.fields.length === 1 && !FIELD_PREFIXES[item.fields[0]]) {
    FIELD_PREFIXES[item.fields[0]] = item.name;
  }
});

function lower(value) {
  return String(value == null ? "" : value).toLowerCase();
}

export function fieldLabel(fields) {
  const labels = (fields || []).map(function (field) { return FIELD_LABELS[field]; }).filter(Boolean);
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0];
  return labels.slice(0, -1).join(", ") + " or " + labels[labels.length - 1];
}

/*
 * The parse rule, and the only place a query is read. Splitting is done once,
 * here:
 *
 * - No colon, or text before the colon that is not letters-and-spaces, or a
 *   colon with nothing after it: plain text.
 * - Letters-and-spaces before the colon, a value after it, and a prefix in the
 *   table: a field term, carrying its field ids and the trimmed value.
 * - Letters-and-spaces before the colon, a value after it, but no such prefix:
 *   plain text too, carrying the prefix it could not read as a field. A
 *   typed tag looks exactly like the Filter's own `field: value`, so
 *   `skill:De` is the query a reader naturally types; it is searched as text
 *   and finds the rows carrying `skill:DevOps`. `unknownPrefix` is what lets
 *   the empty state name the prefix when the text search leaves nothing, so a
 *   mistyped field still explains itself instead of passing silently.
 *
 * The value is everything after the first colon, spaces included, with only
 * the outer spaces stripped. The prefix is matched case-insensitively and
 * trimmed, and runs of spaces inside it collapse to one.
 */
export function parseFilterTerm(query) {
  const text = String(query == null ? "" : query);
  const trimmed = text.trim();
  const colon = text.indexOf(":");
  if (colon === -1) return { kind: "plain", text: trimmed };

  const prefix = text.slice(0, colon).trim().toLowerCase().replace(/\s+/g, " ");
  const value = text.slice(colon + 1).trim();
  // Letters and spaces only, and a value must follow the colon. A colon in
  // ordinary prose - "3:1", "ends with:" - stays plain text.
  const plausible = prefix !== "" && /^[a-z ]+$/.test(prefix);
  if (!plausible || value === "") return { kind: "plain", text: trimmed };

  const fields = PREFIX_FIELDS[prefix];
  if (!fields) return { kind: "plain", text: trimmed, unknownPrefix: prefix };
  return { kind: "field", fields: fields.slice(), value: value, prefix: prefix };
}

// The hint for an unrecognised prefix: it names the offending word and the
// fields the Filter does know. It is a possibility, not a verdict, because the
// term was still searched as text: it is shown only when that search found
// nothing, and a working typed-tag search never sees it.
export function unknownFieldHint(prefix) {
  return '"' + String(prefix == null ? "" : prefix) + ':" is not a field the Filter knows - if you meant a field, try ' +
    "person, people, person tag, person note, person location, project, " +
    "project note, project tag, assignment name, assignment tag, assignment note, milestone, " +
    "milestone tag, milestone note, name, tag or note.";
}

// The whole query: a case-insensitive substring anywhere in the text. `rea`
// finds React, and whole words are never required.
export function matchesQuery(text, query) {
  const q = lower(query).trim();
  if (q === "") return true;
  return lower(text).indexOf(q) !== -1;
}

function won(text, q) {
  return lower(text).indexOf(lower(q)) !== -1;
}

/*
 * The one tag rule, serving all four tag fields, so a value is read the same
 * way whichever of them it reaches. A value that carries a colon is a typed
 * tag and matches by prefix, case-insensitively and trimmed: `skill:D` finds
 * `skill:DevOps` and `skill:Data`, and `person tag: skill:DevOps` finds
 * `skill:DevOps-2` beside `skill:DevOps` - while still sparing a bare `DevOps`,
 * which is what a colon asks for. Prefix rather than equality is what lets a
 * reader narrow a typed vocabulary one character at a time. A value without a
 * colon keeps the loose substring rule, so `devops` still reaches `DevOps`,
 * `skill:DevOps` and `skill:DevOps-2`. The signal is the colon alone: the
 * Filter cannot know a plan's tag kinds at match time, so it never asks
 * whether the text before the colon names one.
 */
function someTag(tags, q) {
  const wanted = lower(q).trim();
  const typed = wanted.indexOf(":") !== -1;
  if (!typed) {
    return (tags || []).some(function (tag) {
      return lower(tag).trim().indexOf(wanted) !== -1;
    });
  }
  const asked = tagReading(wanted);
  return (tags || []).some(function (tag) {
    const reading = tagReading(tag);
    // A term carrying a weight names that tag at that weight exactly, so
    // `api:Lunar:50` finds only the records carrying it. Without one the term
    // keeps the loose prefix the Filter has always offered, read against the
    // tag's identity rather than its stored text: `api:Lunar` finds every
    // weight of it and `api:Lu` still narrows.
    if (asked.weight !== null) {
      return reading.identity.trim().toLowerCase() === asked.identity.trim().toLowerCase() &&
        reading.weight === asked.weight;
    }
    return reading.identity.trim().toLowerCase().indexOf(wanted) === 0;
  });
}

// One place each field is read from, so matching and suggesting cannot drift
// apart. Every matcher takes the thing and the already-lowered value.
const FIELD_MATCHES = {
  "person.name": function (item, q) { return won(item.name, q); },
  "person.location": function (item, q) { return won(item.location, q); },
  "person.tags": function (item, q) { return someTag(item.tags, q); },
  "person.note": function (item, q) { return won(item.note, q); },
  "project.name": function (item, q) { return won(item.name, q); },
  "project.notes": function (item, q) { return won(item.notes, q); },
  "project.tags": function (item, q) { return someTag(item.tags, q); },
  "assignment.name": function (item, q) { return won(item.name, q); },
  "assignment.tags": function (item, q) { return someTag(item.tags, q); },
  "assignment.note": function (item, q) { return won(item.note, q); },
  "milestone.name": function (item, q) { return won(item.name, q); },
  "milestone.tags": function (item, q) { return someTag(item.tags, q); },
  "milestone.notes": function (item, q) { return won(item.notes, q); }
};

function termMatches(kind, item, fields, q) {
  return (fields || []).some(function (field) {
    return field.indexOf(kind + ".") === 0 && FIELD_MATCHES[field](item, q);
  });
}

function namesKind(fields, kind) {
  return (fields || []).some(function (field) { return field.indexOf(kind + ".") === 0; });
}

// Whether the term names a field outside the Milestones, so it speaks about the
// rows as well as - or instead of - them.
function namesRowField(fields) {
  return (fields || []).some(function (field) { return field.indexOf("milestone.") !== 0; });
}

function personMatches(person, q) {
  if (won(person.name, q)) return true;
  if (won(person.location, q)) return true;
  if (someTag(person.tags, q)) return true;
  return won(person.note, q);
}

function projectMatches(project, q) {
  return won(project.name, q) || won(project.notes, q) || someTag(project.tags, q);
}

function assignmentMatches(assignment, q) {
  if (won(assignment.name, q)) return true;
  if (someTag(assignment.tags, q)) return true;
  return won(assignment.note, q);
}

/*
 * The plan as the filter leaves it: the People rows, Projects in the Stack and
 * Assignments on the Timeline that survive, in their original order, and the
 * Milestones the term leaves. The input plan is never touched. An empty query
 * means no filter at all.
 *
 * A field term ignores the scope and is matched only against the field or
 * fields it names. Propagation is the same for every kind of match.
 *
 * Milestones are narrowed only by a term that names a milestone field: they
 * are annotations over the rows, so a term about them says nothing about which
 * People or Projects to hide. A term naming only milestone fields therefore
 * leaves the rows whole - with milestones switched off, hiding the rows would
 * leave an empty grid and nothing drawn to explain it. Every other term leaves
 * the Milestones alone, for the visibility rule to decide (a Milestone is drawn
 * while the toggle is on and, when it relates to Projects, while one of them is
 * in view), so matching a Milestone never forces it into view.
 */
export function filterPlan(plan, query, scopes) {
  const people = (plan && plan.people) || [];
  const projects = (plan && plan.projects) || [];
  const assignments = (plan && plan.assignments) || [];
  const milestones = (plan && plan.milestones) || [];
  const s = scopes || defaultScopes();
  const term = parseFilterTerm(query);

  const matchedPeople = new Set();
  const matchedProjects = new Set();
  const matchedAssignments = new Set();
  const matchedMilestones = new Set();
  // Whether the term speaks about the rows at all, and whether it speaks about
  // Milestones. A term naming only milestone fields narrows the Milestones and
  // leaves the rows whole; any other term does the opposite.
  let narrowsRows = true;
  let narrowsMilestones = false;

  if (term.kind === "plain") {
    const q = lower(term.text);
    if (q === "") {
      return {
        people: people.slice(),
        projects: projects.slice(),
        assignments: assignments.slice(),
        milestones: milestones.slice()
      };
    }
    if (s.people) {
      people.forEach(function (person) {
        if (personMatches(person, q)) matchedPeople.add(person.id);
      });
    }
    if (s.projects) {
      projects.forEach(function (project) {
        if (projectMatches(project, q)) matchedProjects.add(project.id);
      });
    }
    if (s.assignments) {
      assignments.forEach(function (assignment) {
        if (assignmentMatches(assignment, q)) matchedAssignments.add(assignment.id);
      });
    }
  } else {
    narrowsMilestones = namesKind(term.fields, "milestone");
    narrowsRows = namesRowField(term.fields);
    const q = lower(term.value);
    if (narrowsRows) {
      people.forEach(function (person) {
        if (termMatches("person", person, term.fields, q)) matchedPeople.add(person.id);
      });
      projects.forEach(function (project) {
        if (termMatches("project", project, term.fields, q)) matchedProjects.add(project.id);
      });
      assignments.forEach(function (assignment) {
        if (termMatches("assignment", assignment, term.fields, q)) matchedAssignments.add(assignment.id);
      });
    }
    if (narrowsMilestones) {
      milestones.forEach(function (milestone) {
        if (termMatches("milestone", milestone, term.fields, q)) matchedMilestones.add(milestone.id);
      });
    }
  }

  const shownMilestones = narrowsMilestones
    ? milestones.filter(function (m) { return matchedMilestones.has(m.id); })
    : milestones.slice();

  if (!narrowsRows) {
    return {
      people: people.slice(),
      projects: projects.slice(),
      assignments: assignments.slice(),
      milestones: shownMilestones
    };
  }

  // What each match carries. A Person or Project match reaches every
  // Assignment that belongs to it; an Assignment match reaches only itself.
  const shownAssignments = new Set();
  assignments.forEach(function (assignment) {
    if (matchedPeople.has(assignment.personId) ||
        matchedProjects.has(assignment.projectId) ||
        matchedAssignments.has(assignment.id)) {
      shownAssignments.add(assignment.id);
    }
  });

  // Every Assignment that survives has to have a row and a Stack entry, so it
  // brings its Person and its Project with it.
  const shownPeople = new Set(matchedPeople);
  const shownProjects = new Set(matchedProjects);
  assignments.forEach(function (assignment) {
    if (!shownAssignments.has(assignment.id)) return;
    shownPeople.add(assignment.personId);
    shownProjects.add(assignment.projectId);
  });

  return {
    people: people.filter(function (p) { return shownPeople.has(p.id); }),
    projects: projects.filter(function (p) { return shownProjects.has(p.id); }),
    assignments: assignments.filter(function (a) { return shownAssignments.has(a.id); }),
    milestones: shownMilestones
  };
}

export function filterIsEmpty(view) {
  return view.people.length === 0 && view.projects.length === 0 && view.assignments.length === 0;
}

/*
 * A Person's assigned share on one day, read from the whole plan. The
 * row-header figure is the Person's own load and must never be narrowed by the
 * filter, so this is handed the unfiltered plan. A day that is not a working
 * day for the Person - a weekend, a holiday or a full absence - carries no load
 * at all, and an absence never counts as work: its share is not added to the
 * figure. Dates are ISO strings, so the comparison is exact and needs no
 * parsing.
 */
export function personAssignedShare(plan, personId, dateISO) {
  const person = ((plan && plan.people) || []).find(function (p) { return p.id === personId; });
  const absences = absencesFor(plan, personId);
  if (!isWorkingDay(dateISO, person ? person.location : "", plan && plan.holidays, absences)) return 0;
  const absenceIds = absenceProjectIds(plan);
  let total = 0;
  ((plan && plan.assignments) || []).forEach(function (assignment) {
    if (assignment.personId !== personId) return;
    if (absenceIds.has(assignment.projectId)) return;
    if (assignment.start <= dateISO && assignment.end >= dateISO) total += assignment.share / 100;
  });
  return total;
}

const SOURCE_PROJECT = "Project";
const SOURCE_PERSON = "Person";
const SOURCE_ASSIGNMENT_TAG = "Assignment tag";
const SOURCE_PERSON_TAG = "Person tag";
const SOURCE_PROJECT_TAG = "Project tag";
const SOURCE_PROJECT_NOTE = "Project note";
const SOURCE_ASSIGNMENT_NAME = "Assignment name";
const SOURCE_ASSIGNMENT_NOTE = "Assignment note";
const SOURCE_PERSON_NOTE = "Person note";
const SOURCE_PERSON_LOCATION = "Person location";
const SOURCE_MILESTONE = "Milestone";
const SOURCE_MILESTONE_TAG = "Milestone tag";
const SOURCE_MILESTONE_NOTE = "Milestone note";
const SOURCE_FIELD = "Field";
// The first row's source: the broad search itself, named. It is not a field, so
// it gets its own name rather than one of the vocabulary sources above.
const SOURCE_EVERYWHERE = "Search everywhere";

export function countLabel(count, unit) {
  const n = Number(count) || 0;
  if (unit === "person") return n + (n === 1 ? " person" : " people");
  if (unit === "project") return n + (n === 1 ? " project" : " projects");
  if (unit === "milestone") return n + (n === 1 ? " milestone" : " milestones");
  if (unit === "match") return n + (n === 1 ? " match" : " matches");
  return n + (n === 1 ? " assignment" : " assignments");
}

// The number of things a filtered view leaves, across all three kinds. The
// broad search's row counts in this one number because selecting it leaves the
// whole view, so its count must name everything the view would draw.
export function viewResultCount(view) {
  const v = view || {};
  return ((v.people) || []).length + ((v.projects) || []).length + ((v.assignments) || []).length;
}

// Distinct tag identities of one vocabulary, first spelling winning, matched
// case-insensitively. A tag and its weighted variants are one entry: the term
// the entry offers names the identity, which already includes every record
// carrying it at any weight, so the Filter never offers a variant beside it -
// while a weighted tag stays available to whoever types it in full.
function collectTags(items) {
  const seen = new Map();
  (items || []).forEach(function (item) {
    (item.tags || []).forEach(function (tag) {
      const text = String(tag).trim();
      if (!text) return;
      const identity = tagIdentity(text);
      if (!identity) return;
      const key = identity.toLowerCase();
      if (!seen.has(key)) seen.set(key, identity);
    });
  });
  return seen;
}

// Which Filter view a suggestion's unit is read from.
const VIEW_BY_UNIT = {
  person: "people",
  project: "projects",
  assignment: "assignments",
  milestone: "milestones"
};

function addCandidate(out, seen, plan, prefix, source, value, unit) {
  const text = String(value == null ? "" : value).trim();
  if (!text) return;
  const key = source + "\u0000" + lower(text);
  if (seen.has(key)) return;
  seen.add(key);
  // The count comes from the very query selecting the row runs, read in the
  // row's unit, so a suggestion can never promise a result it does not apply.
  // A tag value is therefore counted by whatever rule the inserted term's
  // colon or lack of one puts it under.
  const insert = prefix + ": " + text;
  const view = filterPlan(plan, insert, defaultScopes());
  out.push({
    source: source,
    value: text,
    count: view[VIEW_BY_UNIT[unit]].length,
    unit: unit,
    insert: insert
  });
}

// Each field's own vocabulary, offered the way it is matched: the values that
// would satisfy the field. `q` narrows it to values containing the typed text;
// an empty `q` - a prefix with no value yet - offers the whole field. `prefix`
// is the term a candidate inserts; a plain candidate falls back to the field's
// own one-field prefix.
function collectField(plan, field, q, out, seen, prefix) {
  const people = (plan && plan.people) || [];
  const projects = (plan && plan.projects) || [];
  const assignments = (plan && plan.assignments) || [];
  const milestones = (plan && plan.milestones) || [];
  const fieldPrefix = prefix || FIELD_PREFIXES[field];

  if (field === "project.name") {
    projects.forEach(function (project) {
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_PROJECT, project.name, "assignment");
    });
  } else if (field === "project.notes") {
    projects.forEach(function (project) {
      if (!project.notes || !won(project.notes, q)) return;
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_PROJECT_NOTE, project.notes, "project");
    });
  } else if (field === "project.tags") {
    collectTags(projects).forEach(function (tag) {
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_PROJECT_TAG, tag, "project");
    });
  } else if (field === "person.name") {
    people.forEach(function (person) {
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_PERSON, person.name, "person");
    });
  } else if (field === "person.tags") {
    collectTags(people).forEach(function (tag) {
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_PERSON_TAG, tag, "person");
    });
  } else if (field === "person.location") {
    people.forEach(function (person) {
      const text = String(person.location == null ? "" : person.location).trim();
      if (!text || !won(text, q)) return;
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_PERSON_LOCATION, text, "person");
    });
  } else if (field === "person.note") {
    people.forEach(function (person) {
      if (!person.note || !won(person.note, q)) return;
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_PERSON_NOTE, person.note, "person");
    });
  } else if (field === "assignment.name") {
    assignments.forEach(function (assignment) {
      if (!assignment.name || !won(assignment.name, q)) return;
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_ASSIGNMENT_NAME, assignment.name, "assignment");
    });
  } else if (field === "assignment.tags") {
    collectTags(assignments).forEach(function (tag) {
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_ASSIGNMENT_TAG, tag, "assignment");
    });
  } else if (field === "assignment.note") {
    assignments.forEach(function (assignment) {
      if (!assignment.note || !won(assignment.note, q)) return;
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_ASSIGNMENT_NOTE, assignment.note, "assignment");
    });
  } else if (field === "milestone.name") {
    milestones.forEach(function (milestone) {
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_MILESTONE, milestone.name, "milestone");
    });
  } else if (field === "milestone.tags") {
    collectTags(milestones).forEach(function (tag) {
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_MILESTONE_TAG, tag, "milestone");
    });
  } else if (field === "milestone.notes") {
    milestones.forEach(function (milestone) {
      if (!milestone.notes || !won(milestone.notes, q)) return;
      addCandidate(out, seen, plan, fieldPrefix, SOURCE_MILESTONE_NOTE, milestone.notes, "milestone");
    });
  }
}

function orderCandidates(items, q) {
  items.forEach(function (item) {
    item.prefix = lower(item.value).indexOf(q) === 0;
    item.matchLabel = countLabel(item.count, item.unit);
  });
  items.sort(function (a, b) {
    if (a.prefix !== b.prefix) return a.prefix ? -1 : 1;
    if (a.count !== b.count) return b.count - a.count;
    return lower(a.value) < lower(b.value) ? -1 : lower(a.value) > lower(b.value) ? 1 : 0;
  });
  return items;
}

// The plain query's vocabulary, from the areas being looked in.
function scopedSuggestions(plan, q, scopes) {
  const s = scopes || defaultScopes();
  const out = [];
  const seen = new Set();
  if (s.projects) {
    collectField(plan, "project.name", q, out, seen);
    collectField(plan, "project.notes", q, out, seen);
    collectField(plan, "project.tags", q, out, seen);
  }
  if (s.people) {
    collectField(plan, "person.name", q, out, seen);
    collectField(plan, "person.location", q, out, seen);
    collectField(plan, "person.tags", q, out, seen);
    collectField(plan, "person.note", q, out, seen);
  }
  if (s.assignments) {
    collectField(plan, "assignment.name", q, out, seen);
    collectField(plan, "assignment.tags", q, out, seen);
    collectField(plan, "assignment.note", q, out, seen);
  }
  return orderCandidates(out.filter(function (item) { return won(item.value, q); }), q);
}

// The prefix-typed vocabulary: a value suggestion carries the full term, so
// choosing it fills in `field: value` rather than the value alone.
function fieldSuggestions(plan, fields, value, prefix) {
  const q = lower(value).trim();
  const out = [];
  const seen = new Set();
  (fields || []).forEach(function (field) {
    collectField(plan, field, q, out, seen, prefix);
  });
  const kept = q === "" ? out : out.filter(function (item) { return won(item.value, q); });
  kept.forEach(function (item) {
    item.kind = "value";
  });
  return orderCandidates(kept, q);
}

// The prefixes themselves, taught while a plain query is being typed. They
// match from the start of the prefix, so `p` offers the person and project
// fields and `tag` offers `tag:`.
function withTeachingPrefixes(out, q) {
  if (!/^[a-z ]*$/.test(q)) return out;
  const teaching = [];
  TEACHING_PREFIXES.forEach(function (item) {
    if (item.name.indexOf(q) !== 0) return;
    teaching.push({
      kind: "prefix",
      source: SOURCE_FIELD,
      value: item.name + ":",
      insert: item.name + ": ",
      matchLabel: item.label,
      count: 0,
      unit: "field",
      prefix: true
    });
  });
  return teaching.concat(out);
}

/*
 * The dropdown's first row for an untyped query: the broad search itself,
 * named "Search everywhere", carrying the term and counted in matches. It
 * inserts the term unchanged, so picking it leaves the broad search in place.
 * There is no such row for a typed or empty term, and none when the broad
 * search leaves nothing, because there is no broad result to name. The count
 * is read from the very query the row runs - the plain term under the current
 * scope - so it cannot promise a result the row does not draw.
 */
export function searchEverywhereSuggestion(plan, query, scopes) {
  const term = parseFilterTerm(query);
  if (term.kind !== "plain" || term.text === "") return null;
  const count = viewResultCount(filterPlan(plan, term.text, scopes || defaultScopes()));
  if (count === 0) return null;
  return {
    kind: "everywhere",
    source: SOURCE_EVERYWHERE,
    value: term.text,
    count: count,
    unit: "match",
    matchLabel: countLabel(count, "match"),
    insert: term.text
  };
}

/*
 * The plan's own vocabulary, offered while typing: project names, people's
 * names, Assignment tags, Person tags, Milestone names, tags and notes, and the
 * text in notes. Each suggestion carries the source it came from and how many
 * things it would match. A plain query draws only from the areas currently
 * looked in, so Milestones - an annotation rather than a look-in area - are
 * offered by their own prefixes alone; a typed term draws only from the field it
 * names. Alongside the vocabulary, a plain query is offered the field prefixes
 * themselves.
 */
export function filterSuggestions(plan, query, scopes) {
  const term = parseFilterTerm(query);
  if (term.kind === "field") return fieldSuggestions(plan, term.fields, term.value, term.prefix);

  const q = lower(query).trim();
  if (q === "") return [];
  // A recognised prefix with no value yet - `person tag:` - is not a term, so
  // the text still governs the scope; but the dropdown can still teach the
  // field's whole vocabulary. Anything else carrying a colon is a plain term,
  // because a prefix the Filter does not know is searched as text - so a typed
  // tag typed as typed is offered the tags it is narrowing.
  const colon = query.indexOf(":");
  if (colon !== -1) {
    const prefix = query.slice(0, colon).trim().toLowerCase().replace(/\s+/g, " ");
    const fields = PREFIX_FIELDS[prefix];
    if (fields && query.slice(colon + 1).trim() === "") {
      return fieldSuggestions(plan, fields, "", prefix);
    }
  }
  return withTeachingPrefixes(scopedSuggestions(plan, q, scopes), q);
}
