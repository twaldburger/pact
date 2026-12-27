import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  createStore,
  seedPlan,
  emptyPlan,
  defaultRange,
  validatePlan,
  atomicWrite,
  fromISO,
  toISO,
  todayISO,
  ValidationError,
  NotFoundError,
  PlanFileError
} from "../lib/plan.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("plan");

function tempFile() {
  return path.join(tempDir(), "pact.json");
}

// A day offset from today. The seeded period always holds today with room on
// both sides, so a small offset stays inside it whatever the run date is.
function day(n) {
  const d = fromISO(todayISO());
  d.setUTCDate(d.getUTCDate() + n);
  return toISO(d);
}

test("the seeded plan is valid", () => {
  assert.deepEqual(validatePlan(seedPlan()), []);
});

test("a stored period is kept exactly, on load and through other writes", () => {
  const file = tempFile();
  const store = createStore(file);
  const set = store.setRange({ start: "2026-01-01", end: "2026-12-31" });
  assert.deepEqual(set, { start: "2026-01-01", end: "2026-12-31" });
  assert.deepEqual(store.get().range, { start: "2026-01-01", end: "2026-12-31" });
  // A reload reads the stored period unchanged, and a later write leaves it
  // alone rather than recomputing it.
  assert.deepEqual(createStore(file).get().range, { start: "2026-01-01", end: "2026-12-31" });
  store.createPerson({ name: "Dana Vo", availability: 90 });
  assert.deepEqual(store.get().range, { start: "2026-01-01", end: "2026-12-31" });
});

