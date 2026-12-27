/*
 * The rules behind importing one Azure DevOps work item: what a paste may be,
 * which date field a work-item type carries, who an AssignedTo is, which parent
 * is the Project, where a block goes when ADO has no dates, and the thin link
 * and shared baseline an import writes.
 *
 * No network call is made here: these are the pure rules the server, the browser
 * and this file read from one source. The calls themselves, against stubbed ADO
 * responses, are in ado-import-api.test.mjs. What is pinned here is the part the
 * suites downstream cannot check for themselves - that the dates rule really is
 * per type, that an iteration is matched by containment and not by name, and
 * that a link can never carry a secret into a plan people share.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, validatePlan } from "../lib/plan.mjs";
import { sprintsFor } from "../public/lib/sprints.mjs";
import { leastUsedSlot } from "../public/lib/palette.mjs";
import {
  ADO_FIELDS,
  adoLinkGroupRefusals,
  adoLinkRefusals,
  assignedIdentity,
  baselineRefusals,
  assigneeChoiceOffer,
  assumedWindow,
  childIdsOf,
  datePart,
  existingProjectOffer,
  importLevel,
  importLevelRefusal,
  isLegacyLink,
  legacyLinkBaseline,
  importLine,
  importPlacement,
  importPreviewLine,
  iterationStartFor,
  linkAnotherOffer,
  linkExistingLine,
  linkFacts,
  linkLabel,
  linkRefusals,
  linkRow,
  linkType,
  livePersonChoices,
  nestingOffer,
  noPeopleRefusal,
  normalizeBaseline,
  normalizeLink,
  parentIdOf,
  personForEmail,
  projectFromChain,
  projectForTitle,
  projectImportLine,
  readWorkItemId,
  schedulingFields,
  skippedProjectLevelLine,
  sprintForDate,
  workItemUrl
} from "../public/lib/ado.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("ado-import");

// A date a number of days on, so a case that needs dates inside the plan's own
// period does not drift as the seed's period follows the real today.
function isoPlus(iso, days) {
  return new Date(Date.parse(iso + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}

/* --- what a paste may be -------------------------------------------------- */

test("a bare id, with or without the hash, is a work item", () => {
  assert.deepEqual(readWorkItemId("12345"), { id: 12345, refusal: "" });
  assert.deepEqual(readWorkItemId("#12345"), { id: 12345, refusal: "" });
  assert.deepEqual(readWorkItemId("  12345  "), { id: 12345, refusal: "" });
});

test("a work-item link is read from every shape ADO writes it in", () => {
  const shapes = [
    "https://dev.azure.com/example/PACT/_workitems/edit/12345",
    "https://dev.azure.com/example/PACT/_workitems/edit/12345/",
    "https://example.visualstudio.com/PACT/_workitems/edit/12345",
    "https://example.visualstudio.com/DefaultCollection/PACT/_workitems/edit/12345",
    // A link pasted without its scheme is still a link, stored as https.
    "dev.azure.com/example/PACT/_workitems/edit/12345"
  ];
  shapes.forEach((shape) => {
    assert.deepEqual(readWorkItemId(shape), { id: 12345, refusal: "" }, shape);
  });
});

test("a paste that names no work item is refused with the shapes it could have been", () => {
  const refused = [
    "",
    "   ",
    "the PDF export one",
    "0",
    "#0",
    "https://dev.azure.com/example/PACT/_boards/board/t/PACT%20Team/Stories",
    "https://dev.azure.com/example/PACT/_queries/query/abc",
    "https://example.atlassian.net/browse/PACT-1",
    "https://dev.azure.com/example/PACT/_workitems/edit/twelve",
    "https://evil.example/example/PACT/_workitems/edit/12345",
    "http://dev.azure.com/example/PACT/_workitems/edit/12345",
    "https://user:pass@dev.azure.com/example/PACT/_workitems/edit/12345",
    "https://dev.azure.com:8443/example/PACT/_workitems/edit/12345",
    "https://dev.azure.com/example/PACT/_workitems/edit/12345?comment=hello",
    "https://dev.azure.com/example/PACT/_workitems/edit/12345#discussion",
    "https://example.visualstudio.com/PACT/_workitems?workitem=12345",
    "https://dev.azure.com/example/PACT/evil/_workitems/edit/12345"
  ];
  refused.forEach((paste) => {
    const reading = readWorkItemId(paste);
    assert.equal(reading.id, 0, JSON.stringify(paste) + " was read as " + reading.id);
    assert.notEqual(reading.refusal, "", JSON.stringify(paste) + " was accepted with no refusal");
  });
  // The refusal names both accepted forms, because a reader who pasted the
  // wrong thing needs to know what the right thing looks like.
  assert.match(readWorkItemId("the PDF export one").refusal, /12345/);
  assert.match(readWorkItemId("the PDF export one").refusal, /_workitems\/edit/);
  // A host PACT does not read is refused as a host, not as prose.
  assert.match(readWorkItemId("https://example.atlassian.net/browse/PACT-1").refusal,
    /dev\.azure\.com.*visualstudio\.com/);
});

test("a work-item link is held to the same strict https-only allowlist", () => {
  const refused = [
    ["an attacker host", "https://evil.example/PACT/_workitems/edit/12345", /dev\.azure\.com/],
    ["plaintext http", "http://dev.azure.com/example/PACT/_workitems/edit/12345", /https:\/\/ only/],
    ["user info", "https://user@dev.azure.com/example/PACT/_workitems/edit/12345", /user name or password/],
    ["a port", "https://dev.azure.com:8443/example/PACT/_workitems/edit/12345", /port/],
    ["a query string", "https://dev.azure.com/example/PACT/_workitems/edit/12345?x=1", /query string or a fragment/],
    ["a fragment", "https://dev.azure.com/example/PACT/_workitems/edit/12345#x", /query string or a fragment/],
    ["an arbitrary path", "https://dev.azure.com/example/PACT/other/_workitems/edit/12345", /path after the project/]
  ];
  refused.forEach(([what, link, pattern]) => {
    const reading = readWorkItemId(link);
    assert.equal(reading.id, 0, what + " was read as a work item");
    assert.match(reading.refusal, pattern, what);
  });
});

/* --- the date fields, per type ------------------------------------------- */

test("the end-date field is resolved per work-item type, and a Bug carries none", () => {
  assert.equal(schedulingFields("Epic").end, "Microsoft.VSTS.Scheduling.TargetDate");
  assert.equal(schedulingFields("Feature").end, "Microsoft.VSTS.Scheduling.TargetDate");
  assert.equal(schedulingFields("User Story").end, "Microsoft.VSTS.Scheduling.FinishDate");
  assert.equal(schedulingFields("Task").end, "Microsoft.VSTS.Scheduling.FinishDate");
  // A type with no end field is an item with no dates, not a broken read.
  assert.equal(schedulingFields("Bug").end, "");
  assert.equal(schedulingFields("").end, "");
  // The start date is one reference name on every type.
  ["Epic", "Feature", "User Story", "Task", "Bug"].forEach((type) => {
    assert.equal(schedulingFields(type).start, ADO_FIELDS.startDate);
  });
});

test("a date field's instant is read as its date part, in UTC", () => {
  assert.equal(datePart("2026-03-02T00:00:00Z"), "2026-03-02");
  assert.equal(datePart("2026-03-02T23:59:59.999Z"), "2026-03-02");
  assert.equal(datePart("2026-03-02"), "2026-03-02");
  assert.equal(datePart("2026-02-30T00:00:00Z"), "");
  assert.equal(datePart(""), "");
  assert.equal(datePart(null), "");
  assert.equal(datePart("soon"), "");
});

