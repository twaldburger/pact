import test from "node:test";
import assert from "node:assert/strict";
import {
  SAVED, SAVING, NOT_SAVED, saveStatusWord, isSaveStatusWrite
} from "../public/lib/save-status.mjs";

test("a write in flight reads Saving…, however many are in flight", () => {
  assert.equal(saveStatusWord(1, false), SAVING);
  assert.equal(saveStatusWord(2, false), SAVING);
  // A failure already recorded is overridden while a new write is in flight.
  assert.equal(saveStatusWord(1, true), SAVING);
});

test("with nothing in flight the last write's fate decides the word", () => {
  // The initial load is a GET, not a write, so a fresh bar reads Saved.
  assert.equal(saveStatusWord(0, false), SAVED);
  // A failure keeps Not saved on screen until a later write succeeds.
  assert.equal(saveStatusWord(0, true), NOT_SAVED);
});

test("plan writes are tracked, and GET reads never are", () => {
  assert.equal(isSaveStatusWrite("GET", "/api/plan"), false);
  assert.equal(isSaveStatusWrite("GET", "/api/ado"), false);
  assert.equal(isSaveStatusWrite("POST", "/api/plan"), true);
  assert.equal(isSaveStatusWrite("PATCH", "/api/plan", { step: 20 }), true);
  assert.equal(isSaveStatusWrite("PATCH", "/api/assignments/a1", { share: 50 }), true);
  assert.equal(isSaveStatusWrite("POST", "/api/projects", { name: "Atlas" }), true);
  assert.equal(isSaveStatusWrite("DELETE", "/api/people/p1"), true);
  assert.equal(isSaveStatusWrite("POST", "/api/undo"), true);
});

test("saved-setting stores say nothing, as the Save status section in docs/features/top-bar-and-panels.md promises", () => {
  assert.equal(isSaveStatusWrite("POST", "/api/view", { zoom: "week" }), false);
  assert.equal(isSaveStatusWrite("POST", "/api/view?from=report", { minimap: false }), false);
});

test("read-only ADO POSTs and previews say nothing, while writes are tracked", () => {
  // Reading the instance, or a preview that writes nothing anywhere.
  assert.equal(isSaveStatusWrite("POST", "/api/ado/test", { organizationUrl: "https://dev.azure.com/o", project: "P" }), false);
  assert.equal(isSaveStatusWrite("POST", "/api/ado/stack-ranks", {}), false);
  assert.equal(isSaveStatusWrite("POST", "/api/ado/import", { id: 12, preview: true }), false);
  assert.equal(isSaveStatusWrite("POST", "/api/ado/import", { id: 12 }), true);
  assert.equal(isSaveStatusWrite("POST", "/api/ado/sync", {}), false);
  assert.equal(isSaveStatusWrite("POST", "/api/ado/sync", { workItemIds: [12] }), false);
  assert.equal(isSaveStatusWrite("POST", "/api/ado/sync", { apply: true }), true);

  // The ADO routes that do write the plan stay tracked.
  assert.equal(isSaveStatusWrite("POST", "/api/ado/mapping", { project: "P" }), true);
  assert.equal(isSaveStatusWrite("POST", "/api/ado/link", { assignmentId: "a1", id: 12 }), true);
  assert.equal(isSaveStatusWrite("POST", "/api/ado/unlink", { place: "project", id: "p1" }), true);
  assert.equal(isSaveStatusWrite("POST", "/api/ado/write-back", { assignmentId: "a1" }), true);
});