test("the period is validated when it is set and nothing is written on refusal", () => {
  const file = tempFile();
  const store = createStore(file);
  const before = fs.readFileSync(file, "utf8");

  assert.throws(() => store.setRange({ start: "2026-05-01" }), /valid YYYY-MM-DD/);
  assert.throws(() => store.setRange({ start: "2026-13-01", end: "2026-12-31" }), /valid YYYY-MM-DD/);
  assert.throws(() => store.setRange({ start: "2026-12-31", end: "2026-05-01" }), /must not be after/);
  assert.throws(() => store.setRange({ start: "2026-01-01", end: "2026-12-31", extra: 1 }), ValidationError);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

test("the server accepts any whole percent, on or off the plan's step", () => {
  const file = tempFile();
  const store = createStore(file);
  // The step is the interface's rule, not the server's: a value the previous
  // step-by-10 code refused is now stored, so changing the step never
  // invalidates what a plan already holds.
  const person = store.createPerson({ name: "Dana Vo", availability: 55 });
  assert.equal(person.availability, 55);
  const assignment = store.createAssignment({
    projectId: "atlas", personId: person.id, start: day(0), end: day(4), share: 35
  });
  assert.equal(assignment.share, 35);
  // Both ends of the range are whole percents and are accepted.
  assert.equal(store.updatePerson(person.id, { availability: 1 }).availability, 1);
  assert.equal(store.updateAssignment(assignment.id, { share: 100 }).share, 100);
});

test("the step is stored beside the period, and absent it reads as 10", () => {
  const file = tempFile();
  const store = createStore(file);
  // The seed leaves the step out, so an existing-style plan carries none.
  assert.equal(store.get().step, undefined);
  assert.deepEqual(store.setStep({ step: 5 }), { step: 5 });
  assert.equal(store.get().step, 5);
  // It survives a reload, and changing it rewrites no stored Availability or
  // Share: a value off the new step is left exactly as it was.
  const person = store.createPerson({ name: "Dana Vo", availability: 55 });
  const reloaded = createStore(file);
  assert.equal(reloaded.get().step, 5);
  assert.equal(store.setStep({ step: 1 }).step, 1);
  assert.equal(store.get().people.find((p) => p.id === person.id).availability, 55);
  assert.equal(createStore(file).get().step, 1);
});

test("the step is validated when it is set and nothing is written on refusal", () => {
  const file = tempFile();
  const store = createStore(file);
  const before = fs.readFileSync(file, "utf8");

  assert.throws(() => store.setStep({ step: 0 }), /whole number from 1 to 100/);
  assert.throws(() => store.setStep({ step: 101 }), /whole number from 1 to 100/);
  assert.throws(() => store.setStep({ step: 5.5 }), /whole number from 1 to 100/);
  assert.throws(() => store.setStep({ step: "5" }), /whole number from 1 to 100/);
  assert.throws(() => store.setStep({ step: 5, extra: 1 }), ValidationError);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

test("work outside the period is refused and left unwritten", () => {
  const file = tempFile();
  const store = createStore(file);
  const range = store.get().range;
  const beforeStart = (+range.start.slice(0, 4) - 1) + "-01-01";
  const afterEnd = (+range.end.slice(0, 4) + 1) + "-12-31";

  assert.throws(() => store.createAssignment({
    projectId: "atlas", personId: "anna", start: beforeStart, end: beforeStart, share: 10
  }), /inside the plan's period/);

  const made = store.createAssignment({
    projectId: "atlas", personId: "anna", start: day(0), end: day(2), share: 10
  });
  const afterCreate = fs.readFileSync(file, "utf8");
  // Both a move and a resize past either edge are refused by the same rule.
  assert.throws(() => store.updateAssignment(made.id, { start: beforeStart }), /inside the plan's period/);
  assert.throws(() => store.updateAssignment(made.id, { end: afterEnd }), /inside the plan's period/);
  assert.equal(fs.readFileSync(file, "utf8"), afterCreate);
});

test("a plan with work outside its period still loads", () => {
  const file = tempFile();
  const store = createStore(file);
  const plan = store.get();
  plan.assignments.push({
    id: "old", projectId: "atlas", personId: "anna",
    start: "2000-01-01", end: "2000-01-05", share: 10, tags: [], note: ""
  });
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");
  assert.ok(createStore(file).get().assignments.some((a) => a.id === "old"));
});

test("the store seeds a missing file and reloads it", () => {
  const file = tempFile();
  const store = createStore(file);
  assert.ok(fs.existsSync(file));
  const plan = store.get();
  assert.equal(plan.people.length, 3);
  assert.equal(plan.projects.length, 4);
  assert.ok(plan.assignments.length > 0);
  // A second store on the same file reads exactly what the first saved.
  assert.deepEqual(createStore(file).get(), plan);
});

test("a stored legacy colour name migrates to its slot and is persisted", () => {
  const file = tempFile();
  const store = createStore(file);
  const plan = store.get();
  plan.projects[0].colour = "steel";
  plan.projects[1].colour = "moss";
  plan.projects[2].colour = "iris";
  plan.projects[3].colour = "teal";
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");

  const reloaded = createStore(file).get();
  assert.deepEqual(reloaded.projects.map((p) => p.colour), [1, 3, 9, 0]);
  // The migrated slots are written back to the file, not left as names.
  const filed = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(filed.projects.map((p) => p.colour), [1, 3, 9, 0]);
});

test("a new Project takes the least-used colour slot among the plan's Projects", () => {
  const store = createStore(tempFile());
  // The seed uses slots 1, 3, 9 and 0, so the first free slot is 2.
  const first = store.createProject({ name: "Summit", notes: "" });
  assert.equal(first.colour, 2);
  // A colour named by the caller is honoured, and a legacy name migrates.
  assert.equal(store.createProject({ name: "Vale", colour: "plum", notes: "" }).colour, 5);
  assert.equal(store.createProject({ name: "Ridge", colour: 4, notes: "" }).colour, 4);
});

test("a corrupt file refuses to load rather than being overwritten", () => {
  const file = tempFile();
  fs.writeFileSync(file, "{ not json");
  assert.throws(() => createStore(file), /not valid JSON/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ not json");
});

test("archiving a person keeps the record and every assignment", () => {
  const store = createStore(tempFile());
  const person = store.createPerson({ name: "Dana Vo", availability: 90, tags: ["QA"], note: "" });
  assert.ok(person.id);
  assert.equal(person.availability, 90);

  const assignment = store.createAssignment({
    projectId: "atlas",
    personId: person.id,
    start: day(0),
    end: day(4),
    share: 40
  });
  assert.equal(store.get().assignments.filter((a) => a.personId === person.id).length, 1);

  const updated = store.updatePerson(person.id, { availability: 70, name: "Dana Vo-Berg" });
  assert.equal(updated.availability, 70);
  assert.equal(updated.name, "Dana Vo-Berg");
  assert.ok(updated.id === person.id);

  assert.deepEqual(store.archivePerson(person.id), { archived: person.id });
  const after = store.get();
  assert.equal(after.people.find((p) => p.id === person.id).archived, true);
  assert.equal(after.assignments.some((a) => a.id === assignment.id), true);
});

test("an archived person and project can be restored", () => {
  const store = createStore(tempFile());
  const person = store.createPerson({ name: "Erin Sol", availability: 70 });
  const project = store.createProject({ name: "Summit", colour: "plum", notes: "" });
  store.archivePerson(person.id);
  store.archiveProject(project.id);
  assert.equal(store.get().people.find((p) => p.id === person.id).archived, true);
  assert.equal(store.get().projects.find((p) => p.id === project.id).archived, true);

  assert.equal(store.updatePerson(person.id, { archived: false }).archived, false);
  assert.equal(store.updateProject(project.id, { archived: false }).archived, false);
  assert.equal(store.get().people.find((p) => p.id === person.id).archived, false);
  assert.equal(store.get().projects.find((p) => p.id === project.id).archived, false);
});

test("a Person's Location is optional free text", () => {
  const file = tempFile();
  const store = createStore(file);
  const person = store.createPerson({ name: "Dana Vo", availability: 90, location: "Switzerland" });
  assert.equal(person.location, "Switzerland");
  assert.equal(store.updatePerson(person.id, { location: "Portugal" }).location, "Portugal");
  // It survives a reload like any other field.
  assert.equal(createStore(file).get().people.find((p) => p.id === person.id).location, "Portugal");
  // A Person may have none, and clearing it is an ordinary edit.
  assert.equal(store.updatePerson(person.id, { location: "" }).location, "");
  assert.equal(createStore(file).get().people.find((p) => p.id === person.id).location, "");
});

test("a Person's Location must be a string when it is given", () => {
  const store = createStore(tempFile());
  assert.throws(() => store.createPerson({ name: "Dana Vo", availability: 90, location: 5 }),
    /person\.location must be a string/);
  const person = store.createPerson({ name: "Dana Vo", availability: 90 });
  assert.throws(() => store.updatePerson(person.id, { location: ["Switzerland"] }),
    /person\.location must be a string/);
  assert.throws(() => store.createPerson({ name: "Dana Vo", availability: 90, location: 5 }), ValidationError);
});

test("a Project's tags are optional free text, stored A-Z", () => {
  const file = tempFile();
  const store = createStore(file);
  const project = store.createProject({ name: "Summit", notes: "", tags: ["Platform", "delivery"] });
  assert.deepEqual(project.tags, ["delivery", "Platform"]);
  assert.deepEqual(store.updateProject(project.id, { tags: ["ops", "Atlas", "billing"] }).tags,
    ["Atlas", "billing", "ops"]);
  // Clearing the list is an ordinary edit.
  assert.deepEqual(store.updateProject(project.id, { tags: [] }).tags, []);
  // It survives a reload like any other field.
  store.updateProject(project.id, { tags: ["Zeta", "alpha"] });
  assert.deepEqual(createStore(file).get().projects.find((p) => p.id === project.id).tags, ["alpha", "Zeta"]);
});

test("a Project's tags must be an array of strings when given", () => {
  const store = createStore(tempFile());
  assert.throws(() => store.createProject({ name: "Summit", notes: "", tags: "Platform" }),
    /project\.tags must be an array of strings/);
  assert.throws(() => store.createProject({ name: "Vale", notes: "", tags: [1] }),
    /project\.tags must be an array of strings/);
  const project = store.createProject({ name: "Ridge", notes: "" });
  assert.throws(() => store.updateProject(project.id, { tags: [null] }),
    /project\.tags must be an array of strings/);
});

test("the validator accepts project tags and refuses a bad array by name", () => {
  const plan = seedPlan();
  plan.projects[0].tags = ["Platform"];
  assert.deepEqual(validatePlan(plan), []);
  plan.projects[0].tags = "Platform";
  assert.deepEqual(validatePlan(plan), ["projects.tags must be an array of strings"]);
  plan.projects[0].tags = ["ok", 7];
  assert.deepEqual(validatePlan(plan), ["projects.tags must be an array of strings"]);
});

/*
 * The weight rule on a saved plan: a key on a record is either wholly weighted
 * or wholly unweighted, whole numbers only, and a weighted key totals what its
 * record's own kind demands - exactly 100 on a Project, and at most the Person's
 * Availability and more than zero on a Person. The refusal names the record and
 * the tag, and the percentage step is never consulted.
 */
test("a weighted key is accepted when its whole numbers total what the record demands", () => {
  const plan = seedPlan();
  plan.projects[0].tags = ["api:EVE:30", "api:HPLS:70"];
  assert.deepEqual(validatePlan(plan), []);
  // A key's figures are its own: two keys, each weighting to 100, are two keys
  // the report splits across, not one key over-weighted.
  plan.projects[0].tags = ["api:EVE:30", "api:HPLS:70", "service:Build:100"];
  assert.deepEqual(validatePlan(plan), []);
  // A Person's weights are absolute, in the units of their Availability: 30 + 20
  // on a 60% Person leaves ten points unattributed and is valid, and so is a
  // key totalling exactly their Availability.
  plan.people[0].availability = 60;
  plan.people[0].tags = ["function:Architect:30", "function:Lead:20"];
  assert.deepEqual(validatePlan(plan), []);
  plan.people[0].tags = ["function:Architect:30", "function:Lead:30"];
  assert.deepEqual(validatePlan(plan), []);
  // An unweighted key beside a weighted one is valid: the rule is per key.
  plan.projects[0].tags = ["api:EVE:30", "api:HPLS:70", "platform:Cloud"];
  assert.deepEqual(validatePlan(plan), []);
  // The step governs what the editor offers, never what a stored weight is.
  plan.step = 10;
  plan.projects[0].tags = ["api:EVE:33", "api:HPLS:67"];
  assert.deepEqual(validatePlan(plan), []);
  // Neither an Assignment nor a Milestone weights anything, so neither is held
  // to the rule: its tags are read for their identity alone.
  plan.assignments[0].tags = ["work:Release:30"];
  plan.milestones = [{ id: "m1", name: "Launch", date: plan.range.start, colour: 1, tags: ["phase:One:30"] }];
  assert.deepEqual(validatePlan(plan), []);
});

test("the plan refuses a half-weighted key, naming the record and the tag", () => {
  const plan = seedPlan();
  plan.people[0].availability = 100;
  plan.projects[0].name = "Atlas";
  plan.projects[0].tags = ["api:EVE:30", "api:HPLS"];
  assert.deepEqual(validatePlan(plan), [
    "The Project 'Atlas' has 'api:EVE:30' weighted and 'api:HPLS' not, under the key 'api': " +
    "every tag of a key is weighted or none is."
  ]);
  plan.projects[0].tags = ["api:EVE", "api:HPLS:70"];
  assert.deepEqual(validatePlan(plan), [
    "The Project 'Atlas' has 'api:HPLS:70' weighted and 'api:EVE' not, under the key 'api': " +
    "every tag of a key is weighted or none is."
  ]);
  plan.projects[0].tags = ["api:EVE:30", "api:HPLS:70"];
  plan.people[0].name = "Cara";
  plan.people[0].tags = ["function:Architect:30", "function:Lead"];
  assert.deepEqual(validatePlan(plan), [
    "The Person 'Cara' has 'function:Architect:30' weighted and 'function:Lead' not, under the key " +
    "'function': every tag of a key is weighted or none is."
  ]);
});

test("the plan refuses a weighted key whose total is not what its record demands", () => {
  const plan = seedPlan();
  plan.projects[0].name = "Atlas";
  // A Project's weights are the shares of its own FTE-days, so they total 100.
  plan.projects[0].tags = ["api:EVE:30", "api:HPLS:60"];
  assert.deepEqual(validatePlan(plan), [
    "The Project 'Atlas' weights 'api:EVE:30' and 'api:HPLS:60' under the key 'api' to 90, not 100: " +
    "a weighted key totals exactly 100."
  ]);
  plan.projects[0].tags = ["api:EVE:30", "api:HPLS:80"];
  assert.deepEqual(validatePlan(plan), [
    "The Project 'Atlas' weights 'api:EVE:30' and 'api:HPLS:80' under the key 'api' to 110, not 100: " +
    "a weighted key totals exactly 100."
  ]);
  // Zero is a total like any other, and a Project's one is not 100 either.
  plan.projects[0].tags = ["api:EVE:0", "api:HPLS:0"];
  assert.deepEqual(validatePlan(plan), [
    "The Project 'Atlas' weights 'api:EVE:0' and 'api:HPLS:0' under the key 'api' to 0, not 100: " +
    "a weighted key totals exactly 100."
  ]);
  // A Person's weights are absolute, so they total at most their Availability
  // and never zero.
  plan.projects[0].tags = [];
  plan.people[0].name = "Cara";
  plan.people[0].availability = 60;
  plan.people[0].tags = ["function:Architect:30", "function:Lead:40"];
  assert.deepEqual(validatePlan(plan), [
    "The Person 'Cara' weights 'function:Architect:30' and 'function:Lead:40' under the key 'function' " +
    "to 70, above their availability of 60: a weighted key totals at most a Person's availability."
  ]);
  plan.people[0].tags = ["function:Architect:0", "function:Lead:0"];
  assert.deepEqual(validatePlan(plan), [
    "The Person 'Cara' weights 'function:Architect:0' and 'function:Lead:0' under the key 'function' " +
    "to 0: a weighted key totals more than zero."
  ]);
});

test("a write that would leave a key half-weighted is refused and nothing is written", () => {
  const file = tempFile();
  const store = createStore(file);
  const project = store.createProject({ name: "Atlas", notes: "", tags: ["api:EVE:30", "api:HPLS:70"] });
  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => store.updateProject(project.id, { tags: ["api:EVE:30", "api:HPLS", "api:Ops"] }),
    /has 'api:EVE:30' weighted and 'api:HPLS' not/);
  // The refusal writes nothing, and the running plan is the one it was.
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.deepEqual(store.get().projects.find((p) => p.id === project.id).tags, ["api:EVE:30", "api:HPLS:70"]);
  // Converting the key in a single edit is what the rule asks for, and lands.
  const converted = store.updateProject(project.id, { tags: ["api:EVE:60", "api:HPLS:30", "api:Ops:10"] });
  assert.deepEqual(converted.tags, ["api:EVE:60", "api:HPLS:30", "api:Ops:10"]);
});

test("a Project's absence mark round-trips and is validated", () => {
  const file = tempFile();
  const store = createStore(file);
  const project = store.createProject({ name: "Holiday", notes: "", absence: true });
  assert.equal(project.absence, true);
  // It survives a reload like any other field, and can be turned back off.
  assert.equal(createStore(file).get().projects.find((p) => p.id === project.id).absence, true);
  assert.equal(store.updateProject(project.id, { absence: false }).absence, false);
  assert.equal(createStore(file).get().projects.find((p) => p.id === project.id).absence, false);
  // A mark that is not a boolean is refused on create and on update.
  assert.throws(() => store.createProject({ name: "Sick", notes: "", absence: "yes" }),
    /project\.absence must be a boolean/);
  assert.throws(() => store.updateProject(project.id, { absence: 1 }),
    /project\.absence must be a boolean/);
  // The stored plan's own validator names the same refusal.
  const plan = seedPlan();
  plan.projects[0].absence = "yes";
  assert.deepEqual(validatePlan(plan), ["projects.absence must be a boolean"]);
  plan.projects[0].absence = true;
  assert.deepEqual(validatePlan(plan), []);
});

test("a multi-tag edit is stored A-Z for every kind of element", () => {
  const store = createStore(tempFile());
  const person = store.createPerson({ name: "Dana Vo", availability: 90, tags: ["qa", "React", "ops"] });
  assert.deepEqual(person.tags, ["ops", "qa", "React"]);
  const project = store.createProject({ name: "Summit", notes: "", tags: ["b", "A"] });
  assert.deepEqual(project.tags, ["A", "b"]);
  const assignment = store.createAssignment({
    projectId: "atlas", personId: "anna", start: day(0), end: day(2), share: 10,
    tags: ["zeta", "Alpha", "beta"]
  });
  assert.deepEqual(assignment.tags, ["Alpha", "beta", "zeta"]);
});

test("assignments can be created, updated and archived", () => {
  const store = createStore(tempFile());
  const created = store.createAssignment({
    projectId: "borealis",
    personId: "cara",
    start: day(10),
    end: day(14),
    share: 50
  });
  assert.equal(created.share, 50);

  const moved = store.updateAssignment(created.id, { start: day(12), end: day(19), share: 80 });
  assert.equal(moved.start, day(12));
  assert.equal(moved.end, day(19));
  assert.equal(moved.share, 80);

  assert.deepEqual(store.archiveAssignment(created.id), { archived: created.id });
  const after = store.get();
  assert.equal(after.assignments.find((a) => a.id === created.id).archived, true);
});

test("an Assignment's name is optional free text, and two may share one", () => {
  const file = tempFile();
  const store = createStore(file);
  const before = store.get().projects;
  const named = store.createAssignment({
    projectId: "borealis",
    personId: "cara",
    start: day(10),
    end: day(14),
    share: 50,
    name: "PDF export"
  });
  assert.equal(named.name, "PDF export");
  // A name is the Assignment's own, not a second Project: no Project is
  // created, none takes the name, and no colour, tag or capacity moves.
  assert.deepEqual(store.get().projects, before);
  assert.equal(store.get().projects.some((p) => p.name === "PDF export"), false);

  // Two Assignments may share a name, as they may share a note: nothing is
  // refused.
  const second = store.createAssignment({
    projectId: "atlas",
    personId: "cara",
    start: day(15),
    end: day(17),
    share: 20,
    name: "PDF export"
  });
  assert.equal(second.name, "PDF export");
  assert.deepEqual(store.get().assignments.filter((a) => a.name === "PDF export").length, 2);

  // Absent means nameless, which is stored as an empty name like a note: every
  // existing plan stays valid and needs no migration.
  const unnamed = store.createAssignment({
    projectId: "atlas",
    personId: "anna",
    start: day(0),
    end: day(2),
    share: 10
  });
  assert.equal(unnamed.name, "");

  // A name is set and cleared through the same update path as a note.
  assert.equal(store.updateAssignment(unnamed.id, { name: "Wiring plan" }).name, "Wiring plan");
  assert.equal(store.updateAssignment(unnamed.id, { name: "" }).name, "");
});

test("an Assignment's name is a string or nothing, and no other field is invented", () => {
  const store = createStore(tempFile());
  const body = { projectId: "atlas", personId: "anna", start: day(0), end: day(2), share: 10 };
  // A non-string is refused with the field named, as an Assignment note is.
  assert.throws(() => store.createAssignment(Object.assign({}, body, { name: 42 })),
    /assignment\.name must be a string/);
  const created = store.createAssignment(Object.assign({}, body, { name: "Wiring plan" }));
  assert.throws(() => store.updateAssignment(created.id, { name: false }),
    /assignment\.name must be a string/);
  // A field the Assignment does not hold is still refused beside it.
  assert.throws(() => store.createAssignment(Object.assign({}, body, { colour: 1 })), ValidationError);
  // The stored plan's own validator names the same refusal, so a hand-edited
  // file is caught on load as well as on a write.
  const plan = seedPlan();
  plan.assignments[0].name = 7;
  assert.deepEqual(validatePlan(plan), ["assignments.name must be a string"]);
  plan.assignments[0].name = "Wiring plan";
  assert.deepEqual(validatePlan(plan), []);
  plan.assignments[0].name = "";
  assert.deepEqual(validatePlan(plan), []);
});

test("archiving a project keeps its assignments", () => {
  const store = createStore(tempFile());
  const project = store.createProject({ name: "Summit", colour: "plum", notes: "" });
  const assignment = store.createAssignment({
    projectId: project.id,
    personId: "anna",
    start: day(20),
    end: day(29),
    share: 20
  });
  const renamed = store.updateProject(project.id, { name: "Summit Two", colour: "umber" });
  assert.equal(renamed.name, "Summit Two");
  assert.equal(renamed.colour, 7);

  assert.deepEqual(store.archiveProject(project.id), { archived: project.id });
  const after = store.get();
  assert.equal(after.projects.find((p) => p.id === project.id).archived, true);
  assert.equal(after.assignments.some((a) => a.id === assignment.id), true);
});

test("destroying a person removes the record and its assignments from memory and the file", () => {
  const file = tempFile();
  const store = createStore(file);
  const person = store.createPerson({ name: "Nina Roth", availability: 100 });
  const live = store.createAssignment({
    projectId: "atlas", personId: person.id, start: day(0), end: day(4), share: 50
  });
  const archived = store.createAssignment({
    projectId: "borealis", personId: person.id, start: day(30), end: day(34), share: 30
  });
  store.archiveAssignment(archived.id);

  // The count names both Assignments, the archived one included.
  assert.deepEqual(store.destroyPerson(person.id), { deleted: person.id, assignments: 2 });

  const kept = store.get();
  assert.equal(kept.people.some((p) => p.id === person.id), false);
  assert.equal(kept.assignments.some((a) => a.id === live.id), false);
  assert.equal(kept.assignments.some((a) => a.id === archived.id), false);

  const filed = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(filed.people.some((p) => p.id === person.id), false);
  assert.equal(filed.assignments.some((a) => a.personId === person.id), false);
});

test("destroying a project removes its assignments and leaves others", () => {
  const store = createStore(tempFile());
  const project = store.createProject({ name: "Summit", colour: "plum", notes: "" });
  const mine = store.createAssignment({
    projectId: project.id, personId: "anna", start: day(0), end: day(4), share: 40
  });
  const other = store.createAssignment({
    projectId: "atlas", personId: "anna", start: day(0), end: day(4), share: 40
  });

  assert.deepEqual(store.destroyProject(project.id), { deleted: project.id, assignments: 1 });
  const kept = store.get();
  assert.equal(kept.projects.some((p) => p.id === project.id), false);
  assert.equal(kept.assignments.some((a) => a.id === mine.id), false);
  assert.equal(kept.assignments.some((a) => a.id === other.id), true);
});

test("destroying an assignment removes only itself", () => {
  const store = createStore(tempFile());
  const one = store.createAssignment({
    projectId: "atlas", personId: "anna", start: day(0), end: day(4), share: 40
  });
  const two = store.createAssignment({
    projectId: "atlas", personId: "anna", start: day(7), end: day(11), share: 60
  });

  assert.deepEqual(store.destroyAssignment(one.id), { deleted: one.id, assignments: 1 });
  const kept = store.get();
  assert.equal(kept.assignments.some((a) => a.id === one.id), false);
  assert.equal(kept.assignments.some((a) => a.id === two.id), true);
  assert.equal(kept.people.some((p) => p.id === "anna"), true);
  assert.equal(kept.projects.some((p) => p.id === "atlas"), true);
});

test("invalid input is refused and leaves the plan unchanged", () => {
  const file = tempFile();
  const store = createStore(file);
  const before = fs.readFileSync(file, "utf8");

  assert.throws(() => store.createPerson({ name: "Zero", availability: 0 }), ValidationError);
  assert.throws(() => store.createPerson({ name: "Over", availability: 101 }), ValidationError);
  assert.throws(() => store.createPerson({ name: "Fractional", availability: 55.5 }), ValidationError);
  assert.throws(() => store.createPerson({ name: "", availability: 100 }), ValidationError);
  assert.throws(() => store.createAssignment({ projectId: "nope", personId: "anna", start: "2026-01-01", end: "2026-01-02", share: 10 }), ValidationError);
  assert.throws(() => store.createAssignment({ projectId: "atlas", personId: "anna", start: "2026-01-02", end: "2026-01-01", share: 10 }), ValidationError);
  assert.throws(() => store.createAssignment({ projectId: "atlas", personId: "anna", start: "2026-01-01", end: "2026-01-02", share: 0 }), ValidationError);
  assert.throws(() => store.createAssignment({ projectId: "atlas", personId: "anna", start: "2026-13-01", end: "2026-01-02", share: 30 }), ValidationError);
  assert.throws(() => store.createPerson({ name: "Typo", availability: 100, nickname: "T" }), ValidationError);
  assert.throws(() => store.updatePerson("missing", { name: "X" }), NotFoundError);
  assert.throws(() => store.archiveAssignment("missing"), NotFoundError);
  assert.throws(() => store.destroyPerson("missing"), NotFoundError);
  assert.throws(() => store.destroyProject("missing"), NotFoundError);
  assert.throws(() => store.destroyAssignment("missing"), NotFoundError);

  assert.equal(fs.readFileSync(file, "utf8"), before);
});

test("the plan file is rewritten atomically", () => {
  const file = tempFile();
  atomicWrite(file, "first");
  assert.equal(fs.readFileSync(file, "utf8"), "first");
  atomicWrite(file, "second");
  assert.equal(fs.readFileSync(file, "utf8"), "second");
  // No temporary files are left behind.
  assert.deepEqual(
    fs.readdirSync(path.dirname(file)).filter((name) => name !== "pact.json"),
    []
  );
});

test("a failed atomic write leaves the previous file intact", () => {
  const dir = tempDir();
  const file = path.join(dir, "plan.json");
  fs.writeFileSync(file, "ORIGINAL");
  fs.chmodSync(dir, 0o555);
  try {
    assert.throws(() => atomicWrite(file, "REPLACEMENT"));
  } finally {
    fs.chmodSync(dir, 0o755);
  }
  assert.equal(fs.readFileSync(file, "utf8"), "ORIGINAL");
});

test("a store write that fails keeps memory and file consistent", () => {
  const dir = tempDir();
  const file = path.join(dir, "plan.json");
  const store = createStore(file);
  const before = store.get();
  fs.chmodSync(dir, 0o555);
  try {
    assert.throws(() => store.createPerson({ name: "Lucky", availability: 100 }));
  } finally {
    fs.chmodSync(dir, 0o755);
  }
  assert.deepEqual(store.get(), before);
  assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify(before, null, 2) + "\n");
});

/* --- history -------------------------------------------------------------- */

test("a change is one undo step, and undo restores the plan", () => {
  const file = tempFile();
  const store = createStore(file);
  assert.equal(store.canUndo(), false);
  assert.equal(store.canRedo(), false);
  assert.deepEqual(store.historyDepth(), { undo: 0, redo: 0 });

  const before = store.get();
  const person = store.createPerson({ name: "Dana Vo", availability: 90 });
  const afterCreate = store.get();
  assert.equal(store.canUndo(), true);
  assert.equal(store.canRedo(), false);
  assert.deepEqual(store.historyDepth(), { undo: 1, redo: 0 });

  store.undo();
  assert.deepEqual(store.get(), before);
  assert.equal(store.get().people.some((p) => p.id === person.id), false);
  assert.deepEqual(store.historyDepth(), { undo: 0, redo: 1 });
  assert.equal(store.canUndo(), false);
  assert.equal(store.canRedo(), true);
  // The file on disk matches the restored plan, not the one that was undone.
  assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify(before, null, 2) + "\n");

  store.redo();
  assert.deepEqual(store.get(), afterCreate);
  assert.deepEqual(store.historyDepth(), { undo: 1, redo: 0 });
  assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify(afterCreate, null, 2) + "\n");
});

test("every kind of change costs exactly one undo step", () => {
  const store = createStore(tempFile());
  const person = store.createPerson({ name: "Dana Vo", availability: 90 });
  const project = store.createProject({ name: "Summit", notes: "" });
  const assignment = store.createAssignment({
    projectId: project.id, personId: person.id, start: day(0), end: day(4), share: 40
  });
  // A create, a panel save, a drag (move, reassign or resize), an archive, a
  // restore, a delete and a Plan period change: each is one write, so one step.
  const actions = [
    ["a move", () => store.updateAssignment(assignment.id, { start: day(2), end: day(6) })],
    ["a resize", () => store.updateAssignment(assignment.id, { end: day(9) })],
    ["a reassign", () => store.updateAssignment(assignment.id, { share: 70 })],
    ["a panel save", () => store.updatePerson(person.id, { availability: 60 })],
    ["an archive", () => store.archiveAssignment(assignment.id)],
    ["a restore", () => store.updateAssignment(assignment.id, { archived: false })],
    ["a delete", () => store.destroyAssignment(assignment.id)],
    ["a period change", () => store.setRange({ start: store.get().range.start, end: day(30) })]
  ];
  let expected = 3;
  for (const [what, action] of actions) {
    const before = store.historyDepth().undo;
    action();
    expected += 1;
    assert.equal(store.historyDepth().undo, before + 1, what + " should cost one step");
  }
  assert.equal(store.historyDepth().undo, expected);
});

test("undo brings back a deleted Person and every Assignment", () => {
  const store = createStore(tempFile());
  const person = store.createPerson({ name: "Nina Roth", availability: 100 });
  const live = store.createAssignment({
    projectId: "atlas", personId: person.id, start: day(0), end: day(4), share: 50
  });
  const archived = store.createAssignment({
    projectId: "borealis", personId: person.id, start: day(30), end: day(34), share: 30
  });
  store.archiveAssignment(archived.id);

  const beforeDelete = store.get();
  assert.deepEqual(store.destroyPerson(person.id), { deleted: person.id, assignments: 2 });
  assert.equal(store.get().people.some((p) => p.id === person.id), false);

  store.undo();
  const restored = store.get();
  assert.deepEqual(restored, beforeDelete);
  assert.equal(restored.people.some((p) => p.id === person.id), true);
  assert.equal(restored.assignments.some((a) => a.id === live.id), true);
  assert.equal(restored.assignments.some((a) => a.id === archived.id), true);
});

test("a new change after an undo clears the redo stack", () => {
  const store = createStore(tempFile());
  store.createPerson({ name: "Dana Vo", availability: 90 });
  store.undo();
  assert.equal(store.canRedo(), true);

  store.createProject({ name: "Summit", notes: "" });
  assert.equal(store.canRedo(), false);
  assert.deepEqual(store.historyDepth(), { undo: 1, redo: 0 });
  assert.throws(() => store.redo(), /nothing to redo/);
});

test("the 101st change drops the oldest step", () => {
  const store = createStore(tempFile());
  for (let i = 0; i < 101; i += 1) {
    store.createPerson({ name: "Person " + i, availability: 100 });
  }
  // 101 changes leave the 100 most recent snapshots, so the seed has fallen off
  // the bottom of the stack.
  assert.equal(store.historyDepth().undo, 100);
  for (let i = 0; i < 100; i += 1) store.undo();
  assert.equal(store.canUndo(), false);
  // The oldest reachable plan is the one after the first change: Person 0 is
  // still there, the change that added Person 1 has fallen off.
  const at = store.get();
  assert.equal(at.people.some((p) => p.name === "Person 0"), true);
  assert.equal(at.people.some((p) => p.name === "Person 1"), false);
  assert.throws(() => store.undo(), /nothing to undo/);
});

test("a refused write records no history step", () => {
  const store = createStore(tempFile());
  assert.throws(() => store.createPerson({ name: "", availability: 100 }), ValidationError);
  assert.throws(() => store.updatePerson("missing", { name: "X" }), NotFoundError);
  assert.throws(() => store.setRange({ start: "2026-12-31", end: "2026-01-01" }), ValidationError);
  assert.deepEqual(store.historyDepth(), { undo: 0, redo: 0 });
  assert.equal(store.canUndo(), false);
});

test("a failed write records no history step", () => {
  const dir = tempDir();
  const file = path.join(dir, "plan.json");
  const store = createStore(file);
  const before = store.get();
  fs.chmodSync(dir, 0o555);
  try {
    assert.throws(() => store.createPerson({ name: "Lucky", availability: 100 }));
  } finally {
    fs.chmodSync(dir, 0o755);
  }
  assert.deepEqual(store.get(), before);
  assert.deepEqual(store.historyDepth(), { undo: 0, redo: 0 });
  assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify(before, null, 2) + "\n");
});

test("undo and redo refuse at the ends of the history", () => {
  const file = tempFile();
  const store = createStore(file);
  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => store.undo(), /nothing to undo/);
  assert.throws(() => store.redo(), /nothing to redo/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.deepEqual(store.historyDepth(), { undo: 0, redo: 0 });
});

test("a failed undo leaves the file, the plan and the history unchanged", () => {
  const dir = tempDir();
  const file = path.join(dir, "plan.json");
  const store = createStore(file);
  store.createPerson({ name: "Dana Vo", availability: 90 });
  const before = store.get();
  const depth = store.historyDepth();

  fs.chmodSync(dir, 0o555);
  try {
    assert.throws(() => store.undo());
  } finally {
    fs.chmodSync(dir, 0o755);
  }
  assert.deepEqual(store.get(), before);
  assert.deepEqual(store.historyDepth(), depth);
  assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify(before, null, 2) + "\n");
});

test("the history lives in memory: a fresh store on the same file starts empty", () => {
  const file = tempFile();
  const store = createStore(file);
  store.createPerson({ name: "Dana Vo", availability: 90 });
  assert.equal(store.canUndo(), true);

  // A second store over the same file is a restart: the change is on disk, but
  // the history that could step back over it is gone.
  const fresh = createStore(file);
  assert.equal(fresh.canUndo(), false);
  assert.equal(fresh.canRedo(), false);
  assert.equal(fresh.get().people.some((p) => p.name === "Dana Vo"), true);
});

/* --- sprints ------------------------------------------------------------- */

test("the seed leaves sprints out, so an existing plan is unchanged", () => {
  const seed = seedPlan();
  assert.equal(seed.cadence, undefined);
  assert.equal(seed.sprints, undefined);
});

test("a plan with a cadence and per-sprint adjustments validates", () => {
  const plan = seedPlan();
  plan.cadence = { start: plan.range.start, length: 14, namePrefix: "Sprint", nameNumber: 24 };
  plan.sprints = [{ index: 2, length: 21 }, { index: 3, name: "Sprint 30 - hardening" }];
  assert.deepEqual(validatePlan(plan), []);

  // The first number may be a whole number or the digits that set the padding
  // width, leading zeros included.
  plan.cadence = { start: plan.range.start, length: 7, namePrefix: "26-", nameNumber: "01" };
  assert.deepEqual(validatePlan(plan), []);
});

test("a malformed cadence is refused by name", () => {
  const plan = seedPlan();
  plan.cadence = { start: "not-a-date", length: 0, namePrefix: 5, nameNumber: -1 };
  const errors = validatePlan(plan);
  assert.ok(errors.some((e) => e.includes("cadence.start")), "cadence.start");
  assert.ok(errors.some((e) => e.includes("cadence.length")), "cadence.length");
  assert.ok(errors.some((e) => e.includes("cadence.namePrefix")), "cadence.namePrefix");
  assert.ok(errors.some((e) => e.includes("cadence.nameNumber")), "cadence.nameNumber");

  plan.cadence = 14;
  assert.deepEqual(validatePlan(plan), ["cadence must be an object"]);
});

test("a malformed sprint adjustment is refused by name", () => {
  const plan = seedPlan();
  plan.sprints = [{ index: 0, length: -1, name: 5 }];
  const errors = validatePlan(plan);
  assert.ok(errors.some((e) => e.includes("sprints[0].index")), "sprints.index");
  assert.ok(errors.some((e) => e.includes("sprints[0].length")), "sprints.length");
  assert.ok(errors.some((e) => e.includes("sprints[0].name")), "sprints.name");

  plan.sprints = "nope";
  assert.deepEqual(validatePlan(plan), ["sprints must be an array"]);
});

test("the store sets the cadence and adjustments and reloads them", () => {
  const file = tempFile();
  const store = createStore(file);
  const cadence = { start: day(0), length: 14, namePrefix: "26-", nameNumber: "01" };
  const set = store.setSprints({ cadence: cadence, sprints: [{ index: 2, length: 21 }] });
  assert.deepEqual(set.cadence, cadence);
  assert.deepEqual(set.sprints, [{ index: 2, length: 21 }]);
  assert.deepEqual(store.get().cadence, cadence);
  // Both travel with the plan through a reload.
  const reloaded = createStore(file);
  assert.deepEqual(reloaded.get().cadence, cadence);
  assert.deepEqual(reloaded.get().sprints, [{ index: 2, length: 21 }]);
});

test("clearing the cadence removes it and its adjustments", () => {
  const store = createStore(tempFile());
  store.setSprints({
    cadence: { start: day(0), length: 14, namePrefix: "Sprint", nameNumber: 1 },
    sprints: [{ index: 1, length: 7 }]
  });
  store.setSprints({ cadence: null, sprints: null });
  assert.equal(store.get().cadence, undefined);
  assert.equal(store.get().sprints, undefined);
});

test("a refused cadence writes nothing and records no history", () => {
  const file = tempFile();
  const store = createStore(file);
  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => store.setSprints({
    cadence: { start: "not-a-date", length: 14, namePrefix: "Sprint", nameNumber: 1 },
    sprints: []
  }), /cadence.start/);
  assert.throws(() => store.setSprints({ cadence: null, sprints: [{ index: 0 }] }), /sprints\[0\]\.index/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.deepEqual(store.historyDepth(), { undo: 0, redo: 0 });
});

test("setting the sprints is one undo step, like any other change", () => {
  const store = createStore(tempFile());
  const cadence = { start: day(0), length: 14, namePrefix: "Sprint", nameNumber: 1 };
  store.setSprints({ cadence: cadence, sprints: [{ index: 1, length: 7 }] });
  store.setSprints({ cadence: cadence, sprints: [{ index: 1, length: 21 }] });
  assert.deepEqual(store.historyDepth(), { undo: 2, redo: 0 });
  store.undo();
  assert.deepEqual(store.get().sprints, [{ index: 1, length: 7 }]);
});

/* --- holidays ------------------------------------------------------------ */

test("the seed leaves holidays out, so an existing plan is unchanged", () => {
  const seed = seedPlan();
  assert.equal(seed.holidays, undefined);
});

test("a plan with holidays per Location validates", () => {
  const plan = seedPlan();
  plan.holidays = [
    { location: "Switzerland", dates: [{ date: "2026-12-25", kind: "full" }, { date: "2026-12-24", kind: "half" }] },
    { location: "Portugal", dates: [{ date: "2026-08-15", kind: "half" }] }
  ];
  assert.deepEqual(validatePlan(plan), []);
});

test("a malformed holiday entry is refused by name", () => {
  const plan = seedPlan();
  plan.holidays = [{
    location: "  ",
    dates: [{ date: "not-a-date", kind: "quarter" }, { date: "2026-12-25" }]
  }];
  const errors = validatePlan(plan);
  assert.ok(errors.some((e) => e.includes("holidays[0].location")), "location");
  assert.ok(errors.some((e) => e.includes("holidays[0].dates[0].date")), "date");
  assert.ok(errors.some((e) => e.includes("holidays[0].dates[0].kind")), "kind");
  assert.ok(errors.some((e) => e.includes("holidays[0].dates[1].kind")), "second kind");

  plan.holidays = [{ location: "Switzerland", dates: "2026-12-25" }];
  assert.deepEqual(validatePlan(plan), ["holidays[0].dates must be an array"]);

  plan.holidays = "Switzerland";
  assert.deepEqual(validatePlan(plan), ["holidays must be an array"]);

  plan.holidays = [42];
  assert.deepEqual(validatePlan(plan), ["holidays[0] must be an object"]);
});

test("duplicate holiday Locations and duplicate dates are refused by validatePlan and the store", () => {
  const plan = seedPlan();
  plan.holidays = [
    { location: "Switzerland", dates: [{ date: "2026-12-25", kind: "full" }] },
    { location: " switzerland ", dates: [{ date: "2026-12-24", kind: "half" }] }
  ];
  const errors = validatePlan(plan);
  assert.deepEqual(errors, [
    'holidays[1].location "switzerland" duplicates the Location "Switzerland" at holidays[0] ' +
      "(Locations are matched case-insensitively and trimmed)"
  ]);

  plan.holidays = [{
    location: "Portugal",
    dates: [
      { date: "2026-05-01", kind: "full" },
      { date: "2026-05-01", kind: "half" }
    ]
  }];
  assert.deepEqual(validatePlan(plan), [
    'holidays[0].dates[1].date duplicates the holiday 2026-05-01 for "Portugal": ' +
      "a half day conflicts with the full day at holidays[0].dates[0]"
  ]);

  const file = tempFile();
  const store = createStore(file);
  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => store.setHolidays({ holidays: plan.holidays }),
    /duplicates the holiday 2026-05-01 for "Portugal"/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

test("a legacy plan with duplicate Locations and dates still loads as the deterministic merge", () => {
  const file = tempFile();
  const plan = seedPlan();
  plan.holidays = [
    { location: "Switzerland", dates: [{ date: "2026-12-24", kind: "half" }] },
    { location: "Portugal", dates: [{ date: "2026-08-15", kind: "full" }] },
    { location: " switzerland ", dates: [
      { date: "2026-12-25", kind: "full" },
      { date: "2026-12-24", kind: "full" }
    ] }
  ];
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");
  const before = fs.readFileSync(file, "utf8");
  const store = createStore(file);
  // The merge keeps the first Location spelling and position, and the whole day
  // wins over the conflicting half day while the date keeps its first place.
  assert.deepEqual(store.get().holidays, [
    { location: "Switzerland", dates: [
      { date: "2026-12-24", kind: "full" },
      { date: "2026-12-25", kind: "full" }
    ] },
    { location: "Portugal", dates: [{ date: "2026-08-15", kind: "full" }] }
  ]);
  // Loading alone does not rewrite the legacy file; the next save stores the merge.
  assert.equal(fs.readFileSync(file, "utf8"), before);
  store.createPerson({ name: "Dana Vo", availability: 90 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).holidays, store.get().holidays);
});

test("the store sets the holidays and they round-trip through the plan file", () => {
  const file = tempFile();
  const store = createStore(file);
  const holidays = [
    { location: "Switzerland", dates: [{ date: day(0), kind: "half" }, { date: day(1), kind: "full" }] },
    { location: "Portugal", dates: [{ date: day(3), kind: "full" }] }
  ];
  const set = store.setHolidays({ holidays: holidays });
  assert.deepEqual(set.holidays, holidays);
  assert.deepEqual(store.get().holidays, holidays);
  // The Location, its dates and the half-day mark all travel with the plan.
  const reloaded = createStore(file);
  assert.deepEqual(reloaded.get().holidays, holidays);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).holidays, holidays);
});

test("clearing the holidays removes them and a refusal writes nothing", () => {
  const file = tempFile();
  const store = createStore(file);
  store.setHolidays({ holidays: [{ location: "Portugal", dates: [{ date: day(0), kind: "full" }] }] });
  store.setHolidays({ holidays: null });
  assert.equal(store.get().holidays, undefined);

  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => store.setHolidays({
    holidays: [{ location: "Portugal", dates: [{ date: "2026-99-99", kind: "half" }] }]
  }), /holidays\[0\]\.dates\[0\]\.date/);
  assert.throws(() => store.setHolidays({ holidays: [{ location: "Portugal", dates: [{ date: day(0), kind: "quarter" }] }] }),
    /holidays\[0\]\.dates\[0\]\.kind/);
  assert.throws(() => store.setHolidays({ holidays: [], extra: 1 }), ValidationError);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.deepEqual(store.historyDepth(), { undo: 2, redo: 0 });
  assert.equal(store.get().holidays, undefined);
});

test("setting the holidays is one undo step, like any other change", () => {
  const store = createStore(tempFile());
  store.setHolidays({ holidays: [{ location: "Portugal", dates: [{ date: day(0), kind: "full" }] }] });
  store.setHolidays({ holidays: [{ location: "Portugal", dates: [{ date: day(0), kind: "half" }] }] });
  assert.deepEqual(store.historyDepth(), { undo: 2, redo: 0 });
  store.undo();
  assert.equal(store.get().holidays[0].dates[0].kind, "full");
});

/* --- typed tags' colours ------------------------------------------------ */

test("the seed leaves tag colours out, so an existing plan is unchanged", () => {
  assert.equal(seedPlan().tagColours, undefined);
});

test("a plan with colour-by-key choices and value colours validates", () => {
  const plan = seedPlan();
  plan.tagColours = {
    keys: { projects: "api", people: "skill", assignments: "skill" },
    colours: { "api:Stellar": 3, "skill:DevOps": 0 }
  };
  assert.deepEqual(validatePlan(plan), []);
  // Either half is valid on its own.
  plan.tagColours = { keys: { projects: "api" } };
  assert.deepEqual(validatePlan(plan), []);
  plan.tagColours = { colours: { "api:Stellar": 9 } };
  assert.deepEqual(validatePlan(plan), []);
});

test("a malformed tag-colour entry is refused by name", () => {
  const plan = seedPlan();
  plan.tagColours = { keys: { bogus: "api", people: "" }, colours: { nottyped: 1, "api:Stellar": 42 } };
  const errors = validatePlan(plan);
  assert.ok(errors.some((e) => e.includes("tagColours.keys has an unknown level 'bogus'")), "unknown level");
  assert.ok(errors.some((e) => e.includes("tagColours.keys.people")), "empty kind");
  assert.ok(errors.some((e) => e.includes("not a typed tag")), "untyped key");
  assert.ok(errors.some((e) => e.includes("api:Stellar")), "bad slot");

  plan.tagColours = { keys: "api" };
  assert.deepEqual(validatePlan(plan), ["tagColours.keys must be an object"]);
  plan.tagColours = { colours: "api" };
  assert.deepEqual(validatePlan(plan), ["tagColours.colours must be an object"]);
  plan.tagColours = "api";
  assert.deepEqual(validatePlan(plan), ["tagColours must be an object"]);
  // A tag colour is a slot, not a legacy project ink name; there is no earlier
  // shape to migrate here.
  plan.tagColours = { colours: { "api:Stellar": "steel" } };
  assert.deepEqual(validatePlan(plan), ["tagColours.colours['api:Stellar'] must be a slot 0..9"]);
});

test("the store sets the tag colours and they round-trip through the plan file", () => {
  const file = tempFile();
  const store = createStore(file);
  const tagColours = { keys: { projects: "api" }, colours: { "api:Stellar": 2 } };
  const set = store.setTagColours({ tagColours: tagColours });
  assert.deepEqual(set.tagColours, tagColours);
  assert.deepEqual(store.get().tagColours, tagColours);
  const reloaded = createStore(file);
  assert.deepEqual(reloaded.get().tagColours, tagColours);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).tagColours, tagColours);
});