/* --- a closed item is never reported ------------------------------------- */

test("PACT holds no name for the work item's state, so it cannot read it or report it", () => {
  // A closed item keeps its Assignment and is news to nobody: PACT plans time,
  // not work state. The field is absent from the one list that names them, and
  // the tree holds no reference to it at all, which is what makes "silent" a
  // property of the code rather than a promise in prose.
  assert.deepEqual(Object.keys(ADO_FIELDS).filter((key) => key === "state"), []);
  assert.equal(Object.values(ADO_FIELDS).includes("System.State"), false);
  const sources = ["../lib/ado.mjs", "../public/lib/ado.mjs", "../server.mjs"]
    .map((name) => fs.readFileSync(new URL(name, import.meta.url), "utf8"));
  // The name may still be spelled in a comment explaining its absence; what no
  // module may do is read the field, by the list or by the literal.
  const wrong = sources.filter((text) => /ADO_FIELDS\.state|\[\s*["']System\.State["']\s*\]/.test(text)).length;
  assert.equal(wrong, 0, "a module reads the work item's state");
});

/* --- who the item is assigned to ----------------------------------------- */

const assignedTo = (value) => assignedIdentity({ [ADO_FIELDS.assignedTo]: value });

test("an AssignedTo is a person only when it carries an email", () => {
  assert.deepEqual(assignedTo({ displayName: "Anna Meier", uniqueName: "anna@example.com" }),
    { kind: "person", name: "Anna Meier", email: "anna@example.com" });
  // No AssignedTo at all is work nobody owns.
  assert.equal(assignedTo(undefined).kind, "unassigned");
  assert.equal(assignedTo(null).kind, "unassigned");
  assert.equal(assignedTo("").kind, "unassigned");
  // A group has a display name and no mailbox, which is what makes it a group.
  assert.deepEqual(assignedTo({ displayName: "PACT Team" }), { kind: "group", name: "PACT Team", email: "" });
  assert.deepEqual(assignedTo({ displayName: "PACT Team", uniqueName: "  " }), { kind: "group", name: "PACT Team", email: "" });
  assert.deepEqual(assignedTo("PACT Team"), { kind: "group", name: "PACT Team", email: "" });
});

test("a Person is matched by email, never by name, and archived People are not matched", () => {
  const people = [
    { id: "anna", name: "Anna Meier", email: "Anna@Example.com" },
    { id: "cara", name: "Cara Nowak" },
    { id: "gone", name: "Anna Meier", email: "anna@example.com", archived: true }
  ];
  assert.equal(personForEmail(people, "anna@example.com").id, "anna");
  assert.equal(personForEmail(people, " ANNA@example.COM ").id, "anna");
  assert.equal(personForEmail(people, "meiert, anna (ext)@example.com"), null);
  assert.equal(personForEmail(people, ""), null);
  assert.equal(personForEmail([], "anna@example.com"), null);
  // An archived Person's email does not pull work back onto them.
  assert.equal(personForEmail([{ id: "gone", email: "anna@example.com", archived: true }], "anna@example.com"), null);
});

test("an assignee choice lists every live Person and names why the owner could not be used", () => {
  const people = [
    { id: "anna", name: "Anna Meier" },
    { id: "ben", name: "Ben Falk", archived: true },
    { id: "cara", name: "Cara Nowak" }
  ];
  assert.deepEqual(livePersonChoices({ people: people }), [
    { id: "anna", name: "Anna Meier" },
    { id: "cara", name: "Cara Nowak" }
  ]);
  const unmatched = assigneeChoiceOffer({
    workItemId: 1001,
    title: "PDF export",
    assignee: { kind: "person", name: "Dana Voss", email: "dana@example.com" },
    people: people
  });
  assert.equal(unmatched.kind, "choose-person");
  assert.equal(unmatched.label, "Choose a Person");
  assert.match(unmatched.message, /Work item 1001 \("PDF export"\)/);
  assert.match(unmatched.message, /dana@example\.com/);
  assert.match(unmatched.message, /matches no live Person/);
  assert.deepEqual(unmatched.people, [
    { id: "anna", name: "Anna Meier" },
    { id: "cara", name: "Cara Nowak" }
  ]);
  const unassigned = assigneeChoiceOffer({
    workItemId: 1001, title: "PDF export", assignee: { kind: "unassigned", name: "", email: "" }, people: []
  });
  assert.match(unassigned.message, /is not assigned to anybody/);
  const group = assigneeChoiceOffer({
    workItemId: 1001, title: "PDF export",
    assignee: { kind: "group", name: "PACT Team", email: "" }, people: []
  });
  assert.match(group.message, /PACT Team/);
  assert.match(group.message, /group or identity with no email/);
  assert.match(noPeopleRefusal({ workItemId: 1001, title: "PDF export" }),
    /Add a Person to PACT first/);
});

test("the another-Assignment offer names the live records and the same-Person case", () => {
  const offer = linkAnotherOffer({
    workItemId: 1001,
    title: "PDF export",
    records: [
      { kind: "assignment", workItemId: 1001, name: "PDF export", person: "Anna Meier", project: "Invoices" }
    ],
    samePerson: "Anna Meier"
  });
  assert.equal(offer.kind, "link-another");
  assert.equal(offer.label, "Import another Assignment");
  assert.match(offer.message, /already on the plan as "PDF export" \(Anna Meier on Invoices\)/);
  assert.match(offer.message, /Anna Meier already has a linked Assignment/);
  assert.match(offer.message, /same dates and 100% share/);
  const project = linkAnotherOffer({
    workItemId: 2000, title: "Invoices",
    records: [{ kind: "project", workItemId: 2000, name: "Invoices", project: "Invoices" }]
  });
  assert.match(project.message, /the Project "Invoices"/);
  assert.doesNotMatch(project.message, /already has a linked Assignment/);
});

test("linking an existing Assignment keeps its fields and says the dates are decided", () => {
  const line = linkExistingLine({
    place: "assignment", workItemId: 1234, workItemType: "Feature",
    name: "PDF export", person: "Anna Meier", project: "Invoices"
  });
  assert.match(line, /^Linked Feature #1234 to "PDF export" \(Anna Meier on Invoices\)/);
  assert.match(line, /name, dates, share, tags, note and Person are unchanged/);
  assert.match(line, /dates are now decided rather than assumed/);
});

/* --- the parent chain, and the Project ----------------------------------- */

const epic = { id: 1000, type: "Epic", title: "Invoices" };
const feature = { id: 1001, type: "Feature", title: "PDF export" };
const story = { id: 1002, type: "User Story", title: "Export one invoice" };

// The plan the walk is answered against. `Invoices` is the Epic's own title, so
// the chain below attaches there; `Retired` is archived and matches nothing.
const CHAIN_PROJECTS = [
  { id: "p-invoices", name: "Invoices", colour: 1, notes: "", tags: [] },
  { id: "p-billing", name: "Billing", colour: 2, notes: "", tags: [] },
  { id: "p-platform", name: "Platform", colour: 3, notes: "", tags: [] },
  { id: "p-retired", name: "Retired", colour: 4, notes: "", tags: [], archived: true }
];

const EPIC_LEVEL = ["Epic"];
const TWO_LEVEL_PROJECTS = ["Initiative", "Epic"];
const THREE_LEVEL_PROJECTS = ["Theme", "Initiative", "Epic"];

test("the Project is the nearest ancestor whose type is in the project levels, and never the item", () => {
  assert.deepEqual(projectFromChain([feature, epic], EPIC_LEVEL, CHAIN_PROJECTS), {
    title: "Invoices",
    id: 1000,
    type: "Epic",
    project: CHAIN_PROJECTS[0],
    skipped: [],
    refusal: ""
  });
  // Deeper chains still find the level: the order walked is nearest-parent
  // first, so a Feature under an Epic under anything else answers the Epic.
  assert.equal(projectFromChain([story, feature, epic], EPIC_LEVEL, CHAIN_PROJECTS).title, "Invoices");
  // Two project levels: whichever ancestor comes first wins, so a chain with an
  // Initiative above an Epic answers the Epic.
  assert.equal(projectFromChain([story, feature, epic], TWO_LEVEL_PROJECTS, CHAIN_PROJECTS).title, "Invoices");
  // With a Feature in the project levels too, the Feature is nearer than the
  // Epic and, when the plan has its Project, is the one chosen.
  const withFeatureProject = CHAIN_PROJECTS.concat([
    { id: "p-pdf", name: "PDF export", colour: 6, notes: "", tags: [] }
  ]);
  const withFeature = projectFromChain([story, feature, epic], ["Feature", "Epic"], withFeatureProject);
  assert.equal(withFeature.title, "PDF export");
  assert.equal(withFeature.project.id, "p-pdf");
  // A Feature level the plan has no Project for does not block the Epic above
  // it: the Feature is the level skipped and the Epic is the Project.
  const skippedFeature = projectFromChain([story, feature, epic], ["Feature", "Epic"], CHAIN_PROJECTS);
  assert.equal(skippedFeature.title, "Invoices");
  assert.deepEqual(skippedFeature.skipped, [{ id: 1001, type: "Feature", title: "PDF export" }]);
  // Nothing was skipped by the walk that found the Epic: the level next above
  // the item is the Project, so no line is owed.
  assert.deepEqual(projectFromChain([story, feature, epic], EPIC_LEVEL, CHAIN_PROJECTS).skipped, []);
});

test("a project level the plan does not have is walked over, and named as skipped", () => {
  const initiative = { id: 900, type: "Initiative", title: "Billing" };
  const checkout = { id: 950, type: "Epic", title: "Checkout" };
  // The Initiative is imported, the Epic between it and the Feature is not: the
  // work still sits inside the Initiative's Project, so that is where it goes.
  const found = projectFromChain([feature, checkout, initiative], TWO_LEVEL_PROJECTS, CHAIN_PROJECTS);
  assert.equal(found.title, "Billing");
  assert.equal(found.type, "Initiative");
  assert.equal(found.project.id, "p-billing");
  assert.equal(found.refusal, "");
  assert.deepEqual(found.skipped, [{ id: 950, type: "Epic", title: "Checkout" }]);
});

test("depth is unbounded: a chain skips as many unimported levels as sit above it", () => {
  const theme = { id: 800, type: "Theme", title: "Platform" };
  const initiative = { id: 900, type: "Initiative", title: "Billing" };
  const checkout = { id: 950, type: "Epic", title: "Checkout" };
  // Only the top level is a Project on the plan, so the two levels between the
  // Feature and it are stepped over - nearest first, so a line can name both.
  const found = projectFromChain([feature, checkout, initiative, theme], THREE_LEVEL_PROJECTS,
    [{ id: "p-platform", name: "Platform", colour: 3, notes: "", tags: [] }]);
  assert.equal(found.title, "Platform");
  assert.equal(found.project.id, "p-platform");
  assert.deepEqual(found.skipped, [
    { id: 950, type: "Epic", title: "Checkout" },
    { id: 900, type: "Initiative", title: "Billing" }
  ]);
});

test("of two imported levels the nearer Project wins, and nothing is skipped", () => {
  const initiative = { id: 900, type: "Initiative", title: "Billing" };
  const checkout = { id: 950, type: "Epic", title: "Checkout" };
  const projects = CHAIN_PROJECTS.concat([{ id: "p-checkout", name: "Checkout", colour: 5, notes: "", tags: [] }]);
  const found = projectFromChain([feature, checkout, initiative], TWO_LEVEL_PROJECTS, projects);
  assert.equal(found.title, "Checkout");
  assert.equal(found.project.id, "p-checkout");
  assert.deepEqual(found.skipped, []);
});

test("the mapping stays authoritative: a title match on another level is no Project", () => {
  const checkout = { id: 950, type: "Epic", title: "Checkout" };
  // The plan has a Project named Platform and the Feature above the item is
  // titled Platform - but a Feature is not a project level, so it is never a
  // candidate and the chain resolves nowhere.
  const namedAfterTheFeature = { id: 1003, type: "Feature", title: "Platform" };
  const found = projectFromChain([namedAfterTheFeature, checkout], TWO_LEVEL_PROJECTS, CHAIN_PROJECTS);
  assert.equal(found.project, null);
  assert.notEqual(found.title, "Platform");
  assert.match(found.refusal, /never invents a Project/);
});

test("a chain that reaches no project level refuses, naming every level it walked", () => {
  const refusal = projectFromChain([story, feature], EPIC_LEVEL, CHAIN_PROJECTS).refusal;
  assert.match(refusal, /User Story 'Export one invoice'/);
  assert.match(refusal, /Feature 'PDF export'/);
  assert.match(refusal, /none is at the project levels the mapping names \('Epic'\)/);
  // Both mapped project levels are named, because either would have done.
  assert.match(projectFromChain([story], TWO_LEVEL_PROJECTS, CHAIN_PROJECTS).refusal, /'Initiative' and 'Epic'/);
  // An item with no parent at all says that instead of listing nothing.
  const parentless = projectFromChain([], EPIC_LEVEL, CHAIN_PROJECTS).refusal;
  assert.match(parentless, /no parent/);
  assert.match(parentless, /'Epic'/);
});

test("a project level the plan has no Project for anywhere refuses, naming every level walked", () => {
  const initiative = { id: 900, type: "Initiative", title: "Billing" };
  const checkout = { id: 950, type: "Epic", title: "Checkout" };
  const found = projectFromChain([feature, checkout, initiative], TWO_LEVEL_PROJECTS,
    [{ id: "p-atlas", name: "Atlas", colour: 1, notes: "", tags: [] }]);
  assert.equal(found.project, null);
  assert.equal(found.refusal === "", false);
  assert.match(found.refusal, /Feature 'PDF export'/);
  assert.match(found.refusal, /Epic 'Checkout'/);
  assert.match(found.refusal, /Initiative 'Billing'/);
  assert.match(found.refusal, /never invents a Project/);
  // An archived Project matches nothing either, so it cannot be attached to.
  const retired = { id: 960, type: "Epic", title: "Retired" };
  assert.notEqual(projectFromChain([story, retired], EPIC_LEVEL, CHAIN_PROJECTS).refusal, "");
});

test("a Project is matched by name, without case or surrounding spaces", () => {
  const projects = [
    { id: "invoices", name: "Invoices" },
    { id: "atlas", name: "Atlas" },
    { id: "old", name: "Invoices", archived: true }
  ];
  assert.equal(projectForTitle(projects, "Invoices").id, "invoices");
  assert.equal(projectForTitle(projects, "  invoices ").id, "invoices");
  assert.equal(projectForTitle(projects, "Billing"), null);
  assert.equal(projectForTitle([{ id: "old", name: "Invoices", archived: true }], "Invoices"), null);
});

test("the parent is read from the field, or from the relation when the template has none", () => {
  assert.equal(parentIdOf({ fields: { [ADO_FIELDS.parent]: 1000 } }), 1000);
  assert.equal(parentIdOf({ fields: {}, relations: [
    { rel: "System.LinkTypes.Hierarchy-Forward", url: "https://ado/1" },
    { rel: "System.LinkTypes.Hierarchy-Reverse", url: "https://dev.azure.com/x/_apis/wit/workItems/4242" }
  ] }), 4242);
  assert.equal(parentIdOf({ fields: {} }), 0);
  assert.equal(parentIdOf(null), 0);
});

/* --- the sprint an iteration starts in ----------------------------------- */

test("an iteration's start date is found by its path, and its dates read in UTC", () => {
  const iterations = [
    { path: "PACT\\Sprint 01", attributes: { startDate: "2026-01-05T00:00:00Z", finishDate: "2026-01-18T00:00:00Z" } },
    { path: "PACT\\Sprint 02", attributes: { startDate: "2026-01-19T00:00:00Z", finishDate: "2026-02-01T00:00:00Z" } }
  ];
  assert.equal(iterationStartFor(iterations, "PACT\\Sprint 02"), "2026-01-19");
  assert.equal(iterationStartFor(iterations, "PACT\\Sprint 09"), "");
  assert.equal(iterationStartFor(iterations, ""), "");
});

test("a PACT sprint is found by containment, with both ends inclusive", () => {
  const sprints = [
    { index: 1, name: "Sprint 1", start: "2026-01-05", end: "2026-01-18" },
    { index: 2, name: "Sprint 2", start: "2026-01-19", end: "2026-02-01" }
  ];
  assert.equal(sprintForDate("2026-01-05", sprints).name, "Sprint 1");
  assert.equal(sprintForDate("2026-01-18", sprints).name, "Sprint 1");
  assert.equal(sprintForDate("2026-01-19", sprints).name, "Sprint 2");
  assert.equal(sprintForDate("2026-02-01", sprints).name, "Sprint 2");
  assert.equal(sprintForDate("2026-02-02", sprints), null);
  assert.equal(sprintForDate("2026-01-04", sprints), null);
  assert.equal(sprintForDate("", sprints), null);
});

/* --- where a block goes when ADO has no dates ---------------------------- */

const PERIOD = { start: "2026-01-01", end: "2026-12-31" };

test("the assumed month is one month from today, inside the plan period", () => {
  assert.deepEqual(assumedWindow("2026-03-15", PERIOD), { start: "2026-03-15", end: "2026-04-14" });
  // Today before the period: the block starts at the period's start and still
  // runs a month, rather than landing off-screen.
  assert.deepEqual(assumedWindow("2025-11-20", PERIOD), { start: "2026-01-01", end: "2026-01-31" });
  // Today after the period: the block ends at the period's end and reaches a
  // month back, rather than being clamped to a single day.
  assert.deepEqual(assumedWindow("2027-03-20", PERIOD), { start: "2026-12-01", end: "2026-12-31" });
  // A period too short to hold a month keeps what is left of it from today.
  assert.deepEqual(assumedWindow("2026-01-07", { start: "2026-01-05", end: "2026-01-10" }),
    { start: "2026-01-07", end: "2026-01-10" });
  // A month crossing a year end is still a month.
  assert.deepEqual(assumedWindow("2026-12-20", PERIOD), { start: "2026-12-20", end: "2026-12-31" });
});

test("ADO's own dates win, and are recorded as not assumed", () => {
  const placement = importPlacement({
    period: PERIOD,
    today: "2026-03-15",
    adoStart: "2026-02-02T00:00:00Z",
    adoEnd: "2026-02-27T00:00:00Z",
    iterationStart: "2026-01-19",
    sprints: [{ index: 2, name: "Sprint 2", start: "2026-01-19", end: "2026-02-01" }]
  });
  assert.deepEqual(placement, {
    start: "2026-02-02", end: "2026-02-27", datesAssumed: false, source: "ado", sprint: null, iterationStart: ""
  });
});

test("one date alone is not a span, so it falls through to the assumed rules", () => {
  const placement = importPlacement({
    period: PERIOD, today: "2026-03-15", adoStart: "2026-02-02T00:00:00Z", adoEnd: ""
  });
  assert.equal(placement.datesAssumed, true);
  assert.equal(placement.source, "assumed");
  assert.deepEqual({ start: placement.start, end: placement.end }, { start: "2026-03-15", end: "2026-04-14" });
});

test("an iteration inside a PACT sprint puts the block on that sprint, still assumed", () => {
  const sprints = [
    { index: 1, name: "Sprint 1", start: "2026-01-05", end: "2026-01-18" },
    { index: 2, name: "Sprint 2", start: "2026-01-19", end: "2026-02-01" }
  ];
  const placement = importPlacement({
    period: PERIOD, today: "2026-03-15", iterationStart: "2026-01-20", sprints: sprints
  });
  assert.equal(placement.source, "sprint");
  assert.equal(placement.datesAssumed, true);
  assert.deepEqual({ start: placement.start, end: placement.end }, { start: "2026-01-19", end: "2026-02-01" });
  assert.equal(placement.sprint.name, "Sprint 2");
});

test("a sprint running past the period's edge is clamped into the period", () => {
  const placement = importPlacement({
    period: { start: "2026-01-12", end: "2026-01-25" },
    today: "2026-01-13",
    iterationStart: "2026-01-10",
    sprints: [{ index: 1, name: "Sprint 1", start: "2026-01-05", end: "2026-01-18" }]
  });
  assert.equal(placement.source, "sprint");
  assert.deepEqual({ start: placement.start, end: placement.end }, { start: "2026-01-12", end: "2026-01-18" });
});

test("an iteration in no PACT sprint falls back to the assumed month and says which", () => {
  const sprints = [{ index: 1, name: "Sprint 1", start: "2026-01-05", end: "2026-01-18" }];
  const outside = importPlacement({
    period: PERIOD, today: "2026-03-15", iterationStart: "2026-02-20", sprints: sprints
  });
  assert.equal(outside.source, "assumed");
  assert.equal(outside.iterationStart, "2026-02-20");
  assert.equal(outside.sprint, null);
  // An item with no iteration at all carries no iteration date to report.
  const backlog = importPlacement({ period: PERIOD, today: "2026-03-15", sprints: sprints });
  assert.equal(backlog.source, "assumed");
  assert.equal(backlog.iterationStart, "");
  // A plan with no cadence has no chain at all, and the same fallback applies.
  const noSprints = importPlacement({ period: PERIOD, today: "2026-03-15", iterationStart: "2026-02-20" });
  assert.equal(noSprints.source, "assumed");
});

test("the sprint chain a plan derives is what the placement is matched against", () => {
  // The chain is contiguous and derived, so the placement and the grid read the
  // same sprints: a sprint that exists only in the derivation still places a
  // block.
  const cadence = { start: "2026-01-05", length: 14, namePrefix: "Sprint ", nameNumber: 1 };
  const chain = sprintsFor(cadence, null, PERIOD);
  assert.equal(chain.length > 20, true);
  const placement = importPlacement({
    period: PERIOD, today: "2026-03-15", iterationStart: "2026-01-20", sprints: chain
  });
  assert.equal(placement.source, "sprint");
  assert.deepEqual({ start: placement.start, end: placement.end },
    { start: chain[1].start, end: chain[1].end });
});

/* --- the link and its baseline ------------------------------------------- */

// The connection a row's address is built from: the same pair the settings
// store, and the same shape a plan carries in its `ado` block.
const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature"]
};

// The thin link and the shared baseline an import writes: the link is the
// membership, the baseline owns the revision and the one agreed title.
const LINK = { workItemId: 1234, workItemType: "Feature", datesAssumed: true };
const BASELINE = { rev: 7, workItemType: "Feature", values: { title: "PDF export" } };

// The shape an older build wrote, still readable so an old plan loads and is
// migrated.
const LEGACY_LINK = {
  workItemId: 1234,
  rev: 7,
  workItemType: "Feature",
  datesAssumed: true,
  values: { title: "PDF export", personEmail: "anna@example.com", project: "Invoices", start: null, end: null, iterationPath: "PACT\\Sprint 02" }
};

test("a thin link and its shared baseline round-trip through the plan unchanged", () => {
  assert.deepEqual(normalizeLink(LINK), LINK);
  const plan = seedPlan();
  plan.assignments[0].link = LINK;
  plan.adoBaselines = { "1234": BASELINE };
  assert.deepEqual(validatePlan(plan), []);
  // And through a plan file and back.
  const dir = tempDir();
  const file = path.join(dir, "plan.json");
  const store = createStore(file);
  store.updateAssignment(plan.assignments[0].id, { link: LINK, baseline: BASELINE });
  const read = createStore(file).get();
  assert.deepEqual(read.assignments[0].link, LINK);
  assert.deepEqual(read.adoBaselines["1234"], BASELINE);
});

test("a legacy link is still readable, and normalises to the thin shape", () => {
  assert.equal(isLegacyLink(LEGACY_LINK), true);
  assert.equal(isLegacyLink(LINK), false);
  assert.deepEqual(linkRefusals(LEGACY_LINK), []);
  assert.deepEqual(normalizeLink(LEGACY_LINK), LINK);
  assert.deepEqual(legacyLinkBaseline(LEGACY_LINK), BASELINE);
});

test("the baseline refuses unknown, credential-shaped and malformed fields", () => {
  assert.deepEqual(baselineRefusals(BASELINE), []);
  assert.deepEqual(normalizeBaseline(BASELINE), BASELINE);
  // rev is a whole number from zero; title is required; only title is stored.
  assert.match(baselineRefusals(Object.assign({}, BASELINE, { rev: -1 })).join(" "), /rev must be the work item's revision/);
  assert.match(baselineRefusals(Object.assign({}, BASELINE, { rev: "7" })).join(" "), /rev must be/);
  assert.match(baselineRefusals(Object.assign({}, BASELINE, { values: { title: "" } })).join(" "), /values\.title/);
  assert.match(baselineRefusals({ rev: 1, values: {} }).join(" "), /values\.title/);
  assert.match(baselineRefusals(Object.assign({}, BASELINE, { extra: 1 })).join(" "), /unknown field 'extra'/);
  assert.match(baselineRefusals({ rev: 1, values: { title: "X", start: "2026-01-05" } }).join(" "), /unknown field 'start'/);
  assert.match(baselineRefusals(Object.assign({}, BASELINE, { workItemType: "  " })).join(" "), /workItemType must be/);
  ["token", "pat", "password"].forEach((key) => {
    assert.match(baselineRefusals(Object.assign({}, BASELINE, { [key]: "a-secret" })).join(" "),
      new RegExp("remove baseline\\." + key));
    assert.match(baselineRefusals({ rev: 1, values: { title: "X", [key]: "a-secret" } }).join(" "),
      new RegExp("remove baseline\\.values\\." + key));
  });
});

test("a link refuses a credential-shaped key", () => {
  ["token", "pat", "password", "personalAccessToken"].forEach((key) => {
    const onLink = Object.assign({}, LINK, { [key]: "a-secret" });
    assert.notDeepEqual(linkRefusals(onLink), [], "link." + key + " was stored");
    // The refusal is the plan's, so a plan carrying one cannot load.
    const plan = seedPlan();
    plan.assignments[0].link = onLink;
    plan.adoBaselines = { "1234": BASELINE };
    assert.notDeepEqual(validatePlan(plan), []);
    // A baseline carrying one is refused just as a link is.
    assert.notDeepEqual(validatePlan({
      range: plan.range,
      people: plan.people,
      projects: plan.projects,
      assignments: [{ id: "a1", projectId: plan.projects[0].id, personId: plan.people[0].id,
        start: plan.assignments[0].start, end: plan.assignments[0].end, share: 10, tags: [], link: LINK }],
      adoBaselines: { "1234": Object.assign({}, BASELINE, { [key]: "a-secret" }) }
    }), []);
  });
});

test("a malformed link is refused field by field", () => {
  const broken = [
    Object.assign({}, LINK, { workItemId: 0 }),
    Object.assign({}, LINK, { workItemId: "1234" }),
    Object.assign({}, LINK, { datesAssumed: "yes" }),
    Object.assign({}, LINK, { unknownKey: "x" }),
    Object.assign({}, LINK, { workItemType: "  " })
  ];
  broken.forEach((link, index) => {
    assert.notDeepEqual(linkRefusals(link), [], "case " + index + " was accepted");
  });
  // A legacy link with a malformed baseline is refused in its own words too.
  broken.push(
    Object.assign({}, LEGACY_LINK, { rev: -1 }),
    Object.assign({}, LEGACY_LINK, { values: null }),
    Object.assign({}, LEGACY_LINK, { values: Object.assign({}, LEGACY_LINK.values, { title: "" }) }),
    Object.assign({}, LEGACY_LINK, { values: Object.assign({}, LEGACY_LINK.values, { start: "next week" }) }),
    Object.assign({}, LEGACY_LINK, { values: Object.assign({}, LEGACY_LINK.values, { iterationPath: 4 }) })
  );
  broken.forEach((link, index) => {
    assert.notDeepEqual(linkRefusals(link), [], "case " + index + " was accepted");
  });
});

test("every thin link needs a baseline, and no baseline may be an orphan", () => {
  const plan = seedPlan();
  plan.assignments[0].link = LINK;
  // No baseline entry: the link's work item has nothing to compare against.
  assert.match(validatePlan(plan).join(" "), /work item #1234 with no baseline entry/);
  plan.adoBaselines = { "1234": BASELINE };
  assert.deepEqual(validatePlan(plan), []);
  // A baseline whose work item no record links to is an orphan.
  plan.assignments[0].link = LINK;
  delete plan.assignments[0].link;
  assert.match(validatePlan(plan).join(" "), /adoBaselines\.1234 has no link referencing it/);
  // Non-numeric and non-canonical keys are refused.
  plan.assignments[0].link = LINK;
  plan.adoBaselines = { "1234": BASELINE, "abc": BASELINE };
  assert.match(validatePlan(plan).join(" "), /not a work item id/);
  // A legacy link carries its own baseline and needs no entry to load.
  const legacy = seedPlan();
  legacy.assignments[0].link = LEGACY_LINK;
  assert.deepEqual(validatePlan(legacy), []);
});

test("live linked records on one work item share one Project, and may share the Project's own item on that Project", () => {
  const plan = seedPlan();
  const anna = plan.assignments[0];
  const ben = plan.assignments[1];
  anna.link = { workItemId: 42, workItemType: "User Story", datesAssumed: false };
  ben.link = { workItemId: 42, workItemType: "User Story", datesAssumed: false };
  anna.projectId = plan.projects[0].id;
  ben.projectId = plan.projects[1].id;
  const mismatch = adoLinkGroupRefusals(plan);
  assert.equal(mismatch.length, 1);
  assert.match(mismatch[0], /work item #42 sit on two Projects, "Atlas" and "Borealis"/);
  // Two live Assignments on the same Project are allowed, even for one Person.
  ben.projectId = anna.projectId;
  assert.deepEqual(adoLinkGroupRefusals(plan), []);
  // A live Project link and live Assignment links on one item are allowed when
  // every Assignment belongs to that same Project, and several may share it.
  plan.projects[0].link = { workItemId: 42, workItemType: "Epic", datesAssumed: false };
  assert.deepEqual(adoLinkGroupRefusals(plan), []);
  // An Assignment from another Project sharing a Project's linked item is
  // refused, naming the Project, the Assignment and the Assignment's Project.
  anna.link = undefined;
  ben.projectId = plan.projects[1].id;
  plan.assignments[1].name = "Ben's block";
  const stray = adoLinkGroupRefusals(plan);
  assert.equal(stray.length, 1);
  assert.match(stray[0], /Work item #42 is linked by the Project "Atlas"/);
  assert.match(stray[0], /the Assignment "Ben's block" sits on the Project "Borealis"/);
  assert.match(stray[0], /must belong to that same Project/);
});

test("the store accepts a Project and its Assignments sharing one item, and refuses a stray Assignment", () => {
  const plan = seedPlan();
  plan.ado = { organizationUrl: "https://dev.azure.com/example", project: "PACT",
    projectLevels: ["Epic"], assignmentLevels: ["Feature", "User Story"] };
  plan.projects[0].link = { workItemId: 42, workItemType: "Epic", datesAssumed: false };
  plan.adoBaselines = { "42": { rev: 3, workItemType: "Epic", values: { title: "Atlas" } } };
  assert.deepEqual(validatePlan(plan), []);
  assert.deepEqual(adoLinkGroupRefusals(plan), []);
  const filePath = path.join(tempDir(), "plan.json");
  fs.writeFileSync(filePath, JSON.stringify(plan, null, 2) + "\n");
  const store = createStore(filePath);
  // An Assignment from another Project cannot share the Project's linked item;
  // with no Assignment yet on the item the Project mismatch names both sides.
  const stray = store.createAssignment({
    projectId: "borealis", personId: "cara", start: plan.range.start, end: plan.range.end,
    share: 10
  });
  assert.throws(() => store.updateAssignment(stray.id, {
    link: { workItemId: 42, workItemType: "Epic", datesAssumed: false }
  }), /is linked by the Project "Atlas"/);
  assert.throws(() => store.updateAssignment(stray.id, {
    link: { workItemId: 42, workItemType: "Epic", datesAssumed: false }
  }), /must belong to that same Project/);
  // Two Assignments on the Project the item links may share it.
  const first = store.createAssignment({
    projectId: "atlas", personId: "anna", start: plan.range.start, end: plan.range.end,
    share: 10, name: "Atlas"
  });
  const second = store.createAssignment({
    projectId: "atlas", personId: "ben", start: plan.range.start, end: plan.range.end,
    share: 10, name: "Atlas"
  });
  store.updateAssignment(first.id, { link: { workItemId: 42, workItemType: "Epic", datesAssumed: false } });
  const linked = store.updateAssignment(second.id, {
    link: { workItemId: 42, workItemType: "Epic", datesAssumed: false }
  });
  assert.equal(linked.link.workItemId, 42);
  // Undo steps back through the allowed shape and keeps it valid.
  store.undo();
  assert.equal(store.get().assignments.filter((a) => a.id === second.id)[0].link, undefined);
  assert.deepEqual(adoLinkGroupRefusals(store.get()), []);
});

test("a plan without any link, and a Person without an email, stay valid", () => {
  const plan = seedPlan();
  assert.deepEqual(validatePlan(plan), []);
  assert.equal("link" in plan.assignments[0], false);
  assert.equal("email" in plan.people[0], false);
  // An email that is not a string is refused; any string at all is fine.
  const bad = seedPlan();
  bad.people[0].email = 4;
  assert.notDeepEqual(validatePlan(bad), []);
  const good = seedPlan();
  good.people[0].email = "anna@example.com";
  assert.deepEqual(validatePlan(good), []);
});

test("the link row names the type and the id, on either kind of record", () => {
  // The row is the type and the id, and the id is the link's own text. A
  // Project's link carries no owner's email, so nothing in the row may read one.
  const assignment = linkRow(LINK, MAPPING);
  assert.equal(assignment.type, "Feature");
  assert.equal(assignment.text, "1234");
  assert.equal(linkRow(PROJECT_LINK, MAPPING).type, "Epic");
  assert.equal(linkRow(PROJECT_LINK, MAPPING).text, "2000");
  // The type is the link's own recorded name, with no lookup: a link that
  // recorded none shows the id alone rather than being called a work item.
  assert.equal(linkLabel(LINK), "1234");
  assert.equal(linkType({ workItemId: 5, workItemType: "  Bug " }), "Bug");
  assert.equal(linkType({ workItemId: 5 }), "");
  const untyped = linkRow({ workItemId: 12, datesAssumed: false }, MAPPING);
  assert.equal(untyped.type, "");
  assert.equal(untyped.text, "12");
});

test("the facts the row used to spell out are its hover title", () => {
  const assignment = linkRow(LINK, MAPPING);
  assert.match(assignment.title, /Feature #1234/);
  assert.match(assignment.title, /its dates are assumed/);
  assert.match(assignment.title, /an import or a Link establishes the link/);
  assert.match(assignment.title, /a sync compares and writes the title only/);
  assert.match(assignment.title, /dates and iteration are never compared or written/);
  assert.doesNotMatch(assignment.title, /write back/);
  // The shared-item phrase when others carry the same item, singular and plural.
  assert.match(linkRow(LINK, MAPPING, 1).title, /Shared with 1 other Assignment\./);
  assert.match(linkRow(LINK, MAPPING, 2).title, /Shared with 2 other Assignments\./);
  assert.equal(linkFacts(LINK, 0), linkFacts(LINK));
  // A Project's link carries the type it has and no assumed marker, because a
  // Project has no dates to assume.
  const project = linkRow(PROJECT_LINK, MAPPING);
  assert.match(project.title, /Epic #2000/);
  assert.doesNotMatch(project.title, /assumed/);
  // An untyped link is a work item rather than nothing.
  assert.equal(linkFacts({ workItemId: 12, datesAssumed: false }), "Work item #12.");
});

test("the row's address comes from the mapping, and is the work item's own page", () => {
  assert.equal(workItemUrl(LINK, MAPPING), "https://dev.azure.com/example/PACT/_workitems/edit/1234");
  assert.equal(workItemUrl(PROJECT_LINK, MAPPING), "https://dev.azure.com/example/PACT/_workitems/edit/2000");
  assert.equal(linkRow(LINK, MAPPING).href, "https://dev.azure.com/example/PACT/_workitems/edit/1234");
  // It is a work-item address, read back as the id it names - the same rule the
  // import's own field reads, so a link the app draws is a link it accepts.
  assert.deepEqual(readWorkItemId(linkRow(LINK, MAPPING).href), { id: 1234, refusal: "" });
  // A visualstudio.com connection keeps its own host.
  assert.equal(workItemUrl(LINK, Object.assign({}, MAPPING, {
    organizationUrl: "https://example.visualstudio.com"
  })), "https://example.visualstudio.com/PACT/_workitems/edit/1234");
  // A project name with a space in it is encoded as the mapping's URL is.
  assert.equal(workItemUrl(LINK, Object.assign({}, MAPPING, { project: "PACT Lab" })),
    "https://dev.azure.com/example/PACT%20Lab/_workitems/edit/1234");
});

test("no mapping, no address: the row reads `not linked` rather than inventing one", () => {
  const unlinked = linkRow(LINK, null);
  assert.equal(unlinked.linked, false);
  assert.equal(unlinked.href, "");
  assert.equal(unlinked.text, "not linked");
  assert.equal(unlinked.type, "");
  assert.match(unlinked.title, /an import establishes one/);
  assert.match(unlinked.title, /dates and iteration are never compared or written/);
  assert.equal(workItemUrl(LINK, undefined), "");
  assert.equal(workItemUrl(LINK, {}), "");
  // A record with no link at all is the same row, whatever the mapping says.
  const none = linkRow(undefined, MAPPING);
  assert.equal(none.linked, false);
  assert.equal(none.text, "not linked");
  assert.equal(linkRow(null, MAPPING).text, "not linked");
});

/* --- one write, one undo -------------------------------------------------- */

test("importing an Assignment with its link lands as one write and one undo", () => {
  const dir = tempDir();
  const store = createStore(path.join(dir, "plan.json"));
  const plan = store.get();
  const peopleBefore = plan.people.length;
  const assignmentsBefore = plan.assignments.length;
  assert.equal(store.canUndo(), false);

  const start = isoPlus(plan.range.start, 30);
  const saved = store.importAssignment({
    assignment: {
      projectId: "atlas",
      personId: "anna",
      start: start,
      end: isoPlus(start, 25),
      share: 10,
      name: "PDF export",
      tags: [],
      note: "",
      link: LINK
    },
    baseline: BASELINE
  });
  assert.equal(saved.assignment.personId, "anna");
  assert.equal(store.get().people.length, peopleBefore);
  assert.equal(store.get().assignments.length, assignmentsBefore + 1);
  // One step: the Assignment, its link and its baseline are one change.
  assert.equal(store.historyDepth().undo, 1);
  store.undo();
  assert.equal(store.get().people.length, peopleBefore);
  assert.equal(store.get().assignments.length, assignmentsBefore);
});

test("a refused import writes nothing at all, and records no history", () => {
  const dir = tempDir();
  const file = path.join(dir, "plan.json");
  const store = createStore(file);
  const before = store.get();
  const textBefore = String(fs.readFileSync(file, "utf8"));
  assert.throws(() => store.importAssignment({
    // A Project that does not exist: the whole commit is refused.
    assignment: {
      projectId: "no-such-project",
      personId: "anna",
      start: isoPlus(before.range.start, 30),
      end: isoPlus(before.range.start, 55),
      share: 10,
      link: LINK
    }
  }));
  assert.deepEqual(store.get(), before);
  assert.equal(String(fs.readFileSync(file, "utf8")), textBefore);
  assert.equal(store.canUndo(), false);
});

/* --- what a finished import says ----------------------------------------- */

const FACTS = {
  workItemId: 1234,
  workItemType: "Feature",
  assignmentName: "PDF export",
  person: { name: "Anna Meier", email: "anna@example.com" },
  projectName: "Invoices",
  start: "2026-02-02",
  end: "2026-02-27",
  datesAssumed: false,
  source: "ado",
  iterationStart: "",
  sprint: null
};

test("the import's line states what it made and which date rule placed it", () => {
  const ado = importLine(FACTS);
  assert.match(ado, /Imported Feature #1234 as "PDF export": Anna Meier on Invoices, 2026-02-02 to 2026-02-27\./);
  assert.match(ado, /The dates are the work item's own\./);
  assert.doesNotMatch(ado, /assumed/);

  const sprint = importLine(Object.assign({}, FACTS, {
    datesAssumed: true,
    source: "sprint",
    sprint: { index: 2, name: "Sprint 2", start: "2026-01-19", end: "2026-02-01" },
    start: "2026-01-19",
    end: "2026-02-01"
  }));
  assert.match(sprint, /dates are assumed/);
  assert.match(sprint, /sits at Sprint 2 \(2026-01-19 to 2026-02-01\)/);

  const outside = importLine(Object.assign({}, FACTS, {
    datesAssumed: true, source: "assumed", iterationStart: "2026-02-20"
  }));
  assert.match(outside, /its iteration starts on 2026-02-20, which is in no PACT sprint/);

  const backlog = importLine(Object.assign({}, FACTS, { datesAssumed: true, source: "assumed" }));
  assert.match(backlog, /one month long/);
});

test("a line names the level it walked over, and says nothing when it walked over none", () => {
  // One word for the skip in every place it is read: the panel's line after an
  // import, the tool's preview before one, and the reference that quotes it.
  const skipped = importLine(Object.assign({}, FACTS, {
    skipped: [{ id: 950, type: "Epic", title: "Checkout" }]
  }));
  assert.match(skipped,
    /its Epic "Checkout" is not on the plan; attached to the nearest Project above it instead/);
  assert.match(importPreviewLine(Object.assign({}, FACTS, {
    skipped: [{ id: 950, type: "Epic", title: "Checkout" }]
  })), /its Epic "Checkout" is not on the plan/);
  // A Project the walk found at the nearest level carries no extra sentence.
  assert.doesNotMatch(importLine(FACTS), /not on the plan/);
  assert.doesNotMatch(importPreviewLine(FACTS), /not on the plan/);
  assert.equal(skippedProjectLevelLine([]), "");
  assert.equal(skippedProjectLevelLine(undefined), "");
  // Several levels skipped are all named, nearest first.
  assert.equal(skippedProjectLevelLine([
    { id: 950, type: "Epic", title: "Checkout" },
    { id: 900, type: "Initiative", title: "Billing" }
  ]), "its Epic \"Checkout\" and Initiative \"Billing\" are not on the plan; " +
    "attached to the nearest Project above it instead");
});

/* --- which level the item is -------------------------------------------- */

const TWO_LEVELS = {
  projectLevels: ["Initiative", "Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

test("the item's own type against the two lists decides what it becomes", () => {
  // Each list's types route as that list says, at either level.
  assert.equal(importLevel(TWO_LEVELS, "Initiative"), "project");
  assert.equal(importLevel(TWO_LEVELS, "Epic"), "project");
  assert.equal(importLevel(TWO_LEVELS, "Feature"), "assignment");
  assert.equal(importLevel(TWO_LEVELS, "User Story"), "assignment");
  // A type in neither list is neither: the refusal below says so, naming both.
  assert.equal(importLevel(TWO_LEVELS, "Task"), "neither");
  assert.equal(importLevel(TWO_LEVELS, "Bug"), "neither");
  // A type between the two roles is no longer quietly read as an Assignment:
  // the lists say where the line is, and a Feature with no Feature in either
  // list has no level.
  assert.equal(importLevel({ projectLevels: ["Initiative"], assignmentLevels: ["User Story"] }, "Feature"), "neither");
  // A type with no name at all is not a level.
  assert.equal(importLevel(TWO_LEVELS, ""), "neither");
  assert.equal(importLevel(TWO_LEVELS, undefined), "neither");
});

test("a type in neither list is refused, naming both lists", () => {
  const refusal = importLevelRefusal({
    workItemId: 2000,
    title: "Login is slow",
    workItemType: "Bug",
    mapping: TWO_LEVELS
  });
  assert.match(refusal, /Work item 2000 \("Login is slow"\) is Bug/);
  assert.match(refusal, /in neither of the mapping's lists/);
  assert.match(refusal, /your project levels are Initiative and Epic/);
  assert.match(refusal, /your assignment levels are Feature and User Story/);
  assert.match(refusal, /add 'Bug' to one of the lists/);
  // It never blames the owner: there is no owner to blame at a level that has
  // no record.
  assert.doesNotMatch(refusal, /assigned to anybody|owner/);
});

/* --- nesting: the same work at two levels -------------------------------- */

test("a work item's children are read from its forward hierarchy relations", () => {
  assert.deepEqual(childIdsOf({
    relations: [
      { rel: "System.LinkTypes.Hierarchy-Forward", url: "https://dev.azure.com/x/_apis/wit/workItems/2001" },
      { rel: "System.LinkTypes.Hierarchy-Reverse", url: "https://dev.azure.com/x/_apis/wit/workItems/1999" },
      { rel: "System.LinkTypes.Hierarchy-Forward", url: "https://dev.azure.com/x/_apis/wit/workItems/2002/" },
      { rel: "System.LinkTypes.Related", url: "https://dev.azure.com/x/_apis/wit/workItems/3000" }
    ]
  }), [2001, 2002]);
  assert.deepEqual(childIdsOf({ fields: {} }), []);
  assert.deepEqual(childIdsOf(null), []);
});

test("the nesting warning says the same work would be planned twice, and offers a press", () => {
  const above = nestingOffer({
    workItemId: 2001,
    workItemType: "Task",
    relation: "ancestor",
    relative: { id: 1000, type: "User Story", title: "Invoices", place: "Assignment" }
  });
  assert.equal(above.kind, "nesting");
  assert.equal(above.label, "Import anyway");
  assert.equal(above.relation, "ancestor");
  assert.match(above.message, /User Story #1000 "Invoices" is already on the plan as an Assignment and sits above it/);
  assert.match(above.message, /Importing Task #2001 would plan the same work twice/);
  assert.match(above.message, /the two records' figures overlap, so the report adds them together/);
  assert.match(above.message, /Press Import anyway to place it as well/);

  const below = nestingOffer({
    workItemId: 2000,
    workItemType: "Epic",
    relation: "descendant",
    relative: { id: 2001, type: "Feature", title: "PDF export", place: "Assignment" }
  });
  assert.equal(below.relation, "descendant");
  assert.match(below.message, /is already on the plan as an Assignment and sits below it/);
});

/* --- the offer a matching name makes ------------------------------------ */

test("a matching name offers the existing Project and a copy, both named in full", () => {
  const offer = existingProjectOffer({ id: "invoices", name: "Invoices" }, "Invoices (copy)");
  assert.equal(offer.kind, "use-project");
  assert.equal(offer.projectId, "invoices");
  assert.equal(offer.name, "Invoices");
  assert.equal(offer.label, "Use \"Invoices\"");
  assert.equal(offer.altLabel, "Import as a copy");
  assert.equal(offer.copyName, "Invoices (copy)");
  assert.match(offer.message, /already has a live Project named "Invoices"/);
  assert.match(offer.message, /Using it stores the item's link on that Project and creates nothing/);
  assert.match(offer.message, /"Invoices \(copy\)"/);
});

test("the project import's line says whether a Project was created or linked, and names no person", () => {
  const created = projectImportLine({
    created: true, workItemId: 2000, workItemType: "Epic", projectName: "Super Epic Project"
  });
  assert.match(created, /Imported Epic #2000 as the new Project "Super Epic Project"/);
  assert.match(created, /its link and baseline are stored on the Project/);

  const linked = projectImportLine({
    created: false, workItemId: 2000, workItemType: "Epic", projectName: "Super Epic Project"
  });
  assert.equal(linked, "Linked Epic #2000 to the existing Project \"Super Epic Project\": nothing was created.");

  [created, linked].forEach((text) => {
    assert.doesNotMatch(text, /[Pp]erson|owner|assigned/);
  });
});

/* --- the link's second home --------------------------------------------- */

const PROJECT_LINK = { workItemId: 2000, workItemType: "Epic", datesAssumed: false };
const PROJECT_BASELINE = { rev: 4, workItemType: "Epic", values: { title: "Super Epic Project" } };

test("a Project's link is the same thin rule as an Assignment's", () => {
  assert.deepEqual(linkRefusals(PROJECT_LINK), []);
  assert.deepEqual(normalizeLink(PROJECT_LINK), PROJECT_LINK);
  // The credential refusal is the same one.
  ["token", "pat", "password"].forEach((key) => {
    assert.notDeepEqual(linkRefusals(Object.assign({}, PROJECT_LINK, { [key]: "a-secret" })), []);
  });
});

test("validatePlan accepts a link on a Project, and refuses one on a Person or a Milestone", () => {
  const plan = seedPlan();
  assert.deepEqual(validatePlan(plan), []);
  plan.projects[0].link = PROJECT_LINK;
  plan.adoBaselines = { "2000": PROJECT_BASELINE };
  assert.deepEqual(validatePlan(plan), []);

  const broken = seedPlan();
  broken.projects[0].link = Object.assign({}, PROJECT_LINK, { token: "a-secret" });
  broken.adoBaselines = { "2000": PROJECT_BASELINE };
  assert.notDeepEqual(validatePlan(broken), []);

  const onPerson = seedPlan();
  onPerson.people[0].link = PROJECT_LINK;
  assert.notDeepEqual(validatePlan(onPerson), []);

  const onMilestone = seedPlan();
  onMilestone.milestones = [{ id: "m1", name: "Release", date: "2026-06-01", colour: 1, tags: [] }];
  assert.deepEqual(validatePlan(onMilestone), []);
  onMilestone.milestones[0].link = PROJECT_LINK;
  assert.notDeepEqual(validatePlan(onMilestone), []);
});

/* --- the project-level writes ------------------------------------------- */

test("a Project created by an import and its link are one write and one undo", () => {
  const dir = tempDir();
  const store = createStore(path.join(dir, "plan.json"));
  const before = store.get();
  const created = store.importProject({
    project: { name: "Super Epic Project", notes: "", tags: [] },
    link: PROJECT_LINK,
    baseline: PROJECT_BASELINE
  });
  // The least-used colour, as any new Project takes when nobody names one.
  assert.equal(created.colour, leastUsedSlot(before.projects));
  assert.deepEqual(created.link, PROJECT_LINK);
  assert.deepEqual(store.get().adoBaselines["2000"], PROJECT_BASELINE);
  assert.equal(store.get().projects.length, before.projects.length + 1);
  assert.equal(store.historyDepth().undo, 1);
  store.undo();
  assert.deepEqual(store.get(), before);
});

test("using an existing Project stores the link on it as its own write", () => {
  const dir = tempDir();
  const store = createStore(path.join(dir, "plan.json"));
  const target = store.get().projects[0];
  const countBefore = store.get().projects.length;
  const linked = store.linkProject({ projectId: target.id, link: PROJECT_LINK, baseline: PROJECT_BASELINE });
  assert.equal(linked.id, target.id);
  assert.deepEqual(linked.link, PROJECT_LINK);
  assert.deepEqual(store.get().adoBaselines["2000"], PROJECT_BASELINE);
  assert.equal(store.get().projects.length, countBefore, "linking created a Project");
  assert.deepEqual(store.get().projects.filter((project) => project.id === target.id)[0], linked);
  assert.equal(store.historyDepth().undo, 1);
  store.undo();
  assert.equal("link" in store.get().projects.filter((project) => project.id === target.id)[0], false);
});

test("a Project write carrying a credential-shaped link is refused and writes nothing", () => {
  const dir = tempDir();
  const file = path.join(dir, "plan.json");
  const store = createStore(file);
  const before = store.get();
  const textBefore = String(fs.readFileSync(file, "utf8"));
  assert.throws(() => store.importProject({
    project: { name: "Super Epic Project", notes: "", tags: [] },
    link: Object.assign({}, PROJECT_LINK, { token: "a-secret" })
  }));
  assert.throws(() => store.linkProject({
    projectId: before.projects[0].id,
    link: Object.assign({}, PROJECT_LINK, { token: "a-secret" })
  }));
  assert.deepEqual(store.get(), before);
  assert.equal(String(fs.readFileSync(file, "utf8")), textBefore);
  assert.equal(store.canUndo(), false);
});
