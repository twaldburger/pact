/*
 * The two edges a sync meets on a linked record, as rules rather than calls.
 *
 * A work item somebody moved to another parent in ADO, and one somebody deleted.
 * Neither is applied by anybody's edit on the other side: a move is offered in
 * the sync's preview and happens only on the press, and a Project the plan does
 * not have is named and not invented. A 404 is flagged with the offer to detach,
 * and the record - its baseline above all - is left exactly as it was.
 *
 * These are pure functions, so what is checked here is the judgement: which
 * chain resolutions move, which report, which are silent, and the words each
 * one uses. Whether the preview draws them and the press applies them is the
 * sync's own business, checked where the sync lives.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { goneOffer, reparentOffer } from "../public/lib/ado.mjs";

const PROJECT_LEVELS = ["Epic"];
const TWO_LEVELS = ["Initiative", "Epic"];

const PROJECTS = [
  { id: "project-atlas", name: "Atlas", colour: 1, notes: "", tags: [] },
  { id: "project-invoices", name: "Invoices", colour: 2, notes: "", tags: [] },
  { id: "project-put-away", name: "Put away", colour: 3, notes: "", tags: [], archived: true }
];

// The chain the read walked, nearest ancestor first, as an import walks it.
const chainOf = (...entries) => entries;

const offer = (facts) => reparentOffer(Object.assign({
  projectId: "project-atlas",
  project: "Atlas",
  name: "Invite a colleague by email",
  person: "Anna Meier",
  place: "assignment",
  workItemId: 17,
  projectLevels: PROJECT_LEVELS,
  projects: PROJECTS
}, facts));

/* --- a work item that moved in ADO --------------------------------------- */

test("a chain that resolves to another live Project offers the move, naming both ends", () => {
  const moved = offer({ chain: chainOf({ id: 900, type: "Epic", title: "Invoices" }) });
  assert.equal(moved.kind, "move");
  assert.equal(moved.from, "Atlas");
  assert.equal(moved.to, "Invoices");
  assert.equal(moved.projectId, "project-invoices");
  assert.equal(moved.workItemId, 17);
  // The row's words are the rule's own, so the preview cannot word one move two
  // ways and the brief's `moved from X to Y` is exactly what a reader sees.
  assert.equal(moved.label, "moved from Atlas to Invoices");
  assert.match(moved.message, /^Work item #17 now sits under a parent the mapping places in Invoices/);
  assert.match(moved.message, /can move there from Atlas/);
  assert.match(moved.message, /It moves only when the sync is applied/);
  // What moving keeps is said rather than implied.
  assert.match(moved.message, /dates, share, tags and note go with it unchanged/);
});

test("a record already where its chain says offers nothing", () => {
  assert.equal(offer({ chain: chainOf({ id: 900, type: "Epic", title: "Atlas" }) }), null);
  // The match is the Project the record is on, not the spelling of a name: a
  // chain whose title matches that Project without case is the same Project.
  assert.equal(offer({ project: "atlas", chain: chainOf({ type: "Epic", title: "ATLAS" }) }), null);
});

test("a Project the plan does not have is reported, and nothing moves", () => {
  const missing = offer({ chain: chainOf({ id: 900, type: "Epic", title: "Billing" }) });
  assert.equal(missing.kind, "missing");
  assert.equal(missing.to, "Billing");
  // There is no Project to move to, so the offer carries no id at all - a caller
  // cannot apply a move that has nowhere to land.
  assert.equal(missing.projectId, undefined);
  assert.equal(missing.label, "moved to Billing");
  assert.match(missing.message, /now sits under Epic "Billing"/);
  assert.match(missing.message, /the plan has no Project of that name/);
  assert.match(missing.message, /stays on Atlas and nothing is moved/);
  assert.match(missing.message, /a sync never invents a Project/);
});

test("an archived Project neither matches nor moves: a sync does not land on what the plan put away", () => {
  const missing = offer({ chain: chainOf({ type: "Epic", title: "Put away" }) });
  assert.equal(missing.kind, "missing");
});

test("the nearest project level wins, as an import's own resolution does", () => {
  const nearest = offer({
    projectLevels: TWO_LEVELS,
    chain: chainOf({ type: "Epic", title: "Invoices" }, { type: "Initiative", title: "Billing" })
  });
  assert.equal(nearest.kind, "move");
  assert.equal(nearest.to, "Invoices");
});

test("a chain that reaches no project level is silent, because the plan already says where the work is", () => {
  // The item lost its Epic: there is no Project to move it to, and inventing
  // one - or emptying the Assignment's Project - is not a sync's business.
  assert.equal(offer({ chain: chainOf({ type: "Feature", title: "PDF export" }) }), null);
  assert.equal(offer({ chain: [] }), null);
});

test("a Project's own link is not re-parented, and its chain says nothing new", () => {
  // A Project is the container, so the level above it is context: the same chain
  // that would move an Assignment leaves a Project where it is.
  const chain = chainOf({ type: "Epic", title: "Invoices" });
  assert.equal(offer({ place: "project", projectId: "project-atlas", project: "Atlas", chain: chain }), null);
});

/* --- a work item that is gone -------------------------------------------- */

const gone = (facts) => goneOffer(Object.assign({
  place: "assignment",
  recordId: "assignment-1",
  workItemId: 17,
  workItemType: "User Story",
  name: "Invite a colleague by email",
  person: "Anna Meier",
  project: "Atlas"
}, facts));

test("a 404 is flagged as gone, carrying the detach's own press", () => {
  const flag = gone();
  assert.equal(flag.kind, "gone");
  // The offer is the action, not a description of one: the preview draws the
  // same press the panel draws, and the route it calls is the detach's.
  assert.equal(flag.label, "Detach");
  assert.equal(flag.place, "assignment");
  assert.equal(flag.recordId, "assignment-1");
  assert.equal(flag.workItemId, 17);
  assert.match(flag.message, /^User Story #17 is not in Azure DevOps any more: it answered 404/);
  // What a failed read must not do is said plainly, baseline first.
  assert.match(flag.message, /Nothing about the record has changed - its dates are its own/);
  assert.match(flag.message, /baseline is exactly as it was/);
  assert.match(flag.message, /Detach removes the link and leaves everything else in place\.$/);
});

test("a Project's gone item is flagged the same way, and named as one", () => {
  const flag = gone({ place: "project", workItemId: 12, workItemType: "Epic", name: "Warehouse move" });
  assert.equal(flag.place, "project");
  assert.match(flag.message, /^Epic #12 is not in Azure DevOps any more/);
  assert.match(flag.message, /compare "Warehouse move" with/);
});

test("a link that recorded no type names the work item rather than calling it one", () => {
  const flag = gone({ workItemType: undefined, name: "" });
  assert.match(flag.message, /^work item #17 is not in Azure DevOps any more/);
  // An unnamed Assignment is recognised by where it sits.
  assert.match(flag.message, /compare the Assignment \(Anna Meier on Atlas\) with/);
});

test("neither edge mentions the work item's state", () => {
  // PACT does not track work state, so a closed item is not a line here: the
  // words these rules produce cannot raise it, whatever ADO holds.
  const words = [
    gone().message,
    offer({ chain: chainOf({ type: "Epic", title: "Invoices" }) }).message,
    offer({ chain: chainOf({ type: "Epic", title: "Billing" }) }).message
  ];
  words.forEach((text) => {
    assert.doesNotMatch(text, /\bstate\b/i);
    assert.doesNotMatch(text, /closed/i);
  });
});