test("clearing or emptying the tag colours removes the key and a refusal writes nothing", () => {
  const file = tempFile();
  const store = createStore(file);
  store.setTagColours({ tagColours: { colours: { "api:Stellar": 1 } } });
  // A mapping with nothing in it is no mapping at all, the way an empty
  // holidays list is.
  store.setTagColours({ tagColours: { keys: {}, colours: {} } });
  assert.equal(store.get().tagColours, undefined);
  store.setTagColours({ tagColours: { colours: { "api:Stellar": 1 } } });
  store.setTagColours({ tagColours: null });
  assert.equal(store.get().tagColours, undefined);

  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => store.setTagColours({ tagColours: { colours: { "api:Stellar": 99 } } }), /slot 0..9/);
  assert.throws(() => store.setTagColours({ tagColours: { keys: { bogus: "api" } } }), /unknown level/);
  assert.throws(() => store.setTagColours({ tagColours: {}, extra: 1 }), ValidationError);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.equal(store.get().tagColours, undefined);
});

test("setting the tag colours is one undo step, like any other change", () => {
  const store = createStore(tempFile());
  store.setTagColours({ tagColours: { keys: { projects: "api" }, colours: { "api:Stellar": 1 } } });
  store.setTagColours({ tagColours: { keys: { projects: "api" }, colours: { "api:Stellar": 5 } } });
  assert.deepEqual(store.historyDepth(), { undo: 2, redo: 0 });
  store.undo();
  assert.deepEqual(store.get().tagColours.colours, { "api:Stellar": 1 });
});

/* --- the by-tag selection (issues #168 and #173) -------------------------- */

test("the seed leaves the report's tag split out, so an existing plan is unchanged", () => {
  assert.equal(seedPlan().tagSplit, undefined);
});

test("a plan with the report's tag choice validates, and a malformed one is refused by name", () => {
  const plan = seedPlan();
  // The shape it stores now: the tags a tag view does not list.
  plan.tagSplit = { off: ["api:Solar", "QA"] };
  assert.deepEqual(validatePlan(plan), []);
  // Nothing off is no choice as well as an empty one, and neither fails to open.
  plan.tagSplit = { off: [] };
  assert.deepEqual(validatePlan(plan), []);
  plan.tagSplit = {};
  assert.deepEqual(validatePlan(plan), []);
  plan.tagSplit = { tags: [] };
  assert.deepEqual(validatePlan(plan), []);
  plan.tagSplit = { off: ["QA", 3] };
  assert.deepEqual(validatePlan(plan), ["tagSplit.off must be an array of non-empty strings"]);
  plan.tagSplit = { off: "QA" };
  assert.deepEqual(validatePlan(plan), ["tagSplit.off must be an array of non-empty strings"]);
  plan.tagSplit = { off: ["QA", ""] };
  assert.deepEqual(validatePlan(plan), ["tagSplit.off must be an array of non-empty strings"]);
  // The By tag People level's own off list validates beside the shared one.
  plan.tagSplit = { off: ["QA"], byTagPeopleOff: ["team:Core"] };
  assert.deepEqual(validatePlan(plan), []);
  plan.tagSplit = { byTagPeopleOff: ["team:Core", 3] };
  assert.deepEqual(validatePlan(plan), ["tagSplit.byTagPeopleOff must be an array of non-empty strings"]);
  plan.tagSplit = { byTagPeopleOff: "team:Core" };
  assert.deepEqual(validatePlan(plan), ["tagSplit.byTagPeopleOff must be an array of non-empty strings"]);
  plan.tagSplit = { byTagPeopleOff: ["team:Core", ""] };
  assert.deepEqual(validatePlan(plan), ["tagSplit.byTagPeopleOff must be an array of non-empty strings"]);

  // The shape this replaced still validates, so a plan carrying it keeps
  // opening: a display setting must never stop a plan from opening.
  plan.tagSplit = { key: "api", tags: ["Testing", "QA"] };
  assert.deepEqual(validatePlan(plan), []);
  plan.tagSplit = { key: "api" };
  assert.deepEqual(validatePlan(plan), []);

  plan.tagSplit = "api";
  assert.deepEqual(validatePlan(plan), ["tagSplit must be an object"]);
  plan.tagSplit = ["api"];
  assert.deepEqual(validatePlan(plan), ["tagSplit must be an object"]);
  // Where the obsolete key is still written it is checked as it always was, so a
  // hand-edited one is named rather than read as a taxonomy it never named.
  plan.tagSplit = { key: "   " };
  assert.deepEqual(validatePlan(plan), ["tagSplit.key must be a non-empty string"]);
  plan.tagSplit = { key: "api:Solar" };
  assert.deepEqual(validatePlan(plan), ["tagSplit.key must be a tag kind, without a colon"]);
  plan.tagSplit = { tags: "QA" };
  assert.deepEqual(validatePlan(plan), ["tagSplit.tags must be an array of non-empty strings"]);
  plan.tagSplit = { tags: ["QA", ""] };
  assert.deepEqual(validatePlan(plan), ["tagSplit.tags must be an array of non-empty strings"]);
  plan.tagSplit = { tags: ["QA", 3] };
  assert.deepEqual(validatePlan(plan), ["tagSplit.tags must be an array of non-empty strings"]);
});

test("the store sets the report's tag choice and it round-trips through the plan file", () => {
  const file = tempFile();
  const store = createStore(file);
  const tagSplit = { off: ["api:Solar", "QA"] };
  const set = store.setTagSplit({ tagSplit: tagSplit });
  assert.deepEqual(set.tagSplit, tagSplit);
  assert.deepEqual(store.get().tagSplit, tagSplit);
  const reloaded = createStore(file);
  assert.deepEqual(reloaded.get().tagSplit, tagSplit);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).tagSplit, tagSplit);
});

test("clearing or emptying the report's tag choice removes the key and a refusal writes nothing", () => {
  const file = tempFile();
  const store = createStore(file);
  store.setTagSplit({ tagSplit: { off: ["QA"] } });
  // A choice holding nothing off is no choice at all, the way an empty holidays
  // list is: the plan key is dropped rather than stored as a no-op.
  store.setTagSplit({ tagSplit: { off: [] } });
  assert.equal(store.get().tagSplit, undefined);
  store.setTagSplit({ tagSplit: {} });
  assert.equal(store.get().tagSplit, undefined);
  // The shape this replaced is still emptied and validated where it is written,
  // so a hand-edited one is named rather than read as a taxonomy it never named.
  store.setTagSplit({ tagSplit: { tags: [] } });
  assert.equal(store.get().tagSplit, undefined);
  store.setTagSplit({ tagSplit: { key: "api" } });
  assert.deepEqual(store.get().tagSplit, { key: "api" });
  store.setTagSplit({ tagSplit: { byTagPeopleOff: ["team:Core"] } });
  assert.deepEqual(store.get().tagSplit, { byTagPeopleOff: ["team:Core"] });
  store.setTagSplit({ tagSplit: { off: ["QA"], byTagPeopleOff: ["team:Core"] } });
  assert.deepEqual(store.get().tagSplit, { off: ["QA"], byTagPeopleOff: ["team:Core"] });
  store.setTagSplit({ tagSplit: { off: ["QA"] } });
  store.setTagSplit({ tagSplit: null });
  assert.equal(store.get().tagSplit, undefined);

  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => store.setTagSplit({ tagSplit: { off: ["QA", ""] } }), /array of non-empty strings/);
  assert.throws(() => store.setTagSplit({ tagSplit: { tags: ["QA", ""] } }), /array of non-empty strings/);
  assert.throws(() => store.setTagSplit({ tagSplit: { byTagPeopleOff: ["team:Core", ""] } }), /array of non-empty strings/);
  assert.throws(() => store.setTagSplit({ tagSplit: { key: "api:Solar" } }), /tag kind, without a colon/);
  assert.throws(() => store.setTagSplit({ tagSplit: {}, extra: 1 }), ValidationError);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.equal(store.get().tagSplit, undefined);
});

test("setting the report's tag choice is one undo step, like any other change", () => {
  const store = createStore(tempFile());
  store.setTagSplit({ tagSplit: { off: ["api:Solar"] } });
  store.setTagSplit({ tagSplit: { off: ["api:Solar", "QA"] } });
  assert.deepEqual(store.historyDepth(), { undo: 2, redo: 0 });
  store.undo();
  assert.deepEqual(store.get().tagSplit, { off: ["api:Solar"] });
});

/* --- choosing the plan file ----------------------------------------------- */

test("an empty plan is valid, has no content, and keeps a period", () => {
  const plan = emptyPlan();
  assert.deepEqual(validatePlan(plan), []);
  assert.deepEqual(plan.people, []);
  assert.deepEqual(plan.projects, []);
  assert.deepEqual(plan.assignments, []);
  // The period is the same neighbourhood the seed draws; a plan is never
  // without an explicit extent.
  assert.deepEqual(plan.range, defaultRange(fromISO(todayISO())));
});

test("the store opens an existing plan file and switches to it", () => {
  const dir = tempDir();
  const first = path.join(dir, "first.pact.json");
  const second = path.join(dir, "second.pact.json");
  const store = createStore(first);
  store.setRange({ start: "2026-01-01", end: "2026-12-31" });
  fs.writeFileSync(second, JSON.stringify({
    range: { start: "2030-01-01", end: "2030-12-31" },
    people: [], projects: [], assignments: []
  }, null, 2) + "\n");

  const opened = store.openPlan(second);
  assert.deepEqual(opened, { path: second });
  assert.equal(store.planFilePath(), second);
  assert.deepEqual(store.get().range, { start: "2030-01-01", end: "2030-12-31" });
  // Switching files clears a history that described the other plan.
  assert.deepEqual(store.historyDepth(), { undo: 0, redo: 0 });
});

test("a missing plan file is refused and never created", () => {
  const dir = tempDir();
  const active = path.join(dir, "default.pact.json");
  const store = createStore(active);
  const before = store.get();
  const missing = path.join(dir, "not-there.pact.json");

  assert.throws(() => store.openPlan(missing), /no plan file at/);
  assert.equal(fs.existsSync(missing), false);
  // The running plan and the active file are untouched.
  assert.deepEqual(store.get(), before);
  assert.equal(store.planFilePath(), active);
});

test("a read-only plan file is refused plainly", () => {
  const dir = tempDir();
  const writable = path.join(dir, "writable.pact.json");
  const store = createStore(writable);
  const readOnly = path.join(dir, "readonly.pact.json");
  fs.copyFileSync(writable, readOnly);
  fs.chmodSync(readOnly, 0o444);
  try {
    assert.throws(() => store.openPlan(readOnly), /not writable/);
  } finally {
    fs.chmodSync(readOnly, 0o644);
  }
  assert.equal(store.planFilePath(), writable);
});

test("a new plan is created truly empty and never over an existing file", () => {
  const dir = tempDir();
  const store = createStore(path.join(dir, "default.pact.json"));
  const fresh = path.join(dir, "fresh.pact.json");

  const created = store.newPlan(fresh);
  assert.deepEqual(created, { path: fresh });
  assert.equal(store.planFilePath(), fresh);
  assert.deepEqual(store.get().people, []);
  assert.deepEqual(store.get().projects, []);
  assert.deepEqual(store.get().assignments, []);
  // It is on disk as a valid plan and reloads as the same empty one.
  assert.deepEqual(validatePlan(JSON.parse(fs.readFileSync(fresh, "utf8"))), []);
  assert.deepEqual(createStore(fresh).get(), store.get());

  // Creating over a file that is already there is refused, not truncated.
  fs.writeFileSync(fresh, "KEEP");
  assert.throws(() => store.newPlan(fresh), /already exists/);
  assert.equal(fs.readFileSync(fresh, "utf8"), "KEEP");
});

test("a plan file changed underneath refuses the next write", () => {
  const file = tempFile();
  const store = createStore(file);
  const before = store.get();
  // Something else writes the file with a change the store did not read.
  const other = seedPlan();
  other.people.push({ id: "zoe", name: "Zoe", availability: 100, tags: [], note: "" });
  fs.writeFileSync(file, JSON.stringify(other, null, 2) + "\n");

  const error = (() => {
    try {
      store.createPerson({ name: "Dana Vo", availability: 90 });
      return null;
    } catch (err) {
      return err;
    }
  })();
  assert.ok(error instanceof PlanFileError);
  assert.match(error.message, /changed on disk/);
  // Nothing was written, and the running plan is the one it last read.
  assert.deepEqual(store.get(), before);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).people.some((p) => p.id === "zoe"), true);
});

test("a deleted plan file refuses the next write", () => {
  const file = tempFile();
  const store = createStore(file);
  fs.rmSync(file);
  assert.throws(() => store.setStep({ step: 5 }), /changed on disk/);
});

test("a reload of an unchanged file keeps the history", () => {
  const file = tempFile();
  const store = createStore(file);
  store.createPerson({ name: "Dana Vo", availability: 90 });
  assert.equal(store.canUndo(), true);

  const reload = store.reloadIfChanged();
  assert.deepEqual(reload, { changed: false, notice: "" });
  assert.equal(store.canUndo(), true, "an ordinary reload must keep Undo");
  assert.equal(store.historyDepth().undo, 1);
  store.undo();
  assert.equal(store.get().people.some((p) => p.name === "Dana Vo"), false);
});

test("a reload after an external edit adopts the file, clears history and says so", () => {
  const file = tempFile();
  const store = createStore(file);
  store.createPerson({ name: "Dana Vo", availability: 90 });
  const other = seedPlan();
  other.people.push({ id: "zoe", name: "Zoe", availability: 100, tags: [], note: "" });
  fs.writeFileSync(file, JSON.stringify(other, null, 2) + "\n");

  const reload = store.reloadIfChanged();
  assert.equal(reload.changed, true);
  assert.match(reload.notice, /changed on disk/);
  assert.match(reload.notice, /cleared Undo and Redo/);
  assert.equal(store.get().people.some((p) => p.id === "zoe"), true);
  assert.equal(store.canUndo(), false, "the old history described another file");
  assert.equal(store.canRedo(), false);
  // The adopted fingerprint is what the next write is checked against.
  store.createPerson({ name: "Erin Sol", availability: 70 });
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).people.some((p) => p.name === "Erin Sol"), true);
});

test("a reload of an invalid changed file adopts nothing and keeps the stale-write refusal", () => {
  const file = tempFile();
  const store = createStore(file);
  store.createPerson({ name: "Dana Vo", availability: 90 });
  const before = store.get();
  fs.writeFileSync(file, "{ not a plan");

  assert.throws(() => store.reloadIfChanged(), PlanFileError);
  assert.deepEqual(store.get(), before);
  assert.equal(store.canUndo(), true, "a refused reload must not clear the history");
  assert.throws(() => store.createPerson({ name: "Erin Sol", availability: 70 }), /changed on disk/);
});

test("the store trusts its own write, so the next write is no false conflict", () => {
  const file = tempFile();
  const store = createStore(file);
  store.createPerson({ name: "Dana Vo", availability: 90 });
  store.createPerson({ name: "Erin Sol", availability: 70 });
  assert.equal(store.get().people.length, 5);
});

/* --- milestones ---------------------------------------------------------- */

test("the seed leaves milestones out, so an existing plan is unchanged", () => {
  const seed = seedPlan();
  assert.equal(seed.milestones, undefined);
  assert.deepEqual(validatePlan(seed), []);
});

test("a plan with milestones validates, related projects included", () => {
  const plan = seedPlan();
  plan.milestones = [
    {
      id: "atlas-launch",
      name: "Atlas launch",
      date: day(10),
      colour: 3,
      tags: ["Release", "comms"],
      notes: "handover signed off",
      projectIds: ["atlas", "borealis"]
    },
    // A milestone relates to no project, and one may name none at all.
    { id: "quarter-end", name: "Q4 close", date: day(20), colour: 0, tags: [], notes: "", projectIds: [] },
    { id: "audit", name: "Audit", date: day(-1), colour: 9 }
  ];
  assert.deepEqual(validatePlan(plan), []);
});

test("a malformed milestone is refused by name, plainly", () => {
  const plan = seedPlan();
  const base = { id: "atlas-launch", name: "Atlas launch", date: day(1), colour: 3, tags: [], notes: "", projectIds: [] };

  plan.milestones = [Object.assign({}, base, { name: "   " })];
  assert.deepEqual(validatePlan(plan), ["milestones.name must be a non-empty string"]);

  plan.milestones = [Object.assign({}, base, { date: "2026-02-30" })];
  assert.deepEqual(validatePlan(plan), ["milestones.date must be a valid YYYY-MM-DD date"]);

  plan.milestones = [Object.assign({}, base, { date: "01.02.2026" })];
  assert.deepEqual(validatePlan(plan), ["milestones.date must be a valid YYYY-MM-DD date"]);

  plan.milestones = [Object.assign({}, base, { colour: 10 })];
  assert.deepEqual(validatePlan(plan), ["milestones.colour must be a slot 0..9"]);

  plan.milestones = [Object.assign({}, base, { tags: "Release" })];
  assert.deepEqual(validatePlan(plan), ["milestones.tags must be an array of strings"]);

  plan.milestones = [Object.assign({}, base, { notes: 4 })];
  assert.deepEqual(validatePlan(plan), ["milestones.notes must be a string"]);

  plan.milestones = [Object.assign({}, base, { projectIds: ["atlas", 7] })];
  assert.deepEqual(validatePlan(plan), ["milestones.projectIds must be an array of strings"]);

  plan.milestones = [base, Object.assign({}, base)];
  assert.deepEqual(validatePlan(plan), ["milestones has a duplicate id 'atlas-launch'"]);

  plan.milestones = "atlas-launch";
  assert.deepEqual(validatePlan(plan), ["milestones must be an array"]);

  plan.milestones = [42];
  assert.deepEqual(validatePlan(plan), ["milestones[0] must be an object"]);
});

test("a milestone round-trips through the plan file", () => {
  const file = tempFile();
  const store = createStore(file);
  const before = { undo: 0, redo: 0 };
  assert.deepEqual(store.historyDepth(), before);

  const created = store.createMilestone({
    name: "Atlas launch",
    date: day(5),
    colour: 7,
    tags: ["Release", "comms"],
    notes: "handover signed off",
    projectIds: ["atlas", "borealis"]
  });
  assert.match(created.id, /^milestone-/);
  // Tags are stored in the plan's alphabetical order, the spelling kept.
  assert.deepEqual(created.tags, ["comms", "Release"]);

  // The entry reaches the file as written, and a fresh store reads it back.
  const written = JSON.parse(fs.readFileSync(file, "utf8")).milestones[0];
  assert.deepEqual(written, created);
  const reloaded = createStore(file);
  assert.deepEqual(reloaded.get().milestones, [created]);

  const edited = store.updateMilestone(created.id, { name: "Atlas launch (moved)", date: day(9), colour: 2 });
  assert.equal(edited.name, "Atlas launch (moved)");
  assert.equal(edited.date, day(9));
  assert.equal(edited.colour, 2);
  // The fields the patch does not name keep their stored value.
  assert.deepEqual(edited.projectIds, ["atlas", "borealis"]);
  assert.deepEqual(edited.notes, "handover signed off");
  assert.deepEqual(createStore(file).get().milestones, [edited]);

  store.destroyMilestone(created.id);
  // Deleting the last milestone drops the collection, so a plan that never had
  // one carries no key at all.
  assert.equal(store.get().milestones, undefined);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).milestones, undefined);
});

test("a stretch of milestones keeps the collection, in the order they were added", () => {
  const store = createStore(tempFile());
  const first = store.createMilestone({ name: "Atlas launch", date: day(5) });
  const second = store.createMilestone({ name: "Borealis launch", date: day(15) });
  // A colourless milestone takes the least-used slot, as a new project does.
  assert.equal(first.colour, 0);
  assert.equal(second.colour, 1);
  store.destroyMilestone(first.id);
  assert.deepEqual(store.get().milestones, [second]);
});

test("a milestone naming a project that no longer exists does not stop the plan loading", () => {
  const file = tempFile();
  const store = createStore(file);
  const milestone = store.createMilestone({
    name: "Atlas launch",
    date: day(5),
    projectIds: ["atlas"]
  });
  store.destroyProject("atlas");

  // The stale id stays in the file rather than taking the milestone or the
  // project deletion down with it.
  assert.deepEqual(store.get().milestones[0].projectIds, ["atlas"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).milestones[0].projectIds, ["atlas"]);

  // Opening that file is not refused, and the milestone reads back whole.
  const reloaded = createStore(file);
  assert.deepEqual(validatePlan(reloaded.get()), []);
  assert.deepEqual(reloaded.get().milestones, [milestone]);

  // Undoing the delete in the session that made it brings the project back,
  // and the link with it: the id was kept, so it resolves again.
  store.undo();
  assert.equal(store.get().projects.some((p) => p.id === "atlas"), true);
  assert.deepEqual(store.get().milestones[0].projectIds, ["atlas"]);
});

test("a refused milestone writes nothing and records no history", () => {
  const file = tempFile();
  const store = createStore(file);
  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => store.createMilestone({ name: "", date: day(1), colour: 1 }), /milestone.name/);
  assert.throws(() => store.createMilestone({ name: "Atlas launch", date: "not-a-date", colour: 1 }), /milestone.date/);
  assert.throws(() => store.createMilestone({ name: "Atlas launch", date: day(1), colour: 12 }), /milestone.colour/);
  assert.throws(() => store.createMilestone({ name: "Atlas launch", date: day(1), colour: 1, extra: 1 }), ValidationError);
  assert.throws(() => store.createMilestone({ name: "Atlas launch", date: day(1), colour: 1, id: "Atlas Launch" }),
    /milestone.id must be a lowercase slug/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.deepEqual(store.historyDepth(), { undo: 0, redo: 0 });
  assert.equal(store.get().milestones, undefined);
});

test("creating, editing and deleting a milestone is one undo step each", () => {
  const store = createStore(tempFile());
  const created = store.createMilestone({ name: "Atlas launch", date: day(5) });
  assert.deepEqual(store.historyDepth(), { undo: 1, redo: 0 });

  store.updateMilestone(created.id, { name: "Atlas go-live" });
  assert.deepEqual(store.historyDepth(), { undo: 2, redo: 0 });
  assert.equal(store.get().milestones[0].name, "Atlas go-live");

  store.destroyMilestone(created.id);
  assert.deepEqual(store.historyDepth(), { undo: 3, redo: 0 });
  assert.equal(store.get().milestones, undefined);

  // One step back restores each state whole.
  store.undo();
  assert.equal(store.get().milestones[0].name, "Atlas go-live");
  store.undo();
  assert.equal(store.get().milestones[0].name, "Atlas launch");
  store.undo();
  assert.equal(store.get().milestones, undefined);
  assert.equal(store.canUndo(), false);
});

test("editing or deleting a milestone that is not there is an ordinary not-found refusal", () => {
  const store = createStore(tempFile());
  assert.throws(() => store.updateMilestone("nope", { name: "X" }), NotFoundError);
  assert.throws(() => store.destroyMilestone("nope"), NotFoundError);
  assert.throws(() => store.updateMilestone("nope", { bogus: 1 }), /unknown field 'bogus'/);
});

/* --- ADO links: shared baseline, migration and pruning ------------------- */

function legacyLink(workItemId, rev, title, extra) {
  return Object.assign({
    workItemId: workItemId,
    rev: rev,
    workItemType: "User Story",
    datesAssumed: false,
    values: {
      title: title,
      personEmail: "anna@example.com",
      project: "Atlas",
      start: day(1),
      end: day(5),
      iterationPath: "PACT\\Sprint 01"
    }
  }, extra || {});
}

function thinLink(workItemId, datesAssumed) {
  return { workItemId: workItemId, workItemType: "User Story", datesAssumed: datesAssumed === true };
}

function baselineOf(workItemId, rev, title) {
  return { rev: rev, workItemType: "User Story", values: { title: title } };
}

test("a legacy link migrates to a shared baseline and a thin link, and the file is rewritten", () => {
  const file = tempFile();
  const plan = seedPlan();
  plan.assignments[0].link = legacyLink(77, 5, "PDF export", { datesAssumed: true });
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");

  const loaded = createStore(file).get();
  assert.deepEqual(loaded.adoBaselines["77"], baselineOf(77, 5, "PDF export"));
  assert.deepEqual(loaded.assignments[0].link, thinLink(77, true));
  // Owner, dates and iteration are dropped from the link; the assumed marker
  // stays because the panel still says when dates were assumed at import.
  const link = loaded.assignments[0].link;
  assert.equal("rev" in link, false);
  assert.equal("values" in link, false);
  assert.equal(JSON.stringify(loaded).includes("personEmail"), false);
  assert.equal(JSON.stringify(loaded).includes("PACT\\\\Sprint 01"), false);
  // The migrated shape is what the file holds now.
  const filed = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(filed.adoBaselines["77"], baselineOf(77, 5, "PDF export"));
  assert.deepEqual(filed.assignments[0].link, thinLink(77, true));
});

test("a legacy duplicate takes the highest revision as its baseline and never invents a merge", () => {
  const file = tempFile();
  const plan = seedPlan();
  plan.assignments[0].link = legacyLink(77, 5, "Newer agreement", { datesAssumed: true });
  plan.assignments[1].link = legacyLink(77, 3, "Older agreement", {
    datesAssumed: false,
    values: {
      title: "Older agreement", personEmail: "ben@example.com", project: "Atlas",
      start: day(2), end: day(6), iterationPath: "PACT\\Sprint 02"
    }
  });
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");

  const loaded = createStore(file).get();
  assert.deepEqual(loaded.adoBaselines["77"], baselineOf(77, 5, "Newer agreement"));
  assert.deepEqual(loaded.assignments[0].link, thinLink(77, true));
  assert.deepEqual(loaded.assignments[1].link, thinLink(77, false));
  // The other record keeps its own name: the migration replaces the link, not
  // the record's fields.
  assert.equal(loaded.assignments[1].name, plan.assignments[1].name);
});

test("a plan without links is not migrated and gains no adoBaselines key", () => {
  const file = tempFile();
  const plan = seedPlan();
  const text = JSON.stringify(plan, null, 2) + "\n";
  fs.writeFileSync(file, text);
  const loaded = createStore(file).get();
  // The seed's own defaults are added by the store before it writes only when
  // the file is missing; an existing plan's file is untouched by a migration
  // that had nothing to do.
  assert.equal("adoBaselines" in loaded, false);
  assert.equal("adoBaselines" in JSON.parse(fs.readFileSync(file, "utf8")), false);
});

test("unlinking one of two links keeps the shared baseline until the last one goes", () => {
  const file = tempFile();
  const store = createStore(file);
  const first = store.importAssignment({
    assignment: {
      projectId: "atlas", personId: "anna", start: day(1), end: day(5), share: 50,
      name: "Shared work", tags: [], note: "", link: thinLink(77, false)
    },
    baseline: baselineOf(77, 5, "Shared work")
  });
  const second = store.importAssignment({
    assignment: {
      projectId: "atlas", personId: "ben", start: day(1), end: day(5), share: 50,
      name: "Shared work", tags: [], note: "", link: thinLink(77, false)
    }
  });
  assert.equal(second.assignment.link.workItemId, 77);
  assert.deepEqual(store.get().adoBaselines["77"], baselineOf(77, 5, "Shared work"));
  // The second link attaches to the existing baseline and does not overwrite it.
  assert.equal(store.get().adoBaselines["77"].values.title, "Shared work");

  store.unlinkAssignmentLink(first.assignment.id);
  assert.deepEqual(store.get().adoBaselines["77"], baselineOf(77, 5, "Shared work"));
  store.undo();
  assert.deepEqual(store.get().adoBaselines["77"], baselineOf(77, 5, "Shared work"));
  assert.equal(store.get().assignments.filter((a) => a.link).length, 2);

  store.unlinkAssignmentLink(first.assignment.id);
  store.unlinkAssignmentLink(second.assignment.id);
  assert.equal(store.get().adoBaselines, undefined);
  // One undo brings the last link and its baseline back together.
  store.undo();
  assert.deepEqual(store.get().adoBaselines["77"], baselineOf(77, 5, "Shared work"));
  assert.equal(store.get().assignments.filter((a) => a.link).length, 1);
});

test("deleting the last record that references a baseline prunes it in the same commit", () => {
  const store = createStore(tempFile());
  const saved = store.importAssignment({
    assignment: {
      projectId: "atlas", personId: "anna", start: day(1), end: day(5), share: 100,
      name: "Solo work", tags: [], note: "", link: thinLink(88, false)
    },
    baseline: baselineOf(88, 2, "Solo work")
  });
  assert.deepEqual(store.get().adoBaselines["88"], baselineOf(88, 2, "Solo work"));
  store.destroyAssignment(saved.assignment.id);
  assert.equal(store.get().adoBaselines, undefined);
  store.undo();
  assert.deepEqual(store.get().adoBaselines["88"], baselineOf(88, 2, "Solo work"));
});

test("the store allows two linked Assignments on one item, even for one Person, on the same Project", () => {
  const store = createStore(tempFile());
  const first = store.importAssignment({
    assignment: {
      projectId: "atlas", personId: "anna", start: day(1), end: day(5), share: 50,
      name: "Shared work", tags: [], note: "", link: thinLink(91, false)
    },
    baseline: baselineOf(91, 4, "Shared work")
  });
  const second = store.createAssignment({
    projectId: "atlas", personId: "anna", start: day(8), end: day(12), share: 50,
    name: "Shared work", tags: [], note: "", link: thinLink(91, false)
  });
  assert.equal(first.assignment.link.workItemId, 91);
  assert.equal(second.link.workItemId, 91);
  assert.equal(store.get().assignments.filter((a) => a.link && a.link.workItemId === 91).length, 2);
});

test("store writes refuse creating or changing a live mismatched group, naming both Projects", () => {
  const store = createStore(tempFile());
  const first = store.importAssignment({
    assignment: {
      projectId: "atlas", personId: "anna", start: day(1), end: day(5), share: 50,
      name: "Shared work", tags: [], note: "", link: thinLink(92, false)
    },
    baseline: baselineOf(92, 4, "Shared work")
  });
  // A second link on another Project is refused, naming both.
  assert.throws(() => store.createAssignment({
    projectId: "borealis", personId: "ben", start: day(1), end: day(5), share: 50,
    name: "Shared work", tags: [], note: "", link: thinLink(92, false)
  }), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.match(err.message, /work item #92 sit on two Projects/);
    assert.match(err.message, /Atlas/);
    return true;
  });
  // A second link on the same Project is allowed.
  const second = store.createAssignment({
    projectId: "atlas", personId: "ben", start: day(1), end: day(5), share: 50,
    name: "Shared work", tags: [], note: "", link: thinLink(92, false)
  });
  const before = store.get();
  const history = store.historyDepth().undo;
  // Moving one of them to another Project is refused the same way.
  assert.throws(() => store.updateAssignment(second.id, { projectId: "borealis" }),
    /share one Project/);
  assert.deepEqual(store.get(), before);
  assert.equal(store.historyDepth().undo, history);
  assert.equal(store.get().assignments.filter((a) => a.link && a.link.workItemId === 92).length, 2);
});

test("a live Project link and its own Assignments may share one item, while another Project's is refused", () => {
  const store = createStore(tempFile());
  const projectId = store.get().projects[0].id;
  const otherProjectId = store.get().projects[1].id;
  store.updateProject(projectId, {
    link: { workItemId: 93, workItemType: "Epic", datesAssumed: false },
    baseline: { rev: 1, workItemType: "Epic", values: { title: store.get().projects[0].name } }
  });
  // One and then a second Assignment on that same Project may link the item.
  store.createAssignment({
    projectId: projectId, personId: "anna", start: day(1), end: day(5), share: 50,
    name: "Under a linked Project item", tags: [], note: "", link: thinLink(93, false)
  });
  const second = store.createAssignment({
    projectId: projectId, personId: "ben", start: day(1), end: day(5), share: 50,
    name: "Under a linked Project item", tags: [], note: "", link: thinLink(93, false)
  });
  assert.equal(second.link.workItemId, 93);
  assert.equal(store.get().assignments.filter((a) => a.link && a.link.workItemId === 93).length, 2);
  // An Assignment from another Project sharing the Project's linked item is
  // refused: with Atlas's own Assignments already on #93 the existing
  // two-Projects rule names both Projects.
  assert.throws(() => store.createAssignment({
    projectId: otherProjectId, personId: "cara", start: day(1), end: day(5), share: 50,
    name: "Stray", tags: [], note: "", link: thinLink(93, false)
  }), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.match(err.message, /sit on two Projects/);
    return true;
  });
  // On an item only a Project links, an Assignment from another Project is
  // refused naming the Project, the Assignment and the Assignment's Project.
  store.updateProject(otherProjectId, {
    link: { workItemId: 94, workItemType: "Epic", datesAssumed: false },
    baseline: { rev: 1, workItemType: "Epic", values: { title: store.get().projects[1].name } }
  });
  assert.throws(() => store.createAssignment({
    projectId: projectId, personId: "cara", start: day(1), end: day(5), share: 50,
    name: "Stray", tags: [], note: "", link: thinLink(94, false)
  }), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.match(err.message, /is linked by the Project/);
    assert.match(err.message, /must belong to that same Project/);
    return true;
  });
});

test("a legacy plan with a mismatched live group still loads", () => {
  const file = tempFile();
  const plan = seedPlan();
  // Two live linked Assignments on one item, on two Projects: the state the old
  // archive/import bug could produce.
  plan.assignments[0].link = legacyLink(94, 2, "Shared work");
  plan.assignments[1].link = legacyLink(94, 2, "Shared work");
  plan.assignments[0].projectId = plan.projects[0].id;
  plan.assignments[1].projectId = plan.projects[1].id;
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");
  const loaded = createStore(file).get();
  assert.deepEqual(loaded.adoBaselines["94"], baselineOf(94, 2, "Shared work"));
  assert.equal(loaded.assignments.filter((a) => a.link && a.link.workItemId === 94).length, 2);
});
